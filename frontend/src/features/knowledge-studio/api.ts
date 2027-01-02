import type {
  DojoAskRequest,
  DojoAskResponse,
  DojoCitation,
  DojoConcept,
  DojoEdge,
  DojoFlashcardDraft,
  DojoGoalOption,
  DojoRequestMeta,
  DojoSaveSm2Request,
  DojoSaveSm2Response,
  DojoStyleMode,
  DojoSynthesizeRequest,
  DojoSynthesizeResponse,
  FeynmanQuizItem,
  PodcastTurn,
} from './types';

const BASE_URL = ((import.meta.env.VITE_API_BASE_URL as string | undefined) ?? '/api/v1').replace(
  /\/$/,
  '',
);
const CSRF_COOKIE_CANDIDATES = ['gr_csrf', 'XSRF-TOKEN'] as const;
const CSRF_HEADER = 'X-XSRF-TOKEN';
const FALLBACK_HTTP_STATUSES = new Set([401, 404, 501, 502, 503, 504]);

export class KnowledgeStudioHttpError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'KnowledgeStudioHttpError';
    this.status = status;
  }
}

export const DEFAULT_DOJO_GOALS: DojoGoalOption[] = [
  {
    id: 'goal_python_async',
    title: 'Python 异步架构与高并发实战',
    category: '工程进阶',
    stageCount: 4,
  },
  {
    id: 'goal_rag_systems',
    title: '检索增强与可控推理系统精研',
    category: '人工智能',
    stageCount: 4,
  },
  {
    id: 'goal_thesis_prep',
    title: '智能体规划系统设计与答辩演练',
    category: '研究交付',
    stageCount: 3,
  },
];

export const SAMPLE_REFERENCE_NOTES: Record<string, { label: string; content: string }> = {
  goal_python_async: {
    label: '填入异步并发讲义片段',
    content: [
      '## 事件循环与协程调度笔记',
      '1. 单线程事件循环依赖非阻塞 I/O 让出控制权，任何同步阻塞调用（如 time.sleep 或未异步化的驱动）都会冻结整个循环。',
      '2. 背压控制是高并发系统的生命线：使用 asyncio.Semaphore 与有界队列 asyncio.Queue(maxsize=128) 可避免上游流量打爆内存。',
      '3. 结构化并发（TaskGroup）确保任一子协程抛出异常时，同组其余任务被及时取消并回收连接，防止孤儿协程泄漏。',
    ].join('\n'),
  },
  goal_rag_systems: {
    label: '填入混合检索论文笔记',
    content: [
      '## 零幻觉检索与重排要点',
      '1. 语义分块应尊重段落与标题边界，保留 15% 上下文重叠，避免把因果定义拦腰截断。',
      '2. 稠密向量检索擅长语义泛化，BM25 稀疏检索擅长专有名词与数字精确命中，采用 RRF 融合排序可显著抬升 Top-5 召回率。',
      '3. 回答生成必须绑定可验证引用段落，当检索证据不足时应明确拒答，而非依赖参数记忆自行补全。',
    ].join('\n'),
  },
  goal_thesis_prep: {
    label: '填入答辩核心讲稿片段',
    content: [
      '## 神经符号混合规划答辩要点',
      '1. 语言模型负责将模糊目标拆解为结构化草案，整数约束求解器负责硬时间容量边界，二者职责解耦。',
      '2. 当任务总耗时超出周可用容量时，通过最小不可满足子集定位冲突核心，给用户可解释的松弛选项。',
      '3. 所有批量计划调整均先进入待审草案，用户确认后单事务落库，并严格锁定已完成任务不可篡改。',
    ].join('\n'),
  },
};

export function readCsrfCookie(): string | null {
  if (typeof document === 'undefined' || !document.cookie) return null;
  const parts = document.cookie.split('; ');
  for (const name of CSRF_COOKIE_CANDIDATES) {
    const prefix = `${name}=`;
    for (const part of parts) {
      if (part.startsWith(prefix)) {
        const value = decodeURIComponent(part.slice(prefix.length)).trim();
        if (value) return value;
      }
    }
  }
  return null;
}

async function ensureCsrfToken(): Promise<string | null> {
  const existing = readCsrfCookie();
  if (existing) return existing;
  try {
    await fetch(`${BASE_URL}/auth/csrf`, {
      credentials: 'include',
      headers: { Accept: 'application/json' },
    });
  } catch {
    return null;
  }
  return readCsrfCookie();
}

export function emitDataMutatedEvent(detail: Record<string, unknown>): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent('goalroute:data-mutated', { detail }));
}

function isMockMode(): boolean {
  const envMode = import.meta.env.VITE_DATA_SOURCE as string | undefined;
  if (envMode === 'mock') return true;
  if (envMode === 'api') return false;
  return typeof __DATA_SOURCE__ !== 'undefined' && __DATA_SOURCE__ === 'mock';
}

function shouldFallback(error: unknown): boolean {
  if (error instanceof KnowledgeStudioHttpError) {
    return FALLBACK_HTTP_STATUSES.has(error.status);
  }
  return true;
}

async function postJson<T>(path: string, body: unknown): Promise<T> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
    'Content-Type': 'application/json',
  };
  const csrf = await ensureCsrfToken();
  if (csrf) {
    headers[CSRF_HEADER] = csrf;
  }

  const response = await fetch(`${BASE_URL}${path}`, {
    method: 'POST',
    credentials: 'include',
    headers,
    body: JSON.stringify(body),
  });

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
    throw new KnowledgeStudioHttpError(response.status, message);
  }

  return parsed as T;
}

// ---------------------------------------------------------------------------
// Normalizers (defensive against partial API responses)
// ---------------------------------------------------------------------------

