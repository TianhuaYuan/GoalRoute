import type {
  BilibiliCourseStage,
  BilibiliCourseTaskPreview,
  BilibiliParseRequest,
  BilibiliParseResponse,
  ChinaLlmProviderPreset,
  ChinaMcpPreset,
  ChinaPresetsResponse,
  ChinaPushChannel,
  ChinaPushTestRequest,
  ChinaPushTestResponse,
  ClippedActionStep,
  ClippedFlashcard,
  DevRadarPlatform,
  DevRadarPullRequest,
  DevRadarPullResponse,
  DevRadarRecord,
  ImportedMcpServer,
  ImportMcpServerRequest,
  LeetCodeDifficultyStats,
  UrlClipMode,
  UrlClipRequest,
  UrlClipResponse,
} from './types';

const BASE_URL = ((import.meta.env.VITE_API_BASE_URL as string | undefined) ?? '/api/v1').replace(
  /\/$/,
  '',
);

const CSRF_HEADER = 'X-XSRF-TOKEN';
const CSRF_COOKIES = ['XSRF-TOKEN', 'gr_csrf'] as const;

export const GOALROUTE_DATA_MUTATED_EVENT = 'goalroute:data-mutated';

export class ChinaConnectorApiError extends Error {
  readonly status: number;
  readonly code?: string;

  constructor(status: number, message: string, code?: string) {
    super(message);
    this.name = 'ChinaConnectorApiError';
    this.status = status;
    this.code = code;
  }
}

export function dispatchGoalRouteDataMutated(detail?: {
  source: string;
  entityId?: string | null;
}): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent(GOALROUTE_DATA_MUTATED_EVENT, { detail }));
}

function readCookie(name: string): string | null {
  if (typeof document === 'undefined' || !document.cookie) return null;
  const prefix = `${name}=`;
  for (const part of document.cookie.split(';')) {
    const trimmed = part.trim();
    if (trimmed.startsWith(prefix)) {
      const value = decodeURIComponent(trimmed.slice(prefix.length));
      if (value.trim().length > 0) return value.trim();
    }
  }
  return null;
}

function readCsrfCookie(): string | null {
  for (const cookieName of CSRF_COOKIES) {
    const token = readCookie(cookieName);
    if (token) return token;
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
    const afterCookie = readCsrfCookie();
    if (afterCookie) return afterCookie;

    const text = await response.text();
    if (text) {
      try {
        const parsed = JSON.parse(text) as Record<string, unknown>;
        const bodyToken = pickString(parsed, ['csrfToken', 'csrf_token', 'token']);
        if (bodyToken) return bodyToken;
      } catch {
        // 忽略非 JSON 响应体
      }
    }
  } catch {
    return null;
  }

  return readCsrfCookie();
}

function toWarmErrorMessage(status: number, rawMessage?: string): string {
  const cleaned = rawMessage?.trim() ?? '';
  const hasChinese = /[\u4e00-\u9fff]/.test(cleaned);
  const hasDevJargon =
    /(traceback|sql|sqlalchemy|exception|stack|internal server error|bad gateway|cors|fetch failed)/i.test(
      cleaned,
    );

  if (hasChinese && !hasDevJargon && cleaned.length <= 120) {
    return cleaned;
  }
  if (status === 400 || status === 422) {
    return '填写的内容格式有误，请核对链接、账号或地址后再试。';
  }
  if (status === 401) {
    return '登录状态已失效，请重新登录后再试。';
  }
  if (status === 403) {
    return '安全校验未通过，请刷新页面后重试一次。';
  }
  if (status === 404) {
    return '该连接服务暂未就绪，请稍后再试或确认服务已启动。';
  }
  if (status === 429) {
    return '请求过于频繁，请稍等几秒后再试。';
  }
  if (status >= 500) {
    return '服务暂时繁忙，请稍后重试。';
  }
  return '操作未能完成，请检查网络连接后重试。';
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  headers?: Record<string, string>;
}

