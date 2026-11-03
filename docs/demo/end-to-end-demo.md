# 端到端演示（本机真实后端）

> 目的：外人按本文件可从零复现「注册 → 建目标 → 生成方案 → 确认应用 → 改任务状态 → 记录执行 → 24 小时内更正 → 统计与日历 → 可观测性」。
> 环境：Windows PowerShell + Docker Compose（`db` / `backend`），真实 PostgreSQL 16。
> 最近实跑：2026-11-04（Asia/Shanghai）；本轮新增段落（§3 方案发现、§5.1 更正、§7 可观测性）与容器内 `77 passed` 同批验证。

## 0. 启动

```powershell
Copy-Item .env.example .env      # 已存在则跳过；把 POSTGRES_PASSWORD 改成自己的本地口令
docker compose up -d db backend
docker compose exec -T backend alembic upgrade head
docker compose exec -T backend alembic current
# 期望：0004_execution_log_idempotency (head)
Invoke-RestMethod http://127.0.0.1:8000/api/v1/ready
# 期望：{"status":"ok"}
```

> 若拉取过新代码：`docker compose restart backend`，否则旧进程不会加载新路由。

## 1. 建立真实会话（Cookie 全程复用）

```powershell
$s = New-Object Microsoft.PowerShell.Commands.WebRequestSession
Invoke-RestMethod http://127.0.0.1:8000/api/v1/auth/csrf -WebSession $s | Out-Null
$csrf = ($s.Cookies.GetCookies("http://127.0.0.1:8000") | Where-Object Name -eq "XSRF-TOKEN").Value
$headers = @{ "X-XSRF-TOKEN" = $csrf }

$email = "demo-$([guid]::NewGuid().ToString('N'))@example.com"
Invoke-RestMethod http://127.0.0.1:8000/api/v1/auth/register -Method Post -ContentType "application/json" `
  -Body (@{ email=$email; password="demo-pass-123"; displayName="Demo" } | ConvertTo-Json) `
  -Headers $headers -WebSession $s | Out-Null

# 注册会轮换 CSRF Cookie，必须重新读取
$csrf = ($s.Cookies.GetCookies("http://127.0.0.1:8000") | Where-Object Name -eq "XSRF-TOKEN").Value
$headers = @{ "X-XSRF-TOKEN" = $csrf }

Invoke-RestMethod http://127.0.0.1:8000/api/v1/auth/me -WebSession $s
# 期望：timezone = Asia/Shanghai
```

## 2. 创建目标

```powershell
$goal = Invoke-RestMethod http://127.0.0.1:8000/api/v1/goals -Method Post -ContentType "application/json" `
  -Body (@{ title="演示目标：八周 Python"; description="从零到小项目"; category="学习";
            priority="NORMAL"; dueDate="2026-12-31"; weeklyAvailableMinutes=600;
            completionCriteria="能独立完成一个小项目" } | ConvertTo-Json) `
  -Headers $headers -WebSession $s
# 期望：201，sourceVersion = sv-1
```

## 3. 生成待审方案

```powershell
$attempt = Invoke-RestMethod "http://127.0.0.1:8000/api/v1/goals/$($goal.goalId)/planning-attempts" `
  -Method Post -ContentType "application/json" `
  -Body (@{ clientRequestId=[guid]::NewGuid().ToString(); mode="INITIAL" } | ConvertTo-Json) `
  -Headers $headers -WebSession $s
# 期望：status = PENDING_REVIEW，含 proposalId

$proposal = Invoke-RestMethod "http://127.0.0.1:8000/api/v1/proposals/$($attempt.proposalId)" -WebSession $s
# 期望：proposalRevision = 1，sourceVersion = sv-1，diffs = 4（1 个阶段 + 3 个任务）
```

待审方案不会改变目标结构：此时再读 `GET /goals/{goalId}`，`stages`/`tasks` 仍为空。

前端不再缓存 `proposalId`，而是按契约发现方案（新→旧）：

```powershell
Invoke-RestMethod "http://127.0.0.1:8000/api/v1/goals/$($goal.goalId)/proposals?status=PENDING_REVIEW&limit=5" -WebSession $s
# 期望：数组，第一项即刚生成的 proposalId
```

## 4. 确认应用（必须带 `Idempotency-Key`）

```powershell
# 把 diff 转成 confirm 命令（CREATE 用 localRef+after；UPDATE 用 targetId(+after)；KEEP 只用 targetId）
$commands = foreach ($d in $proposal.diffs) {
  $c = @{ operation=$d.operation; entityType=$d.entityType; reason=$d.reason }
  if ($d.operation -eq "CREATE") { $c.localRef=$d.localRef; $c.after=$d.after }
  else { $c.targetId=$d.targetId; if ($d.operation -eq "UPDATE") { $c.after=$d.after } }
  $c
}

