import bcrypt from 'bcryptjs';
import { User } from '../models/User.js';
import { signToken } from '../middleware/auth.js';
import { badRequest, conflict, unauthorized } from '../utils/httpError.js';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const isString = (v) => typeof v === 'string';

export async function signup(req, res) {
  const { name, email, password } = req.body || {};
  if (!isString(name) || name.trim().length < 2 || name.trim().length > 50) throw badRequest('Name must be 2-50 characters');
  if (!isString(email) || !EMAIL_RE.test(email.trim()) || email.length > 254) throw badRequest('A valid email is required');
  if (!isString(password) || password.length < 6 || password.length > 72) throw badRequest('Password must be 6-72 characters');

  const normalised = email.trim().toLowerCase();
  if (await User.exists({ email: normalised })) throw conflict('An account with this email already exists');

  const passwordHash = await bcrypt.hash(password, 10);
  let user;
  try {
    // Role is always "fan" on signup. Admins are created only by the server (see utils/seed.js).
    user = await User.create({ name: name.trim(), email: normalised, passwordHash, role: 'fan' });
  } catch (err) {
    if (err?.code === 11000) throw conflict('An account with this email already exists');
    throw err;
  }
  res.status(201).json({ token: signToken(user), user: user.toPublic() });
}

export async function login(req, res) {
  const { email, password } = req.body || {};
  if (!isString(email) || !isString(password) || !email || !password) throw badRequest('Email and password are required');

  const user = await User.findOne({ email: email.trim().toLowerCase() }).select('+passwordHash');
  // Same message for unknown email and wrong password: do not reveal which accounts exist.
  const ok = user && (await bcrypt.compare(password, user.passwordHash));
  if (!ok) throw unauthorized('Invalid email or password');

  res.json({ token: signToken(user), user: user.toPublic() });
}

export function me(req, res) {
  res.json({ user: req.user.toPublic() });
}
