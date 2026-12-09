# GoalRoute API / 后端工程骨架（设计稿）

> 状态：**产品有条件确认 §5.2 路径骨架（2026-11-03）**。本稿修订后，§5.2 可进入 CONDITIONAL **实现准备**讨论；**任何代码 PR 在程序总负责人/产品文档另行发令前仍不得注册这些路由**。程序总负责人 §10 三问裁定仍然有效。ALLOW `backend/` 壳与本文件分开，不在本稿落地。  
> 日期：2026-11-03  
> 角色：GoalRoute 后端  
> 依据：`docs/architecture.md`、ADR-0001～0005、`docs/design/01-proposal-and-apply-contract.md`（Contract v0.1 冻结）、`docs/decisions/detailed-design-decision-log.md`；产品对路径骨架的有条件确认（2026-11-03，见 §11）  
> 范围：**文档-only**。不实现正式 Alembic 迁移、Proposal 持久化或 Confirm Apply（仍 **BLOCK**）。不改 `backend/`，不注册任何路由。  
> 修订：2026-11-03（本修订）写入产品有条件确认：具体路径、已批字段子集、阶段与执行记录只读面、待裁定项、写路径边界，以及认证失败码的 Backend proposal stub（§5.4，非冻结）。同日较早修订写入程序总负责人 §10 裁定。

## 1. 目的

为后续 ALLOW 级工程骨架与 CONDITIONAL 级只读/CRUD 划清：

1. 模块边界与推荐目录（可借鉴 `fastapi/full-stack-fastapi-template` 的组织/Docker/测试习惯，**坚持本仓 ADR**：SQLAlchemy 2.0 + Pydantic 分离、不用 SQLModel、单一 MySQL、无 Redis）。
2. 健康检查，以及有条件确认的账号、目标、任务只读、阶段只读与执行记录只读路径；写路径边界见 §5.2.5。
3. P1 未关项对后端开工的阻塞清单（见 §7）。

本稿不替代 Contract v0.1，也不定稿未批准的 Cookie 时限、CSRF 细节、统计公式等。

## 2. 准入矩阵（摘自决策日志 §6）

| 工作 | 结论 | 本骨架含义 |
| --- | --- | --- |
| 基础工程骨架、前端 Mock | **ALLOW** | 可建 FastAPI 应用壳、Compose、pytest 占位与健康检查（+可选 ready）。ALLOW 期只注册健康检查路由，不注册 BLOCK 路径，也不借壳注册 §5.2。Mock/内存数据仅演示，不作正式业务证据。治理包已在 `main`；ALLOW 壳仍须程序总负责人另行发令，与 §5.2 的实现准备讨论分开（§8、§10）。 |
| 基础 CRUD、只读工具接口、模型适配层 | **CONDITIONAL** | 产品已**有条件确认** §5.2 路径骨架（2026-11-03，§11）。可进入实现准备讨论；**程序总负责人/产品文档另行发令前不注册路由、不写接口**。已确认范围限于 §5.2 的路径与已批字段子集；标为「待裁定」的项不得当成已批。接真实 MySQL 前须验证归属、版本、时区与 Session 边界。`goals.revision` 与语义审计同事务仍 **BLOCK**。 |
| ORM/Alembic 正式迁移 | **BLOCK** | 禁止合入正式迁移与生产表结构，直至 I-05/I-06 等设计缺口关闭。依赖正式迁移的路径不注册路由。 |
| Proposal 生成与持久化 | **BLOCK** | **不注册路由**（禁止 501 stub）。不得实现持久化与生成写路径；Contract 路径仅作文档对照。 |
| Confirm Apply / 幂等与崩溃恢复 | **BLOCK** | **不注册路由**（禁止 501 stub），不得实现正式写入；Contract 路径仅作文档对照。 |
| 完整业务联调 | **BLOCK** | — |

## 3. 模块边界（对齐 architecture §4）

| 包 / 模块 | 职责 | 允许依赖 | 骨架期边界 |
| --- | --- | --- | --- |
| `identity` | 注册/登录/退出、Session 上下文、归属校验 | 用户持久化 | **CONDITIONAL**：U-13 方向为邮箱+密码、Argon2id、HttpOnly Session Cookie、状态变更须 CSRF、登录轮换、退出撤销；认证 Session 表与产品 `agent_sessions` 分表。Cookie 过期、Session 清理、CSRF 机制 **待裁定**。认证失败的状态与错误码见 §5.4 提案，**未冻结**。发令前不注册认证路由。 |
| `goals` | 目标、阶段、任务生命周期与直接编辑 | identity、仓储、审计钩子 | **CONDITIONAL**：路径见 §5.2。阶段只读与任务只读分开，Stage 不是 Task（R3 / U-01）。发令前不注册路由。`POST/PATCH` 目标即使将来获准注册，也不得假装 `goals.revision` 与语义审计同事务已验收。 |
| `execution` | 执行记录（投入、完成内容、受阻） | identity、goals | 本轮只读路径见 §5.2：`GET /api/v1/tasks/{taskId}/execution-logs`，以及可选的 `GET /api/v1/goals/{goalId}/execution-logs`。**不注册路由**。R4 写入不在本轮（revision + 语义审计同事务仍 **BLOCK**）。 |
| `planning` | 生成尝试、只读工具、待审方案 | identity、只读查询、模型适配 | **BLOCK** 持久化/生成写库。可留空模块；**不注册路由**。Contract §5 仅作文档对照。 |
| `confirm` | 确认应用唯一写入口 | identity、goals、planning、审计 | **BLOCK** 实现且**不注册路由**；文档中标明唯一入口，禁止模型/工具直写。 |
| `history` | 会话、工具结果、语义化变更 | identity | 占位；正式审计表随迁移 **BLOCK**。 |
| `query` | 列表/看板/日历/提醒/统计同源只读投影 | 授权范围内正式事实 | **CONDITIONAL** 可先做简单列表投影；统计与排期公式 U-12 **待裁定**，未批前不宣称统计正确。 |
| `shared` / `core` | 配置、DB session 工厂、错误模型、安全中间件 | — | **ALLOW**：settings、logging、统一 `error` 形状（对齐 Contract §3.1）。 |

依赖方向：路由 → 用例/服务 → 仓储 → MySQL；模型适配器只返回建议，无 ORM 写权限（ADR-0002/0004）。

## 4. 推荐目录（ALLOW 骨架）

借鉴 full-stack-fastapi-template 的分层，但落点按本仓 ADR：

```text
backend/
  pyproject.toml          # 或 requirements；锁定次版本；无 SQLModel
  alembic.ini             # 可存在空/禁用说明；正式 revision = BLOCK
  Dockerfile
  app/
    main.py               # FastAPI 工厂、路由挂载、CORS
    core/
      config.py           # 环境变量；模型 provider 可切换（ADR-0001 D3）
      db.py               # 同步 Session 工厂；短会话约定（ADR-0002）
      security.py         # Session Cookie / CSRF 占位（U-13）
      errors.py           # { error: { code, message, details?, requestId? } }
    api/
      deps.py             # 当前用户、Session 依赖
      router.py           # /api/v1 聚合
      routes/
        health.py         # ALLOW：须程序总负责人另行发令后才落地；不注册 §5.2
        auth.py           # CONDITIONAL；有条件确认后仍不创建、不注册，直至另行发令
        goals.py          # 同上；POST/PATCH 不得假装 revision+审计已验收
        tasks.py          # 任务只读；发令前不创建、不注册
        stages.py         # 阶段只读草案；Stage ≠ Task；发令前不创建、不注册
        execution_logs.py # 执行记录只读草案；R4 写不在本轮；发令前不创建、不注册
        # planning.py / confirm.py：不创建、不注册（BLOCK；禁止 501 stub）
    modules/
      identity/
      goals/
      execution/
      planning/           # 空模块；不注册路由；实现 BLOCK
      confirm/            # 空模块；不注册路由；实现 BLOCK
      query/
      history/
    schemas/              # Pydantic DTO（与 ORM 分离）
    models/               # SQLAlchemy 2.0 声明式；正式迁移 BLOCK 前可仅文档/试验表注明非生产
  tests/
    conftest.py
    api/test_health.py
docker-compose.yml        # api + mysql（+ 可选 frontend）；无 Redis
.env.example              # 无密钥
```

