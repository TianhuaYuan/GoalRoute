# GoalRoute 详细设计决策记录（第一轮及补充批准）

> 日期：2026-10-25；第二轮审批登记：2026-10-25。角色：Design Decision Coordinator。第一轮 D-001～D-006、后续获批的 U-01、U-02、U-03（任务状态、显式重开及 0 分钟语义）、U-07、U-11，以及本轮获批的 U-13 已分别登记；未获批的实现细节及其他事项保持待决或待验证。独立详细设计集成审查结论仍为 **NOT READY**。本记录不修改 Contract v0.1、Accepted ADR 或三个交付设计稿，也不表示迁移或 Runtime 实现通过验收。

## 1. 核对范围与证据版本

| 资料 | 核对结果 |
| --- | --- |
| `main` | `011119dbce61d9face7828739b401f557ff1b7bd`；主工作区存在未跟踪文档，未改动。独立审查时 `git worktree list --porcelain` 仅有主仓、数据库、Runtime、Spike 四处。 |
| 当前决策工作区 | `codex/detailed-design-decisions`，本轮开始时 HEAD `2f1491fe3b1a3483acf7d4e1fd836c7542f64b9e`；本文件有三处相关未提交 Reviewer 复审补记，已先核对并保留。主仓与其他 Agent 工作区未编辑。 |
| 基线 | 已读 `AGENTS.md`、`docs/ai/WORKFLOW.md`、`docs/ai/AGENT_ROLES.md`、`docs/INDEX.md`、`docs/ai/PROJECT_STATUS.md`、`docs/requirements.md`、`docs/architecture.md`、ADR-0001～0005、冻结 `docs/design/01-proposal-and-apply-contract.md` 及冻结审查报告。`AGENT_ROLES.md`、`INDEX.md`、`PROJECT_STATUS.md` 在主工作区未跟踪，跨工作区不能视为共享提交基线。 |
| 数据库 | `design/data-model` HEAD `dc9ca08e3e1738e88c255672085b2f6cf285a936`；`docs/design/02-data-model.md` 工作文件 blob `13489d783bf9aa99741b25949ba66534652ffa4a` 与指定提交相同；工作区干净。 |
| Runtime | `design/agent-runtime` HEAD `57bacec6562af36038370a3763d31df498dfd0cd`；`docs/design/03-agent-runtime.md` 工作文件 blob `baa2ca696047d9abb946b231203fec4a118dcf8e` 与指定提交相同；工作区干净。 |
| Spike | 指定提交 `8849dfc3613395075aa7e8f5bc0663a09b70726c` 的 `spikes/README.md` blob `cf16c7559461cd757d5ce25168d4c3365ae1bab6` 已按该提交读取。Spike 工作区现为后续提交 `c7e958d7172158dd0cc983c0996d4fae0164a2b2`，README blob `8324e5c142400876f49c57992e73fe4b641a6316`；已阅读两版本差异，第二轮真实模型验证仍因无 API Key 未运行。两版均未合并到 `main`。 |
| 集成审查 | 第一轮登记时没有有效集成审查：Reviewer 首次任务因工具故障仅给出证据不足结论。其后“Detailed Design Integration Reviewer”任务 `01a17085-6760-79b3-b528-747bab45d501` 收到 Project Owner 提供的证据包，完成文件级复审并给出 **NOT READY**、I-01～I-11 及准入矩阵；本轮已读取该任务的完整最终报告。Reviewer 独立计算 ZIP SHA-256 为 `840c04c977412d71934c77fd82b607c465410f2baaed10eba5cbfabfe19f13c0`，核对 49 个清单文件与包内哈希；其两份脱敏文件的原始 blob 仅由 MANIFEST 声明，原始字节仍属 UNVERIFIED。本记录按该报告定点修订，不将证据包核验等同设计通过。 |

