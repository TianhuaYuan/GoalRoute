import { animate, useInView, useMotionValue, useReducedMotion } from 'motion/react';
import { useEffect, useMemo, useRef } from 'react';
import { cn } from '@/lib/utils';

export interface CraftNumberTickerProps {
  value: number;
  startValue?: number;
  decimals?: number;
  prefix?: string;
  suffix?: string;
  className?: string;
}

function formatTickerNumber(raw: number, decimals: number): string {
  const safeDecimals = Math.max(0, Math.min(6, Math.floor(decimals)));
  const factor = 10 ** safeDecimals;
  const rounded = Math.round(raw * factor) / factor;
  const normalized = Object.is(rounded, -0) ? 0 : rounded;
  return new Intl.NumberFormat('en-US', {
    minimumFractionDigits: safeDecimals,
    maximumFractionDigits: safeDecimals,
  }).format(normalized);
}

function isImmediateRenderEnv(): boolean {
  if (typeof window === 'undefined') return true;
  if (typeof IntersectionObserver === 'undefined') return true;
  if (typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent)) return true;
  return false;
}

/**
 * Motion 14 kinetic tabular numeric ticker.
 * Renders a readable value immediately on mount, settles to the final target instantaneously
 * in jsdom tests or when prefers-reduced-motion is active, and smoothly finishes within 340ms on viewport entry.
 */
export function NumberTicker({
  value,
  startValue = 0,
  decimals = 0,
  prefix = '',
  suffix = '',
  className,
}: CraftNumberTickerProps) {
  const reduced = useReducedMotion();
  const safeValue = Number.isFinite(value) ? value : 0;
  const safeStart = Number.isFinite(startValue) ? startValue : 0;
  const safeDecimals = Math.max(0, Math.min(6, Math.floor(decimals)));
  const immediate = Boolean(reduced) || isImmediateRenderEnv() || safeValue === safeStart;

  const containerRef = useRef<HTMLSpanElement | null>(null);
  const numberRef = useRef<HTMLSpanElement | null>(null);
  const isInView = useInView(containerRef, { once: true, amount: 'some' });

  const motionValue = useMotionValue(immediate ? safeValue : safeStart);

  const formattedTarget = useMemo(
    () => formatTickerNumber(safeValue, safeDecimals),
    [safeValue, safeDecimals],
  );

  const snapThreshold = useMemo(() => {
    const decimalFloor = 0.45 * 10 ** -safeDecimals;
    const spanSnap = Math.abs(safeValue - safeStart) * 0.015;
    return Math.max(decimalFloor, spanSnap);
  }, [safeDecimals, safeStart, safeValue]);

  useEffect(() => {
    if (immediate) {
      motionValue.jump(safeValue);
      if (numberRef.current) {
        numberRef.current.textContent = formattedTarget;
      }
      return;
    }

    if (!isInView) {
      return;
    }

    const controls = animate(motionValue, safeValue, {
      duration: 0.34,
      ease: [0.22, 1, 0.36, 1],
      onUpdate: (latest) => {
        if (!numberRef.current) return;
        if (Math.abs(latest - safeValue) <= snapThreshold) {
          numberRef.current.textContent = formattedTarget;
          return;
        }
        numberRef.current.textContent = formatTickerNumber(latest, safeDecimals);
      },
      onComplete: () => {
        if (numberRef.current) {
          numberRef.current.textContent = formattedTarget;
        }
      },
    });

    return () => {
      controls.stop();
    };
  }, [formattedTarget, immediate, isInView, motionValue, safeDecimals, safeValue, snapThreshold]);

  const initialDisplay = immediate
    ? formattedTarget
    : formatTickerNumber(safeStart, safeDecimals);

  return (
    <span
      ref={containerRef}
      data-value={safeValue}
      aria-label={`${prefix}${formattedTarget}${suffix}`}
      className={cn('inline-flex items-baseline tabular-nums', className)}
    >
      {prefix ? <span className="shrink-0">{prefix}</span> : null}
      <span ref={numberRef}>{initialDisplay}</span>
      {suffix ? <span className="shrink-0">{suffix}</span> : null}
    </span>
  );
}
