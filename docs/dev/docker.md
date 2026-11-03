# 本地开发环境（Docker）

> 生效：2026-11-03。基线：PostgreSQL 16 + Python 3.12 + Node 22，全部在容器内运行。
> 依据：`docs/ai/DECISIONS.md` 的 `D-2026-11-03-10`（本机开发四闸）与 `D-2026-11-03-12`（统一走 Docker）。
> 本机不安装 Python/Node/PostgreSQL 运行时；缺工具就在镜像里补。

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

当前修订：`0001_baseline`（空基线）→ `0002_business_schema`（`docs/design/02-data-model.md` 的 10 张业务表）。迁移前确认库为空或先备份（仅本机开发库）：

```powershell
docker exec goalroute-db pg_dump -U postgres -d goalroute_dev > backup.sql
```

`0002_business_schema` 的升降级已在容器内验证（降级后只剩 `alembic_version`，再 `upgrade head` 回到 `0002_business_schema`）。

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

容器化只改变运行位置，不改变授权范围：四道闸仍只在**本机开发环境**开启（`D-2026-11-03-10`），生产/共享/未知环境保持 BLOCK。P1 证据门槛（`docs/decisions/p1-closure-gaps.md`）不因 Docker 可用而关闭。
