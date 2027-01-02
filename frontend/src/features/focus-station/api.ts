import dayjs from 'dayjs';
import type {
  CalendarExportResult,
  FocusExecutionLogPayload,
  FocusHeatmapDay,
  FocusSessionRecord,
  GitHubPullResult,
  GitHubPulledCommit,
  SankeyLinkItem,
  SankeyNodeItem,
  WeeklyBriefData,
  WeeklyBriefResult,
} from './types';

const BASE_URL = ((import.meta.env.VITE_API_BASE_URL as string | undefined) ?? '/api/v1').replace(
  /\/$/,
  '',
);
const CSRF_COOKIE = 'XSRF-TOKEN';
const CSRF_HEADER = 'X-XSRF-TOKEN';
const FALLBACK_HTTP_STATUSES = new Set([401, 404, 501, 503]);

class FocusStationHttpError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'FocusStationHttpError';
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
  for (const part of document.cookie.split('; ')) {
    if (part.startsWith(prefix)) {
      return decodeURIComponent(part.slice(prefix.length));
    }
  }
  return null;
}

async function ensureCsrfToken(): Promise<string | null> {
  const existing = readCookie(CSRF_COOKIE);
  if (existing) return existing;
  try {
    await fetch(`${BASE_URL}/auth/csrf`, {
      credentials: 'include',
      headers: { Accept: 'application/json' },
    });
  } catch {
    return null;
  }
  return readCookie(CSRF_COOKIE);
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
      (rawText || response.statusText || `HTTP ${response.status}`);
    throw new FocusStationHttpError(response.status, message);
  }

  return parsed as T;
}

function shouldFallback(error: unknown): boolean {
  if (error instanceof FocusStationHttpError) {
    return FALLBACK_HTTP_STATUSES.has(error.status);
  }
  return true;
}

function buildFallbackNotice(error: unknown): string {
  if (error instanceof FocusStationHttpError) {
    if (error.status === 401) {
      return '当前未登录，已展示本地示例数据';
    }
    return '离线示例数据 · 连接后端后自动同步真实记录';
  }
  return '离线示例数据 · 连接后端后自动同步真实记录';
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
  fallback: string[],
): string[] {
  for (const key of keys) {
    const val = obj[key];
    if (Array.isArray(val)) {
      const list = val
        .map((item) => {
          if (typeof item === 'string') return item.trim();
          if (isRecord(item)) {
            return pickString(item, ['title', 'text', 'summary', 'content']);
          }
          return '';
        })
        .filter((item) => item.length > 0);
      if (list.length > 0) return list;
    }
  }
  return fallback;
}

// ---------------------------------------------------------------------------
// 1. 成长年鉴与周报：GET /api/v1/export/weekly-brief
// ---------------------------------------------------------------------------

function buildFallbackHeatmap84Days(reference = dayjs()): FocusHeatmapDay[] {
  const days: FocusHeatmapDay[] = [];
  // 84 天（12 周）真实感专注节律，末尾保持连续专注记录
  for (let offset = 83; offset >= 0; offset -= 1) {
    const date = reference.subtract(offset, 'day');
    const dow = date.day(); // 0=周日 .. 6=周六
    const weekIndex = Math.floor((83 - offset) / 7);
    const wave = (offset * 7 + weekIndex * 5 + dow * 11) % 13;

    let minutes = 0;
    if (offset <= 8) {
      // 近 9 天连续专注
      const recentCurve = [50, 75, 45, 95, 65, 110, 40, 85, 60];
      minutes = recentCurve[8 - offset] ?? 50;
    } else if (dow === 0) {
      // 周日以休整和轻度复盘为主
      minutes = wave % 3 === 0 ? 25 : 0;
    } else if (dow === 6) {
      minutes = wave % 4 === 0 ? 0 : 30 + (wave % 3) * 15;
    } else {
      // 工作日
      if (wave === 0 || wave === 9) {
        minutes = 0;
      } else if (wave <= 3) {
        minutes = 25 + wave * 10;
      } else if (wave <= 8) {
        minutes = 55 + (wave - 3) * 10;
      } else {
        minutes = 95 + (wave - 8) * 15;
      }
    }

    const sessions = minutes === 0 ? 0 : Math.max(1, Math.round(minutes / 30));
    days.push({
      date: date.format('YYYY-MM-DD'),
      minutes,
      sessions,
    });
  }
  return days;
}

