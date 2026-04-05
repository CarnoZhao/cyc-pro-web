import type { Activity, ActivityDBRecord, PlannedWorkout, WellnessRaw, WellnessDBRecord, DailyContext, FtpRecord } from '../types/intervals';
import { getDbProvider } from './dbProvider';

/**
 * 内存缓存：避免 Tab 切换时重复请求
 */
interface CacheEntry {
  data: ActivityDBRecord[];
  timestamp: number;
  limit: number;
}

let activitiesCache: CacheEntry | null = null;
const CACHE_TTL_MS = 5 * 60 * 1000;

export function invalidateActivitiesCache(): void {
  activitiesCache = null;
}

/**
 * 将 API 返回的 Activity 映射为数据库记录
 */
function mapActivityToRecord(act: Activity): ActivityDBRecord {
  return {
    id: act.id,
    start_date_local: act.start_date_local,
    type: act.type || 'Unknown',
    name: act.name || '未命名活动',
    source: act.source ?? null,
    trainer: act.trainer ?? null,

    distance: act.distance || 0,
    moving_time: act.moving_time || 0,
    elapsed_time: act.elapsed_time || 0,

    icu_average_watts: act.icu_average_watts ?? null,
    icu_weighted_avg_watts: act.icu_weighted_avg_watts ?? null,
    icu_ftp: act.icu_ftp ?? null,
    icu_variability_index: act.icu_variability_index ?? null,
    icu_intensity: act.icu_intensity ?? null,

    average_heartrate: act.average_heartrate ?? null,
    max_heartrate: act.max_heartrate ?? null,
    icu_efficiency_factor: act.icu_efficiency_factor ?? null,
    icu_power_hr: act.icu_power_hr ?? null,
    decoupling: act.decoupling ?? null,

    average_cadence: act.average_cadence ?? null,

    icu_training_load: act.icu_training_load ?? null,
    icu_atl: act.icu_atl ?? null,
    icu_ctl: act.icu_ctl ?? null,
    power_load: act.power_load ?? null,
    hr_load: act.hr_load ?? null,

    total_elevation_gain: act.total_elevation_gain ?? null,

    icu_joules: act.icu_joules ?? null,
    icu_joules_above_ftp: act.icu_joules_above_ftp ?? null,
    icu_max_wbal_depletion: act.icu_max_wbal_depletion ?? null,

    average_speed: act.average_speed ?? null,

    calories: act.calories ?? null,
    compliance: act.compliance ?? null,
    strain_score: act.strain_score ?? null,
    icu_power_hr_z2: act.icu_power_hr_z2 ?? null,
    icu_cadence_z2: act.icu_cadence_z2 ?? null,

    icu_intervals: act.icu_intervals ?? null,
    icu_groups: act.icu_groups ?? null,
    icu_zone_times: act.icu_zone_times ?? null,
    icu_hr_zone_times: act.icu_hr_zone_times ?? null,
    interval_summary: act.interval_summary ?? null,
    icu_hrr: act.icu_hrr ?? null,
  };
}

/**
 * 将从 Intervals.icu 获取的活动列表同步到数据库
 */
export async function syncActivitiesToDB(activities: Activity[]): Promise<boolean> {
  if (!activities || activities.length === 0) return true;

  const records = activities
    .filter(act => act.type && (act.moving_time || 0) > 0)
    .map(mapActivityToRecord);

  try {
    await getDbProvider().upsertActivities(records);
    invalidateActivitiesCache();
    return true;
  } catch (e) {
    console.error('同步数据失败:', e);
    return false;
  }
}

/**
 * 从数据库获取活动列表（带内存缓存）
 * offset > 0 时跳过缓存，直接从数据库拉取
 */
export async function getActivitiesFromDB(limit: number = 20, offset: number = 0): Promise<ActivityDBRecord[]> {
  if (offset === 0 && activitiesCache && activitiesCache.limit >= limit && Date.now() - activitiesCache.timestamp < CACHE_TTL_MS) {
    return activitiesCache.data.slice(0, limit);
  }

  try {
    const records = await getDbProvider().getActivities(limit, offset);

    if (offset === 0) {
      activitiesCache = { data: records, timestamp: Date.now(), limit };
    }

    return records;
  } catch (e) {
    console.error('获取活动数据失败:', e);
    return [];
  }
}

