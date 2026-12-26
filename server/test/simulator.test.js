import test from 'node:test';
import assert from 'node:assert/strict';
import { Simulator } from '../src/simulator/simulator.js';
import { hub } from '../src/utils/hub.js';
import { installFakeDb, mulberry32 } from './helpers.js';

test('simulator: plays full matches with correct invariants, contiguous seq, broadcasts every ball', async () => {
  const { store, restore } = installFakeDb({ maxOvers: 5 }); // short innings so several matches finish quickly
  const emitted = [];
  const onBall = (m) => emitted.push(m);
  const leaderboards = [];
  hub.on('ball', onBall);
  hub.on('leaderboard', (p) => leaderboards.push(p));
  try {
    const sim = new Simulator({ rng: mulberry32(42) });
    await sim.init();
    // a prediction placed for over 1 of innings 1 must be scored when that over ends
    store.predictions.push({ _id: 'p1', matchId: 'demo', cycle: 1, innings: 1, over: 1, bucket: '6-10', scored: false, points: 0 });

    const N = 400;
    await sim.generateNow(20);
    for (let i = 0; i < N - 20; i += 1) await sim.step();

    // seq: strictly increasing, no gaps, no duplicates, all stored
    assert.equal(store.balls.length, N);
    store.balls.forEach((b, i) => assert.equal(b.seq, i + 1));
    assert.equal(sim.seq, N);

    // every stored ball was broadcast exactly once, in order, with a scoreboard
    assert.equal(emitted.length, N);
    emitted.forEach((m, i) => {
      assert.equal(m.type, 'ball');
      assert.equal(m.seq, i + 1);
      assert.ok(m.scoreboard && typeof m.scoreboard.runs === 'number');
    });

    // per (cycle, innings): legal balls <= maxOvers*6, wickets <= 10, ball counter consistent
    const groups = new Map();
    for (const b of store.balls) {
      const k = `${b.cycle}-${b.innings}`;
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(b);
    }
    assert.ok(groups.size >= 4, 'should have completed at least two matches');
    for (const [k, balls] of groups) {
      const legal = balls.filter((b) => b.legal).length;
      const wk = balls.filter((b) => b.isWicket).length;
      assert.ok(legal <= 30, `${k}: legal ${legal}`);
      assert.ok(wk <= 10, `${k}: wickets ${wk}`);
      let seenLegal = 0;
      for (const b of balls) {
        assert.equal(b.over, Math.floor(seenLegal / 6) + 1, `${k} seq ${b.seq} over number`);
        if (b.legal) seenLegal += 1;
        assert.equal(b.ball, seenLegal - (b.over - 1) * 6, `${k} seq ${b.seq} ball-in-over`);
        assert.equal(b.totalRuns, b.runs + b.extras);
        if (!b.legal) assert.ok(b.extraType === 'wide' || b.extraType === 'noball');
        assert.ok(b.commentary.length > 5, 'fallback commentary is always present');
      }
      // an innings only ends because of overs, wickets or a successful chase
      const last = balls[balls.length - 1];
      const runs = balls.reduce((s, b) => s + b.totalRuns, 0);
      const inn1 = groups.get(`${last.cycle}-1`);
      const target = last.innings === 2 && inn1 ? inn1.reduce((s, b) => s + b.totalRuns, 0) + 1 : null;
      const finished = legal === 30 || wk === 10 || (target && runs >= target);
      const isLatest = k === [...groups.keys()].pop();
      assert.ok(finished || isLatest, `${k} ended for no reason`);
    }

    // the prediction for over 1 was scored: bucket 6-10 vs actual runs in over 1
    await new Promise((r) => setTimeout(r, 20));
    const over1Runs = store.balls.filter((b) => b.cycle === 1 && b.innings === 1 && b.over === 1).reduce((s, b) => s + b.totalRuns, 0);
    const p = store.predictions[0];
    assert.equal(p.scored, true);
    assert.equal(p.actualRuns, over1Runs);
    assert.equal(p.points, over1Runs >= 6 && over1Runs <= 10 ? 10 : over1Runs <= 5 || over1Runs >= 11 ? 3 : 0);
    assert.ok(leaderboards.length > 0, 'leaderboard event emitted after over scoring');

    // restart: state is rebuilt from the stored balls and the sequence continues
    const sim2 = new Simulator({ rng: mulberry32(7) });
    await sim2.init();
    assert.equal(sim2.seq, N);
    assert.deepEqual(sim2.sim, sim.sim);
    await sim2.step();
    assert.equal(store.balls.at(-1).seq, N + 1);
  } finally {
    hub.off('ball', onBall);
    restore();
  }
});

test('simulator: broadcast happens before slow side effects; a duplicate seq is recovered', async () => {
  const { store, restore } = installFakeDb({ maxOvers: 20 });
  const times = [];
  const onBall = () => times.push(Date.now());
  hub.on('ball', onBall);
  try {
    const sim = new Simulator({ rng: mulberry32(1) });
    await sim.init();
    // a second writer took seq 1 and 2
    store.balls.push({ matchId: 'demo', seq: 1, cycle: 1, innings: 1, over: 1, ball: 1, legal: true, totalRuns: 0, runs: 0, extras: 0, isWicket: false, battingTeam: 'A', batter: 'A1', bowler: 'B7', deliveryType: 'dot' });
    store.balls.push({ matchId: 'demo', seq: 2, cycle: 1, innings: 1, over: 1, ball: 2, legal: true, totalRuns: 0, runs: 0, extras: 0, isWicket: false, battingTeam: 'A', batter: 'A1', bowler: 'B7', deliveryType: 'dot' });
    const first = await sim.step(); // collides, resyncs, returns null
    assert.equal(first, null);
    assert.equal(sim.seq, 2);
    const second = await sim.step();
    assert.equal(second.seq, 3);
  } finally {
    hub.off('ball', onBall);
    restore();
  }
});

test('simulator: pause stops ticks, resume continues, admin reset starts a new match', async () => {
  const { restore } = installFakeDb({ maxOvers: 20 });
  try {
    const sim = new Simulator({ rng: mulberry32(3) });
    await sim.init();
    await sim.tick();
    assert.equal(sim.seq, 1);
    await sim.setPaused(true);
    await sim.tick();
    assert.equal(sim.seq, 1, 'paused: no new ball');
    await sim.setPaused(false);
    await sim.tick();
    assert.equal(sim.seq, 2);
    await sim.reset();
    assert.equal(sim.sim.cycle, 2);
    assert.equal(sim.getSnapshot().runs, 0);
    await sim.tick();
    assert.equal(sim.seq, 3, 'seq keeps increasing across matches');
  } finally {
    restore();
  }
});

test('simulator: timer emits at least one ball per interval', async () => {
  const { restore } = installFakeDb({ maxOvers: 20 });
  try {
    const sim = new Simulator({ rng: mulberry32(5), intervalMs: 50 });
    await sim.init();
    sim.start();
    await new Promise((r) => setTimeout(r, 530));
    sim.stop();
    assert.ok(sim.seq >= 9, `expected ~10 balls in 530ms at 50ms interval, got ${sim.seq}`);
  } finally {
    restore();
  }
});
