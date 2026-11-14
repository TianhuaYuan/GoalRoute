// 验证「显示列」：任务表默认 6 个数据列，打开后能补到 9 个数据列。
// 用法：node probe-columns.mjs（需要 8080 已登录态由脚本自己建立）
import { spawn } from 'node:child_process';
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.CDP_PORT || 9531);
const BASE = process.env.BASE_URL || 'http://localhost:8080';
const PROFILE = join(process.env.TEMP || '.', `probe-columns-${PORT}`);
const CHROME =
  process.env.CHROME_PATH ||
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

class Cdp {
  constructor(url) {
    this.ws = new WebSocket(url);
    this.id = 0;
    this.pending = new Map();
    this.ws.onmessage = (event) => {
      const msg = JSON.parse(event.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message));
        else resolve(msg.result);
      }
    };
  }
  ready() {
    return new Promise((resolve) => this.ws.addEventListener('open', resolve, { once: true }));
  }
  send(method, params = {}) {
    const id = (this.id += 1);
    this.ws.send(JSON.stringify({ id, method, params }));
    return new Promise((resolve, reject) => this.pending.set(id, { resolve, reject }));
  }
}

async function ev(c, expression) {
  const { result, exceptionDetails } = await c.send('Runtime.evaluate', {
    expression,
    awaitPromise: true,
    returnByValue: true,
  });
  if (exceptionDetails) throw new Error(exceptionDetails.text || 'evaluate failed');
  return result.value;
}

const headers = `(() => [...document.querySelectorAll('main table thead th')].map((th) => th.innerText.trim()).filter(Boolean))()`;

async function run() {
  const chrome = spawn(
    CHROME,
    [
      '--headless=new',
      `--remote-debugging-port=${PORT}`,
      `--user-data-dir=${PROFILE}`,
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-gpu',
      '--hide-scrollbars',
      '--window-size=1440,900',
      'about:blank',
    ],
    { stdio: 'ignore' },
  );
  try {
    for (let i = 0; i < 120; i += 1) {
      try {
        if ((await fetch(`http://127.0.0.1:${PORT}/json/version`)).ok) break;
      } catch {}
      await delay(250);
    }
    const target = await (
      await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' })
    ).json();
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
    await delay(1200);
    const status = await ev(
      c,
      `(async () => {
        await fetch('/api/v1/auth/csrf', { credentials: 'include' });
        const raw = document.cookie.split('; ').find((x) => x.startsWith('XSRF-TOKEN='));
        const token = raw ? decodeURIComponent(raw.slice('XSRF-TOKEN='.length)) : '';
        const r = await fetch('/api/v1/auth/login', { method: 'POST', credentials: 'include',
          headers: { 'Content-Type': 'application/json', 'X-XSRF-TOKEN': token },
          body: JSON.stringify({ email: 'demo@goalroute.dev', password: 'DemoPass123!' }) });
        return r.status;
      })()`,
    );
    const goals = await ev(
      c,
      `(async () => { const r = await fetch('/api/v1/goals', { credentials: 'include' }); const j = await r.json(); return j.map((g) => ({ id: g.goalId || g.id, title: g.title })); })()`,
    );
    await ev(c, `sessionStorage.setItem('goalroute.demo.entered','1')`);
    const goal = goals.find((g) => g.title.includes('八周 Python')) || goals[0];

    await c.send('Page.navigate', { url: `${BASE}/goals/${goal.id}/tasks` });
    await delay(1600);

    const before = await ev(c, headers);
    const rect = await ev(
      c,
      `(() => {
        const btn = [...document.querySelectorAll('button')].find((b) => b.innerText.trim() === '显示列');
        if (!btn) return null;
        const r = btn.getBoundingClientRect();
        return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) };
      })()`,
    );
    let opened = false;
    if (rect) {
      // Radix 的下拉用 pointerdown 打开；用真实鼠标事件而不是 el.click()。
      await c.send('Input.dispatchMouseEvent', {
        type: 'mousePressed',
        x: rect.x,
        y: rect.y,
        button: 'left',
        clickCount: 1,
      });
      await c.send('Input.dispatchMouseEvent', {
        type: 'mouseReleased',
        x: rect.x,
        y: rect.y,
        button: 'left',
        clickCount: 1,
      });
      opened = true;
    }
    await delay(500);
    const menu = await ev(
      c,
      `(() => [...document.querySelectorAll('[role="menuitemcheckbox"]')].map((el) => el.innerText.trim()))()`,
    );

    const toggled = [];
    for (const name of ['阶段', '预计分钟', '提醒']) {
      const itemRect = await ev(
        c,
        `(() => {
          const item = [...document.querySelectorAll('[role="menuitemcheckbox"]')].find((el) => el.innerText.trim() === ${JSON.stringify(name)});
          if (!item) return null;
          const r = item.getBoundingClientRect();
          return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) };
        })()`,
      );
      if (!itemRect) {
        toggled.push({ name, ok: false });
        continue;
      }
      await c.send('Input.dispatchMouseEvent', {
        type: 'mousePressed',
        x: itemRect.x,
        y: itemRect.y,
        button: 'left',
        clickCount: 1,
      });
      await c.send('Input.dispatchMouseEvent', {
        type: 'mouseReleased',
        x: itemRect.x,
        y: itemRect.y,
        button: 'left',
        clickCount: 1,
      });
      toggled.push({ name, ok: true });
      await delay(250);
    }
    await delay(300);
    const after = await ev(c, headers);

    const { data } = await c.send('Page.captureScreenshot', { format: 'png' });
    mkdirSync(join(HERE, 'shots-1440'), { recursive: true });
    writeFileSync(join(HERE, 'shots-1440', 'tasks-columns-open.png'), Buffer.from(data, 'base64'));

    const report = { loginStatus: status, goal, before, opened, menu, toggled, after };
    writeFileSync(join(HERE, 'columns-probe.json'), `${JSON.stringify(report, null, 2)}\n`);
    console.log(JSON.stringify(report, null, 2));
  } finally {
    chrome.kill();
  }
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
