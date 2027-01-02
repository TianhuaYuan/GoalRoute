import dayjs from 'dayjs';
import type {
  AutomationBlueprintItem,
  AutomationBlueprintKey,
  AutomationBlueprintsResult,
  ChinaHolidayDay,
  ChinaHolidaysResponse,
  ChinaHolidayUpcoming,
  FlomoPushRequest,
  FlomoPushResult,
  ImportDocumentRequest,
  ImportDocumentResult,
  ObsidianExportMarkdownResult,
  ObsidianZipDownloadResult,
  PageIndexNode,
  VaultFlashcardDraft,
  VaultPlanStage,
  VaultPlanTask,
} from './types';

const BASE_URL = ((import.meta.env.VITE_API_BASE_URL as string | undefined) ?? '/api/v1').replace(
  /\/$/,
  '',
);
const CSRF_COOKIES = ['XSRF-TOKEN', 'gr_csrf'] as const;
const CSRF_HEADER = 'X-XSRF-TOKEN';
export const DATA_MUTATED_EVENT = 'goalroute:data-mutated';

export class DocVaultHttpError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'DocVaultHttpError';
    this.status = status;
  }
}

// ---------------------------------------------------------------------------
// 通用工具：Cookie / CSRF / 数据变更事件 / 安全剪贴板 / 下载
// ---------------------------------------------------------------------------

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

function readCsrfFromCookies(): string | null {
  for (const cookieName of CSRF_COOKIES) {
    const value = readCookie(cookieName);
    if (value) return value;
  }
  return null;
}

async function ensureCsrfToken(): Promise<string | null> {
  const existing = readCsrfFromCookies();
  if (existing) return existing;
  try {
    const response = await fetch(`${BASE_URL}/auth/csrf`, {
      method: 'GET',
      credentials: 'include',
      headers: { Accept: 'application/json' },
    });
    const refreshed = readCsrfFromCookies();
    if (refreshed) return refreshed;
    if (response.ok) {
      const body = (await response.json().catch(() => null)) as Record<string, unknown> | null;
      if (body && typeof body === 'object') {
        const token = pickString(body, ['csrfToken', 'csrf_token', 'token']);
        if (token) return token;
      }
    }
  } catch {
    return readCsrfFromCookies();
  }
  return readCsrfFromCookies();
}

export function emitGoalRouteDataMutated(): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent(DATA_MUTATED_EVENT));
}

/**
 * 安全写入剪贴板：优先使用 `navigator.clipboard.writeText`，
 * 失败或受限时降级为隐藏 `textarea` + `document.execCommand('copy')`。
 * 严禁调用任何 `clipboard.readText` / 剪贴板读取接口。
 */
export async function copyTextSafely(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // 降级到隐藏 textarea 复制
    }
  }

  if (typeof document === 'undefined' || !document.body) {
    return false;
  }

  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.setAttribute('readonly', 'true');
  textarea.style.position = 'fixed';
  textarea.style.top = '-9999px';
  textarea.style.left = '-9999px';
  textarea.style.opacity = '0';
  document.body.appendChild(textarea);

  try {
    textarea.focus();
    textarea.select();
    textarea.setSelectionRange(0, text.length);
    return typeof document.execCommand === 'function' ? document.execCommand('copy') : false;
  } catch {
    return false;
  } finally {
    document.body.removeChild(textarea);
  }
}

export function triggerBlobDownload(blob: Blob, filename: string): void {
  if (typeof document === 'undefined' || typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') {
    return;
  }
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = objectUrl;
  anchor.download = filename;
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  try {
    anchor.click();
  } finally {
    document.body.removeChild(anchor);
    if (typeof URL.revokeObjectURL === 'function') {
      URL.revokeObjectURL(objectUrl);
    }
  }
}

export function triggerTextDownload(content: string, filename: string, mimeType = 'text/markdown;charset=utf-8'): void {
  const blob = new Blob([content], { type: mimeType });
  triggerBlobDownload(blob, filename);
}

/**
 * 通过 `FileReader.readAsDataURL` 读取文件并去除 `data:...;base64,` 前缀，返回纯 Base64 字符串。
 */
export function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIndex = result.indexOf(',');
      resolve(commaIndex >= 0 ? result.slice(commaIndex + 1) : result);
    };
    reader.onerror = () => {
      reject(new Error('读取本地文档失败，请确认文件完整后重试'));
    };
    reader.readAsDataURL(file);
  });
}

export function formatFriendlyError(error: unknown): string {
  if (error instanceof DocVaultHttpError) {
    if (error.status === 401) {
      return '当前会话尚未登录，请先登录后再执行该操作';
    }
    if (error.status === 403) {
      return '安全校验未通过，请刷新页面后重试';
    }
    if (error.status === 413) {
      return '文档体积超出 5 MB 上限，请精简后再上传';
    }
    if (error.message && !/^HTTP \d+$/.test(error.message)) {
      return error.message;
    }
    return `请求未成功（状态码 ${error.status}），请稍后重试`;
  }
  if (error instanceof Error) {
    if (error.name === 'TypeError' || /failed to fetch|networkerror|load failed/i.test(error.message)) {
      return '暂时无法连接文档服务，请确认服务已就绪后重试';
    }
    return error.message;
  }
  return '操作未能完成，请稍后重试';
}

