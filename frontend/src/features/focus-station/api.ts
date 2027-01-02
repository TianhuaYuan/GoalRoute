import dayjs from 'dayjs';
import type {
  CalendarExportResult,
  CalendarTokenResult,
  FocusExecutionLogPayload,
  FocusHeatmapDay,
  FocusSessionRecord,
  GitHubPullResult,
  GitHubPulledCommit,
  SankeyLinkItem,
  SankeyNodeItem,
  UpcomingGoalOption,
  UpcomingScheduleItem,
  UpcomingScheduleResult,
  WeeklyBriefData,
  WeeklyBriefResult,
} from './types';

const BASE_URL = ((import.meta.env.VITE_API_BASE_URL as string | undefined) ?? '/api/v1').replace(
  /\/$/,
  '',
);
const CSRF_COOKIES = ['XSRF-TOKEN', 'gr_csrf'] as const;
const CSRF_HEADER = 'X-XSRF-TOKEN';
const SOFT_EMPTY_STATUSES = new Set([401, 404, 501, 503]);

class FocusStationHttpError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'FocusStationHttpError';
    this.status = status;
  }
}

export function dispatchDataMutated(detail?: { source?: string; entity?: string }): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent('goalroute:data-mutated', { detail }));
}

function readCookie(name: string): string | null {
  if (typeof document === 'undefined' || !document.cookie) return null;
  const prefix = `${name}=`;
  for (const part of document.cookie.split(';')) {
    const trimmed = part.trim();
    if (trimmed.startsWith(prefix)) {
      return decodeURIComponent(trimmed.slice(prefix.length));
    }
  }
  return null;
}

function readCsrfCookie(): string | null {
  for (const cookieName of CSRF_COOKIES) {
    const found = readCookie(cookieName);
    if (found) return found;
  }
  return null;
}

async function ensureCsrfToken(): Promise<string | null> {
  const existing = readCsrfCookie();
  if (existing) return existing;
  try {
    const res = await fetch(`${BASE_URL}/auth/csrf`, {
      credentials: 'include',
      headers: { Accept: 'application/json' },
    });
    const cookieAfter = readCsrfCookie();
    if (cookieAfter) return cookieAfter;
    if (res.ok) {
      try {
        const body = (await res.json()) as Record<string, unknown> | null;
        if (body && typeof body === 'object') {
          const fromBody = body.csrfToken ?? body.csrf_token ?? body.token;
          if (typeof fromBody === 'string' && fromBody.trim()) {
            return fromBody.trim();
          }
        }
      } catch {
        // Ignore non-JSON csrf response
      }
    }
  } catch {
    return null;
  }
  return readCsrfCookie();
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
    if (token) headers[CSRF_HEADER] = token;
  }
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  const response = await fetch(`${BASE_URL}${path}`, {
    method,
    headers,
    credentials: 'include',
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });

  if (response.status === 204) {
    return undefined as T;
  }

  const rawText = await response.text();
  let parsed: unknown = null;
  try {
    parsed = rawText ? JSON.parse(rawText) : null;
  } catch {
    parsed = null;
  }

  if (!response.ok) {
    const envelope = parsed as { error?: { message?: string }; detail?: string } | null;
    const message =
      envelope?.error?.message ??
      envelope?.detail ??
      (rawText || response.statusText || `请求失败（${response.status}）`);
    throw new FocusStationHttpError(response.status, message);
  }

  return parsed as T;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function pickString(
  obj: Record<string, unknown>,
  keys: string[],
  fallback = '',
): string {
  for (const key of keys) {
    const val = obj[key];
    if (typeof val === 'string' && val.trim().length > 0) {
      return val.trim();
    }
  }
  return fallback;
}

function pickNumber(
  obj: Record<string, unknown>,
  keys: string[],
  fallback: number,
): number {
  for (const key of keys) {
    const val = obj[key];
    if (typeof val === 'number' && Number.isFinite(val)) {
      return val;
    }
    if (typeof val === 'string' && val.trim().length > 0) {
      const parsed = Number(val);
      if (Number.isFinite(parsed)) return parsed;
    }
  }
  return fallback;
}

function pickStringList(
  obj: Record<string, unknown>,
  keys: string[],
): string[] {
  for (const key of keys) {
    const val = obj[key];
    if (Array.isArray(val)) {
      return val
        .map((item) => {
          if (typeof item === 'string') return item.trim();
          if (isRecord(item)) {
            return pickString(item, ['title', 'text', 'summary', 'content']);
          }
          return '';
        })
        .filter((item) => item.length > 0);
    }
  }
  return [];
}

/**
 * 安全的剪贴板复制：仅调用 navigator.clipboard.writeText + 隐藏 textarea execCommand 降级，
 * 绝不触发 clipboard-read 权限弹窗。
 */
