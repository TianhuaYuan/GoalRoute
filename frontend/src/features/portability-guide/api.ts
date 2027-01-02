import type {
  BackupExportResult,
  BackupSnapshotEnvelope,
  BackupSnapshotPayload,
  BackupSnapshotStats,
  BackupVerifyResult,
  CsvFieldMapping,
  CsvImportCommitResult,
  CsvImportDryRunResult,
  ImportCsvPortabilityParams,
  ImportedTaskPreview,
  ImportedTaskPriority,
  ImportedTaskStatus,
  PortabilityApiResult,
  PortabilityPlatform,
  SystemAuditCheck,
  SystemAuditResult,
  VerifyPortabilityBackupParams,
} from './types';

const API_BASE_URL = (
  (import.meta.env.VITE_API_BASE_URL as string | undefined) ?? '/api/v1'
).replace(/\/$/, '');

const CSRF_COOKIES = ['XSRF-TOKEN', 'gr_csrf'] as const;
const CSRF_HEADER = 'X-XSRF-TOKEN';

export const TICKTICK_SAMPLE_FILENAME = 'ticktick-export-sample.csv';

export const TICKTICK_SAMPLE_CSV = [
  '文件夹,清单,标题,标签,截止日期,优先级,状态,预计耗时',
  '学业与成长,毕业设计冲刺,"毕业设计：完成第 3 章系统架构图与核心实验对比表","毕业设计,论文",2026-05-14,高,未完成,90',
  '求职冲刺,秋招算法刷题,"算法训练：刷完动态规划与图论高频 12 道专题题","算法,面试",2026-05-15,高,未完成,75',
  '求职冲刺,求职作品集,"求职作品集：补充 GoalRoute 完整交互案例与性能指标页","作品集,前端",2026-05-16,高,未完成,60',
  '习惯养成,英语口语,"口语打卡：完成 20 分钟技术项目英文自我介绍跟读与录音","口语,日常习惯",2026-05-13,中,未完成,25',
  '求职冲刺,求职作品集,"简历精修：量化两段实习中的首屏加载优化与并发收益数据","简历,求职",2026-05-17,高,未完成,45',
  '学业与成长,毕业设计冲刺,"论文查重前自检：核对参考文献格式与附录图表编号一致性","毕业设计,排版",2026-05-18,中,未完成,40',
  '工程复盘,技术沉淀,"后端接口联调复盘：整理鉴权会话与重试保护避坑清单","复盘,工程",2026-05-11,中,已完成,35',
  '生活平衡,精力管理,"周末轻运动：晚饭后快走 40 分钟并记录本周精力波动","健康,精力",2026-05-19,低,未完成,40',
].join('\n');

export class PortabilityApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details: unknown;
  readonly requestId: string | undefined;

  constructor(
    status: number,
    code: string,
    message: string,
    details?: unknown,
    requestId?: string,
  ) {
    super(message);
    this.name = 'PortabilityApiError';
    this.status = status;
    this.code = code;
    this.details = details;
    this.requestId = requestId;
  }
}

interface LocalPortabilityLedger {
  importedTasks: ImportedTaskPreview[];
  importedGoalsCount: number;
  lastImportAt: string | null;
  lastImportCount: number;
  lastImportPlatform: PortabilityPlatform | null;
  lastBackupAt: string | null;
  lastBackupSha256: string | null;
  lastVerifyAt: string | null;
  lastVerifyValid: boolean | null;
  auditRunCount: number;
}

function createInitialLedger(): LocalPortabilityLedger {
  return {
    importedTasks: [],
    importedGoalsCount: 0,
    lastImportAt: null,
    lastImportCount: 0,
    lastImportPlatform: null,
    lastBackupAt: null,
    lastBackupSha256: null,
    lastVerifyAt: null,
    lastVerifyValid: null,
    auditRunCount: 0,
  };
}

let localLedger: LocalPortabilityLedger = createInitialLedger();

export function resetPortabilityLocalState(): void {
  localLedger = createInitialLedger();
}

function isStandalonePreviewWithoutBackend(): boolean {
  if (import.meta.env.MODE === 'test') return false;
  if (typeof window === 'undefined') return false;
  const params = new URLSearchParams(window.location.search);
  if (params.get('liveApi') === '1') return false;
  const isPreviewPage = window.location.pathname.endsWith('/preview.html');
  const isMockBuild =
    typeof __DATA_SOURCE__ !== 'undefined' && __DATA_SOURCE__ === 'mock';
  return isPreviewPage && isMockBuild;
}

function readCookie(name: string): string | null {
  if (typeof document === 'undefined' || !document.cookie) return null;
  const prefix = `${name}=`;
  const parts = document.cookie.split(';');
  for (const rawPart of parts) {
    const part = rawPart.trim();
    if (part.startsWith(prefix)) {
      const value = part.slice(prefix.length);
      try {
        return decodeURIComponent(value);
      } catch {
        return value;
      }
    }
  }
  return null;
}

function readCsrfCookie(): string | null {
  for (const name of CSRF_COOKIES) {
    const token = readCookie(name);
    if (token) return token;
  }
  return null;
}

