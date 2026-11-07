# GoalRoute 必要文档集

> 状态：文档目录与维护约定（2026-11-03）。维护责任见 [`AGENT_ROLES.md`](AGENT_ROLES.md)，站立规则见 [`GOVERNANCE.md`](GOVERNANCE.md)。
> 本文件不复制选题 docx，只说明仓库里必须有哪些文档、谁维护、何时更新。

## 1. 两条轨道

| 轨道 | 位置 | 内容 | 不是什么 |
| --- | --- | --- | --- |
| 事实 | GitHub `TianhuaYuan/GoalRoute` 的 `docs/` 与实现 | **唯一事实源**：已合并提交中的项目定义、需求、架构、ADR、契约、测试说明和代码 | 不是聊天记录或台账状态的副本 |
| 调度 | [`TASK_LEDGER.md`](TASK_LEDGER.md) | 任务 ID、角色、状态、PR、闸门、验收与更新日期 | 不是需求、架构或代码的事实源 |

**Notion 已于 2026-11-03 起停用，不读不写**（见 [`DECISIONS.md`](DECISIONS.md) `D-2026-11-03-01`）。会议结论若改变范围、技术基线、契约或闸门，必须再写入 Git 文档并经对应审批，否则不算生效。

## 2. 必要文档集

| 文档 | 作用 | 主维护 | 何时更新 |
| --- | --- | --- | --- |
| [`docs/毕业设计选题报告_v7.docx`](../毕业设计选题报告_v7.docx)、[`docs/毕业设计选题答辩提纲_v7.docx`](../毕业设计选题答辩提纲_v7.docx) | 课题范围与技术栈的学校基线 | 用户确认后由程序总负责人归入仓库 | 用户确认范围或技术栈变化时。不要把 docx 拆进 Markdown 再当第二份原文 |
| [`docs/00-project-brief.md`](../00-project-brief.md) | 项目定义、阶段交付、非目标 | 产品文档起草，范围变化由用户确认 | 范围、里程碑或成功标准变化时 |
| [`docs/requirements.md`](../requirements.md) | R1–R12 与验收标准 | 产品文档 | 细化已确认需求的可观察标准时。未批准规则保持“待定”，不写成已批准 |
| [`docs/architecture.md`](../architecture.md) | 架构基线 | 程序总负责人指定的设计角色 | 已接受 ADR 需要反映到架构正文时。不在实现 PR 里顺手改架构 |
| [`docs/decisions/`](../decisions/) | ADR-0001～0005 与详细设计决策日志 | 起草角色写入，接受状态以文件中的决策记录为准 | 有新的产品、架构或数据模型决策时。只留在会话里不算记录 |
| [`docs/design/01-proposal-and-apply-contract.md`](../design/01-proposal-and-apply-contract.md) | Contract v0.1 冻结契约 | 冻结后只按变更申请修订 | 用户裁定契约变更时。审查报告留在 [`docs/reviews/`](../reviews/) |
| `docs/testing/` | 测试策略、清单、与需求的对应关系 | 测试 | 新的关键路径、闸门变化或测试命令落地时。目录已在当前 `main` 建立（PR #6）；内容状态以 `docs/testing/` 自身为准，不在本文假装用例已通过 |
| [`docs/handoffs/TEMPLATE.md`](../handoffs/TEMPLATE.md) 及当次交接 | 跨 Agent 恢复现场 | 交出任务的角色 | 换人、中断或换环境时。接手人只写角色标题。同一事项只放一处 |
| [`docs/PROJECT_STATUS.md`](../PROJECT_STATUS.md) | 当前阶段、闸门、里程碑、风险、下一步 | 程序总负责人 | 基线提交、闸门或阶段判断变化时 |
| [`docs/ai/GOVERNANCE.md`](GOVERNANCE.md)、[`AGENT_ROLES.md`](AGENT_ROLES.md)、[`MAIN_AGENT_HANDBOOK.md`](MAIN_AGENT_HANDBOOK.md)、[`TASK_LEDGER.md`](TASK_LEDGER.md)、[`DECISIONS.md`](DECISIONS.md)、[`ROLE_BRIEF_TEMPLATE.md`](ROLE_BRIEF_TEMPLATE.md)、[`ENGINEERING_FLOW.md`](ENGINEERING_FLOW.md)、[`REVIEW_CHECKLIST.md`](REVIEW_CHECKLIST.md)、[`WORKFLOW.md`](WORKFLOW.md) | 站立规则、角色、主 Agent手册、任务台账、授权记录、派工模板、企业流程、代审清单、Agent 微循环 | 程序总负责人 | 授权方式、角色、任务状态或流程步骤变化时 |
| `docs/acceptance/` | 节点验收脚本与验收口径 | 产品文档 | 节点演示或验收口径变化时。Mock 与模拟确认必须标注。目录当前未在 `main` 建立；如需入库，走独立 PR，不在本文假装已存在 |
| [`docs/research/`](../research/) | 开源借鉴笔记 | 调研角色 | 每次准备借鉴外部项目时。不引入代码、不改基线 |
| `AGENTS.md`、`README.md` | 仓库入口与协作硬约束 | 程序总负责人 | 入口链接或 Git/PR 授权变化时 |

论文写作建议 [`docs/软件工程专业毕业设计内容参考.doc`](../软件工程专业毕业设计内容参考.doc) 按项目简述 §8 只是撰写建议，不是硬性模板，也不属于实现事实源。

