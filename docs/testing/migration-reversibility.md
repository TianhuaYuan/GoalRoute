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

## 0006 增补复查（2026-11-04）

最终方案为 `0005_planning_trace`（后端 R5，建 `planning_traces`）+ `0006_agent_sessions`（数据线 R12，建 `agent_sessions`、`agent_messages`）。数据线不再创建工具轨迹表，避免与 R5 重复。`0006.down_revision = 0005_planning_trace`，因此必须在 R5 之后合入。

在独立 scratch 库 `goalroute_migcheck_0006`（含临时检出的 R5 迁移）实测：

```text
alembic upgrade head
0006_agent_sessions (head)

alembic downgrade base
DOWNGRADE_OK
# 降级后 public 表清单
alembic_version                      # 仅此一张

alembic upgrade head
0006_agent_sessions (head)
# 升级后 public 表数量
14                                   # 13 张业务表 + alembic_version
agent_messages
agent_sessions
planning_traces                     # 三张新表均存在
```

约束与索引名称核对（`pg_constraint` / `pg_indexes`）与 ORM 一致，例如：

```text
ck_agent_messages_role_allowed
ck_agent_sessions_status_allowed
ck_agent_sessions_title_length
uq_agent_messages_session_sequence
ix_agent_sessions_user_id_last_activity_at
ix_agent_messages_session_id_created_at
```

测试真实输出（scratch 链为 head 时运行）：

```text
pytest tests/db/test_schema_constraints.py -q  ->  10 passed
pytest -q                                      ->  113 passed, 1 warning
```

`2026-11-04` 迁移前已用 `scripts/backup.ps1` 备份 `goalroute_dev`（`goalroute_dev-20261104-073026.dump`，228394 字节，sha256 前缀 `7bc21c63…`）。

**开发库现状（需合并入口处理）**：本轮早期曾把 `goalroute_dev` 升到已废弃的 `0005_agent_sessions_traces`，三张临时表（`agent_sessions`、`agent_messages`、`planning_tool_invocations`）均为 0 行，业务数据未受影响（核对 `users=6`、`goals=193`、`tasks=1468`）。随后回退到 `0004` 的 `alembic downgrade` 操作被环境策略拦截，未执行；当前开发库仍停在孤儿版本 `0005_agent_sessions_traces`。合入时应从备份恢复，或在获得用户批准后按备份回退到 `0004`，再按 `0005_planning_trace → 0006_agent_sessions` 顺序升级。

