/**
 * 结构化报告类型定义
 * LLM 输出 JSON 遵循此 Schema，前端用预定义组件渲染
 */

/** 指标项（用于 metrics_card） */
export interface MetricItem {
  label: string;
  value: string | number;
  unit?: string;
  trend?: 'up' | 'down' | 'stable';
  status?: 'good' | 'normal' | 'warning' | 'danger';
  /** 判读依据，说明该指标值或状态的来源/推理逻辑 */
  basis?: string;
}

/** 表格数据 */
export interface TableData {
  columns: string[];
  rows: (string | number)[][];
}

/** 树状结构节点 */
export interface TreeNode {
  text: string;
  bold?: boolean;
  children?: TreeNode[];
}

/** 进度/评分项 */
export interface RatingItem {
  label: string;
  score: 'good' | 'normal' | 'warning' | 'danger';
  text: string;
}

/** 章节类型 */
export type ReportSection =
  | { type: 'metrics_card'; heading: string; items: MetricItem[] }
  | { type: 'table'; heading: string; data: TableData }
  | { type: 'tree'; heading: string; nodes: TreeNode[] }
  | { type: 'text'; heading: string; content: string }
  | { type: 'ratings'; heading: string; items: RatingItem[] }
  | { type: 'list'; heading: string; items: string[] };

/** 分析元信息，标注结论置信度与数据缺口 */
export interface AnalysisMeta {
  /** 任务类型 */
  task_type: 'plan_advice' | 'activity_compare' | 'activity_report' | 'status_analysis';
  /** 结论置信度：high=数据充分、medium=部分推断、low=数据严重不足 */
  confidence: 'high' | 'medium' | 'low';
  /** 分析局限性列表，如缺少环境数据、补给信息、完整周计划等 */
  limitations: string[];
}

/** 顶层报告结构 */
export interface StructuredReport {
  title: string;
  subtitle?: string;
  summary?: {
    items: Array<{ emoji: string; text: string }>;
  };
  /** 分析元信息，标注置信度与数据缺口 */
  analysis_meta?: AnalysisMeta;
  sections: ReportSection[];
  coach_comment?: string;
}

/** 尝试从 LLM 回复中解析结构化报告 */
export function parseStructuredReport(raw: string): StructuredReport | null {
  try {
    // 尝试直接解析
    const parsed = JSON.parse(raw);
    if (parsed.title && Array.isArray(parsed.sections)) {
      return parsed as StructuredReport;
    }
    return null;
  } catch {
    // 尝试从 ```json ... ``` 代码块中提取
    const codeBlockMatch = raw.match(/```(?:json)?\s*\n?([\s\S]*?)\n?```/);
    if (codeBlockMatch) {
      try {
        const parsed = JSON.parse(codeBlockMatch[1]);
        if (parsed.title && Array.isArray(parsed.sections)) {
          return parsed as StructuredReport;
        }
      } catch {
        return null;
      }
    }
    return null;
  }
}
