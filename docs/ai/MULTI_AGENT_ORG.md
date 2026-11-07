# 多 Agent 协作组织章程

> 状态：治理文档（2026-11-04 建立，同日按仓库实况刷新）。适用对象：GoalRoute 当前并行推进的各条工作线。
>
> 事实源：`git log`（`main` = `06b4b4b`，2026-11-04 07:56）、`git worktree list`、各工作树 `git status`、`docs/ai/` 现有治理文档、`docs/decisions/0012-multi-agent-collaboration.md`（ADR-0012）。本文不修改业务代码、不改闸门、不改需求范围。
>
> 与现有规则的关系：`AGENTS.md`、`docs/ai/GOVERNANCE.md`、`docs/ai/AGENT_ROLES.md` 仍是上位规则；ADR-0012 已定下「每线独立工作树 + 独立分支 + PR」的基础协议，本文补齐 ADR-0012 尚未覆盖的 12 条线职责、路径级所有权矩阵、合并冲突处理与工作日志字段。发生冲突时，按 `AGENTS.md` → 用户书面裁定 → `GOVERNANCE.md` → `AGENT_ROLES.md` → ADR-0012 → 本文的顺序裁决。
>
> 维护者：协作治理与记录线。修改本文必须走 PR；不得由其他线在自己分支里顺手改。

## 0. 一页摘要

- 当前登记 12 条线（用户列出的 11 条 + 本治理线）。复核时仓库有 14 个线级工作树：后端线同时使用 `wt-backend` 与 `wt-infra`，前端线同时使用 `wt-frontend` 与 `wt-design`，文档总编线同时使用 `wt-editor` 与 `wt-arch`；其余每线一个工作树。多条工作树不等于多个 owner，所有权仍按线唯一。
- 合并权只在「后端 / 合并入口」一条线；任何线不得自合 `main`，不得强推、改历史、删数据或删卷。
- 所有权按路径唯一：同一路径同一时刻只有一个 owner；需要跨线改动时，由 owner 写入，需求方在 PR 描述或交接文件里给 diff/证据。
- `docs/ai/PROJECT_STATUS.md`、`docs/ai/TASK_LEDGER.md`、`docs/ai/oss-reuse-audit.md`、角色/闸门/全局决策台账由合并入口独占；`docs/decisions/**` 按 ADR-0012 归文档总编（架构）写入，其他线只提交变更清单。
- 本章程附 38 条所有权矩阵（P 类 11 条、D 类 16 条、C 类 11 条），逐条写明禁做边界。
- 工作日志规范与 81 条时间线事实见 `docs/ai/AGENT_WORKLOG.md`。

## 1. 生效边界与术语

### 1.1 本文做什么

1. 把「线」的职责、交付物、验收标准写清楚，避免同一件事两个人做或没人做。
2. 把文件所有权落到路径级，作为开工前的冲突检查依据。
3. 把合并规则写成可执行步骤，减少「谁先合、冲突谁解、能不能自合」的反复询问。
4. 把已发生的事实按统一字段记录下来，供答辩、交接和后续审计使用。

### 1.2 本文不做什么

1. 不改变 `BLOCK-01`～`BLOCK-04` 的适用范围，不解除生产/共享环境 BLOCK。
2. 不改 `docs/design/01-proposal-and-apply-contract.md` 冻结契约的语义。
3. 不新增需求，不把「未实现」写成「明确不做」，也不把 Mock 写成真实模型结论。
4. 不评价代码质量，不替代测试证据；日志里的验证列只记录真实命令与真实输出。

### 1.3 术语

| 术语 | 含义 |
| --- | --- |
| 线 | 一条相对独立的工作流，可以是人或 Agent，但必须有唯一名称与交付物。 |
| owner | 某路径当前唯一的写入责任线；owner 不在时由合并入口代管，不得由邻线自行接管。 |
| 交付 | 把成果交给下游线，不等于把文件所有权也交出去。 |
| 交接文件 | `docs/handoffs/` 下的单文件，每个文件只由一个发起线写。 |
| 闸门 | `GOVERNANCE.md` 定义的 BLOCK/ALLOW 判定；本文明示的禁做项不因任务紧急而放宽。 |
| 证据等级 | V1 本次实测；V2 仓库已有真实记录但本次未复跑；V3 Not Verified；V4 WIP 未合入。 |
| 快照 | 某一时刻 `main` 与各工作树的实际状态；本文所有状态均带截取时间，读前先复核。 |

## 2. 并行线与职责

> 当前状态截取时间：2026-11-04 07:56（`main` = `06b4b4b`）。工作树在复核期间仍在被其他线改动，未提交内容随时会变；交接前必须以 `git status` 复核，不以本文作为实时状态源。

