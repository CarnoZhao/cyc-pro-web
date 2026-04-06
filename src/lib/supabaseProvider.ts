import { supabase } from './supabase';
import type { ActivityDBRecord, PlannedWorkout, WellnessDBRecord, SyncState, DailyContext, FtpRecord } from '../types/intervals';
import type { AiReport } from './db';
import type { DbProvider, WorkoutCombination } from './dbProvider';

const LIST_COLUMNS = [
  'id', 'start_date_local', 'type', 'name', 'source', 'trainer',
  'distance', 'moving_time', 'elapsed_time',
  'icu_average_watts', 'icu_weighted_avg_watts', 'icu_ftp',
  'icu_variability_index', 'icu_intensity',
  'average_heartrate', 'max_heartrate', 'icu_efficiency_factor',
  'icu_power_hr', 'decoupling',
  'average_cadence',
  'icu_training_load', 'icu_atl', 'icu_ctl', 'power_load', 'hr_load',
  'total_elevation_gain',
  'icu_joules', 'icu_joules_above_ftp', 'icu_max_wbal_depletion',
  'average_speed',
  'calories', 'compliance', 'strain_score',
  'icu_power_hr_z2', 'icu_cadence_z2',
  'interval_summary',
].join(',');

export class SupabaseProvider implements DbProvider {
  // Activities
  async upsertActivities(records: ActivityDBRecord[]): Promise<void> {
    const { error } = await supabase.from('activities').upsert(records, { onConflict: 'id' });
    if (error) throw error;
  }

  async getActivities(limit: number, offset: number): Promise<ActivityDBRecord[]> {
    const { data, error } = await supabase
      .from('activities')
      .select(LIST_COLUMNS)
      .order('start_date_local', { ascending: false })
      .range(offset, offset + limit - 1);
    if (error) throw error;
    return (data ?? []) as unknown as ActivityDBRecord[];
  }

  async getActivityDetail(id: string): Promise<ActivityDBRecord | undefined> {
    const { data, error } = await supabase
      .from('activities')
      .select('*')
      .eq('id', id)
      .single();
    if (error) return undefined;
    return data as ActivityDBRecord;
  }

  async upsertSingleActivity(record: ActivityDBRecord): Promise<void> {
    const { error } = await supabase.from('activities').upsert(record, { onConflict: 'id' });
    if (error) throw error;
  }

  // Workouts
  async upsertWorkouts(records: PlannedWorkout[]): Promise<void> {
    const { error } = await supabase.from('workouts').upsert(records, { onConflict: 'id' });
    if (error) throw error;
  }

  async getWorkouts(oldest: string, newest: string): Promise<PlannedWorkout[]> {
    const { data, error } = await supabase
      .from('workouts')
      .select('*')
      .gte('start_date_local', oldest)
      .lte('start_date_local', newest)
      .order('start_date_local', { ascending: true });
    if (error) throw error;
    return (data ?? []) as PlannedWorkout[];
  }

  async deleteWorkouts(ids: string[]): Promise<void> {
    const { error } = await supabase.from('workouts').delete().in('id', ids);
    if (error) throw error;
  }

  // Wellness
  async upsertWellness(records: WellnessDBRecord[]): Promise<void> {
    const { error } = await supabase.from('wellness').upsert(records, { onConflict: 'id' });
    if (error) throw error;
  }

  async getWellness(oldest: string, newest: string): Promise<WellnessDBRecord[]> {
    const { data, error } = await supabase
      .from('wellness')
      .select('*')
      .gte('id', oldest)
      .lte('id', newest)
      .order('id', { ascending: false });
    if (error) throw error;
    return (data ?? []) as WellnessDBRecord[];
  }

  // AI Reports
  async saveAiReport(report: AiReport): Promise<void> {
    const { error } = await supabase.from('ai_reports').upsert(report, { onConflict: 'id' });
    if (error) throw error;
  }

  async updateAiReportReply(id: string, reply: string | null, status: AiReport['status'], errorMessage?: string): Promise<void> {
    const { error } = await supabase
      .from('ai_reports')
      .update({ reply, status, error_message: errorMessage ?? null })
      .eq('id', id);
    if (error) throw error;
  }

  async getAiReports(limit: number): Promise<AiReport[]> {
    const { data, error } = await supabase
      .from('ai_reports')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(limit);
    if (error) throw error;
    return (data ?? []) as AiReport[];
  }

