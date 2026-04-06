import type { PlannedWorkout } from '../types/intervals';
import { buildWorkoutByType, buildZ2RecoveryWorkout, buildLSDWorkout, buildSmartIntensityWorkout, type IntensityWorkoutConfig } from './workoutBuilder';

/**
 * 从 AI Report 解析出的训练建议
 */
export interface WorkoutSuggestion {
  date: string;              // YYYY-MM-DD
  type: 'intensity' | 'recovery' | 'LSD';
  intervalPower?: number;    // 强度课：间歇功率
  numRepeats?: number;       // 强度课：组数
  intervalDuration?: number; // 强度课：每组时长 (秒)
  targetTssMin?: number;     // 智能模式：目标TSS下限
  targetTssMax?: number;     // 智能模式：目标TSS上限
  moving_time?: number;      // 总时长 (秒)
  notes?: string;            // 备注
}

/**
 * 计算前瞻周日期范围
 * 返回 { monday, sunday } 格式为 YYYY-MM-DD
 */
export function getProspectiveWeekRange(): { monday: string; sunday: string } {
  const now = new Date();
  // 获取 UTC+8 时间
  const utc8 = new Date(now.getTime() + (now.getTimezoneOffset() + 480) * 60 * 1000);
  const today = new Date(utc8.getFullYear(), utc8.getMonth(), utc8.getDate());

  // 获取本周一
  const dow = today.getDay(); // 0=Sun
  const diffToMonday = dow === 0 ? -6 : 1 - dow;
  const thisMonday = new Date(today);
  thisMonday.setDate(today.getDate() + diffToMonday);

  // 下周一（前瞻周开始）
  const nextMonday = new Date(thisMonday);
  nextMonday.setDate(thisMonday.getDate() + 7);

  // 下周日（前瞻周结束）
  const nextSunday = new Date(nextMonday);
  nextSunday.setDate(nextMonday.getDate() + 6);

  const formatDate = (d: Date) => {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  };

  return {
    monday: formatDate(nextMonday),
    sunday: formatDate(nextSunday),
  };
}

/**
 * 将 {{D1}}-{{D7}} 格式映射到前瞻周实际日期
 */
export function mapDayCodeToDate(
  dayCode: string,
  prospectiveMonday: string,
): string {
  const match = dayCode.match(/^\{\{D(\d)\}\}$/i);
  if (!match) {
    // 不是 {{Dx}} 格式，返回原值
    return dayCode;
  }

  const dayOffset = parseInt(match[1], 10) - 1; // D1 -> 0, D2 -> 1, ...
  if (dayOffset < 0 || dayOffset > 6) {
    return dayCode;
  }

  // 解析前瞻周周一
  const [y, m, d] = prospectiveMonday.split('-').map(Number);
  const mondayDate = new Date(y, m - 1, d);

  // 计算目标日期
  const targetDate = new Date(mondayDate);
  targetDate.setDate(mondayDate.getDate() + dayOffset);

  const resultY = targetDate.getFullYear();
  const resultM = String(targetDate.getMonth() + 1).padStart(2, '0');
  const resultD = String(targetDate.getDate()).padStart(2, '0');
  return `${resultY}-${resultM}-${resultD}`;
}

/**
 * 将 {{Dx}} 映射为显示格式
 * @param inTable 是否在前瞻周训练建议表格中
 */
export function formatDayCodeForDisplay(
  dayCode: string,
  prospectiveMonday: string,
  inTable: boolean = false,
): string {
  const match = dayCode.match(/^\{\{D(\d)\}\}$/i);
  if (!match) {
    return dayCode;
  }

  const actualDate = mapDayCodeToDate(dayCode, prospectiveMonday);
  const [y, m, d] = actualDate.split('-').map(Number);
  const date = new Date(y, m - 1, d);

  if (inTable) {
    // 表格中显示：月/日 (周几)
    const weekdays = ['日', '一', '二', '三', '四', '五', '六'];
    const weekday = weekdays[date.getDay()];
    return `${m}/${d} (${weekday})`;
  } else {
    // 正文显示：月/日
    return `${m}/${d}`;
  }
}

