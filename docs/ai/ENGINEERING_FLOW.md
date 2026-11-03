# GoalRoute 企业级研发流程

> 状态：研发流程（2026-11-03）。站立规则见 [`GOVERNANCE.md`](GOVERNANCE.md)，角色见 [`AGENT_ROLES.md`](AGENT_ROLES.md)，主 Agent执行见 [`MAIN_AGENT_HANDBOOK.md`](MAIN_AGENT_HANDBOOK.md)，任务状态见 [`TASK_LEDGER.md`](TASK_LEDGER.md)。
> Agent 个人任务的微循环仍以 [`WORKFLOW.md`](WORKFLOW.md) 为准。本文件把微循环放进需求到合入的企业阶段，不另写一套互相打架的步骤。

## 1. 阶段顺序

```text
需求 → 设计 → 实现 → 评审 → 测试 → 合入 → 台账同步
```

每一阶段内部，执行人按 [`WORKFLOW.md`](WORKFLOW.md) 做：

```text
Understand → Inspect → Plan → Implement → Verify → Checkpoint
```

也就是：理解任务 → 检查现状 → 制定方案 → 实现 → 验证 → 保存进度。

| 阶段 | 进入条件 | 产出 | 主责 |
| --- | --- | --- | --- |
| 需求 | 任务能追溯到 v7、项目简述或 R1–R12 | 验收标准；不能追溯的标为待确认 | 产品文档 |
| 设计 | 需求已归档，且不触碰未批准范围 | ADR、契约变更申请或指向已有设计的实施说明 | 被指定的设计/后端角色；接受状态见决策记录 |
| 实现 | 闸门不是 BLOCK；文件所有权已独占 | 短分支上的文档或允许范围内的代码 | 对应专项角色 |
| 评审 | PR 已说明改动、验证、风险 | 审查结论：可合入、需修改，或升级用户 | 程序总负责人代审非关键项；关键项升级用户 |
| 测试 | 存在可执行的检查，或明确 Not Verified | 命令与结果；失败路径与成功路径都要覆盖到的写明 | 测试；实现者先跑自己能跑的检查 |
| 合入 | 代审通过，且没有未处理的阻断项 | 进入 `main` 的提交 | 程序总负责人合入非关键文档与脚手架；关键合入由用户决定 |
| 台账同步 | PR 已开出或已合入 | [`TASK_LEDGER.md`](TASK_LEDGER.md) 上的状态、分支、PR 链接、阻塞 | 任务负责人写入，程序总负责人抽查 |

设计 P1 未关闭时，实现阶段只能停在 [`GOVERNANCE.md`](GOVERNANCE.md) §9 的 ALLOW / CONDITIONAL。不得用“流程走到实现了”作为开始 Confirm Apply 或正式 Alembic 的理由。

## 2. 开工前的 Understand 与 Inspect

1. 读 `AGENTS.md`、[`GOVERNANCE.md`](GOVERNANCE.md) 和本角色在 [`AGENT_ROLES.md`](AGENT_ROLES.md) 中的文件所有权。
2. 确认验收标准和明确不做的事。
3. 按事实顺序阅读已有文档，不从聊天记忆恢复需求。
4. 检查 `git status`、当前分支、相关文档和是否已有未提交改动。
5. 改功能或 UI 前，先查 [`docs/research/github-evaluation.md`](../research/github-evaluation.md) 与 [`docs/research/reference-projects-2026-11.md`](../research/reference-projects-2026-11.md)；还需要新的可比项目时再检索并补笔记。

需求之间冲突，或文档与闸门冲突：停下来写明冲突和影响，交给程序总负责人。属于关键决策的，由程序总负责人升级用户。

## 3. 分支

- 从最新 `main` 拉短分支。一个分支一个目的。
- 文档分支用 `docs/<主题>`。允许范围内的功能用 `feat/<主题>`，修复用 `fix/<主题>`。
- 提交聚焦单一变化。提交说明写清改了什么。
- 不把密钥、令牌、个人凭据或真实用户数据写入提交。示例配置不含秘密。
- 未完成任务可以在功能分支做 WIP 提交，但不合入 `main`。

## 4. PR

专项角色与云端 Agent 经程序总负责人授权，可开文档 PR 与工程脚手架 PR。PR 正文至少包括：

- 改动内容与涉及文件。
- 对应的已有文档（需求编号、ADR 或契约章节），而不是新写的产品规则。
- 实际执行的验证命令和结果；未执行的标 Not Verified。
- 风险、闸门判断（ALLOW / CONDITIONAL / BLOCK）和未决问题。
- [`TASK_LEDGER.md`](TASK_LEDGER.md) 任务 ID。

审查使用 [`REVIEW_CHECKLIST.md`](REVIEW_CHECKLIST.md)。审查人检查差异本身，不接受“已经授权”但 diff 里出现正式 Alembic 或 Confirm Apply 的 PR。

未经用户明确要求，PR 不附带新建 GitHub Actions、自动部署或 CI 工作流。

## 5. Issue 与任务台账

- 实现任务在 GitHub Issue 留下跟踪：目标、验收标准、闸门、独占文件、接手角色。接手角色只写角色标题（程序总负责人、产品文档、后端、前端、测试），不写显示名。见 [`GOVERNANCE.md`](GOVERNANCE.md) §1.1。纯流程文档若已由程序总负责人在 PR 中写清范围，可以不单开 Issue，但 [`TASK_LEDGER.md`](TASK_LEDGER.md) 仍要有任务行。
- [`TASK_LEDGER.md`](TASK_LEDGER.md) 记录任务 ID、角色、状态、分支、PR、阻塞和下一步。会议结论若改变范围、技术基线或闸门，必须写入 `docs/decisions/` 或对应设计文档，不能只留在聊天。
- 台账状态不反向修改 Git 里的需求句子。Git 文档变更后，把路径和提交写回台账对应行。
- 交接只维护一份：`docs/handoffs/` 里的当次记录，或当前 Issue/PR 中的一节。不要多处各写一版。

## 6. Definition of Done

一项工作完成，当且仅当：

- 满足事先写明的验收标准。
- 相关验证已执行，或写明未验证的原因。
- 没有未处理的阻断问题；BLOCK 项没有被带进 diff。
- 必要文档已按 [`DOC_SET.md`](DOC_SET.md) 同步。
- 变更在正确的分支上，PR 说明了改动、验证和风险。
- 需要换人时，交接符合 [`docs/handoffs/TEMPLATE.md`](../handoffs/TEMPLATE.md)。
- [`TASK_LEDGER.md`](TASK_LEDGER.md) 上的任务状态、链接和阻塞已更新。

合入 `main` 由程序总负责人对非关键文档和脚手架执行；其余仍由用户决定。完成报告里列出文件、验证结果、已知风险和分支。未跑的检查保持 Not Verified。
