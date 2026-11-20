# GoalRoute 生产就绪设计（B 档：单机生产级）

> 状态：**设计稿，2026-11-04**。范围只覆盖 **B 档 = 单机生产级**；C 档多实例/分布式**不在本期范围**，仅一句说明。
> 角色：架构师。本文只出设计、验收口径与差距表，不实现代码；实现由后端线在独立分支完成。
> 依据：[架构基线](../architecture.md)、[ADR-0011](../decisions/0011-single-machine-production-profile.md)、[本机发布与回滚](../dev/release-and-rollback.md)、`docker-compose.yml`、`backend/pyproject.toml`、`backend/app/core/observability.py`。
> 诚实声明：本文所有"现状"均有文件或命令证据；所有"本次落地"在未实际验证前不得写成已完成。

## 1. 结论摘要：三条最关键短板

| # | 短板 | 现状证据 | 直接风险 |
| --- | --- | --- | --- |
| 1 | **没有生产入口与进程模型** | `docker-compose.yml:52-53` 直接暴露 8000，`uvicorn` 单进程；`backend/app/core/db.py:24-25` `pool_size=2, max_overflow=0`；全仓无 nginx/TLS 配置 | 无 HTTPS；单进程 + 2 个数据库连接，少量并发即排队/超时；Cookie `Secure` 无法真正生效 |
| 2 | **可观测性不持久、无告警** | `backend/app/core/observability.py:1-6,93-177` 日志只到 stdout，指标与错误收件箱在进程内，重启即清零；无 Prometheus/Grafana/日志采集 | 故障后无法回溯；进程崩溃或重启即丢失证据；没有 5xx/延迟告警 |
| 3 | **备份恢复与发布回滚只到"本机脚本"** | `docs/dev/release-and-rollback.md:3-6,148-153` 明确不承诺生产、无定时/异地/保留策略；`scripts/backup.ps1` 需人工触发 | 磁盘损坏/误删/RPO 不可控；发布失败只能人工回滚，且未做生产演练 |

## 2. 档位定义

| 档位 | 定位 | 组件 | 是否本期 |
| --- | --- | --- | --- |
| **A 本机 Demo** | 答辩演示、单用户、可接受手工操作 | Docker Compose：PostgreSQL 16 + 单进程 FastAPI + Vite dev/一次性构建；mock/api 双数据源；人工备份 | 当前已具备 |
| **B 单机生产级** | 一台云主机/物理机对外提供 HTTPS 服务，可承受进程/容器级故障 | 反向代理 + TLS、应用进程与 worker、PostgreSQL、Redis（可选）、对象存储（可选）、指标/日志/看板、备份恢复、密钥与配置、发布回滚、资源限额与健康探针 | **本期设计与落地范围** |
| C 多实例/分布式 | 多机、多副本、跨可用区 | 服务发现、分布式锁/队列、只读副本、集中式存储、编排平台 | **不在本期范围**，不展开 |

B 档不是高可用：它只把"单机内可自愈的故障"处理掉，整机宕机与磁盘损坏仍需人工恢复。答辩中不得把 B 档说成 HA。

## 3. 逐层现状评审（证据 → 风险 → 生产级应有形态）

