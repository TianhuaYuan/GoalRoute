import * as echarts from 'echarts';
import type { ECharts, EChartsOption } from 'echarts';
import { Award, Check, Clock, Sparkles } from 'lucide-react';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { cn } from '../../lib/utils';
import { readCssToken } from '../../shared/styles/themeTokens';
import './lifeRpg.css';
import type {
  BadgeCabinetProps,
  BadgeEmblemKey,
  LifeRpgThemeMode,
  RadarDimension,
  RpgBadge,
} from './types';

function formatProgressNumber(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(1);
}

/**
 * Converts a resolved CSS hex or rgb(...) token into an rgba() string with the requested alpha.
 * Keeps ECharts gradients 100% driven by live CSS custom properties.
 */
function colorWithAlpha(cssColor: string, alpha: number, fallbackRgb: [number, number, number]): string {
  const trimmed = cssColor.trim();
  const hexMatch = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(trimmed);
  if (hexMatch) {
    let hex = hexMatch[1];
    if (hex.length === 3) {
      hex = `${hex[0]}${hex[0]}${hex[1]}${hex[1]}${hex[2]}${hex[2]}`;
    }
    const r = Number.parseInt(hex.slice(0, 2), 16);
    const g = Number.parseInt(hex.slice(2, 4), 16);
    const b = Number.parseInt(hex.slice(4, 6), 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }
  const rgbMatch = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i.exec(trimmed);
  if (rgbMatch) {
    return `rgba(${rgbMatch[1]}, ${rgbMatch[2]}, ${rgbMatch[3]}, ${alpha})`;
  }
  return `rgba(${fallbackRgb[0]}, ${fallbackRgb[1]}, ${fallbackRgb[2]}, ${alpha})`;
}

interface MedallionProps {
  emblemId: BadgeEmblemKey;
  unlocked: boolean;
  theme: LifeRpgThemeMode;
  size: number;
  scopeKey: string;
  progressRatio?: number;
}

function renderEmblemGeometry(
  emblemId: BadgeEmblemKey,
  strokePrimary: string,
  fillAccent: string,
  strokeSecondary: string,
  unlocked: boolean,
) {
  const fineWidth = unlocked ? 1.6 : 1.15;
  const hairWidth = unlocked ? 1.05 : 0.9;

  switch (emblemId) {
    case 'deep-anchor':
      // Astrolabe + plumb diamond
      return (
        <g>
          <circle
            cx="32"
            cy="32"
            r="17"
            fill="none"
            stroke={strokePrimary}
            strokeWidth={fineWidth}
          />
          <ellipse
            cx="32"
            cy="32"
            rx="17"
            ry="7.5"
            fill="none"
            stroke={strokeSecondary}
            strokeWidth={hairWidth}
          />
          <ellipse
            cx="32"
            cy="32"
            rx="7.5"
            ry="17"
            fill="none"
            stroke={strokeSecondary}
            strokeWidth={hairWidth}
          />
          <line x1="32" y1="11" x2="32" y2="53" stroke={strokePrimary} strokeWidth={hairWidth} />
          <line x1="12" y1="32" x2="52" y2="32" stroke={strokeSecondary} strokeWidth={hairWidth} />
          <polygon
            points="32,21 39.5,32 32,43 24.5,32"
            fill={unlocked ? fillAccent : 'none'}
            stroke={strokePrimary}
            strokeWidth={fineWidth}
            strokeLinejoin="miter"
          />
          <polygon
            points="32,26 35.5,32 32,38 28.5,32"
            fill="none"
            stroke={strokeSecondary}
            strokeWidth={hairWidth}
          />
          <circle cx="32" cy="15" r="1.6" fill={strokePrimary} />
          <circle cx="32" cy="49" r="1.6" fill={strokePrimary} />
        </g>
      );

    case 'dawn-keeper':
      // Meridian horizon + faceted sun rays
      return (
        <g>
          <line
            x1="12"
            y1="37"
            x2="52"
            y2="37"
            stroke={strokePrimary}
            strokeWidth={fineWidth}
            strokeLinecap="round"
          />
          <line
            x1="18"
            y1="42"
            x2="46"
            y2="42"
            stroke={strokeSecondary}
            strokeWidth={hairWidth}
            strokeLinecap="round"
          />
          <line
            x1="24"
            y1="46.5"
            x2="40"
            y2="46.5"
            stroke={strokeSecondary}
            strokeWidth={hairWidth}
            strokeLinecap="round"
          />
          <path
            d="M21 37 A11 11 0 0 1 43 37 Z"
            fill={unlocked ? fillAccent : 'none'}
            stroke={strokePrimary}
            strokeWidth={fineWidth}
            strokeLinejoin="round"
          />
          <path
            d="M26 37 A6 6 0 0 1 38 37"
            fill="none"
            stroke={strokeSecondary}
            strokeWidth={hairWidth}
          />
          <line x1="32" y1="13" x2="32" y2="21.5" stroke={strokePrimary} strokeWidth={fineWidth} />
          <line x1="20.5" y1="16.5" x2="24.8" y2="23.5" stroke={strokePrimary} strokeWidth={hairWidth} />
          <line x1="43.5" y1="16.5" x2="39.2" y2="23.5" stroke={strokePrimary} strokeWidth={hairWidth} />
          <line x1="13.5" y1="25" x2="20" y2="28.5" stroke={strokeSecondary} strokeWidth={hairWidth} />
          <line x1="50.5" y1="25" x2="44" y2="28.5" stroke={strokeSecondary} strokeWidth={hairWidth} />
        </g>
      );

    case 'precision-dial':
      // Chronometer octagon + vernier needle
      return (
        <g>
          <polygon
            points="24,13 40,13 51,24 51,40 40,51 24,51 13,40 13,24"
            fill="none"
            stroke={strokePrimary}
            strokeWidth={fineWidth}
            strokeLinejoin="miter"
          />
          <circle
            cx="32"
            cy="32"
            r="14"
            fill="none"
            stroke={strokeSecondary}
            strokeWidth={hairWidth}
            strokeDasharray="2 3"
          />
          <line x1="32" y1="15.5" x2="32" y2="19" stroke={strokePrimary} strokeWidth={fineWidth} />
          <line x1="32" y1="45" x2="32" y2="48.5" stroke={strokePrimary} strokeWidth={fineWidth} />
          <line x1="15.5" y1="32" x2="19" y2="32" stroke={strokePrimary} strokeWidth={fineWidth} />
          <line x1="45" y1="32" x2="48.5" y2="32" stroke={strokePrimary} strokeWidth={fineWidth} />
          <path
            d="M22.5 39.5 A12 12 0 0 1 41.5 24.5"
            fill="none"
            stroke={strokePrimary}
            strokeWidth={hairWidth}
          />
          <polygon
            points="32,32 42.5,20.5 35,34.5 24.5,40.5"
            fill={unlocked ? fillAccent : 'none'}
            stroke={strokePrimary}
            strokeWidth={hairWidth}
            strokeLinejoin="round"
          />
          <circle
            cx="32"
            cy="32"
            r="3"
            fill={unlocked ? fillAccent : 'none'}
            stroke={strokePrimary}
            strokeWidth={fineWidth}
          />
        </g>
      );

    case 'knowledge-loom':
      // Interlocking geometric weave + keystone
      return (
        <g>
          <polygon
            points="32,12 48,28 32,44 16,28"
            fill="none"
            stroke={strokePrimary}
            strokeWidth={fineWidth}
          />
          <polygon
            points="32,20 48,36 32,52 16,36"
            fill="none"
            stroke={strokeSecondary}
            strokeWidth={fineWidth}
          />
          <line x1="20" y1="24" x2="44" y2="40" stroke={strokeSecondary} strokeWidth={hairWidth} />
          <line x1="44" y1="24" x2="20" y2="40" stroke={strokeSecondary} strokeWidth={hairWidth} />
          <polygon
            points="32,23.5 39,32 32,40.5 25,32"
            fill={unlocked ? fillAccent : 'none'}
            stroke={strokePrimary}
            strokeWidth={fineWidth}
          />
          <circle cx="32" cy="32" r="2" fill={strokeSecondary} />
        </g>
      );

    case 'iron-breaker':
      // Cleaved prism + ascending wedge
      return (
        <g>
          <polygon
            points="27,16 14,26 14,42 27,48 23,32"
            fill="none"
            stroke={strokeSecondary}
            strokeWidth={fineWidth}
            strokeLinejoin="miter"
          />
          <polygon
            points="37,16 50,26 50,42 37,48 41,32"
            fill="none"
            stroke={strokeSecondary}
            strokeWidth={fineWidth}
            strokeLinejoin="miter"
          />
          <polygon
            points="32,12 40.5,35 32,50 23.5,35"
            fill={unlocked ? fillAccent : 'none'}
            stroke={strokePrimary}
            strokeWidth={fineWidth}
            strokeLinejoin="miter"
          />
          <line x1="32" y1="12" x2="32" y2="50" stroke={strokeSecondary} strokeWidth={hairWidth} />
          <polyline
            points="25,27 32,20 39,27"
            fill="none"
            stroke={strokePrimary}
            strokeWidth={hairWidth}
          />
        </g>
      );

    case 'steady-orbit':
      // Dual orbital rings + harmonic wave
      return (
        <g>
          <ellipse
            cx="32"
            cy="32"
            rx="19"
            ry="8.5"
            transform="rotate(-26 32 32)"
            fill="none"
            stroke={strokePrimary}
            strokeWidth={fineWidth}
          />
          <ellipse
            cx="32"
            cy="32"
            rx="19"
            ry="8.5"
            transform="rotate(26 32 32)"
            fill="none"
            stroke={strokeSecondary}
            strokeWidth={fineWidth}
          />
          <path
            d="M15 32 Q20.5 24 26 32 T38 32 T49 32"
            fill="none"
            stroke={strokePrimary}
            strokeWidth={fineWidth}
            strokeLinecap="round"
          />
          <circle
            cx="32"
            cy="32"
            r="4.2"
            fill={unlocked ? fillAccent : 'none'}
            stroke={strokePrimary}
            strokeWidth={fineWidth}
          />
          <circle cx="17" cy="24.5" r="2" fill={strokePrimary} />
          <circle cx="47" cy="39.5" r="2" fill={strokeSecondary} />
        </g>
      );

    case 'weekly-chronicler':
      // Editorial nib obelisk + archival frame
      return (
        <g>
          <rect
            x="14"
            y="14"
            width="36"
            height="36"
            rx="3"
            fill="none"
            stroke={strokeSecondary}
            strokeWidth={hairWidth}
          />
          <rect
            x="17.5"
            y="17.5"
            width="29"
            height="29"
            rx="1.5"
            fill="none"
            stroke={strokeSecondary}
            strokeWidth={hairWidth}
            strokeDasharray="2 2"
          />
          <polygon
            points="32,14 40,31 35.5,44 28.5,44 24,31"
            fill={unlocked ? fillAccent : 'none'}
            stroke={strokePrimary}
            strokeWidth={fineWidth}
            strokeLinejoin="miter"
          />
          <line x1="32" y1="14" x2="32" y2="29" stroke={strokeSecondary} strokeWidth={hairWidth} />
          <circle cx="32" cy="31" r="2.2" fill="none" stroke={strokeSecondary} strokeWidth={hairWidth} />
          <line x1="23" y1="47.5" x2="41" y2="47.5" stroke={strokePrimary} strokeWidth={fineWidth} />
        </g>
      );

    case 'milestone-arch':
      // Tri-pillar portico + keystone arch
      return (
        <g>
          <path
            d="M17 31 A15 15 0 0 1 47 31"
            fill="none"
            stroke={strokePrimary}
            strokeWidth={fineWidth}
          />
          <path
            d="M22 31 A10 10 0 0 1 42 31"
            fill="none"
            stroke={strokeSecondary}
            strokeWidth={hairWidth}
          />
          <polygon
            points="29,12.5 35,12.5 33.8,20.5 30.2,20.5"
            fill={unlocked ? fillAccent : 'none'}
            stroke={strokePrimary}
            strokeWidth={fineWidth}
          />
          <line x1="20" y1="31" x2="20" y2="46" stroke={strokePrimary} strokeWidth={fineWidth} />
          <line x1="32" y1="24" x2="32" y2="46" stroke={strokePrimary} strokeWidth={fineWidth} />
          <line x1="44" y1="31" x2="44" y2="46" stroke={strokePrimary} strokeWidth={fineWidth} />
          <line x1="14" y1="46.5" x2="50" y2="46.5" stroke={strokePrimary} strokeWidth={fineWidth} />
          <line x1="17" y1="50" x2="47" y2="50" stroke={strokeSecondary} strokeWidth={hairWidth} />
        </g>
      );
  }
}

function BadgeMedallion({
  emblemId,
  unlocked,
  theme,
  size,
  scopeKey,
  progressRatio,
}: MedallionProps) {
  const uid = `${scopeKey}-${emblemId}-${theme}-${unlocked ? 'on' : 'off'}`;
  const isDark = theme === 'dark';

  const metalGradId = `lrpg-metal-${uid}`;
  const rimGradId = `lrpg-rim-${uid}`;
  const bevelGradId = `lrpg-bevel-${uid}`;
  const plateGradId = `lrpg-plate-${uid}`;
  const sheenGradId = `lrpg-sheen-${uid}`;
  const auraGradId = `lrpg-aura-${uid}`;
  const discClipId = `lrpg-clip-${uid}`;

  const lockedStrokePrimary = isDark ? '#7E8A9E' : '#66625B';
  const lockedStrokeSecondary = isDark ? 'rgba(142, 153, 173, 0.42)' : 'rgba(102, 98, 91, 0.40)';
  const lockedBezelDash = isDark ? 'rgba(142, 153, 173, 0.36)' : 'rgba(102, 98, 91, 0.34)';
  const lockedPlateFill = isDark ? '#0D1017' : '#F4EFE8';

  const clampedArcRatio =
    typeof progressRatio === 'number' ? Math.max(0.02, Math.min(1, progressRatio)) : null;
  const bezelRadius = 29.2;
  const bezelCircumference = 2 * Math.PI * bezelRadius;
  const arcHeadAngleRad = clampedArcRatio !== null ? clampedArcRatio * Math.PI * 2 - Math.PI / 2 : 0;
  const arcHeadX = 32 + bezelRadius * Math.cos(arcHeadAngleRad);
  const arcHeadY = 32 + bezelRadius * Math.sin(arcHeadAngleRad);
  const arcAccentColor = isDark ? '#F5A623' : '#A83D1B';

  const strokePrimary = unlocked ? `url(#${metalGradId})` : lockedStrokePrimary;
  const strokeSecondary = unlocked ? `url(#${rimGradId})` : lockedStrokeSecondary;
  const fillAccent = unlocked ? `url(#${metalGradId})` : 'none';

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      aria-hidden="true"
      className="lrpg-medallion-svg shrink-0"
    >
      <defs>
        <clipPath id={discClipId}>
          <circle cx="32" cy="32" r="28" />
        </clipPath>

        {isDark ? (
          <>
            <linearGradient id={metalGradId} x1="8" y1="6" x2="56" y2="58" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#FFF1C2" />
              <stop offset="32%" stopColor="#FDE096" />
              <stop offset="62%" stopColor="#F5A623" />
              <stop offset="100%" stopColor="#9C5A08" />
            </linearGradient>
            <linearGradient id={rimGradId} x1="10" y1="6" x2="54" y2="58" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#FFF8DF" />
              <stop offset="44%" stopColor="#F6B23C" />
              <stop offset="100%" stopColor="#734106" />
            </linearGradient>
            <linearGradient id={bevelGradId} x1="12" y1="10" x2="52" y2="54" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.45" />
              <stop offset="45%" stopColor="#F5A623" stopOpacity="0.16" />
              <stop offset="100%" stopColor="#05070B" stopOpacity="0.65" />
            </linearGradient>
            <radialGradient id={plateGradId} cx="28" cy="20" r="38" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#262D40" />
              <stop offset="56%" stopColor="#151924" />
              <stop offset="100%" stopColor="#0C0F16" />
            </radialGradient>
            <linearGradient id={sheenGradId} x1="10" y1="8" x2="54" y2="54" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#FFF5D6" stopOpacity="0" />
              <stop offset="38%" stopColor="#FFF5D6" stopOpacity="0.14" />
              <stop offset="50%" stopColor="#FDE6A8" stopOpacity="0.04" />
              <stop offset="100%" stopColor="#F5A623" stopOpacity="0" />
            </linearGradient>
            <radialGradient id={auraGradId} cx="32" cy="24" r="28" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#FDE6A8" stopOpacity="0.24" />
              <stop offset="55%" stopColor="#F5A623" stopOpacity="0.06" />
              <stop offset="100%" stopColor="#F5A623" stopOpacity="0" />
            </radialGradient>
          </>
        ) : (
          <>
            <linearGradient id={metalGradId} x1="8" y1="6" x2="56" y2="58" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#E68860" />
              <stop offset="38%" stopColor="#C4522B" />
              <stop offset="72%" stopColor="#A83D1B" />
              <stop offset="100%" stopColor="#6C2009" />
            </linearGradient>
            <linearGradient id={rimGradId} x1="10" y1="6" x2="54" y2="58" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#F7C7B2" />
              <stop offset="46%" stopColor="#BD4D28" />
              <stop offset="100%" stopColor="#5E1B07" />
            </linearGradient>
            <linearGradient id={bevelGradId} x1="12" y1="10" x2="52" y2="54" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.92" />
              <stop offset="50%" stopColor="#D97C58" stopOpacity="0.24" />
              <stop offset="100%" stopColor="#6C2009" stopOpacity="0.34" />
            </linearGradient>
            <radialGradient id={plateGradId} cx="26" cy="18" r="40" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#FFFDFB" />
              <stop offset="60%" stopColor="#F6EFE6" />
              <stop offset="100%" stopColor="#E8DDD0" />
            </radialGradient>
            <linearGradient id={sheenGradId} x1="8" y1="8" x2="54" y2="54" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0" />
              <stop offset="38%" stopColor="#FFFFFF" stopOpacity="0.55" />
              <stop offset="52%" stopColor="#F4C7B2" stopOpacity="0.14" />
              <stop offset="100%" stopColor="#A83D1B" stopOpacity="0" />
            </linearGradient>
            <radialGradient id={auraGradId} cx="32" cy="24" r="28" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#E68860" stopOpacity="0.16" />
              <stop offset="60%" stopColor="#A83D1B" stopOpacity="0.05" />
              <stop offset="100%" stopColor="#A83D1B" stopOpacity="0" />
            </radialGradient>
          </>
        )}
      </defs>

      {/* Outer Sculpted Beveled Coin Frame */}
      {unlocked ? (
        <>
          {/* Outer metallic ring */}
          <circle
            cx="32"
            cy="32"
            r="30.2"
            fill={`url(#${plateGradId})`}
            stroke={`url(#${rimGradId})`}
            strokeWidth="2.1"
          />
          {/* Inner recessed bevel rim */}
          <circle
            cx="32"
            cy="32"
            r="27.6"
            fill={`url(#${auraGradId})`}
            stroke={`url(#${bevelGradId})`}
            strokeWidth="1.2"
          />
          {/* Fine engraved coin hairline */}
          <circle
            cx="32"
            cy="32"
            r="25.2"
            fill="none"
            stroke={`url(#${metalGradId})`}
            strokeWidth="0.7"
            strokeOpacity="0.62"
          />
          {/* Diagonal brushed-metal sheen band */}
          <g clipPath={`url(#${discClipId})`}>
            <rect
              x="4"
              y="4"
              width="56"
              height="56"
              fill={`url(#${sheenGradId})`}
            />
          </g>
          {/* Crisp top-left specular rim arc */}
          <path
            d="M14 17.5 A24.5 24.5 0 0 1 48.5 16"
            fill="none"
            stroke={isDark ? '#FFF7DF' : '#FFFFFF'}
            strokeOpacity={isDark ? '0.45' : '0.88'}
            strokeWidth="1.15"
            strokeLinecap="round"
          />
        </>
      ) : (
        <>
          <circle
            cx="32"
            cy="32"
            r={bezelRadius}
            fill={lockedPlateFill}
            stroke={lockedBezelDash}
            strokeWidth="1.15"
            strokeDasharray="3 3"
          />
          <circle
            cx="32"
            cy="32"
            r="25.2"
            fill="none"
            stroke={lockedStrokeSecondary}
            strokeWidth="0.8"
          />
          {clampedArcRatio !== null && (
            <>
              <circle
                cx="32"
                cy="32"
                r={bezelRadius}
                fill="none"
                stroke={arcAccentColor}
                strokeWidth="2"
                strokeLinecap="round"
                strokeDasharray={bezelCircumference}
                strokeDashoffset={bezelCircumference * (1 - clampedArcRatio)}
                transform="rotate(-90 32 32)"
              />
              <circle
                cx={arcHeadX}
                cy={arcHeadY}
                r="1.8"
                fill={arcAccentColor}
                stroke={lockedPlateFill}
                strokeWidth="0.85"
              />
            </>
          )}
        </>
      )}

      {/* Bespoke Geometric Motif */}
      {renderEmblemGeometry(emblemId, strokePrimary, fillAccent, strokeSecondary, unlocked)}
    </svg>
  );
}

