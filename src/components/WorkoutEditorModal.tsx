import { useState, useEffect } from 'react';
import { X, Trash2, Save, Flame, Wind, Bike, Wand2 } from 'lucide-react';
import type { PlannedWorkout } from '../types/intervals';
import {
  buildIntensityWorkout,
  buildLSDWorkout,
  buildZ2RecoveryWorkout,
  buildSmartIntensityWorkout,
  type IntensityWorkoutConfig,
} from '../lib/workoutBuilder';

interface WorkoutEditorModalProps {
  workout: PlannedWorkout | null;
  isOpen: boolean;
  onClose: () => void;
  onSave: (workout: PlannedWorkout) => void;
  onDelete?: (id: string) => void;
  ftp?: number;
}

type WorkoutType = 'intensity' | 'recovery' | 'LSD';
type IntensityMode = 'manual' | 'smart';

const WORKOUT_TYPE_CONFIG: Record<WorkoutType, { label: string; icon: React.ReactNode; color: string }> = {
  intensity: { label: '强度课', icon: <Flame size={16} />, color: 'text-red-500' },
  recovery: { label: '恢复课', icon: <Wind size={16} />, color: 'text-green-500' },
  LSD: { label: 'LSD', icon: <Bike size={16} />, color: 'text-blue-500' },
};

