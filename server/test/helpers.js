import { Ball } from '../src/models/Ball.js';
import { Match } from '../src/models/Match.js';
import { Prediction } from '../src/models/Prediction.js';
import { User } from '../src/models/User.js';
import { InningsSummary } from '../src/models/InningsSummary.js';
import { Fixture } from '../src/models/Fixture.js';

export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const TEAMS = {
  A: { name: 'Alpha XI', short: 'ALP', players: ['A1', 'A2', 'A3', 'A4', 'A5', 'A6', 'A7', 'A8', 'A9', 'A10', 'A11'] },
  B: { name: 'Beta XI', short: 'BET', players: ['B1', 'B2', 'B3', 'B4', 'B5', 'B6', 'B7', 'B8', 'B9', 'B10', 'B11'] },
};


let idCounter = 0;
const newId = () => (++idCounter).toString(16).padStart(24, '0');
const getPath = (o, path) => path.split('.').reduce((v, k) => (v == null ? v : v[k]), o);
const cmpVal = (v) => (v instanceof Date ? v.getTime() : v);
function matchesDeep(doc, q) {
  return Object.entries(q).every(([k, cond]) => {
    if (k === '$or') return cond.some((c) => matchesDeep(doc, c));
    const v = getPath(doc, k);
    if (cond && typeof cond === 'object' && !(cond instanceof Date) && Object.keys(cond).some((x) => x.startsWith('$'))) {
      return Object.entries(cond).every(([op, x]) => {
        if (op === '$ne') return cmpVal(v ?? null) !== cmpVal(x);
        if (op === '$in') return x.includes(v);
        if (op === '$gt') return v != null && cmpVal(v) > cmpVal(x);
        if (op === '$gte') return v != null && cmpVal(v) >= cmpVal(x);
        if (op === '$lt') return v != null && cmpVal(v) < cmpVal(x);
        throw new Error(`fake db: unsupported operator ${op}`);
      });
    }
    return cmpVal(v ?? null) === cmpVal(cond ?? null) || (cond === null && v === undefined);
  });
}
function applySet(doc, set) {
  for (const [path, val] of Object.entries(set)) {
    const keys = path.split('.');
    let o = doc;
    keys.slice(0, -1).forEach((k) => { o[k] = o[k] ?? {}; o = o[k]; });
    o[keys[keys.length - 1]] = val;
  }
}
function installFakeFixtures(rows) {
  const clone = (x) => structuredClone(x);
  const query = (filter) => {
    let out = rows.filter((r) => matchesDeep(r, filter));
    let single = false;
    const c = {
      sort(spec) {
        const [[k, dir]] = Object.entries(spec);
        out = [...out].sort((a, b) => { const x = cmpVal(getPath(a, k)) ?? -Infinity; const y = cmpVal(getPath(b, k)) ?? -Infinity; return (x < y ? -1 : x > y ? 1 : 0) * dir; });
        return c;
      },
      skip(n) { out = out.slice(n); return c; },
      limit(n) { out = out.slice(0, n); return c; },
      lean: async () => (single ? (out[0] ? clone(out[0]) : null) : out.map(clone)),
      then: (res, rej) => Promise.resolve(single ? out[0] || null : out).then(res, rej),
      _single() { single = true; return c; },
    };
    return c;
  };
  const dupCheck = (doc) => {
    if (doc.number != null && rows.some((r) => r.matchId === doc.matchId && r.number === doc.number)) { const e = new Error('E11000 duplicate key'); e.code = 11000; throw e; }
    if (doc.cycle != null && rows.some((r) => r.matchId === doc.matchId && r.cycle === doc.cycle)) { const e = new Error('E11000 duplicate key'); e.code = 11000; throw e; }
  };
  const add = (d) => { const doc = { matchId: 'demo', status: 'scheduled', number: null, cycle: null, summaries: {}, scorecard: null, ...clone(d), _id: newId() }; dupCheck(doc); rows.push(doc); return doc; };
  Fixture.find = (f = {}) => query(f);
  Fixture.findOne = (f = {}) => query(f)._single();
  Fixture.findById = (id) => query({ _id: String(id) })._single();
  Fixture.countDocuments = async (f = {}) => rows.filter((r) => matchesDeep(r, f)).length;
  Fixture.create = async (d) => add(d);
  Fixture.insertMany = async (docs) => docs.map(add);
  Fixture.updateOne = async (f, u) => { const r = rows.find((x) => matchesDeep(x, f)); if (r) applySet(r, u.$set || {}); return {}; };
  Fixture.deleteOne = async (f) => { const i = rows.findIndex((x) => matchesDeep(x, f)); if (i >= 0) rows.splice(i, 1); return {}; };
  Fixture.findOneAndUpdate = (f, u, opts = {}) => {
    let cand = rows.filter((r) => matchesDeep(r, f));
    if (opts.sort) { const [[k, dir]] = Object.entries(opts.sort); cand = cand.sort((a, b) => ((cmpVal(getPath(a, k)) ?? 0) - (cmpVal(getPath(b, k)) ?? 0)) * dir); }
    const r = cand[0];
    if (r) { const probe = clone(r); applySet(probe, u.$set || {}); dupCheck({ ...probe, _id: undefined, ...(rows.some((x) => x !== r && x.matchId === probe.matchId && x.number === probe.number && probe.number != null) ? {} : { number: null, cycle: null }) }); applySet(r, u.$set || {}); }
    return { lean: async () => (r ? clone(r) : null) };
  };
}

