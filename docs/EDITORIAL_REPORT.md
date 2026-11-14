# 文档总编校对报告

> 角色：文档总编 agent（仅改 `docs/`，不改业务代码，不自行合入 `main`）。
> 工作树：`GoalRoute-wt-editor`，分支 `docs/editorial-consistency`，基线 `origin/main` `d673bbb`（校对开始时为 `3daa694`，期间主干前进 9 个提交 #88–#98，已 rebase 并重新实测）。
> 校对日期：2026-11-04（Asia/Shanghai）。
> 口径约束（用户 2026-11-04 追加）：**不删减任何功能描述、章节、证据或历史文件**；只修错误数字、失效链接、过期表述；重复状态快照保留并在最新一份顶部加标注。

## 1. 校对方法与实测命令

| 项 | 命令/方法 | 结果 |
| --- | --- | --- |
| 后端全量测试 | `docker exec goalroute-backend python -m pytest -q` | `110 passed` |
| 提案生命周期 | `python -m pytest -q tests/api/test_planning_proposals.py` | `12 passed` |
| 确认与恢复 | `python -m pytest -q tests/api/test_confirm.py` | `10 passed` |
| 真实库约束负例 | `python -m pytest -q tests/db/test_schema_constraints.py` | `7 passed` |
| provider 专项 | `python -m pytest -q tests/test_planning_provider.py` | `14 passed` |
| 迁移版本 | `psql -c "select version_num from alembic_version"` | `0004` |
| 表数量 | `information_schema.tables`（public） | `11`（含 `alembic_version`，业务表 10） |
| OpenAPI | `GET http://127.0.0.1:8000/openapi.json` | `26 paths / 31 operations` |
| 前端用例（静态） | 正则统计 `frontend/src/**/*.test.ts*` 的 `it/test(` | `9 files / 53 cases` |
| 覆盖率 | 容器内无 `coverage` 模块，无法复测 | 沿用基线记录 `2177 / 197 / 91%` |
| 链接扫描 | `docs/` + `README.md` 共 605 条 Markdown 相对链接，逐个 `Test-Path` | 断链 3 条；另有 11 条绝对 `file:///` 链接（目标存在但跨机器不可用，见 §5） |
| 文档规模 | `docs/**/*.md` | 校对前 100 个；新增 2 个后 102 个 |

## 2. 检查项与结果

共 **40 项**，全部有结论；其中「通过」30 项、「修正」8 项（对应 §3 的八例）、「打回/待其他线」2 类（治理条目与占用文件，见 §8）。

### A. 数字一致性（12 项）

| 编号 | 检查项 | 结果 |
| --- | --- | --- |
| A1 | 后端测试数（109/110） | 实测 `110`；可编辑文档已改，见 §3-② |
| A2 | 前端用例数（52/53） | 最近记录 `52 passed`；源文件静态 `53`，差异 1 条已标注 |
| A3 | 覆盖率（199/197） | 基线最新为 `197 missed`；`docs/thesis/04-evaluation.md` 已改 |
| A4 | 迁移版本（0001→0004） | 一致，`0004 (head)` |
| A5 | 表数（11 张 / 10 业务） | 一致 |
| A6 | OpenAPI 26 路径 / 31 操作 | 一致 |
| A7 | 分文件用例数 | 12 / 10 / 7 / 14 全部实测一致（约束类 6→7 已改） |
| A8 | 开发库快照体积 | `docs/thesis/02` 的 `144171` 与实测 `52974` 不符，已改并保留旧值 |
| A9 | 阈值/时限数字（60/120/150 秒） | 文档已注明「非已批定值」，不另造数字 |
| A10 | PR 编号引用 | `#41/#42/#46/#47/#48–#50/#68–#71/#81–#84/#86` 与台账一致 |
| A11 | 版本令牌示例（`sv-2`） | 与端到端记录一致 |
| A12 | 覆盖率门槛 | 文档一致声明「不设门槛」，CI 不卡覆盖率 |

### B. 状态表述（8 项）