/**
 * 校正日期到前瞻周范围内
 * 如果日期超出前瞻周范围，将其映射到最接近的有效日期
 */
export function correctDateToProspectiveWeek(
  date: string,
  prospectiveMonday: string,
  prospectiveSunday: string,
): string {
  if (date >= prospectiveMonday && date <= prospectiveSunday) {
    return date; // 日期正确，无需校正
  }

  // 解析日期
  const [y, m, d] = date.split('-').map(Number);
  const parsedDate = new Date(y, m - 1, d);

  // 解析前瞻周范围
  const [my, mm, md] = prospectiveMonday.split('-').map(Number);
  const mondayDate = new Date(my, mm - 1, md);
  const [sy, sm, sd] = prospectiveSunday.split('-').map(Number);
  const sundayDate = new Date(sy, sm - 1, sd);

  // 计算原始日期是周几（0=周日, 1=周一...）
  const dayOfWeek = parsedDate.getDay();
  // 调整：周日算作第7天
  const adjustedDayOfWeek = dayOfWeek === 0 ? 7 : dayOfWeek;

  // 计算正确的日期：前瞻周周一 + (周几 - 1)
  const correctedDate = new Date(mondayDate);
  correctedDate.setDate(mondayDate.getDate() + adjustedDayOfWeek - 1);

  // 确保在范围内
  if (correctedDate < mondayDate) {
    return prospectiveMonday;
  }
  if (correctedDate > sundayDate) {
    return prospectiveSunday;
  }

  const resultY = correctedDate.getFullYear();
  const resultM = String(correctedDate.getMonth() + 1).padStart(2, '0');
  const resultD = String(correctedDate.getDate()).padStart(2, '0');
  return `${resultY}-${resultM}-${resultD}`;
}

/**
 * 尝试解析 JSON 格式的结构化报告
 */
function parseStructuredJsonReport(report: string): any[] | null {
  try {
    const json = JSON.parse(report);
    if (json && json.sections && Array.isArray(json.sections)) {
      return json.sections;
    }
  } catch {
    // 不是 JSON 格式
  }
  return null;
}

/**
 * 从结构化 JSON 的 table section 中提取训练建议
 */
