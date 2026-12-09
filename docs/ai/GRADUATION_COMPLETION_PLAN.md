# GoalRoute 毕业设计完成计划（依赖驱动）

## 当前执行顺序（2026-12-06）

1. **程序总负责人**已于 2026-12-09 把后端专项分支 `dev/backend-plan-20261120` 并入助手分支。共同路径自动合并，两边内容都保留：运行期 `httpx` 与 `pydantic-ai-slim` 同时在依赖里；文档顶部的 2026-12-06 入口与 2026-11-20 注记并存。迁移链为 `0009_model_settings_audit` → `0010_assistant_preferences` → `0011_session_create_idempotency`。
2. **前端、后端与测试**在隔离数据上复验真实模型的关键操作，从自然语言请求到确认、写入和刷新回读，并检查桌面与窄屏。当前自动化测试与受控模型验证见 [开发交接](../handoffs/2026-12-06-worktree-sync.md)。
3. **产品文档**在验证后同步使用说明、演示流程和验收证据。论文冻结数字保持各自原有取数基线，新结果在开发验证记录中单独注明。

下文记录原依赖与验收判据。当前工作树、GitHub Issue 和 PR 状态以 [开发交接](../handoffs/2026-12-06-worktree-sync.md) 为入口。

> 状态日期：2026-11-03。依据 `D-2026-11-03-14`：学校节点（11-13 原型、12-18 一期、01-17 完整系统、02-26 论文初稿）不再作为排期约束，改为按依赖顺序推进到毕业设计完成。
> 本页只写差距、依赖与可验证判据，不写时间承诺。闸门与授权见 [`DECISIONS.md`](DECISIONS.md)，逐项进展见 [`TASK_LEDGER.md`](TASK_LEDGER.md)。

## 0. 判定原则

1. 每项只有「有 / 无 / 半成品」三态，不写"基本完成"。
2. 完成判据必须是可执行、可复现的：测试名 + 命令 + 观察结果，或可指向的文件产物。
3. 依赖先后的唯一依据是"谁先产出对方需要的输入"，不是日期。
4. 用户必须提供的输入（真实模型 key、论文/答辩要求、部署目标）单列 §6；缺这些时做可插拔骨架 + 确定性 fallback，不把"接不了模型"当停工理由。

## 1. 核心功能

| 项 | 现状 | 缺什么 | 依赖 | 完成判据 |
| --- | --- | --- | --- | --- |
| 真实生成引擎 | **已落地（2026-11-03，PR #46）**：`app/services/providers.py` 提供 `mock` / 确定性 / OpenAI 兼容三态，结构化校验 + 失败回退 + prompt 与评测集已入库；无 key 时全链路走 mock（提案摘要可见 `provider=mock`）；接入说明见 [`MODEL_PROVIDER_SETUP.md`](MODEL_PROVIDER_SETUP.md)；真实 provider 已于 2026-11-13 接入并跑通真实端点（#178），当前环境 `.env` 已配置 DeepSeek `deepseek-flash`，运行时 `effective=openai`、`fallback=false`，并产出 10 轮 × 3 版提示词的分域质量分布 | 消融实验与跨模型/温度对比；人工语义评分 | 已完成（key 仅存本机 `.env`） | `MODEL_PROVIDER=mock` 与 `=openai` 均可跑通；坏输出被 schema 拒绝并回退；评测集断言全绿 |
| Proposal 全生命周期 | **契约范围内已落地（2026-11-04）**：`INITIAL` / `ADJUSTMENT` 两种生成模式、`GET` 读取、`PUT` 编辑（`proposalRevision+1`）、`REJECT` 终态、confirm 应用、过期读取与确认冲突、幂等重放均有真实 HTTP 用例（PR #36 / #47）；终态守卫与 `isStale` 读取由 `test_terminal_proposal_guards` / stale 用例补证（`D-2026-11-04-04`）。口径澄清：契约只有两种 mode，**「UPDATE」对应 `PUT` 编辑、「REOPEN」属于任务状态重开（PR #42）**，不是第三种生成模式 | 过期提案的**物理清理**策略（U-09 保留期未定，且不删数据，当前不实现）；独立集成审查重跑 | 真实生成引擎（复用同一输出校验） | 读取/编辑/拒绝/确认/过期冲突各有真实 HTTP 用例；REJECT 后不可 confirm、APPLIED 后不可编辑/拒绝；过期读取 `isStale=true` 且差异可读、确认返回 `409 SOURCE_VERSION_CONFLICT` |
| 任务 / 执行 / 进度 / 日历闭环 | **已落地（2026-11-04，PR #55）**：任务状态写入、执行记录追加与 24h 限窗更正（U-10）、审计同事务；`GET /goals/{goalId}/stats`（U-12）与 `GET /goals/{goalId}/calendar`（U-08 阈值 `DUE_SOON_DAYS` 默认 3，可配）均有真实库用例；前端 api 模式已接 stats/calendar/PATCH/执行记录/方案拒绝编辑，并完成一次自动化浏览器主链路走查。**2026-11-20 补同源口径 2 条真实库用例**：容量 0 且有任务时 `loadRate=null`；任务完成后 `stats.plannedMinutes` 仍等于 `sum(calendar.weeks[].plannedMinutes)` | 日历跨时区展示人工复核 | 无 | 记一条执行记录后进度在同一 `sv-*` 上变化；刷新后一致；契约测试覆盖 |
| 权限与审计 | **已落地（2026-11-04，PR #60）**：会话 Cookie + CSRF 双提交、所有权校验、`goal_audits` 同事务写入；新增只读 `GET /goals/{goalId}/audits`（按目标/时间/实体类型，`D-2026-11-04-16`）；新增越权负向用例：他人 detail/stats/calendar/proposals/audits 读取与任务 `PATCH`、执行记录 `POST` 一律 `404` 且不推进版本。仍无角色/多租户（不在本轮范围）。**2026-11-20 U-13 参数证据补齐**：12h/Cookie/CSRF/轮换已有测试，新增每小时清理与 Argon2id 参数断言 | 角色与多租户模型（需产品定义）；`security-report.md` §7 非 U-13 残余风险 | 无 | 他人资源一律 404/403；审计可按目标与时间范围查询；越权测试在容器内通过 |

