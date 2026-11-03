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

### 6.1 2026-11-04 自动化浏览器 UI 走查（api 模式，非人工点检）

浏览器自动化在 `http://localhost:5174`（前端 dev 容器，`VITE_DATA_SOURCE=api`）+ 本机后端上完成主链路；不使用 `--state` 注入，直接在页面内注册登录。探针账号 `testuser20261104@example.com` 与目标 `01M6H6RPT5WNFMG5BY5XYFZ85S` 在走查后按计数删除（`ui_probe_users_left=0`；users `15→14`、goals `16→15`、stages `11→10`、tasks `33→30`、proposals `17→16`、attempts `17→16`、confirmations `15→14`、execution_logs `2→1`、audits `52→45`、sessions `26→25`）。

| 步骤 | 结果 | 观察 |
| --- | --- | --- |
| 注册并登录 | PASS | `/login` 填表后跳转 `/goals` |
| 新建目标 | PASS | 目标列表出现 `...Z85S` |
| 生成方案 | PASS | 方案页出现待审提示 |
| 确认并应用 | PASS | 提示已应用并跳转 `/tasks`；详情 1 阶段 / 3 任务 |
| 改任务状态 | PASS | 「定义目标与资料」`待办 → 进行中`，页面提示更新成功 |
| 新增执行记录 | PASS | 执行页出现一条记录 |
| 更正执行记录（U-10） | PASS（第二次复测） | 弹出「更正执行记录」，保存后行显示 `60` 分钟与 `ui probe corrected`，无错误 |
| 详情统计 `/stats` | PASS | `执行记录合计 60 分钟`、`来源版本 sv-5`、`逾期任务 0 项` |
| 日历 `/calendar` | PASS | `Asia/Shanghai`（来源：用户设置）、`今天 2026-11-04`、`即将到期阈值 3 天`、3 行周负载 |

- 第一次「更正」失败为自动化脚本直接赋值未触发 React `onChange`，服务端按 `422 NO_CHANGE` 拒绝；以正常输入事件复测通过。该失败不是产品缺陷。
- **仍未做人工浏览器点检**；本节记录的是自动化驱动的 UI 走查，不改变 `D-2026-11-04-01` 的「非 UI 联调」原结论。
- 生产/共享/未知环境不签。

## 7. 可观测性与安全响应头（2026-11-04，`D-2026-11-04-13` / `D-2026-11-04-15`）

**口径：只记录实际执行过的命令与输出；不接入第三方错误上报或指标存储，不落业务库。**

容器内全量测试：

```text
$ docker compose exec -T backend python -m pytest -q
79 passed, 1 warning in 10.93s
```

专项（10 条用例）：

```text
$ docker compose exec -T backend python -m pytest -q tests/api/test_observability.py
10 passed, 1 warning in 0.56s
```

真实 HTTP 探针（`docker compose restart backend` 之后）：

```text
GET /api/v1/health
  status=200
  X-Request-ID=95b3b16c-560d-456b-83ea-d9cc2fa77431
  X-Content-Type-Options=nosniff
  X-Frame-Options=DENY
  Cache-Control=no-store

GET /api/v1/nope
  404 {"error":{"code":"RESOURCE_NOT_FOUND","message":"Resource not found.","requestId":"d149e24b-e05a-4dc3-89b6-f449f24cce1e"}}
  （该 requestId 与同一响应的 X-Request-ID 相同）

GET /api/v1/diagnostics/errors
  200 {"capacity":50,"count":0,"items":[]}

GET /api/v1/diagnostics/metrics（restart 后第一次）
  200 {"startedAt":"2026-11-03T18:02:48.066Z","uptimeSeconds":4.4,"totalRequests":0,"statusCounts":{},"serverErrorCount":0,"averageDurationMs":0.0,"maxDurationMs":0.0}

GET /api/v1/health
GET /api/v1/diagnostics/metrics（同一进程，第二次）
  200 {"startedAt":"2026-11-03T18:02:48.066Z","uptimeSeconds":4.6,"totalRequests":2,"statusCounts":{"200":2},"serverErrorCount":0,"averageDurationMs":27.1,"maxDurationMs":34.2}
```

容器日志（单行 JSON，`path` 用路由模板）：

