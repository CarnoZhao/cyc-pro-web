import type {
  StructuredReport,
  ReportSection,
  MetricItem,
  TreeNode,
  RatingItem,
  AnalysisMeta,
} from '../types/structuredReport';
import { Calendar } from 'lucide-react';
import { getProspectiveWeekRange, mapDayCodeToDate } from '../lib/aiReportParser';

// 获取前瞻周范围（模块级别缓存）
const prospectiveWeek = getProspectiveWeekRange();

/**
 * 将文本中的 D1-D7 映射为实际日期
 * 支持多种格式：
 * - D1 → 4/7 (一)
 * - D1-D3 → 4/7-4/9 (一-三)
 * - D1、D3、D5 → 4/7、4/9、4/11 (一、三、五)
 */
function mapDayCodesInText(text: string): string {
  // 匹配 D1, D2, ..., D7
  return text.replace(/D(\d)(?![-\d])/gi, (match) => {
    const actualDate = mapDayCodeToDate(match, prospectiveWeek.monday);
    const [y, m, d] = actualDate.split('-').map(Number);
    const date = new Date(y, m - 1, d);
    const weekdays = ['日', '一', '二', '三', '四', '五', '六'];
    const weekday = weekdays[date.getDay()];
    return `${m}/${d} (${weekday})`;
  });
}

const STATUS_COLORS: Record<string, string> = {
  good: 'text-green-600 dark:text-green-400',
  normal: 'text-yellow-600 dark:text-yellow-400',
  warning: 'text-orange-600 dark:text-orange-400',
  danger: 'text-red-600 dark:text-red-400',
};

const STATUS_BG: Record<string, string> = {
  good: 'bg-green-50 dark:bg-green-900/20 border-green-200 dark:border-green-800/40',
  normal: 'bg-yellow-50 dark:bg-yellow-900/20 border-yellow-200 dark:border-yellow-800/40',
  warning: 'bg-orange-50 dark:bg-orange-900/20 border-orange-200 dark:border-orange-800/40',
  danger: 'bg-red-50 dark:bg-red-900/20 border-red-200 dark:border-red-800/40',
};

const STATUS_DOT: Record<string, string> = {
  good: 'bg-green-500',
  normal: 'bg-yellow-500',
  warning: 'bg-orange-500',
  danger: 'bg-red-500',
};

const TREND_ICONS: Record<string, string> = {
  up: '📈',
  down: '📉',
  stable: '→',
};

/** 渲染行内加粗文本 */
function RichText({ text }: { text: string }) {
  // 先映射 D1-D7 为实际日期
  const mappedText = mapDayCodesInText(text);

  const parts = mappedText.split(/(\*\*.*?\*\*)/g);
  return (
    <>
      {parts.map((part, index) => {
        if (part.startsWith('**') && part.endsWith('**')) {
          return (
            <strong key={index} className="font-bold text-gray-900 dark:text-white">
              {part.slice(2, -2)}
            </strong>
          );
        }
        return <span key={index}>{part}</span>;
      })}
    </>
  );
}

const CONFIDENCE_STYLES: Record<string, { label: string; color: string; bg: string }> = {
  high: { label: '高置信', color: 'text-green-600 dark:text-green-400', bg: 'bg-green-50 dark:bg-green-900/20 border-green-200 dark:border-green-800/40' },
  medium: { label: '中置信', color: 'text-yellow-600 dark:text-yellow-400', bg: 'bg-yellow-50 dark:bg-yellow-900/20 border-yellow-200 dark:border-yellow-800/40' },
  low: { label: '低置信', color: 'text-red-600 dark:text-red-400', bg: 'bg-red-50 dark:bg-red-900/20 border-red-200 dark:border-red-800/40' },
};

