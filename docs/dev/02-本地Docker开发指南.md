# 本地开发环境（Docker）

> 生效：2026-11-03。基线：PostgreSQL 16 + Python 3.12 + Node 22，全部在容器内运行。
> 依据：`docs/ai/DECISIONS.md` 的 `D-2026-11-03-10`（本机开发四闸）与 `D-2026-11-03-12`（统一走 Docker）。
> 本机不安装 Python/Node/PostgreSQL 运行时；缺工具就在镜像里补。

## 0. 编排档位（单机生产形态）

`docker-compose.yml` 按 profile 分层。**默认 `docker compose up -d` 只起 core**（`db` + `backend` + `frontend-app`），其余档位按需叠加，避免拖慢 11-13 演示。

| profile | 服务 | 宿主端口 | 说明 |
| --- | --- | --- | --- |
| （默认 core） | `db` `backend` `frontend-app` | 5432 / 8000 / 8080 | `frontend-app` 是 nginx 托管的静态站点，读取 `frontend/dist`（先用下面的 `frontend` profile 构建一次） |
| `cache` | `redis` | 6379 | AOF + `allkeys-lru`，128 MB 上限 |
| `edge` | `edge` | 8443 (https) / 8081 (http→301) | nginx 反代 + 自签 TLS；需先跑 `scripts/windows/gen-infra-secrets.ps1` |
| `observability` | prometheus / grafana / loki / promtail / 导出器 | 9090 / 3000 / 3100 | 见 §0.1，单机轻量版 |
| `frontend` | `frontend` | — | 原有一次性构建容器，命令不变 |
| `frontend-dev` | `frontend-dev` | 5173 | 原有 Vite dev server，命令不变 |
| `test` | `db-test` `backend-test` | — | opt-in 测试档：tmpfs 数据库 + 跑完即退的 pytest；**清理必须按容器名删**，见下文 |

常用起停：

```powershell
docker compose up -d                              # 只起 core
docker compose --profile cache --profile edge up -d
docker compose --profile cache --profile edge --profile observability up -d
docker compose ps                                  # 看档位实际状态
docker compose --profile edge logs -f edge
docker compose down                                # 停容器，保留卷
```

`test` profile 是一次性隔离测试，不参与默认起停。启动与清理必须成对，且**不要使用 `docker compose down` 清理**——compose 项目名固定 `goalroute`，带 profile 的 down 会移除核心 db：

```powershell
docker compose --profile test up --no-build --abort-on-container-exit --exit-code-from backend-test backend-test
docker rm -f goalroute-db-test goalroute-backend-test
```

后端 Dockerfile 有多个 target：默认（不传 `--target`）是最后的 `dev`，保持 compose bind mount 与容器内 pytest 行为不变；交付镜像用 `runtime`，非 root、不含 tests/dev tools，并已在 scratch 库上验证 `/api/v1/ready` 200：

```powershell
docker build --target runtime -t goalroute-backend:runtime ./backend
docker run --rm goalroute-backend:runtime python -c "import app.main; print('runtime import ok')"
```

