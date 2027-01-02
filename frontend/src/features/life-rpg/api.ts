import type {
  AmbientAudioPreset,
  AmbientPresetId,
  AmbientWavResult,
  BadgeEmblemKey,
  ChronicleArticle,
  ChronicleHighlight,
  ChronicleMetric,
  CustomCountdownConfig,
  DailyMicroQuest,
  RadarDimension,
  RadarDimensionKey,
  RpgBadge,
  RpgProfileData,
  RpgProfileResult,
  WeeklyChronicleData,
  WeeklyChronicleResult,
} from './types';

const BASE_URL = ((import.meta.env.VITE_API_BASE_URL as string | undefined) ?? '/api/v1').replace(
  /\/$/,
  '',
);

const CSRF_COOKIES = ['gr_csrf', 'XSRF-TOKEN'] as const;
const CSRF_HEADER = 'X-XSRF-TOKEN';
const FALLBACK_STATUSES = new Set([401, 403, 404, 405, 500, 501, 502, 503]);

export const COUNTDOWN_STORAGE_KEY = 'goalroute.life_rpg.countdown.v1';
export const QUESTS_STORAGE_KEY = 'goalroute.life_rpg.daily_quests.v1';

export const DEFAULT_CUSTOM_COUNTDOWN: CustomCountdownConfig = {
  title: '毕业答辩倒计时',
  targetDate: '2027-06-15',
  note: '论文终稿定版、演示系统演练与现场答辩冲刺',
};

export const AMBIENT_AUDIO_PRESETS: readonly AmbientAudioPreset[] = [
  {
    id: 'alpha-10hz',
    label: '阿尔法静心',
    frequencyLabel: '10 Hz 双耳节拍',
    description: '200 Hz / 210 Hz 温和正弦共振与丝绒底噪，适合深度阅读与写作。',
    baseHz: 200,
    beatHz: 10,
    durationSeconds: 30,
  },
  {
    id: 'gamma-40hz',
    label: '伽马深潜',
    frequencyLabel: '40 Hz 双耳节拍',
    description: '220 Hz / 260 Hz 澄明高频聚焦声场，适合编码攻坚与逻辑推演。',
    baseHz: 220,
    beatHz: 40,
    durationSeconds: 30,
  },
  {
    id: 'theta-6hz',
    label: '西塔复盘',
    frequencyLabel: '6 Hz 双耳节拍',
    description: '180 Hz / 186 Hz 低频舒缓共鸣，适合晚间周刊沉淀与情绪收拢。',
    baseHz: 180,
    beatHz: 6,
    durationSeconds: 30,
  },
] as const;

class LifeRpgHttpError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'LifeRpgHttpError';
    this.status = status;
  }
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

export function getCsrfToken(): string | null {
  for (const cookieName of CSRF_COOKIES) {
    const token = readCookie(cookieName);
    if (token) return token;
  }
  return null;
}

async function ensureCsrfToken(): Promise<string | null> {
  const existing = getCsrfToken();
  if (existing) return existing;
  try {
    await fetch(`${BASE_URL}/auth/csrf`, {
      credentials: 'include',
      headers: { Accept: 'application/json' },
    });
  } catch {
    return null;
  }
  return getCsrfToken();
}

export function dispatchDataMutated(): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent('goalroute:data-mutated'));
}

interface JsonRequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
}

async function requestJson<T>(path: string, options: JsonRequestOptions = {}): Promise<T> {
  const method = options.method ?? 'GET';
  const headers: Record<string, string> = {
    Accept: 'application/json',
  };

  if (method !== 'GET') {
    const csrf = await ensureCsrfToken();
    if (csrf) headers[CSRF_HEADER] = csrf;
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

  const text = await response.text();
  let parsed: unknown = null;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    parsed = null;
  }

  if (!response.ok) {
    const envelope = parsed as { error?: { message?: string }; detail?: string } | null;
    const message =
      envelope?.error?.message ??
      envelope?.detail ??
      (text || response.statusText || `HTTP ${response.status}`);
    throw new LifeRpgHttpError(response.status, message);
  }

  return parsed as T;
}

function shouldFallback(error: unknown): boolean {
  if (error instanceof LifeRpgHttpError) {
    return FALLBACK_STATUSES.has(error.status);
  }
  return true;
}

const VALID_BADGE_IDS = new Set<BadgeEmblemKey>([
  'deep-anchor',
  'dawn-keeper',
  'precision-dial',
  'knowledge-loom',
  'iron-breaker',
  'steady-orbit',
  'weekly-chronicler',
  'milestone-arch',
]);

