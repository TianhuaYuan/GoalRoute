/**
 * Runtime CSS variable reader for JS-rendered canvases (ECharts, ReactFlow, heatmaps, Calendar).
 * Keeps zero raw color literals out of TSX files while supporting live dark/light switching.
 */

const TOKEN_FALLBACKS: Record<string, string> = {
  '--bg-canvas': 'var(--bg-canvas)',
  '--bg-sidebar': 'var(--bg-sidebar)',
  '--bg-surface': 'var(--bg-surface)',
  '--bg-elevated': 'var(--bg-elevated)',
  '--bg-overlay': 'var(--bg-overlay)',
  '--gr-bg': 'var(--gr-bg)',
  '--gr-surface': 'var(--gr-surface)',
  '--gr-surface-subtle': 'var(--gr-surface-subtle)',
  '--gr-text': 'var(--gr-text)',
  '--gr-text-secondary': 'var(--gr-text-secondary)',
  '--gr-text-muted': 'var(--gr-text-muted)',
  '--gr-border': 'var(--gr-border)',
  '--gr-border-strong': 'var(--gr-border-strong)',
  '--gr-specular-top': 'var(--gr-specular-top)',
  '--gr-cta-bg': 'var(--gr-cta-bg)',
  '--gr-cta-bg-hover': 'var(--gr-cta-bg-hover)',
  '--gr-cta-fg': 'var(--gr-cta-fg)',
  '--gr-r-control': 'var(--gr-r-control)',
  '--gr-r-card': 'var(--gr-r-card)',
  '--gr-r-dialog': 'var(--gr-r-dialog)',
  '--gr-cyan': 'var(--gr-cyan)',
  '--gr-cyan-soft': 'var(--gr-cyan-soft)',
  '--gr-cyan-border': 'var(--gr-cyan-border)',
  '--gr-cyan-glow': 'var(--gr-cyan-glow)',
  '--gr-ai': 'var(--gr-ai)',
  '--gr-ai-soft': 'var(--gr-ai-soft)',
  '--gr-ai-border': 'var(--gr-ai-border)',
  '--gr-ai-glow': 'var(--gr-ai-glow)',
  '--gr-ambient-glow': 'var(--gr-ambient-glow)',
  '--gr-accent': 'var(--gr-accent)',
  '--gr-accent-soft': 'var(--gr-accent-soft)',
  '--gr-success': 'var(--gr-success)',
  '--gr-success-soft': 'var(--gr-success-soft)',
  '--gr-warning': 'var(--gr-warning)',
  '--gr-warning-soft': 'var(--gr-warning-soft)',
  '--gr-danger': 'var(--gr-danger)',
  '--gr-danger-soft': 'var(--gr-danger-soft)',
  '--gr-violet': 'var(--gr-violet)',
  '--gr-violet-soft': 'var(--gr-violet-soft)',
  '--gr-goal-cyan': 'var(--gr-goal-cyan)',
  '--gr-goal-cyan-soft': 'var(--gr-goal-cyan-soft)',
  '--gr-goal-cyan-border': 'var(--gr-goal-cyan-border)',
  '--gr-goal-violet': 'var(--gr-goal-violet)',
  '--gr-goal-violet-soft': 'var(--gr-goal-violet-soft)',
  '--gr-goal-violet-border': 'var(--gr-goal-violet-border)',
  '--gr-goal-emerald': 'var(--gr-goal-emerald)',
  '--gr-goal-emerald-soft': 'var(--gr-goal-emerald-soft)',
  '--gr-goal-emerald-border': 'var(--gr-goal-emerald-border)',
  '--gr-goal-amber': 'var(--gr-goal-amber)',
  '--gr-goal-amber-soft': 'var(--gr-goal-amber-soft)',
  '--gr-goal-amber-border': 'var(--gr-goal-amber-border)',
  '--gr-goal-rose': 'var(--gr-goal-rose)',
  '--gr-goal-rose-soft': 'var(--gr-goal-rose-soft)',
  '--gr-goal-rose-border': 'var(--gr-goal-rose-border)',
  '--gr-chart-1': 'var(--gr-chart-1)',
  '--gr-chart-2': 'var(--gr-chart-2)',
  '--gr-chart-3': 'var(--gr-chart-3)',
  '--gr-chart-4': 'var(--gr-chart-4)',
  '--gr-chart-5': 'var(--gr-chart-5)',
  '--gr-chart-grid': 'var(--gr-chart-grid)',
  '--gr-chart-axis': 'var(--gr-chart-axis)',
};

export type GoalColorKey = 'cyan' | 'violet' | 'emerald' | 'amber' | 'rose';

export interface GoalColorTokenSet {
  key: GoalColorKey;
  label: string;
  solid: string;
  soft: string;
  border: string;
  glow: string;
  vars: {
    solid: string;
    soft: string;
    border: string;
    glow: string;
  };
}

