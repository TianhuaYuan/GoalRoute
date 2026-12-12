# `docs/archive/` — 冷归档历史资产

本目录存放**已冻结或已被取代、但保留独立查考价值**的历史里程碑记录，日常开发 Agent 无需加载本目录。

## 当前归档文件

| 文件 | 原位置 | 归档原因 |
| --- | --- | --- |
| [`2026-10-24-contract-v0.1-freeze-review.md`](2026-10-24-contract-v0.1-freeze-review.md) | `docs/reviews/` | Contract v0.1 早期冻结评审记录 |
| [`architecture-a-b-c-approval-summary.md`](architecture-a-b-c-approval-summary.md) | `docs/decisions/` | 架构 A/B/C 选型审批历史摘要 |
| [`prototype-demo-script-2026-11-13.md`](prototype-demo-script-2026-11-13.md) | `docs/acceptance/` | 2026-11-13 原型演示节点历史脚本 |
| [`requirements-gap-2026-11.md`](requirements-gap-2026-11.md) | `docs/requirements-gap.md` | 2026-11 阶段需求缺口审计记录 |
| [`2026-11-governance-summary.md`](2026-11-governance-summary.md) | 提炼自旧 `docs/ai/` | 2026-11 角色治理期关键授权与历史溯源索引 |

## 完整历史快照（零损失回溯）

2026-12-12 执行 Agentic Engineering OS 重构前（提交 `e98f080`）的全部原始文件——包括旧 `docs/ai/`（23 份文件 / 616 KB）、旧 `docs/handoffs/`（8 份交接）、旧前端静态 HTML 预览及 916 个未被引用的过程测试证据——均已永久保存在 Git 标签 `archive/pre-harness-2026-12` 中，可随时只读检出查看：

```bash
git show archive/pre-harness-2026-12:docs/ai/DECISIONS.md
git show archive/pre-harness-2026-12:docs/ai/TASK_LEDGER.md
```