| 编号 | 检查项 | 结果 |
| --- | --- | --- |
| B1 | 四道闸状态 | 可编辑文档已对齐 `D-2026-11-03-16` / `D-2026-11-04-01`；`docs/ai/*` 仍过期，打回（§8） |
| B2 | Confirm Apply | 本机已关闭、非本机 BLOCK，表述统一 |
| B3 | Proposal 持久化 | 同上 |
| B4 | 2026-11-13 原型节点 | Mock 走查已完成、节点验收待用户确认，未写成已验收 |
| B5 | 生产/共享环境 | 全仓统一保持 `BLOCK` |
| B6 | P1 是否整体关闭 | 未整体宣布关闭；仅逐项建议 |
| B7 | E2E | 保持 `Not Verified`，写明卡点 |
| B8 | 人工 UI 点检 | 未做，未写成已完成联调 |

### C. Mock 与真接口（4 项）

| 编号 | 检查项 | 结果 |
| --- | --- | --- |
| C1 | Mock 结果是否标 Mock | `docs/thesis/04`、`planner-eval` 均显式「仅 mock」 |
| C2 | 真实 provider 状态 | 2026-11-13 #178 已接入 DeepSeek（本机 `.env`）；文档保留「mock 结果标 mock」口径，真实评测数字另见证据目录 |
| C3 | Mock 能否充当 Confirm Pass | 所有可编辑文档一致禁止 |
| C4 | API 模式写入走查 | 保持 `Not Verified`，无截图冒充 |

### D. 链接与引用（4 项）

| 编号 | 检查项 | 结果 |
| --- | --- | --- |
| D1 | 相对路径可解析 | 修复 3 条（`planner-v1.md`），主干 #91 恢复 1 条；剩 3 条断链 + 11 条绝对路径，见 §5 |
| D2 | 锚点 | 未发现失效锚点（仓内锚点均为同文件小节名） |
| D3 | 引用未入库/被删文件 | `docs/00-project-brief.md` 两处已加「未入库」注记 |
| D4 | 目录索引与实际文件 | `docs/testing/README.md` 索引条目全部存在 |

### E. 术语与编号（6 项）

| 编号 | 检查项 | 结果 |
| --- | --- | --- |
| E1 | R1–R12 | 全仓写法统一，无 R13 或断号 |
| E2 | U 系列 | 定义集中在 `detailed-design-decision-log.md`；U-10 状态拆分已修（§3-⑤） |
| E3 | I 系列范围 | 发现口径不一：`I-01–I-09`（P1）与 `I-01–I-11`（全部）并存，已在 `docs/glossary.md` 说明，不改历史文档正文 |
| E4 | D-系列编号 | 唯一，无重号 |
| E5 | 图表编号 | `docs/thesis/figures/fig4-1…4-4、fig6-1` 连续无缺口 |
| E6 | 术语表 | 新增 `docs/glossary.md` |

### F. 快照与冗余（4 项）

| 编号 | 检查项 | 结果 |
| --- | --- | --- |
| F1 | 重复状态快照 | **标注 8 处**，未删任何一段 |
| F2 | 过期「临时说明」 | 改为「进行中 + 负责线 + 判据」，未删条目 |
| F3 | 历史证据文件 | 全部保留：`handoffs/`、`decisions/`、`reviews/`、`testing/evidence/` |
| F4 | 功能描述完整性 | 本次 diff 仅新增/替换状态句与数字，无功能段落删除 |

### G. 阅读入口（2 项）

| 编号 | 检查项 | 结果 |
| --- | --- | --- |
| G1 | README 6 条以内阅读路径 | 已拟稿，`README.md` 由其他线占用，打回合并入口（§9） |
| G2 | 入口可达性 | 拟稿 6 条均指向存在文件 |

## 3. 修掉的真实不一致（例）

① **相对链接层级错误**（`docs/ai/prompts/planner-v1.md`）：
`../../../backend/app/services/providers.py` 原写作 `../../backend/...`，实际解析到 `docs/backend/`。已改为 `../../../`；同文件的评测集链接（§3 正文与 §39 数据集清单各一处）同样从 `../../` 改为 `../../../backend/tests/evals/plan_cases.json`（实测文件存在）。

② **后端测试数过期**（`docs/thesis/04-evaluation.md` §3）：`82 passed, 1 warning in 11.86s` → `110 passed`（2026-11-04 实测），原值保留为「此前记录（时间点）」。

③ **覆盖率未覆盖行数过期**（同上）：`2177 statements, 199 missed, 91%` → 最新基线 `197 missed`，并注明后续新增用例未重跑 `--cov`。同表「真实库约束负例」`6 passed` → 实测 `7 passed`。

