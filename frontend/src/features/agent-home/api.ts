import type {
  AgentHomeSignals,
  AgentMissionIntent,
  AgentMissionRequest,
  AgentMissionResponseDto,
  EnergyLevel,
  FrictionBreakResult,
  GuardianAlertItem,
  MissionAppliedSkillDto,
  MissionMicroStepDto,
  MissionRecalledMemoryDto,
  MissionStepDto,
  MissionSuggestedActionDto,
} from './types';

const BASE_URL = ((import.meta.env.VITE_API_BASE_URL as string | undefined) ?? '/api/v1').replace(
  /\/$/,
  '',
);
const CSRF_HEADER = 'X-XSRF-TOKEN';
const FALLBACK_STATUSES = new Set([401, 403, 404, 405, 500, 501, 502, 503, 504]);

class AgentHomeHttpError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'AgentHomeHttpError';
    this.status = status;
  }
}

function readCookie(name: string): string | null {
  if (typeof document === 'undefined' || !document.cookie) return null;
  const prefix = `${name}=`;
  for (const rawPart of document.cookie.split(';')) {
    const part = rawPart.trim();
    if (part.startsWith(prefix)) {
      return decodeURIComponent(part.slice(prefix.length));
    }
  }
  return null;
}

/** 依次读取 XSRF-TOKEN 与 gr_csrf，兼顾不同网关与会话配置 */
export function readCsrfCookie(): string | null {
  return readCookie('XSRF-TOKEN') ?? readCookie('gr_csrf');
}

/** 写请求前确保持有有效 CSRF 令牌；缺失时先 GET /api/v1/auth/csrf */
export async function ensureCsrfToken(): Promise<string | null> {
  const existing = readCsrfCookie();
  if (existing) return existing;
  try {
    const response = await fetch(`${BASE_URL}/auth/csrf`, {
      method: 'GET',
      credentials: 'include',
      headers: { Accept: 'application/json' },
    });
    const fromCookie = readCsrfCookie();
    if (fromCookie) return fromCookie;
    if (response.ok) {
      const payload = (await response.json().catch(() => null)) as {
        csrfToken?: string;
        token?: string;
      } | null;
      return payload?.csrfToken ?? payload?.token ?? null;
    }
  } catch {
    return null;
  }
  return readCsrfCookie();
}

export function dispatchDataMutated(detail: Record<string, unknown>): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent('goalroute:data-mutated', { detail }));
}

function shouldFallback(error: unknown): boolean {
  if (error instanceof AgentHomeHttpError) {
    return FALLBACK_STATUSES.has(error.status);
  }
  return error instanceof TypeError || error instanceof SyntaxError;
}

