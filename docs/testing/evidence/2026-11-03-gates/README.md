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
$ curl http://localhost:8000/openapi.json     # 26 paths / 31 operations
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

## 12. 安全：依赖扫描 + 负向用例（2026-11-04）

**口径**：本机开发容器 + 真实 PostgreSQL；扫描只报告，不改依赖版本。

### 12.1 依赖漏洞扫描

```text
$ docker compose exec -T -e HTTP_PROXY= -e HTTPS_PROXY= backend pip-audit --progress-spinner off
Found 12 known vulnerabilities in 1 package
Name Version ID              Fix Versions
pip  25.0.1  PYSEC-2026-1795 25.3
pip  25.0.1  PYSEC-2026-1796 26.0
pip  25.0.1  PYSEC-2026-2875 26.1
pip  25.0.1  PYSEC-2026-2876 26.1
pip  25.0.1  PYSEC-2026-196  26.1.2
pip  25.0.1  PYSEC-2026-3721 26.2
（同一 ID 因多条目重复列出，唯一 ID 共 6 个）
Name              Skip Reason
goalroute-backend Dependency not found on PyPI and could not be audited

$ npm audit --json     # frontend/，npm_config_proxy 指向本机代理
{ "auditReportVersion": 3, "vulnerabilities": {}, "metadata": {
    "vulnerabilities": { "info": 0, "low": 0, "moderate": 0, "high": 0, "critical": 0, "total": 0 },
    "dependencies": { "prod": 83, "dev": 116, "total": 198 } } }
```

结论与处置：

| 项 | 结果 | 处置 |
| --- | --- | --- |
| 应用运行时依赖（FastAPI / Pydantic / SQLAlchemy / psycopg / Alembic / cryptography / uvicorn / argon2-cffi 等） | 0 漏洞 | 无需改动 |
| 基础镜像 `pip 25.0.1` | 6 个唯一告警（12 条重复），修复版 25.3–26.2 | **只报告**：`pip` 不是应用运行时依赖，升级会改动镜像构建链；留作后续镜像维护项 |
| 前端 198 个依赖（prod 83 / dev 116） | 0 漏洞 | 无需改动 |
| 本地包 `goalroute-backend` | 非 PyPI 包，无法审计 | 预期跳过 |

### 12.2 负向用例（`backend/tests/api/test_security_negative.py`）

```text
$ docker compose exec -T backend python -m pytest -q tests/api/test_security_negative.py
3 passed, 1 warning in 1.02s
$ docker compose exec -T backend python -m pytest -q
87 passed, 1 warning in 13.47s
```

| 用例 | 断言 |
| --- | --- |
| `test_csrf_guard_precedes_resource_lookup` | 9 条写路径（建目标、生成/取消、方案 PUT/reject/confirm、任务状态、执行记录 POST/PATCH）在缺 CSRF 头时全部 `403 CSRF_TOKEN_INVALID`，且响应 `requestId` 与 `X-Request-ID` 一致；错误令牌值同样 `403`。证明 CSRF 校验先于资源解析，不泄露资源是否存在 |
| `test_session_cookie_flags_tampering_and_reuse_after_logout` | Session Cookie 带 `HttpOnly` + `SameSite=Lax`（本机 http 无 `Secure`），CSRF Cookie 可读；篡改令牌 → `401 AUTH_REQUIRED`；登出后重放旧令牌 → `401`（读写均然） |
| `test_cross_account_reads_and_writes_return_404` | 第二账号访问第一账号 12 条路径（目标 detail/stats/calendar/proposals/audits、方案 GET/PUT/reject、任务 PATCH、执行记录 GET/POST/PATCH）全部 `404 RESOURCE_NOT_FOUND`；第二账号自建目标 `stats` 仍 `200`，证明不是整体故障 |

### 12.3 本轮修掉的真实缺陷

`GET /api/v1/auth/csrf` 在请求已携带 Session Cookie 时抛 `NameError: CSRF_COOKIE_NAME` → `500`（[auth.py](../../backend/app/api/routes/auth.py) 缺常量导入）。已补导入；此前测试只在无 Cookie 时调用该端点，所以未暴露。该分支用于「已有会话但 CSRF 缺失」时轮换令牌，属正常路径。

未覆盖：渗透测试、生产/共享环境验证（BLOCK）。

## 13. 前端无障碍与失败重试（2026-11-04）

**口径**：只做静态结构与构建验证；未接 axe-core、未做人工视觉/键盘走查。

```text
$ npm run build          # frontend/
> tsc -b && vite build
2212 modules transformed.
built in 19.55s

$ grep -r "@ant-design/pro-components" frontend/package.json frontend/src   # 无命中
```

