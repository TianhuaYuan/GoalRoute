import './craft.css';

import { motion, useReducedMotion } from 'motion/react';
import { useId, useRef, type KeyboardEvent, type ReactNode } from 'react';
import { cn } from '@/lib/utils';

export interface AnimatedTabItem<T extends string = string> {
  id: T;
  label: string;
  icon?: ReactNode;
  badge?: string;
}

export interface AnimatedTabsProps<T extends string = string> {
  items: readonly AnimatedTabItem<T>[];
  value: T;
  onChange: (value: T) => void;
  layoutId?: string;
  size?: 'sm' | 'md';
  className?: string;
  ariaLabel?: string;
}

/**
 * Motion 14 layoutId spring-animated segmented tabs.
 * Enforces >= 13px CJK readability, >= 4.5:1 WCAG contrast in dark & warm-ivory light modes,
 * WAI-ARIA tablist/tab keyboard navigation (ArrowLeft/ArrowRight/Home/End), and prefers-reduced-motion.
 */
export function AnimatedTabs<T extends string = string>({
  items,
  value,
  onChange,
  layoutId,
  size = 'md',
  className,
  ariaLabel,
}: AnimatedTabsProps<T>) {
  const reduced = useReducedMotion();
  const generatedId = useId();
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const indicatorLayoutId = layoutId ?? `gr-craft-tabs-${generatedId}`;

  const activeIndex = items.findIndex((item) => item.id === value);

  const moveFocus = (nextIndex: number) => {
    const target = items[nextIndex];
    if (!target) return;
    onChange(target.id);
    tabRefs.current[nextIndex]?.focus();
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    if (items.length === 0) return;

    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
      event.preventDefault();
      moveFocus((index + 1) % items.length);
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
      event.preventDefault();
      moveFocus((index - 1 + items.length) % items.length);
    } else if (event.key === 'Home') {
      event.preventDefault();
      moveFocus(0);
    } else if (event.key === 'End') {
      event.preventDefault();
      moveFocus(items.length - 1);
    }
  };

  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      aria-orientation="horizontal"
      className={cn(
        'gr-craft-tabs inline-flex max-w-full items-center gap-1 rounded-[10px] border border-[var(--gr-border)] bg-[var(--gr-craft-tabs-track)] p-1',
        className,
      )}
    >
      {items.map((item, index) => {
        const isActive = item.id === value;
        const isTabbable = isActive || (activeIndex === -1 && index === 0);

        return (
          <button
            key={item.id}
            ref={(el) => {
              tabRefs.current[index] = el;
            }}
            type="button"
            role="tab"
            aria-selected={isActive}
            tabIndex={isTabbable ? 0 : -1}
            onClick={() => onChange(item.id)}
            onKeyDown={(event) => handleKeyDown(event, index)}
            className={cn(
              'relative inline-flex shrink-0 cursor-pointer items-center justify-center rounded-[var(--gr-r-control)] font-medium whitespace-nowrap select-none',
              'transition-colors duration-150 ease-out',
              'outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-[var(--gr-accent)]',
              size === 'sm'
                ? 'h-8 gap-1.5 px-3 text-[13px] leading-[18px]'
                : 'h-9 gap-2 px-3.5 text-[14px] leading-[20px]',
              isActive
                ? 'text-[var(--gr-ink-1)]'
                : 'text-[var(--gr-ink-2)] hover:text-[var(--gr-ink-1)]',
            )}
          >
            {isActive ? (
              <motion.span
                layoutId={indicatorLayoutId}
                aria-hidden="true"
                transition={
                  reduced
                    ? { duration: 0 }
                    : { type: 'spring', stiffness: 480, damping: 36, mass: 0.85 }
                }
                style={{
                  backgroundColor: 'var(--gr-craft-tabs-pill-bg)',
                  borderColor: 'var(--gr-craft-tabs-pill-border)',
                  boxShadow: 'var(--gr-craft-tabs-pill-shadow)',
                }}
                className="pointer-events-none absolute inset-0 rounded-[var(--gr-r-control)] border"
              />
            ) : null}

            <span className="relative z-10 inline-flex items-center gap-1.5">
              {item.icon ? (
                <span className="inline-flex shrink-0 items-center justify-center" aria-hidden="true">
                  {item.icon}
                </span>
              ) : null}
              <span>{item.label}</span>
              {item.badge ? (
                <span
                  style={{
                    backgroundColor: isActive
                      ? 'var(--gr-craft-tabs-badge-active-bg)'
                      : 'var(--gr-craft-tabs-badge-idle-bg)',
                    color: isActive
                      ? 'var(--gr-craft-tabs-badge-active-fg)'
                      : 'var(--gr-craft-tabs-badge-idle-fg)',
                  }}
                  className="inline-flex items-center justify-center rounded-full px-1.5 text-[13px] leading-[18px] font-medium tabular-nums"
                >
                  {item.badge}
                </span>
              ) : null}
            </span>
          </button>
        );
      })}
    </div>
  );
}
