// PR-D1 取证：按钮焦点环（双主题 × 8 类按钮面）与按下态实测。
// 只读：不改产品代码，只访问 :8080 并把数字写回本目录。
// 用法（PowerShell，先跑 api 模式 build）：
//   node measure-focus.mjs
import { spawn } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';

const HERE = dirname(fileURLToPath(import.meta.url));
const CHROME = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = Number(process.env.CDP_PORT || 9523);
const BASE = process.env.BASE_URL || 'http://127.0.0.1:8080';
const PROFILE = join(tmpdir(), `goalroute-d1-${PORT}`);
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

const HELPERS = `window.__rgb=(s)=>{const m=String(s).match(/[0-9.]+/g)||[];return m.slice(0,3).map(Number)};
window.__lum=(rgb)=>{const f=(v)=>{v/=255;return v<=0.04045?v/12.92:Math.pow((v+0.055)/1.055,2.4)};return 0.2126*f(rgb[0])+0.7152*f(rgb[1])+0.0722*f(rgb[2])};
window.__cr=(a,b)=>{const la=__lum(a),lb=__lum(b);const hi=Math.max(la,lb),lo=Math.min(la,lb);return Math.round(((hi+0.05)/(lo+0.05))*100)/100};
window.__opaqueBg=(el)=>{let n=el;while(n){const bg=getComputedStyle(n).backgroundColor;if(bg&&bg!=='transparent'&&!bg.includes('rgba(0, 0, 0, 0)'))return __rgb(bg);n=n.parentElement}return [255,255,255]};
window.__findByText=(text)=>{const els=[...document.querySelectorAll('main button,main a,[role="dialog"] button')];return els.find((el)=>el.textContent.replace(/\\s+/g,' ').trim()===text)||null};
window.__center=(el)=>{const r=el.getBoundingClientRect();return {x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)}};
window.__toRgb=(color,over)=>{const cv=document.createElement('canvas');cv.width=1;cv.height=1;const ctx=cv.getContext('2d');ctx.fillStyle=over||'#fff';ctx.fillRect(0,0,1,1);ctx.fillStyle=color;ctx.fillRect(0,0,1,1);const d=ctx.getImageData(0,0,1,1).data;return [d[0],d[1],d[2]]};`;

const MEASURE = `(()=>{
  const el=window.__probe; if(!el) return {error:'no probe'};
  const cs=getComputedStyle(el);
  const page=__opaqueBg(document.body);
  const pageCss='rgb('+page.join(',')+')';
  const own=cs.backgroundColor==='rgba(0, 0, 0, 0)'||cs.backgroundColor==='transparent'?__opaqueBg(el.parentElement):__toRgb(cs.backgroundColor,pageCss);
  const ring=__rgb(cs.outlineColor);
  const layers=[...cs.boxShadow.matchAll(/rgba?\\([^)]+\\)/g)].map((m)=>m[0]).reverse();
  const gapCss=layers.find((c)=>c!=='rgba(0, 0, 0, 0)')||null;
  const gap=gapCss?__toRgb(gapCss,pageCss):null;
  return {
    label:el.textContent.replace(/\\s+/g,' ').trim()||el.getAttribute('aria-label')||el.className.slice(0,40),
    focusVisible:el.matches(':focus-visible'),
    activeElement:document.activeElement===el,
    outlineStyle:cs.outlineStyle, outlineWidth:cs.outlineWidth, outlineOffset:cs.outlineOffset,
    outlineColor:cs.outlineColor, boxShadow:cs.boxShadow,
    ownBg:cs.backgroundColor, resolvedOwnBg:own, pageBg:page,
    ringVsPage:__cr(ring,page), ringVsOwn:__cr(ring,own),
    gapVsOwn:gap?__cr(gap,own):null, gapVsPage:gap?__cr(gap,page):null,
    translate:cs.translate, transform:cs.transform,
  };
})()`;

const ACTIVE = `(()=>{
  const el=window.__probe; const cs=getComputedStyle(el);
  const page=__opaqueBg(document.body);
  const pageCss='rgb('+page.join(',')+')';
  const effective=cs.backgroundColor==='rgba(0, 0, 0, 0)'?page:__toRgb(cs.backgroundColor,pageCss);
  return {bg:cs.backgroundColor, effectiveBg:effective, translate:cs.translate, transform:cs.transform,
    isActive:el.matches(':active'), translateYVar:cs.getPropertyValue('--tw-translate-y'),
    rectTop:Math.round(el.getBoundingClientRect().top*100)/100,
    lum:Math.round(__lum(effective)*1000)/1000};
})()`;

