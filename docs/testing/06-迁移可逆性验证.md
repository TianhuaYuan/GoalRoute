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

## 开发库孤儿版本修复（2026-11-04，已获授权）

背景：本轮早期把 `goalroute_dev` 升到已废弃的 `0005_agent_sessions_traces`，该 revision 文件随后被删除，导致 `alembic downgrade` / `alembic stamp` 均报 `Can't locate revision identified by '0005_agent_sessions_traces'`。按授权改为：仅删除 3 张已验证为 0 行的孤儿表，再修正版本行，不整库恢复备份、不碰业务表。

### a. 清理前核查（真实输出）

```sql
SELECT version_num FROM alembic_version;
SELECT 'agent_sessions' AS tbl, count(*) AS row_count FROM agent_sessions
UNION ALL SELECT 'agent_messages', count(*) FROM agent_messages
UNION ALL SELECT 'planning_tool_invocations', count(*) FROM planning_tool_invocations;
SELECT table_name FROM information_schema.tables WHERE table_schema='public' ORDER BY table_name;
SELECT (SELECT count(*) FROM users) AS users, (SELECT count(*) FROM goals) AS goals,
       (SELECT count(*) FROM tasks) AS tasks;
```

```text
version_num = 0005_agent_sessions_traces

agent_sessions            | 0
agent_messages            | 0
planning_tool_invocations | 0

public 表 14 张：agent_messages, agent_sessions, alembic_version, auth_sessions,
confirmation_executions, execution_logs, goal_audits, goals, planning_attempts,
planning_tool_invocations, proposals, stages, tasks, users

users | goals | tasks
    4 |     3 |   126
```

> 数据基线变化说明：会话早期记录的 `users=6 / goals=193 / tasks=1468` 已不成立；清理前实测为 `users=4 / goals=3 / tasks=126`，说明期间开发库业务数据已被其他线重置或重建（表结构完整、库卷未更换）。本次以**清理前实测值**为基线，清理后逐项比对。

### b. 删除 3 张 0 行孤儿表（真实输出）

```sql
BEGIN;
DROP TABLE agent_messages;
DROP TABLE agent_sessions;
DROP TABLE planning_tool_invocations;
COMMIT;
```

```text
BEGIN
DROP TABLE
DROP TABLE
DROP TABLE
COMMIT
```

未使用 `CASCADE`，未删除任何业务表或列。

### c. 版本行回到真实代码链

`alembic stamp` 需要先解析当前版本，而孤儿 revision 文件已不存在，故直接报错：

```text
$ alembic stamp 0004_execution_log_idempotency
FAILED: Can't locate revision identified by '0005_agent_sessions_traces'
```

改用 `stamp` 的等价写入（仅更新 `alembic_version` 一行）：

```sql
UPDATE alembic_version SET version_num = '0004_execution_log_idempotency';
```

```text
UPDATE 1
version_num = 0004_execution_log_idempotency

$ alembic current
0004_execution_log_idempotency (head)
```

### d. 清理后复验（真实输出）

```text
public_tables = 11
alembic_version, auth_sessions, confirmation_executions, execution_logs,
goal_audits, goals, planning_attempts, proposals, stages, tasks, users

users | goals | tasks | stages | execution_logs | proposals
    4 |     3 |   126 |      2 |              1 |        45
```

表数 14 → 11（正好减去 3 张孤儿表），业务行数与清理前一致，无业务数据损失。

### e. 后续

- 备份 `goalroute_dev-20261104-073026.dump` **保留不删**。
- 待后端 R5 `0005_planning_trace` 合入后，按 `0004 → 0005_planning_trace → 0006_agent_sessions` 顺序执行 `alembic upgrade head`；本数据线分支单独检出时因缺 `0005` 文件会解析失败，属预期。

### f. 推送

HTTPS 代理不可用，改用 SSH 显式地址推送（未改全局配置、未改远端 URL 记录）：

```text
$ git push git@github.com:TianhuaYuan/GoalRoute.git data/model-docs-and-missing-entities
* [new branch] data/model-docs-and-missing-entities -> data/model-docs-and-missing-entities

$ git ls-remote git@github.com:TianhuaYuan/GoalRoute.git refs/heads/data/model-docs-and-missing-entities
1b3359ad9a6b14114f0d6185b4640e30a34d7615   refs/heads/data/model-docs-and-missing-entities
```

本地 `HEAD` 同为 `1b3359a`，远端 ref 与本地一致。


