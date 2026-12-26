import { computeInnings } from './scoreboard.js';
import { buildScorecard } from './scorecard.js';
import { bowlerForOver } from '../simulator/ballGenerator.js';
import { oversString } from '../utils/overMath.js';

const other = (t) => (t === 'A' ? 'B' : 'A');
const teamInfo = (meta, key) => ({ key, name: meta.teams[key].name, short: meta.teams[key].short });

const zeroBatter = (name) => ({ name, runs: 0, balls: 0, fours: 0, sixes: 0, out: false });

/**
 * Builds the full client-facing scoreboard snapshot.
 * @param meta       { id, title, maxOvers, teams, status, lastResult }
 * @param sim        current simulator state (see simState.js)
 * @param cycleBalls all deliveries of the current match cycle (any order)
 */
export function buildSnapshot(meta, sim, cycleBalls) {
  const innBalls = cycleBalls.filter((b) => b.innings === sim.innings);
  const stats = computeInnings(innBalls, { maxOvers: meta.maxOvers, target: sim.target });

  const batTeam = meta.teams[sim.battingTeam];
  const bowlTeam = meta.teams[other(sim.battingTeam)];
  const byName = new Map(stats.batters.map((b) => [b.name, b]));
  const strikerName = batTeam.players[sim.strikerIdx];
  const nonStrikerName = batTeam.players[sim.nonStrikerIdx];
  const currentBowlerName = bowlerForOver(bowlTeam.players, stats.currentOver.number);
  const bowlerStats = stats.bowlers.find((b) => b.name === currentBowlerName) || {
    name: currentBowlerName,
    overs: '0.0',
    runs: 0,
    wickets: 0,
  };

  // The upcoming over that fans may still predict: current over if nothing bowled in it yet, else the next one.
  const started = stats.currentOver.balls.length > 0;
  const nextOver = started ? stats.currentOver.number + 1 : stats.currentOver.number;
  const predictionOver = nextOver <= meta.maxOvers ? { innings: sim.innings, over: nextOver } : null;

  const first = sim.firstInnings
    ? { team: teamInfo(meta, sim.firstInnings.team), runs: sim.firstInnings.runs, wickets: sim.firstInnings.wickets, overs: sim.firstInnings.overs }
    : null;

  const scorecard = buildScorecard(meta, sim, cycleBalls);
  const curCard = scorecard.find((c) => c.innings === sim.innings);
  const lastWicket = curCard?.fallOfWickets.length ? curCard.fallOfWickets[curCard.fallOfWickets.length - 1] : null;

  return {
    matchId: meta.id,
    title: meta.title,
    number: meta.number ?? null,
    venue: meta.venue || null,
    toss: meta.toss || null,
    fixtureId: meta.fixture || null,
    status: meta.status,
    cycle: sim.cycle,
    innings: sim.innings,
    maxOvers: meta.maxOvers,
    battingTeam: teamInfo(meta, sim.battingTeam),
    bowlingTeam: teamInfo(meta, other(sim.battingTeam)),
    runs: stats.runs,
    wickets: stats.wickets,
    legalBalls: stats.legalBalls,
    overs: stats.overs,
    runRate: stats.runRate,
    extras: stats.extras,
    currentOver: stats.currentOver,
    previousOver: stats.previousOver,
    overHistory: stats.overHistory,
    striker: byName.get(strikerName) || zeroBatter(strikerName),
    nonStriker: byName.get(nonStrikerName) || zeroBatter(nonStrikerName),
    bowler: bowlerStats,
    batters: stats.batters,
    bowlers: stats.bowlers,
    target: stats.target,
    runsNeeded: stats.runsNeeded,
    ballsRemaining: stats.ballsRemaining,
    requiredRate: stats.requiredRate,
    firstInnings: first,
    predictionOver,
    scorecard,
    lastWicket,
    lastResult: meta.lastResult || null,
  };
}

export { oversString };
