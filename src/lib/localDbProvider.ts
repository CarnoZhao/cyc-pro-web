import type { ActivityDBRecord, PlannedWorkout, WellnessDBRecord, SyncState, DailyContext, FtpRecord } from '../types/intervals';
import type { AiReport } from './db';
import type { DbProvider, WorkoutCombination } from './dbProvider';

const DB_NAME = 'cyc-pro-db';
const DB_VERSION = 2;
const STORES = ['activities', 'workouts', 'wellness', 'ai_reports', 'sync_state', 'daily_context', 'ftp'] as const;
type StoreName = (typeof STORES)[number];

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      for (const store of STORES) {
        if (!db.objectStoreNames.contains(store)) {
          db.createObjectStore(store, { keyPath: store === 'daily_context' ? 'date' : 'id' });
        }
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function idbGetAll<T>(store: StoreName): Promise<T[]> {
  return new Promise((resolve, reject) => {
    openDb().then(db => {
      const tx = db.transaction(store, 'readonly');
      const req = tx.objectStore(store).getAll();
      req.onsuccess = () => resolve(req.result as T[]);
      req.onerror = () => reject(req.error);
    }).catch(reject);
  });
}

function idbGet<T>(store: StoreName, key: string): Promise<T | undefined> {
  return new Promise((resolve, reject) => {
    openDb().then(db => {
      const req = db.transaction(store, 'readonly').objectStore(store).get(key);
      req.onsuccess = () => resolve(req.result as T | undefined);
      req.onerror = () => reject(req.error);
    }).catch(reject);
  });
}

function idbPut(store: StoreName, value: any): Promise<void> {
  return new Promise((resolve, reject) => {
    openDb().then(db => {
      const req = db.transaction(store, 'readwrite').objectStore(store).put(value);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    }).catch(reject);
  });
}

function idbPutBatch(store: StoreName, values: any[]): Promise<void> {
  return new Promise((resolve, reject) => {
    openDb().then(db => {
      const tx = db.transaction(store, 'readwrite');
      const os = tx.objectStore(store);
      for (const v of values) os.put(v);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    }).catch(reject);
  });
}

function idbDelete(store: StoreName, key: string): Promise<void> {
  return new Promise((resolve, reject) => {
    openDb().then(db => {
      const req = db.transaction(store, 'readwrite').objectStore(store).delete(key);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    }).catch(reject);
  });
}


export class LocalDbProvider implements DbProvider {
  // Activities
  async upsertActivities(records: ActivityDBRecord[]): Promise<void> {
    await idbPutBatch('activities', records);
  }

  async getActivities(limit: number, offset: number): Promise<ActivityDBRecord[]> {
    const all = await idbGetAll<ActivityDBRecord>('activities');
    all.sort((a, b) => b.start_date_local.localeCompare(a.start_date_local));
    return all.slice(offset, offset + limit);
  }

  async getActivityDetail(id: string): Promise<ActivityDBRecord | undefined> {
    return idbGet<ActivityDBRecord>('activities', id);
  }

  async upsertSingleActivity(record: ActivityDBRecord): Promise<void> {
    await idbPut('activities', record);
  }

  // Workouts
  async upsertWorkouts(records: PlannedWorkout[]): Promise<void> {
    await idbPutBatch('workouts', records);
  }

  async getWorkouts(oldest: string, newest: string): Promise<PlannedWorkout[]> {
    const all = await idbGetAll<PlannedWorkout>('workouts');
    return all
      .filter(w => w.start_date_local >= oldest && w.start_date_local <= newest)
      .sort((a, b) => a.start_date_local.localeCompare(b.start_date_local));
  }

  async deleteWorkouts(ids: string[]): Promise<void> {
    for (const id of ids) {
      await idbDelete('workouts', id);
    }
  }

  // Wellness
  async upsertWellness(records: WellnessDBRecord[]): Promise<void> {
    await idbPutBatch('wellness', records);
  }

  async getWellness(oldest: string, newest: string): Promise<WellnessDBRecord[]> {
    const all = await idbGetAll<WellnessDBRecord>('wellness');
    return all
      .filter(w => w.id >= oldest && w.id <= newest)
      .sort((a, b) => b.id.localeCompare(a.id));
  }

  // AI Reports
  async saveAiReport(report: AiReport): Promise<void> {
    await idbPut('ai_reports', report);
  }

  async updateAiReportReply(id: string, reply: string | null, status: AiReport['status'], errorMessage?: string): Promise<void> {
    const existing = await idbGet<AiReport>('ai_reports', id);
    if (!existing) return;
    await idbPut('ai_reports', { ...existing, reply, status, error_message: errorMessage ?? null });
  }

  async getAiReports(limit: number): Promise<AiReport[]> {
    const all = await idbGetAll<AiReport>('ai_reports');
    all.sort((a, b) => b.created_at.localeCompare(a.created_at));
    return all.slice(0, limit);
  }

  async getAiReportById(id: string): Promise<AiReport | undefined> {
    return idbGet<AiReport>('ai_reports', id);
  }

  async deleteAiReport(id: string): Promise<void> {
    await idbDelete('ai_reports', id);
  }

  // Sync State
  async getSyncState(id: string): Promise<SyncState | undefined> {
    return idbGet<SyncState>('sync_state', id);
  }

  async upsertSyncState(id: string, timestamp: string): Promise<void> {
    await idbPut('sync_state', { id, last_sync_at: timestamp });
  }

  // Daily Context
  async getDailyContext(date: string): Promise<DailyContext | undefined> {
    return idbGet<DailyContext>('daily_context', date);
  }

  async getAllDailyContexts(limit: number): Promise<DailyContext[]> {
    const all = await idbGetAll<DailyContext>('daily_context');
    all.sort((a, b) => b.date.localeCompare(a.date));
    return all.slice(0, limit);
  }

  async deleteDailyContext(date: string): Promise<void> {
    await idbDelete('daily_context', date);
  }

  async upsertDailyContext(context: DailyContext): Promise<void> {
    await idbPut('daily_context', context);
  }

  // FTP
  async upsertFtp(records: FtpRecord[]): Promise<void> {
    await idbPutBatch('ftp', records);
  }

  async getFtp(oldest: string, newest: string): Promise<FtpRecord[]> {
    const all = await idbGetAll<FtpRecord>('ftp');
    return all
      .filter(r => r.id >= oldest && r.id <= newest)
      .sort((a, b) => b.id.localeCompare(a.id));
  }

  async getFtpByDate(date: string): Promise<FtpRecord | undefined> {
    return idbGet<FtpRecord>('ftp', date);
  }

  // Full data export
  async getAllActivities(): Promise<ActivityDBRecord[]> {
    return idbGetAll<ActivityDBRecord>('activities');
  }

  async getAllWorkouts(): Promise<PlannedWorkout[]> {
    return idbGetAll<PlannedWorkout>('workouts');
  }

  async getAllWellness(): Promise<WellnessDBRecord[]> {
    return idbGetAll<WellnessDBRecord>('wellness');
  }

  async getAllAiReports(): Promise<AiReport[]> {
    return idbGetAll<AiReport>('ai_reports');
  }

  async getAllDailyContextsFull(): Promise<DailyContext[]> {
    return idbGetAll<DailyContext>('daily_context');
  }

  async getAllSyncStates(): Promise<SyncState[]> {
    return idbGetAll<SyncState>('sync_state');
  }

  async getAllFtp(): Promise<FtpRecord[]> {
    return idbGetAll<FtpRecord>('ftp');
  }

  // Workout combinations (not supported in IndexedDB mode)
  async getWorkoutCombinations(): Promise<WorkoutCombination[]> {
    throw new Error('Workout combinations only available in local mode');
  }

  async precomputeWorkoutCombinations(): Promise<{ success: boolean; combinations_count: number }> {
    throw new Error('Workout combinations only available in local mode');
  }

  async getWorkoutCombinationsStatus(): Promise<{ ftp: number; count: number }> {
    return { ftp: 0, count: 0 };
  }
}