function buildRadarOption(
  radar: RadarDimension[],
  theme: LifeRpgThemeMode,
  prefersReducedMotion: boolean,
): EChartsOption {
  const isDark = theme === 'dark';
  const ink1 = readCssToken('--gr-ink-1', isDark ? '#F4F6FA' : '#181716');
  const ink2 = readCssToken('--gr-ink-2', isDark ? '#B8C0D0' : '#4B4843');
  const surface = readCssToken('--bg-surface', isDark ? '#141822' : '#FFFFFF');
  const borderStrong = readCssToken(
    '--gr-border-strong',
    isDark ? 'rgba(226, 232, 240, 0.18)' : 'rgba(24, 23, 22, 0.17)',
  );
  const chartGrid = readCssToken(
    '--gr-chart-grid',
    isDark ? 'rgba(226, 232, 240, 0.08)' : 'rgba(24, 23, 22, 0.07)',
  );
  const accent = readCssToken('--gr-accent', isDark ? '#F5A623' : '#A83D1B');
  const fontSans = readCssToken(
    '--gr-font-sans',
    "'Inter', 'PingFang SC', 'Noto Sans SC', sans-serif",
  );

  const fallbackAccentRgb: [number, number, number] = isDark ? [245, 166, 35] : [168, 61, 27];
  const innerRingColor = isDark ? 'rgba(226, 232, 240, 0.11)' : 'rgba(24, 23, 22, 0.10)';
  const outerRingColor = isDark ? 'rgba(226, 232, 240, 0.28)' : 'rgba(24, 23, 22, 0.24)';

  const sculpturalAreaGradient = new echarts.graphic.RadialGradient(0.5, 0.5, 0.72, [
    { offset: 0, color: colorWithAlpha(accent, 0.08, fallbackAccentRgb) },
    { offset: 0.58, color: colorWithAlpha(accent, isDark ? 0.19 : 0.16, fallbackAccentRgb) },
    { offset: 1, color: colorWithAlpha(accent, isDark ? 0.31 : 0.27, fallbackAccentRgb) },
  ]);

  return {
    animation: !prefersReducedMotion,
    animationDuration: prefersReducedMotion ? 0 : 480,
    tooltip: {
      trigger: 'item',
      confine: true,
      backgroundColor: surface,
      borderColor: borderStrong,
      borderWidth: 1,
      padding: [10, 14],
      textStyle: {
        color: ink1,
        fontSize: 13,
        fontFamily: fontSans,
      },
      formatter: () => {
        const rows = radar
          .map((item) => {
            const sign = item.delta > 0 ? `+${item.delta}` : String(item.delta);
            return `<div style="margin-top:6px;">
              <div style="display:flex;justify-content:space-between;gap:14px;font-variant-numeric:tabular-nums;">
                <span style="font-weight:600;color:${ink1};">${item.label}</span>
                <span style="font-weight:600;color:${accent};">${item.score} 分（${sign}）</span>
              </div>
              <div style="margin-top:2px;font-size:13px;line-height:1.45;color:${ink2};max-width:240px;white-space:normal;">${item.summary}</div>
            </div>`;
          })
          .join('');
        return `<div style="font-size:13px;font-weight:600;color:${ink1};padding-bottom:4px;border-bottom:1px solid ${borderStrong};">五维成长星图评估</div>${rows}`;
      },
    },
    radar: {
      shape: 'polygon',
      center: ['50%', '54%'],
      radius: '70%',
      splitNumber: 4,
      axisNameGap: 11,
      axisName: {
        color: ink1,
        fontSize: 13,
        fontWeight: 500,
        fontFamily: fontSans,
      },
      axisLine: {
        lineStyle: {
          color: innerRingColor,
          width: 1,
        },
      },
      splitLine: {
        lineStyle: {
          color: [innerRingColor, innerRingColor, innerRingColor, outerRingColor],
          width: 1,
        },
      },
      splitArea: {
        show: true,
        areaStyle: {
          color: [chartGrid, 'transparent'],
          opacity: 0.32,
        },
      },
      indicator: radar.map((dimension) => ({
        name: dimension.label,
        max: 100,
      })),
    },
    series: [
      {
        name: '五维成长星图',
        type: 'radar',
        symbol: 'circle',
        symbolSize: 6.5,
        itemStyle: {
          color: accent,
          borderColor: surface,
          borderWidth: 1.5,
        },
        lineStyle: {
          color: accent,
          width: 2.2,
        },
        areaStyle: {
          color: sculpturalAreaGradient,
        },
        data: [
          {
            value: radar.map((dimension) => dimension.score),
            name: '五维成长星图',
          },
        ],
      },
    ],
  };
}

