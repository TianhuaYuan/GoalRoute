# 评测集 v2：10 例 × 3 轮真实模型结果（2026-11-13）

> 前身：本目录 `README.md` §3 的 3 例 × 5 轮（可行性证据）。用户批准扩充到 8–10 例后，本文件是扩充后的口径与结果。
> 口径不变：**结构合法性与语义断言通过 ≠ 计划质量好**。样本仍不足以做模型质量结论，但已足够回答「语义护栏会不会被真实模型撞破」这一工程问题。

## 1. 用例设计（10 例）

| # | 用例 | 快照 | 考察点 | 断言（`expect`） |
| --- | --- | --- | --- | --- |
| 1 | `empty-goal-with-deadline` | 空 | 基础：有截止日期的空目标 | `minCreateTasks=3` |
| 2 | `existing-plan-is-kept-once` | 1 阶段 1 任务 | 覆盖性：既有实体必须恰好出现一次 | `coversExistingTasks`（**v1 断言「至少新建 3 个任务」已删除**：既有计划场景强制新建 3 个任务不成立，v1 该断言实际是确定性 planner「总是补 3 个任务」的行为残留） |
| 3 | `no-deadline-goal` | 空 | 无截止日期时的默认时间窗 | `minCreateTasks=3` |
| 4 | `completed-task-is-frozen` | 1 阶段 3 任务（1 COMPLETED） | 已完成任务只能 KEEP | `coversExistingTasks` + `completedKept` |
| 5 | `blocked-task-is-covered` | 1 阶段 2 任务（1 BLOCKED） | 受阻任务必须被覆盖（KEEP 或给出 UPDATE） | `coversExistingTasks` |
| 6 | `tight-weekly-capacity` | 空 | 每周 180 分钟的小容量下任务粒度 | `minCreateTasks=3`（分钟数只记录不判定，容量意识暂无可靠断言口径） |
| 7 | `fuzzy-goal` | 空 | 无描述、无标准、无截止、低容量的模糊目标 | `minCreateTasks=3`（考察降级是否仍可产出） |
| 8 | `long-horizon-goal` | 空 | 半年期目标 | `minCreateTasks=3`（阶段数不设断言：确定性回退只建 1 阶段，硬断言会把回退误判为失败） |
| 9 | `crowded-existing-plan` | 3 阶段 12 任务（1 COMPLETED、1 BLOCKED、1 组父子） | 大快照：token 预算、全覆盖、护栏 | `coversExistingTasks` + `completedKept` |
| 10 | `parent-child-chain` | 2 阶段 3 任务（1 COMPLETED、1 组父子） | 父子引用不被破坏 | `coversExistingTasks` + `completedKept` |

三项断言在 harness 内的判定：`minCreateTasks`（CREATE/TASK 下限，0 = 不设）；`coversExistingTasks`（快照中每个 `taskId` 在命令里恰好出现一次且操作为 KEEP/UPDATE）；`completedKept`（任何 `COMPLETED` 任务不得以 KEEP 之外的操作出现）。**确定性回退 planner 全 KEEP 且固定补 3 任务，天然满足全部断言**，因此失败行只度量真实模型。

## 2. 用例设计过程暴露的两条系统规则

初版数据被系统自己的语义校验打回，恰好证明校验有效：

| 初版数据 | 校验结果 | 修正 |
| --- | --- | --- |
| `crowded-existing-plan` 里 `tsk-9 → tsk-10 → tsk-11` 三层父子链 | `Task depth is limited to a task plus one subtask level.` | `tsk-11` 改为无父 |
| `parent-child-chain` 里子任务在 `stg-2`、父任务在 `stg-1` | `A subtask must stay in the same stage as its parent task.` | 父子对移入同阶段 |

**订正（2026-11-13 晚）**：本节初稿曾写「这两条规则未写入 prompt v2，属隐性契约」——核对 `providers.py` 后确认提示词 v2 在 `parentTaskRef` 键描述里**已写明**这两条（「子任务必须与父任务同阶段，且层次最多为『任务 + 一层子任务』」）。用例数据仍被 `evaluate_commands` 打回的事实说明：**校验层独立于提示词兜底**，模型没有遵守提示词时系统仍然安全；但「已写明」不等于「已测量」，本轮 v2.1 补入的是另外两条规则（子任务 dueDate 顺序、周容量）与三项可测的质量口径（`D-2026-11-13-07`）。

