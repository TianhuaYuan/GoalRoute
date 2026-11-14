// 深色主题对比度量测：读取 capture.mjs 写出的 token 解析值，按 WCAG 2.1 计算比值。
// 用法：node contrast.mjs [measure-dark.json]
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const file = process.argv[2] || join(HERE, 'measure-dark.json');
const data = JSON.parse(readFileSync(file, 'utf8'));

function parseColor(value) {
  const text = String(value || '').trim();
  const rgb = text.match(/^rgba?\(([^)]+)\)$/i);
  if (rgb) {
    const parts = rgb[1].split(/[,\s/]+/).filter(Boolean).map(Number);
    return { r: parts[0], g: parts[1], b: parts[2], a: parts[3] ?? 1 };
  }
  const hex = text.match(/^#([0-9a-f]{6})$/i);
  if (hex) {
    const n = parseInt(hex[1], 16);
    return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255, a: 1 };
  }
  const srgb = text.match(/^color\(srgb\s+([\d.e+-]+)\s+([\d.e+-]+)\s+([\d.e+-]+)(?:\s*\/\s*([\d.e+-]+))?\)$/i);
  if (srgb) {
    return { r: Number(srgb[1]) * 255, g: Number(srgb[2]) * 255, b: Number(srgb[3]) * 255, a: srgb[4] ? Number(srgb[4]) : 1 };
  }
  const oklab = text.match(/^oklab\(([^)]+)\)$/i);
  if (oklab) {
    const parts = oklab[1].split(/[\s/]+/).filter(Boolean).map(Number);
    const [L, a, b] = parts;
    const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
    const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
    const s_ = L - 0.0894841775 * a - 1.291485548 * b;
    const l = l_ ** 3;
    const m = m_ ** 3;
    const s = s_ ** 3;
    const lin = [
      4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
      -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
      -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
    ];
    const toSrgb = (x) => {
      const c = Math.min(1, Math.max(0, x));
      return c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055;
    };
    return { r: toSrgb(lin[0]) * 255, g: toSrgb(lin[1]) * 255, b: toSrgb(lin[2]) * 255, a: parts[3] ?? 1 };
  }
  throw new Error(`unsupported color: ${text}`);
}

function luminance({ r, g, b }) {
  const channel = (c) => {
    const x = c / 255;
    return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

function ratio(fg, bg) {
  const a = luminance(fg);
  const b = luminance(bg);
  const hi = Math.max(a, b);
  const lo = Math.min(a, b);
  return (hi + 0.05) / (lo + 0.05);
}

const tokens = data.tokens?.tokens || {};
const pick = (name, mode = 'resolved') => {
  const item = tokens[name];
  if (!item) throw new Error(`missing token ${name}`);
  const raw = item[mode] || item.resolved;
  return { raw, rgb: parseColor(raw) };
};

const checks = [
  ['正文 / 画布', '--foreground', '--background', 7],
  ['正文 / 卡片', '--card-foreground', '--card', 7],
  ['次要文字 / 卡片', '--muted-foreground', '--card', 4.5],
  ['次要文字 / 画布', '--muted-foreground', '--background', 4.5],
  ['次级正文 / 卡片', '--gr-slate', '--card', 4.5],
  ['链接与主色 / 画布', '--accent-strong', '--background', 4.5],
  ['链接与主色 / 卡片', '--accent-strong', '--card', 4.5],
  ['主按钮文字 / 主色', '--primary-foreground', '--primary', 4.5],
  ['逾期文字 / 逾期底', '--gr-danger-fg', '--gr-danger-bg', 4.5],
  ['临期文字 / 临期底', '--gr-warning-fg', '--gr-warning-bg', 4.5],
  ['受阻文字 / 受阻底', '--gr-caution-fg', '--gr-caution-bg', 4.5],
  ['完成文字 / 完成底', '--gr-success-fg', '--gr-success-bg', 4.5],
  ['逾期文字 / 卡片', '--gr-danger-fg', '--card', 4.5],
  ['临期文字 / 卡片', '--gr-warning-fg', '--card', 4.5],
  ['受阻文字 / 卡片', '--gr-caution-fg', '--card', 4.5],
  ['完成文字 / 卡片', '--gr-success-fg', '--card', 4.5],
  ['描边 / 画布', '--border', '--background', 3],
  ['描边 / 卡片', '--border', '--card', 3],
  ['卡片描边 / 卡片', '--gr-card-border', '--card', 3],
  ['输入描边 / 卡片', '--input', '--card', 3],
  ['主色 / 进度轨道', '--gr-accent', '--gr-track', 3],
  ['进度轨道 / 卡片', '--gr-track', '--card', 1.5],
  ['状态点-待办 / 卡片', '--gr-status-todo', '--card', 3],
  ['状态点-进行中 / 卡片', '--gr-status-in-progress', '--card', 3],
  ['状态点-受阻 / 卡片', '--gr-status-blocked', '--card', 3],
  ['状态点-完成 / 卡片', '--gr-status-completed', '--card', 3],
];

const results = checks.map(([label, fg, bg, min]) => {
  const foreground = pick(fg);
  const background = pick(bg);
  const value = Number(ratio(foreground.rgb, background.rgb).toFixed(2));
  return { label, fg, bg, fgColor: foreground.raw, bgColor: background.raw, ratio: value, min, pass: value >= min };
});

const info = [
  ['表格行线 / 卡片（装饰）', '--gr-row-line', '--card'],
  ['分隔线 / 画布（装饰）', '--gr-hairline', '--background'],
  ['看板列底 / 画布', '--gr-board-col', '--background'],
  ['卡片 / 画布（层级差）', '--card', '--background'],
  ['浮层 / 卡片（层级差）', '--popover', '--card'],
  ['行 hover / 卡片', '--hover', '--card'],
  ['浮层高亮 / 浮层', '--accent', '--popover'],
].map(([label, fg, bg]) => {
  const foreground = pick(fg);
  const background = pick(bg);
  return { label, fg, bg, fgColor: foreground.raw, bgColor: background.raw, ratio: Number(ratio(foreground.rgb, background.rgb).toFixed(2)) };
});

const failed = results.filter((row) => !row.pass);
const output = {
  measuredAt: new Date().toISOString(),
  source: file,
  theme: data.tokens?.theme,
  checks: results,
  info,
  summary: { total: results.length, passed: results.length - failed.length, failed: failed.length },
};

const name = file.includes('light') ? 'contrast-light.json' : 'contrast-dark.json';
writeFileSync(join(HERE, name), JSON.stringify(output, null, 2));

for (const row of results) {
  const mark = row.pass ? 'PASS' : 'FAIL';
  console.log(`${mark} ${row.ratio.toFixed(2).padStart(5)} (>=${row.min}) ${row.label} | ${row.fgColor} on ${row.bgColor}`);
}
console.log('--- 参考（无硬阈值）');
for (const row of info) console.log(`${row.ratio.toFixed(2).padStart(5)} ${row.label} | ${row.fgColor} on ${row.bgColor}`);
console.log(`written ${name}; ${output.summary.passed}/${output.summary.total} passed`);
process.exitCode = failed.length ? 1 : 0;
