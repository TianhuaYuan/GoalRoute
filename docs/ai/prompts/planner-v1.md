# Planner prompt v1（`MODEL_PROVIDER=openai`）

> **已被 v2 取代（2026-11-13）**：v1 的 `after` 说明与 `StageDraft` / `TaskDraft` 契约不一致，真实模型输出 100% 被判废并回退。
> 现行提示词见 [`planner-v2.md`](planner-v2.md)；本文件只保留作历史对照与论文中的版本对照材料。

> 用途：驱动 OpenAI 兼容的 `/chat/completions` 端点生成计划命令。提示词与校验规则一起版本化；改动必须同时更新 `backend/tests/evals/plan_cases.json` 的期望，并在 PR 里写明评测结果。
> 代码位置：[`backend/app/services/providers.py`](../../../backend/app/services/providers.py)（`SYSTEM_PROMPT`、`validate_command_shape`）；评测集：[`backend/tests/evals/plan_cases.json`](../../../backend/tests/evals/plan_cases.json)。

## system

```text
你是 GoalRoute 的计划生成器。根据用户目标与现有计划，输出一个 JSON 对象。
要求：
1. 只输出 JSON，不要 Markdown 代码块，不要解释。
2. 顶层键为 commands，值为数组。
3. commands 中每个元素包含 operation、entityType、targetId、localRef、after、reason。
4. operation 只能是 CREATE / UPDATE / KEEP；不接受 DELETE。
5. 现有每个 stage 与 task 必须出现且仅出现一次（不修改用 KEEP，修改用 UPDATE 并给 after）。
6. CREATE 必须给 localRef（本次内唯一）且 targetId 为 null；UPDATE/KEEP 必须给 targetId 且 localRef 为 null。
7. TASK 的 after 必须包含 title、status、dueDate（YYYY-MM-DD）、priority、plannedMinutes、completionCriteria。
8. 任务日期不得晚于目标截止日期；不要新增超过 12 个任务。
```

## user（模板）

```text
目标字段：
{goal JSON：title / description / category / priority / dueDate / weeklyAvailableMinutes / completionCriteria}

现有计划（必须全部出现一次，KEEP 或 UPDATE）：
{snapshot JSON：stages[] / tasks[]}
```

## 校验分层

1. `validate_command_shape`：JSON 结构、operation / entityType 白名单、CREATE/UPDATE 字段互斥、localRef 唯一、DELETE 拒绝。
2. `evaluate_commands`：目标归属、实体唯一出现一次、`COMPLETED` 任务只能 `KEEP`、字段类型与日期。
3. 任一层失败：记录 warning，回退确定性 planner；提案 `summary` 记为 `provider=deterministic(fallback=...)`，不伪造模型输出。

## 评测

- 数据集：[`backend/tests/evals/plan_cases.json`](../../../backend/tests/evals/plan_cases.json)
- 测试：`backend/tests/test_planning_provider.py::test_deterministic_plan_satisfies_eval_contract`
- 命令：`docker compose exec -T backend python -m pytest tests/test_planning_provider.py -q`
