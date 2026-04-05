import { parseWorkoutDescription } from './trainingTableBuilder';
import type { DailyContext, WellnessDBRecord, ActivityDBRecord, PlannedWorkout } from '../types/intervals';
import {
  getDailyContext,
  saveDailyContext,
  getWellnessFromDB,
  getActivitiesFromDB,
  getWorkoutsFromDB,
  getFtpMapForDates,
  getStoredFtp,
} from './db';
import { createSession, sendMessage, SYSTEM_PROMPTS, fillPromptTemplate } from './llm';

// ============================================================
// 日期工具
// ============================================================

/** 返回 YYYY-MM-DD 格式的日期字符串（本地时区） */
function toDateStr(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** 返回偏移 N 天后的日期字符串 */
function offsetDays(base: string, days: number): string {
  const date = new Date(base + 'T00:00:00');
  date.setDate(date.getDate() + days);
  return toDateStr(date);
}

/** 秒数格式化为 Xh Ym */
function formatDuration(seconds: number | null | undefined): string {
  if (!seconds) return '-';
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  return hours > 0 ? `${hours}h${minutes}m` : `${minutes}m`;
}

/** 数值格式化：保留指定小数位，null 显示 - */
function fmt(value: number | null | undefined, decimals: number = 0): string {
  if (value == null) return '-';
  return decimals > 0 ? value.toFixed(decimals) : Math.round(value).toString();
}

// ============================================================
// 每日简报各模块组装
// ============================================================

function buildFitnessStatus(date: string, wellness: WellnessDBRecord | null): string {
  if (!wellness) return '';

  const tsb = (wellness.ctl != null && wellness.atl != null)
    ? fmt(wellness.ctl - wellness.atl)
    : '-';

  // 使用存储的 FTP（来自 athlete settings），而非 wellness 中的 eftp
  const ftp = getStoredFtp();

  const lines = [
    `## 当前体能状态 (${date})`,
    `CTL=${fmt(wellness.ctl)} | ATL=${fmt(wellness.atl)} | TSB=${tsb} | FTP=${ftp}W | W'=${fmt(wellness.w_prime)} | Pmax=${fmt(wellness.p_max)}`,
    `体重=${fmt(wellness.weight, 1)}kg | 静息HR=${fmt(wellness.resting_hr)} | HRV=${fmt(wellness.hrv, 1)} | 睡眠=${formatDuration(wellness.sleep_secs)} | 睡眠HR=${fmt(wellness.avg_sleeping_hr)}`,
  ];
  return lines.join('\n') + '\n';
}

function buildWellnessTrend(records: WellnessDBRecord[], ftpMap: Map<string, number>): string {
  if (records.length === 0) return '';

  const header = '日期 | CTL | ATL | 静息HR | HRV | 睡眠h | 睡眠HR | 体重 | FTP';
  const rows = records.map(w => {
    const sleepHours = w.sleep_secs != null ? (w.sleep_secs / 3600).toFixed(1) : '-';
    const ftp = ftpMap.get(w.id) ?? '-';
    return [
      w.id,
      fmt(w.ctl), fmt(w.atl),
      fmt(w.resting_hr), fmt(w.hrv, 1),
      sleepHours, fmt(w.avg_sleeping_hr),
      fmt(w.weight, 1),
      ftp === '-' ? '-' : String(ftp),
    ].join(' | ');
  });

  return `## 近7天恢复趋势\n${header}\n${rows.join('\n')}\n`;
}

function buildRecentActivities(activities: ActivityDBRecord[]): string {
  if (activities.length === 0) return '';

  const header = '日期 | 活动名 | 时长 | NP | TSS | IF | EF | 踏频 | 场地';
  const rows = activities.map(a => {
    const date = a.start_date_local?.split('T')[0] ?? '-';
    const venue = a.trainer ? '台' : '外';
    return [
      date,
      (a.name || '-').slice(0, 20),
      formatDuration(a.moving_time),
      fmt(a.icu_weighted_avg_watts),
      fmt(a.icu_training_load),
      fmt(a.icu_intensity, 2),
      fmt(a.icu_efficiency_factor, 2),
      fmt(a.average_cadence),
      venue,
    ].join(' | ');
  });

  return `## 近期活动记录（最近${activities.length}次）\n${header}\n${rows.join('\n')}\n`;
}

function buildPlanCompliance(
  workouts: PlannedWorkout[],
  activities: ActivityDBRecord[],
): string {
  if (workouts.length === 0) return '';

  const activityMap = new Map<string, ActivityDBRecord>();
  for (const act of activities) {
    const actDate = act.start_date_local?.split('T')[0];
    if (actDate) activityMap.set(actDate, act);
  }

  const header = '日期 | 计划名 | 计划TSS | 实际TSS | 完成状态';
  const rows = workouts.map(w => {
    const planDate = w.start_date_local?.split('T')[0] ?? '-';
    const matched = activityMap.get(planDate);
    let status = '❌ 未完成';
    let actualTss = '-';
    if (w.paired_activity_id) {
      status = '✅ 已完成';
      const pairedAct = activities.find(a => a.id === w.paired_activity_id);
      actualTss = pairedAct ? fmt(pairedAct.icu_training_load) : '-';
    } else if (matched) {
      status = '⚠️ 有活动(未配对)';
      actualTss = fmt(matched.icu_training_load);
    }
    return [
      planDate,
      (w.name || '-').slice(0, 20),
      fmt(w.icu_training_load),
      actualTss,
      status,
    ].join(' | ');
  });

  return `## 训练计划达成情况（过去2周）\n${header}\n${rows.join('\n')}\n`;
}

function buildUpcomingPlan(workouts: PlannedWorkout[]): string {
  if (workouts.length === 0) return '';

  const header = '日期 | 计划名 | 计划时长 | 计划TSS | 结构';
  const rows = workouts.map(w => {
    const planDate = w.start_date_local?.split('T')[0] ?? '-';
    const structure = parseWorkoutDescription(w.description).slice(0, 40);
    return [
      planDate,
      (w.name || '-').slice(0, 20),
      formatDuration(w.moving_time),
      fmt(w.icu_training_load),
      structure || '-',
    ].join(' | ');
  });

  return `## 未来训练安排（未来7天）\n${header}\n${rows.join('\n')}\n`;
}

// ============================================================
// 核心 API
// ============================================================

/**
 * 获取指定日期的每日简报。
 * 优先从缓存/数据库读取已有报告；不存在则自动生成并保存。
 *
 * @param date 报告基准日期（YYYY-MM-DD），报告内容基于该日期的数据
 * @param forceRegenerate 是否强制重新生成（忽略已有缓存）
 */
export async function getOrGenerateDailyContext(
  date: string,
  forceRegenerate: boolean = false,
): Promise<DailyContext> {
  // 1. 检查已有报告
  if (!forceRegenerate) {
    const existing = await getDailyContext(date);
    if (existing) return existing;
  }

  // 2. 并行拉取所有数据源
  // 每日简报基于 date 前一天的数据（当天数据通常不完整）
  const dataDate = offsetDays(date, -1);
  const wellnessOldest = offsetDays(dataDate, -6);
  const pastWorkoutsOldest = offsetDays(dataDate, -13);
  const futureWorkoutsNewest = offsetDays(date, 7);

  const [
    wellnessRecords,
    recentActivities,
    pastWorkouts,
    futureWorkouts,
    ftpMap,
  ] = await Promise.all([
    getWellnessFromDB(wellnessOldest, dataDate),
    getActivitiesFromDB(7, 0),
    getWorkoutsFromDB(pastWorkoutsOldest, dataDate),
    getWorkoutsFromDB(date, futureWorkoutsNewest),
    getFtpMapForDates(wellnessOldest, dataDate),
  ]);

  // 3. 当天 wellness 记录（基于 dataDate，即 date-1）
  const todayWellness = wellnessRecords.find(w => w.id === dataDate) ?? null;

  // 4. 过滤出 dataDate（date-1）及之前的活动（每日简报不包含当天数据）
  const filteredActivities = recentActivities.filter(a => {
    const actDate = a.start_date_local?.split('T')[0];
    return actDate && actDate <= dataDate;
  });

  // 5. 组装数据摘要
  const sections = [
    buildFitnessStatus(date, todayWellness),
    buildWellnessTrend(wellnessRecords, ftpMap),
    buildRecentActivities(filteredActivities),
    buildPlanCompliance(pastWorkouts, filteredActivities),
    buildUpcomingPlan(futureWorkouts),
  ].filter(Boolean);

  const dataSection = sections.join('\n');

  // 6. 调用 LLM 生成 AI 分析报告
  let aiAnalysis = '';
  try {
    const dataBlock = `## 数据摘要\n\n${dataSection}`;
    const systemPrompt = SYSTEM_PROMPTS.contextAnalysis;
    const userMessage = fillPromptTemplate(systemPrompt, { DATA_BLOCK: dataBlock });
    const session = createSession(systemPrompt);
    aiAnalysis = await sendMessage(session, userMessage);
  } catch (error) {
    console.warn('LLM 背景分析失败，仅保存数据部分:', error);
  }

  // 7. 合并数据摘要 + AI 分析
  const content = aiAnalysis
    ? `${dataSection}\n\n---\n\n## AI 分析报告\n\n${aiAnalysis}`
    : dataSection;

  // 8. 保存
  const context: DailyContext = {
    date,
    content,
    generated_at: new Date().toISOString(),
  };
  await saveDailyContext(context);

  return context;
}

/**
 * 获取 T-1 天（昨天）的每日简报。
 * 用于首页自动生成：当天数据不完整，所以基于昨天的数据。
 * 注意：getOrGenerateDailyContext 内部已使用 date-1 的数据，所以这里传今天的日期即可。
 */
export async function getOrGenerateYesterdayContext(): Promise<DailyContext> {
  const today = toDateStr(new Date());
  return getOrGenerateDailyContext(today);
}

/**
 * 获取某次活动的每日简报（基于活动前一天的数据）。
 * 用于活动分析：需要知道活动发生时的体能状态。
 * 注意：getOrGenerateDailyContext 内部已使用 date-1 的数据，所以这里直接传活动日期即可。
 */
export async function getOrGenerateActivityContext(
  activityDateLocal: string,
): Promise<DailyContext> {
  const actDate = activityDateLocal.split('T')[0];
  return getOrGenerateDailyContext(actDate);
}

/**
 * 将每日简报注入到 prompt 中。
 * 在 prompt 最前面插入背景信息块。
 */
export function injectContextToPrompt(
  prompt: string,
  context: DailyContext,
): string {
  const contextBlock = [
    '# 背景信息（基于 ' + context.date + ' 的数据）',
    '',
    context.content,
    '',
    '---',
    '',
  ].join('\n');

  return contextBlock + prompt;
}
