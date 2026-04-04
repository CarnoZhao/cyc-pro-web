import { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { Sparkles } from 'lucide-react';
import { getActivitiesFromDB, getWorkoutsFromDB, getActivityDetailFromDB } from '../lib/db';
import { aiReportStore, generateReportId } from '../lib/aiReportStore';
import type { ActivityDBRecord, PlannedWorkout } from '../types/intervals';
import ActivityDetailModal from '../components/ActivityDetailModal';

const PAGE_SIZE = 50;

// 列宽定义（像素）
const COLUMN_WIDTHS = {
  checkbox: 40,
  date: 56,
  name: 180,
  workout: 120,
  distance: 72,
  time: 72,
  power: 64,
  np: 64,
  hr: 64,
  tss: 56,
  climb: 64,
};

function formatDuration(seconds: number): string {
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  if (hours > 0) {
    return minutes > 0 ? `${hours}h${minutes}min` : `${hours}h`;
  }
  return `${minutes}min`;
}

export default function ActivityList() {
  const [activities, setActivities] = useState<ActivityDBRecord[]>([]);
  const [workouts, setWorkouts] = useState<PlannedWorkout[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [hasMore, setHasMore] = useState(true);
  const hasLoaded = useRef(false);
  const sentinelRef = useRef<HTMLDivElement>(null);

  const navigate = useNavigate();

  // 滚动同步 ref
  const headerScrollRef = useRef<HTMLDivElement>(null);
  const bodyScrollRef = useRef<HTMLDivElement>(null);

  // 多选状态
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [compareLoading, setCompareLoading] = useState(false);

  const toggleSelect = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  // 横向滚动同步
  const handleHeaderScroll = (e: React.UIEvent<HTMLDivElement>) => {
    if (bodyScrollRef.current) {
      bodyScrollRef.current.scrollLeft = e.currentTarget.scrollLeft;
    }
  };

  const handleBodyScroll = (e: React.UIEvent<HTMLDivElement>) => {
    if (headerScrollRef.current) {
      headerScrollRef.current.scrollLeft = e.currentTarget.scrollLeft;
    }
  };

  const handleCompare = async () => {
    const selected = activities.filter(a => selectedIds.has(a.id));
    if (selected.length < 2) return;

    setCompareLoading(true);
    try {
      // 并行加载所有选中活动的完整数据（含间歇区间）
      const detailedActivities = await Promise.all(
        selected.map(async (act) => {
          if (act.icu_intervals && act.icu_intervals.length > 0) return act;
          const detail = await getActivityDetailFromDB(act.id);
          return detail ?? act;
        })
      );

      const summaries = detailedActivities.map((act, idx) => {
        const metrics = [
          `### 活动${idx + 1}: ${act.name} (${act.start_date_local?.split('T')[0] ?? ''})`,
          act.distance ? `距离: ${(act.distance / 1000).toFixed(1)}km` : null,
          act.moving_time ? `时长: ${Math.floor(act.moving_time / 3600)}h${Math.floor((act.moving_time % 3600) / 60)}min` : null,
          act.icu_average_watts ? `平均功率(AP): ${act.icu_average_watts}W` : null,
          act.icu_weighted_avg_watts ? `标准化功率(NP): ${act.icu_weighted_avg_watts}W` : null,
          act.icu_ftp ? `FTP: ${act.icu_ftp}W` : null,
          act.icu_training_load ? `TSS: ${act.icu_training_load}` : null,
          act.icu_intensity ? `IF: ${act.icu_intensity.toFixed(2)}` : null,
          act.icu_variability_index ? `VI: ${act.icu_variability_index.toFixed(2)}` : null,
          act.average_heartrate ? `平均心率: ${Math.round(act.average_heartrate)}bpm` : null,
          act.max_heartrate ? `最大心率: ${Math.round(act.max_heartrate)}bpm` : null,
          act.icu_efficiency_factor ? `EF: ${act.icu_efficiency_factor.toFixed(2)}` : null,
          act.decoupling != null ? `Decoupling: ${act.decoupling.toFixed(1)}%` : null,
          act.average_cadence ? `踏频: ${Math.round(act.average_cadence)}rpm` : null,
          act.total_elevation_gain ? `爬升: ${Math.round(act.total_elevation_gain)}m` : null,
          act.trainer != null ? `场地: ${act.trainer ? '室内' : '户外'}` : null,
          act.icu_max_wbal_depletion != null ? `W'bal最大消耗: ${Math.round(act.icu_max_wbal_depletion)}kJ` : null,
          act.icu_joules_above_ftp != null ? `FTP以上做功: ${Math.round(act.icu_joules_above_ftp / 1000)}kJ` : null,
        ].filter(Boolean).join('\n');

        // 功率区间分布
        let zoneSection = '';
        const zoneTimes = act.icu_zone_times;
        if (Array.isArray(zoneTimes) && zoneTimes.length > 0) {
          const zoneLines = zoneTimes
            .filter((zt: any) => zt.id && zt.secs > 0)
            .map((zt: any) => `${zt.id}: ${Math.round(zt.secs / 60)}min`)
            .join(', ');
          if (zoneLines) zoneSection = `\n功率区间分布: ${zoneLines}`;
        }

        // 拼接间歇区间数据
        let intervalSection = '';
        const intervals = act.icu_intervals;
        if (intervals && intervals.length > 0) {
          const intervalLines = intervals.map((intv, intIdx) => {
            const parts = [
              `区间${intIdx + 1}${intv.label ? ` (${intv.label})` : ''}${intv.type ? ` [${intv.type}]` : ''}`,
              intv.moving_time != null ? `时长:${Math.floor(intv.moving_time / 60)}min${intv.moving_time % 60}s` : null,
              intv.average_watts != null ? `AP:${Math.round(intv.average_watts)}W` : null,
              intv.weighted_average_watts != null ? `NP:${Math.round(intv.weighted_average_watts)}W` : null,
              intv.max_watts != null ? `峰值:${Math.round(intv.max_watts)}W` : null,
              intv.average_heartrate != null ? `HR:${Math.round(intv.average_heartrate)}bpm` : null,
              intv.max_heartrate != null ? `HRmax:${Math.round(intv.max_heartrate)}bpm` : null,
              intv.average_cadence != null ? `踏频:${Math.round(intv.average_cadence)}rpm` : null,
              intv.zone != null ? `Z${intv.zone}` : null,
              intv.training_load != null ? `TSS:${intv.training_load.toFixed(1)}` : null,
              intv.wbal_start != null && intv.wbal_end != null ? `W'bal:${Math.round(intv.wbal_start)}->${Math.round(intv.wbal_end)}kJ` : null,
            ].filter(Boolean).join(' | ');
            return parts;
          });
          intervalSection = '\n\n#### 间歇区间数据\n' + intervalLines.join('\n');
        }

        return metrics + zoneSection + intervalSection;
      }).join('\n\n');

      const taskPrompt = [
        `请对比以下 ${selected.length} 个骑行活动的表现差异：`,
        '',
        summaries,
        '',
        '请根据以上背景信息，分析各活动之间的进步或退步，重点关注功率、心率效率、强度分布的变化趋势。如有间歇数据，请对比间歇执行质量。',
      ].join('\n');

      const activityNames = detailedActivities.map(a => a.name).join(' vs ');
      // 立即提交并跳转，每日简报在 generateReport 中自动获取
      aiReportStore.submitReport({
        id: generateReportId(),
        type: 'activity_compare',
        title: activityNames,
        prompt: taskPrompt,
        bindingKey: Array.from(selectedIds).join(','),
        needsContext: true,
      });
      setSelectedIds(new Set());
      navigate('/ai');
    } catch (error) {
      console.error('构建对比数据失败:', error);
    } finally {
      setCompareLoading(false);
    }
  };

  // 弹窗状态
  const [modalActivity, setModalActivity] = useState<ActivityDBRecord | null>(null);
  const [modalWorkout, setModalWorkout] = useState<PlannedWorkout | null>(null);

  const openActivityModal = (act: ActivityDBRecord) => {
    const paired = workouts.find(w => w.paired_activity_id === act.id) ?? null;
    setModalActivity(act);
    setModalWorkout(paired);
  };

  const closeModal = () => {
    setModalActivity(null);
    setModalWorkout(null);
  };

  useEffect(() => {
    if (hasLoaded.current) return;
    const fetchDB = async () => {
      setIsLoading(true);
      const data = await getActivitiesFromDB(PAGE_SIZE, 0);
      setActivities(data);
      setHasMore(data.length === PAGE_SIZE);
      
      // 加载过去 30 天到未来 7 天的 workout 数据用于关联展示（带缓存）
      const pastMonth = new Date();
      pastMonth.setDate(pastMonth.getDate() - 30);
      const pastMonthStr = pastMonth.toISOString().split('T')[0];
      const nextWeek = new Date();
      nextWeek.setDate(nextWeek.getDate() + 7);
      const nextWeekStr = nextWeek.toISOString().split('T')[0];
      const workoutCacheKey = `workout_cache_${pastMonthStr}_${nextWeekStr}`;
      
      let workoutData: PlannedWorkout[] = [];
      const cachedWorkouts = localStorage.getItem(workoutCacheKey);
      if (cachedWorkouts) {
        try {
          workoutData = JSON.parse(cachedWorkouts);
          // 验证缓存数据是否包含 paired_activity_id 字段
          const hasValidCache = workoutData.length === 0 || workoutData.some(w => 'paired_activity_id' in w);
          if (hasValidCache) {
            console.log('ActivityList: 使用缓存的 workout 数据');
          } else {
            console.log('ActivityList: 缓存数据缺少 paired_activity_id，重新加载');
            workoutData = [];
            localStorage.removeItem(workoutCacheKey);
          }
        } catch {
          localStorage.removeItem(workoutCacheKey);
        }
      }
      
      if (workoutData.length === 0) {
        workoutData = await getWorkoutsFromDB(pastMonthStr, nextWeekStr);
        localStorage.setItem(workoutCacheKey, JSON.stringify(workoutData));
      }
      setWorkouts(workoutData);
      
      setIsLoading(false);
      hasLoaded.current = true;
    };
    fetchDB();
  }, []);

  const loadMoreRef = useRef(false);

  useEffect(() => {
    if (!hasMore) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0].isIntersecting && !loadMoreRef.current) {
          loadMoreRef.current = true;
          getActivitiesFromDB(PAGE_SIZE, activities.length).then((nextPage) => {
            setActivities(prev => [...prev, ...nextPage]);
            setHasMore(nextPage.length === PAGE_SIZE);
            loadMoreRef.current = false;
          });
        }
      },
      { rootMargin: '400px' }
    );
    const el = sentinelRef.current;
    if (el) observer.observe(el);
    return () => { if (el) observer.unobserve(el); };
  }, [hasMore, activities.length]);

  return (
    <>
    {/* 全屏容器 - 无边距，占满屏幕 */}
    <div className="w-full text-left bg-gray-50 dark:bg-[#16171d] h-screen flex flex-col overflow-hidden">
      {/* 内容区域 */}
      <div className="flex-1 flex flex-col overflow-hidden">
        {isLoading && activities.length === 0 ? (
          <div className="flex items-center justify-center h-full text-gray-500">正在加载数据...</div>
        ) : activities.length === 0 ? (
          <div className="flex items-center justify-center h-full text-gray-500">暂无活动记录，请在首页进行同步</div>
        ) : (
          <>
          {/* 顶部操作区 */}
          <div className="flex-shrink-0 px-4 pt-4 pb-2">
            {/* 多选操作栏（选中 2 个以上时显示） */}
            {selectedIds.size >= 2 && (
              <div className="mb-3">
                <button
                  onClick={handleCompare}
                  disabled={compareLoading}
                  className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-purple-50 dark:bg-purple-900/20 text-purple-600 dark:text-purple-400 font-medium text-sm hover:bg-purple-100 dark:hover:bg-purple-900/40 transition-colors disabled:opacity-50"
                >
                  <Sparkles size={16} />
                  {compareLoading ? '准备数据中...' : `AI 对比 ${selectedIds.size} 个活动`}
                </button>
              </div>
            )}

            {/* 多选提示 */}
            {selectedIds.size === 1 && (
              <div className="text-xs text-gray-400 dark:text-gray-500 text-center">
                再选 1 个活动即可进行 AI 对比
              </div>
            )}
          </div>

          {/* 表格容器 - 固定表头 + 可滚动内容，占满剩余空间 */}
          <div className="flex-1 mx-4 mb-4 bg-white dark:bg-[#1f2028] rounded-xl shadow-sm border border-gray-100 dark:border-[#2e303a] overflow-hidden flex flex-col">
            {/* 表头滚动区 */}
            <div
              ref={headerScrollRef}
              className="overflow-x-auto overflow-y-hidden flex-shrink-0 scrollbar-hide"
              onScroll={handleHeaderScroll}
            >
              <div className="min-w-max">
                <table className="w-full text-sm border-collapse">
                  <colgroup>
                    <col style={{ width: COLUMN_WIDTHS.checkbox }} />
                    <col style={{ width: COLUMN_WIDTHS.date }} />
                    <col style={{ width: COLUMN_WIDTHS.name }} />
                    <col style={{ width: COLUMN_WIDTHS.workout }} />
                    <col style={{ width: COLUMN_WIDTHS.distance }} />
                    <col style={{ width: COLUMN_WIDTHS.time }} />
                    <col style={{ width: COLUMN_WIDTHS.power }} />
                    <col style={{ width: COLUMN_WIDTHS.np }} />
                    <col style={{ width: COLUMN_WIDTHS.hr }} />
                    <col style={{ width: COLUMN_WIDTHS.tss }} />
                    <col style={{ width: COLUMN_WIDTHS.climb }} />
                  </colgroup>
                  <thead>
                    <tr className="text-gray-500 dark:text-gray-400 text-xs bg-white dark:bg-[#1f2028]">
                      <th className="py-3 px-2"></th>
                      <th className="text-left py-3 px-2 font-medium sticky top-0">日期</th>
                      <th className="text-left py-3 px-2 font-medium sticky top-0">名称</th>
                      <th className="text-left py-3 px-2 font-medium sticky top-0">关联训练</th>
                      <th className="text-right py-3 px-2 font-medium sticky top-0">距离</th>
                      <th className="text-right py-3 px-2 font-medium sticky top-0">时间</th>
                      <th className="text-right py-3 px-2 font-medium sticky top-0">功率</th>
                      <th className="text-right py-3 px-2 font-medium sticky top-0">NP</th>
                      <th className="text-right py-3 px-2 font-medium sticky top-0">心率</th>
                      <th className="text-right py-3 px-2 font-medium sticky top-0">TSS</th>
                      <th className="text-right py-3 px-3 font-medium sticky top-0">爬升</th>
                    </tr>
                  </thead>
                </table>
              </div>
            </div>

            {/* 表体滚动区 - 隐藏横向滚动条 */}
            <div
              ref={bodyScrollRef}
              className="overflow-x-auto overflow-y-auto flex-1 scrollbar-hide-v relative"
              onScroll={handleBodyScroll}
            >
              <div className="min-w-max">
                <table className="w-full text-sm border-collapse">
                  <colgroup>
                    <col style={{ width: COLUMN_WIDTHS.checkbox }} />
                    <col style={{ width: COLUMN_WIDTHS.date }} />
                    <col style={{ width: COLUMN_WIDTHS.name }} />
                    <col style={{ width: COLUMN_WIDTHS.workout }} />
                    <col style={{ width: COLUMN_WIDTHS.distance }} />
                    <col style={{ width: COLUMN_WIDTHS.time }} />
                    <col style={{ width: COLUMN_WIDTHS.power }} />
                    <col style={{ width: COLUMN_WIDTHS.np }} />
                    <col style={{ width: COLUMN_WIDTHS.hr }} />
                    <col style={{ width: COLUMN_WIDTHS.tss }} />
                    <col style={{ width: COLUMN_WIDTHS.climb }} />
                  </colgroup>
                  <tbody>
                    {activities.map(act => {
                      // 查找关联的 workout
                      const pairedWorkout = workouts.find(w => w.paired_activity_id === act.id);
                      const isSelected = selectedIds.has(act.id);

                      return (
                      <tr
                        key={act.id}
                        onClick={() => openActivityModal(act)}
                        className={`border-b last:border-b-0 border-gray-50 dark:border-[#2e303a] hover:bg-gray-50 dark:hover:bg-[#2a2b35] transition-colors cursor-pointer ${isSelected ? 'bg-purple-50/50 dark:bg-purple-900/10' : ''}`}
                      >
                        <td className="py-2.5 px-2 text-center" onClick={e => toggleSelect(act.id, e)}>
                          <div className={`w-4 h-4 rounded border-2 flex items-center justify-center transition-colors ${isSelected ? 'bg-purple-600 border-purple-600' : 'border-gray-300 dark:border-gray-600'}`}>
                            {isSelected && <span className="text-white text-[10px] font-bold">✓</span>}
                          </div>
                        </td>
                        <td className="py-2.5 px-2 text-gray-500 dark:text-gray-400 whitespace-nowrap text-xs">
                          {(() => {
                            const [, m, d] = act.start_date_local.slice(0, 10).split('-');
                            return `${Number(m)}/${Number(d)}`;
                          })()}
                        </td>
                        <td className="py-2.5 px-2 font-medium text-gray-900 dark:text-white max-w-[180px] truncate">
                          {act.name?.replace(/^MyWhoosh - /, '') ?? ''}
                        </td>
                        <td className="py-2.5 px-2 text-left text-purple-600 dark:text-purple-400 whitespace-nowrap text-xs max-w-[120px] truncate" title={pairedWorkout?.name}>
                          {pairedWorkout ? pairedWorkout.name : ''}
                        </td>
                        <td className="py-2.5 px-2 text-right text-gray-700 dark:text-gray-300 whitespace-nowrap">
                          {(act.distance / 1000).toFixed(1)}
                        </td>
                        <td className="py-2.5 px-2 text-right text-gray-700 dark:text-gray-300 whitespace-nowrap">
                          {formatDuration(act.moving_time)}
                        </td>
                        <td className="py-2.5 px-2 text-right text-gray-700 dark:text-gray-300 whitespace-nowrap">
                          {act.icu_average_watts || '-'}
                        </td>
                        <td className="py-2.5 px-2 text-right text-gray-700 dark:text-gray-300 whitespace-nowrap">
                          {act.icu_weighted_avg_watts || '-'}
                        </td>
                        <td className="py-2.5 px-2 text-right text-gray-700 dark:text-gray-300 whitespace-nowrap">
                          {act.average_heartrate || '-'}
                        </td>
                        <td className="py-2.5 px-2 text-right text-gray-700 dark:text-gray-300 whitespace-nowrap">
                          {act.icu_training_load || '-'}
                        </td>
                        <td className="py-2.5 px-3 text-right text-gray-700 dark:text-gray-300 whitespace-nowrap">
                          {act.total_elevation_gain ? Math.round(act.total_elevation_gain) : '-'}
                        </td>
                      </tr>
                      );
                    })}
                  </tbody>
                </table>

                {/* 加载更多提示 */}
                {hasMore && (
                  <div ref={sentinelRef} className="py-3 text-center text-xs text-gray-400">
                    正在加载更多...
                  </div>
                )}
              </div>
            </div>
          </div>
          </>
        )}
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