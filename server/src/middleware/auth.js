import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { User } from '../models/User.js';
import { forbidden, unauthorized } from '../utils/httpError.js';
import { asyncHandler } from '../utils/asyncHandler.js';

export function signToken(user) {
  return jwt.sign({ sub: user._id.toString(), role: user.role }, env.jwtSecret, { expiresIn: env.jwtExpiresIn });
}

async function userFromRequest(req) {
  const header = req.headers.authorization || '';
  const [scheme, token] = header.split(' ');
  if (scheme !== 'Bearer' || !token) return null;
  let payload;
  try {
    payload = jwt.verify(token, env.jwtSecret);
  } catch {
    throw unauthorized('Invalid or expired token');
  }
  // Always re-read the user so deleted users / changed roles take effect immediately.
  const user = await User.findById(payload.sub);
  if (!user) throw unauthorized('User no longer exists');
  return user;
}

/** Requires a valid bearer token. Sets req.user. */
export const requireAuth = asyncHandler(async (req, _res, next) => {
  const user = await userFromRequest(req);
  if (!user) throw unauthorized();
  req.user = user;
  next();
});

/** Attaches req.user when a valid token is sent, but allows anonymous requests. */
export const optionalAuth = asyncHandler(async (req, _res, next) => {
  req.user = (await userFromRequest(req)) || null;
  next();
});

/** Role check, enforced on the server. Use after requireAuth. */
export const requireRole =
  (...roles) =>
  (req, _res, next) => {
    if (!req.user) return next(unauthorized());
    if (!roles.includes(req.user.role)) return next(forbidden('Admin access required'));
    return next();
  };
