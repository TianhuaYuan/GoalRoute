# ADR-0006：确认应用的幂等、租约与终态守卫

- 状态：Accepted（实现已落地；补充 ADR-0004 的实现细节，不取代其契约）
- 日期：2026-11-04
- 决策者：架构师（依 `D-2026-11-03-16` 与既有确认契约）

## 背景

确认应用会写入阶段/任务、推进 `goals.revision`、写审计并改变方案状态。网络重试、双击、并发标签页都可能重复提交；进程崩溃也可能留下"处理中"记录。仅靠前端禁用按钮或"先查后写"不足以防止重复应用。

## 选项

1. **无幂等**：每次确认都执行，靠乐观锁挡住第二次。问题：第二次会得到模糊的 409，无法区分"同请求重试"与"新请求"；崩溃后无法恢复。
2. **Redis 分布式锁 + 幂等键**：跨进程简单，但引入额外单点，锁与业务事务不在同一存储，崩溃语义复杂；A 档还要多一个组件。
3. **数据库幂等登记 + 事务级 advisory lock + 条件更新**：与业务同库，崩溃可恢复，单机足够；多实例时 PostgreSQL advisory lock 仍有效（但本期不做多实例）。
4. **只靠唯一约束**：能防重复插入，但不能表达处理中/失败/成功状态，也无法支持重放。

## 决定

采用 **选项 3**，具体为：

- `confirmation_executions` 以 `(user_id, proposal_id, operation, idempotency_key)` 为唯一作用域；首次请求插入 `PROCESSING`，租约 `lease_expires_at = now + 60s`。
- 同键再次请求先比对 `request_fingerprint`（方案版本 + 来源版本 + 规范化命令内容）：
  - 指纹相同 → 重放：返回既有终态；仍在处理中且租约未过期 → `409 CONFIRMATION_IN_PROGRESS`；租约过期 → 接管并重新执行。
  - 指纹不同 → `409 IDEMPOTENCY_KEY_REUSED`（同键不同内容不得当成重试）。
- 真正执行业务时开启单事务：`pg_try_advisory_xact_lock('goalroute.confirm:'||proposal_id)` → `SELECT proposal FOR UPDATE` → 终态守卫（`APPLIED` 或非 `PENDING_REVIEW` 一律 409）→ 内容/版本校验 → `SELECT goal FOR UPDATE` → 执行命令 → `WHERE revision = source_version` 条件更新且影响行数必须为 1 → 方案 `APPLIED`、执行记录 `SUCCEEDED` → 同事务提交。
- 业务失败：回滚业务事务，另开**短事务**写 `BUSINESS_FAILED` / `FAILED_ROLLED_BACK`；失败记录不属于业务一致性范围。
- 提交后用**新短会话**回读正式数据；回读失败返回 `202 RESULT_PENDING_CHECK`，不得报"已回滚"。

## 后果

- 正面：重复点击/网络重试/崩溃恢复都有确定语义；同一方案最多一次有效变更；审计与业务同生共死。
- 负面：多一次幂等表写入；租约 60 秒不续租，生成/执行超过 60 秒的极端情况需要接管逻辑；`PROCESSING` 残留需要恢复扫描（当前在读路径触发）。
- 约束：幂等键由客户端生成并在重试时保持不变；前端不得裁剪命令字段，否则指纹不一致触发 `409 CONFIRMATION_CONTENT_MISMATCH`。

## 可撤销条件

若未来引入跨实例消息队列并改由 worker 执行确认，且能证明队列提供"恰好一次"语义，可将 advisory lock + 租约替换为队列消费确认；在此之前不得移除数据库幂等登记。若确认执行时间稳定超过租约，必须先改为可续租或延长租约，再上线。

## 参考

- `backend/app/services/confirm.py:105-137,300-439,442-461,642-704`
- [ADR-0004](0004-persisted-proposals-and-confirmation.md)、[ADR-0005](0005-source-of-truth-and-readback.md)
- [架构 §11.3、§12.1](../architecture.md)
