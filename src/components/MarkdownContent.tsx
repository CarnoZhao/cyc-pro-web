import { useMemo } from 'react';
import ReactMarkdown, { type Components } from 'react-markdown';
import remarkBreaks from 'remark-breaks';
import remarkGfm from 'remark-gfm';

interface MarkdownContentProps {
  content: string;
  className?: string;
}

/**
 * 预处理 AI 输出内容：
 * 1. 将 ━━━ 横线包裹的标题转换为 Markdown h2
 * 2. 将树状结构（├ └ │）转换为带样式标记的 HTML
 */
function preprocessContent(raw: string): string {
  // 将 ━━━ 包裹的标题转换为 h2
  let processed = raw.replace(
    /━{3,}[^\n]*\n([^\n]+)\n━{3,}[^\n]*/g,
    (_match, titleLine: string) => `## ${titleLine.trim()}`
  );

  // 单行 ━━━ 分隔线转换为 hr
  processed = processed.replace(/^━{3,}[^\n]*$/gm, '---');

  return processed;
}


/** 自定义 Markdown 组件映射 */
const markdownComponents: Components = {
  h1: ({ children }) => (
    <h1 className="text-base font-bold text-gray-900 dark:text-white mt-4 mb-2 pb-1 border-b border-gray-200 dark:border-gray-700">
      {children}
    </h1>
  ),
  h2: ({ children }) => (
    <div className="mt-4 mb-2">
      <div className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-purple-50 dark:bg-purple-900/20 border-l-3 border-purple-500">
        <span className="text-[15px] font-bold text-gray-800 dark:text-gray-100">{children}</span>
      </div>
    </div>
  ),
  h3: ({ children }) => (
    <h3 className="text-sm font-semibold text-gray-700 dark:text-gray-200 mt-3 mb-1 pl-1 border-l-2 border-purple-300 dark:border-purple-700 ml-0.5">
      <span className="pl-2">{children}</span>
    </h3>
  ),
  p: ({ children }) => (
    <p className="my-1.5 leading-relaxed">{children}</p>
  ),
  ul: ({ children }) => (
    <ul className="my-1 pl-4 space-y-0.5 list-disc marker:text-purple-400">{children}</ul>
  ),
  ol: ({ children }) => (
    <ol className="my-1 pl-4 space-y-0.5 list-decimal marker:text-purple-400">{children}</ol>
  ),
  li: ({ children }) => (
    <li className="leading-relaxed">{children}</li>
  ),
  strong: ({ children }) => (
    <strong className="font-bold text-gray-900 dark:text-white">{children}</strong>
  ),
  em: ({ children }) => (
    <em className="italic text-gray-500 dark:text-gray-400">{children}</em>
  ),
  hr: () => (
    <hr className="my-3 border-gray-200 dark:border-gray-700" />
  ),
  code: ({ children, className }) => {
    const isBlock = className?.includes('language-');
    if (isBlock) {
      return (
        <code className="block bg-gray-50 dark:bg-[#1a1b25] rounded-lg p-3 text-xs font-mono overflow-x-auto my-2 border border-gray-100 dark:border-gray-800">
          {children}
        </code>
      );
    }
    return (
      <code className="px-1.5 py-0.5 bg-purple-50 dark:bg-purple-900/20 text-purple-600 dark:text-purple-400 rounded text-xs font-mono">
        {children}
      </code>
    );
  },
  pre: ({ children }) => (
    <pre className="my-2 overflow-x-auto">{children}</pre>
  ),
  blockquote: ({ children }) => (
    <blockquote className="my-2 pl-3 border-l-3 border-purple-300 dark:border-purple-700 text-gray-500 dark:text-gray-400 italic">
      {children}
    </blockquote>
  ),
  // 表格样式
  table: ({ children }) => (
    <div className="my-3 overflow-x-auto rounded-lg border border-gray-200 dark:border-gray-700">
      <table className="w-full text-xs">{children}</table>
    </div>
  ),
  thead: ({ children }) => (
    <thead className="bg-purple-50 dark:bg-purple-900/20">{children}</thead>
  ),
  tbody: ({ children }) => (
    <tbody className="divide-y divide-gray-100 dark:divide-gray-800">{children}</tbody>
  ),
  tr: ({ children }) => (
    <tr className="hover:bg-gray-50 dark:hover:bg-gray-800/30 transition-colors">{children}</tr>
  ),
  th: ({ children }) => (
    <th className="px-3 py-2 text-left font-semibold text-gray-700 dark:text-gray-200 border-b border-gray-200 dark:border-gray-700 whitespace-nowrap">
      {children}
    </th>
  ),
  td: ({ children }) => (
    <td className="px-3 py-1.5 text-gray-600 dark:text-gray-300 whitespace-nowrap">
      {children}
    </td>
  ),
};

/** 共用的 Markdown 渲染组件，将 AI 回复解析为美化的 HTML */
export default function MarkdownContent({ content, className = '' }: MarkdownContentProps) {
  const processedContent = useMemo(() => preprocessContent(content), [content]);

  return (
    <div className={`text-sm text-gray-700 dark:text-gray-300 leading-relaxed ${className}`}>
      <ReactMarkdown
        remarkPlugins={[remarkBreaks, remarkGfm]}
        components={markdownComponents}
      >
        {processedContent}
      </ReactMarkdown>
    </div>
  );
}
