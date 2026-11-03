# 迁移可逆复查（2026-11-04）

> 目的：确认 `alembic upgrade head` / `alembic downgrade base` 可在空库完整往返，且不触碰开发库数据。
> 环境：本机 Docker Compose，`postgres:16`，后端 `python:3.12` 容器。
> 方式：新建一次性 `goalroute_migcheck` 库，**不操作 `goalroute_dev` 开发库**；复查完成后删除该临时库。

## 真实输出

```text
docker compose exec -T db psql -U postgres -d postgres -c "CREATE DATABASE goalroute_migcheck"
CREATE DATABASE

# 首次升级
alembic upgrade head
0004_execution_log_idempotency (head)

# 降级到空
alembic downgrade base

# 降级后状态
SELECT version_num FROM alembic_version;   -- (0 rows)
SELECT count(*) FROM information_schema.tables WHERE table_schema='public';  -- 1（仅 alembic_version）

# 再次升级
alembic upgrade head
0004_execution_log_idempotency (head)

# 升级后状态
SELECT count(*) FROM information_schema.tables WHERE table_schema='public';  -- 11
```

## 结论

- `0001 → 0004 → base → 0004` 可逆；`base` 仅剩 `alembic_version` 一张表。
- 开发库 `goalroute_dev` 保持在 `0004`（11 张表），复查未写入开发库。
- 临时库 `goalroute_migcheck` 已删除，无残留。

## 复跑方式

```powershell
docker compose exec -T db psql -U postgres -d postgres -c "CREATE DATABASE goalroute_migcheck"
docker compose exec -T backend sh -c 'export DATABASE_URL="${DATABASE_URL%/*}/goalroute_migcheck"; alembic upgrade head; alembic downgrade base; alembic upgrade head'
docker compose exec -T db psql -U postgres -d postgres -c "DROP DATABASE goalroute_migcheck"
```

不要在 `goalroute_dev` 上执行 `downgrade base`。
