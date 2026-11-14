// 2026-11-14 第五轮深色主题验收：九页 1440x900 + 四页 1280x800 截图与量测
// 只读：登录、切换主题、导航、截图、读取 DOM 样式，不触发任何写接口。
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
const PORT = Number(process.env.CDP_PORT || 9470);
const BASE = process.env.BASE_URL || 'http://127.0.0.1:5173';
const OUT = process.env.OUT_DIR || HERE;
const THEME = process.env.THEME === 'light' ? 'light' : 'dark';
const EMAIL = process.env.DEMO_EMAIL || 'demo@goalroute.dev';
const PASSWORD = process.env.DEMO_PASSWORD || 'DemoPass123!';
const PROFILE = join(tmpdir(), `goalroute-cdp-r5-${PORT}`);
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

// 把 CSS 变量挂到探针元素上，读回浏览器解析后的颜色；custom property 本身不会解析 color-mix。
const COLOR_PROBE = `(() => {
  const resolve = (token, prop) => {
    const el = document.createElement('div');
    el.style.position = 'fixed';
    el.style.left = '-9999px';
    el.style.width = '1px';
    el.style.height = '1px';
    el.style.setProperty(prop, 'var(' + token + ')');
    document.body.appendChild(el);
    void el.offsetHeight;
    const value = getComputedStyle(el).getPropertyValue(prop);
    el.remove();
    return value;
  };
  const tokens = [
    '--background','--foreground','--card','--card-foreground','--popover','--popover-foreground',
    '--primary','--primary-foreground','--muted','--muted-foreground','--accent','--accent-foreground',
    '--border','--input','--accent-strong','--hover','--sidebar','--sidebar-accent',
    '--gr-ink','--gr-slate','--gr-muted','--gr-hairline','--gr-rule','--gr-row-line','--gr-track','--gr-accent',
    '--gr-danger-fg','--gr-danger-bg','--gr-danger-border',
    '--gr-warning-fg','--gr-warning-bg','--gr-warning-border',
    '--gr-caution-fg','--gr-caution-bg','--gr-caution-border',
    '--gr-success-fg','--gr-success-bg','--gr-success-border',
    '--gr-status-todo','--gr-status-in-progress','--gr-status-blocked','--gr-status-completed',
    '--gr-board-col','--gr-card-border','--gr-card-border-hover'
  ];
  const expected = {
    '--gr-danger-fg': 'color','--gr-warning-fg': 'color','--gr-caution-fg': 'color','--gr-success-fg': 'color',
    '--foreground': 'color','--card-foreground': 'color','--muted-foreground': 'color','--popover-foreground': 'color',
    '--primary-foreground': 'color','--accent-foreground': 'color','--gr-ink': 'color','--gr-slate': 'color','--gr-muted': 'color',
    '--gr-status-todo': 'color','--gr-status-in-progress': 'color','--gr-status-blocked': 'color','--gr-status-completed': 'color',
  };
  const values = {};
  for (const token of tokens) {
    const isText = Boolean(expected[token]);
    values[token] = {
      resolved: resolve(token, isText ? 'color' : 'background-color'),
      asText: resolve(token, 'color'),
      asFill: resolve(token, 'background-color'),
    };
  }
  return { tokens: values, theme: document.documentElement.dataset.theme, darkClass: document.documentElement.classList.contains('dark') };
})()`;

