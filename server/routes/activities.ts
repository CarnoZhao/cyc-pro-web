import { Router } from 'express';
import db from '../db.js';

const router = Router();

// Upsert single or array of activities
router.post('/', (req, res) => {
  try {
    const records = Array.isArray(req.body) ? req.body : [req.body];
    const stmt = db.prepare(`
      INSERT INTO activities (id, start_date_local, type, name, source, trainer,
        distance, moving_time, elapsed_time,
        icu_average_watts, icu_weighted_avg_watts, icu_ftp, icu_variability_index, icu_intensity,
        average_heartrate, max_heartrate, icu_efficiency_factor, icu_power_hr, decoupling,
        average_cadence,
        icu_training_load, icu_atl, icu_ctl, power_load, hr_load,
        total_elevation_gain,
        icu_joules, icu_joules_above_ftp, icu_max_wbal_depletion,
        average_speed,
        calories, compliance, strain_score, icu_power_hr_z2, icu_cadence_z2,
        icu_intervals, icu_groups, icu_zone_times, icu_hr_zone_times, interval_summary, icu_hrr)
      VALUES (@id, @start_date_local, @type, @name, @source, @trainer,
        @distance, @moving_time, @elapsed_time,
        @icu_average_watts, @icu_weighted_avg_watts, @icu_ftp, @icu_variability_index, @icu_intensity,
        @average_heartrate, @max_heartrate, @icu_efficiency_factor, @icu_power_hr, @decoupling,
        @average_cadence,
        @icu_training_load, @icu_atl, @icu_ctl, @power_load, @hr_load,
        @total_elevation_gain,
        @icu_joules, @icu_joules_above_ftp, @icu_max_wbal_depletion,
        @average_speed,
        @calories, @compliance, @strain_score, @icu_power_hr_z2, @icu_cadence_z2,
        @icu_intervals, @icu_groups, @icu_zone_times, @icu_hr_zone_times, @interval_summary, @icu_hrr)
      ON CONFLICT(id) DO UPDATE SET
        start_date_local=excluded.start_date_local, type=excluded.type, name=excluded.name,
        source=excluded.source, trainer=excluded.trainer,
        distance=excluded.distance, moving_time=excluded.moving_time, elapsed_time=excluded.elapsed_time,
        icu_average_watts=excluded.icu_average_watts, icu_weighted_avg_watts=excluded.icu_weighted_avg_watts,
        icu_ftp=excluded.icu_ftp, icu_variability_index=excluded.icu_variability_index, icu_intensity=excluded.icu_intensity,
        average_heartrate=excluded.average_heartrate, max_heartrate=excluded.max_heartrate,
        icu_efficiency_factor=excluded.icu_efficiency_factor, icu_power_hr=excluded.icu_power_hr, decoupling=excluded.decoupling,
        average_cadence=excluded.average_cadence,
        icu_training_load=excluded.icu_training_load, icu_atl=excluded.icu_atl, icu_ctl=excluded.icu_ctl,
        power_load=excluded.power_load, hr_load=excluded.hr_load,
        total_elevation_gain=excluded.total_elevation_gain,
        icu_joules=excluded.icu_joules, icu_joules_above_ftp=excluded.icu_joules_above_ftp,
        icu_max_wbal_depletion=excluded.icu_max_wbal_depletion,
        average_speed=excluded.average_speed,
        calories=excluded.calories, compliance=excluded.compliance, strain_score=excluded.strain_score,
        icu_power_hr_z2=excluded.icu_power_hr_z2, icu_cadence_z2=excluded.icu_cadence_z2,
        icu_intervals=excluded.icu_intervals, icu_groups=excluded.icu_groups,
        icu_zone_times=excluded.icu_zone_times, icu_hr_zone_times=excluded.icu_hr_zone_times,
        interval_summary=excluded.interval_summary, icu_hrr=excluded.icu_hrr
    `);

    const insertMany = db.transaction((rows: any[]) => {
      for (const row of rows) {
        stmt.run({
          ...row,
          trainer: row.trainer ? 1 : 0,
          icu_intervals: row.icu_intervals ? JSON.stringify(row.icu_intervals) : null,
          icu_groups: row.icu_groups ? JSON.stringify(row.icu_groups) : null,
          icu_zone_times: row.icu_zone_times ? JSON.stringify(row.icu_zone_times) : null,
          icu_hr_zone_times: row.icu_hr_zone_times ? JSON.stringify(row.icu_hr_zone_times) : null,
          interval_summary: row.interval_summary ? JSON.stringify(row.interval_summary) : null,
          icu_hrr: row.icu_hrr ? JSON.stringify(row.icu_hrr) : null,
        });
      }
    });

    insertMany(records);
    res.json({ success: true });
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
});

// Get activities list (for pagination)
router.get('/', (req, res) => {
  try {
    const limit = parseInt(req.query.limit as string) || 20;
    const offset = parseInt(req.query.offset as string) || 0;

    const rows = db.prepare(`
      SELECT id, start_date_local, type, name, source, trainer,
        distance, moving_time, elapsed_time,
        icu_average_watts, icu_weighted_avg_watts, icu_ftp, icu_variability_index, icu_intensity,
        average_heartrate, max_heartrate, icu_efficiency_factor, icu_power_hr, decoupling,
        average_cadence,
        icu_training_load, icu_atl, icu_ctl, power_load, hr_load,
        total_elevation_gain,
        icu_joules, icu_joules_above_ftp, icu_max_wbal_depletion,
        average_speed,
        calories, compliance, strain_score, icu_power_hr_z2, icu_cadence_z2,
        interval_summary
      FROM activities
      ORDER BY start_date_local DESC
      LIMIT ? OFFSET ?
    `).all(limit, offset);

    res.json(rows);
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
});

// Get all activities (for migration/export)
router.get('/all', (req, res) => {
  try {
    const rows = db.prepare('SELECT * FROM activities ORDER BY start_date_local DESC').all();
    res.json(rows.map((r: any) => ({
      ...r,
      trainer: !!r.trainer,
      icu_intervals: r.icu_intervals ? JSON.parse(r.icu_intervals) : null,
      icu_groups: r.icu_groups ? JSON.parse(r.icu_groups) : null,
      icu_zone_times: r.icu_zone_times ? JSON.parse(r.icu_zone_times) : null,
      icu_hr_zone_times: r.icu_hr_zone_times ? JSON.parse(r.icu_hr_zone_times) : null,
      interval_summary: r.interval_summary ? JSON.parse(r.interval_summary) : null,
      icu_hrr: r.icu_hrr ? JSON.parse(r.icu_hrr) : null,
    })));
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
});

// Get single activity detail
router.get('/:id', (req, res) => {
  try {
    const row = db.prepare('SELECT * FROM activities WHERE id = ?').get(req.params.id) as any;
    if (!row) return res.json(null);
    res.json({
      ...row,
      trainer: !!row.trainer,
      icu_intervals: row.icu_intervals ? JSON.parse(row.icu_intervals) : null,
      icu_groups: row.icu_groups ? JSON.parse(row.icu_groups) : null,
      icu_zone_times: row.icu_zone_times ? JSON.parse(row.icu_zone_times) : null,
      icu_hr_zone_times: row.icu_hr_zone_times ? JSON.parse(row.icu_hr_zone_times) : null,
      interval_summary: row.interval_summary ? JSON.parse(row.interval_summary) : null,
      icu_hrr: row.icu_hrr ? JSON.parse(row.icu_hrr) : null,
    });
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
});

export default router;
