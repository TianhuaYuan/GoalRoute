# GoalRoute 后端（`backend/`）

基于 Python 3.12 · FastAPI · Pydantic v2 · SQLAlchemy 2.0 · Alembic · PostgreSQL 16 · `pydantic-ai-slim[openai]`，在 Docker 容器内运行。

> Agent 开发约束见 [`AGENTS.md`](AGENTS.md)；实时迁移头、路由与测试统计统一通过仓库根目录 `python3 scripts/repo_facts.py` 查看，不在本文硬编码易过期数字。

## 已落地路由模块（`app/api/routes/`）

- **健康检查**：`GET /health`、`GET /api/v1/health`、`GET /api/v1/ready`（实查数据库 `SELECT 1`，失败返回 `503`）
- **认证与隔离**：`GET /api/v1/auth/csrf`、`POST /api/v1/auth/{register,login,logout}`、`GET /api/v1/auth/me`
- **目标与投影**：`/api/v1/goals`（创建、列表、详情、字段级乐观锁 `PATCH`）、`/goals/{goalId}/stats`、`/goals/{goalId}/calendar`、`/goals/{goalId}/audits`
- **规划与提案**：`/goals/{goalId}/planning-attempts`（含取消）、`/goals/{goalId}/proposals`、`/proposals/{proposalId}`（读取/编辑/拒绝/带 `Idempotency-Key` 确认应用）、`/confirmations/{confirmationId}`
- **任务与执行**：`PATCH /api/v1/tasks/{taskId}`、`GET/POST /api/v1/tasks/{taskId}/execution-logs`、`PATCH .../execution-logs/{logId}`（24h 内本人更正两字段并写审计）
- **助手与对话**：`/api/v1/assistant/*`（通用对话工作区与主动偏好）、`/api/v1/agent-sessions/*`（目标内会话与消息幂等）
- **运行期模型配置**：`/api/v1/settings/model`（加密存储、连接测试与运行期热更新，无密钥自动回退 `mock`/`deterministic`）
- **本地诊断与演示**：`/api/v1/diagnostics/{errors,metrics}`（仅 `APP_ENV=local`）；`/api/v1/demo/{seed,reset}`（仅 `DEMO_DATA_ENABLED=true`，默认关闭）

## 常用命令（在仓库根目录执行）

```bash
make up             # 启动 db + backend + 自动执行 alembic upgrade head + frontend-app
make lint-be        # 容器内执行 ruff check . && mypy
make test-be        # 隔离 tmpfs PostgreSQL 运行全量 pytest（不触碰开发库）
make migrate        # 应用迁移并输出当前 head
```

> 改动后端代码后需执行 `docker compose restart backend`；改动 `.env` 后需执行 `docker compose up -d --force-recreate backend`。不要在开发库执行 `alembic downgrade base`。

## 参考文档

- 接口契约总表：[`docs/design/14-接口契约总表.md`](../docs/design/14-接口契约总表.md)
- 方案与应用冻结契约：[`docs/design/01-方案与应用冻结契约.md`](../docs/design/01-方案与应用冻结契约.md)
- 数据模型与字典：[`docs/design/02-数据模型设计.md`](../docs/design/02-数据模型设计.md) · [`docs/design/15-数据字典.md`](../docs/design/15-数据字典.md)
- 覆盖率与迁移可逆性：[`docs/testing/05-覆盖率基线.md`](../docs/testing/05-覆盖率基线.md) · [`docs/testing/06-迁移可逆性验证.md`](../docs/testing/06-迁移可逆性验证.md)
- 端到端演示手册：[`docs/demo/07-端到端复现演示手册.md`](../docs/demo/07-端到端复现演示手册.md)