export async function copyTextSafely(text: string): Promise<boolean> {
  if (
    typeof navigator !== 'undefined' &&
    navigator.clipboard &&
    typeof navigator.clipboard.writeText === 'function'
  ) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fallback to hidden textarea copy
    }
  }

  if (typeof document === 'undefined') return false;
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.top = '-9999px';
    textarea.style.left = '-9999px';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.focus();
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------
// 1. 成长年鉴与周报：GET /api/v1/export/weekly-brief（0 伪造假数据）
// ---------------------------------------------------------------------------

function formatDurationZh(totalMinutes: number): string {
  const safe = Math.max(0, Math.round(totalMinutes));
  const hours = Math.floor(safe / 60);
  const mins = safe % 60;
  if (hours === 0) return `${mins} 分钟`;
  if (mins === 0) return `${hours} 小时`;
  return `${hours} 小时 ${mins} 分钟`;
}

function buildHonestWeeklyMarkdown(data: Omit<WeeklyBriefData, 'markdown'>): string {
  const lines: string[] = [
    `# 个人执行周报（${data.weekLabel}）`,
    '',
    '## 本周投入概览',
    `- 累计专注：${formatDurationZh(data.totalFocusMinutes)}（共 ${data.completedSessions} 次记录）`,
    `- 计划总时长：${formatDurationZh(data.totalPlannedMinutes)}`,
    `- 完成任务：${data.completedTasks} 项`,
    `- 连续专注：${data.streakDays} 天`,
    `- 乐观纠偏系数：${data.optimismRatio.toFixed(2)}×`,
    `- 精力黄金窗口：${data.topFocusWindow}`,
  ];

  if (data.highlights.length > 0) {
    lines.push('', '## 本周完成亮点', ...data.highlights.map((item) => `- ${item}`));
  }
  if (data.risks.length > 0) {
    lines.push('', '## 节奏提醒', ...data.risks.map((item) => `- ${item}`));
  }
  if (data.nextWeekFocus.length > 0) {
    lines.push('', '## 下周推进重点', ...data.nextWeekFocus.map((item) => `- ${item}`));
  }

  lines.push('', `> 生成时间：${dayjs(data.generatedAt).format('YYYY-MM-DD HH:mm')}`);
  return lines.join('\n');
}

export function createEmptyWeeklyBrief(): WeeklyBriefData {
  const now = dayjs();
  const periodStart = now.subtract(6, 'day');
  const periodLabel = `${periodStart.format('YYYY-MM-DD')} ~ ${now.format('YYYY-MM-DD')}`;
  const weekLabel = `${periodStart.format('MM 月 DD 日')} — ${now.format('MM 月 DD 日')}`;

  const base: Omit<WeeklyBriefData, 'markdown'> = {
    weekLabel,
    periodLabel,
    generatedAt: now.toISOString(),
    totalFocusMinutes: 0,
    totalPlannedMinutes: 0,
    completedSessions: 0,
    completedTasks: 0,
    blockedTasks: 0,
    optimismRatio: 1.0,
    streakDays: 0,
    topFocusWindow: '待积累',
    highlights: [],
    risks: [],
    nextWeekFocus: [],
    sankey: { nodes: [], links: [] },
    heatmap: [],
  };

  return {
    ...base,
    markdown: buildHonestWeeklyMarkdown(base),
  };
}

/**
 * 兼容旧导出名：返回诚实空态基线（不再伪造 520 分钟 / 14 次 / 连续 9 天假数据）。
 */
export function buildFallbackWeeklyBrief(_goalId?: string): WeeklyBriefData {
  return createEmptyWeeklyBrief();
}

function normalizeSankey(raw: unknown): { nodes: SankeyNodeItem[]; links: SankeyLinkItem[] } {
  if (!isRecord(raw)) return { nodes: [], links: [] };
  const rawNodes = Array.isArray(raw.nodes) ? raw.nodes : [];
  const rawLinks = Array.isArray(raw.links) ? raw.links : [];
  if (rawNodes.length === 0 || rawLinks.length === 0) {
    return { nodes: [], links: [] };
  }

  const nodes: SankeyNodeItem[] = rawNodes
    .map((item): SankeyNodeItem | null => {
      if (!isRecord(item)) return null;
      const name = pickString(item, ['name', 'label', 'title']);
      if (!name) return null;
      const rawCat = pickString(item, ['category', 'type', 'kind']);
      const category =
        rawCat === 'goal' || rawCat === 'stage' || rawCat === 'outcome'
          ? rawCat
          : undefined;
      const depthRaw = item.depth;
      const depth =
        typeof depthRaw === 'number' && Number.isFinite(depthRaw)
          ? depthRaw
          : category === 'goal'
            ? 0
            : category === 'stage'
              ? 1
              : category === 'outcome'
                ? 2
                : undefined;
      return { name, depth, category };
    })
    .filter((item): item is SankeyNodeItem => item !== null);

  const links: SankeyLinkItem[] = rawLinks
    .map((item): SankeyLinkItem | null => {
      if (!isRecord(item)) return null;
      const source = pickString(item, ['source', 'from']);
      const target = pickString(item, ['target', 'to']);
      const value = pickNumber(item, ['value', 'minutes', 'weight'], 0);
      if (!source || !target || value <= 0) return null;
      return { source, target, value: Math.round(value) };
    })
    .filter((item): item is SankeyLinkItem => item !== null);

  return { nodes, links };
}

