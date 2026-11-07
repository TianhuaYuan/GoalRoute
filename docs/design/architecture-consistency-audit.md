# 架构一致性审查（当前实现 vs 冻结基线）

> 日期：2026-11-04
> 角色：架构师（只读审查）。**本文不改任何业务代码**；每条偏差标明归属实现线与建议动作，由对应实现线在独立分支处理。
> 方法：静态阅读 `backend/app`、`frontend/src`、`docker-compose.yml`、`.github/workflows/ci.yml` 与 `docs/architecture.md`、`docs/design/api-skeleton.md`。未做运行时复现的部分已注明。
> 严重度：**S1** = 影响正确性/安全/生产可用，答辩前应处理或明确说明；**S2** = 结构或口径问题，可在交付后处理；**S3** = 文档/命名漂移，低风险。

## 1. 总览

| 严重度 | 数量 | 结论 |
| --- | --- | --- |
| S1 | 5 | 生产入口与容量、统计时区口径、生成链路事务边界、文档数据库基线 |
| S2 | 5 | 路由绕过领域层、读路径不分页、前端错误分支与 mock 写入 |
| S3 | 3 | 模块空壳/文档措辞、页面耦合 mock 工具函数、诊断端点命名 |

**最重要的一句**：业务不变量（确认同事务、幂等、乐观锁、回读、归属过滤）在 `services/confirm.py` 与 `routes/tasks.py` 里是**真实实现且测试覆盖**的；主要偏差不在确认链路，而在**生成链路的分层与事务边界**、**统计/日历口径**、以及**生产化基础设施缺失**。

## 2. S1 偏差

### S1-01 统计与日历的时区口径分叉

- **证据**：统计固定 `USER_TIMEZONE = ZoneInfo("Asia/Shanghai")`（`backend/app/api/routes/goals.py:47`），逾期判断用 `datetime.now(USER_TIMEZONE)`（`:323`）；日历却按 `query > user.timezone > 默认` 解析（`:67-95`、`:364`、`:380`）。
- **影响**：非上海时区用户在 23:00–24:00 等边界会看到"统计说逾期、日历说未逾期"；统计接口也不接受 `timezone` 参数，与日历 DTO 不一致。
- **归属**：后端线。
- **建议**：统计增加 `timezone` 查询参数并复用 `_resolve_timezone`；或统一由用户 profile 时区驱动，禁止路由级常量。补一条跨时区一致性用例（同一 goal 在 `America/New_York` 下 stats 与 calendar 的 `today` 相同）。
- **验收**：`GET /goals/{id}/stats?timezone=America/New_York` 与 `GET /goals/{id}/calendar?timezone=America/New_York` 的 `today` 一致；既有统计测试不回归。

### S1-02 生成方案在 HTTP 路由内完成领域流程，且一请求多次提交

- **证据**：`backend/app/api/routes/planning.py:162-280` 在路由内完成：归属校验、幂等查重、`PlanningAttempt` 写入并 `commit()`（`:204`）、调用 provider（`:218`）、CAS 收敛（`:239-261`）、`Proposal` 写入并再次 `commit()`（`:278`）。
- **影响**：
  1. 违反 `docs/architecture.md` §4 "路由只做输入与认证上下文转换 → 应用用例执行业务规则"；
  2. 进程在 `:204` 后、`:278` 前崩溃会留下 `RUNNING` attempt，只能靠 `_converge` 在后续读请求收敛，不是主动恢复；
  3. 一次 HTTP 请求内多次提交，失败语义难以统一；
  4. provider 网络调用期间 `Session` 仍处于打开状态（`session_scope` 包裹整个 `:174-280`），与 ADR-0002 "模型等待不持有数据库会话"的字面要求不符（连接是否已归还取决于驱动，静态无法确认）。
- **归属**：后端线。
- **建议**：抽出 `modules/planning`（或 `services/planning_attempts.py`）承载用例；路由只做 DTO 转换；将"登记 RUNNING"与"生成结果落库"分成两个明确的短事务，生成期间显式关闭 Session；补进程中断恢复测试。
- **验收**：路由文件不再出现 `session.commit()`；`planning-attempts` 全量测试与并发/恢复测试通过。

### S1-03 生产入口、进程模型与数据库连接池不足

- **证据**：`docker-compose.yml:52-53` 直接暴露 8000 且 `uvicorn` 单进程；`backend/Dockerfile:22` 同样单进程；`backend/app/core/db.py:24-25` `pool_size=2, max_overflow=0`；全仓无 nginx/TLS 部署配置。
- **影响**：无 HTTPS；2 个连接即可能触发 `pool_timeout`；单 worker 下生成/统计等长请求阻塞其他请求。B 档不可用。
- **归属**：后端线 + 运维脚本（实现线）。
- **建议**：按 [生产就绪设计](production-readiness.md) §4/§6 执行：Nginx TLS、Gunicorn 2 worker、每 worker 池 5/5、健康探针、资源限额。**架构侧只给口径，不改 compose。**
- **验收**：见 production-readiness §6 第 1–7 项。