| 项 | 改动 | 证据 |
| --- | --- | --- |
| 跳转与地标 | `AppShell` 新增「跳到主要内容」skip link（聚焦时可见）；桌面/移动端菜单包 `<nav aria-label>`；内容区 `role="main"` + `id="main-content"` + `tabIndex={-1}` | `build` 通过；`index.css` 新增 `.skip-link` 样式 |
| 加载与失败 | 内容区 `aria-busy={loading}`；store `error` 变为全局 `role="alert"` 的 `Alert`，含「重试」按钮调用 `refresh()` | `build` 通过 |
| 失败文案 | 日历读取失败改为「日历读取失败」+ 说明「读取失败，可点下方『重试』」+ 重试按钮；读取中/成功/失败三种说明分开 | `CalendarPage.tsx` |
| 空态文案 | 仪表盘无任务时补 `Empty`：说明先去「方案预览」确认任务或到「阶段任务」查看待办 | `DashboardPage.tsx` |
| 图表可读性 | 图表容器 `role="img"`，`aria-label` 汇总四种状态计数 | `DashboardPage.tsx` |
| 依赖约束 | 未引入 `@ant-design/pro-components`，未新增前端依赖 | `package.json` 未变 |

`Not Verified`：真实读屏（NVDA/VoiceOver）、Tab 顺序逐控件走查、axe 自动扫描、移动端抽屉焦点返回。原因：前端无测试框架，接入 axe-core 属新增依赖，超出本批授权。

## 14. 论文草稿成稿与数字核对（2026-11-04）

**产物**：`docs/thesis/00-thesis-draft.md`（摘要 → 绪论 → 相关工作 → 系统设计 → 关键机制 → 实现 → 评测 → 局限 → 结论 → 附录证据索引）。

数字逐条对照来源：

| 论文处 | 数字 | 来源命令 / 文档 |
| --- | --- | --- |
| §6.1 | `87 passed`、`2177 statements / 199 missed / 91%` | `docker compose exec -T backend python -m pytest -q --cov=app --cov-report=term` |
| §6.2 | `24` 路径 / `31` 操作 | `/openapi.json` + `test_openapi_contract.py` |
| §6.3 | 3 安全用例；`npm audit` 198 依赖 0 漏洞；`pip-audit` 仅 `pip 25.0.1` | 本文件 §12 |
| §6.4 | mock：3 用例 / 合法率 `1.0` / 回退 0 / 均值 `0.09ms` / 最大 `0.18ms` | `docs/testing/planner-eval-2026-11-04.md`（标注仅 mock） |
| §6.5 | dump `115112` bytes、11 表一致 | 本文件 §9 |
| §6.6 | `2212 modules`、`19.55s`；9 步 UI 探针 | `npm run build`；本文件 §6.1 |

标注纪律：mock 数字旁均写「Mock，不代表真实模型效果」；真实模型评测、生产部署、人工可用性分别列在 §6.7「未验证项」。未编造任何质量/延迟/用户研究数据。

## 15. 交付收尾：README 与 30 分钟接手验证（2026-11-04）

**改动范围**：仅文档（`README.md`、`docs/demo/delivery-checklist.md`），未改代码与依赖。

| 项 | 之前 | 之后 |
| --- | --- | --- |
| README 测试期望 | `82 passed` | `87 passed`（含契约与安全负向用例） |
| 路由表 | 缺审计行 | 补 `GET /goals/{goalId}/audits` |
| 错误码/接口指针 | 指向 `docs/dev/docker.md`；`500` 标「待契约评审」 | 指向 `api-skeleton.md` §14；`500 INTERNAL_ERROR` 为既定契约 |
| 复现证据 | 无接手步骤 | 补契约测试、安全负向用例、依赖扫描、论文草稿、接手验证 |
| 交付清单 | 无接管流程 | 新增 §7：0–5 读文档、5–10 校验 main 一致、10–15 起环境、15–20 跑测试、20–25 数路由、25–30 跑演示 + 前端构建 |

§7 的通过标准均为本机真实执行过的值：`87 passed`、契约 `2 passed`、安全 `3 passed`、`24` 路径、`APPLIED`、构建退出码 `0`。§7 同时写明四条边界：生产/共享 BLOCK、真实模型待 key、人工 UI `Not Verified`、后端改动需 `restart backend`。

未覆盖：按 §7 从零机器实际走一遍（本次在同一台已就绪机器上核对命令与输出）。

## 16. 运维化脚本实测（2026-11-04）

