import http from 'node:http';
import mongoose from 'mongoose';
import { env } from './config/env.js';
import { connectDB } from './config/db.js';
import { createApp } from './app.js';
import { initSockets } from './sockets/index.js';
import { simulator } from './simulator/index.js';
import { ensureDemoMatch, seedUsers } from './utils/seed.js';
import { backfillHistory } from './services/history.js';

async function main() {
  await connectDB(env.mongoUri);
  await ensureDemoMatch();
  await seedUsers();
  await backfillHistory(); // one-time: simulated results from LEAGUE_START_DATE until now
  await simulator.init();

  const server = http.createServer(createApp());
  const wsHub = initSockets(server);

  server.listen(env.port, () => console.log(`[server] listening on :${env.port}`));
  if (env.simAutostart) simulator.start();

  const shutdown = async (signal) => {
    console.log(`[server] ${signal} received, shutting down`);
    simulator.stop();
    wsHub.close();
    server.close();
    await mongoose.disconnect();
    process.exit(0);
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

main().catch((err) => {
  console.error('[server] failed to start:', err);
  process.exit(1);
});