async function requestJson<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const method = options.method ?? 'GET';
  const headers: Record<string, string> = {
    Accept: 'application/json',
    ...options.headers,
  };

  if (method !== 'GET') {
    const token = await ensureCsrfToken();
    if (token) {
      headers[CSRF_HEADER] = token;
    }
  }

  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  let response: Response;
  try {
    response = await fetch(`${BASE_URL}${path}`, {
      method,
      headers,
      credentials: 'include',
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
    });
  } catch {
    throw new ChinaConnectorApiError(
      0,
      '暂时无法连接服务，请确认网络连接或本地服务已正常运行。',
      'NETWORK_ERROR',
    );
  }

  if (response.status === 204) {
    return undefined as T;
  }

  const rawText = await response.text();
  let parsed: unknown = null;
  if (rawText) {
    try {
      parsed = JSON.parse(rawText);
    } catch {
      parsed = null;
    }
  }

  if (!response.ok) {
    const envelope = isRecord(parsed) ? parsed : null;
    const nestedError = envelope && isRecord(envelope.error) ? envelope.error : null;
    const serverMessage =
      (nestedError ? pickString(nestedError, ['message', 'detail']) : '') ||
      (envelope ? pickString(envelope, ['message', 'detail', 'error']) : '') ||
      rawText;
    const code = nestedError ? pickString(nestedError, ['code']) : undefined;
    throw new ChinaConnectorApiError(
      response.status,
      toWarmErrorMessage(response.status, serverMessage),
      code || undefined,
    );
  }

  return parsed as T;
}

// ---------------------------------------------------------------------------
// 通用字段兼容辅助（camelCase / snake_case）
// ---------------------------------------------------------------------------

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function unwrapPayload(raw: unknown): Record<string, unknown> {
  if (!isRecord(raw)) return {};
  if (isRecord(raw.data)) return raw.data;
  return raw;
}

function pickString(obj: Record<string, unknown>, keys: string[], fallback = ''): string {
  for (const key of keys) {
    const value = obj[key];
    if (typeof value === 'string' && value.trim().length > 0) {
      return value.trim();
    }
  }
  return fallback;
}

function pickNullableString(obj: Record<string, unknown>, keys: string[]): string | null {
  const value = pickString(obj, keys);
  return value.length > 0 ? value : null;
}

function pickNumber(obj: Record<string, unknown>, keys: string[], fallback: number): number {
  for (const key of keys) {
    const value = obj[key];
    if (typeof value === 'number' && Number.isFinite(value)) {
      return value;
    }
    if (typeof value === 'string' && value.trim().length > 0) {
      const parsed = Number(value);
      if (Number.isFinite(parsed)) return parsed;
    }
  }
  return fallback;
}

function pickBoolean(obj: Record<string, unknown>, keys: string[], fallback: boolean): boolean {
  for (const key of keys) {
    const value = obj[key];
    if (typeof value === 'boolean') return value;
  }
  return fallback;
}

function pickStringArray(obj: Record<string, unknown>, keys: string[]): string[] {
  for (const key of keys) {
    const value = obj[key];
    if (Array.isArray(value)) {
      return value
        .map((item) => (typeof item === 'string' ? item.trim() : ''))
        .filter((item) => item.length > 0);
    }
  }
  return [];
}

function extractBvidFromInput(input: string): string {
  const match = input.match(/BV[0-9A-Za-z]{8,12}/);
  return match ? match[0] : input.trim();
}

// ---------------------------------------------------------------------------
// 1. B站课程解析与一键建目标
// ---------------------------------------------------------------------------

function normalizeBilibiliTask(raw: unknown, stageIdx: number, taskIdx: number): BilibiliCourseTaskPreview | null {
  if (typeof raw === 'string' && raw.trim().length > 0) {
    return {
      id: `bili_task_${stageIdx}_${taskIdx}`,
      title: raw.trim(),
      estimatedMinutes: 30,
    };
  }
  if (!isRecord(raw)) return null;
  const title = pickString(raw, ['title', 'name', 'partTitle', 'part_title', 'label']);
  if (!title) return null;
  return {
    id: pickString(raw, ['id', 'taskId', 'task_id'], `bili_task_${stageIdx}_${taskIdx}`),
    title,
    estimatedMinutes: Math.max(
      5,
      Math.round(
        pickNumber(
          raw,
          ['estimatedMinutes', 'estimated_minutes', 'plannedMinutes', 'planned_minutes', 'minutes', 'durationMinutes', 'duration_minutes'],
          30,
        ),
      ),
    ),
  };
}

