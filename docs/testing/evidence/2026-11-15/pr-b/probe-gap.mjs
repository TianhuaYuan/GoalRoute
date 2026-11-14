// PR-B 取证：量「页头标题底部 → 方案预览空态块顶部」的实际像素距离，并列出撑开空白的祖先链。
// 只读：只访问 :8080 的真实数据，不写产品代码。
// 用法：node probe-gap.mjs [--width=1440]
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
const WIDTH = Number((process.argv.find((a) => a.startsWith('--width=')) || '--width=1440').split('=')[1]);
const OUT = join(HERE, `gap-${WIDTH}.json`);
const PROFILE = join(tmpdir(), `goalroute-gap-${PORT}`);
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

const PROBE = `(() => {
  const main = document.querySelector('main') || document.body;
  const vis = (el) => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return r.width > 1 && r.height > 1 && s.display !== 'none' && s.visibility !== 'hidden'; };
  const h1 = [...main.querySelectorAll('h1')].filter(vis)[0];
  const header = h1 ? h1.closest('header') : null;
  const empty = [...main.querySelectorAll('[role="status"]')].filter(vis).find((el) => {
    const t = (el.innerText || '').trim();
    return t.includes('方案') && el.getBoundingClientRect().height > 80;
  }) || null;
  const r = (el) => el ? el.getBoundingClientRect() : null;
  const rect = (el) => { const b = r(el); return b ? { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height), top: Math.round(b.top), bottom: Math.round(b.bottom) } : null; };
  const firstChild = empty ? [...empty.children].find(vis) : null;
  const title = empty ? [...empty.querySelectorAll('[role="heading"]')][0] : null;

  const chain = [];
  let node = empty;
  while (node && node !== main && chain.length < 12) {
    const s = getComputedStyle(node);
    const b = r(node);
    chain.push({
      tag: node.tagName.toLowerCase(),
      cls: (node.getAttribute('class') || '').slice(0, 140),
      y: Math.round(b.y),
      h: Math.round(b.height),
      display: s.display,
      alignItems: s.alignItems,
      justifyContent: s.justifyContent,
      minHeight: s.minHeight,
      height: s.height,
      padding: s.padding,
      margin: s.margin,
      flex: s.flex,
      gap: s.gap,
    });
    node = node.parentElement;
  }

  return {
    viewport: { w: innerWidth, h: innerHeight },
    h1: { box: rect(h1), text: h1 ? h1.innerText.trim() : null },
    header: rect(header),
    empty: rect(empty),
    emptyFirstChild: rect(firstChild),
    emptyHeading: rect(title),
    gapHeaderTitleBottomToEmptyTop: h1 && empty ? Math.round(r(empty).top - r(h1).bottom) : null,
    gapHeaderBlockBottomToEmptyTop: header && empty ? Math.round(r(empty).top - r(header).bottom) : null,
    gapHeaderTitleBottomToVisibleTop: h1 && firstChild ? Math.round(r(firstChild).top - r(h1).bottom) : null,
    gapHeaderTitleBottomToEmptyHeading: h1 && title ? Math.round(r(title).top - r(h1).bottom) : null,
    chain,
  };
})()`;

async function run() {
  const chrome = spawn(CHROME, [
    '--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${PROFILE}`,
    '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--hide-scrollbars',
    `--window-size=${WIDTH},900`, '--force-device-scale-factor=1', '--lang=zh-CN', 'about:blank',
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
    await c.send('Emulation.setDeviceMetricsOverride', { width: WIDTH, height: 900, deviceScaleFactor: 1, mobile: false });
    await c.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] });

    await c.send('Page.navigate', { url: `${BASE}/login` });
    await delay(900);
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
    await ev(c, `localStorage.setItem('goalroute-theme','light'); localStorage.setItem('goalroute.api.entered','1'); sessionStorage.setItem('goalroute.demo.entered','1')`);
    await c.send('Page.navigate', { url: `${BASE}/goals/${goal.id}/planning` });
    await delay(2200);
    const where = await ev(c, 'location.pathname');
    console.log('at', where);
    const m = await ev(c, PROBE);
    writeFileSync(OUT, `${JSON.stringify({ goal, route: where, ...m }, null, 2)}\n`);
    console.log(JSON.stringify({ gapTitleToEmpty: m.gapHeaderTitleBottomToEmptyTop, gapTitleToVisible: m.gapHeaderTitleBottomToVisibleTop, h1: m.h1.box, empty: m.empty }, null, 1));
  } finally {
    chrome.kill();
  }
}

run().catch((e) => { console.error(e); process.exit(1); });
