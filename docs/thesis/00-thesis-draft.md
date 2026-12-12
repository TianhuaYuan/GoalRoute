# GoalRoute：面向个人学习目标的结构化规划与执行跟踪系统（工程论文草稿）

> 状态：完整草稿（2026-11-04），按通用工程论文结构编排。
> 引用纪律：文中每个数字都来自仓库内的真实命令输出或证据文档；**Mock / 确定性 planner 的结果一律标注为 mock**；真实模型相关数字只支撑「结构与语义校验通过」的结论，不支撑质量结论；未完成的人工 UI 点检与生产环境验证显式标注为未做。
> 学校模板（章节、字数、引用格式、查重）到位后，本稿可直接重排；分册素材见 [`README.md`](README.md) 中的 01–06。

## 摘要

个人学习计划工具的常见失败点不在「列出任务」，而在「计划与执行之间缺少一条可验证的闭环」：自由文本计划难以稳定落库，AI 生成结果难以安全应用，执行记录与进度统计容易失去一致性。GoalRoute 以「目标—阶段—任务」三层结构为数据骨架，把一次规划建模为**一次可审计的确认事务**：模型只产出结构化方案（proposal），方案经服务端结构校验与差异（diff）计算后由用户显式确认，确认过程以幂等键、源版本号、内容摘要和审计记录共同约束；执行侧提供任务状态机、执行记录与限时纠错，并以只读统计与日历投影反馈进度。

系统采用 FastAPI + PostgreSQL + React/TypeScript 的分层实现，在本机 Docker 与 CI 环境完成工程验证：后端容器内测试 `224 passed`（2026-11-16，`28` 个测试文件），覆盖率基线为 `94%`（`3192` 条语句、`180` 条未覆盖，2026-11-16 实测，不设门槛）；OpenAPI 实测 `33` 条路径 / `40` 个操作，并有契约测试锁定；安全侧覆盖 CSRF、会话生命周期与跨账号隔离的负向用例；前端 `30` 个文件、`195` 条 Vitest 用例通过（2026-11-16 本机与 CI 复测；2026-11-15 曾为 `26` 个文件 / `163` 条），构建通过（主包约 `800 kB`、样式包约 `102 kB`；日历页与统计页已拆为按需加载）；后端 `ruff` 与 `mypy` 均为 `0` 错误并接入 CI。**真实大模型 provider（DeepSeek `deepseek-flash`，OpenAI 兼容端点）已接入并实测**：评测集 10 例升级到全量质量断言后跑 10 轮共 100 次调用，结构校验 100% 合法、单任务粒度与依赖顺序零违规、确定性兜底回退仅 1%；经两轮提示词迭代（周预算流程与预算字段禁令），9/10 用例十轮全过容量断言，剩余 1 类用例（截止日期与目标体量冲突）的容量超载被量化为已知局限。真实模型产出的方案已走完「确认 → 原子写入 → 回读核对」链路，已完成任务语义护栏在真实输出上生效；与确定性 planner 的对照显示两者为「主链路 + 兜底」分工。上述数字用于说明**链路、校验与分域质量结论可用**；不外推到其他模型与配置；生产与共享环境部署仍处于冻结状态。

**关键词**：学习目标管理；结构化生成；确认事务；幂等；审计；FastAPI；PostgreSQL

## 1 绪论

### 1.1 背景

个人学习目标（如「八周掌握某方向」）通常同时包含三件事：目标本身、阶段划分与可执行任务。通用待办工具能记录任务，却很少同时处理三件事：计划从哪来、计划如何安全落库、执行偏差如何回流为进度。引入大模型后，第三点变得更突出：生成文本易读但难校验，直接写入数据库又会带来重复应用、覆盖他人数据、无法解释变更等问题。

### 1.2 问题定义

本文将问题拆为四个可工程化的子问题：

1. **结构一致性**：如何把自由文本计划转换为可存储、可校验、可比较的结构化数据。
2. **应用安全**：如何让「生成结果 → 数据库」这一步可重复、可解释、可回滚，且不越权。
3. **执行闭环**：如何让任务状态与执行记录在多次写入后仍保持一致，并支持有限纠错。
4. **可验证性**：如何用可复跑的测试与证据证明上述能力真实存在，而不是停留在演示文稿。

### 1.3 本文工作

- 设计并实现 GoalRoute：目标/阶段/任务三层模型，配合规划尝试、方案、确认执行三类过程实体。
- 提出并落地「确认事务」机制：幂等键 + 源版本号 + 内容摘要 + 审计 + 失败落态。
- 实现任务状态机、执行记录与 24 小时限时纠错，并以只读统计与日历投影形成反馈。
- 接入真实大模型 provider 并完成结构与语义评测、质量口径 v1 的 10 轮分布与确定性 planner 对照，真实方案走完确认写入链路（§6.4a）。
- 建立可机检的工程证据：后端测试与覆盖率、OpenAPI 契约测试、安全负向用例、依赖扫描、备份恢复演练、前端构建与自动化 UI 探针。
- 明确边界：模型计划质量、生产部署与人工可用性研究尚未完成。

## 2 相关工作

**任务与目标管理工具。** 通用待办产品以「条目 + 完成状态」为中心，擅长记录，弱于计划生成与版本化应用；项目型工具提供阶段与依赖，但通常假设计划由人手工维护。

**LLM 规划与结构化输出。** 近年工作多将 LLM 输出约束为 JSON 或函数调用参数，以降低解析失败率。GoalRoute 沿用「结构化输出 + 服务端二次校验」的思路，但进一步把输出当作**待确认方案**而非直接写入，避免模型错误直接污染数据。

**幂等与事务性 API。** 幂等键、乐观并发（版本号）与内容摘要是支付/订单系统的成熟实践。本文将其迁移到「方案确认」这一场景，用同一组约束同时解决重复提交、过期方案与内容漂移。

**可观测性与可验证交付。** 以请求 id 串联日志、以只读诊断端点暴露进程内指标，是中小规模服务的常见轻量方案。本文额外强调「证据可复跑」：测试、契约、扫描与恢复演练都保留命令与输出。

## 3 系统设计

### 3.1 总体架构

系统分为四层：

| 层 | 组成 | 职责 |
| --- | --- | --- |
| 前端 | React + TypeScript + Vite + Tailwind CSS 4 / Radix UI | 目标、方案预览、阶段任务、看板、执行记录、仪表盘、日历、审计视图 |
| API | FastAPI 路由 + Pydantic 模式 | 鉴权、CSRF、参数校验、契约化错误信封 |
| 领域服务 | 规划、方案校验与差异、确认事务、任务状态、统计投影 | 业务规则与事务边界 |
| 存储 | PostgreSQL 16 + Alembic 迁移 | 一致性、审计、幂等记录 |

