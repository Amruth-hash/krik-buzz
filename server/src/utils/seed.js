import bcrypt from 'bcryptjs';
import { env } from '../config/env.js';
import { Match } from '../models/Match.js';
import { User } from '../models/User.js';

export const DEMO_MATCH_ID = 'demo';

export async function ensureDemoMatch() {
  let match = await Match.findById(DEMO_MATCH_ID);
  if (!match) {
    match = await Match.create({
      _id: DEMO_MATCH_ID,
      title: 'Krikbuzz League', // replaced by the live fixture's teams when the simulator starts
      maxOvers: env.demoOvers,
      cycle: 1,
    });
  } else if (match.maxOvers !== env.demoOvers) {
    match.maxOvers = env.demoOvers;
    await match.save();
  }
  return match;
}

async function upsertUser({ name, email, password, role }) {
  const existing = await User.findOne({ email: email.toLowerCase() });
  if (existing) {
    if (existing.role !== role) {
      existing.role = role;
      await existing.save();
    }
    return existing;
  }
  const passwordHash = await bcrypt.hash(password, 10);
  return User.create({ name, email, passwordHash, role });
}

export async function seedUsers() {
  if (env.seedTestAccounts) {
    await upsertUser({ name: 'Test Fan', email: 'fan@krikbuzz.test', password: 'Fan@12345', role: 'fan' });
    await upsertUser({ name: 'Test Admin', email: 'admin@krikbuzz.test', password: 'Admin@12345', role: 'admin' });
  }
  if (env.adminEmail && env.adminPassword) {
    await upsertUser({ name: 'Admin', email: env.adminEmail, password: env.adminPassword, role: 'admin' });
  }
}
