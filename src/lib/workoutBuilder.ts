import type { ActivityDBRecord } from '../types/intervals';

/**
 * 强度课配置
 */
export interface IntensityWorkoutConfig {
  intervalPower: number;      // 目标功率 (W)
  numRepeats: number;          // 组数
  intervalDuration: number;    // 每组时长 (秒)
  recoveryPower?: number;      // 恢复功率 (W)，默认 55% FTP
  recoveryDuration?: number;   // 恢复时长 (秒)，默认 3min
  warmupDuration?: number;     // 热身时长 (秒)，默认 5min
  cooldownDuration?: number;   // 冷身时长 (秒)，默认 5min
  ftp?: number;                // FTP，用于计算默认恢复功率
}

/**
 * LSD 课配置
 */
export interface LSDWorkoutConfig {
  duration: number;            // 总时长 (秒)
  targetPower?: number;        // 目标功率 (W)，可选
}

/**
 * 训练课生成结果
 */
export interface WorkoutBuildResult {
  name: string;
  description: string;
  moving_time: number;         // 总时长 (秒)
  estimated_tss?: number;      // 预估 TSS
}

/**
 * 格式化时长为 intervals.icu 格式
 * 例如: 300 秒 -> "5m"，90 秒 -> "90s"
 */
function formatDuration(seconds: number): string {
  if (seconds < 60) {
    return `${seconds}s`;
  }
  const minutes = Math.floor(seconds / 60);
  const remainingSeconds = seconds % 60;
  if (remainingSeconds === 0) {
    return `${minutes}m`;
  }
  return `${minutes}m${remainingSeconds}s`;
}

/**
 * 估算 TSS
 * TSS = (IF² × 时长(小时) × 100)
 * IF 估算：强度课 IF 约 0.85-0.95，恢复课 IF 约 0.55-0.65，LSD IF 约 0.65-0.75
 */
function estimateTSS(ifEstimate: number, durationSeconds: number): number {
  const hours = durationSeconds / 3600;
  return Math.round(ifEstimate * ifEstimate * hours * 100);
}

/**
 * 构建强度课
 *
 * 总时长限制在 1 小时以内，结构：
 * - 热身：5min ramp (默认 55% FTP -> 75% FTP)
 * - 主课：N × (间歇 + 恢复)
 * - 冷身：5min ramp (默认 75% FTP -> 55% FTP)
 *
 * 描述格式参照 intervals.icu：
 * ```
 * -5m ramp 145-185w
 *
 * 5x
 * -4m 320w
 * -3m 165w
 *
 * -5m ramp 185-145w
 * ```
 */
export function buildIntensityWorkout(config: IntensityWorkoutConfig): WorkoutBuildResult {
  const {
    intervalPower,
    numRepeats,
    intervalDuration,
    recoveryPower,
    recoveryDuration = 180,  // 默认 3min
    warmupDuration = 300,    // 默认 5min
    cooldownDuration = 300,  // 默认 5min
    ftp = 280,
  } = config;

  // 计算默认恢复功率 (55% FTP)
  const actualRecoveryPower = recoveryPower ?? Math.round(ftp * 0.55);

  // 计算热身/冷身功率范围
  const warmupLow = Math.round(ftp * 0.55);
  const warmupHigh = Math.round(ftp * 0.75);
  const cooldownLow = warmupHigh;
  const cooldownHigh = warmupLow;

  // 构建描述
  const lines: string[] = [];

  // 热身
  lines.push(`-${formatDuration(warmupDuration)} ramp ${warmupLow}-${warmupHigh}w`);
  lines.push('');

  // 主课
  lines.push(`${numRepeats}x`);
  lines.push(`-${formatDuration(intervalDuration)} ${intervalPower}w`);
  lines.push(`-${formatDuration(recoveryDuration)} ${actualRecoveryPower}w`);
  lines.push('');

  // 冷身
  lines.push(`-${formatDuration(cooldownDuration)} ramp ${cooldownLow}-${cooldownHigh}w`);

  // 计算总时长
  const mainDuration = numRepeats * (intervalDuration + recoveryDuration);
  const totalDuration = warmupDuration + mainDuration + cooldownDuration;

  // 估算 IF 和 TSS（强度课 IF 约 0.88）
  const estimatedIF = 0.88 + (intervalPower / ftp - 0.9) * 0.1;
  const estimatedTSS = estimateTSS(Math.min(0.95, Math.max(0.8, estimatedIF)), totalDuration);

  // 生成名称
  const intervalMin = Math.floor(intervalDuration / 60);
  const name = `间歇训练 ${intervalPower}W×${numRepeats}×${intervalMin}min`;

  return {
    name,
    description: lines.join('\n'),
    moving_time: totalDuration,
    estimated_tss: estimatedTSS,
  };
}