function normalizeBilibiliStage(raw: unknown, idx: number): BilibiliCourseStage | null {
  if (!isRecord(raw)) return null;
  const title = pickString(raw, ['title', 'name', 'stageTitle', 'stage_title'], `第 ${idx + 1} 阶段`);
  const rawTasks = Array.isArray(raw.tasks)
    ? raw.tasks
    : Array.isArray(raw.episodes)
      ? raw.episodes
      : Array.isArray(raw.items)
        ? raw.items
        : [];

  const tasks = rawTasks
    .map((task, taskIdx) => normalizeBilibiliTask(task, idx, taskIdx))
    .filter((item): item is BilibiliCourseTaskPreview => item !== null);

  const taskSum = tasks.reduce((acc, item) => acc + item.estimatedMinutes, 0);
  const rawMinutes = Math.max(
    1,
    Math.round(
      pickNumber(
        raw,
        ['rawMinutes', 'raw_minutes', 'originalMinutes', 'original_minutes', 'durationMinutes', 'duration_minutes', 'estimatedMinutes', 'estimated_minutes', 'minutes'],
        taskSum || 60,
      ),
    ),
  );
  const calibratedMinutes = Math.max(
    1,
    Math.round(
      pickNumber(
        raw,
        ['calibratedMinutes', 'calibrated_minutes', 'adjustedMinutes', 'adjusted_minutes', 'estimatedMinutes', 'estimated_minutes', 'plannedMinutes', 'planned_minutes'],
        rawMinutes,
      ),
    ),
  );

  const episodeCount = Math.max(
    1,
    Math.round(
      pickNumber(raw, ['episodeCount', 'episode_count', 'partsCount', 'parts_count', 'count'], tasks.length || 1),
    ),
  );
  const episodeRange = pickString(raw, ['episodeRange', 'episode_range', 'range']);

  return {
    id: pickString(raw, ['id', 'stageId', 'stage_id'], `bili_stage_${idx + 1}`),
    title,
    episodeRange: episodeRange || undefined,
    episodeCount,
    rawMinutes,
    calibratedMinutes,
    tasks,
  };
}