部署形态为本机 Docker Compose（backend / frontend / db）。**生产与共享环境未部署**，本文不给出生产拓扑的性能结论。图示源码见 [`06-diagrams.md`](06-diagrams.md)。

### 3.2 数据模型

核心实体与约束（迁移 `0001`–`0009`，`head` 为 `0009`，共 16 张表，业务表 15 张；2026-11-14 取数）：

- `goals`：目标主体，`revision` 单调递增，用于生成 `sourceVersion`。
- `stages` / `tasks`：阶段与任务，任务带状态、期限、预计与实际分钟数。
- `planning_attempts`：一次生成尝试，记录请求 id、状态、错误与结果引用。
- `planning_traces`：一次生成尝试内的六步轨迹，`(attempt_id, sequence)` 唯一、append-only，状态为 `OK`/`FALLBACK`/`FAILED`。
- `proposals`：结构化方案，带 `proposal_revision`、`source_version`、`summary` 与命令集。
- `confirmation_executions`：确认执行记录，保存幂等键、内容摘要、结果与失败落态。
- `execution_logs`：执行记录，支持 24 小时内本人纠错并写审计。
- `goal_audits`：只读审计流水，记录确认、任务状态与执行记录变更。
- `agent_sessions` / `agent_messages`：后端智能体会话与消息；消息序号由服务端在会话行锁内分配，同一会话内的幂等键由部分唯一索引兜底；前端会话页 `/goals/:goalId/sessions` 已在 #178 提供。
- `users` / `auth_sessions`：账号与会话。

设计要点：**身份只来自服务端会话**，客户端传入的 `userId` 一律不采信；跨账号访问统一返回 `404`，避免泄露资源是否存在。详见 [`02-data-model.md`](02-data-model.md)。

### 3.3 接口设计

接口按资源分组，统一 `/api/v1` 前缀，错误体为 `{ "error": { "code", "message", "details?", "requestId"? } }`，并回写 `X-Request-ID`。实测路由表与错误码总表见 [`../design/api-skeleton.md`](../design/api-skeleton.md) §14；路由集合由 [`test_openapi_contract.py`](../../backend/tests/api/test_openapi_contract.py) 做等值断言，新增或删除路由必须同步文档与测试。

## 4 关键机制

### 4.1 从自由文本到结构化方案

规划器被抽象为 provider 接口，输出必须满足预定义结构（阶段、任务、依赖、预计时长）。服务端对输出做二次校验：结构合法性、引用完整性、是否产生有效变更、是否误改已完成任务；不合法则拒绝并给出可读的 violations，而不是静默修补，两次仍不可用则回退到确定性 planner 保证主链路可用。生产 provider 为 **DeepSeek `deepseek-flash`**（OpenAI 兼容端点，JSON Output 模式），请求侧按官方约束设置 `response_format={"type":"json_object"}`、显式 `max_tokens` 并对空输出重试一次；无 key 环境回落到确定性 planner，用于稳定验证链路。真实模型评测见 §6.2。

### 4.2 方案差异与用户确认

方案不是直接写库，而是先计算与当前数据的差异（新建/更新/删除），并标注引用对象。用户看到的是「将要发生什么」，确认时提交 `proposalRevision`、`sourceVersion`、`summary` 与命令集。服务端校验：

- 版本是否过期（`409 SOURCE_VERSION_CONFLICT`）；
- 方案是否仍待审（`409 PROPOSAL_NOT_PENDING`）；
- 内容是否与方案一致（`409 CONFIRMATION_CONTENT_MISMATCH`）；
- 幂等键是否复用（`409 IDEMPOTENCY_KEY_REUSED` / 进行中 `CONFIRMATION_IN_PROGRESS`）。

确认在同一事务内应用命令并写审计；失败落态区分 `BUSINESS_FAILED`、`FAILED_ROLLED_BACK` 与 `INTERRUPTED_UNCERTAIN`，避免把未知结果伪装成成功。

### 4.3 任务状态与执行记录

任务状态按显式状态机迁移：`TODO` 可到 `IN_PROGRESS`/`BLOCKED`，`IN_PROGRESS` 可到 `TODO`/`BLOCKED`/`COMPLETED`，`BLOCKED` 可回 `TODO`/`IN_PROGRESS`，`COMPLETED` 只允许显式重开为 `TODO`；每次写入都要求匹配 `sourceVersion`，冲突即拒绝。执行记录支持幂等创建；纠错限定为**本人、创建后 24 小时内、仅 `actualMinutes` 与备注**，越界返回 `409/422` 并写审计（`D-2026-11-04-10`）。

### 4.4 反馈投影

统计端点输出任务数、完成率与时长汇总；日历端点把任务期限投影为事件，并给出时区、`dueSoonDays`（默认 3 天，可配置，`D-2026-11-04-07/-09`）与无期限任务数。两者均为**只读投影**，不产生独立副本，避免第二份事实来源。

### 4.5 扩展功能设计

本节补四段本轮新进主干的扩展功能。四者共用同一条原则：新功能只读或追加，不绕过既有确认事务与归属校验；凡是会改变正式状态的入口，仍走同一条写入路径。

#### 4.5.1 智能体会话（R12）

智能体会话最初是**后端**最小可用的会话资源（#178 后已补前端只读会话页），**前端会话页面在 #178 前未实现**。它只做四件事：建会话、列会话、读会话、追加消息；不提供流式输出，也不在服务端调用模型。

接口为 `POST /api/v1/agent-sessions`（201，返回 `sessionId`、可选 `goalId`、`title`、`status`、`startedAt`、`lastActivityAt`）、`GET /api/v1/agent-sessions`（分页 `limit` 1–50、默认 20，`offset` ≥ 0，按 `lastActivityAt` 倒序、同值再按 `id` 倒序，返回 `items/total/limit/offset`）、`GET /api/v1/agent-sessions/{sessionId}`（会话与完整消息，消息按 `sequenceNo` 升序）、`POST /api/v1/agent-sessions/{sessionId}/messages`（`role` 当前使用 `USER`/`ASSISTANT`，schema 允许 `USER/ASSISTANT/TOOL/SYSTEM`；`content` ≤ 8000 字符；必须携带 UUID 格式 `Idempotency-Key`）。创建时可绑定一个 `goalId`，该目标必须属于当前账号，否则与不存在一样返回 `404`。

会话隔离按 `agent_sessions.user_id`：列表只返回本人会话；详情与追加都先按 `public_id + user_id` 定位，跨账号与不存在统一 `404 RESOURCE_NOT_FOUND`。绑定目标只在创建阶段校验一次，之后读取只信任库内 `goal_id`。