| 线 | 使命（做什么 / 不做什么） | 主交付 | 向谁交付 | 验收标准 | 当前状态 |
| --- | --- | --- | --- | --- | --- |
| 后端 / 合并入口 | 维护 API、ORM、迁移、生成与确认链路；负责所有 PR 的最终合入与共享文档写入。不做前端页面，不替产品改需求。 | 可运行的后端、迁移、接口测试、`PROJECT_STATUS.md`、`TASK_LEDGER.md`、`DECISIONS.md`、`oss-reuse-audit.md` 的最终版本 | 前端（接口与 DTO）、测试（可测接口）、产品（事实回填）、全体（合并结果） | 真库测试通过；迁移可逆；OpenAPI 与文档一致；无 BLOCK 项；PR 有真实命令输出 | `feat/backend-r5-planning-trace` HEAD `ea65322`，11 项未提交（R5 轨迹、`entities.py`、`0005_planning_trace.py`、`api-skeleton.md` 等）；`infra/stack-single-host` HEAD `50715fe`，4 项未提交；#91 已合入 |
| 前端 | 维护 `frontend/**` 的页面、adapter、store 与前端测试；按冻结契约消费 API。不改后端、不改产品需求、不引入 `@ant-design/pro-components`。 | 可构建的页面、Vitest 用例、页面级证据 | 测试（可测交互）、演示（可演示流程）、产品（界面事实） | `npm test` 与 `tsc -b && vite build` 通过；antd 6；空态/错误态明确；Mock 与 API 模式边界写清 | `feat/frontend-theme` HEAD `c4f8c07`（已合并 `main`），5 项未提交（主题/AppShell/PageContainer）；`docs/ui-visual-system` HEAD `b1c3193`（内容经 #101 合入），1 项未提交；#92 已合入 |
| 产品文档 | 维护需求、验收口径、产品叙事与模板；把用户口径转成可检查的句子。不写代码、不改设计契约、不替测试下结论。 | `docs/requirements*.md`、`docs/00-project-brief.md`、`docs/templates/**`、`docs/acceptance/**` | 合并入口（范围事实）、前端/后端（验收句）、论文（产品叙事） | 每条需求可追溯到 R 编号；未批准项保持待定；非目标写清替代方案；不编造已完成 | `docs/product-faq` HEAD `d077595`（内容经 #97 合入），干净；`acceptance-criteria.md` 经 #93 合入 |
| 测试质量 | 维护后端测试、前端测试协作、证据包与覆盖率基线；只记录真实执行结果。不写产品功能、不放宽断言、不替别人补“通过”。 | `backend/tests/**`（安全专项除外）、`docs/testing/**`、覆盖率和证据包 | 合并入口（验证结论）、后端/前端（缺陷）、论文（证据索引） | 命令、环境、退出码、通过数可复现；未跑项标 Not Verified；E2E 不冒充通过 | 分支 `test/quality-defense-suite` ref `8127893`，工作树 HEAD `06b4b4b`（两者不一致，见 X-04）；3 个测试提交未合入；#89 已合入 |
| 论文答辩 | 维护 `docs/thesis/**` 与答辩材料；所有数字必须能从仓库证据回溯。不改产品/设计/测试文档，不把 Mock 写成真实模型质量。 | 论文正文、图表、答辩讲稿、证据索引 | 用户/答辩人（可讲）、文档总编（一致性） | 每个结论有来源；Mock 与实测分开；统计口径与代码一致；学校模板待校准项列明 | `docs/thesis-deliverable` HEAD `8756102`，1 个未合入提交（Word/PPT/图表，含 `docs/demo/**`）；`docs/demo` 属越界 |
| 开源研究 | 记录候选开源项目、许可证、维护状态、可借鉴点与替换成本；不直接改技术基线、不新增依赖。 | `docs/research/**` 与 `oss-reuse-audit.md` 的**建议稿** | 合并入口（写入 `oss-reuse-audit.md`）、后端/前端（选型建议） | 有 URL、许可证、版本、维护活跃度、结论；无许可证风险漏项；建议不写成已采用 | `docs/oss-research-2026-11` HEAD `22c17b8`（内容经 #100 合入），干净；审计正文经 #91 合入 |
| 演示验收 | 维护 11-13 原型演示脚本、交付清单、演示数据与回放步骤；演示数据可清理。不改测试证据目录、不改产品需求。 | `docs/demo/**`、`scripts/demo-*.ps1`、`scripts/seed/**`、演示证据（放 `docs/demo/evidence/**`） | 用户/答辩人（可演）、产品（验收事实）、测试（可复现步骤） | 8 分钟流程可重复；Mock 与 API 模式标注；重置脚本不碰开发库/卷；失败步骤如实写 | `demo/rehearsal-defense` HEAD `3daa694`，5 项未提交（4 个脚本/数据 + `docs/testing/evidence/2026-11-defense/`）；证据目录越界 |
| 安全合规 | 做安全审计、威胁清单与负向测试；发现问题交后端/前端修复。不直接改业务代码、不写密钥、不把审计当已修复。 | `docs/security/**`、`backend/tests/security/**`、风险清单 | 合并入口（风险与阻断项）、后端/前端（修复单）、论文（安全章节） | 有严重级别、复现步骤、影响面；无明文密钥；修复未验证前保持 Open | `security/hardening-audit` HEAD `0ed8b6e`，1 个未合入提交（`security.py`/`auth.py`/`proposals.py`、安全测试、报告），工作树干净；业务代码越界 |
| 文档总编（兼架构线，ADR-0012） | 统一跨文档术语、架构叙述与交叉引用；架构叙事与 ADR 直接写，跨线文档只提修改单，不越权改别人的文件。不写代码、不改闸门、不改业务决策。 | `docs/architecture.md`、`docs/design/architecture-consistency-audit.md`、`docs/design/production-readiness.md`、`docs/decisions/**`、`docs/EDITORIAL_REPORT.md`、`docs/glossary.md` | 合并入口（修改单/合入）、各线 owner（引用修正） | 同一事实只有一种写法；链接可解析；旧快照明确标注；不把历史文档改成“当时已知道” | `docs/editorial-consistency` HEAD `7e6b159`，4 个未合入提交（含跨线 10 文件）；`docs/architecture-defense` HEAD `9c1bed1`（内容经 #98 合入），干净 |
| 数据模型 | 维护 `docs/design/02-data-model.md` 的实体、关系、约束与索引说明；模型变更交后端实施迁移。不自行建迁移、不改 ORM 代码、不改测试。 | 数据模型设计文档、变更影响清单 | 后端（迁移实现）、论文（数据模型章节）、测试（约束用例需求） | 文档与迁移一致；约束/索引/空值语义写清；变更影响列到接口与页面 | `data/model-docs-and-missing-entities` HEAD `fb4e35d`，3 个提交 + 6 项未提交：`0005_agent_sessions_traces.py` 被删、改 `entities.py`、约束测试、`02-data-model.md`、新增 `0006_agent_sessions.py`；与后端 R5 的 `entities.py`/迁移编号冲突 |
| 性能容量 | 维护可复现的压测/延迟脚本与容量结论；只报本机实测，不外推生产。不改业务代码、不把一次测量写成容量承诺。 | `backend/scripts/measure_latency.py`、性能脚本、`docs/testing/performance/**` | 测试（证据并入）、论文（性能章节）、合并入口（风险） | 脚本可重跑；环境、数据规模、p50/p95、失败率齐全；不混淆 Mock 与真库 | `perf/baseline-scale-and-capacity` HEAD `3daa694`，2 项未提交：`goals.py`、`perf_bench.py`、`seed_scale_data.py`；`goals.py` 属越界 |
| 协作治理与记录（本线） | 维护本章程与工作日志；检查所有权冲突、合并规则与日志字段；只写治理文档。不改业务、不改状态页/台账/审计正文。 | `docs/ai/MULTI_AGENT_ORG.md`、`docs/ai/AGENT_WORKLOG.md` | 合并入口（合入）、全体（开工前阅读） | 矩阵无重复 owner；日志字段齐全；每条事实有来源；冲突有明确交办线 | 本 PR，分支 `docs/org-multi-agent-governance` |

## 3. 所有权矩阵

### 3.1 使用规则

