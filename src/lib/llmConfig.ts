export type RenderMode = 'markdown' | 'structured';

export interface LlmConfig {
  url: string;
  apiKey: string;
  model: string;
  renderMode: RenderMode;
}

const LLM_CONFIG_KEY = 'llm_config';

const DEFAULT_CONFIG: LlmConfig = {
  url: '',
  apiKey: '',
  model: 'gpt-4o',
  renderMode: 'markdown',
};

export function loadLlmConfig(): LlmConfig {
  try {
    const stored = localStorage.getItem(LLM_CONFIG_KEY);
    if (stored) {
      return JSON.parse(stored);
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