const RADAR_DEFAULTS: RadarDimension[] = [
  {
    key: 'execution',
    label: '执行力',
    score: 88,
    delta: 6,
    summary: '本周计划完成率 90%，主线任务零顺延。',
  },
  {
    key: 'deepFocus',
    label: '专注深度',
    score: 92,
    delta: 9,
    summary: '单次深度专注均值 42 分钟，中断次数降至每周 2 次。',
  },
  {
    key: 'knowledge',
    label: '知识沉淀',
    score: 79,
    delta: 4,
    summary: '新增 5 篇结构化复盘卡与 2 组核心方法论摘录。',
  },
  {
    key: 'estimation',
    label: '估时准度',
    score: 84,
    delta: 5,
    summary: '预估耗时与实际耗时平均偏差收窄至 8% 以内。',
  },
  {
    key: 'resilience',
    label: '破阻韧性',
    score: 86,
    delta: 7,
    summary: '3 次高阻任务均在 15 分钟内借由微步拆解重启推进。',
  },
];

const BADGE_DEFAULTS: RpgBadge[] = [
  {
    id: 'deep-anchor',
    name: '深海定锚',
    tagline: '单周深度专注突破十二小时',
    category: '专注',
    unlocked: true,
    progressCurrent: 14.4,
    progressTarget: 12,
    unit: '小时',
    criteria: '自然周内累计完成 12 小时以上无打扰专注区块',
    evidence: '本周共完成 21 轮深度专注，累计 14.4 小时，最长单次连续专注 65 分钟。',
    unlockedAt: '2026-12-30',
    xpReward: 260,
  },
  {
    id: 'dawn-keeper',
    name: '晨光守约',
    tagline: '连续十四日开启上午黄金窗口',
    category: '节律',
    unlocked: true,
    progressCurrent: 18,
    progressTarget: 14,
    unit: '天',
    criteria: '连续 14 天在上午 10:30 前完成当日首个核心推进',
    evidence: '已连续保持 18 天晨间启动记录，上午时段产出占全天总产出的 58%。',
    unlockedAt: '2026-12-27',
    xpReward: 220,
  },
  {
    id: 'precision-dial',
    name: '刻漏校准',
    tagline: '连续十项任务估时偏差低于一成',
    category: '精度',
    unlocked: true,
    progressCurrent: 12,
    progressTarget: 10,
    unit: '项',
    criteria: '连续 10 项已闭环任务的实际用时与预估用时误差不超过 10%',
    evidence: '近 12 项闭环任务平均误差仅 7.8%，排期可信度稳定在高位。',
    unlockedAt: '2026-12-29',
    xpReward: 240,
  },
  {
    id: 'knowledge-loom',
    name: '经纬织识',
    tagline: '沉淀二十篇可复用方法与复盘笔记',
    category: '沉淀',
    unlocked: true,
    progressCurrent: 23,
    progressTarget: 20,
    unit: '篇',
    criteria: '累计整理并归档 20 篇带行动结论的复盘笔记或知识卡片',
    evidence: '已沉淀 23 篇个人方法笔记，其中 6 篇被直接复用于本周论文与工程推进。',
    unlockedAt: '2026-12-24',
    xpReward: 200,
  },
  {
    id: 'iron-breaker',
    name: '破阻行者',
    tagline: '五次化繁为简击穿高畏难任务',
    category: '韧性',
    unlocked: true,
    progressCurrent: 6,
    progressTarget: 5,
    unit: '次',
    criteria: '对标记为高阻力的任务执行微步拆解并在当日完成推进',
    evidence: '累计 6 次将搁置超过 3 天的棘手任务拆解为 10 分钟微步并顺利收口。',
    unlockedAt: '2027-01-01',
    xpReward: 280,
  },
  {
    id: 'steady-orbit',
    name: '静水流深',
    tagline: '连续三十日维持个人成长节律',
    category: '节律',
    unlocked: false,
    progressCurrent: 18,
    progressTarget: 30,
    unit: '天',
    criteria: '连续 30 天每日完成至少 1 项主线任务或 1 轮深度专注',
    evidence: '当前已完成 18 / 30 天，再坚持 12 天即可点亮月度稳态节律印记。',
    unlockedAt: null,
    xpReward: 400,
  },
  {
    id: 'weekly-chronicler',
    name: '周刊执笔',
    tagline: '连续二十期完成个人成长周刊审阅',
    category: '沉淀',
    unlocked: false,
    progressCurrent: 14,
    progressTarget: 20,
    unit: '期',
    criteria: '累计审阅并归档 20 期《个人成长周刊》并写下下周主线',
    evidence: '目前已归档 14 期个人周刊，距离满卷归档尚差 6 期。',
    unlockedAt: null,
    xpReward: 320,
  },
  {
    id: 'milestone-arch',
    name: '里程立柱',
    tagline: '按期交付三个跨月核心里程碑',
    category: '精度',
    unlocked: false,
    progressCurrent: 2,
    progressTarget: 3,
    unit: '个',
    criteria: '在目标截止日前零逾期交付 3 个跨月阶段性核心里程碑',
    evidence: '已完成开题评审与核心原型验证 2 座里程碑，当前正向终稿定版推进。',
    unlockedAt: null,
    xpReward: 450,
  },
];

