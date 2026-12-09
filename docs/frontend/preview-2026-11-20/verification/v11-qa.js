const path = "D:/Project/graduation project/GoalRoute/docs/frontend/preview-2026-11-20/GoalRoute-线集-v11.html";
const jsdomPath = "D:/Project/graduation project/GoalRoute/frontend/node_modules/jsdom";
const { JSDOM, VirtualConsole } = require(jsdomPath);
const fs = require("fs");
const html = fs.readFileSync(path, "utf8");
const views = ["today","goal","review","components","goals","new","board","calendar","execution","proposals","sessions","dashboard","settings","style","login","mobile"];
let fail = 0;
for (const v of views) {
  const errs = [];
  const vc = new VirtualConsole();
  vc.on("jsdomError", e => errs.push("JSDOMERR " + e.message));
  vc.on("error", (...a) => errs.push("CONSOLE " + a.join(" ")));
  let dom;
  try { dom = new JSDOM(html, { runScripts: "dangerously", url: "http://localhost/?screen=" + v + "&clean=1", virtualConsole: vc, pretendToBeVisual: true }); }
  catch (e) { errs.push("THROW " + e.message); }
  const app = dom && dom.window.document.querySelector("#app");
  const len = app ? app.innerHTML.length : 0;
  const ok = len > 500 && errs.length === 0;
  if (!ok) fail++;
  console.log(v + " OK=" + ok + " LEN=" + len + (errs.length ? " " + errs.join("|").slice(0, 300) : ""));
  if (dom) dom.window.close();
}
console.log("FAILCOUNT=" + fail);