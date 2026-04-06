-- 预计算的 workout 组合表
CREATE TABLE IF NOT EXISTS workout_combinations (
  id SERIAL PRIMARY KEY,
  ftp INTEGER NOT NULL,
  work_power INTEGER NOT NULL,        -- 工作功率 (W)
  work_duration INTEGER NOT NULL,     -- 工作时长 (秒)
  num_repeats INTEGER NOT NULL,       -- 组数
  recovery_duration INTEGER NOT NULL, -- 恢复时长 (秒)
  total_duration INTEGER NOT NULL,    -- 总时长 (秒，含热身冷身)
  warmup_duration INTEGER NOT NULL,   -- 热身时长 (秒)
  cooldown_duration INTEGER NOT NULL, -- 冷身时长 (秒)
  estimated_tss INTEGER NOT NOT NULL, -- 预估 TSS
  intensity_factor REAL NOT NULL,     -- IF = work_power / ftp
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_workout_combinations_ftp_tss ON workout_combinations (ftp, estimated_tss);
CREATE INDEX IF NOT EXISTS idx_workout_combinations_ftp_power ON workout_combinations (ftp, work_power);