| 层 | 现状证据 | 风险 | B 档应有形态 |
| --- | --- | --- | --- |
| 入口与 TLS | Compose 直接映射 `8000:8000`（`docker-compose.yml:52`）；无反向代理配置（全仓检索无 nginx/TLS 部署文件） | 明文 HTTP；Cookie `Secure` 形同虚设；无统一限流/超时/请求体上限 | Nginx（或 Caddy）终止 TLS；HTTP→HTTPS 301；HSTS；`client_max_body_size`；按 IP/用户的 `limit_req`；后端只监听容器内网 |
| 进程模型 | `uvicorn` 单进程（`backend/Dockerfile:22`、compose `:53`） | 单请求阻塞影响全部请求；生成方案是同步长请求，CPU/IO 无并行余量；崩溃即全停 | Gunicorn + Uvicorn worker（2 worker，按 CPU 核数）；`--timeout` 与优雅退出；容器 `restart: unless-stopped` |
| 数据库连接 | `pool_size=2, max_overflow=0`（`db.py:24-25`） | 2 个并发写就触发 `pool_timeout`；多 worker 时连接数成倍增长 | 每 worker `pool_size=5, max_overflow=5`；`pool_pre_ping`；`max_connections` 预留；慢查询日志 |
| 缓存/限流 | 无 Redis 依赖（`pyproject.toml:7-17`）；无线限流中间件 | 热点读反复打库；暴力登录/刷接口无成本 | Redis 可选：只做限流计数、短期缓存与会话黑名单，不作事实源；限流优先在 Nginx 做，单机可不引入 Redis |
| 异步任务 | 生成在 HTTP 请求内同步执行（`routes/planning.py:162-280`） | 长请求占用 worker；超时/断线只靠 attempt 状态收敛，不能后台续跑 | 本期保持同步但设 `PLANNING_DEADLINE_SECONDS` 上限；B 档预留独立 worker（消费 `planning_attempts`），不引入消息队列也可用 DB 轮询 |
| 对象存储 | 无附件/导出功能（全仓无对象存储依赖） | 未来报告导出会挤占应用磁盘 | 预留 `ObjectStore` 接口；B 档可选 MinIO/本地目录，只存二进制 |
| 可观测性 | JSON 日志到 stdout，进程内 metrics/error buffer（`observability.py:1-6`）；`/diagnostics/*` 仅 `APP_ENV=local` 可见（`routes/diagnostics.py:18-20`） | 重启丢证据；无跨请求聚合；无告警；生产看不到诊断端点 | 日志落盘 + 轮转/采集（Vector/Promtail）；`/metrics` 暴露 Prometheus 指标；Grafana 看板；5xx 率、P95、池等待、DB 连接数告警 |
| 密钥与配置 | 仅 `.env` 注入（`docker-compose.yml:17,41`；`.env.example`）；日志脱敏（`observability.py:22-27`） | `.env` 权限过宽、误提交；密钥轮换无流程；多环境共用 | 生产 `.env` 权限 600、独立于开发；启动时校验必需变量；密钥轮换与吊销流程；不引入付费 KMS 时以主机文件 + 备份加密为底线 |
| 备份与恢复 | 人工脚本，拒绝覆盖、恢复到临时库（`scripts/backup.ps1`、`restore.ps1`；`release-and-rollback.md:29-53`） | 无定时、无保留策略、无异地；RPO 不可控；恢复只在同机同版本验证过 | 每日定时 `pg_dump -Fc` + 保留 7 份；发布前强制备份；每月恢复演练；可选异地拷贝；明确 RPO/RTO 并实测 |
| 发布与回滚 | 本机 runbook，`git checkout` + 重建容器（`release-and-rollback.md:55-101`） | 无镜像版本化、无健康门禁、回滚靠人工；停机时间未测 | 镜像打 git SHA 标签；发布 = 备份→迁移→启动→烟测；失败回滚上一镜像 + 迁移降级；记录停机时长 |
| 测试与 CI | 有 `.github/workflows/ci.yml`；本机/CI 全量测试 224 passed（2026-11-16，`release-and-rollback.md:24`） | CI 只验证，不产出可部署物；无镜像扫描/依赖审计门禁 | CI 增加镜像构建与 Trivy/pip-audit 门禁；产物带 SHA；部署脚本只拉取已通过 CI 的镜像 |
| 单点 | 单机、单 PostgreSQL、单应用进程 | 整机/磁盘/数据库卷故障不可自愈 | B 档接受单点，但用备份 + 恢复演练兜底；C 档才解决 |

