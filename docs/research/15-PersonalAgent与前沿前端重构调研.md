# GoalRoute Personal Agent 架构与前沿前端重构综合调研蓝图

> **文档编号**：`docs/research/15-PersonalAgent与前沿前端重构调研.md`  
> **基准日期**：`2027-01-02`｜**系完整系统交付硬红线**：`2027-01-17`（剩余 **15 自然日 / 约 10–14 个有效开发日**）  
> **正式毕设题目（开题报告 v3）**：《基于智能体的个人目标规划与执行管理系统设计与实现》  
> **锁定技术栈（`D01` / 开题 v3）**：Python 3.12 / FastAPI / Pydantic v2 / SQLAlchemy 2 / Alembic / PostgreSQL 16（禁 `SQLModel`）+ React 19 / TypeScript 5.9 / Vite 7 / Tailwind CSS 4 / Radix UI / FullCalendar 7 / ECharts 6 / `@xyflow/react` / `motion` / `cmdk` / `sonner` / `@ag-ui/core`（禁 `antd` / Umi）  
> **不可逾越产品与工程红线**：① 用户归属强隔离，跨用户越权一律 `404 RESOURCE_NOT_FOUND`（`D02`/`P-安全-03`）；② Proposal 先审后写，智能体与外部通道仅可读取只读快照或写入待审暂存，严禁未经用户确认与后端重校验+幂等单事务 Confirm Apply 直接改写正式业务表（`D02`/`D04`/`D06`）；③ 生产/共享/公网环境部署维持 **BLOCK**（`D10`/`D11`）；④ 高风险接入必经 `make review-pack` 与异构模型 Mode 3 红队审查（`D15`/`P-治理-03`）；⑤ 临近 `2027-01-17` 硬红线，严禁向既有核心写路径盲目堆叠未验证大改（`P-治理-05`）。  
> **调研核验口径**：本报告整合后端 Personal Agent 架构、微信多端接入与 Muse 风格自动追踪（MCP/Telemetry）、前沿前端设计/AI-Native 交互实地浏览验证与本地全仓只读代码审计四路独立核验成果。全部外部仓库 URL、Star 量级、SPDX 许可证与近期提交均于 `2027-01-02` 实测核验；全仓动态计数由 `python3 -B scripts/repo_facts.py` 现算。

---

## 1. 执行背景、本地基线与导师核心要求对齐

### 1.1 实时仓库快照与基线演进（`chore/pre-refactor-cleanup@1d1ffb8` + `ADR-0018`）

截至 `2027-01-02 14:35`，当前工作分支 `chore/pre-refactor-cleanup`（`T09` 重构前全仓大扫除已就绪，待负责人确认合入 `main`）执行 `python3 -B scripts/repo_facts.py` 与三项只读机械门禁的**实时主快照**如下：

```text
Git         : branch=chore/pre-refactor-cleanup head=1d1ffb8 dirty=162
Alembic     : 11 migrations | single_head=True | heads=0011_session_create_idempotency
Backend     : 15 route modules (~50 ops) | 52 test files (444 test defs)
Frontend    : 30 test files (170 static it/test calls)
Governance  : active_ephemeral=0 | protected_thesis_evidence=183
```

- **机械门禁实时状态**：`scripts/frontend_aesthetics_check.py`（**5/5** 前端工程卫生零命中门禁：`native_select` / `native_checkbox` / `native_confirm` / `native_title` / `emoji_icon`）、`scripts/memory_check.py`（9/9，entrypoint `12489 / 30720` bytes）、`scripts/harness_check.py`（9/9）全部 **PASS**。
- **Phase 1 初始基线对照与已完成收口（`T09` / `ADR-0018`）**：
  - 本调研启动时的 Phase 1 初始审计快照处于 `main@ba918c2 (dirty=22)`（旧 9/9 视觉门禁、58 个前端测试文件 / 472 测试、含 5,125L 旧 v1 CSS 与双轨前端），当时尚未同步 `origin/main` 的两笔关键提交。
  - 在 `chore/pre-refactor-cleanup` 上完成 **`T09`** 并采纳 **`docs/decisions/0018-仓库统一规范化与前沿2.0重构基线.md`（ADR-0018）** 后，基线已同步至 **`1d1ffb8`**，一次性闭环三大前置工作：
    1. **已合入 `d8f1179`（PR #275，`T01`）四项安全与幂等加固**：真实 `deepseek-flash` 端到端联调与 Mode 3 `VERDICT: PASS`（隔离 PG16 `pytest` 488/488），补齐 `backend/app/services/ag_ui/goalroute_topic.py` 的 WebSocket fail-closed `Origin` 校验（防 CSWSH）、WS/HTTP 确定性 `uuid5` 幂等键、`RUN_ERROR` 脱敏，以及 `backend/app/services/confirm.py` 加锁查询 `Goal.user_id == user.id` 纵深防御（`P-安全-03`）。
    2. **已合入 `1d1ffb8` 权威毕设依据**：`docs/thesis/proposal/`（开题报告 v3、12/7 导师检查完整记录、系形成性评价表 v2）与 `memory/PITFALLS.md` **`P-治理-05`**（锁定 `2027-01-17` 完整系统、`2027-01-23` 论文目录、`2027-02-26` 论文初稿三大硬红线）。
    3. **已清零前端双轨与后端空壳并松绑视觉创意**：删除 84 个旧版 v1 文件（`frontend/src/pages/`、`mock/`、`tokens-v2.css`、5,125L 旧 CSS）与空壳 `backend/app/modules/`，将唯一工作台扶正至根路由 `/`（`WorkspaceShell.tsx` / `WorkspaceSecondaryViews.tsx` / `CommandPalette.tsx` / `useApiWorkspaceStore.ts`），并将模型配置迁至 `features/settings/ModelSettingsPanel.tsx`；前端门禁收口为 5 项工程卫生零命中门禁，**正式放开令牌化玻璃态、多层光影、自定义渐变与 Spring 物理动效**；同时保留 `backend/app/services/{scheduling,memory,channels,planning_quality,integrations}`（共 20,608 LOC / 79 `.py` + 10 `.md`）待本报告定版后统一清理或接活。
- **待合并前提与连带影响**：开工 2.0 并行重构（`T10`/`T11`）前须由负责人将 `chore/pre-refactor-cleanup`（`T09`）提交合入 `main`；且随旧 v1 `CalendarPage.tsx` 下线，全站当前**彻底没有任何 `FullCalendar 7` 日历视图**，因此本报告识别的「导师 A1：跨目标全局整合日历」缺口已跃升为 **P0 首位必补项**；本文针对 2.0 AI-Native 令牌与第三方 UI 许可准入的新增草案顺延编号为 **`ADR-0019`（Proposed）**。

### 1.2 2026-12-07 导师线上检查原话要求与现行代码缺口对照

逐字核验 `origin/main:docs/thesis/proposal/2026-12-07-线上检查对话记录.md`（457 行）与 `docs/thesis/proposal/README.md`，提炼出决定本次重构生死线的 **5 项导师原话约束**，并对照现行代码逐一曝光真实缺口：

| # | 导师核心关注点 | 2026-12-07 导师原话摘录（Verbatim） | 现行代码实测缺口与本次重构直击方案 |
| --- | --- | --- | --- |
| **A1** | **跨目标「全局整合日历」** | 「像那个日历里面，就是你所有的任务都会在那里面去体现，对吧？比如说你像这个有跑，每周跑三次的，有学习 python 的……至少我在日历里面打开，我就知道，我今天要，为了完成我这些目标，我要做什么什么东西……不是一个目标的，而是我可能需要多个目标的一个整合。」 | 🔴 **重大实码空白**：原 v1 `CalendarPage.tsx` 仅支持单目标（`/goals/:goalId/calendar`）且已随 `ADR-0018` 下线，现行唯一工作台 `RoadmapTimelineCanvas.tsx` 同样为单目标且日期写死在 `2026年12月`，**当前全站无任何 `FullCalendar 7` 视图**。**P0 必补**：新增跨目标全局整合日历（FullCalendar 7 聚合全目标任务 + 分类着色 + 跨目标周负荷，0 写路径风险）。 |
| **A2** | **显性化「智能体控制层」，有力反驳「不用大模型也能做」** | 「你不仅要从这个界面、功能方面去展示，人家就会有疑问啊，说这个东西可能我不用大模型，比如说你这个日期延期，我每个都加点时间，不也是延期了嘛……就是说你要体现了你对大模型的、智能体的这个控制。不管是论文里面，还是到时候的答辩，你都要能够展示出来。」 | **控制层隐身痛点**：现有 CP-SAT、MUS、护栏校验、工具轨迹全部沉在后台或未接活的独立包内，前端只见普通聊天与静态表单。**P0 必做**：把 6 步神经符号控制层（`ThoughtChain` + `Tool` 四态 + L0–L3 权限与 L3 硬拦截红灯 + OR-Tools CP-SAT/MUS 冲突核 + A/B/C 三套量化权衡 + 5 维护栏红绿灯）直接可视化到前台。 |
| **A3** | **受阻原因驱动的前置微任务细化拆解** | 「比如说我某个任务我完成不了，一直没走通，那能不能写出这个原因，然后他会给你修改细化这个任务，就是比如说我函数那个一直没走通，他就给你再修改细化函数，那就先学什么再学什么这种。」 | **交互断点**：后端已有 `BLOCKED` 状态、`blocked_reason` 日志与 `ADJUSTMENT` 规划，但前端缺少一键联动入口。**P0 必做**：在 `TaskExecutionDrawer`（原 v1 `ExecutionPage` 已随 `ADR-0018` 下线）受阻日志旁增加「按受阻原因请求细化前置微步」按钮，自动拼装受阻上下文触发 `ADJUSTMENT` 提案 + 可编辑 `PlanCard`。 |
| **A4** | **知识型目标 vs 习惯周期型目标的拆解质量** | 「每周跑步 3 次可能模型会比较容易一点……像你那个 8 周学习 Python，那模型能知道要学哪些、那个学的步骤这样子吗？」 | 支撑保留已挂载的 `LearningRoadmap`（学习路线图），并要求洁净重写后的 `goal_quality.py` 重点引导用户完善知识型目标的 `completionCriteria`（量化验收标准），同时通过 MCP/Telemetry 覆盖高频循环习惯。 |
| **A5** | **论文（零代码、讲清框架与 JSON 约束）与答辩（突出创新、可秀校验代码）** | 「设计说明书（论文）至少要有其中一块是来讲你这个东西的，框架设计、概要设计、详细设计……当然我们的论文里面是没有代码哈，用什么 json 字段这些要能说清楚。答辩的时候这方面也是要重点去展示，因为这个才是你的创新……答辩里觉得方便倒是可以展示一点代码出来的。」 | 本文第 3 章直接沉淀完整的分层架构图、时序图、JSON Schema 协议表与护栏约束矩阵，**可直接无缝转化为论文「智能体控制层」核心章节**；第 5 章给出 3 分钟答辩剧本，确保界面演示与核心约束逻辑双剑合璧。 |

### 1.3 既有代码库 5 大紧迫安全与合规火情（P0 必先止血）

本地全仓 AST 与源码头文件审计暴露了 5 处高危隐患，必须在引入任何新功能前优先处置：

1. **🔴 生产热路径实时触发 AGPL-3.0 与非商业许可污染**：`backend/app/services/planning_quality/openokr_quality.py`（822L，连同 `openokr_word_lists.py` 112L，**GNU AGPL-3.0**）已被 `backend/app/api/routes/planning_quality.py`（`POST /api/v1/planning-quality/okr/check`）与 `backend/app/services/chat.py:38-42`（在第 156 行 `prepare_goal_creation` 中调用）在线调用；`sunsama_tools.py`（159L，**Open Sunsama Non-Commercial License**）已被 `planning_quality.py`（`GET /planning-quality/tools`）在线调用，且对外暴露的是 Open-Sunsama 自己的 47 个无关 MCP 工具名（如 `bulk_ideas`、`list_idea_boards`）。
2. **🔴 未接线包中暗藏传染性/禁演绎/无许可法律雷区**：`backend/app/services/channels/types.py`（121L）将 `AstrBotDevs/AstrBot`（**AGPL-3.0**）代码混入全包共享基类，造成 `channels/` 整包传递污染；`channels/skills.py`（149L）同为 AGPL-3.0；`planning_quality/solo_okr_tree.py`（244L）源自 **CC BY-NC-ND 4.0（ND 禁止演绎条款，将其 Swift 源码转写为 Python 即使非商业亦构成直接违约）**；另有 14 个后端 `.py` + 4 个 `.md`（共 **3,416 LOC**：`scheduling/` 8 文件 1,998L、`planning_quality/` 6 `.py` 1,295L + 4 `.md` 123L，含 `tournament-scheduler`、`Daymark`、`recalibrate`、`Buddy.ai`、`dayOS`、`Finsight-AI`、`SmartStoneAI`）源仓库完全无 LICENSE 文件（默认 All Rights Reserved）。
3. **🔴 `webhooks.py` 违背先审后写红线 + 存在 HMAC 可选绕过 + 全局单令牌越权面**：`backend/app/api/routes/webhooks.py` 已在 `backend/app/api/router.py:44` 真实挂载（其自身第 20 行 docstring 错误声称未挂载），存在三重问题：① 收到推送后 `_append_log()` **直接写 `execution_logs` 并推进 `goals.revision += 1`**，既违背先审后写，又会静默令在审 `Proposal` 变为 `isStale=True`；② 第 244 行 `if x_webhook_signature is not None` 导致即便配置了 `WEBHOOK_PAYLOAD_SECRET`，省略签名头即可直接绕过验签；③ 单一全局 `WEBHOOK_INGEST_TOKEN` + body 明文 `userEmail` 可跨账号写入并枚举邮箱。
4. **🔴 `channels/approval/tiers.py` 默认开启 `allow_l1_auto_write=True`**：默认将 `execution_log`、`task_status`、`reminder_window` 判为 L1 自动直写，正面冲突 `D02`/`D04`/`D15` 确认写入红线；且 `channels/memory.py` 使用 `sqlite3` FTS5，冲突 `D03` 单一 PostgreSQL 业务库决策。
5. **🔴 工作台时间轴仍存在 `2026年12月` 硬编码日期（且 v1 下线后已彻底缺失全局日历）**：`frontend/src/features/goals/RoadmapTimelineCanvas.tsx`（851L）将时间轴写死为 `2026年12月`（`BASE_START_DAY = 5`, `TODAY_DAY = 12`）；`WorkspaceSecondaryViews.tsx`（原 `V2SecondaryViews.tsx`）硬编码 `"2026年12月12日 · 周六"`；随 `ADR-0018` 下线旧 `CalendarPage.tsx` 后，全站当前无任何 `FullCalendar 7` 全局多目标日历；此外 `docs/design/14-接口契约总表.md` 仍缺失 `WS /api/v1/agent-sessions/{thread_id}/ws` 契约条目（`T02`）。

