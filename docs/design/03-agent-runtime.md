# 03 智能体运行时详细设计

> 状态：**设计正文 v0.1（2026-11-03）；实现验证 PENDING**。
> 依据：ADR-0002（有界长请求、线程内短会话、不保证后台续跑）、ADR-0004（确认事务与幂等）、Contract v0.1 §3.2/§4/§5.1/§8、[`02-data-model.md`](02-data-model.md)、[`2026-11-03-u-parameters-finalization.md`](../decisions/2026-11-03-u-parameters-finalization.md)（U-04 60 秒租约、U-06 不确定结果）。
> 范围：生成尝试的运行态、执行者失效证据、取消与截止竞争、最终保存的来源闸门、确认执行者与事务终止证明、崩溃恢复。**不写新公共错误码**；不改 ADR 与契约。

## 1. 运行模型（不变的部分）

| 约束 | 内容 | 依据 |
| --- | --- | --- |
| 请求边界 | 生成在**同一次有界 HTTP 请求**内完成，不返回 `202 RUNNING` 后转后台；无 worker/队列/定时续跑 | ADR-0002、Contract §5 |
| 会话边界 | 模型异步等待期间**不持有**数据库会话或事务；数据库函数在线程池执行线程内创建、使用、关闭短会话 | ADR-0002 |
| 计时器分离 | 生成总截止（本机开发 120 秒，可配）与确认租约（60 秒，U-04）**不是同一计时器**；代理等待（150 秒）为第三套 | D-006、U-04 |
| 状态收敛 | 正常退出、状态查询、进程启动检查三处收敛；未到截止时间的 `RUNNING` 不因启动扫描被判失败 | ADR-0002、Contract §3.2 |
| 权限 | 只读工具从服务端认证上下文取用户；模型输出中实体 ID/状态/归属一律不可信 | Contract §2.2、ADR-0004 |

## 2. 生成尝试的状态与转移

值域固定为 `RUNNING / PENDING_REVIEW / FAILED / TIMED_OUT / CANCELLED`（D-004）。

| 起点 → 终点 | 条件 | 副作用 |
| --- | --- | --- |
| `RUNNING → PENDING_REVIEW` | 输出结构/业务预检查通过；未取消；未到 `deadline_at`；`goals.revision` 仍等于快照 `source_version` | 同一事务写 `proposals`（`PENDING_REVIEW`）与尝试终态；**正式业务不变** |
| `RUNNING → FAILED` | 模型/工具失败、输出无效、来源漂移、进程中断且未到截止 | 只写尝试终态与内部 `failure_code` |
| `RUNNING → TIMED_OUT` | `now() >= deadline_at` | 只写尝试终态；迟到输出**不得**再进入 `PENDING_REVIEW` |
| `RUNNING → CANCELLED` | 已有 `cancel_requested_at` 且取消意图**先于**任何成功保存生效 | 只写尝试终态 |
| 终态 → 任何 | **禁止** | 条件更新以 `status='RUNNING'` 为前提，终态行无法被覆盖 |

## 3. 执行者身份、epoch 与生成租约（U-05 设计；I-01）

### 3.1 身份

- `executor_owner`：进程启动时生成一个 UUID，进程生命周期内不变（部署边界为**单进程内多线程**，不跨机器）。
- `executor_epoch`：每个尝试从 1 开始；任何接管动作必须 `epoch+1`。所有写尝试的 SQL 都带 `AND executor_owner = :owner AND executor_epoch = :epoch`。
- 这是 **fencing token**：旧执行者即使仍存活，其写条件必然失败，不会覆盖新执行者的终态（I-01 的核心要求）。

### 3.2 租约

| 项 | 取值 | 说明 |
| --- | --- | --- |
| 生成租约初始值 | `lease_expires_at = started_at + min(30s, deadline_at - started_at)` | 覆盖"请求仍存活但短暂卡在模型/工具"的窗口；数值属**本机开发参数**，非 U-04 的确认租约 |
| 续租方式 | 只在存活的原请求内、每个检查点（工具返回后、模型返回后、保存前）执行一次条件更新 `lease_expires_at = now() + 30s`，条件带 owner+epoch；**不启后台心跳线程** | ADR-0002 的"不保证后台续跑" |
| 到期判定 | `lease_expires_at < now()` 且 `status='RUNNING'` | 只作为**扫描入口**，不单独作为判死结论 |

### 3.3 启动/查询收敛（不作为判死依据的新证据）

- 扫描目标：`status='RUNNING' AND lease_expires_at < now()`。
- 对每条：先尝试条件接管 `UPDATE ... SET executor_owner = :new_owner, executor_epoch = executor_epoch + 1, lease_expires_at = now() + 30s WHERE id = :id AND status='RUNNING' AND lease_expires_at < now()`。成功 → 说明原租约已失效且本进程接管。
- 接管后**不重跑生成**，只按截止时间收敛：`now() < deadline_at` 时写 `FAILED`（`failure_code='INTERRUPTED'`，内部值），到/过截止写 `TIMED_OUT`。
- **未到期的 `RUNNING` 保持原状**，允许原请求继续推进；启动扫描不得因"进程内注册表为空"判失败（I-01 明令）。
- 租约过期 + 成功接管是**充分**的生成侧判死证据：生成执行者不长期持有事务锁，无法用锁证明；用 epoch 保证迟到写入无效，用接管条件保证只有一个收敛者。