// ---------------------------------------------------------------------------
// JSON 与字段解析辅助（完整兼容 camelCase 与 snake_case）
// ---------------------------------------------------------------------------

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function pickString(obj: Record<string, unknown>, keys: string[], fallback = ''): string {
  for (const key of keys) {
    const val = obj[key];
    if (typeof val === 'string' && val.trim().length > 0) {
      return val.trim();
    }
  }
  return fallback;
}

function pickRawString(obj: Record<string, unknown>, keys: string[], fallback = ''): string {
  for (const key of keys) {
    const val = obj[key];
    if (typeof val === 'string' && val.length > 0) {
      return val;
    }
  }
  return fallback;
}

function pickNumber(obj: Record<string, unknown>, keys: string[], fallback: number): number {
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

function pickBoolean(obj: Record<string, unknown>, keys: string[], fallback: boolean): boolean {
  for (const key of keys) {
    const val = obj[key];
    if (typeof val === 'boolean') return val;
    if (typeof val === 'number') return val !== 0;
    if (typeof val === 'string') {
      const lower = val.trim().toLowerCase();
      if (lower === 'true' || lower === '1') return true;
      if (lower === 'false' || lower === '0') return false;
    }
  }
  return fallback;
}

function pickStringArray(obj: Record<string, unknown>, keys: string[]): string[] {
  for (const key of keys) {
    const val = obj[key];
    if (Array.isArray(val)) {
      return val
        .map((item) => {
          if (typeof item === 'string') return item.trim();
          if (isRecord(item)) return pickString(item, ['date', 'title', 'text', 'label']);
          return '';
        })
        .filter((item) => item.length > 0);
    }
  }
  return [];
}

function extractErrorMessage(parsed: unknown, rawText: string, status: number, statusText: string): string {
  if (isRecord(parsed)) {
    const errObj = isRecord(parsed.error) ? parsed.error : null;
    if (errObj) {
      const msg = pickString(errObj, ['message', 'detail']);
      if (msg) return msg;
    }
    const detail = pickString(parsed, ['detail', 'message']);
    if (detail) return detail;
  }
  return rawText.trim() || statusText || `HTTP ${status}`;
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
    const csrf = await ensureCsrfToken();
    if (csrf) {
      headers[CSRF_HEADER] = csrf;
    }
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
    throw new DocVaultHttpError(
      response.status,
      extractErrorMessage(parsed, rawText, response.status, response.statusText),
    );
  }

  return (parsed ?? rawText) as T;
}

// ---------------------------------------------------------------------------
// 1. 中国法定节假日与调休引擎：GET /api/v1/calendar/china-holidays
// ---------------------------------------------------------------------------

const WEEKDAY_ZH = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'] as const;

export function formatChineseMonthDay(isoDate: string): string {
  const parsed = dayjs(isoDate);
  if (!parsed.isValid()) return isoDate;
  return parsed.format('MM月DD日');
}

export function formatChineseWeekday(isoDate: string): string {
  const parsed = dayjs(isoDate);
  if (!parsed.isValid()) return '';
  return WEEKDAY_ZH[parsed.day()] ?? '';
}

/**
 * 统一格式化调休补班日期，兼容纯 ISO 日期（如 `2027-02-14`）
 * 以及后端已拼好的中文星期字符串（如 `2027-02-14（周日）`），绝不产生空括号 `（）`。
 */
export function formatMakeupWorkdayLabel(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';

  const isoMatch = trimmed.match(/^(\d{4}-\d{2}-\d{2})/);
  if (isoMatch) {
    const parsed = dayjs(isoMatch[1]);
    if (parsed.isValid()) {
      const weekday = WEEKDAY_ZH[parsed.day()] ?? '';
      return weekday ? `${parsed.format('MM月DD日')}（${weekday}）` : parsed.format('MM月DD日');
    }
  }

  return trimmed.replace(/[（(]\s*[）)]/g, '').trim();
}

function buildHolidayAdvice(name: string, adjustedWorkdays: string[], durationDays: number): string {
  if (adjustedWorkdays.length > 0) {
    const labels = adjustedWorkdays
      .slice(0, 2)
      .map((date) => formatMakeupWorkdayLabel(date))
      .filter((label) => label.length > 0)
      .join('、');
    if (labels) {
      return `${labels}调休补班，建议减轻该周高压任务，把关键节点提前至节前收口`;
    }
  }
  if (durationDays >= 5) {
    return `${name}假期较长，建议提前锁定节前交付并预留节后 1 天轻负荷恢复窗口`;
  }
  return `${name}前后节奏平稳，适合在节前完成阶段复盘与关键节点归档`;
}

