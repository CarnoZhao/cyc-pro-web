import type { ActivityDBRecord } from '../types/intervals';
import type { WorkoutCombination } from './dbProvider';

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
  const name = `${numRepeats}x${intervalMin}min@${intervalPower}W`;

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
 * 根据间歇功率强度自动确定最佳间歇时长和恢复时长
 *
 * 基于实际训练案例（FTP=260w）：
 * - 阈值 (IF ~1.02)：2x20min@265w，恢复约5min (0.25x)
 * - 高阈值 (IF ~1.04)：3x13.5min@270w，恢复约6.75min (0.5x)
 * - VO2max (IF ~1.19)：4x5min@310w，恢复约5min (1x)
 *
 * @param intervalPower 间歇功率 (W)
 * @param ftp FTP (W)
 * @returns 推荐的间歇时长和恢复时长（秒）
 */
function getOptimalIntervalParams(intervalPower: number, ftp: number): {
  intervalDuration: number;
  recoveryDuration: number;
  maxRepeats: number;
  minRepeats: number;
} {
  const intensityFactor = intervalPower / ftp;

  // VO2max 区间 (IF > 1.12): 短间歇，恢复≈间歇时长
  if (intensityFactor > 1.12) {
    // 间歇时长：3-6min
    const intervalDuration = Math.round(
      360 - (intensityFactor - 1.12) * 120 // 112%→6min, 120%→3min
    );
    // 恢复时长：与间歇时长相等
    const recoveryDuration = intervalDuration;
    return {
      intervalDuration: Math.max(180, Math.min(360, intervalDuration)),
      recoveryDuration: Math.max(180, Math.min(360, recoveryDuration)),
      maxRepeats: 5,
      minRepeats: 3,
    };
  }

  // 高阈值区间 (IF 1.04-1.12): 中短间歇，恢复≈间歇时长的一半
  if (intensityFactor >= 1.04) {
    // 间歇时长：8-15min
    const intervalDuration = Math.round(
      900 - (intensityFactor - 1.04) * 150 // 104%→15min→13.5min实际, 112%→3min
    );
    // 恢复时长：间歇时长的0.5倍
    const recoveryDuration = Math.round(intervalDuration * 0.5);
    return {
      intervalDuration: Math.max(480, Math.min(900, intervalDuration)),
      recoveryDuration: Math.max(240, Math.min(480, recoveryDuration)),
      maxRepeats: 4,
      minRepeats: 2,
    };
  }

  // 阈值区间 (IF 1.00-1.04): 长间歇，恢复短
  if (intensityFactor >= 1.00) {
    // 间歇时长：15-25min
    const intervalDuration = Math.round(
      1500 - (intensityFactor - 1.00) * 250 // 100%→25min, 104%→15min
    );
    // 恢复时长：间歇时长的0.25倍
    const recoveryDuration = Math.round(intervalDuration * 0.25);
    return {
      intervalDuration: Math.max(900, Math.min(1500, intervalDuration)),
      recoveryDuration: Math.max(180, Math.min(360, recoveryDuration)),
      maxRepeats: 3,
      minRepeats: 2,
    };
  }

  // Sweet Spot 区间 (IF < 1.00): 长间歇，短恢复
  const intervalDuration = Math.round(
    1800 + (1.00 - intensityFactor) * 300 // 100%→30min, 88%→66min
  );
  const recoveryDuration = Math.round(intervalDuration * 0.2);
  return {
    intervalDuration: Math.max(1200, Math.min(2400, intervalDuration)),
    recoveryDuration: Math.max(60, Math.min(300, recoveryDuration)),
    maxRepeats: 2,
    minRepeats: 1,
  };
}

/**
 * 智能强度课生成
 * 根据目标功率自动调整间歇时长、恢复时长和组数
 * 优先从预计算的组合中查询
 */
export async function buildSmartIntensityWorkout(config: SmartIntensityConfig): Promise<WorkoutBuildResult> {
  const {
    targetPower,
    targetTssMin,
    targetTssMax = targetTssMin + 10,
    ftp,
  } = config;

  // 尝试从预计算缓存中查询
  try {
    const { getDbProvider, getStorageMode } = await import('./dbProvider');
    if (getStorageMode() === 'local') {
      const provider = getDbProvider();

      // 检查是否已预计算
      const status = await provider.getWorkoutCombinationsStatus(ftp);
      if (status.count > 0) {
        // 从缓存中查询最接近目标TSS的组合
        const combinations = await provider.getWorkoutCombinations(
          ftp,
          targetTssMin,
          targetTssMax,
          targetPower - Math.round(ftp * 0.02), // 允许功率有±2%FTP的偏差
          targetPower + Math.round(ftp * 0.02)
        );

        if (combinations.length > 0) {
          // 选择TSS最接近目标中值的组合
          const targetTssMid = (targetTssMin + targetTssMax) / 2;
          const best = combinations.reduce((prev, curr) =>
            Math.abs(curr.estimated_tss - targetTssMid) < Math.abs(prev.estimated_tss - targetTssMid)
              ? curr
              : prev
          );

          return buildWorkoutFromCombination(best, ftp);
        }
      }
    }
  } catch (e) {
    console.warn('从缓存查询workout组合失败，使用计算模式:', e);
  }

  // 回退到计算模式
  return buildSmartIntensityWorkoutCalculated(config);
}

