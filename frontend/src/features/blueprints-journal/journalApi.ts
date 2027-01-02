import dayjs from 'dayjs';
import type {
  CheckinPeriod,
  CreateDailyCheckinPayload,
  DailyCheckinRecord,
  DailyCheckinSummary,
  EnergyLevel,
  MoodEfficiencyStat,
  MoodMeta,
  MoodState,
} from './journalTypes';

const BASE_URL = ((import.meta.env.VITE_API_BASE_URL as string | undefined) ?? '/api/v1').replace(
  /\/$/,
  '',
);
const CSRF_COOKIES = ['XSRF-TOKEN', 'gr_csrf'] as const;
const CSRF_HEADER = 'X-XSRF-TOKEN';
const STORAGE_KEY = 'goalroute.journal.checkins.v1';
const FALLBACK_HTTP_STATUSES = new Set([401, 404, 501, 503]);

export const MOOD_ORDER: readonly MoodState[] = [
  'calm',
  'energized',
  'tired',
  'anxious',
  'breakthrough',
] as const;

export const MOOD_META: Record<MoodState, MoodMeta> = {
  calm: {
    state: 'calm',
    label: '沉稳',
    shortCue: '呼吸均匀，适合稳步推进主线',
    toneToken: 'var(--gr-cyan)',
    softToken: 'var(--gr-cyan-soft)',
    borderToken: 'var(--gr-cyan-border)',
    chartColorVar: '--gr-chart-4',
  },
  energized: {
    state: 'energized',
    label: '高能',
    shortCue: '心力充沛，宜攻克最吃深度的一块',
    toneToken: 'var(--gr-accent-text)',
    softToken: 'var(--gr-accent-soft)',
    borderToken: 'var(--gr-accent-border)',
    chartColorVar: '--gr-chart-1',
  },
  tired: {
    state: 'tired',
    label: '疲惫',
    shortCue: '电量偏低，先把动作缩成轻巧微步',
    toneToken: 'var(--gr-ai)',
    softToken: 'var(--gr-ai-soft)',
    borderToken: 'var(--gr-ai-border)',
    chartColorVar: '--gr-chart-2',
  },
  anxious: {
    state: 'anxious',
    label: '焦虑',
    shortCue: '思绪发散，挑一件最小确定动作落地',
    toneToken: 'var(--gr-rose)',
    softToken: 'var(--gr-rose-soft)',
    borderToken: 'var(--gr-rose-border)',
    chartColorVar: '--gr-chart-5',
  },
  breakthrough: {
    state: 'breakthrough',
    label: '突破',
    shortCue: '卡点已松动，顺势巩固关键产出',
    toneToken: 'var(--gr-emerald)',
    softToken: 'var(--gr-emerald-soft)',
    borderToken: 'var(--gr-emerald-border)',
    chartColorVar: '--gr-chart-3',
  },
};

export const ENERGY_LEVEL_LABELS: Record<EnergyLevel, string> = {
  1: '需要回血',
  2: '偏低缓行',
  3: '平稳在线',
  4: '专注充沛',
  5: '状态拉满',
};

const MOOD_METRIC_BASELINES: Record<MoodState, { focusMinutes: number; completionRate: number }> = {
  calm: { focusMinutes: 92, completionRate: 85 },
  energized: { focusMinutes: 108, completionRate: 90 },
  tired: { focusMinutes: 40, completionRate: 52 },
  anxious: { focusMinutes: 54, completionRate: 59 },
  breakthrough: { focusMinutes: 120, completionRate: 94 },
};

class JournalHttpError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'JournalHttpError';
    this.status = status;
  }
}

function isMockMode(): boolean {
  const envMode = import.meta.env.VITE_DATA_SOURCE as string | undefined;
  if (envMode === 'mock') return true;
  if (envMode === 'api') return false;
  return typeof __DATA_SOURCE__ !== 'undefined' && __DATA_SOURCE__ === 'mock';
}

function readCookie(name: string): string | null {
  if (typeof document === 'undefined' || !document.cookie) return null;
  const prefix = `${name}=`;
  for (const rawPart of document.cookie.split(';')) {
    const part = rawPart.trim();
    if (part.startsWith(prefix)) {
      return decodeURIComponent(part.slice(prefix.length));
    }
  }
  return null;
}

function readCsrfCookie(): string | null {
  for (const cookieName of CSRF_COOKIES) {
    const val = readCookie(cookieName);
    if (val) return val;
  }
  return null;
}