1. **路径唯一**：下表每一行只有一个 owner。目录通配符表示该目录及其全部子路径。
2. **显式例外**：`docs/testing/**` 排除 `docs/testing/performance/**`；`backend/tests/**` 排除 `backend/tests/security/**`；`backend/scripts/**` 排除性能脚本与 `evaluate_planner.py`。除这三处外，不允许出现前缀重叠。
3. **只写自己的**：需要改别人 owner 的文件时，不直接改；在 PR 描述里给出「文件、行、建议 diff、验证方式」，由 owner 落地。
4. **独占文件不代写**：P 类路径任何情况下都不由非 owner 写入；合并入口也不在别人的分支里代改，统一在自己的合入 PR 中处理。
5. **工作树不等于所有权**：某文件恰好落在你的工作树里，不代表你有权提交它；提交前按本表核对。同一线有多个工作树时，工作树之间也不得并行改同一路径。
6. **交接文件**：`docs/handoffs/**` 每个文件只允许一个发起线写；接手方只在同一文件追加“已接手”段落，不另起同 ID 文件。
7. **先登记后开工**：新增目录或新文件类型时，先在本表加行并走 PR；不得“先写后补”。

### 3.2 合并入口独占路径（P 类，11 条）

| 编号 | 路径 | 唯一 owner | 禁做 / 边界 | 当前事实 |
| --- | --- | --- | --- | --- |
| P-01 | `docs/ai/PROJECT_STATUS.md` | 后端 / 合并入口 | 其他线不得直接改；只能提交变更清单。禁止把未验证写成已通过，禁止跳过快照 SHA。 | 记录快照 `840eb34`（#78），落后于 `main` `06b4b4b`；#91–#101 未回填 |
| P-02 | `docs/ai/TASK_LEDGER.md` | 后端 / 合并入口 | 状态只用「待办/在办/待审/已合入/阻塞」；已合入必须写 PR；不得回填不存在的 PR。 | #91 已改台账行；文件头仍写建立时的 `fd0ec5b`/`f6ca187`，与当前 `main` 不一致 |
| P-03 | `docs/ai/oss-reuse-audit.md` | 后端 / 合并入口 | 开源研究线只提供建议稿与证据；不得直接改本文件。禁止把“候选”写成“已采用”。 | 已由 #91 合入 `main`；后续修订仍走合并入口 |
| P-04 | `docs/ai/GOVERNANCE.md`、`AGENT_ROLES.md`、`MAIN_AGENT_HANDBOOK.md`、`ROLE_BRIEF_TEMPLATE.md`、`ENGINEERING_FLOW.md`、`DOC_SET.md`、`REVIEW_CHECKLIST.md`、`WORKFLOW.md` | 后端 / 合并入口 | 专项线可提修改建议，不得并行改；不得绕过 PR 改规则。 | `AGENT_ROLES.md` 仍写 5 角色；`DOC_SET.md` 未登记本文件、工作日志与 ADR-0012 |
| P-05 | `docs/ai/DECISIONS.md` | 后端 / 合并入口 | 决策必须写授权来源、范围、撤销条件；不得用文档决策解除 BLOCK 或改冻结契约。 | #91 已写入本轮决策；后续决策行仍由合并入口统一追加 |
| P-06 | `docs/decisions/**` | 文档总编（架构线，ADR-0012） | 只写架构与决策记录；不得改冻结契约语义、不得解除 BLOCK；其他线只提变更清单。 | #98 已合入 ADR-0006～0012；历史 ADR-0001～0005 不重写 |
| P-07 | `docs/design/01-proposal-and-apply-contract.md` | 合并入口（冻结契约保管人） | 任何语义变更须用户书面裁定后由合并入口执行；其他线只读。 | 冻结中；前端不得裁剪确认命令字段 |
| P-08 | `AGENTS.md`、`README.md` | 后端 / 合并入口 | 启动说明只留一份；不得让两份流程互相矛盾；不得写入密钥。 | 当前为 `AGENTS.md` + `README.md` 双入口 |
| P-09 | `.github/workflows/ci.yml` | 后端 / 合并入口 | 只跑测试与构建，不部署、不接生产、不使用付费密钥；改动需用户明确授权。 | 已存在最小 CI；运行记录在 GitHub，不在仓库内 |
| P-10 | `docker-compose.yml`、`.env.example`、`.gitignore`、`scripts/backup.ps1`、`scripts/restore.ps1`、`scripts/gen-infra-secrets.ps1`、`infra/**`、`docs/dev/**` | 后端 / 合并入口（基础设施子流） | 口令只走 `.env` 与 Compose 环境变量；不删卷、不重建库、不把备份写成已验证恢复；`infra/**` 变更仍须合并入口复核。 | #68 合入备份/恢复与 runbook；`infra/stack-single-host` 工作树修改 `docker-compose.yml` 并新增 `infra/grafana`、`loki`、`prometheus`、`promtail`，未合入 |
| P-11 | `docs/ai/GATE_CLOSURE_ROADMAP.md`、`docs/ai/GRADUATION_COMPLETION_PLAN.md`、`docs/ai/MODEL_PROVIDER_SETUP.md`、`docs/ai/prompts/**` | 后端 / 合并入口 | 不改闸门结论；不写真实 key；模型说明只写变量名与获取方式。 | 论文线与文档总编线曾在各自工作树改 `prompts/planner-v1.md`，属越界 |

### 3.3 文档路径（D 类，16 条）

