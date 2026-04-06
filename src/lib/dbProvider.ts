import type { ActivityDBRecord, PlannedWorkout, WellnessDBRecord, SyncState, DailyContext, FtpRecord } from '../types/intervals';
import type { AiReport } from './db';
import { SupabaseProvider } from './supabaseProvider';

export interface WorkoutCombination {
  id: number;
  ftp: number;
  work_power: number;
  work_duration: number;
  num_repeats: number;
  recovery_duration: number;
  total_duration: number;
  warmup_duration: number;
  cooldown_duration: number;
  estimated_tss: number;
  intensity_factor: number;
}

export type StorageMode = 'cloud' | 'local';

const STORAGE_MODE_KEY = 'db_storage_mode';

export function getStorageMode(): StorageMode {
  try {
    const mode = localStorage.getItem(STORAGE_MODE_KEY);
    if (mode === 'local' || mode === 'cloud') return mode;
  } catch { /* ignore */ }
  return 'cloud';
}

export function setStorageMode(mode: StorageMode): void {
  localStorage.setItem(STORAGE_MODE_KEY, mode);
}

export interface DbProvider {
  upsertActivities(records: ActivityDBRecord[]): Promise<void>;
  getActivities(limit: number, offset: number): Promise<ActivityDBRecord[]>;
  getActivityDetail(id: string): Promise<ActivityDBRecord | undefined>;
  upsertSingleActivity(record: ActivityDBRecord): Promise<void>;
  upsertWorkouts(records: PlannedWorkout[]): Promise<void>;
  getWorkouts(oldest: string, newest: string): Promise<PlannedWorkout[]>;
  deleteWorkouts(ids: string[]): Promise<void>;
  upsertWellness(records: WellnessDBRecord[]): Promise<void>;
  getWellness(oldest: string, newest: string): Promise<WellnessDBRecord[]>;
  saveAiReport(report: AiReport): Promise<void>;
  updateAiReportReply(id: string, reply: string | null, status: AiReport['status'], errorMessage?: string): Promise<void>;
  getAiReports(limit: number): Promise<AiReport[]>;
  getAiReportById(id: string): Promise<AiReport | undefined>;
  deleteAiReport(id: string): Promise<void>;
  getSyncState(id: string): Promise<SyncState | undefined>;
  upsertSyncState(id: string, timestamp: string): Promise<void>;
  getDailyContext(date: string): Promise<DailyContext | undefined>;
  getAllDailyContexts(limit: number): Promise<DailyContext[]>;
  deleteDailyContext(date: string): Promise<void>;
  upsertDailyContext(context: DailyContext): Promise<void>;
  upsertFtp(records: FtpRecord[]): Promise<void>;
  getFtp(oldest: string, newest: string): Promise<FtpRecord[]>;
  getFtpByDate(date: string): Promise<FtpRecord | undefined>;
  getAllActivities(): Promise<ActivityDBRecord[]>;
  getAllWorkouts(): Promise<PlannedWorkout[]>;
  getAllWellness(): Promise<WellnessDBRecord[]>;
  getAllAiReports(): Promise<AiReport[]>;
  getAllDailyContextsFull(): Promise<DailyContext[]>;
  getAllSyncStates(): Promise<SyncState[]>;
  getAllFtp(): Promise<FtpRecord[]>;
  // Workout combinations (precomputed)
  getWorkoutCombinations(ftp: number, tssMin: number, tssMax: number, powerMin?: number, powerMax?: number): Promise<WorkoutCombination[]>;
  precomputeWorkoutCombinations(ftp: number): Promise<{ success: boolean; combinations_count: number }>;
  getWorkoutCombinationsStatus(ftp: number): Promise<{ ftp: number; count: number }>;
}

// HTTP provider — calls the Node.js + SQLite backend
class HttpProvider implements DbProvider {
  private async get<T>(path: string, params?: Record<string, string>): Promise<T> {
    const url = new URL(path, window.location.origin);
    if (params) Object.entries(params).forEach(([k, v]) => url.searchParams.set(k, v));
    const res = await fetch(url.toString());
    if (!res.ok) throw new Error(`HTTP ${res.status}: ${res.statusText}`);
    return res.json();
  }

