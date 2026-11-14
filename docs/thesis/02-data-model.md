# 系统设计：数据模型

> 素材草稿，待校方模板校准。事实来源：`backend/app/models/entities.py`、`backend/alembic/versions/`、`docs/design/02-data-model.md`、真实库约束测试。

## 1. 实体总览

`head` 迁移后共 **16 张表**（含 `alembic_version`），业务表 15 张（2026-11-14 取数）：

| 表 | 作用 | 关键约束 |
| --- | --- | --- |
| `users` | 账号 | 邮箱/用户名唯一（以迁移为准） |
| `auth_sessions` | 会话 | 会话令牌与 CSRF 绑定（U-13） |
| `goals` | 目标 | `revision` 版本号；状态与完成条件 |
| `stages` | 阶段 | 属于目标，阶段序号/顺序唯一 |
| `tasks` | 任务 | 属于目标与阶段；父任务同阶段；状态机受控 |
| `execution_logs` | 执行记录 | 追加为主；`idempotency_key` + `request_fingerprint` + `source_version`（迁移 `0004`）；仅本人 24 小时内可更正分钟数与备注（U-10） |
| `planning_attempts` | 生成尝试 | `client_request_id` 幂等；记录 provider 摘要 |
| `proposals` | 待审方案 | `status`（`PENDING_REVIEW`/`APPLIED`/`REJECTED`）；`source_version`、`proposal_revision`；命令与差异快照 |
| `confirmation_executions` | 确认执行 | 幂等键作用域；结果状态（`APPLIED`/`INTERRUPTED_UNCERTAIN`/`FAILED_ROLLED_BACK`）；租约与时间戳 |
| `goal_audits` | 目标审计 | 状态变更与 `REOPEN` 操作留痕 |
| `planning_traces` | 生成轨迹 | 迁移 `0005`；按 `attempt_id` + `sequence` 记录步骤，状态 `OK`/`FALLBACK`/`FAILED` |
| `agent_sessions` | 智能体会话 | 迁移 `0006`；本人归属，状态 `ACTIVE`/`CLOSED` |
| `agent_messages` | 会话消息 | 迁移 `0006`；`(session_id, sequence)` 唯一，角色受 CHECK 约束，`0007` 增加消息幂等列 |
| `model_settings` | 模型配置（单行） | 迁移 `0008`；provider / Base URL / 模型名 / 超时 + `api_key_ciphertext` / `api_key_last4`，密钥只写不读 |
| `model_settings_audits` | 配置变更审计 | 迁移 `0009`；append-only，只记动作（`set` / `cleared`）与字段，不含密钥明文 |

## 2. 关键不变量

1. **跨目标隔离**：阶段/任务/执行记录不得跨目标引用；由数据库约束与负例测试保证（`tests/db/test_schema_constraints.py`）。
2. **父任务同阶段**：父任务必须属于同一阶段；跨阶段父任务被真实 PostgreSQL 拒绝。
3. **提案终态不可变**：`APPLIED` / `REJECTED` 为终态；拒绝后不可确认，确认后不可编辑或拒绝。
4. **确认幂等**：同一 `Idempotency-Key` 同体返回原结果（`replayed=true`）；同键异体 `409 IDEMPOTENCY_KEY_REUSED`。
5. **版本锚定**：确认时 `sourceVersion` 必须等于目标当前 `revision`，否则 `409 SOURCE_VERSION_CONFLICT`。
6. **审计可追溯**：每次任务状态变更在同一事务内 `goals.revision+1` 并写 `goal_audits`（`D-2026-11-03-13` DEC-02）；执行记录更正同样推进版本并写 `EXECUTION_LOG/UPDATE` 审计（`D-2026-11-04-10`）。

## 3. 迁移序列（已实证）

| 修订 | 内容 | 证据 |
| --- | --- | --- |
| `0001_baseline` | 基线（仅 `alembic_version`） | scratch 库降级到 `0001` 后仅剩 `alembic_version` |
| `0002_business_schema` | 业务表与约束 | `test_schema_constraints.py` 在真实 PostgreSQL 拒绝非法跨目标/跨阶段引用 |
| `0003_goal_completion_criteria` | 目标完成条件 | `alembic current` 逐级正确 |
| `0004_execution_log_idempotency` | 执行记录三个可空列 + 部分唯一索引 | 升降级 `head → 0003 → 0002 → 0001 → head` 通过 |
| `0005_planning_trace` | 新增 `planning_traces`，记录生成步骤与耗时 | 空库 `upgrade head` 通过 |
| `0006_agent_sessions` | 新增 `agent_sessions` / `agent_messages` | 会话与消息的归属、序号唯一与状态 CHECK |
| `0007_agent_message_idempotency` | 消息幂等列 | CI 在空库 `upgrade head` 后 `alembic current` 为 `0007` |
| `0008_model_settings` | 新增 `model_settings` 单行表（provider、Base URL、模型名、密钥密文与末四位、超时） | 空库 `upgrade head` 通过；页面保存后下一次生成读到新值 |
| `0009_model_settings_audit` | 新增 `model_settings_audits`（append-only 变更审计） | CI 空库 `upgrade head` 后 `alembic current` 为 `0009_model_settings_audit` |

真实输出：scratch 空库 `upgrade head` 成功；逐级降级/升级后版本正确；当前 `head` 为 `0009`，共 16 张表（业务表 15 张；2026-11-15 CI run `43623828202` 的 `alembic current` 仍为 `0009_model_settings_audit (head)`，表数不变）；开发库 `pg_dump -Fc` 2026-11-04 校对时（当时 `head` 为 `0004`、业务表 11 张）实测 `52974` bytes（归档体积随数据量变化，早期演练记录为 `115112` / `67691` bytes；备份在工作区外，不删卷）。

## 4. 幂等与恢复的数据设计

- `planning_attempts.client_request_id`：生成侧幂等，重放返回原提案，冲突返回 `409`。
- `confirmation_executions`：确认侧幂等 + 执行结果；异常中断可判定为 `INTERRUPTED_UNCERTAIN`，由重试路径收敛。
- `execution_logs`：追加侧幂等；更正只允许本人、创建后 24 小时内（`EXECUTION_LOG_EDIT_WINDOW_HOURS` 可配）、只改 `actual_minutes` 与 `content`，每次更正推进 `goals.revision` 并写审计；其余情形 `404`/`422`（`D-2026-11-04-10`）。
- 租约字段：60 s，不续租；超时后视为可重新获取，避免永久占用。

## 5. 未完成 / 待定

- U-09：提案与执行记录的保留期、过期清理策略（当前**无物理删除**，过期仅表现为读取仍可、确认冲突）。
- 生产库迁移预演、备份/回滚演练（缺目标环境）。
- 大表锁影响与迁移耗时评估。
- 可观测性数据不进业务库：日志与错误缓冲只在内存/标准输出（`D-2026-11-04-13`），因此审计与运行日志是两套口径。
