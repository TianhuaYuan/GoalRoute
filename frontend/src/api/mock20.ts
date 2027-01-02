import type { DiffDto, ProposalDto, StageDto, TaskDto } from './adapter';
import type {
  A2AAgentCardDto,
  ChallengerFindingDto,
  CognitiveProfileDto,
  ConfirmTelemetryRecordRequest,
  ConstraintProofDto,
  CreateMemoryEventRequest,
  CreateProposalFromSimulationRequest,
  CreateReviewCardRequest,
  DreamConsolidateResponseDto,
  DueReviewCardsResponseDto,
  FrictionBreakRequest,
  FrictionBreakResponseDto,
  GlobalCalendarGoalDto,
  GlobalCalendarItemDto,
  GlobalCalendarResponseDto,
  GoalTimelineResponseDto,
  GoalTimelineSnapshotDto,
  GradeReviewCardRequest,
  GradeReviewCardResponseDto,
  HeartbeatDispatchResponseDto,
  McpJsonRpcRequest,
  McpJsonRpcResponse,
  McpManifestDto,
  McpToolSummaryDto,
  MemoryEdgeDto,
  MemoryGraphResponseDto,
  MemoryNodeDto,
  MusConflictSetDto,
  ParetoLoadLevel,
  ParetoSimulateRequest,
  ParetoSimulateResponseDto,
  ParetoTaskDiffDto,
  ParetoVariantDto,
  ParetoWeeklyLoadDto,
  PatrolAlertDto,
  PatrolAlertsResponseDto,
  PendingTelemetryDto,
  PendingTelemetryListDto,
  PersonalSkillDto,
  PersonalSkillsListDto,
  PortfolioWeeklyLoadDto,
  ReasoningDepth,
  RebasePreviewResponseDto,
  ReviewCardDto,
  TelemetryIngestRequest,
  TelemetrySource,
  UpdatePersonalSkillRequest,
  VerificationTraceDto,
  WechatBindCodeRequest,
  WechatBindCodeResponseDto,
  WechatRecentMessageDto,
  WechatSimulateRequest,
  WechatSimulateResponseDto,
  WechatStatusDto,
} from './types20';

// ---------------------------------------------------------------------------
// 动态相对日期工具（严格基于当前运行时刻，杜绝硬编码过时日期）
// ---------------------------------------------------------------------------

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function isoOffsetDays(offsetDays: number, base: Date = new Date()): string {
  const target = new Date(base.getFullYear(), base.getMonth(), base.getDate() + offsetDays);
  return `${target.getFullYear()}-${pad2(target.getMonth() + 1)}-${pad2(target.getDate())}`;
}

export function isoTimestampOffsetMinutes(offsetMinutes: number, base: Date = new Date()): string {
  return new Date(base.getTime() + offsetMinutes * 60_000).toISOString();
}

export function startOfWeekIso(offsetWeeks = 0, base: Date = new Date()): string {
  const dayOfWeek = base.getDay(); // 0=Sun..6=Sat
  const diffToMonday = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
  return isoOffsetDays(diffToMonday + offsetWeeks * 7, base);
}

function formatShortMonthDay(isoDate: string): string {
  const [, month, day] = isoDate.split('-');
  return `${Number(month)}月${Number(day)}日`;
}

