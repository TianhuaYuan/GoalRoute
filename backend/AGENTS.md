# Backend 开发说明（`backend/`）

- **技术栈**：Python 3.12 · FastAPI · Pydantic v2 · SQLAlchemy 2.0 · Alembic · PostgreSQL 16 · `pydantic-ai-slim[openai]` · `ortools`（禁 `SQLModel`）。
- **核心不变量**：
  - 所有用户数据接口校验归属权，越权一律 `404`；写接口带会话与 CSRF 校验。
  - Alembic 保持单头可逆迁移（`alembic heads` 仅返回 1 个修订）。
  - Confirm Apply 保持幂等键、乐观锁 `goals.revision` 与单事务写后回读；异常统一走错误信封 `{"error":{"code","message","requestId","details"?}}`。
  - `DEMO_DATA_ENABLED` 默认 `false`。
- **高频提醒**：
  - Docker `backend` 为单进程 uvicorn，改代码后需 `docker compose restart backend`，改 `.env` 需 `docker compose up -d --force-recreate backend`。
  - 改完跑 `make lint-be` / `make test-be` 验证；若调整对外 API，同步更新 [`docs/design/14-接口契约总表.md`](../docs/design/14-接口契约总表.md)。