function normalizeConcept(raw: Partial<DojoConcept>, idx: number): DojoConcept {
  const masteryRaw = typeof raw.mastery === 'number' && Number.isFinite(raw.mastery) ? raw.mastery : 0.65;
  return {
    id: raw.id ? String(raw.id) : `c${idx + 1}`,
    label: raw.label ? String(raw.label) : `核心概念 ${idx + 1}`,
    stageTitle: raw.stageTitle ? String(raw.stageTitle) : '核心阶段',
    mastery: Math.max(0, Math.min(1, masteryRaw)),
    summary: raw.summary ? String(raw.summary) : '围绕当前目标阶段提炼的核心原理与实践要点。',
    sourceRef: raw.sourceRef ? String(raw.sourceRef) : '当前目标学习路线',
    relatedIds: Array.isArray(raw.relatedIds) ? raw.relatedIds.map(String) : [],
  };
}

function normalizePodcastTurn(raw: Partial<PodcastTurn>, idx: number, fallbackConceptId: string): PodcastTurn {
  const speaker = raw.speaker === 'host_b' ? 'host_b' : 'host_a';
  const durationRaw =
    typeof raw.durationSec === 'number' && Number.isFinite(raw.durationSec) && raw.durationSec > 0
      ? Math.round(raw.durationSec)
      : Math.max(8, Math.round((String(raw.text ?? '').length || 40) / 4.2));
  return {
    index: typeof raw.index === 'number' && Number.isFinite(raw.index) ? raw.index : idx,
    speaker,
    speakerName:
      raw.speakerName && String(raw.speakerName).trim()
        ? String(raw.speakerName)
        : speaker === 'host_a'
          ? '林深（主讲）'
          : '苏澄（追问）',
    text: raw.text ? String(raw.text) : '',
    durationSec: durationRaw,
    conceptId: raw.conceptId ? String(raw.conceptId) : fallbackConceptId,
  };
}

function normalizeQuizItem(raw: Partial<FeynmanQuizItem>, idx: number): FeynmanQuizItem {
  const options =
    Array.isArray(raw.options) && raw.options.length >= 2
      ? raw.options.map(String)
      : ['选项 A', '选项 B', '选项 C', '选项 D'];
  const answerIndex =
    typeof raw.answerIndex === 'number' &&
    Number.isInteger(raw.answerIndex) &&
    raw.answerIndex >= 0 &&
    raw.answerIndex < options.length
      ? raw.answerIndex
      : 0;
  return {
    quizId: raw.quizId ? String(raw.quizId) : `q${idx + 1}`,
    question: raw.question ? String(raw.question) : `核心概念理解抽查 ${idx + 1}`,
    options,
    answerIndex,
    explanation: raw.explanation ? String(raw.explanation) : '请结合原文出处核对关键前提与因果关系。',
    front: raw.front ? String(raw.front) : String(raw.question ?? `知识点卡片 ${idx + 1}`),
    back: raw.back ? String(raw.back) : String(raw.explanation ?? options[answerIndex] ?? ''),
  };
}

function normalizeSynthesizeResponse(
  raw: Partial<DojoSynthesizeResponse>,
  fallbackGoalId: string,
  fallbackGoalTitle: string,
): DojoSynthesizeResponse {
  const concepts = Array.isArray(raw.concepts) ? raw.concepts.map(normalizeConcept) : [];
  const firstConceptId = concepts[0]?.id ?? 'c1';
  const edges: DojoEdge[] = Array.isArray(raw.edges)
    ? raw.edges.map((edge) => ({
        source: String(edge.source ?? ''),
        target: String(edge.target ?? ''),
        label: edge.label ? String(edge.label) : '关联',
      }))
    : [];
  const podcastScript = Array.isArray(raw.podcastScript)
    ? raw.podcastScript.map((turn, idx) => normalizePodcastTurn(turn, idx, firstConceptId))
    : [];
  const quizItems = Array.isArray(raw.quizItems) ? raw.quizItems.map(normalizeQuizItem) : [];
  return {
    goalId: raw.goalId ? String(raw.goalId) : fallbackGoalId,
    goalTitle: raw.goalTitle ? String(raw.goalTitle) : fallbackGoalTitle,
    generatedAt: raw.generatedAt ? String(raw.generatedAt) : new Date().toISOString(),
    concepts,
    edges,
    podcastScript,
    quizItems,
    studyBrief: raw.studyBrief ? String(raw.studyBrief) : '已结合目标路线与参考资料整理完成伴学图谱与双人导学脚本。',
  };
}

function normalizeAskResponse(raw: Partial<DojoAskResponse>): DojoAskResponse {
  const citations: DojoCitation[] = Array.isArray(raw.citations)
    ? raw.citations.map((c) => ({
        label: c.label ? String(c.label) : '学习资料出处',
        excerpt: c.excerpt ? String(c.excerpt) : '',
        type: c.type === 'log' || c.type === 'source' ? c.type : 'task',
      }))
    : [];
  const flashcard: DojoFlashcardDraft = {
    front: raw.suggestedFlashcard?.front ? String(raw.suggestedFlashcard.front) : '本轮问答核心结论是什么？',
    back: raw.suggestedFlashcard?.back
      ? String(raw.suggestedFlashcard.back)
      : String(raw.answer ?? '').slice(0, 140),
  };
  return {
    answer: raw.answer ? String(raw.answer) : '当前资料中未检索到直接对应的结论。',
    citations,
    suggestedFlashcard: flashcard,
  };
}

// ---------------------------------------------------------------------------
// High-fidelity local synthesis & grounded Q&A fallback (zero dev jargon)
// ---------------------------------------------------------------------------