④ **测试索引仍在「BLOCK 时代」**（`docs/testing/README.md`、`docs/testing/ACCEPTANCE_CHECKLIST.md`、`docs/testing/cases/R-core.md`）：
原文「后端 pytest 5 passed」「没有任何 R/CA 用例 Pass」「业务 API 与正式写入未实现」「无账号与业务 API」均与现状不符。已改为「历史快照 + 最新状态」双段：保留原句并标日期，新增实测 110 passed、`0004`、26/31、闸关闭状态，验收结论仍保持 `Pending`（因人工 UI 点检未做）。

⑤ **U-10 状态被写成「全部未裁定」**（`docs/design/02-data-model.md` §1）：
按 `D-2026-11-04-10`，U-10 的**纠错部分**已代决并实现（执行记录纠错 + 24h 窗口 + `goals.revision` + 审计），**目标状态部分**仍未裁定。已拆分表述，不再笼统写「未裁定」。

⑥ **准入声明停留在全 BLOCK**（`docs/design/api-and-data-model-change-checklist.md`）：
四道闸改为「本机开发已签关闭 / 闸 4 条件关闭 / 非本机 BLOCK」，并保留原禁令作为历史说明；同表 C6 的「真实 MySQL」改为「真实 PostgreSQL 16」。

⑦ **未入库文件被当作可点击依据**（`docs/00-project-brief.md`）：
`GitHub参考项目清单_v7.md`、形成性评价 `.xlsx` 两处链接补「未入库，见 `docs/ai/DOC_SET.md` §5」，不删除引用、不补写猜测稿。

⑧ **数据库基线术语混用**（`docs/testing/cases/prototype-11-13.md`）：
脚本写于 MySQL 时期，保留「真实 MySQL」原句并加注「2026-11-03 起基线为 PostgreSQL 16（`D-2026-11-03-12`），现读作 PostgreSQL 16」。

## 4. R/CA 用例与自动化测试对应（编辑性索引，不构成 Pass 判定）

| 用例 | 主要自动化位置 | 覆盖判断 |
| --- | --- | --- |
| CA-ISO-01/02 | `backend/tests/api/test_security_negative.py`、`test_auth_goals.py` | 已覆盖 |
| CA-CONF-01/02 | `backend/tests/api/test_confirm.py`、`test_planning_proposals.py` | 已覆盖 |
| CA-CONF-03 | `test_confirm.py`（回滚与失败保存） | 已覆盖 |
| CA-CONF-04 | `test_confirm.py`（读回）、`test_tasks_execution.py`（视图） | 已覆盖 |
| CA-CONF-05 | `test_confirm.py`（同事务/审计） | 已覆盖 |
| CA-CONF-06 | `test_confirm.py`（幂等与最多一次） | 已覆盖 |
| CA-KEEP-01 | `test_planning_proposals.py`（生成侧保留已完成任务） | 已覆盖（生成侧） |
| CA-VIEW-01 | `test_tasks_execution.py`、`test_boundary_cases.py` | 已覆盖 |
| CA-VIEW-02 | `test_tasks_execution.py`（`stats` 不计待审方案） | 已覆盖 |
| CA-HIST-01 | `test_auth_goals.py`（`goals/{id}/audits`）、`test_tasks_execution.py` | 部分覆盖（审计读接口已测，变更原因链路未逐条断言） |
| CA-SESS-01 | 无（R12 会话未实现） | 未覆盖 |
| 提醒（R9） | `test_tasks_execution.py` / 任务字段用例 | 部分覆盖（`U-08` 阈值未定） |

> 说明：本表由文档总编按测试文件命名与用例标题核对，**未逐条审阅断言**；不等于验收 `Pass`。人工 UI 点检与生产环境仍为 `Pending / BLOCK`。

## 5. 链接检查结果

扫描 `docs/` + `README.md` 共 605 条相对链接，断链 3 条；另有 11 条绝对 `file:///` 链接需后续改相对路径：

| 位置 | 目标 | 处理 |
| --- | --- | --- |
| `docs/ai/prompts/planner-v1.md` | `backend/app/services/providers.py`、`plan_cases.json`（两处） | **已修**（层级 `../../` → `../../../`，共 3 条断链） |
| `docs/testing/README.md`（`../`）、`docs/testing/cases/R-core.md`（`../../`） | `docs/EDITORIAL_REPORT.md` | **已修**（本文件建立后自然可达） |
| `docs/00-project-brief.md` | `GitHub参考项目清单_v7.md`、形成性评价 `.xlsx` | 保留，已标注「未入库」 |
| `docs/testing/evidence/2026-11-03-gates/README.md` | `../../backend/app/api/routes/auth.py` | 层级应为 `../../../`；该文件由 `chore/backend-quality-gate` 占用，打回（§8） |
| `docs/research/dependency-replacement.md`（11 条） | `file:///C:/Users/.../GoalRoute/backend/...`、`frontend/...` | 目标均存在，但绝对路径跨机器不可用；应为 `../../backend/...`；文件由 `docs/oss-research-2026-11` 占用，打回（§8） |