> 2026-11-20 增量（后端分支，不改变本文 2026-11-04 设计基线）：`backend/Dockerfile` 已拆为 `runtime` / `dev` 两 target，runtime 只装运行依赖、非 root、不含 tests/dev tools；CI 新增 runtime 构建与导入门禁；另在 scratch 库以 `APP_ENV=production` 验证 `/api/v1/ready` 200；本机 `backup.ps1` 增加可选 `-Retain N` 保留最新 N 份 dump。证据见 [`2026-11-20-runtime-image`](../testing/evidence/2026-11-20-runtime-image/README.md)。定时/异地备份、生产 key 轮换仍未落地；镜像仍未推送仓库/签名/扫描，上表「无生产入口与进程模型」「CI 不产出可部署物」等 B 档差距只作表述更新，不代表生产入口、TLS、多 worker 或可观测性已落地。

## 4. B 档组件清单与配置

### 4.1 拓扑

```mermaid
flowchart TB
    Internet[互联网] -->|"443/TLS"| NGX["Nginx<br/>TLS 终止 / HSTS / 限流 / 静态前端"]
    NGX -->|"80 → 301"| Internet
    NGX -->|"HTTP 内网 8000"| APP["Gunicorn + 2×Uvicorn worker<br/>FastAPI app"]
    APP -->|"5432 内网"| PG[("PostgreSQL 16<br/>持久卷 + 每日备份")]
    APP -->|"6379 内网（可选）"| REDIS[("Redis 7<br/>限流/短缓存")]
    APP -->|"JSON 日志"| LOGS["日志文件 + 轮转/采集"]
    APP -->|"/metrics"| PROM["Prometheus"]
    PROM --> GRAF["Grafana 看板/告警"]
    BACKUP["定时备份任务<br/>pg_dump -Fc + 保留 7 份"] --> PG
    BACKUP --> OFF["可选：异机/对象存储副本"]
    SECRETS[".env（600）+ 主机访问控制"] --> APP
    SECRETS --> PG
```

### 4.2 组件与配置基线

| 组件 | 选型 | 关键配置 | 说明 |
| --- | --- | --- | --- |
| 反向代理/TLS | Nginx 1.26（或 Caddy） | 443 终止 TLS；80→301；HSTS `max-age=31536000`；`proxy_read_timeout 180s`（覆盖生成）；`client_max_body_size 2m`；`limit_req_zone` 按 IP 10r/s、按登录 3r/s | 前端静态文件由 Nginx 直接服务，不再用 Node dev server |
| 应用进程 | Gunicorn + UvicornWorker | `workers=2`（2 vCPU）；`timeout=180`；`graceful_timeout=30`；`--access-logfile -` | 不用单 `uvicorn`；生成长请求仍受 `PLANNING_DEADLINE_SECONDS=120` 约束 |
| 数据库 | PostgreSQL 16 | `shared_buffers=512MB`；`max_connections=100`；每日 `pg_dump -Fc`；持久卷只挂数据目录 | 单机单实例；备份与恢复脚本复用现有逻辑 |
| 缓存/限流 | Redis 7（可选） | `maxmemory=256mb`；`maxmemory-policy allkeys-lru`；仅存限流计数/短 TTL 缓存 | 不引入也可运行：限流由 Nginx 承担；Redis 挂了不得影响确认事务 |
| 对象存储 | MinIO 或本地目录（可选） | 独立卷；只存导出/附件；不存业务事实 | 本期无功能，仅留接口 |
| 指标 | Prometheus + Grafana | 15s 抓取 `/metrics`；看板：请求量、5xx 率、P95、DB 池等待、连接数、备份年龄 | `/metrics` 必须仅内网/带 token 暴露，不能公开 |
| 日志 | 文件 + logrotate 或 Vector | 按天轮转保留 14 天；字段含 `ts/level/requestId/path/statusCode/durationMs/code` | stdout 仍保留，便于 `docker logs` |
| 密钥/配置 | 主机 `.env`（600） | `APP_ENV=production`；`SESSION_COOKIE_SECURE=true`；`CORS_ORIGINS=https://<domain>`；启动校验必填项 | 不提交、不进镜像、不进日志；轮换后重启应用 |
| 备份 | cron/systemd timer | 每日 03:00；保留 7 份；发布前强制一次；每月恢复演练 | 备份文件加密或至少 600 权限；可选异地 |
| 发布/回滚 | 脚本 + 镜像 SHA | 备份→迁移→启动→烟测→记录；失败回滚旧镜像 + `alembic downgrade` | 允许 10-30 秒重启停机，不承诺零停机 |
| 资源限额/探针 | Docker Compose `deploy.resources` + healthcheck | app `cpus=1.5, mem_limit=1g`；PG `cpus=1, mem_limit=1.5g`；Redis `mem_limit=256m`；`/health` 存活、`/api/v1/ready` 就绪 | 探针失败自动重启容器 |

