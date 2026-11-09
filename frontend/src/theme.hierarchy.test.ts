import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const css = readFileSync(join(process.cwd(), 'src/index.css'), 'utf8');
const LADDER = [12, 13, 14, 16, 20, 28];

describe('A12 字号阶梯', () => {
  it('主题令牌停在 12/13/14/16/20/28，不回到 antd，也不加 34px', () => {
    expect(css).toContain('--text-2xs: 12px');
    expect(css).toContain('--text-xs: 13px');
    expect(css).toContain('--text-sm: 14px');
    expect(css).toContain('--text-base: 14px');
    expect(css).toContain('--text-lg: 16px');
    expect(css).toContain('--text-xl: 20px');
    expect(css).toContain('--text-2xl: 28px');
    expect(css).toContain('--text-3xl: 28px');
    expect(css).toContain('--gr-text-xs: 12px');
    expect(css).toContain('--gr-text-sm: 14px');
    expect(css).toContain('--gr-text-md: 16px');
    expect(css).toContain('--gr-text-lg: 20px');
    expect(css).toContain('--gr-text-xl: 28px');
    expect(css).toContain('--gr-text-metric: 28px');
    expect(css).not.toMatch(/font-size:\s*34px/);
    expect(css).not.toMatch(/--(?:text|gr-text)-[^:]+:\s*34px/);
    expect(css).not.toMatch(/ConfigProvider|@ant-design|antd/);

    const sizes = [...css.matchAll(/font-size:\s*(\d+)px/g)].map((match) => Number(match[1]));
    expect(sizes.length).toBeGreaterThan(0);
    expect(sizes.filter((size) => !LADDER.includes(size))).toEqual([]);
  });

  it('看板列头用 16px/600，提示用 12px 弱化色，字号差至少 4px', () => {
    const title = css.match(/\.board__col-title\s*\{[^}]+\}/)?.[0] ?? '';
    const hint = css.match(/\.board__col-hint\s*\{[^}]+\}/)?.[0] ?? '';
    expect(title).toMatch(/font-size:\s*16px/);
    expect(title).toMatch(/font-weight:\s*600/);
    expect(title).toMatch(/color:\s*var\(--gr-ink\)/);
    expect(hint).toMatch(/font-size:\s*12px/);
    expect(hint).toMatch(/color:\s*var\(--gr-muted\)/);
  });

  it('页面标题、正文、指标分别落在 20 / 14 / 28', () => {
    const metric = css.match(/\.gr-metric\s*\{[^}]+\}/)?.[0] ?? '';
    expect(metric).toMatch(/font-size:\s*28px/);
    expect(metric).toMatch(/font-weight:\s*600/);
    expect(css).toMatch(/\.gr-body\s*\{[^}]*font-size:\s*14px/);
  });
});
