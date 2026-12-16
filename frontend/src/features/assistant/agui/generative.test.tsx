// 对 sseParser / PlanCard / GenerativeCards / approvalResume 的 vitest。四个文件的来源见各自文件头。
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { approvalRunInput, decideInterrupts, filterStaleDecisions, toDeferredToolResults, toResumeEntries } from './approvalResume';
import { InvestmentCompareChart, KpiBoard, MiniChart, POMODORO_MINUTES, PomodoroCard, toChartRows } from './GenerativeCards';
import { PlanCard, planProgress } from './PlanCard';
import { DataStreamTranslator, SseParser, isDataStreamEvent, readSseStream } from './sseParser';

const frame = (event: Record<string, unknown>) => `data: ${JSON.stringify(event)}\n\n`;

// Vitest runs without `globals`, so testing-library's automatic unmount is not registered.
afterEach(cleanup);

describe('SseParser (mattlgroff data stream format)', () => {
  it('parses complete frames and ignores comments and non-data fields', () => {
    const parser = new SseParser();
    const events = parser.push(
      [
        ': keep-alive',
        'id: 7',
        `retry: 1500`,
        frame({ type: 'text-start', id: 't1' }),
        frame({ type: 'text-delta', id: 't1', delta: '你好' }),
      ].join('\n') + '\n',
    );
    expect(events).toEqual([
      { type: 'text-start', id: 't1' },
      { type: 'text-delta', id: 't1', delta: '你好' },
    ]);
  });

  it('reassembles a frame split across chunks, with CRLF and multi-line data', () => {
    const parser = new SseParser();
    expect(parser.push('data: {"type":"tool-input-availa')).toEqual([]);
    expect(parser.push('ble","toolCallId":"c1","toolName":"sum_numbers","input":{"a":1}}\r')).toEqual([]);
    expect(parser.push('\n\r\n')).toEqual([
      { type: 'tool-input-available', toolCallId: 'c1', toolName: 'sum_numbers', input: { a: 1 } },
    ]);
    // Multi-line data is joined with a newline before JSON parsing.
    expect(
      parser.push('data: {"type":"tool-output-available",\r\ndata: "toolCallId":"c1","output":42}\r\n\r\n'),
    ).toEqual([{ type: 'tool-output-available', toolCallId: 'c1', output: 42 }]);
  });

  it('dispatches an unterminated last frame on flush and skips unknown or malformed frames', () => {
    const parser = new SseParser();
    expect(parser.push('data: not json\n\ndata: {"type":"finish"}\n\n')).toEqual([]);
    expect(parser.push('data: {"type":"text-end","id":"t1"}')).toEqual([]);
    expect(parser.flush()).toEqual([{ type: 'text-end', id: 't1' }]);
    expect(isDataStreamEvent({ type: 'text-delta', id: 't1' })).toBe(false);
    expect(isDataStreamEvent({ type: 'text-delta', id: 't1', delta: 'x' })).toBe(true);
  });

  it('reads a fetch body chunk by chunk', async () => {
    const encoder = new TextEncoder();
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(encoder.encode(frame({ type: 'text-start', id: 't1' }).slice(0, 12)));
        controller.enqueue(encoder.encode(frame({ type: 'text-start', id: 't1' }).slice(12)));
        controller.enqueue(encoder.encode(frame({ type: 'text-delta', id: 't1', delta: '15 + 27' })));
        controller.close();
      },
    });
    const events = [];
    for await (const event of readSseStream(body)) events.push(event);
    expect(events).toEqual([
      { type: 'text-start', id: 't1' },
      { type: 'text-delta', id: 't1', delta: '15 + 27' },
    ]);
  });

  it('translates upstream events into AG-UI events with run boundaries', () => {
    const translator = new DataStreamTranslator({ threadId: 'thread-1', runId: 'run-1' });
    expect(translator.push({ type: 'text-start', id: 't1' }).map((event) => event.type)).toEqual(['RUN_STARTED', 'TEXT_MESSAGE_START']);
    expect(translator.push({ type: 'tool-input-available', toolCallId: 'c1', toolName: 'sum_numbers', input: { a: 1 } })).toEqual([
      { type: 'TOOL_CALL_START', threadId: 'thread-1', runId: 'run-1', toolCallId: 'c1', toolCallName: 'sum_numbers' },
      { type: 'TOOL_CALL_ARGS', threadId: 'thread-1', runId: 'run-1', toolCallId: 'c1', delta: '{"a":1}' },
      { type: 'TOOL_CALL_END', threadId: 'thread-1', runId: 'run-1', toolCallId: 'c1' },
    ]);
    expect(translator.push({ type: 'tool-output-available', toolCallId: 'c1', output: '42' })).toEqual([
      { type: 'TOOL_CALL_RESULT', threadId: 'thread-1', runId: 'run-1', toolCallId: 'c1', messageId: 'c1-result', content: '42', role: 'tool' },
    ]);
    expect(translator.finish()).toEqual([{ type: 'RUN_FINISHED', threadId: 'thread-1', runId: 'run-1', outcome: { type: 'success' } }]);
    expect(new DataStreamTranslator({ threadId: 't', runId: 'r' }).finish()).toEqual([]);
  });
});

