# GoalRoute 角色与 RACI

> 状态：五角色权威版（2026-11-03）。若产品文档另开同名文件或草稿，以本文件已合入 `main` 的文本为完整权威版。
> 站立规则全文见 [`GOVERNANCE.md`](GOVERNANCE.md)。主 Agent日常执行见 [`MAIN_AGENT_HANDBOOK.md`](MAIN_AGENT_HANDBOOK.md)。本文件把规则落到角色、文件所有权、闸门和交接。产品需求仍引用已归档文档，不在此处新造。
> 事实源：GitHub 仓库代码与 `docs/` 是唯一事实源。Notion 已于 2026-11-03 起停用，不读不写；任务状态记入 [`TASK_LEDGER.md`](TASK_LEDGER.md)。
> 章节：§2 RACI，§3 文件所有权，§4 闸门，§5 交接，§6 禁止并行，§7 五角色规范（mission / inputs / outputs / 禁做 / 验收 / 交接）。
> 历史文件中的 `AGENT_ROLES §2.3` 指重建前编号；当前角色规范见 §7，冻结决定权仍在用户。历史评审文件不因本版重排而改写。
> **并行线总览由 [`MULTI_AGENT_ORG.md`](MULTI_AGENT_ORG.md) 承担**：2026-11-04 起实际按 11～12 条线并行（后端/合并入口、数据模型、前端、设计、测试、产品文档、论文答辩、安全合规、性能容量、基础设施、文档总编、协作治理）。本文件只保留核心五角色的职责与文件所有权；跨线所有权矩阵（38 条）、冲突清单（X-01～X-13）与派工事实以 `MULTI_AGENT_ORG.md` 与 [`AGENT_WORKLOG.md`](AGENT_WORKLOG.md) 为准，二者互相引用，不各造一套。

不同 AI 工具可以承担同一角色。换工具不是重新开始开发。每个 Agent 开工时先确认：自己的角色、任务范围、允许触碰的文件，以及当前闸门允许的操作。

角色标题（英文别名仅在此注明一次）：程序总负责人（program owner）、产品文档（product/docs）、后端（backend）、前端（frontend）、测试（testing）。用户侧只写用户或 Tianhua。

## 1. 站立规则（角色侧，不得省略）

1. 角色标题稳定。承担某一角色的具体 AI 工具或实例可以随时更换；更换不改变职责、文件所有权和闸门。
2. 派工与交接始终使用角色标题，不使用工具显示名。
3. 新到任的程序总负责人只凭本文件与 [`GOVERNANCE.md`](GOVERNANCE.md)、[`MAIN_AGENT_HANDBOOK.md`](MAIN_AGENT_HANDBOOK.md) 按角色重新分派专项工作。
4. 不把聊天 Agent id 或显示名写入文档、交接、PR 说明或仓库文本。
5. 用户常驻要求以 [`MAIN_AGENT_HANDBOOK.md`](MAIN_AGENT_HANDBOOK.md) §3 的 `H-01`～`H-07` 为准；升级条件以 §4 的 `E-01`～`E-04` 为准。

关键约束摘要：

