import { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { Sparkles, Check, X, Plus } from 'lucide-react';
import { getWorkoutsFromDB, getActivitiesFromDB, getStoredFtp, deleteWorkoutsFromDB } from '../lib/db';
import { aiReportStore, generateReportId } from '../lib/aiReportStore';
import { buildFourWeekTrainingTable } from '../lib/trainingTableBuilder';
import { ensureWeekPhases, setWeekPhase, PHASE_LABELS, PHASE_COLORS, type WeekPhase } from '../lib/weekPhaseService';
import { syncWorkoutsToDB } from '../lib/db';
import { bulkUpsertWorkouts, bulkDeleteWorkouts, generateExternalId, fetchPlannedWorkouts } from '../lib/intervals';
import { loadApiConfig } from '../lib/config';
import type { PlannedWorkout, ActivityDBRecord } from '../types/intervals';
import ActivityDetailModal from '../components/ActivityDetailModal';
import WorkoutEditorModal from '../components/WorkoutEditorModal';

const PHASE_ORDER: WeekPhase[] = ['build1', 'build2', 'build3', 'recovery'];

function formatDuration(seconds: number): string {
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  if (hours > 0) return minutes > 0 ? `${hours}h${minutes}m` : `${hours}h`;
  return `${minutes}m`;
}

function formatActivityName(name: string): string {
  if (name.startsWith('MyWhoosh - ')) return name.slice(11);
  return name;
}

function toDateStr(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getMonday(dateStr: string): Date {
  const date = new Date(dateStr + 'T00:00:00');
  const day = date.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  const monday = new Date(date);
  monday.setDate(date.getDate() + diff);
  return monday;
}

function getWeekDates(monday: Date): string[] {
  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(monday);
    d.setDate(monday.getDate() + i);
    return toDateStr(d);
  });
}

/** 生成从 futureMonday 到 pastMonday 的所有周（未来到过去） */
function generateWeeks(futureMonday: Date, pastMonday: Date): string[][] {
  const weeks: string[][] = [];
  const current = new Date(futureMonday);
  while (current >= pastMonday) {
    weeks.push(getWeekDates(new Date(current)));
    current.setDate(current.getDate() - 7);
  }
  return weeks;
}

const WEEKDAY_HEADERS = ['一', '二', '三', '四', '五', '六', '日'];

// 顶栏高度 + 列头高度 + 底部 tab 栏高度（估算）
const HEADER_HEIGHT = 56;
const WEEKDAY_ROW_HEIGHT = 24;
const BOTTOM_TAB_HEIGHT = 80;
const VISIBLE_WEEKS = 4.5;

