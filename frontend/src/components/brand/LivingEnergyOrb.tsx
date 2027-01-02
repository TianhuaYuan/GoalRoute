import '../craft/craft.css';

import { useReducedMotion } from 'motion/react';
import { useCallback, useId, type MouseEvent } from 'react';
import { cn } from '@/lib/utils';

export type EnergyOrbState = 'idle' | 'thinking' | 'focused' | 'alert' | 'celebrating';
export type EnergyOrbSize = 'sm' | 'md' | 'lg';

export interface LivingEnergyOrbProps {
  state?: EnergyOrbState;
  size?: EnergyOrbSize;
  interactive?: boolean;
  className?: string;
  ariaLabel?: string;
}

const ORB_PIXEL_SIZES: Record<EnergyOrbSize, number> = {
  sm: 40,
  md: 64,
  lg: 96,
};

const ORB_DEFAULT_LABELS: Record<EnergyOrbState, string> = {
  idle: 'GoalRoute 智能光核 · 静候状态',
  thinking: 'GoalRoute 智能光核 · 推演思考中',
  focused: 'GoalRoute 智能光核 · 专注校准中',
  alert: 'GoalRoute 智能光核 · 轻柔预警提示',
  celebrating: 'GoalRoute 智能光核 · 达成庆祝辉光',
};

/**
 * Hardware-accelerated (GPU transform & opacity) spatial breathing energy orb.
 * Adapts seamlessly between Midnight Atelier (warm amber + AI indigo luminous glass)
 * and Editorial Warm Ivory (crystalline porcelain glass with burnished terracotta + deep indigo).
 */