### S1-04 可观测性不持久、生产不可见

- **证据**：`backend/app/core/observability.py:1-6,93-177` 日志只写 stdout，指标与错误收件箱为进程内 `deque`/计数器；`routes/diagnostics.py:18-20` 仅 `APP_ENV=local` 可见。
- **影响**：重启丢证据；无 5xx/延迟告警；生产无法看到指标。
- **归属**：后端线 + 运维。
- **建议**：新增只读 `/metrics`（Prometheus 文本格式，内网/鉴权），日志落盘或采集，Grafana 看板与告警；保留现有 JSON 字段与脱敏。
- **验收**：production-readiness §6 第 8–10 项。

### S1-05 文档数据库基线与实现不一致（MySQL → PostgreSQL 16）

- **证据**：`docs/architecture.md:9,32,43,64,104,143` 与 `docs/decisions/0003-modular-monolith-and-single-database.md:8,12` 仍写 MySQL；实际 `docker-compose.yml:11` 为 `postgres:16`，`.env.example:3` 与 `D-2026-11-03-10` 明确改为 PostgreSQL 16。
- **影响**：答辩材料、论文与代码不一致；评审追问"到底用的什么库"时容易失分。
- **归属**：架构线（本文已加实施基线说明）；论文与 ADR 由文档线后续同步。
- **建议**：在 ADR-0003 增加"实施修订：PostgreSQL 16"注记（不重写历史），论文统一写 PostgreSQL 16；代码注释中的 "MySQL" 字样一并清理（`health.py:1,41`）。
- **验收**：全仓 `grep -ri mysql docs backend` 仅剩历史说明或 0 命中。

## 3. S2 偏差

### S2-01 路由直接操作 ORM，`app/modules/*` 为空壳

- **证据**：`backend/app/modules/` 下仅空包；`routes/goals.py:300-311,366-377`、`routes/confirm.py:80-89` 直接 `select()`；`routes/planning.py` 直接 `update()`；`services/confirm.py` 直接 `select(Proposal).with_for_update()`。
- **影响**：领域规则散落在路由，复用与测试成本高；`api-skeleton.md:31-44` 声称的 "路由 → 用例 → 仓储" 未落地。
- **归属**：后端线（渐进式，不必一次重构）。
- **建议**：先抽只读查询到 `modules/query`，再抽 planning 用例；确认链路已集中在 `services/confirm.py`，可保留为事实领域层，后续再迁入 `modules/confirm`。
- **验收**：新代码不得再在路由内写多步事务；至少 `GET confirmation` 与 `stats/calendar` 查询移出路由。

### S2-02 详情/统计/日历读路径不分页、整表加载

- **证据**：`routes/goals.py:134-143` 目标列表无 `limit`；`:306-311` 统计加载该目标全部 tasks 与 logs；`:375-377` 日历加载全部 tasks；`routes/tasks.py:318-333` 执行记录列表未分页；目标详情（`goals.py:587+`）返回全部阶段/任务/记录。
- **影响**：万级任务时内存与延迟上升；与扩展性设计 §13 "任务规模到万级"冲突。
- **归属**：后端线。
- **建议**：统计改 `COUNT/SUM` 聚合；日历按 `from/to` 日期范围过滤；列表加分页；补 `(goal_id, due_date)`、`(goal_id, status)` 索引（需迁移，保持可逆）。
- **验收**：300+ 任务现状测试不回归；新增 5k 任务压测记录 P95。

### S2-03 前端未集中处理 409/422，且 mock 模式在客户端改写正式事实

- **证据**：`frontend/src/api/client.ts:93-105` 只统一抛 `HttpError`，无按状态码分支；`frontend/src/api/store.tsx:366-373` 在 store 内手工匹配 `INVALID_PROPOSAL`；`frontend/src/mock/store.tsx:373-394` 的 `confirmShownDiffs` 调 `mockApplyDiffs` 直接改写 tasks/stages。
- **影响**：409 `SOURCE_VERSION_CONFLICT` 不会自动刷新/提示重试；mock 模式存在"前端可写副本"，若误用于联调会与后端事实分叉。
- **归属**：前端线。
- **建议**：client 层集中映射 409/422/403 到可识别错误类型；mock 的本地 Apply 明确标注"仅演示"，并在文档/构建开关上禁止与 API 模式混用。
- **验收**：409 用例在 Vitest 中有断言；mock 模式 README/注释写明非事实源。

