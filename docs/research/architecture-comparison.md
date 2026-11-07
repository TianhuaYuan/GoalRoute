# 架构对照：GoalRoute 与三个高星项目的设计取舍

> 角色：开源与 GitHub 项目研究 agent
> 调研日期：2026-11-04 ｜ star 快照 2026-11-04 07:22–07:24 +08:00（GitHub REST API）
> 基线提交：`origin/main` @ `ea65322`
> 用途：可直接选取段落写入论文「相关工作 / 对比」章节；结论基于公开 README/文档与本仓库实现，未逐行复核对照项目源码。

## 1. 对比对象与选择理由

| 对照项目 | ★（2026-11-04） | 许可证 | 选择理由 |
| --- | --- | --- | --- |
| [Leantime](https://github.com/Leantime/leantime) | 11,959 | AGPL-3.0 | 领域模型最接近：目标 → 里程碑 → 任务，面向个人执行 |
| [Vikunja](https://github.com/go-vikunja/vikunja) | 5,957 | AGPL-3.0 | 多视图同源设计的典型实现，直接对应本项目 R8 |
| [LangGraph](https://github.com/langchain-ai/langgraph) | 44,409 | MIT | 人工介入（human-in-the-loop）与可恢复执行的成熟范式 |

未选 Plane/OpenProject：体量与多租户/权限模型超出课题，且许可证（AGPL/GPL）限制代码层面的对照，只保留设计参考（见 `similar-projects.md`）。

## 2. 领域模型：Leantime vs GoalRoute

**Leantime** 采用「目标/项目 → 里程碑 → 待办」的多层结构，并提供看板、甘特、表格、列表、日历五种视图与工时表；其目标是把项目管理工作拆成非项目经理也能理解的层级。【依据 README 与官方描述】

**GoalRoute** 采用固定的两级业务结构：`Goal → Stage → Task`，任务可再通过 `parentTaskId` 表达子任务；任务字段包含状态（TODO/IN_PROGRESS/BLOCKED/COMPLETED）、期限、优先级、预计投入分钟、完成条件；目标额外携带「每周可投入分钟」与「完成标准」。【依据 `backend/app/models/entities.py`】

**取舍分析**：

| 维度 | Leantime | GoalRoute | 取舍理由 |
| --- | --- | --- | --- |
| 层级深度 | 多层（目标/项目/里程碑/待办/子任务） | 固定两级 + 可选子任务 | 毕设复杂度预算有限；固定两级足以表达学习目标，且排期算法可解释 |
| 视图 | 五视图 + 工时表 | 列表/看板/日历/统计，均只读同一任务表 | 视图是投影而非新实体，避免双数据源 |
| 容量约束 | 无「每周可投入时间」概念 | 目标级周容量参与排期与校验 | 学习场景的核心约束；也是本项目与通用 PM 系统的关键差异 |
| 智能体 | 无 | 只读工具 + 结构化方案 + 确认写入 | 课题核心卖点，通用 PM 系统不具备 |

结论：GoalRoute 在模型深度上做减法、在「容量约束 + 受控智能体」上做加法。这是面向个人学习场景的刻意取舍，而不是功能缺失。

## 3. 多视图一致性：Vikunja vs GoalRoute

**Vikunja** 的公开定位是「任务管理器」，任务为唯一事实源，列表/看板/甘特/表格/日历等视图对同一批任务做投影；后端 Go、前端 Vue，API-first。【依据 README 与官方功能页，未逐页核对】

**GoalRoute** 同样以 `tasks` 表为唯一事实源：

- 列表与看板：按 `status` 分组/过滤，不落库第二份任务；
- 日历：`GET /api/v1/goals/{goalId}/calendar?timezone=` 为只读投影，把任务期限映射到周一为起点的周与日；
- 统计：`GET /api/v1/goals/{goalId}/stats` 只读聚合，不写入统计表；
- 变更后一致性：任务/执行记录写入后，视图重新查询同一数据源，由前端失效刷新。

【依据 `backend/app/api/routes/goals.py` 的 calendar/stats 端点与 `docs/design/frontend-ia.md`】

**取舍分析**：

| 维度 | Vikunja | GoalRoute |
| --- | --- | --- |
| 一致性策略 | 同一数据源 + 多视图投影 | 同一策略，且后端提供只读投影端点 |
| 投影位置 | 前端为主 | 日历/统计在后端计算，前端只渲染 |
| 离线能力 | 支持自托管与离线场景（程度未核实） | 不做离线；单用户在线使用 |
| 缓存 | 前端可能持有视图缓存 | 不缓存任务副本，避免不一致 |

结论：两者在「单一事实源」上一致；GoalRoute 把投影放到后端，换取「视图口径可测试、可跨端一致」，代价是读请求需要服务端计算。对个人规模数据量，这个代价可接受。

## 4. 智能体确认流：LangGraph vs GoalRoute

**LangGraph** 提供有状态图、checkpointer 与 `interrupt()`：流程可在人工检查点暂停，人工确认后恢复，适合「agent 提议 → 人审 → 继续」的短时交互。【依据 README 的 Human-in-the-loop 描述】

**GoalRoute** 把确认建模为**数据库中的持久状态**，而不是进程内图状态：

1. 生成阶段：读取目标快照，调用只读工具/规划器，产出 `commands`（CREATE/UPDATE/KEEP，不支持 DELETE）与服务端计算的字段级 `diffs`；
2. 保存阶段：Proposal 落库，带 `proposal_revision` 与 `source_version`（等于目标 `revision`）；
3. 确认阶段：`Confirm Apply` 要求 `Idempotency-Key`，对请求体做 SHA-256 指纹；同一键不同体返回 409；确认租约 60 秒且不续租；
4. 并发控制：PostgreSQL 事务级 advisory lock，比较 `proposal_revision` 与 `source_version`，不一致返回 409；
5. 内容校验：确认内容与存储草稿不一致返回 409 `CONFIRMATION_CONTENT_MISMATCH`；
6. 原子写入 + 审计：单事务写入任务/阶段，目标 `revision` 自增，写 `GoalAudit`，唯一索引保证同一 Proposal 只有一次成功；失败整体回滚；
7. 复核：写入后重新读取并核对。

【依据 `backend/app/services/confirm.py`、`backend/app/models/entities.py`、`backend/app/api/routes/confirm.py`】

**取舍分析**：

| 维度 | LangGraph | GoalRoute |
| --- | --- | --- |
| 状态位置 | 图状态 + checkpointer | 数据库（Proposal / ConfirmationExecution） |
| 等待时长 | 适合进程内短等待 | 支持数小时/跨会话等待 |
| 恢复方式 | `Command(resume=...)` | 重新请求 + 幂等键重放 |
| 并发语义 | 依赖图运行时 | advisory lock + revision + 唯一索引 |
| 依赖成本 | 引入 langchain-core 依赖树 | 无新增运行时 |

结论：LangGraph 的 `interrupt()` 与本项目的「等待确认」在**语义**上同构，但本项目的确认必须跨会话、可审计、可重放，因此选择「数据库状态 + 幂等键 + 乐观/悲观并发控制」而不是图运行时。这一选择也避免了智能体框架与业务事务两套状态的双写。

## 5. 汇总对照

| 设计问题 | 参考项目做法 | GoalRoute 做法 | 结论 |
| --- | --- | --- | --- |
| 目标如何承载任务 | Leantime 多层 | 固定两级 + 子任务 | 简化，够用 |
| 多视图如何一致 | Vikunja 单源投影 | 单源 + 后端只读投影 | 同源，投影后置 |
| 智能体如何不越权 | LangGraph 人工中断 | 只读工具 + Proposal + 确认事务 | 更适配长等待与审计 |
| 确认如何防重复 | 图恢复语义 | 幂等键 + 指纹 + 租约 + 唯一索引 | 显式、可测 |
| 历史如何追溯 | OpenProject journal | `GoalAudit` 事件 + 前后快照 | 语义化，轻量 |

## 6. 可写入论文的段落（草稿）

> 本系统在领域模型上参考了 Leantime 的「目标—里程碑—任务」分层思想，但针对个人学习场景收敛为「目标—阶段—任务」两级结构，并引入目标级的每周可投入时间约束，使排期具备可解释的容量上限。多视图一致性方面，Vikunja 以单一任务源驱动列表、看板、甘特与日历的做法表明：视图应是同一数据的投影而非独立实体；本系统沿用该原则，并将日历与统计投影放在后端只读端点，以保证口径可测试、跨端一致。智能体协作方面，LangGraph 的 `interrupt()` 与 checkpoint 机制证明了「人工确认点 + 可恢复执行」的可行性；但本系统的确认可能跨会话发生，且必须可审计、可重放，因此未引入图运行时，而是把确认建模为数据库中的 Proposal 状态，并以幂等键、请求指纹、确认租约、PostgreSQL advisory lock、乐观版本号与唯一索引共同保证「未确认或失败时数据不变、确认后只生效一次」。上述对照项目的许可证均为 AGPL/GPL，本文仅借鉴其设计与交互，未复制任何代码。

## 7. 访问记录

- Leantime、Vikunja、LangGraph 的 star 数、许可证、最近推送时间：GitHub REST API 实查，2026-11-04 07:22–07:24 +08:00。
- 机制描述来源：各仓库 README 与官方文档；GoalRoute 实现依据本仓库代码与 `docs/design/`。
- 未核实：Leantime/Vikunja 的运行时行为、LangGraph 各版本 API 差异；对照项目均未安装运行。
