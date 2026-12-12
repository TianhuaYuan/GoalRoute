# 设计 P1 关闭缺口清单（评审材料）

> 状态：P1 评审输入。日期：2026-11-03。汇总：程序总负责人；起草：后端（程序总负责人指定为设计角色）。
> 依据：`docs/decisions/detailed-design-decision-log.md` §3.1、§4、§5；`docs/architecture.md`；`docs/design/01-proposal-and-apply-contract.md`。
> 本文件**不改变任何决策、闸门或契约语义**；不解除 Confirm Apply、正式 Alembic、Proposal 持久化或完整联调。

## 1. 当前结论

- 独立详细设计集成审查仍为 **NOT READY**。2026-11-03 逐条核对 I-01～I-09 的**可指认证据**（见 §7）：**0 项具备关闭证据**，9 项均缺设计正文或真实数据库验证，因此**不具备提交 P1 关闭结论的条件**。
- **最新状态见 §10（2026-11-03 晚间复核）；§7～§9 是历史核对记录，保留原文不改写。**
- P1 缺口 **I-01～I-09 全部未关闭**；U-04、U-06 的取值/规则已由 `D-2026-11-03-11` 定稿但验证仍 `PENDING_VALIDATION`；U-12 已定稿。
- 当前 `main` 只有 `docs/design/01-proposal-and-apply-contract.md` 与前端说明，**没有可评审的 `02-data-model.md` / `03-agent-runtime.md` 正文**；表中“证据”尚未进入 `main`，不能把决策日志里的工作区描述当作已交付设计。
- 本表可直接用于 P1 评审会：逐项确认负责人、证据载体、关闭判据；任何“关闭”由用户 Tianhua 在评审后裁定，本文件不代替裁定。
- 用户已于 2026-11-03 在本机开发环境开启四道闸（`D-2026-11-03-10`）。**闸门开启不等于 P1 关闭**：本机开发可以开始写迁移与写入路径，但“设计已关闭”“可对外验收”的判断仍以本文件的证据门槛为准。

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
| I-03 | P1 | 最终保存前要复核来源，但数据库只检查尝试状态/取消/截止，缺同事务 `goals.revision` 闸门 | 后端（Database + Runtime）；测试；用户（契约变更） | 一致快照与最终版本比较的设计；来源漂移时 Attempt 失败且不产可确认 Proposal 的测试；公共错误表示**按 `D-2026-11-20-01` 不新造码、不发起契约变更** | 行为已批（U-07）；错误码映射已按 `D-2026-11-20-01` 裁定；设计未关闭 |
| I-04 | P1 | 以进程内注册表为空与方案待审推定确认事务已回滚，未证明旧事务终止 | 后端（Database）；测试 | 未证实时保留 `INTERRUPTED_UNCERTAIN`；可验证的事务终止/owner fencing 证据；失联、并发、提交响应丢失实验 | 未关闭；U-06 仍 `PENDING_VALIDATION` |
| I-05 | P1 | `planning_attempts.proposal_id` 与 `proposals.attempt_id` 互指 FK，单步建表无法同时建立两侧约束 | 后端（Database） | 移除冗余侧或分步加 FK 的设计；真实 MySQL Alembic 升降级记录 | 未关闭；正式迁移仍 BLOCK |
| I-06 | P1 | `tasks.goal_id` 与 `stage_id` 分别引用，数据库层不能保证同 Goal；执行记录复合 FK 缺同列序被引用索引说明 | 后端（Database + API）；测试 | 约束/索引设计或明示应用事务校验；已批父子任务同 Goal/Stage 与跨目标负例 | 未关闭；U-01 已批，落库未验证 |
| I-07 | P1（有条件） | 数据库仅列执行记录创建；纠错是否开放待 U-10；用户显式重开已完成任务已批但未入 revision+审计清单 | 后端（Database + API）；测试；用户（U-10） | 显式重开列入 revision+审计同事务清单；若 U-10 开放纠错，再补每条写路径与测试 | 条件性未关闭；U-10 仍 `PENDING_OWNER_DECISION` |
| I-08 | P1 | 契约要求 `savedError.message` 可展示且同键稳定重放，数据库只存 status/code/details，缺 message 保存或重建规则 | 后端（Database + API）；测试 | 安全消息持久化，或版本固定且可重建的映射；重放只返回授权、安全、与原结果一致的 message；模板/语言变更与敏感信息负例 | 未关闭 |
| I-09 | P1 | 契约要求先登记新确认键，但不同键遇未决执行直接 `409`，未说明已登记新键如何退出 `PROCESSING` | 后端（Database + API）；测试 | 检查位置与保存 `BUSINESS_FAILED`/原 HTTP 结果的路径，或符合契约的等价设计；所有登记后的退出可按原键稳定查询与重放 | 未关闭 |