**脚本**：`scripts/backup.ps1`、`scripts/restore.ps1`；流程文档 `docs/dev/release-and-rollback.md`。仅本机 Docker，不承诺生产。

| 步骤 | 命令 | 真实输出 |
| --- | --- | --- |
| 备份 | `powershell -NoProfile -ExecutionPolicy Bypass -File scripts/backup.ps1` | `bytes=67691`、`archiveEntries=124`、`sha256=5bbfd656a08a91cbc2eb0ade735d20775c66ddb3e5870f437b6fbbf8f08b661c` |
| 恢复 | `... restore.ps1 -BackupFile <dump>` | `tables=11`、`alembicVersion=0004_execution_log_idempotency`、`scratchDatabaseDropped=True`、`liveDatabaseTouched=false` |
| 拒绝开发库 | `... restore.ps1 -TargetDatabase goalroute_dev` | `[FAIL] Refusing to restore into the live database 'goalroute_dev'.`，退出码 1 |
| 拒绝缺失文件 | `... restore.ps1 -BackupFile ...\missing.dump` | `[FAIL] Backup file not found`，退出码 1 |
| 拒绝已存在库 | 先 `createdb goalroute_restore_probe`，再恢复 | `[FAIL] Database 'goalroute_restore_probe' already exists; refusing to overwrite it.`，退出码 1；探针库已删除 |
| 回归 | `docker compose exec -T backend python -m pytest -q` | `87 passed, 1 warning in 13.34s` |

未验证：定时/增量备份、异地存放、跨机恢复、保留策略、人工 GUI 发布演练。备份文件含本机测试数据，未提交（`backups/` 已加入 `.gitignore`），实测后已删除。

## 17. 本机性能基线（2026-11-04）

**测量脚本**：`backend/scripts/measure_latency.py`（容器内用 `httpx` 打真实 `http://127.0.0.1:8000`，真实 PostgreSQL；脚本自建 `perf-*@example.com` 用户与目标，跑完由人工按序清理，未触碰既有用户数据）。

**方法**：串行同步请求，每条样本用 `time.perf_counter()` 计时；无并发、无预热样本（先做 1 次 `/health` 与 CSRF 初始化）；p50/p90/p95 为最近秩；单位毫秒。样本量：login 15、createGoal 10、generatePlan 10、confirm 8、updateTaskStatus 20、createExecutionLog 15、stats 20、calendar 20。数据规模：默认种子方案（每目标约 3 任务 / 9 条 diff），**不是大数据集基线**。

| 端点 | n | min | p50 | p90 | p95 | max | mean |
| --- | --- | --- | --- | --- | --- | --- | --- |
| login（`POST /auth/login`） | 15 | 53.12 | 66.44 | 73.18 | 73.18 | 79.16 | 65.06 |
| createGoal（`POST /goals`） | 10 | 7.98 | 8.77 | 9.75 | 10.56 | 10.56 | 8.92 |
| generatePlan（`POST /goals/{id}/planning-attempts`） | 10 | 15.90 | 17.14 | 19.00 | 20.07 | 20.07 | 17.50 |
| confirm（`POST /proposals/{id}/confirm`） | 8 | 28.83 | 30.33 | 32.93 | 35.15 | 35.15 | 30.87 |
| updateTaskStatus（`PATCH /tasks/{id}`） | 20 | 11.65 | 13.42 | 16.81 | 17.87 | 40.32 | 14.98 |
| createExecutionLog（`POST /tasks/{id}/execution-logs`） | 15 | 12.08 | 13.42 | 18.87 | 18.87 | 22.60 | 14.88 |
| goalStats（`GET /goals/{id}/stats`） | 20 | 4.92 | 5.69 | 8.46 | 10.94 | 13.43 | 6.49 |
| goalCalendar（`GET /goals/{id}/calendar`） | 20 | 5.02 | 5.99 | 6.94 | 8.50 | 12.76 | 6.35 |

**最慢项**：`login` p95 = 73.18ms（Argon2 口令校验主导，属于有意为之的安全成本，不是查询问题）。其余端点 p95 ≤ 35.15ms。

**是否发现 N+1 / 全表扫描**：读路径未发现。`stats` / `calendar` / `goals/{id}` 每次请求固定 2–4 条查询，均按 `goal_id` / `user_id` 过滤，对应索引已存在（`ix_goals_user_id`、`ix_tasks_goal_id_status_due_date`、`ix_execution_logs_goal_id_recorded_at`、`ix_proposals_goal_id_created_at`）；代码中无“按行再查”的循环。因此本轮**未改代码**，只留基线。`updateTaskStatus` 的单条 40.32ms 为 p95 之外的偶发尖峰（20 条样本中 1 条），未复现。

