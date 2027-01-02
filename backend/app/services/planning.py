"""Source snapshots, command normalisation, server-side diffs and local deterministic planner.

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

import re
from datetime import date, datetime, timedelta
from typing import Any

from pydantic import ValidationError
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.errors import ApiError
from app.core.timezone import USER_TIMEZONE
from app.models.entities import ExecutionLog, Goal, Stage, Task
from app.schemas.proposals import StageDraft, TaskDraft
from app.services.goal_draft import (
    ParsedTaskItem,
    extract_tasks_from_text,
    parse_chinese_date,
    parse_chinese_duration,
)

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


_GENERIC_PLAN_REQUEST_RE = re.compile(
    r"^(?:请)?(?:帮我)?(?:重新)?(?:生成|制定|调整|优化|规划|排一下|安排一下|整理一下)?(?:一份|一个|这周|本周|下周)?(?:学习|工作|执行|详细)?(?:计划|方案|排期|日程)[。！!？?]*$"
)


def _clean_goal_subject(title: str | None) -> str:
    raw = (title or "").strip()
    if raw.startswith("演示 · "):
        raw = raw[len("演示 · ") :].strip()
    return (raw[:28] or "当前目标").strip()


def _build_topic_tasks(goal: Goal) -> tuple[tuple[str, float, str], ...]:
    """Build 3 concrete topic-anchored tasks tailored to the user's real goal."""
    subject = _clean_goal_subject(goal.title)
    category = (goal.category or "").strip().lower()
    combined = f"{subject} {goal.description or ''} {goal.completion_criteria or ''}"

    if category in {"健康", "health", "fitness"} or any(
        k in combined for k in ("跑步", "健身", "体能", "锻炼", "耐力", "减肥", "作息", "睡眠")
    ):
        return (
            (
                f"建立「{subject}」基础节律与首周适应训练",
                0.25,
                f"完成「{subject}」首周基础训练并记录体感与耗时。",
            ),
            (
                f"推进「{subject}」核心强度训练与状态打卡",
                0.6,
                f"按节奏完成「{subject}」主体训练并留存达标数据。",
            ),
            (
                f"评估「{subject}」阶段体能表现并调整后续配速",
                0.95,
                goal.completion_criteria or f"汇总「{subject}」阶段数据并确定下阶段节奏。",
            ),
        )

    if category in {"项目", "工程", "project", "work", "工作"} or any(
        k in combined for k in ("系统", "接口", "开发", "论文", "答辩", "毕设", "毕业设计", "压测", "部署", "架构", "项目")
    ):
        return (
            (
                f"明确「{subject}」核心交付范围与关键里程碑",
                0.25,
                f"输出「{subject}」可检查的任务拆解清单与验收口径。",
            ),
            (
                f"完成「{subject}」主体功能实现与关键路径验证",
                0.6,
                f"跑通「{subject}」核心交付物并验证关键场景无阻塞。",
            ),
            (
                f"开展「{subject}」全链路自检与成果交付总结",
                0.95,
                goal.completion_criteria or f"完成「{subject}」最终验收并归档复盘结论。",
            ),
        )

    if category in {"学习", "learning", "study"} or any(
        k in combined for k in ("学习", "备考", "考试", "考研", "雅思", "刷题", "算法", "课程", "语法", "Python", "python", "Rust", "SQL")
    ):
        return (
            (
                f"梳理「{subject}」核心知识脉络与重点清单",
                0.25,
                f"整理出「{subject}」结构化学习要点与首周练习范围。",
            ),
            (
                f"完成「{subject}」核心专题实操与进阶练习",
                0.6,
                f"独立完成「{subject}」重点题型或实战案例并记录难点。",
            ),
            (
                f"针对「{subject}」薄弱项查漏补缺并验收成果",
                0.95,
                goal.completion_criteria or f"完成「{subject}」综合自测并归档错题与心得。",
            ),
        )

    return (
        (
            f"拆解「{subject}」起步行动清单与首周交付点",
            0.25,
            f"明确「{subject}」首阶段可执行步骤并完成起步产出。",
        ),
        (
            f"推进「{subject}」核心执行环节与阶段成果沉淀",
            0.6,
            f"交付「{subject}」主体阶段产出并记录关键进展。",
        ),
        (
            f"检验「{subject}」最终达成度并整理后续改进项",
            0.95,
            goal.completion_criteria or f"核对「{subject}」达成情况并完成阶段总结。",
        ),
    )


def _extract_concrete_intent_tasks(
    goal: Goal,
    today: date,
    intent: str | None,
) -> list[ParsedTaskItem]:
    """Extract real user-specified tasks from ``intent`` (or rich multi-task ``goal.description``)."""
    if intent and intent.strip():
        cleaned_intent = intent.strip()
        if not _GENERIC_PLAN_REQUEST_RE.fullmatch(cleaned_intent):
            extracted = extract_tasks_from_text(cleaned_intent, today)
            if extracted:
                has_concrete_signal = len(extracted) >= 2 or any(
                    item.due_date is not None
                    or item.planned_minutes is not None
                    or len(item.title) >= 4
                    for item in extracted
                )
                if has_concrete_signal:
                    return extracted

    desc = (goal.description or "").strip()
    if desc and "演示数据" not in desc:
        desc_tasks = extract_tasks_from_text(desc, today)
        if len(desc_tasks) >= 2 and any(
            item.due_date is not None or item.planned_minutes is not None
            for item in desc_tasks
        ):
            return desc_tasks

    return []


