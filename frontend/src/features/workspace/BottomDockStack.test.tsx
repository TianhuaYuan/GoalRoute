import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { BottomDockStack } from './BottomDockStack';

afterEach(() => {
  cleanup();
});

describe('BottomDockStack (P0-2 unified z-30 floating dock)', () => {
  it('renders nothing when neither FocusTimerPill nor DirectorBar is active', () => {
    const { container } = render(
      <BottomDockStack
        hasFocusTimer={false}
        hasDirectorBar={false}
        focusTimer={<div>计时胶囊</div>}
        directorBar={<div>导览条</div>}
      />,
    );
    expect(container.firstChild).toBeNull();
  });

  it('hosts FocusTimerPill and DirectorBar together at z-30 without overlap', () => {
    render(
      <BottomDockStack
        hasFocusTimer
        hasDirectorBar
        copilotOpen
        explicitCopilotOffset
        focusTimer={<aside aria-label="5 分钟零阻力呼吸倒计时">05:00 微步起步</aside>}
        directorBar={<aside aria-label="答辩导览控制条">答辩导览 01/06</aside>}
      />,
    );

    const dock = screen.getByTestId('bottom-dock-stack');
    expect(dock.className).toContain('z-30');
    expect(dock.className).not.toContain('z-50');
    expect(dock.className).toContain('lg:pr-[396px]');
    expect(dock.getAttribute('data-copilot-open')).toBe('true');
    expect(dock.getAttribute('data-dock-count')).toBe('2');
    expect(dock.getAttribute('data-dock-layout')).toBe('stacked-safe');

    const focusSlot = dock.querySelector('[data-dock-slot="focus-timer"]');
    const directorSlot = dock.querySelector('[data-dock-slot="director-bar"]');
    expect(focusSlot).not.toBeNull();
    expect(directorSlot).not.toBeNull();
    // Focus timer sits neatly above DirectorBar inside the stacked column
    expect(
      Boolean(focusSlot && directorSlot && focusSlot.compareDocumentPosition(directorSlot) & Node.DOCUMENT_POSITION_FOLLOWING),
    ).toBe(true);
  });

  it('renders single-slot layout cleanly when only one floating widget is active', () => {
    render(
      <BottomDockStack
        hasFocusTimer={false}
        hasDirectorBar
        copilotOpen={false}
        directorBar={<aside aria-label="答辩导览控制条">答辩导览</aside>}
      />,
    );

    const dock = screen.getByTestId('bottom-dock-stack');
    expect(dock.getAttribute('data-dock-count')).toBe('1');
    expect(dock.getAttribute('data-dock-layout')).toBe('single');
    expect(dock.querySelector('[data-dock-slot="focus-timer"]')).toBeNull();
    expect(dock.querySelector('[data-dock-slot="director-bar"]')).not.toBeNull();
  });
});