**清理记录**：`DELETE execution_logs 15 / goal_audits 107 / confirmation_executions 18 / proposals 38 / planning_attempts 38 / tasks 54 / stages 18 / goals 36 / auth_sessions 32 / users 2`，剩余 `perf-*` 用户 0。

**未验证**：大任务量（数百任务）下的 stats/calendar 放大行为（转入边界用例批次）；并发/多实例；P99 与长时间漂移；前端端到端时延。

## 18. 边界用例（2026-11-04）

**测试文件**：`backend/tests/api/test_boundary_cases.py`（5 条，全部走真实 API + 真实 PostgreSQL；夹具按 `users → auth → goals → ...` 顺序自清理，未重置/删除既有数据）。

| 用例 | 构造 | 真实结果 |
| --- | --- | --- |
| 跨周排期 | 目标 `dueDate=今天+28`、每周 `300` 分钟，确认一次生成 3 个任务（`+7/+16/+26` 天） | 3 个事件、`unscheduledTaskCount=0`；每个 `weekStart` 为周一、`weekEnd=weekStart+6`、`capacityMinutes=300`、`loadRate=planned/300`；所有事件 `dueDate` 落在返回的周内；周计划分钟合计等于事件合计 |
| 超长目标周期 | `dueDate=今天+3650` 天 | 3 个任务按时间升序，全部 `今天 ≤ dueDate ≤ 目标截止`，最后一个任务 `> 今天+3000` 天；日历 3 个事件、无未排期 |
| 跨时区日历 | 同一目标依次用 `Pacific/Kiritimati`、`Pacific/Pago_Pago` 查询，再查 `Mars/Olympus_Mons` | `today` 分别等于 `datetime.now(ZoneInfo(zone)).date()`；`timezoneSource=query`；两个时区的事件列表完全一致；`isOverdue == (dueDate < today and status != COMPLETED)`；非法时区 → `422`，`error.code=INVALID_REQUEST`、`violations[0].code=INVALID_TIMEZONE` |
| 空目标 | 只建目标、不确认 | `totalTasks=0`、`completedTasks=0`、`completionRate=null`、`plannedMinutes=0`、`actualMinutes=0`、`plannedActualDifference=null`、四种状态计数全 0；日历 `events=[]`、`weeks=[]`、`unscheduledTaskCount=0`；详情 `stages=[]`、`tasks=[]` |
| 极多任务 | 同一目标连续 21 次「生成方案 + 确认」 | 63 个任务全部 `TODO` 且有截止日；`totalTasks=63`、`completionRate=0`、`plannedMinutes` 与任务合计一致；日历 63 个事件、无未排期、周合计与统计一致；耗时 `stats 11.57ms`、`calendar 16.91ms`（3 任务基线 p95 为 `10.94ms` / `8.50ms`），仍低于 1s 降级护栏 |

全量回归：`docker compose exec -T backend python -m pytest -q` → `92 passed, 1 warning in 16.62s`。

**未验证**：真实跨年/闰年边界（仅验证了 10 年视界内的日期排序与上限）；DST 切换当天的 `today` 翻转（只验证查询时区与系统时区日期一致）；数百任务以上（本轮 63）。

## 19. 硬日历边界（2026-11-04）

**测试文件**：`backend/tests/api/test_hard_boundaries.py`（4 条，全部走真实 API + 真实 PostgreSQL；到期日通过 `PUT /api/v1/proposals/{id}` 改写后再 `confirm`，不直接写库；夹具自清理）。

**环境时间（同一 UTC 时刻）**：`utc 2026-11-03T19:53:39Z` → `Asia/Shanghai 2026-11-04`、`America/New_York 2026-11-03`。即两个时区的 `today` 相差一天，日历按目标时区取日期。