约束提醒：

- 同步端点 + 同步 `Session` 用于普通 CRUD/确认；规划生成将来用 `async def` + 线程池短会话（ADR-0002）。ALLOW 工程骨架只挂同步健康检查（+可选 ready）。§5.2 虽已有条件确认，在程序总负责人/产品文档另行发令前仍不注册。
- 禁止引入 SQLModel、Continuum、消息队列、工作流引擎（ADR-0001/0003）。
- 对外 ID：不透明 ULID 字符串；内部可 BIGINT（U-11）。骨架期 DTO 用 string id 即可。

## 5. 健康检查与基础 API 骨架范围

统一前缀：`/api/v1`（Contract §5）。路径参数 `{goalId}`、`{taskId}` 以及响应中的 `stageId` 均为不透明 ULID 字符串（U-11）；客户端不得解析其类型、时间或归属。跨账号与不存在统一 `404 RESOURCE_NOT_FOUND`；身份只来自服务端 Session，不信任客户端 `userId`。

### 5.1 ALLOW（工程骨架 PR：须等治理包合入 main 且程序总负责人发令）

| 方法与路径 | 行为 | 验收 |
| --- | --- | --- |
| `GET /health` 或 `GET /api/v1/health` | liveness：进程可读 | 200 + `{ "status": "ok" }`（字段可微调，需在 OpenAPI 固定） |
| `GET /api/v1/ready`（可选） | readiness：能建 DB 短连接则 ok，否则 503 | Compose 下可测；无 DB 时文档标明 Not Verified |
| OpenAPI `/docs` | 只列出已注册路由 | BLOCK 路径不得出现在路由表或 OpenAPI；禁止 501 stub |
| pytest | `test_health` 至少一项 | 命令与结果写入 PR/handoff |

### 5.2 CONDITIONAL（路径骨架：产品有条件确认）

**状态（2026-11-03）**：产品对下列路径骨架作**有条件确认**。程序总负责人 §10 已把它收为文档约定；本次对照后，§5.2 可以进入 CONDITIONAL **实现准备**讨论。它仍不是 Contract v0.1 的新增冻结条款。**在程序总负责人/产品文档明确允许注册之前，不创建这些路由、不写入 OpenAPI、不改 `backend/`。** ALLOW 健康检查壳是另一张 PR，不承载本节路径。

路径参数 `{goalId}`、`{taskId}` 为不透明 ULID 字符串（U-11）。身份只取服务端 Session；不接受客户端传入的 `userId` 作为归属。

#### 5.2.1 有条件确认的路径

| 领域 | 路径（仍不注册） | 本轮范围 |
| --- | --- | --- |
| 认证 | `POST /api/v1/auth/register`、`POST /api/v1/auth/login`、`POST /api/v1/auth/logout`；`GET /api/v1/auth/me` | 方向见 §5.2.2。失败时的 HTTP 状态与 `error.code` **未冻结**，候选见 §5.4。 |
| 目标 | `GET /api/v1/goals`、`POST /api/v1/goals`；`GET /api/v1/goals/{goalId}`、`PATCH /api/v1/goals/{goalId}` | 列表、详情、创建与有限更新的**路径**已确认。不得发明 §5.2.4 的待裁定枚举。写路径边界见 §5.2.5。 |
| 任务只读 | `GET /api/v1/goals/{goalId}/tasks`；`GET /api/v1/tasks/{taskId}` | 只读。状态与分钟只使用 §5.2.2 的已批子集。本轮不包含任务创建、更新或重开。 |

#### 5.2.2 已批字段与枚举（仅此子集）

以下内容来自已批准决策，可在实现准备中引用。除此之外不补枚举、不改契约必填性。

- **任务状态**只有 `TODO`、`IN_PROGRESS`、`BLOCKED`、`COMPLETED`（U-03）。不使用 Contract 示例里的 `TO_DO`。用户显式重开已完成任务已在决策日志获批，但必须同事务推进 `goals.revision` 并记录语义审计，**不纳入本轮可注册路径**。
- **分钟**：预计投入、实际投入、每周可投入时间为非负整数。显式记录的 `0` 表示已知投入为零，不等于未知。未知用 `null`。是否可空须按字段对照业务不变量与现有契约；Contract 中 `TaskDraft.plannedMinutes` 为必填数字，不得借本条改成可空（U-03 / D-003）。
- **认证方向**（U-13）：唯一邮箱 + 密码；Argon2id；HttpOnly Session Cookie（合理 SameSite，生产 Secure，优先同源）；状态变更请求必须校验 CSRF；登录轮换 Session，退出撤销 Session；身份由服务端 Session 决定。认证 Session 表与产品 `agent_sessions` 分表。不引入 Redis，不在 localStorage 长期保存认证凭据。Cookie 过期、Session 清理与 CSRF **机制**仍 **待裁定**（§5.2.4）。

#### 5.2.3 本修订补入的只读面（仍不注册）

产品要求替换含糊的 `GET .../execution-logs`，并写明阶段读面。下列路径纳入同一份有条件确认的文档草案；**不表示**写入、统计或阶段编辑已获批。

**阶段（R3 / U-01）**。层级是 `Goal → Stage → Task → Subtask`。Stage 不计入任务深度，Stage 不是 Task，也不出现在任务状态枚举里。子任务是带父任务的 Task，与父任务同 Goal、同 Stage。

- 增加只读 `GET /api/v1/goals/{goalId}/stages`。它返回该目标下的阶段列表。`stageId` 为不透明 ULID。本轮不注册阶段的创建或更新。
- `GET /api/v1/goals/{goalId}/tasks` 返回任务与子任务，**不把阶段嵌成任务行**。每条任务带 `stageId`（指向同一目标下的阶段）和 `parentTaskId`（顶层任务为 `null`，子任务指向父任务）。本轮不要求再嵌套子任务树。若以后增加嵌套呈现，仍须能还原同一对 `stageId` / `parentTaskId`。
- 不设单独的子任务资源。本轮不注册 `POST/PATCH` 阶段或任务。

**执行记录（只读）**。至少提供 `GET /api/v1/tasks/{taskId}/execution-logs`。可选同时提供 `GET /api/v1/goals/{goalId}/execution-logs`（同一用户、同一目标范围内的只读列表）。两条都只读。**R4 的执行记录写入不在本 §5.2 轮次**；创建或纠错若要同事务推进 `goals.revision` 并记语义审计，在解 BLOCK 前保持关闭（U-10 的纠错范围本身也仍待裁定）。

#### 5.2.4 仍待裁定

下列事项**未**被本次有条件确认覆盖。文档与后续实现准备都写成「待裁定」，不得补成已批枚举、公式或参数：

