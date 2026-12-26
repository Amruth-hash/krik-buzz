import mongoose from 'mongoose';

const wicketSchema = new mongoose.Schema(
  {
    kind: { type: String, enum: ['bowled', 'caught', 'lbw', 'run out', 'stumped'] },
    playerOut: String,
    fielder: String,
  },
  { _id: false }
);

const ballSchema = new mongoose.Schema({
  matchId: { type: String, required: true, index: true },
  seq: { type: Number, required: true }, // strictly increasing per match, never reused
  cycle: { type: Number, required: true }, // the demo match restarts forever; each run is a cycle
  innings: { type: Number, required: true, enum: [1, 2] },
  over: { type: Number, required: true }, // 1-based over number being bowled
  ball: { type: Number, required: true }, // legal balls completed in this over after this delivery (0..6)
  legal: { type: Boolean, required: true },
  battingTeam: { type: String, enum: ['A', 'B'], required: true },
  batter: { type: String, required: true },
  nonStriker: { type: String },
  bowler: { type: String, required: true },
  runs: { type: Number, default: 0 }, // runs off the bat
  extras: { type: Number, default: 0 }, // extra runs (wide/no-ball penalty, byes, leg byes)
  extraType: { type: String, enum: ['wide', 'noball', 'bye', 'legbye', null], default: null },
  totalRuns: { type: Number, required: true }, // runs + extras
  isWicket: { type: Boolean, default: false },
  wicket: { type: wicketSchema, default: null },
  deliveryType: { type: String, required: true }, // dot | single | two | three | four | six | wide | noball | bye | legbye | wicket
  commentary: { type: String, default: '' },
  commentarySource: { type: String, enum: ['fallback', 'ai'], default: 'fallback' },
  timestamp: { type: Date, default: Date.now },
});

ballSchema.index({ matchId: 1, seq: 1 }, { unique: true });
ballSchema.index({ matchId: 1, cycle: 1, innings: 1, over: 1 });

export const Ball = mongoose.model('Ball', ballSchema);
