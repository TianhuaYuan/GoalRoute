"""Plan Time Machine (audit timeline, read-only snapshot reconstruction, safe rollback
proposal compiler) and 3-way conflict Rebase Preview (Contract §3.4).

Invariants enforced here:
- All reads are strictly scoped to the owning user (`goals.user_id` / `proposals.user_id`).
- `GET /timeline`, `GET /timeline/{revision}`, and `GET /rebase-preview` perform zero DB writes.
- Safe rollback NEVER mutates `goals`/`stages`/`tasks`/`execution_logs` directly: it compiles
  and persists a standard `Proposal(status="PENDING_REVIEW")` compatible with
  `GET /proposals/{id}` and `POST /proposals/{id}/confirm`.
- Any task currently in `COMPLETED` status is unconditionally locked as `KEEP`, and
  `execution_logs` are never deleted or modified.
"""

from __future__ import annotations

import hashlib
import json
from collections import defaultdict
from datetime import UTC, date, datetime, timedelta
from typing import Any, Literal
from uuid import uuid4

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.errors import ApiError
from app.models.entities import (
    ConfirmationExecution,
    Goal,
    GoalAudit,
    PlanningAttempt,
    Proposal,
    User,
)
from app.services.planning import (
    STAGE_FIELDS,
    TASK_FIELDS,
    capture_source,
    evaluate_commands,
    normalize_commands,
)

GOAL_NOT_FOUND = "The goal does not exist."
PROPOSAL_NOT_FOUND = "The proposal does not exist."
REVISION_NOT_FOUND = "The requested revision does not exist for this goal."

TimelineActor = Literal["USER", "CONFIRMATION"]


def source_version(revision: int) -> str:
    return f"sv-{revision}"


def _iso_date(value: Any) -> str | None:
    if value is None:
        return None
    if isinstance(value, date) and not isinstance(value, datetime):
        return value.isoformat()
    if isinstance(value, datetime):
        return value.date().isoformat()
    return str(value)


def _stage_field_value(raw: dict[str, Any], field: str) -> tuple[bool, Any]:
    """Read a stage field from an audit/snapshot dict, accepting camelCase & alias keys."""
    if field == "stageId":
        for key in ("stageId", "stage_id"):
            if key in raw:
                return True, raw[key]
        return False, None
    if field == "order":
        for key in ("order", "orderIndex", "order_index"):
            if key in raw:
                return True, raw[key]
        return False, None
    if field in raw:
        return True, raw[field]
    return False, None


_TASK_FIELD_ALIASES: dict[str, tuple[str, ...]] = {
    "taskId": ("taskId", "task_id"),
    "title": ("title",),
    "stageRef": ("stageRef", "stageId", "stage_ref", "stage_id"),
    "parentTaskRef": ("parentTaskRef", "parentTaskId", "parent_task_ref", "parent_task_id"),
    "status": ("status",),
    "dueDate": ("dueDate", "due_date"),
    "priority": ("priority",),
    "plannedMinutes": ("plannedMinutes", "planned_minutes"),
    "completionCriteria": ("completionCriteria", "completion_criteria"),
}


def _task_field_value(raw: dict[str, Any], field: str) -> tuple[bool, Any]:
    """Read a task field from an audit/snapshot dict, accepting camelCase & alias keys."""
    for key in _TASK_FIELD_ALIASES.get(field, (field,)):
        if key in raw:
            return True, raw[key]
    return False, None


def _normalize_stage(raw: dict[str, Any]) -> dict[str, Any]:
    _, stage_id = _stage_field_value(raw, "stageId")
    _, title = _stage_field_value(raw, "title")
    _, order = _stage_field_value(raw, "order")
    return {
        "stageId": str(stage_id),
        "title": str(title),
        "order": int(order),
    }


def _normalize_task(raw: dict[str, Any]) -> dict[str, Any]:
    _, task_id = _task_field_value(raw, "taskId")
    _, title = _task_field_value(raw, "title")
    _, stage_ref = _task_field_value(raw, "stageRef")
    _, parent_ref = _task_field_value(raw, "parentTaskRef")
    _, status = _task_field_value(raw, "status")
    _, due_date = _task_field_value(raw, "dueDate")
    _, priority = _task_field_value(raw, "priority")
    _, planned_minutes = _task_field_value(raw, "plannedMinutes")
    _, criteria = _task_field_value(raw, "completionCriteria")
    return {
        "taskId": str(task_id),
        "title": str(title),
        "stageRef": str(stage_ref),
        "parentTaskRef": str(parent_ref) if parent_ref is not None else None,
        "status": str(status),
        "dueDate": _iso_date(due_date),
        "priority": str(priority),
        "plannedMinutes": int(planned_minutes),
        "completionCriteria": "" if criteria is None else str(criteria),
    }


def load_owned_goal(session: Session, goal_public_id: str, user: User) -> Goal:
    goal = session.execute(
        select(Goal).where(Goal.public_id == goal_public_id, Goal.user_id == user.id)
    ).scalar_one_or_none()
    if goal is None:
        raise ApiError(404, "RESOURCE_NOT_FOUND", GOAL_NOT_FOUND)
    return goal


