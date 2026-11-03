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

## 0005 增补复查（2026-11-04）

`0005_agent_sessions_traces` 追加 R12/R5 三张表（`agent_sessions`、`agent_messages`、`planning_tool_invocations`），同样在独立 scratch 库 `goalroute_migcheck_0005` 往返：

```text
# 降级到空
alembic downgrade base
DOWNGRADE_OK
# 降级后 public 表清单
alembic_version                      # 仅此一张

# 再次升级
alembic upgrade head
0005_agent_sessions_traces (head)
UPGRADE_OK
# 升级后 public 表数量
14                                   # 13 张业务表 + alembic_version
agent_messages
agent_sessions
planning_tool_invocations            # 三张新表均存在
```

约束与索引名称核对（`pg_constraint` / `pg_indexes`）与 ORM 一致，例如：

```text
ck_agent_messages_role_allowed
ck_agent_sessions_status_allowed
ck_planning_tool_invocations_duration_non_negative
uq_agent_messages_session_sequence
uq_planning_tool_invocations_sequence
ix_agent_sessions_user_id_last_activity_at
ix_planning_tool_invocations_attempt_id_started_at
```

约束测试真实输出：`pytest tests/db/test_schema_constraints.py -q` → `11 passed`（含新增 4 条会话/轨迹约束用例）；全量 `pytest -q` → `114 passed`。

ORM 与迁移漂移检查：在全新 scratch 库执行 `alembic upgrade head && alembic check` → `No new upgrade operations detected.`（检查后该库已删除）。

开发库 `goalroute_dev` 在迁移前已用 `scripts/backup.ps1` 备份（`goalroute_dev-20261104-073026.dump`，228394 字节，sha256 前缀 `7bc21c63…`），随后升级到 `0005`；scratch 库用完已删除。

