# Handoff: 开发依赖 httpx2 → httpx

## 1. Task Information

- Task ID: httpx-dev-dependency
- Task Name: 将 `[project.optional-dependencies] dev` 中的 `httpx2` 换成标准 `httpx`
- Related Issue: 程序总负责人在 ALLOW 壳合并后的可选跟进（PR #9 → `main` `5cfd4f5`）
- From Role: 后端
- To Role: 程序总负责人
- Date: 2026-11-03

## 2. Git State

- Repository: https://github.com/TianhuaYuan/GoalRoute
- Branch: `cursor/replace-httpx2-with-httpx-fcf0`
- Base: `origin/main` `5cfd4f5`（`feat: ALLOW FastAPI 工程壳（仅健康检查）`）
- HEAD Commit: 本交接与 `backend/pyproject.toml` 同一提交
- Working Tree: clean after that commit
- Remote Sync Status: 推送后打开 PR，不合并

## 3. Task Objective

### Goal
用与 FastAPI 0.162 / Starlette `TestClient` 兼容的标准 `httpx` 替换非标准 `httpx2`。

### Acceptance Criteria
- [x] `dev` 额外依赖为 `httpx>=0.27,<1`，仓库内不再出现 `httpx2`
- [x] `tests/api/test_health.py` 在该依赖下通过
- [x] 不注册 §5.2 路由，不添加 Alembic / Proposal / Confirm

### Out of Scope
路由、ORM、迁移、Compose 行为、根目录 README 与 `docs/PROJECT_STATUS.md`。没有 lock 文件，安装说明也未写 `httpx2`，故未改 README。

## 4. Progress

### Completed
- `backend/pyproject.toml` 的 `dev` 额外依赖已改为 `httpx>=0.27,<1`。

### Remaining
- 程序总负责人审查合并。合并前不要自行 merge。

## 5. Changes

### Modified Files
- `backend/pyproject.toml`：`httpx2>=2.16.0,<2.17` → `httpx>=0.27,<1`
- 本交接

### Key Decisions
- 上界 `<1` 对齐 FastAPI 0.162 `standard` 额外依赖里的 `httpx>=0.23.0,<1.0.0`。httpx 1.x 曾去掉 `BaseTransport`，Starlette `TestClient` 会导入失败。
- 下界 `0.27` 落在该区间内，并覆盖当前 PyPI 稳定版 `0.28.1`。本次解析结果为 `httpx==0.28.1`、`starlette==1.10.0`、`fastapi==0.162.0`。
- 导入 `TestClient` 时 Starlette 会发 `StarletteDeprecationWarning`，提示改用 `httpx2`。按本任务保留标准 `httpx`，不把该警告滤掉，也不把 `httpx2` 加回依赖。默认 pytest 仍为通过。

## 6. Verification

### Commands Executed

本环境没有 `python` 可执行文件（仅有 `python3` 3.12.3）。创建 venv 前安装了 `python3.12-venv`（缺 ensurepip）。实际命令：

```bash
cd backend
python3 -m venv .venv
.venv/bin/pip install -e '.[dev]'
.venv/bin/python -m pytest tests/api/test_health.py -v
```

### Results

```text
============================= test session starts ==============================
platform linux -- Python 3.12.3, pytest-9.2.0, pluggy-1.7.0 -- /workspace/backend/.venv/bin/python
cachedir: .pytest_cache
rootdir: /workspace/backend
configfile: pyproject.toml
plugins: anyio-4.16.0
collecting ... collected 5 items

tests/api/test_health.py::test_health_liveness PASSED                    [ 20%]
tests/api/test_health.py::test_ready_unavailable_without_database PASSED [ 40%]
tests/api/test_health.py::test_openapi_lists_only_health_and_ready PASSED [ 60%]
tests/api/test_health.py::test_block_paths_are_absent PASSED             [ 80%]
tests/api/test_health.py::test_route_modules_and_schema_stay_empty PASSED [100%]

=============================== warnings summary ===============================
.venv/lib/python3.12/site-packages/fastapi/testclient.py:1
  /workspace/backend/.venv/lib/python3.12/site-packages/fastapi/testclient.py:1: StarletteDeprecationWarning: Using `httpx` with `starlette.testclient` is deprecated; install `httpx2` instead.
    from starlette.testclient import TestClient as TestClient  # noqa

-- Docs: https://docs.pytest.org/en/stable/how-to/capture-warnings.html
========================= 5 passed, 1 warning in 0.10s =========================
```

解析版本：`httpx==0.28.1`，`fastapi==0.162.0`，`starlette==1.10.0`，`pytest==9.2.0`。

### Not Verified
- 本环境没有 Docker。`docker compose up`、镜像构建，以及 `/api/v1/ready` 在真实 MySQL 上返回 200，仍为 **Not Verified**。本次未改 ready 实现。

## 7. Known Issues

- Starlette 1.10 在使用标准 `httpx` 时发出弃用警告。pytest 默认不因此失败。若以后把 `DeprecationWarning` 当作错误，健康检查收集阶段会失败，除非改回 `httpx2` 或显式过滤该警告。

## 8. Next Steps

1. 程序总负责人审查并决定是否合并。不要自行 merge。
2. 在明确允许注册 §5.2 之前，不要添加 auth/goals/tasks 路由。
3. BLOCK 解除前不要添加正式 Alembic revision、Proposal 或 Confirm Apply。

## 9. Instructions for Next Agent

- 阅读 `AGENTS.md` 与本交接。依赖替换只动 `backend/pyproject.toml`。
- 不要把 `httpx2` 加回，除非程序总负责人明确改口接受 Starlette 当前偏好的包名。
- 不得丢弃未提交修改。
