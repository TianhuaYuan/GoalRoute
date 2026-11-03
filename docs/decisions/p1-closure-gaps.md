# 设计 P1 关闭缺口清单（评审材料）

> 状态：P1 评审输入。日期：2026-11-03。汇总：程序总负责人；起草：后端（程序总负责人指定为设计角色）。
> 依据：`docs/decisions/detailed-design-decision-log.md` §3.1、§4、§5；`docs/architecture.md`；`docs/design/01-proposal-and-apply-contract.md`。
> 本文件**不改变任何决策、闸门或契约语义**；不解除 Confirm Apply、正式 Alembic、Proposal 持久化或完整联调。

## 1. 当前结论

- 独立详细设计集成审查仍为 **NOT READY**。
- P1 缺口 **I-01～I-09 全部未关闭**；U-04、U-06、U-12 仍未验证或未裁定。
- 当前 `main` 只有 `docs/design/01-proposal-and-apply-contract.md` 与前端说明，**没有可评审的 `02-data-model.md` / `03-agent-runtime.md` 正文**；表中“证据”尚未进入 `main`，不能把决策日志里的工作区描述当作已交付设计。
- 本表可直接用于 P1 评审会：逐项确认负责人、证据载体、关闭判据；任何“关闭”由用户 Tianhua 在评审后裁定，本文件不代替裁定。

## 2. 负责人映射

`AGENT_ROLES.md` §3 规定：决策日志 §5 的 Database / Runtime / API / Backend / QA 在当前编制下分别落入**后端**与**测试**，不另设平行负责人。

| 日志角色 | 当前角色 | 边界 |
| --- | --- | --- |
| Database / Runtime / API / Backend | 后端 | 只改后端设计与允许范围内的后端实现；BLOCK 期间不提交正式迁移或写入路径 |
| QA | 测试 | 写验证方案与证据，不借测试改产品功能或放宽断言 |

## 3. I-01～I-09

| ID | 严重度 | 缺口 | 负责人 | 所需证据（关闭判据） | 当前状态 |
| --- | --- | --- | --- | --- | --- |
| I-01 | P1 | Runtime 要求识别失效执行者，但数据库无持久 owner/epoch/生成租约；未到期的 `RUNNING` 不能仅因启动扫描判失败 | 后端（Database + Runtime）；测试（QA） | 设计稿写明持久失效证据、部署进程边界、条件收敛 SQL；真实 MySQL 强杀与活跃请求并存的验证记录 | 未关闭；U-05 仍 `PENDING_VALIDATION` |
| I-02 | P1 | 有 `cancel_requested_at`，但没有 `RUNNING → CANCELLED` 的查询/恢复谓词；到期 SQL 未区分先受理的取消 | 后端（Database + Runtime）；测试 | 取消意图、截止、成功保存的竞争顺序与条件 SQL；`202` 取消后状态收敛的验证 | 未关闭 |
| I-03 | P1 | 最终保存前要复核来源，但数据库只检查尝试状态/取消/截止，缺同事务 `goals.revision` 闸门 | 后端（Database + Runtime）；测试；用户（契约变更） | 一致快照与最终版本比较的设计；来源漂移时 Attempt 失败且不产可确认 Proposal 的测试；公共错误表示的契约变更申请 | 行为已批（U-07），**错误码映射仍待用户裁定**；设计未关闭 |
| I-04 | P1 | 以进程内注册表为空与方案待审推定确认事务已回滚，未证明旧事务终止 | 后端（Database）；测试 | 未证实时保留 `INTERRUPTED_UNCERTAIN`；可验证的事务终止/owner fencing 证据；失联、并发、提交响应丢失实验 | 未关闭；U-06 仍 `PENDING_VALIDATION` |
| I-05 | P1 | `planning_attempts.proposal_id` 与 `proposals.attempt_id` 互指 FK，单步建表无法同时建立两侧约束 | 后端（Database） | 移除冗余侧或分步加 FK 的设计；真实 MySQL Alembic 升降级记录 | 未关闭；正式迁移仍 BLOCK |
| I-06 | P1 | `tasks.goal_id` 与 `stage_id` 分别引用，数据库层不能保证同 Goal；执行记录复合 FK 缺同列序被引用索引说明 | 后端（Database + API）；测试 | 约束/索引设计或明示应用事务校验；已批父子任务同 Goal/Stage 与跨目标负例 | 未关闭；U-01 已批，落库未验证 |
| I-07 | P1（有条件） | 数据库仅列执行记录创建；纠错是否开放待 U-10；用户显式重开已完成任务已批但未入 revision+审计清单 | 后端（Database + API）；测试；用户（U-10） | 显式重开列入 revision+审计同事务清单；若 U-10 开放纠错，再补每条写路径与测试 | 条件性未关闭；U-10 仍 `PENDING_OWNER_DECISION` |
| I-08 | P1 | 契约要求 `savedError.message` 可展示且同键稳定重放，数据库只存 status/code/details，缺 message 保存或重建规则 | 后端（Database + API）；测试 | 安全消息持久化，或版本固定且可重建的映射；重放只返回授权、安全、与原结果一致的 message；模板/语言变更与敏感信息负例 | 未关闭 |
| I-09 | P1 | 契约要求先登记新确认键，但不同键遇未决执行直接 `409`，未说明已登记新键如何退出 `PROCESSING` | 后端（Database + API）；测试 | 检查位置与保存 `BUSINESS_FAILED`/原 HTTP 结果的路径，或符合契约的等价设计；所有登记后的退出可按原键稳定查询与重放 | 未关闭 |