async function ensureCsrfToken(): Promise<string | null> {
  const existing = readCsrfCookie();
  if (existing) return existing;
  try {
    const response = await fetch(`${BASE_URL}/auth/csrf`, {
      method: 'GET',
      credentials: 'include',
      headers: { Accept: 'application/json' },
    });
    const afterFetchCookie = readCsrfCookie();
    if (afterFetchCookie) return afterFetchCookie;
    if (response.ok) {
      const data = (await response.json().catch(() => null)) as
        | { csrfToken?: string; csrf_token?: string; token?: string }
        | null;
      const bodyToken = data?.csrfToken ?? data?.csrf_token ?? data?.token;
      if (typeof bodyToken === 'string' && bodyToken.length > 0) {
        return bodyToken;
      }
    }
  } catch {
    return null;
  }
  return readCsrfCookie();
}

function shouldFallback(error: unknown): boolean {
  if (error instanceof JournalHttpError) {
    return FALLBACK_HTTP_STATUSES.has(error.status);
  }
  return true;
}

function isMoodState(value: unknown): value is MoodState {
  return typeof value === 'string' && (MOOD_ORDER as readonly string[]).includes(value);
}

function clampEnergyLevel(value: unknown): EnergyLevel {
  const num = Number(value);
  if (!Number.isFinite(num)) return 3;
  const rounded = Math.round(num);
  if (rounded <= 1) return 1;
  if (rounded >= 5) return 5;
  return rounded as EnergyLevel;
}

function normalizePeriod(value: unknown): CheckinPeriod {
  return value === 'evening' ? 'evening' : 'morning';
}

function estimateFocusMetrics(
  mood: MoodState,
  energyLevel: EnergyLevel,
): { focusMinutes: number; completionRate: number } {
  const base = MOOD_METRIC_BASELINES[mood];
  const energyDelta = energyLevel - 3;
  const focusMinutes = Math.max(20, Math.min(165, Math.round(base.focusMinutes + energyDelta * 9)));
  const completionRate = Math.max(
    32,
    Math.min(99, Math.round(base.completionRate + energyDelta * 4)),
  );
  return { focusMinutes, completionRate };
}

function normalizeRecord(raw: unknown, fallbackVia: 'api' | 'local'): DailyCheckinRecord | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const moodRaw = obj.mood ?? obj.mood_state ?? obj.state;
  const mood: MoodState = isMoodState(moodRaw) ? moodRaw : 'calm';
  const energyLevel = clampEnergyLevel(obj.energyLevel ?? obj.energy_level ?? 3);
  const period = normalizePeriod(obj.period ?? obj.slot ?? obj.checkin_period);
  const recordedAtRaw = obj.recordedAt ?? obj.recorded_at ?? obj.createdAt ?? obj.created_at;
  const recordedAt =
    typeof recordedAtRaw === 'string' && recordedAtRaw.length > 0
      ? recordedAtRaw
      : new Date().toISOString();
  const idRaw = obj.id ?? obj.entryId ?? obj.checkin_id;
  const id = typeof idRaw === 'string' && idRaw.length > 0 ? idRaw : `chk_${Date.now()}`;
  const noteRaw = obj.note ?? obj.memo ?? '';
  const note = typeof noteRaw === 'string' ? noteRaw : '';

  const estimated = estimateFocusMetrics(mood, energyLevel);
  const focusRaw = obj.focusMinutes ?? obj.focus_minutes;
  const completionRaw = obj.completionRate ?? obj.completion_rate;

  const focusMinutes =
    typeof focusRaw === 'number' && Number.isFinite(focusRaw)
      ? Math.max(0, Math.round(focusRaw))
      : estimated.focusMinutes;
  const completionRate =
    typeof completionRaw === 'number' && Number.isFinite(completionRaw)
      ? Math.max(0, Math.min(100, Math.round(completionRaw)))
      : estimated.completionRate;

  const viaRaw = obj.persistedVia ?? obj.persisted_via;
  const persistedVia: 'api' | 'local' =
    viaRaw === 'api' || viaRaw === 'local' ? viaRaw : fallbackVia;

  return {
    id,
    mood,
    energyLevel,
    period,
    note,
    recordedAt,
    focusMinutes,
    completionRate,
    persistedVia,
  };
}

