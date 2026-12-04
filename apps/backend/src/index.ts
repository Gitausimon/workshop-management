import './utils/env.js';
import { createServer } from 'node:http';
import { createApp } from './app.js';
import { initSockets } from './sockets/index.js';

const PORT = Number(process.env.PORT || 4000);
const corsOrigins = (process.env.CORS_ORIGIN || 'http://localhost:5173,http://localhost:5174')
  .split(',')
  .map((s) => s.trim());

const app = createApp();
const httpServer = createServer(app);
initSockets(httpServer, corsOrigins);

httpServer.listen(PORT, () => {
  console.log(`Styles by Gathoni API listening on http://localhost:${PORT}/api/v1`);
});

