# GoalRoute 2.0 前后端共享契约（Wave 1 锁定 + Wave 2 预留）

> **用途**：前后端并行开发的唯一接口事实源。所有路径挂在 `/api/v1` 下，JSON 字段统一 **camelCase**；写接口须带会话 Cookie 与 `X-XSRF-TOKEN`；跨用户越权一律返回 `404 RESOURCE_NOT_FOUND`；所有对 `goals/stages/tasks` 的批量变更仍遵循「Proposal 先审后写 + Confirm Apply 单事务落库」。
> **调研依据**：[`docs/research/15-PersonalAgent与前沿前端重构调研.md`](../research/15-PersonalAgent与前沿前端重构调研.md) · [`docs/research/16-白盒可视化与前沿交互调研.md`](../research/16-白盒可视化与前沿交互调研.md)

---

## 1. 多窗口蜂群并行文件边界（严格零重叠）

本项目按 **6 个完全文件解耦的并行窗口（3 后端 + 3 前端）** 同时推进，每窗口独立工作在自己的 `git worktree` 与分支上，且每个窗口内部可开启 `/swarm` 派发 3–4 名子 Agent 同步开发：

| 窗口 / 分支 | 允许新增与修改范围 | 严格禁止触碰 |
| --- | --- | --- |
| **B1 · 神经符号引擎与白盒事件流**<br>`feat/be-b1-engine` | 新增 `backend/app/services/scheduling/pareto_sim.py`、`planning_quality/critic_arena.py`、`friction_breaker.py`、`api/routes/simulation.py`、`tests/test_b1_*.py`；修改 `services/ag_ui/goalroute_topic.py`、`services/confirm.py`、`api/routes/confirm.py`（仅追加只读 `telemetry`）及 `api/router.py` 文末挂 1 行路由 | `backend/alembic/**`、`backend/app/models/**`、`services/memory/**`、`services/channels/**`、`services/integrations/**`、`routes/webhooks.py`、`frontend/**` |
| **B2 · 个人代理、记忆、时光机与全局日历**<br>`feat/be-b2-agent-memory` | 新增 `backend/app/models/agent_memory.py`、`alembic/versions/0012_agent_memory_and_patrol.py`、`services/memory/pg_store.py`、`services/cognitive_twin.py`、`services/patrol.py`、`services/timeline.py`、`api/routes/{memory,cognitive,timeline,calendar_global}.py`、`tests/test_b2_*.py`；在 `models/__init__.py` 与 `api/router.py` 文末追加导出/路由 | `services/scheduling/**`、`services/planning_quality/**`、`services/ag_ui/**`、`services/confirm.py`、`services/channels/adapters/**`、`routes/webhooks.py`、`frontend/**` |
| **B3 · 微信通道、GRTP 遥测雷达与 SM-2**<br>`feat/be-b3-wechat-telemetry` | 新增 `backend/app/models/channels_telemetry.py`、`alembic/versions/0013_wechat_telemetry_sm2.py`、`services/channels/adapters/wechat_{ilink,simulator}.py`、`services/integrations/telemetry_inbox.py`、`api/routes/{wechat,telemetry,learning_review}.py`、`tests/test_b3_*.py`；修改 `services/channels/approval/tiers.py`、`api/routes/webhooks.py`、以及 `models/__init__.py` / `api/router.py` 文末追加 | `services/scheduling/**`、`services/planning_quality/**`、`services/ag_ui/**`、`services/confirm.py`、`services/memory/pg_store.py`、`frontend/**` |
| **F1 · 曜石设计系统、3+1 工作台与全局日历**<br>`feat/fe-f1-shell-design` | `frontend/package.json`（仅必要插件）、`frontend/src/shared/**`、`index.css`、`App.tsx`、`api/**`、`components/ui/**`、`features/{workspace,calendar,execution,goals,auth,settings}/**` | `frontend/src/features/glassbox/**`、`frontend/src/features/agent-hub/**`、`frontend/src/features/assistant/**`、`backend/**` |
| **F2 · 神经符号白盒可视化演播室**<br>`feat/fe-f2-glassbox` | **仅限** `frontend/src/features/glassbox/**`（零修改外壳/样式表/API client，对外通过 `features/glassbox/index.ts` 导出） | `frontend/src/features/glassbox/**` 以外的一切文件 |
| **F3 · AI 副驾流、认知记忆图谱、微信与遥测**<br>`feat/fe-f3-copilot-agent-hub` | **仅限** `frontend/src/features/assistant/**` 与 `frontend/src/features/agent-hub/**`（对外通过 `features/agent-hub/index.ts` 与 `AssistantChatWorkspace` 导出） | 以上两目录以外的一切文件 |

> **全局保护红线**：所有 6 个窗口一律**禁止修改或删除** `docs/thesis/**`、`docs/demo/**`、`docs/testing/evidence/**`、`docs/thesis/PROTECTED_MANIFEST.txt`；前端禁止引入 `antd`/`@ant-design/*`/Umi；后端禁止引入 `SQLModel`。
> **合入顺序**：后端 `B2 → B1 → B3`（合入 B3 时仅把 `0013` 的 `down_revision` 改为 `0012_agent_memory_and_patrol` 这一行），前端 `F1 → F2 → F3`（零文件冲突，最后在 `WorkspaceShell.tsx` 挂载 F2/F3 导出入口即可）。
> **离线联调兜底**：F1/F2/F3 必须同时兼容 `VITE_DATA_SOURCE=api` 与 `VITE_DATA_SOURCE=mock`（或在接口返回 404 时平滑降级至高保真演示数据），确保 6 窗口并行开发期间各自可独立完整渲染与通过 Vitest + `tsc -b` + `vite build`。

---

## 2. Wave 1 增量数据库迁移（后端独占）

新增单头可逆迁移 **`0012_agent_memory_and_patrol`**（既有 15 张业务表零破坏）：
1. `user_memory_items`：`id`, `public_id`, `user_id (FK users.id, indexed)`, `goal_id (nullable FK)`, `kind` (`'PREFERENCE' | 'HABIT' | 'LESSON' | 'FACT'`), `content`, `tags (JSONB)`, `confidence (float)`, `valid_from`, `valid_to (nullable)`, `recall_count (int)`, `last_recalled_at (nullable)`, `created_at`。
2. `patrol_alerts`：`id`, `public_id`, `user_id (FK users.id, indexed)`, `goal_id (nullable FK)`, `rule_code` (`'STALE_GOAL' | 'DEADLINE_RISK' | 'BLOCKED_CASCADE' | 'CROSS_GOAL_OVERLOAD' | 'CHRONIC_DEFERRAL'`), `severity` (`'info' | 'warning' | 'critical'`), `title`, `summary`, `suggested_action (JSONB)`, `status` (`'OPEN' | 'DISMISSED' | 'RESOLVED'`), `created_at`, `resolved_at (nullable)`。

---

## 3. Wave 1 新增 REST API 契约（8 组端点）

### 3.1 时间坍缩沙盘 + MUS 冲突 X-Ray（只读试算，零写库）