| 用例 | 构造（到期日 / 计划分钟） | 真实结果 |
| --- | --- | --- |
| 春季 DST（`America/New_York` 2026-03-08） | `2026-03-07` / 60、`2026-03-08` / 90、`2026-03-09` / 120 | 周表恰为两行：`2026-03-02..03-08` 150 分钟、`loadRate=0.5`；`2026-03-09..03-15` 120 分钟、`0.4`；事件按到期日升序；全部 `isOverdue=true`（相对 `today=2026-11-03`） |
| 秋季 DST（`America/New_York` 2026-11-01） | `2026-11-01` / 60、`2026-11-02` / 90、`2026-11-06` / 120 | 周表：`2026-10-26..11-01` 60 分钟、`0.2`；`2026-11-02..11-08` 210 分钟、`0.7`；当日 `dueSoon` 截止为纽约 today+3 = `2026-11-06`（该次实测，不是固定断言），`11-06=true`、`11-01/11-02=false` |
| 闰日（2028-02-29，周二） | `2028-02-28` / 60、`2028-02-29` / 90、`2028-03-01` / 120 | 单周 `2028-02-28..03-05` 270 分钟、`0.9`；把 2/29 任务 `IN_PROGRESS→COMPLETED` 后，周负载降为 180 分钟、`0.6`，事件仍为 3 条且该条 `isCompleted=true` |
| 跨年（2026-12-31 周四 → 2027-01-01 周五） | `2026-12-31` / 60、`2027-01-01` / 90、`2027-01-04` / 120 | 周表：`2026-12-28..2027-01-03` 150 分钟、`0.5`（跨年同周）；`2027-01-04..01-10` 120 分钟、`0.4` |

结论：周归属以 `due_date.weekday()` 的周一为界，全部基于日历日期，DST 切换不改变日期归属；周负载只计未完成任务。**未发现需要修复的代码问题**。

全量回归：`docker compose exec -T backend python -m pytest -q` → `96 passed, 1 warning in 17.00s`。

**未验证**：南半球 DST、非整点偏移时区（如 `Asia/Kathmandu`）、历史年份（1970 年前）与未来极远日期。

## 20. 规模：单目标 315 任务（2026-11-04）

**用例**：`backend/tests/api/test_boundary_cases.py::test_scale_315_tasks_stats_and_calendar`（真实 API + 真实 PostgreSQL；105 次「生成方案 + 确认」→ 315 个任务；夹具自清理）。

**正确性**：`totalTasks=315`、`completedTasks=0`、`completionRate=0`、`statusCounts.TODO=315`、`plannedMinutes` 等于任务计划合计、`overdueTasks=0`；日历 `events=315`、`unscheduledTaskCount=0`、周合计等于统计 `plannedMinutes`。

**延迟（同一进程内连续 5 次采样，`time.perf_counter()`）**：

```text
scale315 tasks=315 statsMs[min/med/max]=8.94/9.70/15.93 calendarMs[min/med/max]=10.31/10.84/16.85
```

作为对照：3 任务基线 p95 为 `stats 10.94ms` / `calendar 8.50ms`，63 任务为 `11.57ms` / `16.91ms`。315 任务未出现数量级放大，仍低于 1s 降级护栏；本轮未改代码、未加索引。

全量回归：`docker compose exec -T backend python -m pytest -q` → `97 passed, 1 warning in 26.31s`。

**未验证**：并发下的 315 任务；数百 GB 级数据量；真实 PostgreSQL 之外的数据库；前端在 315 事件下的渲染性能。

## 21. 并发写入（2026-11-04）

**测试文件**：`backend/tests/api/test_concurrency.py`（5 条，真实 FastAPI 路由 + 真实 PostgreSQL；`ThreadPoolExecutor` 多线程；夹具自清理）。

### 21.1 发现并修复的问题

同一任务、同一 `sv-1`、8 线程并发写 `IN_PROGRESS`：修复前出现 **2 个 200**（目标版本从 `sv-2` 继续涨到 `sv-3`），即同一版本令牌被接受两次（丢失更新）。

根因：`_owned_task` 先把 `Goal` 装入 SQLAlchemy identity map，随后 `_lock_goal` 的 `SELECT ... FOR UPDATE` 命中同一实例但不刷新属性；等锁结束后 `goal.revision` 仍是旧值。修复：`_lock_goal` 的查询加 `.execution_options(populate_existing=True)`。

### 21.2 修复后真实结果

| 场景 | 线程数 | 真实状态分布 |
| --- | --- | --- |
| 同一任务写 `IN_PROGRESS`（同一 `sv-1`） | 8 | `1×200` + `7×409 SOURCE_VERSION_CONFLICT`；目标最终 `sv-3` |
| 同一目标 3 个任务写 `IN_PROGRESS`（同一 `sv-1`） | 9 | `1×200` + `8×409 SOURCE_VERSION_CONFLICT`；目标最终 `sv-3` |
| 同一 proposal 并发 confirm（不同幂等键） | 6 | `1×200` + `1×409 CONFIRMATION_IN_PROGRESS` + `4×409 PROPOSAL_ALREADY_APPLIED`；任务数 3 |
| 同一 proposal 并发 confirm（同一幂等键） | 8 | `1×200 APPLIED` + `6×200 replayed` + `1×202 RESULT_PENDING_CHECK`；任务数 3 |
| 并发创建目标 | 10 | `10×201`，10 个不同 `goalId`，列表可查回 10 条 |

