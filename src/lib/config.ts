/**
 * API 配置管理模块
 * 使用 localStorage 存储和读取 Intervals.icu 的 API 凭证
 */

export interface ApiConfig {
  athleteId: string;
  apiKey: string;
  email: string;
  password: string;
}

const CONFIG_KEY = 'intervals_api_config';

/**
 * 从 localStorage 读取配置
 */
export function loadApiConfig(): ApiConfig {
  try {
    const stored = localStorage.getItem(CONFIG_KEY);
    if (stored) {
      return JSON.parse(stored);
    }
  } catch (e) {
    console.warn('读取配置失败:', e);
  }
  return {
    athleteId: '',
    apiKey: '',
    email: '',
    password: '',
  };
}

/**
 * 保存配置到 localStorage
 */
export function saveApiConfig(config: ApiConfig): void {
  try {
    localStorage.setItem(CONFIG_KEY, JSON.stringify(config));
  } catch (e) {
    console.warn('保存配置失败:', e);
  }
}
