import { createSession, sendMessage, SYSTEM_PROMPTS } from './llm';
import { loadLlmConfig, type RenderMode } from './llmConfig';
import { saveAiReport, updateAiReportReply, invalidateAiReportsCache, getAiReports, getActivitiesFromDB, getActivityDetailFromDB, getWorkoutsFromDB, getWellnessFromDB, type AiReport } from './db';
import type { ActivityDBRecord } from '../types/intervals';
import { buildFourWeekTrainingTable } from './trainingTableBuilder';
import { getAllWeekPhases } from './weekPhaseService';
import { getDbProvider } from './dbProvider';
import { getOrGenerateYesterdayContext, getOrGenerateActivityContext, injectContextToPrompt } from './contextService';

export type ReportType = AiReport['type'];

export type GenerationPhase = 'idle' | 'context' | 'generating';

export interface PendingReport {
  id: string;
  type: ReportType;
  title: string;
  prompt: string;
  /** 绑定键：activity_report 用活动 ID，status_analysis/plan_advice 用日期 */
  bindingKey?: string;
  /** 是否需要先生成每日简报再注入 prompt */
  needsContext?: boolean;
  /** 每日简报基准日期（activity_report 用活动日期，其他默认用当天） */
  contextDate?: string;
}

type Listener = () => void;

/**
 * 轻量级全局状态管理，用于跨页面通信 AI 报告任务
 */
class AiReportStore {
  private pendingReport: PendingReport | null = null;
  private activeReportId: string | null = null;
  private dataVersion = 0;
  private generationPhase: GenerationPhase = 'idle';
  private listeners: Set<Listener> = new Set();

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private notify(): void {
    this.listeners.forEach(fn => fn());
  }

  /** 数据版本号，仅在报告数据变化时递增（生成完成/提交新报告） */
  getDataVersion(): number {
    return this.dataVersion;
  }

  /** 手动递增版本号并通知订阅者（用于 store 外的报告变更） */
  bumpVersion(): void {
    this.dataVersion++;
    this.notify();
  }

  /** 查找已有的报告（按类型+绑定键），返回第一个非 error 状态的报告 */
  async findExistingReport(type: ReportType, bindingKey?: string): Promise<AiReport | null> {
    if (!bindingKey) return null;
    try {
      const reports = await getAiReports(100);
      const existing = reports.find(r => {
        if (r.type !== type) return false;
        if (r.status === 'error') return false;
        // 通过 title 中的绑定键匹配
        return r.title.includes(bindingKey);
      });
      return existing ?? null;
    } catch {
      return null;
    }
  }

  /** 从其他页面提交一个待生成的报告任务 */
  submitReport(report: PendingReport): void {
    this.pendingReport = report;
    this.activeReportId = report.id;
    this.dataVersion++;
    this.notify();
  }

  /** AI 页面消费待处理的报告（取出后清空） */
  consumePending(): PendingReport | null {
    const report = this.pendingReport;
    this.pendingReport = null;
    return report;
  }

  /** 获取当前正在生成的报告 ID */
  getActiveReportId(): string | null {
    return this.activeReportId;
  }

  /** 获取当前生成阶段 */
  getGenerationPhase(): GenerationPhase {
    return this.generationPhase;
  }

  /** 获取当前渲染模式 */
  getRenderMode(): RenderMode {
    return loadLlmConfig().renderMode || 'markdown';
  }