/**
 * 获取单个活动的完整数据
 */
export async function getActivityDetailFromDB(activityId: string): Promise<ActivityDBRecord | null> {
  try {
    return (await getDbProvider().getActivityDetail(activityId)) ?? null;
  } catch (e) {
    console.error(`获取活动详情失败 [${activityId}]:`, e);
    return null;
  }
}

/**
 * 同步训练计划到数据库
 */
export async function syncWorkoutsToDB(workouts: PlannedWorkout[]): Promise<boolean> {
  if (!workouts || workouts.length === 0) return true;

  try {
    await getDbProvider().upsertWorkouts(workouts);
    return true;
  } catch (e) {
    console.error('同步训练计划失败:', e);
    return false;
  }
}

/**
 * 删除训练计划（用于检测 intervals.icu 上已被删除的 workout）
 */
export async function deleteWorkoutsFromDB(ids: string[]): Promise<boolean> {
  if (!ids || ids.length === 0) return true;

  try {
    await getDbProvider().deleteWorkouts(ids);
    return true;
  } catch (e) {
    console.error('删除训练计划失败:', e);
    return false;
  }
}

/**
 * Workout 内存缓存
 */
interface WorkoutCacheEntry {
  data: PlannedWorkout[];
  timestamp: number;
  oldest: string;
  newest: string;
}

let workoutsCache: WorkoutCacheEntry | null = null;

export function invalidateWorkoutsCache(): void {
  workoutsCache = null;
}

/**
 * 从数据库获取训练计划列表（带内存缓存）
 */
export async function getWorkoutsFromDB(
  oldest: string,
  newest: string
): Promise<PlannedWorkout[]> {
  if (workoutsCache && workoutsCache.oldest === oldest && workoutsCache.newest === newest && Date.now() - workoutsCache.timestamp < CACHE_TTL_MS) {
    return workoutsCache.data;
  }

  try {
    const records = await getDbProvider().getWorkouts(oldest, newest);
    workoutsCache = { data: records, timestamp: Date.now(), oldest, newest };
    return records;
  } catch (e) {
    console.error('获取训练计划失败:', e);
    return [];
  }
}

// ============================================================
// AI 报告相关操作
// ============================================================

export interface AiReport {
  id: string;
  type: 'status_analysis' | 'activity_report' | 'activity_compare' | 'plan_advice';
  title: string;
  prompt: string;
  system_prompt: string;
  reply: string | null;
  status: 'pending' | 'generating' | 'done' | 'error';
  error_message: string | null;
  created_at: string;
}

/**
 * 保存 AI 报告到数据库
 */
export async function saveAiReport(report: Omit<AiReport, 'created_at'>): Promise<boolean> {
  try {
    await getDbProvider().saveAiReport({ ...report, created_at: new Date().toISOString() });
    return true;
  } catch (e) {
    console.error('保存 AI 报告失败:', e);
    return false;
  }
}

/**
 * 更新 AI 报告的回复内容和状态
 */
export async function updateAiReportReply(
  reportId: string,
  reply: string | null,
  status: AiReport['status'],
  errorMessage?: string,
): Promise<boolean> {
  try {
    await getDbProvider().updateAiReportReply(reportId, reply, status, errorMessage);
    return true;
  } catch (e) {
    console.error('更新 AI 报告失败:', e);
    return false;
  }
}

/**
 * AI 报告列表内存缓存
 */
interface AiReportCacheEntry {
  data: AiReport[];
  timestamp: number;
  limit: number;
}

let aiReportsCache: AiReportCacheEntry | null = null;

export function invalidateAiReportsCache(): void {
  aiReportsCache = null;
}

/**
 * 获取 AI 报告列表（按时间降序，带内存缓存）
 */
