import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { BaseEvent } from '@ag-ui/core';

import { AssistantChatWorkspace } from '../AssistantChatWorkspace';
import { ChatStreamView, MemoryRecallBadges, ThoughtChainCapsule } from './ChatStreamView';
import { chatReducer, initialState, type ChatItem } from './chatState';
import {
  createOrderer,
  frameToEvent,
  parseWhiteboxEvent,
  toWhiteboxBaseEvent,
  useAgentSocket,
  type GoalRouteWhiteboxEvent,
} from './wsClient';

afterEach(cleanup);

const tool = (overrides: Partial<Extract<ChatItem, { kind: 'tool' }>> = {}): ChatItem => ({
  kind: 'tool',
  id: 'tool-1',
  status: 'running',
  call: { toolCallId: 'call-1', toolCallName: 'prepare_task_status', args: '' },
  ...overrides,
});

describe('chatReducer (copied from pydantic-ai-ws-agent)', () => {
  it('streams assistant text deltas into one message and closes it', () => {
    let state = initialState;
    const events: BaseEvent[] = [
      { type: 'TEXT_MESSAGE_START', messageId: 'm1', role: 'assistant' },
      { type: 'TEXT_MESSAGE_CONTENT', messageId: 'm1', delta: '你好，' },
      { type: 'TEXT_MESSAGE_CONTENT', messageId: 'm1', delta: '这是流式回复' },
      { type: 'TEXT_MESSAGE_END', messageId: 'm1' },
    ];
    for (const event of events) state = chatReducer(state, { type: 'event', event });
    expect(state.items).toEqual([{ kind: 'assistant', id: 'm1', text: '你好，这是流式回复', streaming: false }]);
  });

  it('tracks tool calls from args to result', () => {
    let state = initialState;
    state = chatReducer(state, { type: 'event', event: { type: 'TOOL_CALL_START', toolCallId: 'c1', toolCallName: 'get_current_plan' } });
    state = chatReducer(state, { type: 'event', event: { type: 'TOOL_CALL_ARGS', toolCallId: 'c1', delta: '{"a":1}' } });
    expect(state.items[0]).toMatchObject({ kind: 'tool', status: 'running', call: { args: '{"a":1}' } });
    state = chatReducer(state, { type: 'event', event: { type: 'TOOL_CALL_RESULT', toolCallId: 'c1', messageId: 'r1', content: '{"status":"ok"}' } });
    expect(state.items[0]).toMatchObject({ kind: 'tool', status: 'done', result: '{"status":"ok"}' });
  });

  it('turns a paused run into an approval card and marks it resolved locally or remotely', () => {
    let state = initialState;
    state = chatReducer(state, { type: 'event', event: { type: 'TOOL_CALL_START', toolCallId: 'c1', toolCallName: 'delete_task' } });
    state = chatReducer(state, {
      type: 'event',
      event: { type: 'RUN_FINISHED', threadId: 't', runId: 'r', outcome: { type: 'interrupt', interrupts: [{ id: 'i1', toolCallId: 'c1', message: '删除全部任务' }] } },
    });
    const card = state.items.find((item) => item.kind === 'approval');
    expect(card).toMatchObject({ kind: 'approval', resolved: null });
    expect(state.items[0]).toMatchObject({ kind: 'tool', status: 'awaiting' });
    expect(state.running).toBe(false);
    state = chatReducer(state, { type: 'resolved_approval', id: card!.id, approved: true });
    expect(state.items.find((item) => item.kind === 'approval')).toMatchObject({ resolved: 'approved' });
    state = chatReducer(state, { type: 'event', event: { type: 'RUN_STARTED', threadId: 't', runId: 'r2' } });
    expect(state.running).toBe(true);
  });

  it('replaces the transcript from MESSAGES_SNAPSHOT and reports RUN_ERROR', () => {
    let state = chatReducer(initialState, { type: 'event', event: { type: 'TEXT_MESSAGE_START', messageId: 'u1', role: 'user' } });
    state = chatReducer(state, {
      type: 'event',
      event: {
        type: 'MESSAGES_SNAPSHOT',
        messages: [
          { id: 'u1', role: 'user', content: '开始练习' },
          { id: 'a1', role: 'assistant', content: '请确认。', toolCalls: [{ id: 'c1', function: { name: 'prepare_task_status', arguments: '{}' } }] },
          { id: 'x1', role: 'tool', toolCallId: 'c1', content: '{"status":"draft"}' },
        ],
      },
    });
    expect(state.items.map((item) => item.kind)).toEqual(['user', 'assistant', 'tool']);
    expect(state.items[2]).toMatchObject({ status: 'done', result: '{"status":"draft"}' });
    state = chatReducer(state, { type: 'event', event: { type: 'RUN_ERROR', message: '目标数据已变化' } });
    expect(state.items.at(-1)).toMatchObject({ kind: 'error', detail: '目标数据已变化' });
  });
});