function buildBaselineCheckins(): DailyCheckinRecord[] {
  const now = dayjs();
  const makeTime = (daysAgo: number, hour: number, minute: number) =>
    now
      .subtract(daysAgo, 'day')
      .hour(hour)
      .minute(minute)
      .second(0)
      .millisecond(0)
      .toISOString();

  // 14 天真实感中文打卡基线：近 6 天连续不断档（不含今日），涵盖 5 种情绪完整样本
  return [
    {
      id: 'chk_base_01',
      mood: 'calm',
      energyLevel: 4,
      period: 'evening',
      note: '按拆分节奏推完核心两节，睡前留 20 分钟复盘。',
      recordedAt: makeTime(1, 21, 35),
      focusMinutes: 98,
      completionRate: 88,
      persistedVia: 'local',
    },
    {
      id: 'chk_base_02',
      mood: 'energized',
      energyLevel: 5,
      period: 'morning',
      note: '早起一杯黑咖啡后思路很清，直接进入主线编码。',
      recordedAt: makeTime(1, 8, 40),
      focusMinutes: 118,
      completionRate: 93,
      persistedVia: 'local',
    },
    {
      id: 'chk_base_03',
      mood: 'breakthrough',
      energyLevel: 5,
      period: 'evening',
      note: '卡了两天的状态流终于理顺，测试全部一次绿灯。',
      recordedAt: makeTime(2, 20, 50),
      focusMinutes: 128,
      completionRate: 96,
      persistedVia: 'local',
    },
    {
      id: 'chk_base_04',
      mood: 'calm',
      energyLevel: 3,
      period: 'morning',
      note: '把杂项延后到下午，上午只保留一个完整番茄段。',
      recordedAt: makeTime(3, 9, 10),
      focusMinutes: 90,
      completionRate: 84,
      persistedVia: 'local',
    },
    {
      id: 'chk_base_05',
      mood: 'anxious',
      energyLevel: 2,
      period: 'morning',
      note: '临近节点有点赶，先挑最确定的 20 分钟清单清障。',
      recordedAt: makeTime(4, 9, 25),
      focusMinutes: 50,
      completionRate: 58,
      persistedVia: 'local',
    },
    {
      id: 'chk_base_06',
      mood: 'energized',
      energyLevel: 4,
      period: 'morning',
      note: '状态轻快，上午连续完成两轮深度阅读与笔记提炼。',
      recordedAt: makeTime(5, 8, 55),
      focusMinutes: 108,
      completionRate: 90,
      persistedVia: 'local',
    },
    {
      id: 'chk_base_07',
      mood: 'tired',
      energyLevel: 2,
      period: 'evening',
      note: '连续开会后有点倦，只做轻量整理后提前休息。',
      recordedAt: makeTime(6, 22, 10),
      focusMinutes: 36,
      completionRate: 48,
      persistedVia: 'local',
    },
    {
      id: 'chk_base_08',
      mood: 'breakthrough',
      energyLevel: 4,
      period: 'evening',
      note: '把论文方法章的逻辑骨架彻底写通，很有成就感。',
      recordedAt: makeTime(8, 21, 15),
      focusMinutes: 116,
      completionRate: 92,
      persistedVia: 'local',
    },
    {
      id: 'chk_base_09',
      mood: 'calm',
      energyLevel: 4,
      period: 'morning',
      note: '静下心核对完数据口径，节奏稳定。',
      recordedAt: makeTime(9, 8, 50),
      focusMinutes: 96,
      completionRate: 87,
      persistedVia: 'local',
    },
    {
      id: 'chk_base_10',
      mood: 'anxious',
      energyLevel: 2,
      period: 'evening',
      note: '任务并行太多，明天改回一次只推两件重点。',
      recordedAt: makeTime(10, 21, 45),
      focusMinutes: 54,
      completionRate: 60,
      persistedVia: 'local',
    },
    {
      id: 'chk_base_11',
      mood: 'energized',
      energyLevel: 4,
      period: 'morning',
      note: '晨间无打扰时段效率很高，提前收完周中里程碑。',
      recordedAt: makeTime(11, 8, 30),
      focusMinutes: 102,
      completionRate: 88,
      persistedVia: 'local',
    },
    {
      id: 'chk_base_12',
      mood: 'tired',
      energyLevel: 1,
      period: 'evening',
      note: '午后犯困明显，晚间只回看了 15 分钟记忆卡片。',
      recordedAt: makeTime(12, 22, 20),
      focusMinutes: 42,
      completionRate: 54,
      persistedVia: 'local',
    },
    {
      id: 'chk_base_13',
      mood: 'calm',
      energyLevel: 3,
      period: 'morning',
      note: '不急不躁，沿着拆好的子步骤平稳推进。',
      recordedAt: makeTime(13, 9, 5),
      focusMinutes: 92,
      completionRate: 85,
      persistedVia: 'local',
    },
    {
      id: 'chk_base_14',
      mood: 'anxious',
      energyLevel: 3,
      period: 'morning',
      note: '起步略微犹豫，用 10 分钟热身任务顺利破冰。',
      recordedAt: makeTime(14, 9, 20),
      focusMinutes: 58,
      completionRate: 62,
      persistedVia: 'local',
    },
  ];
}