interface SeedBundle {
  goalTitle: string;
  studyBrief: string;
  concepts: DojoConcept[];
  edges: DojoEdge[];
  podcastScript: PodcastTurn[];
  quizItems: FeynmanQuizItem[];
}

const SEED_BUNDLES: Record<string, SeedBundle> = {
  goal_python_async: {
    goalTitle: 'Python 异步架构与高并发实战',
    studyBrief:
      '本期伴学聚焦「事件循环机制 → 协程并发控制 → 背压与限流保护 → 取消安全与连接回收」四层知识主干。结合近期执行进度，前两节掌握度已达八成，建议重点巩固背压限流与结构化取消边界。',
    concepts: [
      {
        id: 'c1',
        label: '事件循环与非阻塞 I/O',
        stageTitle: '阶段一 · 底层调度',
        mastery: 0.86,
        summary:
          '事件循环在单线程内通过多路复用监听网络与文件句柄，只有当协程遇到 await 主动挂起时，控制权才会交给就绪队列中的下一个任务。任何同步阻塞函数都会拖慢整条调度链。',
        sourceRef: '任务 01 · 事件循环剖析与阻塞排查实验',
        relatedIds: ['c2', 'c3'],
      },
      {
        id: 'c2',
        label: '协程调度与任务组',
        stageTitle: '阶段二 · 并发编排',
        mastery: 0.78,
        summary:
          '使用 TaskGroup 组织同生命周期的子协程，可将并发任务的启动、异常传播与统一退出绑定在同一作用域内，避免零散 create_task 带来的孤儿任务泄漏。',
        sourceRef: '任务 03 · 异步批量抓取重构与超时测试',
        relatedIds: ['c1', 'c4', 'c5'],
      },
      {
        id: 'c3',
        label: '信号量与有界队列背压',
        stageTitle: '阶段三 · 稳定性防线',
        mastery: 0.58,
        summary:
          '在高吞吐场景下，如果生产者持续投递而消费者来不及落库，内存会迅速膨胀。通过 Semaphore 限制并发扇出，并配合有界 Queue 形成天然背压，是稳住尾延迟的关键。',
        sourceRef: '执行日志 · 压测 500 并发时内存飙升复盘',
        relatedIds: ['c1', 'c4'],
      },
      {
        id: 'c4',
        label: '取消传播与资源回收',
        stageTitle: '阶段三 · 稳定性防线',
        mastery: 0.52,
        summary:
          '协程收到 CancelledError 时必须在 finally 中完成连接归还与锁释放，切勿吞掉取消异常；对于必须完成的收尾落盘动作，应使用短时保护窗口避免半写入。',
        sourceRef: '任务 05 · 断连优雅退出与连接池泄漏检查',
        relatedIds: ['c2', 'c3', 'c5'],
      },
      {
        id: 'c5',
        label: '异步连接池与观测指标',
        stageTitle: '阶段四 · 线上可观测',
        mastery: 0.69,
        summary:
          '通过监控事件循环滞后时长、等待队列深度与连接池借用耗时，可以在服务雪崩前提前发现慢查询或误入主线程的 CPU 密集计算。',
        sourceRef: '任务 06 · 异步延迟埋点与看板巡检',
        relatedIds: ['c2', 'c4'],
      },
    ],
    edges: [
      { source: 'c1', target: 'c2', label: '调度基础' },
      { source: 'c1', target: 'c3', label: '流量约束' },
      { source: 'c2', target: 'c4', label: '异常取消' },
      { source: 'c3', target: 'c4', label: '过载熔断' },
      { source: 'c2', target: 'c5', label: '指标采集' },
      { source: 'c4', target: 'c5', label: '连接守护' },
    ],
    podcastScript: [
      {
        index: 0,
        speaker: 'host_a',
        speakerName: '林深（主讲）',
        text: '欢迎来到今天的深度伴学。这周你在异步架构这条线上推进得很快，我们先从最底层的问题切入：为什么单线程事件循环能扛住上千条连接，却怕一个不起眼的同步函数？',
        durationSec: 15,
        conceptId: 'c1',
      },
      {
        index: 1,
        speaker: 'host_b',
        speakerName: '苏澄（追问）',
        text: '我正好想替大家问一句：很多人以为加上 async 关键字就会自动变快，结果一调用同步请求库，整个接口反而卡死了，原因是不是就在控制权没有交回循环？',
        durationSec: 14,
        conceptId: 'c1',
      },
      {
        index: 2,
        speaker: 'host_a',
        speakerName: '林深（主讲）',
        text: '没错，协程是协作式多任务。只有遇到真正的非阻塞 await，事件循环才能切去处理别人。接着看第二层，当你同时发起几十个协程时，怎么避免它们散落失控？答案是用任务组做结构化并发。',
        durationSec: 16,
        conceptId: 'c2',
      },
      {
        index: 3,
        speaker: 'host_b',
        speakerName: '苏澄（追问）',
        text: '我记得你上次压测复盘里提到，五百并发一进来内存就直往上窜。那任务组之外，是不是还得靠信号量和有界队列把入口节奏稳住？',
        durationSec: 13,
        conceptId: 'c3',
      },
      {
        index: 4,
        speaker: 'host_a',
        speakerName: '林深（主讲）',
        text: '非常精准！这就是背压机制的核心：当下游消费慢下来时，有界队列会把等待传导回上游，再用信号量封住最大并发度，系统宁可温和排队，也绝不把内存撑爆。',
        durationSec: 15,
        conceptId: 'c3',
      },
      {
        index: 5,
        speaker: 'host_b',
        speakerName: '苏澄（追问）',
        text: '如果中途某个上游超时触发取消，子协程正在写数据库或者占着连接池，这时候如果直接捕获所有异常会不会埋下隐患？',
        durationSec: 13,
        conceptId: 'c4',
      },
      {
        index: 6,
        speaker: 'host_a',
        speakerName: '林深（主讲）',
        text: '千万不要吞掉取消信号。正确做法是在 finally 里释放连接并让取消继续向上传播，这样任务组才能干净收尾，不会留下悄悄耗尽连接池的幽灵协程。',
        durationSec: 15,
        conceptId: 'c4',
      },
      {
        index: 7,
        speaker: 'host_b',
        speakerName: '苏澄（追问）',
        text: '最后收个尾吧，如果上线后想第一时间发现循环被阻塞了，我们最该盯住哪两项观测指标？',
        durationSec: 11,
        conceptId: 'c5',
      },
      {
        index: 8,
        speaker: 'host_a',
        speakerName: '林深（主讲）',
        text: '盯住事件循环滞后毫秒数和连接池等待队列长度。前者一旦抬头，说明有同步代码混进了主循环；后者持续升高，就该回看背压阈值。听完这期，顺手做完下面几道费曼抽查题巩固一下吧。',
        durationSec: 16,
        conceptId: 'c5',
      },
    ],
    quizItems: [
      {
        quizId: 'q_async_1',
        question: '在单线程事件循环中误调用耗时的同步网络请求，最直接的后果是什么？',
        options: [
          '仅当前协程变慢，其余并发协程不受影响',
          '整个事件循环被阻塞，同线程内所有就绪协程都无法被调度',
          'Python 会自动将该函数移交给后台线程池执行',
          '只会增加少量内存开销，不改变整体吞吐量',
        ],
        answerIndex: 1,
        explanation:
          '事件循环依赖协作式挂起（await）。同步阻塞调用不会交出线程控制权，导致同一事件循环内全部协程停摆，直到该阻塞调用返回。',
        front: '为什么在 asyncio 事件循环中调用同步阻塞 I/O 会拖垮整个服务？',
        back: '协程依赖 await 主动让出控制权；同步阻塞调用会独占事件循环线程，导致所有就绪协程全部停顿、尾延迟飙升。',
      },
      {
        quizId: 'q_async_2',
        question: '高并发抓取场景中，同时引入有界队列与信号量的核心目的是什么？',
        options: [
          '让协程绕过 GIL 实现多核并行计算',
          '消除所有网络超时异常',
          '建立背压机制并限制并发扇出，防止内存膨胀与下游被打垮',
          '替代数据库连接池的事务隔离级别',
        ],
        answerIndex: 2,
        explanation:
          '有界队列可在消费变慢时向生产者反压减速，信号量则限制瞬时并发请求数，二者组合能守住内存与尾延迟底线。',
        front: '高并发异步系统中「有界队列 + 信号量」如何形成背压保护？',
        back: '信号量限制下游并发上限，有界队列在积压时阻塞生产者继续投递，从而将过载压力温和传导回入口，避免内存溢出。',
      },
      {
        quizId: 'q_async_3',
        question: '当协程收到取消信号（CancelledError）时，以下哪项处理最符合工程规范？',
        options: [
          '捕获 Exception 并静默忽略，让协程继续执行完',
          '在 finally 中清理连接与锁资源，然后继续向上传播取消信号',
          '立即退出整个进程以防数据不一致',
          '新建一个无限循环重试当前请求',
        ],
        answerIndex: 1,
        explanation:
          '静默吞掉取消信号会破坏结构化并发的退出约定，导致任务组无法及时收敛；应在清理资源后保留取消传播。',
        front: '协程捕获 CancelledError 时的正确清理原则是什么？',
        back: '在 finally 中释放连接、文件与锁资源，且绝不吞掉取消信号，确保任务组能正常终止并回收上下文。',
      },
    ],
  },
  goal_rag_systems: {
    goalTitle: '检索增强与可控推理系统精研',
    studyBrief:
      '本期伴学梳理了「语义切片 → 混合检索融合 → 交叉重排 → 证据绑定拒答」完整链路。图谱右侧已标注当前薄弱环节为重排延迟与引用忠实度评估，适合结合播客边听边复盘。',
    concepts: [
      {
        id: 'r1',
        label: '结构感知语义分块',
        stageTitle: '阶段一 · 语料预处理',
        mastery: 0.84,
        summary:
          '按标题层级与自然段切分文档并保留适度重叠窗口，避免将定义与限定条件拆散在不同片段中，是降低检索断章取义的第一道关口。',
        sourceRef: '任务 01 · 文档切片策略对比实验',
        relatedIds: ['r2', 'r3'],
      },
      {
        id: 'r2',
        label: '稠密与稀疏混合检索',
        stageTitle: '阶段二 · 召回融合',
        mastery: 0.74,
        summary:
          '向量相似度擅长捕捉同义表达，关键词倒排擅长锁定专有名词、指标与编号；利用倒数排名融合（RRF）可将两路优势稳定合并。',
        sourceRef: '任务 02 · 双路召回与 RRF 评测报告',
        relatedIds: ['r1', 'r3'],
      },
      {
        id: 'r3',
        label: '交叉编码器精细重排',
        stageTitle: '阶段三 · 精排提纯',
        mastery: 0.61,
        summary:
          '对初筛前三十条候选片段执行问题与段落的联合注意力打分，仅将最相关的三至五条送入上下文窗口，既压缩干扰噪声又节省推理成本。',
        sourceRef: '执行日志 · 重排截断阈值压测记录',
        relatedIds: ['r2', 'r4'],
      },
      {
        id: 'r4',
        label: '引用忠实度与证据拒答',
        stageTitle: '阶段四 · 零幻觉防线',
        mastery: 0.55,
        summary:
          '要求每条核心结论显式挂钩出处片段，并在检索置信度低于阈值时诚实说明资料未覆盖，从机制上抑制模型凭空编造。',
        sourceRef: '任务 04 · 幻觉率抽检与拒答用例集',
        relatedIds: ['r3'],
      },
    ],
    edges: [
      { source: 'r1', target: 'r2', label: '索引输入' },
      { source: 'r2', target: 'r3', label: '候选精排' },
      { source: 'r3', target: 'r4', label: '证据注入' },
    ],
    podcastScript: [
      {
        index: 0,
        speaker: 'host_a',
        speakerName: '林深（主讲）',
        text: '今天我们来拆解检索增强系统里最容易被低估的四个环节。很多人一上来就换更大的模型，却忽略了文档切块如果把条件和结论劈成两半，后面再强也很难答准。',
        durationSec: 15,
        conceptId: 'r1',
      },
      {
        index: 1,
        speaker: 'host_b',
        speakerName: '苏澄（追问）',
        text: '对，我之前做评测也遇到过，固定按五百字硬切之后，专有名词和公式说明常常失散。那切好块之后，为什么单靠向量检索还是会漏掉关键条款？',
        durationSec: 14,
        conceptId: 'r2',
      },
      {
        index: 2,
        speaker: 'host_a',
        speakerName: '林深（主讲）',
        text: '因为向量擅长模糊语义，却对精确编号、函数名和冷门术语不敏感。把关键词检索和向量检索做倒数排名融合，召回稳定性立刻上一个台阶。',
        durationSec: 14,
        conceptId: 'r2',
      },
      {
        index: 3,
        speaker: 'host_b',
        speakerName: '苏澄（追问）',
        text: '可两路一合起来，候选片段动辄二三十条，全塞给大模型既慢又容易分心，所以才需要精排把最硬核的几条挑出来？',
        durationSec: 12,
        conceptId: 'r3',
      },
      {
        index: 4,
        speaker: 'host_a',
        speakerName: '林深（主讲）',
        text: '正是如此。交叉重排就像编辑审稿，逐条对照问题和原文做精筛，再把留下的几条证据绑定到最终回答上——没证据就坦诚说明资料未提及，这才是真正的零幻觉体验。',
        durationSec: 16,
        conceptId: 'r4',
      },
    ],
    quizItems: [
      {
        quizId: 'q_rag_1',
        question: '为什么在生产级检索系统中常用「向量检索 + 关键词检索 + RRF 融合」而非单一向量检索？',
        options: [
          '关键词检索可以完全替代向量模型的语义理解',
          '二者互补：向量捕捉同义语义，关键词精确命中专有名词与编号，RRF 无需调参即可稳健融合',
          'RRF 融合可以自动缩短原始文档长度',
          '单一向量检索无法支持中文分词',
        ],
        answerIndex: 1,
        explanation:
          '稠密向量擅长泛化语义，稀疏关键词擅长精确字面匹配；倒数排名融合基于名次而非原始分数尺度，兼顾稳健性与召回率。',
        front: '混合检索中 RRF 融合的核心优势是什么？',
        back: '将向量检索的语义泛化能力与关键词检索的精确匹配能力按排名融合，无需校准异构分值尺度即可显著提升召回稳定性。',
      },
      {
        quizId: 'q_rag_2',
        question: '当检索到的候选文档均与用户提问弱相关时，零幻觉伴学问答最恰当的行为是？',
        options: [
          '凭模型预训练记忆补全一段听起来合理的答案',
          '随机挑选得分最高的两段作为引用凑数',
          '明确告知当前资料未覆盖该问题，并提示可补充参考文档',
          '自动延长上下文窗口直到生成足够字数',
        ],
        answerIndex: 2,
        explanation:
          '证据不足时坦诚拒答并引导补充材料，能守住可信度底线，避免误导学习者记住未经证实的细节。',
        front: '零幻觉问答系统在检索证据不足时应遵循什么原则？',
        back: '诚实说明当前目标资料与讲义未覆盖该问题，拒绝凭空补全，并提示用户补充参考资料或细化提问。',
      },
    ],
  },
  goal_thesis_prep: {
    goalTitle: '智能体规划系统设计与答辩演练',
    studyBrief:
      '本期伴学面向答辩现场高频追问，串联「神经符号解耦 → 冲突核心诊断 → 先审后写事务保护」三条核心论点，帮助你用三分钟讲透技术深度与真实用户价值。',
    concepts: [
      {
        id: 't1',
        label: '神经符号双引擎解耦',
        stageTitle: '论点一 · 系统架构',
        mastery: 0.9,
        summary:
          '由语言模型承担非结构化目标理解与拆解，由约束求解器严格把控每周工时上限与前置依赖，彻底消除大模型直接排期时的时间算术幻觉。',
        sourceRef: '论文第三章 · 混合规划架构设计',
        relatedIds: ['t2', 't3'],
      },
      {
        id: 't2',
        label: '最小冲突核心可解释松弛',
        stageTitle: '论点二 · 可解释性',
        mastery: 0.76,
        summary:
          '当截止日与可用时间发生不可行冲突时，系统自动定位最小冲突约束集合，并给出顺延次要任务或微调容量等直观备选方案，让用户一眼看懂为何超载。',
        sourceRef: '论文第四章 · 不可行排期诊断与反事实建议',
        relatedIds: ['t1', 't3'],
      },
      {
        id: 't3',
        label: '先审后写与完成态锁定',
        stageTitle: '论点三 · 工程可靠性',
        mastery: 0.82,
        summary:
          '任何智能体生成的排期改动都先沉淀为可逐条对比的待审方案，经用户确认后单事务落库，同时强制保护已完成任务与历史执行日志不被覆盖。',
        sourceRef: '答辩演示脚本 · 变更确认与回滚安全验证',
        relatedIds: ['t1', 't2'],
      },
    ],
    edges: [
      { source: 't1', target: 't2', label: '冲突解释' },
      { source: 't1', target: 't3', label: '安全落库' },
      { source: 't2', target: 't3', label: '解套提案' },
    ],
    podcastScript: [
      {
        index: 0,
        speaker: 'host_a',
        speakerName: '林深（主讲）',
        text: '答辩现场评委最常抛出的第一个问题往往是：你们的系统跟直接把目标发给聊天大模型有什么本质区别？这一题最稳的切入点就是神经符号双引擎解耦。',
        durationSec: 15,
        conceptId: 't1',
      },
      {
        index: 1,
        speaker: 'host_b',
        speakerName: '苏澄（追问）',
        text: '对，如果评委顺着追问，那排不下的时候系统是不是直接报错甩给用户？我觉得这里刚好可以自然引出最小冲突核心诊断。',
        durationSec: 13,
        conceptId: 't2',
      },
      {
        index: 2,
        speaker: 'host_a',
        speakerName: '林深（主讲）',
        text: '完全正确。我们不只告诉用户排期冲突，还能精准指出是哪两三条硬约束撞在一起，并给出几套无需加班的顺延方案供挑选。',
        durationSec: 14,
        conceptId: 't2',
      },
      {
        index: 3,
        speaker: 'host_b',
        speakerName: '苏澄（追问）',
        text: '还有工程可靠性这一关：如果智能体帮我改了十几个任务，会不会不小心把我早就做完的任务冲掉？',
        durationSec: 11,
        conceptId: 't3',
      },
      {
        index: 4,
        speaker: 'host_a',
        speakerName: '林深（主讲）',
        text: '这就是先审后写和完成态锁定的价值：所有改动先做逐条对比，已完成记录铁锁保留，用户拍板后才在单事务内统一切换，安全感拉满。',
        durationSec: 14,
        conceptId: 't3',
      },
    ],
    quizItems: [
      {
        quizId: 'q_thesis_1',
        question: '答辩时若被问到「为何不让大模型直接输出最终日程表」，最具说服力的架构回答是？',
        options: [
          '因为大模型的响应速度略慢于数据库查询',
          '语言模型擅长语义拆解但缺乏严格算术与全局约束保证，引入约束求解器可确保工时与依赖零冲突',
          '因为约束求解器不需要任何用户输入即可自动生成目标',
          '这样可以减少前端页面的组件数量',
        ],
        answerIndex: 1,
        explanation:
          '将语言模型的语义理解能力与求解器的硬约束验证解耦，才能同时做到懂意图又算得准。',
        front: '神经符号规划架构相比纯大模型排期的核心优势是什么？',
        back: '大模型负责意图拆解与草案生成，求解器负责硬容量与前置依赖约束验证，消除时间算术幻觉并支持冲突定位。',
      },
      {
        quizId: 'q_thesis_2',
        question: '系统如何在支持智能体批量重排的同时，避免误改用户已经完成的进度？',
        options: [
          '禁止用户对已创建的目标再次发起重排',
          '将改动先写入待审方案，强制锁定已完成任务不可修改，用户确认后单事务生效',
          '仅在浏览器本地保存改动而不写入后端',
          '每次重排前清空全部历史记录重新开始',
        ],
        answerIndex: 1,
        explanation:
          '待审对比 + 完成态强制保留 + 单事务原子提交，构成了可控智能体落库的完整安全护栏。',
        front: '智能体批量调整计划时如何保证已完成进度绝对安全？',
        back: '采用先审后写机制：全部修改先进入待审对比，已完成任务被强锁保留，经用户明确确认后才在单事务内落库。',
      },
    ],
  },
};