describe('orderer and frame decoding', () => {
  it('drops replayed events and fills gaps by sequence', () => {
    const orderer = createOrderer();
    const applied: string[] = [];
    const apply = (event: BaseEvent) => applied.push(event.type);
    orderer({ type: 'RUN_STARTED', threadId: 't', runId: 'r' }, 1, apply);
    orderer({ type: 'RUN_FINISHED', threadId: 't', runId: 'r' }, 3, apply);
    orderer({ type: 'TEXT_MESSAGE_START', messageId: 'm', role: 'assistant' }, 2, apply);
    // Upstream semantics: a RUN_STARTED always restarts the sequence, even when replayed.
    orderer({ type: 'RUN_STARTED', threadId: 't', runId: 'r2' }, 1, apply);
    expect(applied).toEqual(['RUN_STARTED', 'TEXT_MESSAGE_START', 'RUN_FINISHED', 'RUN_STARTED']);
  });

  it('maps chanx frames to AG-UI events', () => {
    expect(frameToEvent({ action: 'subscribed', payload: null })).toBeNull();
    expect(frameToEvent({ action: 'ag_ui_event', payload: { type: 'RUN_STARTED', threadId: 't', runId: 'r' }, seq: 1 })).toMatchObject({ type: 'RUN_STARTED' });
    expect(frameToEvent({ action: 'error', payload: { detail: 'Not allowed to subscribe' } })).toEqual({
      type: 'RUN_ERROR',
      message: 'Not allowed to subscribe',
    });
  });
});

describe('ChatStreamView', () => {
  it('renders streamed items and lets the user decide an approval', () => {
    const onDecide = vi.fn();
    const items: ChatItem[] = [
      { kind: 'user', id: 'u1', text: '删除全部任务' },
      { kind: 'assistant', id: 'a1', text: '这会删除', streaming: false },
      tool({ status: 'awaiting' }),
      { kind: 'approval', id: 'ap1', interrupts: [{ id: 'i1', toolCallId: 'call-1', message: 'delete_task' }], resolved: null },
      { kind: 'error', id: 'e1', detail: '出错了' },
    ];
    render(<ChatStreamView state={{ items }} onDecide={onDecide} />);
    expect(screen.getByText('删除全部任务')).toBeTruthy();
    expect(screen.getByText('prepare_task_status')).toBeTruthy();
    expect(screen.getByText('等待确认')).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toContain('出错了');
    act(() => screen.getByRole('button', { name: '允许' }).click());
    expect(onDecide).toHaveBeenCalledWith('ap1', true);
  });
});

