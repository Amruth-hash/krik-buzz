import { Ball } from '../models/Ball.js';
import { Prediction } from '../models/Prediction.js';
import { User } from '../models/User.js';
import { BUCKETS, predictionPoints } from '../utils/overMath.js';
import { HttpError, badRequest, conflict } from '../utils/httpError.js';

/**
 * Create a prediction. Rules:
 *  - bucket must be one of 0-5 / 6-10 / 11+
 *  - the over must not have started (no delivery stored for it) and must not be in the past
 *  - one prediction per fan per over (unique index)
 */
export async function createPrediction({ userId, matchId, sim, maxOvers, body }) {
  const innings = Number(body?.innings);
  const over = Number(body?.over);
  const bucket = body?.bucket;

  if (!Number.isInteger(innings) || innings < 1 || innings > 2) throw badRequest('innings must be 1 or 2');
  if (!Number.isInteger(over) || over < 1 || over > maxOvers) throw badRequest(`over must be an integer between 1 and ${maxOvers}`);
  if (!BUCKETS.includes(bucket)) throw badRequest(`bucket must be one of ${BUCKETS.join(', ')}`);

  const locked = () => new HttpError(409, 'Predictions for this over are locked (it has already started)', { code: 'LOCKED' });
  if (innings < sim.innings) throw locked();
  if (innings === sim.innings) {
    const started = await Ball.exists({ matchId, cycle: sim.cycle, innings, over: { $gte: over } });
    if (started) throw locked();
  }

  let pred;
  try {
    pred = await Prediction.create({ user: userId, matchId, cycle: sim.cycle, innings, over, bucket });
  } catch (err) {
    if (err?.code === 11000) throw conflict('You have already predicted this over');
    throw err;
  }

  // Close the tiny race between the check above and the insert: if the over started meanwhile, undo.
  if (innings === sim.innings) {
    const startedNow = await Ball.exists({ matchId, cycle: sim.cycle, innings, over: { $gte: over } });
    if (startedNow) {
      await Prediction.deleteOne({ _id: pred._id });
      throw locked();
    }
  }
  return pred;
}

/** Score every unscored prediction for a finished over. Idempotent. */
export async function scoreOver({ matchId, cycle, innings, over }) {
  const [agg] = await Ball.aggregate([
    { $match: { matchId, cycle, innings, over } },
    { $group: { _id: null, runs: { $sum: '$totalRuns' } } },
  ]);
  const actualRuns = agg?.runs ?? 0;

  const preds = await Prediction.find({ matchId, cycle, innings, over, scored: false }).lean();
  if (!preds.length) return { actualRuns, scored: 0 };

  const ops = preds.map((p) => ({
    updateOne: {
      filter: { _id: p._id, scored: false },
      update: { $set: { scored: true, points: predictionPoints(p.bucket, actualRuns), actualRuns } },
    },
  }));
  await Prediction.bulkWrite(ops);
  return { actualRuns, scored: preds.length };
}

export async function getLeaderboard(matchId, limit = 50) {
  const rows = await Prediction.aggregate([
    { $match: { matchId, scored: true } },
    {
      $group: {
        _id: '$user',
        points: { $sum: '$points' },
        predictions: { $sum: 1 },
        correct: { $sum: { $cond: [{ $eq: ['$points', 10] }, 1, 0] } },
      },
    },
    { $sort: { points: -1, correct: -1, predictions: 1 } },
    { $limit: limit },
  ]);
  const users = await User.find({ _id: { $in: rows.map((r) => r._id) } }).select('name').lean();
  const names = new Map(users.map((u) => [u._id.toString(), u.name]));

  let rank = 0;
  let prevPoints = null;
  return rows.map((r, i) => {
    if (r.points !== prevPoints) {
      rank = i + 1;
      prevPoints = r.points;
    }
    return { rank, userId: r._id.toString(), name: names.get(r._id.toString()) || 'Fan', points: r.points, predictions: r.predictions, correct: r.correct };
  });
}
