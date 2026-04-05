import type { PlannedWorkout, ActivityDBRecord } from '../types/intervals';

const PHASE_LABEL_MAP: Record<string, string> = {
  build1: '基础强度',
  build2: '递增强度',
  build3: '峰值强度',
  recovery: '恢复',
};

const PHASE_DEFINITION: Record<string, string> = {
  build1: '基础强度周：第1周，强度递增起点，间歇强度适中',
  build2: '递增强度周：第2周，强度较上周提升10-15%',
  build3: '峰值强度周：第3周，强度达到周期峰值',
  recovery: '恢复周：第4周，低强度恢复，为下一周期做准备',
};

export function parseWorkoutDescription(description: string | null): string {
  if (!description || !description.trim()) return '';
  const lines = description.split('\n');
  const blocks: string[] = [];
  let currentRepeat = 0;
  let currentSegments: string[] = [];
  const flushBlock = () => {
    if (currentSegments.length === 0) return;
    if (currentRepeat > 1) {
      blocks.push(currentRepeat + 'x [' + currentSegments.join(' + ') + ']');
    } else {
      blocks.push(...currentSegments);
    }
    currentSegments = [];
    currentRepeat = 0;
  };
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) { flushBlock(); continue; }
    const repeatMatch = line.match(/^(\d+)x$/);
    if (repeatMatch) { flushBlock(); currentRepeat = parseInt(repeatMatch[1], 10); continue; }
    const cleaned = line.replace(/^-\s*/, '').replace(/@\s*/g, '').trim();
    if (!cleaned) continue;
    const rampMatch = cleaned.match(/^([\dm]+(?:\d+s)?)\s+ramp\s+(\d+)w?-(\d+)w?$/i);
    if (rampMatch) { currentSegments.push(`${rampMatch[1]} ramp ${rampMatch[2]}→${rampMatch[3]}W`); continue; }
    const steadyMatch = cleaned.match(/^([\dm]+(?:\d+s)?)\s+(\d+)w$/i);
    if (steadyMatch) { currentSegments.push(`${steadyMatch[1]} @${steadyMatch[2]}W`); continue; }
    currentSegments.push(cleaned);
  }
  flushBlock();
  return blocks.join(' → ');
}

/** Parse YYYY-MM-DD to [year, month, day] without timezone ambiguity */
function parseDateParts(dateStr: string): [number, number, number] {
  const parts = dateStr.split('-');
  return [parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, parseInt(parts[2], 10)];
}