- **`POST /api/v1/goals/{goalId}/simulate-pareto`**
  - **请求体**：
    ```json
    {
      "weeklyAvailableMinutes": 240,
      "deadlineShiftDays": 0,
      "dailyCapMinutes": 120,
      "applyCognitiveCalibration": true,
      "relaxedAssumptions": ["daily_capacity:2027-01-08"]
    }
    ```
  - **响应体（`200 OK`）**：
    ```json
    {
      "goalId": "goal_xxx",
      "sourceVersion": "sv-5",
      "solverStatus": "OPTIMAL",
      "solveTimeMs": 38,
      "optimalityGap": 0.0,
      "weeklyCapacityMinutes": 240,
      "calibrationApplied": true,
      "optimismRatio": 1.38,
      "weeklyLoad": [
        { "weekStart": "2027-01-04", "plannedMinutes": 210, "capacityMinutes": 240, "ratio": 0.88, "level": "warning" }
      ],
      "bindingConstraints": [
        { "id": "daily_capacity:2027-01-06", "family": "daily_capacity", "label": "1月6日工时已达上限 120m" }
      ],
      "conflict": null,
      "variants": [
        {
          "key": "conservative",
          "label": "稳健保底",
          "summary": "峰值负荷压至 75%，预留 2 天缓冲",
          "estimatedFinishDate": "2027-02-14",
          "peakWeeklyMinutes": 180,
          "bufferDays": 3,
          "riskScore": 18,
          "changedTaskCount": 4,
          "tasks": [
            {
              "taskId": "task_1",
              "stageId": "stage_1",
              "title": "完成核心联调",
              "status": "TODO",
              "oldDueDate": "2027-01-10",
              "newDueDate": "2027-01-12",
              "oldMinutes": 90,
              "newMinutes": 120,
              "operation": "UPDATE",
              "lockedKeep": false
            }
          ]
        }
      ]
    }
    ```
  - 当 `solverStatus === "INFEASIBLE"` 时，`variants` 为空或仅包含自动松弛出的折中方案，`conflict` 返回非空 MUS 对象：
    ```json
    {
      "summary": "3 条硬约束无法同时成立，导致第 2 周超出容量上限 90 分钟",
      "minimal": true,
      "coreSize": 3,
      "involves": [
        {
          "assumptionId": "daily_capacity:2027-01-08",
          "group": "daily_capacity",
          "descriptor": "2027-01-08 当日上限 120m（当前需求 180m）",
          "specIds": ["task_3", "task_4"],
          "relaxLabel": "当日扩容 +60m"
        }
      ],
      "counterfactuals": [
        {
          "key": "delay_secondary",
          "label": "方案 A · 顺延次要任务 +3 天",
          "summary": "零加班，将「命令行工具」顺延 3 天，保住主里程碑",
          "relaxedAssumptions": ["task_window:task_3"]
        }
      ]
    }
    ```

- **`POST /api/v1/goals/{goalId}/proposals/from-simulation`**
  - **用途**：将用户选中的帕累托方案或 MUS 解套方案转为标准待审 `Proposal(status="PENDING_REVIEW")`（经 `evaluate_commands` 校验并强锁 `COMPLETED -> KEEP`），绝不绕过 Confirm Apply。
  - **请求体**：`{ "sourceVersion": "sv-5", "variantKey": "balanced", "summary": "沙盘均衡推进方案", "tasks": [...] }`
  - **响应体（`201 Created`）**：直接返回标准 `ProposalDto`（与 `GET /api/v1/proposals/{proposalId}` 一致）。

### 3.2 跨目标全局整合日历（FullCalendar 7 数据源）

- **`GET /api/v1/calendar/global?from=YYYY-MM-DD&to=YYYY-MM-DD`**
  - **响应体（`200 OK`）**：
    ```json
    {
      "from": "2027-01-01",
      "to": "2027-01-31",
      "timezone": "Asia/Shanghai",
      "goals": [
        { "goalId": "goal_1", "title": "八周 Python 实战", "category": "学习", "colorToken": "accent" }
      ],
      "items": [
        {
          "taskId": "task_1",
          "goalId": "goal_1",
          "goalTitle": "八周 Python 实战",
          "goalCategory": "学习",
          "stageId": "stage_1",
          "title": "写完异步任务测试",
          "status": "TODO",
          "priority": "高",
          "dueDate": "2027-01-06",
          "plannedMinutes": 90,
          "actualMinutes": 30,
          "dueBadge": "due_soon"
        }
      ],
      "weeklyPortfolioLoad": [
        { "weekStart": "2027-01-04", "totalPlannedMinutes": 480, "totalCapacityMinutes": 600, "ratio": 0.80, "byGoal": { "goal_1": 300, "goal_2": 180 } }
      ]
    }
    ```

### 3.3 防拖延 5 分钟微步粉碎机 / 受阻一键细化

- **`POST /api/v1/tasks/{taskId}/friction-break`**
  - **请求体**：`{ "reason": "函数闭包一直没跑通", "createProposal": true }`
  - **响应体（`200 OK` / `201 Created`）**：
    ```json
    {
      "taskId": "task_3",
      "goalId": "goal_1",
      "diagnosis": "任务体量 180m 且已受阻，建议先拆出 5 分钟零阻力启动步",
      "microSteps": [
        { "title": "新建 closure_demo.py 并写出 3 个空函数签名", "plannedMinutes": 5, "completionCriteria": "文件可被 python3 正常导入" },
        { "title": "补全最简计数器闭包并打印输出", "plannedMinutes": 20, "completionCriteria": "终端输出 1, 2, 3" },
        { "title": "把闭包改写进主项目并跑通 1 条单测", "plannedMinutes": 35, "completionCriteria": "pytest 单测通过" }
      ],
      "proposalId": "prop_xxx"
    }
    ```

### 3.4 计划时间旅行机 & 三方冲突 Rebase 预览

- **`GET /api/v1/goals/{goalId}/timeline`**
  - 返回按版本号升序的演化胶片列表：`{ "goalId": "...", "currentVersion": "sv-6", "frames": [{ "revision": 1, "sourceVersion": "sv-1", "actor": "USER" | "CONFIRMATION", "label": "初始蓝图确认", "summary": "...", "changedCount": 5, "createdAt": "..." }] }`
- **`GET /api/v1/goals/{goalId}/timeline/{revision}`**
  - 只读重建历史某版本快照：`{ "goalId": "...", "revision": 2, "sourceVersion": "sv-2", "stages": [...], "tasks": [...] }`
- **`POST /api/v1/goals/{goalId}/timeline/{revision}/rollback-proposal`**
  - 编译生成**强制保留期间所有 `COMPLETED` 任务与执行日志（`KEEP`）**的安全回滚待审 `ProposalDto`（`201 Created`）。
- **`GET /api/v1/proposals/{proposalId}/rebase-preview`**
  - 发生 `409 SOURCE_VERSION_CONFLICT` 时的三方对比预览：返回 `{ "proposalId": "...", "baseVersion": "sv-4", "currentVersion": "sv-5", "autoApplicable": [...], "conflicts": [{ "taskId": "...", "field": "status", "baseValue": "TODO", "currentValue": "IN_PROGRESS", "proposalValue": "TODO" }] }`。

### 3.5 个人认知孪生画像、惰性主动巡检与可审计情景记忆

- **`GET /api/v1/assistant/cognitive-profile`**
  - 返回基于 `execution_logs` + `goal_audits` 实时 SQL+EWMA 计算的个人画像：
    ```json
    {
      "sampleCount": 14,
      "confidence": "high",
      "optimismRatio": 1.38,
      "completionRate30d": 0.78,
      "deferralRateOver90m": 0.62,
      "byCategory": [{ "category": "学习", "optimismRatio": 1.44, "sampleCount": 9 }],
      "energyCurve24h": [{ "hour": 9, "score": 0.92, "completedCount": 5 }],
      "goldenWindows": ["09:00-11:30", "19:30-21:30"],
      "frictionCandidates": [{ "taskId": "task_3", "goalId": "goal_1", "title": "...", "plannedMinutes": 180, "deferralCount": 3, "reason": "连续顺延且体量偏大" }]
    }
    ```