### 4.3 同一套代码如何分档切换

| 能力 | A 档（本机 Demo） | B 档（单机生产） | 切换方式（接口不变） |
| --- | --- | --- | --- |
| 入口 | `localhost:5173` + `localhost:8000` | `https://<domain>` 经 Nginx | 部署拓扑变化；API 路径、DTO、错误信封不变 |
| 前端数据源 | `VITE_DATA_SOURCE=mock` 或 `api` | `api` | 构建期常量；B 档必须 `api` |
| 进程 | 单 uvicorn | Gunicorn 2 worker | 启动命令/镜像 entrypoint 变化 |
| 限流 | 无 | Nginx `limit_req`（可选 Redis） | 代理层配置；应用不感知 |
| 可观测性 | stdout + local diagnostics | `/metrics` + 日志采集 + 看板 | 新增端点与采集；既有日志字段不变 |
| 备份 | 人工 PowerShell | 定时任务 + 保留策略 | 复用同一 `pg_dump -Fc` 口径 |
| 密钥 | `.env`（开发） | `.env`（600，生产独立） | 变量名不变，仅值与权限变化 |

**兼容性红线**：确认事务仍为同库单事务；迁移仍可逆；错误信封 `{error:{code,message,details?,requestId?}}` 不变；mock/api 双模式仍可用；生产不得开 `APP_ENV=local` 的诊断端点。

## 5. 单机可靠性边界（论文"局限"可直接引用）

| 故障 | B 档是否能自愈 | 机制/说明 |
| --- | --- | --- |
| 应用进程崩溃 | **能** | Docker `restart: unless-stopped` + 健康探针；重启后未完成确认按 `confirmation_executions` 恢复 |
| 应用容器 OOM/卡死 | **能（有限）** | 内存限额 + 健康探针重启；正在处理的请求失败，客户端按幂等键重试 |
| 数据库连接瞬断 | **能** | `pool_pre_ping` + 重连；请求返回 5xx，不产生半写（事务回滚） |
| PostgreSQL 容器崩溃 | **能** | 容器自动重启；已提交数据在持久卷；未提交事务回滚 |
| Redis 故障 | **能（降级）** | Redis 只做限流/缓存；故障时退回 Nginx 限流与直读数据库 |
| 磁盘写满 | **不能** | 日志/备份/数据都可能写失败；只能告警 + 人工清理 |
| 整机宕机/断电 | **不能** | 需人工重启主机与容器；已提交数据依赖磁盘，未提交丢失 |
| 数据盘损坏/误删卷 | **不能** | 只能从备份恢复；RPO = 最近一次备份（最长 24h） |
| 证书过期 | **不能（除非自动续期）** | 用 ACME 自动续期可降低；否则人工更换 |
| 机房/区域灾难 | **不能** | 单机无异地副本；需异地备份或 C 档 |

**如实表述**：B 档提供"单机内的进程级自愈 + 可恢复备份"，不提供高可用。RPO 设计目标 ≤ 24h（每日备份），RTO 设计目标 ≤ 30min（需在验收中实测），二者都不是当前已测数字。

