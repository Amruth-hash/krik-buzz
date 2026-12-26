import mongoose from 'mongoose';

const inningsSummarySchema = new mongoose.Schema(
  {
    matchId: { type: String, required: true },
    cycle: { type: Number, required: true },
    innings: { type: Number, required: true },
    headline: { type: String, required: true },
    highlights: { type: [String], default: [] }, // exactly three
    source: { type: String, enum: ['ai', 'rules'], default: 'rules' },
  },
  { timestamps: true }
);

inningsSummarySchema.index({ matchId: 1, cycle: 1, innings: 1 }, { unique: true });

export const InningsSummary = mongoose.model('InningsSummary', inningsSummarySchema);
