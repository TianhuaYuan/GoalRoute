# 01 规划建议 Diff DTO 与确认应用 API 契约（草案）

> 状态：**Contract v0.1，已冻结**（2026-10-24）。项目负责人基于全文冻结审查报告 `docs/archive/2026-10-24-contract-v0.1-freeze-review.md` 裁定冻结，并声明以本文本为上一轮契约审查（AR-001～AR-009，报告未归档）的关闭依据；冻结时采纳该报告 FR-003～FR-007 编辑修订。文中【建议】标记的字段、路径、状态码与差异表示自本版本起生效为契约内容；表结构仍以数据库详细设计为准。日期：2026-10-24。角色：Senior Backend Architect / Detailed Design Agent。
>
> 范围：R5、R6、R7，关联 R1、R3、R4、R8、R10、R11、R12。只规定跨前后端的数据与行为契约，不建表、不实现代码、不修改总体架构。

## 1. 依据与决策边界

- **【已批准】** `docs/decisions/0001`–`0005`：模型与正式写入隔离；生成尝试和持久待审方案分离；确认键按认证用户、方案、确认操作限定作用域并绑定完整请求内容；同一方案最多一次有效应用；来源检查、业务写入、审计、确认结果同一 MySQL 事务；提交后用新短会话从主库回读；各正式视图同源。
- **【需求基线】** `docs/requirements.md` R5–R7：方案可编辑、可预览；展示新增、保留、修改和关键字段差异；重排保留已完成任务与执行记录；失败和未确认不改正式业务数据。
- **【本稿建议】** 下文的字段名、资源路径、HTTP 状态码、差异表示、修订令牌和恢复查询形状。审查通过后才成为详细设计契约。
- **【待验证】** 真实 MySQL 并发与回滚、真实模型/工具调用、长 HTTP 请求与取消、进程异常终止、提交后新会话回读。

`docs/architecture.md` 自身仍标记为“基线候选稿，待项目负责人最终确认”。本稿遵循其中已接受的 ADR 约束；项目负责人所说“总体架构已完成”是否同时完成该文件的最终确认，需在审查时统一文档状态。本稿不改动该文件。

## 2. 核心不变量

1. `Proposal`、生成尝试和审计过程记录可以持久化，但它们不是正式目标、阶段、任务、执行记录。未确认的差异不进入进度、列表、看板、日历、提醒或统计。
2. 只有确认应用用例能将方案操作写入正式业务数据。模型适配层与只读工具无正式业务写入能力；模型提供的实体 ID、状态及文本全部视为不可信输入。
3. 确认事务按认证用户重读最终方案与最新正式事实，检查来源版本、归属、状态、期限、每周可投入时间及排期/方案有效性，然后一次性写正式变更、语义化审计和确认结果。任一事务内错误均回滚，原正式数据不变。
4. 同一方案仅能成功应用一次；同一确认键同内容重放不再写入；不同键竞争也不能产生第二次业务效果。
5. 原型期所有已完成任务在方案中只能是 `KEEP`；`UPDATE` / `DELETE` 均由服务端以 `422 INVALID_PROPOSAL` 拒绝，确认时再次检查。原执行记录不因重新规划被覆盖或删除。后端不得把客户端传入的 `before` 或模型生成的归属信息作为权限或当前状态依据。
6. 提交后的成功数据来自主 MySQL 的新短会话回读；服务端对实际写入、审计、已完成任务及原执行记录保护和当前正式事实作内部完整核对，`FormalReadback` 对客户端返回该目标范围内**全部**阶段与任务的正式摘要。前端仍重新请求各正式视图。回读失败表示“结果待核对”，不能报告回滚，也不能把建议当成正式结果展示。

## 3. DTO 约定

### 3.1 通用约定【建议】

| 项 | 契约 |
| --- | --- |
| JSON 名称 | `camelCase`；枚举用大写下划线。未知字段在写入请求中拒绝，避免静默丢失用户编辑。 |
| 标识 | `goalId`、`proposalId`、`attemptId`、`confirmationId`、实体 ID 为服务端生成的不透明字符串；客户端不能用它们证明归属。 |
| 日期 | 示例以 `YYYY-MM-DD` 的 `dueDate` 表示任务日历期限；时间戳示例采用带偏移的 RFC 3339。日期边界与用户时区仍待数据模型评审，不能仅凭示例定业务规则。 |
| 版本 | `sourceVersion` 是服务端给出的不透明令牌；`proposalRevision` 是待审方案每次成功编辑后递增的整数。客户端只比较或回传，不解析令牌。 |
| 错误 | 统一 `{ "error": { "code", "message", "details?", "requestId?" } }`；`message` 可展示，`code` 供前端分支处理，`details` 不泄露其他用户的数据或模型原始上下文。 |

### 3.2 生成尝试 `GenerationAttempt`【已批准的分离边界；字段为建议】

| 字段 | 类型 | 含义 |
| --- | --- | --- |
| `attemptId`, `goalId` | string | 服务端标识；读取时校验当前用户对目标及尝试的归属。 |
| `clientRequestId` | UUID string | 客户端生成；在“认证用户 + 目标 + 生成操作”作用域内去重。 |
| `mode` | `INITIAL` \| `ADJUSTMENT` | 初始规划或动态调整；具体可触发条件依 PRD。 |
| `status` | `RUNNING` \| `PENDING_REVIEW` \| `FAILED` \| `TIMED_OUT` \| `CANCELLED` | 生成过程状态，不等于方案审批状态。`PENDING_REVIEW` 必有 `proposalId`。 |
| `proposalId` | string \| null | 仅在校验后的方案已持久化时提供。 |
| `startedAt`, `deadlineAt`, `finishedAt` | timestamp / nullable | 过程追溯与超时收敛。截止时长由配置决定，120 秒仅为 ADR-0002 待验证起点。 |
| `failure` | `{code,message}` \| null | 可展示的模型、工具、校验或中断分类；不含凭据或完整模型上下文。 |

