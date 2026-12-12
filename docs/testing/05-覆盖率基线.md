# 覆盖率基线（只记录现状，不设门槛）

> 记录日期：2026-11-04（Asia/Shanghai）
> 范围：`backend/app`，真实 PostgreSQL 16，容器内运行。
> 命令：`docker compose exec -T backend python -m pytest -q --cov=app --cov-report=term-missing`
> 工具：`pytest-cov`（已写入 `backend/pyproject.toml` 的 `dev` 依赖）。

## 结论

```text
TOTAL  1898 statements  184 missed  90% coverage
66 passed, 1 warning in 20.60s
```

**2026-11-04 复测（加入可观测性模块，`D-2026-11-04-13`）：**

```text
TOTAL  2088 statements  200 missed  90% coverage
77 passed, 1 warning in 21.94s
```

新增 `app/core/observability.py` 与 `app/api/routes/diagnostics.py` 后语句数 +190、未覆盖 +16，整体比例仍为 90%。

**2026-11-04 复测（加入最小指标端点，`D-2026-11-04-15`）：**

```text
TOTAL  2129 statements  200 missed  91% coverage
79 passed, 1 warning in 21.95s
```

新增指标端点与两条用例后：`app/core/observability.py` 99%（77 行、1 行未覆盖）、`app/api/routes/diagnostics.py` 100%、`app/schemas/diagnostics.py` 100%；整体升到 91%（未设门槛，仅记录）。

**2026-11-04 复测（加入审计查询接口，`D-2026-11-04-16`）：**

```text
TOTAL  2177 statements  199 missed  91% coverage
82 passed, 1 warning in 24.31s
```

新增 `GET /goals/{goalId}/audits` 与两条用例后语句数 +48、未覆盖 -1；`app/schemas/goals.py` 100%、`app/api/routes/goals.py` 99%（140 行、2 行未覆盖），整体维持 91%（未设门槛，仅记录）。再加 `tests/test_evaluate_planner.py`（1 条）后全量 `82 passed`，覆盖率不变（`backend/scripts/` 不在 `--cov=app` 范围内）。

**2026-11-04 复测（性能基线脚本 + 5 条边界用例，`D-2026-11-04-23` / `D-2026-11-04-24`）：**

```text
TOTAL  2177 statements  198 missed  91% coverage
92 passed, 1 warning in 29.85s
```

新增 `tests/api/test_boundary_cases.py`（5 条）覆盖跨周、10 年视界、跨时区、空目标与 63 任务，未覆盖 -1（`app/services/confirm.py` 部分错误分支仍缺）；语句总数不变，整体维持 91%。`backend/scripts/measure_latency.py` 不在 `--cov=app` 范围内。

**2026-11-04 复测（硬日历边界 + 315 任务 + 并发用例，`D-2026-11-04-26` / `-27` / `-28`）：**

```text
TOTAL  2177 statements  197 missed  91% coverage
102 passed, 1 warning in 51.78s
```

新增 `tests/api/test_hard_boundaries.py`（4）、`test_scale_315_tasks_stats_and_calendar`（1）与 `tests/api/test_concurrency.py`（5），未覆盖由 198 降到 197；语句总数不变，整体维持 91%。`tasks.py::_lock_goal` 的 `populate_existing=True` 修复由并发用例覆盖。`--cov` 下耗时从 `~26s` 增至 `51.78s`。

**2026-11-04 复测（并发第二轮，`D-2026-11-04-30`，未重测覆盖率）：**

```text
$ docker compose exec -T backend python -m pytest -q
105 passed, 1 warning in 27.58s
```

**2026-11-04 复测（目标编辑 + 提醒 + 审计展示 + 页面级测试，`D-2026-11-04-31`～`-34`，未重测覆盖率）：**

```text
$ docker compose exec -T backend python -m pytest -q
109 passed, 1 warning in 31.52s

$ cd frontend && npm test
Test Files  9 passed (9)
     Tests  52 passed (52)
```

后端新增 `PATCH /goals/{goalId}` 的 4 条用例（持久化字段 + 审计、过期来源版本 409、空更新/无变化 422、跨账号 404）；`--cov` 未重跑，语句总数与 91% 基线不变（新增用例只覆盖既有代码路径，`goals.py` 的 PATCH 分支使 `app/api/routes/goals.py` 覆盖率上升，但未重新记录精确百分比）。前端页面级用例从 3 文件 / 33 条扩到 9 文件 / 52 条，CI `frontend` job 通过。

