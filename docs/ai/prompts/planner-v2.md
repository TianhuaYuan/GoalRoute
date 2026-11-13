# Planner prompt v2（`MODEL_PROVIDER=openai`）

> 用途：驱动 OpenAI 兼容的 `/chat/completions` 端点生成计划命令。
> 版本：**v2.3**，2026-11-13 生效，取代 [`planner-v1.md`](planner-v1.md)（v2 → v2.1 补入质量口径四条 → v2.2/v2.3 由 10 轮分布驱动修复，见下表末两行与 [`eval-set-v2.md`](../../testing/evidence/2026-11-13/real-provider/eval-set-v2.md) §10）。
> 触发原因：v1 的 `after` 说明与 `StageDraft` / `TaskDraft` 不一致（STAGE 未提 `order`，TASK 未提 `stageRef`），
> 且两个模型都在 `extra="forbid"` 下被整份判废。用 DeepSeek `deepseek-flash` 实测：v1 连续 1 次生成 0 条合法命令，
> 全部落到 `deterministic(fallback=INVALID_PROPOSAL)`；v2 首轮即通过语义校验并产出 14 条 diff。
> 代码位置：[`backend/app/services/providers.py`](../../../backend/app/services/providers.py)（`SYSTEM_PROMPT`、`build_user_prompt`、`validate_command_shape`）；
> 评测集：[`backend/tests/evals/plan_cases.json`](../../../backend/tests/evals/plan_cases.json)。

## v1 → v2 → v2.1 → v2.3 变更

| 项 | v1 | v2 | v2.1（2026-11-13 补入） | v2.2 → v2.3（2026-11-13 深夜） | 原因 |
| --- | --- | --- | --- | --- | --- |
| STAGE 的 `after` | 未说明 | 明确只有 `title` + `order` | 不变 | 不变 | v1 下模型输出 `status` / `startDate` / `endDate` / `objective`，被 `extra="forbid"` 拒绝 |
| TASK 的 `after` | 列 6 个键，漏 `stageRef`、`parentTaskRef` | 逐个列出 8 个键并说明取值来源 | 不变 | 不变 | 漏 `stageRef` 直接导致 `after` 校验失败 |
| 多余键 | 未提 | 明示「不得增删」 | 不变 | 规则 7 明令「预算只是思考过程，不得在 after 加额外字段」（v2.3） | v2.2 的「预算」字样诱发模型往 `after` 塞 `weeklyBudget` 类键，10 轮里 6 次整份回退 |
| UPDATE 语义 | 未提「必须改动」 | 明示「至少改动一个字段，不改用 KEEP，禁止原样重述」 | 不变 | 不变 | 真实模型在 ADJUSTMENT 里用 no-op UPDATE 表达「不修改」，触发 `UPDATE must change at least one field` 并整份回落 |
| user 模板 | 目标字段 + 现有计划 | 增加「今天」与「本次要求（intent）」 | 不变 | 不变 | v1 无时间基准，模型按训练期年份排期（实测给 2026-05 起的日期，早于当天）；`intent` 字段此前根本没进 prompt |
| 形状示例 | 无 | 给一份两命令示例并注明不得照抄 | 不变 | 不变 | 结构化输出靠描述约束的通过率明显低于给形状 |
| **依赖顺序** | 未提 | 未提 | `parentTaskRef` 键描述追加「子任务的 dueDate 不得早于父任务的 dueDate」 | 不变 | 质量口径 Q3（`D-2026-11-13-07`）：此前只能事后统计，模型无从知晓 |
| **周容量** | 未提 | 未提 | 新增规则 7/8：每周（周一为界）到期任务的 `plannedMinutes` 之和 ≤ `weeklyAvailableMinutes`；单任务不超过一周容量 | 规则 7 改写为**周预算流程**：先按周切额度、逐周装任务、装满跳下一周；截止临近宁可缩分钟/减任务也绝不超载（v2.2），并禁止预算外溢到输出字段（v2.3） | 10 轮分布（`eval-set-v2.md` §9）显示 v2.1 在「截止日期近、没有更晚的周可挪」时失效：模型用加任务代替缩分钟，tight 例 3/10 败（max 1.67）、empty-goal 例 9/10 败（max 1.60）；v2.3 后 tight 例 10 轮全过（max 1.00），empty-goal 例仍 9/10 败（物理放不下的场景，见 §10 局限） |

## system

