// 2026-11-14 第二轮视觉验收：1440x900 视口截图 + 关键量测
// 只读：登录、导航、截图、读取 DOM 样式，不触发任何写接口。
import { spawn } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';

const HERE = dirname(fileURLToPath(import.meta.url));
const CHROME = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = Number(process.env.CDP_PORT || 9450);
const BASE = process.env.BASE_URL || 'http://127.0.0.1:5173';
const OUT = process.env.OUT_DIR || HERE;
const TAG = process.env.TAG || 'before';
const EMAIL = process.env.DEMO_EMAIL || 'demo@goalroute.dev';
const PASSWORD = process.env.DEMO_PASSWORD || 'DemoPass123!';
const PROFILE = join(tmpdir(), `goalroute-cdp-r2-${PORT}`);
mkdirSync(OUT, { recursive: true });
rmSync(PROFILE, { recursive: true, force: true });

const chrome = spawn(CHROME, [
  '--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${PROFILE}`,
  '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--hide-scrollbars',
  '--window-size=1440,900', 'about:blank',
], { stdio: 'ignore' });

class Cdp {
  constructor(url) {
    this.ws = new WebSocket(url);
    this.nextId = 1;
    this.pending = new Map();
    this.ws.onmessage = (event) => {
      const msg = JSON.parse(event.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(`${msg.error.code}: ${msg.error.message}`));
        else resolve(msg.result);
      }
    };
  }
  ready() { return new Promise((res, rej) => { this.ws.onopen = res; this.ws.onerror = rej; }); }
  send(method, params = {}) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
}

async function evalIn(c, expression) {
  const r = await c.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.text ?? 'page eval failed');
  return r.result?.value;
}

const PROBE = `(() => {
  const vis = (el) => {
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    return r.width > 2 && r.height > 2 && cs.visibility !== 'hidden' && cs.display !== 'none';
  };
  const rect = (el) => { const r = el.getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height), bottom: Math.round(r.bottom) }; };
  const cs = (el, keys) => { const s = getComputedStyle(el); const out = {}; for (const k of keys) out[k] = s[k]; return out; };

  const main = document.querySelector('main');
  const container = main ? main.firstElementChild && main.firstElementChild.firstElementChild : null;
  const h1 = main && main.querySelector('h1');
  const summary = main && main.querySelector('h1 + p');
  const viewportH = window.innerHeight;

  // 页面内容底部：main 内所有可见元素的最大 bottom（不含固定定位）
  let lastBottom = 0;
  let lastEl = '';
  if (main) {
    for (const el of main.querySelectorAll('*')) {
      const closed = el.closest('details:not([open])');
      if (closed && el.tagName !== 'SUMMARY') continue;
      const s = getComputedStyle(el);
      if (s.position === 'fixed' || s.position === 'sticky') continue;
      if (!vis(el)) continue;
      const r = el.getBoundingClientRect();
      if (r.bottom > lastBottom) {
        lastBottom = r.bottom;
        lastEl = el.tagName + '.' + String(el.className || '').slice(0, 40);
      }
    }
  }
  const scrollH = document.documentElement.scrollHeight;

  const rows = Array.from(document.querySelectorAll('[data-testid="board-row"]'));
  const rowStyle = rows[0] ? cs(rows[0], ['backgroundColor', 'borderTopWidth', 'borderTopStyle', 'borderRadius', 'boxShadow']) : null;
  const surface = rows[0] ? rows[0].querySelector('.board__spotlight') : null;
  const surfaceStyle = surface ? cs(surface, ['backgroundColor', 'borderTopWidth', 'borderRadius', 'boxShadow']) : null;
  const titles = rows.slice(0, 12).map((el) => {
    const t = el.querySelector('.gr-inline-title');
    return t ? { text: t.textContent.trim().slice(0, 30), scrollW: t.scrollWidth, clientW: t.clientWidth, truncated: t.scrollWidth > t.clientWidth + 1 } : null;
  }).filter(Boolean);
  const col = document.querySelector('.board__col');
  const colStyle = col ? cs(col, ['backgroundColor', 'borderTopWidth', 'borderRadius', 'paddingLeft']) : null;

  const table = main && main.querySelector('table');
  const tableBox = table ? rect(table) : null;
  const criteriaCells = table ? Array.from(table.querySelectorAll('tbody tr')).slice(0, 3).map((tr) => {
    const td = tr.children[6];
    if (!td) return null;
    return { w: Math.round(td.getBoundingClientRect().width), scrollW: td.scrollWidth, clientW: td.clientWidth, truncated: td.scrollWidth > td.clientWidth + 1, text: (td.textContent || '').trim().slice(0, 24) };
  }).filter(Boolean) : [];

  const band = main && main.querySelector('[role="img"]');
  const bandBox = band ? rect(band) : null;
  const bandText = band ? (band.innerText || '').replace(/\\s+/g, ' ').trim().slice(0, 200) : '';

  return {
    path: location.pathname,
    h1: h1 ? h1.textContent.trim() : null,
    summary: summary ? summary.textContent.trim() : null,
    viewportH,
    scrollH,
    lastBottom,
    lastEl,
    bottomGap: Math.max(0, viewportH - lastBottom),
    containerWidth: container ? Math.round(container.getBoundingClientRect().width) : null,
    board: { rows: rows.length, rowStyle, surfaceStyle, colStyle, titles },
    table: tableBox ? { width: tableBox.w, left: tableBox.x, criteriaCells } : null,
    band: bandBox ? { box: bandBox, text: bandText } : null,
    bodyText: (document.body.innerText || '').replace(/\\s+/g, ' ').slice(0, 400),
  };
})()`;

