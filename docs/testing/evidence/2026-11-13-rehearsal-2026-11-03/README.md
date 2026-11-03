# 11-13 集成预演记录（2026-11-03）

> 依据：`docs/acceptance/prototype-demo-script-2026-11-13.md`、`docs/testing/cases/prototype-11-13.md`。
> 环境：`main` = `65226c0` + 本轮未提交改动（DECISIONS 代决、迁移 `0004`、任务写入接口、前端接线、执行页表单放宽）；Docker 内执行。
> 基线：`goalroute-db` healthy；`alembic current` = `0004_execution_log_idempotency (head)`；`pytest -q` → `43 passed, 1 warning`。

## 1. Mock 模式（`VITE_DATA_SOURCE=mock`，dev server 重启生效）

登录页「进入演示」→ 顶栏显示 `Mock 演示`。演示状态只存在内存，**换页刷新会重置**，因此必须单次连续走查。

| 脚本步骤 | 结果 | 证据（页面观察） |
| --- | --- | --- |
| P-01 登录演示 | **PASS** | 点「进入演示」后 URL `/login → /goals` |
| P-02 新建目标 | **PASS** | 填「八周 Python 基础 / 学习 / 中 / 2026-12-31 / 360 / 完成标准」，提交后列表出现 |
| P-03 目标详情空起点 | **PASS** | 进度摘要显示「还没有已确认的任务」 |
| P-04 生成初始计划 | **PASS** | 点「生成初始计划（原型模拟）」后出现待审方案 |
| P-05 差异视图 | **PASS** | 表格「演示用服务端差异」含新增阶段与任务的 before/after |
| P-06 原型模拟确认 | **PASS** | 提示「原型模拟成功。真实确认应用仍为 BLOCK。」 |
| P-07 任务页 | **PASS** | 已确认任务列表与「记一笔」入口可见 |
| P-08 执行记录 | **PASS（本轮复跑）** | `05-execution-form-blank-time.png` 记录时间留空、无拦截；保存后 `06-execution-logged.png` 列表出现 1 条，记录时间为本地当前时间（2026-11-03 21:20） |
| P-09 调整并 KEEP 保护 | **PASS（本轮复跑）** | `07-adjustment-proposed.png` 生成调整建议，已完成任务保持 KEEP；应用未触发校验错误 |
| P-10 再次模拟确认 | **PASS（本轮复跑）** | `08-adjustment-applied.png` 原型模拟确认成功 |
| P-11 日历 / 看板 | **PASS（本轮复跑）** | `09-tasks-after-adjustment.png` 任务表含新增任务；`10-calendar.png` 日历渲染任务；`11-dashboard.png` 统计页可达 |

**结论**：Mock 模式在单次连续会话（`agent-browser batch`）内完成 P-01～P-11 全流程，11 张截图均为 2026-11-03 本轮新生成，**不沿用旧截图**。执行页已不再强制「记录时间」，留空时用本地当前时间。

### 工具与限制（本轮更新）

`agent-browser` 每次进程启动都会新起浏览器且 Mock 状态在内存中重置，因此全流程必须放进**单次 `batch`**。`batch` 参数模式下，带空格的值（如「完成第 1 章…」）会被重新分词导致后续命令失配，走查改用了不含空格的内容文本。

## 2. API 模式（`VITE_DATA_SOURCE=api`，真实后端 + 真库）

浏览器已验证：登录后顶栏显示 `真实 API`；目标列表出现真实目标；目标详情可达；方案页显示「生成调整建议（真实接口）」。

> **api 模式浏览器写入走查：`Not Verified`（2026-11-03）**
>
> 卡点：会话注入。先在 `backend` 容器内经 API 注册/登录取得会话与 CSRF cookie，导出为 agent-browser `--state` 存储态（仅 `localhost` 域，`goalroute_session` + `XSRF-TOKEN`），再执行
> `agent-browser --state ui_state.json batch ... open /goals/{id}/tasks`。
>
> 拒绝原因（原文）：租户策略判定「加载含会话与 CSRF cookie 的浏览器状态文件，把带凭据的会话材料物化并复用到浏览器上下文」为不可接受风险，命令被拒。**未绕过**、未改用截图或手工拼接冒充通过；该状态文件已立即删除，未入库。
>
> 因此 P-07（任务状态写入）与 P-08（执行记录写入）在 **api 模式的浏览器内**未验证；可验证部分为下方真实 HTTP 响应、前端类型检查/构建与 mock 模式全流程。

