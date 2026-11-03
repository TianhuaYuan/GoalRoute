# Handoff: 程序总负责人交接快照

> 快照时间：2026-11-03 12:02（Asia/Shanghai），同日 squash 合入之后。
> 接手人是角色。具体工具或实例可以随时更换。本文只使用角色标题，不写聊天 Agent id 或显示名。

## 1. Task Information

- Task ID: program-owner-transfer
- Task Name: 程序总负责人交接快照
- Related Issue: 无单独 Issue
- From Role: 程序总负责人（交出）
- To Role: 程序总负责人（接手）
- Date: 2026-11-03（Asia/Shanghai）

## 2. Git State

- Repository: GitHub [`TianhuaYuan/GoalRoute`](https://github.com/TianhuaYuan/GoalRoute)。代码与文档的事实源是本仓库已合并到 `main` 的提交。
- Branch: 快照时 `main` 与 `origin/main` 一致。本交接在文档 PR 中新增，不在 `2980b0c` 里。
- HEAD Commit: `2980b0cc65d3635d1c9e2738e77abe7bbc00808c`（短哈希 `2980b0c`，2026-11-03 12:01:52 +0800）。PR #14 squash：`docs: 治理与交接改为稳定角色标题`。父提交是 PR #15 `f8d17147117824a2d01b935baafee4b7320797be`（`f8d1714`，12:01:04 +0800）。
- Working Tree: clean
- Uncommitted Changes: 无
- Remote Sync Status: `main` 已包含下列 squash，且与 `origin/main` 同步。快照时没有打开的 PR。

同日已在 `main` 上的近期 squash（#11 至 #15）：

| PR | 合入提交 | 说明 |
| --- | --- | --- |
| #11 | `4e02f78` | ALLOW 前端 Mock 骨架（确认应用仍为 BLOCK） |
| #12 | `b9cd326` | 测试文档改用角色称谓 |
| #13 | `305317f` | 产品文档改用稳定角色名 |
| #14 | `2980b0c` | 治理与交接改为稳定角色标题（当前 HEAD） |
| #15 | `f8d1714` | antd 6 Alert `title` 与 Drawer `size` |

#15 先于 #14 合入，因此 HEAD 是 #14，#15 已在其历史上。更早的同日文档与 ALLOW 健康检查壳也在这条 `main` 上，重建点仍是 `244026e`。

## 3. Task Objective

### Goal
把程序总负责人这一角色交出去。接手人只凭仓库文档和角色标题重新分派，不依赖上一实例的会话。

### Acceptance Criteria
- [x] 交接使用模板字段，`From Role` / `To Role` 只写角色标题。
- [x] 快照写明 2026-11-03（Asia/Shanghai）squash 之后的 `main`。
- [x] 闸门保持原级别。不改产品代码。
- [ ] 程序总负责人（接手）读完 §8，并按角色重新分派。本文件不能代替该动作。

### Out of Scope
不改产品代码。不放宽 ALLOW / CONDITIONAL / BLOCK。不改 Notion。不新造已完成功能。不改选题范围、技术基线或冻结契约。

## 4. Progress

### Completed
- 角色标题治理已在 `main`（PR #14）。派工与交接使用：程序总负责人、产品文档、后端、前端、测试；用户侧写用户·Tianhua。
- Notion 残留文档页已删除。状态中枢保留：任务板与交接记录。文档库页是薄索引。
- ALLOW 范围内已有可点击前端 Mock 骨架，以及只做健康检查的 FastAPI 工程壳。没有映射表，没有正式 Alembic 修订。

### In Progress
- 无。快照时没有打开的 PR，也没有未提交改动。

### Remaining
- 设计 P1 未关闭。详细设计集成审查仍为 **NOT READY**。
- 2026-11-13 软件原型尚未完成。Mock 可以继续用，Mock 不是正式业务证据。

## 5. Changes

### Modified Files
- `docs/handoffs/2026-11-03-program-owner-transfer.md`：本交接。
- `docs/PROJECT_STATUS.md`：记下 #14、Notion 状态中枢、本交接文件；改正已过时的阶段句。不改闸门表。

### Key Decisions
- 事实源不变。GitHub `TianhuaYuan/GoalRoute` 是代码和文档的事实源。Notion 只做状态中枢（任务板 + 交接记录）。
- 专项角色（产品文档、后端、前端、测试）可以随时更换实例。更换后按角色重新分派，职责、文件所有权和闸门不变。见 [`docs/ai/GOVERNANCE.md`](../ai/GOVERNANCE.md) §1.1。
- 下列工作仍为 **BLOCK**，本交接不解除：Confirm Apply 正式写入、正式 Alembic、Proposal 持久化、完整业务联调。设计 P1 未关闭。

## 6. Verification

### Commands Executed
- `git status -sb`、`git log -1`、`git rev-parse HEAD`（快照时 `main` 为 `2980b0c`，工作区干净）。
- `gh pr list --state merged`：核对 #11–#15 的 squash 提交。
- `gh pr list --state open`：快照时为空。
- 在本文与 `docs/PROJECT_STATUS.md` 中检索已废止的代理称呼和工具名。

### Results
- `main` 与上述 PR 提交一致。#14 为 HEAD，#15 为其父提交。
- 打开的 PR：0。
- 检索命中两处，都是「不写聊天 Agent id 或显示名」这句规则（文首，以及本结果对它的引用）。角色位置只用角色标题。允许保留用户·Tianhua 与仓库名 `TianhuaYuan/GoalRoute`。`PROJECT_STATUS.md` 无命中。

### Not Verified
- 未打开 Notion，也未改 Notion。残留文档页已删除、任务板与交接记录仍在，按本次交接事实写入。接手后需自行再看任务板。
- 未运行前端或后端测试。本 PR 不改产品代码。
- 未把原型、健康检查壳或 Mock 当作功能验收通过。

## 7. Known Issues

- **BLOCK** 仍在：Confirm Apply 正式写入、正式 Alembic、Proposal 持久化、完整业务联调。设计 P1 未关闭。
- [`docs/ai/GOVERNANCE.md`](../ai/GOVERNANCE.md) §4 与 [`docs/ai/DOC_SET.md`](../ai/DOC_SET.md) §5 仍用重建点 `244026e` 描述「当时没有源码 / 没有 `docs/testing/`」。当前 `main` 已有 ALLOW 骨架和测试说明。本交接不改这两份站立规则。
- `docs/architecture.md` 文首为已冻结基线，§10 仍有旧的候选稿句子。`PROJECT_STATUS` 已登记，本交接不改该文件。
- 快照时没有打开的 PR。这只说明当时没有，不表示之后不会有。

## 8. Next Steps

按优先级，交给程序总负责人（接手）：

1. 阅读 [`docs/ai/GOVERNANCE.md`](../ai/GOVERNANCE.md) §1.1、[`docs/ai/AGENT_ROLES.md`](../ai/AGENT_ROLES.md)、[`docs/ai/ENGINEERING_FLOW.md`](../ai/ENGINEERING_FLOW.md)、[`docs/PROJECT_STATUS.md`](../PROJECT_STATUS.md)。
2. 再扫一遍 GitHub 上打开的 PR，以及 Notion 任务板。本文件不代替那次查看。
3. 只按角色标题分派：产品文档、后端、前端、测试。专项实例可以随时更换；更换后重新分派，不沿用显示名。
4. 继续朝 2026-11-13 原型推进。Mock 允许。合入仍由程序总负责人代审。
5. 关键决策升级用户·Tianhua。不要实现仍为 BLOCK 的正式写入、正式迁移、Proposal 持久化或完整业务联调。

## 9. Instructions for Next Role

- 按 `To Role` 阅读 `AGENTS.md`、[`docs/ai/GOVERNANCE.md`](../ai/GOVERNANCE.md) 与 [`docs/ai/AGENT_ROLES.md`](../ai/AGENT_ROLES.md)，确认程序总负责人的文件所有权与当前闸门。
- 阅读本交接，再核对 Git 与 `docs/PROJECT_STATUS.md`。文本与代码不一致时，以实现看代码，以闸门看决策日志 §6 与治理文档 §9。
- 不要重复实现已合入的 Mock 骨架或健康检查壳，也不要把它们写成已完成的一期功能。
- 不得擅自丢弃未提交修改。
- 在确认当前状态后，用角色标题继续分派。