const DAILY_QUESTS_DEFAULTS: DailyMicroQuest[] = [
  {
    id: 'quest-deep-block',
    title: '完成 1 轮 25 分钟无打扰深度专注',
    context: '毕业论文第三章实验结果整理',
    estimatedMinutes: 25,
    xpReward: 80,
    completed: true,
    completedAt: '2027-01-02T10:20:00+08:00',
  },
  {
    id: 'quest-micro-unblock',
    title: '收口 1 个延期微步并校准剩余估时',
    context: '排期冲突边界用例核对',
    estimatedMinutes: 15,
    xpReward: 60,
    completed: false,
    completedAt: null,
  },
  {
    id: 'quest-chronicle-note',
    title: '阅读本期周刊并写下下周首要减法项',
    context: '晚间 21:00 个人复盘窗口',
    estimatedMinutes: 10,
    xpReward: 50,
    completed: false,
    completedAt: null,
  },
];

export function buildFallbackRpgProfile(): RpgProfileData {
  const savedQuestState = loadStoredQuestCompletions();
  const dailyQuests = DAILY_QUESTS_DEFAULTS.map((quest) => {
    if (savedQuestState && quest.id in savedQuestState) {
      const done = Boolean(savedQuestState[quest.id]);
      return {
        ...quest,
        completed: done,
        completedAt: done ? quest.completedAt ?? new Date().toISOString() : null,
      };
    }
    return { ...quest };
  });

  const extraXp = dailyQuests.reduce((acc, quest) => {
    const defaultQuest = DAILY_QUESTS_DEFAULTS.find((item) => item.id === quest.id);
    if (!defaultQuest) return acc;
    if (quest.completed && !defaultQuest.completed) return acc + quest.xpReward;
    if (!quest.completed && defaultQuest.completed) return acc - quest.xpReward;
    return acc;
  }, 0);

  return {
    level: 7,
    title: '沉潜策士',
    motto: '以稳定节拍穿越复杂周期，把每次专注铸成复利。',
    currentXp: Math.max(0, 2480 + extraXp),
    nextLevelXp: 3000,
    totalXp: Math.max(0, 14480 + extraXp),
    streakDays: 18,
    weeklyFocusMinutes: 865,
    completedTasksThisWeek: 19,
    radar: RADAR_DEFAULTS.map((item) => ({ ...item })),
    badges: BADGE_DEFAULTS.map((item) => ({ ...item })),
    dailyQuests,
  };
}

export function buildFallbackWeeklyChronicle(): WeeklyChronicleData {
  return {
    issueNumber: 14,
    volumeLabel: '第 014 期 · 2027 年第 1 周',
    dateRange: '2026.12.27 — 2027.01.02',
    publishedDate: '2027 年 1 月 2 日',
    headline: '在跨年交替的间隙，以静水流深守住主航道',
    subheadline:
      '本周累计深度专注 14.4 小时，核心推进达成率 90%，估时偏差连续三周收敛至 8% 以内。',
    editorNote:
      '年末往往最容易被零散事务切碎注意力，但你在这七天里把核心产出锚定在上午九点半到十二点的黄金精力段。当日程从「尽量多塞几件事」切换为「每天只护航两件真正重要的事」，焦虑反而自然退潮，推进速度却比上月提升了近两成。',
    pullQuote:
      '真正拉开差距的，从来不是偶发冲刺的长度，而是把二十五分钟的专注重复成稳定的生活节拍。',
    metrics: [
      { label: '深度专注', value: '14.4', unit: '小时', delta: '较上周 +18%' },
      { label: '闭环推进', value: '19', unit: '项', delta: '达成率 90%' },
      { label: '估时偏差', value: '±7.8%', delta: '连续 3 周收窄' },
      { label: '稳态节律', value: '18', unit: '天', delta: '近两月新高' },
    ],
    articles: [
      {
        id: 'art-mainline',
        sectionTag: '主线观察',
        title: '双线并进而不失焦：论文实验与工程架构同频收口',
        paragraphs: [
          '本周最值得记录的转折发生在周二上午。此前并行推进的两条主线一度因为上下文切换过于频繁而各自滞缓，你在复盘后将周一、周三上午完全划归实验数据分析，将周二、周四锁定给架构重构与边界验证。',
          '结果立竿见影：连续四天未出现中途改写计划的情况，单次无打扰专注的中位时长从 29 分钟拉长到 42 分钟，论文第三章核心图表与回归基线在同一周内顺利封板。',
        ],
        takeaway: '按半日而不是按小时切分主线，减少脑内上下文装卸损耗。',
      },
      {
        id: 'art-rhythm',
        sectionTag: '精力节律',
        title: '上午黄金窗口的高密度回报与午后低耗策略',
        paragraphs: [
          '过去七天的专注记录呈现出清晰的昼夜节律：上午 09:30 至 12:00 贡献了全周 58% 的高复杂度产出，且主观顺畅度评分达到 4.6 / 5；相对地，下午 14:30 至 16:00 的阻力显著升高。',
          '下周继续顺势而为：把需要深度推演与长文写作的硬骨头全部前置到上午第一块精力窗口，午后只安排资料归档、图表润色与十五分钟轻量收尾。',
        ],
        takeaway: '顺应真实精力曲线排布任务，比靠意志力硬扛更可持续。',
      },
      {
        id: 'art-resilience',
        sectionTag: '破阻切片',
        title: '用十分钟起步法化解周三午后的畏难情绪',
        paragraphs: [
          '周三面对搁置已久的跨模块联调文档时，最初的启动阻力一度让任务停留了两小时。你将其拆解为「只列出三个接口输入输出样例」这一十分钟微步，完成后惯性自然接管了后续四十分钟的顺畅撰写。',
          '这已是本月第六次通过微步切入打破拖延循环——启动门槛越具体、越小巧，心理摩擦下降得越彻底。',
        ],
        takeaway: '遇到卡点时，把第一步缩小到不需要鼓起勇气就能立刻动手。',
      },
      {
        id: 'art-compass',
        sectionTag: '下周航向',
        title: '新岁第一周的轻盈减法清单',
        paragraphs: [
          '进入 2027 年首个完整工作周，建议维持每周 15 小时以内的深度专注预算，不盲目加码总时长，而把重心放在成果收束与可读性打磨上。',
          '周三晚间预留半小时做中段校准，确保毕业答辩倒计时轴上的每一块关键拼图都按既定节奏落位。',
        ],
        takeaway: '少做三件看似热闹的支线，把整块时间留给能留下作品的主线。',
      },
    ],
    highlights: [
      {
        date: '12 月 28 日',
        title: '论文第三章核心实验曲线定稿',
        detail: '连续两轮 45 分钟深度专注完成数据复核与图表对齐。',
      },
      {
        date: '12 月 30 日',
        title: '点亮「深海定锚」与「刻漏校准」两枚成就',
        detail: '单周专注时长与连续估时精度双双刷新个人纪录。',
      },
      {
        date: '01 月 01 日',
        title: '新岁首日晨间 09:00 准时完成主线起步',
        detail: '稳态节律延续至第 18 天，零断档跨入 2027。',
      },
    ],
    nextWeekFocus: [
      '完成毕业论文第四章系统实现初稿并做一次完整通读润色',
      '每日上午 09:30 前启动首个 25 分钟无打扰深度专注区块',
      '周日晚间审阅第 015 期周刊，复核答辩倒计时关键节点',
    ],
    recommendedAudioPreset: 'alpha-10hz',
  };
}

