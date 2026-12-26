import { Fixture } from '../models/Fixture.js';
import { env } from '../config/env.js';
import { advance, freshSim } from '../simulator/simState.js';
import { makeBall } from '../simulator/buildBall.js';
import { buildScorecard, matchOutcome } from './scorecard.js';
import { ruleSummary } from './summary.js';
import { buildFixtureDoc, inningsRows, LEAGUE_MATCH_ID, pairFor } from './fixtures.js';
import { mulberry32 } from '../utils/rng.js';

/**
 * League history from LEAGUE_START_DATE. Matches that "happened" before this server first started are
 * generated once, deterministically, with the same engine that plays live matches, and are stored as
 * source:"backfill". They are simulated archive data, not real cricket. From then on every live match is archived
 * automatically when it ends (see simulator.rollover).
 */
const MATCH_LENGTH_MS = 2.75 * 3600_000; // how long a backfilled match "took"
const SAFETY_CAP = 500;

export function hashSeed(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i += 1) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}

export function slotHours(perDay) {
  const n = Math.max(1, Math.min(8, Math.floor(perDay) || 4));
  if (n === 4) return [10, 14, 18, 21];
  return n === 1 ? [14] : Array.from({ length: n }, (_, i) => Math.round(10 + (i * 11) / (n - 1)));
}

/** Start times (Date) of every slot from `start` ("YYYY-MM-DD", league time zone) whose match has finished by `now`. */
export function pastSlots({ start = env.leagueStart, now = Date.now(), perDay = env.backfillPerDay, tzOffsetMin = env.leagueTzOffsetMin } = {}) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(start);
  if (!m) return [];
  const day0 = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) - tzOffsetMin * 60_000;
  const out = [];
  for (let d = 0; out.length < SAFETY_CAP; d += 1) {
    const dayStart = day0 + d * 86_400_000;
    if (dayStart > now) break;
    for (const h of slotHours(perDay)) {
      const at = dayStart + h * 3600_000;
      if (at + MATCH_LENGTH_MS <= now) out.push(new Date(at));
    }
  }
  return out;
}

/** Plays one whole match instantly. Returns the stored balls, the scorecard, the result and the innings summaries. */
export function simulateMatch({ number, teamA, teamB, battingFirst, maxOvers, rng }) {
  const meta = { id: LEAGUE_MATCH_ID, maxOvers, teams: { A: teamA, B: teamB } };
  let sim = freshSim(number, battingFirst);
  const balls = [];
  let text = null;
  for (let seq = 1; seq <= 1000; seq += 1) {
    const ball = makeBall({ sim, meta, rng, seq, matchId: LEAGUE_MATCH_ID });
    balls.push(ball);
    const r = advance(sim, ball, { maxOvers, teams: meta.teams });
    sim = r.sim;
    if (r.matchEnded) { text = r.text; break; }
  }
  const cards = buildScorecard(meta, { innings: 3 }, balls);
  const outcome = matchOutcome(cards, meta) || { result: text, winner: null };
  const summaries = Object.fromEntries(cards.map((c) => [c.innings, ruleSummary(c)]));
  return { balls, cards, outcome, summaries };
}

/** Creates the missing history once. Safe to call on every start: it does nothing if history already exists. */
export async function backfillHistory({ now = Date.now() } = {}) {
  if (await Fixture.findOne({ matchId: LEAGUE_MATCH_ID, source: 'backfill' }).lean()) return 0;
  const slots = pastSlots({ now });
  const docs = [];
  let prev = null;
  slots.forEach((at, i) => {
    const number = i + 1;
    const rng = mulberry32(hashSeed(`${env.leagueStart}#${number}`));
    const pair = pairFor(prev, rng);
    const base = buildFixtureDoc({ order: number, pair, rng, source: 'backfill' });
    const { cards, outcome, summaries } = simulateMatch({ number, teamA: base.teamA, teamB: base.teamB, battingFirst: base.battingFirst, maxOvers: env.demoOvers, rng });
    docs.push({
      ...base,
      status: 'completed',
      number,
      cycle: null,
      scheduledAt: at,
      startedAt: at,
      completedAt: new Date(at.getTime() + MATCH_LENGTH_MS),
      result: outcome.result,
      winner: outcome.winner,
      innings: inningsRows(cards),
      scorecard: cards,
      summaries,
    });
    prev = base;
  });
  if (docs.length) await Fixture.insertMany(docs);
  console.log(`[history] backfilled ${docs.length} simulated matches since ${env.leagueStart}`);
  return docs.length;
}
