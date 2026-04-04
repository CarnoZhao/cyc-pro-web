import { useState, useEffect, useRef } from 'react';
import { Bike, Timer, Zap, Flame, RefreshCw, Sparkles } from 'lucide-react';
import { getActivitiesFromDB, getWorkoutsFromDB, getRecentWellnessFromDB } from '../lib/db';
import { useNavigate } from 'react-router-dom';
import { aiReportStore, generateReportId } from '../lib/aiReportStore';
import { runIncrementalSyncIfNeeded, runIncrementalSync } from '../lib/syncService';
import { getOrGenerateYesterdayContext } from '../lib/contextService';
import { useSyncAction } from '../lib/syncContext';
import type { ActivityDBRecord, PlannedWorkout } from '../types/intervals';
import ActivityDetailModal from '../components/ActivityDetailModal';

function formatDuration(seconds: number): string {
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  if (hours > 0) {
    return minutes > 0 ? `${hours}h${minutes}min` : `${hours}h`;
  }
  return `${minutes}min`;
}

/**
 * 基于活动历史构建每日连续的 CTL/ATL/TSB 序列。
 * 无活动的天按指数衰减计算：CTL *= exp(-1/42)，ATL *= exp(-1/7)。
 */
function buildDailyFitnessData(activities: ActivityDBRecord[], days: number = 60): any[] {
  const CTL_DECAY = Math.exp(-1 / 42);
  const ATL_DECAY = Math.exp(-1 / 7);

  // 建立 date -> {ctl, atl} 映射（同一天多条活动取最后一条，即最高值）
  const activityMap = new Map<string, { ctl: number; atl: number }>();
  for (const act of [...activities].reverse()) {
    if (act.icu_ctl != null && act.icu_atl != null) {
      activityMap.set(act.start_date_local.slice(0, 10), {
        ctl: act.icu_ctl,
        atl: act.icu_atl,
      });
    }
  }

  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const startDate = new Date(today);
  startDate.setDate(startDate.getDate() - days + 1);
  const startDateStr = startDate.toISOString().split('T')[0];

  // 找到 startDate 之前最近一条活动的 CTL/ATL 作为初始值
  let prevCtl = 0;
  let prevAtl = 0;
  const sortedActivities = [...activities]
    .filter(a => a.icu_ctl != null && a.icu_atl != null)
    .sort((a, b) => a.start_date_local.localeCompare(b.start_date_local));

  for (const act of sortedActivities) {
    if (act.start_date_local.slice(0, 10) < startDateStr) {
      prevCtl = act.icu_ctl!;
      prevAtl = act.icu_atl!;
    }
  }

  const result: any[] = [];
  const current = new Date(startDate);

  while (current <= today) {
    const dateStr = current.toISOString().split('T')[0];

    if (activityMap.has(dateStr)) {
      const { ctl, atl } = activityMap.get(dateStr)!;
      prevCtl = ctl;
      prevAtl = atl;
    } else {
      prevCtl *= CTL_DECAY;
      prevAtl *= ATL_DECAY;
    }

    result.push({
      date: current.toLocaleDateString('zh-CN', { month: 'numeric', day: 'numeric' }),
      ctl: Math.round(prevCtl),
      atl: Math.round(prevAtl),
      tsb: Math.round(prevCtl - prevAtl),
    });

    current.setDate(current.getDate() + 1);
  }

  return result;
}

