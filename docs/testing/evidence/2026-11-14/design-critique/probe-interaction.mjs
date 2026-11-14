// 2026-11-14 设计批评：交互取证（悬停/聚焦/按下/禁用/加载/转场时长/点击响应）。
// 只读：只悬停、聚焦、Tab，不提交表单、不改数据。
import { spawn } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';

const HERE = dirname(fileURLToPath(import.meta.url));
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = 9541;
const BASE = 'http://localhost:8080';
const PROFILE = join(tmpdir(), `gr-int-${PORT}`);
rmSync(PROFILE, { recursive: true, force: true });

class Cdp {
  constructor(url) {
    this.ws = new WebSocket(url); this.nextId = 1; this.pending = new Map();
    this.ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && this.pending.has(m.id)) { const { resolve, reject } = this.pending.get(m.id); this.pending.delete(m.id); m.error ? reject(new Error(JSON.stringify(m.error))) : resolve(m.result); } };
  }
  ready() { return new Promise((res, rej) => { this.ws.onopen = res; this.ws.onerror = rej; }); }
  send(method, params = {}) { const id = this.nextId++; return new Promise((resolve, reject) => { this.pending.set(id, { resolve, reject }); this.ws.send(JSON.stringify({ id, method, params })); }); }
}
const ev = async (c, expression) => {
  const r = await c.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
  return r.result?.value;
};

const STYLE = `(el) => {
  const s = getComputedStyle(el);
  return { bg: s.backgroundColor, color: s.color, border: s.borderTopWidth + ' ' + s.borderTopColor, shadow: s.boxShadow === 'none' ? 'none' : s.boxShadow.slice(0, 60), outline: s.outlineStyle + ' ' + s.outlineWidth + ' ' + s.outlineColor, transition: s.transitionProperty + ' ' + s.transitionDuration };
}`;

