import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cors from 'cors';
import './db/migrate.js';
import { config } from './config/index.js';
import { cyclesRouter, videosRouter, overviewRouter, webhooksRouter } from './routes/cycles.js';
import { notFound, errorHandler } from './utils/http.js';
import { buildCorsOptions } from './utils/cors.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const publicDir = path.resolve(rootDir, 'public');
const firebaseConfigPath = path.resolve(rootDir, 'firebase-applet-config.json');

const app = express();

// Resolve the CORS allow-list. See utils/cors.js for why a bare "*" must not
// become the array ['*'].
app.use(cors(buildCorsOptions(config.corsOrigin)));
app.use(express.json({ limit: '2mb' }));

app.get('/health', (req, res) => res.json({ success: true, status: 'ok' }));
app.get('/api/health', (req, res) => res.json({ success: true, status: 'ok' }));

app.get('/firebase-applet-config.json', (req, res) => {
  if (!fs.existsSync(firebaseConfigPath)) {
    return res.status(404).json({ success: false, error: 'Firebase config not found' });
  }
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  return res.sendFile(firebaseConfigPath);
});

app.get('/api', (req, res) =>
  res.json({
    success: true,
    service: 'hauzral-video-pipeline',
    status: 'ok',
    endpoints: [
      'GET /api/health',
      'GET /api/overview',
      'GET /api/cycles',
      'GET /api/cycles/:id',
      'GET /api/cycles/:id/export',
      'GET /api/cycles/export/csv',
      'POST /api/cycles/export/csv',
      'POST /api/cycles/run-stateless',
      'POST /api/cycles/preview-rules',
      'DELETE /api/cycles/:id',
      'POST /api/cycles',
      'POST /api/cycles/:videoId/repost',
      'GET /api/cycles/platforms',
      'GET /api/cycles/platforms/details',
      'POST /api/cycles/validate',
      'GET /api/videos',
      'POST /api/videos',
      'POST /api/videos/bulk-validate',
      'DELETE /api/videos/:id',
      'POST /api/webhooks/dispatch',
    ],
  })
);

app.use('/api/overview', overviewRouter);
app.use('/api/cycles', cyclesRouter);
app.use('/api/videos', videosRouter);
app.use('/api/webhooks', webhooksRouter);

app.use(express.static(publicDir));

// Unknown API routes always return JSON 404; browser routes serve the dashboard SPA.
app.use('/api', notFound);
app.get('*', (req, res) => {
  res.sendFile(path.join(publicDir, 'index.html'));
});

app.use(notFound);
app.use(errorHandler);

export default app;