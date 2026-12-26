import rateLimit from 'express-rate-limit';
import { HttpError } from '../utils/httpError.js';

/** Per-IP limiter for auth endpoints (brute-force protection). */
export const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 100,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many attempts, please try again later' },
});

/** Per-IP limiter for the AI endpoint so nobody can burn the API quota. */
export const askLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many questions, please slow down' },
});

/**
 * Sliding-window limiter keyed by user id: at most `limit` hits per `windowMs`.
 * In-memory (single server instance). Every attempt counts, including blocked messages.
 */
export function createUserLimiter({ limit = 5, windowMs = 10_000 } = {}) {
  const hits = new Map(); // userId -> timestamps[]

  const timer = setInterval(() => {
    const cutoff = Date.now() - windowMs;
    for (const [k, arr] of hits) {
      const fresh = arr.filter((t) => t > cutoff);
      if (fresh.length) hits.set(k, fresh);
      else hits.delete(k);
    }
  }, 60_000);
  timer.unref();

  return (req, res, next) => {
    const key = req.user._id.toString();
    const now = Date.now();
    const arr = (hits.get(key) || []).filter((t) => t > now - windowMs);
    if (arr.length >= limit) {
      const retryAfter = Math.max(1, Math.ceil((arr[0] + windowMs - now) / 1000));
      res.set('Retry-After', String(retryAfter));
      return next(new HttpError(429, `Slow down: max ${limit} messages per ${windowMs / 1000} seconds`, { retryAfter }));
    }
    arr.push(now);
    hits.set(key, arr);
    return next();
  };
}
