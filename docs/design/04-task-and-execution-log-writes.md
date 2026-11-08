# 任务状态与执行记录写入：契约缺口与草案

> 状态：**草案（未冻结）**。日期：2026-11-03。提出角色：后端（设计）。
> 结论先行：用户指令里提到的 `docs/design/04-api-contract.md` **在仓库中不存在**；当前仓库的冻结契约载体是 `docs/design/api-skeleton.md`（§5 路径与边界、§13 实现记录）与 `docs/design/01-proposal-and-apply-contract.md`。
> 本文件只做**缺口说明与建议草案**，不注册路由、不写业务代码、不新增错误码、不改变任何 BLOCK 状态。`main` 合并事实优先于本文件。

## 1. 缺口事实（引用原文）

| 出处 | 原文要点 |
| --- | --- |
| `api-skeleton.md` §5.2.1 任务只读 | 「本轮不包含任务创建、更新或重开。」 |
| `api-skeleton.md` §5.2.3 | 「不设单独的子任务资源。本轮不注册 `POST/PATCH` 阶段或任务。」 |
| `api-skeleton.md` §5.2.3 执行记录 | 「**R4 的执行记录写入不在本 §5.2 轮次**；创建或纠错若要同事务推进 `goals.revision` 并记语义审计，在解 BLOCK 前保持关闭。」 |
| `api-skeleton.md` §5.2.5 末段 | 「本节的「不注册」同样覆盖：执行记录写入、阶段或任务写入、用户显式重开……」 |
| `api-skeleton.md` §5.2.4 | 「除已批显式重开以外的完整任务状态转换矩阵」为 **待裁定**（U-03 其余）；「目标状态是否存在及其枚举」为 **待裁定**（U-10）。 |
| `api-skeleton.md` §13 | 「未做 `PATCH/PUT` 目标、阶段与任务写入、执行记录写入。」 |
| `02-data-model.md` §3.6 | 执行记录本期「**只增不改不删**」；U-10 未裁定纠错范围。 |
| `02-data-model.md` §5.1 | 执行记录创建、任务直接编辑都列入「必须推进 `revision` 并同事务写 `goal_audits`」的路径，但状态为「未注册路由」。 |

数据库侧其实已具备落库条件：`0002_business_schema` 已建 `execution_logs` 与 `goal_audits`，后者 `operation` 的 CHECK 已含 `CREATE/UPDATE/REOPEN/LOG`、`entity_type` 已含 `EXECUTION_LOG`。缺的不是表，而是**契约层的路径、请求/响应形状、状态转换矩阵与幂等口径**。

## 2. 为什么现在不能直接写代码

1. **路径未获准注册**：§5.2.5 明确「不注册」覆盖任务写入与执行记录写入；擅自注册等于绕开契约。
2. **状态转换矩阵未裁定（U-03 其余）**：四态集合（`TODO/IN_PROGRESS/BLOCKED/COMPLETED`）已批，但「哪些迁移被允许、是否允许 `COMPLETED → TODO` 之外的跳转、`BLOCKED` 的进出条件」未定。仅「显式重开已完成任务」获批，且其路由仍未注册。
3. **同事务闸门未验收**：`goals.revision+1` + `goal_audits` 语义审计必须在同一事务（D-001 / I-07）。这条已有实现范式（Confirm Apply），但未按任务/执行记录路径验证过。
4. **U-10 未裁定**：执行记录纠错（改/删）范围未定；`02-data-model.md` §3.6 已按「只增不改不删」落库，若未来开放纠错需另案。

## 3. 建议草案（供裁定，不是冻结契约）

### 3.1 任务状态

`PATCH /api/v1/tasks/{taskId}`

请求体（建议）：

```json
{ "status": "IN_PROGRESS", "sourceVersion": "sv-3" }
```

- `status` 只允许 §5.2.2 已批四态；`REOPEN`（`COMPLETED → TODO`）单列，需 U-03 裁定后才进同一路径或独立路径。
- `sourceVersion` 复用目标详情返回的不透明令牌；服务端按 `goals.revision` 条件更新，客户端不解析令牌内容。
- 响应 `200 { task, sourceVersion }`（`sourceVersion` 为推进后的新值）。
- 同事务：条件更新 `tasks.status`/`completed_at` → 写 `goal_audits`（`entity_type='TASK'`、`operation='UPDATE'`）→ `goals.revision+1`（§5.1）。
- 冲突：来源令牌不匹配时 `409`。**错误码名称未冻结**，需要先裁定（见 §4 DEC-05），不得在实现里自造。