function extractNoteSnippets(sourceText: string): string[] {
  return sourceText
    .split(/\n+/)
    .map((line) => line.replace(/^#+\s*/, '').replace(/^[-*\d.、]+\s*/, '').trim())
    .filter((line) => line.length >= 10);
}

function buildFallbackSynthesis(
  goalId: string,
  goalTitle: string,
  sourceText: string,
  style: DojoStyleMode,
): DojoSynthesizeResponse {
  const seed = SEED_BUNDLES[goalId] ?? SEED_BUNDLES.goal_python_async;
  const resolvedTitle = goalTitle.trim() || seed.goalTitle;
  const concepts = seed.concepts.map((item) => ({ ...item, relatedIds: [...item.relatedIds] }));
  const edges = seed.edges.map((item) => ({ ...item }));
  const podcastScript = seed.podcastScript.map((item) => ({ ...item }));
  const quizItems = seed.quizItems.map((item) => ({ ...item, options: [...item.options] }));
  let studyBrief = seed.studyBrief;

  const trimmedSource = sourceText.trim();
  if (trimmedSource.length > 0) {
    const snippets = extractNoteSnippets(trimmedSource);
    const primarySnippet = snippets[0] ?? trimmedSource.slice(0, 88);
    const customLabel =
      primarySnippet.length > 14 ? `${primarySnippet.slice(0, 12)}要点` : primarySnippet;
    const anchorConcept = concepts[concepts.length - 1];
    const customId = 'c_user_note';
    concepts.push({
      id: customId,
      label: customLabel,
      stageTitle: '补充参考资料',
      mastery: 0.48,
      summary: snippets.slice(0, 2).join(' ') || trimmedSource.slice(0, 160),
      sourceRef: '用户粘贴参考资料 · 原文提炼',
      relatedIds: anchorConcept ? [anchorConcept.id] : [],
    });
    if (anchorConcept) {
      anchorConcept.relatedIds = [...anchorConcept.relatedIds, customId];
      edges.push({
        source: anchorConcept.id,
        target: customId,
        label: '讲义延伸',
      });
    }
    const nextIdx = podcastScript.length;
    podcastScript.push(
      {
        index: nextIdx,
        speaker: 'host_b',
        speakerName: '苏澄（追问）',
        text: `结合你刚刚贴进来的参考资料，里面特别提到了「${primarySnippet.slice(0, 42)}」，这部分和前面主干该怎么串联起来理解？`,
        durationSec: 13,
        conceptId: customId,
      },
      {
        index: nextIdx + 1,
        speaker: 'host_a',
        speakerName: '林深（主讲）',
        text: `这段补充笔记刚好补齐了落地细节。建议你把它和「${anchorConcept?.label ?? concepts[0].label}」对照着看，并在下方问答区直接追问易混点，顺手存成记忆卡。`,
        durationSec: 15,
        conceptId: customId,
      },
    );
    studyBrief = `${studyBrief} 同时已吸收你粘贴的参考资料（共 ${trimmedSource.length} 字），新增「${customLabel}」节点并融入播客尾声解读。`;
  }

  if (style === 'feynman_coach' && podcastScript.length > 0) {
    podcastScript[0] = {
      ...podcastScript[0],
      text: `今天我们切换到费曼抽查模式：听完每段讲解后，试着用自己的话复述给零基础同伴听。先看第一个核心问题：${concepts[0]?.label ?? '核心原理'}为什么是整条路线的地基？`,
    };
  }

  return {
    goalId,
    goalTitle: resolvedTitle,
    generatedAt: new Date().toISOString(),
    concepts,
    edges,
    podcastScript,
    quizItems,
    studyBrief,
  };
}

function tokenizeQuery(text: string): string[] {
  const cleaned = text
    .toLowerCase()
    .replace(/[？?！!。，,、：:；;（）()「」""''\s]+/g, ' ')
    .trim();
  const rawTokens = cleaned.split(' ').filter(Boolean);
  const expanded: string[] = [];
  for (const token of rawTokens) {
    if (token.length >= 2) expanded.push(token);
    if (/[\u4e00-\u9fa5]/.test(token) && token.length > 2) {
      for (let i = 0; i < token.length - 1; i += 1) {
        expanded.push(token.slice(i, i + 2));
      }
    }
  }
  return Array.from(new Set(expanded));
}

function scoreMatch(haystack: string, tokens: string[]): number {
  const lower = haystack.toLowerCase();
  let score = 0;
  for (const token of tokens) {
    if (lower.includes(token)) {
      score += token.length >= 3 ? 3 : 1;
    }
  }
  return score;
}

function buildFallbackAskResponse(
  goalId: string,
  question: string,
  sourceText: string,
  activeConcepts?: DojoConcept[],
): DojoAskResponse {
  const seed = SEED_BUNDLES[goalId] ?? SEED_BUNDLES.goal_python_async;
  const concepts = activeConcepts && activeConcepts.length > 0 ? activeConcepts : seed.concepts;
  const tokens = tokenizeQuery(question);

  const scoredConcepts = concepts
    .map((concept) => ({
      concept,
      score: scoreMatch(`${concept.label} ${concept.summary} ${concept.stageTitle} ${concept.sourceRef}`, tokens),
    }))
    .sort((a, b) => b.score - a.score);

  const noteSnippets = extractNoteSnippets(sourceText);
  const scoredNotes = noteSnippets
    .map((snippet) => ({ snippet, score: scoreMatch(snippet, tokens) }))
    .sort((a, b) => b.score - a.score);

  const citations: DojoCitation[] = [];
  const bestNote = scoredNotes[0];
  if (bestNote && bestNote.score > 0) {
    citations.push({
      label: '粘贴参考资料 · 原文段落',
      excerpt: bestNote.snippet.slice(0, 120),
      type: 'source',
    });
  }

  const matchedConcepts = scoredConcepts.filter((entry) => entry.score > 0).slice(0, 2);
  for (const entry of matchedConcepts) {
    const isLog = entry.concept.sourceRef.includes('日志');
    citations.push({
      label: entry.concept.sourceRef,
      excerpt: entry.concept.summary.slice(0, 120),
      type: isLog ? 'log' : 'task',
    });
  }

  if (citations.length === 0) {
    const fallbackConcept = concepts[0];
    return {
      answer:
        `当前目标路线与已粘贴的参考资料中，暂未检索到直接回答「${question.trim()}」的原文依据。为避免凭空臆测，建议在顶部抽屉粘贴相关讲义或论文段落后再试；也可以先围绕当前图谱中的「${fallbackConcept?.label ?? '核心概念'}」展开追问。`,
      citations: fallbackConcept
        ? [
            {
              label: fallbackConcept.sourceRef,
              excerpt: `当前可查主干概念：${fallbackConcept.label}——${fallbackConcept.summary.slice(0, 76)}`,
              type: 'task',
            },
          ]
        : [],
      suggestedFlashcard: {
        front: `围绕「${fallbackConcept?.label ?? '当前目标'}」，最需要验证的前提边界是什么？`,
        back: fallbackConcept?.summary ?? '请先补充对应讲义段落以生成精准记忆卡。',
      },
    };
  }

  const leadConcept = matchedConcepts[0]?.concept ?? concepts[0];
  const answerParts: string[] = [];
  if (matchedConcepts.length > 0) {
    answerParts.push(
      `结合当前目标资料中的「${leadConcept.label}」来看：${leadConcept.summary}`,
    );
  }
  if (bestNote && bestNote.score > 0) {
    answerParts.push(`你粘贴的参考资料也进一步印证了这一点：${bestNote.snippet}`);
  }
  if (matchedConcepts[1]) {
    answerParts.push(
      `延伸关联方面，可与「${matchedConcepts[1].concept.label}」配合理解：${matchedConcepts[1].concept.summary}`,
    );
  }

  return {
    answer: answerParts.join('\n\n'),
    citations,
    suggestedFlashcard: {
      front: question.trim().endsWith('？') || question.trim().endsWith('?') ? question.trim() : `${question.trim()}？`,
      back: `${leadConcept.label}：${leadConcept.summary}`,
    },
  };
}

// Local idempotent dedup cache for offline SM-2 save fallback
const savedFrontCache = new Map<string, string>();

function buildFallbackSaveSm2(payload: DojoSaveSm2Request): DojoSaveSm2Response {
  const cardIds: string[] = [];
  let savedCount = 0;
  for (const card of payload.cards) {
    const normalizedFront = card.front.trim();
    if (!normalizedFront) continue;
    const key = `${payload.goalId}::${normalizedFront}`;
    const existingId = savedFrontCache.get(key);
    if (existingId) {
      cardIds.push(existingId);
    } else {
      const nextId = `card_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
      savedFrontCache.set(key, nextId);
      cardIds.push(nextId);
      savedCount += 1;
    }
  }
  return {
    savedCount: savedCount > 0 ? savedCount : cardIds.length,
    cardIds,
  };
}

export function resetKnowledgeStudioFallbackCache(): void {
  savedFrontCache.clear();
}

// ---------------------------------------------------------------------------
// Public API functions
// ---------------------------------------------------------------------------

export async function synthesizeDojoStudio(
  goalId: string,
  payload: DojoSynthesizeRequest,
  goalTitle = '',
): Promise<DojoRequestMeta<DojoSynthesizeResponse>> {
  const safeGoalId = goalId.trim() || DEFAULT_DOJO_GOALS[0].id;
  if (isMockMode()) {
    return {
      data: buildFallbackSynthesis(safeGoalId, goalTitle, payload.sourceText, payload.style),
      fromFallback: true,
    };
  }
  try {
    const raw = await postJson<Partial<DojoSynthesizeResponse>>(
      `/dojo/goals/${encodeURIComponent(safeGoalId)}/synthesize`,
      payload,
    );
    return {
      data: normalizeSynthesizeResponse(raw, safeGoalId, goalTitle || safeGoalId),
      fromFallback: false,
    };
  } catch (error) {
    if (shouldFallback(error)) {
      return {
        data: buildFallbackSynthesis(safeGoalId, goalTitle, payload.sourceText, payload.style),
        fromFallback: true,
      };
    }
    throw error;
  }
}

export async function askDojoQuestion(
  goalId: string,
  payload: DojoAskRequest,
  activeConcepts?: DojoConcept[],
): Promise<DojoRequestMeta<DojoAskResponse>> {
  const safeGoalId = goalId.trim() || DEFAULT_DOJO_GOALS[0].id;
  if (isMockMode()) {
    return {
      data: buildFallbackAskResponse(safeGoalId, payload.question, payload.sourceText, activeConcepts),
      fromFallback: true,
    };
  }
  try {
    const raw = await postJson<Partial<DojoAskResponse>>(
      `/dojo/goals/${encodeURIComponent(safeGoalId)}/ask`,
      payload,
    );
    return {
      data: normalizeAskResponse(raw),
      fromFallback: false,
    };
  } catch (error) {
    if (shouldFallback(error)) {
      return {
        data: buildFallbackAskResponse(safeGoalId, payload.question, payload.sourceText, activeConcepts),
        fromFallback: true,
      };
    }
    throw error;
  }
}

export async function saveDojoQuizToSm2(
  payload: DojoSaveSm2Request,
): Promise<DojoRequestMeta<DojoSaveSm2Response>> {
  const cleanedCards = payload.cards
    .map((card) => ({ front: card.front.trim(), back: card.back.trim() }))
    .filter((card) => card.front.length > 0 && card.back.length > 0);

  if (cleanedCards.length === 0) {
    return { data: { savedCount: 0, cardIds: [] }, fromFallback: false };
  }

  const normalizedPayload: DojoSaveSm2Request = {
    goalId: payload.goalId,
    taskId: payload.taskId ?? null,
    cards: cleanedCards,
  };

  if (isMockMode()) {
    const result = buildFallbackSaveSm2(normalizedPayload);
    emitDataMutatedEvent({
      domain: 'review_cards',
      goalId: normalizedPayload.goalId,
      savedCount: result.savedCount,
      cardIds: result.cardIds,
    });
    return { data: result, fromFallback: true };
  }

  try {
    const raw = await postJson<Partial<DojoSaveSm2Response>>('/dojo/quiz/save-sm2', normalizedPayload);
    const result: DojoSaveSm2Response = {
      savedCount:
        typeof raw.savedCount === 'number' && Number.isFinite(raw.savedCount)
          ? raw.savedCount
          : cleanedCards.length,
      cardIds: Array.isArray(raw.cardIds) ? raw.cardIds.map(String) : [],
    };
    emitDataMutatedEvent({
      domain: 'review_cards',
      goalId: normalizedPayload.goalId,
      savedCount: result.savedCount,
      cardIds: result.cardIds,
    });
    return { data: result, fromFallback: false };
  } catch (error) {
    if (shouldFallback(error)) {
      const result = buildFallbackSaveSm2(normalizedPayload);
      emitDataMutatedEvent({
        domain: 'review_cards',
        goalId: normalizedPayload.goalId,
        savedCount: result.savedCount,
        cardIds: result.cardIds,
      });
      return { data: result, fromFallback: true };
    }
    throw error;
  }
}
