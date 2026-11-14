// 从 metrics/*.json 抽取全站可见文案，按页面去重，输出 copy-strings.json（供人工逐条判留/改/删）。
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const out = {};
for (const f of readdirSync(join(HERE, 'metrics')).filter((x) => x.endsWith('.json'))) {
  const key = f.replace('.json', '');
  const m = JSON.parse(readFileSync(join(HERE, 'metrics', f), 'utf8'));
  out[key] = [...new Set((m.textAll || []).map((s) => s.replace(/\s+/g, ' ').trim()).filter(Boolean))];
}
writeFileSync(join(HERE, 'copy-strings.json'), `${JSON.stringify(out, null, 2)}\n`);

// 控制台速览：每页前 12 条
for (const [k, v] of Object.entries(out)) {
  console.log(`\n## ${k} (${v.length})`);
  v.slice(0, 14).forEach((s) => console.log(' -', s.slice(0, 110)));
}