  async getAiReportById(id: string): Promise<AiReport | undefined> {
    const { data, error } = await supabase
      .from('ai_reports')
      .select('*')
      .eq('id', id)
      .single();
    if (error) return undefined;
    return data as AiReport;
  }

  async deleteAiReport(id: string): Promise<void> {
    const { error } = await supabase.from('ai_reports').delete().eq('id', id);
    if (error) throw error;
  }

  // Sync State
  async getSyncState(id: string): Promise<SyncState | undefined> {
    const { data, error } = await supabase
      .from('sync_state')
      .select('last_sync_at')
      .eq('id', id)
      .single();
    if (error || !data) return undefined;
    return data as SyncState;
  }

  async upsertSyncState(id: string, timestamp: string): Promise<void> {
    const { error } = await supabase.from('sync_state').upsert({ id, last_sync_at: timestamp }, { onConflict: 'id' });
    if (error) throw error;
  }

  // Daily Context
  async getDailyContext(date: string): Promise<DailyContext | undefined> {
    const { data, error } = await supabase
      .from('daily_context')
      .select('*')
      .eq('date', date)
      .single();
    if (error || !data) return undefined;
    return data as DailyContext;
  }

  async getAllDailyContexts(limit: number): Promise<DailyContext[]> {
    const { data, error } = await supabase
      .from('daily_context')
      .select('*')
      .order('date', { ascending: false })
      .limit(limit);
    if (error) throw error;
    return (data ?? []) as DailyContext[];
  }

  async deleteDailyContext(date: string): Promise<void> {
    const { error } = await supabase.from('daily_context').delete().eq('date', date);
    if (error) throw error;
  }

  async upsertDailyContext(context: DailyContext): Promise<void> {
    const { error } = await supabase.from('daily_context').upsert(context, { onConflict: 'date' });
    if (error) throw error;
  }

  // FTP
  async upsertFtp(records: FtpRecord[]): Promise<void> {
    const { error } = await supabase.from('ftp').upsert(records, { onConflict: 'id' });
    if (error) throw error;
  }

  async getFtp(oldest: string, newest: string): Promise<FtpRecord[]> {
    const { data, error } = await supabase
      .from('ftp')
      .select('*')
      .gte('id', oldest)
      .lte('id', newest)
      .order('id', { ascending: false });
    if (error) throw error;
    return (data ?? []) as FtpRecord[];
  }

  async getFtpByDate(date: string): Promise<FtpRecord | undefined> {
    const { data, error } = await supabase
      .from('ftp')
      .select('*')
      .eq('id', date)
      .single();
    if (error) return undefined;
    return data as FtpRecord;
  }

  // Full data export
  async getAllActivities(): Promise<ActivityDBRecord[]> {
    const { data, error } = await supabase.from('activities').select('*');
    if (error) throw error;
    return (data ?? []) as unknown as ActivityDBRecord[];
  }

  async getAllWorkouts(): Promise<PlannedWorkout[]> {
    const { data, error } = await supabase.from('workouts').select('*');
    if (error) throw error;
    return (data ?? []) as PlannedWorkout[];
  }

  async getAllWellness(): Promise<WellnessDBRecord[]> {
    const { data, error } = await supabase.from('wellness').select('*');
    if (error) throw error;
    return (data ?? []) as WellnessDBRecord[];
  }

  async getAllAiReports(): Promise<AiReport[]> {
    const { data, error } = await supabase.from('ai_reports').select('*');
    if (error) throw error;
    return (data ?? []) as AiReport[];
  }

  async getAllDailyContextsFull(): Promise<DailyContext[]> {
    const { data, error } = await supabase.from('daily_context').select('*');
    if (error) throw error;
    return (data ?? []) as DailyContext[];
  }

  async getAllSyncStates(): Promise<SyncState[]> {
    const { data, error } = await supabase.from('sync_state').select('*');
    if (error) throw error;
    return (data ?? []) as SyncState[];
  }

  async getAllFtp(): Promise<FtpRecord[]> {
    const { data, error } = await supabase.from('ftp').select('*');
    if (error) throw error;
    return (data ?? []) as FtpRecord[];
  }

  // Workout combinations (not supported in cloud mode)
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