/**
 * Replaces the Mongoose model statics used by the simulator / sockets with an in-memory store,
 * so the real pipeline code can be exercised without a MongoDB server.
 * Returns the store and a restore() function.
 */
export function installFakeDb({ maxOvers = 20 } = {}) {
  const store = { balls: [], predictions: [], matchDoc: { _id: 'demo', title: 'Test', maxOvers, teams: TEAMS, cycle: 1, sim: null, lastResult: null, status: 'live' }, scoreCalls: [], summaries: [], fixtures: [] };
  const orig = {
    create: Ball.create, find: Ball.find, findOne: Ball.findOne, aggregate: Ball.aggregate, exists: Ball.exists,
    mFindById: Match.findById, mUpdateOne: Match.updateOne, mExists: Match.exists, mFind: Match.find,
    fx: Object.fromEntries(['find', 'findOne', 'findById', 'countDocuments', 'create', 'insertMany', 'updateOne', 'deleteOne', 'findOneAndUpdate'].map((k) => [k, Fixture[k]])),
    pFind: Prediction.find, pBulk: Prediction.bulkWrite, pAgg: Prediction.aggregate, uFind: User.find, sUpsert: InningsSummary.findOneAndUpdate, sFind: InningsSummary.find,
  };

  Ball.create = async (doc) => {
    if (store.balls.some((b) => b.matchId === doc.matchId && b.seq === doc.seq)) {
      const e = new Error('E11000 duplicate key');
      e.code = 11000;
      throw e;
    }
    store.balls.push(JSON.parse(JSON.stringify({ ...doc, timestamp: doc.timestamp })));
    return doc;
  };
  const chain = (rows) => {
    let out = [...rows];
    const c = {
      sort(s) {
        const [k, dir] = Object.entries(s)[0];
        out.sort((a, b) => (a[k] - b[k]) * dir);
        return c;
      },
      limit(n) {
        out = out.slice(0, n);
        return c;
      },
      lean: async () => out,
      then: (res, rej) => Promise.resolve(out).then(res, rej),
    };
    return c;
  };
  const matches = (b, q) =>
    Object.entries(q).every(([k, v]) => (v && typeof v === 'object' && '$gt' in v ? b[k] > v.$gt : v && typeof v === 'object' && '$gte' in v ? b[k] >= v.$gte : b[k] === v));
  Ball.find = (q = {}) => chain(store.balls.filter((b) => matches(b, q)));
  Ball.findOne = (q = {}) => ({ sort: (s) => ({ lean: async () => chain(store.balls.filter((b) => matches(b, q))).sort(s).limit(1).lean().then((r) => r[0] || null) }) });
  Ball.aggregate = async (pipeline) => {
    const m = pipeline[0].$match;
    return [{ _id: null, runs: store.balls.filter((b) => matches(b, m)).reduce((s, b) => s + b.totalRuns, 0) }];
  };
  Ball.exists = async (q) => (store.balls.some((b) => matches(b, q)) ? { _id: 1 } : null);
  Match.findById = (id) => ({ lean: async () => (id === 'demo' ? store.matchDoc : null) });
  Match.updateOne = async (_f, update) => {
    Object.assign(store.matchDoc, update.$set);
    return {};
  };
  Match.find = () => ({ lean: async () => [store.matchDoc] });
  Match.exists = async (q) => (q._id === 'demo' ? { _id: 'demo' } : null);
  Prediction.find = (q) => ({ lean: async () => store.predictions.filter((p) => matches(p, q)) });
  Prediction.bulkWrite = async (ops) => {
    store.scoreCalls.push(ops.length);
    for (const op of ops) {
      const p = store.predictions.find((x) => x._id === op.updateOne.filter._id);
      if (p && !p.scored) Object.assign(p, op.updateOne.update.$set);
    }
  };
  Prediction.aggregate = async () => [];
  InningsSummary.findOneAndUpdate = async (f, u) => {
    store.summaries.push({ ...f, ...u.$set });
    return {};
  };
  InningsSummary.find = () => ({ sort: () => ({ limit: () => ({ lean: async () => store.summaries.map((x) => ({ ...x })) }) }) });
  installFakeFixtures(store.fixtures);
  User.find = () => ({ select: () => ({ lean: async () => [] }) });

  const restore = () => {
    Object.assign(Fixture, orig.fx);
    Ball.create = orig.create; Ball.find = orig.find; Ball.findOne = orig.findOne; Ball.aggregate = orig.aggregate; Ball.exists = orig.exists;
    Match.findById = orig.mFindById; Match.updateOne = orig.mUpdateOne; Match.exists = orig.mExists; Match.find = orig.mFind;
    Prediction.find = orig.pFind; Prediction.bulkWrite = orig.pBulk; Prediction.aggregate = orig.pAgg; User.find = orig.uFind; InningsSummary.findOneAndUpdate = orig.sUpsert; InningsSummary.find = orig.sFind;
  };
  return { store, restore };
}
