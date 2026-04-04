import { getCloudProvider, getLocalProvider } from './dbProvider';

export interface MigrationProgress {
  step: string;
  count: number;
  total: number;
}

export async function migrateCloudToLocal(
  onProgress?: (progress: MigrationProgress) => void
): Promise<void> {
  const cloud = getCloudProvider();
  const local = getLocalProvider();

  // Activities
  onProgress?.({ step: 'activities', count: 0, total: 0 });
  const activities = await cloud.getAllActivities();
  onProgress?.({ step: 'activities', count: activities.length, total: activities.length });
  await local.upsertActivities(activities);

  // Workouts
  onProgress?.({ step: 'workouts', count: 0, total: 0 });
  const workouts = await cloud.getAllWorkouts();
  onProgress?.({ step: 'workouts', count: workouts.length, total: workouts.length });
  await local.upsertWorkouts(workouts);

  // Wellness
  onProgress?.({ step: 'wellness', count: 0, total: 0 });
  const wellness = await cloud.getAllWellness();
  onProgress?.({ step: 'wellness', count: wellness.length, total: wellness.length });
  await local.upsertWellness(wellness);

  // AI Reports
  onProgress?.({ step: 'ai_reports', count: 0, total: 0 });
  const reports = await cloud.getAllAiReports();
  onProgress?.({ step: 'ai_reports', count: reports.length, total: reports.length });
  for (const r of reports) await local.saveAiReport(r);

  // Daily Context
  onProgress?.({ step: 'daily_context', count: 0, total: 0 });
  const contexts = await cloud.getAllDailyContextsFull();
  onProgress?.({ step: 'daily_context', count: contexts.length, total: contexts.length });
  for (const c of contexts) await local.upsertDailyContext(c);

  // Sync State
  onProgress?.({ step: 'sync_state', count: 0, total: 0 });
  const states = await cloud.getAllSyncStates();
  onProgress?.({ step: 'sync_state', count: states.length, total: states.length });
  for (const s of states) await local.upsertSyncState(s.id, s.last_sync_at);

  onProgress?.({ step: 'done', count: 1, total: 1 });
}
