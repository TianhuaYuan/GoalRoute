// 2026-11-14 可访问性基线/复跑：headless Chrome + CDP 注入 axe-core。
// 十页 × {dark, light}，真实数据（:8080 构建版 + 真实 backend）。
//
// 用法（PowerShell）：
//   $env:THEME="dark";  node axe-scan.mjs
//   $env:THEME="light"; node axe-scan.mjs
//   $env:ONLY="tasks,calendar"; node axe-scan.mjs
// 输出：$env:OUT_DIR 下的 axe-<theme>.json（默认本目录）
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';

const HERE = dirname(fileURLToPath(import.meta.url));
const CHROME = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = Number(process.env.CDP_PORT || 9482);
const BASE = process.env.BASE_URL || 'http://127.0.0.1:8080';
const OUT = process.env.OUT_DIR || HERE;
const THEME = process.env.THEME === 'light' ? 'light' : 'dark';
const EMAIL = process.env.DEMO_EMAIL || 'demo@goalroute.dev';
const PASSWORD = process.env.DEMO_PASSWORD || 'DemoPass123!';
const AXE = process.env.AXE_PATH || join(HERE, '..', '..', '..', '..', '..', 'frontend', 'node_modules', 'axe-core', 'axe.min.js');
const PROFILE = join(tmpdir(), `goalroute-axe-${PORT}`);
mkdirSync(OUT, { recursive: true });
rmSync(PROFILE, { recursive: true, force: true });

const AXE_SOURCE = readFileSync(AXE, 'utf8');

const CHROME_ARGS = [
  '--headless=new',
  `--remote-debugging-port=${PORT}`,
  `--user-data-dir=${PROFILE}`,
  '--no-first-run',
  '--no-default-browser-check',
  '--disable-gpu',
  '--hide-scrollbars',
  '--window-size=1440,900',
  '--force-device-scale-factor=1',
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
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
  return r.result?.value;
}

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
  // 补充页：不在十页矩阵内，用户点名的表单嫌疑页（仅显式 ONLY 时扫描）
  { key: 'goal-new', path: '/goals/new', extra: true },
  { key: 'settings-model', path: '/settings/model', extra: true },
];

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

const RUN_AXE = `(async () => {
  const results = await window.axe.run(document, {
    runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice'] },
    resultTypes: ['violations', 'incomplete'],
    reporter: 'v2',
  });
  return {
    violations: results.violations.map((v) => ({
      id: v.id,
      impact: v.impact,
      help: v.help,
      helpUrl: v.helpUrl,
      tags: v.tags,
      nodeCount: v.nodes.length,
      nodes: v.nodes.slice(0, 40).map((n) => ({
        target: n.target,
        html: (n.html || '').slice(0, 300),
        failureSummary: (n.failureSummary || '').slice(0, 400),
        checks: [...(n.any || []), ...(n.all || []), ...(n.none || [])]
          .filter((c) => c.message)
          .map((c) => ({ id: c.id, message: c.message, data: c.data })),
      })),
    })),
    incomplete: results.incomplete.map((v) => ({
      id: v.id,
      impact: v.impact,
      nodeCount: v.nodes.length,
      targets: v.nodes.slice(0, 20).map((n) => n.target),
    })),
  };
})()`;

async function installAxe(c) {
  // 每次导航后页面上下文重建，需重新注入。
  await c.send('Page.addScriptToEvaluateOnNewDocument', { source: AXE_SOURCE });
}

async function run() {
  const chrome = spawn(CHROME, CHROME_ARGS, { stdio: 'ignore' });
  const report = {
    capturedAt: new Date().toISOString(),
    base: BASE,
    theme: THEME,
    axeVersion: 'axe-core@' + JSON.parse(readFileSync(join(dirname(AXE), 'package.json'), 'utf8')).version,
    pages: {},
  };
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
    await installAxe(c);

    await c.send('Page.navigate', { url: `${BASE}/login` });
    await delay(1200);
    await evalIn(c, `localStorage.setItem('goalroute-theme','${THEME}')`);

    // 登录页在未登录状态下先扫，避免登录后被重定向。
    const loginOnly = (process.env.ONLY || '').split(',').filter(Boolean);
    const scanRoute = async (route, path) => {
      await evalIn(c, `localStorage.setItem('goalroute-theme','${THEME}')`);
      await c.send('Page.navigate', { url: `${BASE}${path}` });
      await delay(800);
      await evalIn(c, READY);
      await evalIn(c, AXE_SOURCE);
      const result = await evalIn(c, RUN_AXE);
      report.pages[route.key] = {
        url: `${BASE}${path}`,
        themeOnPage: await evalIn(c, `document.documentElement.dataset.theme || (document.documentElement.classList.contains('dark') ? 'dark' : 'light')`),
        violationTotal: result.violations.reduce((sum, v) => sum + v.nodeCount, 0),
        violations: result.violations,
        incomplete: result.incomplete,
      };
      console.log(
        route.key,
        'rules:', result.violations.length,
        'nodes:', report.pages[route.key].violationTotal,
        result.violations.map((v) => `${v.id}(${v.impact})x${v.nodeCount}`).join(' '),
      );
    };

    const loginRoute = ROUTES.find((r) => r.key === 'login');
    if (!loginOnly.length || loginOnly.includes('login')) {
      const path = '/login';
      await evalIn(c, `localStorage.setItem('goalroute-theme','${THEME}')`);
      await c.send('Page.navigate', { url: `${BASE}${path}` });
      await delay(1200);
      await evalIn(c, READY);
      await evalIn(c, AXE_SOURCE);
      const result = await evalIn(c, RUN_AXE);
      report.pages.login = {
        url: `${BASE}${path}`,
        themeOnPage: await evalIn(c, `document.documentElement.dataset.theme || (document.documentElement.classList.contains('dark') ? 'dark' : 'light')`),
        violationTotal: result.violations.reduce((sum, v) => sum + v.nodeCount, 0),
        violations: result.violations,
        incomplete: result.incomplete,
      };
      console.log('login rules:', result.violations.length, 'nodes:', report.pages.login.violationTotal);
    }
    void loginRoute;

    // 登录（:8080 经 nginx 代理 /api；localhost 属可信源，Secure cookie 可落地）。
    await c.send('Page.navigate', { url: `${BASE}/login` });
    await delay(900);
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
    report.loginStatus = loginStatus;
    console.log('login', loginStatus);

    const goals = await evalIn(
      c,
      `(async () => { const r = await fetch('/api/v1/goals', { credentials: 'include' }); const j = await r.json(); return j.map((g) => ({ id: g.goalId || g.id, title: g.title })); })()`,
    );
    const target8 = goals.find((g) => g.title.includes('八周 Python')) || goals[0];
    report.goal = target8;
    console.log('goals', goals.length, 'target', target8 && target8.title);

    const routes = ROUTES.filter((r) => !r.public && (!r.extra || loginOnly.includes(r.key)))
      .map((r) => ({ ...r, path: r.path.replace('{goal}', target8.id) }))
      .filter((r) => !loginOnly.length || loginOnly.includes(r.key));

    for (const route of routes) {
      await scanRoute(route, route.path);
    }

    const file = join(OUT, `axe-${THEME}.json`);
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
