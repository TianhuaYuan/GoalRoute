// PR-B1 任务表宽度取证：1024 / 1180 / 1279 / 1440 四档实测 + 9 列展开态。
// 只读：不改产品代码，只访问 :8080 真实数据并把数字写回本目录。
//
// 用法（PowerShell，先跑 api 模式 build）：
//   node measure-table.mjs
// 环境变量：BASE_URL / CDP_PORT / CHROME_PATH
import { spawn } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';

const HERE = dirname(fileURLToPath(import.meta.url));
const CHROME = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = Number(process.env.CDP_PORT || 9521);
const BASE = process.env.BASE_URL || 'http://127.0.0.1:8080';
const WIDTHS = [1024, 1180, 1279, 1440];
const PROFILE = join(tmpdir(), `goalroute-b1-${PORT}`);
mkdirSync(HERE, { recursive: true });
rmSync(PROFILE, { recursive: true, force: true });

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

async function clickAt(c, x, y) {
  await c.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'none' });
  await c.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
  await c.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
}

const READY = `(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  for (let i = 0; i < 80; i += 1) {
    const main = document.querySelector('main');
    const busy = document.querySelector('[aria-busy="true"]');
    const skeletons = document.querySelectorAll('[data-slot="skeleton"], .animate-pulse');
    if (main && !busy && skeletons.length === 0) { await sleep(500); return true; }
    await sleep(200);
  }
  return false;
})()`;

const MEASURE = `(() => {
  const t = document.querySelector('main table');
  if (!t) return { error: 'no table' };
  const wrap = t.parentElement;
  const rect = t.getBoundingClientRect();
  const wrect = wrap.getBoundingClientRect();
  const heads = [...t.querySelectorAll('thead th')].map((el) => ({
    text: el.innerText.trim(),
    w: Math.round(el.getBoundingClientRect().width),
  }));
  const idx = heads.findIndex((h) => h.text === '完成条件');
  const firstRow = t.querySelector('tbody tr');
  const cells = firstRow ? [...firstRow.children] : [];
  const cell = idx >= 0 ? cells[idx] : null;
  const clamp = cell ? cell.querySelector('.line-clamp-2') : null;
  const cs = clamp ? getComputedStyle(clamp) : null;
  const allClamps = [...t.querySelectorAll('tbody tr')]
    .map((tr) => (idx >= 0 ? tr.children[idx]?.querySelector('.line-clamp-2') : null))
    .filter(Boolean);
  const clampedCount = allClamps.filter((el) => el.scrollHeight > el.clientHeight + 1).length;
  return {
    viewport: innerWidth,
    docScrollWidth: document.documentElement.scrollWidth,
    docClientWidth: document.documentElement.clientWidth,
    pageOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    containerWidth: Math.round(wrect.width),
    containerClientWidth: wrap.clientWidth,
    containerScrollWidth: wrap.scrollWidth,
    containerOverflow: wrap.scrollWidth - wrap.clientWidth,
    containerHasHScroll: wrap.scrollWidth > wrap.clientWidth,
    tableWidth: Math.round(rect.width),
    tableOverflowInContainer: Math.round(rect.width) - wrap.clientWidth,
    columns: heads,
    columnCount: heads.length,
    criteriaColumnWidth: idx >= 0 ? heads[idx].w : null,
    criteriaCellHeight: cell ? Math.round(cell.getBoundingClientRect().height) : null,
    criteriaLines: cs ? cs.webkitLineClamp : null,
    criteriaClamped: clamp ? clamp.scrollHeight > clamp.clientHeight + 1 : null,
    criteriaClampedCount: clampedCount,
    criteriaRows: allClamps.length,
    rowHeight: firstRow ? Math.round(firstRow.getBoundingClientRect().height) : null,
  };
})()`;

async function shot(c, file) {
  const { data } = await c.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  writeFileSync(join(HERE, file), Buffer.from(data, 'base64'));
}

