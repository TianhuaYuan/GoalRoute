# 术语表（中 / 英 / 缩写）

> 用途：给评审、答辩与新接手者统一口径。只收录仓库中**已存在且有权威出处**的术语；未定项标注「未裁定」，不替用户拍板。
> 校对基准：`main` `3daa694`（2026-11-04）。术语与代码冲突时，以 `docs/requirements.md`、冻结合同 `docs/design/01-proposal-and-apply-contract.md` 与已接受 ADR 为准。

## 1. 编号与文档体系

| 中文 | English | 缩写/编号 | 含义 | 权威出处 |
| --- | --- | --- | --- | --- |
| 需求条目 | Requirement | **R1–R12** | 12 条功能需求，R1 账号与隔离 … R12 会话历史 | `docs/requirements.md` §2 |
| 验收用例 | Acceptance Case | **CA-xxx** | 验收用例编号（如 `CA-CONF-01`、`CA-KEEP-01`） | `docs/testing/cases/R-core.md` |
| 原型走查步骤 | Prototype Walkthrough Step | **P-01–P-11** | 2026-11-13 原型演示的 11 个可观察步骤 | `docs/testing/cases/prototype-11-13.md` |
| 架构决策记录 | Architecture Decision Record | **ADR-0001–0012** | 已接受的架构决策（`0001`–`0012`） | `docs/decisions/` |
| 决策记录 | Decision Log Entry | **D-YYYY-MM-DD-NN** | 按日期编号的决策/裁定，含代决授权 | `docs/ai/DECISIONS.md` |
| 待裁定参数 | Open Parameter | **U-xx** | 设计期需项目负责人裁定的参数；未关闭项在 `docs/decisions/detailed-design-decision-log.md` 标注状态 | 同上 |
| 评审发现 | Reviewer Finding | **I-xx** | 独立设计审查发现；P1 为 I-01–I-09，P2 为 I-10/I-11 | `docs/decisions/p1-closure-gaps.md` |
| 首轮审查项 | First-round Review Item | **C-xx** | 与 I 系列映射的整改项（C-01–C-11） | `docs/decisions/detailed-design-decision-log.md` §3 |
| 闸门 | Gate | **闸 1–4** | 迁移、Proposal、Confirm Apply、完整业务联调四道准入闸 | `docs/ai/GATE_CLOSURE_ROADMAP.md` |
| 文档基线 | Doc Set | **DOC_SET** | 项目文档收录与缺件规则 | `docs/ai/DOC_SET.md` |

> 编号口径提醒：I 系列的完整范围是 **I-01–I-11**（P1：I-01–I-09；P2：I-10/I-11）。早期文档只写「I-01～I-09」时，指的是 P1 门槛集合，不是全部发现。

## 2. 业务对象

| 中文 | English | 代码/接口名 | 定义 | 权威出处 |
| --- | --- | --- | --- | --- |
| 目标 | Goal | `goals` | 用户要达成的结果，含分类、优先级、截止时间、每周可投入时间、完成标准 | R2 |
| 阶段 | Stage | `stages` | 目标下的分组层；`Goal → Stage → Task → Subtask` 中的第二层 | R3、U-01 |
| 任务 | Task | `tasks` | 可执行单元，状态 `TODO / IN_PROGRESS / BLOCKED / COMPLETED` | R3、`backend/app/models/entities.py` |
| 子任务 | Subtask | `tasks.parent_task_id` | 任务下一层；与应用 `Stage` 合计最多两层 | U-01 |
| 执行记录 | Execution Log | `execution_logs` | 实际投入、完成内容或受阻原因；追加为主，`0004` 加入幂等键与请求指纹 | R4、`0004` 迁移 |
| 生成尝试 | Planning Attempt | `planning_attempts` | 一次规划运行的持久过程记录，状态 `RUNNING / PENDING_REVIEW / FAILED / TIMED_OUT / CANCELLED` | R5、ADR-0002 |
| 待审方案 | Proposal | `proposals` | 可预览、可编辑、可拒绝的结构化计划，状态 `PENDING_REVIEW / APPLIED / REJECTED` | R5、ADR-0004 |
| 确认应用 | Confirm Apply | `POST /proposals/{id}/confirm` | 唯一建议的正式写入入口；成功时业务写入、审计与幂等结果同事务提交 | R5、ADR-0004 |
| 确认执行 | Confirmation Execution | `confirmation_executions` | 幂等键作用域内的确认过程，状态 `PROCESSING / SUCCEEDED / BUSINESS_FAILED / FAILED_ROLLED_BACK / INTERRUPTED_UNCERTAIN` | `backend/app/services/confirm.py` |
| 语义化审计 | Semantic Audit | `goal_audits` | 记录谁在何时因何改了什么，与正式写入同事务 | R11 |
| 目标修订号 | Goal Revision | `goals.revision` | 目标级单调版本，用于来源漂移检测与并发控制 | R11、ADR-0005 |
| 来源版本 | Source Version | `sourceVersion` | 服务端给出的不透明令牌，覆盖目标及其可读阶段/任务/记录/期限/容量 | `docs/design/01-proposal-and-apply-contract.md` §4 |
| 方案修订号 | Proposal Revision | `proposalRevision` | 待审方案每次成功编辑后递增的整数 | 同上 |
| 幂等键 | Idempotency Key | `Idempotency-Key` | 确认/查询重放的键；作用域为认证用户 + 方案 + 确认操作 | ADR-0004 |
| 读回 | Readback | `currentVersion` | 确认成功后按事实重新读取并返回版本令牌，不以请求体回显 | ADR-0005 |
| 查询投影 | Query Projection | `tasks` 单一事实源 | 列表、看板、日历、统计读同一份持久任务数据，不维护副本 | R8、ADR-0005 |