首次使用 `edge` 前生成自签证书（写入 gitignore 目录，不提交）：

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/windows/gen-infra-secrets.ps1
docker compose --profile edge up -d
```

单机基线约束（全部已落在 compose 内）：

- 所有常驻服务 `restart: unless-stopped`、带健康检查；
- `mem_limit` 控制内存：db/backend 512 MB，redis 256 MB，nginx 128 MB；
- 日志统一 `json-file`，单文件 10 MB、保留 3 个（`docker compose logs` 仍可直接读）；
- 不开多副本、不做多后端负载均衡、不引入 K8s；单机磁盘故障无法自愈（见运维手册）。
- **单 worker 是明确选择**：`backend` 以单进程启动，因此进程内指标与内存缓存都是准确的；1～5 人演示容量余量充足（见 `docs/testing/perf/2026-11-答辩性能基线.md`）。

镜像离线说明：`postgres:16`、`python:3.12-slim`、`node:22-slim`、`nginx:1.27-alpine`、`redis:7-alpine` 及可观测性镜像需在联网环境执行一次 `docker pull` / `docker build`；运行期不再访问外网。

## 0.1 可观测性（单机轻量版）

```powershell
docker compose --profile cache --profile observability up -d
# Prometheus  http://localhost:9090   Grafana http://localhost:3000（admin / .env 中的 GRAFANA_ADMIN_PASSWORD）
# Loki        http://localhost:3100   backend-metrics http://localhost:9200/metrics
```

| 组件 | 作用 | 保留/上限 |
| --- | --- | --- |
| Prometheus | 抓取 `backend-metrics`、postgres-exporter、redis-exporter | 7 天 / 1 GB，先到者生效 |
| Grafana | 预置看板 `GoalRoute 单机运行看板`（请求量、p95、5xx、DB 连接、缓存命中、后端 uptime） | 数据卷 |
| Loki + Promtail | 采集 compose 容器日志（经 docker.sock），供看板算 p95 / 5xx | 7 天（168h） |
| backend-metrics | 把 `/api/v1/diagnostics/metrics` JSON 转 Prometheus 文本，避免改后端 | 无持久化 |

查询示例（真实返回，2026-11-04 本机）：

```powershell
curl.exe -s "http://localhost:9090/api/v1/query?query=sum(pg_stat_activity_count%7Bdatname%3D%22goalroute_dev%22%7D)"
# {"status":"success",... "value":[...,"3"]}   ← 单 worker × pool_size 2（稳态 2~3）

curl.exe -sG "http://localhost:3100/loki/api/v1/query" --data-urlencode 'query=max(quantile_over_time(0.95, {compose_service="edge"} | logfmt | unwrap request_time [5m]))'
# p95 = 0.042 s（edge 逐请求日志样本）
```

告警规则在 `infra/prometheus/alerts.yml`（`http://localhost:9090/alerts` 查看）：

- `BackendMetricsDown`：指标桥 1 分钟不可达；
- `HighServerErrorRate`：5xx 速率 > 0.5 req/s 持续 5 分钟；
- `PostgresConnectionsHigh`：连接数 > 80；
- `RedisDown`：缓存档位不可达。

日志轮转：所有容器 `json-file`，单文件 10 MB、最多 3 个；Loki 只保留 7 天，单机磁盘不会无限增长。

限制（如实标注）：后端为单 worker，`/api/v1/diagnostics/metrics` 的进程内计数与全进程一致；指标桥每 10s 轮询一次，瞬时值最多滞后一个周期。请求量、p95、5xx 三个核心指标来自 edge 的逐请求日志，不依赖后端进程计数。

## 0.2 边缘与安全（edge profile）

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/windows/gen-infra-secrets.ps1
docker compose --profile edge up -d
```

已生效的边界策略：

| 项 | 配置 | 验收 |
| --- | --- | --- |
| TLS | 自签 RSA 2048，`CN=localhost, O=GoalRoute`，365 天；TLSv1.2/1.3 | `curl -k https://localhost:8443/healthz` → 200 |
| 跳转 | 80 → 301 | `curl -s -o NUL -w "%{http_code} %{redirect_url}" http://localhost:8081/` → `301 https://localhost:8443/` |
| 限流 | `/api/` 10 r/s，burst 20，超出 429 | 并发 40 请求出现 `429 Too Many Requests` |
| 请求体 | `client_max_body_size 2m` | 3 MB 请求体 → `413` |
| 响应头 | HSTS / nosniff / DENY / no-referrer / CSP；API 侧隐藏后端重复副本 | `curl -skI https://localhost:8443/` |
| Cookie | 会话 `HttpOnly; Secure; SameSite=lax`；CSRF `Secure; SameSite=lax`（保持 JS 可读） | 注册响应 `Set-Cookie` |
| 上游抖动 | `resolver 127.0.0.11 valid=10s` + 变量 upstream | 重建 backend 后 API 仍 200/401，不再 502 |
| 健康探针 | 每个常驻服务 healthcheck | `docker compose ps` 全 healthy |