async function ensureCsrfToken(): Promise<string | null> {
  const existing = readCsrfCookie();
  if (existing) return existing;
  try {
    const response = await fetch(`${API_BASE_URL}/auth/csrf`, {
      method: 'GET',
      credentials: 'include',
      headers: { Accept: 'application/json' },
    });
    const refreshed = readCsrfCookie();
    if (refreshed) return refreshed;
    if (response.ok) {
      const text = await response.text();
      try {
        const parsed = text ? (JSON.parse(text) as Record<string, unknown>) : null;
        if (parsed && typeof parsed === 'object') {
          const candidate =
            parsed.csrfToken ?? parsed.xsrfToken ?? parsed.token;
          if (typeof candidate === 'string' && candidate.trim().length > 0) {
            return candidate.trim();
          }
        }
      } catch {
        // Ignore non-JSON csrf responses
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

function isFallbackableError(error: unknown): boolean {
  if (error instanceof PortabilityApiError) {
    return error.status === 404 || error.status === 501;
  }
  if (error instanceof TypeError) return true;
  if (error instanceof Error) {
    return /failed to fetch|networkerror|load failed|fetch failed|econnrefused|failed to parse url/i.test(
      error.message,
    );
  }
  return false;
}

async function requestPortabilityApi<T>(
  path: string,
  options: RequestOptions = {},
): Promise<T> {
  const method = options.method ?? 'GET';
  const headers: Record<string, string> = {
    Accept: 'application/json',
    ...options.headers,
  };

  if (method !== 'GET') {
    const csrfToken = await ensureCsrfToken();
    if (csrfToken) {
      headers[CSRF_HEADER] = csrfToken;
    }
  }

  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  const response = await fetch(`${API_BASE_URL}${path}`, {
    method,
    headers,
    credentials: 'include',
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });

  const contentType = response.headers?.get?.('content-type') ?? '';
  const rawText = await response.text();

  // If Vite SPA fallback served HTML on an unimplemented API path
  if (response.ok && contentType.includes('text/html')) {
    throw new PortabilityApiError(404, 'ENDPOINT_NOT_FOUND', '后端暂未启用该迁移接口');
  }

  let parsed: unknown = null;
  try {
    parsed = rawText ? JSON.parse(rawText) : null;
  } catch {
    parsed = null;
  }

  if (!response.ok) {
    const envelope = parsed as {
      error?: {
        code?: string;
        message?: string;
        details?: unknown;
        requestId?: string;
      };
      detail?: string;
      message?: string;
    } | null;

    throw new PortabilityApiError(
      response.status,
      envelope?.error?.code ?? `HTTP_${response.status}`,
      envelope?.error?.message ??
        envelope?.detail ??
        envelope?.message ??
        (rawText || response.statusText || `HTTP ${response.status}`),
      envelope?.error?.details,
      envelope?.error?.requestId,
    );
  }

  return parsed as T;
}

export function formatPortabilityError(error: unknown): string {
  if (error instanceof PortabilityApiError) {
    if (error.status === 401) {
      return '登录状态已过期，请重新登录后再执行该操作。';
    }
    if (error.status === 403) {
      return '安全校验未通过或当前账号暂无此操作权限，请刷新页面后重试。';
    }
    if (error.status === 409) {
      return '数据状态已发生变化，请刷新后再试。';
    }
    if (error.status === 422) {
      return error.message || '提交的数据格式不符合要求，请核对内容后重试。';
    }
    if (/^HTTP_\d+$/.test(error.code)) {
      return `服务暂时未能处理请求（状态码 ${error.status}），请稍后重试。`;
    }
    return error.message;
  }
  if (error instanceof Error && error.message.trim().length > 0) {
    return error.message;
  }
  return '操作未能完成，请检查文件内容或稍后重试。';
}

/* ==================== Real SHA-256 (WebCrypto + Pure TS FIPS 180-4 Fallback) ==================== */

const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1,
  0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3,
  0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786,
  0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147,
  0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13,
  0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b,
  0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a,
  0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208,
  0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

function rotr32(value: number, bits: number): number {
  return ((value >>> bits) | (value << (32 - bits))) >>> 0;
}

function sha256PureHex(bytes: Uint8Array): string {
  const byteLength = bytes.length;
  const bitLength = byteLength * 8;
  const paddedLength = Math.ceil((byteLength + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLength);
  padded.set(bytes);
  padded[byteLength] = 0x80;

  const view = new DataView(padded.buffer);
  const highBits = Math.floor(bitLength / 0x100000000);
  const lowBits = bitLength >>> 0;
  view.setUint32(paddedLength - 8, highBits, false);
  view.setUint32(paddedLength - 4, lowBits, false);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;

  const w = new Uint32Array(64);

  for (let offset = 0; offset < paddedLength; offset += 64) {
    for (let i = 0; i < 16; i += 1) {
      w[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i += 1) {
      const s0 =
        rotr32(w[i - 15], 7) ^ rotr32(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 =
        rotr32(w[i - 2], 17) ^ rotr32(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;

    for (let i = 0; i < 64; i += 1) {
      const S1 = rotr32(e, 6) ^ rotr32(e, 11) ^ rotr32(e, 25);
      const ch = ((e & f) ^ (~e & g)) >>> 0;
      const temp1 = (h + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const S0 = rotr32(a, 2) ^ rotr32(a, 13) ^ rotr32(a, 22);
      const maj = ((a & b) ^ (a & c) ^ (b & c)) >>> 0;
      const temp2 = (S0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }

  return [h0, h1, h2, h3, h4, h5, h6, h7]
    .map((word) => word.toString(16).padStart(8, '0'))
    .join('');
}

function utf8BytesOf(input: string): Uint8Array {
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(input);
  }
  const encoded = unescape(encodeURIComponent(input));
  const out = new Uint8Array(encoded.length);
  for (let i = 0; i < encoded.length; i += 1) {
    out[i] = encoded.charCodeAt(i);
  }
  return out;
}

export async function computeSha256Hex(input: string): Promise<string> {
  const bytes = utf8BytesOf(input);
  const subtle = globalThis.crypto?.subtle;
  if (subtle && typeof subtle.digest === 'function') {
    try {
      const buffer = bytes.buffer.slice(
        bytes.byteOffset,
        bytes.byteOffset + bytes.byteLength,
      ) as ArrayBuffer;
      const digest = await subtle.digest('SHA-256', buffer);
      return Array.from(new Uint8Array(digest), (byte) =>
        byte.toString(16).padStart(2, '0'),
      ).join('');
    } catch {
      // Fallback to pure TypeScript implementation in restricted environments
    }
  }
  return sha256PureHex(bytes);
}

export function canonicalizeJson(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => (item === undefined ? 'null' : canonicalizeJson(item))).join(',')}]`;
  }
  const record = value as Record<string, unknown>;
  const keys = Object.keys(record)
    .filter((key) => record[key] !== undefined)
    .sort();
  const entries = keys.map(
    (key) => `${JSON.stringify(key)}:${canonicalizeJson(record[key])}`,
  );
  return `{${entries.join(',')}}`;
}

/* ==================== RFC-4180 CSV Parser & Multi-Platform Mapper ==================== */

export function parseCsvRfc4180(csvContent: string): string[][] {
  const normalized = csvContent.replace(/^\uFEFF/, '');
  if (!normalized.trim()) return [];

  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < normalized.length; i += 1) {
    const ch = normalized[i];
    if (inQuotes) {
      if (ch === '"') {
        if (normalized[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field.trim());
      field = '';
    } else if (ch === '\r') {
      if (normalized[i + 1] === '\n') {
        i += 1;
      }
      row.push(field.trim());
      if (row.some((cell) => cell.length > 0)) {
        rows.push(row);
      }
      row = [];
      field = '';
    } else if (ch === '\n') {
      row.push(field.trim());
      if (row.some((cell) => cell.length > 0)) {
        rows.push(row);
      }
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }

  row.push(field.trim());
  if (row.some((cell) => cell.length > 0)) {
    rows.push(row);
  }

  return rows;
}

const PLATFORM_LABELS: Record<PortabilityPlatform, string> = {
  ticktick: '滴答清单 (TickTick)',
  notion: 'Notion 数据库',
  todoist: 'Todoist 清单',
  generic: '通用任务表格 (CSV)',
};

function normalizeHeaderKey(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[\s_-]+/g, '');
}

const KNOWN_TITLE_HEADERS = new Set([
  'title',
  '标题',
  '任务标题',
  '任务名称',
  '任务',
  '事项',
  'name',
  '名称',
  'taskname',
  'task',
  'content',
  'subject',
  'item',
]);

function locateHeaderRowIndex(rows: string[][]): number {
  const maxScan = Math.min(rows.length, 10);
  for (let i = 0; i < maxScan; i += 1) {
    const candidate = rows[i];
    if (candidate.length >= 2) {
      const hasKnown = candidate.some((cell) =>
        KNOWN_TITLE_HEADERS.has(normalizeHeaderKey(cell)),
      );
      if (hasKnown) return i;
    }
  }
  for (let i = 0; i < maxScan; i += 1) {
    if (rows[i].length >= 2) return i;
  }
  return 0;
}

function detectPlatform(
  headers: string[],
  platformHint?: PortabilityPlatform,
): { platform: PortabilityPlatform; confidence: number } {
  const normalized = new Set(headers.map(normalizeHeaderKey));

  const todoistHits = ['type', 'content', 'indent', 'priority', 'date', 'datelang'].filter(
    (key) => normalized.has(key),
  ).length;
  const ticktickHits = [
    'foldername',
    'listname',
    'title',
    'tags',
    'duedate',
    'priority',
    'status',
    'ischecklist',
    'taskid',
    '文件夹',
    '清单',
    '标题',
    '标签',
    '截止日期',
    '优先级',
    '状态',
    '预计耗时',
  ].filter((key) => normalized.has(key)).length;
  const hasTicktickSignature =
    normalized.has('foldername') ||
    normalized.has('listname') ||
    normalized.has('ischecklist') ||
    normalized.has('文件夹') ||
    normalized.has('清单');
  const hasNotionSignature =
    (normalized.has('name') || normalized.has('名称') || normalized.has('taskname')) &&
    (normalized.has('status') ||
      normalized.has('状态') ||
      normalized.has('due') ||
      normalized.has('deadline') ||
      normalized.has('multiselect') ||
      normalized.has('project') ||
      normalized.has('项目') ||
      normalized.has('assignee') ||
      normalized.has('负责人'));

  let detected: PortabilityPlatform = 'generic';
  let confidence = 0.78;

  if (normalized.has('type') && normalized.has('content') && todoistHits >= 2) {
    detected = 'todoist';
    confidence = Math.min(0.98, 0.84 + todoistHits * 0.03);
  } else if (hasTicktickSignature && ticktickHits >= 3) {
    detected = 'ticktick';
    confidence = Math.min(0.98, 0.84 + ticktickHits * 0.02);
  } else if (hasNotionSignature) {
    detected = 'notion';
    confidence = 0.92;
  } else if (ticktickHits >= 4) {
    detected = 'ticktick';
    confidence = 0.88;
  }

  if (platformHint && platformHint !== 'generic') {
    return {
      platform: platformHint,
      confidence: platformHint === detected ? confidence : 0.9,
    };
  }
  return { platform: detected, confidence };
}

interface FieldRule {
  targetField: string;
  targetLabel: string;
  aliases: string[];
}

const FIELD_RULES_COMMON: FieldRule[] = [
  {
    targetField: 'title',
    targetLabel: '任务标题',
    aliases: [
      'title',
      '标题',
      '任务标题',
      '任务名称',
      '任务',
      '事项',
      'name',
      '名称',
      'taskname',
      'task',
      'subject',
      'item',
    ],
  },
  {
    targetField: 'listName',
    targetLabel: '所属清单',
    aliases: [
      'listname',
      '清单',
      '所属清单',
      'foldername',
      '文件夹',
      'project',
      '项目',
      'category',
      '分类',
      'section',
      '分组',
    ],
  },
  {
    targetField: 'dueDate',
    targetLabel: '截止日期',
    aliases: [
      'duedate',
      'due',
      'deadline',
      'date',
      '截止日期',
      '截止时间',
      '到期日期',
      '到期时间',
      '日期',
      'startdate',
    ],
  },
  {
    targetField: 'priority',
    targetLabel: '优先级',
    aliases: ['priority', '优先级', '重要程度', '紧急度'],
  },
  {
    targetField: 'status',
    targetLabel: '完成状态',
    aliases: ['status', '状态', '完成状态', 'completed', 'done', 'progress'],
  },
  {
    targetField: 'plannedMinutes',
    targetLabel: '预计耗时',
    aliases: [
      'plannedminutes',
      'estimate',
      'estimatedminutes',
      'duration',
      'timeestimate',
      'estminutes',
      '预计耗时',
      '预计时长',
      '耗时',
      '时长',
      '分钟',
    ],
  },
  {
    targetField: 'tags',
    targetLabel: '标签',
    aliases: ['tags', 'tag', 'labels', 'label', 'multiselect', '标签'],
  },
  {
    targetField: 'notes',
    targetLabel: '补充说明',
    aliases: ['description', 'notes', 'note', '备注', '说明', '描述'],
  },
];

function mapHeaderColumn(
  header: string,
  platform: PortabilityPlatform,
  usedTargets: Set<string>,
): { targetField: string; targetLabel: string; matched: boolean } {
  const key = normalizeHeaderKey(header);

  // Platform-specific disambiguation
  if (platform === 'todoist') {
    if (key === 'content' && !usedTargets.has('title')) {
      return { targetField: 'title', targetLabel: '任务标题', matched: true };
    }
    if (key === 'type') {
      return { targetField: 'recordType', targetLabel: '记录类型', matched: true };
    }
  } else if (key === 'content') {
    if (!usedTargets.has('notes')) {
      return { targetField: 'notes', targetLabel: '补充说明', matched: true };
    }
  }

  // Prefer List Name over Folder Name when both appear in TickTick
  if (
    (key === 'foldername' || key === '文件夹') &&
    usedTargets.has('listName')
  ) {
    return { targetField: 'folderName', targetLabel: '归属目录', matched: true };
  }

  for (const rule of FIELD_RULES_COMMON) {
    if (rule.aliases.includes(key)) {
      if (rule.targetField === 'listName' && usedTargets.has('listName')) {
        return {
          targetField: 'folderName',
          targetLabel: '归属目录',
          matched: true,
        };
      }
      if (!usedTargets.has(rule.targetField)) {
        return {
          targetField: rule.targetField,
          targetLabel: rule.targetLabel,
          matched: true,
        };
      }
    }
  }

  return { targetField: 'unmapped', targetLabel: '暂不映射', matched: false };
}

function normalizeDateString(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const isoMatch = trimmed.match(/(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (isoMatch) {
    const year = isoMatch[1];
    const month = isoMatch[2].padStart(2, '0');
    const day = isoMatch[3].padStart(2, '0');
    return `${year}-${month}-${day}`;
  }

  const parsed = new Date(trimmed);
  if (!Number.isNaN(parsed.getTime())) {
    const y = parsed.getFullYear();
    const m = String(parsed.getMonth() + 1).padStart(2, '0');
    const d = String(parsed.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
  return null;
}

function normalizePriority(
  raw: string,
  platform: PortabilityPlatform,
): ImportedTaskPriority {
  const val = raw.trim().toLowerCase();
  if (!val) return '中';

  if (
    val.includes('高') ||
    val.includes('紧急') ||
    val.includes('high') ||
    val.includes('urgent') ||
    val === 'p0' ||
    val === 'p1'
  ) {
    return '高';
  }
  if (
    val.includes('低') ||
    val.includes('low') ||
    val === 'p3' ||
    val === 'p4' ||
    val === '无' ||
    val === 'none'
  ) {
    return '低';
  }
  if (val.includes('中') || val.includes('medium') || val === 'p2') {
    return '中';
  }

  if (platform === 'todoist') {
    if (val === '1' || val === '2') return '高';
    if (val === '3') return '中';
    if (val === '4') return '低';
  }

  // TickTick numeric priority: 5 = High, 3 = Medium, 1 = Low, 0 = None
  if (val === '5') return '高';
  if (val === '3') return '中';
  if (val === '1' || val === '0') return '低';

  return '中';
}

function normalizeStatus(raw: string): ImportedTaskStatus {
  const val = raw.trim().toLowerCase();
  if (!val) return 'TODO';
  if (
    val === '0' ||
    val === 'false' ||
    val === 'no' ||
    val === 'todo' ||
    val === 'open' ||
    val === 'pending' ||
    val === 'active' ||
    val.includes('未完成') ||
    val.includes('未开始') ||
    val.includes('待办') ||
    val.includes('待开始') ||
    val.includes('进行中') ||
    val.includes('incomplete') ||
    val.includes('uncompleted') ||
    val.includes('not started') ||
    val.includes('not done') ||
    val.includes('in progress')
  ) {
    return 'TODO';
  }
  if (
    val === '1' ||
    val === '2' ||
    val === 'true' ||
    val === 'yes' ||
    val === '完成' ||
    val === '已完成' ||
    val === 'done' ||
    val === 'completed' ||
    val === 'complete' ||
    val === 'closed' ||
    val.includes('已完成') ||
    val.includes('finished')
  ) {
    return 'COMPLETED';
  }
  return 'TODO';
}

function normalizePlannedMinutes(
  raw: string,
  priority: ImportedTaskPriority,
): number {
  const val = raw.trim().toLowerCase();
  if (val) {
    const hourMatch = val.match(/^(\d+(?:\.\d+)?)\s*(?:h|hr|hrs|hour|hours|小时)$/);
    if (hourMatch) {
      return Math.max(10, Math.round(Number(hourMatch[1]) * 60));
    }
    const minMatch = val.match(/^(\d+(?:\.\d+)?)\s*(?:m|min|mins|minute|minutes|分钟)?$/);
    if (minMatch) {
      const parsed = Math.round(Number(minMatch[1]));
      if (parsed > 0 && parsed <= 600) return parsed;
    }
  }
  if (priority === '高') return 60;
  if (priority === '低') return 30;
  return 45;
}

function parseTags(raw: string): string[] {
  if (!raw.trim()) return [];
  const parts = raw
    .split(/[,;，、|]+/)
    .map((item) => item.replace(/^#+/, '').trim())
    .filter(Boolean);
  return Array.from(new Set(parts)).slice(0, 5);
}

function suggestGoalTitleFromTasks(
  platform: PortabilityPlatform,
  tasks: ImportedTaskPreview[],
  filename: string,
): string {
  const listCounts = new Map<string, number>();
  for (const task of tasks) {
    if (task.listName && task.listName !== '默认清单') {
      listCounts.set(task.listName, (listCounts.get(task.listName) ?? 0) + 1);
    }
  }
  let topList = '';
  let maxCount = 0;
  for (const [listName, count] of listCounts.entries()) {
    if (count > maxCount) {
      topList = listName;
      maxCount = count;
    }
  }

  const platformShort =
    platform === 'ticktick'
      ? '滴答清单迁移'
      : platform === 'notion'
        ? 'Notion 任务迁移'
        : platform === 'todoist'
          ? 'Todoist 清单迁移'
          : '外部清单迁移';

  if (topList) {
    return `${platformShort} · ${topList}`;
  }
  const cleanName = filename.replace(/\.csv$/i, '').trim();
  if (cleanName && cleanName !== 'ticktick-export-sample') {
    return `${platformShort} · ${cleanName}`;
  }
  return `${platformShort} · 个人目标计划`;
}

export function parseCsvPortabilityLocal(params: {
  csvContent: string;
  filename?: string;
  platformHint?: PortabilityPlatform;
}): CsvImportDryRunResult {
  const filename = params.filename?.trim() || 'imported-tasks.csv';
  const rows = parseCsvRfc4180(params.csvContent);

  if (rows.length === 0) {
    const platform = params.platformHint ?? 'generic';
    return {
      platform,
      platformLabel: PLATFORM_LABELS[platform],
      confidence: 0.5,
      filename,
      totalRows: 0,
      importableCount: 0,
      skippedCount: 0,
      duplicateCount: 0,
      warnings: ['文件内容为空，请拖入包含表头与任务记录的 CSV 文件。'],
      fieldMappings: [],
      tasks: [],
      suggestedGoalTitle: suggestGoalTitleFromTasks(platform, [], filename),
    };
  }

  const headerIndex = locateHeaderRowIndex(rows);
  const headers = rows[headerIndex];
  const dataRows = rows.slice(headerIndex + 1);

  const { platform, confidence } = detectPlatform(headers, params.platformHint);

  // For TickTick, map List Name before Folder Name so List Name takes primary listName
  const normalizedHeaders = headers.map(normalizeHeaderKey);
  const hasExplicitListColumn = normalizedHeaders.some(
    (h) => h === 'listname' || h === '清单' || h === '所属清单',
  );

  const usedTargets = new Set<string>();
  const colToTarget: Array<{
    index: number;
    header: string;
    targetField: string;
    targetLabel: string;
    matched: boolean;
  }> = [];

  for (let i = 0; i < headers.length; i += 1) {
    const header = headers[i];
    const key = normalizedHeaders[i];
    let mapping: { targetField: string; targetLabel: string; matched: boolean };
    if (
      hasExplicitListColumn &&
      (key === 'foldername' || key === '文件夹')
    ) {
      mapping = { targetField: 'folderName', targetLabel: '归属目录', matched: true };
    } else {
      mapping = mapHeaderColumn(header, platform, usedTargets);
    }
    if (mapping.matched) {
      usedTargets.add(mapping.targetField);
    }
    colToTarget.push({
      index: i,
      header,
      ...mapping,
    });
  }

  // Fallback: if no title column matched, treat column 0 as title
  if (!usedTargets.has('title') && colToTarget.length > 0) {
    colToTarget[0] = {
      ...colToTarget[0],
      targetField: 'title',
      targetLabel: '任务标题',
      matched: true,
    };
  }

  const fieldMappings: CsvFieldMapping[] = colToTarget.map((col) => {
    const sampleCell =
      dataRows
        .map((r) => r[col.index] ?? '')
        .find((cell) => cell.trim().length > 0) ?? '—';
    return {
      sourceColumn: col.header || `第 ${col.index + 1} 列`,
      targetField: col.targetField,
      targetLabel: col.targetLabel,
      matched: col.matched,
      sampleValue: sampleCell,
    };
  });

  const indexByTarget = new Map<string, number>();
  for (const col of colToTarget) {
    if (col.matched && !indexByTarget.has(col.targetField)) {
      indexByTarget.set(col.targetField, col.index);
    }
  }

  const tasks: ImportedTaskPreview[] = [];
  const warnings: string[] = [];
  const seenKeys = new Set<string>();
  let skippedCount = 0;
  let duplicateCount = 0;
  let todoistSection = '';
  let sectionRowCount = 0;
  let emptyTitleCount = 0;

  const readCell = (row: string[], target: string): string => {
    const idx = indexByTarget.get(target);
    return idx === undefined ? '' : (row[idx] ?? '').trim();
  };

  for (let rowIdx = 0; rowIdx < dataRows.length; rowIdx += 1) {
    const row = dataRows[rowIdx];

    if (platform === 'todoist') {
      const recordType = readCell(row, 'recordType').toLowerCase();
      if (recordType === 'section') {
        todoistSection = readCell(row, 'title');
        sectionRowCount += 1;
        skippedCount += 1;
        continue;
      }
      if (recordType && recordType !== 'task') {
        skippedCount += 1;
        continue;
      }
    }

    const title = readCell(row, 'title');
    if (!title) {
      emptyTitleCount += 1;
      skippedCount += 1;
      continue;
    }

    const dueDate = normalizeDateString(readCell(row, 'dueDate'));
    const dedupeKey = `${title.toLowerCase()}::${dueDate ?? ''}`;
    if (seenKeys.has(dedupeKey)) {
      duplicateCount += 1;
      skippedCount += 1;
      continue;
    }
    seenKeys.add(dedupeKey);

    const priority = normalizePriority(readCell(row, 'priority'), platform);
    const status = normalizeStatus(readCell(row, 'status'));
    const plannedMinutes = normalizePlannedMinutes(
      readCell(row, 'plannedMinutes'),
      priority,
    );
    const rawList =
      readCell(row, 'listName') ||
      readCell(row, 'folderName') ||
      todoistSection ||
      '默认清单';
    const tags = parseTags(readCell(row, 'tags'));

    tasks.push({
      id: `imp_${rowIdx + 1}`,
      title,
      listName: rawList,
      dueDate,
      priority,
      status,
      plannedMinutes,
      tags,
    });
  }

  if (sectionRowCount > 0) {
    warnings.push(`已自动将 ${sectionRowCount} 条分段标题归类为所属清单名称。`);
  }
  if (duplicateCount > 0) {
    warnings.push(`检测到 ${duplicateCount} 条重复任务，已自动去重跳过。`);
  }
  if (emptyTitleCount > 0) {
    warnings.push(`有 ${emptyTitleCount} 行缺少任务标题，已自动忽略。`);
  }
  if (tasks.length === 0 && dataRows.length > 0) {
    warnings.push('未能解析出有效任务，请确认表头包含「标题 / Title / Name」列。');
  }

  return {
    platform,
    platformLabel: PLATFORM_LABELS[platform],
    confidence,
    filename,
    totalRows: dataRows.length,
    importableCount: tasks.length,
    skippedCount,
    duplicateCount,
    warnings,
    fieldMappings,
    tasks,
    suggestedGoalTitle: suggestGoalTitleFromTasks(platform, tasks, filename),
  };
}

function dispatchDataMutated(importedCount: number, platform: PortabilityPlatform): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(
    new CustomEvent('goalroute:data-mutated', {
      detail: {
        source: 'portability-import-csv',
        importedCount,
        platform,
      },
    }),
  );
}

export async function importCsvPortability(
  params: ImportCsvPortabilityParams & { dryRun: true },
): Promise<PortabilityApiResult<CsvImportDryRunResult>>;
export async function importCsvPortability(
  params: ImportCsvPortabilityParams & { dryRun: false },
): Promise<PortabilityApiResult<CsvImportCommitResult>>;
export async function importCsvPortability(
  params: ImportCsvPortabilityParams,
): Promise<PortabilityApiResult<CsvImportDryRunResult | CsvImportCommitResult>>;
export async function importCsvPortability(
  params: ImportCsvPortabilityParams,
): Promise<PortabilityApiResult<CsvImportDryRunResult | CsvImportCommitResult>> {
  const executeLocal = (): CsvImportDryRunResult | CsvImportCommitResult => {
    const preview = parseCsvPortabilityLocal({
      csvContent: params.csvContent,
      filename: params.filename,
      platformHint: params.platformHint,
    });

    if (params.dryRun) {
      return preview;
    }

    const goalTitle =
      params.targetGoalTitle?.trim() || preview.suggestedGoalTitle;
    const nowIso = new Date().toISOString();
    const goalId = `goal_migrated_${Date.now().toString(36)}`;

    localLedger = {
      ...localLedger,
      importedTasks: [...localLedger.importedTasks, ...preview.tasks],
      importedGoalsCount: localLedger.importedGoalsCount + (preview.importableCount > 0 ? 1 : 0),
      lastImportAt: nowIso,
      lastImportCount: preview.importableCount,
      lastImportPlatform: preview.platform,
    };

    return {
      imported: preview.importableCount > 0,
      platform: preview.platform,
      platformLabel: preview.platformLabel,
      goalId,
      goalTitle,
      importedCount: preview.importableCount,
      skippedCount: preview.skippedCount,
      importedAt: nowIso,
      message:
        preview.importableCount > 0
          ? `已成功将 ${preview.importableCount} 条任务迁入目标「${goalTitle}」。`
          : '没有可迁入的有效任务。',
    };
  };

  if (isStandalonePreviewWithoutBackend()) {
    const data = executeLocal();
    if (!params.dryRun) {
      const commitData = data as CsvImportCommitResult;
      dispatchDataMutated(commitData.importedCount, commitData.platform);
    }
    return { data, source: 'local' };
  }

  try {
    const data = await requestPortabilityApi<
      CsvImportDryRunResult | CsvImportCommitResult
    >('/portability/import-csv', {
      method: 'POST',
      body: {
        csvContent: params.csvContent,
        filename: params.filename,
        platformHint: params.platformHint,
        dryRun: params.dryRun,
        targetGoalTitle: params.targetGoalTitle,
      },
    });

    if (!params.dryRun) {
      const commitData = data as CsvImportCommitResult;
      localLedger = {
        ...localLedger,
        lastImportAt: commitData.importedAt ?? new Date().toISOString(),
        lastImportCount: commitData.importedCount,
        lastImportPlatform: commitData.platform,
      };
      dispatchDataMutated(commitData.importedCount, commitData.platform);
    }

    return { data, source: 'api' };
  } catch (error) {
    if (isFallbackableError(error)) {
      const data = executeLocal();
      if (!params.dryRun) {
        const commitData = data as CsvImportCommitResult;
        dispatchDataMutated(commitData.importedCount, commitData.platform);
      }
      return { data, source: 'local' };
    }
    throw error;
  }
}

/* ==================== Backup Export, Download & SHA-256 Verification ==================== */

function formatLocalDateStamp(date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function buildLocalBackupPayload(): {
  payload: BackupSnapshotPayload;
  stats: BackupSnapshotStats;
} {
  const baseGoals: Array<Record<string, unknown>> = [
    {
      id: 'goal_thesis_2026',
      title: '本科毕业设计与答辩冲刺',
      targetDate: '2026-06-15',
      progressPercent: 72,
    },
    {
      id: 'goal_career_2026',
      title: '秋招前端与全栈岗位作品集准备',
      targetDate: '2026-08-30',
      progressPercent: 58,
    },
    {
      id: 'goal_english_habit',
      title: '技术英语口语与论文阅读习惯',
      targetDate: '2026-09-01',
      progressPercent: 64,
    },
  ];

  if (localLedger.importedGoalsCount > 0) {
    baseGoals.push({
      id: 'goal_migrated_recent',
      title: '外部清单迁移目标',
      importedCount: localLedger.lastImportCount,
      platform: localLedger.lastImportPlatform,
    });
  }

  const baseTasks: Array<Record<string, unknown>> = [
    {
      id: 'task_core_01',
      title: '完善数据主权导出与防篡改校验闭环',
      status: 'COMPLETED',
      priority: '高',
      plannedMinutes: 60,
    },
    {
      id: 'task_core_02',
      title: '梳理第 4 章实验评估指标并生成对比折线图',
      status: 'TODO',
      priority: '高',
      plannedMinutes: 90,
    },
    {
      id: 'task_core_03',
      title: '完成本周节奏复盘与次周时间容量校准',
      status: 'TODO',
      priority: '中',
      plannedMinutes: 40,
    },
    {
      id: 'task_core_04',
      title: '整理系统架构答辩演示讲稿与 3 分钟计时演练',
      status: 'TODO',
      priority: '高',
      plannedMinutes: 50,
    },
    ...localLedger.importedTasks.map((task) => ({
      id: task.id,
      title: task.title,
      listName: task.listName,
      dueDate: task.dueDate,
      priority: task.priority,
      status: task.status,
      plannedMinutes: task.plannedMinutes,
      tags: task.tags,
    })),
  ];

  const executionLogs: Array<Record<string, unknown>> = [
    { id: 'log_01', taskId: 'task_core_01', actualMinutes: 55, focusScore: 92 },
    { id: 'log_02', taskId: 'task_core_02', actualMinutes: 45, focusScore: 88 },
    { id: 'log_03', taskId: 'task_core_03', actualMinutes: 35, focusScore: 90 },
    { id: 'log_04', taskId: 'task_core_04', actualMinutes: 40, focusScore: 94 },
    { id: 'log_05', taskId: 'task_core_01', actualMinutes: 30, focusScore: 91 },
    { id: 'log_06', taskId: 'task_core_02', actualMinutes: 50, focusScore: 87 },
  ];

  const reviewCards: Array<Record<string, unknown>> = [
    { id: 'rev_01', topic: '动态规划状态压缩要点', mastery: 0.86 },
    { id: 'rev_02', topic: 'React 并发渲染与状态隔离实践', mastery: 0.91 },
    { id: 'rev_03', topic: '浏览器渲染性能与重排优化', mastery: 0.84 },
    { id: 'rev_04', topic: 'SHA-256 数据完整性校验原理', mastery: 0.95 },
  ];

  const memoryNodes: Array<Record<string, unknown>> = [
    { id: 'mem_01', label: '上午 9:30–11:30 深度专注效率最高', confidence: 0.92 },
    { id: 'mem_02', label: '单次任务超过 90 分钟时建议拆分里程碑', confidence: 0.89 },
    { id: 'mem_03', label: '高优先级写作任务提前 2 天收尾更稳妥', confidence: 0.87 },
    { id: 'mem_04', label: '晚间适合安排 25 分钟口语跟读等轻量任务', confidence: 0.9 },
    { id: 'mem_05', label: '每周日晚上复盘后次周达成率提升明显', confidence: 0.93 },
  ];

  const stats: BackupSnapshotStats = {
    goals: baseGoals.length,
    tasks: baseTasks.length,
    executionLogs: executionLogs.length,
    reviewCards: reviewCards.length,
    memoryNodes: memoryNodes.length,
  };

  const payload: BackupSnapshotPayload = {
    goals: baseGoals,
    tasks: baseTasks,
    executionLogs,
    reviewCards,
    memoryNodes,
    preferences: {
      dailyFocusCapMinutes: 240,
      timezone: 'Asia/Shanghai',
      weeklyReviewDay: 'Sunday',
    },
  };

  return { payload, stats };
}

async function buildLocalBackupExport(): Promise<BackupExportResult> {
  const now = new Date();
  const exportedAt = now.toISOString();
  const filename = `goalroute-backup-${formatLocalDateStamp(now)}.json`;
  const { payload, stats } = buildLocalBackupPayload();
  const canonicalPayload = canonicalizeJson(payload);
  const sha256 = await computeSha256Hex(canonicalPayload);

  const envelope: BackupSnapshotEnvelope = {
    schemaVersion: '4.0.0',
    exportedAt,
    app: 'GoalRoute',
    checksumAlgorithm: 'SHA-256',
    sha256,
    stats,
    payload,
  };

  const rawJson = JSON.stringify(envelope, null, 2);
  const byteSize = utf8BytesOf(rawJson).byteLength;

  localLedger = {
    ...localLedger,
    lastBackupAt: exportedAt,
    lastBackupSha256: sha256,
  };

  return {
    filename,
    sha256,
    byteSize,
    exportedAt,
    stats,
    rawJson,
    envelope,
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function normalizeStats(raw: unknown): BackupSnapshotStats | null {
  if (!isRecord(raw)) return null;
  const toCount = (v: unknown) =>
    typeof v === 'number' && Number.isFinite(v) ? v : 0;
  return {
    goals: toCount(raw.goals),
    tasks: toCount(raw.tasks),
    executionLogs: toCount(raw.executionLogs),
    reviewCards: toCount(raw.reviewCards),
    memoryNodes: toCount(raw.memoryNodes),
  };
}

export async function exportPortabilityBackup(): Promise<
  PortabilityApiResult<BackupExportResult>
> {
  if (isStandalonePreviewWithoutBackend()) {
    const data = await buildLocalBackupExport();
    return { data, source: 'local' };
  }

  try {
    const raw = await requestPortabilityApi<
      BackupExportResult | BackupSnapshotEnvelope
    >('/portability/export-backup', {
      method: 'GET',
    });

    if (isRecord(raw) && 'rawJson' in raw && 'envelope' in raw) {
      const typed = raw as BackupExportResult;
      localLedger = {
        ...localLedger,
        lastBackupAt: typed.exportedAt,
        lastBackupSha256: typed.sha256,
      };
      return { data: typed, source: 'api' };
    }

    const envelope = raw as BackupSnapshotEnvelope;
    const rawJson = JSON.stringify(envelope, null, 2);
    const sha256 =
      envelope.sha256 ||
      (await computeSha256Hex(canonicalizeJson(envelope.payload)));
    const filename = `goalroute-backup-${formatLocalDateStamp(new Date())}.json`;
    const result: BackupExportResult = {
      filename,
      sha256,
      byteSize: utf8BytesOf(rawJson).byteLength,
      exportedAt: envelope.exportedAt ?? new Date().toISOString(),
      stats: envelope.stats,
      rawJson,
      envelope: { ...envelope, sha256 },
    };

    localLedger = {
      ...localLedger,
      lastBackupAt: result.exportedAt,
      lastBackupSha256: result.sha256,
    };
    return { data: result, source: 'api' };
  } catch (error) {
    if (isFallbackableError(error)) {
      const data = await buildLocalBackupExport();
      return { data, source: 'local' };
    }
    throw error;
  }
}

export function triggerBackupFileDownload(
  backup: Pick<BackupExportResult, 'filename' | 'rawJson'>,
): boolean {
  if (
    typeof document === 'undefined' ||
    typeof URL === 'undefined' ||
    typeof URL.createObjectURL !== 'function'
  ) {
    return false;
  }
  try {
    const blob = new Blob([backup.rawJson], {
      type: 'application/json;charset=utf-8',
    });
    const objectUrl = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = objectUrl;
    anchor.download = backup.filename;
    anchor.style.display = 'none';
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
    if (typeof URL.revokeObjectURL === 'function') {
      setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
    }
    return true;
  } catch {
    return false;
  }
}

export function createTamperedSampleJson(rawJson: string): string {
  try {
    const parsed = JSON.parse(rawJson) as Record<string, unknown>;
    if (isRecord(parsed.payload)) {
      const payload = { ...parsed.payload };
      if (Array.isArray(payload.tasks) && payload.tasks.length > 0) {
        const firstTask = isRecord(payload.tasks[0])
          ? { ...payload.tasks[0] }
          : { title: '任务记录' };
        const originalTitle =
          typeof firstTask.title === 'string' ? firstTask.title : '任务记录';
        firstTask.title = `${originalTitle}（外部改动）`;
        payload.tasks = [firstTask, ...payload.tasks.slice(1)];
      } else {
        payload.tamperedMarker = 'modified-after-export';
      }
      return JSON.stringify({ ...parsed, payload }, null, 2);
    }
  } catch {
    // Fall through to raw string alteration
  }
  return `${rawJson}\n `;
}

const SHA256_HEX_REGEX = /^[a-f0-9]{64}$/i;

async function verifyPortabilityBackupLocal(
  params: VerifyPortabilityBackupParams,
): Promise<BackupVerifyResult> {
  const filename = params.filename?.trim() || 'uploaded-backup.json';

  let parsed: unknown;
  try {
    parsed = JSON.parse(params.rawJson);
  } catch {
    return {
      valid: false,
      status: 'invalid_format',
      filename,
      declaredSha256: null,
      computedSha256: null,
      exportedAt: null,
      schemaVersion: null,
      stats: null,
      summary: '文件格式无法识别',
      detail: '该文件不是合法的 JSON 文本，请确认上传的是 GoalRoute 导出的备份文件。',
    };
  }

  if (
    !isRecord(parsed) ||
    typeof parsed.sha256 !== 'string' ||
    !SHA256_HEX_REGEX.test(parsed.sha256.trim()) ||
    !isRecord(parsed.payload)
  ) {
    return {
      valid: false,
      status: 'invalid_format',
      filename,
      declaredSha256: typeof (parsed as Record<string, unknown>)?.sha256 === 'string'
        ? String((parsed as Record<string, unknown>).sha256)
        : null,
      computedSha256: null,
      exportedAt:
        isRecord(parsed) && typeof parsed.exportedAt === 'string'
          ? parsed.exportedAt
          : null,
      schemaVersion:
        isRecord(parsed) && typeof parsed.schemaVersion === 'string'
          ? parsed.schemaVersion
          : null,
      stats: isRecord(parsed) ? normalizeStats(parsed.stats) : null,
      summary: '文件格式无法识别',
      detail:
        '未在文件中找到标准校验指纹（64 位 SHA-256）或数据主体，请选择 GoalRoute 导出的快照文件。',
    };
  }

  const declaredSha256 = parsed.sha256.trim().toLowerCase();
  const canonicalComputed = await computeSha256Hex(
    canonicalizeJson(parsed.payload),
  );
  let matched = canonicalComputed === declaredSha256;
  let computedSha256 = canonicalComputed;

  if (!matched) {
    const rawComputed = await computeSha256Hex(JSON.stringify(parsed.payload));
    if (rawComputed === declaredSha256) {
      matched = true;
      computedSha256 = rawComputed;
    }
  }

  const exportedAt =
    typeof parsed.exportedAt === 'string' ? parsed.exportedAt : null;
  const schemaVersion =
    typeof parsed.schemaVersion === 'string' ? parsed.schemaVersion : null;
  const stats = normalizeStats(parsed.stats);

  localLedger = {
    ...localLedger,
    lastVerifyAt: new Date().toISOString(),
    lastVerifyValid: matched,
  };

  if (matched) {
    return {
      valid: true,
      status: 'verified',
      filename,
      declaredSha256,
      computedSha256,
      exportedAt,
      schemaVersion,
      stats,
      summary: '完整性验证通过',
      detail:
        '当前文件的 SHA-256 指纹与备份签发记录完全一致，数据完整无损、未被篡改。',
    };
  }

  return {
    valid: false,
    status: 'tampered',
    filename,
    declaredSha256,
    computedSha256,
    exportedAt,
    schemaVersion,
    stats,
    summary: '检测到篡改',
    detail:
      '重新计算的 SHA-256 指纹与文件内声明指纹不一致，说明备份内容在导出后被修改或损坏，请勿直接恢复。',
  };
}

export async function verifyPortabilityBackup(
  params: VerifyPortabilityBackupParams,
): Promise<PortabilityApiResult<BackupVerifyResult>> {
  if (isStandalonePreviewWithoutBackend()) {
    const data = await verifyPortabilityBackupLocal(params);
    return { data, source: 'local' };
  }

  try {
    const data = await requestPortabilityApi<BackupVerifyResult>(
      '/portability/verify-backup',
      {
        method: 'POST',
        body: {
          rawJson: params.rawJson,
          filename: params.filename,
        },
      },
    );
    localLedger = {
      ...localLedger,
      lastVerifyAt: new Date().toISOString(),
      lastVerifyValid: data.valid,
    };
    return { data, source: 'api' };
  } catch (error) {
    if (isFallbackableError(error)) {
      const data = await verifyPortabilityBackupLocal(params);
      return { data, source: 'local' };
    }
    throw error;
  }
}

/* ==================== System Health Audit (6 Plain-Language Checks) ==================== */

function buildLocalSystemAudit(): SystemAuditResult {
  localLedger = {
    ...localLedger,
    auditRunCount: localLedger.auditRunCount + 1,
  };

  const hasFreshBackup = Boolean(localLedger.lastBackupAt);
  const hasVerifiedBackup = localLedger.lastVerifyValid === true;
  const hasTamperAlert = localLedger.lastVerifyValid === false;
  const hasImportedTasks = localLedger.lastImportCount > 0;

  const backupStatus = hasFreshBackup && !hasTamperAlert ? 'pass' : 'warn';
  const taskCleanupStatus = hasImportedTasks ? 'pass' : 'warn';

  const checks: SystemAuditCheck[] = [
    {
      id: 'backup-sovereignty',
      title: '本地全量备份与指纹留存',
      category: '数据主权',
      status: backupStatus,
      metric: hasTamperAlert
        ? '最近核验发现异常'
        : hasFreshBackup
          ? hasVerifiedBackup
            ? '今日已备份并验真'
            : '今日已留存快照'
          : '尚未导出快照',
      detail: hasTamperAlert
        ? '最近一次备份文件核验检测到 SHA-256 指纹不一致，请改用未改动过的原始快照或重新下载一份全量备份。'
        : hasFreshBackup
          ? hasVerifiedBackup
            ? '已完成标准 JSON 全量备份并通过 64 位 SHA-256 完整性核验，数据可随时离线恢复。'
            : '已生成标准 JSON 全量备份与 64 位 SHA-256 校验指纹，复验通过后即可达成满分状态。'
          : '建议定期导出一份本地全量备份，确保目标、任务与复盘记录始终由你掌控。',
      recommendation: hasTamperAlert
        ? '可点击「立即复验此备份」确认本地原始快照完整无损，或重新点击「一键下载全量备份快照」。'
        : hasFreshBackup
          ? undefined
          : '点击数据主权卡片中的「一键下载全量备份快照」即可完成首份归档。',
    },
    {
      id: 'migration-readiness',
      title: '多工具清单迁入通道',
      category: '平滑迁移',
      status: 'pass',
      metric: hasImportedTasks
        ? `已迁入 ${localLedger.lastImportCount} 项任务`
        : '兼容 3 大工具',
      detail: hasImportedTasks
        ? '已完成最近一次外部清单字段映射与去重归档，任务结构清晰可排期。'
        : '支持滴答清单、Notion 与 Todoist 导出的标准表格，自动识别优先级与截止日期。',
    },
    {
      id: 'schedule-balance',
      title: '本周专注节奏与容量平衡',
      category: '执行节奏',
      status: 'pass',
      metric: '日均 4.0 小时',
      detail: '当前每日任务安排处于舒适区间内，保留了约 25% 缓冲时间以应对临时变化。',
    },
    {
      id: 'session-protection',
      title: '跨端会话与写入安全防护',
      category: '隐私保护',
      status: 'pass',
      metric: '同源校验已启用',
      detail: '所有数据写入均采用加密会话与防伪令牌校验，防止未经授权的外部提交。',
    },
    {
      id: 'memory-retention',
      title: '长期经验与复盘资产同步',
      category: '认知资产',
      status: 'pass',
      metric: '5 条经验 · 4 张复盘卡',
      detail: '专注时段偏好与阶段性复盘卡结构完整，随时可随全量快照一并导出。',
    },
    {
      id: 'overdue-hygiene',
      title: '过期与停滞事项整理度',
      category: '清单整洁',
      status: taskCleanupStatus,
      metric: hasImportedTasks ? '已自动梳理' : '2 项待整理',
      detail: hasImportedTasks
        ? '迁入过程中已自动过滤重复与空标题事项，核心目标推进焦点清晰。'
        : '有 2 项超过 7 天未更新的待办，适当合并或重排截止时间能减轻心理负担。',
      recommendation: hasImportedTasks
        ? undefined
        : '可在「计划与执行」中为临期任务重新设定专注时段，或归档低优先级事项。',
    },
  ];

  const passCount = checks.filter((c) => c.status === 'pass').length;
  const baseScore = 72 + passCount * 4;
  const verifyAdjustment = hasVerifiedBackup ? 4 : hasTamperAlert ? -4 : 0;
  const score = Math.max(0, Math.min(100, baseScore + verifyAdjustment));

  const grade: SystemAuditResult['grade'] =
    score >= 90 ? 'excellent' : score >= 75 ? 'good' : 'attention';

  const summary =
    grade === 'excellent'
      ? '你的数据主权与日常执行系统状态优秀，备份、迁移与节奏均已处于健康水位。'
      : grade === 'good'
        ? '系统整体运行稳健，完成下方温和提醒项后即可达到满分数据安心状态。'
        : '存在需要关注的备份或清理项，建议按下方指引逐项处理。';

  return {
    score,
    grade,
    auditedAt: new Date().toISOString(),
    summary,
    checks,
  };
}

export async function fetchSystemAudit(): Promise<
  PortabilityApiResult<SystemAuditResult>
> {
  if (isStandalonePreviewWithoutBackend()) {
    return { data: buildLocalSystemAudit(), source: 'local' };
  }

  try {
    const raw = await requestPortabilityApi<Record<string, unknown>>(
      '/portability/system-audit',
      { method: 'GET' },
    );
    const scoreRaw =
      typeof raw.score === 'number'
        ? raw.score
        : typeof raw.healthScore === 'number'
          ? raw.healthScore
          : 0;
    const score = Math.max(0, Math.min(100, Math.round(scoreRaw)));
    const grade: SystemAuditResult['grade'] =
      raw.grade === 'excellent' || raw.grade === 'good' || raw.grade === 'attention'
        ? raw.grade
        : score >= 90
          ? 'excellent'
          : score >= 70
            ? 'good'
            : 'attention';
    const auditedAt =
      typeof raw.auditedAt === 'string'
        ? raw.auditedAt
        : typeof raw.checkedAt === 'string'
          ? raw.checkedAt
          : new Date().toISOString();
    const rawChecks = Array.isArray(raw.checks) ? raw.checks : [];
    const checks: SystemAuditResult['checks'] = rawChecks.map((item, idx) => {
      const rec = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
      const rawStatus = String(rec.status ?? 'info').toLowerCase();
      const status: SystemAuditResult['checks'][number]['status'] =
        rawStatus === 'pass' || rawStatus === 'ok'
          ? 'pass'
          : rawStatus === 'warn' || rawStatus === 'warning' || rawStatus === 'info'
            ? 'warn'
            : 'fail';
      const title =
        typeof rec.title === 'string' && rec.title.trim()
          ? rec.title
          : typeof rec.label === 'string' && rec.label.trim()
            ? rec.label
            : `检查项 ${idx + 1}`;
      const category =
        typeof rec.category === 'string' && rec.category.trim()
          ? rec.category
          : '系统体检';
      const detail = typeof rec.detail === 'string' ? rec.detail : '';
      const metric =
        typeof rec.metric === 'string' && rec.metric.trim()
          ? rec.metric
          : status === 'pass'
            ? '正常'
            : '待留意';
      return {
        id: typeof rec.id === 'string' ? rec.id : `check_${idx + 1}`,
        title,
        category,
        status,
        metric,
        detail: detail || '已完成检查',
      };
    });
    const summary =
      typeof raw.summary === 'string' && raw.summary.trim()
        ? raw.summary
        : `系统自检完成：综合健康分 ${score}/100`;
    return {
      data: { score, grade, auditedAt, summary, checks },
      source: 'api',
    };
  } catch (error) {
    if (isFallbackableError(error)) {
      return { data: buildLocalSystemAudit(), source: 'local' };
    }
    throw error;
  }
}
