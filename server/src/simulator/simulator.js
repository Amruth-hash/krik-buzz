import { Ball } from '../models/Ball.js';
import { Match } from '../models/Match.js';
import { makeBall } from './buildBall.js';
import { advance, freshSim, replay } from './simState.js';
import { buildSnapshot } from '../services/matchState.js';
import { enqueueCommentary } from '../services/commentary.js';
import { getLeaderboard, scoreOver } from '../services/predictions.js';
import { buildInningsCard, buildScorecard, matchOutcome } from '../services/scorecard.js';
import { abandonFixture, activateNextOrCreate, createLiveFixture, finalizeFixture, getLiveFixture, pairFor, refreshSchedule, tossFor } from '../services/fixtures.js';
import { generateSummary } from '../services/summary.js';
import { fallbackCommentary } from '../utils/fallbackCommentary.js';
import { oversString, serializeBall } from '../utils/overMath.js';
import { hub } from '../utils/hub.js';

/**
 * Always-live ball simulator for one match.
 *
 * Per delivery (see step()):
 *   1. build the ball from the state machine            (pure, simState.js / ballGenerator.js)
 *   2. INSERT into MongoDB                              (unique index on matchId+seq)
 *   3. update in-memory state + build scoreboard
 *   4. hub.emit('ball')  -> WebSocket broadcast         (nothing awaited before this)
 *   5. fire-and-forget: AI commentary, over scoring + leaderboard
 *   6. persist match state
 * Nothing slow (AI, scoring) sits between steps 2 and 4, so fans get each ball in well under 1s.
 */
const RECENT_MAX = 2000;

export class Simulator {
  constructor({ matchId = 'demo', intervalMs = 3000, rng = Math.random } = {}) {
    this.matchId = matchId;
    this.intervalMs = intervalMs;
    this.rng = rng;
    this.timer = null;
    this.ticking = false;
    this.lock = Promise.resolve();
    this.seq = 0;
    this.meta = null;
    this.sim = null;
    this.cycleBalls = [];
    this.recent = []; // ring buffer of the latest serialised balls, serves reconnect catch-up from memory
    this.onCommentary = (p) => {
      const r = this.recent.find((b) => b.seq === p.seq);
      if (r && p.matchId === this.matchId) {
        r.commentary = p.text;
        r.commentarySource = p.source;
      }
    };
  }

  get paused() {
    return this.meta?.status === 'paused';
  }

  /** Copies a fixture into the live match metadata (teams, title, venue, toss, number). */
  applyFixture(fx) {
    const team = (t) => ({ key: t.key, name: t.name, short: t.short, city: t.city, venue: t.venue, players: [...t.players] });
    Object.assign(this.meta, {
      teams: { A: team(fx.teamA), B: team(fx.teamB) },
      title: fx.title,
      venue: fx.venue,
      toss: fx.toss,
      number: fx.number,
      fixture: String(fx._id),
      battingFirst: fx.battingFirst,
    });
  }

  /** A live fixture for a match that has none yet: an older database, a fixed-team match, or a brand new league. */
  async fixtureForExistingMatch(doc, lastBall) {
    const cycle = lastBall ? lastBall.cycle : doc.cycle || 1;
    const a = doc.teams?.A;
    const b = doc.teams?.B;
    if (a?.players?.length >= 11 && b?.players?.length >= 11) {
      const snap = (t) => ({ key: t.short, name: t.name, short: t.short, city: '', venue: '', players: t.players });
      return createLiveFixture({ teamA: snap(a), teamB: snap(b), cycle, battingFirst: cycle % 2 === 1 ? 'A' : 'B' });
    }
    await refreshSchedule();
    return activateNextOrCreate({ cycle });
  }