def load_owned_proposal(
    session: Session, proposal_public_id: str, user: User
) -> tuple[Proposal, Goal]:
    proposal = session.execute(
        select(Proposal).where(
            Proposal.public_id == proposal_public_id, Proposal.user_id == user.id
        )
    ).scalar_one_or_none()
    if proposal is None:
        raise ApiError(404, "RESOURCE_NOT_FOUND", PROPOSAL_NOT_FOUND)
    goal = session.execute(
        select(Goal).where(Goal.id == proposal.goal_id, Goal.user_id == user.id)
    ).scalar_one_or_none()
    if goal is None:
        raise ApiError(404, "RESOURCE_NOT_FOUND", PROPOSAL_NOT_FOUND)
    return proposal, goal


# --------------------------------------------------------------------------- #
# 1. Timeline frames (GET /goals/{goalId}/timeline)
# --------------------------------------------------------------------------- #


def _unique_non_empty_reasons(group: list[GoalAudit]) -> list[str]:
    return list(
        dict.fromkeys(
            row.reason.strip()
            for row in group
            if isinstance(row.reason, str) and row.reason.strip()
        )
    )


def _format_change_counts(group: list[GoalAudit]) -> str:
    stage_creates = sum(1 for r in group if r.entity_type == "STAGE" and r.operation == "CREATE")
    stage_updates = sum(1 for r in group if r.entity_type == "STAGE" and r.operation == "UPDATE")
    task_creates = sum(1 for r in group if r.entity_type == "TASK" and r.operation == "CREATE")
    task_updates = sum(
        1 for r in group if r.entity_type == "TASK" and r.operation in ("UPDATE", "REOPEN")
    )
    log_ops = sum(1 for r in group if r.entity_type == "EXECUTION_LOG")

    parts: list[str] = []
    if stage_creates:
        parts.append(f"新增 {stage_creates} 个阶段")
    if stage_updates:
        parts.append(f"更新 {stage_updates} 个阶段")
    if task_creates:
        parts.append(f"新增 {task_creates} 项任务")
    if task_updates:
        parts.append(f"更新 {task_updates} 项任务")
    if log_ops:
        parts.append(f"记录 {log_ops} 条执行日志")
    return "、".join(parts) if parts else f"应用 {len(group)} 项变更"


def _summarize_confirmation_group(
    group: list[GoalAudit],
    proposal_meta: dict[int, tuple[str, str | None]],
    revision: int,
) -> tuple[str, str]:
    proposal_id = next((row.proposal_id for row in group if row.proposal_id is not None), None)
    if proposal_id is not None:
        mode, prop_summary = proposal_meta.get(proposal_id, ("ADJUSTMENT", None))
    else:
        is_initial_seed = revision == 1 or (
            revision <= 2
            and all(r.operation == "CREATE" for r in group)
            and min(r.source_version_before for r in group) <= 1
        )
        mode = "INITIAL" if is_initial_seed else "ADJUSTMENT"
        unique_reasons = _unique_non_empty_reasons(group)
        prop_summary = unique_reasons[0] if len(unique_reasons) == 1 else None

    if mode == "INITIAL":
        label = "初始蓝图确认"
    elif prop_summary and ("回滚" in prop_summary or "rollback" in prop_summary.lower()):
        label = "安全回滚确认"
    else:
        label = "方案调整确认"

    counts_text = _format_change_counts(group)
    if prop_summary:
        summary = f"{prop_summary}（{counts_text}）"
    else:
        summary = counts_text
    return label, summary


