import { oversString, overBallLabel } from '../utils/overMath.js';

const other = (k) => (k === 'A' ? 'B' : 'A');

export function dismissalText(w, bowler) {
  switch (w.kind) {
    case 'bowled': return `b ${bowler}`;
    case 'caught': return `c ${w.fielder || 'fielder'} b ${bowler}`;
    case 'lbw': return `lbw b ${bowler}`;
    case 'stumped': return `st ${w.fielder || 'keeper'} b ${bowler}`;
    case 'run out': return `run out (${w.fielder || 'fielder'})`;
    default: return w.kind;
  }
}

const sr = (runs, balls) => (balls > 0 ? Number(((runs * 100) / balls).toFixed(1)) : 0);

/**
 * Full scorecard for one innings: batting card (with how/when each batter got out), extras,
 * did-not-bat, fall of wickets, bowling figures and runs per over. Built only from stored balls.
 * @param live  true while this is the innings currently being played
 */
export function buildInningsCard(balls, { innings, teamKey, meta, live, sim }) {
  const sorted = [...balls].sort((a, b) => a.seq - b.seq);
  const team = meta.teams[teamKey];
  const stats = new Map();
  const appeared = new Set();
  const bowlers = new Map();
  const overRuns = new Map();
  const extras = { wides: 0, noballs: 0, byes: 0, legbyes: 0 };
  const fow = [];
  let runs = 0;
  let wickets = 0;
  let legal = 0;

  const batter = (name) => {
    if (!stats.has(name)) stats.set(name, { name, runs: 0, balls: 0, fours: 0, sixes: 0, out: false, dismissal: null, outOver: null, outBowler: null, wicketNo: null });
    return stats.get(name);
  };

  for (const b of sorted) {
    runs += b.totalRuns;
    if (b.legal) legal += 1;
    appeared.add(b.batter);
    if (b.nonStriker) appeared.add(b.nonStriker);

    const bt = batter(b.batter);
    if (b.extraType !== 'wide') bt.balls += 1;
    bt.runs += b.runs;
    if (b.runs === 4) bt.fours += 1;
    if (b.runs === 6) bt.sixes += 1;

    if (b.extraType === 'wide') extras.wides += b.extras;
    if (b.extraType === 'noball') extras.noballs += b.extras;
    if (b.extraType === 'bye') extras.byes += b.extras;
    if (b.extraType === 'legbye') extras.legbyes += b.extras;

    const bw = bowlers.get(b.bowler) || { name: b.bowler, legalBalls: 0, runs: 0, wickets: 0, wides: 0, noballs: 0 };
    if (b.legal) bw.legalBalls += 1;
    bw.runs += b.runs + (b.extraType === 'wide' || b.extraType === 'noball' ? b.extras : 0);
    if (b.extraType === 'wide') bw.wides += 1;
    if (b.extraType === 'noball') bw.noballs += 1;
    bowlers.set(b.bowler, bw);

    const or = overRuns.get(b.over) || { over: b.over, runs: 0, wickets: 0 };
    or.runs += b.totalRuns;

    if (b.isWicket && b.wicket) {
      wickets += 1;
      or.wickets += 1;
      if (b.wicket.kind !== 'run out') bw.wickets += 1;
      const out = batter(b.wicket.playerOut);
      appeared.add(b.wicket.playerOut);
      out.out = true;
      out.dismissal = dismissalText(b.wicket, b.bowler);
      out.outOver = overBallLabel(b);
      out.outBowler = b.bowler;
      out.wicketNo = wickets;
      fow.push({ wicket: wickets, runs, player: b.wicket.playerOut, over: overBallLabel(b), overNumber: b.over, bowler: b.bowler, dismissal: out.dismissal, kind: b.wicket.kind });
    }
    overRuns.set(b.over, or);
  }

  if (live && sim) {
    appeared.add(team.players[sim.strikerIdx]);
    appeared.add(team.players[sim.nonStrikerIdx]);
  }

  const batting = [];
  const didNotBat = [];
  team.players.forEach((name) => {
    if (!appeared.has(name)) {
      didNotBat.push(name);
      return;
    }
    const s = batter(name);
    batting.push({
      name,
      runs: s.runs, balls: s.balls, fours: s.fours, sixes: s.sixes, strikeRate: sr(s.runs, s.balls),
      out: s.out,
      status: s.out ? 'out' : live ? 'batting' : 'not out',
      dismissal: s.out ? s.dismissal : live ? 'batting' : 'not out',
      outOver: s.outOver, wicketNo: s.wicketNo,
    });
  });

  const extrasTotal = extras.wides + extras.noballs + extras.byes + extras.legbyes;
  return {
    innings,
    live: Boolean(live),
    team: { key: teamKey, name: team.name, short: team.short },
    runs,
    wickets,
    legalBalls: legal,
    overs: oversString(legal),
    runRate: legal ? Number(((runs * 6) / legal).toFixed(2)) : 0,
    extras: { total: extrasTotal, ...extras },
    batting,
    didNotBat,
    fallOfWickets: fow,
    bowling: [...bowlers.values()].map((b) => ({
      name: b.name, overs: oversString(b.legalBalls), runs: b.runs, wickets: b.wickets, wides: b.wides, noballs: b.noballs,
      economy: b.legalBalls ? Number(((b.runs * 6) / b.legalBalls).toFixed(2)) : 0,
    })),
    overRuns: [...overRuns.values()].sort((a, b) => a.over - b.over),
  };
}

/** Cards for every innings of a match cycle that has started (innings 1 and 2). */
export function buildScorecard(meta, sim, cycleBalls) {
  const cards = [];
  for (const innings of [1, 2]) {
    const balls = cycleBalls.filter((b) => b.innings === innings);
    const live = innings === sim.innings;
    if (!balls.length && !live) continue;
    const teamKey = balls[0]?.battingTeam || sim.battingTeam;
    cards.push(buildInningsCard(balls, { innings, teamKey, meta, live, sim }));
  }
  return cards;
}

/** Result and winner of a finished match, or null while it is still in progress. winner = team short code, or 'TIE'. */
export function matchOutcome(cards, meta) {
  if (cards.length < 2) return null;
  const [a, b] = cards;
  const finished = b.legalBalls >= meta.maxOvers * 6 || b.wickets >= 10 || b.runs > a.runs;
  if (!finished) return null;
  if (b.runs > a.runs) return { result: `${b.team.name} won by ${10 - b.wickets} wicket${10 - b.wickets === 1 ? '' : 's'}`, winner: b.team.short };
  if (b.runs === a.runs) return { result: 'Match tied', winner: 'TIE' };
  const diff = a.runs - b.runs;
  return { result: `${a.team.name} won by ${diff} run${diff === 1 ? '' : 's'}`, winner: a.team.short };
}

/** Result text for a finished match, or null while it is still in progress. */
export function matchResult(cards, meta) {
  return matchOutcome(cards, meta)?.result ?? null;
}

export { other };