  /** 执行报告生成：调用 LLM 并保存到数据库 */
  async generateReport(report: PendingReport): Promise<AiReport> {
    const renderMode = this.getRenderMode();
    const systemPrompt = composeTaskPrompt(report.type, renderMode);

    // 立即保存为 generating 状态，确保总览页能看到
    const dbReport: Omit<AiReport, 'created_at'> = {
      id: report.id,
      type: report.type,
      title: report.title,
      prompt: report.prompt,
      system_prompt: systemPrompt,
      reply: null,
      status: 'generating',
      error_message: null,
    };
    await saveAiReport(dbReport);
    invalidateAiReportsCache();
    this.dataVersion++;
    this.notify();

    let finalPrompt = report.prompt;

    // 如果需要每日简报，先获取并注入
    if (report.needsContext) {
      this.generationPhase = 'context';
      this.notify();

      try {
        const context = report.type === 'activity_report' && report.contextDate
          ? await getOrGenerateActivityContext(report.contextDate)
          : await getOrGenerateYesterdayContext();
        finalPrompt = injectContextToPrompt(report.prompt, context);
        // 每日简报生成完成，通知 UI 刷新每日简报列表
        this.dataVersion++;
        this.notify();
      } catch (error) {
        console.warn('获取每日简报失败，继续生成报告:', error);
      }
    }

    this.generationPhase = 'generating';
    this.notify();

    try {
      const session = createSession(systemPrompt);
      const reply = await sendMessage(session, finalPrompt);

      await updateAiReportReply(report.id, reply, 'done');
      invalidateAiReportsCache();
      this.generationPhase = 'idle';
      this.dataVersion++;
      this.notify();

      return {
        ...dbReport,
        reply,
        status: 'done',
        created_at: new Date().toISOString(),
      };
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : '未知错误';
      await updateAiReportReply(report.id, null, 'error', errorMessage);
      invalidateAiReportsCache();
      this.generationPhase = 'idle';
      this.dataVersion++;
      this.notify();

      return {
        ...dbReport,
        reply: null,
        status: 'error',
        error_message: errorMessage,
        created_at: new Date().toISOString(),
      };
    }
  }
}

/** 全局单例 */
export const aiReportStore = new AiReportStore();