export async function getAiReports(limit: number = 20): Promise<AiReport[]> {
  if (aiReportsCache && aiReportsCache.limit >= limit && Date.now() - aiReportsCache.timestamp < CACHE_TTL_MS) {
    return aiReportsCache.data.slice(0, limit);
  }

  try {
    const records = await getDbProvider().getAiReports(limit);
    aiReportsCache = { data: records, timestamp: Date.now(), limit };
    return records;
  } catch (e) {
    console.error('获取 AI 报告列表失败:', e);
    return [];
  }
}

/**
 * 获取单个 AI 报告
 */
export async function getAiReportById(reportId: string): Promise<AiReport | null> {
  try {
    return (await getDbProvider().getAiReportById(reportId)) ?? null;
  } catch (e) {
    console.error('获取 AI 报告失败:', e);
    return null;
  }
}

// ============================================================
// Wellness 数据操作
// ============================================================

/**
 * 将 Wellness API 原始数据映射为数据库记录
 */
function mapWellnessToRecord(raw: WellnessRaw): WellnessDBRecord {
  const rideInfo = raw.sportInfo?.find(s => s.type === 'Ride');
  return {
    id: raw.id,
    ctl: raw.ctl ?? null,
    atl: raw.atl ?? null,
    ramp_rate: raw.rampRate ?? null,
    weight: raw.weight || null,
    resting_hr: raw.restingHR || null,
    hrv: raw.hrv || null,
    avg_sleeping_hr: raw.avgSleepingHR || null,
    sleep_secs: raw.sleepSecs || null,
    eftp: rideInfo?.eftp || null,
    w_prime: rideInfo?.wPrime || null,
    p_max: rideInfo?.pMax || null,
    steps: raw.steps || null,
  };
}

/**
 * 将 Wellness 数据同步到数据库
 */
export async function syncWellnessToDB(wellnessData: WellnessRaw[]): Promise<boolean> {
  if (!wellnessData || wellnessData.length === 0) return true;

  const records = wellnessData.map(mapWellnessToRecord);

  try {
    await getDbProvider().upsertWellness(records);
    invalidateWellnessCache();
    return true;
  } catch (e) {
    console.error('同步 Wellness 数据失败:', e);
    return false;
  }
}

/**
 * Wellness 内存缓存
 */
interface WellnessCacheEntry {
  data: WellnessDBRecord[];
  timestamp: number;
  oldest: string;
  newest: string;
}

let wellnessCache: WellnessCacheEntry | null = null;

export function invalidateWellnessCache(): void {
  wellnessCache = null;
}

/**
 * 从数据库获取指定日期范围的 Wellness 数据
 */
export async function getWellnessFromDB(
  oldest: string,
  newest: string
): Promise<WellnessDBRecord[]> {
  if (
    wellnessCache &&
    wellnessCache.oldest === oldest &&
    wellnessCache.newest === newest &&
    Date.now() - wellnessCache.timestamp < CACHE_TTL_MS
  ) {
    return wellnessCache.data;
  }

  try {
    const records = await getDbProvider().getWellness(oldest, newest);
    wellnessCache = { data: records, timestamp: Date.now(), oldest, newest };
    return records;
  } catch (e) {
    console.error('获取 Wellness 数据失败:', e);
    return [];
  }
}

/**
 * 获取最近 N 天的 Wellness 数据
 */
export async function getRecentWellnessFromDB(days: number = 7): Promise<WellnessDBRecord[]> {
  const newest = new Date().toISOString().split('T')[0];
  const oldestDate = new Date();
  oldestDate.setDate(oldestDate.getDate() - days);
  const oldest = oldestDate.toISOString().split('T')[0];
  return getWellnessFromDB(oldest, newest);
}

/**
 * 删除 AI 报告
 */
export async function deleteAiReport(reportId: string): Promise<boolean> {
  try {
    await getDbProvider().deleteAiReport(reportId);
    return true;
  } catch (e) {
    console.error('删除 AI 报告失败:', e);
    return false;
  }
}

