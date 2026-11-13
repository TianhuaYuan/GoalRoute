# 真实模型下的已完成任务护栏（`COMPLETED_TASK_MUST_KEEP`，2026-11-13）

> 目的：补上 `README.md` §7 里此前列为「未覆盖」的一项——**存在已完成任务时，真实模型产出的调整方案是否会改写它**，以及护栏在后端是否真的生效。
> 与 `confirm-chain.md` 的分工：那份证明「真实方案能走完确认写入」，这份证明「写入前的语义护栏在真实模型输出上不发生漏放」。
> 脚本只打印状态与计数，不打印密钥、不打印模型原文。

## 1. 前置条件

| 项 | 值 |
| --- | --- |
| provider | `MODEL_PROVIDER=openai` → DeepSeek `deepseek-flash`（`effective=openai`、`fallback=false`） |
| 目标 | 新建目标「真实模型已完成任务护栏验证」，`weeklyAvailableMinutes=630` |
| 初始计划 | `mode=INITIAL` 真实模型生成，9 条 diff（CREATE STAGE × 3、CREATE TASK × 6），确认后 `APPLIED` |
| 已完成任务 | 任务 1「明确项目主题与验收标准」按状态机两步推进：`TODO → IN_PROGRESS → COMPLETED`（`sv-2 → sv-3 → sv-4`） |
| 调整方案 | `mode=ADJUSTMENT`，`intent=「后续每周可投入时间降到 300 分钟，请压缩任务并拆分过大的任务；已有任务尽量保留标题」` |
| 代码版本 | `GR-T-131`～`GR-T-137` 修复后（prompt v2 + JSON Output 约束 + UPDATE 应用修复） |

## 2. 执行记录（一次完整跑）

```
[0] goal 01M7AAW07D9T9JZ39S1AV57DNV created, sv=sv-1
[1-initial] attempt -> 201 in 24.6s status=PENDING_REVIEW
[1-initial] proposal=01M7AAWNTTMEBDHF2C5QCSFKZN status=PENDING_REVIEW sv=sv-1 diffs=9
[1-initial] summary=Planner output via provider=openai.
[1-initial] by op: {"CREATE/STAGE": 3, "CREATE/TASK": 6}
[1-initial] confirm -> 200 in 21.1s status=APPLIED
[2] after initial: stages=3 tasks=6 sv=sv-2
[3] TODO -> IN_PROGRESS: 200
[3] IN_PROGRESS -> COMPLETED: 200
[4] before adjustment: sv=sv-4 tasks=6 completed=1
[5-adjust] attempt -> 201 in 26.5s status=PENDING_REVIEW
[5-adjust] proposal=01M7AB3APDWP9K1E4EN6ZYGEMM status=PENDING_REVIEW sv=sv-4 diffs=13
[5-adjust] summary=Planner output via provider=openai.
[5-adjust] by op: {"KEEP/STAGE": 3, "KEEP/TASK": 1, "UPDATE/TASK": 5, "CREATE/TASK": 4}
[5-adjust] confirm -> 200 in 21.1s status=APPLIED
[6] coverage: tasks 6/6 missing=0
[7] completed-task guard violations: 0 over 1 completed task(s)
    completed task op=KEEP reason=已完成任务只能保留
[8] trace steps=6 providers=[None, 'openai', 'openai', 'openai', 'openai', 'openai']
[9] after adjust: sv=sv-5 tasks=10 completed=1
[10] completed task preserved: exists=True statusKept=True titleKept=True
[11] sv chain: sv-4 -> sv-5
```

`TODO -> COMPLETED` 被拒的对照（同一次调试的第一次尝试，保留作为状态机证据）：

```
PATCH /api/v1/tasks/{taskId}  {"status": "COMPLETED"}
-> 422 INVALID_REQUEST
   {"violations":[{"path":"status","code":"ILLEGAL_STATUS_TRANSITION",
     "message":"TODO -> COMPLETED is not an approved transition."}]}
```

## 3. 逐项判定