## 4. U-04 / U-06 / U-12

| ID | 状态与缺口 | 负责人 | 所需证据 | 影响 |
| --- | --- | --- | --- | --- |
| U-04 | 参数已定稿（60 秒、不续租、仅在证明原事务终止后接管），**验证仍 `PENDING_VALIDATION`** | 后端（Database）；测试（QA） | 真实 PostgreSQL 长/短事务、锁等待、失联与接管实验 | Confirm Apply 恢复与正式参数 |
| U-06 | 规则已定稿（不自动回滚，保留 `INTERRUPTED_UNCERTAIN`），**验证仍 `PENDING_VALIDATION`** | 后端（Database + Runtime）；测试 | 真实 PostgreSQL 并发、kill/失联、响应丢失实验 | Confirm Apply 崩溃恢复 |
| U-12 | **`APPROVED`**：完成率、计划/实际差异、每周排期、负载率、近期安排公式已定稿 | 产品文档（口径）；后端（同源契约）；测试（验证） | 同源查询/API 契约；列表、详情、日历、统计同口径测试 | 统计、排期检查与确认有效性实现 |

## 5. P1 关闭前的统一门槛

1. 设计证据进入 `main` 的可评审载体（当前缺 `02-data-model.md`、`03-agent-runtime.md` 正文），并有版本与变更记录。
2. 每项 I-01～I-09 有对应设计 Diff、真实 MySQL 验证或明确的应用层校验证据；不能只用 Mock 或工作区描述。
3. U-04、U-06 有可复现实验；U-12 有用户裁定与同源口径。
4. 独立集成审查重新执行并给出 READY；在此之前不得把 P1 标为关闭。
5. 解除任一 BLOCK 由用户 Tianhua 单独裁定；本机开发环境的四道闸已于 2026-11-03 由 `D-2026-11-03-10` 开启，生产/共享/未知环境仍保持 BLOCK。

## 6. 不在本表范围

- I-10、I-11 为 P2，不列入 P1 关闭门槛。
- U-03 的其他状态规则、U-08、U-09、U-10 等仍按决策日志各自状态处理；本表只在相关 I 项内引用。
- 不改冻结 Contract、Accepted ADR、需求归档或架构正文；新增公共错误码/状态仍须先提契约变更申请。

## 7. 2026-11-03 P1 关闭证据核对

核对方法：只看 `main` 上**可指认的产物**（设计正文、迁移、代码、测试或验证记录），不以聊天结论、决策日志里的“工作区描述”或 Mock 走查作为关闭证据。