CORS：生产同源（edge 同时提供 UI 与 `/api/`），不需要放开跨域；后端 `CORS_ORIGINS` 仅保留 dev 的 `http://localhost:5173` 与 `https://localhost:8443`。若要对接外部前端，在 `.env` 增加对应 origin，不要用 `*`。

证书换正式：见 `docs/dev/03-运维手册.md`「证书轮换」。自签证书仅用于本机/内网演示，浏览器首次访问需手动信任。

## 0.3 备份与恢复（单机）

```powershell
# 手动备份（默认保留最新 7 份）
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/windows/backup-db.ps1

# 注册每日 02:30 自动备份（当前用户计划任务，无需管理员）
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/windows/register-backup-task.ps1

# 恢复演练：还原到临时库、核对表数与 Alembic 版本、自动删临时库
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/windows/restore-drill.ps1
```

机制：

- `pg_dump -Fc` 在 `goalroute-db` 容器内执行，`docker cp` 到 `infra/backup/out/`（gitignore），避免 PowerShell 改写二进制；
- 文件名带 UTC 时间戳，绝不覆盖已有文件；每个 dump 配 `.sha256`；
- 默认保留 7 份，超出按时间删最旧（演练时用 `-Keep 2` 验证：连续 3 次后剩 2 份）；
- 磁盘剩余低于 1 GB 或 db 容器未运行时直接失败，不产生半截文件；
- 计划任务：`GoalRouteBackup`，Next Run 2026/11/5 02:30，Status Ready。

实测恢复演练（2026-11-04，当时 latest revision 为 `0004_execution_log_idempotency`、业务表 11 张；后续迁移加入后表数与版本随之上移）：

```
sha256 ok: D62A2B27...E35575D3
source tables=11 version=0004_execution_log_idempotency
restored tables=11 version=0004_execution_log_idempotency
RTO=3.79 s  (create db -> restore -> verified queryable)
[ok] restore drill passed; drill database dropped; source untouched.
```

边界（如实）：备份与数据库在同一台机器同一块磁盘，**磁盘故障无法自愈**。异地/离线副本需另准备存储（对象存储或另一台主机），当前未实现；替换步骤见 `docs/dev/03-运维手册.md`「异地备份接入」。

### 替换点（本期不做，需要时从这里接）

- **对象存储**：本期文件落本地卷（`./data`）。若要换成 S3/MinIO，替换 `backend/app/core/storage` 的适配层实现即可，编排上加一个 `storage` profile；当前没有该适配层，不要假设已存在。
- **异步任务**：本期所有长任务同步执行，编排中没有 `worker` 档位。若以后要拆，先补决策记录（队列协议、租约、失败重试），再从 core 里拆出独立进程。

## 1. 前置

- Docker Desktop 已安装并启动。
- 只在本机开发使用；生产/共享环境仍按闸门规则处理。

检查：

```powershell
docker version          # Client 与 Server 两段都要有
docker compose version
docker ps
```

`docker version` 只有 Client 段、报 `dockerDesktopLinuxEngine` 连接失败，说明 Docker Desktop 未启动或未就绪，先在开始菜单启动并等到鲸鱼图标变绿。

## 2. 首次准备

```powershell
Copy-Item .env.example .env    # 已存在则跳过
```

在 `.env` 中填入真实值：

| 变量 | 用途 |
| --- | --- |
| `POSTGRES_PASSWORD` | db 与 backend 容器共用；**只写在本机 `.env`**，该文件已被 `.gitignore` 忽略 |
| `POSTGRES_HOST_PORT` | 宿主端口。5432 被占用时改成 5433 |

