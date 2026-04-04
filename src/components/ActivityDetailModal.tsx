import { useState, useEffect, useRef, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bike, Flame, Zap, TrendingUp, Heart, Activity, Sparkles, RefreshCw } from 'lucide-react';
import { getActivityDetailFromDB } from '../lib/db';
import { aiReportStore, generateReportId } from '../lib/aiReportStore';
import { syncSingleActivity } from '../lib/syncService';
import { getOrGenerateActivityContext } from '../lib/contextService';
import DetailDrawer from './DetailDrawer';
import type { ActivityDBRecord, PlannedWorkout, ActivityInterval } from '../types/intervals';

interface ActivityDetailModalProps {
  activity: ActivityDBRecord | null;
  workout: PlannedWorkout | null;
  onClose: () => void;
}

/** 格式化时长为 {value, unit} 对数组，用于 StatItem 风格渲染 */
function formatDurationParts(seconds: number): Array<{ value: number; unit: string }> {
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  if (hours > 0 && minutes > 0) return [{ value: hours, unit: 'h' }, { value: minutes, unit: 'min' }];
  if (hours > 0) return [{ value: hours, unit: 'h' }];
  return [{ value: minutes, unit: 'min' }];
}

/** 渲染时长，单位使用与 W/bpm/km 等一致的小字灰色样式 */
function DurationDisplay({ seconds, className }: { seconds: number; className?: string }) {
  const parts = formatDurationParts(seconds);
  return (
    <span className={className}>
      {parts.map((p, i) => (
        <span key={i}>
          {i > 0 && ' '}{p.value}<span className="text-xs text-gray-400 ml-0.5">{p.unit}</span>
        </span>
      ))}
    </span>
  );
}

/** 功率区间颜色（Z1-Z6） */
const ZONE_COLORS = [
  '#94a3b8', // Z1 - 灰色（恢复）
  '#3b82f6', // Z2 - 蓝色（耐力）
  '#22c55e', // Z3 - 绿色（节奏）
  '#eab308', // Z4 - 黄色（阈值）
  '#f97316', // Z5 - 橙色（VO2max）
  '#ef4444', // Z6 - 红色（无氧）
];

function getZoneColor(zone: number | undefined): string {
  if (zone == null || zone < 1) return ZONE_COLORS[0];
  if (zone > 6) return ZONE_COLORS[5];
  return ZONE_COLORS[zone - 1];
}

function StatItem({ label, value, unit }: { label: string; value: string | number | null | undefined; unit?: string }) {
  if (value == null || value === '') return null;
  return (
    <div className="flex flex-col gap-0.5">
      <p className="text-xs text-gray-400 dark:text-gray-500">{label}</p>
      <p className="font-semibold text-gray-900 dark:text-white text-sm">
        {value}{unit ? <span className="text-xs text-gray-400 ml-0.5">{unit}</span> : null}
      </p>
    </div>
  );
}