function normalizeHeatmap(raw: unknown): FocusHeatmapDay[] {
  if (!Array.isArray(raw) || raw.length === 0) return [];
  return raw
    .map((item): FocusHeatmapDay | null => {
      if (!isRecord(item)) return null;
      const date = pickString(item, ['date', 'day', 'recorded_date', 'recordedDate']);
      if (!date) return null;
      const minutes = Math.max(
        0,
        Math.round(pickNumber(item, ['minutes', 'focusMinutes', 'focus_minutes', 'value'], 0)),
      );
      const sessions = Math.max(
        0,
        Math.round(
          pickNumber(
            item,
            ['count', 'sessions', 'sessionCount', 'session_count'],
            minutes > 0 ? 1 : 0,
          ),
        ),
      );
      return { date, minutes, sessions };
    })
    .filter((item): item is FocusHeatmapDay => item !== null);
}

function extractGoldenWindowFromTexts(texts: string[]): string | null {
  for (const text of texts) {
    const match = text.match(/黄金(?:专注)?时段[：:]\s*([^\n。；;]+)/u);
    if (match && match[1]) {
      const cleaned = match[1].trim();
      if (cleaned && !cleaned.includes('暂无足够样本')) {
        return cleaned.split(/[、,，]/u)[0]?.trim() || cleaned;
      }
    }
  }
  return null;
}

function formatReadablePeriodLabel(rawPeriod: string): string {
  const isoRange = rawPeriod.match(/^(\d{4}-\d{2}-\d{2})\s*[~—-]\s*(\d{4}-\d{2}-\d{2})$/);
  if (isoRange) {
    const start = dayjs(isoRange[1]);
    const end = dayjs(isoRange[2]);
    if (start.isValid() && end.isValid()) {
      return `${start.format('MM 月 DD 日')} — ${end.format('MM 月 DD 日')}`;
    }
  }
  return rawPeriod;
}

function normalizeWeeklyBriefResponse(raw: unknown): WeeklyBriefData {
  const empty = createEmptyWeeklyBrief();
  if (!isRecord(raw)) return empty;

  const root = isRecord(raw.data)
    ? raw.data
    : isRecord(raw.brief)
      ? raw.brief
      : raw;

  const metricsObj = isRecord(root.metrics)
    ? root.metrics
    : isRecord(root.summary)
      ? root.summary
      : root;

  const sankeySource = isRecord(root.sankey)
    ? root.sankey
    : {
        nodes: root.sankeyNodes ?? root.sankey_nodes,
        links: root.sankeyLinks ?? root.sankey_links,
      };

  const heatmap = normalizeHeatmap(
    root.heatmap ?? root.focusHeatmap ?? root.focus_heatmap ?? root.dailyActivity,
  );
  const heatmapSessions = heatmap.reduce((sum, item) => sum + item.sessions, 0);

  const rawPeriodLabel = pickString(
    root,
    ['periodLabel', 'period_label', 'weekLabel', 'week_label', 'period', 'range'],
    empty.periodLabel,
  );
  const weekLabel = formatReadablePeriodLabel(rawPeriodLabel);

  const totalFocusMinutes = Math.max(
    0,
    Math.round(
      pickNumber(
        metricsObj,
        [
          'totalActualMinutes',
          'total_actual_minutes',
          'totalFocusMinutes',
          'total_focus_minutes',
          'totalMinutes',
          'total_minutes',
        ],
        0,
      ),
    ),
  );

  const totalPlannedMinutes = Math.max(
    0,
    Math.round(
      pickNumber(
        metricsObj,
        ['totalPlannedMinutes', 'total_planned_minutes', 'plannedMinutes', 'planned_minutes'],
        0,
      ),
    ),
  );

  const explicitSessions = pickNumber(
    metricsObj,
    ['completedSessions', 'completed_sessions', 'sessionCount', 'session_count', 'logCount'],
    -1,
  );
  const completedSessions = Math.max(
    0,
    Math.round(explicitSessions >= 0 ? explicitSessions : heatmapSessions),
  );

  const completedTasks = Math.max(
    0,
    Math.round(
      pickNumber(
        metricsObj,
        ['completedTasks', 'completed_tasks', 'taskCount', 'task_count'],
        0,
      ),
    ),
  );

  const blockedTasks = Math.max(
    0,
    Math.round(pickNumber(metricsObj, ['blockedTasks', 'blocked_tasks'], 0)),
  );

  const rawOptimism = pickNumber(
    metricsObj,
    ['optimismRatio', 'optimism_ratio'],
    1.0,
  );
  const optimismRatio = Number.isFinite(rawOptimism) && rawOptimism > 0 ? rawOptimism : 1.0;

  const streakDays = Math.max(
    0,
    Math.round(pickNumber(metricsObj, ['streakDays', 'streak_days', 'streak'], 0)),
  );

  const highlights = pickStringList(root, [
    'highlights',
    'completedHighlights',
    'completed_highlights',
    'wins',
  ]);
  const risks = pickStringList(root, ['risks', 'warnings', 'riskAlerts', 'risk_alerts']);
  const nextWeekFocus = pickStringList(root, [
    'nextWeekFocus',
    'next_week_focus',
    'upcomingFocus',
    'upcoming_focus',
    'nextSteps',
  ]);

  const rawMarkdown = pickString(root, [
    'markdown',
    'markdownReport',
    'markdown_report',
    'content',
  ]);

  const explicitWindow = pickString(metricsObj, [
    'topFocusWindow',
    'top_focus_window',
    'goldenWindow',
    'golden_window',
  ]) || pickString(root, ['topFocusWindow', 'top_focus_window', 'goldenWindow', 'golden_window']);

  const topFocusWindow =
    explicitWindow ||
    extractGoldenWindowFromTexts([...highlights, rawMarkdown]) ||
    '待积累';

  const base: Omit<WeeklyBriefData, 'markdown'> = {
    weekLabel,
    periodLabel: rawPeriodLabel,
    generatedAt: pickString(
      root,
      ['generatedAt', 'generated_at', 'updatedAt', 'updated_at'],
      empty.generatedAt,
    ),
    totalFocusMinutes,
    totalPlannedMinutes,
    completedSessions,
    completedTasks,
    blockedTasks,
    optimismRatio,
    streakDays,
    topFocusWindow,
    highlights,
    risks,
    nextWeekFocus,
    sankey: normalizeSankey(sankeySource),
    heatmap,
  };

  return {
    ...base,
    markdown: rawMarkdown || buildHonestWeeklyMarkdown(base),
  };
}

