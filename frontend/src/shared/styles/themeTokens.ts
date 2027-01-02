/**
 * Runtime CSS variable reader for JS-rendered canvases (ECharts, ReactFlow, heatmaps).
 * Keeps zero raw color literals out of TSX files while supporting live light/dark switching.
 */

const TOKEN_FALLBACKS: Record<string, string> = {
  '--gr-bg': 'var(--gr-bg)',
  '--gr-surface': 'var(--gr-surface)',
  '--gr-surface-subtle': 'var(--gr-surface-subtle)',
  '--gr-text': 'var(--gr-text)',
  '--gr-text-secondary': 'var(--gr-text-secondary)',
  '--gr-text-muted': 'var(--gr-text-muted)',
  '--gr-border': 'var(--gr-border)',
  '--gr-border-strong': 'var(--gr-border-strong)',
  '--gr-accent': 'var(--gr-accent)',
  '--gr-accent-soft': 'var(--gr-accent-soft)',
  '--gr-success': 'var(--gr-success)',
  '--gr-success-soft': 'var(--gr-success-soft)',
  '--gr-warning': 'var(--gr-warning)',
  '--gr-warning-soft': 'var(--gr-warning-soft)',
  '--gr-danger': 'var(--gr-danger)',
  '--gr-danger-soft': 'var(--gr-danger-soft)',
  '--gr-violet': 'var(--gr-violet)',
  '--gr-chart-1': 'var(--gr-chart-1)',
  '--gr-chart-2': 'var(--gr-chart-2)',
  '--gr-chart-3': 'var(--gr-chart-3)',
  '--gr-chart-4': 'var(--gr-chart-4)',
  '--gr-chart-5': 'var(--gr-chart-5)',
  '--gr-chart-grid': 'var(--gr-chart-grid)',
  '--gr-chart-axis': 'var(--gr-chart-axis)',
};

export function readCssToken(name: string, fallback = ''): string {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return fallback || TOKEN_FALLBACKS[name] || `var(${name})`;
  }
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return value || fallback || TOKEN_FALLBACKS[name] || `var(${name})`;
}

export function getChartPalette() {
  return {
    bg: readCssToken('--gr-surface'),
    text: readCssToken('--gr-text'),
    textSecondary: readCssToken('--gr-text-secondary'),
    border: readCssToken('--gr-border'),
    grid: readCssToken('--gr-chart-grid'),
    axis: readCssToken('--gr-chart-axis'),
    accent: readCssToken('--gr-accent'),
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