function deriveUpcomingFromDays(days: ChinaHolidayDay[], referenceDate: string): ChinaHolidayUpcoming[] {
  const today = dayjs(referenceDate).startOf('day');
  const grouped = new Map<string, { offDays: string[]; workdays: string[] }>();

  for (const day of days) {
    const entry = grouped.get(day.name) ?? { offDays: [], workdays: [] };
    if (day.isOffDay) {
      entry.offDays.push(day.date);
    } else {
      entry.workdays.push(day.date);
    }
    grouped.set(day.name, entry);
  }

  const upcoming: ChinaHolidayUpcoming[] = [];
  for (const [name, group] of grouped.entries()) {
    const sortedOff = [...group.offDays].sort();
    const sortedWork = [...group.workdays].sort();
    if (sortedOff.length === 0) continue;

    const startDate = sortedOff[0];
    const endDate = sortedOff[sortedOff.length - 1];
    const start = dayjs(startDate).startOf('day');
    const end = dayjs(endDate).startOf('day');
    const latestRelevant = sortedWork.length > 0 && sortedWork[sortedWork.length - 1] > endDate
      ? dayjs(sortedWork[sortedWork.length - 1]).startOf('day')
      : end;

    if (latestRelevant.isBefore(today)) continue;

    const daysUntil = Math.max(0, start.diff(today, 'day'));
    const isOngoing = !today.isBefore(start) && !today.isAfter(end);

    upcoming.push({
      name,
      startDate,
      endDate,
      daysUntil,
      durationDays: sortedOff.length,
      adjustedWorkdays: sortedWork,
      advice: buildHolidayAdvice(name, sortedWork, sortedOff.length),
      isOngoing,
    });
  }

  return upcoming.sort((a, b) => a.startDate.localeCompare(b.startDate));
}

function normalizeUpcomingItem(
  raw: unknown,
  days: ChinaHolidayDay[],
  referenceDate: string,
): ChinaHolidayUpcoming | null {
  if (!isRecord(raw)) return null;
  const name = pickString(raw, ['name', 'holidayName', 'holiday_name', 'title']);
  if (!name) return null;

  const startDate = pickString(raw, ['startDate', 'start_date', 'fromDate', 'from_date', 'date']);
  if (!startDate) return null;

  const relatedOffDays = days
    .filter((d) => d.name === name && d.isOffDay)
    .map((d) => d.date)
    .sort();
  const relatedWorkdays = days
    .filter((d) => d.name === name && !d.isOffDay)
    .map((d) => d.date)
    .sort();

  const endDate = pickString(
    raw,
    ['endDate', 'end_date', 'toDate', 'to_date'],
    relatedOffDays[relatedOffDays.length - 1] ?? startDate,
  );
  const today = dayjs(referenceDate).startOf('day');
  const start = dayjs(startDate).startOf('day');
  const end = dayjs(endDate).startOf('day');

  const computedDaysUntil = start.isValid() ? Math.max(0, start.diff(today, 'day')) : 0;
  const daysUntil = Math.max(
    0,
    Math.round(pickNumber(raw, ['daysUntil', 'days_until', 'countdownDays', 'countdown_days'], computedDaysUntil)),
  );
  const computedDuration =
    start.isValid() && end.isValid() ? Math.max(1, end.diff(start, 'day') + 1) : Math.max(1, relatedOffDays.length);
  const durationDays = Math.max(
    1,
    Math.round(pickNumber(raw, ['durationDays', 'duration_days', 'offDays', 'off_days', 'daysCount'], computedDuration)),
  );

  const rawWorkdays = pickStringArray(raw, [
    'adjustedWorkdays',
    'adjusted_workdays',
    'makeupWorkdays',
    'makeup_workdays',
    'workdays',
    'lieuWorkdays',
    'lieu_workdays',
  ]);
  const adjustedWorkdays = rawWorkdays.length > 0 ? rawWorkdays : relatedWorkdays;
  const advice = pickString(
    raw,
    ['advice', 'schedulingAdvice', 'scheduling_advice', 'tip', 'suggestion', 'note'],
    buildHolidayAdvice(name, adjustedWorkdays, durationDays),
  );
  const isOngoing =
    pickBoolean(raw, ['isOngoing', 'is_ongoing'], false) ||
    (start.isValid() && end.isValid() && !today.isBefore(start) && !today.isAfter(end));

  return {
    name,
    startDate,
    endDate,
    daysUntil,
    durationDays,
    adjustedWorkdays,
    advice,
    isOngoing,
  };
}