async function shot(c, file) {
  const { data } = await c.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  writeFileSync(join(HERE, file), Buffer.from(data, 'base64'));
}

async function keyTab(c) {
  await c.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
  await c.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
  await delay(120);
}

async function mouse(c, type, x, y) {
  await c.send('Input.dispatchMouseEvent', {
    type, x, y,
    button: type === 'mouseMoved' ? 'none' : 'left',
    clickCount: type === 'mouseMoved' ? 0 : 1,
  });
}

const TARGETS = [
  { key: 'default', page: 'goals', find: `__findByText('新建目标')` },
  { key: 'ghost', page: 'dashboard', find: `__findByText('重新读取')` },
  { key: 'outline', page: 'dashboard', find: `__findByText('打开目标详情')` },
  { key: 'secondary', page: 'goals', find: `[...document.querySelectorAll('main button')].find((b)=>b.innerText.trim()==='全部')` },
  { key: 'ghost-pill', page: 'goals', find: `[...document.querySelectorAll('main button')].find((b)=>b.innerText.trim()==='进行中')` },
  { key: 'segmented', page: 'tasks', find: `document.querySelector('[aria-label="任务视图"] button, [role="tablist"] button')` },
  { key: 'icon-sm', page: 'tasks', find: `document.querySelector('main button[aria-label="选择显示列"]')` },
  { key: 'destructive', page: 'goals-dialog', find: `__findByText('清空')` },
];

const PATHS = { dashboard: '/dashboard', goals: '/goals', tasks: 'TASKS', 'goals-dialog': '/goals' };

async function navigate(c, key, goalId) {
  const path = PATHS[key] === 'TASKS' ? `/goals/${goalId}/tasks` : PATHS[key];
  await c.send('Page.navigate', { url: `${BASE}${path}` });
  await delay(2200);
  await ev(c, `(async()=>{const sleep=(ms)=>new Promise((r)=>setTimeout(r,ms));for(let i=0;i<60;i+=1){const main=document.querySelector('main');const busy=document.querySelector('[aria-busy="true"]');if(main&&!busy){await sleep(400);return true}await sleep(200)}return false})()`);
  await ev(c, HELPERS);
}

async function openResetDialog(c) {
  // 「清空演示数据」在 <details> 折叠区里：折叠时内容高度为 0，鼠标坐标点不到。
  // 先点 <summary>维护</summary> 展开，再点按钮打开 Dialog。
  await ev(c, `(()=>{const s=[...document.querySelectorAll('main summary')].find((el)=>el.textContent.replace(/\\s+/g,' ').trim()==='维护');if(s){s.scrollIntoView({block:'center'});s.click()}return Boolean(s)})()`);
  await delay(400);
  const opened = await ev(c, `document.querySelector('main details')?.open ?? false`);
  if (!opened) throw new Error('「维护」折叠区未展开');
  const point = await ev(c, `(()=>{const b=__findByText('清空演示数据');if(!b)return null;b.scrollIntoView({block:'center'});return __center(b)})()`);
  if (!point) throw new Error('找不到「清空演示数据」');
  await delay(400);
  await mouse(c, 'mousePressed', point.x, point.y);
  await mouse(c, 'mouseReleased', point.x, point.y);
  await delay(600);
}

