// 2026-11-16 浏览器 UI 点检：真实 provider 生成 → 确认应用（任务 #12 / GR-T 待登记）。
// 运行实例：本机 8080（backend 挂载 temp 克隆 `78c4aaf` #243；Q1 enforcement 之前的主干）。
// 模板：docs/testing/evidence/2026-11-08/redesign/acceptance/scripts/rehearsal.mjs
import { spawn } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';

const HERE = dirname(fileURLToPath(import.meta.url));
const CHROME = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = Number(process.env.CDP_PORT || 9346);
const BASE = process.env.BASE_URL || 'http://127.0.0.1:8080';
const OUT = process.env.OUT_DIR || HERE;
const PROFILE = join(tmpdir(), 'goalroute-cdp-uicheck');
const EMAIL = process.env.UI_EMAIL || 'uicheck-20261116@goalroute.dev';
const PASSWORD = process.env.UI_PASSWORD || 'UiCheck#2026-11-16!';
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
    this.ws.onmessage = (e) => {
      const m = JSON.parse(e.data);
      if (m.id && this.pending.has(m.id)) {
        const p = this.pending.get(m.id);
        this.pending.delete(m.id);
        m.error ? p.reject(new Error(`${m.error.code}: ${m.error.message}`)) : p.resolve(m.result);
        return;
      }
      if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') {
        this.consoleErrors.push((m.params.args || []).map((a) => a.value ?? a.description ?? '').join(' ').slice(0, 300));
      }
      if (m.method === 'Runtime.exceptionThrown') {
        this.consoleErrors.push(String(m.params.exceptionDetails?.text ?? 'exception').slice(0, 300));
      }
    };
  }
  ready() { return new Promise((res, rej) => { this.ws.onopen = res; this.ws.onerror = rej; }); }
  send(method, params = {}) { const id = this.nextId++; return new Promise((res, rej) => { this.pending.set(id, { resolve: res, reject: rej }); this.ws.send(JSON.stringify({ id, method, params })); }); }
}
async function ev(c, expression) { const r = await c.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.text ?? JSON.stringify(r.exceptionDetails)); return r.result?.value; }
async function waitFor(c, expression, t = 20000) { const s = Date.now(); while (Date.now() - s < t) { if (await ev(c, `(() => { try { return !!(${expression}); } catch { return false; } })()`)) return true; await delay(200); } throw new Error(`timeout: ${expression}`); }
async function shot(c, name) {
  const h = await ev(c, 'Math.min(document.documentElement.scrollHeight, 2600)');
  await c.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: h, deviceScaleFactor: 1, mobile: false });
  await delay(250);
  const { data } = await c.send('Page.captureScreenshot', { format: 'png', fromSurface: true });
  writeFileSync(`${OUT}/${name}.png`, Buffer.from(data, 'base64'));
  await c.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await delay(150);
}

const HELPERS = `
window.__gr = {
  visible(el) { const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return r.width > 2 && r.height > 2 && cs.visibility !== 'hidden'; },
  text(el) { return (el.textContent || '').trim().replace(/\\s+/g, ' '); },
  find(text, scope = 'button,a,[role="option"],[role="menuitem"],[role="tab"],summary') {
    const nodes = Array.from(document.querySelectorAll(scope)).filter((el) => this.visible(el));
    return nodes.find((el) => this.text(el) === text) || nodes.find((el) => this.text(el).includes(text)) || null;
  },
  click(text, scope) { const el = this.find(text, scope); if (!el) return false; el.scrollIntoView({ block: 'center' }); el.click(); return true; },
  set(sel, value) {
    const el = document.querySelector(sel); if (!el) return false;
    const proto = Object.getPrototypeOf(el);
    const desc = Object.getOwnPropertyDescriptor(proto, 'value');
    desc.set.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  },
};
true;
`;

const steps = [];
const record = (id, expected, observed, pass, note = '') => {
  steps.push({ id, expected, observed, pass, note });
  console.log(`${pass ? 'PASS' : 'FAIL'} ${id} | ${observed}${note ? ' | ' + note : ''}`);
};