describe('PlanCard (mastra-hitl plan approval structure)', () => {
  const steps = [
    { id: 's1', text: '整理第三章笔记', status: 'pending' as const },
    { id: 's2', text: '做一套真题', status: 'pending' as const },
  ];

  it('edits, adds and removes steps before approving', () => {
    const onApprove = vi.fn();
    render(<PlanCard steps={steps} phase="editing" onApprove={onApprove} onReject={vi.fn()} />);
    fireEvent.change(screen.getByRole('textbox', { name: '步骤 1' }), { target: { value: '整理第四章笔记' } });
    const draft = screen.getByRole('textbox', { name: '新步骤' });
    fireEvent.change(draft, { target: { value: '复盘错题' } });
    fireEvent.keyDown(draft, { key: 'Enter' });
    expect(screen.getByRole('textbox', { name: '步骤 3' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '删除步骤 2' }));
    expect(screen.queryByRole('textbox', { name: '步骤 3' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '批准并继续' }));
    expect(onApprove).toHaveBeenCalledWith([
      { id: 's1', text: '整理第四章笔记', status: 'pending' },
      { id: expect.stringMatching(/^step-/), text: '复盘错题', status: 'pending' },
    ]);
  });

  it('gates approval on a non-empty plan and reports rejection', () => {
    const onApprove = vi.fn();
    const onReject = vi.fn();
    const { rerender } = render(<PlanCard steps={[]} phase="editing" onApprove={onApprove} onReject={onReject} />);
    expect((screen.getByRole('button', { name: '批准并继续' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: '批准并继续' }));
    expect(onApprove).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: '拒绝' }));
    expect(onReject).toHaveBeenCalledTimes(1);
    rerender(<PlanCard steps={steps} phase="rejected" onApprove={onApprove} onReject={onReject} />);
    expect(screen.getByText('已拒绝')).toBeTruthy();
    expect(screen.getByText('计划已拒绝，助手会调整下一步。')).toBeTruthy();
    expect(screen.queryByRole('button', { name: '批准并继续' })).toBeNull();
  });

  it('tracks execution after approval with a status label per step', () => {
    const running = [
      { id: 's1', text: '整理第三章笔记', status: 'done' as const },
      { id: 's2', text: '做一套真题', status: 'running' as const },
    ];
    render(<PlanCard steps={running} phase="approved" onApprove={vi.fn()} onReject={vi.fn()} />);
    expect(screen.getByText('已批准 · 完成 1/2')).toBeTruthy();
    expect(screen.getAllByText('执行中')).toHaveLength(1);
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(planProgress(running)).toEqual({ done: 1, total: 2 });
    expect(planProgress([])).toEqual({ done: 0, total: 0 });
  });
});

const chart = vi.hoisted(() => ({
  init: vi.fn(),
  setOption: vi.fn(),
  resize: vi.fn(),
  dispose: vi.fn(),
}));