function buildFallbackSankey(): { nodes: SankeyNodeItem[]; links: SankeyLinkItem[] } {
  const nodes: SankeyNodeItem[] = [
    { name: 'Python 异步工程实战', depth: 0, category: 'goal' },
    { name: '毕业设计论文写作', depth: 0, category: 'goal' },
    { name: '算法与系统设计复习', depth: 0, category: 'goal' },
    { name: '核心模块开发', depth: 1, category: 'stage' },
    { name: '测试与排错验收', depth: 1, category: 'stage' },
    { name: '实验整理与写作', depth: 1, category: 'stage' },
    { name: '刷题与复盘整理', depth: 1, category: 'stage' },
    { name: '已完成交付', depth: 2, category: 'outcome' },
    { name: '待继续推进', depth: 2, category: 'outcome' },
  ];

  const links: SankeyLinkItem[] = [
    { source: 'Python 异步工程实战', target: '核心模块开发', value: 145 },
    { source: 'Python 异步工程实战', target: '测试与排错验收', value: 95 },
    { source: '毕业设计论文写作', target: '实验整理与写作', value: 135 },
    { source: '毕业设计论文写作', target: '测试与排错验收', value: 30 },
    { source: '算法与系统设计复习', target: '刷题与复盘整理', value: 115 },
    { source: '核心模块开发', target: '已完成交付', value: 115 },
    { source: '核心模块开发', target: '待继续推进', value: 30 },
    { source: '测试与排错验收', target: '已完成交付', value: 100 },
    { source: '测试与排错验收', target: '待继续推进', value: 25 },
    { source: '实验整理与写作', target: '已完成交付', value: 95 },
    { source: '实验整理与写作', target: '待继续推进', value: 40 },
    { source: '刷题与复盘整理', target: '已完成交付', value: 95 },
    { source: '刷题与复盘整理', target: '待继续推进', value: 20 },
  ];

  return { nodes, links };
}

function formatDurationZh(totalMinutes: number): string {
  const safe = Math.max(0, Math.round(totalMinutes));
  const hours = Math.floor(safe / 60);
  const mins = safe % 60;
  if (hours === 0) return `${mins} 分钟`;
  if (mins === 0) return `${hours} 小时`;
  return `${hours} 小时 ${mins} 分钟`;
}

function buildWeeklyMarkdown(data: Omit<WeeklyBriefData, 'markdown'>): string {
  const highlightLines = data.highlights.map((item) => `- ${item}`).join('\n');
  const nextLines = data.nextWeekFocus.map((item) => `- ${item}`).join('\n');
  return [
    `# 个人执行周报（${data.weekLabel}）`,
    '',
    '## 本周投入概览',
    `- 累计专注：${formatDurationZh(data.totalFocusMinutes)}（共 ${data.completedSessions} 次专注）`,
    `- 完成任务：${data.completedTasks} 项关键交付`,
    `- 连续专注：${data.streakDays} 天`,
    `- 黄金专注时段：${data.topFocusWindow}`,
    '',
    '## 本周完成亮点',
    highlightLines,
    '',
    '## 下周推进重点',
    nextLines,
    '',
    `> 生成时间：${dayjs(data.generatedAt).format('YYYY-MM-DD HH:mm')}`,
  ].join('\n');
}