消息幂等由三样东西共同保证：`sessionId/role/content` 规范化 JSON 的 SHA-256 指纹；`agent_sessions` 行锁内取 `max(sequence_no)+1`；`(session_id, sequence_no)` 唯一与 `(session_id, idempotency_key)` 部分唯一索引。同键同体返回 `200` 且 `replayed=true`；同键异体 `409 IDEMPOTENCY_KEY_REUSED`；会话关闭 `409 SESSION_CLOSED`；序号冲突先回查再重放或 `409 SEQUENCE_CONFLICT`；非 UUID 键在进事务前返回 `400`。

会话链路明确不做：流式、服务端模型调用（规划链路的真实 provider 调用不在此列，见 §6.5）、把历史记录当事实来源。`ASSISTANT` 消息由调用方以确定性 stub 通过同一端点写入；新会话读取正式数据而不是沿用旧对话。该取舍让 R12 先成为“可验证的后端会话底座”。

#### 4.5.2 工具轨迹（R5）

每次生成尝试有一条独立的 `planning_traces` 流，字段为 `goal_id`、`attempt_id`、`sequence`、`step`、`status`、`provider`、`duration_ms`、`detail`（JSONB）与 `created_at`；`(attempt_id, sequence)` 唯一，`status` ∈ `OK/FALLBACK/FAILED`，`sequence ≥ 1`、`duration_ms ≥ 0`。轨迹 append-only，不更新也不删除历史行。

六个步骤按序落一行：`SNAPSHOT`、`PROVIDER_SELECT`、`PROVIDER_PLAN`、`VALIDATE_COMMANDS`、`EVALUATE_DIFFS`、`PERSIST_PROPOSAL`。`detail` 只放计数、错误码与少量结构化事实，不写提示词、原始模型输出或思维链。

写入是 best-effort：轨迹写失败不阻断方案生成，代价是读取侧必须允许空洞，不能把“序号连续”当作业务不变量。后端提供只读端点 `GET /api/v1/goals/{goalId}/planning-attempts/{attemptId}/trace`，先校验目标归属，再按 `sequence` 升序返回；跨账号与不存在统一 `404`。**前端界面未实现轨迹展示**，本轮交付的是后端只读端点与数据口径，并在未验证项中如实标注。

#### 4.5.3 任务看板（R8）

看板把同一份已确认任务按四个状态分列：`TODO`、`IN_PROGRESS`、`BLOCKED`、`COMPLETED`。四列不是另建的数据视图，而是对任务状态字段的投影；看板、任务列表与日历读取同一份已确认任务，待审方案不会提前出现在任何一列。

改状态有两种入口：拖拽卡片到另一列，或改卡片上的状态下拉框；两者都调用同一个 `PATCH /api/v1/tasks/{taskId}`，提交 `status` 与 `sourceVersion`。服务端在事务内锁定目标、复核归属与版本、按允许矩阵校验转换，成功则推进 revision 并写审计。允许矩阵为：`TODO→IN_PROGRESS/BLOCKED`；`IN_PROGRESS→TODO/BLOCKED/COMPLETED`；`BLOCKED→TODO/IN_PROGRESS`；`COMPLETED→TODO`（显式重开）。矩阵外返回 `422 INVALID_REQUEST`，版本过期返回 `409 SOURCE_VERSION_CONFLICT`。

交互约定是“失败不搬家”：请求失败时卡片留在原列，不做乐观移动，也不在本地伪造新状态；保存中的卡片单独禁用，避免同一任务并发提交。目标没有已确认任务时显示空态，并给出“去方案预览”入口。

#### 4.5.4 仪表盘（R10）

仪表盘只做聚合，不新增事实。前端按当前用户的目标列表逐个并行调用 `GET /api/v1/goals/{goalId}/stats`，再汇总为 `totalTasks`、`completedTasks`、`overdueTasks`、`plannedMinutes`、`actualMinutes`、`completionRate`、`plannedActualDifference` 与 `statusCounts`。

汇总口径与单目标统计一致：只统计已确认任务；完成率 = `completedTasks / totalTasks`，`totalTasks` 为 0 时返回 `null` 而不是 0%；计划/实际差异 = `Σ actualMinutes − Σ plannedMinutes`，且只在至少有一条执行记录时计算，避免把“没有记录”误报成“节省了全部计划时间”；逾期按用户时区（默认 `Asia/Shanghai`）的当天日期判断，已完成任务不计入逾期。失败时显示 `Alert` 并提供重试。

### 4.6 安全与可观测性

- 会话 Cookie 为 `HttpOnly` + `SameSite=Lax`，CSRF 采用双提交（可读 Cookie + 请求头），写操作统一校验。
- 全局中间件写入 `X-Request-ID` 与安全响应头；未捕获异常与框架 404/405 统一转为契约信封。
- 日志为单行 JSON，敏感字段脱敏；错误收件箱与最小指标端点为进程内实现，仅在 `APP_ENV=local` 暴露，不接付费服务。

## 5 实现

### 5.1 技术栈与工程约束

后端 Python 3.12 + FastAPI + SQLAlchemy + Alembic；数据库 PostgreSQL 16；前端 React + TypeScript + Vite + Tailwind CSS 4 + Radix UI（shadcn 组件层），配合 `motion`（npm 依赖，动效）与 Magic UI（组件源码复用，MIT）；已移除 antd，`VITE_DATA_SOURCE` 支持 mock 与 api 双数据源。密钥仅存于 `.env`；开发流程约束为「不强推、不改历史、不删数据」。

### 5.2 前端质量

前端在 api 模式接通真实接口（目标、方案、任务状态、执行记录、统计、日历与审计）；审计为后端只读接口，前端在目标详情提供变更历史视图，无独立审计页。本轮补充：skip link 与 `nav`/`main` 地标、`aria-busy`、图表 `role="img"` 与汇总 `aria-label`、全局错误 `Alert` + 「重试」、日历失败重试与空态文案。新增 Vitest/jsdom/Testing Library 仅作 `devDependencies`，运行时不新增依赖。**axe 已扫十页双主题、违例合计 268 → 0（深色 98 → 0、浅色 170 → 0；axe-core 4.14.0 + headless Chrome，8080 真实数据）**；键盘侧十页 Tab 到底无焦点陷阱、命令面板 Esc 可关、编辑弹窗内 Tab 12 次不外泄且 Esc 后焦点回触发按钮、所有停靠点焦点环未被裁切（主按钮焦点环的对比度不足见 §6.10 的 2026-11-15 复核）。A11–A13 视觉验收已用真实浏览器 CDP 在 1440 宽实测九页并通过（证据见 [`../testing/evidence/2026-11-08/redesign/acceptance/README.md`](../testing/evidence/2026-11-08/redesign/acceptance/README.md)）；axe 与键盘证据见 [`../testing/evidence/2026-11-14/a11y/README.md`](../testing/evidence/2026-11-14/a11y/README.md)。**axe 只覆盖机器可判定的规则子集，读屏（NVDA/VoiceOver）仍未实测，二者不可互相替代。**

