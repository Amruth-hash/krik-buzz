import { ballLabel, oversString, runRate } from '../utils/overMath.js';

function summariseOver(balls, number) {
  const inOver = balls.filter((b) => b.over === number);
  return {
    number,
    runs: inOver.reduce((s, b) => s + b.totalRuns, 0),
    wickets: inOver.filter((b) => b.isWicket).length,
    legalBalls: inOver.filter((b) => b.legal).length,
    balls: inOver.map(ballLabel),
  };
}

/**
 * Pure scoreboard calculation for ONE innings. `balls` must be that innings' deliveries.
 * Only legal deliveries (not wides / no-balls) advance the over count.
 */
export function computeInnings(balls, { maxOvers = 20, target = null } = {}) {
  const sorted = [...balls].sort((a, b) => a.seq - b.seq);

  let runs = 0;
  let wickets = 0;
  let legalBalls = 0;
  let extras = 0;
  const batters = new Map();
  const bowlers = new Map();

  for (const b of sorted) {
    runs += b.totalRuns;
    extras += b.extras;
    if (b.legal) legalBalls += 1;
    if (b.isWicket) wickets += 1;

    // batter
    const bt = batters.get(b.batter) || { name: b.batter, runs: 0, balls: 0, fours: 0, sixes: 0, out: false, dismissal: null };
    if (b.extraType !== 'wide') bt.balls += 1;
    bt.runs += b.runs;
    if (b.runs === 4) bt.fours += 1;
    if (b.runs === 6) bt.sixes += 1;
    batters.set(b.batter, bt);
    if (b.isWicket && b.wicket) {
      const out = batters.get(b.wicket.playerOut) || { name: b.wicket.playerOut, runs: 0, balls: 0, fours: 0, sixes: 0, out: false, dismissal: null };
      out.out = true;
      out.dismissal = b.wicket.kind;
      batters.set(b.wicket.playerOut, out);
    }

    // bowler (byes and leg byes are not charged to the bowler)
    const bw = bowlers.get(b.bowler) || { name: b.bowler, legalBalls: 0, runs: 0, wickets: 0 };
    if (b.legal) bw.legalBalls += 1;
    bw.runs += b.runs + (b.extraType === 'wide' || b.extraType === 'noball' ? b.extras : 0);
    if (b.isWicket && b.wicket?.kind !== 'run out') bw.wickets += 1;
    bowlers.set(b.bowler, bw);
  }

  const currentOverNumber = Math.floor(legalBalls / 6) + 1;
  const currentOver = summariseOver(sorted, currentOverNumber);
  const previousOver = currentOverNumber > 1 ? summariseOver(sorted, currentOverNumber - 1) : null;
  const overHistory = [];
  for (let n = Math.max(1, currentOverNumber - 6); n < currentOverNumber; n += 1) overHistory.push(summariseOver(sorted, n));

  const ballsRemaining = Math.max(0, maxOvers * 6 - legalBalls);
  const out = {
    runs,
    wickets,
    legalBalls,
    overs: oversString(legalBalls),
    runRate: runRate(runs, legalBalls),
    extras,
    currentOver,
    previousOver,
    overHistory,
    batters: [...batters.values()],
    bowlers: [...bowlers.values()].map((b) => ({ ...b, overs: oversString(b.legalBalls) })),
    ballsRemaining,
    target: null,
    runsNeeded: null,
    requiredRate: null,
  };
  if (target) {
    out.target = target;
    out.runsNeeded = Math.max(0, target - runs);
    out.requiredRate = ballsRemaining > 0 ? Number(((out.runsNeeded * 6) / ballsRemaining).toFixed(2)) : null;
  }
  return out;
}
