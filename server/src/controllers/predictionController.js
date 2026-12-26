import { Prediction } from '../models/Prediction.js';
import { createPrediction, getLeaderboard } from '../services/predictions.js';
import { simulator } from '../simulator/index.js';

export async function postPrediction(req, res) {
  const pred = await createPrediction({
    userId: req.user._id,
    matchId: req.match._id,
    sim: simulator.sim,
    maxOvers: req.match.maxOvers,
    body: req.body,
  });
  res.status(201).json({
    prediction: { id: pred._id, matchId: pred.matchId, innings: pred.innings, over: pred.over, bucket: pred.bucket, scored: false, points: 0 },
  });
}

export async function myPredictions(req, res) {
  const rows = await Prediction.find({ matchId: req.match._id, user: req.user._id }).sort({ createdAt: -1 }).limit(30).lean();
  res.json({
    predictions: rows.map((p) => ({
      id: p._id,
      innings: p.innings,
      over: p.over,
      bucket: p.bucket,
      scored: p.scored,
      points: p.points,
      actualRuns: p.actualRuns,
    })),
  });
}

export async function leaderboard(req, res) {
  res.json({ leaderboard: await getLeaderboard(req.match._id) });
}