/** 生成唯一报告 ID */
export function generateReportId(): string {
  return `report_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

/** 组合 prompt：按渲染模式拼接对应部分
 *
 * Markdown 模式: analysis.md + markdown.md
 * Structured 模式: structured_system.md + analysis.md + structured.md
 *
 * 未来新增分析规则只需修改 analysis.md，两种格式自动获得。
 */
export function composeTaskPrompt(type: ReportType, renderMode: RenderMode): string {
  const parts: Record<ReportType, { analysis: keyof typeof SYSTEM_PROMPTS; format: keyof typeof SYSTEM_PROMPTS }> = {
    activity_report: { analysis: 'activityReportAnalysis', format: renderMode === 'structured' ? 'activityReportStructured' : 'activityReportMarkdown' },
    status_analysis: { analysis: 'statusAnalysisAnalysis', format: renderMode === 'structured' ? 'statusAnalysisStructured' : 'statusAnalysisMarkdown' },
    activity_compare: { analysis: 'activityCompareAnalysis', format: renderMode === 'structured' ? 'activityCompareStructured' : 'activityCompareMarkdown' },
    plan_advice: { analysis: 'planAdviceAnalysis', format: renderMode === 'structured' ? 'planAdviceStructured' : 'planAdviceMarkdown' },
  };
  const { analysis, format } = parts[type];
  if (renderMode === 'structured') {
    return SYSTEM_PROMPTS.structuredSystem + '\n\n---\n\n' + SYSTEM_PROMPTS[analysis] + '\n\n---\n\n' + SYSTEM_PROMPTS[format];
  }
  return SYSTEM_PROMPTS[analysis] + '\n\n---\n\n' + SYSTEM_PROMPTS[format];
}

// ============================================================
// 重新生成：从数据库数据重建 prompt
// ============================================================

/** 构建 status_analysis 的 prompt（绑定键 = 日期） */
async function rebuildStatusAnalysisPrompt(_bindingKey: string): Promise<{ prompt: string }> {
  const context = await getOrGenerateYesterdayContext();
  const activities = await getActivitiesFromDB(90);

  // 构建每日 CTL/ATL/TSB 序列
  const CTL_DECAY = Math.exp(-1 / 42);
  const ATL_DECAY = Math.exp(-1 / 7);
  const activityMap = new Map<string, { ctl: number; atl: number }>();
  for (const act of [...activities].reverse()) {
    if (act.icu_ctl != null && act.icu_atl != null) {
      activityMap.set(act.start_date_local.slice(0, 10), { ctl: act.icu_ctl, atl: act.icu_atl });
    }
  }

  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const startDate = new Date(today);
  startDate.setDate(startDate.getDate() - 60 + 1);
  const startDateStr = startDate.toISOString().split('T')[0];

  let prevCtl = 0, prevAtl = 0;
  const sorted = [...activities].filter(a => a.icu_ctl != null && a.icu_atl != null).sort((a, b) => a.start_date_local.localeCompare(b.start_date_local));
  for (const act of sorted) {
    if (act.start_date_local.slice(0, 10) < startDateStr) {
      prevCtl = act.icu_ctl!;
      prevAtl = act.icu_atl!;
    }
  }

  const trendPoints: string[] = [];
  const current = new Date(startDate);
  let dayIdx = 0;
  while (current <= today) {
    const dateStr = current.toISOString().split('T')[0];
    if (activityMap.has(dateStr)) {
      const v = activityMap.get(dateStr)!;
      prevCtl = v.ctl;
      prevAtl = v.atl;
    } else {
      prevCtl *= CTL_DECAY;
      prevAtl *= ATL_DECAY;
    }
    if (dayIdx % 7 === 0 || current.getTime() === today.getTime()) {
      trendPoints.push(`${current.toLocaleDateString('zh-CN', { month: 'numeric', day: 'numeric' })}: CTL=${Math.round(prevCtl)} ATL=${Math.round(prevAtl)} TSB=${Math.round(prevCtl - prevAtl)}`);
    }
    current.setDate(current.getDate() + 1);
    dayIdx++;
  }

  const taskPrompt = [
    '## 近 60 天 PMC 趋势（每周采样）',
    ...trendPoints,
    '',
    '请根据以上背景信息和 PMC 长期趋势，分析我近期的训练状态和体能趋势。',
  ].join('\n');

  return {
    prompt: injectContextToPrompt(taskPrompt, context),
  };
}

/** 构建 activity_report 的 prompt（绑定键 = 活动日期+名称） */
async function rebuildActivityReportPrompt(bindingKey: string): Promise<{ prompt: string }> {
  const activities = await getActivitiesFromDB(100);
  // bindingKey 可能是 activity ID（数字）或日期（YYYY-MM-DD）
  // 先尝试按 ID 匹配，再按日期匹配
  let act = activities.find(a => String(a.id) === String(bindingKey));
  if (!act && /^\d{4}-\d{2}-\d{2}$/.test(bindingKey)) {
    // 按日期匹配，取该日期的第一条活动
    act = activities.find(a => a.start_date_local?.startsWith(bindingKey));
  }
  if (!act) throw new Error(`活动 ${bindingKey} 未找到`);

  // 列表查询不含 icu_intervals，需单独拉取完整详情
  const fullDetail = await getActivityDetailFromDB(act.id);
  const actWithIntervals = fullDetail ? { ...act, ...fullDetail } : act;

  const context = await getOrGenerateActivityContext(actWithIntervals.start_date_local);

  // 获取活动当天的 wellness 数据（用于体重）
  const actDate = act.start_date_local.split('T')[0];
  const wellnessRecords = await getWellnessFromDB(actDate, actDate);
  const actDayWellness = wellnessRecords.find(w => w.id === actDate);

  // 构建 overallMetrics
  const lines: string[] = [];
  lines.push(`活动名称: ${act.name}`);
  lines.push(`日期: ${act.start_date_local}`);
  const hours = Math.floor(act.moving_time / 3600);
  const mins = Math.floor((act.moving_time % 3600) / 60);
  lines.push(`时长: ${hours}h${mins}min`);
  lines.push(`距离: ${(act.distance / 1000).toFixed(1)}km`);
  if (act.icu_average_watts != null) lines.push(`平均功率(AP): ${act.icu_average_watts}W`);
  if (act.icu_weighted_avg_watts != null) lines.push(`标准化功率(NP): ${act.icu_weighted_avg_watts}W`);
  if (act.icu_ftp != null) lines.push(`FTP: ${act.icu_ftp}W`);
  if (act.icu_training_load != null) lines.push(`TSS: ${act.icu_training_load}`);
  if (act.icu_intensity != null) {
    const ifVal = act.icu_intensity > 10 ? act.icu_intensity / 100 : act.icu_intensity;
    lines.push(`IF(强度系数): ${ifVal.toFixed(2)}`);
  }
  if (act.icu_variability_index != null) lines.push(`VI(变异指数): ${act.icu_variability_index.toFixed(2)}`);
  if (act.average_heartrate != null) lines.push(`平均心率: ${act.average_heartrate}bpm`);
  if (act.max_heartrate != null) lines.push(`最大心率: ${act.max_heartrate}bpm`);
  if (act.icu_efficiency_factor != null) lines.push(`EF(效率因子): ${act.icu_efficiency_factor.toFixed(2)}`);
  if (act.decoupling != null) lines.push(`Decoupling(脱钩率): ${act.decoupling}%`);
  if (act.average_cadence != null) lines.push(`平均踏频: ${act.average_cadence}rpm`);
  if (act.total_elevation_gain != null) lines.push(`爬升: ${Math.round(act.total_elevation_gain)}m`);
  if (act.icu_ctl != null) lines.push(`当日CTL: ${act.icu_ctl.toFixed(1)}`);
  if (act.icu_atl != null) lines.push(`当日ATL: ${act.icu_atl.toFixed(1)}`);
  if (actDayWellness?.weight != null) lines.push(`当日体重: ${actDayWellness.weight.toFixed(1)}kg`);
  lines.push(`场地: ${act.trainer ? '室内' : '户外'}`);
  if (act.icu_max_wbal_depletion != null) {
    const wbalVal = act.icu_max_wbal_depletion > 1000 ? act.icu_max_wbal_depletion / 1000 : act.icu_max_wbal_depletion;
    lines.push(`W'bal最大消耗: ${Math.round(wbalVal)}kJ`);
  }
  if (act.icu_joules_above_ftp != null) lines.push(`FTP以上做功: ${(act.icu_joules_above_ftp / 1000).toFixed(1)}kJ`);

  // 功率区间
  let zoneSection = '';
  if (actWithIntervals.icu_zone_times) {
    try {
      const zones = typeof actWithIntervals.icu_zone_times === 'string' ? JSON.parse(actWithIntervals.icu_zone_times) : actWithIntervals.icu_zone_times;
      if (Array.isArray(zones) && zones.length > 0) {
        const parts = zones
          .map((z: any) => {
            const secs = z?.secs ?? z?.time ?? z?.seconds ?? (typeof z === 'number' ? z : NaN);
            const label = z?.id || `Z${zones.indexOf(z) + 1}`;
            return isNaN(secs) || secs <= 0 ? null : `${label}: ${Math.round(secs / 60)}min`;
          })
          .filter(Boolean);
        if (parts.length > 0) zoneSection = `\n功率区间分布: ${parts.join(', ')}`;
      }
    } catch { /* skip */ }
  }

  // 心率区间
  let hrZoneSection = '';
  if (actWithIntervals.icu_hr_zone_times) {
    try {
      const hrZones = typeof actWithIntervals.icu_hr_zone_times === 'string' ? JSON.parse(actWithIntervals.icu_hr_zone_times) : actWithIntervals.icu_hr_zone_times;
      if (Array.isArray(hrZones) && hrZones.length > 0) {
        const parts = hrZones
          .map((z: any, i: number) => {
            const secs = typeof z === 'number' ? z : (z?.secs ?? z?.time ?? z?.seconds ?? NaN);
            return isNaN(secs) || secs <= 0 ? null : `Z${i + 1}: ${Math.round(secs / 60)}min`;
          })
          .filter(Boolean);
        if (parts.length > 0) hrZoneSection = `\n心率区间分布: ${parts.join(', ')}`;
      }
    } catch { /* skip */ }
  }

  // 间歇区间
  let intervalSection = '';
  const intervals = (actWithIntervals as any).icu_intervals;
  if (intervals && Array.isArray(intervals) && intervals.length > 0) {
    const intervalLines = intervals.map((iv: any, i: number) => {
      const ivMin = Math.floor((iv.moving_time || 0) / 60);
      const ivSec = Math.round((iv.moving_time || 0) % 60);
      const parts = [`区间${i + 1} (${iv.label || ''}) [${iv.type || ''}]`];
      parts.push(`时长:${ivMin}min${ivSec}s`);
      if (iv.average_watts != null) parts.push(`AP:${Math.round(iv.average_watts)}W`);
      if (iv.weighted_average_watts != null) parts.push(`NP:${Math.round(iv.weighted_average_watts)}W`);
      if (iv.max_watts != null) parts.push(`峰值:${Math.round(iv.max_watts)}W`);
      if (iv.average_heartrate != null) parts.push(`HR:${Math.round(iv.average_heartrate)}bpm`);
      if (iv.max_heartrate != null) parts.push(`HRmax:${Math.round(iv.max_heartrate)}bpm`);
      if (iv.average_cadence != null) parts.push(`踏频:${Math.round(iv.average_cadence)}rpm`);
      if (iv.training_load != null) parts.push(`TSS:${iv.training_load.toFixed(1)}`);
      if (iv.wbal_start != null && iv.wbal_end != null) parts.push(`W'bal:${iv.wbal_start}->${iv.wbal_end}kJ`);
      return parts.join(' | ');
    });
    intervalSection = `\n\n## 间歇区间数据\n${intervalLines.join('\n')}`;
  }

  const taskPrompt = [
    '## 活动整体指标',
    lines.join('\n') + zoneSection + hrZoneSection,
    intervalSection,
    '',
    '请根据以上背景信息和活动数据生成骑行分析报告。',
  ].join('\n');

  return {
    prompt: injectContextToPrompt(taskPrompt, context),
  };
}

