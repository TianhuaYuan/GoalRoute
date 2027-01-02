import './craft.css';

import {
  motion,
  useMotionTemplate,
  useMotionValue,
  useReducedMotion,
  useSpring,
} from 'motion/react';
import { useCallback, useState, type MouseEvent, type ReactNode } from 'react';
import { cn } from '@/lib/utils';

export interface CraftSpotlightCardProps {
  children: ReactNode;
  className?: string;
  innerClassName?: string;
  active?: boolean;
  spotlightSize?: number;
  onMouseEnter?: () => void;
  onMouseLeave?: () => void;
  onClick?: () => void;
  'data-testid'?: string;
}

/**
 * Single-layer architectural spotlight card with a restrained 1px cursor-tracking highlight rim.
 * Zero nested double-rounded boxes, zero cheap neon bloom.
 * Adapts to Midnight Atelier (dark) and Editorial Warm Ivory (light) and respects prefers-reduced-motion.
 */
export function SpotlightCard({
  children,
  className,
  innerClassName,
  active = false,
  spotlightSize = 260,
  onMouseEnter,
  onMouseLeave,
  onClick,
  'data-testid': dataTestId,
}: CraftSpotlightCardProps) {
  const reduced = useReducedMotion();
  const [hovered, setHovered] = useState(false);

  const safeSpotSize = Math.max(120, Math.round(spotlightSize));
  const washSpotSize = Math.round(safeSpotSize * 1.25);

  const mouseX = useMotionValue(-safeSpotSize);
  const mouseY = useMotionValue(-safeSpotSize);

  const springX = useSpring(mouseX, { stiffness: 320, damping: 32, mass: 0.55 });
  const springY = useSpring(mouseY, { stiffness: 320, damping: 32, mass: 0.55 });

  const rimBackground = useMotionTemplate`radial-gradient(${safeSpotSize}px circle at ${springX}px ${springY}px, var(--gr-craft-spot-rim-peak), var(--gr-craft-spot-rim-mid) 44%, transparent 72%)`;
  const washBackground = useMotionTemplate`radial-gradient(${washSpotSize}px circle at ${springX}px ${springY}px, var(--gr-craft-spot-wash), transparent 72%)`;

  const handleMouseMove = useCallback(
    (event: MouseEvent<HTMLDivElement>) => {
      if (reduced) return;
      const rect = event.currentTarget.getBoundingClientRect();
      mouseX.set(event.clientX - rect.left);
      mouseY.set(event.clientY - rect.top);
    },
    [mouseX, mouseY, reduced],
  );

  const handleMouseEnter = useCallback(
    (event: MouseEvent<HTMLDivElement>) => {
      if (!reduced) {
        const rect = event.currentTarget.getBoundingClientRect();
        mouseX.set(event.clientX - rect.left);
        mouseY.set(event.clientY - rect.top);
      }
      setHovered(true);
      onMouseEnter?.();
    },
    [mouseX, mouseY, onMouseEnter, reduced],
  );

  const handleMouseLeave = useCallback(() => {
    setHovered(false);
    onMouseLeave?.();
  }, [onMouseLeave]);

  return (
    <div
      data-testid={dataTestId}
      data-active={active ? 'true' : undefined}
      onMouseMove={handleMouseMove}
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
      onClick={onClick}
      className={cn('gr-craft-spotlight', onClick && 'cursor-pointer', className)}
    >
      {active ? <div aria-hidden="true" className="gr-craft-spotlight-active-sheen" /> : null}

      {!reduced ? (
        <>
          <motion.div
            aria-hidden="true"
            className={cn('gr-craft-spotlight-wash', hovered ? 'opacity-100' : 'opacity-0')}
            style={{ background: washBackground }}
          />
          <motion.div
            aria-hidden="true"
            className={cn('gr-craft-spotlight-rim', hovered ? 'opacity-100' : 'opacity-0')}
            style={{ background: rimBackground }}
          />
        </>
      ) : null}

      {innerClassName ? <div className={innerClassName}>{children}</div> : children}
    </div>
  );
}
