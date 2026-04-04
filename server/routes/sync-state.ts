import { Router } from 'express';
import db from '../db.js';

const router = Router();

// Upsert sync state
router.post('/', (req, res) => {
  try {
    const { id, last_sync_at } = req.body;
    db.prepare(`
      INSERT INTO sync_state (id, last_sync_at) VALUES (?, ?)
      ON CONFLICT(id) DO UPDATE SET last_sync_at = excluded.last_sync_at
    `).run(id, last_sync_at);
    res.json({ success: true });
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
});

// Get sync state
router.get('/:id', (req, res) => {
  try {
    const row = db.prepare('SELECT * FROM sync_state WHERE id = ?').get(req.params.id);
    if (!row) return res.json(null);
    res.json(row);
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
});

// Get all sync states
router.get('/all', (req, res) => {
  try {
    const rows = db.prepare('SELECT * FROM sync_state').all();
    res.json(rows);
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
});

export default router;
