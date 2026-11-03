# GoalRoute 项目状态

> 状态日期：2026-11-03（Asia/Shanghai）。汇总人：程序总负责人 Bot「Hua」。
> 本页只记录当前仓库事实与已归档决策，不新增产品范围。细则与站立规则见 [`docs/ai/GOVERNANCE.md`](ai/GOVERNANCE.md)。

## 1. 当前阶段

**文档与详细设计阶段。** 当前 `main` 只有文档基线，没有应用源码、脚手架、ORM 模型或 Alembic 迁移。

| 项 | 事实 |
| --- | --- |
| 仓库 | `TianhuaYuan/GoalRoute` |
| 文档基线 | `244026eeb2f696037c7bc14b9f18490b6af67dd6`（短哈希 `244026e`），说明为「重建 GoalRoute 文档基线并归档必要设计材料」，提交时间 2026-11-03 11:00 +0800 |
| 历史 | 本仓库 `main` 在该提交处重新开始。决策日志里出现的更早哈希属于重建前工作区，不能在当前历史中 `git show` |
| 集成审查 | 决策日志记录独立详细设计集成审查为 **NOT READY**。该结论针对当时的设计证据，不是本提交已经实现的代码故障 |

## 2. 闸门

来源：[`docs/decisions/detailed-design-decision-log.md`](decisions/detailed-design-decision-log.md) §6。设计 P1 关闭前保持如下，本页不能解除：

| 工作 | 闸门 |
| --- | --- |
| 过程文档；基础工程骨架；前端 Mock | **ALLOW**（Mock 不是正式业务证据；合入仍走 Hua 代审） |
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
| 2026-11-13 | 软件原型（主流程页面与交互，可用 Mock） | 尚未开始源码；下一窗口是原型文档与 Mock 骨架 |
| 2026-12-18 | 一期产品（账号隔离、持久化、建议→确认→写入闭环） | 确认写入仍为 BLOCK，依赖设计 P1 关闭和用户解除闸门 |
| 2027-01-17 | 完整系统（多视图、提醒、统计、历史、部署与测试） | 范围不因阶段排序缩减 |
| 2027-02-26 | 论文完整初稿 | 材料随设计与测试文档积累 |

## 4. 已归档资产

已在 `244026e` 中：

- 选题报告与答辩提纲 v7、项目简述、R1–R12、架构正文。
- ADR-0001～0005、架构 A/B/C 历史摘要、详细设计决策日志。
- Contract v0.1 与 2026-10-24 冻结审查报告。
- `docs/ai/WORKFLOW.md`、`docs/handoffs/TEMPLATE.md`、两份研究笔记。

尚未入库、不要臆造的材料：`docs/testing/`、`docs/GitHub参考项目清单_v7.md`、项目简述引用的学校评价表 xlsx、决策日志提到的数据库/Runtime 设计工作区文件。开源借鉴以 `docs/research/` 已提交笔记为准。

已知文档差异（本状态页不改原文件）：`docs/architecture.md` 文首写明已冻结为正式基线，§10 仍留有“基线候选稿，待项目负责人最终确认”的旧句子。决策日志已经指出这处残留。以文首和已接受 ADR 作为架构实施约束，残留句子待单独的文档任务由 Hua 指定后修订。

## 5. 风险

| 风险 | 现状 |
| --- | --- |
| 本机 Git worktree 引用失效 | 已发生并已处理。README「仓库状态」写明：原本机 Git worktree 引用失效后，已在主目录重建干净 `main`。当前基线即 `244026e`。后续以 GitHub 上的 `main` 为准，不再依赖失效的本地 worktree |
| Confirm Apply / 正式迁移提前实现 | 仍为 BLOCK。决策日志中的 P1（I-01～I-09 等）和 U-04/U-06/U-12 等待验证或裁决 |
| 多 Agent 并行覆盖 | 用 [`docs/ai/AGENT_ROLES.md`](ai/AGENT_ROLES.md) 的文件所有权约束。同一文件不并行编辑 |
| 里程碑密集、论文材料滞后 | 项目简述 §7 已列此风险。每个节点保留可演示成果和对应文档 |
| 模型供应商未定 | ADR-0001 D3 仍是可切换配置，不在实现里写死 |

## 6. 下一步

专项 Bot 落地文档，不在本步写业务代码：

1. 测试 Bot：建立 `docs/testing/` 的测试策略与清单，对照 R1–R12 与冻结契约的成功/失败路径。不改产品功能。
2. 前端 Bot：UI / Mock 骨架说明，遵守 ADR-0001 D2 与 ALLOW。Mock 标明不是正式业务证据。
3. 后端 Bot：API 骨架说明，只覆盖 CONDITIONAL 中已无争议的部分，并明确 Confirm Apply 与正式 Alembic 仍不实施。

这三项的 PR 由对应 Bot 经 Hua 授权开设，非关键文档由 Hua 代审合入。