/**
 * 从预计算组合构建workout
 */
export function buildWorkoutFromCombination(
  combo: WorkoutCombination,
  ftp: number
): WorkoutBuildResult {
  const recoveryPower = Math.round(ftp * 0.55);
  const warmupLow = Math.round(ftp * 0.55);
  const warmupHigh = Math.round(ftp * 0.75);

  const lines: string[] = [];

  // 热身
  lines.push(`-${formatDuration(combo.warmup_duration)} ramp ${warmupLow}-${warmupHigh}w`);
  lines.push('');

  // 主课
  lines.push(`${combo.num_repeats}x`);
  lines.push(`-${formatDuration(combo.work_duration)} ${combo.work_power}w`);
  lines.push(`-${formatDuration(combo.recovery_duration)} ${recoveryPower}w`);
  lines.push('');

  // 冷身
  lines.push(`-${formatDuration(combo.cooldown_duration)} ramp ${warmupHigh}-${warmupLow}w`);

  const intervalMin = Math.floor(combo.work_duration / 60);
  const name = `${combo.num_repeats}x${intervalMin}min@${combo.work_power}W`;

  return {
    name,
    description: lines.join('\n'),
    moving_time: combo.total_duration,
    estimated_tss: combo.estimated_tss,
    numRepeats: combo.num_repeats,
    intervalDuration: combo.work_duration,
  };
}

/**
 * 计算模式生成智能强度课（回退方案）
 */
function buildSmartIntensityWorkoutCalculated(config: SmartIntensityConfig): WorkoutBuildResult {
  const {
    targetPower,
    targetTssMin,
    targetTssMax = targetTssMin + 10,
    ftp,
    totalDuration = 3600,
  } = config;

  // 固定参数
  const warmupDuration = 300;  // 5min 热身
  const cooldownDuration = 300; // 5min 冷身
  const recoveryPower = Math.round(ftp * 0.55); // Z1 恢复功率

  const mainDuration = totalDuration - warmupDuration - cooldownDuration;

  // 根据目标功率获取最佳间歇参数
  const optimalParams = getOptimalIntervalParams(targetPower, ftp);
  const { intervalDuration, recoveryDuration, maxRepeats, minRepeats } = optimalParams;

  // 计算一个周期的时长
  const cycleDuration = intervalDuration + recoveryDuration;

  // 根据目标TSS范围计算合适的组数
  // 先计算单组的近似TSS贡献
  const singleCycleSegments = [
    { power: targetPower, duration: intervalDuration },
    { power: recoveryPower, duration: recoveryDuration },
  ];
  const singleCycleNP = calculateNormalizedPower(singleCycleSegments);
  const singleCycleHours = cycleDuration / 3600;
  const singleCycleIF = singleCycleNP / ftp;
  const singleCycleTSS = Math.round(singleCycleIF * singleCycleIF * singleCycleHours * 100);

  // 计算总训练的近似TSS（包含热身冷身）
  const warmupCooldownSegments = [
    ...generateRampSegments(Math.round(ftp * 0.55), Math.round(ftp * 0.75), warmupDuration),
    ...generateRampSegments(Math.round(ftp * 0.75), Math.round(ftp * 0.55), cooldownDuration),
  ];
  const wcTSS = calculateTSS(warmupCooldownSegments, ftp);

  // 目标主课TSS = 总目标TSS - 热身冷身TSS
  const targetMainTSS = (targetTssMin + targetTssMax) / 2 - wcTSS;

  // 计算需要的组数
  let numRepeats = Math.round(targetMainTSS / singleCycleTSS);
  numRepeats = Math.max(minRepeats, Math.min(maxRepeats, numRepeats));

  // 确保总时长不超过限制
  const actualMainDuration = numRepeats * cycleDuration;
  if (actualMainDuration > mainDuration) {
    numRepeats = Math.max(minRepeats, Math.floor(mainDuration / cycleDuration));
  }

  const workoutConfig: IntensityWorkoutConfig = {
    intervalPower: targetPower,
    numRepeats,
    intervalDuration,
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
  const name = `Z2 Recovery ${totalMin}min`;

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
    name: `Endurance ${durationLabel}`,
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