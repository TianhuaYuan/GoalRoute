// 2026-11-14 可访问性：全站键盘遍历 + 焦点可见性取证。
// 十页 × {dark, light}：逐页 Tab 到焦点离开页面，记录可聚焦元素、Tab 顺序、焦点陷阱、Esc 关浮层。
// 另在 tasks / board / calendar 三页截取带焦点的截图。
//
// 用法（PowerShell）：
//   $env:THEME="dark";  node keyboard-scan.mjs
//   $env:THEME="light"; node keyboard-scan.mjs
import { spawn } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';

const HERE = dirname(fileURLToPath(import.meta.url));
const CHROME = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = Number(process.env.CDP_PORT || 9493);
const BASE = process.env.BASE_URL || 'http://127.0.0.1:8080';
const OUT = process.env.OUT_DIR || HERE;
const THEME = process.env.THEME === 'light' ? 'light' : 'dark';
const PROFILE = join(tmpdir(), `goalroute-kbd-${PORT}`);
mkdirSync(OUT, { recursive: true });
rmSync(PROFILE, { recursive: true, force: true });

const ROUTES = [
  { key: 'login', path: '/login', public: true },
  { key: 'goals', path: '/goals' },
  { key: 'goal-detail', path: '/goals/{goal}' },
  { key: 'board', path: '/goals/{goal}/board' },
  { key: 'tasks', path: '/goals/{goal}/tasks' },
  { key: 'execution', path: '/goals/{goal}/execution' },
  { key: 'planning', path: '/goals/{goal}/planning' },
  { key: 'calendar', path: '/goals/{goal}/calendar' },
  { key: 'proposals', path: '/goals/{goal}/proposals' },
  { key: 'sessions', path: '/goals/{goal}/sessions' },
];

const SHOT_KEYS = new Set((process.env.SHOT_PAGES || 'tasks,board,calendar').split(','));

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

async function ev(c, expression) {
  const r = await c.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
  return r.result?.value;
}

const READY = `(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  for (let i = 0; i < 60; i += 1) {
    const main = document.querySelector('main');
    const busy = document.querySelector('[aria-busy="true"]');
    const skeletons = document.querySelectorAll('[data-slot="skeleton"], .animate-pulse');
    if (main && !busy && skeletons.length === 0) { await sleep(350); return true; }
    await sleep(200);
  }
  return false;
})()`;

const FOCUSABLE_COUNT = `(() => {
  const sel = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"]), summary';
  return [...document.querySelectorAll(sel)].filter((el) => {
    const r = el.getBoundingClientRect();
    const s = getComputedStyle(el);
    return r.width > 1 && r.height > 1 && s.visibility !== 'hidden' && s.display !== 'none';
  }).length;
})()`;

const ACTIVE = `(() => {
  const el = document.activeElement;
  if (!el || el === document.body || el === document.documentElement) return { body: true };
  const r = el.getBoundingClientRect();
  const cs = getComputedStyle(el);
  const name = (el.getAttribute('aria-label') || el.innerText || el.getAttribute('placeholder') || el.getAttribute('title') || '').trim().replace(/\\s+/g, ' ').slice(0, 80);
  let clippedBy = null;
  let p = el.parentElement;
  while (p && p !== document.body) {
    const s = getComputedStyle(p);
    if (/(hidden|auto|scroll|clip)/.test(s.overflow + s.overflowX + s.overflowY)) {
      const pr = p.getBoundingClientRect();
      if (r.right > pr.right - 1 || r.left < pr.left + 1 || r.bottom > pr.bottom - 1 || r.top < pr.top + 1) {
        clippedBy = (p.className || p.tagName).toString().slice(0, 70);
        break;
      }
    }
    p = p.parentElement;
  }
  return {
    tag: el.tagName,
    role: el.getAttribute('role'),
    name,
    type: el.getAttribute('type'),
    tabindex: el.tabIndex,
    focusVisible: el.matches(':focus-visible'),
    outline: cs.outlineStyle === 'none' ? 'none' : cs.outlineStyle + ' ' + cs.outlineWidth + ' ' + cs.outlineColor,
    boxShadow: cs.boxShadow === 'none' ? 'none' : cs.boxShadow.slice(0, 90),
    rect: { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) },
    offscreen: r.bottom < 0 || r.top > window.innerHeight,
    clippedBy,
  };
})()`;

