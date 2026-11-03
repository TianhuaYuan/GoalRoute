# R1–R12 需求实现缺口审计

> 状态：事实对照表（2026-11-04）。依据 `docs/requirements.md`（R1–R12，归档日 2026-10-24）、`docs/requirements-gap.md`（2026-11-03）、`docs/design/frontend-ia.md`（草案）与 `7e38d86` 的实际代码。
>
> 本文只记录「代码里有什么、没有什么」，不新增需求、不批准待定项、不改写 R 正文。四态口径：**已实现** / **部分实现** / **未实现** / **明确不做**。

## 1. 判定口径

| 状态 | 含义 |
| --- | --- |
| 已实现 | R 的可观察行为在代码与测试中都有对应证据；未验证的环境限制单列，不倒扣为未实现。 |
| 部分实现 | 主路径可用，但 R 写明的某个可观察行为缺少入口、字段或界面。 |
| 未实现 | 没有对应表、路由或界面。 |
| 明确不做 | 需求正文之外，或已由决策记录排除在当前节点的范围。 |

「参数未验证」不等于「功能未实现」。例如 U-04/U-06/U-13 的取值已定稿但验证仍 `PENDING_VALIDATION`，下表单列风险，不把 R1/R7 判为未实现。

## 2. R1–R12 对照

