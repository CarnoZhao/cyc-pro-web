import Database from 'better-sqlite3';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DB_PATH = path.join(__dirname, '..', 'data', 'sqlite.db');

const db = new Database(DB_PATH);

// Enable WAL mode for better concurrent read/write performance
db.pragma('journal_mode = WAL');

// Create tables matching the Supabase schema
db.exec(`
  CREATE TABLE IF NOT EXISTS activities (
    id TEXT PRIMARY KEY,
    start_date_local TEXT NOT NULL,
    type TEXT NOT NULL,
    name TEXT NOT NULL,
    source TEXT,
    trainer INTEGER,

    distance REAL NOT NULL DEFAULT 0,
    moving_time REAL NOT NULL DEFAULT 0,
    elapsed_time REAL NOT NULL DEFAULT 0,

    icu_average_watts REAL,
    icu_weighted_avg_watts REAL,
    icu_ftp REAL,
    icu_variability_index REAL,
    icu_intensity REAL,

    average_heartrate REAL,
    max_heartrate REAL,
    icu_efficiency_factor REAL,
    icu_power_hr REAL,
    decoupling REAL,

    average_cadence REAL,

    icu_training_load REAL,
    icu_atl REAL,
    icu_ctl REAL,
    power_load REAL,
    hr_load REAL,

    total_elevation_gain REAL,

    icu_joules REAL,
    icu_joules_above_ftp REAL,
    icu_max_wbal_depletion REAL,

    average_speed REAL,

    calories REAL,
    compliance REAL,
    strain_score REAL,
    icu_power_hr_z2 REAL,
    icu_cadence_z2 REAL,

    icu_intervals TEXT,
    icu_groups TEXT,
    icu_zone_times TEXT,
    icu_hr_zone_times TEXT,
    interval_summary TEXT,
    icu_hrr TEXT
  );

  CREATE TABLE IF NOT EXISTS workouts (
    id TEXT PRIMARY KEY,
    start_date_local TEXT NOT NULL,
    name TEXT NOT NULL,
    icu_training_load REAL,
    moving_time REAL,
    description TEXT,
    paired_activity_id TEXT,
    external_id TEXT
  );

  CREATE TABLE IF NOT EXISTS wellness (
    id TEXT PRIMARY KEY,
    ctl REAL,
    atl REAL,
    ramp_rate REAL,
    weight REAL,
    resting_hr REAL,
    hrv REAL,
    avg_sleeping_hr REAL,
    sleep_secs REAL,
    eftp REAL,
    w_prime REAL,
    p_max REAL,
    steps REAL
  );

  CREATE TABLE IF NOT EXISTS ai_reports (
    id TEXT PRIMARY KEY,
    type TEXT NOT NULL,
    title TEXT NOT NULL,
    prompt TEXT NOT NULL,
    system_prompt TEXT NOT NULL,
    reply TEXT,
    status TEXT NOT NULL,
    error_message TEXT,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS sync_state (
    id TEXT PRIMARY KEY,
    last_sync_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS daily_context (
    date TEXT PRIMARY KEY,
    content TEXT NOT NULL,
    generated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS ftp (
    id TEXT PRIMARY KEY,
    ftp INTEGER NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS week_phases (
    monday TEXT PRIMARY KEY,
    phase TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS workout_combinations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ftp INTEGER NOT NULL,
    work_power INTEGER NOT NULL,
    work_duration INTEGER NOT NULL,
    num_repeats INTEGER NOT NULL,
    recovery_duration INTEGER NOT NULL,
    total_duration INTEGER NOT NULL,
    warmup_duration INTEGER NOT NULL,
    cooldown_duration INTEGER NOT NULL,
    estimated_tss INTEGER NOT NULL,
    intensity_factor REAL NOT NULL
  );
`);

// Migration: add external_id column to workouts if not exists
try {
  const columns = db.prepare('PRAGMA table_info(workouts)').all() as { name: string }[];
  if (!columns.some(col => col.name === 'external_id')) {
    db.exec('ALTER TABLE workouts ADD COLUMN external_id TEXT');
  }
} catch {
  // Table doesn't exist yet, will be created with the column
}

export default db;
