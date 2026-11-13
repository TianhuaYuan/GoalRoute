# 真实模型方案的确认应用链（2026-11-13）

> 目的一：证明「真实模型产出的方案」不只能停在 `PENDING_REVIEW`，而是能走完 **确认 → 原子写入 → 回读核对**，且幂等重放与终态守卫都成立。
> 目的二：留一份可复核的执行记录。脚本只输出状态与计数，不打印密钥、不打印模型原文。

## 1. 前置条件

| 项 | 值 |
| --- | --- |
| provider | `MODEL_PROVIDER=openai` → DeepSeek `deepseek-flash`（`effective=openai`、`fallback=false`） |
| 方案来源 | `POST /api/v1/goals/{goalId}/planning-attempts`，`mode=INITIAL`，真实模型生成 |
| 方案摘要 | `Planner output via provider=openai.`（无 `deterministic(fallback=...)`） |
| 差异规模 | 13 条 diff：CREATE STAGE × 3、CREATE TASK × 10、KEEP × 0 |
| 目标初始状态 | `sourceVersion=sv-1`、`stages=0`、`tasks=0`（新建空目标） |

## 2. 执行记录（一次完整跑）

```
[1] login ok
[2] goal=01M7A7X248ABJKZ9WS16XZJAP5  proposal=01M7A7Y22GWM6J0T991J5R1XM7  sourceVersion=sv-1
    diffs=13  summary=Planner output via provider=openai.
    CREATE stages=3 tasks=10
[3] before: sourceVersion=sv-1  stages=0  tasks=0
[4] confirm -> 200 in 21.1s  status=APPLIED  replayed=False
    readback: stages=3  tasks=10
    sourceVersion=sv-1  currentVersion=sv-2
[5] after: sourceVersion=sv-2  stages=3  tasks=10
[6] consistency: OK
[7] replay same key -> 200  status=APPLIED  replayed=True  sameId=True
    after replay: sourceVersion=sv-2  tasks=10（未变）
[8] confirm again with new key -> 409  code=PROPOSAL_ALREADY_APPLIED
    after rejected retry: sourceVersion=sv-2  tasks=10（未变）
[9] proposal final status=APPLIED
    confirmation={"confirmationId": "01M7A8CK4JMEBAFRV02JERCB5S", "status": "APPLIED"}
```

## 3. 逐项判定

| 断言 | 依据 | 结果 |
| --- | --- | --- |
| 确认请求带 `Idempotency-Key` + `proposalRevision` + `sourceVersion` + 完整 `commands` | `ConfirmRequest` | 通过 |
| `commands` 由 `diffs` 重建（后端 `ProposalOut` 不返回 commands） | 与前端 `commandsFromDiffs` 同构 | 通过 |
| 应用后状态 `APPLIED`，`readback` 为**新会话读出**的正式数据 | `ConfirmationResult.readback` | 通过（3 阶段 / 10 任务） |
| 正式数据变更量与方案 CREATE 数一致 | `before + CREATE == after`，且 `readback == after` | 通过（0+3=3 阶段，0+10=10 任务） |
| `sourceVersion` 单调推进 | `sv-1` → `sv-2` | 通过 |
| 同 Key 重放不重复写入、返回同一 `confirmationId` | `replayed=True`、`sameId=True`、任务数不变 | 通过 |
| 换 Key 重复确认被终态守卫拒绝 | `409 PROPOSAL_ALREADY_APPLIED`，数据不变 | 通过 |
| 提案终态与确认结果一致 | `proposal.status=APPLIED`、`confirmation.status=APPLIED` | 通过 |

## 4. 结论与边界

- 本轮走通的是**初始规划（INITIAL）→ 确认 → 写入 → 回读**主干。真实模型输出没有触发 `NO_EFFECTIVE_CHANGE`、`MISSING_EXISTING_ENTITY`、`COMPLETED_TASK_MUST_KEEP` 一类语义拒绝，说明 prompt v2 的「现有实体必须各出现一次」约束在空计划场景下没有产生多余命令。
- **未覆盖**（本轮没有验证，不要当成已验证）：
  1. **并发确认**（两个请求同时确认同一方案）—— 由 `tests/api/test_concurrency.py` 覆盖，非真实模型场景。
  2. **版本冲突负向路径**（确认时 `sourceVersion` 落后）—— 由测试套件覆盖，本轮未对真实方案制造该冲突。
  3. 浏览器 UI 路径 —— 本轮全部经 API，未做界面点检。
  4. **已完成任务只能 KEEP** —— 本轮目标里没有 `COMPLETED` 任务，该规则由测试套件覆盖，真实模型场景未验证。
- 单次确认耗时 21.1 s（含重新读取与回读核对），仍受 `CONFIRMATION_LEASE_SECONDS=60` 与请求超时约束。

## 5. 复现

```bash
# 1) 造一个空目标并让真实模型生成方案
#    参考 docs/ai/MODEL_PROVIDER_SETUP.md §3，或直接用前端 api 模式的「生成初始计划」
# 2) 用同一账号登录后执行确认链验证
python verify_confirm.py <email> <password>
```

脚本逻辑：登录 → 取该账号下第一个 `PENDING_REVIEW` 方案 → 由 `diffs` 重建 `commands` → 确认 → 校验回读一致性 → 同 Key 重放 → 换 Key 重试。

---

## 6. ADJUSTMENT 真实模型路径（追加，同日晚些）

在上一步的目标（3 阶段 / 10 任务，`sv-2`）上再跑调整模式，意图为「本周可投入时间从 630 分钟降到 300 分钟，请压缩后续任务并合并部分任务」。这一路连续暴露三个问题，逐个修完后才走通。