vi.mock('echarts', () => ({
  // vitest `restoreMocks` runs between tests and would wipe a `mockReturnValue`, so the
  // instance is built inside the mock and its `setOption` forwards to one shared spy.
  init: (element: HTMLElement) => {
    chart.init(element);
    return { setOption: chart.setOption, resize: chart.resize, dispose: chart.dispose };
  },
}));

describe('GenerativeCards (LeAgent KpiBoard / MetricCard / Chart structure)', () => {
  beforeEach(() => {
    chart.init.mockClear();
    chart.setOption.mockClear();
  });

  it('renders a KPI board from metric props', () => {
    render(
      <KpiBoard
        metrics={[
          { title: '本周专注', value: '6h 40m', delta: '+12%', trend: 'up', period: '本周' },
          { title: '已完成任务', value: '14', trend: 'flat' },
        ]}
      />,
    );
    const board = screen.getByRole('group', { name: '指标看板' });
    expect(board.textContent).toContain('6h 40m');
    expect(board.textContent).toContain('14');
    expect(screen.getByText('上升').className).toContain('sr-only');
  });

  it('builds chart rows and feeds echarts one option per chart', () => {
    expect(toChartRows(['一', '二', '三'], [{ name: '计划', values: [30, 45] }])).toEqual([
      { name: '一', s0: 30 },
      { name: '二', s0: 45 },
      { name: '三', s0: 0 },
    ]);
    render(<MiniChart title="专注趋势" categories={['一', '二']} series={[{ name: '分钟', values: [30, 45] }]} />);
    expect(chart.init).toHaveBeenCalledTimes(1);
    const option = chart.setOption.mock.calls[0]![0] as { series: { type: string; data: number[] }[]; xAxis: { data: string[] } };
    expect(option.series).toEqual([expect.objectContaining({ type: 'line', data: [30, 45] })]);
    expect(option.xAxis.data).toEqual(['一', '二']);
    expect(screen.getByRole('table', { name: '专注趋势' }).textContent).toContain('45');
  });

  it('compares planned and actual investment as two bar series', () => {
    render(<InvestmentCompareChart categories={['周一', '周二']} planned={[60, 90]} actual={[45, 90]} />);
    const option = chart.setOption.mock.calls[0]![0] as { series: { type: string; name: string }[] };
    expect(option.series).toEqual([
      expect.objectContaining({ type: 'bar', name: '计划' }),
      expect.objectContaining({ type: 'bar', name: '实际' }),
    ]);
  });

  it('shows an empty state instead of initialising a chart', () => {
    render(<MiniChart categories={[]} series={[]} />);
    expect(screen.getByText('暂无图表数据')).toBeTruthy();
    expect(chart.init).not.toHaveBeenCalled();
  });

  describe('PomodoroCard', () => {
    beforeEach(() => {
      vi.useFakeTimers();
      vi.setSystemTime(0);
    });
    afterEach(() => {
      vi.useRealTimers();
    });

    it('counts down from 25 minutes and calls onComplete exactly once at the end', () => {
      const onComplete = vi.fn();
      render(<PomodoroCard onComplete={onComplete} />);
      expect(screen.getByRole('timer').textContent).toBe('25:00');
      fireEvent.click(screen.getByRole('button', { name: '开始计时' }));
      act(() => vi.advanceTimersByTime(1000 * 60));
      expect(screen.getByRole('timer').textContent).toBe('24:00');
      expect(screen.getByRole('progressbar', { name: '本轮进度' }).getAttribute('aria-valuenow')).toBe('4');
      act(() => vi.advanceTimersByTime(1000 * 60 * (POMODORO_MINUTES - 1)));
      expect(screen.getByRole('timer').textContent).toBe('00:00');
      expect(onComplete).toHaveBeenCalledTimes(1);
      // The interval is cleared when the round ends: no second callback.
      act(() => vi.advanceTimersByTime(5000));
      expect(onComplete).toHaveBeenCalledTimes(1);
      expect(screen.getByRole('status').textContent).toBe('本轮计时已结束');
      fireEvent.click(screen.getByRole('button', { name: '开始计时' }));
      expect(screen.getByRole('timer').textContent).toBe('25:00');
    });

    it('pauses, resumes and resets without completing', () => {
      const onComplete = vi.fn();
      render(<PomodoroCard minutes={1} onComplete={onComplete} />);
      fireEvent.click(screen.getByRole('button', { name: '开始计时' }));
      act(() => vi.advanceTimersByTime(20_000));
      fireEvent.click(screen.getByRole('button', { name: '暂停计时' }));
      act(() => vi.advanceTimersByTime(30_000));
      expect(screen.getByRole('timer').textContent).toBe('00:40');
      fireEvent.click(screen.getByRole('button', { name: '开始计时' }));
      act(() => vi.advanceTimersByTime(39_000));
      expect(screen.getByRole('timer').textContent).toBe('00:01');
      fireEvent.click(screen.getByRole('button', { name: '重置计时' }));
      expect(screen.getByRole('timer').textContent).toBe('01:00');
      act(() => vi.advanceTimersByTime(120_000));
      expect(onComplete).not.toHaveBeenCalled();
    });
  });
});

