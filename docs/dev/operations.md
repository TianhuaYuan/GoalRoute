# 单机生产级运维手册（GoalRoute）

> 范围：**一台主机、一套 compose 编排**。不做多副本、多后端负载均衡、K8s 或跨机集群。
> 所有命令在仓库根目录执行，PowerShell 5.1 及以上。
> 底线：**不删卷、不删业务数据、不强推、不改历史**。

## 0. 单机边界（先读）

- 单点：主机宕机、Docker Desktop 未启动、磁盘损坏都会导致整套不可用，**无法自愈**。
- 备份与数据库同盘：磁盘故障时备份一起丢失；异地/离线副本当前未实现（见 §8）。
- 证书为自签：仅适用于本机/内网演示；对外服务需换正式证书（见 §7）。
- 生产/共享环境仍按闸门规则保持 BLOCK，本手册只覆盖本机单机形态。

## 1. 起停

```powershell
docker compose up -d                     # core：db + backend(2 worker) + frontend-app
docker compose --profile cache --profile edge --profile observability up -d
docker compose ps                        # 期望：所有常驻服务 healthy
docker compose logs -f backend           # 查看某个服务
docker compose restart backend           # 只重启，不重建
docker compose down                      # 停容器，保留卷与数据
```

预期输出（节选）：

```
NAME                 STATUS
goalroute-db         Up (healthy)
goalroute-backend    Up (healthy)
goalroute-frontend   Up (healthy)
goalroute-edge       Up (healthy)
```

开机自启：Docker Desktop 设置「Start Docker Desktop when you sign in」；容器本身 `restart: unless-stopped`，Docker 启动后自动拉起。

## 2. 扩容与资源

单机只能纵向扩容：

| 动作 | 命令/位置 | 说明 |
| --- | --- | --- |
| 增加后端进程 | `docker-compose.yml` 中 backend `--workers N` | 每 worker 独立连接池（pool_size 2），N=2 时 DB 看到 4 个连接 |
| 提高单服务内存 | 对应服务 `mem_limit` | 改后 `docker compose up -d --force-recreate <svc>` |
| 提高 DB 连接上限 | `db` 服务 `command: postgres -c max_connections=...` | 单机默认 100，够 2 worker 使用 |
| 日志/指标保留 | Prometheus `--storage.tsdb.retention.size`、Loki `retention_period` | 单盘场景优先按大小限制 |

改完必须复核：`docker stats --no-stream`、`curl -k https://localhost:8443/api/v1/ready`。

## 3. 观测与告警

```powershell
# Prometheus 目标
curl.exe -s "http://localhost:9090/api/v1/targets?state=active"
# 告警规则
curl.exe -s http://localhost:9090/api/v1/rules
# 看板
start http://localhost:3000
```

- 请求量 / p95 / 5xx：来自 edge 日志（Loki），逐请求统计，准确；
- DB 连接数：postgres-exporter；缓存命中：redis-exporter；
- 后端 uptime / 请求计数：`backend-metrics` 桥（2 worker 下仅趋势参考）；
- 告警：`BackendMetricsDown`、`HighServerErrorRate`、`PostgresConnectionsHigh`、`RedisDown`。

日志落盘与轮转：Docker `json-file`，单文件 10 MB、最多 3 个；位置 `\\wsl$\docker-desktop-data\...` 或 `docker inspect --format '{{.LogPath}}' goalroute-backend`。Loki 保留 7 天。