视觉层在第五轮迭代增补深色主题，作为浅色的等价第二主题：不改布局与组件结构，只替换 token 取值。实现为双层 token——第一层是 shadcn 语义变量（`--background`、`--foreground`、`--card`、`--popover`、`--border`、`--accent-strong` 等），第二层是业务别名 `--gr-*`（`--gr-canvas`、`--gr-surface`、`--gr-track`、`--gr-row-line` 与四组语义色），深色只在 `.dark` 下重定需要单独校准的档位，浅色原有取值不动。配色不是凭感觉挑颜色：先按职责确定对比度档位——正文对画布与卡片 ≥7:1、次要文字与主色 ≥4.5:1、语义色的文字对语义底 ≥4.5:1、承担轮廓的描边 ≥3:1、纯装饰的表格行线 ≥1.5:1——再反推取值；深色下 26 组组合浏览器实测全部达标（正文 17.66、次要文字 7.08、四组语义文字 6.61–8.36、描边 3.17–3.79）。语义色以「文字 + 底色 + 边框」三元组成对使用，底色由语义色按 15%–16% 混入卡片色，卡片明度变化时底色自动跟随。层级由「画布 < 看板列 < 卡片 < 浮层」的明度差（`#0b0d10`、`#12151a`、`#1c2029`、`#262b35`）和 1px 描边表达，阴影只补极轻的纸面感，不承担层级。主题选择写入 `localStorage`，首次访问跟随系统 `prefers-color-scheme`；量测与截图见 [`../testing/evidence/2026-11-14/round5-dark/README.md`](../testing/evidence/2026-11-14/round5-dark/README.md)。

### 5.3 交付与运维

提供 `docker compose` 一键启动、演示脚本与交付清单；备份与恢复脚本化为 `scripts/backup.ps1` / `scripts/restore.ps1`，发布与回滚流程见 [`../dev/release-and-rollback.md`](../dev/release-and-rollback.md)（仅本机 Docker 口径）。CI 运行后端测试与 `ruff`/`mypy`、前端单测与构建，不部署。

### 5.4 数据迁移与运维脚本

迁移为 `0001_baseline → … → 0009_model_settings_audit`，`head` 为 `0009`，共 15 张业务表（含 `alembic_version` 共 16 张），与 §3.2 一致（2026-11-14 取数）。迁移可逆性曾在 0004 时点的临时库完成 `0004→base→0004` 复查：降级后仅剩 `alembic_version`，升级后 11 张表；该次演练是当时快照。当前 `head 0009` 的降级/升级复查未重做，因此不写成已验证。

备份与恢复脚本 `scripts/backup.ps1` / `scripts/restore.ps1` 只操作新建临时库，拒绝覆盖开发库、拒绝缺失文件、拒绝已存在库；发布与回滚流程仅限本机 Docker 口径。

## 6 评测与验证

> 本节只列已发生的真实验证。除特别标注外，均在本机 Docker 开发环境执行。

### 6.1 后端测试与覆盖率

```text
$ docker compose exec -T backend python -m pytest -q --cov=app --cov-report=term
224 passed, 1 warning                      # 2026-11-16 容器全量回归（真实 PostgreSQL 16）
TOTAL  2836 statements  169 missed  94%    # 覆盖率基线为 2026-11-13 实测；不设门槛
```

历史口径：2026-11-08 冻结基线为 `165 passed` / `2177 statements, 197 missed, 91%`；接入真实 provider、修复 UPDATE 应用缺陷、扩充评测集并落地质量口径 v1 后增至 200 / 2806 / 94%，断言全量与兜底容量感知后再至 201 / 2836 / 94%；2026-11-14 模型配置页（#194）加入 13 条用例后为 214 passed（26 个测试文件）；2026-11-16 周容量校验拒绝（Q1 升级为服务端校验，新增 5 条用例）后为 224 passed（28 个测试文件），语句与覆盖率随之变为 3192 / 180 / 94%。

覆盖重点：鉴权与 CSRF、目标 CRUD、规划尝试与方案校验、确认事务（幂等/冲突/失败落态）、任务状态机、执行记录与纠错窗口、统计、日历、审计、诊断端点；另有 6 条常规边界、4 条硬日历边界与 8 条并发用例（§6.7、§6.8）。覆盖率不设门禁（`D-2026-11-04-08`）。

后端静态质量门槛：`ruff check app tests` 与 `mypy`（`app`，46 个文件）均已 `0` 错误，并接入 CI backend job（§6.11）。

### 6.2 接口契约

- OpenAPI 实测 `30` 条路径 / `36` 个操作，与 `api-skeleton.md` §14 一致；`test_openapi_contract.py` 对 `(method, path)` 做等值断言并要求 `operationId` 唯一。
- 错误码整理为单表（含 `details.violations[].code`），见 §14.2。

### 6.3 安全验证

```text
$ docker compose exec -T backend python -m pytest -q tests/api/test_security_negative.py
3 passed, 1 warning in 1.02s
```

- CSRF 先于资源解析：9 条写路径在缺少/错误 CSRF 时一律 `403`，不泄露资源存在性。
- 会话：篡改令牌、登出后重放均 `401`；Session Cookie 为 `HttpOnly` + `SameSite=Lax`。
- 跨账号隔离：19 条带资源 ID 路由（目标、任务、执行记录、方案、审计、会话与会话消息等）全部 `404`；计数口径为“全部带资源 ID 的路由”，与表4-5 一致。

依赖扫描：`npm audit` 审计 `337` 个依赖（prod `136` / dev `119` / optional `83`），开发依赖与生产依赖均为 `0` 告警（本轮将 `vitest` 升至 `4.1.12` 后清零）；`pip-audit` 对应用运行时依赖报 `0` 漏洞，唯一命中是基础镜像的 `pip 25.0.1`（6 个唯一告警，修复版 25.3–26.2）。

### 6.4 规划器基线（**Mock，不代表真实模型效果**）

