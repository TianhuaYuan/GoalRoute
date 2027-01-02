// Adapted from huynguyengl99/pydantic-ai-ws-agent (MIT), web/src/lib/ws-client.ts.
// GoalRoute speaks the same chanx envelope over a plain WebSocket, so no generated
// channel client is needed: `subscribed` confirms the topic, `ag_ui_event` carries
// AG-UI events, `error` carries a transport-level failure.
import { EventType, type BaseEvent, type RunAgentInput } from '@ag-ui/core';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

export type SocketStatus = 'connecting' | 'open' | 'closed';

export type ControlStepKey =
  | 'snapshot_read'
  | 'memory_calibrate'
  | 'llm_draft'
  | 'cpsat_solve'
  | 'critic_arena'
  | 'proposal_stage';

export type ControlStepStatus = 'running' | 'passed' | 'revised' | 'fallback' | 'blocked';

export interface ControlStepPayload {
  stepKey: ControlStepKey;
  label: string;
  status: ControlStepStatus;
  durationMs?: number;
  detail?: Record<string, unknown>;
}

export interface CriticFinding {
  scenario: string;
  score: number;
  vulnerability: string;
  minimumChange: string;
}

export interface CriticScores {
  feasibility: number;
  capacity: number;
  clarity: number;
  dependency: number;
  realism: number;
}

export interface CriticEvalPayload {
  round: number;
  maxRounds: number;
  overallScore: number;
  passScore: number;
  status: 'revise' | 'approve';
  scores: CriticScores;
  findings: CriticFinding[];
}

export type SolverStatus = 'OPTIMAL' | 'FEASIBLE' | 'INFEASIBLE';

export interface SolverTelemetryPayload {
  solverStatus: SolverStatus;
  solveTimeMs: number;
  optimalityGap: number;
  conflict?: Record<string, unknown> | null;
  variantsCount: number;
}

export type GuardrailTier = 'L0' | 'L1' | 'L2' | 'L3';
export type GuardrailStatus = 'pass' | 'warn' | 'blocked';

export interface GuardrailCheck {
  id: string;
  label: string;
  tier: GuardrailTier;
  status: GuardrailStatus;
  message: string;
}

export interface GuardrailEvalPayload {
  overall: GuardrailStatus;
  checks: GuardrailCheck[];
}

export interface MemoryRecallItem {
  memoryId: string;
  kind: string;
  content: string;
}

export interface MemoryRecallPayload {
  memoryIds: string[];
  items: MemoryRecallItem[];
  optimismRatio?: number;
}

export type GenUiCardType =
  | 'capacity_tune'
  | 'pareto_compare'
  | 'mus_xray'
  | 'friction_break'
  | 'approval_diff';

export interface GenUiCardPayload {
  cardType: GenUiCardType;
  title: string;
  data: Record<string, unknown>;
}

export type GoalRouteWhiteboxEvent =
  | { name: 'goalroute.control_step'; value: ControlStepPayload; timestamp?: number }
  | { name: 'goalroute.critic_eval'; value: CriticEvalPayload; timestamp?: number }
  | { name: 'goalroute.solver_telemetry'; value: SolverTelemetryPayload; timestamp?: number }
  | { name: 'goalroute.guardrail_eval'; value: GuardrailEvalPayload; timestamp?: number }
  | { name: 'goalroute.memory_recall'; value: MemoryRecallPayload; timestamp?: number }
  | { name: 'goalroute.gen_ui_card'; value: GenUiCardPayload; timestamp?: number };

export type GoalRouteWhiteboxEventName = GoalRouteWhiteboxEvent['name'];

const CONTROL_STEP_KEYS = new Set<ControlStepKey>([
  'snapshot_read',
  'memory_calibrate',
  'llm_draft',
  'cpsat_solve',
  'critic_arena',
  'proposal_stage',
]);

const CONTROL_STEP_STATUSES = new Set<ControlStepStatus>([
  'running',
  'passed',
  'revised',
  'fallback',
  'blocked',
]);