`.env.example` 只有占位符。任何提交、PR、日志、文档都不得出现明文口令。

## 3. 起数据库

```powershell
docker compose up -d db
docker compose ps
docker inspect --format '{{.State.Health.Status}}' goalroute-db
```

期望 `healthy`。数据保存在命名卷 `goalroute_postgres_data`，`docker compose down` 不会丢；要清空才用 `docker compose down -v`。

## 4. 迁移

迁移前先确认库为空或已备份：

```powershell
docker exec goalroute-db psql -U postgres -d goalroute_dev -c "\dt"
```

`Did not find any relations.` 表示空库。然后：

```powershell
docker compose run --rm backend alembic upgrade head
docker exec goalroute-db psql -U postgres -d goalroute_dev -c "SELECT version_num FROM alembic_version;"
```

回滚一档：`docker compose run --rm backend alembic downgrade -1`。

当前修订：`0001_baseline`（空基线）→ `0002_business_schema`（`docs/design/02-数据模型设计.md` 的 10 张业务表）→ `0003_goal_completion_criteria`（追加 `goals.completion_criteria TEXT NULL` 及 ≤ 2000 的 CHECK）→ `0004_execution_log_idempotency`（执行记录幂等列）。迁移前确认库为空或先备份（仅本机开发库）：

```powershell
docker exec goalroute-db pg_dump -U postgres -d goalroute_dev > backup.sql
```

`0002_business_schema` 的升降级已在容器内验证（降级后只剩 `alembic_version`，再 `upgrade head` 回到 `head`）。`0003` 与 `0004` 只做增量列与索引；`0005_planning_trace`、`0006_agent_sessions`、`0007_agent_message_idempotency`、`0008_model_settings`、`0009_model_settings_audit` 为增量表与列。`upgrade head` 后 `alembic current` 应为 `0009_model_settings_audit (head)`，共 16 张表（业务表 15 张 + `alembic_version`）。完整往返证据见 [`docs/testing/06-迁移可逆性验证.md`](../testing/06-迁移可逆性验证.md)。

## 5. 测试

```powershell
docker compose run --rm backend python -m pytest -q
```

`tests/db/test_schema_constraints.py` 使用容器内 `DATABASE_URL` 连真实 PostgreSQL，验证复合外键（同目标/同阶段）、CHECK 与部分唯一索引；无可用数据库时自动 `skip`，不会假装通过。

健康检查（需先 `docker compose up -d backend`）：

```powershell
docker compose up -d backend
Invoke-WebRequest http://127.0.0.1:8000/health -UseBasicParsing      # {"status":"ok"}
Invoke-WebRequest http://127.0.0.1:8000/api/v1/ready -UseBasicParsing # 真实查库，{"status":"ok"}
```

`/api/v1/ready` 走真实 PostgreSQL 连接，返回 `ok` 才算数据库链路通。

### 5.1 认证与目标接口（PowerShell 示例）

Cookie 为 `goalroute_session`（HttpOnly）与 `XSRF-TOKEN`（可读）。所有 POST/PUT/PATCH/DELETE 都要带 `X-XSRF-TOKEN` 头，值等于 `XSRF-TOKEN` Cookie。PowerShell 用同一个 `-WebSession` 复用 Cookie：

