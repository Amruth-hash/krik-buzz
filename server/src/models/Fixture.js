import mongoose from 'mongoose';

const teamSnap = new mongoose.Schema(
  { key: String, name: String, short: String, city: String, venue: String, players: [String] },
  { _id: false }
);

const inningsSchema = new mongoose.Schema(
  { teamKey: String, teamShort: String, teamName: String, runs: Number, wickets: Number, legalBalls: Number, overs: String, allOut: Boolean },
  { _id: false }
);

/**
 * A scheduled, live or finished match of the league. Completed fixtures keep their result and the
 * full scorecard permanently, which is what the history, results and points-table pages read.
 *   scheduled -> live -> completed   (or abandoned when an admin resets the live match)
 */
const fixtureSchema = new mongoose.Schema(
  {
    matchId: { type: String, default: 'demo' },
    order: { type: Number, required: true }, // queue position; the lowest scheduled order plays next
    number: { type: Number, default: null }, // league match number, assigned when the match starts
    cycle: { type: Number, default: null }, // the simulator cycle that played it (balls are stored under it)
    title: String,
    venue: String,
    teamA: teamSnap,
    teamB: teamSnap,
    battingFirst: { type: String, enum: ['A', 'B'], default: 'A' },
    toss: String,
    status: { type: String, enum: ['scheduled', 'live', 'completed', 'abandoned'], default: 'scheduled' },
    scheduledAt: Date,
    startedAt: Date,
    completedAt: Date,
    result: { type: String, default: null },
    winner: { type: String, default: null }, // team short code, 'TIE', or null
    innings: [inningsSchema],
    scorecard: { type: mongoose.Schema.Types.Mixed, default: null },
    summaries: { type: mongoose.Schema.Types.Mixed, default: {} }, // { "1": {...}, "2": {...} } AI / auto innings summaries
    source: { type: String, enum: ['live', 'backfill', 'admin'], default: 'live' },
  },
  { timestamps: true }
);

fixtureSchema.index({ matchId: 1, status: 1, order: 1 });
fixtureSchema.index({ matchId: 1, startedAt: -1 });
fixtureSchema.index({ matchId: 1, cycle: 1 }, { unique: true, partialFilterExpression: { cycle: { $type: 'number' } } });
fixtureSchema.index({ matchId: 1, number: 1 }, { unique: true, partialFilterExpression: { number: { $type: 'number' } } });

export const Fixture = mongoose.model('Fixture', fixtureSchema);
