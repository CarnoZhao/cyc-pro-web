import { Router } from 'express';
import db from '../db.js';

const router = Router();

// Upsert wellness
router.post('/', (req, res) => {
  try {
    const records = Array.isArray(req.body) ? req.body : [req.body];
    const stmt = db.prepare(`
      INSERT INTO wellness (id, ctl, atl, ramp_rate, weight, resting_hr, hrv, avg_sleeping_hr, sleep_secs, eftp, w_prime, p_max, steps)
      VALUES (@id, @ctl, @atl, @ramp_rate, @weight, @resting_hr, @hrv, @avg_sleeping_hr, @sleep_secs, @eftp, @w_prime, @p_max, @steps)
      ON CONFLICT(id) DO UPDATE SET
        ctl=excluded.ctl, atl=excluded.atl, ramp_rate=excluded.ramp_rate,
        weight=excluded.weight, resting_hr=excluded.resting_hr, hrv=excluded.hrv,
        avg_sleeping_hr=excluded.avg_sleeping_hr, sleep_secs=excluded.sleep_secs,
        eftp=excluded.eftp, w_prime=excluded.w_prime, p_max=excluded.p_max, steps=excluded.steps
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

// Get wellness by date range
router.get('/', (req, res) => {
  try {
    const oldest = req.query.oldest as string;
    const newest = req.query.newest as string;
    const rows = db.prepare(`
      SELECT * FROM wellness
      WHERE id >= ? AND id <= ?
      ORDER BY id DESC
    `).all(oldest, newest);
    res.json(rows);
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
});

// Get all wellness
router.get('/all', (req, res) => {
  try {
    const rows = db.prepare('SELECT * FROM wellness').all();
    res.json(rows);
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
});

export default router;
