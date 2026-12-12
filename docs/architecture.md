# GoalRoute 系统架构设计

> 状态：**已吸纳获批架构决策，冻结为正式基线**
> 日期：2026-10-24
> 本次任务角色：Software Architect；范围限于架构设计，不包含业务代码、数据库迁移或正式 API 契约。
>
> **实施基线说明（2026-11-04）**：`D-2026-11-03-10` 已将数据库目标基线由 MySQL 改为 **PostgreSQL 16（本机开发）**。本文 §2–§10 保留 2026-10-24 冻结时的 MySQL 措辞作为历史基线；§11 起描述当前真实实现，一律以 PostgreSQL 16 为准。

## 1. 依据、范围与证据状态

本稿依据 [AGENTS.md](../AGENTS.md)、[开发流程](ai/WORKFLOW.md)、[R1–R12 需求归档](requirements.md)、[项目简述](00-project-brief.md)、[v7 选题报告](thesis/proposal/毕业设计选题报告_v7.docx)、[v7 答辩提纲](thesis/proposal/毕业设计选题答辩提纲_v7.docx)、[GitHub 候选项目评估](research/github-evaluation.md)和已接受的 [ADR-0001](decisions/0001-stack-and-reuse-decisions.md)、[ADR-0002](decisions/0002-request-and-agent-execution-proposal.md)、[ADR-0003](decisions/0003-modular-monolith-and-single-database.md)、[ADR-0004](decisions/0004-persisted-proposals-and-confirmation.md)、[ADR-0005](decisions/0005-source-of-truth-and-readback.md)。需求归档沿用 v7 与已确认项目简述的范围；未细化规则和未完成技术验证仍按其状态处理，不擅自扩展需求。

标记说明：**【基线】**为已确认需求或已接受 ADR 的架构选择；**【待细化】**为不改变已批准边界、需在数据模型/API/智能体规格中定稿的规则；**【待验证】**为尚未通过真实环境试验的技术假设。此文只设计完整系统的形态；阶段交付仍按项目简述的 2026-11-13 原型、2026-12-18 一期、2027-01-17 完整系统执行。

## 2. 架构目标与需求摘要

### 2.1 核心功能需求【基线】

| 领域 | 必须支持的行为 |
| --- | --- |
| 账号与目标 | 注册、登录、退出、个人数据隔离；目标分类、优先级、截止时间、每周可投入时间、完成标准、筛选与详情。 |
| 阶段任务与执行 | 阶段及任务/子任务；任务状态、期限、优先级、预计投入、完成条件；用户记录实际投入、完成内容和受阻原因。重新规划保留已完成任务及原执行记录。 |
| 智能体规划与调整 | 读取最新业务状态，调用任务查询、可用时间计算、排期检查等只读工具；针对初始计划或受阻、延期、时间变化生成可编辑的结构化建议，展示新增、保留、修改及关键字段差异。 |
| 受控确认 | 用户预览并明确确认后，后端重查归属、状态、期限、每周时间及方案有效性；原子写入、重新查询核对并留痕。未确认、被拒绝、工具或校验失败时，原业务任务不变。 |
| 展示与跟进 | 列表、看板、日历共享任务数据；页面按期限和状态计算提醒；统计完成率、状态、逾期数和计划/实际投入；保存会话及计划、工具、确认、变更历史，新会话按最新业务状态继续。 |

### 2.2 非功能要求与约束

| 类型 | 要求或架构含义 | 状态 |
| --- | --- | --- |
| 数据正确性 | 业务写入与语义化变更记录同事务；各视图从同一持久化事实计算，不维护独立任务副本。 | 【基线】 |
| 权限与安全 | 所有用户数据查询、修改和会话访问均按当前用户归属校验；密钥、凭据及真实用户数据不得入库代码仓库。 | 【基线】 |
| 可追溯、可测试 | 可重现计划来源、工具结果、确认者、变更前后和失败原因；pytest 覆盖权限、工具失败、未确认不变、确认一致等关键路径。 | 【基线】 |
| 可部署与维护 | React/TypeScript/Vite/Ant Design/FullCalendar/ECharts；FastAPI/Pydantic/SQLAlchemy/Alembic/MySQL；Docker Compose。面向个人开发，控制部署与认知成本。 | 【基线】 |
| 模型可替换 | 模型供应商、地址和名称经配置注入；业务逻辑不绑定某一供应商。 | 【基线，ADR-0001】 |
| 性能、可用性 | 页面和建议生成应可用于毕业设计演示；当前没有已批准的并发量、延迟、SLA 数值，不凭空设定指标。 | 【待验证】 |
| 隐私 | 发送给模型的目标、任务和记录只取完成当前建议所需字段；具体第三方数据处理与保留期限需随供应商确定。 | 【待细化】 |

目标用户是**个人用户角色**，但系统支持多个账号，因此任何“个人使用”都不等于可以省略账号间数据隔离。原生移动端、团队协作、自动活动采集、后台主动推送、外部日历同步、游戏化和复杂优化引擎不在当前范围【基线】。

## 3. 方案比较与推荐