## 6. B 档验收清单（每条可执行）

标记：**[落地]** 本轮必须完成并由后端线验证；**[设计]** 仅设计，不实现。

| # | 项 | 验收命令/标准 | 状态 |
| --- | --- | --- | --- |
| 1 | HTTPS 入口 | `curl -I https://<domain>/health` → `200`；`curl -I http://<domain>/health` → `301` | [落地] |
| 2 | TLS 与 HSTS | `curl -sI https://<domain> \| grep -Ei 'strict-transport-security|server'`；证书链校验通过 | [落地] |
| 3 | 安全 Cookie | 登录响应 `Set-Cookie` 含 `Secure; HttpOnly; SameSite=Lax` | [落地] |
| 4 | 前端静态托管 | `curl -s https://<domain>/ \| grep '<title>'`；无 Node dev server 进程 | [落地] |
| 5 | 多 worker | `docker compose exec app ps -ef \| grep -c '[g]unicorn'` ≥ 2；`/api/v1/ready` 200 | [落地] |
| 6 | 连接池容量 | 并发 20 个 `GET /api/v1/goals`（同一用户）无 `pool_timeout`，5xx=0；记录 P95 | [落地] |
| 7 | 健康探针与重启 | `docker inspect app --format '{{.State.Health.Status}}'` → `healthy`；`docker kill` 后 60s 内自动恢复 | [落地] |
| 8 | 指标端点 | `curl -s http://127.0.0.1:9090/metrics`（仅内网）含 `goalroute_http_requests_total`；公网不可访问 | [落地] |
| 9 | 日志持久化 | 触发一次 4xx/5xx，`/var/log/goalroute/app.log` 含同一 `requestId` 且轮转生效 | [落地] |
| 10 | 告警规则 | Prometheus 规则：5xx 率 > 1%（5 分钟）触发；人工停止 app 后告警在 2 分钟内出现 | [落地] |
| 11 | 每日备份 | `systemctl list-timers \| grep goalroute-backup`；备份目录有 7 份，最新 < 25h | [落地] |
| 12 | 恢复演练 | 从最新备份恢复到临时库；`tables`、`alembic_version` 与源库一致；记录耗时（RTO 证据） | [落地] |
| 13 | 发布门禁 | 部署脚本在迁移前自动备份；烟测 `/health`、`/api/v1/ready`、登录、创建目标、生成、确认全通过 | [落地] |
| 14 | 回滚演练 | 回滚到上一镜像 + 迁移降级，10 分钟内恢复服务；记录实际停机秒数 | [落地] |
| 15 | 速率限制 | `for i in {1..50}; do curl -s -o /dev/null -w '%{http_code}\n' https://<domain>/api/v1/health; done` 出现 429 | [落地] |
| 16 | 密钥权限 | `stat -c '%a' .env` → `600`；`git ls-files \| grep -i env` 不含真实 `.env` | [落地] |
| 17 | Redis 降级 | 停止 Redis 后登录/确认/统计仍成功（限流退回 Nginx），无 5xx | [设计]（若引入 Redis 则改为落地） |
| 18 | 异步生成 worker | 生成请求不再占用 Web worker；断线后 attempt 仍能收敛 | [设计] |
| 19 | 对象存储 | `ObjectStore` 接口与本地/S3 实现可切换 | [设计] |
| 20 | CI 产物与扫描 | 镜像带 git SHA；Trivy/pip-audit 无高危；部署只拉 CI 通过镜像 | [设计] |

## 7. 差距表（现状 vs B 档）

