// 2026-11-14 第三轮视觉验收：1440x900 与 1280x800 双宽截图 + 关键量测
// 只读：登录、导航、截图、读取 DOM 样式，不触发任何写接口。
import { spawn } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';

const HERE = dirname(fileURLToPath(import.meta.url));
const CHROME = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = Number(process.env.CDP_PORT || 9460);
const BASE = process.env.BASE_URL || 'http://127.0.0.1:5173';
const OUT = process.env.OUT_DIR || HERE;
const TAG = process.env.TAG || 'after';
const EMAIL = process.env.DEMO_EMAIL || 'demo@goalroute.dev';
const PASSWORD = process.env.DEMO_PASSWORD || 'DemoPass123!';
const PROFILE = join(tmpdir(), `goalroute-cdp-r3-${PORT}`);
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
  const surface = rows[0] ? rows[0].querySelector('.board__spotlight') : null;
  const surfaceStyle = surface ? cs(surface, ['backgroundColor', 'borderTopWidth', 'borderTopColor', 'borderRadius', 'boxShadow']) : null;
  const metas = rows.slice(0, 12).map((el) => {
    const m = el.querySelector('.board__meta');
    if (!m) return null;
    const span = m.querySelector('span');
    return { text: (m.textContent || '').trim().slice(0, 28), cls: span ? span.className : '', color: span ? getComputedStyle(span).color : '' };
  }).filter(Boolean);  const titles = rows.slice(0, 12).map((el) => {
    const t = el.querySelector('.gr-inline-title');
    return t ? { text: t.textContent.trim().slice(0, 30), scrollW: t.scrollWidth, clientW: t.clientWidth, truncated: t.scrollWidth > t.clientWidth + 1 } : null;
  }).filter(Boolean);
  const col = document.querySelector('.board__col');
  const colStyle = col ? cs(col, ['backgroundColor', 'borderTopWidth', 'borderRadius', 'paddingLeft']) : null;
  const statusPill = document.querySelector('.board__status-select');
  const statusPillBox = statusPill ? rect(statusPill) : null;

  const table = main && main.querySelector('table');
  const tableBox = table ? rect(table) : null;
  const tableWrap = table ? table.parentElement : null;
  const tableFits = tableBox && tableWrap ? tableBox.w <= tableWrap.clientWidth + 1 : null;
  const criteriaCells = table ? Array.from(table.querySelectorAll('tbody tr')).slice(0, 3).map((tr) => {
    const td = tr.children[7];
    if (!td) return null;
    return { w: Math.round(td.getBoundingClientRect().width), scrollW: td.scrollWidth, clientW: td.clientWidth, truncated: td.scrollWidth > td.clientWidth + 1, text: (td.textContent || '').trim().slice(0, 24) };
  }).filter(Boolean) : [];
  const tableCard = document.querySelector('.gr-card');

  const band = main && main.querySelector('[role="img"]');
  const bandBox = band ? rect(band) : null;
  const bandText = band ? (band.innerText || '').replace(/\\s+/g, ' ').trim().slice(0, 200) : '';

  const firstCard = main && main.querySelector('.gr-card');
  const cardStyle = firstCard ? cs(firstCard, ['backgroundColor', 'borderTopWidth', 'borderTopColor', 'borderRadius', 'boxShadow']) : null;
  const sidebarFooter = document.querySelector('aside') ? (document.querySelector('aside').innerText || '').split('\\n').slice(-2).join(' / ') : null;
  const alert = document.querySelector('[role="status"]');
  const alertText = alert ? (alert.innerText || '').replace(/\\s+/g, ' ').trim().slice(0, 220) : null;
  const tones = Array.from(document.querySelectorAll('[data-tone]')).slice(0, 8).map((el) => ({ tone: el.getAttribute('data-tone'), ...cs(el, ['backgroundColor', 'color', 'borderTopColor']) }));

  const fontOf = (sel) => {
    const el = document.querySelector(sel);
    if (!el) return null;
    const s = getComputedStyle(el);
    return { sel, size: s.fontSize, lh: s.lineHeight };
  };
  const fonts = [
    'h1',
    'main .gr-label',
    'table th',
    'table td',
    '[data-testid="board-row"] .gr-inline-title',
    '[data-testid="board-row"] .board__meta',
    '.board__status-select',
    'aside nav a',
    '.gr-card h3',
    'main .gr-micro',
  ].map(fontOf).filter(Boolean);
  const focusCard = main && main.querySelector('.gr-card');
  const focusBoxes = focusCard
    ? Array.from(focusCard.querySelectorAll('dt,dd,p'))
        .map((el) => ({
          tag: el.tagName,
          text: (el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 16),
          size: getComputedStyle(el).fontSize,
          x: Math.round(el.getBoundingClientRect().x),
          y: Math.round(el.getBoundingClientRect().y),
        }))
        .slice(0, 24)
    : [];

  return {
    fonts,
    focusBoxes,
    path: location.pathname,
    h1: h1 ? h1.textContent.trim() : null,
    summary: summary ? summary.textContent.trim() : null,
    viewport: { w: window.innerWidth, h: viewportH },
    pageBg: getComputedStyle(document.body).backgroundColor,
    scrollH,
    lastBottom,
    lastEl,
    bottomGap: Math.max(0, viewportH - lastBottom),
    containerWidth: container ? Math.round(container.getBoundingClientRect().width) : null,
    board: { rows: rows.length, surfaceStyle, colStyle, titles, metas, statusPillBox },
    table: tableBox ? { width: tableBox.w, left: tableBox.x, fits: tableFits, criteriaCells } : null,
    tableCardStyle: tableCard ? cs(tableCard, ['backgroundColor', 'borderTopColor', 'boxShadow']) : null,
    cardStyle,
    band: bandBox ? { box: bandBox, text: bandText } : null,
    sidebarFooter,
    alertText,
    tones,
    bodyText: (document.body.innerText || '').replace(/\\s+/g, ' ').slice(0, 400),
  };
})()`;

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
    await c.send('Emulation.setDeviceMetricsOverride', {
      width: 1440,
      height: 900,
      deviceScaleFactor: 1,
      mobile: false,
    });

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
    console.log('goals', JSON.stringify(goals));
    const target8 = goals.find((g) => g.title.includes('八周 Python')) || goals[0];

    const routes = [
      { key: 'dashboard', path: '/dashboard' },
      { key: 'goals', path: '/goals' },
      { key: 'board', path: `/goals/${target8.id}/board` },
      { key: 'tasks', path: `/goals/${target8.id}/tasks` },
      { key: 'goal-detail', path: `/goals/${target8.id}` },
    ].filter((route) => !process.env.ONLY || process.env.ONLY.split(',').includes(route.key));

    const widths = [
      { key: '1440', w: 1440, h: 900 },
      { key: '1280', w: 1280, h: 800 },
    ];

    const report = {
      capturedAt: new Date().toISOString(),
      tag: TAG,
      base: BASE,
      loginStatus,
      goals,
      pages: {},
    };

    for (const width of widths) {
      await c.send('Emulation.setDeviceMetricsOverride', {
        width: width.w,
        height: width.h,
        deviceScaleFactor: 1,
        mobile: false,
      });
      report.pages[width.key] = {};
      for (const route of routes) {
        await evalIn(c, "localStorage.setItem('goalroute-theme','light')");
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
        await delay(1400);
        await evalIn(c, 'window.scrollTo(0,0)');
        await delay(250);
        const { data } = await c.send('Page.captureScreenshot', { format: 'png', fromSurface: true });
        writeFileSync(join(OUT, `${route.key}-${width.key}-${TAG}.png`), Buffer.from(data, 'base64'));
        const probe = await evalIn(c, PROBE);
        report.pages[width.key][route.key] = probe;
        if (route.key === 'tasks') {
          // 完成条件改为两行折行：量测单元格高度、是否仍有溢出、title 是否带全文
          const criteria = await evalIn(
            c,
            `Array.from(document.querySelectorAll('tbody tr')).slice(0, 6).map((tr) => {
              const td = tr.children[7];
              const span = td ? td.querySelector('span.line-clamp-2') : null;
              return {
                text: td ? (td.textContent || '').trim().slice(0, 18) : null,
                cellH: td ? Math.round(td.getBoundingClientRect().height) : null,
                spanH: span ? Math.round(span.getBoundingClientRect().height) : null,
                clipped: span ? span.scrollHeight > span.clientHeight + 1 : null,
                title: span ? span.getAttribute('title') : null,
              };
            })`,
          );
          console.log(`${route.key} ${width.key} criteria=${JSON.stringify(criteria)}`);
          const shot = await c.send('Page.captureScreenshot', { format: 'png', fromSurface: true });
          writeFileSync(join(OUT, `tasks-${width.key}-${TAG}-criteria.png`), Buffer.from(shot.data, 'base64'));
        }
        console.log(
          width.key,
          route.key,
          'bottomGap=' + probe.bottomGap,
          'rows=' + probe.board.rows,
          'scrollH=' + probe.scrollH,
        );
      }
    }
    writeFileSync(join(OUT, `measure-${TAG}.json`), JSON.stringify(report, null, 2));
    console.log('written', join(OUT, `measure-${TAG}.json`));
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