生成输入指纹包含 `mode`、目标 ID、用户意图及该请求的其他规范化输入。相同 `clientRequestId` + 相同指纹返回原尝试，不再调用模型；不同指纹返回 `GENERATION_REQUEST_CONFLICT`。断线后按此 ID 查询，不自动重开新尝试。失败、超时、取消后，用户以新 ID 发起新尝试。取消仅适用于 `RUNNING`，先持久化取消意图，再尽力中止；终态输出不能反向进入待审。`RUNNING` 仅表示原有界请求的处理仍可能存活，并非新后台任务。原请求退出时写终态；状态查询按截止时间收敛，进程启动检查异常遗留状态，未到截止时间的中断尝试标为 `FAILED` 或到期后 `TIMED_OUT`，不自动续跑【ADR-0002】。

### 3.3 待审方案 `Proposal`【建议】

```ts
type ProposalStatus = 'PENDING_REVIEW' | 'APPLIED' | 'REJECTED';

interface Proposal {
  proposalId: string;
  attemptId: string;
  goalId: string;
  mode: 'INITIAL' | 'ADJUSTMENT';
  status: ProposalStatus;
  proposalRevision: number;
  sourceVersion: string;
  sourceCapturedAt: string;
  summary: string | null;           // 说明文字，不作为写入命令
  diffs: ProposalDiff[];            // 服务端依据来源快照和最终编辑命令计算
  isStale: boolean;                 // 查询时与当前来源比较所得提示
  createdAt: string;
  updatedAt: string;
  confirmation: ConfirmationSummary | null;
}

interface FormalReadback {
  goalId: string;
  stages: Array<{stageId: string; title: string; order: number}>;
  tasks: Array<{
    taskId: string; title: string; stageRef: string; parentTaskRef: string | null;
    status: string; dueDate: string | null; priority: string;
    plannedMinutes: number; completionCriteria: string;
  }>;
}

type ConfirmationExecutionStatus =
  | 'PROCESSING' | 'SUCCEEDED' | 'BUSINESS_FAILED'
  | 'FAILED_ROLLED_BACK' | 'INTERRUPTED_UNCERTAIN';

interface ConfirmationSummary {
  confirmationId: string;
  status: 'APPLIED' | 'RESULT_PENDING_CHECK';
}

interface ConfirmationResult {
  confirmationId: string;
  proposalId: string;
  status: 'PROCESSING' | 'APPLIED' | 'RESULT_PENDING_CHECK'
    | 'BUSINESS_FAILED' | 'FAILED_ROLLED_BACK' | 'INTERRUPTED_UNCERTAIN';
  replayed: boolean;
  appliedAt?: string | null;
  sourceVersion?: string;
  currentVersion?: string | null;
  appliedEntities?: Array<{
    entityType: 'STAGE' | 'TASK';
    operation: 'CREATE' | 'UPDATE';
    targetId: string;
    localRef?: string;
  }>;
  savedError?: {code: string; message: string; details?: unknown};
  readback: FormalReadback | null;
  retryAfterSeconds?: number;
}
```

`ConfirmationExecutionStatus` 是持久幂等执行记录的状态，区别于用户可见的 `ConfirmationResult.status`。`SUCCEEDED` 表示确认事务已提交，即使回读仍待核对；`BUSINESS_FAILED` 保存业务校验/冲突结果；`FAILED_ROLLED_BACK` 表示技术失败且回滚已证实；`INTERRUPTED_UNCERTAIN` 表示异常中断后提交结论尚未核实。`ConfirmationResult` 中 `APPLIED` 必含 `appliedAt`、`sourceVersion`、`currentVersion`、`appliedEntities` 和非空 `readback`；`RESULT_PENDING_CHECK` 的 `readback=null`；`BUSINESS_FAILED` / `FAILED_ROLLED_BACK` 必含 `savedError` 且 `readback=null`。`Proposal.confirmation` 仅引用已提交成功的确认；处理中和失败执行按幂等键查询。

`Proposal` 保存生成时的授权来源快照或足以复算差异的来源信息，以及经结构校验的编辑命令；正式业务实体仍只有原有目标、阶段、任务和执行记录。`isStale` 是查询提示，不代替确认事务内的来源检查；即使页面显示 `false`，确认时也可能发生并发修改。`REJECTED` 和 `APPLIED` 不再接受新的编辑或确认；同键同内容查询/重放既有确认不属于新确认。过期不需要额外持久状态：来源不符时仍可读取原差异，但确认返回冲突；是否增加过期终态留待数据模型评审。

### 3.4 编辑命令与展示 Diff【建议】

编辑采用**完整替换**命令列表，使用户确认的内容有唯一版本；服务端重新规范化并生成展示 Diff。创建项以方案内唯一 `localRef`（如 `new-task-1`）引用，已存在项以 `targetId` 引用；二者恰有一个。阶段和任务均可表达，任务 `stageRef` / `parentTaskRef` 可引用现有 ID 或同方案的 `localRef`。引用必须属于同一目标，不能循环；子任务层级深度仍按后续业务规则校验。

```ts
type EntityType = 'STAGE' | 'TASK';
type DiffOperation = 'CREATE' | 'UPDATE' | 'DELETE' | 'KEEP';

interface ChangeCommand {
  operation: DiffOperation;
  entityType: EntityType;
  targetId?: string;      // UPDATE / DELETE / KEEP 必填
  localRef?: string;       // CREATE 必填
  after?: StageDraft | TaskDraft; // CREATE / UPDATE 必填；DELETE / KEEP 禁止
  reason?: string;         // 用户可编辑的变更原因，审计使用
}

interface ProposalDiff {
  operation: DiffOperation;
  entityType: EntityType;
  targetId: string | null;
  localRef: string | null;
  before: StageSnapshot | TaskSnapshot | null;
  after: StageDraft | TaskDraft | null;
  fieldChanges: Array<{path: string; before: unknown; after: unknown}>;
  reason: string | null;
}

interface StageDraft { title: string; order: number; }
interface TaskDraft {
  title: string;
  stageRef: string;
  parentTaskRef: string | null;
  status: string;
  dueDate: string | null;
  priority: string;
  plannedMinutes: number;
  completionCriteria: string;
}
type StageSnapshot = StageDraft;
type TaskSnapshot = TaskDraft;
```

