import type { Activity, ActivityInterval, AthleteProfile, PlannedWorkout, WellnessRaw } from '../types/intervals';

const BASE_URL = 'https://intervals.icu/api/v1';
// 用于浏览器模拟登录方式的 URL（使用相对路径走 Vite 代理，避免 CORS 问题）
const BASE_URL_WEB = '/api';

/**
 * 根据 Intervals.icu 的 Basic 认证规则获取 Headers
 * 用户名为 API_KEY，密码为真实的 api key
 */
function getBasicAuthHeaders(apiKey: string): HeadersInit {
  return {
    'Authorization': 'Basic ' + btoa('API_KEY:' + apiKey),
    'Accept': 'application/json',
  };
}

/**
 * 运动员设置（包含 FTP）
 */
export interface AthleteSettings {
  ftp: number;
  wPrime?: number;
  pMax?: number;
  weight?: number;
}

/**
 * 获取运动员设置（包括 FTP）
 * 从 /athlete/{id} API 获取 sportSettings 中的 FTP
 */
export async function fetchAthleteSettings(
  athleteId: string,
  apiKey: string
): Promise<AthleteSettings | null> {
  const url = `${BASE_URL}/athlete/${athleteId}`;

  try {
    const response = await fetch(url, {
      method: 'GET',
      headers: getBasicAuthHeaders(apiKey),
    });

    if (!response.ok) {
      console.warn(`获取运动员设置失败: ${response.status}`);
      return null;
    }

    const data = await response.json();

    // 从 sportSettings 中获取 Ride 类型的 FTP
    const rideSettings = data.sportSettings?.find(
      (s: any) => s.types?.includes('Ride')
    );

    if (rideSettings) {
      return {
        ftp: rideSettings.ftp || 280,
        wPrime: rideSettings.wPrime,
        pMax: rideSettings.pMax,
        weight: data.weight,
      };
    }

    // 如果没有找到 Ride 设置，返回默认值
    return {
      ftp: 280,
      weight: data.weight,
    };
  } catch (error) {
    console.warn('获取运动员设置异常:', error);
    return null;
  }
}

/**
 * 获取活动列表
 * 对应 Python 脚本中的 fetch_activities
 * fields 参数可指定返回字段，如 'id' 表示只返回 id 列表，减少数据传输
 */
export async function fetchActivities(
  athleteId: string,
  apiKey: string,
  oldest: string = '2025-01-01',
  limit?: number,
  fields?: string
): Promise<Activity[]> {
  const params = new URLSearchParams({ oldest });
  if (limit) {
    params.append('limit', limit.toString());
  }
  if (fields) {
    params.append('fields', fields);
  }

  const url = `${BASE_URL}/athlete/${athleteId}/activities?${params.toString()}`;
  
  const response = await fetch(url, {
    method: 'GET',
    headers: getBasicAuthHeaders(apiKey),
  });

  if (!response.ok) {
    const errText = await response.text();
    throw new Error(`获取 Intervals.icu 活动失败: ${response.status} ${errText}`);
  }

  const data: Activity[] = await response.json();
  return data;
}

/**
 * 获取单条活动详情 (如果需要拉取 intervals 数据)
 */
export async function fetchActivityDetail(
  activityId: string,
  apiKey: string
): Promise<Activity> {
  const url = `${BASE_URL}/activity/${activityId}?intervals=true`;
  const response = await fetch(url, {
    method: 'GET',
    headers: getBasicAuthHeaders(apiKey),
  });

  if (!response.ok) {
    const errText = await response.text();
    throw new Error(`获取活动详情失败 [${activityId}]: ${response.status} ${errText}`);
  }

  return response.json();
}

/**
 * 使用 email + password 模拟浏览器登录，获取 Cookie Session
 * 登录成功时返回 athlete profile（含当前 CTL/ATL/TSB），失败返回 null
 */
export async function loginSession(email: string, password: string): Promise<AthleteProfile | null> {
  const loginUrl = `${BASE_URL_WEB}/login`;
  const body = new URLSearchParams({
    email,
    password,
    deviceClass: 'desktop',
  });

  try {
    const response = await fetch(loginUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'Accept': 'application/json',
      },
      body: body.toString(),
      credentials: 'include',
    });

    if (!response.ok) {
      console.warn(`登录失败: ${response.status}`);
      return null;
    }

    const result = await response.json();
    // 登录成功时返回 {"athlete": {...}, "settings": {...}}
    if (result?.athlete?.id) {
      console.log(`✅ 登录成功: ${result.athlete.name}`);
      return result.athlete as AthleteProfile;
    }

    return null;
  } catch (error) {
    console.warn('登录请求失败（可能是 CORS 限制）:', error);
    return null;
  }
}

/**
 * 获取运动员指定日期的 wellness 数据（含 CTL/ATL/TSB）
 */
export async function fetchAthleteProfile(
  athleteId: string,
  apiKey: string,
  dateStr: string
): Promise<AthleteProfile | null> {
  const url = `${BASE_URL}/athlete/${athleteId}/wellness/${dateStr}`;
  try {
    const response = await fetch(url, {
      method: 'GET',
      headers: getBasicAuthHeaders(apiKey),
    });
    if (!response.ok) return null;
    const data = await response.json();
    return {
      id: athleteId,
      name: '',
      icu_ctl: data.ctl,
      icu_atl: data.atl,
      icu_tsb: data.tsb,
    };
  } catch {
    return null;
  }
}

/**
 * 获取指定日期范围的 wellness 数据（批量接口）
 */
