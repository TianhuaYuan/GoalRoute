// 2026-11-16 #265 实机验证：空态下「方案历史」「会话记录」只保留一个同指向 CTA。
// 依赖运行栈（8080，工作树 dits）；复用 ui-check-real-provider.mjs 的 CDP 模式。
import { spawn } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';

const HERE = dirname(fileURLToPath(import.meta.url));
const CHROME = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = Number(process.env.CDP_PORT || 9351);
const BASE = process.env.BASE_URL || 'http://127.0.0.1:8080';
const OUT = process.env.OUT_DIR || HERE;
const PROFILE = join(tmpdir(), 'goalroute-cdp-cta');
const EMAIL = process.env.UI_EMAIL || 'ctacheck-20261116@goalroute.dev';
const PASSWORD = process.env.UI_PASSWORD || 'CtaCheck#2026-11-16!';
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
        const p = this.pending.get(m.id); this.pending.delete(m.id);
        m.error ? p.reject(new Error(`${m.error.code}: ${m.error.message}`)) : p.resolve(m.result);
        return;
      }
      if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') {
        this.consoleErrors.push((m.params.args || []).map((a) => a.value ?? a.description ?? '').join(' ').slice(0, 300));
      }
      if (m.method === 'Runtime.exceptionThrown') this.consoleErrors.push(String(m.params.exceptionDetails?.text ?? 'exception').slice(0, 300));
    };
  }
  ready() { return new Promise((res, rej) => { this.ws.onopen = res; this.ws.onerror = rej; }); }
  send(method, params = {}) { const id = this.nextId++; return new Promise((res, rej) => { this.pending.set(id, { resolve: res, reject: rej }); this.ws.send(JSON.stringify({ id, method, params })); }); }
}
async function ev(c, expression) { const r = await c.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.text ?? 'eval failed'); return r.result?.value; }
async function waitFor(c, expression, t = 20000) { const s = Date.now(); while (Date.now() - s < t) { if (await ev(c, `(() => { try { return !!(${expression}); } catch { return false; } })()`)) return true; await delay(200); } throw new Error(`timeout: ${expression}`); }
async function shot(c, name) {
  const h = await ev(c, 'Math.min(document.documentElement.scrollHeight, 2000)');
  await c.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: h, deviceScaleFactor: 1, mobile: false });
  await delay(250);
  const { data } = await c.send('Page.captureScreenshot', { format: 'png', fromSurface: true });
  writeFileSync(`${OUT}/${name}.png`, Buffer.from(data, 'base64'));
  await c.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await delay(150);
}
const HELPERS = `
window.__gr = {
  visible(el){const r=el.getBoundingClientRect();const cs=getComputedStyle(el);return r.width>2&&r.height>2&&cs.visibility!=='hidden';},
  text(el){return (el.textContent||'').trim().replace(/\\s+/g,' ');},
  find(text,scope='button,a,[role="option"],[role="menuitem"],[role="tab"],summary'){const n=Array.from(document.querySelectorAll(scope)).filter(el=>this.visible(el));return n.find(el=>this.text(el)===text)||n.find(el=>this.text(el).includes(text))||null;},
  click(text,scope){const el=this.find(text,scope);if(!el)return false;el.scrollIntoView({block:'center'});el.click();return true;},
  set(sel,value){const el=document.querySelector(sel);if(!el)return false;const d=Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el),'value');d.set.call(el,value);el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));return true;},
  count(text){return Array.from(document.querySelectorAll('button,a,[role="button"]')).filter(el=>this.visible(el)&&this.text(el)===text).length;}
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

  // 登录（重跑时注册会 409，自动降级）
  await c.send('Page.navigate', { url: `${BASE}/login` });
  await delay(500); await waitFor(c, 'document.body.innerText.length > 30'); await delay(1000); await ev(c, HELPERS);
  await ev(c, `__gr.set('#login-email', '${EMAIL}')`);
  await ev(c, `__gr.set('#login-password', '${PASSWORD}')`);
  await ev(c, `__gr.click('注册')`);
  let left = false;
  for (let i = 0; i < 30 && !left; i += 1) { await delay(500); left = await ev(c, `location.pathname !== '/login'`); }
  if (!left) {
    await ev(c, `__gr.click('登录')`);
    for (let i = 0; i < 30 && !left; i += 1) { await delay(500); left = await ev(c, `location.pathname !== '/login'`); }
  }
  record('0 登录', '离开 /login', `path=${await ev(c, 'location.pathname')}`, left);

  // 新建一个没有任何方案的目标
  await c.send('Page.navigate', { url: `${BASE}/goals/new` });
  await delay(500); await waitFor(c, `document.querySelector('#goal-title')`); await delay(700); await ev(c, HELPERS);
  const title = `空态 CTA 检查 ${new Date().toISOString().slice(5, 16).replace(/[T:]/g, '')}`;
  await ev(c, `__gr.set('#goal-title', '${title}')`);
  await ev(c, `__gr.set('#goal-category', '学习')`);
  await ev(c, `__gr.set('#goal-due', '${new Date(Date.now() + 45 * 86400000).toISOString().slice(0, 10)}')`);
  await ev(c, `__gr.set('#goal-weekly', '6')`);
  await ev(c, `__gr.set('#goal-criteria', '空态 CTA 唯一性')`);
  await ev(c, `__gr.click('创建目标')`);
  await waitFor(c, `location.pathname === '/goals'`, 25000); await delay(1200); await ev(c, HELPERS);
  const goalId = await ev(c, `fetch('/api/v1/goals', { credentials: 'include' }).then((r) => r.json()).then((d) => { const items = Array.isArray(d) ? d : (d.goals || []); const hit = items.find((g) => g.title === '${title}'); return hit ? hit.goalId : null; })`);
  record('1 建目标', '新目标无方案', `goalId=${goalId}`, Boolean(goalId));

  // 方案历史空态：只应有 EmptyState 的「生成方案」，没有页头「打开方案预览」
  await c.send('Page.navigate', { url: `${BASE}/goals/${goalId}/proposals` });
  await delay(600); await waitFor(c, `document.body.innerText.includes('方案')`); await delay(1200); await ev(c, HELPERS);
  const headerCta = await ev(c, `__gr.count('打开方案预览')`);
  const emptyCta = await ev(c, `__gr.count('生成方案')`);
  const proposalsText = await ev(c, 'document.body.innerText.slice(0, 400)');
  await shot(c, '01-proposals-empty');
  record('2 方案历史空态只有 1 个 CTA', '「打开方案预览」=0 且「生成方案」=1', `打开方案预览=${headerCta}, 生成方案=${emptyCta}`, headerCta === 0 && emptyCta === 1, proposalsText.replace(/\n/g, ' ').slice(0, 80));

  // 会话记录空态：同理
  await c.send('Page.navigate', { url: `${BASE}/goals/${goalId}/sessions` });
  await delay(600); await waitFor(c, `document.body.innerText.includes('会话')`); await delay(1200); await ev(c, HELPERS);
  const sessionCta = await ev(c, `__gr.count('新建会话')`);
  await shot(c, '02-sessions-empty');
  record('3 会话记录空态只有 1 个 CTA', '「新建会话」按钮计数 = 1', `新建会话=${sessionCta}`, sessionCta === 1);

  const errors = c.consoleErrors;
  record('4 无控制台错误', 'console error / exception = 0', `错误数=${errors.length}`, errors.length === 0, errors.slice(0, 2).join(' || '));

  writeFileSync(`${OUT}/empty-cta-check.json`, JSON.stringify({ generatedAt: new Date().toISOString(), baseUrl: BASE, account: EMAIL, goalTitle: title, steps, consoleErrors: errors }, null, 2));
  console.log('EMPTY CTA CHECK', steps.filter((s) => s.pass).length, '/', steps.length);
  c.ws.close();
}
main().catch((e) => { console.error('FAILED', e); process.exitCode = 1; }).finally(async () => { await delay(200); chrome.kill(); try { rmSync(PROFILE, { recursive: true, force: true }); } catch {} });
