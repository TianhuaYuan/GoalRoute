# GoalRoute API / 后端工程骨架（设计稿）

> 状态：**草稿，待 Hua 审**  
> 日期：2026-11-03  
> 角色：GoalRoute 后端  
> 依据：`docs/architecture.md`、ADR-0001～0005、`docs/design/01-proposal-and-apply-contract.md`（Contract v0.1 冻结）、`docs/decisions/detailed-design-decision-log.md`  
> 范围：**文档-only**。不实现正式 Alembic 迁移、Proposal 持久化或 Confirm Apply（仍 **BLOCK**）。

## 1. 目的

为后续 ALLOW 级工程骨架与 CONDITIONAL 级只读/CRUD 划清：

1. 模块边界与推荐目录（可借鉴 `fastapi/full-stack-fastapi-template` 的组织/Docker/测试习惯，**坚持本仓 ADR**：SQLAlchemy 2.0 + Pydantic 分离、不用 SQLModel、单一 MySQL、无 Redis）。
2. 健康检查与账号 / 目标 / 任务只读 CRUD 的骨架范围及准入档位。
3. P1 未关项对后端开工的阻塞清单（见 §7）。

本稿不替代 Contract v0.1，也不定稿未批准的 Cookie 时限、CSRF 细节、统计公式等。

## 2. 准入矩阵（摘自决策日志 §6）

| 工作 | 结论 | 本骨架含义 |
| --- | --- | --- |
| 基础工程骨架、前端 Mock | **ALLOW** | 可建 FastAPI 应用壳、Compose、pytest 占位、模块空路由、健康检查；Mock/内存数据仅演示，不作正式业务证据。 |
| 基础 CRUD、只读工具接口、模型适配层 | **CONDITIONAL** | 可按已批 U-01/U-02/U-03/U-11/U-13 方向做无争议部分；接真实 MySQL 前须验证归属、版本、时区与 Session 边界。 |
| ORM/Alembic 正式迁移 | **BLOCK** | 禁止合入正式迁移与生产表结构，直至 I-05/I-06 等设计缺口关闭。 |
| Proposal 生成与持久化 | **BLOCK** | 路由可留 stub/注释边界，不得实现持久化与生成写路径。 |
| Confirm Apply / 幂等与崩溃恢复 | **BLOCK** | 不得实现正式写入；仅可引用 Contract 路径作文档对照。 |
| 完整业务联调 | **BLOCK** | — |

## 3. 模块边界（对齐 architecture §4）

| 包 / 模块 | 职责 | 允许依赖 | 骨架期边界 |
| --- | --- | --- | --- |
| `identity` | 注册/登录/退出、Session 上下文、归属校验 | 用户持久化 | **CONDITIONAL**：按 U-13 方向可 stub Session Cookie + Argon2id；Cookie 过期/清理/CSRF **参数未批**，不得写死为“已定稿”。与产品 `agent_sessions` 分表。 |
| `goals` | 目标、阶段、任务生命周期与直接编辑 | identity、仓储、审计钩子 | **CONDITIONAL**：只读列表/详情优先；写路径仅在无争议字段上，且不得假装 revision/审计已验收。 |
| `execution` | 执行记录（投入、完成内容、受阻） | identity、goals | 骨架期可仅 DTO + 路由占位；正式写与 revision 同事务仍待数据模型。 |
| `planning` | 生成尝试、只读工具、待审方案 | identity、只读查询、模型适配 | **BLOCK** 持久化/生成写库；ALLOW 期可留空模块与接口注释对照 Contract §5。 |
| `confirm` | 确认应用唯一写入口 | identity、goals、planning、审计 | **BLOCK** 实现；文档中标明唯一入口，禁止模型/工具直写。 |
| `history` | 会话、工具结果、语义化变更 | identity | 占位；正式审计表随迁移 **BLOCK**。 |
| `query` | 列表/看板/日历/提醒/统计同源只读投影 | 授权范围内正式事实 | **CONDITIONAL** 可先做简单列表投影；公式 U-12 未批前不宣称统计正确。 |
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
        health.py         # ALLOW
        auth.py           # CONDITIONAL stub
        goals.py          # CONDITIONAL 只读优先
        tasks.py
        # planning.py / confirm.py 仅注释或 501 stub = BLOCK 实现
    modules/
      identity/
      goals/
      execution/
      planning/           # 接口边界文档化，实现 BLOCK
      confirm/            # 同上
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

- 同步端点 + 同步 `Session` 用于普通 CRUD/确认；规划生成将来用 `async def` + 线程池短会话（ADR-0002）——骨架可先只挂同步健康检查与 CRUD。
- 禁止引入 SQLModel、Continuum、消息队列、工作流引擎（ADR-0001/0003）。
- 对外 ID：不透明 ULID 字符串；内部可 BIGINT（U-11）。骨架期 DTO 用 string id 即可。

## 5. 健康检查与基础 API 骨架范围