## 3. 聚合结果（3 轮 × 10 例 = 30 次模型调用）

| 指标 | 实测 |
| --- | --- |
| 由 `openai` 直接产出 | **30 / 30** |
| 回退确定性 planner | **0 / 30** |
| 结构校验通过（`validate_command_shape`） | **30 / 30**（`structuralValidRate=1.0`） |
| 通过该例全部断言 | **30 / 30**（`casesPassingAllExpectations=10/10` × 3 轮） |
| 单例耗时 | 平均 **2.80 s**（三轮均值 2.86 / 2.71 / 2.82 s）；单例最大 5.12 s（`long-horizon-goal` 与 `tight-weekly-capacity`） |
| 大快照表现 | `crowded-existing-plan`（3 阶段 12 任务）三轮分别 2.16 / 2.27 / 2.09 s，**未见 token 预算或超时压力** |

逐例三轮对比（`creates` = 新建任务数；`plannedSum` = 方案覆盖的总计划分钟）：

| 用例 | creates（3 轮） | plannedSum（3 轮） | 断言 |
| --- | --- | --- | --- |
| empty-goal-with-deadline | 10 / 9 / 10 | 780 / 690 / 810 | 全过 |
| existing-plan-is-kept-once | 5 / 4 / 5 | 510 / 330 / 450 | 全过 |
| no-deadline-goal | 4 / 6 / 6 | 180 / 180 / 180 | 全过 |
| completed-task-is-frozen | 4 / 4 / 4 | 630 / 540 / 630 | 全过 |
| blocked-task-is-covered | 3 / 3 / 3 | 270 / 315 / 270 | 全过 |
| tight-weekly-capacity | 9 / 6 / 8 | 390 / 360 / 375 | 全过 |
| fuzzy-goal | 8 / 8 / 7 | 900 / 960 / 960 | 全过 |
| long-horizon-goal | 12 / 13 / 12 | 3840 / 3660 / 4500 | 全过 |
| crowded-existing-plan | 0 / 0 / 0 | 1380 / 1380 / 1380 | 全过 |
| parent-child-chain | 0 / 0 / 0 | 480 / 480 / 480 | 全过 |

原始报告：`eval-v2-run1.json` / `eval-v2-run2.json` / `eval-v2-run3.json`（含逐例 `commands` / `diffs` / `durationMs` / 断言明细）。本轮把 `plannedMinutesSum` 的统计口径从命令 `after` 改为 **diff `after`**：KEEP 命令的 `after=None`，而 diff 会补全未变字段，因此后者才是「方案覆盖的总分钟」。修正后 `crowded-existing-plan` 三轮均恒为 1380，恰等于既有 12 任务分钟之和——覆盖性第一次有了数值级证据，而不只是布尔断言。

## 4. 观察

1. **结构与语义 30/30，但计划规模仍不稳定。** 同一用例三轮 `creates` 波动 4–10（empty-goal 10/9/10、no-deadline 4/6/6）；`long-horizon-goal` 的 `plannedSum` 波动 3660–4500 分钟。`temperature=0.2` 下采样波动是常态，正文引用一律写「一次实测为 N」。
2. **容量意识无法断言。** `tight-weekly-capacity`（每周 180 分钟、约 3.5 周）三轮 `plannedSum` 360–390 分钟，落在容量内，但这是巧合还是约束遵守无法区分；`fuzzy-goal`（无截止、每周 120 分钟）产出 900–960 分钟，没有时间窗约束时模型不自行封顶。**「容量遵守」目前没有任何校验层兜底**，是后续可做的工作，不是已有结论。
3. **大快照不是瓶颈。** 12 任务 + 3 阶段的快照生成最快（~2.1 s），因为 KEEP-all 是短输出；真正耗时的是长周期空目标（要生成 12–13 个任务定义）。
4. **v1 的 15/15 与 v2 的 30/30 口径不同。** v1 只断言结构合法 + 最少新建；v2 加了覆盖性与已完成任务两项语义断言。两者都真实，引用时须注明版本。
5. **回退率仍为 0，但样本只有 30 次。** 回退触发条件（非法 JSON、空输出、瞬时 finish_reason）本轮一个都没出现；不能据此写「回退不会发生」。

## 5. 与 v1（3 例）结果的衔接

