import { useState, useEffect, useCallback, useSyncExternalStore, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Sparkles, Loader2, Trash2, FileText, RefreshCw, Calendar } from 'lucide-react';
import { getAiReports, deleteAiReport, invalidateAiReportsCache, getAllDailyContexts, deleteDailyContext, saveAiReport, updateAiReportReply, type AiReport } from '../lib/db';
import { aiReportStore, REPORT_TYPE_LABELS, REPORT_TYPE_EMOJIS, rebuildPrompt, composeTaskPrompt } from '../lib/aiReportStore';
import { getOrGenerateDailyContext } from '../lib/contextService';
import { createSession, sendMessage } from '../lib/llm';
import { parseStructuredReport } from '../types/structuredReport';
import MarkdownContent from '../components/MarkdownContent';
import StructuredReportView from '../components/StructuredReportView';
import DetailDrawer from '../components/DetailDrawer';
import ApplyWorkoutSuggestions from '../components/ApplyWorkoutSuggestions';
import { syncWorkoutsToDB } from '../lib/db';
import { bulkUpsertWorkouts, fetchPlannedWorkouts, generateExternalId } from '../lib/intervals';
import { loadApiConfig } from '../lib/config';
import type { DailyContext, PlannedWorkout } from '../types/intervals';

/** 智能渲染报告内容：自动检测 JSON 结构化报告或 Markdown */
function ReportContent({ reply }: { reply: string }) {
  const structuredReport = parseStructuredReport(reply);
  if (structuredReport) {
    return <StructuredReportView report={structuredReport} />;
  }
  return <MarkdownContent content={reply} />;
}

function formatTimeAgo(dateStr: string): string {
  const diff = Date.now() - new Date(dateStr).getTime();
  const minutes = Math.floor(diff / 60000);
  if (minutes < 1) return '刚刚';
  if (minutes < 60) return `${minutes}分钟前`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}小时前`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}天前`;
  return new Date(dateStr).toLocaleDateString('zh-CN', { month: 'short', day: 'numeric' });
}

type SubTab = 'reports' | 'context';