export default function ActivityDetailModal({ activity, workout, onClose }: ActivityDetailModalProps) {
  const [intervals, setIntervals] = useState<ActivityInterval[] | null>(null);
  const [hoveredInterval, setHoveredInterval] = useState<number | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [refreshStatus, setRefreshStatus] = useState('');
  const hoverTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const navigate = useNavigate();

  const handleBarEnter = useCallback((idx: number) => {
    if (hoverTimerRef.current) clearTimeout(hoverTimerRef.current);
    setHoveredInterval(idx);
  }, []);

  const handleBarLeave = useCallback(() => {
    hoverTimerRef.current = setTimeout(() => setHoveredInterval(null), 80);
  }, []);

  useEffect(() => {
    return () => { if (hoverTimerRef.current) clearTimeout(hoverTimerRef.current); };
  }, []);

  // 异步加载完整活动数据（含 icu_intervals）
  useEffect(() => {
    if (!activity) {
      setIntervals(null);
      return;
    }
    // 如果 activity 已有 icu_intervals，直接使用
    if (activity.icu_intervals && activity.icu_intervals.length > 0) {
      setIntervals(activity.icu_intervals);
      return;
    }
    // 否则从 DB 异步加载完整数据
    let cancelled = false;
    getActivityDetailFromDB(activity.id).then(detail => {
      if (!cancelled && detail?.icu_intervals) {
        setIntervals(detail.icu_intervals);
      }
    });
    return () => { cancelled = true; };
  }, [activity]);

  if (!activity && !workout) return null;

  return (
    <DetailDrawer onClose={onClose}>
        {/* 可滚动内容区域，pb-20 为底部 tab 栏留空间 */}
        <div className="flex-1 overflow-y-auto">
        <div className="px-5 pb-20 pt-2">
          {/* ── Activity 部分 ── */}
          {activity && (
            <div className="mb-5">
              <div className="flex items-center gap-3 mb-4">
                <div className="w-10 h-10 rounded-full bg-blue-100 dark:bg-blue-900/30 flex items-center justify-center">
                  <Bike size={20} className="text-blue-600 dark:text-blue-400" />
                </div>
                <div>
                  <h2 className="font-bold text-gray-900 dark:text-white text-base leading-tight">{activity.name}</h2>
                  <p className="text-xs text-gray-400 mt-0.5">
                    {(() => {
                      const d = activity.start_date_local;
                      const date = d.slice(0, 10).replace(/-0?/g, m => m === '-0' ? '/' : '/');
                      const time = d.length > 10 ? d.slice(11, 16) : '';
                      return time ? `${date} ${time}` : date;
                    })()}
                    {activity.trainer && <span className="ml-2 text-orange-400">室内</span>}
                  </p>
                </div>
              </div>

              {/* 核心指标 */}
              <div className="grid grid-cols-3 gap-3 mb-4">
                <div className="bg-blue-50 dark:bg-blue-900/20 rounded-xl p-3 text-center">
                  <p className="text-xs text-gray-500 dark:text-gray-400 mb-1">距离</p>
                  <p className="font-bold text-blue-600 dark:text-blue-400 text-lg">{(activity.distance / 1000).toFixed(1)} <span className="text-xs text-gray-400 font-normal">km</span></p>
                </div>
                <div className="bg-purple-50 dark:bg-purple-900/20 rounded-xl p-3 text-center">
                  <p className="text-xs text-gray-500 dark:text-gray-400 mb-1">时间</p>
                  <p className="font-bold text-purple-600 dark:text-purple-400 text-lg">
                    {(() => {
                      const hours = Math.floor(activity.moving_time / 3600);
                      const minutes = Math.floor((activity.moving_time % 3600) / 60);
                      if (hours > 0) {
                        return <>{hours} <span className="text-xs text-gray-400 font-normal">h</span> {minutes} <span className="text-xs text-gray-400 font-normal">min</span></>;
                      }
                      return <>{minutes} <span className="text-xs text-gray-400 font-normal">min</span></>;
                    })()}
                  </p>
                </div>
                <div className="bg-orange-50 dark:bg-orange-900/20 rounded-xl p-3 text-center">
                  <p className="text-xs text-gray-500 dark:text-gray-400 mb-1">TSS</p>
                  <p className="font-bold text-orange-600 dark:text-orange-400 text-lg">{activity.icu_training_load ?? '-'}</p>
                </div>
              </div>

              {/* AI 按钮组：每日简报 + 活动分析 */}
              <div className="mb-4 flex gap-2">
                <button
                  onClick={async () => {
                    const actDate = activity.start_date_local?.split('T')[0];
                    if (!actDate) return;
                    try {
                      const ctx = await getOrGenerateActivityContext(activity.start_date_local);
                      onClose();
                      navigate(`/ai?tab=context&date=${ctx.date}`);
                    } catch (error) {
                      console.error('生成每日简报失败:', error);
                    }
                  }}
                  className="flex-1 flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl bg-green-50 dark:bg-green-900/20 text-green-600 dark:text-green-400 font-medium text-sm hover:bg-green-100 dark:hover:bg-green-900/40 transition-colors"
                >
                  <RefreshCw size={14} />
                  每日简报
                </button>
                <button
                  onClick={async () => {
                    const overallMetrics = [
                      `活动名称: ${activity.name}`,
                      `日期: ${activity.start_date_local?.split('T')[0] ?? ''}`,
                      activity.moving_time != null ? `时长: ${Math.floor(activity.moving_time / 3600)}h${Math.floor((activity.moving_time % 3600) / 60)}min` : null,
                      activity.distance != null ? `距离: ${(activity.distance / 1000).toFixed(1)}km` : null,
                      activity.icu_average_watts != null ? `平均功率(AP): ${activity.icu_average_watts}W` : null,
                      activity.icu_weighted_avg_watts != null ? `标准化功率(NP): ${activity.icu_weighted_avg_watts}W` : null,
                      activity.icu_ftp != null ? `FTP: ${activity.icu_ftp}W` : null,
                      activity.icu_training_load != null ? `TSS: ${activity.icu_training_load}` : null,
                      activity.icu_intensity != null ? `IF(强度系数): ${activity.icu_intensity.toFixed(2)}` : null,
                      activity.icu_variability_index != null ? `VI(变异指数): ${activity.icu_variability_index.toFixed(2)}` : null,
                      activity.average_heartrate != null ? `平均心率: ${Math.round(activity.average_heartrate)}bpm` : null,
                      activity.max_heartrate != null ? `最大心率: ${Math.round(activity.max_heartrate)}bpm` : null,
                      activity.icu_efficiency_factor != null ? `EF(效率因子): ${activity.icu_efficiency_factor.toFixed(2)}` : null,
                      activity.decoupling != null ? `Decoupling(脱钩率): ${activity.decoupling.toFixed(1)}%` : null,
                      activity.average_cadence != null ? `平均踏频: ${Math.round(activity.average_cadence)}rpm` : null,
                      activity.total_elevation_gain != null ? `爬升: ${Math.round(activity.total_elevation_gain)}m` : null,
                      activity.icu_ctl != null ? `当日CTL: ${activity.icu_ctl}` : null,
                      activity.icu_atl != null ? `当日ATL: ${activity.icu_atl}` : null,
                      activity.trainer != null ? `场地: ${activity.trainer ? '室内' : '户外'}` : null,
                      activity.icu_max_wbal_depletion != null ? `W'bal最大消耗: ${Math.round(activity.icu_max_wbal_depletion)}kJ` : null,
                      activity.icu_joules_above_ftp != null ? `FTP以上做功: ${Math.round(activity.icu_joules_above_ftp / 1000)}kJ` : null,
                    ].filter(Boolean).join('\n');

                    let zoneSection = '';
                    const zoneTimes = activity.icu_zone_times;
                    if (Array.isArray(zoneTimes) && zoneTimes.length > 0) {
                      const zoneLines = zoneTimes
                        .filter((zt: any) => zt.id && zt.secs > 0)
                        .map((zt: any) => `${zt.id}: ${Math.round(zt.secs / 60)}min`)
                        .join(', ');
                      if (zoneLines) zoneSection = `\n功率区间分布: ${zoneLines}`;
                    }

                    let hrZoneSection = '';
                    const hrZoneTimes = activity.icu_hr_zone_times;
                    if (Array.isArray(hrZoneTimes) && hrZoneTimes.length > 0) {
                      const hrZoneLabels = ['Z1', 'Z2', 'Z3', 'Z4', 'Z5'];
                      const hrZoneLines = hrZoneTimes
                        .map((secs: number, idx: number) => secs > 0 ? `${hrZoneLabels[idx] ?? `Z${idx + 1}`}: ${Math.round(secs / 60)}min` : null)
                        .filter(Boolean)
                        .join(', ');
                      if (hrZoneLines) hrZoneSection = `\n心率区间分布: ${hrZoneLines}`;
                    }

                    let intervalSection = '';
                    if (intervals && intervals.length > 0) {
                      const intervalLines = intervals.map((intv, idx) => {
                        const parts = [
                          `区间${idx + 1}${intv.label ? ` (${intv.label})` : ''}${intv.type ? ` [${intv.type}]` : ''}`,
                          intv.moving_time != null ? `时长:${Math.floor(intv.moving_time / 60)}min${intv.moving_time % 60}s` : null,
                          intv.average_watts != null ? `AP:${Math.round(intv.average_watts)}W` : null,
                          intv.weighted_average_watts != null ? `NP:${Math.round(intv.weighted_average_watts)}W` : null,
                          intv.max_watts != null ? `峰值:${Math.round(intv.max_watts)}W` : null,
                          intv.average_heartrate != null ? `HR:${Math.round(intv.average_heartrate)}bpm` : null,
                          intv.max_heartrate != null ? `HRmax:${Math.round(intv.max_heartrate)}bpm` : null,
                          intv.average_cadence != null ? `踏频:${Math.round(intv.average_cadence)}rpm` : null,
                          intv.zone != null ? `Z${intv.zone}` : null,
                          intv.training_load != null ? `TSS:${intv.training_load.toFixed(1)}` : null,
                          intv.wbal_start != null && intv.wbal_end != null ? `W'bal:${Math.round(intv.wbal_start)}->${Math.round(intv.wbal_end)}kJ` : null,
                        ].filter(Boolean).join(' | ');
                        return parts;
                      });
                      intervalSection = '\n\n## 间歇区间数据\n' + intervalLines.join('\n');
                    }

                    const taskPrompt = [
                      '## 活动整体指标',
                      overallMetrics + zoneSection + hrZoneSection,
                      intervalSection,
                      '',
                      '请根据以上背景信息和活动数据生成骑行分析报告。',
                    ].join('\n');

                    const activityDate = activity.start_date_local?.split('T')[0] ?? '';
                    const activityId = activity.id;

                    // 先查找已有报告（同步检查，不阻塞）
                    const existing = await aiReportStore.findExistingReport('activity_report', activityId);
                    if (existing) {
                      onClose();
                      navigate(`/ai?reportId=${existing.id}`);
                      return;
                    }

                    // 立即提交并跳转，每日简报在 generateReport 中自动获取
                    aiReportStore.submitReport({
                      id: generateReportId(),
                      type: 'activity_report',
                      title: `${activity.name} (${activityDate})`,
                      prompt: taskPrompt,
                      bindingKey: activityId,
                      needsContext: true,
                      contextDate: activity.start_date_local,
                    });
                    onClose();
                    navigate('/ai');
                  }}
                  className="flex-1 flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl bg-purple-50 dark:bg-purple-900/20 text-purple-600 dark:text-purple-400 font-medium text-sm hover:bg-purple-100 dark:hover:bg-purple-900/40 transition-colors"
                >
                  <Sparkles size={14} />
                  活动分析
                </button>
              </div>

              {/* 间歇区间柱状图 + 共用数据面板 */}
              {(() => {
                const hasIntervals = intervals && intervals.length > 0;
                const hovered = hasIntervals && hoveredInterval != null ? intervals[hoveredInterval] : null;

                // 共用数据：悬浮时显示区间数据，否则显示活动整体数据
                const panelData = hovered ? {
                  title: hovered.label || hovered.type || `区间 ${(hoveredInterval ?? 0) + 1}`,
                  power: hovered.average_watts != null ? Math.round(hovered.average_watts) : null,
                  normalizedPower: hovered.weighted_average_watts != null ? Math.round(hovered.weighted_average_watts) : null,
                  heartrate: hovered.average_heartrate != null ? Math.round(hovered.average_heartrate) : null,
                  maxHeartrate: hovered.max_heartrate != null ? Math.round(hovered.max_heartrate) : null,
                  cadence: hovered.average_cadence != null ? Math.round(hovered.average_cadence) : null,
                  speed: hovered.average_speed != null ? (hovered.average_speed * 3.6).toFixed(1) : null,
                  distance: hovered.distance != null ? (hovered.distance / 1000).toFixed(2) : null,
                  duration: hovered.moving_time,
                  elevation: hovered.total_elevation_gain != null ? Math.round(hovered.total_elevation_gain) : null,
                } : {
                  title: null,
                  power: activity.icu_average_watts,
                  normalizedPower: activity.icu_weighted_avg_watts,
                  heartrate: activity.average_heartrate != null ? Math.round(activity.average_heartrate) : null,
                  maxHeartrate: activity.max_heartrate != null ? Math.round(activity.max_heartrate) : null,
                  cadence: activity.average_cadence != null ? Math.round(activity.average_cadence) : null,
                  speed: activity.average_speed != null ? (activity.average_speed * 3.6).toFixed(1) : null,
                  distance: activity.distance != null ? (activity.distance / 1000).toFixed(1) : null,
                  duration: activity.moving_time,
                  elevation: activity.total_elevation_gain != null ? Math.round(activity.total_elevation_gain) : null,
                };

                return (
                  <>
                    {/* 柱状图（仅有间歇数据时显示） */}
                    {hasIntervals && (() => {
                      const maxWatts = Math.max(...intervals.map(i => i.average_watts || 0));
                      const totalTime = intervals.reduce((sum, i) => sum + (i.moving_time || 0), 0);

                      return (
                        <div className="mb-3">
                          {/* 功率区间图例 + FTP */}
                          <div className="flex items-center gap-2 mb-2 flex-wrap">
                            {['Z1', 'Z2', 'Z3', 'Z4', 'Z5', 'Z6'].map((zoneLabel, idx) => (
                              <div key={zoneLabel} className="flex items-center gap-1">
                                <div className="w-2.5 h-2.5 rounded-sm" style={{ backgroundColor: ZONE_COLORS[idx] }} />
                                <span className="text-[10px] text-gray-400">{zoneLabel}</span>
                              </div>
                            ))}
                            {activity.icu_ftp && (
                              <span className="text-[10px] text-gray-400 ml-auto">FTP {activity.icu_ftp} W</span>
                            )}
                          </div>

                          <div
                            className="flex items-end gap-[1px] w-full"
                            style={{ height: 120 }}
                            onMouseLeave={handleBarLeave}
                          >
                            {intervals.map((interval, idx) => {
                              const heightPercent = maxWatts > 0 ? ((interval.average_watts || 0) / maxWatts) * 100 : 0;
                              const flexGrow = totalTime > 0 ? (interval.moving_time || 0) / totalTime : 1 / intervals.length;

                              return (
                                <div
                                  key={idx}
                                  className="rounded-t-sm cursor-pointer transition-opacity duration-150 min-w-[3px]"
                                  style={{
                                    height: `${Math.max(heightPercent, 2)}%`,
                                    flex: `${flexGrow} 1 0%`,
                                    backgroundColor: getZoneColor(interval.zone),
                                    opacity: hoveredInterval != null && hoveredInterval !== idx ? 0.4 : 1,
                                  }}
                                  onMouseEnter={() => handleBarEnter(idx)}
                                />
                              );
                            })}
                          </div>
                        </div>
                      );
                    })()}

                    {/* 共用数据面板（始终显示） */}
                    <div className="bg-gray-50 dark:bg-[#2a2b35] rounded-xl p-3 mb-3">
                      <div className="flex items-center gap-1.5 mb-2">
                        <Activity size={13} className="text-green-500" />
                        <p className="text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wide">
                          {panelData.title ?? '数据概览'}
                        </p>
                      </div>
                      <div className="grid grid-cols-3 gap-3">
                        <StatItem label="平均功率" value={panelData.power} unit="W" />
                        <StatItem label="标准化功率" value={panelData.normalizedPower} unit="W" />
                        <StatItem label="速度" value={panelData.speed} unit="km/h" />
                        <StatItem label="平均心率" value={panelData.heartrate} unit="bpm" />
                        <StatItem label="最大心率" value={panelData.maxHeartrate} unit="bpm" />
                        <StatItem label="踏频" value={panelData.cadence} unit="rpm" />
                        <StatItem label="距离" value={panelData.distance} unit="km" />
                        {panelData.duration != null && (
                          <div className="flex flex-col gap-0.5">
                            <p className="text-xs text-gray-400 dark:text-gray-500">时间</p>
                            <p className="font-semibold text-gray-900 dark:text-white text-sm">
                              <DurationDisplay seconds={panelData.duration} />
                            </p>
                          </div>
                        )}
                        <StatItem label="爬升" value={panelData.elevation} unit="m" />
                      </div>
                    </div>
                  </>
                );
              })()}

              {/* 仅整体展示的指标 */}
              {(activity.icu_variability_index || activity.icu_intensity || activity.icu_efficiency_factor) && (
                <div className="mb-3">
                  <div className="flex items-center gap-1.5 mb-2">
                    <Zap size={13} className="text-yellow-500" />
                    <p className="text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wide">功率分析</p>
                  </div>
                  <div className="grid grid-cols-3 gap-3">
                    <StatItem label="变异指数" value={activity.icu_variability_index?.toFixed(2)} />
                    <StatItem label="强度系数" value={activity.icu_intensity != null ? (activity.icu_intensity > 1 ? (activity.icu_intensity / 100).toFixed(2) : activity.icu_intensity.toFixed(2)) : null} />
                    <StatItem label="效率系数" value={activity.icu_efficiency_factor?.toFixed(2)} />
                  </div>
                </div>
              )}

              {/* 心率分析（仅整体） */}
              {(activity.icu_power_hr || activity.decoupling != null) && (
                <div className="mb-3">
                  <div className="flex items-center gap-1.5 mb-2">
                    <Heart size={13} className="text-red-500" />
                    <p className="text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wide">心率分析</p>
                  </div>
                  <div className="grid grid-cols-3 gap-3">
                    <StatItem label="功率/心率" value={activity.icu_power_hr?.toFixed(2)} />
                    <StatItem label="退耦合" value={activity.decoupling != null ? `${activity.decoupling.toFixed(1)}%` : null} />
                  </div>
                </div>
              )}

              {/* 其他（仅整体） */}
              {activity.calories && (
                <div className="mb-3">
                  <div className="flex items-center gap-1.5 mb-2">
                    <Activity size={13} className="text-green-500" />
                    <p className="text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wide">其他</p>
                  </div>
                  <div className="grid grid-cols-3 gap-3">
                    <StatItem label="卡路里" value={activity.calories} unit="kcal" />
                  </div>
                </div>
              )}

              {/* 训练负荷 */}
              {(activity.icu_ctl || activity.icu_atl) && (
                <div>
                  <div className="flex items-center gap-1.5 mb-2">
                    <TrendingUp size={13} className="text-blue-500" />
                    <p className="text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wide">训练状态</p>
                  </div>
                  <div className="grid grid-cols-3 gap-3">
                    <StatItem label="体能 CTL" value={activity.icu_ctl != null ? Math.round(activity.icu_ctl) : null} />
                    <StatItem label="疲劳 ATL" value={activity.icu_atl != null ? Math.round(activity.icu_atl) : null} />
                    <StatItem label="状态 TSB" value={activity.icu_ctl != null && activity.icu_atl != null ? Math.round(activity.icu_ctl - activity.icu_atl) : null} />
                  </div>
                </div>
              )}
            </div>
          )}

          {/* 更新活动数据按钮 */}
          {activity && (
            <div className="mt-4 pt-4 border-t border-gray-100 dark:border-gray-800">
              <button
                onClick={async () => {
                  if (isRefreshing) return;
                  setIsRefreshing(true);
                  setRefreshStatus('');
                  try {
                    const updated = await syncSingleActivity(activity.id);
                    if (updated) {
                      setRefreshStatus('✅ 数据已更新，请重新打开查看');
                    }
                  } catch (error) {
                    setRefreshStatus(`❌ 更新失败: ${error}`);
                  } finally {
                    setIsRefreshing(false);
                  }
                }}
                disabled={isRefreshing}
                className={`w-full flex items-center justify-center gap-2 px-4 py-2 rounded-xl text-sm font-medium transition-colors ${
                  isRefreshing
                    ? 'bg-gray-100 dark:bg-gray-800 text-gray-400 cursor-not-allowed'
                    : 'bg-gray-50 dark:bg-[#2a2b35] text-gray-600 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-700'
                }`}
              >
                <RefreshCw size={14} className={isRefreshing ? 'animate-spin' : ''} />
                {isRefreshing ? '更新中...' : '更新活动数据'}
              </button>
              {refreshStatus && (
                <p className={`text-xs text-center mt-2 ${
                  refreshStatus.startsWith('✅') ? 'text-green-600 dark:text-green-400' : 'text-red-500'
                }`}>
                  {refreshStatus}
                </p>
              )}
            </div>
          )}

          {/* 分隔线（配对时显示） */}
          {activity && workout && (
            <div className="border-t border-dashed border-gray-200 dark:border-gray-700 my-4" />
          )}

          {/* ── Workout 部分 ── */}
          {workout && (
            <div>
              <div className="flex items-center gap-3 mb-4">
                <div className="w-10 h-10 rounded-full bg-purple-100 dark:bg-purple-900/30 flex items-center justify-center">
                  <Flame size={20} className="text-purple-600 dark:text-purple-400" />
                </div>
                <div>
                  <p className="text-xs text-purple-500 font-semibold mb-0.5">训练计划</p>
                  <h2 className="font-bold text-gray-900 dark:text-white text-base leading-tight">{workout.name}</h2>
                  <p className="text-xs text-gray-400 mt-0.5">
                    {new Date(workout.start_date_local + 'T00:00:00').toLocaleDateString('zh-CN', {
                      year: 'numeric', month: 'numeric', day: 'numeric',
                    })}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 mb-4">
                {workout.moving_time != null && (
                  <div className="bg-purple-50 dark:bg-purple-900/20 rounded-xl p-3 text-center">
                    <p className="text-xs text-gray-500 dark:text-gray-400 mb-1">计划时长</p>
                    <p className="font-bold text-purple-600 dark:text-purple-400 text-lg">
                      {(() => {
                        const hours = Math.floor(workout.moving_time / 3600);
                        const minutes = Math.floor((workout.moving_time % 3600) / 60);
                        if (hours > 0) {
                          return <>{hours} <span className="text-xs text-gray-400 font-normal">h</span> {minutes} <span className="text-xs text-gray-400 font-normal">min</span></>;
                        }
                        return <>{minutes} <span className="text-xs text-gray-400 font-normal">min</span></>;
                      })()}
                    </p>
                  </div>
                )}
                {workout.icu_training_load != null && (
                  <div className="bg-orange-50 dark:bg-orange-900/20 rounded-xl p-3 text-center">
                    <p className="text-xs text-gray-500 dark:text-gray-400 mb-1">计划 TSS</p>
                    <p className="font-bold text-orange-600 dark:text-orange-400 text-lg">{workout.icu_training_load}</p>
                  </div>
                )}
              </div>

              {workout.description && (
                <div className="bg-gray-50 dark:bg-[#2a2b35] rounded-xl p-3">
                  <p className="text-xs text-gray-400 mb-1">训练描述</p>
                  <p className="text-sm text-gray-700 dark:text-gray-300 whitespace-pre-wrap leading-relaxed">{workout.description}</p>
                </div>
              )}
            </div>
          )}

        </div>
        </div>
    </DetailDrawer>
  );
}
