import type {
  CouncilActionItemDto,
  CouncilActionType,
  CouncilApiResult,
  CouncilDeliberateRequestDto,
  CouncilDeliberateResponseDto,
  CouncilExpertDto,
  CouncilMode,
  CouncilRadarDto,
  CouncilRoundDto,
  CouncilToProposalRequestDto,
  CouncilToProposalResponseDto,
  ExpertId,
} from './types';

const BASE_URL = ((import.meta.env.VITE_API_BASE_URL as string | undefined) ?? '/api/v1').replace(
  /\/$/,
  '',
);

const FALLBACK_HTTP_STATUSES = new Set([401, 403, 404, 405, 500, 501, 502, 503, 504]);

function shouldFallbackForStatus(status: number): boolean {
  return status >= 500 || FALLBACK_HTTP_STATUSES.has(status);
}

const DEFAULT_RADAR_AXES = ['交付稳健', '精力可持续', '硬约束达标', '创新亮点', '返工风险低'];

export const COUNCIL_TOPIC_PRESETS: readonly string[] = [
  '答辩排练撞车：先保代码还是论文？',
  '本周超负荷 40%，哪些该果断顺延？',
  '备考与项目撞车，怎么分黄金时段？',
] as const;

class CouncilHttpError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'CouncilHttpError';
    this.status = status;
  }
}

export function readCsrfCookie(): string | null {
  if (typeof document === 'undefined' || !document.cookie) return null;
  const pairs = document.cookie.split(';');
  const candidates = ['XSRF-TOKEN', 'gr_csrf'];
  for (const target of candidates) {
    for (const pair of pairs) {
      const idx = pair.indexOf('=');
      if (idx === -1) continue;
      const key = pair.slice(0, idx).trim();
      if (key === target) {
        const raw = pair.slice(idx + 1).trim();
        if (raw) {
          try {
            return decodeURIComponent(raw);
          } catch {
            return raw;
          }
        }
      }
    }
  }
  return null;
}

export async function ensureCsrfToken(signal?: AbortSignal): Promise<string | null> {
  const existing = readCsrfCookie();
  if (existing) return existing;

  try {
    const res = await fetch(`${BASE_URL}/auth/csrf`, {
      method: 'GET',
      credentials: 'include',
      signal,
    });
    const refreshed = readCsrfCookie();
    if (refreshed) return refreshed;
    if (res.ok) {
      const payload = (await res.json().catch(() => null)) as
        | { csrfToken?: string; token?: string }
        | null;
      const token = payload?.csrfToken ?? payload?.token ?? null;
      if (typeof token === 'string' && token.trim().length > 0) {
        return token.trim();
      }
    }
  } catch (err) {
    if (isAbortError(err)) throw err;
  }

  return readCsrfCookie();
}

function isAbortError(err: unknown): boolean {
  return (
    (err instanceof DOMException && err.name === 'AbortError') ||
    (err instanceof Error && err.name === 'AbortError')
  );
}

function normalizeOptionalId(value?: string | null): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function normalizeExpertId(raw: unknown): ExpertId {
  if (raw === 'architect' || raw === 'critic' || raw === 'coach' || raw === 'actuary') {
    return raw;
  }
  return 'architect';
}

function normalizeActionType(raw: unknown): CouncilActionType {
  if (raw === 'keep' || raw === 'defer' || raw === 'split_5min' || raw === 'focus_now') {
    return raw;
  }
  return 'keep';
}

function clampConfidence(value: unknown, fallback = 0.86): number {
  if (typeof value !== 'number' || Number.isNaN(value)) return fallback;
  const normalized = value > 1 ? value / 100 : value;
  return Math.round(Math.max(0.5, Math.min(0.99, normalized)) * 100) / 100;
}

function clampScore(value: unknown, fallback = 82): number {
  if (typeof value !== 'number' || Number.isNaN(value)) return fallback;
  return Math.round(Math.max(20, Math.min(100, value)));
}

