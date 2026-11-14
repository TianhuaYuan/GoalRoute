// 2026-11-14 三页补测：/dashboard、/goals/:id/board、/goals/:id/calendar
// 复用 2026-11-08 acceptance.mjs 的 CDP 直连方式（无 Playwright 依赖）。
// 产出：console-check.json（console 错误、页面异常、>=400 响应、关键 DOM 数字）
import { spawn } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';

const HERE = dirname(fileURLToPath(import.meta.url));
const CHROME = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = Number(process.env.CDP_PORT || 9410);
const BASE = process.env.BASE_URL || 'http://127.0.0.1:8080';
const EMAIL = process.env.DEMO_EMAIL || 'demo@goalroute.dev';
const PASSWORD = process.env.DEMO_PASSWORD || 'DemoPass123!';
const PROFILE = join(tmpdir(), 'goalroute-cdp-console');
mkdirSync(HERE, { recursive: true });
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
    this.listeners = [];
    this.ws.onmessage = (event) => {
      const msg = JSON.parse(event.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(`${msg.error.code}: ${msg.error.message}`));
        else resolve(msg.result);
      } else if (msg.method) {
        for (const fn of this.listeners) fn(msg);
      }
    };
  }
  on(fn) { this.listeners.push(fn); }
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

const ROUTES = JSON.parse(process.env.ROUTES || '[]');

async function main() {
  for (let i = 0; i < 120; i += 1) {
    try { if ((await fetch(`http://127.0.0.1:${PORT}/json/version`)).ok) break; } catch {}
    await delay(250);
  }
  const targets = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json();
  const target = targets.find((t) => t.type === 'page');
  const c = new Cdp(target.webSocketDebuggerUrl);
  await c.ready();
  await c.send('Page.enable');
  await c.send('Runtime.enable');
  await c.send('Network.enable');

  let bucket = { consoleErrors: [], exceptions: [], badResponses: [] };
  c.on((msg) => {
    if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
      bucket.consoleErrors.push(msg.params.args.map((a) => a.value ?? a.description ?? a.type).join(' ').slice(0, 300));
    }
    if (msg.method === 'Runtime.exceptionThrown') {
      bucket.exceptions.push((msg.params.exceptionDetails.exception?.description || msg.params.exceptionDetails.text || '').slice(0, 300));
    }
    if (msg.method === 'Network.responseReceived') {
      const { status, url } = msg.params.response;
      if (status >= 400) bucket.badResponses.push(`${status} ${url.replace(BASE, '')}`);
    }
  });

  await c.send('Page.navigate', { url: `${BASE}/login` });
  await delay(2500);
  const loginStatus = await evalIn(c, `(async () => {
    await fetch('/api/v1/auth/csrf', { credentials: 'include' });
    const m = document.cookie.match(/XSRF-TOKEN=([^;]+)/);
    const r = await fetch('/api/v1/auth/login', {
      method: 'POST', credentials: 'include',
      headers: { 'Content-Type': 'application/json', 'X-XSRF-TOKEN': m ? m[1] : '' },
      body: JSON.stringify({ email: ${JSON.stringify(EMAIL)}, password: ${JSON.stringify(PASSWORD)} }),
    });
    return r.status;
  })()`);
  console.log('login', loginStatus);

  const report = { capturedAt: new Date().toISOString(), loginStatus, pages: {} };
  for (const route of ROUTES) {
    bucket = { consoleErrors: [], exceptions: [], badResponses: [] };
    await c.send('Page.navigate', { url: `${BASE}${route.path}` });
    await delay(1200);
    for (let i = 0; i < 60; i += 1) {
      const ready = await evalIn(c, `!!document.querySelector('main') && !document.querySelector('[data-testid="delayed-skeleton"]')`);
      if (ready) break;
      await delay(250);
    }
    await delay(1500);
    const data = await evalIn(c, `(() => {
      const main = document.querySelector('main');
      const text = (main ? main.innerText : document.body.innerText).replace(/\\s+/g, ' ').trim();
      const q = (s) => Array.from(document.querySelectorAll(s));
      return {
        path: location.pathname + location.search,
        h1: (document.querySelector('main h1') || {}).textContent || '',
        textLength: text.length,
        text: text.slice(0, 1200),
        anchorValues: q('[data-testid="dash-anchor-value"]').map((e) => e.textContent.trim()),
        boardRows: q('[data-testid="board-row"]').length,
        boardRowTitles: q('[data-testid="board-row"]').map((e) => e.innerText.replace(/\\s+/g, ' ').slice(0, 40)),
        spineTasks: q('[data-testid="spine-task"]').length,
      };
    })()`);
    report.pages[route.key] = { ...data, ...bucket, consoleErrorCount: bucket.consoleErrors.length };
    console.log(route.key, 'h1=' + data.h1, 'boardRows=' + data.boardRows, 'consoleErrors=' + bucket.consoleErrors.length, 'bad=' + bucket.badResponses.length);
  }

  writeFileSync(join(HERE, 'console-check.json'), JSON.stringify(report, null, 2));
  console.log('written', join(HERE, 'console-check.json'));
}

main().catch((e) => { console.error('FAILED', e); process.exitCode = 1; }).finally(async () => {
  await delay(200);
  chrome.kill();
  // Chrome 退出瞬间仍可能占用 profile 目录，清理失败不影响证据产出
  try { rmSync(PROFILE, { recursive: true, force: true }); } catch {}
});