function normalizeBilibiliResponse(raw: unknown, req: BilibiliParseRequest): BilibiliParseResponse {
  const root = unwrapPayload(raw);
  const course = isRecord(root.course) ? root.course : root;
  const draft = isRecord(root.planDraft)
    ? root.planDraft
    : isRecord(root.plan_draft)
      ? root.plan_draft
      : isRecord(root.plan)
        ? root.plan
        : isRecord(root.draft)
          ? root.draft
          : root;

  const rawStages = Array.isArray(draft.stages)
    ? draft.stages
    : Array.isArray(root.stages)
      ? root.stages
      : Array.isArray(root.planStages)
        ? root.planStages
        : Array.isArray(root.plan_stages)
          ? root.plan_stages
          : [];

  const stages = rawStages
    .map((stage, idx) => normalizeBilibiliStage(stage, idx))
    .filter((item): item is BilibiliCourseStage => item !== null);

  const stageRawSum = stages.reduce((sum, item) => sum + item.rawMinutes, 0);
  const stageCalibratedSum = stages.reduce((sum, item) => sum + item.calibratedMinutes, 0);
  const stageEpisodeSum = stages.reduce((sum, item) => sum + item.episodeCount, 0);

  const rawTotalMinutes = Math.max(
    1,
    Math.round(
      pickNumber(
        root,
        [
          'rawTotalMinutes',
          'raw_total_minutes',
          'originalTotalMinutes',
          'original_total_minutes',
          'totalDurationMinutes',
          'total_duration_minutes',
          'rawMinutes',
          'raw_minutes',
        ],
        pickNumber(course, ['totalMinutes', 'total_minutes', 'durationMinutes', 'duration_minutes'], stageRawSum || 180),
      ),
    ),
  );

  const optimismRatio = pickNumber(
    root,
    ['optimismRatio', 'optimism_ratio', 'calibrationFactor', 'calibration_factor'],
    req.applyCognitiveCalibration ? 1.25 : 1,
  );

  const calibratedTotalMinutes = Math.max(
    1,
    Math.round(
      pickNumber(
        root,
        [
          'calibratedTotalMinutes',
          'calibrated_total_minutes',
          'adjustedTotalMinutes',
          'adjusted_total_minutes',
          'estimatedTotalMinutes',
          'estimated_total_minutes',
          'totalPlannedMinutes',
          'total_planned_minutes',
        ],
        stageCalibratedSum ||
          Math.round(rawTotalMinutes * (req.applyCognitiveCalibration ? optimismRatio : 1)),
      ),
    ),
  );

  const weeklyAvailableMinutes = Math.max(
    30,
    Math.round(
      pickNumber(
        root,
        ['weeklyAvailableMinutes', 'weekly_available_minutes'],
        req.weeklyAvailableMinutes,
      ),
    ),
  );

  const estimatedWeeks = Math.max(
    1,
    Math.round(
      pickNumber(
        root,
        ['estimatedWeeks', 'estimated_weeks', 'weeksRequired', 'weeks_required'],
        Math.ceil(calibratedTotalMinutes / weeklyAvailableMinutes),
      ),
    ),
  );

  const episodeCount = Math.max(
    1,
    Math.round(
      pickNumber(
        root,
        ['episodeCount', 'episode_count', 'partsCount', 'parts_count', 'videoCount', 'video_count'],
        pickNumber(course, ['episodeCount', 'episode_count', 'pages'], stageEpisodeSum || stages.length || 1),
      ),
    ),
  );

  const rawSource = pickString(root, ['source'], 'bilibili_live');
  const source: 'bilibili_live' | 'offline_fallback' =
    rawSource === 'offline_fallback' ? 'offline_fallback' : 'bilibili_live';

  const goalObj = isRecord(root.goal) ? root.goal : null;
  const goalId =
    pickNullableString(root, ['goalId', 'goal_id', 'createdGoalId', 'created_goal_id']) ??
    (goalObj ? pickNullableString(goalObj, ['goalId', 'goal_id', 'id']) : null);

  const title = pickString(
    root,
    ['title', 'courseTitle', 'course_title', 'name'],
    pickString(course, ['title', 'name'], '未命名 B站课程'),
  );

  return {
    bvid: pickString(root, ['bvid', 'bvId', 'bv_id'], extractBvidFromInput(req.urlOrBvid)),
    title,
    author: pickString(
      root,
      ['author', 'upName', 'up_name', 'ownerName', 'owner_name'],
      pickString(course, ['author', 'owner'], 'B站课程作者'),
    ),
    source,
    episodeCount,
    rawTotalMinutes,
    calibratedTotalMinutes,
    optimismRatio: Number(optimismRatio.toFixed(2)),
    estimatedWeeks,
    weeklyAvailableMinutes,
    applyCognitiveCalibration: pickBoolean(
      root,
      ['applyCognitiveCalibration', 'apply_cognitive_calibration'],
      req.applyCognitiveCalibration,
    ),
    stages,
    goalId,
    createdGoalTitle:
      pickString(root, ['createdGoalTitle', 'created_goal_title']) ||
      (goalObj ? pickString(goalObj, ['title']) : '') ||
      (goalId ? title : undefined),
    message: pickString(root, ['message', 'note']) || undefined,
  };
}

export async function parseBilibiliCourse(
  payload: BilibiliParseRequest,
): Promise<BilibiliParseResponse> {
  const raw = await requestJson<unknown>('/importers/bilibili/parse', {
    method: 'POST',
    body: {
      urlOrBvid: payload.urlOrBvid.trim(),
      weeklyAvailableMinutes: payload.weeklyAvailableMinutes,
      applyCognitiveCalibration: payload.applyCognitiveCalibration,
      createGoal: payload.createGoal,
    },
  });

  const normalized = normalizeBilibiliResponse(raw, payload);
  if (payload.createGoal || normalized.goalId) {
    dispatchGoalRouteDataMutated({
      source: 'bilibili_import',
      entityId: normalized.goalId,
    });
  }
  return normalized;
}

// ---------------------------------------------------------------------------
// 2. 网页剪藏（行动计划草案 / SM-2 记忆卡）
// ---------------------------------------------------------------------------

