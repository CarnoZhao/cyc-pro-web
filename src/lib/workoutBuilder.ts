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
 * Z2 恢复课配置
 */
export interface RecoveryWorkoutConfig {
  ftp: number;                 // FTP，用于计算功率比例
  numRepeats?: number;         // 组数，默认 4（总时长约 50min）
}

/**
 * 训练课生成结果
 */
export interface WorkoutBuildResult {
  name: string;
  description: string;
  moving_time: number;         // 总时长 (秒)
  estimated_tss?: number;      // 预估 TSS
  numRepeats?: number;         // 实际组数（智能生成时返回）
  intervalDuration?: number;   // 每组间歇时长（智能生成时返回）
}

/**
 * 智能强度课配置（目标功率 + TSS范围 → 自动计算参数）
 */
export interface SmartIntensityConfig {
  targetPower: number;         // 目标间歇功率 (W)
  targetTssMin: number;        // 目标 TSS 下限
  targetTssMax?: number;       // 目标 TSS 上限（可选）
  ftp: number;                 // FTP
  totalDuration?: number;      // 总时长 (秒)，默认 3600 (1h)
}

/**
 * 格式化时长为 intervals.icu 格式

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
    numRepeats,
    intervalDuration,
  };
}

/**
 * 智能强度课生成
 *
 * 给定目标功率和TSS范围，自动计算组数和每组时长，使总时长接近1小时。
 *
 * 设计思路：
 * 1. 从目标功率推算 IF = targetPower / FTP
 * 2. 从 TSS 目标反推需要的间歇占比
 * 3. 固定主课时长 = 50min（热身5min + 冷身5min = 10min）
 * 4. 计算间歇总时长 = 主课时长 × 间歇占比
 * 5. 根据每组时长计算组数
 *
 * TSS 计算公式：
 * TSS = IF² × 时长(h) × 100
 * 对于强度课，实际IF = (间歇功率×间歇时长 + 恢复功率×恢复时长) / 总功率×总时长
 *
 * @param config 智能强度课配置
 * @returns WorkoutBuildResult 包含计算出的参数
 */
export function buildSmartIntensityWorkout(config: SmartIntensityConfig): WorkoutBuildResult {
  const {
    targetPower,
    targetTssMin,
    targetTssMax = targetTssMin + 10, // 默认上限比下限高10
    ftp,
    totalDuration = 3600, // 默认1h
  } = config;

  // 固定参数
  const warmupDuration = 300;    // 5min
  const cooldownDuration = 300;  // 5min
  const recoveryDuration = 180;  // 3min
  const recoveryPower = Math.round(ftp * 0.55);

  // 主课可用时长 = 总时长 - 热身 - 冷身
  const mainDuration = totalDuration - warmupDuration - cooldownDuration;

  // 从TSS目标计算需要的IF
  // TSS = IF² × hours × 100，假设hours=1
  // IF = sqrt(TSS/100)
  const targetIF = Math.sqrt((targetTssMin + targetTssMax) / 2 / 100);

  // 计算间歇占比
  // IF = (intervalPower × intervalRatio + recoveryPower × (1-intervalRatio)) / FTP
  // intervalRatio = (IF × FTP - recoveryPower) / (intervalPower - recoveryPower)
  const intervalRatio = Math.max(0.3, Math.min(0.8,
    (targetIF * ftp - recoveryPower) / (targetPower - recoveryPower)
  ));

  // 计算间歇总时长 = 主课时长 × 间歇占比
  const intervalTotalDuration = Math.round(mainDuration * intervalRatio);

  // 计算组数和每组时长
  // 每组时长 = 间歇时长 + 恢复时长
  // 组数 = 主课时长 / (间歇时长 + 恢复时长)
  // 但我们要先确定间歇时长，使间歇总时长满足

  // 尝试不同的每组间歇时长（1-10min），找到合适的组合
  let bestNumRepeats = 5;
  let bestIntervalDuration = 240; // 4min
  let bestError = Infinity;

  for (let tryIntervalDuration = 60; tryIntervalDuration <= 600; tryIntervalDuration += 60) {
    // 每组总时长 = 间歇 + 恢复
    const cycleDuration = tryIntervalDuration + recoveryDuration;
    // 计算组数（使总时长接近50min）
    const numRepeats = Math.round(mainDuration / cycleDuration);

    if (numRepeats < 3 || numRepeats > 12) continue;

    // 计算实际间歇总时长
    const actualIntervalTotal = numRepeats * tryIntervalDuration;
    const error = Math.abs(actualIntervalTotal - intervalTotalDuration);

    if (error < bestError) {
      bestError = error;
      bestNumRepeats = numRepeats;
      bestIntervalDuration = tryIntervalDuration;
    }
  }

  // 构建workout
  const workoutConfig: IntensityWorkoutConfig = {
    intervalPower: targetPower,
    numRepeats: bestNumRepeats,
    intervalDuration: bestIntervalDuration,
    recoveryPower,
    recoveryDuration,
    warmupDuration,
    cooldownDuration,
    ftp,
  };

  return buildIntensityWorkout(workoutConfig);
}