export function normalizeChinaHolidaysResponse(
  raw: unknown,
  fallbackYear: number,
  referenceDate = dayjs().format('YYYY-MM-DD'),
): ChinaHolidaysResponse {
  const root = isRecord(raw) && isRecord(raw.data) ? raw.data : isRecord(raw) ? raw : {};
  const year = Math.round(pickNumber(root, ['year'], fallbackYear));
  const source = pickString(root, ['source'], 'builtin_cn_2026_2027');

  const rawDays = Array.isArray(root.days) ? root.days : Array.isArray(root.items) ? root.items : [];
  const days: ChinaHolidayDay[] = rawDays
    .map((entry): ChinaHolidayDay | null => {
      if (!isRecord(entry)) return null;
      const date = pickString(entry, ['date', 'day']);
      const name = pickString(entry, ['name', 'holidayName', 'holiday_name']);
      if (!date || !name) return null;
      const isOffDay = pickBoolean(entry, ['isOffDay', 'is_off_day', 'offDay', 'off_day'], true);
      return { date, name, isOffDay };
    })
    .filter((item): item is ChinaHolidayDay => item !== null)
    .sort((a, b) => a.date.localeCompare(b.date));

  const rawUpcoming = Array.isArray(root.upcoming) ? root.upcoming : [];
  const looksLikeRangeObjects = rawUpcoming.some(
    (item) =>
      isRecord(item) &&
      ('startDate' in item ||
        'start_date' in item ||
        'endDate' in item ||
        'end_date' in item ||
        'adjustedWorkdays' in item ||
        'adjusted_workdays' in item ||
        'advice' in item),
  );

  let upcoming: ChinaHolidayUpcoming[] = [];
  if (looksLikeRangeObjects) {
    upcoming = rawUpcoming
      .map((item) => normalizeUpcomingItem(item, days, referenceDate))
      .filter((item): item is ChinaHolidayUpcoming => item !== null);
  } else if (days.length > 0) {
    upcoming = deriveUpcomingFromDays(days, referenceDate);
  } else if (rawUpcoming.length > 0) {
    // 兼容 upcoming 仅传单日记录数组的格式
    const dayFallback: ChinaHolidayDay[] = rawUpcoming
      .map((entry): ChinaHolidayDay | null => {
        if (!isRecord(entry)) return null;
        const date = pickString(entry, ['date', 'day']);
        const name = pickString(entry, ['name', 'holidayName', 'holiday_name']);
        if (!date || !name) return null;
        return {
          date,
          name,
          isOffDay: pickBoolean(entry, ['isOffDay', 'is_off_day'], true),
        };
      })
      .filter((item): item is ChinaHolidayDay => item !== null);
    upcoming = deriveUpcomingFromDays(dayFallback, referenceDate);
  }

  return {
    year,
    source,
    days,
    upcoming,
  };
}

export async function fetchChinaHolidays(
  year = new Date().getFullYear(),
  referenceDate?: string,
): Promise<ChinaHolidaysResponse> {
  const safeYear = Number.isFinite(year) ? year : 2027;
  const query = new URLSearchParams({ year: String(safeYear) });
  const raw = await requestJson<unknown>(`/calendar/china-holidays?${query.toString()}`);
  return normalizeChinaHolidaysResponse(raw, safeYear, referenceDate);
}

// ---------------------------------------------------------------------------
// 2. 文档秒变计划与 PageIndex 目录树：POST /api/v1/vault/import-document
// ---------------------------------------------------------------------------

function normalizeOutlineTree(rawOutline: unknown): PageIndexNode[] {
  if (!Array.isArray(rawOutline) || rawOutline.length === 0) return [];

  const hasExplicitChildren = rawOutline.some(
    (item) => isRecord(item) && Array.isArray(item.children) && item.children.length > 0,
  );

  const mapNode = (item: unknown, fallbackId: string): PageIndexNode | null => {
    if (!isRecord(item)) return null;
    const title = pickString(item, ['title', 'heading', 'name', 'label']);
    if (!title) return null;
    const level = Math.max(1, Math.min(6, Math.round(pickNumber(item, ['level', 'depth'], 1))));
    const summary = pickString(item, ['summary', 'excerpt', 'snippet', 'description', 'preview']);
    const sectionPath = pickString(item, ['sectionPath', 'section_path', 'path', 'pageOrSection', 'lineRange']);
    const est = pickNumber(item, ['estimatedMinutes', 'estimated_minutes', 'minutes'], -1);
    const childrenRaw = Array.isArray(item.children) ? item.children : [];
    const children = childrenRaw
      .map((child, idx) => mapNode(child, `${fallbackId}_${idx + 1}`))
      .filter((child): child is PageIndexNode => child !== null);

    return {
      id: pickString(item, ['id', 'nodeId', 'node_id'], fallbackId),
      level,
      title,
      summary,
      sectionPath: sectionPath || undefined,
      estimatedMinutes: est >= 0 ? Math.round(est) : undefined,
      children,
    };
  };

  if (hasExplicitChildren) {
    return rawOutline
      .map((item, idx) => mapNode(item, `outline_${idx + 1}`))
      .filter((node): node is PageIndexNode => node !== null);
  }

  // 若后端返回扁平 level 数组，按层级自动组装为 PageIndex 嵌套树
  const flatNodes = rawOutline
    .map((item, idx) => mapNode(item, `outline_${idx + 1}`))
    .filter((node): node is PageIndexNode => node !== null);

  const roots: PageIndexNode[] = [];
  const stack: PageIndexNode[] = [];

  for (const node of flatNodes) {
    while (stack.length > 0 && stack[stack.length - 1].level >= node.level) {
      stack.pop();
    }
    if (stack.length === 0) {
      roots.push(node);
    } else {
      stack[stack.length - 1].children.push(node);
    }
    stack.push(node);
  }

  return roots;
}