export function buildFallbackWeeklyBrief(goalId?: string): WeeklyBriefData {
  const now = dayjs();
  const weekStart = now.subtract(6, 'day');
  const weekLabel = `${weekStart.format('MM 月 DD 日')} — ${now.format('MM 月 DD 日')}`;
  const heatmap = buildFallbackHeatmap84Days(now);
  const sankey = buildFallbackSankey();

  const highlights = [
    goalId
      ? `围绕目标「${goalId}」完成了核心状态流转验证，并补齐关键边界回归测试。`
      : '完成了异步任务调度器的核心状态流转与边界用例验证，主链路保持稳定通过。',
    '整理出毕业设计第 4 章对比实验数据，并沉淀为可直接引用的表格与结论段落。',
    '将 3 项容易拖延的大任务拆成 5 分钟起步微步，连续 9 天保持稳定专注节奏。',
  ];

  const nextWeekFocus = [
    '收尾「测试与排错验收」剩余 25 分钟回归核对，锁定阶段里程碑交付。',
    '利用上午 09:00–11:30 黄金窗口，优先推进第 4 章消融分析与图表定稿。',
    '每天保留一段 25 分钟轻复盘，及时消化外部提交收件箱中的实际产出。',
  ];

  const base: Omit<WeeklyBriefData, 'markdown'> = {
    weekLabel,
    generatedAt: now.toISOString(),
    totalFocusMinutes: 520,
    completedSessions: 14,
    completedTasks: 9,
    streakDays: 9,
    topFocusWindow: '09:00 – 11:30',
    highlights,
    nextWeekFocus,
    sankey,
    heatmap,
  };

  return {
    ...base,
    markdown: buildWeeklyMarkdown(base),
  };
}

function normalizeSankey(
  raw: unknown,
  fallback: { nodes: SankeyNodeItem[]; links: SankeyLinkItem[] },
): { nodes: SankeyNodeItem[]; links: SankeyLinkItem[] } {
  if (!isRecord(raw)) return fallback;
  const rawNodes = Array.isArray(raw.nodes) ? raw.nodes : [];
  const rawLinks = Array.isArray(raw.links) ? raw.links : [];
  if (rawNodes.length === 0 || rawLinks.length === 0) return fallback;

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
      const depth = typeof depthRaw === 'number' && Number.isFinite(depthRaw) ? depthRaw : undefined;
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
      return { source, target, value };
    })
    .filter((item): item is SankeyLinkItem => item !== null);

  if (nodes.length === 0 || links.length === 0) return fallback;
  return { nodes, links };
}

function normalizeHeatmap(raw: unknown, fallback: FocusHeatmapDay[]): FocusHeatmapDay[] {
  if (!Array.isArray(raw) || raw.length === 0) return fallback;
  const items: FocusHeatmapDay[] = raw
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
            ['sessions', 'sessionCount', 'session_count', 'count'],
            minutes > 0 ? 1 : 0,
          ),
        ),
      );
      return { date, minutes, sessions };
    })
    .filter((item): item is FocusHeatmapDay => item !== null);

  return items.length > 0 ? items : fallback;
}

