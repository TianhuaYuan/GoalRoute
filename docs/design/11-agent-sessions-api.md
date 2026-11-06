# R12 会话资源：最小 API 约定

> 状态：本机开发环境实现（`D-2026-11-04-46`）。数据表由 `0006_agent_sessions` 建立，追加重放列由 `0007_agent_message_idempotency` 补充。
> 目标：给前端一个可创建、可列出、可读取消息流的稳定接口；**不做流式对话，不接模型调用**。

## 1. 会话是什么

`agent_sessions` 是一次「用户 ↔ 产品智能体」对话的容器：

- 归属：`agent_sessions.user_id`；任何跨账号访问一律 `404 RESOURCE_NOT_FOUND`。
- 与目标的关系：`goal_id` 可空。为空表示自由对话；绑定目标时只允许绑定**当前用户自己的**目标，否则 `404`。
- 与方案的关系：本版不建立会话→方案的写入关系。方案仍走 planning attempt / proposal 流程；助手消息只作为可读文本。
- 生命周期：创建即 `ACTIVE`；本版没有关闭端点，`CLOSED` 仅作为后续扩展的预留状态，服务端拒绝向 `CLOSED` 会话追加消息（`409 SESSION_CLOSED`）。
- 归属与权限：创建/追加需要登录态 + CSRF；读取需要登录态。会话列表按用户隔离，不返回他人数据。

## 2. 端点与契约

### `POST /api/v1/agent-sessions`

请求：

```json
{"goalId": null, "title": "自由对话"}
```

- `goalId` 可空；`title` 可空，长度 1–200。
- 成功：`201`，返回 `sessionId`、`goalId`、`title`、`status`、`startedAt`、`lastActivityAt`、`createdAt`。
- 与 `POST /goals` 一致，本端点不要求 `Idempotency-Key`（每次调用创建新会话）。

### `GET /api/v1/agent-sessions?limit=&offset=`

- `limit` 默认 20，范围 1–50；`offset` ≥ 0。
- 排序：`last_activity_at DESC, id DESC`。
- 返回 `{items, total, limit, offset}`；`total` 为当前用户会话总数。

### `GET /api/v1/agent-sessions/{sessionId}`

- 返回会话字段 + `messages`，按 `sequenceNo` 升序。
- 他人会话、不存在会话均为 `404 RESOURCE_NOT_FOUND`。

### `POST /api/v1/agent-sessions/{sessionId}/messages`

请求头：`Idempotency-Key: <UUID>`（必填）。

```json
{"role": "USER", "content": "帮我排这周"}
```

- `role` ∈ `USER` / `ASSISTANT` / `TOOL` / `SYSTEM`；`content` 长度 1–8000。
- `sequenceNo` 由服务端分配：在 `agent_sessions` 行锁内取 `max(sequence_no)+1`，写入 `agent_messages` 的 `(session_id, sequence_no)` 唯一约束。
- 响应 `201`：`{message, replayed: false}`。
- 幂等重放：同一 `Idempotency-Key` 且请求体指纹一致 → `200 {message, replayed: true}`，不新增行；同键不同体 → `409 IDEMPOTENCY_KEY_REUSED`。
- 缺键 / 非 UUID → `400 MISSING_IDEMPOTENCY_KEY` / `400 MALFORMED_REQUEST`。
- 会话已关闭 → `409 SESSION_CLOSED`；唯一冲突兜底 → `409 SEQUENCE_CONFLICT`（客户端可重试）。

> **智能体回复**：本版不调用模型。`ASSISTANT` / `TOOL` 消息由调用方以确定性桩文本写入同一端点（例如前端 mock 或后续 provider 适配层）。这样做避免在 R12 里另开一条模型调用路径。

## 3. 错误信封

沿用既有约定：

```json
{"error": {"code": "...", "message": "...", "requestId": "...", "details": ...}}
```

| HTTP | code | 触发 |
| --- | --- | --- |
| 400 | `MISSING_IDEMPOTENCY_KEY` | 追加消息缺少请求头 |
| 400 | `MALFORMED_REQUEST` | `Idempotency-Key` 不是 UUID |
| 404 | `RESOURCE_NOT_FOUND` | 会话/目标不存在或不属于当前用户 |
| 409 | `IDEMPOTENCY_KEY_REUSED` | 同键不同请求体 |
| 409 | `SESSION_CLOSED` | 向已关闭会话追加 |
| 409 | `SEQUENCE_CONFLICT` | 唯一序号冲突兜底 |
| 422 | `INVALID_REQUEST` | 标题超长、角色非法、正文为空/超长、多余字段 |

## 4. 测试证据

`backend/tests/api/test_agent_sessions.py` 覆盖：创建与列表隔离、详情消息顺序、跨账号 404（会话与 `goalId`）、201 字符标题 422、序号服务端自增与幂等重放/同键异体、数据库唯一约束兜底、关闭会话拒绝追加。

运行（Docker 内，scratch 库）：

```powershell
docker compose run --rm -T -e "DATABASE_URL=postgresql+psycopg://postgres:<pw>@db:5432/goalroute_main_check" \
  -v "<worktree>\backend:/app" backend sh -c "alembic upgrade head && python -m pytest tests/api/test_agent_sessions.py -q"
```

## 5. 非目标

- 不实现流式 SSE/WebSocket。
- 不实现会话删除/关闭端点。
- 不接受客户端写 `payload`、`attemptId`、`proposalId`、`sequenceNo`。
- 不做会话级检索或跨会话记忆。
