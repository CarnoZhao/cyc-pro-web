-- 活动表重构迁移脚本
-- 将 raw_data JSONB 中的重要字段提取为独立列，减少数据传输量
-- 执行前请备份数据！

-- 1. 删除旧表并重建（开发阶段，数据可重新同步）
DROP TABLE IF EXISTS activities;

CREATE TABLE activities (
  -- 基础信息
  id TEXT PRIMARY KEY,
  start_date_local TIMESTAMPTZ NOT NULL,
  type TEXT NOT NULL,
  name TEXT NOT NULL,
  source TEXT,
  trainer BOOLEAN,

  -- 距离 / 时间
  distance REAL DEFAULT 0,
  moving_time INTEGER DEFAULT 0,
  elapsed_time INTEGER DEFAULT 0,

  -- 功率
  icu_average_watts REAL,
  icu_weighted_avg_watts REAL,       -- NP (标准化功率)
  icu_ftp REAL,                      -- 活动时的 FTP
  icu_variability_index REAL,        -- VI
  icu_intensity REAL,                -- IF (强度因子)

  -- 心率
  average_heartrate REAL,
  max_heartrate REAL,
  icu_efficiency_factor REAL,        -- EF
  icu_power_hr REAL,                 -- 功率心率比
  decoupling REAL,                   -- 心率解耦

  -- 踏频
  average_cadence REAL,

  -- 负荷
  icu_training_load REAL,            -- TSS
  icu_atl REAL,                      -- 疲劳 (ATL)
  icu_ctl REAL,                      -- 体能 (CTL)
  power_load REAL,
  hr_load REAL,

  -- 爬升
  total_elevation_gain REAL,

  -- 做功
  icu_joules REAL,
  icu_joules_above_ftp REAL,
  icu_max_wbal_depletion REAL,

  -- 速度
  average_speed REAL,

  -- 其他
  calories REAL,
  compliance REAL,                   -- 训练计划执行度
  strain_score REAL,
  icu_power_hr_z2 REAL,              -- Z2 功率心率比
  icu_cadence_z2 REAL,               -- Z2 踏频

  -- 复杂结构保留为 JSONB
  icu_intervals JSONB,               -- 间歇区间详情
  icu_groups JSONB,                  -- 区间分组
  icu_zone_times JSONB,              -- 功率区间时间
  icu_hr_zone_times JSONB,           -- 心率区间时间
  interval_summary JSONB,            -- 间歇摘要
  icu_hrr JSONB,                     -- 心率恢复

  -- 时间戳
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 2. 创建索引
CREATE INDEX idx_activities_start_date ON activities (start_date_local DESC);
CREATE INDEX idx_activities_type ON activities (type);