| 编号 | 路径 | 唯一 owner | 禁做 / 边界 | 当前事实 |
| --- | --- | --- | --- | --- |
| D-01 | `docs/00-project-brief.md`、`docs/requirements.md`、`docs/requirements-gap.md`、`docs/templates/**` | 产品文档 | 不改代码、不改设计契约、不新增 R 编号；未批准项保持待定。 | `requirements.md` §3 仍写 MySQL；以 D-2026-11-03-10 为基线变更记录 |
| D-02 | `docs/acceptance/**` | 产品文档 | 演示脚本与验收句不得声称已实测；Mock 必须标注；不改测试证据。 | #90、#93、#95、#97 已合入叙事、验收口径、演示脚本与 FAQ |
| D-03 | `docs/ai/USER_REQUIREMENTS_REGISTER.md` | 产品文档 | 只做需求追溯和冲突登记；不编造需求；不替其他线写完成结论。 | #87 建立；其中 B-07/A-03 已记录文档漂移与多 Agent 形式化问题 |
| D-04 | `docs/architecture.md`、`docs/glossary.md`、`docs/EDITORIAL_REPORT.md`、`docs/design/architecture-consistency-audit.md`、`docs/design/production-readiness.md` | 文档总编（架构线） | 只统一架构与术语叙述；技术结论由后端/数据复核；不改 ADR、冻结契约与闸门。 | #98 已合入架构图、边界不变式与单机生产级设计；编辑报告与术语表仍在 `docs/editorial-consistency` 分支未合入 |
| D-05 | `docs/ai/MULTI_AGENT_ORG.md`、`docs/ai/AGENT_WORKLOG.md` | 协作治理与记录 | 只写治理与记录；不改状态页、台账、审计正文、决策。 | 本 PR 新建；`AGENT_WORKLOG.md` 为规范与时间线 |
| D-06 | `docs/design/02-data-model.md` | 数据模型 | 只写设计文档；ORM、迁移、测试由后端/测试实施；不自行建迁移。 | 工作树在被数据线修改；同工作树的 `entities.py`/迁移越界 |
| D-07 | `docs/design/api-skeleton.md`、`docs/design/03-agent-runtime.md`、`docs/design/04-task-and-execution-log-writes.md`、`docs/design/api-and-data-model-change-checklist.md`、`docs/design/10-planning-trace.md` | 后端 / 合并入口（设计） | 不改冻结契约；路由状态必须与代码一致；数据模型变更清单由数据线提供输入。 | `api-skeleton.md` 被后端 R5 工作树修改未提交；`10-planning-trace.md`（原名 `05-planning-trace.md`，2026-11-04 改名）已随 #105 合入 |
| D-08 | `docs/design/frontend-ia.md`、`docs/design/frontend-ui-kit.md`、`docs/design/05-visual-direction-and-tokens.md`、`docs/design/06-page-specifications.md`、`docs/design/07-component-specifications.md`、`docs/design/08-motion-and-feedback.md`、`docs/design/09-frontend-acceptance-checklist.md`、`docs/design/ui-preview/**` | 前端 | 不引 `@ant-design/pro-components`；不改后端契约；技术栈变更须 ADR。 | #101 已合入 05–09 与 `ui-preview/index.html`；`wt-design` 仍有 1 项未提交修改 `06-page-specifications.md` |
| D-09 | `docs/testing/**`（排除 `docs/testing/performance/**`） | 测试质量 | 只记录真实执行；未跑项标 Not Verified；不接受“截图即通过”；不改产品功能。 | 现有证据目录含跨线写入：演示线把答辩证据写到 `docs/testing/evidence/2026-11-defense/` |
| D-10 | `docs/testing/performance/**` | 性能容量 | 只写性能证据；不承诺生产容量；不改业务代码。 | 目录尚未建立；#69 性能结果在通用证据目录，性能线本轮未补文档 |
| D-11 | `docs/thesis/**` | 论文答辩 | 数字必须有出处；Mock 与实测分开；不改交付清单、设计、测试、prompts。 | `docs/thesis-deliverable` 有 1 个未合入提交，且越界到 `docs/demo/**` |
| D-12 | `docs/demo/**` | 演示验收 | 不改测试证据目录；演示数据必须可清理；不把 Mock 演示写成真实模型效果。 | #95、#97 已合入演示脚本与 FAQ；工作树把证据写到 `docs/testing/evidence/**`，越界 |
| D-13 | `docs/research/**` | 开源研究 | 只记 URL、许可证、版本、维护状态与借鉴点；不改技术基线；不直接改 `oss-reuse-audit.md`。 | #100 已合入 4 份研究；`reference-projects-2026-11.md` 仍把 pro-components/pro-chat 列为候选，与前端禁令冲突 |
| D-14 | `docs/security/**` | 安全合规 | 只写审计与建议；不改后端代码；修复未验证前保持 Open。 | 目录尚未在 `main` 建立；安全线工作树提交里含报告与证据，需确认落点 |
| D-15 | `docs/handoffs/**` | 交接发起线（每文件唯一） | 不双写、不并发改同一交接文件；接手方只追加“已接手”段落。 | 历史交接文件保留原文，不追改当时的 Agent 名 |
| D-16 | `docs/ai/requirements-gap-audit.md` | 产品文档 | 只做事实对照；不新造需求；核心闭环外不硬做；不改代码。 | #88 已把 R1–R12 全部改为范围内并标注负责线；引用的 `acceptance-criteria.md` 已由 #93 合入 |

### 3.4 代码与脚本路径（C 类，11 条）

| 编号 | 路径 | 唯一 owner | 禁做 / 边界 | 当前事实 |
| --- | --- | --- | --- | --- |
| C-01 | `backend/app/**` | 后端 / 合并入口 | 不写明文密钥；不绕过契约新增路由；不改 BLOCK 语义。 | 安全线提交改了 `core/security.py`、`api/routes/auth.py`、`api/routes/proposals.py`；性能线工作树改 `api/routes/goals.py`；均越界 |
| C-02 | `backend/alembic/**` | 后端 / 合并入口 | 只本机开发可跑；生产/共享 BLOCK；不删数据、不改历史迁移；迁移编号全局唯一。 | 后端 R5 新增 `0005_planning_trace.py`；数据线把 `0005_agent_sessions_traces.py` 删除后新增 `0006_agent_sessions.py`；编号冲突 |
| C-03 | `backend/tests/**`（排除 `backend/tests/security/**`） | 测试质量 | 后端/安全线新增测试须在 PR 中说明授权；不得放宽断言；E2E 不得冒充通过。 | #91 合入 `test_planning_provider.py`；后端 R5 工作树改 4 个测试文件；测试分支 `1f9eaf1` 改了 `planning.py`；均需交接 |
| C-04 | `backend/tests/security/**` | 安全合规 | 只做安全负向测试；不改产品代码；修复由后端落地。 | 安全线提交含该目录，路径合规 |
| C-05 | `backend/pyproject.toml`、`backend/README.md` | 后端 / 合并入口 | 不新增未审计依赖；不写密钥；不把本地路径写进仓库。 | #91 合入 `tenacity`；需在台账补许可证与必要性说明 |
| C-06 | `backend/scripts/measure_latency.py`、`backend/scripts/perf_*.py`、`backend/scripts/seed_scale_data.py` | 性能容量 | 不压生产；不写容量承诺；不改业务代码。 | `measure_latency.py` 已合入；`perf_bench.py`、`seed_scale_data.py` 为工作树新增未提交 |
| C-07 | `backend/scripts/evaluate_planner.py` | 测试质量 | 只做可重跑评测；不把 mock 基线写成模型质量结论。 | #62 已合入；报告在 `docs/testing/planner-eval-2026-11-04.md` |
| C-08 | `frontend/**` | 前端 | 不改后端；不引 pro-components；Mock 边界写清；不提交构建产物。 | #92、#101 已合入仪表盘与设计文档；`feat/frontend-theme` 有 5 项未提交 |
| C-09 | `scripts/demo-*.ps1`、`scripts/demo-seed-data.json`、`scripts/seed/**` | 演示验收 | 只操作演示/临时库；不删卷、不碰开发库；重置脚本先列出将删数据。 | 演示线新增 4 个脚本/数据未提交；数据线已提交 `scripts/seed/seed_demo.py`，属跨线写入 |
| C-10 | `backend/scripts/**`（排除 `measure_latency.py`、`perf_*.py`、`seed_scale_data.py`、`evaluate_planner.py`） | 后端 / 合并入口 | 不写生产地址；不把一次性修复脚本提交成长期入口。 | 暂无新增 |
| C-11 | `frontend/src/**` 中的主题与设计 Token 实现（`theme.tsx`、`theme.test.tsx`、`index.css`） | 前端 | 视觉 Token 变更须与 D-08 文档一致；不引 pro-components；不提交构建产物。 | `feat/frontend-theme` 未提交修改 5 项，含上述文件 |