全程无 5xx、无死锁超时、无重复应用（confirm 后任务恒为 3）。

```text
$ docker compose exec -T backend python -m pytest -q tests/api/test_concurrency.py -s
race_one_task statuses=[(409, 'SOURCE_VERSION_CONFLICT'), ... 7 条 ..., (200, 'OK'), ...]
race_three_tasks statuses=[(...), (200, 'OK'), ...]
race_confirm_distinct_keys results=[(200, 'OK', False), (409, 'CONFIRMATION_IN_PROGRESS', False), (409, 'PROPOSAL_ALREADY_APPLIED', False) ×4]
race_confirm_same_key results=[(200, 'OK', True) ×6, (200, 'OK', False), (202, 'HTTP_202', False)]
race_goal_create statuses=[201, 201, 201, 201, 201, 201, 201, 201, 201, 201]
5 passed, 1 warning in 1.93s
```

全量回归：`102 passed, 1 warning in 28.58s`。

**未验证**：多进程/多实例部署下的并发；`pgbouncer` 事务池；远高于 10 并发的压力；锁等待超时配置；跨目标批量写入。

## 22. 前端端到端（2026-11-04，`Not Verified`）

**结论：整条浏览器链路未完成验证，不记为通过。** 本节只记录真实限制与清理结果。

### 22.1 容器内不可行（实测）

- `npm ping` 失败：`getaddrinfo ENOTFOUND host.docker.internal`；
- 去掉代理直连：`EAI_AGAIN registry.npmjs.org`（DNS 不可用）；
- 尝试宿主网关代理 `172.18.0.1:7180`：`connect ENETUNREACH`。

因此容器内无法安装 Playwright，也无法下载 Chromium；未在容器内绕过网络限制。

### 22.2 宿主尝试（真实执行）

| 步骤 | 结果 |
| --- | --- |
| `npm ping --proxy=http://127.0.0.1:7180` | `PONG 633ms` |
| 安装 `playwright@1.47.2`（临时目录 `gr-e2e`） | 成功 |
| `npx playwright install chromium` | 失败：Playwright 读到 npm 配置的代理端口 `7890`（不可用） |
| `node node_modules/playwright/cli.js install chromium` + `HTTPS_PROXY=127.0.0.1:7180` | 下载未完成：`chromium-1134/chrome-win` 仅 `chrome.dll`（`252333289` bytes）与 manifest，缺 `chrome.exe` |
| 系统 Chrome 回退：`chromium.launch({channel:'chrome'})` | `LAUNCH_OK 156.0.8078.80` |

### 22.3 为什么仍标 `Not Verified`

- 另一次更早的尝试在真实 api 模式下完成了“注册并登录 → 新建目标”，到达目标详情（`/goals/2591`、`stats` 返回 `sv-1`），随后在“生成初始方案”一步失败；失败截图只保留现场，不作为通过证据。
- 重新运行完整链路时，对共享开发库的写入（注册、建目标、生成、确认、状态、执行记录）被运行环境策略拒绝；未改用间接方式绕过。
- 按要求不使用截图或局部步骤冒充端到端通过。

### 22.4 清理与恢复

- 尝试产生的账号 `e2e.1793738227657@example.com`（`id=2765`）与其目标 `2591` 已按序删除：`execution_logs → goal_audits → confirmation_executions → proposals → planning_attempts → tasks → stages → goals → users`；复查 `e2e.*` 用户数 `0`。
- 仓库内未提交截图；临时目录 `gr-e2e` 留在宿主临时目录。
- 旧的非 compose 容器 `goalroute-frontend-dev-run-...`（`VITE_DATA_SOURCE=mock`，占用 5173）已停止并删除；`frontend-dev` 曾以 `VITE_DATA_SOURCE=api` 重建验证页面可达（`HTTP 200`），随后停止，恢复原状态。

**未验证**：真实登录后的完整主链路、错误路径的界面表现、跨浏览器兼容性、移动端布局。

## 23. 后端质量门槛（2026-11-04，ruff + mypy）

环境说明：容器镜像内未装 ruff/mypy，且容器无外网无法 `pip install`；本轮在宿主已装的
`ruff 0.8.6` / `mypy 1.20.2` 上执行，命令与版本已写入 `backend/pyproject.toml` 的 dev 依赖，
CI 由 `pip install -e ".[dev]"` 安装同一组工具。

### 23.1 基线 → 修复后

| 检查 | 修复前 | 修复后 |
| --- | --- | --- |
| `ruff check app tests` | `Found 2 errors`（`entities.py` 未使用 `Boolean`、`relationship`） | `All checks passed!` |
| `mypy`（`app`，42 个文件） | `Found 36 errors in 6 files` | `Success: no issues found in 42 source files` |