export async function fetchWeeklyBrief(goalId?: string, days = 7): Promise<WeeklyBriefResult> {
  const params = new URLSearchParams();
  if (days && days !== 7) params.set('days', String(days));
  if (goalId) params.set('goalId', goalId);
  const query = params.toString() ? `?${params.toString()}` : '';

  try {
    const raw = await requestJson<unknown>(`/export/weekly-brief${query}`);
    const data = normalizeWeeklyBriefResponse(raw);
    return {
      data,
      source: 'api',
    };
  } catch (error) {
    if (error instanceof FocusStationHttpError && !SOFT_EMPTY_STATUSES.has(error.status)) {
      throw error;
    }
    const notice =
      error instanceof FocusStationHttpError && error.status === 401
        ? '登录后即可自动同步你的个人成长年鉴与专注周报'
        : '暂未获取到历史专注记录，开启第一轮专注后会在这里实时记录';
    return {
      data: createEmptyWeeklyBrief(),
      source: 'empty',
      notice,
    };
  }
}

// ---------------------------------------------------------------------------
// 2. 近期排期与活跃目标：GET /api/v1/export/upcoming-schedule（0 写死假日程）
// ---------------------------------------------------------------------------

function formatDayLabel(dueDate?: string | null): string {
  if (!dueDate) return '近期安排';
  const target = dayjs(dueDate);
  if (!target.isValid()) return dueDate;
  const diff = target.startOf('day').diff(dayjs().startOf('day'), 'day');
  if (diff < 0) return `已逾期 ${Math.abs(diff)} 天`;
  if (diff === 0) return '今天';
  if (diff === 1) return '明天';
  if (diff === 2) return '后天';
  return target.format('MM 月 DD 日');
}