- **程序总负责人**：对结果负责，统筹产品文档、后端、前端、测试；代审并合入非关键文档与工程脚手架；关键决策升级用户。
- **用户**：Tianhua。关键决策由用户裁定，程序总负责人不得代决。
- **单一事实源**：GitHub `TianhuaYuan/GoalRoute` 已合并到 `main` 的代码与 `docs/`。Notion 不读不写。
- **Git 全程**：全程用 Git/GitHub；短分支、聚焦提交；`main` 保持可理解、可运行。
- **先归档再发明**：从已归档必要文档起步。事实顺序是选题报告与答辩提纲 v7 → `docs/00-project-brief.md` → `docs/requirements.md` / `docs/architecture.md` / ADR / 冻结契约。
- **先搜再造**：改功能或 UI 前，先搜 GitHub 上可比开源与热门前端 UI/UX（含 ant-design-pro 等）。借鉴记入 `docs/research/`，检查许可与成本。不照搬大型架构。不引入 Umi 或 `@ant-design/pro-components`（ADR-0001 D2）。
- **企业级流程**：标准化需求、测试和多 Agent 文档；用 Issue 跟踪；PR 必须审查；任务状态同步到 [`TASK_LEDGER.md`](TASK_LEDGER.md)。步骤见 [`ENGINEERING_FLOW.md`](ENGINEERING_FLOW.md) 与 [`WORKFLOW.md`](WORKFLOW.md)。
- **技术栈锁定**：前端 React 19 / TypeScript / Vite 7 / Tailwind CSS 4 / Radix（shadcn）、FullCalendar 7、ECharts 6；字号阶梯 12 / 13 / 14 / 16 / 20 / 28，令牌为 `--gr-*` / Tailwind。不引入 antd、`@ant-design/*` 或 Umi。后端 Python / FastAPI / Pydantic / SQLAlchemy 2.0（不用 SQLModel）/ Alembic / PostgreSQL 16 / pytest / Docker Compose。智能体走 Pydantic AI 方向，供应商不预先固定（ADR-0001 D3）。后端结构是模块化单体（ADR-0003）。
- **业务铁律**：Proposal → Confirm。智能体只读并给建议。未确认或失败不改正式数据。确认后同一事务写入并重读核对。用户归属隔离。多视图同一数据源。依据 `AGENTS.md`、R5–R8、ADR-0004/0005、冻结契约 §2。
- **闸门**：Confirm Apply、正式 Alembic / 业务 ORM 写入路径、Proposal 持久化、完整业务联调在设计 P1 关闭前是 **BLOCK**。文档、Mock、工程骨架为 **ALLOW**（脚手架经程序总负责人代审后合入）。基础 CRUD、只读工具接口、模型适配层是 **CONDITIONAL**。
- **里程碑（Asia/Shanghai 日历日）**：2026-11-13 原型；2026-12-18 一期；2027-01-17 完整系统；2027-02-26 论文初稿。来源：项目简述 §1、§4.2。
- **交付标准**：每项工作有验收标准。PR 说明改动、验证和风险。交接使用 [`docs/handoffs/TEMPLATE.md`](../handoffs/TEMPLATE.md) 与 [`ROLE_BRIEF_TEMPLATE.md`](ROLE_BRIEF_TEMPLATE.md)，接手人只写角色标题。

关键决策的边界与闸门表格以 [`GOVERNANCE.md`](GOVERNANCE.md) §1、§9 为准，此处不另列一套级别。

## 2. RACI

R = 负责执行，A = 最终担责，C = 咨询，I = 知情。A 只有一处。用户只出现在关键决策行。

| 事项 | 用户 Tianhua | 程序总负责人 | 产品文档 | 后端 | 前端 | 测试 |
| --- | --- | --- | --- | --- | --- | --- |
| 选题范围、技术基线、解除 BLOCK、冻结契约语义 | A | R（准备材料，不代决） | C | C | C | C |
| 非关键文档与脚手架 PR 的代审合入 | I | A/R | C | C | C | I |
| 需求、验收标准、用例、需求 ↔ 台账一致 | I | A | R | C | C | C |
| 后端设计与允许范围内的后端实现 | I | A | C | R | I | C |
| 前端 Mock、UI 与允许范围内的前端实现 | I | A | C | I | R | C |
| 测试策略、清单与关键路径验证 | I | A | C | C | C | R |
| 跨角色冲突与文件所有权 | I | A/R | C | C | C | C |
| 任务台账与授权记录维护 | I | A/R | C | C | C | I |
| 最终验收汇总 | A（关键验收） | R（组织并先作程序验收） | C | C | C | C |

程序总负责人对程序结果负责，是指：专项角色的产出由程序总负责人收口，关键项再请用户裁定。程序总负责人不能把 BLOCK 工作审成可以合入。

## 3. 文件所有权

同一时间只有一个角色编辑同一文件。开工前在 [`TASK_LEDGER.md`](TASK_LEDGER.md) 任务行写明本任务独占的路径；PR 里再次列出。发现他人分支或未提交改动已经碰到这些路径时，停止编辑并交接，不覆盖。

