-- 训练计划表
CREATE TABLE IF NOT EXISTS workouts (
  id TEXT PRIMARY KEY,
  start_date_local DATE NOT NULL,
  name TEXT NOT NULL,
  icu_training_load INTEGER,
  moving_time INTEGER,
  description TEXT,
  external_id TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_workouts_date ON workouts (start_date_local);
