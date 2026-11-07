import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DelayedSkeleton, SKELETON_DELAY_MS } from './DelayedSkeleton';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('DelayedSkeleton', () => {
  it('未满 300ms 不渲染，到点后才出现并带无障碍说明', () => {
    vi.useFakeTimers();
    render(<DelayedSkeleton active label="正在读取目标" />);

    act(() => {
      vi.advanceTimersByTime(SKELETON_DELAY_MS - 1);
    });
    expect(screen.queryByTestId('delayed-skeleton')).toBeNull();

    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(screen.getByRole('status').getAttribute('aria-label')).toBe('正在读取目标');
  });

  it('读取在 300ms 内结束时不残留骨架屏', () => {
    vi.useFakeTimers();
    const { rerender } = render(<DelayedSkeleton active label="正在读取目标" />);

    act(() => {
      vi.advanceTimersByTime(200);
    });
    rerender(<DelayedSkeleton active={false} label="正在读取目标" />);
    act(() => {
      vi.advanceTimersByTime(SKELETON_DELAY_MS + 200);
    });
    expect(screen.queryByTestId('delayed-skeleton')).toBeNull();
  });
});