- **`GET /api/v1/assistant/patrol/alerts?tick=true`** & **`POST /api/v1/assistant/patrol/run`** & **`POST /api/v1/assistant/patrol/alerts/{alertId}/dismiss`**
  - 惰性巡检返回 `{ "generatedAt": "...", "ranTick": true, "items": [{ "alertId": "...", "goalId": "...", "ruleCode": "CROSS_GOAL_OVERLOAD", "severity": "warning", "title": "...", "summary": "...", "suggestedAction": { "type": "open_simulator" | "friction_break" | "plan_review", "payload": {} }, "status": "OPEN", "createdAt": "..." }] }`。
- **`GET /api/v1/memory/graph`** / **`POST /api/v1/memory/events`** / **`DELETE /api/v1/memory/events/{eventId}`**
  - `GET` 返回 `{ "nodes": [{ "memoryId": "...", "goalId": "...", "kind": "HABIT", "content": "...", "tags": [...], "confidence": 0.88, "validFrom": "...", "validTo": null, "recallCount": 4 }], "edges": [{ "source": "...", "target": "...", "relation": "same_tag" | "supersedes" }], "drift": { "status": "healthy" | "watch", "avgRecallConfidence": 0.84 } }`；
  - `DELETE` 执行真实物理删除（返回 `204 No Content`，越权返回 `404`）。

### 3.6 Confirm Apply 阶段微遥测扩展（向后兼容现有响应）

- `POST /api/v1/proposals/{proposalId}/confirm` 保持原有全部字段不变，可选附加只读 `telemetry` 对象供前端渲染 4 段事务落锁显微镜：
  ```json
  "telemetry": {
    "idempotencyMs": 4,
    "lockAndCasMs": 19,
    "auditMs": 6,
    "readbackMs": 11,
    "versionBefore": "sv-5",
    "versionAfter": "sv-6",
    "replayed": false
  }
  ```

---

## 4. Wave 1 AG-UI WebSocket 白盒自定义事件契约

复用现有 `WS /api/v1/agent-sessions/{thread_id}/ws` 与 `@ag-ui/core`（保序逻辑复用 `wsClient.ts::createOrderer()`），新增以下 `EventType.CUSTOM` 载荷规范：

| `event.name` | `event.value` 结构 | 前端消费视图 |
| --- | --- | --- |
| `goalroute.control_step` | `{ stepKey: "snapshot_read" \| "memory_calibrate" \| "llm_draft" \| "cpsat_solve" \| "critic_arena" \| "proposal_stage", label: string, status: "running" \| "passed" \| "revised" \| "fallback" \| "blocked", durationMs?: number, detail?: Record<string, unknown> }` | 认知拓扑画布节点 + 折叠思维链 |
| `goalroute.critic_eval` | `{ round: number, maxRounds: number, overallScore: number, passScore: number, status: "revise" \| "approve", scores: { feasibility: number, capacity: number, clarity: number, dependency: number, realism: number }, findings: [{ scenario: string, score: number, vulnerability: string, minimumChange: string }] }` | 红蓝对抗审稿庭 + ECharts 五维雷达 + 脉冲回流边 |
| `goalroute.solver_telemetry` | `{ solverStatus: "OPTIMAL" \| "FEASIBLE" \| "INFEASIBLE", solveTimeMs: number, optimalityGap: number, conflict?: ConflictSet, variantsCount: number }` | CP-SAT 求解遥测条 + MUS X-Ray 触发 |
| `goalroute.guardrail_eval` | `{ overall: "pass" \| "warn" \| "blocked", checks: [{ id: string, label: string, tier: "L0" \| "L1" \| "L2" \| "L3", status: "pass" \| "warn" \| "blocked", message: string }] }` | 5 维护栏红绿灯 + L3 硬拦截告警条 |
| `goalroute.memory_recall` | `{ memoryIds: string[], items: [{ memoryId: string, kind: string, content: string }], optimismRatio?: number }` | 证据抽屉 + 记忆召回高亮 |
| `goalroute.gen_ui_card` | `{ cardType: "capacity_tune" \| "pareto_compare" \| "mus_xray" \| "friction_break" \| "approval_diff", title: string, data: Record<string, unknown> }` | 右侧 AI 副驾流内嵌生成式微组件 |

---

## 5. Wave 2 锁定契约（B3 & F3 同步并行实现）

### 5.1 增量数据库迁移 **`0013_wechat_telemetry_sm2`**（B3 独占）

> B3 在独立 worktree 自测期间 `down_revision = "0011_session_create_idempotency"`；合入 `main`（在 B2 合入之后）时改单行 `down_revision = "0012_agent_memory_and_patrol"` 保持 Alembic 单头。

新增 3 张业务表（均带 `user_id` 索引与跨用户 `404` 隔离）：
1. `wechat_bindings`：`id`, `public_id`, `user_id (FK users.id, unique)`, `mode` (`'SIMULATOR' | 'ILINK'`), `status` (`'UNBOUND' | 'WAITING_SCAN' | 'BOUND'`), `bot_token_enc (nullable)`, `ilink_base_url (nullable)`, `peer_id (nullable)`, `display_name (nullable)`, `qr_payload (nullable)`, `last_active_at (nullable)`, `created_at`, `updated_at`。
2. `pending_telemetry_records`：`id`, `public_id`, `user_id (FK users.id, indexed)`, `goal_id (nullable FK)`, `task_id (nullable FK)`, `source` (`'github' | 'leetcode' | 'anki' | 'wakatime' | 'mcp' | 'webhook'`), `external_event_id`, `title`, `summary`, `observed_minutes (int)`, `payload (JSONB)`, `status` (`'PENDING' | 'CONFIRMED' | 'DISMISSED'`), `created_at`, `resolved_at (nullable)`，联合唯一约束 `(user_id, source, external_event_id)` 保障幂等去重。
3. `review_cards`：`id`, `public_id`, `user_id (FK users.id, indexed)`, `goal_id (nullable FK)`, `task_id (nullable FK)`, `front`, `back`, `easiness_factor (float, default 2.5)`, `interval_days (int, default 1)`, `repetitions (int, default 0)`, `due_date (date)`, `last_reviewed_at (nullable)`, `created_at`。

### 5.2 个人微信 Personal Agent 通道（iLink 无公网 IP + 网页模拟器）

- **`GET /api/v1/channels/wechat/status`**
  - 响应：`{ "mode": "SIMULATOR" | "ILINK", "status": "UNBOUND" | "WAITING_SCAN" | "BOUND", "displayName": "演示微信 · 个人助手", "qrUrl": null, "lastActiveAt": "...", "recentMessages": [{ "id": "...", "direction": "in" | "out", "text": "...", "proposalId": null, "createdAt": "..." }] }`
- **`POST /api/v1/channels/wechat/bind-code`**
  - 请求体：`{ "mode": "SIMULATOR" | "ILINK" }`
  - 响应：`{ "status": "WAITING_SCAN" | "BOUND", "mode": "...", "qrPayload": "ilink://...", "expiresInSec": 180, "note": "无微信凭证时自动切换为高保真本地模拟器模式" }`