describe('approvalResume (pydantic-ai #3274, AG-UI resume)', () => {
  const interrupts = [
    { id: 'int-1', reason: 'tool-approval', toolCallId: 'call-1', message: 'delete_task' },
    { id: 'int-2', reason: 'tool-approval', toolCallId: 'call-2', message: 'update_task' },
  ];

  it('turns allow into a resolved entry with approved: true', () => {
    expect(toResumeEntries([{ interruptId: 'int-1', approved: true, toolCallId: 'call-1', editedArgs: { task_id: 7 } }])).toEqual([
      { interruptId: 'int-1', status: 'resolved', payload: { approved: true, editedArgs: { task_id: 7 } } },
    ]);
  });

  it('turns deny into approved: false with the reason kept, and drops edits', () => {
    expect(toResumeEntries([{ interruptId: 'int-1', approved: false, editedArgs: { task_id: 8 }, reason: ' 先备份 ' }])).toEqual([
      { interruptId: 'int-1', status: 'resolved', payload: { approved: false, reason: '先备份' } },
    ]);
    expect(toResumeEntries([{ interruptId: 'int-1', approved: false }])).toEqual([
      { interruptId: 'int-1', status: 'resolved', payload: { approved: false } },
    ]);
  });

  it('answers every interrupt at once and builds a DeferredToolResults for the backend', () => {
    const allow = decideInterrupts(interrupts, true);
    expect(allow.map((decision) => decision.interruptId)).toEqual(['int-1', 'int-2']);
    expect(toDeferredToolResults(allow)).toEqual({ approvals: { 'call-1': true, 'call-2': true }, calls: {} });
    const deny = decideInterrupts(interrupts, false, '今天不改');
    expect(toDeferredToolResults(deny)).toEqual({
      approvals: {
        'call-1': { kind: 'tool-denied', message: '今天不改' },
        'call-2': { kind: 'tool-denied', message: '今天不改' },
      },
      calls: {},
    });
    expect(toDeferredToolResults([{ interruptId: 'int-1', approved: false }])).toEqual({
      approvals: {},
      calls: {},
    });
  });

  it('drops decisions whose interrupt or tool call no longer matches', () => {
    const decisions = [
      { interruptId: 'int-1', approved: true, toolCallId: 'call-1' },
      { interruptId: 'int-2', approved: true, toolCallId: 'call-old' },
      { interruptId: 'int-gone', approved: false },
      { interruptId: 'int-2', approved: true },
    ];
    expect(filterStaleDecisions(decisions, interrupts)).toEqual([
      { interruptId: 'int-1', approved: true, toolCallId: 'call-1' },
      { interruptId: 'int-2', approved: true },
    ]);
  });

  it('produces the runAgent input', () => {
    expect(approvalRunInput(decideInterrupts(interrupts.slice(0, 1), true), { forwardedProps: { source: 'card' } })).toEqual({
      forwardedProps: { source: 'card' },
      resume: [{ interruptId: 'int-1', status: 'resolved', payload: { approved: true } }],
    });
    expect(approvalRunInput([])).toEqual({});
  });
});
