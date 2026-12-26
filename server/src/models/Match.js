import mongoose from 'mongoose';

const teamSchema = new mongoose.Schema(
  {
    name: String,
    short: String,
    players: [String], // batting order; indexes 6..10 bowl
  },
  { _id: false }
);

/**
 * A match document. `_id` is the public match id (e.g. "demo").
 * `sim` is the persisted simulator state (also re-derivable from balls).
 */
const matchSchema = new mongoose.Schema(
  {
    _id: { type: String },
    title: { type: String, required: true },
    status: { type: String, enum: ['live', 'paused'], default: 'live' },
    maxOvers: { type: Number, default: 20 },
    teams: { A: teamSchema, B: teamSchema },
    cycle: { type: Number, default: 1 },
    sim: { type: mongoose.Schema.Types.Mixed, default: null },
    lastResult: { type: String, default: null },
  },
  { timestamps: true }
);

export const Match = mongoose.model('Match', matchSchema);