export default function TrainingPlan() {
  const [workouts, setWorkouts] = useState<PlannedWorkout[]>([]);
  const [activities, setActivities] = useState<ActivityDBRecord[]>([]);
  const [dataReady, setDataReady] = useState(false);
  const navigate = useNavigate();

  // 向下加载更多：追踪最早加载到的周一
  const [pastWeeksCount, setPastWeeksCount] = useState(8);
  const scrollContainerRef = useRef<HTMLDivElement>(null);

  // 3+1 周期阶段
  const [weekPhases, setWeekPhases] = useState<Map<string, WeekPhase>>(new Map());
  const [selectedMonday, setSelectedMonday] = useState<string | null>(null);
  const [editingPhase, setEditingPhase] = useState<WeekPhase | null>(null);
  const [savingPhase, setSavingPhase] = useState(false);

  // 弹窗状态
  const [modalActivity, setModalActivity] = useState<ActivityDBRecord | null>(null);
  const [modalWorkout, setModalWorkout] = useState<PlannedWorkout | null>(null);
  const [editingWorkout, setEditingWorkout] = useState<PlannedWorkout | null>(null);
  const [ftp, setFtp] = useState<number>(280);

  // 长按拖动状态
  const [draggingWorkout, setDraggingWorkout] = useState<PlannedWorkout | null>(null);
  const [dragStartDate, setDragStartDate] = useState<string | null>(null);
  const longPressTimerRef = useRef<number | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  // 加载 FTP
  useEffect(() => {
    const ftp = getStoredFtp();
    setFtp(ftp);
  }, []);

  const openWorkoutModal = (workout: PlannedWorkout) => {
    const paired = workout.paired_activity_id
      ? activities.find(a => a.id === workout.paired_activity_id) ?? null
      : null;
    const isPast = workout.start_date_local.slice(0, 10) < todayStr;

    // 未来的未完成 workout 打开编辑器
    if (!isPast && !paired) {
      setEditingWorkout(workout);
      setModalActivity(null);
      setModalWorkout(null);
    } else {
      setModalActivity(paired);
      setModalWorkout(workout);
      setEditingWorkout(null);
    }
  };

  const openActivityModal = (activity: ActivityDBRecord) => {
    setModalActivity(activity);
    setModalWorkout(null);
    setEditingWorkout(null);
  };

  const closeModal = () => {
    setModalActivity(null);
    setModalWorkout(null);
    setEditingWorkout(null);
  };

  // 保存 workout（新建或编辑）
  const handleSaveWorkout = async (workout: PlannedWorkout) => {
    // 生成 external_id 用于同步
    const workoutWithExternalId: PlannedWorkout = {
      ...workout,
      external_id: workout.external_id || generateExternalId(),
    };

    // 保存到本地数据库
    await syncWorkoutsToDB([workoutWithExternalId]);

    // 更新本地状态
    setWorkouts(prev => {
      const exists = prev.find(w => w.id === workoutWithExternalId.id);
      if (exists) {
        return prev.map(w => w.id === workoutWithExternalId.id ? workoutWithExternalId : w);
      }
      return [...prev, workoutWithExternalId];
    });

    // 异步同步到 intervals.icu
    const config = loadApiConfig();
    if (config.athleteId && config.apiKey) {
      try {
        const dateStr = workoutWithExternalId.start_date_local.includes('T')
          ? workoutWithExternalId.start_date_local
          : workoutWithExternalId.start_date_local + 'T00:00:00';
        await bulkUpsertWorkouts(config.athleteId, config.apiKey, [{
          name: workoutWithExternalId.name,
          description: workoutWithExternalId.description || '',
          type: 'Ride',
          category: 'WORKOUT',
          start_date_local: dateStr,
          external_id: workoutWithExternalId.external_id!,
        }]);

        // 重新获取 workouts 列表以获取准确的 TSS 和时长
        await refetchWorkoutsFromIntervals();
      } catch (error) {
        console.warn('同步到 intervals.icu 失败:', error);
      }
    }
  };

  // 删除 workout
  const handleDeleteWorkout = async (id: string) => {
    const workout = workouts.find(w => w.id === id);
    if (!workout) return;

    // 从本地状态移除
    setWorkouts(prev => prev.filter(w => w.id !== id));
    closeModal();

    // 从本地数据库删除
    await deleteWorkoutsFromDB([id]);

    // 如果有 external_id，同步删除到 intervals.icu
    const config = loadApiConfig();
    if (workout.external_id && config.athleteId && config.apiKey) {
      try {
        await bulkDeleteWorkouts(config.athleteId, config.apiKey, [workout.external_id]);
      } catch (error) {
        console.warn('从 intervals.icu 删除失败:', error);
      }
    }
  };

  // 创建新 workout
  const handleCreateWorkout = (date: string) => {
    // 创建一个临时的 workout 对象，用于传递日期
    setEditingWorkout({
      id: `new_${Date.now()}`,
      start_date_local: date,
      name: '',
      icu_training_load: null,
      moving_time: null,
      description: null,
    });
  };

  // 从 intervals.icu 重新获取 workouts 列表
  const refetchWorkoutsFromIntervals = async () => {
    const config = loadApiConfig();
    if (!config.athleteId || !config.apiKey) return;

    try {
      const pastDate = new Date();
      pastDate.setDate(pastDate.getDate() - 90);
      const futureDate = new Date();
      futureDate.setDate(futureDate.getDate() + 30);
      const pastStr = toDateStr(pastDate);
      const futureStr = toDateStr(futureDate);

      const freshWorkouts = await fetchPlannedWorkouts(
        config.athleteId,
        config.apiKey,
        pastStr,
        futureStr
      );

      // 保存到本地数据库
      await syncWorkoutsToDB(freshWorkouts);

      // 更新本地状态
      setWorkouts(freshWorkouts);
    } catch (error) {
      console.warn('从 intervals.icu 获取 workouts 失败:', error);
    }
  };

  // 长按拖动：移动 workout 日期
  const handleLongPressStart = (workout: PlannedWorkout, dateStr: string) => {
    // 只允许拖动未来未完成的 workout
    const isPast = dateStr < todayStr;
    const paired = workout.paired_activity_id;
    if (isPast || paired) return;

    longPressTimerRef.current = window.setTimeout(() => {
      setDraggingWorkout(workout);
      setDragStartDate(dateStr);
      setIsDragging(true);
      // 长按后震动反馈（如果支持）
      if (navigator.vibrate) navigator.vibrate(50);
    }, 500); // 500ms 长按
  };

  const handleLongPressEnd = () => {
    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  const handleDragDrop = async (targetDate: string) => {
    if (!draggingWorkout || dragStartDate === targetDate) {
      cancelDrag();
      return;
    }

    // 更新 workout 日期
    const updatedWorkout: PlannedWorkout = {
      ...draggingWorkout,
      start_date_local: targetDate,
      // 如果没有 external_id，生成一个用于同步
      external_id: draggingWorkout.external_id || generateExternalId(),
    };

    // 保存到本地数据库
    await syncWorkoutsToDB([updatedWorkout]);

    // 更新本地状态
    setWorkouts(prev => prev.map(w => w.id === updatedWorkout.id ? updatedWorkout : w));

    // 异步同步到 intervals.icu
    const config = loadApiConfig();
    if (config.athleteId && config.apiKey && updatedWorkout.external_id) {
      try {
        // 先删除原日期的workout（用旧的external_id）
        await bulkDeleteWorkouts(config.athleteId, config.apiKey, [draggingWorkout.external_id!]);

        // 等待删除完成后再创建新workout（用同样的external_id）
        await new Promise(resolve => setTimeout(resolve, 200));

        const dateStr = targetDate.includes('T') ? targetDate : targetDate + 'T00:00:00';
        await bulkUpsertWorkouts(config.athleteId, config.apiKey, [{
          name: updatedWorkout.name,
          description: updatedWorkout.description || '',
          type: 'Ride',
          category: 'WORKOUT',
          start_date_local: dateStr,
          external_id: updatedWorkout.external_id!,
        }], false); // false = 不使用upsert，直接创建

        // 重新获取 workouts 列表
        await refetchWorkoutsFromIntervals();
      } catch (error) {
        console.warn('同步到 intervals.icu 失败:', error);
      }
    }

    cancelDrag();
  };

  const cancelDrag = () => {
    setDraggingWorkout(null);
    setDragStartDate(null);
    setIsDragging(false);
    handleLongPressEnd();
  };

  // 数据加载（db.ts 层有内存缓存，切 tab 时不会重复请求数据库）
  useEffect(() => {
    const pastDate = new Date();
    pastDate.setDate(pastDate.getDate() - 90);
    const futureDate = new Date();
    futureDate.setDate(futureDate.getDate() + 30);
    const pastStr = toDateStr(pastDate);
    const futureStr = toDateStr(futureDate);

    Promise.all([
      getWorkoutsFromDB(pastStr, futureStr),
      getActivitiesFromDB(200),
    ]).then(([freshWorkouts, freshActivities]) => {
      setWorkouts(freshWorkouts);
      setActivities(freshActivities);
      setDataReady(true);
    });

    // Load week phases separately so failure doesn't block calendar
    ensureWeekPhases(12, 4)
      .then(phases => setWeekPhases(phases))
      .catch(() => { /* ignore - calendar still works without phases */ });
  }, []);

  const todayStr = toDateStr(new Date());

  // 已被 workout 配对的 activity id 集合
  const pairedActivityIds = useMemo(() => {
    const ids = new Set<string>();
    for (const w of workouts) {
      if (w.paired_activity_id) ids.add(w.paired_activity_id);
    }
    return ids;
  }, [workouts]);

  // Workout 按日期分组
  const workoutsByDate = useMemo(() => {
    const map = new Map<string, PlannedWorkout[]>();
    for (const w of workouts) {
      const dateKey = w.start_date_local.slice(0, 10);
      const existing = map.get(dateKey);
      if (existing) existing.push(w);
      else map.set(dateKey, [w]);
    }
    return map;
  }, [workouts]);

  // 未配对的 Activity 按日期分组
  const unpairedActivitiesByDate = useMemo(() => {
    const map = new Map<string, ActivityDBRecord[]>();
    for (const a of activities) {
      if (pairedActivityIds.has(a.id)) continue;
      const dateKey = a.start_date_local.slice(0, 10);
      const existing = map.get(dateKey);
      if (existing) existing.push(a);
      else map.set(dateKey, [a]);
    }
    return map;
  }, [activities, pairedActivityIds]);

  // 生成日历周：未来只到有数据的最后一周，过去加载 N 周
  const calendarWeeks = useMemo(() => {
    // 收集所有有数据的日期
    const allDates: string[] = [todayStr];
    for (const dateKey of workoutsByDate.keys()) allDates.push(dateKey);
    for (const dateKey of unpairedActivitiesByDate.keys()) allDates.push(dateKey);

    const maxDate = allDates.reduce((a, b) => (a > b ? a : b));
    const futureMonday = getMonday(maxDate);

    const pastDate = new Date();
    pastDate.setDate(pastDate.getDate() - pastWeeksCount * 7);
    const pastMonday = getMonday(toDateStr(pastDate));

    return generateWeeks(futureMonday, pastMonday);
  }, [pastWeeksCount, todayStr, workoutsByDate, unpairedActivitiesByDate]);

  // 动态行高
  const weekRowHeight = useMemo(() => {
    if (typeof window === 'undefined') return 100;
    const available = window.innerHeight - HEADER_HEIGHT - WEEKDAY_ROW_HEIGHT - BOTTOM_TAB_HEIGHT;
    return Math.max(Math.floor(available / VISIBLE_WEEKS), 72);
  }, []);

  // 滚动到底部时加载更多
  const handleScroll = useCallback(() => {
    const container = scrollContainerRef.current;
    if (!container) return;
    const { scrollTop, scrollHeight, clientHeight } = container;
    if (scrollHeight - scrollTop - clientHeight < 200) {
      setPastWeeksCount(prev => prev + 8);
    }
  }, []);

  // 当前周的 monday
  const currentMonday = useMemo(() => toDateStr(getMonday(todayStr)), [todayStr]);

  // 进度条显示的目标周（默认本周，点击日历周标签时切换）
  const activeMonday = selectedMonday ?? currentMonday;
  const activePhase = weekPhases.get(activeMonday) ?? 'build1';

  const handlePhaseConfirm = async () => {
    if (!editingPhase || editingPhase === activePhase) {
      setEditingPhase(null);
      return;
    }
    setSavingPhase(true);
    try {
      const newPhases = new Map(weekPhases);
      // Save the new phase for the selected week
      await setWeekPhase(activeMonday, editingPhase);
      newPhases.set(activeMonday, editingPhase);
      // Auto-fill only future 12 weeks from the selected week (not past)
      let prevPhase = editingPhase;
      for (let offset = 1; offset <= 12; offset++) {
        const m = getMonday(activeMonday);
        m.setDate(m.getDate() + offset * 7);
        const mondayStr = toDateStr(m);
        const next = PHASE_ORDER[(PHASE_ORDER.indexOf(prevPhase) + 1) % 4];
        newPhases.set(mondayStr, next);
        await setWeekPhase(mondayStr, next);
        prevPhase = next;
      }
      setWeekPhases(newPhases);
      setEditingPhase(null);
    } finally {
      setSavingPhase(false);
    }
  };

  const handleWeekLabelClick = (weekMonday: string) => {
    setSelectedMonday(weekMonday);
    setEditingPhase(null);
  };

  return (
    <>
    <div className="w-full text-left bg-white dark:bg-[#16171d] h-screen flex flex-col">
      {/* 3+1 周期进度条 */}
      <div className="flex-shrink-0 px-3 pt-2 pb-1">
        <div className="flex items-center gap-1.5">
          {PHASE_ORDER.map((phase, idx) => {
            const displayPhase = editingPhase ?? activePhase;
            const isActive = phase === (editingPhase ?? activePhase);
            const isPassed = PHASE_ORDER.indexOf(phase) < PHASE_ORDER.indexOf(displayPhase);
            // 计算该阶段对应的周日期范围（基于选中周）
            const phaseOffset = idx - PHASE_ORDER.indexOf(displayPhase);
            const phaseMonday = new Date(getMonday(activeMonday));
            phaseMonday.setDate(phaseMonday.getDate() + phaseOffset * 7);
            const phaseSunday = new Date(phaseMonday);
            phaseSunday.setDate(phaseSunday.getDate() + 6);
            const dateLabel = `${phaseMonday.getMonth() + 1}/${phaseMonday.getDate()}-${phaseSunday.getMonth() + 1}/${phaseSunday.getDate()}`;
            const isThisWeek = toDateStr(phaseMonday) === currentMonday;
            return (
              <button
                key={phase}
                onClick={() => setEditingPhase(phase)}
                className={`flex-1 flex flex-col items-center gap-0.5 py-1.5 rounded-lg transition-all text-[10px] font-medium ${
                  isActive
                    ? `${PHASE_COLORS[phase]} text-white shadow-sm`
                    : isPassed
                    ? 'bg-gray-100 dark:bg-gray-800 text-gray-500 dark:text-gray-400'
                    : 'bg-gray-50 dark:bg-[#1f2028] text-gray-400 dark:text-gray-500'
                }`}
              >
                <span className="text-[9px] opacity-70">{dateLabel}{isThisWeek ? ' ★' : ''}</span>
                <span>{PHASE_LABELS[phase]}</span>
              </button>
            );
          })}
        </div>
        {/* 选中周提示 */}
        {selectedMonday && selectedMonday !== currentMonday && !editingPhase && (
          <div className="flex items-center justify-center gap-2 mt-1">
            <span className="text-[10px] text-gray-400">
              已选中 {activeMonday.slice(5)} 周 · {PHASE_LABELS[activePhase]}
            </span>
            <button
              onClick={() => setSelectedMonday(null)}
              className="text-[10px] text-blue-500 hover:text-blue-600"
            >
              回到本周
            </button>
          </div>
        )}
        {/* 确认/取消按钮 */}
        {editingPhase && editingPhase !== activePhase && (
          <div className="flex items-center justify-center gap-2 mt-1.5">
            <span className="text-[10px] text-gray-500">
              将 {activeMonday.slice(5)} 周改为 <strong>{PHASE_LABELS[editingPhase]}</strong>？
            </span>
            <button
              onClick={handlePhaseConfirm}
              disabled={savingPhase}
              className="flex items-center gap-0.5 px-2 py-0.5 rounded-md bg-green-500 text-white text-[10px] font-medium hover:bg-green-600 disabled:opacity-50"
            >
              <Check size={12} /> 确认
            </button>
            <button
              onClick={() => setEditingPhase(null)}
              className="flex items-center gap-0.5 px-2 py-0.5 rounded-md bg-gray-200 dark:bg-gray-700 text-gray-600 dark:text-gray-300 text-[10px] font-medium hover:bg-gray-300 dark:hover:bg-gray-600"
            >
              <X size={12} /> 取消
            </button>
          </div>
        )}
      </div>

      {/* AI 分析训练计划入口 */}
      <div className="flex-shrink-0 px-3 pt-1 pb-1">
        <button
          onClick={() => {
            const trainingTable = buildFourWeekTrainingTable(workouts, activities, weekPhases);
            const taskPrompt = [
              trainingTable,
              '',
              '请根据以上背景信息和训练表，完成以下分析：',
              '',
              '## 任务一：评估已过去的训练',
              '分析过去几周的训练执行情况，包括：',
              '- 完成率（计划vs实际）',
              '- 训练负荷趋势（TSS变化）',
              '- 恢复情况',
              '',
              '## 任务二：评价非前瞻周的计划',
              '评价本周及之前已有workout安排是否合适，是否需要调整（仅供参考，不触发训练应用）。',
              '',
              '## 任务三：前瞻周训练建议',
              '前瞻周始终是下周。根据前瞻周是否已有安排：',
              '- 如果已有workout：评价是否合适，如有需要请调整或补充',
              '- 如果没有workout：给出完整的一周训练安排建议',
              '',
              '注意：只有前瞻周的训练建议会触发训练应用解析，请务必填写"前瞻周训练建议"表格。',
            ].join('\n');

            aiReportStore.submitReport({
              id: generateReportId(),
              type: 'plan_advice',
              title: `训练计划评价 (${todayStr})`,
              prompt: taskPrompt,
              needsContext: true,
            });
            navigate('/ai');
          }}
          className="w-full flex items-center justify-center gap-2 px-4 py-2 rounded-xl bg-purple-50 dark:bg-purple-900/20 text-purple-600 dark:text-purple-400 font-medium text-sm hover:bg-purple-100 dark:hover:bg-purple-900/40 transition-colors"
        >
          <Sparkles size={16} />
          AI 评价训练安排
        </button>
      </div>

      {/* 星期列头 */}
      <div className="flex-shrink-0 grid grid-cols-7 gap-[1px] px-2 pt-1">
        {WEEKDAY_HEADERS.map(day => (
          <div key={day} className="text-center text-[10px] font-semibold text-gray-400 dark:text-gray-500 py-1">
            {day}
          </div>
        ))}
      </div>

      {/* 可滚动日历区域 */}
      <div
        ref={scrollContainerRef}
        className="flex-1 overflow-y-auto px-2 pb-20"
        onScroll={handleScroll}
      >
        {!dataReady ? (
          <div className="text-center py-10 text-gray-500">正在加载...</div>
        ) : (
          <div>
            {calendarWeeks.map((week, weekIdx) => {
              const isCurrentWeek = week.includes(todayStr);
              const weekStart = week[0];
              const [, wsm, wsd] = weekStart.split('-');

              return (
                <div key={weekIdx}>
                  {/* 周标签（可点击联动进度条） */}
                  {(() => {
                    const weekMonday = toDateStr(getMonday(weekStart));
                    const phase = weekPhases.get(weekMonday);
                    const isSelected = weekMonday === activeMonday;
                    return (
                      <div
                        className={`flex items-center gap-1 px-1 pt-1 pb-0.5 rounded cursor-pointer transition-colors ${
                          isSelected ? 'bg-gray-100 dark:bg-gray-800' : 'hover:bg-gray-50 dark:hover:bg-gray-800/50'
                        }`}
                        onClick={() => handleWeekLabelClick(weekMonday)}
                      >
                        {phase && (
                          <span className={`w-2 h-2 rounded-full flex-shrink-0 ${PHASE_COLORS[phase]}`} />
                        )}
                        <span className={`text-[10px] font-medium ${isCurrentWeek ? 'text-blue-500' : 'text-gray-300 dark:text-gray-600'}`}>
                          {Number(wsm)}/{Number(wsd)}
                        </span>
                        {isCurrentWeek && <span className="text-[10px] text-blue-500 font-medium">本周</span>}
                        {phase && (
                          <span className={`text-[9px] font-medium ${isCurrentWeek ? 'text-blue-400' : 'text-gray-400 dark:text-gray-500'}`}>
                            {PHASE_LABELS[phase]}
                          </span>
                        )}
                        {isSelected && !isCurrentWeek && (
                          <span className="text-[9px] text-blue-500">◀</span>
                        )}
                      </div>
                    );
                  })()}

                  <div className="grid grid-cols-7 gap-[1px]">
                    {week.map(dateStr => {
                      const isToday = dateStr === todayStr;
                      const isPast = dateStr < todayStr;
                      const dayWorkouts = workoutsByDate.get(dateStr) || [];
                      const dayActivities = unpairedActivitiesByDate.get(dateStr) || [];
                      const dayNum = Number(dateStr.split('-')[2]);

                      // 分类：主卡片 vs 角标
                      // 主卡片：activity、已完成 workout、未来 workout
                      // 角标：过去未完成 workout（红色小圆点）
                      const missedWorkouts = dayWorkouts.filter(w => isPast && !w.paired_activity_id);
                      const primaryWorkouts = dayWorkouts.filter(w => !isPast || !!w.paired_activity_id);
                      const primaryItems = [...dayActivities, ...primaryWorkouts];
                      const hasMissedBadge = missedWorkouts.length > 0;

                      // 拖放状态：当前格子是否是拖放目标
                      const isDropTarget = isDragging && !isPast && draggingWorkout && dateStr !== dragStartDate;
                      const isDragSource = isDragging && dragStartDate === dateStr;

                      return (
                        <div
                          key={dateStr}
                          className={`relative rounded-lg p-1 overflow-hidden flex flex-col transition-colors ${
                            isDropTarget
                              ? 'bg-purple-100 dark:bg-purple-900/40 ring-2 ring-purple-400'
                              : isDragSource
                              ? 'bg-purple-200 dark:bg-purple-900/60 opacity-60'
                              : isToday
                              ? 'bg-blue-50 dark:bg-blue-900/20 ring-1 ring-blue-400/50'
                              : isPast
                              ? 'bg-gray-50/50 dark:bg-[#1a1b22]'
                              : 'bg-gray-50 dark:bg-[#1f2028]'
                          }`}
                          style={{ height: weekRowHeight }}
                          onTouchEnd={() => {
                            if (isDropTarget && draggingWorkout) {
                              handleDragDrop(dateStr);
                            } else {
                              cancelDrag();
                            }
                          }}
                          onMouseUp={() => {
                            if (isDropTarget && draggingWorkout) {
                              handleDragDrop(dateStr);
                            }
                          }}
                          onClick={() => {
                            if (isDragging) cancelDrag();
                          }}
                        >
                          {/* 过去未完成 workout 角标 */}
                          {hasMissedBadge && (
                            <div
                              className="absolute top-1 left-1 w-2 h-2 rounded-full bg-red-400 dark:bg-red-500 cursor-pointer z-[1]"
                              title={missedWorkouts.map(w => w.name).join(', ')}
                              onClick={(e) => {
                                e.stopPropagation();
                                openWorkoutModal(missedWorkouts[0]);
                              }}
                            />
                          )}

                          {/* 日期数字 */}
                          <div className={`flex-shrink-0 flex justify-between items-center text-[10px] ${
                            isToday ? 'text-blue-500 font-bold'
                              : isPast ? 'text-gray-300 dark:text-gray-600'
                              : 'text-gray-400 dark:text-gray-500'
                          }`}>
                            <span>{dayNum}</span>
                            {/* 未来日期显示新建按钮 */}
                            {!isPast && primaryItems.length === 0 && (
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleCreateWorkout(dateStr);
                                }}
                                className="w-4 h-4 flex items-center justify-center rounded hover:bg-gray-200 dark:hover:bg-gray-700 text-gray-400 dark:text-gray-500"
                              >
                                <Plus size={10} />
                              </button>
                            )}
                          </div>

                          {/* 主卡片：占满剩余空间 */}
                          {primaryItems.length > 0 && (
                            <div className="flex-1 flex flex-col gap-[1px] mt-0.5 min-h-0">
                              {/* 未配对的独立 Activity（蓝色） */}
                              {dayActivities.map(act => (
                                <div
                                  key={act.id}
                                  className="rounded px-1 py-0.5 cursor-pointer text-[10px] leading-tight overflow-hidden flex flex-col justify-center bg-blue-100 dark:bg-blue-900/30 text-blue-700 dark:text-blue-400"
                                  style={{ flex: '1 1 0%', minHeight: 0 }}
                                  onClick={() => openActivityModal(act)}
                                >
                                  <p className="font-semibold line-clamp-2 break-words">{formatActivityName(act.name)}</p>
                                  <div className="flex flex-col gap-[1px] text-[9px] opacity-80">
                                    {act.moving_time != null && <span>{formatDuration(act.moving_time)}</span>}
                                    {act.icu_training_load != null && <span>{act.icu_training_load}</span>}
                                  </div>
                                </div>
                              ))}

                              {/* Workout 卡片：已配对的合并显示 activity 数据 */}
                              {primaryWorkouts.map(workout => {
                                const pairedActivity = workout.paired_activity_id
                                  ? activities.find(a => a.id === workout.paired_activity_id)
                                  : null;
                                const colorClass = pairedActivity
                                  ? 'bg-green-100 dark:bg-green-900/30 text-green-700 dark:text-green-400'
                                  : 'bg-purple-100 dark:bg-purple-900/30 text-purple-700 dark:text-purple-400';
                                // 已配对时显示 activity 的名称和数据
                                const displayName = pairedActivity ? formatActivityName(pairedActivity.name) : workout.name;
                                const displayTime = pairedActivity?.moving_time ?? workout.moving_time;
                                const displayTss = pairedActivity?.icu_training_load ?? workout.icu_training_load;

                                // 只有未配对的未来 workout 可以拖动
                                const canDrag = !pairedActivity && !isPast;
                                const isBeingDragged = draggingWorkout?.id === workout.id;

                                return (
                                  <div
                                    key={workout.id}
                                    className={`rounded px-1 py-0.5 cursor-pointer text-[10px] leading-tight overflow-hidden flex flex-col justify-center ${
                                      isBeingDragged
                                        ? 'opacity-40 ring-2 ring-purple-400'
                                        : colorClass
                                    }`}
                                    style={{ flex: '1 1 0%', minHeight: 0 }}
                                    onClick={() => !isDragging && openWorkoutModal(workout)}
                                    onTouchStart={() => {
                                      if (canDrag) {
                                        handleLongPressStart(workout, dateStr);
                                      }
                                    }}
                                    onTouchEnd={() => {
                                      handleLongPressEnd();
                                      // 如果不是拖动状态，触发点击
                                      if (!isDragging && !isBeingDragged) {
                                        openWorkoutModal(workout);
                                      }
                                    }}
                                    onTouchMove={() => {
                                      // 移动时取消长按
                                      handleLongPressEnd();
                                    }}
                                    onMouseDown={() => {
                                      if (canDrag) {
                                        handleLongPressStart(workout, dateStr);
                                      }
                                    }}
                                    onMouseUp={() => {
                                      handleLongPressEnd();
                                    }}
                                    onMouseLeave={() => {
                                      handleLongPressEnd();
                                    }}
                                  >
                                    <p className="font-semibold line-clamp-2 break-words">{displayName}</p>
                                    <div className="flex flex-col gap-[1px] text-[9px] opacity-80">
                                      {displayTime != null && <span>{formatDuration(displayTime)}</span>}
                                      {displayTss != null && <span>{displayTss}</span>}
                                    </div>
                                    {canDrag && (
                                      <span className="text-[8px] opacity-50 mt-0.5">长按可移动</span>
                                    )}
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}

            {/* 加载更多提示 */}
            <div className="text-center py-4 text-[10px] text-gray-300 dark:text-gray-600">
              向下滑动加载更多
            </div>
          </div>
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

    {/* Workout 编辑弹窗 */}
    {editingWorkout && (
      <WorkoutEditorModal
        workout={editingWorkout}
        isOpen={true}
        onClose={closeModal}
        onSave={handleSaveWorkout}
        onDelete={handleDeleteWorkout}
        ftp={ftp}
      />
    )}
    </>
  );
}