- **`POST /api/v1/channels/wechat/simulate`**
  - 用途：从网页微信模拟器发送一条用户消息（例如「今天只学了30分钟，把后面两天往后顺延」或确认口令「确认」），走真实规划 / 审批确认链路，返回 Agent 回复与关联的 `proposalId` / `actionCard`。
  - 请求体：`{ "text": "帮我把明天的闭包任务拆成5分钟起步步", "goalId": "goal_xxx" }`
  - 响应：`{ "replyText": "...", "intent": "plan_adjust" | "confirm_proposal" | "friction_break" | "status_query", "proposalId": "prop_xxx", "actionCard": { "title": "...", "summary": "...", "confirmPhrase": "确认执行" }, "confirmed": false }`

### 5.3 外部现实遥测雷达（`GRTP-v1` 安全暂存箱）

- **`POST /api/v1/telemetry/ingest`**
  - 鉴权：会话 Cookie+CSRF **或** 强制校验 `X-Webhook-Signature`（HMAC-SHA256，缺头或验签失败一律 `401`/`403`，禁止绕过）。
  - 请求体：`{ "source": "github" | "leetcode" | "anki" | "wakatime" | "mcp", "externalEventId": "gh_commit_89a1", "goalId": "goal_1", "taskId": null, "title": "提交 feat: 补齐异步单测", "summary": "3 files changed, +142 lines", "observedMinutes": 45, "payload": {} }`
  - **硬约束**：仅幂等写入 `pending_telemetry_records(status='PENDING')`，**绝不直接写入 `execution_logs` 或推进 `goals.revision`**。
  - 响应（`201 Created` / 重复事件 `200 OK`）：返回 `PendingTelemetryDto`。
- **`POST /api/v1/telemetry/simulate-sample`**（答辩一键注入演示事件）
  - 请求体：`{ "source": "github" | "leetcode" | "anki" | "wakatime", "goalId": "goal_1" }` → 生成逼真遥测记录写入暂存箱并返回 `PendingTelemetryDto`。
- **`GET /api/v1/telemetry/pending?status=PENDING`**
  - 响应：`{ "items": [{ "recordId": "...", "source": "github", "goalId": "goal_1", "taskId": null, "title": "...", "summary": "...", "observedMinutes": 45, "status": "PENDING", "createdAt": "..." }] }`
- **`POST /api/v1/telemetry/pending/{recordId}/confirm`**
  - 请求体：`{ "action": "confirm_log" | "dismiss", "taskId": "task_1", "minutes": 45 }`
  - 行为：`confirm_log` 在用户显式点击后转为正式 `ExecutionLog` 并标记记录为 `CONFIRMED`；`dismiss` 标记为 `DISMISSED`。

### 5.4 SM-2 防遗忘每日复习持久化

- **`GET /api/v1/learning/review-cards/due?goalId=`**
  - 响应：`{ "dueCount": 3, "items": [{ "cardId": "...", "goalId": "...", "taskId": null, "front": "Python 闭包捕获变量的延迟绑定陷阱是什么？", "back": "...", "easinessFactor": 2.5, "intervalDays": 1, "repetitions": 0, "dueDate": "2027-01-02" }] }`
- **`POST /api/v1/learning/review-cards`**
  - 请求体：`{ "goalId": "goal_1", "taskId": "task_1", "front": "...", "back": "..." }` → `201 Created`。
- **`POST /api/v1/learning/review-cards/{cardId}/grade`**
  - 请求体：`{ "quality": 0 | 1 | 2 | 3 | 4 | 5 }`（复用 `services/memory/sm2.py` 算法更新 `easinessFactor`、`intervalDays`、`repetitions`、`dueDate`）
  - 响应：`{ "cardId": "...", "easinessFactor": 2.6, "intervalDays": 6, "repetitions": 2, "nextDueDate": "2027-01-08" }`

---

## 6. Round 3 终极闭环扩展契约（2026 Q4–2027 Q1 四大前沿特性）

### 6.1 可验证推理深度与约束证明（B1 & F2，零新表）
- `POST /api/v1/goals/{goalId}/simulate-pareto` 请求体新增可选字段 `"reasoningDepth": "fast" | "balanced" | "deep"`（默认 `"balanced"`，对应 1 / 3 / 5 轮对抗验证）；
- 响应体可选新增只读 `verificationTrace` 对象：
  ```json
  {
    "depth": "deep",
    "roundsRun": 3,
    "scoreProgression": [68, 82, 91],
    "challengerFindings": [{ "round": 1, "scenario": "周三容量尖峰", "issue": "...", "fix": "..." }],
    "constraintProofs": [{ "rule": "COMPLETED_IMMUTABLE", "status": "verified", "checkedCount": 3 }],
    "musSteps": ["初始硬约束 12 条", "二分删减至 5 条", "收敛最小冲突核 3 条"]
  }
  ```

### 6.2 夜间复盘整理（Sleep-Time Compute）与个人方法卡（B2 独占迁移 `0014_personal_skills_and_dream` & F3）
- 新增表 `personal_skills`：`id`, `public_id`, `user_id (FK users.id, indexed)`, `slug`, `title`, `trigger_condition`, `strategy`, `markdown_body`, `enabled (bool, default true)`, `confidence (float)`, `source_log_count (int)`, `created_at`, `updated_at`。
- **`POST /api/v1/assistant/dream-consolidate`**（一键触发夜间深度整理）：扫描真实 `execution_logs`/`tasks`/`goal_audits`，压缩更新 `user_memory_items` 并提炼/更新 `personal_skills`，返回：
  `{ "durationMs": 42, "optimismRatio": 1.36, "consolidatedMemories": 3, "supersededMemories": 1, "morningBrief": "...", "distilledSkills": [PersonalSkillDto] }`
- **`GET /api/v1/assistant/skills`** → `{ "items": [PersonalSkillDto] }`（每项含 `skillId, slug, title, triggerCondition, strategy, markdownBody, enabled, confidence, sourceLogCount, updatedAt`）
- **`PATCH /api/v1/assistant/skills/{skillId}`**（开关 `enabled` 或编辑 `title/triggerCondition/strategy`）→ `PersonalSkillDto`
- **`DELETE /api/v1/assistant/skills/{skillId}`** → `204 No Content`（跨用户 `404`）

### 6.3 原生对外双协议：MCP Server + A2A Agent Card + 主动心跳推微信（B3 & F3，零新表）
- **`GET /.well-known/agent.json`**（公开只读 A2A Agent Discovery Card，不含任何用户敏感数据）：返回标准 `{ "name": "GoalRoute Personal Execution OS", "version": "3.0.0", "protocol": "a2a/1.0", "mcpEndpoint": "/mcp", "capabilities": [...], "skills": [...] }`。
- **`POST /mcp`**（标准 JSON-RPC 2.0 MCP Server 端点，支持 `initialize`、`tools/list`、`tools/call`，支持会话 Cookie 或 `X-MCP-Token` 鉴权；暴露只读查询工具 `get_today_focus` / `get_cognitive_profile` / `list_patrol_alerts` 与受控提案工具 `simulate_replan` / `create_friction_break_proposal`，写操作一律只建待审 Proposal 绝不绕过 Confirm Apply）。
- **`GET /api/v1/integrations/mcp/manifest`**（登录后可查）：返回已注册工具清单、协议状态及面向 Cursor / Claude Desktop / OpenClaw 的一键可复制配置片段 `clientSnippets`。
- **`POST /api/v1/channels/heartbeat/dispatch`**（触发一次真实主动巡检并推送至微信模拟器消息流）：返回 `{ "dispatched": true, "alertCount": 2, "wechatMessage": WeChatMessageDto, "brief": "..." }`。