function readLocalCheckins(): DailyCheckinRecord[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    const result: DailyCheckinRecord[] = [];
    for (const item of parsed) {
      const normalized = normalizeRecord(item, 'local');
      if (normalized) result.push(normalized);
    }
    return result;
  } catch {
    return [];
  }
}

function writeLocalCheckins(records: DailyCheckinRecord[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(records.slice(0, 60)));
  } catch {
    // 隐身模式或存储配额受限时静默忽略
  }
}

function mergeAndSortCheckins(
  primary: DailyCheckinRecord[],
  secondary: DailyCheckinRecord[],
): DailyCheckinRecord[] {
  const seen = new Set<string>();
  const combined: DailyCheckinRecord[] = [];
  for (const item of [...primary, ...secondary]) {
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    combined.push(item);
  }
  combined.sort((a, b) => dayjs(b.recordedAt).valueOf() - dayjs(a.recordedAt).valueOf());
  return combined;
}

function computeStreakDays(checkins: DailyCheckinRecord[]): number {
  if (checkins.length === 0) return 0;
  const dayKeys = new Set(checkins.map((item) => dayjs(item.recordedAt).format('YYYY-MM-DD')));
  const today = dayjs().startOf('day');
  let cursor = dayKeys.has(today.format('YYYY-MM-DD')) ? today : today.subtract(1, 'day');
  if (!dayKeys.has(cursor.format('YYYY-MM-DD'))) return 0;

  let streak = 0;
  while (dayKeys.has(cursor.format('YYYY-MM-DD'))) {
    streak += 1;
    cursor = cursor.subtract(1, 'day');
  }
  return streak;
}

export function computeMoodEfficiencyStats(checkins: DailyCheckinRecord[]): MoodEfficiencyStat[] {
  return MOOD_ORDER.map((mood) => {
    const matching = checkins.filter((item) => item.mood === mood);
    if (matching.length === 0) {
      return {
        mood,
        label: MOOD_META[mood].label,
        avgFocusMinutes: 0,
        completionRate: 0,
        sampleCount: 0,
      };
    }

    let focusSum = 0;
    let rateSum = 0;
    for (const item of matching) {
      const estimated = estimateFocusMetrics(item.mood, item.energyLevel);
      focusSum += item.focusMinutes ?? estimated.focusMinutes;
      rateSum += item.completionRate ?? estimated.completionRate;
    }

    return {
      mood,
      label: MOOD_META[mood].label,
      avgFocusMinutes: Math.round(focusSum / matching.length),
      completionRate: Math.round(rateSum / matching.length),
      sampleCount: matching.length,
    };
  });
}

