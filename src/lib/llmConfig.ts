export type RenderMode = 'markdown' | 'structured';

export interface LlmConfig {
  url: string;
  apiKey: string;
  model: string;
  renderMode: RenderMode;
  devMode: boolean; // 开发模式：开启后无视 LLM URL/Key，直接 echo
}

const LLM_CONFIG_KEY = 'llm_config';

const DEFAULT_CONFIG: LlmConfig = {
  url: '',
  apiKey: '',
  model: 'gpt-4o',
  renderMode: 'markdown',
  devMode: false,
};

export function loadLlmConfig(): LlmConfig {
  try {
    const stored = localStorage.getItem(LLM_CONFIG_KEY);
    if (stored) {
      const parsed = JSON.parse(stored);
      // 确保 devMode 有默认值（兼容旧配置）
      return { ...DEFAULT_CONFIG, ...parsed };
    }
  } catch (error) {
    console.warn('读取 LLM 配置失败:', error);
  }
  return { ...DEFAULT_CONFIG };
}

export function saveLlmConfig(config: LlmConfig): void {
  try {
    localStorage.setItem(LLM_CONFIG_KEY, JSON.stringify(config));
  } catch (error) {
    console.warn('保存 LLM 配置失败:', error);
  }
}
