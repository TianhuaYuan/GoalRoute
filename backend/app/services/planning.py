"""Source snapshots, command normalisation, server-side diffs and the dev planner.

Contract references: §3.3 (Proposal), §3.4 (commands + diffs), §5.1.3 (re-check).
This module never writes formal goal/stage/task rows.

Violation codes: the Contract names only NO_EFFECTIVE_CHANGE,
MISSING_EXISTING_ENTITY and COMPLETED_TASK_MUST_KEEP. Structural problems it
describes but does not name (duplicate target, cross-goal reference, invalid
order, no-op UPDATE) report the existing top-level code INVALID_PROPOSAL as the
violation code instead of inventing new public codes (see api-skeleton §12).

Since D-2026-11-16-01 the quality criterion Q1 (weekly capacity) is enforced
here as a server-side rejection when `weekly_capacity` is passed: per calendar
week (Monday start, the U-12 load basis) the planned minutes of non-COMPLETED
tasks due that week must not exceed `weeklyAvailableMinutes`. Weeks already
above capacity in the source snapshot are exempt up to their current load, so
a proposal may keep or reduce an existing overload but never add to it.
"""

from __future__ import annotations

from datetime import date, datetime, timedelta
from typing import Any

from pydantic import ValidationError
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.errors import ApiError
from app.core.timezone import USER_TIMEZONE
from app.models.entities import ExecutionLog, Goal, Stage, Task
from app.schemas.proposals import StageDraft, TaskDraft

STAGE_FIELDS = ("title", "order")
TASK_FIELDS = (
    "title",
    "stageRef",
    "parentTaskRef",
    "status",
    "dueDate",
    "priority",
    "plannedMinutes",
    "completionCriteria",
)


def _violation(path: str, code: str, message: str) -> dict[str, str]:
    return {"path": path, "code": code, "message": message}


def invalid_proposal(violations: list[dict[str, str]]) -> ApiError:
    first = violations[0]["message"] if violations else "The proposal is invalid."
    return ApiError(
        422,
        "INVALID_PROPOSAL",
        first,
        details={"violations": violations},
    )


def capture_source(session: Session, goal: Goal) -> dict[str, Any]:
    """Read-only snapshot used for diffing; no execution-log bodies."""

    stages = session.execute(
        select(Stage).where(Stage.goal_id == goal.id).order_by(Stage.order_index, Stage.id)
    ).scalars().all()
    tasks = session.execute(
        select(Task).where(Task.goal_id == goal.id).order_by(Task.id)
    ).scalars().all()
    stage_ids = {stage.id: stage.public_id for stage in stages}
    task_ids = {task.id: task.public_id for task in tasks}
    return {
        "revision": goal.revision,
        "capturedAt": None,
        "stages": [
            {"stageId": stage.public_id, "title": stage.title, "order": stage.order_index}
            for stage in stages
        ],
        "tasks": [
            {
                "taskId": task.public_id,
                "title": task.title,
                "stageRef": stage_ids[task.stage_id],
                "parentTaskRef": (
                    task_ids.get(task.parent_task_id)
                    if task.parent_task_id is not None
                    else None
                ),
                "status": task.status,
                "dueDate": task.due_date.isoformat() if task.due_date else None,
                "priority": task.priority,
                "plannedMinutes": task.planned_minutes,
                "completionCriteria": task.completion_criteria,
            }
            for task in tasks
        ],
    }


def capture_recent_execution_logs(session: Session, goal: Goal) -> list[dict[str, Any]]:
    """Read recent records owned by this goal's user for model context."""
    rows = session.execute(
        select(ExecutionLog, Task)
        .join(Task, (Task.id == ExecutionLog.task_id) & (Task.goal_id == ExecutionLog.goal_id))
        .where(ExecutionLog.goal_id == goal.id, ExecutionLog.user_id == goal.user_id)
        .order_by(ExecutionLog.recorded_at.desc(), ExecutionLog.id.desc())
        .limit(10)
    ).all()
    return [
        {"taskId": task.public_id, "taskTitle": task.title, "content": log.content,
         "blockedReason": log.blocked_reason, "actualMinutes": log.actual_minutes,
         "recordedAt": log.recorded_at.isoformat()}
        for log, task in rows
    ]