export function buildEnergyInsight(
  stats: MoodEfficiencyStat[],
  latest?: DailyCheckinRecord,
): string {
  const populated = stats.filter((item) => item.sampleCount > 0);
  if (populated.length === 0) {
    return '坚持记下早晚状态，几天后就能看清属于自己的高能专注节律。';
  }

  const byFocus = [...populated].sort(
    (a, b) => b.avgFocusMinutes - a.avgFocusMinutes || b.completionRate - a.completionRate,
  );
  const best = byFocus[0];
  const lowest = byFocus[byFocus.length - 1];
  const focusGap = Math.max(0, best.avgFocusMinutes - lowest.avgFocusMinutes);

  if (latest) {
    const latestMeta = MOOD_META[latest.mood];
    if (latest.mood === 'tired' || latest.energyLevel <= 2) {
      return `你在「${best.label}」态平均专注 ${best.avgFocusMinutes} 分钟，此刻电量偏低（${latest.energyLevel}/5 格），先把任务切成 15 分钟轻步骤、早点留出恢复时间更稳妥。`;
    }
    if (latest.mood === 'anxious') {
      return `数据里你在「${best.label}」时完成率可达 ${best.completionRate}%，此刻略微紧绷，先落地一件 15 分钟确定小动作把心绪拉回节奏。`;
    }
    if (latest.mood === 'breakthrough' || latest.mood === 'energized' || latest.energyLevel >= 4) {
      return `当下处于「${latestMeta.label} · ${latest.energyLevel}/5 格」的好窗口，你在「${best.label}」态平均专注 ${best.avgFocusMinutes} 分钟（完成率 ${best.completionRate}%），正好趁热推进今天最关键的一步。`;
    }
    return `此刻「${latestMeta.label}」节奏很稳；近两周你在「${best.label}」时比「${lowest.label}」平均多专注 ${focusGap} 分钟，把深度任务留给高能段会更省力。`;
  }

  if (best.mood !== lowest.mood && focusGap >= 15) {
    return `近两周你在「${best.label}」态平均专注 ${best.avgFocusMinutes} 分钟（完成率 ${best.completionRate}%），比「${lowest.label}」态多出 ${focusGap} 分钟，顺着节律把难点排进好状态时段更轻松。`;
  }

  return `近两周你在「${best.label}」态平均专注 ${best.avgFocusMinutes} 分钟、任务完成率 ${best.completionRate}%，保持规律的晨晚小记能帮你稳住长线输出。`;
}

function buildSummaryFromCheckins(
  checkins: DailyCheckinRecord[],
  source: 'api' | 'local',
  notice?: string,
  latestOverride?: DailyCheckinRecord,
): DailyCheckinSummary {
  const moodStats = computeMoodEfficiencyStats(checkins);
  const latest = latestOverride ?? checkins[0];
  const insightText = buildEnergyInsight(moodStats, latest);
  const streakDays = computeStreakDays(checkins);
  return {
    checkins,
    moodStats,
    insightText,
    streakDays,
    source,
    notice,
  };
}

function extractCheckinsFromResponse(parsed: unknown): DailyCheckinRecord[] {
  if (!parsed) return [];
  if (Array.isArray(parsed)) {
    return parsed
      .map((item) => normalizeRecord(item, 'api'))
      .filter((item): item is DailyCheckinRecord => item !== null);
  }
  if (typeof parsed === 'object') {
    const obj = parsed as Record<string, unknown>;
    const nested =
      obj.checkins ??
      obj.items ??
      (obj.data && typeof obj.data === 'object'
        ? (obj.data as Record<string, unknown>).checkins ??
          (obj.data as Record<string, unknown>).items ??
          obj.data
        : null);
    if (Array.isArray(nested)) {
      return nested
        .map((item) => normalizeRecord(item, 'api'))
        .filter((item): item is DailyCheckinRecord => item !== null);
    }
  }
  return [];
}

function dispatchCheckinMutatedEvent(record: DailyCheckinRecord): void {
  if (typeof window === 'undefined' || typeof CustomEvent === 'undefined') return;
  window.dispatchEvent(
    new CustomEvent('goalroute:data-mutated', {
      detail: {
        type: 'daily-checkin-created',
        checkinId: record.id,
        mood: record.mood,
        energyLevel: record.energyLevel,
      },
    }),
  );
}

export async function fetchDailyCheckins(): Promise<DailyCheckinSummary> {
  const localRecords = readLocalCheckins();
  const baseline = buildBaselineCheckins();

  if (isMockMode()) {
    const merged = mergeAndSortCheckins(localRecords, baseline);
    return buildSummaryFromCheckins(merged, 'local');
  }

  try {
    const [entriesRes, corrRes] = await Promise.all([
      fetch(`${BASE_URL}/journal/entries?days=14`, {
        method: 'GET',
        credentials: 'include',
        headers: { Accept: 'application/json' },
      }),
      fetch(`${BASE_URL}/journal/mood-correlation?days=14`, {
        method: 'GET',
        credentials: 'include',
        headers: { Accept: 'application/json' },
      }).catch(() => null),
    ]);

    const rawText = await entriesRes.text();
    let parsed: unknown = null;
    try {
      parsed = rawText ? JSON.parse(rawText) : null;
    } catch {
      parsed = null;
    }

    if (!entriesRes.ok) {
      throw new JournalHttpError(
        entriesRes.status,
        entriesRes.statusText || `HTTP ${entriesRes.status}`,
      );
    }

    let corrParsed: Record<string, unknown> | null = null;
    if (corrRes && corrRes.ok) {
      try {
        const cText = await corrRes.text();
        corrParsed = cText ? (JSON.parse(cText) as Record<string, unknown>) : null;
      } catch {
        corrParsed = null;
      }
    }

    const apiRecords = extractCheckinsFromResponse(parsed);
    const merged = mergeAndSortCheckins(apiRecords, localRecords);
    const summary = buildSummaryFromCheckins(merged, 'api');
    if (corrParsed && typeof corrParsed.headlineAdvice === 'string' && corrParsed.headlineAdvice.trim()) {
      summary.insightText = corrParsed.headlineAdvice.trim();
    }
    return summary;
  } catch (error) {
    if (!shouldFallback(error)) {
      throw error;
    }
    const merged = mergeAndSortCheckins(localRecords, baseline);
    return buildSummaryFromCheckins(merged, 'local');
  }
}

