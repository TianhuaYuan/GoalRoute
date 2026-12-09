# 2026-11-20 单命令隔离库后端测试（GR-T-165）

## 1. 交付

- `scripts/test-backend.ps1`：一条命令在临时 PostgreSQL 库中运行 `alembic upgrade head` + `python -m pytest -q tests`，结束后删除临时库。
- `backend/scripts/scratch_db.py`：供上述脚本调用的 create/drop helper；数据库名只允许 `[a-z0-9_]+`，凭据只从环境变量读取、不打印。

## 2. 隔离与安全

- 从运行中的 `goalroute-backend` 容器读取 `DATABASE_URL`，推导 `/postgres` 管理库和唯一 scratch 库名 `goalroute_test_<UTC时间戳>`。
- 所有数据库操作与测试都在 `docker run --rm` 的一次性容器内完成；不停止运行栈、不占用固定容器名、不读写 `goalroute_dev` 业务数据。
- 使用 `finally` 保证测试失败时也尝试 drop scratch 库；脚本输出不包含口令。

## 3. 实测

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/test-backend.ps1
```

实际读数：

```txt
[db] scratch created
[1/2] running: alembic upgrade head + python -m pytest -q tests
228 passed, 1 warning in 77.38s (0:01:17)
[2/2] cleaning scratch database
[db] scratch dropped
[ok] backend suite passed on an isolated scratch database
EXIT=0
```

原始输出：[`run.txt`](run.txt)。随后查询 `pg_database` 无 `goalroute_test_%` 残留；运行栈 `/api/v1/ready` 仍返回 200。

首次实现用 `docker run ... python -c '<inline code>'`，在 Windows PowerShell 参数传递中双引号被吞，Python 报 `SyntaxError: '(' was never closed`；改为仓库内 helper 脚本后重跑通过。这是本脚本保留独立 helper 的原因。

## 4. 复核

- `ruff check .` → `All checks passed!`
- `mypy app` → `Success: no issues found in 51 source files`
- `python scripts/scan_secrets.py` → 0 findings

## 5. 边界

- 只覆盖本机后端全量测试；不运行前端、不启动生产/共享环境、不打开演示数据写入开关。
- 冻结口径仍为 2026-11-16 的 224；228 只记为本机实测。