| 方案 | 优点 | 代价与风险 | 判断 |
| --- | --- | --- | --- |
| **模块化单体：单一 FastAPI 应用内按业务模块分层，React 单页前端，MySQL 单一业务库** | 与既定技术栈完全贴合；本地和 Compose 易启动；任务与审计事务边界清楚；个人开发易调试。 | 模块边界要靠代码组织与测试维持；模型调用耗时按 ADR-0002 处理。 | **已接受【ADR-0003】**。只有真实瓶颈出现再评估拆分。 |
| 多服务：账号、任务、智能体等拆成多个服务 | 独立部署、按服务扩容。 | 多服务通信、分布式一致性和运维开销显著增加；确认写入和跨视图一致性更难验证。 | 当前不采用。 |
| 整体二开：在现成任务管理系统或智能体平台上二开 | 现成功能较多。 | 栈及许可证常与基线不符，核心确认流程与业务数据所有权难以掌控；具体评估见候选项目报告。 | 当前不采用整套系统/平台。 |

已接受 **模块化单体 + 依赖和小片段复用【决策 A，ADR-0003】**。前后端仍是两个部署组件；“单体”专指后端业务服务。确认流程放在后端应用与数据库状态中，模型只负责读取、调用只读工具和生成建议，不直接操作 ORM 或数据库。当前不引入消息队列、工作流引擎、缓存副本或后台提醒服务；长模型调用执行边界见 ADR-0002。

### 3.1 整体架构图

```mermaid
flowchart LR
    U[个人用户] --> UI[React + TypeScript + Vite<br/>Ant Design 页面]
    UI --> V[列表 / 看板 / FullCalendar 日历<br/>ECharts 统计 / 建议差异预览]
    UI --> API[FastAPI HTTP API<br/>认证、归属校验、请求校验]
    API --> APP[应用服务 / 用例层]
    APP --> G[目标、阶段、任务、执行记录]
    APP --> P[建议与确认流程]
    APP --> Q[只读视图、提醒与统计查询]
    APP --> H[会话、工具及变更历史]
    P --> T[只读业务工具与排期规则]
    P --> A[Pydantic AI 适配层]
    A --> M[可配置的大模型接口]
    G --> DB[(MySQL 单一业务数据源)]
    P --> DB
    Q --> DB
    H --> DB
    T --> Q
    DEV[开发 / 部署迁移步骤] --> AL[Alembic]
    AL --> DB
```

部署边界【基线】：Compose 管理 Web 前端、FastAPI 后端和 MySQL；是否另设反向代理以最终部署环境决定。浏览器只调用后端 API，不连接 MySQL 或模型供应商。模型密钥仅在后端运行环境配置。图中只读工具经查询投影/统一只读路径访问 MySQL，必须按当前认证用户过滤；`T --> Q` 不代表工具可绕过应用权限校验。

## 4. 模块职责、依赖与边界

| 模块 | 职责 | 允许依赖 | 边界 |
| --- | --- | --- | --- |
| 身份与用户 | 账号注册/登录/退出、认证上下文、归属校验。 | 用户持久化；其他用例读取当前用户身份。 | 不以客户端传入的 `user_id` 代替已认证身份。 |
| 目标与任务 | 目标、阶段、任务的生命周期和直接编辑；状态、期限、完成条件等规则。 | 身份、任务仓储、变更记录。 | 所有修改经后端用例；完成任务及执行记录不可因重排被覆盖。 |
| 执行记录 | 记录实际投入、完成内容、受阻原因及用户确认时间。 | 身份、目标与任务、记录仓储、变更记录。 | 执行记录作为事实保留；进度/统计由事实计算。 |
| 规划建议 | 构造当前上下文、调用只读工具、校验结构化模型输出、保存待审方案及差异。 | 身份、目标/任务/执行的统一只读查询、排期规则、模型适配、历史。 | 工具按当前认证用户过滤；无正式业务数据写权限；前端可编辑建议但不能直接写任务。 |
| 确认应用 | 校验用户与方案、重新读取业务状态和排期、检查冲突，在单一事务中写入任务、确认结果与变更记录，提交后从主库回读核对。 | 身份、目标与任务、建议、变更记录、数据库事务。 | 唯一的“建议变成业务数据”入口；同一方案并发确认最多一次有效变更；模型输出不可信。 |
| 会话与历史 | 保存会话、方案生成与工具调用结果、确认/拒绝、语义化变更记录，支持追溯。 | 身份、业务实体标识、数据库。 | 会话文本不是任务真相；新会话重新查询当前业务状态。 |
| 查询投影 | 从目标、任务、执行记录计算进度、列表/看板/日历、页面提醒和统计。 | 当前用户授权的业务实体只读查询。 | 每条读取路径校验归属；不单独维护可写任务副本；待审建议不代替正式状态。 |

依赖方向【基线】：HTTP 路由只做输入与认证上下文转换 → 应用用例执行业务规则 → 仓储访问 MySQL；模型适配器只能向应用层返回建议。单个同步事务由同一工作线程内的应用用例管理；会话不跨线程共享。异步模型等待不持有数据库会话，异步端点的同步数据库函数交线程池执行，且各自在执行线程内创建和关闭短会话【ADR-0002】。按既有模块组织代码，无需增加通用仓储框架或事件总线。

## 5. 核心业务数据流

### 5.1 用户直接编辑与执行记录

1. 前端提交目标、任务修改或执行记录；后端从认证上下文确定用户，并校验关联目标/任务归属及字段约束。
2. 应用用例在事务内写入业务事实与语义化变更记录；提交前检查关联关系和状态规则。
3. 提交后各视图从主 MySQL 的正式业务数据重新查询。目标进度由任务状态计算，投入统计由任务预计投入及执行记录计算，提醒由期限和状态计算；刷新接口、计算公式和时间口径在 API/数据模型设计中定稿【待细化】。

