import { useCallback, useEffect, useReducer, useRef } from 'react';
import type {
  ControlStepKey,
  ControlStepStatus,
  CriticEvalEventPayload,
  GenUiCardEventPayload,
  GoalRouteCustomEvent,
  GuardrailEvalEventPayload,
  MemoryRecallEventPayload,
  SolverTelemetryEventPayload,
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
    label: '快照读取',
    subtitle: 'State Snapshot & CAS Lock',
    defaultInput: {
      goalId: 'goal_python_8w',
      captureMode: 'consistent_read',
      includeCompletedLock: true,
    },
  },
  memory_calibrate: {
    order: 2,
    label: '记忆校准',
    subtitle: 'Episodic Recall & Optimism Ratio',
    defaultInput: {
      topK: 3,
      channels: ['execution_habit', 'estimate_bias', 'calendar_friction'],
    },
  },
  llm_draft: {
    order: 3,
    label: 'LLM 草案',
    subtitle: 'PydanticAI Structured Synthesis',
    defaultInput: {
      model: 'openai/gpt-4.1',
      schema: 'GoalPlanDraftV2',
      respectLockedCompleted: true,
    },
  },
  cpsat_solve: {
    order: 4,
    label: 'CP-SAT 求解',
    subtitle: 'OR-Tools Constraint & Pareto Kernel',
    defaultInput: {
      weeklyBudgetMinutes: 300,
      dailyCapMinutes: 120,
      paretoFrontierSize: 3,
    },
  },
  critic_arena: {
    order: 5,
    label: '红蓝 Critic 审稿',
    subtitle: 'Red-Blue Adversarial Quality Gate',
    defaultInput: {
      passScore: 78,
      maxRounds: 2,
      dimensions: ['feasibility', 'capacity', 'clarity', 'dependency', 'realism'],
    },
  },
  proposal_stage: {
    order: 6,
    label: '提案暂存',
    subtitle: 'L0-L3 Guardrails & Atomic Diff Stage',
    defaultInput: {
      guardrailTiers: ['L0', 'L1', 'L2', 'L3'],
      requireZeroL3Block: true,
    },
  },
};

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
        label: '快照读取',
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
        label: '快照读取',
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
        label: '记忆校准',
        status: 'running',
        detail: {
          query: '系统设计面试 晚间专注 估算偏差',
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
            content: '过去 14 次系统设计类任务实际耗时均值是预估值的 1.38x，需触发现实度膨胀校准。',
          },
          {
            memoryId: 'mem_thu_meeting_02',
            kind: 'calendar_friction',
            content: '周四晚 19:30–21:00 常有研发周会，单日专注上限不宜突破 120m。',
          },
          {
            memoryId: 'mem_sat_deepwork_03',
            kind: 'execution_habit',
            content: '周六 09:30–11:30 完课率达 92%，适合承接拆分后的高脑力深度演练模块。',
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
        label: '记忆校准',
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
        label: 'LLM 草案',
        status: 'running',
        detail: {
          revision: 0,
          mode: 'initial_draft',
          model: 'openai/gpt-4.1',
          promptTokens: 1480,
        },
      },
    },
  },
  {
    delayMs: 460,
    event: {
      name: 'goalroute.control_step',
      timestamp: 1798873601840,
      value: {
        stepKey: 'llm_draft',
        label: 'LLM 草案',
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
        label: 'CP-SAT 求解',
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
    delayMs: 280,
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
        label: 'CP-SAT 求解',
        status: 'passed',
        durationMs: 46,
        detail: {
          solverStatus: 'FEASIBLE',
          tightnessWarning: 'W2 校准负载 378m / 300m (126%)，周四单日达 155m',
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
        label: '红蓝 Critic 审稿',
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
    delayMs: 420,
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
            scenario: 'W2 容量过载压力测试',
            score: 56,
            vulnerability:
              'W2 经 1.38x 个人乐观偏差校准后排入 378m，超载达 126%（预算 300m），中段弃坑风险极高。',
            minimumChange:
              '将《系统设计演练 180m》拆分为 90m + 90m 两段，并将第二段顺延至 W3 低负载窗口。',
          },
          {
            scenario: '闭环依赖缓冲审计',
            score: 68,
            vulnerability:
              '前置任务 t2（并发模型精讲）与后置任务 t3（系统设计演练）零间隔紧贴，缺乏缓冲导致单点延期引发连锁跳票。',
            minimumChange:
              '在 t2 → t3 依赖边强制注入 2 天安全缓冲窗（bufferDays ≥ 2），保持已完成任务强锁不动。',
          },
          {
            scenario: '周四单日上限击穿检查',
            score: 64,
            vulnerability:
              '周四单日排程达到 155m，冲破 120m 硬上限（+35m），且与召回记忆中的周四晚间例会正面冲突。',
            minimumChange:
              '收紧周四单日排程至 ≤105m，将溢出的 50m 迁移至周六 09:30–11:30 黄金专注时段。',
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
        label: '红蓝 Critic 审稿',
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
    delayMs: 660,
    event: {
      name: 'goalroute.control_step',
      timestamp: 1798873604060,
      value: {
        stepKey: 'llm_draft',
        label: 'LLM 草案',
        status: 'running',
        detail: {
          revision: 1,
          mode: 'critic_guided_revision',
          appliedFixes: [
            '拆分系统设计演练 180m -> 90m + 90m',
            '注入 t2 -> t3 2d 依赖缓冲',
            '周四减负至 105m 并迁移至周六上午',
          ],
        },
      },
    },
  },
  {
    delayMs: 420,
    event: {
      name: 'goalroute.control_step',
      timestamp: 1798873604440,
      value: {
        stepKey: 'llm_draft',
        label: 'LLM 草案',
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
        label: 'CP-SAT 求解',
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
    delayMs: 300,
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
        label: 'CP-SAT 求解',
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
        label: '红蓝 Critic 审稿',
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
    delayMs: 380,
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
            scenario: 'W2 容量过载压力测试（复验通过）',
            score: 88,
            vulnerability:
              'W2 校准峰值已由 126%（378m）收敛至 78%（234m），四周负载全部回归安全绿区。',
            minimumChange: '维持 90m + 90m 任务拆分结构，无需进一步削减范围。',
          },
          {
            scenario: '闭环依赖缓冲与单日上限复验',
            score: 90,
            vulnerability:
              't2 → t3 已确立 2 天安全缓冲窗，周四单日降至 105m（≤120m 上限），CP-SAT 证明全局 OPTIMAL。',
            minimumChange: '满足全部 5 维质量门槛（89 ≥ 78），放行进入确定性护栏与提案暂存。',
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
        label: '红蓝 Critic 审稿',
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
            label: 'Schema 契约完整性',
            tier: 'L0',
            status: 'pass',
            message: '全部 6 条 Diff 字段与时间格式通过强类型校验。',
          },
          {
            id: 'gr_no_delete',
            label: '禁删保护门禁',
            tier: 'L3',
            status: 'pass',
            message: '0 条非法 DELETE 操作，所有既有任务保持可追溯。',
          },
          {
            id: 'gr_completed_lock',
            label: '已完成任务强锁',
            tier: 'L3',
            status: 'pass',
            message: '2 项 COMPLETED 任务全部维持 KEEP 强锁未篡改。',
          },
          {
            id: 'gr_dag_depth',
            label: 'DAG 无环与深度 ≤ 2',
            tier: 'L1',
            status: 'pass',
            message: '拓扑检测无环，依赖链最大深度 2，缓冲 ≥ 2d。',
          },
          {
            id: 'gr_weekly_cap',
            label: 'Q1 周容量与单日红线',
            tier: 'L2',
            status: 'pass',
            message: '校准后峰值周负载 78% ≤ 100%，单日峰值 105m ≤ 120m。',
          },
          {
            id: 'gr_injection',
            label: '提示词注入防护',
            tier: 'L2',
            status: 'pass',
            message: '语义边界扫描 0 风险，未检出越权覆盖指令。',
          },
        ],
      },
    },
  },
  {
    delayMs: 180,
    event: {
      name: 'goalroute.gen_ui_card',
      timestamp: 1798873606240,
      value: {
        cardType: 'approval_diff',
        title: 'Rev #1 原子变更提案就绪（6 项 Diff · 6/6 护栏通过）',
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
        label: '提案暂存',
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
        label: '提案暂存',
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
    }
  }

  const timestamp = action.timestamp ?? Date.now();
  const nextEventLog = [...state.eventLog, action];

  switch (action.name) {
    case 'goalroute.control_step': {
      const payload = action.value;
      const prevNode = state.nodes[payload.stepKey];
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
    if (appliedExternalCountRef.current === 0 || externalEvents.length < appliedExternalCountRef.current) {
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