| 指标 | 值 | 说明 |
| --- | --- | --- |
| 用例数 | 3 | v1 评测集（已被 10 例 v2 取代，本表保留作历史基线） |
| 结构合法率 | 1.0 | 确定性 mock provider |
| 回退次数 | 0 | 未触发确定性回退 |
| 平均耗时 | 0.09 ms | 单进程、本机容器 |
| 最大耗时 | 0.18 ms | 同上 |

> 口径说明：本表与后续可复现对比使用**确定性 mock provider**——它不访问外部服务、同一输入结果稳定，适合验证结构、契约与链路，不受额度、网络与模型采样波动影响。真实 provider（DeepSeek `deepseek-flash`，2026-11-13 接入）另用于可行性验证与分布采样；采样非确定性，不据此宣称质量或准确率。

该组数字只证明「评测脚本可复跑、链路可测」，**不能**外推为真实模型的质量或延迟。详见 [`../testing/planner-eval-2026-11-04.md`](../testing/planner-eval-2026-11-04.md)。

### 6.4a 真实模型评测（DeepSeek `deepseek-flash`，2026-11-13）

**口径先行**：本节数字支撑「配置可用、链路打通、输出能稳定通过结构与语义校验」与**分域的质量结论**（10 轮 × 3 版提示词的分布数据）；不做消融，不外推到其他模型与配置。

| 项 | 实测 |
| --- | --- |
| 评测集 | 10 例（[`plan_cases.json`](../../backend/tests/evals/plan_cases.json) **v3**：三结构断言 + Q1/Q2/Q3 三质量断言全量启用） |
| 结构合法率 | 三版提示词共 300 次调用 `300/300`（`structuralValidRate=1.0`） |
| 语义断言通过率 | v2 与 v2.1 各 3 轮 30/30（三结构断言 + 启用的质量断言） |
| 回退率 | v2.1 十轮 `1/100`、v2.3 十轮 `1/100`（兜底后该行仍过全部断言） |
| 单例生成耗时 | 3 轮均值 `2.80 s`；十轮分布均值 `2.99–3.18 s`、单例最大 `6.81 s`（含网络，`generate_plan` 全段口径） |
| 真实方案确认应用 | INITIAL（13 条命令）与 ADJUSTMENT（22 条命令 / 18 条 UPDATE）均 `APPLIED`；幂等重放与终态守卫成立 |
| 已完成任务护栏 | 唯一 `COMPLETED` 任务被模型自发 `KEEP`（违规 0），写入后 `status`/`title` 不变 |
| 计划规模波动 | 同 prompt 同模型的空目标一次实测产出 6–13 个任务（`temperature=0.2` 采样波动）；引用一律写「一次实测为 N」 |

**v2.1 补充实测（同日晚，补入容量与依赖顺序规则、落地质量口径 v1 后再跑 3 轮 × 10 例）**：30/30 通过全部断言（含新增质量断言）；29/30 由模型直接产出，run3 出现关闭 thinking 后第一次真实回退——crowded 快照上模型发了一条未改任何字段的 UPDATE，整份方案被判无效后由确定性 planner 兜底，该用例仍通过全部断言，回退目标「主链路不断」首次被真实触发验证。质量指标：设计用例（小容量、长周期）周负载三轮全部在容量内（最重一周负载/容量 = 0.50–1.00）；无截止日期的模糊目标从 v2 的「900–960 分钟不封顶」变为按每周 120 分钟自行摊开（maxRatio 0.83–1.00），说明容量规则起效；依赖顺序与单任务粒度 30 次调用零违规。证据：[`eval-set-v2.md`](../testing/evidence/2026-11-13/real-provider/eval-set-v2.md) §8。

**评测集 v3 与十轮分布（同日深夜，断言扩展到全部 10 例）**：断言全量后，确定性兜底在依赖链用例上按构造违反容量断言（某周既有负载已等于容量、落点再塞 100 分钟）——先修兜底：新增任务落周前先查周头寸、满周向后（截止为界）再向前（今天为界）扫描，恢复「兜底按构造满足全部断言」的不变量，并配日期无关单测。随后用 v2.1 提示词跑 **10 轮 × 10 例 = 100 次调用**：88/100 行通过全部断言，12 次失败全部是容量断言、且失败模式一致（把 720–960 分钟堆进 600 分钟的截止周），其余 8 例 70/70 全过；单任务粒度与依赖顺序 300 次调用零违规。与确定性 planner 的对照（同 10 例同断言）：确定性 10/10 全过但方案千篇一律（大快照下不新增任何任务）——**结构正确性上限、内容质量下限**，与真实模型是「主链路 + 兜底」的分工而非竞争。

**提示词 v2.2 → v2.3 迭代（由十轮分布驱动）**：失败模式表明模型在「截止日期近、没有更晚的周可挪」时用加任务代替缩分钟。v2.2 把容量规则改写为显式周预算流程（按周一为界切周、逐周装任务、装满跳周、截止临近宁可缩任务也不超载）：容量失败 12 → 7/100，小容量用例由 3 败清零（max 1.67 → 1.00），但「预算」字样诱发模型往输出加额外字段、整份回退升至 6 次；v2.3 追加「预算只是思考过程、不得在输出加额外字段」的禁令后回退压回 1/100、小容量修复保持，**采用 v2.3**（91/100 行，9/10 用例十轮全过）。剩余的空目标用例三版均 7–9/10 败：该例「三周内完成课程项目」的目标体量与 11 天的截止日期、600 分钟周容量物理冲突，正确行为应是大幅缩任务，模型选择超载——这是**提示词层修不掉的行为局限**，如实量化记录；把容量断言升级为校验拒绝（改变方案可用性语义）列为未来工作。证据：[`eval-set-v2.md`](../testing/evidence/2026-11-13/real-provider/eval-set-v2.md) §9/§10。

评测过程中被系统自身语义校验打回的两条用例数据（三层父子链违反「任务深度 ≤ 2」、跨阶段父子违反「子任务须与父同阶段」），反向验证了服务端二次校验的有效性。证据：[`eval-set-v2.md`](../testing/evidence/2026-11-13/real-provider/eval-set-v2.md)、[`confirm-chain.md`](../testing/evidence/2026-11-13/real-provider/confirm-chain.md)、[`completed-task-guard.md`](../testing/evidence/2026-11-13/real-provider/completed-task-guard.md)。

### 6.5 备份与恢复

早期一次性演练（该次演练时点）：`pg_dump -Fc` 导出 `115112` bytes → 恢复至临时库 → 11 张 `public` 表逐表行数一致（`Compare-Object` 无差异）→ 删除临时库与 dump。