function normalizeClippedStep(raw: unknown, idx: number): ClippedActionStep | null {
  if (typeof raw === 'string' && raw.trim().length > 0) {
    return {
      id: `clip_step_${idx + 1}`,
      title: raw.trim(),
      estimatedMinutes: 25,
    };
  }
  if (!isRecord(raw)) return null;
  const title = pickString(raw, ['title', 'action', 'step', 'text', 'name']);
  if (!title) return null;
  return {
    id: pickString(raw, ['id', 'stepId', 'step_id'], `clip_step_${idx + 1}`),
    title,
    estimatedMinutes: Math.max(
      5,
      Math.round(
        pickNumber(
          raw,
          ['estimatedMinutes', 'estimated_minutes', 'plannedMinutes', 'planned_minutes', 'minutes'],
          25,
        ),
      ),
    ),
    stageLabel: pickString(raw, ['stageLabel', 'stage_label', 'stage', 'category']) || undefined,
  };
}

function normalizeClippedFlashcard(raw: unknown, idx: number): ClippedFlashcard | null {
  if (!isRecord(raw)) return null;
  const front = pickString(raw, ['front', 'question', 'prompt', 'title']);
  const back = pickString(raw, ['back', 'answer', 'explanation', 'content']);
  if (!front || !back) return null;
  return {
    id: pickString(raw, ['id', 'cardId', 'card_id'], `clip_card_${idx + 1}`),
    front,
    back,
  };
}

function normalizeUrlClipResponse(raw: unknown, req: UrlClipRequest): UrlClipResponse {
  const root = unwrapPayload(raw);
  const rawSteps = Array.isArray(root.actionSteps)
    ? root.actionSteps
    : Array.isArray(root.action_steps)
      ? root.action_steps
      : Array.isArray(root.actionItems)
        ? root.actionItems
        : Array.isArray(root.action_items)
          ? root.action_items
          : Array.isArray(root.actionPoints)
            ? root.actionPoints
            : Array.isArray(root.action_points)
              ? root.action_points
              : Array.isArray(root.steps)
                ? root.steps
                : Array.isArray(root.tasks)
                  ? root.tasks
                  : [];

  const rawCards = Array.isArray(root.flashcards)
    ? root.flashcards
    : Array.isArray(root.reviewCards)
      ? root.reviewCards
      : Array.isArray(root.review_cards)
        ? root.review_cards
        : Array.isArray(root.cards)
          ? root.cards
          : [];

  const actionSteps = rawSteps
    .map((item, idx) => normalizeClippedStep(item, idx))
    .filter((item): item is ClippedActionStep => item !== null);

  const flashcards = rawCards
    .map((item, idx) => normalizeClippedFlashcard(item, idx))
    .filter((item): item is ClippedFlashcard => item !== null);

  const rawMode = pickString(root, ['mode'], req.mode);
  const mode: UrlClipMode = rawMode === 'flashcards' ? 'flashcards' : 'goal_draft';

  const rawSource = pickString(root, ['source'], req.rawText?.trim() ? 'raw_text' : 'web_live');
  const source: 'web_live' | 'raw_text' | 'offline_fallback' =
    rawSource === 'raw_text' || rawSource === 'offline_fallback' ? rawSource : 'web_live';

  return {
    title: pickString(root, ['title', 'articleTitle', 'article_title'], '已提取内容'),
    sourceUrl: pickNullableString(root, ['sourceUrl', 'source_url', 'url']) ?? (req.url?.trim() || null),
    source,
    mode,
    summary: pickString(root, ['summary', 'abstract', 'digest', 'excerpt']),
    actionSteps,
    flashcards,
    savedCount: Math.max(
      0,
      Math.round(
        pickNumber(root, ['savedCount', 'saved_count', 'createdCardsCount', 'created_cards_count'], 0),
      ),
    ),
    goalId: pickNullableString(root, ['goalId', 'goal_id', 'createdGoalId', 'created_goal_id']),
    message: pickString(root, ['message', 'note']) || undefined,
  };
}

export async function clipWebContent(payload: UrlClipRequest): Promise<UrlClipResponse> {
  const body: Record<string, unknown> = {
    url: payload.url?.trim() ?? '',
    rawText: payload.rawText?.trim() ?? '',
    mode: payload.mode,
    goalId: payload.goalId ?? null,
  };
  if (payload.createGoal !== undefined) {
    body.createGoal = payload.createGoal;
  }

  const raw = await requestJson<unknown>('/importers/url-clip', {
    method: 'POST',
    body,
  });

  const normalized = normalizeUrlClipResponse(raw, payload);
  if (
    normalized.savedCount > 0 ||
    Boolean(payload.createGoal) ||
    Boolean(payload.goalId && payload.mode === 'flashcards') ||
    Boolean(normalized.goalId && payload.createGoal)
  ) {
    dispatchGoalRouteDataMutated({
      source: payload.mode === 'flashcards' ? 'url_clip_flashcards' : 'url_clip_goal',
      entityId: normalized.goalId,
    });
  }
  return normalized;
}