async function pressTab(c) {
  await c.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9, nativeVirtualKeyCode: 9 });
  await c.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9, nativeVirtualKeyCode: 9 });
  await delay(40);
}

async function pressKey(c, key, code, vk, modifiers = 0) {
  await c.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk, modifiers });
  await c.send('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk, modifiers });
  await delay(250);
}

/** 打开命令面板（Ctrl+K）→ Esc，验证浮层可关闭。 */
async function escProbe(c) {
  await c.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'k', code: 'KeyK', windowsVirtualKeyCode: 75, nativeVirtualKeyCode: 75, modifiers: 2 });
  await c.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'k', code: 'KeyK', windowsVirtualKeyCode: 75, nativeVirtualKeyCode: 75, modifiers: 2 });
  await delay(400);
  const opened = await ev(c, `!!document.querySelector('[role="dialog"]')`);
  if (!opened) return { opened: false, closed: null };
  await pressKey(c, 'Escape', 'Escape', 27);
  const closed = await ev(c, `!document.querySelector('[role="dialog"]')`);
  return { opened: true, closed };
}

/** 任务页编辑弹窗：Tab 是否留在弹窗内、Esc 是否关闭并把焦点还给触发按钮。 */
async function dialogProbe(c) {
  const opened = await ev(c, `(() => {
    const trigger = document.querySelector('button[aria-label^="编辑"]');
    if (!trigger) return null;
    trigger.focus();
    trigger.click();
    return trigger.getAttribute('aria-label');
  })()`);
  if (!opened) return { opened: false };
  await delay(500);
  const inside = [];
  for (let i = 0; i < 12; i += 1) {
    await pressTab(c);
    inside.push(await ev(c, `!!(document.querySelector('[role="dialog"]') && document.querySelector('[role="dialog"]').contains(document.activeElement))`));
  }
  await pressKey(c, 'Escape', 'Escape', 27);
  await delay(300);
  const state = await ev(c, `(() => {
    const dialog = document.querySelector('[role="dialog"]');
    const el = document.activeElement;
    return { closed: !dialog, focusReturnedToTrigger: !!el && el.tagName === 'BUTTON' && (el.getAttribute('aria-label') || '').startsWith('编辑') };
  })()`);
  return { opened: true, trigger: opened, focusStayedInDialog: inside.every(Boolean), ...state };
}

async function login(c) {
  return ev(c, `(async () => {
    await fetch('/api/v1/auth/csrf', { credentials: 'include' });
    const raw = document.cookie.split('; ').find((x) => x.startsWith('XSRF-TOKEN='));
    const token = raw ? decodeURIComponent(raw.slice('XSRF-TOKEN='.length)) : '';
    const r = await fetch('/api/v1/auth/login', { method: 'POST', credentials: 'include',
      headers: { 'Content-Type': 'application/json', 'X-XSRF-TOKEN': token },
      body: JSON.stringify({ email: 'demo@goalroute.dev', password: 'DemoPass123!' }) });
    return r.status;
  })()`);
}

async function traverse(c) {
  const focusableCount = await ev(c, FOCUSABLE_COUNT);
  await ev(c, `document.body.focus()`);
  await pressTab(c);
  const sequence = [];
  let reachedBody = false;
  let repeatsFirst = false;
  const limit = Math.min(focusableCount * 2 + 10, 260);
  for (let i = 0; i < limit; i += 1) {
    const active = await ev(c, ACTIVE);
    if (active.body) {
      reachedBody = true;
      break;
    }
    if (sequence.length && JSON.stringify(active.rect) === JSON.stringify(sequence[0].rect) && sequence.length >= focusableCount) {
      repeatsFirst = true;
      break;
    }
    sequence.push(active);
    await pressTab(c);
  }
  const names = sequence.map((s) => `${s.tag.toLowerCase()}${s.type ? `[${s.type}]` : ''}:${s.name || '(无名)'}`);
  const dup = names.length !== new Set(names).size;
  return {
    focusableCount,
    tabStops: sequence.length,
    reachedEndOfDocument: reachedBody,
    trapped: !reachedBody && !repeatsFirst,
    repeatsFirst,
    duplicateNames: dup,
    invisibleFocus: sequence.filter((s) => s.focusVisible && s.outline === 'none' && s.boxShadow === 'none').map((s) => s.name),
    clipped: sequence.filter((s) => s.clippedBy).map((s) => ({ name: s.name, clippedBy: s.clippedBy })),
    offscreenStops: sequence.filter((s) => s.offscreen).length,
    sequence,
  };
}

