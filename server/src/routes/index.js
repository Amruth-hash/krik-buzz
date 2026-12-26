import { Router } from 'express';
import authRoutes from './authRoutes.js';
import matchRoutes from './matchRoutes.js';
import leagueRoutes from './leagueRoutes.js';

const router = Router();

router.get('/health', (_req, res) => res.json({ status: 'ok' }));
router.use('/auth', authRoutes);
router.use('/matches', matchRoutes);
router.use('/', leagueRoutes);

export default router;