| 项 | 状态 | 依据 |
| --- | --- | --- |
| 目标优先级枚举、任务优先级枚举 | **待裁定** | U-03 其余；requirements 只要求字段存在，未定取值 |
| 除已批显式重开以外的完整任务状态转换矩阵 | **待裁定** | U-03 其余。四态集合本身已批，见 §5.2.2 |
| 目标状态是否存在及其枚举 | **待裁定** | U-10 |
| Cookie 过期、Session 清理、CSRF 机制细节 | **待裁定** | U-13 只批准方向；参数与机制另案 |
| 完成率、计划/实际差异、每周排期与近期安排公式 | **待裁定** | U-12 |

#### 5.2.5 写路径边界与错误形状

`POST /api/v1/goals` 与 `PATCH /api/v1/goals/{goalId}` 的**路径**在确认范围内。即便如此，它们也**没有**被接受为「`goals.revision` 与语义审计同一事务」已经落地。决策日志对该同事务闸门仍是 **BLOCK**（D-001、I-07）。在该闸门解除前：

- 不得把这两个写路径描述成生产可验收的正式写入；
- 若将来获准用内存仓储做实现准备，响应须带非生产证据标记 `X-GoalRoute-Store: memory`（或等价约定），并在文档中说明该响应不是正式业务证据；
- 接真实 MySQL 之前不得假装正式表、正式迁移或审计同事务已存在。

归属与错误（与 Contract §3.1 / §5 对齐，且不扩大冻结范围）：

- 跨账号与资源不存在统一为 `404`，`error.code` 为 `RESOURCE_NOT_FOUND`。响应不泄露该标识是否属于他人。
- 不信任客户端 `userId`。归属只来自服务端认证上下文。
- 错误体形状为 `{ "error": { "code", "message", "details?", "requestId?" } }`。
- 认证失败的 HTTP 状态与 `error.code` **名称**不在本次确认中冻结。Contract 未冻结认证载体（Contract §5 开篇、§9「认证载体与 CSRF」）。Contract §5.2 表内的 `401 AUTH_REQUIRED` 只约束规划/确认契约里的认证失败，不自动成为注册、登录、退出或 CSRF 失败的新冻结码。候选见 §5.4，择一前不得写入实现或测试当作定稿。

### 5.3 BLOCK（仅文档对照；不注册路由）

**程序总负责人裁定（2026-11-03）**：Confirm、正式写入，以及依赖正式 Alembic 的路径，**不注册路由**。禁止 501 stub，避免半成品 API 面。解禁前，应用路由表与 OpenAPI **不得出现**这些路径。

下列 Contract §5 路径只在本文档列出，供对照，**不进入代码路由或 OpenAPI**：

- `POST/GET .../planning-attempts`、cancel  
- `GET/PUT /proposals/{proposalId}`、reject、confirm、confirmation

本节的「不注册」同样覆盖：执行记录写入、阶段或任务写入、用户显式重开，以及任何把 `goals.revision` 与语义审计做成同事务的路径。它们都不因 §5.2 的有条件确认而放开。

### 5.4 Backend proposal stub（认证失败：状态与错误码）

**文档草案，供程序总负责人择一。不是 Contract 冻结，也不是本次有条件确认的一部分。** 未选定前，实现与测试不得把下表任一格子写成已批错误码。本表不选择 CSRF 机制（同步令牌、双重提交或其他）；机制仍属 §5.2.4 的 U-13 参数，**待裁定**。

跨账号资源继续只用 `404 RESOURCE_NOT_FOUND`，不改为 401/403。

| 场景 | 选项（均未冻结） | 约束 |
| --- | --- | --- |
| 受保护接口没有有效 Session | A. 复用契约确认路径已有的 `401` + `AUTH_REQUIRED`（只复用名称，不把 Cookie/CSRF 细节扩进冻结契约）。B. 另立会话类码，名称在 `SESSION_MISSING` 与 `SESSION_INVALID` 之间再选。 | 未登录不要用 `404` 假装资源不存在。已登录用户访问他人资源仍是 `404 RESOURCE_NOT_FOUND`，与本行分开。 |
| 登录时邮箱或密码不匹配 | A. `401` + 不区分字段的 `INVALID_CREDENTIALS`。B. 与「无有效 Session」共用同一个码。 | 响应不得透露该邮箱是否已注册。 |
| 状态变更的 CSRF 缺失或未通过 | A. `403` + `CSRF_REJECTED`。B. `403` + 一个尚无名称的通用拒绝码。 | 只列状态与码的候选。不在本表选定 CSRF 机制，也不把候选写成 U-13 已批参数。 |
| 退出时 Session 已经不存在 | A. `204` 且无正文（幂等退出）。B. `401`。 | 不在本轮选定。无论选哪一档，都不得留下仍有效的服务端 Session。 |

选定后应另开说明（决策日志或经批准的契约变更），再进入实现。本节本身不授权注册 `/api/v1/auth/*`。

## 6. 与 full-stack-fastapi-template 的借鉴边界

| 可借鉴 | 不可照搬 |
| --- | --- |
| `app` 包分层、APIRouter 聚合、deps 注入 | SQLModel、默认 PostgreSQL |
| Docker Compose 多服务、`.env.example` | 其认证栈细节若与 U-13（MySQL Session Cookie）冲突则以 U-13 为准 |
| pytest + TestClient 习惯 | 整仓复制；Radix/前端栈 |
| 设置与 CORS 组织方式 | Redis 会话、超范围依赖 |

## 7. P1 未关项 → 后端开工阻塞清单

来源：`docs/decisions/detailed-design-decision-log.md` Reviewer I-01～I-09（及关联 U/C）。**在关闭前：正式 Alembic、Proposal 持久化、Confirm Apply、全联调保持 BLOCK。**

| ID | 摘要 | 阻塞的后端工作 | 谁主改 | 解阻信号 |
| --- | --- | --- | --- | --- |
| **I-01** | 生成执行者失效：缺持久 owner/epoch/租约 | Proposal 生成运行态、RUNNING 收敛 | DB + Runtime | 设计 Diff + 异常进程测试 |
| **I-02** | 取消：RUNNING→CANCELLED 谓词不清 | cancel API 与状态机 | DB + Runtime | 条件 SQL + 202 取消收敛测试 |
| **I-03** | 最终保存缺同事务 `goals.revision` 闸门 | 待审方案落库 | DB + Runtime | U-07 行为落地；契约错误码若缺则先变更申请 |
| **I-04** | 确认中断用进程内注册表推断回滚不安全 | Confirm 崩溃恢复 | DB | 可验证事务终止/ fencing；禁盲目重放 |
| **I-05** | attempts↔proposals 互指 FK，单步迁移不可建 | **正式 Alembic** | DB | 去冗余 FK 或分步迁移 + 升降级实测 |
| **I-06** | task 同 Goal/Stage 约束与执行记录索引不足 | 任务写约束、迁移 | DB | 约束/索引或明示事务校验 + 负例 |
| **I-07** | 写路径 revision+审计清单不完整 | 一切正式写 API | DB + API | 含用户显式重开的清单与测试 |
| **I-08** | `savedError.message` 未规定安全持久化/重放 | Confirm 失败重放 | DB + API | 消息映射或安全存储规则 |
| **I-09** | 第二确认键遇未决执行退出路径不清 | Confirm 幂等登记 | DB | 与 Contract TX-D 对齐的退出路径 |

