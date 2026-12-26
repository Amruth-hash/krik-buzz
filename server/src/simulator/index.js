import { env } from '../config/env.js';
import { Simulator } from './simulator.js';

// Singleton used by the running server (controllers read state from it, sockets read snapshots).
export const simulator = new Simulator({ matchId: 'demo', intervalMs: env.simIntervalMs });