### 6.1 第一次：`finish_reason=length` → 回落

```
attempt -> 201 in 66.5s   summary=...provider=deterministic(fallback=provider stopped with finish_reason=length)
diffs=16  {KEEP/STAGE:3, KEEP/TASK:10, CREATE/TASK:3}
```

原因：`max_tokens=4096` 太紧。DeepSeek 的 `completion_tokens` **包含 reasoning tokens**，thinking 模式先花掉预算再写 JSON，16 条命令直接撞上限。
当时处置：`max_tokens` 提到 16384。**这个处置不完整**，见 6.2。

### 6.2 第二次：`ReadTimeout` → 回落

```
attempt -> 201 in 122.6s  summary=...provider=deterministic(fallback=provider request failed: ReadTimeout)
```

原因：真正的瓶颈是 **thinking 的推理耗时**，不是 token 预算。`reasoning_effort` 默认 `high`，13 个实体的调整要想到 30 s 以上，而 `MODEL_TIMEOUT_SECONDS=30`，`_post_chat` 的 transport 重试又放大到约 122 s。
处置：`reasoning_effort="none"`（关闭 thinking）。规划本质是对已有数据的结构化改写，不需要开放式推理；关掉后 `temperature=0.2` 才真正生效，重放也更可复现。

### 6.3 第三次：`INVALID_PROPOSAL`（no-op UPDATE）→ 回落

```
attempt -> 201 in 32.1s   summary=...provider=deterministic(fallback=INVALID_PROPOSAL)
trace: EVALUATE_DIFFS FAILED  violationCount=1
       firstViolations=[{"path":"commands[3].after","message":"UPDATE must change at least one field."}]
```

原因：模型把「不需要改」的实体也写成 `UPDATE` 并原样重述，触发「UPDATE 必须至少改动一个字段」。
处置：prompt v2 明确写入「UPDATE 的 after 至少改动一个字段；不需要修改的一律 KEEP，禁止原样重述」与「没把握就用 KEEP」。**这条是靠 6.4 新增的 trace 明细才定位到的**——只记 `reason=INVALID_PROPOSAL` 时无法判断是哪条规则、哪条命令。

### 6.4 第四次：方案生成成功，但确认 503（真实缺陷）

```
attempt -> 201 in 33.3s  summary=Planner output via provider=openai.
diffs=22  {KEEP/STAGE:3, KEEP/TASK:1, UPDATE/TASK:18}
confirm -> 503 CONFIRMATION_FAILED  "The confirmation failed and the rollback was verified."
```

确认执行行 `status=FAILED_ROLLED_BACK`、`http_status=503`，但 `saved_error_details={}`——**没有任何可诊断信息**，因为 `run_confirmation` 的 `except Exception` 直接吞掉了异常。

先补日志（关键路径不能出现无因 503），再复现，拿到真实异常：

```
ERROR app.services.confirm  confirmation apply failed and rolled back  exceptionType=KeyError  exceptionMessage='before'
```

根因：`confirm._apply_commands` 在 UPDATE 分支读 `dict(command["before"])`，但两个写入路径（`POST planning-attempts` 与 `PUT proposals/{id}`）存的都是 `planning.normalize_commands` 的结果，只有 6 个键（`operation` / `entityType` / `targetId` / `localRef` / `after` / `reason`），**从来没有 `before`**。

为什么一直没暴露：确定性 planner 只产出 `KEEP` 与 `CREATE`，**从不产出 `UPDATE`**；而 `test_confirm.py` 的 `_commands()` 虽然写了 UPDATE 分支，但 mock provider 永远走不到。也就是说，**UPDATE 命令从未被成功应用过一次**，整条 UPDATE 写入 + 审计路径是死代码。

修复：`before` 改从本次事务开始时的 `capture_source` 快照读（`before_stages` / `before_tasks` + `STAGE_FIELDS` / `TASK_FIELDS`），与 `evaluate_commands` 计算 before 的口径一致；同时给 `except Exception` 补 `logger.exception`。
回归测试：`tests/api/test_confirm.py::test_confirm_applies_update_commands`——先确认一次初始方案造出真实任务，再走 `PUT` 把某个任务改成 `UPDATE`，确认后断言任务标题已改、`goal_audits` 的 `before_snapshot.title` 是旧值、`after_snapshot.title` 是新值。

### 6.5 第五次：全链路通过

```
before: sv-5  stages=3 tasks=19
confirm -> 200 in 21.2s  status=APPLIED  replayed=False
readback: stages=3 tasks=19
sourceVersion=sv-5  currentVersion=sv-6
consistency: OK
replay same key -> 200 APPLIED replayed=True sameId=True   （19 任务不变）
confirm again with new key -> 409 PROPOSAL_ALREADY_APPLIED （19 任务不变）
proposal final status=APPLIED
```

18 条 `UPDATE/TASK` 全部写入成功，19 个任务 ID 全部保留（没有重建），`goal_audits` 记录逐条前后值，`sv` 单调递增。

### 6.6 这一路的方法论价值

四个失败里有三个是**真实模型逼出来的**，测试套件与确定性 planner 都碰不到：
`max_tokens` 被 reasoning 吃穿、thinking 耗时撞超时、模型用 no-op UPDATE 表达「不修改」。
第四个（`KeyError: 'before'`）是**被前三个间接挖出来的既有缺陷**：如果没让真实模型产出 UPDATE，这条路径在答辩时也可能一直是死的。

代价与收获的对照：为解决这些问题，本轮读了官方 JSON Output 与 Chat Completions 参考、补了 trace 违规明细（否则 6.3 无法定位）、给确认失败补了异常日志（否则 6.4 只能看到无因 503）。三处观测增强都直接换来了一次定位。