脚本化后复测（该次演练时点；`scripts/backup.ps1` / `scripts/restore.ps1`，证据包 §16）：备份 `67691` bytes、归档 `124` 项、SHA-256 留痕；恢复到新建临时库后 `tables=11`、`alembicVersion=0004_execution_log_idempotency`（历史快照，当前 `head` 为 `0009`、业务表 15 张，2026-11-14 取数），临时库默认删除且 `liveDatabaseTouched=false`。拒绝覆盖开发库、拒绝缺失文件、拒绝已存在库三条路径均退出码 `1`。开发库未被覆盖或删除；定时/增量备份与跨机恢复未做。

### 6.6 性能基线（本机，非生产容量）

方法：容器内运行 `backend/scripts/measure_latency.py`，串行同步 `httpx` 请求真实 API 与真实 PostgreSQL，单次计时用 `time.perf_counter()`，样本量 8–20，p50/p90/p95 取最近秩；数据规模为默认种子方案（每目标约 3 任务）。完整表见证据包 §17。

| 端点 | n | p50 (ms) | p95 (ms) |
| --- | --- | --- | --- |
| 登录 | 15 | 66.44 | 73.18 |
| 创建目标 | 10 | 8.77 | 10.56 |
| 生成方案 | 10 | 17.14 | 20.07 |
| 确认 | 8 | 30.33 | 35.15 |
| 任务状态 | 20 | 13.42 | 17.87 |
| 执行记录 | 15 | 13.42 | 18.87 |
| 统计 | 20 | 5.69 | 10.94 |
| 日历 | 20 | 5.99 | 8.50 |

最慢项为登录（p95 `73.18ms`），由 Argon2 口令校验主导，属有意保留的安全成本；其余端点 p95 ≤ `35.15ms`。读路径每次请求固定 2–4 条按 `goal_id`/`user_id` 过滤的查询，对应索引已存在，未发现 N+1 或全表扫描，因此本轮未改代码。该表只描述本机单用户、小数据量下的顺序请求，**不能**当作并发容量或生产 SLO。

### 6.7 边界与规模用例

`backend/tests/api/test_boundary_cases.py` 的 6 条用例全部经真实路由与真实数据库，夹具自清理：

- **跨周排期**：`dueDate=今天+28`、`300` 分钟/周，3 个任务落在不同周；每周 `weekStart` 为周一、`weekEnd=weekStart+6`、`capacityMinutes=300`、`loadRate` 与计划分钟一致，周合计与事件合计守恒。
- **超长目标周期**：`dueDate=今天+3650` 天；任务日期升序且全部落在 `[今天, 截止日]`，最后一个任务晚于 `今天+3000`，日历仍返回 3 个事件且无未排期。
- **跨时区日历**：`Pacific/Kiritimati` 与 `Pacific/Pago_Pago` 返回的 `today` 分别等于 `datetime.now(ZoneInfo(zone)).date()`，事件列表一致，`isOverdue` 与该时区的 `today` 一致；非法时区返回 `422 INVALID_TIMEZONE`。
- **空目标**：未确认时统计全 0，`completionRate` 与 `plannedActualDifference` 为 `null`，四种状态计数为 0，日历 `events=[]`/`weeks=[]`，详情 `stages=[]`/`tasks=[]`。
- **极多任务**：同一目标连续 21 次生成 + 确认得到 63 个任务；统计与日历仍完整，`plannedMinutes` 与任务合计一致，耗时 `stats 11.57ms` / `calendar 16.91ms`（3 任务基线 p95 为 `10.94` / `8.50ms`），低于 1s 降级护栏。

**硬日历边界**（`test_hard_boundaries.py`，4 条，真实路由 + 真实库；到期日经 `PUT /proposals/{id}` 改写后 `confirm`）：

- **春季 DST**（`America/New_York` 2026-03-08 翻转）：截止 03-06 / 03-10 / 03-13 → 周 `2026-03-02..03-08` 未完成 `150` 分钟、负载率 `0.5`；`03-09..15` `120` 分钟、`0.4`。
- **秋季 DST**（2026-11-01 翻转）：截止 10-30 / 11-04 / 11-06 → 周 `2026-10-26..11-01` `60` 分钟、`0.2`；`11-02..08` `210` 分钟、`0.7`；当日 `dueSoon` 截止按纽约 `today=2026-11-03` + 3 天 = `2026-11-06`（该日期随日历前进，测试不再把它写成固定断言）。
- **闰日**（2028-02-29）：单周 `2028-02-28..03-05` `270` 分钟、`0.9`；把其中一项置 `COMPLETED` 后周负载 `180` 分钟、`0.6`（已完成任务被剔除）。
- **跨年**（12-31 → 01-01）：周 `2026-12-28..2027-01-03` `150` 分钟、`0.5`；`2027-01-04..10` `120` 分钟、`0.4`。

结论：周归属按 `due_date` 的日历日期（周一为界）计算，不叠加 UTC 偏移；四项均正确，本轮未改应用代码。

**规模**（315 任务）：105 次「生成 + 确认」→ `315` 个任务；5 次采样 `stats 8.94/9.70/15.93ms`、`calendar 10.31/10.84/16.85ms`。`totalTasks=315`、`completionRate=0`、`plannedMinutes` 与任务合计一致、`overdueTasks=0`；日历 `315` 个事件、`0` 条未排期、周合计与统计一致。对照 3 任务 p95（`10.94` / `8.50ms`）与 63 任务（`11.57` / `16.91ms`），未出现数量级放大；本轮未加索引、未改代码。

全量回归 `224 passed`（§6.1，2026-11-16 复测；该节演练时点为 165 条）。

### 6.8 并发写入

`test_concurrency.py`（8 条，真实 API + 真实 PostgreSQL，`ThreadPoolExecutor`）。压测中发现并修复一处真实丢失更新：同一任务、同一 `sv-1`、8 线程并发写 `IN_PROGRESS`，修复前出现 **2 个 200**（同一版本令牌被接受两次）。根因是 `_owned_task` 已把 `Goal` 装入 ORM identity map，随后 `SELECT ... FOR UPDATE` 命中同一实例却不刷新属性，锁等待结束后 `revision` 仍是旧值；修复为锁查询加 `.execution_options(populate_existing=True)`。

