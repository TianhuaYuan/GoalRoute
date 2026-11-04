# 05 规划轨迹（R5）详细设计

> 状态：**设计正文 v0.1（2026-11-04）；实现与验证随本 PR 的回填证据**。
> 依据：`docs/design/03-agent-runtime.md`（有界请求、租约、单事务保存）、`docs/ai/DECISIONS.md` D-2026-11-04-41（R5 授权）、Contract v0.1 §3.2/§5。
> 范围：记录**规划流水线**的可观察步骤（读取快照、选择 provider、调用、结构校验、差异评估、落库），提供只读查询接口。**不记录模型思维链、提示词全文、密钥或原始模型输出**。

## 1. 目的与非目标

| 项 | 内容 |
| --- | --- |
| 目的 | 让用户与答辩评审能看到「这次方案是怎么来的」，包括耗时、使用的 provider、失败回退原因；结论可引用进论文。 |
| 非目标 | 不伪造模型推理；不记录 `SYSTEM_PROMPT`、用户原文以外的私密内容；不做流式推送；不做跨目标聚合分析。 |
| 事实来源 | `planning_traces` 为**只追加**观测记录，不参与业务判定；生成/确认的正确性仍由 `planning_attempts`、`proposals`、`goal_audits` 决定。 |

## 2. 数据模型

表 `planning_traces`：

| 列 | 类型 | 约束 | 说明 |
| --- | --- | --- | --- |
| `id` / `public_id` | BIGINT / String(32) | PK / unique | 内部键与 ULID 公共 ID（不出现在接口中） |
| `user_id` | BIGINT | FK `users.id` | 归属校验用 |
| `goal_id` | BIGINT | FK `goals.id` | 归属校验用 |
| `attempt_id` | BIGINT | FK `planning_attempts.id` ON DELETE CASCADE | 一次生成尝试的唯一父级 |
| `sequence` | Integer | ≥1 | 步骤顺序；与 `attempt_id` 联合唯一 |
| `step` | Text | 长度 ≤ 32 | 见 §3 步骤集合 |
| `status` | Text | `OK` / `FALLBACK` / `FAILED` | 单步结果 |
| `provider` | Text | nullable，长度 ≤ 32 | `mock` / `deterministic` / `openai`；无 provider 的步骤为空 |
| `duration_ms` | Integer | ≥0 | 该步骤耗时（毫秒，进程内计时） |
| `detail` | JSONB | nullable | 只放计数、原因码、标签等结构化摘要 |
| `created_at` | timestamptz | 默认 `now()` | 落库时间 |

索引：`ix_planning_traces_attempt_id`、`uq_planning_traces_attempt_id_sequence`。

## 3. 步骤集合

| step | 何时记录 | `detail` 允许字段 |
| --- | --- | --- |
| `SNAPSHOT` | 读取目标与现有阶段/任务后 | `stageCount`、`taskCount`、`revision` |
| `PROVIDER_SELECT` | 解析配置并构造 provider | `configured`；失败时的 `reason` |
| `PROVIDER_PLAN` | provider 返回原始命令或抛错 | `commandCount`；失败/回退时的 `reason` |
| `VALIDATE_COMMANDS` | 结构校验通过或失败 | `commandCount`；失败时的 `reason` |
| `EVALUATE_DIFFS` | 业务校验与差异生成 | `diffCount`；失败时的 `reason` |
| `PERSIST_PROPOSAL` | 方案与尝试终态落库 | `proposalId`、`attemptStatus` |

- `status=FALLBACK` 只出现在 `PROVIDER_*` 步骤，表示已切换到确定性规划器；原因为 `ProviderError` 文本或错误码。
- `status=FAILED` 的步骤之后不得出现 `PERSIST_PROPOSAL` 的成功记录。
- `provider=mock` 时响应 `mock=true`，前端必须显示“演示数据/模拟 provider”。

## 4. 读写路径

- 写：仅在 `POST /goals/{goalId}/planning-attempts` 内，由服务端追加；用户不可写、不可改、不可删。
- 读：`GET /goals/{goalId}/planning-attempts/{attemptId}/trace`，只读，按 `sequence` 升序。
- 权限：与现有尝试接口一致，按 `user_id` 校验目标归属；跨账号一律 `404 RESOURCE_NOT_FOUND`。
- 幂等：同一 `clientRequestId` 重放不新增轨迹行（重放直接返回既有尝试，不再生成）。

## 5. 一致性与失败处理

1. 轨迹在**方案落库之后**以独立事务追加；轨迹写入失败只记日志，不影响已成功的生成结果（轨迹是可观测性，不是业务前置条件）。
2. 轨迹行只追加，不更新；`attempt_id` 随尝试级联删除（本地开发清理演示数据时一并清理）。
3. 生成失败（`MODEL_OUTPUT_INVALID` 等）也追加已发生的步骤，便于定位回退原因；此时无 `PERSIST_PROPOSAL` 成功行。
4. 重启/丢缓存不影响轨迹（落 PostgreSQL）；不依赖 Redis。

## 6. 接口形状（示例）

```json
{
  "attemptId": "01J...",
  "goalId": "01J...",
  "status": "PENDING_REVIEW",
  "provider": "mock",
  "mock": true,
  "fallbackReason": null,
  "startedAt": "2026-11-04T07:00:00Z",
  "finishedAt": "2026-11-04T07:00:01Z",
  "steps": [
    {"sequence": 1, "step": "SNAPSHOT", "status": "OK", "provider": null, "durationMs": 1, "detail": {"stageCount": 0, "taskCount": 0, "revision": 1}, "recordedAt": "..."},
    {"sequence": 2, "step": "PROVIDER_SELECT", "status": "OK", "provider": "mock", "durationMs": 0, "detail": {"configured": "mock"}, "recordedAt": "..."},
    {"sequence": 3, "step": "PROVIDER_PLAN", "status": "OK", "provider": "mock", "durationMs": 3, "detail": {"commandCount": 5}, "recordedAt": "..."},
    {"sequence": 4, "step": "VALIDATE_COMMANDS", "status": "OK", "provider": "mock", "durationMs": 1, "detail": {"commandCount": 5}, "recordedAt": "..."},
    {"sequence": 5, "step": "EVALUATE_DIFFS", "status": "OK", "provider": "mock", "durationMs": 1, "detail": {"diffCount": 5}, "recordedAt": "..."},
    {"sequence": 6, "step": "PERSIST_PROPOSAL", "status": "OK", "provider": "mock", "durationMs": 1, "detail": {"proposalId": "01J...", "attemptStatus": "PENDING_REVIEW"}, "recordedAt": "..."}
  ]
}
```

## 7. 明确不做

- 不新增公共错误码；查询失败沿用 `404 RESOURCE_NOT_FOUND`。
- 不记录模型原始输出或提示词，避免泄露密钥相邻信息与不可审计的推理文本。
- 不做轨迹的编辑、删除、导出接口；导出交给后续对象存储线。