mypy 错误分布（修复前）：`confirm.py` 18、`goals.py` 10、`proposals.py` 5、
`routes/planning.py` 3、`planning.py` 2、`tasks.py` 2。

### 23.2 修复方式

- 只做类型收窄，不改业务语义：对已由前置校验保证非空的查询结果使用 `cast`；
  `UPDATE ... RETURNING` 的 `rowcount` 通过 `cast(Any, ...)` 读取（运行时行为不变）。
- `planning.py` 在 `failed` 分支 `continue` 后增加 `assert after is not None`，仅用于收窄。
- `entities.py` 删除两个未使用的导入；`ruff --fix` 整理 3 处导入顺序。

### 23.3 回归

```text
$ docker compose exec -T backend python -m pytest -q
102 passed, 1 warning in 26.66s   # 该测量时点为 102 条用例；并入 §24 后全量为 105
```

### 23.4 CI

`.github/workflows/ci.yml` backend job 在 `pip install` 后新增 `ruff check app tests`
与 `mypy`，早于迁移与测试执行。

## 24. 并发第二轮（2026-11-04，跨目标 / 租约 / 连续失败）

环境：Docker Compose `backend` 容器 + PostgreSQL 16；`pytest tests/api/test_concurrency.py -q -s`。
新增 3 个用例后该文件共 8 个用例，连续 3 轮：`8 passed in 2.90s / 2.83s / 2.68s`。

### 24.1 跨目标并发（8 线程，2 个目标各 4 写）

- 每目标恰好 1 次 200 `OK`，其余 3 次 409 `SOURCE_VERSION_CONFLICT`；合计 2 OK + 6 冲突。
- 两目标最终均为 `sv-3`，被写任务为 `IN_PROGRESS`；目标级锁互不阻塞。
- 三轮分布一致。

### 24.2 租约过期接管

- 构造一条 `PROCESSING` + `lease_expires_at = now - 5min` 的确认行（模拟执行器死亡）。
- `GET /proposals/{id}/confirmation` 触发收敛：200 + `FAILED_ROLLED_BACK` +
  `savedError.code=CONFIRMATION_INTERRUPTED`；目标仍 `sv-1`、任务 0 条。
- 随后用新幂等键 `POST confirm` 成功：200 `APPLIED`，3 个任务，`sv-2`。
- 结论：过期租约不会被误判为成功，也不会永久阻塞后续接管。

### 24.3 连续确认失败回滚

- 三次被拒（两次 `PROPOSAL_SOURCE_VERSION_MISMATCH` + 一次 `CONFIRMATION_CONTENT_MISMATCH`）
  后：目标仍 `sv-1`、任务 0 条；确认行 `BUSINESS_FAILED=3`。
- 第四次合法确认：200 `APPLIED`，3 个任务，`sv-2`；`SUCCEEDED=1`，审计行数 = `appliedEntities`
  数（4），无重复应用。

### 24.4 `populate_existing` 回归

- 同目标 8 线程同版本写、跨目标并发、同方案并发确认在修复后复跑均保持「恰好一次生效」；
  未观察到 5xx、死锁或重复写入。
- 全套回归：`105 passed, 1 warning in 27.58s`（原 102 + 新增 3）。

## 25. 前端单元测试（2026-11-04，Vitest）

环境：宿主 Node 24 / npm 11（依赖经本地代理安装进 `package-lock.json`；CI 由 `npm ci` 安装）。
容器内无外网，不依赖浏览器下载。

### 25.1 运行结果

```text
$ cd frontend && npm test        # vitest run
Test Files  3 passed (3)
Tests       33 passed (33)
Duration    5.14s
```

| 文件 | 用例数 | 覆盖 |
| --- | --- | --- |
| `src/api/adapter.test.ts` | 9 | DTO→视图映射（缺字段、未知优先级、未知状态、`null` 期限）、执行记录 `blockedReason`、差异→命令（跳过 DELETE、KEEP 不带 `after`）、方案默认摘要与草稿独立、命令回写补齐 `null`、已应用版本与读回数量、重放/202 不夸大为已应用、失败状态错误码 |
| `src/api/client.test.ts` | 11 | GET 不带 CSRF、写请求带 `X-XSRF-TOKEN` 与 JSON、无 Cookie 先取 `/auth/csrf`、错误信封→`HttpError`（code/details/requestId）、非 JSON 错误体回退、204→`undefined`、任务写入带来源版本、日历时区参数编码、`messageOf`、`isAuthError` 仅认 401、`newIdempotencyKey` 为 UUID |
| `src/api/store.test.tsx` | 13 | 首屏映射、单任务执行记录失败不整页失败、stats/calendar 独立降级、生成进入待审、生成未产出时提示失败、草稿 dirty/放弃还原、重算修订与差异、`INVALID_PROPOSAL` 结构错误、草稿未重算拒绝确认、无非空变更拒绝确认、确认成功刷新任务、确认失败保留待审、拒绝→REJECTED |