function extractFromJsonTable(
  section: { heading?: string; data?: { columns?: string[]; rows?: any[][] } },
  prospectiveMonday?: string,
): WorkoutSuggestion[] {
  if (!section.data?.rows) return [];

  const suggestions: WorkoutSuggestion[] = [];
  const currentYear = new Date().getFullYear();

  const columns = section.data.columns || [];
  const hasTssColumn = columns.some(c => String(c).includes('TSS') || String(c).includes('tss'));

  for (const row of section.data.rows) {
    if (!row || row.length < 2) continue;

    let date = '';
    const dateCell = String(row[0]).trim();

    // 检查 {{Dx}} 格式
    const dayCodeMatch = dateCell.match(/^\{\{D(\d)\}\}$/i);
    if (dayCodeMatch && prospectiveMonday) {
      date = mapDayCodeToDate(dateCell, prospectiveMonday);
    } else {
      // 尝试解析 MM/DD 格式
      const dateMatch = dateCell.match(/(\d{1,2})\/(\d{1,2})/);
      if (dateMatch) {
        const month = parseInt(dateMatch[1], 10);
        const day = parseInt(dateMatch[2], 10);
        date = `${currentYear}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      } else {
        continue;
      }
    }

    // 解析类型
    const typeCell = String(row[1] || '');
    const typeStr = typeCell.toLowerCase();
    let type: 'intensity' | 'recovery' | 'LSD' | null = null;

    if (typeStr.includes('强度') || typeStr.includes('间歇') || typeStr.includes('interval')) {
      type = 'intensity';
    } else if (typeStr.includes('恢复') || typeStr.includes('recovery') || typeStr.includes('休息')) {
      type = 'recovery';
    } else if (typeStr.includes('lsd') || typeStr.includes('耐力') || typeStr.includes('endurance')) {
      type = 'LSD';
    }

    if (!type) continue;

    // 跳过休息日
    if (typeStr.includes('休息')) continue;

    const suggestion: WorkoutSuggestion = { date, type };

    // 根据列格式解析
    if (hasTssColumn) {
      // 新格式: ["日期", "训练类型", "间歇功率(W)", "目标TSS", "组数", "每组时长", "总时长", "备注"]
      const powerCell = row[2];
      const tssCell = row[3];
      const repeatsCell = row[4];
      const durationCell = row[5];
      const totalDurationCell = row[6];
      const notesCell = row[7];

      // 强度课参数
      if (type === 'intensity') {
        if (powerCell && powerCell !== '-' && powerCell !== '自动') {
          const powerMatch = String(powerCell).match(/(\d+)/);
          if (powerMatch) suggestion.intervalPower = parseInt(powerMatch[1], 10);
        }
        // 解析目标TSS
        if (tssCell && tssCell !== '-' && tssCell !== '自动') {
          const tssStr = String(tssCell);
          const tssRangeMatch = tssStr.match(/(\d+)\s*[-~]\s*(\d+)/);
          if (tssRangeMatch) {
            suggestion.targetTssMin = parseInt(tssRangeMatch[1], 10);
            suggestion.targetTssMax = parseInt(tssRangeMatch[2], 10);
          } else {
            const tssMatch = tssStr.match(/(\d+)/);
            if (tssMatch) {
              const tss = parseInt(tssMatch[1], 10);
              suggestion.targetTssMin = tss - 5;
              suggestion.targetTssMax = tss + 5;
            }
          }
        }
        if (repeatsCell && repeatsCell !== '-' && repeatsCell !== '自动') {
          const repeatsMatch = String(repeatsCell).match(/(\d+)/);
          if (repeatsMatch) suggestion.numRepeats = parseInt(repeatsMatch[1], 10);
        }
        if (durationCell && durationCell !== '-' && durationCell !== '自动') {
          const durMatch = String(durationCell).match(/(\d+)/);
          if (durMatch) suggestion.intervalDuration = parseInt(durMatch[1], 10) * 60;
        }
      }

      // 总时长
      if (totalDurationCell && totalDurationCell !== '-') {
        const durStr = String(totalDurationCell);
        const minMatch = durStr.match(/(\d+)\s*min/i);
        const hourMatch = durStr.match(/(\d+)\s*h/i);
        if (hourMatch) {
          suggestion.moving_time = parseInt(hourMatch[1], 10) * 3600;
        } else if (minMatch) {
          suggestion.moving_time = parseInt(minMatch[1], 10) * 60;
        }
      }

      // 备注
      if (notesCell && notesCell !== '-') {
        suggestion.notes = String(notesCell);
      }
    } else {
      // 旧格式: ["日期", "训练类型", "间歇功率(W)", "组数", "每组时长", "总时长", "备注"]
      const powerCell = row[2];
      const repeatsCell = row[3];
      const durationCell = row[4];
      const totalDurationCell = row[5];
      const notesCell = row[6];

      if (type === 'intensity') {
        if (powerCell && powerCell !== '-') {
          const powerMatch = String(powerCell).match(/(\d+)/);
          if (powerMatch) suggestion.intervalPower = parseInt(powerMatch[1], 10);
        }
        if (repeatsCell && repeatsCell !== '-') {
          const repeatsMatch = String(repeatsCell).match(/(\d+)/);
          if (repeatsMatch) suggestion.numRepeats = parseInt(repeatsMatch[1], 10);
        }
        if (durationCell && durationCell !== '-') {
          const durMatch = String(durationCell).match(/(\d+)/);
          if (durMatch) suggestion.intervalDuration = parseInt(durMatch[1], 10) * 60;
        }
      }

      if (totalDurationCell && totalDurationCell !== '-') {
        const durStr = String(totalDurationCell);
        const minMatch = durStr.match(/(\d+)\s*min/i);
        const hourMatch = durStr.match(/(\d+)\s*h/i);
        if (hourMatch) {
          suggestion.moving_time = parseInt(hourMatch[1], 10) * 3600;
        } else if (minMatch) {
          suggestion.moving_time = parseInt(minMatch[1], 10) * 60;
        }
      }

      if (notesCell && notesCell !== '-') {
        const notesStr = String(notesCell);
        suggestion.notes = notesStr;

        // 从备注中提取目标TSS
        const tssRangeMatch = notesStr.match(/(?:目标)?TSS\s*(\d+)\s*[-~]\s*(\d+)/i);
        if (tssRangeMatch) {
          suggestion.targetTssMin = parseInt(tssRangeMatch[1], 10);
          suggestion.targetTssMax = parseInt(tssRangeMatch[2], 10);
        } else {
          const tssMatch = notesStr.match(/(?:目标)?TSS\s*(\d+)/i);
          if (tssMatch) {
            const tss = parseInt(tssMatch[1], 10);
            suggestion.targetTssMin = tss - 5;
            suggestion.targetTssMax = tss + 5;
          }
        }
      }
    }

    suggestions.push(suggestion);
  }

  return suggestions;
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
 * 支持多种列顺序，通过列名识别
 */
function parseTableRow(
  row: string,
  year: number = new Date().getFullYear(),
  prospectiveMonday?: string,
): WorkoutSuggestion | null {
  const cells = row.split('|').map(c => c.trim()).filter(Boolean);
  if (cells.length < 2) return null;

  // 跳过表头分隔符行（如 |---|---|）
  if (cells.every(c => /^[-:]+$/.test(c))) return null;

  // 第一列通常是日期
  const dateCell = cells[0];

  // 跳过表头行
  if (dateCell.includes('日期') || dateCell.toLowerCase().includes('date')) return null;

  let date = '';
  // 检查 {{Dx}} 格式
  const dayCodeMatch = dateCell.match(/^\{\{D(\d)\}\}$/i);
  if (dayCodeMatch && prospectiveMonday) {
    date = mapDayCodeToDate(dateCell, prospectiveMonday);
  } else {
    // 尝试解析其他日期格式
    let dateMatch = dateCell.match(/(\d{1,2})\/(\d{1,2})/);
    if (!dateMatch) {
      // 尝试 YYYY-MM-DD 格式
      dateMatch = dateCell.match(/(\d{4})-(\d{1,2})-(\d{1,2})/);
      if (dateMatch) {
        const y = parseInt(dateMatch[1], 10);
        const m = parseInt(dateMatch[2], 10);
        const d = parseInt(dateMatch[3], 10);
        date = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
        return parseTableRowCells(cells.slice(1), date, year);
      }
      // 尝试 MM-DD 格式
      dateMatch = dateCell.match(/(\d{1,2})-(\d{1,2})/);
      if (dateMatch) {
        const m = parseInt(dateMatch[1], 10);
        const d = parseInt(dateMatch[2], 10);
        date = `${year}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
        return parseTableRowCells(cells.slice(1), date, year);
      }
      return null;
    }

    const month = parseInt(dateMatch[1], 10);
    const day = parseInt(dateMatch[2], 10);
    date = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  }

  return parseTableRowCells(cells.slice(1), date, year);
}

