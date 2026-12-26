import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { env } from './config/env.js';
import routes from './routes/index.js';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';

export function createApp() {
  const app = express();
  app.set('trust proxy', 1); // behind Render's proxy: correct client IPs for rate limiting

  app.use(helmet());
  app.use(cors({ origin: env.clientOrigins.length ? env.clientOrigins : true }));
  app.use(express.json({ limit: '10kb' }));

  app.get('/', (_req, res) => res.json({ service: 'krikbuzz-live-api', status: 'ok' }));
  app.use('/api', routes);

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
