# 2026-11 答辩测试证据索引

> 记录时间：2026-11-04（Asia/Shanghai）
> 分支：`test/quality-requirement-gaps`（基于 `origin/main@4ffe966`）
> 范围：`backend/tests/`、`docs/testing/`；两处业务代码最小修复已在 §4 单列。
> 原始输出：同目录 `pytest-full.txt`、`negative-and-concurrency.txt`、`concurrency-rounds.txt`、`frontend-vitest.txt`。

## 1. 环境与复现命令

答辩机的开发栈由其他线持有，本线不重建共享容器，也不写共享库 `goalroute_dev` 的业务数据。做法是用同一个 PostgreSQL 16 实例上的独立库，加一个挂载本工作树的**一次性**后端容器：

```powershell
# 1) 独立测试库（只建一次，可重复跑）
docker exec goalroute-db psql -U postgres -c "CREATE DATABASE goalroute_quality_test"

# 2) 表结构由仓库迁移创建
docker run --rm --network goalroute_default `
  -v "<worktree>\backend:/app" `
  -v "<worktree>\.wheels:/wheels" `
  -w /app `
  -e "DATABASE_URL=postgresql+psycopg://postgres:<password-from-container>@db:5432/goalroute_quality_test" `
  goalroute-backend sh -lc "alembic upgrade head"

# 3) 全量后端测试 + 覆盖率
docker run --rm --network goalroute_default `
  -v "<worktree>\backend:/app" -v "<worktree>\.wheels:/wheels" `
  -v "<worktree>\docs\testing\evidence\2026-11-defense:/evidence" `
  -w /app `
  -e "DATABASE_URL=postgresql+psycopg://postgres:<password-from-container>@db:5432/goalroute_quality_test" `
  goalroute-backend sh -lc "pip install --no-index --find-links /wheels tenacity pytest-cov; python -m pytest -q --cov=app --cov-report=term-missing | tee /evidence/pytest-full.txt"
```

镜像未预装 `pytest-cov` 与主干新依赖 `tenacity`，因此用离线 wheel 在一次性容器内临时安装；不改镜像、不改宿主机、不入库。`.wheels/` 为本地临时目录，不提交。

前端：

```powershell
cd frontend
node node_modules/vitest/vitest.mjs run
```

> 工作树的 `frontend/node_modules` 由主仓复制（沙箱内 junction 不可用）；`node_modules` 已被 `.gitignore` 忽略。

## 2. 真实输出

### 2.1 后端全量（`pytest-full.txt`）

```text
TOTAL  2395 statements  194 missed  92% coverage
143 passed, 1 warning in 96.69s (0:01:36)
```

分模块（本机实测）：`auth.py` 96%、`goals.py` 98%、`tasks.py` 90%、`planning.py` 84%、`proposals.py` 94%、`confirm.py` 98%（route）/ 84%（service）、`services/planning.py` 78%、`providers.py` 82%、`main.py` 83%、`schemas/proposals.py` 97%。

### 2.2 异常与并发专项（`negative-and-concurrency.txt`）

```text
tests/api/test_error_inventory.py ...                                    [ 50%]
tests/api/test_concurrency_rounds.py ...                                 [100%]
6 passed, 1 warning in 5.94s
```

### 2.3 前端 Vitest（`frontend-vitest.txt`）

```text
Test Files  10 passed (10)
     Tests  56 passed (56)
  Duration  57.94s
```

覆盖页面：`LoginPage`、`GoalsPage`、`GoalDetailPage`、`PlanningPage`、`TasksPage`、`ExecutionPage`、`DashboardPage` 及其余组件用例。

## 3. 用例清单（本线新增 10 条）