`StageSnapshot` / `TaskSnapshot` 是服务端从授权来源提取的同字段只读旧值，不含执行记录正文。`CREATE` 的 `before=null`；`DELETE` 的 `after=null`；`KEEP` 的前后相同且 `fieldChanges=[]`；`UPDATE` 仅列真实变化字段。`fieldChanges` 和 `before` 均由服务端计算，写入请求不得直接提交或篡改。**原型期每个已有阶段必须恰好出现一次 `KEEP` 或 `UPDATE`；每个已有任务必须恰好出现一次 `KEEP` 或 `UPDATE`；其中已完成任务只能 `KEEP`。**新实体用 `CREATE`。遗漏、重复目标、交叉目标引用、无效顺序、无变化的 `UPDATE` 均拒绝。全部命令均为 `KEEP`（无任何 `CREATE`/`UPDATE`）的方案表达“当前无需变更”，生成与编辑允许保存，但没有可应用的有效变更：确认返回 `422 INVALID_PROPOSAL`（`details.violations.code=NO_EFFECTIVE_CHANGE`），用户以拒绝结束该方案。模型输出遗漏现有阶段或任务时，生成尝试以 `MODEL_OUTPUT_INVALID` 失败；用户编辑遗漏时返回 `422 INVALID_PROPOSAL`，`details.violations.code=MISSING_EXISTING_ENTITY`。服务端不自动补全 `KEEP`，也不将遗漏解释为删除。显示可按阶段及命令顺序排序，但服务端应用顺序应由引用依赖与业务校验决定。

`DELETE` 是差异 DTO 的预留表达能力，**原型期对阶段和任务均不开放**。包含 `DELETE` 的草稿或确认返回 `422 OPERATION_NOT_SUPPORTED`，不写正式数据；对已完成任务的 `UPDATE` / `DELETE` 优先返回 `422 INVALID_PROPOSAL`，`details.violations.code=COMPLETED_TASK_MUST_KEEP`。确认事务必须用当前正式任务状态再次校验，不能只依赖模型提示词、生成预检查或前端。任务状态值、优先级值、阶段顺序、完成条件和日期规则将与后续数据模型契约对齐，示例值只是供评审的建议编码。

### 3.5 来源版本与编辑版本【建议】

`sourceVersion` 覆盖该目标及规划可读的阶段、任务、执行记录、目标期限和每周可投入时间。任何会影响方案判断的正式编辑或确认应用，须在同一正式写事务中推进可比较的版本；确认事务在锁定/等效串行化后比较版本，再校验实体状态与业务规则。采用单调目标级修订号或规范化快照摘要的物理实现留待数据库设计，接口只暴露不透明令牌。**不能仅比较方案创建时间**。

每次成功编辑方案，`proposalRevision` +1；编辑请求携带自己看到的修订，与持久稿不一致（无论偏旧还是偏新）均报 `409 PROPOSAL_REVISION_CONFLICT`，确认时修订不一致同样返回该错误。确认必须携带用户最后预览的 `proposalRevision`、`sourceVersion`、`summary` 和**完整最终命令列表**。服务端先核对客户端 `sourceVersion` 是否等于方案持久化的 `sourceVersion`，不等返回 `409 PROPOSAL_SOURCE_VERSION_MISMATCH`；再在确认事务内比较当前正式业务版本与该方案来源版本，不等返回 `409 SOURCE_VERSION_CONFLICT`。这两种检查不能互相替代。修订一致而 `summary` / `commands` 与持久草稿不一致时返回 `409 CONFIRMATION_CONTENT_MISMATCH`。若前端想改内容，先调用编辑接口并展示新 Diff，再确认。

## 4. 状态转换

| 对象 | 起点 → 终点 | 条件与业务影响 |
| --- | --- | --- |
| 生成尝试 | `RUNNING` → `PENDING_REVIEW` | 输出结构和预检查通过；尝试仍运行、未取消、未超时；待审方案与终态原子保存。正式业务不变。 |
| 生成尝试 | `RUNNING` → `FAILED` / `TIMED_OUT` / `CANCELLED` | 模型/工具失败、截止或取消；仅过程状态变更。终态不得再转 `PENDING_REVIEW`。 |
| 方案 | 创建为 `PENDING_REVIEW`；编辑仍为 `PENDING_REVIEW` | 编辑只替换建议命令并增加方案修订。正式业务不变。 |
| 方案 | `PENDING_REVIEW` → `REJECTED` | 用户拒绝；留过程记录，正式业务不变。 |
| 方案 | `PENDING_REVIEW` → `APPLIED` | 确认事务成功提交；与正式修改、审计、幂等成功结果同事务。即使回读待核对，业务事务也已提交。 |
| 确认执行记录 | `PROCESSING` → `SUCCEEDED` / `BUSINESS_FAILED` / `FAILED_ROLLED_BACK` / `INTERRUPTED_UNCERTAIN` | 成功与正式写入同事务；业务失败先回滚确认事务再持久化原错误结果；已证实回滚的技术失败保存失败结果；异常不确定先保持待恢复，不重放业务写入。 |
| 确认执行记录恢复 | `INTERRUPTED_UNCERTAIN` → `SUCCEEDED` / `FAILED_ROLLED_BACK` | 只根据已提交成功结果或已证实终止且无成功提交的事实收敛；不得重新运行原业务写入。 |

`PENDING_REVIEW` 是两个对象中不同的概念：尝试的值表示生成已交出一个待审方案；方案的值表示尚无用户应用决定。前端不得将尝试完成解读为业务数据已更新。

## 5. HTTP API【建议，统一 `/api/v1` 前缀】

所有接口要求已认证用户；认证载体待 R1 安全设计确定，示例省略凭据。所有 ID 查询都在当前认证用户范围内过滤，跨账号资源与不存在资源统一返回 `404 RESOURCE_NOT_FOUND`，不泄露是否存在。`userId` 不作为客户端可写字段。同步普通读写/确认端点与异步生成端点的运行边界遵循 ADR-0002。