  async init() {
    const doc = await Match.findById(this.matchId).lean();
    if (!doc) throw new Error(`Match ${this.matchId} does not exist`);
    this.meta = { id: doc._id, title: doc.title, maxOvers: doc.maxOvers, teams: null, status: 'live', lastResult: doc.lastResult || null, fixture: null };

    const last = await Ball.findOne({ matchId: this.matchId }).sort({ seq: -1 }).lean();
    this.seq = last ? last.seq : 0;

    const fx = (await getLiveFixture()) || (await this.fixtureForExistingMatch(doc, last));
    this.applyFixture(fx);
    const cycle = fx.cycle;
    this.cycleBalls = await Ball.find({ matchId: this.matchId, cycle }).sort({ seq: 1 }).lean();

    // Rebuild state from stored balls so a restart continues exactly where the match left off.
    const rebuilt = replay(cycle, this.cycleBalls, { maxOvers: this.meta.maxOvers, teams: this.meta.teams }, fx.battingFirst);
    this.sim = rebuilt.sim;
    if (this.sim.cycle !== cycle) {
      // the stored match had finished just before the restart: archive it and start the next one
      await this.rollover({ ...this.meta }, this.cycleBalls, rebuilt.lastResult);
    }
    const tail = await Ball.find({ matchId: this.matchId, seq: { $gt: Math.max(0, this.seq - RECENT_MAX) } }).sort({ seq: 1 }).lean();
    this.recent = tail.map(serializeBall);
    hub.on('commentary', this.onCommentary);
    await refreshSchedule();
    await this.persist();
  }

  /**
   * The match just ended: archive it (result, winner, full scorecard) on its fixture, take the next scheduled
   * fixture live and reset the state machine for it. `finished` is the metadata of the match that ended.
   */
  async rollover(finished, balls, text) {
    const cards = buildScorecard(finished, { innings: 3 }, balls); // innings 3 = nothing is live
    const outcome = matchOutcome(cards, finished) || { result: text, winner: null };
    if (finished.fixture) await finalizeFixture(finished.fixture, { cards, outcome });
    const nextCycle = this.sim.cycle;
    const fx = await activateNextOrCreate({ cycle: nextCycle });
    this.applyFixture(fx);
    this.sim = freshSim(nextCycle, fx.battingFirst);
    this.cycleBalls = [];
    this.meta.lastResult = outcome.result;
    return fx;
  }

  persist() {
    return Match.updateOne(
      { _id: this.matchId },
      { $set: { sim: this.sim, cycle: this.sim.cycle, lastResult: this.meta.lastResult, status: this.meta.status, teams: this.meta.teams, title: this.meta.title } }
    );
  }

  getSnapshot() {
    return buildSnapshot(this.meta, this.sim, this.cycleBalls);
  }

  // ---- scheduling -------------------------------------------------------

  start() {
    if (this.timer) return;
    this.timer = setInterval(() => this.tick(), this.intervalMs);
    console.log(`[sim] ${this.matchId} running, one delivery every ${this.intervalMs}ms`);
  }

  stop() {
    clearInterval(this.timer);
    this.timer = null;
    hub.off('commentary', this.onCommentary);
  }

  withLock(fn) {
    const run = this.lock.then(fn, fn);
    this.lock = run.catch(() => {});
    return run;
  }

  async tick() {
    if (this.paused || this.ticking) return; // never queue up ticks if one is slow
    this.ticking = true;
    try {
      await this.withLock(() => this.step());
    } catch (err) {
      console.error('[sim] tick failed:', err.message);
    } finally {
      this.ticking = false;
    }
  }

  // ---- admin controls ---------------------------------------------------

  /** Generate `count` extra deliveries immediately (admin "simulate"). */
  generateNow(count = 1) {
    return this.withLock(async () => {
      let last = null;
      for (let i = 0; i < count; i += 1) last = (await this.step()) || last;
      return last;
    });
  }

  async setPaused(paused) {
    this.meta.status = paused ? 'paused' : 'live';
    await this.persist();
    hub.emit('match', { matchId: this.matchId, snapshot: this.getSnapshot(), text: paused ? 'Simulation paused by admin' : 'Simulation resumed' });
  }