async function main() {
  for (let i = 0; i < 120; i += 1) {
    try { if ((await fetch(`http://127.0.0.1:${PORT}/json/version`)).ok) break; } catch {}
    await delay(250);
  }
  const target = await (await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' })).json();
  const c = new Cdp(target.webSocketDebuggerUrl);
  await c.ready();
  await c.send('Page.enable');
  await c.send('Runtime.enable');
  await c.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });

  await c.send('Page.navigate', { url: `${BASE}/login` });
  await delay(1500);
  const loginStatus = await evalIn(c, `(async () => {
    await fetch('/api/v1/auth/csrf', { credentials: 'include' });
    const raw = document.cookie.split('; ').find((x) => x.startsWith('XSRF-TOKEN='));
    const token = raw ? decodeURIComponent(raw.slice('XSRF-TOKEN='.length)) : '';
    const r = await fetch('/api/v1/auth/login', {
      method: 'POST', credentials: 'include',
      headers: { 'Content-Type': 'application/json', 'X-XSRF-TOKEN': token },
      body: JSON.stringify({ email: ${JSON.stringify(EMAIL)}, password: ${JSON.stringify(PASSWORD)} }),
    });
    return r.status;
  })()`);
  console.log('login', loginStatus);

  const goals = await evalIn(c, `(async () => { const r = await fetch('/api/v1/goals', { credentials: 'include' }); const j = await r.json(); return j.map((g) => ({ id: g.goalId || g.id, title: g.title })); })()`);
  console.log('goals', JSON.stringify(goals));
  const target8 = goals.find((g) => g.title.includes('八周 Python')) || goals[0];

  const routes = [
    { key: 'dashboard', path: '/dashboard' },
    { key: 'goals', path: '/goals' },
    { key: 'board', path: `/goals/${target8.id}/board` },
    { key: 'tasks', path: `/goals/${target8.id}/tasks` },
  ].filter((route) => !process.env.ONLY || process.env.ONLY.split(',').includes(route.key));

  const report = { capturedAt: new Date().toISOString(), tag: TAG, base: BASE, loginStatus, goals, pages: {} };
  for (const route of routes) {
    await evalIn(c, "localStorage.setItem('goalroute-theme','light')");
    await c.send('Page.navigate', { url: `${BASE}${route.path}` });
    await delay(900);
    for (let i = 0; i < 60; i += 1) {
      const ready = await evalIn(c, `!!document.querySelector('main') && !document.querySelector('[data-testid="delayed-skeleton"]')`);
      if (ready) break;
      await delay(250);
    }
    await delay(1400);
    await evalIn(c, 'window.scrollTo(0,0)');
    await delay(250);
    const { data } = await c.send('Page.captureScreenshot', { format: 'png', fromSurface: true });
    writeFileSync(join(OUT, `${route.key}-${TAG}.png`), Buffer.from(data, 'base64'));
    const probe = await evalIn(c, PROBE);
    report.pages[route.key] = probe;
    console.log(route.key, 'bottomGap=' + probe.bottomGap, 'rows=' + probe.board.rows, 'summary=' + JSON.stringify(probe.summary));
  }
  writeFileSync(join(OUT, `measure-${TAG}.json`), JSON.stringify(report, null, 2));
  console.log('written', join(OUT, `measure-${TAG}.json`));
  c.ws.close();
}

main().catch((e) => { console.error('FAILED', e); process.exitCode = 1; }).finally(async () => {
  await delay(200);
  chrome.kill();
  try { rmSync(PROFILE, { recursive: true, force: true }); } catch {}
});