/**
 * 从已有活动复制恢复课模板
 * 搜索名称包含 "Recovery" 或 "恢复" 的活动作为模板
 */
export function copyRecoveryWorkoutTemplate(
  sourceActivity: ActivityDBRecord
): WorkoutBuildResult {
  const { name, moving_time, icu_weighted_avg_watts, icu_ftp } = sourceActivity;

  // 构建描述
  const duration = moving_time || 3600; // 默认 1h
  const durationStr = formatDuration(duration);
  const power = icu_weighted_avg_watts || Math.round((icu_ftp || 280) * 0.6);

  const description = `-${durationStr} ${power}w\n\nZ2 恢复骑`;

  // 估算 IF 和 TSS（恢复课 IF 约 0.6）
  const estimatedTSS = estimateTSS(0.6, duration);

  // 生成名称
  const templateName = name?.includes('Recovery') || name?.includes('恢复')
    ? name
    : '恢复骑';

  return {
    name: templateName,
    description,
    moving_time: duration,
    estimated_tss: estimatedTSS,
  };
}

/**
 * 构建 LSD（长距离耐力）课
 * 3-3.5h 户外骑 placeholder
 */
export function buildLSDWorkout(config: LSDWorkoutConfig): WorkoutBuildResult {
  const { duration, targetPower } = config;

  // 限制时长在 3-3.5h 范围内
  const actualDuration = Math.max(10800, Math.min(12600, duration)); // 3h - 3.5h

  const hours = Math.floor(actualDuration / 3600);
  const minutes = Math.floor((actualDuration % 3600) / 60);
  const durationLabel = hours > 0
    ? (minutes > 0 ? `${hours}h${minutes}min` : `${hours}h`)
    : `${minutes}min`;

  // 构建描述
  const lines: string[] = [];

  if (targetPower) {
    lines.push(`-${durationLabel} ${targetPower}w`);
  } else {
    lines.push(`-${durationLabel} Z2`);
  }
  lines.push('');
  lines.push('户外长距离耐力骑行');
  lines.push('');
  lines.push('注意事项：');
  lines.push('- 保持功率在 Z2 区间 (55-75% FTP)');
  lines.push('- 注意补水和补给');
  lines.push('- 避免高强度输出');

  // 估算 IF 和 TSS（LSD IF 约 0.65-0.7）
  const estimatedTSS = estimateTSS(0.68, actualDuration);

  return {
    name: `LSD ${durationLabel}`,
    description: lines.join('\n'),
    moving_time: actualDuration,
    estimated_tss: estimatedTSS,
  };
}

/**
 * 根据训练类型构建 workout
 */
export function buildWorkoutByType(
  type: 'intensity' | 'recovery' | 'LSD',
  options: {
    intensityConfig?: IntensityWorkoutConfig;
    recoverySource?: ActivityDBRecord;
    lsdConfig?: LSDWorkoutConfig;
  }
): WorkoutBuildResult | null {
  switch (type) {
    case 'intensity':
      if (options.intensityConfig) {
        return buildIntensityWorkout(options.intensityConfig);
      }
      return null;

    case 'recovery':
      if (options.recoverySource) {
        return copyRecoveryWorkoutTemplate(options.recoverySource);
      }
      // 没有模板时使用默认恢复课
      return {
        name: '恢复骑',
        description: '-60m Z2\n\nZ2 恢复骑',
        moving_time: 3600,
        estimated_tss: 36,
      };

    case 'LSD':
      return buildLSDWorkout(options.lsdConfig || { duration: 10800 });

    default:
      return null;
  }
}