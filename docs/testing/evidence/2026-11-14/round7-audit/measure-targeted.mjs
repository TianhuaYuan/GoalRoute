// 第七轮：对 PR1/PR2/PR3 清单做定点量测，输出 JSON。
// 用法：$env:THEME="light"; node measure-targeted.mjs
import { spawn } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';

const HERE = dirname(fileURLToPath(import.meta.url));
const CHROME = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = Number(process.env.CDP_PORT || 9474);
const BASE = process.env.BASE_URL || 'http://127.0.0.1:5173';
const THEME = process.env.THEME === 'light' ? 'light' : 'dark';
const EMAIL = process.env.DEMO_EMAIL || 'demo@goalroute.dev';
const PASSWORD = process.env.DEMO_PASSWORD || 'DemoPass123!';
const PROFILE = join(tmpdir(), `goalroute-cdp-measure-${PORT}`);
mkdirSync(HERE, { recursive: true });
rmSync(PROFILE, { recursive: true, force: true });

const CHROME_ARGS = [
  '--headless=new',
  `--remote-debugging-port=${PORT}`,
  `--user-data-dir=${PROFILE}`,
  '--no-first-run',
  '--no-default-browser-check',
  '--disable-gpu',
  '--hide-scrollbars',
  '--window-size=1440,900',
  'about:blank',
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

async function evalIn(c, expression) {
  const r = await c.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.text ?? 'page eval failed');
  return r.result?.value;
}

