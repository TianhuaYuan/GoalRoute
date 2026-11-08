import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';

// 全部外部依赖走环境变量；默认值对应当天验收环境（本机 8080 上的 api 模式部署）。
const HERE = dirname(fileURLToPath(import.meta.url));
const CHROME = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = Number(process.env.CDP_PORT || 9354);
const BASE = process.env.BASE_URL || 'http://127.0.0.1:8080';
const OUT = process.env.OUT_DIR || resolve(HERE, '..');
const PROFILE = process.env.PROFILE_DIR || join(tmpdir(), 'goalroute-cdp-a11');
const EMAIL = process.env.DEMO_EMAIL || 'demo@goalroute.dev';
const PASSWORD = process.env.DEMO_PASSWORD || 'DemoPass123!';
mkdirSync(OUT, { recursive: true });
const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${PROFILE}`, '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--hide-scrollbars', '--window-size=1440,900', 'about:blank']);
async function wd() { for (let i = 0; i < 120; i += 1) { try { if ((await fetch(`http://127.0.0.1:${PORT}/json/version`)).ok) return; } catch {} await delay(250); } throw new Error('no debug'); }
class Cdp { constructor(u) { this.ws = new WebSocket(u); this.n = 1; this.p = new Map(); this.ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && this.p.has(m.id)) { const x = this.p.get(m.id); this.p.delete(m.id); m.error ? x.reject(new Error(m.error.message)) : x.resolve(m.result); } }; } ready() { return new Promise((r, j) => { this.ws.onopen = r; this.ws.onerror = j; }); } send(m, p = {}) { const id = this.n++; return new Promise((r, j) => { this.p.set(id, { resolve: r, reject: j }); this.ws.send(JSON.stringify({ id, method: m, params: p })); }); } }
const ev = async (c, e) => { const r = await c.send('Runtime.evaluate', { expression: e, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.text); return r.result?.value; };
async function waitFor(c, e, t = 15000) { const s = Date.now(); while (Date.now() - s < t) { if (await ev(c, `(() => { try { return !!(${e}); } catch { return false; } })()`)) return true; await delay(150); } return false; }
async function shot(c, name) {
  const h = await ev(c, 'Math.min(document.documentElement.scrollHeight, 2600)');
  await c.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: h, deviceScaleFactor: 1, mobile: false }); await delay(250);
  const { data } = await c.send('Page.captureScreenshot', { format: 'png', fromSurface: true });
  writeFileSync(`${OUT}/${name}.png`, Buffer.from(data, 'base64'));
  await c.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false }); await delay(120);
}
/** 统计字号 >= 19px 的可见文本节点，用于核对锚点唯一性 */
const AUDIT = `(() => {
  const big = Array.from(document.querySelectorAll('*'))
    .filter((el) => el.children.length === 0 && (el.textContent || '').trim())
    .map((el) => { const cs = getComputedStyle(el); const r = el.getBoundingClientRect(); return { text: (el.textContent || '').trim().slice(0, 24), size: cs.fontSize, weight: cs.fontWeight, color: cs.color, top: Math.round(r.top), left: Math.round(r.left), width: Math.round(r.width), cls: String(el.className) }; })
    .filter((x) => parseFloat(x.size) >= 19);
  const band = Array.from(document.querySelectorAll('div.grid')).find((el) => el.innerText.includes('总进度') && el.innerText.includes('已确认任务'));
  const cells = band ? Array.from(band.children).map((el) => { const r = el.getBoundingClientRect(); const p = Array.from(el.querySelectorAll('p')).map((x) => ({ text: (x.textContent || '').trim().slice(0, 12), size: getComputedStyle(x).fontSize, weight: getComputedStyle(x).fontWeight })); return { width: Math.round(r.width), left: Math.round(r.left), p }; }) : null;
  return { big, cells };
})()`;
await wd();
const t = await (await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' })).json();
const c = new Cdp(t.webSocketDebuggerUrl); await c.ready(); await c.send('Page.enable'); await c.send('Runtime.enable');
await c.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
await c.send('Page.navigate', { url: `${BASE}/login` }); await delay(700);
await ev(c, `window.__gr = { set(sel,value){const el=document.querySelector(sel);if(!el)return false;const d=Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el),'value');d.set.call(el,value);el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));return true;}, click(text){const el=Array.from(document.querySelectorAll('button,a')).find((x)=>((x.textContent||'').trim().replace(/\\s+/g,' ')).includes(text));if(!el)return false;el.click();return true;} }; true;`);
await ev(c, `(() => { __gr.set('#login-email','${EMAIL}'); __gr.set('#login-password','${PASSWORD}'); __gr.click('登录'); })()`);
await waitFor(c, `location.pathname === '/goals'`, 15000);
const goals = await ev(c, `(async () => (await (await fetch('/api/v1/goals', { credentials: 'include' })).json()).map((g) => [g.goalId, g.title]))()`);
const week = String(goals.find(([, x]) => x.includes('八周'))[0]);

const res = { build: await ev(c, `document.querySelector('script[type=module]').getAttribute('src')`), goals };

await c.send('Page.navigate', { url: `${BASE}/dashboard` }); await delay(900);
await waitFor(c, `document.body.innerText.includes('各目标完成率')`, 15000); await delay(2600);
res.dashboard = await ev(c, AUDIT);
await shot(c, 'dashboard-1440-a11');

await c.send('Page.navigate', { url: `${BASE}/goals/${week}` }); await delay(900);
await waitFor(c, `document.body.innerText.includes('完成率')`, 15000); await delay(2600);
res.goalDetail = await ev(c, AUDIT);
await shot(c, 'goal-detail-1440-a11');

writeFileSync(`${OUT}/a11.json`, JSON.stringify(res, null, 2));
console.log(JSON.stringify(res, null, 1));
c.ws.close(); chrome.kill();
try { rmSync(PROFILE, { recursive: true, force: true }); } catch {}