## 3. 运行与并发

| 中文 | English | 缩写 | 含义 | 权威出处 |
| --- | --- | --- | --- | --- |
| 执行者 | Executor / Worker | `owner` | 持有生成或确认任务的进程标识 | `docs/design/03-agent-runtime.md` §3 |
| 代次令牌 | Fencing Token | `epoch` | 防止旧执行者覆盖新执行者终态的单调令牌 | 同上 |
| 租约 | Lease | `lease` | 带到期时间的执行权；未到期 `RUNNING` 不得因「注册表为空」判失败 | U-05、I-01 |
| 建议锁 | Advisory Lock | `pg_advisory_lock` | 判断旧确认事务是否已终止的可验证证据之一 | I-04 |
| 中断不确定 | Interrupted Uncertain | `INTERRUPTED_UNCERTAIN` | 无法证明旧事务已终止时的保守状态 | I-04 |
| 来源漂移 | Source Drift | — | 生成或确认期间正式数据版本变化，导致方案不可确认 | I-03、U-07 |
| 确定性回退 | Deterministic Fallback | — | provider 不可用时由确定性规划器产出结构合法方案 | `D-2026-11-04-02` |
| 时区 | Time Zone | IANA | 用户级 IANA 时区，默认 `Asia/Shanghai`；时间点存 UTC，纯日期不平移 | U-02 |

## 4. 测试、证据与状态词

| 中文 | English | 取值/缩写 | 含义 | 权威出处 |
| --- | --- | --- | --- | --- |
| 通过 | Pass | `Pass` | 有命令、日志、前后快照支撑的通过 | `docs/testing/STRATEGY.md` §10 |
| 失败 | Fail | `Fail` | 可复现的失败，含最小复现 | 同上 |
| 待定 | Pending | `Pending` | 前置未满足，**不等于通过** | 同上 |
| 未验证 | Not Verified | `Not Verified` | 因环境/工具限制未执行，必须写明卡点 | 同上 |
| Mock 模式 | Mock Mode | `Mock` | 前端不接真实 API，用本地演示事实；不得用于 Confirm Apply 的 Pass | `docs/design/frontend-ia.md` |
| API 模式 | API Mode | `API` | 前端接真实后端与真实库 | 同上 |
| 接口级证据 | Interface-level Evidence | — | 以真实 API 请求/响应与库状态替代人工 UI 点检；需显式标注 | `D-2026-11-04-01` |
| 准入 | Allow | `ALLOW` | 允许开展 | `docs/ai/GOVERNANCE.md` |
| 有条件准入 | Conditional | `CONDITIONAL` | 满足附加条件才允许 | 同上 |
| 禁止 | Block | `BLOCK` | 不得开展；生产/共享环境当前保持此状态 | 同上 |
| 延迟百分位 | Latency Percentile | `p95` | 关键端点延迟基线口径，见性能证据 | `docs/testing/evidence/` |
| 夏令时 | Daylight Saving Time | `DST` | 时区投影边界用例，含翻转日 | `D-2026-11-03-12` |

## 5. 技术缩写

| 缩写 | 全称 | 在本仓库的含义 |
| --- | --- | --- |
| API | Application Programming Interface | HTTP JSON 接口，契约见 `docs/design/api-skeleton.md` |
| OpenAPI | OpenAPI Specification | FastAPI 自动生成的接口描述；对外契约实测 30 路径 / 36 操作（本机 `demo` 2 条另计为 32/38） |
| ORM | Object-Relational Mapping | SQLAlchemy 2 映射层 |
| ADR | Architecture Decision Record | 见 §1 |
| CSRF | Cross-Site Request Forgery | 双提交 Cookie 令牌：`XSRF-TOKEN` Cookie 与 `X-XSRF-TOKEN` 请求头同值；写请求校验 |
| ULID | Universally Unique Lexicographically Sortable Identifier | 对外 `public_id` 形态之一 |
| TIMESTAMPTZ | Timestamp with Time Zone | PostgreSQL 时间点列类型 |
| p95 | 95th Percentile | 延迟分位 |
| CI | Continuous Integration | `.github/workflows/ci.yml`：后端 ruff + pytest、前端 test + build |
| E2E | End-to-End | 浏览器全链路；当前受环境限制为 `Not Verified` |
| SPA | Single Page Application | React + Vite 前端形态 |