function normalizeUpcomingSchedule(raw: unknown): {
  goals: UpcomingGoalOption[];
  items: UpcomingScheduleItem[];
} {
  if (!isRecord(raw)) return { goals: [], items: [] };
  const root = isRecord(raw.data) ? raw.data : raw;

  const rawItems = Array.isArray(root.items)
    ? root.items
    : Array.isArray(root.tasks)
      ? root.tasks
      : [];

  const rawGoals = Array.isArray(root.goals) ? root.goals : [];

  const goalTitleLookup = new Map<string, string>();
  const goals: UpcomingGoalOption[] = [];

  for (const rawGoal of rawGoals) {
    if (!isRecord(rawGoal)) continue;
    const id = pickString(rawGoal, ['goalId', 'goal_id', 'id', 'publicId', 'public_id']);
    const title = pickString(rawGoal, ['title', 'goalTitle', 'goal_title', 'name']);
    if (!id || !title) continue;
    goalTitleLookup.set(id, title);
    const taskCount = Math.max(
      0,
      Math.round(pickNumber(rawGoal, ['taskCount', 'task_count', 'totalTasks', 'total_tasks'], 0)),
    );
    const completedTaskCount = Math.max(
      0,
      Math.round(
        pickNumber(
          rawGoal,
          ['completedTaskCount', 'completed_task_count', 'completedTasks', 'completed_tasks'],
          0,
        ),
      ),
    );
    const rawPct = pickNumber(
      rawGoal,
      ['progressPercent', 'progress_percent', 'completionPercent'],
      taskCount > 0 ? Math.round((completedTaskCount / taskCount) * 100) : 0,
    );
    goals.push({
      id,
      title,
      category: pickString(rawGoal, ['category', 'domain']) || undefined,
      taskCount,
      completedTaskCount,
      progressPercent: Math.min(100, Math.max(0, Math.round(rawPct))),
    });
  }

  const items: UpcomingScheduleItem[] = [];
  for (let idx = 0; idx < rawItems.length; idx += 1) {
    const rawItem = rawItems[idx];
    if (!isRecord(rawItem)) continue;
    const taskId = pickString(
      rawItem,
      ['taskId', 'task_id', 'id', 'publicId', 'public_id'],
      `upcoming-${idx + 1}`,
    );
    const title = pickString(rawItem, ['title', 'taskTitle', 'task_title', 'name']);
    if (!title) continue;

    const goalId = pickString(rawItem, ['goalId', 'goal_id'], 'goal-default');
    const goalTitle =
      pickString(rawItem, ['goalTitle', 'goal_title']) ||
      goalTitleLookup.get(goalId) ||
      '进行中的目标';
    const stageTitle = pickString(rawItem, ['stageTitle', 'stage_title']) || undefined;
    const status = pickString(rawItem, ['status'], 'TODO').toUpperCase();
    const dueDate = pickString(rawItem, ['dueDate', 'due_date', 'scheduledDate', 'date']) || null;
    const durationMinutes = Math.max(
      5,
      Math.round(
        pickNumber(
          rawItem,
          ['plannedMinutes', 'planned_minutes', 'durationMinutes', 'duration_minutes', 'minutes'],
          25,
        ),
      ),
    );
    const dayLabel =
      pickString(rawItem, ['dayLabel', 'day_label']) || formatDayLabel(dueDate);
    const timeRange =
      pickString(rawItem, ['timeRange', 'time_range']) ||
      (dueDate ? `截止 ${dayjs(dueDate).isValid() ? dayjs(dueDate).format('MM/DD') : dueDate}` : '灵活安排');
    const priority = pickString(rawItem, ['priority']) || undefined;

    items.push({
      id: taskId,
      taskId,
      goalId,
      goalTitle,
      stageTitle,
      title,
      status,
      dueDate,
      dayLabel,
      timeRange,
      durationMinutes,
      priority,
    });
  }

  // If backend returned items without explicit goals array, synthesize active goal filters from items.
  if (goals.length === 0 && items.length > 0) {
    const grouped = new Map<string, { title: string; total: number; done: number }>();
    for (const item of items) {
      const current = grouped.get(item.goalId) ?? {
        title: item.goalTitle,
        total: 0,
        done: 0,
      };
      current.total += 1;
      if (item.status === 'COMPLETED') current.done += 1;
      grouped.set(item.goalId, current);
    }
    for (const [id, info] of grouped.entries()) {
      goals.push({
        id,
        title: info.title,
        taskCount: info.total,
        completedTaskCount: info.done,
        progressPercent: info.total > 0 ? Math.round((info.done / info.total) * 100) : 0,
      });
    }
  }

  return { goals, items };
}

export async function fetchUpcomingSchedule(goalId?: string): Promise<UpcomingScheduleResult> {
  const query = goalId ? `?goalId=${encodeURIComponent(goalId)}` : '';
  try {
    const raw = await requestJson<unknown>(`/export/upcoming-schedule${query}`);
    const parsed = normalizeUpcomingSchedule(raw);
    return {
      ...parsed,
      source: 'api',
    };
  } catch (error) {
    if (error instanceof FocusStationHttpError && !SOFT_EMPTY_STATUSES.has(error.status)) {
      throw error;
    }
    return {
      goals: [],
      items: [],
      source: 'empty',
      notice: '暂未获取到待办排期，创建目标任务后会在这里自动同步',
    };
  }
}

/**
 * 兼容旧导出名：返回空数组，绝不伪造写死假日程。
 */
export function getUpcomingScheduleItems(): UpcomingScheduleItem[] {
  return [];
}

// ---------------------------------------------------------------------------
// 3. 日历订阅令牌与 .ics 导出：POST /api/v1/integrations/tokens & GET /api/v1/export/calendar.ics
// ---------------------------------------------------------------------------