### 5.2 智能体提出方案、用户确认

```mermaid
sequenceDiagram
    actor User as 用户
    participant Web as 前端
    participant API as FastAPI 应用
    participant DB as MySQL
    participant Agent as 模型适配层
    User->>Web: 请求初始计划或调整
    Web->>API: 提交目标与意图
    API->>DB: 短会话按当前用户读取快照并登记生成尝试
    DB-->>API: 业务 DTO；关闭会话
    API->>Agent: 异步等待模型；工具经用户过滤的只读路径
    Agent->>API: 结构化建议及工具结果
    API->>API: 结构校验、规则预检查、生成差异
    API->>DB: 新短会话校验尝试状态并保存待审方案
    API-->>Web: 展示新增、保留、修改与字段差异
    User->>Web: 编辑方案并明确确认
    Web->>API: 提交方案标识及最终编辑内容
    API->>DB: 开启确认事务，重读并检查归属、来源版本与业务约束
    alt 无效或冲突
        API->>DB: 回滚确认事务
        API-->>Web: 返回冲突或校验错误；原任务不变
    else 校验通过
        API->>DB: 同一事务写任务 + 审计 + 确认结果并提交
        API->>DB: 以新短会话从主库回读正式数据
        API-->>Web: 返回已确认结果与当前数据
        Web->>API: 刷新列表、看板、日历、提醒、统计
    end
```

确认流程【基线，ADR-0004】：持久化待审方案及来源修订信息；确认应用在同一事务中检查当前用户归属、来源版本、任务状态、期限、每周可投入时间及最终编辑内容，正式修改任务并写审计与确认结果。同一方案即使并发确认也最多产生一次有效业务变更。确认幂等键作用域为当前用户 + 方案 ID + 确认操作，同键同内容返回既有状态/结果，同键不同内容报冲突；不同键竞争已应用方案返回“方案已应用”，不重复写入。来源变化或规则不通过均不写任务。提交后以新短会话从主库回读正式数据；回读失败报告“结果待核对”，按确认记录恢复查询，不误称回滚。具体锁、唯一约束、内容指纹和 HTTP 响应字段在详细设计中定稿【待细化】；真实 MySQL 并发与故障路径【待验证】。

规划生成执行【基线，ADR-0002】：生成请求采用有界长 HTTP 调用；同步数据库函数在线程池的执行线程内创建、使用、关闭短 `Session`，模型异步等待期间不持有会话或事务。尝试状态至少区分运行中、待审、失败、超时、取消；只读工具从认证上下文取得用户身份，经统一查询路径做归属过滤。120 秒是待验证的总时限起始参数；取消是尽力取消，客户端断线或进程重启不保证后台续跑。状态在正常退出、超时查询及启动恢复检查时收敛；超时或取消后的模型输出不得成为待审方案。生成请求去重与方案确认幂等分别处理。具体请求、状态和错误 DTO【待细化】，真实模型与部署链路【待验证】。

工具失败、模型输出无效、用户拒绝、取消、超时或尚未确认时，**目标/阶段/任务/执行记录不改变**。允许保存过程记录以便追溯；它与正式业务状态严格区分。任何模型调用都不能绕过确认应用修改正式业务数据。重新规划时已完成任务和原执行记录保持原样；“保留”也必须在差异中明确展示。

### 5.3 跨会话跟进

新会话加载用户授权范围内的会话历史摘要及**最新**目标、任务、执行记录；历史对话只提供上下文，不覆盖当前持久化业务状态。模型若给出与当前状态矛盾的建议，由结构校验和确认时的后端复核阻断。【待细化】上下文截取与摘要规则后续在智能体规格中定义。

## 6. 数据库与 API 总体原则

### 6.1 数据库蓝图原则

- **单一事实来源【基线，ADR-0005】**：MySQL 存用户、目标、阶段、任务、执行记录、会话、建议与过程记录、语义化变更历史。正式业务视图只从已确认的业务事实查询或即时计算；待审方案不参与正式进度、提醒或统计，不建立独立可写任务副本。
- **模型分离【ADR-0001】**：SQLAlchemy 2.0 声明式持久化模型与 Pydantic 请求、响应、智能体方案模型分离；Alembic 管理结构变更。
- **归属与关联【基线，ADR-0005】**：用户拥有目标；阶段与任务从属于目标；执行记录、会话、方案和变更历史均可追溯到用户与相关目标/任务。所有按 ID、集合、统计、跨会话、模型只读工具及确认回读路径都从当前认证用户上下文执行归属与权限过滤，不能只依赖前端筛选或模型提供的 `user_id`。
- **保留与审计【基线】**：执行记录和已完成任务在重排中保留；语义化变更记录包含实体/ID、变更前后快照、来源、关联方案、操作人、时间与原因，随业务写入同事务提交。计划生成、工具调用与确认过程另行留痕。
- **一致性【基线，ADR-0004/0005】**：待审方案保存来源版本/修订信息；同一事务内检查版本、执行正式修改并写审计与确认结果；提交后新短会话从主库回读。为归属外键、常用筛选与期限查询规划索引。删除策略、任务层级表达、时间单位、时区、进度计算口径及历史保留期留待数据模型评审【待细化】，不在此稿擅定表结构。

### 6.2 API 原则