export function LivingEnergyOrb({
  state = 'idle',
  size = 'md',
  interactive = false,
  className,
  ariaLabel,
}: LivingEnergyOrbProps) {
  const reduced = useReducedMotion();
  const rawId = useId();
  const uid = `gr-orb-${rawId.replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const pixelSize = ORB_PIXEL_SIZES[size];

  const handleMouseMove = useCallback(
    (event: MouseEvent<HTMLDivElement>) => {
      if (!interactive || reduced) return;
      const rect = event.currentTarget.getBoundingClientRect();
      const nx = (event.clientX - rect.left) / Math.max(rect.width, 1) - 0.5;
      const ny = (event.clientY - rect.top) / Math.max(rect.height, 1) - 0.5;
      event.currentTarget.style.setProperty('--gr-brand-orb-tx', `${(nx * 5).toFixed(2)}px`);
      event.currentTarget.style.setProperty('--gr-brand-orb-ty', `${(ny * 5).toFixed(2)}px`);
    },
    [interactive, reduced],
  );

  const handleMouseLeave = useCallback(
    (event: MouseEvent<HTMLDivElement>) => {
      if (!interactive) return;
      event.currentTarget.style.setProperty('--gr-brand-orb-tx', '0px');
      event.currentTarget.style.setProperty('--gr-brand-orb-ty', '0px');
    },
    [interactive],
  );

  const sphereClipId = `${uid}-clip`;
  const bodyGradId = `${uid}-body`;
  const warmLobeId = `${uid}-warm`;
  const coolLobeId = `${uid}-cool`;
  const coreGradId = `${uid}-core`;
  const rimGradId = `${uid}-rim`;
  const specGradId = `${uid}-spec`;
  const cometAId = `${uid}-comet-a`;
  const cometBId = `${uid}-comet-b`;
  const silkAId = `${uid}-silk-a`;
  const silkBId = `${uid}-silk-b`;

  const isAlert = state === 'alert';
  const isThinking = state === 'thinking';
  const isFocused = state === 'focused';
  const isCelebrating = state === 'celebrating';

  const primaryAccentColor = isAlert
    ? 'var(--gr-brand-orb-alert)'
    : isCelebrating
      ? 'var(--gr-brand-orb-celebrate)'
      : 'var(--gr-brand-orb-warm)';

  return (
    <div
      role="img"
      aria-label={ariaLabel ?? ORB_DEFAULT_LABELS[state]}
      data-orb-state={state}
      data-orb-size={size}
      onMouseMove={interactive ? handleMouseMove : undefined}
      onMouseLeave={interactive ? handleMouseLeave : undefined}
      style={{ width: pixelSize, height: pixelSize }}
      className={cn(
        'gr-brand-orb',
        interactive && 'gr-brand-orb--interactive',
        className,
      )}
    >
      {/* Ambient volumetric halo */}
      <span aria-hidden="true" className="gr-brand-orb-aura" />

      {/* Alert concentric sonar ripples */}
      {isAlert ? (
        <>
          <span aria-hidden="true" className="gr-brand-orb-ripple" />
          <span aria-hidden="true" className="gr-brand-orb-ripple gr-brand-orb-ripple--delayed" />
        </>
      ) : null}

      <svg
        viewBox="0 0 120 120"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        className="gr-brand-orb-svg"
      >
        <defs>
          <clipPath id={sphereClipId}>
            <circle cx="60" cy="60" r="35.5" />
          </clipPath>

          <radialGradient id={bodyGradId} cx="39%" cy="32%" r="68%" fx="36%" fy="28%">
            <stop offset="0%" style={{ stopColor: 'var(--gr-brand-orb-body-hi)' }} stopOpacity="0.98" />
            <stop offset="30%" style={{ stopColor: 'var(--gr-brand-orb-body-amber)' }} stopOpacity="0.9" />
            <stop offset="68%" style={{ stopColor: 'var(--gr-brand-orb-body-indigo)' }} stopOpacity="0.92" />
            <stop
              offset="100%"
              style={{
                stopColor: 'var(--gr-brand-orb-body-deep)',
                stopOpacity: 'var(--gr-brand-orb-body-deep-opacity)',
              }}
            />
          </radialGradient>

          <radialGradient id={warmLobeId} cx="50%" cy="50%" r="50%">
            <stop offset="0%" style={{ stopColor: primaryAccentColor }} stopOpacity="0.88" />
            <stop offset="60%" style={{ stopColor: 'var(--gr-brand-orb-warm-soft)' }} stopOpacity="0.45" />
            <stop offset="100%" style={{ stopColor: 'var(--gr-brand-orb-warm-soft)' }} stopOpacity="0" />
          </radialGradient>

          <radialGradient id={coolLobeId} cx="50%" cy="50%" r="50%">
            <stop offset="0%" style={{ stopColor: 'var(--gr-brand-orb-cool)' }} stopOpacity="0.86" />
            <stop offset="58%" style={{ stopColor: 'var(--gr-brand-orb-cool-soft)' }} stopOpacity="0.42" />
            <stop offset="100%" style={{ stopColor: 'var(--gr-brand-orb-cool-soft)' }} stopOpacity="0" />
          </radialGradient>

          <radialGradient id={coreGradId} cx="50%" cy="50%" r="50%">
            <stop offset="0%" style={{ stopColor: 'var(--gr-brand-orb-core)' }} stopOpacity="0.98" />
            <stop offset="46%" style={{ stopColor: 'var(--gr-brand-orb-core-ring)' }} stopOpacity="0.62" />
            <stop offset="100%" style={{ stopColor: 'var(--gr-brand-orb-core-ring)' }} stopOpacity="0" />
          </radialGradient>

          <linearGradient id={rimGradId} x1="24" y1="22" x2="96" y2="98" gradientUnits="userSpaceOnUse">
            <stop offset="0%" style={{ stopColor: 'var(--gr-brand-orb-rim-hi)' }} />
            <stop offset="52%" style={{ stopColor: 'var(--gr-brand-orb-rim-mid)' }} />
            <stop offset="100%" style={{ stopColor: 'var(--gr-brand-orb-rim-lo)' }} />
          </linearGradient>

          <linearGradient id={specGradId} x1="34" y1="29" x2="66" y2="48" gradientUnits="userSpaceOnUse">
            <stop offset="0%" style={{ stopColor: 'var(--gr-brand-orb-specular)' }} stopOpacity="0.92" />
            <stop offset="55%" style={{ stopColor: 'var(--gr-brand-orb-specular)' }} stopOpacity="0.34" />
            <stop offset="100%" style={{ stopColor: 'var(--gr-brand-orb-specular)' }} stopOpacity="0" />
          </linearGradient>

          <linearGradient id={cometAId} x1="16" y1="36" x2="104" y2="82" gradientUnits="userSpaceOnUse">
            <stop offset="0%" style={{ stopColor: primaryAccentColor }} stopOpacity="0" />
            <stop offset="52%" style={{ stopColor: primaryAccentColor }} stopOpacity="0.88" />
            <stop offset="100%" style={{ stopColor: 'var(--gr-brand-orb-core)' }} stopOpacity="0.96" />
          </linearGradient>

          <linearGradient id={cometBId} x1="102" y1="30" x2="20" y2="90" gradientUnits="userSpaceOnUse">
            <stop offset="0%" style={{ stopColor: 'var(--gr-brand-orb-cool)' }} stopOpacity="0" />
            <stop offset="56%" style={{ stopColor: 'var(--gr-brand-orb-cool)' }} stopOpacity="0.86" />
            <stop offset="100%" style={{ stopColor: 'var(--gr-brand-orb-core)' }} stopOpacity="0.9" />
          </linearGradient>

          <linearGradient id={silkAId} x1="26" y1="62" x2="94" y2="54" gradientUnits="userSpaceOnUse">
            <stop offset="0%" style={{ stopColor: primaryAccentColor }} stopOpacity="0.1" />
            <stop offset="50%" style={{ stopColor: 'var(--gr-brand-orb-core)' }} stopOpacity="0.85" />
            <stop offset="100%" style={{ stopColor: primaryAccentColor }} stopOpacity="0.15" />
          </linearGradient>

          <linearGradient id={silkBId} x1="30" y1="78" x2="90" y2="42" gradientUnits="userSpaceOnUse">
            <stop offset="0%" style={{ stopColor: 'var(--gr-brand-orb-cool)' }} stopOpacity="0.12" />
            <stop offset="50%" style={{ stopColor: 'var(--gr-brand-orb-core)' }} stopOpacity="0.72" />
            <stop offset="100%" style={{ stopColor: 'var(--gr-brand-orb-cool)' }} stopOpacity="0.14" />
          </linearGradient>
        </defs>

        {/* Subtle outer orbital guide ring */}
        <circle
          cx="60"
          cy="60"
          r="46"
          stroke="var(--gr-brand-orb-track)"
          strokeWidth={isFocused ? '1.35' : '1'}
        />

        {/* Focused precision reticle lock */}
        {isFocused ? (
          <g className="gr-brand-orb-reticle">
            <path
              d="M 60 11 V 17 M 60 103 V 109 M 11 60 H 17 M 103 60 H 109"
              stroke="var(--gr-brand-orb-warm)"
              strokeWidth="2"
              strokeLinecap="round"
            />
            <circle
              cx="60"
              cy="60"
              r="43"
              stroke="var(--gr-brand-orb-warm)"
              strokeWidth="1.2"
              strokeDasharray="16 24"
              strokeLinecap="round"
              opacity="0.72"
            />
          </g>
        ) : null}

        {/* Outer orbiting streamline comet A */}
        {!isFocused ? (
          <g className="gr-brand-orb-orbit-outer">
            <path
              d="M 60 14 A 46 46 0 0 1 102.8 43.2"
              stroke={`url(#${cometAId})`}
              strokeWidth={isThinking || isCelebrating ? '2.4' : '1.8'}
              strokeLinecap="round"
            />
            <circle
              cx="102.8"
              cy="43.2"
              r={isThinking || isCelebrating ? '2.5' : '1.8'}
              fill="var(--gr-brand-orb-comet-head)"
            />
          </g>
        ) : null}

        {/* Secondary counter-rotating orbital filament B (thinking & celebrating) */}
        {isThinking || isCelebrating ? (
          <g className="gr-brand-orb-orbit-inner">
            <ellipse
              cx="60"
              cy="60"
              rx="50"
              ry="26"
              transform="rotate(-26 60 60)"
              stroke="var(--gr-brand-orb-track)"
              strokeWidth="0.9"
            />
            <path
              d="M 19.2 79.4 A 46 46 0 0 1 42.5 17.5"
              stroke={`url(#${cometBId})`}
              strokeWidth="2.1"
              strokeLinecap="round"
            />
            <circle cx="42.5" cy="17.5" r="2.1" fill="var(--gr-brand-orb-cool)" />
          </g>
        ) : null}

        {/* Volumetric glass sphere body */}
        <g className="gr-brand-orb-body">
          <circle cx="60" cy="60" r="36" fill={`url(#${bodyGradId})`} />

          {/* Internal luminous energy layers clipped strictly inside the glass sphere */}
          <g clipPath={`url(#${sphereClipId})`}>
            <g className="gr-brand-orb-swirl-a">
              <ellipse cx="47" cy="47" rx="27" ry="20" fill={`url(#${warmLobeId})`} />
              <path
                d="M 24 62 C 38 40, 74 42, 96 58"
                stroke={`url(#${silkAId})`}
                strokeWidth="2.4"
                strokeLinecap="round"
                opacity={isThinking ? '0.92' : '0.68'}
              />
            </g>

            <g className="gr-brand-orb-swirl-b">
              <ellipse cx="73" cy="72" rx="26" ry="20" fill={`url(#${coolLobeId})`} />
              <path
                d="M 28 76 C 46 64, 72 68, 92 44"
                stroke={`url(#${silkBId})`}
                strokeWidth="2"
                strokeLinecap="round"
                opacity={isThinking || isCelebrating ? '0.88' : '0.58'}
              />
            </g>

            {/* Central breathing nucleus */}
            <circle
              cx="60"
              cy="60"
              r={isFocused ? '16' : isCelebrating ? '18' : '14'}
              fill={`url(#${coreGradId})`}
              className="gr-brand-orb-core"
            />

            {/* Four-pointed Polaris core spark (accentuated in focused & celebrating states) */}
            <path
              d={
                isCelebrating
                  ? 'M 60 36 Q 60 60 84 60 Q 60 60 60 84 Q 60 60 36 60 Q 60 60 60 36 Z'
                  : isFocused
                    ? 'M 60 44 Q 60 60 76 60 Q 60 60 60 76 Q 60 60 44 60 Q 60 60 60 44 Z'
                    : 'M 60 51 Q 60 60 69 60 Q 60 60 60 69 Q 60 60 51 60 Q 60 60 60 51 Z'
              }
              fill="var(--gr-brand-orb-core)"
              opacity={isCelebrating ? '0.96' : isFocused ? '0.94' : isThinking ? '0.72' : '0.45'}
              className="gr-brand-orb-star"
            />
          </g>

          {/* Precision glass lens rim refraction */}
          <circle
            cx="60"
            cy="60"
            r="35.3"
            stroke={`url(#${rimGradId})`}
            strokeWidth="1.5"
          />

          {/* Apple-grade upper-left glass specular highlight arc & catchlight */}
          <path
            d="M 35.5 47 A 28 28 0 0 1 65 29.8"
            stroke={`url(#${specGradId})`}
            strokeWidth="3.4"
            strokeLinecap="round"
          />
          <ellipse
            cx="43"
            cy="39.5"
            rx="4.8"
            ry="2.2"
            transform="rotate(-34 43 39.5)"
            fill="var(--gr-brand-orb-glint)"
            opacity="0.88"
          />
        </g>
      </svg>
    </div>
  );
}
