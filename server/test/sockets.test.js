import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import WebSocket from 'ws';
import { Ball } from '../src/models/Ball.js';
import { initSockets } from '../src/sockets/index.js';
import { simulator } from '../src/simulator/index.js';
import { hub } from '../src/utils/hub.js';
import { installFakeDb, mulberry32 } from './helpers.js';

let server;
let port;
let hubWs;
let fake;

before(async () => {
  fake = installFakeDb({ maxOvers: 20 });
  simulator.rng = mulberry32(99);
  await simulator.init();
  server = http.createServer();
  hubWs = initSockets(server);
  await new Promise((r) => server.listen(0, r));
  port = server.address().port;
});

after(() => {
  hubWs.close();
  server.close();
  fake.restore();
  simulator.stop();
});

/** Plain WebSocket client, exactly what an external test would use: ws://host/ws?matchId=&since= */
function client(since, matchId = 'demo') {
  const q = since === undefined ? `matchId=${matchId}` : `matchId=${matchId}&since=${since}`;
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?${q}`);
  const c = { ws, msgs: [], balls: [], seqs: [], latencies: [] };
  ws.on('message', (raw) => {
    const m = JSON.parse(raw.toString());
    c.msgs.push(m);
    if (m.type === 'ball') {
      c.balls.push(m);
      c.seqs.push(m.seq);
      if (!m.replay) c.latencies.push(Date.now() - m.ts);
    }
  });
  c.synced = new Promise((resolve) => {
    ws.on('message', (raw) => {
      const m = JSON.parse(raw.toString());
      if (m.type === 'sync') resolve(m);
    });
  });
  c.closed = new Promise((resolve) => ws.on('close', resolve));
  c.close = () => ws.close();
  return c;
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const increasing = (a) => a.every((v, i) => i === 0 || v > a[i - 1]);

test('contract: every ball message has type "ball" and an increasing integer seq; since=N replays only newer balls in order', async () => {
  await simulator.generateNow(10); // seq 1..10 exist
  const c = client(4);
  const sync = await c.synced;
  assert.deepEqual(c.seqs, [5, 6, 7, 8, 9, 10]);
  assert.equal(sync.seq, 10);
  assert.equal(sync.missed, 6);
  assert.ok(sync.snapshot.matchId === 'demo' && Array.isArray(sync.snapshot.scorecard));
  for (const m of c.balls) {
    assert.equal(m.type, 'ball');
    assert.ok(Number.isInteger(m.seq));
    assert.equal(m.ball.seq, m.seq);
    assert.ok(m.batter && m.bowler && Number.isInteger(m.over) && Number.isInteger(m.runs), 'ball fields are also at the top level');
    assert.ok(Number.isInteger(m.ts));
    assert.equal(m.replay, true);
  }
  await simulator.step();
  await wait(80);
  assert.equal(c.seqs.at(-1), 11);
  assert.equal(c.balls.at(-1).replay, undefined, 'live ball is not flagged as replay');
  c.close();
});

test('reconnect: balls missed while offline arrive in order, then live, with no gaps or duplicates', async () => {
  const c1 = client(0);
  await c1.synced;
  const first = [...c1.seqs];
  const lastSeq = first.at(-1);
  c1.close(); // network drops
  await c1.closed;
  await simulator.generateNow(5); // happens while the fan is offline
  const dbCalls = [];
  const realFind = Ball.find;
  Ball.find = (...a) => (dbCalls.push(1), realFind(...a)); // a normal reconnect must be served from memory
  const c2 = client(lastSeq);
  await c2.synced;
  Ball.find = realFind;
  assert.deepEqual(c2.seqs, Array.from({ length: 5 }, (_, i) => lastSeq + 1 + i));
  assert.equal(dbCalls.length, 0, 'catch-up served from the in-memory ring buffer');
  await simulator.step();
  await wait(60);
  const all = [...first, ...c2.seqs];
  assert.ok(increasing(all));
  assert.deepEqual(all, Array.from({ length: all.length }, (_, i) => i + 1));
  c2.close();
});

test('reconnect from the database when the gap is older than the ring buffer; live ball mid-catch-up is not lost or reordered', async () => {
  const savedRecent = simulator.recent;
  simulator.recent = []; // force the DB path
  const before = simulator.seq;
  const realFind = Ball.find;
  let release;
  const gate = new Promise((r) => (release = r));
  let slowOnce = true;
  Ball.find = (q) => {
    const c = realFind(q);
    if (slowOnce && q.seq && q.seq.$gt !== undefined) {
      slowOnce = false;
      const w = { sort: () => w, limit: () => w, lean: async () => { await gate; return c.lean(); } };
      return w;
    }
    return c;
  };
  const c = client(before - 3);
  await wait(80); // server is blocked inside the catch-up query
  await simulator.step(); // live ball during catch-up
  await simulator.step();
  release();
  await c.synced;
  await wait(60);
  Ball.find = realFind;
  simulator.recent = [...savedRecent, ...simulator.recent].filter((b, i, a) => a.findIndex((x) => x.seq === b.seq) === i).sort((a, b) => a.seq - b.seq);
  assert.deepEqual(c.seqs, [before - 2, before - 1, before, before + 1, before + 2]);
  c.close();
});

test('since semantics: absent = live only, 0 = latest 50 for context, ahead of server = reset hint', async () => {
  await simulator.generateNow(60);
  const live = client();
  const sync = await live.synced;
  assert.equal(live.seqs.length, 0);
  assert.equal(sync.missed, 0);
  await simulator.step();
  await wait(60);
  assert.equal(live.seqs.length, 1);
  live.close();

  const fresh = client(0);
  await fresh.synced;
  assert.equal(fresh.seqs.length, 50);
  assert.ok(increasing(fresh.seqs));
  fresh.close();

  const ahead = client(999999);
  const s2 = await ahead.synced;
  assert.ok(s2.seq < 999999);
  assert.equal(ahead.seqs.length, 0);
  ahead.close();
});

test('unknown match is rejected; other paths are refused; chat / commentary / leaderboard / summary events are forwarded', async () => {
  const bad = client(0, 'nope');
  const m = await new Promise((r) => bad.ws.once('message', (d) => r(JSON.parse(d.toString()))));
  assert.equal(m.type, 'error');
  await bad.closed;

  const wrong = new WebSocket(`ws://127.0.0.1:${port}/other`);
  await new Promise((r) => wrong.on('error', r));

  const c = client(simulator.seq);
  await c.synced;
  hub.emit('chat', { matchId: 'demo', message: { id: '1', text: 'hi' } });
  hub.emit('commentary', { type: 'commentary', matchId: 'demo', seq: 3, text: 'x', source: 'ai' });
  hub.emit('leaderboard', { matchId: 'demo', leaderboard: [] });
  hub.emit('summary', { matchId: 'demo', summary: { highlights: ['a', 'b', 'c'] } });
  await wait(80);
  const byType = Object.fromEntries(c.msgs.map((x) => [x.type, x]));
  assert.equal(byType.chat.message.text, 'hi');
  assert.equal(byType.commentary.seq, 3);
  assert.deepEqual(byType.leaderboard.leaderboard, []);
  assert.equal(byType.summary.summary.highlights.length, 3);
  c.ws.send(JSON.stringify({ type: 'ping' }));
  await wait(60);
  assert.ok(c.msgs.some((x) => x.type === 'pong'));
  c.close();
});