function asRecord(input: unknown): Record<string, unknown> | null {
  return input && typeof input === 'object' && !Array.isArray(input)
    ? (input as Record<string, unknown>)
    : null;
}

function readNum(obj: Record<string, unknown>, keys: string[], fallback: number): number {
  for (const key of keys) {
    const val = obj[key];
    if (typeof val === 'number' && Number.isFinite(val)) return val;
    if (typeof val === 'string' && val.trim() !== '' && Number.isFinite(Number(val))) {
      return Number(val);
    }
  }
  return fallback;
}

function readStr(obj: Record<string, unknown>, keys: string[], fallback: string): string {
  for (const key of keys) {
    const val = obj[key];
    if (typeof val === 'string' && val.trim().length > 0) return val.trim();
  }
  return fallback;
}

function normalizeRadar(raw: unknown): RadarDimension[] {
  if (!Array.isArray(raw) || raw.length === 0) return RADAR_DEFAULTS.map((d) => ({ ...d }));
  const keyMap: Record<string, RadarDimensionKey> = {
    execution: 'execution',
    deepFocus: 'deepFocus',
    deep_focus: 'deepFocus',
    focus: 'deepFocus',
    knowledge: 'knowledge',
    estimation: 'estimation',
    resilience: 'resilience',
  };
  const mapped: RadarDimension[] = [];
  for (let i = 0; i < raw.length; i += 1) {
    const rec = asRecord(raw[i]);
    if (!rec) continue;
    const fallback = RADAR_DEFAULTS[i % RADAR_DEFAULTS.length];
    const rawKey = readStr(rec, ['key', 'id', 'dimension'], fallback.key);
    const key = keyMap[rawKey] ?? fallback.key;
    mapped.push({
      key,
      label: readStr(rec, ['label', 'name'], fallback.label),
      score: Math.min(100, Math.max(0, Math.round(readNum(rec, ['score', 'value'], fallback.score)))),
      delta: Math.round(readNum(rec, ['delta', 'change'], fallback.delta)),
      summary: readStr(rec, ['summary', 'description', 'reason'], fallback.summary),
    });
  }
  return mapped.length === 5 ? mapped : RADAR_DEFAULTS.map((d) => ({ ...d }));
}

