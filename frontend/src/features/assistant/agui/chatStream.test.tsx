import { act, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import type { BaseEvent } from '@ag-ui/core';

import { ChatStreamView } from './ChatStreamView';
import { chatReducer, initialState, type ChatItem } from './chatState';
import { createOrderer, frameToEvent } from './wsClient';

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