| 方法与路径 | 请求 | 正常响应 | 说明 |
| --- | --- | --- | --- |
| `POST /goals/{goalId}/planning-attempts` | `clientRequestId`, `mode`, `intent` | 新尝试完成为 `201` + `GenerationAttempt`（含 `proposalId`）；同标识重放可返回 `200` + 原尝试当前状态 | **同一次有界 HTTP 请求内**等待生成，不以 `202 RUNNING` 提前释放新请求。失败返回统一错误并含可查询 `attemptId`；请求标识去重。 |
| `GET /goals/{goalId}/planning-attempts/{attemptId}` | 无 | `200` + `GenerationAttempt` | 可观察仍存活的原请求为 `RUNNING`；查询同时执行截止时间/异常遗留状态收敛，不启动生成。 |
| `GET /goals/{goalId}/planning-attempts?clientRequestId=...` | 查询参数 | `200` + `GenerationAttempt` | 断线后没有 `attemptId` 时恢复；该请求标识在目标生成作用域内唯一。 |
| `POST /goals/{goalId}/planning-attempts/{attemptId}/cancel` | 无 | `202` + `GenerationAttempt` | 仅 `RUNNING` 可接受取消；方案已形成时应走拒绝。 |
| `GET /proposals/{proposalId}` | 无 | `200` + `Proposal` | 返回最终草稿和可视 Diff；可附当前 `isStale` 提示。 |
| `PUT /proposals/{proposalId}` | `proposalRevision`, `commands`, `summary` | `200` + 更新后的 `Proposal` | 完整替换待审草稿；生成 Diff 并预检查，无正式业务写入。 |
| `POST /proposals/{proposalId}/reject` | `proposalRevision`, `reason?` | `200` + 更新后的 `Proposal` | 与确认竞争时仅一个终态生效。 |
| `POST /proposals/{proposalId}/confirm` | Header `Idempotency-Key`；正文 `proposalRevision`, `sourceVersion`, `summary`, `commands` | `200` + 已核对 `ConfirmationResult`；`202` + `PROCESSING`、`RESULT_PENDING_CHECK` 或 `INTERRUPTED_UNCERTAIN` | 唯一建议应用入口。确认请求正文必须等于当前持久草稿的规范化内容。 |
| `GET /proposals/{proposalId}/confirmation` | Header `Idempotency-Key` | `200` + 终态 `ConfirmationResult`；`202` + 处理中/待核对/待恢复状态 | 按原键查询原执行，支持多个失败请求的精确恢复；该键无记录时 `404 RESOURCE_NOT_FOUND`。 |

`intent` 是用户可选的规划说明，不可作为模型授予的权限或后端跳过校验的指令。生成请求标识与确认幂等键是两套独立作用域。生成时按当前用户取快照，模型等待期间不持有数据库会话；工具按当前用户只读；返回的建议经后端结构及业务预检查后才存方案。若浏览器断线但原服务端请求仍存活，状态查询可见 `RUNNING`；原请求退出、取消、超时或进程终止后按 ADR-0002 收敛终态，不另起 worker，不保证跨进程崩溃续跑。

### 5.1 确认事务、并发与幂等

1. **登记前边界**：先从服务端认证上下文确定用户，解析 JSON，校验 `Idempotency-Key` 是否存在且格式有效、请求字段/类型是否完整，并在当前用户范围内定位方案。认证失败 `401`、无权或不存在 `404`、JSON 不可解析或幂等键格式非法 `400 MALFORMED_REQUEST`、缺失幂等键 `400 MISSING_IDEMPOTENCY_KEY`、格式可解析但字段或类型不合格 `422 INVALID_REQUEST`，均不登记业务幂等键。此处不判断方案是否可应用，不比较来源版本，也不运行排期规则。
2. **执行开始与键绑定**：通过上述边界后，以“认证用户 + 方案 ID + `CONFIRM` 操作 + 键”持久登记 `PROCESSING` 和完整规范化请求指纹，**先于任何业务校验或正式写入**。指纹覆盖 `proposalRevision`、`sourceVersion`、`summary`、全部 `commands`；采用 UTF-8 JSON 固定字段集及对象键序，保留数组顺序，区分空值/数字/字符串。已存在同键时先比较指纹：不同内容一律 `409 IDEMPOTENCY_KEY_REUSED`，不得再检查或写业务；相同内容只返回/查询该键已保存的执行状态与结果，不重新应用。键保留期至少覆盖方案与结果的可查询期，具体期限待数据库设计。
3. **新键确认事务**：数据库内锁定方案或做等效条件更新，并以唯一约束保证不同键竞争同一方案最多一次成功。先核对方案仍为 `PENDING_REVIEW`、客户端修订及完整内容等于持久草稿、客户端 `sourceVersion` 等于方案捕获版本；再按当前用户重读目标、阶段、任务和执行记录，在**同一确认事务**中比较当前正式版本、核验归属、完整性、状态、期限、每周时间和排期。已有阶段只允许 `KEEP/UPDATE`；已有任务只允许 `KEEP/UPDATE`，已完成任务只允许 `KEEP`，确认时须重验当前正式状态。若任务在来源快照中已完成而命令非 `KEEP`，返回 `422 INVALID_PROPOSAL`；若任务在快照后才变为已完成，先返回 `409 SOURCE_VERSION_CONFLICT`，刷新后重新生成的方案仍只能 `KEEP`，两种情况均不得写入。校验通过才写阶段/任务、语义化审计、方案 `APPLIED` 与该键 `SUCCEEDED` 成功结果，**一起原子提交**【ADR-0004】；不得先提交业务再补成功结果。
4. **已完成的失败也绑定键**：来源冲突、内容/修订冲突、终态方案和业务规则失败先回滚确认事务，原业务、审计、方案应用状态均不变；随后将原 HTTP 状态码、错误码及安全的错误详情持久化为该键的 `BUSINESS_FAILED` 结果，保存成功后才发送错误响应。已证实回滚的技术故障可保存为 `FAILED_ROLLED_BACK`。同键同内容重放这些**已保存的失败结果**，仅 `error.details.replayed` 标为 `true`；不重新校验、不因后来业务变化改写原结果。若失败结果尚未持久化就异常中断，不得假称已有终态结果，应进入下条恢复流程。用户编辑方案后重试须使用新修订和新键。业务失败保存后方案仍为 `PENDING_REVIEW`：允许不修改内容、以新键再次确认，服务端将重新校验（通常仍以相同原因失败）；推荐先编辑产生新修订再重试。
5. **成功后回读**：提交后用新的短会话从主 MySQL 回读该目标全部阶段与任务，服务端内部核对写入与审计，核对成功返回 `200 APPLIED`。若提交已成功但回读失败，幂等记录仍为已提交的 `SUCCEEDED`，对外返回 `202 RESULT_PENDING_CHECK`；同键重试或按键查询只恢复回读，绝不再次应用。
6. **处理中与异常中断**：原执行仍存活时同键同内容返回 `202 PROCESSING`。执行者异常终止、租约/截止时间到达或提交响应不明时，将记录视为 `INTERRUPTED_UNCERTAIN` 并返回 `202`；先通过同键查询或恢复检查，在数据库中核对原子提交的成功结果、方案终态及执行者是否仍可能持有事务。若找到已提交成功结果，转为 `SUCCEEDED` 并继续回读；若能证明原事务已终止且没有成功提交，转为保存的 `FAILED_ROLLED_BACK`；无法证明时保持待恢复并给出 `Retry-After`，不得盲目重新执行正式写入。不同键在未决执行期间返回 `409 CONFIRMATION_IN_PROGRESS`。具体租约、锁与唯一约束留数据库设计，必须在真实 MySQL 验证，不引入后台作业承诺。
7. **终态与重放优先级**：同键指纹检查优先于方案终态、版本及内容校验，因此原成功或业务失败均可重放。不同键遇已应用方案返回 `409 PROPOSAL_ALREADY_APPLIED` 并指向授权范围内既有确认；拒绝方案及终态方案的编辑/拒绝返回 `409 PROPOSAL_NOT_PENDING`。前端不得用不同键探测原请求是否提交；应保留原键调用 `GET /confirmation`。