| ID | `main` 上可指认的证据 | 结论 |
| --- | --- | --- |
| I-01 | 无 `03-agent-runtime.md`；无 owner/epoch/生成租约的模型或迁移；无强杀验证记录 | **不具备关闭证据** |
| I-02 | 无取消谓词的条件 SQL 与状态收敛实现；无三方竞争验证 | **不具备关闭证据** |
| I-03 | 无同事务 `goals.revision` 闸门实现；公共错误表示原待契约变更（**后续 `D-2026-11-20-01` 已裁定不新造码、不发起契约变更**） | **不具备关闭证据** |
| I-04 | 无事务终止证明实现；无并发/失联/响应丢失实验记录 | **不具备关闭证据** |
| I-05 | 无 `02-data-model.md`；无互指 FK 修订；无迁移升降级记录 | **不具备关闭证据** |
| I-06 | 无同 Goal/Stage 约束设计或应用层校验实现；无跨目标负例测试 | **不具备关闭证据** |
| I-07 | 显式重开未进入 revision+审计清单；U-10 未裁定 | **不具备关闭证据** |
| I-08 | 无 `savedError.message` 持久化或可重建规则；无重放测试 | **不具备关闭证据** |
| I-09 | 无已登记新键退出 `PROCESSING` 的路径；无重放验证 | **不具备关闭证据** |
| 统一门槛 1 | `docs/design/02-data-model.md`、`03-agent-runtime.md` 均不存在 | **不满足** |
| 统一门槛 4 | 2026-11-20 已由独立复核代理在本机开发环境与设计基线内重跑并给出「条件 READY」（[`archive/pre-harness-2026-12: 2026-11-20-integration-review`](../archive/README.md)）；对外签字与生产/共享解除仍待 | **本机条件满足；对外不满足** |

**结论：P1 不具备关闭条件，保持 `NOT READY`。** 待设计正文入库、I-01～I-09 逐项有可指认证据、U-04/U-06 有可复现实验后，再提交关闭结论并由用户裁定。

## 8. 2026-11-03 设计正文入库后的状态（补充核对）

`docs/design/02-data-model.md` 与 `docs/design/03-agent-runtime.md` 已入库（`GR-T-034`）。**这只补上「设计正文」这一半证据，不改变本表的关闭结论。**

| ID | 新增可指认证据（设计正文） | 仍缺的实现/验证证据 | 结论 |
| --- | --- | --- | --- |
| I-01 | 02 §3.7 的 `executor_owner/executor_epoch/lease_expires_at`；03 §3 接管与 fencing | 真实 PostgreSQL 强杀与活跃请求并存的验证记录（RT-05） | 设计有、验证无 → **未关闭** |
| I-02 | 03 §4 的取消意图先写与成功保存单一条件更新 | 三方竞争实测（RT-02/RT-03） | **未关闭** |
| I-03 | 03 §5 同事务 `goals.revision` 闸门；漂移无方案行 | 实测（RT-04）；公共错误表示原需契约变更申请（未新造码），**已由 `D-2026-11-20-01` 裁定不新造码、不发起契约变更** | **未关闭** |
| I-04 | 03 §6.3 advisory lock 终止证明；02 §5.5 恢复查询 | kill/失联/响应丢失实测（CF-04～CF-06） | **未关闭** |
| I-05 | 02 §3.7/§3.8 删除互指 FK，仅保留 `proposals.attempt_id`；`0002_business_schema` 在容器内 `upgrade/downgrade/upgrade` 通过 | 无（迁移已实证） | **已具备关闭证据**（待独立审查确认） |
| I-06 | 02 §3.5 复合 FK 与 `UNIQUE (goal_id,id)`、`(goal_id,stage_id,id)`；`tests/db/test_schema_constraints.py` 在真实 PostgreSQL 上拒绝跨目标阶段、跨阶段父任务、跨目标执行记录 | 无（负例已跑通） | **已具备关闭证据**（待独立审查确认） |
| I-07 | 02 §3.10 `REOPEN` 审计与 §5.1 写路径清单 | 路由未开放；U-10 纠错未裁定 | **未关闭** |
| I-08 | 02 §3.9 `saved_error_message` + §5.4 模板与重放规则 | 重放与敏感信息负例实测（CF-07） | **未关闭** |
| I-09 | 02 §5.3 登记顺序与全部出口；03 §6.3 | 第二键退出与重放实测 | **未关闭** |

统一门槛 1（设计载体）已满足；门槛 2～4（实测、U-04/U-06 实验、独立集成审查）仍未满足。

