import dayjs from 'dayjs';
import { dispatchDataMutated, readCsrfToken, type AgentHubResult } from './api';

const BASE_URL = ((import.meta.env.VITE_API_BASE_URL as string | undefined) ?? '/api/v1').replace(/\/$/, '');
const CSRF_HEADER = 'X-XSRF-TOKEN';
const FALLBACK_HTTP_STATUSES = new Set([401, 404, 501, 503]);

export type AgentRoutineKind =
  | 'morning_brief'
  | 'overload_patrol'
  | 'dream_consolidate'
  | 'review_nudge';

export interface AgentRoutineDto {
  routineId: string;
  slug: string;
  title: string;
  description: string;
  scheduleLabel: string;
  kind: AgentRoutineKind;
  enabled: boolean;
  pushToWechat: boolean;
  lastRunAt: string | null;
  lastSummary: string | null;
  runCount: number;
  updatedAt: string;
}

export interface UpdateAgentRoutinePayload {
  enabled?: boolean;
  scheduleLabel?: string;
  pushToWechat?: boolean;
}

export interface RunAgentRoutineResultDto {
  routine: AgentRoutineDto;
  summary: string;
  highlights: string[];
  pushedToWechat: boolean;
}

class RoutinesHttpError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'RoutinesHttpError';
    this.status = status;
  }
}

function isMockMode(): boolean {
  const envMode = import.meta.env.VITE_DATA_SOURCE as string | undefined;
  if (envMode === 'mock') return true;
  if (envMode === 'api') return false;
  return typeof __DATA_SOURCE__ !== 'undefined' && __DATA_SOURCE__ === 'mock';
}

async function ensureCsrfToken(): Promise<string | null> {
  const existing = readCsrfToken();
  if (existing) return existing;
  try {
    await fetch(`${BASE_URL}/auth/csrf`, {
      credentials: 'include',
      headers: { Accept: 'application/json' },
    });
  } catch {
    return null;
  }
  return readCsrfToken();
}

