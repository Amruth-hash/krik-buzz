import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { API_URL, errorMessage } from '../api/client';
import { getBalls, getMatch } from '../api/services';

/**
 * Owns the live state of one match: a native WebSocket (/ws?matchId=&since=), the scoreboard and the balls.
 *
 * Reconnection strategy (mirrors server/src/sockets/index.js):
 *  - `lastSeq` (a ref) is the highest ball sequence number received so far.
 *  - EVERY (re)connect opens /ws?matchId=..&since=<lastSeq>, so the server replays exactly the missed balls,
 *    in order, before the live ones. Reconnects use exponential backoff (0.5s -> 4s).
 *  - Balls with seq <= lastSeq are dropped (no duplicates).
 *  - A live ball with a gap (seq > lastSeq + 1) triggers a REST fetch of /balls?since=lastSeq.
 *  - A watchdog reconnects if nothing (not even a pong) arrives for 20s: catches half-open mobile connections.
 *  - Coming back online or returning to the tab reconnects immediately.
 *  - If the server's seq is lower than ours (database reset) we drop our stale position.
 */

const MatchContext = createContext(null);
export const useMatch = () => useContext(MatchContext);
const MAX_BALLS = 300;
const STALE_MS = 20000;
const PING_MS = 8000;

function wsUrl(matchId, since) {
  const base = API_URL || window.location.origin;
  return `${base.replace(/^http/, 'ws')}/ws?matchId=${encodeURIComponent(matchId)}&since=${since}`;
}

