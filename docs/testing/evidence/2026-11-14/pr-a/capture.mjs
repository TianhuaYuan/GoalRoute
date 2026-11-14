// 2026-11-14 设计批评取证：十二页 1440×900 浅色截图 + 量测。
// 只读：不改任何产品代码，只访问 :8080 真实数据并写本目录。
//
// 用法（PowerShell）：
//   node capture.mjs                # 全量
//   node capture.mjs --only=tasks   # 单页
// 环境变量：BASE_URL / CDP_PORT / THEME / CHROME_PATH / ONLY
import { spawn } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';

const HERE = dirname(fileURLToPath(import.meta.url));
const CHROME = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = Number(process.env.CDP_PORT || 9511);
const BASE = process.env.BASE_URL || 'http://127.0.0.1:8080';
const THEME = process.env.THEME === 'dark' ? 'dark' : 'light';
const WIDTH = Number(process.env.WIDTH || 1440);
const OUT_SHOTS = join(HERE, `shots-${WIDTH}`);
const OUT_METRICS = join(HERE, `metrics-${WIDTH}`);
const PROFILE = join(tmpdir(), `goalroute-crit-${PORT}`);
mkdirSync(OUT_SHOTS, { recursive: true });
mkdirSync(OUT_METRICS, { recursive: true });
rmSync(PROFILE, { recursive: true, force: true });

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
  { key: 'settings-model', path: '/settings/model' },
  { key: 'goal-new', path: '/goals/new' },
  { key: 'dashboard', path: '/dashboard' },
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

async function ev(c, expression) {
  const r = await c.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
  return r.result?.value;
}

const READY = `(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  for (let i = 0; i < 80; i += 1) {
    const main = document.querySelector('main');
    const busy = document.querySelector('[aria-busy="true"]');
    const skeletons = document.querySelectorAll('[data-slot="skeleton"], .animate-pulse');
    if (main && !busy && skeletons.length === 0) { await sleep(600); return true; }
    await sleep(200);
  }
  return false;
})()`;