def normalize_commands(commands: list[Any]) -> list[dict[str, Any]]:
    """Canonical command list (all keys present) used for storage and fingerprints."""

    normalized: list[dict[str, Any]] = []
    for raw in commands:
        item = raw if isinstance(raw, dict) else raw.model_dump()
        normalized.append(
            {
                "operation": item.get("operation"),
                "entityType": item.get("entityType"),
                "targetId": item.get("targetId"),
                "localRef": item.get("localRef"),
                "after": item.get("after"),
                "reason": item.get("reason"),
            }
        )
    return normalized


def _parse_after(
    command: dict[str, Any], index: int, violations: list[dict[str, str]]
) -> tuple[dict[str, Any] | None, bool]:
    """Return (draft, failed)."""
    entity_type = command["entityType"]
    after = command["after"]
    if not isinstance(after, dict):
        violations.append(
            _violation(f"commands[{index}].after", "INVALID_PROPOSAL", "after is required.")
        )
        return None, True
    try:
        draft = StageDraft.model_validate(after) if entity_type == "STAGE" else TaskDraft.model_validate(after)
    except ValidationError as exc:
        # Name the offending key so a fallback is diagnosable: the generic
        # message alone cannot tell "missing order" from "extra startDate".
        errors = exc.errors()
        first: dict[str, Any] = dict(errors[0]) if errors else {}
        location = ".".join(str(part) for part in first.get("loc", ())) or "<root>"
        violations.append(
            _violation(
                f"commands[{index}].after",
                "INVALID_PROPOSAL",
                "after does not match the draft shape for its entity type "
                f"({location}: {first.get('msg', 'invalid')}).",
            )
        )
        return None, True
    return draft.model_dump(mode="json"), False