// ============================================================
// 同步状态管理
// ============================================================

const SYNC_STATE_LOCAL_KEY = 'cyc_pro_sync_state';

/**
 * 获取最近同步时间（优先本地缓存，兜底数据库）
 */
export async function getLastSyncTime(syncId: string = 'incremental'): Promise<Date | null> {
  // 优先从 localStorage 读取
  try {
    const cached = localStorage.getItem(`${SYNC_STATE_LOCAL_KEY}_${syncId}`);
    if (cached) return new Date(cached);
  } catch { /* ignore */ }

  // 兜底从数据库读取
  try {
    const state = await getDbProvider().getSyncState(syncId);
    if (!state) return null;
    const syncTime = new Date(state.last_sync_at);

    // 回写到 localStorage
    try {
      localStorage.setItem(`${SYNC_STATE_LOCAL_KEY}_${syncId}`, syncTime.toISOString());
    } catch { /* ignore */ }

    return syncTime;
  } catch {
    return null;
  }
}

/**
 * 更新最近同步时间
 */
export async function updateLastSyncTime(syncId: string = 'incremental'): Promise<void> {
  const now = new Date().toISOString();

  // 写入 localStorage
  try {
    localStorage.setItem(`${SYNC_STATE_LOCAL_KEY}_${syncId}`, now);
  } catch { /* ignore */ }

  // 写入数据库
  try {
    await getDbProvider().upsertSyncState(syncId, now);
  } catch { /* ignore */ }
}

/**
 * 检查是否需要增量同步（距上次同步超过指定时间）
 */
export async function needsIncrementalSync(thresholdMs: number = 2 * 60 * 60 * 1000): Promise<boolean> {
  const lastSync = await getLastSyncTime('incremental');
  if (!lastSync) return true;
  return Date.now() - lastSync.getTime() > thresholdMs;
}

/**
 * 同步单条活动到数据库
 */
export async function syncSingleActivityToDB(activity: Activity): Promise<boolean> {
  const record = mapActivityToRecord(activity);
  try {
    await getDbProvider().upsertSingleActivity(record);
    invalidateActivitiesCache();
    return true;
  } catch (e) {
    console.error(`同步单条活动失败 [${activity.id}]:`, e);
    return false;
  }
}

// ============================================================
// Daily Context（每日每日简报）
// ============================================================

const DAILY_CONTEXT_CACHE_KEY = 'daily_context_';

/**
 * 从数据库获取指定日期的每日简报（优先本地缓存）
 */
export async function getDailyContext(date: string): Promise<DailyContext | null> {
  // 优先 localStorage
  try {
    const cached = localStorage.getItem(DAILY_CONTEXT_CACHE_KEY + date);
    if (cached) return JSON.parse(cached) as DailyContext;
  } catch { /* ignore */ }

  // 兜底数据库
  try {
    const context = await getDbProvider().getDailyContext(date);
    if (!context) return null;

    // 回写 localStorage
    try {
      localStorage.setItem(DAILY_CONTEXT_CACHE_KEY + date, JSON.stringify(context));
    } catch { /* ignore */ }

    return context;
  } catch {
    return null;
  }
}

/**
 * 清除指定日期的每日简报本地缓存
 */
export function invalidateDailyContextCache(date: string): void {
  try {
    localStorage.removeItem(DAILY_CONTEXT_CACHE_KEY + date);
  } catch { /* ignore */ }
}

/**
 * 获取所有每日简报列表（按日期降序）
 */
export async function getAllDailyContexts(limit: number = 30): Promise<DailyContext[]> {
  try {
    return await getDbProvider().getAllDailyContexts(limit);
  } catch (e) {
    console.error('获取每日简报列表失败:', e);
    return [];
  }
}

/**
 * 删除指定日期的每日简报
 */
export async function deleteDailyContext(date: string): Promise<boolean> {
  try {
    await getDbProvider().deleteDailyContext(date);

    // 清除 localStorage 缓存
    try {
      localStorage.removeItem(DAILY_CONTEXT_CACHE_KEY + date);
    } catch { /* ignore */ }

    return true;
  } catch (e) {
    console.error('删除每日简报失败:', e);
    return false;
  }
}