- 使用面向资源与用例的 HTTP API：账号、目标、阶段/任务、执行记录、查询统计/提醒、会话、建议生成/预览、方案确认/拒绝。**建议生成与确认是不同操作**，不存在模型直写任务的通用接口。
- 每个用户数据请求由后端认证上下文绑定用户；目标、任务、记录、会话、方案、统计和工具查询均校验归属与权限。请求和响应采用独立 Pydantic DTO；不得直接返回 ORM 实体或密钥、模型凭据。
- 统一表达字段错误、归属不符、方案过期/冲突、模型或工具失败、确认失败。对列表提供稳定排序和分页；时间字段使用明确时区约定【待细化】。
- 修改操作应明确状态前提；方案确认使用方案 ID、最终编辑版本和作用于当前用户 + 方案 ID + 确认操作的幂等键【基线，ADR-0004】。相同键的内容一致性、并发竞争、冲突与“结果待核对”语义见 ADR-0004。API 契约在详细设计中细化路径、字段、HTTP 状态码与认证载体【待细化】。
- 图表、看板、日历、提醒的查询接口使用相同正式业务事实和一致的状态/日期定义；成功确认后前端以服务端从主库回读的正式数据为依据，再重新请求相关视图。未经确认的建议只能标记为待审，不可替代正式状态【基线，ADR-0005】。

## 7. GitHub 候选项目的复用与集成

以下以[评估报告](research/github-evaluation.md)及已接受的 ADR-0001 为准；评估中的安装/构建结果不等于 GoalRoute 集成已通过。

| 候选 | 本系统用法 | 集成边界与验证 |
| --- | --- | --- |
| Pydantic AI | 已批准作为智能体依赖，优先 slim + 所选 provider 扩展；封装在模型适配层。 | 已验证测试模型的工具与结构化输出；真实供应商多步调用【待验证】。 |
| Ant Design 6、FullCalendar 7、ECharts 6 | 已批准的前端组件/视图依赖；同一任务 API 数据映射成列表、看板、日历和统计。 | 组合构建已验证；FullCalendar 7 运行时事件渲染与拖拽【待验证】，不通过再按 ADR 复核 v6 回退。 |
| Full Stack FastAPI Template | 只借鉴后端组织、认证、配置、测试及 Compose 的小片段，并记录 MIT 来源。 | 不整体移植；其 PostgreSQL、SQLModel、Radix/Tailwind 与基线不符；改造后的 MySQL 运行【待验证】。 |
| ECharts 示例等许可允许的片段 | 仅在确有页面需要时局部借鉴，并保存来源/许可证。 | 不以示例数据代替真实统计口径。 |
| Leantime、Vikunja、Plane、OpenProject、Kimai、AppFlowy、PLANKA、无许可证学习项目等 | 仅作流程或交互设计参考；按评估结论不复制代码。 | 尤其避免引入第二套任务数据和与基线冲突的栈。 |
| LangGraph、Dify、工作流平台、SQLAlchemy-Continuum、APScheduler、OR-Tools | 当前不纳入主架构。 | 仅在确认流复杂度、审计深度、主动提醒或排期规则出现新需求时重新评估。 |

## 8. 架构风险、验证计划与待确认假设

| 优先级 | 风险/假设 | 本稿处理与验证点 |
| --- | --- | --- |
| 高 | 模型真实工具调用和结构化输出不稳定。 | 只读工具、结构校验、失败不改任务；原型期用真实可用模型验证多步调用及失败路径，供应商仍待定。 |
| 高 | 有界长 HTTP 请求可能超时、断线或留下运行中状态。 | ADR-0002 规定总截止时间、有限重试、尽力取消、状态查询与启动恢复收敛；120/150 秒参数及异常终止行为须在真实模型和部署链路下验证。 |
| 高 | 旧方案覆盖用户后续修改，或重复确认。 | ADR-0004 已规定来源修订、同事务检查与最多一次有效写入；真实 MySQL 下验证并发确认、过期方案、提交后响应丢失。 |
| 高 | 权限遗漏导致跨账号读取或写入。 | 所有直接查询、统计、工具与回读路径按当前用户归属过滤；负例覆盖目标、任务、执行记录、会话、方案和只读工具。 |
| 高 | 事务提交后各视图数据不一致。 | ADR-0005 要求从主库回读正式数据并写后重取各视图；测试列表、看板、日历、提醒和统计的同口径查询。 |
| 中 | FullCalendar 7 运行时行为尚未验证。 | 原型期验证事件呈现、日期处理和拖拽；需要回退时更新 ADR。 |
| 中 | MySQL 驱动及 SQLAlchemy/Alembic 在选定 Python 环境的组合未在本项目验证。 | 搭建阶段用真实 MySQL 验证迁移、短会话线程边界、连接池、事务和写后新会话回读；不照搬模板的 PostgreSQL 配置。 |
| 中 | 发送目标/执行信息到模型涉及第三方处理。 | 仅传必要字段；供应商定版时确认数据处理、凭据与日志保留策略。 |
| 中 | R1–R12 已归档，细则尚未定稿。 | `docs/requirements.md` 已列明任务层级、进度/统计、提醒阈值、时区、删除策略等后续决策点；详细设计逐项关闭，不在架构阶段擅定。 |

## 9. 已接受的 ADR 与实施边界

本节记录已获项目负责人批准的架构决策，详细依据、备选方案及后果见各 ADR；接受决策不等于技术验证已通过。ADR-0001 的技术栈与复用约束继续有效，未重新决策。

