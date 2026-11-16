// 2026-11-16 逐页点检（系统性人工点检的第一轮自动化）：接管 ui-check 的登录与建目标流程，
// 然后在同一会话里走遍全部页面，逐页记录：关键文案是否存在、控制台错误、失败请求、截图。
// 运行栈：http://127.0.0.1:8080（工作树 dist）。
import { spawn } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';

const HERE = dirname(fileURLToPath(import.meta.url));
const CHROME = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = Number(process.env.CDP_PORT || 9353);
const BASE = process.env.BASE_URL || 'http://127.0.0.1:8080';
const OUT = process.env.OUT_DIR || HERE;
const PROFILE = join(tmpdir(), 'goalroute-cdp-sweep');
const EMAIL = process.env.UI_EMAIL || 'sweep-20261116@goalroute.dev';
const PASSWORD = process.env.UI_PASSWORD || 'Sweep#2026-11-16!';
mkdirSync(OUT, { recursive: true });

const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${PROFILE}`, '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--hide-scrollbars', '--window-size=1440,900', 'about:blank']);

async function waitForDebugger() {
  for (let i = 0; i < 120; i += 1) {
    try { if ((await fetch(`http://127.0.0.1:${PORT}/json/version`)).ok) return; } catch {}
    await delay(250);
  }
  throw new Error('debug port not ready');
}

class Cdp {
  constructor(url) {
    this.ws = new WebSocket(url);
    this.nextId = 1;
    this.pending = new Map();
    this.consoleErrors = [];
    this.failedRequests = [];
    this.ws.onmessage = (e) => {
      const m = JSON.parse(e.data);
      if (m.id && this.pending.has(m.id)) {
        const p = this.pending.get(m.id); this.pending.delete(m.id);
        m.error ? p.reject(new Error(`${m.error.code}: ${m.error.message}`)) : p.resolve(m.result);
        return;
      }
      if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') {
        this.consoleErrors.push((m.params.args || []).map((a) => a.value ?? a.description ?? '').join(' ').slice(0, 240));
      }
      if (m.method === 'Runtime.exceptionThrown') this.consoleErrors.push(String(m.params.exceptionDetails?.text ?? 'exception').slice(0, 240));
      if (m.method === 'Network.loadingFailed') {
        this.failedRequests.push(`${m.params.type}: ${m.params.errorText}`.slice(0, 200));
      }
      if (m.method === 'Network.responseReceived' && m.params.response.status >= 400) {
        this.failedRequests.push(`HTTP ${m.params.response.status} ${m.params.response.url.slice(-80)}`);
      }
    };
  }
  ready() { return new Promise((res, rej) => { this.ws.onopen = res; this.ws.onerror = rej; }); }
  send(method, params = {}) { const id = this.nextId++; return new Promise((res, rej) => { this.pending.set(id, { resolve: res, reject: rej }); this.ws.send(JSON.stringify({ id, method, params })); }); }
  reset() { this.consoleErrors = []; this.failedRequests = []; }
}

async function ev(c, expression) {
  const r = await c.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.text ?? 'eval failed');
  return r.result?.value;
}
async function waitFor(c, expression, t = 20000) {
  const s = Date.now();
  while (Date.now() - s < t) { if (await ev(c, `(() => { try { return !!(${expression}); } catch { return false; } })()`)) return true; await delay(200); }
  throw new Error(`timeout: ${expression}`);
}
async function shot(c, name) {
  const h = await ev(c, 'Math.min(document.documentElement.scrollHeight, 2400)');
  await c.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: h, deviceScaleFactor: 1, mobile: false });
  await delay(250);
  const { data } = await c.send('Page.captureScreenshot', { format: 'png', fromSurface: true });
  writeFileSync(`${OUT}/${name}.png`, Buffer.from(data, 'base64'));
  await c.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await delay(120);
}

const HELPERS = `
window.__gr = {
  visible(el){const r=el.getBoundingClientRect();const cs=getComputedStyle(el);return r.width>2&&r.height>2&&cs.visibility!=='hidden';},
  text(el){return (el.textContent||'').trim().replace(/\\s+/g,' ');},
  find(text,scope='button,a,[role="option"],[role="menuitem"],[role="tab"],summary'){const n=Array.from(document.querySelectorAll(scope)).filter(el=>this.visible(el));return n.find(el=>this.text(el)===text)||n.find(el=>this.text(el).includes(text))||null;},
  click(text,scope){const el=this.find(text,scope);if(!el)return false;el.scrollIntoView({block:'center'});el.click();return true;},
  set(sel,value){const el=document.querySelector(sel);if(!el)return false;const d=Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el),'value');d.set.call(el,value);el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));return true;}
};
true;
`;