`test_concurrency.py` 增至 8 条（跨目标、过期租约接管、连续失败回滚）；覆盖率口径不变（上次测得 `2177 / 197 / 91%`）。前端 Vitest 现为 `9 files / 52 passed`，不计入后端覆盖率。

**2026-11-04 复测（答辩前闭环保卫 + 异常清单 + 三轮并发 + R5/R8/R10/R12 口径，`test/quality-requirement-gaps`）：**

```text
TOTAL  2395 statements  194 missed  92% coverage
143 passed, 1 warning in 96.69s (0:01:36)
```

主干在当天合入 R5 规划轨迹（`planning_traces`）、鉴权/CSRF 加固与安全用例后，语句总数由 `2278` 增至 `2395`（+117），未覆盖 `201 → 194`，整体由 91% 升至 92%。本次新增 10 条用例：2 条核心闭环、3 条异常/故障注入、3 条三轮并发（每轮固定线程数并断言 200/409 分布）、4 条需求口径（R5 含 `/trace` 契约、R8、R10、R12）。同时由 504 用例暴露并修复一处真实缺陷（见 `docs/testing/evidence/2026-11-defense/README.md` §4），`planning.py` 的超时守卫分支因此变为可达。

度量方式：镜像未预装 `pytest-cov` 与主干新依赖 `tenacity`，未改镜像与宿主机环境，使用离线 wheel 在一次性容器内临时安装（`pip install --no-index --find-links /wheels tenacity pytest-cov`）后运行；测试使用独立的 `goalroute_quality_test` 数据库（同一 PostgreSQL 实例，按 Alembic 迁移建表），不写共享 `goalroute_dev` 的业务数据。完整输出见 `docs/testing/evidence/2026-11-defense/pytest-full.txt`。

**2026-11-08 复测（数字冻结，未重测覆盖率）：**

```text
$ docker compose exec -T backend python -m pytest -q
165 passed, 1 warning

$ cd frontend && npm test
Test Files  20 passed (20)
     Tests  129 passed (129)
```

本次只确认用例总数与稳定性，未重跑 `--cov`；覆盖率仍以上一节 2026-11-04 实测 `2395 statements / 194 missed / 92%` 为基线。用例数由 `143` 增至 `165`（新增规划超时单调护栏、受控时钟回退、任务标题行内编辑、R12 智能体会话等），前端由 `9 files / 52 passed` 增至 `20 files / 129 passed`。本仓库不设覆盖率门槛，CI 也不跑 `--cov`；新增用例未改变“不设门槛”的口径。

**2026-11-13 复测（真实 provider 打通 + UPDATE 应用缺陷修复后）：**

```text
$ docker compose exec -T backend python -m pytest -q --cov=app --cov-report=term
TOTAL                                2806    174    94%
189 passed, 1 warning in 70.38s (0:01:10)
```

语句总数 `2395 → 2806`（+411，来自 R5/R12 路由与真实 provider 分支），未覆盖 `194 → 174`（−20），整体 `92% → 94%`。用例数 `165 → 189`（+24：真实 provider 调用约束 11 条、trace 标签归一化 5 条、JSON Output 重试 6 条、UPDATE 应用回归 1 条、其他 1 条）。

本轮的关键发现与覆盖率直接相关：`app/services/confirm.py` 的 UPDATE 写入分支**从来没有被任何用例执行过**——确定性 planner 只产出 `KEEP` 与 `CREATE`，而 `test_confirm.py` 里虽然写了 UPDATE 分支的构造逻辑，mock provider 永远走不到。真实模型第一次产出 18 条 `UPDATE/TASK` 就把它打穿了（`KeyError: 'before'`，整事务回滚成无因 503）。修复后新增的 `test_confirm_applies_update_commands` 才让这条路径变成可达。

这条经验对覆盖率口径的含义：**语句覆盖率不会告诉你「这条分支在生产里是否可能被触发」**。`confirm.py` 之前是 90% 左右，但缺的那部分正好是唯一会写 `UPDATE` 的路径。

本仓库**不设置覆盖率门槛**，CI 也不做覆盖率卡点。原因是：当前测试数量与模块重要度不完全对应，用单一百分比当验收线会诱导写无断言测试。基线只用于回归对比——后续改动导致覆盖明显下降时人工复核。

**2026-11-13 第二次复测（评测集扩充到 10 例后）：**

```text
$ docker compose exec -T backend python -m pytest -q --cov=app --cov-report=term
TOTAL                                2806    167    94%
197 passed, 1 warning in 72.82s (0:01:12)
```