export async function createCalendarSubscriptionToken(
  name = '日历永久订阅令牌',
): Promise<CalendarTokenResult> {
  const raw = await requestJson<unknown>('/integrations/tokens', {
    method: 'POST',
    body: {
      name: name.trim() || '日历永久订阅令牌',
      scope: 'calendar_ics',
    },
  });

  const obj = isRecord(raw) && isRecord(raw.data) ? raw.data : isRecord(raw) ? raw : {};
  const plainToken = pickString(obj, ['plainToken', 'plain_token', 'token']);
  if (!plainToken) {
    throw new Error('未能获取专属日历订阅令牌，请稍后重试');
  }

  dispatchDataMutated({ source: 'focus-station', entity: 'calendar_token' });

  return {
    tokenId: pickString(obj, ['tokenId', 'token_id', 'id'], `pat_${Date.now().toString(36)}`),
    name: pickString(obj, ['name'], name),
    scope: pickString(obj, ['scope'], 'calendar_ics'),
    tokenPrefix: pickString(obj, ['tokenPrefix', 'token_prefix'], plainToken.slice(0, 12)),
    plainToken,
    createdAt: pickString(obj, ['createdAt', 'created_at']) || undefined,
  };
}

export function buildWebcalSubscribeUrl(options: {
  token?: string;
  goalIds?: string[];
  host?: string;
}): string {
  const resolvedHost =
    options.host?.trim() ||
    (typeof window !== 'undefined' && window.location.host
      ? window.location.host
      : 'goalroute.local');
  const params = new URLSearchParams();
  if (options.token?.trim()) {
    params.set('token', options.token.trim());
  }
  const cleanGoalIds = (options.goalIds ?? []).map((id) => id.trim()).filter(Boolean);
  if (cleanGoalIds.length > 0) {
    params.set('goalIds', cleanGoalIds.join(','));
  }
  const qs = params.toString();
  const basePath = BASE_URL.startsWith('http')
    ? BASE_URL.replace(/^https?:\/\//i, 'webcal://')
    : `webcal://${resolvedHost}${BASE_URL.startsWith('/') ? BASE_URL : `/${BASE_URL}`}`;
  return `${basePath}/export/calendar.ics${qs ? `?${qs}` : ''}`;
}

function escapeIcsText(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/\n/g, '\\n')
    .replace(/,/g, '\\,')
    .replace(/;/g, '\\;');
}

export function buildFallbackIcsContent(items: UpcomingScheduleItem[] = []): string {
  const baseDate = dayjs();
  const dtStamp = baseDate.format('YYYYMMDDTHHmmss');

  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//GoalRoute//Focus Station//CN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'X-WR-CALNAME:GoalRoute 个人目标日程',
    'X-WR-TIMEZONE:Asia/Shanghai',
  ];

  for (const item of items) {
    const targetDay = item.dueDate && dayjs(item.dueDate).isValid()
      ? dayjs(item.dueDate)
      : baseDate;
    const startDate = targetDay.format('YYYYMMDD');
    const endDate = targetDay.add(1, 'day').format('YYYYMMDD');
    lines.push(
      'BEGIN:VEVENT',
      `UID:task-${item.taskId}@goalroute.local`,
      `DTSTAMP:${dtStamp}`,
      `DTSTART;VALUE=DATE:${startDate}`,
      `DTEND;VALUE=DATE:${endDate}`,
      `SUMMARY:${escapeIcsText(item.title)}`,
      `DESCRIPTION:${escapeIcsText(`所属目标：${item.goalTitle}（计划 ${item.durationMinutes} 分钟）`)}`,
      'STATUS:CONFIRMED',
      'END:VEVENT',
    );
  }

  lines.push('END:VCALENDAR', '');
  return lines.join('\r\n');
}

function countIcsEvents(icsContent: string): number {
  const matches = icsContent.match(/BEGIN:VEVENT/g);
  return matches ? matches.length : 0;
}

