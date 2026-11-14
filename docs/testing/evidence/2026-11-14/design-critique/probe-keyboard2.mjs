// 临时探针 5：键盘可达细节（日历事件、任务状态控件、显示列按钮的点击响应）。
import { spawn } from 'node:child_process';
import { rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';

const HERE = dirname(fileURLToPath(import.meta.url));
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = 9561;
const BASE = 'http://localhost:8080';
const PROFILE = join(tmpdir(), `gr-kbd2-${PORT}`);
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
    await c.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });
    await c.send('Page.navigate', { url: `${BASE}/login` }); await delay(1200);
    await ev(c, `localStorage.setItem('goalroute-theme','light')`);
    await c.send('Page.navigate', { url: `${BASE}/login` }); await delay(1200);
    await ev(c, `(async () => { await fetch('/api/v1/auth/csrf',{credentials:'include'}); const raw=document.cookie.split('; ').find(x=>x.startsWith('XSRF-TOKEN=')); const tk=raw?decodeURIComponent(raw.slice('XSRF-TOKEN='.length)):''; await fetch('/api/v1/auth/login',{method:'POST',credentials:'include',headers:{'Content-Type':'application/json','X-XSRF-TOKEN':tk},body:JSON.stringify({email:'demo@goalroute.dev',password:'DemoPass123!'})}); sessionStorage.setItem('goalroute.demo.entered','1'); })()`);
    const goals = await ev(c, `fetch('/api/v1/goals',{credentials:'include'}).then(r=>r.json())`);
    const g = goals.find((x) => x.title.includes('八周 Python')) || goals[0];

    await c.send('Page.navigate', { url: `${BASE}/goals/${g.goalId}/tasks` }); await delay(2600);
    out.tasks = await ev(c, `(() => {
      const status = [...document.querySelectorAll('main button, main select')].filter((el) => /状态|待办|进行中|已完成/.test(el.innerText || '') || el.getAttribute('aria-label') === '状态');
      const cols = document.querySelector('button[title="显示列"]');
      return {
        statusControls: status.slice(0, 4).map((el) => ({ tag: el.tagName, role: el.getAttribute('role'), tabIndex: el.tabIndex, text: (el.innerText || '').trim().slice(0, 12) })),
        columnButton: cols ? { tag: cols.tagName, tabIndex: cols.tabIndex } : null,
        editButtons: document.querySelectorAll('button[aria-label^="编辑"]').length,
      };
    })()`);
    out.latencyColumns = await ev(c, `(async () => {
      const btn = document.querySelector('button[title="显示列"]');
      if (!btn) return null;
      const t0 = performance.now();
      btn.click();
      for (let i = 0; i < 90; i++) {
        await new Promise((r) => requestAnimationFrame(r));
        if (document.querySelector('[role="menu"]')) return Math.round(performance.now() - t0);
      }
      return 'no-menu';
    })()`);

    await c.send('Page.navigate', { url: `${BASE}/goals/${g.goalId}/calendar` }); await delay(2600);
    out.calendar = await ev(c, `(() => {
      const nodes = [...document.querySelectorAll('main [class*="event"], main [data-event], main [role="button"]')];
      const withText = nodes.filter((n) => (n.innerText || '').trim().length > 1 && n.getBoundingClientRect().height < 40);
      return {
        candidates: withText.length,
        focusable: withText.filter((n) => n.tabIndex >= 0).length,
        sample: withText.slice(0, 6).map((n) => ({ tag: n.tagName, tab: n.tabIndex, text: n.innerText.trim().replace(/\\s+/g, ' ').slice(0, 22) })),
        cells: document.querySelectorAll('[role="gridcell"], td').length,
        clickableCells: [...document.querySelectorAll('[role="gridcell"], td')].filter((td) => td.onclick || td.querySelector('button,a')).length,
      };
    })()`);

    await c.send('Page.navigate', { url: `${BASE}/goals/${g.goalId}/board` }); await delay(2400);
    out.board = await ev(c, `(() => {
      const card = document.querySelector('[draggable="true"]');
      return {
        hasMenu: card ? card.querySelectorAll('button,a').length : null,
        cardHtmlBits: card ? card.outerHTML.slice(0, 260) : null,
      };
    })()`);

    writeFileSync(join(HERE, 'keyboard-probe.json'), `${JSON.stringify(out, null, 2)}\n`);
    console.log(JSON.stringify(out, null, 2));
  } finally { chrome.kill(); }
} catch (e) { console.error(e); process.exit(1); }
