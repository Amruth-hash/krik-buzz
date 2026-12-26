import mongoose from 'mongoose';
import { Fixture } from '../models/Fixture.js';
import { env } from '../config/env.js';
import { TEAM_POOL, teamByKey } from '../utils/teams.js';
import { badRequest, conflict, notFound } from '../utils/httpError.js';

/**
 * The league schedule. A rolling queue of upcoming fixtures is kept topped up, the simulator takes the
 * next one when a match ends, and every finished match is archived on its Fixture document.
 */
export const LEAGUE_MATCH_ID = 'demo';
export const UPCOMING_TARGET = 10;

const other = (k) => (k === 'A' ? 'B' : 'A');
const snap = (t) => ({ key: t.key, name: t.name, short: t.short, city: t.city, venue: t.venue, players: [...t.players] });
const pick = (arr, rng) => arr[Math.min(arr.length - 1, Math.floor(rng() * arr.length))];

/** Rough wall-clock length of one match: both innings (plus a few extras) at one delivery per tick. */
export function estimateMatchMs(maxOvers = env.demoOvers, intervalMs = env.simIntervalMs) {
  return 2 * (maxOvers * 6 + 6) * intervalMs;
}

/** Picks the two teams for the next fixture. Neither team may have played the previous fixture. */
export function pairFor(prev, rng = Math.random) {
  const busy = new Set(prev ? [prev.teamA?.short, prev.teamB?.short] : []);
  let pool = TEAM_POOL.filter((t) => !busy.has(t.short));
  if (pool.length < 2) pool = [...TEAM_POOL];
  const a = pick(pool, rng);
  const b = pick(pool.filter((t) => t.key !== a.key), rng);
  return [a, b];
}

export function tossFor(teamA, teamB, rng = Math.random) {
  const winner = rng() < 0.5 ? 'A' : 'B';
  const decision = rng() < 0.5 ? 'bat' : 'bowl';
  const team = winner === 'A' ? teamA : teamB;
  return { battingFirst: decision === 'bat' ? winner : other(winner), toss: `${team.name} won the toss and elected to ${decision} first` };
}

export function buildFixtureDoc({ order, pair, rng = Math.random, source = 'live', scheduledAt = null, battingFirst, toss }) {
  const [a, b] = pair;
  const t = battingFirst ? { battingFirst, toss } : tossFor(a, b, rng);
  return {
    matchId: LEAGUE_MATCH_ID,
    order,
    title: `${a.name} vs ${b.name}`,
    venue: a.venue, // team A is the home side
    teamA: snap(a),
    teamB: snap(b),
    battingFirst: t.battingFirst,
    toss: t.toss,
    status: 'scheduled',
    scheduledAt,
    source,
  };
}

const q = (extra = {}) => ({ matchId: LEAGUE_MATCH_ID, ...extra });

export async function ensureUpcoming(count = UPCOMING_TARGET, rng = Math.random) {
  const scheduled = await Fixture.find(q({ status: 'scheduled' })).sort({ order: 1 }).lean();
  const need = count - scheduled.length;
  if (need <= 0) return 0;
  let prev =
    scheduled[scheduled.length - 1] ||
    (await Fixture.findOne(q({ status: 'live' })).lean()) ||
    (await Fixture.findOne(q({ status: 'completed' })).sort({ completedAt: -1 }).lean());
  const top = await Fixture.findOne(q()).sort({ order: -1 }).lean();
  let order = top?.order ?? 0;
  const docs = [];
  for (let i = 0; i < need; i += 1) {
    order += 1;
    const doc = buildFixtureDoc({ order, pair: pairFor(prev, rng), rng });
    docs.push(doc);
    prev = doc;
  }
  await Fixture.insertMany(docs);
  return docs.length;
}

/** Re-estimates every upcoming start time: the live match ends about one match-length after it began. */
export async function reflowSchedule(now = Date.now()) {
  const est = estimateMatchMs();
  const live = await Fixture.findOne(q({ status: 'live' })).lean();
  let t = live?.startedAt ? Math.max(now, new Date(live.startedAt).getTime() + est) : now;
  const list = await Fixture.find(q({ status: 'scheduled' })).sort({ order: 1 }).lean();
  await Promise.all(
    list.map((f) => {
      const at = new Date(t);
      t += est;
      return Fixture.updateOne({ _id: f._id }, { $set: { scheduledAt: at } });
    })
  );
}

export async function refreshSchedule() {
  await ensureUpcoming();
  await reflowSchedule();
}

export async function nextNumber() {
  const last = await Fixture.findOne(q({ number: { $ne: null } })).sort({ number: -1 }).lean();
  return (last?.number || 0) + 1;
}

export const getLiveFixture = () => Fixture.findOne(q({ status: 'live' })).lean();

/** Moves the next scheduled fixture to live. Returns the fixture, or null when the queue is empty. */
export async function activateNext({ cycle }) {
  const number = await nextNumber();
  return Fixture.findOneAndUpdate(
    q({ status: 'scheduled' }),
    { $set: { status: 'live', startedAt: new Date(), cycle, number } },
    { sort: { order: 1 }, new: true }
  ).lean();
}

export async function activateNextOrCreate({ cycle }) {
  let fx = await activateNext({ cycle });
  if (!fx) {
    await ensureUpcoming(1);
    fx = await activateNext({ cycle });
  }
  return fx;
}

