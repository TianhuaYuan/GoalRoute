# 规划器评测报告（2026-11-04，Mock 基线）

> 口径：**本报告只有 mock / 确定性 planner 的结果**，不得表述为真实大模型效果。
> 脚本：[`backend/scripts/evaluate_planner.py`](../../backend/scripts/evaluate_planner.py)
> 评测集：[`backend/tests/evals/plan_cases.json`](../../backend/tests/evals/plan_cases.json)（3 个用例）
> 指标口径：[`docs/thesis/04-evaluation.md`](../thesis/04-evaluation.md)

## 1. 指标定义

| 指标 | 定义 | 取数方式 |
| --- | --- | --- |
| 结构合法率 | 生成结果再次通过 `validate_command_shape` 的用例占比 | 脚本对 `generate_plan` 输出再校验 |
| 回退率 | provider 标签以 `deterministic(fallback=…)` 开头的用例占比 | `generate_plan` 第三个返回值 |
| 最少新建任务数达标 | `CREATE` 命令数 ≥ 用例 `expect.minCreateTasks` | 用例断言同源 |
| 端到端生成耗时 | `generate_plan` 墙钟耗时（进程内、无数据库往返） | `time.perf_counter()` |

## 2. 复跑命令与真实输出

```text
$ docker compose exec -T backend python scripts/evaluate_planner.py
{
  "generatedAt": "2026-11-03T18:32:25Z",
  "modelProvider": "mock(default)",
  "providerLabels": [
    "mock"
  ],
  "cases": 3,
  "casesPassingMinCreateTasks": 3,
  "structuralValidRate": 1.0,
  "fallbackCount": 0,
  "fallbackRate": 0.0,
  "avgDurationMs": 0.09,
  "maxDurationMs": 0.18,
  "note": "Mock/deterministic run unless providerLabels contains a real model name.",
  "results": [
    {
      "case": "empty-goal-with-deadline",
      "providerLabel": "mock",
      "shapeValid": true,
      "commands": 4,
      "creates": 4,
      "minCreateTasks": 3,
      "meetsMinCreateTasks": true,
      "diffs": 4,
      "durationMs": 0.18
    },
    {
      "case": "existing-plan-is-kept-once",
      "providerLabel": "mock",
      "shapeValid": true,
      "commands": 5,
      "creates": 3,
      "minCreateTasks": 3,
      "meetsMinCreateTasks": true,
      "diffs": 5,
      "durationMs": 0.06
    },
    {
      "case": "no-deadline-goal",
      "providerLabel": "mock",
      "shapeValid": true,
      "commands": 4,
      "creates": 4,
      "minCreateTasks": 3,
      "meetsMinCreateTasks": true,
      "diffs": 4,
      "durationMs": 0.04
    }
  ]
}
```

## 3. 解读与边界

- 3/3 用例结构合法、3/3 满足最少新建任务数、0 回退；耗时亚毫秒级，因为 mock/deterministic 是纯函数。
- `modelProvider` 为 `mock(default)` 表示容器未设置 `MODEL_PROVIDER`，`build_provider` 回退到 `MockProvider`；报告里没有任何「真实模型质量」结论。
- 接真实 provider 时：在 `.env` 设 `MODEL_PROVIDER=openai` 与 `MODEL_API_KEY`/`MODEL_BASE_URL`/`MODEL_NAME`，重跑同一脚本，`providerLabels` 会变成真实模型名，回退率才会变得有信息量。
- 确认成功率（confirm 落库成功比例）不在本报告内：它需要数据库与真实 HTTP 链路，见 `docs/demo/end-to-end-demo.md` 与 `docs/testing/evidence/2026-11-03-gates/README.md`。

## 4. 明确未做

| 项 | 状态 | 原因 |
| --- | --- | --- |
| 真实模型 vs mock 对比 | 2026-11-04 未做；2026-11-13 已补真实端点采样（15/15、30/30、88/100） | 采样非确定性，仅作可行性/分布证据，见 `docs/testing/evidence/2026-11-13/real-provider/` |
| 更大评测集与消融实验 | 未做 | 当前评测集仅 3 例，样本量不足以支撑统计结论 |
| 语义质量人工评分 | 未做 | 需要人工评审量表，未定义评分规范 |