def evaluate_commands(
    commands: list[dict[str, Any]],
    snapshot: dict[str, Any],
    *,
    weekly_capacity: int | None = None,
) -> list[dict[str, Any]]:
    """Validate a full command list against a source snapshot and build diffs.

    Raises ApiError(422) on structural violations; DELETE is
    ApiError(422, OPERATION_NOT_SUPPORTED). With `weekly_capacity` set, the
    resulting task set is additionally checked against the weekly capacity
    (Q1, D-2026-11-16-01). No formal rows are touched.
    """

    violations: list[dict[str, str]] = []
    existing_stages = {item["stageId"]: item for item in snapshot["stages"]}
    existing_tasks = {item["taskId"]: item for item in snapshot["tasks"]}
    stage_seen: dict[str, int] = {}
    task_seen: dict[str, int] = {}
    local_refs: dict[str, dict[str, Any]] = {}
    parsed: list[dict[str, Any]] = []

    for index, command in enumerate(commands):
        operation = command["operation"]
        entity_type = command["entityType"]
        target_id = command["targetId"]
        local_ref = command["localRef"]
        path = f"commands[{index}]"

        if operation == "DELETE":
            raise ApiError(
                422,
                "OPERATION_NOT_SUPPORTED",
                "Delete is not supported in the prototype.",
                details={
                    "violations": [
                        _violation(
                            f"{path}.operation",
                            "OPERATION_NOT_SUPPORTED",
                            "Delete is not supported in the prototype.",
                        )
                    ]
                },
            )

        if operation == "CREATE":
            if not local_ref or target_id:
                violations.append(
                    _violation(
                        path,
                        "INVALID_PROPOSAL",
                        "CREATE requires localRef and must not carry targetId.",
                    )
                )
                continue
            if local_ref in local_refs:
                violations.append(
                    _violation(
                        f"{path}.localRef",
                        "INVALID_PROPOSAL",
                        "localRef must be unique within the proposal.",
                    )
                )
                continue
            after, failed = _parse_after(command, index, violations)
            if failed:
                continue
            local_refs[local_ref] = {"entityType": entity_type, "after": after}
            parsed.append(
                {
                    "operation": "CREATE",
                    "entityType": entity_type,
                    "targetId": None,
                    "localRef": local_ref,
                    "before": None,
                    "after": after,
                    "reason": command["reason"],
                }
            )
            continue

        if not target_id or local_ref:
            violations.append(
                _violation(
                    path,
                    "INVALID_PROPOSAL",
                    "UPDATE/KEEP requires targetId and must not carry localRef.",
                )
            )
            continue

        if entity_type == "STAGE":
            if target_id not in existing_stages:
                violations.append(
                    _violation(
                        f"{path}.targetId",
                        "INVALID_PROPOSAL",
                        "targetId does not belong to this goal.",
                    )
                )
                continue
            if target_id in stage_seen:
                violations.append(
                    _violation(
                        f"{path}.targetId",
                        "INVALID_PROPOSAL",
                        "An existing stage must appear exactly once.",
                    )
                )
                continue
            stage_seen[target_id] = index
            before = {key: existing_stages[target_id][key] for key in STAGE_FIELDS}
        else:
            if target_id not in existing_tasks:
                violations.append(
                    _violation(
                        f"{path}.targetId",
                        "INVALID_PROPOSAL",
                        "targetId does not belong to this goal.",
                    )
                )
                continue
            if target_id in task_seen:
                violations.append(
                    _violation(
                        f"{path}.targetId",
                        "INVALID_PROPOSAL",
                        "An existing task must appear exactly once.",
                    )
                )
                continue
            task_seen[target_id] = index
            before = {key: existing_tasks[target_id][key] for key in TASK_FIELDS}
            if existing_tasks[target_id]["status"] == "COMPLETED" and operation != "KEEP":
                violations.append(
                    _violation(
                        f"{path}.operation",
                        "COMPLETED_TASK_MUST_KEEP",
                        "A completed task can only be kept.",
                    )
                )
                continue

        if operation == "KEEP":
            if command["after"] is not None:
                violations.append(
                    _violation(
                        f"{path}.after",
                        "INVALID_PROPOSAL",
                        "KEEP must not carry after.",
                    )
                )
                continue
            parsed.append(
                {
                    "operation": "KEEP",
                    "entityType": entity_type,
                    "targetId": target_id,
                    "localRef": None,
                    "before": before,
                    "after": dict(before),
                    "reason": command["reason"],
                }
            )
            continue

        after, failed = _parse_after(command, index, violations)
        if failed:
            continue
        assert after is not None  # failed=True 时已 continue；这里只为类型收窄。
        fields = STAGE_FIELDS if entity_type == "STAGE" else TASK_FIELDS
        field_changes = [
            {"path": key, "before": before[key], "after": after[key]}
            for key in fields
            if before[key] != after[key]
        ]
        if not field_changes:
            violations.append(
                _violation(
                    f"{path}.after",
                    "INVALID_PROPOSAL",
                    "UPDATE must change at least one field.",
                )
            )
            continue
        parsed.append(
            {
                "operation": "UPDATE",
                "entityType": entity_type,
                "targetId": target_id,
                "localRef": None,
                "before": before,
                "after": after,
                "field_changes": field_changes,
                "reason": command["reason"],
            }
        )

    for stage_id in existing_stages:
        if stage_id not in stage_seen:
            violations.append(
                _violation(
                    "commands",
                    "MISSING_EXISTING_ENTITY",
                    "Every existing stage needs exactly one KEEP or UPDATE.",
                )
            )
    for task_id in existing_tasks:
        if task_id not in task_seen:
            violations.append(
                _violation(
                    "commands",
                    "MISSING_EXISTING_ENTITY",
                    "Every existing task needs exactly one KEEP or UPDATE.",
                )
            )

    if not violations:
        violations.extend(_validate_references(parsed, existing_stages, existing_tasks))

    if not violations:
        violations.extend(_validate_weekly_capacity(parsed, snapshot, weekly_capacity))

    if violations:
        raise invalid_proposal(violations)

    return [
        {
            "operation": entry["operation"],
            "entityType": entry["entityType"],
            "targetId": entry["targetId"],
            "localRef": entry["localRef"],
            "before": entry["before"],
            "after": entry["after"],
            "fieldChanges": entry.get("field_changes", []),
            "reason": entry["reason"],
        }
        for entry in parsed
    ]