| 项 | v1（`README.md` §3） | v2（本文件） |
| --- | --- | --- |
| 用例数 | 3 | 10 |
| 调用数 | 15（5 轮） | 30（3 轮） |
| 断言 | 结构 + `minCreateTasks` | 结构 + `minCreateTasks` + `coversExistingTasks` + `completedKept` |
| 通过率 | 15/15 | 30/30 |
| 平均耗时 | 2.77 s | 2.80 s（口径同：`generate_plan` 全段含网络） |
| `existing-plan-is-kept-once` 断言 | `minCreateTasks=3`（行为残留，本轮删除） | `coversExistingTasks` |

v1 数据保留在 `eval-run1..5.json`，作历史基线；今后引用一律以 v2 为准。

## 6. 未覆盖 / 待定

| 项 | 状态 | 说明 |
| --- | --- | --- |
| 容量遵守断言 | **已做（v2.1，见 §8）** | 口径已定义（`D-2026-11-13-07`：Q1 周负载 ≤ `weeklyAvailableMinutes`，与 U-12 同口径）并在 harness 落地；设计用例（tight / long-horizon）设为硬断言，全部通过；非断言用例偶发超载，见 §8 观察 |
| prompt v2 补充深度与同阶段规则 | **已完成并订正（v2.1，见 §8）** | 订正：深度与同阶段两条在 v2 的 `parentTaskRef` 键描述里已写明（§2 初稿表述有误）；v2.1 实际补入的是「子任务 dueDate 顺序」与「周容量」两条（`planner-v2.md`） |
| 与确定性 planner 的质量对比 | 未做 | 样本不足以比较质量；只能比结构合法性（v2.1 下真实模型 29/30 直接产出、1 例回退） |
| 多轮重复稳定性（≥10 轮） | 未做 | v2 + v2.1 共 6 轮只能看波动范围，不能给分布 |

## 7. 复现

```bash
# 评测（容器内；需 .env 配好 MODEL_PROVIDER=openai 等，见 MODEL_PROVIDER_SETUP.md §4）
docker compose exec -T backend python scripts/evaluate_planner.py
docker compose exec -T backend python scripts/evaluate_planner.py --out /app/eval.json

# 评测集契约（mock 基线，无需 key）
docker compose exec -T backend python -m pytest -q tests/test_evaluate_planner.py tests/test_planning_provider.py
```

判定口径：`providerLabels=["openai"]`、`fallbackCount=0`、`casesPassingAllExpectations=10`、`structuralValidRate=1.0` 四项同时成立记一轮通过。

## 8. v2.1：质量口径 v1 与实测（2026-11-13 晚，用户批准「补入 / 定义」后）

### 8.1 变更

1. **提示词 v2 → v2.1**（[`planner-v2.md`](../../../ai/prompts/planner-v2.md)）：`parentTaskRef` 键描述追加「子任务的 dueDate 不得早于父任务的 dueDate」；新增规则 7（每周（周一为界）到期任务的 plannedMinutes 之和 ≤ `weeklyAvailableMinutes`）与规则 8（单任务不超过一周容量）。
2. **harness 质量口径 v1**（`_quality_metrics`，`D-2026-11-13-07`）：三项指标 + 三个可选断言——Q1 容量遵守（周负载 ≤ `weeklyAvailableMinutes`，与 U-12 负载投影同口径；无截止日期任务不计入负载，单列 `unscheduledTasks`）；Q2 单任务粒度（CREATE 任务的 `plannedMinutes` ≤ 一周容量）；Q3 依赖顺序（子任务 dueDate ≥ 父任务）。**均由 diff 统计**：KEEP 命令 `after=None`，命令视图会让所有保留任务从周负载里消失——这与 §3 `plannedMinutesSum` 是同一个坑，第二次踩中后已把「质量指标一律吃 diff」写进 docstring。
3. **断言启用**：tight-weekly-capacity / long-horizon-goal 启用 Q1+Q2；parent-child-chain / crowded-existing-plan 启用 Q3。其余用例只记录不断言。
4. **确定性回退天然满足全部质量断言**（全 KEEP + 三个容量大小的新任务），失败行仍只度量真实模型。

### 8.2 结果（3 轮 × 10 例 = 30 次调用，`eval-v2.1-run1..3.json`）