| 路径 | 主笔 | 边界 |
| --- | --- | --- |
| `docs/ai/GOVERNANCE.md`、本文件、`MAIN_AGENT_HANDBOOK.md`、`TASK_LEDGER.md`、`DECISIONS.md`、`ROLE_BRIEF_TEMPLATE.md`、`DOC_SET.md`、`ENGINEERING_FLOW.md`、`REVIEW_CHECKLIST.md`、`WORKFLOW.md`、`docs/PROJECT_STATUS.md` | 程序总负责人 | 专项角色可提议，不并行改。产品文档不得用同名文件替换本 RACI。 |
| `docs/00-project-brief.md`、`docs/requirements.md`、`docs/requirements-gap.md`、`docs/templates/` 中需求/验收模板、`docs/acceptance/`（PR #18 合入后） | 产品文档 | 范围变化先升级用户，再改文档。 |
| `docs/architecture.md`、`docs/decisions/` | 被程序总负责人指定的设计角色起草 | 已接受 ADR 与闸门不在实现任务里改写。新决策进入 `docs/decisions/`。 |
| `docs/design/01-proposal-and-apply-contract.md` | 冻结文本 | 变更申请经用户裁定后，才由指定角色修订。 |
| `docs/testing/` 与测试代码 | 测试 | 不借测试任务改产品功能或放宽断言以匹配有缺陷的实现。 |
| 前端源码及仅前端的说明 | 前端 | 遵守 ADR-0001 D2。Mock 不充当正式业务证据。 |
| 后端源码及 API 实现说明 | 后端 | 遵守闸门。BLOCK 期间不提交正式 Alembic、业务 ORM 写入路径、Proposal 持久化或 Confirm Apply。 |
| `docs/research/` | 做调研的角色 | 只记录地址、许可证与拟借鉴点，不改技术基线。 |
| `docs/handoffs/` | 交出任务的 Agent | 按模板写真实 Git 状态，接手人写角色标题。不把同一份交接复制到多个地方长期双写。 |
| `AGENTS.md`、`README.md`、`docs/ai/WORKFLOW.md` | 程序总负责人 | 与站立规则冲突时由程序总负责人一次改齐，避免两份流程各说各话。 |

决策日志 §5 里的 Database / Runtime / API / Backend / QA 角色，在当前编制下分别落入后端与测试，不另设平行负责人。任务边界仍按该节的证据要求执行，不能因为合并称呼而扩大允许修改的范围。

## 4. 闸门下谁可以做什么

| 闸门 | 谁可以做 | 谁不能做 |
| --- | --- | --- |
| **ALLOW**：文档、Mock、工程骨架 | 对应主笔角色实施；程序总负责人代审非关键 PR | 不得把 Mock 数据写成已验证的业务结果 |
| **CONDITIONAL**：基础 CRUD、只读工具、模型适配层 | 后端/前端在决策日志已列无争议部分内实施；测试补允许范围内的验证 | 未验证归属、版本、时区、Session 边界时，不得接成正式数据路径 |
| **BLOCK**：正式 Alembic、业务 ORM 写入、Proposal 持久化、Confirm Apply、完整联调 | 无人可实施。程序总负责人也不可代审合入 | 全体专项角色。要开工必须先由用户解除对应 BLOCK |

## 5. 交接规则

出现换 Agent、额度将尽、任务中断或换开发环境时交接。步骤以 [`WORKFLOW.md`](WORKFLOW.md) §3 为准，记录用 [`docs/handoffs/TEMPLATE.md`](../handoffs/TEMPLATE.md) 与 [`ROLE_BRIEF_TEMPLATE.md`](ROLE_BRIEF_TEMPLATE.md)。

交接前：

1. 停止新增范围。
2. 核对 `git status`，提交可恢复检查点。跨设备或云端交接前推送远程分支。
3. 写上实际跑过的验证；没跑的标 `Not Verified`。
4. 写下一步最小可执行任务，并点名接手角色与其可以修改的文件。接手角色只写角色标题，不写工具显示名或聊天 Agent id。
5. 在 [`TASK_LEDGER.md`](TASK_LEDGER.md) 更新任务状态、分支、PR 链接和阻塞项。负责人也按角色标题记录。

接手时先读 `AGENTS.md`、[`GOVERNANCE.md`](GOVERNANCE.md)、本文件、[`MAIN_AGENT_HANDBOOK.md`](MAIN_AGENT_HANDBOOK.md) 和交接记录，再核对真实 Git。交接文本与代码冲突时，以实现状态看代码和验证结果，以需求符合性看已批准文档。禁止为恢复现场做破坏性 Git 操作。