export default function WorkoutEditorModal({
  workout,
  isOpen,
  onClose,
  onSave,
  onDelete,
  ftp = 280,
}: WorkoutEditorModalProps) {
  const [workoutType, setWorkoutType] = useState<WorkoutType>('intensity');
  const [name, setName] = useState('');
  const [date, setDate] = useState('');

  // 强度课模式
  const [intensityMode, setIntensityMode] = useState<IntensityMode>('manual');

  // 强度课参数 - 手动模式
  const [intervalPower, setIntervalPower] = useState(Math.round(ftp * 1.1 / 5) * 5);
  const [numRepeats, setNumRepeats] = useState(5);
  const [intervalDuration, setIntervalDuration] = useState(4); // 分钟

  // 强度课参数 - 智能模式
  const [smartPower, setSmartPower] = useState(Math.round(ftp * 1.1 / 5) * 5);
  const [targetTssMin, setTargetTssMin] = useState(60);
  const [targetTssMax, setTargetTssMax] = useState(80);

  // LSD 参数
  const [lsdDuration, setLsdDuration] = useState(3); // 小时

  // Z2 恢复课参数（组数控制时长）
  const [recoveryRepeats, setRecoveryRepeats] = useState(4);

  // 预览
  const [preview, setPreview] = useState<{ description: string; moving_time: number; estimatedTss: number } | null>(null);

  // 初始化表单
  useEffect(() => {
    if (workout && !workout.id.startsWith('new_')) {
      let rawType = workout.workout_type;

      // 如果没有明确的 workout_type，尝试从名称或描述推断
      if (!rawType) {
        const lowerName = (workout.name || '').toLowerCase();
        const lowerDesc = (workout.description || '').toLowerCase();

        if (lowerName.includes('恢复') || lowerName.includes('recovery') || lowerName.includes('z2') || lowerDesc.includes('z2')) {
          rawType = 'recovery';
        } else if (lowerName.includes('lsd') || lowerName.includes('长距离') || lowerName.includes('耐力') || lowerDesc.includes('lsd') || lowerDesc.includes('户外长距离')) {
          rawType = 'LSD';
        } else if (lowerName.includes('间歇') || lowerName.includes('强度') || lowerDesc.match(/\d+x/) || lowerDesc.match(/-\d+m\s+\d+w/i)) {
          rawType = 'intensity';
        } else {
          rawType = 'intensity'; // 默认强度课
        }
      }

      // 'endurance' 也视为 LSD
      const type: WorkoutType = rawType === 'endurance' ? 'LSD' : rawType as WorkoutType;
      setWorkoutType(type);
      setName(workout.name || '');
      setDate(workout.start_date_local?.split('T')[0] || '');

      // 尝试从描述中解析强度课参数
      if (type === 'intensity' && workout.description) {
        // 解析格式：Nx 后的第一行 "-4m 320w"
        const lines = workout.description.split('\n');
        const repeatIdx = lines.findIndex(l => /^\d+x$/.test(l.trim()));
        if (repeatIdx >= 0 && repeatIdx + 1 < lines.length) {
          const intervalLine = lines[repeatIdx + 1];
          // 匹配 "-4m 320w" 格式
          const intervalMatch = intervalLine.match(/-(\d+)m\s+(\d+)w/i);
          if (intervalMatch) {
            setIntervalDuration(parseInt(intervalMatch[1], 10));
            setIntervalPower(Math.round(parseInt(intervalMatch[2], 10) / 5) * 5);
            setSmartPower(Math.round(parseInt(intervalMatch[2], 10) / 5) * 5);
          }
          // 匹配 "-90s 320w" 格式（秒）
          const secondsMatch = intervalLine.match(/-(\d+)s\s+(\d+)w/i);
          if (secondsMatch) {
            const seconds = parseInt(secondsMatch[1], 10);
            setIntervalDuration(Math.ceil(seconds / 60));
            setIntervalPower(Math.round(parseInt(secondsMatch[2], 10) / 5) * 5);
            setSmartPower(Math.round(parseInt(secondsMatch[2], 10) / 5) * 5);
          }
        }
        // 解析组数 Nx
        const repeatsMatch = workout.description.match(/(\d+)x/);
        if (repeatsMatch) setNumRepeats(parseInt(repeatsMatch[1], 10));

        // 从已有TSS推断智能模式参数
        if (workout.icu_training_load) {
          setTargetTssMin(Math.max(40, workout.icu_training_load - 10));
          setTargetTssMax(workout.icu_training_load + 10);
        }
      }

      // 解析 Z2 恢复课组数
      if (type === 'recovery' && workout.description) {
        const repeatsMatch = workout.description.match(/(\d+)x/);
        if (repeatsMatch) setRecoveryRepeats(parseInt(repeatsMatch[1], 10));
      }

      // 解析 LSD 时长
      if (type === 'LSD' && workout.description) {
        const lsdMatch = workout.description.match(/-(\d+)h(\d+)min/i);
        if (lsdMatch) {
          setLsdDuration(parseInt(lsdMatch[1], 10) + parseInt(lsdMatch[2], 10) / 60);
        } else {
          const hourMatch = workout.description.match(/-(\d+)h/i);
          if (hourMatch) setLsdDuration(parseInt(hourMatch[1], 10));
        }
      }
    } else {
      // 新建模式
      setWorkoutType('intensity');
      setIntensityMode('manual');
      setName('');
      const initialDate = workout?.start_date_local?.split('T')[0] || new Date().toISOString().split('T')[0];
      setDate(initialDate);
      setIntervalPower(Math.round(ftp * 1.1 / 5) * 5);
      setSmartPower(Math.round(ftp * 1.1 / 5) * 5);
      setNumRepeats(5);
      setIntervalDuration(4);
      setLsdDuration(3);
      setRecoveryRepeats(4);
      setTargetTssMin(60);
      setTargetTssMax(80);
    }
  }, [workout, isOpen, ftp]);

  // 生成预览
  useEffect(() => {
    if (workoutType === 'intensity') {
      if (intensityMode === 'manual') {
        const config: IntensityWorkoutConfig = {
          intervalPower,
          numRepeats,
          intervalDuration: intervalDuration * 60,
          ftp,
        };
        const result = buildIntensityWorkout(config);
        setPreview({
          description: result.description,
          moving_time: result.moving_time,
          estimatedTss: result.estimated_tss || 0,
        });
        setName(result.name);
      } else {
        // 智能模式
        const result = buildSmartIntensityWorkout({
          targetPower: smartPower,
          targetTssMin,
          targetTssMax,
          ftp,
        });
        setPreview({
          description: result.description,
          moving_time: result.moving_time,
          estimatedTss: result.estimated_tss || 0,
        });
        setName(result.name);
      }
    } else if (workoutType === 'recovery') {
      const result = buildZ2RecoveryWorkout(ftp, recoveryRepeats);
      setPreview({
        description: result.description,
        moving_time: result.moving_time,
        estimatedTss: result.estimated_tss || 0,
      });
      setName(result.name);
    } else if (workoutType === 'LSD') {
      const result = buildLSDWorkout({ duration: lsdDuration * 3600, ftp });
      setPreview({
        description: result.description,
        moving_time: result.moving_time,
        estimatedTss: result.estimated_tss || 0,
      });
      setName(result.name);
    }
  }, [workoutType, intensityMode, intervalPower, numRepeats, intervalDuration, smartPower, targetTssMin, targetTssMax, recoveryRepeats, lsdDuration, ftp]);

  const handleSave = () => {
    if (!preview || !date) return;

    const isNew = !workout || workout.id.startsWith('new_');
    const workoutId = isNew ? `workout_${Date.now()}_${Math.random().toString(36).slice(2, 6)}` : workout.id;

    const newWorkout: PlannedWorkout = {
      id: workoutId,
      start_date_local: date,
      name,
      moving_time: preview.moving_time,
      icu_training_load: preview.estimatedTss,
      description: preview.description,
      workout_type: workoutType,
      external_id: workout?.external_id,
    };

    onSave(newWorkout);
    onClose();
  };

  const handleDelete = () => {
    if (workout?.id && onDelete) {
      if (confirm('确定要删除这个训练计划吗？')) {
        onDelete(workout.id);
        onClose();
      }
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center" onClick={onClose}>
      <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" />
      <div
        className="relative w-full max-w-lg bg-white dark:bg-[#1f2028] rounded-t-3xl shadow-2xl max-h-[85vh] flex flex-col overflow-hidden"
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
          <h3 className="text-base font-bold text-gray-900 dark:text-white mb-4">
            {!workout || workout.id.startsWith('new_') ? '新建训练' : `编辑训练 · ${date}`}
          </h3>

          {/* 日期选择 */}
          <div className="mb-4">
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
              日期
            </label>
            <input
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-[#2a2b35] text-gray-900 dark:text-white"
            />
          </div>

          {/* 训练类型选择 */}
          <div className="mb-4">
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
              训练类型
            </label>
            <div className="flex gap-2">
              {(Object.keys(WORKOUT_TYPE_CONFIG) as WorkoutType[]).map(type => {
                const config = WORKOUT_TYPE_CONFIG[type];
                return (
                  <button
                    key={type}
                    onClick={() => setWorkoutType(type)}
                    className={`flex-1 flex items-center justify-center gap-1.5 py-2 rounded-lg border transition-colors ${
                      workoutType === type
                        ? 'border-purple-300 dark:border-purple-700 bg-purple-50 dark:bg-purple-900/20'
                        : 'border-gray-200 dark:border-gray-700 hover:border-gray-300'
                    }`}
                  >
                    <span className={config.color}>{config.icon}</span>
                    <span className="text-sm font-medium text-gray-900 dark:text-white">{config.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 强度课参数 */}
          {workoutType === 'intensity' && (
            <div className="space-y-4 mb-4 p-3 bg-gray-50 dark:bg-gray-800/50 rounded-lg">
              {/* 模式切换 */}
              <div className="flex gap-2">
                <button
                  onClick={() => setIntensityMode('manual')}
                  className={`flex-1 py-1.5 text-xs font-medium rounded-lg transition-colors ${
                    intensityMode === 'manual'
                      ? 'bg-purple-100 dark:bg-purple-900/40 text-purple-700 dark:text-purple-300'
                      : 'bg-gray-100 dark:bg-gray-700 text-gray-500'
                  }`}
                >
                  手动模式
                </button>
                <button
                  onClick={() => setIntensityMode('smart')}
                  className={`flex-1 py-1.5 text-xs font-medium rounded-lg transition-colors flex items-center justify-center gap-1 ${
                    intensityMode === 'smart'
                      ? 'bg-purple-100 dark:bg-purple-900/40 text-purple-700 dark:text-purple-300'
                      : 'bg-gray-100 dark:bg-gray-700 text-gray-500'
                  }`}
                >
                  <Wand2 size={12} />
                  智能模式
                </button>
              </div>

              {intensityMode === 'manual' ? (
                <>
                  <div>
                    <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                      目标功率：{intervalPower}W
                    </label>
                    <input
                      type="range"
                      min={Math.round(ftp * 0.9 / 5) * 5}
                      max={Math.round(ftp * 1.5 / 5) * 5}
                      step={5}
                      value={intervalPower}
                      onChange={(e) => setIntervalPower(parseInt(e.target.value, 10))}
                      className="w-full accent-purple-500"
                    />
                    <div className="flex justify-between text-xs text-gray-500 mt-1">
                      <span>{Math.round(ftp * 0.9 / 5) * 5}W</span>
                      <span>{Math.round(ftp * 1.5 / 5) * 5}W</span>
                    </div>
                  </div>

                  <div>
                    <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                      组数：{numRepeats} 组
                    </label>
                    <input
                      type="range"
                      min={3}
                      max={10}
                      value={numRepeats}
                      onChange={(e) => setNumRepeats(parseInt(e.target.value, 10))}
                      className="w-full accent-purple-500"
                    />
                  </div>

                  <div>
                    <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                      每组时长：{intervalDuration}min
                    </label>
                    <input
                      type="range"
                      min={1}
                      max={30}
                      value={intervalDuration}
                      onChange={(e) => setIntervalDuration(parseInt(e.target.value, 10))}
                      className="w-full accent-purple-500"
                    />
                  </div>
                </>
              ) : (
                <>
                  <div>
                    <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                      目标功率：{smartPower}W
                    </label>
                    <input
                      type="range"
                      min={Math.round(ftp * 0.9 / 5) * 5}
                      max={Math.round(ftp * 1.5 / 5) * 5}
                      step={5}
                      value={smartPower}
                      onChange={(e) => setSmartPower(parseInt(e.target.value, 10))}
                      className="w-full accent-purple-500"
                    />
                    <div className="flex justify-between text-xs text-gray-500 mt-1">
                      <span>{Math.round(ftp * 0.9 / 5) * 5}W</span>
                      <span>{Math.round(ftp * 1.5 / 5) * 5}W</span>
                    </div>
                  </div>

                  <div>
                    <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                      目标 TSS：{targetTssMin} - {targetTssMax}
                    </label>
                    <div className="flex gap-2 items-center">
                      <input
                        type="range"
                        min={30}
                        max={100}
                        step={5}
                        value={targetTssMin}
                        onChange={(e) => {
                          const val = parseInt(e.target.value, 10);
                          setTargetTssMin(val);
                          if (targetTssMax < val + 10) setTargetTssMax(val + 10);
                        }}
                        className="flex-1 accent-purple-500"
                      />
                    </div>
                    <div className="flex justify-between text-xs text-gray-500 mt-1">
                      <span>30</span>
                      <span>100</span>
                    </div>
                  </div>

                  <div className="p-2 bg-purple-50 dark:bg-purple-900/20 rounded text-xs text-gray-600 dark:text-gray-400">
                    <p>智能模式会自动计算组数和每组时长，使总时长约为 1 小时</p>
                  </div>
                </>
              )}
            </div>
          )}

          {/* Z2 恢复课参数 */}
          {workoutType === 'recovery' && (
            <div className="mb-4 p-3 bg-gray-50 dark:bg-gray-800/50 rounded-lg">
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                组数：{recoveryRepeats} 组（约 {20 + recoveryRepeats * 10}min）
              </label>
              <input
                type="range"
                min={1}
                max={8}
                value={recoveryRepeats}
                onChange={(e) => setRecoveryRepeats(parseInt(e.target.value, 10))}
                className="w-full accent-purple-500"
              />
              <div className="flex justify-between text-xs text-gray-500 mt-1">
                <span>1组 (~30min)</span>
                <span>8组 (~100min)</span>
              </div>
              <p className="text-xs text-gray-400 mt-2">
                功率自动按 FTP {ftp}W 比例调整（Z2区间）
              </p>
            </div>
          )}

          {/* LSD 参数 */}
          {workoutType === 'LSD' && (
            <div className="mb-4 p-3 bg-gray-50 dark:bg-gray-800/50 rounded-lg">
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                时长：{lsdDuration}h
              </label>
              <input
                type="range"
                min={2}
                max={5}
                step={0.5}
                value={lsdDuration}
                onChange={(e) => setLsdDuration(parseFloat(e.target.value))}
                className="w-full accent-purple-500"
              />
              <div className="flex justify-between text-xs text-gray-500 mt-1">
                <span>2h</span>
                <span>5h</span>
              </div>
            </div>
          )}

          {/* 预览 */}
          {preview && (
            <div className="mb-4">
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                训练预览
              </label>
              <div className="p-3 bg-gray-50 dark:bg-gray-800/50 rounded-lg">
                <div className="flex justify-between text-sm mb-2">
                  <span className="text-gray-600 dark:text-gray-400">总时长</span>
                  <span className="font-medium text-gray-900 dark:text-white">
                    {Math.floor(preview.moving_time / 60)}min
                  </span>
                </div>
                <div className="flex justify-between text-sm mb-2">
                  <span className="text-gray-600 dark:text-gray-400">预估 TSS</span>
                  <span className="font-medium text-gray-900 dark:text-white">{preview.estimatedTss}</span>
                </div>
                <pre className="text-xs text-gray-600 dark:text-gray-400 whitespace-pre-wrap font-mono mt-2">
                  {preview.description}
                </pre>
              </div>
            </div>
          )}

          {/* 操作按钮 */}
          <div className="flex gap-2 mt-6">
            {workout && onDelete && (
              <button
                onClick={handleDelete}
                className="flex items-center justify-center gap-1.5 px-4 py-2.5 bg-red-100 dark:bg-red-900/30 hover:bg-red-200 dark:hover:bg-red-900/50 text-red-600 dark:text-red-400 rounded-lg font-medium transition-colors"
              >
                <Trash2 size={16} />
                删除
              </button>
            )}
            <button
              onClick={handleSave}
              className="flex-1 flex items-center justify-center gap-2 px-4 py-2.5 bg-purple-600 hover:bg-purple-700 text-white rounded-lg font-medium transition-colors"
            >
              <Save size={18} />
              保存
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}