// ---------------------------------------------------------------------------
// 3. 5 通道手机与团队实时推送
// ---------------------------------------------------------------------------

function normalizePushTestResponse(
  raw: unknown,
  req: ChinaPushTestRequest,
): ChinaPushTestResponse {
  const root = unwrapPayload(raw);
  const rawChannel = pickString(root, ['channel'], req.channel) as ChinaPushChannel;
  return {
    ok: pickBoolean(root, ['ok', 'success', 'delivered'], true),
    channel: rawChannel,
    latencyMs: Math.max(
      1,
      Math.round(
        pickNumber(root, ['latencyMs', 'latency_ms', 'durationMs', 'duration_ms', 'elapsedMs', 'elapsed_ms'], 0),
      ),
    ),
    httpStatus: Math.round(
      pickNumber(root, ['httpStatus', 'http_status', 'statusCode', 'status_code'], 200),
    ),
    message: pickString(root, ['message', 'detail', 'receipt'], '推送已发出，请留意手机或群通知。'),
    sentAt: pickString(root, ['sentAt', 'sent_at', 'timestamp'], new Date().toISOString()),
  };
}

export async function testChinaPushChannel(
  payload: ChinaPushTestRequest,
): Promise<ChinaPushTestResponse> {
  const raw = await requestJson<unknown>('/channels/push/test', {
    method: 'POST',
    body: {
      channel: payload.channel,
      endpointOrKey: payload.endpointOrKey.trim(),
      title: payload.title.trim(),
      body: payload.body.trim(),
    },
  });

  return normalizePushTestResponse(raw, payload);
}

// ---------------------------------------------------------------------------
// 4. 开发者学习与代码雷达（力扣中国 / Gitee 码云）
// ---------------------------------------------------------------------------

function normalizeDevRadarRecord(
  raw: unknown,
  platform: DevRadarPlatform,
  index: number,
): DevRadarRecord | null {
  if (!isRecord(raw)) return null;
  const fallbackSource: 'leetcode' | 'gitee' = platform === 'leetcode-cn' ? 'leetcode' : 'gitee';
  const rawSource = pickString(raw, ['source'], fallbackSource).toLowerCase();
  const source: 'leetcode' | 'gitee' = rawSource.includes('gitee') ? 'gitee' : 'leetcode';
  const rawStatus = pickString(raw, ['status'], 'PENDING').toUpperCase();
  const status: 'PENDING' | 'CONFIRMED' | 'DISMISSED' =
    rawStatus === 'CONFIRMED' || rawStatus === 'DISMISSED' ? rawStatus : 'PENDING';

  const rawDiff = pickString(raw, ['difficulty', 'level']).toLowerCase();
  const difficulty: 'easy' | 'medium' | 'hard' | undefined =
    rawDiff === 'easy' || rawDiff === 'medium' || rawDiff === 'hard' ? rawDiff : undefined;

  return {
    recordId: pickString(raw, ['recordId', 'record_id', 'id'], `${source}_rec_${index + 1}`),
    source,
    title: pickString(raw, ['title', 'message', 'name'], '外部学习活动记录'),
    summary: pickString(raw, ['summary', 'detail', 'description']),
    observedMinutes: Math.max(
      0,
      Math.round(
        pickNumber(raw, ['observedMinutes', 'observed_minutes', 'estimatedMinutes', 'estimated_minutes', 'minutes'], 20),
      ),
    ),
    status,
    createdAt: pickString(raw, ['createdAt', 'created_at', 'committedAt', 'committed_at', 'timestamp'], new Date().toISOString()),
    repo: pickString(raw, ['repo', 'repository', 'repoName', 'repo_name']) || undefined,
    difficulty,
  };
}