function normalizeBadges(raw: unknown): RpgBadge[] {
  if (!Array.isArray(raw) || raw.length === 0) return BADGE_DEFAULTS.map((b) => ({ ...b }));
  const mapped: RpgBadge[] = raw.slice(0, 8).map((item, idx) => {
    const fallback = BADGE_DEFAULTS[idx % BADGE_DEFAULTS.length];
    const rec = asRecord(item);
    if (!rec) return { ...fallback };
    const rawId = readStr(rec, ['id', 'key', 'code'], fallback.id) as BadgeEmblemKey;
    const id = VALID_BADGE_IDS.has(rawId) ? rawId : fallback.id;
    const unlocked =
      typeof rec.unlocked === 'boolean'
        ? rec.unlocked
        : typeof rec.is_unlocked === 'boolean'
          ? rec.is_unlocked
          : fallback.unlocked;
    return {
      id,
      name: readStr(rec, ['name', 'title'], fallback.name),
      tagline: readStr(rec, ['tagline', 'subtitle', 'summary'], fallback.tagline),
      category: fallback.category,
      unlocked,
      progressCurrent: readNum(rec, ['progressCurrent', 'progress_current', 'current'], fallback.progressCurrent),
      progressTarget: Math.max(
        1,
        readNum(rec, ['progressTarget', 'progress_target', 'target'], fallback.progressTarget),
      ),
      unit: readStr(rec, ['unit'], fallback.unit),
      criteria: readStr(rec, ['criteria', 'rule', 'requirement'], fallback.criteria),
      evidence: readStr(rec, ['evidence', 'detail', 'proof'], fallback.evidence),
      unlockedAt:
        typeof rec.unlockedAt === 'string'
          ? rec.unlockedAt
          : typeof rec.unlocked_at === 'string'
            ? rec.unlocked_at
            : unlocked
              ? fallback.unlockedAt
              : null,
      xpReward: readNum(rec, ['xpReward', 'xp_reward', 'xp'], fallback.xpReward),
    };
  });
  while (mapped.length < 8) {
    mapped.push({ ...BADGE_DEFAULTS[mapped.length] });
  }
  return mapped;
}

function normalizeQuests(raw: unknown): DailyMicroQuest[] {
  if (!Array.isArray(raw) || raw.length === 0) {
    return DAILY_QUESTS_DEFAULTS.map((q) => ({ ...q }));
  }
  const mapped: DailyMicroQuest[] = raw.slice(0, 3).map((item, idx) => {
    const fallback = DAILY_QUESTS_DEFAULTS[idx % DAILY_QUESTS_DEFAULTS.length];
    const rec = asRecord(item);
    if (!rec) return { ...fallback };
    const completed =
      typeof rec.completed === 'boolean'
        ? rec.completed
        : typeof rec.is_completed === 'boolean'
          ? rec.is_completed
          : fallback.completed;
    return {
      id: readStr(rec, ['id', 'quest_id'], fallback.id),
      title: readStr(rec, ['title', 'name'], fallback.title),
      context: readStr(rec, ['context', 'goalTitle', 'goal_title', 'subtitle'], fallback.context),
      estimatedMinutes: readNum(
        rec,
        ['estimatedMinutes', 'estimated_minutes', 'minutes'],
        fallback.estimatedMinutes,
      ),
      xpReward: readNum(rec, ['xpReward', 'xp_reward', 'xp'], fallback.xpReward),
      completed,
      completedAt:
        typeof rec.completedAt === 'string'
          ? rec.completedAt
          : typeof rec.completed_at === 'string'
            ? rec.completed_at
            : null,
    };
  });
  while (mapped.length < 3) {
    mapped.push({ ...DAILY_QUESTS_DEFAULTS[mapped.length] });
  }
  return mapped;
}

function normalizeProfilePayload(payload: unknown): RpgProfileData {
  const fallback = buildFallbackRpgProfile();
  const root = asRecord(payload);
  const rec = asRecord(root?.data) ?? root;
  if (!rec) return fallback;

  return {
    level: Math.max(1, Math.round(readNum(rec, ['level', 'lv'], fallback.level))),
    title: readStr(rec, ['title', 'rankTitle', 'rank_title'], fallback.title),
    motto: readStr(rec, ['motto', 'subtitle', 'bio'], fallback.motto),
    currentXp: Math.max(0, Math.round(readNum(rec, ['currentXp', 'current_xp', 'xp'], fallback.currentXp))),
    nextLevelXp: Math.max(
      100,
      Math.round(readNum(rec, ['nextLevelXp', 'next_level_xp', 'maxXp', 'max_xp'], fallback.nextLevelXp)),
    ),
    totalXp: Math.max(0, Math.round(readNum(rec, ['totalXp', 'total_xp'], fallback.totalXp))),
    streakDays: Math.max(0, Math.round(readNum(rec, ['streakDays', 'streak_days'], fallback.streakDays))),
    weeklyFocusMinutes: Math.max(
      0,
      Math.round(readNum(rec, ['weeklyFocusMinutes', 'weekly_focus_minutes'], fallback.weeklyFocusMinutes)),
    ),
    completedTasksThisWeek: Math.max(
      0,
      Math.round(
        readNum(
          rec,
          ['completedTasksThisWeek', 'completed_tasks_this_week'],
          fallback.completedTasksThisWeek,
        ),
      ),
    ),
    radar: normalizeRadar(rec.radar ?? rec.dimensions ?? rec.abilities),
    badges: normalizeBadges(rec.badges ?? rec.achievements),
    dailyQuests: normalizeQuests(rec.dailyQuests ?? rec.daily_quests ?? rec.microQuests ?? rec.quests),
  };
}