const SAMPLE_WHITEBOX_EVENTS: GoalRouteWhiteboxEvent[] = [
  {
    name: 'goalroute.control_step',
    value: {
      stepKey: 'snapshot_read',
      label: '快照读取',
      status: 'passed',
      durationMs: 12,
      detail: { sourceVersion: 'sv-5' },
    },
  },
  {
    name: 'goalroute.memory_recall',
    value: {
      memoryIds: ['mem-1', 'mem-2'],
      optimismRatio: 1.38,
      items: [
        { memoryId: 'mem-1', kind: 'HABIT', content: '估算时长通常偏低 38%' },
        { memoryId: 'mem-2', kind: 'PREFERENCE', content: '早晨 9 点专注效率最高' },
      ],
    },
  },
  {
    name: 'goalroute.solver_telemetry',
    value: {
      solverStatus: 'OPTIMAL',
      solveTimeMs: 38,
      optimalityGap: 0,
      conflict: null,
      variantsCount: 3,
    },
  },
  {
    name: 'goalroute.critic_eval',
    value: {
      round: 2,
      maxRounds: 3,
      overallScore: 88,
      passScore: 80,
      status: 'approve',
      scores: { feasibility: 90, capacity: 86, clarity: 88, dependency: 87, realism: 89 },
      findings: [
        {
          scenario: '周中加班',
          score: 84,
          vulnerability: '第 2 周工时逼近上限',
          minimumChange: '预留 2 天缓冲',
        },
      ],
    },
  },
  {
    name: 'goalroute.guardrail_eval',
    value: {
      overall: 'pass',
      checks: [
        { id: 'c-keep', label: '已完成任务锁定 KEEP', tier: 'L3', status: 'pass', message: '零覆写' },
      ],
    },
  },
  {
    name: 'goalroute.gen_ui_card',
    value: {
      cardType: 'capacity_tune',
      title: '周容量调参试算',
      data: { weeklyAvailableMinutes: 300, optimismRatio: 1.38 },
    },
  },
];