### S2-04 确认失败记录使用独立事务，语义需与"同事务"不变量区分

- **证据**：`services/confirm.py:435-461` 在确认事务失败后，另开短事务写 `BUSINESS_FAILED` / `FAILED_ROLLED_BACK`。
- **影响**：这是**有意设计**（失败也要留痕），但容易被误读为"确认链路两个事务"。
- **归属**：架构线（文档澄清）；后端线（保持现状）。
- **建议**：在 ADR-0006 与架构 §11.3 明确："业务写入与状态变更同事务；失败记录是事后独立事务，不参与业务一致性。"
- **验收**：文档已澄清，无代码改动。

### S2-05 生成 provider 在 Session 作用域内调用外部网络

- **证据**：`routes/planning.py:174-218` 的 `with session_scope(...)` 覆盖 `generate_plan` 调用；ADR-0002 要求模型等待不持有会话。
- **影响**：连接池占用时间被外部延迟放大；provider 超时可能拖住连接。
- **归属**：后端线。
- **建议**：快照读取与 attempt 登记用独立短会话；关闭后再调用 provider；结果落库用新短会话 + CAS。
- **验收**：provider 慢响应（>10s）时连接池等待指标不上升；并发 10 个生成请求无 `pool_timeout`。

## 4. S3 偏差

### S3-01 文档措辞与模块空壳

- **证据**：`backend/app/api/routes/health.py:1,41` 仍写 "MySQL"；`docs/design/api-skeleton.md:14,44` 写 "单一 MySQL" 且 "planning/confirm 不注册路由"（已被实现超越，属历史设计稿）。
- **建议**：文档线批量改为 PostgreSQL 16，并给 api-skeleton 加"历史设计稿，已被实现取代"标注。

### S3-02 页面直接依赖 mock 工具函数

- **证据**：`frontend/src/pages/ExecutionPage.tsx:7`、`TasksPage.tsx:22`、`PlanningPage.tsx:24` 直接 import `mock/engine.ts` 的 `tasksForGoal/stagesForGoal/hasEffectiveChange/createId/isTaskDraft`。
- **影响**：页面耦合 mock 实现细节；当前行为等价，未来排序规则分叉会出问题。
- **建议**：把纯函数移到 `src/lib/` 或由 `StoreApi` 提供；前端线排期处理。

### S3-03 诊断端点命名与生产隔离

- **证据**：`routes/diagnostics.py:1-20` 端点注册在所有环境，仅靠 `APP_ENV` 返回 404。
- **影响**：可接受，但生产暴露路由表面增加；误配 `APP_ENV=local` 会泄露进程内错误摘要。
- **建议**：生产构建不注册该 router；至少启动时断言 `APP_ENV != local` 时诊断端点不可达。

## 5. 已核对且未发现偏差的部分

- 确认链路：幂等作用域、同键同内容重放、内容指纹、终态守卫、advisory lock、`FOR UPDATE`、`revision` CAS、回读新短会话，均在 `services/confirm.py` 有实现（`:105-137`、`:300-439`、`:642-704`）。
- 归属过滤：抽查 `routes/goals.py`、`routes/tasks.py`、`routes/planning.py`、`routes/confirm.py` 的按 ID 查询均带 `user_id` 或经 `goal.user_id` 校验；未发现信任客户端 `userId` 的路径。
- 任务状态机：四态白名单与显式 REOPEN 在 `routes/tasks.py:46-51,245-255` 实现，`PATCH`（`:205-315`）与执行记录（`:339-433`）都在同事务推进 `goals.revision` 并写 `GoalAudit`。
- 前端唯一 HTTP 出口：8 个页面均经 `useDemoStore()`，未发现页面直连 `fetch`。
- 错误信封、CSRF、幂等键注入在 `frontend/src/api/client.ts` 统一处理。

## 6. 建议处理顺序（供实现线排期）

1. **S1-01 时区口径**（1 个小 PR，补测试，风险低、收益高）。
2. **S1-05 文档统一 PostgreSQL**（纯文档，答辩前必做）。
3. **S1-03/S1-04 生产入口与可观测性**（按 production-readiness §6 的 5 项落地）。
4. **S1-02/S2-05 生成链路分层与会话边界**（中等重构，需回归 planning/confirm 全量测试）。
5. S2-02 分页/聚合与索引（可在万级压测后决策）。
6. S2-03/S3-02 前端错误分支与 mock 工具解耦（前端线独立排期）。

**架构侧不再自行修改上述代码或主入口文档**；本清单作为实现线的输入。