### 3.5 冲突校验结论

- 上表共 38 条，按路径前缀人工逐行比对，未发现两个 owner 指向同一路径。
- 三处前缀重叠是显式例外：`docs/testing/performance/**` 从测试线划给性能线；`backend/tests/security/**` 从测试线划给安全线；`backend/scripts/` 的性能脚本与评测脚本从后端划给性能线/测试线。
- 若未来新增目录（如 `docs/security/**`、`docs/testing/performance/**`、`infra/**` 子目录），先在本表加行，再开工。

## 4. 合并规则

### 4.1 分支与工作树

1. 每线一个长期工作树，目录名 `../GoalRoute-wt-<线简称>`；不要多人共用同一工作树。同线允许多个工作树，但同一路径同一时刻只能由一个工作树修改。
2. 分支命名：`<type>/<线简称>-<主题>`，`type` 只用 `feat`、`fix`、`test`、`docs`、`perf`、`chore`、`security`、`data`、`demo`、`infra`。
3. 一任务一分支；分支从最新 `origin/main` 建，不从上一条未合入分支续开（确有依赖时在 PR 描述写明依赖 PR）。
4. 建树命令：

```powershell
git fetch git@github.com:TianhuaYuan/GoalRoute.git main:refs/remotes/origin/main
git worktree add ../GoalRoute-wt-<线> -b <type>/<线>-<主题> origin/main
```

> 本机 HTTPS 代理有连接故障，拉取/推送优先用 SSH URL；不要为了图省事改全局 Git 配置。

### 4.2 PR 模板（复制使用）

```markdown
## 范围
- 线：
- 任务 / 需求 ID：
- 本 PR 只改：<路径列表>

## 不改什么
- 未触碰的 owner 路径：
- 未解除的 BLOCK：

## 验证（必须贴真实命令与输出）
- 命令：
- 环境（容器 / 本机 / Mock / 真库）：
- 结果（通过数 / 状态码 / 构建结果）：
- 未验证项（写 Not Verified 及原因）：

## 证据位置
- `docs/testing/evidence/...` 或 `docs/demo/evidence/...`：

## 风险与回滚
- 数据 / 迁移影响：
- 回滚步骤：

## 需要合并入口处理的共享文档变更
- `docs/ai/PROJECT_STATUS.md`：<建议句>
- `docs/ai/TASK_LEDGER.md`：<建议行>
- 其他 P 类文件：<文件 + 建议 diff>
```

### 4.3 合并顺序

1. **契约/设计先行**：只改文档、不改语义的 PR 可先合；冻结契约变更必须先有用户裁定。
2. **后端接口与迁移**：涉及表结构或接口的，先合后端；迁移必须在 PR 中说明可逆路径，并先核对 `backend/alembic/versions/` 的编号是否已被占用。
3. **前端接入**：依赖后端 DTO 的前端 PR 在后端合入后再合；不得用 Mock 冒充后端已合入。
4. **测试与证据**：可以和后端/前端同 PR，也可紧随其后；如果测试晚于代码合入，必须在 `AGENT_WORKLOG.md` 留“待补证据”条目。
5. **共享文档**：`PROJECT_STATUS.md`、`TASK_LEDGER.md`、`oss-reuse-audit.md`、`DECISIONS.md` 由合并入口在最后统一更新，避免多 PR 互相覆盖。
6. **合并方式**：统一 squash merge，保持 `main` 线性；不创建 merge commit 进 `main`，不在 `main` 上直接提交。
7. 同一路径的两个 PR 不并行排队；先合一个，另一个 rebase/merge `origin/main` 后再合。

### 4.4 冲突处理

| 场景 | 谁解 | 怎么解 | 禁止 |
| --- | --- | --- | --- |
| 自己 owner 的文件与 `main` 冲突 | 该线 owner | 在功能分支 `git merge origin/main`，解冲突，重跑验证，提交 | 不 force push；不改 `main` |
| 两个线改了同一文件 | 文件 owner | owner 决定保留哪版；另一线提供 diff/证据，不直接提交 | 不“两边都留”造成重复段落 |
| 同一线两个工作树改了同一路径 | 该线 owner | 先约定唯一写入工作树；另一个撤回或改为建议 | 不同工作树并行提交同一路径 |
| P 类共享文件冲突 | 合并入口 | 合并入口在自己的合入 PR 中统一改；其他线撤回对该文件的修改 | 不在功能分支里解 P 类冲突 |
| 冻结契约冲突 | 用户 | 先停，写冲突说明与影响；用户书面裁定后由合并入口执行 | 不自行解释契约、不先写代码 |
| 迁移与模型冲突 | 后端 + 数据模型线 | 数据线给设计，后端写迁移；先确认全局迁移编号；测试线补约束用例 | 数据线不自行建迁移；后端不跳过设计说明 |
| 安全修复冲突 | 后端 + 安全线 | 安全线给复现与建议，后端落地代码，安全线复核 | 安全线不直接改业务代码 |
| 演示材料冲突 | 演示线 + 论文线 | 演示线写 `docs/demo/**`；论文线只引用，不复制粘贴 | 论文线不改交付清单与演示脚本 |
| 同前缀编号冲突（如 `05-*`） | 后发起线 | 改名并更新引用；不得占用已合入编号 | 不合并两份 `05-*` 设计文档 |

**解冲突的统一动作**：

```powershell
git fetch git@github.com:TianhuaYuan/GoalRoute.git main:refs/remotes/origin/main
git merge origin/main
# 解冲突后：
git diff --check
# 跑本线验证命令
git add <仅本线文件>
git commit
```

如果分支已推送且 `rebase` 会要求 force push，改用 `merge origin/main`，保留历史，不 force push。

### 4.5 禁止操作（硬约束）