/** Format Date-like parts back to YYYY-MM-DD */
function formatDateStr(year: number, month: number, day: number): string {
  const y = String(year);
  const m = String(month + 1).padStart(2, '0');
  const d = String(day).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getMondayOfWeek(dateStr: string): string {
  const [y, m, d] = parseDateParts(dateStr);
  const date = new Date(y, m, d);
  const dow = date.getDay(); // 0=Sun
  const diff = dow === 0 ? -6 : 1 - dow;
  date.setDate(date.getDate() + diff);
  return formatDateStr(date.getFullYear(), date.getMonth(), date.getDate());
}

function getSundayOfWeek(mondayStr: string): string {
  const [y, m, d] = parseDateParts(mondayStr);
  const date = new Date(y, m, d + 6);
  return formatDateStr(date.getFullYear(), date.getMonth(), date.getDate());
}

function shiftWeek(mondayStr: string, weeks: number): string {
  const [y, m, d] = parseDateParts(mondayStr);
  const date = new Date(y, m, d + weeks * 7);
  return formatDateStr(date.getFullYear(), date.getMonth(), date.getDate());
}

function todayUTC8(): string {
  const now = new Date();
  const utc8 = new Date(now.getTime() + (now.getTimezoneOffset() + 480) * 60 * 1000);
  return formatDateStr(utc8.getFullYear(), utc8.getMonth(), utc8.getDate());
}

function fmtDur(seconds: number): string {
  const m = Math.floor(seconds / 60);
  if (m < 60) return m + 'min';
  const h = Math.floor(m / 60);
  const rm = m % 60;
  return rm > 0 ? `${h}h${rm}min` : `${h}h`;
}

function fmtDist(meters: number): string {
  return (meters / 1000).toFixed(1) + 'km';
}

function extractHighPowerIntervals(activity: ActivityDBRecord): string | null {
  if (!activity.icu_intervals || activity.icu_intervals.length === 0) return null;
  if (!activity.icu_ftp) return null;
  const threshold = activity.icu_ftp * 0.9;
  const highIntervals = activity.icu_intervals.filter(
    i => i.average_watts >= threshold && i.moving_time >= 120
  );
  if (highIntervals.length === 0) return null;
  const formatted = highIntervals.map(i => {
    const p: string[] = [fmtDur(i.moving_time), 'AP:' + Math.round(i.average_watts) + 'W'];
    if (i.weighted_average_watts) p.push('NP:' + Math.round(i.weighted_average_watts) + 'W');
    if (i.average_heartrate) p.push('HR:' + Math.round(i.average_heartrate) + 'bpm');
    return p.join(' ');
  });
  return '⚡ 高功率区间: ' + formatted.join(', ');
}

function formatActivityLine(activity: ActivityDBRecord): string {
  const parts: string[] = [
    activity.name,
    activity.moving_time ? fmtDur(activity.moving_time) : '',
    activity.distance ? fmtDist(activity.distance) : '',
    activity.icu_weighted_avg_watts ? 'NP:' + activity.icu_weighted_avg_watts + 'W' : '',
    activity.icu_average_watts ? 'AP:' + activity.icu_average_watts + 'W' : '',
    activity.average_heartrate ? 'HR:' + Math.round(activity.average_heartrate) + 'bpm' : '',
    activity.total_elevation_gain ? '↑' + Math.round(activity.total_elevation_gain) + 'm' : '',
    activity.icu_training_load ? 'TSS:' + activity.icu_training_load : '',
    activity.icu_intensity ? 'IF:' + activity.icu_intensity.toFixed(2) : '',
    activity.icu_efficiency_factor ? 'EF:' + activity.icu_efficiency_factor.toFixed(2) : '',
  ].filter(Boolean);
  let result = parts.join(' | ');
  const hp = extractHighPowerIntervals(activity);
  if (hp) result += '\n    ' + hp;
  return result;
}

function formatWorkoutLine(
  workout: PlannedWorkout,
  pairedActivity: ActivityDBRecord | null,
  isPast: boolean,
): string {
  const structure = parseWorkoutDescription(workout.description);
  const wp: string[] = [
    workout.name ?? '',
    workout.moving_time ? '计划:' + fmtDur(workout.moving_time) : '',
    workout.icu_training_load ? '计划TSS:' + workout.icu_training_load : '',
    structure ? '结构:' + structure : '',
  ].filter(Boolean);
  let line = wp.join(' | ');

  if (isPast) {
    if (pairedActivity) {
      const ap: string[] = [
        '✅',
        pairedActivity.moving_time ? fmtDur(pairedActivity.moving_time) : '',
        pairedActivity.icu_weighted_avg_watts ? 'NP:' + pairedActivity.icu_weighted_avg_watts + 'W' : '',
        pairedActivity.icu_average_watts ? 'AP:' + pairedActivity.icu_average_watts + 'W' : '',
        pairedActivity.average_heartrate ? 'HR:' + Math.round(pairedActivity.average_heartrate) + 'bpm' : '',
        pairedActivity.total_elevation_gain ? '↑' + Math.round(pairedActivity.total_elevation_gain) + 'm' : '',
        pairedActivity.icu_training_load ? 'TSS:' + pairedActivity.icu_training_load : '',
        pairedActivity.icu_intensity ? 'IF:' + pairedActivity.icu_intensity.toFixed(2) : '',
        pairedActivity.icu_efficiency_factor ? 'EF:' + pairedActivity.icu_efficiency_factor.toFixed(2) : '',
      ].filter(Boolean);
      line += '\n  → ' + ap.join(' | ');
      const hp = extractHighPowerIntervals(pairedActivity);
      if (hp) line += '\n    ' + hp;
    } else {
      line += ' (❌ 未完成)';
    }
  } else {
    line += ' (⏳ 待完成)';
  }
  return line;
}

interface WeekRange {
  monday: string;
  sunday: string;
  label: string;
}

export function buildFourWeekTrainingTable(
  workouts: PlannedWorkout[],
  activities: ActivityDBRecord[],
  weekPhases?: Map<string, string>,
): string {
  const today = todayUTC8();
  const thisMonday = getMondayOfWeek(today);

  // 固定展示4周：从本周开始
  const totalWeeks = 4;
  const weeks: WeekRange[] = [];

  for (let offset = 0; offset < totalWeeks; offset++) {
    const monday = shiftWeek(thisMonday, offset);
    const sunday = getSundayOfWeek(monday);
    let label: string;
    if (offset === 0) label = '本周';
    else if (offset === 1) label = '下周';
    else label = offset + '周后';
    weeks.push({ monday, sunday, label });
  }

  // 收集被workout配对的活动ID
  const pairedActivityIds = new Set<string>();
  for (const w of workouts) {
    if (w.paired_activity_id) pairedActivityIds.add(w.paired_activity_id);
  }

  // 收集未配对的活动（独立完成的训练）
  const unpairedActivityIds = new Set<string>();
  for (const a of activities) {
    if (!pairedActivityIds.has(a.id)) {
      unpairedActivityIds.add(a.id);
    }
  }

  const sections: string[] = [];
  let prospectiveWeekAdded = false;

  for (let weekIdx = 0; weekIdx < weeks.length; weekIdx++) {
    const week = weeks[weekIdx];

    // 该周的workouts
    const weekWorkouts = workouts.filter(w => {
      const d = w.start_date_local.split('T')[0];
      return d >= week.monday && d <= week.sunday;
    }).sort((a, b) => a.start_date_local.localeCompare(b.start_date_local));

    // 该周未配对的活动（独立训练）
    const weekUnpairedActivities = activities.filter(a => {
      const d = a.start_date_local.split('T')[0];
      return d >= week.monday && d <= week.sunday && unpairedActivityIds.has(a.id);
    }).sort((a, b) => a.start_date_local.localeCompare(b.start_date_local));

    // 收集该周所有日期
    const allDates = new Set<string>();
    for (const w of weekWorkouts) allDates.add(w.start_date_local.split('T')[0]);
    for (const a of weekUnpairedActivities) allDates.add(a.start_date_local.split('T')[0]);
    const sortedDates = Array.from(allDates).sort();

    const dayLines: string[] = [];
    for (const date of sortedDates) {
      const isPast = date < today;
      const dayWorkouts = weekWorkouts.filter(w => w.start_date_local.split('T')[0] === date);
      const dayActivities = weekUnpairedActivities.filter(a => a.start_date_local.split('T')[0] === date);

      for (const workout of dayWorkouts) {
        const paired = workout.paired_activity_id
          ? activities.find(a => a.id === workout.paired_activity_id) ?? null
          : null;
        dayLines.push(`  ${date} [训练] ${formatWorkoutLine(workout, paired, isPast)}`);
      }

      for (const act of dayActivities) {
        dayLines.push(`  ${date} [活动] ${formatActivityLine(act)}`);
      }
    }

    const phaseTag = weekPhases?.get(week.monday);
    const phaseLabel = phaseTag ? ` [${PHASE_LABEL_MAP[phaseTag] ?? phaseTag}]` : '';

    // 判断这是否是最后一周
    const isLastWeek = weekIdx === weeks.length - 1;

    if (isLastWeek) {
      // 检查最后一周是否有未配对的活动
      const hasUnpairedActivities = weekUnpairedActivities.length > 0;

      if (!hasUnpairedActivities && weekWorkouts.length > 0) {
        // 最后一周只有workout没有独立活动，这周就是前瞻周
        sections.push(`### 前瞻周 (周一~周日: ${week.monday} ~ ${week.sunday})${phaseLabel}\n` +
          dayLines.join('\n') + '\n  (请在下方建议中补充该周的训练安排)');
        prospectiveWeekAdded = true;
      } else if (!hasUnpairedActivities && weekWorkouts.length === 0) {
        // 最后一周既没有workout也没有活动，这周就是前瞻周
        sections.push(`### 前瞻周 (周一~周日: ${week.monday} ~ ${week.sunday})${phaseLabel}\n  (请在下方建议中给出该周的训练安排建议)`);
        prospectiveWeekAdded = true;
      } else {
        // 最后一周有独立活动，正常显示
        if (dayLines.length === 0) {
          sections.push(`### ${week.label} (周一~周日: ${week.monday} ~ ${week.sunday})${phaseLabel}\n  (无训练/活动)`);
        } else {
          sections.push(`### ${week.label} (周一~周日: ${week.monday} ~ ${week.sunday})${phaseLabel}\n` + dayLines.join('\n'));
        }
      }
    } else {
      // 非最后一周，正常显示
      if (dayLines.length === 0) {
        sections.push(`### ${week.label} (周一~周日: ${week.monday} ~ ${week.sunday})${phaseLabel}\n  (无训练/活动)`);
      } else {
        sections.push(`### ${week.label} (周一~周日: ${week.monday} ~ ${week.sunday})${phaseLabel}\n` + dayLines.join('\n'));
      }
    }
  }

  // 如果最后一周不是前瞻周，添加下一周作为前瞻周
  if (!prospectiveWeekAdded) {
    const lastWeek = weeks[weeks.length - 1];
    const nextMonday = shiftWeek(lastWeek.monday, 1);
    const nextSunday = getSundayOfWeek(nextMonday);
    const nextPhaseTag = weekPhases?.get(nextMonday);
    const nextPhaseLabel = nextPhaseTag ? ` [${PHASE_LABEL_MAP[nextPhaseTag] ?? nextPhaseTag}]` : '';
    sections.push(`### 前瞻周 (周一~周日: ${nextMonday} ~ ${nextSunday})${nextPhaseLabel}\n  (请在下方建议中给出该周的训练安排建议)`);
  }

  // Build phase definitions section
  let phaseDefSection = '';
  if (weekPhases && weekPhases.size > 0) {
    const usedPhases = new Set<string>();
    for (const [, phase] of weekPhases) usedPhases.add(phase);
    const defs = Array.from(usedPhases)
      .filter(p => PHASE_DEFINITION[p])
      .map(p => `- ${PHASE_LABEL_MAP[p]}：${PHASE_DEFINITION[p]}`);
    if (defs.length > 0) {
      phaseDefSection = '## 周期阶段定义\n' + defs.join('\n') + '\n\n';
    }
  }

  return '## 四周训练表\n\n' + phaseDefSection + sections.join('\n\n');
}