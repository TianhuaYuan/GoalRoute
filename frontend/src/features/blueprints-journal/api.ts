import {
  BLUEPRINT_CATALOG,
  BLUEPRINT_CATEGORY_LABELS,
  filterBlueprintCatalog,
  getBlueprintBySlug,
  getBlueprintTaskCount,
} from './blueprintsData';
import type {
  BlueprintAccentTone,
  BlueprintCategoryValue,
  BlueprintFlashcardSample,
  BlueprintIconKey,
  BlueprintListQuery,
  BlueprintListResult,
  BlueprintPaceEstimate,
  BlueprintStageItem,
  BlueprintTaskItem,
  BlueprintTemplate,
  InstallBlueprintPayload,
  InstallBlueprintResult,
} from './types';

export * from './journalApi';

const BASE_URL = ((import.meta.env.VITE_API_BASE_URL as string | undefined) ?? '/api/v1').replace(
  /\/$/,
  '',
);
const CSRF_COOKIES = ['XSRF-TOKEN', 'gr_csrf'] as const;
const CSRF_HEADER = 'X-XSRF-TOKEN';
const FALLBACK_HTTP_STATUSES = new Set([401, 404, 501, 502, 503, 504]);

export const GOALROUTE_DATA_MUTATED_EVENT = 'goalroute:data-mutated';

class BlueprintApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'BlueprintApiError';
    this.status = status;
  }
}

function isMockMode(): boolean {
  const envMode = import.meta.env.VITE_DATA_SOURCE as string | undefined;
  if (envMode === 'mock') return true;
  if (envMode === 'api') return false;
  return typeof __DATA_SOURCE__ !== 'undefined' && __DATA_SOURCE__ === 'mock';
}

export function readCsrfCookieToken(): string | null {
  if (typeof document === 'undefined' || !document.cookie) return null;
  const pairs = document.cookie.split(';');
  for (const cookieName of CSRF_COOKIES) {
    const prefix = `${cookieName}=`;
    for (const rawPart of pairs) {
      const trimmed = rawPart.trim();
      if (trimmed.startsWith(prefix)) {
        const value = trimmed.slice(prefix.length);
        if (value) {
          try {
            return decodeURIComponent(value);
          } catch {
            return value;
          }
        }
      }
    }
  }
  return null;
}

export async function ensureBlueprintCsrfToken(): Promise<string | null> {
  const existing = readCsrfCookieToken();
  if (existing) return existing;

  try {
    const res = await fetch(`${BASE_URL}/auth/csrf`, {
      method: 'GET',
      credentials: 'include',
      headers: { Accept: 'application/json' },
    });
    const afterCookie = readCsrfCookieToken();
    if (afterCookie) return afterCookie;

    if (res.ok) {
      const text = await res.text();
      if (text) {
        const parsed = JSON.parse(text) as Record<string, unknown>;
        const fromBody = parsed.token ?? parsed.csrfToken ?? parsed.csrf_token;
        if (typeof fromBody === 'string' && fromBody.trim()) {
          return fromBody.trim();
        }
      }
    }
  } catch {
    return null;
  }

  return readCsrfCookieToken();
}

export function dispatchGoalRouteDataMutated(detail: Record<string, unknown>): void {
  if (typeof window === 'undefined' || typeof window.dispatchEvent !== 'function') return;
  window.dispatchEvent(
    new CustomEvent(GOALROUTE_DATA_MUTATED_EVENT, {
      detail,
    }),
  );
}

export function calculateEstimatedWeeks(
  totalMinutes: number,
  weeklyMinutes: number,
): BlueprintPaceEstimate {
  const safeTotal = Math.max(60, Number.isFinite(totalMinutes) ? totalMinutes : 60);
  const safeWeekly = Math.max(30, Number.isFinite(weeklyMinutes) ? weeklyMinutes : 300);
  const rawWeeks = safeTotal / safeWeekly;
  const exactWeeks = Math.max(0.5, Math.round(rawWeeks * 10) / 10);
  const weeks = Math.max(1, Math.ceil(rawWeeks));
  const dailyAvgMinutes = Math.max(1, Math.round(safeWeekly / 7));

  let paceLabel = '均衡推进';
  if (safeWeekly <= 210) {
    paceLabel = '从容稳进';
  } else if (safeWeekly <= 480) {
    paceLabel = '均衡推进';
  } else if (safeWeekly <= 780) {
    paceLabel = '高效聚焦';
  } else {
    paceLabel = '高强冲刺';
  }

  return {
    weeks,
    exactWeeks,
    dailyAvgMinutes,
    paceLabel,
  };
}

