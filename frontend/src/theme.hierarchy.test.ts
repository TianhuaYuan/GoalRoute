import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const css = readFileSync(join(process.cwd(), 'src/index.css'), 'utf8');
const LADDER = [12, 13, 16, 20, 24, 28];

describe('A12 字号阶梯', () => {
  it('主题令牌停在 12/13/16/20/24/28，不回到 antd，也不加 34px', () => {
    expect(css).toContain('--text-2xs: 12px');
    expect(css).toContain('--text-xs: 13px');
    expect(css).toContain('--text-sm: 13px');
    expect(css).toContain('--text-base: 13px');
    expect(css).toContain('--text-lg: 16px');
    expect(css).toContain('--text-xl: 20px');
    expect(css).toContain('--text-h2: 24px');
    expect(css).toContain('--text-2xl: 28px');
    expect(css).toContain('--text-3xl: 28px');
    expect(css).toContain('--gr-text-xs: 12px');
    expect(css).toContain('--gr-text-sm: 13px');
    expect(css).toContain('--gr-text-md: 16px');
    expect(css).toContain('--gr-text-lg: 20px');
    expect(css).toContain('--gr-text-h2: 24px');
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

  it('页面标题、正文、指标分别落在 28 / 13 / 28', () => {
    const metric = css.match(/\.gr-metric\s*\{[^}]+\}/)?.[0] ?? '';
    expect(metric).toMatch(/font-size:\s*28px/);
    expect(metric).toMatch(/font-weight:\s*600/);
    expect(css).toMatch(/\.gr-body\s*\{[^}]*font-size:\s*13px/);
  });

  it('12px 只给表头、单位、徽章，不再承载阶段副行与任务元信息', () => {
    const spineMeta = css.match(/\.spine__meta\s*\{[^}]+\}/)?.[0] ?? '';
    const taskMeta = css.match(/\.spine__task-meta\s*\{[^}]+\}/)?.[0] ?? '';
    expect(spineMeta).toMatch(/font-size:\s*13px/);
    expect(taskMeta).toMatch(/font-size:\s*13px/);

    const spine = readFileSync(join(process.cwd(), 'src/components/DetailSpine.tsx'), 'utf8');
    expect(spine).not.toContain('text-2xs');
  });

  it('表格容器不设 12px：表体靠 td 继承 13px，12px 只留在表头', () => {
    const dataTable = readFileSync(join(process.cwd(), 'src/components/DataTable.tsx'), 'utf8');
    const table = readFileSync(join(process.cwd(), 'src/components/ui/table.tsx'), 'utf8');
    const lineWith = (src: string, marker: string) =>
      src.split('\n').find((line) => line.includes(marker)) ?? '';

    const dataTableRow = lineWith(dataTable, 'border-collapse');
    const uiTableRow = lineWith(table, 'caption-bottom');
    expect(dataTableRow).toContain('text-xs');
    expect(dataTableRow).not.toContain('text-2xs');
    expect(uiTableRow).toContain('text-xs');
    expect(uiTableRow).not.toContain('text-2xs');
  });
});