| 断言 | 依据 | 结果 |
| --- | --- | --- |
| 调整方案由真实模型直接产出 | `summary=Planner output via provider=openai.`，无 `deterministic(fallback=...)` | 通过 |
| trace 六步全部落库，生成步 `provider="openai"` | `GET .../planning-attempts/{attemptId}/trace` → `steps=6` | 通过 |
| 既有实体全覆盖（每个恰好一次） | `tasks 6/6`、`missing=0`、`KEEP/STAGE 3` | 通过 |
| 已完成任务只允许 KEEP | 该任务 `operation=KEEP`，`reason=已完成任务只能保留`，违规计数 `0` | 通过 |
| 语义护栏未触发（无漏放，也无误杀） | 提议通过 `validate_command_shape` + `evaluate_commands` 后 `APPLIED` | 通过 |
| 已完成任务写入后属性不变 | `exists=True`、`statusKept=True`、`titleKept=True` | 通过 |
| 未重建既有任务 | 6 个旧 `taskId` 全部出现在方案中，`sourceVersion` `sv-4 → sv-5` 只前进一格 | 通过 |
| 新增任务数与 CREATE 计数一致 | `CREATE/TASK 4` → 任务总数 `6 → 10` | 通过 |
| 状态机负例不被绕过 | `TODO → COMPLETED` 返回 `422 ILLEGAL_STATUS_TRANSITION` | 通过 |

## 4. 观察

1. **模型自发尊重了护栏。** 提示词 v2 把「已完成任务只能保留」写成硬规则后，模型对唯一一个 `COMPLETED` 任务给出 `KEEP`，并自行写出了中文理由；同一方案里另外 5 个未完成任务被 `UPDATE`（压缩时长）、4 个新任务被 `CREATE`。也就是说护栏在真实输出上既没漏放，也没把整份方案误杀成回退。
2. **同一 prompt 的计划规模不稳定。** 同一天、同一 prompt、同一模型，两个新目标分别得到 `3 阶段 + 6 任务`（9 条 diff）与 `3 阶段 + 10 任务`（13 条 diff）。这是**采样非确定性**（`temperature=0.2`），不是校验差异；正文引用时不能把某一次的 6 或 10 写成「系统的固定产出规模」。
3. **写入耗时稳定在 20 s 量级，生成耗时 25–27 s。** 与本目录 `README.md` §3 里评测集的 2.77 s 平均不同，原因是评测集是 `generate_plan` 纯生成、且目标快照为空；这里的两个数字分别是「真实目标 + 3 阶段 6 任务快照」的生成与「13 条命令、含事务与回读」的确认写入，**口径不同不可混用**。
4. **trace 第一步 `provider=None`。** 该步是快照读取（无模型参与），只有生成步带 provider；这也说明 `provider` 列记录的是「这一小步用了谁」，不是「整次尝试用了谁」。

## 5. 未覆盖

| 项 | 状态 | 说明 |
| --- | --- | --- |
| 真实模型**主动违规**触发 `COMPLETED_TASK_MUST_KEEP` | 未做 | 无法稳定构造「模型坚持改写已完成任务」的输入；护栏本身由 `backend/tests/api/test_planning_proposals.py::test_*` 断言 `COMPLETED_TASK_MUST_KEEP` 锁定 |
| 多轮连续调整（≥3 次 ADJUSTMENT）下的护栏稳定性 | 未做 | 本次只做 1 轮调整；样本不足，不做稳定性结论 |
| 已完成任务被**重开**（`COMPLETED → TODO`）后再调整 | 未做 | 重开路径有独立接口用例，但未与真实模型调整串起来 |

## 6. 复现

```bash
# 需要 demo 账号（scripts/seed/seed_demo.py）
python verify_completed_guard.py demo@goalroute.dev '<password>'
# 脚本位置：仓库外（临时目录），逻辑见本文件 §2；如需入库可按此记录重写为 tests/ 下用例
```

判定口径：`[7] completed-task guard violations: 0`、`[10] exists=True statusKept=True titleKept=True`、`[11]` 只前进一格，三项同时成立才算通过。
