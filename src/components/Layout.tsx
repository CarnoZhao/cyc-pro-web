import { Outlet, NavLink, useLocation } from 'react-router-dom';
import { Home, Activity, CalendarDays, Sparkles, Settings, RefreshCw } from 'lucide-react';
import { SyncProvider, useSyncAction } from '../lib/syncContext';

const PAGE_TITLES: Record<string, string> = {
  '/': '我的状态',
  '/activities': '活动列表',
  '/plan': '训练安排',
  '/ai': 'AI 报告',
  '/settings': '数据管理',
};

function LayoutContent() {
  const location = useLocation();
  const pageTitle = PAGE_TITLES[location.pathname] || '';
  const { syncAction } = useSyncAction();
  const isHomePage = location.pathname === '/';

  return (
    <div className="flex flex-col h-[100svh] w-full bg-gray-50 dark:bg-[#16171d] relative">
      {/* 全局顶部 Header */}
      <header className="h-11 flex items-center justify-between px-4 bg-white dark:bg-[#1f2028] border-b border-gray-200 dark:border-[#2e303a] sticky top-0 z-50 shrink-0">
        <div className="flex items-center gap-2">
          <span className="font-bold text-lg text-purple-600 dark:text-purple-400 tracking-tight">CycPro</span>
          {pageTitle && (
            <>
              <span className="text-gray-300 dark:text-gray-600 text-sm">·</span>
              <span className="text-sm font-medium text-gray-700 dark:text-gray-300">{pageTitle}</span>
            </>
          )}
        </div>
        {isHomePage && syncAction && (
          <button
            onClick={syncAction.onSync}
            disabled={syncAction.isSyncing}
            className={`w-8 h-8 rounded-full bg-gray-100 dark:bg-gray-800 flex items-center justify-center text-gray-600 dark:text-gray-300 transition-colors ${syncAction.isSyncing ? 'animate-spin' : ''}`}
          >
            <RefreshCw size={16} />
          </button>
        )}
      </header>

      {/* 主内容区域 */}
      <main className="flex-1 overflow-y-auto pb-16 w-full">
        <Outlet />
      </main>

      {/* 底部 Tab 导航栏 */}
      <nav className="fixed bottom-0 w-full max-w-[1126px] bg-white dark:bg-[#1f2028] border-t border-gray-200 dark:border-[#2e303a] flex justify-around items-center h-16 px-4 pb-safe z-50">
        <NavLink
          to="/"
          className={({isActive}) => `flex flex-col items-center justify-center w-full h-full space-y-1 ${isActive ? 'text-purple-600 dark:text-[#c084fc]' : 'text-gray-500 dark:text-gray-400'}`}
        >
          <Home size={24} />
          <span className="text-[10px] font-medium mt-1">首页</span>
        </NavLink>

        <NavLink
          to="/activities"
          className={({isActive}) => `flex flex-col items-center justify-center w-full h-full space-y-1 ${isActive ? 'text-purple-600 dark:text-[#c084fc]' : 'text-gray-500 dark:text-gray-400'}`}
        >
          <Activity size={24} />
          <span className="text-[10px] font-medium mt-1">活动</span>
        </NavLink>

        <NavLink
          to="/plan"
          className={({isActive}) => `flex flex-col items-center justify-center w-full h-full space-y-1 ${isActive ? 'text-purple-600 dark:text-[#c084fc]' : 'text-gray-500 dark:text-gray-400'}`}
        >
          <CalendarDays size={24} />
          <span className="text-[10px] font-medium mt-1">计划</span>
        </NavLink>

        <NavLink
          to="/ai"
          className={({isActive}) => `flex flex-col items-center justify-center w-full h-full space-y-1 ${isActive ? 'text-purple-600 dark:text-[#c084fc]' : 'text-gray-500 dark:text-gray-400'}`}
        >
          <Sparkles size={24} />
          <span className="text-[10px] font-medium mt-1">AI</span>
        </NavLink>

        <NavLink
          to="/settings"
          className={({isActive}) => `flex flex-col items-center justify-center w-full h-full space-y-1 ${isActive ? 'text-purple-600 dark:text-[#c084fc]' : 'text-gray-500 dark:text-gray-400'}`}
        >
          <Settings size={24} />
          <span className="text-[10px] font-medium mt-1">设置</span>
        </NavLink>
      </nav>
    </div>
  );
}

export default function Layout() {
  return (
    <SyncProvider>
      <LayoutContent />
    </SyncProvider>
  );
}