**不阻断 ALLOW 骨架，但阻断“声称完成”的认证/统计：**

| 项 | 说明 |
| --- | --- |
| U-13 参数 | Cookie 过期、Session 清理、CSRF 具体机制 **待裁定**。§5.4 只列认证失败码候选，不选定机制 |
| U-12 | 统计/排期公式 **待裁定** |
| U-04/U-06 | 确认租约与不确定恢复数值/证据未验证 |
| U-03 其余 | 目标/任务优先级枚举，以及除显式重开外的完整状态转换矩阵，**待裁定**（四态集合已批） |
| U-10 | 目标状态是否存在 **待裁定**；执行记录纠错范围未批。二者都不进入本轮可注册路径 |
| §5.2 路径 | 产品已**有条件确认**路径骨架（§11），可做实现准备讨论。路由注册仍须程序总负责人/产品文档另行发令。`goals.revision` + 语义审计同事务仍 BLOCK，写路径不得假装已验收 |

## 8. 建议交付顺序（后端）

1. **api-skeleton 文档**：程序总负责人 §10 裁定已在 `main`。本修订把产品有条件确认写入 §5.2 / §5.4 / §11，并另开**仅文档** PR。不改 `backend/`，不注册路由。  
2. **ALLOW 工程骨架 PR**：治理包已合入 `main`。仍须程序总负责人 **另行发令**后单开，与本 CONDITIONAL 讨论分开。范围仅：health（+可选 ready）、目录骨架、Compose/MySQL 接线、pytest health。禁止正式迁移、Proposal 持久化、Confirm；不注册 BLOCK 路径，也不借壳注册 §5.2。  
3. **CONDITIONAL 实现准备**：§5.2 可讨论实现准备。**发令前不注册任何 §5.2 路由**，也不进入 OpenAPI。发令之后也只覆盖已确认路径和 §5.2.2 的已批字段子集。`POST/PATCH` 目标不得假装 `goals.revision` 与语义审计同事务已验收；解 BLOCK 前若使用内存仓储，响应须带 `X-GoalRoute-Store: memory`（或等价）。执行记录写入、阶段/任务写入、统计公式不在本轮。认证失败码以 §5.4 被选定之前视为未定稿。  
4. P1 关闭且程序总负责人解 BLOCK 后：Alembic → Proposal → Confirm（严格按 Contract）。解禁前仍不注册相关路由。

## 9. 验证（本文档）

| 项 | 结果 |
| --- | --- |
| 对照 architecture §4 模块 | 已对齐 |
| 对照 ADR-0001～0005 | 已对齐（无 SQLModel；短会话；确认唯一写入口；同源回读） |
| 对照 Contract §5 路径 | BLOCK 路径已单列，并规定不注册、不进入 OpenAPI |
| 对照决策日志准入 §6 / I-01～I-09 | 已写入 §2、§7 |
| 程序总负责人 §10 裁定 | 已写入 §2、§5.2、§5.3、§8、§10（2026-11-03）；第 1 点的「未确认」由 §11 更新为有条件确认，路由注册条款保留 |
| 产品有条件确认 | 已写入 §2、§3、§5.2、§5.4、§7、§8、§11（2026-11-03）。待裁定项未写成已批 |
| 路由 / `backend/` | 未改。本文档不注册路由 |
| 代码/pytest | **Not Verified**（文档-only） |

## 10. 程序总负责人裁定（2026-11-03）

1. **CRUD 路径**：采纳 §5.2 CONDITIONAL 草案为文档约定。**实现前**须产品文档对照 requirements 与契约确认；**未确认前只写文档、不写接口**。  
2. **BLOCK 路由**（Confirm / 正式写入 / 依赖正式 Alembic 的路径）：**不注册**。禁止 501 stub。解禁前路由表与 OpenAPI 不得出现这些路径。  
3. **第二份 ALLOW `backend/` 壳 PR**：先等治理包（GOVERNANCE 等）合入 `main`，再由程序总负责人发令。届时范围仅：health（+可选 ready）、目录骨架、Compose/MySQL 接线、pytest health。禁止正式迁移、Proposal 持久化、Confirm。

> 补记（2026-11-03，产品有条件确认，详见 §11）：第 1 点要求的产品对照已经完成，结论是**有条件确认**路径骨架，不是无条件开工。因此「未确认前只写文档、不写接口」对**路由注册**仍然有效，直到程序总负责人/产品文档明确允许注册。第 2 点不变。第 3 点的等待对象「治理包合入 `main`」现已满足；ALLOW 壳仍须程序总负责人另行发令，且不得注册 §5.2。

## 11. 产品有条件确认（2026-11-03）

产品确认的是 §5.2 **路径骨架**，档位仍为 CONDITIONAL 文档草案。确认之后可以讨论实现准备。**本确认不授权在代码中注册路由。**

**已纳入骨架**

- 前缀 `/api/v1`；`{goalId}` / `{taskId}`（及响应中的 `stageId`）为不透明 ULID 字符串（U-11）。
- 认证：`POST /api/v1/auth/register|login|logout`，`GET /api/v1/auth/me`。方向为邮箱+密码、Argon2id、HttpOnly Session Cookie、状态变更须 CSRF、登录轮换、退出撤销；Session 表与 `agent_sessions` 分表（U-13）。
- 目标：`GET/POST /api/v1/goals`，`GET/PATCH /api/v1/goals/{goalId}`。这两条写路径**不**表示 `goals.revision` + 语义审计同事务已被接受。
- 任务只读：`GET /api/v1/goals/{goalId}/tasks`，`GET /api/v1/tasks/{taskId}`。
- 任务状态仅 `TODO|IN_PROGRESS|BLOCKED|COMPLETED`（不用 `TO_DO`）。分钟为非负整数；显式 `0` ≠ 未知；未知用 `null`，且不得把契约必填字段改成可空。
- 只读补面：`GET /api/v1/goals/{goalId}/stages`；任务列表用 `stageId` + `parentTaskId`，不把 Stage 当成 Task。执行记录至少 `GET /api/v1/tasks/{taskId}/execution-logs`，可选 `GET /api/v1/goals/{goalId}/execution-logs`。R4 写入不在本轮。
- 跨账号或不存在：`404 RESOURCE_NOT_FOUND`。错误形状 `{ error: { code, message, details?, requestId? } }`。不信任客户端 `userId`。

**待裁定**（未确认）：目标/任务优先级枚举；除显式重开外的完整状态转换矩阵（U-03 其余）；目标状态是否存在（U-10）；Cookie 过期 / Session 清理 / CSRF 机制（U-13 参数）；统计与排期公式（U-12）。认证失败的状态与错误码只有 §5.4 提案，没有冻结。

**仍 BLOCK、且本确认不放开**：正式 Alembic、Proposal 持久化、Confirm Apply、revision 与语义审计同事务的正式写入、执行记录写入、阶段/任务写入、用户显式重开的注册。ALLOW `backend/` 壳保持独立，须程序总负责人另行发令。

## 12. 认证与目标接口（本机开发，2026-11-03）

> 状态：**本机开发实现记录（D-2026-11-03-10）**。认证与目标接口**不在 Contract v0.1 冻结范围内**；本节的路径、Cookie/CSRF 细节与错误码只描述本机开发实现，不构成新的冻结契约，也不改变 §5.4 的「未冻结」结论（实现采用 U-13 参数定稿中的取值）。

### 12.1 已注册路径

