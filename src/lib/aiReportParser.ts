import type { PlannedWorkout } from '../types/intervals';
import { buildWorkoutByType, type IntensityWorkoutConfig, type LSDWorkoutConfig } from './workoutBuilder';
import { getActivitiesFromDB } from './db';

/**
 * 从 AI Report 解析出的训练建议
 */
export interface WorkoutSuggestion {
  date: string;              // YYYY-MM-DD
  type: 'intensity' | 'recovery' | 'LSD';
  intervalPower?: number;    // 强度课：间歇功率
  numRepeats?: number;       // 强度课：组数
  intervalDuration?: number; // 强度课：每组时长 (秒)
  moving_time?: number;      // 总时长 (秒)
  notes?: string;            // 备注
}

/**
 * 解析时长字符串为秒数
 * 支持格式：60min, 1h, 1h30min, 4min, 90s
 */
function parseDuration(str: string): number | null {
  const s = str.trim().toLowerCase();

  // 纯数字（假设为分钟）
  const numMatch = s.match(/^(\d+)$/);
  if (numMatch) {
    return parseInt(numMatch[1], 10) * 60;
  }

  // Xh Ymin 格式
  const hourMinMatch = s.match(/(\d+)\s*h(?:\s*(\d+)\s*min)?/);
  if (hourMinMatch) {
    const hours = parseInt(hourMinMatch[1], 10);
    const mins = hourMinMatch[2] ? parseInt(hourMinMatch[2], 10) : 0;
    return hours * 3600 + mins * 60;
  }

  // Xmin 格式
  const minMatch = s.match(/(\d+)\s*min/);
  if (minMatch) {
    return parseInt(minMatch[1], 10) * 60;
  }

  // Xs 格式
  const secMatch = s.match(/(\d+)\s*s(?:ec)?/);
  if (secMatch) {
    return parseInt(secMatch[1], 10);
  }

  return null;
}

/**
 * 解析功率值
 * 支持格式：320W, 320w, 320
 */
function parsePower(str: string): number | null {
  const match = str.match(/(\d+)\s*w(?:att)?/i);
  if (match) {
    return parseInt(match[1], 10);
  }
  // 纯数字，假设为瓦特
  const numMatch = str.match(/^(\d{2,4})$/);
  if (numMatch) {
    return parseInt(numMatch[1], 10);
  }
  return null;
}

/**
 * 解析训练类型
 */
function parseWorkoutType(str: string): 'intensity' | 'recovery' | 'LSD' | null {
  const s = str.toLowerCase();
  if (s.includes('强度') || s.includes('间歇') || s.includes('interval')) {
    return 'intensity';
  }
  if (s.includes('恢复') || s.includes('recovery') || s.includes('z2')) {
    return 'recovery';
  }
  if (s.includes('lsd') || s.includes('长距离') || s.includes('耐力') || s.includes('endurance')) {
    return 'LSD';
  }
  return null;
}

/**
 * 从 Markdown 表格行解析训练建议
 * 预期格式：| MM/DD | 训练类型 | 功率 | 组数 | 每组时长 | 总时长 | 备注 |
 */
function parseTableRow(row: string, year: number = new Date().getFullYear()): WorkoutSuggestion | null {
  const cells = row.split('|').map(c => c.trim()).filter(Boolean);
  if (cells.length < 2) return null;

  const [dateCell, typeCell, powerCell, repeatsCell, durationCell, totalDurationCell, notesCell] = cells;

  // 解析日期
  const dateMatch = dateCell.match(/(\d{1,2})\/(\d{1,2})/);
  if (!dateMatch) return null;
  const month = parseInt(dateMatch[1], 10);
  const day = parseInt(dateMatch[2], 10);
  const date = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;

  // 解析类型
  const type = parseWorkoutType(typeCell);
  if (!type) return null;

  const suggestion: WorkoutSuggestion = { date, type };

  // 强度课：解析功率、组数、时长
  if (type === 'intensity') {
    suggestion.intervalPower = parsePower(powerCell) ?? undefined;
    suggestion.numRepeats = repeatsCell ? parseInt(repeatsCell, 10) : undefined;

    if (durationCell) {
      const dur = parseDuration(durationCell);
      if (dur) suggestion.intervalDuration = dur;
    }
  }

  // 总时长
  if (totalDurationCell) {
    const totalDur = parseDuration(totalDurationCell);
    if (totalDur) suggestion.moving_time = totalDur;
  }

  // 备注
  if (notesCell) {
    suggestion.notes = notesCell;
  }

  return suggestion;
}

