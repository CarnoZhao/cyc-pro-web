import { Router } from 'express';
import db from '../db.js';

const router = Router();

// Get all week phases
router.get('/', (_req, res) => {
  try {
    const rows = db.prepare('SELECT * FROM week_phases ORDER BY monday').all();
    res.json(rows);
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
});

// Upsert a week phase
router.put('/', (req, res) => {
  try {
    const { monday, phase } = req.body;
    if (!monday || !phase) {
      return res.status(400).json({ error: 'monday and phase are required' });
    }
    db.prepare(`
      INSERT INTO week_phases (monday, phase) VALUES (?, ?)
      ON CONFLICT(monday) DO UPDATE SET phase = excluded.phase
    `).run(monday, phase);
    res.json({ success: true });
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
});

// Batch upsert week phases
router.put('/batch', (req, res) => {
  try {
    const { phases } = req.body;
    if (!Array.isArray(phases)) {
      return res.status(400).json({ error: 'phases must be an array' });
    }
    const stmt = db.prepare(`
      INSERT INTO week_phases (monday, phase) VALUES (?, ?)
      ON CONFLICT(monday) DO UPDATE SET phase = excluded.phase
    `);
    const transaction = db.transaction(() => {
      for (const { monday, phase } of phases) {
        stmt.run(monday, phase);
      }
    });
    transaction();
    res.json({ success: true });
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
});

// Delete all week phases
router.delete('/', (_req, res) => {
  try {
    db.prepare('DELETE FROM week_phases').run();
    res.json({ success: true });
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
});

export default router;
