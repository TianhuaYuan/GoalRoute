import { useCallback, useEffect, useReducer, useRef } from 'react';
import type {
  ChallengerFinding,
  ConstraintProof,
  ControlStepKey,
  ControlStepStatus,
  CriticDimensions,
  CriticEvalEventPayload,
  GenUiCardEventPayload,
  GoalRouteCustomEvent,
  GuardrailEvalEventPayload,
  MemoryRecallEventPayload,
  ReasoningDepth,
  SolverTelemetryEventPayload,
  VerificationTrace,
} from './types';

export const COGNITIVE_STEP_ORDER: readonly ControlStepKey[] = [
  'snapshot_read',
  'memory_calibrate',
  'llm_draft',
  'cpsat_solve',
  'critic_arena',
  'proposal_stage',
] as const;

export interface GlassboxNodeState {
  stepKey: ControlStepKey;
  order: number;
  label: string;
  subtitle: string;
  status: ControlStepStatus;
  durationMs?: number;
  revisionCount: number;
  detail: Record<string, unknown>;
  inputPreview: Record<string, unknown>;
  outputPreview: Record<string, unknown>;
  updatedAt?: number;
}

export interface GlassboxEventState {
  nodes: Record<ControlStepKey, GlassboxNodeState>;
  activeStepKey: ControlStepKey | null;
  criticRounds: CriticEvalEventPayload[];
  latestCritic: CriticEvalEventPayload | null;
  solverTelemetry: SolverTelemetryEventPayload | null;
  guardrails: GuardrailEvalEventPayload | null;
  memoryRecall: MemoryRecallEventPayload | null;
  genUiCards: GenUiCardEventPayload[];
  revisionLoops: number;
  eventLog: GoalRouteCustomEvent[];
  totalDurationMs: number;
  isReplaying: boolean;
  replayStepIndex: number;
}

export type GlassboxReducerAction =
  | GoalRouteCustomEvent
  | { type: 'RESET' }
  | { type: 'LOAD_DEMO_COMPLETE' }
  | { type: 'SET_REPLAY_META'; isReplaying: boolean; replayStepIndex: number };

const STEP_META: Record<
  ControlStepKey,
  {
    order: number;
    label: string;
    subtitle: string;
    defaultInput: Record<string, unknown>;
  }
> = {
  snapshot_read: {
    order: 1,
    label: '读取当前计划',
    subtitle: '锁定当前已完成进度',
    defaultInput: {
      goalId: 'goal_python_8w',
      captureMode: 'consistent_read',
      includeCompletedLock: true,
    },
  },
  memory_calibrate: {
    order: 2,
    label: '校准历史节奏',
    subtitle: '结合近期执行偏差修正耗时',
    defaultInput: {
      topK: 3,
      channels: ['execution_habit', 'estimate_bias', 'calendar_friction'],
    },
  },
  llm_draft: {
    order: 3,
    label: '生成候选排程',
    subtitle: '按阶段与优先级拟定排程',
    defaultInput: {
      schema: 'GoalPlanDraftV3',
      respectLockedCompleted: true,
    },
  },
  cpsat_solve: {
    order: 4,
    label: '校验时间与依赖',
    subtitle: '核验容量红线与前后依赖',
    defaultInput: {
      weeklyBudgetMinutes: 300,
      dailyCapMinutes: 120,
      paretoFrontierSize: 3,
    },
  },
  critic_arena: {
    order: 5,
    label: '多轮自检与修订',
    subtitle: '多轮挑刺与定向自检修补',
    defaultInput: {
      passScore: 78,
      maxRounds: 3,
      dimensions: ['feasibility', 'capacity', 'clarity', 'dependency', 'realism'],
    },
  },
  proposal_stage: {
    order: 6,
    label: '生成安全确认单',
    subtitle: '通过安全规则并暂存变更',
    defaultInput: {
      guardrailTiers: ['L0', 'L1', 'L2', 'L3'],
      requireZeroL3Block: true,
    },
  },
};

export interface ReasoningDepthDescriptor {
  depth: ReasoningDepth;
  label: string;
  rounds: number;
  summary: string;
  scoreProgression: readonly number[];
}

export const REASONING_DEPTH_PROFILES: Record<ReasoningDepth, ReasoningDepthDescriptor> = {
  fast: {
    depth: 'fast',
    label: '极速',
    rounds: 1,
    summary: '1 轮快检 · 核验关键冲突，快速生成可用排程',
    scoreProgression: [81],
  },
  balanced: {
    depth: 'balanced',
    label: '均衡',
    rounds: 3,
    summary: '3 轮均衡校验 · 兼顾响应速度与排程稳健度',
    scoreProgression: [68, 84, 89],
  },
  deep: {
    depth: 'deep',
    label: '深度推演',
    rounds: 5,
    summary: '5 轮深度对抗推演 · 多场景压力测试，追求最高可行性',
    scoreProgression: [64, 76, 85, 91, 94],
  },
};

