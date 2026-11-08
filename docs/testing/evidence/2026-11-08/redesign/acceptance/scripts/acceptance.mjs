import { spawn } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';

// 全部外部依赖走环境变量；默认值对应当天验收环境（本机 8080 上的 api 模式部署）。
const HERE = dirname(fileURLToPath(import.meta.url));
const CHROME = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = Number(process.env.CDP_PORT || 9340);
const BASE = process.env.BASE_URL || 'http://127.0.0.1:8080';
const OUT = process.env.OUT_DIR || resolve(HERE, '..');
const PROFILE = process.env.PROFILE_DIR || join(tmpdir(), 'goalroute-cdp-acceptance');
const EMAIL = process.env.DEMO_EMAIL || 'demo@goalroute.dev';
const PASSWORD = process.env.DEMO_PASSWORD || 'DemoPass123!';
mkdirSync(OUT, { recursive: true });

const chrome = spawn(CHROME, [
  '--headless=new',
  `--remote-debugging-port=${PORT}`,
  `--user-data-dir=${PROFILE}`,
  '--no-first-run',
  '--no-default-browser-check',
  '--disable-gpu',
  '--hide-scrollbars',
  '--window-size=1440,900',
  'about:blank',
]);

async function waitForDebugger() {
  for (let i = 0; i < 120; i += 1) {
    try {
      if ((await fetch(`http://127.0.0.1:${PORT}/json/version`)).ok) return;
    } catch {}
    await delay(250);
  }
  throw new Error('Chrome 调试端口未就绪');
}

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
    return new Promise((resolve, reject) => {
      this.ws.onopen = resolve;
      this.ws.onerror = reject;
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

async function evalIn(client, expression) {
  const result = await client.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.text ?? '页面脚本执行失败');
  return result.result?.value;
}

async function waitFor(client, expression, timeout = 20000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    const ok = await evalIn(client, `(() => { try { return !!(${expression}); } catch { return false; } })()`);
    if (ok) return;
    await delay(200);
  }
  throw new Error(`等待超时: ${expression}`);
}

