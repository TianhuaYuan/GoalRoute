# 2026-11-20 可部署 runtime 镜像证据

> 分支：`dev/backend-plan-20261120`（起点 `95c0752`，本分支未 push）
> 范围：`backend/Dockerfile`、`backend/pyproject.toml`、CI 镜像构建门禁。
> 边界：只证明「非 dev server 的 runtime 镜像可构建、可导入、可启动健康路由」；不等于生产验收，不解除生产/共享 BLOCK。

## 1. 缺口与修复

原 `backend/Dockerfile` 是单阶段镜像，默认执行 `pip install -e ".[dev]"`，把 pytest / ruff / mypy / httpx 等开发工具打进默认镜像。首次把 Dockerfile 拆成 `runtime` / `dev` 两阶段后，runtime 冒烟失败：

```txt
File "/app/app/services/model_settings.py", line 24, in <module>
    import httpx
ModuleNotFoundError: No module named 'httpx'
```

复核 `backend/app/services/model_settings.py` 与 `backend/app/services/providers.py`：`httpx` 在模块顶层导入，且 provider 调用与模型配置测试连接都在请求路径中使用，属于运行期依赖，不能留在 `[dev]` extra。修复是把 `httpx>=0.27,<1` 从 `[project.optional-dependencies].dev` 移到 `[project].dependencies`，dev extra 继续只保留 pytest / pytest-cov / ruff / mypy。

Dockerfile 最终形态：

- `runtime`：非 root 用户 `goalroute`，`pip install -e .`，不复制 `tests`，`CMD` 启动 uvicorn；生产/交付构建用 `docker build --target runtime`。
- `dev`：放在文件最后，`pip install -e ".[dev]"`，复制 `tests`；不加 `--target` 时 compose / test profile 行为不变。

## 2. 构建

```bash
docker build --target runtime -t goalroute-backend:runtime-smoke ./backend
docker build --target dev -t goalroute-backend:dev-smoke ./backend
```

关键输出：

```txt
#12 [runtime 8/8] RUN pip install -e .     && chown -R goalroute:goalroute /app
#12 25.44 Successfully installed ... httpx-0.28.1 ...
#13 naming to docker.io/library/goalroute-backend:runtime-smoke done

#9  [dev 5/8] RUN pip install -e ".[dev]"
#9  32.92 Successfully installed ... httpx-0.28.1 ... pytest-9.2.0 ... ruff-0.17.6 ... mypy-1.20.2 ...
#13 naming to docker.io/library/goalroute-backend:dev-smoke done
```

镜像读数：

```txt
runtime id=sha256:5e9b716031a7d89027c49464ca136234f2af381cc226b5e71eb6aea261b80b73 size=68960128 user=goalroute
dev id=sha256:adef7962367a55d4eed0876c3dd42766e0d9bf5e426f44c50da809ad7a0b57ef size=102520381
```

## 3. 导入与依赖边界冒烟

```bash
docker run --rm --entrypoint python goalroute-backend:runtime-smoke -c 'import importlib.util as u, os; import app.main; print("runtime import ok"); print("uid", os.getuid()); print("httpx", bool(u.find_spec("httpx"))); print("pytest", bool(u.find_spec("pytest"))); print("ruff", bool(u.find_spec("ruff"))); print("mypy", bool(u.find_spec("mypy"))); print("tests_dir", os.path.exists("/app/tests"))'
docker run --rm --entrypoint python goalroute-backend:dev-smoke -c 'import importlib.util as u, os, app.main; print("dev import ok"); print("httpx", bool(u.find_spec("httpx"))); print("pytest", bool(u.find_spec("pytest"))); print("ruff", bool(u.find_spec("ruff"))); print("mypy", bool(u.find_spec("mypy"))); print("tests_dir", os.path.exists("/app/tests"))'
```

输出：

```txt
runtime import ok
uid 999
httpx True
pytest False
ruff False
mypy False
tests_dir False
dev import ok
httpx True
pytest True
ruff True
mypy True
tests_dir True
```

结论：runtime 只保留运行依赖与运行代码，非 root；dev 仍保留全部测试工具与 tests 目录。

## 4. 启动与路由冒烟

启动容器（本机 18080 端口，未占用运行栈的 8080/8000）：

```bash
docker run --detach --name goalroute-runtime-smoke \
  --publish 18080:8000 --env APP_ENV=local --env LOG_JSON=false \
  goalroute-backend:runtime-smoke
```

健康路由：

```txt
$ curl -s http://127.0.0.1:18080/health
{"status":"ok"}

$ curl -s http://127.0.0.1:18080/api/v1/health
{"status":"ok"}
```

容器内读取 OpenAPI：

```txt
$ docker exec goalroute-runtime-smoke python -c 'import json, urllib.request; d=json.load(urllib.request.urlopen("http://127.0.0.1:8000/openapi.json")); print("openapi paths", len(d["paths"]), "operations", sum(len(v) for v in d["paths"].values()))'
openapi paths 35 operations 42
```

