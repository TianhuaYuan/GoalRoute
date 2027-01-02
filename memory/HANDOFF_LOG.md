# HANDOFF_LOG — 跨会话里程碑交接记录

> 维护规则：**顶部追加**，现行表仅留近 **10** 条，溢出按月移入 [`archive/`](archive/README.md)（`YYYY-MM_交接记录归档.md`）。
> 单条预算：**≤ 10 行**，六字段齐备；分支内中断临时交接仍用 `docs/active/HANDOFF.json`（合入 `main` 前删除）。
> 「实测验证」只写真实跑过的命令与结果；未跑项一律写 `Not Verified`。

## [2027-01-02 14:00] 补充毕设权威资料入仓（`docs/thesis/proposal/`）并同步记忆
- **做了什么**：经负责人授权，将开题报告 v3、12/7 导师线上检查对话记录与系形成性评价表 v2 收入 `docs/thesis/proposal/` 并补索引 `README.md`，新增 `P-治理-05`（对齐 1/17 交付红线与导师控制层要求）并刷新 `STATE.md` 与看板基线至 `d8f1179`，便于跨设备拉仓开发讨论。
- **实测验证**：`harness_check.py --strict-main`、`memory_check.py`、`scan_secrets.py` 与 `check_commit_msg.py` 全绿（9/9 + 9/9 + 0 发现 PASS，入口包 12,174/30,720 B）；本轮未改代码，未重跑 `pytest`/`vitest`（沿用 PR #275 实测基线）。
- **未完成与阻塞**：`T02`（`agui` 卡片挂载 + WS 契约补录）、`T03`（启用本地 `.githooks/`）与 `:8080` 浏览器直连走查待后续推进；生产部署维持 **BLOCK**。
- **本轮未做**：未修改 `backend/`、`frontend/`、`.env` 及 `PROTECTED_MANIFEST.txt` 锁定的 183 项既有证据；未上传含他人隐私的导师分配名单或与开发无关的模板/知网手册。
- **同步更新**：`docs/thesis/proposal/{README.md,2026-12-07-线上检查对话记录.md,袁天华_毕业设计开题报告v3.docx,软件工程系2027届毕业设计形成性评价_v2（2026-11-04）.xlsx}`、`memory/{STATE,PITFALLS,HANDOFF_LOG}.md`、`plans/2026-12_现行看板.md`。
- **下个会话第一件事**：新设备克隆后先配 `.env`、跑 `repo_facts.py` 与 `memory_check.py`，读必读三份与 `docs/thesis/proposal/README.md`，再围绕 2027-01-17 交付红线推进收尾。

## [2027-01-02 11:36] 完成 `T01` `/v2` 真实模型联调与 Mode 3 红队审查（`VERDICT: PASS`）并合入 `main`
- **做了什么**：在 `feat/t01-v2-real-model-e2e` 修复 `docker-compose.yml:99` 与默认 `CORS_ORIGINS`（补 `:8080`）、统一 WS/HTTP 确定性 `uuid5` 幂等键、新增 WS `Origin` fail-closed 校验与 `RUN_ERROR` 异常脱敏、`confirm.py` 补 `Goal.user_id` 校验、`edge.conf` 补 WS 升级头与 150s 超时；前端修复 `streamReply` 区分传输错误与服务端 `RUN_ERROR`、`confirmProposal` 泛化 503 保键与锁覆盖 `refresh()`、IME 守卫、跨会话流隔离及 `plan_review` 卡片；完成 Mode 3 独立红队审查（首轮 `REJECT` 3 项 Blocker 全修后复审 `VERDICT: PASS`），删除临时计划并建 PR 合入 `main`。
- **实测验证**：真实 `api.deepseek.com`/`deepseek-flash` 后端探针 `2/2`（chat `1.83s`/plan `4.23s`，0 回退）+ 浏览器 `/v2`（`1440x900`）全链路注册建目标→真实模型 2 阶段 4 任务方案→`应用变更`→刷新回读→WS 流式对话→内联确认卡片→`确认保存`→刷新回读（0 console 错）；`ruff` 0 错、`mypy` 132 文件 0 错、隔离 PG `pytest` 488/488；Vitest 58/58（475/475）、9/9 审美零命中、mock/api 双构建、`harness --strict-main`/`memory_check`/`scan_secrets` 全绿。`edge` TLS/WSS 与 `:8080` 浏览器直连为 `Not Verified`。
- **未完成与阻塞**：`T02`（`agui` 卡片挂载）、`T03`（启用本地 `.githooks/`）与 `14-接口契约总表.md` WS 条目待后续推进；生产部署保持 **BLOCK**。
- **本轮未做**：未改冻结学术区与 `.env`；未将 `edge.conf` 改为 `map` 条件升级。
- **同步更新**：`docker-compose.yml`、`infra/nginx/conf.d/edge.conf`、`backend/app/services/{ag_ui/goalroute_topic.py,confirm.py}`、`backend/tests/api/test_agent_ws.py`、`frontend/src/{confirmation-keys.ts,features/assistant/*,features/workspace/*,features/goals/LivingRouteView.tsx}`、`plans/2026-12_现行看板.md`、`memory/{STATE,EXPERIMENTS,HANDOFF_LOG}.md`（删 `docs/active/01-v2真实模型联调与确认流审查.md`）。
- **下个会话第一件事**：读必读三份并跑 `repo_facts.py` 与 `memory_check.py`，按看板推进 `T02`（评估并挂载 `agui` 生成式卡片 + 补录 WS 契约）或 `T03`。