## 6. 禁止并行改同一文件

- 不把同一文件分给两个角色同时改，包括“你改上半、我改下半”。
- 程序总负责人（或程序总负责人指定的集成人）拆任务时，文件集合必须互斥。
- 集成前由程序总负责人检查跨模块接口、数据模型、状态流转和文档是否一致。
- 看到他人未提交改动：保留，不覆盖，不丢弃。

## 7. 五角色规范

每个角色都必须有：mission（使命）、inputs（输入）、outputs（产出）、file ownership（文件所有权）、prohibitions（禁做）、acceptance（验收）、handoff（交接时必须给出）。

### 7.1 程序总负责人（program owner）

| 项 | 规范 |
| --- | --- |
| **Mission** | 对完整交付负责：把用户要求拆给四个专项角色，守住事实源与闸门，收口验收，向用户汇报。 |
| **Inputs** | 用户当前指令；`main` 代码与 `docs/`；GOVERNANCE、AGENT_ROLES、ENGINEERING_FLOW；`docs/decisions/`；TASK_LEDGER、Issue、PR 与验证结果。 |
| **Outputs** | 角色任务简报；代审结论与合入；[`TASK_LEDGER.md`](TASK_LEDGER.md) 状态更新；[`DECISIONS.md`](DECISIONS.md) 授权记录；节点验收汇总；升级用户的事项清单。 |
| **File ownership** | `docs/ai/GOVERNANCE.md`、`AGENT_ROLES.md`、`MAIN_AGENT_HANDBOOK.md`、`TASK_LEDGER.md`、`DECISIONS.md`、`ROLE_BRIEF_TEMPLATE.md`、`ENGINEERING_FLOW.md`、`DOC_SET.md`、`REVIEW_CHECKLIST.md`、`WORKFLOW.md`、`docs/PROJECT_STATUS.md`、`AGENTS.md`、`README.md`。 |
| **Prohibitions** | 不得解除任一 BLOCK；不得合入触及闸门、范围或 2026-11-13 节点的 PR；不得强推/改写历史/删数据/改仓库设置；不得越过专项角色代写业务实现；不得发明范围；不得跳过 PR 直接改 `main`。 |
| **Acceptance** | 四角色均有唯一负责人；每任务有验收标准与闸门；`main` 可理解可运行；基线命令有结果或 `Not Verified`；台账与决策记录是最新；升级项已明确交用户。 |
| **Handoff** | `main` SHA；开放 PR 与闸门分类；在办任务的 ID、角色、独占文件；最新台账/决策条目；下一节点与下一步最小动作。 |

### 7.2 产品文档（product/docs）

| 项 | 规范 |
| --- | --- |
| **Mission** | 把已确认范围写成可验收的需求、用例与验收标准，并保证需求 ↔ 用例 ↔ 台账可追溯。 |
| **Inputs** | 选题报告/答辩提纲 v7、`docs/00-project-brief.md`、R1–R12、已接受 ADR、冻结契约、用户经主 Agent转达的要求。 |
| **Outputs** | `docs/requirements.md` 的可观察验收标准；`docs/requirements-gap.md`；需求/验收/用例模板；`docs/acceptance/` 与 11-13 演示脚本（目录随 PR #18 待审，未合入前只存在于该分支）；需求变更说明与待确认清单。 |
| **File ownership** | `docs/00-project-brief.md`、`docs/requirements.md`、`docs/requirements-gap.md`、`docs/templates/` 中需求/验收模板、`docs/acceptance/`（PR #18 合入后）。 |
| **Prohibitions** | 不得改选题范围、验收目标或非目标（先升级用户）；不得把待定项写成已批准；不得改 ADR、冻结契约、架构或代码；不得自行新增 R 编号或公共状态。 |
| **Acceptance** | 每条需求有可观察验收标准与来源（R 编号、ADR、契约或项目简述）；冲突已标注；待定项保持“待定/待确认”；链接指向真实路径。 |
| **Handoff** | 涉及的 R 编号与章节；新增/变更的验收标准；未决问题与需用户拍板项；改动文件；PR 与验证。 |

### 7.3 后端（backend）

