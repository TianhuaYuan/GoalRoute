# PR-E2：`GET /execution-logs?from&to`

关联方案：[pr-e-plan.md](./pr-e-plan.md) §3.2、§13；E1 实测：[README.md](./README.md) §4、`requests.json`。

## 0. 结论

- 新增 `GET /api/v1/execution-logs?from=YYYY-MM-DD&to=YYYY-MM-DD`，返回 `{ items, totalMinutes, count }`；1 路由 + 1 schema + 2 用例，**无迁移**。
- `from`/`to` 均为必填，缺一即 `422`，没有无界查询入口。
- 日历日语义只有一个来源：新建 [timezone.py](../../../../../backend/app/core/timezone.py) 的 `USER_TIMEZONE`，`planning.py`、`demo.py`、`goals.py` 三处原有 `ZoneInfo("Asia/Shanghai")` 全部改为引用它；新区间查询与既有「今天」同源。
- 后端全量：`216 passed, 1 warning`（PostgreSQL 真库）。
- 合入后**不改 hydrate**。只报数：`/today` 首屏 25 → **9** 个请求（`execution-logs` 17 → 1），最后一个 API 结束时刻 284.1ms → **约 162ms**（−122ms，−43%）。

## 1. 接口契约

| 项 | 内容 |
| --- | --- |
| 路径 | `GET /api/v1/execution-logs?from=YYYY-MM-DD&to=YYYY-MM-DD` |
| 鉴权 | `require_user`（只读，不需要 CSRF） |
| 区间 | `Asia/Shanghai` 日历日闭区间；DB 侧半开区间 `[from 00:00+08, (to+1day) 00:00+08)` |
| 排序 | `recorded_at DESC, id DESC` |
| 响应 | `{ "items": [ExecutionLogOut...], "totalMinutes": int, "count": int }`，`items` 与单任务列表同形 |
| 缺参 | `from`/`to` 任一缺失 → `422`（FastAPI 校验层拦截，进不到查询） |
| 归属 | `execution_logs.user_id == 当前用户`，跨账号不可见 |

`items` 复用 [tasks.py](../../../../../backend/app/api/routes/tasks.py) 的 `_log_out`，没有第二份字段映射；响应类型 `ExecutionLogRangeResponse` 与单任务 `ExecutionLogListResponse` 并列。

## 2. 时区同源（不出现第三个口径）

- 唯一来源：`app/core/timezone.py` 的 `USER_TIMEZONE = ZoneInfo("Asia/Shanghai")`。
- 改造前三份重复定义：`services/planning.py`、`api/routes/demo.py`、`api/routes/goals.py`，本次全部改为 `from app.core.timezone import USER_TIMEZONE`。
- `goals.py` 仍保留 `ZoneInfo` 导入，因为 `_resolve_timezone`（用户自定义时区）还需要它；「今天」仍用 `USER_TIMEZONE`。
- 用例固定跨 UTC 日界：`2026-11-15T15:59Z` = 上海 `11-15 23:59`（落在 `from=to=2026-11-15` 内），`2026-11-15T16:00Z` = 上海 `11-16 00:00`（落在 `2026-11-16` 内）。两天的结果各只有一条，证明边界按上海日历日切。

## 3. 用例（[test_execution_logs_range.py](../../../../../backend/tests/api/test_execution_logs_range.py)）

| 用例 | 断言 |
| --- | --- |
| `test_range_uses_shanghai_days_and_stays_user_scoped` | 15:59Z 只在 `11-15`、16:00Z 只在 `11-16`；`count`/`totalMinutes` 与单条一致；另一账号同刻日志不出现 |
| `test_range_requires_both_bounds` | `{}`、只有 `from`、只有 `to` 三种组合均 `422` |

路由契约同步：`tests/api/test_health.py`（OpenAPI 白名单 + 方法表 + 路由文件 allow-list）、`tests/api/test_openapi_contract.py`（操作集合）、`docs/design/api-skeleton.md` §14.1 路由表。

## 4. 请求数与耗时（E2 合入后，仅测算，不改 hydrate）

### 4.1 请求数

| 口径 | 现在（E1 实测） | 用新接口替代 17 次 logs |
| --- | --- | --- |
| `/auth/me` | 1 | 1 |
| `/goals` | 1 | 1 |
| `/goals/{id}` | 3 | 3 |
| `/goals/{id}/proposals` | 3 | 3 |
| `/tasks/{id}/execution-logs` | 17 | 0 |
| `/execution-logs?from&to` | 0 | 1 |
| **合计** | **25** | **9**（−16，−64%） |

### 4.2 耗时（本机 uvicorn 直连，demo 数据 3 目标 / 17 任务）

| 测法 | 结果 |
| --- | --- |
| 新接口 12 次取样 | p50 **7.8ms**，p90 9.1ms，max 10.5ms |
| 旧形态：17 次单任务 logs 并行 | wall p50 **116ms**，max 130ms |
| E1 浏览器基线（`requests.json`） | 17 次 logs 在 154ms 起跑，最后一条结束于 **284.1ms** |

替换后那条聚合请求与 17 次 logs 同层起跑（154ms），浏览器侧按单请求 6–10ms 计，最后一个 API 结束时刻约 **162ms**，比 284.1ms **少约 120ms（−42%）**；单条最慢接口从 `execution-logs` 129.5ms 变成聚合请求 ~8ms。

### 4.3 口径提醒

- 上面的数只针对 `/today` 首屏；hydrate 未改，任务详情页仍需全量记录，若将来替换要确认「今天范围」是否够用。
- demo 数据实测：`2026-11-14..2026-11-15` 区间只有 1 条记录（45 分钟），全年宽区间 4 条；17 次单任务请求里多数返回空列表。聚合接口的负载因此更小，但耗时主要是 DB 往返，与条目数关系不大。

## 5. 验证命令与结果

```powershell
docker run --rm --network goalroute_default -v "$PWD/backend:/app" -w /app `
  -e APP_ENV=local -e DATABASE_URL="<local dsn>" `
  --entrypoint python goalroute-backend -m pytest -q
```

- `python -m ruff check app tests`：通过（自动修 1 处 import 排序）。
- 新用例：`2 passed`。
- 全量：`216 passed, 1 warning in 57.90s`（warning 为 starlette/httpx 弃用提示）。
- 无迁移：`alembic/versions` 未新增文件。

## 6. 改动文件

| 文件 | 性质 |
| --- | --- |
| `backend/app/core/timezone.py` | 新增（唯一时区来源） |
| `backend/app/api/routes/execution_logs.py` | 新增（1 路由） |
| `backend/app/schemas/tasks.py` | 修改（`ExecutionLogRangeResponse`） |
| `backend/app/api/router.py` | 修改（挂载） |
| `backend/app/services/planning.py`、`api/routes/demo.py`、`api/routes/goals.py` | 修改（去重 `USER_TIMEZONE`） |
| `backend/tests/api/test_execution_logs_range.py` | 新增（2 用例） |
| `backend/tests/api/test_health.py`、`test_openapi_contract.py` | 修改（契约白名单） |
| `docs/design/api-skeleton.md` | 修改（§14.1 路由表） |