function normalizeDifficultyStats(root: Record<string, unknown>): LeetCodeDifficultyStats | undefined {
  const statsContainer = isRecord(root.difficultyStats)
    ? root.difficultyStats
    : isRecord(root.difficulty_stats)
      ? root.difficulty_stats
      : isRecord(root.stats)
        ? root.stats
        : isRecord(root.progress)
          ? root.progress
          : root;

  const hasAny =
    statsContainer.easy !== undefined ||
    statsContainer.medium !== undefined ||
    statsContainer.hard !== undefined ||
    statsContainer.easyCount !== undefined ||
    statsContainer.easy_count !== undefined;

  if (!hasAny) return undefined;

  const easy = Math.max(0, Math.round(pickNumber(statsContainer, ['easy', 'easyCount', 'easy_count'], 0)));
  const medium = Math.max(0, Math.round(pickNumber(statsContainer, ['medium', 'mediumCount', 'medium_count'], 0)));
  const hard = Math.max(0, Math.round(pickNumber(statsContainer, ['hard', 'hardCount', 'hard_count'], 0)));
  const total = Math.max(
    easy + medium + hard,
    Math.round(pickNumber(statsContainer, ['total', 'totalSolved', 'total_solved', 'solvedCount', 'solved_count'], easy + medium + hard)),
  );
  return { easy, medium, hard, total };
}

function normalizeDevRadarResponse(
  raw: unknown,
  platform: DevRadarPlatform,
  req: DevRadarPullRequest,
): DevRadarPullResponse {
  const root = unwrapPayload(raw);
  const rawRecords = Array.isArray(root.records)
    ? root.records
    : Array.isArray(root.items)
      ? root.items
      : Array.isArray(root.events)
        ? root.events
        : [];

  const records = rawRecords
    .map((item, idx) => normalizeDevRadarRecord(item, platform, idx))
    .filter((item): item is DevRadarRecord => item !== null);

  const defaultSource = platform === 'leetcode-cn' ? 'leetcode_cn_live' : 'gitee_live';
  const rawSource = pickString(root, ['source'], defaultSource);
  const source: 'leetcode_cn_live' | 'gitee_live' | 'offline_fallback' =
    rawSource === 'offline_fallback'
      ? 'offline_fallback'
      : platform === 'leetcode-cn'
        ? 'leetcode_cn_live'
        : 'gitee_live';

  const difficultyStats = platform === 'leetcode-cn' ? normalizeDifficultyStats(root) : undefined;

  return {
    platform,
    source,
    username: pickString(root, ['username', 'user', 'handle'], req.username.trim()),
    pulledCount: Math.max(
      records.length,
      Math.round(pickNumber(root, ['pulledCount', 'pulled_count', 'count'], records.length)),
    ),
    records,
    difficultyStats,
    pulledAt: pickString(root, ['pulledAt', 'pulled_at', 'syncedAt', 'synced_at'], new Date().toISOString()),
    message: pickString(root, ['message', 'note']) || undefined,
  };
}

export async function pullLeetCodeCn(
  payload: DevRadarPullRequest,
): Promise<DevRadarPullResponse> {
  const raw = await requestJson<unknown>('/connectors/leetcode-cn/pull', {
    method: 'POST',
    body: {
      username: payload.username.trim(),
      goalId: payload.goalId ?? null,
    },
  });

  const normalized = normalizeDevRadarResponse(raw, 'leetcode-cn', payload);
  dispatchGoalRouteDataMutated({
    source: 'leetcode_cn_pull',
    entityId: payload.goalId ?? null,
  });
  return normalized;
}

export async function pullGiteeActivity(
  payload: DevRadarPullRequest,
): Promise<DevRadarPullResponse> {
  const raw = await requestJson<unknown>('/connectors/gitee/pull', {
    method: 'POST',
    body: {
      username: payload.username.trim(),
      goalId: payload.goalId ?? null,
    },
  });

  const normalized = normalizeDevRadarResponse(raw, 'gitee', payload);
  dispatchGoalRouteDataMutated({
    source: 'gitee_pull',
    entityId: payload.goalId ?? null,
  });
  return normalized;
}

// ---------------------------------------------------------------------------
// 5. 魔搭 ModelScope MCP 预设目录与一键导入
// ---------------------------------------------------------------------------

