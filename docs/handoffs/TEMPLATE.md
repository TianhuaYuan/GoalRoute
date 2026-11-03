# Agent Handoff Template

> 本文件用于不同 AI Agent、不同会话之间的任务交接。
> 交接内容必须反映真实代码和 Git 状态，不能只依赖对话记忆。
>
> 接手人是角色，不是某个工具或会话的显示名。同一角色后面的具体 AI 工具或实例可以随时更换。`From Role` 与 `To Role` 只填角色标题：程序总负责人、产品文档、后端、前端、测试。不要写入聊天 Agent id 或显示名。角色职责见 [`docs/ai/AGENT_ROLES.md`](../ai/AGENT_ROLES.md) 与 [`docs/ai/GOVERNANCE.md`](../ai/GOVERNANCE.md) §1.1。

## 1. Task Information

- Task ID:
- Task Name:
- Related Issue:
- From Role: （交出角色）
- To Role: （接手角色）
- Date:

## 2. Git State

- Repository:
- Branch:
- HEAD Commit:
- Working Tree: clean / dirty
- Uncommitted Changes:
- Remote Sync Status:

## 3. Task Objective

### Goal
本任务需要实现什么？

### Acceptance Criteria
- [ ]

### Out of Scope
本任务不包括什么？

## 4. Progress

### Completed
- 已完成的功能或修改。

### In Progress
- 正在实现但尚未完成的内容。

### Remaining
- 尚未开始的工作。

## 5. Changes

### Modified Files
- 文件路径及修改目的。

### Key Decisions
- 重要技术决策。
- 对应的架构或 ADR 文件。

## 6. Verification

### Commands Executed
- 实际执行的测试和检查命令。

### Results
- 成功或失败的结果。

### Not Verified
- 尚未验证的内容及原因。

## 7. Known Issues

- 当前存在的 Bug。
- 未解决的技术问题。
- 可能影响后续开发的风险。

## 8. Next Steps

按优先级列出接手角色（`To Role`）的工作：

1.
2.
3.

## 9. Instructions for Next Role

- 按 `To Role` 阅读 `AGENTS.md`、[`docs/ai/GOVERNANCE.md`](../ai/GOVERNANCE.md) 与 [`docs/ai/AGENT_ROLES.md`](../ai/AGENT_ROLES.md)，确认该角色的文件所有权与当前闸门。
- 阅读当前 Issue 和相关文档。
- 检查 Git 状态及实际代码。
- 核对本交接记录是否准确。
- 不要重复实现已完成的功能。
- 不得擅自丢弃未提交修改。
- 在确认当前状态后继续任务。