| 决策 | 状态与架构约束 | 详细记录 |
| --- | --- | --- |
| 执行模型 | **Accepted**：同步 SQLAlchemy、线程内短会话；规划生成异步等待模型，数据库函数在线程池执行；长 HTTP 请求不保证后台续跑。120 秒为待验证起始参数。 | [ADR-0002](decisions/0002-request-and-agent-execution-proposal.md) |
| A 模块化单体 | **Accepted**：单一 FastAPI 业务服务与单一 MySQL 业务库，沿用 §4 模块边界。 | [ADR-0003](decisions/0003-modular-monolith-and-single-database.md) |
| B 待审方案与确认 | **Accepted，附实施约束**：持久化方案；确认键按用户 + 方案 + 操作作用域并校验内容；同一方案并发最多一次有效写入；来源检查、业务修改、审计、确认结果同事务；冲突/失败/重复响应明确；模型无直写通路。 | [ADR-0004](decisions/0004-persisted-proposals-and-confirmation.md) |
| C 同源查询与回读 | **Accepted**：所有读取路径校验用户归属；待审方案不代替正式状态；提交后新短会话从主库回读；前端以服务端正式数据展示并刷新各视图。 | [ADR-0005](decisions/0005-source-of-truth-and-readback.md) |

上述状态由项目负责人 2026-10-24 的批准决定支持。具体表结构、API 契约、指标公式和时区规则仍属详细设计；真实 MySQL、模型及部署链路的表现仍属【待验证】。

## 10. 基线冻结条件与下一步

R1–R12 已归档并能追到模块与数据流；A/B/C、执行模型已按批准意见形成 Accepted ADR；模型无直写通路、失败不改正式业务数据、确认同事务、提交后回读及同源视图的边界已写明。文档层面未发现尚未关闭的架构阻断项，**本稿已按文首状态冻结为正式架构基线，不再处于“候选稿”阶段**。

详细设计阶段依次细化数据模型、差异与确认 API 契约、智能体工具规格、认证载体、时间/时区和统计口径。原型/搭建阶段验证真实 MySQL 的线程内短会话、事务与并发确认，真实模型的工具调用与结构化输出，有界长请求的超时/取消/异常终止状态收敛、部署链路等待时间，以及 FullCalendar 运行时行为。验证若证伪已接受方案的关键假设，应提出修订 ADR 请项目负责人裁定，不自行扩展架构或需求。

## 11. 当前真实实现架构（2026-11 原型）

> 本节描述**代码里实际存在**的结构，不是 §3 的理想分层。文档与实现的差异列入 [架构一致性审查](design/architecture-consistency-audit.md)，由各实现线处理。所有路径以仓库根为基准。

### 11.1 分层与真实文件路径

```mermaid
flowchart TB
    subgraph FE["前端 frontend/"]
        MAIN["src/main.tsx<br/>按 __DATA_SOURCE__ 选择 Provider"]
        PAGES["src/pages/*.tsx<br/>Goals / GoalDetail / GoalNew / Tasks / Planning / Execution / Calendar / Dashboard"]
        STORE["src/store.tsx<br/>StoreApi 统一接口"]
        MOCK["src/mock/store.tsx<br/>src/mock/engine.ts<br/>内存事实与本地投影"]
        APISTORE["src/api/store.tsx<br/>DTO→视图状态"]
        ADAPTER["src/api/adapter.ts<br/>DTO ↔ 前端类型"]
        CLIENT["src/api/client.ts<br/>fetch + CSRF + Idempotency-Key + 错误信封"]
        SOURCE["src/data/source.ts<br/>构建期 __DATA_SOURCE__"]
    end

    subgraph BE["后端 backend/app"]
        ROUTER["api/router.py<br/>/api/v1 聚合"]
        DEPS["api/deps.py<br/>Session Cookie + CSRF + 身份解析"]
        ROUTES["api/routes/<br/>auth / goals / tasks / planning / proposals / confirm / health / diagnostics"]
        PLANNING["services/planning.py<br/>快照 capture_source / 命令校验 / 差异"]
        PROVIDERS["services/providers.py<br/>PlanProvider 协议 + 确定性回退"]
        CONFIRM["services/confirm.py<br/>幂等登记 / 锁 / 确认事务 / 回读"]
        MODEL["models/entities.py<br/>SQLAlchemy 2.0 声明式模型"]
    end

    DB[("PostgreSQL 16<br/>users / auth_sessions / goals / stages / tasks<br/>execution_logs / planning_attempts / proposals<br/>confirmation_executions / goal_audits")]

    MAIN --> SOURCE
    MAIN --> STORE
    PAGES --> STORE
    STORE --> MOCK
    STORE --> APISTORE
    APISTORE --> ADAPTER
    APISTORE --> CLIENT
    CLIENT -->|"HTTP /api/v1"| ROUTER
    ROUTER --> DEPS
    ROUTER --> ROUTES
    ROUTES --> PLANNING
    ROUTES --> PROVIDERS
    ROUTES --> CONFIRM
    ROUTES --> MODEL
    PLANNING --> MODEL
    CONFIRM --> MODEL
    MODEL --> DB
```

**读法**：前端只有 `api/client.ts` 一个 HTTP 出口；页面只依赖 `StoreApi`，不直连 fetch。后端路由同时承担 HTTP 适配与部分领域规则，`services/` 是事实上（而非目录约定上的）领域层；`app/modules/*` 目前是空包。数据访问统一经 `models/entities.py` 的 ORM 模型。