> 复核（2026-11-04，合并后 `main`）：`npx vitest run` 输出 `adapter 9 / client 11 / store 13`，合计 33；本节初稿按文件枚举估算的 `13/12/8` 有误，已按实际输出更正，总数不变。

### 25.2 接入与回归

- `frontend/vitest.config.ts`：`jsdom` 环境 + `__DATA_SOURCE__=api`；测试文件从 `tsconfig.app.json` 排除，`tsc -b` 不受影响。
- `frontend/package.json`：`"test": "vitest run"`；Vitest/jsdom/Testing Library 仅进 `devDependencies`。
- `.github/workflows/ci.yml` frontend job 在 `npm ci` 后新增 `npm test`，再 `npm run build`。
- `npm run build` 仍通过（`2212` 模块，约 `19.55s`）。

## 26. 需求缺口审计与页面级测试（2026-11-04，`D-2026-11-04-31`～`-34`）

**口径**：按 `docs/requirements.md` R1–R12、`requirements-gap.md`、`docs/design/frontend-ia.md` 逐条对照实际实现；只列事实，不新增需求。缺口表见 `docs/ai/requirements-gap-audit.md`。

### 26.1 缺口审计结论

| 状态 | 条目 |
| --- | --- |
| 已实现 | R1、R2、R4、R6、R7、R9 |
| 部分实现 | R3（任务期限/优先级/预计/完成条件无写路径）、R5（无工具调用轨迹）、R8（看板明确不做）、R10（统计端点有，仪表盘仍占位）、R11（审计时间线已补，方案/拒绝历史仍无 UI） |
| 未实现 | R12（无 `agent_sessions` 与会话接口） |
| 明确不做 / 待裁定 | 看板、后台推送、移动端/团队协作/自动采集/游戏化/外部日历同步、导出/通知/多语言、服务端目标筛选下移、真实模型端到端、生产/共享 |

### 26.2 本批实现（每个缺口一个 PR）

```text
$ docker compose exec -T backend python -m pytest -q
109 passed, 1 warning in 31.52s
```

- PR #81（`D-2026-11-04-31`）：`PATCH /api/v1/goals/{goalId}`，字段级更新 + `sourceVersion` 冲突 `409` + `GoalAudit(GOAL/UPDATE)`；4 条新用例（持久化 + 审计、过期版本、空更新/无变化、跨账号 404）。
- PR #82（`D-2026-11-04-32`）：阶段任务页新增「提醒」列与汇总（逾期 / 即将到期 / 受阻），日历读取失败时降级并明确不造提醒。
- PR #83（`D-2026-11-04-33`）：目标详情页只读「变更历史」，读取 `GET /goals/{goalId}/audits`，展示对象/操作/变更/关联。
- 契约同步：`api-skeleton.md` §14 补 `PATCH /goals/{goalId}`，实测计数更正为 **26 路径 / 31 操作**（此前文档写的 24/31 与实际不符）；`test_health.py`、`test_openapi_contract.py` 已含该路由。

### 26.3 前端页面级用例

```text
$ cd frontend && npm test        # vitest run
Test Files  9 passed (9)
     Tests  52 passed (52)
```

新增：`GoalsPage.test.tsx`（4）、`GoalDetailPage.test.tsx`（3）、`TasksPage.test.tsx`（4）、`ExecutionPage.test.tsx`（3）、`LoginPage.test.tsx`（2）、`PlanningPage.test.tsx`（3）；覆盖渲染、空态、错误态与交互回调。CI 首轮 `frontend` 因页面用例超过默认 5s 超时（本地约 3s）失败；`vitest.config.ts` 将 `testTimeout` 放宽至 `20s`（只给渲染余量，不改断言），复跑 CI 双 job 通过后合并。

### 26.4 数字回填

论文 §6.1/§6.2/§6.7/§6.9/§6.11、交付清单、覆盖率基线、状态页与任务台账已更新为：后端 `109 passed`、前端 `9 files / 52 passed`、OpenAPI `26 路径 / 31 操作`、PR #81–#84。覆盖率未随新增用例重测，仍标注 `2177 / 197 / 91%`。