const DEMO_CONSTRAINT_PROOFS: readonly ConstraintProof[] = [
  { rule: 'COMPLETED_IMMUTABLE', status: 'verified', checkedCount: 2 },
  { rule: 'WEEKLY_CAPACITY_CAP', status: 'verified', checkedCount: 4 },
  { rule: 'DAILY_FOCUS_LIMIT', status: 'verified', checkedCount: 14 },
  { rule: 'DAG_ACYCLIC_DEPENDENCY', status: 'verified', checkedCount: 6 },
];

export function buildDemoVerificationTrace(
  depth: ReasoningDepth,
  state?: GlassboxEventState,
  completedLockedCount?: number,
): VerificationTrace {
  const lockedCount =
    typeof completedLockedCount === 'number'
      ? completedLockedCount
      : typeof state?.nodes.snapshot_read.detail.completedLockedTasks === 'number'
        ? state.nodes.snapshot_read.detail.completedLockedTasks
        : 2;

  const proofs: ConstraintProof[] = DEMO_CONSTRAINT_PROOFS.map((item) =>
    item.rule === 'COMPLETED_IMMUTABLE' ? { ...item, checkedCount: lockedCount } : { ...item },
  );

  switch (depth) {
    case 'fast': {
      const findings: ChallengerFinding[] = [
        {
          round: 1,
          scenario: '基础容量与单日上限快检',
          issue: '周四晚间排程接近 120 分钟上限，缺少小幅缓冲。',
          fix: '将非核心复习微调至周六上午，四周排程均落在安全范围内。',
        },
      ];
      return {
        depth: 'fast',
        roundsRun: 1,
        scoreProgression: [81],
        challengerFindings: findings,
        constraintProofs: proofs,
        musSteps: ['初始硬约束 10 条', '快速可行性检验通过', '零不可满足冲突核'],
      };
    }
    case 'deep': {
      const findings: ChallengerFinding[] = [
        {
          round: 1,
          scenario: '第 2 周容量过载压力测试',
          issue: '按历史节奏校准后，第 2 周预计耗时达 378 分钟，超出 300 分钟上限 26%。',
          fix: '将 180 分钟的系统设计演练拆为两段 90 分钟，第二段平滑迁至第 3 周。',
        },
        {
          round: 2,
          scenario: '前置依赖缓冲检查',
          issue: '并发模型精讲与系统设计演练紧贴同一天，一旦延期容易产生连锁挤压。',
          fix: '在两项任务间插入 2 天缓冲窗口，同时锁定已完成记录不做改动。',
        },
        {
          round: 3,
          scenario: '周四晚间会议冲突校验',
          issue: '周四单日投入达 155 分钟，与例会时段重叠且突破单日上限。',
          fix: '将周四负载收紧至 105 分钟，溢出部分迁移到周六上午高专注时段。',
        },
        {
          round: 4,
          scenario: '突发加班韧性演练',
          issue: '若某工作日临时减少 45 分钟可用时间，第 3 周末尾仍有轻微赶工风险。',
          fix: '预留第 3 周周日为弹性兜底日，保持整体完工日期不变。',
        },
        {
          round: 5,
          scenario: '全链路稳健度终审',
          issue: '复验全部容量上限、依赖顺序与已完成锁定条件，确认无残留瓶颈。',
          fix: '各项指标达到 94 分，方案可直接锁定进入变更确认。',
        },
      ];
      return {
        depth: 'deep',
        roundsRun: 5,
        scoreProgression: [64, 76, 85, 91, 94],
        challengerFindings: findings,
        constraintProofs: [
          ...proofs,
          { rule: 'RESILIENCE_BUFFER_2D', status: 'verified', checkedCount: 3 },
        ],
        musSteps: [
          '初始硬约束 14 条',
          '第 1 轮检出周负载与单日上限重叠',
          '任务拆分 + 2 天依赖缓冲后全约束可满足',
          '5 轮深度压力复验收敛至全局最优解',
        ],
      };
    }
    case 'balanced':
    default: {
      const findings: ChallengerFinding[] = [
        {
          round: 1,
          scenario: '第 2 周容量过载检查',
          issue: '结合历史耗时偏差后，第 2 周排入 378 分钟，超过每周 300 分钟预算。',
          fix: '将系统设计演练拆分为两段 90 分钟，后半段顺延至第 3 周低负载时段。',
        },
        {
          round: 2,
          scenario: '依赖缓冲与周四上限校验',
          issue: '前后关联任务缺少缓冲间隔，且周四晚间单日排程达到 155 分钟。',
          fix: '注入 2 天依赖缓冲，并将周四压降至 105 分钟，溢出迁至周六上午。',
        },
        {
          round: 3,
          scenario: '整体排程稳健度复验',
          issue: '复核四周负载峰值与已完成项保护，峰值已回落至 78% 安全区间。',
          fix: '综合评分提升至 89 分，通过全部校验并整理待确认变更。',
        },
      ];
      return {
        depth: 'balanced',
        roundsRun: 3,
        scoreProgression: [68, 84, 89],
        challengerFindings: findings,
        constraintProofs: proofs,
        musSteps: [
          '初始硬约束 12 条',
          '第 1 轮定位周容量与周四单日瓶颈',
          '重排修订后全部 12 条硬约束满足，零冲突核',
        ],
      };
    }
  }
}