| 场景 | 线程 | 修复后真实分布 |
| --- | --- | --- |
| 同一任务写 `IN_PROGRESS`（同一 `sv-1`） | 8 | `1×200` + `7×409 SOURCE_VERSION_CONFLICT`，目标最终 `sv-3` |
| 同一目标 3 个任务写 `IN_PROGRESS`（同一 `sv-1`） | 9 | `1×200` + `8×409 SOURCE_VERSION_CONFLICT`，`sv-3` |
| 同一 proposal confirm（不同幂等键） | 6 | `1×200` + `1×409 CONFIRMATION_IN_PROGRESS` + `4×409 PROPOSAL_ALREADY_APPLIED`，任务数 `3` |
| 同一 proposal confirm（同一幂等键） | 8 | `1×200 APPLIED` + `6×200 replayed` + `1×202 RESULT_PENDING_CHECK`，任务数 `3` |
| 并发创建目标 | 10 | `10×201`，10 个不同 `goalId` |
| 跨目标并发写（2 个目标各 4 线程） | 8 | 每目标 `1×200` + `3×409 SOURCE_VERSION_CONFLICT`；两目标最终均 `sv-3` |
| 过期租约接管（`PROCESSING` 且租约已过 5 分钟） | 1 | `GET confirmation` → `200 FAILED_ROLLED_BACK` / `CONFIRMATION_INTERRUPTED`；新键 confirm → `200 APPLIED`、`3` 任务、`sv-2` |
| 连续确认失败后重试（3 次被拒 + 1 次成功） | 1 | 失败后目标仍 `sv-1`、任务 `0`；成功后 `BUSINESS_FAILED=3`、`SUCCEEDED=1`、审计 `4` 条 = `appliedEntities` |

全程无 5xx、无死锁超时、无重复应用。该文件连续 3 轮均为 `8 passed`（`2.90s / 2.83s / 2.68s`），分布一致。该结果只覆盖单进程、10 并发以内；多实例部署与更高并发未验证。

### 6.9 前端构建与自动化走查

前端单元测试：Vitest 4.1.12 + jsdom + Testing Library，`26` 个测试文件 / `163` 条用例全绿（2026-11-15 凌晨 CI，`main` = `d8ecb4e`，run `43623828202`；2026-11-14 本机为 `25 文件 / 158 条`，2026-11-08 口径为 `20 文件 / 129 条`），覆盖 adapter 的 DTO→视图映射、错误信封解析、CSRF/幂等键请求头、store 的生成/重算/确认/拒绝状态流转，以及统计与日历的降级行为；10 个页面中 8 个有页面级用例，覆盖目标列表、目标详情（编辑与审计时间线）、阶段任务（提醒列与汇总）、看板（四列、拖拽/下拉、失败不搬家）、执行记录（更正回调）、方案预览、仪表盘（聚合、空态、失败重试）与演示登录的渲染、空态、错误态与交互回调；新建目标与日历无独立页面用例。该步骤已接入 CI 的 `frontend` job（`npm test`），页面用例在 CI 上单条可能超过默认 5s，`vitest.config.ts` 将 `testTimeout` 放宽到 `20s`（`D-2026-11-04-34`）。

`npm run build`（`tsc -b && vite build`）通过，本机构建耗时约 `10 s` 量级。产物：主包约 `800 kB`、样式包约 `102 kB`；日历页约 `250 kB`、统计页约 `18 kB`，两者均按需加载。主包超过 Vite 默认 `500 kB` 告警线，构建时确有该警告；拆分只覆盖路由级懒加载，首屏主包仍偏大，进一步压缩需再做依赖分析，本轮未做。此前的自动化浏览器探针在 api 模式跑通 9 步主链路（注册 → 建目标 → 生成 → 确认 → 改状态 → 建记录 → 更正 → 统计 → 日历），证据见 [`../testing/evidence/2026-11-03-gates/README.md`](../testing/evidence/2026-11-03-gates/README.md) §6.1。**该结果不是人工可用性点检**。

本轮 Playwright 端到端**未完成验证**（`Not Verified`）：容器内无外网（`host.docker.internal` 不可解析、直连 DNS `EAI_AGAIN`、宿主代理 `172.18.0.1:7180` `ENETUNREACH`），无法安装 Playwright 或下载 Chromium；转到宿主后 Playwright `1.47.2` 安装成功、系统 Chrome `156.0.8078.80` 可启动（`LAUNCH_OK`），但完整“登录 → 建目标 → 生成 → 确认 → 改状态 → 执行记录 → 统计 → 日历”链路未跑通：一次尝试止步于生成方案步骤，随后对共享开发库的写入被运行环境策略拒绝（未绕过）。该次尝试产生的账号与目标已按序清理（`e2e.*` 用户剩余 `0`），不保留截图作为通过证据。详见证据包 §22。

复现所需前置条件（同时满足才可解除 `Not Verified`）：① 容器或宿主可访问外网（或预装 Playwright 与匹配浏览器）；② 获得明确授权向隔离测试库（非共享开发库）写入；③ 完整链路跑通并保留可复核的运行日志。

### 6.10 未验证项

| 项 | 状态 | 原因 |
| --- | --- | --- |
| 真实模型**质量**/消融 | 大部分（口径 v1 已定义、全量断言并出分布） | 结构合法 300/300；Q2/Q3 零违规；9/10 用例十轮全过容量断言（v2.3）；与确定性 planner 对照完成（结构上限/内容下限）。遗留：空目标类用例容量超载 9/10（提示词层修不掉，见 §6.4a v2.3 段）；消融、其他模型与温度对比未做 |
| 真实模型主动违规触发护栏 | 未做 | 无法稳定构造模型坚持改写已完成任务的输入；护栏由接口用例锁定 |
| 生产/共享环境部署与性能 | BLOCK | 用户冻结 |
| 人工 UI 可用性（读屏、axe） | 部分验证 | A11–A13 视觉验收已用 CDP 实测九页并留截图（1440 宽，含五项专项）。11-14～11-15 的字号、面包屑、表格列宽、按钮焦点环、按下态与表单错误态变更后，**已于 2026-11-15 按 `27f1176` 重拍 27 张**（验收 13 + 彩排 12 + `/today` 2，旧图改名 `*-1108.png` 留存；逐张像素尺寸、sha256 与 `/today` 三档实测见 [`05-test-evidence-index.md`](05-test-evidence-index.md) §3.1；PR-D2（#233）与 PR-E1（#235）为前置条件）；axe-core 4.14.0 扫十页 × 浅/深双主题，违例 268 → 0（深 98 → 0、浅 170 → 0），`/goals/new`、`/settings/model` 补扫深浅均 0；十页 Tab 遍历无焦点陷阱、弹窗内 Tab 不外泄、Esc 后焦点回触发按钮、焦点环未被裁切；2026-11-15 PR-D 复核曾发现主按钮焦点环与底色的对比为深色 1.03:1、浅色 1.00:1（等于不可见），该问题已由 PR #231（`8be7bff`）修复：外环对页面浅色 5.46:1、深色 7.15:1，深色 `destructive` 原 2.88:1（外环）/ 2.48:1（分隔带）不达标，改用前景色外环后 7.11:1，且双主题下鼠标点击不出现焦点环（`focus-visible` 生效）；数据来源 PR #231 与 [`focus-probe.json`](../testing/evidence/2026-11-15/pr-d1/focus-probe.json)；**读屏（NVDA/VoiceOver）未实测**，axe 只覆盖机器可判定子集；证据 [`../testing/evidence/2026-11-14/a11y/README.md`](../testing/evidence/2026-11-14/a11y/README.md) |
| 浏览器端到端（登录 + 主链路） | `Not Verified` | 容器无外网无法装 Playwright；宿主 Chrome 可启动，但完整链路未跑通且共享库写入被策略拒绝；解除需外网/预装浏览器 + 隔离测试库写入授权（§6.9） |
| 并发压力与长稳 | 部分验证 | 单进程 10 并发内无死锁/重复应用；多实例、更高并发与长稳未做 |
| 数百任务以上、跨年闰年、DST 翻转日 | 已验证 | 315 任务、2028-02-29、2026-12-31→2027-01-01、纽约春秋 DST 均有真实数值（§6.7） |
| 定时/增量备份、异地存放、跨机恢复 | 未做 | 仅脚本化单机备份与临时库恢复 |
| 生产发布/回滚演练 | 未做 | `release-and-rollback.md` 仅本机 Docker 口径 |

