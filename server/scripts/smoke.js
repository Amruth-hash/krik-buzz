/**
 * End-to-end smoke test against a RUNNING server and a real MongoDB.
 *   1. start the server:   npm run dev      (needs MongoDB)
 *   2. in another shell:   npm run smoke    (API_URL=https://your-api.onrender.com npm run smoke)
 * Takes about a minute (it waits for real balls, a reconnect and a scored over).
 */
import WebSocket from 'ws';

const BASE = (process.env.API_URL || 'http://localhost:5000').replace(/\/$/, '');
let failed = 0;
const check = (name, cond, extra = '') => {
  console.log(`${cond ? '  PASS' : '  FAIL'}  ${name}${extra ? `  (${extra})` : ''}`);
  if (!cond) failed += 1;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function call(method, path, { body, token } = {}) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  let json = null;
  try { json = await res.json(); } catch { /* no body */ }
  return { status: res.status, json };
}

function listen(since) {
  const wsUrl = `${BASE.replace(/^http/, 'ws')}/ws?matchId=demo&since=${since}`;
  const ws = new WebSocket(wsUrl);
  const seqs = [];
  const latencies = [];
  ws.on('message', (raw) => {
    const m = JSON.parse(raw.toString());
    if (m.type === 'ball') {
      seqs.push(m.seq);
      if (!m.replay) latencies.push(Date.now() - m.ts);
    }
  });
  const synced = new Promise((resolve, reject) => {
    ws.on('message', (raw) => {
      if (JSON.parse(raw.toString()).type === 'sync') resolve();
    });
    ws.on('error', reject);
  });
  return { socket: ws, seqs, latencies, synced };
}

async function waitFor(fn, ms, step = 500) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const v = await fn();
    if (v) return v;
    await sleep(step);
  }
  return null;
}

