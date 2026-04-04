export type WeekPhase = 'build1' | 'build2' | 'build3' | 'recovery';

export interface WeekPhaseRecord {
  monday: string;
  phase: WeekPhase;
}

const PHASE_ORDER: WeekPhase[] = ['build1', 'build2', 'build3', 'recovery'];

export const PHASE_LABELS: Record<WeekPhase, string> = {
  build1: '基础强度',
  build2: '递增强度',
  build3: '峰值强度',
  recovery: '恢复',
};

export const PHASE_COLORS: Record<WeekPhase, string> = {
  build1: 'bg-green-500',
  build2: 'bg-yellow-500',
  build3: 'bg-orange-500',
  recovery: 'bg-blue-400',
};

export const PHASE_BG_COLORS: Record<WeekPhase, string> = {
  build1: 'bg-green-50 dark:bg-green-900/20',
  build2: 'bg-yellow-50 dark:bg-yellow-900/20',
  build3: 'bg-orange-50 dark:bg-orange-900/20',
  recovery: 'bg-blue-50 dark:bg-blue-900/20',
};

export const PHASE_BORDER_COLORS: Record<WeekPhase, string> = {
  build1: 'border-green-200 dark:border-green-800/50',
  build2: 'border-yellow-200 dark:border-yellow-800/50',
  build3: 'border-orange-200 dark:border-orange-800/50',
  recovery: 'border-blue-200 dark:border-blue-800/50',
};

export function nextPhase(phase: WeekPhase): WeekPhase {
  const idx = PHASE_ORDER.indexOf(phase);
  return PHASE_ORDER[(idx + 1) % PHASE_ORDER.length];
}

export function phaseIndex(phase: WeekPhase): number {
  return PHASE_ORDER.indexOf(phase);
}

const API_BASE = '/db/week-phases';

export async function getAllWeekPhases(): Promise<WeekPhaseRecord[]> {
  const res = await fetch(API_BASE);
  if (!res.ok) throw new Error('Failed to fetch week phases');
  return res.json();
}

export async function setWeekPhase(monday: string, phase: WeekPhase): Promise<void> {
  const res = await fetch(API_BASE, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ monday, phase }),
  });
  if (!res.ok) throw new Error('Failed to set week phase');
}

export async function batchSetWeekPhases(phases: WeekPhaseRecord[]): Promise<void> {
  const res = await fetch(`${API_BASE}/batch`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ phases }),
  });
  if (!res.ok) throw new Error('Failed to batch set week phases');
}

function getMondayOfWeek(dateStr: string): string {
  const parts = dateStr.split('-');
  const date = new Date(parseInt(parts[0]), parseInt(parts[1]) - 1, parseInt(parts[2]));
  const dow = date.getDay();
  const diff = dow === 0 ? -6 : 1 - dow;
  date.setDate(date.getDate() + diff);
  const y = String(date.getFullYear());
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function shiftWeek(mondayStr: string, weeks: number): string {
  const parts = mondayStr.split('-');
  const date = new Date(parseInt(parts[0]), parseInt(parts[1]) - 1, parseInt(parts[2]) + weeks * 7);
  const y = String(date.getFullYear());
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function todayStr(): string {
  const now = new Date();
  const utc8 = new Date(now.getTime() + (now.getTimezoneOffset() + 480) * 60 * 1000);
  const y = String(utc8.getFullYear());
  const m = String(utc8.getMonth() + 1).padStart(2, '0');
  const d = String(utc8.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export async function clearAllWeekPhases(): Promise<void> {
  const res = await fetch(API_BASE, { method: 'DELETE' });
  if (!res.ok) throw new Error('Failed to clear week phases');
}

/**
 * Ensure week phases exist for the given range of weeks.
 * Only auto-fills from this week forward; past weeks without data are left empty.
 */
export async function ensureWeekPhases(_weeksBack: number, weeksForward: number): Promise<Map<string, WeekPhase>> {
  const existing = await getAllWeekPhases();
  const phaseMap = new Map<string, WeekPhase>();
  for (const record of existing) {
    phaseMap.set(record.monday, record.phase);
  }

  const today = todayStr();
  const thisMonday = getMondayOfWeek(today);

  // Only auto-fill from this week forward
  const toSave: WeekPhaseRecord[] = [];
  let current = thisMonday;
  const endMonday = shiftWeek(thisMonday, weeksForward);

  while (current <= endMonday) {
    if (!phaseMap.has(current)) {
      const prevMonday = shiftWeek(current, -1);
      const prevPhase = phaseMap.get(prevMonday);
      const newPhase = prevPhase ? nextPhase(prevPhase) : 'build1';
      phaseMap.set(current, newPhase);
      toSave.push({ monday: current, phase: newPhase });
    }
    current = shiftWeek(current, 1);
  }

  if (toSave.length > 0) {
    await batchSetWeekPhases(toSave);
  }

  return phaseMap;
}
