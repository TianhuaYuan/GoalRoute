import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { Button } from './button';

afterEach(cleanup);

describe('Button 焦点与按下态', () => {
  it('焦点环只用 focus-visible，和输入框同一套 2px 环 + 2px 间隙', () => {
    render(<Button>保存</Button>);
    const className = screen.getByRole('button', { name: '保存' }).className;
    expect(className).toContain('focus-visible:outline-2!');
    expect(className).toContain('focus-visible:outline-solid!');
    expect(className).toContain('focus-visible:outline-offset-2!');
    expect(className).toContain('focus-visible:outline-[var(--ring)]!');
    expect(className).not.toContain('shadow-[0_0_0_2px');
    expect(className).not.toMatch(/(^|\s)focus:/);
  });

  it('控件高度只有 28 / 32 / 40 三档', () => {
    const sizes = { xs: 'h-7', sm: 'h-7', default: 'h-8', lg: 'h-10' } as const;
    for (const [size, height] of Object.entries(sizes)) {
      const { unmount } = render(<Button size={size as keyof typeof sizes}>{size}</Button>);
      expect(screen.getByRole('button', { name: size }).className).toContain(height);
      unmount();
    }
  });

  it('五个变体都有 active 底色，按下不位移，过渡只走颜色 80ms', () => {
    const variants = ['default', 'destructive', 'outline', 'secondary', 'ghost'] as const;
    for (const variant of variants) {
      const { unmount } = render(<Button variant={variant}>{variant}</Button>);
      const className = screen.getByRole('button', { name: variant }).className;
      expect(className).not.toContain('translate-y');
      expect(className).toContain('transition-colors');
      expect(className).toContain('duration-[80ms]');
      expect(className).toMatch(/active:bg-/);
      unmount();
    }
  });

  it('destructive 深色底上改用前景色外环（蓝环对它不足 3:1）', () => {
    render(<Button variant="destructive">清空</Button>);
    const className = screen.getByRole('button', { name: '清空' }).className;
    expect(className).toContain('dark:focus-visible:outline-[var(--gr-ink)]!');
  });
});
