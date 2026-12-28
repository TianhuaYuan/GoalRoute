import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC_ROOT = join(process.cwd(), 'src');
const TOKEN_FILES = new Set(['shared/styles/tokens.css', 'theme.tsx']);

function walkSourceFiles(dir: string, acc: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) {
      if (name === 'test' || name === '__tests__') continue;
      walkSourceFiles(full, acc);
      continue;
    }
    if (!/\.(ts|tsx|css)$/.test(name)) continue;
    if (/\.(test|spec)\.(ts|tsx)$/.test(name)) continue;
    acc.push(full);
  }
  return acc;
}

function stripComments(text: string): string {
  return text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
}

describe('ADR-0017 前端审美零命中门禁', () => {
  const files = walkSourceFiles(SRC_ROOT);

  it('禁止在 tokens.css 之外写裸色或裸 ease 缓动', () => {
    const colorRe = /#[0-9a-fA-F]{3,8}\b|rgba?\([^)]+\)|hsla?\([^)]+\)/;
    const easeRe = /(?<![-\w])(?:ease-in-out|ease-in|ease-out|ease)(?![-\w:])/;
    const hits: string[] = [];

    for (const full of files) {
      const rel = relative(SRC_ROOT, full).replace(/\\/g, '/');
      if (TOKEN_FILES.has(rel)) continue;
      const clean = stripComments(readFileSync(full, 'utf8'));
      if (colorRe.test(clean)) hits.push(`raw_color:${rel}`);
      if (easeRe.test(clean)) hits.push(`raw_ease:${rel}`);
    }
    expect(hits).toEqual([]);
  });

  it('禁止粗左边框、原生控件、原生 title 属性、模糊玻璃与 emoji 图标', () => {
    const thickBlRe = /border-l-[348]|border-left(?:-width)?\s*:\s*[3-9]px/;
    const blurRe = /backdrop-blur|backdrop-filter\s*:\s*blur/;
    const selectRe = /<select\b/;
    const checkboxRe = /type=["']checkbox["']/;
    const confirmRe = /\bwindow\.(?:confirm|alert|prompt)\b|\b(?<!\.)confirm\(/;
    const htmlTitleRe =
      /<(?:button|a|span|div|p|h[1-6]|input|textarea|label|svg|path|li|td|th|tr|section|article|header|footer|nav|aside|main|img|i)\b[^>]*?\btitle=/;
    const emojiRe = /[\u{1F300}-\u{1FAFF}\u2600-\u27BF]/u;
    const hits: string[] = [];

    for (const full of files) {
      const rel = relative(SRC_ROOT, full).replace(/\\/g, '/');
      const clean = stripComments(readFileSync(full, 'utf8'));
      if (thickBlRe.test(clean)) hits.push(`thick_border_left:${rel}`);
      if (blurRe.test(clean)) hits.push(`backdrop_blur:${rel}`);
      if (full.endsWith('.tsx')) {
        if (selectRe.test(clean)) hits.push(`native_select:${rel}`);
        if (checkboxRe.test(clean)) hits.push(`native_checkbox:${rel}`);
        if (confirmRe.test(clean)) hits.push(`native_confirm:${rel}`);
        if (htmlTitleRe.test(clean)) hits.push(`native_title:${rel}`);
        if (emojiRe.test(clean)) hits.push(`emoji_icon:${rel}`);
      }
    }
    expect(hits).toEqual([]);
  });
});