def _summarize_user_group(group: list[GoalAudit], revision: int) -> tuple[str, str]:
    if len(group) == 1:
        first = group[0]
        after = first.after_snapshot if isinstance(first.after_snapshot, dict) else {}
        before = first.before_snapshot if isinstance(first.before_snapshot, dict) else {}

        if first.entity_type == "EXECUTION_LOG":
            if first.operation == "LOG":
                minutes = after.get("actualMinutes")
                summary = f"记录执行耗时 {minutes} 分钟" if minutes is not None else "记录执行日志"
                return "记录执行日志", summary
            return "更正执行日志", "更正执行记录耗时或说明"

        if first.entity_type == "TASK":
            title = str(after.get("title") or before.get("title") or first.entity_public_id)
            if first.operation == "CREATE":
                return "新增任务", f"新增任务「{title}」"
            if first.operation == "REOPEN":
                return "重新打开任务", f"任务「{title}」重新打开"
            old_status = before.get("status")
            new_status = after.get("status")
            if new_status == "COMPLETED" and old_status != "COMPLETED":
                return "完成任务", f"完成任务「{title}」"
            if new_status and old_status and new_status != old_status:
                return "更新任务状态", f"任务「{title}」状态变更为 {new_status}"
            old_due = _iso_date(before.get("dueDate") if "dueDate" in before else before.get("due_date"))
            new_due = _iso_date(after.get("dueDate") if "dueDate" in after else after.get("due_date"))
            if old_due and new_due and new_due > old_due:
                return "调整任务排期", f"任务「{title}」截止日期顺延至 {new_due}"
            return "编辑任务属性", f"更新任务「{title}」"

        if first.entity_type == "STAGE":
            title = str(after.get("title") or before.get("title") or first.entity_public_id)
            if first.operation == "CREATE":
                return "新增阶段", f"新增阶段「{title}」"
            return "编辑阶段", f"更新阶段「{title}」"

        if first.entity_type == "GOAL":
            title = str(after.get("title") or before.get("title") or first.entity_public_id)
            return "更新目标属性", f"更新目标「{title}」配置"

        return "版本变更", f"共变更 {len(group)} 项记录"

    # Multi-item user revision frame
    counts_text = _format_change_counts(group)
    unique_reasons = _unique_non_empty_reasons(group)
    shared_reason = unique_reasons[0] if len(unique_reasons) == 1 else None

    if revision == 1 and all(r.operation == "CREATE" for r in group):
        label = "初始计划建立"
    else:
        has_task_create = any(r.entity_type == "TASK" and r.operation == "CREATE" for r in group)
        has_task_update = any(
            r.entity_type == "TASK" and r.operation in ("UPDATE", "REOPEN") for r in group
        )
        has_status_progress = False
        has_deferral = False
        for r in group:
            if r.entity_type != "TASK":
                continue
            b_snap = r.before_snapshot if isinstance(r.before_snapshot, dict) else {}
            a_snap = r.after_snapshot if isinstance(r.after_snapshot, dict) else {}
            if a_snap.get("status") and a_snap.get("status") != b_snap.get("status"):
                has_status_progress = True
            b_due = _iso_date(b_snap.get("dueDate") if "dueDate" in b_snap else b_snap.get("due_date"))
            a_due = _iso_date(a_snap.get("dueDate") if "dueDate" in a_snap else a_snap.get("due_date"))
            if b_due and a_due and a_due > b_due:
                has_deferral = True

        if has_task_create and not has_task_update:
            label = "新增计划任务"
        elif has_status_progress:
            label = "推进任务状态"
        elif has_deferral:
            label = "调整任务排期"
        else:
            label = "批量更新计划"

    summary = f"{shared_reason}（{counts_text}）" if shared_reason else counts_text
    return label, summary


def build_timeline_frames(session: Session, goal: Goal, user: User) -> dict[str, Any]:
    """Return ascending revision evolution frames for the owned goal (read-only)."""

    audits = (
        session.execute(
            select(GoalAudit)
            .where(GoalAudit.goal_id == goal.id, GoalAudit.user_id == user.id)
            .order_by(GoalAudit.source_version_after.asc(), GoalAudit.created_at.asc(), GoalAudit.id.asc())
        )
        .scalars()
        .all()
    )

    grouped: dict[int, list[GoalAudit]] = defaultdict(list)
    proposal_ids: set[int] = set()
    for row in audits:
        if 1 <= row.source_version_after <= goal.revision:
            grouped[row.source_version_after].append(row)
            if row.proposal_id is not None:
                proposal_ids.add(row.proposal_id)

    proposal_meta: dict[int, tuple[str, str | None]] = {}
    if proposal_ids:
        for prop_id, mode, prop_summary in session.execute(
            select(Proposal.id, Proposal.mode, Proposal.summary).where(
                Proposal.id.in_(proposal_ids),
                Proposal.user_id == user.id,
            )
        ).all():
            proposal_meta[prop_id] = (mode, prop_summary)

    frames: list[dict[str, Any]] = []
    last_created_at = goal.created_at

    for rev in range(1, goal.revision + 1):
        group = grouped.get(rev)
        if group:
            actor: TimelineActor = (
                "CONFIRMATION" if any(row.actor == "CONFIRMATION" for row in group) else "USER"
            )
            if actor == "CONFIRMATION":
                label, summary = _summarize_confirmation_group(group, proposal_meta, rev)
            else:
                label, summary = _summarize_user_group(group, rev)
            created_at = max(row.created_at for row in group)
            last_created_at = created_at
            frames.append(
                {
                    "revision": rev,
                    "sourceVersion": source_version(rev),
                    "actor": actor,
                    "label": label,
                    "summary": summary,
                    "changedCount": len(group),
                    "createdAt": created_at,
                }
            )
        elif rev == 1:
            frames.append(
                {
                    "revision": 1,
                    "sourceVersion": source_version(1),
                    "actor": "USER",
                    "label": "初始目标创建",
                    "summary": f"创建目标「{goal.title}」",
                    "changedCount": 0,
                    "createdAt": goal.created_at,
                }
            )
            last_created_at = goal.created_at
        elif rev == goal.revision:
            frames.append(
                {
                    "revision": goal.revision,
                    "sourceVersion": source_version(goal.revision),
                    "actor": "USER",
                    "label": "当前正式版本",
                    "summary": f"当前版本 {source_version(goal.revision)}",
                    "changedCount": 0,
                    "createdAt": goal.updated_at,
                }
            )
            last_created_at = goal.updated_at
        else:
            frames.append(
                {
                    "revision": rev,
                    "sourceVersion": source_version(rev),
                    "actor": "USER",
                    "label": "历史版本快照",
                    "summary": f"版本 {source_version(rev)}",
                    "changedCount": 0,
                    "createdAt": last_created_at,
                }
            )

    return {
        "goalId": goal.public_id,
        "currentVersion": source_version(goal.revision),
        "frames": frames,
    }