上述登记记录属于过程/幂等状态。ADR-0004 要求的**成功确认结果**仍与来源检查、正式写入和语义化审计处于同一 MySQL 事务；失败记录在确认事务回滚后另行持久化，不会被误标为已应用。

### 5.2 错误与恢复语义

| HTTP | `error.code` / 状态 | 前端动作；正式业务影响 |
| --- | --- | --- |
| `400` | `MALFORMED_REQUEST`, `MISSING_IDEMPOTENCY_KEY` | 修正 JSON/请求头；未登记业务幂等键，无写入。 |
| `401` | `AUTH_REQUIRED` | 登录；未登记键，无数据泄露或写入。 |
| `404` | `RESOURCE_NOT_FOUND` | 目标、尝试、方案或该键记录不存在/不属于当前用户；不区分归属，未授权方案不登记键。 |
| `409` | `GENERATION_REQUEST_CONFLICT`, `PROPOSAL_REVISION_CONFLICT`, `PROPOSAL_SOURCE_VERSION_MISMATCH`, `SOURCE_VERSION_CONFLICT`, `CONFIRMATION_CONTENT_MISMATCH`, `PROPOSAL_NOT_PENDING`, `IDEMPOTENCY_KEY_REUSED`, `PROPOSAL_ALREADY_APPLIED`, `CONFIRMATION_IN_PROGRESS` | 分别查询原尝试、重载方案、使用方案保存的来源令牌、重新生成、重新预览最终内容、停止终态操作、恢复原键、查询既有确认或等待。除登记后的失败过程记录外，无正式业务写入。 |
| `422` | `INVALID_REQUEST`, `INVALID_PROPOSAL`, `OPERATION_NOT_SUPPORTED` | 格式有效但字段/业务规则不合格；已完成任务非 `KEEP` 返回 `INVALID_PROPOSAL`。生成模型遗漏现有实体与用户编辑遗漏分别按 §3.4 分类。 |
| `502` | `MODEL_FAILURE`, `TOOL_FAILURE`, `MODEL_OUTPUT_INVALID` | 响应 `details.attemptId` 并查询终态；模型输出遗漏现有阶段/任务属于 `MODEL_OUTPUT_INVALID`；正式业务不变。 |
| `504` | `GENERATION_TIMED_OUT` | 查询尝试终态；不自动以新标识重跑。 |
| `500` / `503` | `CONFIRMATION_FAILED` | 只在回滚已证实并保存 `FAILED_ROLLED_BACK` 结果后断言失败；提交结论不明时返回下列待恢复状态。 |
| `202` | `PROCESSING`, `RESULT_PENDING_CHECK`, `INTERRUPTED_UNCERTAIN` | 不是失败结论；使用**原幂等键**查询确认，不显示正式成功或自动重试业务。 |

`PROPOSAL_SOURCE_VERSION_MISMATCH` 表示客户端令牌与**持久化方案来源**不一致；`SOURCE_VERSION_CONFLICT` 表示持久化方案来源与**当前正式业务**不一致。两者均为 `409`，但前者引导重载方案，后者引导重新生成。相同键已完成执行的 POST 重放保持原 HTTP 状态与错误码；`GET /confirmation` 对 `BUSINESS_FAILED` / `FAILED_ROLLED_BACK` 返回 `200 ConfirmationResult` 和 `savedError`，供断线恢复。业务错误的 `details.violations` 包含 `{path, code, message}`，仅涉及当前用户授权字段。跨账号引用优先统一 `404 RESOURCE_NOT_FOUND`；响应不返回堆栈、SQL、密钥或原始模型上下文。

## 6. JSON 交互示例

示例只演示任务调整；ID、日期、优先级/状态编码均为示意。实际枚举、时间语义及删除策略须在后续评审定稿。

### 6.1 发起并恢复生成

```http
POST /api/v1/goals/goal-8/planning-attempts
Content-Type: application/json

{"clientRequestId":"732917a8-a72b-4ef3-9d6a-f9b93f50c871","mode":"ADJUSTMENT","intent":"本周可投入时间减少，请调整后续学习任务"}
```

```http
HTTP/1.1 201 Created
Content-Type: application/json

{"attemptId":"attempt-17","goalId":"goal-8","clientRequestId":"732917a8-a72b-4ef3-9d6a-f9b93f50c871","mode":"ADJUSTMENT","status":"PENDING_REVIEW","proposalId":"proposal-29","startedAt":"2026-10-24T09:00:00+08:00","deadlineAt":"2026-10-24T09:02:00+08:00","finishedAt":"2026-10-24T09:00:19+08:00","failure":null}
```

