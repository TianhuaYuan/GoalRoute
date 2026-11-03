# GoalRoute 角色与 RACI

> 状态：角色权威版（2026-11-03）。若产品文档另开同名文件或草稿，以本文件已合入 `main` 的文本为完整权威版。
> 站立规则全文见 [`GOVERNANCE.md`](GOVERNANCE.md)。本文件把这些规则落到角色、文件所有权、闸门和交接。产品需求仍引用已归档文档，不在此处新造。

不同 AI 工具可以承担同一角色。换工具不是重新开始开发。每个 Agent 开工时先确认：自己的角色、任务范围、允许触碰的文件，以及当前闸门允许的操作。

角色标题（英文别名仅在此注明一次）：程序总负责人（program owner）、产品文档（product/docs）、后端（backend）、前端（frontend）、测试（testing）。用户侧只写用户或 Tianhua。

## 1. 站立规则（角色侧，不得省略）

与 [`GOVERNANCE.md`](GOVERNANCE.md) §1.1 同一条规则：

1. 角色标题稳定。承担某一角色的具体 AI 工具或实例可以随时更换；更换不改变职责、文件所有权和闸门。
2. 派工与交接始终使用角色标题，不使用工具显示名。
3. 新到任的程序总负责人只凭本文件与 [`GOVERNANCE.md`](GOVERNANCE.md) 按角色重新分派专项工作。
4. 不把聊天 Agent id 或显示名写入文档、交接、PR 说明或面向 Notion 的仓库文本。

- **程序总负责人**：对结果负责，监督产品文档、后端、前端、测试。只有关键决策升级给用户。非关键文档与脚手架，程序总负责人可代审、代合入。
- **用户**：Tianhua。程序总负责人不得代决关键决策。
- **双轨真相源**：Notion 是状态、任务板和交接调度中枢。GitHub 仓库 `TianhuaYuan/GoalRoute` 是代码与文档事实源（`docs/` + 实现）。
- **Git 全程**：全程用 Git/GitHub；短分支、聚焦提交；`main` 保持可理解。
- **先归档再发明**：从已归档必要文档起步。事实顺序是选题报告与答辩提纲 v7 → `docs/00-project-brief.md` → `docs/requirements.md` / `docs/architecture.md` / ADR / 冻结契约。
- **先搜再造**：改功能或 UI 前，先搜 GitHub 上可比开源与热门前端 UI/UX（含 ant-design-pro 等）。借鉴记入 `docs/research/`，检查许可与成本。不照搬大型架构。不引入 Umi 或 `@ant-design/pro-components`（ADR-0001 D2）。
- **企业级流程**：标准化需求、测试和多 Agent 文档；用 Issue 跟踪；PR 必须审查；进度同步 Notion。步骤见 [`ENGINEERING_FLOW.md`](ENGINEERING_FLOW.md) 与 [`WORKFLOW.md`](WORKFLOW.md)。
- **技术栈锁定**：前端 React / TypeScript / Vite / Ant Design 6、FullCalendar 7、ECharts 6。后端 Python / FastAPI / Pydantic / SQLAlchemy 2.0（不用 SQLModel）/ Alembic / MySQL / pytest / Docker Compose。智能体走 Pydantic AI 方向，供应商不预先固定（ADR-0001 D3）。后端结构是模块化单体（ADR-0003）。
- **业务铁律**：Proposal → Confirm。智能体只读并给建议。未确认或失败不改正式数据。确认后同一事务写入并重读核对。用户归属隔离。多视图同一数据源。依据 `AGENTS.md`、R5–R8、ADR-0004/0005、冻结契约 §2。
- **闸门**：Confirm Apply，以及正式 Alembic / 业务 ORM 写入路径，在设计 P1 关闭前是 **BLOCK**。文档、Mock、工程骨架在决策日志 §6 与 [`GOVERNANCE.md`](GOVERNANCE.md) §9 的前提下为 **ALLOW**（脚手架经程序总负责人代审后合入）。基础 CRUD、只读工具接口、模型适配层是 **CONDITIONAL**。
- **里程碑（Asia/Shanghai 日历日）**：2026-11-13 原型；2026-12-18 一期；2027-01-17 完整系统；2027-02-26 论文初稿。来源：项目简述 §1、§4.2。
- **文档职责**：产品文档维护需求、验收、用例和 Notion↔Git 对齐。测试写测试策略与清单，不擅自改产品功能。前端只改前端栈，后端只改后端栈。跨角色冲突交程序总负责人。
- **交付标准**：每项工作有验收标准。PR 说明改动、验证和风险。交接使用 [`docs/handoffs/TEMPLATE.md`](../handoffs/TEMPLATE.md)，接手人只写角色标题。

