import mongoose from 'mongoose';

const predictionSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    matchId: { type: String, required: true },
    cycle: { type: Number, required: true },
    innings: { type: Number, required: true, enum: [1, 2] },
    over: { type: Number, required: true, min: 1 },
    bucket: { type: String, required: true, enum: ['0-5', '6-10', '11+'] },
    scored: { type: Boolean, default: false },
    points: { type: Number, default: 0 },
    actualRuns: { type: Number, default: null },
  },
  { timestamps: true }
);

// One prediction per fan per over (the demo match loops, so `cycle` is part of the key).
predictionSchema.index({ user: 1, matchId: 1, cycle: 1, innings: 1, over: 1 }, { unique: true });
predictionSchema.index({ matchId: 1, cycle: 1, innings: 1, over: 1, scored: 1 });
predictionSchema.index({ matchId: 1, scored: 1 });

export const Prediction = mongoose.model('Prediction', predictionSchema);