$confirm = Invoke-RestMethod "http://127.0.0.1:8000/api/v1/proposals/$($attempt.proposalId)/confirm" `
  -Method Post -ContentType "application/json" `
  -Body (@{ proposalRevision=$proposal.proposalRevision; sourceVersion=$proposal.sourceVersion;
            summary=$proposal.summary; commands=$commands } | ConvertTo-Json -Depth 12) `
  -Headers (@{ "X-XSRF-TOKEN"=$csrf; "Idempotency-Key"=[guid]::NewGuid().ToString() }) `
  -WebSession $s
# 期望：status = APPLIED，currentVersion = sv-2，appliedEntities = 4
```

用同一 `Idempotency-Key` 重放会返回原结果并标 `replayed=true`，不会二次写入。

## 5. 改任务状态 + 记执行记录

```powershell
$detail = Invoke-RestMethod "http://127.0.0.1:8000/api/v1/goals/$($goal.goalId)" -WebSession $s
# 期望：stages = 1，tasks = 3，goal.sourceVersion = sv-2

$task = $detail.tasks[0]
$p1 = Invoke-RestMethod "http://127.0.0.1:8000/api/v1/tasks/$($task.taskId)" -Method Patch `
  -ContentType "application/json" `
  -Body (@{ status="IN_PROGRESS"; sourceVersion=$detail.goal.sourceVersion } | ConvertTo-Json) `
  -Headers $headers -WebSession $s
# 期望：task.status = IN_PROGRESS，sourceVersion = sv-3

$p2 = Invoke-RestMethod "http://127.0.0.1:8000/api/v1/tasks/$($task.taskId)" -Method Patch `
  -ContentType "application/json" `
  -Body (@{ status="COMPLETED"; sourceVersion=$p1.sourceVersion } | ConvertTo-Json) `
  -Headers $headers -WebSession $s
# 期望：task.status = COMPLETED，sourceVersion = sv-4

# 执行记录请求体不接受 sourceVersion（多余字段会被 422 拒绝）
$log = Invoke-RestMethod "http://127.0.0.1:8000/api/v1/tasks/$($task.taskId)/execution-logs" `
  -Method Post -ContentType "application/json" `
  -Body (@{ actualMinutes=90; content="完成第 1 阶段练习" } | ConvertTo-Json) `
  -Headers (@{ "X-XSRF-TOKEN"=$csrf; "Idempotency-Key"=[guid]::NewGuid().ToString() }) `
  -WebSession $s
# 期望：log.actualMinutes = 90，replayed = false，sourceVersion = sv-5
```

任务状态每次成功变更都会让目标 `sourceVersion` 前进一档；PATCH 必须带当前值，否则 `409 SOURCE_VERSION_CONFLICT`。

### 5.1 更正执行记录（U-10，仅本人 / 24 小时内 / 只改两个字段）

```powershell
$fix = Invoke-RestMethod "http://127.0.0.1:8000/api/v1/tasks/$($task.taskId)/execution-logs/$($log.log.logId)" `
  -Method Patch -ContentType "application/json" `
  -Body (@{ actualMinutes=60; content="改为：完成练习并整理笔记" } | ConvertTo-Json) `
  -Headers $headers -WebSession $s
# 期望：200，log.actualMinutes = 60，sourceVersion = sv-6；goal_audits 新增一条 entity_type=EXECUTION_LOG / operation=UPDATE
```

边界（都按真实响应验证过，见 `tests/api/test_tasks_execution.py`）：

| 情形 | 响应 |
| --- | --- |
| 创建超过 24 小时（`EXECUTION_LOG_EDIT_WINDOW_HOURS` 可配） | `422 INVALID_REQUEST`，`details.violations[0].code = EDIT_WINDOW_EXPIRED` |
| 字段值与当前相同 | `422 INVALID_REQUEST`，`NO_CHANGE` |
| 请求体带 `status`/`sourceVersion` 等多余字段 | `422 INVALID_REQUEST`（`extra="forbid"`） |
| 非本人记录 | `404 RESOURCE_NOT_FOUND`（不泄露存在性） |