断线时前端以同一 `clientRequestId` 调用 `GET /api/v1/goals/goal-8/planning-attempts?clientRequestId=732917a8-a72b-4ef3-9d6a-f9b93f50c871`。若原请求仍存活，查询可能返回 `RUNNING`，前端继续查询；若为 `PENDING_REVIEW` 则取 `proposalId`；若失败则展示可读原因。新生成请求不会以 `202 RUNNING` 交给后台继续执行，进程崩溃后也不自动续跑，不得用新标识自动重跑。

### 6.2 差异展示与编辑

```json
{
  "proposalId": "proposal-29", "attemptId": "attempt-17", "goalId": "goal-8",
  "mode": "ADJUSTMENT", "status": "PENDING_REVIEW", "proposalRevision": 2,
  "sourceVersion": "sv-84", "sourceCapturedAt": "2026-10-24T09:00:00+08:00",
  "summary": "保留已完成任务，延后下一项并新增复习任务", "isStale": false,
  "createdAt": "2026-10-24T09:00:19+08:00", "updatedAt": "2026-10-24T09:01:08+08:00",
  "confirmation": null,
  "diffs": [
    {"operation":"KEEP","entityType":"STAGE","targetId":"stage-1","localRef":null,
     "before":{"title":"基础阶段","order":1},"after":{"title":"基础阶段","order":1},"fieldChanges":[],"reason":"保留阶段"},
    {"operation":"KEEP","entityType":"TASK","targetId":"task-1","localRef":null,
     "before":{"title":"基础语法","stageRef":"stage-1","parentTaskRef":null,"status":"COMPLETED","dueDate":"2026-10-20","priority":"HIGH","plannedMinutes":120,"completionCriteria":"完成练习"},
     "after":{"title":"基础语法","stageRef":"stage-1","parentTaskRef":null,"status":"COMPLETED","dueDate":"2026-10-20","priority":"HIGH","plannedMinutes":120,"completionCriteria":"完成练习"},"fieldChanges":[],"reason":"已完成，保留"},
    {"operation":"UPDATE","entityType":"TASK","targetId":"task-2","localRef":null,
     "before":{"title":"接口练习","stageRef":"stage-1","parentTaskRef":null,"status":"TO_DO","dueDate":"2026-10-27","priority":"HIGH","plannedMinutes":180,"completionCriteria":"提交练习"},
     "after":{"title":"接口练习","stageRef":"stage-1","parentTaskRef":null,"status":"TO_DO","dueDate":"2026-10-29","priority":"HIGH","plannedMinutes":180,"completionCriteria":"提交练习"},
     "fieldChanges":[{"path":"dueDate","before":"2026-10-27","after":"2026-10-29"}],"reason":"每周可投入时间减少"},
    {"operation":"CREATE","entityType":"TASK","targetId":null,"localRef":"new-task-1","before":null,
     "after":{"title":"复习错题","stageRef":"stage-1","parentTaskRef":null,"status":"TO_DO","dueDate":"2026-10-31","priority":"MEDIUM","plannedMinutes":60,"completionCriteria":"记录并复盘错题"},
     "fieldChanges":[],"reason":"补充复习"}
  ]
}
```

示例假设 `goal-8` 当前只有 `stage-1` 和所列的两项旧任务，因此已有阶段与任务均被显式覆盖。`PUT /api/v1/proposals/proposal-29` 的正文形状如下。前端编辑后必须使用返回的 `proposalRevision` 和服务端重新计算的 `diffs` 预览；不能只改浏览器本地差异。

```json
{
  "proposalRevision": 1,
  "summary": "保留已完成任务，延后下一项并新增复习任务",
  "commands": [
    {"operation":"KEEP","entityType":"STAGE","targetId":"stage-1","reason":"保留阶段"},
    {"operation":"KEEP","entityType":"TASK","targetId":"task-1","reason":"已完成，保留"},
    {"operation":"UPDATE","entityType":"TASK","targetId":"task-2","after":{"title":"接口练习","stageRef":"stage-1","parentTaskRef":null,"status":"TO_DO","dueDate":"2026-10-29","priority":"HIGH","plannedMinutes":180,"completionCriteria":"提交练习"},"reason":"每周可投入时间减少"},
    {"operation":"CREATE","entityType":"TASK","localRef":"new-task-1","after":{"title":"复习错题","stageRef":"stage-1","parentTaskRef":null,"status":"TO_DO","dueDate":"2026-10-31","priority":"MEDIUM","plannedMinutes":60,"completionCriteria":"记录并复盘错题"},"reason":"补充复习"}
  ]
}
```

### 6.3 确认、重复请求与来源冲突

```http
POST /api/v1/proposals/proposal-29/confirm
Idempotency-Key: 9c8bd068-4752-49e1-97bd-72c94a5700af
Content-Type: application/json

{"proposalRevision":2,"sourceVersion":"sv-84","summary":"保留已完成任务，延后下一项并新增复习任务","commands":[{"operation":"KEEP","entityType":"STAGE","targetId":"stage-1","reason":"保留阶段"},{"operation":"KEEP","entityType":"TASK","targetId":"task-1","reason":"已完成，保留"},{"operation":"UPDATE","entityType":"TASK","targetId":"task-2","after":{"title":"接口练习","stageRef":"stage-1","parentTaskRef":null,"status":"TO_DO","dueDate":"2026-10-29","priority":"HIGH","plannedMinutes":180,"completionCriteria":"提交练习"},"reason":"每周可投入时间减少"},{"operation":"CREATE","entityType":"TASK","localRef":"new-task-1","after":{"title":"复习错题","stageRef":"stage-1","parentTaskRef":null,"status":"TO_DO","dueDate":"2026-10-31","priority":"MEDIUM","plannedMinutes":60,"completionCriteria":"记录并复盘错题"},"reason":"补充复习"}]}
```

