import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/app.js';
import { User } from '../src/models/User.js';
import { simulator } from '../src/simulator/index.js';
import { Simulator } from '../src/simulator/simulator.js';
import { signToken } from '../src/middleware/auth.js';
import { backfillHistory, pastSlots } from '../src/services/history.js';
import { ensureUpcoming, estimateMatchMs, pairFor, reflowSchedule } from '../src/services/fixtures.js';
import { computeStandings } from '../src/services/standings.js';
import { TEAM_POOL } from '../src/utils/teams.js';
import { installFakeDb, mulberry32 } from './helpers.js';

const NOW = Date.parse('2026-12-26T11:08:00+05:30'); // a Saturday morning, IST
const IST_START = Date.parse('2026-12-23T00:00:00+05:30');

test('team pool: 8 fictional teams, 11 players each, every player name unique across the league', () => {
  assert.equal(TEAM_POOL.length, 8);
  const names = TEAM_POOL.flatMap((t) => t.players);
  assert.equal(names.length, 88);
  assert.equal(new Set(names).size, 88);
});

test('history: backfill creates 4 matches a day from 23 Dec, none in the future, once only', async () => {
  const { store, restore } = installFakeDb({ maxOvers: 20 });
  try {
    assert.equal(pastSlots({ now: NOW }).length, 12);
    assert.equal(await backfillHistory({ now: NOW }), 12); // 23, 24, 25 Dec x 4
    assert.equal(await backfillHistory({ now: NOW }), 0, 'second run must not duplicate history');
    const rows = store.fixtures;
    assert.equal(rows.length, 12);
    rows.forEach((f, i) => {
      assert.equal(f.status, 'completed');
      assert.equal(f.source, 'backfill');
      assert.equal(f.number, i + 1);
      assert.ok(new Date(f.startedAt).getTime() >= IST_START, 'nothing before 23 Dec');
      assert.ok(new Date(f.completedAt).getTime() <= NOW, 'nothing in the future');
      assert.ok(f.result && f.winner);
      assert.equal(f.scorecard.length, 2);
      assert.equal(f.innings.length, 2);
      // stored innings totals match the stored scorecard, and the result agrees with them
      f.scorecard.forEach((c, k) => {
        assert.equal(f.innings[k].runs, c.runs);
        assert.equal(f.innings[k].wickets, c.wickets);
        assert.equal(c.batting.reduce((s, b) => s + b.runs, 0) + c.extras.total, c.runs, 'batting + extras = total');
        assert.equal(c.fallOfWickets.length, c.wickets);
      });
      const [a, b] = f.innings;
      if (f.winner === 'TIE') assert.equal(a.runs, b.runs);
      else if (f.winner === b.teamShort) assert.ok(b.runs > a.runs);
      else {
        assert.equal(f.winner, a.teamShort);
        assert.ok(a.runs > b.runs);
      }
      assert.equal(Object.keys(f.summaries).length, 2);
      assert.equal(f.summaries[1].highlights.length, 3);
      // no team plays two matches in a row
      if (i > 0) {
        const prev = rows[i - 1];
        assert.ok(![f.teamA.short, f.teamB.short].some((t) => [prev.teamA.short, prev.teamB.short].includes(t)));
      }
    });
    // slot times: 10:00, 14:00, 18:00, 21:00 IST
    assert.deepEqual(rows.slice(0, 4).map((f) => new Date(f.startedAt).getTime() - IST_START), [10, 14, 18, 21].map((h) => h * 3600_000));
  } finally {
    restore();
  }
});

test('history: backfill is deterministic (same results every time it is generated)', async () => {
  const run = async () => {
    const { store, restore } = installFakeDb();
    try {
      await backfillHistory({ now: NOW });
      return store.fixtures.map((f) => `${f.teamA.short}-${f.teamB.short} ${f.innings.map((i) => `${i.runs}/${i.wickets}`).join(' ')} ${f.result}`);
    } finally {
      restore();
    }
  };
  assert.deepEqual(await run(), await run());
});

