-- Wellness 数据表（来自 Intervals.icu Wellness API）
-- 仅保留有效数据列
CREATE TABLE IF NOT EXISTS wellness (
  id TEXT PRIMARY KEY,                    -- 日期字符串，如 "2026-03-28"

  -- PMC 指标
  ctl REAL,
  atl REAL,
  ramp_rate REAL,

  -- 体重
  weight REAL,

  -- 心率与 HRV
  resting_hr INTEGER,
  hrv REAL,
  avg_sleeping_hr REAL,

  -- 睡眠
  sleep_secs INTEGER,

  -- 运动表现（来自 sportInfo.Ride）
  eftp REAL,
  w_prime REAL,
  p_max REAL,

  -- 步数
  steps INTEGER
);

CREATE INDEX IF NOT EXISTS idx_wellness_id ON wellness (id DESC);

-- 同步状态表：记录各类数据的最近同步时间
CREATE TABLE IF NOT EXISTS sync_state (
  id TEXT PRIMARY KEY,                    -- 同步类型标识，如 "incremental"
  last_sync_at TIMESTAMPTZ NOT NULL       -- 最近同步时间
);

-- 每日每日简报表：存储基于某天数据生成的统一背景信息
CREATE TABLE IF NOT EXISTS daily_context (
  date TEXT PRIMARY KEY,                  -- 基准日期，如 "2026-03-29"
  content TEXT NOT NULL,                  -- 每日简报纯文本内容
  generated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