async function main() {
  await waitForDebugger();
  const target = await (await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' })).json();
  const c = new Cdp(target.webSocketDebuggerUrl);
  await c.ready();
  await c.send('Page.enable'); await c.send('Runtime.enable');
  await c.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });

  // 1. 登录页（数据源 + 注册入口）
  await c.send('Page.navigate', { url: `${BASE}/login` });
  await delay(500); await waitFor(c, 'document.body.innerText.length > 30'); await delay(1200);
  await ev(c, HELPERS);
  const hasRegister = await ev(c, `!!__gr.find('注册')`);
  await shot(c, '01-login');
  record('1 登录页为 api 模式', '登录页出现「注册」入口（api 模式；mock 模式显示演示入口文案）', `注册入口=${hasRegister}`, hasRegister);

  // 2. 注册新用户（UI signUp，注册即登录）
  await ev(c, `__gr.set('#login-email', '${EMAIL}')`);
  await ev(c, `__gr.set('#login-password', '${PASSWORD}')`);
  const usedRegister = await ev(c, `__gr.click('注册')`);
  let left = false;
  for (let i = 0; i < 30 && !left; i += 1) { await delay(500); left = await ev(c, `location.pathname !== '/login'`); }
  if (!left && usedRegister) {
    // 重跑回退：账号已存在（重复邮箱 409），改走登录。
    await ev(c, `__gr.click('登录')`);
    for (let i = 0; i < 30 && !left; i += 1) { await delay(500); left = await ev(c, `location.pathname !== '/login'`); }
  }
  await delay(1800); await ev(c, HELPERS);
  await shot(c, '02-registered');
  record('2 UI 注册/登录', `注册 ${EMAIL} 后离开 /login（重跑自动降级为登录）`, `当前路径 ${await ev(c, 'location.pathname')}`, left);

  // 3. 当前生效 provider（浏览器内 GET /model-settings，读会话）
  const settings = await ev(c, `fetch('/api/v1/model-settings', { credentials: 'include' }).then((r) => r.json())`);
  const effective = settings?.effective ?? '(unknown)';
  const fallback = settings?.fallback ?? null;
  record('3 当前生效 provider', 'effective=openai 且 fallback=false（真实 DeepSeek）', `effective=${effective}, fallback=${fallback}`, effective === 'openai' && fallback === false);

  // 4. 新建目标（表单全字段；标题带时间戳，重跑不与历史目标冲突）
  const goalTitle = `UI 点检 · 真实 provider ${new Date().toISOString().slice(5, 16).replace(/[T:]/g, '')}`;
  await c.send('Page.navigate', { url: `${BASE}/goals/new` });
  await delay(500); await waitFor(c, `document.querySelector('#goal-title')`); await delay(800); await ev(c, HELPERS);
  const due = new Date(Date.now() + 60 * 86400000).toISOString().slice(0, 10);
  await ev(c, `__gr.set('#goal-title', '${goalTitle}')`);
  await ev(c, `__gr.set('#goal-category', '学习')`);
  await ev(c, `__gr.set('#goal-due', '${due}')`);
  await ev(c, `__gr.set('#goal-weekly', '8')`); // 单位是小时：8h ≈ 480 分钟
  await ev(c, `__gr.set('#goal-criteria', '浏览器 UI 走通真实 provider 生成与确认')`);
  const created = await ev(c, `__gr.click('创建目标')`);
  // 创建成功后应用跳转回目标列表 /goals（不是详情页）。
  await waitFor(c, `location.pathname === '/goals'`, 25000);
  await delay(1500); await ev(c, HELPERS);
  const goalId = await ev(c, `fetch('/api/v1/goals', { credentials: 'include' }).then((r) => r.json()).then((d) => { const items = Array.isArray(d) ? d : (d.goals || []); const hit = items.find((g) => g.title === '${goalTitle}'); return hit ? hit.goalId : null; })`);
  await shot(c, '03-goal-created');
  record('4 创建目标', '提交后回到目标列表，新目标出现', `clicked=${created}, goalId=${goalId}`, created && Boolean(goalId));

  // 5. 生成初始计划（真实 provider 调用，允许 90s）
  // 注意：Page.navigate 后是新文档，__gr 尚未注入，waitFor 必须用原生 DOM 表达式。
  await c.send('Page.navigate', { url: `${BASE}/goals/${goalId}/planning` });
  await delay(600); await waitFor(c, `document.body.innerText.includes('生成初始计划')`); await delay(400); await ev(c, HELPERS);
  const genClicked = await ev(c, `__gr.click('生成初始计划')`);
  await waitFor(c, `document.body.innerText.includes('待审差异') || document.querySelector('.proposal-confirm')`, 90000);
  await delay(2500); await ev(c, HELPERS);
  const planText = await ev(c, 'document.body.innerText');
  const providerLabel = (planText.match(/provider=([a-z]+)/) || [])[1] ?? null;
  // 差异区是对照卡片（每条带 .diff-op 操作徽章「新建/修改/保留」），不是 <table>，按徽章计数。
  const diffRows = await ev(c, `document.querySelectorAll('.diff-op').length`);
  await shot(c, '04-proposal');
  record('5 真实 provider 生成方案', '出现待审差异与确认条，provider 标注为 openai', `clicked=${genClicked}, 差异条=${diffRows}, 页面 provider 标注=${providerLabel ?? '未展示'}`, diffRows > 0 && providerLabel === 'openai');

  // 6. 规划轨迹（方案历史页按需读取，应含 PROVIDER_PLAN / openai）
  await c.send('Page.navigate', { url: `${BASE}/goals/${goalId}/proposals` });
  await delay(800); await waitFor(c, `document.body.innerText.length > 50`); await delay(800); await ev(c, HELPERS);
  // 历史列表每条方案先点「查看」展开，展开区才有「读取规划轨迹」按钮。
  const expandClicked = await ev(c, `__gr.click('查看')`);
  await delay(600); await ev(c, HELPERS);
  const traceClicked = await ev(c, `__gr.click('读取规划轨迹')`);
  if (traceClicked) {
    await waitFor(c, `document.body.innerText.includes('提供方')`, 30000);
    await delay(1500);
  }
  const traceText = await ev(c, 'document.body.innerText');
  const hasOpenai = /openai/i.test(traceText);
  await shot(c, '05-trace');
  record('6 规划轨迹含真实 provider', '展开方案后读取轨迹，轨迹出现 openai（提供方 openai · 真实模型）', `展开=${expandClicked}, 点击读取=${traceClicked}, openai 出现=${hasOpenai}`, hasOpenai);

  // 7. 确认并应用（成功文案：#264 后为「已应用确认：<id>；来源版本 …」，见 labels.ts APPLIED='已应用'）
  await c.send('Page.navigate', { url: `${BASE}/goals/${goalId}/planning` });
  await delay(800); await waitFor(c, `document.body.innerText.includes('确认并应用')`); await delay(600); await ev(c, HELPERS);
  const confirmClicked = await ev(c, `__gr.click('确认并应用')`);
  await waitFor(c, `document.body.innerText.includes('已应用') || document.body.innerText.includes('确认未成功')`, 30000);
  await delay(1500);
  const confirmText = await ev(c, 'document.body.innerText');
  const applied = /已应用确认/.test(confirmText);
  await shot(c, '06-confirmed');
  record('7 确认并应用', '出现「已应用确认：<id>；来源版本 x → 当前版本 y」提示', `clicked=${confirmClicked}, 已应用确认=${applied}`, confirmClicked && applied);

  // 8. 任务落库
  await c.send('Page.navigate', { url: `${BASE}/goals/${goalId}/tasks` });
  await delay(800); await waitFor(c, `document.querySelectorAll('tbody tr').length > 0`, 25000); await delay(1000); await ev(c, HELPERS);
  const taskRows = await ev(c, `document.querySelectorAll('tbody tr').length`);
  await shot(c, '07-tasks');
  record('8 任务已写入', '任务页出现生成方案中的任务', `任务行数=${taskRows}`, taskRows > 0);

  // 9. 控制台错误
  const errors = c.consoleErrors;
  record('9 全程无控制台错误', 'console error / exception 为 0', `错误数=${errors.length}`, errors.length === 0, errors.slice(0, 3).join(' || '));

  writeFileSync(`${OUT}/ui-check.json`, JSON.stringify({
    generatedAt: new Date().toISOString(),
    baseUrl: BASE,
    account: EMAIL,
    goalId,
    steps,
    consoleErrors: errors,
  }, null, 2));
  console.log('UI CHECK DONE', steps.filter((s) => s.pass).length, '/', steps.length);
  c.ws.close();
}
main().catch((e) => { console.error('FAILED', e); process.exitCode = 1; }).finally(async () => { await delay(200); chrome.kill(); try { rmSync(PROFILE, { recursive: true, force: true }); } catch {} });
