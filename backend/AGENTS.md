# Backend Agent 局部约束（`backend/`）

> 仅在改动 `backend/` 时加载。全局红线见根目录 [`AGENTS.md`](../AGENTS.md)。

## 1. 架构与数据红线

- **技术栈**：Python 3.12 · FastAPI · Pydantic v2 · SQLAlchemy 2.0 · Alembic · PostgreSQL 16 · `pydantic-ai-slim[openai]`。禁止引入 `SQLModel`。
- **单头迁移**：`alembic/versions/` 必须保持单一 head 且支持可逆 `downgrade`；迁移改动后须核验 `alembic heads` 仅返回 1 个修订。
- **错误信封**：所有异常与 4xx/5xx 必须统一输出 `{"error":{"code","message","requestId","details"?}}`，不得泄露堆栈、口令或 DSN。
- **写入不变量**：
  - 所有写接口须校验会话与 CSRF（只读 `GET` 不加 CSRF 依赖）。
  - Confirm Apply 与关键写接口必须保持幂等键校验、租约保护与单事务提交后回读核对。
  - `DEMO_DATA_ENABLED` 默认 `false`，严禁在公开或生产配置开启。

## 2. 高频踩坑提示

- **容器不热重载**：Docker `backend` 容器运行单进程 uvicorn（保持进程内指标精确），修改后端代码后必须 `docker compose restart backend` 才会生效。
- **修改 `.env` 需重建**：仅 `restart` 不会重读 `.env`，必须 `docker compose up -d --force-recreate backend`。
- **模型配置**：运行期可通过 `/settings/model` 热更新，无密钥时自动回退 `mock` / `deterministic` provider。

## 3. 验证命令（改动后端后必跑）

```bash
make lint-be        # ruff check . && mypy
make test-be        # 隔离 PostgreSQL 运行全量 pytest
```

核心参考：[`docs/design/api-skeleton.md`](../docs/design/api-skeleton.md) · [`docs/design/02-data-model.md`](../docs/design/02-data-model.md) · [`docs/design/01-proposal-and-apply-contract.md`](../docs/design/01-proposal-and-apply-contract.md)