function asRecord(input: unknown): Record<string, unknown> | null {
  return typeof input === 'object' && input !== null && !Array.isArray(input)
    ? (input as Record<string, unknown>)
    : null;
}

function pickNumber(obj: Record<string, unknown>, keys: readonly string[], fallback: number): number {
  for (const key of keys) {
    const val = obj[key];
    if (typeof val === 'number' && Number.isFinite(val)) return val;
    if (typeof val === 'string' && val.trim() !== '') {
      const parsed = Number(val);
      if (Number.isFinite(parsed)) return parsed;
    }
  }
  return fallback;
}

function pickString(obj: Record<string, unknown>, keys: readonly string[], fallback: string): string {
  for (const key of keys) {
    const val = obj[key];
    if (typeof val === 'string' && val.trim() !== '') return val.trim();
  }
  return fallback;
}

function normalizeCategory(raw: unknown, fallback: BlueprintCategoryValue): BlueprintCategoryValue {
  if (raw === 'academic' || raw === 'career' || raw === 'certification' || raw === 'vitality') {
    return raw;
  }
  return fallback;
}

function normalizeIconKey(raw: unknown, fallback: BlueprintIconKey): BlueprintIconKey {
  const allowed: ReadonlySet<string> = new Set([
    'graduation-cap',
    'sigma',
    'book-open',
    'briefcase',
    'bot',
    'server',
    'languages',
    'award',
    'brain',
    'footprints',
  ]);
  return typeof raw === 'string' && allowed.has(raw) ? (raw as BlueprintIconKey) : fallback;
}

function normalizeTone(raw: unknown, fallback: BlueprintAccentTone): BlueprintAccentTone {
  const allowed: ReadonlySet<string> = new Set(['amber', 'ai', 'emerald', 'cyan', 'rose']);
  return typeof raw === 'string' && allowed.has(raw) ? (raw as BlueprintAccentTone) : fallback;
}

function normalizeTask(raw: unknown, fallbackPrefix: string, index: number): BlueprintTaskItem | null {
  const rec = asRecord(raw);
  if (!rec) return null;
  const title = pickString(rec, ['title', 'name'], '');
  if (!title) return null;
  return {
    id: pickString(rec, ['id', 'taskId', 'task_id'], `${fallbackPrefix}-t${index + 1}`),
    title,
    estimatedMinutes: Math.max(
      15,
      Math.round(pickNumber(rec, ['estimatedMinutes', 'estimated_minutes', 'minutes'], 60)),
    ),
    deliverable: pickString(rec, ['deliverable', 'output', 'artifact'], '阶段任务完成记录'),
  };
}

function normalizeStage(
  raw: unknown,
  slug: string,
  index: number,
): BlueprintStageItem | null {
  const rec = asRecord(raw);
  if (!rec) return null;
  const title = pickString(rec, ['title', 'name'], '');
  if (!title) return null;
  const rawTasks = Array.isArray(rec.tasks) ? rec.tasks : [];
  const tasks = rawTasks
    .map((task, taskIndex) => normalizeTask(task, `${slug}-s${index + 1}`, taskIndex))
    .filter((item): item is BlueprintTaskItem => item !== null);
  return {
    id: pickString(rec, ['id', 'stageId', 'stage_id'], `${slug}-s${index + 1}`),
    order: Math.max(1, Math.round(pickNumber(rec, ['order', 'stageOrder', 'stage_order'], index + 1))),
    title,
    summary: pickString(rec, ['summary', 'description'], '聚焦本阶段核心交付成果'),
    tasks,
  };
}

