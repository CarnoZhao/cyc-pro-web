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
  ftp: number;                 // FTP（用于计算功率比例）
  numRepeats?: number;         // 组数，默认根据时长计算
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
  estimated_tss?: number;      // 精确计算的 TSS
  numRepeats?: number;         // 实际组数
  intervalDuration?: number;   // 每组间歇时长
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
 * 精确计算 Normalized Power (NP)
 *
 * 算法：
 * 1. 将训练按30秒分段
 * 2. 计算每段的平均功率
 * 3. 对每段功率取4次方
 * 4. 计算所有段的4次方的平均值
 * 5. 开4次方根得到NP
 *
 * @param segments 功率段数组 [{ power: W, duration: seconds }, ...]
 * @returns Normalized Power (W)
 */
export function calculateNormalizedPower(
  segments: Array<{ power: number; duration: number }>
): number {
  // 按30秒分段
  const segmentSize = 30; // seconds
  const powerValues: number[] = [];

  for (const seg of segments) {
    const numSegments = Math.floor(seg.duration / segmentSize);
    const remainder = seg.duration % segmentSize;

    // 每个完整30秒段
    for (let i = 0; i < numSegments; i++) {
      powerValues.push(seg.power);
    }
    // 剩余部分按比例计算
    if (remainder > 0) {
      powerValues.push(seg.power * (remainder / segmentSize));
    }
  }

  if (powerValues.length === 0) return 0;

  // 计算4次方的平均值
  const fourthPowerSum = powerValues.reduce((sum, p) => sum + Math.pow(p, 4), 0);
  const fourthPowerAvg = fourthPowerSum / powerValues.length;

  // 开4次方根
  return Math.round(Math.pow(fourthPowerAvg, 0.25));
}

/**
 * 精确计算 TSS
 *
 * TSS = (NP / FTP)² × 时长(小时) × 100
 *
 * @param segments 功率段数组
 * @param ftp FTP (W)
 * @returns TSS
 */
export function calculateTSS(
  segments: Array<{ power: number; duration: number }>,
  ftp: number
): number {
  const np = calculateNormalizedPower(segments);
  const totalDuration = segments.reduce((sum, s) => sum + s.duration, 0);
  const hours = totalDuration / 3600;

  const if_ = np / ftp;
  const tss = Math.round(if_ * if_ * hours * 100);

  return tss;
}

/**
 * 生成 ramp 功率段（线性变化）
 *
 * @param startPower 起始功率
 * @param endPower 结束功率
 * @param duration 总时长（秒）
 * @param numSteps 分段数（默认每30秒一段）
 * @returns 功率段数组
 */
function generateRampSegments(
  startPower: number,
  endPower: number,
  duration: number,
  numSteps: number = Math.ceil(duration / 30)
): Array<{ power: number; duration: number }> {
  const segments: Array<{ power: number; duration: number }> = [];
  const stepDuration = duration / numSteps;
  const powerStep = (endPower - startPower) / numSteps;

  for (let i = 0; i < numSteps; i++) {
    const power = Math.round(startPower + powerStep * (i + 0.5)); // 取中点功率
    segments.push({ power, duration: stepDuration });
  }

  return segments;
}

/**
 * 构建强度课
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
  lines.push(`-${formatDuration(cooldownDuration)} ramp ${warmupHigh}-${warmupLow}w`);

  // 计算总时长
  const mainDuration = numRepeats * (intervalDuration + recoveryDuration);
  const totalDuration = warmupDuration + mainDuration + cooldownDuration;

  // 精确计算 TSS
  const segments: Array<{ power: number; duration: number }> = [];

  // 热身（ramp）
  segments.push(...generateRampSegments(warmupLow, warmupHigh, warmupDuration));

  // 主课
  for (let i = 0; i < numRepeats; i++) {
    segments.push({ power: intervalPower, duration: intervalDuration });
    segments.push({ power: actualRecoveryPower, duration: recoveryDuration });
  }

  // 冷身（ramp）
  segments.push(...generateRampSegments(warmupHigh, warmupLow, cooldownDuration));

  const tss = calculateTSS(segments, ftp);

  // 生成名称
  const intervalMin = Math.floor(intervalDuration / 60);
  const name = `强度课【${numRepeats}x${intervalMin}min@${intervalPower}W】`;

  return {
    name,
    description: lines.join('\n'),
    moving_time: totalDuration,
    estimated_tss: tss,
    numRepeats,
    intervalDuration,
  };
}

/**
 * 智能强度课生成
 */