## 2. 质量

| 项 | 现状 | 缺什么 | 依赖 | 完成判据 |
| --- | --- | --- | --- | --- |
| 测试覆盖 | **已建基线（2026-11-04）**：容器内全量 `109 passed`，`--cov=app` → `2177 statements / 197 missed / 91%`（不设门槛，`D-2026-11-04-08`）；关键模块负向用例覆盖（越权、版本冲突、幂等、限窗更正、终态守卫）；前端 Vitest `9 files / 52 passed`（adapter/client/store/降级 + 6 个主要页面，已接入 CI，`D-2026-11-04-34`）；`ruff`/`mypy` 均 `0` 错误。**2026-11-08 快照**：后端 `165 passed`、前端 `20 files / 129 passed`。**2026-11-14 现状**：后端 `214 passed`（26 个测试文件）、前端 `25 files / 158 passed`、覆盖率 `2836 / 169 / 94%`（2026-11-13 深夜实测）。**2026-11-20 本机实测**：后端 `228 passed`（A2 +2、A3 +2），`ruff check .` 与 `mypy app` 均 0 错；`scripts/test-backend.ps1` 可一条命令在临时库跑全量测试并自动清理；冻结口径仍按 2026-11-16 的 `224` 不改 | 读屏（NVDA/VoiceOver）组件级走查、Playwright 端到端（axe 已于 2026-11-14 扫十页双主题清零） | 无（读屏可本机补；E2E 需外网/隔离库授权） | `pytest --cov` 有基线数字并记入证据；关键模块有负向用例清单；主要页面有渲染/空态/错误态/回调用例 |
| 迁移可逆 | **已证据（2026-11-03，PR #47）**：scratch 库 `head → 0003 → 0002 → 0001 → head` 每步版本正确；`0001` 仅 `alembic_version`，回 `head` 后 11 表；开发库已 `pg_dump` 备份 | 生产库预演与回滚演练 | 用户给目标环境 | 空白库升降级全部成功，输出入库 |
| 崩溃与并发 | **已证据（2026-11-03，PR #47；2026-11-20 补进程级）**：advisory lock + 60 s 租约 + 同键/异键并发 + 重放/回滚 + 终止数据库后端连接后锁释放与收敛；**2026-11-20 补进程级 `kill -9` 与提交响应丢失的独立网络层原始记录**（[`2026-11-20-gates`](../testing/evidence/2026-11-20-gates/README.md)）：SIGKILL 后 advisory lock 释放、`tasks=0`、重放收敛 `FAILED_ROLLED_BACK / 503`；响应丢失场景服务端已提交、同键重放 `200 APPLIED replayed=true` 且仅 1 条 SUCCEEDED | 原始输出已补齐；独立集成审查已于 2026-11-20 本机重跑（条件 READY，对外签字仍待） | 无（可本机补） | 三项实验有原始输出与数据库一致性检查，未通过项如实标注 |
| CI | **已落地（2026-11-04，PR #53/#57/#59/#60）**：GitHub Actions 两条必需检查 `backend` / `frontend`，只用免费开源 runner，不部署、不接付费服务（`D-2026-11-04-07`）；最近一次 PR #60 全绿（backend 1m8s / frontend 51s） | 失败样例留档（可选） | 无 | PR 上出现必需状态检查；失败样例可见 |

