# R1–R12 需求实现缺口审计

> 状态：事实对照表（2026-11-04，第二版）。第一版基于 `7e38d86`；本版基于 `3daa694`（含 #86 任务字段编辑）。
>
> **口径修正（用户 2026-11-04 指令，最高优先级）**：R1–R12 **全部在范围内**，不使用「明确不做 / 待裁定」收口。原表中归入这两类的条目一律改为「进行中」，并写明负责线与完成判据。只有 `docs/requirements.md` §3 已明确排除的非目标，或因用户书面授权而保持 BLOCK 的环境项，才保留「范围外 / BLOCK」——它们是被用户排除或冻结，不是功能被删减。
>
> 依据：`docs/requirements.md`（R1–R12，归档日 2026-10-24）、`docs/requirements-gap.md`（2026-11-03）、`docs/design/frontend-ia.md`、`docs/ai/DECISIONS.md`（`D-2026-11-04-31`～`-36`）与实际代码。
>
> 本文只记录「代码里有什么、还差什么、谁负责、怎样算完成」，不新增需求、不改写 R 正文。

## 1. 判定口径

| 状态 | 含义 |
| --- | --- |
| 已实现 | R 的可观察行为在代码与测试中都有对应证据；未验证的环境限制单列，不倒扣为未实现。 |
| 进行中 | 已排期并有负责线；主路径可能已通，剩余部分有明确完成判据。 |
| 范围外 / BLOCK | 仅限 `docs/requirements.md` §3 已明确排除的非目标，或用户书面保持 BLOCK 的生产/共享环境项。不属于功能缺口。 |

「参数未验证」不等于「功能未实现」。U-04/U-06/U-13 的取值已定稿但验证仍 `PENDING_VALIDATION`，下表单列风险，不把 R1/R7 判为未实现。

## 2. R1–R12 对照