async function run() {
  const chrome = spawn(CHROME, [
    '--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${PROFILE}`,
    '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--hide-scrollbars',
    '--window-size=1440,900', '--force-device-scale-factor=1', '--lang=zh-CN', 'about:blank',
  ], { stdio: 'ignore' });

  const out = { capturedAt: new Date().toISOString(), base: BASE, themes: {} };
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
    await c.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });

    await c.send('Page.navigate', { url: `${BASE}/login` });
    await delay(1200);
    const login = await ev(c, `(async () => {
      await fetch('/api/v1/auth/csrf', { credentials: 'include' });
      const raw = document.cookie.split('; ').find((x) => x.startsWith('XSRF-TOKEN='));
      const token = raw ? decodeURIComponent(raw.slice('XSRF-TOKEN='.length)) : '';
      const r = await fetch('/api/v1/auth/login', { method: 'POST', credentials: 'include',
        headers: { 'Content-Type': 'application/json', 'X-XSRF-TOKEN': token },
        body: JSON.stringify({ email: 'demo@goalroute.dev', password: 'DemoPass123!' }) });
      return r.status;
    })()`);
    console.log('login', login);
    const goals = await ev(c, `(async () => { const r = await fetch('/api/v1/goals', { credentials: 'include' }); const j = await r.json(); return j.map((g) => ({ id: g.goalId || g.id, title: g.title })); })()`);
    const goal = goals.find((g) => g.title.includes('八周 Python')) || goals[0];
    console.log('goal', goal?.title);

    for (const theme of ['light', 'dark']) {
      await ev(c, `localStorage.setItem('goalroute-theme','${theme}'); localStorage.setItem('goalroute.api.entered','1'); sessionStorage.setItem('goalroute.demo.entered','1')`);
      const rows = [];
      for (const t of TARGETS) {
        try {
          await navigate(c, t.page, goal.id);
          if (t.page === 'goals-dialog') await openResetDialog(c);
          await keyTab(c);
          const found = await ev(c, `(()=>{const el=${t.find};if(!el)return false;window.__probe=el;el.focus();return true})()`);
          if (!found) throw new Error('找不到目标按钮');
          await delay(250);
          const m = await ev(c, MEASURE);
          m.key = t.key;
          m.theme = theme;
          rows.push(m);
          if ((t.key === 'default') || (t.key === 'destructive' && theme === 'dark') || (t.key === 'outline' && theme === 'dark')) {
            await shot(c, `focus-${t.key}-${theme}.png`);
          }
          // 按下态：鼠标按下测量，移开后释放，避免触发点击
          const point = await ev(c, `__center(window.__probe)`);
          const rest = await ev(c, ACTIVE);
          await mouse(c, 'mousePressed', point.x, point.y);
          await delay(180);
          const pressed = await ev(c, ACTIVE);
          await mouse(c, 'mouseMoved', 5, 5);
          await mouse(c, 'mouseReleased', 5, 5);
          await delay(120);
          m.active = {
            restBg: rest.bg, pressedBg: pressed.bg, restTransform: rest.transform, pressedTransform: pressed.transform,
            restLum: Math.round(rest.lum * 1000) / 1000, pressedLum: Math.round(pressed.lum * 1000) / 1000,
            isActive: pressed.isActive, restTranslate: rest.translate, pressedTranslate: pressed.translate,
            restTop: rest.rectTop, pressedTop: pressed.rectTop,
            pressedShiftY: Math.round((pressed.rectTop - rest.rectTop) * 100) / 100,
          };
        } catch (error) {
          rows.push({ key: t.key, theme, error: String(error.message ?? error) });
        }
      }

      // 鼠标点击不出焦点环：点「重新读取」（只重新取数）
      await navigate(c, 'dashboard', goal.id);
      const clickPoint = await ev(c, `(()=>{const el=__findByText('重新读取');if(!el)return null;window.__probe=el;return __center(el)})()`);
      let clickProof = null;
      if (clickPoint) {
        await mouse(c, 'mouseMoved', clickPoint.x, clickPoint.y);
        await mouse(c, 'mousePressed', clickPoint.x, clickPoint.y);
        await mouse(c, 'mouseReleased', clickPoint.x, clickPoint.y);
        await delay(400);
        clickProof = await ev(c, `(()=>{const el=window.__probe;const cs=getComputedStyle(el);return {theme:'${theme}',activeElement:document.activeElement===el,focusVisible:el.matches(':focus-visible'),outlineWidth:cs.outlineWidth,outlineStyle:cs.outlineStyle,boxShadow:cs.boxShadow}})()`);
        if (theme === 'light') await shot(c, 'mouse-click-no-ring-light.png');
      }
      out.themes[theme] = { rows, clickProof };
      console.log(`theme ${theme}: ${rows.filter((r) => !r.error).length}/${TARGETS.length} measured, clickFocusVisible=${clickProof?.focusVisible}`);
    }
    writeFileSync(join(HERE, 'focus-probe.json'), JSON.stringify(out, null, 2));
    console.log('written focus-probe.json');
  } finally {
    chrome.kill();
  }
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
