# ADR-0012：多 Agent 并行协作的边界与合入门禁

- 状态：Superseded by [ADR-0013](0013-agentic-harness-os.md)（2026-12-12 起切换至 Agentic Engineering OS）
- 日期：2026-11-04
- 决策者：架构师（依 `docs/ai/GOVERNANCE.md` 与用户授权）

## 背景

项目由多个 agent 并行推进（后端、前端、测试、文档、架构）。共享同一工作区会导致未提交改动互相覆盖、分支历史混乱、主入口文档冲突。需要一套"并行但不互相破坏"的协作协议。

## 选项

1. **所有 agent 共用一个工作区/分支**：简单，但改动互相覆盖，无法并行验证。
2. **共享主干 + 各自直接提交**：冲突频繁，无法在合并前审查。
3. **每个 agent 独立 git worktree + 独立分支 + PR 合入**：隔离改动，保留审查与证据。
4. **完全独立仓库/fork**：隔离最强，但同步成本高，不适合单仓库毕业设计。

## 决定

采用 **选项 3**：

- 每个 agent 在独立 worktree 与分支工作：`git fetch origin` → `git worktree add ../GoalRoute-wt-<role> -b <type>/<topic> origin/main`。
- **文件所有权**：架构线只改 `docs/architecture.md`、`docs/design/`（架构文件）、`docs/decisions/`；不改 `backend/`、`frontend/`、`docs/PROJECT_STATUS.md`、`docs/ai/TASK_LEDGER.md`。
- **合并入口独占**：`PROJECT_STATUS.md` 与 `TASK_LEDGER.md` 只由后端线合并入口更新；架构线**不自行合 main**，只提交分支/PR 并交合并入口。
- 任何规则/文档改动都走 PR，不直接改主干；非关键 PR 可由程序总负责人代审合入，学校交付节点/破坏性操作升级给用户。
- 禁止强推、改写历史、删除分支/数据/卷；测试数据用后清理。
- 跨线契约变更（API/DTO/不变量）必须先写 ADR 或 design 文档，再由实现线落地；架构线只出约束与验收口径。
- 每轮交付必须附真实命令输出与证据；未验证项标注 `Not Verified`。

## 后果

- 正面：并行不互相覆盖；每个 PR 可审查、可回滚；主入口文档只有一个写者，避免状态分叉。
- 负面：worktree/分支增多，合并需要人工排队；跨线依赖需等待契约先行；架构线不能"顺手改代码"。
- 约束：合并入口必须核对"契约允许范围内、无 BLOCK 项、无强推痕迹、测试真实通过"；架构文档中的偏差清单只作为输入，不代表已修复。

## 可撤销条件

若项目收敛为单人单线开发，可退化为单 worktree + 短分支；但"改动走 PR、主入口独占、不强推"三条不得撤销。若引入自动化合并机器人，必须保留人工审查与证据校验。

## 参考

- `docs/ai/GOVERNANCE.md` §1.1
- [架构 §15](../architecture.md)
- [一致性审查](../design/architecture-consistency-audit.md)