### 6.11 后端静态质量门槛

```text
$ ruff check app tests
All checks passed!

$ mypy        # app/ 46 个文件
Success: no issues found in 46 source files
```

修复前基线为 `ruff` 2 个未使用导入、`mypy` 36 个错误（6 个文件）。修复只做类型收窄（`cast` 与一处 `assert`），未改业务语义；修复时点回归 `165 passed`。容器镜像未内置这两个工具且无外网，本轮在宿主 `ruff 0.8.6` / `mypy 1.20.2` 上执行；CI 由 `pip install -e ".[dev]"` 安装同一组工具并在迁移前运行。证据见证据包 §23。

## 7 局限与未来工作

1. **模型质量是分域结论，且有一类提示词层修不掉的局限**：真实模型（DeepSeek `deepseek-flash`）已接入，三版提示词共 300 次调用结构合法 100%、单任务粒度与依赖顺序零违规；9/10 用例在现行提示词（v2.3）下十轮全过容量断言。剩余的空目标类用例（截止日期与目标体量物理冲突）十轮 7–9 次超载（最高 1.6 倍周负载），两轮提示词迭代未能修复——把容量断言升级为校验拒绝是可行方向，但会改变「方案可用性」语义，留待批准。消融、其他模型与温度对比未做，分布数据不外推。
2. **单一账号规模**：当前验证以单用户与双账号隔离为主，未覆盖多租户、配额与大规模并发。
3. **审计只读**：审计用于追责与解释，未提供回放/撤销工具；后续可基于审计流水做「方案回滚」。
4. **前端可访问性只完成机器可判定部分**：地标、标签与失败重试已落地，A11–A13 视觉验收已按 CDP 实测九页完成；axe-core 4.14.0 对十页 × 浅/深双主题扫描的违例由 268 降为 0（深色 98、浅色 170），`/goals/new` 与 `/settings/model` 补扫亦为 0，键盘遍历无焦点陷阱且焦点环未被裁切。2026-11-15 PR-D 复核补一条：修复前主按钮焦点环与底色对比深色 1.03:1、浅色 1.00:1，实际不可见；该问题已由 PR #231（`8be7bff`）修复并复测——外环对页面浅色 5.46:1、深色 7.15:1，深色 `destructive` 原 2.88:1（外环）/ 2.48:1（分隔带）不达标，改用前景色外环后 7.11:1，双主题下鼠标点击不出现焦点环（`focus-visible` 生效）；数据来源 PR #231 与 [`focus-probe.json`](../testing/evidence/2026-11-15/pr-d1/focus-probe.json)。但 axe 只覆盖规则子集，读屏（NVDA/VoiceOver）仍未实测，因此不能写成「通过 WCAG AA」或「可访问性达标」。
5. **部署形态简单**：本机 Compose 已具备 Prometheus/Grafana/Loki、边缘限流与每日备份，但无高可用、无异地备份；生产化仍需补高可用、跨机恢复与发布演练。

## 8 结论

GoalRoute 把「AI 生成的计划」处理为需要显式确认的结构化方案，并以版本、幂等、内容摘要与审计构成确认事务；执行侧以状态机、执行记录与只读投影形成反馈闭环。工程证据表明该闭环在本机环境可运行、可测试、可复现，真实模型产出的方案能在结构与语义校验约束下安全落库；质量口径 v1 的十轮分布给出了分域结论——多数场景容量规则稳定生效、一类「截止日期与目标体量冲突」场景仍是已知局限；生产部署与人工可用性未验证，本文不对其作任何承诺。

## 附录 A 证据索引

| 主题 | 位置 |
| --- | --- |
| 路由与错误码 | [`../design/api-skeleton.md`](../design/api-skeleton.md) §14 |
| 测试与安全证据 | [`../testing/evidence/2026-11-03-gates/README.md`](../testing/evidence/2026-11-03-gates/README.md) §1–§24 |
| 规划器 mock 基线 | [`../testing/planner-eval-2026-11-04.md`](../testing/planner-eval-2026-11-04.md) |
| 真实模型评测与验证链 | [`../testing/evidence/2026-11-13/real-provider/`](../testing/evidence/2026-11-13/real-provider/README.md)（评测集 v2/v3、十轮分布、提示词迭代、确定性对照、确认链、护栏验证） |
| 生成提示词版本 | [`../ai/prompts/planner-v2.md`](../ai/prompts/planner-v2.md)（v2.3 现行；v1 已废弃留档） |
| 备份/恢复与发布回滚 | [`../dev/release-and-rollback.md`](../dev/release-and-rollback.md)、`scripts/backup.ps1`、`scripts/restore.ps1` |
| 性能基线脚本 | [`../../backend/scripts/measure_latency.py`](../../backend/scripts/measure_latency.py) |
| 决策记录 | [`../archive/2026-11-governance-summary.md`](../archive/2026-11-governance-summary.md) |
| 任务台账 | [`../archive/2026-11-governance-summary.md`](../archive/2026-11-governance-summary.md) |
| 演示与交付 | [`../demo/end-to-end-demo.md`](../demo/end-to-end-demo.md)、[`../demo/delivery-checklist.md`](../demo/delivery-checklist.md) |
| 架构图源码 | [`06-diagrams.md`](06-diagrams.md) |