---

## 7. Round 4 开放生态自由连接契约（B3 独占迁移 `0015_open_mcp_and_tokens` & B5 & F3/F5）

### 7.1 增量迁移分工（B2 独占 `0015`，B3 独占 `0016`）
- **B2 独占迁移 `0015_agent_routines`**（`down_revision = "0014_personal_skills_and_dream"`）：
  - `agent_routines`：`id`, `public_id`, `user_id (FK users.id, indexed)`, `slug`, `title`, `description`, `schedule_label`（如 `"每天 08:30"` / `"每晚 22:00"`）, `kind` (`'morning_brief' | 'overload_patrol' | 'dream_consolidate' | 'review_nudge'`), `enabled (bool, default true)`, `push_to_wechat (bool, default false)`, `last_run_at (nullable)`, `last_summary (nullable)`, `run_count (int, default 0)`, `created_at`, `updated_at`。
- **B3 独占迁移 `0016_open_mcp_and_tokens`**（独立开发自测期 `down_revision = "0014_personal_skills_and_dream"`，合入时在 B2 之后改单行为 `"0015_agent_routines"`）：
  1. `external_mcp_servers`：`id`, `public_id`, `user_id (FK users.id, indexed)`, `name`, `endpoint_url`, `auth_header_name (nullable)`, `auth_token_enc (nullable)`, `enabled (bool, default true)`, `cached_tools (JSONB, default '[]')`, `last_checked_at (nullable)`, `last_status ('UNKNOWN' | 'CONNECTED' | 'DEGRADED' | 'ERROR')`, `created_at`, `updated_at`。
  2. `personal_access_tokens`：`id`, `public_id`, `user_id (FK users.id, indexed)`, `name`, `scope` (`'mcp' | 'mobile_shortcut' | 'calendar_ics' | 'all'`), `token_prefix`, `token_hash (unique, indexed)`, `revoked_at (nullable)`, `last_used_at (nullable)`, `created_at`。

### 7.4 Personal Agent 自主任务执行中枢（B1 & 窗口 12 F7，零新表）
- **`POST /api/v1/agent/missions`**
  - 请求体：`{ "instruction": "这周多了答辩任务，帮我结合历史习惯重新平衡排期并把卡住的任务拆出 5 分钟起步步", "goalId": null, "reasoningDepth": "balanced", "notifyWechat": false }`
  - 行为：后端真正串联执行多步自主规划流（①读取活跃目标与本周真实负荷 → ②召回用户长期记忆 + 已启用个人方法卡 + 真实乐观系数 → ③按意图执行 CP-SAT 排期试算 / 受阻 5 分钟拆解 / 巡检诊断 / 外部收件箱检查 → ④如涉及排期修改则自动生成标准待审 `Proposal(PENDING_REVIEW)`，绝不绕过确认写入；若 `notifyWechat=true` 顺手推送微信简报）。
  - 响应体（`200 OK`）：
    ```json
    {
      "missionId": "mis_xxx",
      "intent": "replan" | "friction_break" | "daily_brief" | "dream_review" | "ecosystem_sync",
      "headline": "已为你结合 4 张个人方法卡与 1.36× 真实节奏完成周排期重平衡",
      "summary": "...",
      "durationMs": 64,
      "recalledMemories": [{ "memoryId": "...", "content": "..." }],
      "appliedSkills": [{ "skillId": "...", "title": "..." }],
      "steps": [
        { "key": "context", "label": "读取 3 个活跃目标与本周真实负荷", "status": "done", "durationMs": 9, "detail": "本周剩余 1110m / 600m 上限" },
        { "key": "memory", "label": "加载 5 条长期习惯与 4 张个人方法卡", "status": "done", "durationMs": 6, "detail": "估时自动按 1.36× 纠偏" },
        { "key": "solve", "label": "运行约束求解与多轮自检", "status": "done", "durationMs": 38, "detail": "生成 3 套可行方案，已完成进度已锁定" },
        { "key": "stage", "label": "起草变更确认单等待你拍板", "status": "done", "durationMs": 11, "detail": "已安全暂存，确认后统一生效" }
      ],
      "proposalId": "prop_xxx",
      "microSteps": [],
      "suggestedActions": [{ "type": "review_proposal" | "start_5min" | "open_sandbox" | "open_connect", "label": "查看并确认变更", "payload": {} }]
    }
    ```

### 7.5 Agent 定时例行任务（B2 & F3）
- **`GET /api/v1/agent/routines`**（首次读取自动初始化 4 条默认例行任务：晨间规划简报 / 过载与临期巡检 / 晚间复盘与方法卡提炼 / 知识防遗忘提醒）→ `{ "items": [AgentRoutineDto] }`
- **`PATCH /api/v1/agent/routines/{routineId}`**（修改 `enabled`, `scheduleLabel`, `pushToWechat`）→ `AgentRoutineDto`
- **`POST /api/v1/agent/routines/{routineId}/run`**（立刻执行一次真实例行任务并更新 `lastRunAt` / `lastSummary` / `runCount`，如开启 `pushToWechat` 同步写微信消息流）→ `{ "routine": AgentRoutineDto, "summary": "...", "highlights": [...], "pushedToWechat": false }`

### 7.2 自由外部 MCP Server 注册与调用（B3 & F3）
- **`GET /api/v1/integrations/mcp/servers`** → `{ "items": [{ "serverId", "name", "endpointUrl", "authHeaderName", "hasAuthToken", "enabled", "cachedTools", "lastStatus", "lastCheckedAt" }] }`
- **`POST /api/v1/integrations/mcp/servers`**（创建自定义外部 MCP Server，校验合法 `http://` 或 `https://` URL）→ `201 Created`
- **`PATCH /api/v1/integrations/mcp/servers/{serverId}`** / **`DELETE /api/v1/integrations/mcp/servers/{serverId}`**（`204`，跨用户 `404`）
- **`POST /api/v1/integrations/mcp/servers/{serverId}/discover`**（向目标 MCP URL 发送 JSON-RPC `tools/list`，超时 5s 优雅降级不 500，缓存并更新 `lastStatus`）→ `{ "serverId", "status", "latencyMs", "tools": [...], "note" }`
- **`POST /api/v1/integrations/mcp/servers/{serverId}/call`**（请求体 `{ "toolName": "...", "arguments": {} }`，代理调用并结构化返回结果）