| 能力 | 现状 | B 档要求 | 差距 | 状态 |
| --- | --- | --- | --- | --- |
| TLS/反代 | 无，8000 直暴露 | Nginx + TLS + HSTS + 限流 | 全部缺失 | 本次落地 |
| 进程模型 | uvicorn 单进程 | Gunicorn 2 worker | 缺失 | 本次落地 |
| DB 连接池 | 2/0 | 5/5 每 worker | 需调参与容量验证 | 本次落地 |
| 健康探针 | PG 有；app 无 | app 存活/就绪探针 + 自动重启 | 缺失 | 本次落地 |
| 指标 | 进程内计数 | Prometheus `/metrics` + 看板 | 缺失 | 本次落地 |
| 日志 | stdout | 落盘/采集 + 轮转 + 保留 | 缺失 | 本次落地 |
| 告警 | 无 | 5xx/延迟/备份年龄告警 | 缺失 | 本次落地 |
| 备份 | 人工脚本 | 定时 + 保留 + 演练 | 缺失定时/保留 | 本次落地 |
| 发布回滚 | 本机 runbook | 脚本化 + 镜像 SHA + 健康门禁 | 部分缺失 | 本次落地 |
| 限流 | 无 | Nginx `limit_req` | 缺失 | 本次落地 |
| Redis | 无 | 可选限流/缓存 | 无 | 仅设计（可选） |
| 异步 worker | 同步 HTTP | 可选 worker | 无 | 仅设计 |
| 对象存储 | 无 | 可选 | 无 | 仅设计 |
| 分布式追踪 | 无 | traceId 跨服务 | 无 | 仅设计 |
| 多实例/HA | 无 | 不在 B 档 | — | 不在本期 |

## 8. 单机资源估算

### 8.1 基线配置（最低可交付）

| 资源 | 需求 | 说明 |
| --- | --- | --- |
| CPU | **2 vCPU** | Nginx 0.1 + 应用 2 worker 共享 1.5 + PG 0.5；生成请求 CPU 峰值会争用 |
| 内存 | **4 GB** | OS 0.5 + 应用 1.0 + PG 1.5 + Nginx/监控 0.7 + 余量 0.3（不含 Redis） |
| 磁盘 | **40 GB SSD** | 系统/镜像 8 + 数据 10 + 日志 5 + 备份 7×0.5 + 余量 |
| PostgreSQL 连接 | `max_connections=100`；应用占用 2×10=20，预留 30 | 单机足够；不得把 `pool_size` 调到超过 PG 上限 |
| Redis（可选） | 256 MB | 只放计数/短缓存，`allkeys-lru` |
| 网络 | 公网 443 入站；出站仅模型 provider 与备份目标 | 不暴露 5432/6379/8000 到公网 |

### 8.2 推荐配置（答辩与演示更稳）

| 资源 | 建议 | 理由 |
| --- | --- | --- |
| CPU | **4 vCPU** | 生成 + 统计/日历并发时有余量；备份压缩不抢占前台 |
| 内存 | **8 GB** | PG `shared_buffers=1GB`，应用与监控更宽松；留出页缓存 |
| 磁盘 | **80 GB SSD** | 保留 30 天日志与更多备份；数据库增长到万级任务仍从容 |
| 并发预期 | 10–50 在线用户；读 P95 目标 < 300ms（需实测，不作为承诺） | 基于本机 63 任务时 stats 11.57ms / calendar 16.91ms 的旧测量，不代表生产 |
| 备份窗口 | 每日 03:00，压缩后约数据库大小的 10–20% | `pg_dump -Fc` 已压缩 |

**答辩可直接回答**："单机 B 档最低 2 核 4G、40G SSD；建议 4 核 8G、80G SSD；数据库连接上限 100，应用每 worker 占 10。"

## 9. 不得破坏的兼容性约束

1. **确认事务同库可恢复**：B 档不得把确认写入拆到 Redis/队列/其他库；`confirmation_executions` 与业务表仍在同一 PostgreSQL。
2. **迁移可逆**：新增索引/表必须提供 `downgrade`；生产降级前必须备份。
3. **错误信封稳定**：代理层不得改写 4xx/5xx 响应体；Nginx 自定义错误页不得替换 API 的 JSON。
4. **mock/api 双模式**：B 档只允许 `api`；但代码不得删除 mock 路径，A 档答辩仍需可用。
5. **幂等与乐观锁语义不变**：限流、缓存、多 worker 不得改变幂等键作用域、`sourceVersion` 校验或 409/422 错误码。
6. **本地诊断端点隔离**：`APP_ENV=production` 时 `/diagnostics/*` 必须 404；`/metrics` 必须内网或鉴权。
7. **密钥不落盘到镜像/日志**：任何新增采集器不得上报 `.env` 内容或 DSN。

