import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { authRouter } from './routes/auth.js';
import { usersRouter } from './routes/users.js';
import { customersRouter } from './routes/customers.js';
import { ordersRouter } from './routes/orders.js';
import { tasksRouter } from './routes/tasks.js';
import { qualityRouter } from './routes/quality.js';
import { deliveriesRouter } from './routes/deliveries.js';
import { syncRouter } from './routes/sync.js';
import { calendarRouter } from './routes/calendar.js';
import { reportsRouter } from './routes/reports.js';
import { garmentsRouter } from './routes/garments.js';
import { notificationsRouter } from './routes/notifications.js';
import { attachmentsRouter } from './routes/attachments.js';

export function createApp() {
  const app = express();

  const corsOrigins = (process.env.CORS_ORIGIN || 'http://localhost:5173,http://localhost:5174')
    .split(',')
    .map((s) => s.trim());

  app.use(helmet());
  app.use(cors({ origin: corsOrigins, credentials: true }));
  app.use(express.json({ limit: '5mb' }));

  app.get('/api/v1/health', (_req, res) => {
    res.json({ status: 'ok', service: 'styles-by-gathoni-backend' });
  });

  app.use('/api/v1/auth', authRouter);
  app.use('/api/v1', usersRouter);
  app.use('/api/v1/customers', customersRouter);
  app.use('/api/v1/orders', ordersRouter);
  app.use('/api/v1/tasks', tasksRouter);
  app.use('/api/v1', qualityRouter);
  app.use('/api/v1/deliveries', deliveriesRouter);
  app.use('/api/v1/sync', syncRouter);
  app.use('/api/v1/calendar', calendarRouter);
  app.use('/api/v1/reports', reportsRouter);
  app.use('/api/v1/garments', garmentsRouter);
  app.use('/api/v1/notifications', notificationsRouter);
  app.use('/api/v1/attachments', attachmentsRouter);

  app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    console.error('Unhandled error:', err);
    res.status(500).json({ error: 'Internal server error' });
  });

  return app;
}