## 9. 2026-11-03 Proposal/Confirm 落地后的状态（补充核对）

`GR-T-037`/`GR-T-038` 在本机开发环境落地了生成尝试、Proposal 持久化与 Confirm Apply，并在容器内真实 PostgreSQL 上跑了幂等、并发与中断恢复实验。下表只记录**新增可指认证据**，关闭结论仍以 §6 的统一门槛和独立集成审查为准，**不因本表改判 `NOT READY`**。

| ID | 新增可指认证据（本次实现） | 仍缺 | 结论 |
| --- | --- | --- | --- |
| I-03 | 03 §4.2 保存闸门用条件 UPDATE（`status=RUNNING`、未取消、owner/epoch、deadline、`EXISTS goals revision=source_version`）实现，来源漂移时 Attempt 失败且不产方案行；`tests/api/test_planning_proposals.py` 覆盖同 id 重放/冲突与漂移 | 公共错误表示原须契约变更申请（未新造码），**已由 `D-2026-11-20-01` 裁定不新造码、不发起契约变更** | 实现已有；**未关闭** |
| I-04 | `pg_try_advisory_xact_lock(hashtext('goalroute.confirm:<proposalId>'))` 作为事务终止证明；`tests/api/test_confirm.py` 实测外持锁 → `202 INTERRUPTED_UNCERTAIN`，释放后按 `FAILED_ROLLED_BACK(503 CONFIRMATION_INTERRUPTED)` 收敛并可按原键重放；租约过期无锁 → 不接管 | 进程强杀（RT-05）与提交响应丢失的独立记录；U-06 仍 `PENDING_VALIDATION` | 实现+实测已有；**未关闭** |
| I-08 | 02 §3.9 `saved_error_code/message(≤300)/details` 落库；固定安全消息模板（`SAFE_MESSAGES`），不存堆栈、不存用户文本；重放只返回授权且与原结果一致的 message；`test_confirm.py` 覆盖 `details.replayed=true` 与敏感文本不入库 | 模板/语言变更的兼容记录 | 实现+实测已有；**未关闭** |
| I-09 | 先登记 `PROCESSING` 再进入主事务；拿不到 advisory lock → `409 CONFIRMATION_IN_PROGRESS` 并保留登记行，后续可按原键查询/重放；`register` 遇 `IntegrityError` 读回原行并按 `request_fingerprint` 判定 `409 IDEMPOTENCY_KEY_REUSED` | 独立审查对「登记后退出路径」的确认 | 实现+实测已有；**未关闭** |
| I-07 | 无新增：本轮未开放显式重开、阶段/任务写路径与执行记录写入 | U-10 纠错范围仍 `PENDING_OWNER_DECISION` | **未关闭** |

**已知设计冲突（不擅自裁改）**：`02-data-model.md` §5.5 要求并发第二键「收敛为 `SUCCEEDED`」，但 §3.9 的部分唯一索引 `(proposal_id) WHERE status='SUCCEEDED'` 不允许同一方案存在两行 `SUCCEEDED`。实现选择收敛为 `BUSINESS_FAILED(409 PROPOSAL_ALREADY_APPLIED)`，已在 `docs/design/api-skeleton.md` §13.3 标注「需裁定」；未改索引、未改契约。

## 10. 2026-11-03 晚间三态复核（依据 `D-2026-11-03-15` 代审授权）

范围：**本机开发环境与设计基线**。状态含义：

- **已关闭**：设计正文 + 实现 + 容器内真实 PostgreSQL 实验三者齐备，证据可指认。
- **待证据**：有实现或设计，仍缺指定实验/覆盖。
- **需拍板**：涉及冻结契约语义、数据模型或范围，须用户书面确认。