## 10. 论文可直接使用的两节素材

### 10.1 "系统设计与实现"可写段落

> 系统采用模块化单体架构：React + TypeScript 前端通过统一 `StoreApi` 访问 mock 或后端 API，后端以 FastAPI 提供 `/api/v1` 资源接口，业务事实存储在 PostgreSQL 16。核心链路把"生成—预览—确认—执行—反馈"拆成可审计的状态机：生成阶段持久化 `planning_attempts` 与待审 `proposals`，确认阶段在单一数据库事务内完成来源版本校验、命令执行、`goals.revision` 乐观锁推进、方案终态与确认记录写入，并通过独立短会话回读正式数据；确认接口使用"用户 + 方案 + 操作"作用域的幂等键、PostgreSQL 事务级 advisory lock 与 60 秒租约，保证并发确认最多一次有效变更。该设计使模型输出与正式业务数据严格隔离，任何未确认方案都不参与日历、统计与提醒。
>
> 在生产化设计上，系统给出 A/B 两档：A 档为本机 Docker Compose 演示；B 档为单机生产级，增加 Nginx TLS 终止与限流、Gunicorn 多 worker、PostgreSQL 连接池与健康探针、Prometheus/Grafana 指标与日志采集、每日备份与恢复演练、镜像版本化发布与回滚。两档共用同一套 API、DTO、错误信封与数据库迁移，仅通过部署拓扑和配置切换。该档位明确不提供多实例高可用，整机或磁盘故障依赖备份恢复。

### 10.2 "局限与展望"可写段落

> 当前实现仍是单机部署：应用、数据库与缓存共享一台主机，进程崩溃可由容器重启与健康探针自愈，但整机宕机、磁盘损坏与误删数据卷无法自愈，只能依赖每日备份恢复，设计目标 RPO ≤ 24 小时、RTO ≤ 30 分钟，二者尚未经过生产级演练验证。生成方案在 HTTP 请求内同步执行，尚未引入独立任务队列，长请求会占用 worker；真实模型 provider 仅完成接口与回退设计，缺少真实 key 下的质量与延迟评测。可观测性目前以结构化日志和进程内指标为主，尚未接入分布式追踪。后续工作包括：将生成迁移到后台 worker、引入只读副本与读写分离、以 workspace 维度支持团队协作、在万级任务规模下把统计与日历改为聚合查询，并在获得真实 provider 后完成质量评测与成本评估。

## 11. 需用户决策的 3 个取舍

| # | 取舍 | 选项 | 影响 | 建议 |
| --- | --- | --- | --- | --- |
| 1 | TLS 证书来源 | Let's Encrypt（需域名与 80 端口）/ 商业证书 / 自签名 | 自签名只能演示，浏览器会告警；Let's Encrypt 需公网域名 | 答辩演示用自签名可接受；对外服务用 Let's Encrypt |
| 2 | 备份是否异地 | 仅同机 `backups/` / 异机目录 / 对象存储 | 同机无法抵御磁盘/整机故障；异地增加账号与密钥管理 | B 档先同机 + 可选异机；论文如实写"未异地" |
| 3 | 发布停机 | 接受 10–30 秒重启停机 / 双容器蓝绿（零停机） | 蓝绿需要双份应用与切换脚本，复杂度接近 C 档 | B 档接受短暂停机，换取简单可回滚；零停机留 C 档 |

**另需确认**：Redis 是否纳入 B 档（若只做限流，Nginx 已够；若需要跨进程缓存/会话黑名单则引入）。