function normalizeWeeklyBriefResponse(raw: unknown, goalId?: string): WeeklyBriefData {
  const fallback = buildFallbackWeeklyBrief(goalId);
  if (!isRecord(raw)) return fallback;

  const root = isRecord(raw.data)
    ? raw.data
    : isRecord(raw.brief)
      ? raw.brief
      : raw;

  const summary = isRecord(root.summary) ? root.summary : root;

  const sankeySource = isRecord(root.sankey)
    ? root.sankey
    : {
        nodes: root.sankeyNodes ?? root.sankey_nodes,
        links: root.sankeyLinks ?? root.sankey_links,
      };

  const base: Omit<WeeklyBriefData, 'markdown'> = {
    weekLabel: pickString(root, ['weekLabel', 'week_label', 'period', 'range'], fallback.weekLabel),
    generatedAt: pickString(
      root,
      ['generatedAt', 'generated_at', 'updatedAt', 'updated_at'],
      fallback.generatedAt,
    ),
    totalFocusMinutes: Math.max(
      0,
      Math.round(
        pickNumber(
          summary,
          ['totalFocusMinutes', 'total_focus_minutes', 'totalMinutes', 'total_minutes'],
          fallback.totalFocusMinutes,
        ),
      ),
    ),
    completedSessions: Math.max(
      0,
      Math.round(
        pickNumber(
          summary,
          ['completedSessions', 'completed_sessions', 'sessionCount', 'session_count'],
          fallback.completedSessions,
        ),
      ),
    ),
    completedTasks: Math.max(
      0,
      Math.round(
        pickNumber(
          summary,
          ['completedTasks', 'completed_tasks', 'taskCount', 'task_count'],
          fallback.completedTasks,
        ),
      ),
    ),
    streakDays: Math.max(
      0,
      Math.round(pickNumber(summary, ['streakDays', 'streak_days', 'streak'], fallback.streakDays)),
    ),
    topFocusWindow: pickString(
      summary,
      ['topFocusWindow', 'top_focus_window', 'goldenWindow', 'golden_window'],
      fallback.topFocusWindow,
    ),
    highlights: pickStringList(
      root,
      ['highlights', 'completedHighlights', 'completed_highlights', 'wins'],
      fallback.highlights,
    ),
    nextWeekFocus: pickStringList(
      root,
      ['nextWeekFocus', 'next_week_focus', 'upcomingFocus', 'upcoming_focus', 'nextSteps'],
      fallback.nextWeekFocus,
    ),
    sankey: normalizeSankey(sankeySource, fallback.sankey),
    heatmap: normalizeHeatmap(
      root.heatmap ?? root.focusHeatmap ?? root.focus_heatmap ?? root.dailyActivity,
      fallback.heatmap,
    ),
  };

  const rawMarkdown = pickString(root, ['markdown', 'markdownReport', 'markdown_report', 'content']);
  return {
    ...base,
    markdown: rawMarkdown || buildWeeklyMarkdown(base),
  };
}

export async function fetchWeeklyBrief(goalId?: string): Promise<WeeklyBriefResult> {
  if (isMockMode()) {
    return {
      data: buildFallbackWeeklyBrief(goalId),
      source: 'demo',
      notice: '离线示例数据 · 连接后端后自动同步真实周报',
    };
  }

  const query = goalId ? `?goalId=${encodeURIComponent(goalId)}` : '';
  try {
    const raw = await requestJson<unknown>(`/export/weekly-brief${query}`);
    return {
      data: normalizeWeeklyBriefResponse(raw, goalId),
      source: 'api',
    };
  } catch (error) {
    if (shouldFallback(error)) {
      return {
        data: buildFallbackWeeklyBrief(goalId),
        source: 'demo',
        notice: buildFallbackNotice(error),
      };
    }
    throw error;
  }
}

// ---------------------------------------------------------------------------
// 2. GitHub 公开提交同步：POST /api/v1/connectors/github/pull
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
  const hex = hashString(seed).toString(16).padStart(8, '0');
  return hex.slice(0, 7);
}

