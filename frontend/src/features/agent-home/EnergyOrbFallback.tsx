import { useId } from 'react';
import type { OrbState } from './types';

export interface EnergyOrbFallbackProps {
  state?: OrbState;
  size?: number;
  className?: string;
}

/**
 * 空间 1 居中羽化流体呼吸光核（外部未传 orbSlot 时的默认呈现）。
 * 采用多层高斯羽化云团叠加，彻底消除生硬双色分割线：
 * - 暗夜 Midnight Atelier：柔焦琥珀暖金核心 + 弥散靛蓝大气雾晕 + 极细玻璃轨道环
 * - 暖瓷 Editorial Warm Ivory：焦糖陶土红 + 暖杏日晕 + 暖白微光，自然融进纸面
 * 严格遵守 prefers-reduced-motion。
 */
export function EnergyOrbFallback({
  state = 'idle',
  size = 68,
  className = '',
}: EnergyOrbFallbackProps) {
  const uid = useId().replace(/:/g, '');
  const auraGradId = `gr-orb-aura-${uid}`;
  const warmCloudId = `gr-orb-warm-${uid}`;
  const coolCloudId = `gr-orb-cool-${uid}`;
  const centerGlowId = `gr-orb-center-${uid}`;
  const ringGradId = `gr-orb-ring-${uid}`;
  const nebulaBlurId = `gr-orb-nebula-blur-${uid}`;
  const coreBlurId = `gr-orb-core-blur-${uid}`;

  return (
    <div
      className={`gr-home-orb relative inline-flex items-center justify-center select-none ${className}`}
      data-orb-state={state}
      style={{ width: size, height: size }}
      aria-hidden="true"
    >
      <svg
        width={size}
        height={size}
        viewBox="0 0 96 96"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="overflow-visible"
      >
        <defs>
          <filter id={nebulaBlurId} x="-50%" y="-50%" width="200%" height="200%">
            <feGaussianBlur stdDeviation="7.5" />
          </filter>

          <filter id={coreBlurId} x="-40%" y="-40%" width="180%" height="180%">
            <feGaussianBlur stdDeviation="2.6" />
          </filter>

          {/* 1. 外围宽幅大气晕（自然融入画布底色） */}
          <radialGradient id={auraGradId} cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="var(--gr-orb-bloom-a)" stopOpacity="0.46" />
            <stop offset="42%" stopColor="var(--gr-orb-bloom-b)" stopOpacity="0.18" />
            <stop offset="76%" stopColor="var(--gr-orb-bloom-b)" stopOpacity="0.05" />
            <stop offset="100%" stopColor="var(--gr-orb-bloom-b)" stopOpacity="0" />
          </radialGradient>

          {/* 2. 暖色主云团（左上偏心，柔和衰减至完全透明） */}
          <radialGradient id={warmCloudId} cx="42%" cy="38%" r="58%">
            <stop offset="0%" stopColor="var(--gr-orb-core-highlight)" stopOpacity="0.96" />
            <stop offset="45%" stopColor="var(--gr-orb-core-mid)" stopOpacity="0.82" />
            <stop offset="100%" stopColor="var(--gr-orb-core-mid)" stopOpacity="0" />
          </radialGradient>

          {/* 3. 次色氛围云团（右下偏心，与主云团经高斯羽化交融） */}
          <radialGradient id={coolCloudId} cx="58%" cy="62%" r="58%">
            <stop offset="0%" stopColor="var(--gr-orb-core-deep)" stopOpacity="0.72" />
            <stop offset="58%" stopColor="var(--gr-orb-core-edge)" stopOpacity="0.34" />
            <stop offset="100%" stopColor="var(--gr-orb-core-edge)" stopOpacity="0" />
          </radialGradient>

          {/* 4. 中心活体光心（高通透微光） */}
          <radialGradient id={centerGlowId} cx="44%" cy="40%" r="56%">
            <stop offset="0%" stopColor="var(--gr-orb-core-highlight)" stopOpacity="0.95" />
            <stop offset="48%" stopColor="var(--gr-orb-core-mid)" stopOpacity="0.58" />
            <stop offset="100%" stopColor="var(--gr-orb-core-mid)" stopOpacity="0" />
          </radialGradient>

          {/* 5. 极细玻璃轨道环 */}
          <linearGradient id={ringGradId} x1="16" y1="16" x2="80" y2="80" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="var(--gr-orb-ring-a)" stopOpacity="0.56" />
            <stop offset="55%" stopColor="var(--gr-orb-ring-b)" stopOpacity="0.26" />
            <stop offset="100%" stopColor="var(--gr-orb-ring-a)" stopOpacity="0.08" />
          </linearGradient>
        </defs>

        {/* 最外层柔和大气晕 */}
        <circle
          cx="48"
          cy="48"
          r="48"
          fill={`url(#${auraGradId})`}
          className="gr-home-orb-halo"
        />

        {/* 语音听写扩散波纹 */}
        {state === 'listening' && (
          <>
            <circle
              cx="48"
              cy="48"
              r="33"
              stroke="var(--gr-orb-ring-a)"
              strokeWidth="1.15"
              strokeOpacity="0.52"
              className="gr-home-orb-ripple"
            />
            <circle
              cx="48"
              cy="48"
              r="41"
              stroke="var(--gr-orb-ring-b)"
              strokeWidth="0.95"
              strokeOpacity="0.34"
              className="gr-home-orb-ripple-delayed"
            />
          </>
        )}

        {/* 极细玻璃轨道环 */}
        <g className="gr-home-orb-orbit">
          <circle
            cx="48"
            cy="48"
            r="35"
            stroke={`url(#${ringGradId})`}
            strokeWidth="0.9"
            strokeDasharray={state === 'running' ? '24 12 12 12' : '56 16'}
            strokeLinecap="round"
          />
          {state === 'council' ? (
            <>
              <circle cx="48" cy="13" r="2.3" fill="var(--gr-accent)" />
              <circle cx="83" cy="48" r="2.3" fill="var(--gr-ai)" />
              <circle cx="48" cy="83" r="2.3" fill="var(--gr-emerald)" />
              <circle cx="13" cy="48" r="2.3" fill="var(--gr-cyan)" />
            </>
          ) : (
            <circle cx="72" cy="23" r="2" fill="var(--gr-orb-ring-a)" opacity="0.82" />
          )}
        </g>

        {/* 多层高斯羽化流体核心（无生硬实心边界） */}
        <g className="gr-home-orb-core">
          <g filter={`url(#${nebulaBlurId})`}>
            <circle cx="53" cy="53" r="20" fill={`url(#${coolCloudId})`} />
            <circle cx="44" cy="44" r="21" fill={`url(#${warmCloudId})`} />
          </g>

          <circle
            cx="47"
            cy="46"
            r="16"
            fill={`url(#${centerGlowId})`}
            filter={`url(#${coreBlurId})`}
          />

          {/* 极轻玻璃微边，轻盈托住呼吸核心 */}
          <circle
            cx="48"
            cy="48"
            r="22.5"
            stroke="var(--gr-orb-sheen)"
            strokeOpacity="0.2"
            strokeWidth="0.85"
          />
        </g>
      </svg>
    </div>
  );
}
