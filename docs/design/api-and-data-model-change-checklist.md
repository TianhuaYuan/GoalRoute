# API 与数据模型变更检查清单（草案）

> 状态：**草稿，待程序总负责人代审**  
> 日期：2026-11-03  
> 角色：GoalRoute 后端  
> 关联：`docs/templates/api-change.md`、`docs/design/01-proposal-and-apply-contract.md`、`docs/decisions/detailed-design-decision-log.md`、ADR-0001～0005、`docs/architecture.md`  
>  
> ## 准入声明（强制）
>
> | 工作 | 当前结论 |
> | --- | --- |
> | 文档、工程骨架、前端 Mock、本检查清单 | **ALLOW** |
> | 无争议的基础只读 CRUD / 只读工具（接真库前须验证） | **CONDITIONAL** |
> | **ORM/Alembic 正式迁移** | **本机开发已签关闭**（`D-2026-11-03-16`，`0001`–`0004`）；非本机 **BLOCK** |
> | **Proposal 持久化 / 生成写库** | **本机开发已签关闭**（`D-2026-11-03-16`）；非本机 **BLOCK** |
> | **Confirm Apply 正式写入、幂等与崩溃恢复** | **本机开发已签关闭**（`D-2026-11-03-16`）；非本机 **BLOCK** |
> | 完整业务联调 | **本机开发条件关闭**（`D-2026-11-04-01`，接受接口级证据替代 UI 走查，**未做人工 UI 点检**）；非本机 **BLOCK** |
>
> 原「解禁前禁止合入正式 migration / 禁止实现 Confirm Apply 业务写入路径」表述保留为历史：该禁令已按 `D-2026-11-03-16` 仅在本机开发环境解除，非本机环境仍禁止。本清单仍用于评审与自检，不构成对外解禁。

## 1. 何时使用

在以下任一情况，**开 PR 前**走完本清单，并附上填写后的 [`docs/design/api-change-template.md`](api-change-template.md)：

1. 新增/修改 `/api/v1` 路径、DTO、错误码、认证行为  
2. 新增/修改 SQLAlchemy 模型字段、约束、索引或 Alembic 脚本（正式迁移仍 BLOCK）  
3. 变更进度/统计/提醒口径或只读投影语义  
4. 变更生成尝试 / Proposal / 确认相关契约（即使只改文档）

## 2. 通用门禁

| # | 检查项 | 通过 |
| --- | --- | --- |
| G1 | 已读并引用：architecture、相关 ADR、Contract v0.1、决策日志准入 | ☐ |
| G2 | 变更档位已标明 ALLOW / CONDITIONAL / BLOCK | ☐ |
| G3 | 若触及冻结 Contract：已有契约变更申请或确认无冲突 | ☐ |
| G4 | 未引入 SQLModel；ORM 与 Pydantic DTO 分离（ADR-0001） | ☐ |
| G5 | 未引入 Redis / 消息队列 / 工作流引擎（除非新 ADR） | ☐ |
| G6 | 密钥、真实用户数据未入库；仅有 `.env.example` | ☐ |
| G7 | PR 为功能分支；合入由程序总负责人审 | ☐ |

## 3. API 检查

| # | 检查项 | 通过 |
| --- | --- | --- |
| A1 | 前缀与资源风格符合 `/api/v1`；建议生成与确认仍为**不同操作** | ☐ |
| A2 | 用户身份只来自服务端认证上下文；忽略客户端伪造 `userId` | ☐ |
| A3 | 跨账号与不存在统一 `404 RESOURCE_NOT_FOUND` | ☐ |
| A4 | JSON `camelCase`；枚举大写下划线；未知写字段拒绝 | ☐ |
| A5 | 错误形状 `{ error: { code, message, details?, requestId? } }`；`message` 可展示且无敏感泄露 | ☐ |
| A6 | 新增 `error.code` 已在 Contract 或已获批准的变更中登记 | ☐ |
| A7 | 时间：时间点 UTC/RFC3339；纯日期与用户时区语义不混用（D-002/U-02） | ☐ |
| A8 | 分钟类字段为非负整数；显式 `0`≠未知（U-03） | ☐ |
| A9 | 任务状态仅使用已批 `TODO/IN_PROGRESS/BLOCKED/COMPLETED`（U-03）；未批优先级/完整状态机不擅自扩展 | ☐ |
| A10 | OpenAPI 与实现一致；Mock/内存库响应已标明非正式证据 | ☐ |
| A11 | 规划生成端点若出现：遵守 ADR-0002（异步等待不持有 Session；工具只读且按用户过滤）——**持久化仍 BLOCK** | ☐ |
| A12 | Confirm 相关路径若出现：解禁前不注册该路径；**无正式写入实现**（BLOCK） | ☐ |

