# GoalRoute backend

FastAPI + Pydantic v2 + SQLAlchemy 2 + Alembic，运行在 Python 3.12 容器内；数据库为 PostgreSQL 16。路由与契约见 `docs/design/api-skeleton.md`，实现取舍见其 §13。

## 已注册路由

- 健康：`GET /health`、`GET /api/v1/health`、`GET /api/v1/ready`（`/ready` 真实执行 `SELECT 1`，失败返回 503）
- 认证：`GET /api/v1/auth/csrf`、`POST /api/v1/auth/register|login|logout`、`GET /api/v1/auth/me`
- 目标：`POST/GET /api/v1/goals`、`GET /api/v1/goals/{goalId}`
- 只读投影：`GET /api/v1/goals/{goalId}/stats`、`GET /api/v1/goals/{goalId}/calendar`
- 生成：`POST/GET /api/v1/goals/{goalId}/planning-attempts`、`POST .../{attemptId}/cancel`
- 提案：`GET/PUT /api/v1/proposals/{proposalId}`、`POST .../reject`、`POST .../confirm`
- 回读：`GET /api/v1/confirmations/{confirmationId}`
- 任务与执行：`PATCH /api/v1/tasks/{taskId}`、`GET/POST /api/v1/tasks/{taskId}/execution-logs`

## 本地运行与测试（全部在容器内）

仓库根目录：

```powershell
docker compose up -d db backend
docker compose exec -T backend alembic upgrade head
docker compose exec -T backend python -m pytest -q                 # 102 passed
docker compose exec -T backend python -m pytest -q --cov=app        # 基线见 docs/testing/coverage-baseline.md
```

不安装宿主机 Python / PostgreSQL；口令只从根目录 `.env` 注入。完整演示见 `docs/demo/end-to-end-demo.md`。

## 迁移

`0001_baseline` → `0002_business_schema` → `0003_goal_completion_criteria` → `0004_execution_log_idempotency`。可逆往返已在 scratch 库验证：`docs/testing/migration-reversibility.md`。

不要在开发库执行 `alembic downgrade base`。
