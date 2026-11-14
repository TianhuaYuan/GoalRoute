// 临时探针 4：结构量测（栅格列宽、卡片宽度、表单控件宽度、表格列宽），供版式账引用。
import { spawn } from 'node:child_process';
import { rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = 9551;
const BASE = 'http://localhost:8080';
const PROFILE = join(tmpdir(), `gr-struct-${PORT}`);
rmSync(PROFILE, { recursive: true, force: true });

class Cdp {
  constructor(url) {
    this.ws = new WebSocket(url); this.nextId = 1; this.pending = new Map();
    this.ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && this.pending.has(m.id)) { const { resolve, reject } = this.pending.get(m.id); this.pending.delete(m.id); m.error ? reject(new Error(JSON.stringify(m.error))) : resolve(m.result); } };
  }
  ready() { return new Promise((res, rej) => { this.ws.onopen = res; this.ws.onerror = rej; }); }
  send(method, params = {}) { const id = this.nextId++; return new Promise((resolve, reject) => { this.pending.set(id, { resolve, reject }); this.ws.send(JSON.stringify({ id, method, params })); }); }
}
const ev = async (c, expression) => {
  const r = await c.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
  return r.result?.value;
};

const STRUCT = `(() => {
  const vis = (el) => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return r.width > 1 && r.height > 1 && s.display !== 'none' && s.visibility !== 'hidden'; };
  const box = (el) => { const r = el.getBoundingClientRect(); return [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)]; };
  const main = document.querySelector('main') || document.body;
  const grids = [...main.querySelectorAll('*')].filter((el) => vis(el) && getComputedStyle(el).display.includes('grid')).slice(0, 6)
    .map((el) => ({ cls: (el.className || '').toString().slice(0, 46), cols: getComputedStyle(el).gridTemplateColumns, gap: getComputedStyle(el).gap, box: box(el), kids: [...el.children].filter(vis).map(box) }));
  const fields = [...main.querySelectorAll('input, select, textarea')].filter(vis).slice(0, 8).map((el) => ({ tag: el.tagName, type: el.type, w: Math.round(el.getBoundingClientRect().width), h: Math.round(el.getBoundingClientRect().height) }));
  const t = main.querySelector('table');
  const cols = t ? [...t.querySelectorAll('thead th')].filter(vis).map((el) => ({ t: el.innerText.trim().slice(0, 8), w: Math.round(el.getBoundingClientRect().width) })) : [];
  const aside = document.querySelector('aside');
  return {
    aside: aside ? box(aside) : null,
    main: box(main),
    grids,
    fields,
    tableCols: cols,
    cards: [...main.querySelectorAll('[data-slot="card"], [class*="card"]')].filter(vis).slice(0, 6).map((el) => ({ cls: (el.className || '').toString().slice(0, 40), box: box(el) })),
  };
})()`;

try {
  const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${PROFILE}`,
    '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--hide-scrollbars', '--window-size=1440,900', 'about:blank'], { stdio: 'ignore' });
  const out = {};
  try {
    for (let i = 0; i < 120; i++) { try { if ((await fetch(`http://127.0.0.1:${PORT}/json/version`)).ok) break; } catch {} await delay(250); }
    const t = await (await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' })).json();
    const c = new Cdp(t.webSocketDebuggerUrl); await c.ready();
    await c.send('Page.enable'); await c.send('Runtime.enable');
    await c.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await c.send('Page.navigate', { url: `${BASE}/login` }); await delay(1300);
    await ev(c, `localStorage.setItem('goalroute-theme','light')`);
    await c.send('Page.navigate', { url: `${BASE}/login` }); await delay(1200);
    await ev(c, `(async () => { await fetch('/api/v1/auth/csrf',{credentials:'include'}); const raw=document.cookie.split('; ').find(x=>x.startsWith('XSRF-TOKEN=')); const tk=raw?decodeURIComponent(raw.slice('XSRF-TOKEN='.length)):''; await fetch('/api/v1/auth/login',{method:'POST',credentials:'include',headers:{'Content-Type':'application/json','X-XSRF-TOKEN':tk},body:JSON.stringify({email:'demo@goalroute.dev',password:'DemoPass123!'})}); sessionStorage.setItem('goalroute.demo.entered','1'); })()`);
    const goals = await ev(c, `fetch('/api/v1/goals',{credentials:'include'}).then(r=>r.json())`);
    const g = goals.find((x) => x.title.includes('八周 Python')) || goals[0];
    for (const [k, p] of Object.entries({ 'goal-detail': `/goals/${g.goalId}`, board: `/goals/${g.goalId}/board`, execution: `/goals/${g.goalId}/execution`, 'settings-model': '/settings/model', 'goal-new': '/goals/new', calendar: `/goals/${g.goalId}/calendar` })) {
      await c.send('Page.navigate', { url: `${BASE}${p}` }); await delay(2200);
      out[k] = await ev(c, STRUCT);
      console.log(k, JSON.stringify(out[k]).slice(0, 900));
    }
    writeFileSync(join(HERE, 'structure.json'), `${JSON.stringify(out, null, 2)}\n`);
  } finally { chrome.kill(); }
} catch (e) { console.error(e); process.exit(1); }