/** AI 按钮组：每日简报 + 当天状态分析 */
function AiStatusAnalysis({ fitnessData }: {
  fitnessData: Array<{ date: string; ctl: number; atl: number; tsb: number }>;
}) {
  const navigate = useNavigate();
  const [isGeneratingContext, setIsGeneratingContext] = useState(false);

  const handleGenerateContext = async () => {
    if (isGeneratingContext) return;
    setIsGeneratingContext(true);
    try {
      await getOrGenerateYesterdayContext(); // 确保 T-1 有数据
      const ctx = await getOrGenerateYesterdayContext();
      navigate(`/ai?tab=context&date=${ctx.date}`);
    } catch (error) {
      console.error('生成每日简报失败:', error);
    } finally {
      setIsGeneratingContext(false);
    }
  };

  const handleAnalyzeToday = async () => {
    const trendPoints = fitnessData
      .filter((_, idx) => idx % 7 === 0 || idx === fitnessData.length - 1)
      .map(d => `${d.date}: CTL=${d.ctl.toFixed(1)} ATL=${d.atl.toFixed(1)} TSB=${d.tsb.toFixed(1)}`);

    const taskPrompt = [
      '## 近 60 天 PMC 趋势（每周采样）',
      ...trendPoints,
      '',
      '请根据以上背景信息和 PMC 长期趋势，分析我近期的训练状态和体能趋势。',
    ].join('\n');

    const today = new Date().toISOString().split('T')[0];

    // 先查找已有报告
    const existing = await aiReportStore.findExistingReport('status_analysis', today);
    if (existing) {
      navigate(`/ai?reportId=${existing.id}`);
      return;
    }

    // 立即提交并跳转，每日简报在 generateReport 中自动获取
    aiReportStore.submitReport({
      id: generateReportId(),
      type: 'status_analysis',
      title: `当天状态分析 (${today})`,
      prompt: taskPrompt,
      bindingKey: today,
      needsContext: true,
    });
    navigate('/ai');
  };

  return (
    <div className="mb-6 flex gap-2">
      <button
        onClick={handleGenerateContext}
        disabled={isGeneratingContext}
        className="flex-1 flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl bg-green-50 dark:bg-green-900/20 text-green-600 dark:text-green-400 font-medium text-sm hover:bg-green-100 dark:hover:bg-green-900/40 transition-colors disabled:opacity-50"
      >
        <RefreshCw size={14} className={isGeneratingContext ? 'animate-spin' : ''} />
        {isGeneratingContext ? '生成中...' : '每日简报'}
      </button>
      <button
        onClick={handleAnalyzeToday}
        className="flex-1 flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl bg-purple-50 dark:bg-purple-900/20 text-purple-600 dark:text-purple-400 font-medium text-sm hover:bg-purple-100 dark:hover:bg-purple-900/40 transition-colors"
      >
        <Sparkles size={14} />
        当天状态分析
      </button>
    </div>
  );
}

