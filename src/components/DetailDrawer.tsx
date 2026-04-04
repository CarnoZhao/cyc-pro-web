import { X } from 'lucide-react';
import type { ReactNode } from 'react';

interface DetailDrawerProps {
  onClose: () => void;
  children: ReactNode;
}

/**
 * 统一的底部抽屉式弹窗壳组件。
 * 所有详情弹窗（Activity、Workout、AI Report、每日简报）共用此结构，
 * 保证格式和行为一致。
 */
export default function DetailDrawer({ onClose, children }: DetailDrawerProps) {
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center" onClick={onClose}>
      <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" />
      <div
        className="relative w-full max-w-lg bg-white dark:bg-[#1f2028] rounded-t-3xl shadow-2xl max-h-[90vh] min-h-[50vh] flex flex-col overflow-hidden"
        onClick={e => e.stopPropagation()}
      >
        {/* 拖拽指示条 + 关闭按钮 */}
        <div className="flex-shrink-0 relative flex justify-center pt-3 pb-1">
          <div className="w-10 h-1 rounded-full bg-gray-200 dark:bg-gray-700" />
          <button
            onClick={onClose}
            className="absolute right-4 top-2 w-8 h-8 rounded-full bg-gray-100 dark:bg-gray-800 flex items-center justify-center text-gray-500 dark:text-gray-400"
          >
            <X size={16} />
          </button>
        </div>

        {children}
      </div>
    </div>
  );
}