def design_plan(
    goal: Goal,
    snapshot: dict[str, Any],
    intent: str | None = None,
) -> list[dict[str, Any]]:
    """Deterministic capacity-aware local planner with real Chinese task extraction.

    Keeps every existing stage/task untouched (including ``COMPLETED -> KEEP``)
    and either converts user-specified tasks extracted from ``intent`` /
    ``goal.description`` directly into scheduled commands (preserving task
    titles, parsed due dates, and durations) or generates 3 topic-anchored
    tasks tailored to the goal's real subject.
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
                "reason": "保留现有阶段结构，不破坏既有安排。",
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
                "reason": "保留现有任务及其当前进度状态。",
            }
        )

    subject = _clean_goal_subject(goal.title)
    if not stages:
        commands.append(
            {
                "operation": "CREATE",
                "entityType": "STAGE",
                "targetId": None,
                "localRef": "new-stage-1",
                "after": {"title": f"{subject} · 核心执行阶段"[:200], "order": 1},
                "reason": "为目标建立初始执行阶段。",
            }
        )
        stage_ref = "new-stage-1"
    else:
        stage_ref = stages[-1]["stageId"]

    weekly = goal.weekly_available_minutes
    start = goal.due_date or (today + timedelta(days=21))
    span = max((start - today).days, 0)

    # Weekly load (Monday-start ISO weeks, same basis as criterion Q1) of the
    # kept non-COMPLETED tasks with a due date; new tasks are placed against
    # this map so no week is pushed past `weeklyAvailableMinutes`.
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

    def _place(due: date, task_minutes: int, *, allow_beyond_start: bool = False) -> date:
        """Return ``due`` unchanged when its week has headroom, else scan for a fitting week."""
        if not weekly or weekly <= 0:
            return due
        upper = max(start, due) if allow_beyond_start else start
        forward = due
        while forward <= upper:
            week = _week_start(forward)
            if loads.get(week, 0) + task_minutes <= weekly:
                return forward
            forward = week + timedelta(days=7)
        backward = _week_start(due) - timedelta(days=7)
        while backward >= _week_start(today):
            if loads.get(backward, 0) + task_minutes <= weekly:
                return max(backward, today)
            backward -= timedelta(days=7)
        if allow_beyond_start:
            # Scan up to 8 extra weeks forward if user explicitly supplied many tasks
            extra = _week_start(upper) + timedelta(days=7)
            for _ in range(8):
                if loads.get(extra, 0) + task_minutes <= weekly:
                    return extra
                extra += timedelta(days=7)
        return due

    extracted_items = _extract_concrete_intent_tasks(goal, today, intent)
    if extracted_items:
        total_items = len(extracted_items)
        fallback_minutes = max(
            15,
            min(int((weekly or 180) / max(total_items, 3)), 90),
        )
        for offset, item in enumerate(extracted_items, start=1):
            task_minutes = item.planned_minutes if item.planned_minutes is not None else fallback_minutes
            if weekly and weekly > 0 and task_minutes > weekly:
                task_minutes = weekly
            if item.due_date is not None:
                due = _place(item.due_date, task_minutes, allow_beyond_start=True)
            else:
                ratio = offset / float(total_items + 1)
                default_due = today + timedelta(days=int(span * ratio)) if span else today
                due = _place(default_due, task_minutes, allow_beyond_start=True)
            if weekly and weekly > 0:
                wk = _week_start(due)
                loads[wk] = loads.get(wk, 0) + task_minutes
            commands.append(
                {
                    "operation": "CREATE",
                    "entityType": "TASK",
                    "targetId": None,
                    "localRef": f"new-task-{offset}",
                    "after": {
                        "title": item.title,
                        "stageRef": stage_ref,
                        "parentTaskRef": None,
                        "status": "TODO",
                        "dueDate": due.isoformat(),
                        "priority": item.priority or goal.priority,
                        "plannedMinutes": task_minutes,
                        "completionCriteria": f"按时完成「{item.title}」并核对产出结果。",
                    },
                    "reason": "根据用户描述精准抽取的具体任务与排期安排。",
                }
            )
        return commands

    minutes = max(int((weekly or 180) / 3), 15)
    topic_steps = _build_topic_tasks(goal)
    for offset, (title, ratio, criteria) in enumerate(topic_steps, start=1):
        due = today + timedelta(days=int(span * ratio)) if span else today
        due = _place(due, minutes)
        if weekly and weekly > 0:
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
                    "completionCriteria": criteria,
                },
                "reason": "结合目标主题与每周可用时间预算生成的阶段执行任务。",
            }
        )
    return commands


__all__ = [
    "ParsedTaskItem",
    "STAGE_FIELDS",
    "TASK_FIELDS",
    "capture_recent_execution_logs",
    "capture_source",
    "design_plan",
    "evaluate_commands",
    "extract_tasks_from_text",
    "has_effective_change",
    "invalid_proposal",
    "normalize_commands",
    "parse_chinese_date",
    "parse_chinese_duration",
]