```powershell
$s = New-Object Microsoft.PowerShell.Commands.WebRequestSession
Invoke-RestMethod http://127.0.0.1:8000/api/v1/auth/csrf -WebSession $s          # 204，先拿 CSRF Cookie
$csrf = ($s.Cookies.GetCookies("http://127.0.0.1:8000") | Where-Object Name -eq "XSRF-TOKEN").Value
$headers = @{ "X-XSRF-TOKEN" = $csrf }

$body = @{ email = "dev-$([guid]::NewGuid().ToString('N'))@example.com"; password = "<本地口令>"; displayName = "Dev" } | ConvertTo-Json
Invoke-RestMethod http://127.0.0.1:8000/api/v1/auth/register -Method Post -ContentType "application/json" -Body $body -Headers $headers -WebSession $s   # 201
# 注册/登录会轮换 CSRF Cookie，后续请求重新读取：
$csrf = ($s.Cookies.GetCookies("http://127.0.0.1:8000") | Where-Object Name -eq "XSRF-TOKEN").Value
$headers = @{ "X-XSRF-TOKEN" = $csrf }

Invoke-RestMethod http://127.0.0.1:8000/api/v1/auth/me -WebSession $s            # 200
$goal = @{ title = "示例目标"; priority = "NORMAL"; dueDate = "2026-12-31"; weeklyAvailableMinutes = 600 } | ConvertTo-Json
Invoke-RestMethod http://127.0.0.1:8000/api/v1/goals -Method Post -ContentType "application/json" -Body $goal -Headers $headers -WebSession $s  # 201，sourceVersion = sv-1
Invoke-RestMethod http://127.0.0.1:8000/api/v1/goals -WebSession $s             # 200，仅当前用户
Invoke-RestMethod http://127.0.0.1:8000/api/v1/auth/logout -Method Post -Headers $headers -WebSession $s  # 204
```

登录（轮换并撤销该用户其他 Session）：

```powershell
$login = @{ email = "同上"; password = "<本地口令>" } | ConvertTo-Json
Invoke-RestMethod http://127.0.0.1:8000/api/v1/auth/login -Method Post -ContentType "application/json" -Body $login -Headers $headers -WebSession $s
```

错误体固定为 `{ "error": { "code", "message", "requestId"? } }`：缺失/不匹配 CSRF 为 `403 CSRF_TOKEN_INVALID`，未登录为 `401 AUTH_REQUIRED`，登录失败为 `401 INVALID_CREDENTIALS`，邮箱重复为 `409 EMAIL_ALREADY_REGISTERED`，目标不存在或跨账号为 `404 RESOURCE_NOT_FOUND`。示例中的口令只写在本地命令里，不要提交或贴进日志。

认证与目标接口不在 Contract v0.1 冻结范围内（见 `docs/design/14-接口契约总表.md` §12）。

### 5.2 生成尝试 / Proposal / Confirm（本机开发）

已注册：`POST/GET /api/v1/goals/{goalId}/planning-attempts`、`POST .../{attemptId}/cancel`、
`GET/PUT /api/v1/proposals/{proposalId}`、`POST .../reject`、`POST /api/v1/proposals/{proposalId}/confirm`、
`GET /api/v1/confirmations/{confirmationId}`。任务与只读投影：`PATCH /api/v1/tasks/{taskId}`、
`GET/POST /api/v1/tasks/{taskId}/execution-logs`、`GET /api/v1/goals/{goalId}/stats`、
`GET /api/v1/goals/{goalId}/calendar`。实现取舍见 `docs/design/14-接口契约总表.md` §13；完整演示见
[`docs/demo/07-端到端复现演示手册.md`](../demo/07-端到端复现演示手册.md)。

```powershell
# 生成尝试（201；同 clientRequestId 重放为 200）
$attemptBody = @{ clientRequestId = [guid]::NewGuid().ToString(); mode = "INITIAL" } | ConvertTo-Json
$attempt = Invoke-RestMethod "http://127.0.0.1:8000/api/v1/goals/$($goal.goalId)/planning-attempts" -Method Post -ContentType "application/json" -Body $attemptBody -Headers $headers -WebSession $s
$proposal = Invoke-RestMethod "http://127.0.0.1:8000/api/v1/proposals/$($attempt.proposalId)" -WebSession $s   # 200，diffs 与 revision
```

确认应用（必须带 `Idempotency-Key`，UUID 字符串；同键重放返回原结果并带 `replayed=true`）：

