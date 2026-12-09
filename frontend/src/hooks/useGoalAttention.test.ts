import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ATTENTION_REFRESH_EVENT, useGoalAttention } from './useGoalAttention';

const mocks = vi.hoisted(() => ({ observations: vi.fn() }));
vi.mock('../api/client', () => ({ getAssistantObservations: mocks.observations }));
afterEach(() => { cleanup(); vi.clearAllMocks(); vi.restoreAllMocks(); vi.useRealTimers(); });

describe('useGoalAttention', () => {
  it('读取当前账号的目标数量，主动刷新后清除失效提示', async () => {
    mocks.observations.mockResolvedValueOnce({ items: [{ goalId: 'g1' }, { goalId: 'g2' }] })
      .mockRejectedValueOnce(new Error('offline'));
    const { result } = renderHook(() => useGoalAttention(true, 'v1'));
    await waitFor(() => expect(result.current).toBe(2));
    act(() => window.dispatchEvent(new Event(ATTENTION_REFRESH_EVENT)));
    await waitFor(() => expect(result.current).toBeNull());
  });

  it('忽略较早返回的请求结果，并在停用后清除', async () => {
    let resolveFirst!: (value: unknown) => void;
    mocks.observations.mockImplementationOnce(() => new Promise(resolve => { resolveFirst = resolve; }))
      .mockResolvedValueOnce({ items: [{ goalId: 'new' }] });
    const { result, rerender } = renderHook(({ enabled }) => useGoalAttention(enabled, 'v1'), { initialProps: { enabled: true } });
    act(() => window.dispatchEvent(new Event(ATTENTION_REFRESH_EVENT)));
    await waitFor(() => expect(result.current).toBe(1));
    await act(async () => resolveFirst({ items: [{}, {}, {}] }));
    expect(result.current).toBe(1);
    rerender({ enabled: false });
    await waitFor(() => expect(result.current).toBeNull());
  });

  it('隐藏时不轮询，切回后立即刷新并在前台定时更新', async () => {
    vi.useFakeTimers();
    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    mocks.observations.mockResolvedValue({ items: [] });
    renderHook(() => useGoalAttention(true, 'v1'));
    await act(async () => { vi.advanceTimersByTime(5 * 60 * 1000); });
    expect(mocks.observations).not.toHaveBeenCalled();
    visibility.mockReturnValue('visible');
    await act(async () => { document.dispatchEvent(new Event('visibilitychange')); });
    expect(mocks.observations).toHaveBeenCalledTimes(1);
    await act(async () => { vi.advanceTimersByTime(5 * 60 * 1000); });
    expect(mocks.observations).toHaveBeenCalledTimes(2);
  });
});