// 一次 DOM 遍历产出该页全部量测。全部用 computedStyle，不做任何写操作。
const MEASURE = `(() => {
  const main = document.querySelector('main') || document.body;
  const mrect = main.getBoundingClientRect();
  const round = (n) => Math.round(n * 10) / 10;
  const box = (el) => { const r = el.getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) }; };
  const vis = (el) => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return r.width > 1 && r.height > 1 && s.visibility !== 'hidden' && s.display !== 'none' && Number(s.opacity) > 0.05; };
  const ownText = (el) => [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim().length > 0);

  // ---- 内容区左右留白：main 内最外层内容块的外接矩形 ----
  const mainKids = [...main.children].filter(vis);
  let contentLeft = mrect.left, contentRight = mrect.right;
  if (mainKids.length) {
    contentLeft = Math.min(...mainKids.map((el) => el.getBoundingClientRect().left));
    contentRight = Math.max(...mainKids.map((el) => el.getBoundingClientRect().right));
  }
  const scallop = {
    main: box(main),
    mainPadding: [getComputedStyle(main).paddingTop, getComputedStyle(main).paddingRight, getComputedStyle(main).paddingBottom, getComputedStyle(main).paddingLeft].join(' '),
    contentLeftInset: round(contentLeft - mrect.left),
    contentRightInset: round(mrect.right - contentRight),
    contentWidth: round(contentRight - contentLeft),
    viewport: { w: innerWidth, h: innerHeight },
  };

  // ---- 实际文字左右边界（比容器矩形更能说明留白） ----
  const textEls = [...main.querySelectorAll('*')].filter((el) => vis(el) && ownText(el) && (el.innerText || '').trim().length > 0);
  const tleft = textEls.length ? Math.min(...textEls.map((el) => el.getBoundingClientRect().left)) : null;
  const tright = textEls.length ? Math.max(...textEls.map((el) => el.getBoundingClientRect().right)) : null;
  scallop.textLeft = tleft === null ? null : Math.round(tleft);
  scallop.textRight = tright === null ? null : Math.round(tright);
  scallop.textWidth = tleft === null ? null : Math.round(tright - tleft);
  scallop.gutterLeft = tleft === null ? null : Math.round(tleft - mrect.left);
  scallop.gutterRight = tright === null ? null : Math.round(mrect.right - tright);

  // ---- 垂直节奏：沿单子节点链下钻到真正的「内容列」，用它的子块算间距 ----
  const gaps = [];
  let root = main;
  let rootCls = '';
  for (let i = 0; i < 8; i += 1) {
    const kids = [...root.children].filter(vis);
    if (kids.length !== 1) break;
    root = kids[0];
    rootCls = (root.getAttribute('class') || '').toString().slice(0, 90);
  }
  const contentRoot = root;
  const rootKids = [...contentRoot.children].filter(vis);
  for (let i = 1; i < rootKids.length; i += 1) {
    const prev = rootKids[i - 1].getBoundingClientRect();
    const cur = rootKids[i].getBoundingClientRect();
    gaps.push(round(cur.top - prev.bottom));
  }

  // ---- 字号 / 行高 / 字重 / 颜色 使用统计 ----
  const fontMap = new Map();
  const colors = new Map();
  const bgColors = new Map();
  const borderColors = new Map();
  const radii = new Map();
  const iconW = new Map();
  const iconStroke = new Map();
  const lineLengths = [];
  const brandNodes = [];
  const allText = [];
  let textNodeCount = 0;

  const all = main.querySelectorAll('*');
  for (const el of all) {
    if (!vis(el)) continue;
    const s = getComputedStyle(el);
    const isSvg = el.tagName.toLowerCase() === 'svg';
    if (isSvg) {
      const a = Number(el.getAttribute('width')) || Math.round(el.getBoundingClientRect().width);
      iconW.set(a, (iconW.get(a) || 0) + 1);
      const sw = el.getAttribute('stroke-width') || s.strokeWidth;
      iconStroke.set(sw || 'none', (iconStroke.get(sw || 'none') || 0) + 1);
    }
    const r = el.getBoundingClientRect();
    if (r.width > 0) {
      const rad = s.borderTopLeftRadius;
      if (s.borderTopWidth !== '0px' || s.backgroundColor !== 'rgba(0, 0, 0, 0)' || rad !== '0px') {
        const k = rad + ' | border ' + s.borderTopWidth + ' ' + s.borderTopColor + ' | shadow ' + (s.boxShadow === 'none' ? 'none' : 'yes');
        radii.set(k, (radii.get(k) || 0) + 1);
      }
      if (s.borderTopWidth !== '0px') borderColors.set(s.borderTopColor, (borderColors.get(s.borderTopColor) || 0) + 1);
      if (s.backgroundColor !== 'rgba(0, 0, 0, 0)') bgColors.set(s.backgroundColor, (bgColors.get(s.backgroundColor) || 0) + 1);
      if (s.color && s.color !== 'rgba(0, 0, 0, 0)') colors.set(s.color, (colors.get(s.color) || 0) + 1);
    }
    if (!ownText(el)) continue;
    const text = el.innerText ? el.innerText.trim() : '';
    if (!text) continue;
    textNodeCount += 1;
    const fs = round(parseFloat(s.fontSize));
    const lh = s.lineHeight === 'normal' ? round(fs * 1.4) : round(parseFloat(s.lineHeight));
    const key = fs + '/' + lh + '/' + s.fontWeight;
    fontMap.set(key, (fontMap.get(key) || 0) + 1);
    if (text.length >= 30) {
      const lines = Math.max(1, Math.round(r.height / (lh || 1)));
      lineLengths.push({ chars: text.length, lines, charsPerLine: Math.round(text.length / lines), sample: text.slice(0, 80) });
    }
    allText.push(text);
    // 主色文字命中（浅色主色 #1f5fd8 → rgb(31, 95, 216)）
    if (/rgb\\(31, 95, 216\\)|rgb\\(23, 23, 23\\)/.test(s.color) && text.length < 40) {
      brandNodes.push({ color: s.color, size: fs, text: text.slice(0, 40) });
    }
  }

  // ---- 卡片 ----
  const cards = [...main.querySelectorAll('[data-slot="card"], [class*="card"]')].filter(vis);
  const cardSample = cards.slice(0, 14).map((el) => {
    const s = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    return {
      cls: (el.className || '').toString().slice(0, 60),
      box: box(el),
      radius: s.borderRadius,
      border: s.borderTopWidth + ' ' + s.borderTopColor,
      shadow: s.boxShadow === 'none' ? 'none' : s.boxShadow.slice(0, 70),
      padding: [s.paddingTop, s.paddingRight, s.paddingBottom, s.paddingLeft].join(' '),
      bg: s.backgroundColor,
      h: Math.round(r.height),
    };
  });

  // ---- 按钮尺寸梯度 ----
  const btnHeights = new Map();
  const btns = [...main.querySelectorAll('button, a[role="button"], [data-slot="button"]')].filter(vis);
  for (const b of btns) {
    const r = b.getBoundingClientRect();
    const s = getComputedStyle(b);
    const k = Math.round(r.height) + 'px / r' + parseFloat(s.borderTopLeftRadius) + ' / pad ' + s.paddingLeft + ' ' + s.paddingRight + ' / ' + s.fontSize + ' ' + s.fontWeight;
    btnHeights.set(k, (btnHeights.get(k) || 0) + 1);
  }

  // ---- 徽章/胶囊密度 ----
  const badges = [...main.querySelectorAll('[data-slot="badge"], [class*="badge"], [class*="pill"], [class*="chip"]')].filter(vis);

  // ---- 表格 ----
  const tableInfo = (() => {
    const t = main.querySelector('table');
    if (!t) return null;
    const rows = [...t.querySelectorAll('tbody tr')].filter(vis);
    const hs = rows.map((r) => Math.round(r.getBoundingClientRect().height));
    const th = [...t.querySelectorAll('thead th')].filter(vis).map((el) => ({
      align: getComputedStyle(el).textAlign,
      text: el.innerText.trim().slice(0, 20),
      h: Math.round(el.getBoundingClientRect().height),
      w: Math.round(el.getBoundingClientRect().width),
    }));
    return {
      rows: rows.length,
      rowHeights: [...new Set(hs)],
      header: th,
      cols: th.length,
      width: Math.round(t.getBoundingClientRect().width),
      wrapperWidth: t.parentElement ? Math.round(t.parentElement.getBoundingClientRect().width) : null,
      wrapperScrollWidth: t.parentElement ? t.parentElement.scrollWidth : null,
      pageScrollWidth: document.documentElement.scrollWidth,
      pageClientWidth: document.documentElement.clientWidth,
    };
  })();

  // ---- 焦点/标题层级 ----
  const headings = [...main.querySelectorAll('h1,h2,h3,h4,[role="heading"]')].filter(vis).map((el) => ({
    tag: el.tagName,
    level: el.getAttribute('aria-level'),
    size: Math.round(parseFloat(getComputedStyle(el).fontSize)),
    weight: getComputedStyle(el).fontWeight,
    text: el.innerText.trim().slice(0, 40),
    y: Math.round(el.getBoundingClientRect().y),
  }));

  // ---- 首屏可见文本块（按 y 排序，用于判断视线落点） ----
  const landmarks = [...main.querySelectorAll('h1,h2,h3,table,[data-slot="card"]')].filter(vis)
    .map((el) => ({ tag: el.tagName.toLowerCase(), y: Math.round(el.getBoundingClientRect().y), h: Math.round(el.getBoundingClientRect().height), text: (el.innerText || '').trim().replace(/\\s+/g, ' ').slice(0, 50) }))
    .sort((a, b) => a.y - b.y).slice(0, 24);

  const top = (m, n) => [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, n).map(([k, v]) => ({ k, v }));
  const gapHist = {};
  for (const g of gaps) gapHist[g] = (gapHist[g] || 0) + 1;

  // 列表行高（表格之外的 li / [role=row]）
  const listRows = [...main.querySelectorAll('li, [role="row"], [data-slot="item"]')].filter(vis);
  const rowH = new Map();
  for (const el of listRows) { const h = Math.round(el.getBoundingClientRect().height); if (h > 12) rowH.set(h, (rowH.get(h) || 0) + 1); }

  return {
    scallop,
    contentRoot: { cls: rootCls, box: box(contentRoot), pad: [getComputedStyle(contentRoot).paddingTop, getComputedStyle(contentRoot).paddingRight, getComputedStyle(contentRoot).paddingBottom, getComputedStyle(contentRoot).paddingLeft].join(' ') },
    gaps,
    gapHist,
    blockCount: rootKids.length,
    blockHeights: rootKids.map((el) => Math.round(el.getBoundingClientRect().height)),
    rows: top(rowH, 6),
    fonts: top(fontMap, 20),
    distinctFontSizes: [...new Set([...fontMap.keys()].map((k) => Number(k.split('/')[0])))].sort((a, b) => a - b),
    textColors: top(colors, 12),
    bgColors: top(bgColors, 10),
    borderColors: top(borderColors, 8),
    radiusCombos: top(radii, 10),
    icons: { widths: top(iconW, 8), strokes: top(iconStroke, 8) },
    lineLengths: lineLengths.slice(0, 25),
    brandNodes,
    cards: cardSample,
    buttons: top(btnHeights, 10),
    buttonCount: btns.length,
    badgeCount: badges.length,
    badgeSample: badges.slice(0, 10).map((b) => ({ text: b.innerText.trim().slice(0, 24), box: box(b), radius: getComputedStyle(b).borderRadius })),
    table: tableInfo,
    headings,
    landmarks,
    textNodeCount,
    textAll: allText,
  };
})()`;