批准依据优先级：项目负责人在各轮用户消息中的明确授权、冻结 Contract v0.1、已接受 ADR、需求与架构基线。本轮 U-03（0 分钟）及 U-13 的授权以当前 Project Owner 消息为准。Reviewer I-01～I-11 是独立审查发现，不构成新的批准。`docs/architecture.md` 开头已随 `011119d` 标为正式基线，§10 仍留有旧候选文字；本任务不改原文件。数据库 §8 中未被本轮明确采纳的建议仍不构成批准。

## 2. 已授权决策登记

| ID / 状态 | 决策、原始依据与负责人授权 | 必要实施约束、受影响文件、待验证及后续审批 |
| --- | --- | --- |
| **D-001 `APPROVED_WITH_CONDITIONS`** | 采用 `goals.revision` 目标级单调修订号，对外仍为不透明 `sourceVersion`。依据：R5–R7、Contract §3.1/§3.5/§5.1、ADR-0004；本任务明确授权该物理方向。 | 目标、阶段、任务、执行记录的**每条允许的正式写入路径**及确认应用都须在同一事务按目标串行推进修订，并与业务变更及相关语义审计原子提交。确认时分别比较客户端令牌/持久方案令牌、持久方案令牌/当前正式修订；不得只比时间。数据库设计 §5.2 当前仅列执行记录创建，更新/删除若开放必须补齐；生成最终保存也须在同一一致性边界重查来源。影响 `02-data-model.md`、`03-agent-runtime.md`、直接编辑与确认 API。待真实 MySQL 并发、回滚、所有写路径及陈旧方案测试；无需重新批准方向，遗漏修订后才可验收方案。 |
| **D-002 `APPROVED_WITH_CONDITIONS`** | 时间点以 UTC 存储，业务日期按用户时区解释；不使用数据库服务器本地时区推算用户日期。依据：R2–R4/R8–R10、requirements §4、ADR-0005、Contract §3.1；第一轮授权方向，本轮 U-02 补足默认时区与纯日期规则。 | `DATETIME(3)`/RFC 3339 时间点和 `DATE`/`YYYY-MM-DD` 日历日须在 ORM、DTO、API、统计、提醒保持同一语义。默认 `Asia/Shanghai`，允许用户修改；已有纯日期字段不因修改时区自动平移。连接时区可设 UTC 作防御；跨时区、午夜、夏令时及无效时区处理仍待实现设计与测试。影响数据库 §3/§8.1、API、查询投影、Runtime 快照。 |
| **D-003 `APPROVED`** | 任务预计投入、执行记录实际投入和相关统计输入统一为**整数分钟**，禁止负值。依据：R3/R4/R10、Contract `TaskDraft.plannedMinutes` 与 `FormalReadback`、第一轮及本轮负责人授权。 | 持久化及 API 使用 `plannedMinutes`、`actualMinutes`、`weeklyAvailableMinutes` 等整数分钟；前端可换算小时/分钟，不能产生浮点持久值。U-03 已明确：显式记录的 `0` 是已知投入为零，不代表未知；允许未知的字段用 `null`，但须先依据业务不变量及现有契约逐字段确定可空性，不能擅自扩大。数据库 §4 将 `0` 解释为“未设置”的建议与此冲突；每周可投入时间的其他范围规则未随单位获批。影响数据库 §3/§4、API DTO、统计；待字段约束与换算测试。 |
| **D-004 `APPROVED_WITH_CONDITIONS`** | 公共过程状态枚举严格遵守冻结 Contract v0.1；不得借建表新增、删除或重命名。依据：Contract §3.2/§3.3/§4、冻结审查 §9；第一轮授权。本轮另批准首期任务状态 `TODO/IN_PROGRESS/BLOCKED/COMPLETED`（U-03）。 | GenerationAttempt 为 `RUNNING/PENDING_REVIEW/FAILED/TIMED_OUT/CANCELLED`；Proposal 为 `PENDING_REVIEW/APPLIED/REJECTED`；ConfirmationExecutionStatus 为 `PROCESSING/SUCCEEDED/BUSINESS_FAILED/FAILED_ROLLED_BACK/INTERRUPTED_UNCERTAIN`，用户可见结果按 Contract §3.3 映射。Contract §3.4/§6 明示任务状态示例编码未定稿，因此本轮 `TODO` 与示例 `TO_DO` 不构成冻结契约冲突；数据库 §4.4/§8.2 的 `TO_DO` CHECK/默认值须修订。优先级枚举、其余状态转换矩阵及目标状态仍未获批。`DELETE` 原型期禁用；新增公共过程状态需契约变更申请。 |
| **D-005 `APPROVED_WITH_CONDITIONS`** | AI 建议中已完成任务只能 `KEEP`，确认 AI 建议不能对其 `UPDATE/DELETE`。依据：R6/R7、AGENTS.md、Contract §2.5/§3.4/§5.1/§8；本任务再次明确授权。 | 生成候选、方案编辑和确认事务均校验；确认时重新读取**当前**任务状态，来源后完成先报来源冲突；违规按 Contract 返回 `422 INVALID_PROPOSAL` 与 `COMPLETED_TASK_MUST_KEEP`。原执行记录保留；Prompt/前端限制不能代替服务端。影响 Runtime §3/§9、数据库 §6、API 确认、QA。待成功与失败路径的服务端及真实 MySQL 测试；无需再审批此限制。 |
| **D-006 `APPROVED_WITH_CONDITIONS`** | 分别管理确认幂等执行租约、生成端到端截止、HTTP/代理等待及取消到终态收敛时限。依据：ADR-0002 §2、Contract §3.2/§5.1、数据库 §6.5、Runtime §6/§8、Spike §4/§6；第一轮授权区分。 | Reviewer I-11 核实：数据库 60 秒**确认**租约与 Runtime 120 秒**生成**总截止并非同一计时器，现有设计未证实计时器混用。分别命名、配置和验证；生成执行者失效机制缺口另见 I-01/C-01。150 秒代理试配属独立生命周期。60/120/150 秒均未获正式数值批准；U-04～U-06 需要技术设计和实验证据。真实供应商、目标部署链路及进程强杀未验证。 |