test('standings: points, net run rate, form', () => {
  const inn = (short, runs, wickets, legalBalls) => ({ teamShort: short, runs, wickets, legalBalls, allOut: wickets >= 10 });
  const fx = (n, i1, i2, winner) => ({ status: 'completed', completedAt: new Date(2026, 11, 23, n), innings: [i1, i2], winner });
  const table = computeStandings(
    [
      fx(1, inn('MUM', 150, 10, 110), inn('DEL', 100, 10, 90), 'MUM'), // MUM win by 50
      fx(2, inn('MUM', 120, 5, 120), inn('CHE', 121, 3, 100), 'CHE'), // CHE chase it down
      fx(3, inn('DEL', 130, 8, 120), inn('CHE', 130, 7, 120), 'TIE'),
    ],
    20
  );
  const by = Object.fromEntries(table.map((r) => [r.team, r]));
  assert.deepEqual([by.MUM.played, by.MUM.won, by.MUM.lost, by.MUM.points], [2, 1, 1, 2]);
  assert.deepEqual([by.CHE.played, by.CHE.won, by.CHE.tied, by.CHE.points], [2, 1, 1, 3]);
  assert.deepEqual([by.DEL.played, by.DEL.lost, by.DEL.tied, by.DEL.points], [2, 1, 1, 1]);
  assert.equal(by.BLR.played, 0);
  assert.equal(table.length, 8);
  // MUM: scored 150 off 120 (all out counts as the full 20 overs) + 120 off 120; conceded 100 off 120 (all out) + 121 off 100
  const nrr = (270 * 6) / 240 - (221 * 6) / 220;
  assert.equal(by.MUM.nrr, Number(nrr.toFixed(3)));
  assert.deepEqual(by.MUM.form, ['W', 'L']);
  assert.equal(table[0].team, 'CHE', 'most points first');
  table.forEach((r, i) => assert.equal(r.position, i + 1));
});

test('schedule: keeps 10 upcoming, no team plays back to back, start times are spaced by the match length', async () => {
  const { store, restore } = installFakeDb({ maxOvers: 5 });
  try {
    assert.equal(await ensureUpcoming(), 10);
    assert.equal(await ensureUpcoming(), 0);
    const list = store.fixtures.filter((f) => f.status === 'scheduled').sort((a, b) => a.order - b.order);
    assert.equal(list.length, 10);
    list.forEach((f, i) => {
      assert.notEqual(f.teamA.short, f.teamB.short);
      assert.ok(['A', 'B'].includes(f.battingFirst));
      assert.match(f.toss, /won the toss and elected to (bat|bowl) first/);
      if (i) assert.ok(![f.teamA.short, f.teamB.short].some((t) => [list[i - 1].teamA.short, list[i - 1].teamB.short].includes(t)));
    });
    await reflowSchedule(NOW);
    const times = store.fixtures.filter((f) => f.status === 'scheduled').sort((a, b) => a.order - b.order).map((f) => new Date(f.scheduledAt).getTime());
    assert.equal(times[0], NOW);
    times.slice(1).forEach((t, i) => assert.equal(t - times[i], estimateMatchMs()));
    // pairFor never returns the same team twice
    const rng = mulberry32(3);
    for (let i = 0; i < 50; i += 1) {
      const [a, b] = pairFor(null, rng);
      assert.notEqual(a.key, b.key);
    }
  } finally {
    restore();
  }
});

test('rollover: a finished match is archived with its scorecard, the next fixture goes live, and a restart resumes it', async () => {
  const { store, restore } = installFakeDb({ maxOvers: 5 });
  store.matchDoc.teams = null; // fresh league: teams come from the fixture queue
  try {
    await backfillHistory({ now: NOW });
    const sim = new Simulator({ rng: mulberry32(7) });
    await sim.init();
    const live1 = store.fixtures.find((f) => f.status === 'live');
    assert.equal(live1.number, 13, 'the live match continues the numbering after the 12 archived ones');
    assert.equal(live1.cycle, 1);
    assert.equal(sim.meta.teams.A.short, live1.teamA.short);
    assert.equal(sim.sim.battingTeam, live1.battingFirst, 'the toss decides who bats first');
    assert.equal(store.fixtures.filter((f) => f.status === 'scheduled').length, 10);

    let ended = null;
    for (let i = 0; i < 400 && !ended; i += 1) {
      const msg = await sim.step();
      if (msg.event?.kind === 'match_end') ended = msg;
    }
    assert.ok(ended, 'a 5-over match must finish');
    assert.match(ended.event.text, /Next: .+ \(Match 14\)/);

    const done = store.fixtures.find((f) => f._id === live1._id);
    assert.equal(done.status, 'completed');
    assert.equal(done.source, 'live');
    assert.ok(done.result && done.winner && done.scorecard.length === 2);
    assert.equal(done.cycle, 1);
    const live2 = store.fixtures.find((f) => f.status === 'live');
    assert.equal(live2.number, 14);
    assert.equal(live2.cycle, 2);
    assert.notEqual(live2._id, live1._id);
    assert.equal(sim.meta.teams.A.short, live2.teamA.short);
    assert.equal(sim.sim.battingTeam, live2.battingFirst);
    assert.equal(sim.sim.cycle, 2);
    assert.equal(ended.scoreboard.number, 14, 'the final ball already carries the next match scoreboard');
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(store.fixtures.filter((f) => f.status === 'scheduled').length, 10, 'queue topped up');

    // play part of match 14, then "restart" the server: it must continue the same match, same score
    for (let i = 0; i < 17; i += 1) await sim.step();
    const before = JSON.stringify(sim.getSnapshot().scorecard);
    const sim2 = new Simulator({ rng: mulberry32(9) });
    await sim2.init();
    sim2.stop();
    assert.equal(sim2.meta.number, 14);
    assert.equal(JSON.stringify(sim2.getSnapshot().scorecard), before);
    assert.equal(sim2.seq, sim.seq);
    sim.stop();
  } finally {
    restore();
  }
});