## 6. 术语与编号结论

- **R1–R12**：写法统一；无越界编号；`R1` 仅演示入口、`R11/R12` 不演示的原型边界说明一致。
- **U 系列**：U-01/02/04/05/06/07/11/12/13 已裁定；**U-08（提醒阈值）与 U-09（统计口径）未裁定**；**U-10** 拆分为「纠错已裁定 / 目标状态未裁定」；**U-03 除 0 分钟语义外未裁定**。
- **I 系列**：完整范围 **I-01–I-11**，P1 门槛为 I-01–I-09（`docs/decisions/p1-closure-gaps.md` §57）；旧文只写 I-01–I-09 时未加限定，已在 `docs/glossary.md` 说明口径，正文不改写以保历史。
- **D 系列**：`D-2026-11-03-xx`、`D-2026-11-04-xx` 无重号；代决条目均注明「依用户授权」。
- **图表编号**：`fig4-1`–`fig4-4`、`fig6-1` 连续；正文未使用「图 4-1」式交叉引用，故仅登记，不重排。
- **术语表**：新增 [`docs/glossary.md`](glossary.md)，覆盖编号体系、业务对象、运行并发、测试状态词、技术缩写五类。

## 7. 历史快照标注（未删任何内容）

共 **8 处**：

1. `docs/testing/README.md` 顶部：2026-11-03 历史快照 + 2026-11-04 最新状态。
2. `docs/testing/ACCEPTANCE_CHECKLIST.md` 顶部：原「没有一项 Pass」保留并标历史，新增最新状态；「当前结论」表只换原因、不删行。
3. `docs/testing/cases/R-core.md` 顶部：原「全部业务用例当前都不可标 Pass」保留，新增最新状态。
4. `docs/testing/cases/prototype-11-13.md`：MySQL 原句 + 基线切换注释。
5. 同上：四道闸条件句 + 最新闸状态注释。
6. `docs/design/api-and-data-model-change-checklist.md`：原「解禁前禁止」保留为历史说明。
7. `docs/thesis/02-data-model.md`：`144171` / `115112` / `67691` 旧快照值保留，新增实测 `52974`。
8. `docs/thesis/04-evaluation.md`：`82 passed`、`6 passed`、`199 missed` 旧值保留为「此前记录（时间点）」。

## 8. 故意保留的历史文件 / 打回清单

**保留不动（历史证据，按用户口径不清理）**：

- `docs/handoffs/2026-11-03-*.md`（8 份交接记录，含当时状态与判断）。
- `docs/decisions/`：ADR-0001–0005、`detailed-design-decision-log.md`、`p1-closure-gaps.md`、`architecture-a-b-c-approval-summary.md`、`2026-11-03-u-parameters-finalization.md`。
- `docs/reviews/2026-10-24-contract-v0.1-freeze-review.md`。
- `docs/testing/evidence/2026-11-03-gates/README.md`、`docs/testing/evidence/2026-11-13*/README.md`。
- `docs/testing/cases/prototype-11-13.md` 的 2026-11-03 单次走查记录段。
- `docs/testing/coverage-baseline.md` §1–§7 的增量测量时间线（由 `docs/backfill-numbers-20261104` 占用，本轮不改）。
- `docs/PROJECT_STATUS.md` 的追加式时间线（每条均为当时真实输出的记录）、`docs/thesis/00-thesis-draft.md` 的证据附录历史数字（其中正文 `109 passed` 的过期值已列入 §8 打回）。

**打回 / 待其他线合入后再改（本轮未动）**：