/**
 * 构建 Z2 恢复课（热身+间歇+冷身格式）
 * 基于模板功率同比例调整
 *
 * 基准模板 (FTP=260):
 * - 热身: 10min ramp 125w-175w (48%-67% FTP)
 * - 主课: N组 × (5min 165w + 5min 175w) (63%-67% FTP)
 * - 冷身: 10min ramp 175w-125w
 *
 * @param ftp 当前 FTP
 * @param numRepeats 组数（决定总时长）
 * @returns WorkoutBuildResult
 */
export function buildZ2RecoveryWorkout(ftp: number = 260, numRepeats: number = 4): WorkoutBuildResult {
  // 计算同比例功率值（基准FTP=260）
  const ratio = ftp / 260;

  // 热身/冷身功率范围
  const warmupLow = Math.round(125 * ratio);   // ~48% FTP
  const warmupHigh = Math.round(175 * ratio);  // ~67% FTP

  // 主课间歇功率（微递增）
  const intervalLow = Math.round(165 * ratio); // ~63% FTP
  const intervalHigh = Math.round(175 * ratio); // ~67% FTP

  // 固定时长
  const warmupDuration = 600;   // 10min
  const intervalDuration = 300; // 5min
  const recoveryDuration = 300; // 5min
  const cooldownDuration = 600; // 10min

  // 构建描述
  const lines: string[] = [];

  // 热身
  lines.push(`-${formatDuration(warmupDuration)} ramp ${warmupLow}-${warmupHigh}w`);
  lines.push('');

  // 主课
  lines.push(`${numRepeats}x`);
  lines.push(`-${formatDuration(intervalDuration)} ${intervalLow}w`);
  lines.push(`-${formatDuration(recoveryDuration)} ${intervalHigh}w`);
  lines.push('');

  // 冷身
  lines.push(`-${formatDuration(cooldownDuration)} ramp ${warmupHigh}-${warmupLow}w`);

  // 计算总时长
  const mainDuration = numRepeats * (intervalDuration + recoveryDuration);
  const totalDuration = warmupDuration + mainDuration + cooldownDuration;

  // 估算 TSS（Z2 IF 约 0.55-0.65）
  const estimatedTSS = estimateTSS(0.6, totalDuration);

  // 生成名称
  const totalMin = Math.floor(totalDuration / 60);
  const name = `Z2恢复骑 ${totalMin}min`;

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
    recoveryConfig?: RecoveryWorkoutConfig;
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
      // 优先使用新的Z2恢复课配置
      if (options.recoveryConfig) {
        return buildZ2RecoveryWorkout(
          options.recoveryConfig.ftp,
          options.recoveryConfig.numRepeats ?? 4
        );
      }
      // 旧模式：从活动模板复制
      if (options.recoverySource) {
        return copyRecoveryWorkoutTemplate(options.recoverySource);
      }
      // 默认Z2恢复课
      return buildZ2RecoveryWorkout(280, 4);

    case 'LSD':
      return buildLSDWorkout(options.lsdConfig || { duration: 10800 });

    default:
      return null;
  }
}