```text
{"ts": "2026-11-03T17:42:54.458Z", "level": "INFO", "logger": "app.main", "message": "http_request", "event": "http_request", "requestId": "95b3b16c-560d-456b-83ea-d9cc2fa77431", "method": "GET", "path": "/health", "statusCode": 200, "durationMs": 21.1}
{"ts": "2026-11-03T17:42:54.774Z", "level": "INFO", "logger": "app.main", "message": "http_request", "event": "http_request", "requestId": "d149e24b-e05a-4dc3-89b6-f449f24cce1e", "method": "GET", "path": "<unmatched>", "statusCode": 404, "durationMs": 33.7}
```

未覆盖 / 不当作通过：

| 项 | 状态 | 说明 |
| --- | --- | --- |
| 真实 500 探针 | `Not Verified` | 运行中的本机后端没有可触发未捕获异常的路由；500 信封与收件箱由 `tests/api/test_observability.py` 覆盖（临时注册 `/__boom`） |
| 外部日志聚合/APM | 不接 | 只用 stdout JSON 与进程内缓冲；用户后续若要接，需另行授权 |
| 指标百分位/持久化 | 不做 | 只有总数、状态码计数、5xx 与耗时和/最大值；百分位需要指标存储，明确不做（`D-2026-11-04-15`） |
| 生产/共享环境的诊断接口 | 不签 | `APP_ENV!=local` 一律 `404`；无目标环境与密钥管理方式 |

## 8. 审计查询与账号隔离（2026-11-04，`D-2026-11-04-16`）

**口径：只记录实际执行过的命令与输出；审计只读，不新增写入路径，不暴露内部自增 ID。**

新增只读 `GET /api/v1/goals/{goalId}/audits?since=&until=&entityType=&limit=`（本人该目标、新→旧、`since`/`until` 含边界、`entityType` 限 `GOAL/STAGE/TASK/EXECUTION_LOG`、`limit` 1–100）。

```text
$ docker compose exec -T backend python -m pytest -q tests/api/test_tasks_execution.py -k "goal_audits"
2 passed, 9 deselected, 1 warning in 1.22s
```

```text
$ docker compose exec -T backend python -m pytest -q
81 passed, 1 warning in 11.72s
```

```text
$ docker compose exec -T backend python -m pytest -q --cov=app --cov-report=term
TOTAL  2177 statements  199 missed  91% coverage
81 passed, 1 warning in 24.05s
```

用例断言要点：

| 用例 | 覆盖 |
| --- | --- |
| `test_goal_audits_list_confirmation_and_task_writes` | 确认写入的审计（`actor=CONFIRMATION`、带 `proposalId`/`confirmationId`、`sv-1 → sv-2`）与任务状态写入（`actor=USER`、`sv-2 → sv-3`、前后快照 `TODO → IN_PROGRESS`）；新→旧排序；`limit=1`；`entityType=TASK` 过滤；非法 `entityType` → `422 INVALID_ENTITY_TYPE` |
| `test_goal_audits_time_range_and_account_isolation` | `until` 早于创建 → 空列表；`since` → 命中；`since > until` → `422 INVALID_TIME_RANGE`；不存在目标 → `404` |

账号隔离（同一用例内第二账号）：

| 请求 | 结果 |
| --- | --- |
| `GET /goals/{id}`、`/stats`、`/calendar`、`/proposals`、`/audits` | 全部 `404 RESOURCE_NOT_FOUND` |
| `PATCH /tasks/{id}`（合法转换） | `404` |
| `POST /tasks/{id}/execution-logs` | `404` |
| 被拒写入后的目标版本 | 仍 `sv-2`，审计条数不变 |

未覆盖 / 不当作通过：

| 项 | 状态 | 说明 |
| --- | --- | --- |
| 前端审计历史页 | 未实现 | 本项只增加读取接口；页面不在 11-13 范围 |
| 审计分页游标 / 导出 | 不做 | 固定 `limit` 上限 100，未做游标（`D-2026-11-04-16`） |
| 人工浏览器 UI 点检 | 仍未做 | 闸 4 口径不变（`D-2026-11-04-01`） |

## 9. 备份与恢复演练（2026-11-04，本机开发库）

**口径：只做只读备份 + scratch 库恢复比对；不重命名、不覆盖、不删除开发库，不删卷。**