function normalizeDeliberateResponse(
  raw: Partial<CouncilDeliberateResponseDto> | null | undefined,
  req: CouncilDeliberateRequestDto,
): CouncilDeliberateResponseDto {
  const fallback = buildTopicDeliberation(req);
  if (!raw || typeof raw !== 'object') return fallback;

  const experts: CouncilExpertDto[] =
    Array.isArray(raw.experts) && raw.experts.length > 0
      ? raw.experts.map((item, idx) => {
          const fb = fallback.experts[idx] ?? fallback.experts[0];
          return {
            id: normalizeExpertId(item.id ?? fb.id),
            name: String(item.name || fb.name),
            role: String(item.role || fb.role),
            stance: String(item.stance || fb.stance),
            confidence: clampConfidence(item.confidence, fb.confidence),
          };
        })
      : fallback.experts;

  const rounds: CouncilRoundDto[] =
    Array.isArray(raw.rounds) && raw.rounds.length > 0
      ? raw.rounds.map((item, idx) => {
          const fb = fallback.rounds[idx] ?? fallback.rounds[0];
          const speakerId = normalizeExpertId(item.speakerId ?? fb.speakerId);
          return {
            round: item.round === 2 ? 2 : 1,
            speakerId,
            speakerName: String(item.speakerName || fb.speakerName),
            targetId: item.targetId ? normalizeExpertId(item.targetId) : null,
            claim: String(item.claim || fb.claim),
            evidence: String(item.evidence || fb.evidence),
            stanceTag: String(item.stanceTag || fb.stanceTag),
          };
        })
      : fallback.rounds;

  const axes =
    Array.isArray(raw.radar?.axes) && raw.radar.axes.length >= 3
      ? raw.radar.axes.map((a) => String(a))
      : fallback.radar.axes;
  const scores =
    Array.isArray(raw.radar?.scores) && raw.radar.scores.length === axes.length
      ? raw.radar.scores.map((s, idx) => clampScore(s, fallback.radar.scores[idx] ?? 84))
      : fallback.radar.scores.slice(0, axes.length);

  const actionItems: CouncilActionItemDto[] =
    Array.isArray(raw.consensus?.actionItems) && raw.consensus.actionItems.length > 0
      ? raw.consensus.actionItems.map((item) => ({
          title: String(item.title ?? '').trim() || '优先推进核心里程碑',
          actionType: normalizeActionType(item.actionType),
          taskId: normalizeOptionalId(item.taskId),
          deltaDays:
            typeof item.deltaDays === 'number' && !Number.isNaN(item.deltaDays)
              ? Math.round(item.deltaDays)
              : 0,
          minutes:
            typeof item.minutes === 'number' && !Number.isNaN(item.minutes)
              ? Math.max(5, Math.round(item.minutes))
              : 30,
        }))
      : fallback.consensus.actionItems;

  return {
    sessionId: String(raw.sessionId || fallback.sessionId),
    topic: String(raw.topic || req.topic),
    goalId: normalizeOptionalId(raw.goalId ?? req.goalId),
    durationMs:
      typeof raw.durationMs === 'number' && !Number.isNaN(raw.durationMs)
        ? Math.max(12, Math.round(raw.durationMs))
        : fallback.durationMs,
    experts,
    rounds,
    radar: { axes, scores },
    consensus: {
      headline: String(raw.consensus?.headline || fallback.consensus.headline),
      rationale: String(raw.consensus?.rationale || fallback.consensus.rationale),
      actionItems,
    },
  };
}

type TopicArchetype = 'defense' | 'overload' | 'exam' | 'general';

function detectTopicArchetype(topic: string): TopicArchetype {
  const lower = topic.toLowerCase();
  if (/答辩|论文|毕设|汇报|演示|ppt|开题|代码/.test(lower)) return 'defense';
  if (/超负荷|过载|排满|太多|顺延|砍掉|熬夜|撑不住|急救|精力/.test(lower)) return 'overload';
  if (/备考|复习|面试|算法|刷题|考研|考试|冲刺|撞车/.test(lower)) return 'exam';
  return 'general';
}

function formatBudgetHours(weeklyBudgetMinutes?: number | null): {
  hoursText: string;
  budgetMin: number;
} {
  const budgetMin =
    typeof weeklyBudgetMinutes === 'number' && weeklyBudgetMinutes >= 120
      ? Math.round(weeklyBudgetMinutes)
      : 540;
  const hours = Math.round((budgetMin / 60) * 10) / 10;
  return { hoursText: `${hours} 小时`, budgetMin };
}

function adjustRadarForMode(base: number[], mode: CouncilMode): CouncilRadarDto {
  const deltas: Record<CouncilMode, number[]> = {
    balanced: [0, 0, 0, 0, 0],
    debate: [-2, -9, +3, +8, -4],
    rescue: [-1, +10, -2, -9, +5],
  };
  const d = deltas[mode];
  return {
    axes: [...DEFAULT_RADAR_AXES],
    scores: base.map((val, idx) => clampScore(val + (d[idx] ?? 0))),
  };
}