```powershell
$key = [guid]::NewGuid().ToString()
$confirmBody = @{ proposalRevision = $proposal.proposalRevision; sourceVersion = $proposal.sourceVersion; summary = $proposal.summary; commands = (diff 转命令) } | ConvertTo-Json -Depth 6
$confirm = Invoke-RestMethod "http://127.0.0.1:8000/api/v1/proposals/$($attempt.proposalId)/confirm" -Method Post -ContentType "application/json" -Body $confirmBody -Headers (@{ "X-XSRF-TOKEN" = $csrf; "Idempotency-Key" = $key }) -WebSession $s
# 200 status=APPLIED、currentVersion=sv-2、appliedEntities 带新 ID
```

本机实测（2026-11-04，`docker restart goalroute-backend` 后）：

```text
register 201 / goal 201 sv-1 / attempt 201 PENDING_REVIEW / proposal 200 rev=1 diffs=4
confirm 200 APPLIED currentVersion=sv-2 entities=4 / replay 200 APPLIED replayed=true
goal-detail 200 sv-2 stages=1 tasks=3
```

失败与恢复语义：先登记录 `PROCESSING`（60 秒租约、不续租）；拿不到
`pg_try_advisory_xact_lock(hashtext('goalroute.confirm:<proposalId>'))` → `409 CONFIRMATION_IN_PROGRESS`（登记行保留，可按原键查询）；
已登记但无法证明原事务终止 → `202 INTERRUPTED_UNCERTAIN`；证明终止且无成功行 → `FAILED_ROLLED_BACK(503 CONFIRMATION_INTERRUPTED)`；
业务校验失败 → `BUSINESS_FAILED`；新会话读回失败 → `202 RESULT_PENDING_CHECK`，不自动回滚。
幂等键同键不同请求 → `409 IDEMPOTENCY_KEY_REUSED`；同方案已被其他键应用 → `409 PROPOSAL_ALREADY_APPLIED`。

容器内测试：`tests/api/test_planning_proposals.py` 12 项、`tests/api/test_confirm.py` 10 项、`tests/api/test_tasks_execution.py` 11 项、`tests/api/test_observability.py` 10 项，含并发、中断恢复、日历投影、请求追踪、审计查询与账号隔离；
全量 `docker compose exec -T backend python -m pytest -q` → **224 passed**（2026-11-16 实测，28 个测试文件）；前端 `npm test` → **30 files / 195 passed**。

可观测性（`D-2026-11-04-13`）：`LOG_LEVEL`/`LOG_JSON`/`ERROR_BUFFER_SIZE` 走 `.env`；日志为单行 JSON，`docker compose logs -f backend` 直接可读；每个响应带 `X-Request-ID`；
`GET /api/v1/diagnostics/errors` 只在 `APP_ENV=local` 返回进程内最近 5xx（重启清空，不落库）；
`GET /api/v1/diagnostics/metrics` 同样只在 `APP_ENV=local`，返回请求总数/状态码分布/5xx/耗时均值与最大值（`D-2026-11-04-15`）。

## 6. 前端

```powershell
docker compose --profile frontend run --rm frontend npm ci
docker compose --profile frontend run --rm frontend npm run build
```

依赖装在命名卷 `goalroute_frontend_node_modules`，不污染宿主。`dist/` 通过源码挂载回写到 `frontend/dist`，已被 `.gitignore` 忽略。

需要本地预览时：

```powershell
docker compose --profile frontend-dev up frontend-dev   # http://localhost:5173
```

源码是 bind mount，改文件即时生效；但 `npm ci` 结果留在卷里，换分支后要重新跑一次。

### 6.1 数据源开关（Mock / 真实 API）

**答辩演示默认 `api`**：展示真实前后端联调。`mock` 保留为显式开关，仅用于离线兜底或只看界面。