## 4. 备份与恢复

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/backup-db.ps1        # 保留最新 7 份
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/register-backup-task.ps1  # 每日 02:30
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/restore-drill.ps1    # 演练，不动源库
```

- 备份文件：`infra/backup/out/goalroute_dev-<UTC>.dump` + `.sha256`；
- 恢复演练实测 RTO ≈ **3.8 s**（建临时库→pg_restore→核对 11 张表与 alembic 版本→删临时库）；
- 真实故障恢复：先停 backend，按演练同样的步骤把 dump 还原到 `goalroute_dev`（需先确认无人写入），再启动 backend；
- 失败即退出，不会生成半截 dump；磁盘 < 1 GB 拒绝备份。

## 5. 单机故障处置

| 现象 | 判断 | 处置（命令与预期） |
| --- | --- | --- |
| 容器挂了 | `docker compose ps` 显示 Exited/Restarting | `docker compose up -d <svc>`；仍重启循环则 `docker logs --tail 50 <svc>` 定位；预期 `Up (healthy)` |
| DB 挂了 | backend 日志 `connection refused`；`pg_isready` 失败 | `docker compose up -d db`，等 `pg_isready -U postgres -d goalroute_dev` 输出 `accepting connections`；再 `docker compose restart backend` |
| 磁盘满 | `docker system df`；`backup-db.ps1` 报 free < 1 GB | 先清 `infra/backup/out/` 旧 dump（保留最近 3 份）；`docker image prune -f`（不删卷）；`docker system df` 复核 |
| 证书过期 | 浏览器 NET::ERR_CERT_DATE_INVALID；`openssl x509 -enddate` 已过 | 见 §7 轮换，重新生成并 `docker exec goalroute-edge nginx -s reload` |
| edge 502 | `curl -k .../api/v1/ready` 502 | `docker restart goalroute-edge`（resolver 每 10s 重解析）；仍 502 看 `docker logs goalroute-edge` |
| 限流误伤 | 429 增多 | 调整 `infra/nginx/nginx.conf` 的 `rate`/`burst`，`nginx -s reload` |
| 健康检查失败 | `docker inspect ... .State.Health` | 按对应探针命令手工执行，例如 `docker exec goalroute-backend python -c "import urllib.request;print(urllib.request.urlopen('http://127.0.0.1:8000/health').status)"` |

## 6. 升级与回滚（目标 ≤ 10 分钟）

```powershell
# 升级到指定分支/提交（会先检查工作区必须干净）
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/release.ps1 -Ref <branch-or-sha> -Mode deploy
# 回滚到上一版本
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/release.ps1 -Ref <previous-sha> -Mode rollback -SkipBuild
```

脚本行为：校验 git ref → `git checkout` → 重建 backend 容器 → 轮询 health → 输出耗时；失败即退出，不删卷、不强推。本机 backend 为 bind mount，`-SkipBuild` 即可完成代码级回滚；镜像化场景去掉该参数。

实测（2026-11-04，本机）：回滚 `1eca454 → ab02f98` 重建到 healthy 用时 **7.84 s**，远低于 600 s 预算。

预期输出：

```
[ok] rollback complete: 1eca454 -> ab02f98
[ok] recreate->healthy elapsed = 7.84 s (budget 600 s: True)
```

## 7. 证书轮换（自签 → 正式）

自签（当前）：

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/gen-infra-secrets.ps1 -Force
docker exec goalroute-edge nginx -s reload
```

换正式证书：

1. 取得证书链 `fullchain.pem` 与私钥 `privkey.pem`（域名需与访问地址一致）；
2. 覆盖到 `infra/nginx/certs/edge.crt` 与 `edge.key`（目录已 gitignore，不入库）；
3. 如证书由 CA 提供中间链，`edge.crt` 必须是 fullchain（服务器证书 + 中间证书）；
4. `docker exec goalroute-edge nginx -t` → 预期 `syntax is ok` / `test is successful`；
5. `docker exec goalroute-edge nginx -s reload`；
6. 验收：`curl -I https://<正式域名>/healthz` → `200`，且 `openssl s_client -connect <域名>:443` 显示正确 issuer；
7. 同步更新后端 `CORS_ORIGINS`（`.env`）为新域名并 `docker compose up -d --force-recreate backend`。

## 8. 异地备份接入（当前未实现，给替换步骤）

单机 + 同盘备份无法覆盖磁盘故障。接入方式（任选其一）：

1. **对象存储**：storage profile 已有 S3 兼容 Garage；将其桶指向独立主机/云厂商后，在 `backup-db.ps1` 末尾追加 `mc cp` / `aws s3 cp` 上传，并在保留策略中区分本地 7 份、远端 30 份；
2. **另一台主机**：计划任务后追加 `scp`/`robocopy` 到 NAS；验收标准为「断开本机磁盘仍可在另一台机器恢复」；
3. 完成后必须补一次异地恢复演练，记录 RTO 与校验和。

## 9. 验收命令清单

```powershell
docker compose ps                                                    # 全 healthy
curl.exe -sk -o NUL -w "%{http_code}`n" https://localhost:8443/healthz   # 200
curl.exe -s -o NUL -w "%{http_code} %{redirect_url}`n" http://localhost:8081/   # 301 -> https
curl.exe -sk -o NUL -w "%{http_code}`n" https://localhost:8443/api/v1/ready     # 200
curl.exe -s -o NUL -w "%{http_code}`n" http://localhost:9090/-/healthy           # 200
curl.exe -s -o NUL -w "%{http_code}`n" http://localhost:3000/api/health          # 200
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/restore-drill.ps1    # RTO + 表数/版本一致
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/release.ps1 -Ref <sha> -Mode rollback -SkipBuild  # 耗时 < 600 s
```