### 11.2 生成方案与差异预览

```mermaid
sequenceDiagram
    autonumber
    actor U as 用户
    participant W as 前端 PlanningPage
    participant C as api/client.ts
    participant R as routes/planning.py
    participant DB as PostgreSQL
    participant P as services/providers.py
    participant PL as services/planning.py

    U->>W: 点击"生成方案"
    W->>C: POST /goals/{goalId}/planning-attempts<br/>clientRequestId + mode + intent
    C->>R: 带 CSRF 的请求
    R->>DB: 读取 goal（user_id 过滤）
    R->>DB: 按 goal_id + clientRequestId 查重
    alt 同键不同指纹
        R-->>C: 409 GENERATION_REQUEST_CONFLICT
    else 同键同指纹
        R->>DB: _converge 收敛 RUNNING 尝试
        R-->>C: 200 既有 attempt
    else 首次
        R->>DB: INSERT planning_attempts(status=RUNNING)<br/>commit #1
        R->>PL: capture_source(goal) 生成快照
        R->>P: generate_plan(settings, goal, snapshot)
        P-->>R: commands + diffs + provider 标签
        alt provider 失败
            P-->>R: 回退 design_plan(deterministic)
        end
        R->>DB: CAS 更新 attempt RUNNING→PENDING_REVIEW<br/>条件含 source revision EXISTS
        alt CAS 失败（取消/超时/版本变化）
            R->>DB: rollback + _converge
            R-->>C: 200 收敛后的状态
        else CAS 成功
            R->>DB: INSERT proposals(PENDING_REVIEW,<br/>source_version, snapshot, commands, diffs)<br/>commit #2
            R-->>C: 201 attempt(proposalId)
        end
    end
    C-->>W: adapter 映射后展示差异
```

**实现事实**：生成在 HTTP 请求内同步执行（`routes/planning.py:162-280`），一次请求内至少两次提交（`:204`、`:230`、`:278`）；provider 由 `services/providers.py:241-279` 选择，失败回退确定性 planner 并在方案摘要中留下 `deterministic(fallback=...)`。快照与命令/差异构造在 `services/planning.py`，差异仅作为预览，不进入正式任务。

### 11.3 确认应用（幂等 + 乐观锁 + 租约 + 终态守卫）

```mermaid
sequenceDiagram
    autonumber
    actor U as 用户
    participant W as 前端 PlanningPage
    participant C as api/client.ts
    participant R as routes/confirm.py
    participant S as services/confirm.py
    participant DB as PostgreSQL

    U->>W: 点击"确认应用"
    W->>C: POST /proposals/{id}/confirm<br/>Idempotency-Key + proposalRevision<br/>+ sourceVersion + 完整命令
    C->>R: 带 CSRF 与幂等键
    R->>S: run_confirmation(...)
    S->>DB: 短会话读取 proposal 归属（user_id 过滤）
    S->>DB: register：INSERT confirmation_executions<br/>status=PROCESSING, lease_expires_at=now+60s<br/>唯一作用域 user+proposal+operation+key
    alt 已存在同键记录
        S->>S: replay：比对 request_fingerprint
        S-->>R: 同内容返回既有结果 / 不同内容 409
    else 新记录
        S->>DB: 开启确认事务
        S->>DB: pg_try_advisory_xact_lock(goalroute.confirm:proposal)
        alt 锁未获得
            S-->>R: 409 CONFIRMATION_IN_PROGRESS
        end
        S->>DB: SELECT proposal FOR UPDATE
        S->>S: 终态守卫：APPLIED→409；非 PENDING_REVIEW→409
        S->>S: proposalRevision / sourceVersion / 内容指纹校验
        S->>DB: SELECT goal FOR UPDATE
        S->>S: goal.revision == proposal.source_version 才继续
        S->>S: has_effective_change 校验（否则 422）
        S->>S: capture_source + evaluate_commands 复算差异
        S->>DB: _apply_commands 写 stage/task
        S->>DB: CAS：goals.revision = revision + 1
        S->>DB: proposal→APPLIED；execution→SUCCEEDED
        S->>DB: commit（业务写入 + 审计 + 确认记录同事务）
        alt 事务内失败
            S->>DB: 回滚
            S->>DB: _persist_failure 新短事务写 BUSINESS_FAILED / FAILED_ROLLED_BACK
        end
        S->>DB: _finalise：新短会话回读正式数据
        alt 回读成功
            S-->>R: 200 APPLIED
        else 回读失败
            S-->>R: 202 RESULT_PENDING_CHECK
        end
    end
```

**实现事实**：幂等登记在 `services/confirm.py:105-137`；确认事务在 `:300-439`；失败记录独立短事务在 `:442-461`；回读在 `:642-704`；恢复/重放在 `:219-297`、`:707-743`。锁为事务级 advisory lock，租约 60 秒且不续租；版本推进用 `WHERE revision = source_version` 的条件更新、受影响行数必须为 1。前端必须原样提交命令字段，裁剪会触发 `409 CONFIRMATION_CONTENT_MISMATCH`。

### 11.4 任务状态流转、执行记录与投影

```mermaid
stateDiagram-v2
    [*] --> TODO
    TODO --> IN_PROGRESS
    TODO --> BLOCKED
    IN_PROGRESS --> TODO
    IN_PROGRESS --> BLOCKED
    IN_PROGRESS --> COMPLETED
    BLOCKED --> TODO
    BLOCKED --> IN_PROGRESS
    COMPLETED --> TODO: 显式 REOPEN
    COMPLETED --> [*]
```