export function buildTopicDeliberation(
  req: CouncilDeliberateRequestDto,
): CouncilDeliberateResponseDto {
  const topic = req.topic.trim() || COUNCIL_TOPIC_PRESETS[0];
  const mode: CouncilMode = req.mode ?? 'balanced';
  const archetype = detectTopicArchetype(topic);
  const { hoursText, budgetMin } = formatBudgetHours(req.weeklyBudgetMinutes);
  const focusBlockMin = Math.max(25, Math.min(60, Math.round(budgetMin / 12)));
  const sessionSuffix = `${archetype}_${mode}_${topic.length}`;
  const shortTopic = topic.length > 26 ? `${topic.slice(0, 26)}…` : topic;

  if (archetype === 'defense') {
    const modeHeadline: Record<CouncilMode, string> = {
      balanced: '先用 90 分钟锁死可运行核心演示主干，再切入论文核心章节并顺延 1 项次要美化',
      debate: '先立答辩评测红线：48 小时内压实主干代码与实验数据，论文紧扣评测指标同步产出',
      rescue: '立刻砍掉非答辩必需的新功能，只保 2 项硬交付并把论文拆成 5 分钟段落起步',
    };
    const modeRationale: Record<CouncilMode, string> = {
      balanced:
        '四位专家达成折中：答辩现场最怕主流程崩溃与结论空心，把核心代码收敛在可演示最小闭环后，实验数据即可直接反哺论文第四章，同时给每天留出 45 分钟低负荷排练缓冲。',
      debate:
        '经激烈交锋后采纳高标准交付线：评委首问必看真实指标与边界用例，因此代码主链路与量化评测不可割裂，通过压缩边缘页面微调换取更扎实的答辩说服力。',
      rescue:
        '本周新增排练已逼近精力上限，优先防止两头拉扯导致双双失守：立即冻结新需求，用最小可演示版本兜底，其余优化统统顺延至答辩复盘阶段。',
    };
    return {
      sessionId: `cnc_${sessionSuffix}`,
      topic,
      goalId: normalizeOptionalId(req.goalId),
      durationMs: mode === 'debate' ? 62 : mode === 'rescue' ? 44 : 51,
      experts: [
        {
          id: 'architect',
          name: '务实架构师',
          role: '主干交付与范围收敛',
          stance: mode === 'rescue' ? '冻结新需求，只保能跑通演示的主链路' : '先保核心代码可演示，砍掉装饰性分支',
          confidence: mode === 'debate' ? 0.93 : 0.91,
        },
        {
          id: 'critic',
          name: '严苛评委',
          role: '质量红线与现场追问',
          stance: mode === 'debate' ? '没有量化对比和论文论据，答辩三分钟就会被问穿' : '答辩不看代码行数，看论文与系统是否相互印证',
          confidence: mode === 'debate' ? 0.94 : 0.88,
        },
        {
          id: 'coach',
          name: '反内耗精力教练',
          role: '可持续节奏与防拖延',
          stance: mode === 'rescue' ? '别同时死磕两座大山，先切 5 分钟微步启动' : '高负荷周必须留出排练后恢复窗，否则次日效率腰斩',
          confidence: mode === 'rescue' ? 0.95 : 0.87,
        },
        {
          id: 'actuary',
          name: '排期精算师',
          role: '工时容量与缓冲测算',
          stance: `本周净预算 ${hoursText}，新增排练后必须顺延至少 1 项低权重任务`,
          confidence: 0.92,
        },
      ],
      rounds: [
        {
          round: 1,
          speakerId: 'architect',
          speakerName: '务实架构师',
          targetId: null,
          claim:
            mode === 'rescue'
              ? '现在立刻把代码范围锁死在答辩现场要走通的 3 个主场景，其余交互动画和边缘配置全部冻结，避免在最后 72 小时引入新的回退故障。'
              : '先把核心代码收口成一个稳定可演示的闭环版本，跑出真实耗时与指标截图；只要主干立住了，论文实验章节可以直接复用数据，不用返工重写。',
          evidence: '近 14 天执行记录显示：核心模块联调只剩 2 项阻断项，预计 90 分钟可稳定出图。',
          stanceTag: '收敛范围',
        },
        {
          round: 1,
          speakerId: 'critic',
          speakerName: '严苛评委',
          targetId: null,
          claim:
            mode === 'debate'
              ? '只闷头改代码是典型技术舒适区陷阱！答辩老师翻开论文先看问题定义、对比实验与局限性分析，论文若写得仓促，再好的代码也拿不到高分。'
              : '核心代码固然不能挂，但论文的架构图与对比数据如果拖到最后两天补写，论证逻辑一定会断层，必须在本周中段就产出可审阅初稿。',
          evidence: '答辩评分权重中论文结构与实验严谨度占 45%，临近截止补写返工率高达 62%。',
          stanceTag: '守住红线',
        },
        {
          round: 1,
          speakerId: 'coach',
          speakerName: '反内耗精力教练',
          targetId: null,
          claim:
            '答辩排练本身极其消耗表达与情绪精力。如果在高强度排练当晚再硬排 3 小时论文写作，大概率陷入反复删改的内耗，不如白天黄金时段攻坚、排练后只做轻整理。',
          evidence: '你的个人专注节律在上午 09:30–11:30 峰值最高（92 分），21:00 后深度写作完成率下降 38%。',
          stanceTag: '精力保护',
        },
        {
          round: 1,
          speakerId: 'actuary',
          speakerName: '排期精算师',
          targetId: null,
          claim: `按本周可用预算 ${hoursText} 与历史 1.28 倍乐观偏差校准，新增 2 次答辩排练（共 150 分钟）后，原计划已超载 24%，如果不顺延低优先级条目，周末必然透支。`,
          evidence: `当前待办真实工时约 ${Math.round((budgetMin * 1.24) / 60 * 10) / 10} 小时，存在 ${Math.round(budgetMin * 0.24)} 分钟硬缺口。`,
          stanceTag: '量化容量',
        },
        {
          round: 2,
          speakerId: 'critic',
          speakerName: '严苛评委',
          targetId: 'architect',
          claim:
            mode === 'debate'
              ? '我反对把论文无限后置给代码让路：架构师说的 90 分钟联调极易蔓延成两天打磨。必须给代码设硬截止线，到点无论是否完美都转入论文实验与结论写作。'
              : '同意先稳定主干演示，但要加一条硬约束：代码收口必须同步输出 3 组可放进论文的量化表格，禁止继续做答辩不展示的底层重构。',
          evidence: '历史记录中“无上限优化代码”平均导致论文写作顺延 2.6 天。',
          stanceTag: '设硬止损',
        },
        {
          round: 2,
          speakerId: 'coach',
          speakerName: '反内耗精力教练',
          targetId: 'critic',
          claim:
            '严苛评委的压力提醒很准，但把人逼到连续熬夜只会让现场答辩忘词卡壳。建议把论文最难下笔的“实验分析”拆成 1 个 5 分钟起步微步——先列 3 条数据结论提纲，彻底消除启动阻力。',
          evidence: '将超过 90 分钟的写作任务拆出 5 分钟提纲微步后，当天启动成功率提升至 86%。',
          stanceTag: '微步破冰',
        },
        {
          round: 2,
          speakerId: 'architect',
          speakerName: '务实架构师',
          targetId: 'actuary',
          claim:
            '接受精算师的容量硬缺口测算，我主动把“边缘设置页样式精修”和“额外导出格式适配”移出本周冲刺，直接释放 135 分钟给论文初稿与答辩讲稿。',
          evidence: '剥离 2 项非主干任务后，本周真实负荷回落至可用容量的 87%，回归安全区。',
          stanceTag: '主动做减法',
        },
        {
          round: 2,
          speakerId: 'actuary',
          speakerName: '排期精算师',
          targetId: 'coach',
          claim:
            '整合各位边界后方案成立：上午黄金时段连续 2 天做核心代码封板与实验数据导出，下午穿插排练并把论文拆块推进，顺延次要美化 3 天后，总体达标把握升至 92%。',
          evidence: `调整后总计 ${Math.round((budgetMin * 0.86) / 60 * 10) / 10} 小时，保留每日 45 分钟排练恢复缓冲。`,
          stanceTag: '方案闭环',
        },
      ],
      radar: adjustRadarForMode([90, 85, 95, 86, 91], mode),
      consensus: {
        headline: modeHeadline[mode],
        rationale: modeRationale[mode],
        actionItems: [
          {
            title: '锁定核心演示主链路并导出 3 组答辩对比数据',
            actionType: 'focus_now',
            taskId: null,
            deltaDays: 0,
            minutes: focusBlockMin,
          },
          {
            title: '将论文第四章拆为 5 分钟微步：先写 3 条核心实验结论提纲',
            actionType: 'split_5min',
            taskId: null,
            deltaDays: 0,
            minutes: 15,
          },
          {
            title: '完成答辩主干演示脚本与高频追问应答清单',
            actionType: 'keep',
            taskId: null,
            deltaDays: 0,
            minutes: 60,
          },
          {
            title: '次要页面动效微调与非演示分支重构顺延至答辩后',
            actionType: 'defer',
            taskId: null,
            deltaDays: mode === 'rescue' ? 5 : 3,
            minutes: 75,
          },
        ],
      },
    };
  }

  if (archetype === 'overload') {
    const modeHeadline: Record<CouncilMode, string> = {
      balanced: '立刻顺延 2 项低杠杆任务 4 天，把周负荷压回 85% 以内并保留 2 项关键推进',
      debate: '果断砍枝保干：严守 2 项硬截止目标，其余非阻塞任务全部移出本周队列',
      rescue: '启动 72 小时减负护航：清空本周 40% 冗余排期，今天只盯 1 件事加 5 分钟起步',
    };
    const modeRationale: Record<CouncilMode, string> = {
      balanced:
        '超负荷 40% 时继续硬撑只会触发多米诺顺延。四位专家一致同意先按截止风险与依赖深度排序，保留 2 项不可替代主线，把可缓冲条目干净移到下周初。',
      debate:
        '严苛评委与精算师逐条核对硬截止项后，剔除了 3 项看似忙碌但对里程碑贡献低于 15% 的事务，确保核心交付质量不被稀释。',
      rescue:
        '当前已触发连续疲劳预警，优先恢复掌控感：大幅削减并行线程，用 1 个立即可完成的小胜利重建推进节律。',
    };
    return {
      sessionId: `cnc_${sessionSuffix}`,
      topic,
      goalId: normalizeOptionalId(req.goalId),
      durationMs: mode === 'rescue' ? 39 : 54,
      experts: [
        {
          id: 'architect',
          name: '务实架构师',
          role: '主干交付与范围收敛',
          stance: '按依赖链路做剪枝，只留阻塞后续里程碑的关键节点',
          confidence: 0.9,
        },
        {
          id: 'critic',
          name: '严苛评委',
          role: '质量红线与现场追问',
          stance: '超载下每件事都做到 60 分，不如两件核心事做到 95 分',
          confidence: 0.89,
        },
        {
          id: 'coach',
          name: '反内耗精力教练',
          role: '可持续节奏与防拖延',
          stance: '超载 40% 必引发逃避型拖延，立刻清掉负罪感来源',
          confidence: 0.94,
        },
        {
          id: 'actuary',
          name: '排期精算师',
          role: '工时容量与缓冲测算',
          stance: `净预算 ${hoursText} 需砍掉至少 ${Math.round(budgetMin * 0.32)} 分钟才能回落安全带`,
          confidence: 0.95,
        },
      ],
      rounds: [
        {
          round: 1,
          speakerId: 'actuary',
          speakerName: '排期精算师',
          targetId: null,
          claim: `目前排期超出本周 ${hoursText} 净预算约 40%，计入历史工时偏差后实际完成概率不足 34%。必须立刻切出至少 3 项可后置任务，把利用率压到 85% 以下。`,
          evidence: `周容量超额 ${Math.round(budgetMin * 0.4)} 分钟，过往超额超 30% 的周次平均产生 4.2 次连锁顺延。`,
          stanceTag: '止损降载',
        },
        {
          round: 1,
          speakerId: 'coach',
          speakerName: '反内耗精力教练',
          targetId: null,
          claim:
            '清单越长、大脑越容易陷入“不知道从哪开始”的僵直状态。今天最该做的不是加班赶完，而是主动勾选出“本周明确不做”的列表，把注意力还给当下唯一主角。',
          evidence: '当日并行待办超过 5 项时，单日有效专注时长反降 27%。',
          stanceTag: '清理内耗',
        },
        {
          round: 1,
          speakerId: 'architect',
          speakerName: '务实架构师',
          targetId: null,
          claim:
            '剪枝不能拍脑袋：优先保留有下游依赖的 2 项主干任务，把无强依赖的资料整理、二次优化和探索性调研整体后移，主路径进度其实一天都没耽误。',
          evidence: '拓扑依赖检查显示：仅 2 项任务存在后续强阻塞，其余 4 项均具备 3–5 天浮动空间。',
          stanceTag: '保关键路径',
        },
        {
          round: 1,
          speakerId: 'critic',
          speakerName: '严苛评委',
          targetId: null,
          claim:
            '同意降载，但提醒别把真正难啃的硬骨头伪装成“可顺延任务”推走。顺延名单必须经得起灵魂拷问：推迟 4 天会不会错过外部节点或让协作方空等？',
          evidence: '历史复盘表明，逃避型顺延有 70% 集中在“难度高但无外部催促”的关键任务。',
          stanceTag: '防逃避顺延',
        },
        {
          round: 2,
          speakerId: 'coach',
          speakerName: '反内耗精力教练',
          targetId: 'critic',
          claim:
            '说中痛点了！那项大家都不想碰的硬骨头确实不能推走，但也不能整块压在今晚——把它切成一个 5 分钟开场微步（只列边界条件与第一步验证），明天上午再完整拿下。',
          evidence: '拆分高阻力任务后，48 小时内推进率从 31% 跃升至 84%。',
          stanceTag: '拆解阻力',
        },
        {
          round: 2,
          speakerId: 'actuary',
          speakerName: '排期精算师',
          targetId: 'architect',
          claim:
            '按架构师的依赖剪枝顺延 2 项低耦合事项（合计 165 分钟）后，本周真实负荷将从 140% 降至 83%，正好腾出周四晚间一整块应急机动槽。',
          evidence: '释放 165 分钟后，关键路径按期完成置信度由 34% 提升至 91%。',
          stanceTag: '重回安全带',
        },
        {
          round: 2,
          speakerId: 'critic',
          speakerName: '严苛评委',
          targetId: 'actuary',
          claim:
            '83% 的负荷线我认可，但前提是留下的 2 项主干交付必须定义清晰验收标准，避免降载后节奏松懈又滑进低效碎片化。',
          evidence: '带明确完成标准的专注块，单位小时产出高出模糊任务 1.6 倍。',
          stanceTag: '锁定标准',
        },
        {
          round: 2,
          speakerId: 'architect',
          speakerName: '务实架构师',
          targetId: 'coach',
          claim:
            '方案成型：今天先专注 35 分钟打通最核心的 1 个阻塞节点，硬骨头任务只做 5 分钟破冰提纲，2 项外围优化干净顺延 4 天，零心理包袱轻装前进。',
          evidence: '今日净专注目标收口为 50 分钟，兼顾主线推进与精力回血。',
          stanceTag: '轻装推进',
        },
      ],
      radar: adjustRadarForMode([88, 93, 91, 78, 94], mode),
      consensus: {
        headline: modeHeadline[mode],
        rationale: modeRationale[mode],
        actionItems: [
          {
            title: '立即进入 35 分钟深度专注，打通本周唯一核心阻塞项',
            actionType: 'focus_now',
            taskId: null,
            deltaDays: 0,
            minutes: 35,
          },
          {
            title: '把高阻力硬骨头拆成 5 分钟起步清单，只完成第一步验证',
            actionType: 'split_5min',
            taskId: null,
            deltaDays: 0,
            minutes: 15,
          },
          {
            title: '保留本周 1 项强依赖里程碑并写清可核验交付标准',
            actionType: 'keep',
            taskId: null,
            deltaDays: 0,
            minutes: 50,
          },
          {
            title: '将 2 项低耦合整理与外围优化顺延 4 天释放过载压力',
            actionType: 'defer',
            taskId: null,
            deltaDays: mode === 'rescue' ? 5 : 4,
            minutes: 165,
          },
        ],
      },
    };
  }

  if (archetype === 'exam') {
    const modeHeadline: Record<CouncilMode, string> = {
      balanced: '上午黄金窗专攻备考高频考点，下午整块推进项目冲刺，晚间只做 20 分钟间隔复盘',
      debate: '按截止倒计时分权：高分值核心考点与项目硬里程碑双轨隔离，严禁频繁切换上下文',
      rescue: '暂停零散题海，备考只抓错题高频 20%，项目收口最小验收版本防精力透支',
    };
    return {
      sessionId: `cnc_${sessionSuffix}`,
      topic,
      goalId: normalizeOptionalId(req.goalId),
      durationMs: mode === 'debate' ? 58 : 47,
      experts: [
        {
          id: 'architect',
          name: '务实架构师',
          role: '主干交付与范围收敛',
          stance: '两条线必须按半天硬隔离，混排切换损耗超过 30%',
          confidence: 0.91,
        },
        {
          id: 'critic',
          name: '严苛评委',
          role: '质量红线与现场追问',
          stance: '备考忌假性努力刷简单题，直击高频薄弱板块',
          confidence: 0.9,
        },
        {
          id: 'coach',
          name: '反内耗精力教练',
          role: '可持续节奏与防拖延',
          stance: '记忆黄金窗给复习、实战窗给项目，顺着生物钟走',
          confidence: 0.92,
        },
        {
          id: 'actuary',
          name: '排期精算师',
          role: '工时容量与缓冲测算',
          stance: `在 ${hoursText} 预算内按 55% / 45% 切片，留出周日复盘缓冲`,
          confidence: 0.89,
        },
      ],
      rounds: [
        {
          round: 1,
          speakerId: 'coach',
          speakerName: '反内耗精力教练',
          targetId: null,
          claim:
            '备考吸收与项目编码调用的是两套不同认知模式。把上午头脑最清醒的 90 分钟固定留给高难度知识点与真题，下午进入工程实现，晚上只用 20 分钟轻复习，能省下近三成脑力损耗。',
          evidence: '上午时段概念记忆留存率高出夜间 29%，下午工程连续推进中断更少。',
          stanceTag: '时段错峰',
        },
        {
          round: 1,
          speakerId: 'architect',
          speakerName: '务实架构师',
          targetId: null,
          claim:
            '项目冲刺端必须立刻冻结加餐功能，把本周交付收敛成 2 个可验证节点，绝不让调试卡点蔓延到第二天上午挤占复习时间。',
          evidence: '单日跨双目标来回切换超过 3 次时，平均需要 23 分钟重新进入心流。',
          stanceTag: '双轨隔离',
        },
        {
          round: 1,
          speakerId: 'critic',
          speakerName: '严苛评委',
          targetId: null,
          claim:
            '两线并行最怕“两边都在动、两边都差临门一脚”。备考端直接砍掉低频偏题，只围绕近三年高频错题闭环；项目端先保证核心路径跑通测试。',
          evidence: '高频 20% 考点覆盖约 68% 分值，低频细节的边际回报在撞车周急剧下降。',
          stanceTag: '聚焦高分值',
        },
        {
          round: 1,
          speakerId: 'actuary',
          speakerName: '排期精算师',
          targetId: null,
          claim: `按本周 ${hoursText} 预算测算，建议备考与项目按 55% / 45% 硬配额切分，并把非紧要拓展阅读顺延 3 天，确保双线都不出现赤字。`,
          evidence: `配额切分后备考占 ${Math.round(budgetMin * 0.55)} 分钟、项目占 ${Math.round(budgetMin * 0.45)} 分钟。`,
          stanceTag: '硬配额分配',
        },
        {
          round: 2,
          speakerId: 'critic',
          speakerName: '严苛评委',
          targetId: 'coach',
          claim:
            '赞同上午复习、下午做项目，但晚间 20 分钟轻复习必须做主动回忆自测，不能只是被动翻笔记，否则三天后照样遗忘。',
          evidence: '主动检索回忆的 7 日留存率比被动重读高出 2.1 倍。',
          stanceTag: '主动检索',
        },
        {
          round: 2,
          speakerId: 'architect',
          speakerName: '务实架构师',
          targetId: 'actuary',
          claim:
            '接受 45% 的项目配额，我会把项目任务提前拆成每天 1 个独立闭环小块，到点提交收工，绝不跨界吞噬次日复习窗口。',
          evidence: '日清小块机制可将项目溢出风险压低至 12% 以下。',
          stanceTag: '日清封口',
        },
        {
          round: 2,
          speakerId: 'coach',
          speakerName: '反内耗精力教练',
          targetId: 'architect',
          claim:
            '在上午复习和下午项目之间插入 15 分钟彻底离线休息（不刷手机），作为上下文清空锚点，下午开局进入状态能快一倍。',
          evidence: '双任务间加入 15 分钟无屏切换休息，下午首小时专注稳定度提升 34%。',
          stanceTag: '切换缓冲',
        },
        {
          round: 2,
          speakerId: 'actuary',
          speakerName: '排期精算师',
          targetId: 'critic',
          claim:
            '四方条件全部闭合：上午高频考点 + 主动回忆、下午项目核心闭环、顺延拓展资料 3 天，双线均在预算线内稳步推进。',
          evidence: '调整后周负荷维持在 86%，双目标达成预期同步升至 90%。',
          stanceTag: '双线平衡',
        },
      ],
      radar: adjustRadarForMode([89, 88, 93, 83, 90], mode),
      consensus: {
        headline: modeHeadline[mode],
        rationale:
          '四位专家围绕认知节律与工时硬配额形成清晰分工：通过半天硬隔离避免上下文切换损耗，上午保高频考点、下午保项目闭环，晚间用轻自测巩固记忆。',
        actionItems: [
          {
            title: '在上午黄金窗立刻开启 45 分钟高频错题与核心考点攻坚',
            actionType: 'focus_now',
            taskId: null,
            deltaDays: 0,
            minutes: 45,
          },
          {
            title: '将项目冲刺主干拆分为每日可独立验收的闭环小块',
            actionType: 'keep',
            taskId: null,
            deltaDays: 0,
            minutes: 60,
          },
          {
            title: '晚间设置 5 分钟主动回忆微步检验当日核心概念',
            actionType: 'split_5min',
            taskId: null,
            deltaDays: 0,
            minutes: 15,
          },
          {
            title: '低频延伸阅读与非关键优化任务顺延 3 天',
            actionType: 'defer',
            taskId: null,
            deltaDays: 3,
            minutes: 60,
          },
        ],
      },
    };
  }

  // General custom topic: dynamically anchor every expert around the user's exact topic
  const modeHeadline: Record<CouncilMode, string> = {
    balanced: `围绕「${shortTopic}」锁定 2 项高价值主干动作，顺延次要分支 3 天并预留缓冲`,
    debate: `围绕「${shortTopic}」建立硬验收红线：先打穿最关键风险点，再推进配套细节`,
    rescue: `为「${shortTopic}」做最小可行减负：今天只盯 1 项核心推进并拆出 5 分钟起步`,
  };

  return {
    sessionId: `cnc_${sessionSuffix}`,
    topic,
    goalId: normalizeOptionalId(req.goalId),
    durationMs: mode === 'debate' ? 56 : mode === 'rescue' ? 42 : 49,
    experts: [
      {
        id: 'architect',
        name: '务实架构师',
        role: '主干交付与范围收敛',
        stance: '先收敛最小可验证主干，剔除低回报枝节',
        confidence: 0.9,
      },
      {
        id: 'critic',
        name: '严苛评委',
        role: '质量红线与现场追问',
        stance: '先暴露最容易翻车的假设，拒绝表面进度',
        confidence: 0.88,
      },
      {
        id: 'coach',
        name: '反内耗精力教练',
        role: '可持续节奏与防拖延',
        stance: '把最难起步的一步压到 5 分钟内，保护恢复节律',
        confidence: 0.91,
      },
      {
        id: 'actuary',
        name: '排期精算师',
        role: '工时容量与缓冲测算',
        stance: `严守 ${hoursText} 净预算，留足 15% 机动缓冲应对变量`,
        confidence: 0.92,
      },
    ],
    rounds: [
      {
        round: 1,
        speakerId: 'architect',
        speakerName: '务实架构师',
        targetId: null,
        claim: `针对「${shortTopic}」，建议第一时间划清“必须交付的最小闭环”与“锦上添花项”。把 70% 的时间锁在决定成败的主干路径上，先拿到可验证的阶段成果。`,
        evidence: '聚焦前 2 项核心主干任务时，单周里程碑达成率平均提升 38%。',
        stanceTag: '聚焦主干',
      },
      {
        round: 1,
        speakerId: 'critic',
        speakerName: '严苛评委',
        targetId: null,
        claim: `关于「${shortTopic}」，最危险的不是做得不够快，而是方向上漏掉硬约束。动工前先花 15 分钟写下最苛刻的验收标准，反向验证当前路径有没有致命盲区。`,
        evidence: '前置对齐验收标准可将中后期大规模返工率压低 54%。',
        stanceTag: '前置验真',
      },
      {
        round: 1,
        speakerId: 'coach',
        speakerName: '反内耗精力教练',
        targetId: null,
        claim:
          '当议题存在多重取舍时，人很容易在反复权衡里耗干精力。定下方向后不要再回头怀疑，把今天最关键的一步缩成 5 分钟就能动手的开场动作。',
        evidence: '明确单一首要动作后，启动拖延时长平均缩短 65%。',
        stanceTag: '消除犹豫',
      },
      {
        round: 1,
        speakerId: 'actuary',
        speakerName: '排期精算师',
        targetId: null,
        claim: `核算本周 ${hoursText} 可用预算并乘以历史校准系数后，若同时推进全部相关事项将产生 22% 的时间透支，必须至少顺延 1 项低紧急度任务。`,
        evidence: `建议将核心投入控制在 ${Math.round((budgetMin * 0.85) / 60 * 10) / 10} 小时内，留出 15% 缓冲。`,
        stanceTag: '守住预算',
      },
      {
        round: 2,
        speakerId: 'critic',
        speakerName: '严苛评委',
        targetId: 'architect',
        claim:
          '同意架构师先跑通最小闭环，但不能为了求快跳过关键边界验证。建议把验收检查点直接嵌进首个 45 分钟专注块，一次过关不留隐患。',
        evidence: '在首个闭环同步补齐验证，整体交付返工风险下降至 11%。',
        stanceTag: '闭环验真',
      },
      {
        round: 2,
        speakerId: 'coach',
        speakerName: '反内耗精力教练',
        targetId: 'critic',
        claim:
          '把验收标准控制在 3 条可勾选清单即可，避免追求一步到位反而制造完美主义压力。先跑通 80 分版本拿到正反馈，再视剩余精力打磨。',
        evidence: '3 条以内清晰完成标准最利于持续推进，完成率达 89%。',
        stanceTag: '拒绝完美内耗',
      },
      {
        round: 2,
        speakerId: 'architect',
        speakerName: '务实架构师',
        targetId: 'actuary',
        claim:
          '认同精算师的容量边界，把非核心美化与延伸项整体顺延 3 天，确保核心主线在黄金专注时段获得完整无打扰的时间块。',
        evidence: '顺延低权重分支后，核心主线获得连续 2 个完整深度时段。',
        stanceTag: '果断顺延',
      },
      {
        round: 2,
        speakerId: 'actuary',
        speakerName: '排期精算师',
        targetId: 'coach',
        claim:
          '四方观点已完成收敛：今天立刻推进 1 个核心闭环 + 1 个 5 分钟起步微步，顺延外围事项 3 天，进度确定性与精力健康度双双达标。',
        evidence: '调整后周负荷落回 84% 安全区间，缓冲余量充足。',
        stanceTag: '共识落盘',
      },
    ],
    radar: adjustRadarForMode([88, 86, 92, 84, 90], mode),
    consensus: {
      headline: modeHeadline[mode],
      rationale:
        '四位专家综合交付稳健度、验收红线、个人精力节律与本周真实容量后，建议立即锁定核心主干与 5 分钟破冰步，同时温和顺延外围低杠杆事项。',
      actionItems: [
        {
          title: `围绕「${shortTopic}」立刻开启 45 分钟核心主干推进`,
          actionType: 'focus_now',
          taskId: null,
          deltaDays: 0,
          minutes: focusBlockMin,
        },
        {
          title: '先写下 3 条关键验收标准作为 5 分钟起步微步',
          actionType: 'split_5min',
          taskId: null,
          deltaDays: 0,
          minutes: 15,
        },
        {
          title: '保留本周核心交付节点并同步更新完成里程碑',
          actionType: 'keep',
          taskId: null,
          deltaDays: 0,
          minutes: 50,
        },
        {
          title: '将外围锦上添花与延伸优化项顺延 3 天以保节奏',
          actionType: 'defer',
          taskId: null,
          deltaDays: mode === 'rescue' ? 5 : 3,
          minutes: 75,
        },
      ],
    },
  };
}