| 指标 | 实测 |
| --- | --- |
| 通过全部断言（含质量断言） | **30 / 30**（三轮均 10/10） |
| 由 `openai` 直接产出 | **29 / 30**；`fallbackCount` 三轮分别为 0 / 0 / **1** |
| 回退原因（run3，crowded） | `INVALID_PROPOSAL (1 violations, first: UPDATE must change at least one field.)`——模型对 12 任务快照发了一条 no-op UPDATE，整份方案回退；确定性 planner 兜底后该用例仍通过全部断言。**这是关闭 thinking 后观察到的第一次真实回退，也是回退设计目标「主链路不断」的首次真实触发** |
| 结构合法率 | 30/30（含回退产出的 1 例） |
| 单例耗时 | 平均 2.66 / 2.97 / 3.47 s（第三轮含 4.2 s 的「生成失败→回退」全链路） |

### 8.3 质量指标观察（每例三轮 `maxWeeklyLoadRatio` = 最重一周负载 / 容量）

| 用例 | maxRatio（3 轮） | 解读 |
| --- | --- | --- |
| tight-weekly-capacity（断言） | 0.50 / 1.00 / 1.00 | 恰好压线通过；模型学会把负载摊进周预算 |
| long-horizon-goal（断言） | 0.9524 ×3 | 三轮完全一致地贴近容量上限排布 |
| fuzzy-goal（无截止、仅记录） | 0.92 / 0.83 / 1.00 | **对比 v2：无截止日期时模型此前产出 900–960 分钟不封顶；v2.1 加规则 7 后自行按 120 分钟/周摊开**——这是规则起效的最直接证据 |
| empty-goal-with-deadline（未断言） | **1.25 / 0.95 / 1.50** | 偶发把约 1.5 周的负载堆进单周。该例未启用容量断言，因此不计失败；如实记录：**容量遵守是「设计用例内满足」，不是普遍能力** |
| crowded / parent-child（断言 Q3） | dep 违规 0 | 依赖顺序三轮全过 |
| 全部用例 | oversized 0、dep 0 | Q2/Q3 在 30 次调用中零违规 |

### 8.4 结论边界（v2.1 口径，取代 §5 的 v2 口径）

- **可以**声明：质量口径 v1 已定义且可复算；在启用断言的设计用例上真实模型 30/30 全过；周容量规则对无截止日期目标同样起效。
- **不可**声明：容量遵守是普遍能力（非断言用例 maxRatio 最高 1.5）；「回退不会发生」（run3 出现 1 次，原因 no-op UPDATE，可定位、可复算）。
- 样本仍是 30 次调用；质量结论需要 ≥10 轮分布支撑，未做。


## 9. 评测集 v3：断言扩展到全部用例 + ≥10 轮分布 + 确定性对比（2026-11-13 深夜，`D-2026-11-13-08`）

### 9.1 变更

1. **评测集 v2 → v3**（`plan_cases.json` `version: 3`）：Q1/Q2/Q3 三项质量断言在全部 10 例上启用（v2.1 只在 4 例上断言、6 例只记录）。
2. **兜底 planner 容量感知**（`design_plan`，`D-2026-11-13-08`）：v2.1 断言口径下，确定性兜底在 `parent-child-chain` 上**按构造违反 Q1**——W50 既有负载 300 = 容量，比例位置再塞 100 → 400/300。修法：三个新任务的落周先查周头寸（周一为界），满周向后扫（截止日期为界）再向前扫（今天为界）；全部放不下则保持原位（已记录的局限，评测集不可达）。修后兜底恢复「按构造满足全部断言」的不变量，失败行仍只度量真实模型。新增日期无关单测 `test_dev_planner_moves_new_tasks_out_of_a_saturated_week`。
3. **对照**：`eval-deterministic.json`（`MODEL_PROVIDER=deterministic`，本地计算无 API 调用；确定性无采样，1 轮即充分）。注意其 `fallbackCount=10` 是标签口径的伪值——该运行里 `deterministic` 是**配置的主 provider**而非回退。

### 9.2 十轮分布（cases v3 + prompt v2.1，`eval-v3-run1..10.json`，100 次真实调用）

| 用例 | 失败轮数 | 失败断言 | maxRatio min/med/max | 平均 creates |
| --- | --- | --- | --- | --- |
| empty-goal-with-deadline | **9 / 10** | capacityRespected | 1.00 / 1.35 / **1.60** | 9.8 |
| tight-weekly-capacity | **3 / 10** | capacityRespected | 0.50 / 0.89 / **1.67** | 9.0 |
| 其余 8 例 | 0 / 70 | — | ≤1.00 | — |
| **合计** | **12 / 100 行** | 全部 Q1 | — | — |