| ID | 状态 | 负责线 | 已落地事实 | 剩余工作与完成判据 | 证据位置 |
| --- | --- | --- | --- | --- | --- |
| R1 | 已实现 | 后端 | 注册 `POST /api/v1/auth/register`、登录 `POST /auth/login`、退出 `POST /auth/logout`、当前用户 `GET /auth/me`、CSRF `GET /auth/csrf`；HttpOnly Session Cookie + `XSRF-TOKEN` 双提交；跨账号读写在 404 下收敛。 | 无功能缺口。U-13 的 Cookie 时限、Session 清理与 CSRF 机制验证仍 `PENDING_VALIDATION`（参数风险，不是缺路由）。 | `backend/app/api/routes/auth.py`；`backend/tests/api/test_auth_goals.py`、`test_security_negative.py` |
| R2 | 进行中（收尾） | 前端（视图）；后端（仅当筛选下移） | 创建、字段级编辑、列表、详情、筛选均已可用：`POST /goals`、`GET /goals`、`GET /goals/{goalId}`、`PATCH /goals/{goalId}`（`sourceVersion` 乐观锁、字段级更新、`GOAL/UPDATE` 审计）；字段含分类、优先级、截止日、每周可投入分钟、完成标准；列表页关键字/分类/优先级筛选（前端内存过滤）；详情页「编辑目标」弹窗。 | ① 详情页独立「近期安排」区块（前端）：按期限升序显示未完成任务，可跳任务页/日历。**完成判据**：详情页出现该区块，空态与失败态有明确文案，不读待审方案。② `GET /goals` 服务端筛选（后端，低优先）：**完成判据**：`keyword/category/priority` 查询参数生效且与前端内存筛选结果一致；下移不阻塞 R2 现有可观察句。 | `backend/app/api/routes/goals.py`、`backend/app/schemas/goals.py`；`frontend/src/pages/GoalsPage.tsx`、`GoalDetailPage.tsx`、`frontend/src/api/store.tsx`；`backend/tests/api/test_auth_goals.py` |
| R3 | 已实现 | 后端 + 前端 | 阶段/任务随已确认方案落库；`GET /goals/{goalId}` 返回 `stages`/`tasks`；`PATCH /tasks/{taskId}` 支持 `status`、`dueDate`、`priority`、`plannedMinutes`、`completionCriteria`（`D-2026-11-04-36`，PR #86），沿用 `sourceVersion` 乐观锁与 `goal_audits`；状态集合 `TODO/IN_PROGRESS/BLOCKED/COMPLETED` 与显式重开按 U-03/`D-2026-11-03-13` 校验；前端任务页有编辑弹窗。 | R3 可观察句（状态、期限、优先级、预计投入、完成条件可更新且刷新后保留）已覆盖。**不编辑** `title`/`stageId`/`goalId`，**不删除**任务——这些不在 R3 可观察句内，属新增写路径，需另行立需求。 | `backend/app/api/routes/tasks.py`、`backend/app/schemas/tasks.py`、`backend/tests/api/test_tasks_execution.py`；`frontend/src/pages/TasksPage.tsx` |
| R4 | 已实现 | 后端 | 执行记录 `POST/GET /tasks/{taskId}/execution-logs`；24h 内 `PATCH` 可更正实际分钟与备注并写审计（U-10）；服务端时间为准；记录挂在任务下，确认重排不删除。 | 无功能缺口。 | `backend/app/api/routes/tasks.py`；`backend/tests/api/test_tasks_execution.py` |
| R5 | 进行中 | 后端（工具层与轨迹）；前端（轨迹展示） | `POST /goals/{goalId}/planning-attempts`（`INITIAL`/`ADJUSTMENT`）、`GET`/`cancel`；Proposal 持久化、`GET/PUT /proposals/{id}` 差异与编辑、拒绝；生成过程不写任务；可插拔 provider（mock / deterministic / OpenAI 兼容端点，无 key 回退确定性）。 | 缺「只读工具层与调用轨迹」：生成时记录读取了哪些目标/任务/执行记录、可用时间与排期检查的入参出参。**完成判据**：生成响应含 `toolCalls[]`（工具名/入参/结果摘要/耗时），规划页「生成说明」逐步可见；生成前后任务与执行记录行数不变。真实模型端到端已于 2026-11-13 跑通（#178，当前环境已配 key、`effective=openai`），不阻塞工具层。 | `backend/app/api/routes/planning.py`、`proposals.py`、`backend/app/services/planning.py`、`providers.py`；`frontend/src/pages/PlanningPage.tsx` |
| R6 | 已实现 | 后端 | `ADJUSTMENT` 模式生成调整方案；已完成任务只允许 `KEEP`；原执行记录保留；确认路径不覆盖已完成任务。 | 无功能缺口。优先级与其余转换矩阵受 R3 字段集合约束，已按 `D-2026-11-04-36` 落地可编辑项。 | `backend/app/services/planning.py`、`backend/app/services/confirm.py`；`backend/tests/api/test_planning_proposals.py`、`test_confirm.py` |
| R7 | 已实现（本机开发） | 后端 | `POST /proposals/{id}/confirm`：advisory lock、60s 租约、幂等键、崩溃恢复结果、`202 RESULT_PENDING_CHECK`、同事务审计、`FormalReadback` 回读；并发重复确认不重复写入。 | 生产/共享环境仍 BLOCK；U-06 的「事务已终止」证明依赖本机实验，外推未验证。 | `backend/app/services/confirm.py`、`backend/app/api/routes/confirm.py`；`backend/tests/api/test_confirm.py`、`test_concurrency.py` |
| R8 | 进行中 | 前端（看板页）；后端（配合只读投影） | 列表（`GET /goals/{id}` 的 `tasks`）与日历（`GET /goals/{id}/calendar`）读同一批已确认任务；前端任务表与日历页共用 store；无第二份可写任务副本。 | 看板页未落地：`/goals/:goalId/board`，四列 `TODO/IN_PROGRESS/BLOCKED/COMPLETED`，卡片改状态复用 `PATCH /tasks/{taskId}` + `sourceVersion`，逾期/受阻标记复用日历投影。**完成判据**：同一任务在列表、看板、日历刷新后状态与期限一致；看板改状态后另两视图同源更新；看板不保存独立任务副本；窄屏可用。 | `frontend/src/pages/TasksPage.tsx`、`CalendarPage.tsx`；`backend/app/api/routes/goals.py` |
| R9 | 已实现 | 后端 + 前端 | 日历投影返回 `isOverdue`/`isDueSoon`（U-08 阈值 3 天、可配置，`D-2026-11-04-09`）；日历页红/橙标注；目标详情显示逾期任务数；任务列表「提醒」列与页面内汇总（已逾期/即将到期/受阻）；日历读取失败时明确提示且不补造标记。 | 无功能缺口。后台主动推送按 `requirements.md` §3 明确排除，页面内提醒已覆盖 R9。 | `backend/app/api/routes/goals.py`、`backend/app/schemas/goals.py`；`frontend/src/pages/CalendarPage.tsx`、`TasksPage.tsx` |
| R10 | 进行中 | 前端（仪表盘页）；后端（已就绪） | `GET /goals/{id}/stats` 按 U-12 输出 `completionRate`、`statusCounts`、`overdueTasks`、`plannedMinutes`、`actualMinutes`、`plannedActualDifference`、`sourceVersion`；目标详情页读取并展示。 | 仪表盘页仍为占位：只按状态计数，文案自述「不是完成率、逾期或每周排期」。**完成判据**：`/dashboard` 读取 stats（单目标或跨目标聚合）展示完成率、状态分布、逾期数、计划/实际差，标注数据来源与刷新时间，空态明确；与目标详情数字一致；不用模拟数据。 | `backend/app/api/routes/goals.py`、`backend/app/schemas/goals.py`；`frontend/src/pages/DashboardPage.tsx`、`GoalDetailPage.tsx` |
| R11 | 进行中 | 前端（历史界面）；后端（接口已就绪） | 方案列表 `GET /goals/{id}/proposals`、确认结果 `GET /proposals/{id}/confirmation`、审计 `GET /goals/{id}/audits`（可按时间/实体过滤，append-only，含 before/after、actor、proposal/confirmation 关联）；确认与审计同事务；目标详情页「变更历史」只读表。 | 方案历史与拒绝过程仍无独立界面（规划页只显示当前待审）。**完成判据**：目标详情或规划页可列出该目标全部方案（状态/模式/时间/修订/来源版本），点开可看差异与拒绝原因/时间；列表与 `audits` 对得上；失败/拒绝与业务变更视觉可分。 | `backend/app/api/routes/goals.py`、`confirm.py`；`frontend/src/pages/GoalDetailPage.tsx`；`backend/tests/api/test_tasks_execution.py` |
| R12 | 进行中（设计+接口先行） | 后端（表与接口）；前端（会话页） | 认证 `auth_sessions` 已按用户隔离；方案与审计可追溯到发起用户与时间。 | 产品级会话链尚未落地：缺 `agent_sessions`/消息表、会话读取接口、新会话从最新持久化状态续接。**完成判据**：新会话可读取授权范围内历史消息与最新目标/任务/记录；历史消息只读、无写入通道；旧消息不能覆盖当前状态（变更仍须新 Proposal + 确认）。上下文截取规则需随实现写入设计文档。当前代码进度：表与接口 0，设计占位 1。 | `backend/app/models/entities.py`；`backend/app/api/routes/`（无会话路由） |

