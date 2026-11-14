// PR-A 验收汇总：读 metrics-1440 / metrics-1280，输出
//   ≥19px 文本节点数 / 字号分布 / 表格列数与实际宽度 / 是否横向溢出 / 标题层级
// 用法：node summarize.mjs
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const PAGES = [
  'login',
  'goals',
  'goal-detail',
  'board',
  'tasks',
  'execution',
  'planning',
  'calendar',
  'proposals',
  'sessions',
  'settings-model',
  'goal-new',
  'dashboard',
];

function load(width, page) {
  try {
    return JSON.parse(readFileSync(join(HERE, `metrics-${width}`, `${page}.json`), 'utf8'));
  } catch {
    return null;
  }
}

function bigText(metrics) {
  if (!metrics) return 0;
  return metrics.fonts
    .filter((entry) => Number(entry.k.split('/')[0]) >= 19)
    .reduce((sum, entry) => sum + entry.v, 0);
}

function sizeHistogram(metrics) {
  if (!metrics) return '';
  const map = new Map();
  for (const entry of metrics.fonts) {
    const size = Number(entry.k.split('/')[0]);
    map.set(size, (map.get(size) || 0) + entry.v);
  }
  return [...map.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([size, count]) => `${size}:${count}`)
    .join(' ');
}

function tableInfo(metrics) {
  const table = metrics?.table;
  if (!table) return { cols: null, width: null, overflow: false };
  const overflow =
    (table.wrapperScrollWidth ?? 0) > (table.wrapperWidth ?? 0) + 1 ||
    (table.pageScrollWidth ?? 0) > (table.pageClientWidth ?? 0) + 1;
  return { cols: table.cols, width: table.width, wrapper: table.wrapperWidth, overflow };
}

const rows = [];
for (const page of PAGES) {
  for (const width of [1440, 1280]) {
    const metrics = load(width, page);
    const t = tableInfo(metrics);
    rows.push({
      page,
      width,
      big: bigText(metrics),
      sizes: sizeHistogram(metrics),
      headings: metrics?.headings?.map((h) => `${h.tag}@${h.size}/${h.weight} ${h.text}`) ?? [],
      tableCols: t.cols,
      tableWidth: t.width,
      tableWrapper: t.wrapper,
      overflow: t.overflow,
    });
  }
}

const out = { generatedAt: new Date().toISOString(), rows };
writeFileSync(join(HERE, 'summary.json'), `${JSON.stringify(out, null, 2)}\n`);

for (const row of rows) {
  console.log(
    [
      row.width,
      row.page.padEnd(15),
      `≥19px=${String(row.big).padStart(2)}`,
      `sizes[${row.sizes}]`,
      row.tableCols === null
        ? ''
        : `table ${row.tableCols}列 ${row.tableWidth}px / 容器 ${row.tableWrapper}px${row.overflow ? ' ⚠溢出' : ''}`,
    ]
      .filter(Boolean)
      .join('  '),
  );
}

console.log('\nheadings');
for (const row of rows.filter((item) => item.width === 1440)) {
  console.log(row.page, '|', row.headings.join(' | '));
}

const files = readdirSync(HERE).filter((name) => name.startsWith('shots-'));
console.log('\nshot dirs:', files.join(', '));
