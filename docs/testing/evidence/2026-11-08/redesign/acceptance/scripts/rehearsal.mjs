import { spawn } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';

// 全部外部依赖走环境变量；默认值对应当天验收环境（本机 8080 上的 api 模式部署）。
const HERE = dirname(fileURLToPath(import.meta.url));
const CHROME = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = Number(process.env.CDP_PORT || 9342);
const BASE = process.env.BASE_URL || 'http://127.0.0.1:8080';
const OUT = process.env.OUT_DIR || resolve(HERE, '..');
const PROFILE = process.env.PROFILE_DIR || join(tmpdir(), 'goalroute-cdp-rehearsal');
const EMAIL = process.env.DEMO_EMAIL || 'demo@goalroute.dev';
const PASSWORD = process.env.DEMO_PASSWORD || 'DemoPass123!';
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
  constructor(url) { this.ws = new WebSocket(url); this.nextId = 1; this.pending = new Map(); this.ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && this.pending.has(m.id)) { const p = this.pending.get(m.id); this.pending.delete(m.id); m.error ? p.reject(new Error(`${m.error.code}: ${m.error.message}`)) : p.resolve(m.result); } }; }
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
  rectOf(sel) { const el = document.querySelector(sel); if (!el) return null; const r = el.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2, top: r.top, w: r.width, h: r.height }; },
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

  // §0.5 登录页
  await c.send('Page.navigate', { url: `${BASE}/` });
  await delay(500); await waitFor(c, 'document.body.innerText.length > 30'); await delay(1200);
  await ev(c, HELPERS);
  const loginText = await ev(c, 'document.body.innerText');
  const realApi = loginText.includes('真实 API');
  await shot(c, 'rehearsal-00-login');
  record('§0.5 登录页数据源', '页面显示「数据源：真实 API」', realApi ? '含「真实 API」' : '未出现「真实 API」', realApi);

  // 0:00–0:20 登录（真实 UI）
  await ev(c, `__gr.set('#login-email', '${EMAIL}')`);
  await ev(c, `__gr.set('#login-password', '${PASSWORD}')`);
  await ev(c, `__gr.click('登录')`);
  await waitFor(c, "location.pathname === '/goals'", 25000);
  await delay(1500); await ev(c, HELPERS);
  const goalsText = await ev(c, 'document.body.innerText');
  const has3 = ['演示：三个月掌握 Python 基础', '演示 · 每周三次跑步', '演示 · 八周 Python 基础'].every((t) => goalsText.includes(t));
  const hint = goalsText.includes('数据来自本机后端');
  await shot(c, 'rehearsal-01-goals');
  record('1 登录 → /goals', '进入目标列表，3 个演示目标，页头提示数据来源', `3 目标=${has3}，来源提示=${hint}`, has3 && hint);

  // 0:20–1:10 看板
  if (!(await ev(c, `__gr.click('演示 · 八周 Python 基础')`))) throw new Error('未找到八周目标');
  await delay(600); await waitFor(c, `location.pathname.startsWith('/goals/')`); await delay(1200); await ev(c, HELPERS);
  if (!(await ev(c, `__gr.click('任务看板')`))) throw new Error('未找到任务看板');
  await delay(600); await waitFor(c, `document.querySelectorAll('[data-testid="board-row"]').length > 0`, 25000); await delay(800); await ev(c, HELPERS);
  const columns = await ev(c, `Array.from(document.querySelectorAll('.board__col-title')).map((el) => el.textContent.trim())`);
  await shot(c, 'rehearsal-02-board');
  record('2 看板四列', '尚未开始 / 进行中 / 受阻 / 已完成', JSON.stringify(columns), columns.length === 4);

  const dragInfo = await ev(c, `(() => {
    const rows = Array.from(document.querySelectorAll('[data-testid="board-row"]'));
    const todo = rows.find((el) => el.getAttribute('data-status') === 'TODO');
    const target = document.querySelectorAll('.board__col')[1];
    if (!todo || !target) return null;
    const tr = todo.getBoundingClientRect();
    const dr = target.getBoundingClientRect();
    return { taskId: todo.getAttribute('data-task-id'), title: __gr.text(todo.querySelector('.board__title')), from: { x: tr.x + 40, y: tr.y + 20 }, to: { x: dr.x + dr.width / 2, y: dr.y + 70 } };
  })()`);
  let dragged = false;
  if (dragInfo) {
    const data = { items: [{ mimeType: 'text/plain', data: dragInfo.taskId }], dragOperationsMask: 1 };
    await c.send('Input.dispatchDragEvent', { type: 'dragEnter', x: dragInfo.to.x, y: dragInfo.to.y, data });
    await delay(200);
    await c.send('Input.dispatchDragEvent', { type: 'dragOver', x: dragInfo.to.x, y: dragInfo.to.y, data });
    await delay(200);
    await c.send('Input.dispatchDragEvent', { type: 'drop', x: dragInfo.to.x, y: dragInfo.to.y, data });
    await delay(900);
    dragged = await ev(c, `(() => { const el = document.querySelector('[data-task-id="${dragInfo.taskId}"]'); return el && el.getAttribute('data-status') === 'IN_PROGRESS'; })()`);
    if (!dragged) {
      // 退路：同一 PATCH 通道的行尾状态下拉（Radix Select）
      const aria = `${dragInfo.title}的状态`;
      await ev(c, `(() => { const el = document.querySelector('[aria-label="${aria}"]'); if (el) el.click(); return !!el; })()`);
      await delay(400);
      await ev(c, `__gr.click('进行中', '[role="option"]')`);
      await delay(1200);
      dragged = await ev(c, `(() => { const el = document.querySelector('[data-task-id="${dragInfo.taskId}"]'); return el && el.getAttribute('data-status') === 'IN_PROGRESS'; })()`);
    }
    await shot(c, 'rehearsal-03-board-moved');
    const toast = await ev(c, `document.body.innerText.includes('已更新') || document.body.innerText.includes('状态')`);
    record('3 拖动卡片到进行中', '卡片进入「进行中」，出现成功提示', `data-status=${dragged ? 'IN_PROGRESS' : 'unchanged'}，提示=${toast}${dragged ? '' : '（改用行尾下拉）'}`, dragged);
  } else {
    record('3 拖动卡片到进行中', '卡片进入「进行中」', '未找到 TODO 卡片或目标列', false);
  }

  // 1:10–1:50 执行记录
  await ev(c, `__gr.click('执行记录')`);
  await delay(600); await waitFor(c, `document.querySelector('#execution-note')`, 25000); await delay(600); await ev(c, HELPERS);
  const beforeRows = await ev(c, `document.querySelectorAll('.execution-result-table tbody tr').length`);
  await ev(c, `(() => { const el = document.querySelector('[aria-label="任务"]'); if (el) el.click(); return !!el; })()`);
  await delay(400);
  const picked = await ev(c, `(() => { const opt = Array.from(document.querySelectorAll('[role="option"]')).find((el) => el.getAttribute('aria-disabled') !== 'true'); if (!opt) return null; const t = __gr.text(opt); opt.click(); return t; })()`);
  await delay(400);
  await ev(c, `__gr.set('#execution-note', '跑通一次小脚本')`);
  await ev(c, `__gr.set('#execution-minutes', '25')`);
  await shot(c, 'rehearsal-04-execution-form');
  await ev(c, `__gr.click('保存执行记录')`);
  await delay(2000);
  const afterRows = await ev(c, `document.querySelectorAll('.execution-result-table tbody tr').length`);
  const recent = await ev(c, `(() => { const s = document.querySelector('.execution-recent'); return s ? __gr.text(s) : ''; })()`);
  await shot(c, 'rehearsal-05-execution-saved');
  record('4 保存执行记录', '成功提示、最近一次记录更新、表格新增一行', `选中=${picked ? '是' : '否'}，行数 ${beforeRows}→${afterRows}，最近记录=${recent.slice(0, 30)}`, picked !== null && afterRows === beforeRows + 1);

  // 1:50–2:20 日历
  await ev(c, `__gr.click('日历联动')`);
  await delay(600); await waitFor(c, `document.querySelector('.fc, .gr-calendar-legend')`, 25000); await delay(1200); await ev(c, HELPERS);
  const events = await ev(c, `document.querySelectorAll('.gr-cal-event').length`);
  await shot(c, 'rehearsal-06-calendar');
  record('5 日历投影', '当月出现任务标记（只读）', `事件标记 ${events} 个`, events > 0);

  // 2:20–3:30 方案确认（种子目标）
  await ev(c, `__gr.click('目标列表', 'a,button')`);
  await delay(500); await waitFor(c, `location.pathname === '/goals'`); await delay(1000); await ev(c, HELPERS);
  await ev(c, `__gr.click('演示：三个月掌握 Python 基础')`);
  await delay(600); await waitFor(c, `location.pathname.startsWith('/goals/')`); await delay(1200); await ev(c, HELPERS);
  await ev(c, `__gr.click('方案预览')`);
  await delay(600); await waitFor(c, `document.body.innerText.includes('待审') || document.body.innerText.includes('差异')`, 25000); await delay(1200); await ev(c, HELPERS);
  const pendingText = await ev(c, 'document.body.innerText');
  const hasPending = pendingText.includes('待审');
  await shot(c, 'rehearsal-07-planning');
  record('6 方案预览有待审方案', '存在待审方案与差异表', `待审=${hasPending}`, hasPending);

  const beforeTotal = await ev(c, `(() => { const m = document.body.innerText.match(/任务\\s*\\n?\\s*(\\d+)/); return m ? Number(m[1]) : null; })()`);
  const clickedConfirm = await ev(c, `__gr.click('确认并应用')`);
  await delay(2500);
  const afterConfirm = await ev(c, HELPERS);
  const viewTasks = await ev(c, `!!__gr.find('查看阶段任务')`);
  const successText = await ev(c, `document.body.innerText`);
  await shot(c, 'rehearsal-08-planning-confirmed');
  record('7 确认并应用', '成功提示 + 出现「查看阶段任务」', `按钮=${clickedConfirm}，查看阶段任务=${viewTasks}，提示含成功=${successText.includes('已确认') || successText.includes('成功')}`, clickedConfirm && viewTasks);

  if (viewTasks) {
    await ev(c, `__gr.click('查看阶段任务')`);
    await delay(1500); await ev(c, HELPERS);
    const taskCount = await ev(c, `document.querySelectorAll('tbody tr').length`);
    record('8 阶段任务已写入', '差异表任务落库，任务数增加', `表格行数 ${taskCount}`, taskCount >= 8, `确认前页面任务数=${beforeTotal ?? '未解析'}`);
  }

  // 4:20–5:00 统计
  await ev(c, `__gr.click('统计')`);
  await delay(600); await waitFor(c, `location.pathname === '/dashboard'`, 25000); await delay(1800); await ev(c, HELPERS);
  const dash = await ev(c, 'document.body.innerText');
  const threeGoals = ['演示：三个月掌握 Python 基础', '演示 · 每周三次跑步', '演示 · 八周 Python 基础'].every((t) => dash.includes(t));
  const totalMatch = await ev(c, `(() => { const el = Array.from(document.querySelectorAll('.gr-metric')).find((m) => m.closest('.grid') && __gr.text(m).match(/^\\d+$/)); return el ? Number(__gr.text(el)) : null; })()`);
  await shot(c, 'rehearsal-09-dashboard');
  record('9 统计页', '3 个目标出现，任务总数已从 17 增加', `3 目标=${threeGoals}，首个大数值=${totalMatch}`, threeGoals);

  const metrics = await ev(c, `Array.from(document.querySelectorAll('.gr-metric')).map((el) => __gr.text(el))`);
  record('10 确认后任务总数 17→20', '确认后任务总数 20', JSON.stringify(metrics), metrics.includes('20'), `确认前 17`);

  record('5:00–5:40 口播两项', '只口播，不点 UI', '未执行界面操作（按讲稿）', true);

  writeFileSync(`${OUT}/rehearsal.json`, JSON.stringify(steps, null, 2));
  console.log('REHEARSAL DONE', steps.filter((s) => s.pass).length, '/', steps.length);
  c.ws.close();
}
main().catch((e) => { console.error('FAILED', e); process.exitCode = 1; }).finally(async () => { await delay(200); chrome.kill(); try { rmSync(PROFILE, { recursive: true, force: true }); } catch {} });