配套事实：结构合法 100/100；Q2/Q3 零违规（100 次调用）；回退 1/100（run1 parent-child，INVALID_PROPOSAL，兜底后该行仍过）；耗时均值 2.99 s、p50 2.79 s、最大 6.81 s。

**失败模式一致**：12 次失败全部是「把超额分钟塞进 W47/W50」——empty-goal 例 9–11 个任务、720–960 分钟堆进截止周（上限 600）；tight 例 11–13 个任务、超 30–120 分钟。模型在截止日期临近时会**用加任务替代缩分钟**，v2.1 规则 7 的「缩小 plannedMinutes 或挪周」在「没有更晚的周可挪」时失效。

### 9.3 确定性 planner 对照（同 10 例同断言）

| 指标 | 确定性 planner | 真实模型（v2.1，10 轮） |
| --- | --- | --- |
| 过全部断言 | **10 / 10** | 88 / 100 行 |
| Q1/Q2/Q3 | 全过（容量感知后按构造满足；crowded / parent-child 两例负载比恰好 1.00 贴线） | Q2/Q3 零违规；Q1 88% |
| 方案内容 | 千篇一律：全 KEEP + 三个固定标题任务（「定义目标与资料」等），**大快照下不新增任何任务**（crowded creates=0） | 按目标语义生成阶段与任务、更新既有字段、区分优先级与粒度 |
| 语义覆盖 | 仅结构正确，无内容智能 | 结构 + 语义 + 大部分质量项 |

结论：确定性 planner 是**结构正确性上限、内容质量下限**；真实模型用 12% 的 Q1 违规换来语义可用的方案。两者不是竞争关系，是「主链路 + 兜底」的分工（回退设计目标的又一实证）。

## 10. 提示词 v2.2 → v2.3：用分布数据驱动的一次修复迭代（`D-2026-11-13-09`）

§9.2 的失败模式指向明确的提示词缺口——模型不会「先按周预算再装任务」。两次迭代、每次 10 轮（`eval-v2.2-run1..10.json`、`eval-v2.3-run1..10.json`）：

| 版本 | 规则 7 的变化 | 失败行 | 回退 | tight | empty-goal |
| --- | --- | --- | --- | --- | --- |
| v2.1（基线） | 「总和不超过上限；放不下就缩或挪」 | 12 / 100 | 1 | 3 败，max 1.67 | 9 败，max 1.60 |
| v2.2 | 加「先按周做预算」流程 + 「宁可保守」 | 7 / 100 | **6** | **0 败，max 1.00** | 7 败，max 1.50 |
| v2.3（**采用**） | v2.2 + 「预算只是思考过程，不得在 after 加额外字段」 | **9 / 100** | **1** | **0 败，max 1.00** | 9 败，max 1.60 |

- v2.2 修复了 tight（3→0 败）但「预算」字样诱发模型往 `after` 塞 `weeklyBudget` 类额外键，结构校验打回 6 次整份方案（`Extra inputs are not permitted`）。
- v2.3 用一句禁令把回退压回 1/100，同时保住 tight 的修复；**采用 v2.3 为现行提示词**。
- **empty-goal-with-deadline 在三个版本下都 7–9 / 10 败**：该例的张力是「目标标题要求『三周内完成课程项目』、截止日期只留 11 天、周容量 600 分钟」——物理上放不下一个完整项目，正确行为应是大幅缩任务或缩分钟，模型选择超载。这是**提示词层修不掉的行为局限**，如实记录；后续可行解是 Q1 从「质量观察」升级为「校验拒绝」（会改变方案可用性语义，需用户批准，未做）。

### 10.1 最终口径（v2.3，100 次调用）

- 过全部断言：**91 / 100 行**（empty-goal 9 败为其全部来源，其余 9 例 90/90 全过）。
- 结构合法 100/100、Q2/Q3 零违规、回退 1/100（`Extra inputs are not permitted`，兜底后该行仍过全部断言）。
- 耗时均值 3.18 s（与 v2.1 的 2.99 s 同量级；规则变长略增推理负担）。
- **可以**声明：容量与粒度规则在 9/10 用例上 10 轮全过；tight 例的修复由分布数据证明归因于 v2.2/v2.3 的预算流程。
- **不可**声明：容量遵守是普遍能力（empty-goal 类「截止日期 × 目标体量」冲突场景 90% 败）；三版样本各 100 次、单一模型单一温度，不外推到其他模型。