# --------------------------------------------------------------------------- #
# 2. Historical snapshot reconstruction (GET /goals/{goalId}/timeline/{revision})
# --------------------------------------------------------------------------- #


def _stored_anchor_snapshot(
    session: Session, goal: Goal, user: User, target_revision: int
) -> tuple[list[dict[str, Any]], list[dict[str, Any]]] | None:
    """Fallback exact snapshot from persisted confirmation readback or proposal snapshot."""

    readback = session.execute(
        select(ConfirmationExecution.readback)
        .join(Proposal, Proposal.id == ConfirmationExecution.proposal_id)
        .where(
            Proposal.goal_id == goal.id,
            Proposal.user_id == user.id,
            ConfirmationExecution.user_id == user.id,
            ConfirmationExecution.status == "SUCCEEDED",
            ConfirmationExecution.current_version == target_revision,
            ConfirmationExecution.readback.is_not(None),
        )
        .order_by(ConfirmationExecution.id.desc())
        .limit(1)
    ).scalar_one_or_none()
    if isinstance(readback, dict) and isinstance(readback.get("stages"), list) and isinstance(readback.get("tasks"), list):
        return (
            [_normalize_stage(s) for s in readback["stages"]],
            [_normalize_task(t) for t in readback["tasks"]],
        )

    prop_snapshot = session.execute(
        select(Proposal.source_snapshot)
        .where(
            Proposal.goal_id == goal.id,
            Proposal.user_id == user.id,
            Proposal.source_version == target_revision,
        )
        .order_by(Proposal.id.desc())
        .limit(1)
    ).scalar_one_or_none()
    if isinstance(prop_snapshot, dict) and isinstance(prop_snapshot.get("stages"), list) and isinstance(prop_snapshot.get("tasks"), list):
        return (
            [_normalize_stage(s) for s in prop_snapshot["stages"]],
            [_normalize_task(t) for t in prop_snapshot["tasks"]],
        )
    return None


def _sort_snapshot(
    stages: list[dict[str, Any]], tasks: list[dict[str, Any]]
) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    sorted_stages = sorted(stages, key=lambda s: (int(s["order"]), str(s["stageId"])))
    stage_order = {s["stageId"]: idx for idx, s in enumerate(sorted_stages)}
    sorted_tasks = sorted(
        tasks,
        key=lambda t: (stage_order.get(str(t["stageRef"]), 999999), str(t["taskId"])),
    )
    return sorted_stages, sorted_tasks


def reconstruct_snapshot(
    session: Session, goal: Goal, user: User, target_revision: int
) -> dict[str, Any]:
    """Read-only reconstruction of stages & tasks at `target_revision` (zero DB writes)."""

    if target_revision < 1 or target_revision > goal.revision:
        raise ApiError(404, "RESOURCE_NOT_FOUND", REVISION_NOT_FOUND)

    current = capture_source(session, goal)
    if target_revision == goal.revision:
        stages = [_normalize_stage(s) for s in current["stages"]]
        tasks = [_normalize_task(t) for t in current["tasks"]]
        stages, tasks = _sort_snapshot(stages, tasks)
        return {
            "goalId": goal.public_id,
            "revision": target_revision,
            "sourceVersion": source_version(target_revision),
            "stages": stages,
            "tasks": tasks,
        }

    audits = (
        session.execute(
            select(GoalAudit)
            .where(
                GoalAudit.goal_id == goal.id,
                GoalAudit.user_id == user.id,
                GoalAudit.source_version_after > target_revision,
                GoalAudit.source_version_after <= goal.revision,
            )
            .order_by(GoalAudit.source_version_after.desc(), GoalAudit.id.desc())
        )
        .scalars()
        .all()
    )

    covered_revisions = {row.source_version_after for row in audits}
    expected_revisions = set(range(target_revision + 1, goal.revision + 1))
    if expected_revisions - covered_revisions:
        anchor = _stored_anchor_snapshot(session, goal, user, target_revision)
        if anchor is not None:
            stages, tasks = _sort_snapshot(anchor[0], anchor[1])
            return {
                "goalId": goal.public_id,
                "revision": target_revision,
                "sourceVersion": source_version(target_revision),
                "stages": stages,
                "tasks": tasks,
            }

    stages_by_id: dict[str, dict[str, Any]] = {
        str(item["stageId"]): _normalize_stage(item) for item in current["stages"]
    }
    tasks_by_id: dict[str, dict[str, Any]] = {
        str(item["taskId"]): _normalize_task(item) for item in current["tasks"]
    }

    for audit in audits:
        entity_id = audit.entity_public_id
        before = audit.before_snapshot if isinstance(audit.before_snapshot, dict) else None

        if audit.entity_type == "STAGE":
            if audit.operation == "CREATE":
                stages_by_id.pop(entity_id, None)
            elif audit.operation == "UPDATE" and before is not None:
                has_title, before_title = _stage_field_value(before, "title")
                has_order, before_order = _stage_field_value(before, "order")
                if entity_id in stages_by_id:
                    if has_title and before_title is not None:
                        stages_by_id[entity_id]["title"] = str(before_title)
                    if has_order and before_order is not None:
                        stages_by_id[entity_id]["order"] = int(before_order)
                elif has_title and has_order and before_title is not None and before_order is not None:
                    stages_by_id[entity_id] = {
                        "stageId": entity_id,
                        "title": str(before_title),
                        "order": int(before_order),
                    }
        elif audit.entity_type == "TASK":
            if audit.operation == "CREATE":
                tasks_by_id.pop(entity_id, None)
            elif audit.operation in ("UPDATE", "REOPEN") and before is not None:
                if entity_id in tasks_by_id:
                    target_task = tasks_by_id[entity_id]
                    for field in TASK_FIELDS:
                        found, val = _task_field_value(before, field)
                        if not found:
                            continue
                        if field == "dueDate":
                            target_task[field] = _iso_date(val)
                        elif field == "plannedMinutes" and val is not None:
                            target_task[field] = int(val)
                        elif field == "parentTaskRef":
                            target_task[field] = str(val) if val is not None else None
                        elif val is not None:
                            target_task[field] = str(val)
                else:
                    has_title, _ = _task_field_value(before, "title")
                    has_stage, _ = _task_field_value(before, "stageRef")
                    has_status, _ = _task_field_value(before, "status")
                    has_prio, _ = _task_field_value(before, "priority")
                    has_mins, _ = _task_field_value(before, "plannedMinutes")
                    if has_title and has_stage and has_status and has_prio and has_mins:
                        tasks_by_id[entity_id] = _normalize_task({"taskId": entity_id, **before})

    stages, tasks = _sort_snapshot(list(stages_by_id.values()), list(tasks_by_id.values()))
    return {
        "goalId": goal.public_id,
        "revision": target_revision,
        "sourceVersion": source_version(target_revision),
        "stages": stages,
        "tasks": tasks,
    }


