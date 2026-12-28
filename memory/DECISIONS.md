# DECISIONS — 拍板决策台账

> 维护规则：**只追加，不删原文**。编号 `Dxx` 递增不复用，全仓引用只写编号。
> 预算：单条 ≤ 12 行、≤ 600 字。推翻旧条须在同一次编辑内回标 `Superseded by Dxx` 或 `Superseded in part by Dxx`。
> 原则：已有完整 ADR 的历史决策只记索引与指针，不复制原文，避免双份漂移。

### D01 · 技术栈形态与开源复用策略（2026-10-24）
- **决策**：锁定 Python 3.12 / FastAPI / Pydantic v2 / SQLAlchemy 2 / Alembic / PostgreSQL 16 与 React / TypeScript / Vite；禁 `SQLModel`、`antd`、`Umi`。
- **依据**：[`../docs/decisions/0001-技术栈与复用决策.md`](../docs/decisions/0001-技术栈与复用决策.md)
- **影响范围**：全仓后端与前端技术栈选型及 `harness_check.py` 架构栈门禁。

### D02 · 请求边界与方案提案机制（2026-10-24）
- **决策**：智能体只读状态并产出待审 Proposal；未确认、校验失败或工具失败时严禁改写业务表。
- **依据**：[`../docs/decisions/0002-请求边界与方案提案机制.md`](../docs/decisions/0002-请求边界与方案提案机制.md)
- **影响范围**：规划链路、智能体工具边界与写操作审计。

### D03 · 模块化单体与单一业务数据库（2026-10-24）
- **决策**：采用模块化单体与单一 PostgreSQL 业务库，禁止过早拆分微服务或多库双写。
- **依据**：[`../docs/decisions/0003-模块化单体与单库架构.md`](../docs/decisions/0003-模块化单体与单库架构.md)
- **影响范围**：后端目录边界、事务一致性与部署形态。

### D04 · 方案持久化与幂等确认流转（2026-10-24）
- **决策**：待审方案持久化存储，确认应用必须走后端重校验、单事务落库与幂等保护。
- **依据**：[`../docs/decisions/0004-方案持久化与确认流转.md`](../docs/decisions/0004-方案持久化与确认流转.md)
- **影响范围**：`proposals` 表、确认接口与重试语义。

### D05 · 单一事实源与写后回读（2026-10-24）
- **决策**：目标、任务、日历与统计共用同源业务表，确认写入后以正式数据回读结果为准。
- **依据**：[`../docs/decisions/0005-单一事实源与写后回读.md`](../docs/decisions/0005-单一事实源与写后回读.md)
- **影响范围**：查询聚合、前端缓存刷新与写后校验。

### D06 · 确认幂等、租约与终态守卫（2026-11-04）
- **决策**：细化 `D04` 确认应用实现，采用幂等键、并发租约与终态守卫防重复应用。
- **依据**：[`../docs/decisions/0006-确认幂等与终态守卫.md`](../docs/decisions/0006-确认幂等与终态守卫.md)
- **影响范围**：确认服务、状态机与并发测试。

### D07 · 以 `goals.revision` 为核心的乐观锁（2026-11-04）
- **决策**：涉及目标计划变更与确认写入时校验 `goals.revision`，冲突拒绝并引导刷新。
- **依据**：[`../docs/decisions/0007-乐观锁与版本修订.md`](../docs/decisions/0007-乐观锁与版本修订.md)
- **影响范围**：目标更新、Proposal 确认与 WebSocket 对话版本守卫。

### D08 · 日期存储与统计/日历时区投影规则（2026-11-04）
- **决策**：统一后端时间存储与按用户时区投影的日历/统计口径。
- **依据**：[`../docs/decisions/0008-时区投影规则.md`](../docs/decisions/0008-时区投影规则.md)
- **影响范围**：日历视图、统计聚合与到期提醒。

### D09 · 可插拔规划提供方与确定性回退（2026-11-04）
- **决策**：抽象规划 Provider 接口支持 OpenAI 兼容端点，无密钥或异常时回退确定性 planner。
- **依据**：[`../docs/decisions/0009-可插拔规划提供方.md`](../docs/decisions/0009-可插拔规划提供方.md)
- **影响范围**：`backend/app/services/planning`、`MODEL_PROVIDER` 配置与评测脚本。

### D10 · 容器化开发与测试基线（2026-11-04）
- **决策**：开发与后端测试统一基于 Docker Compose + PostgreSQL 16；生产与共享环境保持 **BLOCK**。
- **依据**：[`../docs/decisions/0010-容器化运行基线.md`](../docs/decisions/0010-容器化运行基线.md) 与 [`../docs/archive/2026-11-20-治理与决策归档摘要.md`](../docs/archive/2026-11-20-治理与决策归档摘要.md)
- **影响范围**：本机开发启动、CI PostgreSQL 服务容器与测试隔离。