function normalizeFlashcardSample(
  raw: unknown,
  slug: string,
  index: number,
): BlueprintFlashcardSample | null {
  const rec = asRecord(raw);
  if (!rec) return null;
  const prompt = pickString(rec, ['prompt', 'front', 'question'], '');
  const answer = pickString(rec, ['answer', 'back'], '');
  if (!prompt || !answer) return null;
  return {
    id: pickString(rec, ['id'], `${slug}-fc-${index + 1}`),
    prompt,
    answer,
    tag: pickString(rec, ['tag', 'topic'], '核心要点'),
  };
}

function normalizeBlueprintItem(raw: unknown): BlueprintTemplate | null {
  const rec = asRecord(raw);
  if (!rec) return null;
  const slug = pickString(rec, ['slug', 'id'], '');
  if (!slug) return null;

  const base = getBlueprintBySlug(slug);
  const category = normalizeCategory(rec.category, base?.category ?? 'career');
  const rawStages = Array.isArray(rec.stages) ? rec.stages : null;
  const normalizedStages = rawStages
    ? rawStages
        .map((stage, idx) => normalizeStage(stage, slug, idx))
        .filter((item): item is BlueprintStageItem => item !== null)
    : [];
  const stages = normalizedStages.length > 0 ? normalizedStages : (base?.stages ?? []);

  const computedMinutes = stages.reduce(
    (sum, stage) => sum + stage.tasks.reduce((inner, task) => inner + task.estimatedMinutes, 0),
    0,
  );
  const totalEstimatedMinutes = Math.max(
    120,
    Math.round(
      pickNumber(
        rec,
        ['totalEstimatedMinutes', 'total_estimated_minutes', 'estimatedMinutes', 'estimated_minutes'],
        computedMinutes || base?.totalEstimatedMinutes || 1800,
      ),
    ),
  );

  const rawSamples = rec.flashcardSamples ?? rec.flashcard_samples;
  const normalizedSamples = Array.isArray(rawSamples)
    ? rawSamples
        .map((sample, idx) => normalizeFlashcardSample(sample, slug, idx))
        .filter((item): item is BlueprintFlashcardSample => item !== null)
    : [];

  const rawTags = Array.isArray(rec.tags)
    ? rec.tags.filter((tag): tag is string => typeof tag === 'string' && tag.trim().length > 0)
    : [];

  return {
    slug,
    title: pickString(rec, ['title', 'name'], base?.title ?? slug),
    subtitle: pickString(rec, ['subtitle', 'tagline'], base?.subtitle ?? '按阶段稳步交付的实用路线'),
    summary: pickString(rec, ['summary', 'description'], base?.summary ?? ''),
    category,
    categoryLabel: pickString(
      rec,
      ['categoryLabel', 'category_label'],
      base?.categoryLabel ?? BLUEPRINT_CATEGORY_LABELS[category],
    ),
    audience: pickString(rec, ['audience', 'targetAudience', 'target_audience'], base?.audience ?? '进阶实践者'),
    outcome: pickString(rec, ['outcome', 'expectedOutcome', 'expected_outcome'], base?.outcome ?? '按周沉淀核心产出'),
    iconKey: normalizeIconKey(rec.iconKey ?? rec.icon_key, base?.iconKey ?? 'briefcase'),
    tone: normalizeTone(rec.tone, base?.tone ?? 'amber'),
    totalEstimatedMinutes,
    defaultWeeklyMinutes: Math.max(
      120,
      Math.round(
        pickNumber(
          rec,
          ['defaultWeeklyMinutes', 'default_weekly_minutes'],
          base?.defaultWeeklyMinutes ?? 360,
        ),
      ),
    ),
    minWeeklyMinutes: Math.max(
      60,
      Math.round(pickNumber(rec, ['minWeeklyMinutes', 'min_weekly_minutes'], base?.minWeeklyMinutes ?? 120)),
    ),
    maxWeeklyMinutes: Math.max(
      300,
      Math.round(pickNumber(rec, ['maxWeeklyMinutes', 'max_weekly_minutes'], base?.maxWeeklyMinutes ?? 1200)),
    ),
    flashcardDeckCount: Math.max(
      0,
      Math.round(
        pickNumber(
          rec,
          ['flashcardDeckCount', 'flashcard_deck_count', 'flashcardCount', 'flashcard_count'],
          base?.flashcardDeckCount ?? 24,
        ),
      ),
    ),
    flashcardSamples: normalizedSamples.length > 0 ? normalizedSamples : (base?.flashcardSamples ?? []),
    tags: rawTags.length > 0 ? rawTags : (base?.tags ?? []),
    stages,
  };
}

