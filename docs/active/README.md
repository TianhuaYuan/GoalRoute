# `docs/active/` — 临时执行态工作区（用完即焚）

本目录用于存放**进行中分支的临时计划**与**跨会话中断交接包**，取代旧版中心化台账（`TASK_LEDGER.md`）与巨型交接日志（`HANDOVER.md`）。

## 规则

1. **分支独占计划**：复杂任务可运行 `make new-task SLUG=<task-slug>`（基于 [`任务单模板.md`](任务单模板.md)）创建 `docs/active/<task-slug>.md`（≤ 60 行：目标、非目标、允许修改的文件边界、验收命令）。每个分支文件名唯一，消除并行合并冲突。**PR 合入 `main` 时必须删除该文件。**
2. **中断交接包**：仅在任务未完成且需要切换会话或模型时创建 `docs/active/HANDOFF.json`，任务收口前必须删除。
3. **机械清扫**：`main` 分支上若残留除 `README.md` 与 `任务单模板.md` 之外的任何文件，`scripts/harness_check.py --strict-main` 会直接报错拦截。

## `HANDOFF.json` 7 字段契约模板

```json
{
  "task_id": "feat-short-slug",
  "base_sha": "<git rev-parse --short HEAD>",
  "write_scope": ["backend/app/...", "backend/tests/..."],
  "hard_invariants": [
    "所有用户数据查询必须校验归属权",
    "未确认的 Proposal 严禁写入业务表"
  ],
  "completed_deltas": ["已完成项 1"],
  "verification": [
    {"cmd": "python3 scripts/harness_check.py", "status": "PASS", "summary": "7/7 gates passed"},
    {"cmd": "make test-be", "status": "NOT_VERIFIED", "summary": "本机未启动 Docker"}
  ],
  "next_exact_action": "下一步最具体的可执行动作"
}
```