| 方法与路径 | 行为 | 正常响应 |
| --- | --- | --- |
| `GET /api/v1/auth/csrf` | 设置可读 CSRF Cookie，供登录前引导 | `204` |
| `POST /api/v1/auth/register` | `{email,password,displayName?}` 建用户 + Session，邮箱小写唯一 | `201` + `{userId,email,displayName,timezone}` |
| `POST /api/v1/auth/login` | `{email,password}`；成功撤销该用户其他 Session（`rotated_from_id` 记录旧 id） | `200` + 同上 |
| `POST /api/v1/auth/logout` | 撤销当前 Session 并清 Cookie（幂等） | `204` |
| `GET /api/v1/auth/me` | 当前用户 | `200` + 同上 |
| `POST /api/v1/goals` | `{title,description?,category?,priority,dueDate?,weeklyAvailableMinutes?,completionCriteria?}` | `201` + `Goal`（含 `sourceVersion`） |
| `GET /api/v1/goals` | 当前用户目标，按 `createdAt` 降序 | `200` + `Goal[]` |
| `GET /api/v1/goals/{goalId}` | `{goal,stages:[{stageId,goalId,title,order}],tasks:[{taskId,goalId,stageId,parentTaskId,title,status,dueDate,priority,plannedMinutes,completionCriteria}]}` | `200` |

`sourceVersion` 由服务端按 `goals.revision` 编码为 `sv-<revision>`，客户端只回传、不解析。目标详情按 `goal.revision` 生成该令牌，供后续方案使用。生成尝试、方案与 Confirm 见 §13。

> 修订（2026-11-04）：本节写作时「任务与执行记录路由仍未注册」已过期。实际注册情况见 §13.5，全量路由与错误码见 §14。

### 12.2 Cookie 与 CSRF（U-13 参数）

| 项 | 实现 |
| --- | --- |
| Session Cookie | `goalroute_session`：`HttpOnly`、`SameSite=Lax`、`Path=/`、12 小时**绝对**过期；`Secure` 仅当 `SESSION_COOKIE_SECURE=true`（本机 http 为 false） |
| CSRF Cookie | `XSRF-TOKEN`：可读（非 HttpOnly）、同 `Path=/` 与同过期 |
| 令牌存储 | 服务端只存 SHA-256（`auth_sessions.token_hash` / `csrf_token_hash`），不存原文 |
| 校验范围 | 所有 POST/PUT/PATCH/DELETE，含 register/login/logout |
| 校验规则 | Cookie 与 `X-XSRF-TOKEN` 头完全相同；存在 Session 时还需与该 Session 的 `csrf_token_hash` 匹配 |
| 登录轮换 | 登录成功撤销该用户其他未撤销 Session，新 Session 的 `rotated_from_id` 指向旧 id |
| Session 清理 | 单实例进程内 asyncio 任务，每小时删除 `expires_at < now()`；不引入 Redis |

### 12.3 错误码（本机开发）

| HTTP | `error.code` | 场景 |
| --- | --- | --- |
| `401` | `AUTH_REQUIRED` | 无有效 Session（缺失、已撤销或已过期） |
| `401` | `INVALID_CREDENTIALS` | 登录邮箱或密码不匹配，不区分字段 |
| `403` | `CSRF_TOKEN_INVALID` | CSRF Cookie/头缺失、彼此不一致，或与 Session 绑定的哈希不符 |
| 校验顺序 | `/auth/*` 的不安全方法先校验 CSRF；`/goals` 等业务路由先解析身份（未登录先返回 `401 AUTH_REQUIRED`，遵循 Contract §5.1.1），再校验 CSRF |
| `409` | `EMAIL_ALREADY_REGISTERED` | 邮箱（小写后）已存在 |
| `404` | `RESOURCE_NOT_FOUND` | 目标不存在或属于其他用户，不区分归属 |
| `422` | `INVALID_REQUEST` | 请求体字段/类型不合格或含未知字段 |

错误体统一 `{ "error": { "code", "message", "requestId"? } }`。归属只来自服务端 Session，不接受客户端 `userId`。

### 12.4 边界

- 本节路径与错误码不在冻结 Contract 内；契约变更申请或决策记录若另行定稿，以新决定为准。
- 未做 `PATCH/PUT` 目标与阶段写入（任务状态与执行记录写入在 §13.5 另行落地）。
- 本机验证只覆盖真实 PostgreSQL 上的注册/登录/退出、CSRF、目标创建/列表/详情与跨用户隔离；不表示生产部署或安全验收已完成。

## 13. 生成尝试 / 方案 / Confirm（本机开发，2026-11-03）

> 状态：**本机开发实现记录**。路径与字段按 Contract v0.1 §3.2–§3.5、§5 实现；本节的实现取舍不新增冻结契约。

### 13.1 已注册路径

| 方法与路径 | 行为 | 正常响应 |
| --- | --- | --- |
| `POST /api/v1/goals/{goalId}/planning-attempts` | `{clientRequestId,mode,intent?}`；按 `(goal_id, clientRequestId)` 幂等 | 新建 `201`；同请求重放 `200`；同 id 不同请求 `409 GENERATION_REQUEST_CONFLICT` |
| `GET /api/v1/goals/{goalId}/planning-attempts?clientRequestId=` | 按请求 id 找回尝试（跨会话可查） | `200`；无则 `404` |
| `GET /api/v1/goals/{goalId}/planning-attempts/{attemptId}` | 尝试状态 | `200` |
| `GET /api/v1/goals/{goalId}/planning-attempts/{attemptId}/trace` | 规划轨迹（只读、仅摘要/耗时/provider/回退原因） | `200`；`D-2026-11-04-41` |
| `POST /api/v1/goals/{goalId}/planning-attempts/{attemptId}/cancel` | 置 `cancel_requested_at` 并收敛 | `202` |
| `GET /api/v1/proposals/{proposalId}` | 方案、服务端 diffs、`isStale`、已提交确认引用 | `200` |
| `PUT /api/v1/proposals/{proposalId}` | 整表替换命令；`proposalRevision` 必须匹配 | `200`（revision+1）；不匹配 `409 PROPOSAL_REVISION_CONFLICT` |
| `POST /api/v1/proposals/{proposalId}/reject` | 拒绝，终态 | `200`；非待审 `409 PROPOSAL_NOT_PENDING` |
| `POST /api/v1/proposals/{proposalId}/confirm` | 需 `Idempotency-Key`（UUID） | `200 APPLIED` / `202 RESULT_PENDING_CHECK` / 业务错误；见 §13.3 |
| `GET /api/v1/proposals/{proposalId}/confirmation` | 读取同一确认键的结果 | `200`/`202`；无记录 `404` |
| `GET /api/v1/proposals/{proposalId}/confirmations/{confirmationId}` | 按确认记录查询本人已提交的方案结果，并尝试恢复回读 | `200`/`202`；记录不存在或不属于本人 `404` |

### 13.2 实现取舍（不改变契约）