### 7.3 个人专属访问令牌（Personal Access Token）与手机端快捷接入（B3 & B5 & F3/F5）
- **`GET /api/v1/integrations/tokens`** → `{ "items": [{ "tokenId", "name", "scope", "tokenPrefix", "lastUsedAt", "createdAt" }] }`
- **`POST /api/v1/integrations/tokens`**（请求体 `{ "name": "我的 iPhone 快捷指令", "scope": "all" | "mcp" | "mobile_shortcut" | "calendar_ics" }`）→ `201 Created`，仅创建时一次性明文返回 `plainToken: "gr_pat_..."`（数据库仅存 SHA-256 哈希）。
- **`DELETE /api/v1/integrations/tokens/{tokenId}`** → `204 No Content`（吊销令牌）。
- **`POST /mcp`** 扩展鉴权：支持 `Authorization: Bearer gr_pat_...` 或 `X-MCP-Token: gr_pat_...` 解析归属用户。
- **`POST /api/v1/integrations/mobile/quick-capture`**（支持会话 Cookie+CSRF **或** `Authorization: Bearer gr_pat_...`，供 iOS Shortcuts / Android 手机一键语音/文字捕获）：请求体 `{ "text": "...", "source": "ios_shortcut" | "android" | "mobile_web", "goalId": null }` → 写入待确认收件箱 `pending_telemetry_records` 或解析草案，返回 `{ "captured": true, "recordId", "summary", "parsedTasks": [...] }`（绝不静默污染 `goals.revision`）。
- **`GET /api/v1/export/calendar.ics?token=gr_pat_...&goalIds=`**（B5 扩展）：支持会话 Cookie **或** 有效 `token` 查询参数（`scope` 为 `calendar_ics` 或 `all`；哈希算法固定为 `hashlib.sha256(plain_token.encode("utf-8")).hexdigest()`，与 `personal_access_tokens.token_hash` 字节对齐；独立单测期若表尚未迁移则安全降级不 500），默认导出全部活跃目标（支持逗号分隔 `goalIds` 多选过滤），供 Apple Calendar / Google Calendar 原生 `webcal://` 订阅自动刷新！
- **`GET /api/v1/export/upcoming-schedule`**（B5 新增）：返回当前用户真实活跃目标与近期任务列表 `{ "goals": [...], "items": [...] }` 供前端连接器实时预览与勾选导出。

---

## 8. GoalRoute 4.0 个人执行与智能操作系统扩展契约（窗口 11–18 新增 + 全站 18 窗口边界）

### 8.1 伴学与播客工作室（NotebookLM 范式：B6 窗口 13 & F8 窗口 14，零新表）
- **`POST /api/v1/dojo/goals/{goalId}/synthesize`**
  - 请求体：`{ "sourceText": "可选用户粘贴的课程讲义/文章/笔记", "focusTaskId": null, "style": "podcast_duo" | "feynman_coach" }`
  - 行为：读取目标真实 `stages`/`tasks`/`execution_logs` + 可选 `sourceText`（跨用户返回 `404 RESOURCE_NOT_FOUND`），生成结构化知识伴学包：
    ```json
    {
      "goalId": "goal_xxx",
      "goalTitle": "...",
      "generatedAt": "...",
      "concepts": [
        { "id": "c1", "label": "核心概念", "stageTitle": "...", "mastery": 0.72, "summary": "...", "sourceRef": "任务/讲义出处", "relatedIds": ["c2"] }
      ],
      "edges": [{ "source": "c1", "target": "c2", "label": "前置依赖" }],
      "podcastScript": [
        { "index": 0, "speaker": "host_a", "speakerName": "林深（主讲）", "text": "...", "durationSec": 14, "conceptId": "c1" },
        { "index": 1, "speaker": "host_b", "speakerName": "苏澄（追问）", "text": "...", "durationSec": 12, "conceptId": "c1" }
      ],
      "quizItems": [
        { "quizId": "q1", "question": "...", "options": ["A...", "B...", "C...", "D..."], "answerIndex": 1, "explanation": "...", "front": "...", "back": "..." }
      ],
      "studyBrief": "..."
    }
    ```
- **`POST /api/v1/dojo/goals/{goalId}/ask`**
  - 请求体：`{ "question": "...", "sourceText": "" }` → 基于目标任务/日志与用户贴入的资料给出零幻觉带引用回复 `{ "answer": "...", "citations": [{ "label": "...", "excerpt": "...", "type": "task" | "log" | "source" }], "suggestedFlashcard": { "front": "...", "back": "..." } }`。
- **`POST /api/v1/dojo/quiz/save-sm2`**
  - 请求体：`{ "goalId": "goal_xxx", "taskId": null, "cards": [{ "front": "...", "back": "..." }] }` → 写入当前用户真实 `review_cards` 表（幂等去重 front），返回 `{ "savedCount": 2, "cardIds": [...] }`。

### 8.2 四专家圆桌智囊团（Karpathy LLM Council + MiroFish 范式：B7 窗口 15 & F9 窗口 16，零新表）
- **`POST /api/v1/council/deliberate`**
  - 请求体：`{ "topic": "这周多了答辩排练，到底先保核心代码还是先写论文？", "goalId": null, "mode": "balanced" | "debate" | "rescue", "weeklyBudgetMinutes": null }`
  - 行为：读取用户全部活跃目标、真实周负荷与认知乐观系数，调度 4 位性格鲜明专家（`architect` 务实架构师 / `critic` 严苛评委 / `coach` 反内耗精力教练 / `actuary` 排期精算师）进行两轮交锋辩论，并输出量化立场雷达与可执行共识方案：
    ```json
    {
      "sessionId": "cnc_xxx",
      "topic": "...",
      "goalId": "goal_xxx",
      "durationMs": 48,
      "experts": [
        { "id": "architect", "name": "务实架构师", "role": "主干交付与范围收敛", "stance": "保主链路，砍枝节", "confidence": 0.91 }
      ],
      "rounds": [
        { "round": 1, "speakerId": "architect", "speakerName": "务实架构师", "targetId": null, "claim": "...", "evidence": "...", "stanceTag": "收敛范围" },
        { "round": 2, "speakerId": "coach", "speakerName": "反内耗精力教练", "targetId": "critic", "claim": "...", "evidence": "...", "stanceTag": "精力保护" }
      ],
      "radar": { "axes": ["交付稳健", "精力可持续", "硬约束达标", "创新亮点", "返工风险低"], "scores": [88, 84, 95, 86, 90] },
      "consensus": {
        "headline": "锁定 2 项核心交付 + 1 项次要任务顺延 3 天，预留每日低负荷窗口",
        "rationale": "...",
        "actionItems": [{ "title": "...", "actionType": "keep" | "defer" | "split_5min" | "focus_now", "taskId": null, "deltaDays": 0, "minutes": 45 }]
      }
    }
    ```
- **`POST /api/v1/council/to-proposal`**
  - 请求体：`{ "goalId": "goal_xxx", "headline": "...", "actionItems": [...] }` → 经安全提案流水线生成标准 `ProposalDto(status="PENDING_REVIEW")`（强锁 `COMPLETED -> KEEP`），绝不绕过 Confirm Apply！

### 8.3 中国原生爆款连接器与无痛投喂中枢（B8 窗口 17 & F10 窗口 18，零新表）
- **`POST /api/v1/importers/bilibili/parse`**
  - 请求体：`{ "urlOrBvid": "BV1xx411c7mD", "weeklyAvailableMinutes": 360, "applyCognitiveCalibration": true, "createGoal": false }`
  - 行为：正则提取合法 `BV...`，真实请求 `https://api.bilibili.com/x/web-interface/view?bvid=...`（带 `User-Agent` + `Referer: https://www.bilibili.com`，5s 超时；离线或风控时平滑回退到高保真结构化解析并标明 `source: "bilibili_live" | "offline_fallback"`），按认知乐观系数自动计算每周真实所需时长，输出分阶段课程计划草案；若 `createGoal=true` 则真实落库为新目标（含阶段与任务）并返回 `goalId`。
