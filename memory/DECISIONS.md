# DECISIONS — 现行有效技术决策

> 只保留当前仍然生效的核心架构与产品决定（已废弃/历史流水决策已清理，如需溯源见 Git 历史）。

### D01 · 核心技术栈
- 后端：Python 3.12 / FastAPI / Pydantic v2 / SQLAlchemy 2 / Alembic / PostgreSQL 16 / `pydantic-ai-slim[openai]` / `ortools`（禁 `SQLModel`）。
- 前端：React 19 / TypeScript / Vite 7 / Tailwind CSS 4 / Radix UI / `@tanstack/react-query` / `@xyflow/react` / ECharts 6 / FullCalendar 7 / `motion` / `cmdk` / `sonner`（禁 `antd` / Umi）。
- 详见 [`../docs/decisions/0001-技术栈与复用决策.md`](../docs/decisions/0001-技术栈与复用决策.md)。

### D02 · Proposal 先审后写与归属隔离
- 所有用户数据读写与智能体工具必须校验账号归属，越权一律 `404`。
- 智能体对计划的批量变更不直接写业务表，必须产出结构化 Proposal 供用户审阅确认，经后端重校验后写入。
- 详见 [`0002`](../docs/decisions/0002-请求边界与方案提案机制.md)、[`0004`](../docs/decisions/0004-方案持久化与确认流转.md)。

### D03 · 模块化单体与单一业务事实源
- 保持单库单服务模块化单体，目标、任务、日历、统计、路线图共用同一套业务表，写后回读核对。
- 详见 [`0003`](../docs/decisions/0003-模块化单体与单库架构.md)、[`0005`](../docs/decisions/0005-单一事实源与写后回读.md)。

### D04 · 确认幂等、乐观锁与时区投影
- Confirm Apply 采用 `Idempotency-Key`、并发租约、终态守卫与 `goals.revision` 乐观锁；日期按用户时区投影。
- 详见 [`0006`](../docs/decisions/0006-确认幂等与终态守卫.md)、[`0007`](../docs/decisions/0007-乐观锁与版本修订.md)、[`0008`](../docs/decisions/0008-时区投影规则.md)。

### D05 · 可插拔模型 Provider 与容器化本地开发
- 规划与对话支持 OpenAI 兼容端点与运行期 `/settings/model` 热更新，无密钥时自动回退确定性/脚本化替身；本地开发与隔离测试基于 Docker Compose + PostgreSQL 16。
- 详见 [`0009`](../docs/decisions/0009-可插拔规划提供方.md)、[`0010`](../docs/decisions/0010-容器化运行基线.md)。

### D06 · 开源模块直接复用与 AG-UI 流式协议
- 允许直接借鉴/复制合适开源模块并保留出处与许可证头（对外分发前注意复核 AGPL/无 LICENSE 文件）；对话支持 `WS /api/v1/agent-sessions/{id}/ws` 流式回复与 HTTP 回退。
- 详见 [`0015`](../docs/decisions/0015-开源模块直接复用与AG-UI流式对话.md)。

### D07 · 轻量化快速迭代与 GoalRoute 2.0 重构基线
- 清零旧版 v1 双轨前端、后端空壳目录与过重官僚流程/门禁，统一根工作台 `/` 与 Feature-First 命名；全面放开 2.0 前端炫酷视觉与交互设计空间，聚焦「Personal Agent 主动架构 + 后端智能体复杂度白盒可视化 + 前后端并行快速开发」。
- 详见 [`0018`](../docs/decisions/0018-轻量化迭代与2.0重构基线.md)。
