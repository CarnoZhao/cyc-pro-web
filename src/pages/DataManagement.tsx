import { useState, useEffect } from 'react';
import { Save, Database, Sparkles, Settings, X, HardDrive, Cloud } from 'lucide-react';
import { loadApiConfig, saveApiConfig, type ApiConfig } from '../lib/config';
import { loadLlmConfig, saveLlmConfig, type LlmConfig } from '../lib/llmConfig';
import { runFullSync } from '../lib/syncService';
import { getStorageMode, setStorageMode, type StorageMode } from '../lib/db';
import { migrateCloudToLocal, type MigrationProgress } from '../lib/migration';

export default function DataManagement() {
  const [config, setConfig] = useState<ApiConfig>(loadApiConfig());
  const [llmConfig, setLlmConfig] = useState<LlmConfig>(loadLlmConfig());
  const [isLlmSaving, setIsLlmSaving] = useState(false);
  const [llmSaveStatus, setLlmSaveStatus] = useState('');
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [syncStatus, setSyncStatus] = useState<string>('');
  
  // 全量同步参数
  const [oldestDate, setOldestDate] = useState<string>('2025-01-01');

  // 数据存储模式
  const [storageMode, setStorageModeState] = useState<StorageMode>(getStorageMode());
  const [isMigrating, setIsMigrating] = useState(false);
  const [migrationProgress, setMigrationProgress] = useState<string>('');
  const [migrationStatus, setMigrationStatus] = useState<string>('');

  // 加载配置
  useEffect(() => {
    setConfig(loadApiConfig());
  }, []);

  // 保存配置
  const handleSaveConfig = async () => {
    setIsSaving(true);
    try {
      saveApiConfig(config);
      setSyncStatus('✅ 配置已保存');
      setTimeout(() => setSyncStatus(''), 3000);
    } catch (e) {
      setSyncStatus('❌ 保存失败');
    } finally {
      setIsSaving(false);
    }
  };

  // 保存 LLM 配置
  const handleSaveLlmConfig = () => {
    setIsLlmSaving(true);
    try {
      saveLlmConfig(llmConfig);
      setLlmSaveStatus('✅ LLM 配置已保存');
      setTimeout(() => setLlmSaveStatus(''), 3000);
    } catch {
      setLlmSaveStatus('❌ 保存失败');
    } finally {
      setIsLlmSaving(false);
    }
  };

  // 切换存储模式
  const handleStorageModeChange = (mode: StorageMode) => {
    setStorageModeState(mode);
    setStorageMode(mode);
    setMigrationStatus('');
    setMigrationProgress('');
  };

  // 从云端迁移到本地
  const handleMigrateToLocal = async () => {
    if (!confirm('确定要从云端迁移数据到本地数据库吗？这将把 Supabase 中的所有数据复制到 IndexedDB。')) return;

    setIsMigrating(true);
    setMigrationStatus('');
    setMigrationProgress('开始迁移...');

    try {
      await migrateCloudToLocal((progress: MigrationProgress) => {
        const labels: Record<string, string> = {
          activities: '活动数据',
          workouts: '训练计划',
          wellness: '健康数据',
          ai_reports: 'AI 报告',
          daily_context: '每日简报',
          sync_state: '同步状态',
          done: '完成',
        };
        setMigrationProgress(`正在迁移 ${labels[progress.step] || progress.step}... (${progress.count} 条)`);
      });
      setMigrationStatus('✅ 数据迁移完成！当前已切换到本地存储。');
      setMigrationProgress('');
      setTimeout(() => setMigrationStatus(''), 8000);
    } catch (error) {
      console.error(error);
      setMigrationStatus(`❌ 迁移失败: ${error}`);
    } finally {
      setIsMigrating(false);
    }
  };

  // 全量覆盖同步（活动 + 训练计划 + Wellness）
  const handleFullSync = async () => {
    if (!config.athleteId || !config.apiKey) {
      setSyncStatus('❌ 请先填写 Athlete ID 和 API Key');
      return;
    }

    setIsSyncing(true);
    setSyncStatus('正在全量同步...');

    try {
      const result = await runFullSync(oldestDate || '2025-01-01', (progress) => {
        setSyncStatus(`${progress.phase}: ${progress.detail ?? ''}`);
      });
      setSyncStatus(`✅ 全量同步完成！${result.activityCount} 活动 / ${result.workoutCount} 计划 / ${result.wellnessCount} 天 Wellness`);
      setTimeout(() => setSyncStatus(''), 8000);
    } catch (error) {
      console.error(error);
      setSyncStatus(`❌ 同步失败: ${error}`);
    } finally {
      setIsSyncing(false);
    }
  };

  return (
    <div className="p-4 w-full text-left pb-24">

      {/* API 配置卡片 */}
      <div className="bg-white dark:bg-[#1f2028] rounded-2xl p-5 shadow-sm border border-gray-100 dark:border-[#2e303a] mb-6">
        <h2 className="text-lg font-bold text-gray-900 dark:text-white mb-4">API 配置</h2>
        
        <div className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
              Athlete ID
            </label>
            <input
              type="text"
              value={config.athleteId}
              onChange={(e) => setConfig({ ...config, athleteId: e.target.value })}
              className="w-full px-3 py-2 rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-[#2a2b35] text-gray-900 dark:text-white focus:ring-2 focus:ring-purple-500 focus:border-transparent"
              placeholder="例如: i216809"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
              API Key
            </label>
            <input
              type="password"
              value={config.apiKey}
              onChange={(e) => setConfig({ ...config, apiKey: e.target.value })}
              className="w-full px-3 py-2 rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-[#2a2b35] text-gray-900 dark:text-white focus:ring-2 focus:ring-purple-500 focus:border-transparent"
              placeholder="你的 Intervals.icu API Key"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
              Email（用于 Strava 数据同步）
            </label>
            <input
              type="email"
              value={config.email}
              onChange={(e) => setConfig({ ...config, email: e.target.value })}
              className="w-full px-3 py-2 rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-[#2a2b35] text-gray-900 dark:text-white focus:ring-2 focus:ring-purple-500 focus:border-transparent"
              placeholder="你的 Intervals.icu 账号邮箱"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
              Password
            </label>
            <input
              type="password"
              value={config.password}
              onChange={(e) => setConfig({ ...config, password: e.target.value })}
              className="w-full px-3 py-2 rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-[#2a2b35] text-gray-900 dark:text-white focus:ring-2 focus:ring-purple-500 focus:border-transparent"
              placeholder="你的 Intervals.icu 账号密码"
            />
          </div>

          <button
            onClick={handleSaveConfig}
            disabled={isSaving}
            className="w-full flex items-center justify-center gap-2 px-4 py-2.5 bg-purple-600 hover:bg-purple-700 text-white rounded-lg font-medium transition-colors disabled:opacity-50"
          >
            <Save size={18} />
            {isSaving ? '保存中...' : '保存配置'}
          </button>
        </div>
      </div>

      {/* 数据存储模式 */}
      <div className="bg-white dark:bg-[#1f2028] rounded-2xl p-5 shadow-sm border border-gray-100 dark:border-[#2e303a] mb-6">
        <h2 className="text-lg font-bold text-gray-900 dark:text-white mb-4">数据存储</h2>

        <div className="space-y-3">
          <label
            className={`flex items-center gap-3 p-4 rounded-xl border cursor-pointer transition-colors ${
              storageMode === 'cloud'
                ? 'border-purple-300 dark:border-purple-700 bg-purple-50 dark:bg-purple-900/20'
                : 'border-gray-200 dark:border-gray-700 hover:border-gray-300 dark:hover:border-gray-600'
            }`}
          >
            <input
              type="radio"
              name="storageMode"
              value="cloud"
              checked={storageMode === 'cloud'}
              onChange={() => handleStorageModeChange('cloud')}
              className="accent-purple-600"
            />
            <Cloud size={18} className="text-blue-500 flex-shrink-0" />
            <div>
              <div className="text-sm font-semibold text-gray-900 dark:text-white">云端存储 (Supabase)</div>
              <div className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">数据存储在 Supabase 云端，支持多设备访问</div>
            </div>
          </label>

          <label
            className={`flex items-center gap-3 p-4 rounded-xl border cursor-pointer transition-colors ${
              storageMode === 'local'
                ? 'border-purple-300 dark:border-purple-700 bg-purple-50 dark:bg-purple-900/20'
                : 'border-gray-200 dark:border-gray-700 hover:border-gray-300 dark:hover:border-gray-600'
            }`}
          >
            <input
              type="radio"
              name="storageMode"
              value="local"
              checked={storageMode === 'local'}
              onChange={() => handleStorageModeChange('local')}
              className="accent-purple-600"
            />
            <HardDrive size={18} className="text-green-500 flex-shrink-0" />
            <div>
              <div className="text-sm font-semibold text-gray-900 dark:text-white">服务器本地 (SQLite)</div>
              <div className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">数据存储在云服务器本地 SQLite，减少网络消耗</div>
            </div>
          </label>
        </div>

        {storageMode === 'local' && (
          <div className="mt-4 pt-4 border-t border-gray-100 dark:border-[#2e303a]">
            <button
              onClick={handleMigrateToLocal}
              disabled={isMigrating}
              className="w-full flex items-center justify-center gap-2 px-4 py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg font-medium transition-colors disabled:opacity-50"
            >
              <Database size={18} />
              {isMigrating ? '迁移中...' : '从云端迁移数据到本地'}
            </button>
            {migrationProgress && (
              <div className="text-xs text-center py-2 mt-2 text-blue-600 dark:text-blue-400">
                {migrationProgress}
              </div>
            )}
            {migrationStatus && (
              <div className={`text-sm text-center py-2 px-3 rounded-lg mt-2 ${
                migrationStatus.startsWith('✅')
                  ? 'bg-green-100 dark:bg-green-900/30 text-green-700 dark:text-green-400'
                  : 'bg-red-100 dark:bg-red-900/30 text-red-700 dark:text-red-400'
              }`}>
                {migrationStatus}
              </div>
            )}
          </div>
        )}
      </div>

      {/* LLM 配置卡片 */}
      <div className="bg-white dark:bg-[#1f2028] rounded-2xl p-5 shadow-sm border border-gray-100 dark:border-[#2e303a] mb-6">
        <div className="flex items-center gap-2 mb-4">
          <Sparkles size={18} className="text-purple-500" />
          <h2 className="text-lg font-bold text-gray-900 dark:text-white">AI 配置</h2>
        </div>

        <div className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
              API URL
            </label>
            <input
              type="text"
              value={llmConfig.url}
              onChange={(e) => setLlmConfig({ ...llmConfig, url: e.target.value })}
              className="w-full px-3 py-2 rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-[#2a2b35] text-gray-900 dark:text-white focus:ring-2 focus:ring-purple-500 focus:border-transparent text-sm"
              placeholder="https://api.openai.com/v1/chat/completions"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
              API Key
            </label>
            <input
              type="password"
              value={llmConfig.apiKey}
              onChange={(e) => setLlmConfig({ ...llmConfig, apiKey: e.target.value })}
              className="w-full px-3 py-2 rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-[#2a2b35] text-gray-900 dark:text-white focus:ring-2 focus:ring-purple-500 focus:border-transparent text-sm"
              placeholder="sk-..."
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
              模型名称
            </label>
            <input
              type="text"
              value={llmConfig.model}
              onChange={(e) => setLlmConfig({ ...llmConfig, model: e.target.value })}
              className="w-full px-3 py-2 rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-[#2a2b35] text-gray-900 dark:text-white focus:ring-2 focus:ring-purple-500 focus:border-transparent text-sm"
              placeholder="gpt-4o"
            />
          </div>

          <div className="flex gap-2">
            <button
              onClick={handleSaveLlmConfig}
              disabled={isLlmSaving}
              className="flex-1 flex items-center justify-center gap-2 px-4 py-2.5 bg-purple-600 hover:bg-purple-700 text-white rounded-lg font-medium transition-colors disabled:opacity-50"
            >
              <Save size={18} />
              {isLlmSaving ? '保存中...' : '保存 AI 配置'}
            </button>
            <button
              onClick={() => setShowAdvanced(true)}
              className="flex items-center justify-center gap-1.5 px-3 py-2.5 bg-gray-100 dark:bg-gray-800 hover:bg-gray-200 dark:hover:bg-gray-700 text-gray-600 dark:text-gray-300 rounded-lg font-medium transition-colors text-sm"
            >
              <Settings size={16} />
              高级
            </button>
          </div>

          {llmSaveStatus && (
            <div className={`text-sm text-center py-2 px-3 rounded-lg ${
              llmSaveStatus.startsWith('✅')
                ? 'bg-green-100 dark:bg-green-900/30 text-green-700 dark:text-green-400'
                : 'bg-red-100 dark:bg-red-900/30 text-red-700 dark:text-red-400'
            }`}>
              {llmSaveStatus}
            </div>
          )}
        </div>
      </div>

      {/* 高级配置弹窗 */}
      {showAdvanced && (
        <div className="fixed inset-0 z-50 flex items-end justify-center" onClick={() => setShowAdvanced(false)}>
          <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" />
          <div
            className="relative w-full max-w-lg bg-white dark:bg-[#1f2028] rounded-t-3xl shadow-2xl max-h-[70vh] flex flex-col overflow-hidden"
            onClick={e => e.stopPropagation()}
          >
            {/* 顶部 */}
            <div className="flex-shrink-0 relative flex justify-center pt-3 pb-1">
              <div className="w-10 h-1 rounded-full bg-gray-200 dark:bg-gray-700" />
              <button
                onClick={() => setShowAdvanced(false)}
                className="absolute right-4 top-2 w-8 h-8 rounded-full bg-gray-100 dark:bg-gray-800 flex items-center justify-center text-gray-500 dark:text-gray-400"
              >
                <X size={16} />
              </button>
            </div>

            <div className="px-5 pb-24 pt-2 overflow-y-auto">
              <div className="flex items-center gap-2 mb-4">
                <Settings size={18} className="text-gray-500" />
                <h3 className="text-base font-bold text-gray-900 dark:text-white">高级配置</h3>
              </div>

              {/* LLM 生成逻辑 */}
              <div className="mb-6">
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                  AI 报告生成模式
                </label>
                <div className="space-y-2">
                  <label
                    className={`flex items-start gap-3 p-3 rounded-xl border cursor-pointer transition-colors ${
                      llmConfig.renderMode === 'markdown'
                        ? 'border-purple-300 dark:border-purple-700 bg-purple-50 dark:bg-purple-900/20'
                        : 'border-gray-200 dark:border-gray-700 hover:border-gray-300 dark:hover:border-gray-600'
                    }`}
                  >
                    <input
                      type="radio"
                      name="renderMode"
                      value="markdown"
                      checked={llmConfig.renderMode === 'markdown'}
                      onChange={() => setLlmConfig({ ...llmConfig, renderMode: 'markdown' })}
                      className="mt-0.5 accent-purple-600"
                    />
                    <div>
                      <div className="text-sm font-semibold text-gray-900 dark:text-white">Markdown 模式</div>
                      <div className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                        LLM 输出 Markdown 格式，前端解析为 HTML。兼容性好，格式灵活，适合大多数模型。
                      </div>
                    </div>
                  </label>

                  <label
                    className={`flex items-start gap-3 p-3 rounded-xl border cursor-pointer transition-colors ${
                      llmConfig.renderMode === 'structured'
                        ? 'border-purple-300 dark:border-purple-700 bg-purple-50 dark:bg-purple-900/20'
                        : 'border-gray-200 dark:border-gray-700 hover:border-gray-300 dark:hover:border-gray-600'
                    }`}
                  >
                    <input
                      type="radio"
                      name="renderMode"
                      value="structured"
                      checked={llmConfig.renderMode === 'structured'}
                      onChange={() => setLlmConfig({ ...llmConfig, renderMode: 'structured' })}
                      className="mt-0.5 accent-purple-600"
                    />
                    <div>
                      <div className="text-sm font-semibold text-gray-900 dark:text-white">
                        结构化 JSON 模式
                        <span className="ml-1.5 text-[10px] px-1.5 py-0.5 rounded bg-blue-100 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400 font-medium">
                          实验性
                        </span>
                      </div>
                      <div className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                        LLM 输出结构化 JSON，前端用模板渲染。Token 更高效，样式更美观可控，但需要模型支持 JSON 输出。
                      </div>
                    </div>
                  </label>
                </div>
              </div>

              <button
                onClick={() => {
                  handleSaveLlmConfig();
                  setShowAdvanced(false);
                }}
                className="w-full flex items-center justify-center gap-2 px-4 py-2.5 bg-purple-600 hover:bg-purple-700 text-white rounded-lg font-medium transition-colors"
              >
                <Save size={18} />
                保存并关闭
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 全量同步卡片 */}
      <div className="bg-white dark:bg-[#1f2028] rounded-2xl p-5 shadow-sm border border-gray-100 dark:border-[#2e303a] mb-6">
        <h2 className="text-lg font-bold text-gray-900 dark:text-white mb-4">全量数据同步</h2>
        <p className="text-xs text-gray-500 dark:text-gray-400 mb-4">
          一键全量覆盖同步活动、训练计划和 Wellness 数据。训练计划会额外包含未来 7 天。
        </p>
        
        <div className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
              起始日期
            </label>
            <input
              type="date"
              value={oldestDate}
              onChange={(e) => setOldestDate(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-[#2a2b35] text-gray-900 dark:text-white focus:ring-2 focus:ring-purple-500 focus:border-transparent"
            />
          </div>

          <button
            onClick={handleFullSync}
            disabled={isSyncing}
            className={`w-full flex items-center justify-center gap-2 px-4 py-2.5 bg-green-600 hover:bg-green-700 text-white rounded-lg font-medium transition-colors disabled:opacity-50 ${isSyncing ? 'animate-pulse' : ''}`}
          >
            <Database size={18} />
            {isSyncing ? '同步中...' : '开始全量同步'}
          </button>

          {syncStatus && (
            <div className={`text-sm text-center py-2 px-3 rounded-lg ${
              syncStatus.startsWith('✅') 
                ? 'bg-green-100 dark:bg-green-900/30 text-green-700 dark:text-green-400' 
                : syncStatus.startsWith('❌')
                ? 'bg-red-100 dark:bg-red-900/30 text-red-700 dark:text-red-400'
                : 'bg-blue-100 dark:bg-blue-900/30 text-blue-700 dark:text-blue-400'
            }`}>
              {syncStatus}
            </div>
          )}
        </div>
      </div>

      {/* 说明信息 */}
      <div className="bg-gray-50 dark:bg-[#2a2b35] rounded-2xl p-4 border border-gray-200 dark:border-[#2e303a]">
        <h3 className="text-sm font-bold text-gray-900 dark:text-white mb-2">使用说明</h3>
        <ul className="text-xs text-gray-600 dark:text-gray-400 space-y-1 list-disc list-inside">
          <li>Athlete ID 和 API Key 是必填项</li>
          <li>Email 和 Password 用于模拟浏览器登录，获取 Strava 来源的活动详情</li>
          <li>首页会自动检测并增量同步（间隔 2 小时），此处为手动全量覆盖</li>
          <li>全量同步会拉取所有活动详情、训练计划（含未来 7 天）和 Wellness 数据</li>
          <li>配置保存在浏览器本地存储中，不会上传到服务器</li>
        </ul>
      </div>
    </div>
  );
}