## 3. §4 待定项与实现的关系

| §4 问题 | 对应 R | 当前实现状态 | 结论 |
| --- | --- | --- | --- |
| 近期安排筛选语义 | R2 | 未落成独立视图；U-12 已批准公式 | 进行中（前端），见 §2 R2 判据 |
| 任务层级深度与状态转换 | R3 | 两层任务已落库；状态矩阵已校验；字段编辑已落地 | 已实现 |
| 进度、完成率、状态分布、逾期、投入差 | R4、R10 | 后端统计已实现；仪表盘未接 | 进行中（前端），见 §2 R10 判据 |
| 「即将到期」阈值与受阻提醒 | R9 | 阈值 3 天已代决；日历与任务列表均已使用 | 已实现 |
| 时间单位/时区 | R2–R4、R8–R10 | 日历/统计按 `Asia/Shanghai`；UTC 存储；DST/闰日/跨年用例通过 | 已实现，边界测试见证据包 §19 |
| 认证载体、过期、CSRF | R1 | 已实现，参数验证未闭环 | 已实现；参数风险单列 |
| 差异 DTO、来源修订、幂等、保留规则 | R5–R7、R11 | 差异/幂等已实现；保留期限 U-09 未批 | 功能已实现；**不物理删除过期方案**（U-09 未定），保留期限属参数待定，不是功能缺口 |
| 生成状态、取消、超时 | R5–R7 | 状态与取消已实现；失效机制 U-05 未验 | 已实现；参数验证缺口 |
| 真实 MySQL/事务环境 | R1、R7–R11 | 本机 PostgreSQL 16 容器已跑通（`D-2026-11-03-10` 改库型） | 已实现（本机）；生产/共享 BLOCK |

## 4. 范围与进度判定