function buildFallbackGitHubCommits(username: string): GitHubPulledCommit[] {
  const cleanUser = username.trim() || 'TianhuaYuan';
  const now = dayjs();

  if (cleanUser.toLowerCase() === 'tianhuayuan') {
    return [
      {
        id: 'gh_pull_tianhua_1',
        repo: `${cleanUser}/GoalRoute`,
        sha: 'a4c92f1',
        message: 'feat(focus): 完善心流专注舱计时节奏与执行日志入账联动',
        committedAt: now.subtract(38, 'minute').toISOString(),
        estimatedMinutes: 45,
        url: `https://github.com/${cleanUser}/GoalRoute/commit/a4c92f1`,
        inboxStatus: 'pending',
      },
      {
        id: 'gh_pull_tianhua_2',
        repo: `${cleanUser}/GoalRoute`,
        sha: '7e18d0b',
        message: 'refactor(scheduler): 整理多目标排期冲突检测与边界单元测试',
        committedAt: now.subtract(3, 'hour').subtract(15, 'minute').toISOString(),
        estimatedMinutes: 35,
        url: `https://github.com/${cleanUser}/GoalRoute/commit/7e18d0b`,
        inboxStatus: 'pending',
      },
      {
        id: 'gh_pull_tianhua_3',
        repo: `${cleanUser}/async-task-lab`,
        sha: '3b95e64',
        message: 'test(worker): 补齐并发取消与幂等重试覆盖率至 94%',
        committedAt: now.subtract(1, 'day').subtract(2, 'hour').toISOString(),
        estimatedMinutes: 50,
        url: `https://github.com/${cleanUser}/async-task-lab/commit/3b95e64`,
        inboxStatus: 'pending',
      },
      {
        id: 'gh_pull_tianhua_4',
        repo: `${cleanUser}/thesis-experiments`,
        sha: 'c8210af',
        message: 'docs(eval): 更新第 4 章消融对比数据与复现脚本说明',
        committedAt: now.subtract(2, 'day').subtract(4, 'hour').toISOString(),
        estimatedMinutes: 30,
        url: `https://github.com/${cleanUser}/thesis-experiments/commit/c8210af`,
        inboxStatus: 'pending',
      },
    ];
  }

  const templates = [
    {
      repoSuffix: 'workspace-core',
      message: 'feat: 优化核心任务流状态同步并补充边界校验',
      offsetMinutes: 42,
      estimatedMinutes: 40,
    },
    {
      repoSuffix: 'workspace-core',
      message: 'test: 新增关键服务路径集成测试与回归用例',
      offsetMinutes: 215,
      estimatedMinutes: 30,
    },
    {
      repoSuffix: 'study-notes',
      message: 'docs: 整理本周复盘要点与阶段里程碑清单',
      offsetMinutes: 1520,
      estimatedMinutes: 25,
    },
  ];

  return templates.map((tpl, index) => {
    const sha = makeShortSha(`${cleanUser}:${tpl.repoSuffix}:${index}`);
    const repo = `${cleanUser}/${tpl.repoSuffix}`;
    return {
      id: `gh_pull_${cleanUser.toLowerCase()}_${index + 1}`,
      repo,
      sha,
      message: tpl.message,
      committedAt: now.subtract(tpl.offsetMinutes, 'minute').toISOString(),
      estimatedMinutes: tpl.estimatedMinutes,
      url: `https://github.com/${repo}/commit/${sha}`,
      inboxStatus: 'pending',
    };
  });
}

function normalizeGitHubCommit(
  raw: unknown,
  username: string,
  index: number,
): GitHubPulledCommit | null {
  if (!isRecord(raw)) return null;
  const rawSha = pickString(raw, ['sha', 'commitSha', 'commit_sha', 'hash'], makeShortSha(`${username}:${index}`));
  const sha = rawSha.slice(0, 7);
  const repo = pickString(
    raw,
    ['repo', 'repository', 'repoName', 'repo_name', 'fullName', 'full_name'],
    `${username}/public-repo`,
  );
  const message = pickString(
    raw,
    ['message', 'commitMessage', 'commit_message', 'title', 'summary'],
    '同步公开代码提交记录',
  );
  const committedAt = pickString(
    raw,
    ['committedAt', 'committed_at', 'timestamp', 'createdAt', 'created_at', 'date'],
    new Date().toISOString(),
  );
  const estimatedMinutes = Math.max(
    5,
    Math.round(
      pickNumber(
        raw,
        ['estimatedMinutes', 'estimated_minutes', 'observedMinutes', 'observed_minutes', 'minutes'],
        25,
      ),
    ),
  );
  const rawStatus = pickString(raw, ['inboxStatus', 'inbox_status', 'status'], 'pending').toLowerCase();
  const inboxStatus: 'pending' | 'confirmed' = rawStatus === 'confirmed' ? 'confirmed' : 'pending';
  const url = pickString(raw, ['url', 'htmlUrl', 'html_url', 'commitUrl', 'commit_url']);
  const id = pickString(
    raw,
    ['id', 'recordId', 'record_id', 'commitId', 'commit_id'],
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
    raw.commits,
    raw.items,
    raw.records,
    raw.events,
    isRecord(raw.data) ? raw.data.commits : undefined,
    isRecord(raw.data) ? raw.data.items : undefined,
    isRecord(raw.data) ? raw.data.records : undefined,
  ];
  for (const candidate of candidates) {
    if (Array.isArray(candidate)) return candidate;
  }
  return [];
}