/**
 * 从文本中解析训练建议
 * 支持 Markdown 表格格式和列表格式
 */
export function parseWorkoutSuggestionsFromReport(report: string): WorkoutSuggestion[] {
  const suggestions: WorkoutSuggestion[] = [];
  const currentYear = new Date().getFullYear();

  const lines = report.split('\n');

  for (const line of lines) {
    // 跳过空行和表头分隔符
    if (!line.trim() || line.match(/^\s*[\|: -]+\s*$/)) continue;

    // 表格行格式
    if (line.includes('|')) {
      const suggestion = parseTableRow(line, currentYear);
      if (suggestion) {
        suggestions.push(suggestion);
      }
      continue;
    }

    // 列表格式：- 04/07 (一) 强度课：间歇功率 320W × 5 组 × 4min
    const listMatch = line.match(/-\s*(\d{1,2}\/\d{1,2})\s*(?:\([^)]+\))?\s*(强度课|恢复课|LSD)/);
    if (listMatch) {
      const dateMatch = listMatch[1].match(/(\d{1,2})\/(\d{1,2})/);
      if (dateMatch) {
        const month = parseInt(dateMatch[1], 10);
        const day = parseInt(dateMatch[2], 10);
        const date = `${currentYear}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
        const type = parseWorkoutType(listMatch[2]);

        if (type) {
          const suggestion: WorkoutSuggestion = { date, type };

          // 尝试提取强度课参数
          if (type === 'intensity') {
            const powerMatch = line.match(/(\d+)\s*[wW]/);
            const repeatsMatch = line.match(/(\d+)\s*组/);
            const durMatch = line.match(/(\d+)\s*min/);

            if (powerMatch) suggestion.intervalPower = parseInt(powerMatch[1], 10);
            if (repeatsMatch) suggestion.numRepeats = parseInt(repeatsMatch[1], 10);
            if (durMatch) suggestion.intervalDuration = parseInt(durMatch[1], 10) * 60;
          }

          suggestions.push(suggestion);
        }
      }
    }
  }

  return suggestions;
}

/**
 * 将训练建议转换为 PlannedWorkout 对象
 */
export async function suggestionToPlannedWorkout(
  suggestion: WorkoutSuggestion,
  ftp?: number
): Promise<PlannedWorkout | null> {
  const { date, type, intervalPower, numRepeats, intervalDuration, moving_time, notes } = suggestion;

  // 构建训练
  let result;

  if (type === 'intensity') {
    const config: IntensityWorkoutConfig = {
      intervalPower: intervalPower || Math.round((ftp || 280) * 1.1),
      numRepeats: numRepeats || 5,
      intervalDuration: intervalDuration || 240, // 默认 4min
      ftp,
    };
    result = buildWorkoutByType('intensity', { intensityConfig: config });
  } else if (type === 'recovery') {
    // 搜索最近的恢复课活动作为模板
    const activities = await getActivitiesFromDB(50);
    const recoveryActivity = activities.find(a =>
      a.name?.toLowerCase().includes('recovery') ||
      a.name?.includes('恢复') ||
      a.name?.includes('Z2')
    );

    result = buildWorkoutByType('recovery', { recoverySource: recoveryActivity });
  } else if (type === 'LSD') {
    const config: LSDWorkoutConfig = {
      duration: moving_time || 10800, // 默认 3h
    };
    result = buildWorkoutByType('LSD', { lsdConfig: config });
  }

  if (!result) return null;

  const workout: PlannedWorkout = {
    id: `temp_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    start_date_local: date,
    name: result.name,
    moving_time: result.moving_time,
    icu_training_load: result.estimated_tss ?? null,
    description: notes ? `${result.description}\n\n${notes}` : result.description,
    workout_type: type,
  };

  return workout;
}

/**
 * 批量转换训练建议
 */
export async function suggestionsToPlannedWorkouts(
  suggestions: WorkoutSuggestion[],
  ftp?: number
): Promise<PlannedWorkout[]> {
  const workouts: PlannedWorkout[] = [];

  for (const suggestion of suggestions) {
    const workout = await suggestionToPlannedWorkout(suggestion, ftp);
    if (workout) {
      workouts.push(workout);
    }
  }

  return workouts;
}