## 3. 本轮 U 项审批及保留事项

本轮 `APPROVED` 只表示 Project Owner 在本轮消息中**明确批准的业务/技术选择**；不表示数据库草案、Runtime 草案或测试已通过。审批依据由本轮负责人授权、对应需求与冻结契约共同构成。下表按批准范围登记，不把数据库 §8 中相邻的其他建议一并批准。

| ID / 状态 | 已批准内容与审批依据 | 实施约束、设计差异与 I/C 关联 |
| --- | --- | --- |
| **U-01 `APPROVED`** | Task 最多两层：`Goal → Stage → Task → Subtask`，Stage 不计入 Task 深度；父子任务必须同 Goal、同 Stage。依据：本轮负责人明确授权；R3、Contract §3.4 的 `parentTaskRef` 与无环/同目标校验。 | 数据库 §8.4 的“≤2 层”须明确为 Task+一层 Subtask；§4.4 补同 Goal/Stage 约束或等效事务校验。关联 I-06/C-07。层级实现仍需真实 MySQL 负例与 API 校验测试。 |
| **U-02 `APPROVED`** | 默认 IANA 时区 `Asia/Shanghai`，允许用户修改；时间点存 UTC；已有纯日期字段不因时区修改自动平移。依据：本轮负责人明确授权；R2–R4/R8–R10、Contract §3.1、ADR-0005、D-002。 | 数据库 `users.timezone` 默认值和 `DATE` 语义与授权方向一致；DTO/API 应把纯日期与时间点分开。午夜、夏令时、非法时区等转换边界待实现说明和测试，不得依赖服务器 `CURDATE()`。 |
| **U-03 `APPROVED`（仅状态与重开）** | 首期任务状态为 `TODO/IN_PROGRESS/BLOCKED/COMPLETED`；用户可通过**显式操作**重新打开已完成任务，须记录语义审计并推进 `goals.revision`。AI 对已完成任务仍只能 `KEEP`，生成、编辑、确认均由服务端校验。依据：本轮负责人明确授权；R3/R6/R7、Contract §2.5/§3.4/§5.1、D-001/D-005。 | 数据库 §4.4/§8.2 用 `TO_DO`、§8.3 禁止任何重开的规则与本轮批准内容冲突，须修订。Contract §3.4 与 §6 指出任务状态示例值非定稿，故示例 `TO_DO` 不阻止本轮批准 `TODO`。用户重开与 AI 建议的 KEEP 限制是不同入口；来源修订使旧方案冲突。关联 I-07/C-08。其他状态转移与优先级仍未获批；0 分钟语义另见下行。 |
| **U-03 `APPROVED`（0 分钟语义）** | 预计投入、实际投入、每周可用时间统一为非负整数分钟；**明确记录的 `0` 表示已知投入为零，不等于未知**。字段支持未知值时以 `null` 表示。依据：本轮 Project Owner 明确授权；R2–R4/R10、Contract §3.4 的 `TaskDraft.plannedMinutes`、D-003。 | 是否允许 `null` 须逐字段依据业务不变量与现有 DTO/契约确定；Contract 的 `TaskDraft.plannedMinutes` 为必填数字，不因本决策自动改成可空。数据库 §4 的 `0`＝“未设置”、`planned_minutes`/`actual_minutes DEFAULT 0` 若用作未知默认值，及每周分钟下限与明确零的适配均须重新核对；不能把省略输入自动解释为已知零。影响 DB、API、统计与校验测试；其他字段范围和统计公式仍待 U-12。 |
| **U-07 `APPROVED`（行为）** | 生成期间来源版本变化则尝试失败；保留符合 Frozen Contract 的 Attempt 历史，**不保存可确认的过期 Proposal**。依据：本轮负责人明确授权；R5–R7、Contract §3.5/§4、D-001。 | 快照与修订号须同一一致性视图取得；最终保存事务须再次比较 `goals.revision`，失败时只写 Attempt 的安全终态。Runtime §11 暂映射 `TOOL_FAILURE`，但最终保存发现的来源漂移不是工具故障；Frozen Contract §5.2 未列合适的专用生成漂移错误码。**需提出契约变更申请来确定公共错误表示，当前不得自行新增错误码**；该 API 错误映射保持待决。关联 I-03/C-03。 |
| **U-11 `APPROVED`（ID 策略）** | 内部主键采用 `BIGINT`，对外 ID 采用不透明 ULID；客户端不得解析 ID 来推断类型、时间或归属。依据：本轮负责人明确授权；Contract §3.1 的服务端生成不透明字符串、ADR-0001 的 ORM/DTO 分离、数据库 §3/§8.8。 | Frozen Contract 的 `goal-8` 等值为示例，ID 仍是字符串，无规范性冲突；ADR-0001～0005 无相反主键规定。数据库草案的带类型前缀 ULID 是额外编码细节，批准文本未单独固定前缀；若保留，仍须满足不透明性与长度/唯一约束。内部 FK 与公共 ID 映射、库的维护/许可证及真实 MySQL 迁移待验证；关联 I-05/C-06 的互指 FK 修订。 |
| **U-13 `APPROVED`（认证方向）** | 采用 MySQL 持久化的服务端 Session；以 HttpOnly Cookie 承载，设置合理 SameSite，生产环境启用 Secure，优先同源部署；状态修改请求必须验证 CSRF。用户以唯一邮箱和密码注册，可选显示名称；密码用成熟 Argon2id 实现哈希。登录轮换 Session，退出撤销 Session，身份由服务端 Session 校验；不引入 Redis，也不在 localStorage 长期存储认证凭据。依据：本轮 Project Owner 明确授权；R1、requirements §4、Contract §5.1/§9 的认证上下文与待定载体条款。 | Backend Agent 须提出 Cookie 过期时间、Session 清理调度及 CSRF 实现细节，并提供安全与功能测试证据；这些参数尚未批准。认证 Session 需与产品 `agent_sessions` 区分。数据库用户字段、Session 表及 API 注册/登录/退出和跨账号隔离须按已批方向核对；密码哈希与显示名称的字段约束须符合首期邮箱密码注册及可选显示名称，不能自行覆盖冻结契约。影响 DB、Backend/API、QA；关联 U-13，R1。 |
| **U-13 实施参数 `APPROVED`** | Cookie **12 小时绝对过期**（与 Session 到期一致，不滑动续期）、`HttpOnly` + `SameSite=Lax` + 生产 `Secure` + `Path=/`；Session **每小时清理**过期项（单实例进程内调度，不引入 Redis）；CSRF 采用**双提交**（`XSRF-TOKEN` Cookie + `X-XSRF-TOKEN` 头，仅对写请求校验）；Argon2id `time_cost=3`、`memory_cost=64 MiB`、`parallelism=4`、`hash_len=32`、`salt_len=16`；登录轮换、退出撤销。由 `D-2026-11-03-11` 定稿，见 [`2026-11-03-u-parameters-finalization.md`](2026-11-03-u-parameters-finalization.md) §4。 | 安全与功能测试证据仍待补；DB 基线已按 `D-2026-11-03-10` 改为 PostgreSQL 16（本机开发），U-13 方向条目中的「MySQL 持久化」按此条理解为服务端持久化 Session 表。 |