```text
$ docker compose exec -T db sh -lc 'pg_dump -U "$POSTGRES_USER" -Fc "$POSTGRES_DB" > /tmp/goalroute_restore_check.dump && ls -l /tmp/goalroute_restore_check.dump'
-rw-r--r-- 1 root root 115112 Nov  3 18:25 /tmp/goalroute_restore_check.dump

$ # 新建空库 goalroute_restore_check（已存在则先 DROP）
DROP DATABASE
NOTICE:  database "goalroute_restore_check" does not exist, skipping
CREATE DATABASE

$ docker compose exec -T db pg_restore -U postgres -d goalroute_restore_check --no-owner /tmp/goalroute_restore_check.dump
RESTORE_OK
```

逐表行数比对（`pg_tables` + `\gexec`，11 张 `public` 表；原始输出为 `表名|行数` 管分行，下表按列整理，数值未改）：

```text
table                    dev    restore
alembic_version            1        1
auth_sessions             25       25
confirmation_executions   14       14
execution_logs             1        1
goal_audits               45       45
goals                     15       15
planning_attempts         16       16
proposals                 16       16
stages                    10       10
tasks                     30       30
users                     14       14
```

`Compare-Object` 输出为空（无差异）。恢复库版本：`0004_execution_log_idempotency`（与 dev 一致）。

清理：

```text
DROP DATABASE            # goalroute_restore_check
$ docker compose exec -T db rm -f /tmp/goalroute_restore_check.dump
$ ... SELECT datname FROM pg_database WHERE datname LIKE 'goalroute%';
goalroute_dev            # 只剩开发库
```

未覆盖 / 不当作通过：

| 项 | 状态 | 说明 |
| --- | --- | --- |
| 恢复后应用可读 | 部分 | 仅验证结构与行数一致，未启动第二个后端指向恢复库做读写 |
| 生产库备份策略/异地存储 | 不签 | 缺目标环境（BLOCK） |
| 定时备份与保留期 | 不做 | 本轮为一次性手动演练 |

## 10. 规划器评测（Mock 基线，2026-11-04）

**口径：只有 mock / 确定性 planner 的结果，不当作真实模型质量。**

```text
$ docker compose exec -T backend python scripts/evaluate_planner.py
cases=3  structuralValidRate=1.0  casesPassingMinCreateTasks=3
fallbackCount=0  avgDurationMs=0.09  maxDurationMs=0.18  providerLabels=["mock"]
```

```text
$ docker compose exec -T backend python -m pytest -q tests/test_evaluate_planner.py
1 passed, 1 warning in 0.20s

$ docker compose exec -T backend python -m pytest -q
82 passed, 1 warning in 11.86s
```

完整报告（含逐用例明细与未做项）：[`docs/testing/planner-eval-2026-11-04.md`](../../planner-eval-2026-11-04.md)。


## 11. 接口与文档一致性（2026-11-04）

**口径**：只核对本机开发实现的运行时 OpenAPI 与 `docs/design/api-skeleton.md`，不宣称生产可用。

```text
$ docker compose restart backend
$ curl http://localhost:8000/openapi.json     # 24 paths / 31 operations
$ docker compose exec -T backend python -m pytest -q tests/api/test_openapi_contract.py
2 passed, 1 warning in 0.42s
$ docker compose exec -T backend python -m pytest -q
84 passed, 1 warning in 10.96s
```

核对结论：

| 项 | 结果 |
| --- | --- |
| 路由集合 | `(method, path)` 与 `api-skeleton.md` §14.1 完全一致，由测试等值断言锁定 |
| 错误码 | 汇总为 §14.2 一张表（含 `400/401/403/404/405/409/422/500/502/503/504` 与 `details.violations[].code`） |
| 文档保留但未注册的路径 | `GET /goals/{goalId}/tasks`、`GET /goals/{goalId}/stages`、`GET /tasks/{taskId}`、`PATCH /goals/{goalId}`；读取由 `GET /goals/{goalId}` 内嵌提供 |
| 过期文档句 | §12.1 与 §12.4 已修正并加修订注记 |
| 实测异常 | 首次实测缺 `GET /goals/{goalId}/audits`：uvicorn 未随源码重载；重启后一致。非代码缺失 |

未覆盖：人工 UI 点检、生产/共享环境验证（BLOCK）。
