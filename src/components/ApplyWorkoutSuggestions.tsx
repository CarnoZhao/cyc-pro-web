import { useState, useEffect } from 'react';
import { Calendar, Flame, Wind, Bike, Check, X, Loader2 } from 'lucide-react';
import type { PlannedWorkout } from '../types/intervals';
import {
  parseWorkoutSuggestionsFromReport,
  suggestionsToPlannedWorkouts,
  type WorkoutSuggestion,
} from '../lib/aiReportParser';
import { getWellnessFromDB } from '../lib/db';

interface ApplyWorkoutSuggestionsProps {
  reportContent: string;
  onApply: (workouts: PlannedWorkout[]) => Promise<void>;
  onClose: () => void;
}

const WORKOUT_TYPE_ICONS: Record<string, React.ReactNode> = {
  intensity: <Flame size={16} className="text-red-500" />,
  recovery: <Wind size={16} className="text-green-500" />,
  LSD: <Bike size={16} className="text-blue-500" />,
};

const WORKOUT_TYPE_LABELS: Record<string, string> = {
  intensity: '强度课',
  recovery: '恢复课',
  LSD: 'LSD',
};

export default function ApplyWorkoutSuggestions({
  reportContent,
  onApply,
  onClose,
}: ApplyWorkoutSuggestionsProps) {
  const [suggestions, setSuggestions] = useState<WorkoutSuggestion[]>([]);
  const [workouts, setWorkouts] = useState<PlannedWorkout[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isApplying, setIsApplying] = useState(false);

  // 解析报告并生成 workout 预览
  useEffect(() => {
    const parse = async () => {
      setIsLoading(true);
      try {
        // 获取 FTP
        const today = new Date().toISOString().split('T')[0];
        const wellness = await getWellnessFromDB(today, today);
        const currentFtp = wellness[0]?.eftp || 280;

        // 解析建议
        const parsed = parseWorkoutSuggestionsFromReport(reportContent);
        setSuggestions(parsed);

        // 转换为 workout
        const generated = await suggestionsToPlannedWorkouts(parsed, currentFtp);
        setWorkouts(generated);
      } catch (error) {
        console.error('解析训练建议失败:', error);
      } finally {
        setIsLoading(false);
      }
    };

    parse();
  }, [reportContent]);

  const handleApply = async () => {
    if (workouts.length === 0) return;

    setIsApplying(true);
    try {
      await onApply(workouts);
      onClose();
    } catch (error) {
      console.error('应用训练建议失败:', error);
      alert('应用失败，请重试');
    } finally {
      setIsApplying(false);
    }
  };

  const formatDate = (dateStr: string) => {
    const date = new Date(dateStr);
    const weekdays = ['日', '一', '二', '三', '四', '五', '六'];
    const month = date.getMonth() + 1;
    const day = date.getDate();
    const weekday = weekdays[date.getDay()];
    return `${month}/${day} (${weekday})`;
  };

  const formatDuration = (seconds: number) => {
    const hours = Math.floor(seconds / 3600);
    const mins = Math.floor((seconds % 3600) / 60);
    if (hours > 0) {
      return mins > 0 ? `${hours}h${mins}min` : `${hours}h`;
    }
    return `${mins}min`;
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center" onClick={onClose}>
      <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" />
      <div
        className="relative w-full max-w-lg bg-white dark:bg-[#1f2028] rounded-t-3xl shadow-2xl max-h-[80vh] flex flex-col overflow-hidden"
        onClick={e => e.stopPropagation()}
      >
        {/* 顶部 */}
        <div className="flex-shrink-0 relative flex justify-center pt-3 pb-1 border-b border-gray-100 dark:border-gray-800">
          <div className="w-10 h-1 rounded-full bg-gray-200 dark:bg-gray-700" />
          <button
            onClick={onClose}
            className="absolute right-4 top-2 w-8 h-8 rounded-full bg-gray-100 dark:bg-gray-800 flex items-center justify-center text-gray-500 dark:text-gray-400"
          >
            <X size={16} />
          </button>
        </div>

        <div className="px-5 pb-24 pt-4 overflow-y-auto flex-1">
          <div className="flex items-center gap-2 mb-4">
            <Calendar size={18} className="text-purple-500" />
            <h3 className="text-base font-bold text-gray-900 dark:text-white">应用训练建议</h3>
          </div>

          {isLoading ? (
            <div className="flex items-center justify-center py-8">
              <Loader2 size={24} className="animate-spin text-purple-500" />
            </div>
          ) : suggestions.length === 0 ? (
            <div className="text-center py-8">
              <p className="text-gray-500 dark:text-gray-400">未检测到结构化的训练建议</p>
              <p className="text-sm text-gray-400 dark:text-gray-500 mt-2">
                请确保报告中包含训练建议表格
              </p>
            </div>
          ) : (
            <>
              <p className="text-sm text-gray-600 dark:text-gray-400 mb-4">
                将创建以下 {workouts.length} 个训练计划：
              </p>

              <div className="space-y-3">
                {workouts.map((workout, index) => {
                  const suggestion = suggestions[index];
                  const icon = WORKOUT_TYPE_ICONS[suggestion?.type] || <Calendar size={16} />;
                  const label = WORKOUT_TYPE_LABELS[suggestion?.type] || '训练';

                  return (
                    <div
                      key={workout.id}
                      className="p-3 bg-gray-50 dark:bg-gray-800/50 rounded-lg"
                    >
                      <div className="flex items-center gap-2 mb-2">
                        {icon}
                        <span className="font-medium text-gray-900 dark:text-white">
                          {formatDate(workout.start_date_local)}
                        </span>
                        <span className="text-sm text-gray-500 dark:text-gray-400">
                          · {label}
                        </span>
                      </div>
                      <div className="text-sm text-gray-600 dark:text-gray-400">
                        {workout.name}
                      </div>
                      <div className="flex gap-4 text-xs text-gray-500 dark:text-gray-500 mt-1">
                        <span>时长 {formatDuration(workout.moving_time || 0)}</span>
                        <span>TSS {workout.icu_training_load || '-'}</span>
                        {suggestion?.intervalPower && (
                          <span>{suggestion.intervalPower}W × {suggestion.numRepeats}组</span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* 操作按钮 */}
              <div className="flex gap-2 mt-6">
                <button
                  onClick={onClose}
                  className="flex-1 flex items-center justify-center gap-2 px-4 py-2.5 bg-gray-100 dark:bg-gray-800 hover:bg-gray-200 dark:hover:bg-gray-700 text-gray-700 dark:text-gray-300 rounded-lg font-medium transition-colors"
                >
                  <X size={18} />
                  取消
                </button>
                <button
                  onClick={handleApply}
                  disabled={isApplying}
                  className="flex-1 flex items-center justify-center gap-2 px-4 py-2.5 bg-purple-600 hover:bg-purple-700 text-white rounded-lg font-medium transition-colors disabled:opacity-50"
                >
                  {isApplying ? (
                    <>
                      <Loader2 size={18} className="animate-spin" />
                      应用中...
                    </>
                  ) : (
                    <>
                      <Check size={18} />
                      确认应用
                    </>
                  )}
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}