```powershell
# 默认 api 构建（答辩演示）
docker compose --profile frontend run --rm -e VITE_DATA_SOURCE=api frontend npm ci
docker compose --profile frontend run --rm -e VITE_DATA_SOURCE=api frontend npm run build
docker compose up -d --force-recreate frontend-app   # http://127.0.0.1:8080

# 显式切 mock（离线 / 只看界面）
docker compose --profile frontend-dev up frontend-dev
$env:VITE_DATA_SOURCE = "mock"
docker compose --profile frontend-dev up -d frontend-dev   # 重建容器才会读新变量
# http://localhost:5173 → 登录页出现「演示数据」
```

`VITE_DATA_SOURCE` 在构建期注入（`frontend/vite.config.ts` 的 `define`），因此**改完必须重新构建 `dist` 并 `--force-recreate frontend-app`**；只改容器环境变量无效（`frontend-app` 只是 nginx，不执行构建）。`infra/frontend/nginx.conf` 已把 `/api/` 代理到 `backend:8000`，所以 8080 上无需经过 TLS edge 也能联调。`VITE_API_PROXY_TARGET` 只给 Vite 代理用；在宿主机直接跑 `npm run dev` 时要改成 `http://localhost:8000`。

API 模式已对接：注册/登录/退出、目标列表/详情/创建、生成尝试、Proposal 读取/重算/拒绝、Confirm Apply 与读回展示、任务状态写入、执行记录追加。只读统计与日历接口已在后端可用，页面尚未接入（`GET /goals/{id}/stats`、`GET /goals/{id}/calendar`）。

两处 UI 本地缓存（不是新增契约）：

- `goalroute.api.proposal.<goalId>`：契约 §5 没有「按目标列 Proposal」的接口，页面只能记住最近一次 `proposalId`，刷新后用 `GET /proposals/{id}` 复原待审/已应用状态。
- `goalroute.api.confirm.<proposalId>.<revision>`：确认幂等键按方案修订保存；刷新页面或失败重试都会复用原键，因此同一次确认会得到 `replayed=true` 而不是二次写入。

## 7. 常用命令

```powershell
docker compose logs -f db          # 看库日志
docker compose logs -f backend     # 看 API 日志
docker compose exec db psql -U postgres -d goalroute_dev
docker compose down                # 停容器，保留数据卷
```

## 8. 排障

| 现象 | 处理 |
| --- | --- |
| `docker compose` 报 `POSTGRES_PASSWORD must be set` | `.env` 缺该变量，或不在仓库根目录执行 |
| 5432 已被占用 | `.env` 里把 `POSTGRES_HOST_PORT` 改为 5433；容器内仍是 5432，`DATABASE_URL` 不用改 |
| 构建时报 `failed to fetch oauth token` / IPv6 超时 | 先 `docker pull python:3.12-slim`（或 `node:22-slim`）走 daemon 代理，再重试构建 |
| `alembic` 报连接失败 | 确认 `docker compose ps` 中 db 为 `healthy`；backend 容器内主机名是 `db`，不是 `127.0.0.1` |
| 前端构建找不到模块 | 先跑 `npm ci`，再 `npm run build` |

## 9. 与闸门的关系

容器化只改变运行位置，不改变授权范围：四道闸仍只在**本机开发环境**开启（`D-2026-11-03-10`），生产/共享/未知环境保持 BLOCK。P1 证据门槛（`docs/decisions/2026-11-03-P1关闭缺口清单.md`）不因 Docker 可用而关闭。

## 10. 发布与回滚

备份、发布、回滚与数据恢复步骤见 [`release-and-rollback.md`](04-发布与回滚手册.md)；
脚本为 `scripts/windows/backup.ps1`（`pg_dump -Fc`，拒绝覆盖）与 `scripts/windows/restore.ps1`（只恢复到新建临时库，不覆盖 `goalroute_dev`）。
两者均只面向本机 Docker，不承诺生产。