/** 构建 activity_compare 的 prompt（绑定键 = 活动 ID 列表，逗号分隔） */
async function rebuildActivityComparePrompt(bindingKey: string): Promise<{ prompt: string }> {
  const activityIds = bindingKey.split(',').map(id => id.trim()).filter(Boolean);
  if (activityIds.length === 0) throw new Error('未指定要对比的活动');

  const activities = await getActivitiesFromDB(200);
  const selectedActivities: ActivityDBRecord[] = [];
  for (const id of activityIds) {
    const act = activities.find(a => String(a.id) === String(id));
    if (act) selectedActivities.push(act);
  }
  if (selectedActivities.length === 0) throw new Error('选中的活动均未找到');

  // 获取完整详情（含间歇数据）
  const fullDetails = await Promise.all(selectedActivities.map(a => getActivityDetailFromDB(a.id)));
  const actsWithIntervals = selectedActivities.map((a, i) => {
    const detail = fullDetails[i];
    return detail ? { ...a, ...detail } : a;
  });

  // 构建对比数据
  const lines: string[] = [];
  for (const act of actsWithIntervals) {
    lines.push(`--- 活动: ${act.name} ---`);
    lines.push(`日期: ${act.start_date_local}`);
    const hours = Math.floor(act.moving_time / 3600);
    const mins = Math.floor((act.moving_time % 3600) / 60);
    lines.push(`时长: ${hours}h${mins}min | 距离: ${(act.distance / 1000).toFixed(1)}km`);
    if (act.icu_average_watts != null) lines.push(`AP: ${act.icu_average_watts}W`);
    if (act.icu_weighted_avg_watts != null) lines.push(`NP: ${act.icu_weighted_avg_watts}W`);
    if (act.icu_ftp != null) lines.push(`FTP: ${act.icu_ftp}W`);
    if (act.icu_training_load != null) lines.push(`TSS: ${act.icu_training_load}`);
    if (act.icu_intensity != null) {
      const ifVal = act.icu_intensity > 10 ? act.icu_intensity / 100 : act.icu_intensity;
      lines.push(`IF: ${ifVal.toFixed(2)}`);
    }
    if (act.icu_variability_index != null) lines.push(`VI: ${act.icu_variability_index.toFixed(2)}`);
    if (act.average_heartrate != null) lines.push(`平均心率: ${act.average_heartrate}bpm`);
    if (act.icu_efficiency_factor != null) lines.push(`EF: ${act.icu_efficiency_factor.toFixed(2)}`);
    if (act.decoupling != null) lines.push(`脱钩率: ${act.decoupling}%`);
    if (act.average_cadence != null) lines.push(`踏频: ${act.average_cadence}rpm`);
    if (act.total_elevation_gain != null) lines.push(`爬升: ${Math.round(act.total_elevation_gain)}m`);
    lines.push('');
  }

  const context = await getOrGenerateYesterdayContext();

  const taskPrompt = [
    '## 活动对比数据',
    lines.join('\n'),
    '',
    '请根据以上数据对比分析这些活动的差异，包括功率表现、心率响应、训练效果等方面。',
  ].join('\n');

  return {
    prompt: injectContextToPrompt(taskPrompt, context),
  };
}

