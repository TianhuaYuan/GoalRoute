# HANDOFF_LOG — 跨会话里程碑交接记录

> 维护规则：**顶部追加**，现行表仅留近 **10** 条，溢出按月移入 [`archive/`](archive/README.md)（`YYYY-MM_交接记录归档.md`）。
> 单条预算：**≤ 10 行**，六字段齐备；分支内中断临时交接仍用 `docs/active/HANDOFF.json`（合入 `main` 前删除）。
> 「实测验证」只写真实跑过的命令与结果；未跑项一律写 `Not Verified`。

## [2026-12-28 16:40] 修复跨周容量测试失败并补录 CI 实测与 `P-工程-04`
- **做了什么**：将 `test_confirm.py`、`test_security_negative.py`、`test_tasks_execution.py`、`test_authz_matrix.py` 中调用 `planning-attempts` 的硬编码 `"2026-12-31"` 改为 `today + 60d`，并为 `test_confirm.py` 补全 `201` 断言；登记 `P-工程-04` 并刷新 `STATE.md` 与本交接记录。
- **实测验证**：本地 `ruff check .` 0 错、`mypy` 132 文件 0 错、`design_plan`+`evaluate_commands` 复现旧 1200>600 报错且新相对日期通过（`INITIAL` 4 diffs / `ADJUSTMENT` 7 diffs）；`harness_check.py` / `memory_check.py` / `scan_secrets.py` 全绿；本地 PG 未启动（交由 GitHub Actions CI 实测全量 `pytest`）。
- **未完成与阻塞**：`/v2` 真实 OpenAI 兼容模型联调与确认流 Mode 3 红队审查未做（`T01`）；`agui` 生成式卡片未挂载（`T02`）；生产部署保持 **BLOCK**。
- **本轮未做**：未改 `backend/app/` 生产代码与规划引擎算法（`design_plan` Q1 拒绝属既有设计）；未改 `test_auth_goals.py` 与 `test_hard_boundaries.py` 的字面日期用例；未动冻结学术区与 `.env`。
- **同步更新**：`backend/tests/api/{test_confirm,test_security_negative,test_tasks_execution}.py`、`backend/tests/security/test_authz_matrix.py`、`memory/{STATE,PITFALLS,HANDOFF_LOG}.md`。
- **下个会话第一件事**：读必读三份并跑 `repo_facts.py` 与 `memory_check.py`，按看板推进 `T01`（真实模型联调 + Mode 3 审查）或 `T03`（启用 Hooks 与本地依赖同步）。

## [2026-12-28 16:30] 搭建项目记忆五件套、现行看板与只读体检脚本
- **做了什么**：拉取远端最新 `main`（`b668008`→`d6f51a9`），在 `chore/project-memory` 新增 `memory/` 五件套与 `archive/`、`plans/` 唯一现行看板与归档骨架、`GEMINI.md`、`docs/decisions/0016-项目记忆与计划看板体系.md` 及 `scripts/memory_check.py`，并联动 `AGENTS.md`、`Makefile`、`.githooks/pre-commit`、`scripts/harness_check.py` 与 CI。
- **实测验证**：`harness_check.py --strict-main` 9/9 PASS；`memory_check.py` 9/9 PASS（入口包 8.7 KB / 30 KB 上限）；暂存后复跑 `scan_secrets.py`（见本次 PR 验证记录）；Docker 栈、`pytest`、`vitest`、`vite build` 为 `Not Verified`。
- **未完成与阻塞**：`/v2` 真实 OpenAI 兼容模型联调与确认流 Mode 3 红队审查未做（`T01`）；`agui` 生成式卡片未挂载（`T02`）；生产部署保持 **BLOCK**。
- **本轮未做**：未改 `backend/`、`frontend/`、`docs/thesis/`、`docs/demo/`、`docs/testing/evidence/` 与 `.env`；未动本地 `git config core.hooksPath`；未做依赖安装或启动容器。
- **同步更新**：`AGENTS.md`、`GEMINI.md`、`docs/01-项目现状.md`、`docs/decisions/0016-项目记忆与计划看板体系.md`、`memory/*`、`plans/*`、`scripts/memory_check.py`、`scripts/harness_check.py`、`Makefile`、`.githooks/pre-commit`、`.github/workflows/ci.yml`。
- **下个会话第一件事**：按 `AGENTS.md` 读必读三份并跑 `scripts/repo_facts.py` 与 `scripts/memory_check.py`，确认 `T01`（真实模型联调 + Mode 3 红队审查）或 `T03`（启用 Hooks + 依赖同步 + 全量测试）。