1. 禁止 `git push --force` / `--force-with-lease` 到共享分支或 `main`。
2. 禁止改写已推送历史（`rebase` 已推送分支、`commit --amend` 已推送提交、`reset --hard` 后强推）。
3. 禁止删除数据库、Docker 卷、迁移版本、审计记录、用户数据。
4. 禁止删除未合并分支或他人工作树；已合并分支清理须合并入口执行并记录。
5. 禁止自合 `main`；作者不得点 Merge，合并入口不得在作者分支上代合。
6. 禁止直接 `commit` 到 `main`；所有改动走 PR。
7. 禁止 `--no-verify` 绕过钩子；钩子失败先修根因。
8. 禁止改别人 owner 的文件；禁止把 P 类文件改动夹带在功能 PR 里。
9. 禁止修改闸门、冻结契约、生产/共享环境配置来“让测试过”。
10. 禁止把 Mock、接口级替代证据、截图写成“真实联调已通过”。
11. 禁止在仓库根目录留 `_pr1.md`、临时日志等草稿文件；草稿放工作树外或提交前删除。

### 4.6 合并入口检查清单

- [ ] PR 只改声明路径，没有跨线夹带。
- [ ] 验证命令与输出是真实贴出的，不是转述。
- [ ] 未验证项已写 `Not Verified` 与原因。
- [ ] 无强推痕迹，无历史改写，无数据/卷删除。
- [ ] 迁移有升级与回滚路径；迁移编号在 `backend/alembic/versions/` 全局唯一；生产/共享仍 BLOCK。
- [ ] 契约字段未被裁剪，错误码未被新增/改写。
- [ ] P 类共享文档由合并入口统一更新，且快照 SHA 与 `main` 一致。
- [ ] 合入后补 `TASK_LEDGER.md` 行、`PROJECT_STATUS.md` 快照、`AGENT_WORKLOG.md` 条目（如该 PR 属于本日志范围）。
- [ ] 已合入分支不重复开 PR；同内容分支（如 `docs/ui-visual-system`、`docs/oss-research-2026-11`）先确认再清理。

## 5. 工作日志规范

完整规范、模板和已发生事实见 `docs/ai/AGENT_WORKLOG.md`。这里只固定最小要求：

1. 每条记录必须有 7 个字段：时间、线、任务、改动文件、验证命令与真实输出、PR 编号、遗留问题。
2. 时间统一用 `Asia/Shanghai`，精确到分钟；跨天任务写起止时间。
3. 验证列必须能区分 V1/V2/V3/V4；没有命令输出的，不得写“通过”。
4. PR 列写 `#编号` 与短 SHA；未合入写分支名与 HEAD，不写“应该快合了”。
5. 遗留问题写下一步动作与 owner；没有遗留写“无”，不省略。
6. 记录只追加，不改历史条目；发现旧条目错误，追加“更正”条目并引用原条目编号。

## 6. 新 Agent 30 分钟上手

### 0–5 分钟：读什么

按顺序读，不要从代码开始：

1. `docs/ai/USER_REQUIREMENTS_REGISTER.md` §2、§6、§7：当前硬约束、已发现的文档漂移、用户裁定。
2. `docs/ai/MAIN_AGENT_HANDBOOK.md` §5：站会规则、任务拆分、验证与升级口径。
3. `docs/ai/AGENT_ROLES.md` §1–§3、§7：上位角色与合并入口规则。
4. 本文 §2–§4：自己属于哪条线、能写哪些路径、怎么开 PR。
5. `docs/ai/AGENT_WORKLOG.md` §3–§4：最近发生了什么、哪些还没验证。
6. `docs/PROJECT_STATUS.md` 与 `docs/ai/TASK_LEDGER.md`：只看当前任务与阻塞；它们可能落后于 `main`，以 `git rev-parse HEAD` 为准。
7. 自己线的专项文档：前端读 `docs/design/frontend-ia.md` 与 `docs/design/05-visual-direction-and-tokens.md`；后端读 `docs/design/03-agent-runtime.md`；测试读 `docs/testing/README.md`；论文读 `docs/thesis/00-thesis-draft.md`。

### 5–10 分钟：恢复现场

```powershell
git fetch git@github.com:TianhuaYuan/GoalRoute.git main:refs/remotes/origin/main
git worktree add ../GoalRoute-wt-<线> -b <type>/<线>-<主题> origin/main
git status --short
git log --oneline -5
docker compose ps
docker compose exec -T backend alembic current
```

检查四件事：

- `main` 是否已前进；如果自己的分支落后，先 `git merge origin/main`。
- 工作树是否有别人的未提交文件；有就停，先确认归属。
- 当前工作树的 HEAD 与分支 ref 是否一致（`git rev-parse HEAD` 与 `git rev-parse <分支名>`）；不一致时先查是否正在 rebase/切换，不在此状态提交。
- 容器与迁移是否可用；不可用按 `docs/dev/docker.md` 起，不在宿主机装环境。

### 10–15 分钟：认领任务与路径

1. 在 `TASK_LEDGER.md` 找任务 ID；没有 ID 的，先让合并入口加行，不自行造 ID。
2. 在本文 §3 找自己将改的路径；如果路径属于别人，改成“提建议 + 交接”，不直接写。
3. 检查其他工作树是否已改同一路径：`git -C ../GoalRoute-wt-<邻线> status --short`。
4. 在 PR 描述里先写“本 PR 只改：<路径>”，再动代码。

### 15–25 分钟：做最小一步并验证

1. 一次只做一个可验收的小步；不要同时改后端、前端、文档三条线。
2. 验证命令写进 PR 模板，输出原样贴；容器内跑测试要写容器名与工作目录。
3. 测试数据用后清理；`probe-*` 清理按既有台账口径，先 SELECT 再 DELETE。
4. 涉及迁移、契约、闸门、生产/共享环境，立即停并升级给用户，不自行解除。

### 25–30 分钟：开 PR 与交接

```powershell
git add <只加本线文件>
git commit -m "<type>(<scope>): <一句为什么>"
git push git@github.com:TianhuaYuan/GoalRoute.git HEAD:<分支名>
gh pr create --base main --head <分支名> --title "<标题>" --body "<按 §4.2 模板>"
```

最后检查：

- PR 里没有 P 类文件改动；有就撤回，改成变更清单。
- PR 里没有“已验证”但没有命令输出的句子。
- 不点 Merge；等合并入口复核。
- 在 `docs/handoffs/` 写一页交接，或在 PR 描述写“接手人先读什么”。

## 7. 已发现的所有权冲突与文档缺失（2026-11-04 07:56 核查）

> 本节只记录核查时的事实，不代表已经修复。修复由对应 owner 走 PR；本治理线不越权改。