export async function submitDailyCheckin(
  payload: CreateDailyCheckinPayload,
): Promise<{ record: DailyCheckinRecord; summary: DailyCheckinSummary }> {
  const recordedAt = payload.recordedAt ?? new Date().toISOString();
  const trimmedNote = payload.note.trim();
  const estimated = estimateFocusMetrics(payload.mood, payload.energyLevel);

  const localFallbackRecord: DailyCheckinRecord = {
    id: `chk_local_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    mood: payload.mood,
    energyLevel: payload.energyLevel,
    period: payload.period,
    note: trimmedNote,
    recordedAt,
    focusMinutes: estimated.focusMinutes,
    completionRate: estimated.completionRate,
    persistedVia: 'local',
  };

  const baseline = buildBaselineCheckins();

  if (isMockMode()) {
    const existingLocal = readLocalCheckins();
    const updatedLocal = [localFallbackRecord, ...existingLocal];
    writeLocalCheckins(updatedLocal);
    const merged = mergeAndSortCheckins(updatedLocal, baseline);
    const summary = buildSummaryFromCheckins(merged, 'local', undefined, localFallbackRecord);
    dispatchCheckinMutatedEvent(localFallbackRecord);
    return { record: localFallbackRecord, summary };
  }

  try {
    const csrfToken = await ensureCsrfToken();
    const headers: Record<string, string> = {
      Accept: 'application/json',
      'Content-Type': 'application/json',
    };
    if (csrfToken) {
      headers[CSRF_HEADER] = csrfToken;
    }

    const response = await fetch(`${BASE_URL}/journal/checkin`, {
      method: 'POST',
      credentials: 'include',
      headers,
      body: JSON.stringify({
        mood: payload.mood,
        energyLevel: payload.energyLevel,
        slot: payload.period === 'evening' ? 'evening' : 'morning',
        note: trimmedNote,
        tomorrowIntent: '',
      }),
    });

    const rawText = await response.text();
    let parsed: unknown = null;
    try {
      parsed = rawText ? JSON.parse(rawText) : null;
    } catch {
      parsed = null;
    }

    if (!response.ok) {
      throw new JournalHttpError(response.status, response.statusText || `HTTP ${response.status}`);
    }

    const parsedObj =
      parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null;
    const rawRecord = parsedObj?.record ?? parsedObj?.checkin ?? parsedObj?.data ?? parsedObj;
    const apiRecord =
      normalizeRecord(rawRecord, 'api') ?? {
        ...localFallbackRecord,
        persistedVia: 'api' as const,
      };

    const existingLocal = readLocalCheckins();
    const merged = mergeAndSortCheckins([apiRecord, ...existingLocal], baseline);
    const summary = buildSummaryFromCheckins(merged, 'api', undefined, apiRecord);
    dispatchCheckinMutatedEvent(apiRecord);
    return { record: apiRecord, summary };
  } catch (error) {
    if (!shouldFallback(error)) {
      throw error;
    }
    const existingLocal = readLocalCheckins();
    const updatedLocal = [localFallbackRecord, ...existingLocal];
    writeLocalCheckins(updatedLocal);
    const merged = mergeAndSortCheckins(updatedLocal, baseline);
    const summary = buildSummaryFromCheckins(merged, 'local', undefined, localFallbackRecord);
    dispatchCheckinMutatedEvent(localFallbackRecord);
    return { record: localFallbackRecord, summary };
  }
}