| 项 | 取舍 | 依据 / 备注 |
| --- | --- | --- |
| 生成器 | 确定性本地函数 `services.planning.design_plan`：保留全部现有阶段/任务，新增 1 个阶段（空目标）与 3 个任务；**不是模型调用** | 模型供应商未接入（ADR-0001 D3）；返回值在 `summary` 明示 |
| `INVALID_PROPOSAL` 违规码 | 契约显式命名的只有 `NO_EFFECTIVE_CHANGE`、`MISSING_EXISTING_ENTITY`、`COMPLETED_TASK_MUST_KEEP`；其余结构违规（重复目标、跨目标/跨阶段引用、无效顺序、无变化 UPDATE）复用顶层码 `INVALID_PROPOSAL` 作为 `violations[].code`，未新造公共码 | 避免自创契约；待契约补充后再细化 |
| `DELETE` | `422 OPERATION_NOT_SUPPORTED` | Contract §3.4 |
| 跨目标/跨账号 targetId | 统一 `422 INVALID_PROPOSAL`（目标不存在或不属于该目标），不区分归属 | 与 §12.3 的「不区分归属」一致；契约「跨账号 404」在无法区分时不可达 |
| `Idempotency-Key` 缺失/非 UUID | `400 MISSING_IDEMPOTENCY_KEY` / `400 MALFORMED_REQUEST` | Contract §5.1.1 |
| 请求体非法 JSON | `400 MALFORMED_REQUEST`；字段不合格 `422 INVALID_REQUEST` | 与 §12.3 一致 |
| 确认租约 | 60 秒、不续租；`pg_try_advisory_xact_lock(hashtext('goalroute.confirm:<proposal_id>'))` 作为原事务终止证明 | U-04；03 §6.3 |
| 首失败响应 | 返回原始错误，不带 `details.replayed`；重放失败在同一键返回 `details.replayed=true` | Contract §5.1.8 |
| 读回失败 | 业务已提交 → `202 RESULT_PENDING_CHECK`，不自动回滚；下次同键请求补读回 | ADR-0005；Contract §4.3 |

### 13.3 确认结果与失败持久化

- `confirmation_executions` 在业务校验前单独登记 `PROCESSING`；失败以 `BUSINESS_FAILED`（4xx）或 `FAILED_ROLLED_BACK`（5xx/未预期异常）保存固定模板消息（`services.confirm.SAFE_MESSAGES`），不保存堆栈或用户文本。
- 同键重放：成功返回 `200 APPLIED`（`replayed=true`）；`PROCESSING` 且租约未过期返回 `202 PROCESSING`；过期后按 03 §6.3 收敛（无 `SUCCEEDED` 行 → `FAILED_ROLLED_BACK`，无法取得 advisory lock → `INTERRUPTED_UNCERTAIN`）。
- **已知设计冲突（需裁定）**：`02-data-model.md` §5.5 写「存在同 `proposal_id` 的 `SUCCEEDED` 行 ⇒ 收敛为 `SUCCEEDED`」，但同文 §3.9 的部分唯一索引只允许每方案一行 `SUCCEEDED`。实现选择：不同键的同方案 `SUCCEEDED` 行存在时，把当前行收敛为 `BUSINESS_FAILED(409 PROPOSAL_ALREADY_APPLIED)`，不尝试写第二个成功标记。该分支在 `advisory lock` 下不可达（同键是同一行）；若后续裁定要求字面收敛，需要先修改唯一索引或增加单独的收敛标记。

### 13.4 验证

- 容器内 `pytest` 41 passed（含 `test_planning_proposals.py` 8、`test_confirm.py` 9 的真实 PostgreSQL 实验：同键/不同键并发、租约过期、advisory lock 占用、读回补算、失败重放）。
- 本机 HTTP 实测流程（注册 → 目标 → 尝试 → 方案 → 确认 → 重放 → 读回）：`201/201/201/200/200 APPLIED sv-2/200 replayed=true/200 APPLIED`。
- 不表示生产部署、安全验收或模型生成已完成。

### 13.5 2026-11-04 增补路径（本机开发）

| 方法与路径 | 行为 | 决策 |
| --- | --- | --- |
| `PATCH /api/v1/tasks/{taskId}` | 任务状态写入；`sourceVersion` 必须匹配 | `D-2026-11-03-13`（PR #42） |
| `GET/POST /api/v1/tasks/{taskId}/execution-logs` | 执行记录读取/追加；`Idempotency-Key` 去重 | `D-2026-11-03-13`（PR #42） |
| `PATCH /api/v1/tasks/{taskId}/execution-logs/{logId}` | 仅本人、24 小时内、仅 `actualMinutes`+`content`；写审计 | `D-2026-11-04-10` |
| `GET /api/v1/goals/{goalId}/stats` | U-12 只读统计 | `D-2026-11-04-05` |
| `GET /api/v1/goals/{goalId}/calendar?timezone=` | 只读日历投影；`dueSoonDays`/`isDueSoon` 为 U-08 | `D-2026-11-04-07`、`D-2026-11-04-09` |
| `GET /api/v1/goals/{goalId}/proposals?status=&limit=` | 本人该目标的方案只读列表（新→旧），供前端跨刷新发现 | `D-2026-11-04-11` |
| `GET /api/v1/goals/{goalId}/audits?since=&until=&entityType=&limit=` | 本人该目标的审计只读列表（新→旧）；`since`/`until` 为包含边界，`entityType` 限四类，`limit` 1–100 | `D-2026-11-04-16` |
| `GET /api/v1/diagnostics/errors?limit=` | 最近 5xx 元数据（进程内有界缓冲）；仅 `APP_ENV=local`，其他环境 `404` | `D-2026-11-04-13` |
| `GET /api/v1/diagnostics/metrics` | 进程内计数（请求数/状态码分布/5xx/耗时均值与最大）；仅 `APP_ENV=local` | `D-2026-11-04-15` |

以上路径不改变 §5.2 冻结的写语义，也不解除生产/共享 BLOCK。

## 14. 路由与错误码实测对照（2026-11-04）

> 状态：**本机开发实现记录**。本节由两道证据共同约束：运行时 `/openapi.json` 实测，以及 `backend/tests/api/test_openapi_contract.py` 的集合断言（增删改路由必须先同步本节与该测试，否则 CI 失败）。本节不新增冻结契约，也不解除生产/共享 BLOCK。

### 14.1 实测路由表（对外契约 33 条路径 / 40 个操作；本机 `demo` 2 条另计，完整表为 35/42）

> **口径以本行为准（2026-11-16 实测，唯一真值）：33 条路径 / 40 个操作**（GET 23、POST 12、PATCH 3、PUT 2；**不含** `POST /api/v1/demo/seed`、`POST /api/v1/demo/reset` 两条本机演示入口。本机 `/openapi.json` 会注册这两条（默认关闭，调用返回 `404`），计数为 `35/42`；下方表格是完整 35/42 列表）。2026-11-14 时点为 32/39，#243 新增 `GET /api/v1/execution-logs?from=&to=` 后为 33/40。
> 复现命令（后端起来后执行）：
>
> ```powershell
> Invoke-WebRequest http://127.0.0.1:8000/openapi.json -UseBasicParsing -OutFile $env:TEMP\openapi.json
> python -c "import json;d=json.load(open(r'$env:TEMP\openapi.json',encoding='utf-8'));M={'get','post','put','patch','delete'};print('paths',len(d['paths']));print('operations',sum(1 for v in d['paths'].values() for k in v if k in M))"
> ```
>
> 其他文档里出现的 `26/31`、`30/32` 均为旧值，一律以本节为准；本机含 `demo` 的 `32/38` 不是对外契约口径。改路由时必须同步本节与 `backend/tests/api/test_openapi_contract.py`。

「认证」指服务端 Session；「CSRF」只对 POST/PUT/PATCH/DELETE 生效（GET 跳过）。身份只来自 Cookie，客户端 `userId` 一律不采信。