function computeLoadLevel(ratio: number): ParetoLoadLevel {
  if (ratio > 1) return 'overload';
  if (ratio >= 0.8) return 'warning';
  return 'normal';
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

// ---------------------------------------------------------------------------
// 内存态演示存储（支持交互变更与单测重置）
// ---------------------------------------------------------------------------

interface Mock20Store {
  seq: number;
  patrolAlerts: PatrolAlertDto[];
  memoryNodes: MemoryNodeDto[];
  wechatStatus: WechatStatusDto;
  telemetryRecords: PendingTelemetryDto[];
  reviewCards: ReviewCardDto[];
  personalSkills: PersonalSkillDto[];
}

function buildInitialPatrolAlerts(): PatrolAlertDto[] {
  return [
    {
      alertId: 'patrol-overload-1',
      goalId: 'goal-python-fastapi',
      ruleCode: 'CROSS_GOAL_OVERLOAD',
      severity: 'warning',
      title: '下周跨目标总计划达 112% 容量上限',
      summary: '「八周 Python 异步实战」与「完成 GoalRoute 2.0 架构重构与毕业设计答辩」在周三至周五出现 115 分钟工时重叠，建议进入帕累托沙盘错峰。',
      suggestedAction: {
        type: 'open_simulator',
        payload: { goalId: 'goal-python-fastapi', recommendedWeeklyMinutes: 300 },
      },
      status: 'OPEN',
      createdAt: isoTimestampOffsetMinutes(-48),
    },
    {
      alertId: 'patrol-blocked-2',
      goalId: 'goal-python-fastapi',
      ruleCode: 'BLOCKED_CASCADE',
      severity: 'critical',
      title: '受阻任务已顺延 2 天，存在下游级联风险',
      summary: '「梳理 Alembic 迁移可逆性脚本并验证降级路径」标记受阻，可能影响后续幂等重放测试。建议立即用 5 分钟微步粉碎机拆出启动动作。',
      suggestedAction: {
        type: 'friction_break',
        payload: { taskId: 'task-2', goalId: 'goal-python-fastapi' },
      },
      status: 'OPEN',
      createdAt: isoTimestampOffsetMinutes(-125),
    },
    {
      alertId: 'patrol-deferral-3',
      goalId: 'goal-thesis-polish',
      ruleCode: 'CHRONIC_DEFERRAL',
      severity: 'info',
      title: '大颗粒度任务连续推迟，建议审阅重排提案',
      summary: '「完成第 6 章性能基线与消融对比图表」预计 120 分钟超过你的高完成度阈值（90 分钟），已为你准备拆分审阅建议。',
      suggestedAction: {
        type: 'plan_review',
        payload: { goalId: 'goal-thesis-polish', taskId: 'task-5' },
      },
      status: 'OPEN',
      createdAt: isoTimestampOffsetMinutes(-320),
    },
  ];
}

function buildInitialMemoryNodes(): MemoryNodeDto[] {
  return [
    {
      memoryId: 'mem-habit-1',
      goalId: 'goal-python-fastapi',
      kind: 'HABIT',
      content: '上午 09:00–11:30 深度编码完成率高达 91%，适合排入架构重构与并发调试任务。',
      tags: ['黄金时段', '深度专注', '技术学习'],
      confidence: 0.92,
      validFrom: isoTimestampOffsetMinutes(-60 * 24 * 14),
      validTo: null,
      recallCount: 7,
      lastRecalledAt: isoTimestampOffsetMinutes(-35),
    },
    {
      memoryId: 'mem-lesson-2',
      goalId: 'goal-python-fastapi',
      kind: 'LESSON',
      content: '单任务预估超过 90 分钟时顺延率达 62%，应主动切分为 30–60 分钟可验证子步。',
      tags: ['工时校准', '任务粒度', '防拖延'],
      confidence: 0.89,
      validFrom: isoTimestampOffsetMinutes(-60 * 24 * 10),
      validTo: null,
      recallCount: 5,
      lastRecalledAt: isoTimestampOffsetMinutes(-90),
    },
    {
      memoryId: 'mem-pref-3',
      goalId: null,
      kind: 'PREFERENCE',
      content: '周日预留为缓冲与复习日，尽量不安排新的高难度硬截止交付。',
      tags: ['周容量', '缓冲日', '节奏偏好'],
      confidence: 0.86,
      validFrom: isoTimestampOffsetMinutes(-60 * 24 * 20),
      validTo: null,
      recallCount: 6,
      lastRecalledAt: isoTimestampOffsetMinutes(-180),
    },
    {
      memoryId: 'mem-fact-4',
      goalId: 'goal-thesis-polish',
      kind: 'FACT',
      content: '毕业设计论文第 6 章所有吞吐与时延数据须与实测压测报告逐项对应，严禁估算填数。',
      tags: ['毕业答辩', '数据严谨', '论文规范'],
      confidence: 0.95,
      validFrom: isoTimestampOffsetMinutes(-60 * 24 * 7),
      validTo: null,
      recallCount: 4,
      lastRecalledAt: isoTimestampOffsetMinutes(-240),
    },
    {
      memoryId: 'mem-habit-5',
      goalId: 'goal-english-tech-docs',
      kind: 'HABIT',
      content: '晚间 19:30–21:30 适合英语技术文档精读与 SM-2 闪卡回顾，单次 35 分钟体感最佳。',
      tags: ['黄金时段', '英语精读', 'SM-2'],
      confidence: 0.84,
      validFrom: isoTimestampOffsetMinutes(-60 * 24 * 12),
      validTo: null,
      recallCount: 3,
      lastRecalledAt: isoTimestampOffsetMinutes(-420),
    },
    {
      memoryId: 'mem-lesson-6',
      goalId: 'goal-python-fastapi',
      kind: 'LESSON',
      content: '数据库迁移任务需先在临时库验证 downgrade 路径，实测平均比初次估时多花 38%。',
      tags: ['工时校准', '数据库迁移', '技术学习'],
      confidence: 0.88,
      validFrom: isoTimestampOffsetMinutes(-60 * 24 * 5),
      validTo: null,
      recallCount: 4,
      lastRecalledAt: isoTimestampOffsetMinutes(-60),
    },
  ];
}

function buildInitialWechatStatus(): WechatStatusDto {
  const recentMessages: WechatRecentMessageDto[] = [
    {
      id: 'wx-msg-1',
      direction: 'in',
      text: '今天下午刚把乐观锁 409 冲突单测写完，花了 45 分钟，顺便帮我看看明天任务紧不紧。',
      proposalId: null,
      createdAt: isoTimestampOffsetMinutes(-95),
    },
    {
      id: 'wx-msg-2',
      direction: 'out',
      text: '已记录你的 45 分钟进展线索（待确认落库）。明天「梳理 Alembic 迁移可逆性脚本」与「核对第 6 章性能基线表格」合计 150 分钟，高于你的 120 分钟日上限，已草拟顺延方案。',
      proposalId: 'prop-wx-demo-1',
      createdAt: isoTimestampOffsetMinutes(-94),
    },
    {
      id: 'wx-msg-3',
      direction: 'out',
      text: '回复「确认执行」即可按 CAS 事务应用该顺延方案，已完成的历史任务与日志将严格保持 KEEP 不变。',
      proposalId: 'prop-wx-demo-1',
      createdAt: isoTimestampOffsetMinutes(-93),
    },
  ];

  return {
    mode: 'SIMULATOR',
    status: 'BOUND',
    displayName: '演示微信 · GoalRoute 个人助手',
    qrUrl: null,
    lastActiveAt: isoTimestampOffsetMinutes(-93),
    recentMessages,
  };
}

function buildInitialTelemetryRecords(): PendingTelemetryDto[] {
  return [
    {
      recordId: 'tel-gh-1',
      source: 'github',
      externalEventId: 'gh_commit_89a1f2',
      goalId: 'goal-python-fastapi',
      taskId: 'task-1',
      title: 'GitHub Push：feat(engine): 补齐异步会话乐观锁 409 单测',
      summary: '4 files changed, +186 / -24 lines · 分支 feat/async-cas',
      observedMinutes: 45,
      status: 'PENDING',
      payload: { repo: 'GoalRoute', branch: 'feat/async-cas', commits: 2 },
      createdAt: isoTimestampOffsetMinutes(-40),
      resolvedAt: null,
    },
    {
      recordId: 'tel-lc-2',
      source: 'leetcode',
      externalEventId: 'lc_sub_31082',
      goalId: 'goal-python-fastapi',
      taskId: 'task-3',
      title: 'LeetCode AC：210. 课程表 II（拓扑排序与环检测）',
      summary: 'Python 3 · 执行用时 88ms（击败 92%），复用依赖图判环思路',
      observedMinutes: 30,
      status: 'PENDING',
      payload: { problemId: 210, language: 'python3', accepted: true },
      createdAt: isoTimestampOffsetMinutes(-110),
      resolvedAt: null,
    },
    {
      recordId: 'tel-wt-3',
      source: 'wakatime',
      externalEventId: 'wt_sess_0920',
      goalId: 'goal-thesis-polish',
      taskId: 'task-5',
      title: 'WakaTime 专注心跳：LaTeX / Markdown 论文第 6 章编辑',
      summary: '有效键盘活跃 52 分钟，专注文件 thesis-ch6-eval.md',
      observedMinutes: 52,
      status: 'PENDING',
      payload: { editor: 'VS Code', language: 'Markdown' },
      createdAt: isoTimestampOffsetMinutes(-190),
      resolvedAt: null,
    },
  ];
}

function buildInitialReviewCards(): ReviewCardDto[] {
  return [
    {
      cardId: 'card-sm2-1',
      goalId: 'goal-python-fastapi',
      taskId: 'task-1',
      front: 'SQLAlchemy 2.0 异步会话中，为什么 Confirm Apply 需要 CAS sourceVersion + 幂等键双保险？',
      back: 'sourceVersion 防止并发修改导致的写偏斜（返回 409）；Idempotency-Key 防止客户端弱网重试造成重复落库（重放返回原结果）。',
      easinessFactor: 2.5,
      intervalDays: 1,
      repetitions: 0,
      dueDate: isoOffsetDays(0),
      lastReviewedAt: null,
    },
    {
      cardId: 'card-sm2-2',
      goalId: 'goal-python-fastapi',
      taskId: 'task-2',
      front: 'Python 闭包在循环中捕获自由变量的「延迟绑定」陷阱如何消除？',
      back: '循环内定义的函数捕获的是变量引用而非当下值；通过默认参数 `def fn(x=i):` 或 `functools.partial` 在创建时绑定当前值。',
      easinessFactor: 2.6,
      intervalDays: 3,
      repetitions: 1,
      dueDate: isoOffsetDays(-1),
      lastReviewedAt: isoTimestampOffsetMinutes(-60 * 24 * 4),
    },
    {
      cardId: 'card-sm2-3',
      goalId: 'goal-thesis-polish',
      taskId: 'task-5',
      front: 'CP-SAT 求解返回 INFEASIBLE 时，MUS（最小不可满足子集）相比笼统报错的核心价值是什么？',
      back: 'MUS 将几十条全局约束收敛为极小冲突核（如 3 条硬约束），并生成可验证的反事实松弛方案，让用户在明确代价后一键解套。',
      easinessFactor: 2.45,
      intervalDays: 1,
      repetitions: 0,
      dueDate: isoOffsetDays(0),
      lastReviewedAt: null,
    },
    {
      cardId: 'card-sm2-4',
      goalId: 'goal-english-tech-docs',
      taskId: null,
      front: '精读 RFC / API 文档时，“idempotent” 与 “safe” HTTP 方法的严格区别是什么？',
      back: 'Safe（如 GET）承诺不改变服务端可见资源状态；Idempotent（如 PUT、DELETE）允许改状态，但重复执行 N 次的最终状态与执行 1 次一致。',
      easinessFactor: 2.5,
      intervalDays: 2,
      repetitions: 1,
      dueDate: isoOffsetDays(0),
      lastReviewedAt: isoTimestampOffsetMinutes(-60 * 24 * 2),
    },
  ];
}

function buildInitialPersonalSkills(): PersonalSkillDto[] {
  return [
    {
      skillId: 'skill-morning-deep-work',
      slug: 'morning-deep-work',
      title: '上午深度攻坚护盾',
      triggerCondition: '当上午 09:00–11:30 安排架构重构或并发调试任务时',
      strategy: '锁定 90 分钟整块专注窗口，并将杂项沟通与文书核对后置至午后低谷时段',
      markdownBody:
        '## 适用场景\n近 30 天记录显示上午 09:00–11:30 的核心编码完成率达 91%。\n\n## 执行步骤\n1. 开场直接切入当日最高难度任务；\n2. 保持单任务专注，不中途切换零碎事务；\n3. 结束前留 5 分钟回填实际用时与阻塞点。',
      enabled: true,
      confidence: 0.93,
      sourceLogCount: 11,
      updatedAt: isoTimestampOffsetMinutes(-60 * 14),
    },
    {
      skillId: 'skill-over-90m-splitter',
      slug: 'over-90m-task-splitter',
      title: '超长任务 5 分钟破冰拆分',
      triggerCondition: '当单个任务预估超过 90 分钟或已连续顺延 2 次以上时',
      strategy: '先拆出 5 分钟零阻力起步动作，再切为 25–45 分钟可验收子段逐步推进',
      markdownBody:
        '## 观察规律\n单任务预估超过 90 分钟时历史顺延率达 62%。\n\n## 拆分模板\n- 5 分钟探针步：新建复现脚本或列出清单；\n- 25 分钟核心步：跑通主路径并产出可验证结果；\n- 30 分钟收口步：补边界用例并记录日志。',
      enabled: true,
      confidence: 0.89,
      sourceLogCount: 8,
      updatedAt: isoTimestampOffsetMinutes(-60 * 30),
    },
    {
      skillId: 'skill-migration-buffer',
      slug: 'migration-buffer-138x',
      title: '数据库迁移 1.38 倍工时缓冲',
      triggerCondition: '当任务涉及表结构迁移、外键约束或事务并发验证时',
      strategy: '自动按 ×1.38 校准系数预留回退脚本测试工时，防止挤占周中容量',
      markdownBody:
        '## 历史证据\n近 6 次迁移与事务改造任务平均比初估多耗 38% 时间。\n\n## 排期守则\n- 必须先在临时库走通升级与回退闭环；\n- 同一周内高风险底层任务不超过 2 项。',
      enabled: true,
      confidence: 0.86,
      sourceLogCount: 6,
      updatedAt: isoTimestampOffsetMinutes(-60 * 52),
    },
  ];
}

function createInitialStore(): Mock20Store {
  return {
    seq: 100,
    patrolAlerts: buildInitialPatrolAlerts(),
    memoryNodes: buildInitialMemoryNodes(),
    wechatStatus: buildInitialWechatStatus(),
    telemetryRecords: buildInitialTelemetryRecords(),
    reviewCards: buildInitialReviewCards(),
    personalSkills: buildInitialPersonalSkills(),
  };
}

let store: Mock20Store = createInitialStore();

export function resetMock20State(): void {
  store = createInitialStore();
}

function nextId(prefix: string): string {
  store.seq += 1;
  return `${prefix}-${store.seq}`;
}

function computeMemoryEdges(nodes: MemoryNodeDto[]): MemoryEdgeDto[] {
  const edges: MemoryEdgeDto[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < nodes.length; i += 1) {
    for (let j = i + 1; j < nodes.length; j += 1) {
      const a = nodes[i];
      const b = nodes[j];
      const sharedTag = a.tags.some((tag) => b.tags.includes(tag));
      if (sharedTag) {
        const key = `${a.memoryId}->${b.memoryId}:same_tag`;
        if (!seen.has(key)) {
          seen.add(key);
          edges.push({ source: a.memoryId, target: b.memoryId, relation: 'same_tag' });
        }
      }
    }
  }
  return edges;
}

// ---------------------------------------------------------------------------
// 3.1 Pareto 沙盘 & MUS Mock
// ---------------------------------------------------------------------------

function buildMockVerificationTrace(
  depth: ReasoningDepth,
  isOverconstrained: boolean,
  weeklyCap: number,
  dailyCap: number,
  optimismRatio: number,
  relaxedCount: number,
  busyDay: string,
): VerificationTraceDto {
  const roundsMap: Record<ReasoningDepth, number> = {
    fast: 1,
    balanced: 3,
    deep: 5,
  };
  const roundsRun = roundsMap[depth];

  const scoreProgressionMap: Record<ReasoningDepth, number[]> = isOverconstrained
    ? {
        fast: [44],
        balanced: [44, 51, 56],
        deep: [41, 47, 52, 55, 58],
      }
    : {
        fast: [78],
        balanced: [68, 82, 91],
        deep: [64, 74, 83, 90, 95],
      };

  const allFindings: ChallengerFindingDto[] = [
    {
      round: 1,
      scenario: `${formatShortMonthDay(busyDay)}容量尖峰`,
      issue: isOverconstrained
        ? `当日需求超过单日上限 ${dailyCap} 分钟且本周负荷超出 ${weeklyCap} 分钟硬约束`
        : `${formatShortMonthDay(busyDay)}多任务叠加使日工时逼近 ${dailyCap} 分钟上限`,
      fix: isOverconstrained
        ? '定位最小冲突核并生成单日扩容或次要任务顺延的反事实解套方案'
        : '将非关键依赖任务错峰移至相邻低谷日，保留至少 15% 日内缓冲',
    },
    {
      round: 2,
      scenario: '工时乐观偏差冲击',
      issue: `历史实测耗时约为初估的 ×${optimismRatio.toFixed(2)}，直接按初估排期易触发周中连环顺延`,
      fix: `对未完成任务统一应用 ×${optimismRatio.toFixed(2)} 校准工时并重算周负荷峰值`,
    },
    {
      round: 3,
      scenario: '已完成里程碑保护校验',
      issue: '候选排期探索过程中需防止历史已完成节点被误调整或覆盖',
      fix: '锁定全部 COMPLETED 任务为 KEEP 不变量并验证前驱依赖边零违约',
    },
    {
      round: 4,
      scenario: '大颗粒度任务摩擦审查',
      issue: '单次超过 90 分钟任务在历史日志中的拖延率达 62%',
      fix: '标记高阻力任务并在方案摘要中附带 5 分钟破冰起步建议',
    },
    {
      round: 5,
      scenario: '跨周突发阻塞压力测试',
      issue: '若核心阻塞任务再顺延 1 天，交付窗口末段可能缺少吸收余量',
      fix: '在最终截止日前预留弹性缓冲日并输出稳健/均衡/冲刺三档前沿方案',
    },
  ];

  const constraintProofs: ConstraintProofDto[] = [
    { rule: 'COMPLETED_IMMUTABLE', status: 'verified', checkedCount: 1 },
    { rule: 'DAG_PRECEDENCE_ACYCLIC', status: 'verified', checkedCount: 4 },
    {
      rule: 'WEEKLY_CAPACITY_BOUND',
      status: isOverconstrained ? 'violated' : 'verified',
      checkedCount: 3,
    },
    {
      rule: 'DAILY_CAP_BOUND',
      status: isOverconstrained ? 'violated' : 'verified',
      checkedCount: 7,
    },
  ];
  if (relaxedCount > 0) {
    constraintProofs.push({
      rule: 'RELAXED_ASSUMPTIONS_APPLIED',
      status: 'relaxed',
      checkedCount: relaxedCount,
    });
  }

  const musSteps = isOverconstrained
    ? [
        '初始硬约束 12 条',
        '可行性判定发现容量硬冲突',
        '二分删减至 5 条候选约束',
        '收敛最小冲突核 3 条并输出 2 组反事实松弛方案',
      ]
    : relaxedCount > 0
      ? [
          '初始硬约束 12 条',
          `应用 ${relaxedCount} 项反事实松弛条件后复验`,
          '全部剩余硬约束满足（最小冲突核 0 条）',
        ]
      : [
          '初始硬约束 12 条',
          '前置依赖、已完成锁与周/日容量一致性核验通过',
          '无需删减约束（最小冲突核 0 条）',
        ];

  return {
    depth,
    roundsRun,
    scoreProgression: scoreProgressionMap[depth],
    challengerFindings: allFindings.slice(0, roundsRun),
    constraintProofs,
    musSteps,
  };
}

export function mockSimulatePareto(
  goalId: string,
  payload: ParetoSimulateRequest = {},
): ParetoSimulateResponseDto {
  const weeklyCap = Math.max(60, payload.weeklyAvailableMinutes ?? 240);
  const deadlineShiftDays = payload.deadlineShiftDays ?? 0;
  const dailyCap = Math.max(30, payload.dailyCapMinutes ?? 120);
  const applyCalibration = payload.applyCognitiveCalibration ?? true;
  const depth: ReasoningDepth = payload.reasoningDepth ?? 'balanced';
  const relaxed = new Set(payload.relaxedAssumptions ?? []);
  const optimismRatio = applyCalibration ? 1.38 : 1.0;

  const week0 = startOfWeekIso(0);
  const week1 = startOfWeekIso(1);
  const week2 = startOfWeekIso(2);
  const busyDay = isoOffsetDays(3);
  const dailyCapAssumption = `daily_capacity:${busyDay}`;
  const windowAssumption = 'task_window:task-3';

  const isOverconstrained =
    (weeklyCap < 180 || dailyCap < 60 || deadlineShiftDays <= -5) &&
    !relaxed.has(dailyCapAssumption) &&
    !relaxed.has(windowAssumption);

  const verificationTrace = buildMockVerificationTrace(
    depth,
    isOverconstrained,
    weeklyCap,
    dailyCap,
    optimismRatio,
    relaxed.size,
    busyDay,
  );
  const depthSolveMs: Record<ReasoningDepth, number> = { fast: 18, balanced: 36, deep: 64 };

  const scaleMinutes = (base: number) => Math.round((base * optimismRatio) / 5) * 5;

  const baseTasks: ParetoTaskDiffDto[] = [
    {
      taskId: 'task-4',
      stageId: 'stage-1',
      title: '完成 FastAPI 错误信封与 CSRF 中间件接线',
      status: 'COMPLETED',
      oldDueDate: isoOffsetDays(-5),
      newDueDate: isoOffsetDays(-5),
      oldMinutes: 90,
      newMinutes: 90,
      operation: 'KEEP',
      lockedKeep: true,
    },
    {
      taskId: 'task-1',
      stageId: 'stage-2',
      title: '完成 SQLAlchemy 2.0 异步会话与乐观锁单元测试',
      status: 'IN_PROGRESS',
      oldDueDate: isoOffsetDays(0),
      newDueDate: isoOffsetDays(1 + Math.max(-1, Math.min(3, deadlineShiftDays))),
      oldMinutes: 90,
      newMinutes: scaleMinutes(90),
      operation: 'UPDATE',
      lockedKeep: false,
    },
    {
      taskId: 'task-2',
      stageId: 'stage-2',
      title: '梳理 Alembic 迁移可逆性脚本并验证降级路径',
      status: 'BLOCKED',
      oldDueDate: isoOffsetDays(-2),
      newDueDate: isoOffsetDays(3 + Math.max(0, deadlineShiftDays)),
      oldMinutes: 60,
      newMinutes: scaleMinutes(65),
      operation: 'UPDATE',
      lockedKeep: false,
    },
    {
      taskId: 'task-3',
      stageId: 'stage-2',
      title: '实现 Proposal Confirm Apply 幂等键重放测试',
      status: 'TODO',
      oldDueDate: isoOffsetDays(4),
      newDueDate: isoOffsetDays(6 + deadlineShiftDays),
      oldMinutes: 75,
      newMinutes: scaleMinutes(75),
      operation: 'UPDATE',
      lockedKeep: false,
    },
  ];

  if (isOverconstrained) {
    const conflict: MusConflictSetDto = {
      summary: `3 条硬约束无法同时成立：周容量 ${weeklyCap}m / 日上限 ${dailyCap}m 导致第 1 周超出容量上限 90 分钟`,
      minimal: true,
      coreSize: 3,
      involves: [
        {
          assumptionId: dailyCapAssumption,
          group: 'daily_capacity',
          descriptor: `${busyDay} 当日上限 ${dailyCap}m（当前任务需求 ${dailyCap + 60}m）`,
          specIds: ['task-2', 'task-3'],
          relaxLabel: '当日扩容 +60m',
        },
        {
          assumptionId: windowAssumption,
          group: 'task_window',
          descriptor: '「实现 Proposal Confirm Apply 幂等键重放测试」被硬截止窗口锁定在本周内',
          specIds: ['task-3'],
          relaxLabel: '顺延次要任务 +3 天',
        },
        {
          assumptionId: `weekly_capacity:${week0}`,
          group: 'weekly_capacity',
          descriptor: `${formatShortMonthDay(week0)} 所在周总工时硬上限 ${weeklyCap}m`,
          specIds: ['task-1', 'task-2', 'task-3'],
          relaxLabel: '本周扩容 +60m',
        },
      ],
      counterfactuals: [
        {
          key: 'delay_secondary',
          label: '方案 A · 顺延次要任务 +3 天',
          summary: '零加班，将「幂等键重放测试」顺延 3 天，稳住主里程碑交付',
          relaxedAssumptions: [windowAssumption],
        },
        {
          key: 'expand_daily_cap',
          label: '方案 B · 单日临时扩容 +60m',
          summary: `仅在 ${formatShortMonthDay(busyDay)} 放宽单日上限 60 分钟，不改变整体截止日`,
          relaxedAssumptions: [dailyCapAssumption],
        },
      ],
    };

    const overloadedWeekly: ParetoWeeklyLoadDto[] = [
      { weekStart: week0, plannedMinutes: weeklyCap + 90, capacityMinutes: weeklyCap, ratio: round2((weeklyCap + 90) / weeklyCap), level: 'overload' },
      { weekStart: week1, plannedMinutes: Math.round(weeklyCap * 0.92), capacityMinutes: weeklyCap, ratio: 0.92, level: 'warning' },
      { weekStart: week2, plannedMinutes: Math.round(weeklyCap * 0.65), capacityMinutes: weeklyCap, ratio: 0.65, level: 'normal' },
    ];

    return {
      goalId,
      sourceVersion: 'sv-7',
      solverStatus: 'INFEASIBLE',
      solveTimeMs: depthSolveMs[depth] + 6,
      optimalityGap: 0,
      weeklyCapacityMinutes: weeklyCap,
      calibrationApplied: applyCalibration,
      optimismRatio,
      weeklyLoad: overloadedWeekly,
      bindingConstraints: [
        { id: dailyCapAssumption, family: 'daily_capacity', label: `${formatShortMonthDay(busyDay)}工时已触达硬上限 ${dailyCap}m` },
        { id: `weekly_capacity:${week0}`, family: 'weekly_capacity', label: `本周容量已超载（${weeklyCap + 90}m / ${weeklyCap}m）` },
      ],
      conflict,
      variants: [],
      verificationTrace,
    };
  }

  const w0Planned = Math.min(weeklyCap, Math.round(weeklyCap * 0.88));
  const w1Planned = Math.round(weeklyCap * 0.78);
  const w2Planned = Math.round(weeklyCap * 0.62);

  const weeklyLoad: ParetoWeeklyLoadDto[] = [
    { weekStart: week0, plannedMinutes: w0Planned, capacityMinutes: weeklyCap, ratio: round2(w0Planned / weeklyCap), level: computeLoadLevel(w0Planned / weeklyCap) },
    { weekStart: week1, plannedMinutes: w1Planned, capacityMinutes: weeklyCap, ratio: round2(w1Planned / weeklyCap), level: computeLoadLevel(w1Planned / weeklyCap) },
    { weekStart: week2, plannedMinutes: w2Planned, capacityMinutes: weeklyCap, ratio: round2(w2Planned / weeklyCap), level: computeLoadLevel(w2Planned / weeklyCap) },
  ];

  const conservativeTasks = baseTasks.map((t) =>
    t.lockedKeep ? t : { ...t, newDueDate: t.newDueDate ? isoOffsetDays(4 + Math.max(0, deadlineShiftDays)) : null },
  );
  const sprintTasks = baseTasks.map((t) =>
    t.lockedKeep ? t : { ...t, newDueDate: t.newDueDate ? isoOffsetDays(1 + Math.max(-2, deadlineShiftDays)) : null },
  );

  const variants: ParetoVariantDto[] = [
    {
      key: 'conservative',
      label: '稳健保底',
      summary: '峰值周负荷压至 74%，预留 4 天风险缓冲，适合高不确定性调试期',
      estimatedFinishDate: isoOffsetDays(22 + deadlineShiftDays),
      peakWeeklyMinutes: Math.round(weeklyCap * 0.74),
      bufferDays: 4,
      riskScore: 16,
      changedTaskCount: 3,
      tasks: conservativeTasks,
    },
    {
      key: 'balanced',
      label: '均衡推进',
      summary: `按认知校准系数 ×${optimismRatio.toFixed(2)} 平滑排程，兼顾交付节奏与缓冲`,
      estimatedFinishDate: isoOffsetDays(17 + deadlineShiftDays),
      peakWeeklyMinutes: w0Planned,
      bufferDays: 2,
      riskScore: 28,
      changedTaskCount: 3,
      tasks: baseTasks,
    },
    {
      key: 'sprint',
      label: '极限冲刺',
      summary: '优先锁定核心里程碑，前置关键路径任务，预留 1 天兜底缓冲',
      estimatedFinishDate: isoOffsetDays(13 + deadlineShiftDays),
      peakWeeklyMinutes: Math.round(weeklyCap * 0.96),
      bufferDays: 1,
      riskScore: 46,
      changedTaskCount: 3,
      tasks: sprintTasks,
    },
  ];

  return {
    goalId,
    sourceVersion: 'sv-7',
    solverStatus: 'OPTIMAL',
    solveTimeMs: depthSolveMs[depth],
    optimalityGap: 0.0,
    weeklyCapacityMinutes: weeklyCap,
    calibrationApplied: applyCalibration,
    optimismRatio,
    weeklyLoad,
    bindingConstraints: [
      { id: dailyCapAssumption, family: 'daily_capacity', label: `${formatShortMonthDay(busyDay)}工时接近单日上限 ${dailyCap}m` },
      { id: 'completed_keep_invariant', family: 'invariant', label: '已完成任务与执行日志强制锁为 KEEP' },
    ],
    conflict: null,
    variants,
    verificationTrace,
  };
}

export const buildMockParetoSimulation = mockSimulatePareto;

export function mockCreateProposalFromSimulation(
  goalId: string,
  payload: CreateProposalFromSimulationRequest,
): ProposalDto {
  const now = new Date().toISOString();
  const proposalId = nextId('prop-sim');
  const diffs: DiffDto[] = payload.tasks.map((item) => {
    const isKeep = item.status === 'COMPLETED' || item.lockedKeep || item.operation === 'KEEP';
    return {
      operation: isKeep ? 'KEEP' : item.operation,
      entityType: 'TASK',
      targetId: item.taskId,
      localRef: null,
      before: {
        title: item.title,
        stageRef: item.stageId,
        status: item.status,
        dueDate: item.oldDueDate,
        plannedMinutes: item.oldMinutes,
      },
      after: isKeep
        ? null
        : {
            title: item.title,
            stageRef: item.stageId,
            status: item.status,
            dueDate: item.newDueDate,
            plannedMinutes: item.newMinutes,
          },
      fieldChanges: isKeep
        ? []
        : [
            ...(item.oldDueDate !== item.newDueDate
              ? [{ path: 'dueDate', before: item.oldDueDate, after: item.newDueDate }]
              : []),
            ...(item.oldMinutes !== item.newMinutes
              ? [{ path: 'plannedMinutes', before: item.oldMinutes, after: item.newMinutes }]
              : []),
          ],
      reason: isKeep ? '已完成任务严格保持 KEEP 不变' : `来自帕累托沙盘方案「${payload.variantKey}」`,
    };
  });

  return {
    proposalId,
    attemptId: nextId('att-sim'),
    goalId,
    mode: 'ADJUSTMENT',
    status: 'PENDING_REVIEW',
    proposalRevision: 1,
    sourceVersion: payload.sourceVersion || 'sv-7',
    sourceCapturedAt: now,
    summary: payload.summary || `沙盘方案（${payload.variantKey}）待审提案`,
    diffs,
    isStale: false,
    createdAt: now,
    updatedAt: now,
    confirmation: null,
  };
}

// ---------------------------------------------------------------------------
// 3.2 跨目标全局整合日历 Mock
// ---------------------------------------------------------------------------

export function mockGetGlobalCalendar(from?: string, to?: string): GlobalCalendarResponseDto {
  const effectiveFrom = from || isoOffsetDays(-7);
  const effectiveTo = to || isoOffsetDays(21);

  const goals: GlobalCalendarGoalDto[] = [
    {
      goalId: 'goal-python-fastapi',
      title: '三个月掌握 Python 与 FastAPI 工程实战',
      category: '技术学习',
      colorToken: 'cyan',
    },
    {
      goalId: 'goal-thesis-polish',
      title: '完成毕业设计论文定稿与答辩演练',
      category: '个人项目',
      colorToken: 'violet',
    },
    {
      goalId: 'goal-english-tech-docs',
      title: '英语技术文档精读与表达进阶',
      category: '语言提升',
      colorToken: 'emerald',
    },
  ];

  const allItems: GlobalCalendarItemDto[] = [
    {
      taskId: 'task-4',
      goalId: 'goal-python-fastapi',
      goalTitle: goals[0].title,
      goalCategory: goals[0].category,
      stageId: 'stage-1',
      title: '完成 FastAPI 错误信封与 CSRF 中间件接线',
      status: 'COMPLETED',
      priority: '高',
      dueDate: isoOffsetDays(-4),
      plannedMinutes: 90,
      actualMinutes: 85,
      dueBadge: 'completed',
    },
    {
      taskId: 'task-2',
      goalId: 'goal-python-fastapi',
      goalTitle: goals[0].title,
      goalCategory: goals[0].category,
      stageId: 'stage-2',
      title: '梳理 Alembic 迁移可逆性脚本并验证降级路径',
      status: 'BLOCKED',
      priority: '高',
      dueDate: isoOffsetDays(-2),
      plannedMinutes: 60,
      actualMinutes: 30,
      dueBadge: 'overdue',
    },
    {
      taskId: 'task-1',
      goalId: 'goal-python-fastapi',
      goalTitle: goals[0].title,
      goalCategory: goals[0].category,
      stageId: 'stage-2',
      title: '完成 SQLAlchemy 2.0 异步会话与乐观锁单元测试',
      status: 'IN_PROGRESS',
      priority: '高',
      dueDate: isoOffsetDays(0),
      plannedMinutes: 90,
      actualMinutes: 45,
      dueBadge: 'today',
    },
    {
      taskId: 'task-5',
      goalId: 'goal-thesis-polish',
      goalTitle: goals[1].title,
      goalCategory: goals[1].category,
      stageId: 'stage-thesis-1',
      title: '核对第 6 章性能基线表格与测试证据索引',
      status: 'TODO',
      priority: '高',
      dueDate: isoOffsetDays(0),
      plannedMinutes: 60,
      actualMinutes: 0,
      dueBadge: 'today',
    },
    {
      taskId: 'task-3',
      goalId: 'goal-python-fastapi',
      goalTitle: goals[0].title,
      goalCategory: goals[0].category,
      stageId: 'stage-2',
      title: '实现 Proposal Confirm Apply 幂等键重放测试',
      status: 'TODO',
      priority: '高',
      dueDate: isoOffsetDays(2),
      plannedMinutes: 75,
      actualMinutes: 0,
      dueBadge: 'due_soon',
    },
    {
      taskId: 'task-en-1',
      goalId: 'goal-english-tech-docs',
      goalTitle: goals[2].title,
      goalCategory: goals[2].category,
      stageId: 'stage-en-1',
      title: '精读 RFC 9110 幂等与缓存语义章节并提炼 5 张闪卡',
      status: 'TODO',
      priority: '中',
      dueDate: isoOffsetDays(3),
      plannedMinutes: 45,
      actualMinutes: 0,
      dueBadge: 'due_soon',
    },
    {
      taskId: 'task-thesis-2',
      goalId: 'goal-thesis-polish',
      goalTitle: goals[1].title,
      goalCategory: goals[1].category,
      stageId: 'stage-thesis-2',
      title: '绘制 GoalRoute 2.0 神经符号架构演进图与答辩 PPT 骨架',
      status: 'TODO',
      priority: '高',
      dueDate: isoOffsetDays(5),
      plannedMinutes: 90,
      actualMinutes: 0,
      dueBadge: 'normal',
    },
    {
      taskId: 'task-py-6',
      goalId: 'goal-python-fastapi',
      goalTitle: goals[0].title,
      goalCategory: goals[0].category,
      stageId: 'stage-3',
      title: '联调 AG-UI WebSocket 保序与重连补偿用例',
      status: 'TODO',
      priority: '中',
      dueDate: isoOffsetDays(8),
      plannedMinutes: 90,
      actualMinutes: 0,
      dueBadge: 'normal',
    },
    {
      taskId: 'task-en-2',
      goalId: 'goal-english-tech-docs',
      goalTitle: goals[2].title,
      goalCategory: goals[2].category,
      stageId: 'stage-en-2',
      title: '精读 OR-Tools CP-SAT 约束建模英文官方指南',
      status: 'TODO',
      priority: '低',
      dueDate: isoOffsetDays(11),
      plannedMinutes: 60,
      actualMinutes: 0,
      dueBadge: 'normal',
    },
  ];

  const items = allItems.filter((item) => item.dueDate >= effectiveFrom && item.dueDate <= effectiveTo);
  const resolvedItems = items.length > 0 ? items : allItems;

  const weeklyPortfolioLoad: PortfolioWeeklyLoadDto[] = [
    {
      weekStart: startOfWeekIso(0),
      totalPlannedMinutes: 420,
      totalCapacityMinutes: 540,
      ratio: round2(420 / 540),
      byGoal: {
        'goal-python-fastapi': 225,
        'goal-thesis-polish': 150,
        'goal-english-tech-docs': 45,
      },
    },
    {
      weekStart: startOfWeekIso(1),
      totalPlannedMinutes: 585,
      totalCapacityMinutes: 540,
      ratio: round2(585 / 540),
      byGoal: {
        'goal-python-fastapi': 300,
        'goal-thesis-polish': 195,
        'goal-english-tech-docs': 90,
      },
    },
    {
      weekStart: startOfWeekIso(2),
      totalPlannedMinutes: 360,
      totalCapacityMinutes: 540,
      ratio: round2(360 / 540),
      byGoal: {
        'goal-python-fastapi': 180,
        'goal-thesis-polish': 120,
        'goal-english-tech-docs': 60,
      },
    },
    {
      weekStart: startOfWeekIso(3),
      totalPlannedMinutes: 270,
      totalCapacityMinutes: 540,
      ratio: round2(270 / 540),
      byGoal: {
        'goal-python-fastapi': 120,
        'goal-thesis-polish': 90,
        'goal-english-tech-docs': 60,
      },
    },
  ];

  return {
    from: effectiveFrom,
    to: effectiveTo,
    timezone: 'Asia/Shanghai',
    goals,
    items: resolvedItems,
    weeklyPortfolioLoad,
  };
}

// ---------------------------------------------------------------------------
// 3.3 防拖延 5 分钟微步粉碎机 Mock
// ---------------------------------------------------------------------------

export function mockBreakTaskFriction(
  taskId: string,
  payload: FrictionBreakRequest = {},
): FrictionBreakResponseDto {
  const reason = payload.reason?.trim();
  const isAlembic = taskId === 'task-2';
  const goalId = taskId === 'task-5' ? 'goal-thesis-polish' : 'goal-python-fastapi';

  const diagnosis = reason
    ? `检测到受阻线索「${reason}」，当前任务认知启动阻力偏高，建议先用 5 分钟零门槛探针步破冰。`
    : '该任务颗粒度偏大且已出现停滞，已按「5m 零阻力起步 → 20m 最小闭环 → 30m 验收收口」拆解微步。';

  const microSteps = isAlembic
    ? [
        {
          title: '打开迁移脚本并用注释标出 3 张含外键表的创建顺序',
          plannedMinutes: 5,
          completionCriteria: '列出 upgrade 建表顺序与反向 downgrade 删表清单',
        },
        {
          title: '在本地临时库运行单步 downgrade -1 并捕获首个报错行',
          plannedMinutes: 20,
          completionCriteria: '定位具体外键约束名称并补齐 op.drop_constraint',
        },
        {
          title: '跑通 upgrade head -> downgrade base -> upgrade head 全链路',
          plannedMinutes: 30,
          completionCriteria: '终端退出码为 0 且 alembic current 指向最新 head',
        },
      ]
    : [
        {
          title: '新建最小复现脚本并写出 1 个待测空函数与断言占位',
          plannedMinutes: 5,
          completionCriteria: '文件可被本地运行器识别并输出首个清晰失败提示',
        },
        {
          title: '跑通核心快乐路径并打印关键状态快照',
          plannedMinutes: 20,
          completionCriteria: '核心路径输入输出与契约字段 100% 一致',
        },
        {
          title: '补齐 1 条边界异常用例并整理提交记录',
          plannedMinutes: 30,
          completionCriteria: '单测全绿并写入一条执行日志记录实际耗时',
        },
      ];

  return {
    taskId,
    goalId,
    diagnosis,
    microSteps,
    proposalId: payload.createProposal ? nextId('prop-friction') : null,
  };
}

// ---------------------------------------------------------------------------
// 3.4 计划时间旅行机 & 三方 Rebase Mock
// ---------------------------------------------------------------------------

export function mockGetGoalTimeline(goalId: string): GoalTimelineResponseDto {
  return {
    goalId,
    currentVersion: 'sv-5',
    frames: [
      {
        revision: 1,
        sourceVersion: 'sv-1',
        actor: 'CONFIRMATION',
        label: '初始蓝图确认',
        summary: '建立 2 个阶段与 4 项基础任务，周容量基线 240 分钟',
        changedCount: 6,
        createdAt: isoTimestampOffsetMinutes(-60 * 24 * 10),
      },
      {
        revision: 2,
        sourceVersion: 'sv-2',
        actor: 'USER',
        label: '完成里程碑并记录执行日志',
        summary: '标记「FastAPI 错误信封与 CSRF 中间件接线」已完成（实际 85 分钟）',
        changedCount: 1,
        createdAt: isoTimestampOffsetMinutes(-60 * 24 * 5),
      },
      {
        revision: 3,
        sourceVersion: 'sv-3',
        actor: 'CONFIRMATION',
        label: '认知校准重排（×1.38）',
        summary: '根据历史实际/预估比，自动上调异步事务模块预估工时',
        changedCount: 3,
        createdAt: isoTimestampOffsetMinutes(-60 * 24 * 3),
      },
      {
        revision: 4,
        sourceVersion: 'sv-4',
        actor: 'USER',
        label: '标记 Alembic 迁移受阻',
        summary: '记录外键降级顺序冲突，触发主动巡检与微步粉碎建议',
        changedCount: 1,
        createdAt: isoTimestampOffsetMinutes(-60 * 18),
      },
      {
        revision: 5,
        sourceVersion: 'sv-5',
        actor: 'CONFIRMATION',
        label: '帕累托均衡方案应用',
        summary: '本周负载压降至 270 / 300 分钟，保留全部已完成任务不变',
        changedCount: 4,
        createdAt: isoTimestampOffsetMinutes(-60 * 2),
      },
    ],
  };
}

export function mockGetGoalTimelineSnapshot(
  goalId: string,
  revision: number,
): GoalTimelineSnapshotDto {
  const safeRev = Math.max(1, revision);
  const stages: StageDto[] = [
    { stageId: 'stage-1', goalId, title: '阶段一 · 契约与基础路由', order: 1 },
    { stageId: 'stage-2', goalId, title: '阶段二 · 数据持久化与事务', order: 2 },
  ];
  const tasks: TaskDto[] = [
    {
      taskId: 'task-4',
      goalId,
      stageId: 'stage-1',
      parentTaskId: null,
      title: '完成 FastAPI 错误信封与 CSRF 中间件接线',
      status: safeRev >= 2 ? 'COMPLETED' : 'IN_PROGRESS',
      dueDate: isoOffsetDays(-4),
      priority: '高',
      plannedMinutes: 90,
      completionCriteria: '所有 4xx/5xx 统一输出 error.requestId',
    },
    {
      taskId: 'task-1',
      goalId,
      stageId: 'stage-2',
      parentTaskId: null,
      title: '完成 SQLAlchemy 2.0 异步会话与乐观锁单元测试',
      status: safeRev >= 3 ? 'IN_PROGRESS' : 'TODO',
      dueDate: isoOffsetDays(safeRev >= 5 ? 1 : 0),
      priority: '高',
      plannedMinutes: safeRev >= 3 ? 90 : 60,
      completionCriteria: '覆盖 409 并发冲突与正常提交回读',
    },
    {
      taskId: 'task-2',
      goalId,
      stageId: 'stage-2',
      parentTaskId: null,
      title: '梳理 Alembic 迁移可逆性脚本并验证降级路径',
      status: safeRev >= 4 ? 'BLOCKED' : 'TODO',
      dueDate: isoOffsetDays(safeRev >= 5 ? 3 : -2),
      priority: '高',
      plannedMinutes: safeRev >= 3 ? 75 : 60,
      completionCriteria: '临时库完成 upgrade/downgrade 闭环无报错',
    },
  ];

  return {
    goalId,
    revision: safeRev,
    sourceVersion: `sv-${safeRev}`,
    stages,
    tasks,
  };
}

export function mockCreateRollbackProposal(goalId: string, revision: number): ProposalDto {
  const now = new Date().toISOString();
  return {
    proposalId: nextId('prop-rollback'),
    attemptId: nextId('att-rollback'),
    goalId,
    mode: 'ADJUSTMENT',
    status: 'PENDING_REVIEW',
    proposalRevision: 1,
    sourceVersion: 'sv-5',
    sourceCapturedAt: now,
    summary: `安全回滚至版本 sv-${revision}（已自动强制保留期间全部 COMPLETED 任务与执行日志）`,
    diffs: [
      {
        operation: 'KEEP',
        entityType: 'TASK',
        targetId: 'task-4',
        localRef: null,
        before: { title: '完成 FastAPI 错误信封与 CSRF 中间件接线', status: 'COMPLETED' },
        after: null,
        fieldChanges: [],
        reason: '回滚保护不变量：期间已完成任务不可被回退覆盖',
      },
      {
        operation: 'UPDATE',
        entityType: 'TASK',
        targetId: 'task-2',
        localRef: null,
        before: { title: '梳理 Alembic 迁移可逆性脚本并验证降级路径', dueDate: isoOffsetDays(3), plannedMinutes: 75 },
        after: { title: '梳理 Alembic 迁移可逆性脚本并验证降级路径', dueDate: isoOffsetDays(1), plannedMinutes: 60 },
        fieldChanges: [
          { path: 'dueDate', before: isoOffsetDays(3), after: isoOffsetDays(1) },
          { path: 'plannedMinutes', before: 75, after: 60 },
        ],
        reason: `恢复至 sv-${revision} 排期快照`,
      },
    ],
    isStale: false,
    createdAt: now,
    updatedAt: now,
    confirmation: null,
  };
}

export function mockGetProposalRebasePreview(proposalId: string): RebasePreviewResponseDto {
  return {
    proposalId,
    baseVersion: 'sv-4',
    currentVersion: 'sv-5',
    autoApplicable: [
      {
        taskId: 'task-3',
        title: '实现 Proposal Confirm Apply 幂等键重放测试',
        operation: 'UPDATE',
        field: 'dueDate',
        summary: `截止日自动顺延至 ${isoOffsetDays(4)}（无并发改动）`,
      },
    ],
    conflicts: [
      {
        taskId: 'task-1',
        field: 'status',
        baseValue: 'TODO',
        currentValue: 'IN_PROGRESS',
        proposalValue: 'TODO',
      },
      {
        taskId: 'task-2',
        field: 'plannedMinutes',
        baseValue: 60,
        currentValue: 75,
        proposalValue: 90,
      },
    ],
  };
}

// ---------------------------------------------------------------------------
// 3.5 认知孪生画像、巡检与情景记忆 Mock
// ---------------------------------------------------------------------------

export function mockGetCognitiveProfile(): CognitiveProfileDto {
  const energyCurve24h = Array.from({ length: 24 }, (_, hour) => {
    const scoreMap: Record<number, { score: number; completedCount: number }> = {
      8: { score: 0.72, completedCount: 2 },
      9: { score: 0.92, completedCount: 5 },
      10: { score: 0.95, completedCount: 6 },
      11: { score: 0.86, completedCount: 4 },
      14: { score: 0.68, completedCount: 2 },
      15: { score: 0.76, completedCount: 3 },
      16: { score: 0.74, completedCount: 2 },
      19: { score: 0.84, completedCount: 4 },
      20: { score: 0.9, completedCount: 5 },
      21: { score: 0.82, completedCount: 3 },
    };
    const hit = scoreMap[hour];
    return {
      hour,
      score: hit ? hit.score : hour >= 0 && hour <= 6 ? 0.12 : 0.45,
      completedCount: hit ? hit.completedCount : 0,
    };
  });

  return {
    sampleCount: 18,
    confidence: 'high',
    optimismRatio: 1.38,
    completionRate30d: 0.78,
    deferralRateOver90m: 0.62,
    byCategory: [
      { category: '技术学习', optimismRatio: 1.44, sampleCount: 10 },
      { category: '个人项目', optimismRatio: 1.32, sampleCount: 5 },
      { category: '语言提升', optimismRatio: 1.15, sampleCount: 3 },
    ],
    energyCurve24h,
    goldenWindows: ['09:00-11:30', '19:30-21:30'],
    frictionCandidates: [
      {
        taskId: 'task-2',
        goalId: 'goal-python-fastapi',
        title: '梳理 Alembic 迁移可逆性脚本并验证降级路径',
        plannedMinutes: 120,
        deferralCount: 3,
        reason: '已标记受阻且连续顺延，建议立即拆出 5 分钟起步步',
      },
      {
        taskId: 'task-3',
        goalId: 'goal-python-fastapi',
        title: '实现 Proposal Confirm Apply 幂等键重放测试',
        plannedMinutes: 110,
        deferralCount: 2,
        reason: '单任务超过 90 分钟高拖延阈值',
      },
    ],
  };
}

export function mockGetPatrolAlerts(tick = true): PatrolAlertsResponseDto {
  return {
    generatedAt: new Date().toISOString(),
    ranTick: tick,
    items: store.patrolAlerts
      .filter((alert) => alert.status === 'OPEN')
      .map((alert) => ({ ...alert, suggestedAction: { ...alert.suggestedAction, payload: { ...alert.suggestedAction.payload } } })),
  };
}

export function mockRunPatrol(): PatrolAlertsResponseDto {
  const openItems = store.patrolAlerts.filter((alert) => alert.status === 'OPEN');
  if (openItems.length === 0) {
    store.patrolAlerts.unshift({
      alertId: nextId('patrol-tick'),
      goalId: 'goal-thesis-polish',
      ruleCode: 'DEADLINE_RISK',
      severity: 'warning',
      title: '新一轮巡检发现临期论文校对风险',
      summary: `「核对第 6 章性能基线表格与测试证据索引」截止日临近（${isoOffsetDays(0)}），建议优先安排在今日黄金时段完成。`,
      suggestedAction: {
        type: 'plan_review',
        payload: { goalId: 'goal-thesis-polish', taskId: 'task-5' },
      },
      status: 'OPEN',
      createdAt: new Date().toISOString(),
    });
  }
  return mockGetPatrolAlerts(true);
}

export function mockDismissPatrolAlert(alertId: string): PatrolAlertDto {
  const target = store.patrolAlerts.find((alert) => alert.alertId === alertId);
  if (target) {
    target.status = 'DISMISSED';
    return { ...target };
  }
  return {
    alertId,
    goalId: null,
    ruleCode: 'STALE_GOAL',
    severity: 'info',
    title: '巡检提醒已忽略',
    summary: '该告警已归档。',
    suggestedAction: { type: 'plan_review', payload: {} },
    status: 'DISMISSED',
    createdAt: new Date().toISOString(),
  };
}

export function mockGetMemoryGraph(): MemoryGraphResponseDto {
  const nodes = store.memoryNodes.map((n) => ({ ...n, tags: [...n.tags] }));
  const edges = computeMemoryEdges(nodes);
  const avgRecallConfidence =
    nodes.length > 0
      ? round2(nodes.reduce((sum, item) => sum + item.confidence, 0) / nodes.length)
      : 0;
  return {
    nodes,
    edges,
    drift: {
      status: avgRecallConfidence >= 0.78 ? 'healthy' : 'watch',
      avgRecallConfidence,
    },
  };
}

export function mockCreateMemoryEvent(payload: CreateMemoryEventRequest): MemoryNodeDto {
  const now = new Date().toISOString();
  const node: MemoryNodeDto = {
    memoryId: nextId('mem'),
    goalId: payload.goalId ?? null,
    kind: payload.kind,
    content: payload.content,
    tags: payload.tags && payload.tags.length > 0 ? [...payload.tags] : ['用户新增'],
    confidence: payload.confidence ?? 0.9,
    validFrom: now,
    validTo: null,
    recallCount: 1,
    lastRecalledAt: now,
  };
  store.memoryNodes = [node, ...store.memoryNodes];
  return { ...node, tags: [...node.tags] };
}

export function mockDeleteMemoryEvent(eventId: string): void {
  store.memoryNodes = store.memoryNodes.filter((item) => item.memoryId !== eventId);
}

// ---------------------------------------------------------------------------
// 5.2 Wave 2 微信通道 Mock
// ---------------------------------------------------------------------------

export function mockGetWechatStatus(): WechatStatusDto {
  return {
    ...store.wechatStatus,
    recentMessages: store.wechatStatus.recentMessages.map((m) => ({ ...m })),
  };
}

export function mockCreateWechatBindCode(
  payload: WechatBindCodeRequest,
): WechatBindCodeResponseDto {
  const token = nextId('bind');
  if (payload.mode === 'ILINK') {
    store.wechatStatus = {
      ...store.wechatStatus,
      mode: 'ILINK',
      status: 'WAITING_SCAN',
      qrUrl: `ilink://goalroute/bind?token=${token}`,
      lastActiveAt: new Date().toISOString(),
    };
    return {
      status: 'WAITING_SCAN',
      mode: 'ILINK',
      qrPayload: `ilink://goalroute/bind?token=${token}`,
      expiresInSec: 180,
      note: '无微信凭证时自动切换为高保真本地模拟器模式',
    };
  }

  store.wechatStatus = {
    ...store.wechatStatus,
    mode: 'SIMULATOR',
    status: 'BOUND',
    displayName: '演示微信 · GoalRoute 个人助手',
    qrUrl: null,
    lastActiveAt: new Date().toISOString(),
  };
  return {
    status: 'BOUND',
    mode: 'SIMULATOR',
    qrPayload: null,
    expiresInSec: 180,
    note: '已启用本地高保真微信个人助手模拟器，可直接发送指令触发真实审批链路',
  };
}

export function mockSimulateWechatMessage(
  payload: WechatSimulateRequest,
): WechatSimulateResponseDto {
  const text = payload.text.trim();
  const now = new Date().toISOString();

  store.wechatStatus.recentMessages.push({
    id: nextId('wx-in'),
    direction: 'in',
    text,
    proposalId: null,
    createdAt: now,
  });

  let response: WechatSimulateResponseDto;

  if (/确认|批准|同意|执行/.test(text)) {
    response = {
      replyText: '已按 CAS 乐观锁事务完成方案落库，版本号升级为 sv-8，全部已完成任务严格保留不变。',
      intent: 'confirm_proposal',
      proposalId: 'prop-wx-demo-1',
      actionCard: null,
      confirmed: true,
    };
  } else if (/拆|5分钟|起步|受阻|卡住/.test(text)) {
    const proposalId = nextId('prop-wx-friction');
    response = {
      replyText: '已为当前受阻任务拆解 3 个微步（首步仅需 5 分钟零阻力启动），并生成待审提案。回复「确认执行」即可应用。',
      intent: 'friction_break',
      proposalId,
      actionCard: {
        title: '待审微步拆分方案',
        summary: '5m 探针起步 + 20m 最小闭环 + 30m 验收收口，零影响已完成任务',
        confirmPhrase: '确认执行',
      },
      confirmed: false,
    };
  } else if (/顺延|延期|重排|调整|只学了|分钟/.test(text)) {
    const proposalId = nextId('prop-wx-adjust');
    response = {
      replyText: `已结合你的认知工时系数（×1.38）重排后续 3 天任务，将本周负荷收敛在容量上限内（截止顺延至 ${isoOffsetDays(4)}）。回复「确认执行」后才正式写入计划。`,
      intent: 'plan_adjust',
      proposalId,
      actionCard: {
        title: '待审顺延重排方案',
        summary: `错峰顺延 2 项临期任务至 ${isoOffsetDays(4)}，本周负载降至 86%`,
        confirmPhrase: '确认执行',
      },
      confirmed: false,
    };
  } else {
    response = {
      replyText: `今日（${isoOffsetDays(0)}）共有 2 项到期任务与 1 项受阻任务，已完成 45 分钟投入。需要我帮你顺延排期或启动 5 分钟微步粉碎吗？`,
      intent: 'status_query',
      proposalId: null,
      actionCard: null,
      confirmed: false,
    };
  }

  store.wechatStatus.lastActiveAt = now;
  store.wechatStatus.recentMessages.push({
    id: nextId('wx-out'),
    direction: 'out',
    text: response.replyText,
    proposalId: response.proposalId,
    createdAt: now,
  });

  return response;
}

// ---------------------------------------------------------------------------
// 5.3 Wave 2 GRTP 遥测雷达 Mock
// ---------------------------------------------------------------------------

export function mockIngestTelemetry(payload: TelemetryIngestRequest): PendingTelemetryDto {
  const existing = store.telemetryRecords.find(
    (item) => item.source === payload.source && item.externalEventId === payload.externalEventId,
  );
  if (existing) {
    return { ...existing };
  }
  const record: PendingTelemetryDto = {
    recordId: nextId('tel'),
    source: payload.source,
    externalEventId: payload.externalEventId,
    goalId: payload.goalId ?? 'goal-python-fastapi',
    taskId: payload.taskId ?? null,
    title: payload.title,
    summary: payload.summary,
    observedMinutes: payload.observedMinutes,
    status: 'PENDING',
    payload: payload.payload ?? {},
    createdAt: new Date().toISOString(),
    resolvedAt: null,
  };
  store.telemetryRecords = [record, ...store.telemetryRecords];
  return { ...record };
}

export function mockSimulateTelemetrySample(
  source: TelemetrySource,
  goalId?: string,
): PendingTelemetryDto {
  const templates: Record<
    TelemetrySource,
    { title: string; summary: string; observedMinutes: number; taskId: string | null }
  > = {
    github: {
      title: 'GitHub Commit：test(confirm): 新增幂等键并发重放验证',
      summary: '3 files changed, +142 / -18 lines · CI 绿色通过',
      observedMinutes: 45,
      taskId: 'task-3',
    },
    leetcode: {
      title: 'LeetCode AC：146. LRU 缓存机制（双向链表 + 哈希）',
      summary: 'Python 3 · 一次通过，巩固有序字典与复杂度分析',
      observedMinutes: 35,
      taskId: 'task-1',
    },
    anki: {
      title: 'Anki 复习完成：Python 异步与事务隔离牌组（18 张）',
      summary: '回忆正确率 89%，平均响应 4.2 秒',
      observedMinutes: 20,
      taskId: null,
    },
    wakatime: {
      title: 'WakaTime 编码时段：backend/app/services/scheduling/',
      summary: '连续专注 50 分钟，切换干扰率 < 5%',
      observedMinutes: 50,
      taskId: 'task-1',
    },
    mcp: {
      title: 'MCP 工具遥测：完成 Alembic 降级路径自动巡检',
      summary: '检测到临时库升级/降级全通过',
      observedMinutes: 25,
      taskId: 'task-2',
    },
    webhook: {
      title: 'Webhook 事件：完成毕业论文第 6 章指标核对脚本',
      summary: '脚本校验 12 项核心指标零偏差',
      observedMinutes: 40,
      taskId: 'task-5',
    },
  };

  const tpl = templates[source] ?? templates.github;
  return mockIngestTelemetry({
    source,
    externalEventId: `${source}_sample_${Date.now()}_${store.seq + 1}`,
    goalId: goalId ?? 'goal-python-fastapi',
    taskId: tpl.taskId,
    title: tpl.title,
    summary: tpl.summary,
    observedMinutes: tpl.observedMinutes,
    payload: { simulated: true, capturedDate: isoOffsetDays(0) },
  });
}

export function mockListPendingTelemetry(status = 'PENDING'): PendingTelemetryListDto {
  const normalized = status.toUpperCase();
  const items =
    normalized === 'ALL'
      ? store.telemetryRecords
      : store.telemetryRecords.filter((item) => item.status === normalized);
  return {
    items: items.map((item) => ({ ...item })),
  };
}

export function mockConfirmTelemetryRecord(
  recordId: string,
  payload: ConfirmTelemetryRecordRequest,
): PendingTelemetryDto {
  const target = store.telemetryRecords.find((item) => item.recordId === recordId);
  const now = new Date().toISOString();
  const nextStatus = payload.action === 'confirm_log' ? 'CONFIRMED' : 'DISMISSED';

  if (target) {
    target.status = nextStatus;
    target.resolvedAt = now;
    if (payload.taskId !== undefined) target.taskId = payload.taskId;
    if (payload.minutes !== undefined) target.observedMinutes = payload.minutes;
    if (nextStatus === 'CONFIRMED') target.logId = nextId('log-tel');
    return { ...target };
  }

  return {
    recordId,
    source: 'github',
    goalId: 'goal-python-fastapi',
    taskId: payload.taskId ?? null,
    title: '遥测记录已处理',
    summary: nextStatus === 'CONFIRMED' ? '已转为正式执行日志' : '已忽略暂存线索',
    observedMinutes: payload.minutes ?? 30,
    status: nextStatus,
    createdAt: now,
    resolvedAt: now,
    logId: nextStatus === 'CONFIRMED' ? nextId('log-tel') : null,
  };
}

// ---------------------------------------------------------------------------
// 5.4 Wave 2 SM-2 防遗忘每日复习 Mock
// ---------------------------------------------------------------------------

export function mockGetDueReviewCards(goalId?: string): DueReviewCardsResponseDto {
  const today = isoOffsetDays(0);
  const items = store.reviewCards
    .filter((card) => card.dueDate <= today && (!goalId || card.goalId === goalId))
    .map((card) => ({ ...card }));
  return {
    dueCount: items.length,
    items,
  };
}

export function mockCreateReviewCard(payload: CreateReviewCardRequest): ReviewCardDto {
  const card: ReviewCardDto = {
    cardId: nextId('card-sm2'),
    goalId: payload.goalId ?? null,
    taskId: payload.taskId ?? null,
    front: payload.front,
    back: payload.back,
    easinessFactor: 2.5,
    intervalDays: 1,
    repetitions: 0,
    dueDate: isoOffsetDays(0),
    lastReviewedAt: null,
  };
  store.reviewCards = [card, ...store.reviewCards];
  return { ...card };
}

export function mockGradeReviewCard(
  cardId: string,
  payload: GradeReviewCardRequest,
): GradeReviewCardResponseDto {
  const q = Math.max(0, Math.min(5, payload.quality));
  const card = store.reviewCards.find((item) => item.cardId === cardId);

  const prevEf = card?.easinessFactor ?? 2.5;
  const prevInterval = card?.intervalDays ?? 1;
  const prevReps = card?.repetitions ?? 0;

  const nextEf = round2(Math.max(1.3, prevEf + (0.1 - (5 - q) * (0.08 + (5 - q) * 0.02))));
  let nextReps: number;
  let nextInterval: number;

  if (q < 3) {
    nextReps = 0;
    nextInterval = 1;
  } else {
    nextReps = prevReps + 1;
    if (nextReps === 1) {
      nextInterval = 1;
    } else if (nextReps === 2) {
      nextInterval = 6;
    } else {
      nextInterval = Math.max(1, Math.round(prevInterval * nextEf));
    }
  }

  const nextDueDate = isoOffsetDays(nextInterval);
  if (card) {
    card.easinessFactor = nextEf;
    card.intervalDays = nextInterval;
    card.repetitions = nextReps;
    card.dueDate = nextDueDate;
    card.lastReviewedAt = new Date().toISOString();
  }

  return {
    cardId,
    easinessFactor: nextEf,
    intervalDays: nextInterval,
    repetitions: nextReps,
    nextDueDate,
  };
}

// ---------------------------------------------------------------------------
// 6.2 Round 3 夜间复盘整理（Sleep-Time Compute）与个人方法卡 Mock
// ---------------------------------------------------------------------------

export function mockListPersonalSkills(): PersonalSkillsListDto {
  return {
    items: store.personalSkills.map((skill) => ({ ...skill })),
  };
}

export function mockUpdatePersonalSkill(
  skillId: string,
  payload: UpdatePersonalSkillRequest,
): PersonalSkillDto {
  const now = new Date().toISOString();
  const target = store.personalSkills.find((item) => item.skillId === skillId);
  if (target) {
    if (payload.enabled !== undefined) target.enabled = payload.enabled;
    if (payload.title !== undefined) target.title = payload.title;
    if (payload.triggerCondition !== undefined) target.triggerCondition = payload.triggerCondition;
    if (payload.strategy !== undefined) target.strategy = payload.strategy;
    if (payload.markdownBody !== undefined) target.markdownBody = payload.markdownBody;
    target.updatedAt = now;
    return { ...target };
  }

  return {
    skillId,
    slug: skillId,
    title: payload.title ?? '个人方法卡',
    triggerCondition: payload.triggerCondition ?? '按个人执行习惯触发',
    strategy: payload.strategy ?? '保持小步快跑并记录真实耗时',
    markdownBody: payload.markdownBody ?? '',
    enabled: payload.enabled ?? true,
    confidence: 0.85,
    sourceLogCount: 1,
    updatedAt: now,
  };
}

export function mockDeletePersonalSkill(skillId: string): void {
  store.personalSkills = store.personalSkills.filter((item) => item.skillId !== skillId);
}

export function mockTriggerDreamConsolidate(): DreamConsolidateResponseDto {
  const now = new Date().toISOString();
  const today = isoOffsetDays(0);
  const existingEvening = store.personalSkills.find(
    (skill) => skill.slug === 'evening-spaced-review',
  );

  let distilledSkills: PersonalSkillDto[];
  if (!existingEvening) {
    const eveningSkill: PersonalSkillDto = {
      skillId: nextId('skill'),
      slug: 'evening-spaced-review',
      title: '晚间精读与防遗忘巩固节律',
      triggerCondition: '当晚间 19:30–21:30 安排文档精读或知识点复习任务时',
      strategy: '控制在 35 分钟内完成精读并顺手录入 3 张间隔复习卡，不开启高风险重构',
      markdownBody: `## 复盘提炼（${today}）\n扫描近期执行日志发现，晚间专注文档精读与闪卡复习的完成率高于临时编码任务。\n\n## 行动建议\n1. 先清零当日到期复习卡；\n2. 精读 1 个核心章节并提炼 3 个问答要点。`,
      enabled: true,
      confidence: 0.91,
      sourceLogCount: 5,
      updatedAt: now,
    };
    store.personalSkills = [eveningSkill, ...store.personalSkills];
    distilledSkills = [{ ...eveningSkill }];
  } else {
    existingEvening.sourceLogCount += 1;
    existingEvening.confidence = Math.min(0.98, round2(existingEvening.confidence + 0.01));
    existingEvening.updatedAt = now;
    distilledSkills = [{ ...existingEvening }];
  }

  return {
    durationMs: 42,
    optimismRatio: 1.36,
    consolidatedMemories: 3,
    supersededMemories: 1,
    morningBrief: `夜间复盘整理已完成（${today}）：综合近期 18 条执行日志与审计轨迹，工时校准系数更新为 ×1.36；合并 3 条高频习惯记忆、替换 1 条过时偏好，并提炼更新 ${distilledSkills.length} 张个人方法卡。今日建议在 09:00–11:30 优先完成异步会话乐观锁单测。`,
    distilledSkills,
  };
}

// ---------------------------------------------------------------------------
// 6.3 Round 3 原生对外双协议（A2A Agent Card / MCP Server / 主动心跳推微信）Mock
// ---------------------------------------------------------------------------

const MOCK_MCP_TOOLS: McpToolSummaryDto[] = [
  {
    name: 'get_today_focus',
    description: '只读获取今日核心聚焦任务、到期提醒与本周容量概况',
    access: 'read',
    requiresConfirmApply: false,
    inputSchema: {
      type: 'object',
      properties: {
        goalId: { type: 'string', description: '可选，按指定目标过滤' },
      },
    },
  },
  {
    name: 'get_cognitive_profile',
    description: '只读获取个人工时校准系数、24 小时精力曲线与高阻力任务清单',
    access: 'read',
    requiresConfirmApply: false,
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'list_patrol_alerts',
    description: '只读查询当前活跃的主动巡检风险与逾期预警列表',
    access: 'read',
    requiresConfirmApply: false,
    inputSchema: {
      type: 'object',
      properties: {
        tick: { type: 'boolean', description: '是否顺带执行一次惰性巡检' },
      },
    },
  },
  {
    name: 'simulate_replan',
    description: '运行只读排期沙盘推演，输出候选排期与验证轨迹，绝不直接改动正式计划',
    access: 'proposal_only',
    requiresConfirmApply: true,
    inputSchema: {
      type: 'object',
      required: ['goalId'],
      properties: {
        goalId: { type: 'string' },
        weeklyAvailableMinutes: { type: 'number' },
        reasoningDepth: { type: 'string', enum: ['fast', 'balanced', 'deep'] },
      },
    },
  },
  {
    name: 'create_friction_break_proposal',
    description: '将受阻或超长任务拆解为 5 分钟起步微步并生成待审提案（需用户显式确认后落库）',
    access: 'proposal_only',
    requiresConfirmApply: true,
    inputSchema: {
      type: 'object',
      required: ['taskId'],
      properties: {
        taskId: { type: 'string' },
        reason: { type: 'string' },
      },
    },
  },
];

export function mockGetAgentDiscoveryCard(): A2AAgentCardDto {
  return {
    name: 'GoalRoute Personal Execution OS',
    description: '面向个人长期目标的可验证排期、记忆复盘与受控提案执行系统',
    version: '3.0.0',
    protocol: 'a2a/1.0',
    mcpEndpoint: '/mcp',
    capabilities: [
      'mcp-jsonrpc-2.0',
      'verifiable-pareto-replan',
      'sleep-time-consolidation',
      'confirm-apply-guardrail',
    ],
    skills: [
      {
        id: 'today-focus-brief',
        name: '今日聚焦与容量态势查询',
        description: '读取当日重点任务、临期风险与跨目标周工时负载',
        tags: ['read', 'focus', 'calendar'],
        readOnly: true,
      },
      {
        id: 'cognitive-twin-profile',
        name: '个人执行习惯与精力画像',
        description: '提供真实工时偏差系数、黄金时段与高拖延候选任务',
        tags: ['read', 'memory', 'calibration'],
        readOnly: true,
      },
      {
        id: 'controlled-replan-proposal',
        name: '受控排期推演与 5 分钟微步提案',
        description: '生成带冲突核诊断的待审排期或拆解提案，所有写入均需用户显式确认',
        tags: ['proposal', 'replan', 'friction-break'],
        readOnly: false,
      },
    ],
    authentication: {
      schemes: ['cookie-session', 'x-mcp-token'],
    },
  };
}

export function mockGetMcpManifest(): McpManifestDto {
  const origin =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'http://localhost:8080';
  const mcpUrl = `${origin}/mcp`;

  return {
    serverName: 'GoalRoute Personal Execution OS',
    version: '3.0.0',
    protocolVersion: '2025-03-26',
    mcpEndpoint: '/mcp',
    agentCardEndpoint: '/.well-known/agent.json',
    authModes: ['cookie', 'X-MCP-Token'],
    status: 'ready',
    tools: MOCK_MCP_TOOLS.map((tool) => ({ ...tool })),
    clientSnippets: [
      {
        client: 'cursor',
        label: 'Cursor (.cursor/mcp.json)',
        format: 'json',
        snippet: JSON.stringify(
          {
            mcpServers: {
              goalroute: {
                url: mcpUrl,
                headers: {
                  'X-MCP-Token': '<YOUR_GOALROUTE_MCP_TOKEN>',
                },
              },
            },
          },
          null,
          2,
        ),
        note: '写入项目根目录 .cursor/mcp.json 后即可在 Cursor 中查询今日聚焦并起草受控排期提案',
      },
      {
        client: 'claude_desktop',
        label: 'Claude Desktop (claude_desktop_config.json)',
        format: 'json',
        snippet: JSON.stringify(
          {
            mcpServers: {
              goalroute: {
                command: 'npx',
                args: [
                  '-y',
                  'mcp-remote',
                  mcpUrl,
                  '--header',
                  'X-MCP-Token:<YOUR_GOALROUTE_MCP_TOKEN>',
                ],
              },
            },
          },
          null,
          2,
        ),
        note: '重启 Claude Desktop 后在工具列表中勾选 goalroute 即可连接',
      },
      {
        client: 'openclaw',
        label: 'OpenClaw / 通用 A2A 客户端',
        format: 'json',
        snippet: JSON.stringify(
          {
            agentCardUrl: `${origin}/.well-known/agent.json`,
            mcpEndpoint: mcpUrl,
            authHeader: 'X-MCP-Token',
          },
          null,
          2,
        ),
        note: '支持通过标准发现卡自动发现能力，所有写操作均只建待审提案不直接改库',
      },
    ],
  };
}

export function mockCallMcpRpc(payload: McpJsonRpcRequest): McpJsonRpcResponse {
  const id = payload.id ?? 1;

  if (payload.method === 'initialize') {
    return {
      jsonrpc: '2.0',
      id,
      result: {
        protocolVersion: '2025-03-26',
        serverInfo: {
          name: 'GoalRoute Personal Execution OS',
          version: '3.0.0',
        },
        capabilities: {
          tools: { listChanged: false },
        },
      },
    };
  }

  if (payload.method === 'tools/list') {
    return {
      jsonrpc: '2.0',
      id,
      result: {
        tools: MOCK_MCP_TOOLS.map((tool) => ({
          name: tool.name,
          description: tool.description,
          inputSchema: tool.inputSchema ?? { type: 'object', properties: {} },
        })),
      },
    };
  }

  if (payload.method === 'tools/call') {
    const toolName = String(payload.params?.name ?? '');
    const args = (payload.params?.arguments ?? {}) as Record<string, unknown>;

    let structured: unknown;
    switch (toolName) {
      case 'get_today_focus': {
        const calendar = mockGetGlobalCalendar(isoOffsetDays(-2), isoOffsetDays(7));
        const today = isoOffsetDays(0);
        const focusItems = calendar.items.filter(
          (item) => item.dueDate <= today && item.status !== 'COMPLETED',
        );
        structured = {
          date: today,
          focusCount: focusItems.length,
          items: focusItems,
        };
        break;
      }
      case 'get_cognitive_profile':
        structured = mockGetCognitiveProfile();
        break;
      case 'list_patrol_alerts':
        structured = mockGetPatrolAlerts(Boolean(args.tick ?? false));
        break;
      case 'simulate_replan':
        structured = mockSimulatePareto(String(args.goalId ?? 'goal-python-fastapi'), {
          weeklyAvailableMinutes:
            typeof args.weeklyAvailableMinutes === 'number'
              ? args.weeklyAvailableMinutes
              : undefined,
          reasoningDepth:
            args.reasoningDepth === 'fast' ||
            args.reasoningDepth === 'balanced' ||
            args.reasoningDepth === 'deep'
              ? args.reasoningDepth
              : 'balanced',
        });
        break;
      case 'create_friction_break_proposal':
        structured = mockBreakTaskFriction(String(args.taskId ?? 'task-2'), {
          reason: typeof args.reason === 'string' ? args.reason : undefined,
          createProposal: true,
        });
        break;
      default:
        return {
          jsonrpc: '2.0',
          id,
          error: {
            code: -32602,
            message: `未注册的 MCP 工具：${toolName || '(空)'}`,
          },
        };
    }

    return {
      jsonrpc: '2.0',
      id,
      result: {
        content: [
          {
            type: 'text',
            text: JSON.stringify(structured, null, 2),
          },
        ],
        structuredContent: structured,
        isError: false,
      },
    };
  }

  return {
    jsonrpc: '2.0',
    id,
    error: {
      code: -32601,
      message: `不支持的 MCP JSON-RPC 方法：${payload.method}`,
    },
  };
}

export function mockDispatchWechatHeartbeat(): HeartbeatDispatchResponseDto {
  const alerts = mockRunPatrol();
  const alertCount = alerts.items.length;
  const now = new Date().toISOString();
  const topTitle = alerts.items[0]?.title ?? '本周排期整体健康';
  const brief = `主动巡检完成（${isoOffsetDays(0)}）：发现 ${alertCount} 条待关注提醒，首要关注「${topTitle}」，已推送至微信个人助手。`;

  const wechatMessage: WechatRecentMessageDto = {
    id: nextId('wx-hb'),
    direction: 'out',
    text: `【每日主动巡检】当前有 ${alertCount} 条执行提醒：首要事项为「${topTitle}」。回复「拆成5分钟起步」或「顺延重排」即可起草待审调整方案。`,
    proposalId: null,
    createdAt: now,
  };

  store.wechatStatus.lastActiveAt = now;
  store.wechatStatus.recentMessages.push(wechatMessage);

  return {
    dispatched: true,
    alertCount,
    wechatMessage: { ...wechatMessage },
    brief,
  };
}