test('load: 50 clients each receive every ball, in order, within 1 second', async () => {
  const start = simulator.seq;
  const fans = Array.from({ length: 50 }, () => client(start));
  await Promise.all(fans.map((f) => f.synced));
  assert.equal(hubWs.connectionCount() >= 50, true);
  await simulator.generateNow(6);
  await wait(300);
  for (const f of fans) {
    assert.deepEqual(f.seqs, [start + 1, start + 2, start + 3, start + 4, start + 5, start + 6]);
    assert.ok(Math.max(...f.latencies) < 1000, `latency ${Math.max(...f.latencies)}ms`);
  }
  const worst = Math.max(...fans.flatMap((f) => f.latencies));
  console.log(`# worst ball-to-client latency across 50 clients: ${worst} ms`);
  fans.forEach((f) => f.close());
});

test('G2: an innings summary with exactly 3 grounded highlights is stored and published when an innings ends', async () => {
  await simulator.reset();
  const seen = [];
  const onSummary = (p) => seen.push(p.summary);
  hub.on('summary', onSummary);
  const startCycle = simulator.sim.cycle;
  for (let i = 0; i < 400 && seen.length === 0; i += 1) await simulator.step();
  await wait(50);
  hub.off('summary', onSummary);
  assert.ok(seen.length >= 1, 'summary published');
  const s = seen[0];
  assert.equal(s.cycle, startCycle);
  assert.equal(s.highlights.length, 3);
  assert.ok(s.highlights.every((h) => typeof h === 'string' && h.length > 10));
  assert.equal(s.source, 'rules'); // no AI key in tests -> deterministic
  const innBalls = fake.store.balls.filter((b) => b.cycle === startCycle && b.innings === s.innings);
  const runs = innBalls.reduce((t, b) => t + b.totalRuns, 0);
  assert.ok(s.headline.includes(`${runs}/`), s.headline);
  assert.equal(fake.store.summaries.length >= 1, true);
});
