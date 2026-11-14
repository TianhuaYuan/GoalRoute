// 2026-11-14 第六轮：全站巡检，只截图与量测，不改代码。
// 覆盖 9 个既有页面 × {1440x900, 1280x800} × {dark, light}。
// 用法：
//   $env:THEME="dark"; node capture.mjs
//   $env:THEME="light"; $env:ONLY="dashboard,goals"; node capture.mjs
import { spawn } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';

const HERE = dirname(fileURLToPath(import.meta.url));
const CHROME = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = Number(process.env.CDP_PORT || 9472);
const BASE = process.env.BASE_URL || 'http://127.0.0.1:5173';
const OUT = process.env.OUT_DIR || HERE;
const THEME = process.env.THEME === 'light' ? 'light' : 'dark';
const EMAIL = process.env.DEMO_EMAIL || 'demo@goalroute.dev';
const PASSWORD = process.env.DEMO_PASSWORD || 'DemoPass123!';
const PROFILE = join(tmpdir(), `goalroute-cdp-r6-${PORT}`);
mkdirSync(OUT, { recursive: true });
rmSync(PROFILE, { recursive: true, force: true });

const CHROME_ARGS = [
  '--headless=new',
  `--remote-debugging-port=${PORT}`,
  `--user-data-dir=${PROFILE}`,
  '--no-first-run',
  '--no-default-browser-check',
  '--disable-gpu',
  '--hide-scrollbars',
  '--window-size=1440,900',
  'about:blank',
];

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
  ready() {
    return new Promise((res, rej) => {
      this.ws.onopen = res;
      this.ws.onerror = rej;
    });
  }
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

// 巡检探针：除布局量测外，额外收集横向溢出与文字截断，便于判定"硬伤"。
const PROBE = `(() => {
  const vis = (el) => {
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    return r.width > 2 && r.height > 2 && cs.visibility !== 'hidden' && cs.display !== 'none';
  };
  const rect = (el) => { const r = el.getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height), bottom: Math.round(r.bottom) }; };
  const cs = (el, keys) => { const s = getComputedStyle(el); const out = {}; for (const k of keys) out[k] = s[k]; return out; };
  const label = (el) => el.tagName.toLowerCase() + (el.className && typeof el.className === 'string' ? '.' + el.className.trim().split(/\\s+/).slice(0, 2).join('.') : '');

  const main = document.querySelector('main');
  const h1 = main && main.querySelector('h1');
  const summary = main && main.querySelector('h1 + p');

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
      if (r.bottom > lastBottom) { lastBottom = r.bottom; lastEl = label(el); }
    }
  }

  const clipped = [];
  const spill = [];
  for (const el of document.querySelectorAll('body *')) {
    if (!vis(el)) continue;
    const s = getComputedStyle(el);
    if (s.position === 'fixed') continue;
    const r = el.getBoundingClientRect();
    if (r.right > window.innerWidth + 1 || r.left < -1) {
      spill.push({ el: label(el), ...rect(el), text: (el.textContent || '').trim().slice(0, 40) });
    }
    if (el.children.length === 0 && el.textContent && el.textContent.trim()) {
      if (el.scrollWidth > el.clientWidth + 2 && (s.textOverflow === 'ellipsis' || s.overflow === 'hidden' || s.overflowX === 'hidden')) {
        clipped.push({ el: label(el), text: el.textContent.trim().slice(0, 50), sw: el.scrollWidth, cw: el.clientWidth });
      }
    }
  }

  const rows = Array.from(document.querySelectorAll('[data-testid="board-row"]'));
  const table = main && main.querySelector('table');
  const tableBox = table ? rect(table) : null;
  const tableWrap = table ? table.parentElement : null;
  const tableFits = tableBox && tableWrap ? tableBox.w <= tableWrap.clientWidth + 1 : null;

  const body = getComputedStyle(document.body);
  const h1Style = h1 ? cs(h1, ['color', 'fontSize', 'lineHeight', 'fontWeight']) : null;
  const firstCard = main && main.querySelector('.gr-card');
  const cardStyle = firstCard ? cs(firstCard, ['backgroundColor', 'borderTopWidth', 'borderTopColor', 'borderRadius']) : null;

  const buttons = Array.from(document.querySelectorAll('button')).filter(vis).slice(0, 24).map((el) => ({
    text: (el.textContent || '').trim().slice(0, 24),
    ...cs(el, ['height', 'borderRadius', 'fontSize', 'borderTopWidth', 'backgroundColor']),
    w: Math.round(el.getBoundingClientRect().width),
  }));

  return {
    path: location.pathname,
    theme: document.documentElement.dataset.theme,
    darkClass: document.documentElement.classList.contains('dark'),
    viewport: { w: window.innerWidth, h: window.innerHeight },
    pageBg: body.backgroundColor,
    pageColor: body.color,
    scrollH: document.documentElement.scrollHeight,
    docOverflowX: document.documentElement.scrollWidth - window.innerWidth,
    lastBottom: Math.round(lastBottom),
    lastEl,
    bottomGap: Math.max(0, Math.round(window.innerHeight - lastBottom)),
    h1: h1 ? h1.textContent.trim() : null,
    h1Style,
    cardStyle,
    table: tableBox ? { width: tableBox.w, fits: tableFits } : null,
    boardRows: rows.length,
    clipped: clipped.slice(0, 16),
    spill: spill.slice(0, 16),
    buttons,
    bodyText: (document.body.innerText || '').replace(/\\s+/g, ' ').slice(0, 400),
  };
})()`;

