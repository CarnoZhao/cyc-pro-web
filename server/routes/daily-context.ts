import { Router } from 'express';
import db from '../db.js';

const router = Router();

// Upsert daily context
router.post('/', (req, res) => {
  try {
    const c = req.body;
    db.prepare(`
      INSERT INTO daily_context (date, content, generated_at)
      VALUES (@date, @content, @generated_at)
      ON CONFLICT(date) DO UPDATE SET
        content=excluded.content, generated_at=excluded.generated_at
    `).run(c);
    res.json({ success: true });
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
});

// Get daily context by date
router.get('/:date', (req, res) => {
  try {
    const row = db.prepare('SELECT * FROM daily_context WHERE date = ?').get(req.params.date);
    if (!row) return res.json(null);
    res.json(row);
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
});

// Get all daily contexts
router.get('/', (req, res) => {
  try {
    const limit = parseInt(req.query.limit as string) || 30;
    const rows = db.prepare(`
      SELECT * FROM daily_context ORDER BY date DESC LIMIT ?
    `).all(limit);
    res.json(rows);
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
});

// Delete daily context
router.delete('/:date', (req, res) => {
  try {
    db.prepare('DELETE FROM daily_context WHERE date = ?').run(req.params.date);
    res.json({ success: true });
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
});

// Get all daily contexts (for migration)
router.get('/all', (req, res) => {
  try {
    const rows = db.prepare('SELECT * FROM daily_context').all();
    res.json(rows);
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
});

export default router;