export function buildSmartIntensityWorkout(config: SmartIntensityConfig): WorkoutBuildResult {
  const {
    targetPower,
    targetTssMin,
    targetTssMax = targetTssMin + 10,
    ftp,
    totalDuration = 3600,
  } = config;

  // 固定参数
  const warmupDuration = 300;
  const cooldownDuration = 300;
  const recoveryDuration = 180;
  const recoveryPower = Math.round(ftp * 0.55);

  const mainDuration = totalDuration - warmupDuration - cooldownDuration;

  // 从TSS目标计算需要的IF
  const targetIF = Math.sqrt((targetTssMin + targetTssMax) / 2 / 100);

  // 计算间歇占比
  const intervalRatio = Math.max(0.3, Math.min(0.8,
    (targetIF * ftp - recoveryPower) / (targetPower - recoveryPower)
  ));

  const intervalTotalDuration = Math.round(mainDuration * intervalRatio);

  // 尝试不同的每组间歇时长
  let bestNumRepeats = 5;
  let bestIntervalDuration = 240;
  let bestError = Infinity;

  for (let tryIntervalDuration = 60; tryIntervalDuration <= 600; tryIntervalDuration += 60) {
    const cycleDuration = tryIntervalDuration + recoveryDuration;
    const numRepeats = Math.round(mainDuration / cycleDuration);

    if (numRepeats < 3 || numRepeats > 12) continue;

    const actualIntervalTotal = numRepeats * tryIntervalDuration;
    const error = Math.abs(actualIntervalTotal - intervalTotalDuration);

    if (error < bestError) {
      bestError = error;
      bestNumRepeats = numRepeats;
      bestIntervalDuration = tryIntervalDuration;
    }
  }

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
 * 基于模板功率同比例调整（基准 FTP=260）
 *
 * @param ftp 当前 FTP（注意：使用FTP而非eFTP）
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
  const intervalLow = Math.round(165 * ratio);  // ~63% FTP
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

  // 精确计算 TSS
  const segments: Array<{ power: number; duration: number }> = [];

  // 热身（ramp）
  segments.push(...generateRampSegments(warmupLow, warmupHigh, warmupDuration));

  // 主课
  for (let i = 0; i < numRepeats; i++) {
    segments.push({ power: intervalLow, duration: intervalDuration });
    segments.push({ power: intervalHigh, duration: recoveryDuration });
  }

  // 冷身（ramp）
  segments.push(...generateRampSegments(warmupHigh, warmupLow, cooldownDuration));

  const tss = calculateTSS(segments, ftp);

  // 生成名称
  const totalMin = Math.floor(totalDuration / 60);
  const name = `恢复课【Z2 Recovery ${totalMin}min】`;

  return {
    name,
    description: lines.join('\n'),
    moving_time: totalDuration,
    estimated_tss: tss,
  };
}

/**
 * 构建 LSD（长距离耐力）课
 * 使用类似Z2模板的格式，但组数更多以实现更长时间
 *
 * 结构：
 * - 热身: 10min ramp
 * - 主课: N组 × (5min 低 + 5min 高)
 * - 冷身: 10min ramp
 *
 * @param config LSD配置
 * @returns WorkoutBuildResult
 */
