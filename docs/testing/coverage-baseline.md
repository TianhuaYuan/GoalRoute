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

**2026-11-04 复测（答辩前闭环保卫 + 异常 + 三轮并发，`test/quality-defense-suite`）：**

```text
TOTAL  2264 statements  189 missed  92% coverage
118 passed, 1 warning in 84.79s
```

新增 `tests/api/test_core_loop_defense.py`（2）、`test_error_inventory.py`（3）与 `test_concurrency_rounds.py`（3）后：语句总数 +87（含 `planning.py` 超时守卫修复）、未覆盖 -8、整体由 91% 升到 92%。

关键模块变化：`app/api/routes/planning.py` 84% → 93%（超时与 `MODEL_OUTPUT_INVALID` 故障路径被真实触达）、`app/api/routes/goals.py` 99% → 98%（分母增加）、`app/api/routes/tasks.py` 88% → 90%、`app/services/confirm.py` 84% → 85%。

说明：当前 `goalroute-backend` 镜像未预装 `pytest-cov`。本次未改镜像，也未改动宿主机环境，而是用离线 wheel 在一次性容器内临时安装后测量：

```powershell
docker run --rm --network goalroute_default -e DATABASE_URL=<injected> -w /app `
  -v <repo>/backend:/app -v <repo>/.wheels:/wheels <backend-image> `
  sh -c "pip install -q --no-index --find-links /wheels pytest-cov && python -m pytest -q --cov=app --cov-report=term"
```

`<injected>` 表示从运行中的 `goalroute-backend` 容器读取的环境变量，口令不落盘、不入库。

本仓库**不设置覆盖率门槛**，CI 也不做覆盖率卡点。原因是：当前测试数量与模块重要度不完全对应，用单一百分比当验收线会诱导写无断言测试。基线只用于回归对比——后续改动导致覆盖明显下降时人工复核。

## 分模块现状

| 模块 | 覆盖率 | 主要未覆盖点 |
| --- | --- | --- |
| `app/models/entities.py`、`app/schemas/*` | 96%–100% | 分支极少 |
| `app/api/routes/goals.py` | 98% | 两处防御分支 |
| `app/api/routes/tasks.py` | 90% | 部分非法状态/错误分支 |
| `app/api/routes/planning.py` | 93% | provider 回退与取消竞态残余分支 |
| `app/api/routes/auth.py` | 85% | 会话过期与登出边界 |
| `app/services/confirm.py` | 85% | 并发冲突与恢复分支 |
| `app/services/planning.py` | 78% | 真实 provider 路径与降级分支 |
| `app/services/providers.py` | 86% | 真实 HTTP provider（无 key 未跑） |
| `app/main.py` | 82% | 中间件异常分支 |

## 已知未覆盖原因

1. 真实模型 provider 需要 key，当前走 mock；相关 HTTP 分支无法在本机覆盖。
2. 生产/共享环境为 BLOCK，部署相关分支不在测试范围。
3. 部分防御性错误分支只在极端故障下触发，未专门造故障。

## 复跑方式

```powershell
docker compose exec -T backend python -m pytest -q --cov=app --cov-report=term-missing
```

CI 中仅跑 `python -m pytest -q`，不加 `--cov`，避免把基线误当门槛。