## [2026-12-28 17:42] 完成全站前端审美重构（`T08`）、清理收口并同步 GitHub
- **做了什么**：按 `porter-frontend-aesthetics` 与 `D17` 收口全站前端至单一 `tokens.css`（默认浅色 + 暗色达标）、清零 `shared/agent-ui/` 等 45 个炫技残留与裸原生控件、补齐 `Button` `ghost`/`outline` `text-foreground` 并新增 9 项零命中门禁；清理 `.impeccable/`、`backend/.{deepeval,mypy_cache,pytest_cache,ruff_cache}/`、规范 22 个改动文件为 LF、删除临时计划 `docs/active/01-全站前端审美重构.md`，并同步 `ADR-0014`/`01-项目现状.md`/`frontend/AGENTS.md`、看板 `T08` `[x]` 与本台账。
- **实测验证**：`frontend_aesthetics_check.py` 9/9 PASS（0 命中）；Vitest 58/58（473/473）PASS；`npm run build` 与 `VITE_DATA_SOURCE=api npm run build` 均 PASS；`harness_check.py --strict-main` 9/9、`memory_check.py` 9/9、`scan_secrets.py` 0 发现；Chromium `1440x900` 浅/深色与 `390x844` 移动端覆验 `/v2`、`/login`、`/goals`、`/dashboard`、`/tasks`、`/board`、`/planning` 均 0 console 错、0 横向溢出；后端全量 `pytest` 交由 GitHub CI 实跑，本地 `make up` 为 `Not Verified`。
- **未完成与阻塞**：`T01`（真实模型联调与确认流 Mode 3 红队审查）、`T02`（`agui` 卡片挂载）与 `T03`（启用本地 `.githooks/`）待后续推进；生产部署维持 **BLOCK**。
- **本轮未做**：未改 `backend/` 源码、冻结学术区（`docs/thesis/`、`docs/demo/`、`docs/testing/evidence/`）与 `.env`；未将 `frontend_aesthetics_check.py` 接入远端 CI（仅本地脚本 + Vitest 门禁已随 `npm test` 入 CI）。
- **同步更新**：`frontend/src/**`、`frontend/AGENTS.md`、`scripts/frontend_aesthetics_check.py`、`docs/01-项目现状.md`、`docs/decisions/{0014,0017}-*.md`、`plans/2026-12_现行看板.md`、`memory/{STATE,DECISIONS,PITFALLS,HANDOFF_LOG}.md`（删 `docs/active/01-全站前端审美重构.md`）。
- **下个会话第一件事**：读必读三份并跑 `repo_facts.py` 与 `memory_check.py`，推进 `T01`（真实 OpenAI 兼容模型联调 `/v2` + Mode 3 红队审查）。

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
