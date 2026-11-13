# 真实 provider 评测证据（DeepSeek `deepseek-flash`，2026-11-13）

> 口径：本目录是**可行性与语义护栏证据 + 质量口径 v1 的 10 轮分布**。评测集 v1 为 3 例、v2 为 10 例、v3 在全部用例上启用质量断言（见 [`eval-set-v2.md`](eval-set-v2.md) §9/§10）；v3 的 3 × 10 轮分布可支撑「9/10 用例容量规则稳定生效、1 类用例系统性超载」的分域结论，仍不外推到其他模型。
> 不含任何密钥。请求侧凭据只在容器进程内构造，历史命令与截图中均未出现。

## 1. 环境

| 项 | 值 |
| --- | --- |
| 日期 | 2026-11-13（Asia/Shanghai） |
| 供应商 / 端点 | DeepSeek，`MODEL_BASE_URL=https://api.deepseek.com`（不带 `/v1`） |
| 模型 | `deepseek-flash`（官方文档：由 DeepSeek-V4.1-Flash-1017 承载） |
| provider 选择 | `MODEL_PROVIDER=openai`，`describe_provider` → `effective=openai`、`fallback=false`、`networkEgress=true` |
| 运行位置 | `docker compose exec backend python scripts/evaluate_planner.py` |
| 代码版本 | 工作区 `GR-T-131`～`GR-T-138` 修复后起步；`GR-T-139`～`GR-T-141`（评测集 v2/质量口径 v1/提示词 v2.1）与 `GR-T-142`/`GR-T-143`（评测集 v3 断言全量 + 兜底容量感知 + 10 轮分布 + 提示词 v2.3）后续同日迭代。现行提示词 **v2.3** |
| 后端测试 | `pytest -q` → **201 passed**；`ruff` / `mypy` 0 错；覆盖率 2836 语句 / 169 missed / 94% |

## 2. 文件

| 文件 | 内容 |
| --- | --- |
| `eval-run1.json` … `eval-run5.json` | 3 例版评测集（v1）连续 5 次评测的原始 JSON 报告；**已被 v2 取代，仅作历史基线** |
| `eval-v2-run1.json` … `eval-v2-run3.json` | 10 例扩充评测集（v2，提示词 v2）3 轮原始 JSON 报告，口径见 `eval-set-v2.md` |
| `eval-v2.1-run1.json` … `eval-v2.1-run3.json` | 同一评测集在提示词 v2.1（补入容量/依赖顺序规则）+ 质量口径 v1 下的 3 轮报告，见 `eval-set-v2.md` §8 |
| `eval-v3-run1.json` … `eval-v3-run10.json` | 评测集 v3（全部用例启用 Q1/Q2/Q3 断言）+ 提示词 v2.1 的 **10 轮分布**（100 次真实调用），见 `eval-set-v2.md` §9 |
| `eval-v2.2-run1.json` … `eval-v2.2-run10.json` | 提示词 v2.2（周预算流程）10 轮：tight 修复但回退 6/100，见 `eval-set-v2.md` §10 |
| `eval-v2.3-run1.json` … `eval-v2.3-run10.json` | **现行提示词 v2.3** 10 轮（91/100 过、回退 1/100），见 `eval-set-v2.md` §10.1 |
| `eval-deterministic.json` | 确定性 planner 在同 10 例同断言下的对照（本地计算，无 API 调用），见 `eval-set-v2.md` §9.3 |
| `eval-set-v2.md` | v2 用例设计、v2.1 质量口径（§8）、v3 断言扩展与 10 轮分布（§9）、v2.2→v2.3 迭代与最终口径（§10） |
| `confirm-chain.md` | 真实方案走完「确认 → 原子写入 → 回读」的执行记录，含幂等重放与终态守卫；§6 是 ADJUSTMENT 连续四次失败的定位与修复 |
| `completed-task-guard.md` | 存在已完成任务时，真实模型调整方案的语义护栏（`COMPLETED_TASK_MUST_KEEP`）验证 |
| 本文件 | 聚合口径与结论边界 |

每个报告字段：`providerLabels`（实际产出该用例的 provider 标签）、`casesPassingMinCreateTasks`、`structuralValidRate`、`fallbackCount`、`avgDurationMs`、逐用例的 `creates` / `diffs` / `durationMs`。

## 3. 聚合结果（v1 评测集：5 轮 × 3 用例 = 15 次模型调用；已被 v2 取代，见 `eval-set-v2.md`）

| 指标 | 实测 |
| --- | --- |
| 由 `openai` 直接产出的调用 | **15 / 15** |
| 回落到确定性 planner（`deterministic(fallback=...)`） | **0 / 15** |
| 结构校验通过（`validate_command_shape`） | **15 / 15**（`structuralValidRate=1.0`） |
| 达到用例期望的最少新建任务数 | **15 / 15** |
| 单次生成耗时（`generate_plan` 全段，含网络） | 平均 **2.77 s**（各轮 2.51–2.97 s） |

逐轮：

| 轮次 | providerLabels | 达标 | 回落 | 平均耗时 |
| --- | --- | --- | --- | --- |
| run1 | `["openai"]` | 3/3 | 0 | 2510 ms |
| run2 | `["openai"]` | 3/3 | 0 | 2864 ms |
| run3 | `["openai"]` | 3/3 | 0 | 2766 ms |
| run4 | `["openai"]` | 3/3 | 0 | 2750 ms |
| run5 | `["openai"]` | 3/3 | 0 | 2971 ms |

