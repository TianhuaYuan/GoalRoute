import type { Transition } from 'motion/react';

/**
 * GoalRoute 2.0 Motion 14 Physics Presets (docs/research/16 §3.4)
 * Keep regular UI state transitions crisp (120ms-280ms) and respect prefers-reduced-motion.
 */
export const GR_SPRINGS = {
  snappy: { type: 'spring', stiffness: 520, damping: 36, mass: 0.8 },
  popover: { type: 'spring', stiffness: 460, damping: 34, mass: 0.9 },
  drawer: { type: 'spring', stiffness: 340, damping: 34, mass: 1.0 },
  spatial: { type: 'spring', stiffness: 280, damping: 28, mass: 1.0 },
  tactilePop: { type: 'spring', stiffness: 420, damping: 20, mass: 0.85 },
} as const satisfies Record<string, Transition>;

export const GR_REDUCED_FADE: Transition = {
  duration: 0.12,
  ease: [0.22, 1, 0.36, 1],
};

export const GR_DURATION = {
  instant: 0.08,
  fast: 0.15,
  base: 0.2,
  flow: 0.24,
  drawer: 0.3,
  reduced: 0.12,
} as const;

export const GR_EASE = {
  breath: [0.22, 1, 0.36, 1] as const,
  flow: [0.32, 0.72, 0, 1] as const,
  spring: [0.22, 1.18, 0.36, 1] as const,
} as const;