export default function AiReports() {
  const [searchParams, setSearchParams] = useSearchParams();
  const activeTab: SubTab = searchParams.get('tab') === 'context' ? 'context' : 'reports';
  const highlightDate = searchParams.get('date');
  const reportIdParam = searchParams.get('reportId');

  const switchTab = (tab: SubTab) => {
    const params = new URLSearchParams();
    if (tab !== 'reports') params.set('tab', tab);
    setSearchParams(params, { replace: true });
  };

  // ============================================================
  // AI 报告子 Tab 状态
  // ============================================================
  const [reports, setReports] = useState<AiReport[]>([]);
  const [activeReport, setActiveReport] = useState<AiReport | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [, setIsGenerating] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [isRegenerating, setIsRegenerating] = useState(false);
  const [showApplySuggestions, setShowApplySuggestions] = useState(false);
  const generatingReportIdRef = useRef<string | null>(null);
  const prevDataVersionRef = useRef<number | null>(null);

  const dataVersion = useSyncExternalStore(
    useCallback((cb: () => void) => aiReportStore.subscribe(cb), []),
    useCallback(() => aiReportStore.getDataVersion(), []),
  );

  const loadReports = useCallback(async () => {
    const data = await getAiReports(50);
    setReports(data);
    setIsLoading(false);
  }, []);

  useEffect(() => {
    loadReports();
  }, [loadReports]);

  // URL 参数指定报告 ID 时自动打开（仅在用户主动导航时触发，不在总览页自动弹出）
  useEffect(() => {
    if (reportIdParam && reports.length > 0 && !activeReport) {
      const target = reports.find(r => r.id === reportIdParam);
      if (target) {
        // 只有非 generating 状态的报告才自动打开详情页
        if (target.status !== 'generating') {
          setActiveReport(target);
        }
        // 清除 reportId 参数
        const params = new URLSearchParams(searchParams);
        params.delete('reportId');
        setSearchParams(params, { replace: true });
      }
    }
  }, [reportIdParam, reports, activeReport, searchParams, setSearchParams]);

  useEffect(() => {
    if (prevDataVersionRef.current !== null && prevDataVersionRef.current !== dataVersion) {
      loadReports().then(() => {
        // 如果当前有打开的报告详情且处于 generating 状态，自动刷新其内容
        if (activeReport && activeReport.status === 'generating') {
          getAiReports(50).then(freshReports => {
            const updated = freshReports.find(r => r.id === activeReport.id);
            if (updated && updated.status !== 'generating') {
              setActiveReport(updated);
            }
          });
        }
      });
    }
    prevDataVersionRef.current = dataVersion;
  }, [dataVersion, loadReports, activeReport]);

  useEffect(() => {
    const pending = aiReportStore.consumePending();
    if (!pending) return;

    setIsGenerating(true);
    generatingReportIdRef.current = pending.id;
    setActiveReport({
      id: pending.id,
      type: pending.type,
      title: pending.title,
      prompt: pending.prompt,
      system_prompt: '',
      reply: null,
      status: 'generating',
      error_message: null,
      created_at: new Date().toISOString(),
    });

    aiReportStore.generateReport(pending).then(result => {
      if (generatingReportIdRef.current === pending.id) {
        setActiveReport(result);
      }
      setIsGenerating(false);
      generatingReportIdRef.current = null;
    });
  }, [dataVersion]);

  const openReport = (reportId: string) => {
    const report = reports.find(r => r.id === reportId);
    if (report) {
      setActiveContext(null);
      setActiveReport(report);
    }
  };

  const closeDetail = () => setActiveReport(null);

  const handleRegenerate = async () => {
    if (!activeReport || isRegenerating) return;
    setIsRegenerating(true);
    try {
      const { prompt } = await rebuildPrompt(activeReport);
      const renderMode = aiReportStore.getRenderMode();
      const systemPrompt = composeTaskPrompt(activeReport.type, renderMode);
      // 更新报告的 prompt 和 system_prompt
      const updated = {
        ...activeReport,
        prompt,
        system_prompt: systemPrompt,
        reply: null,
        status: 'generating' as const,
        error_message: null,
      };
      setActiveReport(updated);
      await saveAiReport({ ...updated });
      invalidateAiReportsCache();

      // 调用 LLM 重新生成
      const session = createSession(updated.system_prompt);
      const reply = await sendMessage(session, prompt);
      await updateAiReportReply(activeReport.id, reply, 'done');
      invalidateAiReportsCache();

      const doneReport = { ...updated, reply, status: 'done' as const, error_message: null };
      setActiveReport(doneReport);
      aiReportStore.bumpVersion();
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : '未知错误';
      if (activeReport) {
        await updateAiReportReply(activeReport.id, null, 'error', errorMessage);
        invalidateAiReportsCache();
        setActiveReport(prev => prev ? { ...prev, status: 'error' as const, error_message: errorMessage } : null);
      }
    } finally {
      setIsRegenerating(false);
    }
  };

  const handleDelete = async () => {
    if (!activeReport || isDeleting) return;
    setIsDeleting(true);
    const success = await deleteAiReport(activeReport.id);
    if (success) {
      invalidateAiReportsCache();
      setActiveReport(null);
      loadReports();
    }
    setIsDeleting(false);
  };

  // 应用训练建议
  const handleApplyWorkoutSuggestions = async (workouts: PlannedWorkout[]) => {
    // 为每个 workout 生成 external_id
    const workoutsWithExternalId = workouts.map(w => ({
      ...w,
      external_id: generateExternalId(),
    }));

    // 保存到本地数据库
    await syncWorkoutsToDB(workoutsWithExternalId);

    // 异步同步到 intervals.icu
    const config = loadApiConfig();
    if (config.athleteId && config.apiKey) {
      try {
        await bulkUpsertWorkouts(config.athleteId, config.apiKey, workoutsWithExternalId.map(w => {
          const dateStr = w.start_date_local.includes('T') ? w.start_date_local : w.start_date_local + 'T00:00:00';
          return {
            name: w.name,
            description: w.description || '',
            type: 'Ride',
            category: 'WORKOUT',
            start_date_local: dateStr,
            external_id: w.external_id!,
          };
        }));

        // 重新获取 workouts 列表以获取准确的 TSS 和时长
        const pastDate = new Date();
        pastDate.setDate(pastDate.getDate() - 30);
        const futureDate = new Date();
        futureDate.setDate(futureDate.getDate() + 30);
        const pastStr = pastDate.toISOString().split('T')[0];
        const futureStr = futureDate.toISOString().split('T')[0];

        const freshWorkouts = await fetchPlannedWorkouts(config.athleteId, config.apiKey, pastStr, futureStr);
        await syncWorkoutsToDB(freshWorkouts);
      } catch (error) {
        console.warn('同步到 intervals.icu 失败:', error);
      }
    }
  };


  // ============================================================
  // 每日简报子 Tab 状态
  // ============================================================
  const [contexts, setContexts] = useState<DailyContext[]>([]);
  const [activeContext, setActiveContext] = useState<DailyContext | null>(null);
  const [isContextLoading, setIsContextLoading] = useState(true);
  const [isContextDeleting, setIsContextDeleting] = useState(false);
  const [isContextRegenerating, setIsContextRegenerating] = useState(false);
  const contextLoadedRef = useRef(false);

  const loadContexts = useCallback(async () => {
    setIsContextLoading(true);
    const data = await getAllDailyContexts(50);
    setContexts(data);
    setIsContextLoading(false);
  }, []);

  // 切换到每日简报 Tab 时加载数据
  useEffect(() => {
    if (activeTab === 'context' && !contextLoadedRef.current) {
      contextLoadedRef.current = true;
      loadContexts();
    }
  }, [activeTab, loadContexts]);

  // dataVersion 变化时刷新每日简报列表（后台生成每日简报后自动更新）
  useEffect(() => {
    if (contextLoadedRef.current) {
      loadContexts();
    }
  }, [dataVersion, loadContexts]);

  // URL 参数指定日期时自动打开对应报告
  useEffect(() => {
    if (activeTab === 'context' && highlightDate && contexts.length > 0) {
      const target = contexts.find(c => c.date === highlightDate);
      if (target) {
        setActiveContext(target);
        // 清除 date 参数，避免重复触发
        const params = new URLSearchParams(searchParams);
        params.delete('date');
        setSearchParams(params, { replace: true });
      }
    }
  }, [activeTab, highlightDate, contexts, searchParams, setSearchParams]);

  const handleContextDelete = async () => {
    if (!activeContext || isContextDeleting) return;
    setIsContextDeleting(true);
    const success = await deleteDailyContext(activeContext.date);
    if (success) {
      setActiveContext(null);
      loadContexts();
    }
    setIsContextDeleting(false);
  };

  return (
    <div className="flex flex-col h-full">
      {/* 页面头部 + 子 Tab 切换 */}
      <div className="flex-shrink-0 px-4 pt-4 pb-0">
        {/* 子 Tab 切换 */}
        <div className="flex gap-1 bg-gray-100 dark:bg-[#1a1b22] rounded-lg p-0.5">
          <button
            onClick={() => switchTab('reports')}
            className={`flex-1 flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
              activeTab === 'reports'
                ? 'bg-white dark:bg-[#2a2b35] text-purple-600 dark:text-purple-400 shadow-sm'
                : 'text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-300'
            }`}
          >
            <Sparkles size={13} />
            AI 分析
          </button>
          <button
            onClick={() => switchTab('context')}
            className={`flex-1 flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
              activeTab === 'context'
                ? 'bg-white dark:bg-[#2a2b35] text-green-600 dark:text-green-400 shadow-sm'
                : 'text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-300'
            }`}
          >
            <FileText size={13} />
            每日简报
          </button>
        </div>
      </div>

      {/* ============================================================ */}
      {/* AI 分析子页 */}
      {/* ============================================================ */}
      {activeTab === 'reports' && (
        <div className="flex-1 overflow-y-auto px-4 pb-20 mt-2">
          {isLoading ? (
            <div className="flex items-center justify-center py-20">
              <Loader2 size={24} className="text-gray-400 animate-spin" />
            </div>
          ) : reports.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-20 gap-3">
              <span className="text-4xl">🤖</span>
              <span className="text-sm text-gray-500 dark:text-gray-400">还没有 AI 报告</span>
              <span className="text-xs text-gray-400">在首页、活动详情、活动列表或训练计划页面点击 AI 按钮即可生成</span>
            </div>
          ) : (
            <div className="space-y-2">
              {reports.map(report => (
                <button
                  key={report.id}
                  onClick={() => openReport(report.id)}
                  className="w-full text-left bg-white dark:bg-[#1f2028] rounded-xl p-3.5 border border-gray-100 dark:border-[#2e303a] hover:border-purple-200 dark:hover:border-purple-800/50 transition-colors"
                >
                  <div className="flex items-start gap-2.5">
                    <span className="text-lg mt-0.5">{REPORT_TYPE_EMOJIS[report.type]}</span>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-semibold text-gray-900 dark:text-white truncate">
                          {report.title}
                        </span>
                        {report.status === 'generating' && (
                          <Loader2 size={12} className="text-purple-500 animate-spin shrink-0" />
                        )}
                        {report.status === 'error' && (
                          <span className="text-[10px] text-red-400 shrink-0">失败</span>
                        )}
                      </div>
                      <div className="flex items-center gap-2 mt-0.5">
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-purple-50 dark:bg-purple-900/20 text-purple-500 dark:text-purple-400 font-medium">
                          {REPORT_TYPE_LABELS[report.type]}
                        </span>
                        <span className="text-[10px] text-gray-400">
                          {new Date(report.created_at).toLocaleDateString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
                        </span>
                      </div>
                    </div>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ============================================================ */}
      {/* 每日简报子页 */}
      {/* ============================================================ */}
      {activeTab === 'context' && (
        <div className="flex-1 overflow-y-auto px-4 pb-20 mt-2">
          {isContextLoading ? (
            <div className="flex items-center justify-center py-20">
              <Loader2 size={24} className="text-gray-400 animate-spin" />
            </div>
          ) : contexts.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-20 gap-3">
              <span className="text-4xl">📋</span>
              <span className="text-sm text-gray-500 dark:text-gray-400">还没有每日简报</span>
              <span className="text-xs text-gray-400">点击上方按钮生成今天的每日简报，或在首页/活动详情中生成</span>
            </div>
          ) : (
            <div className="space-y-2">
              {contexts.map(ctx => (
                <button
                  key={ctx.date}
                  onClick={() => { setActiveReport(null); setActiveContext(ctx); }}
                  className="w-full text-left bg-white dark:bg-[#1f2028] rounded-xl p-3.5 border border-gray-100 dark:border-[#2e303a] hover:border-green-200 dark:hover:border-green-800/50 transition-colors"
                >
                  <div className="flex items-start gap-2.5">
                    <span className="text-lg mt-0.5">📋</span>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-semibold text-gray-900 dark:text-white">
                          {ctx.date}
                        </span>
                      </div>
                      <div className="flex items-center gap-2 mt-0.5">
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-green-50 dark:bg-green-900/20 text-green-500 dark:text-green-400 font-medium">
                          每日简报
                        </span>
                        <span className="text-[10px] text-gray-400">
                          {new Date(ctx.generated_at).toLocaleDateString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
                        </span>
                        <span className="text-[10px] text-gray-400">
                          {ctx.content.length} 字
                        </span>
                      </div>
                    </div>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ============================================================ */}
      {/* AI 报告详情弹窗（底部抽屉式） */}
      {/* ============================================================ */}
      {activeReport && (
        <DetailDrawer onClose={closeDetail}>
            <div className="flex-shrink-0 px-5 pb-3 border-b border-gray-100 dark:border-[#2e303a]">
              <div className="flex items-center gap-2">
                <span className="text-lg">{REPORT_TYPE_EMOJIS[activeReport.type]}</span>
                <div className="flex-1 min-w-0">
                  <h3 className="text-sm font-bold text-gray-900 dark:text-white truncate">
                    {activeReport.title}
                  </h3>
                  <div className="flex items-center gap-2 mt-0.5">
                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-purple-50 dark:bg-purple-900/20 text-purple-500 dark:text-purple-400 font-medium">
                      {REPORT_TYPE_LABELS[activeReport.type]}
                    </span>
                    <span className="text-[10px] text-gray-400">
                      {formatTimeAgo(activeReport.created_at)}
                    </span>
                  </div>
                </div>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto px-5 py-4 pb-20">
              {activeReport.status === 'generating' ? (
                <div className="flex flex-col items-center justify-center py-16 gap-3">
                  <Loader2 size={28} className="text-purple-500 animate-spin" />
                  <span className="text-sm text-gray-500 dark:text-gray-400">
                    {aiReportStore.getGenerationPhase() === 'context'
                      ? '正在生成每日简报...'
                      : aiReportStore.getGenerationPhase() === 'generating'
                      ? '正在生成分析报告...'
                      : 'AI 正在生成报告...'}
                  </span>
                  <span className="text-xs text-gray-400">
                    {aiReportStore.getGenerationPhase() === 'context'
                      ? '首次生成需要分析近期训练数据'
                      : '你可以浏览其他页面，稍后回来查看'}
                  </span>
                </div>
              ) : activeReport.status === 'error' ? (
                <div className="flex flex-col items-center justify-center py-16 gap-3">
                  <span className="text-3xl">❌</span>
                  <span className="text-sm text-red-500">生成失败</span>
                  <span className="text-xs text-gray-400">{activeReport.error_message}</span>
                </div>
              ) : activeReport.reply ? (
                <ReportContent reply={activeReport.reply} />
              ) : (
                <div className="text-center py-16 text-gray-400 text-sm">暂无内容</div>
              )}

              {activeReport.status !== 'generating' && (
                <div className="mt-6 pt-4 border-t border-gray-100 dark:border-gray-800 space-y-2">
                  {/* 计划评价报告：应用训练建议 */}
                  {activeReport.type === 'plan_advice' && activeReport.reply && (
                    <button
                      onClick={() => setShowApplySuggestions(true)}
                      className="w-full flex items-center justify-center gap-2 px-4 py-2.5 bg-purple-600 hover:bg-purple-700 text-white rounded-lg transition-colors text-sm"
                    >
                      <Calendar size={16} />
                      应用训练建议
                    </button>
                  )}
                  <button
                    onClick={handleRegenerate}
                    disabled={isRegenerating}
                    className="w-full flex items-center justify-center gap-2 px-4 py-2.5 text-green-600 hover:bg-green-50 dark:hover:bg-green-900/10 rounded-lg transition-colors text-sm disabled:opacity-50"
                  >
                    {isRegenerating ? <Loader2 size={16} className="animate-spin" /> : <RefreshCw size={16} />}
                    {isRegenerating ? '重新生成中...' : '重新生成此报告'}
                  </button>
                  <button
                    onClick={handleDelete}
                    disabled={isDeleting}
                    className="w-full flex items-center justify-center gap-2 px-4 py-2.5 text-red-500 hover:bg-red-50 dark:hover:bg-red-900/10 rounded-lg transition-colors text-sm disabled:opacity-50"
                  >
                    <Trash2 size={16} />
                    {isDeleting ? '删除中...' : '删除此报告'}
                  </button>
                </div>
              )}
            </div>
        </DetailDrawer>
      )}

      {/* ============================================================ */}
      {/* 每日简报详情弹窗（底部抽屉式） */}
      {/* ============================================================ */}
      {activeContext && (
        <DetailDrawer onClose={() => setActiveContext(null)}>
            <div className="flex-shrink-0 px-5 pb-3 border-b border-gray-100 dark:border-[#2e303a]">
              <div className="flex items-center gap-2">
                <span className="text-lg">📋</span>
                <div className="flex-1 min-w-0">
                  <h3 className="text-sm font-bold text-gray-900 dark:text-white">
                    每日简报 ({activeContext.date})
                  </h3>
                  <div className="flex items-center gap-2 mt-0.5">
                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-green-50 dark:bg-green-900/20 text-green-500 dark:text-green-400 font-medium">
                      每日简报
                    </span>
                    <span className="text-[10px] text-gray-400">
                      {new Date(activeContext.generated_at).toLocaleString('zh-CN')}
                    </span>
                  </div>
                </div>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto px-5 py-4 pb-20">
              {activeContext.content.includes('\n\n---\n\n') ? (
                <div className="space-y-4">
                  <details className="group">
                    <summary className="text-xs text-gray-400 uppercase tracking-wide cursor-pointer select-none flex items-center gap-1">
                      <span className="transition-transform group-open:rotate-90">▶</span>
                      数据摘要
                    </summary>
                    <div className="mt-2 text-xs text-gray-600 dark:text-gray-400 whitespace-pre-wrap font-mono bg-gray-50 dark:bg-gray-800/50 rounded-lg p-3">
                      {activeContext.content.split('\n\n---\n\n')[0]}
                    </div>
                  </details>
                  <div className="text-xs text-gray-400 uppercase tracking-wide">AI 分析</div>
                  <div className="text-sm text-gray-700 dark:text-gray-300">
                    <MarkdownContent content={activeContext.content.split('\n\n---\n\n')[1]} />
                  </div>
                </div>
              ) : (
                <div className="text-sm text-gray-700 dark:text-gray-300 whitespace-pre-wrap leading-relaxed font-mono">
                  {activeContext.content}
                </div>
              )}

              {/* 操作按钮 */}
              <div className="mt-6 pt-4 border-t border-gray-100 dark:border-gray-800 space-y-2">
                <button
                  onClick={async () => {
                    setIsContextRegenerating(true);
                    try {
                      const ctx = await getOrGenerateDailyContext(activeContext.date, true);
                      setActiveContext(ctx);
                      await loadContexts();
                    } catch (error) {
                      console.error('重新生成失败:', error);
                    } finally {
                      setIsContextRegenerating(false);
                    }
                  }}
                  disabled={isContextRegenerating}
                  className="w-full flex items-center justify-center gap-2 px-4 py-2.5 text-green-600 hover:bg-green-50 dark:hover:bg-green-900/10 rounded-lg transition-colors text-sm disabled:opacity-50"
                >
                  {isContextRegenerating ? <Loader2 size={16} className="animate-spin" /> : <RefreshCw size={16} />}
                  {isContextRegenerating ? '重新生成中...' : '重新生成此报告'}
                </button>
                <button
                  onClick={handleContextDelete}
                  disabled={isContextDeleting}
                  className="w-full flex items-center justify-center gap-2 px-4 py-2.5 text-red-500 hover:bg-red-50 dark:hover:bg-red-900/10 rounded-lg transition-colors text-sm disabled:opacity-50"
                >
                  <Trash2 size={16} />
                  {isContextDeleting ? '删除中...' : '删除此报告'}
                </button>
              </div>
            </div>
        </DetailDrawer>
      )}

      {/* 应用训练建议弹窗 */}
      {showApplySuggestions && activeReport?.reply && (
        <ApplyWorkoutSuggestions
          reportContent={activeReport.reply}
          onApply={handleApplyWorkoutSuggestions}
          onClose={() => setShowApplySuggestions(false)}
        />
      )}
    </div>
  );
}