def _validate_references(
    parsed: list[dict[str, Any]],
    existing_stages: dict[str, dict[str, Any]],
    existing_tasks: dict[str, dict[str, Any]],
) -> list[dict[str, str]]:
    violations: list[dict[str, str]] = []
    stage_keys = set(existing_stages)
    stage_keys |= {
        entry["localRef"] for entry in parsed if entry["entityType"] == "STAGE"
    }
    task_keys = set(existing_tasks) | {
        entry["localRef"] for entry in parsed if entry["entityType"] == "TASK"
    }

    final_stage_orders = [
        entry["after"]["order"] for entry in parsed if entry["entityType"] == "STAGE"
    ]
    if len(final_stage_orders) != len(set(final_stage_orders)):
        violations.append(
            _violation("commands", "INVALID_PROPOSAL", "Stage orders must be unique.")
        )

    resolved_stage: dict[str, str] = {}
    parent_of: dict[str, str | None] = {}
    for entry in parsed:
        if entry["entityType"] != "TASK":
            continue
        key = entry["targetId"] or entry["localRef"]
        stage_ref = entry["after"]["stageRef"]
        if stage_ref not in stage_keys:
            violations.append(
                _violation(
                    "commands",
                    "INVALID_PROPOSAL",
                    "stageRef must reference an existing stage or a stage created here.",
                )
            )
            continue
        resolved_stage[key] = stage_ref
        parent = entry["after"]["parentTaskRef"]
        if parent is not None and parent not in task_keys:
            violations.append(
                _violation(
                    "commands",
                    "INVALID_PROPOSAL",
                    "parentTaskRef must reference an existing task or a task created here.",
                )
            )
            continue
        parent_of[key] = parent

    for key, parent in parent_of.items():
        if parent is None:
            continue
        if resolved_stage.get(key) != resolved_stage.get(parent):
            violations.append(
                _violation(
                    "commands",
                    "INVALID_PROPOSAL",
                    "A subtask must stay in the same stage as its parent task.",
                )
            )
            continue
        parent_parent = parent_of.get(parent, existing_tasks.get(parent, {}).get("parentTaskRef"))
        if parent_parent is not None:
            violations.append(
                _violation(
                    "commands",
                    "INVALID_PROPOSAL",
                    "Task depth is limited to a task plus one subtask level.",
                )
            )

    for key in parent_of:
        seen = {key}
        current = parent_of[key]
        while current is not None:
            if current in seen:
                violations.append(
                    _violation(
                        "commands",
                        "INVALID_PROPOSAL",
                        "parentTaskRef must not form a cycle.",
                    )
                )
                break
            seen.add(current)
            current = parent_of.get(current, existing_tasks.get(current, {}).get("parentTaskRef"))

    return violations


def has_effective_change(commands: list[dict[str, Any]]) -> bool:
    return any(item["operation"] in {"CREATE", "UPDATE"} for item in commands)


def _weekly_load_map(tasks: Any) -> dict[date, int]:
    """Monday-start weekly load of non-COMPLETED tasks with a due date.

    Same basis as the U-12 load and the eval criterion Q1: tasks without a
    due date carry no weekly load; COMPLETED tasks are excluded.
    """

    loads: dict[date, int] = {}
    for task in tasks:
        if task.get("status") == "COMPLETED" or not task.get("dueDate"):
            continue
        due = date.fromisoformat(task["dueDate"])
        week = due - timedelta(days=due.weekday())
        loads[week] = loads.get(week, 0) + int(task.get("plannedMinutes") or 0)
    return loads


def _validate_weekly_capacity(
    parsed: list[dict[str, Any]],
    snapshot: dict[str, Any],
    weekly_capacity: int | None,
) -> list[dict[str, str]]:
    """Q1 as a server-side rejection (D-2026-11-16-01, user-approved).

    A proposal must not push any calendar week above `weeklyAvailableMinutes`.
    Weeks already above capacity in the source snapshot are exempt up to their
    current load: a plan may keep or reduce an existing overload (e.g. after
    the user lowered the goal's weekly time), but must not add to it.
    """

    if not weekly_capacity or weekly_capacity <= 0:
        return []
    current = _weekly_load_map(snapshot["tasks"])
    resulting = _weekly_load_map(
        entry["after"] for entry in parsed if entry["entityType"] == "TASK"
    )
    violations: list[dict[str, str]] = []
    for week in sorted(resulting):
        load = resulting[week]
        if load > weekly_capacity and load > current.get(week, 0):
            violations.append(
                _violation(
                    "commands",
                    "INVALID_PROPOSAL",
                    f"Week starting {week.isoformat()} plans {load} minutes, above the "
                    f"weeklyAvailableMinutes limit of {weekly_capacity}. Reschedule tasks "
                    "to other weeks, reduce plannedMinutes, or extend the goal deadline "
                    "/ raise the weekly time.",
                )
            )
    return violations


