# GoalRoute backend（ALLOW 工程壳）

本目录是 FastAPI 工程壳，对齐 `docs/design/api-skeleton.md` §4 / §5.1。

已注册的 HTTP 路由只有：

- `GET /health`
- `GET /api/v1/health`
- `GET /api/v1/ready`

`/health` 是进程存活检查，不访问数据库。`/api/v1/ready` 用一次短连接执行 `SELECT 1`；连不上返回 503。账号、目标、任务、规划、确认路由都没有注册。没有正式 Alembic revision，也没有生产表。

依赖是 FastAPI、Pydantic、SQLAlchemy 2.0、PyMySQL。`cryptography` 只给 MySQL 8 的 `caching_sha2_password` 用。没有 SQLModel、Redis、队列或工作流引擎。

## 本地测试

在 `backend/` 下：

```bash
python3 -m venv .venv
.venv/bin/pip install -e ".[dev]"
.venv/bin/python -m pytest tests/api/test_health.py -q
```

健康检查不需要 MySQL。本环境没有 Docker 时，`/api/v1/ready` 在真实 MySQL 上返回 200 标为 **Not Verified**。测试只覆盖数据库不可达时的 503。

## Compose

仓库根目录：

```bash
docker compose up --build
```

`api` 与 `mysql`，没有 Redis。口令只是本地占位，见根目录 `.env.example`。