### 2.1 2026-11-04 新增与登记（按目录）

| 文档 | 作用 | 主维护 | 状态 |
| --- | --- | --- | --- |
| [`MULTI_AGENT_ORG.md`](MULTI_AGENT_ORG.md)、[`AGENT_WORKLOG.md`](AGENT_WORKLOG.md) | 12 条并行线的所有权矩阵（38 条）、冲突清单（X-01～X-13）、时间线（81 条） | 协作治理 | #108 已合入 |
| [`USER_REQUIREMENTS_REGISTER.md`](USER_REQUIREMENTS_REGISTER.md)、[`oss-reuse-audit.md`](oss-reuse-audit.md) | 用户三组要求逐条追溯；开源复用审计与采纳结论 | 程序总负责人 | #87、#91 已合入 |
| [`requirements-gap-audit.md`](requirements-gap-audit.md)、[`GATE_CLOSURE_ROADMAP.md`](GATE_CLOSURE_ROADMAP.md) | R1–R12 缺口四态表与关闭路线 | 程序总负责人 | 已合入 |
| [`docs/EDITORIAL_REPORT.md`](../EDITORIAL_REPORT.md)、[`docs/glossary.md`](../glossary.md) | 编辑一致性检查记录；术语表 | 文档总编 | #104 待合入（`GR-T-094`） |
| [`docs/design/05-visual-direction-and-tokens.md`](../design/05-visual-direction-and-tokens.md)～`09-frontend-acceptance-checklist.md` | 视觉方向、98 Token、8 页规格、10 组件规格、动效、50 条验收清单（A11–A13） | 前端 / 设计 | #101、#106 已合入 |
| [`docs/design/10-planning-trace.md`](../design/10-planning-trace.md) | R5 规划轨迹设计（原名 `05-planning-trace.md`，改名避撞号） | 后端 / 合并入口 | #105 已合入 |
| [`docs/design/02-data-dictionary.md`](../design/02-data-dictionary.md)、[`docs/testing/migration-reversibility.md`](../testing/migration-reversibility.md) | as-built 数据字典；迁移可逆性记录 | 数据模型 | #110 待合入（`GR-T-113`） |
| [`docs/testing/perf/2026-11-defense-baseline.md`](../testing/perf/2026-11-defense-baseline.md) | 1k 规模性能基线与容量结论 | 性能容量 | #112 待合入（`GR-T-114`） |
| [`docs/research/oss-adoption-matrix.md`](../research/oss-adoption-matrix.md) 等 4 篇 | 开源调研、采用矩阵、架构对比、依赖替换 | 调研 | #100 已合入 |
| [`docs/thesis/`](../thesis/)（`README.md`、`00`～`06`、论文 `.docx`）、[`docs/demo/defense-8min-script.md`](../demo/defense-8min-script.md) | 论文与答辩交付物（数字须与实测一致，未验证项标 `Not Verified`） | 论文答辩 / 演示 | `docs/thesis-deliverable` 待打回重提（`GR-T-104`） |

## 3. 命名

- 流程与角色：`docs/ai/` 下全大写主题名，如 `GOVERNANCE.md`。
- 决策：`docs/decisions/NNNN-短横线英文主题.md`。已有 0001～0005 不改名。决策日志保持 `detailed-design-decision-log.md`。
- 契约：`docs/design/两位序号-主题.md`。已冻结的 `01-proposal-and-apply-contract.md` 不改名。
- 审查：`docs/reviews/YYYY-MM-DD-主题.md`。
- 交接：`docs/handoffs/YYYY-MM-DD-任务短名.md`，结构遵循模板，不另发明必填项。
- 研究：`docs/research/` 用日期或主题，文件头写明“不改技术基线”。
- 测试说明：放入 `docs/testing/`，文件名用小写短横线，并在文首引用对应的 R 编号。
- 中文正文。路径与标识符保持仓库里已有的英文文件名。

## 4. 更新时要做的核对

更新必要文档时：

1. 先按 [`GOVERNANCE.md`](GOVERNANCE.md) §4 的顺序阅读已有事实，再写增量。
2. 用链接指向选题、简述、需求、架构、ADR 或契约的具体章节，不把 docx 整篇抄进 Markdown。
3. 状态用文档里已有的词：已接受、已冻结、待定、待验证、ALLOW、CONDITIONAL、BLOCK、NOT READY。不自造同义词代替这些级别。
4. 实现与文档不一致时，同一任务里改正文档或标明差异，不留过期的命令、字段或架构描述。
5. 任务状态只更新 [`TASK_LEDGER.md`](TASK_LEDGER.md) 与对应 PR，不把台账当作第二份需求规格。

## 5. 当前基线里没有、但文档集要求存在的项

截至 `main` `be51194`（PR #25 squash；接手时以 `git rev-parse HEAD` 为准）：

- `docs/testing/` 已有测试策略、验收清单与用例；未执行项仍标 Pending 或 Not Verified。
- 已有 ALLOW 范围内的前端 Mock 骨架，以及只做健康检查的 FastAPI 工程壳；没有正式 Alembic 修订，也没有业务 ORM 写入路径。这符合闸门，不是文档遗漏。
- `docs/GitHub参考项目清单_v7.md` 与学校评价表 xlsx 未入库。不要补写一份猜测稿。借鉴看 `docs/research/`，里程碑日期看项目简述已写明的四次节点。