`35/42` 是本机含 demo 路由的读数；对外口径仍为 `33/40`，本次不移动冻结口径。容器已按名删除：

```txt
$ docker rm -f goalroute-runtime-smoke
goalroute-runtime-smoke
```

首轮 `curl --retry 10 --retry-connrefused` 在 uvicorn 尚未开始监听时收到一次 `Recv failure: Connection was reset`（该错误不在 curl 重试条件内）；随后直接复查 `200`，不是应用错误。

## 5. 依赖移动后的回归

用 `dev-smoke` 镜像在唯一 scratch 库跑迁移与全量测试：

```txt
[db] scratch created
[1/2] running: alembic upgrade head + python -m pytest -q tests
228 passed, 1 warning in 66.32s (0:01:06)
[2/2] cleaning scratch database
[db] scratch dropped
[ok] backend suite passed on an isolated scratch database
```

静态检查：

```txt
$ docker run --rm --network none --workdir /app --volume <backend>:/app goalroute-backend:dev-smoke sh -c 'ruff check . && mypy app'
All checks passed!
Success: no issues found in 51 source files
```

`228 passed` 只记本机实测；冻结口径仍为 `224 passed`，不移动。

## 6. CI 门禁

`.github/workflows/ci.yml` 新增 `image-build` job：

1. `docker build --target runtime -t goalroute-backend:${{ github.sha }} ./backend`
2. runtime 镜像内 `import app.main`
3. 断言 runtime 内没有 `pytest` / `ruff` / `mypy`

该 job 只构建并本地验证，不推送镜像仓库、不做 CVE 扫描、不部署。CI 结果待 PR 触发后核验，本证据不声称 CI 已跑过新 job。

## 7. runtime 镜像数据库联调（GR-T-168）

上节只验证镜像自身能启动。追加一轮真正连库的 production-shape 冒烟：仍用 `goalroute-backend:runtime`，但在唯一 scratch 库上跑迁移并启动容器，`APP_ENV=production`、`SESSION_COOKIE_SECURE=true`、`DEMO_DATA_ENABLED=false`，端口映射到本机 18081（不占运行栈 8080/8000）。数据库 URL 从运行中的 `goalroute-backend` 容器读取后直接注入一次性容器，不落盘、不回显。

迁移与版本：

```txt
$ docker run --rm --network goalroute_default -e DATABASE_URL=<scratch> goalroute-backend:runtime sh -c 'alembic upgrade head && alembic current'
0009_model_settings_audit (head)
```

启动与路由：

```txt
$ curl -s http://127.0.0.1:18081/health
{"status":"ok"}

$ curl -s http://127.0.0.1:18081/api/v1/health
{"status":"ok"}

$ curl -s http://127.0.0.1:18081/api/v1/ready
{"status":"ok"}

$ curl -s -w '\ndiagnostics_http=%{http_code}\n' http://127.0.0.1:18081/api/v1/diagnostics/metrics
{"error":{"code":"RESOURCE_NOT_FOUND","message":"Resource not found.","requestId":"721f7fc6-b53e-4668-ac21-2e25deaccfec"}}
diagnostics_http=404

$ curl -s -w '\ndemo_http=%{http_code}\n' -X POST http://127.0.0.1:18081/api/v1/demo/reset
{"error":{"code":"AUTH_REQUIRED","message":"Authentication is required.","requestId":"22eb9669-70e4-479b-9273-6b21b0fee56a"}}
demo_http=401

$ docker exec goalroute-runtime-db-smoke python -c '... openapi ...'
openapi paths 35 operations 42
```

结论：

- `/api/v1/ready` 200 说明 runtime 镜像能连真实 PostgreSQL 并完成应用启动后的就绪检查，不只是进程存活。
- `APP_ENV=production` 下 diagnostics 返回 404，符合 `_ensure_local` 守卫。
- 演示写入路由在未带身份时返回 401（`AUTH_REQUIRED`）；本次没有构造身份去验证 `DEMO_DATA_ENABLED=false` 的 404 分支，不写成已验证。
- OpenAPI 仍是注册态 `35/42`；对外冻结口径 `33/40` 不因此移动。
- 首轮 `curl --retry-all-errors` 在 uvicorn 尚未监听时收到一次 `Empty reply from server`，随后重试成功；应用日志显示各路由最终均为预期状态码。
- 一次性容器与 `goalroute_runtime_smoke_*` scratch 库均已清理，复查为空；核心 5 容器仍 healthy，`8080/api/v1/ready` 200。

## 8. 未关闭项

- 生产目标环境、域名/TLS、反向代理、多 worker、APM/日志聚合、备份策略仍缺，B 档设计不因本镜像自动落地。
- 镜像未打仓库标签、未推送、未签名、未做漏洞扫描。
- `python:3.12-slim` 未固定 digest，pip 工具链 CVE 处理仍是发布流程待办；本次只把依赖分层与运行冒烟收口。