| 文件 | 用例 | 验证点 | 需求 |
| --- | --- | --- | --- |
| `test_core_loop_defense.py`（已随 #89 入 main） | `test_core_loop_create_plan_confirm_execute_and_read_models` | 创建目标 → 生成方案 → 差异 → 确认 → 任务状态（sv-2→sv-4）→ BLOCKED（sv-5）→ 执行记录 → stats/calendar 同源 → 审计关联 → 幂等重放 | R1/R2/R4/R6/R7/R11 |
| 同上 | `test_adjustment_preserves_completed_task_and_execution_logs` | ADJUSTMENT 保留已完成任务与原始执行记录；对已完成任务 DELETE 必须 409/422 | R6 |
| `test_error_inventory.py` | `test_planning_attempt_reads_and_goal_update_are_isolated` | 跨账号：按 `clientRequestId` 查尝试、查单条、取消、PATCH 目标全部 404，列表隔离 | R1/R2 |
| 同上 | `test_generation_timeout_returns_504` | 截止时间设为 1s + 生成耗时 1.3s → 只返回 504 `GENERATION_TIMED_OUT`，无任务/阶段残留 | 异常边界 |
| 同上 | `test_planner_structural_failure_returns_502_and_marks_attempt_failed` | 规划器抛结构错误 → 502 `MODEL_OUTPUT_INVALID`，attempt `FAILED` 且有 `failure.code`；同 `clientRequestId` 重放不重跑 | 异常边界/R5 |
| `test_concurrency_rounds.py` | `test_same_task_race_three_rounds` | 同任务 8 线程 × 3 轮：每轮恰好 1 个 200，其余 409 `SOURCE_VERSION_CONFLICT`；终态 sv-3 | R7 |
| 同上 | `test_same_goal_race_three_rounds` | 同目标 3 个任务、9 线程 × 3 轮：每轮恰好 1 个 200，其余 409；只有一个任务进入 IN_PROGRESS | R7 |
| 同上 | `test_same_proposal_race_three_rounds` | 同方案确认 6 线程 × 3 轮：恰好 1 次非 replayed 应用，其余 409；任务仍 3 条、目标仍 sv-2 | R7 |
| `test_requirement_gaps.py` | `test_r5_proposal_trajectory_is_ordered_and_rejection_keeps_history` | 轨迹：6 步有序、末步指向 draft、读取不涨版本；编辑 revision 1→2；拒绝保留原因/时间且零正式写入；再生成后历史顺序 `APPLIED, REJECTED`，审计只关联已确认方案 | R5/R11 |
| 同上 | `test_r8_list_calendar_stats_are_one_persisted_task_set` | 列表/日历/统计为同一持久化任务集的投影；完成即移出周聚合；sv-2→sv-7 精确断言 | R8 |
| 同上 | `test_r10_stats_follow_records_including_overdue` | 逾期数、完成率、状态分布、计划/实际分钟、差值、来源版本与 detail 一致 | R10 |
| 同上 | `test_r12_new_auth_session_reads_latest_and_stale_session_cannot_overwrite` | 新登录撤销旧会话（旧会话 `/auth/me` 401）；新会话读到最新状态；旧 `sv-1` 写 409，`sv-2` 写成功；登出后 401 | R12（仅认证会话） |

注：上游已新增 `/planning-attempts/{id}/trace` 的 3 条用例；本线的 R5 用例在其之上补了“读取不涨版本 / 拒绝不追加轨迹 / 新旧尝试轨迹互不覆盖”。

## 4. 发现并修复的缺陷

### D1（真实缺陷）生成超时守卫不可达