function normalizeMcpPreset(raw: unknown, idx: number): ChinaMcpPreset | null {
  if (!isRecord(raw)) return null;
  const name = pickString(raw, ['name', 'title', 'displayName', 'display_name']);
  const endpointUrl = pickString(raw, [
    'endpointUrl',
    'endpoint_url',
    'endpointTemplate',
    'endpoint_template',
    'url',
    'endpoint',
  ]);
  if (!name || !endpointUrl) return null;

  return {
    id: pickString(raw, ['id', 'presetId', 'preset_id', 'slug'], `mcp_preset_${idx + 1}`),
    name,
    description: pickString(raw, ['description', 'summary', 'purpose', 'desc'], '可直接接入使用的云端工具服务'),
    endpointUrl,
    protocol: pickString(raw, ['protocol', 'transport'], 'Streamable HTTP'),
    category: pickString(raw, ['category', 'group', 'kind'], '效率扩展'),
    authHeaderName: pickNullableString(raw, ['authHeaderName', 'auth_header_name']),
    setupHint: pickString(raw, ['setupHint', 'setup_hint', 'authHint', 'auth_hint', 'note']) || undefined,
    tags: pickStringArray(raw, ['tags', 'keywords']),
    featured: pickBoolean(raw, ['featured', 'recommended', 'popular'], false),
  };
}

function normalizeLlmProvider(raw: unknown, idx: number): ChinaLlmProviderPreset | null {
  if (!isRecord(raw)) return null;
  const name = pickString(raw, ['name', 'label', 'providerName', 'provider_name']);
  const baseUrl = pickString(raw, ['baseUrl', 'base_url', 'endpoint']);
  if (!name || !baseUrl) return null;

  const models = pickStringArray(raw, [
    'recommendedModels',
    'recommended_models',
    'models',
    'defaultModels',
    'default_models',
  ]);
  const singleModel = pickString(raw, ['defaultModel', 'default_model', 'model']);
  const recommendedModels = models.length > 0 ? models : singleModel ? [singleModel] : [];

  return {
    id: pickString(raw, ['id', 'providerId', 'provider_id', 'slug'], `llm_provider_${idx + 1}`),
    name,
    baseUrl,
    recommendedModels,
    note: pickString(raw, ['note', 'description', 'hint']) || undefined,
  };
}

export async function fetchChinaPresets(): Promise<ChinaPresetsResponse> {
  const raw = await requestJson<unknown>('/integrations/china-presets', {
    method: 'GET',
  });
  const root = unwrapPayload(raw);

  const rawMcp = Array.isArray(root.mcpPresets)
    ? root.mcpPresets
    : Array.isArray(root.mcp_presets)
      ? root.mcp_presets
      : [];

  const rawLlm = Array.isArray(root.llmProviders)
    ? root.llmProviders
    : Array.isArray(root.llm_providers)
      ? root.llm_providers
      : [];

  return {
    mcpPresets: rawMcp
      .map((item, idx) => normalizeMcpPreset(item, idx))
      .filter((item): item is ChinaMcpPreset => item !== null),
    llmProviders: rawLlm
      .map((item, idx) => normalizeLlmProvider(item, idx))
      .filter((item): item is ChinaLlmProviderPreset => item !== null),
  };
}

export async function importMcpPresetServer(
  payload: ImportMcpServerRequest,
): Promise<ImportedMcpServer> {
  const raw = await requestJson<unknown>('/integrations/mcp/servers', {
    method: 'POST',
    body: {
      name: payload.name.trim(),
      endpointUrl: payload.endpointUrl.trim(),
      authHeaderName: payload.authHeaderName ?? null,
      enabled: payload.enabled ?? true,
    },
  });

  const root = unwrapPayload(raw);
  const server: ImportedMcpServer = {
    serverId: pickString(root, ['serverId', 'server_id', 'id'], `mcp_${Date.now()}`),
    name: pickString(root, ['name'], payload.name.trim()),
    endpointUrl: pickString(root, ['endpointUrl', 'endpoint_url'], payload.endpointUrl.trim()),
    lastStatus: pickString(root, ['lastStatus', 'last_status', 'status'], 'CONNECTED'),
    enabled: pickBoolean(root, ['enabled'], true),
  };

  dispatchGoalRouteDataMutated({
    source: 'mcp_server_import',
    entityId: server.serverId,
  });

  return server;
}
