import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/app.js';
import { User } from '../src/models/User.js';
import { ChatMessage } from '../src/models/ChatMessage.js';
import { simulator } from '../src/simulator/index.js';
import { signToken } from '../src/middleware/auth.js';
import { installFakeDb, mulberry32 } from './helpers.js';

let server;
let base;
let fake;
const users = [];
const orig = {};

before(async () => {
  fake = installFakeDb({ maxOvers: 20 });
  Object.assign(orig, { create: User.create, exists: User.exists, findOne: User.findOne, findById: User.findById, chat: ChatMessage.create });
  let n = 1;
  User.create = async (d) => {
    const u = { _id: String(n++), ...d, toPublic() { return { id: this._id, name: this.name, email: this.email, role: this.role }; } };
    users.push(u);
    return u;
  };
  User.exists = async ({ email }) => (users.some((u) => u.email === email) ? { _id: 1 } : null);
  User.findOne = ({ email }) => ({ select: async () => users.find((u) => u.email === email) || null });
  User.findById = async (id) => users.find((u) => u._id === id) || null;
  ChatMessage.create = async (d) => ({ _id: `m${Math.random()}`, ...d, createdAt: new Date() });

  simulator.rng = mulberry32(11);
  await simulator.init();
  server = createApp().listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}`;
});

after(() => {
  server.close();
  Object.assign(User, { create: orig.create, exists: orig.exists, findOne: orig.findOne, findById: orig.findById });
  ChatMessage.create = orig.chat;
  fake.restore();
});

const call = async (method, path, { body, token } = {}) => {
  const res = await fetch(base + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  let json = null;
  try { json = await res.json(); } catch { /* empty */ }
  return { status: res.status, json };
};

test('GET /api/health', async () => {
  const r = await call('GET', '/api/health');
  assert.equal(r.status, 200);
  assert.deepEqual(r.json, { status: 'ok' });
});

test('auth: signup validates, hashes, returns token+user, blocks duplicates and role escalation', async () => {
  assert.equal((await call('POST', '/api/auth/signup', { body: { name: 'A', email: 'x', password: '1' } })).status, 400);
  const r = await call('POST', '/api/auth/signup', { body: { name: 'Fan One', email: 'Fan@Example.com', password: 'secret12', role: 'admin' } });
  assert.equal(r.status, 201);
  assert.ok(r.json.token);
  assert.equal(r.json.user.role, 'fan', 'cannot sign up as admin');
  assert.equal(r.json.user.email, 'fan@example.com');
  assert.equal('passwordHash' in r.json.user, false);
  assert.notEqual(users[0].passwordHash, 'secret12');
  assert.match(users[0].passwordHash, /^\$2[aby]\$/, 'bcrypt hash');
  assert.equal((await call('POST', '/api/auth/signup', { body: { name: 'Fan One', email: 'fan@example.com', password: 'secret12' } })).status, 409);
});

test('auth: login works, wrong password is 401, /me needs a token', async () => {
  const ok = await call('POST', '/api/auth/login', { body: { email: 'fan@example.com', password: 'secret12' } });
  assert.equal(ok.status, 200);
  assert.ok(ok.json.token && ok.json.user.id);
  assert.equal((await call('POST', '/api/auth/login', { body: { email: 'fan@example.com', password: 'nope' } })).status, 401);
  assert.equal((await call('POST', '/api/auth/login', { body: { email: 'ghost@example.com', password: 'secret12' } })).status, 401);
  assert.equal((await call('GET', '/api/auth/me')).status, 401);
  assert.equal((await call('GET', '/api/auth/me', { token: ok.json.token })).json.user.email, 'fan@example.com');
  assert.equal((await call('GET', '/api/auth/me', { token: 'garbage' })).status, 401);
});

test('roles: /simulate is admin only, enforced on the server', async () => {
  const fan = users[0];
  await User.create({ name: 'Admin', email: 'admin@example.com', passwordHash: 'x', role: 'admin' });
  const admin = users.find((u) => u.role === 'admin');
  const fanToken = signToken(fan);
  const adminToken = signToken(admin);

  assert.equal((await call('POST', '/api/matches/demo/simulate')).status, 401);
  assert.equal((await call('POST', '/api/matches/demo/simulate', { token: fanToken })).status, 403);
  const before = simulator.seq;
  const ok = await call('POST', '/api/matches/demo/simulate', { token: adminToken, body: { action: 'ball' } });
  assert.equal(ok.status, 200);
  assert.equal(simulator.seq, before + 1);
  assert.equal((await call('POST', '/api/matches/demo/simulate', { token: adminToken, body: { action: 'explode' } })).status, 400);
  // a token claiming admin for a fan is useless: role is re-read from the database
  const forged = signToken({ _id: fan._id, role: 'admin' });
  assert.equal((await call('POST', '/api/matches/demo/simulate', { token: forged })).status, 403);
});

test('GET /api/matches, /api/matches/:id and 404', async () => {
  const list = await call('GET', '/api/matches');
  assert.equal(list.status, 200);
  assert.equal(list.json.matches[0].id, 'demo');
  assert.equal((await call('GET', '/api/matches/nope')).status, 404);
  const one = await call('GET', '/api/matches/demo');
  assert.equal(one.json.match.id, 'demo');
  assert.ok(one.json.scoreboard.overs);
});

test('GET /balls?since returns only newer balls in ascending order and validates input', async () => {
  await simulator.generateNow(8);
  const all = (await call('GET', '/api/matches/demo/balls?since=0')).json.balls;
  assert.ok(all.length >= 9);
  const since = all[2].seq;
  const part = (await call('GET', `/api/matches/demo/balls?since=${since}`)).json.balls;
  assert.ok(part.every((b) => b.seq > since));
  assert.deepEqual(part.map((b) => b.seq), all.filter((b) => b.seq > since).map((b) => b.seq));
  assert.deepEqual((await call('GET', `/api/matches/demo/balls?since=${all.at(-1).seq}`)).json.balls, []);
  assert.equal((await call('GET', '/api/matches/demo/balls?since=-1')).status, 400);
  assert.equal((await call('GET', '/api/matches/demo/balls?since=abc')).status, 400);
  const last = (await call('GET', '/api/matches/demo/balls?last=3')).json.balls;
  assert.deepEqual(last.map((b) => b.seq), all.slice(-3).map((b) => b.seq));
  for (const f of ['seq', 'innings', 'over', 'ball', 'batter', 'bowler', 'runs', 'extras', 'isWicket', 'deliveryType', 'timestamp', 'commentary']) assert.ok(f in all[0], f);
});

test('GET /scorecard: batting with dismissals, bowling, fall of wickets; validates cycle', async () => {
  await simulator.generateNow(40);
  const r = await call('GET', '/api/matches/demo/scorecard');
  assert.equal(r.status, 200);
  assert.equal(r.json.current, true);
  const card = r.json.scorecard.at(-1);
  const stored = fake.store.balls.filter((b) => b.cycle === simulator.sim.cycle && b.innings === card.innings);
  assert.equal(card.runs, stored.reduce((s, b) => s + b.totalRuns, 0));
  assert.equal(card.wickets, stored.filter((b) => b.isWicket).length);
  assert.equal(card.fallOfWickets.length, card.wickets);
  assert.equal(card.batting.filter((b) => b.out).length, card.wickets);
  assert.ok(card.batting.filter((b) => b.out).every((b) => /^(b |c |lbw b |st |run out)/.test(b.dismissal) && b.outOver));
  assert.equal(card.bowling.reduce((s, b) => s + b.wickets, 0), stored.filter((b) => b.isWicket && b.wicket.kind !== 'run out').length);
  assert.equal(card.batting.length + card.didNotBat.length, 11);
  assert.equal((await call('GET', '/api/matches/demo/scorecard?cycle=0')).status, 400);
  assert.equal((await call('GET', '/api/matches/demo/scorecard?cycle=999')).status, 400);
  const board = (await call('GET', '/api/matches/demo')).json.scoreboard;
  assert.ok(Array.isArray(board.scorecard) && board.scorecard.length >= 1);
});

test('predictions: need auth, validate, lock when the over has started', async () => {
  const token = signToken(users[0]);
  const path = '/api/matches/demo/predictions';
  assert.equal((await call('POST', path, { body: { innings: 1, over: 5, bucket: '6-10' } })).status, 401);
  assert.equal((await call('POST', path, { token, body: { innings: 1, over: 5, bucket: '7-9' } })).status, 400);
  assert.equal((await call('POST', path, { token, body: { innings: 3, over: 5, bucket: '6-10' } })).status, 400);
  assert.equal((await call('POST', path, { token, body: { innings: 1, over: 999, bucket: '6-10' } })).status, 400);
  // over 1 already has deliveries in the fake store -> locked
  const locked = await call('POST', path, { token, body: { innings: simulator.sim.innings, over: 1, bucket: '6-10' } });
  assert.ok([409].includes(locked.status), `expected 409 locked, got ${locked.status}`);
  assert.equal(locked.json.code, 'LOCKED');
});

test('chat: auth required, validation, abusive -> 422, 5 messages / 10s limit -> 429', async () => {
  const token = signToken(users[0]);
  const path = '/api/matches/demo/chat';
  assert.equal((await call('POST', path, { body: { text: 'hi' } })).status, 401);
  assert.equal((await call('POST', path, { token, body: { text: '   ' } })).status, 400);
  assert.equal((await call('POST', path, { token, body: { text: 'x'.repeat(301) } })).status, 400);
  const bad = await call('POST', path, { token, body: { text: 'you are an idiot' } });
  assert.equal(bad.status, 422);
  // The limiter counts every attempt (including invalid or blocked ones), so use a fresh user to test the exact window.
  const other = await User.create({ name: 'Other Fan', email: 'o@example.com', passwordHash: 'x', role: 'fan' });
  const t2 = signToken(other);
  const results = [];
  for (let i = 0; i < 5; i += 1) results.push((await call('POST', path, { token: t2, body: { text: `what a shot ${i}` } })).status);
  assert.deepEqual(results, [201, 201, 201, 201, 201]);
  const limited = await call('POST', path, { token: t2, body: { text: 'one more' } });
  assert.equal(limited.status, 429);
  assert.ok(Number(limited.json.retryAfter) >= 1);
  // the first user is limited independently (already used 3 attempts above): 2 more fit, the 3rd is refused
  const again = [];
  for (let i = 0; i < 3; i += 1) again.push((await call('POST', path, { token, body: { text: `fine ${i}` } })).status);
  assert.deepEqual(again, [201, 201, 429]);
});

test('ask: answers come from stored data and never invent numbers', async () => {
  const ask = (question) => call('POST', '/api/matches/demo/ask', { body: { question } });
  assert.equal((await call('POST', '/api/matches/demo/ask', { body: {} })).status, 400);

  const balls = fake.store.balls.filter((b) => b.cycle === simulator.sim.cycle);
  const curInnings = simulator.sim.innings;
  const cur = balls.filter((b) => b.innings === curInnings);

  const wk = await ask('How many wickets have fallen?');
  assert.equal(wk.status, 200);
  const wickets = cur.filter((b) => b.isWicket).length;
  assert.match(wk.json.answer, new RegExp(`^${wickets} wickets? (has|have) fallen`));

  const runsByBatter = new Map();
  for (const b of balls) runsByBatter.set(b.batter, (runsByBatter.get(b.batter) || 0) + b.runs);
  const max = Math.max(...runsByBatter.values());
  const top = await ask('Who is the top scorer?');
  assert.ok([...runsByBatter].filter(([, r]) => r === max).some(([n]) => top.json.answer.includes(n)), top.json.answer);
  assert.ok(top.json.answer.includes(`with ${max} off`), top.json.answer);

  const legal = cur.filter((b) => b.legal).length;
  const runs = cur.reduce((s, b) => s + b.totalRuns, 0);
  const rr = await ask('What is the current run rate?');
  assert.ok(rr.json.answer.includes(String(Number(((runs * 6) / legal).toFixed(2)))), rr.json.answer);

  const prev = await ask('How many runs were scored in the previous over?');
  if (legal >= 6) {
    const over = Math.floor(legal / 6);
    const pr = cur.filter((b) => b.over === over).reduce((s, b) => s + b.totalRuns, 0);
    assert.ok(prev.json.answer.includes(`${pr} run`), prev.json.answer);
  } else {
    assert.match(prev.json.answer, /not available/);
  }

  const weird = await ask('What is the weather in Mumbai?');
  assert.match(weird.json.answer, /not available/);
  assert.equal(weird.json.intent, 'unknown');
});

test('ask: says unavailable when nothing has been bowled yet', async () => {
  await simulator.reset(); // new empty match
  const r = await call('POST', '/api/matches/demo/ask', { body: { question: 'Who is the top scorer?' } });
  assert.match(r.json.answer, /not available/);
  const w = await call('POST', '/api/matches/demo/ask', { body: { question: 'What is the current run rate?' } });
  assert.match(w.json.answer, /not available/);
});

test('unknown routes and malformed JSON are handled', async () => {
  assert.equal((await call('GET', '/api/nothing')).status, 404);
  const res = await fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{bad' });
  assert.equal(res.status, 400);
});