describe('GoalRoute §4 whitebox event parsing, ordering & chatReducer', () => {
  it('parses all 6 goalroute.* CUSTOM events and rejects invalid or unrelated events', () => {
    for (const sample of SAMPLE_WHITEBOX_EVENTS) {
      const parsed = parseWhiteboxEvent(toWhiteboxBaseEvent(sample));
      expect(parsed).toEqual(sample);
    }
    expect(parseWhiteboxEvent({ type: 'RUN_STARTED', threadId: 't', runId: 'r' } as BaseEvent)).toBeNull();
    expect(
      parseWhiteboxEvent({ type: 'CUSTOM', name: 'suggestions', value: { prompts: ['a'] } } as BaseEvent),
    ).toBeNull();
    expect(
      parseWhiteboxEvent({
        type: 'CUSTOM',
        name: 'goalroute.control_step',
        value: { stepKey: 'unknown_step', label: 'bad', status: 'passed' },
      } as BaseEvent),
    ).toBeNull();
    expect(
      parseWhiteboxEvent({
        type: 'CUSTOM',
        name: 'goalroute.gen_ui_card',
        value: { cardType: 'unknown_card', title: 'bad', data: {} },
      } as BaseEvent),
    ).toBeNull();
  });

  it('reduces all 6 whitebox events incrementally and upserts controlSteps by stepKey', () => {
    let state = initialState;
    state = chatReducer(state, {
      type: 'event',
      event: toWhiteboxBaseEvent({
        name: 'goalroute.control_step',
        value: { stepKey: 'cpsat_solve', label: 'CP-SAT 求解', status: 'running' },
      }),
    });
    expect(state.controlSteps).toHaveLength(1);
    expect(state.controlSteps[0].status).toBe('running');

    // Upsert same stepKey -> replaces in place without duplication
    state = chatReducer(state, {
      type: 'event',
      event: toWhiteboxBaseEvent({
        name: 'goalroute.control_step',
        value: { stepKey: 'cpsat_solve', label: 'CP-SAT 求解', status: 'passed', durationMs: 42 },
      }),
    });
    expect(state.controlSteps).toHaveLength(1);
    expect(state.controlSteps[0]).toMatchObject({ stepKey: 'cpsat_solve', status: 'passed', durationMs: 42 });

    for (const sample of SAMPLE_WHITEBOX_EVENTS) {
      state = chatReducer(state, { type: 'event', event: toWhiteboxBaseEvent(sample) });
    }
    expect(state.controlSteps.map((s) => s.stepKey)).toEqual(['cpsat_solve', 'snapshot_read']);
    expect(state.memoryRecalls).toHaveLength(1);
    expect(state.memoryRecalls[0].optimismRatio).toBe(1.38);
    expect(state.latestSolverTelemetry?.solverStatus).toBe('OPTIMAL');
    expect(state.latestCriticEval?.overallScore).toBe(88);
    expect(state.latestGuardrailEval?.overall).toBe('pass');
    expect(state.items.at(-1)).toMatchObject({
      kind: 'gen_ui_card',
      cardType: 'capacity_tune',
      title: '周容量调参试算',
    });

    const reset = chatReducer(state, { type: 'reset' });
    expect(reset).toEqual(initialState);
  });

  it('broadcasts onWhiteboxEvent in sequence order via useAgentSocket after deduplication and gap fill', () => {
    const sockets: FakeSocket[] = [];
    class FakeSocket {
      url: string;
      onopen: (() => void) | null = null;
      onmessage: ((ev: { data: string }) => void) | null = null;
      onclose: ((ev: { code: number }) => void) | null = null;
      send = vi.fn();
      close = vi.fn();
      constructor(url: string) {
        this.url = url;
        sockets.push(this);
      }
    }
    vi.stubGlobal('WebSocket', FakeSocket);

    const onEvent = vi.fn();
    const receivedWhitebox: GoalRouteWhiteboxEvent[] = [];

    function Harness() {
      useAgentSocket('sess-wb', onEvent, {
        onWhiteboxEvent: (wb) => receivedWhitebox.push(wb),
      });
      return null;
    }

    render(<Harness />);
    expect(sockets).toHaveLength(1);
    const sock = sockets[0];

    const sendFrame = (seq: number, payload: BaseEvent) => {
      act(() => {
        sock.onmessage?.({ data: JSON.stringify({ action: 'ag_ui_event', seq, payload }) });
      });
    };

    // seq 1 -> seq 3 (out of order) -> seq 2 (fills gap) -> seq 2 (duplicate dropped) -> seq 4
    sendFrame(1, { type: 'RUN_STARTED', threadId: 'sess-wb', runId: 'r1' } as BaseEvent);
    sendFrame(3, toWhiteboxBaseEvent(SAMPLE_WHITEBOX_EVENTS[2])); // solver_telemetry
    expect(receivedWhitebox).toHaveLength(0); // held until seq 2 arrives
    sendFrame(2, toWhiteboxBaseEvent(SAMPLE_WHITEBOX_EVENTS[0])); // control_step
    sendFrame(2, toWhiteboxBaseEvent(SAMPLE_WHITEBOX_EVENTS[0])); // duplicate ignored
    sendFrame(4, toWhiteboxBaseEvent(SAMPLE_WHITEBOX_EVENTS[5])); // gen_ui_card

    expect(receivedWhitebox.map((e) => e.name)).toEqual([
      'goalroute.control_step',
      'goalroute.solver_telemetry',
      'goalroute.gen_ui_card',
    ]);
    expect(onEvent).toHaveBeenCalledTimes(4);
    vi.unstubAllGlobals();
  });
});