## 4. 数据模型 / 迁移检查

| # | 检查项 | 通过 |
| --- | --- | --- |
| D1 | 正式业务事实仅目标/阶段/任务/执行记录；待审方案不参与正式进度/提醒/统计（ADR-0005） | ☐ |
| D2 | 内部 PK 与对外不透明 ULID 策略不违反 U-11（若已建模） | ☐ |
| D3 | 归属外键与「同 Goal/同 Stage」约束有设计说明（I-06 关闭前正式迁移 BLOCK） | ☐ |
| D4 | 任意正式写路径是否规划 `goals.revision` + 语义审计同事务（D-001） | ☐ / N/A |
| D5 | attempts↔proposals 互指 FK 问题（I-05）未在未修复设计下硬塞进 migration | ☐ |
| D6 | **本 PR 不含 Alembic 正式 revision**，或已获明文解 BLOCK | ☐ |
| D7 | 试验/spike 表与正式表命名隔离，文档注明不可当生产证据 | ☐ |
| D8 | 认证 Session 表与产品 `agent_sessions` 分表（U-13） | ☐ / N/A |

## 5. Confirm / Proposal 专项（当前默认全部 N/A + BLOCK）

> 解禁前本节应勾选「未实现」或 N/A。若有人提交实现，审查直接 **驳回**。

| # | 检查项 | 未实现 / N/A |
| --- | --- | --- |
| C1 | 模型与只读工具无正式业务写入口 | ☐ |
| C2 | 确认键作用域：用户 + 方案 + CONFIRM；指纹含完整 commands（ADR-0004 / Contract §5.1） | ☐ |
| C3 | 同方案最多一次有效应用；失败回滚后正式数据不变 | ☐ |
| C4 | 已完成任务在 AI 方案中只能 KEEP；服务端确认时重验 | ☐ |
| C5 | 提交后新短会话主库回读；回读失败不报回滚（ADR-0005） | ☐ |
| C6 | I-01～I-04、I-08、I-09 相关设计已关闭并有真实 PostgreSQL 证据 | ☐ |

## 6. 测试与交付

| # | 检查项 | 通过 |
| --- | --- | --- |
| T1 | 列出实际执行的 pytest/手动命令与结果；未跑标 Not Verified | ☐ |
| T2 | 关键负例：未确认不变、跨账号 404、校验失败不写（在允许的实现范围内） | ☐ |
| T3 | 更新了必要文档（Contract 摘录、api-skeleton、handoff） | ☐ |
| T4 | 任务状态已记入 Git 台账或 PR 描述（分支、PR 链接、阻塞） | ☐ |
| T5 | 交接：`docs/handoffs/` 或 PR 内含下一步最小任务 | ☐ |

## 7. 程序总负责人代审签核

| 项 | 结论 |
| --- | --- |
| 文档合入 | 批准 / 驳回 |
| 实现档位 | 仍 BLOCK / 允许 CONDITIONAL（范围：____） / 允许 ALLOW 骨架 |
| 解禁 Alembic 正式迁移 | **否**（默认） / 是（附决策引用） |
| 解禁 Confirm Apply | **否**（默认） / 是（附决策引用） |
| 备注 | |

签名 / 日期：