export const GOAL_COLOR_TOKENS: Record<GoalColorKey, GoalColorTokenSet> = {
  cyan: {
    key: 'cyan',
    label: '海蓝',
    solid: 'var(--gr-goal-cyan)',
    soft: 'var(--gr-goal-cyan-soft)',
    border: 'var(--gr-goal-cyan-border)',
    glow: 'var(--gr-cyan-glow)',
    vars: {
      solid: '--gr-goal-cyan',
      soft: '--gr-goal-cyan-soft',
      border: '--gr-goal-cyan-border',
      glow: '--gr-cyan-glow',
    },
  },
  violet: {
    key: 'violet',
    label: '紫藤',
    solid: 'var(--gr-goal-violet)',
    soft: 'var(--gr-goal-violet-soft)',
    border: 'var(--gr-goal-violet-border)',
    glow: 'var(--gr-ai-glow)',
    vars: {
      solid: '--gr-goal-violet',
      soft: '--gr-goal-violet-soft',
      border: '--gr-goal-violet-border',
      glow: '--gr-ai-glow',
    },
  },
  emerald: {
    key: 'emerald',
    label: '翠绿',
    solid: 'var(--gr-goal-emerald)',
    soft: 'var(--gr-goal-emerald-soft)',
    border: 'var(--gr-goal-emerald-border)',
    glow: 'var(--gr-emerald-glow)',
    vars: {
      solid: '--gr-goal-emerald',
      soft: '--gr-goal-emerald-soft',
      border: '--gr-goal-emerald-border',
      glow: '--gr-emerald-glow',
    },
  },
  amber: {
    key: 'amber',
    label: '琥珀',
    solid: 'var(--gr-goal-amber)',
    soft: 'var(--gr-goal-amber-soft)',
    border: 'var(--gr-goal-amber-border)',
    glow: 'var(--gr-amber-glow)',
    vars: {
      solid: '--gr-goal-amber',
      soft: '--gr-goal-amber-soft',
      border: '--gr-goal-amber-border',
      glow: '--gr-amber-glow',
    },
  },
  rose: {
    key: 'rose',
    label: '珊瑚',
    solid: 'var(--gr-goal-rose)',
    soft: 'var(--gr-goal-rose-soft)',
    border: 'var(--gr-goal-rose-border)',
    glow: 'var(--gr-rose-glow)',
    vars: {
      solid: '--gr-goal-rose',
      soft: '--gr-goal-rose-soft',
      border: '--gr-goal-rose-border',
      glow: '--gr-rose-glow',
    },
  },
} as const;

export const GOAL_COLOR_ORDER: readonly GoalColorKey[] = [
  'cyan',
  'violet',
  'emerald',
  'amber',
  'rose',
] as const;

export function getGoalColorToken(keyOrIndex: GoalColorKey | number): GoalColorTokenSet {
  if (typeof keyOrIndex === 'number') {
    const safeIdx = ((keyOrIndex % GOAL_COLOR_ORDER.length) + GOAL_COLOR_ORDER.length) % GOAL_COLOR_ORDER.length;
    return GOAL_COLOR_TOKENS[GOAL_COLOR_ORDER[safeIdx]];
  }
  return GOAL_COLOR_TOKENS[keyOrIndex] ?? GOAL_COLOR_TOKENS.cyan;
}

export function readCssToken(name: string, fallback = ''): string {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return fallback || TOKEN_FALLBACKS[name] || `var(${name})`;
  }
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return value || fallback || TOKEN_FALLBACKS[name] || `var(${name})`;
}

export interface ObsidianSurfaceTokens {
  canvas: string;
  sidebar: string;
  surface: string;
  elevated: string;
  overlay: string;
  border: string;
  borderStrong: string;
  specularTop: string;
  text: string;
  textSecondary: string;
  textMuted: string;
  ctaBg: string;
  ctaFg: string;
  cyan: string;
  cyanSoft: string;
  cyanGlow: string;
  ai: string;
  aiSoft: string;
  aiGlow: string;
  ambientGlow: string;
}

export function getObsidianSurfaceTokens(): ObsidianSurfaceTokens {
  return {
    canvas: readCssToken('--bg-canvas'),
    sidebar: readCssToken('--bg-sidebar'),
    surface: readCssToken('--bg-surface'),
    elevated: readCssToken('--bg-elevated'),
    overlay: readCssToken('--bg-overlay'),
    border: readCssToken('--gr-border'),
    borderStrong: readCssToken('--gr-border-strong'),
    specularTop: readCssToken('--gr-specular-top'),
    text: readCssToken('--gr-text'),
    textSecondary: readCssToken('--gr-text-secondary'),
    textMuted: readCssToken('--gr-text-muted'),
    ctaBg: readCssToken('--gr-cta-bg'),
    ctaFg: readCssToken('--gr-cta-fg'),
    cyan: readCssToken('--gr-cyan'),
    cyanSoft: readCssToken('--gr-cyan-soft'),
    cyanGlow: readCssToken('--gr-cyan-glow'),
    ai: readCssToken('--gr-ai'),
    aiSoft: readCssToken('--gr-ai-soft'),
    aiGlow: readCssToken('--gr-ai-glow'),
    ambientGlow: readCssToken('--gr-ambient-glow'),
  };
}

export function getChartPalette() {
  return {
    bg: readCssToken('--gr-surface'),
    text: readCssToken('--gr-text'),
    textSecondary: readCssToken('--gr-text-secondary'),
    border: readCssToken('--gr-border'),
    grid: readCssToken('--gr-chart-grid'),
    axis: readCssToken('--gr-chart-axis'),
    accent: readCssToken('--gr-cta-bg'),
    cyan: readCssToken('--gr-cyan'),
    ai: readCssToken('--gr-ai'),
    success: readCssToken('--gr-success'),
    warning: readCssToken('--gr-warning'),
    danger: readCssToken('--gr-danger'),
    violet: readCssToken('--gr-violet'),
    series: [
      readCssToken('--gr-chart-1'),
      readCssToken('--gr-chart-2'),
      readCssToken('--gr-chart-3'),
      readCssToken('--gr-chart-4'),
      readCssToken('--gr-chart-5'),
    ],
  };
}
