import { Router } from 'express';
import db from '../db.js';

const router = Router();

// 获取预计算的组合（按 FTP 和目标 TSS 范围查询）
router.get('/', (req, res) => {
  try {
    const ftp = parseInt(req.query.ftp as string) || 260;
    const tssMin = parseInt(req.query.tssMin as string) || 0;
    const tssMax = parseInt(req.query.tssMax as string) || 200;
    const powerMin = parseInt(req.query.powerMin as string) || 0;
    const powerMax = parseInt(req.query.powerMax as string) || 9999;

    const rows = db.prepare(`
      SELECT * FROM workout_combinations
      WHERE ftp = ? AND estimated_tss >= ? AND estimated_tss <= ?
        AND work_power >= ? AND work_power <= ?
      ORDER BY estimated_tss ASC
    `).all(ftp, tssMin, tssMax, powerMin, powerMax);

    res.json(rows);
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
});

// 预计算所有组合并存入数据库
router.post('/precompute', (req, res) => {
  try {
    const ftp = parseInt(req.body.ftp as string) || 260;

    // 清除该 FTP 的旧数据
    db.prepare('DELETE FROM workout_combinations WHERE ftp = ?').run(ftp);

    // 参数范围
    const powerMin = Math.round(ftp * 0.90);
    const powerMax = Math.round(ftp * 1.20);
    const powerStep = Math.round(ftp * 0.02); // 2% FTP

    const workDurationMin = 4 * 60; // 4min
    const workDurationMax = 20 * 60; // 20min
    const workDurationStep = 10; // 10sec

    const recoveryDurationMin = 2 * 60; // 2min
    const recoveryDurationMax = 5 * 60; // 5min
    const recoveryDurationStep = 10; // 10sec

    const numRepeatsRange = [2, 3, 4, 5];

    const maxMainDuration = 52 * 60; // 52min 主课时间上限
    const minWarmup = 5 * 60; // 最少5min热身
    const minCooldown = 3 * 60; // 最少3min冷身
    const preferredCooldown = 5 * 60; // 优先冷身5min
    const totalTargetDuration = 60 * 60; // 目标总时长60min

    const recoveryPower = Math.round(ftp * 0.55); // Z1恢复功率

    const combinations: any[] = [];

    // 遍历所有组合
    for (let workPower = powerMin; workPower <= powerMax; workPower += powerStep) {
      for (let workDuration = workDurationMin; workDuration <= workDurationMax; workDuration += workDurationStep) {
        for (const numRepeats of numRepeatsRange) {
          for (let recoveryDuration = recoveryDurationMin; recoveryDuration <= recoveryDurationMax; recoveryDuration += recoveryDurationStep) {
            // 计算主课时间
            const mainDuration = numRepeats * (workDuration + recoveryDuration);

            // 超过52min则舍弃
            if (mainDuration > maxMainDuration) continue;

            // 计算热身和冷身时间
            let warmupDuration = minWarmup;
            let cooldownDuration = minCooldown;

            const remainingTime = totalTargetDuration - mainDuration - warmupDuration - cooldownDuration;

            if (remainingTime > 0) {
              // 优先延长冷身到5min
              const cooldownExtend = Math.min(remainingTime, preferredCooldown - minCooldown);
              cooldownDuration += cooldownExtend;
              const stillRemaining = remainingTime - cooldownExtend;

              // 如果还有剩余，同时延长热身和冷身
              if (stillRemaining > 0) {
                const halfExtend = Math.floor(stillRemaining / 2);
                warmupDuration += halfExtend;
                cooldownDuration += stillRemaining - halfExtend;
              }
            }

            const totalDuration = warmupDuration + mainDuration + cooldownDuration;

            // 计算 TSS
            // 简化计算：假设热身冷身平均功率为 FTP*0.65
            const avgWarmupPower = Math.round(ftp * 0.65);
            const avgCooldownPower = Math.round(ftp * 0.65);

            const tss = calculateSimpleTSS(
              [
                { power: avgWarmupPower, duration: warmupDuration },
                ...Array(numRepeats).fill(null).flatMap(() => [
                  { power: workPower, duration: workDuration },
                  { power: recoveryPower, duration: recoveryDuration },
                ]),
                { power: avgCooldownPower, duration: cooldownDuration },
              ],
              ftp
            );

            const intensityFactor = workPower / ftp;

            combinations.push({
              ftp,
              work_power: workPower,
              work_duration: workDuration,
              num_repeats: numRepeats,
              recovery_duration: recoveryDuration,
              total_duration: totalDuration,
              warmup_duration: warmupDuration,
              cooldown_duration: cooldownDuration,
              estimated_tss: tss,
              intensity_factor: intensityFactor,
            });
          }
        }
      }
    }

    // 批量插入
    const stmt = db.prepare(`
      INSERT INTO workout_combinations
      (ftp, work_power, work_duration, num_repeats, recovery_duration, total_duration, warmup_duration, cooldown_duration, estimated_tss, intensity_factor)
      VALUES (@ftp, @work_power, @work_duration, @num_repeats, @recovery_duration, @total_duration, @warmup_duration, @cooldown_duration, @estimated_tss, @intensity_factor)
    `);

    const insertMany = db.transaction((rows: any[]) => {
      for (const row of rows) stmt.run(row);
    });

    insertMany(combinations);

    res.json({
      success: true,
      ftp,
      combinations_count: combinations.length,
    });
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
});

// 检查是否已预计算
router.get('/status', (req, res) => {
  try {
    const ftp = parseInt(req.query.ftp as string) || 260;
    const count = db.prepare('SELECT COUNT(*) as count FROM workout_combinations WHERE ftp = ?').get(ftp) as { count: number };
    res.json({ ftp, count: count.count });
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
});

// 简化 TSS 计算（使用4次方均值法）
function calculateSimpleTSS(
  segments: Array<{ power: number; duration: number }>,
  ftp: number
): number {
  // 按30秒分段
  const segmentSize = 30;
  const powerValues: number[] = [];

  for (const seg of segments) {
    const numSegments = Math.floor(seg.duration / segmentSize);
    const remainder = seg.duration % segmentSize;

    for (let i = 0; i < numSegments; i++) {
      powerValues.push(seg.power);
    }
    if (remainder > 0) {
      powerValues.push(seg.power * (remainder / segmentSize));
    }
  }

  if (powerValues.length === 0) return 0;

  const fourthPowerSum = powerValues.reduce((sum, p) => sum + Math.pow(p, 4), 0);
  const fourthPowerAvg = fourthPowerSum / powerValues.length;
  const np = Math.round(Math.pow(fourthPowerAvg, 0.25));

  const totalDuration = segments.reduce((sum, s) => sum + s.duration, 0);
  const hours = totalDuration / 3600;
  const if_ = np / ftp;

  return Math.round(if_ * if_ * hours * 100);
}

export default router;