const PROBE = `(() => {
  const visible = (el) => {
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    return r.width > 2 && r.height > 2 && cs.visibility !== 'hidden' && cs.display !== 'none';
  };
  const textOf = (el) => (el.textContent || '').trim().replace(/\\s+/g, ' ');
  const fontPct = (el) => {
    const cs = getComputedStyle(el);
    return { size: parseFloat(cs.fontSize), lh: parseFloat(cs.lineHeight) || 0 };
  };
  // 1) 所有直接带文本的可见元素
  const textEls = [];
  for (const el of document.body.querySelectorAll('*')) {
    if (['SCRIPT','STYLE','SVG','PATH','NOSCRIPT'].includes(el.tagName)) continue;
    const direct = Array.from(el.childNodes).filter((n) => n.nodeType === 3 && n.textContent.trim().length > 0);
    if (!direct.length) continue;
    if (!visible(el)) continue;
    textEls.push(el);
  }
  const sample = textEls.map((el) => {
    const cs = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    return {
      tag: el.tagName.toLowerCase(),
      cls: typeof el.className === 'string' ? el.className.split(/\\s+/).slice(0, 3).join('.') : '',
      text: textOf(el).slice(0, 40),
      size: parseFloat(cs.fontSize),
      weight: cs.fontWeight,
      color: cs.color,
      width: Math.round(r.width),
      numeric: cs.fontVariantNumeric,
      parentCls: el.parentElement && typeof el.parentElement.className === 'string'
        ? el.parentElement.className.split(/\\s+/).slice(0, 2).join('.') : '',
    };
  });
  const sizes = {};
  for (const s of sample) sizes[s.size] = (sizes[s.size] || 0) + 1;
  const fonts = Object.keys(sizes).map(Number).sort((a, b) => a - b);
  const minFont = Math.min(...fonts);
  const below12 = sample.filter((s) => s.size < 12);
  const below14Long = sample.filter((s) => s.size < 14 && s.text.length >= 20);
  const sizeDistribution = fonts.map((f) => ({ size: f, count: sizes[f] }));
  // 2) 最大字号 = 视觉锚点候选
  const maxFont = Math.max(...fonts);
  const maxEls = sample.filter((s) => s.size === maxFont);
  // 3) 段落行宽
  const paras = Array.from(document.querySelectorAll('main p, main .gr-measure, main .gr-text'))
    .filter(visible)
    .map((el) => {
      const cs = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      const size = parseFloat(cs.fontSize);
      return {
        cls: typeof el.className === 'string' ? el.className.split(/\\s+/).slice(0, 2).join('.') : '',
        text: textOf(el).slice(0, 44),
        width: Math.round(r.width),
        size,
        chars: Math.round(r.width / size),
        maxWidth: cs.maxWidth,
      };
    });
  const wideParas = paras.filter((p) => p.chars > 40 || p.width > 720);
  // 4) 阴影（A12）
  const shadows = Array.from(document.querySelectorAll('main *'))
    .filter((el) => visible(el) && getComputedStyle(el).boxShadow !== 'none')
    .map((el) => ({ tag: el.tagName.toLowerCase(), cls: typeof el.className === 'string' ? el.className.split(/\\s+/).slice(0, 3).join('.') : '', shadow: getComputedStyle(el).boxShadow.slice(0, 80) }));
  // 5) 卡片套卡片：带完整边框且背景可见的容器嵌套同类
  const cardish = (el) => {
    const cs = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    if (r.width < 120 || r.height < 40) return false;
    const bw = parseFloat(cs.borderTopWidth) > 0 && parseFloat(cs.borderLeftWidth) > 0 && parseFloat(cs.borderRightWidth) > 0 && parseFloat(cs.borderBottomWidth) > 0;
    const bg = cs.backgroundColor !== 'rgba(0, 0, 0, 0)' && cs.backgroundColor !== 'transparent';
    return bw && bg && !['TABLE','THEAD','TBODY','TR','TD','TH'].includes(el.tagName);
  };
  const nestedCards = [];
  for (const el of document.querySelectorAll('main *')) {
    if (!visible(el) || !cardish(el)) continue;
    let p = el.parentElement;
    while (p && p !== document.body) {
      if (cardish(p)) { nestedCards.push({ inner: typeof el.className === 'string' ? el.className.split(/\\s+/).slice(0, 2).join('.') : '', outer: typeof p.className === 'string' ? p.className.split(/\\s+/).slice(0, 2).join('.') : '' }); break; }
      p = p.parentElement;
    }
  }
  // 6) 表格对齐
  const tables = Array.from(document.querySelectorAll('main table')).map((t, i) => {
    const rows = Array.from(t.querySelectorAll('tbody tr')).slice(0, 3);
    const headers = Array.from(t.querySelectorAll('thead th')).map((th) => ({ text: textOf(th).slice(0, 18), align: getComputedStyle(th).textAlign, numeric: getComputedStyle(th).fontVariantNumeric }));
    const cells = rows.map((tr) => Array.from(tr.children).map((td) => ({ text: textOf(td).slice(0, 18), align: getComputedStyle(td).textAlign, numeric: getComputedStyle(td).fontVariantNumeric })));
    return { index: i, headers, cells };
  });
  // 7) 看板对齐
  const head = document.querySelector('.board__col-head');
  const boardHead = head ? {
    class: head.className,
    align: getComputedStyle(head).alignItems,
    children: Array.from(head.children).map((c) => ({ cls: typeof c.className === 'string' ? c.className.split(/\\s+/).slice(0, 2).join('.') : '', text: textOf(c).slice(0, 24), size: getComputedStyle(c).fontSize, weight: getComputedStyle(c).fontWeight })),
  } : null;
  // 8) 折叠区
  const details = Array.from(document.querySelectorAll('details')).map((d) => ({
    open: d.open,
    summary: textOf(d.querySelector('summary') || d).slice(0, 30),
    focusables: d.querySelectorAll('a,button,input,select,textarea,[tabindex]').length,
    computedDisplay: getComputedStyle(d).display,
  }));
  // 9) 主操作 / 叙事
  const h1 = document.querySelector('main h1');
  const summary = document.querySelector('main h1 + p, main .page-summary');
  const buttons = Array.from(document.querySelectorAll('main button, main a[role="button"]'))
    .filter(visible).map((b) => ({ text: textOf(b).slice(0, 24), variant: b.className.split(/\\s+/).filter((c) => c.startsWith('bg-') || c.startsWith('border-')).slice(0, 3).join('.'), cls: b.className.split(/\\s+/).slice(0, 3).join('.') }));
  const liveRegions = Array.from(document.querySelectorAll('[role="status"],[role="alert"],.alert')).map((el) => textOf(el).slice(0, 50));
  return {
    url: location.pathname,
    title: document.title,
    bodyTextLen: document.body.innerText.length,
    sizes, minFont, maxFont, sizeDistribution, below12, below14Long, maxEls,
    paras, wideParas,
    shadows, nestedCards, tables, boardHead, details, buttons, liveRegions,
    h1: h1 ? textOf(h1).slice(0, 40) : null,
    summary: summary ? textOf(summary).slice(0, 80) : null,
  };
})()`;

async function capture(client, name, height) {
  await client.send('Emulation.setDeviceMetricsOverride', { width: 1440, height, deviceScaleFactor: 1, mobile: false });
  await delay(250);
  const { data } = await client.send('Page.captureScreenshot', { format: 'png', fromSurface: true });
  writeFileSync(`${OUT}/${name}.png`, Buffer.from(data, 'base64'));
  await client.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await delay(150);
  console.log('captured', name, height);
}

