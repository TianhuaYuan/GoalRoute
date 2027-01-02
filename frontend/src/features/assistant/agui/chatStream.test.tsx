import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { BaseEvent } from '@ag-ui/core';

import {
  AssistantChatWorkspace,
  buildDemoWhiteboxSequence,
} from '../AssistantChatWorkspace';
import { ChatStreamView, MemoryRecallBadges, ThoughtChainCapsule } from './ChatStreamView';
import { chatReducer, initialState, type ChatItem, type ChatState } from './chatState';
import { streamReply } from './streamReply';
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
  it('toggles ghost ThoughtChainCapsule and hairline MemoryRecallBadges, hiding jargon by default and revealing telemetry in X-Ray mode', () => {
    delete document.documentElement.dataset.xray;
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

    const thoughtBtn = screen.getByTestId('thought-chain-trigger');
    expect(thoughtBtn.getAttribute('aria-expanded')).toBe('false');
    expect(thoughtBtn.textContent).toContain('已完成排期分析 · 50ms');
    // Default human mode hides technical jargon
    expect(thoughtBtn.textContent).not.toContain('CP-SAT');

    fireEvent.click(thoughtBtn);
    expect(thoughtBtn.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByText('读取当前计划')).toBeTruthy();
    expect(screen.getByText('测算时间排布')).toBeTruthy();
    expect(screen.getByText(/已完成任务保持只读/)).toBeTruthy();

    const memBtn = screen.getByRole('button', { name: /参考记忆/ });
    expect(memBtn.getAttribute('aria-expanded')).toBe('false');
    expect(memBtn.textContent).toContain('参考记忆 · 2 条');
    expect(memBtn.textContent).not.toContain('optimismRatio');

    fireEvent.click(memBtn);
    expect(memBtn.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByText('估算时长通常偏低 38%')).toBeTruthy();
    expect(screen.queryByText('mem-1')).toBeNull();

    // Turning on data-xray="true" reveals solver telemetry, critic dimensions, guardrail tiers & memoryId
    act(() => {
      document.documentElement.dataset.xray = 'true';
    });
    return vi.waitFor(() => {
      expect(screen.getByText(/CP-SAT 求解遥测/)).toBeTruthy();
      expect(screen.getByText(/\[L3\]/)).toBeTruthy();
      expect(screen.getByText('mem-1')).toBeTruthy();
      delete document.documentElement.dataset.xray;
    });
  });

  it('renders gen_ui_card inside ChatStreamView and forwards onGenUiAction', () => {
    const onGenUiAction = vi.fn();
    let state = initialState;
    for (const sample of SAMPLE_WHITEBOX_EVENTS) {
      state = chatReducer(state, { type: 'event', event: toWhiteboxBaseEvent(sample) });
    }
    render(<ChatStreamView state={state} onGenUiAction={onGenUiAction} />);
    expect(screen.getByTestId('thought-chain-trigger').textContent).toContain('已完成排期分析');
    expect(screen.getByText(/参考记忆/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '投射到路线图试算' }));
    expect(onGenUiAction).toHaveBeenCalledWith(
      expect.objectContaining({
        cardType: 'capacity_tune',
        action: 'project_to_roadmap',
      }),
    );
  });

  it('renders single-line 44px header, hides duplicate + 新对话 in compact mode, and preserves standalone header', () => {
    const { rerender } = render(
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
      />,
    );

    const compactHeader = screen.getByTestId('copilot-header');
    expect(compactHeader.className).toContain('h-11');
    expect(screen.queryByRole('button', { name: '新建规划对话' })).toBeNull();

    // Standalone mode keeps a single h-11 header with 1 "+ 新对话" button
    rerender(
      <AssistantChatWorkspace
        session={{ id: 's1', title: '副驾规划', goalId: 'g1', updatedLabel: '刚刚', messages: [] }}
        sessions={[{ id: 's1', title: '副驾规划', goalId: 'g1', updatedLabel: '刚刚', messages: [] }]}
        goals={[]}
        attachedTask={null}
        userLabel="Tianhua"
        loading={false}
        replying={false}
        compact={false}
        onSelectSession={vi.fn()}
        onNewSession={vi.fn()}
        onClearAttachedTask={vi.fn()}
        onSendMessage={vi.fn()}
        onConfirmInlineAction={vi.fn()}
        onRetryReply={vi.fn()}
        onOpenRoutePreview={vi.fn()}
      />,
    );
    expect(screen.getByTestId('copilot-header').className).toContain('h-11');
    expect(screen.getAllByRole('button', { name: '新建规划对话' })).toHaveLength(1);
    // Claude minimalist empty state with greeting and 3 starters
    expect(screen.getByText('你好，Tianhua')).toBeTruthy();
    expect(screen.getByText('从零定一个 8 周目标')).toBeTruthy();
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

    expect(screen.queryByRole('button', { name: '新建规划对话' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: '5 分钟起步' }));
    expect(onWhiteboxEvent).toHaveBeenCalled();
    expect(onWhiteboxEvent.mock.calls.some((call) => call[0].name === 'goalroute.gen_ui_card')).toBe(true);
    expect(screen.getByText('5 分钟起步拆解')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: '生成微步提案' }));
    expect(onGenUiAction).toHaveBeenCalledWith(
      expect.objectContaining({
        cardType: 'friction_break',
        action: 'create_micro_step_proposal',
      }),
    );
  });

  it('deduplicates gen_ui_card by cardType and never renders a second approval_diff when latest assistant message already has msg.actionCard', () => {
    const firstDiff: GoalRouteWhiteboxEvent = {
      name: 'goalroute.gen_ui_card',
      value: {
        cardType: 'approval_diff',
        title: '旧版排期确认',
        data: {
          proposalId: 'prop-old',
          diffs: [{ label: '每周时长', before: '300m', after: '330m', operation: 'UPDATE' }],
        },
      },
    };
    const latestDiff: GoalRouteWhiteboxEvent = {
      name: 'goalroute.gen_ui_card',
      value: {
        cardType: 'approval_diff',
        title: '新版排期确认',
        data: {
          proposalId: 'prop-new',
          diffs: [{ label: '每周时长', before: '300m', after: '360m', operation: 'UPDATE' }],
        },
      },
    };

    // Case 1: Two approval_diff events in one cycle -> strictly deduplicated to the latest 1 card
    const { rerender } = render(
      <AssistantChatWorkspace
        session={{
          id: 's1',
          title: '副驾规划',
          goalId: 'g1',
          updatedLabel: '刚刚',
          messages: [{ id: 'm1', role: 'assistant', content: '已为你起草方案。', timestamp: '15:00' }],
        }}
        sessions={[{ id: 's1', title: '副驾规划', goalId: 'g1', updatedLabel: '刚刚', messages: [] }]}
        goals={[]}
        attachedTask={null}
        userLabel="Tianhua"
        loading={false}
        replying={false}
        compact
        whiteboxEvents={[firstDiff, latestDiff]}
        onSelectSession={vi.fn()}
        onNewSession={vi.fn()}
        onClearAttachedTask={vi.fn()}
        onSendMessage={vi.fn()}
        onConfirmInlineAction={vi.fn()}
        onRetryReply={vi.fn()}
        onOpenRoutePreview={vi.fn()}
      />,
    );

    expect(screen.getAllByTestId('approval-diff-card')).toHaveLength(1);
    expect(screen.getByText('新版排期确认')).toBeTruthy();
    expect(screen.queryByText('旧版排期确认')).toBeNull();

    // Case 2: Latest assistant message ALREADY carries msg.actionCard -> approval_diff GenUiCard is suppressed
    rerender(
      <AssistantChatWorkspace
        session={{
          id: 's1',
          title: '副驾规划',
          goalId: 'g1',
          updatedLabel: '刚刚',
          messages: [
            { id: 'u1', role: 'user', content: '帮我重排本周任务', timestamp: '15:01' },
            {
              id: 'm2',
              role: 'assistant',
              content: '方案已准备好，请核对后保存。',
              timestamp: '15:01',
              actionCard: {
                id: 'act-plan-1',
                kind: 'plan_review',
                title: '待审调整方案 · rev 2',
                subtitle: '本周负载 270 / 300 分钟',
                targetId: 'prop-1',
                fields: [{ label: '容量检查', after: '270 / 300 分钟' }],
              },
            },
          ],
        }}
        sessions={[{ id: 's1', title: '副驾规划', goalId: 'g1', updatedLabel: '刚刚', messages: [] }]}
        goals={[]}
        attachedTask={null}
        userLabel="Tianhua"
        loading={false}
        replying={false}
        compact
        whiteboxEvents={[latestDiff]}
        onSelectSession={vi.fn()}
        onNewSession={vi.fn()}
        onClearAttachedTask={vi.fn()}
        onSendMessage={vi.fn()}
        onConfirmInlineAction={vi.fn()}
        onRetryReply={vi.fn()}
        onOpenRoutePreview={vi.fn()}
      />,
    );

    expect(screen.getAllByTestId('inline-action-approval-card')).toHaveLength(1);
    expect(screen.queryByTestId('approval-diff-card')).toBeNull();

    // Case 3: Parent echoes local events back into whiteboxEvents -> still strictly 1 card
    const echoed: GoalRouteWhiteboxEvent[] = [];
    rerender(
      <AssistantChatWorkspace
        session={{ id: 's2', title: '新对话', goalId: null, updatedLabel: '刚刚', messages: [] }}
        sessions={[{ id: 's2', title: '新对话', goalId: null, updatedLabel: '刚刚', messages: [] }]}
        goals={[]}
        attachedTask={null}
        userLabel="Tianhua"
        loading={false}
        replying={false}
        compact
        whiteboxEvents={echoed}
        onWhiteboxEvent={(ev) => echoed.push(ev)}
        onSelectSession={vi.fn()}
        onNewSession={vi.fn()}
        onClearAttachedTask={vi.fn()}
        onSendMessage={vi.fn()}
        onConfirmInlineAction={vi.fn()}
        onRetryReply={vi.fn()}
        onOpenRoutePreview={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: '5 分钟起步' }));
    rerender(
      <AssistantChatWorkspace
        session={{ id: 's2', title: '新对话', goalId: null, updatedLabel: '刚刚', messages: [] }}
        sessions={[{ id: 's2', title: '新对话', goalId: null, updatedLabel: '刚刚', messages: [] }]}
        goals={[]}
        attachedTask={null}
        userLabel="Tianhua"
        loading={false}
        replying={false}
        compact
        whiteboxEvents={[...echoed]}
        onWhiteboxEvent={(ev) => echoed.push(ev)}
        onSelectSession={vi.fn()}
        onNewSession={vi.fn()}
        onClearAttachedTask={vi.fn()}
        onSendMessage={vi.fn()}
        onConfirmInlineAction={vi.fn()}
        onRetryReply={vi.fn()}
        onOpenRoutePreview={vi.fn()}
      />,
    );
    expect(screen.getAllByRole('button', { name: '生成微步提案' })).toHaveLength(1);
  });

  it('never fabricates locked completed tasks or 1.38x optimism ratio for a 0-goal account', () => {
    const zeroApprovalSeq = buildDemoWhiteboxSequence('approval_diff', { goal: null, task: null });
    const zeroMemory = zeroApprovalSeq.find((e) => e.name === 'goalroute.memory_recall');
    expect(zeroMemory?.name === 'goalroute.memory_recall' && zeroMemory.value.optimismRatio).toBeUndefined();
    expect(zeroMemory?.name === 'goalroute.memory_recall' && zeroMemory.value.items).toEqual([]);

    const { container } = render(
      <AssistantChatWorkspace
        session={{ id: 's-empty', title: '新对话', goalId: null, updatedLabel: '刚刚', messages: [] }}
        sessions={[{ id: 's-empty', title: '新对话', goalId: null, updatedLabel: '刚刚', messages: [] }]}
        goals={[]}
        attachedTask={null}
        userLabel="新用户"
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
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: '排期微调' }));
    expect(container.textContent).toContain('暂无历史完成记录');
    expect(container.textContent).not.toContain('已锁定 1 项');
    expect(container.textContent).not.toContain('已保护 1 项');
    expect(container.textContent).not.toContain('已保护 3 项');
    expect(container.textContent).not.toContain('1.38');

    fireEvent.click(screen.getByRole('button', { name: '每周投入' }));
    expect(container.textContent).toContain('暂无历史完成记录');
    expect(container.textContent).not.toContain('1.38');
  });

  it('opens live AG-UI / A2UI JSON frame X-Ray drawer on documentElement.dataset.xray="true" and supports one-click copy', async () => {
    delete document.documentElement.dataset.xray;
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });

    render(
      <AssistantChatWorkspace
        session={{ id: 's-xray', title: '协议透视', goalId: 'g1', updatedLabel: '刚刚', messages: [] }}
        sessions={[{ id: 's-xray', title: '协议透视', goalId: 'g1', updatedLabel: '刚刚', messages: [] }]}
        goals={[
          {
            id: 'g1',
            title: '八周 Python 实战',
            category: '学习',
            dueDate: '2027-02-28',
            weeklyCapacityMinutes: 300,
            sourceVersion: 'sv-7',
            completedTasks: 2,
            totalTasks: 5,
          },
        ]}
        attachedTask={null}
        userLabel="Tianhua"
        loading={false}
        replying={false}
        compact
        whiteboxEvents={SAMPLE_WHITEBOX_EVENTS}
        onSelectSession={vi.fn()}
        onNewSession={vi.fn()}
        onClearAttachedTask={vi.fn()}
        onSendMessage={vi.fn()}
        onConfirmInlineAction={vi.fn()}
        onRetryReply={vi.fn()}
        onOpenRoutePreview={vi.fn()}
      />,
    );

    // Closed by default
    expect(screen.queryByTestId('copilot-xray-drawer')).toBeNull();

    // Flip documentElement.dataset.xray = 'true' (simulating ⇧X)
    act(() => {
      document.documentElement.dataset.xray = 'true';
    });

    await vi.waitFor(() => {
      expect(screen.getByTestId('copilot-xray-drawer')).toBeTruthy();
    });
    const drawer = screen.getByTestId('copilot-xray-drawer');
    expect(drawer.textContent).toContain('AG-UI');
    expect(drawer.textContent).toContain('A2UI');
    expect(drawer.textContent).toContain('goalroute.solver_telemetry');
    expect(drawer.textContent).toContain('goalroute.gen_ui_card');
    expect(drawer.textContent).toContain('CP-SAT=OPTIMAL (38ms)');

    fireEvent.click(screen.getByRole('button', { name: '复制 JSON' }));
    expect(writeText).toHaveBeenCalledTimes(1);
    expect(writeText.mock.calls[0][0]).toContain('goalroute.control_step');

    // Turning off dataset.xray collapses drawer
    act(() => {
      delete document.documentElement.dataset.xray;
    });
    await vi.waitFor(() => {
      expect(screen.queryByTestId('copilot-xray-drawer')).toBeNull();
    });

    // Manual header toggle also opens drawer
    fireEvent.click(screen.getByRole('button', { name: '切换协议透视' }));
    expect(screen.getByTestId('copilot-xray-drawer')).toBeTruthy();
  });

  it('isolates whitebox cards and protocol frames across drawer unmount/remount and session switches, and cleanly truncates compact session tabs', () => {
    delete document.documentElement.dataset.xray;
    const echoedByParent: GoalRouteWhiteboxEvent[] = [];
    const goal = {
      id: 'g1',
      title: '八周 Python 实战',
      category: '学习',
      dueDate: '2027-02-28',
      weeklyCapacityMinutes: 300,
      sourceVersion: 'sv-7',
      completedTasks: 2,
      totalTasks: 5,
    };

    const firstMount = render(
      <AssistantChatWorkspace
        session={{ id: 's1', title: '重排本周受阻的 Alembic 与并发测试任务', goalId: 'g1', updatedLabel: '刚刚', messages: [] }}
        sessions={[
          { id: 's1', title: '重排本周受阻的 Alembic 与并发测试任务', goalId: 'g1', updatedLabel: '刚刚', messages: [] },
          { id: 's2', title: '梳理毕业论文第 6 章实验数据', goalId: 'g1', updatedLabel: '昨天', messages: [] },
        ]}
        goals={[goal]}
        attachedTask={null}
        userLabel="Tianhua"
        loading={false}
        replying={false}
        compact
        whiteboxEvents={echoedByParent}
        onWhiteboxEvent={(ev) => echoedByParent.push(ev)}
        onSelectSession={vi.fn()}
        onNewSession={vi.fn()}
        onClearAttachedTask={vi.fn()}
        onSendMessage={vi.fn()}
        onConfirmInlineAction={vi.fn()}
        onRetryReply={vi.fn()}
        onOpenRoutePreview={vi.fn()}
      />,
    );

    // Compact session strip has right hairline separator and 104px tab truncation
    const strip = screen.getByTestId('copilot-session-strip');
    expect(strip.className).toContain('border-r');
    expect(strip.className).toContain('pr-2');
    const tabBtn = screen.getByRole('button', { name: '重排本周受阻的 Alembic 与并发测试任务' });
    expect(tabBtn.className).toContain('max-w-[104px]');
    expect(tabBtn.className).toContain('truncate');

    // Trigger friction_break in session s1 -> parent accumulates echoed local events
    fireEvent.click(screen.getByRole('button', { name: '5 分钟起步' }));
    expect(screen.getByText('5 分钟起步拆解')).toBeTruthy();
    expect(echoedByParent.length).toBeGreaterThan(0);

    // Simulate closing and reopening the right AI copilot split (unmount + remount) with a new session s-new,
    // while parent STILL holds all previously echoed local events + an external event from s1
    firstMount.unmount();
    const externalOldEvent: GoalRouteWhiteboxEvent = {
      name: 'goalroute.gen_ui_card',
      value: {
        cardType: 'capacity_tune',
        title: '上一会话遗留调参卡',
        data: { weeklyAvailableMinutes: 300 },
      },
    };
    const remount = render(
      <AssistantChatWorkspace
        session={{ id: 's1', title: '旧会话', goalId: 'g1', updatedLabel: '刚刚', messages: [] }}
        sessions={[{ id: 's1', title: '旧会话', goalId: 'g1', updatedLabel: '刚刚', messages: [] }]}
        goals={[goal]}
        attachedTask={null}
        userLabel="Tianhua"
        loading={false}
        replying={false}
        compact
        whiteboxEvents={[...echoedByParent, externalOldEvent]}
        onWhiteboxEvent={(ev) => echoedByParent.push(ev)}
        onSelectSession={vi.fn()}
        onNewSession={vi.fn()}
        onClearAttachedTask={vi.fn()}
        onSendMessage={vi.fn()}
        onConfirmInlineAction={vi.fn()}
        onRetryReply={vi.fn()}
        onOpenRoutePreview={vi.fn()}
      />,
    );

    // Echoed friction_break from before unmount must NOT leak back
    expect(screen.queryByText('5 分钟起步拆解')).toBeNull();
    // External event on s1 is visible until session switches
    expect(screen.getByText('上一会话遗留调参卡')).toBeTruthy();

    // Switching to brand-new session s-new isolates old external events completely
    remount.rerender(
      <AssistantChatWorkspace
        session={{ id: 's-new', title: '新对话', goalId: 'g1', updatedLabel: '刚刚', messages: [] }}
        sessions={[{ id: 's-new', title: '新对话', goalId: 'g1', updatedLabel: '刚刚', messages: [] }]}
        goals={[goal]}
        attachedTask={null}
        userLabel="Tianhua"
        loading={false}
        replying={false}
        compact
        whiteboxEvents={[...echoedByParent, externalOldEvent]}
        onWhiteboxEvent={(ev) => echoedByParent.push(ev)}
        onSelectSession={vi.fn()}
        onNewSession={vi.fn()}
        onClearAttachedTask={vi.fn()}
        onSendMessage={vi.fn()}
        onConfirmInlineAction={vi.fn()}
        onRetryReply={vi.fn()}
        onOpenRoutePreview={vi.fn()}
      />,
    );
    expect(screen.queryByText('上一会话遗留调参卡')).toBeNull();

    // Triggering 排期微调 on s-new renders ONLY 1 approval card and ONLY that single run's 11 frames
    fireEvent.click(screen.getByRole('button', { name: '排期微调' }));
    expect(screen.getAllByTestId('approval-diff-card')).toHaveLength(1);
    expect(screen.queryByText('5 分钟起步拆解')).toBeNull();
    expect(screen.queryByText('上一会话遗留调参卡')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: '切换协议透视' }));
    expect(screen.getByTestId('copilot-xray-drawer').textContent).toContain('11 frames');
  });
});