export function MatchProvider({ matchId, children }) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [match, setMatch] = useState(null);
  const [scoreboard, setScoreboard] = useState(null);
  const [balls, setBalls] = useState([]);
  const [connection, setConnection] = useState('connecting'); // connecting | live | reconnecting | offline
  const [banner, setBanner] = useState(null);
  const [attempt, setAttempt] = useState(0);

  const lastSeq = useRef(0);
  const backfilling = useRef(false);
  const bannerTimer = useRef(null);
  const listeners = useRef(new Map()); // message type -> Set<fn>

  const subscribe = useCallback((type, fn) => {
    if (!listeners.current.has(type)) listeners.current.set(type, new Set());
    listeners.current.get(type).add(fn);
    return () => listeners.current.get(type)?.delete(fn);
  }, []);

  const showBanner = useCallback((text) => {
    setBanner(text);
    clearTimeout(bannerTimer.current);
    bannerTimer.current = setTimeout(() => setBanner(null), 9000);
  }, []);

  const mergeBalls = useCallback((incoming) => {
    if (!incoming.length) return;
    setBalls((prev) => {
      const map = new Map(prev.map((b) => [b.seq, b]));
      for (const b of incoming) map.set(b.seq, b);
      return [...map.values()].sort((a, b) => a.seq - b.seq).slice(-MAX_BALLS);
    });
    lastSeq.current = Math.max(lastSeq.current, ...incoming.map((b) => b.seq));
  }, []);

  const backfill = useCallback(async () => {
    if (backfilling.current) return;
    backfilling.current = true;
    try {
      let more = true;
      while (more) {
        const { balls: rows } = await getBalls(matchId, { since: lastSeq.current, limit: 1000 });
        mergeBalls(rows);
        more = rows.length >= 1000;
      }
      setScoreboard((await getMatch(matchId)).scoreboard);
    } catch {
      /* the socket keeps delivering; we try again on the next gap */
    } finally {
      backfilling.current = false;
    }
  }, [matchId, mergeBalls]);

  useEffect(() => {
    let cancelled = false;
    let ws = null;
    let retry = 0;
    let retryTimer = null;
    let watchdog = null;
    let pinger = null;

    setLoading(true);
    setError(null);
    setBalls([]);
    setConnection('connecting');
    lastSeq.current = 0;

    const handle = (m) => {
      switch (m.type) {
        case 'ball': {
          if (m.seq <= lastSeq.current) break; // duplicate
          if (!m.replay && lastSeq.current > 0 && m.seq > lastSeq.current + 1) {
            backfill(); // we missed something: fetch the gap over REST
            break;
          }
          mergeBalls([m.ball]);
          if (m.scoreboard && !m.replay) setScoreboard(m.scoreboard);
          if (m.event) showBanner(m.event.text);
          break;
        }
        case 'sync':
          if (m.seq < lastSeq.current) {
            // The server's history is shorter than ours (reset). Forget our stale position.
            lastSeq.current = m.seq;
            setBalls([]);
            getBalls(matchId, { last: 60 }).then((r) => mergeBalls(r.balls)).catch(() => {});
          }
          setScoreboard(m.snapshot);
          setConnection('live');
          break;
        case 'commentary':
          setBalls((prev) => prev.map((b) => (b.seq === m.seq ? { ...b, commentary: m.text, commentarySource: m.source } : b)));
          break;
        case 'match':
          setScoreboard(m.snapshot);
          if (m.text) showBanner(m.text);
          break;
        case 'error':
          setError(m.error);
          break;
        default:
      }
      listeners.current.get(m.type)?.forEach((fn) => fn(m));
    };

    const armWatchdog = () => {
      clearTimeout(watchdog);
      watchdog = setTimeout(() => ws && ws.close(), STALE_MS);
    };

    const connect = () => {
      if (cancelled || (ws && (ws.readyState === WebSocket.CONNECTING || ws.readyState === WebSocket.OPEN))) return;
      ws = new WebSocket(wsUrl(matchId, lastSeq.current));
      const mine = ws;
      mine.onopen = () => {
        retry = 0;
        armWatchdog();
        clearInterval(pinger);
        pinger = setInterval(() => mine.readyState === WebSocket.OPEN && mine.send('{"type":"ping"}'), PING_MS);
      };
      mine.onmessage = (ev) => {
        armWatchdog();
        try {
          handle(JSON.parse(ev.data));
        } catch {
          /* ignore malformed frames */
        }
      };
      mine.onerror = () => mine.close();
      mine.onclose = () => {
        clearTimeout(watchdog);
        clearInterval(pinger);
        if (cancelled || ws !== mine) return;
        setConnection(navigator.onLine ? 'reconnecting' : 'offline');
        retryTimer = setTimeout(connect, Math.min(4000, 500 * 2 ** retry));
        retry += 1;
      };
    };

    const reconnectNow = () => {
      if (cancelled || (ws && ws.readyState === WebSocket.OPEN)) return;
      clearTimeout(retryTimer);
      retry = 0;
      connect();
    };
    const onOnline = () => reconnectNow();
    const onOffline = () => setConnection('offline');
    const onVisible = () => document.visibilityState === 'visible' && reconnectNow();
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    document.addEventListener('visibilitychange', onVisible);

    (async () => {
      try {
        const [m, recent] = await Promise.all([getMatch(matchId), getBalls(matchId, { last: 60 })]);
        if (cancelled) return;
        setMatch(m.match);
        setScoreboard(m.scoreboard);
        mergeBalls(recent.balls);
        setLoading(false);
        connect();
      } catch (err) {
        if (!cancelled) {
          setError(errorMessage(err, 'Could not load the match.'));
          setLoading(false);
        }
      }
    })();

    return () => {
      cancelled = true;
      clearTimeout(retryTimer);
      clearTimeout(watchdog);
      clearInterval(pinger);
      clearTimeout(bannerTimer.current);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      document.removeEventListener('visibilitychange', onVisible);
      if (ws) ws.close();
    };
  }, [matchId, attempt, backfill, mergeBalls, showBanner]);

  const reload = useCallback(() => setAttempt((a) => a + 1), []);

  const value = useMemo(
    () => ({ matchId, loading, error, match, scoreboard, balls, connection, banner, subscribe, reload }),
    [matchId, loading, error, match, scoreboard, balls, connection, banner, subscribe, reload]
  );
  return <MatchContext.Provider value={value}>{children}</MatchContext.Provider>;
}