| 项 | 判定 | 负责线 / 完成判据 | 依据 |
| --- | --- | --- | --- |
| 看板 | **进行中**（原「明确不做」作废） | 前端；判据见 §2 R8 | 用户 2026-11-04 口径修正；`D-2026-11-03-09` 的「11-13 不含看板」只约束该节点排期，不再作为功能砍除依据 |
| 仪表盘真实统计 | **进行中**（原「占位/待裁定」作废） | 前端；判据见 §2 R10 | 用户口径修正；`D-2026-11-04-05` 已提供 stats 接口 |
| 方案历史 / 拒绝历史界面 | **进行中** | 前端；判据见 §2 R11 | 用户口径修正；接口已就绪 |
| 产品级会话历史 / 跨会话续接（R12） | **进行中**（代码未落地） | 后端→前端；判据见 §2 R12 | 用户口径修正；原表「未实现，待设计」作废 |
| 只读工具层与生成轨迹 | **进行中** | 后端（工具层）、前端（展示）；判据见 §2 R5 | 用户口径修正 |
| 任务字段编辑 | **已实现** | 后端 + 前端；#86 | `D-2026-11-04-36` |
| 服务端目标筛选 | **进行中（低优先）** | 后端；判据见 §2 R2 | UI 内存筛选已满足 R2 可观察句，下移是性能与一致性改进 |
| 执行记录删除/重开 | 不在 R1–R12 可观察句 | — | R4 只要求追加、重算与限窗更正；新增删除/重开需另立需求，不冒充缺口 |
| 导出、通知、多语言 | 不在 R1–R12 | — | 需求归档无对应条目；不新增需求，也不写成「已砍」 |
| 后台主动推送提醒、原生移动端、团队协作、自动活动采集、游戏化、外部日历同步、复杂优化引擎 | **范围外（用户已明确排除）** | 替代方案见 `docs/acceptance/acceptance-criteria.md` §4 | `docs/requirements.md` §3（源自 v7 选题报告与项目简述） |
| 真实模型供应商端到端 | **已完成（2026-11-13）** | 后端；#178 已配置 key 跑通真实端点生成/拒绝/确认并留存证据；质量评测仍未做 | `docs/testing/evidence/2026-11-13/real-provider/` |
| 生产/共享环境部署、正式迁移发布 | **BLOCK（用户书面保持）** | 用户授权后解除 | `GOVERNANCE.md` §9、`D-2026-11-03-10/-16`；不是功能砍除 |

## 5. 本节点实现顺序（含新增项，按依赖与现场可演示性排序）

| 顺序 | 工作 | 对应 R | 负责线 | 状态 / 前置依赖 |
| --- | --- | --- | --- | --- |
| 1 | 目标编辑（`PATCH /goals/{goalId}` + 前端表单） | R2 | 后端 + 前端 | 已实现（PR #81，`D-2026-11-04-31`） |
| 2 | 任务列表/详情到期提醒（只读展示） | R9 | 前端 + 后端 | 已实现（PR #82，`D-2026-11-04-32`） |
| 3 | 变更历史查看（只读审计时间线） | R11 | 前端 | 已实现（PR #83，`D-2026-11-04-33`） |
| 4 | 页面级 Vitest 用例与数字回填 | — | 测试 + 前端 | 已完成（PR #84；6 页面 / 19 条） |
| 5 | 任务字段编辑（期限/优先级/预计/完成条件） | R3 | 后端 + 前端 | 已实现（PR #86，`D-2026-11-04-36`） |
| 6 | 仪表盘接真实 `stats` | R10 | 前端 | 进行中；依赖 #5 后的 `sourceVersion` 与 stats（已就绪） |
| 7 | 看板页（四列 + 复用任务写入） | R8 | 前端 | 进行中；依赖 6 的同一 store 读法 |
| 8 | 方案历史/拒绝历史界面 | R11 | 前端 | 进行中；接口已就绪，可与 6/7 并行（文件不冲突） |
| 9 | 只读工具层 + `toolCalls` 轨迹 | R5 | 后端 → 前端展示 | 进行中；不依赖 key，先用确定性 planner 记录 |
| 10 | 产品级会话（R12） | R12 | 后端（表/接口）→ 前端（页面） | 进行中；需先写会话设计（上下文截取、保留期限与 U-09 对齐） |
| 11 | 服务端目标筛选 | R2 | 后端 | 进行中（低优先）；不阻塞其它项 |

## 6. 文档一致性待修（交合并入口）

| 现象 | 处理建议 |
| --- | --- |
| `docs/design/api-skeleton.md` §14.2 仍列「`PATCH /api/v1/goals/{goalId}` 未注册」，与同节 §14.1（已注册，`D-2026-11-04-31`）自相矛盾 | 由设计/后端角色删除该行或改为「已注册」；本文件不越权改设计文档 |
| `docs/requirements.md` §3 仍写 MySQL，代码与本机基线为 PostgreSQL 16 | 需求归档不因实现变更回写；以 `D-2026-11-03-10` 与本页为准，答辩时按「基线变更已记录」解释 |
| `docs/requirements-gap.md`（2026-11-03）早于 `D-2026-11-04-09/-10/-31`～`-36` | 保留为历史缺口说明；当前事实以本文件为准 |
| `docs/PROJECT_STATUS.md`、`docs/ai/TASK_LEDGER.md` 需反映「看板/仪表盘/方案历史/会话/工具轨迹为进行中」 | 本角色不并行写共享文件；变更清单写在本 PR 描述，交程序总负责人汇总 |
