import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { Segmented } from './segmented';

// motion 的 useReducedMotion 会读 matchMedia；jsdom 没有实现，补一个最小桩。
beforeAll(() => {
  if (typeof window.matchMedia !== 'function') {
    window.matchMedia = ((query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => false,
    })) as unknown as typeof window.matchMedia;
  }
});

afterEach(cleanup);

const OPTIONS = [
  { value: 'list', label: '列表' },
  { value: 'board', label: '看板' },
  { value: 'calendar', label: '日历' },
] as const;

function Wrap() {
  const [value, setValue] = useState<'list' | 'board' | 'calendar'>('list');
  return <Segmented value={value} options={[...OPTIONS]} onChange={setValue} ariaLabel="视图" />;
}

describe('Segmented 键盘契约', () => {
  it('只有选中项在 Tab 序列里（roving tabindex）', () => {
    render(<Wrap />);
    const tabs = screen.getAllByRole('tab');
    expect(tabs.map((tab) => tab.getAttribute('tabindex'))).toEqual(['0', '-1', '-1']);
    expect(tabs[0].getAttribute('aria-selected')).toBe('true');
  });

  it('→/← 在选项间移动并即时切换，跳过 disabled 之外的全部项', () => {
    render(<Wrap />);
    const [first] = screen.getAllByRole('tab');
    first.focus();
    fireEvent.keyDown(first, { key: 'ArrowRight' });

    const tabs = screen.getAllByRole('tab');
    expect(tabs[1].getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(tabs[1]);

    fireEvent.keyDown(tabs[1], { key: 'ArrowLeft' });
    expect(screen.getAllByRole('tab')[0].getAttribute('aria-selected')).toBe('true');
  });

  it('在末项按 → 回到首项，不越界', () => {
    render(<Wrap />);
    const last = screen.getAllByRole('tab')[2];
    last.focus();
    fireEvent.keyDown(last, { key: 'ArrowRight' });
    const tabs = screen.getAllByRole('tab');
    expect(tabs[0].getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(tabs[0]);
  });

  it('Home/End 跳到首项与末项', () => {
    render(<Wrap />);
    const first = screen.getAllByRole('tab')[0];
    first.focus();
    fireEvent.keyDown(first, { key: 'End' });
    expect(screen.getAllByRole('tab')[2].getAttribute('aria-selected')).toBe('true');

    fireEvent.keyDown(screen.getAllByRole('tab')[2], { key: 'Home' });
    expect(screen.getAllByRole('tab')[0].getAttribute('aria-selected')).toBe('true');
  });
});