### 3.1 保留未决或待验证

| ID / 状态 | 未决范围、既有依据与下一步证据 | 阻断范围 |
| --- | --- | --- |
| **U-03（其他状态规则） `PENDING_OWNER_DECISION`** | 优先级取值、除显式重开外的完整任务状态转换矩阵仍未获批。依据：requirements §4、数据库 §8.2/§8.3、D-004；本轮仅新增批准 0 分钟语义。 | 对应任务写入 API、约束与状态测试；不阻断已批状态集合及 0 分钟规则。 |
| **U-04 `参数已定稿 / 验证 PENDING_VALIDATION`** | 租约 **60 秒**、锁等待不超过租约时长、**不续租**、仅在「租约过期且能证明原事务已终止」时接管。由 `D-2026-11-03-11` 定稿，取值与影响面见 [`2026-11-03-u-parameters-finalization.md`](2026-11-03-u-parameters-finalization.md) §1。60 秒原为草案值，今作为本机开发实现参数。依据：Contract §5.1.6、数据库 §6.5、Reviewer I-11/C-04。 | 真实 PostgreSQL 并发、长/短事务、失联与接管实验仍未执行，**不得**写成验证通过；不能简化为固定秒数投票。 |
| **U-05 `PENDING_VALIDATION`** | 生成执行者 owner/epoch/租约或等效机制、异常进程失效证据和多进程边界需 DB/Runtime 联合设计及强杀验证。依据：ADR-0002 §2.6、Contract §3.2、Reviewer I-01/C-01。 | GenerationAttempt 完整迁移与运行态收敛。 |
| **U-06 `规则已定稿 / 验证 PENDING_VALIDATION`** | 不确定确认结果**不自动回滚、不自动重试写入**，保留 `INTERRUPTED_UNCERTAIN`；只有在证明原事务已终止后才能标记回滚或恢复。由 `D-2026-11-03-11` 定稿，见 [`2026-11-03-u-parameters-finalization.md`](2026-11-03-u-parameters-finalization.md) §2。依据：ADR-0004、Contract §5.1.6、Reviewer I-04/C-05。 | 真实 PostgreSQL 并发、kill/失联、响应丢失实验未执行；租约到期或进程内注册表为空仍不足以证明。 |
| **U-08 `PENDING_OWNER_DECISION`** | 页面“即将到期”阈值仍未批准；数据库 §8.5 的三天只是建议。依据：R9、requirements §4。 | 提醒查询与展示。 |
| **U-09 `PENDING_OWNER_DECISION`** | 方案、尝试、幂等键、审计与工具日志的保留/清理期限未定；数据库 §8.6 原型不清理只是建议。依据：R11/R12、ADR-0004、Contract §5.1.2。 | 清理策略与正式保留承诺。 |
| **U-10 `PENDING_OWNER_DECISION`** | 目标状态是否存在及其枚举、执行记录纠错的开放范围、窗口和审计细则未批准；若允许任何纠错，必须同事务推进 `goals.revision` 并记录审计。依据：R2/R4、数据库 §8.7/§8.10、D-001、Reviewer I-07/C-08。 | 对应列、写入 API 与版本推进清单。 |
| **U-12 `APPROVED`（统计与排期公式）** | 完成率＝已完成/已确认任务（分母 0 显示「—」）；计划实际差异＝Σ实际−Σ计划；每周排期按周一起算、容量为 0 不算负载率；负载率保留一位小数；近期安排为 `[今天, 今天+7 天]` 内未完成任务。由 `D-2026-11-03-11` 定稿，见 [`2026-11-03-u-parameters-finalization.md`](2026-11-03-u-parameters-finalization.md) §3。依据：R4/R10、requirements §4、ADR-0005。 | 需同源查询/API 契约与测试；「即将到期」阈值仍属 U-08，未批准，不写死。实现前不得宣称统计正确。 |