function parseFilenameFromHeader(header: string | null): string {
  if (!header) return 'goalroute-calendar.ics';
  const match = header.match(/filename\*?=(?:UTF-8''|")?([^";\n]+)/i);
  if (match && match[1]) {
    const cleaned = decodeURIComponent(match[1].replace(/"/g, '').trim());
    if (cleaned.length > 0) return cleaned;
  }
  return 'goalroute-calendar.ics';
}

function triggerIcsDownload(filename: string, icsContent: string): void {
  if (
    typeof window === 'undefined' ||
    typeof document === 'undefined' ||
    typeof URL === 'undefined' ||
    typeof URL.createObjectURL !== 'function' ||
    (typeof navigator !== 'undefined' && navigator.userAgent.includes('jsdom'))
  ) {
    return;
  }

  try {
    const blob = new Blob([icsContent], { type: 'text/calendar;charset=utf-8' });
    const objectUrl = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = objectUrl;
    link.download = filename;
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    if (typeof URL.revokeObjectURL === 'function') {
      window.setTimeout(() => {
        URL.revokeObjectURL(objectUrl);
      }, 1000);
    }
  } catch {
    // 测试或受限浏览器环境下静默降级
  }
}

export async function exportCalendarIcs(
  options?: string | { goalId?: string; goalIds?: string[]; token?: string },
): Promise<CalendarExportResult> {
  const params = new URLSearchParams();
  let selectedGoalIds: string[] | undefined;

  if (typeof options === 'string' && options.trim()) {
    params.set('goalId', options.trim());
    selectedGoalIds = [options.trim()];
  } else if (options && typeof options === 'object') {
    const cleanIds = (options.goalIds ?? []).map((id) => id.trim()).filter(Boolean);
    if (cleanIds.length > 0) {
      params.set('goalIds', cleanIds.join(','));
      selectedGoalIds = cleanIds;
    } else if (options.goalId?.trim()) {
      params.set('goalId', options.goalId.trim());
      selectedGoalIds = [options.goalId.trim()];
    }
    if (options.token?.trim()) {
      params.set('token', options.token.trim());
    }
  }

  const query = params.toString() ? `?${params.toString()}` : '';
  const response = await fetch(`${BASE_URL}/export/calendar.ics${query}`, {
    method: 'GET',
    credentials: 'include',
    headers: {
      Accept: 'text/calendar, text/plain;q=0.9, */*;q=0.8',
    },
  });

  if (!response.ok) {
    throw new FocusStationHttpError(
      response.status,
      response.status === 401
        ? '请先登录后再导出个人日历文件'
        : `日历文件导出失败（${response.status}）`,
    );
  }

  const icsText = await response.text();
  if (!icsText.includes('BEGIN:VCALENDAR')) {
    throw new FocusStationHttpError(502, '服务端返回的日历内容格式不正确');
  }

  const filename = parseFilenameFromHeader(response.headers.get('Content-Disposition'));
  triggerIcsDownload(filename, icsText);

  return {
    filename,
    eventCount: countIcsEvents(icsText),
    source: 'api',
    icsContent: icsText,
    goalIds: selectedGoalIds,
  };
}

// ---------------------------------------------------------------------------
// 4. GitHub 公开提交同步：POST /api/v1/connectors/github/pull
// ---------------------------------------------------------------------------

function hashString(input: string): number {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function makeShortSha(seed: string): string {
  return hashString(seed).toString(16).padStart(8, '0').slice(0, 7);
}

function normalizeGitHubCommit(
  raw: unknown,
  username: string,
  index: number,
): GitHubPulledCommit | null {
  if (!isRecord(raw)) return null;
  const payload = isRecord(raw.payload) ? raw.payload : {};

  const rawSha =
    pickString(raw, ['sha', 'commitSha', 'commit_sha', 'hash']) ||
    pickString(payload, ['headSha', 'head_sha', 'sha']) ||
    makeShortSha(`${username}:${index}`);
  const sha = rawSha.slice(0, 7);

  const repo =
    pickString(raw, ['repo', 'repository', 'repoName', 'repo_name', 'fullName', 'full_name']) ||
    pickString(payload, ['repository', 'repo']) ||
    `${username}/public-repo`;

  const message =
    pickString(payload, ['firstCommitMessage', 'pullRequestTitle']) ||
    pickString(raw, ['message', 'commitMessage', 'commit_message', 'summary', 'title']) ||
    '公开代码提交记录';

  const committedAt =
    pickString(payload, ['eventCreatedAt', 'event_created_at']) ||
    pickString(raw, ['committedAt', 'committed_at', 'timestamp', 'createdAt', 'created_at', 'date']) ||
    new Date().toISOString();

  const estimatedMinutes = Math.max(
    5,
    Math.round(
      pickNumber(
        raw,
        ['observedMinutes', 'observed_minutes', 'estimatedMinutes', 'estimated_minutes', 'minutes'],
        25,
      ),
    ),
  );

  const rawStatus = pickString(raw, ['inboxStatus', 'inbox_status', 'status'], 'pending').toLowerCase();
  const inboxStatus: 'pending' | 'confirmed' =
    rawStatus === 'confirmed' || rawStatus === 'accepted' ? 'confirmed' : 'pending';

  const url =
    pickString(raw, ['url', 'htmlUrl', 'html_url', 'commitUrl', 'commit_url']) ||
    pickString(payload, ['url', 'htmlUrl']);

  const id = pickString(
    raw,
    ['recordId', 'record_id', 'id', 'commitId', 'commit_id'],
    `gh_${sha}_${index}`,
  );

  return {
    id,
    repo,
    sha,
    message,
    committedAt,
    estimatedMinutes,
    url: url || undefined,
    inboxStatus,
  };
}

function extractCommitArray(raw: unknown): unknown[] {
  if (Array.isArray(raw)) return raw;
  if (!isRecord(raw)) return [];
  const candidates = [
    raw.items,
    raw.commits,
    raw.records,
    raw.events,
    isRecord(raw.data) ? raw.data.items : undefined,
    isRecord(raw.data) ? raw.data.commits : undefined,
    isRecord(raw.data) ? raw.data.records : undefined,
  ];
  for (const candidate of candidates) {
    if (Array.isArray(candidate)) return candidate;
  }
  return [];
}

export async function pullGitHubCommits(
  username: string,
  goalId?: string,
): Promise<GitHubPullResult> {
  const normalizedUsername = username.trim();
  if (!normalizedUsername) {
    throw new Error('请输入有效的 GitHub 用户名');
  }
  const nowIso = new Date().toISOString();

  const raw = await requestJson<unknown>('/connectors/github/pull', {
    method: 'POST',
    body: {
      username: normalizedUsername,
      ...(goalId ? { goalId } : {}),
    },
  });

  const commitItems = extractCommitArray(raw)
    .map((item, idx) => normalizeGitHubCommit(item, normalizedUsername, idx))
    .filter((item): item is GitHubPulledCommit => item !== null);

  const rawSource = isRecord(raw) ? pickString(raw, ['source'], 'api') : 'api';
  const source: GitHubPullResult['source'] =
    rawSource === 'github_live' || rawSource === 'fallback' ? rawSource : 'api';

  dispatchDataMutated({ source: 'focus-station', entity: 'github_pull' });

  return {
    username: normalizedUsername,
    pulledAt: isRecord(raw)
      ? pickString(raw, ['pulledAt', 'pulled_at', 'syncedAt', 'synced_at'], nowIso)
      : nowIso,
    commits: commitItems,
    source,
    fetched: isRecord(raw) ? pickNumber(raw, ['fetched'], commitItems.length) : commitItems.length,
    stagedNew: isRecord(raw) ? pickNumber(raw, ['stagedNew', 'staged_new'], commitItems.length) : commitItems.length,
    duplicates: isRecord(raw) ? pickNumber(raw, ['duplicates'], 0) : 0,
  };
}

// ---------------------------------------------------------------------------
// 5. 专注入账：POST /api/v1/tasks/${taskId}/execution-logs
// ---------------------------------------------------------------------------

function createIdempotencyKey(taskId: string): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  return `focus-${taskId}-${rand}`;
}

function buildLocalSessionRecord(payload: FocusExecutionLogPayload): FocusSessionRecord {
  return {
    ...payload,
    id: `focus_local_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
    recordedAt: new Date().toISOString(),
    persistedVia: 'local',
  };
}

export async function recordFocusExecutionLog(
  payload: FocusExecutionLogPayload,
): Promise<FocusSessionRecord> {
  const safeActualMinutes = Math.max(1, Math.round(payload.actualMinutes));
  const normalizedPayload: FocusExecutionLogPayload = {
    ...payload,
    actualMinutes: safeActualMinutes,
  };

  const noteSegment = normalizedPayload.note?.trim()
    ? `；复盘：${normalizedPayload.note.trim()}`
    : '';
  const content = `心流专注 ${safeActualMinutes} 分钟 · ${normalizedPayload.taskTitle}（完成微步 ${normalizedPayload.completedStepCount}/${normalizedPayload.totalStepCount}，状态：${normalizedPayload.moodTag}）${noteSegment}`;
  const blockedReason =
    normalizedPayload.frictionTag && normalizedPayload.frictionTag !== '几乎无阻力'
      ? normalizedPayload.frictionTag
      : null;

  try {
    const raw = await requestJson<unknown>(
      `/tasks/${encodeURIComponent(normalizedPayload.taskId)}/execution-logs`,
      {
        method: 'POST',
        headers: {
          'Idempotency-Key': createIdempotencyKey(normalizedPayload.taskId),
        },
        body: {
          actualMinutes: safeActualMinutes,
          content,
          blockedReason,
        },
      },
    );

    const logObj =
      isRecord(raw) && isRecord(raw.log)
        ? raw.log
        : isRecord(raw)
          ? raw
          : {};

    const id = pickString(
      logObj,
      ['logId', 'log_id', 'id'],
      `focus_api_${Date.now().toString(36)}`,
    );
    const recordedAt = pickString(
      logObj,
      ['recordedAt', 'recorded_at', 'createdAt', 'created_at'],
      new Date().toISOString(),
    );

    dispatchDataMutated({ source: 'focus-station', entity: 'execution_log' });

    return {
      ...normalizedPayload,
      id,
      recordedAt,
      persistedVia: 'api',
    };
  } catch (error) {
    if (error instanceof FocusStationHttpError && !SOFT_EMPTY_STATUSES.has(error.status)) {
      throw error;
    }
    const localRecord = buildLocalSessionRecord(normalizedPayload);
    dispatchDataMutated({ source: 'focus-station', entity: 'execution_log' });
    return localRecord;
  }
}