状态机在 `api/routes/tasks.py:46-51` 定义，`PATCH /tasks/{taskId}`（`:205-315`）先按 `Task`→`Goal` 顺序加锁，校验 `sourceVersion == goals.revision`，同事务内 `goals.revision += 1` 并写 `GoalAudit`。执行记录写入在 `routes/tasks.py:339-433`，带独立幂等键与 `goals.revision` 推进；U-10 更正走独立的 PATCH 路径（`:435+`）并保留审计。

```mermaid
flowchart LR
    T[("tasks<br/>execution_logs<br/>goals")] --> S["GET /goals/{goalId}/stats<br/>goals.py:293-348"]
    T --> K["GET /goals/{goalId}/calendar<br/>goals.py:350-431"]
    T --> D["GET /goals/{goalId}<br/>goals.py:587+"]
    S --> S1["完成率 / 状态计数 / 逾期<br/>计划 vs 实际分钟"]
    K --> K1["事件列表 + 周一为起点的周负载<br/>isOverdue / isDueSoon"]
    D --> D1["阶段树 + 任务 + 执行记录<br/>goals.py:587+"]
```

**实现事实与口径**：统计当前把"今天"固定为 `Asia/Shanghai`（`goals.py:47,323`），日历按 `query > user.timezone > Asia/Shanghai` 解析（`:67-95,364,380`）；两者目前存在口径分叉，已列入一致性审查。统计与日历都不读取 proposal，待审方案不参与正式视图。两个投影都整表加载该目标的全部任务/记录（`:306-311`、`:375-377`），在万级任务下需改为聚合查询或分页。

## 12. 边界与不变式

### 12.1 域内不变量（必须由后端强制，前端校验不算数）

| ID | 不变量 | 强制位置 | 违反后果 |
| --- | --- | --- | --- |
| I-01 | 正式目标/阶段/任务的唯一写入口是 Confirm Apply；生成、预览、模型 provider 均无正式写入通路 | `routes/confirm.py` → `services/confirm.py` | 方案与实际不一致，审计断裂 |
| I-02 | 确认必须在**同一事务**内完成：来源校验、业务写入、`goals.revision + 1`、审计、方案终态、确认记录 | `services/confirm.py:328-429` | 部分写入或版本漂移 |
| I-03 | 同一方案并发确认最多一次有效变更；靠锁 + 条件更新 + 唯一约束，不靠前端禁用按钮 | `:329-340`、`:394-402`、`confirmation_executions` 唯一约束 | 重复任务/重复审计 |
| I-04 | 同键同内容可重放，同键不同内容必须冲突；幂等作用域 = 用户 + 方案 + 操作 | `:105-137`、`:82-95` | 误将不同请求当成重试 |
| I-05 | 已终态方案不得再次应用；`APPLIED` / 非 `PENDING_REVIEW` 一律 409 | `:342-347` | 二次写入 |
| I-06 | 乐观锁：所有正式写路径必须校验并推进 `goals.revision`；条件更新影响行数必须为 1 | `services/confirm.py:394-402`、`routes/tasks.py:206-315,339-433`、`routes/goals.py:185-290` | 丢失更新 |
| I-07 | 方案内容不可在确认时被替换：`summary` + `commands` 必须与持久化内容一致 | `services/confirm.py:358-363` | 用户看到的与实际应用的不同 |
| I-08 | 提交后必须用**新短会话**回读；回读失败只能报"结果待核对"，不得报回滚 | `services/confirm.py:642-704` | 误报事务结果 |
| I-09 | 所有用户数据读写都必须带 `user_id` / 归属过滤；身份只来自服务端 Session | `api/deps.py:57-90`、各路由查询 | 越权读写 |
| I-10 | 待审方案不参与列表、日历、统计、提醒；正式视图只读已确认事实 | `goals.py:292-431` | 建议冒充正式状态 |
| I-11 | 任务状态只能按四态白名单迁移；完成任务需显式 REOPEN 才能回到 TODO | `routes/tasks.py:46-51,245-255` | 非法状态 |
| I-12 | 已完成任务与原执行记录在重排中保留；重排只能通过 KEEP/新增/修改命令表达 | `services/planning.py` 的 KEEP 命令生成、`services/confirm.py` 命令执行 | 破坏历史事实 |

### 12.2 基础设施约束

| 约束 | 现状 | 含义 |
| --- | --- | --- |
| 容器化 | 本机开发一律 Docker（`docker-compose.yml`），PostgreSQL 16 | 不宿主机装运行时；缺环境用容器补齐 |
| 迁移可逆 | Alembic `0001→0004→0001→0004` 已验证可逆 | 每次迁移必须可通过 `downgrade` 回退；生产降级前必须先备份 |
| 密钥 | 仅 `.env` / 环境变量注入；日志脱敏 | 口令、模型 key 不进代码、文档、PR、日志 |
| 事务边界 | 同步短会话，事务不跨 HTTP 请求 | 不允许把 Session 存到 `app.state` 跨请求复用 |
| 能力开关 | `MODEL_PROVIDER` 空/mock 时不发外网请求 | 无 key 时全链路可跑，不伪造真实模型结论 |
| 环境闸门 | 生产/共享环境 BLOCK | 架构文档不得声称已生产部署 |