已冻结且无需再次审批：原型期 `DELETE` 不开放；GenerationAttempt、Proposal、ConfirmationExecutionStatus 的公共状态集合固定；`EXPIRED` 不属于当前 Proposal 状态。新增公共错误码或改变冻结语义须先申请契约变更。

## 4. 独立 Reviewer 的 I/C/U 逐项对应

Reviewer 复审给出 **NOT READY**（见 §1）；以下逐项映射 I-01～I-11 到首轮 C-01～C-09，并新增 C-10/C-11 补齐遗漏。`P1/P2` 是设计审查严重度，不表示已有代码发生了这些故障。DB/Runtime 原稿未被本任务修改。

| Reviewer / 决策关联 | Decision Log 状态与证据 | 仍需修订及责任 |
| --- | --- | --- |
| **I-01 P1 → C-01；U-05** | Runtime §2.2/§8 要识别失效执行者；数据库 §4.6/§7.1 无持久 owner/epoch/生成租约，未到期的 RUNNING 不能仅因启动扫描就判失败。 | DB/Runtime 定义持久失效证据、部署进程边界和条件收敛；QA 验证异常进程与活跃请求并存。 |
| **I-02 P1 → C-02** | 数据库有 `cancel_requested_at`，§7.1 未给 RUNNING→CANCELLED 的查询/恢复谓词；到期 SQL 未区分先受理的取消。 | DB/Runtime 明确取消意图、截止及成功保存的竞争顺序和条件 SQL；验证 202 取消后的状态收敛。 |
| **I-03 P1 → C-03；U-07 `APPROVED`** | Runtime §2.6 要最终保存前复核来源；数据库 §7.1 只检查尝试状态、取消、截止，尚无同事务 `goals.revision` 闸门。 | 按已批 U-07：来源漂移使 Attempt 失败，不产可确认 Proposal；DB/Runtime 补一致快照和最终版本比较。公共错误码缺口单独申请 Contract 变更。 |
| **I-04 P1 → C-05；U-06** | 数据库 §6.6 以进程内注册表为空与方案待审推定确认事务回滚，未证明旧事务已终止。 | DB 未证实时保留 `INTERRUPTED_UNCERTAIN`，补可验证的事务终止/owner fencing 证据；QA 测失联、并发及提交响应丢失。 |
| **I-05 P1 → C-06；U-11** | `planning_attempts.proposal_id` 与 `proposals.attempt_id` 互指 FK，数据库 §10 的单步 attempts→proposals 建表顺序无法同时建立两侧约束。 | DB 移除冗余侧或分步加 FK，实测 Alembic 升降级；已批 BIGINT/ULID 不解决此迁移问题。 |
| **I-06 P1 → C-07；U-01 `APPROVED`** | `tasks.goal_id` 与 `stage_id` 分别引用不能在数据库层保证同 Goal；执行记录复合 FK 还缺同列序的被引用索引说明。 | DB 补约束/索引或明示应用事务校验，验证已批父子任务同 Goal/Stage 与跨目标负例。 |
| **I-07 P1（有条件） → C-08；D-001/U-03/U-10** | 数据库 §5.2 列执行记录创建，纠错是否开放仍待 U-10；当前仅创建路径尚未证明遗漏。用户显式重开已完成任务现已批准。 | DB/API 将已批重开列入 revision+审计同事务清单；若 U-10 后续开放记录纠错，再补每条纠错写路径和测试，不预先固化不可变规则。 |
| **I-08 P1 → C-10（新增）** | Contract §3.3/§5.1 要 `savedError.message` 可展示且同键安全、稳定重放；数据库 §4.8/§6.3 只保存 `http_status/error_code/error_details`，缺 message 保存/重建规则。 | DB 选安全消息持久化，或版本固定且可重建的消息映射；确认重放只返回授权、安全、与原结果一致的 message。QA 覆盖模板/语言变更与敏感信息负例。 |
| **I-09 P1 → C-11（新增）** | Contract §5.1.2 要先登记新确认键；数据库 §6.4 对不同键遇未决执行直接返回 `409 CONFIRMATION_IN_PROGRESS`，未说明已登记新键如何退出 PROCESSING。 | DB 明确检查位置与 TX-D 保存 `BUSINESS_FAILED`/原 HTTP 结果的路径，或提出符合 Contract 的等价设计；所有登记后的退出须可按原键稳定查询和重放。QA 测不同键竞争与失败保存。 |
| **I-10 P2 → C-09** | 数据库 §6.3 写成外层 `422 NO_EFFECTIVE_CHANGE`；Frozen Contract §3.4/§5.2 规定外层 `422 INVALID_PROPOSAL`，`NO_EFFECTIVE_CHANGE` 仅在 `details.violations.code`。 | DB/API 定点修正映射，测试同键重放外层码与 violation。 |
| **I-11 P2 → C-04（纠正）；D-006/U-04/U-05** | 数据库 60 秒确认租约与 Runtime 120 秒生成总截止是不同计时器，**没有已证实的计时器冲突**；150 秒代理等待另属部署链路。生成执行者机制缺失由 I-01/C-01 跟踪。 | C-04 仅保留生命周期命名、配置和验证的清晰度要求，不再列 P1 冲突；60/120/150 秒均非已批定值。 |