| 方法 | 路径 | 认证 | CSRF | 说明 / 决策 |
| --- | --- | --- | --- | --- |
| GET | `/health` | 公开 | — | liveness |
| GET | `/api/v1/health` | 公开 | — | liveness（带版本前缀） |
| GET | `/api/v1/ready` | 公开 | — | DB 短连接不可用 → `503 NOT_READY` |
| GET | `/api/v1/auth/csrf` | 公开 | — | `204`，下发可读 `XSRF-TOKEN` |
| POST | `/api/v1/auth/register` | 公开 | 是 | `201`；重复邮箱 `409 EMAIL_ALREADY_REGISTERED` |
| POST | `/api/v1/auth/login` | 公开 | 是 | `200`；失败 `401 INVALID_CREDENTIALS`；轮换会话 |
| POST | `/api/v1/auth/logout` | 可选 | 是 | `204`，幂等 |
| GET | `/api/v1/auth/me` | 是 | — | `200` 当前用户 |
| GET | `/api/v1/goals` | 是 | — | `200`，按 `createdAt` 降序 |
| POST | `/api/v1/goals` | 是 | 是 | `201`，含 `sourceVersion` |
| GET | `/api/v1/goals/{goalId}` | 是 | — | `200` 内嵌 `stages[]` 与 `tasks[]` |
| PATCH | `/api/v1/goals/{goalId}` | 是 | 是 | 字段级更新；`sourceVersion` 必须匹配，写 `GOAL/UPDATE` 审计（`D-2026-11-04-31`） |
| GET | `/api/v1/goals/{goalId}/stats` | 是 | — | U-12 只读统计（`D-2026-11-04-05`） |
| GET | `/api/v1/goals/{goalId}/calendar?timezone=` | 是 | — | U-08 `dueSoonDays`（`D-2026-11-04-07/-09`） |
| GET | `/api/v1/goals/{goalId}/proposals?status=&limit=` | 是 | — | 新→旧（`D-2026-11-04-11`） |
| GET | `/api/v1/goals/{goalId}/audits?since=&until=&entityType=&limit=` | 是 | — | 只读审计（`D-2026-11-04-16`）；`limit` 1–100 |
| POST | `/api/v1/goals/{goalId}/planning-attempts` | 是 | 是 | `201` 新建 / `200` 幂等重放 / `409 GENERATION_REQUEST_CONFLICT` |
| GET | `/api/v1/goals/{goalId}/planning-attempts?clientRequestId=` | 是 | — | 按请求 id 找回 |
| GET | `/api/v1/goals/{goalId}/planning-attempts/{attemptId}` | 是 | — | 尝试状态 |
| GET | `/api/v1/goals/{goalId}/planning-attempts/{attemptId}/trace` | 是 | — | 只读规划轨迹（`D-2026-11-04-41`） |
| POST | `/api/v1/goals/{goalId}/planning-attempts/{attemptId}/cancel` | 是 | 是 | `202` 取消请求 |
| GET | `/api/v1/proposals/{proposalId}` | 是 | — | 方案 + 服务端 diffs + `isStale` |
| PUT | `/api/v1/proposals/{proposalId}` | 是 | 是 | 整表替换；`proposalRevision` 不匹配 `409` |
| POST | `/api/v1/proposals/{proposalId}/reject` | 是 | 是 | 终态拒绝；非待审 `409 PROPOSAL_NOT_PENDING` |
| POST | `/api/v1/proposals/{proposalId}/confirm` | 是 | 是 | 另需 `Idempotency-Key`（UUID）；`200 APPLIED` / `202 RESULT_PENDING_CHECK` |
| GET | `/api/v1/proposals/{proposalId}/confirmation` | 是 | — | 同键结果；无记录 `404` |
| GET | `/api/v1/proposals/{proposalId}/confirmations/{confirmationId}` | 是 | — | 按本人已提交的确认记录查询并尝试恢复回读；无记录 `404` |
| PATCH | `/api/v1/tasks/{taskId}` | 是 | 是 | 状态写入；`sourceVersion` 必须匹配（`D-2026-11-03-13`） |
| GET | `/api/v1/tasks/{taskId}/execution-logs` | 是 | — | 只读列表 |
| POST | `/api/v1/tasks/{taskId}/execution-logs` | 是 | 是 | `201`；`Idempotency-Key` 去重 |
| PATCH | `/api/v1/tasks/{taskId}/execution-logs/{logId}` | 是 | 是 | 仅本人 / 24 小时内 / 仅 `actualMinutes`+`content`，写审计（`D-2026-11-04-10`） |
| GET | `/api/v1/execution-logs?from=&to=` | 是 | — | 跨任务按日读取；`from`/`to` 必填（缺一 `422`），区间按 `Asia/Shanghai` 日历日闭区间 |
| GET | `/api/v1/diagnostics/errors?limit=` | 公开 | — | 仅 `APP_ENV=local`；其他环境 `404`（`D-2026-11-04-13`） |
| GET | `/api/v1/diagnostics/metrics` | 公开 | — | 仅 `APP_ENV=local`（`D-2026-11-04-15`） |
| POST | `/api/v1/demo/seed` | 是 | 是 | 仅 `DEMO_DATA_ENABLED=true`（默认关闭）；写入两个演示目标、12 个任务、4 条执行记录（含逾期与临期），重复调用先清旧演示数据 |
| POST | `/api/v1/demo/reset` | 是 | 是 | 同一门控；只删除标题以 `演示 · ` 开头的演示目标及其派生数据 |
| POST | `/api/v1/agent-sessions` | 是 | 是 | `201`；`goalId` 可空，`title` ≤200；可带 UUID `Idempotency-Key`，同用户同键同请求返回同一会话，不同请求返回 `409` |
| GET | `/api/v1/agent-sessions` | 是 | — | 可使用 `scope=general` 仅列出未绑定目标的通用会话；不可与 `goalId` 同时使用 |
| GET | `/api/v1/assistant/observations` | 是 | — | 当前用户各目标的受阻、逾期、今天及近期到期任务数量；返回生成时间、用户时区、当地日期与近期窗口；只读、按账号隔离 |
| POST | `/api/v1/assistant/goal-draft` | 是 | 是 | 将目标描述整理为可审阅草稿；未明确字段留空；不创建目标，模型不可用时返回错误 |
| GET | `/api/v1/assistant/preferences` | 是 | — | 当前用户的提醒窗口设置及生效值 |
| PUT | `/api/v1/assistant/preferences` | 是 | 是 | 设置 0–30 天的提醒窗口；`null` 恢复系统默认；只修改当前用户。可选 `expectedDueSoonDays` 用于检查原设置，冲突返回 `409 PREFERENCE_CONFLICT` |
| GET | `/api/v1/agent-sessions?limit=&offset=&search=` | 是 | — | 按用户隔离；`search` 按标题匹配，`last_activity_at DESC` |
| GET | `/api/v1/agent-sessions/{sessionId}` | 是 | — | 会话 + `messages`（按 `sequenceNo`）；跨账号 `404` |
| PATCH | `/api/v1/agent-sessions/{sessionId}` | 是 | 是 | 更新会话标题，去除首尾空白后长度为 1–200；跨账号 `404` |
| POST | `/api/v1/agent-sessions/{sessionId}/messages` | 是 | 是 | 需 `Idempotency-Key`；序号服务端自增；重放 `200`、同键异体 `409` |
| POST | `/api/v1/agent-sessions/{sessionId}/messages/{messageId}/reply` | 是 | 是 | 为最新用户消息生成并保存一次回复；按会话归属隔离，失败可重试，不写目标和任务 |
| GET | `/api/v1/model-settings` | 是 | — | 当前生效配置；密钥只回显 `apiKeyConfigured` + 末四位，绝不返回明文（`D-2026-11-14-01`） |
| PUT | `/api/v1/model-settings` | 是 | 是 | 写库后下一次生成立即生效（免重启）；数据库非空字段优先，空字段回落 `.env` |
| POST | `/api/v1/model-settings/test-connection` | 是 | 是 | 最小 `chat/completions` 探活，返回 `reasonCode`（`TIMEOUT`/`AUTH_FAILED`/`MODEL_NOT_FOUND`…），不落密钥 |