describe('ThoughtChainCapsule, MemoryRecallBadges & AssistantChatWorkspace whitebox stream', () => {
  it('toggles ThoughtChainCapsule and MemoryRecallBadges to reveal 6-step flow and memory provenance', () => {
    render(
      <div>
        <ThoughtChainCapsule
          controlSteps={[
            { stepKey: 'snapshot_read', label: '快照读取', status: 'passed', durationMs: 12 },
            { stepKey: 'cpsat_solve', label: 'CP-SAT 求解', status: 'passed', durationMs: 38 },
          ]}
          latestSolverTelemetry={SAMPLE_WHITEBOX_EVENTS[2].value as Extract<GoalRouteWhiteboxEvent, { name: 'goalroute.solver_telemetry' }>['value']}
          latestCriticEval={SAMPLE_WHITEBOX_EVENTS[3].value as Extract<GoalRouteWhiteboxEvent, { name: 'goalroute.critic_eval' }>['value']}
          latestGuardrailEval={SAMPLE_WHITEBOX_EVENTS[4].value as Extract<GoalRouteWhiteboxEvent, { name: 'goalroute.guardrail_eval' }>['value']}
        />
        <MemoryRecallBadges
          recalls={[
            SAMPLE_WHITEBOX_EVENTS[1].value as Extract<GoalRouteWhiteboxEvent, { name: 'goalroute.memory_recall' }>['value'],
          ]}
        />
      </div>,
    );

    const thoughtBtn = screen.getByRole('button', { name: /思维链与求解过程/ });
    expect(thoughtBtn.getAttribute('aria-expanded')).toBe('false');
    expect(thoughtBtn.textContent).toContain('CP-SAT OPTIMAL · 38ms');
    expect(thoughtBtn.textContent).toContain('审稿 88/80');
    expect(thoughtBtn.textContent).toContain('护栏通过');

    fireEvent.click(thoughtBtn);
    expect(thoughtBtn.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByText('快照读取')).toBeTruthy();
    expect(screen.getByText('提案暂存')).toBeTruthy();
    expect(screen.getByText(/已完成任务锁定 KEEP/)).toBeTruthy();

    const memBtn = screen.getByRole('button', { name: /已召回/ });
    expect(memBtn.getAttribute('aria-expanded')).toBe('false');
    expect(memBtn.textContent).toContain('乐观系数 1.38×');

    fireEvent.click(memBtn);
    expect(memBtn.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByText('mem-1')).toBeTruthy();
    expect(screen.getByText('估算时长通常偏低 38%')).toBeTruthy();
  });

  it('renders gen_ui_card inside ChatStreamView and forwards onGenUiAction', () => {
    const onGenUiAction = vi.fn();
    let state = initialState;
    for (const sample of SAMPLE_WHITEBOX_EVENTS) {
      state = chatReducer(state, { type: 'event', event: toWhiteboxBaseEvent(sample) });
    }
    render(<ChatStreamView state={state} onGenUiAction={onGenUiAction} />);
    expect(screen.getByText('思维链与求解过程')).toBeTruthy();
    expect(screen.getByText(/已召回/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '投射到路线图试算' }));
    expect(onGenUiAction).toHaveBeenCalledWith(
      expect.objectContaining({
        cardType: 'capacity_tune',
        action: 'project_to_roadmap',
      }),
    );
  });

  it('supports compact 380px mode, broadcasts local whitebox events via onWhiteboxEvent, and preserves all original props', () => {
    const onWhiteboxEvent = vi.fn();
    const onGenUiAction = vi.fn();
    render(
      <AssistantChatWorkspace
        session={{
          id: 's1',
          title: '副驾规划',
          goalId: 'g1',
          updatedLabel: '刚刚',
          messages: [{ id: 'm1', role: 'assistant', content: '可以随时调参或拆解微步。', timestamp: '15:00' }],
        }}
        sessions={[{ id: 's1', title: '副驾规划', goalId: 'g1', updatedLabel: '刚刚', messages: [] }]}
        goals={[
          {
            id: 'g1',
            title: '八周 Python 实战',
            category: '学习',
            dueDate: '2027-02-28',
            weeklyCapacityMinutes: 300,
            sourceVersion: 'sv-7',
            completedTasks: 3,
            totalTasks: 7,
          },
        ]}
        attachedTask={null}
        userLabel="Tianhua"
        loading={false}
        replying={false}
        compact
        onSelectSession={vi.fn()}
        onNewSession={vi.fn()}
        onClearAttachedTask={vi.fn()}
        onSendMessage={vi.fn()}
        onConfirmInlineAction={vi.fn()}
        onRetryReply={vi.fn()}
        onOpenRoutePreview={vi.fn()}
        onWhiteboxEvent={onWhiteboxEvent}
        onGenUiAction={onGenUiAction}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: '5m 微步粉碎' }));
    expect(onWhiteboxEvent).toHaveBeenCalled();
    expect(onWhiteboxEvent.mock.calls.some((call) => call[0].name === 'goalroute.gen_ui_card')).toBe(true);
    expect(screen.getByText('5 分钟零阻力起步')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: '生成微步提案' }));
    expect(onGenUiAction).toHaveBeenCalledWith(
      expect.objectContaining({
        cardType: 'friction_break',
        action: 'create_micro_step_proposal',
      }),
    );
  });
});