### 12.3 跨层调用禁止项

1. 路由不得直接拼接 SQL、直接调用 `session.commit()` 承载多步领域写入（当前 `routes/planning.py` 已违反，列入偏差）。
2. 路由不得调用 provider 或模型 SDK；只能经应用服务。
3. `services/` 不得导入 FastAPI 的 `Request`/`Response`/`HTTPException`；错误用 `ApiError`。
4. 前端页面不得直接 `fetch`、不得直接读写 mock 内存事实；只能经 `StoreApi`。
5. 任何层不得信任客户端传入的 `userId`、时间戳或 `sourceVersion` 之外的身份声明。
6. 模型/provider 输出不得直接进入 ORM；必须先过命令结构校验与差异计算。
7. 读路径不得写入，包括"顺手更新统计缓存"；缓存失效必须由写路径或独立任务负责。

## 13. 扩展性设计（面向答辩追问）

原则：**现在不做，但留口**。每项给出可插拔位置、改造成本与触发条件，不画空中楼阁。

| 方向 | 现有接缝 | 触发条件 | 改造步骤 | 成本估计 | 本期 |
| --- | --- | --- | --- | --- | --- |
| 真实模型接入 | `PlanProvider` 协议 + `MODEL_PROVIDER` 配置 + 确定性回退（`services/providers.py:51-279`） | 拿到真实 key 且需要质量结论 | 配置 `MODEL_BASE_URL/NAME/KEY`；用评测集跑合法率与延迟；把 provider 标签写入方案摘要 | 0 代码改动可接 OpenAI 兼容端点；质量评测 1-2 人日 | **留口，不接真 key** |
| 生成异步化 | 已有 `planning_attempts` 状态机、租约、`executor_owner`/`executor_epoch` | 生成耗时超过 HTTP 可接受范围，或需要断线续跑 | 抽出 worker：路由只登记 RUNNING 并投递任务；worker 复用 `_converge` 与 CAS；增加任务队列表或外部队列 | 中（3-5 人日 + 部署一个 worker）；需新增队列抽象 | **不做** |
| 多用户团队协作 | 所有表已有 `user_id` 归属；但没有 `workspace/team` 维度 | 出现共享目标、成员权限 | 增加 `workspaces`、`workspace_members`、资源表加 `workspace_id`；把归属过滤抽象为 `AccessScope`；引入角色（owner/editor/viewer） | 大（2-3 周）；涉及全部读写路径与迁移 | **不做**，仅保留 `user_id` 过滤点 |
| 任务规模到万级 | 统计/日历按 `goal_id` 全量加载；已有 `goal_id` 索引 | 单目标 > 5k 任务或 P95 明显上升 | 统计改 `COUNT/SUM` 聚合；日历按日期范围过滤 + 分页；详情分页；必要时加 `(goal_id, due_date)`、`(goal_id, status)` 复合索引 | 中（2-3 人日）；查询重写 + 索引迁移 | **本期做接口分页/聚合为可选**，先测量 |
| 读写分离 | 单一 `session_factory`；确认事务强依赖主库 | 读请求压垮主库 | 增加只读 engine + `read_session_scope`；读路径显式选择副本；确认后回读仍走主库；处理复制延迟 | 中（3-5 人日）；需证明复制一致性 | **不做**；B 档单机无副本 |
| Redis 缓存/限流 | 当前无 Redis 依赖；路由无全局限流 | 需要跨进程限流、会话黑名单或热点缓存 | 引入 Redis 客户端；限流中间件按 IP/用户；会话撤销可继续用 DB；缓存只做读加速，不做事实源 | 小-中（1-2 人日）；B 档可选项 | **B 档设计，A 档不引入** |
| 对象存储 | 当前无附件/导出 | 需要导出报告或附件 | 抽象 `ObjectStore` 接口（本地目录 / S3 兼容）；只存二进制，不存事实 | 小（1-2 人日） | **不做**，留接口位 |
| 可观测性后端 | 结构化 JSON 日志 + 进程内指标/错误收件箱 | 需要跨重启、跨进程排障与告警 | 日志采集（Promtail/Vector）；Prometheus 指标端点；Grafana 看板与告警规则 | 小-中（1-2 人日部署） | **B 档设计，本期仅本机** |

**明确的"不做"**：多实例/分布式（C 档）、服务拆分、消息队列、工作流引擎、独立物化投影、前端第二份可写任务副本。出现真实瓶颈前不引入。

## 14. 单机生产级（B 档）架构摘要

本期只设计 **B 档：单机生产级**；C 档（多实例/分布式）不在本期范围。B 档在**同一套代码**上通过配置切换，不改接口与不变式。完整组件、验收清单、差距表与资源估算见 [生产就绪设计](design/production-readiness.md) 与 [ADR-0011](decisions/0011-single-machine-production-profile.md)。

关键约束：反向代理与 TLS 终止在应用之外；应用仍是无状态进程，但数据库与 Redis 是单点；备份恢复只能做到"同机可恢复"，整机宕机/磁盘损坏不在自愈范围。不得把 B 档描述成高可用。

## 15. 一致性审查入口

当前实现与冻结基线的偏差、证据行号、严重度与处理归属，见 [架构一致性审查](design/architecture-consistency-audit.md)。架构侧只出清单，不改 `backend/`、`frontend/`、`PROJECT_STATUS.md`、`TASK_LEDGER.md`；由对应实现线在独立分支处理。
