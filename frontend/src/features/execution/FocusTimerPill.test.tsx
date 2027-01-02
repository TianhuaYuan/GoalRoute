import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FocusTimerPill, type FocusTimerSession } from './FocusTimerPill';

const SAMPLE_SESSION: FocusTimerSession = {
  taskId: 'task-2',
  taskTitle: '梳理 Alembic 迁移可逆性脚本并验证降级路径',
  stepTitle: '新建最小迁移校验脚本并打印当前 head 版本',
};

describe('FocusTimerPill', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      configurable: true,
      value: vi.fn().mockImplementation((query: string) => ({
        matches: false,
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    });
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it('renders nothing when session is null', () => {
    render(
      <FocusTimerPill
        session={null}
        onDismiss={vi.fn()}
        onCompleteAndLog={vi.fn()}
      />,
    );

    expect(screen.queryByRole('complementary', { name: '5 分钟零阻力呼吸倒计时' })).toBeNull();
  });

  it('counts down from 05:00 by default and supports pause/resume', () => {
    render(
      <FocusTimerPill
        session={SAMPLE_SESSION}
        onDismiss={vi.fn()}
        onCompleteAndLog={vi.fn()}
      />,
    );

    expect(screen.getByTestId('focus-timer-clock').textContent).toBe('05:00');
    expect(screen.getByText(SAMPLE_SESSION.stepTitle)).toBeTruthy();

    act(() => {
      vi.advanceTimersByTime(3000);
    });
    expect(screen.getByTestId('focus-timer-clock').textContent).toBe('04:57');

    // Pause freezes countdown
    fireEvent.click(screen.getByRole('button', { name: '暂停' }));
    act(() => {
      vi.advanceTimersByTime(5000);
    });
    expect(screen.getByTestId('focus-timer-clock').textContent).toBe('04:57');

    // Resume continues countdown
    fireEvent.click(screen.getByRole('button', { name: '继续' }));
    act(() => {
      vi.advanceTimersByTime(2000);
    });
    expect(screen.getByTestId('focus-timer-clock').textContent).toBe('04:55');
  });

  it('logs elapsed minutes (rounded up, minimum 1) and dismisses on complete', async () => {
    const onDismiss = vi.fn();
    const onCompleteAndLog = vi.fn().mockResolvedValue(undefined);

    render(
      <FocusTimerPill
        session={SAMPLE_SESSION}
        onDismiss={onDismiss}
        onCompleteAndLog={onCompleteAndLog}
      />,
    );

    // Advance 65 seconds -> ceil(65 / 60) = 2 minutes
    act(() => {
      vi.advanceTimersByTime(65_000);
    });
    expect(screen.getByTestId('focus-timer-clock').textContent).toBe('03:55');

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: '完成并记录' }));
    });

    expect(onCompleteAndLog).toHaveBeenCalledWith(
      'task-2',
      2,
      `微步专注：${SAMPLE_SESSION.stepTitle}`,
    );
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it('records at least 1 minute when completed immediately and handles full 5-minute completion', async () => {
    const onCompleteAndLog = vi.fn().mockResolvedValue(undefined);
    const onDismiss = vi.fn();

    const { rerender } = render(
      <FocusTimerPill
        session={{ ...SAMPLE_SESSION, durationSeconds: 300 }}
        onDismiss={onDismiss}
        onCompleteAndLog={onCompleteAndLog}
      />,
    );

    // Reach 00:00 after full 300 seconds
    act(() => {
      vi.advanceTimersByTime(300_000);
    });

    expect(screen.getByTestId('focus-timer-clock').textContent).toBe('00:00');
    expect(screen.getByRole('status').textContent).toContain('已完成 5 分钟起步');

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: '完成并记录' }));
    });
    expect(onCompleteAndLog).toHaveBeenCalledWith(
      'task-2',
      5,
      `微步专注：${SAMPLE_SESSION.stepTitle}`,
    );

    // Fresh session completed immediately logs minimum 1 minute
    onCompleteAndLog.mockClear();
    rerender(
      <FocusTimerPill
        session={{ ...SAMPLE_SESSION, stepTitle: '新建脚本', durationSeconds: 300 }}
        onDismiss={onDismiss}
        onCompleteAndLog={onCompleteAndLog}
      />,
    );
    expect(screen.getByTestId('focus-timer-clock').textContent).toBe('05:00');

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: '完成并记录' }));
    });
    expect(onCompleteAndLog).toHaveBeenCalledWith('task-2', 1, '微步专注：新建脚本');
  });

  it('dismisses without logging when close button is clicked', () => {
    const onDismiss = vi.fn();
    const onCompleteAndLog = vi.fn();

    render(
      <FocusTimerPill
        session={SAMPLE_SESSION}
        onDismiss={onDismiss}
        onCompleteAndLog={onCompleteAndLog}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: '关闭专注倒计时' }));
    expect(onDismiss).toHaveBeenCalledTimes(1);
    expect(onCompleteAndLog).not.toHaveBeenCalled();
  });
});