首轮 C-01～C-03、C-05～C-07、C-09 经 Reviewer 核实成立；C-08 为开放执行记录纠错时的条件性风险；C-04 按 I-11 降为 P2 清晰度问题。新增 C-10/C-11 分别跟踪 I-08/I-09。状态集合、生成与确认两套幂等作用域、模型/只读工具无正式写入口在设计意图上对齐，但上述 P1 未关闭前不能把草案标为整体通过。

## 5. Spike 证据边界与后续文件责任

指定 `8849dfc` 报告的 exp1/2/3/4/6 在隔离 MySQL 上共 31 项 pytest 通过，支持短 Session、模型等待无事务、条件更新单终态及新会话回读的实验性可行性。第二轮 `c7e958d` 在独立 venv 回归这些探针并准备真实模型矩阵；Reviewer 核对的是报告、源码和包内结果，**本决策任务未重新运行测试**。探针使用简化 `spike_*` 表，不证明正式迁移或完整 Confirm Apply。nginx 默认约 60 秒链路在 65 秒探针中断，显式 180 秒代理下 95 秒通过；浏览器、目标 LB/CDN 未验证。真实模型报告均为 `SKIPPED_NO_KEY`；Mock 矩阵还记录取消 `unexpected-completion` 与漏实体 `missing_flagged=false`，不能称这些场景已通过。真实供应商、120 秒耗时、计费及进程强杀恢复仍为 **UNVERIFIED**。