async function hoverStyle(c, selector, index = 0) {
  const before = await ev(c, `(() => { const el = document.querySelectorAll(${JSON.stringify(selector)})[${index}]; if (!el) return null; const f = ${STYLE}; return { text: (el.innerText||'').trim().slice(0,20), ...f(el) }; })()`);
  if (!before) return null;
  const box = await ev(c, `(() => { const r = document.querySelectorAll(${JSON.stringify(selector)})[${index}].getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
  await c.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: box.x, y: box.y });
  await delay(260);
  const after = await ev(c, `(() => { const el = document.querySelectorAll(${JSON.stringify(selector)})[${index}]; const s = getComputedStyle(el); return { bg: s.backgroundColor, color: s.color, border: s.borderTopWidth + ' ' + s.borderTopColor, shadow: s.boxShadow === 'none' ? 'none' : s.boxShadow.slice(0, 60) }; })()`);
  await c.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 10, y: 10 });
  return { before, after };
}

async function run() {
  const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${PROFILE}`,
    '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--hide-scrollbars', '--window-size=1440,900', 'about:blank'], { stdio: 'ignore' });
  const out = { capturedAt: new Date().toISOString(), base: BASE };
  try {
    for (let i = 0; i < 120; i++) { try { if ((await fetch(`http://127.0.0.1:${PORT}/json/version`)).ok) break; } catch {} await delay(250); }
    const t = await (await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' })).json();
    const c = new Cdp(t.webSocketDebuggerUrl); await c.ready();
    await c.send('Page.enable'); await c.send('Runtime.enable');
    await c.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    // headless 默认 prefers-reduced-motion: reduce，会把 transition 压成 0.01ms；显式还原为 no-preference 才测得到真实动效。
    await c.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });
    await c.send('Page.navigate', { url: `${BASE}/login` }); await delay(1500);
    await ev(c, `localStorage.setItem('goalroute-theme','light')`);
    await c.send('Page.navigate', { url: `${BASE}/login` }); await delay(1200);
    await ev(c, `(async () => {
      await fetch('/api/v1/auth/csrf', { credentials: 'include' });
      const raw = document.cookie.split('; ').find((x) => x.startsWith('XSRF-TOKEN='));
      const token = raw ? decodeURIComponent(raw.slice('XSRF-TOKEN='.length)) : '';
      await fetch('/api/v1/auth/login', { method: 'POST', credentials: 'include',
        headers: { 'Content-Type': 'application/json', 'X-XSRF-TOKEN': token },
        body: JSON.stringify({ email: 'demo@goalroute.dev', password: 'DemoPass123!' }) });
      sessionStorage.setItem('goalroute.demo.entered','1');
    })()`);
    const goals = await ev(c, `fetch('/api/v1/goals',{credentials:'include'}).then(r=>r.json())`);
    const goal = goals.find((g) => g.title.includes('八周 Python')) || goals[0];
    await c.send('Page.navigate', { url: `${BASE}/goals/${goal.goalId}/tasks` }); await delay(2600);
    if ((await ev(c, `location.pathname`)) === '/login') {
      await ev(c, `(async () => { await fetch('/api/v1/auth/csrf',{credentials:'include'}); const raw=document.cookie.split('; ').find(x=>x.startsWith('XSRF-TOKEN=')); const tk=raw?decodeURIComponent(raw.slice('XSRF-TOKEN='.length)):''; await fetch('/api/v1/auth/login',{method:'POST',credentials:'include',headers:{'Content-Type':'application/json','X-XSRF-TOKEN':tk},body:JSON.stringify({email:'demo@goalroute.dev',password:'DemoPass123!'})}); sessionStorage.setItem('goalroute.demo.entered','1'); })()`);
      await c.send('Page.navigate', { url: `${BASE}/goals/${goal.goalId}/tasks` }); await delay(2600);
    }

    out.hover = {
      primaryButton: await hoverStyle(c, 'button[data-variant="default"]'),
      outlineButton: await hoverStyle(c, 'button[data-variant="outline"]'),
      ghostIconButton: await hoverStyle(c, 'button[data-size="icon-sm"]'),
      tableRow: await hoverStyle(c, 'tbody tr'),
      sortHeader: await hoverStyle(c, 'thead button'),
      sidebarLink: await hoverStyle(c, 'aside a'),
    };

    // 转场时长：统计全站 transition / animation，并检查 reduced-motion
    out.motion = await ev(c, `(() => {
      const m = new Map(); let max = 0; let over300 = [];
      for (const el of document.querySelectorAll('*')) {
        const s = getComputedStyle(el);
        const d = s.transitionDuration.split(',').map((x) => parseFloat(x) * (x.includes('ms') ? 1 : 1000));
        for (const v of d) { if (v > 0) { m.set(v, (m.get(v) || 0) + 1); if (v > max) max = v; if (v > 300) over300.push({ v, cls: (el.className||'').toString().slice(0,50) }); } }
      }
      return { durations: [...m.entries()].sort((a,b)=>a[0]-b[0]).slice(0,10), max, over300: over300.slice(0,6), reducedMotionRule: [...document.styleSheets].some((ss) => { try { return [...ss.cssRules].some((r) => r.conditionText && r.conditionText.includes('prefers-reduced-motion')); } catch { return false; } }) };
    })()`);

    // 键盘：逐 Tab 记录前 12 个焦点与可见性
    await ev(c, `document.body.focus()`);
    out.tabSequence = [];
    for (let i = 0; i < 12; i++) {
      await c.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9, nativeVirtualKeyCode: 9 });
      await c.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9, nativeVirtualKeyCode: 9 });
      await delay(60);
      out.tabSequence.push(await ev(c, `(() => { const el = document.activeElement; const s = getComputedStyle(el); return { tag: el.tagName, name: (el.getAttribute('aria-label')||el.innerText||'').trim().replace(/\\s+/g,' ').slice(0,26), focusVisible: el.matches(':focus-visible'), outline: s.outlineStyle + ' ' + s.outlineWidth, ring: s.boxShadow === 'none' ? 'none' : s.boxShadow.slice(0, 50) }; })()`));
    }

    // 点击响应：侧栏跳转 与 打开列筛选，测「点击 → 视觉变化」的毫秒数
    out.latency = await ev(c, `(async () => {
      const measure = async (fn) => {
        const t0 = performance.now();
        const before = document.querySelector('main').innerText.slice(0, 200);
        fn();
        for (let i = 0; i < 120; i++) {
          await new Promise((r) => requestAnimationFrame(r));
          if (document.querySelector('main').innerText.slice(0, 200) !== before) return Math.round(performance.now() - t0);
          if (i > 100) break;
        }
        return null;
      };
      const out = {};
      const link = [...document.querySelectorAll('aside a')].find((a) => a.innerText.includes('执行记录'));
      if (link) out.sidebarNav = await measure(() => link.click());
      const filter = [...document.querySelectorAll('button')].find((b) => b.innerText.includes('显示列'));
      if (filter) out.openColumns = await measure(() => filter.click());
      return out;
    })()`);
    out.routeAfterLatency = await ev(c, `location.pathname`);

    // 看板拖拽：是否声明可聚焦/键盘可操作
    await ev(c, `document.querySelector('a[href$="/board"]')?.click()`);
    await delay(1500);
    out.board = await ev(c, `(() => {
      const cards = [...document.querySelectorAll('[draggable="true"]')];
      const firstCard = cards[0];
      return {
        draggableCards: cards.length,
        cardTabIndex: firstCard ? firstCard.tabIndex : null,
        cardRole: firstCard ? firstCard.getAttribute('role') : null,
        hasKeyboardHandlerHint: firstCard ? !!firstCard.getAttribute('aria-grabbed') : null,
        columns: [...document.querySelectorAll('[data-column]')].map((c) => c.getAttribute('data-column')),
      };
    })()`);

    // 日历事件是否可聚焦
    await ev(c, `document.querySelector('a[href$="/calendar"]')?.click()`);
    await delay(1800);
    out.calendar = await ev(c, `(() => {
      const evs = [...document.querySelectorAll('[data-event], .fc-event, [class*="event"]')].filter((e) => (e.innerText||'').trim().length > 1);
      return { events: evs.length, focusable: evs.filter((e) => e.tabIndex >= 0).length, sample: evs.slice(0,3).map((e) => e.innerText.trim().slice(0,24)) };
    })()`);

    mkdirSync(HERE, { recursive: true });
    writeFileSync(join(HERE, 'interaction-probe.json'), `${JSON.stringify(out, null, 2)}\n`);
    console.log(JSON.stringify(out, null, 2).slice(0, 4000));
  } finally { chrome.kill(); }
}
run().catch((e) => { console.error(e); process.exit(1); });