/**
 * 解析表格行的其他列
 */
function parseTableRowCells(
  cells: string[],
  date: string,
  _year: number
): WorkoutSuggestion | null {
  // 遍历所有列，识别训练类型
  let type: 'intensity' | 'recovery' | 'LSD' | null = null;
  let intervalPower: number | undefined;
  let numRepeats: number | undefined;
  let intervalDuration: number | undefined;
  let moving_time: number | undefined;
  let notes: string | undefined;

  for (const cell of cells) {
    const lowerCell = cell.toLowerCase();

    // 识别训练类型
    if (!type) {
      if (lowerCell.includes('强度') || lowerCell.includes('间歇') || lowerCell.includes('interval')) {
        type = 'intensity';
      } else if (lowerCell.includes('恢复') || lowerCell.includes('recovery')) {
        type = 'recovery';
      } else if (lowerCell.includes('lsd') || lowerCell.includes('长距离') || lowerCell.includes('耐力') || lowerCell.includes('endurance')) {
        type = 'LSD';
      }
    }

    // 解析功率
    const powerMatch = cell.match(/(\d{2,4})\s*[wW]/);
    if (powerMatch && !intervalPower) {
      intervalPower = parseInt(powerMatch[1], 10);
    }

    // 解析组数
    const repeatsMatch = cell.match(/(\d+)\s*组/);
    if (repeatsMatch && !numRepeats) {
      numRepeats = parseInt(repeatsMatch[1], 10);
    }
    // 也可能是纯数字
    if (!repeatsMatch && /^\d{1,2}$/.test(cell) && !intervalPower) {
      const num = parseInt(cell, 10);
      if (num >= 1 && num <= 15) {
        numRepeats = num;
      }
    }

    // 解析时长
    const durMatch = cell.match(/(\d+)\s*(min|分钟|h|小时)/i);
    if (durMatch) {
      const val = parseInt(durMatch[1], 10);
      if (durMatch[2].toLowerCase() === 'h' || durMatch[2] === '小时') {
        if (!moving_time) moving_time = val * 3600;
      } else {
        // 如果已经有组数，这可能是每组时长
        if (numRepeats && !intervalDuration) {
          intervalDuration = val * 60;
        } else if (!moving_time) {
          moving_time = val * 60;
        }
      }
    }

    // 备注列：非数字、非类型的文本
    if (cell.length > 3 && !cell.match(/^\d/) && !cell.match(/[wW组minh]/) && !lowerCell.includes('强度') && !lowerCell.includes('恢复') && !lowerCell.includes('lsd')) {
      if (!notes) notes = cell;
    }
  }

  if (!type) return null;

  const suggestion: WorkoutSuggestion = { date, type };

  if (type === 'intensity') {
    suggestion.intervalPower = intervalPower;
    suggestion.numRepeats = numRepeats;
    suggestion.intervalDuration = intervalDuration;
  }

  if (moving_time) suggestion.moving_time = moving_time;
  if (notes) {
    suggestion.notes = notes;

    // 从备注中提取目标TSS
    const tssRangeMatch = notes.match(/(?:目标)?TSS\s*(\d+)\s*[-~]\s*(\d+)/i);
    if (tssRangeMatch) {
      suggestion.targetTssMin = parseInt(tssRangeMatch[1], 10);
      suggestion.targetTssMax = parseInt(tssRangeMatch[2], 10);
    } else {
      const tssMatch = notes.match(/(?:目标)?TSS\s*(\d+)/i);
      if (tssMatch) {
        const tss = parseInt(tssMatch[1], 10);
        suggestion.targetTssMin = tss - 5;
        suggestion.targetTssMax = tss + 5;
      }
    }
  }

  return suggestion;
}