| 角色 | 后续独立任务边界与验收证据 |
| --- | --- |
| Database Agent | 按已批 U-01/U-02/U-03/U-07/U-11 修订表、约束、版本路径和来源闸门；将用户显式重开写成审计+revision 原子路径；`TO_DO` 改对 `TODO`。关闭 I-01～I-09 中数据库职责：执行者/取消、事务终止证明、互指 FK、同目标索引、`savedError.message` 重放、已登记第二键退出。按已批 U-03 区分已知零与未知，逐字段核对可空性及默认值；U-10 等未批规则不得固化。认证 Session 的 MySQL 持久化与产品会话分表设计须按 U-13 协同 Backend Agent 核对。交付设计 Diff 与真实 MySQL 迁移/并发验证。 |
| Runtime Agent | 按已批 U-07 使来源漂移生成失败且不产生可确认 Proposal，保留 Attempt；与 DB 对齐 owner/失效、取消/截止/迟到结果的条件转换。冻结契约无合适的专用来源漂移错误码，先提出公共错误表示的契约变更申请，不直接新增。真实模型和进程强杀结论保持未验证。 |
| API Agent | 遵守冻结 DTO、用户归属、`TODO/IN_PROGRESS/BLOCKED/COMPLETED`、整数分钟且非负、默认时区与纯日期规则、内部 BIGINT/对外不透明 ULID。用户显式重开完成任务须审计+revision；AI 建议对完成任务始终 KEEP。确认键登记、失败安全重放、不同键未决退出和正式回读依 Contract 设计；按 U-03 将显式零视为已知零，仅在契约和业务不变量允许时使用 `null`；按 U-13 实施服务端 Session、Cookie、CSRF、注册及登录/退出。优先级、统计公式、Cookie 时限、Session 清理和 CSRF 具体机制仍需分别裁定或验证。 |
| Backend Agent | 依 U-13 提出 Cookie 过期时间、MySQL Session 清理调度和 CSRF 具体机制及测试证据；落实唯一邮箱/密码注册、Argon2id、登录轮换、退出撤销、服务端 Session 归属校验和同源部署建议，不引入 Redis 或长期 localStorage 凭据。 |
| QA Agent | 在真实 MySQL 验证用户重开、AI 完成任务非 KEEP、所有正式写入 revision+审计、跨账号/跨目标、取消三方竞争、来源漂移无 Proposal、双键确认、失败消息稳定重放、第二键已登记后退出、回滚/响应丢失/恢复、迁移升降级、时区与分钟边界；补已知零/未知、Session 轮换与撤销、CSRF、Cookie 标志、邮箱唯一性和密码哈希验证。真实模型、目标代理/浏览器及强杀恢复分别报告通过或未运行。 |

