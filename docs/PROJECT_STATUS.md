# GoalRoute 项目状态

> 状态日期：2026-11-03（Asia/Shanghai）。汇总人：程序总负责人。
> 本页只记录当前仓库事实与已归档决策，不新增产品范围。细则与站立规则见 [`docs/ai/GOVERNANCE.md`](ai/GOVERNANCE.md)。交接注记见 §7。

## 1. 当前阶段

**文档与 ALLOW 骨架阶段。** 文档重建点仍是 `244026e`。当前 `main` 为 `d7814e8`（2026-11-03 12:04 +0800，PR #16 squash）；在此之上已有 ALLOW 范围内的前端 Mock 骨架，以及只做健康检查的 FastAPI 工程壳。没有映射表，没有正式 Alembic 修订。这些骨架不是已完成的业务功能，设计 P1 也未关闭。

| 项 | 事实 |
| --- | --- |
| 仓库 | `TianhuaYuan/GoalRoute` |
| 文档基线 | `244026eeb2f696037c7bc14b9f18490b6af67dd6`（短哈希 `244026e`），说明为「重建 GoalRoute 文档基线并归档必要设计材料」，提交时间 2026-11-03 11:00 +0800 |
| 当前 `main` | `d7814e8`（2026-11-03 12:04 +0800，PR #16 squash）。同日 #11–#16 已在这条历史上 |
| 历史 | 本仓库 `main` 在 `244026e` 重新开始。决策日志里出现的更早哈希属于重建前工作区，不能在当前历史中 `git show` |
| 集成审查 | 决策日志记录独立详细设计集成审查为 **NOT READY**。该结论针对当时的设计证据，不是本提交已经实现的代码故障 |

## 2. 闸门

来源：[`docs/decisions/detailed-design-decision-log.md`](decisions/detailed-design-decision-log.md) §6。设计 P1 关闭前保持如下，本页不能解除：

| 工作 | 闸门 |
| --- | --- |
| 过程文档；基础工程骨架；前端 Mock | **ALLOW**（Mock 不是正式业务证据；合入仍走程序总负责人代审） |
| 基础 CRUD、只读工具接口、模型适配层 | **CONDITIONAL** |
| ORM/Alembic 正式迁移与业务 ORM 写入路径 | **BLOCK** |
| Proposal 生成与持久化 | **BLOCK** |
| Confirm Apply 正式写入、幂等与崩溃恢复 | **BLOCK** |
| 完整业务联调 | **BLOCK** |

Confirm Apply 保持 **BLOCK**。允许继续的是文档、Mock，以及经审批合入的工程骨架。

## 3. 里程碑

来源：[`docs/00-project-brief.md`](00-project-brief.md) §1、§4.2。日历日按 Asia/Shanghai 理解，没有另定钟点。

| 日历日 | 交付 | 相对本页 |
| --- | --- | --- |
| 2026-11-13 | 软件原型（主流程页面与交互，可用 Mock） | ALLOW Mock 骨架已在 `main`（#11）。原型尚未完成，可继续用 Mock |
| 2026-12-18 | 一期产品（账号隔离、持久化、建议→确认→写入闭环） | 确认写入仍为 BLOCK，依赖设计 P1 关闭和用户解除闸门 |
| 2027-01-17 | 完整系统（多视图、提醒、统计、历史、部署与测试） | 范围不因阶段排序缩减 |
| 2027-02-26 | 论文完整初稿 | 材料随设计与测试文档积累 |

## 4. 已归档资产

已在 `244026e` 中：

- 选题报告与答辩提纲 v7、项目简述、R1–R12、架构正文。
- ADR-0001～0005、架构 A/B/C 历史摘要、详细设计决策日志。
- Contract v0.1 与 2026-10-24 冻结审查报告。
- `docs/ai/WORKFLOW.md`、`docs/handoffs/TEMPLATE.md`、两份研究笔记。

尚未入库、不要臆造的材料：`docs/GitHub参考项目清单_v7.md`、项目简述引用的学校评价表 xlsx、决策日志提到的数据库/Runtime 设计工作区文件。`docs/testing/` 已有策略与清单，本页不把它写成测试已通过。开源借鉴以 `docs/research/` 已提交笔记为准。

已知文档差异（本状态页不改原文件）：`docs/architecture.md` 文首写明已冻结为正式基线，§10 仍留有“基线候选稿，待项目负责人最终确认”的旧句子。决策日志已经指出这处残留。以文首和已接受 ADR 作为架构实施约束，残留句子待单独的文档任务由程序总负责人指定后修订。

## 5. 风险

| 风险 | 现状 |
| --- | --- |
| 本机 Git worktree 引用失效 | 已发生并已处理。README「仓库状态」写明：原本机 Git worktree 引用失效后，已在主目录重建干净 `main`。重建点是 `244026e`。后续以 GitHub 上的 `main` 为准（当前快照 `d7814e8`），不再依赖失效的本地 worktree |
| Confirm Apply / 正式迁移提前实现 | 仍为 BLOCK。决策日志中的 P1（I-01～I-09 等）和 U-04/U-06/U-12 等待验证或裁决 |
| 多 Agent 并行覆盖 | 用 [`docs/ai/AGENT_ROLES.md`](ai/AGENT_ROLES.md) 的文件所有权约束。同一文件不并行编辑 |
| 里程碑密集、论文材料滞后 | 项目简述 §7 已列此风险。每个节点保留可演示成果和对应文档 |
| 模型供应商未定 | ADR-0001 D3 仍是可切换配置，不在实现里写死 |

## 6. 下一步

同日已经合入的测试说明、前端 Mock 与健康检查壳，不在这里再派一遍，也不算功能完成。接手的程序总负责人按 [`docs/handoffs/2026-11-03-program-owner-transfer.md`](handoffs/2026-11-03-program-owner-transfer.md) 用角色标题重新分派，并继续朝 2026-11-13 原型推进（Mock 允许）。闸门见 §2，本页不解除。

## 7. 2026-11-03 交接注记

- 只用角色标题的治理已合入：PR #14（`2980b0c`）。程序总负责人交接快照已合入：PR #16（`d7814e8`）。
- Notion 残留文档页已删除。状态中枢保留：任务板与交接记录。文档库页是薄索引。代码与文档仍以 GitHub `TianhuaYuan/GoalRoute` 为准。
- 程序总负责人交接文件：[`docs/handoffs/2026-11-03-program-owner-transfer.md`](handoffs/2026-11-03-program-owner-transfer.md)。
