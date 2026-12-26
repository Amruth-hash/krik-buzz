import { WebSocketServer } from 'ws';
import { Ball } from '../models/Ball.js';
import { Match } from '../models/Match.js';
import { simulator } from '../simulator/index.js';
import { hub } from '../utils/hub.js';
import { serializeBall } from '../utils/overMath.js';

/**
 * Native WebSocket hub at  /ws?matchId=<id>&since=<seq>   (JSON messages, `type` on every one).
 *
 *   server -> client:  ball | sync | commentary | leaderboard | chat | match | summary | pong | error
 *   ball message:      { type:"ball", seq, ...ballFields, ball:{...}, scoreboard, event?, replay? }
 *
 * `since` semantics
 *   - since=N (N>0): replay every ball with seq > N, in order, then go live  (reconnect)
 *   - since=0      : a brand-new client; replay the latest 50 balls for context, then live
 *   - since absent : live balls only
 *
 * Reconnection guarantees (per socket we keep { ready, buffer, sentSeq }):
 *   - balls are delivered through deliver(), which only sends seq > sentSeq -> in order, no duplicates
 *   - live balls that arrive while the missed balls are being loaded are buffered, then flushed in the
 *     same synchronous block that marks the socket ready -> no gap between backlog and live
 *   - the catch-up is served from the simulator's in-memory ring buffer when possible, so a reconnect
 *     storm after a network blip does not hammer MongoDB
 */
const NEW_CLIENT_BACKLOG = 50;
const MAX_REPLAY = 5000;
const HEARTBEAT_MS = 15_000;

export function initSockets(httpServer) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 4096 });
  const clients = new Map(); // matchId -> Set<ws>

  httpServer.on('upgrade', (req, socket, head) => {
    let url;
    try {
      url = new URL(req.url, 'http://localhost');
    } catch {
      socket.destroy();
      return;
    }
    if (url.pathname !== '/ws') {
      socket.destroy();
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req, url));
  });

  const send = (ws, payload) => {
    if (ws.readyState === ws.OPEN) ws.send(typeof payload === 'string' ? payload : JSON.stringify(payload));
  };

  const ballMessage = (b, extra = {}) => ({ type: 'ball', ...b, ball: b, ...extra });

  function deliver(ws, seq, str) {
    const st = ws.st;
    if (!st.ready) {
      st.buffer.push({ seq, str });
      return;
    }
    if (seq > st.sentSeq) {
      send(ws, str);
      st.sentSeq = seq;
    }
  }

  const broadcast = (matchId, obj) => {
    const str = JSON.stringify(obj); // serialise once, send the same string to every fan
    for (const ws of clients.get(matchId) || []) send(ws, str);
  };

  async function missedBalls(matchId, since) {
    const ring = matchId === simulator.matchId ? simulator.recent : [];
    if (ring.length && since + 1 >= ring[0].seq) return ring.filter((b) => b.seq > since); // memory, synchronous
    const rows = await Ball.find({ matchId, seq: { $gt: since } }).sort({ seq: 1 }).limit(MAX_REPLAY).lean();
    return rows.map(serializeBall);
  }

  wss.on('connection', async (ws, _req, url) => {
    const matchId = url.searchParams.get('matchId') || 'demo';
    const raw = url.searchParams.get('since');
    const hasSince = raw !== null && raw !== '' && Number.isInteger(Number(raw)) && Number(raw) >= 0;
    const since = hasSince ? Number(raw) : null;

    ws.isAlive = true;
    ws.on('pong', () => {
      ws.isAlive = true;
    });
    ws.on('error', () => {});
    ws.on('message', (data) => {
      try {
        if (JSON.parse(data.toString()).type === 'ping') send(ws, { type: 'pong', ts: Date.now() });
      } catch {
        /* ignore malformed client messages */
      }
    });

    const exists = await Match.exists({ _id: matchId }).catch(() => null);
    if (ws.readyState !== ws.OPEN) return; // client left while we were checking
    if (!exists) {
      send(ws, { type: 'error', error: `Unknown match "${matchId}"` });
      ws.close(1008, 'unknown match');
      return;
    }

    ws.st = { ready: false, buffer: [], sentSeq: since ?? simulator.seq, matchId };
    if (!clients.has(matchId)) clients.set(matchId, new Set());
    clients.get(matchId).add(ws);
    ws.on('close', () => clients.get(matchId)?.delete(ws));

    try {
      let missed = [];
      if (since === 0) {
        const all = await missedBalls(matchId, Math.max(0, simulator.seq - NEW_CLIENT_BACKLOG));
        missed = all;
        ws.st.sentSeq = Math.max(0, simulator.seq - NEW_CLIENT_BACKLOG);
      } else if (since !== null) {
        missed = await missedBalls(matchId, since);
      }
      // ---- one synchronous block: replay, flush buffered live balls, go live ----
      const st = ws.st;
      for (const b of missed) {
        if (b.seq > st.sentSeq) {
          send(ws, ballMessage(b, { replay: true }));
          st.sentSeq = b.seq;
        }
      }
      const buffered = st.buffer;
      st.buffer = [];
      st.ready = true;
      for (const m of buffered) deliver(ws, m.seq, m.str);
      send(ws, { type: 'sync', seq: simulator.seq, missed: missed.length, snapshot: simulator.getSnapshot() });
    } catch (err) {
      console.error('[ws] catch-up failed:', err.message);
      send(ws, { type: 'error', error: 'Could not load missed balls; please reconnect.' });
    }
  });

  // ---- simulator / controller events -> fans ----
  const onBall = (msg) => {
    const str = JSON.stringify(msg);
    for (const ws of clients.get(msg.ball.matchId) || []) deliver(ws, msg.seq, str);
  };
  const onCommentary = (p) => broadcast(p.matchId, { type: 'commentary', ...p });
  const onLeaderboard = (p) => broadcast(p.matchId, { type: 'leaderboard', ...p });
  const onMatch = (p) => broadcast(p.matchId, { type: 'match', ...p });
  const onSummary = (p) => broadcast(p.matchId, { type: 'summary', ...p });
  const onChat = (p) => broadcast(p.matchId, { type: 'chat', message: p.message });
  hub.on('ball', onBall);
  hub.on('commentary', onCommentary);
  hub.on('leaderboard', onLeaderboard);
  hub.on('match', onMatch);
  hub.on('summary', onSummary);
  hub.on('chat', onChat);

  // Drop half-open connections (phones that lost signal without closing the socket).
  const heartbeat = setInterval(() => {
    for (const ws of wss.clients) {
      if (!ws.isAlive) {
        ws.terminate();
        continue;
      }
      ws.isAlive = false;
      ws.ping();
    }
  }, HEARTBEAT_MS);
  heartbeat.unref();

  return {
    wss,
    close() {
      clearInterval(heartbeat);
      hub.off('ball', onBall);
      hub.off('commentary', onCommentary);
      hub.off('leaderboard', onLeaderboard);
      hub.off('match', onMatch);
      hub.off('summary', onSummary);
      hub.off('chat', onChat);
      for (const ws of wss.clients) ws.terminate();
      wss.close();
    },
    connectionCount: () => wss.clients.size,
  };
}