  private async post<T>(path: string, body: any): Promise<T> {
    const res = await fetch(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}: ${res.statusText}`);
    return res.json();
  }

  private async patch(path: string, body: any): Promise<void> {
    const res = await fetch(path, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}: ${res.statusText}`);
  }

  private async delete(path: string): Promise<void> {
    const res = await fetch(path, { method: 'DELETE' });
    if (!res.ok) throw new Error(`HTTP ${res.status}: ${res.statusText}`);
  }

  // Activities
  async upsertActivities(records: ActivityDBRecord[]): Promise<void> {
    await this.post('/db/activities', records);
  }

  async getActivities(limit: number, offset: number): Promise<ActivityDBRecord[]> {
    return this.get('/db/activities', { limit: String(limit), offset: String(offset) });
  }

  async getActivityDetail(id: string): Promise<ActivityDBRecord | undefined> {
    try {
      return await this.get<ActivityDBRecord>(`/db/activities/${id}`);
    } catch {
      return undefined;
    }
  }

  async upsertSingleActivity(record: ActivityDBRecord): Promise<void> {
    await this.post('/db/activities', [record]);
  }

  // Workouts
  async upsertWorkouts(records: PlannedWorkout[]): Promise<void> {
    await this.post('/db/workouts', records);
  }

  async getWorkouts(oldest: string, newest: string): Promise<PlannedWorkout[]> {
    return this.get('/db/workouts', { oldest, newest });
  }

  async deleteWorkouts(ids: string[]): Promise<void> {
    await this.post('/db/workouts/delete', { ids });
  }

  // Wellness
  async upsertWellness(records: WellnessDBRecord[]): Promise<void> {
    await this.post('/db/wellness', records);
  }

  async getWellness(oldest: string, newest: string): Promise<WellnessDBRecord[]> {
    return this.get('/db/wellness', { oldest, newest });
  }

  // AI Reports
  async saveAiReport(report: AiReport): Promise<void> {
    await this.post('/db/ai-reports', report);
  }

  async updateAiReportReply(id: string, reply: string | null, status: AiReport['status'], errorMessage?: string): Promise<void> {
    await this.patch(`/db/ai-reports/${id}`, { reply, status, error_message: errorMessage ?? null });
  }

  async getAiReports(limit: number): Promise<AiReport[]> {
    return this.get('/db/ai-reports', { limit: String(limit) });
  }

  async getAiReportById(id: string): Promise<AiReport | undefined> {
    try {
      return await this.get<AiReport>(`/db/ai-reports/${id}`);
    } catch {
      return undefined;
    }
  }

  async deleteAiReport(id: string): Promise<void> {
    await this.delete(`/db/ai-reports/${id}`);
  }

  // Sync State
  async getSyncState(id: string): Promise<SyncState | undefined> {
    try {
      return await this.get<SyncState>(`/db/sync-state/${id}`);
    } catch {
      return undefined;
    }
  }

  async upsertSyncState(id: string, timestamp: string): Promise<void> {
    await this.post('/db/sync-state', { id, last_sync_at: timestamp });
  }

  // Daily Context
  async getDailyContext(date: string): Promise<DailyContext | undefined> {
    try {
      return await this.get<DailyContext>(`/db/daily-context/${date}`);
    } catch {
      return undefined;
    }
  }

  async getAllDailyContexts(limit: number): Promise<DailyContext[]> {
    return this.get('/db/daily-context', { limit: String(limit) });
  }

  async deleteDailyContext(date: string): Promise<void> {
    await this.delete(`/db/daily-context/${date}`);
  }

  async upsertDailyContext(context: DailyContext): Promise<void> {
    await this.post('/db/daily-context', context);
  }

  // FTP
  async upsertFtp(records: FtpRecord[]): Promise<void> {
    await this.post('/db/ftp', records);
  }

  async getFtp(oldest: string, newest: string): Promise<FtpRecord[]> {
    return this.get('/db/ftp', { oldest, newest });
  }

  async getFtpByDate(date: string): Promise<FtpRecord | undefined> {
    try {
      return await this.get<FtpRecord>(`/db/ftp/${date}`);
    } catch {
      return undefined;
    }
  }

  // Full data export
  async getAllActivities(): Promise<ActivityDBRecord[]> {
    return this.get('/db/activities/all');
  }

  async getAllWorkouts(): Promise<PlannedWorkout[]> {
    return this.get('/db/workouts/all');
  }

  async getAllWellness(): Promise<WellnessDBRecord[]> {
    return this.get('/db/wellness/all');
  }

  async getAllAiReports(): Promise<AiReport[]> {
    return this.get('/db/ai-reports/all');
  }

  async getAllDailyContextsFull(): Promise<DailyContext[]> {
    return this.get('/db/daily-context/all');
  }

  async getAllSyncStates(): Promise<SyncState[]> {
    return this.get('/db/sync-state/all');
  }

  async getAllFtp(): Promise<FtpRecord[]> {
    return this.get('/db/ftp/all');
  }

  // Workout combinations
  async getWorkoutCombinations(ftp: number, tssMin: number, tssMax: number, powerMin?: number, powerMax?: number): Promise<WorkoutCombination[]> {
    return this.get('/db/workout-combinations', {
      ftp: String(ftp),
      tssMin: String(tssMin),
      tssMax: String(tssMax),
      ...(powerMin ? { powerMin: String(powerMin) } : {}),
      ...(powerMax ? { powerMax: String(powerMax) } : {}),
    });
  }

  async precomputeWorkoutCombinations(ftp: number): Promise<{ success: boolean; combinations_count: number }> {
    return this.post('/db/workout-combinations/precompute', { ftp });
  }

  async getWorkoutCombinationsStatus(ftp: number): Promise<{ ftp: number; count: number }> {
    return this.get('/db/workout-combinations/status', { ftp: String(ftp) });
  }
}

let cloudProvider: DbProvider | null = null;
let localProvider: DbProvider | null = null;

export function getCloudProvider(): DbProvider {
  if (!cloudProvider) {
    cloudProvider = new SupabaseProvider();
  }
  return cloudProvider;
}

export function getLocalProvider(): DbProvider {
  if (!localProvider) {
    localProvider = new HttpProvider();
  }
  return localProvider;
}

export function getDbProvider(): DbProvider {
  const mode = getStorageMode();
  return mode === 'local' ? getLocalProvider() : getCloudProvider();
}