## 4. 取消与截止的竞争顺序（I-02）

### 4.1 取消请求

1. 校验尝试归属与 `status='RUNNING'`；否则 `404 RESOURCE_NOT_FOUND` / `409` 按契约。
2. 条件写入**取消意图**：`UPDATE planning_attempts SET cancel_requested_at = now() WHERE id=:id AND status='RUNNING' AND cancel_requested_at IS NULL`。
3. 返回 `202 + GenerationAttempt`；`status` 仍可能是 `RUNNING`（尽力取消，不承诺实时）。
4. 原请求在下一个检查点观察 `cancel_requested_at`；若已到达终态，取消请求无业务效果。

### 4.2 三方竞争（取消 / 截止 / 成功保存）

成功保存使用**单一条件更新**，原子判定三者：

```sql
UPDATE planning_attempts
SET status = 'PENDING_REVIEW', finished_at = now()
WHERE id = :attempt_id
  AND status = 'RUNNING'
  AND cancel_requested_at IS NULL
  AND now() < deadline_at
  AND executor_owner = :owner
  AND executor_epoch = :epoch
  AND EXISTS (SELECT 1 FROM goals WHERE id = :goal_id AND revision = :source_version);
-- 影响行数 = 1 才允许在同一事务内 INSERT proposals / UPDATE 方案
```

- 影响行数 0 → 按下列顺序**先**读取最新行再判定唯一终态：`cancel_requested_at` 非空 → `CANCELLED`；`now() >= deadline_at` → `TIMED_OUT`；`revision` 不符 → `FAILED`（内部 `SOURCE_VERSION_DRIFT`）；否则视为被其他执行者接管 → 放弃写入（不回写终态）。
- 终态写入同样带 `AND status='RUNNING'`，因此"取消先受理"与"成功先保存"只有一个能生效；迟到的模型输出不能把 `CANCELLED`/`TIMED_OUT` 改回 `PENDING_REVIEW`。
- 超时/取消后**不产生可确认方案**：`proposals` 只在成功分支的同一事务插入。

### 4.3 状态查询

`GET` 尝试时先执行收敛条件更新（截止/取消/已终止），再返回；不启动生成、不重放模型调用。相同 `clientRequestId` + 相同指纹返回原尝试；不同指纹 `409 GENERATION_REQUEST_CONFLICT`。

## 5. 最终保存的来源闸门（I-03 / U-07）

1. **一致快照**：生成开始时在短会话内读取 `goals.revision` 与阶段/任务，存 `source_version` 与 `source_snapshot`；没有长事务覆盖整个模型调用。
2. **保存前复核**：见 §4.2 的 `EXISTS(revision = :source_version)` 条件，与"写尝试终态 + 写方案"同一事务；条件不成立则整个事务回滚，尝试以 `FAILED` 收敛，**不产生 `proposals` 行**。
3. **U-07 的已验证行为**：来源漂移 ⇒ 尝试失败、无可确认方案、保留 Attempt 历史。
4. **公共错误表示未决**：Contract §5.2 未列生成来源漂移的专用码，`SOURCE_VERSION_DRIFT` 只是**内部 `failure_code`**；对外错误码映射保持 `PENDING_CONTRACT_CHANGE`，实现中不得新增公共码，也不得借用 `MODEL_FAILURE`/`TOOL_FAILURE`（语义不符）。本机开发的确定性规划路径在**同一短事务**内取快照并保存，漂移分支不可达；测试只验证库层条件与"无方案行"，不暴露未经批准的错误码。

## 6. 确认执行的运行模型与恢复（U-04 / U-06；I-04）

### 6.1 执行边界

- 确认是**同步短事务**，不调用模型、不跨请求等待。
- 登记行在独立短事务提交（见 02 §5.3），确认事务随后开始。
- 确认事务获取 **事务级 advisory lock**：`pg_try_advisory_xact_lock(hashtext('goalroute.confirm:' || proposal_id))`。锁随事务结束（提交或回滚、进程死亡）自动释放，这是 PostgreSQL 下可验证的 fencing 基元。
- 写入 `executor_backend_pid = pg_backend_pid()` 作为取证字段，不参与判定。
- 租约 60 秒、不续租、锁等待不超过租约（U-04）：`lock_timeout = '60s'`，条件更新不无限等待；取不到锁立即返回可重试状态。

### 6.2 成功路径

同一事务：来源/内容/归属/状态/期限/排期校验 → 写阶段/任务 → 写 `goal_audits` → `proposals.status='APPLIED'` → `goals.revision+1` → 确认执行记录 `SUCCEEDED`（含 `applied_entities`、`current_version`）。提交后**新短会话**回读 `FormalReadback` 并回填；回读失败仍为 `SUCCEEDED`，对外 `202 RESULT_PENDING_CHECK`。

### 6.3 不确定与恢复（U-06）