| ID | 状态 | 实际实现（事实） | 缺口（差什么） | 证据位置 |
| --- | --- | --- | --- | --- |
| R1 | 已实现 | 注册 `POST /api/v1/auth/register`、登录 `POST /auth/login`、退出 `POST /auth/logout`、当前用户 `GET /auth/me`、CSRF `GET /auth/csrf`；HttpOnly Session Cookie + `XSRF-TOKEN` 双提交；跨账号读写在 404 下收敛。 | 无功能缺口。U-13 的 Cookie 时限、Session 清理与 CSRF 机制验证仍 `PENDING_VALIDATION`（参数风险，不是缺路由）。 | `backend/app/api/routes/auth.py`；`backend/tests/api/test_auth_goals.py`、`test_security_negative.py` |
| R2 | 已实现（筛选仍在前端） | `POST /goals`、`GET /goals`、`GET /goals/{goalId}`、`PATCH /goals/{goalId}`（`sourceVersion` 乐观锁、字段级更新、`GOAL/UPDATE` 审计）；字段含分类、优先级、截止日、每周可投入分钟、完成标准；列表页关键字/分类/优先级筛选（前端内存过滤）；详情页「编辑目标」弹窗。 | ① `GET /goals` 无服务端过滤参数（数据量级下 UI 内存筛选已满足可观察行为，是否下移待裁定）；② 详情页没有单独「近期安排」区块（U-12 口径已批准，但未落成独立视图）。 | `backend/app/api/routes/goals.py`、`backend/app/schemas/goals.py`；`frontend/src/pages/GoalsPage.tsx`、`GoalDetailPage.tsx`、`frontend/src/api/store.tsx`；`backend/tests/api/test_auth_goals.py` |
| R3 | 部分实现 | 阶段/任务随已确认方案落库；`GET /goals/{goalId}` 返回 `stages`/`tasks`；`PATCH /tasks/{taskId}` 只改 `status` 并推进 `sourceVersion`；状态集合 `TODO/IN_PROGRESS/BLOCKED/COMPLETED` 与显式重开按 U-03/D-2026-11-03-13 校验。 | 用户不能直接**改期限、优先级、预计投入、完成条件**（请求体 `extra="forbid"`，只允许 `status` + `sourceVersion`）；也没有直接新建阶段/任务的写入口（只能经方案确认）。这些字段的写路径超出已批准 D-2026-11-03-13 的范围。 | `backend/app/api/routes/tasks.py`、`backend/app/schemas/tasks.py`；`frontend/src/pages/TasksPage.tsx` |
| R4 | 已实现 | 执行记录 `POST/GET /tasks/{taskId}/execution-logs`；24h 内 `PATCH` 可更正实际分钟与备注并写审计（U-10）；服务端时间为准；记录挂在任务下，确认重排不删除。 | 无功能缺口。 | `backend/app/api/routes/tasks.py`；`backend/tests/api/test_tasks_execution.py` |
| R5 | 部分实现 | `POST /goals/{goalId}/planning-attempts`（`INITIAL`/`ADJUSTMENT`）、`GET`/`cancel`；Proposal 持久化、`GET/PUT /proposals/{id}` 差异与编辑、拒绝；生成过程不写任务。 | 「调用任务查询、可用时间计算、排期检查等**只读工具**」没有工具调用轨迹或工具层；当前是确定性 dev planner（`app/services/planning.py`）加可插拔 provider，真实模型端到端未验证（无 key 时回退确定性）。 | `backend/app/api/routes/planning.py`、`proposals.py`、`backend/app/services/planning.py`、`providers.py` |
| R6 | 已实现 | `ADJUSTMENT` 模式生成调整方案；已完成任务只允许 `KEEP`；原执行记录保留；确认路径不覆盖已完成任务。 | 无功能缺口。优先级与其余转换矩阵仍未批，属 R3 的字段写路径缺口。 | `backend/app/services/planning.py`、`backend/app/services/confirm.py`；`backend/tests/api/test_planning_proposals.py`、`test_confirm.py` |
| R7 | 已实现（本机开发） | `POST /proposals/{id}/confirm`：advisory lock、60s 租约、幂等键、崩溃恢复结果、`202 RESULT_PENDING_CHECK`、同事务审计、`FormalReadback` 回读；并发重复确认不重复写入。 | 生产/共享环境仍 BLOCK；U-06 的「事务已终止」证明依赖本机实验，外推未验证。 | `backend/app/services/confirm.py`、`backend/app/api/routes/confirm.py`；`backend/tests/api/test_confirm.py`、`test_concurrency.py` |
| R8 | 部分实现 | 列表（`GET /goals/{id}` 的 `tasks`）与日历（`GET /goals/{id}/calendar`）读同一批已确认任务；前端任务表与日历页共用 store；无第二份可写任务副本；看板未做。 | **看板**没有页面；`docs/design/frontend-ia.md` 与决策记录已明确把看板放到 11-13 之后，不构成节点缺口。 | `frontend/src/pages/TasksPage.tsx`、`CalendarPage.tsx`；`docs/ai/DECISIONS.md` |
| R9 | 已实现 | 日历投影返回 `isOverdue`/`isDueSoon`（U-08 阈值 3 天、可配置，D-2026-11-04-09）；日历页用红/橙标注；目标详情进度摘要显示逾期任务数；任务列表新增「提醒」列与页面内汇总（已逾期/即将到期/受阻），数据只读自日历投影，日历读取失败时明确提示且不补造标记。 | 无功能缺口。受阻任务的展示规则按状态列直出，不再单独批准阈值。 | `backend/app/api/routes/goals.py`、`backend/app/schemas/goals.py`；`frontend/src/pages/CalendarPage.tsx`、`TasksPage.tsx` |
| R10 | 部分实现 | `GET /goals/{id}/stats` 按 U-12 输出 `completionRate`、`statusCounts`、`overdueTasks`、`plannedMinutes`、`actualMinutes`、`plannedActualDifference`、`sourceVersion`；目标详情页读取并展示。 | **仪表盘页仍是占位**：只按状态计数画柱状图，文案自述「不是完成率、逾期或每周排期」，未展示 R10 要求的完成率、逾期数与计划/实际投入差。 | `backend/app/api/routes/goals.py`、`backend/app/schemas/goals.py`；`frontend/src/pages/DashboardPage.tsx`、`GoalDetailPage.tsx` |
| R11 | 部分实现 | 方案列表 `GET /goals/{id}/proposals`、确认结果 `GET /proposals/{id}/confirmation`、审计 `GET /goals/{id}/audits`（可按时间/实体过滤，append-only，含 before/after、actor、proposal/confirmation 关联）；确认与审计同事务；目标详情页新增「变更历史」只读表（时间、对象、操作、字段前后差异、关联提案/确认）。 | 方案历史与拒绝过程仍没有独立界面（规划页只显示当前待审方案）；工具调用过程记录缺失（与 R5 同一缺口）。 | `backend/app/api/routes/goals.py`、`confirm.py`；`frontend/src/pages/GoalDetailPage.tsx`；`backend/tests/api/test_tasks_execution.py` |
| R12 | 未实现 | 只有认证 `auth_sessions`；没有产品级 `agent_sessions` / 会话消息表、没有会话读取接口、没有「新会话从最新业务状态续接」的实现。 | 整条链缺失。上下文截取/摘要规则也尚未细化。 | `backend/app/models/entities.py`；`backend/app/api/routes/`（无会话路由） |

## 3. §4 待定项与实现的关系

