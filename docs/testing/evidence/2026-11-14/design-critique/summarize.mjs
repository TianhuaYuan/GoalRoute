// 把 metrics/*.json 与 benchmark/*.json 压缩成一份对照速览（stdout，不写产品代码）。
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ORDER = ['login', 'goals', 'goal-detail', 'board', 'tasks', 'execution', 'planning', 'calendar', 'proposals', 'sessions', 'settings-model', 'goal-new'];

for (const key of ORDER) {
  let m;
  try { m = JSON.parse(readFileSync(join(HERE, 'metrics', `${key}.json`), 'utf8')); } catch { continue; }
  const s = m.scallop;
  console.log(`\n=== ${key}  (${m.route || '/'})  theme=${m.theme || '-'}`);
  console.log(`main ${s.main.w}x${s.main.h} pad=${s.mainPadding} | textL=${s.textLeft} textR=${s.textRight} textW=${s.textWidth} gutter L/R=${s.gutterLeft}/${s.gutterRight}`);
  console.log(`blocks=${m.blockCount} heights=[${m.blockHeights.join(',')}] gaps=[${m.gaps.join(',')}]`);
  console.log(`sizes=${m.distinctFontSizes.join('/')}`);
  console.log(`fonts=${m.fonts.slice(0, 8).map((f) => `${f.k}x${f.v}`).join(' ; ')}`);
  console.log(`textColors=${m.textColors.map((c) => `${c.k}(${c.v})`).join(' ')}`);
  console.log(`radius=${m.radiusCombos.slice(0, 5).map((r) => `${r.k}(${r.v})`).join(' ; ')}`);
  console.log(`buttons=${m.buttons.slice(0, 5).map((b) => `${b.k}(${b.v})`).join(' ; ')} | btnCount=${m.buttonCount} badges=${m.badgeCount}`);
  if (m.table) console.log(`table rows=${m.table.rows} rowHeights=${m.table.rowHeights} cols=${m.table.cols} header=${JSON.stringify(m.table.header.map((h) => `${h.text}:${h.align}`))}`);
  console.log(`headings=${m.headings.map((h) => `${h.tag}${h.size}/${h.weight}"${h.text}"`).join(' | ')}`);
}
console.log('\n\n########## BENCHMARK');
for (const f of readdirSync(join(HERE, 'benchmark')).filter((x) => x.endsWith('.json') && x !== 'index.json')) {
  const b = JSON.parse(readFileSync(join(HERE, 'benchmark', f), 'utf8'));
  console.log(`\n=== ${f}  ${b.url}`);
  console.log(`root ${b.root.w}x${b.root.h} gutters=${JSON.stringify(b.gutters)}`);
  console.log(`sizes=${b.fontSizes.join('/')}`);
  console.log(`fonts=${b.fonts.slice(0, 8).map((x) => `${x.k}x${x.v}`).join(' ; ')}`);
  console.log(`textColors=${b.textColors.slice(0, 6).map((c) => `${c.k}(${c.v})`).join(' ')}`);
  console.log(`radius=${b.radius.slice(0, 5).map((r) => `${r.k}(${r.v})`).join(' ; ')}`);
  console.log(`buttons=${b.buttons.slice(0, 5).map((x) => `${x.k}(${x.v})`).join(' ; ')}`);
  console.log(`rows=${b.rows.slice(0, 5).map((x) => `${x.k}(${x.v})`).join(' ; ')}`);
  console.log(`tableHeader=${JSON.stringify(b.tableHeader.slice(0, 6))}`);
}