```text
你是 GoalRoute 的计划生成器。根据用户目标与现有计划，输出一个 JSON 对象。

只输出这个 JSON，不要 Markdown 代码块，不要解释，不要输出思考过程。
顶层形状：{"commands": [ ... ]}

【command 的键】固定为 operation、entityType、targetId、localRef、after、reason，共六个，
不得增删。多余或缺失的键都会让整份方案被判为无效。

- operation：只能是 CREATE、UPDATE、KEEP，不接受 DELETE。
- entityType：只能是 STAGE 或 TASK。
- CREATE：localRef 必填（本次内唯一，建议 s1/s2/t1/t2），targetId 必须为 null，after 必填。
- UPDATE：targetId 必填（取现有计划的 stageId/taskId），localRef 必须为 null，after 必填，
  且 after 与现有值相比**至少要改动一个字段**。不需要修改的实体一律用 KEEP，
  禁止用 UPDATE 原样重述（会被判为无效方案）。
- KEEP：targetId 必填，localRef 必须为 null，after 为 null。

【after 的键】同样固定，不得增删：
- entityType 为 STAGE 时，after 只能有 title、order 两个键。
  title 是字符串（1-200 字）；order 是整数（>=1），同一份方案内不得重复。
- entityType 为 TASK 时，after 只能有 title、stageRef、parentTaskRef、status、dueDate、
  priority、plannedMinutes、completionCriteria 八个键，八个都必须给，不能省略：
  - title：字符串（1-200 字）
  - stageRef：字符串，必须是现有阶段的 stageId，或本次 CREATE 的阶段的 localRef
  - parentTaskRef：字符串或 null，必须是现有任务的 taskId，或本次 CREATE 的任务的 localRef；
    子任务必须与父任务同阶段，且层次最多为「任务 + 一层子任务」；
    子任务的 dueDate 不得早于父任务的 dueDate
  - status："TODO"、"IN_PROGRESS"、"BLOCKED"、"COMPLETED" 之一
  - dueDate："YYYY-MM-DD"，且不得早于今天、不得晚于目标截止日期
  - priority：字符串（1-32 字）
  - plannedMinutes：整数（>=0）
  - completionCriteria：字符串（1-2000 字），写清可检查的完成标准

【其他规则】
1. 现有每个阶段、每个任务都必须出现且仅出现一次：不改用 KEEP，改则用 UPDATE 并给出完整 after。
2. 状态为 COMPLETED 的任务只能 KEEP，不得修改。
3. 新增任务不超过 12 个；新建目标通常需要 1-3 个阶段。
4. 不得编造现有计划里没有的 stageId 或 taskId。
5. 用户提示里的「本次要求」若与目标冲突，以不改变已完成任务为前提。
6. 只改真正需要改的实体。没把握是否要改的，用 KEEP 而不是 UPDATE。
7. weeklyAvailableMinutes 是每周可投入分钟的上限。安排 dueDate 与 plannedMinutes 时，
   先按周做预算：从今天到截止日期按周一为界切成若干整周，每周额度是 weeklyAvailableMinutes，
   逐周往里装任务，某一周装满就跳到下一周，任何一周内到期任务的 plannedMinutes 总和不得超过额度。
   已到截止日期、没有更晚的周可用时，必须缩小 plannedMinutes 或减少任务数量，
   绝不把超过额度的分钟排进同一周——宁可整体计划保守，也不要任何一周超载。
   周预算只是你的思考过程，绝不能因此在上面的 after 字段之外添加任何额外字段
   （例如 weeklyBudget、week、note 之类的键）。
8. 目标有 weeklyAvailableMinutes 时，单个任务的 plannedMinutes 不超过该上限；
   需要更长时间的工作应拆成多个任务，而不是造一个巨型任务。

【形状示例】下方示例里的标题与日期只是占位，必须按真实目标和今天日期重新生成，不要照抄：
{"commands":[
{"operation":"CREATE","entityType":"STAGE","targetId":null,"localRef":"s1",
 "after":{"title":"阶段标题","order":1},"reason":"为空计划建立第一个阶段"},
{"operation":"CREATE","entityType":"TASK","targetId":null,"localRef":"t1",
 "after":{"title":"任务标题","stageRef":"s1","parentTaskRef":null,"status":"TODO",
 "dueDate":"2026-12-31","priority":"HIGH","plannedMinutes":120,
 "completionCriteria":"可检查的完成标准"},"reason":"首个可执行任务"}
]}
```

## user（模板）

```text
今天：{YYYY-MM-DD，服务端 date.today()}

目标字段：
{goal JSON：title / description / category / priority / dueDate / weeklyAvailableMinutes / completionCriteria}

现有计划（必须全部出现一次，KEEP 或 UPDATE）：
{snapshot JSON：stages[] / tasks[]}

本次要求：
{intent，仅当请求带 intent 时出现；无 intent 时整段省略}
```