const PROBES = {
  tasks: `(() => {
    const main = document.querySelector('main');
    const table = main.querySelector('table');
    const ths = [...table.querySelectorAll('thead th')].map((th) => ({ t: th.innerText.trim(), w: Math.round(th.getBoundingClientRect().width) }));
    const rows = [...table.querySelectorAll('tbody tr')].slice(0, 4).map((tr) => {
      const tds = [...tr.children].map((td) => ({ w: Math.round(td.getBoundingClientRect().width), h: Math.round(td.getBoundingClientRect().height) }));
      const crit = tr.querySelector('td:nth-child(8) span');
      const cr = crit ? crit.getBoundingClientRect() : null;
      const cs = crit ? getComputedStyle(crit) : null;
      return { h: Math.round(tr.getBoundingClientRect().height), tds, crit: cr ? { w: Math.round(cr.width), h: Math.round(cr.height), lh: cs.lineHeight, clamp: cs.webkitLineClamp } : null };
    });
    const action = table.querySelector('tbody tr td:last-child div');
    const acs = action ? getComputedStyle(action) : null;
    const statusSel = table.querySelector('tbody tr td:nth-child(4) button');
    const stcs = statusSel ? getComputedStyle(statusSel) : null;
    const sortBtn = table.querySelector('thead th:nth-child(2) button');
    const sortR = sortBtn ? sortBtn.getBoundingClientRect() : null;
    const search = [...main.querySelectorAll('input')].find((i) => i.placeholder.includes('搜索'));
    const si = search ? search.getBoundingClientRect() : null;
    const scs = search ? getComputedStyle(search) : null;
    const cvs = document.createElement('canvas').getContext('2d');
    if (scs) cvs.font = scs.fontSize + ' ' + scs.fontFamily;
    return {
      tableW: Math.round(table.getBoundingClientRect().width),
      ths, rows,
      action: acs ? { w: Math.round(action.closest('td').getBoundingClientRect().width), opacity: acs.opacity, buttons: action.querySelectorAll('button').length } : null,
      statusCell: stcs ? { bg: stcs.backgroundColor, color: stcs.color, border: stcs.borderTopColor, h: Math.round(statusSel.getBoundingClientRect().height) } : null,
      sortBtn: sortR ? { w: Math.round(sortR.width), h: Math.round(sortR.height) } : null,
      search: si ? { w: Math.round(si.width), padL: scs.paddingLeft, padR: scs.paddingRight, fs: scs.fontSize, placeholder: search.placeholder, textW: Math.round(cvs.measureText(search.placeholder).width), inner: Math.round(si.width - parseFloat(scs.paddingLeft) - parseFloat(scs.paddingRight)) } : null,
    };
  })()`,
  board: `(() => {
    const main = document.querySelector('main');
    const hints = [...main.querySelectorAll('.board__col-hint')].map((el) => ({ text: el.innerText, display: getComputedStyle(el).display, w: Math.round(el.getBoundingClientRect().width) }));
    const empty = [...main.querySelectorAll('.board__col-empty')].map((el) => ({ r: el.getBoundingClientRect().toJSON(), border: getComputedStyle(el).borderTopStyle, fs: getComputedStyle(el).fontSize, pad: getComputedStyle(el).paddingTop }));
    const cols = [...main.querySelectorAll('.board__col')].map((el) => Math.round(el.getBoundingClientRect().width));
    const pill = main.querySelector('.board__status-select');
    const pcs = pill ? getComputedStyle(pill) : null;
    return { hints, empty, cols, pill: pcs ? { fs: pcs.fontSize, bg: pcs.backgroundColor, color: pcs.color, h: Math.round(pill.getBoundingClientRect().height) } : null };
  })()`,
  execution: `(() => {
    const main = document.querySelector('main');
    const card = main.querySelector('.gr-card');
    const recent = main.querySelector('.execution-recent');
    const table = main.querySelector('.execution-result-table');
    const h2 = table ? table.querySelector('h2').getBoundingClientRect() : null;
    const form = main.querySelector('.execution-form');
    const helper = [...main.querySelectorAll('p')].filter((p) => /非负整数|可留空/.test(p.innerText)).map((p) => ({ text: p.innerText.slice(0, 20), fs: getComputedStyle(p).fontSize, lh: getComputedStyle(p).lineHeight, mt: getComputedStyle(p).marginTop }));
    return {
      card: card ? { y: Math.round(card.getBoundingClientRect().y), w: Math.round(card.getBoundingClientRect().width) } : null,
      form: form ? { y: Math.round(form.getBoundingClientRect().y), w: Math.round(form.getBoundingClientRect().width) } : null,
      recent: recent ? { y: Math.round(recent.getBoundingClientRect().y), h: Math.round(recent.getBoundingClientRect().height), labelFs: getComputedStyle(recent.querySelector('p')).fontSize } : null,
      resultHeading: h2 ? { y: Math.round(h2.y), fs: getComputedStyle(table.querySelector('h2')).fontSize } : null,
      viewportH: window.innerHeight,
      helper,
    };
  })()`,
  calendar: `(() => {
    const cell = document.querySelector('.gr-cal-outside');
    const num = cell ? cell.querySelector('div > div[aria-hidden="true"]') : null;
    const numCs = num ? getComputedStyle(num) : null;
    const cellCs = cell ? getComputedStyle(cell) : null;
    const bgCell = cell ? getComputedStyle(cell.closest('table') || cell) .backgroundColor : null;
    const legend = document.querySelector('.gr-cal-legend__item');
    const sw = document.querySelector('.gr-cal-legend__swatch');
    const ev = document.querySelector('.gr-cal-event');
    return {
      outsideColor: numCs ? numCs.color : null,
      outsideCellColor: cellCs ? cellCs.color : null,
      outsideFs: numCs ? numCs.fontSize : null,
      outsideBg: bgCell,
      pageBg: getComputedStyle(document.body).backgroundColor,
      legendFs: legend ? getComputedStyle(legend).fontSize : null,
      legendLh: legend ? getComputedStyle(legend).lineHeight : null,
      swatch: sw ? { w: Math.round(sw.getBoundingClientRect().width), h: Math.round(sw.getBoundingClientRect().height) } : null,
      eventTitle: ev ? ev.innerText.slice(0, 20) : null,
      eventFs: ev ? getComputedStyle(ev).fontSize : null,
    };
  })()`,
  planning: `(() => {
    const main = document.querySelector('main');
    const wrap = [...main.querySelectorAll('div')].find((el) => typeof el.className === 'string' && el.className.includes('100vh'));
    const empty = wrap ? wrap.querySelector('[role="status"]') : null;
    const pageHeader = main.querySelector('h1');
    if (!wrap || !empty) return { wrap: null };
    const wr = wrap.getBoundingClientRect();
    const er = empty.getBoundingClientRect();
    return {
      viewportH: window.innerHeight,
      headerBottom: Math.round(pageHeader.getBoundingClientRect().bottom),
      wrap: { y: Math.round(wr.y), h: Math.round(wr.height), bottom: Math.round(wr.bottom) },
      empty: { y: Math.round(er.y), h: Math.round(er.height), bottom: Math.round(er.bottom) },
      gapTop: Math.round(er.y - wr.y),
      gapBottom: Math.round(wr.bottom - er.bottom),
      delta: Math.round((er.y + er.height / 2) - (wr.y + wr.height / 2)),
    };
  })()`,
};