export async function fetchWellnessRange(
  athleteId: string,
  apiKey: string,
  oldest: string,
  newest: string
): Promise<WellnessRaw[]> {
  const params = new URLSearchParams({ oldest, newest });
  const url = `${BASE_URL}/athlete/${athleteId}/wellness?${params.toString()}`;

  try {
    const response = await fetch(url, {
      method: 'GET',
      headers: getBasicAuthHeaders(apiKey),
    });

    if (!response.ok) {
      console.warn(`获取 Wellness 数据失败: ${response.status}`);
      return [];
    }

    const data: WellnessRaw[] = await response.json();
    return Array.isArray(data) ? data.filter(d => d && d.id) : [];
  } catch (error) {
    console.warn('获取 Wellness 数据异常:', error);
    return [];
  }
}

/**
 * 获取训练计划（events API），只返回 WORKOUT 类型
 */
export async function fetchPlannedWorkouts(
  athleteId: string,
  apiKey: string,
  oldest: string,
  newest: string
): Promise<PlannedWorkout[]> {
  const params = new URLSearchParams({ oldest, newest });
  const url = `${BASE_URL}/athlete/${athleteId}/events?${params.toString()}`;

  const response = await fetch(url, {
    method: 'GET',
    headers: getBasicAuthHeaders(apiKey),
  });

  if (!response.ok) {
    const errText = await response.text();
    throw new Error(`获取训练计划失败: ${response.status} ${errText}`);
  }

  const rawEvents: any[] = await response.json();

  return rawEvents
    .filter(e => e.category === 'WORKOUT')
    .map(e => ({
      id: String(e.id),
      start_date_local: (e.start_date_local || '').slice(0, 10),
      name: e.name || '',
      icu_training_load: e.icu_training_load != null ? Math.round(Number(e.icu_training_load)) : null,
      moving_time: e.moving_time != null ? Math.round(Number(e.moving_time)) : null,
      description: e.description || null,
      paired_activity_id: e.paired_activity_id != null ? String(e.paired_activity_id) : undefined,
      external_id: e.external_id || undefined,
      workout_type: e.type === 'Ride' ? undefined : (e.type as 'intensity' | 'recovery' | 'endurance' | 'LSD' | undefined),
    }));
}

/**
 * 使用浏览器 Cookie Session 获取 Strava 活动详情
 * 对应 Python 脚本中的 fetch_activity_detail_browser
 * 使用 /api/activity/{id} 和 /api/activity/{id}/intervals 两个端点
 */
export async function fetchActivityDetailBrowser(activityId: string): Promise<Activity | null> {
  const baseUrl = `${BASE_URL_WEB}/activity/${activityId}`;
  const intervalsUrl = `${BASE_URL_WEB}/activity/${activityId}/intervals`;
  const browserHeaders: HeadersInit = {
    'Accept': 'application/json',
    'Referer': `https://intervals.icu/activities/${activityId}/data`,
  };

  try {
    // 1. 获取基础活动数据
    const baseResponse = await fetch(baseUrl, {
      method: 'GET',
      headers: browserHeaders,
      credentials: 'include', // 携带登录后的 Cookie
    });

    if (!baseResponse.ok) {
      throw new Error(`获取基础数据失败: ${baseResponse.status}`);
    }

    const baseData = await baseResponse.json() as Activity;

    // 2. 获取 intervals 数据
    let icuIntervals: ActivityInterval[] = [];
    try {
      const intervalsResponse = await fetch(intervalsUrl, {
        method: 'GET',
        headers: browserHeaders,
        credentials: 'include',
      });

      if (intervalsResponse.ok) {
        const intervalsResult = await intervalsResponse.json();
        icuIntervals = intervalsResult?.icu_intervals ?? [];
      }
    } catch {
      console.warn(`获取 intervals 数据失败 [${activityId}]，将使用空数组`);
    }

    // 3. 合并数据（对应 Python 脚本的 activity['icu_intervals'] = intervals_data）
    return { ...baseData, icu_intervals: icuIntervals };
  } catch (error) {
    console.warn(`浏览器方式获取活动详情失败 [${activityId}]:`, error);
    return null;
  }
}

/**
 * 批量创建/更新 workout 到 intervals.icu
 * @param upsert - true 表示按 external_id 覆盖，false 表示新增
 */
export async function bulkUpsertWorkouts(
  athleteId: string,
  apiKey: string,
  workouts: Array<{
    name: string;
    description: string;
    type: string;
    category: string;
    start_date_local: string;
    external_id: string;
  }>,
  upsert: boolean = true
): Promise<void> {
  const url = `${BASE_URL}/athlete/${athleteId}/events/bulk?upsert=${upsert}&upsertOnUid=false&updatePlanApplied=false`;

  const response = await fetch(url, {
    method: 'POST',
    headers: {
      ...getBasicAuthHeaders(apiKey),
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(workouts),
  });

  if (!response.ok) {
    const errText = await response.text();
    throw new Error(`批量更新 workout 失败：${response.status} ${errText}`);
  }
}

/**
 * 批量删除 workout
 */
export async function bulkDeleteWorkouts(
  athleteId: string,
  apiKey: string,
  externalIds: string[]
): Promise<void> {
  const url = `${BASE_URL}/athlete/${athleteId}/events/bulk-delete`;

  const response = await fetch(url, {
    method: 'PUT',
    headers: {
      ...getBasicAuthHeaders(apiKey),
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(externalIds.map(id => ({ external_id: id }))),
  });

  if (!response.ok) {
    const errText = await response.text();
    throw new Error(`批量删除 workout 失败：${response.status} ${errText}`);
  }
}

/**
 * 生成随机 external_id 用于人工创建的 workout
 */
export function generateExternalId(): string {
  return `cycpro_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}