function normalizeChroniclePayload(payload: unknown): WeeklyChronicleData {
  const fallback = buildFallbackWeeklyChronicle();
  const root = asRecord(payload);
  const rec = asRecord(root?.data) ?? root;
  if (!rec) return fallback;

  const rawMetrics = Array.isArray(rec.metrics) ? rec.metrics : null;
  const metrics: ChronicleMetric[] = rawMetrics
    ? rawMetrics.slice(0, 4).map((item, idx) => {
        const fb = fallback.metrics[idx % fallback.metrics.length];
        const m = asRecord(item);
        if (!m) return fb;
        return {
          label: readStr(m, ['label', 'name'], fb.label),
          value: readStr(m, ['value'], fb.value),
          unit: typeof m.unit === 'string' ? m.unit : fb.unit,
          delta: typeof m.delta === 'string' ? m.delta : fb.delta,
        };
      })
    : fallback.metrics;

  const rawArticles = Array.isArray(rec.articles ?? rec.sections)
    ? ((rec.articles ?? rec.sections) as unknown[])
    : null;
  const articles: ChronicleArticle[] = rawArticles
    ? rawArticles.slice(0, 4).map((item, idx) => {
        const fb = fallback.articles[idx % fallback.articles.length];
        const a = asRecord(item);
        if (!a) return fb;
        const bodyRaw = a.paragraphs ?? a.body;
        const paragraphs = Array.isArray(bodyRaw)
          ? bodyRaw.filter((p): p is string => typeof p === 'string' && p.trim().length > 0)
          : typeof bodyRaw === 'string' && bodyRaw.trim().length > 0
            ? bodyRaw.split(/\n+/).filter(Boolean)
            : fb.paragraphs;
        return {
          id: readStr(a, ['id'], fb.id),
          sectionTag: readStr(a, ['sectionTag', 'section_tag', 'kicker', 'tag'], fb.sectionTag),
          title: readStr(a, ['title', 'heading'], fb.title),
          paragraphs: paragraphs.length > 0 ? paragraphs : fb.paragraphs,
          takeaway: typeof a.takeaway === 'string' ? a.takeaway : fb.takeaway,
        };
      })
    : fallback.articles;

  const rawHighlights = Array.isArray(rec.highlights) ? rec.highlights : null;
  const highlights: ChronicleHighlight[] = rawHighlights
    ? rawHighlights.slice(0, 4).map((item, idx) => {
        const fb = fallback.highlights[idx % fallback.highlights.length];
        const h = asRecord(item);
        if (!h) return fb;
        return {
          date: readStr(h, ['date'], fb.date),
          title: readStr(h, ['title'], fb.title),
          detail: readStr(h, ['detail', 'summary'], fb.detail),
        };
      })
    : fallback.highlights;

  const rawNext = rec.nextWeekFocus ?? rec.next_week_focus;
  const nextWeekFocus = Array.isArray(rawNext)
    ? rawNext.filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
    : fallback.nextWeekFocus;

  const rawPreset = readStr(
    rec,
    ['recommendedAudioPreset', 'recommended_audio_preset'],
    fallback.recommendedAudioPreset,
  ) as AmbientPresetId;
  const validPreset = AMBIENT_AUDIO_PRESETS.some((p) => p.id === rawPreset)
    ? rawPreset
    : fallback.recommendedAudioPreset;

  return {
    issueNumber: Math.max(
      1,
      Math.round(readNum(rec, ['issueNumber', 'issue_number', 'issue'], fallback.issueNumber)),
    ),
    volumeLabel: readStr(rec, ['volumeLabel', 'volume_label'], fallback.volumeLabel),
    dateRange: readStr(rec, ['dateRange', 'date_range'], fallback.dateRange),
    publishedDate: readStr(rec, ['publishedDate', 'published_date'], fallback.publishedDate),
    headline: readStr(rec, ['headline', 'title'], fallback.headline),
    subheadline: readStr(rec, ['subheadline', 'subtitle', 'deck'], fallback.subheadline),
    editorNote: readStr(rec, ['editorNote', 'editor_note', 'lead'], fallback.editorNote),
    pullQuote: readStr(rec, ['pullQuote', 'pull_quote', 'quote'], fallback.pullQuote),
    metrics,
    articles,
    highlights,
    nextWeekFocus: nextWeekFocus.length > 0 ? nextWeekFocus : fallback.nextWeekFocus,
    recommendedAudioPreset: validPreset,
    socialCopy:
      typeof rec.socialCopy === 'string'
        ? rec.socialCopy
        : typeof rec.social_copy === 'string'
          ? rec.social_copy
          : undefined,
  };
}