function normalizeStages(rawStages: unknown): VaultPlanStage[] {
  if (!Array.isArray(rawStages)) return [];
  return rawStages
    .map((stage, stageIndex): VaultPlanStage | null => {
      if (!isRecord(stage)) return null;
      const title = pickString(stage, ['title', 'name', 'stageTitle', 'stage_title']);
      if (!title) return null;

      const rawTasks = Array.isArray(stage.tasks)
        ? stage.tasks
        : Array.isArray(stage.items)
          ? stage.items
          : [];

      const tasks: VaultPlanTask[] = rawTasks
        .map((task, taskIndex): VaultPlanTask | null => {
          if (typeof task === 'string' && task.trim().length > 0) {
            return {
              id: `stage_${stageIndex + 1}_task_${taskIndex + 1}`,
              title: task.trim(),
              estimatedMinutes: 45,
            };
          }
          if (!isRecord(task)) return null;
          const taskTitle = pickString(task, ['title', 'name', 'taskTitle', 'task_title']);
          if (!taskTitle) return null;
          const estimatedMinutes = Math.max(
            5,
            Math.round(
              pickNumber(
                task,
                ['estimatedMinutes', 'estimated_minutes', 'plannedMinutes', 'planned_minutes', 'minutes'],
                45,
              ),
            ),
          );
          const milestone = pickString(task, ['milestone', 'deliverable', 'completionCriteria', 'completion_criteria']);
          return {
            id: pickString(task, ['id', 'taskId', 'task_id'], `stage_${stageIndex + 1}_task_${taskIndex + 1}`),
            title: taskTitle,
            estimatedMinutes,
            milestone: milestone || undefined,
          };
        })
        .filter((task): task is VaultPlanTask => task !== null);

      const sumMinutes = tasks.reduce((acc, item) => acc + item.estimatedMinutes, 0);
      const estimatedMinutes = Math.max(
        0,
        Math.round(
          pickNumber(
            stage,
            ['estimatedMinutes', 'estimated_minutes', 'totalMinutes', 'total_minutes', 'plannedMinutes', 'planned_minutes'],
            sumMinutes,
          ),
        ),
      );
      const summary = pickString(stage, ['summary', 'description', 'goal']);

      return {
        id: pickString(stage, ['id', 'stageId', 'stage_id'], `stage_${stageIndex + 1}`),
        title,
        estimatedMinutes,
        summary: summary || undefined,
        tasks,
      };
    })
    .filter((stage): stage is VaultPlanStage => stage !== null);
}

function normalizeFlashcards(rawCards: unknown): VaultFlashcardDraft[] {
  if (!Array.isArray(rawCards)) return [];
  return rawCards
    .map((card, index): VaultFlashcardDraft | null => {
      if (!isRecord(card)) return null;
      const front = pickString(card, ['front', 'question', 'prompt', 'term']);
      const back = pickString(card, ['back', 'answer', 'explanation', 'definition']);
      if (!front || !back) return null;
      const sourceSection = pickString(card, ['sourceSection', 'source_section', 'section', 'tag']);
      return {
        id: pickString(card, ['id', 'cardId', 'card_id'], `flashcard_${index + 1}`),
        front,
        back,
        sourceSection: sourceSection || undefined,
      };
    })
    .filter((card): card is VaultFlashcardDraft => card !== null);
}