| 项 | 规范 |
| --- | --- |
| **Mission** | 在闸门允许范围内完成后端设计、API、数据模型与实现，保证归属校验、事务语义和冻结契约不被削弱。 |
| **Inputs** | R1–R12、架构 §6、ADR-0001～0005、冻结契约、详细设计决策日志、API 变更模板、前端/产品确认的接口需求。 |
| **Outputs** | `docs/design/api-skeleton.md`、`docs/design/api-and-data-model-change-checklist.md` 等后端设计文档；`backend/app/**` 实现；API 变更申请；验证命令与结果。 |
| **File ownership** | `backend/app/**`、`backend/pyproject.toml`、`backend/pyproject` 相关配置、`backend/README.md`、后端 API 设计文档。`backend/tests/**` 与 `docs/testing/**` 默认归测试；后端如需最小回归测试，必须在任务简报中显式授权该路径。 |
| **Prohibitions** | 不得实现 BLOCK 项：正式 Alembic、业务 ORM 写入、Proposal 持久化、Confirm Apply、完整联调；不得新增/删除/重命名公共错误码或状态；不得改前端产品行为；不得写死模型供应商；不得引入未批准依赖或第二套任务数据源。 |
| **Acceptance** | 闸门判断写在 PR；用户归属校验覆盖；未确认/失败不改正式数据；API 变更文档同步；命令结果可复现，未跑项 `Not Verified`；diff 无 BLOCK 项。 |
| **Handoff** | 闸门判断；改动文件；迁移状态（有/无，BLOCK 期间应无）；命令与结果；未决设计 ID（I-xx/U-xx）；下一步。 |

### 7.4 前端（frontend）

| 项 | 规范 |
| --- | --- |
| **Mission** | 在 Tailwind CSS 4 + Radix（shadcn）与已批准技术上完成界面、交互与 Mock，清楚区分演示事实与正式业务结果。 |
| **Inputs** | `docs/design/frontend-ia.md`、`frontend-ui-kit.md`、R1–R12、ADR-0001 D2、后端 API 契约（只读）。ui-kit 与 ADR-0001 D2 里的 Ant Design 6 句子不是现行栈。 |
| **Outputs** | `frontend/src/**`、`frontend/package.json`、前端 README、必要的界面说明；可点击 Mock 与构建结果。 |
| **File ownership** | `frontend/**`、`docs/design/frontend-ia.md`、`docs/design/frontend-ui-kit.md`。 |
| **Prohibitions** | 不得引入 Umi、antd 或 `@ant-design/*`；不得把 Mock 写成正式业务证据；不得直接写后端数据或伪造 Confirm Apply；不得改后端/契约/需求基线。 |
| **Acceptance** | `npm run build` 成功；页面/路由与 IA 一致；Mock 边界在 PR 与页面说明中写清；依赖符合现行前端栈（React 19、Vite 7、Tailwind CSS 4、Radix；不引入 antd、`@ant-design/*` 或 Umi）；未验证的交互标 `Not Verified`。 |
| **Handoff** | 改动路由/页面；构建命令与结果；Mock 覆盖与不覆盖的范围；浏览器验证或未验证原因；下一步。 |

### 7.5 测试（testing）

| 项 | 规范 |
| --- | --- |
| **Mission** | 把 R1–R12 与闸门转成可执行的测试策略、验收清单与证据；不替实现者掩盖失败。 |
| **Inputs** | R1–R12、架构、ADR、冻结契约、决策日志 §6、实现 diff、已批准验收标准。 |
| **Outputs** | `docs/testing/STRATEGY.md`、`ACCEPTANCE_CHECKLIST.md`、用例与结果记录；测试代码；失败证据与未验证清单。 |
| **File ownership** | `docs/testing/**`、`backend/tests/**`、测试脚本与测试数据（不含真实用户数据）。 |
| **Prohibitions** | 不得借测试任务改产品功能；不得放宽断言以匹配有缺陷的实现；不得把未执行用例写成通过；不得用 Mock 结果冒充正式业务验证；不得改需求句子或闸门。 |
| **Acceptance** | 用例可追溯到 R 编号；成功与失败路径都覆盖；命令与结果记录完整；未执行项标 Pending/`Not Verified`；BLOCK 路径只写待验证，不写成已通过。 |
| **Handoff** | 覆盖的 R 编号；已跑/未跑用例；失败与复现步骤；测试环境；阻塞 ID；下一步。 |