export async function fetchRpgProfile(): Promise<RpgProfileResult> {
  try {
    const payload = await requestJson<unknown>('/rpg/profile');
    return {
      data: normalizeProfilePayload(payload),
      source: 'api',
    };
  } catch (error) {
    if (!shouldFallback(error)) throw error;
    return {
      data: buildFallbackRpgProfile(),
      source: 'local',
    };
  }
}

export async function fetchWeeklyChronicle(): Promise<WeeklyChronicleResult> {
  try {
    const payload = await requestJson<unknown>('/rpg/weekly-chronicle');
    return {
      data: normalizeChroniclePayload(payload),
      source: 'api',
    };
  } catch (error) {
    if (!shouldFallback(error)) throw error;
    return {
      data: buildFallbackWeeklyChronicle(),
      source: 'local',
    };
  }
}

export function loadCustomCountdown(): CustomCountdownConfig {
  if (typeof window === 'undefined' || !window.localStorage) {
    return { ...DEFAULT_CUSTOM_COUNTDOWN };
  }
  try {
    const raw = window.localStorage.getItem(COUNTDOWN_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_CUSTOM_COUNTDOWN };
    const parsed = JSON.parse(raw) as Partial<CustomCountdownConfig>;
    const title =
      typeof parsed.title === 'string' && parsed.title.trim().length > 0
        ? parsed.title.trim().slice(0, 28)
        : DEFAULT_CUSTOM_COUNTDOWN.title;
    const targetDate =
      typeof parsed.targetDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(parsed.targetDate)
        ? parsed.targetDate
        : DEFAULT_CUSTOM_COUNTDOWN.targetDate;
    const note =
      typeof parsed.note === 'string' ? parsed.note.trim().slice(0, 60) : DEFAULT_CUSTOM_COUNTDOWN.note;
    return { title, targetDate, note };
  } catch {
    return { ...DEFAULT_CUSTOM_COUNTDOWN };
  }
}

export function saveCustomCountdown(config: CustomCountdownConfig): CustomCountdownConfig {
  const sanitized: CustomCountdownConfig = {
    title: config.title.trim().slice(0, 28) || DEFAULT_CUSTOM_COUNTDOWN.title,
    targetDate: /^\d{4}-\d{2}-\d{2}$/.test(config.targetDate)
      ? config.targetDate
      : DEFAULT_CUSTOM_COUNTDOWN.targetDate,
    note: config.note?.trim().slice(0, 60) ?? '',
  };
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      window.localStorage.setItem(COUNTDOWN_STORAGE_KEY, JSON.stringify(sanitized));
    } catch {
      // ignore quota errors
    }
  }
  return sanitized;
}

