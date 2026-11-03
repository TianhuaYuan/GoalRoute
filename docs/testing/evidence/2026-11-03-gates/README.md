# 2026-11-03 闸门证据：生成生命周期 / 确认恢复 / 迁移可逆

> 环境：Docker Compose 本机开发（`postgres:16` + backend），密钥只在 `.env`。
> 关联：PR #46（provider）、PR #47（本轮测试与文档）；签字条目 `D-2026-11-03-16`。
> 本目录只记录**实际执行过的命令与输出**；未通过或未覆盖的项单独标注。

## 1. 后端全量测试

```text
$ docker compose exec -T backend pytest -q
.............................................................            [100%]
61 passed, 1 warning in 8.56s
```

## 2. 生成与确认证据测试

```text
$ docker compose exec -T backend pytest -q tests/api/test_planning_proposals.py tests/api/test_confirm.py
.....................                                                    [100%]
21 passed, 1 warning in 5.82s
```

新增/关键用例：

| 用例 | 验证点 |
| --- | --- |
| `test_attempt_records_provider_summary`（断言并入现有用例） | 无 key 时提案摘要为 `Planner output via provider=mock.` |
| `test_cancel_converges_running_attempt_to_cancelled` | `202` + `CANCELLED` + 无 proposal |
| `test_expired_lease_is_taken_over_as_interrupted` | 过期租约 → `FAILED / INTERRUPTED` + 无 proposal |
| `test_past_deadline_converges_to_timed_out` | 过期 deadline → `TIMED_OUT` + 无 proposal |
| `test_terminated_lock_holder_releases_lock_and_converges` | `pg_terminate_backend` 终止持锁连接后，读取由 `202 INTERRUPTED_UNCERTAIN` 收敛为 `200 FAILED_ROLLED_BACK`，目标版本仍 `sv-1` |
| `test_concurrent_different_keys_apply_once` / `test_concurrent_same_key_is_idempotent` | 真实 PostgreSQL 并发双写：单次生效、按原键重放 |

## 3. 迁移可逆（scratch 库）

```text
$ docker compose exec -T backend sh -lc 'export DATABASE_URL="${DATABASE_URL%/*}/goalroute_migration_check"; alembic upgrade head; alembic current; alembic downgrade -1; alembic current; alembic downgrade -1; alembic current; alembic downgrade -1; alembic current; alembic upgrade head; alembic current'
0004_execution_log_idempotency (head)
0003_goal_completion_criteria
0002_business_schema
0001_baseline
0004_execution_log_idempotency (head)
```

`0001_baseline` 时表清单：

```text
alembic_version
```

回到 `head` 后：

```text
0004_execution_log_idempotency (head)
11
```

`11` 为 `pg_tables` 中 `public` schema 的表数量（含 `alembic_version`）。

## 4. 数据保护与清理

- 破坏性实验前对开发库执行 `pg_dump`，`docker cp` 到本机临时目录：`goalroute_dev_20261103.sql`，`144171` bytes；未删卷、未重建开发库。
- 迁移实验只在自建 scratch 库 `goalroute_migration_check` 进行；结束后 `DROP DATABASE`。未触碰开发库业务数据。
- 容器内 `/tmp` 备份文件已删除；本机备份文件不在仓库内。

## 5. 未覆盖 / 残余风险（不当作通过）

| 项 | 状态 | 说明 |
| --- | --- | --- |
| 进程级 `kill -9` 生成/确认 | 未单独复现 | 用终止数据库后端连接（`pg_terminate_backend`）验证锁释放与收敛；进程级原始记录仍缺 |
| 提交响应丢失的网络层记录 | 未单独记录 | 已有读取时租约过期/锁状态的收敛用例 |
| 真实模型 provider | 未验证质量 | 无 key；`MODEL_PROVIDER=openai` 仅验证配置缺失时回退 |
| api 模式浏览器写入 | `Not Verified` | 会话注入被租户策略拒绝；见 11-13 走查证据包 |
| 生产/共享环境 | 不签 | 缺目标环境、域名/TLS、密钥管理方式 |

## 6. 闸 4 替代证据（2026-11-04，`D-2026-11-04-01`）

**口径：接受接口级证据替代浏览器 UI 走查。这是替代证据，未做人工 UI 点检，不等于完成 UI 联调。**

| 证据 | 来源 | 结果 |
| --- | --- | --- |
| 生成 → 确认 → 重放链路 | 11-13 集成预演（PR #41） | `201 → 200 → 409 → 200`；`APPLIED sv-2`；读回 1 阶段/3 任务 |
| 任务状态写入 | PR #42 真实 HTTP | `200`（合法转换）；`409 SOURCE_VERSION_CONFLICT`；`422 INVALID_REQUEST`（非法转换） |
| 执行记录写入 | PR #42 真实 HTTP | `201`；同键重放 `200 replayed=true`；异键同键 `409 IDEMPOTENCY_KEY_REUSED`；缺键 `400 MISSING_IDEMPOTENCY_KEY` |
| 前端 api 模式接线 | PR #42 | `PATCH /tasks/{id}` 与 `POST /tasks/{id}/execution-logs` 已接线；`tsc -b && vite build` 通过 |

未覆盖：

- **未做人工浏览器 UI 点检**（登录 → 改任务状态 → 记一条执行记录 → 刷新仍在）。
- api 模式浏览器内写入仍 `Not Verified`：会话/CSRF cookie 注入被租户策略拒绝，未绕过、未以截图冒充。
- 生产/共享/未知环境不签。

用户以后人工点检完成后，在此节追加「已人工复核 + 日期 + 观察结果」，不改写本节原结论。