export function deriveRadarDimensionsForScore(
  targetScore: number,
  reference?: CriticDimensions,
): CriticDimensions {
  const clamp = (n: number) => Math.max(35, Math.min(99, Math.round(n)));
  if (reference) {
    const refAvg =
      (reference.feasibility +
        reference.capacity +
        reference.clarity +
        reference.dependency +
        reference.realism) /
      5;
    if (Math.abs(refAvg - targetScore) <= 2) {
      return { ...reference };
    }
    const offset = targetScore - refAvg;
    return {
      feasibility: clamp(reference.feasibility + offset),
      capacity: clamp(reference.capacity + offset),
      clarity: clamp(reference.clarity + offset * 0.85),
      dependency: clamp(reference.dependency + offset),
      realism: clamp(reference.realism + offset * 0.95),
    };
  }
  const spread = targetScore < 75 ? 1 : 0.45;
  return {
    feasibility: clamp(targetScore - 2 * spread),
    capacity: clamp(targetScore - 8 * spread),
    clarity: clamp(targetScore + 6 * spread),
    dependency: clamp(targetScore + 1 * spread),
    realism: clamp(targetScore + 3 * spread),
  };
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function createInitialGlassboxState(): GlassboxEventState {
  const nodes = {} as Record<ControlStepKey, GlassboxNodeState>;

  for (const stepKey of COGNITIVE_STEP_ORDER) {
    const meta = STEP_META[stepKey];
    nodes[stepKey] = {
      stepKey,
      order: meta.order,
      label: meta.label,
      subtitle: meta.subtitle,
      status: 'idle',
      durationMs: undefined,
      revisionCount: 0,
      detail: {},
      inputPreview: { ...meta.defaultInput },
      outputPreview: {},
      updatedAt: undefined,
    };
  }

  return {
    nodes,
    activeStepKey: null,
    criticRounds: [],
    latestCritic: null,
    solverTelemetry: null,
    guardrails: null,
    memoryRecall: null,
    genUiCards: [],
    revisionLoops: 0,
    eventLog: [],
    totalDurationMs: 0,
    isReplaying: false,
    replayStepIndex: 0,
  };
}

export const DEMO_REPLAY_SEQUENCE: ReadonlyArray<{
  delayMs: number;
  event: GoalRouteCustomEvent;
}> = [
  {
    delayMs: 120,
    event: {
      name: 'goalroute.control_step',
      timestamp: 1798873600120,
      value: {
        stepKey: 'snapshot_read',
        label: '读取当前计划',
        status: 'running',
        detail: {
          goalId: 'goal_python_8w',
          requestedVersion: 'sv-5',
          lockMode: 'READ_COMMITTED',
        },
      },
    },
  },
  {
    delayMs: 260,
    event: {
      name: 'goalroute.control_step',
      timestamp: 1798873600380,
      value: {
        stepKey: 'snapshot_read',
        label: '读取当前计划',
        status: 'passed',
        durationMs: 18,
        detail: {
          sourceVersion: 'sv-5',
          stages: 3,
          activeTasks: 6,
          completedLockedTasks: 2,
          checksum: 'sha256:8f2a9c41',
        },
      },
    },
  },
  {
    delayMs: 220,
    event: {
      name: 'goalroute.control_step',
      timestamp: 1798873600600,
      value: {
        stepKey: 'memory_calibrate',
        label: '校准历史节奏',
        status: 'running',
        detail: {
          query: '系统设计演练 晚间专注 估算偏差',
          topK: 3,
        },
      },
    },
  },
  {
    delayMs: 280,
    event: {
      name: 'goalroute.memory_recall',
      timestamp: 1798873600880,
      value: {
        memoryIds: ['mem_est_bias_01', 'mem_thu_meeting_02', 'mem_sat_deepwork_03'],
        optimismRatio: 1.38,
        items: [
          {
            memoryId: 'mem_est_bias_01',
            kind: 'estimate_bias',
            content: '过去 14 次深度实践任务实际耗时约为预估的 1.38 倍，已自动加权校准。',
          },
          {
            memoryId: 'mem_thu_meeting_02',
            kind: 'calendar_friction',
            content: '周四晚间常有例会，单日专注安排建议控制在 120 分钟以内。',
          },
          {
            memoryId: 'mem_sat_deepwork_03',
            kind: 'execution_habit',
            content: '周六上午 09:30–11:30 完成率达 92%，适合承接拆分后的深度演练。',
          },
        ],
      },
    },
  },
  {
    delayMs: 240,
    event: {
      name: 'goalroute.control_step',
      timestamp: 1798873601120,
      value: {
        stepKey: 'memory_calibrate',
        label: '校准历史节奏',
        status: 'passed',
        durationMs: 42,
        detail: {
          recalledCount: 3,
          optimismRatio: 1.38,
          calibratedBaseMinutes: 952,
        },
      },
    },
  },
  {
    delayMs: 260,
    event: {
      name: 'goalroute.control_step',
      timestamp: 1798873601380,
      value: {
        stepKey: 'llm_draft',
        label: '生成候选排程',
        status: 'running',
        detail: {
          revision: 0,
          mode: 'initial_draft',
          promptTokens: 1480,
        },
      },
    },
  },
  {
    delayMs: 440,
    event: {
      name: 'goalroute.control_step',
      timestamp: 1798873601840,
      value: {
        stepKey: 'llm_draft',
        label: '生成候选排程',
        status: 'passed',
        durationMs: 680,
        detail: {
          revision: 0,
          draftTasks: 8,
          keptCompleted: 2,
          flaggedHeavyTask: '系统设计演练 (180m)',
          completionTokens: 920,
        },
      },
    },
  },
  {
    delayMs: 240,
    event: {
      name: 'goalroute.control_step',
      timestamp: 1798873602080,
      value: {
        stepKey: 'cpsat_solve',
        label: '校验时间与依赖',
        status: 'running',
        detail: {
          revision: 0,
          weeklyCapMinutes: 300,
          dailyCapMinutes: 120,
          optimismRatio: 1.38,
        },
      },
    },
  },
  {
    delayMs: 260,
    event: {
      name: 'goalroute.solver_telemetry',
      timestamp: 1798873602360,
      value: {
        solverStatus: 'FEASIBLE',
        solveTimeMs: 46,
        optimalityGap: 0.042,
        conflict: null,
        variantsCount: 2,
      },
    },
  },
  {
    delayMs: 220,
    event: {
      name: 'goalroute.control_step',
      timestamp: 1798873602580,
      value: {
        stepKey: 'cpsat_solve',
        label: '校验时间与依赖',
        status: 'passed',
        durationMs: 46,
        detail: {
          solverStatus: 'FEASIBLE',
          tightnessWarning: '第 2 周校准负载 378 分钟 / 300 分钟上限，周四单日达 155 分钟',
          optimalityGapPct: '4.2%',
        },
      },
    },
  },
  {
    delayMs: 260,
    event: {
      name: 'goalroute.control_step',
      timestamp: 1798873602840,
      value: {
        stepKey: 'critic_arena',
        label: '多轮自检与修订',
        status: 'running',
        detail: {
          round: 1,
          maxRounds: 2,
          attackScenarios: 3,
        },
      },
    },
  },
  {
    delayMs: 400,
    event: {
      name: 'goalroute.critic_eval',
      timestamp: 1798873603260,
      value: {
        round: 1,
        maxRounds: 2,
        overallScore: 68,
        passScore: 78,
        status: 'revise',
        scores: {
          feasibility: 64,
          capacity: 56,
          clarity: 79,
          dependency: 68,
          realism: 73,
        },
        findings: [
          {
            scenario: '第 2 周容量过载检查',
            score: 56,
            vulnerability:
              '按个人历史节奏校准后，第 2 周排入 378 分钟，超出每周 300 分钟上限 26%。',
            minimumChange:
              '将「系统设计演练 180 分钟」拆分为两段 90 分钟，并将第二段顺延至第 3 周。',
          },
          {
            scenario: '前后依赖缓冲检查',
            score: 68,
            vulnerability:
              '前置任务「并发模型精讲」与后置任务「系统设计演练」紧贴排期，缺少容错缓冲。',
            minimumChange:
              '在两项任务之间插入 2 天安全缓冲窗，同时锁定已完成记录不动。',
          },
          {
            scenario: '周四单日时长上限检查',
            score: 64,
            vulnerability:
              '周四单日排程达到 155 分钟，超出 120 分钟上限且与周四晚间例会冲突。',
            minimumChange:
              '将周四压缩至 105 分钟以内，溢出的 50 分钟迁移至周六上午高专注时段。',
          },
        ],
      },
    },
  },
  {
    delayMs: 140,
    event: {
      name: 'goalroute.control_step',
      timestamp: 1798873603400,
      value: {
        stepKey: 'critic_arena',
        label: '多轮自检与修订',
        status: 'revised',
        durationMs: 164,
        detail: {
          revision: 1,
          round: 1,
          overallScore: 68,
          passScore: 78,
          verdict: 'revise',
        },
      },
    },
  },
  {
    delayMs: 620,
    event: {
      name: 'goalroute.control_step',
      timestamp: 1798873604060,
      value: {
        stepKey: 'llm_draft',
        label: '生成候选排程',
        status: 'running',
        detail: {
          revision: 1,
          mode: 'critic_guided_revision',
          appliedFixes: [
            '拆分系统设计演练 180m -> 90m + 90m',
            '注入 2 天依赖缓冲',
            '周四压降至 105m 并迁至周六上午',
          ],
        },
      },
    },
  },
  {
    delayMs: 400,
    event: {
      name: 'goalroute.control_step',
      timestamp: 1798873604440,
      value: {
        stepKey: 'llm_draft',
        label: '生成候选排程',
        status: 'revised',
        durationMs: 410,
        detail: {
          revision: 1,
          draftTasks: 9,
          splitOperations: 1,
          addedBufferDays: 2,
          keptCompleted: 2,
        },
      },
    },
  },
  {
    delayMs: 240,
    event: {
      name: 'goalroute.control_step',
      timestamp: 1798873604680,
      value: {
        stepKey: 'cpsat_solve',
        label: '校验时间与依赖',
        status: 'running',
        detail: {
          revision: 1,
          enforcedDailyCap: 120,
          enforcedDependencyBufferDays: 2,
        },
      },
    },
  },
  {
    delayMs: 280,
    event: {
      name: 'goalroute.solver_telemetry',
      timestamp: 1798873604980,
      value: {
        solverStatus: 'OPTIMAL',
        solveTimeMs: 34,
        optimalityGap: 0,
        conflict: null,
        variantsCount: 3,
      },
    },
  },
  {
    delayMs: 220,
    event: {
      name: 'goalroute.control_step',
      timestamp: 1798873605200,
      value: {
        stepKey: 'cpsat_solve',
        label: '校验时间与依赖',
        status: 'passed',
        durationMs: 34,
        detail: {
          solverStatus: 'OPTIMAL',
          optimalityGapPct: '0.0%',
          variantsCount: 3,
          w2PeakLoadPct: '78%',
          thursdayMinutes: 105,
        },
      },
    },
  },
  {
    delayMs: 240,
    event: {
      name: 'goalroute.control_step',
      timestamp: 1798873605440,
      value: {
        stepKey: 'critic_arena',
        label: '多轮自检与修订',
        status: 'running',
        detail: {
          round: 2,
          maxRounds: 2,
          recheckingFindings: 3,
        },
      },
    },
  },
  {
    delayMs: 360,
    event: {
      name: 'goalroute.critic_eval',
      timestamp: 1798873605820,
      value: {
        round: 2,
        maxRounds: 2,
        overallScore: 89,
        passScore: 78,
        status: 'approve',
        scores: {
          feasibility: 90,
          capacity: 88,
          clarity: 91,
          dependency: 89,
          realism: 87,
        },
        findings: [
          {
            scenario: '第 2 周容量过载复验',
            score: 88,
            vulnerability:
              '第 2 周校准峰值已从 126%（378 分钟）回落至 78%（234 分钟），四周负载均衡。',
            minimumChange: '维持两段 90 分钟拆分结构，无需进一步削减计划范围。',
          },
          {
            scenario: '依赖缓冲与单日上限复验',
            score: 90,
            vulnerability:
              '前后依赖已保留 2 天安全缓冲，周四单日压降至 105 分钟，全部约束均已满足。',
            minimumChange: '综合质量达 89 分，高于 78 分门槛，放行进入变更确认。',
          },
        ],
      },
    },
  },
  {
    delayMs: 140,
    event: {
      name: 'goalroute.control_step',
      timestamp: 1798873605960,
      value: {
        stepKey: 'critic_arena',
        label: '多轮自检与修订',
        status: 'passed',
        durationMs: 148,
        detail: {
          revision: 2,
          round: 2,
          overallScore: 89,
          passScore: 78,
          verdict: 'approve',
        },
      },
    },
  },
  {
    delayMs: 180,
    event: {
      name: 'goalroute.guardrail_eval',
      timestamp: 1798873606140,
      value: {
        overall: 'pass',
        checks: [
          {
            id: 'gr_schema',
            label: '字段结构完整性',
            tier: 'L0',
            status: 'pass',
            message: '全部 6 项变更字段与日期格式通过校验。',
          },
          {
            id: 'gr_no_delete',
            label: '禁止误删保护',
            tier: 'L3',
            status: 'pass',
            message: '未包含破坏性删除操作，所有历史任务保持可追溯。',
          },
          {
            id: 'gr_completed_lock',
            label: '已完成进度已锁定',
            tier: 'L3',
            status: 'pass',
            message: '全部已完成进度均已锁定保持原状，不会被改写。',
          },
          {
            id: 'gr_dag_depth',
            label: '依赖无环与层级校验',
            tier: 'L1',
            status: 'pass',
            message: '依赖顺序无环，层级清晰，关键节点保留缓冲。',
          },
          {
            id: 'gr_weekly_cap',
            label: '周容量与单日上限',
            tier: 'L2',
            status: 'pass',
            message: '峰值周负载 78% 未超载，单日峰值 105 分钟在上限内。',
          },
          {
            id: 'gr_injection',
            label: '异常指令安全防护',
            tier: 'L2',
            status: 'pass',
            message: '未检出异常越权覆盖指令。',
          },
        ],
      },
    },
  },
  {
    delayMs: 160,
    event: {
      name: 'goalroute.gen_ui_card',
      timestamp: 1798873606240,
      value: {
        cardType: 'approval_diff',
        title: '安全确认单已就绪（6 项调整 · 6/6 规则通过）',
        data: {
          proposalId: 'prop_demo_rev1',
          sourceVersion: 'sv-5',
          diffsCount: 6,
          criticScore: 89,
          solverStatus: 'OPTIMAL',
        },
      },
    },
  },
  {
    delayMs: 160,
    event: {
      name: 'goalroute.control_step',
      timestamp: 1798873606400,
      value: {
        stepKey: 'proposal_stage',
        label: '生成安全确认单',
        status: 'running',
        detail: {
          sourceVersion: 'sv-5',
          stagedDiffs: 6,
          guardrailStatus: '6/6 PASS',
        },
      },
    },
  },
  {
    delayMs: 220,
    event: {
      name: 'goalroute.control_step',
      timestamp: 1798873606620,
      value: {
        stepKey: 'proposal_stage',
        label: '生成安全确认单',
        status: 'passed',
        durationMs: 22,
        detail: {
          proposalId: 'prop_demo_rev1',
          sourceVersion: 'sv-5',
          diffsStaged: 6,
          lockedCompletedPreserved: 2,
          readyForAtomicConfirm: true,
        },
      },
    },
  },
] as const;

export function glassboxEventReducer(
  state: GlassboxEventState,
  action: GlassboxReducerAction,
): GlassboxEventState {
  if ('type' in action) {
    switch (action.type) {
      case 'RESET':
        return createInitialGlassboxState();
      case 'LOAD_DEMO_COMPLETE':
        return createCompletedDemoState();
      case 'SET_REPLAY_META':
        return {
          ...state,
          isReplaying: action.isReplaying,
          replayStepIndex: action.replayStepIndex,
        };
      default:
        return state;
    }
  }

  const timestamp = action.timestamp ?? Date.now();
  const nextEventLog = [...state.eventLog, action];

  switch (action.name) {
    case 'goalroute.control_step': {
      const payload = action.value;
      const prevNode = state.nodes[payload.stepKey];
      if (!prevNode) return state;

      const detail = payload.detail ? { ...prevNode.detail, ...payload.detail } : prevNode.detail;

      let nextRevisionCount = prevNode.revisionCount;
      if (payload.detail && typeof payload.detail.revision === 'number') {
        nextRevisionCount = Math.max(prevNode.revisionCount, payload.detail.revision);
      } else if (payload.status === 'revised') {
        nextRevisionCount = Math.max(prevNode.revisionCount + 1, state.revisionLoops);
      } else if (payload.stepKey === 'llm_draft' && state.revisionLoops > 0) {
        nextRevisionCount = Math.max(prevNode.revisionCount, state.revisionLoops);
      }

      const nextInputPreview = { ...prevNode.inputPreview };
      const nextOutputPreview = { ...prevNode.outputPreview };

      if (payload.detail) {
        if (isPlainRecord(payload.detail.input)) {
          Object.assign(nextInputPreview, payload.detail.input);
        }
        if (isPlainRecord(payload.detail.output)) {
          Object.assign(nextOutputPreview, payload.detail.output);
        }
        if (payload.status === 'running') {
          Object.assign(nextInputPreview, payload.detail);
        } else {
          Object.assign(nextOutputPreview, payload.detail);
        }
      }

      const durationDelta =
        typeof payload.durationMs === 'number' && Number.isFinite(payload.durationMs)
          ? payload.durationMs
          : 0;

      const updatedNode: GlassboxNodeState = {
        ...prevNode,
        label: payload.label || prevNode.label,
        status: payload.status,
        durationMs: payload.durationMs ?? prevNode.durationMs,
        revisionCount: nextRevisionCount,
        detail,
        inputPreview: nextInputPreview,
        outputPreview: nextOutputPreview,
        updatedAt: timestamp,
      };

      const nextActiveStepKey =
        payload.status === 'running'
          ? payload.stepKey
          : state.activeStepKey === payload.stepKey
            ? null
            : state.activeStepKey;

      return {
        ...state,
        nodes: {
          ...state.nodes,
          [payload.stepKey]: updatedNode,
        },
        activeStepKey: nextActiveStepKey,
        totalDurationMs: state.totalDurationMs + durationDelta,
        eventLog: nextEventLog,
      };
    }

    case 'goalroute.critic_eval': {
      const payload = action.value;
      const prevNode = state.nodes.critic_arena;
      const isRevise = payload.status === 'revise';
      const dedupedRounds = [
        ...state.criticRounds.filter((item) => item.round !== payload.round),
        payload,
      ].sort((a, b) => a.round - b.round);

      const nextRevisionLoops = isRevise ? state.revisionLoops + 1 : state.revisionLoops;

      const updatedNode: GlassboxNodeState = {
        ...prevNode,
        status: isRevise ? 'revised' : 'passed',
        revisionCount: payload.round,
        detail: {
          ...prevNode.detail,
          round: payload.round,
          maxRounds: payload.maxRounds,
          overallScore: payload.overallScore,
          passScore: payload.passScore,
          verdict: payload.status,
          findingsCount: payload.findings.length,
        },
        outputPreview: {
          ...prevNode.outputPreview,
          round: payload.round,
          maxRounds: payload.maxRounds,
          overallScore: payload.overallScore,
          passScore: payload.passScore,
          status: payload.status,
          scores: payload.scores,
          findings: payload.findings,
        },
        updatedAt: timestamp,
      };

      return {
        ...state,
        nodes: {
          ...state.nodes,
          critic_arena: updatedNode,
        },
        activeStepKey: state.activeStepKey === 'critic_arena' ? null : state.activeStepKey,
        criticRounds: dedupedRounds,
        latestCritic: payload,
        revisionLoops: nextRevisionLoops,
        eventLog: nextEventLog,
      };
    }

    case 'goalroute.memory_recall': {
      const payload = action.value;
      const prevNode = state.nodes.memory_calibrate;
      const updatedNode: GlassboxNodeState = {
        ...prevNode,
        detail: {
          ...prevNode.detail,
          recalledCount: payload.items.length,
          memoryIds: payload.memoryIds,
          optimismRatio: payload.optimismRatio,
        },
        outputPreview: {
          ...prevNode.outputPreview,
          memoryIds: payload.memoryIds,
          optimismRatio: payload.optimismRatio,
          items: payload.items,
        },
        updatedAt: timestamp,
      };

      return {
        ...state,
        nodes: {
          ...state.nodes,
          memory_calibrate: updatedNode,
        },
        memoryRecall: payload,
        eventLog: nextEventLog,
      };
    }

    case 'goalroute.solver_telemetry': {
      const payload = action.value;
      const prevNode = state.nodes.cpsat_solve;
      const updatedNode: GlassboxNodeState = {
        ...prevNode,
        durationMs: payload.solveTimeMs,
        status: payload.solverStatus === 'INFEASIBLE' ? 'blocked' : prevNode.status,
        detail: {
          ...prevNode.detail,
          solverStatus: payload.solverStatus,
          solveTimeMs: payload.solveTimeMs,
          optimalityGap: payload.optimalityGap,
          variantsCount: payload.variantsCount,
          hasConflict: Boolean(payload.conflict),
        },
        outputPreview: {
          ...prevNode.outputPreview,
          solverStatus: payload.solverStatus,
          solveTimeMs: payload.solveTimeMs,
          optimalityGap: payload.optimalityGap,
          variantsCount: payload.variantsCount,
          conflict: payload.conflict ?? null,
        },
        updatedAt: timestamp,
      };

      return {
        ...state,
        nodes: {
          ...state.nodes,
          cpsat_solve: updatedNode,
        },
        solverTelemetry: payload,
        eventLog: nextEventLog,
      };
    }

    case 'goalroute.guardrail_eval': {
      const payload = action.value;
      const prevNode = state.nodes.proposal_stage;
      const passedCount = payload.checks.filter((check) => check.status === 'pass').length;
      const updatedNode: GlassboxNodeState = {
        ...prevNode,
        status: payload.overall === 'blocked' ? 'blocked' : prevNode.status,
        detail: {
          ...prevNode.detail,
          guardrailOverall: payload.overall,
          passedChecks: passedCount,
          totalChecks: payload.checks.length,
        },
        outputPreview: {
          ...prevNode.outputPreview,
          guardrails: payload,
        },
        updatedAt: timestamp,
      };

      return {
        ...state,
        nodes: {
          ...state.nodes,
          proposal_stage: updatedNode,
        },
        guardrails: payload,
        eventLog: nextEventLog,
      };
    }

    case 'goalroute.gen_ui_card': {
      const payload = action.value;
      const prevNode = state.nodes.proposal_stage;
      const updatedNode: GlassboxNodeState = {
        ...prevNode,
        detail: {
          ...prevNode.detail,
          latestCardType: payload.cardType,
          latestCardTitle: payload.title,
        },
        outputPreview: {
          ...prevNode.outputPreview,
          latestGenUiCard: payload,
        },
        updatedAt: timestamp,
      };

      return {
        ...state,
        nodes: {
          ...state.nodes,
          proposal_stage: updatedNode,
        },
        genUiCards: [...state.genUiCards, payload],
        eventLog: nextEventLog,
      };
    }

    default:
      return state;
  }
}

export function createCompletedDemoState(): GlassboxEventState {
  const folded = DEMO_REPLAY_SEQUENCE.reduce<GlassboxEventState>(
    (acc, step) => glassboxEventReducer(acc, step.event),
    createInitialGlassboxState(),
  );
  return {
    ...folded,
    isReplaying: false,
    replayStepIndex: DEMO_REPLAY_SEQUENCE.length,
  };
}

export interface UseGlassboxEventStreamResult {
  state: GlassboxEventState;
  dispatchEvent: (event: GoalRouteCustomEvent) => void;
  reset: () => void;
  startDemoReplay: () => void;
  stopDemoReplay: () => void;
  jumpToCompleteDemo: () => void;
  isReplaying: boolean;
  replayStepIndex: number;
  replayTotalSteps: number;
}

export function useGlassboxEventStream(
  externalEvents?: GoalRouteCustomEvent[],
): UseGlassboxEventStreamResult {
  const [state, dispatch] = useReducer(
    glassboxEventReducer,
    undefined,
    createCompletedDemoState,
  );

  const timersRef = useRef<number[]>([]);
  const appliedExternalCountRef = useRef<number>(0);

  const clearTimers = useCallback(() => {
    for (const timerId of timersRef.current) {
      window.clearTimeout(timerId);
    }
    timersRef.current = [];
  }, []);

  useEffect(() => {
    return () => {
      clearTimers();
    };
  }, [clearTimers]);

  useEffect(() => {
    if (!externalEvents || externalEvents.length === 0) {
      return;
    }

    clearTimers();
    if (
      appliedExternalCountRef.current === 0 ||
      externalEvents.length < appliedExternalCountRef.current
    ) {
      dispatch({ type: 'RESET' });
      appliedExternalCountRef.current = 0;
    }

    for (let i = appliedExternalCountRef.current; i < externalEvents.length; i += 1) {
      dispatch(externalEvents[i]);
    }
    appliedExternalCountRef.current = externalEvents.length;
  }, [externalEvents, clearTimers]);

  const dispatchEvent = useCallback((event: GoalRouteCustomEvent) => {
    dispatch(event);
  }, []);

  const reset = useCallback(() => {
    clearTimers();
    appliedExternalCountRef.current = 0;
    dispatch({ type: 'RESET' });
  }, [clearTimers]);

  const stopDemoReplay = useCallback(() => {
    clearTimers();
    dispatch({
      type: 'SET_REPLAY_META',
      isReplaying: false,
      replayStepIndex: state.replayStepIndex,
    });
  }, [clearTimers, state.replayStepIndex]);

  const jumpToCompleteDemo = useCallback(() => {
    clearTimers();
    dispatch({ type: 'LOAD_DEMO_COMPLETE' });
  }, [clearTimers]);

  const startDemoReplay = useCallback(() => {
    clearTimers();
    dispatch({ type: 'RESET' });
    dispatch({
      type: 'SET_REPLAY_META',
      isReplaying: true,
      replayStepIndex: 0,
    });

    let elapsed = 0;
    const total = DEMO_REPLAY_SEQUENCE.length;

    DEMO_REPLAY_SEQUENCE.forEach((step, idx) => {
      elapsed += step.delayMs;
      const timerId = window.setTimeout(() => {
        dispatch(step.event);
        const isLast = idx === total - 1;
        dispatch({
          type: 'SET_REPLAY_META',
          isReplaying: !isLast,
          replayStepIndex: idx + 1,
        });
      }, elapsed);
      timersRef.current.push(timerId);
    });
  }, [clearTimers]);

  return {
    state,
    dispatchEvent,
    reset,
    startDemoReplay,
    stopDemoReplay,
    jumpToCompleteDemo,
    isReplaying: state.isReplaying,
    replayStepIndex: state.replayStepIndex,
    replayTotalSteps: DEMO_REPLAY_SEQUENCE.length,
  };
}