export function normalizeImportDocumentResponse(
  raw: unknown,
  request: ImportDocumentRequest,
): ImportDocumentResult {
  const root = isRecord(raw) && isRecord(raw.data) ? raw.data : isRecord(raw) ? raw : {};

  const filename = pickString(root, ['filename', 'fileName', 'file_name'], request.filename);
  const title = pickString(
    root,
    ['title', 'documentTitle', 'document_title', 'goalTitle', 'goal_title', 'suggestedTitle', 'suggested_title'],
    filename.replace(/\.[^.]+$/, '') || '导入文档计划',
  );
  const markdown = pickRawString(root, ['markdown', 'extractedMarkdown', 'extracted_markdown', 'contentMarkdown', 'content']);
  const outline = normalizeOutlineTree(root.outline ?? root.pageIndex ?? root.page_index ?? root.headings);
  const stages = normalizeStages(root.stages ?? root.planStages ?? root.plan_stages);
  const flashcards = normalizeFlashcards(root.flashcards ?? root.reviewCards ?? root.review_cards ?? root.cards);

  const stageMinutes = stages.reduce((acc, stage) => acc + stage.estimatedMinutes, 0);
  const totalEstimatedMinutes = Math.max(
    0,
    Math.round(
      pickNumber(
        root,
        ['totalEstimatedMinutes', 'total_estimated_minutes', 'totalMinutes', 'total_minutes'],
        stageMinutes,
      ),
    ),
  );
  const wordCount = Math.max(
    0,
    Math.round(
      pickNumber(root, ['wordCount', 'word_count', 'charCount', 'char_count'], markdown.replace(/\s+/g, '').length),
    ),
  );

  const createdGoalId = pickString(root, ['createdGoalId', 'created_goal_id', 'goalId', 'goal_id']) || null;
  const savedCountRaw = pickNumber(
    root,
    ['savedFlashcardsCount', 'saved_flashcards_count', 'savedCount', 'saved_count'],
    -1,
  );
  const message = pickString(root, ['message', 'notice', 'summary']);

  return {
    title,
    filename,
    markdown,
    wordCount,
    totalEstimatedMinutes,
    weeklyAvailableMinutes: Math.round(
      pickNumber(root, ['weeklyAvailableMinutes', 'weekly_available_minutes'], request.weeklyAvailableMinutes),
    ),
    outline,
    stages,
    flashcards,
    createdGoalId,
    savedFlashcardsCount: savedCountRaw >= 0 ? Math.round(savedCountRaw) : undefined,
    message: message || undefined,
  };
}

export async function importVaultDocument(payload: ImportDocumentRequest): Promise<ImportDocumentResult> {
  const raw = await requestJson<unknown>('/vault/import-document', {
    method: 'POST',
    body: {
      filename: payload.filename,
      contentBase64: payload.contentBase64 ?? null,
      rawText: payload.rawText ?? null,
      weeklyAvailableMinutes: payload.weeklyAvailableMinutes,
      createGoal: payload.createGoal,
      saveFlashcardsGoalId: payload.saveFlashcardsGoalId ?? null,
    },
  });

  const normalized = normalizeImportDocumentResponse(raw, payload);
  if (payload.createGoal || Boolean(payload.saveFlashcardsGoalId)) {
    emitGoalRouteDataMutated();
  }
  return normalized;
}

// ---------------------------------------------------------------------------
// 3. Obsidian / 思源笔记 & Mermaid 甘特图导出：GET /api/v1/vault/export/obsidian
// ---------------------------------------------------------------------------

export function extractMermaidGanttBlock(markdown: string): string {
  const match = markdown.match(/```mermaid\s*([\s\S]*?)```/i);
  if (match && match[1]) {
    return match[1].trim();
  }
  return '';
}

function parseContentDispositionFilename(header: string | null, fallback: string): string {
  if (!header) return fallback;
  const utf8Match = header.match(/filename\*=UTF-8''([^;]+)/i);
  if (utf8Match && utf8Match[1]) {
    try {
      return decodeURIComponent(utf8Match[1].trim());
    } catch {
      return utf8Match[1].trim();
    }
  }
  const plainMatch = header.match(/filename="?([^";]+)"?/i);
  if (plainMatch && plainMatch[1]) {
    return plainMatch[1].trim();
  }
  return fallback;
}

export async function fetchObsidianMarkdownExport(goalId?: string): Promise<ObsidianExportMarkdownResult> {
  const params = new URLSearchParams({ format: 'markdown' });
  if (goalId) params.set('goalId', goalId);

  const response = await fetch(`${BASE_URL}/vault/export/obsidian?${params.toString()}`, {
    method: 'GET',
    credentials: 'include',
    headers: { Accept: 'application/json, text/markdown, text/plain' },
  });

  const rawText = await response.text();
  let parsed: unknown = null;
  try {
    parsed = rawText ? JSON.parse(rawText) : null;
  } catch {
    parsed = null;
  }

  if (!response.ok) {
    throw new DocVaultHttpError(
      response.status,
      extractErrorMessage(parsed, rawText, response.status, response.statusText),
    );
  }

  const defaultFilename = `GoalRoute-知识库-${dayjs().format('YYYY-MM-DD')}.md`;
  if (isRecord(parsed)) {
    const root = isRecord(parsed.data) ? parsed.data : parsed;
    const markdown = pickRawString(root, ['markdown', 'content', 'markdownContent', 'markdown_content', 'body']);
    const explicitMermaid = pickRawString(root, ['mermaidGantt', 'mermaid_gantt', 'mermaid', 'gantt']);
    const mermaidGantt = explicitMermaid || extractMermaidGanttBlock(markdown);
    const goalCount = pickNumber(root, ['goalCount', 'goal_count'], -1);
    const taskCount = pickNumber(root, ['taskCount', 'task_count'], -1);
    const skillCount = pickNumber(root, ['skillCount', 'skill_count'], -1);
    return {
      filename: pickString(root, ['filename', 'fileName', 'file_name'], defaultFilename),
      markdown,
      mermaidGantt,
      goalCount: goalCount >= 0 ? Math.round(goalCount) : undefined,
      taskCount: taskCount >= 0 ? Math.round(taskCount) : undefined,
      skillCount: skillCount >= 0 ? Math.round(skillCount) : undefined,
      generatedAt: pickString(root, ['generatedAt', 'generated_at']) || undefined,
    };
  }

  return {
    filename: parseContentDispositionFilename(response.headers.get('Content-Disposition'), defaultFilename),
    markdown: rawText,
    mermaidGantt: extractMermaidGanttBlock(rawText),
  };
}