```http
HTTP/1.1 200 OK
Content-Type: application/json

{"confirmationId":"confirmation-6","proposalId":"proposal-29","status":"APPLIED","replayed":false,"appliedAt":"2026-10-24T09:02:14+08:00","sourceVersion":"sv-84","currentVersion":"sv-85","appliedEntities":[{"entityType":"TASK","operation":"UPDATE","targetId":"task-2"},{"entityType":"TASK","operation":"CREATE","localRef":"new-task-1","targetId":"task-3"}],"readback":{"goalId":"goal-8","stages":[{"stageId":"stage-1","title":"基础阶段","order":1}],"tasks":[{"taskId":"task-1","title":"基础语法","stageRef":"stage-1","parentTaskRef":null,"status":"COMPLETED","dueDate":"2026-10-20","priority":"HIGH","plannedMinutes":120,"completionCriteria":"完成练习"},{"taskId":"task-2","title":"接口练习","stageRef":"stage-1","parentTaskRef":null,"status":"TO_DO","dueDate":"2026-10-29","priority":"HIGH","plannedMinutes":180,"completionCriteria":"提交练习"},{"taskId":"task-3","title":"复习错题","stageRef":"stage-1","parentTaskRef":null,"status":"TO_DO","dueDate":"2026-10-31","priority":"MEDIUM","plannedMinutes":60,"completionCriteria":"记录并复盘错题"}]}}
```

同键同正文再次提交，返回同一 `confirmationId` / `currentVersion` 与 `replayed:true`，不新建任务或审计。若**同一确认**首次提交后回读失败，先返回下列 `202`；恢复核对成功后才返回上面的 `200`：

```http
HTTP/1.1 202 Accepted
Content-Type: application/json

{"confirmationId":"confirmation-6","proposalId":"proposal-29","status":"RESULT_PENDING_CHECK","replayed":true,"retryAfterSeconds":2,"readback":null}
```

来源已改变的请求示例：

```http
HTTP/1.1 409 Conflict
Content-Type: application/json

{"error":{"code":"SOURCE_VERSION_CONFLICT","message":"方案所依据的目标已变化，请重新获取并生成建议。","details":{"proposalId":"proposal-29","sourceVersion":"sv-84"},"requestId":"req-203"}}
```

冲突响应不提供可能属于其他用户的当前快照。用户可重新读取自己目标的正式状态后，以新 `clientRequestId` 生成建议。
客户端提交的令牌若与**方案保存的令牌**不一致，返回另一错误（以下为独立请求示例；不读取当前正式版本）：

```http
HTTP/1.1 409 Conflict
Content-Type: application/json

{"error":{"code":"PROPOSAL_SOURCE_VERSION_MISMATCH","message":"确认请求的来源版本与已审阅方案不一致，请重新加载方案。","details":{"proposalId":"proposal-29"},"requestId":"req-204"}}
```

另一条确认请求若尝试修改已完成任务，业务校验失败且失败结果已保存，客户端可用该请求的原键查询；同键同内容 POST 则重放原 `422 INVALID_PROPOSAL`，只将 `error.details.replayed` 改为 `true`：

```http
GET /api/v1/proposals/proposal-29/confirmation
Idempotency-Key: a7b61264-191b-4639-8e5c-c327126c73d1

HTTP/1.1 200 OK
Content-Type: application/json

{"confirmationId":"confirmation-7","proposalId":"proposal-29","status":"BUSINESS_FAILED","replayed":false,"savedError":{"code":"INVALID_PROPOSAL","message":"已完成任务只能保留。","details":{"violations":[{"path":"commands[1].operation","code":"COMPLETED_TASK_MUST_KEEP","message":"已完成任务只能使用 KEEP。"}]}},"readback":null}
```

同键不同内容，无论原请求成功还是失败，均返回 `409 IDEMPOTENCY_KEY_REUSED`，不重新执行确认。

## 7. 前端审阅与写后取数

1. 生成期间展示尝试状态；断线先按请求标识恢复，`RUNNING` 仅可能对应仍存活的原有界请求。取得方案后，单独获取 `Proposal`，从 `diffs` 的操作、目标、`after` 和原因还原完整确认命令，并用 `operation`、`before`、`after`、`fieldChanges` 展示阶段/任务新增、修改、保留以及（未来若批准）删除。已有阶段/任务遗漏时展示结构错误，不静默补 `KEEP`。明确标注“待审建议，尚未生效”。
2. 用户编辑时提交完整命令列表；仅展示服务器返回的新修订和 Diff。确认按钮提交该修订、来源令牌、`summary` 及相同命令列表。`isStale=true` 时禁用确认并引导重新生成，但最终仍以服务端确认事务为准。`PROPOSAL_SOURCE_VERSION_MISMATCH` 引导重载方案，`SOURCE_VERSION_CONFLICT` 引导重新生成；`CONFIRMATION_CONTENT_MISMATCH` 引导重新预览，`PROPOSAL_NOT_PENDING` 停止终态操作。
3. 收到 `200 APPLIED` 且服务端内部核对成功，使用目标范围内**全部阶段与任务**的 `readback` 摘要作为即时正式结果，并重新请求目标详情、列表、看板、日历、提醒和统计。各视图都取正式 API 数据，不把 `after` 草稿直接混入查询缓存。
4. 收到 `202 PROCESSING`、`RESULT_PENDING_CHECK` 或 `INTERRUPTED_UNCERTAIN`，保留原幂等键并带该键查询 `GET /confirmation`；不换键盲目应用。已保存的业务失败在 POST 同键重放原错误，在 GET 以 `BUSINESS_FAILED` 和 `savedError` 展示；在核对成功前不显示正式成功状态。`409` 和 `422` 展示冲突或字段错误，刷新授权的正式事实与方案，避免静默覆盖。

R11 的“历史方案可追溯”需要后续**会话与历史模块 API**提供按当前用户授权范围列举方案及生成/确认记录的接口；本契约只定义已知 ID 的方案、尝试与确认查询，**不加入历史方案列举接口**。历史模块设计应复用这里的状态与归属语义。

## 8. 验收场景与验证方法

