# GoalRoute 项目状态

> 状态日期：2026-11-03（Asia/Shanghai）。汇总人：程序总负责人。
> 本页只记录当前仓库事实与已归档决策，不新增产品范围。细则与站立规则见 [`docs/ai/GOVERNANCE.md`](ai/GOVERNANCE.md)。交接注记见 §7。
> 当前任务与 PR 状态以 [`docs/ai/TASK_LEDGER.md`](ai/TASK_LEDGER.md) 为准；§1 的 `main` 快照是撰写时记录，接手时用 `git rev-parse HEAD` 对齐。

## 1. 当前阶段

**文档与 ALLOW 骨架阶段。** 文档重建点仍是 `244026e`。本页写入时 `main` 为 `2c25a40`（2026-11-03，PR #23 squash）；在此之上已有 ALLOW 范围内的 11-13 前端 Mock 主流程，以及只做健康检查的 FastAPI 工程壳。没有映射表，没有正式 Alembic 修订。这些骨架不是已完成的业务功能，设计 P1 也未关闭。

| 项 | 事实 |
| --- | --- |
| 仓库 | `TianhuaYuan/GoalRoute` |
| 文档基线 | `244026eeb2f696037c7bc14b9f18490b6af67dd6`（短哈希 `244026e`），说明为「重建 GoalRoute 文档基线并归档必要设计材料」，提交时间 2026-11-03 11:00 +0800 |
| 本页写入点 `main` | `2c25a40`（2026-11-03，PR #23 squash）。同日 #11–#17、#19–#20、#22、#24–#26、#18、#21、#23 已在这条历史上；无开放 PR |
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
| 2026-11-13 | 软件原型（主流程页面与交互，可用 Mock） | 演示脚本（#18）、测试走查脚本（#21）与前端 Mock 主流程（#23）已合入 `main`，主流程页面可点击演示。节点尚未完成：尚未按脚本走查并留证据包；Mock 不能当作 Confirm Apply 或业务用例的 Pass |
| 2026-12-18 | 一期产品（账号隔离、持久化、建议→确认→写入闭环） | 确认写入仍为 BLOCK，依赖设计 P1 关闭和用户解除闸门 |
| 2027-01-17 | 完整系统（多视图、提醒、统计、历史、部署与测试） | 范围不因阶段排序缩减 |
| 2027-02-26 | 论文完整初稿 | 材料随设计与测试文档积累 |

## 4. 已归档资产

已在 `244026e` 中：

- 选题报告与答辩提纲 v7、项目简述、R1–R12、架构正文。
- ADR-0001～0005、架构 A/B/C 历史摘要、详细设计决策日志。
- Contract v0.1 与 2026-10-24 冻结审查报告。
- `docs/ai/WORKFLOW.md`、`docs/handoffs/TEMPLATE.md`、两份研究笔记。

尚未入库、不要臆造的材料：`docs/GitHub参考项目清单_v7.md`、项目简述引用的学校评价表 xlsx、决策日志提到的数据库/Runtime 设计工作区文件。`docs/testing/` 已有策略与清单；本轮刷新与 11-13 走查脚本已由 PR #21 合入，本页不把它写成测试已通过。原基线中「无 backend/frontend、无测试命令」的过期表述由该 PR 修正为后端 pytest 5 passed 与前端 `npm run build` 通过。开源借鉴以 `docs/research/` 已提交笔记为准。

已知文档差异：`docs/architecture.md` §10 的“基线候选稿”旧句已由 PR #19 对齐文首正式基线，此项不再挂起。

## 5. 风险

| 风险 | 现状 |
| --- | --- |
| 本机 Git worktree 引用失效 | 已发生并已处理。README「仓库状态」写明：原本机 Git worktree 引用失效后，已在主目录重建干净 `main`。重建点是 `244026e`。后续以 GitHub 上的 `main` 为准（本页写入点 `be51194`），不再依赖失效的本地 worktree |
| Confirm Apply / 正式迁移提前实现 | 仍为 BLOCK。决策日志中的 P1（I-01～I-09 等）和 U-04/U-06/U-12 等待验证或裁决；本轮清单见 [`docs/decisions/p1-closure-gaps.md`](decisions/p1-closure-gaps.md)（PR #20） |
| 多 Agent 并行覆盖 | 用 [`docs/ai/AGENT_ROLES.md`](ai/AGENT_ROLES.md) 的文件所有权约束。同一文件不并行编辑 |
| 里程碑密集、论文材料滞后 | 项目简述 §7 已列此风险。每个节点保留可演示成果和对应文档 |
| 模型供应商未定 | ADR-0001 D3 仍是可切换配置，不在实现里写死 |

## 6. 下一步

同日已经合入的测试说明、前端 Mock 与健康检查壳，不在这里再派一遍，也不算功能完成。接手的程序总负责人按 [`docs/handoffs/2026-11-03-program-owner-transfer.md`](handoffs/2026-11-03-program-owner-transfer.md) 用角色标题重新分派，并继续朝 2026-11-13 原型推进（Mock 允许）。本轮三个节点相关 PR 已按用户 2026-11-03 批准合入：演示脚本（#18）、测试刷新/走查（#21）、前端 Mock 主流程（#23）。下一步是按 `docs/acceptance/prototype-demo-script-2026-11-13.md` 与 `docs/testing/cases/prototype-11-13.md` 走查主流程并留证据包；Mock 证据须标 Mock，事务类用例保持 Pending。闸门见 §2，本页不解除。

## 7. 2026-11-03 交接注记

- 只用角色标题的治理已合入：PR #14（`2980b0c`）。程序总负责人交接快照已合入：PR #16（`d7814e8`）。
- 本轮文档与状态：PR #17（`fd0ec5b`）、#19（architecture §10 对齐）、#20（P1 缺口清单）、#22、#24（`3eaf71f`）、#26（`cb049ba`）、#25（`be51194`，主 Agent 交接手册、五角色规范、任务台账、决策记录、派工模板）、#18（11-13 演示脚本）、#21（测试刷新与走查）、#23（`2c25a40`，前端 Mock 主流程）已合入。无开放 PR。
- 主干验证（`main`=`2c25a40`）：后端 `python -m pytest -q` → `5 passed, 1 warning in 3.11s`；前端 `npm run build`（`tsc -b && vite build`）→ `2207 modules transformed`，`built in 31.49s`。仅有既有 chunk >500kB 告警（index 1,305.20 kB、DashboardPage 1,128.02 kB），不阻塞节点。
- #23 后续 minor（不阻塞 11-13）：日历入口标「可选桩」；三视图文案与「去执行记录记一笔」动作对齐；`ProposalDiffView` 的 columns 后置 `useMemo`。已记入 [`docs/ai/TASK_LEDGER.md`](ai/TASK_LEDGER.md)。
- Issue #1 已关闭：M0 文档交付物（#2–#9）均已在 `main`，无剩余工作。
- 已合入的远端与本地分支已全部清理（含 #18/#21/#23 及 #25/#27 对应分支）；远端现仅保留 `main`，没有开放 PR 分支。
- Notion 历史记录：Notion 已于 2026-11-03 停用；当前任务状态见 [`docs/ai/TASK_LEDGER.md`](ai/TASK_LEDGER.md)，本节不再表示 Notion 仍在用。
- 程序总负责人交接文件：[`docs/handoffs/2026-11-03-program-owner-transfer.md`](handoffs/2026-11-03-program-owner-transfer.md)。