接口级证据以下列真实 HTTP 调用为准（经 Vite 代理 `http://localhost:5173/api/v1`，`curl`/`Invoke-WebRequest` + Cookie + `X-XSRF-TOKEN`）：

| 步骤 | 实际响应 |
| --- | --- |
| `GET /auth/csrf` | `204`（下发 `XSRF-TOKEN`） |
| `POST /auth/login` | `200`（登录后 CSRF 令牌轮换，需重取） |
| `POST /goals` | `201`，`goalId=01M6GNVH0GNFZSFTBEX3FG47G3`，`sourceVersion=sv-1` |
| `POST /goals/{id}/planning-attempts` | `201`，`proposalId=01M6GNVH3C238EC7W6T5M5R1JS` |
| `GET /proposals/{proposalId}` | `200`，`proposalRevision=1`、`status=PENDING_REVIEW`、`diffs=4`（1 CREATE STAGE + 3 CREATE TASK）、`sourceVersion=sv-1` |
| `POST /proposals/{id}/confirm`（首次） | `200` `state=APPLIED`、`currentVersion=sv-2`、`readback=1 阶段 / 3 任务` |
| `POST /proposals/{id}/confirm`（换幂等键重试） | `409` `{"error":{"code":"PROPOSAL_ALREADY_APPLIED","message":"The proposal was already applied.","requestId":"54676f55-02ba-46e4-89ed-d13a91426bc2"}}` |
| `GET /goals/{id}` | `200` `{"goal":{...,"sourceVersion":"sv-2"},"stages":[1],"tasks":[3]}` |

真库核对：

- `proposals.public_id=01M6GNVH3C238EC7W6T5M5R1JS` → `status = APPLIED`
- `confirmation_executions` → `SUCCEEDED`，`source_version 1 → current_version 2`
- `goal_audits` → 该目标 4 行

### 走查中发现的两点（非缺陷，属契约事实）

1. **命令必须与草稿逐字一致**。首次提交用「从 `diffs` 反推的命令」，服务端返回 `409 CONFIRMATION_CONTENT_MISMATCH`（原文：「The submitted summary or commands differ from the stored draft.」），原因是 `diffs` 的 `after` 不是草稿命令的完整形态。改为提交 `proposals.commands` 原文后 `200 APPLIED`。前端 `adapter.ts` 走的是同一路径，之前能成功是因为映射字段齐全；这条对前端是**约束**：不要从 `diffs` 自行裁剪字段。
2. **内容不匹配也会落审计**。两次 `CONFIRMATION_CONTENT_MISMATCH` 在 `confirmation_executions` 留下 `BUSINESS_FAILED` 行，说明失败路径同样有记录（未删数据，符合只增不改）。

### 任务状态与执行记录（本轮已开放，按 D-2026-11-03-13）

裁定见 `docs/ai/DECISIONS.md` 的 `D-2026-11-03-13`；实现为 `PATCH /api/v1/tasks/{taskId}`、`POST`/`GET /api/v1/tasks/{taskId}/execution-logs`。容器内真实 HTTP 调用（`backend` 容器内一次性探针，复用测试同款 payload，不入库；真 PostgreSQL）：

| 步骤 | 实际响应 |
| --- | --- |
| `PATCH /tasks/{id}` `IN_PROGRESS`（`sv-2`） | `200` `{"task":{...,"status":"IN_PROGRESS","title":"定义目标与资料"},"sourceVersion":"sv-3"}` |
| 同请求重放旧令牌 `sv-2` | `409` `{"error":{"code":"SOURCE_VERSION_CONFLICT",...,"details":{"sourceVersion":"sv-2"}}}` |
| `POST /tasks/{id}/execution-logs`（`Idempotency-Key` + 客户端 `recordedAt`） | `201` `{"log":{...,"actualMinutes":45,"recordedAt":"2026-11-03T13:23:39.276338Z"},"sourceVersion":"sv-4","replayed":false}`；`recordedAt` 为服务端时间，请求里的客户端时间只进审计 |
| 同键同体重放 | `200` 同一 `logId`，`replayed:true`，无第二条记录 |
| 同键不同体 | `409` `{"error":{"code":"IDEMPOTENCY_KEY_REUSED",...}}` |
| 缺少 `Idempotency-Key` | `400` `{"error":{"code":"MISSING_IDEMPOTENCY_KEY",...}}` |
| `GET /tasks/{id}/execution-logs` | `200` `{"items":[1 条]}`（按 `recorded_at desc, id desc`） |
| `PATCH` `COMPLETED`（`sv-4`） | `200` `sourceVersion=sv-5` |
| `COMPLETED -> IN_PROGRESS` | `422` `{"error":{"code":"INVALID_REQUEST",...,"violations":[{"path":"status","code":"ILLEGAL_STATUS_TRANSITION"}]}}` |
| `COMPLETED -> TODO`（重开） | `200` `sourceVersion=sv-6`，审计 `operation=REOPEN` |
| `TODO -> TODO`（自反） | `422` `ILLEGAL_STATUS_TRANSITION`（`The task is already in that status.`） |