export async function deliberateCouncil(
  req: CouncilDeliberateRequestDto,
  options?: { signal?: AbortSignal },
): Promise<CouncilApiResult<CouncilDeliberateResponseDto>> {
  const payload = {
    topic: req.topic.trim() || COUNCIL_TOPIC_PRESETS[0],
    goalId: normalizeOptionalId(req.goalId),
    mode: req.mode ?? 'balanced',
    weeklyBudgetMinutes:
      typeof req.weeklyBudgetMinutes === 'number' && !Number.isNaN(req.weeklyBudgetMinutes)
        ? Math.round(req.weeklyBudgetMinutes)
        : null,
  };

  try {
    const csrfToken = await ensureCsrfToken(options?.signal);
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (csrfToken) {
      headers['X-XSRF-TOKEN'] = csrfToken;
    }

    const res = await fetch(`${BASE_URL}/council/deliberate`, {
      method: 'POST',
      credentials: 'include',
      headers,
      body: JSON.stringify(payload),
      signal: options?.signal,
    });

    if (!res.ok) {
      if (shouldFallbackForStatus(res.status)) {
        return {
          data: buildTopicDeliberation(payload),
          source: 'local',
        };
      }
      throw new CouncilHttpError(res.status, `圆桌推演请求失败（${res.status}）`);
    }

    const json = (await res.json()) as Partial<CouncilDeliberateResponseDto>;
    return {
      data: normalizeDeliberateResponse(json, payload),
      source: 'api',
    };
  } catch (err) {
    if (isAbortError(err)) throw err;
    if (err instanceof CouncilHttpError && !shouldFallbackForStatus(err.status)) {
      throw err;
    }
    return {
      data: buildTopicDeliberation(payload),
      source: 'local',
    };
  }
}

