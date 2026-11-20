# 2026-11-20 test profile 配置档位（GR-T-166）

## 1. 交付

`docker-compose.yml` 新增 opt-in `test` profile：

- `db-test`：`postgres:16`，数据库 `goalroute_test`，数据目录用 tmpfs，容器名 `goalroute-db-test`，无宿主端口。
- `backend-test`：挂载 `./backend`，`APP_ENV=local`、`SESSION_COOKIE_SECURE=false`、`DEMO_DATA_ENABLED=false`、`MODEL_*` 清空，等 `db-test` healthy 后执行 `alembic upgrade head && python -m pytest -q tests`，退出码即测试结果。
- 两者 `restart: "no"`，只在 `--profile test` 时存在；核心档位（db/backend/frontend-app）不变。

## 2. 正确运行方式

```bash
# 从仓库根目录；POSTGRES_PASSWORD 由本机 .env 提供
docker compose --profile test up --no-build \
  --abort-on-container-exit --exit-code-from backend-test backend-test

# 仅删除 test 档位容器；不要对同一 compose 项目执行 profile down
docker rm -f goalroute-db-test goalroute-backend-test
```

实测输出：

```txt
Container goalroute-db-test Healthy
Container goalroute-backend-test Started
228 passed, 1 warning in 62.94s (0:01:02)
goalroute-backend-test exited with code 0
goalroute-db-test
goalroute-backend-test
```

原始输出：[`up.txt`](up.txt)、[`cleanup.txt`](cleanup.txt)。核心栈 `goalroute-backend` / `goalroute-frontend` / `goalroute-db` 全程保持 healthy（恢复过程见下节）。

## 3. 过程纠偏（重要）

第一次验收误用 `docker compose --profile test down --remove-orphans` 清理。由于 compose 项目名固定为 `goalroute`，该命令会把同一项目下的核心 `db` 容器一起停掉/移除，而不是只清 test 档位。发现后立即从主工作树 `docker compose up -d --no-build db backend frontend-app` 恢复核心栈，确认三个容器 healthy、`/api/v1/ready` 返回 200，随后改用 `docker rm -f goalroute-db-test goalroute-backend-test` 只删测试容器并重跑留证。

结论：**本 profile 的清理必须按容器名删除，禁止用 `docker compose down` 清理 test profile。** 这一点已写入 README 与本证据，避免后续误操作。

## 4. 边界

- 只新增本机 test 档位；不改核心服务行为、不开放端口、不打开演示数据写入。
- 不替代 `scripts/test-backend.ps1`：后者用一次性容器 + 唯一 scratch 库，也保留。
- 冻结口径仍为 224；228 只记本机实测。生产/共享环境仍 BLOCK。
