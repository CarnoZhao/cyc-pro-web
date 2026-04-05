import { loadApiConfig } from './config';
import {
  syncActivitiesToDB,
  syncWorkoutsToDB,
  syncWellnessToDB,
  syncSingleActivityToDB,
  syncFtpToDB,
  deleteWorkoutsFromDB,
  getLastSyncTime,
  updateLastSyncTime,
  needsIncrementalSync,
  invalidateActivitiesCache,
  invalidateWorkoutsCache,
  invalidateWellnessCache,
  invalidateFtpCache,
  setStoredFtp,
} from './db';
import {
  fetchActivities,
  fetchActivityDetail,
  fetchActivityDetailBrowser,
  fetchPlannedWorkouts,
  fetchWellnessRange,
  fetchAthleteSettings,
  loginSession,
} from './intervals';
import type { Activity } from '../types/intervals';

export type SyncProgress = {
  phase: string;
  detail?: string;
};

type ProgressCallback = (progress: SyncProgress) => void;

/**
 * 格式化日期为 YYYY-MM-DD（本地时区）
 */
function toDateStr(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * 计算未来 N 天的日期字符串
 */
function futureDateStr(days: number): string {
  const date = new Date();
  date.setDate(date.getDate() + days);
  return toDateStr(date);
}

/**
 * 尝试通过浏览器 session 或 API key 获取活动详情
 */
async function fetchDetailWithFallback(
  activityId: string,
  apiKey: string,
  useBrowser: boolean
): Promise<Activity | null> {
  if (useBrowser) {
    const detail = await fetchActivityDetailBrowser(activityId);
    if (detail) return detail;
  }
  try {
    return await fetchActivityDetail(activityId, apiKey);
  } catch {
    return null;
  }
}

// ============================================================
// 增量同步（首页自动触发）
// ============================================================

/**
 * 检查是否需要增量同步，如果需要则自动执行
 * 返回 true 表示执行了同步，false 表示不需要
 */
export async function runIncrementalSyncIfNeeded(
  onProgress?: ProgressCallback
): Promise<boolean> {
  const shouldSync = await needsIncrementalSync();
  if (!shouldSync) return false;

  await runIncrementalSync(onProgress);
  return true;
}

/**
 * 执行增量同步
 * - activity: 获取最近更新日至今的新增活动
 * - workout: 覆盖更新最近更新日至未来 7 天
 * - wellness: 覆盖更新最近更新日至当天
 */
export async function runIncrementalSync(
  onProgress?: ProgressCallback
): Promise<void> {
  const config = loadApiConfig();
  if (!config.athleteId || !config.apiKey) {
    throw new Error('请先配置 Athlete ID 和 API Key');
  }

  const { athleteId, apiKey } = config;
  const todayStr = toDateStr(new Date());
  const futureStr = futureDateStr(7);

  // 确定增量起始日期
  const lastSync = await getLastSyncTime('incremental');
  const incrementalStartStr = lastSync ? toDateStr(lastSync) : todayStr;

  // 尝试浏览器登录
  let useBrowser = false;
  if (config.email && config.password) {
    onProgress?.({ phase: '登录', detail: '尝试浏览器登录...' });
    const profile = await loginSession(config.email, config.password);
    useBrowser = !!profile;
  }

  // 1. 增量同步 Activity
  onProgress?.({ phase: '活动', detail: `获取 ${incrementalStartStr} 以来的新活动...` });
  try {
    const activityIds = await fetchActivities(athleteId, apiKey, incrementalStartStr, undefined, 'id');
    if (activityIds.length > 0) {
      onProgress?.({ phase: '活动', detail: `发现 ${activityIds.length} 条活动，正在获取详情...` });
      const detailedActivities: Activity[] = [];
      for (const summary of activityIds) {
        const detail = await fetchDetailWithFallback(summary.id, apiKey, useBrowser);
        if (detail) detailedActivities.push(detail);
      }
      const validActivities = detailedActivities.filter(act => act.type && (act.moving_time || 0) > 0);
      if (validActivities.length > 0) {
        await syncActivitiesToDB(validActivities);
        onProgress?.({ phase: '活动', detail: `已同步 ${validActivities.length} 条活动` });
      }
    }
  } catch (error) {
    console.warn('增量同步活动失败:', error);
  }

  // 2. 覆盖同步 Workout（最近更新日 ~ 未来 7 天）+ 检测删除
  onProgress?.({ phase: '训练计划', detail: `同步 ${incrementalStartStr} ~ ${futureStr}...` });
  try {
    const workouts = await fetchPlannedWorkouts(athleteId, apiKey, incrementalStartStr, futureStr);
    if (workouts.length > 0) {
      await syncWorkoutsToDB(workouts);
      onProgress?.({ phase: '训练计划', detail: `已同步 ${workouts.length} 条训练计划` });
    }

    // 检测被删除的 workout：获取本地 DB 中该日期范围的所有 workout
    // 对比 remote IDs，删除本地有但 remote 没有的记录
    const { getWorkoutsFromDB } = await import('./db');
    const localWorkouts = await getWorkoutsFromDB(incrementalStartStr, futureStr);
    const remoteIds = new Set(workouts.map((w: any) => w.id));
    const toDelete = localWorkouts
      .filter(w => !remoteIds.has(w.id))
      .map(w => w.id);

    if (toDelete.length > 0) {
      await deleteWorkoutsFromDB(toDelete);
      onProgress?.({ phase: '训练计划', detail: `检测到 ${toDelete.length} 条训练计划已被删除` });
    }
  } catch (error) {
    console.warn('增量同步训练计划失败:', error);
  }

  // 3. 覆盖同步 Wellness（最近更新日 ~ 当天）
  onProgress?.({ phase: 'Wellness', detail: `同步 ${incrementalStartStr} ~ ${todayStr}...` });
  try {
    const wellnessData = await fetchWellnessRange(athleteId, apiKey, incrementalStartStr, todayStr);
    if (wellnessData.length > 0) {
      await syncWellnessToDB(wellnessData);
      onProgress?.({ phase: 'Wellness', detail: `已同步 ${wellnessData.length} 天 Wellness 数据` });
    }
  } catch (error) {
    console.warn('增量同步 Wellness 失败:', error);
  }

  // 4. 同步 FTP（运动员设置）- 存储到数据库（按日期）
  onProgress?.({ phase: '设置', detail: '获取 FTP 设置...' });
  try {
    const settings = await fetchAthleteSettings(athleteId, apiKey);
    if (settings?.ftp) {
      // 存储到 localStorage（最新值缓存）
      setStoredFtp(settings.ftp);

      // 存储到数据库（今天日期的 FTP 记录）
      const ftpRecord = {
        id: todayStr,
        ftp: settings.ftp,
        updated_at: new Date().toISOString(),
      };
      await syncFtpToDB([ftpRecord]);
      invalidateFtpCache();

      onProgress?.({ phase: '设置', detail: `FTP: ${settings.ftp}W` });
    }
  } catch (error) {
    console.warn('获取 FTP 失败:', error);
  }

  // 更新同步时间
  await updateLastSyncTime('incremental');
  onProgress?.({ phase: '完成', detail: '增量同步完成' });
}

// ============================================================
// 全量同步（DataManagement 手动触发）
// ============================================================

/**
 * 执行全量覆盖同步
 * - activity: 根据 oldest 全量拉取
 * - workout: oldest ~ 未来 7 天
 * - wellness: oldest ~ 当天
 */
export async function runFullSync(
  oldest: string,
  onProgress?: ProgressCallback
): Promise<{ activityCount: number; workoutCount: number; wellnessCount: number }> {
  const config = loadApiConfig();
  if (!config.athleteId || !config.apiKey) {
    throw new Error('请先配置 Athlete ID 和 API Key');
  }

  const { athleteId, apiKey } = config;
  const todayStr = toDateStr(new Date());
  const futureStr = futureDateStr(7);
  let activityCount = 0;
  let workoutCount = 0;
  let wellnessCount = 0;

  // 尝试浏览器登录
  let useBrowser = false;
  if (config.email && config.password) {
    onProgress?.({ phase: '登录', detail: '尝试浏览器登录...' });
    const profile = await loginSession(config.email, config.password);
    useBrowser = !!profile;
  }

  // 1. 全量同步 Activity
  onProgress?.({ phase: '活动', detail: `获取 ${oldest} 以来的所有活动...` });
  try {
    const activitySummaries = await fetchActivities(athleteId, apiKey, oldest, undefined, 'id');
    onProgress?.({ phase: '活动', detail: `发现 ${activitySummaries.length} 条活动，正在逐个获取详情...` });

    const detailedActivities: Activity[] = [];
    for (let i = 0; i < activitySummaries.length; i++) {
      const summary = activitySummaries[i];
      onProgress?.({ phase: '活动', detail: `获取详情 ${i + 1}/${activitySummaries.length}: ${summary.id}` });
      const detail = await fetchDetailWithFallback(summary.id, apiKey, useBrowser);
      if (detail) detailedActivities.push(detail);
    }

    const validActivities = detailedActivities.filter(act => act.type && (act.moving_time || 0) > 0);
    if (validActivities.length > 0) {
      await syncActivitiesToDB(validActivities);
      activityCount = validActivities.length;
      onProgress?.({ phase: '活动', detail: `已同步 ${activityCount} 条活动` });
    }
  } catch (error) {
    console.warn('全量同步活动失败:', error);
    onProgress?.({ phase: '活动', detail: `同步失败: ${error}` });
  }

  // 2. 全量同步 Workout（oldest ~ 未来 7 天）
  onProgress?.({ phase: '训练计划', detail: `同步 ${oldest} ~ ${futureStr}...` });
  try {
    const workouts = await fetchPlannedWorkouts(athleteId, apiKey, oldest, futureStr);
    if (workouts.length > 0) {
      await syncWorkoutsToDB(workouts);
      workoutCount = workouts.length;
      onProgress?.({ phase: '训练计划', detail: `已同步 ${workoutCount} 条训练计划` });
    }

    // 检测被删除的 workout：获取本地 DB 中该日期范围的所有 workout
    // 对比 remote IDs，删除本地有但 remote 没有的记录
    const { getWorkoutsFromDB } = await import('./db');
    const localWorkouts = await getWorkoutsFromDB(oldest, futureStr);
    const remoteIds = new Set(workouts.map((w: any) => w.id));
    const toDelete = localWorkouts
      .filter(w => !remoteIds.has(w.id))
      .map(w => w.id);

    if (toDelete.length > 0) {
      await deleteWorkoutsFromDB(toDelete);
      onProgress?.({ phase: '训练计划', detail: `检测到 ${toDelete.length} 条训练计划已被删除` });
    }
  } catch (error) {
    console.warn('全量同步训练计划失败:', error);
    onProgress?.({ phase: '训练计划', detail: `同步失败：${error}` });
  }


  // 3. 全量同步 Wellness（oldest ~ 当天）
  onProgress?.({ phase: 'Wellness', detail: `同步 ${oldest} ~ ${todayStr}...` });
  try {
    const wellnessData = await fetchWellnessRange(athleteId, apiKey, oldest, todayStr);
    if (wellnessData.length > 0) {
      await syncWellnessToDB(wellnessData);
      wellnessCount = wellnessData.length;
      onProgress?.({ phase: 'Wellness', detail: `已同步 ${wellnessCount} 天 Wellness 数据` });
    }
  } catch (error) {
    console.warn('全量同步 Wellness 失败:', error);
    onProgress?.({ phase: 'Wellness', detail: `同步失败: ${error}` });
  }

  // 4. 同步 FTP（运动员设置）- 存储到数据库（按日期）
  onProgress?.({ phase: '设置', detail: '获取 FTP 设置...' });
  try {
    const settings = await fetchAthleteSettings(athleteId, apiKey);
    if (settings?.ftp) {
      // 存储到 localStorage（最新值缓存）
      setStoredFtp(settings.ftp);

      // 存储到数据库（今天日期的 FTP 记录）
      const ftpRecord = {
        id: todayStr,
        ftp: settings.ftp,
        updated_at: new Date().toISOString(),
      };
      await syncFtpToDB([ftpRecord]);
      invalidateFtpCache();

      onProgress?.({ phase: '设置', detail: `FTP: ${settings.ftp}W` });
    }
  } catch (error) {
    console.warn('获取 FTP 失败:', error);
  }

  // 更新同步时间
  await updateLastSyncTime('incremental');
  invalidateActivitiesCache();
  invalidateWorkoutsCache();
  invalidateWellnessCache();
  invalidateFtpCache();

  onProgress?.({ phase: '完成', detail: `全量同步完成：${activityCount} 活动 / ${workoutCount} 计划 / ${wellnessCount} 天 Wellness` });
  return { activityCount, workoutCount, wellnessCount };
}

// ============================================================
// 单条活动同步（ActivityDetailModal 手动触发）
// ============================================================

/**
 * 根据 activity id 单独覆盖更新
 */
export async function syncSingleActivity(
  activityId: string,
  onProgress?: ProgressCallback
): Promise<Activity | null> {
  const config = loadApiConfig();
  if (!config.apiKey) {
    throw new Error('请先配置 API Key');
  }

  onProgress?.({ phase: '活动', detail: `正在获取活动 ${activityId} 的最新数据...` });

  // 尝试浏览器登录
  let useBrowser = false;
  if (config.email && config.password) {
    const profile = await loginSession(config.email, config.password);
    useBrowser = !!profile;
  }

  const detail = await fetchDetailWithFallback(activityId, config.apiKey, useBrowser);
  if (!detail) {
    throw new Error(`获取活动 ${activityId} 详情失败`);
  }

  const success = await syncSingleActivityToDB(detail);
  if (!success) {
    throw new Error(`保存活动 ${activityId} 到数据库失败`);
  }

  onProgress?.({ phase: '完成', detail: '活动数据已更新' });
  return detail;
}