test('restart right after a match ended (before the rollover ran) still archives it and starts the next', async () => {
  const { store, restore } = installFakeDb({ maxOvers: 5 });
  store.matchDoc.teams = null;
  try {
    const sim = new Simulator({ rng: mulberry32(21) });
    await sim.init();
    const id = store.fixtures.find((f) => f.status === 'live')._id;
    // play a whole match, but undo the rollover as if the process crashed right after the last ball was stored
    let guard = 0;
    while (store.fixtures.find((f) => f._id === id).status === 'live' && guard++ < 400) await sim.step();
    const fx = store.fixtures.find((f) => f._id === id);
    Object.assign(fx, { status: 'live', result: null, winner: null, scorecard: null, innings: [] });
    store.fixtures.filter((f) => f.number === 2).forEach((f) => Object.assign(f, { status: 'scheduled', number: null, cycle: null }));
    sim.stop();
    const sim2 = new Simulator({ rng: mulberry32(22) });
    await sim2.init();
    sim2.stop();
    assert.equal(store.fixtures.find((f) => f._id === id).status, 'completed');
    assert.equal(sim2.sim.cycle, 2);
  } finally {
    restore();
  }
});

// ---- HTTP API --------------------------------------------------------------

let server;
let base;
let fake;
const users = [];
const orig = {};

