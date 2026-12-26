import { Router } from 'express';
import { createFixture, fixtureById, fixtures, removeFixture, standings, teams } from '../controllers/leagueController.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { asyncHandler as h } from '../utils/asyncHandler.js';

const router = Router();

router.get('/teams', teams);
router.get('/standings', h(standings));
router.get('/fixtures', h(fixtures));
router.get('/fixtures/:id', h(fixtureById));
router.post('/fixtures', requireAuth, requireRole('admin'), h(createFixture));
router.delete('/fixtures/:id', requireAuth, requireRole('admin'), h(removeFixture));

export default router;
