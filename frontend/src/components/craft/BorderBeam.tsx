import './craft.css';

import { useReducedMotion } from 'motion/react';
import type { CSSProperties } from 'react';
import { cn } from '@/lib/utils';

export interface CraftBorderBeamProps {
  size?: number;
  duration?: number;
  delay?: number;
  active?: boolean;
  tone?: 'neutral' | 'amber' | 'indigo';
  className?: string;
}

/**
 * Restrained 1px traveling filament along the parent card perimeter.
 * Uses CSS border-masking so the highlight strictly hugs the 1px border edge for any border-radius.
 * Degrades cleanly to a subtle static accent edge under prefers-reduced-motion.
 */
export function BorderBeam({
  size = 120,
  duration = 7,
  delay = 0,
  active = true,
  tone = 'neutral',
  className,
}: CraftBorderBeamProps) {
  const reduced = useReducedMotion();

  if (!active) {
    return null;
  }

  const arcDeg = Math.round(Math.min(110, Math.max(24, size * 0.45)));
  const safeDuration = Math.max(1.2, duration);
  const safeDelay = Math.max(0, delay);

  const beamStyle = {
    '--gr-craft-beam-arc': `${arcDeg}deg`,
    '--gr-craft-beam-duration': `${safeDuration}s`,
    '--gr-craft-beam-delay': `${safeDelay}s`,
  } as CSSProperties;

  return (
    <div
      aria-hidden="true"
      data-tone={tone}
      style={beamStyle}
      className={cn('gr-craft-beam', reduced && 'gr-craft-beam--static', className)}
    />
  );
}
