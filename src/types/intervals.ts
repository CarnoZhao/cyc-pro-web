/**
 * 运动员当前状态（从登录结果或 athlete profile API 获取）
 */
export interface AthleteProfile {
  id: string;
  name: string;
  icu_ctl?: number;
  icu_atl?: number;
  icu_tsb?: number;
  icu_ftp?: number;
  icu_weight?: number;
  [key: string]: any;
}

/**
 * Intervals.icu Wellness API 返回的原始数据
 */
export interface WellnessRaw {
  id: string;
  ctl?: number;
  atl?: number;
  rampRate?: number;
  ctlLoad?: number;
  atlLoad?: number;
  sportInfo?: Array<{
    type: string;
    eftp?: number;
    wPrime?: number;
    pMax?: number;
  }>;
  updated?: string;
  weight?: number;
  restingHR?: number;
  hrv?: number;
  hrvSDNN?: number;
  kcalConsumed?: number;
  sleepSecs?: number;
  sleepScore?: number;
  sleepQuality?: number;
  avgSleepingHR?: number;
  soreness?: number;
  fatigue?: number;
  stress?: number;
  mood?: number;
  motivation?: number;
  injury?: number;
  spO2?: number;
  systolic?: number;
  diastolic?: number;
  readiness?: number;
  vo2max?: number;
  comments?: string;
  steps?: number;
  carbohydrates?: number;
  protein?: number;
  fatTotal?: number;
}

/**
 * 数据库中存储的 Wellness 记录（仅保留有效字段）
 */
export interface WellnessDBRecord {
  id: string;
  ctl: number | null;
  atl: number | null;
  ramp_rate: number | null;
  weight: number | null;
  resting_hr: number | null;
  hrv: number | null;
  avg_sleeping_hr: number | null;
  sleep_secs: number | null;
  eftp: number | null;
  w_prime: number | null;
  p_max: number | null;
  steps: number | null;
}

/**
 * 同步状态记录
 */
export interface SyncState {
  id: string;
  last_sync_at: string;
}

/**
 * 每日每日简报（统一上下文）
 */
export interface DailyContext {
  date: string;
  content: string;
  generated_at: string;
}

/**
 * FTP 记录（以日期为 key）
 */
export interface FtpRecord {
  id: string; // YYYY-MM-DD 格式
  ftp: number;
  updated_at: string;
}

/**
 * 训练计划条目（来自 Intervals.icu events API）
 */
export interface PlannedWorkout {
  id: string;
  start_date_local: string;
  name: string;
  icu_training_load: number | null;
  moving_time: number | null;
  description: string | null;
  paired_activity_id?: string;
  external_id?: string; // 用于同步到 intervals.icu，人工创建的 workout 有此项
  workout_type?: 'intensity' | 'recovery' | 'endurance' | 'LSD'; // 训练类型
}

/**
 * Intervals.icu API 返回的原始活动数据（包含所有字段）
 */
export interface Activity {
  id: string;
  start_date_local: string;
  type: string;
  name: string;
  distance: number;
  moving_time: number;
  elapsed_time: number;
  total_elevation_gain?: number;
  average_watts?: number;
  icu_average_watts?: number;
  icu_weighted_avg_watts?: number;
  icu_ftp?: number;
  icu_variability_index?: number;
  icu_training_load?: number;
  icu_atl?: number;
  icu_ctl?: number;
  icu_intensity?: number;
  average_heartrate?: number;
  max_heartrate?: number;
  average_cadence?: number;
  average_speed?: number;
  icu_efficiency_factor?: number;
  icu_power_hr?: number;
  decoupling?: number;
  icu_joules?: number;
  icu_joules_above_ftp?: number;
  icu_max_wbal_depletion?: number;
  power_load?: number;
  hr_load?: number;
  calories?: number;
  compliance?: number;
  strain_score?: number;
  icu_power_hr_z2?: number;
  icu_cadence_z2?: number;
  source?: string;
  trainer?: boolean;
  _note?: string;
  icu_intervals?: ActivityInterval[];
  icu_groups?: any[];
  icu_zone_times?: any[];
  icu_hr_zone_times?: number[];
  interval_summary?: string[];
  icu_hrr?: any;
}

/**
 * 间歇区间数据
 */
export interface ActivityInterval {
  id: number;
  start_index: number;
  end_index: number;
  start_time: number;
  end_time: number;
  distance: number;
  moving_time: number;
  elapsed_time: number;
  type: string;
  group_id?: string | null;
  label?: string | null;
  average_watts: number;
  average_watts_kg?: number;
  max_watts?: number;
  max_watts_kg?: number;
  weighted_average_watts?: number;
  intensity?: number;
  training_load?: number;
  joules?: number;
  joules_above_ftp?: number;
  average_heartrate?: number;
  min_heartrate?: number;
  max_heartrate?: number;
  average_cadence?: number;
  min_cadence?: number;
  max_cadence?: number;
  average_speed?: number;
  min_speed?: number;
  max_speed?: number;
  total_elevation_gain?: number;
  decoupling?: number;
  strain_score?: number;
  zone?: number;
  zone_min_watts?: number;
  zone_max_watts?: number;
  wbal_start?: number;
  wbal_end?: number;
  average_stride?: number;
  average_torque?: number;
}

/**
 * 数据库中存储的活动记录（与 Supabase activities 表结构对应）
 */
export interface ActivityDBRecord {
  id: string;
  start_date_local: string;
  type: string;
  name: string;
  source: string | null;
  trainer: boolean | null;

  distance: number;
  moving_time: number;
  elapsed_time: number;

  icu_average_watts: number | null;
  icu_weighted_avg_watts: number | null;
  icu_ftp: number | null;
  icu_variability_index: number | null;
  icu_intensity: number | null;

  average_heartrate: number | null;
  max_heartrate: number | null;
  icu_efficiency_factor: number | null;
  icu_power_hr: number | null;
  decoupling: number | null;

  average_cadence: number | null;

  icu_training_load: number | null;
  icu_atl: number | null;
  icu_ctl: number | null;
  power_load: number | null;
  hr_load: number | null;

  total_elevation_gain: number | null;

  icu_joules: number | null;
  icu_joules_above_ftp: number | null;
  icu_max_wbal_depletion: number | null;

  average_speed: number | null;

  calories: number | null;
  compliance: number | null;
  strain_score: number | null;
  icu_power_hr_z2: number | null;
  icu_cadence_z2: number | null;

  icu_intervals: ActivityInterval[] | null;
  icu_groups: any[] | null;
  icu_zone_times: any[] | null;
  icu_hr_zone_times: number[] | null;
  interval_summary: string[] | null;
  icu_hrr: any | null;
}