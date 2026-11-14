// PR-C 取证：四档视口（768 / 1024 / 1180 / 1440）逐页零横向溢出复核，
// 同时统计「页面区内面包屑」数量（应为 0）与顶栏路径是否仍在。
// 只读：只访问 :8080 的真实构建，不改产品代码。
//
// 用法（PowerShell，先跑 VITE_DATA_SOURCE=api npm run build）：
//   node measure-pages.mjs
// 环境变量：BASE_URL / CDP_PORT / CHROME_PATH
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
const WIDTHS = [768, 1024, 1180, 1440];
const PROFILE = join(tmpdir(), `goalroute-c-${PORT}`);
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
  const doc = document.documentElement;
  const main = document.querySelector('main');
  const crumbs = main ? main.querySelectorAll('nav[aria-label="breadcrumb"], nav[aria-label="面包屑"]').length : -1;
  const topBar = document.querySelector('header');
  return {
    viewport: innerWidth,
    docScrollWidth: doc.scrollWidth,
    docClientWidth: doc.clientWidth,
    pageOverflow: doc.scrollWidth - doc.clientWidth,
    pageCrumbs: crumbs,
    topBarCrumb: topBar ? (topBar.querySelector('nav')?.innerText || '').replace(/\\s+/g, ' ').trim() : '',
    h1: main?.querySelector('h1')?.innerText.trim() ?? null,
  };
})()`;

async function shot(c, file) {
  const { data } = await c.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  writeFileSync(join(HERE, file), Buffer.from(data, 'base64'));
}

async function measure(c, width, page) {
  await c.send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: false });
  await delay(450);
  await ev(c, READY);
  const m = await ev(c, MEASURE);
  console.log(JSON.stringify({ page, width, ...m }));
  return { page, width, ...m };
}

async function run() {
  const chrome = spawn(CHROME, [
    '--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${PROFILE}`,
    '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--hide-scrollbars',
    '--window-size=1440,900', '--force-device-scale-factor=1', '--lang=zh-CN', 'about:blank',
  ], { stdio: 'ignore' });

  const out = { capturedAt: new Date().toISOString(), base: BASE, widths: WIDTHS, states: [] };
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

    const pages = [
      { path: '/goals', name: '目标列表' },
      { path: `/goals/${goal.id}`, name: '目标详情' },
      { path: `/goals/${goal.id}/tasks`, name: '任务' },
      { path: `/goals/${goal.id}/board`, name: '看板' },
      { path: `/goals/${goal.id}/planning`, name: '方案预览' },
      { path: '/dashboard', name: '统计' },
    ];

    for (const page of pages) {
      await c.send('Page.navigate', { url: `${BASE}${page.path}` });
      await delay(1800);
      await ev(c, READY);
      for (const width of WIDTHS) {
        out.states.push(await measure(c, width, page.name));
      }
      if (page.name === '目标列表' || page.name === '统计') {
        await c.send('Emulation.setDeviceMetricsOverride', { width: 1024, height: 900, deviceScaleFactor: 1, mobile: false });
        await delay(400);
        await shot(c, `${page.name === '目标列表' ? 'goals' : 'dashboard'}-1024.png`);
      }
    }

    writeFileSync(join(HERE, 'page-overflow.json'), `${JSON.stringify(out, null, 2)}\n`);
    const bad = out.states.filter((s) => s.pageOverflow > 0);
    const crumbs = out.states.filter((s) => s.pageCrumbs > 0);
    console.log(`states=${out.states.length} overflow=${bad.length} pageCrumbs>0=${crumbs.length}`);
    console.log('done');
  } finally {
    chrome.kill();
  }
}

run().catch((e) => { console.error(e); process.exit(1); });
