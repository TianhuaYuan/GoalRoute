import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useMediaQuery } from './useMediaQuery';

type Listener = () => void;

/**
 * 用「当前视口宽度」模拟 matchMedia：只解析本项目实际用到的 min-width / max-width。
 * 边界语义与 CSS 一致 —— max-width: Npx 在宽度恰好为 N 时成立，N+1 时不成立。
 */
function installMatchMedia(initialWidth: number) {
  let width = initialWidth;
  const listeners = new Set<Listener>();
  const evaluate = (query: string) => {
    const max = /max-width:\s*(\d+)px/.exec(query);
    const min = /min-width:\s*(\d+)px/.exec(query);
    if (max && width > Number(max[1])) return false;
    if (min && width < Number(min[1])) return false;
    return true;
  };
  window.matchMedia = vi.fn((query: string) => ({
    get matches() {
      return evaluate(query);
    },
    media: query,
    onchange: null,
    addEventListener: (_type: string, listener: Listener) => listeners.add(listener),
    removeEventListener: (_type: string, listener: Listener) => listeners.delete(listener),
    addListener: (listener: Listener) => listeners.add(listener),
    removeListener: (listener: Listener) => listeners.delete(listener),
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;

  return {
    setWidth(next: number) {
      width = next;
      for (const listener of listeners) listener();
    },
  };
}

const originalMatchMedia = window.matchMedia;

afterEach(() => {
  window.matchMedia = originalMatchMedia;
});

describe('useMediaQuery 断点边界', () => {
  it('(max-width: 767px) 在 767 成立、768 不成立，并随视口变化更新', () => {
    const media = installMatchMedia(767);
    const { result } = renderHook(() => useMediaQuery('(max-width: 767px)'));

    expect(result.current).toBe(true);
    act(() => media.setWidth(768));
    expect(result.current).toBe(false);
    act(() => media.setWidth(767));
    expect(result.current).toBe(true);
  });

  it('(max-width: 1023px) 在 768 成立、1024 不成立（平板档到 1023 为止）', () => {
    const media = installMatchMedia(768);
    const { result } = renderHook(() => useMediaQuery('(max-width: 1023px)'));

    expect(result.current).toBe(true);
    act(() => media.setWidth(1023));
    expect(result.current).toBe(true);
    act(() => media.setWidth(1024));
    expect(result.current).toBe(false);
  });

  it('无 matchMedia 的环境按桌面处理（返回 false）', () => {
    // @ts-expect-error 模拟 jsdom / 老浏览器
    delete window.matchMedia;
    const { result } = renderHook(() => useMediaQuery('(max-width: 767px)'));
    expect(result.current).toBe(false);
  });
});