# --------------------------------------------------------------------------- #
# 3. Safe Rollback Proposal Compiler
#    (POST /goals/{goalId}/timeline/{revision}/rollback-proposal)
# --------------------------------------------------------------------------- #


def _task_field_dict(task: dict[str, Any]) -> dict[str, Any]:
    return {
        "title": str(task["title"]),
        "stageRef": str(task["stageRef"]),
        "parentTaskRef": str(task["parentTaskRef"]) if task.get("parentTaskRef") is not None else None,
        "status": str(task["status"]),
        "dueDate": _iso_date(task.get("dueDate")),
        "priority": str(task["priority"]),
        "plannedMinutes": int(task["plannedMinutes"]),
        "completionCriteria": str(task["completionCriteria"]),
    }


def _stage_field_dict(stage: dict[str, Any]) -> dict[str, Any]:
    return {
        "title": str(stage["title"]),
        "order": int(stage["order"]),
    }


def compile_rollback_commands(
    current: dict[str, Any],
    target: dict[str, Any],
    target_revision: int,
    *,
    custom_reason: str | None = None,
) -> tuple[list[dict[str, Any]], int]:
    """Compile safe rollback commands from `current` toward `target`.

    Safety invariants:
    - Every task currently in `COMPLETED` status is unconditionally `KEEP`.
    - Zero `DELETE` commands are ever emitted (unsupported in GoalRoute).
    - Every existing stage and task appears exactly once as `KEEP` or `UPDATE`.
    - Stage orders remain unique positive integers; task parent references keep
      same-stage, depth <= 2, and acyclic invariants.
    """

    current_stages = {str(s["stageId"]): _normalize_stage(s) for s in current["stages"]}
    current_tasks = {str(t["taskId"]): _normalize_task(t) for t in current["tasks"]}
    target_stages = {str(s["stageId"]): _normalize_stage(s) for s in target["stages"]}
    target_tasks = {str(t["taskId"]): _normalize_task(t) for t in target["tasks"]}

    reason_suffix = f"（{custom_reason}）" if custom_reason else ""
    commands: list[dict[str, Any]] = []

    # --- 1. Stages: preserve all current stages while ensuring unique orders ---
    desired_stage_after: dict[str, dict[str, Any]] = {}
    used_orders: set[int] = set()

    for sid, tgt_stage in sorted(target_stages.items(), key=lambda kv: (kv[1]["order"], kv[0])):
        if sid not in current_stages:
            continue
        order = max(1, int(tgt_stage["order"]))
        while order in used_orders:
            order += 1
        used_orders.add(order)
        desired_stage_after[sid] = {"title": tgt_stage["title"], "order": order}

    for sid, curr_stage in sorted(current_stages.items(), key=lambda kv: (kv[1]["order"], kv[0])):
        if sid in desired_stage_after:
            continue
        order = max(1, int(curr_stage["order"]))
        while order in used_orders:
            order += 1
        used_orders.add(order)
        desired_stage_after[sid] = {"title": curr_stage["title"], "order": order}

    for sid, curr_stage in sorted(current_stages.items(), key=lambda kv: (kv[1]["order"], kv[0])):
        before = _stage_field_dict(curr_stage)
        after = desired_stage_after[sid]
        if before == after:
            commands.append(
                {
                    "operation": "KEEP",
                    "entityType": "STAGE",
                    "targetId": sid,
                    "localRef": None,
                    "after": None,
                    "reason": (
                        f"阶段与 sv-{target_revision} 一致，保持不变。"
                        if sid in target_stages
                        else f"阶段为 sv-{target_revision} 之后新增（禁止物理删除），保持原状。"
                    ),
                }
            )
        else:
            commands.append(
                {
                    "operation": "UPDATE",
                    "entityType": "STAGE",
                    "targetId": sid,
                    "localRef": None,
                    "after": after,
                    "reason": (
                        f"回滚阶段定义至 sv-{target_revision}{reason_suffix}。"
                        if sid in target_stages
                        else f"保留 sv-{target_revision} 之后新增阶段并调整排序以避免序号冲突。"
                    ),
                }
            )

    # --- 2. Tasks: hard-lock COMPLETED -> KEEP, revert mutable tasks ---
    desired_task_after: dict[str, dict[str, Any]] = {}
    locked_completed_ids: set[str] = set()
    post_revision_task_ids: set[str] = set()

    for tid, curr_task in current_tasks.items():
        if curr_task["status"] == "COMPLETED":
            locked_completed_ids.add(tid)
            desired_task_after[tid] = _task_field_dict(curr_task)
            continue

        if tid in target_tasks:
            tgt_after = _task_field_dict(target_tasks[tid])
            if tgt_after["stageRef"] not in current_stages:
                tgt_after["stageRef"] = curr_task["stageRef"]
            desired_task_after[tid] = tgt_after
        else:
            post_revision_task_ids.add(tid)
            degraded = _task_field_dict(curr_task)
            if degraded["dueDate"] is not None:
                degraded["dueDate"] = None
                degraded["status"] = "TODO"
            elif degraded["status"] != "BLOCKED":
                degraded["status"] = "BLOCKED"
            desired_task_after[tid] = degraded

    # Enforce parentTaskRef integrity (same stage, depth <= 2, no cycles) on mutable tasks.
    for tid, after in desired_task_after.items():
        if tid in locked_completed_ids:
            continue
        parent = after["parentTaskRef"]
        if parent is None:
            continue
        if parent == tid or parent not in desired_task_after:
            after["parentTaskRef"] = None
            continue
        if desired_task_after[parent]["stageRef"] != after["stageRef"]:
            after["parentTaskRef"] = None
            continue
        if desired_task_after[parent]["parentTaskRef"] is not None:
            after["parentTaskRef"] = None
            continue

    # Break any remaining parent cycles on mutable tasks.
    for tid in desired_task_after:
        if tid in locked_completed_ids:
            continue
        seen = {tid}
        cursor = desired_task_after[tid]["parentTaskRef"]
        while cursor is not None:
            if cursor in seen:
                desired_task_after[tid]["parentTaskRef"] = None
                break
            seen.add(cursor)
            cursor = desired_task_after[cursor]["parentTaskRef"]

    for tid, curr_task in current_tasks.items():
        before = _task_field_dict(curr_task)
        after = desired_task_after[tid]

        if tid in locked_completed_ids:
            commands.append(
                {
                    "operation": "KEEP",
                    "entityType": "TASK",
                    "targetId": tid,
                    "localRef": None,
                    "after": None,
                    "reason": (
                        f"任务已完成，强制锁定 KEEP（保留已完成成果与执行日志，不随 sv-{target_revision} 回滚）。"
                    ),
                }
            )
            continue

        if before == after:
            commands.append(
                {
                    "operation": "KEEP",
                    "entityType": "TASK",
                    "targetId": tid,
                    "localRef": None,
                    "after": None,
                    "reason": (
                        f"任务与 sv-{target_revision} 一致，保持不变。"
                        if tid in target_tasks
                        else f"任务为 sv-{target_revision} 之后新增且已挂起，保持原状（禁止物理删除）。"
                    ),
                }
            )
        else:
            if tid in post_revision_task_ids:
                reason = (
                    f"该任务为 sv-{target_revision} 之后新增（系统禁止物理删除），已清除排期或移出活跃队列{reason_suffix}。"
                )
            else:
                reason = f"回滚任务字段与排期至 sv-{target_revision}{reason_suffix}。"
            commands.append(
                {
                    "operation": "UPDATE",
                    "entityType": "TASK",
                    "targetId": tid,
                    "localRef": None,
                    "after": after,
                    "reason": reason,
                }
            )

    return normalize_commands(commands), len(locked_completed_ids)


