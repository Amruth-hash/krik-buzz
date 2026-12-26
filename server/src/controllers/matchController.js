import { Ball } from '../models/Ball.js';
import { Match } from '../models/Match.js';
import { simulator } from '../simulator/index.js';
import { serializeBall } from '../utils/overMath.js';
import { badRequest } from '../utils/httpError.js';
import { buildScorecard, matchResult } from '../services/scorecard.js';
import { InningsSummary } from '../models/InningsSummary.js';
import { Fixture } from '../models/Fixture.js';

const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));

const summary = (match) => {
  const live = match._id === simulator.matchId && simulator.meta?.teams; // the teams change from match to match
  const teams = live || match.teams || {};
  const t = (x) => (x ? { name: x.name, short: x.short } : null);
  return {
    id: match._id,
    title: live ? simulator.meta.title : match.title,
    status: simulator.meta?.status || match.status,
    maxOvers: match.maxOvers,
    teams: { A: t(teams.A), B: t(teams.B) },
  };
};

export async function listMatches(_req, res) {
  const matches = await Match.find().lean();
  res.json({
    matches: matches.map((m) => ({
      ...summary(m),
      // Only the demo match is simulated, so only it has a live scoreboard.
      scoreboard: m._id === simulator.matchId ? simulator.getSnapshot() : null,
    })),
  });
}

export function getMatch(req, res) {
  res.json({
    match: summary(req.match),
    scoreboard: simulator.getSnapshot(),
    latestSeq: simulator.seq,
  });
}

/**
 * GET /api/matches/:id/balls?since=<seq>
 *   -> { balls: [...] } with seq strictly greater than `since`, ascending.
 * Extras: ?limit=<n> caps the page (default 5000, max 10000); ?last=<n> returns the newest n balls
 * (ascending) which the UI uses for its first paint.
 */
export async function getBalls(req, res) {
  const matchId = req.match._id;
  const { since, last, limit } = req.query;

  if (last !== undefined) {
    const n = clamp(parseInt(last, 10) || 0, 1, 300);
    const rows = await Ball.find({ matchId }).sort({ seq: -1 }).limit(n).lean();
    return res.json({ balls: rows.reverse().map(serializeBall), latestSeq: simulator.seq });
  }

  const sinceSeq = since === undefined ? 0 : Number(since);
  if (!Number.isInteger(sinceSeq) || sinceSeq < 0) throw badRequest('since must be a non-negative integer');
  const max = clamp(parseInt(limit, 10) || 5000, 1, 10000);
  const rows = await Ball.find({ matchId, seq: { $gt: sinceSeq } }).sort({ seq: 1 }).limit(max).lean();
  return res.json({ balls: rows.map(serializeBall), latestSeq: simulator.seq });
}

/**
 * POST /api/matches/:id/simulate   (admin only, enforced in the route)
 * body: { action: "ball" | "burst" | "pause" | "resume" | "reset", count?: 1..20 }
 * Default action is "ball": generate one extra delivery right now.
 */
export async function simulate(req, res) {
  const { action = 'ball', count } = req.body || {};
  let generated = 0;

  switch (action) {
    case 'ball':
      await simulator.generateNow(1);
      generated = 1;
      break;
    case 'burst': {
      generated = clamp(parseInt(count, 10) || 10, 1, 20);
      await simulator.generateNow(generated);
      break;
    }
    case 'pause':
      await simulator.setPaused(true);
      break;
    case 'resume':
      await simulator.setPaused(false);
      break;
    case 'reset':
      await simulator.reset();
      break;
    default:
      throw badRequest('action must be one of: ball, burst, pause, resume, reset');
  }
  res.json({ ok: true, action, generated, status: simulator.meta.status, latestSeq: simulator.seq, scoreboard: simulator.getSnapshot() });
}

/**
 * GET /api/matches/:id/scorecard[?cycle=<n>]
 * Full scorecard (batting with dismissals, fall of wickets, bowling). Without `cycle` it is the match in play;
 * with `cycle` it is an earlier run of the demo match, rebuilt from stored balls.
 */
export async function getScorecard(req, res) {
  const current = simulator.sim.cycle;
  const cycle = req.query.cycle === undefined ? current : Number(req.query.cycle);
  if (!Number.isInteger(cycle) || cycle < 1 || cycle > current) throw badRequest(`cycle must be an integer between 1 and ${current}`);

  if (cycle === current) {
    const snap = simulator.getSnapshot();
    return res.json({ cycle, current: true, scorecard: snap.scorecard, result: matchResult(snap.scorecard, simulator.meta) });
  }
  const archived = await Fixture.findOne({ matchId: req.match._id, cycle }).lean();
  if (archived?.scorecard) return res.json({ cycle, current: false, scorecard: archived.scorecard, result: archived.result, fixtureId: String(archived._id) });
  const balls = await Ball.find({ matchId: req.match._id, cycle }).sort({ seq: 1 }).lean();
  const cards = buildScorecard(simulator.meta, { innings: 3 }, balls); // innings 3 = nothing is live
  return res.json({ cycle, current: false, scorecard: cards, result: matchResult(cards, simulator.meta) });
}

/** GET /api/matches/:id/summaries  -> latest AI innings summaries (3 highlights each). */
export async function getSummaries(req, res) {
  const rows = await InningsSummary.find({ matchId: req.match._id }).sort({ createdAt: -1 }).limit(6).lean();
  res.json({
    summaries: rows.map((r) => ({ matchId: r.matchId, cycle: r.cycle, innings: r.innings, headline: r.headline, highlights: r.highlights, source: r.source })),
  });
}