export async function downloadObsidianZipVault(goalId?: string): Promise<ObsidianZipDownloadResult> {
  const params = new URLSearchParams({ format: 'zip' });
  if (goalId) params.set('goalId', goalId);

  const response = await fetch(`${BASE_URL}/vault/export/obsidian?${params.toString()}`, {
    method: 'GET',
    credentials: 'include',
    headers: { Accept: 'application/zip, application/octet-stream' },
  });

  if (!response.ok) {
    const rawText = await response.text().catch(() => '');
    let parsed: unknown = null;
    try {
      parsed = rawText ? JSON.parse(rawText) : null;
    } catch {
      parsed = null;
    }
    throw new DocVaultHttpError(
      response.status,
      extractErrorMessage(parsed, rawText, response.status, response.statusText),
    );
  }

  const blob = await response.blob();
  const fallbackName = `GoalRoute-Obsidian-Vault-${dayjs().format('YYYY-MM-DD')}.zip`;
  const filename = parseContentDispositionFilename(response.headers.get('Content-Disposition'), fallbackName);
  triggerBlobDownload(blob, filename);

  return {
    filename,
    sizeBytes: blob.size,
  };
}

// ---------------------------------------------------------------------------
// 4. Flomo 浮墨今日复盘推送：POST /api/v1/vault/flomo/push
// ---------------------------------------------------------------------------

export async function pushFlomoMemo(payload: FlomoPushRequest): Promise<FlomoPushResult> {
  const startedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const raw = await requestJson<unknown>('/vault/flomo/push', {
    method: 'POST',
    body: {
      webhookUrl: payload.webhookUrl.trim(),
      content: payload.content.trim(),
      tags: payload.tags,
    },
  });
  const elapsed = Math.max(
    1,
    Math.round((typeof performance !== 'undefined' ? performance.now() : Date.now()) - startedAt),
  );

  const root = isRecord(raw) && isRecord(raw.data) ? raw.data : isRecord(raw) ? raw : {};
  const ok = pickBoolean(root, ['ok', 'success'], true);
  const latencyMs = Math.max(1, Math.round(pickNumber(root, ['latencyMs', 'latency_ms'], elapsed)));
  const httpStatus = pickNumber(root, ['httpStatus', 'http_status', 'status'], 200);
  const message = pickString(
    root,
    ['message', 'detail', 'memo'],
    ok ? '今日复盘已成功写入你的 Flomo 灵感库' : 'Flomo 推送未成功，请核对 Webhook 地址',
  );

  return {
    ok,
    latencyMs,
    httpStatus: Math.round(httpStatus),
    message,
    pushedAt: new Date().toISOString(),
  };
}

// ---------------------------------------------------------------------------
// 5. 自动化蓝图：GET /api/v1/vault/automation-blueprints
// ---------------------------------------------------------------------------

interface BlueprintMeta {
  key: AutomationBlueprintKey;
  label: string;
  shortTitle: string;
  description: string;
  filenameHint: string;
  language: 'markdown' | 'json' | 'text';
  steps: string[];
  aliases: string[];
}