| 场景 | 期望结果 |
| --- | --- |
| 新生成请求在原 HTTP 请求内完成；断线后按标识查询 | 新请求成功为 `201 PENDING_REVIEW`，不返回 `202 RUNNING`；若原处理仍存活，GET 可见 `RUNNING`；进程异常后收敛为 `FAILED/TIMED_OUT`，不自动续跑。正式业务不变。 |
| 初始生成含已有阶段、任务与新阶段/任务 | 每个已有阶段、任务恰好一次 `KEEP/UPDATE`，新实体为 `CREATE`；方案可预览、编辑，正式目标/任务/统计不变。 |
| 模型遗漏已有阶段或任务；用户编辑遗漏已有实体 | 分别为 `502 MODEL_OUTPUT_INVALID` 的失败尝试、`422 INVALID_PROPOSAL` 且 violation 为 `MISSING_EXISTING_ENTITY`；不自动补 `KEEP`，不隐式删除。 |
| 动态调整含已完成任务和执行记录；尝试对已完成任务 `UPDATE/DELETE` | 已完成任务只能 `KEEP`，原记录保持；违规在草稿及确认时均为 `422 INVALID_PROPOSAL`，violation 为 `COMPLETED_TASK_MUST_KEEP`。 |
| 模型输出无效、只读工具失败、超时或取消与生成完成竞争 | 尝试只有一个终态；失败/超时/取消后无新可确认方案；原正式业务不变。 |
| 编辑、确认或拒绝终态方案；确认正文与持久草稿不一致 | 终态编辑/拒绝及被拒绝方案确认返回 `409 PROPOSAL_NOT_PENDING`；不同键确认已应用方案返回 `409 PROPOSAL_ALREADY_APPLIED`；修订一致但正文不同返回 `409 CONFIRMATION_CONTENT_MISMATCH`。 |
| A 用户读取/编辑/确认 B 用户目标、任务、尝试、方案或确认结果 | 统一 `404`，无 B 用户数据回显；模型只读工具亦不能跨账号读取。 |
| 客户端来源令牌不等于方案保存令牌；方案来源不等于当前正式版本 | 分别返回 `409 PROPOSAL_SOURCE_VERSION_MISMATCH` 与 `409 SOURCE_VERSION_CONFLICT`；不应用，前者重载方案，后者重新生成。 |
| 确认含非法期限、预算、状态、跨目标引用或 `DELETE` | `422 INVALID_PROPOSAL/OPERATION_NOT_SUPPORTED` 或隐藏归属的 `404`；事务回滚，任务与执行记录不变。 |
| 认证、基础格式错误；合法请求开始后业务校验失败 | 前者不登记键；后者先登记键，再回滚确认事务并保存 `BUSINESS_FAILED` 的原 HTTP/错误结果；同键同内容重放同一失败，不重验。 |
| 同键同内容并发/重试、同键异内容、不同键竞争同一方案 | 最多一次应用；原键重放原结果；异内容一律 `409 IDEMPOTENCY_KEY_REUSED`；不同键后到者为 `PROPOSAL_ALREADY_APPLIED` 或 `CONFIRMATION_IN_PROGRESS`。 |
| 审计/正式写入失败，或确认执行中异常终止 | 已证实回滚才返回保存的 `FAILED_ROLLED_BACK`；结论不明为 `202 INTERRUPTED_UNCERTAIN`，按原键恢复核对，不盲目再写；无部分正式业务提交。 |
| 提交后响应丢失或主库回读失败 | 同键查询找到唯一 `SUCCEEDED` 记录；回读失败为 `RESULT_PENDING_CHECK`，恢复核对后返回正式数据，不二次应用。 |
| 确认成功后核对与刷新 | 服务端内部核对正式写入及审计；新短会话的 `FormalReadback` 包含目标范围内**全部**阶段、任务摘要；列表、看板、日历、提醒、统计从同一正式事实重取。 |

接口 DTO 可用 Pydantic/OpenAPI 契约测试检查字段与错误；身份、幂等、并发、回滚、回读及跨视图路径需要 pytest 集成测试，关键事务和并发必须在真实 MySQL 验证。当前仓库尚无正式业务代码或测试配置，本稿只给验收场景，**未运行测试**。

## 9. 待项目负责人决定与后续设计输入

| 未决项 | 选项与影响 | 推荐方案（未批准） |
| --- | --- | --- |
| 方案中的 `DELETE` | 物理删除会危及执行记录和追溯；归档/取消需额外业务状态；暂禁用可延后规则决定。 | 原型期禁用 `DELETE` 应用，DTO 保留表达能力；若确需移出计划，在 PRD 明确归档或取消语义后再开放。 |
| 来源版本范围与存储 | 目标级单调修订易比较但要求所有相关正式写入推进版本；快照摘要较少改写写入路径但计算和并发控制更复杂。 | API 保持不透明令牌；数据库设计优先评估目标级单调修订，并证明并发串行化。 |
| 日期/时间及枚举 | `dueDate` 与用户时区、日期边界、任务状态转换和优先级值影响排期和差异解释。 | 与数据模型详细设计一并定稿，统一 API、提醒、统计和测试，不沿用本稿示例值为事实。 |
| 任务/子任务层级、阶段排序和编辑范围 | 层级深度影响 `parentTaskRef` 校验；是否允许方案改目标字段会扩大来源和审计范围。 | 先支持阶段与任务差异；目标每周可投入时间由正式目标编辑更新后再生成调整，具体层级规则由 PRD 确认。 |
| 认证载体与 CSRF | Bearer 令牌或 Cookie 会改变请求示例和防护方式，不改变当前用户归属原则。 | 在 R1 安全设计中决定；本契约只要求服务端认证上下文。 |
| 记录保留与恢复窗口 | 过短保留会破坏重复请求和跨会话追溯；永久保留增加存储和清理成本。 | 方案、确认键及结果在同一可查询保留窗口内；期限与清理策略到数据库设计决定。 |
| 总体架构正文状态 | 文件仍称基线候选，与本任务描述“总体架构已完成”不一致。 | 项目负责人审查时确认是否将架构正文状态更新为正式基线；本稿不自行修改。2026-10-24 冻结时点未同步签核架构正文，该项继续单独跟踪。 |

原型期严格完整性校验，不自动补全遗漏的 `KEEP`。只有积累真实模型输出测试数据、证明遗漏属常见且可安全修复的格式问题后，才把自动补全作为后续优化选项另行评估；当前不视为已批准行为。

本稿获审查通过后，数据库详细设计应接收：尝试/方案/确认/审计的持久化要求、目标来源版本推进点、条件转换或锁与唯一约束、幂等结果保留、提交后回读恢复，以及上述待决业务规则。数据库设计不得反向改变已批准事务与权限不变量。
