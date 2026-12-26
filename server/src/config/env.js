import dotenv from 'dotenv';

dotenv.config();

const num = (v, d) => (v === undefined || v === '' || Number.isNaN(Number(v)) ? d : Number(v));
const isProd = process.env.NODE_ENV === 'production';

export const env = {
  isProd,
  port: num(process.env.PORT, 5000),
  mongoUri: process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/krikbuzz',

  jwtSecret: process.env.JWT_SECRET || (isProd ? '' : 'dev-only-secret-change-me'),
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '7d',

  // Comma separated list of allowed browser origins. Empty = allow any origin
  // (safe here because we use bearer tokens, not cookies).
  clientOrigins: (process.env.CLIENT_ORIGIN || '')
    .split(',')
    .map((s) => s.trim().replace(/\/$/, ''))
    .filter(Boolean),

  geminiKey: process.env.GEMINI_API_KEY || '',
  geminiModel: process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite',

  simIntervalMs: num(process.env.SIM_INTERVAL_MS, 3000),
  simAutostart: process.env.SIM_AUTOSTART !== 'false',
  demoOvers: num(process.env.DEMO_OVERS, 20),

  // League: history is kept from this date (league time zone), matches are archived forever.
  leagueStart: process.env.LEAGUE_START_DATE || '2026-12-23',
  leagueTzOffsetMin: num(process.env.LEAGUE_TZ_OFFSET_MIN, 330), // IST = UTC+5:30
  backfillPerDay: num(process.env.BACKFILL_MATCHES_PER_DAY, 4),

  seedTestAccounts: process.env.SEED_TEST_ACCOUNTS !== 'false',
  adminEmail: (process.env.ADMIN_EMAIL || '').toLowerCase(),
  adminPassword: process.env.ADMIN_PASSWORD || '',
};

if (isProd && !env.jwtSecret) {
  throw new Error('JWT_SECRET must be set in production');
}
