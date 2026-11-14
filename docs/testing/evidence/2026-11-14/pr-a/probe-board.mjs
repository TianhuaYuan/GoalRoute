// 排查：看板页是否渲染，捕获 console/异常与正文长度。
import { spawn } from 'node:child_process';
import { join } from 'node:path';

const PORT = Number(process.env.CDP_PORT || 9551);
const BASE = 'http://localhost:8080';
const SETTLE = Number(process.env.SETTLE || 2500);
const PROFILE = join(process.env.TEMP || '.', `probe-board-${PORT}`);
const CHROME = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const delay = (ms) => new Promise((r) => setTimeout(r, ms));

class Cdp {
  constructor(url) {
    this.ws = new WebSocket(url);
    this.id = 0;
    this.pending = new Map();
    this.logs = [];
    this.ws.onmessage = (event) => {
      const msg = JSON.parse(event.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        msg.error ? reject(new Error(msg.error.message)) : resolve(msg.result);
      } else if (msg.method === 'Runtime.consoleAPICalled') {
        this.logs.push(`${msg.params.type}: ${msg.params.args.map((a) => a.value ?? a.description ?? '').join(' ')}`);
      } else if (msg.method === 'Runtime.exceptionThrown') {
        this.logs.push(`EXCEPTION: ${msg.params.exceptionDetails.exception?.description || msg.params.exceptionDetails.text}`);
      }
    };
  }
  ready() { return new Promise((r) => this.ws.addEventListener('open', r, { once: true })); }
  send(method, params = {}) {
    const id = (this.id += 1);
    this.ws.send(JSON.stringify({ id, method, params }));
    return new Promise((resolve, reject) => this.pending.set(id, { resolve, reject }));
  }
}

async function ev(c, expression) {
  const { result, exceptionDetails } = await c.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (exceptionDetails) throw new Error(exceptionDetails.exception?.description || exceptionDetails.text);
  return result.value;
}

const goal = process.argv[2];

async function main() {
  const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${PROFILE}`, '--no-first-run', '--disable-gpu', '--hide-scrollbars', '--window-size=1440,900', 'about:blank'], { stdio: 'ignore' });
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
      sessionStorage.setItem('goalroute.demo.entered','1');
      localStorage.setItem('goalroute-theme','light');
    })()`);
    await c.send('Page.navigate', { url: `${BASE}/goals/${goal}/board` });
    await delay(SETTLE);
    const state = await ev(c, `(() => ({
      path: location.pathname,
      mainLen: (document.querySelector('main')?.innerText || '').length,
      mainText: (document.querySelector('main')?.innerText || '').slice(0, 400),
      cards: document.querySelectorAll('[data-board-card]').length,
      cols: [...document.querySelectorAll('.board__col')].length,
      html: (document.querySelector('main')?.innerHTML || '').slice(0, 300)
    }))()`);
    console.log(JSON.stringify(state, null, 2));
    console.log('--- console ---');
    console.log(c.logs.slice(-30).join('\n'));
  } finally {
    chrome.kill();
  }
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