/** 从 API 获取 weekPhases 并转为 Map */
async function fetchWeekPhases(): Promise<Map<string, string>> {
  const records = await getAllWeekPhases();
  const map = new Map<string, string>();
  for (const r of records) {
    map.set(r.monday, r.phase);
  }
  return map;
}

/** 构建 plan_advice 的 prompt（绑定键 = 日期） */
async function rebuildPlanAdvicePrompt(_bindingKey: string): Promise<{ prompt: string }> {
  const context = await getOrGenerateYesterdayContext();

  const pastDate = new Date();
  pastDate.setDate(pastDate.getDate() - 30);
  const futureDate = new Date();
  futureDate.setDate(futureDate.getDate() + 30);
  const pastStr = pastDate.toISOString().split('T')[0];
  const futureStr = futureDate.toISOString().split('T')[0];

  const [workouts, activities, weekPhases] = await Promise.all([
    getWorkoutsFromDB(pastStr, futureStr),
    getActivitiesFromDB(200),
    fetchWeekPhases(),
  ]);

  const trainingTable = buildFourWeekTrainingTable(workouts, activities, weekPhases);

  // 计算历史训练规律（近 4 周）
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const weekStats: string[] = [];
  for (let i = 4; i >= 1; i--) {
    const weekStart = new Date(today);
    weekStart.setDate(weekStart.getDate() - i * 7 - (weekStart.getDay() === 0 ? 6 : weekStart.getDay() - 1));
    const weekEnd = new Date(weekStart);
    weekEnd.setDate(weekEnd.getDate() + 6);
    const weekStartStr = weekStart.toISOString().split('T')[0];
    const weekEndStr = weekEnd.toISOString().split('T')[0];

    const weekActs = activities.filter(a => {
      const d = a.start_date_local.split('T')[0];
      return d >= weekStartStr && d <= weekEndStr;
    });

    const totalTss = weekActs.reduce((sum, a) => sum + (a.icu_training_load || 0), 0);
    const intensityCount = weekActs.filter(a => a.icu_intensity && a.icu_intensity >= 0.85).length;
    const longRideCount = weekActs.filter(a => a.moving_time && a.moving_time >= 7200).length;
    const trainDays = new Set(weekActs.map(a => a.start_date_local.split('T')[0])).size;

    weekStats.push(
      `${i}周前：${trainDays}天训练 | 总TSS ${Math.round(totalTss)} | 强度课 ${intensityCount}次 | 长骑 ${longRideCount}次`
    );
  }

  const historySection = `## 历史训练规律（近4周回顾）\n${weekStats.join('\n')}\n`;

  const taskPrompt = [
    trainingTable,
    '',
    historySection,
    '',
    '请根据以上背景信息、四周训练表和历史训练规律，完成以下分析：',
    '1. 评估过去已完成/未完成的训练执行情况，分析训练负荷趋势和恢复情况。',
    '2. 评估当前已安排但尚未完成的训练是否合适，是否需要根据近期状态进行调整。',
    '3. 如果四周训练表中最后一周的训练安排不完整（如只安排了部分天数），请补充该周剩余天数的训练建议。',
    '4. 为"前瞻周"给出完整的一周训练安排建议（周一到周日），包括训练类型、时长、强度目标，并说明安排理由。',
  ].join('\n');

  return {
    prompt: injectContextToPrompt(taskPrompt, context),
  };
}

