# 系统设计：总体架构

> 素材草稿，待校方模板校准。事实来源：仓库代码、`docs/architecture.md`、ADR-0001～ADR-0005、已合入 PR。

## 1. 问题与目标

GoalRoute 面向「有明确截止时间、需要拆解执行」的个人目标管理场景。核心流程：

```
目标（Goal） → 生成待审方案（Proposal） → 用户编辑/拒绝/确认（Confirm Apply） → 任务执行记录 → 进度统计
```

系统把「AI 生成」放在**待审方案**层：模型只产出结构化命令，落库与生效由确定性服务执行，用户拥有最终确认权。

## 2. 技术选型

| 层 | 选型 | 依据 |
| --- | --- | --- |
| 后端 | FastAPI、Pydantic v2、SQLAlchemy 2、Alembic | `ADR-0001` D1（数据库基线经 `D-2026-11-03-10` 改为 PostgreSQL 16） |
| 数据库 | PostgreSQL 16 | 事务、唯一约束、`pg_advisory_xact_lock` 支撑幂等与崩溃恢复 |
| 前端 | React + TypeScript + Vite + Tailwind CSS 4 / Radix UI + `motion` + Magic UI（组件源码复用） | `ADR-0001` D2；已移除 antd 与 `@ant-design/pro-components` |
| 运行 | Docker Compose（postgres + backend + frontend） | `D-2026-11-03-12`，本机开发统一容器化 |
| 模型接入 | 可插拔 PlanProvider（mock / deterministic / OpenAI 兼容） | `ADR-0001` D3；`D-2026-11-04-02` |

## 3. 模块边界

后端位于 `backend/app/`：

| 模块 | 职责 | 关键文件 |
| --- | --- | --- |
| `api/routes` | HTTP 路由与依赖装配 | `auth.py`、`goals.py`、`planning.py`、`proposals.py`、`tasks.py`、`diagnostics.py` |
| `services` | 业务事务与幂等 | `planning.py`、`confirm.py`、`providers.py`、`auth.py` |
| `models` | ORM 实体 | `entities.py` |
| `schemas` | 请求/响应契约 | `*.py` |
| `core` | 配置、数据库、错误信封、可观测性 | `config.py`、`database.py`、`errors.py`、`observability.py` |

前端位于 `frontend/src/`：`pages`（目标/规划/详情）、`api`（真实接口适配）、`mock`（演示数据）、`components`、`data`。`VITE_DATA_SOURCE=mock|api` 切换数据源。

## 4. 关键架构决策（已合入事实）

1. **生成与生效分离**：`planning-attempt` 只产出 `Proposal`（`PENDING_REVIEW`），确认应用才写入目标结构（`ADR-0002`）。
2. **确认幂等**：`Idempotency-Key` + 请求指纹 + `confirmation_executions` 记录，重放返回原结果并标 `replayed=true`。
3. **确认互斥与恢复**：`pg_try_advisory_xact_lock` + 60 s 租约（不续租）+ `INTERRUPTED_UNCERTAIN` / `FAILED_ROLLED_BACK` 收敛（`docs/decisions/2026-11-03-u-parameters-finalization.md`）。
4. **Proposal 版本锚定**：提案记录来源版本 `sourceVersion` 与 `proposalRevision`，确认时校验，过期返回 `409 SOURCE_VERSION_CONFLICT`。
5. **任务写入最小化**：`PATCH /tasks/{taskId}` 只做受控状态转换；执行记录以追加为主，仅本人可在创建后 24 小时内更正 `actualMinutes` 与备注并写审计（`D-2026-11-03-13`、`D-2026-11-04-10`）。
6. **错误信封统一**：业务错误沿用既有信封与错误码，不因实现便利新增公共码；框架 404/405 与未捕获异常也走同一信封（`D-2026-11-04-13`）。
7. **可观测性不依赖第三方**：单行 JSON 日志、`requestId` 贯穿（响应头 `X-Request-ID` 与错误信封同值）、进程内有界错误收件箱；重启清空、不落库、不外发，只在本地开发环境可读（`D-2026-11-04-13`）。

## 5. 部署形态

- 本机开发：Docker Compose 三服务；口令只从 `.env` 注入。
- 生产/共享/未知环境：**未定义**（缺主机、域名、TLS、密钥管理方式），对应闸门与操作保持 BLOCK。
- CI：GitHub Actions（`.github/workflows/ci.yml`）：后端 `alembic upgrade head` + `pytest -q`，前端 `npm ci && npm run build`；只用免费托管 runner，不部署。授权记录 `D-2026-11-04-06`。

## 6. 可在论文中展开的点

- 为什么把模型输出限制为「结构化命令 + 服务端校验」而非自由文本。
- 为什么确认应用要用数据库级锁与租约，而非仅应用层互斥。
- 双数据源（mock/api）对演示、联调与验收边界的作用。
- 为何「本地可观测、但不外发」：错误上报的可用性与隐私/成本之间的取舍。