function buildLocalBlueprintList(params?: BlueprintListQuery): BlueprintListResult {
  const filtered = filterBlueprintCatalog(
    BLUEPRINT_CATALOG,
    params?.category ?? 'all',
    params?.query ?? '',
  );
  return {
    items: filtered,
    total: filtered.length,
    source: 'local',
  };
}

export async function fetchBlueprints(params?: BlueprintListQuery): Promise<BlueprintListResult> {
  if (isMockMode()) {
    return buildLocalBlueprintList(params);
  }

  const searchParams = new URLSearchParams();
  if (params?.category && params.category !== 'all') {
    searchParams.set('category', params.category);
  }
  if (params?.query?.trim()) {
    searchParams.set('q', params.query.trim());
  }
  const qs = searchParams.toString();
  const url = `${BASE_URL}/blueprints${qs ? `?${qs}` : ''}`;

  try {
    const response = await fetch(url, {
      method: 'GET',
      credentials: 'include',
      headers: { Accept: 'application/json' },
    });

    if (!response.ok) {
      if (FALLBACK_HTTP_STATUSES.has(response.status)) {
        return buildLocalBlueprintList(params);
      }
      throw new BlueprintApiError(response.status, '蓝图列表暂时不可用，请稍后重试。');
    }

    const rawText = await response.text();
    let parsed: unknown = null;
    try {
      parsed = rawText ? JSON.parse(rawText) : null;
    } catch {
      return buildLocalBlueprintList(params);
    }

    const rawItems = Array.isArray(parsed)
      ? parsed
      : Array.isArray(asRecord(parsed)?.items)
        ? (asRecord(parsed)?.items as unknown[])
        : Array.isArray(asRecord(parsed)?.blueprints)
          ? (asRecord(parsed)?.blueprints as unknown[])
          : Array.isArray(asRecord(parsed)?.data)
            ? (asRecord(parsed)?.data as unknown[])
            : [];

    const normalized = rawItems
      .map(normalizeBlueprintItem)
      .filter((item): item is BlueprintTemplate => item !== null);

    if (normalized.length === 0 && !params?.query?.trim() && (!params?.category || params.category === 'all')) {
      return buildLocalBlueprintList(params);
    }

    const filtered = filterBlueprintCatalog(
      normalized,
      params?.category ?? 'all',
      params?.query ?? '',
    );
    return {
      items: filtered,
      total: filtered.length,
      source: 'api',
    };
  } catch (err) {
    if (err instanceof BlueprintApiError && !FALLBACK_HTTP_STATUSES.has(err.status)) {
      throw err;
    }
    return buildLocalBlueprintList(params);
  }
}

function buildLocalInstallResult(
  slug: string,
  payload: InstallBlueprintPayload,
): InstallBlueprintResult {
  const blueprint = getBlueprintBySlug(slug);
  const totalMinutes = blueprint?.totalEstimatedMinutes ?? 1800;
  const estimate = calculateEstimatedWeeks(totalMinutes, payload.weeklyMinutes);
  const goalId = `goal_bp_${slug}_${Date.now()}`;
  const result: InstallBlueprintResult = {
    goalId,
    slug,
    title: blueprint?.title ?? slug,
    weeklyMinutes: payload.weeklyMinutes,
    estimatedWeeks: estimate.weeks,
    stageCount: blueprint?.stages.length ?? 3,
    taskCount: blueprint ? getBlueprintTaskCount(blueprint) : 9,
    importedFlashcardCount: payload.importFlashcards ? (blueprint?.flashcardDeckCount ?? 24) : 0,
    persistedVia: 'local',
    installedAt: new Date().toISOString(),
  };

  dispatchGoalRouteDataMutated({
    type: 'blueprint-installed',
    goalId: result.goalId,
    slug: result.slug,
  });

  return result;
}

