// PR-B 截图：12 个页面 × 1440 / 1280，api 模式 + 真实数据 + 浅色主题。
// 用法：node shots.mjs
import { spawn } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';

const HERE = dirname(fileURLToPath(import.meta.url));
const CHROME = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = Number(process.env.CDP_PORT || 9531);
const BASE = process.env.BASE_URL || 'http://127.0.0.1:8080';
const WIDTHS = [1440, 1280];
const PROFILE = join(tmpdir(), `goalroute-shots-${PORT}`);
rmSync(PROFILE, { recursive: true, force: true });

class Cdp {
  constructor(url) {
    this.ws = new WebSocket(url);
    this.nextId = 1;
    this.pending = new Map();
    this.ws.onmessage = (e) => {
      const m = JSON.parse(e.data);
      if (m.id && this.pending.has(m.id)) {
        const { resolve, reject } = this.pending.get(m.id);
        this.pending.delete(m.id);
        m.error ? reject(new Error(`${m.error.code}: ${m.error.message}`)) : resolve(m.result);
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
    const sk = document.querySelectorAll('[data-slot="skeleton"], .animate-pulse');
    if (main && !busy && sk.length === 0) { await sleep(700); return true; }
    await sleep(200);
  }
  return false;
})()`;

async function shot(c, file) {
  const { data } = await c.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  writeFileSync(join(HERE, file), Buffer.from(data, 'base64'));
}

// 文案变长后最容易出的问题是「被容器裁掉」：找 main 里 overflow 非 visible 且横向溢出的叶子节点。
// truncate / line-clamp 是刻意截断，单独排除，其余都算缺陷候选。
const CLIP = `(() => {
  const out = [];
  for (const el of document.querySelectorAll('main *')) {
    if (el.children.length) continue;
    const text = (el.textContent || '').trim();
    if (!text) continue;
    const cls = typeof el.className === 'string' ? el.className : '';
    if (cls.includes('truncate') || cls.includes('line-clamp')) continue;
    const cs = getComputedStyle(el);
    if (cs.overflow === 'visible' || cs.overflowX === 'visible') continue;
    if (el.scrollWidth > el.clientWidth + 1) {
      out.push({ tag: el.tagName, cls: cls.slice(0, 60), text: text.slice(0, 24), sw: el.scrollWidth, cw: el.clientWidth });
    }
  }
  return out.slice(0, 6);
})()`;

async function run() {
  const chrome = spawn(CHROME, [
    '--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${PROFILE}`,
    '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--hide-scrollbars',
    '--window-size=1440,900', '--lang=zh-CN', 'about:blank',
  ], { stdio: 'ignore' });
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
    await ev(c, `(async () => {
      await fetch('/api/v1/auth/csrf', { credentials: 'include' });
      const raw = document.cookie.split('; ').find((x) => x.startsWith('XSRF-TOKEN='));
      const token = raw ? decodeURIComponent(raw.slice('XSRF-TOKEN='.length)) : '';
      await fetch('/api/v1/auth/login', { method: 'POST', credentials: 'include',
        headers: { 'Content-Type': 'application/json', 'X-XSRF-TOKEN': token },
        body: JSON.stringify({ email: 'demo@goalroute.dev', password: 'DemoPass123!' }) });
      return true;
    })()`);
    const goals = await ev(c, `(async () => { const r = await fetch('/api/v1/goals', { credentials: 'include' }); const j = await r.json(); return j.map((g) => ({ id: g.goalId || g.id, title: g.title })); })()`);
    const goal = goals.find((g) => g.title.includes('八周 Python')) || goals[0];
    await ev(c, `localStorage.setItem('goalroute-theme','light'); localStorage.setItem('goalroute.api.entered','1'); sessionStorage.setItem('goalroute.demo.entered','1')`);
    console.log('goal', goal.title);

    const pages = [
      ['dashboard', '/dashboard'],
      ['goals', '/goals'],
      ['goal-new', '/goals/new'],
      ['goal-detail', `/goals/${goal.id}`],
      ['tasks', `/goals/${goal.id}/tasks`],
      ['board', `/goals/${goal.id}/board`],
      ['calendar', `/goals/${goal.id}/calendar`],
      ['execution', `/goals/${goal.id}/execution`],
      ['planning', `/goals/${goal.id}/planning`],
      ['proposals', `/goals/${goal.id}/proposals`],
      ['sessions', `/goals/${goal.id}/sessions`],
      ['model', '/settings/model'],
    ];

    for (const width of WIDTHS) {
      mkdirSync(join(HERE, 'shots', String(width)), { recursive: true });
      await c.send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: false });
      for (const [name, path] of pages) {
        await c.send('Page.navigate', { url: `${BASE}${path}` });
        await delay(1200);
        const ok = await ev(c, READY);
        await shot(c, join('shots', String(width), `${name}.png`));
        const clipped = await ev(c, CLIP);
        console.log(width, name, ok ? 'ok' : 'timeout', await ev(c, 'location.pathname'));
        if (clipped.length) console.log(width, name, 'CLIPPED', JSON.stringify(clipped));
      }
    }

    // 登录页：登出后再拍
    await c.send('Network.enable');
    await c.send('Network.clearBrowserCookies');
    await c.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await ev(c, `localStorage.clear(); sessionStorage.clear()`);
    await c.send('Page.navigate', { url: `${BASE}/login` });
    await delay(1500);
    await ev(c, `localStorage.setItem('goalroute-theme','light')`);
    await c.send('Page.reload');
    await delay(1200);
    await shot(c, join('shots', '1440', 'login.png'));
    console.log('1440 login ok');
    console.log('done');
  } finally {
    chrome.kill();
  }
}

run().catch((e) => { console.error(e); process.exit(1); });
