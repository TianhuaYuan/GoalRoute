// 2026-11-14 设计批评：参考产品 1440×900 截图 + 同口径量测。
// 只抓公开页面（无登录态），量测维度与 capture.mjs 对齐：栅格留白、字号/行高、圆角/边框、行高、按钮高度。
import { spawn } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';

const HERE = dirname(fileURLToPath(import.meta.url));
const CHROME = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = Number(process.env.CDP_PORT || 9531);
const PROFILE = join(tmpdir(), `gr-bench-${PORT}`);
mkdirSync(HERE, { recursive: true });
rmSync(PROFILE, { recursive: true, force: true });

const TARGETS = [
  { key: 'github-repo', url: 'https://github.com/facebook/react' },
  { key: 'stripe-docs', url: 'https://stripe.com/docs/payments/accept-a-payment' },
  { key: 'vercel-geist', url: 'https://vercel.com/geist/introduction' },
  { key: 'linear-home', url: 'https://linear.app' },
];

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

const MEASURE = `(() => {
  const round = (n) => Math.round(n * 10) / 10;
  const vis = (el) => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return r.width > 1 && r.height > 1 && s.visibility !== 'hidden' && s.display !== 'none'; };
  const ownText = (el) => [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim().length > 0);
  const box = (el) => { const r = el.getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) }; };
  const root = document.querySelector('main') || document.querySelector('[role="main"]') || document.body;

  const fontMap = new Map(); const colors = new Map(); const bg = new Map(); const bd = new Map(); const radius = new Map();
  const iconW = new Map(); const btnH = new Map(); const rowH = new Map();
  let textLeft = Infinity, textRight = 0;
  for (const el of root.querySelectorAll('*')) {
    if (!vis(el)) continue;
    const s = getComputedStyle(el); const r = el.getBoundingClientRect();
    if (el.tagName.toLowerCase() === 'svg') { const w = Number(el.getAttribute('width')) || Math.round(r.width); iconW.set(w, (iconW.get(w) || 0) + 1); }
    if (s.backgroundColor !== 'rgba(0, 0, 0, 0)') bg.set(s.backgroundColor, (bg.get(s.backgroundColor) || 0) + 1);
    if (s.borderTopWidth !== '0px') bd.set(s.borderTopColor, (bd.get(s.borderTopColor) || 0) + 1);
    if (s.borderTopLeftRadius !== '0px') radius.set(s.borderTopLeftRadius + ' / border ' + s.borderTopWidth + ' / shadow ' + (s.boxShadow === 'none' ? 'none' : 'yes'), (radius.get(s.borderTopLeftRadius + ' / border ' + s.borderTopWidth + ' / shadow ' + (s.boxShadow === 'none' ? 'none' : 'yes')) || 0) + 1);
    if (!ownText(el)) continue;
    const t = (el.innerText || '').trim(); if (!t) continue;
    textLeft = Math.min(textLeft, r.left); textRight = Math.max(textRight, r.right);
    const fs = round(parseFloat(s.fontSize)); const lh = s.lineHeight === 'normal' ? null : round(parseFloat(s.lineHeight));
    const k = fs + '/' + (lh || 'normal') + '/' + s.fontWeight;
    fontMap.set(k, (fontMap.get(k) || 0) + 1);
    if (s.color && s.color !== 'rgba(0, 0, 0, 0)') colors.set(s.color, (colors.get(s.color) || 0) + 1);
  }
  for (const b of root.querySelectorAll('button, a[role="button"], [data-testid*="button"]')) { if (!vis(b)) continue; const s = getComputedStyle(b); const k = Math.round(b.getBoundingClientRect().height) + 'px / r' + parseFloat(s.borderTopLeftRadius) + ' / ' + s.fontSize; btnH.set(k, (btnH.get(k) || 0) + 1); }
  for (const r of root.querySelectorAll('tr, [role="row"], li')) { if (!vis(r)) continue; const h = Math.round(r.getBoundingClientRect().height); if (h > 12) rowH.set(h, (rowH.get(h) || 0) + 1); }
  const t = root.querySelector('table');
  const th = t ? [...t.querySelectorAll('thead th')].filter(vis).map((el) => ({ text: el.innerText.trim().slice(0, 18), align: getComputedStyle(el).textAlign, h: Math.round(el.getBoundingClientRect().height) })) : [];
  const top = (m, n) => [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, n).map(([k, v]) => ({ k, v }));
  return {
    url: location.href,
    viewport: { w: innerWidth, h: innerHeight },
    root: box(root),
    gutters: { left: Math.round(textLeft - root.getBoundingClientRect().left), right: Math.round(root.getBoundingClientRect().right - textRight), textWidth: Math.round(textRight - textLeft) },
    fonts: top(fontMap, 16),
    fontSizes: [...new Set([...fontMap.keys()].map((x) => Number(x.split('/')[0])))].sort((a, b) => a - b),
    textColors: top(colors, 10),
    bgColors: top(bg, 8),
    borderColors: top(bd, 8),
    radius: top(radius, 8),
    icons: top(iconW, 6),
    buttons: top(btnH, 8),
    rows: top(rowH, 6),
    tableHeader: th,
  };
})()`;

async function run() {
  const chrome = spawn(CHROME, [
    '--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${PROFILE}`,
    '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--hide-scrollbars',
    '--window-size=1440,900', '--force-device-scale-factor=1', '--lang=en-US', 'about:blank',
  ], { stdio: 'ignore' });
  const index = { capturedAt: new Date().toISOString(), pages: {} };
  try {
    for (let i = 0; i < 120; i += 1) { try { if ((await fetch(`http://127.0.0.1:${PORT}/json/version`)).ok) break; } catch {} await delay(250); }
    const target = await (await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' })).json();
    const c = new Cdp(target.webSocketDebuggerUrl); await c.ready();
    await c.send('Page.enable'); await c.send('Runtime.enable');
    await c.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    // 统一浅色 + 正常动效，和我们的截图同条件
    await c.send('Emulation.setEmulatedMedia', {
      features: [
        { name: 'prefers-color-scheme', value: 'light' },
        { name: 'prefers-reduced-motion', value: 'no-preference' },
      ],
    });

    for (const t of TARGETS) {
      await c.send('Page.navigate', { url: t.url });
      await delay(6000);
      // 关掉 cookie 弹窗（挡住内容会污染量测）
      await ev(c, `(() => {
        const texts = ['Accept all', 'Accept All', 'Accept', 'I agree', 'Allow all', 'Got it'];
        const btns = [...document.querySelectorAll('button, a')];
        const hit = btns.find((b) => texts.includes((b.innerText || '').trim()));
        if (hit) { hit.click(); return true; } return false;
      })()`);
      await delay(1200);
      const { data } = await c.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
      writeFileSync(join(HERE, `${t.key}-1440.png`), Buffer.from(data, 'base64'));
      const m = await ev(c, MEASURE);
      writeFileSync(join(HERE, `${t.key}.json`), `${JSON.stringify(m, null, 2)}\n`);
      index.pages[t.key] = { url: t.url, shot: `${t.key}-1440.png`, metrics: `${t.key}.json` };
      console.log(t.key, 'sizes', m.fontSizes.join('/'), 'gutter', m.gutters);
    }
    writeFileSync(join(HERE, 'index.json'), `${JSON.stringify(index, null, 2)}\n`);
  } finally { chrome.kill(); }
}
run().catch((e) => { console.error(e); process.exit(1); });