/**
 * 保存每日简报到数据库 + 本地缓存
 */
export async function saveDailyContext(context: DailyContext): Promise<boolean> {
  try {
    await getDbProvider().upsertDailyContext(context);

    // 写入 localStorage
    try {
      localStorage.setItem(DAILY_CONTEXT_CACHE_KEY + context.date, JSON.stringify(context));
    } catch { /* ignore */ }

    return true;
  } catch (e) {
    console.error('保存每日简报失败:', e);
    return false;
  }
}

// ============================================================
// Athlete Settings（FTP 等运动员设置）
// ============================================================

const FTP_STORAGE_KEY = 'athlete_ftp';

/**
 * 获取存储的 FTP 值（最新值）
 * 优先 localStorage，默认返回 280
 */
export function getStoredFtp(): number {
  try {
    const stored = localStorage.getItem(FTP_STORAGE_KEY);
    if (stored) {
      const ftp = parseInt(stored, 10);
      if (!isNaN(ftp) && ftp > 0) {
        return ftp;
      }
    }
  } catch { /* ignore */ }
  return 280; // 默认值
}

/**
 * 存储 FTP 值到 localStorage（最新值缓存）
 */
export function setStoredFtp(ftp: number): void {
  try {
    localStorage.setItem(FTP_STORAGE_KEY, String(ftp));
  } catch { /* ignore */ }
}

// ============================================================
// FTP 数据操作（按日期存储）
// ============================================================

/**
 * FTP 内存缓存
 */
interface FtpCacheEntry {
  data: FtpRecord[];
  timestamp: number;
  oldest: string;
  newest: string;
}

let ftpCache: FtpCacheEntry | null = null;

export function invalidateFtpCache(): void {
  ftpCache = null;
}

/**
 * 同步 FTP 数据到数据库（按日期存储）
 */
export async function syncFtpToDB(records: FtpRecord[]): Promise<boolean> {
  if (!records || records.length === 0) return true;

  try {
    await getDbProvider().upsertFtp(records);
    invalidateFtpCache();
    return true;
  } catch (e) {
    console.error('同步 FTP 数据失败:', e);
    return false;
  }
}

/**
 * 从数据库获取指定日期范围的 FTP 数据
 */
export async function getFtpFromDB(
  oldest: string,
  newest: string
): Promise<FtpRecord[]> {
  if (
    ftpCache &&
    ftpCache.oldest === oldest &&
    ftpCache.newest === newest &&
    Date.now() - ftpCache.timestamp < CACHE_TTL_MS
  ) {
    return ftpCache.data;
  }

  try {
    const records = await getDbProvider().getFtp(oldest, newest);
    ftpCache = { data: records, timestamp: Date.now(), oldest, newest };
    return records;
  } catch (e) {
    console.error('获取 FTP 数据失败:', e);
    return [];
  }
}

/**
 * 获取指定日期的 FTP 值
 * 如果该日期没有记录，返回最新的 localStorage 缓存值
 */
export async function getFtpForDate(date: string): Promise<number> {
  try {
    const record = await getDbProvider().getFtpByDate(date);
    if (record && record.ftp > 0) {
      return record.ftp;
    }
  } catch { /* ignore */ }

  // 兜底：返回 localStorage 中缓存的最新值
  return getStoredFtp();
}

/**
 * 获取 FTP 记录并合并到 wellness 数据的映射中
 * 用于每日简报显示每天的 FTP 值
 */
export async function getFtpMapForDates(
  oldest: string,
  newest: string
): Promise<Map<string, number>> {
  const records = await getFtpFromDB(oldest, newest);
  const map = new Map<string, number>();
  for (const r of records) {
    if (r.ftp > 0) {
      map.set(r.id, r.ftp);
    }
  }
  return map;
}

// Re-export storage mode helpers for UI usage
export { getStorageMode, setStorageMode, type StorageMode } from './dbProvider';