### 与上一版配置的对照（同一评测集、同一模型）

| 配置 | 达标 | 回落 | 平均耗时 | 说明 |
| --- | --- | --- | --- | --- |
| `max_tokens=4096`，thinking 默认开（`reasoning_effort=high`） | 14/15 | 0/15 | 5.75 s | 曾出现 1 次「只新建 1 个任务」；ADJUSTMENT 场景会撞 `finish_reason=length` |
| `max_tokens=16384`，`reasoning_effort=none` | **15/15** | **0/15** | **2.77 s** | 本目录当前数据；ADJUSTMENT 从超时/截断变为 33 s 内完成 |

耗时下降约 52%、达标率上升，代价是关掉 thinking：对「把已有数据结构化改写」这类任务，thinking 主要消耗在重复确认约束上，未见质量收益。**若后续发现计划质量不足，`providers.REASONING_EFFORT` 可改回 `"low"`/`"high"` 复测**。

## 4. 修复前后的对照（同一目标、同一模型）

| 阶段 | 结果 |
| --- | --- |
| prompt v1（`after` 未说明 STAGE 形状、TASK 漏 `stageRef`，且无「今天」与形状示例） | `POST /planning-attempts` 返回 `201`，但 `summary=deterministic(fallback=INVALID_PROPOSAL)`、15 条命令全部被 `extra="forbid"` 判废、`GET .../trace` 的 `steps` 为空 |
| prompt v2（逐字段对齐 `StageDraft`/`TaskDraft` + 今天 + intent + 形状示例） | `summary=Planner output via provider=openai.`、`diffs=14`、trace 六步齐全且 `provider="openai"` |
| v2 + 容错解析 + JSON Output 约束（`max_tokens`、空输出重试一次） | 15 次调用 0 回落（本目录数据）。修复前的对照样本：约 9 次调用中出现 1 次 `provider output is not valid JSON` 回落 |
| v2 + 关闭 thinking + UPDATE 应用修复 | 15/15 达标、0 回落、平均 2.77 s；ADJUSTMENT 场景（19 实体、22 条命令）可生成并成功应用（见 `confirm-chain.md` §6） |

## 5. JSON Output 的官方约束（实现依据）

来自 DeepSeek 官方文档（2026-11-13 读取）：

1. `response_format` 的 `type` 只有 `text` 与 `json_object` 两个取值；**`/chat/completions` 不提供 `json_schema`**，`strict` 只存在于工具调用（`tools[].function.strict`，Beta）。因此本项目无法用 OpenAI 式 schema 强约束，只能走 `json_object` + 服务端二次校验。
2. 使用 JSON Output 时，system 或 user 提示词**必须含 `json` 字样并给出 JSON 样例**；v1 提示词两者都不满足，v2 已补。
3. 必须合理设置 `max_tokens`，否则 `finish_reason=length` 会截断出非法 JSON。实现取 `providers.OUTPUT_MAX_TOKENS=16384`：4096 时 ADJUSTMENT 场景（既有计划 + 22 条命令）曾撞 `length`，根因是 thinking 模式下 `completion_tokens` **包含** `reasoning_tokens`，实测单次 completion 正文仅约 700–1050 tokens，被推理占满的是预算而不是正文。
4. 输出无法识别为 JSON 时，API 会把非 JSON 内容替换为空格，`content` 可能只剩空格而 `finish_reason` 仍是 `stop`。官方建议对空 `content` 兜底（如重试）。实现据此分两类：**空内容 / 非法 JSON / `finish_reason ∈ {insufficient_system_resource, aborted}` 重试一次**（`OUTPUT_MAX_ATTEMPTS=2`）；**`finish_reason=length` 不重试、直接失败**并报 `provider output exceeded max_tokens=…`——截断是预算问题，重试只会再花一次同样的钱。两次仍不可用才回退确定性 planner。

## 6. 复现

```bash
docker compose exec -T backend python scripts/evaluate_planner.py
docker compose exec -T backend python scripts/evaluate_planner.py --out /app/eval.json
docker compose exec -T backend python -m pytest tests/test_planning_provider.py -q
```

## 7. 结论边界

- **可以**据此声明：真实 provider 配置可用、端到端链路打通、输出结构稳定、回退机制可观测（trace 六步 + `fallbackReason`）；真实模型产出的方案能走完确认写入（`confirm-chain.md`）；存在已完成任务时语义护栏在真实输出上生效、既不漏放也不误杀（`completed-task-guard.md`）；质量口径 v1 的 10 轮分布（§9/§10）显示 Q2/Q3 三版共 300 次调用零违规、9/10 用例的容量断言 10 轮全过、tight 例由 v2.2/v2.3 的周预算流程修复（3 败 → 0 败）。
- **不可**据此声明：容量遵守是普遍能力——`empty-goal-with-deadline`（截止日期 × 目标体量冲突）在三个提示词版本下均 7–9 / 10 败（maxRatio 最高 1.60）；把 Q1 升级为校验拒绝是行为改变，需用户批准，未做。
- **不可**据此声明「模型从不违规」：护栏只在 1 个目标、1 轮 ADJUSTMENT 上被观察到尊重，样本量为 1。
- **不可**把某一次的计划规模当常量：同 prompt 同模型的两个新目标分别产出 6 个与 10 个任务（`temperature=0.2` 下的采样差异），正文只能写「一次实测为 N」。
- **不可**外推到其他模型/温度：全部数据来自 `deepseek-flash`、`temperature=0.2`、`reasoning_effort=none` 单一配置。