### D11 · B 档单机生产形态配置（2026-11-04）
- **决策**：目标生产形态限定为 B 档单机配置（C 档不在本期）；未获用户书面解除前部署维持 **BLOCK**。
- **依据**：[`../docs/decisions/0011-单机生产形态配置.md`](../docs/decisions/0011-单机生产形态配置.md)
- **影响范围**：`infra/`、单机备份与部署边界说明。

### D12 · 多 Agent 并行协作旧规（2026-11-04）
- **状态**：Superseded by D13
- **决策**：原采用拟人化岗位角色与中心化台账协作，已被 Agentic Engineering OS 完全取代，原文留存备查。
- **依据**：[`../docs/decisions/0012-多Agent并行协作旧规.md`](../docs/decisions/0012-多Agent并行协作旧规.md)
- **影响范围**：已降级存档，不再作为现行执行依据。

### D13 · Agentic Engineering OS 重构（2026-12-12）
- **决策**：废除角色扮演协作，落地四模式执行路由、分层 `AGENTS.md`、多工具指针同步、`docs/active/` 用完即焚与 9 项机械 CI 门禁；取代 `D12`。
- **依据**：[`../docs/decisions/0013-Agent工程操作系统重构.md`](../docs/decisions/0013-Agent工程操作系统重构.md)
- **影响范围**：全仓治理入口、`.githooks/`、`scripts/harness_check.py` 与 `.github/workflows/ci.yml`。

### D14 · 前端 v2 多皮肤空间星图与 API-Only 架构（2026-12-12）
- **状态**：Superseded in part by D17（保留 Feature-First、TanStack Query、API-Only 与真机验收；视觉语言与 4 皮肤由 D17 取代）
- **决策**：重构为 Feature-First + 4 皮肤 `tokens-v2.css` + `@xyflow/react` + ECharts 6 + TanStack Query，真实路径严格 API-Only，改动须过桌面/移动真机验证。
- **依据**：[`../docs/decisions/0014-前端v2架构与多皮肤空间星图设计.md`](../docs/decisions/0014-前端v2架构与多皮肤空间星图设计.md)
- **影响范围**：`frontend/src/features/`、`frontend/src/shared/` 与浏览器验收流程。

### D15 · 开源模块直接复用与 AG-UI 流式对话（2026-12-16）
- **决策**：允许直接复制开源模块并保留出处与许可证头；`/v2` 助手接入 `WS /api/v1/agent-sessions/{id}/ws`（失败回退 HTTP）；`MODEL_PROVIDER != openai` 时走脚本化测试模型；高风险接入须 Mode 3 审查。
- **依据**：[`../docs/decisions/0015-开源模块直接复用与AG-UI流式对话.md`](../docs/decisions/0015-开源模块直接复用与AG-UI流式对话.md)
- **影响范围**：`backend/app/services/{ag_ui,scheduling,planning_quality,channels,memory,integrations}` 与 `frontend/src/{features/assistant/agui,features/learning,shared/agent-ui}`。

### D16 · 引入五件套项目记忆与唯一现行看板（2026-12-28）
- **决策**：在 `D13` 之上新增 `memory/`（五件套 + `archive/`）、`plans/`（唯一现行看板 + 交付与三类历史归档）、`GEMINI.md` 入口别名与只读 `scripts/memory_check.py`；与 `docs/active/`（分支临时态，合入前删）物理分层，互不冲突。
- **依据**：[`../docs/decisions/0016-项目记忆与计划看板体系.md`](../docs/decisions/0016-项目记忆与计划看板体系.md)
- **影响范围**：`AGENTS.md`、`GEMINI.md`、`memory/`、`plans/`、`scripts/memory_check.py`、`Makefile` 与 CI。

### D17 · 全站前端按 `porter-frontend-aesthetics` 全面重构（2026-12-28）
- **决策**：部分取代 `D14`；废除 4 皮肤暗黑极光与毛玻璃，收口至单一令牌源 `tokens.css`（默认浅色 + 暗色达标）、清零 `agent-ui/` 与裸原生控件，并设立 `frontend_aesthetics_check.py` 零命中门禁，先预览确认再推送。
- **依据**：[`../docs/decisions/0017-前端审美体系与工作台全面重构.md`](../docs/decisions/0017-前端审美体系与工作台全面重构.md)
- **影响范围**：`frontend/src/` 全量样式与页面、`scripts/frontend_aesthetics_check.py` 与前端门禁单测。