### 7.1 路径级冲突

| 编号 | 现象 | 冲突点 | 建议处理 |
| --- | --- | --- | --- |
| X-01 | 后端 R5 工作树修改 `backend/app/models/entities.py`，新增 `0005_planning_trace.py`，并新增 `docs/design/05-planning-trace.md` | `entities.py`/迁移属 C-01/C-02；`05-planning-trace.md` 属 D-07，但 05 编号已被 #101 的 `05-visual-direction-and-tokens.md` 占用 | 已处置（2026-11-04）：文件名改为 `10-planning-trace.md` 并同步引用；主题文档过时（已随 #105 合入）。数据线与后端 `entities.py` 冲突仍按 X-02 处置 |
| X-02 | 数据线工作树删除已提交的 `0005_agent_sessions_traces.py`、新增 `0006_agent_sessions.py`，并改 `entities.py`、`test_health.py`、`test_schema_constraints.py`，已提交 `scripts/seed/seed_demo.py` | 迁移/ORM/测试分别属 C-02/C-01/C-03；`scripts/seed/**` 属 C-09（演示）；数据线只拥有 D-06 | 数据线保留 `02-data-model.md`；ORM/迁移 diff 交后端；约束测试交测试；`scripts/seed` 交演示线或获授权后在 PR 说明 |
| X-03 | 安全线提交 `0ed8b6e` 修改 `backend/app/core/security.py`、`api/routes/auth.py`、`api/routes/proposals.py` | C-01 属后端；安全线只拥有 D-14 与 C-04 | 安全线保留报告与 `backend/tests/security/**`；业务代码 diff 交后端落地并复核 |
| X-04 | 测试分支 `test/quality-defense-suite` ref 为 `8127893`，但工作树 HEAD 为 `06b4b4b`，两者不一致 | 同一分支名对应两个 HEAD，无法判断哪个是待审版本；`1f9eaf1` 还改了 `backend/app/api/routes/planning.py` | 测试线先确认唯一 HEAD 并推送；`planning.py` 1 行改动交后端；测试 PR 只留测试与文档 |
| X-05 | 论文线提交 `8756102` 含 `docs/demo/**`，并曾在工作树改 `docs/design/**`、`docs/testing/**`、`prompts/planner-v1.md` | D-11 只拥有 `docs/thesis/**`；其余属演示、前端/后端、测试、合并入口 | 论文线只保留 `docs/thesis/**`；其他改动撤回或开交接单 |
| X-06 | 演示线把答辩证据写到 `docs/testing/evidence/2026-11-defense/` | D-09 属测试线；D-12 只给 `docs/demo/**` | 改放 `docs/demo/evidence/2026-11-defense/`；如需并入测试证据包，由测试线复制并标注来源 |
| X-07 | 文档总编线提交 `83a06f1` 同时改 `docs/00-project-brief.md`、`docs/ai/prompts/planner-v1.md`、`docs/design/02-data-model.md`、`docs/design/api-and-data-model-change-checklist.md`、`docs/testing/**`、`docs/thesis/**` | 分别属 D-01、P-11、D-06、D-07、D-09、D-11；文档总编只拥有 D-04/P-06 | 文档总编把跨线修改拆成建议清单交 owner；自己分支只保留 `architecture.md`、`glossary.md`、`EDITORIAL_REPORT.md`、ADR 与架构审计 |
| X-08 | 性能线工作树修改 `backend/app/api/routes/goals.py` | C-01 属后端；性能线只拥有 C-06 与 D-10 | `goals.py` 改动交后端；性能脚本留在本线，补 `docs/testing/performance/**` |
| X-09 | 后端 R5 工作树改 `backend/tests/api/test_health.py`、`test_openapi_contract.py`、`test_planning_proposals.py`、`test_planning_provider.py` | C-03 属测试线；后端线未在 PR 中写“测试授权” | 在 PR 描述补授权说明，或把测试改动交测试线复核后合入 |
| X-10 | 基础设施子流工作树修改 `docker-compose.yml` 并新增 `infra/grafana`、`loki`、`prometheus`、`promtail` | P-10 属后端/合并入口（同线子流），但变更未走合并入口复核；`infra/stack-observability` 与 `infra/stack-single-host` 两个分支指向同一 SHA `50715fe` | 合并入口确认采用哪个分支名并删除重复分支；`docker-compose.yml` 与 `infra/**` 一起审 |
| X-11 | 前端设计工作树在 #101 已合入 `06-page-specifications.md` 后又产生 1 项未提交修改 | D-08 owner 为前端，不跨线；但同一文件在 `main` 已有版本，未提交内容可能与 #101 冲突 | 先 `git merge origin/main`，确认改动是否仍有必要；无必要则丢弃，不重复提交 |
| X-12 | 产品、开源研究、架构三个分支保留着已由 #93/#97/#100/#98 合入的同内容提交 | 分支未清理，容易被误认为“还有未合入工作” | 合并入口确认内容一致后删除分支；不 force push、不改历史 |
| X-13 | 仓库根目录曾出现未跟踪 `_pr1.md` 草稿（复核时已不见）；多工作树存在大量历史分支 | 根目录草稿不属任何 owner；分支堆积增加误合并风险 | 草稿不入库；合并入口按 §4.5 清理已合并且无开放 PR 的分支，并在日志登记 |

### 7.2 文档缺失与事实漂移