const ROUTES = [
  { key: 'login', path: '/login' },
  { key: 'dashboard', path: '/dashboard' },
  { key: 'goals', path: '/goals' },
  { key: 'goal-detail', path: '/goals/{goal}' },
  { key: 'board', path: '/goals/{goal}/board' },
  { key: 'tasks', path: '/goals/{goal}/tasks' },
  { key: 'execution', path: '/goals/{goal}/execution' },
  { key: 'planning', path: '/goals/{goal}/planning' },
  { key: 'calendar', path: '/goals/{goal}/calendar' },
  { key: 'proposals', path: '/goals/{goal}/proposals' },
  { key: 'sessions', path: '/goals/{goal}/sessions' },
  { key: 'settings-model', path: '/settings/model' },
];

const WIDTHS = [
  { key: '1440', w: 1440, h: 900 },
  { key: '1280', w: 1280, h: 800 },
];

async function main() {
  const chrome = spawn(CHROME, CHROME_ARGS, { stdio: 'ignore' });
  try {
    for (let i = 0; i < 120; i += 1) {
      try {
        if ((await fetch(`http://127.0.0.1:${PORT}/json/version`)).ok) break;
      } catch {}
      await delay(250);
    }
    const target = await (await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' })).json();
    const c = new Cdp(target.webSocketDebuggerUrl);
    await c.ready();
    await c.send('Page.enable');
    await c.send('Runtime.enable');
    await c.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });

    await c.send('Page.navigate', { url: `${BASE}/login` });
    await delay(1200);
    // 先落主题再登录，避免深色首帧闪白
    await evalIn(c, `localStorage.setItem('goalroute-theme','${THEME}')`);
    const loginStatus = await evalIn(
      c,
      `(async () => {
        await fetch('/api/v1/auth/csrf', { credentials: 'include' });
        const raw = document.cookie.split('; ').find((x) => x.startsWith('XSRF-TOKEN='));
        const token = raw ? decodeURIComponent(raw.slice('XSRF-TOKEN='.length)) : '';
        const r = await fetch('/api/v1/auth/login', {
          method: 'POST', credentials: 'include',
          headers: { 'Content-Type': 'application/json', 'X-XSRF-TOKEN': token },
          body: JSON.stringify({ email: ${JSON.stringify(EMAIL)}, password: ${JSON.stringify(PASSWORD)} }),
        });
        return r.status;
      })()`,
    );
    console.log('login', loginStatus);

    const goals = await evalIn(
      c,
      `(async () => { const r = await fetch('/api/v1/goals', { credentials: 'include' }); const j = await r.json(); return j.map((g) => ({ id: g.goalId || g.id, title: g.title })); })()`,
    );
    const target8 = goals.find((g) => g.title.includes('八周 Python')) || goals[0];
    console.log('goals', goals.length, 'target', target8 && target8.title);

    const routes = ROUTES.map((r) => ({ ...r, path: r.path.replace('{goal}', target8.id) })).filter(
      (route) => !process.env.ONLY || process.env.ONLY.split(',').includes(route.key),
    );

    const report = { capturedAt: new Date().toISOString(), theme: THEME, base: BASE, loginStatus, goals, pages: {} };

    for (const width of WIDTHS) {
      await c.send('Emulation.setDeviceMetricsOverride', { width: width.w, height: width.h, deviceScaleFactor: 1, mobile: false });
      report.pages[width.key] = {};
      for (const route of routes) {
        await evalIn(c, `localStorage.setItem('goalroute-theme','${THEME}')`);
        await c.send('Page.navigate', { url: `${BASE}${route.path}` });
        await delay(900);
        for (let i = 0; i < 80; i += 1) {
          const ready = await evalIn(
            c,
            `!!document.querySelector('main') && !document.querySelector('[data-testid="delayed-skeleton"]') && !document.querySelector('[aria-busy="true"]')`,
          );
          if (ready) break;
          await delay(250);
        }
        await delay(1200);
        await evalIn(c, 'window.scrollTo(0,0)');
        await delay(250);
        const { data } = await c.send('Page.captureScreenshot', { format: 'png', fromSurface: true });
        writeFileSync(join(OUT, `${route.key}-${width.key}-${THEME}.png`), Buffer.from(data, 'base64'));
        const probe = await evalIn(c, PROBE);
        report.pages[width.key][route.key] = probe;
        console.log(
          width.key,
          route.key,
          'theme=' + probe.theme,
          'bg=' + probe.pageBg,
          'overflowX=' + probe.docOverflowX,
          'bottomGap=' + probe.bottomGap,
          'clipped=' + probe.clipped.length,
          'spill=' + probe.spill.length,
        );
      }
    }

    writeFileSync(join(OUT, `measure-${THEME}.json`), JSON.stringify(report, null, 2));
    console.log('written', join(OUT, `measure-${THEME}.json`));
    c.ws.close();
  } finally {
    await delay(200);
    chrome.kill();
    try {
      rmSync(PROFILE, { recursive: true, force: true });
    } catch {}
  }
}

main().catch((e) => {
  console.error('FAILED', e);
  process.exitCode = 1;
});