/** 从已有报告重新生成 prompt（根据报告类型和绑定键从数据库重建） */
export async function rebuildPrompt(report: AiReport): Promise<{ prompt: string }> {
  // 从 title 中提取绑定键
  const match = report.title.match(/\(([^)]+)\)$/);
  const bindingKey = match ? match[1] : '';

  switch (report.type) {
    case 'status_analysis':
      return { prompt: (await rebuildStatusAnalysisPrompt(bindingKey)).prompt };
    case 'activity_report':
      return { prompt: (await rebuildActivityReportPrompt(bindingKey)).prompt };
    case 'activity_compare':
      return { prompt: (await rebuildActivityComparePrompt(bindingKey)).prompt };
    case 'plan_advice':
      return { prompt: (await rebuildPlanAdvicePrompt(bindingKey)).prompt };
    default:
      throw new Error(`不支持的报告类型: ${report.type}`);
  }
}

/** 报告类型的中文标签 */
export const REPORT_TYPE_LABELS: Record<ReportType, string> = {
  status_analysis: '状态分析',
  activity_report: '活动分析',
  activity_compare: '活动对比',
  plan_advice: '计划评价',
};

/** 报告类型的 emoji */
export const REPORT_TYPE_EMOJIS: Record<ReportType, string> = {
  status_analysis: '📊',
  activity_report: '🎯',
  activity_compare: '🔄',
  plan_advice: '🚴',
};

// ============================================================
// 报告去重：按 (type, bindingKey) 分组，保留最新（created_at 最大）
// ============================================================

/** 从报告标题提取绑定键 */
function extractBindingKey(report: AiReport): string {
  const match = report.title.match(/\(([^)]+)\)$/);
  return match ? match[1] : '';
}

/** 去重报告列表：对每种 (type, bindingKey) 只保留最新的一条，其余删除 */
export async function deduplicateReports(): Promise<{ kept: number; removed: number }> {
  const reports = await getAiReports(1000);
  const groups = new Map<string, AiReport[]>();

  for (const r of reports) {
    const key = `${r.type}:${extractBindingKey(r)}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(r);
  }

  let removed = 0;
  for (const [, group] of groups) {
    if (group.length <= 1) continue;
    // 按 created_at 降序，保留第一条
    group.sort((a, b) => b.created_at.localeCompare(a.created_at));
    const toRemove = group.slice(1);
    for (const r of toRemove) {
      try {
        await getDbProvider().deleteAiReport(r.id);
        removed++;
      } catch { /* skip */ }
    }
  }

  invalidateAiReportsCache();
  return { kept: groups.size, removed };
}