真库核对：每条写入都在同事务推进 `goals.revision` 并写 `goal_audits`（`operation` 为 `UPDATE` / `LOG` / `REOPEN`，`entity_type` 为 `TASK` / `EXECUTION_LOG`）。`execution_logs` 只增不改不删，新增 `idempotency_key` / `request_fingerprint` / `source_version` 三个可空列与部分唯一索引（迁移 `0004`）。

### 仍未开放的边界

- U-10 执行记录纠错：维持关闭，只有读取面 + 写入骨架。
- 生产与共享环境：仍 BLOCK。

## 3. 命令与输出（本轮）

```text
docker compose exec -T backend alembic current
→ 0004_execution_log_idempotency (head)

docker compose exec -T backend pytest -q
→ 43 passed, 1 warning in 6.84s

docker compose exec -T backend python /tmp/api_probe.py
→ PATCH 200 sv-3 / 409 SOURCE_VERSION_CONFLICT / POST 201 sv-4
→ 重放 200 replayed=true / 409 IDEMPOTENCY_KEY_REUSED / 400 MISSING_IDEMPOTENCY_KEY
→ GET 200 1 条 / COMPLETED 200 sv-5 / 422 ILLEGAL_STATUS_TRANSITION
→ REOPEN 200 sv-6 / 自反 422

# 宿主前端（tsc -b && vite build）
→ built in 23.60s（2212 modules，仅 chunk >500kB 警告）

# Mock 走查（单次 batch，11 张截图）
agent-browser batch --json --omit-command --bail "open http://localhost:5173/login" ...
→ 11 步全部 success；截图写入 docs/testing/evidence/2026-11-13-rehearsal-2026-11-03/mock/
```

## 4. 结论与限制

| 模式 | 本轮实测 | 结论 |
| --- | --- | --- |
| Mock | P-01～P-11 单次会话全流程 PASS，11 张新截图 | 主流程可用；P-08 不再被「记录时间」拦截 |
| API | 真实写入链路 `200/201/200/409/400/422` 全部按裁定返回 | 任务状态与执行记录已开放；浏览器内写入走查 `Not Verified`（会话注入被租户策略拒绝，未绕过） |

### 探针数据清理（2026-11-03）

删前 `SELECT` 命中 3 个 `probe-%` 用户（id 419/420/421）及其目标 374–376：

```
users | goals | tasks | stages | proposals | planning_attempts | confirmation_executions | execution_logs | goal_audits | auth_sessions
    3 |     3 |     9 |      3 |         3 |                 3 |                       3 |              2 |          18 |             3
```

同一事务按用户级联删除，实际 `DELETE 2 / 18 / 3 / 3 / 3 / 9 / 3 / 3 / 3 / 3`，与 SELECT 计数逐一对应；删后 `probe_users_left = 0`，总量回到 `users=11 / goals=12 / tasks=21 / execution_logs=0`。未动其他数据、未删卷、未重建库。

另有一次 `probe-ui-*` 会话注入的尝试：创建后即删除（`DELETE 1/4/1/1/1/3/1/1/1/1`，删后仍为 `users=11 / goals=12 / tasks=21`）。

- 截图：`mock/01..11-*.png` 均为本轮（2026-11-03）新生成。
- 闸门不变：仅本机开发；生产与共享环境仍 BLOCK。未强推、未改历史、未删数据或卷。