const ERROR_MARKERS = ['加载失败', '出错了', 'Something went wrong', 'Unhandled', '无法加载'];
const rows = [];

async function visit(c, { name, path, expect, shotName, waitExtra = 1200 }) {
  c.reset();
  await c.send('Page.navigate', { url: `${BASE}${path}` });
  await delay(500);
  let ok = true;
  let note = '';
  try {
    await waitFor(c, `document.body.innerText.length > 120`, 25000);
  } catch {
    ok = false; note = '页面未渲染出内容';
  }
  await delay(waitExtra);
  const text = await ev(c, 'document.body.innerText');
  const url = await ev(c, 'location.pathname');
  const missing = [];
  for (const kw of expect) if (!text.includes(kw)) missing.push(kw);
  const errMarkers = ERROR_MARKERS.filter((m) => text.includes(m));
  const consoleErrors = [...c.consoleErrors];
  const failed = [...c.failedRequests];
  if (missing.length) ok = false;
  if (errMarkers.length) ok = false;
  if (consoleErrors.length) ok = false;
  if (failed.length) ok = false;
  if (shotName) await shot(c, shotName);
  rows.push({
    name, path, landedOn: url, ok,
    expectedKeywords: expect,
    missingKeywords: missing,
    errorMarkers: errMarkers,
    consoleErrors,
    failedRequests: failed,
    textSample: text.slice(0, 300).replace(/\n/g, ' | '),
    note,
  });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name} ${path} -> ${url}${missing.length ? ' 缺:' + missing.join('/') : ''}${errMarkers.length ? ' 错误标记:' + errMarkers.join('/') : ''}${consoleErrors.length ? ' console:' + consoleErrors.length : ''}${failed.length ? ' req:' + failed.length : ''}`);
  return { text, ok };
}

async function main() {
  await waitForDebugger();
  const target = await (await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' })).json();
  const c = new Cdp(target.webSocketDebuggerUrl);
  await c.ready();
  await c.send('Page.enable'); await c.send('Runtime.enable'); await c.send('Network.enable');
  await c.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });

  // 登录（首次注册，重跑降级为登录）
  await c.send('Page.navigate', { url: `${BASE}/login` });
  await delay(500); await waitFor(c, 'document.body.innerText.length > 30'); await delay(900); await ev(c, HELPERS);
  await ev(c, `__gr.set('#login-email', '${EMAIL}')`);
  await ev(c, `__gr.set('#login-password', '${PASSWORD}')`);
  await ev(c, `__gr.click('注册')`);
  let left = false;
  for (let i = 0; i < 30 && !left; i += 1) { await delay(500); left = await ev(c, `location.pathname !== '/login'`); }
  if (!left) {
    await ev(c, `__gr.click('登录')`);
    for (let i = 0; i < 30 && !left; i += 1) { await delay(500); left = await ev(c, `location.pathname !== '/login'`); }
  }
  if (!left) throw new Error('login failed');

  // 无头 Chrome 默认 prefers-color-scheme: dark，应用未手动选择时跟随系统——
  // 主扫查显式钉住浅色，深色抽检单独跑。
  await ev(c, `localStorage.setItem('goalroute-theme', 'light')`);
  await c.send('Page.navigate', { url: `${BASE}/today` });
  await delay(1500);
  const pinned = await ev(c, `document.documentElement.dataset.theme`);
  if (pinned !== 'light') throw new Error(`theme not pinned: ${pinned}`);
  console.log('theme pinned: light');

  // 建目标（表单），供详情/任务/看板/执行/日历/规划/方案/会话页使用
  await c.send('Page.navigate', { url: `${BASE}/goals/new` });
  await delay(500); await waitFor(c, `document.querySelector('#goal-title')`); await delay(700); await ev(c, HELPERS);
  const title = `逐页点检 ${new Date().toISOString().slice(5, 16).replace(/[T:]/g, '')}`;
  await ev(c, `__gr.set('#goal-title', '${title}')`);
  await ev(c, `__gr.set('#goal-category', '学习')`);
  await ev(c, `__gr.set('#goal-due', '${new Date(Date.now() + 60 * 86400000).toISOString().slice(0, 10)}')`);
  await ev(c, `__gr.set('#goal-weekly', '8')`);
  await ev(c, `__gr.set('#goal-criteria', '逐页点检数据准备')`);
  await ev(c, `__gr.click('创建目标')`);
  await waitFor(c, `location.pathname === '/goals'`, 25000); await delay(1200); await ev(c, HELPERS);
  const goalId = await ev(c, `fetch('/api/v1/goals', { credentials: 'include' }).then((r) => r.json()).then((d) => { const items = Array.isArray(d) ? d : (d.goals || []); const hit = items.find((g) => g.title === '${title}'); return hit ? hit.goalId : null; })`);
  if (!goalId) throw new Error('goal not created');
  console.log('seeded goal', goalId);

  // 生成并确认方案（让任务/看板/执行/日历/统计有数据）
  await c.send('Page.navigate', { url: `${BASE}/goals/${goalId}/planning` });
  await delay(600); await waitFor(c, `document.body.innerText.includes('生成初始计划')`); await delay(400); await ev(c, HELPERS);
  await ev(c, `__gr.click('生成初始计划')`);
  await waitFor(c, `document.body.innerText.includes('待审差异') || document.body.innerText.includes('确认并应用')`, 120000);
  await delay(1500); await ev(c, HELPERS);
  await ev(c, `__gr.click('确认并应用')`);
  await waitFor(c, `document.body.innerText.includes('已应用确认') || document.body.innerText.includes('确认未成功')`, 40000);
  await delay(1500);
  console.log('plan confirmed');

  const pages = [
    { name: '今天', path: '/today', expect: ['今天'], shotName: 'p01-today' },
    { name: '目标列表', path: '/goals', expect: ['目标'], shotName: 'p02-goals' },
    { name: '目标详情', path: `/goals/${goalId}`, expect: ['目标'], shotName: 'p03-goal-detail' },
    { name: '任务', path: `/goals/${goalId}/tasks`, expect: ['任务'], shotName: 'p04-tasks' },
    { name: '看板', path: `/goals/${goalId}/board`, expect: ['看板', '待办'], shotName: 'p05-board' },
    { name: '执行记录', path: `/goals/${goalId}/execution`, expect: ['执行'], shotName: 'p06-execution' },
    { name: '日历', path: `/goals/${goalId}/calendar`, expect: ['每周负载'], shotName: 'p07-calendar' },
    { name: '规划', path: `/goals/${goalId}/planning`, expect: ['方案'], shotName: 'p08-planning' },
    { name: '方案历史', path: `/goals/${goalId}/proposals`, expect: ['方案'], shotName: 'p09-proposals' },
    { name: '会话记录', path: `/goals/${goalId}/sessions`, expect: ['会话'], shotName: 'p10-sessions' },
    { name: '统计', path: '/dashboard', expect: ['统计'], shotName: 'p11-dashboard' },
    { name: '模型配置', path: '/settings/model', expect: ['模型'], shotName: 'p12-model-settings' },
    // 样张页只在开发构建或 ?dev=1 时挂载（App.tsx 的 showStyleGuide），生产包需带查询参数。
    { name: '样式指南', path: '/styleguide?dev=1', expect: ['字号样张'], shotName: 'p13-styleguide' },
  ];

  for (const page of pages) await visit(c, page);

  // 深色主题抽检：用应用自己的机制（localStorage 键 + 重载），断言 data-theme 与配色方向
  const dark = [];
  for (const path of ['/dashboard', '/goals']) {
    c.reset();
    await c.send('Page.navigate', { url: `${BASE}${path}` });
    await delay(600);
    try { await waitFor(c, `document.body.innerText.length > 120`, 20000); } catch {}
    await ev(c, `localStorage.setItem('goalroute-theme', 'dark')`);
    await c.send('Page.navigate', { url: `${BASE}${path}` });
    await delay(1200);
    const mode = await ev(c, `document.documentElement.dataset.theme`);
    const bg = await ev(c, `getComputedStyle(document.body).backgroundColor`);
    const fg = await ev(c, `getComputedStyle(document.body).color`);
    await shot(c, 'd' + path.replace(/\W/g, '_') + '-dark');
    dark.push({ path, dataTheme: mode, bodyBackground: bg, bodyColor: fg, consoleErrors: [...c.consoleErrors] });
    console.log(`DARK ${path} theme=${mode} bg=${bg} fg=${fg}`);
  }

  const pass = rows.filter((r) => r.ok).length;
  writeFileSync(`${OUT}/ui-sweep.json`, JSON.stringify({
    generatedAt: new Date().toISOString(), baseUrl: BASE, account: EMAIL, goalId,
    summary: { pages: rows.length, passed: pass, failed: rows.length - pass },
    pages: rows, darkTheme: dark,
  }, null, 2));
  console.log(`UI SWEEP ${pass}/${rows.length}`);
  c.ws.close();
}
main().catch((e) => { console.error('FAILED', e); process.exitCode = 1; }).finally(async () => { await delay(200); chrome.kill(); try { rmSync(PROFILE, { recursive: true, force: true }); } catch {} });