- **`POST /api/v1/importers/url-clip`**
  - 请求体：`{ "url": "https://...", "rawText": "可选直贴正文", "mode": "goal_draft" | "flashcards", "goalId": null }`
  - 行为：严格 SSRF 防护（拒绝内网/回环/元数据 IP，仅允许公网 `http/https`，5s 超时 + 100KB 上限；抓取失败或提供 `rawText` 时平稳降级），提取标题、摘要、关键行动点与 SM-2 复习卡草案；`mode="flashcards"` 且提供 `goalId` 时可直接批量保存至 `review_cards`。
- **`POST /api/v1/connectors/leetcode-cn/pull`**
  - 请求体：`{ "username": "...", "goalId": null }`
  - 行为：真实调用 `POST https://leetcode.cn/graphql/`（`userProfileUserQuestionProgressV2`，带 `Referer: https://leetcode.cn/u/{username}/`，5s 超时；失败平滑降级并标注 `source: "leetcode_cn_live" | "offline_fallback"`），提取 Easy/Medium/Hard 通过数并幂等写入 `pending_telemetry_records(source="leetcode", status="PENDING")`（绝不绕过确认直接写 `execution_logs`）。
- **`POST /api/v1/connectors/gitee/pull`**（B8 窗口 17 新增，中国开发者零墙直连）：
  - 请求体：`{ "username": "...", "goalId": null }`
  - 行为：真实调用 `GET https://gitee.com/api/v5/users/{username}/events/public?limit=10`（5s 超时，离线优雅降级并标注 `source: "gitee_live" | "offline_fallback"`），提取近期代码提交与仓库动态，幂等写入 `pending_telemetry_records(source="gitee", status="PENDING")`（绝不直接写 `execution_logs`），返回 `{ "source", "username", "pulledCount", "records": [PendingTelemetryDto] }`。
- **`POST /api/v1/channels/push/test`**
  - 请求体：`{ "channel": "bark" | "wecom" | "serverchan" | "feishu" | "dingtalk", "endpointOrKey": "...", "title": "GoalRoute 个人助手提醒", "body": "..." }`
  - 行为：严格 URL 白名单校验（`bark`: `https://api.day.app/...` 或裸设备 Key；`wecom` 企业微信: `https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=...`；`serverchan` Server酱 Turbo: `https://sctapi.ftqq.com/{sendkey}.send` 或裸 SendKey；`feishu`: `https://open.feishu.cn/open-apis/bot/v2/hook/...`；`dingtalk`: `https://oapi.dingtalk.com/robot/send?...`），零硬编码密钥，实时发起真实 HTTP POST 推送并返回 `{ "ok": true, "channel": "...", "latencyMs": 142, "httpStatus": 200, "message": "..." }`！
- **`GET /api/v1/integrations/china-presets`**
  - 返回中国环境开箱即用精选目录：`{ "mcpPresets": [...], "llmProviders": [...] }`（含魔搭 ModelScope 托管 MCP 模板，以及 DeepSeek / 通义千问 Qwen / Moonshot Kimi / 智谱 GLM / 硅基流动 SiliconFlow / 本地 Ollama 的标准 OpenAI-Compatible `baseUrl` 与推荐模型名）。

### 8.5 文档秒变计划、Obsidian/思源知识库导出与中国法定节假日引擎（B9 窗口 19 & F11 窗口 20，零新表零重型依赖）
- **`GET /api/v1/calendar/china-holidays?year=2027`**（融合 `NateScarlet/holiday-cn` 开源数据范式）
  - 内置 2026–2027 国务院法定节假日与周末调休上班完整规则（元旦/春节/清明/五一/端午/中秋/国庆），支持可选在线刷新缓存（`refresh=false` 默认走毫秒级内存/内置表），返回 `{ "year": 2027, "source": "builtin_cn_2026_2027" | "holiday_cn_live", "days": [{ "date": "2027-01-01", "name": "元旦", "isOffDay": true }], "upcoming": [...] }`。
- **`POST /api/v1/vault/import-document`**（融合 Microsoft `MarkItDown` + `PageIndex` 范式，纯 Python 零外部包）
  - 请求体：`{ "filename": "毕业设计开题报告.docx", "contentBase64": "...", "rawText": "可选直传 Markdown/文本", "weeklyAvailableMinutes": 360, "createGoal": false, "saveFlashcardsGoalId": null }`
  - 行为：支持 `.docx`（标准库 `zipfile` + `xml.etree.ElementTree` 无损提取 `word/document.xml` 标题层级与段落，严格限制解压体积 ≤ 5MB 防 zip bomb）、`.md`、`.txt`；输出干净 Markdown + PageIndex 层级目录树 `outline[]` + 自动估算工时的分阶段计划草案 `stages[]` + 3–6 张 SM-2 闪卡草案；若 `createGoal=true` 则真实单事务落库为新目标并返回 `goalId`；若传入 `saveFlashcardsGoalId`（校验跨用户 404）则幂等写入 `review_cards`。
- **`GET /api/v1/vault/export/obsidian?goalId=&format=markdown|zip`**（本地优先 Obsidian / 思源笔记 + Mermaid 甘特图导出）
  - 校验登录与目标归属（跨用户 404；不传 `goalId` 时导出全部活跃目标）；
  - `format=markdown` 返回带标准 YAML Frontmatter、`[[双链]]`、阶段任务清单、个人 `SKILL.md` 方法卡与可渲染 `mermaid gantt` 甘特图的纯文本/JSON 预览与下载；
  - `format=zip` 使用标准库 `zipfile` 生成标准 Obsidian Vault 压缩包（含 `00-总览看板.md`、`01-目标路线/`、`02-个人方法卡/`、`03-每日复盘模板.md`），响应 `application/zip` 附件下载！
- **`POST /api/v1/vault/flomo/push`**（浮墨 Flomo 灵感卡片同步）
  - 请求体：`{ "webhookUrl": "https://flomoapp.com/iwh/...", "content": "...", "tags": ["#GoalRoute", "#复盘"] }` → 严格校验 `https://flomoapp.com/iwh/` 前缀白名单，真实 POST `{ "content": ... }` 到用户 Flomo 专属 API（零硬编码密钥），返回 `{ "ok", "latencyMs", "message" }`。
- **`GET /api/v1/vault/automation-blueprints`**
  - 返回可直接复制导入的一键自动化配置包（`openclawSkillMd`、`cherryStudioMcpJson`、`n8nWebhookJson`、`iosShortcutGuide`），自动拼入当前真实请求 Host/Origin。