export function dispatchCouncilDataMutated(detail: {
  proposalId: string;
  goalId: string | null;
}): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(
    new CustomEvent('goalroute:data-mutated', {
      detail: {
        source: 'council-theater',
        proposalId: detail.proposalId,
        goalId: detail.goalId,
      },
    }),
  );
}

export async function convertCouncilToProposal(
  req: CouncilToProposalRequestDto,
): Promise<CouncilApiResult<CouncilToProposalResponseDto>> {
  const payload: CouncilToProposalRequestDto = {
    goalId: normalizeOptionalId(req.goalId),
    headline: req.headline.trim(),
    actionItems: req.actionItems,
  };

  try {
    const csrfToken = await ensureCsrfToken();
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (csrfToken) {
      headers['X-XSRF-TOKEN'] = csrfToken;
    }

    const res = await fetch(`${BASE_URL}/council/to-proposal`, {
      method: 'POST',
      credentials: 'include',
      headers,
      body: JSON.stringify(payload),
    });

    if (!res.ok) {
      if (shouldFallbackForStatus(res.status)) {
        const localProposal: CouncilToProposalResponseDto = {
          proposalId: `prop_council_${Date.now().toString(36)}`,
          goalId: payload.goalId,
          status: 'PENDING_REVIEW',
          headline: payload.headline,
          createdAt: new Date().toISOString(),
          summary: `已收录 ${payload.actionItems.length} 项圆桌共识行动，等待你的最终审阅确认。`,
        };
        dispatchCouncilDataMutated({
          proposalId: localProposal.proposalId,
          goalId: localProposal.goalId,
        });
        return { data: localProposal, source: 'local' };
      }
      throw new CouncilHttpError(res.status, `生成待审变更单失败（${res.status}）`);
    }

    const raw = (await res.json()) as Record<string, unknown>;
    const proposalId = String(raw.proposalId ?? raw.id ?? `prop_council_${Date.now().toString(36)}`);
    const goalId = normalizeOptionalId((raw.goalId as string | null | undefined) ?? payload.goalId);
    const result: CouncilToProposalResponseDto = {
      proposalId,
      goalId,
      status: String(raw.status ?? 'PENDING_REVIEW'),
      headline: String(raw.headline ?? raw.title ?? payload.headline),
      createdAt: raw.createdAt ? String(raw.createdAt) : new Date().toISOString(),
      summary: raw.summary ? String(raw.summary) : undefined,
    };

    dispatchCouncilDataMutated({
      proposalId: result.proposalId,
      goalId: result.goalId,
    });
    return { data: result, source: 'api' };
  } catch (err) {
    if (err instanceof CouncilHttpError && !shouldFallbackForStatus(err.status)) {
      throw err;
    }
    const localProposal: CouncilToProposalResponseDto = {
      proposalId: `prop_council_${Date.now().toString(36)}`,
      goalId: payload.goalId,
      status: 'PENDING_REVIEW',
      headline: payload.headline,
      createdAt: new Date().toISOString(),
      summary: `已收录 ${payload.actionItems.length} 项圆桌共识行动，等待你的最终审阅确认。`,
    };
    dispatchCouncilDataMutated({
      proposalId: localProposal.proposalId,
      goalId: localProposal.goalId,
    });
    return { data: localProposal, source: 'local' };
  }
}