def create_rollback_proposal(
    session: Session,
    goal: Goal,
    user: User,
    target_revision: int,
    *,
    executor_owner: str,
    custom_reason: str | None = None,
    custom_summary: str | None = None,
) -> Proposal:
    """Compile & persist a PENDING_REVIEW rollback Proposal targeting `target_revision`."""

    if target_revision < 1 or target_revision > goal.revision:
        raise ApiError(404, "RESOURCE_NOT_FOUND", REVISION_NOT_FOUND)

    if target_revision == goal.revision:
        raise ApiError(
            422,
            "INVALID_PROPOSAL",
            "Target revision is already the current version.",
            details={
                "violations": [
                    {
                        "path": "revision",
                        "code": "NO_EFFECTIVE_CHANGE",
                        "message": "Target revision already matches the current goal version.",
                    }
                ]
            },
        )

    now = datetime.now(UTC)
    current = capture_source(session, goal)
    current["capturedAt"] = now.isoformat()
    target = reconstruct_snapshot(session, goal, user, target_revision)

    commands, locked_completed_count = compile_rollback_commands(
        current, target, target_revision, custom_reason=custom_reason
    )
    diffs = evaluate_commands(
        commands,
        current,
        weekly_capacity=goal.weekly_available_minutes,
    )

    client_request_id = str(uuid4())
    fingerprint = hashlib.sha256(
        json.dumps(
            {
                "kind": "rollback_proposal",
                "goalId": goal.public_id,
                "fromRevision": goal.revision,
                "targetRevision": target_revision,
                "clientRequestId": client_request_id,
            },
            sort_keys=True,
            separators=(",", ":"),
        ).encode("utf-8")
    ).hexdigest()

    attempt = PlanningAttempt(
        user_id=user.id,
        goal_id=goal.id,
        client_request_id=client_request_id,
        request_fingerprint=fingerprint,
        mode="ADJUSTMENT",
        status="PENDING_REVIEW",
        source_version=goal.revision,
        started_at=now,
        deadline_at=now + timedelta(seconds=60),
        finished_at=now,
        executor_owner=executor_owner,
        executor_epoch=1,
        lease_expires_at=now + timedelta(seconds=60),
    )
    session.add(attempt)
    session.flush()

    update_count = sum(1 for cmd in commands if cmd["operation"] == "UPDATE")
    if custom_summary:
        summary = custom_summary[:2000]
    else:
        summary = (
            f"安全回滚提案：从 {source_version(goal.revision)} 回滚至 "
            f"{source_version(target_revision)}（调整 {update_count} 项，"
            f"锁定 {locked_completed_count} 项已完成任务为 KEEP 并保留全部执行日志）。"
        )

    proposal = Proposal(
        user_id=user.id,
        goal_id=goal.id,
        attempt_id=attempt.id,
        mode="ADJUSTMENT",
        status="PENDING_REVIEW",
        proposal_revision=1,
        source_version=goal.revision,
        source_captured_at=now,
        source_snapshot=current,
        commands=commands,
        diffs=diffs,
        summary=summary,
    )
    session.add(proposal)
    session.commit()
    session.refresh(proposal)
    return proposal


