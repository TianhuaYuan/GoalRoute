# 2026-11-20 A4 单命令起停与启动顺序证据（GR-T-161）

## 1. 交付内容

- `scripts/dev-up.ps1`：一条命令起本机栈；等 `db`/`backend` healthy，幂等执行 `alembic upgrade head`，再以 `/api/v1/ready` 200 作为真就绪门槛；默认构建并启动静态前端，`-BackendOnly` 可只起后端。
- `scripts/dev-down.ps1`：一条命令停止，`docker compose down --remove-orphans`，**不传 `-v`**，保留数据卷。
- `docker-compose.yml`：给 `frontend-app` 补 `depends_on.backend.condition: service_healthy`，消除冷启动时「前端可开但 API 502」的顺序 race；不改 backend `/health` 的 liveness 语义。
- `README.md`：快速开始新增一条命令入口，原分步命令保留为排障/定制说明。

## 2. 为什么用隔离 compose 项目验收

仓库的 `docker-compose.yml` 固定 `name: goalroute` 与 `container_name: goalroute-*`。从本独立工作树直接 `up/down` 会接管当前运行栈，影响主工作树上未提交前端改动的预览。因此验收使用一个临时 compose 文件：独立项目名 `goalroute-a4test`、独立容器名、独立端口 `18000`、独立命名卷 `goalroute-a4test_a4_pgdata`，服务定义与核心链一致。临时文件与卷已在验收后清理；共享运行栈全程未受影响。

## 3. 实测命令与结果

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/dev-up.ps1 `
  -ComposeFile <isolated compose> -ProjectDirectory <repo> `
  -ProjectName goalroute-a4test -ReadyUrl http://127.0.0.1:18000/api/v1/ready `
  -BackendOnly -SkipEnvCheck -TimeoutSeconds 180
# [ok] local stack is ready (backend-only=True), EXIT=0
```

关键读数：

- `[3/6] waiting for db and backend health`：db/backend 均 healthy。
- `[4/6] applying migrations (idempotent)`：`alembic upgrade head` 无新迁移输出，第二次执行仍 exit 0。
- `[5/6] waiting for real readiness`：隔离项目 `/api/v1/ready` 返回 `{"status":"ok"}`（见 `ready-probe.txt`）。
- 重复执行 `dev-up.ps1`：容器 Running 被复用，无 `[FAIL]`，exit 0。
- `dev-down.ps1` 连续执行两次：均 exit 0，第二次无报错；数据卷 `goalroute-a4test_a4_pgdata` 在两次停止后仍存在，随后仅由显式清理命令删除。
- 全程共享运行栈 `goalroute-backend` / `goalroute-db` / `goalroute-frontend` 保持 healthy，`http://127.0.0.1:8080/api/v1/ready` 仍返回 200。
- PowerShell Parser 对两个脚本均返回 `syntax ok`。

原始输出：

- [`syntax-check.txt`](syntax-check.txt)
- [`up-first.txt`](up-first.txt)
- [`up-repeat.txt`](up-repeat.txt)
- [`up-with-volume.txt`](up-with-volume.txt)
- [`down-first.txt`](down-first.txt)
- [`down-with-volume.txt`](down-with-volume.txt)
- [`down-repeat.txt`](down-repeat.txt)
- [`ready-probe.txt`](ready-probe.txt)

## 4. 过程中发现并修复的问题

第一次隔离验收时，`Invoke-Compose up -d ...` 中的 `-d` 被 PowerShell 解析成通用参数 `-Debug` 的缩写，未转发给 docker compose，导致 compose 进入 attached 模式。已改为显式长参数 `--detach`（`--force-recreate` 保留），重跑后启动脚本正常 detached 并走完后续步骤。这个问题已作为脚本实现细节记录在仓库脚本中，避免后续维护者改回 `-d`。

## 5. 边界

- 只覆盖本机 dev 路径；配置档位（dev/test）与可部署生产镜像仍属未完成项。
- 生产/共享环境仍 BLOCK；`dev-down.ps1` 不删卷，`dev-up.ps1` 不会打开 demo 写入开关。
- 本轮不改产品接口、不新增错误码、不触碰前端源码。