- **复现**：`test_generation_timeout_returns_504` 在修复前返回 `201`（`status=PENDING_REVIEW`），不是 `504`。
- **根因**：[planning.py](file:///C:/Users/Tianhua/Documents/Trae-CN/temp_20261103_01/GoalRoute-wt-test/backend/app/api/routes/planning.py#L317) 用 PostgreSQL `now()` 比较截止时间，而 `now()` 是**事务开始时间**；同一事务内生成永远满足条件，守卫失效。
- **修复**：改为应用侧 `datetime.now(UTC)`（单行，最小改动）。
- **回归**：修复后同一用例通过（`negative-and-concurrency.txt` 中 `test_generation_timeout_returns_504 PASSED`）。

### D2（读模型缺口）拒绝原因/时间未返回

- **复现**：R5/R11 用例读 `rejectionReason` / `decidedAt` 时报 `KeyError`。
- **根因**：[proposals.py](file:///C:/Users/Tianhua/Documents/Trae-CN/temp_20261103_01/GoalRoute-wt-test/backend/app/schemas/proposals.py) 的 `ProposalOut` 未暴露这两个字段，尽管数据库列已存在且已写入。
- **修复**：`ProposalOut` 新增两个可选字段，`proposal_out()` 赋值；无行为改动。
- **回归**：`test_r5_proposal_trajectory_is_ordered_and_rejection_keeps_history` 通过。

两处改动均为测试暴露后的最小修复，未重构、未改状态机。

## 5. 需求映射（R1–R12）

| R | 状态 | 证据 |
| --- | --- | --- |
| R1 注册/登录/CSRF/隔离 | 已测 | `test_auth_goals.py`、`tests/security/test_authz_matrix.py`、`test_csrf_session.py`、本线隔离用例 |
| R2 目标创建/编辑/列表/详情 | 已测（后端） | `test_auth_goals.py`、`test_core_loop_defense.py`、`test_error_inventory.py`；「近期安排」与服务端筛选 **Not Verified**（前端未合入） |
| R3 任务字段编辑 | 已测 | `test_tasks_execution.py::test_task_field_edits_persist_and_are_audited`、`TasksPage.test.tsx` |
| R4 执行记录与更正 | 已测 | `test_core_loop_defense.py`、`test_tasks_execution.py` |
| R5 生成轨迹 | **部分** | `/trace` 六步契约、`test_planning_provider.py` 回退轨迹；验收要求的 `toolCalls[]` **Not Verified**（当前轨迹是流水线步骤，不是工具调用清单） |
| R6 调整保留已完成任务 | 已测 | `test_core_loop_defense.py`、`test_confirm.py` |
| R7 确认幂等/并发 | 已测 | `test_confirm.py`、`test_concurrency.py`、`test_concurrency_rounds.py`（3 轮 × 3 形态） |
| R8 看板 | **部分** | 后端列表/日历/统计同源已测；看板页 **Not Verified**（`feat/frontend-board` 未合入 `main`） |
| R9 提醒投影 | 已测 | `test_boundary_cases.py`、`TasksPage.test.tsx` |
| R10 仪表盘真实统计 | 已测 | `test_requirement_gaps.py`、`frontend/src/pages/DashboardPage.test.tsx` |
| R11 方案历史/拒绝历史 | 已测 | `test_requirement_gaps.py`（含 D2 修复）、`test_auth_goals.py` 审计用例 |
| R12 会话历史/跨会话续接 | **Not Verified** | 产品级 `agent_sessions`/消息表与接口在 `main` 中不存在（代码进度 0）；仅认证会话隔离与 stale 版本被拒有测试 |

## 6. 三轮并发记录

- 固定线程数：同任务 8、同目标 9、同方案 6；每形态 3 轮，共 9 次竞态，每轮使用全新目标。
- 每轮断言分布，而非“至少一次成功”：
  - 同任务：`200` 恰好 1 个，其余全部 `409 SOURCE_VERSION_CONFLICT`；终态 `sv-3`。
  - 同目标：`200` 恰好 1 个，其余全部冲突；三任务中恰好 1 个 `IN_PROGRESS`。
  - 同方案：非 replayed 的 `APPLIED` 恰好 1 个；其余为 `409`，错误码只允许 `PROPOSAL_NOT_PENDING` / `PROPOSAL_ALREADY_APPLIED` / `CONFIRMATION_IN_PROGRESS`；任务数仍 3、目标版本仍 `sv-2`。
- 逐轮结果（`concurrency-rounds.txt` 中 `round=1/2/3` 行）三轮分布一致，没有“偶发通过”。

## 7. 仍未覆盖的风险点

1. **R5 工具调用层不存在**：`toolCalls[]`（工具名、入参/出参摘要、耗时）尚未实现；当前 `/trace` 只证明流水线步骤，答辩时不能声称已完成“只读工具层”。
2. **R8 看板页未合入**：`main` 没有 `/goals/:id/board` 页面与页面测试，三视图一致性只覆盖列表/日历/统计的后端投影。
3. **R12 产品级会话未实现**：无 `agent_sessions`/消息表与读取接口；现有测试只覆盖认证会话轮换与过期版本写入被拒。
4. **真实模型 provider 分支未跑**：无企业 key，`providers.py` 的真实 HTTP/重试分支只有单测桩；回退路径有单测，但未在真实网络上验证。
5. **浏览器 E2E 未验证**：证据是 API 级 + 页面级（jsdom），没有 Playwright/真实浏览器全链路录制。

## 8. 数据清理与安全

- 每条用例在 fixture teardown 按 FK 顺序删除：`execution_logs → goal_audits → confirmation_executions → proposals → planning_attempts（级联 planning_traces）→ tasks → stages → goals → auth_sessions → users`。
- 测试只写独立库 `goalroute_quality_test`；不触碰 `goalroute_dev` 的业务数据、不重建他人容器、不强推、不改写历史。
- CI 门槛：PR 上由 GitHub Actions 的 `backend`（真实 PostgreSQL 16 + 迁移 + pytest）与 `frontend`（Vitest + build）执行；本地未能运行 `ruff`/`mypy`（镜像无 ruff），以 CI 结果为准。