# --------------------------------------------------------------------------- #
# 4. 3-Way Rebase Preview (GET /proposals/{proposalId}/rebase-preview)
# --------------------------------------------------------------------------- #


def _load_base_snapshot(
    session: Session, proposal: Proposal, goal: Goal, user: User
) -> dict[str, Any]:
    stored = proposal.source_snapshot
    if isinstance(stored, dict) and isinstance(stored.get("stages"), list) and isinstance(stored.get("tasks"), list):
        return {
            "stages": [_normalize_stage(s) for s in stored["stages"]],
            "tasks": [_normalize_task(t) for t in stored["tasks"]],
        }
    return reconstruct_snapshot(session, goal, user, proposal.source_version)


def build_rebase_preview(
    session: Session, proposal: Proposal, goal: Goal, user: User
) -> dict[str, Any]:
    """Read-only 3-way comparison between Base, Current, and Proposal commands."""

    base = _load_base_snapshot(session, proposal, goal, user)
    current = capture_source(session, goal)

    base_stages = {str(s["stageId"]): _normalize_stage(s) for s in base["stages"]}
    curr_stages = {str(s["stageId"]): _normalize_stage(s) for s in current["stages"]}
    base_tasks = {str(t["taskId"]): _normalize_task(t) for t in base["tasks"]}
    curr_tasks = {str(t["taskId"]): _normalize_task(t) for t in current["tasks"]}

    commands = proposal.commands if isinstance(proposal.commands, list) else []
    created_stage_refs = {
        str(cmd["localRef"])
        for cmd in commands
        if cmd.get("entityType") == "STAGE"
        and cmd.get("operation") == "CREATE"
        and cmd.get("localRef")
    }
    created_task_refs = {
        str(cmd["localRef"])
        for cmd in commands
        if cmd.get("entityType") == "TASK"
        and cmd.get("operation") == "CREATE"
        and cmd.get("localRef")
    }
    curr_stage_orders = {s["order"]: sid for sid, s in curr_stages.items()}

    auto_applicable: list[dict[str, Any]] = []
    conflicts: list[dict[str, Any]] = []

    for cmd in commands:
        op = cmd.get("operation")
        entity_type = cmd.get("entityType")
        target_id = cmd.get("targetId")
        local_ref = cmd.get("localRef")
        after = cmd.get("after") if isinstance(cmd.get("after"), dict) else None
        reason = cmd.get("reason")

        if op == "KEEP" or op not in ("CREATE", "UPDATE") or after is None:
            continue

        if entity_type == "STAGE":
            if op == "CREATE":
                desired_order = after.get("order")
                if desired_order in curr_stage_orders:
                    conflicts.append(
                        {
                            "taskId": str(local_ref or ""),
                            "field": "order",
                            "baseValue": None,
                            "currentValue": desired_order,
                            "proposalValue": desired_order,
                        }
                    )
                else:
                    auto_applicable.append(
                        {
                            "entityType": "STAGE",
                            "operation": "CREATE",
                            "taskId": None,
                            "stageId": None,
                            "localRef": local_ref,
                            "field": None,
                            "baseValue": None,
                            "currentValue": None,
                            "proposalValue": after,
                            "reason": reason,
                        }
                    )
                continue

            if not target_id:
                continue
            sid = str(target_id)
            b_stage = base_stages.get(sid)
            c_stage = curr_stages.get(sid)
            if c_stage is None:
                conflicts.append(
                    {
                        "taskId": sid,
                        "field": "stageId",
                        "baseValue": b_stage,
                        "currentValue": None,
                        "proposalValue": after,
                    }
                )
                continue

            for field in STAGE_FIELDS:
                b_val = b_stage.get(field) if b_stage else None
                c_val = c_stage.get(field)
                p_val = after.get(field)
                if c_val == b_val:
                    if p_val != b_val:
                        auto_applicable.append(
                            {
                                "entityType": "STAGE",
                                "operation": "UPDATE",
                                "taskId": None,
                                "stageId": sid,
                                "localRef": None,
                                "field": field,
                                "baseValue": b_val,
                                "currentValue": c_val,
                                "proposalValue": p_val,
                                "reason": reason,
                            }
                        )
                elif p_val != c_val:
                    conflicts.append(
                        {
                            "taskId": sid,
                            "field": field,
                            "baseValue": b_val,
                            "currentValue": c_val,
                            "proposalValue": p_val,
                        }
                    )
            continue

        if entity_type == "TASK":
            if op == "CREATE":
                stage_ref = after.get("stageRef")
                parent_ref = after.get("parentTaskRef")
                if stage_ref not in curr_stages and stage_ref not in created_stage_refs:
                    conflicts.append(
                        {
                            "taskId": str(local_ref or ""),
                            "field": "stageRef",
                            "baseValue": None,
                            "currentValue": None,
                            "proposalValue": stage_ref,
                        }
                    )
                elif (
                    parent_ref is not None
                    and parent_ref not in curr_tasks
                    and parent_ref not in created_task_refs
                ):
                    conflicts.append(
                        {
                            "taskId": str(local_ref or ""),
                            "field": "parentTaskRef",
                            "baseValue": None,
                            "currentValue": None,
                            "proposalValue": parent_ref,
                        }
                    )
                else:
                    auto_applicable.append(
                        {
                            "entityType": "TASK",
                            "operation": "CREATE",
                            "taskId": None,
                            "stageId": None,
                            "localRef": local_ref,
                            "field": None,
                            "baseValue": None,
                            "currentValue": None,
                            "proposalValue": after,
                            "reason": reason,
                        }
                    )
                continue

            if not target_id:
                continue
            tid = str(target_id)
            b_task = base_tasks.get(tid)
            c_task = curr_tasks.get(tid)
            if c_task is None:
                conflicts.append(
                    {
                        "taskId": tid,
                        "field": "taskId",
                        "baseValue": b_task,
                        "currentValue": None,
                        "proposalValue": after,
                    }
                )
                continue

            # COMPLETED tasks cannot be updated (COMPLETED_TASK_MUST_KEEP): any
            # proposal UPDATE targeting a now-COMPLETED task is a hard conflict.
            if c_task["status"] == "COMPLETED":
                conflicts.append(
                    {
                        "taskId": tid,
                        "field": "status",
                        "baseValue": b_task.get("status") if b_task else None,
                        "currentValue": "COMPLETED",
                        "proposalValue": after.get("status"),
                    }
                )
                for field in TASK_FIELDS:
                    if field == "status":
                        continue
                    b_val = b_task.get(field) if b_task else None
                    c_val = c_task.get(field)
                    p_val = _iso_date(after.get(field)) if field == "dueDate" else after.get(field)
                    if c_val != b_val and p_val != c_val:
                        conflicts.append(
                            {
                                "taskId": tid,
                                "field": field,
                                "baseValue": b_val,
                                "currentValue": c_val,
                                "proposalValue": p_val,
                            }
                        )
                continue

            for field in TASK_FIELDS:
                b_val = b_task.get(field) if b_task else None
                c_val = c_task.get(field)
                p_val = _iso_date(after.get(field)) if field == "dueDate" else after.get(field)

                if c_val == b_val:
                    if p_val != b_val:
                        auto_applicable.append(
                            {
                                "entityType": "TASK",
                                "operation": "UPDATE",
                                "taskId": tid,
                                "stageId": None,
                                "localRef": None,
                                "field": field,
                                "baseValue": b_val,
                                "currentValue": c_val,
                                "proposalValue": p_val,
                                "reason": reason,
                            }
                        )
                elif p_val != c_val:
                    conflicts.append(
                        {
                            "taskId": tid,
                            "field": field,
                            "baseValue": b_val,
                            "currentValue": c_val,
                            "proposalValue": p_val,
                        }
                    )

    return {
        "proposalId": proposal.public_id,
        "baseVersion": source_version(proposal.source_version),
        "currentVersion": source_version(goal.revision),
        "autoApplicable": auto_applicable,
        "conflicts": conflicts,
    }
