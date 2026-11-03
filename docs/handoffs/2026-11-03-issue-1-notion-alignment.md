# Notion 任务板、交接记录与 GitHub Issue #1 对齐说明

> 短摘要。快照时间：2026-11-03（UTC，任务板与交接库默认视图；`has_more` 为 false）。
>
> 本页只登记当时可见的状态。它不改 Notion，不勾选 Issue，也不替代程序总负责人的治理文档任务。
> 文中负责人按角色标题记录。具体工具或实例可以更换，本文不保留显示名。

## 链接

| 对象 | 地址 |
| --- | --- |
| GitHub Issue #1 | https://github.com/TianhuaYuan/GoalRoute/issues/1 |
| Notion 文档库 | https://app.notion.com/p/40dc9ffbc53a81d4bd9cd8fa32c5b769 |
| 任务板 | https://app.notion.com/p/e2e3a2d990c6406b800789361a00fbae |
| 交接记录 | https://app.notion.com/p/7a07e238750047f39997768512c592fd |
| 组织与 RACI | https://app.notion.com/p/40dc9ffbc53a81caba37d2fd6e9edc23 |
| 工程流程 | https://app.notion.com/p/40dc9ffbc53a813996c7c3870af8c2b0 |

仓内对照点是 `main` `244026e`。Issue #1 当时为 **OPEN**，正文五项交付均为未勾选，无评论。标题：[M0] 企业级流程文档 + 专项文档入库。

## 事实源

已批实现说明以 GitHub 仓内 docs 为准。Notion 负责任务板、交接和总览。两边冲突时更新 Notion 去对齐仓内文档，不把 Notion 草稿写成定版。

工程流程页写明：合入 `main` 之后，再更新任务板状态，并在交接库留一行。因此「Notion 已 Done」和「Issue 已勾选」不是同一件事。

## Issue #1 与任务板

Issue 要求的交付，对照当时仓库和看板：

| Issue #1 未勾选项 | 仓内 `244026e` | 任务板 | 对齐结论 |
| --- | --- | --- | --- |
| `docs/ai/AGENT_ROLES.md`、`DOC_SET.md`、`PROJECT_STATUS.md`，以及 `docs/process/ENGINEERING_FLOW.md` | 这些路径都不在仓内。 | GR-7「M0 产品文档：AGENT_ROLES + DOC_SET 文档规范」为 Building，Owner 产品文档。 | 未关闭。路径也不一致：Issue 写 `docs/process/ENGINEERING_FLOW.md`；程序总负责人另开的落仓任务写 `docs/ai/` 下的治理文件。本说明不选定路径。 |
| `docs/testing/*`（测试） | 无此目录。 | GR-5 与 GR-10 都是 Building，Owner 都是测试，范围重叠。 | 未关闭。请程序总负责人定一张卡为写者。 |
| `docs/design/frontend-ui-kit.md`（前端） | 无此文件。 | GR-9 Building，Owner 前端。 | 未关闭。 |
| `docs/design/api-skeleton.md`（后端） | 无此文件。 | GR-8 与 GR-12 都是 Building，Owner 都是后端，范围重叠。 | 未关闭。请程序总负责人定一张卡为写者。 |
| Notion 组织 RACI + 任务板同步 | RACI 与工程流程页、任务板、交接库已在 Notion。仓内没有这些页的副本。 | GR-2「冻结协作契约」为 Done。 | Issue 仍未勾选。页已经建好，不等于 Issue 已关闭，也不等于交接已同步。 |

本 PR 不提交上表里的治理文件，避免和程序总负责人的落仓任务抢同一路径。GR-7 因此不能由本 PR 标成完成。

## 任务板全表（当时默认视图）

编号来自任务板自动编号。GR-7 的页面属性显示为 `GR-7`，其余卡使用同一列。

| 编号 | 状态 | Owner | 名称 |
| --- | --- | --- | --- |
| GR-1 | Done | 程序总负责人 | M0 文档基线入库 + Git 修复 + 参考清单 |
| GR-2 | Done | 程序总负责人 | M0 冻结协作契约（四个专项角色 + 程序总负责人代审 + GitHub） |
| GR-3 | Done | 程序总负责人 | M0 修复 Git 并灌入文档基线到 GitHub |
| GR-4 | Done | 程序总负责人 | 启用 Cloud Agent / 云端改仓（私有仓已授权） |
| GR-5 | Building | 测试 | M0 测试策略与关键验收/学校节点清单入库 |
| GR-6 | Done | 程序总负责人 | 四个专项角色已创建并派第一轮文档任务 |
| GR-7 | Building | 产品文档 | M0 产品文档：AGENT_ROLES + DOC_SET 文档规范 |
| GR-8 | Building | 后端 | M0 后端：api-skeleton 文档（BLOCK 清单） |
| GR-9 | Building | 前端 | M0 前端：ui-kit + 11-13 Mock 页面门槛 |
| GR-10 | Building | 测试 | M0 测试：docs/testing/ 策略与学校节点清单 |
| GR-11 | Blocked | 后端 | Confirm Apply / 正式迁移 / Proposal 持久化 |
| GR-12 | Building | 后端 | 后端：api-skeleton.md + P1 阻塞清单（文档 PR） |

Done 的 GR-1 至 GR-4、GR-6 是基线、授权和派工，不是 Issue #1 那五项交付。Issue 正文里的 Confirm Apply / 正式 Alembic 约束，与 GR-11 的 Blocked 一致。

## 交接记录

交接库默认视图当时是 **0 行**。

仓内只有 `docs/handoffs/TEMPLATE.md`。已 Done 的看板卡没有对应交接行。按工程流程，交接行应在相关 PR 合入后再写。本文件是仓内对齐摘要，不是 Notion 交接库的一行，也没有回写 Notion。

## 已知偏差（登记，不在本 PR 修改）

| 偏差 | 处理 |
| --- | --- |
| Issue 中的流程文件路径是 `docs/process/ENGINEERING_FLOW.md`；程序总负责人的治理任务使用 `docs/ai/`。 | 等程序总负责人落仓后，再改 Issue 或 Notion 中的路径，使二者一致。 |
| 文档库「并行原则」仍写前端优先 Ant Design Pro / ProComponents。ADR-0001 禁止 `@ant-design/pro-components`，且不把 antd 降到 5。 | 以仓内 ADR 为准。Notion 该句尚未对齐。 |
| `docs/architecture.md` 开头写已冻结，§10 仍写确认前为候选稿。 | 与 Issue #1 的交付清单无关。需求缺口见 `docs/requirements-gap.md`。 |

## 本摘要之后谁更新

1. 治理文件 PR 合入后，由程序总负责人更新 GR-7，并决定是否勾选 Issue 第一项。
2. 测试、前端、后端文档 PR 各自只改自己的卡，避免 GR-5/GR-10、GR-8/GR-12 双写。
3. 合入后再在 Notion 交接库加一行。合入前不把 Building 改成 Done。