function loadStoredQuestCompletions(): Record<string, boolean> | null {
  if (typeof window === 'undefined' || !window.localStorage) return null;
  try {
    const raw = window.localStorage.getItem(QUESTS_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Record<string, boolean>;
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

function persistQuestCompletion(questId: string, completed: boolean): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    const existing = loadStoredQuestCompletions() ?? {};
    existing[questId] = completed;
    window.localStorage.setItem(QUESTS_STORAGE_KEY, JSON.stringify(existing));
  } catch {
    // ignore storage failures
  }
}

export async function toggleDailyMicroQuest(
  questId: string,
  completed: boolean,
): Promise<{ ok: true; source: 'api' | 'local' }> {
  persistQuestCompletion(questId, completed);
  try {
    await requestJson(`/rpg/quests/${encodeURIComponent(questId)}`, {
      method: 'PATCH',
      body: { completed },
    });
    dispatchDataMutated();
    return { ok: true, source: 'api' };
  } catch (error) {
    if (!shouldFallback(error)) throw error;
    dispatchDataMutated();
    return { ok: true, source: 'local' };
  }
}

export function getAmbientPreset(presetId: AmbientPresetId): AmbientAudioPreset {
  return AMBIENT_AUDIO_PRESETS.find((item) => item.id === presetId) ?? AMBIENT_AUDIO_PRESETS[0];
}

/**
 * Pure stereo 16-bit PCM WAV binaural beat synthesizer (44.1 kHz).
 * Used as a seamless, playable client-side fallback when /api/v1/audio/ambient-wav
 * is not yet available in standalone preview or offline mode.
 */
export function synthesizeBinauralWavBlob(
  preset: Pick<AmbientAudioPreset, 'baseHz' | 'beatHz' | 'durationSeconds'>,
  sampleRate = 22050,
): Blob {
  const durationSec = Math.max(2, Math.min(preset.durationSeconds, 60));
  const numChannels = 2;
  const bitsPerSample = 16;
  const bytesPerSample = bitsPerSample / 8;
  const blockAlign = numChannels * bytesPerSample;
  const numFrames = Math.floor(sampleRate * durationSec);
  const dataByteLength = numFrames * blockAlign;
  const buffer = new ArrayBuffer(44 + dataByteLength);
  const view = new DataView(buffer);

  const writeAscii = (offset: number, value: string) => {
    for (let i = 0; i < value.length; i += 1) {
      view.setUint8(offset + i, value.charCodeAt(i));
    }
  };

  writeAscii(0, 'RIFF');
  view.setUint32(4, 36 + dataByteLength, true);
  writeAscii(8, 'WAVE');
  writeAscii(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM header length
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitsPerSample, true);
  writeAscii(36, 'data');
  view.setUint32(40, dataByteLength, true);

  const leftFreq = preset.baseHz;
  const rightFreq = preset.baseHz + preset.beatHz;
  const twoPi = Math.PI * 2;
  const fadeFrames = Math.min(Math.floor(sampleRate * 1.2), Math.floor(numFrames / 4));

  // Deterministic gentle pink-ish breath texture (no Math.random jitter between tests)
  let seed = 0x13579bdf;
  let warmLeft = 0;
  let warmRight = 0;

  let offset = 44;
  for (let i = 0; i < numFrames; i += 1) {
    const t = i / sampleRate;
    let envelope = 1;
    if (i < fadeFrames) {
      envelope = 0.5 - 0.5 * Math.cos((Math.PI * i) / fadeFrames);
    } else if (i > numFrames - fadeFrames) {
      const remaining = numFrames - i;
      envelope = 0.5 - 0.5 * Math.cos((Math.PI * remaining) / fadeFrames);
    }

    // Slow gentle swell for organic studio feel
    const breath = 0.88 + 0.12 * Math.sin(twoPi * 0.12 * t);

    seed = (seed * 1664525 + 1013904223) >>> 0;
    const whiteL = (seed / 0xffffffff) * 2 - 1;
    seed = (seed * 1664525 + 1013904223) >>> 0;
    const whiteR = (seed / 0xffffffff) * 2 - 1;
    warmLeft = warmLeft * 0.96 + whiteL * 0.04;
    warmRight = warmRight * 0.96 + whiteR * 0.04;

    const carrierL =
      Math.sin(twoPi * leftFreq * t) * 0.28 +
      Math.sin(twoPi * leftFreq * 2 * t) * 0.045 +
      warmLeft * 0.08;
    const carrierR =
      Math.sin(twoPi * rightFreq * t) * 0.28 +
      Math.sin(twoPi * rightFreq * 2 * t) * 0.045 +
      warmRight * 0.08;

    const sampleL = Math.max(-1, Math.min(1, carrierL * envelope * breath));
    const sampleR = Math.max(-1, Math.min(1, carrierR * envelope * breath));

    view.setInt16(offset, Math.round(sampleL * 32767), true);
    view.setInt16(offset + 2, Math.round(sampleR * 32767), true);
    offset += 4;
  }

  return new Blob([buffer], { type: 'audio/wav' });
}

export async function downloadAmbientFocusWav(
  presetId: AmbientPresetId = 'alpha-10hz',
): Promise<AmbientWavResult> {
  const preset = getAmbientPreset(presetId);
  const filename = `GoalRoute-专注双耳节拍-${preset.beatHz}Hz.wav`;
  const params = new URLSearchParams({
    preset: preset.id,
    base_hz: String(preset.baseHz),
    beat_hz: String(preset.beatHz),
    duration: String(preset.durationSeconds),
  });

  try {
    const response = await fetch(`${BASE_URL}/audio/ambient-wav?${params.toString()}`, {
      method: 'GET',
      credentials: 'include',
      headers: { Accept: 'audio/wav, application/octet-stream' },
    });

    const contentType = response.headers.get('content-type') ?? '';
    if (
      response.ok &&
      (contentType.includes('audio') || contentType.includes('octet-stream'))
    ) {
      const blob = await response.blob();
      if (blob.size > 44) {
        return {
          blob,
          filename,
          source: 'api',
          preset,
        };
      }
    }
  } catch {
    // Seamless fallback to pure PCM binaural synthesis
  }

  return {
    blob: synthesizeBinauralWavBlob(preset),
    filename,
    source: 'synthesized',
    preset,
  };
}

export function formatWeeklyChronicleSocialCopy(
  chronicle: WeeklyChronicleData,
  profile: RpgProfileData,
): string {
  if (chronicle.socialCopy && chronicle.socialCopy.trim().length > 0) {
    return chronicle.socialCopy.trim();
  }

  const metricLine = chronicle.metrics
    .map((m) => `${m.label} ${m.value}${m.unit ?? ''}`)
    .join(' · ');

  const highlightLines = chronicle.highlights
    .map((h, idx) => `${idx + 1}. ${h.title}（${h.date}）— ${h.detail}`)
    .join('\n');

  const nextLines = chronicle.nextWeekFocus.map((item) => `· ${item}`).join('\n');

  return [
    `《个人成长周刊》${chronicle.volumeLabel}`,
    `${chronicle.headline}`,
    '',
    `「${chronicle.pullQuote}」`,
    '',
    `本周实绩｜Lv.${profile.level} ${profile.title}`,
    metricLine,
    '',
    '高光时刻：',
    highlightLines,
    '',
    '下周只做减法：',
    nextLines,
    '',
    '#个人成长周刊 #深度学习与复盘 #年度进度条 #长期主义',
  ].join('\n');
}