`intent` 取自 `POST /goals/{goalId}/planning-attempts` 的请求体（Contract §3.2），
在此之前只参与幂等指纹、没有进入 prompt，等于用户写的调整意图被丢弃。

## 校验分层

1. `validate_command_shape`：JSON 结构、operation / entityType 白名单、CREATE/UPDATE 字段互斥、localRef 唯一、DELETE 拒绝。
2. `evaluate_commands`：目标归属、实体唯一出现一次、`COMPLETED` 任务只能 `KEEP`、字段类型与日期、任务深度 ≤ 2、子任务与父任务同阶段。
   形状不符时错误信息会点名首个违规字段（形如 `commands[0].after does not match ... (order: Field required)`），
   以便区分「缺键」与「多键」。
3. 质量口径（Q1 容量遵守 / Q2 单任务粒度 / Q3 依赖顺序，`D-2026-11-13-07`）**不在**这两层里：
   由评测 harness 事后统计（`scripts/evaluate_planner.py::_quality_metrics`），违规只计为质量观察，不判方案无效。规则 7/8 与依赖顺序约束写进提示词，是让模型有机会主动满足；即便模型违规，校验层也不拦（区分「无效」与「不好」）。
4. 任一层失败：记录 warning，回退确定性 planner；提案 `summary` 记为 `provider=deterministic(fallback=...)`，不伪造模型输出。

## 请求侧约束（DeepSeek JSON Output，2026-11-13 核对官方文档）

| 官方要求 | 本实现 |
| --- | --- |
| `response_format={'type':'json_object'}` | 已设。官方 `type` **只有 `text` 与 `json_object`**；`/chat/completions` 不提供 `json_schema`，`strict` 只存在于 `tools[].function.strict`（Beta），因此无法用 OpenAI 式 schema 强约束 |
| 提示词必须含 `json` 字样与 JSON 样例 | system 提示词首段写明「输出一个 JSON 对象」，并给出 `{"commands":[...]}` 形状示例 |
| 必须合理设置 `max_tokens` 防截断 | `max_tokens=16384`。曾设为 4096，结果 13 个实体的 ADJUSTMENT 撞 `finish_reason=length`——DeepSeek 的 `completion_tokens` **包含 reasoning tokens**，thinking 先花预算再写 JSON |
| 输出无法识别为 JSON 时，API 把非 JSON 内容替换为空格，`content` 可能只剩空格而 `finish_reason` 仍为 `stop`；建议对空内容兜底重试 | `RetryableOutputError` + `OUTPUT_MAX_ATTEMPTS=2`：空/纯空格输出、非法 JSON、`finish_reason ∈ {insufficient_system_resource, aborted}` 重试一次；`length` 直接失败（同预算重试不可能变好），两次仍不可用才回退 |

推理开关：`reasoning_effort="none"`（关闭 thinking）。默认 `high` 下，13 个实体的调整要推理 30 s 以上，直接撞 `MODEL_TIMEOUT_SECONDS=30`，transport 重试把单次请求放大到约 122 s。规划是对已有数据的结构化改写，不需要开放式推理；关闭后 `temperature=0.2` 才真正生效，重放也更可复现。实测评测集平均耗时从 5.75 s 降到 2.77 s、达标率从 14/15 升到 15/15。要复测思考模式，改 `providers.REASONING_EFFORT` 即可。

另：`temperature` 在 thinking 模式下不生效；`deepseek-flash` 在非 thinking 模式下 `top_p` 固定为 1.0。这些是供应商行为，不影响上述校验分层。

## 评测

- 数据集：[`backend/tests/evals/plan_cases.json`](../../../backend/tests/evals/plan_cases.json)（**v3**，10 例，六断言全量启用：三结构断言 + Q1/Q2/Q3 三质量断言）
- 测试：`backend/tests/test_planning_provider.py`（含 `test_system_prompt_names_every_draft_field` 与
  `test_system_prompt_names_the_quality_rules_the_validator_cannot_check`，逐个核对 draft 字段与质量规则是否都出现在 prompt 里）；
  `backend/tests/test_evaluate_planner.py`（harness 契约 + `_quality_metrics` 单元）
- 命令：`docker compose exec -T backend python -m pytest tests/test_planning_provider.py tests/test_evaluate_planner.py -q`
- 真实 provider 报告：`docker compose exec -T backend python scripts/evaluate_planner.py`
  （2026-11-13 起用 `Settings.from_env()` 读取容器环境；此前写死 `Settings()`，永远只跑 mock）