| 文件 | 发现的问题 | 建议改法 | 占用线 |
| --- | --- | --- | --- |
| `README.md` | 「109 passed」应为 110；阅读入口需重排 | 见 §9 拟稿 | `docs/backfill-numbers-20261104` |
| `docs/PROJECT_STATUS.md` | 顶部 `main` 快照仍写 `840eb34`，落后于 `origin/main` `3daa694` | 更新快照 SHA | 同上 |
| `docs/thesis/00-thesis-draft.md`、`05-test-evidence-index.md`、`docs/demo/delivery-checklist.md` | 同 109 | 同上 | 同上 |
| `docs/testing/coverage-baseline.md` | 前端 52，源文件 53 | 加「静态 53，未复跑」 | 同上 |
| `docs/ai/GOVERNANCE.md`、`AGENT_ROLES.md`、`REVIEW_CHECKLIST.md`、`DOC_SET.md` | 闸表仍写全 BLOCK；`DOC_SET` 仍称「没有正式 Alembic 与 ORM 写入」 | 治理条目，请合并入口更新 | 治理独占 |
| `docs/ai/DECISIONS.md` | `D-2026-11-04-10` 后仍有「U-10 未裁定/U-10 PENDING」旧条目 | 追加勘误行，不改原条目 | 合并入口独占 |
| `docs/ai/GATE_CLOSURE_ROADMAP.md` | 「proposals 11 passed」「constraints 6 passed」 | 12 / 7 passed | 治理线 |
| `docs/testing/evidence/2026-11-03-gates/README.md` | `auth.py` 链接层级错 | `../../../backend/...` | `chore/backend-quality-gate` |
| `docs/research/dependency-replacement.md` | 11 条 `file:///C:/...` 绝对路径 | 改为 `../../backend/...` 相对路径 | `docs/oss-research-2026-11` |

## 9. 请在 PR 描述中由合并入口执行的两项

### 9.1 `README.md` 阅读入口（6 条以内）

建议把「从这个项目该读哪几份文档」改为：

1. [`docs/PROJECT_STATUS.md`](PROJECT_STATUS.md) —— 当前状态、四道闸、BLOCK 边界。
2. [`docs/requirements.md`](requirements.md) —— R1–R12 范围与验收标准。
3. [`docs/design/01-proposal-and-apply-contract.md`](design/01-proposal-and-apply-contract.md) —— 核心契约：方案 → 确认 → 读回。
4. [`docs/thesis/04-evaluation.md`](thesis/04-evaluation.md) —— 真实测试结果与未做实验（答辩口径）。
5. [`docs/testing/cases/prototype-11-13.md`](testing/cases/prototype-11-13.md) —— 2026-11-13 原型演示路径。
6. [`docs/glossary.md`](glossary.md) —— 术语与编号口径。

新接手开发者可把第 2–3 条替换为 [`docs/ai/MAIN_AGENT_HANDBOOK.md`](ai/MAIN_AGENT_HANDBOOK.md)，仍不超过 6 条。

### 9.2 治理条目勘误

- `GOVERNANCE.md` / `AGENT_ROLES.md` / `REVIEW_CHECKLIST.md`：闸状态改为「本机开发已签关闭（`D-2026-11-03-16`）、闸 4 条件关闭（`D-2026-11-04-01`）、生产/共享 BLOCK」。
- `DOC_SET.md` §5：删去「没有正式 Alembic 与业务 ORM 写入路径」的过期判断，改为「`0001`–`0004` 已落地；新迁移仍需走 PR 与评审」。
- `DECISIONS.md`：在 U-10 后续条目追加「勘误：纠错部分已由 `D-2026-11-04-10` 裁定，目标状态部分仍未裁定」，保留原条目。

## 10. 未验证项（如实标注）

| 项 | 原因 | 复跑条件 |
| --- | --- | --- |
| 前端 Vitest 复跑 | 当前容器未安装 vitest，容器无外网无法 `npm ci` | 有网络或预装依赖的 CI 环境：`npm test` |
| 覆盖率复测 | 容器内无 `coverage` 模块 | 装 `pytest-cov` 后 `pytest --cov=app` |
| 浏览器 E2E | 无法下载完整 Chromium、宿主无法访问容器服务 | 独立 E2E 环境 |
| 人工 UI 点检 | 无人工执行 | 答辩前由用户或指定人员按 `docs/testing/ACCEPTANCE_CHECKLIST.md` 执行 |
| 真实模型评测 | 缺 `MODEL_API_KEY` | key 到位后按 `docs/ai/MODEL_PROVIDER_SETUP.md` |
| 外部库 star 数 / 许可证快照 | 校对环境无外网，无法复核 GitHub API 数据 | 联网后按 `docs/research/dependency-replacement.md` §0 口径复核；文中已标注快照时点 |