### 3.2 执行记录

`POST /api/v1/tasks/{taskId}/execution-logs`

请求体（建议，对齐 `02-data-model.md` §3.6）：

```json
{ "actualMinutes": 45, "content": "完成第 1 章练习", "blockedReason": null, "recordedAt": "2026-11-03T20:00:00Z" }
```

- `actualMinutes` 非负整数，`0` 表示已知为零（U-03 已批口径）。
- `content` 必填 ≤ 2000；`blockedReason` 可空 ≤ 1000。
- `recordedAt` 与 `created_at` 区分：`created_at` 由服务端生成；`recordedAt` 是否接受客户端时间、以及允许的时钟偏移窗口，**待裁定**（见 DEC-04）。
- 响应 `201 { log, sourceVersion }`。
- 同事务：`execution_logs` 插入 → `goal_audits`（`entity_type='EXECUTION_LOG'`、`operation='LOG'`）→ `goals.revision+1`（§5.1）。
- 幂等：是否要求 `Idempotency-Key`（与 Confirm 一致）**待裁定**（DEC-06）。若要求，复用 `ADR-0004` 的键作用域，不新建机制。

### 3.3 只读补齐（当前实现也缺）

契约 §5.2.3 已写「至少提供 `GET /api/v1/tasks/{taskId}/execution-logs`」，但本机实现（§13）只做了目标与阶段/任务读取，**没有**该只读路由，前端 api 模式因此把执行记录显示为「未对接」。

建议同轮补上（只读、不改任何 BLOCK）：

- `GET /api/v1/tasks/{taskId}/execution-logs`：返回 `{items:[{logId,taskId,goalId,actualMinutes,content,blockedReason,recordedAt}]}`，分页参数沿用现有列表约定。
- 可选 `GET /api/v1/goals/{goalId}/execution-logs`（同一用户、同一目标）。跨账号与不存在仍统一 `404 RESOURCE_NOT_FOUND`。

## 4. 需要裁定的决策点

| ID | 事项 | 建议默认 | 影响 |
| --- | --- | --- | --- |
| DEC-01 | U-03 状态转换矩阵 | 仅允许 `TODO ↔ IN_PROGRESS`、任一非完成态 → `BLOCKED`、`IN_PROGRESS → COMPLETED`；`COMPLETED` 只能经显式重开 | 不裁定则 PATCH 无法定校验规则 |
| DEC-02 | 每次状态变更是否 `revision+1` | 是（与 §5.1 清单一致） | 影响并发冲突频率与前端刷新 |
| DEC-03 | `REOPEN` 走同一 `PATCH` 还是独立路径 | 同一 `PATCH`，`status='TODO'` + 校验「当前为 COMPLETED」 | 影响审计 `operation` 取值 |
| DEC-04 | `recordedAt` 是否由客户端提供 | 接受，允许 ±5 分钟时钟偏移，越界 `422` | 影响离线补记与防伪造 |
| DEC-05 | 来源冲突错误码名称 | 复用既有 `409` + 需审批的新名称 | 新增码需走契约变更审批 |
| DEC-06 | 执行记录写入是否要求 `Idempotency-Key` | 要求（防重复提交） | 影响前端重试逻辑 |
| DEC-07 | U-10 纠错（改/删执行记录） | 维持不开放 | `02-data-model.md` §3.6 已按只增不改不删落库 |

## 5. 影响面（裁定后实施时需要动的）

- 后端：`api/routes/tasks.py`、`api/routes/execution_logs.py`（契约 §2 已预留文件位置，当前未创建）；服务层事务模板复用 Confirm Apply 的「条件更新 + 审计 + 回读」写法；测试需覆盖并发、冲突、幂等与负例。
- 迁移：**预计无需新迁移**（`execution_logs`、`goal_audits` 已在 `0002_business_schema`）。若 DEC-04 需要新的时钟窗口列或索引，再单开迁移。
- 前端：`GR-T-039` 中「任务状态只读」「执行记录未对接」的标注需移除；mock 模式行为不变。
- 台账：新增任务行，闸门引用 BLOCK-04（完整业务联调）。

## 6. 本文件不改变的结论