  reset() {
    return this.withLock(async () => {
      if (this.meta.fixture) await abandonFixture(this.meta.fixture);
      const nextCycle = this.sim.cycle + 1;
      const fx = await activateNextOrCreate({ cycle: nextCycle });
      this.applyFixture(fx);
      this.sim = freshSim(nextCycle, fx.battingFirst);
      this.cycleBalls = [];
      this.meta.lastResult = 'Previous match abandoned by admin';
      await this.persist();
      hub.emit('match', { matchId: this.matchId, snapshot: this.getSnapshot(), text: `A new match has started: ${fx.title}` });
      refreshSchedule().catch((err) => console.error('[sim] schedule refresh failed:', err.message));
    });
  }

  // ---- one delivery -----------------------------------------------------

  async resyncSeq() {
    const last = await Ball.findOne({ matchId: this.matchId }).sort({ seq: -1 }).lean();
    this.seq = last ? last.seq : 0;
  }

  async step() {
    const { sim, meta } = this;
    const ball = makeBall({ sim, meta, rng: this.rng, seq: this.seq + 1, matchId: this.matchId });
    const over = ball.over;
    const legalAfter = sim.legal + (ball.legal ? 1 : 0);
    ball.commentary = fallbackCommentary(ball);
    ball.commentarySource = 'fallback';

    try {
      await Ball.create(ball);
    } catch (err) {
      if (err?.code === 11000) {
        await this.resyncSeq(); // another writer used this seq; pick up from the database
        return null;
      }
      throw err;
    }
    this.seq = ball.seq;

    // ---- synchronous section: update state, build message, broadcast ----
    this.cycleBalls.push(ball);
    const sb = serializeBall(ball);
    this.recent.push(sb);
    if (this.recent.length > RECENT_MAX) this.recent.shift();
    const inningsBalls = this.cycleBalls.filter((b) => b.innings === ball.innings); // before a match-end clears the cycle
    const scoreAfter = `${sim.runs + ball.totalRuns}/${sim.wickets + (ball.isWicket ? 1 : 0)} after ${oversString(legalAfter)} overs`;
    const result = advance(sim, ball, { maxOvers: meta.maxOvers, teams: meta.teams });
    this.sim = result.sim;
    let eventText = result.text;
    let rolled = false;
    if (result.matchEnded) {
      const finished = { ...meta };
      const finishedBalls = this.cycleBalls;
      // archive + start the next fixture before broadcasting, so the message carries the new match's scoreboard
      const next = await this.rollover(finished, finishedBalls, result.text);
      eventText = `${this.meta.lastResult}. Next: ${next.title} (Match ${next.number}).`;
      rolled = true;
    }
    const message = {
      type: 'ball',
      ...sb, // ball fields at top level too (seq, over, batter, runs ...)
      ball: sb,
      scoreboard: this.getSnapshot(),
      event: result.inningsEnded ? { kind: result.matchEnded ? 'match_end' : 'innings_end', text: eventText } : null,
    };
    hub.emit('ball', message);

    // ---- everything below is off the critical path ----
    enqueueCommentary(ball, { scoreAfter });
    if (result.inningsEnded || (ball.legal && ball.ball === 6)) {
      this.scoreAndPublish(ball).catch((err) => console.error('[sim] scoring failed:', err.message));
    }
    if (result.inningsEnded) {
      const card = buildInningsCard(inningsBalls, { innings: ball.innings, teamKey: ball.battingTeam, meta, live: false });
      generateSummary({ matchId: this.matchId, cycle: ball.cycle, innings: ball.innings, card }); // G2, async, never throws
    }
    if (rolled) refreshSchedule().catch((err) => console.error('[sim] schedule refresh failed:', err.message));
    await this.persist();
    return message;
  }

  async scoreAndPublish(ball) {
    await scoreOver({ matchId: this.matchId, cycle: ball.cycle, innings: ball.innings, over: ball.over });
    const leaderboard = await getLeaderboard(this.matchId);
    hub.emit('leaderboard', { matchId: this.matchId, leaderboard, over: ball.over, innings: ball.innings });
  }
}
