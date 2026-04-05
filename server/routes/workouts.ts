import { Router } from 'express';
import db from '../db.js';

const router = Router();

// Upsert workouts
router.post('/', (req, res) => {
  try {
    const records = Array.isArray(req.body) ? req.body : [req.body];
    const stmt = db.prepare(`
      INSERT INTO workouts (id, start_date_local, name, icu_training_load, moving_time, description, paired_activity_id, external_id)
      VALUES (@id, @start_date_local, @name, @icu_training_load, @moving_time, @description, @paired_activity_id, @external_id)
      ON CONFLICT(id) DO UPDATE SET
        start_date_local=excluded.start_date_local, name=excluded.name,
        icu_training_load=excluded.icu_training_load, moving_time=excluded.moving_time,
        description=excluded.description, paired_activity_id=excluded.paired_activity_id,
        external_id=excluded.external_id
    `);

    const insertMany = db.transaction((rows: any[]) => {
      for (const row of rows) {
        stmt.run({
          ...row,
          paired_activity_id: row.paired_activity_id ?? null,
          external_id: row.external_id ?? null,
        });
      }
    });
    insertMany(records);
    res.json({ success: true });
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
});

// Get workouts by date range
router.get('/', (req, res) => {
  try {
    const oldest = req.query.oldest as string;
    const newest = req.query.newest as string;
    const rows = db.prepare(`
      SELECT * FROM workouts
      WHERE start_date_local >= ? AND start_date_local <= ?
      ORDER BY start_date_local ASC
    `).all(oldest, newest);
    res.json(rows);
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
});

// Get all workouts
router.get('/all', (req, res) => {
  try {
    const rows = db.prepare('SELECT * FROM workouts').all();
    res.json(rows);
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
});

// Delete workouts by ids
router.post('/delete', (req, res) => {
  try {
    const { ids } = req.body;
    if (!Array.isArray(ids) || ids.length === 0) {
      return res.status(400).json({ error: 'ids must be a non-empty array' });
    }
    const placeholders = ids.map(() => '?').join(',');
    const stmt = db.prepare(`DELETE FROM workouts WHERE id IN (${placeholders})`);
    stmt.run(...ids);
    res.json({ success: true, deleted: ids.length });
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
});

export default router;