## 3. 工程

| 项 | 现状 | 缺什么 | 依赖 | 完成判据 |
| --- | --- | --- | --- | --- |
| 环境与部署 | **本机 dev/test 已加固（2026-11-20）**：`docker-compose.yml` 已有 `db healthy → backend healthy → frontend-app` 顺序与 opt-in `test` profile（tmpfs 测试库、跑完即退）；新增 `scripts/dev-up.ps1` / `dev-down.ps1`，一条命令起停、自动 `alembic upgrade head`、以 `/api/v1/ready` 200 为真就绪门槛；`dev-down.ps1` 不传 `-v`，保留数据卷。**runtime 镜像已落地（2026-11-20，本分支）**：`backend/Dockerfile` 拆为 `runtime` / `dev` 两 target，`runtime` 只装运行依赖（顶层导入的 `httpx` 已从 dev extra 移入主依赖）、非 root、不含 tests/dev tools；本机 `--target runtime` 构建成功，`import app.main`、`/health` 与 `/api/v1/health` 200、连 scratch 库时 `/api/v1/ready` 200、OpenAPI 本机 35/42，CI 新增构建/导入门禁；`scripts/build-runtime.ps1` 可按 HEAD 打完整/短 SHA 标签并冒烟 | 生产目标环境与镜像仓库/签名；TLS、反向代理、多 worker、APM/日志聚合与备份策略属 B 档设计，不因本机镜像自动落地 | 部署目标环境（用户提供） | 干净机器按 README 一条命令起全栈；`/health`、`/ready` 均 ok；`docker build --target runtime` 可构建并启动 |
| 密钥管理 | **本机 dev 已补齐（2026-11-20）**：`.env.example` 覆盖 21 个应用字段与 24 个 compose 变量（29 键）；`SESSION_COOKIE_SECURE=true`、演示开关默认 `false`；CI 新增零依赖 `secret-scan`，只扫受跟踪文件、不回显命中值、白名单按路径+规则精确放行（当前 0 findings）；同脚本新增 `--history`（2026-11-20，本分支），扫 HEAD 可达全历史 blob，当前 2391 blob / 0 findings，CI 以 `fetch-depth: 0` 跑两步 | 生产 key 轮换策略、**gitleaks 级规则库与熵评分**（本轮历史扫描不等于该档位）、前端 `DUE_SOON_DAYS` 硬编码漂移 | provider 接口 | `.env.example` 覆盖全部键；`git grep` 无明文；CI 有 secret 扫描 |
| 可观测性 | **已落地（2026-11-04，PR #57/#59）**：单行 JSON 日志、`requestId` 贯穿日志/响应头/错误信封、进程内错误收件箱与最小指标端点（均仅 `APP_ENV=local`，不接第三方，`D-2026-11-04-13`/`-15`）；未接外部 APM 与指标存储 | 外部 APM/日志聚合（需用户授权与预算） | 无 | requestId 贯穿日志与错误信封；确认/恢复事件可检索；有最小指标端点 |
| 备份与恢复 | **已证据（2026-11-04）**：`pg_dump -Fc` → scratch 库 `pg_restore` → 11 表行数一致 → 清理；开发库未动（证据 §9）；2026-11-20 `backup.ps1` 增可选 `-Retain N`，校验成功后只清理同前缀旧 dump | 定时备份、异地存储、恢复后应用可读 | 生产目标环境 | 恢复演练有原始输出；生产策略待环境 |

## 4. 交付