const SOLVER_STATUSES = new Set<SolverStatus>(['OPTIMAL', 'FEASIBLE', 'INFEASIBLE']);
const GUARDRAIL_TIERS = new Set<GuardrailTier>(['L0', 'L1', 'L2', 'L3']);
const GUARDRAIL_STATUSES = new Set<GuardrailStatus>(['pass', 'warn', 'blocked']);
const GEN_UI_CARD_TYPES = new Set<GenUiCardType>([
  'capacity_tune',
  'pareto_compare',
  'mus_xray',
  'friction_break',
  'approval_diff',
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

/**
 * Parse a GoalRoute §4 AG-UI CUSTOM whitebox event into a strongly-typed union.
 * Returns null for non-CUSTOM events, unrelated custom names, or malformed payloads.
 */
export function parseWhiteboxEvent(event: BaseEvent): GoalRouteWhiteboxEvent | null {
  if (!event || event.type !== EventType.CUSTOM) return null;
  const raw = event as unknown as { name?: unknown; value?: unknown; timestamp?: unknown };
  if (typeof raw.name !== 'string' || !isRecord(raw.value)) return null;
  const timestamp = isFiniteNumber(raw.timestamp) ? raw.timestamp : undefined;
  const val = raw.value;

  switch (raw.name) {
    case 'goalroute.control_step': {
      if (
        typeof val.stepKey !== 'string' ||
        !CONTROL_STEP_KEYS.has(val.stepKey as ControlStepKey) ||
        !isNonEmptyString(val.label) ||
        typeof val.status !== 'string' ||
        !CONTROL_STEP_STATUSES.has(val.status as ControlStepStatus)
      ) {
        return null;
      }
      const payload: ControlStepPayload = {
        stepKey: val.stepKey as ControlStepKey,
        label: val.label,
        status: val.status as ControlStepStatus,
        ...(isFiniteNumber(val.durationMs) ? { durationMs: val.durationMs } : {}),
        ...(isRecord(val.detail) ? { detail: val.detail } : {}),
      };
      return {
        name: 'goalroute.control_step',
        value: payload,
        ...(timestamp !== undefined ? { timestamp } : {}),
      };
    }

    case 'goalroute.critic_eval': {
      if (
        !isFiniteNumber(val.round) ||
        !isFiniteNumber(val.maxRounds) ||
        !isFiniteNumber(val.overallScore) ||
        !isFiniteNumber(val.passScore) ||
        (val.status !== 'revise' && val.status !== 'approve') ||
        !isRecord(val.scores) ||
        !Array.isArray(val.findings)
      ) {
        return null;
      }
      const s = val.scores;
      if (
        !isFiniteNumber(s.feasibility) ||
        !isFiniteNumber(s.capacity) ||
        !isFiniteNumber(s.clarity) ||
        !isFiniteNumber(s.dependency) ||
        !isFiniteNumber(s.realism)
      ) {
        return null;
      }
      const findings: CriticFinding[] = [];
      for (const item of val.findings) {
        if (
          !isRecord(item) ||
          typeof item.scenario !== 'string' ||
          !isFiniteNumber(item.score) ||
          typeof item.vulnerability !== 'string' ||
          typeof item.minimumChange !== 'string'
        ) {
          return null;
        }
        findings.push({
          scenario: item.scenario,
          score: item.score,
          vulnerability: item.vulnerability,
          minimumChange: item.minimumChange,
        });
      }
      return {
        name: 'goalroute.critic_eval',
        value: {
          round: val.round,
          maxRounds: val.maxRounds,
          overallScore: val.overallScore,
          passScore: val.passScore,
          status: val.status,
          scores: {
            feasibility: s.feasibility,
            capacity: s.capacity,
            clarity: s.clarity,
            dependency: s.dependency,
            realism: s.realism,
          },
          findings,
        },
        ...(timestamp !== undefined ? { timestamp } : {}),
      };
    }

    case 'goalroute.solver_telemetry': {
      if (
        typeof val.solverStatus !== 'string' ||
        !SOLVER_STATUSES.has(val.solverStatus as SolverStatus) ||
        !isFiniteNumber(val.solveTimeMs) ||
        !isFiniteNumber(val.optimalityGap) ||
        !isFiniteNumber(val.variantsCount)
      ) {
        return null;
      }
      const conflict =
        val.conflict === undefined
          ? undefined
          : val.conflict === null
            ? null
            : isRecord(val.conflict)
              ? val.conflict
              : null;
      return {
        name: 'goalroute.solver_telemetry',
        value: {
          solverStatus: val.solverStatus as SolverStatus,
          solveTimeMs: val.solveTimeMs,
          optimalityGap: val.optimalityGap,
          ...(conflict !== undefined ? { conflict } : {}),
          variantsCount: val.variantsCount,
        },
        ...(timestamp !== undefined ? { timestamp } : {}),
      };
    }

    case 'goalroute.guardrail_eval': {
      if (
        typeof val.overall !== 'string' ||
        !GUARDRAIL_STATUSES.has(val.overall as GuardrailStatus) ||
        !Array.isArray(val.checks)
      ) {
        return null;
      }
      const checks: GuardrailCheck[] = [];
      for (const check of val.checks) {
        if (
          !isRecord(check) ||
          !isNonEmptyString(check.id) ||
          !isNonEmptyString(check.label) ||
          typeof check.tier !== 'string' ||
          !GUARDRAIL_TIERS.has(check.tier as GuardrailTier) ||
          typeof check.status !== 'string' ||
          !GUARDRAIL_STATUSES.has(check.status as GuardrailStatus) ||
          typeof check.message !== 'string'
        ) {
          return null;
        }
        checks.push({
          id: check.id,
          label: check.label,
          tier: check.tier as GuardrailTier,
          status: check.status as GuardrailStatus,
          message: check.message,
        });
      }
      return {
        name: 'goalroute.guardrail_eval',
        value: {
          overall: val.overall as GuardrailStatus,
          checks,
        },
        ...(timestamp !== undefined ? { timestamp } : {}),
      };
    }

    case 'goalroute.memory_recall': {
      if (!Array.isArray(val.memoryIds) || !Array.isArray(val.items)) {
        return null;
      }
      const memoryIds: string[] = [];
      for (const id of val.memoryIds) {
        if (typeof id !== 'string') return null;
        memoryIds.push(id);
      }
      const items: MemoryRecallItem[] = [];
      for (const item of val.items) {
        if (
          !isRecord(item) ||
          typeof item.memoryId !== 'string' ||
          typeof item.kind !== 'string' ||
          typeof item.content !== 'string'
        ) {
          return null;
        }
        items.push({
          memoryId: item.memoryId,
          kind: item.kind,
          content: item.content,
        });
      }
      return {
        name: 'goalroute.memory_recall',
        value: {
          memoryIds,
          items,
          ...(isFiniteNumber(val.optimismRatio) ? { optimismRatio: val.optimismRatio } : {}),
        },
        ...(timestamp !== undefined ? { timestamp } : {}),
      };
    }

    case 'goalroute.gen_ui_card': {
      if (
        typeof val.cardType !== 'string' ||
        !GEN_UI_CARD_TYPES.has(val.cardType as GenUiCardType) ||
        typeof val.title !== 'string' ||
        !isRecord(val.data)
      ) {
        return null;
      }
      return {
        name: 'goalroute.gen_ui_card',
        value: {
          cardType: val.cardType as GenUiCardType,
          title: val.title,
          data: val.data,
        },
        ...(timestamp !== undefined ? { timestamp } : {}),
      };
    }

    default:
      return null;
  }
}

/** Convert a typed GoalRouteWhiteboxEvent back into a standard AG-UI CUSTOM BaseEvent. */
export function toWhiteboxBaseEvent(event: GoalRouteWhiteboxEvent): BaseEvent {
  return {
    type: EventType.CUSTOM,
    name: event.name,
    value: event.value,
    ...(event.timestamp !== undefined ? { timestamp: event.timestamp } : {}),
  } as BaseEvent;
}

interface Envelope {
  action?: string;
  payload?: unknown;
  topic?: string;
  seq?: number | null;
  version?: number;
}

/**
 * Apply run events in sequence order.
 *
 * A connection joining mid-run is replayed the run so far, which can overlap
 * with what is already arriving live. The server numbers each run's events, so
 * anything already applied is dropped and a gap is held until it fills.
 */
export function createOrderer() {
  let expected: number | null = null;
  const pending = new Map<number, BaseEvent>();

  return (event: BaseEvent, seq: number | null | undefined, apply: (event: BaseEvent) => void) => {
    if (seq === undefined || seq === null) {
      apply(event);
      return;
    }
    // A run restarts the sequence, so trust its RUN_STARTED over what came before.
    if (event.type === 'RUN_STARTED') {
      expected = seq;
      pending.clear();
    }
    if (expected === null) expected = seq;
    if (seq < expected) return;

    pending.set(seq, event);
    while (pending.has(expected)) {
      apply(pending.get(expected)!);
      pending.delete(expected);
      expected += 1;
    }
  };
}

export function agentSocketUrl(sessionId: string): string {
  const protocol = window.location.protocol === 'https:' ? 'wss' : 'ws';
  return `${protocol}://${window.location.host}/api/v1/agent-sessions/${encodeURIComponent(sessionId)}/ws`;
}

/** Turn one server frame into an AG-UI event, or null when it is only transport chatter. */
export function frameToEvent(frame: Envelope): BaseEvent | null {
  if (frame.action === 'ag_ui_event' && frame.payload && typeof frame.payload === 'object') {
    return frame.payload as BaseEvent;
  }
  if (frame.action === 'error') {
    const payload = frame.payload as { detail?: string; title?: string } | undefined;
    return { type: EventType.RUN_ERROR, message: payload?.detail ?? payload?.title ?? '连接中断。' };
  }
  return null;
}

export interface UseAgentSocketOptions {
  enabled?: boolean;
  /** Broadcast parsed GoalRoute §4 whitebox events after sequence ordering (e.g., into F2 topology). */
  onWhiteboxEvent?: (event: GoalRouteWhiteboxEvent) => void;
}

export function useAgentSocket(
  sessionId: string,
  onEvent: (event: BaseEvent) => void,
  options: UseAgentSocketOptions = {},
): {
  status: SocketStatus;
  runAgent: (input: Partial<RunAgentInput>) => void;
  cancelRun: (runId: string) => void;
} {
  const enabled = options.enabled ?? true;
  // A new conversation is a new stream, so it starts numbering again.
  // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed on the conversation
  const orderer = useMemo(() => createOrderer(), [sessionId]);
  const [status, setStatus] = useState<SocketStatus>('connecting');
  const socketRef = useRef<WebSocket | null>(null);
  const onEventRef = useRef(onEvent);
  const onWhiteboxEventRef = useRef(options.onWhiteboxEvent);
  useEffect(() => {
    onEventRef.current = onEvent;
  }, [onEvent]);
  useEffect(() => {
    onWhiteboxEventRef.current = options.onWhiteboxEvent;
  }, [options.onWhiteboxEvent]);

  useEffect(() => {
    if (!enabled) return;
    let closed = false;
    let retry: number | undefined;
    let socket: WebSocket | null = null;

    const connect = () => {
      socket = new WebSocket(agentSocketUrl(sessionId));
      socketRef.current = socket;
      socket.onopen = () => setStatus('open');
      socket.onmessage = (message) => {
        let frame: Envelope;
        try {
          frame = JSON.parse(String(message.data)) as Envelope;
        } catch {
          return;
        }
        const event = frameToEvent(frame);
        if (event) {
          orderer(event, frame.seq, (next) => {
            onEventRef.current(next);
            const whitebox = parseWhiteboxEvent(next);
            if (whitebox) onWhiteboxEventRef.current?.(whitebox);
          });
        }
      };
      socket.onclose = (event) => {
        socketRef.current = null;
        if (closed) return;
        setStatus('closed');
        // 4401 is an unauthenticated close: retrying cannot fix it.
        if (event.code !== 4401) retry = window.setTimeout(connect, 1500);
      };
    };
    connect();
    return () => {
      closed = true;
      if (retry) window.clearTimeout(retry);
      socket?.close();
    };
  }, [sessionId, enabled, orderer]);

  const runAgent = useCallback(
    (input: Partial<RunAgentInput>) => {
      socketRef.current?.send(
        JSON.stringify({
          action: 'ag_ui_run',
          payload: {
            threadId: sessionId,
            runId: crypto.randomUUID(),
            state: {},
            messages: [],
            tools: [],
            context: [],
            forwardedProps: {},
            ...input,
          },
        }),
      );
    },
    [sessionId],
  );

  const cancelRun = useCallback((runId: string) => {
    socketRef.current?.send(JSON.stringify({ action: 'ag_ui_cancel', payload: { runId } }));
  }, []);

  return { status, runAgent, cancelRun };
}
