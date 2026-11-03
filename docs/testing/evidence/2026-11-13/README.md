# 11-13 原型走查证据包（2026-11-03）

> 任务台账：`GR-T-011`。执行：测试角色。汇总：程序总负责人。
> 运行时代码状态：`main` = `f6ca187`（PR #28 squash）。本包只提供 11-13 原型（Mock）的走查证据，不构成节点验收，也不改变任何闸门。
> 脚本依据：[`docs/acceptance/prototype-demo-script-2026-11-13.md`](../../../acceptance/prototype-demo-script-2026-11-13.md) §3 步骤 0–11；用例依据：[`docs/testing/cases/prototype-11-13.md`](../../cases/prototype-11-13.md) P-01～P-11。

## 1. 结论先行

- **页面步骤 0–10 全部按脚本走通**，共 73 条断言，72 条通过；唯一失败项是执行记录列表的时间显示格式（D-01，已开 PR #29 修复，与节点无关）。
- **所有确认动作均为 Mock**：全程 **0** 个 `/api/` 请求、**0** 个 `xhr/fetch`，确认不产生 FormalReadback；`pageerror` 为 0。
- **事务类用例未执行、保持 Pending**：`CA-CONF-*`、`CA-KEEP-01`、`CA-HIST-01`、`CA-VIEW-*`、`CA-ISO-*`、`R9-REM-01`、`R10-STAT-01`。
- **R11/R12 不演示**：无对应页面，记 Not Verified。
- 11-13 还差：节点最终验收由用户确认；D-02（antd `List` 弃用告警）未修；正式路径仍为 BLOCK。

## 2. 环境与复现

| 项 | 值 |
| --- | --- |
| 操作系统 | Windows（中文区域） |
| Node / npm | v24.16.0 / 11.13.0 |
| 启动命令 | `cd frontend && npm ci && npm run dev -- --port 5175 --strictPort` |
| 浏览器 | Chromium 156.0.8078.4（Playwright 驱动，headless） |
| 视口 / 语言 / 时区 | 1440×900 / zh-CN / Asia/Shanghai |
| 后端 | 未启动业务 API；本包不访问任何 `/api/` 端点 |
| 状态保持 | 单次 SPA 会话内完成全部步骤；Mock 事实仅存浏览器内存，刷新即回种子态 |

断言、路由、耗时、网络与 console 记录都在 [`walkthrough.json`](walkthrough.json) 中（机器可读）。复现时按同一 SPA 会话顺序执行，避免刷新导致 Mock 事实重置。

同一脚本在同一构建上**独立复跑两次**（2026-11-03），两次结果一致：73 条断言、72 条通过，`/api/` 与 `xhr/fetch` 均为 0，`pageerror` 为 0。下表的耗时取第二次复跑。

## 3. 逐步执行结果

| 步骤 | 路由 | 实际操作 | 结果 | 耗时 | 截图 |
| --- | --- | --- | --- | --- | --- |
| 0 | `/login` → `/goals` | 点「进入演示」，核对演示身份与种子目标 | Pass（Mock 入口） | 944 ms | `00-login.png`、`01-goals-list.png` |
| 1 | `/goals/new` → `/goals` | 填写标题/分类/优先级/截止日/每周分钟/完成标准并保存 | Pass（Mock） | 2496 ms | `02-goal-new-empty.png`、`03-goal-new-filled.png`、`04-goals-after-create.png` |
| 2 | `/goals/:goalId` | 打开新目标，回看六个字段与空起点 | Pass（Mock） | 395 ms | `05-goal-detail-empty.png` |
| 3 | `/goals/:goalId/planning` | 点「生成初始计划（原型模拟）」 | Pass（Mock） | 3215 ms | `06-planning-before-generate.png`、`07-planning-initial-pending.png`、`08-tasks-still-empty.png` |
| 4 | 同页 | 逐条核对差异表 | Pass（Mock） | 443 ms | `09-diff-table.png` |
| 5 | 同页 | 点「确认并应用（原型模拟）」 | Pass（Mock） | 723 ms | `10-after-mock-confirm.png` |
| 6 | `/goals/:goalId/tasks` | 打开任务页 | Pass（Mock） | 498 ms | `11-tasks-after-confirm.png` |
| 7 | `/goals/:goalId/tasks` → `/execution` → 概览 | 标记一项已完成，写一条执行记录，看进度摘要 | 1 项 Fail（D-01），其余 Pass（Mock） | 5884 ms | `12-task-marked-completed.png`、`13-execution-form.png`、`14-execution-filled.png`、`15-execution-saved.png`、`16-detail-after-log.png` |
| 8 | `/goals/:goalId/planning` | 点「生成调整建议（原型模拟）」 | Pass（Mock） | 1897 ms | `17-adjustment-diff.png` |
| 9 | 同页 → 任务页 → 概览 → 执行记录 → 日历 | 再次原型模拟确认，核对多视图同源 | Pass（Mock） | 5302 ms | `18-after-adjustment-confirm.png`、`19-tasks-after-adjustment.png`、`20-detail-after-adjustment.png`、`21-execution-after-adjustment.png`、`22-calendar-after-adjustment.png`、`22b-calendar-next-month.png` |
| 10 | `/goals/:goalId/calendar`、`/dashboard` | 打开可选视图 | Pass（Mock 占位） | 1382 ms | `23-calendar.png`、`24-dashboard.png` |
| 11 | — | R11/R12 无页面 | Not Verified | — | — |