const ROUTES = [
  { key: 'tasks', probe: 'tasks', path: '/goals/{goal}/tasks' },
  { key: 'board', probe: 'board', path: '/goals/{goal}/board' },
  { key: 'execution', probe: 'execution', path: '/goals/{goal}/execution' },
  { key: 'calendar', probe: 'calendar', path: '/goals/{goal}/calendar' },
  { key: 'planning', probe: 'planning', path: '/goals/{goal}/planning' },
];

const WIDTHS = [
  { key: '1440', w: 1440, h: 900 },
  { key: '1280', w: 1280, h: 800 },
];

async function main() {
  const chrome = spawn(CHROME, CHROME_ARGS, { stdio: 'ignore' });
  try {
    for (let i = 0; i < 120; i += 1) {
      try {
        if ((await fetch(`http://127.0.0.1:${PORT}/json/version`)).ok) break;
      } catch {}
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
    await evalIn(c, `localStorage.setItem('goalroute-theme','${THEME}')`);
    const loginStatus = await evalIn(
      c,
      `(async () => {
        await fetch('/api/v1/auth/csrf', { credentials: 'include' });
        const raw = document.cookie.split('; ').find((x) => x.startsWith('XSRF-TOKEN='));
        const token = raw ? decodeURIComponent(raw.slice('XSRF-TOKEN='.length)) : '';
        const r = await fetch('/api/v1/auth/login', { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json', 'X-XSRF-TOKEN': token }, body: JSON.stringify({ email: ${JSON.stringify(EMAIL)}, password: ${JSON.stringify(PASSWORD)} }) });
        return r.status;
      })()`,
    );
    const goals = await evalIn(c, `(async () => { const r = await fetch('/api/v1/goals', { credentials: 'include' }); const j = await r.json(); return j.map((g) => ({ id: g.goalId || g.id, title: g.title })); })()`);
    const target8 = goals.find((g) => g.title.includes('八周 Python')) || goals[0];

    const report = { theme: THEME, loginStatus, pages: {} };
    for (const width of WIDTHS) {
      await c.send('Emulation.setDeviceMetricsOverride', { width: width.w, height: width.h, deviceScaleFactor: 1, mobile: false });
      report.pages[width.key] = {};
      for (const route of ROUTES) {
        await evalIn(c, `localStorage.setItem('goalroute-theme','${THEME}')`);
        await c.send('Page.navigate', { url: `${BASE}${route.path.replace('{goal}', target8.id)}` });
        await delay(900);
        for (let i = 0; i < 80; i += 1) {
          const ready = await evalIn(c, `!!document.querySelector('main') && !document.querySelector('[data-testid="delayed-skeleton"]')`);
          if (ready) break;
          await delay(250);
        }
        await delay(1200);
        report.pages[width.key][route.key] = await evalIn(c, PROBES[route.probe]);
      }
    }
    writeFileSync(join(HERE, `targeted-${THEME}.json`), JSON.stringify(report, null, 2));
    console.log(JSON.stringify(report, null, 2));
    c.ws.close();
  } finally {
    await delay(200);
    chrome.kill();
    try {
      rmSync(PROFILE, { recursive: true, force: true });
    } catch {}
  }
}

main().catch((e) => {
  console.error('FAILED', e);
  process.exitCode = 1;
});
