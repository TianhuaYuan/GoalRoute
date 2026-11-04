# 自研模块的成熟库替代建议

> 角色：开源与 GitHub 项目研究 agent
> 调研日期：2026-11-04 ｜ star 快照 2026-11-04 07:22–07:24 +08:00（GitHub REST API）
> 基线提交：`origin/main` @ `ea65322`（已含 #91 tenacity 采纳）
> 用途：给主开发线的采纳清单；本文只给建议，不改任何代码或依赖。
> 约束：不改变技术基线（React 19 + antd 6 + FastAPI + SQLAlchemy 2 + PostgreSQL 16），不引入 `@ant-design/pro-components`，不引入需要托管服务的依赖。

## 0. 评估口径

- **收益**：是否消除真实的重复实现、降低出错面、提升可测试性；不为「看起来规范」而换库。
- **成本**：改动文件数、是否触及冻结契约、是否需要迁移数据、是否引入重依赖。
- **风险**：许可证、维护状态、版本稳定性、与现有栈的兼容性。
- **结论分级**：**建议采纳**（收益明确、成本可控）｜**可选**（有收益但非必要）｜**暂不采纳**（收益低于成本）｜**不采纳**（契约/架构冲突）。
- star 数与许可证为 API 实查【已验证】；版本号未标注者以 PyPI / npm 为准【未核实】；迁移成本为基于现有代码规模的估算【推断】。

## 1. 现状盘点（自研模块）

