# GoalRoute 后端（`backend/`）

基于 Python 3.12 · FastAPI · Pydantic v2 · SQLAlchemy 2.0 · Alembic · PostgreSQL 16 · `pydantic-ai-slim[openai]` · `ortools`。开发约束见 [`AGENTS.md`](AGENTS.md)。

## 主要路由模块（`app/api/routes/`）

- **健康检查**：`GET /health`、`GET /api/v1/health`、`GET /api/v1/ready`
- **认证与隔离**：`GET /api/v1/auth/csrf`、`POST /api/v1/auth/{register,login,logout}`、`GET /api/v1/auth/me`
- **目标与投影**：`/api/v1/goals`（CRUD + 乐观锁 `PATCH`）、`stats`、`calendar`、`audits`
- **规划与提案**：`/goals/{goalId}/planning-attempts`、`/goals/{goalId}/proposals`、`/proposals/{proposalId}`（编辑/拒绝/幂等确认）、`/confirmations/{confirmationId}`、`/api/v1/planning-quality/*`
- **任务与执行**：`PATCH /api/v1/tasks/{taskId}`、`execution-logs`（24h 内纠错）、`/api/v1/webhooks/*`
- **对话与流式**：`/api/v1/assistant/*`、`/api/v1/agent-sessions/*`、`WS /api/v1/agent-sessions/{id}/ws`（AG-UI）
- **运行期模型配置与本地工具**：`/api/v1/settings/model`、`/api/v1/diagnostics/*`、`/api/v1/demo/*`

## 常用命令（在仓库根目录执行）

```bash
make up             # 启动 db + backend + 自动迁移 + frontend-app
make lint-be        # ruff check . && mypy
make test-be        # 隔离 PostgreSQL 运行全量 pytest
make migrate        # 应用迁移并查看当前 head
```

参考契约：[`docs/design/14-接口契约总表.md`](../docs/design/14-接口契约总表.md) · [`docs/design/02-数据模型设计.md`](../docs/design/02-数据模型设计.md) · [`docs/design/01-方案与应用冻结契约.md`](../docs/design/01-方案与应用冻结契约.md)