export async function installBlueprint(
  slug: string,
  payload: InstallBlueprintPayload,
): Promise<InstallBlueprintResult> {
  const safePayload: InstallBlueprintPayload = {
    weeklyMinutes: Math.max(120, Math.min(1200, Math.round(payload.weeklyMinutes))),
    importFlashcards: Boolean(payload.importFlashcards),
    ...(payload.startDate ? { startDate: payload.startDate } : {}),
  };

  if (isMockMode()) {
    return buildLocalInstallResult(slug, safePayload);
  }

  const headers: Record<string, string> = {
    Accept: 'application/json',
    'Content-Type': 'application/json',
  };
  const csrfToken = await ensureBlueprintCsrfToken();
  if (csrfToken) {
    headers[CSRF_HEADER] = csrfToken;
  }

  try {
    const response = await fetch(`${BASE_URL}/blueprints/${encodeURIComponent(slug)}/install`, {
      method: 'POST',
      credentials: 'include',
      headers,
      body: JSON.stringify(safePayload),
    });

    if (!response.ok) {
      if (FALLBACK_HTTP_STATUSES.has(response.status)) {
        return buildLocalInstallResult(slug, safePayload);
      }
      throw new BlueprintApiError(response.status, '克隆计划时出现异常，请稍后重试。');
    }

    const rawText = await response.text();
    let parsed: unknown = null;
    try {
      parsed = rawText ? JSON.parse(rawText) : null;
    } catch {
      parsed = null;
    }

    const rec = asRecord(parsed) ?? {};
    const nestedGoal = asRecord(rec.goal) ?? {};
    const blueprint = getBlueprintBySlug(slug);
    const estimate = calculateEstimatedWeeks(
      blueprint?.totalEstimatedMinutes ?? 1800,
      safePayload.weeklyMinutes,
    );

    const goalId = pickString(
      rec,
      ['goalId', 'goal_id', 'id'],
      pickString(nestedGoal, ['goalId', 'goal_id', 'id'], `goal_bp_${slug}_${Date.now()}`),
    );

    const result: InstallBlueprintResult = {
      goalId,
      slug: pickString(rec, ['slug'], slug),
      title: pickString(rec, ['title'], blueprint?.title ?? slug),
      weeklyMinutes: pickNumber(
        rec,
        ['weeklyMinutes', 'weekly_minutes'],
        safePayload.weeklyMinutes,
      ),
      estimatedWeeks: pickNumber(rec, ['estimatedWeeks', 'estimated_weeks'], estimate.weeks),
      stageCount: pickNumber(
        rec,
        ['stageCount', 'stage_count'],
        blueprint?.stages.length ?? 3,
      ),
      taskCount: pickNumber(
        rec,
        ['taskCount', 'task_count'],
        blueprint ? getBlueprintTaskCount(blueprint) : 9,
      ),
      importedFlashcardCount: pickNumber(
        rec,
        ['importedFlashcardCount', 'imported_flashcard_count'],
        safePayload.importFlashcards ? (blueprint?.flashcardDeckCount ?? 0) : 0,
      ),
      persistedVia: 'api',
      installedAt: pickString(rec, ['installedAt', 'installed_at'], new Date().toISOString()),
    };

    dispatchGoalRouteDataMutated({
      type: 'blueprint-installed',
      goalId: result.goalId,
      slug: result.slug,
    });

    return result;
  } catch (err) {
    if (err instanceof BlueprintApiError && !FALLBACK_HTTP_STATUSES.has(err.status)) {
      throw err;
    }
    return buildLocalInstallResult(slug, safePayload);
  }
}