## 4. U-04 / U-06 / U-12

| ID | 状态与缺口 | 负责人 | 所需证据 | 影响 |
| --- | --- | --- | --- | --- |
| U-04 | `PENDING_VALIDATION`：确认租约时长、锁等待、是否续租及接管条件未验证；60 秒只是草案 | 后端（Database）；测试（QA） | 真实 MySQL 长/短事务、锁等待、失联与接管实验；参数随证据确定，不做固定秒数投票 | Confirm Apply 恢复与正式参数 |
| U-06 | `PENDING_VALIDATION`：不确定结果只有在证明原事务已终止后才能标回滚；租约到期或注册表为空不足以证明 | 后端（Database + Runtime）；测试 | 真实 MySQL 并发、kill/失联、响应丢失实验；保留 `INTERRUPTED_UNCERTAIN` 的证据 | Confirm Apply 崩溃恢复 |
| U-12 | `PENDING_OWNER_DECISION`：完成率、计划/实际差异、每周排期与近期安排公式未批 | 用户 Tianhua（裁定）；产品文档（起草口径）；后端（同源契约）；测试（验证） | 用户批准的公式定义；同源查询/API 契约；列表、详情、日历、统计同口径测试 | 统计、排期检查与确认有效性实现；完整业务联调仍 BLOCK |

## 5. P1 关闭前的统一门槛

1. 设计证据进入 `main` 的可评审载体（当前缺 `02-data-model.md`、`03-agent-runtime.md` 正文），并有版本与变更记录。
2. 每项 I-01～I-09 有对应设计 Diff、真实 MySQL 验证或明确的应用层校验证据；不能只用 Mock 或工作区描述。
3. U-04、U-06 有可复现实验；U-12 有用户裁定与同源口径。
4. 独立集成审查重新执行并给出 READY；在此之前不得把 P1 标为关闭。
5. 解除任一 BLOCK 由用户 Tianhua 单独裁定；本文件与任何 PR 都不能代替。

## 6. 不在本表范围

- I-10、I-11 为 P2，不列入 P1 关闭门槛。
- U-03 的其他状态规则、U-08、U-09、U-10 等仍按决策日志各自状态处理；本表只在相关 I 项内引用。
- 不改冻结 Contract、Accepted ADR、需求归档或架构正文；新增公共错误码/状态仍须先提契约变更申请。
