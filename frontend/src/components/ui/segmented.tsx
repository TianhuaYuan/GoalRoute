// 分线段切换：结构来自 shadcn/ui Tabs（MIT），滑块动效自行实现。
// motion 的 layoutId 让同一组选项之间的滑块连续移动，时长 200ms；
// prefers-reduced-motion 下不渲染滑块过渡，只保留选中态背景。
// 键盘契约按 WAI-ARIA tabs 惯例：只有选中项在 Tab 序列里（roving tabindex），
// ←/→ 在选项间移动并即时切换，Home/End 跳到首/末项。

import { useRef } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { cn } from '@/lib/utils';

export interface SegmentedOption<T extends string> {
  value: T;
  label: string;
}

interface SegmentedProps<T extends string> {
  value: T;
  options: SegmentedOption<T>[];
  onChange: (value: T) => void;
  ariaLabel?: string;
  className?: string;
  size?: 'sm' | 'md';
}

export function Segmented<T extends string>({
  value,
  options,
  onChange,
  ariaLabel,
  className,
  size = 'sm',
}: SegmentedProps<T>) {
  const reduce = useReducedMotion();
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const move = (from: number, delta: number) => {
    const next = (from + delta + options.length) % options.length;
    onChange(options[next].value);
    tabRefs.current[next]?.focus();
  };

  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      aria-orientation="horizontal"
      className={cn(
        'inline-flex items-center gap-0.5 rounded-control border border-[var(--gr-hairline)] bg-[var(--gr-surface)] p-0.5',
        className,
      )}
    >
      {options.map((option, index) => {
        const active = option.value === value;
        return (
          <button
            key={option.value}
            ref={(el) => {
              tabRefs.current[index] = el;
            }}
            type="button"
            role="tab"
            aria-selected={active}
            tabIndex={active ? 0 : -1}
            onClick={() => onChange(option.value)}
            onKeyDown={(event) => {
              if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
                event.preventDefault();
                move(index, 1);
              } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
                event.preventDefault();
                move(index, -1);
              } else if (event.key === 'Home') {
                event.preventDefault();
                onChange(options[0].value);
                tabRefs.current[0]?.focus();
              } else if (event.key === 'End') {
                event.preventDefault();
                const last = options.length - 1;
                onChange(options[last].value);
                tabRefs.current[last]?.focus();
              } else if (event.key === ' ' || event.key === 'Enter') {
                event.preventDefault();
                onChange(option.value);
              }
            }}
            className={cn(
              'gr-hit relative rounded-sm font-medium transition-colors duration-100',
              size === 'sm' ? 'h-7 px-2.5 text-[14px] leading-5' : 'h-8 px-3 text-[14px] leading-5',
              active ? 'text-foreground' : 'text-muted-foreground hover:text-foreground',
            )}
          >
            {active ? (
              <motion.span
                layoutId={`segment-${ariaLabel ?? 'default'}`}
                className="absolute inset-0 rounded-sm bg-[var(--gr-neutral-bg)]"
                transition={reduce ? { duration: 0 } : { duration: 0.2, ease: [0.2, 0, 0, 1] }}
              />
            ) : null}
            <span className="relative z-10">{option.label}</span>
          </button>
        );
      })}
    </div>
  );
}