/** Creates the live fixture for a match that already exists without one (old database, or fixed teams). */
export async function createLiveFixture({ teamA, teamB, cycle, battingFirst, toss = null }) {
  const doc = buildFixtureDoc({ order: 0, pair: [teamA, teamB], battingFirst, toss });
  const created = await Fixture.create({ ...doc, status: 'live', number: await nextNumber(), cycle, startedAt: new Date(), scheduledAt: new Date() });
  return created.toObject ? created.toObject() : created;
}

export const inningsRows = (cards) =>
  cards.map((c) => ({ teamKey: c.team.key, teamShort: c.team.short, teamName: c.team.name, runs: c.runs, wickets: c.wickets, legalBalls: c.legalBalls, overs: c.overs, allOut: c.wickets >= 10 }));

export function finalizeFixture(id, { cards, outcome }) {
  return Fixture.updateOne(
    { _id: id },
    { $set: { status: 'completed', completedAt: new Date(), result: outcome.result, winner: outcome.winner, innings: inningsRows(cards), scorecard: cards } }
  );
}

export function abandonFixture(id, reason = 'Abandoned by admin') {
  return Fixture.updateOne({ _id: id }, { $set: { status: 'abandoned', completedAt: new Date(), result: reason } });
}

// ---- API shapes -----------------------------------------------------------

const publicTeam = (t) => (t ? { key: t.key, name: t.name, short: t.short, city: t.city, venue: t.venue } : null);

export function toDTO(f, { detail = false } = {}) {
  const dto = {
    id: String(f._id),
    number: f.number ?? null,
    title: f.title,
    venue: f.venue,
    status: f.status === 'scheduled' ? 'upcoming' : f.status,
    teams: { A: publicTeam(f.teamA), B: publicTeam(f.teamB) },
    battingFirst: f.battingFirst,
    toss: f.toss,
    scheduledAt: f.scheduledAt || null,
    startedAt: f.startedAt || null,
    completedAt: f.completedAt || null,
    result: f.result || null,
    winner: f.winner || null,
    innings: f.innings || [],
    source: f.source,
    isLive: f.status === 'live',
  };
  if (detail) {
    dto.scorecard = f.scorecard || null;
    dto.summaries = f.summaries || {};
    dto.squads = f.status === 'completed' ? null : { A: f.teamA?.players || [], B: f.teamB?.players || [] };
  }
  return dto;
}

const STATUS = { live: 'live', upcoming: 'scheduled', scheduled: 'scheduled', completed: 'completed' };

export async function listFixtures({ status, team, from, to, limit, skip } = {}) {
  const filter = q();
  if (status !== undefined) {
    if (!STATUS[status]) throw badRequest('status must be live, upcoming or completed');
    filter.status = STATUS[status];
  }
  if (team) filter.$or = [{ 'teamA.short': String(team).toUpperCase() }, { 'teamB.short': String(team).toUpperCase() }];
  const field = filter.status === 'completed' ? 'completedAt' : 'scheduledAt';
  const range = {};
  for (const [k, v, op] of [['from', from, '$gte'], ['to', to, '$lt']]) {
    if (v === undefined || v === '') continue;
    const d = new Date(v);
    if (Number.isNaN(d.getTime())) throw badRequest(`${k} must be a valid date`);
    range[op] = d;
  }
  if (Object.keys(range).length) filter[field] = range;

  const lim = Math.min(100, Math.max(1, parseInt(limit, 10) || 20));
  const sk = Math.max(0, parseInt(skip, 10) || 0);
  const sort = filter.status === 'scheduled' ? { order: 1 } : filter.status === 'completed' ? { completedAt: -1 } : { startedAt: -1 };
  const [rows, total] = await Promise.all([Fixture.find(filter).sort(sort).skip(sk).limit(lim).lean(), Fixture.countDocuments(filter)]);
  return { fixtures: rows.map((f) => toDTO(f)), total, limit: lim, skip: sk };
}

export async function getFixture(id) {
  if (!mongoose.isValidObjectId(id)) throw notFound('Fixture not found');
  const f = await Fixture.findById(id).lean();
  if (!f || f.matchId !== LEAGUE_MATCH_ID) throw notFound('Fixture not found');
  return toDTO(f, { detail: true });
}

/** Admin: schedule a specific pairing as the next match or at the end of the queue. */
export async function scheduleFixture({ teamA, teamB, position = 'end', rng = Math.random } = {}) {
  const a = teamByKey(teamA);
  const b = teamByKey(teamB);
  if (!a || !b) throw badRequest(`teamA and teamB must be team codes: ${TEAM_POOL.map((t) => t.short).join(', ')}`);
  if (a.key === b.key) throw badRequest('A team cannot play itself');
  if (!['next', 'end'].includes(position)) throw badRequest('position must be "next" or "end"');

  const scheduled = await Fixture.find(q({ status: 'scheduled' })).sort({ order: 1 }).lean();
  const top = await Fixture.findOne(q()).sort({ order: -1 }).lean();
  const order = position === 'next' && scheduled.length ? scheduled[0].order - 0.5 : (top?.order ?? 0) + 1;
  const doc = await Fixture.create(buildFixtureDoc({ order, pair: [a, b], rng, source: 'admin' }));
  await refreshSchedule();
  return toDTO((await Fixture.findById(doc._id).lean()) || (doc.toObject ? doc.toObject() : doc));
}

export async function deleteScheduled(id) {
  if (!mongoose.isValidObjectId(id)) throw notFound('Fixture not found');
  const f = await Fixture.findById(id).lean();
  if (!f || f.matchId !== LEAGUE_MATCH_ID) throw notFound('Fixture not found');
  if (f.status !== 'scheduled') {
    throw conflict('Only upcoming fixtures can be removed');
  }
  await Fixture.deleteOne({ _id: f._id });
  await refreshSchedule();
}