export function buildLSDWorkout(config: LSDWorkoutConfig): WorkoutBuildResult {
  const { duration, ftp, numRepeats } = config;

  // 计算功率比例（基准FTP=260）
  const ratio = ftp / 260;

  // 热身/冷身功率范围（Z2区间）
  const warmupLow = Math.round(125 * ratio);   // ~48% FTP
  const warmupHigh = Math.round(175 * ratio);  // ~67% FTP

  // 主课间歇功率
  const intervalLow = Math.round(165 * ratio);  // ~63% FTP
  const intervalHigh = Math.round(175 * ratio); // ~67% FTP

  // 固定时长
  const warmupDuration = 600;   // 10min
  const intervalDuration = 300; // 5min
  const recoveryDuration = 300; // 5min
  const cooldownDuration = 600; // 10min

  // 计算需要的组数以匹配目标时长
  // totalDuration = warmup + cooldown + numRepeats × (interval + recovery)
  const fixedDuration = warmupDuration + cooldownDuration;
  const cycleDuration = intervalDuration + recoveryDuration;

  let actualNumRepeats: number;
  if (numRepeats) {
    actualNumRepeats = numRepeats;
  } else {
    // 根据目标时长计算组数
    actualNumRepeats = Math.max(6, Math.round((duration - fixedDuration) / cycleDuration));
  }

  const totalDuration = fixedDuration + actualNumRepeats * cycleDuration;

  // 构建描述
  const lines: string[] = [];

  // 热身
  lines.push(`-${formatDuration(warmupDuration)} ramp ${warmupLow}-${warmupHigh}w`);
  lines.push('');

  // 主课
  lines.push(`${actualNumRepeats}x`);
  lines.push(`-${formatDuration(intervalDuration)} ${intervalLow}w`);
  lines.push(`-${formatDuration(recoveryDuration)} ${intervalHigh}w`);
  lines.push('');

  // 冷身
  lines.push(`-${formatDuration(cooldownDuration)} ramp ${warmupHigh}-${warmupLow}w`);
  lines.push('');
  lines.push('户外长距离耐力骑行');
  lines.push('');
  lines.push('注意事项：');
  lines.push('- 保持功率在 Z2 区间');
  lines.push('- 注意补水和补给');
  lines.push('- 避免高强度输出');

  // 精确计算 TSS
  const segments: Array<{ power: number; duration: number }> = [];

  // 热身（ramp）
  segments.push(...generateRampSegments(warmupLow, warmupHigh, warmupDuration));

  // 主课
  for (let i = 0; i < actualNumRepeats; i++) {
    segments.push({ power: intervalLow, duration: intervalDuration });
    segments.push({ power: intervalHigh, duration: recoveryDuration });
  }

  // 冷身（ramp）
  segments.push(...generateRampSegments(warmupHigh, warmupLow, cooldownDuration));

  const tss = calculateTSS(segments, ftp);

  // 生成名称
  const hours = Math.floor(totalDuration / 3600);
  const minutes = Math.floor((totalDuration % 3600) / 60);
  const durationLabel = hours > 0
    ? (minutes > 0 ? `${hours}h${minutes}min` : `${hours}h`)
    : `${minutes}min`;

  return {
    name: `LSD【Endurance ${durationLabel}】`,
    description: lines.join('\n'),
    moving_time: totalDuration,
    estimated_tss: tss,
    numRepeats: actualNumRepeats,
  };
}

/**
 * 从已有活动复制恢复课模板
 */
export function copyRecoveryWorkoutTemplate(
  sourceActivity: ActivityDBRecord
): WorkoutBuildResult {
  const { name, moving_time, icu_weighted_avg_watts, icu_ftp } = sourceActivity;

  const duration = moving_time || 3600;
  const durationStr = formatDuration(duration);
  const power = icu_weighted_avg_watts || Math.round((icu_ftp || 280) * 0.6);

  const description = `-${durationStr} ${power}w\n\nZ2 恢复骑`;

  // 精确计算 TSS（假设恒定功率）
  const tss = calculateTSS([{ power, duration }], icu_ftp || 280);

  const templateName = name?.includes('Recovery') || name?.includes('恢复')
    ? name
    : '恢复骑';

  return {
    name: templateName,
    description,
    moving_time: duration,
    estimated_tss: tss,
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
      if (options.recoveryConfig) {
        return buildZ2RecoveryWorkout(
          options.recoveryConfig.ftp,
          options.recoveryConfig.numRepeats ?? 4
        );
      }
      if (options.recoverySource) {
        return copyRecoveryWorkoutTemplate(options.recoverySource);
      }
      return buildZ2RecoveryWorkout(280, 4);

    case 'LSD':
      if (options.lsdConfig) {
        return buildLSDWorkout(options.lsdConfig);
      }
      // 默认3h LSD
      return buildLSDWorkout({ duration: 10800, ftp: 280 });

    default:
      return null;
  }
}