### 8.4 全站 20 窗口终极并行分工（严格零重叠）
- **后端 9 窗口**：`1:b1-engine`（Mission Runner + P0-5 修复） · `2:b2-agent-memory`（`0015` 定时例行 + 统一周负荷 + Dream 修复） · `3:b3-wechat-telemetry`（`0016` 自由外部 MCP + PAT + 微信去黑话） · `7:b4-showcase-bench`（A/B 评测与语音解析升级） · `9:b5-integrations-export`（多目标 PAT `.ics` + `upcoming-schedule` + 全目标桑基） · `13:b6-research-dojo`（伴学图谱 + 双人播客 + 费曼抽查） · `15:b7-multi-agent-council`（4 专家圆桌对抗 + 共识转提案） · `17:b8-china-connectors`（B站 BV 拆计划 + 网页剪藏 + 力扣中国 + Gitee 码云 + Bark/企微/Server酱/飞书/钉钉真推送 + 国产预设） · `19:b9-vault-holidays`（`.docx/.md` MarkItDown 拖拽拆计划 + Obsidian/思源/Mermaid 导出 + 中国法定节假日调休引擎 + Flomo 同步 + 自动化蓝图）
- **前端 11 窗口**：`4:f1-shell-design`（4 空间主壳 + P0-2/4/7 修复 + 国产模型一键预设 + `⇧X` 玻璃盖） · `5:f2-glassbox`（沙盘/拓扑/红线 MUS/确认单联通） · `6:f3-agent-hub`（副驾窄栏修复 + 开放 MCP/PAT + 例行任务 + 记忆去黑话） · `8:f4-showcase-kit`（修复 CSRF 403 + `/showcase` 旗舰品牌头） · `10:f5-immersive-focus`（清零假数据 + 专注舱 + 真 `.ics` + **小红书高清战报海报 PNG 导出**） · `11:f6-brand-login`（专属 `GoalRouteLogo` + `LivingEnergyOrb` 呼吸光核 + 旗舰分栏登录页） · `12:f7-agent-home`（**空间 1 个人助手首页** + Mission Runner 实时轨迹） · `14:f8-knowledge-studio`（**NotebookLM 伴学图谱 + 双人中文语音播客播放器 + 费曼测验**） · `16:f9-council-theater`（**4 专家圆桌辩论剧场 + 立场雷达 + 共识转提案**） · `18:f10-china-hub`（**B站网课导入 + 网页剪藏 + 5 通道手机真推送 + 力扣中国 + Gitee 码云 + 魔搭 MCP 商店**） · `20:f11-vault-craft`（**21st.dev/MagicUI 精雕动效原语层 `components/craft/` + `.docx/.md` 拖拽变计划 + Obsidian/思源/Mermaid 一键打包 + Flomo + 中国节假日调休提示卡 + 自动化配置包**）
- **全局前端视觉与文案红线（全部 10 个前端窗口无条件遵守）**：
  1. 零 AI 模板味：禁止全大写拉宽英文字眉（如 `AI COPILOT`）、禁止 Emoji 当界面图标（统一 16px 1.5px 线宽单色 Lucide）、禁止三层套娃圆角边框、禁止荧光青塑料按钮。
  2. 正常视图 100% 说人话：禁止出现 `provider=mock`、`CAS`、`ULID`、`Confirm Apply`、`离线高保真模拟器`、`Alabaster/Obsidian` 等研发黑话（底层技术指标统一藏入 `⇧X` X-Ray 玻璃透视层）。
  3. 全站写请求（`POST/PUT/PATCH/DELETE`）必须携带 `credentials: 'include'` 与 `X-XSRF-TOKEN`（从 `document.cookie` 提取 `gr_csrf`），变更成功后派发 `window.dispatchEvent(new CustomEvent('goalroute:data-mutated'))` 触发全站实时刷新。
  4. 严格遵循双主题语义令牌（暗夜 **Midnight Atelier** `#0B0D12 -> #0F1219 -> #141822 -> #1C2130` + 琥珀暖金 `#F5A623` + AI 靛蓝 `#818CF8` + 次级字 `#8E99AD`；浅色 **Editorial Warm Ivory** `#FAF8F5 -> #F3EFE9 -> #FFFFFF` + 焦糖陶土红 `#A83D1B` + 深靛蓝 `#4338CA` + 次级字 `#66625B`），全面封杀 `<= 12px` 中文字符（所有汉字标签/徽章/日期硬底线 `13px`，正文 `14.5–15px` 行高 `1.65`，页标题统一 `28px`），确保全站所有文字 WCAG 对比度 `>= 4.5:1`，所有数字使用 `tabular-nums`，彻底清零 `--fs-*`/`--gb-*`/`--m3-*` 风格割裂与 `演示 · ` / `sv-6` / `【模拟回复】` 研发黑话。

---

## 9. 终极 12 重装马拉松窗口分工（5 后端 + 7 前端，严格零重叠）

| 窗口 | 工作树 / 分支 | 独占范围（零文件冲突） | 专属预览端口 |
| --- | --- | --- | --- |
| **1** | `b1-engine` (`feat/be-b1-engine`) | `services/agent_missions.py`、`routes/missions.py`、`services/{chat,planning,goal_draft}.py`、`scheduling/pareto_sim.py`、`routes/simulation.py`、`services/benchmark_lab.py`、`routes/benchmark.py`、`routes/demo.py`（去除 `演示 · ` 前缀）、`tests/test_b1_*.py`、`tests/test_b4_*.py` | — |
| **2** | `b2-agent-memory` (`feat/be-b2-agent-memory`) | `models/agent_routines.py`、`alembic/versions/0015_agent_routines.py`、`services/agent_routines.py`、`routes/routines.py`、`services/dream_consolidator.py`、`routes/calendar_global.py`、`services/connectors_export.py`、`routes/connectors_export.py`、`tests/test_b2_*.py`、`tests/test_b5_*.py` | — |
| **3** | `b3-wechat-telemetry` (`feat/be-b3-wechat-telemetry`) | `models/open_ecosystem.py`、`alembic/versions/0016_open_mcp_and_tokens.py`、`services/integrations/{open_mcp,pat_tokens}.py`、`routes/{open_mcp,mcp_a2a,wechat}.py`、`services/channels/adapters/wechat_simulator.py`、`tests/test_b3_*.py` | — |
| **4** | `f1-shell-design` (`feat/fe-f1-shell-design`) | `index.css`、`theme.tsx`、`shared/**`、`components/ui/**`、`features/{workspace,calendar,execution,goals,learning,settings}/**` | `:5174` |
| **5** | `f2-glassbox` (`feat/fe-f2-glassbox`) | **仅限** `frontend/src/features/glassbox/**` | `:5175` |
| **6** | `f3-agent-hub` (`feat/fe-f3-copilot-agent-hub`) | **仅限** `frontend/src/features/assistant/**` 与 `frontend/src/features/agent-hub/**` | `:5176` |
| **7** | `b6-research-dojo` (`feat/be-b6-knowledge-dojo`) | `services/knowledge_dojo.py`、`routes/knowledge_dojo.py`、`services/advisory_council.py`、`routes/advisory_council.py`、`tests/test_b6_*.py`、`tests/test_b7_*.py` | — |
| **8** | `f4-showcase-kit` (`feat/fe-f4-showcase-kit`) | **仅限** `frontend/src/components/brand/**`、`frontend/src/components/craft/**`、`frontend/src/features/auth/**`、`frontend/src/features/showcase/**` | `:5177` |
| **9** | `b8-china-connectors` (`feat/be-b8-china-connectors`) | `services/china_connectors.py`、`routes/china_connectors.py`、`services/china_holidays.py`、`services/doc_vault.py`、`routes/vault_holidays.py`、`tests/test_b8_*.py`、`tests/test_b9_*.py` | — |
| **10** | `f5-immersive-focus` (`feat/fe-f5-immersive-focus`) | **仅限** `frontend/src/features/focus-station/**`、`frontend/src/features/china-connectors/**`、`frontend/src/features/doc-vault/**` | `:5178` |
| **11** | `f7-agent-home` (`feat/fe-f7-agent-home`) | **仅限** `frontend/src/features/agent-home/**` 与 `frontend/src/features/council-theater/**` | `:5179` |
| **12** | `f8-knowledge-studio` (`feat/fe-f8-knowledge-studio`) | **仅限** `frontend/src/features/knowledge-studio/**` | `:5180` |