export async function pullGitHubCommits(username: string): Promise<GitHubPullResult> {
  const normalizedUsername = username.trim() || 'TianhuaYuan';
  const nowIso = new Date().toISOString();

  if (isMockMode()) {
    return {
      username: normalizedUsername,
      pulledAt: nowIso,
      commits: buildFallbackGitHubCommits(normalizedUsername),
      source: 'demo',
      notice: '离线示例数据 · 连接后端后将直接同步 GitHub 实时公开事件',
    };
  }

  try {
    const raw = await requestJson<unknown>('/connectors/github/pull', {
      method: 'POST',
      body: { username: normalizedUsername },
    });
    const commitItems = extractCommitArray(raw)
      .map((item, idx) => normalizeGitHubCommit(item, normalizedUsername, idx))
      .filter((item): item is GitHubPulledCommit => item !== null);

    return {
      username: normalizedUsername,
      pulledAt:
        isRecord(raw)
          ? pickString(raw, ['pulledAt', 'pulled_at', 'syncedAt', 'synced_at'], nowIso)
          : nowIso,
      commits: commitItems,
      source: 'api',
    };
  } catch (error) {
    if (shouldFallback(error)) {
      return {
        username: normalizedUsername,
        pulledAt: nowIso,
        commits: buildFallbackGitHubCommits(normalizedUsername),
        source: 'demo',
        notice: buildFallbackNotice(error),
      };
    }
    throw error;
  }
}

// ---------------------------------------------------------------------------
// 3. 日历行程导出：GET /api/v1/export/calendar.ics
// ---------------------------------------------------------------------------

export interface UpcomingScheduleItem {
  id: string;
  dayLabel: string;
  timeRange: string;
  title: string;
  goalTitle: string;
  durationMinutes: number;
  offsetDays: number;
  startHour: number;
  startMinute: number;
}

export function getUpcomingScheduleItems(): UpcomingScheduleItem[] {
  return [
    {
      id: 'focus-slot-1',
      dayLabel: '今天上午',
      timeRange: '09:30 – 10:15',
      title: '完成异步调度边界测试与回归验证',
      goalTitle: 'Python 异步工程实战',
      durationMinutes: 45,
      offsetDays: 0,
      startHour: 9,
      startMinute: 30,
    },
    {
      id: 'focus-slot-2',
      dayLabel: '明天上午',
      timeRange: '09:30 – 10:15',
      title: '整理第 4 章消融对比表格与文字结论',
      goalTitle: '毕业设计论文写作',
      durationMinutes: 45,
      offsetDays: 1,
      startHour: 9,
      startMinute: 30,
    },
    {
      id: 'focus-slot-3',
      dayLabel: '后天晚间',
      timeRange: '20:00 – 20:25',
      title: '复盘系统设计高频题与缓存一致性笔记',
      goalTitle: '算法与系统设计复习',
      durationMinutes: 25,
      offsetDays: 2,
      startHour: 20,
      startMinute: 0,
    },
    {
      id: 'focus-slot-4',
      dayLabel: '本周末',
      timeRange: '15:00 – 15:25',
      title: '核对本周执行周报并调整下周专注安排',
      goalTitle: '每周复盘与节奏校准',
      durationMinutes: 25,
      offsetDays: 3,
      startHour: 15,
      startMinute: 0,
    },
  ];
}

function escapeIcsText(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/\n/g, '\\n')
    .replace(/,/g, '\\,')
    .replace(/;/g, '\\;');
}

