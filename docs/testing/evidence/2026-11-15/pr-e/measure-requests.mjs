// PR-E1 §13.4 取证：默认落点 /today 的 hydrate 请求数与 SPA 切换开销。
// 只读：不改产品代码，只访问 :8080，把数字写到本目录 requests.json。
// 用法（PowerShell，先跑 api 模式 build，nginx 挂 frontend/dist）：
//   node measure-requests.mjs
import { spawn } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';

const HERE = dirname(fileURLToPath(import.meta.url));
const CHROME = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = Number(process.env.CDP_PORT || 9524);
const BASE = process.env.BASE_URL || 'http://127.0.0.1:8080';
const PROFILE = join(tmpdir(), `goalroute-e1-${PORT}`);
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

const waitMain = `(async()=>{const sleep=(ms)=>new Promise((r)=>setTimeout(r,ms));for(let i=0;i<80;i+=1){const main=document.querySelector('main');const busy=document.querySelector('[aria-busy="true"]');if(main&&!busy){await sleep(600);return location.pathname}await sleep(200)}return 'timeout'})()`;

// 只统计同一页面生命周期内的 /api/v1 资源条目；按 URL 归并出现次数。
const COLLECT = `(()=>{
  const api=performance.getEntriesByType('resource').filter((e)=>e.name.includes('/api/v1/'));
  const byUrl={};
  for(const e of api){const key=e.name.replace(location.origin,'');const prev=byUrl[key];const item={url:key,count:(prev?prev.count:0)+1,duration:Math.round(e.duration*100)/100,start:Math.round(e.startTime)};byUrl[key]=item}
  const goals=api.filter((e)=>e.name.endsWith('/api/v1/goals'));
  const last=api.length?Math.max(...api.map((e)=>e.startTime+e.duration)):0;
  return {total:api.length,goals:goals.length,byUrl:Object.values(byUrl).sort((a,b)=>a.start-b.start),
    lastApiEndMs:Math.round(last*100)/100,
    slowest:api.map((e)=>({url:e.name.replace(location.origin,''),duration:Math.round(e.duration*100)/100})).sort((a,b)=>b.duration-a.duration).slice(0,3)};
})()`;

async function run() {
  const chrome = spawn(CHROME, [
    '--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${PROFILE}`,
    '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--hide-scrollbars',
    '--window-size=1440,900', '--force-device-scale-factor=1', '--lang=zh-CN', 'about:blank',
  ], { stdio: 'ignore' });

  const out = { capturedAt: new Date().toISOString(), base: BASE };
  try {
    for (let i = 0; i < 120; i += 1) {
      try { if ((await fetch(`http://127.0.0.1:${PORT}/json/version`)).ok) break; } catch { /* retry */ }
      await delay(250);
    }
    const target = await (await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' })).json();
    const c = new Cdp(target.webSocketDebuggerUrl);
    await c.ready();
    await c.send('Page.enable');
    await c.send('Runtime.enable');
    await c.send('Network.enable');
    await c.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });

    await c.send('Page.navigate', { url: `${BASE}/login` });
    await delay(1200);
    out.login = await ev(c, `(async () => {
      await fetch('/api/v1/auth/csrf', { credentials: 'include' });
      const raw = document.cookie.split('; ').find((x) => x.startsWith('XSRF-TOKEN='));
      const token = raw ? decodeURIComponent(raw.slice('XSRF-TOKEN='.length)) : '';
      const r = await fetch('/api/v1/auth/login', { method: 'POST', credentials: 'include',
        headers: { 'Content-Type': 'application/json', 'X-XSRF-TOKEN': token },
        body: JSON.stringify({ email: 'demo@goalroute.dev', password: 'DemoPass123!' }) });
      return r.status;
    })()`);
    await ev(c, `localStorage.setItem('goalroute-theme','light'); localStorage.setItem('goalroute.api.entered','1'); sessionStorage.setItem('goalroute.demo.entered','1')`);

    // ① 默认落点：地址栏输入 /（等价于用户打开站点根）
    await c.send('Page.navigate', { url: `${BASE}/` });
    out.landingPath = await ev(c, waitMain);
    await delay(600);
    out.hydrate = await ev(c, COLLECT);
    out.taskRows = await ev(c, `document.querySelectorAll('main a[href*="/execution?taskId="]').length`);

    // ② 站内切换：/today → /goals → /today，清空资源条目后只留 SPA 导航期间的请求
    await ev(c, `performance.clearResourceTimings()`);
    const click = (label) => `(()=>{const a=[...document.querySelectorAll('nav a')].find((el)=>el.textContent.trim()==='${label}');if(!a)return false;a.click();return true})()`;
    await ev(c, click('目标列表'));
    out.toGoalsPath = await ev(c, waitMain);
    await ev(c, `performance.clearResourceTimings()`);
    await ev(c, click('今天'));
    out.backToTodayPath = await ev(c, waitMain);
    await delay(400);
    out.spaSwitch = await ev(c, COLLECT);
    out.rowsAfterSwitch = await ev(c, `document.querySelectorAll('main a[href*="/execution?taskId="]').length`);

    // ③ 目标数与任务数（解释 1+2N+M 里的 N 与 M）
    out.scale = await ev(c, `(async()=>{const g=await (await fetch('/api/v1/goals',{credentials:'include'})).json();
      let tasks=0; for(const goal of g){const id=goal.goalId||goal.id;const t=await (await fetch('/api/v1/goals/'+id+'/tasks',{credentials:'include'})).json();tasks+=t.length}
      return {goals:g.length,tasks}})()`);

    writeFileSync(join(HERE, 'requests.json'), `${JSON.stringify(out, null, 2)}\n`);
    const { data } = await c.send('Page.captureScreenshot', { format: 'png' });
    writeFileSync(join(HERE, 'today-landing.png'), Buffer.from(data, 'base64'));
    console.log(JSON.stringify(out, null, 2));
  } finally {
    chrome.kill();
  }
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
