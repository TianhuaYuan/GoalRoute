# GoalRoute 项目总治理与站立规则

> 状态：站立规则权威清单（2026-11-03）。程序总负责人维护本文件。
> 本文件约束协作、闸门与交付，不新增课题范围，不替代选题原文。
> 产品事实以仓库已归档文档为准。若本文件与已接受 ADR、冻结契约或 `AGENTS.md` 的业务/安全约束冲突，先停止实施并报告程序总负责人；改变选题范围、技术基线或冻结契约语义须升级用户。
> 主 Agent执行手册见 [`MAIN_AGENT_HANDBOOK.md`](MAIN_AGENT_HANDBOOK.md)；任务台账见 [`TASK_LEDGER.md`](TASK_LEDGER.md)；授权记录见 [`DECISIONS.md`](DECISIONS.md)。

## 1. 角色

角色标题稳定。文档、交接、PR 说明与仓库文本只使用下表标题。英文别名只在本表出现一次。

| 角色 | 英文别名 | 职责 |
| --- | --- | --- |
| 用户 / Tianhua | human owner | 课题负责人本人。只接收关键决策。非关键文档与脚手架不必逐项升级。 |
| 程序总负责人 | program owner | 对结果负责。监督产品文档、后端、前端、测试。代审并合入非关键文档与工程脚手架 PR。最终验收由程序总负责人汇总后向用户负责。 |
| 产品文档 | product/docs | 需求、验收、用例，以及需求与 Git 任务台账的一致性。 |
| 后端 | backend | 后端栈内的设计与实现。不得越权改前端产品行为或解除闸门。 |
| 前端 | frontend | 前端栈内的界面、Mock 与工程骨架。 |
| 测试 | testing | 测试策略、清单与关键路径验证。不擅自改产品功能。 |

汇报关系：产品文档、后端、前端、测试向程序总负责人汇报。跨角色冲突、文件所有权争议和闸门疑问交程序总负责人，不在并行编辑里自行裁决。

### 1.1 角色稳定，实例可换

1. 角色标题稳定。承担某一角色的具体 AI 工具或实例可以随时更换；更换不改变该角色的职责、文件所有权和闸门。
2. 派工与交接始终使用角色标题：程序总负责人、产品文档、后端、前端、测试。用户侧只写「用户」或 Tianhua。
3. 新到任的程序总负责人只凭本文件与 [`AGENT_ROLES.md`](AGENT_ROLES.md)，就应能按角色重新分派专项工作，不依赖聊天记录、显示名或会话 id。
4. 不把聊天 Agent id 或显示名写入文档、交接、PR 说明或仓库文本。

关键决策（必须升级用户 Tianhua，程序总负责人不得代决）：

- 改变选题范围、验收目标或 `docs/00-project-brief.md` 已确认的非目标。
- 改变已接受 ADR 的技术基线，或固定尚未决定的模型供应商。
- 新增、删除、重命名公共错误码或过程状态，或改变冻结契约语义。
- 解除下文闸门中的 **BLOCK**（含 Confirm Apply 正式写入、正式 Alembic、Proposal 持久化、完整业务联调）。
- 决策日志中仍为 `PENDING_OWNER_DECISION` 的事项。

非关键工作（程序总负责人可代审、代合入）：与已归档基线一致的流程文档、澄清性文档、研究笔记，以及按 **ALLOW** 推进且不含正式写入路径的 Mock / 工程脚手架。

## 2. 单一事实源与任务台账