| 事实 | 判定 | 动作 |
| --- | --- | --- |
| 提交已成功且 `SUCCEEDED` 行存在 | 确定成功 | 只补回读；**绝不**重跑业务写入 |
| 租约未过期 | 原执行可能存活 | `202 INTERRUPTED_UNCERTAIN` + `Retry-After`，保持 |
| 租约过期 + `pg_try_advisory_xact_lock` 成功 + 无 `SUCCEEDED` 行 | 原事务已终止且无提交（事务锁随结束释放） | 收敛 `FAILED_ROLLED_BACK`，保存 `CONFIRMATION_INTERRUPTED` |
| 租约过期 + 取锁失败 | 原事务仍可能存活（长事务/连接未断） | 保持 `INTERRUPTED_UNCERTAIN`，**不标记回滚**、不重试写入 |

- "进程内注册表为空"与"租约到期"**都不单独构成**终止证明；只有 advisory lock 可获取 + 无成功行才算（I-04）。
- 恢复只由显式查询（`GET /confirmation`、同键 POST 重放）或进程启动检查触发，**不引入后台作业**；扫描表按 02 §5.5。
- 同一方案不同键在未决期间：新键登记后写 `BUSINESS_FAILED(409 CONFIRMATION_IN_PROGRESS)`（I-09），不阻塞后续重放查询。

## 7. 只读工具与模型输出校验

| 环节 | 规则 |
| --- | --- |
| 工具 | 只读；按服务端认证用户过滤；不允许接收客户端 `userId`；返回结构固定 |
| 输出结构 | Pydantic 校验；已有阶段/任务必须恰好一次 `KEEP/UPDATE`；已完成任务只能 `KEEP`；`DELETE` 一律拒绝 |
| 业务预检查 | 层级（Task + 一层 Subtask，U-01）、同 Goal/Stage、顺序、分钟非负、日期合法 |
| 失败分类 | 模型/工具/输出无效按 Contract §5.2 的 `502` 三码；遗漏实体为 `MODEL_OUTPUT_INVALID`；超时为 `504 GENERATION_TIMED_OUT` |
| 日志 | 不记录凭据、完整模型上下文、用户其他资源；只记 attemptId、阶段、耗时、错误分类 |

## 8. 进程与部署边界

- 生成执行者：单进程内多线程（`anyio` 线程池），owner 为进程级 UUID；多进程/多实例不在本期承诺，若将来启用，epoch+owner 条件写仍成立（需补验证）。
- 确认执行者：任意进程都可登记，靠 advisory lock 串行化；恢复可在任意进程执行。
- 不保证跨进程崩溃续跑生成；不引入 Celery/Redis/APScheduler（ADR-0001/0003、U-13）。

## 9. 验证清单（PENDING_VALIDATION，禁止写成通过）

| 编号 | 实验 | 通过判据 |
| --- | --- | --- |
| RT-01 | 同一 `clientRequestId` 同/异指纹 | 同指纹返回原尝试；异指纹 `409 GENERATION_REQUEST_CONFLICT` |
| RT-02 | 取消与成功保存并发 | 只有一个终态；取消先受理则无 `proposals` 行 |
| RT-03 | 截止与迟到输出 | 到截止为 `TIMED_OUT`，迟到输出不改终态 |
| RT-04 | 保存前改 `goals.revision` | 条件更新失败、尝试 `FAILED`、无 `proposals` 行（错误码不暴露） |
| RT-05 | 执行者 epoch 接管 | 旧 owner/epoch 的写入影响 0 行；新执行者唯一收敛 |
| CF-01 | 同键同内容并发重放 | 最多一次业务写入；同 `confirmationId`、`replayed=true` |
| CF-02 | 同键异内容 | `409 IDEMPOTENCY_KEY_REUSED`，原记录不变 |
| CF-03 | 不同键并发同一方案 | 一个 `SUCCEEDED`，其余 `409 CONFIRMATION_IN_PROGRESS` 或 `PROPOSAL_ALREADY_APPLIED` |
| CF-04 | 确认事务内 kill 后端连接 | 结果 `INTERRUPTED_UNCERTAIN`；锁可获取且无成功行后收敛 `FAILED_ROLLED_BACK`；无部分业务提交 |
| CF-05 | 提交后响应丢失 | 同键查询找到唯一 `SUCCEEDED`，回读恢复，不二次写入 |
| CF-06 | 长事务占锁超过 60 秒 | 不接管、不标记回滚；保持不确定态并给 `Retry-After` |
| CF-07 | `savedError.message` 重放 | 同键返回完全相同的已存消息；不含敏感信息 |

真实 PostgreSQL 实验尚未执行；执行记录须写进 PR/测试报告，不得以 Mock 或单元测试替代。

## 10. 与契约/决策不一致时的处理

- 需要新增公共状态或错误码（如生成来源漂移的对外表示）→ **先提契约变更申请**，由用户裁定；本稿不预填。
- 若实验证伪 60 秒租约或 advisory-lock 方案 → 按 `2026-11-03-u-parameters-finalization.md` §6 新增决策记录，另开 PR 调整实现，不改写历史结论。