async function shot(c, path) {
  const { data } = await c.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  writeFileSync(path, Buffer.from(data, 'base64'));
}

async function run() {
  const only = (process.env.ONLY || '').split(',').filter(Boolean);
  const chrome = spawn(CHROME, [
    '--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${PROFILE}`,
    '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--hide-scrollbars',
    `--window-size=${WIDTH},900`, '--force-device-scale-factor=1', '--lang=zh-CN', 'about:blank',
  ], { stdio: 'ignore' });

  const index = { capturedAt: new Date().toISOString(), base: BASE, theme: THEME, width: WIDTH, pages: {} };
  try {
    for (let i = 0; i < 120; i += 1) {
      try { if ((await fetch(`http://127.0.0.1:${PORT}/json/version`)).ok) break; } catch {}
      await delay(250);
    }
    const target = await (await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' })).json();
    const c = new Cdp(target.webSocketDebuggerUrl);
    await c.ready();
    await c.send('Page.enable');
    await c.send('Runtime.enable');
    await c.send('Emulation.setDeviceMetricsOverride', { width: WIDTH, height: 900, deviceScaleFactor: 1, mobile: false });
    await c.send('Emulation.setEmulatedMedia', {
      features: [
        { name: 'prefers-color-scheme', value: THEME },
        { name: 'prefers-reduced-motion', value: 'no-preference' },
      ],
    });

    // 登录页先截（未登录态）
    if (!only.length || only.includes('login')) {
      await c.send('Page.navigate', { url: `${BASE}/login` });
      await delay(1200);
      await ev(c, `localStorage.setItem('goalroute-theme','${THEME}')`);
      await c.send('Page.navigate', { url: `${BASE}/login` });
      await delay(1400);
      await ev(c, READY);
      await shot(c, join(OUT_SHOTS, `login.png`));
      const m = await ev(c, MEASURE);
      writeFileSync(join(OUT_METRICS, 'login.json'), `${JSON.stringify(m, null, 2)}\n`);
      index.pages.login = { path: '/login', shot: 'shots/login.png', metricsFile: 'metrics/login.json' };
      console.log('shot login');
    }

    // 登录
    await c.send('Page.navigate', { url: `${BASE}/login` });
    await delay(900);
    const loginExpr = `(async () => {
      await fetch('/api/v1/auth/csrf', { credentials: 'include' });
      const raw = document.cookie.split('; ').find((x) => x.startsWith('XSRF-TOKEN='));
      const token = raw ? decodeURIComponent(raw.slice('XSRF-TOKEN='.length)) : '';
      const r = await fetch('/api/v1/auth/login', { method: 'POST', credentials: 'include',
        headers: { 'Content-Type': 'application/json', 'X-XSRF-TOKEN': token },
        body: JSON.stringify({ email: 'demo@goalroute.dev', password: 'DemoPass123!' }) });
      return r.status;
    })()`;
    const status = await ev(c, loginExpr);
    console.log('login', status);
    const goals = await ev(c, `(async () => { const r = await fetch('/api/v1/goals', { credentials: 'include' }); const j = await r.json(); return j.map((g) => ({ id: g.goalId || g.id, title: g.title })); })()`);
    // 前端路由守卫是客户端 sessionStorage 标记，不是服务端会话；补上才能进内页。
    await ev(c, `sessionStorage.setItem('goalroute.demo.entered','1')`);
    const goal = goals.find((g) => g.title.includes('八周 Python')) || goals[0];
    index.goal = goal;
    console.log('goal', goal && goal.title);
    // 主题在应用启动时从 localStorage 读取：先写再整页加载一次，避免沿用上一次会话的深色。
    // API 模式下 entered 初始为 false，只有 localStorage 的 api.entered 标记存在才会发 /auth/me。
    await ev(c, `localStorage.setItem('goalroute-theme','${THEME}'); localStorage.setItem('goalroute.api.entered','1')`);
    await c.send('Page.navigate', { url: `${BASE}/goals` });
    await delay(1300);

    for (const route of ROUTES.filter((r) => !r.public)) {
      if (only.length && !only.includes(route.key)) continue;
      const path = route.path.replace('{goal}', goal.id);
      // 优先站内点击（和真实用户一致，且不触发整页 /auth/me 重检）；找不到链接才整页导航。
      const clicked = await ev(c, `(() => {
        const a = document.querySelector('a[href="${path}"]');
        if (!a) return false;
        a.click();
        return true;
      })()`);
      if (!clicked) {
        await c.send('Page.navigate', { url: `${BASE}${path}` });
      }
      await delay(clicked ? 1500 : 1800);
      await ev(c, READY);
      let where = await ev(c, `location.pathname`);
      if (where !== path) {
        // 兜底：整页重试一次（会话失效时重登）。
        await ev(c, loginExpr);
        await ev(c, `sessionStorage.setItem('goalroute.demo.entered','1')`);
        await c.send('Page.navigate', { url: `${BASE}${path}` });
        await delay(1400);
        await ev(c, READY);
        where = await ev(c, `location.pathname`);
      }
      if (where !== path) console.log('WARN route mismatch', route.key, where);
      await delay(300);
      await shot(c, join(OUT_SHOTS, `${route.key}.png`));
      const m = await ev(c, MEASURE);
      m.route = path;
      m.theme = await ev(c, `document.documentElement.classList.contains('dark') ? 'dark' : 'light'`);
      writeFileSync(join(OUT_METRICS, `${route.key}.json`), `${JSON.stringify(m, null, 2)}\n`);
      index.pages[route.key] = { path, shot: `shots/${route.key}.png`, metricsFile: `metrics/${route.key}.json`, textNodes: m.textNodeCount };
      console.log('shot', route.key, path, 'textNodes', m.textNodeCount, 'gaps', m.gaps.join(','));
    }

    writeFileSync(join(HERE, `index-${WIDTH}.json`), `${JSON.stringify(index, null, 2)}\n`);
    console.log('done');
  } finally {
    chrome.kill();
  }
}

run().catch((e) => { console.error(e); process.exit(1); });