async function startApi() {
  fake = installFakeDb({ maxOvers: 20 });
  fake.store.matchDoc.teams = null;
  Object.assign(orig, { findById: User.findById });
  users.push({ _id: 'u1', role: 'fan', name: 'F' }, { _id: 'a1', role: 'admin', name: 'A' });
  User.findById = async (id) => users.find((u) => u._id === id) || null;
  await backfillHistory({ now: NOW });
  simulator.rng = mulberry32(5);
  await simulator.init();
  simulator.stop();
  server = createApp().listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}`;
}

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

before(startApi);
after(() => {
  server.close();
  User.findById = orig.findById;
  fake.restore();
});

test('API: history, live and upcoming lists, filters and paging', async () => {
  const done = await call('GET', '/api/fixtures?status=completed&limit=5');
  assert.equal(done.status, 200);
  assert.equal(done.json.total, 12);
  assert.equal(done.json.fixtures.length, 5);
  assert.equal(done.json.fixtures[0].number, 12, 'newest result first');
  assert.ok(done.json.fixtures[0].result);
  assert.equal(done.json.fixtures[0].scorecard, undefined, 'list rows do not carry the heavy scorecard');

  const page2 = await call('GET', '/api/fixtures?status=completed&limit=5&skip=5');
  assert.equal(page2.json.fixtures[0].number, 7);

  const team = done.json.fixtures[0].teams.A.short;
  const filtered = await call('GET', `/api/fixtures?status=completed&team=${team}`);
  assert.ok(filtered.json.fixtures.length >= 1);
  filtered.json.fixtures.forEach((f) => assert.ok([f.teams.A.short, f.teams.B.short].includes(team)));

  const day = await call('GET', `/api/fixtures?status=completed&from=${encodeURIComponent('2026-12-24T00:00:00+05:30')}&to=${encodeURIComponent('2026-12-25T00:00:00+05:30')}`);
  assert.equal(day.json.total, 4);

  const live = await call('GET', '/api/fixtures?status=live');
  assert.equal(live.json.fixtures.length, 1);
  assert.equal(live.json.fixtures[0].isLive, true);
  const up = await call('GET', '/api/fixtures?status=upcoming');
  assert.equal(up.json.total, 10);
  assert.ok(up.json.fixtures[0].scheduledAt);
  assert.ok(new Date(up.json.fixtures[1].scheduledAt) > new Date(up.json.fixtures[0].scheduledAt));

  assert.equal((await call('GET', '/api/fixtures?status=bogus')).status, 400);
  assert.equal((await call('GET', '/api/fixtures?from=not-a-date')).status, 400);
});

test('API: fixture detail returns scorecard + summaries for results and squads for upcoming; bad ids are 404', async () => {
  const done = (await call('GET', '/api/fixtures?status=completed&limit=1')).json.fixtures[0];
  const d = await call('GET', `/api/fixtures/${done.id}`);
  assert.equal(d.status, 200);
  assert.equal(d.json.fixture.scorecard.length, 2);
  assert.ok(d.json.fixture.scorecard[0].fallOfWickets.every((w) => w.over && w.player));
  assert.equal(d.json.fixture.summaries[1].highlights.length, 3);

  const up = (await call('GET', '/api/fixtures?status=upcoming&limit=1')).json.fixtures[0];
  const u = await call('GET', `/api/fixtures/${up.id}`);
  assert.equal(u.json.fixture.squads.A.length, 11);
  assert.equal(u.json.fixture.scorecard, null);

  assert.equal((await call('GET', '/api/fixtures/nope')).status, 404);
  assert.equal((await call('GET', `/api/fixtures/${'f'.repeat(24)}`)).status, 404);
});

test('API: teams and standings', async () => {
  const t = await call('GET', '/api/teams');
  assert.equal(t.json.teams.length, 8);
  const s = await call('GET', '/api/standings');
  assert.equal(s.status, 200);
  assert.equal(s.json.table.length, 8);
  assert.equal(s.json.table.reduce((n, r) => n + r.played, 0), 24, '12 matches x 2 teams');
  assert.equal(s.json.table.reduce((n, r) => n + r.points, 0), 24, 'a decided match hands out 2 points in total, a tie 1 each');
  for (let i = 1; i < s.json.table.length; i += 1) assert.ok(s.json.table[i - 1].points >= s.json.table[i].points);
});

test('API: only admins can schedule or delete fixtures; validation; 409 for non-upcoming', async () => {
  const fan = signToken({ _id: 'u1', role: 'fan' });
  const admin = signToken({ _id: 'a1', role: 'admin' });
  const body = { teamA: 'MUM', teamB: 'CHE', position: 'next' };

  assert.equal((await call('POST', '/api/fixtures', { body })).status, 401);
  assert.equal((await call('POST', '/api/fixtures', { body, token: fan })).status, 403);
  assert.equal((await call('POST', '/api/fixtures', { body: { teamA: 'MUM', teamB: 'MUM' }, token: admin })).status, 400);
  assert.equal((await call('POST', '/api/fixtures', { body: { teamA: 'XXX', teamB: 'MUM' }, token: admin })).status, 400);
  assert.equal((await call('POST', '/api/fixtures', { body: { ...body, position: 'sideways' }, token: admin })).status, 400);

  const created = await call('POST', '/api/fixtures', { body, token: admin });
  assert.equal(created.status, 201);
  assert.equal(created.json.fixture.status, 'upcoming');
  assert.equal(created.json.fixture.source, 'admin');
  const list = (await call('GET', '/api/fixtures?status=upcoming&limit=3')).json.fixtures;
  assert.equal(list[0].id, created.json.fixture.id, 'position "next" puts it first in the queue');

  assert.equal((await call('DELETE', `/api/fixtures/${created.json.fixture.id}`, { token: fan })).status, 403);
  assert.equal((await call('DELETE', `/api/fixtures/${created.json.fixture.id}`, { token: admin })).status, 200);
  assert.equal((await call('GET', `/api/fixtures/${created.json.fixture.id}`)).status, 404);

  const liveId = (await call('GET', '/api/fixtures?status=live')).json.fixtures[0].id;
  assert.equal((await call('DELETE', `/api/fixtures/${liveId}`, { token: admin })).status, 409);
  const doneId = (await call('GET', '/api/fixtures?status=completed&limit=1')).json.fixtures[0].id;
  assert.equal((await call('DELETE', `/api/fixtures/${doneId}`, { token: admin })).status, 409, 'history is never deletable');
  assert.equal((await call('GET', '/api/fixtures?status=upcoming')).json.total >= 10, true);
});

test('API: /matches reflects the live fixture (teams, number, toss, venue)', async () => {
  const m = await call('GET', '/api/matches');
  const live = m.json.matches[0];
  assert.ok(live.teams.A.name && live.teams.B.name);
  assert.equal(live.scoreboard.number, 13);
  assert.ok(live.scoreboard.toss);
  assert.ok(live.scoreboard.venue);
});