/** 分析元信息横幅 */
function AnalysisMetaBanner({ meta }: { meta: AnalysisMeta }) {
  const style = CONFIDENCE_STYLES[meta.confidence] ?? CONFIDENCE_STYLES.medium;
  return (
    <div className={`mb-3 px-3 py-2 rounded-lg border text-xs ${style.bg}`}>
      <div className="flex items-center gap-2 mb-1">
        <span className={`font-semibold ${style.color}`}>📋 {style.label}</span>
        {meta.limitations.length > 0 && (
          <span className="text-gray-400">·</span>
        )}
        <span className="text-gray-500 dark:text-gray-400">
          {meta.limitations.length > 0 ? `${meta.limitations.length} 项数据局限` : '数据充分'}
        </span>
      </div>
      {meta.limitations.length > 0 && (
        <ul className="space-y-0.5 text-gray-500 dark:text-gray-400">
          {meta.limitations.map((limitation, index) => (
            <li key={index} className="flex items-start gap-1.5">
              <span className="text-orange-400 mt-px shrink-0">⚠</span>
              <span>{mapDayCodesInText(limitation)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** 章节标题 */
function SectionHeading({
  heading,
  action,
}: {
  heading: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="mt-4 mb-2">
      <div className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-lg bg-purple-50 dark:bg-purple-900/20 border-l-3 border-purple-500">
        <span className="text-[15px] font-bold text-gray-800 dark:text-gray-100">{heading}</span>
        {action}
      </div>
    </div>
  );
}

/** 指标卡片 */
function MetricsCard({ items }: { items: MetricItem[] }) {
  return (
    <div className="grid grid-cols-2 gap-2 my-2">
      {items.map((item, index) => (
        <div
          key={index}
          className="rounded-lg bg-gray-50 dark:bg-[#1a1b25] border border-gray-100 dark:border-gray-800 p-2.5"
        >
          <div className="text-[10px] text-gray-400 mb-0.5">{item.label}</div>
          <div className="flex items-baseline gap-1">
            <span className={`text-lg font-bold ${item.status ? STATUS_COLORS[item.status] : 'text-gray-900 dark:text-white'}`}>
              {item.value}
            </span>
            {item.unit && <span className="text-xs text-gray-400">{item.unit}</span>}
            {item.trend && <span className="text-xs ml-1">{TREND_ICONS[item.trend]}</span>}
          </div>
          {item.basis && (
            <div className="text-[10px] text-gray-400 dark:text-gray-500 mt-1 leading-tight">
              {item.basis}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

/** 数据表格 */
function DataTable({ data }: { data: { columns: string[]; rows: (string | number)[][] } }) {
  // 获取前瞻周范围用于日期映射
  const prospectiveWeek = getProspectiveWeekRange();

  // 检测日期列索引（通常是第一列或列名包含"日期"）
  const dateColumnIndex = data.columns.findIndex(col =>
    String(col).includes('日期') || String(col).toLowerCase().includes('date')
  );

  // 格式化日期显示：将D1-D7映射为 "MM/DD (周x)"
  const formatCell = (cell: string | number, colIndex: number): string | number => {
    if (typeof cell !== 'string') return cell;

    // 如果是日期列且值为D1-D7格式
    if (colIndex === dateColumnIndex || colIndex === 0) {
      const dayCodeMatch = cell.match(/^D(\d)$/i);
      if (dayCodeMatch) {
        const actualDate = mapDayCodeToDate(cell, prospectiveWeek.monday);
        // 解析日期
        const [y, m, d] = actualDate.split('-').map(Number);
        const date = new Date(y, m - 1, d);
        const weekdays = ['日', '一', '二', '三', '四', '五', '六'];
        const weekday = weekdays[date.getDay()];
        return `${m}/${d} (${weekday})`;
      }
    }

    return cell;
  };

  return (
    <div className="my-2 overflow-x-auto rounded-lg border border-gray-200 dark:border-gray-700">
      <table className="w-full text-xs">
        <thead className="bg-purple-50 dark:bg-purple-900/20">
          <tr>
            {data.columns.map((col, index) => (
              <th
                key={index}
                className="px-3 py-2 text-left font-semibold text-gray-700 dark:text-gray-200 border-b border-gray-200 dark:border-gray-700 whitespace-nowrap"
              >
                {col}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
          {data.rows.map((row, rowIndex) => (
            <tr key={rowIndex} className="hover:bg-gray-50 dark:hover:bg-gray-800/30 transition-colors">
              {row.map((cell, cellIndex) => (
                <td key={cellIndex} className="px-3 py-1.5 text-gray-600 dark:text-gray-300 whitespace-nowrap">
                  {formatCell(cell, cellIndex)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** 缩进列表（替代树状结构，避免制表符断开问题） */
function TreeView({ nodes }: { nodes: TreeNode[] }) {
  return (
    <div className="my-2 space-y-1">
      {nodes.map((node, index) => (
        <TreeNodeView key={index} node={node} depth={0} />
      ))}
    </div>
  );
}

function TreeNodeView({ node, depth }: { node: TreeNode; depth: number }) {
  const hasChildren = node.children && node.children.length > 0;
  const isRoot = depth === 0;
  const paddingLeft = depth * 16;

  return (
    <>
      <div
        className={`flex items-start gap-2 rounded-lg px-3 py-1.5 text-xs ${
          isRoot
            ? 'bg-gray-100 dark:bg-gray-800/40 font-semibold text-gray-800 dark:text-gray-200'
            : 'text-gray-700 dark:text-gray-300'
        }`}
        style={{ paddingLeft: isRoot ? undefined : `${paddingLeft + 12}px` }}
      >
        {!isRoot && (
          <span className="text-purple-400 shrink-0 mt-px">•</span>
        )}
        <span className={node.bold ? 'font-bold text-gray-900 dark:text-white' : ''}>
          <RichText text={node.text} />
        </span>
      </div>
      {hasChildren &&
        node.children!.map((child, childIndex) => (
          <TreeNodeView key={childIndex} node={child} depth={depth + 1} />
        ))}
    </>
  );
}

/** 评分列表 */
function RatingsList({ items }: { items: RatingItem[] }) {
  return (
    <div className="my-2 space-y-1.5">
      {items.map((item, index) => (
        <div
          key={index}
          className={`flex items-center gap-2.5 px-3 py-2 rounded-lg border ${STATUS_BG[item.score] ?? STATUS_BG.normal}`}
        >
          <div className={`w-2 h-2 rounded-full shrink-0 ${STATUS_DOT[item.score] ?? STATUS_DOT.normal}`} />
          <div className="flex-1 min-w-0">
            <span className="text-xs font-semibold text-gray-700 dark:text-gray-200">{item.label}</span>
            <span className="text-xs text-gray-500 dark:text-gray-400 ml-2">
              <RichText text={item.text} />
            </span>
          </div>
        </div>
      ))}
    </div>
  );
}

/** 简单列表 */
function SimpleList({ items }: { items: string[] }) {
  return (
    <ul className="my-2 space-y-1">
      {items.map((item, index) => (
        <li key={index} className="flex items-start gap-2 text-xs text-gray-700 dark:text-gray-300 leading-relaxed">
          <span className="text-purple-400 mt-0.5 shrink-0">•</span>
          <span><RichText text={item} /></span>
        </li>
      ))}
    </ul>
  );
}

/** 渲染单个章节 */
function SectionView({
  section,
  onApplySuggestions,
}: {
  section: ReportSection;
  onApplySuggestions?: () => void;
}) {
  const isProspectiveWeek = section.heading?.includes('前瞻周');

  // 前瞻周章节旁边添加"应用训练建议"按钮
  const headingAction = isProspectiveWeek && onApplySuggestions ? (
    <button
      onClick={onApplySuggestions}
      className="flex items-center gap-1 px-2 py-1 text-xs font-medium text-white bg-purple-600 hover:bg-purple-700 rounded-md transition-colors"
    >
      <Calendar size={12} />
      应用
    </button>
  ) : undefined;

  return (
    <div>
      <SectionHeading heading={section.heading} action={headingAction} />
      {section.type === 'metrics_card' && <MetricsCard items={section.items} />}
      {section.type === 'table' && <DataTable data={section.data} />}
      {section.type === 'tree' && <TreeView nodes={section.nodes} />}
      {section.type === 'text' && (
        <p className="my-1.5 text-sm text-gray-700 dark:text-gray-300 leading-relaxed">
          <RichText text={section.content} />
        </p>
      )}
      {section.type === 'ratings' && <RatingsList items={section.items} />}
      {section.type === 'list' && <SimpleList items={section.items} />}
    </div>
  );
}

/** 结构化报告渲染组件 */
export default function StructuredReportView({
  report,
  className = '',
  onApplySuggestions,
}: {
  report: StructuredReport;
  className?: string;
  onApplySuggestions?: () => void;
}) {
  return (
    <div className={`text-sm ${className}`}>
      {/* 标题 */}
      <div className="mb-3">
        <h2 className="text-base font-bold text-gray-900 dark:text-white">{report.title}</h2>
        {report.subtitle && (
          <p className="text-xs text-gray-400 mt-0.5">{mapDayCodesInText(report.subtitle)}</p>
        )}
      </div>

      {/* 摘要 */}
      {report.summary && (
        <div className="flex flex-wrap gap-2 mb-3">
          {report.summary.items.map((item, index) => (
            <span
              key={index}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-full bg-gray-100 dark:bg-gray-800 text-xs text-gray-700 dark:text-gray-300"
            >
              <span>{item.emoji}</span>
              <span>{mapDayCodesInText(item.text)}</span>
            </span>
          ))}
        </div>
      )}

      {/* 分析元信息 */}
      {report.analysis_meta && <AnalysisMetaBanner meta={report.analysis_meta} />}

      {/* 章节 */}
      {report.sections.map((section, index) => (
        <SectionView key={index} section={section} onApplySuggestions={onApplySuggestions} />
      ))}

      {/* 教练点评 */}
      {report.coach_comment && (
        <div className="mt-4 p-3 rounded-lg bg-purple-50 dark:bg-purple-900/20 border border-purple-100 dark:border-purple-800/30">
          <div className="flex items-center gap-1.5 mb-1.5">
            <span>💡</span>
            <span className="text-xs font-bold text-purple-600 dark:text-purple-400">教练点评</span>
          </div>
          <p className="text-sm text-gray-700 dark:text-gray-300 leading-relaxed">
            <RichText text={report.coach_comment} />
          </p>
        </div>
      )}
    </div>
  );
}
