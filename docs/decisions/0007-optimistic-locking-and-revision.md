# ADR-0007：以 `goals.revision` 为核心的乐观锁

- 状态：Accepted（实现已落地）
- 日期：2026-11-04
- 决策者：架构师

## 背景

目标下的阶段/任务/执行记录是聚合写入：确认方案、改任务状态、写执行记录都会改变"目标事实"。悲观锁（长事务 `FOR UPDATE`）会拉长事务、放大连接占用；纯前端版本号又不可信。需要一个后端强制、跨所有写路径一致的并发控制。

## 选项

1. **悲观锁**：所有写路径先锁 Goal 再操作。简单但事务变长，生成/统计读也被阻塞。
2. **行版本号 + 条件更新（乐观锁）**：读时带版本，写时 `WHERE revision = expected`，影响行数 0 即冲突。
3. **时间戳 last-write-wins**：实现简单，但会静默丢更新，不可接受。
4. **事件溯源/版本表**：审计最强，改造最大，超出本期。

## 决定

采用 **选项 2**，并叠加必要的短时行锁：

- `goals.revision` 是目标聚合的唯一版本号；所有正式写路径必须校验客户端 `sourceVersion` 并推进 `revision + 1`。
- 确认：`SELECT goal FOR UPDATE` 只用于短事务内的顺序化与校验，最终以 `UPDATE ... WHERE revision = source_version` 的影响行数作为成功判据（`services/confirm.py:394-402`）。
- 任务状态/执行记录：`PATCH /tasks/{taskId}` 先按 `Task → Goal` 固定顺序加锁，校验 `sourceVersion == goals.revision`，同事务推进版本并写 `GoalAudit`（`routes/tasks.py:232-239,292-310,334-428`）。
- 读到的 ORM 实例必须用 `.execution_options(populate_existing=True)` 刷新，避免 SQLAlchemy identity map 返回旧值导致锁命中过期数据（并发压测已实证）。
- 冲突统一返回 `409 SOURCE_VERSION_CONFLICT`，客户端刷新后重试；不得自动覆盖。

## 后果

- 正面：无长事务；所有写路径共享同一冲突语义；审计可追踪版本。
- 负面：客户端必须携带并更新 `sourceVersion`；同一目标高并发写会频繁 409（可接受，正确性优先）；版本号是聚合级，任务级并发会互相冲突（本期规模可接受）。
- 约束：新增任何写路径必须同时推进 `revision`，否则破坏不变量 I-06。

## 可撤销条件

若未来任务规模导致聚合级冲突不可接受，可改为"目标版本 + 任务版本"两级乐观锁，或按阶段分区版本；必须保留"确认同事务推进目标版本"的不变量。不得退回静默 last-write-wins。

## 参考

- [架构 §12.1 I-06](../architecture.md)
- `backend/app/services/confirm.py:394-402`、`backend/app/api/routes/tasks.py:232-239,292-310`
- 并发压测记录：跨目标并发、租约接管、连续失败回滚（`docs/testing/evidence/`）