| 项 | 现状 | 缺什么 | 依赖 | 完成判据 |
| --- | --- | --- | --- | --- |
| 文档 | **半成品**：设计、契约、决策、台账、证据包齐全；论文素材已按通用工程结构起草（[`docs/thesis/`](../thesis/README.md)，2026-11-04），待校方模板校准 | 论文目录映射（章 → 现有文档）、系统说明书的"实现 vs 设计"对照 | 核心功能稳定 | 论文每章能指向仓库文档或实验输出，无空章节 |
| 架构图 | **已落地（Mermaid 源文件）**：[`docs/thesis/06-diagrams.md`](../thesis/06-diagrams.md) 含部署/运行拓扑、Confirm Apply 时序、任务写入时序、核心数据模型 ER 与请求可观测链路；[`docs/design/02-data-model.md`](../design/02-data-model.md) 另有 ER 源，[`production-readiness.md`](../design/production-readiness.md) 有 B 档目标拓扑。2026-11-20 把旧图里的「目标行锁」校正为 `pg_try_advisory_xact_lock` + 60 秒不可续租约 + 短事务登记 | 校方模板下的图片导出与排版 | 确认流程固化 | 三张图有源文件且与代码一致；论文排版待校方模板校准 |
| 演示 | **半成品**：Mock 主路径可演示；api 浏览器写入未验证 | 演示手册、api 写入的人工点检路径、失败兜底讲法 | 前端 minor 清理 | 照手册可完成一次无卡顿演示；api 环节有人工点检清单 |
| 评测报告 | **Mock 基线已产出（2026-11-04）**：`backend/scripts/evaluate_planner.py` 可复跑（结构合法率/回退率/最少新建任务/耗时），报告 [`docs/testing/planner-eval-2026-11-04.md`](../testing/planner-eval-2026-11-04.md)；3/3 合法、0 回退、均值 `0.09 ms`（**仅 mock**）；真实 provider 端到端与 10 轮分布已于 2026-11-13 补齐 | 人工语义评分；更大评测集；消融与跨模型对比 | 已完成（DeepSeek key 本机配置） | 评测脚本可复跑，产出固定格式报告；mock 与真实 provider 可对比 |

## 5. 依赖顺序（只排先后，不排日期）

1. **真实生成引擎 + provider 抽象**（§1 第 1 行）：产出结构化计划，供 Proposal 全生命周期复用。
2. **Proposal 全生命周期补齐**（§1 第 2 行）：依赖 1 的输出校验；同时解锁 REJECT 与过期清理。
3. **进度与日历闭环**（§1 第 3 行）：依赖任务/执行写入（已具备）与 U-12 口径。
4. **权限与审计查询**（§1 第 4 行）：独立可做，越权负向测试先于功能扩展。
5. **崩溃/并发/迁移可逆实验**（§2 第 2–3 行）：独立可做，是闸门签字的证据前置。
6. **CI**（§2 第 4 行）：等 5 的测试稳定后接入，避免接一个会红的流水线。
7. **可观测性**（§3 第 3 行）：确认流程固化后加结构化日志与指标。
8. **部署与密钥**（§3 第 1–2 行）：等用户给目标环境后执行；在此之前只做 dev 单命令与 `.env.example`（模型 provider 的键已写入 `MODEL_PROVIDER_SETUP.md`）。
9. **交付物**（§4）：文档与架构图可并行起草，评测报告必须等 1 完成；论文素材（`docs/thesis/`）已先行起草，待校方模板到位后重排。

## 6. 必须用户提供才能做

| 项 | 需要什么 | 没有时的做法（不视为停工） |
| --- | --- | --- |
| 真实模型 provider | 供应商、API key、base URL、模型名、配额与合规要求 | `MODEL_PROVIDER=mock` 跑通全链路；OpenAI 兼容实现写好但默认关闭 |
| 论文与答辩要求 | 学校模板、字数/章节要求、查重与引用规范、答辩形式 | 按通用工程论文结构起草，标注"待校方模板校准" |
| 部署目标环境 | 主机/云、域名、TLS、数据库与对象存储、密钥管理方式 | 只维护 Docker dev 档位；生产闸门不签 |
| 演示与验收偏好 | 是否允许 Mock 演示、是否必须 api 现场写入 | 手册同时给 Mock 主路径与 api 人工点检 |

## 7. 第一批开工项（本文件所在 PR 之后立即执行）

1. `MODEL_PROVIDER` 抽象 + `mock` provider + OpenAI 兼容实现（默认关闭）+ 结构化输出校验 + 失败回退确定性 planner。
2. prompt 与评测集入库：`docs/ai/prompts/planner-v1.md`、`backend/tests/evals/plan_cases.json`、评测测试。
3. 崩溃/并发/迁移可逆三项实验，输出写入 [`../testing/evidence/`](../testing/evidence/) 与本路线图对应的闸门文档。
