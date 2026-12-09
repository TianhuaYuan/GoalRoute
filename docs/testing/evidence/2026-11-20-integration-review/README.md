# 2026-11-20 独立集成审查重跑（GR-T-163）

## 1. 范围与身份

- 工作树：`D:/Project/graduation project/GoalRoute-backend`，分支 `dev/backend-plan-20261120`，审查时 HEAD `16b86e6`（完整 `16b86e66200a813a0c1229f3107a4d818dd69b28`）。
- 审查角色：本机独立集成审查**复核代理**（只读），按 `docs/decisions/p1-closure-gaps.md` §5 门槛 4 与 `docs/testing/STRATEGY.md` 回报口径执行。
- 环境：独立实验容器 `goalroute-review-lab`，scratch 库 `goalroute_reviewtest`，挂载本分支 `backend/` 到 `/app`；未使用、未启停 `goalroute-backend` / `goalroute-db` / `goalroute-frontend`；未读取真实 `.env`。
- 这不是外部验收或用户验收；只覆盖**本机开发环境与设计基线**。

## 2. 结论

**本机独立集成审查：条件 READY。**

依据：后端全量、专项、静态检查、迁移、契约集合与密钥扫描均通过；A1–A5 证据与代码/命令基本一致；复核提出的 4 项 Fail 已修正。边界见 §5。

## 3. 执行读数

| 项 | 命令（容器内除注明外） | 实际结果 |
| --- | --- | --- |
| 仓库状态 | `git rev-parse HEAD` / `git branch --show-current` / `git log 95c0752..HEAD` | HEAD `16b86e6`；分支 `dev/backend-plan-20261120`；7 个提交；审查时工作树干净 |
| 后端全量 | `python -m pytest -q tests` | `228 passed, 1 warning` |
| 专项 | `python -m pytest -q tests/api/test_confirm.py tests/api/test_concurrency.py tests/api/test_u12_same_source_gaps.py tests/security/test_u13_parameters.py tests/api/test_openapi_contract.py` | `25 passed, 1 warning` |
| 静态 | `ruff check app tests && python -m mypy app` | `All checks passed!` / `Success: no issues found in 51 source files` |
| 迁移 | `python -m alembic current` | `0009_model_settings_audit (head)` |
| 契约 | `test_openapi_contract.py` 与 `/openapi.json` | 本机 35 路径 / 42 操作精确匹配；对外 33/40 为扣除 demo seed/reset 后的文档口径 |
| 密钥扫描 | `python scripts/scan_secrets.py`（宿主） | `.env` 未跟踪；1471 tracked files；66 allowlisted；0 findings；`PASS` |

原始输出：

- [`git-state.txt`](git-state.txt)
- [`pytest-full.txt`](pytest-full.txt)
- [`pytest-special.txt`](pytest-special.txt)
- [`static-checks.txt`](static-checks.txt)
- [`alembic-current.txt`](alembic-current.txt)
- [`secret-scan.txt`](secret-scan.txt)

## 4. 复核发现与修正

| 编号 | 复核发现 | 处理 |
| --- | --- | --- |
| F1 | A5 README 写 `tracked files: 1467`，实际证据文件为 `1471` | 已订正 README，并与 `scan-pass.txt` 对齐 |
| F2 | A1 README 引用关键读数，但原始输出文件只有片段；实验 B 无原始输出 | 已用同一组脚本在新建 `goalroute-kill9-lab` + scratch 库完整重跑，补齐 `lab/kill9-*.txt`、`lab/loss-*.txt`、`lab/kill9-fire-full.log`；README 增加「复核重跑」节 |
| F3 | `p1-closure-gaps.md` 仍写 I-03 需契约变更/待裁定，与 `D-2026-11-20-01` 矛盾 | 逐处改为「不新造公共错误码、不发起契约变更」，历史时点加注后续裁定 |
| F4 | `TASK_LEDGER.md` / `PROJECT_STATUS.md` 仍写「未 commit/push」 | 改为「已在本分支提交至 `16b86e6`（共 7 提交，未 push）」 |

复核另列出 P3（无日期的 `0004/214` 旧数字）等建议；带明确日期的历史时点记录按台账规则保留原数字，不改写。CI `ruff check app tests` 口径通过后，全仓 `ruff check .` 的 9 处 I001 已于同日修复并统一 CI 口径，见 [`2026-11-20-lint`](../2026-11-20-lint/README.md)（`GR-T-164`）。

## 5. 边界与 Not Verified

- 不是外部验收；不等于 P1 对外关闭；不解除生产、共享、未知环境 BLOCK。
- 闸 4 仍为「已签-条件关闭（替代证据）」，**未做人工 UI 点检**，不写「已完成 UI 联调」。
- 人工 UI 点检、U-12 跨时区人工复核、`docs/security/security-report.md` §7 残余风险、前端 `DetailSpine.tsx:31` 硬编码 `DUE_SOON_DAYS = 3`、历史证据包中两份脱敏文件原始 blob，均保持 `Not Verified`。
- 本次未重跑真实模型评测和演示数据写入链；相关结论仍按各自时点证据引用。
- 同步决策：`D-2026-11-20-02`（本机独立集成审查重跑）。

## 6. 清理

实验容器 `goalroute-review-lab` 与 scratch 库 `goalroute_reviewtest`、A1 复核容器 `goalroute-kill9-lab` 与 scratch 库 `goalroute_kill9` 在证据保存后清理；运行栈与 `goalroute_dev` 开发库未受影响。