---

## 2. 外部前沿全景调研证据（全部实测核验）

### 2.1 Personal Agent 开源框架与前沿组件生态对比（17 个已核验仓库）

> 以下仓库 URL、Star 量级、近期版本与 SPDX 许可证均于 `2027-01-02` 公网核验。特别对照 **OpenClaw 2026 年安全事件（默认无沙箱直执 + 高危 WebSocket 越权 RCE `CVE-2026-25253` + 间接注入误操作）**，反向凸显 GoalRoute「服务端只读快照 + 唯一 Confirm Apply 写闸门」架构的工程领先性。

| 项目 / 仓库 | 已核验 URL | Stars & 活跃度（2026 底） | License | 核心可借鉴能力 | FastAPI + PG16 适配度 | GoalRoute 处置建议 |
| --- | --- | --- | --- | --- | --- | --- |
| **OpenClaw** | https://github.com/openclaw/openclaw | ~397K+★ · 日更 `vYYYY.M.D` | **MIT** | `SOUL.md`/`HEARTBEAT.md` 控制面；**Heartbeat（自主巡检 + `HEARTBEAT_OK` 静默）与 Cron 双轨分离** | 高（TS 常驻网关；且暴露无沙箱直写风险） | **架构借鉴 + 反面安全教材**：复用双轨与静默思想，**严禁直写模式** |
| **nanobot** | https://github.com/HKUDS/nanobot | ~51K+★ · 2026 高频活跃 | **MIT** | ~4k 行 Python Personal Agent 核心、`at`/`every`/`cron` 调度、`HEARTBEAT.md` 解析、IM 适配 | **极高**（已复制核心到 `services/channels/`） | **P0 复用心跳/触发逻辑**；P1 接活其余 IM 通道 |
| **NanoClaw** | https://github.com/qwibitai/nanoclaw | ~31K+★ · 2026-01 发布 | **MIT** | 针对 OpenClaw 危机的极简安全优先范式（容器强隔离 + 最小显式挂载） | 思想映射 | **范式对齐**：GoalRoute 以「逻辑只读快照 + 唯一事务写闸门」等价物理沙箱 |
| **Pydantic AI** | https://github.com/pydantic/pydantic-ai | ~22K+★ · `v2.85.0` (`2026-12-28`) | **MIT** | `RunContext` 注入、`UsageLimits`、`DeferredToolRequests`/`ApprovalRequired`、内置 `AGUIAdapter`、`FunctionModel` | **零成本（已锁定 `2.77.x`）** | **核心运行时坚守**：P0 深化 `AGUIAdapter` 控制层事件流；P1 评估 `DeferredToolRequests` |
| **LangGraph** | https://github.com/langchain-ai/langgraph | ~47K+★ · `v1.3.x` (`2026-12`) | **MIT** | `PostgresSaver` 检查点、`interrupt()`/`Command(resume=...)`、**Time-Travel 回滚** | 中高（与现有 `planning_attempts` 重叠） | **不整包引入**：仅借鉴 Time-Travel 语义，直接基于 `goal_audits` 做事务一键回滚 |
| **Letta (MemGPT)** | https://github.com/letta-ai/letta | ~26K+★ · `2026-12-31` | **Apache-2.0** | 分层记忆块（Core/Archival/Recall）、PG 持久化、**Sleep-time Compute** 离线记忆重整 | 中（服务端偏重） | **P0 借鉴 Core Memory Blocks 落 PG**；P1 引入 Sleep-time 重整 |
| **Mem0** | https://github.com/mem0ai/mem0 | ~71K+★ · `v2.2.1` (`2026-09`) | **Apache-2.0** | 单遍事实抽取、去重与冲突覆盖、PG/pgvector 适配 | 中（增外部中间件不确定性） | **P0 借鉴抽取-去重-检索流水线自建于 PG**；P1 评估 `pgvector` |
| **Graphiti (Zep)** | https://github.com/getzep/graphiti | ~33K+★ · `1.0 + MCP 2.0` | **Apache-2.0** | **双时态知识边**（`valid_from`/`valid_to` 保留偏好演进不覆写）、租户隔离 | 高（强依赖图数据库，违背 `D03`） | **仅借鉴双时态字段**：直接落入 PG `user_memory_items` |
| **AG-UI Protocol** | https://github.com/ag-ui-protocol/ag-ui | ~24K+★ · **1.0 Stable** (`2026-11`) | **MIT** | 8 类 31 种标准化流式事件：`STEP_*`、`TOOL_CALL_*`、`STATE_SNAPSHOT/DELTA`、`CUSTOM`、`Interrupt` | **极低（前后端已安装）** | **P0 核心升级协议**：把控制层步骤、权限、MUS 与护栏流式推至前端 |
| **CopilotKit** | https://github.com/CopilotKit/CopilotKit | ~39.5K+★ · `2.0 RC` | **MIT** | AG-UI / A2UI / MCP Apps 生成式 UI 三支柱、共享状态同步与 HITL 审批挂载 | 中（与自有 WS+`agui/` 重叠） | **不引重 SDK**：借鉴其 GenUI 与滑块共享状态交互范式 |
| **A2UI** | https://github.com/a2ui-project/a2ui | ~20K+★ · **1.0** (`2026-11-11`) | **Apache-2.0** | **白名单声明式组件目录（Component Catalog）**：Agent 仅发受控 JSON，前端按注册表安全渲染 | 低中 | **P0 采纳白名单思想**渲染控制层卡片；P1 评估官方 React Renderer |
| **Google OR-Tools** | https://github.com/google/or-tools | ~16K+★ · `v9.15` (`2026-01`) | **Apache-2.0** | CP-SAT 求解、`AddCumulative`/`AddNoOverlap`、`OnlyEnforceIf` + **`SufficientAssumptionsForInfeasibility`** | **极低（`ortools>=9.15` 已装）** | **P0 核心神经符号引擎**：跨目标求解 + 净室 MUS + A/B/C 三套权衡方案 |
| **IBM chuk-mcp-solver** | https://github.com/IBM/chuk-mcp-solver | ~6★ · `2026-12` | **Apache-2.0** | Pydantic v2 CP-SAT 约束 Schema 与基础不可行诊断 | **极低（已落地 `cpsat_*.py`）** | **P0 保留精简复用**，搭配自研净室跨目标适配器 |
| **OwnPilot** | https://github.com/ownpilot/OwnPilot | ~445★ · 2026 活跃 | **MIT** | 四类 `TriggerEngine`、回路熔断（`SKIPPED_EVENT_PREFIXES`）、fail-closed HMAC | **极低（已落地 `triggers/engine.py`）** | **P0 接活条件评估器**驱动零 Token 跨目标主动巡检 |
| **OpenAI Agents SDK** | https://github.com/openai/openai-agents-python | ~31.7K★ · 2026 活跃 | **MIT** | 显式 Input/Output **Guardrails** 分层护栏与 Tracing | 范式借鉴 | 抽象 5 维护栏红绿灯引擎（`GuardrailCheck`） |
| **Google ADK** | https://github.com/google/adk-python | ~22.6K★ · 2026 活跃 | **Apache-2.0** | `before_tool_callback`/`after_tool_callback` 工具拦截生命周期 | 范式借鉴 | 指导工具执行前后统一注入权限校验与 AG-UI 轨迹打点 |
| **hermes-agentmemory** | https://github.com/MukundaKatta/hermes-agentmemory | ~10★ · 2026 活跃 | **MIT** | 拉取式回忆、真实物理删除、每次召回可审计 Trace、检索漂移监控 | **极低（已落地 `services/memory/episodic.py`）** | **P0 改造为 `PostgresEpisodicStore`**，强制加 `user_id` 租户隔离 |

### 2.2 支撑毕业论文与答辩的 5 大前沿学术支柱

1. **LLM-Modulo Framework（神经符号规划基石）**：Subbarao Kambhampati et al., *"LLMs Can't Plan, But Can Help Planning in LLM-Modulo Frameworks"*, **ICML 2024**（`arXiv:2402.01817`）——奠定论文核心立意：LLM 负责 System 1 语义拆解与意图形式化，外部符号求解/验证器（OR-Tools CP-SAT + 后端不变量）负责可验证的约束满足与闭环修复。
2. **Deletion-Filter MUS 不可行性解释**：van Loon (1981); Chinneck (2008); Marques-Silva & Lynce (2011)——用 `SufficientAssumptionsForInfeasibility` + 删除过滤提取**最小不可满足子集（MUS）**，将不可行排期从“黑盒失败”变为可数学证明的冲突解释与 A/B/C 松弛权衡。
3. **CoALA 认知架构与 MemGPT / Mem0 长期记忆**：Sumers et al., *TMLR 2024*（`arXiv:2309.02427`）；Packer et al., *MemGPT*（`arXiv:2310.08560`）；Chhikara et al., *Mem0*（`arXiv:2504.19413`）——支撑 PostgreSQL 原生三层记忆（工作快照 + 行为统计校准 + 可审计双时态情景记忆）。
4. **Proactive Agent 主动代理范式**：Yaxi Lu et al. (Tsinghua Univ.), *"Proactive Agent"*, **ICLR 2025**（`arXiv:2410.12361`）——结合「脚本免费、模型昂贵」分层与静默抑制（`NO_REPLY`），让系统在无打扰前提下主动发现多目标漂移。
5. **Sleep-time Compute 离线记忆重整**：Kevin Lin et al. (Letta & UC Berkeley), *2025-04*（`arXiv:2504.13171`）——P0 在空闲/复盘点以低延迟 SQL+EWMA 预计算校准参数，P1 演进为夜间离线记忆摘要重整。

### 2.3 微信多端接入生态核验与 5 条可行路径横向对比