async function run() {
  const chrome = spawn(CHROME, [
    '--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${PROFILE}`,
    '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--hide-scrollbars',
    '--window-size=1440,900', 'about:blank',
  ], { stdio: 'ignore' });
  const report = { capturedAt: new Date().toISOString(), base: BASE, theme: THEME, viewport: '1440x900', pages: {} };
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
    await c.send('Emulation.setFocusEmulationEnabled', { enabled: true });
    await c.send('Page.bringToFront');

    await c.send('Page.navigate', { url: `${BASE}/login` });
    await delay(1000);
    await ev(c, `localStorage.setItem('goalroute-theme','${THEME}')`);

    // 登录页先遍历（未登录状态）
    await ev(c, READY);
    report.pages.login = await traverse(c);
    console.log('login', report.pages.login.focusableCount, 'stops:', report.pages.login.tabStops);

    const loginStatus = await login(c);
    report.loginStatus = loginStatus;
    const goals = await ev(c, `(async () => { const r = await fetch('/api/v1/goals', { credentials: 'include' }); return (await r.json()).map((g) => ({ id: g.goalId || g.id, title: g.title })); })()`);
    const goal = goals.find((g) => g.title.includes('八周 Python')) || goals[0];

    for (const route of ROUTES.filter((r) => !r.public)) {
      const path = route.path.replace('{goal}', goal.id);
      await ev(c, `localStorage.setItem('goalroute-theme','${THEME}')`);
      await c.send('Page.navigate', { url: `${BASE}${path}` });
      await delay(900);
      await ev(c, READY);
      // 长跑期间偶发会话丢失会落到 /login，重新登录后再采这一页。
      if ((await ev(c, `location.pathname`)) === '/login') {
        await login(c);
        await c.send('Page.navigate', { url: `${BASE}${path}` });
        await delay(900);
        await ev(c, READY);
      }
      const result = await traverse(c);
      result.esc = await escProbe(c);
      if (route.key === 'tasks') result.editDialog = await dialogProbe(c);
      report.pages[route.key] = result;
      console.log(route.key, 'focusables:', result.focusableCount, 'stops:', result.tabStops, 'trap:', result.trapped, 'esc:', JSON.stringify(result.esc));

      if (SHOT_KEYS.has(route.key)) {
        // 重新加载后 Tab 到第 6 个（约表格排序/行内操作区）再截图，证明 ring 未被吃掉。
        await c.send('Page.navigate', { url: `${BASE}${path}` });
        await delay(900);
        await ev(c, READY);
        await ev(c, `document.body.focus()`);
        const shotTabs = Number(process.env.SHOT_TABS || { tasks: 36, board: 34, calendar: 24 }[route.key] || 20);
        for (let i = 0; i < shotTabs; i += 1) await pressTab(c);
        const focused = await ev(c, ACTIVE);
        const shot = await c.send('Page.captureScreenshot', { format: 'png' });
        const file = join(OUT, `focus-${route.key}-${THEME}.png`);
        writeFileSync(file, Buffer.from(shot.data, 'base64'));
        report.pages[route.key].screenshot = { file, focused: focused.name, focusVisible: focused.focusVisible, outline: focused.outline, boxShadow: focused.boxShadow };
        console.log('  screenshot', file, '| focused:', focused.name);
      }
    }

    const file = join(OUT, `keyboard-${THEME}.json`);
    writeFileSync(file, `${JSON.stringify(report, null, 2)}\n`);
    console.log('wrote', file);
  } finally {
    chrome.kill();
  }
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