const PROBE = `(() => {
  const vis = (el) => {
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    return r.width > 2 && r.height > 2 && cs.visibility !== 'hidden' && cs.display !== 'none';
  };
  const rect = (el) => { const r = el.getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height), bottom: Math.round(r.bottom) }; };
  const cs = (el, keys) => { const s = getComputedStyle(el); const out = {}; for (const k of keys) out[k] = s[k]; return out; };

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
      if (r.bottom > lastBottom) {
        lastBottom = r.bottom;
        lastEl = el.tagName + '.' + String(el.className || '').slice(0, 40);
      }
    }
  }

  const rows = Array.from(document.querySelectorAll('[data-testid="board-row"]'));
  const surface = rows[0] ? rows[0].querySelector('.board__spotlight') : null;
  const surfaceStyle = surface ? cs(surface, ['backgroundColor', 'borderTopWidth', 'borderTopColor', 'borderRadius', 'boxShadow']) : null;
  const col = document.querySelector('.board__col');
  const colStyle = col ? cs(col, ['backgroundColor', 'borderTopWidth', 'borderRadius']) : null;

  const table = main && main.querySelector('table');
  const tableBox = table ? rect(table) : null;
  const tableWrap = table ? table.parentElement : null;
  const tableFits = tableBox && tableWrap ? tableBox.w <= tableWrap.clientWidth + 1 : null;
  const tableRowStyle = table && table.querySelector('tbody tr') ? cs(table.querySelector('tbody tr'), ['borderBottomWidth','borderBottomColor','backgroundColor']) : null;

  const firstCard = main && main.querySelector('.gr-card');
  const cardStyle = firstCard ? cs(firstCard, ['backgroundColor', 'borderTopWidth', 'borderTopColor', 'borderRadius', 'boxShadow']) : null;
  const header = document.querySelector('header');
  const headerStyle = header ? cs(header, ['backgroundColor', 'borderBottomColor', 'boxShadow']) : null;
  const sidebar = document.querySelector('aside');
  const sidebarStyle = sidebar ? cs(sidebar, ['backgroundColor', 'borderRightColor']) : null;

  const body = getComputedStyle(document.body);
  const h1Style = h1 ? cs(h1, ['color', 'fontSize']) : null;
  const mutedEl = main && main.querySelector('.gr-label, .text-muted-foreground');
  const mutedStyle = mutedEl ? cs(mutedEl, ['color', 'fontSize']) : null;

  const tones = Array.from(document.querySelectorAll('[data-tone]')).slice(0, 12).map((el) => ({ tone: el.getAttribute('data-tone'), ...cs(el, ['backgroundColor', 'color', 'borderTopColor']) }));

  return {
    path: location.pathname,
    theme: document.documentElement.dataset.theme,
    darkClass: document.documentElement.classList.contains('dark'),
    colorScheme: document.documentElement.style.colorScheme,
    viewport: { w: window.innerWidth, h: window.innerHeight },
    pageBg: body.backgroundColor,
    pageColor: body.color,
    scrollH: document.documentElement.scrollHeight,
    lastBottom,
    bottomGap: Math.max(0, window.innerHeight - lastBottom),
    h1: h1 ? h1.textContent.trim() : null,
    h1Style,
    mutedStyle,
    headerStyle,
    sidebarStyle,
    cardStyle,
    tableRowStyle,
    board: { rows: rows.length, surfaceStyle, colStyle },
    table: tableBox ? { width: tableBox.w, fits: tableFits } : null,
    tones,
    bodyText: (document.body.innerText || '').replace(/\\s+/g, ' ').slice(0, 300),
  };
})()`;

const ROUTES = [
  { key: 'login', path: '/login' },
  { key: 'dashboard', path: '/dashboard' },
  { key: 'goals', path: '/goals' },
  { key: 'goal-detail', path: '/goals/{goal}' },
  { key: 'tasks', path: '/goals/{goal}/tasks' },
  { key: 'board', path: '/goals/{goal}/board' },
  { key: 'execution', path: '/goals/{goal}/execution' },
  { key: 'planning', path: '/goals/{goal}/planning' },
  { key: 'calendar', path: '/goals/{goal}/calendar' },
];

const FOCUS = new Set(['dashboard', 'goals', 'board', 'tasks']);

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
    await delay(1500);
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

    const widths = [
      { key: '1440', w: 1440, h: 900, all: true },
      { key: '1280', w: 1280, h: 800, all: false },
    ];

    const report = { capturedAt: new Date().toISOString(), theme: THEME, base: BASE, loginStatus, goals, pages: {} };

    for (const width of widths) {
      await c.send('Emulation.setDeviceMetricsOverride', { width: width.w, height: width.h, deviceScaleFactor: 1, mobile: false });
      report.pages[width.key] = {};
      for (const route of routes) {
        if (!width.all && !(THEME === 'dark' && FOCUS.has(route.key))) continue;
        await evalIn(c, `localStorage.setItem('goalroute-theme','${THEME}')`);
        await c.send('Page.navigate', { url: `${BASE}${route.path}` });
        await delay(900);
        for (let i = 0; i < 60; i += 1) {
          const ready = await evalIn(
            c,
            `!!document.querySelector('main') && !document.querySelector('[data-testid="delayed-skeleton"]')`,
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
        console.log(width.key, route.key, 'theme=' + probe.theme, 'bg=' + probe.pageBg, 'bottomGap=' + probe.bottomGap);
      }
    }

    // 命令面板单独留一张：验证选中态、分组标题与输入框在深色下可读
    if (process.env.SHOT_COMMAND === '1') {
      await c.send('Page.navigate', { url: `${BASE}/dashboard` });
      await delay(1500);
      await evalIn(
        c,
        `window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', code: 'KeyK', ctrlKey: true, bubbles: true }))`,
      );
      await delay(700);
      const { data } = await c.send('Page.captureScreenshot', { format: 'png', fromSurface: true });
      writeFileSync(join(OUT, `command-1440-${THEME}.png`), Buffer.from(data, 'base64'));
      console.log('command palette captured');
    }

    // token 解析值只在深色、1440、统计页采一次
    await c.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await evalIn(c, `localStorage.setItem('goalroute-theme','${THEME}')`);
    await c.send('Page.navigate', { url: `${BASE}/dashboard` });
    await delay(1400);
    report.tokens = await evalIn(c, COLOR_PROBE);

    if (process.env.SHOT_COMMAND !== '1') {
      writeFileSync(join(OUT, `measure-${THEME}.json`), JSON.stringify(report, null, 2));
      console.log('written', join(OUT, `measure-${THEME}.json`));
    }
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
