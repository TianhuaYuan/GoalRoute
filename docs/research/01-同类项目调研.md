# 同域开源项目调研（目标拆解 / 任务管理 / 日历排期 / AI 规划）

> 角色：开源与 GitHub 项目研究 agent
> 调研日期：2026-11-04
> star 数快照时间：2026-11-04 07:22–07:24 +08:00（GitHub REST API，未认证请求）
> 基线提交：`origin/main` @ `ea65322`
> 性质：调研结论与条目，不代表已引入任何依赖或代码；采纳由主开发线决定，合入由合并入口执行。

## 0. 调研口径与证据等级

**选取标准**：高星、持续维护、与 GoalRoute 同域（学习/目标拆解、任务管理、日历排期、AI 规划 agent）。个人小仓库（星数 < 100 或长期停更）不进入主表：本次检索到的 `study-planner`、`ai-learning-planner` 一类仓库多位无许可证或 2021 年后停更，仅可做交互参考，不满足「高星成熟」口径。

**证据等级**：

- 【已验证】star 数、许可证、主语言、最近 release、最近推送时间：本次 GitHub REST API 实查。
- 【推断】核心机制与可借鉴点：依据仓库 README / 官方文档 / 项目公开描述，未逐行复核源码。
- 【未核实】无法通过公开元数据确认的版本、内部实现细节，均显式标注。

**许可证红线**（毕业设计需送审）：

| 许可证 | 允许动作 |
| --- | --- |
| MIT / BSD / Apache-2.0 | 可参考并标注出处；片段复用需保留版权声明 |
| AGPL-3.0 / GPL-3.0 | **只看设计与交互，禁止复制代码**（分发即触发传染性义务） |
| 无许可证 / NOASSERTION | 默认保留所有权利，**连片段复制也不做**，只借鉴思路 |

本次调研未复制任何仓库代码；所有结论为阅读与对照所得。

**数字时效**：star 数为快照值，会持续变化；引用时应写明快照日期，不应视为长期事实。

## 1. 总览表