async function tabWalk(client, steps = 22) {
  await evalIn(client, "document.activeElement && document.activeElement.blur(); if (document.body.hasAttribute('tabindex')) document.body.removeAttribute('tabindex'); window.scrollTo(0,0)");
  const seen = [];
  for (let i = 0; i < steps; i += 1) {
    await client.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9, nativeVirtualKeyCode: 9 });
    await client.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9, nativeVirtualKeyCode: 9 });
    await delay(60);
    const info = await evalIn(
      client,
      `(() => {
        const el = document.activeElement;
        if (!el || el === document.body) return { tag: 'BODY', inClosedDetails: false, text: '' };
        const closed = Array.from(document.querySelectorAll('details:not([open])'));
        const inClosed = closed.some((d) => d.contains(el));
        const t = (el.textContent || '').trim().replace(/\\s+/g, ' ').slice(0, 34);
        return { tag: el.tagName.toLowerCase(), cls: typeof el.className === 'string' ? el.className.split(/\\s+/).slice(0, 2).join('.') : '', text: t, inClosedDetails: inClosed };
      })()`,
    );
    seen.push(info);
  }
  return seen;
}

const PAGES = [
  { key: 'dashboard', path: '/dashboard', scope: 'root' },
  { key: 'goals', path: '/goals', scope: 'root', tabs: true },
  { key: 'goal-new', path: '/goals/new', scope: 'root' },
  { key: 'goal-detail', path: '', scope: 'goal', tabs: true },
  { key: 'tasks', path: '/tasks', scope: 'goal', tabs: true },
  { key: 'board', path: '/board', scope: 'goal', tabs: true },
  { key: 'planning', path: '/planning', scope: 'goal', tabs: true },
  { key: 'execution', path: '/execution', scope: 'goal', tabs: true },
  { key: 'calendar', path: '/calendar', scope: 'goal', tabs: true },
];

async function main() {
  await waitForDebugger();
  const target = await (await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' })).json();
  const client = new Cdp(target.webSocketDebuggerUrl);
  await client.ready();
  await client.send('Page.enable');
  await client.send('Runtime.enable');
  await client.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await client.send('Page.navigate', { url: `${BASE}/login` });
  await delay(1200);

  const login = await evalIn(client, `(async () => {
    await fetch('/api/v1/auth/csrf', { credentials: 'include' });
    const raw = document.cookie.split('; ').find((c) => c.startsWith('XSRF-TOKEN='));
    const token = raw ? decodeURIComponent(raw.slice('XSRF-TOKEN='.length)) : '';
    const res = await fetch('/api/v1/auth/login', { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json', 'X-XSRF-TOKEN': token }, body: JSON.stringify({ email: '${EMAIL}', password: '${PASSWORD}' }) });
    return res.status;
  })()`);
  console.log('login', login);

  const goals = await evalIn(client, `(async () => { const r = await fetch('/api/v1/goals', { credentials: 'include' }); const j = await r.json(); return j.map((g) => ({ id: g.goalId || g.id, title: g.title })); })()`);
  console.log('goals', JSON.stringify(goals));
  const seed = goals.find((g) => g.title.includes('三个月掌握 Python')) || goals[0];
  const goalId = seed.id;

  const report = { capturedAt: new Date().toISOString(), login, goals, seedGoalId: goalId, pages: {}, focus: {} };
  for (const page of PAGES) {
    const url = page.scope === 'goal' ? `${BASE}/goals/${goalId}${page.path}` : `${BASE}${page.path}`;
    await evalIn(client, "localStorage.setItem('goalroute-theme','light')");
    await client.send('Page.navigate', { url });
    await delay(700);
    await waitFor(client, 'document.body.innerText.length > 40');
    await delay(1600);
    await evalIn(client, 'window.scrollTo(0,0)');
    await delay(200);
    const height = await evalIn(client, 'Math.min(document.documentElement.scrollHeight, 2600)');
    await capture(client, `${page.key}-1440`, height);
    const probe = await evalIn(client, PROBE);
    report.pages[page.key] = probe;
    console.log(page.key, 'min', probe.minFont, 'max', probe.maxFont, 'wideParas', probe.wideParas.length, 'shadows', probe.shadows.length, 'nested', probe.nestedCards.length);
    if (page.tabs) {
      report.focus[page.key] = await tabWalk(client, 22);
      console.log(page.key, 'focus steps recorded');
    }
  }
  writeFileSync(`${OUT}/acceptance-measure.json`, JSON.stringify(report, null, 2));
  console.log('done');
  client.ws.close();
}

main()
  .catch((error) => {
    console.error('FAILED', error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await delay(200);
    chrome.kill();
    try { rmSync(PROFILE, { recursive: true, force: true }); } catch {}
  });
