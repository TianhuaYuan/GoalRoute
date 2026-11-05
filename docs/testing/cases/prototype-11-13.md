# 11-13 原型走查脚本（Mock）

> 状态：11-13 节点走查材料。日期：2026-11-03。执行角色：测试。基线：`main` `f6ca187` 的 Mock 骨架。
> 本脚本只验「页面可达、演示标识、无正式写入」；**不验 Confirm Apply、事务、幂等、回读或统计公式**。首次提交时全部步骤为 **Not Verified**；2026-11-03 已按脚本实走一次，结论按下表更新，证据见 [`docs/testing/evidence/2026-11-13/`](../evidence/2026-11-13/README.md)。

## 1. 范围与边界

- 覆盖：R2–R8 的原型可观察路径，R1 仅演示入口，R9/R10 仅可选占位，R11/R12 不演示。
- 不覆盖：`CA-CONF-*`、`CA-KEEP-01`、`CA-HIST-01`、`CA-VIEW-01/02` 的正式语义，以及任何需要真实 MySQL 的断言（脚本写于 MySQL→PostgreSQL 切换前；2026-11-03 起本机开发数据库基线为 PostgreSQL 16，`D-2026-11-03-12`，现读作 PostgreSQL 16）。
- 这些事务类用例在 Confirm Apply / 正式 Alembic / Proposal 持久化 / 完整联调仍为 BLOCK 时**保持 Pending**；Mock 结果不得写成 Pass。（2026-11-04 校对：本机开发已按 `D-2026-11-03-16` 关闭前三项，闸 4 按 `D-2026-11-04-01` 条件关闭且**未做人工 UI 点检**；本文件仍按 Mock 走查口径执行，不据此改判事务类结论。）

## 2. 前置

| 项 | 要求 | 证据 |
| --- | --- | --- |
| 前端 | `cd frontend && npm install && npm run build`；以构建产物或开发服务打开 | 命令、退出码、构建日志 |
| 后端 | 不启动正式业务 API；如需健康壳，只访问 `/health` 类只读端点 | 命令与端点截图 |
| 数据 | 使用 Mock seed；刷新后按演示约定重置 | 初始截图 |
| 网络 | 浏览器 Network 面板保持可见 | 走查期间确认请求计数 |
| 标注 | 每页应有「演示」标识；确认按钮应写明「原型模拟，真实 Confirm Apply 仍为 BLOCK」 | 截图 |

## 3. 走查步骤

每一步的「结论」列在提交时均为 `Not Verified`。执行后允许写 `Pass（原型 UI，Mock）` 或 `Fail`；不得写 `Pass` 表示事务通过。

| # | 路由 | 操作 | 期望观察 | 关联 | 结论 |
| --- | --- | --- | --- | --- | --- |
| P-01 | `/login` | 进入演示 | 可进入目标列表；有演示标识 | R1（仅入口） | Pass（原型 UI，Mock） |
| P-02 | `/goals/new` → `/goals` | 填写六个字段并保存 | 列表出现目标；重开字段仍在 | R2 | Pass（原型 UI，Mock） |
| P-03 | `/goals/:goalId` | 打开新目标 | 明示「还没有已确认的任务」；进度为占位 | R2、R3 | Pass（原型 UI，Mock） |
| P-04 | `/goals/:goalId/planning` | 生成初始计划 | 出现待审差异；任务列表未变化 | R5 | Pass（原型 UI，Mock） |
| P-05 | 同页 | 查看差异 | 新增/保留/修改可读；新增项未进入任务列表 | R5 | Pass（原型 UI，Mock） |
| P-06 | 同页 | 点击原型模拟确认 | 出现「真实 Confirm Apply BLOCK」「未请求后端」提示；Network 中确认请求为 0 | R7（仅位置） | Pass（仅确认位置，非事务） |
| P-07 | `/goals/:goalId/tasks` | 打开任务页 | 只有已确认任务；层级可读 | R3、R8 | Pass（原型 UI，Mock） |
| P-08 | `/goals/:goalId/execution` | 记录投入与完成/受阻 | 记录出现；进度随演示事实变化 | R4 | Fail（D-01 时间显示格式；其余观察通过） |
| P-09 | `/goals/:goalId/planning` | 生成调整 | 已完成任务为 `KEEP`；后续任务可 `UPDATE`/`CREATE`；原记录仍在 | R5、R6 | Pass（原型 UI，Mock） |
| P-10 | 同页 | 再次模拟确认 | 任务、详情、日历桩读取同一演示结果 | R6、R7 | Pass（原型 UI，Mock；非正式回读） |
| P-11 | `/goals/:goalId/calendar`、`/dashboard` | 打开可选视图 | 页面可达；数字标「演示占位」 | R8、R9、R10 | Pass（原型 UI，Mock 占位） |

## 4. 证据

每次走查至少保留：

1. `npm run build` 的命令、工作目录与退出码。
2. 每个步骤的页面截图；确认步骤附 Network 面板截图（确认请求 0）。
3. 演示标识与 BLOCK 提示的截图。
4. 仓库 SHA 与分支/PR。

缺证据的步骤记 `Not Verified`，不能补写成 Pass。

## 5. 必须保持 Pending

| 能力 | 用例 | 原因 |
| --- | --- | --- |
| Confirm Apply 正式写入 | `CA-CONF-01`～`CA-CONF-06` | BLOCK 未解除；Mock 仅位置演示 |
| 已完成任务保护 | `CA-KEEP-01` | 同上 |
| 审计与历史 | `CA-HIST-01` | 同上 |
| 正式跨视图一致 | `CA-VIEW-01`、`CA-VIEW-02` | 需正式读模型；Mock 同源不算正式回读 |
| 账号与归属隔离 | `CA-ISO-01`、`CA-ISO-02`、`R1-AUTH-01` | 无真实认证与服务端 Session |
| 提醒与统计 | `R9-REM-01`、`R10-STAT-01` | U-08、U-12 未裁定 |

## 7. 2026-11-03 执行记录

- 执行方式：Playwright 驱动 Chromium，单次 SPA 会话按 P-01～P-11 顺序走查；视口 1440×900、zh-CN、Asia/Shanghai；`main`=`f6ca187`。
- 证据包：[`docs/testing/evidence/2026-11-13/`](../evidence/2026-11-13/README.md)（26 张截图 + `walkthrough.json`）。
- 结果：73 条断言，72 条通过；`/api/` 与 `xhr/fetch` 请求 0；`pageerror` 0。
- 失败项 D-01：执行记录列表「记录时间」渲染 ISO 字符串（`2026-11-03T21:00:00`）；已开 PR #29 仅修该列显示。
- 记录项 D-02：antd 6.6.8 报 `List` 已弃用，建议 `Listy`；节点前不迁移，记入 `docs/ai/TASK_LEDGER.md`。
- 记录项 D-03：未声明 favicon，页面加载时 `/favicon.ico` 404；不影响演示。
- 事务类与正式视图类用例（§5）本次未执行，保持 Pending；本节结论不改变 §6 退出条件。