| 编号 | 现象 | 影响 | 建议处理 |
| --- | --- | --- | --- |
| G-01 | `MULTI_AGENT_ORG.md` 与 `AGENT_WORKLOG.md` 之前不存在 | 没有路径级 owner、没有统一日志字段；并行线靠口头约定 | 本 PR 补齐；`DOC_SET.md` 由合并入口登记 |
| G-02 | `AGENT_ROLES.md` 只定义 5 个角色，当前实际有 12 条线、14 个工作树 | 新线没有职责与禁做项，容易出现“顺手改别人文件” | 合并入口在 `AGENT_ROLES.md` 增加“本文是并行线执行层附录”的指针；不重写角色正文 |
| G-03 | `PROJECT_STATUS.md` 快照写 `840eb34`（#78），实际 `main` 为 `06b4b4b`（#100） | 读者会误判最新合入点与验证状态 | 合并入口在下一个 PR 更新快照 SHA 与 #91–#101 状态 |
| G-04 | `TASK_LEDGER.md` 文件头写 `fd0ec5b`/`f6ca187`，与当前 `main` 不一致 | 台账开头事实过期，后面行却是新的 | 合并入口更新头部“最近更新”而不改历史行 |
| G-05 | `AGENT_ROLES.md`、`DOC_SET.md`、`MAIN_AGENT_HANDBOOK.md` 仍写 `docs/acceptance/` 随 PR #18 待审、未合入前不存在，但目录与文件已在 `main`，且 #93/#97 又新增两份 | 新 Agent 会误以为验收目录不可用 | 合并入口统一改为“已合入，路径存在”；历史 PR 描述不回改 |
| G-06 | `AGENT_ROLES.md` 第 30 行仍写 MySQL；`AGENTS.md`、本机 Docker 为 PostgreSQL 16 | 答辩或交接时数据库口径不一致 | 以 `D-2026-11-03-10` 为准；合并入口修 `AGENT_ROLES.md`，`requirements.md` §3 作为历史归档保留并加“基线已变更”注 |
| G-07 | `docs/research/reference-projects-2026-11.md` 仍把 `@ant-design/pro-components` / pro-chat 列为候选 | 与前端“禁止引入 pro-components”的硬约束冲突 | 开源研究线在 `docs/research/**` 标注“仅历史候选，不可用于本项目”；不改 `frontend-ui-kit.md` |
| G-08 | `docs/security/**` 与 `docs/testing/performance/**` 在 `main` 不存在 | 安全线与性能线没有文档落点，只能写到测试证据目录或其他目录 | 对应线开 PR 建目录与 README；先建目录再写证据 |
| G-09 | `docs/testing/performance/**` 仍为空，性能数字散落在 `docs/testing/evidence/**` 与 `docs/thesis/**` | 性能证据无稳定落点，论文引用口径不一 | 性能线把 #69 结果迁入 `docs/testing/performance/**` 并保留原证据链接 |
| G-10 | `AGENT_ROLES.md`/`DOC_SET.md` 未登记 `USER_REQUIREMENTS_REGISTER.md`、`requirements-gap-audit.md`、本文件、工作日志、`AGENT_WORKLOG.md`、新 ADR 范围 | 新 Agent 不知道这些文档的存在与优先级 | 合并入口在 `DOC_SET.md` 增加行；`AGENT_ROLES.md` 只加指针，不复制正文 |
| G-11 | ADR-0012 已定架构线拥有 `docs/decisions/**`，但 `AGENT_ROLES.md` 仍泛指“指定设计角色”，台账未记该所有权变更 | 架构线写 ADR、合并入口审 ADR 的边界不清 | 合并入口在 `AGENT_ROLES.md` 与 `DECISIONS.md` 补一句所有权说明 |
| G-12 | 分支命名与工作树数量未登记：14 个工作树、多个同内容分支、`test/quality-defense-suite` HEAD 与 ref 不一致 | 交接时无法判断哪个分支是有效版本 | 合并入口维护一张“线—工作树—分支—HEAD”快照表，或每轮在 `PROJECT_STATUS.md` 附 `git worktree list` |
| G-13 | #91–#101 共 8 个 PR 合入，但 `PROJECT_STATUS.md`、`TASK_LEDGER.md` 未同步，#92/#95/#97/#98/#100/#101 无命令输出记录 | 答辩前无法用一处文档说明“哪些已验证” | 合并入口统一回填；缺输出的按 V3 记录，不补写“通过” |
| G-14 | 演示线新增 4 个脚本/数据未提交，数据线已提交 `scripts/seed/seed_demo.py`，两者职责重叠 | 演示数据生成入口可能有两套 | 明确 `scripts/seed/**` 归演示线（C-09），数据线把已提交 seed 交演示线或改为设计说明 |

### 7.3 跨线交接队列（按优先顺序）

| 顺序 | 交接内容 | 从 | 到 | 完成判据 |
| --- | --- | --- | --- | --- |
| 1 | `entities.py` + `0005_planning_trace.py` / `0006_agent_sessions.py` 的模型与迁移 | 后端 R5 与数据模型 | 后端（统一实施） | 迁移编号唯一；`alembic upgrade/downgrade` 在本机通过并留输出；数据线只保留 `02-data-model.md` |
| 2 | `security.py`、`auth.py`、`proposals.py` 的安全改动 | 安全合规 | 后端 | 后端落地并跑安全负向测试；安全线复核后把风险状态从 Open 改为 Fixed |
| 3 | `planning.py` 1 行改动 | 测试质量 | 后端 | 后端确认语义不变，测试 PR 只保留测试 |
| 4 | `backend/tests/**` 4 个文件改动 | 后端 R5 | 测试质量 | 测试线复核并授权，或后端在 PR 写明授权理由 |
| 5 | `goals.py` 性能相关改动 | 性能容量 | 后端 | 后端确认无业务语义变化；性能脚本留在性能线 |
| 6 | `docker-compose.yml` + `infra/**` | 基础设施子流 | 合并入口 | 合并入口复核并只保留一个分支名；备份/恢复 runbook 同步 |
| 7 | `docs/testing/evidence/2026-11-defense/**` | 演示验收 | 演示/测试 | 移到 `docs/demo/evidence/**`，或由测试线接收并标注来源 |
| 8 | `docs/demo/**`、`docs/design/**`、`docs/testing/**`、`prompts/planner-v1.md` 的跨线修改 | 论文答辩与文档总编 | 对应 owner | 发起线只保留本线路径；其余由 owner 采纳或拒绝 |
| 9 | `scripts/seed/**` 所有权 | 数据模型 | 演示验收 | `scripts/seed/**` 归 C-09；数据线提交的 seed 由演示线接管或在 PR 说明 |
| 10 | P 类共享文档快照/登记 | 合并入口 | — | `PROJECT_STATUS` SHA 与 `main` 一致；`DOC_SET` 登记本文件、工作日志与 ADR-0012 |
| 11 | 同内容分支清理（`docs/ui-visual-system`、`docs/oss-research-2026-11`、`docs/product-faq`、`docs/product-acceptance`、`docs/architecture-defense` 等） | 各线 | 合并入口 | 确认已合入且无开放 PR 后删除；日志登记 |

## 8. 变更记录

| 日期 | 变更 | 依据 |
| --- | --- | --- |
| 2026-11-04 | 建立 12 线职责、36 条所有权矩阵、合并规则、30 分钟上手指南、冲突与缺口清单 | 用户 2026-11-04 指令；`main` `0caf6b0`；各线工作树实际状态 |
| 2026-11-04 07:56 | 按 `main` `06b4b4b` 与 14 个工作树刷新：矩阵增至 38 条（P-05 拆分、D-04/D-07/D-08/C-09/C-11 调整），冲突增至 13 条、缺口增至 14 条；补入 #91–#101 事实 | `git log`、`git worktree list`、各工作树 `git status` |
