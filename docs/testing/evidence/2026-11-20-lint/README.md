# 2026-11-20 全仓 lint 口径收口（GR-T-164）

## 1. 背景

A6 独立集成复核指出：CI 只跑 `ruff check app tests` 通过，但全仓 `ruff check .` 仍有 9 处 `I001`（`backend/alembic/env.py` 与 `0002`～`0009` 八个迁移文件的 import 排序）。这不改变产品行为，但留下两种 lint 口径。

## 2. 改动

- 用 `ruff check . --fix` 修正 9 处 import 排序；复核 `ruff check .` → `All checks passed!`。
- `.github/workflows/ci.yml` 的 backend job：Lint 从 `ruff check app tests` 改为 `ruff check .`，与本次实测口径一致。
- `docs/ai/TASK_LEDGER.md`：U-04/U-06 由 `PENDING_VALIDATION` 改为「已证据（PR #47 + 2026-11-20 进程级补证）」，消除与 `p1-closure-gaps.md` §10 的口径冲突。
- `docs/ai/GRADUATION_COMPLETION_PLAN.md`：补记 2026-11-20 本机 228 passed 与全仓 lint 0 错，同时声明冻结口径仍为 2026-11-16 的 224，不移动。

## 3. 实测

隔离 scratch 库 `goalroute_linttest`，一次性容器执行：

```bash
alembic upgrade head
python -m pytest -q tests
ruff check .
mypy app
```

实际读数：

```txt
228 passed, 1 warning in 90.92s (0:01:30)
All checks passed!
Success: no issues found in 51 source files
EXIT=0
```

原始输出：[`full-check.txt`](full-check.txt)。scratch 库已删除；运行栈与 `goalroute_dev` 未受影响。

## 4. 边界

- 仅 import 排序与 CI/文档口径变更；不新增依赖、不改运行行为、不新增错误码。
- 冻结口径未移动；228 只记为本机实测。
- 生产/共享环境仍 BLOCK；未验证项仍保持原状。