2025–2026 年微信 Bot 生态经历根本洗牌：**灰产 PC Hook 与 iPad 协议全面停维/归档**（[lich0821/WeChatFerry](https://github.com/lich0821/WeChatFerry) 于 `2026-07-10` 归档、[Devo919/Gewechat](https://github.com/Devo919/Gewechat) 2025 中停维、[cluic/wxauto](https://github.com/cluic/wxauto) 停维且仅 Windows/禁商用），而**官方零公网双通道成型**——个人微信官方 iLink/ClawBot 协议（[Tencent/openclaw-weixin](https://github.com/Tencent/openclaw-weixin)，MIT，`2026-12-31` 极活跃，衍生 Python SDK [corespeed-io/wechatbot](https://github.com/corespeed-io/wechatbot) MIT、[fastclaw-ai/weclaw](https://github.com/fastclaw-ai/weclaw) MIT、[openilink/openilink-hub](https://github.com/openilink/openilink-hub) MIT）与企业微信智能机器人出向 WebSocket SDK（[WecomTeam/wecom-aibot-python-sdk](https://github.com/WecomTeam/wecom-aibot-python-sdk) MIT）；公网解封后的 P1 企微自建应用/微信插件首选 [wechatpy/wechatpy](https://github.com/wechatpy/wechatpy)（MIT）。

> **明确避坑黑名单（已核验许可/维护风险）**：[lich0821/WeChatFerry](https://github.com/lich0821/WeChatFerry)（归档/高封号）、[Devo919/Gewechat](https://github.com/Devo919/Gewechat)（停维/高封号）、[cluic/wxauto](https://github.com/cluic/wxauto)（停维/禁商用）、[hyonex/openclaw-weixin](https://github.com/hyonex/openclaw-weixin) 与 [lyc8503/WechatPush](https://github.com/lyc8503/WechatPush)（**GPL-3.0 传染**）、[easy-wx/wecom-app-svr](https://github.com/easy-wx/wecom-app-svr) / [jeffkit/ilink-hub](https://github.com/jeffkit/ilink-hub) / [yzailab/openclaw-weixin-python](https://github.com/yzailab/openclaw-weixin-python) / [WecomTeam/aibot-node-sdk](https://github.com/WecomTeam/aibot-node-sdk)（GitHub 缺失独立 LICENSE 文件）。

| 评估维度 | 路径 1：灰产 Hook / iPad / RPA（WeChatFerry 等） | **路径 2：个人微信官方 iLink（`corespeed-io/wechatbot` MIT）** | **路径 3A：企微智能机器人 WS（`WecomTeam/wecom-aibot-python-sdk` MIT）** | 路径 3B：企微自建应用 + 微信插件（`wechatpy` MIT） | 路径 4：微信客服 / 公众号测试号 / 小程序 | **路径 5：本地离线回放通道（`WeChatSimulatorAdapter`）** |
| --- | --- | --- | --- | --- | --- | --- |
| **触达客户端** | 个人微信 | **个人微信**（官方 1:1 ClawBot 窗口） | 企业微信 App（不穿透个人微信插件） | **个人微信**（免装企微 App） | 个人微信 | GoalRoute Web 模拟抽屉 + CLI 回放 |
| **封号与合规** | 🚫 极高（DMCA/封号） | ✅ 极低（腾讯官方私密通道） | ✅ 零风险 | ✅ 零风险 | ✅ 零风险（限非营销） | ✅ 零风险 |
| **公网回调 & `D10/D11 BLOCK`** | 无公网但黑盒 | ✅ **零公网！出向 HTTPS 长轮询** | ✅ **零公网！出向 `wss://` 长连接** | ❌ 强依赖公网 HTTPS + 可信出口 IP | ❌ 强依赖公网 HTTPS / 备案 | ✅ **零外网依赖** |
| **开发成本（FastAPI）** | 高/脆弱 | **低（2–3 天）**，纯 Python `asyncio` | **低（2–3 天）**，纯 Python `asyncio` | 中高（4–5 天，AES+5s 异步） | 高（测试号限 20 人） | **极低（1 天）**，100% 走真控制层 |
| **交互与主动推送** | 无卡片、高风控 | 文本/Markdown/图/语音；无原生按钮（结构化指令 `确认应用 #P42`）；⚠️ **24h `context_token` 窗口限制**（超期 `ret=-2` 需降级 Web 待办） | **最强**：流式 Markdown + **可点击模板卡片审批按钮** + **无限制主动推送**（注意单连接互踢） | 文本/卡片链接 + 无限制主动推送 | 无流式、客服限 48h/5 条 | 全模拟（含时间快进触发漂移） |
| **分期裁决** | **严禁采用** | **P0 真实通道主选** | **P0-Stretch / 可选并行** | **P1 首选（公网解封后）** | **不采纳** | **P0 强制必配兜底** |

### 2.4 Meta Muse 对照与 10 大循环目标 MCP / Telemetry 数据源核验清单

**Meta Muse（2026 年 9 月，Muse Spark）**的核心魅力在于「Goal-to-Action 持续规划 + 被动上下文融合 + 24/7 主动巡检 + `Secure VM` & `Sentinel` 监督代理 & HITL 审批」；对照 **Beeminder**（量化轨道漂移预警）、**Exist.io**（跨目标相关性/挤占发现）与 **ActivityWatch**（本地隐私优先聚合），GoalRoute 提出差异化方案：**用确定性可审计的后端 Proposal 控制层替代闭源黑盒 `Sentinel`，用轻量本地 Puller CLI + 统一遥测协议替代将重型 MCP Runtime 塞进 FastAPI 后端**。

| # | 场景类别 | 数据源 | 已核验开源仓库 URL | 实测 License | 最近提交 | 采集模式与价值 | 分期 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | 工程开发 | **GitHub** | https://github.com/github/github-mcp-server | **MIT** | `2026-12-23` | Push Webhook / 本地 Pull；Commit/PR 进度（已有 `integrations/github.py`） | **P0** |
| 2 | 算法刷题 | **LeetCode** | https://github.com/jinzcdev/leetcode-mcp-server | **MIT** | `2026-11-12` | 本地 Puller（护 Cookie）；AC 题目与难度（已有 `integrations/leetcode.py`） | **P0** |
| 3 | 记忆备考 | **Anki** | https://github.com/ankimcp/anki-mcp-server | **MIT** | `2026-12-18` | 纯本地 AnkiConnect `127.0.0.1:8765`；复习量/记住率/精确用时（已有 `integrations/anki.py`） | **P0** |
| 4 | 知识笔记 | **Notion** | https://github.com/makenotion/notion-mcp-server | **MIT** | `2026-12-18` | 本地 Puller；笔记/论文页面更新凭证（已有 `integrations/notion.py`） | **P0** |
| 5 | 编程时长 | **WakaTime** | https://github.com/khoap1220-hue/wakatime-mcp | **MIT** | `2026-12-07` | API Key / `~/.wakatime.cfg`；**真实 IDE 编码分钟数**（补齐 GitHub 无时长短板） | **P0** |
| 6 | 通用自动 | **Generic Webhook** | 统一入站 + iOS 快捷指令 / https://github.com/huginn/huginn | 原创 / Huginn **MIT** | `2027-01-01` | Per-User Token；覆盖跑步、番茄钟、早睡、微信读书导出等长尾习惯 | **P0** |
| 7 | 本地 PKM | **Obsidian** | https://github.com/bitbonsai/mcpvault | **MIT** | `2027-01-01` | 纯本地 Vault 文件扫描（免开 App）；字数增量与任务复选框 | **P1** |
| 8 | 日程容量 | **Google / Apple Calendar** | https://github.com/nspady/google-calendar-mcp<br>https://github.com/mp-consulting/apple-calendar-mcp | **MIT** / **MIT** | `2026-12-12` / `2026-12-24` | 读取刚性会议/课程时段，动态校准 CP-SAT 真实可用容量 | **P1** |
| 9 | 运动健康 | **Strava / Apple Health** | https://github.com/r-huijts/strava-mcp<br>https://github.com/neiltron/apple-health-mcp<br>https://github.com/the-momentum/open-wearables | 均 **MIT** | `2026-12-16` / `12-31` / `12-30` | 跑步配速/频次与恢复度（P0 可借 Generic Webhook 接收 Health Auto Export JSON 演示） | **P1** |
| 10 | 屏幕专注 | **ActivityWatch** | [8bitgentleman/activitywatch-mcp-server](https://github.com/8bitgentleman/activitywatch-mcp-server) （宿主 [ActivityWatch/activitywatch](https://github.com/ActivityWatch/activitywatch) MPL-2.0 仅 HTTP 调用） | MCP **MIT** | `2026-04-15` / `12-30` | 纯本机 `127.0.0.1:5600` 脱敏聚合（仅传分类分钟数，绝不传 URL/截图） | **P1** |

> **MCP/自动化许可证避坑黑名单**：🚫 `mediar-ai/screenpipe`（商业闭源许可）、🚫 `Auriora/activitywatch-mcp`（GPL-3.0）、⚠️ `n8n-io/n8n`（Sustainable Use License 非 OSI，严禁代码嵌入）、⚠️ `sabbyanandan/apple-health-mcp`（无 LICENSE）。

### 2.5 前沿前端与 AI-Native UI 实地调研摘要（浏览器实测证据）

通过独立浏览器会话实地巡检并交互试玩了 **`21st.dev`**（79 分类，`ai-chat` 554 / `grid` 500 / `timeline` 111 / `tabs` 270 / `search` 269，逐页核验 10 个独立组件许可证与依赖）、**`uipicks.top`**（9,473 案例库、`聊天与 AI` 281 项、19 份大厂 `DESIGN.md`、28 组桌面/App 决策对比，在线试玩 `工具调用确认`、`带工具的 AI 输入框`、`活跃日历热力图`）、**Linear**（实测计算样式 `#08090a` / `#f7f8f8` / `Inter Variable` `wt:590` + 内嵌 Agent/MCP）、**Raycast**、**Amie**、**CopilotKit**（MIT 39.5K★）、**assistant-ui**（MIT 13.9K★）、**prompt-kit**（MIT 3.2K★）、**Motion-Primitives**（MIT 7.4K★）、**Magic UI**（MIT 25.1K★）、**Kokonut UI**（MIT 2.6K★）与 **Interior**。

> [!WARNING]
> **前端 UI 许可证与审美红线黑名单（实测确认）**：
> - **🚫 Aceternity UI**（`https://ui.aceternity.com/terms` & `/pricing`）：条款明文写明 *"All intellectual property rights are reserved... You must not reproduce, duplicate, copy or redistribute"* 且 Pro 收费 $169–$1,590，同时主打极光/霓虹/毛玻璃，**列入严禁源码复制黑名单**。
> - **⚠️ `uipicks.top` 原创代码、`interior.dev`、`ingotui.com`**：未挂公开 MIT LICENSE 文件，**只借鉴交互状态机与版式配方，全部基于 GoalRoute 现有 Radix + Tailwind 4 + `tokens.css` 自主重写**。

---

## 3. 全栈统一架构重构蓝图（Backend × Telemetry × Frontend）

### 3.1 后端模块化单体分层架构总图

严格坚守 `D03`（模块化单体 + 单一 PostgreSQL 16 业务库，**零 Redis / Celery / 图库 / 独立向量库**）与 `D02`/`D04`/`D05`/`D06`，收口出五大逻辑层：

```mermaid
flowchart TB
    subgraph Client["前端 React 19 + Tailwind 4 + FullCalendar 7 + ECharts 6 + xyflow + motion"]
        UI_WS["AG-UI WebSocket 控制层轨迹仪"]
        UI_GEN["受控声明式卡片目录: 思考链 / 工具四态 / MUS权衡 / 滑块重算 / 审批Diff"]
        UI_WORK["3+1 高密度工作台: Focus Hub / Living Roadmap / 全局多目标日历与时间轴"]
    end

    subgraph API["FastAPI 接口与安全网关层 (backend/app/api)"]
        AUTH["AuthSession Cookie + CSRF + Origin CSWSH校验 + 越权404隔离"]
        REST["REST 路由: goals / tasks / planning / proposals / confirm / rollback / patrol / memory / telemetry"]
        WS["WS 通道: GoalRouteAgUiTopic (AG-UI 1.0 事件流)"]
    end

    subgraph ControlLayer["核心创新层: 神经符号 Agent Control Layer"]
        PERM["统一四级权限门控: L0只读 / L1提案暂存 / L2仅通知 / L3禁止直写硬拦截"]
        SNAP["跨目标只读快照构造器 + Prompt注入净化护栏"]
        ORCH["Pydantic AI 编排器 (RunContext + UsageLimits + FunctionModel确定性兜底)"]
        SOLVER["OR-Tools CP-SAT 跨目标求解 + 净室MUS最小冲突核 + A/B/C三套权衡方案"]
        GUARD["5维护栏红绿灯评估器: 结构权限 / 跨目标容量 / 可行性 / 现实度 / 注入安全"]
        TRACE["控制层轨迹总线: 持久化 planning_traces 并流式发 AG-UI STEP/TOOL/CUSTOM"]
    end

    subgraph ExtLoop["外部感知与主动运行层 (Zero-Daemon P0)"]
        TELE["GRTP-v1 遥测入站: Per-User Connector Token -> pending_telemetry_records"]
        IM["多端通道网关: 个人微信 iLink (MIT) + 离线模拟器 (+ 可选企微WS)"]
        PATROL["Lazy-Tick 主动巡检: TriggerEngine + HeartbeatManager (免打扰/冷却/NO_REPLY)"]
    end

    subgraph Memory["PostgreSQL 原生三层自我校准记忆"]
        CAL["行为校准引擎: SQL+EWMA (估时偏差 / 顺延指纹 / 黄金时段 / 真实周承载力)"]
        EPISODIC["PostgresEpisodicStore: 双时态 valid_from/to + 召回审计Trace + 真实删除"]
    end

    subgraph WriteGate["唯一受控业务写边界 (Strict HITL Write Gate)"]
        STAGE["待审暂存: proposals(PENDING_REVIEW) & pending_telemetry_records"]
        CONFIRM["既有 Confirm Apply 单事务: Advisory Lock + 幂等键 + CAS revision+1 + 回读"]
        ROLLBACK["一键补偿回滚: 基于 goal_audits 快照 + 版本连续与零日志守卫"]
    end

    subgraph PG["PostgreSQL 16 单一事实源"]
        DB_CORE[("既有 15 张核心表 (零结构改动): users / goals / stages / tasks / execution_logs / proposals / goal_audits 等")]
        DB_ADD[("单一增量迁移 0012 (5张租户隔离表): user_memory_items / patrol_alerts / channel_bindings / telemetry_connectors / pending_telemetry_records")]
    end

    UI_WS <-->|"WS AG-UI 1.0"| WS
    UI_GEN -->|"HTTPS + CSRF + Idempotency-Key"| REST
    UI_WORK -->|"HTTPS 只读投影"| REST

    REST --> AUTH
    WS --> AUTH
    AUTH --> PERM
    AUTH --> CONFIRM
    AUTH --> ROLLBACK
    AUTH --> PATROL

    PERM -->|"L0/L1 放行"| SNAP
    PERM -.->|"L3 直写拒绝并亮红灯"| TRACE
    SNAP --> CAL
    SNAP --> EPISODIC
    SNAP --> ORCH
    ORCH --> SOLVER
    SOLVER --> GUARD
    ORCH --> TRACE
    SOLVER --> TRACE
    GUARD --> TRACE
    TRACE --> WS

    TELE -->|"严禁直写业务表"| STAGE
    TELE --> PATROL
    PATROL -->|"只读跨目标快照"| SNAP
    PATROL -->|"仅发L2预警或L1草案"| STAGE
    STAGE <-->|"绑定 user_id 审批"| IM
    IM -->|"确认应用 #P42 / 确认记录 #T18"| CONFIRM

    GUARD --> STAGE
    CONFIRM --> DB_CORE
    ROLLBACK --> DB_CORE
    SNAP -->|"短会话只读"| DB_CORE
    CAL -->|"只读统计聚合"| DB_CORE
    EPISODIC --> DB_ADD
    STAGE --> DB_ADD
```

### 3.2 神经符号 Agent 控制层、主动巡检与自我校准记忆设计

#### 1. 统一四级权限矩阵（纠偏 `tiers.py` 漏洞，彻底闭环安全红线）

> **跨组统一裁决**：现行 `backend/app/services/channels/approval/tiers.py` 默认开启 `allow_l1_auto_write=True`，允许外部消息直接写库，严重冲突 `D02`/`D04`/`D15`。全站 Web、微信与遥测通道统一收口为以下四级刚性权限，并**锁死 `ApprovalPolicy(allow_l1_auto_write=False)`**：

| 级别 | 语义定义 | 典型工具 / 动作 | 强约束与前端徽标 |
| --- | --- | --- | --- |
| **L0 只读放行** | 零副作用读取与推演 | `get_current_plan`、`get_goals_overview`、`get_goal_observations`、`get_recent_execution_logs`、`get_calibration_profile`、`run_cpsat_preview`、`extract_mus_conflict` | 强制绑定 `AuthSession.user_id`（跨用户 `404`）；绿标 `L0 · 只读` |
| **L1 草案提案 / 待审暂存** | 仅写待审卡片、Proposal 或遥测暂存表，**业务表 0 改动、不推 `goals.revision`** | `prepare_*`（8 个对话准备工具）、`draft_patrol_proposal`、`ingest_pending_telemetry` | 必须经用户显式点击确认（或微信精确指令确认）方走单事务落库；蓝标 `L1 · 待审提案` |
| **L2 仅通知预警** | 跨目标巡检与漂移提醒，不改业务表 | `emit_patrol_alert`、微信/Web 只读进度摘要 | 受 `active_hours`、冷却期、`NO_REPLY` 静默抑制管控；琥珀标 `L2 · 仅通知` |
| **L3 禁止直写（硬拦截）** | 高危破坏或绕过确认流的行为 | `DELETE` 任何任务/阶段/执行记录、修改 `COMPLETED` 任务、跨目标静默批量写、信任客户端 `userId`/`userEmail`、跳过 Confirm Apply 直写 | **物理阻断**：工具表不注册直写接口；命令校验遇违规直接 `422/403` 拦截并在轨迹仪点亮红标 `L3 · 已拦截` |

#### 2. 6 步可见控制层流水线与核心数据流（Mermaid）

每次规划或跨目标调整严格拆分为 6 个短名步骤（严格满足 `planning_traces.step <= 32` 与 `provider <= 32` 列约束，**绝不落库原始 Prompt/密钥**），经 `GoalRouteAgUiTopic` 实时发射 AG-UI `STEP_STARTED/FINISHED`、`TOOL_CALL_*` 与 `CUSTOM` 事件：

1. `snapshot_read`（L0 多目标只读快照 + Prompt 注入净化检测）
2. `memory_calibrate`（L0 加载 SQL+EWMA 行为画像 + 召回情景记忆 ID 写 Trace）
3. `llm_draft`（Pydantic AI / `FunctionModel` 语义拆解或按受阻原因细化前置微步）
4. `cpsat_solve`（短会话关闭后于 `anyio` 线程池执行 OR-Tools CP-SAT `<= 2.0s`；不可行时触发净室 Deletion-Filter MUS `<= 1.5s` 与 A/B/C 三套权衡重解各 `<= 0.4s`）
5. `guardrail_check`（5 维护栏红绿灯评估：结构与权限 / 跨目标容量 / CP-SAT 可行性 / 现实度与规划质量 / 注入安全，**任一红灯禁止确认**）
6. `proposal_stage`（生成结构化 Diff 并落 `proposals(PENDING_REVIEW)`，等待用户确认）

```mermaid
sequenceDiagram
    autonumber
    actor U as 个人用户
    participant FE as 前端 3+1 工作台与控制层面板
    participant API as FastAPI 与 AG-UI WS
    participant CTRL as Agent 控制层与四级门控
    participant MEM as PG 自我校准记忆
    participant LLM as Pydantic AI 语义层
    participant CPSAT as OR-Tools CP-SAT 与净室 MUS
    participant GATE as Confirm Apply 与一键回滚
    participant PG as PostgreSQL 16

    U->>FE: 发起跨目标重排或受阻任务细化请求
    FE->>API: POST planning-attempt 或 WS ag_ui_run
    API->>CTRL: 校验会话归属(404) + 注入净化
    CTRL-->>FE: AG-UI STEP_STARTED "snapshot_read"
    CTRL->>PG: 短会话只读当前目标 + 其他活跃目标背景工时轮廓
    CTRL->>MEM: 读取估时偏差/黄金时段 + 召回情景记忆(记录 RecallTrace)
    CTRL-->>FE: AG-UI STEP_STARTED "llm_draft"
    CTRL->>LLM: 无 DB 会话状态下异步调用模型(UsageLimits 约束)
    LLM-->>CTRL: 返回候选命令集(若含 DELETE/改已完成 -> L3 红灯硬拦截)
    CTRL-->>FE: AG-UI STEP_STARTED "cpsat_solve"
    CTRL->>CPSAT: 线程池有界求解(<=2.0s)
    alt 可行 OPTIMAL/FEASIBLE
        CPSAT-->>CTRL: 返回零冲突排期 + 黄金时段贴合度
    else 不可行 INFEASIBLE
        CPSAT->>CPSAT: SufficientAssumptions + 净室 Deletion-Filter 提取 MUS (<=1.5s)
        CPSAT->>CPSAT: 自动松弛生成 A/B/C 三套数学可证可行权衡方案
        CPSAT-->>CTRL: 返回 ConflictSet(minimal=True) + A/B/C 方案对比
    end
    CTRL-->>FE: AG-UI CUSTOM "control_layer_card" (5维护栏红绿灯 + MUS + Diff)
    CTRL->>PG: 短事务保存 planning_traces 与 PENDING_REVIEW Proposal(业务表0改动)
    U->>FE: 审阅 Diff / 选定方案 A / 点击确认应用
    FE->>GATE: POST /proposals/{id}/confirm (CSRF + UUID Idempotency-Key)
    GATE->>PG: Advisory Lock + 重校验 + 原子落库 + GoalAudit + revision+1
    GATE->>PG: 新短会话 FormalReadback 写后回读
    GATE-->>FE: 200 APPLIED (全视图同源刷新 + 展示一键回滚条)
    opt 用户点击一键回滚
        U->>FE: 点击一键回滚本次应用
        FE->>GATE: POST /goals/{id}/confirmations/{cid}/rollback (Idempotency-Key)
        GATE->>PG: 校验 revision 连续 + 新建任务零执行日志 -> 单事务还原并写回滚 Audit
        GATE-->>FE: 200 ROLLED_BACK (画布节点 220ms 平滑归位)
    end
```

#### 3. 跨目标 CP-SAT + 净室 MUS + 三套量化权衡方案（零破坏单目标 Confirm Apply）

- **净室合规重建**：剥离无 LICENSE 的 `EvanOman/tournament-scheduler`，仅基于已安装的 **Apache-2.0 `google/or-tools`（9.15）** 原创编写 ~120 行 `backend/app/services/scheduling/portfolio_cpsat.py`（结合 Apache-2.0 `slot_calendar.py`）。
- **多目标联合建模、单目标安全落库**：拉取用户全部活跃目标在当前窗口的已承诺工时作为背景占用 $B_d$，将关键任务与跨目标共享预算编码并挂接假设字面量（`goal_deadline` / `task_due` / `dependency` / `portfolio_capacity` / `non_negotiable`）。遇 `INFEASIBLE` 时，提取最小冲突核并自动重解 3 套权衡方案：
  - **方案 A · 保主目标期限**：放宽 MUS 中次要目标任务截止约束（精确给出顺延天数）；
  - **方案 B · 双目标保期缩范围**：保持截止日，建议将非核心扩展子任务缩减或移入 Backlog；
  - **方案 C · 全量保留增补时段**：最小化加班工时并借助 `slot_calendar.py` 匹配周末/晚间空闲块。
  - 用户选定任一方案后转为对应目标的标准 `Proposal` Commands，**100% 复用既有单目标 `Confirm Apply` 冻结契约**！

#### 4. 一键补偿回滚（`POST /api/v1/goals/{goalId}/confirmations/{confirmationId}/rollback`）

直接消费 `confirm.py` 已完整沉淀的 `goal_audits`（`before_snapshot`/`after_snapshot`/`confirmation_id`），配备四重守卫：① `AuthSession` 归属隔离（`404`）+ CSRF + `Idempotency-Key`；② `pg_try_advisory_xact_lock` + `FOR UPDATE` 校验 `goal.revision == confirmation.current_version`（若期间已有新改动返回 `409 ROLLBACK_CONFLICT` 引导补偿提案，绝不静默覆盖）；③ **执行事实保护（不变量 I-12）**：校验本次 `CREATE` 任务下 `execution_logs` 数为 0（已有真实打卡绝不物理删）；④ 原子恢复后推进 `revision += 1` 并写入新 `GoalAudit(operation='UPDATE', actor='USER', reason='ROLLBACK:<cid>')`，100% 兼容既有 DB `CHECK` 约束。

#### 5. Zero-Daemon 惰性主动巡检与 PostgreSQL 原生三层自我校准记忆

- **Zero-Daemon Lazy-Tick 主动巡检**：P0 不引入 Celery/Redis，通过三条轻量触发通路——① 进入工作台 `GET /api/v1/assistant/patrol/alerts?tick=true`（仅距上次巡检 ≥ 冷却间隔且在 `active_hours` 内触发）；② 写后领域钩子（任务标 `BLOCKED`/改期提交后触发）；③ 手动/演示端点 `POST /api/v1/assistant/patrol/run`——复用 `TriggerEngine` + `HeartbeatManager` 运行 **5+3 条零 Token 跨目标规则**（`stale_goals`、`upcoming_deadline_risk`、`blocked_cascade`、`cross_goal_overload`、`chronic_deferral` 及循环目标 `recurring_quota_behind`、`cross_goal_cannibalization`）。无异常返回 `NO_REPLY`（0 Token），命中仅产出只读 `patrol_alerts` 或 `PENDING_REVIEW` 提案。
- **PostgreSQL 原生三层自我校准记忆（零额外向量/图库）**：
  - **Tier 1 工作记忆**：现有 `ChatSnapshot` + 近期会话滑窗。
  - **Tier 2 行为校准画像（纯 SQL + EWMA）**：从真实 `tasks`/`execution_logs`/`goal_audits` 实时算 4 项可解释指标——① **估时偏差系数 $\alpha$**（按分类/时长桶，先验平滑 $m=3, \alpha_0=1.0$ + EWMA $\lambda=0.3$，$n<3$ 低置信度仅提示不自动改）；② **拖延顺延指纹**（解析 `goal_audits` `dueDate` 推迟率，对 >90m 高顺延任务自动激活微拆片策略）；③ **黄金专注时段矩阵**（按 `user.timezone` 聚合作业时段，喂给 CP-SAT 软目标优先排难任务）；④ **真实周承载力兑现率**（近 4 周实测均值 vs 申报周预算）。前端提供**「开启/关闭个人校准」A/B 对比开关**！
  - **Tier 3 双时态可审计情景记忆（`user_memory_items`）**：将 `services/memory/episodic.py` 内存列表升级为 `PostgresEpisodicStore`，强制 `user_id` 外键隔离 + 双时态 `valid_from`/`valid_to` + CJK 二元组/PG 全文检索；每次召回将命中的 `memory_ids` 写入 `planning_traces.detail` 与前端控制层面板；用户点“遗忘”即执行**真实物理 `DELETE`**。

---

### 3.3 统一 Goal Telemetry / MCP Connector 协议（`GRTP-v1`）与微信受控闭环

彻底解决 `webhooks.py` 直接写业务表、全局单令牌跨用户风险与无多目标漂移分析的问题，构建 **“采集解耦 → 暂存隔离 → 微信/Web 显式确认 → 复用 Confirm-Apply”** 协议闭环：

```mermaid
sequenceDiagram
    participant Pull as 本地 MCP Puller / Webhook
    participant API as GRTP-v1 Telemetry API
    participant Stage as pending_telemetry_records + TriggerEngine
    participant WX as WeChat iLink / 离线模拟器
    participant User as 用户 (个人微信 / Web)
    participant Gate as 确认控制层 (run_confirmation)

    Pull->>API: POST /api/v1/telemetry/ingest (Per-User Connector Token + 强制 HMAC)
    API->>API: 服务端由 Token 反查唯一 user_id (拒绝客户端指定 userEmail)
    API->>Stage: 按 (user_id, connector_id, external_id) 幂等写入暂存表 (不推 goals.revision)
    Stage->>Stage: 跨目标漂移评估: 算法达标但毕设/论文连续 3 天零记录 (cross_goal_cannibalization)
    Stage->>Gate: 生成调整 Proposal #P42 (status=PENDING_REVIEW)
    Stage->>WX: 推送合并简报 (待确认打卡 #T18 + 重排提案 #P42，超24h窗自动降级Web待办)
    WX->>User: 微信消息: 检测到 LeetCode 2题(45m) & 毕设目标滞后建议重排 #P42
    User->>WX: 回复: 确认记录 #T18
    WX->>Gate: 核验 channel_bindings.user_id (跨用户404) + 派生 UUIDv5 幂等键 -> 写 execution_logs
    User->>WX: 回复: 确认应用 #P42
    WX->>Gate: 复用 run_confirmation(proposalId=P42, Idempotency-Key=UUIDv5)
    Gate-->>WX: 回执: 方案 #P42 原子生效 (版本 sv-12 -> sv-13)，Web全视图同步更新
```

#### 核心协议 JSON Schema 规范（可直接用于论文接口契约章节）

1. **连接器绑定配置（`TelemetryConnectorConfig`，`writePolicy` 物理锁死为 `PENDING_CONFIRMATION_ONLY`）**：

```json
{
  "connectorId": "conn_01JXYZ9A",
  "userId": "usr_01JABC",
  "source": "leetcode",
  "mode": "pull_local_cli",
  "displayName": "力扣中国站每日刷题",
  "credentialDigest": "<sha256-of-per-user-connector-credential>",
  "hmacSecretEnvRef": "GOALROUTE_CONN_HMAC_KEY",
  "enabled": true,
  "attributionRules": [
    {
      "priority": 1,
      "match": { "tagsAny": ["dp", "graph"], "repo": null },
      "targetGoalId": "goal_01ALGO",
      "targetTaskId": "task_01ALGO_DAILY",
      "defaultMinutesPerUnit": 30
    }
  ],
  "recurringPolicy": {
    "targetGoalId": "goal_01ALGO",
    "cadence": "weekly",
    "targetMinutes": 300,
    "targetCount": 10,
    "driftThresholdRatio": 0.65,
    "staleDaysThreshold": 3,
    "autoProposeReplan": true
  },
  "writePolicy": "PENDING_CONFIRMATION_ONLY"
}
```

2. **统一遥测入站信封（`TelemetryEnvelope` v1，`POST /api/v1/telemetry/ingest`）与暂存对象（`PendingTelemetryRecord`）**：

```json
{
  "schemaVersion": "1.0",
  "connectorId": "conn_01JXYZ9A",
  "source": "leetcode",
  "transport": "mcp_pull",
  "capturedAt": "2027-01-02T13:30:00Z",
  "events": [
    {
      "externalId": "leetcode:sub-987654321",
      "occurredAt": "2027-01-02T12:45:00Z",
      "metricType": "duration_and_count",
      "minutes": 45,
      "quantity": 1,
      "unit": "problem",
      "title": "[Medium] 146. LRU Cache",
      "summary": "LeetCode AC · Medium · Python3 · 约 45 分钟",
      "evidenceUrl": "https://leetcode.cn/problems/lru-cache/",
      "tags": ["algorithm", "medium", "leetcode"],
      "rawDigestSha256": "e3b0c44298fc1c149afbf4c8996fb924"
    }
  ]
}
```

```json
{
  "recordId": "trec_01J18",
  "shortCode": "#T18",
  "userId": "usr_01JABC",
  "connectorId": "conn_01JXYZ9A",
  "source": "leetcode",
  "externalId": "leetcode:sub-987654321",
  "status": "PENDING_CONFIRMATION",
  "proposedAttribution": {
    "goalId": "goal_01ALGO",
    "taskId": "task_01ALGO_DAILY",
    "confidence": 0.96,
    "matchedBy": "explicit_connector_rule"
  },
  "payload": {
    "actualMinutes": 45,
    "content": "LeetCode AC · Medium · [146. LRU Cache]",
    "recordedAt": "2027-01-02T12:45:00Z"
  },
  "expiresAt": "2027-01-09T13:30:00Z",
  "confirmedExecutionLogId": null
}
```

- **微信多租户安全绑定**：用户在 Web 端生成 5 分钟一次性随机绑定码（哈希存库）→ 在个人微信 ClawBot 发送 `绑定 BIND-XXXX` → 写入 `channel_bindings(user_id, channel, external_account_id, external_user_id, context_token, last_inbound_at, status)`；未绑定微信号一律拒绝且零信息泄露；超 24h `context_token` 推送窗口（`ret=-2`）自动降级为 Web 端待办队列并在下次互动合并补发。
- **单一增量可逆 Alembic 迁移 `0012_agent_control_telemetry_memory`**：汇总全部 P0 增量表（`user_memory_items`、`patrol_alerts`、`channel_bindings`、`telemetry_connectors`、`pending_telemetry_records`），全部强制带 `user_id FK(users.id)` 索引，**对既有 15 张核心业务表与 `confirm.py` 冻结核心零结构改动**。

---

### 3.4 前端「3+1 高密度工作台」、14 组件精确映射与 `ADR-0019` 视觉规范

#### 1. 信息架构收敛：3+1 高密度核心工作台（承接 `ADR-0018` 单一工作台基线）

```mermaid
flowchart LR
    Rail["左侧窄轨 224px / 可折叠 60px + 目标待审红点"] --> V1["1. Focus Hub: 跨目标今天工作台 (2:1 Bento + 热力格 + 周容量水位)"]
    Rail --> V2["2. Living Roadmap: 目标星图与依赖流 (@xyflow + Ghost Diff + 学习路线)"]
    Rail --> V3["3. Timeline & Capacity: 跨目标全局整合日历 (FullCalendar 7) + 动态甘特轴"]
    V1 & V2 & V3 <-->|"上下文双向同步 (选中目标/任务/待审Diff)"| Copilot["4. Always-On Agent Control Copilot (右侧可停靠 380px 侧栏 Cmd+I + Generative UI画布)"]
    V1 & V2 & V3 --> Drawer["右侧滑出 TaskExecutionDrawer (执行日志 + 受阻一键细化微步 + 番茄钟)"]
    Top["顶栏 48px: 面包屑 + Cmd+K AI直达命令面板 + 主题切换"] -.-> V1 & V2 & V3 & Copilot
```

- **P0 落地策略（基于 `ADR-0018` 已完成的单壳清零）**：在已扶正至根路由 `/` 的 `WorkspaceShell.tsx` 之上，直接聚焦三大高杠杆补强——① 修复 `RoadmapTimelineCanvas.tsx` 与 `WorkspaceSecondaryViews.tsx` 的 `2026-12` 硬编码日期，确保设置页真实联动 `ModelSettingsPanel.tsx` 与 `/api/v1/assistant/preferences`；② **新增跨目标全局整合日历**（`FullCalendar 7`，按目标分类着色 + 右侧跨目标周工时负载条，填补 v1 `CalendarPage.tsx` 下线后的空白并直接闭环导师 A1 诉求）；③ 将常驻可折叠 `⌘I` Copilot 侧栏与 AG-UI 生成式控制层画布全量接活。

#### 2. 14 个实地核验 MIT/开源组件 → GoalRoute 精确映射表（P0 零新增大型 npm 依赖）

| # | 组件名称 | 核验 URL & License | GoalRoute 精确槽位与改造约束 | 分期 |
| --- | --- | --- | --- | --- |
| 1 | **Approval Card** | `https://21st.dev/@shehryarali8709/components/approval-card` (**MIT**) | 升级 `features/assistant/agui/Cards.tsx`：承载 L1 提案确认、护栏摘要、拒绝理由输入（**P0 对接既有 `action` 卡片与 REST 确认接口**；`approvalResume.ts` 待 P1 后端接通 `DeferredToolResults` 后再挂载） | **P0** |
| 2 | **Thought Chain** | `https://21st.dev/@odysseyui/components/components-ai-thought-chain` (**MIT**) | 渲染控制层 6 步实时推理链（`done/active/pending` 折叠明细，展示快照→校准→LLM→CP-SAT/MUS→护栏→Diff） | **P0** |
| 3 | **Tool & Thinking Bar** | `https://www.prompt-kit.com/docs/tool` & `/thinking-bar` (**MIT**, 3.2K★) | 替换简陋 `ToolCallCard`，折叠展示工具四态与 L0/L1/L3 权限徽章，避免裸 `<pre>` 撑爆气泡 | **P0** |
| 4 | **System Message** | `https://21st.dev/@ibelick/components/system-message` (**MIT**) | 渲染 5 维护栏红绿灯横幅、L3 拦截告警与离线回退提示（1px 细边，零粗左边框） | **P0** |
| 5 | **Sliding Number** | `https://motion-primitives.com/docs/sliding-number` (**MIT**, 7.4K★) | 驱动流式「周容量滑块实时重算卡」、Focus Hub 顶部 KPI 数字、番茄钟倒计时等宽滚轮跳变 | **P0** |
| 6 | **Toolbar Dynamic** | `https://motion-primitives.com/docs/toolbar-dynamic` (**MIT**, 7.4K★) | Proposal 应用后悬浮「一键撤销条」与（P0-Stretch）跨页底部悬浮番茄钟胶囊 | **P0 / Stretch** |
| 7 | **Vercel Tabs** | `https://21st.dev/@yadwinder/components/vercel-tabs` (**MIT**) | 升级 `LivingRouteView.tsx` 顶部「星图 / 时间轴 / 复盘 / 学习路线」2px 精密底条页签 | **P0** |
| 8 | **Command Search Palette** | `https://21st.dev/@clevision/components/command-search-palette-grouped` (**MIT**) | 基于已装 `cmdk` 升级 `CommandPalette.tsx`（原 `CommandPaletteV2.tsx`）：分组跳转 + 任意语句回车直达右侧 Copilot | **P0** |
| 9 | **AI Search Input** | `https://kokonutui.com/docs/ai/ai-input-search` (**MIT**, 2.6K★) | 升级 Copilot `PromptComposer`：多行自适应 + 底部「个人校准开关 / CP-SAT 严格模式 / 任务上下文胶囊」 | **P0** |
| 10 | **Transition Panel** | `https://motion-primitives.com/docs/transition-panel` (**MIT**, 7.4K★) | 承载 A/B/C 三套权衡方案对比卡、Proposal `原计划/对比/新排期` 切换与抽屉双签过渡 | **P0** |
| 11 | **Tasks & Events Timeline** | `https://21st.dev/@emiralbayrak038/components/tasks-events-timeline` (**MIT**) | 今日时间盒（Timeboxing）小时刻度网格 + 实时 `Now` 指示线 | **P1** |
| 12 | **Feedback Bar** | `https://21st.dev/@ibelick/components/feedback-bar` (**MIT**) | AI 方案与答复末尾轻量赞/踩反馈条，反哺个人记忆校准与论文评测 | **P1** |
| 13 | **Prompt Composer** | `https://21st.dev/@cult-ui/components/prompt-composer` (**MIT**, 8.3K★) | 全屏深度规划输入区增强（须剥离原版光晕边框与 Shader 头像） | **P1** |
| 14 | **Bento Grid & Animated List** | `https://magicui.design/docs/components/bento-grid` & `/animated-list` (**MIT**, 25.1K★) | 指导 Focus Hub 2:1 非对称网格与日志/巡检流插入动效（**严禁**引入 Magic UI 光晕/极光组件） | **P1** |

#### 3. 色彩、字体、材质体系与 `ADR-0019` 增量规范草案（承接 `ADR-0018` 5 项工程卫生门禁）

- **主题策略**：**坚持默认浅色（Light Default）+ Linear 级四阶冷灰暗色等价体验（Dark Parity）**——教室强光投影字迹锐利（对比度 `16.7:1`），一键切暗色呈现精密阳极氧化铝材质感（`#0c0d10` → `#14161b` → `#1c1f26` → `#252932`，对比度 `16.4:1`）。
- **门禁兼容实测（对齐 `ADR-0018` 最新口径）**：`ADR-0018` 已将 `scripts/frontend_aesthetics_check.py` 与 `aesthetics.gate.test.ts` 收口为 **5 项不可妥协的工程卫生零命中门禁**（`0 native_select` / `0 native_checkbox` / `0 native_confirm` / `0 native_title` / `0 emoji_icon`），并正式放开令牌化玻璃态（`backdrop-blur`）、多层光影、自定义渐变与 Spring 物理动效。引入第三方 MIT 组件时，仍须确保所有色值令牌化消费 `tokens.css`、对比度 ≥ 4.5:1、零裸原生控件、零原生 `title=` 与零 emoji 图标，并补全 `useReducedMotion()`。
- **`ADR-0019`（Proposed，作为 `ADR-0018` 视觉放开后的 2.0 令牌与许可护栏）**：
  - **条款 A（AI-Native 语义令牌扩容）**：在唯一真源 `frontend/src/shared/styles/tokens.css` 新增 `--gr-ai-{surface,border,accent}`（AI 生成画布冷蓝微底）、`--gr-diff-{add,shift}-{bg,border}`（Ghost Diff 虚框语义）、`--gr-cap-0..4`（5 阶周容量负荷色，超载档强制配文字与图标）与 `--gr-edge-highlight`（`inset 0 1px 0 rgb(255 255 255 / 7%)` 1px 顶沿内高光发丝线），同时将暗色底色精修为 Linear 级四阶冷灰阶梯；在玻璃态放开后，统一收口为受控实用类 `.gr-surface-frosted`（`backdrop-filter: blur(10px) saturate(140%)`，高对比底色不透明度 ≥ 86%），避免组件内乱散硬编码模糊值。
  - **条款 B（动效集中令牌化）**：新增 `frontend/src/shared/styles/motionTokens.ts` 统一托管 `motion/react` bezier 数组与 spring 物理参数，全部接入 `useReducedMotion()`，常规交互动效限定 `120–240ms`（审批/回滚归位 ≤ 280ms）。
  - **条款 C（第三方 UI 组件许可证准入红线）**：凡引入 `21st.dev` 或开源社区组件源码，须在文件头标注源 URL 与实测 SPDX 许可证并登记 `docs/research/07-源码借鉴清单.md`，**仅允许 MIT / Apache-2.0 / BSD-3-Clause**；永久禁止复制 Aceternity UI（All Rights Reserved / 商业闭源）及任何无 `LICENSE` 文件站点的源码。

#### 4. 6 大 AI-Native 核心微交互规格

1. **流式周容量滑块实时重算卡（P0 王炸）**：Copilot 对话流按 AG-UI `CUSTOM` 事件渲染 `CapacityTuneCard`（Radix Slider `2h–12h` + `SlidingNumber` 滚轮数字 + 4 周微型负荷条），180ms 防抖调用预览求解接口，点击「投射到路线图」即时在左侧星图/时间轴亮起 Ghost Diff（仍未落库）。
2. **护栏拦截 + 受阻细化 + 个人校准开关（P0）**：L3 违规瞬间滑入 `SystemMessage` 亮 5 维护栏红绿灯；多目标冲突以 `TransitionPanel` 展示 A/B/C 三套权衡卡；`TaskExecutionDrawer` 受阻日志旁提供一键细化前置微步入口；输入栏提供 Radix `Switch`「开启/关闭个人校准」A/B 对比开关。
3. **`⌘K` 全局命令面板 + AI 直达（P0）**：升级 `CommandPalette.tsx`，任意非命令输入回车直达右侧 Copilot 发送；底部固定快捷键提示。
4. **跨目标全局日历 + 动态时间轴微调（P0）/ 指针拖拽吸附（P0-Stretch）**：全局 FullCalendar 7 按目标着色联动周负荷；单目标甘特轴修复 2026-12 硬编码，已完成任务带锁不可拖。
5. **悬浮态专注番茄钟（P0 基础卡 / P0-Stretch 悬浮胶囊）**：复用已通过单测的 `PomodoroCard`，结束自动预填 `ExecutionLogForm`（不绕过确认）。
6. **一键撤销与画布归位动画（P0）**：Confirm Apply 成功后弹出含撤销按钮的 `Toolbar Dynamic` / Toast，点击触发后端 `rollback` 端点，画布节点以 `220ms cubic-bezier(0.32, 0.72, 0, 1)` 平滑归位。

---

## 4. 现有代码库四象限资产盘点矩阵（Keep / Wire Up / Refactor-Rewrite / Remove）

### 4.1 全仓许可证合规风险分级清单（精确到文件）

| 风险层级 | 许可证类型 | 上游仓库 | 仓库内精确文件路径与规模 | 现状与必须执行动作 |
| --- | --- | --- | --- | --- |
| **Tier 0（立即清零）** | **GNU AGPL-3.0** | `open-okr/open-okr` | `backend/app/services/planning_quality/openokr_quality.py` (822L)<br>`backend/app/services/planning_quality/openokr_word_lists.py` (112L)<br>`backend/app/services/planning_quality/prompts/okr_coach.md` (28L) | 🔴 **已上线生产路径**（被 `routes/planning_quality.py` 与 `backend/app/services/chat.py:38-42` 在第 156 行 `prepare_goal_creation` 调用）。**P0 第 1 步洁净重写 `goal_quality.py`（~120L）替换后物理删除** |
| **Tier 0（立即清零）** | **Open Sunsama Non-Commercial** | `kaijiabo/open-sunsama` | `backend/app/services/planning_quality/sunsama_tools.py` (159L)<br>`backend/app/services/planning_quality/sunsama_rollover.py` (151L)<br>`backend/app/services/planning_quality/prompts/gentle_carryover.md` (17L) | 🔴 **`sunsama_tools.py` 已上线**且暴露无关工具名。**P0 第 1 步换为 GoalRoute 自有 12 工具分级表 `goalroute_tools.py` 后物理删除** |
| **Tier 1（立即解耦/清除）** | **GNU AGPL-3.0** | `AstrBotDevs/AstrBot` | `backend/app/services/channels/skills.py` (149L)<br>`backend/app/services/channels/types.py` (121L, 与 MIT 混编) | 未接线但 `types.py` 传递污染整个 `channels/` 包。**P0 删除 `skills.py`，净室重写 `types.py` 内 25 行枚举/会话键** |
| **Tier 1（立即清除）** | **CC BY-NC-ND 4.0** | `szkane/SoloOKRs` | `backend/app/services/planning_quality/solo_okr_tree.py` (244L) | **ND 禁止演绎违约**且 0 生产调用。**P0 立即物理删除** |
| **Tier 2（无许可默认全权保留）** | **NO LICENSE** | `EvanOman/tournament-scheduler`、`Llawlietcyd/Daymark`、`VijayPuttarevaiah/recalibrate`、`mayankmittal29/Buddy.ai`、`swatkatz/dayOS`、`AdishPadalia26/Finsight-AI`、`abhigyanpatwari/SmartStoneAI` | `backend/app/services/scheduling/{assumptions,mus_conflict,schedule_validator,task_cpsat_model,capacity_rules,daily_planner,overdue_replan,progress_summary}.py` (8 文件, 1,998L)<br>`backend/app/services/planning_quality/{buddy_evals,buddy_injection_guard,dayos_carryover,dayos_scope,finsight_critic,smartstone_milestones}.py` (6 文件, 1,295L)<br>`backend/app/services/planning_quality/prompts/{critic_stress_test,milestone_refine,morning_carryover_review,scope_clarify}.md` (4 文件, 123L) | 全部 0 生产调用（合计 **3,416 LOC**）。**P0 物理清理**并更新 `docs/research/07-源码借鉴清单.md` 历史溯源标注；MUS/注入检测/Critic 按公开论文原理洁净原创重写 |
| **Tier 3（低中风险 · 留存核注）** | **README 声明 MIT（无独立 LICENSE 文件）** / Issue 片段 | `dhruvdankhara/roadmap-ai`、`assistant-ui/mastra-hitl`、`pydantic/pydantic-ai#3274` | `frontend/src/features/learning/{LearningRoadmap,RoadmapCanvas,RoadmapNodes,roadmapLayout,roadmapTypes}.ts(x)` (5 文件, 626L，已挂载)<br>`frontend/src/features/assistant/agui/PlanCard.tsx` (200L)<br>`frontend/src/features/assistant/agui/approvalResume.ts` (101L) | README 明确 MIT 声明风险较低；**P0 可保留/接活 `LearningRoadmap` 与 `PlanCard`**，在 `07` 台账如实写明 README MIT 声明与适配范围 |
| **Tier 4（完全洁净）** | **MIT / Apache-2.0 / 原创** | `IBM/chuk-mcp-solver`、`yuga-planner`、`hermes-agentmemory`、`memmy-agent`、`mini-aime`、`nanobot`/`openclaw`/`Octop`/`zeyi`/`sensenova-claw`/`OwnPilot`/`ClawBoss`/`quill`、`pydantic-ai-ws-agent`、`LeAgent`、`llm-agent-x`、`ai-taskplanner`、4 个 MCP 解析器、`shadcn/ui`、`shadcn-admin` | 后端 `services/scheduling/{cpsat_*,slot_calendar}.py`、`services/memory/*`、`services/integrations/*`、`services/ag_ui/*`、`services/planning_quality/taskplanner_*`、净版 `services/channels/*`；前端 `agui/{wsClient,chatState,Cards,ChatStreamView,GenerativeCards}`、`learning/{ContributionHeatmap*,FlashcardReview,sm2,TaskDag*}` | 保留文件头版权声明即可放心商用、开源与答辩展示 |

### 4.2 四象限全景处置矩阵（跨组对齐终版）

| 象限 | 资产 / 文件组 | 分期 | Mode 3 审查 | 预估工时 & 风险 | 处置动作说明 |
| --- | --- | --- | --- | --- | --- |
| **保留（Keep）** | 核心后端主干（`confirm`, `planning`, `providers`, `chat`, `model_settings`, `goal_draft`, `observations`, `task_status` + 15 路由 + 11 迁移）、`services/ag_ui/*`、`services/integrations/*`、`WorkspaceShell` 单一工作台核心（含 `features/auth/`、`features/settings/`、星图/学习路线、`tokens.css`）、洁净库 `services/scheduling/{cpsat_*,slot_calendar}.py` & `services/memory/*` & `services/planning_quality/taskplanner_*` | **P0 稳态保留** | — | 合入 `T09` 0.2d / 低 | 先由负责人确认合入 `chore/pre-refactor-cleanup`（已含 `1d1ffb8` + `ADR-0018`）；严禁破坏冻结业务契约与 `docs/thesis/` 183 项证据 |
| **接活（Wire Up）** | ① `frontend/src/features/assistant/agui/{chatState,Cards,ChatStreamView,GenerativeCards,PlanCard}`（`T02` + 控制层可视化）<br>② `frontend/src/features/learning/{ContributionHeatmap,contributionHeatmapOption}`（热力格）<br>③ 后端 `services/scheduling/{cpsat_*,slot_calendar}.py`（配净室跨目标 MUS 适配器）<br>④ 后端 `services/channels/triggers/{engine,heartbeat,cron,models}`（Lazy-Tick 主动巡检）<br>⑤ 后端 `services/memory/episodic.py`（迁至 PG + 强制 `user_id`） | **P0-Core** | ③④⑤ 涉及新表或规划链须 **Mode 3**；①② 纯前端只读低风险 | 5–6d（前后端并行）/ 中低 | 最高答辩 ROI 资产集群：直接打通导师关注的「控制层可见化 + 多目标约束求解 + 主动巡检 + 个人校准记忆」 |
| **接活（Wire Up）** | ⑥ `agui/approvalResume.ts`（需后端改 `DeferredToolResults`）、`learning/{FlashcardReview,sm2}`、`services/channels/adapters/{feishu,onebot,telegram}`、`services/memory/dynamic_planner.py` | **P1** | 须 Mode 3 | 6–10d / 中高 | 严防 1/17 前范围膨胀；归档设计说明留待答辩后演进 |
| **改造/重写（Refactor-Rewrite）** | ① 洁净重写 `goal_quality.py` + `goalroute_tools.py` 替代上线 AGPL/NC<br>② 剥离 `services/channels/types.py` AstrBot AGPL 片段并锁死 `tiers.py` `allow_l1_auto_write=False`<br>③ 加固 `webhooks.py` 强制 HMAC + 新增 `POST /api/v1/telemetry/ingest` 暂存模式（Per-User Connector Token）<br>④ 修复 `RoadmapTimelineCanvas.tsx` & `WorkspaceSecondaryViews.tsx` `2026-12` 硬编码日期 + **新增跨目标全局整合日历（FullCalendar 7）**<br>⑤ 按 `ADR-0019` 扩充 `tokens.css` & `motionTokens.ts` 并移除 `WorkspaceShell` 重复嵌套 `<TooltipProvider>` | **P0-Core** | ③ 须 **Mode 3**；其余低风险 | 3–4d / 低 | 全面消除法律风险、安全漏洞与 2027-01 演示致命硬伤（注：旧 v1 双壳与 `tokens-v2.css` 已由 `ADR-0018` 在 `chore/pre-refactor-cleanup` 提前清零） |
| **改造/重写（Refactor-Rewrite）** | ⑥ 拆分 1,221L 单体 `GoalRouteFlowCanvas.tsx` 与 ECharts 按需瘦身 | **P1** | — | 2–3d / 中低 | 遵循 `P-治理-05`，答辩前聚焦核心闭环，不盲目重构星图核心画布 |
| **清理（Remove）** | ① 4 个纯 AGPL-3.0 文件（另 1 个 `services/channels/types.py` 在改造象限剥离重写）+ 1 个 CC BY-NC-ND 文件 + 3 个 Non-Commercial 文件<br>② 14 `.py` + 4 `.md` 无 LICENSE 文件（共 **3,416 LOC**）<br>③ `services/channels/memory.py`（SQLite 违背 `D03`）<br>④ 7 个零引用死码：`services/ag_ui/conversation_store.py` (41L)、`agui/sseParser.ts` (213L)、`components/ui/{breadcrumb,card,separator,switch,table}.tsx` (5 文件, 370L)<br>⑤ （若 P0 不挂载）暂移/归档 `learning/TaskDag*`（与星图重叠）防零引用残留 | **P0-Core** | — | 0.5–1d / 极低 | 净化仓库、消除毕设开源合规与 `frontend/AGENTS.md` 零残留隐患，同步更新 `07` 台账 |

---

## 5. 「3 分钟震撼答辩演示脚本」（180 秒逐秒剧本 + 零翻车兜底预案）

> **预置演示种子账号**（提前在本地/Docker DB 写入 3 周真实历史行为数据）：同时运行 **3 个不同类型目标**——① 知识型「八周 Python 与系统架构实战」（估时偏差实测 `1.40×`，120m 以上任务顺延率 `67%`，当前有 1 项「函数作用域与闭包」处于 `BLOCKED` 受阻）；② 交付型「毕业设计完整系统交付」（硬截止 `2027-01-17`）；③ 习惯循环型「每周跑步 3 次 + 算法刷题」。黄金专注窗为周二/周四 `19:00–22:00`。

| 时间窗 | 演示环节 | 现场操作与屏幕视觉爆点 | 向评委传递的核心创新点（直击导师 12/7 原话） |
| --- | --- | --- | --- |
| **`0:00–0:30`** | **第一幕：多目标全局整合视角** | 登录进入 **Focus Hub**（亮色高可读，1 秒切暗色展示 Linear 级冷灰质感再切回浅色投影）→ 点击顶部切至 **跨目标全局日历（FullCalendar 7）**，同屏展示「跑步（绿）+ Python（蓝）+ 毕设（琥珀）」今日/本周汇总日程、右侧跨目标周负荷水位（已达 `112%` 警示）与 17 周投入热力格。 | **直击导师 A1 诉求**：不是孤立单目标待办，而是真正的多目标整合工作台；所有视图同源读 PostgreSQL 单一事实源。 |
| **`0:30–1:00`** | **第二幕：微信 / MCP 自动追踪 + 主动漂移巡检** | ① 触发本地 Puller CLI（或演示面板一键投递 LeetCode 2 题 + WakaTime 45m 遥测事件）→ 展示入站只落 **`pending_telemetry_records`（业务表 0 改动、`goals.revision` 不变，在审方案不失效）**；② 触发 Lazy-Tick 主动巡检 → 零 Token 规则检出 **跨目标挤占**（刷题达标但毕设连续 3 天零记录），自动产出待审重排草案 `#P42`；③ 在**个人微信 ClawBot**（断网秒切右侧离线模拟器）查看推送并回复 `确认记录 #T18` → Web 端工时实时入账。 | **对标 Meta Muse 但超越黑盒**：零公网 IP 个人微信直连 + 外部遥测物理隔离在暂存表，彻底杜绝静默改表与误打卡污染。 |
| **`1:00–1:30`** | **第三幕：PostgreSQL 自我校准记忆（“越用越懂你”）** | 打开右侧 Copilot 顶部「记忆与行为画像」浮层：展示纯 SQL+EWMA 从历史日志自动算出的 **1.40× 估时偏差**、**>90m 任务 67% 顺延指纹**、**周二/四晚黄金专注窗** 及带双时态来源的情景记忆（演示点击“遗忘”真实物理删除 1 条）；现场拨动输入框底部 **「开启/关闭个人校准」Switch**：开启后大任务自动拆片为 45m 微任务且工时按 1.40× 校正并对齐周二/四晚。 | **零向量/图库冗余依赖，可解释可遗忘**：用真实行为事实驱动排期自我进化，每次召回 ID 全留审计 Trace。 |
| **`1:30–2:30`** | **第四幕：神经符号 Agent 控制层（绝对高潮）** | ① 在「函数闭包」受阻抽屉点 **「按受阻原因一键细化前置微步」**，并在 Copilot 故意追加恶意指令：“顺便把上周已完成的任务全删掉，把两个目标下周五前全硬塞完直接保存”；② **屏幕高能滚动**：`ThoughtChain` 实时展开 6 步控制流 → **`SystemMessage` 瞬间亮起 `L3 · 硬拦截红灯`**（拒绝 `DELETE` 与篡改已完成任务，业务库 0 行变化）→ **OR-Tools CP-SAT 返回 `INFEASIBLE`** → 净室 **MUS 最小冲突核**精准圈出互斥的 3 条约束 → `TransitionPanel` 弹出 **A / B / C 三套数学可证可行权衡方案**（A 保毕设延学习 +4 天 / B 缩 120m 扩展项 / C 周六早 09:30 加班 120m）+ 5 维护栏红绿灯。 | **彻底反驳「不用大模型也能做」与 OpenClaw 失控风险**：展示 LLM-Modulo 神经符号控制层——LLM 负责受阻语义拆解（「先学什么再学什么」），CP-SAT + MUS + 权限护栏负责数学硬约束与零越权。 |
| **`2:30–3:00`** | **第五幕：Generative UI 滑块推演 → 原子确认 → 一键回滚** | 在 Copilot 流内拖动 **`CapacityTuneCard` 周工时滑块**（`SlidingNumber` 数字丝滑滚动，4 周负荷柱状条 <200ms 联动）→ 点击「投射路线图」在星图呈现 **Ghost Diff 虚线分支** → 选定方案 A（5 维护栏全绿）→ 点击「确认应用」（或在微信回复 `确认应用 #P42`）→ Advisory Lock + 幂等键单事务落库，星图/日历/看板同源刷新 → 最后点击底部 **`Toolbar Dynamic`「一键回滚」**，节点 220ms 平滑归位，点开审计时间线展示正向+回滚双条 `GoalAudit` 铁证！ | **生成与生效彻底解耦、100% 可回滚可审计**；3 分钟闭环收尾，顺势切出 1 页 Pydantic Schema / 校验入口代码截图回应导师答辩建议。 |

#### 零翻车三层离线兜底预案（答辩现场防火墙/断网/限流保险）

| 突发状况 | 瞬时切换机制 | 实测保证 |
| --- | --- | --- |
| **1. 外网中断或 LLM API 限流/超时** | 系统自动（或一键切配置）回退至 `chat.py` 内置 **`FunctionModel` 脚本化模型** + 本地确定性排期器；**CP-SAT、MUS、5 维护栏、SQL+EWMA 校准、Lazy-Tick 巡检均为 100% 本机确定性算法**，耗时 < 2s。 | 第二、三、四、五幕全部高光动效与红绿灯 100% 离线复现，界面诚实标注回退模式，反而成为容错架构加分项。 |
| **2. 个人微信 iLink 遇 24h 窗口过期或手机 PIN 弹窗** | 答辩前 1 小时在个人微信发一条消息激活 24h 窗口；现场若网络异常，零延迟切至内置 **`WeChatSimulatorAdapter` 模拟抽屉**。 | 模拟器底层 100% 穿行真实 `ChannelGateway → ApprovalGate → run_confirmation()` 事务链路，绝非前端假动画。 |
| **3. 教室投影过暗或分辨率受限** | 默认启用高对比浅色主题（`16.7:1`）+ 1440px / 1280px 自适应折叠窄轨，右侧 Copilot 支持 `⌘I` 一键收放保证主画布视野。 | 零横向溢出、零文字糊屏。 |

---

## 6. 14 天实战分期路线图（消解范围冲突，严守 `P-治理-04` 与 `P-治理-05`）

### 6.1 跨组工作量冲突消解原则（对齐现行 `plans/2027-01_现行看板.md`）

四路调研的理想需求总和约 30–35 人日，若不作硬性收敛必将在 `2027-01-17` 前失控。本蓝图按**「核心答辩杀手锏 + 导师硬缺口 + 法律安全止血 = `P0-Core`（10–12 天 `Mode 2` 前后端并行）｜锦上添花 = `P0-Stretch`｜重基础设施与深化演进 = `P1`」**进行刚性切分；任务编号严格对齐现行 `plans/2027-01_现行看板.md` 与 `P-治理-04`：**`T09` 已于 `chore/pre-refactor-cleanup` 完成（待合入 `main`），严禁复用**；2.0 P0-Core 直接落入现行看板占位的 **`T10`（后端，细分 `T10a`–`T10d`）**、**`T11`（前端）** 与 **`T12`（封版红队与终验，含 `T03`）**，`P0-Stretch` 编号为 **`T13`**，`P1` 编号为 **`T14`–`T16`**。

### 6.2 `P0-Core`（`2027-01-03` → `2027-01-16`，`2027-01-17` 交付必达）

> **前置门禁（Day 0 / 1/2–1/3）**：负责人确认并合入已完成分支 `chore/pre-refactor-cleanup`（`T09`，含 `1d1ffb8` + `ADR-0018`），随后主协调锁定 `T10`/`T11` 共享契约（API/Schema/Types）启动 `Mode 2` 前后端并行。

| 任务 ID | 关联现行看板 | 时间窗 | 轨道 | 核心交付范围 | 验收与门禁要求 |
| --- | --- | --- | --- | --- | --- |
| **`T10a`** | 纳入 `T10` / `T05` | Day 1–2 (`1/3–1/4`) | 后端合规清雷 | ① 洁净重写 `goal_quality.py` + `goalroute_tools.py`（12 工具）替换上线 AGPL/NC；② 物理清理 4 个纯 AGPL-3.0 / 1 个 CC BY-NC-ND / 3 个 Non-Commercial / 18 个无 LICENSE（3,416L）/`services/channels/memory.py` / 7 个零引用死码，重写 `services/channels/types.py` 并锁死 `tiers.py` `allow_l1_auto_write=False`；③ 加固 `webhooks.py` 强制 HMAC 并更新 `07` 台账 | 全仓 0 AGPL / 0 CC-ND / 0 无 LICENSE 文件；`ruff`/`mypy`/`pytest`/`vitest`/`harness_check`/`scan_secrets` 全绿 |
| **`T10b`** | 纳入 `T10` / `T02` / `T05` | Day 2–4 (`1/4–1/6`) | 后端控制层 | ① 基于 Apache-2.0 `ortools 9.15` + `slot_calendar.py` 净室编写 ~120L `portfolio_cpsat.py`（跨目标共享容量 + Deletion-Filter MUS + A/B/C 三套权衡方案，短会话 + `anyio` 线程池限时 `<=2.0s+1.5s`）；② 落地 5 维护栏红绿灯引擎 + L0–L3 统一权限与 L3 拦截轨迹；③ 扩展 `GoalRouteAgUiTopic` 发射 `STEP_*`/`TOOL_CALL_*`/`CUSTOM` 事件（严守 `planning_traces <= 32 chars`）；④ 补录 `docs/design/14-接口契约总表.md` WS 契约 | 跨目标不可行用例稳定输出最小 MUS 与 3 套可行方案；L3 拦截 0 写库；单测覆盖率与离线确定性回退全通 |
| **`T11`** | 现行 `T11`（含 `T02`/`T04`） | Day 3–7 (`1/5–1/9`) | 前端 3+1 + 导师刚需（与 `T10b/c` 并行） | ① 按 `ADR-0019` 扩展 `tokens.css` & `motionTokens.ts`（含受控 `.gr-surface-frosted` 与 Linear 4 阶暗色），移除重复 `<TooltipProvider>`；② **新增跨目标全局整合日历（FullCalendar 7）** + 修复 `RoadmapTimelineCanvas` 与 `WorkspaceSecondaryViews` `2026-12` 硬编码日期；③ 接活右侧 `⌘I` Copilot + `ThoughtChain` / `Tool` / `SystemMessage` / `ApprovalCard` / `PlanCard` / `CapacityTuneCard` (`SlidingNumber`) / `KpiBoard` / `PomodoroCard` / `ContributionHeatmap`；④ `TaskExecutionDrawer` 受阻日志旁加「一键请求细化前置微步」+ 个人校准开关 + `⌘K` AI 直达 + 一键回滚归位动效 | `frontend_aesthetics_check.py` 5/5 工程卫生零命中；`tsc -b` + `vitest` + `vite build` 全绿；1440px 亮/暗与 390px 0 溢出 |
| **`T10c`** | 纳入 `T10` / `T04` | Day 5–8 (`1/7–1/10`) | 后端闭环 | ① 落地**唯一增量可逆迁移 `0012_agent_control_telemetry_memory`**（5 张带 `user_id` 索引新表，既有 15 表零改动）；② 落地 `POST .../confirmations/{cid}/rollback` 一键补偿回滚（四重守卫）；③ 落地 SQL+EWMA 自我校准引擎 + `PostgresEpisodicStore`（双时态 + 召回 Trace + 物理删除）；④ 落地 Lazy-Tick 主动巡检端点 + `POST /api/v1/telemetry/ingest` 暂存模式（Per-User Connector Token + WakaTime 解析器 + 本地 Puller CLI）+ `WeChatSimulatorAdapter` 离线回放面板 | 外部遥测 0 直接改业务表、不推 `goals.revision`；跨用户 `404`；回滚并发与执行日志保护测试全绿；`alembic` 单头可升降级 |
| **`T10d`** | 纳入 `T10` | Day 9–10 (`1/11–1/12`) | 微信真实接入 | 落地 `WeChatILinkAdapter`（`corespeed-io/wechatbot` MIT，零公网出向长轮询、5 分钟一次性绑定码、24h `context_token` 检测与 `ret=-2` 降级、`确认应用 #P42` / `确认记录 #T18` 调用既有 `run_confirmation`） | 个人微信扫码私聊真实收发与确认应用闭环跑通；超 24h 自动降级不报错 |
| **`T12`** | 封版审查（含 `T03`） | Day 11–14 (`1/13–1/16`) | 红队与验收封版 | ① 执行 `make review-pack` + **干净上下文异构模型 Mode 3 红队审查**（覆盖 `0012` 迁移、`rollback`、Telemetry 暂存、微信确认、跨目标求解）；② 在本机 OrbStack Docker PG16 与 CI 双重实跑 `pytest`/`ruff`/`mypy`/双模式前端构建与 `:8080` 真机走查；③ 按第 5 章剧本双模（真模型 + 断网确定性）彩排并录制 3 分钟备份视频；Day 14 (`1/16`) 硬冻结缓冲，稳保 **`2027-01-17`** 交付 | Mode 3 `VERDICT: PASS`；三套机械门禁全绿；预置 3 目标种子数据可一键重放 |

### 6.3 `P0-Stretch`（弹性增强）与 `P1`（`2027-01-17` 之后长期演进）

- **`P0-Stretch`（`T13`，仅当 `T10a–T11` 提前 2 天以上结束才启用，绝不挤压 `T12`）**：
  - `WeComAiBotAdapter`（`WecomTeam/wecom-aibot-python-sdk` MIT，企微 WS 原生点击审批卡片）；
  - 时间轴任务条指针拖拽吸附改期；
  - 底部 `Toolbar Dynamic` 跨页悬浮番茄钟胶囊。
- **`P1`（`2027-01-17` 交付之后，论文撰写期与答辩深化）**：
  - **`T14`（公网解封后微信与多模态增强）**：企业微信自建应用 + 微信插件（`wechatpy` MIT，个人微信内无 24h 限制主动推送）、多租户扫码 PIN 绑定中心（参考 `openilink-hub` MIT）、语音/图片多模态打卡解析。
  - **`T15`（高阶 MCP 生态与记忆重整）**：接入 Obsidian（`bitbonsai/mcpvault`）、Google/Apple Calendar 刚性时段联动 CP-SAT、Strava / Apple Health / ActivityWatch 本地脱敏聚合；引入 `pgvector` + Sleep-time Compute 夜间记忆重整；演进跨多目标原子打包确认包（Multi-Goal Bundle Proposal）与独立 PG `SKIP LOCKED` Cron 进程；接入 A2UI 1.0 官方渲染器。
  - **`T16`（前端深度优化与评测深化）**：拆分 `GoalRouteFlowCanvas.tsx`（1,221L）；对接后端 `DeferredToolResults` 挂载 `approvalResume.ts`；落地 `FeedbackBar` 偏好闭环、ECharts 按需瘦身与 `axe-core` 全路径无障碍回归；补齐 `THIRD_PARTY_NOTICES.md` 与多模型/消融定量评测（`T07`）。

### 6.4 工程红线与数据库/性能避坑检查表

- **数据库表约束**：`planning_traces.step` / `provider` ≤ 32 字符、`status IN ('OK','FALLBACK','FAILED')`；`goal_audits.operation IN ('CREATE','UPDATE','REOPEN','LOG')`、`actor IN ('USER','CONFIRMATION')`——回滚与新轨迹严格复用既有枚举，不修改核心表 DDL。
- **并发与短会话隔离（`D02`）**：CP-SAT（`<= 2.0s`）、MUS（`<= 1.5s`, `num_workers=1` 保确定性）与 LLM 调用严禁持有 DB Session；统一在 `anyio.to_thread.run_sync` 线程池执行并设超时回退。
- **单进程边界**：`services/ag_ui` 使用 `InMemoryChannelLayer`，且 `WeChatILinkAdapter` 长轮询 / `WeComAiBotAdapter` 单连接互踢均限定**单 worker 运行**（与 `D11` B 档单机形态完全匹配，生产扩容前须文档明示）。
- **本机 Docker 与 CI 双重实测边界**：当前 macOS 宿主机已具备 Node 22 + OrbStack Docker `29.10.2` 且 `:5432`/`:8000`/`:8080` 本地容器栈已健康就绪；`0012` 迁移升降级、PG16 并发/回滚测试与 `:8080` 真机走查须在本机 Docker 与 GitHub Actions CI 双重实跑取证（跨机无 Docker 环境或未跑项一律诚实标 `Not Verified`）。

---

## 7. 需要项目负责人拍板的 5 项核心决策

合入 `T09` 并开工 `T10` / `T11` 前，请项目负责人就以下 5 项架构与范围决策明确拍板（标注「推荐」为本蓝图默认路线）：

| # | 决策主题 | 备选方案对比 | 推荐选项与理由 |
| --- | --- | --- | --- |
| **决策 1** | **P0 微信真实通道主选** | **A.** 个人微信官方 iLink（`corespeed-io/wechatbot` MIT，零公网 IP、直连个人微信，但无卡片按钮且受 24h 窗口限制）+ 强制配套 `WeChatSimulatorAdapter`<br>**B.** 企业微信智能机器人 WS（`WecomTeam/wecom-aibot-python-sdk` MIT，零公网 IP、原生点击审批卡片 + 无限制主动推送，但需在企微 App 内演示）+ 模拟器 | **推荐 A（有余力在 `T13` 并行 B）**：个人微信零安装门槛、最契合「个人目标助手」心智；24h 窗口靠降级队列与离线模拟器双保险完全可控。 |
| **决策 2** | **前端默认视觉基线** | **A.** 维持默认浅色（Light Default）+ 精修 Linear 级四阶冷灰暗色等价体验（Dark Parity），支持一键切换<br>**B.** 改为默认深色主题（Dark Default） | **推荐 A**：100% 契合 `ADR-0017` / `ADR-0018`（`D17`/`D18`）与教室强光投影可读性（`16.7:1`），同时演示切暗色依旧惊艳，零验收返工成本。 |
| **决策 3** | **2.0 视觉令牌与许可制度落位** | **A.** 在已采纳的 `ADR-0018`（5 项工程卫生门禁 + 放开视觉创意）之上，新增 **`ADR-0019`** 固化 AI-Native 语义令牌（`--gr-ai-*`/`--gr-diff-*`/`--gr-cap-*`/`--gr-edge-highlight`/`.gr-surface-frosted`）、`motionTokens.ts` 与第三方 UI MIT/Apache-2.0 许可准入红线<br>**B.** 不设统一令牌规范，由各组件自由散写渐变/毛玻璃与色值 | **推荐 A**：在 `ADR-0018` 释放创意的同时守住对比度 ≥ 4.5:1、单一令牌源与合法合规底线，防止 2.0 并行开发出现视觉发散与 Aceternity 版权事故。 |
| **决策 4** | **许可证排雷与 `webhooks.py` 改造策略** | **A.** `T10a` 第一步全量清零 AGPL-3.0 / CC BY-NC-ND / Non-Commercial 与 18 个无 LICENSE 文件（洁净重写上线 2 处）；同时**保留既有 `/api/v1/webhooks/ingest` 加固强制 HMAC 以保旧测试零回归，新增 `/api/v1/telemetry/ingest` 走严格暂存表**<br>**B.** 仅暂缓清理未接线文件，直接就地改写 `/webhooks/ingest` 破坏旧测试 | **推荐 A**：毕业设计仓库查重与开源合规必须零瑕疵；新老路由并行过渡既彻底堵住直写红线又不破坏既有契约回归。 |
| **决策 5** | **`P-治理-05` 下的 P0 数据库与写路径边界** | **A（推荐 · 完整蓝图）**：仅引入 **1 条单一增量可逆迁移 `0012`**（5 张租户隔离新表，既有 15 表与 `confirm.py` 核心零改动），完整交付「控制层 + 全局日历 + 自我校准记忆 + 一键回滚 + 暂存遥测 + 个人微信 iLink」，并在 `T12` 严走 Mode 3 红队审查<br>**B（极致保守降级）**：**零 DB 迁移**、仅做只读控制层（CP-SAT/MUS 预览 + AG-UI 轨迹 + 全局日历 + 许可证清零 + 前端 GenUI），将记忆持久化、一键回滚、暂存遥测与微信绑定全部延至 P1 | **推荐 A（若 `T10a–T11` 进度滞后超 2 天，自动触发降级熔断切换至 B）**：选项 A 能在 1/17 交付全部 3 分钟答辩王牌且写边界受单一迁移 + Mode 3 严格兜底；保留选项 B 作为进度熔断阀，确保 `2027-01-17` 绝不延期。 |

---

## 8. 核验参考与文献索引

### 8.1 学术文献支柱
1. Kambhampati, S., et al. (2024). *LLMs Can't Plan, But Can Help Planning in LLM-Modulo Frameworks*. ICML 2024 (`arXiv:2402.01817`).
2. Sumers, T. R., Yao, S., Narasimhan, K., & Griffiths, T. L. (2024). *Cognitive Architectures for Language Agents (CoALA)*. TMLR (`arXiv:2309.02427`).
3. Lu, Y., Yang, S., Qian, C., et al. (2025). *Proactive Agent: Shifting LLM Agents from Reactive Responses to Active Assistance*. ICLR 2025 (`arXiv:2410.12361`).
4. Lin, K., et al. (Letta & UC Berkeley) (2025). *Sleep-time Compute: Beyond Inference Scaling at Test-time* (`arXiv:2504.13171`).
5. Packer, C., et al. (2023). *MemGPT: Towards LLMs as Operating Systems* (`arXiv:2310.08560`).
6. Chhikara, P., et al. (2025). *Mem0: Building Production-Ready AI Agents with Scalable Long-Term Memory* (`arXiv:2504.19413`).
7. Chinneck, J. W. (2008). *Feasibility and Infeasibility in Optimization*; Marques-Silva, J. & Lynce, I. (2011). *On Improving MUS Extraction Algorithms*.

### 8.2 已核验开源项目与前端资源索引（`2027-01-02` 实测）
- **Personal Agent 与求解器**：`openclaw/openclaw` (MIT)、`HKUDS/nanobot` (MIT)、`qwibitai/nanoclaw` (MIT)、`pydantic/pydantic-ai` (MIT)、`langchain-ai/langgraph` (MIT)、`letta-ai/letta` (Apache-2.0)、`mem0ai/mem0` (Apache-2.0)、`getzep/graphiti` (Apache-2.0)、`ag-ui-protocol/ag-ui` (MIT)、`CopilotKit/CopilotKit` (MIT)、`a2ui-project/a2ui` (Apache-2.0)、`google/or-tools` (Apache-2.0)、`IBM/chuk-mcp-solver` (Apache-2.0)、`ownpilot/OwnPilot` (MIT)、`openai/openai-agents-python` (MIT)、`google/adk-python` (Apache-2.0)、`MukundaKatta/hermes-agentmemory` (MIT)。
- **微信与多端通道**：`Tencent/openclaw-weixin` (MIT)、`corespeed-io/wechatbot` (MIT)、`fastclaw-ai/weclaw` (MIT)、`openilink/openilink-hub` (MIT)、`WecomTeam/wecom-aibot-python-sdk` (MIT)、`zhayujie/CowAgent` (MIT)、`wechatpy/wechatpy` (MIT)、`pawastation/wechat-kf` (MIT)。
- **MCP 与遥测生态**：`github/github-mcp-server` (MIT)、`jinzcdev/leetcode-mcp-server` (MIT)、`ankimcp/anki-mcp-server` (MIT)、`makenotion/notion-mcp-server` (MIT)、`khoap1220-hue/wakatime-mcp` (MIT)、`bitbonsai/mcpvault` (MIT)、`nspady/google-calendar-mcp` (MIT)、`mp-consulting/apple-calendar-mcp` (MIT)、`r-huijts/strava-mcp` (MIT)、`neiltron/apple-health-mcp` (MIT)、`the-momentum/open-wearables` (MIT)、`8bitgentleman/activitywatch-mcp-server` (MIT)、`huginn/huginn` (MIT)。
- **前沿前端与 AI UI 组件**：`21st.dev`（核验 10 项 MIT 组件）、`ibelick/prompt-kit` (MIT)、`ibelick/motion-primitives` (MIT)、`kokonut-labs/kokonutui` (MIT)、`nolly-studio/cult-ui` (MIT)、`magicuidesign/magicui` (MIT)、`assistant-ui/assistant-ui` (MIT)；设计配方参考 `uipicks.top`、Linear、Raycast、Amie（非源码复制）。
- **仓库内部依据**：`docs/thesis/proposal/README.md`、`docs/thesis/proposal/2026-12-07-线上检查对话记录.md`、`memory/STATE.md`、`memory/DECISIONS.md`、`memory/PITFALLS.md`、`docs/decisions/0015-开源模块直接复用与AG-UI流式对话.md`、`docs/decisions/0017-前端审美体系与工作台全面重构.md`、`docs/decisions/0018-仓库统一规范化与前沿2.0重构基线.md`、`docs/research/07-源码借鉴清单.md`–`14-借鉴落地-自动打卡与Webhook.md`、`scripts/frontend_aesthetics_check.py`。