关键决策的边界与闸门表格以 [`GOVERNANCE.md`](GOVERNANCE.md) §1、§9 为准，此处不另列一套级别。

## 2. RACI

R = 负责执行，A = 最终担责，C = 咨询，I = 知情。A 只有一处。用户只出现在关键决策行。

| 事项 | 用户 Tianhua | 程序总负责人 | 产品文档 | 后端 | 前端 | 测试 |
| --- | --- | --- | --- | --- | --- | --- |
| 选题范围、技术基线、解除 BLOCK、冻结契约语义 | A | R（准备材料，不代决） | C | C | C | C |
| 非关键文档与脚手架 PR 的代审合入 | I | A/R | C | C | C | I |
| 需求、验收标准、用例、Notion↔Git 对齐 | I | A | R | C | C | C |
| 后端设计与允许范围内的后端实现 | I | A | C | R | I | C |
| 前端 Mock、UI 与允许范围内的前端实现 | I | A | C | I | R | C |
| 测试策略、清单与关键路径验证 | I | A | C | C | C | R |
| 跨角色冲突与文件所有权 | I | A/R | C | C | C | C |
| 最终验收汇总 | A（关键验收） | R（组织并先作程序验收） | C | C | C | C |

程序总负责人对程序结果负责，是指：专项角色的产出由程序总负责人收口，关键项再请用户裁定。程序总负责人不能把 BLOCK 工作审成可以合入。

## 3. 文件所有权

同一时间只有一个角色编辑同一文件。开工前在 Notion 任务上写明本任务独占的路径；PR 里再次列出。发现他人分支或未提交改动已经碰到这些路径时，停止编辑并交接，不覆盖。

| 路径 | 主笔 | 边界 |
| --- | --- | --- |
| `docs/ai/GOVERNANCE.md`、本文件、`DOC_SET.md`、`ENGINEERING_FLOW.md`、`REVIEW_CHECKLIST.md`、`docs/PROJECT_STATUS.md` | 程序总负责人 | 专项角色可提议，不并行改。产品文档不得用同名文件替换本 RACI。 |
| `docs/00-project-brief.md`、`docs/requirements.md`、验收与用例 | 产品文档 | 范围变化先升级用户，再改文档。 |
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

出现换 Agent、额度将尽、任务中断或换开发环境时交接。步骤以 [`WORKFLOW.md`](WORKFLOW.md) §3 为准，记录用 [`docs/handoffs/TEMPLATE.md`](../handoffs/TEMPLATE.md)。

交接前：

1. 停止新增范围。
2. 核对 `git status`，提交可恢复检查点。跨设备或云端交接前推送远程分支。
3. 写上实际跑过的验证；没跑的标 Not Verified。
4. 写下一步最小可执行任务，并点名接手角色与其可以修改的文件。接手角色只写角色标题，不写工具显示名或聊天 Agent id。
5. 在 Notion 更新任务状态、分支、PR 链接和阻塞项。看板上的负责人也按角色标题记录。

接手时先读 `AGENTS.md`、[`GOVERNANCE.md`](GOVERNANCE.md)、本文件和交接记录，再核对真实 Git。交接文本与代码冲突时，以实现状态看代码和验证结果，以需求符合性看已批准文档。禁止为恢复现场做破坏性 Git 操作。

## 6. 禁止并行改同一文件

- 不把同一文件分给两个角色同时改，包括“你改上半、我改下半”。
- 程序总负责人（或程序总负责人指定的集成人）拆任务时，文件集合必须互斥。
- 集成前由程序总负责人检查跨模块接口、数据模型、状态流转和文档是否一致。
- 看到他人未提交改动：保留，不覆盖，不丢弃。