export function BadgeCabinet({
  badges,
  radar,
  dailyQuests,
  theme,
  onToggleQuest,
  togglingQuestId = null,
}: BadgeCabinetProps) {
  const rawScopeId = useId();
  const scopeKey = useMemo(() => rawScopeId.replace(/[^a-zA-Z0-9_-]/g, ''), [rawScopeId]);

  const defaultSelectedId = useMemo(
    () => badges.find((item) => item.unlocked)?.id ?? badges[0]?.id ?? null,
    [badges],
  );
  const [selectedBadgeId, setSelectedBadgeId] = useState<BadgeEmblemKey | null>(defaultSelectedId);

  const selectedBadge: RpgBadge | null = useMemo(() => {
    if (!badges.length) return null;
    return (
      badges.find((item) => item.id === selectedBadgeId) ??
      badges.find((item) => item.unlocked) ??
      badges[0]
    );
  }, [badges, selectedBadgeId]);

  const unlockedCount = useMemo(
    () => badges.filter((item) => item.unlocked).length,
    [badges],
  );
  const completedQuestsCount = useMemo(
    () => dailyQuests.filter((quest) => quest.completed).length,
    [dailyQuests],
  );
  const averageRadarScore = useMemo(() => {
    if (radar.length === 0) return 0;
    const total = radar.reduce((sum, dim) => sum + dim.score, 0);
    return Math.round(total / radar.length);
  }, [radar]);

  const radarContainerRef = useRef<HTMLDivElement | null>(null);
  const chartInstanceRef = useRef<ECharts | null>(null);

  useEffect(() => {
    const container = radarContainerRef.current;
    if (!container) return undefined;
    if (typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent)) {
      return undefined;
    }

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let instance = chartInstanceRef.current;
    if (!instance || instance.isDisposed()) {
      instance = echarts.init(container, undefined, { renderer: 'canvas' });
      chartInstanceRef.current = instance;
    }

    const applyOption = () => {
      if (!instance || instance.isDisposed()) return;
      instance.setOption(buildRadarOption(radar, theme, prefersReducedMotion), true);
    };

    applyOption();
    const frameId =
      typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function'
        ? window.requestAnimationFrame(applyOption)
        : null;

    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(() => {
        if (instance && !instance.isDisposed()) {
          instance.resize();
        }
      });
      resizeObserver.observe(container);
    }

    return () => {
      if (frameId !== null && typeof window !== 'undefined') {
        window.cancelAnimationFrame(frameId);
      }
      resizeObserver?.disconnect();
    };
  }, [radar, theme]);

  useEffect(() => {
    return () => {
      if (chartInstanceRef.current && !chartInstanceRef.current.isDisposed()) {
        chartInstanceRef.current.dispose();
      }
      chartInstanceRef.current = null;
    };
  }, []);

  const selectedProgressPct = selectedBadge
    ? Math.min(
        100,
        Math.round(
          (selectedBadge.progressCurrent / Math.max(1, selectedBadge.progressTarget)) * 100,
        ),
      )
    : 0;

  return (
    <section
      aria-label="成就徽章墙与五维成长星图"
      className="grid grid-cols-1 items-stretch gap-5 xl:grid-cols-[1.12fr_0.88fr]"
      data-testid="badge-cabinet"
      data-theme-mode={theme}
    >
      {/* Left: 8 Sculptural Geometric Metallic Medallions + Inline Detail Showcase */}
      <div className="lrpg-card flex flex-col justify-between p-5 sm:p-6">
        <div>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <Award
                  className="h-4 w-4 shrink-0 text-[var(--gr-accent-text)]"
                  strokeWidth={1.5}
                  aria-hidden="true"
                />
                <h2 className="text-[18px] leading-[1.3] font-semibold tracking-tight text-[var(--gr-ink-1)]">
                  成就印记墙
                </h2>
              </div>
              <p className="text-[13.5px] leading-[1.55] text-[var(--gr-ink-3)]">
                依据真实深度专注、估时精度与里程碑交付自动铸刻
              </p>
            </div>

            <span className="lrpg-accent-pill inline-flex items-center px-3 py-1 text-[13px] font-medium tabular-nums">
              已点亮 {unlockedCount} / {badges.length} 枚
            </span>
          </div>

          {/* 8-Badge Responsive Grid */}
          <div
            className="mt-5 grid grid-cols-2 gap-3.5 sm:grid-cols-4"
            role="group"
            aria-label="八枚成就徽章"
          >
            {badges.map((badge) => {
              const isSelected = selectedBadge?.id === badge.id;
              const badgePct = Math.min(
                100,
                Math.round((badge.progressCurrent / Math.max(1, badge.progressTarget)) * 100),
              );
              return (
                <button
                  key={badge.id}
                  type="button"
                  aria-pressed={isSelected}
                  data-testid={`badge-tile-${badge.id}`}
                  data-unlocked={badge.unlocked ? 'true' : 'false'}
                  data-selected={isSelected ? 'true' : 'false'}
                  onClick={() => setSelectedBadgeId(badge.id)}
                  className="lrpg-badge-tile flex cursor-pointer flex-col items-center justify-between gap-2.5 px-3 py-4 text-center"
                >
                  <BadgeMedallion
                    emblemId={badge.id}
                    unlocked={badge.unlocked}
                    theme={theme}
                    size={60}
                    scopeKey={`${scopeKey}-grid`}
                  />
                  <div className="w-full space-y-1">
                    <div
                      className={cn(
                        'text-[13.5px] leading-[1.35] font-semibold',
                        badge.unlocked ? 'text-[var(--gr-ink-1)]' : 'text-[var(--gr-ink-2)]',
                      )}
                    >
                      {badge.name}
                    </div>
                    <div
                      className={cn(
                        'text-[13px] leading-none tabular-nums',
                        badge.unlocked
                          ? 'font-medium text-[var(--gr-accent-text)]'
                          : 'text-[var(--gr-ink-3)]',
                      )}
                    >
                      {badge.unlocked
                        ? '已点亮'
                        : `${formatProgressNumber(badge.progressCurrent)}/${formatProgressNumber(badge.progressTarget)} ${badge.unit}`}
                    </div>
                  </div>

                  {/* Subtle progress hairline along the bottom of locked tiles */}
                  {!badge.unlocked && (
                    <span
                      aria-hidden="true"
                      className="lrpg-tile-mini-track mt-0.5 block h-[2.5px] w-full overflow-hidden rounded-full"
                    >
                      <span
                        className="lrpg-tile-mini-fill block h-full rounded-full"
                        style={{ width: `${Math.max(8, badgePct)}%` }}
                      />
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* Inline Detail Showcase Strip (Hairline-separated, borderless spotlight plinth) */}
        {selectedBadge && (
          <div
            className="mt-5 border-t border-[var(--gr-border)] pt-5 pb-1"
            data-testid="badge-detail-strip"
          >
            <div className="flex flex-col items-start gap-5 sm:flex-row sm:items-center">
              <div className="lrpg-medallion-stage flex h-[104px] w-[104px] shrink-0 items-center justify-center rounded-full">
                <BadgeMedallion
                  emblemId={selectedBadge.id}
                  unlocked={selectedBadge.unlocked}
                  theme={theme}
                  size={88}
                  scopeKey={`${scopeKey}-detail`}
                  progressRatio={
                    selectedBadge.unlocked
                      ? undefined
                      : selectedBadge.progressCurrent / Math.max(1, selectedBadge.progressTarget)
                  }
                />
              </div>

              <div className="min-w-0 flex-1 space-y-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-[18px] font-semibold text-[var(--gr-ink-1)]">
                      {selectedBadge.name}
                    </h3>
                    <span className="lrpg-neutral-pill px-2.5 py-0.5 text-[13px] font-medium text-[var(--gr-ink-2)]">
                      {selectedBadge.category}
                    </span>
                    <span
                      className={cn(
                        'px-2.5 py-0.5 text-[13px] font-medium tabular-nums',
                        selectedBadge.unlocked
                          ? 'lrpg-accent-pill'
                          : 'lrpg-neutral-pill text-[var(--gr-ink-2)]',
                      )}
                    >
                      {selectedBadge.unlocked
                        ? `已点亮 · ${selectedBadge.unlockedAt ?? '已达成'}`
                        : '进行中'}
                    </span>
                  </div>

                  <span className="text-[13.5px] font-semibold text-[var(--gr-accent-text)] tabular-nums">
                    +{selectedBadge.xpReward} 经验
                  </span>
                </div>

                <p className="text-[14px] leading-[1.6] text-[var(--gr-ink-2)]">
                  {selectedBadge.tagline}
                </p>

                {/* Exact Progress Rail */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2 text-[13px] tabular-nums">
                    <span className="text-[var(--gr-ink-3)]">当前达成进度</span>
                    <span className="font-medium text-[var(--gr-ink-1)]">
                      {formatProgressNumber(selectedBadge.progressCurrent)} /{' '}
                      {formatProgressNumber(selectedBadge.progressTarget)} {selectedBadge.unit}（
                      {selectedProgressPct}%）
                    </span>
                  </div>
                  <div className="lrpg-rail-track h-[5px] w-full overflow-hidden rounded-full">
                    <div
                      className="lrpg-xp-fill h-full rounded-full"
                      style={{ width: `${selectedProgressPct}%` }}
                    />
                  </div>
                </div>

                {/* Criteria & Real Evidence */}
                <dl className="grid grid-cols-1 gap-4 pt-1 sm:grid-cols-2">
                  <div className="space-y-1">
                    <dt className="text-[13px] font-medium text-[var(--gr-ink-3)]">达成条件</dt>
                    <dd className="text-[13.5px] leading-[1.65] text-[var(--gr-ink-1)]">
                      {selectedBadge.criteria}
                    </dd>
                  </div>
                  <div className="space-y-1">
                    <dt className="text-[13px] font-medium text-[var(--gr-ink-3)]">真实依据</dt>
                    <dd className="text-[13.5px] leading-[1.65] text-[var(--gr-ink-1)]">
                      {selectedBadge.evidence}
                    </dd>
                  </div>
                </dl>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Right: ECharts 6 Five-Axis Radar + Today's 3 Micro-Quests */}
      <div className="lrpg-card flex flex-col justify-between p-5 sm:p-6">
        <div>
          {/* Five-Axis Radar Header */}
          <div className="flex items-baseline justify-between gap-3">
            <div className="space-y-1">
              <h2 className="text-[18px] leading-[1.3] font-semibold tracking-tight text-[var(--gr-ink-1)]">
                五维成长星图
              </h2>
              <p className="text-[13.5px] text-[var(--gr-ink-3)]">
                近七日核心能力动态映射
              </p>
            </div>
            <span className="text-[13.5px] font-semibold text-[var(--gr-accent-text)] tabular-nums">
              综合均分 {averageRadarScore}
            </span>
          </div>

          {/* ECharts Radar Canvas */}
          <div
            ref={radarContainerRef}
            className="mt-1 h-[256px] w-full"
            role="img"
            aria-label={`五维成长星图：${radar.map((d) => `${d.label}${d.score}分`).join('，')}`}
            data-testid="life-rpg-radar-chart"
          />

          {/* 5-Column Scannable Numeric Summary Strip */}
          <div
            className="grid grid-cols-2 gap-x-2 gap-y-3 border-t border-[var(--gr-border)] pt-3.5 sm:grid-cols-5"
            data-testid="radar-summary-strip"
          >
            {radar.map((dimension) => {
              const deltaText =
                dimension.delta > 0 ? `+${dimension.delta}` : String(dimension.delta);
              return (
                <div
                  key={dimension.key}
                  title={dimension.summary}
                  className="flex flex-col items-center gap-0.5 text-center"
                >
                  <span className="text-[13px] font-medium text-[var(--gr-ink-2)]">
                    {dimension.label}
                  </span>
                  <span className="text-[18px] leading-[1.25] font-semibold text-[var(--gr-ink-1)] tabular-nums">
                    {dimension.score}
                  </span>
                  <span
                    className={cn(
                      'text-[13px] font-medium tabular-nums',
                      dimension.delta > 0
                        ? 'text-[var(--gr-emerald)]'
                        : dimension.delta < 0
                          ? 'text-[var(--gr-rose)]'
                          : 'text-[var(--gr-ink-3)]',
                    )}
                  >
                    {deltaText}
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        {/* Today's 3 Daily Micro-Quests */}
        <div className="mt-4 border-t border-[var(--gr-border)] pt-4">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Sparkles
                className="h-4 w-4 shrink-0 text-[var(--gr-accent-text)]"
                strokeWidth={1.5}
                aria-hidden="true"
              />
              <h3 className="text-[16px] font-semibold text-[var(--gr-ink-1)]">
                今日副本微任务
              </h3>
            </div>
            <span className="text-[13px] font-medium text-[var(--gr-ink-2)] tabular-nums">
              已完成 {completedQuestsCount} / {dailyQuests.length}
            </span>
          </div>

          <div
            className="mt-2.5 divide-y divide-[var(--gr-border)]"
            data-testid="daily-quests-list"
          >
            {dailyQuests.map((quest) => {
              const isToggling = togglingQuestId === quest.id;
              return (
                <button
                  key={quest.id}
                  type="button"
                  role="checkbox"
                  aria-checked={quest.completed}
                  disabled={isToggling}
                  data-testid={`quest-row-${quest.id}`}
                  onClick={() => onToggleQuest(quest.id)}
                  className="lrpg-quest-row flex w-full cursor-pointer items-start justify-between gap-3 py-3 text-left disabled:cursor-wait"
                >
                  <div className="flex min-w-0 items-start gap-3">
                    <span
                      aria-hidden="true"
                      className={cn(
                        'lrpg-quest-check mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-[6px]',
                        quest.completed && 'lrpg-quest-check--done',
                      )}
                    >
                      {quest.completed && <Check className="h-3.5 w-3.5" strokeWidth={2.2} />}
                    </span>

                    <div className="min-w-0 space-y-1">
                      <div
                        className={cn(
                          'text-[14.5px] leading-[1.45] font-medium',
                          quest.completed
                            ? 'text-[var(--gr-ink-3)] line-through'
                            : 'text-[var(--gr-ink-1)]',
                        )}
                      >
                        {quest.title}
                      </div>
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[13px] text-[var(--gr-ink-3)]">
                        <span>{quest.context}</span>
                        <span aria-hidden="true">·</span>
                        <span className="inline-flex items-center gap-1 tabular-nums">
                          <Clock className="h-3.5 w-3.5 shrink-0" strokeWidth={1.5} aria-hidden="true" />
                          <span>{quest.estimatedMinutes} 分钟</span>
                        </span>
                      </div>
                    </div>
                  </div>

                  <span
                    className={cn(
                      'mt-0.5 shrink-0 rounded-full px-2.5 py-0.5 text-[13px] font-medium tabular-nums',
                      quest.completed ? 'lrpg-emerald-pill' : 'lrpg-accent-pill',
                    )}
                  >
                    +{quest.xpReward} 经验
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}