async function measure(c, width, label) {
  await c.send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: false });
  await delay(450);
  await ev(c, READY);
  const m = await ev(c, MEASURE);
  m.width = width;
  m.state = label;
  console.log(JSON.stringify({ width, state: label, ...m }));
  return m;
}

async function run() {
  const chrome = spawn(CHROME, [
    '--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${PROFILE}`,
    '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--hide-scrollbars',
    '--window-size=1440,900', '--force-device-scale-factor=1', '--lang=zh-CN', 'about:blank',
  ], { stdio: 'ignore' });

  const out = { capturedAt: new Date().toISOString(), base: BASE, states: [] };
  try {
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
    await delay(1200);
    const loginExpr = `(async () => {
      await fetch('/api/v1/auth/csrf', { credentials: 'include' });
      const raw = document.cookie.split('; ').find((x) => x.startsWith('XSRF-TOKEN='));
      const token = raw ? decodeURIComponent(raw.slice('XSRF-TOKEN='.length)) : '';
      const r = await fetch('/api/v1/auth/login', { method: 'POST', credentials: 'include',
        headers: { 'Content-Type': 'application/json', 'X-XSRF-TOKEN': token },
        body: JSON.stringify({ email: 'demo@goalroute.dev', password: 'DemoPass123!' }) });
      return r.status;
    })()`;
    console.log('login', await ev(c, loginExpr));
    const goals = await ev(c, `(async () => { const r = await fetch('/api/v1/goals', { credentials: 'include' }); const j = await r.json(); return j.map((g) => ({ id: g.goalId || g.id, title: g.title })); })()`);
    const goal = goals.find((g) => g.title.includes('八周 Python')) || goals[0];
    console.log('goal', goal?.title);
    await ev(c, `localStorage.setItem('goalroute-theme','light'); localStorage.setItem('goalroute.api.entered','1'); sessionStorage.setItem('goalroute.demo.entered','1')`);
    await c.send('Page.navigate', { url: `${BASE}/goals/${goal.id}/tasks` });
    await delay(2000);
    await ev(c, READY);

    // 六列（默认）：四档宽度
    for (const width of WIDTHS) {
      const m = await measure(c, width, '6 列（默认收起阶段/预计/提醒）');
      out.states.push(m);
      if (width === 1024 || width === 1440) await shot(c, `tasks-6col-${width}.png`);
    }

    // 九列：从「显示列」打开 阶段 / 预计分钟 / 提醒
    await c.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await delay(400);
    const trigger = await ev(c, `(() => { const b = document.querySelector('[aria-label="选择显示列"]'); if (!b) return null; const r = b.getBoundingClientRect(); return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) }; })()`);
    if (!trigger) throw new Error('找不到「显示列」按钮');
    await clickAt(c, trigger.x, trigger.y);
    await delay(600);
    for (const label of ['阶段', '预计分钟', '提醒']) {
      const point = await ev(c, `(() => {
        const items = [...document.querySelectorAll('[role="menuitemcheckbox"]')];
        const item = items.find((el) => el.innerText.trim() === ${JSON.stringify(label)});
        if (!item) return null;
        const r = item.getBoundingClientRect();
        return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) };
      })()`);
      if (!point) throw new Error(`找不到列开关：${label}`);
      await clickAt(c, point.x, point.y);
      await delay(450);
    }
    await c.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
    await c.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
    await delay(400);
    const active = await ev(c, `[...document.querySelectorAll('main table thead th')].map((el) => el.innerText.trim())`);
    console.log('active columns', active.join(' | '));

    for (const width of [1024, 1279, 1440]) {
      const m = await measure(c, width, '9 列（全开）');
      out.states.push(m);
      if (width === 1024) await shot(c, 'tasks-9col-1024.png');
    }

    writeFileSync(join(HERE, 'table-widths.json'), `${JSON.stringify(out, null, 2)}\n`);
    console.log('done');
  } finally {
    chrome.kill();
  }
}

run().catch((e) => { console.error(e); process.exit(1); });