关键观察（均来自上述截图与 `walkthrough.json`）：

- 步骤 3：待审方案出现后，任务页仍为「还没有已确认的任务」；切回方案预览，待审状态未丢失（差异 5 行 = 2 阶段 + 3 任务，全部「新增」且每条有原因）。
- 步骤 5：确认后提示含「真实确认应用仍为 BLOCK」「没有请求后端」「不是 FormalReadback」；待审横幅消失，确认按钮不可再点；期间 `/api/` 请求增量 0。
- 步骤 7：执行记录保存后，概览显示「已完成 1 项」「执行记录合计 120」。
- 步骤 8：调整差异 6 行——2 阶段「保留」、已完成任务「保留」、`完成一次练习`「修改」（期限 2026-12-08 → 2026-12-15）、`对照完成标准复盘`「保留」、`复习错题`「新增」。
- 步骤 9：确认后任务页 4 行、概览「已确认任务 4 项」、执行记录仍在；日历 11 月视图含 2026-11-27 任务，切到 12 月可看到调整后的期限与新增复习任务。
- 步骤 10：统计页显示「演示占位，公式未批准」，图表已渲染（canvas 1 个）。

## 4. 用例对照

| 用例 | 结论 | 证据 |
| --- | --- | --- |
| P-01 | Pass（原型 UI，Mock） | `00-login.png`、`01-goals-list.png` |
| P-02 | Pass（原型 UI，Mock） | `03-goal-new-filled.png`、`04-goals-after-create.png`、`05-goal-detail-empty.png` |
| P-03 | Pass（原型 UI，Mock） | `05-goal-detail-empty.png` |
| P-04 | Pass（原型 UI，Mock） | `07-planning-initial-pending.png`、`08-tasks-still-empty.png` |
| P-05 | Pass（原型 UI，Mock） | `09-diff-table.png` |
| P-06 | Pass（仅确认位置；非事务） | `10-after-mock-confirm.png`；`walkthrough.json` 中 `/api/` 与 `xhr/fetch` 均为 0 |
| P-07 | Pass（原型 UI，Mock） | `11-tasks-after-confirm.png` |
| P-08 | Fail（仅 D-01 显示格式），其余 Pass（Mock） | `14-execution-filled.png`、`15-execution-saved.png`、`16-detail-after-log.png` |
| P-09 | Pass（原型 UI，Mock） | `17-adjustment-diff.png` |
| P-10 | Pass（原型 UI，Mock；非正式回读） | `18`～`22b` |
| P-11 | Pass（原型 UI，Mock 占位） | `23-calendar.png`、`24-dashboard.png` |

## 5. 发现

| ID | 类型 | 描述 | 处置 |
| --- | --- | --- | --- |
| D-01 | 前端显示缺陷 | 执行记录列表「记录时间」直接渲染 ISO 字符串（`2026-11-03T21:00:00`），与页面其他时间格式不一致 | 已修：PR #29（仅该列 `render`），`npm run build` 通过；本包截图保留 `main` 原始表现 |
| D-02 | 前端弃用告警 | console 报 `[antd: List] The List component is deprecated … please use Listy instead`（antd 6.6.8） | 未修：涉及 `Listy` API 迁移，属视觉组件替换，节点前风险大于收益；记入 `TASK_LEDGER` 待办 |
| D-03 | 资源 404 | 每次加载页面对 `/favicon.ico` 返回 404（`index.html` 未声明图标） | 未修：不影响演示；记入台账待办 |
| O-01 | 观察，非缺陷 | 执行记录表单在日期输入框内按 Enter 会触发表单提交（HTML 表单默认行为），自动化因此提前保存了一次记录 | 走查改用失焦提交；人工演示建议点选日期或点「保存执行记录」 |

## 6. 未验证 / 保持 Pending

- `CA-CONF-01`～`CA-CONF-06`、`CA-KEEP-01`、`CA-HIST-01`、`CA-VIEW-01/02`：Confirm Apply 仍 BLOCK，Mock 只演示交互位置。
- `CA-ISO-01`、`CA-ISO-02`、`R1-AUTH-01`：无真实认证与服务端 Session。
- `R9-REM-01`、`R10-STAT-01`：U-08、U-12 未裁定，页面只显示占位。
- R11/R12 会话历史：无页面，步骤 11 记 Not Verified。
- 后端、MySQL、正式 Alembic、Proposal 持久化与完整联调：未启动、未验证。

## 7. 证据清单

- 截图 26 张：`00-login.png` ～ `24-dashboard.png`（含 `22b-calendar-next-month.png`）。
- 机器可读记录：[`walkthrough.json`](walkthrough.json)（每步路由、断言、耗时、console、网络）。
- 构建与主干验证：`main`=`f6ca187` 上 `npm run build` 通过（`✓ built in`），仅有既有 chunk >500 kB 告警；后端 `python -m pytest -q` → `5 passed`。