| 模块 | 位置 | 现有做法 |
| --- | --- | --- |
| 模型调用与输出校验 | [providers.py](file:///C:/Users/Tianhua/Documents/Trae-CN/temp_20261103_01/GoalRoute/backend/app/services/providers.py) | `httpx` 直连 OpenAI 兼容接口 + 手写 `validate_command_shape` + 失败降级 |
| 配置加载 | [config.py](file:///C:/Users/Tianhua/Documents/Trae-CN/temp_20261103_01/GoalRoute/backend/app/core/config.py) | Pydantic `BaseModel` + 手写 `from_env` 映射 |
| 结构化日志 / 错误收件箱 / 指标 | [observability.py](file:///C:/Users/Tianhua/Documents/Trae-CN/temp_20261103_01/GoalRoute/backend/app/core/observability.py) | 自研 JSON formatter、DSN 脱敏、进程内环形缓冲与计数器 |
| 认证 / 会话 / CSRF | [security.py](file:///C:/Users/Tianhua/Documents/Trae-CN/temp_20261103_01/GoalRoute/backend/app/core/security.py)、[deps.py](file:///C:/Users/Tianhua/Documents/Trae-CN/temp_20261103_01/GoalRoute/backend/app/api/deps.py) | 不透明 token + SHA-256 存储 + Argon2id + 双提交 CSRF + 12h 绝对过期 |
| 变更历史 | [entities.py](file:///C:/Users/Tianhua/Documents/Trae-CN/temp_20261103_01/GoalRoute/backend/app/models/entities.py)（`GoalAudit`） | 语义化事件表（方案、确认、来源版本） |
| 排期算法 | [planning.py](file:///C:/Users/Tianhua/Documents/Trae-CN/temp_20261103_01/GoalRoute/backend/app/services/planning.py) | 确定性规则：按周容量、截止日期、优先级铺排 |
| 前端服务端状态 | [store.tsx](file:///C:/Users/Tianhua/Documents/Trae-CN/temp_20261103_01/GoalRoute/frontend/src/api/store.tsx)、[client.ts](file:///C:/Users/Tianhua/Documents/Trae-CN/temp_20261103_01/GoalRoute/frontend/src/api/client.ts) | React Context + 手写请求、错误信封解析、失效刷新 |
| 前端全局状态 | [store.tsx](file:///C:/Users/Tianhua/Documents/Trae-CN/temp_20261103_01/GoalRoute/frontend/src/store.tsx) | Context + reducer |
| 前端 DTO 校验 | [types.ts](file:///C:/Users/Tianhua/Documents/Trae-CN/temp_20261103_01/GoalRoute/frontend/src/types.ts) | TypeScript 类型（编译期）+ 运行时依赖后端 |

## 2. 候选库总表

| 候选 | Stars（快照） | 许可证 | 替换位置 | 迁移成本 | 结论 |
| --- | --- | --- | --- | --- | --- |
| [pydantic/pydantic-ai](https://github.com/pydantic/pydantic-ai)（`pydantic-ai-slim`） | 21,016 | MIT | `services/providers.py` 的调用与结构化输出 | 中 | **建议采纳（优先 1）** |
| [jd/tenacity](https://github.com/jd/tenacity) | 8,818 | Apache-2.0 | `services/providers.py` 的 HTTP 调用重试 | 低 | **已采纳（2026-11-04，#91）** |
| [pydantic/pydantic-settings](https://github.com/pydantic/pydantic-settings) | 1,496 | MIT | `core/config.py` 的 `from_env` | 低 | **建议采纳（优先 2）** |
| [sqlalchemy-continuum/sqlalchemy-continuum](https://github.com/sqlalchemy-continuum/sqlalchemy-continuum) | 646 | BSD-3-Clause | `models/entities.py` 的行级版本表 | 中 | 可选（语义历史仍自建） |
| [TanStack/query](https://github.com/TanStack/query) | 50,520 | MIT | `frontend/src/api/store.tsx` 的数据获取与缓存 | 中–高 | 需改造（前端 agent，答辩后启动） |
| [colinhacks/zod](https://github.com/colinhacks/zod) | 44,253 | MIT | `frontend/src/api/adapter.ts` 的运行时 DTO 校验 | 中 | 需改造（前端 agent，仅 schema） |
| [hynek/structlog](https://github.com/hynek/structlog) | 4,987 | GitHub 未识别（NOASSERTION，官方为 MIT/Apache-2.0 双许可，需核实） | `core/observability.py` 的日志格式化 | 低–中 | 暂不采纳 |
| [madzak/python-json-logger](https://github.com/madzak/python-json-logger) | 1,759 | BSD-2-Clause | 同上 | 低 | 暂不采纳 |
| [fastapi-users/fastapi-users](https://github.com/fastapi-users/fastapi-users) | 6,260 | MIT | `core/security.py`、`api/deps.py`、`routes/auth.py` | 高 | 不采纳 |
| [authlib/authlib](https://github.com/authlib/authlib) | 5,448 | BSD-3-Clause | 同上 | 高 | 不采纳 |
| [google/or-tools](https://github.com/google/or-tools) | 14,322 | Apache-2.0 | `services/planning.py` 的排期求解 | 高 | 暂不采纳 |
| [pmndrs/zustand](https://github.com/pmndrs/zustand) | 58,889 | MIT | `frontend/src/store.tsx` | 中 | 暂不采纳 |

## 3. 逐项分析与结论

### 3.1 Pydantic AI（建议采纳，优先 1）

- **收益**：`Agent` + `output_type` 可直接替代手写的 JSON 提取、Markdown 代码块剥离与字段形状校验；`TestModel` 让 CI 在无 API key 时也能跑通「工具调用→结构化输出→校验→降级」；Evals 可对最终方案与工具轨迹打分，正好对应论文评测章节。
- **替代位置**：`backend/app/services/providers.py` 中 `OpenAICompatibleProvider.plan` 与 `validate_command_shape` 的**结构校验**部分；`evaluate_commands` 的语义校验（归属、完成态、跨目标引用）必须保留在后端，不能交给模型。
- **迁移成本：中**。仅一个模块，不改数据库、不改对外接口；需新增依赖并锁次版本；需保留现有 `PlanProvider` 协议与「失败降级到确定性规划器」的契约，保证 `provider` 标签与既有测试不变。
- **风险**：v2.x 高频发版（本次实查 v2.65.0），必须锁版本；完整包依赖重，使用 `pydantic-ai-slim` + 所选 provider extra（当前为 OpenAI 兼容端点）。
- **结论**：建议采纳，作为 ADR-0001 D3 的落地实现；先在分支验证，不直接改主干。

### 3.2 Tenacity（已采纳，#91）

- **状态**：主开发线已于 2026-11-04 通过 #91 合入：对外部模型请求的连接错误、超时、429/5xx 做最多 3 次指数退避重试，未改变 `PlanProvider` 契约与降级逻辑，并补充了 provider 重试用例。
- **替代位置**：`backend/app/services/providers.py`。
- **验证**：容器内 `pytest`（含 provider 重试用例）；真实接口用本地 stub 验证重试后回退。
- **结论**：已采纳，不再排期；本节保留为采纳记录。

### 3.3 Pydantic Settings（建议采纳，优先 2）

- **收益**：`config.py` 的手写 `_ENV_FIELDS` 映射与 `from_env` 可由 `BaseSettings` 直接替代，保留字段校验（如 `DATABASE_URL` 必须为 `postgresql+psycopg`）；减少新增环境变量时漏映射的风险。
- **替代位置**：`backend/app/core/config.py`。
- **迁移成本：低**。一个文件；需保证 `.env` 加载行为与现有 Docker Compose 注入一致，单测覆盖默认值与非法值。
- **风险**：收益偏工程性，不影响业务；1,496★、MIT。
- **结论**：建议采纳；若答辩前时间紧张，可与 3.1/3.2 一起作为「低风险工程债清理」提交。

### 3.4 SQLAlchemy-Continuum（可选）

- **收益**：自动生成行级版本表，能记录任务字段的前后值。
- **替代位置**：可作为 `tasks` 的行快照补充，不能替代 `GoalAudit` 的语义事件（方案、确认人、来源版本）。
- **迁移成本：中**。必须在 `declarative_base()` 之前 `make_versioned()`、`create_all()` 之前 `configure_mappers()`（既有评估已踩坑并记录）；会新增版本表与迁移；PostgreSQL 方言需另验。
- **结论**：可选，暂不采纳。当前 `GoalAudit` 已满足 R11 的语义追溯；引入双套历史会增加送审时的解释成本。

### 3.5 TanStack Query（可选，答辩后评估）

- **收益**：统一缓存、失效与重试，天然服务「列表/看板/日历同一数据源变更后同步」；可替代 `api/store.tsx` 里手写的刷新逻辑。
- **替代位置**：`frontend/src/api/store.tsx`、各页面数据获取 hooks。
- **迁移成本：中–高**。所有页面都要改数据获取方式，且现有 52 条 Vitest 用例需同步调整；答辩前一周做大规模前端重构风险高。
- **结论**：可选，答辩后再评估；现阶段保留自研 store，先补「变更后各视图刷新」的测试。

### 3.6 Zod（可选）

- **收益**：在 API 边界做运行时 DTO 校验，捕获后端字段漂移。
- **替代位置**：`frontend/src/api/adapter.ts`。
- **迁移成本：中**。需为所有 DTO 写 schema；当前 adapter 已有映射测试，收益主要是「错误更早暴露」。
- **结论**：可选，非必要；不纳入本轮。

### 3.7 structlog / python-json-logger（暂不采纳）

- **收益**：成熟的 JSON 日志与上下文绑定。
- **不采纳理由**：现有 `observability.py` 仅约 90 行，已满足「stdout JSON + DSN/凭据脱敏」的本地免费要求；`ErrorInbox` 与 `RequestMetrics` 是自研语义，换日志库并不替代它们。换库不减少代码量，反而增加依赖与迁移验证面。另 structlog 的 GitHub 许可证识别为 NOASSERTION（官方为双许可），送审材料需额外解释。
- **结论**：暂不采纳。

### 3.8 FastAPI Users / Authlib（不采纳）

- **不采纳理由**：本项目认证是**契约的一部分**：不透明会话 token、SHA-256 存储、双提交 CSRF、401/403 判定顺序、12 小时绝对过期（U-13）。fastapi-users 面向 JWT/异步适配器，Authlib 面向 OAuth/OIDC，替换会重写路由与依赖，且需重新证明所有安全断言。收益（少写约 100 行）远低于回归风险。
- **结论**：不采纳；保留现有实现与测试。

### 3.9 OR-Tools（暂不采纳）

- **收益**：约束求解能力强，可处理复杂排期（多资源、依赖、优先级）。
- **不采纳理由**：当前约束是「每周可投入分钟 + 截止日期 + 优先级」，确定性规则已可解释、可测试；OR-Tools 引入二进制体积与建模成本，且求解结果的可解释性反而下降。保留规则接口，待约束复杂化再评估。
- **结论**：暂不采纳。

### 3.10 Zustand（暂不采纳）

- **收益**：更轻的全局状态管理。
- **不采纳理由**：当前 Context + reducer 规模可控，页面级测试已覆盖状态流转；替换收益低。
- **结论**：暂不采纳。

## 4. 建议优先采纳的 3 个依赖（结论）

| 优先级 | 依赖 | 许可证 | 落点 | 预期收益 | 主要风险 / 缓解 |
| --- | --- | --- | --- | --- | --- |
| 1 | `pydantic-ai-slim`（+ provider extra） | MIT | `services/providers.py` | 类型化输出、无 key 测试、评测口径 | 版本快 → 锁次版本；先分支验证，保留降级契约 |
| 2 | `pydantic-settings` | MIT | `core/config.py` | 去掉手写 env 映射，减少漏配 | 保证 `.env` 与 Compose 注入行为一致；补默认值测试 |
| 3 | `slowapi` | MIT | `main.py` / `routes/auth.py` | 登录/注册限流，降低暴力尝试面 | 需先量测阈值；单实例内存存储，测试需放宽 |

**已采纳**：`tenacity`（Apache-2.0）于 2026-11-04 随 #91 合入，作为 provider 重试实现；不再重复排期。

**不在本轮采纳但值得记录**：TanStack Query（前端线，答辩后评估，用于多视图缓存一致性）、SQLAlchemy-Continuum（行快照可选）、Zod（前端适配层，需改造，仅 schema 校验）。

## 5. 附：供合并入口汇总到 `docs/ai/oss-reuse-audit.md` 的条目

| 条目 ID | 类型 | 来源 | 结论 | 替代位置 / 备注 |
| --- | --- | --- | --- | --- |
| OSS-009 | 依赖替代 | pydantic-ai（MIT，21,016★） | 建议采纳（优先 1） | `backend/app/services/providers.py`；用 slim + provider extra，锁版本 |
| OSS-010 | 依赖替代 | tenacity（Apache-2.0，8,818★） | 已采纳（2026-11-04，#91） | `providers.py` HTTP 调用；已合入 |
| OSS-011 | 依赖替代 | pydantic-settings（MIT，1,496★） | 建议采纳（优先 2） | `backend/app/core/config.py` |
| OSS-012 | 依赖替代 | sqlalchemy-continuum（BSD-3，646★） | 可选，暂不采纳 | 行快照不替代 `GoalAudit` 语义事件 |
| OSS-013 | 依赖替代 | TanStack Query（MIT，50,520★） | 需改造（前端 agent，答辩后启动） | `frontend/src/api/store.tsx` |
| OSS-014 | 依赖替代 | zod（MIT，44,253★） | 需改造（前端 agent，仅 schema） | `frontend/src/api/adapter.ts` |
| OSS-015 | 依赖替代 | fastapi-users / Authlib | 不采纳 | 与令牌/CSRF 契约及 U-13 参数冲突 |
| OSS-016 | 依赖替代 | OR-Tools（Apache-2.0，14,322★） | 暂不采纳 | 现规则可解释，重依赖收益低 |
| OSS-017 | 依赖替代 | structlog / python-json-logger | 暂不采纳 | 现日志与 ErrorInbox 已满足需求 |

## 6. 访问记录

- 元数据：`https://api.github.com/repos/{owner}/{repo}`，未认证请求。
- 访问时间：2026-11-04 07:22–07:24 +08:00。
- 版本说明：pydantic-ai 最近 release 为 v2.65.0（2026-11-03，API 实查）；其余候选版本号未逐项核实，以 PyPI/npm 为准。
- 未核实项：各候选在 Python 3.12 / PostgreSQL 16 / 现有依赖组合下的实际安装与运行验证（本轮**未安装、未运行**，结论基于公开文档与代码规模判断）。
