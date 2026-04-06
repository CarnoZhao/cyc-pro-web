import express from 'express';
import cors from 'cors';
import path from 'path';
import { fileURLToPath } from 'url';
import fs from 'fs';

import activitiesRouter from './routes/activities.js';
import workoutsRouter from './routes/workouts.js';
import wellnessRouter from './routes/wellness.js';
import aiReportsRouter from './routes/ai-reports.js';
import syncStateRouter from './routes/sync-state.js';
import dailyContextRouter from './routes/daily-context.js';
import weekPhasesRouter from './routes/week-phases.js';
import ftpRouter from './routes/ftp.js';
import workoutCombinationsRouter from './routes/workoutCombinations.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const PORT = process.env.PORT || 3001;

app.use(cors());
app.use(express.json({ limit: '50mb' }));

// Database API routes
app.use('/db/activities', activitiesRouter);
app.use('/db/workouts', workoutsRouter);
app.use('/db/wellness', wellnessRouter);
app.use('/db/ai-reports', aiReportsRouter);
app.use('/db/sync-state', syncStateRouter);
app.use('/db/daily-context', dailyContextRouter);
app.use('/db/week-phases', weekPhasesRouter);
app.use('/db/ftp', ftpRouter);
app.use('/db/workout-combinations', workoutCombinationsRouter);

// Health check
app.get('/db/health', (_req, res) => {
  res.json({ status: 'ok', db: 'sqlite' });
});

// In production, serve the built Vite app
const distPath = path.join(__dirname, '..', 'dist');
if (fs.existsSync(distPath)) {
  app.use(express.static(distPath));
  app.get('{*path}', (_req, res) => {
    res.sendFile(path.join(distPath, 'index.html'));
  });
}

app.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT}`);
  console.log(`Database API at http://localhost:${PORT}/db/`);
});