export default function Dashboard() {
  const [activities, setActivities] = useState<ActivityDBRecord[]>([]);
  const [isSyncing, setIsSyncing] = useState(false);
  const { registerSyncAction } = useSyncAction();

  const [fitnessData, setFitnessData] = useState<any[]>([]);
  const [latestStats, setLatestStats] = useState({ ctl: 0, atl: 0, tsb: 0 });
  const [upcomingWorkouts, setUpcomingWorkouts] = useState<PlannedWorkout[]>([]);

  // Register sync action for header button
  useEffect(() => {
    registerSyncAction({ isSyncing, onSync: handleSync });
  }, [isSyncing]);

  // 弹窗状态
  const [modalActivity, setModalActivity] = useState<ActivityDBRecord | null>(null);
  const [modalWorkout, setModalWorkout] = useState<PlannedWorkout | null>(null);

  const openActivityModal = (act: ActivityDBRecord, workouts: PlannedWorkout[]) => {
    const paired = workouts.find(w => w.paired_activity_id === act.id) ?? null;
    setModalActivity(act);
    setModalWorkout(paired);
  };

  const openWorkoutModal = (workout: PlannedWorkout, acts: ActivityDBRecord[]) => {
    const paired = workout.paired_activity_id ? acts.find(a => a.id === workout.paired_activity_id) ?? null : null;
    setModalActivity(paired);
    setModalWorkout(workout);
  };

  const closeModal = () => {
    setModalActivity(null);
    setModalWorkout(null);
  };

  // 从数据库加载数据
  const loadData = async () => {
    // 拉取足够多的历史活动用于图表（90 条）
    const data = await getActivitiesFromDB(90);
    setActivities(data);

    // 从 wellness 数据库获取最新的 CTL/ATL/TSB
    let statsLoaded = false;
    try {
      const recentWellness = await getRecentWellnessFromDB(3);
      const latestWithPmc = recentWellness.find(w => w.ctl != null && w.atl != null);
      if (latestWithPmc && latestWithPmc.ctl != null && latestWithPmc.atl != null) {
        const ctl = Math.round(latestWithPmc.ctl);
        const atl = Math.round(latestWithPmc.atl);
        setLatestStats({ ctl, atl, tsb: ctl - atl });
        statsLoaded = true;
      }
    } catch {
      // wellness 查询失败不影响主流程
    }

    // 回退：从最近一条活动获取 CTL/ATL
    if (!statsLoaded && data.length > 0) {
      const latestAct = data.find(a => a.icu_ctl != null);
      if (latestAct && latestAct.icu_ctl != null && latestAct.icu_atl != null) {
        const ctl = Math.round(latestAct.icu_ctl);
        const atl = Math.round(latestAct.icu_atl);
        setLatestStats({ ctl, atl, tsb: ctl - atl });
      }
    }

    // 图表：生成每日连续序列（含无活动天的衰减），展示最近 60 天
    if (data.length > 0) {
      setFitnessData(buildDailyFitnessData(data, 60));
    }

    // 加载过去 30 天到未来 7 天的训练计划（带缓存）
    const pastMonth = new Date();
    pastMonth.setDate(pastMonth.getDate() - 30);
    const pastMonthStr = pastMonth.toISOString().split('T')[0];
    const nextWeek = new Date();
    nextWeek.setDate(nextWeek.getDate() + 7);
    const nextWeekStr = nextWeek.toISOString().split('T')[0];
    const workoutCacheKey = `workout_cache_${pastMonthStr}_${nextWeekStr}`;
    
    let workouts: PlannedWorkout[] = [];
    const cachedWorkouts = localStorage.getItem(workoutCacheKey);
    if (cachedWorkouts) {
      try {
        workouts = JSON.parse(cachedWorkouts);
        // 验证缓存数据是否包含 paired_activity_id 字段（旧缓存可能没有）
        const hasValidCache = workouts.length === 0 || workouts.some(w => 'paired_activity_id' in w);
        if (hasValidCache) {
          console.log('使用缓存的训练计划数据');
        } else {
          console.log('缓存数据缺少 paired_activity_id，重新加载');
          workouts = [];
          localStorage.removeItem(workoutCacheKey);
        }
      } catch {
        localStorage.removeItem(workoutCacheKey);
      }
    }
    
    if (workouts.length === 0) {
      workouts = await getWorkoutsFromDB(pastMonthStr, nextWeekStr);
      localStorage.setItem(workoutCacheKey, JSON.stringify(workouts));
    }
    setUpcomingWorkouts(workouts);
  };

  // 自动增量同步：页面加载时检测是否需要同步
  const autoSyncTriggered = useRef(false);

  useEffect(() => {
    loadData();

    // 自动增量同步 + 生成 T-1 天每日简报（仅触发一次）
    if (!autoSyncTriggered.current) {
      autoSyncTriggered.current = true;

      (async () => {
        try {
          const didSync = await runIncrementalSyncIfNeeded((progress) => {
            console.log(`[自动同步] ${progress.phase}: ${progress.detail ?? ''}`);
          });
          if (didSync) {
            console.log('自动增量同步完成，刷新数据');
            await loadData();
          }
        } catch (error) {
          console.warn('自动增量同步失败:', error);
        }

        // 同步完成后，自动生成 T-1 天每日简报（静默执行，不阻塞 UI）
        try {
          const context = await getOrGenerateYesterdayContext();
          console.log(`[每日简报] T-1 天 (${context.date}) 报告已就绪`);
        } catch (error) {
          console.warn('自动生成每日简报失败:', error);
        }
      })();
    }
  }, []);

  // 手动触发增量同步（点击刷新按钮）
  const handleSync = async () => {
    try {
      setIsSyncing(true);
      await runIncrementalSync((progress) => {
        console.log(`[手动同步] ${progress.phase}: ${progress.detail ?? ''}`);
      });
      // 清除 localStorage 缓存，确保加载最新数据
      const keysToRemove: string[] = [];
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key?.startsWith('workout_cache_') || key?.startsWith('daily_context_') || key?.startsWith('cyc_pro_sync_state_')) {
          keysToRemove.push(key);
        }
      }
      keysToRemove.forEach(k => localStorage.removeItem(k));
      await loadData();
    } catch (error) {
      console.error(error);
      alert('同步失败: ' + error);
    } finally {
      setIsSyncing(false);
    }
  };

  return (
    <>
    <div className="p-4 w-full text-left pb-24">
      {/* 疲劳度/体能状态卡片 */}
      <div className="bg-white dark:bg-[#1f2028] rounded-2xl p-5 shadow-sm border border-gray-100 dark:border-[#2e303a] mb-8">
        {(() => {
          // 计算 7 天前的值用于对比
          const sevenDaysAgo = fitnessData.length >= 7 ? fitnessData[fitnessData.length - 7] : null;
          const ctlChange = sevenDaysAgo ? latestStats.ctl - sevenDaysAgo.ctl : null;
          const atlChange = sevenDaysAgo ? latestStats.atl - sevenDaysAgo.atl : null;
          const tsbChange = sevenDaysAgo ? latestStats.tsb - sevenDaysAgo.tsb : null;

          return (
            <div className="grid grid-cols-3 gap-4">
              {/* CTL */}
              <div className="text-center">
                <p className="text-xs text-gray-500 dark:text-gray-400 mb-1">体能 (CTL)</p>
                <p className="text-3xl font-bold text-blue-600 dark:text-blue-400">{latestStats.ctl}</p>
                {ctlChange !== null && (
                  <p className="text-xs text-gray-400 mt-1">
                    {ctlChange > 0 ? '+' : ''}{ctlChange} / 7天
                  </p>
                )}
              </div>

              {/* ATL */}
              <div className="text-center">
                <p className="text-xs text-gray-500 dark:text-gray-400 mb-1">疲劳 (ATL)</p>
                <p className="text-3xl font-bold text-pink-600 dark:text-pink-400">{latestStats.atl}</p>
                {atlChange !== null && (
                  <p className="text-xs text-gray-400 mt-1">
                    {atlChange > 0 ? '+' : ''}{atlChange} / 7天
                  </p>
                )}
              </div>

              {/* TSB */}
              <div className="text-center">
                <p className="text-xs text-gray-500 dark:text-gray-400 mb-1">状态 (TSB)</p>
                <p className={`text-3xl font-bold ${latestStats.tsb < -10 ? 'text-orange-500' : latestStats.tsb > 5 ? 'text-green-500' : 'text-blue-500'}`}>
                  {latestStats.tsb > 0 ? '+' : ''}{latestStats.tsb}
                </p>
                {tsbChange !== null && (
                  <p className="text-xs text-gray-400 mt-1">
                    {tsbChange > 0 ? '+' : ''}{tsbChange} / 7天
                  </p>
                )}
              </div>
            </div>
          );
        })()}
      </div>

      {/* AI 分析近期状态（固定按钮） */}
      <AiStatusAnalysis fitnessData={fitnessData} />

      <div className="flex justify-between items-center mb-4">
        <h2 className="text-xl font-bold text-gray-900 dark:text-white">近期活动</h2>
      </div>
      
      <div className="space-y-4 mb-8">
        {activities.slice(0, 3).map((act) => {
          // 查找关联的 workout
          const pairedWorkout = upcomingWorkouts.find(w => w.paired_activity_id === act.id);
          return (
            <div key={act.id} onClick={() => openActivityModal(act, upcomingWorkouts)} className="bg-white dark:bg-[#1f2028] rounded-2xl p-4 shadow-sm border border-gray-100 dark:border-[#2e303a] cursor-pointer active:scale-[0.99] transition-transform">
              <div className="flex items-center gap-3 mb-3">
                <div className="w-10 h-10 rounded-full bg-gray-100 dark:bg-gray-800 flex items-center justify-center">
                  <Bike size={20} className="text-gray-700 dark:text-gray-300" />
                </div>
                <div>
                  <p className="font-bold text-gray-900 dark:text-white">{act.name}</p>
                  <p className="text-xs text-gray-500">
                    {(() => {
                      const d = act.start_date_local;
                      const [, m, day] = d.slice(0, 10).split('-');
                      const time = d.length > 10 ? d.slice(11, 16) : '';
                      return time ? `${Number(m)}/${Number(day)} ${time}` : `${Number(m)}/${Number(day)}`;
                    })()}
                  </p>
                </div>
              </div>
              <div className="grid grid-cols-4 gap-x-3 gap-y-2 mt-2">
                <div>
                  <p className="text-xs text-gray-500">距离</p>
                  <p className="font-semibold text-gray-900 dark:text-white">{(act.distance / 1000).toFixed(1)} km</p>
                </div>
                <div>
                  <p className="text-xs text-gray-500">时间</p>
                  <p className="font-semibold text-gray-900 dark:text-white">{formatDuration(act.moving_time)}</p>
                </div>
                <div>
                  <p className="text-xs text-gray-500">平均功率</p>
                  <p className="font-semibold text-gray-900 dark:text-white">{act.icu_average_watts || '-'} W</p>
                </div>
                <div>
                  <p className="text-xs text-gray-500">平均心率</p>
                  <p className="font-semibold text-gray-900 dark:text-white">{act.average_heartrate || '-'} bpm</p>
                </div>
                <div>
                  <p className="text-xs text-gray-500">TSS</p>
                  <p className="font-semibold text-gray-900 dark:text-white">{act.icu_training_load || '-'}</p>
                </div>
                <div>
                  <p className="text-xs text-gray-500">标准化功率</p>
                  <p className="font-semibold text-gray-900 dark:text-white">{act.icu_weighted_avg_watts || '-'} W</p>
                </div>
                <div>
                  <p className="text-xs text-gray-500">爬升</p>
                  <p className="font-semibold text-gray-900 dark:text-white">{act.total_elevation_gain ? `${Math.round(act.total_elevation_gain)} m` : '-'}</p>
                </div>
              </div>
              {pairedWorkout && (
                <div className="mt-3 pt-3 border-t border-gray-100 dark:border-[#2e303a]">
                  <p className="text-xs text-gray-400 mb-1">关联训练计划</p>
                  <div className="flex items-center gap-2 text-sm">
                    <Flame size={14} className="text-purple-500" />
                    <span className="text-gray-700 dark:text-gray-300">{pairedWorkout.name}</span>
                  </div>
                </div>
              )}
            </div>
          );
        })}
        {activities.length === 0 && (
          <div className="text-center text-gray-500 text-sm py-4">暂无活动</div>
        )}
      </div>

      <div className="flex justify-between items-center mb-4">
        <h2 className="text-xl font-bold text-gray-900 dark:text-white">即将训练</h2>
      </div>

      <div className="space-y-3">
        {(() => {
          // 只筛选未来7天内的 workout（包括今天）
          const today = new Date();
          today.setHours(0, 0, 0, 0);
          const nextWeek = new Date(today);
          nextWeek.setDate(nextWeek.getDate() + 7);
          
          const futureWorkouts = upcomingWorkouts.filter(w => {
            const workoutDate = new Date(w.start_date_local + 'T00:00:00');
            const isInRange = workoutDate >= today && workoutDate <= nextWeek;
            // 过滤掉已有关联活动的 workout（说明该训练已完成）
            const isCompleted = !!w.paired_activity_id;
            return isInRange && !isCompleted;
          });
          
          if (futureWorkouts.length === 0) {
            return (
              <div className="text-center text-gray-500 text-sm py-6 bg-white dark:bg-[#1f2028] rounded-2xl border border-gray-100 dark:border-[#2e303a]">
                未来 7 天暂无训练计划
              </div>
            );
          }
          
          return futureWorkouts.map(workout => {
            const workoutDate = new Date(workout.start_date_local + 'T00:00:00');
            const todayDate = new Date();
            todayDate.setHours(0, 0, 0, 0);
            const diffDays = Math.round((workoutDate.getTime() - todayDate.getTime()) / (1000 * 60 * 60 * 24));
            const dayLabel = diffDays === 0 ? '今天' : diffDays === 1 ? '明天' : `${diffDays} 天后`;
            
            // 查找关联的 activity
            const pairedActivity = workout.paired_activity_id ? activities.find(a => a.id === workout.paired_activity_id) : null;

            return (
              <div key={workout.id} onClick={() => openWorkoutModal(workout, activities)} className="bg-gradient-to-r from-purple-50 to-white dark:from-[#2a1a3a] dark:to-[#1f2028] rounded-2xl p-4 shadow-sm border border-purple-100 dark:border-purple-900/30 cursor-pointer active:scale-[0.99] transition-transform">
                <div className="flex items-start justify-between mb-2">
                  <div>
                    <span className="text-xs font-bold text-purple-600 dark:text-purple-400 bg-purple-100 dark:bg-purple-900/50 px-2 py-1 rounded-md mb-2 inline-block">{dayLabel}</span>
                    <p className="font-bold text-gray-900 dark:text-white">{workout.name}</p>
                  </div>
                  <Flame className="text-orange-500 flex-shrink-0" size={20} />
                </div>
                <div className="flex gap-4 text-sm text-gray-500 dark:text-gray-400">
                  {workout.moving_time != null && (
                    <div className="flex items-center gap-1"><Timer size={14} className="text-gray-400"/> {formatDuration(workout.moving_time)}</div>
                  )}
                  {workout.icu_training_load != null && (
                    <div className="flex items-center gap-1"><Zap size={14} className="text-yellow-500"/> {workout.icu_training_load} TSS</div>
                  )}
                </div>
                {pairedActivity && (
                  <div className="mt-3 pt-3 border-t border-purple-200 dark:border-purple-800/50">
                    <p className="text-xs text-gray-400 mb-1">关联活动</p>
                    <div className="flex items-center gap-2 text-sm">
                      <Bike size={14} className="text-gray-500" />
                      <span className="text-gray-700 dark:text-gray-300">{pairedActivity.name}</span>
                    </div>
                  </div>
                )}
              </div>
            );
          });
        })()}
      </div>
    </div>

    {/* 详情弹窗 */}
    {(modalActivity || modalWorkout) && (
      <ActivityDetailModal
        activity={modalActivity}
        workout={modalWorkout}
        onClose={closeModal}
      />
    )}
    </>
  );
}