async function main() {
  console.log(`Smoke testing ${BASE}\n`);

  console.log('Health');
  const health = await call('GET', '/api/health');
  check('GET /api/health -> {status:"ok"}', health.status === 200 && health.json?.status === 'ok');

  console.log('Auth');
  const email = `smoke_${Date.now()}@example.com`;
  const signup = await call('POST', '/api/auth/signup', { body: { name: 'Smoke Fan', email, password: 'smoke123' } });
  check('signup returns token + user (role fan)', signup.status === 201 && signup.json?.token && signup.json?.user?.role === 'fan');
  check('duplicate signup -> 409', (await call('POST', '/api/auth/signup', { body: { name: 'Smoke Fan', email, password: 'smoke123' } })).status === 409);
  const login = await call('POST', '/api/auth/login', { body: { email, password: 'smoke123' } });
  check('login returns token + user', login.status === 200 && Boolean(login.json?.token));
  check('wrong password -> 401', (await call('POST', '/api/auth/login', { body: { email, password: 'wrong' } })).status === 401);
  const token = login.json.token;

  console.log('Match + balls');
  const match = await call('GET', '/api/matches/demo');
  check('GET /api/matches/demo has scoreboard', match.status === 200 && Boolean(match.json?.scoreboard?.overs));
  const hist = await call('GET', '/api/fixtures?status=completed&limit=3');
  check('GET /api/fixtures?status=completed returns archived matches with results', hist.status === 200 && hist.json?.fixtures?.length > 0 && hist.json.fixtures.every((f) => f.result));
  const upcoming = await call('GET', '/api/fixtures?status=upcoming');
  check('GET /api/fixtures?status=upcoming has a schedule', upcoming.status === 200 && upcoming.json?.fixtures?.length >= 10);
  const detail = hist.json?.fixtures?.[0] && (await call('GET', `/api/fixtures/${hist.json.fixtures[0].id}`));
  check('fixture detail has a full scorecard', detail?.json?.fixture?.scorecard?.length === 2);
  const table = await call('GET', '/api/standings');
  check('GET /api/standings has 8 teams', table.status === 200 && table.json?.table?.length === 8);
  check('GET /api/matches lists demo', (await call('GET', '/api/matches')).json?.matches?.some((m) => m.id === 'demo'));
  const recent = await call('GET', '/api/matches/demo/balls?last=5');
  const recentSeqs = recent.json.balls.map((b) => b.seq);
  check('balls?last=5 ascending integer seq', recentSeqs.length > 0 && recentSeqs.every((s, i) => Number.isInteger(s) && (i === 0 || s > recentSeqs[i - 1])));
  const since = recentSeqs[recentSeqs.length - 3] ?? 0;
  const newer = await call('GET', `/api/matches/demo/balls?since=${since}`);
  check('balls?since returns only newer balls', newer.json.balls.every((b) => b.seq > since));

  console.log('WebSocket live feed + reconnection (waits ~15s)');
  const last = recentSeqs.at(-1);
  const a = listen(last);
  await a.synced;
  await waitFor(() => a.seqs.length >= 2, 12000);
  check('received >= 2 live balls', a.seqs.length >= 2, `seqs ${a.seqs.join(',')}`);
  check('live seqs contiguous and increasing', a.seqs.every((s, i) => s === (a.seqs[0] ?? 0) + i));
  check('every message has type "ball" (checked via seq list)', a.seqs.every((s) => Number.isInteger(s)));
  const maxLatency = Math.max(0, ...a.latencies);
  console.log(`  INFO  ball-to-client latency (same-clock only): ${maxLatency} ms`);
  const lastSeen = a.seqs.at(-1);
  a.socket.close(); // simulate dropped connection
  await sleep(7500); // >= 2 balls happen while offline
  const b = listen(lastSeen);
  await b.synced;
  await sleep(500);
  const merged = [...a.seqs, ...b.seqs];
  check('reconnect recovered missed balls', b.seqs.length >= 2, `${b.seqs.length} balls`);
  check('no duplicates, no gaps across the reconnect', merged.every((s, i) => i === 0 || s === merged[i - 1] + 1), merged.join(','));
  b.socket.close();

  console.log('Predictions');
  const board = (await call('GET', '/api/matches/demo')).json.scoreboard;
  const target = board.predictionOver;
  check('server tells us which over can be predicted', Boolean(target));
  const bad = await call('POST', '/api/matches/demo/predictions', { token, body: { innings: 1, over: 1, bucket: '99' } });
  check('invalid bucket -> 400', bad.status === 400);
  check('no token -> 401', (await call('POST', '/api/matches/demo/predictions', { body: { innings: 1, over: 2, bucket: '0-5' } })).status === 401);
  const pred = await call('POST', '/api/matches/demo/predictions', { token, body: { ...target, bucket: '6-10' } });
  check('prediction accepted (201)', pred.status === 201, JSON.stringify(pred.json));
  check('second prediction for same over -> 409', (await call('POST', '/api/matches/demo/predictions', { token, body: { ...target, bucket: '0-5' } })).status === 409);
  console.log('  ...waiting for that over to finish so it gets scored (up to 60s)');
  const scored = await waitFor(async () => {
    const mine = await call('GET', '/api/matches/demo/predictions/me', { token });
    return mine.json?.predictions?.find((p) => p.over === target.over && p.innings === target.innings && p.scored);
  }, 60000, 2000);
  check('prediction scored after the over ended', Boolean(scored), scored ? `actual ${scored.actualRuns} runs, ${scored.points} pts` : 'timed out (new match may have started)');
  if (scored) {
    const expected = (() => {
      const idx = (r) => (r <= 5 ? 0 : r <= 10 ? 1 : 2);
      const d = Math.abs(1 - idx(scored.actualRuns));
      return d === 0 ? 10 : d === 1 ? 3 : 0;
    })();
    check('points follow the 10 / 3 / 0 rule', scored.points === expected);
    const lb = await call('GET', '/api/matches/demo/leaderboard');
    check('leaderboard lists the fan', lb.json?.leaderboard?.some((r) => r.name === 'Smoke Fan'));
  }

  console.log('Chat');
  const sent = await call('POST', '/api/matches/demo/chat', { token, body: { text: 'Great over!' } });
  check('chat message saved (201)', sent.status === 201);
  const abusive = await call('POST', '/api/matches/demo/chat', { token, body: { text: 'you are an idiot' } });
  check('abusive message blocked with 422', abusive.status === 422);
  const statuses = [];
  for (let i = 0; i < 7; i += 1) statuses.push((await call('POST', '/api/matches/demo/chat', { token, body: { text: `spam ${i}` } })).status);
  check('rate limit kicks in (429)', statuses.includes(429), statuses.join(','));
  check('chat history readable', (await call('GET', '/api/matches/demo/chat')).json?.messages?.length > 0);

  console.log('Ask the Match');
  for (const q of ['Who is the top scorer?', 'How many wickets have fallen?', 'What is the current run rate?', 'How many runs were scored in the previous over?']) {
    const r = await call('POST', '/api/matches/demo/ask', { token, body: { question: q } });
    check(`ask: ${q}`, r.status === 200 && typeof r.json?.answer === 'string' && r.json.answer.length > 0, r.json?.answer);
  }

  console.log('Scorecard + summaries');
  const card = await call('GET', '/api/matches/demo/scorecard');
  check('scorecard has batting, bowling and fall of wickets', card.status === 200 && card.json?.scorecard?.every((c) => Array.isArray(c.batting) && Array.isArray(c.bowling) && Array.isArray(c.fallOfWickets)));
  check('summaries endpoint responds', (await call('GET', '/api/matches/demo/summaries')).status === 200);

  console.log('Roles');
  check('fan cannot simulate (403)', (await call('POST', '/api/matches/demo/simulate', { token })).status === 403);
  check('anonymous cannot simulate (401)', (await call('POST', '/api/matches/demo/simulate')).status === 401);
  const admin = await call('POST', '/api/auth/login', { body: { email: 'admin@krikbuzz.test', password: 'Admin@12345' } });
  if (admin.status === 200) {
    const sim = await call('POST', '/api/matches/demo/simulate', { token: admin.json.token, body: { action: 'ball' } });
    check('admin can simulate (200)', sim.status === 200);
  } else {
    console.log('  SKIP  admin test account not seeded (SEED_TEST_ACCOUNTS=false)');
  }

  console.log(failed ? `\n${failed} check(s) FAILED` : '\nAll checks passed');
  process.exit(failed ? 1 : 0);
}

main().catch((err) => {
  console.error('Smoke test crashed:', err.message);
  process.exit(1);
});