## 6. 开发准入与审批边界

| 工作 | 当前结论 |
| --- | --- |
| 基础工程骨架、前端 Mock | **ALLOW**：可按已批准技术栈与 Frozen Contract 建结构和演示交互；Mock 不作为正式业务证据。 |
| 基础 CRUD、只读工具接口、模型适配层 | **CONDITIONAL**：可按本轮 U-01/U-02/U-03/U-11 开展无争议部分；接真实数据须验证归属、版本、时区与 Session 边界。已批 0 分钟及 U-13 认证方向须遵守；字段可空性、统计公式与认证实施参数须按契约和测试证据确定。 |
| ORM/Alembic 正式迁移 | **BLOCK**：I-05/I-06 的 FK/索引问题，以及 I-01 等会改变过程表的设计缺口尚未关闭；需真实 MySQL 升降级。 |
| Proposal 生成与持久化 | **BLOCK**：U-07 的行为已批，但 I-01～I-03 和公共错误表示尚未落实。 |
| Confirm Apply 正式写入、幂等与崩溃恢复 | **BLOCK**：I-04、I-08、I-09 及 U-04/U-06 的证明和完整事务验证尚未关闭。 |
| 完整业务联调 | **BLOCK**：上述正式路径、U-12 公式以及 U-13 的 Cookie 时限、Session 清理与 CSRF 实现验证仍未关闭。 |

本轮仅在专属决策分支登记明确批准的选择和 Reviewer 对应关系；不合并到 `main`。任何新增公共错误码、状态或已冻结契约行为，先提出变更申请并由项目负责人裁定。