describe('streamReply live AG-UI WebSocket bridge', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('orders out-of-order/replayed 6 goalroute.* CUSTOM frames, filters foreign runIds, and drives onWhiteboxEvent + onStreamStateChange', async () => {
    const sockets: MockWs[] = [];
    class MockWs {
      url: string;
      onopen: (() => void) | null = null;
      onmessage: ((ev: { data: string }) => void) | null = null;
      onerror: (() => void) | null = null;
      onclose: (() => void) | null = null;
      sent: string[] = [];
      closed = false;
      constructor(url: string) {
        this.url = url;
        sockets.push(this);
      }
      send(data: string) {
        this.sent.push(data);
      }
      close() {
        this.closed = true;
      }
    }
    vi.stubGlobal('WebSocket', MockWs);

    const deltas: string[] = [];
    const whiteboxReceived: GoalRouteWhiteboxEvent[] = [];
    const states: ChatState[] = [];

    const promise = streamReply('sess-live', 'msg-u1', '帮我优化周排期', {
      onDelta: (d) => deltas.push(d),
      onWhiteboxEvent: (e) => whiteboxReceived.push(e),
      onStreamStateChange: (s) => states.push(s),
    });

    expect(sockets).toHaveLength(1);
    const ws = sockets[0];
    ws.onopen?.();
    expect(ws.sent).toHaveLength(1);
    const sentRun = JSON.parse(ws.sent[0]) as { action: string; payload: { runId: string; threadId: string } };
    expect(sentRun.action).toBe('ag_ui_run');
    const activeRunId = sentRun.payload.runId;

    const pushFrame = (seq: number | null | undefined, payload: BaseEvent) => {
      ws.onmessage?.({
        data: JSON.stringify({
          action: 'ag_ui_event',
          ...(seq !== undefined ? { seq } : {}),
          payload,
        }),
      });
    };

    // Initial MESSAGES_SNAPSHOT with seq: null (mirrors GoalRouteAgUiTopic.on_subscribe)
    pushFrame(null, {
      type: 'MESSAGES_SNAPSHOT',
      messages: [{ id: 'msg-u1', role: 'user', content: '帮我优化周排期' }],
    } as BaseEvent);

    // seq 1: RUN_STARTED
    pushFrame(1, { type: 'RUN_STARTED', threadId: 'sess-live', runId: activeRunId } as BaseEvent);
    expect(states.at(-1)?.running).toBe(true);

    // seq 3 arrives BEFORE seq 2 (out of order) without runId — must wait for seq 2
    pushFrame(3, toWhiteboxBaseEvent(SAMPLE_WHITEBOX_EVENTS[1])); // memory_recall
    expect(whiteboxReceived).toHaveLength(0);

    // seq 2 arrives (control_step, no runId) -> flushes seq 2 then seq 3 in order
    pushFrame(2, toWhiteboxBaseEvent(SAMPLE_WHITEBOX_EVENTS[0])); // control_step
    expect(whiteboxReceived.map((e) => e.name)).toEqual([
      'goalroute.control_step',
      'goalroute.memory_recall',
    ]);

    // Duplicate replay of seq 2 must be dropped
    pushFrame(2, toWhiteboxBaseEvent(SAMPLE_WHITEBOX_EVENTS[0]));
    expect(whiteboxReceived).toHaveLength(2);

    // Event stamped with a foreign runId must be ignored
    pushFrame(4, {
      ...toWhiteboxBaseEvent({
        name: 'goalroute.control_step',
        value: { stepKey: 'proposal_stage', label: '异会话噪音', status: 'blocked' },
      }),
      runId: 'foreign-run-id',
    } as BaseEvent);
    expect(whiteboxReceived).toHaveLength(2);

    // Assistant text delta + tool call lifecycle
    pushFrame(5, {
      type: 'TEXT_MESSAGE_CONTENT',
      messageId: 'msg-a1',
      delta: '已完成容量校准与红蓝审稿。',
      runId: activeRunId,
    } as BaseEvent);
    pushFrame(6, {
      type: 'TOOL_CALL_START',
      toolCallId: 'tc-1',
      toolCallName: 'prepare_plan_review',
      runId: activeRunId,
    } as BaseEvent);
    pushFrame(7, {
      type: 'TOOL_CALL_ARGS',
      toolCallId: 'tc-1',
      delta: '{"goalId":"g1"}',
      runId: activeRunId,
    } as BaseEvent);
    pushFrame(8, {
      type: 'TOOL_CALL_RESULT',
      toolCallId: 'tc-1',
      messageId: 'tc-res-1',
      content: '{"ok":true}',
      runId: activeRunId,
    } as BaseEvent);

    // Remaining 4 whitebox event types (mix of matching runId and omitted runId), out of order (10, 9, 12, 11)
    pushFrame(10, toWhiteboxBaseEvent(SAMPLE_WHITEBOX_EVENTS[3])); // critic_eval (no runId)
    pushFrame(9, { ...toWhiteboxBaseEvent(SAMPLE_WHITEBOX_EVENTS[2]), runId: activeRunId } as BaseEvent); // solver_telemetry (matching runId)
    pushFrame(12, toWhiteboxBaseEvent(SAMPLE_WHITEBOX_EVENTS[5])); // gen_ui_card (no runId)
    pushFrame(11, toWhiteboxBaseEvent(SAMPLE_WHITEBOX_EVENTS[4])); // guardrail_eval (no runId)

    // seq 13: RUN_FINISHED
    pushFrame(13, { type: 'RUN_FINISHED', threadId: 'sess-live', runId: activeRunId } as BaseEvent);

    const result = await promise;
    expect(result).toEqual({ outcome: 'finished' });
    expect(ws.closed).toBe(true);
    expect(deltas).toEqual(['已完成容量校准与红蓝审稿。']);
    expect(whiteboxReceived.map((e) => e.name)).toEqual([
      'goalroute.control_step',
      'goalroute.memory_recall',
      'goalroute.solver_telemetry',
      'goalroute.critic_eval',
      'goalroute.guardrail_eval',
      'goalroute.gen_ui_card',
    ]);

    const finalState = states.at(-1)!;
    expect(finalState.running).toBe(false);
    expect(finalState.controlSteps).toHaveLength(1);
    expect(finalState.controlSteps[0].stepKey).toBe('snapshot_read');
    expect(finalState.memoryRecalls).toHaveLength(1);
    expect(finalState.memoryRecalls[0].optimismRatio).toBe(1.38);
    expect(finalState.latestSolverTelemetry?.solverStatus).toBe('OPTIMAL');
    expect(finalState.latestCriticEval?.overallScore).toBe(88);
    expect(finalState.latestGuardrailEval?.overall).toBe('pass');
    expect(finalState.items.some((item) => item.kind === 'tool' && item.status === 'done')).toBe(true);
    expect(finalState.items.some((item) => item.kind === 'gen_ui_card' && item.cardType === 'capacity_tune')).toBe(true);
  });

  it('respects initialStreamState, surfaces RUN_ERROR into ChatState, and clears running on mid-run disconnect', async () => {
    const sockets: MockWs[] = [];
    class MockWs {
      onopen: (() => void) | null = null;
      onmessage: ((ev: { data: string }) => void) | null = null;
      onerror: (() => void) | null = null;
      onclose: (() => void) | null = null;
      send = vi.fn();
      close = vi.fn();
      constructor() {
        sockets.push(this);
      }
    }
    vi.stubGlobal('WebSocket', MockWs);

    const priorState = chatReducer(initialState, {
      type: 'event',
      event: toWhiteboxBaseEvent(SAMPLE_WHITEBOX_EVENTS[0]),
    });

    const statesRunErr: ChatState[] = [];
    const pErr = streamReply('sess-err', 'm1', '重试', {
      initialStreamState: priorState,
      onStreamStateChange: (s) => statesRunErr.push(s),
    });
    sockets[0].onmessage?.({
      data: JSON.stringify({
        action: 'ag_ui_event',
        seq: 1,
        payload: { type: 'RUN_ERROR', message: '目标数据已变化' },
      }),
    });
    expect(await pErr).toEqual({ outcome: 'run_error', error: '目标数据已变化' });
    expect(statesRunErr.at(-1)?.controlSteps).toHaveLength(1);
    expect(statesRunErr.at(-1)?.items.at(-1)).toMatchObject({ kind: 'error', detail: '目标数据已变化' });

    const statesDrop: ChatState[] = [];
    const pDrop = streamReply('sess-drop', 'm2', '测试断连', {
      onStreamStateChange: (s) => statesDrop.push(s),
    });
    sockets[1].onopen?.();
    const runId = (JSON.parse(sockets[1].send.mock.calls[0][0]) as { payload: { runId: string } }).payload.runId;
    sockets[1].onmessage?.({
      data: JSON.stringify({
        action: 'ag_ui_event',
        seq: 1,
        payload: { type: 'RUN_STARTED', threadId: 'sess-drop', runId },
      }),
    });
    expect(statesDrop.at(-1)?.running).toBe(true);
    sockets[1].onclose?.();
    expect(await pDrop).toEqual({ outcome: 'transport_error' });
    expect(statesDrop.at(-1)?.running).toBe(false);
  });
});