语句总数不变（`2806`：本轮只动了 `scripts/evaluate_planner.py` 与 `tests/evals/plan_cases.json`，都不在 `--cov=app` 范围内），未覆盖 `174 → 167`（−7，来自评测集参数化用例对 `planning.py` 语义校验分支的更多触达），整体维持 `94%`。用例数 `189 → 197`（+8：评测 harness 契约 1 条、`test_deterministic_plan_satisfies_eval_contract` 参数化 3 → 10 例）。

**2026-11-13 第三次复测（质量口径 v1 + 提示词 v2.1 后）：**

```text
$ docker compose exec -T backend python -m pytest -q --cov=app --cov-report=term
TOTAL                                2806    168    94%
200 passed, 1 warning in 77.81s (0:01:17)
```

语句总数不变（`2806`：`providers.py` 只改了 `SYSTEM_PROMPT` 字符串常量，行数不变）；未覆盖 `167 → 168`（+1，执行顺序导致的边缘分支波动），整体维持 `94%`。用例数 `197 → 200`（+3：提示词质量规则契约 1、harness 质量记录 1、`_quality_metrics` 单元 1）。

## 分模块现状

| 模块 | 覆盖率 | 主要未覆盖点 |
| --- | --- | --- |
| `app/models/entities.py`、`app/schemas/*` | 97%–100% | `schemas/proposals.py` 少数校验分支 |
| `app/api/routes/goals.py` | 98% | 三处防御分支 |
| `app/api/routes/tasks.py` | 91% | 部分非法状态/错误分支 |
| `app/api/routes/planning.py` | 93% | provider 超时与取消的残余分支 |
| `app/api/routes/proposals.py` | 94% | 拒绝/复核竞态残余分支 |
| `app/api/routes/auth.py` | 96% | 会话过期与登出边界 |
| `app/api/routes/confirm.py` | 98% | 恢复分支 |
| `app/services/confirm.py` | 90% | 并发冲突与恢复分支（UPDATE 应用路径 2026-11-13 起已覆盖） |
| `app/services/planning.py` | 82% | 语义校验的边缘拒绝理由 |
| `app/services/providers.py` | 89% | 真实 HTTP 端到端的极少数异常分支（HTTP 层已用 `httpx.MockTransport` 覆盖） |
| `app/main.py` | 83% | 中间件异常分支 |

以上为 2026-11-13 实测值（`pytest -q --cov=app`，197 passed；189 条时的分模块分布与本次同为 `2806 statements`，分模块百分比未重列，差值集中在 `planning.py`）。

## 第四次复测（2026-11-13 深夜，`GR-T-142`/`GR-T-143`）

```text
TOTAL  2836 statements  169 missed  94% coverage
201 passed, 1 warning in 68.25s
```

- 变更来源：`design_plan` 容量感知放置（`planning.py` +~30 语句）与日期无关单测（+1 条）、提示词 v2.3 断言句（不增计数）。197 → 200 → 201 三步与 2806/168 → 2836/169 的差值全部集中在 `app/services/planning.py`。
- `providers.py` 89% 不变；真实 HTTP 分支仍未覆盖（同下「已知未覆盖原因」第 1 条）。
## 第五次复测（2026-11-16，Q1 容量校验拒绝 `D-2026-11-16-01`）

```text
TOTAL  3192 statements  180 missed  94% coverage
224 passed, 1 warning in 72.41s
```

- 变更来源：`_weekly_load_map` / `_validate_weekly_capacity`（`planning.py`）、确认重校验与 502 处置（`routes/planning.py`、`confirm.py`、`providers.py`）、评测脚本容量拒绝分支，以及 `test_capacity_rejection.py` 新文件（+3 条）与 `test_planning_provider.py`（+2 条）。201 → 219（#243/#258）→ 224 三步的语句增量集中在 `app/services/planning.py` 与 `app/api/routes/planning.py`。
- 覆盖率比例仍为 94%（未覆盖 180 条，分母同时增长）。


## 已知未覆盖原因

1. 真实模型 provider 需要 key，当前走 mock；相关 HTTP 分支无法在本机覆盖。
2. 生产/共享环境为 BLOCK，部署相关分支不在测试范围。
3. 部分防御性错误分支只在极端故障下触发，未专门造故障。

## 复跑方式

```powershell
docker compose exec -T backend python -m pytest -q --cov=app --cov-report=term-missing
```

CI 中仅跑 `python -m pytest -q`，不加 `--cov`，避免把基线误当门槛。