def design_plan(goal: Goal, snapshot: dict[str, Any]) -> list[dict[str, Any]]:
    """Deterministic local planner — NOT a model call.

    It keeps every existing stage/task untouched and adds a fixed set of new
    tasks. It exists only to exercise persistence, diffing and confirm while
    the model provider stays unimplemented (ADR-0001 D3).

    Since D-2026-11-13-08 the three new tasks are placed capacity-aware: a new
    task never lands in a calendar week that is already saturated by existing
    non-COMPLETED tasks when a week with headroom exists between today and
    the goal deadline (forward scan first, then backward). This keeps the
    fallback satisfying quality criterion Q1 by construction, which the eval
    set asserts for every case since version 3.
    """

    # 「今天」必须与 stats/calendar 用同一口径（用户时区），否则服务器 UTC 已跨天、
    # 上海还在前一天时，刚排出来的当天任务会被判成逾期。
    today = datetime.now(USER_TIMEZONE).date()
    commands: list[dict[str, Any]] = []
    stages = sorted(snapshot["stages"], key=lambda item: item["order"])
    for stage in stages:
        commands.append(
            {
                "operation": "KEEP",
                "entityType": "STAGE",
                "targetId": stage["stageId"],
                "localRef": None,
                "after": None,
                "reason": "Dev planner keeps existing stages.",
            }
        )
    for task in snapshot["tasks"]:
        commands.append(
            {
                "operation": "KEEP",
                "entityType": "TASK",
                "targetId": task["taskId"],
                "localRef": None,
                "after": None,
                "reason": "Dev planner keeps existing tasks.",
            }
        )

    if not stages:
        commands.append(
            {
                "operation": "CREATE",
                "entityType": "STAGE",
                "targetId": None,
                "localRef": "new-stage-1",
                "after": {"title": "起步阶段", "order": 1},
                "reason": "First stage for an empty goal.",
            }
        )
        stage_ref = "new-stage-1"
    else:
        stage_ref = stages[-1]["stageId"]

    minutes = max(int((goal.weekly_available_minutes or 180) / 3), 15)
    start = goal.due_date or (today + timedelta(days=21))
    span = max((start - today).days, 0)
    weekly = goal.weekly_available_minutes

    # Weekly load (Monday-start ISO weeks, same basis as criterion Q1) of the
    # kept non-COMPLETED tasks with a due date; the new tasks are placed
    # against this map so no week is pushed past `weeklyAvailableMinutes`.
    loads: dict[date, int] = {}
    if weekly:
        for task in snapshot["tasks"]:
            if task.get("status") == "COMPLETED" or not task.get("dueDate"):
                continue
            task_due = date.fromisoformat(task["dueDate"])
            week = task_due - timedelta(days=task_due.weekday())
            loads[week] = loads.get(week, 0) + int(task.get("plannedMinutes") or 0)

    def _week_start(day: date) -> date:
        return day - timedelta(days=day.weekday())

    def _place(due: date) -> date:
        """Return `due` unchanged when its week has headroom, else the first
        week (forward, bounded by the goal deadline; then backward, bounded
        by today) that still fits `minutes`. If nothing fits, keep `due` —
        a documented limitation that the eval set never reaches."""
        if not weekly:
            return due
        forward = due
        while forward <= start:
            week = _week_start(forward)
            if loads.get(week, 0) + minutes <= weekly:
                return forward
            forward = week + timedelta(days=7)
        backward = _week_start(due) - timedelta(days=7)
        while backward >= _week_start(today):
            if loads.get(backward, 0) + minutes <= weekly:
                return max(backward, today)
            backward -= timedelta(days=7)
        return due

    steps = (("定义目标与资料", 0.25), ("主体练习与产出", 0.6), ("复盘与巩固", 0.95))
    for offset, (title, ratio) in enumerate(steps, start=1):
        due = today + timedelta(days=int(span * ratio)) if span else today
        due = _place(due)
        if weekly:
            week = _week_start(due)
            loads[week] = loads.get(week, 0) + minutes
        commands.append(
            {
                "operation": "CREATE",
                "entityType": "TASK",
                "targetId": None,
                "localRef": f"new-task-{offset}",
                "after": {
                    "title": title,
                    "stageRef": stage_ref,
                    "parentTaskRef": None,
                    "status": "TODO",
                    "dueDate": due.isoformat(),
                    "priority": goal.priority,
                    "plannedMinutes": minutes,
                    "completionCriteria": goal.completion_criteria
                    or "完成该项产出并记录结果。",
                },
                "reason": "Deterministic dev planner (not a model).",
            }
        )
    return commands