const BLUEPRINT_META_LIST: readonly BlueprintMeta[] = [
  {
    key: 'openclaw',
    label: 'OpenClaw Skill',
    shortTitle: 'OpenClaw 技能文件',
    description: '将 GoalRoute 排期、巡检与快捷捕获封装为标准 SKILL.md，放入技能目录即可由本地智能体直接调用。',
    filenameHint: 'SKILL.md',
    language: 'markdown',
    steps: [
      '在 OpenClaw 技能目录新建 `goalroute/SKILL.md` 并粘贴下方配置',
      '在环境变量中填入你的个人访问令牌即可开启安全调用',
    ],
    aliases: ['openclawSkillMd', 'openclaw_skill_md', 'openclaw', 'openclawSkill'],
  },
  {
    key: 'cherry_studio',
    label: 'Cherry Studio MCP',
    shortTitle: 'Cherry Studio MCP 接入',
    description: '一键接入国产桌面客户端 Cherry Studio，在对话中直接读取今日专注清单与受阻任务提案。',
    filenameHint: 'cherry-studio-mcp.json',
    language: 'json',
    steps: [
      '打开 Cherry Studio 设置中的 MCP 服务器页面，选择「从 JSON 导入」',
      '粘贴下方配置并将请求头中的令牌替换为你的个人访问令牌',
    ],
    aliases: ['cherryStudioMcpJson', 'cherry_studio_mcp_json', 'cherryStudio', 'cherry_studio', 'cherryStudioMcp'],
  },
  {
    key: 'n8n',
    label: 'n8n 自动化',
    shortTitle: 'n8n 定时与 Webhook 工作流',
    description: '在自托管 n8n 中导入完整节点蓝图，自动串联外部事件采集、每日复盘汇总与多通道提醒。',
    filenameHint: 'goalroute-n8n-workflow.json',
    language: 'json',
    steps: [
      '在 n8n 画布右上角点击「Import from JSON」粘贴下方蓝图',
      '按需调整触发时段与凭证参数后开启工作流',
    ],
    aliases: ['n8nWebhookJson', 'n8n_webhook_json', 'n8n', 'n8nWorkflowJson'],
  },
  {
    key: 'ios_shortcut',
    label: 'iOS 快捷指令',
    shortTitle: 'iPhone 语音与文字一键速记',
    description: '在 iPhone 锁屏或灵动岛呼出快捷指令，随时把灵感和进度秒速写入待确认暂存箱。',
    filenameHint: 'ios-shortcut-guide.txt',
    language: 'text',
    steps: [
      '在 iOS「快捷指令」新建指令，添加「听写文本」与「获取 URL 内容」动作',
      '按下方接口地址、请求头与 JSON 字段填入，即可一键投喂至 GoalRoute',
    ],
    aliases: ['iosShortcutGuide', 'ios_shortcut_guide', 'iosShortcut', 'ios_shortcut', 'iosShortcuts'],
  },
];

function stringifyBlueprintValue(value: unknown): string {
  if (typeof value === 'string') return value.trim();
  if (isRecord(value)) {
    const inner = pickRawString(value, ['code', 'content', 'snippet', 'markdown', 'json', 'guide', 'body']);
    if (inner) return inner.trim();
    return JSON.stringify(value, null, 2);
  }
  return '';
}

export function normalizeAutomationBlueprintsResponse(raw: unknown): AutomationBlueprintsResult {
  const root = isRecord(raw) && isRecord(raw.data) ? raw.data : isRecord(raw) ? raw : {};
  const fallbackOrigin =
    typeof window !== 'undefined' && window.location?.origin ? window.location.origin : 'http://localhost:8000';
  const origin = pickString(root, ['origin', 'baseUrl', 'base_url', 'host'], fallbackOrigin);

  const arraySource = Array.isArray(root.blueprints)
    ? root.blueprints
    : Array.isArray(root.items)
      ? root.items
      : null;

  const items: AutomationBlueprintItem[] = BLUEPRINT_META_LIST.map((meta) => {
    let matchedRecord: Record<string, unknown> | null = null;
    let code = '';

    for (const alias of meta.aliases) {
      if (alias in root && root[alias] !== undefined && root[alias] !== null) {
        if (isRecord(root[alias])) {
          matchedRecord = root[alias] as Record<string, unknown>;
        }
        const candidate = stringifyBlueprintValue(root[alias]);
        if (candidate) {
          code = candidate;
          break;
        }
      }
    }

    if (!code && arraySource) {
      const found = arraySource.find((entry) => {
        if (!isRecord(entry)) return false;
        const entryKey = pickString(entry, ['key', 'id', 'slug', 'type']).toLowerCase();
        return (
          entryKey === meta.key ||
          meta.aliases.some((alias) => alias.toLowerCase() === entryKey) ||
          (meta.key === 'openclaw' && entryKey.includes('openclaw')) ||
          (meta.key === 'cherry_studio' && entryKey.includes('cherry')) ||
          (meta.key === 'n8n' && entryKey.includes('n8n')) ||
          (meta.key === 'ios_shortcut' && entryKey.includes('ios'))
        );
      });
      if (found && isRecord(found)) {
        matchedRecord = found;
        code = stringifyBlueprintValue(found);
      }
    }

    const description = matchedRecord
      ? pickString(matchedRecord, ['description', 'summary'], meta.description)
      : meta.description;
    const stepsFromApi = matchedRecord ? pickStringArray(matchedRecord, ['steps', 'instructions']) : [];
    const filenameHint = matchedRecord
      ? pickString(matchedRecord, ['filenameHint', 'filename_hint', 'filename'], meta.filenameHint)
      : meta.filenameHint;

    return {
      key: meta.key,
      label: meta.label,
      shortTitle: meta.shortTitle,
      description,
      filenameHint,
      language: meta.language,
      steps: stepsFromApi.length > 0 ? stepsFromApi : meta.steps,
      code,
    };
  });

  return { origin, items };
}

export async function fetchAutomationBlueprints(): Promise<AutomationBlueprintsResult> {
  const raw = await requestJson<unknown>('/vault/automation-blueprints');
  return normalizeAutomationBlueprintsResponse(raw);
}
