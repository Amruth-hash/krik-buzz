import { Router } from 'express';
import { getBalls, getMatch, getScorecard, getSummaries, listMatches, simulate } from '../controllers/matchController.js';
import { leaderboard, myPredictions, postPrediction } from '../controllers/predictionController.js';
import { listMessages, postMessage } from '../controllers/chatController.js';
import { ask } from '../controllers/askController.js';
import { optionalAuth, requireAuth, requireRole } from '../middleware/auth.js';
import { askLimiter, createUserLimiter } from '../middleware/rateLimit.js';
import { loadMatch } from '../middleware/loadMatch.js';
import { asyncHandler as h } from '../utils/asyncHandler.js';

const router = Router();
const chatLimiter = createUserLimiter({ limit: 5, windowMs: 10_000 }); // 5 messages / 10 s / user

router.get('/', h(listMatches));
router.get('/:id', loadMatch, getMatch);
router.get('/:id/balls', loadMatch, h(getBalls));
router.get('/:id/scorecard', loadMatch, h(getScorecard));
router.get('/:id/summaries', loadMatch, h(getSummaries));

// Predictions + leaderboard
router.post('/:id/predictions', requireAuth, loadMatch, h(postPrediction));
router.get('/:id/predictions/me', requireAuth, loadMatch, h(myPredictions));
router.get('/:id/leaderboard', loadMatch, h(leaderboard));

// Fan chat: auth -> rate limit -> validation + moderation -> save -> broadcast
router.get('/:id/chat', loadMatch, h(listMessages));
router.post('/:id/chat', requireAuth, loadMatch, chatLimiter, h(postMessage));

// Ask the Match (public, but IP rate limited because it can call the AI)
router.post('/:id/ask', askLimiter, optionalAuth, loadMatch, h(ask));

// Admin only: enforced on the server by role
router.post('/:id/simulate', requireAuth, requireRole('admin'), loadMatch, h(simulate));

export default router;
