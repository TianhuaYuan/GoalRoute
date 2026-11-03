# Handoff: ALLOW FastAPI 工程壳

## 1. Task Information

- Task ID: backend-allow-shell
- Task Name: ALLOW FastAPI 工程壳（health ± ready）
- Related Issue: 程序总负责人发令；治理包已在 `main`（`e1dd4ef`）
- From Role: 后端
- To Role: 程序总负责人
- Date: 2026-11-03

## 2. Git State

- Repository: https://github.com/TianhuaYuan/GoalRoute
- Branch: `cursor/backend-allow-shell-f863`
- Base: `origin/main` `e1dd4ef`（`docs: 有条件确认 API 骨架 §5.2（仍不注册路由）`）
- HEAD Commit: 本交接与工程壳同一提交
- Working Tree: clean after that commit
- Remote Sync Status: 推送后打开 PR，不合并

## 3. Task Objective

### Goal
按 `docs/design/api-skeleton.md` §4 / §5.1 落地第一份 ALLOW 壳：目录骨架、健康检查、Compose/MySQL、pytest。

### Acceptance Criteria
- [x] `GET /health` 与 `GET /api/v1/health` → 200 `{"status":"ok"}`
- [x] `GET /api/v1/ready`：数据库不可达时 503
- [x] OpenAPI 只有上述三条 GET
- [x] 无正式 Alembic revision，无 Proposal / Confirm / §5.2 路由
- [x] pytest 通过，命令与结果写入本文件和 PR

### Out of Scope
§5.2 虽已有条件确认，文档写明注册前不得改 `backend/` 去承载这些路径。正式 Alembic、Proposal 持久化、Confirm Apply 仍为 BLOCK。

## 4. Progress

### Completed
- `backend/` 空模块包 + 同步 Session 工厂 / settings
- 只注册 health 与 ready
- `docker-compose.yml`（api + mysql，无 Redis）与 `.env.example`
- `backend/tests/api/test_health.py`

### Remaining
- 程序总负责人审查合并。合并前不要自行 merge。
- 有 Docker 时再验证 ready 200。

## 5. Changes

### Modified Files
- `backend/**`：ALLOW 壳与健康检查测试
- `docker-compose.yml`、`.env.example`
- 本交接

### Key Decisions
- SQLAlchemy 2.0.55（`<2.1`），不用 SQLModel。PyMySQL + `cryptography` 仅用于 MySQL 8 `caching_sha2_password`。
- `alembic.ini` 只是禁用说明，没有 `versions/`。
- `app/models.Base` 无映射表。
- §5.2 路径不创建、不注册（对齐 `e1dd4ef`）。

## 6. Verification

### Commands Executed

```bash
cd backend
python3 -m venv .venv
.venv/bin/pip install -e ".[dev]"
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

============================== 5 passed in 0.07s ===============================
```

OpenAPI paths: `/health`, `/api/v1/health`, `/api/v1/ready`.

### Not Verified
- 本环境没有 Docker。`docker compose up`、镜像构建，以及 `/api/v1/ready` 在真实 MySQL 上返回 200，均为 **Not Verified**。无库时的 503 已由 TestClient 覆盖。

## 7. Known Issues

- 根目录 `README.md` 与 `docs/PROJECT_STATUS.md` 仍由程序总负责人维护，本 PR 不改。合并后状态页仍可能写“没有应用源码”。
- U-13 Cookie / CSRF 参数未实现（`app/core/security.py` 为空占位）。

## 8. Next Steps

1. 程序总负责人审查并决定是否合并。不要自行 merge。
2. 在明确允许注册 §5.2 之前，不要添加 auth/goals/tasks 路由。
3. BLOCK 解除前不要添加正式 Alembic revision、Proposal 或 Confirm Apply。

## 9. Instructions for Next Agent

- 阅读 `AGENTS.md`、`docs/design/api-skeleton.md` §5.1–§5.3（含 `e1dd4ef` 对 §5.2 的有条件确认）。
- 健康检查壳已在本分支。不要再开一份平行壳，也不要把 §5.2 路径加进本壳。
- 不得丢弃未提交修改。
