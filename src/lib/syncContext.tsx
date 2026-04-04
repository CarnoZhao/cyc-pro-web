import { createContext, useContext, useRef, useCallback, useState, type ReactNode } from 'react';

interface SyncAction {
  isSyncing: boolean;
  onSync: () => void;
}

const SyncContext = createContext<{
  syncAction: SyncAction | null;
  registerSyncAction: (action: SyncAction | null) => void;
}>({ syncAction: null, registerSyncAction: () => {} });

export function SyncProvider({ children }: { children: ReactNode }) {
  const syncActionRef = useRef<SyncAction | null>(null);
  const [, forceUpdate] = useState(0);

  const registerSyncAction = useCallback((action: SyncAction | null) => {
    syncActionRef.current = action;
    forceUpdate(n => n + 1);
  }, []);

  return (
    <SyncContext.Provider value={{ syncAction: syncActionRef.current, registerSyncAction }}>
      {children}
    </SyncContext.Provider>
  );
}

export function useSyncAction() {
  return useContext(SyncContext);
}
