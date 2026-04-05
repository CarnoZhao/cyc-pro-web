import { Router } from 'express';
import db from '../db.js';

const router = Router();

// Upsert ftp records
router.post('/', (req, res) => {
  try {
    const records = Array.isArray(req.body) ? req.body : [req.body];
    const stmt = db.prepare(`
      INSERT INTO ftp (id, ftp, updated_at)
      VALUES (@id, @ftp, @updated_at)
      ON CONFLICT(id) DO UPDATE SET
        ftp=excluded.ftp, updated_at=excluded.updated_at
    `);

    const insertMany = db.transaction((rows: any[]) => {
      for (const row of rows) stmt.run(row);
    });
    insertMany(records);
    res.json({ success: true });
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
});

// Get all ftp
router.get('/all', (req, res) => {
  try {
    const rows = db.prepare('SELECT * FROM ftp ORDER BY id DESC').all();
    res.json(rows);
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
});

// Get ftp by date range
router.get('/', (req, res) => {
  try {
    const oldest = req.query.oldest as string;
    const newest = req.query.newest as string;
    const rows = db.prepare(`
      SELECT * FROM ftp
      WHERE id >= ? AND id <= ?
      ORDER BY id DESC
    `).all(oldest, newest);
    res.json(rows);
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
});

// Get single ftp by date
router.get('/:date', (req, res) => {
  try {
    const row = db.prepare('SELECT * FROM ftp WHERE id = ?').get(req.params.date);
    if (!row) return res.status(404).json({ error: 'Not found' });
    res.json(row);
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
});

export default router;