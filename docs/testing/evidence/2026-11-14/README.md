# 2026-11-14 前端三页补测证据

本目录是 2026-11-14 对运行中环境（`http://127.0.0.1:8080`，api 模式构建、nginx 托管）做的补测产物。**全部为只读操作**：没有拖拽看板、没有改任务状态、没有确认或拒绝方案、没有点击任何写接口。

## 环境与数据前提

| 项 | 值 |
| --- | --- |
| 被测站点 | `http://127.0.0.1:8080`（`goalroute-frontend`，healthy） |
| 后端 | `http://127.0.0.1:8000/api/v1`（`goalroute-backend`，healthy） |
| 账号 | `demo@goalroute.dev` |
| 数据状态 | 3 目标 / 17 任务 / 1 待审方案（`DEMO_DATA_ENABLED=true` 下 reset + seed 之后的干净起点） |
| 浏览器 | 本机 Chrome，headless，CDP 直连（无 Playwright 依赖） |

## 文件对应关系

### 截图（PNG，1440×900 视口，整页）

由 `2026-11-08/redesign/acceptance/scripts/acceptance.mjs` 生成，`capturedAt = 2026-11-14T02:16:05.731Z`（北京时间 **10:16**）。该脚本原本用于九页视觉量测，本次把 `OUT_DIR` 指向本目录，顺带产出九页截图；下文「对应实测」即脚本实际访问的页面。

| 文件 | 页面 | 对应实测 |
| --- | --- | --- |
| `dashboard-1440.png` | `/dashboard` | 补测目标页 1：统计页渲染与聚合数字 |
| `board-1440.png` | `/goals/01M7BX4PWPGJWDGBBC1KW928XA/board` | 补测目标页 2：「演示 · 八周 Python 基础」任务看板 |
| `calendar-1440.png` | `/goals/01M7BX4PWPGJWDGBBC1KW928XA/calendar` | 补测目标页 3：同目标日历 |
| `goals-1440.png` | `/goals` | 顺带：目标列表（确认 3 个目标卡片） |
| `goal-detail-1440.png` | `/goals/01M6XABCYNPQDHB69D006Y0SYX` | 顺带：种子目标详情（5 任务、1 待审方案入口） |
| `goal-new-1440.png` | `/goals/new` | 顺带：新建目标表单（未提交） |
| `tasks-1440.png` | 种子目标 `/tasks` | 顺带：任务列表视图 |
| `planning-1440.png` | 种子目标 `/planning` | 顺带：待审方案预览（**未点「确认并应用」/「拒绝」**） |
| `execution-1440.png` | 种子目标 `/execution` | 顺带：执行记录页 |

### `acceptance-measure.json`

九页量测数据（最小/最大字号、通栏段落、卡片阴影、嵌套卡片、表格对齐、焦点顺序）。`capturedAt = 2026-11-14T02:16:05.731Z`，与上面九张 PNG 同一次运行。只读。

### `console-check.mjs` + `console-check.json`

为补上「console 报错 / 失败请求 / 关键 DOM 数字」这一层证据而写的 CDP 脚本，运行时间 `capturedAt = 2026-11-14T02:18:31.212Z`（北京时间 **10:18**）。它只做三件事：同源 fetch 登录 → 依次导航三页 → 采集 `Runtime.consoleAPICalled`(error)、`Runtime.exceptionThrown`、`Network.responseReceived`(status ≥ 400)，并抓取页面标题、`[data-testid="dash-anchor-value"]`、`[data-testid="board-row"]` 数量与正文片段。

| 页面 | 实测结果 |
| --- | --- |
| `/dashboard` | h1「统计」；console error 0、页面异常 0、≥400 响应 0 |
| `/goals/…/board` | h1「任务看板」；`board-row` 8 行（= API 8 任务）；三类计数全 0 |
| `/goals/…/calendar` | h1「日历」；2026 年 11 月网格正常投影；三类计数全 0 |

### 数据一致性（本次实测值）

- 统计页：3 目标 / 17 任务 / 完成率 24%（4/17）/ 逾期 4 / 待办 10 / 进行中 3 / 受阻 0 / 本周投入 230 分钟（3 条记录）。
- 看板：待办 5 + 进行中 1 + 受阻 0 + 已完成 2 = 8 行。
- 目标列表：3 张卡片，分别 4 / 8 / 5 个任务。

## 相邻目录：`round5-dark/`（深色主题）

同日的深色主题截图与对比度量测在 [`round5-dark/`](round5-dark/README.md)，由前端第五轮视觉 PR 一并入库；若该目录尚未出现，说明对应 PR 还未合并。内容是 23 张 PNG（深色 1440×900 十张、深色 1280×800 四张、浅色 1440×900 九张对照）+ `README.md` + `contrast-dark.json` / `measure-*.json`，复跑用 `capture.mjs` 与 `contrast.mjs`。本目录的浅色九页仍是 2026-11-08 acceptance 的回归基线。

## 未做的交互

- 看板行拖拽、行尾状态下拉改状态。
- 方案预览页的「确认并应用」「拒绝方案」。
- 新建目标表单提交、任务新增/编辑/删除。
- 执行记录的新增与更正。
- 任何 `PATCH`/`POST`/`DELETE` 写接口（登录与 CSRF 除外，那是采集前提）。

## 复跑方式

```powershell
# 九页截图 + 量测（只读）
cd docs/testing/evidence/2026-11-08/redesign/acceptance/scripts
$env:OUT_DIR = "D:\Project\graduation project\GoalRoute\docs\testing\evidence\2026-11-14"
$env:CDP_PORT = "9400"
node acceptance.mjs

# 三页 console / 失败请求 / DOM 数字（只读）
cd docs/testing/evidence/2026-11-14
$env:ROUTES = '[{"key":"dashboard","path":"/dashboard"},{"key":"board","path":"/goals/<八周目标 id>/board"},{"key":"calendar","path":"/goals/<八周目标 id>/calendar"}]'
$env:CDP_PORT = "9412"
node console-check.mjs
```

`<八周目标 id>` 会随 `demo/reset` + `demo/seed` 变化，本次为 `01M7BX4PWPGJWDGBBC1KW928XA`（同一次 seed 内的两次 reset+seed 会换新 id，以 `acceptance-measure.json` 的 `goals` 字段为准）。

## 已知缺口

- 本目录只覆盖前端渲染层，不含后端接口契约测试。
- 「本周投入」口径为「本地时间本周一 00:00 之后、严格大于起点」并跨全部目标汇总；2026-11-08 那条 55 分钟记录不在本周范围内，因此显示 3 条 / 230 分钟（100+45+85），不是丢数据。