| # | 项目 | Stars（快照） | 主语言 / 栈 | 许可证 | 最近 Release | 复用级别 |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | [Leantime/leantime](https://github.com/Leantime/leantime) | 11,959 | PHP（具体框架未核实） | AGPL-3.0 | v3.13.2（2026-10-31） | 设计参考（零代码） |
| 2 | [go-vikunja/vikunja](https://github.com/go-vikunja/vikunja) | 5,957 | Go + Vue | AGPL-3.0 | v2.7.1（2026-10-20） | 设计参考（零代码） |
| 3 | [super-productivity/super-productivity](https://github.com/super-productivity/super-productivity) | 23,388 | TypeScript + Angular【推断】 | MIT | v19.3.1（2026-10-25） | 设计参考（栈不匹配） |
| 4 | [makeplane/plane](https://github.com/makeplane/plane) | 61,917 | React/TS + Django/Python + PostgreSQL + Redis | AGPL-3.0 | v1.4.3（2026-10-28） | 设计参考（零代码） |
| 5 | [pydantic/pydantic-ai](https://github.com/pydantic/pydantic-ai) | 21,016 | Python | MIT | v2.65.0（2026-11-03） | **依赖复用**（建议采纳） |
| 6 | [langchain-ai/langgraph](https://github.com/langchain-ai/langgraph) | 44,409 | Python | MIT | `sdk==0.4.12`（标签含义未核实） | 设计参考（暂不引入） |
| 7 | [fullcalendar/fullcalendar](https://github.com/fullcalendar/fullcalendar) | 20,744 | TypeScript | MIT | v7.1.3（2026-10-16） | **已作为依赖使用** |
| 8 | [opf/openproject](https://github.com/opf/openproject) | 16,964 | Ruby on Rails【推断】 | GPL-3.0 | v17.9.6（2026-10-30） | 设计参考（零代码） |

复用级别定义：**依赖复用**（作为第三方依赖引入）＞ **片段复用**（复制并改造，须许可证允许）＞ **设计参考**（只看设计与交互）＞ **不采纳**。

## 2. 逐项目档案

### 2.1 Leantime

- **仓库**：https://github.com/Leantime/leantime ｜ stars 11,959 ｜ PHP ｜ AGPL-3.0 ｜ v3.13.2
- **定位**：面向非项目经理的「目标导向」项目管理系统；公开描述强调 goals focused，并为 ADHD/自闭症/阅读障碍用户做可用性设计。
- **核心机制【推断】**：目标/项目 → 里程碑 → 待办的多层结构；同一批任务提供看板、甘特、表格、列表、日历视图；配套工时表（timesheet）、项目仪表盘与报告。README 明确列出「Milestone management」与「kanban boards, gantt, table, list and calendar views」。
- **可借鉴点**：① 目标详情页把「里程碑分组 + 任务列表 + 进度仪表」放在同一屏的信息组织；② 里程碑作为「阶段」的语义载体，与本项目 Goal→Stage→Task 最接近；③ 工时表按「任务为行、日期为列」的录入口径，可对照本项目执行记录。
- **与本项目差异**：PHP 技术栈、面向团队/多项目；没有「读业务状态→生成方案→差异预览→确认写入」的受控智能体流程；功能面远大于个人毕设，整仓二开不现实。
- **结论**：设计参考，零代码复制（AGPL）。

### 2.2 Vikunja

- **仓库**：https://github.com/go-vikunja/vikunja ｜ stars 5,957 ｜ Go + Vue ｜ AGPL-3.0 ｜ v2.7.1
- **定位**：自托管、数据自有的任务管理器；API-first，提供 OpenAPI 文档与 Docker 部署。
- **核心机制【推断】**：任务（task）是唯一事实源，列表/看板/甘特/表格/日历等视图是同一数据的投影；支持项目与命名空间、标签、提醒、筛选；后端 Go、前端 Vue。
- **可借鉴点**：① **单一任务源 + 多视图投影**，直接对应本项目 R8「列表、看板、日历同一数据源」；② 提醒（reminder）以「相对截止时间的偏移」建模，比存绝对时间更稳；③ 筛选条件的表达与 API 分页风格；④ 看板列与状态字段的映射保持单向（列不持有一份任务副本）。
- **与本项目差异**：Go 后端、Vue 前端，无法片段复用（AGPL）；没有 AI 规划与确认事务；无「每周可投入时间」这类容量约束。
- **结论**：设计参考，零代码复制（AGPL）。

### 2.3 Super Productivity

- **仓库**：https://github.com/super-productivity/super-productivity ｜ stars 23,388 ｜ TypeScript（Angular）｜ MIT ｜ v19.3.1
- **定位**：本地优先（local-first）的个人待办 + 时间盒 + 时间追踪 + 每日计划；可与他人系统（Jira/GitLab/GitHub/OpenProject 等）集成。
- **核心机制【推断】**：任务可排入 planner / schedule 时间线；timeboxing 与实际计时并存；可按任务/项目/标签生成工时表与工作总结；提供 REST API 与专注模式（Pomodoro/Flowtime）。
- **可借鉴点**：① **计划时长 vs 实际投入**的并列展示（本项目 R4/R10 的核心口径）；② 日程时间线（schedule timeline）的呈现方式，可作为日历页的补充；③ 每日/每周工作总结的结构（按项目、标签、时间聚合）；④ 断点提醒与专注会话属于范围外，可明确不借鉴。
- **与本项目差异**：Angular 栈与 React 基线不匹配，不能片段复用；本地优先、单机数据模型，没有服务端权威校验与多端一致性；无智能体规划。
- **结论**：设计参考；MIT 允许片段，但栈差异使改造成本高于自写。

### 2.4 Plane

- **仓库**：https://github.com/makeplane/plane ｜ stars 61,917 ｜ React/TS + Django/Python + PostgreSQL + Redis ｜ AGPL-3.0 ｜ v1.4.3
- **定位**：开源的项目/工作管理平台（Jira、Linear、ClickUp 的替代品），覆盖任务、周期（sprint）、文档与 triage。
- **核心机制【推断】**：工作项（issue/work item）属于项目；周期（Cycle）承载一段时间的计划；列表/看板/日历/甘特/表格多视图；工作项详情包含活动（activity）与变更记录；前后端分离、API 驱动。
- **可借鉴点**：① **周期（Cycle）** 作为「重排的时间边界」，可与本项目「目标截止日期 + 每周可投入时间」组合；② 工作项活动流（谁在何时改了哪个字段）的展示结构，对应 R11 变更历史；③ 状态分组到看板列的映射；④ 视图切换时保持同一数据源的做法（与 Vikunja 同向）。
- **与本项目差异**：平台体量（多租户、权限、通知、附件）远超个人毕设；AGPL 禁止复制；没有「AI 生成方案 + 后端复核 + 幂等确认」这条主线。
- **结论**：设计参考，零代码复制（AGPL）。

### 2.5 Pydantic AI

- **仓库**：https://github.com/pydantic/pydantic-ai ｜ stars 21,016 ｜ Python ｜ MIT ｜ v2.65.0
- **定位**：类型化的 Python AI SDK / agent 运行时，覆盖模型接入、工具调用、结构化输出与评测。
- **核心机制【已验证，依据 README 与既有评估】**：`Agent` + `@agent.tool` 注册工具，`RunContext` 注入依赖；给 `output_type` 后，运行结果按 Pydantic 模型解析与校验；内置 `TestModel` 可在无 API key 时跑通工具调用与结构化输出；配套 Pydantic Evals 可对最终输出与工具调用轨迹打分。
- **可借鉴点**：① 用 Pydantic 模型 + 运行时校验替代本项目 `providers.py` 里手写的 `validate_command_shape`（结构校验与语义校验分层保留）；② 用 `TestModel` 在 CI 中验证「工具→输出→校验→降级」全链路，不依赖真实 key；③ 工具参数修复/重试（`RepairToolArguments` 一类能力）可降低格式失败率；④ Evals 的「轨迹 + 结果」双评口径可写进论文评测章节。
- **与本项目差异**：本项目是**单次生成 + 应用层确认**，不需要通用多阶段 agent 运行时；pydantic-ai 版本迭代快（v2.x 高频发版），必须锁版本；完整包依赖重，应使用 `pydantic-ai-slim` + provider extra。
- **结论**：**依赖复用（建议优先采纳）**，与 ADR-0001 D3 方向一致。

### 2.6 LangGraph

- **仓库**：https://github.com/langchain-ai/langgraph ｜ stars 44,409 ｜ Python ｜ MIT
- **定位**：有状态图编排的 agent 运行时，强调可恢复执行与人机协同。
- **核心机制【已验证，依据 README 与既有评估】**：以图节点组织流程；checkpointer 持久化图状态；human-in-the-loop 通过 `interrupt()` 暂停、经人工检查/修改后恢复。
- **可借鉴点**：① **把「等待用户确认」建模为流程中的显式暂停点**，而不是让模型直接写入；② checkpoint（检查点）思路可对照本项目的 Proposal 快照与 `source_version`；③ 恢复（resume）与幂等重放的语义，可对照本项目的 Idempotency-Key + 请求指纹。
- **与本项目差异**：本项目的「确认」可能相隔数小时甚至跨会话，必须落在数据库（Proposal + ConfirmationExecution），而不是进程内图状态；引入 LangGraph 需要同时维护图状态与业务表两份状态，且带入 langchain-core 依赖树。既有评估已验证 `interrupt()` 机制可用，但架构上判定「应用层状态更简单」。
- **结论**：设计参考；暂不作为运行时依赖，保留为多阶段流程的后备方案。

### 2.7 FullCalendar

- **仓库**：https://github.com/fullcalendar/fullcalendar ｜ stars 20,744 ｜ TypeScript ｜ MIT ｜ v7.1.3
- **定位**：浏览器端全功能日历（拖拽、事件源、月/周/日/列表视图）。
- **核心机制【推断】**：事件源（event source）抽象；视图插件化；React 封装 `@fullcalendar/react`；v7 改为 headless 引擎 + 子路径插件导入，并依赖 temporal-polyfill。
- **可借鉴点**：① 任务截止日期 → 日历事件的映射（一个任务一个事件，状态决定配色）；② 拖拽改期后回写任务的交互路径（本项目需经 PATCH + 幂等键，不能只改前端）；③ 时区与「全天事件」的处理方式。
- **与本项目差异**：本项目**已将其作为依赖**（v7.1.3），这里只记录使用边界：它是纯展示/交互层，不承载业务规则；拖拽结果必须回到后端校验。
- **结论**：已采纳依赖；无需替换。

### 2.8 OpenProject

- **仓库**：https://github.com/opf/openproject ｜ stars 16,964 ｜ Ruby on Rails【推断】 ｜ GPL-3.0 ｜ v17.9.6
- **定位**：老牌开源项目管理软件，覆盖工作包、敏捷规划、路线图、甘特图、工时与协作。
- **核心机制【推断】**：工作包（work package）类型化；工作包之间存在关系（前置/后续、阻塞、关联）；日志（journal）记录字段级变更；基线（baseline）可对比「计划 vs 实际/当前」；甘特与时间线视图。
- **可借鉴点**：① **journal + 变更明细** 的历史模型（一条变更事件 + 多个字段前后值），比单纯行快照更贴近 R11；② 关系类型（blocks/precedes/follows）可映射为任务依赖；③ 基线对比的呈现（基线 vs 当前）可参考到「方案差异预览」；④ 工时与成本的汇总口径。
- **与本项目差异**：Ruby、GPL、企业级体量；权限/多项目/成本模块均超出范围；无 AI 规划。
- **结论**：设计参考，零代码复制（GPL）。

## 3. 最值得借鉴的 5 条机制

| # | 机制 | 来源 | 对本项目的落点 | 落地建议 |
| --- | --- | --- | --- | --- |
| 1 | **单一任务源 + 多视图投影** | Vikunja、Leantime、Plane | R8：列表/看板/日历同源，禁止维护任务副本 | 保持现状（已按同一 `tasks` 表投影），新增视图时只读同一查询 |
| 2 | **变更事件 + 字段前后值（journal）** | OpenProject、Plane activity | R11：计划生成、确认、任务变更可追溯 | 现有 `GoalAudit` 已按事件记录；可补「字段级 diff」展示，不引入 Continuum |
| 3 | **计划 vs 实际投入并列** | Super Productivity | R4/R10：预计分钟 vs 实际执行记录的差异 | 统计页与目标详情统一口径（plannedMinutes / actualMinutes / 偏差） |
| 4 | **类型化输出 + 无 key 测试** | Pydantic AI | R5：结构化方案与失败降级 | 采纳 `pydantic-ai-slim`，用 `TestModel` 覆盖工具与输出校验 |
| 5 | **人工确认点显式建模 + 幂等恢复** | LangGraph `interrupt()`、Plane 活动流 | R7：未确认/失败时数据不变 | 保持现库内 Proposal + revision + Idempotency-Key + lease 方案；不引入图运行时 |

补充一条工程性观察：以上项目普遍把「视图层」与「写入层」分离——视图只读、写入走单一命令入口。这与本项目「智能体只读工具 + 后端 Confirm Apply 唯一写入」的约束同构，可作为论文中「设计取舍」的旁证。

## 4. 明确不采纳的部分

| 对象 | 不采纳原因 |
| --- | --- |
| 整仓二开 Leantime / Vikunja / Plane / OpenProject | 许可证（AGPL/GPL）+ 技术栈（PHP/Go/Ruby）+ 体量三重不匹配；且会引入第二套数据源 |
| 复制 AGPL/GPL 代码片段 | 毕业设计送审与后续分发会触发传染性义务，风险不可接受 |
| LangGraph 作为运行时 | 确认跨会话、需数据库权威状态；图状态与业务表双写增加复杂度 |
| OR-Tools 等求解器 | 当前排期规则简单，重依赖收益低；保留规则接口，约束复杂化再评估 |
| Super Productivity 的 Angular 片段 | MIT 虽允许，但栈不同，改造成本高于按本项目规范重写 |
| 无许可证的个人 study-planner 仓库 | 默认保留所有权利，只可阅读交互，不进入采纳清单 |

## 5. 附：供合并入口汇总到 `docs/ai/oss-reuse-audit.md` 的条目

> 本文件不直接修改共享台账；以下条目由合并入口按统一格式汇总。

| 条目 ID | 类型 | 来源 | 结论 | 证据 / 备注 |
| --- | --- | --- | --- | --- |
| OSS-001 | 同类项目 | Leantime（AGPL-3.0，11,959★） | 设计参考，零代码 | 目标→里程碑→任务层级、多视图、工时表 |
| OSS-002 | 同类项目 | Vikunja（AGPL-3.0，5,957★） | 设计参考，零代码 | 单一任务源驱动多视图、提醒偏移模型 |
| OSS-003 | 同类项目 | Super Productivity（MIT，23,388★） | 设计参考 | 计划 vs 实际投入、日程时间线、工时汇总 |
| OSS-004 | 同类项目 | Plane（AGPL-3.0，61,917★） | 设计参考，零代码 | 周期（Cycle）、活动流、多视图 |
| OSS-005 | 同类项目 | OpenProject（GPL-3.0，16,964★） | 设计参考，零代码 | journal 字段级变更、工作包关系、基线对比 |
| OSS-006 | AI 框架 | Pydantic AI（MIT，21,016★） | **建议采纳依赖** | 类型化输出、`TestModel` 无 key 测试、Evals |
| OSS-007 | AI 框架 | LangGraph（MIT，44,409★） | 设计参考，暂不引入 | `interrupt()` 人工确认、checkpoint 恢复 |
| OSS-008 | 前端依赖 | FullCalendar（MIT，20,744★） | 已采纳，无需替换 | v7.1.3；仅展示层，写入仍走后端 |

## 6. 访问记录

- 元数据来源：`https://api.github.com/repos/{owner}/{repo}`、`/releases/latest`、`/readme`，未认证请求。
- 访问时间：2026-11-04 07:22–07:24 +08:00（star、license、语言、pushed_at、最新 release）。
- 检索关键词（GitHub Search API）：`study-planner in:name`、`studyplan in:name`、`learning-planner in:name`、`ai-planner in:name`、`goal-tracker in:name`；结果多为 < 100★ 或无许可证，未纳入主表。
- 未核实项：Leantime/OpenProject 的具体框架版本、LangGraph release 标签含义、Vikunja 各视图的运行时行为（仅据 README/官网功能页）。
- 备注：本次 `git fetch origin` 因本机 HTTPS 代理不通而失败（`Failed to connect to github.com port 443 via 127.0.0.1`），工作树基于本地 `origin/main` 创建，并在提交前 rebase 到 `ea65322`（含 #91），未改写历史；star 数据经系统直连 API 获取，未受影响。