| ID | 状态 | 关闭依据 / 仍缺什么 |
| --- | --- | --- |
| I-01 | **已关闭** | 02 §3.7 owner/epoch/lease + 03 §3 接管；`test_expired_lease_is_taken_over_as_interrupted`、`test_live_lock_reports_interrupted_uncertain`、`test_terminated_lock_holder_releases_lock_and_converges`（PR #47）。残余：进程级 `kill -9` 未单独复现，用终止 DB 后端连接等效验证 |
| I-02 | **已关闭** | `POST …/planning-attempts/{id}/cancel` → `202`；`test_cancel_converges_running_attempt_to_cancelled`（PR #47），取消后 `CANCELLED`、无 proposal |
| I-03 | **已拍板（`D-2026-11-20-01`；实现有证据）** | 条件 UPDATE 含 `EXISTS goals revision=source_version`，漂移不产方案；同 id 重放/冲突测试通过。公共错误表示**不新造码、不发起契约变更**，由既有错误码表达 |
| I-04 | **已关闭** | advisory lock 终止证明；`test_live_lock_reports_interrupted_uncertain`、`test_expired_lease_without_lock_rolls_back`、`test_terminated_lock_holder_releases_lock_and_converges`、`test_recovery_after_interrupted_process`（PR #47）。残余：进程级强杀与提交响应丢失未单独记录 |
| I-05 | **已关闭** | 02 §3.7/§3.8 删除互指 FK；scratch 库 `0001 → 0004 → 0001 → 0004` 可逆实验（PR #47），`0001` 仅 `alembic_version`，`head` 11 表 |
| I-06 | **已关闭** | 02 §3.5 复合 FK + `tests/db/test_schema_constraints.py` 在真实 PostgreSQL 拒绝跨目标阶段、跨阶段父任务、跨目标执行记录 |
| I-07 | **需拍板** | 显式重开未开放；U-10 纠错范围仍 `PENDING_OWNER_DECISION` |
| I-08 | **已关闭** | `saved_error_code/message(≤300)/details` 落库；固定安全消息模板；`test_stale_confirm_fails_and_replays_the_saved_error` 与 `details.replayed=true` 断言 |
| I-09 | **已关闭** | 先登记 `PROCESSING` 再进主事务；`test_concurrent_different_keys_apply_once`、`test_concurrent_same_key_is_idempotent` 验证登记后退出、单次生效与按原键重放 |
| U-04 | **已证据** | 60 s 不续租；过期无锁 → `FAILED_ROLLED_BACK`；持锁 → `202 INTERRUPTED_UNCERTAIN`；终止持锁连接后收敛（PR #47） |
| U-06 | **已证据** | 同上；`INTERRUPTED_UNCERTAIN` 保留而非自动回滚 |
| U-12 | **已证据（关键缺口补齐）** | 公式已定稿；`stats/calendar` 同源、容量 0 且有任务时 `loadRate=null` 已由 `tests/api/test_u12_same_source_gaps.py` 锁定；跨时区展示人工复核仍待 |
| U-13 | **已证据（参数边界）** | 12 h 绝对过期、Cookie 属性、CSRF 双提交/会话绑定、登录轮换/退出已有测试；`tests/security/test_u13_parameters.py` 补每小时清理 SQL/间隔与 Argon2id 五参数断言。`security-report.md` §7 的非 U-13 残余风险不因此关闭 |

**汇总**：I-01/I-02/I-04/I-05/I-06/I-08/I-09 在本机开发/设计基线内已关闭；I-03 已按 `D-2026-11-20-01` 裁定不新造公共错误码、不发起契约变更，I-07 随 U-10 签关闭；U-04/U-06/U-12/U-13 已有实验或测试证据，但 U-12 跨时区人工复核与 U-13 之外的 `security-report.md` §7 残余风险仍未关闭。**整体 P1 对外仍不是验收结论**：2026-11-20 独立集成审查已在本机重跑并给出条件 READY，但不等于外部 READY、不写「P1 全部关闭」，生产/共享仍 BLOCK。

同步签字：`DECISIONS.md` `D-2026-11-03-16`；闸门状态见 [`../archive/2026-11-governance-summary.md`](../archive/2026-11-governance-summary.md)。
