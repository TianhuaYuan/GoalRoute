import '../craft/craft.css';

import { useId } from 'react';
import { cn } from '@/lib/utils';

export interface GoalRouteLogoProps {
  size?: number;
  showWordmark?: boolean;
  variant?: 'mark' | 'lockup';
  tagline?: string;
  className?: string;
}

/**
 * GoalRoute 4.0 handcrafted geometric brand mark & lockup.
 * Three converging Bezier trajectories sweeping smoothly into a razor-sharp four-point Polaris star.
 * Supports dual themes (Midnight Atelier / Editorial Warm Ivory) via scoped CSS variables
 * and isolates all SVG <defs> IDs with React useId().
 */
export function GoalRouteLogo({
  size = 32,
  showWordmark,
  variant = 'mark',
  tagline,
  className,
}: GoalRouteLogoProps) {
  const rawId = useId();
  const uid = `gr-logo-${rawId.replace(/[^a-zA-Z0-9_-]/g, '')}`;

  const resolvedSize = Math.max(16, Math.round(size));
  const renderWordmark = showWordmark ?? variant === 'lockup';
  const wordmarkFontSize = Math.max(15, Math.min(28, Math.round(resolvedSize * 0.56)));

  const bgId = `${uid}-bg`;
  const rimId = `${uid}-rim`;
  const bevelId = `${uid}-bevel`;
  const route1Id = `${uid}-route-1`;
  const route2Id = `${uid}-route-2`;
  const route3Id = `${uid}-route-3`;
  const haloId = `${uid}-halo`;
  const starId = `${uid}-star`;

  return (
    <span
      className={cn(
        'gr-brand-logo inline-flex shrink-0 items-center select-none',
        renderWordmark && (tagline ? 'gap-3' : 'gap-2.5'),
        className,
      )}
    >
      <span
        className="gr-brand-logo-mark"
        style={{ width: resolvedSize, height: resolvedSize }}
      >
        <svg
          width={resolvedSize}
          height={resolvedSize}
          viewBox="0 0 48 48"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          role={renderWordmark ? undefined : 'img'}
          aria-label={renderWordmark ? undefined : 'GoalRoute'}
          aria-hidden={renderWordmark ? true : undefined}
          className="block size-full"
        >
          <defs>
            <linearGradient id={bgId} x1="8" y1="2" x2="42" y2="46" gradientUnits="userSpaceOnUse">
              <stop offset="0%" style={{ stopColor: 'var(--gr-brand-logo-bg-top)' }} />
              <stop offset="100%" style={{ stopColor: 'var(--gr-brand-logo-bg-bottom)' }} />
            </linearGradient>

            <linearGradient id={rimId} x1="44" y1="4" x2="6" y2="44" gradientUnits="userSpaceOnUse">
              <stop offset="0%" style={{ stopColor: 'var(--gr-brand-logo-rim-bright)' }} />
              <stop offset="48%" style={{ stopColor: 'var(--gr-brand-logo-rim-mid)' }} />
              <stop offset="100%" style={{ stopColor: 'var(--gr-brand-logo-rim-dim)' }} />
            </linearGradient>

            <linearGradient id={bevelId} x1="24" y1="2" x2="24" y2="46" gradientUnits="userSpaceOnUse">
              <stop offset="0%" style={{ stopColor: 'var(--gr-brand-logo-bevel-top)' }} />
              <stop offset="100%" style={{ stopColor: 'var(--gr-brand-logo-bevel-bottom)' }} />
            </linearGradient>

            <linearGradient
              id={route1Id}
              x1="9.5"
              y1="19"
              x2="34.5"
              y2="13.5"
              gradientUnits="userSpaceOnUse"
            >
              <stop offset="0%" style={{ stopColor: 'var(--gr-brand-logo-indigo)' }} stopOpacity="0.88" />
              <stop offset="68%" style={{ stopColor: 'var(--gr-brand-logo-indigo-soft)' }} />
              <stop offset="100%" style={{ stopColor: 'var(--gr-brand-logo-star)' }} />
            </linearGradient>

            <linearGradient
              id={route2Id}
              x1="10.5"
              y1="35.5"
              x2="34.5"
              y2="13.5"
              gradientUnits="userSpaceOnUse"
            >
              <stop offset="0%" style={{ stopColor: 'var(--gr-brand-logo-amber)' }} />
              <stop offset="62%" style={{ stopColor: 'var(--gr-brand-logo-amber-bright)' }} />
              <stop offset="100%" style={{ stopColor: 'var(--gr-brand-logo-star)' }} />
            </linearGradient>

            <linearGradient
              id={route3Id}
              x1="23"
              y1="38.5"
              x2="34.5"
              y2="13.5"
              gradientUnits="userSpaceOnUse"
            >
              <stop offset="0%" style={{ stopColor: 'var(--gr-brand-logo-indigo)' }} stopOpacity="0.78" />
              <stop offset="56%" style={{ stopColor: 'var(--gr-brand-logo-amber)' }} stopOpacity="0.92" />
              <stop offset="100%" style={{ stopColor: 'var(--gr-brand-logo-star)' }} />
            </linearGradient>

            <radialGradient id={haloId} cx="34.5" cy="13.5" r="12" gradientUnits="userSpaceOnUse">
              <stop offset="0%" style={{ stopColor: 'var(--gr-brand-logo-halo-inner)' }} />
              <stop offset="55%" style={{ stopColor: 'var(--gr-brand-logo-halo-mid)' }} />
              <stop offset="100%" style={{ stopColor: 'var(--gr-brand-logo-halo-mid)' }} stopOpacity="0" />
            </radialGradient>

            <linearGradient
              id={starId}
              x1="28"
              y1="7"
              x2="41"
              y2="20"
              gradientUnits="userSpaceOnUse"
            >
              <stop offset="0%" style={{ stopColor: 'var(--gr-brand-logo-star)' }} />
              <stop offset="100%" style={{ stopColor: 'var(--gr-brand-logo-star-end)' }} stopOpacity="0.96" />
            </linearGradient>
          </defs>

          {/* Architectural ceramic / obsidian squircle vessel */}
          <rect
            x="1.5"
            y="1.5"
            width="45"
            height="45"
            rx="12.5"
            fill={`url(#${bgId})`}
            stroke={`url(#${rimId})`}
            strokeWidth="1.2"
          />
          <rect
            x="2.6"
            y="2.6"
            width="42.8"
            height="42.8"
            rx="11.4"
            stroke={`url(#${bevelId})`}
            strokeWidth="0.75"
          />

          {/* Subtle celestial latitude arc */}
          <path
            d="M 8.5 31.5 A 25 25 0 0 1 31.5 8.5"
            stroke="var(--gr-brand-logo-guide)"
            strokeWidth="0.85"
            strokeDasharray="2 3"
            strokeLinecap="round"
          />

          {/* Polaris ambient halo */}
          <circle cx="34.5" cy="13.5" r="11.5" fill={`url(#${haloId})`} />

          {/* Three converging Bezier trajectories */}
          <path
            d="M 9.5 19 C 16.5 13.6, 25 12.1, 34.5 13.5"
            stroke={`url(#${route1Id})`}
            strokeWidth="2.1"
            strokeLinecap="round"
          />
          <path
            d="M 23 38.5 C 29.8 32.4, 33.6 23.6, 34.5 13.5"
            stroke={`url(#${route3Id})`}
            strokeWidth="1.95"
            strokeLinecap="round"
          />
          <path
            d="M 10.5 35.5 C 17.5 27.6, 24.8 19.6, 34.5 13.5"
            stroke={`url(#${route2Id})`}
            strokeWidth="2.55"
            strokeLinecap="round"
          />

          {/* Origin waypoints */}
          <circle cx="9.5" cy="19" r="1.45" fill="var(--gr-brand-logo-indigo)" />
          <circle cx="10.5" cy="35.5" r="1.75" fill="var(--gr-brand-logo-amber)" />
          <circle cx="23" cy="38.5" r="1.35" fill="var(--gr-brand-logo-indigo-soft)" />

          {/* Four-pointed astrolabe North Star */}
          <path
            d="M 34.5 6.2 Q 34.5 13.5 41.8 13.5 Q 34.5 13.5 34.5 20.8 Q 34.5 13.5 27.2 13.5 Q 34.5 13.5 34.5 6.2 Z"
            fill={`url(#${starId})`}
          />
          <circle cx="34.5" cy="13.5" r="1.5" fill="var(--gr-brand-logo-star-core)" />
        </svg>
      </span>

      {renderWordmark ? (
        <span className="inline-flex flex-col leading-none">
          <span
            className="font-semibold tracking-[-0.025em] text-[var(--gr-ink-1)]"
            style={{ fontSize: `${wordmarkFontSize}px`, lineHeight: 1.12 }}
          >
            GoalRoute
          </span>
          {tagline ? (
            <span className="mt-1 text-[13px] leading-[1.35] font-normal text-[var(--gr-text-secondary)]">
              {tagline}
            </span>
          ) : null}
        </span>
      ) : null}
    </span>
  );
}