/**
 * 从文本中解析训练建议
 * 支持 JSON 结构化格式、Markdown 表格格式和列表格式
 * @param report 报告文本
 * @param correctDates 是否校正日期到前瞻周范围（默认 true）
 */
export function parseWorkoutSuggestionsFromReport(
  report: string,
  correctDates: boolean = true,
): WorkoutSuggestion[] {
  const suggestions: WorkoutSuggestion[] = [];
  const currentYear = new Date().getFullYear();

  // 获取前瞻周范围（用于 D1-D7 映射和日期校正）
  const prospectiveWeek = correctDates ? getProspectiveWeekRange() : null;

  // 首先尝试解析 JSON 结构化格式
  const jsonSections = parseStructuredJsonReport(report);
  if (jsonSections) {
    for (const section of jsonSections) {
      if (section.type === 'table' && section.heading?.includes('前瞻周')) {
        const extracted = extractFromJsonTable(section, prospectiveWeek?.monday);
        suggestions.push(...extracted);
      }
    }
    // 如果从 JSON 中提取到了建议，返回（日期已在 extractFromJsonTable 中处理）
    if (suggestions.length > 0) {
      return suggestions;
    }
  }

  // Markdown 格式解析
  const lines = report.split('\n');
  let inTable = false;
  let tableHeaderSkipped = false;

  for (const line of lines) {
    const trimmed = line.trim();

    // 跳过空行
    if (!trimmed) {
      inTable = false;
      tableHeaderSkipped = false;
      continue;
    }

    // 表格分隔符行（如 |---|---|）
    if (trimmed.match(/^\|[\s\-:|]+\|$/)) {
      continue;
    }

    // 表格行格式
    if (trimmed.includes('|')) {
      // 检测是否是表头行
      const cells = trimmed.split('|').map(c => c.trim()).filter(Boolean);
      const isHeader = cells.some(c =>
        c.includes('日期') ||
        c.toLowerCase().includes('date') ||
        c.includes('训练类型') ||
        c.toLowerCase().includes('type')
      );

      if (isHeader) {
        inTable = true;
        tableHeaderSkipped = true;
        continue;
      }

      // 如果还没有跳过表头，跳过第一行
      if (inTable && !tableHeaderSkipped) {
        tableHeaderSkipped = true;
        continue;
      }

      const suggestion = parseTableRow(trimmed, currentYear, prospectiveWeek?.monday);
      if (suggestion) {
        suggestions.push(suggestion);
      }
      continue;
    }

    // 列表格式：- {{D1}} 强度课：间歇功率 320W × 5 组 × 4min
    // 或：- 04/07 (一) 强度课：间歇功率 320W × 5 组 × 4min
    const listMatchD = trimmed.match(/^[-*]\s*(\{\{D\d\}\})(?:\s*\([^)]+\))?\s*[:：]?\s*(强度|间歇|恢复|LSD|耐力)/i);
    const listMatchDate = trimmed.match(/^[-*]\s*(\d{1,2}\/\d{1,2})(?:\s*\([^)]+\))?\s*[:：]?\s*(强度|间歇|恢复|LSD|耐力)/);

    if (listMatchD || listMatchDate) {
      let date = '';
      let type: 'intensity' | 'recovery' | 'LSD' | null = null;

      if (listMatchD && prospectiveWeek?.monday) {
        date = mapDayCodeToDate(listMatchD[1], prospectiveWeek.monday);
        type = parseWorkoutType(listMatchD[2]);
      } else if (listMatchDate) {
        const dateMatch = listMatchDate[1].match(/(\d{1,2})\/(\d{1,2})/);
        if (dateMatch) {
          const month = parseInt(dateMatch[1], 10);
          const day = parseInt(dateMatch[2], 10);
          date = `${currentYear}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
          type = parseWorkoutType(listMatchDate[2]);
        }
      }

      if (date && type) {
        const suggestion: WorkoutSuggestion = { date, type };

        // 尝试提取强度课参数
        if (type === 'intensity') {
          const powerMatch = trimmed.match(/(\d{2,4})\s*[wW]/);
          const repeatsMatch = trimmed.match(/(\d+)\s*组/);
          const durMatch = trimmed.match(/(\d+)\s*(min|分钟)/);

          if (powerMatch) suggestion.intervalPower = parseInt(powerMatch[1], 10);
          if (repeatsMatch) suggestion.numRepeats = parseInt(repeatsMatch[1], 10);
          if (durMatch) suggestion.intervalDuration = parseInt(durMatch[1], 10) * 60;
        }

        // 提取时长
        const totalDurMatch = trimmed.match(/(\d+)\s*(h|小时|min|分钟)/);
        if (totalDurMatch) {
          const val = parseInt(totalDurMatch[1], 10);
          suggestion.moving_time = totalDurMatch[2] === 'h' || totalDurMatch[2] === '小时'
            ? val * 3600
            : val * 60;
        }

        suggestions.push(suggestion);
      }
      continue;
    }

    // 行内日期+训练类型格式（无表格符号）
    // 如：{{D1}} 强度课 间歇功率 320W × 5 组 × 4min
    // 或：04/07 强度课 间歇功率 320W × 5 组 × 4min
    const inlineMatchD = trimmed.match(/^(\{\{D\d\}\})\s+(强度|间歇|恢复|LSD|耐力)/i);
    const inlineMatchDate = trimmed.match(/^(\d{1,2}\/\d{1,2})\s+(强度|间歇|恢复|LSD|耐力)/);

    if (inlineMatchD || inlineMatchDate) {
      let date = '';
      let type: 'intensity' | 'recovery' | 'LSD' | null = null;

      if (inlineMatchD && prospectiveWeek?.monday) {
        date = mapDayCodeToDate(inlineMatchD[1], prospectiveWeek.monday);
        type = parseWorkoutType(inlineMatchD[2]);
      } else if (inlineMatchDate) {
        const dateMatch = inlineMatchDate[1].match(/(\d{1,2})\/(\d{1,2})/);
        if (dateMatch) {
          const month = parseInt(dateMatch[1], 10);
          const day = parseInt(dateMatch[2], 10);
          date = `${currentYear}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
          type = parseWorkoutType(inlineMatchDate[2]);
        }
      }

      if (date && type) {
        const suggestion: WorkoutSuggestion = { date, type };

        if (type === 'intensity') {
          const powerMatch = trimmed.match(/(\d{2,4})\s*[wW]/);
          const repeatsMatch = trimmed.match(/(\d+)\s*组/);
          const durMatch = trimmed.match(/(\d+)\s*(min|分钟)/);

          if (powerMatch) suggestion.intervalPower = parseInt(powerMatch[1], 10);
          if (repeatsMatch) suggestion.numRepeats = parseInt(repeatsMatch[1], 10);
          if (durMatch) suggestion.intervalDuration = parseInt(durMatch[1], 10) * 60;
        }

        suggestions.push(suggestion);
      }
    }
  }

  // 校正日期到前瞻周范围（对非 D1-D7 格式的日期）
  if (prospectiveWeek && suggestions.length > 0) {
    return suggestions.map(s => ({
      ...s,
      date: correctDateToProspectiveWeek(s.date, prospectiveWeek.monday, prospectiveWeek.sunday),
    }));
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
  const { date, type, intervalPower, numRepeats, intervalDuration, targetTssMin, targetTssMax, moving_time, notes } = suggestion;

  const actualFtp = ftp || 280;

  // 构建训练
  let result;

  if (type === 'intensity') {
    // 如果有目标TSS范围，使用智能模式
    if (targetTssMin && targetTssMax) {
      result = await buildSmartIntensityWorkout({
        targetPower: intervalPower || Math.round(actualFtp * 1.1),
        targetTssMin,
        targetTssMax,
        ftp: actualFtp,
      });
    } else {
      // 手动模式
      const config: IntensityWorkoutConfig = {
        intervalPower: intervalPower || Math.round(actualFtp * 1.1),
        numRepeats: numRepeats || 5,
        intervalDuration: intervalDuration || 240, // 默认 4min
        ftp: actualFtp,
      };
      result = buildWorkoutByType('intensity', { intensityConfig: config });
    }
  } else if (type === 'recovery') {
    // 使用新的Z2恢复课模板（根据总时长计算组数）
    // 10min热身 + N×(5+5min) + 10min冷身 = 20 + 10N min
    // 如果有总时长要求，计算组数
    const totalMin = moving_time ? Math.floor(moving_time / 60) : 60;
    const recoveryRepeats = Math.max(1, Math.min(8, Math.round((totalMin - 20) / 10)));
    result = buildZ2RecoveryWorkout(actualFtp, recoveryRepeats);
  } else if (type === 'LSD') {
    // LSD 使用类似Z2模板的结构，根据时长计算组数
    result = buildLSDWorkout({
      duration: moving_time || 10800, // 默认 3h
      ftp: actualFtp,
    });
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