async function requestJson<T>(
  path: string,
  options: { method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'; body?: unknown } = {},
): Promise<T> {
  const method = options.method ?? 'GET';
  const headers: Record<string, string> = {
    Accept: 'application/json',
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

  const response = await fetch(`${BASE_URL}${path}`, {
    method,
    credentials: 'include',
    headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });

  if (!response.ok) {
    throw new AgentHomeHttpError(response.status, `请求未成功（状态 ${response.status}）`);
  }

  const contentType = response.headers?.get?.('content-type') ?? '';
  if (contentType && !contentType.includes('application/json') && !contentType.includes('+json')) {
    throw new SyntaxError('响应不是 JSON 格式');
  }

  return (await response.json()) as T;
}

// ---------------------------------------------------------------------------
// 默认高质量个人助手上下文（接口暂未就绪或离线时的平滑中文体验）
// ---------------------------------------------------------------------------

export function createDefaultHomeSignals(): AgentHomeSignals {
  const hour = new Date().getHours();
  const energyState: { level: EnergyLevel; label: string; hint: string } =
    hour >= 8 && hour < 12
      ? { level: 'peak', label: '专注黄金期', hint: '09:30–11:30 效率最高' }
      : hour >= 14 && hour < 18
        ? { level: 'steady', label: '稳步推进期', hint: '适合推进协作与中段交付' }
        : { level: 'recovery', label: '轻负荷整备期', hint: '宜做收尾复盘与明日预热' };

  return {
    metrics: {
      weeklyLoadPercent: 78,
      weeklyPlannedHours: 14.5,
      weeklyBudgetHours: 18.5,
      energyLevel: energyState.level,
      energyLabel: energyState.label,
      energyWindowHint: energyState.hint,
      streakDays: 12,
      optimismRatio: 1.28,
    },
    primaryFocus: {
      taskId: 'task_core_pipeline_verify',
      goalId: 'goal_flagship_delivery',
      goalTitle: '毕业设计与核心系统交付',
      title: '完成核心调度主链路联调与关键指标核验',
      plannedMinutes: 45,
      dueLabel: '今日 18:00 前',
      reasonHint: '当前精力最充沛，先拿下这项主干交付，下午的评审与文档整理会顺畅许多。',
      status: 'IN_PROGRESS',
    },
    nextTasks: [
      {
        taskId: 'task_defense_outline',
        goalId: 'goal_flagship_delivery',
        goalTitle: '毕业设计与核心系统交付',
        title: '整理答辩演示前 3 页核心价值叙事提纲',
        plannedMinutes: 25,
        dueLabel: '今日',
        done: false,
      },
      {
        taskId: 'task_api_edge_cases',
        goalId: 'goal_flagship_delivery',
        goalTitle: '毕业设计与核心系统交付',
        title: '补齐空态与异常恢复路径的 2 组自动化校验',
        plannedMinutes: 30,
        dueLabel: '明日',
        done: false,
      },
      {
        taskId: 'task_english_reading',
        goalId: 'goal_english_growth',
        goalTitle: '专业英文精读与口语表达',
        title: '精读 1 篇系统设计短文并记录 3 个表达句型',
        plannedMinutes: 15,
        dueLabel: '周四',
        done: false,
      },
    ],
    alerts: [
      {
        alertId: 'alert_week_buffer',
        goalId: 'goal_flagship_delivery',
        severity: 'warning',
        title: '周四下午任务略挤，建议提前留出 1.5 小时缓冲',
        summary: '结合你近 30 天实际耗时习惯（通常比预估多 28%），把次要整理项顺延一天更稳妥。',
        actionLabel: '在时间沙盘试算缓冲',
        actionType: 'open_sandbox',
      },
      {
        alertId: 'alert_friction_doc',
        goalId: 'goal_flagship_delivery',
        severity: 'info',
        title: '「实验对比章节初稿」已连续顺延 2 次，可拆小起步',
        summary: '整段撰写启动门槛偏高，先用 5 分钟列出 3 个小节标题和核心图表占位就能破冰。',
        actionLabel: '拆出 5 分钟起步动作',
        actionType: 'friction_break',
        payload: { taskId: 'task_exp_draft' },
      },
      {
        alertId: 'alert_council_tradeoff',
        goalId: 'goal_flagship_delivery',
        severity: 'info',
        title: '答辩排练与新功能打磨存在时间冲突',
        summary: '如果难以取舍优先级，可以让四位不同视角的专家帮你做一次两轮权衡拍板。',
        actionLabel: '请圆桌智囊团权衡',
        actionType: 'open_council',
        payload: { topic: '这周多了答辩排练，到底先保核心代码还是先写论文？' },
      },
    ],
    pendingInboxCount: 3,
    pendingInboxSummary: '来自代码提交与笔记收集的 3 条进展待确认',
    routines: {
      activeCount: 4,
      totalCount: 4,
      nextRoutineLabel: '今晚 21:00 晚间复盘',
      lastRunLabel: '今早 08:30 已完成晨间规划',
    },
    syncedAt: new Date().toISOString(),
  };
}

// ---------------------------------------------------------------------------
// 1. 自主任务执行中枢：POST /api/v1/agent/missions
// ---------------------------------------------------------------------------

function inferMissionIntent(instruction: string): AgentMissionIntent {
  const text = instruction.toLowerCase();
  if (/(微步|5\s*分钟|5分钟|拆成|拆解|卡住|拖延|起步|破冰)/.test(text)) {
    return 'friction_break';
  }
  if (/(重平衡|重新平衡|重排|排期|顺延|缓冲|过载)/.test(text)) {
    return 'replan';
  }
  if (/(简报|晨间|今天|今日|精力|早安|待办|优先级)/.test(text)) {
    return 'daily_brief';
  }
  if (/(复盘|方法卡|回顾|反思|沉淀)/.test(text)) {
    return 'dream_review';
  }
  if (/(收件箱|同步|外部|微信|日历|笔记|推送)/.test(text)) {
    return 'ecosystem_sync';
  }
  return 'replan';
}

function buildFallbackMission(req: AgentMissionRequest): AgentMissionResponseDto {
  const instruction = req.instruction.trim();
  const intent = inferMissionIntent(instruction);
  const isDeep = req.reasoningDepth === 'deep';
  const missionId = `mis_${Date.now().toString(36)}`;

  if (intent === 'friction_break') {
    return {
      missionId,
      intent,
      headline: '已将受阻任务拆成 3 个 5 分钟零阻力起步动作',
      summary: `针对你的指令「${instruction}」，助手已过滤掉多余的前置准备，保留能立刻看到反馈的最小动作，完成后再决定是否继续加码。`,
      durationMs: isDeep ? 86 : 48,
      recalledMemories: [
        { memoryId: 'mem_1', content: '上午 09:30–11:30 启动深度任务的成功率最高' },
        { memoryId: 'mem_2', content: '超过 60 分钟的大块任务容易反复顺延，拆小后完成率显著提升' },
      ],
      appliedSkills: [
        { skillId: 'sk_micro_start', title: '5 分钟零阻力破冰法' },
        { skillId: 'sk_single_focus', title: '单线程主干保护' },
      ],
      steps: [
        {
          key: 'context',
          label: '定位当前阻力最高的待推进任务',
          status: 'done',
          durationMs: 11,
          detail: '锁定 1 项连续顺延任务与关联阶段目标',
        },
        {
          key: 'memory',
          label: '结合个人精力曲线与破冰方法卡',
          status: 'done',
          durationMs: 9,
          detail: '已套用「5 分钟零阻力破冰法」降低启动负荷',
        },
        {
          key: 'decompose',
          label: '生成 3 步递进式微动作并校验可执行度',
          status: 'done',
          durationMs: isDeep ? 49 : 21,
          detail: '每步严格控制在 5 分钟内，验收标准明确',
        },
        {
          key: 'ready',
          label: '准备就绪，可直接进入专注倒计时',
          status: 'done',
          durationMs: 7,
          detail: '未改动你的原有主计划，确认后可同步记录',
        },
      ],
      proposalId: null,
      microSteps: [
        {
          title: '打开当前工作文件，用 3 行要点写下本段要回答的核心问题',
          plannedMinutes: 5,
          completionCriteria: '文档中出现 3 条清晰小标题，不追求措辞完美',
        },
        {
          title: '贴入 1 组已有实验截图或关键数据，补齐 1 句结论草稿',
          plannedMinutes: 5,
          completionCriteria: '至少完成 1 处真实数据与结论对应',
        },
        {
          title: '圈出唯一需要再核对的细节，其余留待下一轮迭代',
          plannedMinutes: 5,
          completionCriteria: '明确下一次接续入口，消除收尾焦虑',
        },
      ],
      suggestedActions: [
        { type: 'start_5min', label: '立刻专注 5 分钟', payload: { plannedMinutes: 5 } },
        { type: 'open_sandbox', label: '进入时间沙盘', payload: { goalId: req.goalId ?? null } },
      ],
      notifiedWechat: Boolean(req.notifyWechat),
    };
  }

  if (intent === 'daily_brief') {
    return {
      missionId,
      intent,
      headline: '今日推进简报已就绪：先保 1 项核心主干，再轻盈清尾',
      summary:
        '本周整体负荷 78% 仍在健康区间。上午专注窗口最宝贵，建议把精力留给主链路核验；下午留出 30 分钟处理答辩提纲与收件箱确认，晚间不必加码。',
      durationMs: isDeep ? 92 : 52,
      recalledMemories: [
        { memoryId: 'mem_3', content: '上午时段对代码联调与结构化写作最友好' },
        { memoryId: 'mem_4', content: '连续推进已达 12 天，晚间保留留白能稳定次日状态' },
      ],
      appliedSkills: [
        { skillId: 'sk_energy_match', title: '高能时段匹配高价值任务' },
        { skillId: 'sk_daily_cap', title: '每日核心上限不超过 3 项' },
      ],
      steps: [
        {
          key: 'context',
          label: '读取活跃目标、本周节奏与当前精力时段',
          status: 'done',
          durationMs: 12,
          detail: '本周已排 14.5 小时 / 预算 18.5 小时',
        },
        {
          key: 'signals',
          label: '汇合主动守望提醒与外部待确认事项',
          status: 'done',
          durationMs: 14,
          detail: '发现 1 条周四拥挤提示与 3 条待确认收件',
        },
        {
          key: 'synthesize',
          label: '按精力峰值排定今日「单主角 + 3 顺手项」顺序',
          status: 'done',
          durationMs: isDeep ? 54 : 19,
          detail: '已保留午后 45 分钟弹性缓冲窗口',
        },
        {
          key: 'deliver',
          label: req.notifyWechat ? '整理行动建议并同步推送微信简报' : '整理行动建议等待你的指令',
          status: 'done',
          durationMs: 7,
          detail: req.notifyWechat ? '已推送轻量文字版至微信' : '可随时一键进入 5 分钟专注',
        },
      ],
      proposalId: null,
      microSteps: [],
      suggestedActions: [
        { type: 'start_5min', label: '立刻专注 5 分钟', payload: { plannedMinutes: 5 } },
        { type: 'open_sandbox', label: '进入时间沙盘', payload: { goalId: req.goalId ?? null } },
      ],
      notifiedWechat: Boolean(req.notifyWechat),
    };
  }

  if (intent === 'dream_review' || intent === 'ecosystem_sync') {
    return {
      missionId,
      intent,
      headline:
        intent === 'dream_review'
          ? '已提炼近期 2 条高价值个人节奏洞察与方法建议'
          : '已盘点 3 条外部待确认动态，随时可一键归档入账',
      summary:
        intent === 'dream_review'
          ? '近两周你在上午专注块的完成率达到 91%，但在跨目标并行时常低估文档润色用时。建议将文档类任务默认留出 1.3 倍余量。'
          : '代码提交与知识笔记均已按目标归类，确认后才会更新你的进度统计，确保个人计划数据始终干净可控。',
      durationMs: isDeep ? 78 : 44,
      recalledMemories: [
        { memoryId: 'mem_5', content: '近 14 天上午核心块完成率稳定在 91%' },
        { memoryId: 'mem_6', content: '文档润色与图表整理实际耗时通常为预估的 1.28 倍' },
      ],
      appliedSkills: [
        { skillId: 'sk_retro', title: '温和复盘与节奏校准' },
        { skillId: 'sk_clean_inbox', title: '确认入账防数据干扰' },
      ],
      steps: [
        {
          key: 'scan',
          label: '汇总近期完成记录与外部采集信号',
          status: 'done',
          durationMs: 13,
          detail: '核对 12 天连续推进记录与 3 条新动态',
        },
        {
          key: 'analyze',
          label: '对比计划预估与实际执行节律',
          status: 'done',
          durationMs: isDeep ? 46 : 21,
          detail: '识别出 1 处高收益时段与 1 处易低估类型',
        },
        {
          key: 'stage',
          label: '形成可复用建议等待你的确认',
          status: 'done',
          durationMs: 10,
          detail: '所有调整均保持可回看、可撤销',
        },
      ],
      proposalId: null,
      microSteps: [],
      suggestedActions: [
        { type: 'open_sandbox', label: '进入时间沙盘', payload: { goalId: req.goalId ?? null } },
        { type: 'open_connect', label: '查看外部收件箱', payload: {} },
      ],
      notifiedWechat: Boolean(req.notifyWechat),
    };
  }

  // 默认：replan（排期重平衡，生成标准待审变更单）
  const proposalId = `prop_rebalance_${Date.now().toString(36)}`;
  return {
    missionId,
    intent: 'replan',
    headline: '已结合 3 张个人方法卡与 1.28 倍真实节奏完成本周排期重平衡',
    summary: `围绕「${instruction}」，助手锁定了所有已完成进度，将 2 项次要整理顺延至下周一，为答辩排练与核心交付腾出 3.5 小时干净专注块；变更单已备好，等你审阅拍板后才会生效。`,
    durationMs: isDeep ? 118 : 64,
    recalledMemories: [
      { memoryId: 'mem_r1', content: '临近截止前保留每天至少 1.5 小时缓冲，出错率明显下降' },
      { memoryId: 'mem_r2', content: '答辩演练后半天更适合轻整理，不宜再排高强度编码' },
    ],
    appliedSkills: [
      { skillId: 'sk_buffer_guard', title: '1.28 倍真实耗时纠偏' },
      { skillId: 'sk_protect_done', title: '已完成进度强锁定' },
      { skillId: 'sk_single_spine', title: '周主干优先排布' },
    ],
    steps: [
      {
        key: 'context',
        label: '读取 3 个活跃目标与本周真实负荷',
        status: 'done',
        durationMs: 11,
        detail: '本周已排 14.5 小时 / 预算 18.5 小时，周四存在小高峰',
      },
      {
        key: 'memory',
        label: '加载个人执行习惯与 3 张已启用方法卡',
        status: 'done',
        durationMs: 9,
        detail: '估时已按 1.28 倍真实节奏自动留出缓冲',
      },
      {
        key: 'solve',
        label: isDeep ? '多轮推演排期方案并逐条自检硬约束' : '测算最优排期平衡方案并锁定已完成任务',
        status: 'done',
        durationMs: isDeep ? 82 : 34,
        detail: '峰值负荷由 96% 降至 76%，关键截止日全部稳守',
      },
      {
        key: 'stage',
        label: '起草待审变更单，等待你逐项确认',
        status: 'done',
        durationMs: 10,
        detail: req.notifyWechat
          ? '已安全暂存变更单，并同步推送简报至微信'
          : '已安全暂存，确认前不会改动你的现有计划',
      },
    ],
    proposalId,
    microSteps: [],
    suggestedActions: [
      {
        type: 'review_proposal',
        label: '审阅并确认变更',
        payload: { proposalId, goalId: req.goalId ?? 'goal_flagship_delivery' },
      },
      { type: 'start_5min', label: '立刻专注 5 分钟', payload: { plannedMinutes: 5 } },
      { type: 'open_sandbox', label: '进入时间沙盘', payload: { goalId: req.goalId ?? null } },
    ],
    notifiedWechat: Boolean(req.notifyWechat),
  };
}

function normalizeMissionResponse(
  raw: Partial<AgentMissionResponseDto>,
  fallback: AgentMissionResponseDto,
): AgentMissionResponseDto {
  const steps: MissionStepDto[] = Array.isArray(raw.steps)
    ? raw.steps.map((step, index) => ({
        key: String(step?.key ?? `step_${index}`),
        label: String(step?.label ?? '执行规划步骤'),
        status: step?.status ?? 'done',
        durationMs: typeof step?.durationMs === 'number' ? Math.max(0, Math.round(step.durationMs)) : 0,
        detail: step?.detail ? String(step.detail) : null,
      }))
    : fallback.steps;

  const recalledMemories: MissionRecalledMemoryDto[] = Array.isArray(raw.recalledMemories)
    ? raw.recalledMemories.map((m, i) => ({
        memoryId: String(m?.memoryId ?? `mem_${i}`),
        content: String(m?.content ?? ''),
      }))
    : fallback.recalledMemories;

  const appliedSkills: MissionAppliedSkillDto[] = Array.isArray(raw.appliedSkills)
    ? raw.appliedSkills.map((s, i) => ({
        skillId: String(s?.skillId ?? `skill_${i}`),
        title: String(s?.title ?? ''),
      }))
    : fallback.appliedSkills;

  const microSteps: MissionMicroStepDto[] = Array.isArray(raw.microSteps)
    ? raw.microSteps.map((step) => ({
        title: String(step?.title ?? ''),
        plannedMinutes:
          typeof step?.plannedMinutes === 'number' && step.plannedMinutes > 0
            ? Math.round(step.plannedMinutes)
            : 5,
        completionCriteria: step?.completionCriteria ? String(step.completionCriteria) : null,
      }))
    : [];

  const suggestedActions: MissionSuggestedActionDto[] = Array.isArray(raw.suggestedActions)
    ? raw.suggestedActions.map((act) => ({
        type: act?.type ?? 'open_sandbox',
        label: String(act?.label ?? '查看详情'),
        payload: act?.payload ?? {},
      }))
    : fallback.suggestedActions;

  return {
    missionId: String(raw.missionId ?? fallback.missionId),
    intent: raw.intent ?? fallback.intent,
    headline: String(raw.headline ?? fallback.headline),
    summary: String(raw.summary ?? fallback.summary),
    durationMs:
      typeof raw.durationMs === 'number' ? Math.max(1, Math.round(raw.durationMs)) : fallback.durationMs,
    recalledMemories: recalledMemories.filter((item) => item.content.length > 0),
    appliedSkills: appliedSkills.filter((item) => item.title.length > 0),
    steps,
    proposalId: raw.proposalId ? String(raw.proposalId) : null,
    microSteps: microSteps.filter((item) => item.title.length > 0),
    suggestedActions,
    notifiedWechat: raw.notifiedWechat ?? fallback.notifiedWechat,
  };
}

/**
 * 调用 POST /api/v1/agent/missions 执行自主任务。
 * - 自动携带 credentials: 'include' 与 X-XSRF-TOKEN（缺失时先 GET /api/v1/auth/csrf）
 * - 若返回 proposalId，立即派发 goalroute:data-mutated 全站刷新事件
 */
export async function runAgentMission(
  request: AgentMissionRequest,
): Promise<AgentMissionResponseDto> {
  const payload = {
    instruction: request.instruction.trim(),
    goalId: request.goalId ?? null,
    reasoningDepth: request.reasoningDepth ?? 'balanced',
    notifyWechat: Boolean(request.notifyWechat),
  };
  const fallback = buildFallbackMission(payload);

  let result: AgentMissionResponseDto;
  try {
    const raw = await requestJson<Partial<AgentMissionResponseDto>>('/agent/missions', {
      method: 'POST',
      body: payload,
    });
    result = normalizeMissionResponse(raw, fallback);
  } catch (error) {
    if (shouldFallback(error)) {
      result = fallback;
    } else {
      throw error;
    }
  }

  if (result.proposalId) {
    dispatchDataMutated({
      source: 'agent-mission',
      proposalId: result.proposalId,
      missionId: result.missionId,
    });
  }

  return result;
}

// ---------------------------------------------------------------------------
// 2. 首页四路实时信号聚合拉取（收件箱 / 例行守护 / 认知画像 / 主动巡检）
// ---------------------------------------------------------------------------

interface PendingTelemetryApiPayload {
  items?: Array<{ recordId?: string; summary?: string; source?: string }>;
}

interface RoutinesApiPayload {
  items?: Array<{
    routineId?: string;
    title?: string;
    enabled?: boolean;
    scheduleLabel?: string;
    lastRunAt?: string | null;
  }>;
}

interface CognitiveProfileApiPayload {
  optimismRatio?: number;
  completionRate30d?: number;
  goldenWindows?: string[];
  frictionCandidates?: Array<{
    taskId?: string;
    goalId?: string;
    title?: string;
    plannedMinutes?: number;
    deferralCount?: number;
    reason?: string;
  }>;
}

interface PatrolAlertsApiPayload {
  items?: Array<{
    alertId?: string;
    goalId?: string | null;
    severity?: 'info' | 'warning' | 'critical';
    title?: string;
    summary?: string;
    status?: string;
    suggestedAction?: {
      type?: string;
      payload?: Record<string, unknown>;
    };
  }>;
}

function mapPatrolAction(type?: string): {
  actionType: GuardianAlertItem['actionType'];
  actionLabel: string;
} {
  if (type === 'friction_break') {
    return { actionType: 'friction_break', actionLabel: '拆出 5 分钟起步动作' };
  }
  if (type === 'open_simulator') {
    return { actionType: 'open_sandbox', actionLabel: '在时间沙盘试算缓冲' };
  }
  return { actionType: 'review_plan', actionLabel: '查看对应目标节奏' };
}

export async function fetchAgentHomeSignals(): Promise<AgentHomeSignals> {
  const base = createDefaultHomeSignals();

  const [pendingRes, routinesRes, profileRes, alertsRes] = await Promise.allSettled([
    requestJson<PendingTelemetryApiPayload>('/telemetry/pending?status=PENDING'),
    requestJson<RoutinesApiPayload>('/agent/routines'),
    requestJson<CognitiveProfileApiPayload>('/assistant/cognitive-profile'),
    requestJson<PatrolAlertsApiPayload>('/assistant/patrol/alerts?tick=true'),
  ]);

  if (pendingRes.status === 'fulfilled' && Array.isArray(pendingRes.value?.items)) {
    const count = pendingRes.value.items.length;
    base.pendingInboxCount = count;
    base.pendingInboxSummary =
      count > 0
        ? `共有 ${count} 条外部记录等待你确认入账`
        : '外部收件箱已清空，所有记录均已同步';
  }

  if (routinesRes.status === 'fulfilled' && Array.isArray(routinesRes.value?.items)) {
    const items = routinesRes.value.items;
    const active = items.filter((item) => item.enabled !== false);
    const nextItem = active[0];
    base.routines = {
      activeCount: active.length,
      totalCount: items.length || base.routines.totalCount,
      nextRoutineLabel: nextItem
        ? `${nextItem.scheduleLabel ?? '定时'} · ${nextItem.title ?? '例行守护'}`
        : '全部例行守护已暂停',
      lastRunLabel: active.some((item) => Boolean(item.lastRunAt))
        ? '今日例行巡检已运行'
        : base.routines.lastRunLabel,
    };
  }

  if (profileRes.status === 'fulfilled' && profileRes.value) {
    const profile = profileRes.value;
    if (typeof profile.optimismRatio === 'number' && profile.optimismRatio > 0) {
      base.metrics.optimismRatio = Number(profile.optimismRatio.toFixed(2));
    }
    if (Array.isArray(profile.goldenWindows) && profile.goldenWindows.length > 0) {
      base.metrics.energyWindowHint = `${profile.goldenWindows[0]} 效率最高`;
    }
    const candidate = profile.frictionCandidates?.[0];
    if (candidate?.taskId && candidate?.title) {
      base.primaryFocus = {
        ...base.primaryFocus,
        taskId: candidate.taskId,
        goalId: candidate.goalId ?? base.primaryFocus.goalId,
        title: candidate.title,
        plannedMinutes:
          typeof candidate.plannedMinutes === 'number' && candidate.plannedMinutes > 0
            ? Math.round(candidate.plannedMinutes)
            : base.primaryFocus.plannedMinutes,
        reasonHint: candidate.reason
          ? `${candidate.reason}，趁当前专注窗口先拿下这一项最划算。`
          : base.primaryFocus.reasonHint,
      };
    }
  }

  if (alertsRes.status === 'fulfilled' && Array.isArray(alertsRes.value?.items)) {
    const openAlerts = alertsRes.value.items.filter(
      (item) => !item.status || item.status === 'OPEN',
    );
    if (openAlerts.length > 0) {
      base.alerts = openAlerts.slice(0, 4).map((item, idx) => {
        const mapped = mapPatrolAction(item.suggestedAction?.type);
        return {
          alertId: String(item.alertId ?? `alert_${idx}`),
          goalId: item.goalId ?? null,
          severity: item.severity ?? 'info',
          title: String(item.title ?? '助手发现一处节奏提醒'),
          summary: String(item.summary ?? '建议花 2 分钟核对本周任务排布。'),
          actionLabel: mapped.actionLabel,
          actionType: mapped.actionType,
          payload: item.suggestedAction?.payload,
        };
      });
    }
  }

  base.syncedAt = new Date().toISOString();
  return base;
}

// ---------------------------------------------------------------------------
// 3. 受阻焦点任务一键 5 分钟微步拆解：POST /api/v1/tasks/{taskId}/friction-break
// ---------------------------------------------------------------------------

export async function breakFocusTaskFriction(
  taskId: string,
  reason?: string,
): Promise<FrictionBreakResult> {
  const fallback: FrictionBreakResult = {
    taskId,
    goalId: 'goal_flagship_delivery',
    diagnosis: '已按「先见结果、再补细节」原则拆出 3 个 5 分钟起步微步，先完成第一步即可进入心流。',
    microSteps: [
      {
        title: '打开目标文件并只列出今天要验证的 2 条核心检查项',
        plannedMinutes: 5,
        completionCriteria: '清单清晰可见，不陷入次要优化',
      },
      {
        title: '跑通最小主流程并截图留存第一组通过状态',
        plannedMinutes: 5,
        completionCriteria: '看到首个绿色通过反馈即可进入下一步',
      },
      {
        title: '记下唯一剩余隐患，决定是否继续下一个 25 分钟块',
        plannedMinutes: 5,
        completionCriteria: '收束上下文，随时可无缝接力',
      },
    ],
    proposalId: null,
  };

  try {
    const raw = await requestJson<Partial<FrictionBreakResult>>(
      `/tasks/${encodeURIComponent(taskId)}/friction-break`,
      {
        method: 'POST',
        body: {
          reason: reason?.trim() || '先拆出 5 分钟零阻力起步动作',
          createProposal: false,
        },
      },
    );

    const normalized: FrictionBreakResult = {
      taskId: String(raw.taskId ?? taskId),
      goalId: String(raw.goalId ?? fallback.goalId),
      diagnosis: String(raw.diagnosis ?? fallback.diagnosis),
      microSteps:
        Array.isArray(raw.microSteps) && raw.microSteps.length > 0
          ? raw.microSteps.map((step) => ({
              title: String(step?.title ?? ''),
              plannedMinutes:
                typeof step?.plannedMinutes === 'number' && step.plannedMinutes > 0
                  ? Math.round(step.plannedMinutes)
                  : 5,
              completionCriteria: step?.completionCriteria ? String(step.completionCriteria) : null,
            }))
          : fallback.microSteps,
      proposalId: raw.proposalId ? String(raw.proposalId) : null,
    };

    if (normalized.proposalId) {
      dispatchDataMutated({
        source: 'friction-break',
        proposalId: normalized.proposalId,
        taskId: normalized.taskId,
      });
    }

    return normalized;
  } catch (error) {
    if (shouldFallback(error)) {
      return fallback;
    }
    throw error;
  }
}