| §4 问题 | 对应 R | 当前实现状态 | 结论 |
| --- | --- | --- | --- |
| 近期安排筛选语义 | R2 | 未落成独立视图；U-12 已批准公式 | 仍缺界面入口，需与目标编辑一起做 |
| 任务层级深度与状态转换 | R3 | 两层任务已落库；状态矩阵已校验 | 层级已实现；截止/优先级/预计/完成条件的写路径未批准 |
| 进度、完成率、状态分布、逾期、投入差 | R4、R10 | 后端统计已实现；仪表盘未接 | 差仪表盘展示 |
| 「即将到期」阈值与受阻提醒 | R9 | 阈值 3 天已代决；日历已用；任务列表未用 | 差任务列表与详情展示规则 |
| 时间单位/时区 | R2–R4、R8–R10 | 日历/统计按 `Asia/Shanghai`；UTC 存储 | 功能已实现，边界测试见证据包 |
| 认证载体、过期、CSRF | R1 | 已实现，参数验证未闭环 | 不是功能缺口 |
| 差异 DTO、来源修订、幂等、保留规则 | R5–R7、R11 | 差异/幂等已实现；保留期限 U-09 未批 | 保留期限不实现 |
| 生成状态、取消、超时 | R5–R7 | 状态与取消已实现；失效机制 U-05 未验 | 参数验证缺口 |
| 真实 MySQL/事务环境 | R1、R7–R11 | 本机 PostgreSQL 16 容器已跑通 | 生产/共享仍 BLOCK |

## 4. 明确不做与待裁定（本节点）

| 项 | 判断 | 依据 |
| --- | --- | --- |
| 看板 | 明确不做（11-13 之后） | `docs/design/frontend-ia.md` §2/§4；`DECISIONS.md` 看板范围条目 |
| 后台主动推送提醒 | 明确不做 | `docs/requirements.md` §3 范围外 |
| 原生移动端、团队协作、自动活动采集、游戏化、外部日历同步、复杂优化引擎 | 明确不做 | `docs/requirements.md` §3 范围外 |
| 导出、通知、多语言 | 不在 R1–R12，未批准 | 需求归档无对应条目；不为了「看起来完整」新增 |
| 服务端目标筛选参数 | 待裁定 | R2 的筛选已在 UI 内存实现；是否下移到 API 未定 |
| 任务期限/优先级/预计投入/完成条件编辑 | 待裁定 | 超出 D-2026-11-03-13 已批准的 status 写路径；需新决策 |
| 执行记录删除/重开 | 待裁定 | U-10 只批 24h 内更正 `actualMinutes`/`content` |
| 真实模型供应商端到端与工具调用轨迹 | 待验证 | 无 key；dev planner 与 provider 回退已有测试 |
| 产品级会话历史/跨会话续接（R12） | 未实现，待设计 | 无表、无接口；上下文规则未细化 |
| 生产/共享环境部署、正式迁移发布 | BLOCK | `docs/ai/GOVERNANCE.md` 闸门 |

## 5. 本节点选择的实现顺序（只列 ALLOW + 核心闭环）

依赖顺序：目标编辑（R2）→ 任务页到期提醒（R9）→ 变更历史展示（R11）→ 页面级测试与文档回填。仪表盘真实统计、任务字段编辑、R12 会话分别列为待裁定/待设计，不在本批硬做。

| 顺序 | 缺口 | 对应 R | 允许范围 | 前置依赖 |
| --- | --- | --- | --- | --- |
| 1 | 目标编辑（`PATCH /goals/{goalId}` + 前端表单） | R2 | 目标接口不在冻结 Contract；用户自有数据 | 无 — 已实现（PR #81，`D-2026-11-04-31`） |
| 2 | 任务列表/详情到期提醒（只读展示） | R9 | U-08 已代决 3 天；只读投影，不写任务 | 1（共享 detail 数据） — 已实现（PR #82，`D-2026-11-04-32`） |
| 3 | 变更历史查看（只读审计时间线） | R11 | 复用既有 `GET /goals/{id}/audits` | 无 — 已实现（PR #83，`D-2026-11-04-33`）；方案/拒绝历史仍待办 |
| 4 | 页面级 Vitest 用例与数字回填 | — | 测试与文档 | 1–3 完成后 — 已完成：PR #84（6 页面 / 19 条，前端合计 9 文件 / 52 条）；数字回填 PR 见 `TASK_LEDGER.md` `GR-T-087` |