export function buildFallbackIcsContent(): string {
  const baseDate = dayjs();
  const dtStamp = baseDate.format('YYYYMMDDTHHmmss');
  const slots = getUpcomingScheduleItems();

  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//GoalRoute//Focus Station//CN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'X-WR-CALNAME:GoalRoute 本周专注行程',
    'X-WR-TIMEZONE:Asia/Shanghai',
  ];

  for (const slot of slots) {
    const start = baseDate
      .add(slot.offsetDays, 'day')
      .hour(slot.startHour)
      .minute(slot.startMinute)
      .second(0);
    const end = start.add(slot.durationMinutes, 'minute');

    lines.push(
      'BEGIN:VEVENT',
      `UID:${slot.id}-${start.format('YYYYMMDD')}@goalroute.local`,
      `DTSTAMP:${dtStamp}`,
      `DTSTART;TZID=Asia/Shanghai:${start.format('YYYYMMDDTHHmmss')}`,
      `DTEND;TZID=Asia/Shanghai:${end.format('YYYYMMDDTHHmmss')}`,
      `SUMMARY:${escapeIcsText(slot.title)}`,
      `DESCRIPTION:${escapeIcsText(`所属目标：${slot.goalTitle}（计划专注 ${slot.durationMinutes} 分钟）`)}`,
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
  if (!header) return 'goalroute-schedule.ics';
  const match = header.match(/filename\*?=(?:UTF-8''|")?([^";\n]+)/i);
  if (match && match[1]) {
    const cleaned = decodeURIComponent(match[1].replace(/"/g, '').trim());
    if (cleaned.length > 0) return cleaned;
  }
  return 'goalroute-schedule.ics';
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
    // 测试环境或受限浏览器环境下静默降级，保证主流程不受阻
  }
}

export async function exportCalendarIcs(goalId?: string): Promise<CalendarExportResult> {
  const defaultFilename = 'goalroute-schedule.ics';

  if (isMockMode()) {
    const icsContent = buildFallbackIcsContent();
    triggerIcsDownload(defaultFilename, icsContent);
    return {
      filename: defaultFilename,
      eventCount: countIcsEvents(icsContent),
      source: 'demo',
      icsContent,
      notice: '离线示例日程 · 已生成标准 .ics 日历文件',
    };
  }

  const query = goalId ? `?goalId=${encodeURIComponent(goalId)}` : '';
  try {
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
        response.statusText || `HTTP ${response.status}`,
      );
    }

    const icsText = await response.text();
    if (!icsText.includes('BEGIN:VCALENDAR')) {
      throw new FocusStationHttpError(503, '返回内容不是有效的日历文件');
    }

    const filename = parseFilenameFromHeader(response.headers.get('Content-Disposition'));
    triggerIcsDownload(filename, icsText);

    return {
      filename,
      eventCount: Math.max(1, countIcsEvents(icsText)),
      source: 'api',
      icsContent: icsText,
    };
  } catch (error) {
    if (shouldFallback(error)) {
      const icsContent = buildFallbackIcsContent();
      triggerIcsDownload(defaultFilename, icsContent);
      return {
        filename: defaultFilename,
        eventCount: countIcsEvents(icsContent),
        source: 'demo',
        icsContent,
        notice: buildFallbackNotice(error),
      };
    }
    throw error;
  }
}

// ---------------------------------------------------------------------------
// 4. 专注入账：POST /api/v1/tasks/${taskId}/execution-logs
// ---------------------------------------------------------------------------

function createIdempotencyKey(taskId: string): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  return `focus-${taskId}-${rand}`;
}

function buildLocalSessionRecord(payload: FocusExecutionLogPayload): FocusSessionRecord {
  const nowIso = new Date().toISOString();
  return {
    ...payload,
    id: `focus_local_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
    recordedAt: nowIso,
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

  if (isMockMode()) {
    return buildLocalSessionRecord(normalizedPayload);
  }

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

    return {
      ...normalizedPayload,
      id,
      recordedAt,
      persistedVia: 'api',
    };
  } catch (error) {
    if (shouldFallback(error)) {
      return buildLocalSessionRecord(normalizedPayload);
    }
    throw error;
  }
}