async function requestJson<T>(
  path: string,
  options: { method?: 'GET' | 'POST' | 'PATCH'; body?: unknown } = {},
): Promise<T> {
  const method = options.method ?? 'GET';
  const headers: Record<string, string> = {
    Accept: 'application/json',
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

  const rawText = await response.text();
  let parsed: unknown = null;
  try {
    parsed = rawText ? JSON.parse(rawText) : null;
  } catch {
    parsed = null;
  }

  if (!response.ok) {
    const envelope = parsed as { error?: { message?: string } } | null;
    const message =
      envelope?.error?.message ?? (rawText || response.statusText || `HTTP ${response.status}`);
    throw new RoutinesHttpError(response.status, message);
  }

  return parsed as T;
}

function shouldFallback(error: unknown): boolean {
  if (error instanceof RoutinesHttpError) {
    return FALLBACK_HTTP_STATUSES.has(error.status);
  }
  return true;
}

function fallbackNotice(error: unknown): string {
  if (error instanceof RoutinesHttpError) {
    if (error.status === 401) {
      return '当前未登录或会话已过期（HTTP 401），已切换本地示例守护任务';
    }
    return `接口暂未就绪（HTTP ${error.status}），已切换本地示例守护任务`;
  }
  return '当前使用本地状态示例守护任务';
}

const VALID_KINDS: ReadonlySet<AgentRoutineKind> = new Set([
  'morning_brief',
  'overload_patrol',
  'dream_consolidate',
  'review_nudge',
]);

function normalizeRoutine(raw: Partial<AgentRoutineDto>): AgentRoutineDto {
  const rawKind = String(raw.kind ?? 'morning_brief') as AgentRoutineKind;
  const kind: AgentRoutineKind = VALID_KINDS.has(rawKind) ? rawKind : 'morning_brief';
  return {
    routineId: String(raw.routineId ?? ''),
    slug: String(raw.slug ?? kind),
    title: String(raw.title ?? '例行守护'),
    description: String(raw.description ?? ''),
    scheduleLabel: String(raw.scheduleLabel ?? '每天 08:30'),
    kind,
    enabled: raw.enabled !== false,
    pushToWechat: Boolean(raw.pushToWechat),
    lastRunAt: raw.lastRunAt ? String(raw.lastRunAt) : null,
    lastSummary: raw.lastSummary ? String(raw.lastSummary) : null,
    runCount:
      typeof raw.runCount === 'number' && !Number.isNaN(raw.runCount)
        ? Math.max(0, Math.floor(raw.runCount))
        : 0,
    updatedAt: raw.updatedAt ? String(raw.updatedAt) : new Date().toISOString(),
  };
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

const DEMO_RUN_CONTENT: Record<
  AgentRoutineKind,
  { summary: string; highlights: string[] }
> = {
  morning_brief: {
    summary:
      '已整理今日行动简报：上午 09:00–11:30 优先推进异步调度起步微步，午后预留 45 分钟弹性缓冲。',
    highlights: [
      '锁定今日 2 项关键主线事项，预计净专注 80 分钟',
      '09:00–11:30 为精力峰值窗口，优先处理核心逻辑编写',
      '按 1.38 倍个人真实耗时习惯，已为下午保留收尾缓冲',
    ],
  },
  overload_patrol: {
    summary:
      '已完成跨目标负荷与临期巡检：本周多目标负荷 118%，建议将 1 项次要文档整理顺延 2 天。',
    highlights: [
      '周三至周五跨目标排期重叠 90 分钟，顺延次要事项后可回落至 82%',
      '「重构异步任务调度与闭包状态机」已顺延 3 次，建议拆成 5 分钟起步',
      '距离里程碑「异步测试全绿」剩 4 天，主路径按节奏可达标',
    ],
  },
  dream_consolidate: {
    summary:
      '已完成晚间复盘与方法卡提炼：整合近 18 次专注记录，巩固 3 张个人方法卡并归档 1 条过期习惯。',
    highlights: [
      '近两周采用 5 分钟微步起步后，超 90 分钟任务按时完成率明显提升',
      '更新编程实战类用时校准规律，避免后续排期再次偏满',
      '同步生成明日晨间行动建议，晚间保持轻松收尾',
    ],
  },
  review_nudge: {
    summary:
      '已扫描今日到期知识点：共有 3 张防遗忘复习卡片待回顾，预计仅需 4 分钟即可全部巩固。',
    highlights: [
      '优先巩固「Python 闭包变量捕获陷阱」与「冲突定位思路」',
      '及时完成本次回忆将把下次复习间隔顺延至 6 天后',
      '建议在晚间 20:30 专注收尾后顺手翻完',
    ],
  },
};

function buildInitialRoutines(): AgentRoutineDto[] {
  const now = dayjs();
  return [
    {
      routineId: 'rtn_morning_brief',
      slug: 'morning-brief',
      title: '晨间规划简报',
      description: '每天开工前汇总今日最关键的推进事项、黄金专注窗口与缓冲建议。',
      scheduleLabel: '每天 08:30',
      kind: 'morning_brief',
      enabled: true,
      pushToWechat: true,
      lastRunAt: now.subtract(3, 'hour').toISOString(),
      lastSummary:
        '今日聚焦 2 项核心开发任务，推荐优先在 09:00–11:30 黄金时段完成异步调度起步切片。',
      runCount: 12,
      updatedAt: now.subtract(3, 'hour').toISOString(),
    },
    {
      routineId: 'rtn_overload_patrol',
      slug: 'overload-patrol',
      title: '过载与临期巡检',
      description: '午后自动扫描跨目标排期负荷、临近截止日期与反复顺延任务，提前温和提醒。',
      scheduleLabel: '每天 14:00',
      kind: 'overload_patrol',
      enabled: true,
      pushToWechat: true,
      lastRunAt: now.subtract(18, 'hour').toISOString(),
      lastSummary:
        '检测到本周多目标负荷达 118%，建议将 1 项次要文档整理顺延 2 天释放缓冲。',
      runCount: 9,
      updatedAt: now.subtract(18, 'hour').toISOString(),
    },
    {
      routineId: 'rtn_dream_consolidate',
      slug: 'dream-consolidate',
      title: '晚间复盘与方法卡提炼',
      description: '每晚整理当日真实专注记录，把顺手的做法沉淀成个人方法卡并更新明日建议。',
      scheduleLabel: '每晚 22:00',
      kind: 'dream_consolidate',
      enabled: true,
      pushToWechat: false,
      lastRunAt: now.subtract(1, 'day').toISOString(),
      lastSummary:
        '已基于最近 18 次专注记录更新 3 张个人方法卡，并校准编程类任务用时缓冲。',
      runCount: 6,
      updatedAt: now.subtract(1, 'day').toISOString(),
    },
    {
      routineId: 'rtn_review_nudge',
      slug: 'review-nudge',
      title: '知识防遗忘提醒',
      description: '在记忆遗忘临界点前轻声提醒今日到期的复习卡片，用几分钟巩固关键内容。',
      scheduleLabel: '每晚 20:30',
      kind: 'review_nudge',
      enabled: false,
      pushToWechat: false,
      lastRunAt: now.subtract(2, 'day').toISOString(),
      lastSummary: '当前有 3 张到期知识卡待复习，预计仅需 4 分钟即可完成巩固。',
      runCount: 4,
      updatedAt: now.subtract(2, 'day').toISOString(),
    },
  ];
}

let demoRoutines: AgentRoutineDto[] = buildInitialRoutines();

export function resetAgentRoutinesDemoState(): void {
  demoRoutines = buildInitialRoutines();
}

async function callRoutinesWithFallback<T>(
  apiCall: () => Promise<T>,
  demoFallback: () => T,
  notifyMutated = false,
): Promise<AgentHubResult<T>> {
  if (isMockMode()) {
    const data = demoFallback();
    if (notifyMutated) dispatchDataMutated();
    return {
      data,
      source: 'demo',
      notice: '当前处于本地示例数据源',
    };
  }
  try {
    const data = await apiCall();
    if (notifyMutated) dispatchDataMutated();
    return { data, source: 'api' };
  } catch (error) {
    if (shouldFallback(error)) {
      const data = demoFallback();
      if (notifyMutated) dispatchDataMutated();
      return {
        data,
        source: 'demo',
        notice: fallbackNotice(error),
      };
    }
    throw error;
  }
}

export function getAgentRoutines(): Promise<AgentHubResult<{ items: AgentRoutineDto[] }>> {
  return callRoutinesWithFallback(
    async () => {
      const raw = await requestJson<{ items?: AgentRoutineDto[] }>('/agent/routines');
      const items = Array.isArray(raw?.items) ? raw.items.map(normalizeRoutine) : [];
      return { items };
    },
    () => ({ items: clone(demoRoutines) }),
    false,
  );
}

export function updateAgentRoutine(
  routineId: string,
  payload: UpdateAgentRoutinePayload,
): Promise<AgentHubResult<AgentRoutineDto>> {
  const sanitizedPayload: UpdateAgentRoutinePayload = {
    ...(payload.enabled !== undefined ? { enabled: payload.enabled } : {}),
    ...(payload.scheduleLabel !== undefined
      ? { scheduleLabel: payload.scheduleLabel.trim() }
      : {}),
    ...(payload.pushToWechat !== undefined ? { pushToWechat: payload.pushToWechat } : {}),
  };

  return callRoutinesWithFallback(
    async () =>
      normalizeRoutine(
        await requestJson<AgentRoutineDto>(`/agent/routines/${encodeURIComponent(routineId)}`, {
          method: 'PATCH',
          body: sanitizedPayload,
        }),
      ),
    () => {
      const nowIso = new Date().toISOString();
      const target = demoRoutines.find((item) => item.routineId === routineId);
      if (!target) {
        const created = normalizeRoutine({
          routineId,
          title: '自定义例行守护',
          scheduleLabel: sanitizedPayload.scheduleLabel || '每天 08:30',
          enabled: sanitizedPayload.enabled ?? true,
          pushToWechat: sanitizedPayload.pushToWechat ?? false,
          updatedAt: nowIso,
        });
        demoRoutines.push(created);
        return clone(created);
      }
      if (sanitizedPayload.enabled !== undefined) target.enabled = sanitizedPayload.enabled;
      if (sanitizedPayload.scheduleLabel) {
        target.scheduleLabel = sanitizedPayload.scheduleLabel;
      }
      if (sanitizedPayload.pushToWechat !== undefined) {
        target.pushToWechat = sanitizedPayload.pushToWechat;
      }
      target.updatedAt = nowIso;
      return clone(target);
    },
    true,
  );
}

export function runAgentRoutineNow(
  routineId: string,
): Promise<AgentHubResult<RunAgentRoutineResultDto>> {
  return callRoutinesWithFallback(
    async () => {
      const raw = await requestJson<Partial<RunAgentRoutineResultDto>>(
        `/agent/routines/${encodeURIComponent(routineId)}/run`,
        { method: 'POST' },
      );
      const routine = normalizeRoutine(raw?.routine ?? { routineId });
      const highlights = Array.isArray(raw?.highlights)
        ? raw.highlights.map((item) => String(item)).filter(Boolean)
        : [];
      return {
        routine,
        summary: String(raw?.summary ?? routine.lastSummary ?? '本次试跑已完成。'),
        highlights,
        pushedToWechat: Boolean(raw?.pushedToWechat),
      };
    },
    () => {
      const nowIso = new Date().toISOString();
      const target = demoRoutines.find((item) => item.routineId === routineId);
      const kind: AgentRoutineKind = target?.kind ?? 'morning_brief';
      const tpl = DEMO_RUN_CONTENT[kind];

      if (target) {
        target.lastRunAt = nowIso;
        target.lastSummary = tpl.summary;
        target.runCount += 1;
        target.updatedAt = nowIso;
      }

      const routine = target
        ? clone(target)
        : normalizeRoutine({
            routineId,
            kind,
            lastRunAt: nowIso,
            lastSummary: tpl.summary,
            runCount: 1,
            updatedAt: nowIso,
          });

      return {
        routine,
        summary: tpl.summary,
        highlights: [...tpl.highlights],
        pushedToWechat: routine.pushToWechat,
      };
    },
    true,
  );
}