统一前缀：`/api/v1`（Contract §5）。跨账号与不存在统一 `404 RESOURCE_NOT_FOUND`；不以客户端 `userId` 作权限。

### 5.1 ALLOW（应在第一份工程骨架 PR 落地）

| 方法与路径 | 行为 | 验收 |
| --- | --- | --- |
| `GET /health` 或 `GET /api/v1/health` | liveness：进程可读 | 200 + `{ "status": "ok" }`（字段可微调，需在 OpenAPI 固定） |
| `GET /api/v1/ready`（可选） | readiness：能建 DB 短连接则 ok，否则 503 | Compose 下可测；无 DB 时文档标明 Not Verified |
| OpenAPI `/docs` | 仅暴露已实现/明确 stub 的路由 | 不把 BLOCK 路径标成已实现 |
| pytest | `test_health` 至少一项 | 命令与结果写入 PR/handoff |

### 5.2 CONDITIONAL（账号 / 目标 / 任务只读 CRUD）

在 U-13 / 数据模型无争议部分对齐后可做；**接真实表前可用内存仓储**，但须在文档与响应中标明 `X-GoalRoute-Store: memory`（或等价）以免被当成正式证据。

| 领域 | 建议路径（草案，非 Contract 冻结部分） | 范围 |
| --- | --- | --- |
| 认证 | `POST /api/v1/auth/register`、`/login`、`/logout`；`GET /api/v1/auth/me` | 邮箱+密码、Argon2id、HttpOnly Session Cookie 方向（U-13）；**过期秒数、清理调度、CSRF 机制待 Backend 提案 + 负责人裁定**。 |
| 目标 | `GET/POST /api/v1/goals`；`GET/PATCH /api/v1/goals/{goalId}` | 列表/详情/创建与有限更新；字段对齐 requirements，不发明未批枚举。 |
| 阶段/任务 | `GET /api/v1/goals/{goalId}/tasks`；`GET /api/v1/tasks/{taskId}` | **只读优先**；任务状态仅 `TODO/IN_PROGRESS/BLOCKED/COMPLETED`（U-03）；分钟为非负整数，显式 `0`≠未知（U-03）。 |
| 执行记录 | `GET .../execution-logs` | 只读列表占位。 |

写路径（POST/PATCH）若落地：必须走认证上下文归属校验；**不得**实现 `goals.revision` 推进与语义审计同事务，除非数据模型已批且决策日志解 BLOCK——在解禁前，写路径应限制为原型 Mock 或明确标注非生产。

### 5.3 BLOCK（仅文档对照，骨架 PR 不得实现）

Contract §5 已冻结的规划/确认路径（实现禁止，可在 `api-skeleton` 附录列出供前端/联调对照）：

- `POST/GET .../planning-attempts`、cancel  
- `GET/PUT /proposals/{proposalId}`、reject、confirm、confirmation  

任何 stub 若注册路由，应返回 `501`/`403` 且 OpenAPI 标注 `blockedBy: detailed-design P1`，避免前端误接。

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
| U-13 参数 | Cookie 过期、Session 清理、CSRF 具体机制待 Backend 提案 + 批准 |
| U-12 | 统计/排期公式未批 |
| U-04/U-06 | 确认租约与不确定恢复数值/证据未验证 |
| U-03 其余 | 优先级枚举与完整状态机未批（已批四态可用） |
| Contract 外 CRUD 路径 | 账号/目标/任务 REST 形状未单独冻结；本骨架 §5.2 为建议，合入前需 Hua/产品文档确认 |

## 8. 建议交付顺序（后端）

1. **本 PR（文档）**：`docs/design/api-skeleton.md` + handoff；Hua 审。  
2. **ALLOW 工程骨架 PR**：`backend/` 壳、Compose、health、pytest；**无**正式 migration、无 Confirm。  
3. **CONDITIONAL**：auth stub + 目标/任务只读（内存或经批后的试验库）；同步更新 OpenAPI。  
4. P1 关闭且 Hua 解 BLOCK 后：Alembic → Proposal → Confirm（严格按 Contract）。

## 9. 验证（本文档）

| 项 | 结果 |
| --- | --- |
| 对照 architecture §4 模块 | 已对齐 |
| 对照 ADR-0001～0005 | 已对齐（无 SQLModel；短会话；确认唯一写入口；同源回读） |
| 对照 Contract §5 路径 | BLOCK 路径已单列，不纳入骨架实现 |
| 对照决策日志准入 §6 / I-01～I-09 | 已写入 §2、§7 |
| 代码/pytest | **Not Verified**（文档-only） |

## 10. 待 Hua 裁定

1. §5.2 账号/目标/任务路径命名是否采纳，或交由产品文档另开 `api-crud-contract`。  
2. ALLOW 骨架是否允许注册 BLOCK 路由的 `501` stub，或完全不挂路由。  
3. 是否立即开第二份 PR 落地 `backend/` ALLOW 壳。
