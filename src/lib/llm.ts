import { loadLlmConfig } from './llmConfig';

// ============================================================
// Prompt 文件导入 — 按任务分组：analysis（共享）+ markdown + structured
// ============================================================

// activity_report
import activityReportAnalysis from '../prompts/activity_report/analysis.md?raw';
import activityReportMarkdown from '../prompts/activity_report/markdown.md?raw';
import activityReportStructured from '../prompts/activity_report/structured.md?raw';

// status_analysis
import statusAnalysisAnalysis from '../prompts/status_analysis/analysis.md?raw';
import statusAnalysisMarkdown from '../prompts/status_analysis/markdown.md?raw';
import statusAnalysisStructured from '../prompts/status_analysis/structured.md?raw';

// activity_compare
import activityCompareAnalysis from '../prompts/activity_compare/analysis.md?raw';
import activityCompareMarkdown from '../prompts/activity_compare/markdown.md?raw';
import activityCompareStructured from '../prompts/activity_compare/structured.md?raw';

// plan_advice
import planAdviceAnalysis from '../prompts/plan_advice/analysis.md?raw';
import planAdviceMarkdown from '../prompts/plan_advice/markdown.md?raw';
import planAdviceStructured from '../prompts/plan_advice/structured.md?raw';

// _shared
import structuredSystemPrompt from '../prompts/_shared/structured_system.md?raw';
import dailyContextPrompt from '../prompts/daily_context.md?raw';

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface ChatSession {
  id: string;
  messages: ChatMessage[];
  createdAt: number;
}

/** 判断是否为开发模式：LLM 配置为空或仍为占位符时启用 echo */
function isDevMode(): boolean {
  const config = loadLlmConfig();
  return !config.url || !config.apiKey || !config.model || config.apiKey === 'sk-placeholder-key';
}

/** 创建新的对话 session */
export function createSession(systemPrompt?: string): ChatSession {
  const messages: ChatMessage[] = [];
  if (systemPrompt) {
    messages.push({ role: 'system', content: systemPrompt });
  }
  return {
    id: `session_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    messages,
    createdAt: Date.now(),
  };
}

/** 发送消息并获取 AI 回复（开发阶段直接 echo） */
export async function sendMessage(
  session: ChatSession,
  userMessage: string,
): Promise<string> {
  session.messages.push({ role: 'user', content: userMessage });

  let assistantReply: string;

  if (isDevMode()) {
    // LLM 配置为空时：返回 system prompt + user message 作为 echo
    const systemMsg = session.messages.find(m => m.role === 'system');
    const echoParts: string[] = ['[Echo]'];
    if (systemMsg?.content) echoParts.push(`System:\n${systemMsg.content}\n`);
    echoParts.push(`User:\n${userMessage}`);
    assistantReply = echoParts.join('\n');
  } else {
    assistantReply = await callOpenAI(session.messages);
  }

  session.messages.push({ role: 'assistant', content: assistantReply });
  return assistantReply;
}

/** 调用 OpenAI API（正式模式） */
async function callOpenAI(messages: ChatMessage[]): Promise<string> {
  const config = loadLlmConfig();

  // 检测是否需要通过代理（阿里云 DashScope 等存在 CORS 问题的 API）
  const useProxy = config.url.includes('dashscope') || config.url.includes('alicloud') || config.url.includes('aliyun');

  let requestUrl = config.url;
  if (useProxy) {
    // 根据域名选择对应的代理路径
    if (config.url.includes('coding.dashscope')) {
      requestUrl = config.url.replace(/^https?:\/\/[^/]+/, '/llm-coding');
    } else {
      requestUrl = config.url.replace(/^https?:\/\/[^/]+/, '/llm');
    }
  }

  // 阿里云 DashScope 兼容模式：如果 URL 以 /v1 结尾，自动补全 /chat/completions
  if (useProxy && requestUrl.endsWith('/v1')) {
    requestUrl = requestUrl + '/chat/completions';
  }

  const response = await fetch(requestUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${config.apiKey}`,
    },
    body: JSON.stringify({
      model: config.model || 'gpt-4o',
      messages,
      temperature: 0.7,
      max_tokens: 2048,
    }),
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`LLM API 请求失败 (${response.status}): ${errorText}`);
  }

  const data = await response.json();
  return data.choices?.[0]?.message?.content ?? '（无回复）';
}

/**
 * 将 prompt 模板中的 {{PLACEHOLDER}} 替换为实际数据
 */
export function fillPromptTemplate(template: string, variables: Record<string, string>): string {
  return Object.entries(variables).reduce(
    (result, [key, value]) => result.replace(new RegExp(`\\{\\{${key}\\}\\}`, 'g'), value),
    template,
  );
}

/** 从独立 .md 文件导入的系统 prompt — 每个任务拆分为 analysis + markdown + structured */
export const SYSTEM_PROMPTS = {
  // _shared
  structuredSystem: structuredSystemPrompt,
  contextAnalysis: dailyContextPrompt,

  // activity_report
  activityReportAnalysis,
  activityReportMarkdown,
  activityReportStructured,

  // status_analysis
  statusAnalysisAnalysis,
  statusAnalysisMarkdown,
  statusAnalysisStructured,

  // activity_compare
  activityCompareAnalysis,
  activityCompareMarkdown,
  activityCompareStructured,

  // plan_advice
  planAdviceAnalysis,
  planAdviceMarkdown,
  planAdviceStructured,
};