## 6. 统计与日历投影

```powershell
$stats = Invoke-RestMethod "http://127.0.0.1:8000/api/v1/goals/$($goal.goalId)/stats" -WebSession $s
$stats | Select-Object completionRate, plannedMinutes, actualMinutes, plannedActualDifference, overdueTasks
# 期望：0.3333… / 600 / 90 / -110 / 0
# 若执行了 §5.1 的更正，则 actualMinutes=60、difference=-140、sourceVersion=sv-6

$cal = Invoke-RestMethod "http://127.0.0.1:8000/api/v1/goals/$($goal.goalId)/calendar" -WebSession $s
$cal | Select-Object timezone, timezoneSource, today, unscheduledTaskCount
$cal.weeks | ForEach-Object { "week $($_.weekStart)..$($_.weekEnd) planned=$($_.plannedMinutes) cap=$($_.capacityMinutes) load=$($_.loadRate)" }
```

本次实跑输出：

```text
stats rate=0.3333333333333333 planned=600 actual=90 diff=-110 overdue=0
calendar tz=Asia/Shanghai/user today=2026-11-04 events=3 weeks=2 unscheduled=0
week 2026-12-07..2026-12-13 planned=200 cap=600 load=0.3
week 2026-12-28..2027-01-03 planned=200 cap=600 load=0.3
```

已完成任务仍出现在 `events`（`isCompleted=true`），但不再计入周负载，所以第一周（11-17）从 `weeks` 中消失。

跨时区只改变「今天」与周归属，不改变库里的 `dueDate`：

```powershell
(Invoke-RestMethod "http://127.0.0.1:8000/api/v1/goals/$($goal.goalId)/calendar?timezone=Pacific/Kiritimati" -WebSession $s).today
(Invoke-RestMethod "http://127.0.0.1:8000/api/v1/goals/$($goal.goalId)/calendar?timezone=Pacific/Midway" -WebSession $s).today
```

非法时区返回 `422 INVALID_REQUEST`，`details.violations[0].code = INVALID_TIMEZONE`。

## 7. 可观测性自检（`D-2026-11-04-13`）

```powershell
$h = Invoke-WebRequest http://127.0.0.1:8000/api/v1/health
$h.Headers["X-Request-ID"]                       # 每次请求不同
$h.Headers["X-Content-Type-Options"]             # nosniff
$h.Headers["Cache-Control"]                      # no-store

try { Invoke-WebRequest http://127.0.0.1:8000/api/v1/nope } catch {
  $_.ErrorDetails.Message                        # {"error":{"code":"RESOURCE_NOT_FOUND",...,"requestId":"..."}}
}                                                # requestId 必须等于同一响应的 X-Request-ID

Invoke-RestMethod http://127.0.0.1:8000/api/v1/diagnostics/errors
# 期望：{"capacity":50,"count":0,"items":[]}（只记录 5xx；进程重启清空；APP_ENV!=local 时该路径 404）

Invoke-RestMethod http://127.0.0.1:8000/api/v1/diagnostics/metrics
# 期望：{"startedAt":"...","uptimeSeconds":..,"totalRequests":N,"statusCounts":{"200":M},"serverErrorCount":0,"averageDurationMs":..,"maxDurationMs":..}
# 计数自进程启动起累加；重启归零；不做百分位（D-2026-11-04-15）
```

按 `requestId` 在日志里定位同一次请求：

```powershell
docker compose logs backend | Select-String "<上一步的 requestId>"
# 期望：单行 JSON，含 event=http_request、method、path（路由模板或 <unmatched>）、statusCode、durationMs
```

日志不写查询串、请求体、Cookie、口令与模型 key；异常文案里的 DSN 与 `password=`/`api_key=`/`token=` 片段会先被替换为 `<redacted>`。

## 8. 前端（可选）

```powershell
$env:VITE_DATA_SOURCE = "api"
docker compose --profile frontend-dev up -d frontend-dev
# http://localhost:5173 → 登录页出现「真实 API」
```

Mock 模式（默认）不写后端，只用于界面演示。

## 9. 清理

演示创建的数据留在本机开发库，不自动删除（不删数据约定）。需要重置时由用户显式执行 `docker compose down -v`（会清空全部本机开发数据）。