### 14.2 错误码总表

错误体统一为 `{ "error": { "code", "message", "details?", "requestId"? } }`；`requestId` 同时写入响应头 `X-Request-ID`。跨账号与不存在统一 `404 RESOURCE_NOT_FOUND`，不区分归属。

| HTTP | `error.code` | 触发场景 | 主要位置 |
| --- | --- | --- | --- |
| `400` | `MALFORMED_REQUEST` | 请求体不是合法 JSON；`Idempotency-Key` 不是 UUID | 全局异常处理；confirm；执行记录写入 |
| `400` | `MISSING_IDEMPOTENCY_KEY` | 写操作缺少 `Idempotency-Key` | confirm；执行记录写入 |
| `401` | `AUTH_REQUIRED` | Session 缺失、已撤销或已过期 | 所有需登录路由 |
| `401` | `INVALID_CREDENTIALS` | 登录邮箱或密码不匹配（不区分字段） | `POST /auth/login` |
| `403` | `CSRF_TOKEN_INVALID` | CSRF 缺失、Cookie 与头不一致、或与会话哈希不符 | 所有不安全方法 |
| `404` | `RESOURCE_NOT_FOUND` | 资源不存在或属于他人；诊断端点非 local 环境；确认记录不存在 | 全局；goals/tasks/planning/proposals/confirm/diagnostics |
| `405` | `METHOD_NOT_ALLOWED` | 未注册的方法 | 框架层 |
| `409` | `EMAIL_ALREADY_REGISTERED` | 邮箱（小写后）已存在 | `POST /auth/register` |
| `409` | `GENERATION_REQUEST_CONFLICT` | 同 `clientRequestId` 对应不同请求 | 创建尝试 |
| `409` | `PROPOSAL_REVISION_CONFLICT` | `proposalRevision` 不匹配 | PUT / reject / confirm |
| `409` | `PROPOSAL_NOT_PENDING` | 方案非待审状态 | reject / confirm / PUT |
| `409` | `PROPOSAL_ALREADY_APPLIED` | 方案已应用 | confirm |
| `409` | `PROPOSAL_SOURCE_VERSION_MISMATCH` | 客户端 `sourceVersion` 与方案记录不符 | confirm |
| `409` | `CONFIRMATION_CONTENT_MISMATCH` | 同键请求的 `summary`/`commands` 与方案不一致 | confirm |
| `409` | `CONFIRMATION_IN_PROGRESS` | 同键确认仍在租约内处理中 | confirm |
| `409` | `SOURCE_VERSION_CONFLICT` | 目标 `revision` 已前进 | 任务状态写入；confirm |
| `409` | `IDEMPOTENCY_KEY_REUSED` | 同键对应不同执行记录请求 | 执行记录写入 |
| `409` | `CHAT_CONTEXT_CHANGED` | 模型生成回复期间目标版本变化，回复未保存，可重试 | 会话回复 |
| `409` | `MESSAGE_NOT_LATEST` | 待回复消息不再是当前会话最后一条消息 | 会话回复 |
| `409` | `SESSION_CLOSED` | 会话已关闭，不能新增消息或回复 | 会话消息及回复 |
| `422` | `INVALID_REQUEST` | 字段/类型不合格、含未知字段；审计查询参数越界（`details.violations[].code` = `INVALID_ENTITY_TYPE` / `INVALID_TIME_RANGE`）；纠错超窗（`EDIT_WINDOW_EXPIRED`）；纠错无变化（`NO_CHANGE`）；任务状态非法（`INVALID_STATUS` / `ILLEGAL_STATUS_TRANSITION`） | 全局校验；goals；tasks |
| `422` | `INVALID_PROPOSAL` | 方案结构违规；`details.violations[].code` 复用 `NO_EFFECTIVE_CHANGE` / `MISSING_EXISTING_ENTITY` / `COMPLETED_TASK_MUST_KEEP` / `INVALID_PROPOSAL` | PUT / confirm |
| `422` | `OPERATION_NOT_SUPPORTED` | `DELETE` 等不支持的命令 | PUT 方案 |
| `502` | `MODEL_OUTPUT_INVALID` | 规划器输出未通过结构校验 | 创建尝试 |
| `502` | `CHAT_PROVIDER_FAILED` | 对话模型配置不可用或请求失败，用户消息保留，可重试 | 会话回复 |
| `503` | `NOT_READY` | 数据库短连接失败 | `GET /api/v1/ready` |
| `503` | `CONFIRMATION_FAILED` | 确认内部失败（已记录 `FAILED_ROLLED_BACK`） | confirm |
| `504` | `GENERATION_TIMED_OUT` | 生成超过 `PLANNING_DEADLINE_SECONDS` | 创建尝试 |
| `500` | `INTERNAL_ERROR` | 未预期异常（`details` 不含堆栈） | 全局 |

非错误码的状态值（不要与 `error.code` 混用）：确认结果 `APPLIED` / `RESULT_PENDING_CHECK` / `PROCESSING`；持久化失败态 `BUSINESS_FAILED` / `FAILED_ROLLED_BACK` / `INTERRUPTED_UNCERTAIN`；任务状态 `TODO` / `IN_PROGRESS` / `BLOCKED` / `COMPLETED`。

### 14.3 本次核对发现的文档差异与处理

| 差异 | 处理 |
| --- | --- |
| §5.2.1 / §11 列的 `GET /goals/{goalId}/tasks`、`GET /goals/{goalId}/stages`、`GET /tasks/{taskId}` 未注册 | **保留为未注册**：读取统一走 `GET /goals/{goalId}` 内嵌 `stages[]`/`tasks[]`；不新增路由 |
| `PATCH /api/v1/goals/{goalId}` 未注册 | 与 §12.4「未做 PATCH/PUT 目标」一致；不新增路由 |
| `GET /goals/{goalId}/audits` 只在 §13.5 出现 | 已补入 §14.1 全量清单 |
| §12.1 末句「任务与执行记录路由仍未注册」已过期 | 见 §12.1 修订注记，实际见 §13.5 / §14.1 |
| §5.3「BLOCK 路径不进 OpenAPI」与 §13 已实现冲突 | §13 是本机开发实现记录（`D-2026-11-03-13` 起）；§5.3 仍约束**生产/共享**，本机档位以 §13/§14 为准 |

### 14.4 验证

```text
$ docker compose exec -T backend python -m pytest -q tests/api/test_openapi_contract.py
2 passed, 1 warning in 0.42s

$ curl http://localhost:8000/openapi.json   # 32 paths / 38 operations
```

发现过程记录：首次实测缺 `GET /goals/{goalId}/audits`，原因是运行中的 uvicorn 未随源码重载；`docker compose restart backend` 后一致。该现象只影响本机开发容器，不是代码缺失。