- 生产与共享环境仍 BLOCK；本机开发仍按 `D-2026-11-03-10`。
- 不注册路由、不写代码、不新增冻结错误码、不改 U-03/U-10 的「待裁定」表述。
- 若 §4 任一决策点未裁定，对应路径保持不实现。

## 7. 2026-11-04 后续（不回溯改写上文）

- U-10 已由用户代决并落档：`D-2026-11-04-10`。纠错范围＝仅本人、创建后 24 小时内（`EXECUTION_LOG_EDIT_WINDOW_HOURS`，默认 24）、仅 `actualMinutes` 与备注（`content`）；越界 `422`（`EDIT_WINDOW_EXPIRED` / `NO_CHANGE`），成功写入 `goal_audits UPDATE` 并推进 `goals.revision`。
- 路由已注册为 `PATCH /api/v1/tasks/{taskId}/execution-logs/{logId}`；§4 的 DEC-07「维持不开放」在 2026-11-03 的缺口阶段成立，现在以本条与 `DECISIONS.md` 为准。
- 删除执行记录仍未开放；上文「只增不改不删」中的「不改」已被本条收窄为「限窗限字段的更正」。

## 8. 2026-11-04 字段级任务编辑（D-2026-11-04-36，已实施）

`PATCH /api/v1/tasks/{taskId}` 在状态写入之外扩展为**部分更新**；`status` 变为可选。

### 8.1 字段级规则

| 字段 | 类型 | 可清空 | 约束 | 落库 |
| --- | --- | --- | --- | --- |
| `sourceVersion` | string | 否 | 必填；不匹配 `409 SOURCE_VERSION_CONFLICT` | 仅用于乐观锁 |
| `status` | string | 否 | 四态之一；非法值 `422 INVALID_STATUS`；同态/非法迁移 `422 ILLEGAL_STATUS_TRANSITION` | `tasks.status`（完成态写 `completed_at`） |
| `title` | string | 否 | 1–200 字符；去首尾空白后不得为空（纯空白 `422 INVALID_VALUE`）；超长 `422` | `tasks.title` |
| `dueDate` | date | 是（显式 `null`） | ISO 日期；服务端不做“不得早于今天”的业务限制 | `tasks.due_date` |
| `priority` | string | 否 | 1–32 字符；显式 `null` → `422 INVALID_VALUE` | `tasks.priority` |
| `plannedMinutes` | int | 否 | ≥ 0；显式 `null` → `422 INVALID_VALUE` | `tasks.planned_minutes` |
| `completionCriteria` | string | 否 | 1–2000 字符；显式 `null` → `422 INVALID_VALUE` | `tasks.completion_criteria` |

- 请求体至少包含一个可变字段；否则 `422 NO_CHANGE`。
- 仅提供字段且值全部与库内相同 → `422 NO_CHANGE`（不写审计、不推进版本）。
- 允许状态与字段同请求更新；状态校验先于字段写入，任一失败整单回滚。
- 同事务：`tasks` 更新 → `goal_audits`（`entity_type='TASK'`，`operation` 为 `UPDATE`；若本次把 `COMPLETED` 改为 `TODO` 则 `REOPEN`）→ `goals.revision+1`。审计快照含 `title`、`status`、`completedAt`、`dueDate`、`priority`、`plannedMinutes`、`completionCriteria` 七键。
- 前端只提交与当前值不同的字段；`sourceVersion` 仍取目标详情返回的 `sv-N`，成功后整页刷新，不做本地乐观覆盖。

### 8.2 与既有决策的关系

- 状态转换矩阵沿用 `DEC-01`（`D-2026-11-03-13`），本文件 §3.1 的路径/响应形状不变，只是字段集合扩大。
- 2026-11-08 按用户指令把 `title` 加入同一路径（1–200 字符，去首尾空白后不得为空）；其余约束、错误码与审计语义不变（`D-2026-11-08-01`）。
- 执行记录路径（`POST`/`PATCH .../execution-logs`）不受影响；R4 的更正窗口仍是 `D-2026-11-04-10`。
- 不新增错误码：非法值统一走既有 `422 INVALID_REQUEST` + `details.violations[]`（`INVALID_VALUE` / `NO_CHANGE` / `INVALID_STATUS` / `ILLEGAL_STATUS_TRANSITION`），冲突沿用 `SOURCE_VERSION_CONFLICT`。
- 前端入口：阶段任务页「编辑」弹窗（antd 6 原生组件，不引入 `pro-components`）；mock 模式同样按字段级更新，并在页面上标注为演示数据。