| 轨道 | 位置 | 存放什么 |
| --- | --- | --- |
| 事实 | GitHub 仓库 [`TianhuaYuan/GoalRoute`](https://github.com/TianhuaYuan/GoalRoute) | **唯一事实源**：`docs/` 与实现。以已合并到 `main` 的 Git 提交为准。 |
| 调度 | [`TASK_LEDGER.md`](TASK_LEDGER.md) | 任务 ID、角色、状态、PR 链接、闸门、验收标准、最近更新日期。它是任务台账，不是实现真相。 |

**Notion 已于 2026-11-03 起停用，不读不写。** 见 [`DECISIONS.md`](DECISIONS.md) `D-2026-11-03-01`。旧 Notion 页面、旧交接文件中的 Notion 链接只作历史记录，不作为当前状态。

台账与 Git 描述不一致时：课题范围与设计看 Git 中的文档；任务是否完成、谁在做，看 [`TASK_LEDGER.md`](TASK_LEDGER.md)，并回查对应 PR 是否已合入。需要长期生效的产品或架构决定必须写入 `docs/decisions/` 或对应设计文档，不能只留在聊天里。细则见 [`DOC_SET.md`](DOC_SET.md)。

## 3. Git 全程

- 全程使用 Git / GitHub。短分支、聚焦提交，提交说明写清变更内容。
- `main` 保持可理解、可运行。未完成工作留在功能分支，不直接合入。
- 不重写、丢弃或覆盖他人已有历史与工作区改动。
- 未经用户明确要求，不新增 GitHub Actions、自动部署或其他 CI 工作流。
- 专项角色与云端 Agent 经程序总负责人授权，可以开设文档 PR 与工程脚手架 PR。非关键文档与脚手架由程序总负责人代审合入。
- 未经审批，不得实现 Confirm Apply 正式写入，不得添加正式 Alembic 迁移或业务 ORM 写入路径。

分支与 PR 步骤见 [`ENGINEERING_FLOW.md`](ENGINEERING_FLOW.md)。代审清单见 [`REVIEW_CHECKLIST.md`](REVIEW_CHECKLIST.md)。

## 4. 先归档再发明

事实顺序固定为：

1. [`docs/毕业设计选题报告_v7.docx`](../毕业设计选题报告_v7.docx) 与 [`docs/毕业设计选题答辩提纲_v7.docx`](../毕业设计选题答辩提纲_v7.docx)
2. [`docs/00-project-brief.md`](../00-project-brief.md)
3. [`docs/requirements.md`](../requirements.md)（R1–R12）
4. [`docs/architecture.md`](../architecture.md)
5. [`docs/decisions/`](../decisions/) 中已接受的 ADR-0001～0005，以及 [`detailed-design-decision-log.md`](../decisions/detailed-design-decision-log.md)
6. 冻结契约 [`docs/design/01-proposal-and-apply-contract.md`](../design/01-proposal-and-apply-contract.md) 与冻结审查 [`docs/reviews/2026-10-24-contract-v0.1-freeze-review.md`](../reviews/2026-10-24-contract-v0.1-freeze-review.md)

从这些已归档文档起步。文档缺失、无法读取或版本标记不一致时，先检查仓库里其他现有说明；没有足够依据则标为待确认，不要按文件名猜测旧版内容，也不要自行恢复未进入当前 `main` 的工作区稿。

`AGENTS.md` 提到的 `docs/GitHub参考项目清单_v7.md` 与项目简述提到的学校评价表 xlsx **不在当前 `main`（快照 `d7814e8`）**。开源借鉴以已提交的 [`docs/research/github-evaluation.md`](../research/github-evaluation.md) 与 [`docs/research/reference-projects-2026-11.md`](../research/reference-projects-2026-11.md) 为准。学校节点日期以项目简述 §1 已写入的四次交付为准。

决策日志正文中的旧提交哈希属于 Git 重建前的工作区记录。当前 `main` 历史从文档重建点 `244026e` 开始，其后只有同日的流程文档与 ALLOW 骨架提交；不能用那些旧哈希当作本仓库可检出的证据。

## 5. 先搜再造

改功能或 UI 之前，先检索 GitHub 上可比的开源实现和热门前端 UI/UX（包括 ant-design-pro 一类后台布局）。借鉴必须记入 `docs/research/`，并检查许可证、版本、维护状态与适配成本。

约束来自已接受决策，不因“先搜”而改栈：

- 借鉴片段，不照搬大型架构，不整仓二开。见 ADR-0001、ADR-0003 与架构 §7。
- 不引入 Umi、antd、`@ant-design/*` 或 `@ant-design/pro-components`。现行前端是 Tailwind CSS 4 + Radix，不是 Ant Design。ant-design-pro 只作为布局与交互参考。
- 评估报告中的 AGPL/GPL/无许可证项目只作设计参考，禁止复制代码（ADR-0001）。
- 参考仓库的技术栈不是 GoalRoute 的技术基线。Full Stack FastAPI Template 可以借鉴目录与 Compose 思路，但其 SQLModel / PostgreSQL 不跟入。

## 6. 企业级研发过程

标准化需求、测试和多 Agent 文档；用 GitHub Issue 跟踪实现任务；PR 必须审查；进度同步到 [`TASK_LEDGER.md`](TASK_LEDGER.md)。

Agent 微循环沿用 [`WORKFLOW.md`](WORKFLOW.md)：理解任务 → 检查现状 → 制定方案 → 实现 → 验证 → 保存进度。企业级阶段顺序见 [`ENGINEERING_FLOW.md`](ENGINEERING_FLOW.md)：需求 → 设计 → 实现 → 评审 → 测试 → 合入 → 台账同步。

不为遵守流程制造与任务无关的空文档。未执行的验证标为 Not Verified，不声称通过。

## 7. 技术栈锁定

以下不是本文件新定的产品范围。模型供应商仍按 ADR-0001 D3 **暂不固定**。前端一行按现行 `frontend/package.json` 填写；ADR-0001 D2 原文里的 Ant Design 6 已不是现行前端栈。其余行仍转述已接受 ADR 与架构基线。

| 层 | 锁定内容 | 依据 |
| --- | --- | --- |
| 前端 | React 19、TypeScript、Vite 7、Tailwind CSS 4、Radix（shadcn）；FullCalendar 7；ECharts 6。字号阶梯 12 / 13 / 14 / 16 / 20 / 28，令牌为 `--gr-*` / Tailwind。不引入 antd、`@ant-design/*`、`ConfigProvider` 或 Umi | `frontend/package.json`；`AGENTS.md` 当前技术基线 |
| 后端 | Python、FastAPI、Pydantic、SQLAlchemy 2.0 声明式模型、Alembic、MySQL、pytest、Docker Compose。**不使用 SQLModel** | ADR-0001 D1；项目简述 §5；架构 §6.1 |
| 智能体 | Pydantic AI 方向（优先 `pydantic-ai-slim` + 所选 provider extra），封装在模型适配层。供应商、base_url、模型名经配置注入 | ADR-0001 依赖清单与 D3；架构 §7 |
| 结构 | 模块化单体：单一 FastAPI 业务服务，单一 MySQL 业务库 | ADR-0003；架构 §3 |

正式 Alembic 迁移在闸门关闭前仍然 **BLOCK**。锁定“使用 Alembic”不等于现在就可以提交业务迁移。

## 8. 业务铁律

下列行为来自 `AGENTS.md`、项目简述、R1–R12、ADR-0004/0005 与冻结契约，实施时不得放宽：

- 路径是 Proposal → 用户确认 → Confirm。智能体只读业务状态并给出结构化建议，不得绕过后端写正式数据。
- 未确认、方案被拒绝、工具失败或校验失败时，不改变原任务与执行记录。
- 用户明确确认后，后端仍须重验归属、任务状态、期限、每周可投入时间及方案有效性；在同一事务中写入正式变更、语义化审计与确认结果，提交后重新查询核对。
- 每个涉及用户数据的接口校验当前用户对目标、任务、执行记录及会话的访问权。
- 列表、看板、日历、提醒、进度和统计基于同一份持久化业务数据。待审方案不是正式状态。
- 重新规划保留已完成任务和原有执行记录。
- 学习成果等无法由系统客观验证的事项，以用户确认和记录时间为准。
- 提醒按任务期限和状态在页面内计算。后台定时提醒、自动活动采集不在当前验收范围（项目简述 §4.3）。

## 9. 开发闸门

准入以 [`docs/decisions/detailed-design-decision-log.md`](../decisions/detailed-design-decision-log.md) §6 为准。独立详细设计集成审查结论仍为 **NOT READY**。设计 P1 未关闭前，不得把草案当成可以正式写库。

| 工作 | 闸门 | 含义 |
| --- | --- | --- |
| 过程文档、研究笔记、与基线一致的澄清 | **ALLOW** | 经程序总负责人授权可开 PR；非关键项由程序总负责人代审合入。 |
| 基础工程骨架、前端 Mock | **ALLOW** | 可按已批准技术栈建结构与演示交互。Mock 不是正式业务证据。合入前仍由程序总负责人代审。 |
| 基础 CRUD、只读工具接口、模型适配层 | **CONDITIONAL** | 只开展决策日志已列的无争议部分。接真实数据须验证归属、版本、时区与 Session 边界。 |
| ORM / Alembic 正式迁移，以及业务 ORM 写入路径 | **BLOCK** | 设计 P1（含 I-05/I-06 及会改变过程表的缺口）未关闭。 |
| Proposal 生成与持久化 | **BLOCK** | U-07 行为已批，I-01～I-03 与公共错误表示尚未落实。 |
| Confirm Apply 正式写入、幂等与崩溃恢复 | **BLOCK** | I-04、I-08、I-09 及 U-04/U-06 的证明和完整事务验证尚未关闭。 |
| 完整业务联调 | **BLOCK** | 上述正式路径、U-12 公式，以及 U-13 的 Cookie 时限、Session 清理与 CSRF 实现验证尚未关闭。 |

任何新增公共错误码、状态或已冻结契约行为，先提出变更申请，由用户裁定。

## 10. 里程碑

日期来自 [`docs/00-project-brief.md`](../00-project-brief.md) §1 与 §4.2，按 Asia/Shanghai 的日历日理解。本文件不补具体钟点。阶段成果不降低 2027-01-17 完整系统的验收范围。

| 日历日 | 交付 |
| --- | --- |
| 2026-11-13 | 软件原型：八周学习目标主流程页面与交互；可用 Mock |
| 2026-12-18 | 一期产品：账号隔离、持久化、建议 → 确认 → 写入闭环 |
| 2027-01-17 | 完整系统：多视图、提醒、统计、历史、部署与测试 |
| 2027-02-26 | 论文完整初稿 |

导师若另设更早检查点，以用户确认为准再改项目简述，不在流程文档里推定日期。

## 11. 文档职责与交付标准

职责摘要（文件级所有权见 [`AGENT_ROLES.md`](AGENT_ROLES.md)，目录见 [`DOC_SET.md`](DOC_SET.md)）：

- 产品文档维护需求、验收标准、用例，以及需求与 [`TASK_LEDGER.md`](TASK_LEDGER.md) 任务行的一致性。
- 测试编写测试策略与清单，不擅自改产品功能。
- 前端只改前端栈，后端只改后端栈。
- 跨角色冲突交程序总负责人。同一文件不得并行编辑。

每项工作必须有验收标准。PR 说明改动、验证与风险。跨 Agent 交接使用 [`docs/handoffs/TEMPLATE.md`](../handoffs/TEMPLATE.md)，并反映真实 Git 状态。交接中的接手人只写角色标题。

## 12. 本文件的修改权

只有程序总负责人合并对站立规则的修改。范围、技术基线或闸门级别的变更在合入前升级用户。专项角色可以提交修改建议，不得在自己的任务分支里悄悄改写本文件的闸门或角色定义。

## 13. 生产标准与验证口径（2026-11-04，`D-2026-11-04-44`）

1. **不因外部条件阻塞**：缺 key、域名、学校模板的项，实现「配置就绪即可启用」的完整接入路径（超时、重试、错误处理、评测脚本），以开关 + 回退交付，不等待外部条件。
2. **本机单机生产级落地即验收**：nginx TLS、2 worker + 连接池、`/metrics` 与日志落盘、5xx 告警、每日备份 7 份 + 恢复演练、脚本化发布回滚；逐条跑通，跑不过就修，不以「环境不具备」搁置。
3. **验证优先**：能在本机验证的一律跑命令并附真实输出；确实只能外部验证的，实现到位 + 标 `Not Verified` + 给可执行的验证脚本，**不得把未验证写成已解决**。
4. **边界**：仅承诺本机单机形态，不承诺高可用；生产与共享环境的 BLOCK 不因本条解除。
5. **底线不变**：不删业务数据、不强推、不改写历史。
6. **冲突与合并**：CI 不绿、测试未跑、无证据的 PR 不合；冲突打回原线，不代解；同一文件不并行改动。
