"""Task status / field edits and execution-log writes.

D-2026-11-03-13 (DEC-01 … DEC-07) and D-2026-11-04-36 (field-level task edits).
Local development only. Every read and write is scoped to the session user via
`goals.user_id`; the client never supplies `userId`. Task updates, execution-log
appends and U-10 corrections bump `goals.revision` in the same transaction and
write a `goal_audits` row. Appends are append-only; correction is limited to the
log owner, a configurable window and two fields.
"""

from __future__ import annotations

import hashlib
import json
from datetime import UTC, datetime, timedelta
from typing import cast
from uuid import UUID

from fastapi import APIRouter, Depends, Header, Request
from fastapi.encoders import jsonable_encoder
from fastapi.responses import JSONResponse
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError

from app.api.deps import require_user, require_user_with_csrf
from app.core.db import session_scope
from app.core.errors import ApiError
from app.models.entities import ExecutionLog, Goal, GoalAudit, Stage, Task, User
from app.schemas.goals import TaskOut
from app.schemas.tasks import (
    ExecutionLogCorrectRequest,
    ExecutionLogCorrectResponse,
    ExecutionLogCreateRequest,
    ExecutionLogCreateResponse,
    ExecutionLogListResponse,
    ExecutionLogOut,
    TaskStatusUpdateRequest,
    TaskStatusUpdateResponse,
)

router = APIRouter(prefix="/tasks", tags=["tasks"])

NOT_FOUND = "The task does not exist."

# DEC-01: deliberately smaller than the full U-03 matrix.
ALLOWED_TRANSITIONS: dict[str, frozenset[str]] = {
    "TODO": frozenset({"IN_PROGRESS", "BLOCKED"}),
    "IN_PROGRESS": frozenset({"TODO", "BLOCKED", "COMPLETED"}),
    "BLOCKED": frozenset({"TODO", "IN_PROGRESS"}),
    "COMPLETED": frozenset({"TODO"}),  # explicit REOPEN only
}

IDEMPOTENCY_KEY_REUSED = "This Idempotency-Key was already used with a different request body."


def _source_version(revision: int) -> str:
    return f"sv-{revision}"


def _iso(value: datetime | None) -> str | None:
    return value.isoformat() if value is not None else None


def _violation(path: str, code: str, message: str) -> ApiError:
    return ApiError(
        422,
        "INVALID_REQUEST",
        "The task update violates the approved transition matrix.",
        details={"violations": [{"path": path, "code": code, "message": message}]},
    )


def _parse_source_version(raw: str) -> int:
    prefix = "sv-"
    if not raw.startswith(prefix) or not raw[len(prefix):].isdigit():
        raise _violation(
            "sourceVersion", "INVALID_SOURCE_VERSION", "sourceVersion must be an sv-<revision> token."
        )
    return int(raw[len(prefix):])


def _idempotency_key(raw: str | None) -> str:
    if not raw:
        raise ApiError(
            400, "MISSING_IDEMPOTENCY_KEY", "The Idempotency-Key header is required."
        )
    try:
        return str(UUID(raw))
    except ValueError:
        raise ApiError(
            400, "MALFORMED_REQUEST", "The Idempotency-Key header must be a UUID."
        ) from None


def _owned_task(session, task_public_id: str, user: User) -> tuple[Task, Goal]:
    task = session.execute(
        select(Task).where(Task.public_id == task_public_id)
    ).scalar_one_or_none()
    if task is None:
        raise ApiError(404, "RESOURCE_NOT_FOUND", NOT_FOUND)
    goal = session.execute(
        select(Goal).where(Goal.id == task.goal_id, Goal.user_id == user.id)
    ).scalar_one_or_none()
    if goal is None:
        raise ApiError(404, "RESOURCE_NOT_FOUND", NOT_FOUND)
    return task, goal


def _lock_goal(session, goal_id: int, user_id: int) -> Goal:
    # `_owned_task` may already have this Goal in the identity map with a stale
    # revision; after waiting on the row lock we must re-read the committed value.
    goal = session.execute(
        select(Goal)
        .where(Goal.id == goal_id, Goal.user_id == user_id)
        .with_for_update()
        .execution_options(populate_existing=True)
    ).scalar_one_or_none()
    if goal is None:
        raise ApiError(404, "RESOURCE_NOT_FOUND", NOT_FOUND)
    return goal


def _task_out(session, task: Task, goal: Goal) -> TaskOut:
    stage_public_id = session.execute(
        select(Stage.public_id).where(Stage.id == task.stage_id)
    ).scalar_one()
    parent_public_id = None
    if task.parent_task_id is not None:
        parent_public_id = session.execute(
            select(Task.public_id).where(Task.id == task.parent_task_id)
        ).scalar_one_or_none()
    return TaskOut(
        taskId=task.public_id,
        goalId=goal.public_id,
        stageId=stage_public_id,
        parentTaskId=parent_public_id,
        title=task.title,
        status=task.status,
        dueDate=task.due_date,
        priority=task.priority,
        plannedMinutes=task.planned_minutes,
        completionCriteria=task.completion_criteria,
    )


def _log_out(log: ExecutionLog, task: Task, goal: Goal) -> ExecutionLogOut:
    return ExecutionLogOut(
        logId=log.public_id,
        taskId=task.public_id,
        goalId=goal.public_id,
        actualMinutes=log.actual_minutes,
        content=log.content,
        blockedReason=log.blocked_reason,
        recordedAt=log.recorded_at,
        createdAt=log.created_at,
    )


def _owned_log(session, task: Task, log_public_id: str, user: User) -> ExecutionLog:
    log = session.execute(
        select(ExecutionLog).where(ExecutionLog.public_id == log_public_id)
    ).scalar_one_or_none()
    # Ownership is checked through the task goal; a foreign log is a 404.
    if log is None or log.task_id != task.id or log.user_id != user.id:
        raise ApiError(404, "RESOURCE_NOT_FOUND", "The execution log does not exist.")
    return log


def _fingerprint(task_id: str, payload: ExecutionLogCreateRequest) -> str:
    body = {
        "taskId": task_id,
        "actualMinutes": payload.actualMinutes,
        "content": payload.content,
        "blockedReason": payload.blockedReason,
        "recordedAt": _iso(payload.recordedAt),
    }
    encoded = json.dumps(body, sort_keys=True, separators=(",", ":"), ensure_ascii=False)
    return hashlib.sha256(encoded.encode("utf-8")).hexdigest()


def _replay(log: ExecutionLog, task: Task, goal: Goal) -> JSONResponse:
    return JSONResponse(
        status_code=200,
        content=jsonable_encoder(
            ExecutionLogCreateResponse(
                log=_log_out(log, task, goal),
                sourceVersion=_source_version(log.source_version or goal.revision),
                replayed=True,
            )
        ),
    )


def _task_snapshot(task: Task) -> dict[str, object]:
    return {
        "title": task.title,
        "status": task.status,
        "completedAt": _iso(task.completed_at),
        "dueDate": task.due_date.isoformat() if task.due_date is not None else None,
        "priority": task.priority,
        "plannedMinutes": task.planned_minutes,
        "completionCriteria": task.completion_criteria,
    }


@router.patch("/{taskId}", response_model=TaskStatusUpdateResponse)
def update_task_status(
    taskId: str,
    payload: TaskStatusUpdateRequest,
    request: Request,
    user: User = Depends(require_user_with_csrf),
):
    """Partial task update: status transition and/or field-level edits.

    `sourceVersion` is always required. At least one mutable field must be
    present; explicit `null` clears `dueDate`, while `title`, `status`,
    `priority`, `plannedMinutes` and `completionCriteria` cannot be cleared.
    """

    changes = payload.model_dump(exclude_unset=True, exclude={"sourceVersion"})
    if not changes:
        raise _violation("sourceVersion", "NO_CHANGE", "No task field was provided.")
    for field in ("title", "status", "priority", "plannedMinutes", "completionCriteria"):
        if field in changes and changes[field] is None:
            raise _violation(field, "INVALID_VALUE", f"{field} cannot be cleared.")
    if "title" in changes:
        stripped = cast(str, changes["title"]).strip()
        if not stripped:
            raise _violation("title", "INVALID_VALUE", "title must not be blank.")
        changes["title"] = stripped
    if "status" in changes and changes["status"] not in ALLOWED_TRANSITIONS:
        raise _violation("status", "INVALID_STATUS", "status is not one of the four task states.")

    with session_scope(request.app.state.session_factory) as session:
        task, _ = _owned_task(session, taskId, user)
        goal = _lock_goal(session, task.goal_id, user.id)

        expected = _parse_source_version(payload.sourceVersion)
        if expected != goal.revision:
            raise ApiError(
                409,
                "SOURCE_VERSION_CONFLICT",
                "The task sourceVersion does not match the current goal revision.",
                details={"sourceVersion": payload.sourceVersion},
            )

        old_status = task.status
        new_status = payload.status
        status_changed = new_status is not None

        if status_changed:
            if new_status == old_status:
                raise _violation(
                    "status", "ILLEGAL_STATUS_TRANSITION", "The task is already in that status."
                )
            if new_status not in ALLOWED_TRANSITIONS[old_status]:
                raise _violation(
                    "status",
                    "ILLEGAL_STATUS_TRANSITION",
                    f"{old_status} -> {new_status} is not an approved transition.",
                )
        else:
            provided = [
                field
                for field in ("title", "dueDate", "priority", "plannedMinutes", "completionCriteria")
                if field in changes
            ]
            if not provided:
                raise _violation("sourceVersion", "NO_CHANGE", "No task field was provided.")
            current = {
                "title": task.title,
                "dueDate": task.due_date,
                "priority": task.priority,
                "plannedMinutes": task.planned_minutes,
                "completionCriteria": task.completion_criteria,
            }
            if all(current[field] == changes[field] for field in provided):
                raise _violation(
                    "sourceVersion", "NO_CHANGE", "The provided fields are unchanged."
                )

        before = _task_snapshot(task)
        now = datetime.now(UTC)
        if status_changed:
            task.status = cast(str, new_status)
            if new_status == "COMPLETED":
                task.completed_at = now
            elif old_status == "COMPLETED":
                task.completed_at = None
        if "dueDate" in changes:
            task.due_date = payload.dueDate
        if "title" in changes:
            task.title = cast(str, changes["title"])
        if "priority" in changes:
            task.priority = cast(str, payload.priority)
        if "plannedMinutes" in changes:
            task.planned_minutes = cast(int, payload.plannedMinutes)
        if "completionCriteria" in changes:
            task.completion_criteria = cast(str, payload.completionCriteria)

        revision_before = goal.revision
        goal.revision = revision_before + 1
        session.add(
            GoalAudit(
                user_id=user.id,
                goal_id=goal.id,
                entity_type="TASK",
                entity_public_id=task.public_id,
                operation="REOPEN"
                if status_changed and old_status == "COMPLETED"
                else "UPDATE",
                before_snapshot=before,
                after_snapshot=_task_snapshot(task),
                source_version_before=revision_before,
                source_version_after=goal.revision,
                actor="USER",
            )
        )
        session.commit()
        session.refresh(task)

        return TaskStatusUpdateResponse(
            task=_task_out(session, task, goal), sourceVersion=_source_version(goal.revision)
        )


@router.get("/{taskId}/execution-logs", response_model=ExecutionLogListResponse)
def list_execution_logs(
    taskId: str,
    request: Request,
    user: User = Depends(require_user),
) -> ExecutionLogListResponse:
    with session_scope(request.app.state.session_factory) as session:
        task, goal = _owned_task(session, taskId, user)
        logs = session.execute(
            select(ExecutionLog)
            .where(ExecutionLog.task_id == task.id, ExecutionLog.user_id == user.id)
            .order_by(ExecutionLog.recorded_at.desc(), ExecutionLog.id.desc())
        ).scalars().all()
        return ExecutionLogListResponse(items=[_log_out(log, task, goal) for log in logs])


@router.post(
    "/{taskId}/execution-logs",
    status_code=201,
    response_model=ExecutionLogCreateResponse,
)
def create_execution_log(
    taskId: str,
    payload: ExecutionLogCreateRequest,
    request: Request,
    user: User = Depends(require_user_with_csrf),
    idempotency_key: str | None = Header(default=None, alias="Idempotency-Key"),
):
    key = _idempotency_key(idempotency_key)
    fingerprint = _fingerprint(taskId, payload)

    with session_scope(request.app.state.session_factory) as session:
        task, _ = _owned_task(session, taskId, user)

        existing = session.execute(
            select(ExecutionLog).where(
                ExecutionLog.user_id == user.id,
                ExecutionLog.task_id == task.id,
                ExecutionLog.idempotency_key == key,
            )
        ).scalar_one_or_none()
        if existing is not None:
            if existing.request_fingerprint != fingerprint:
                raise ApiError(409, "IDEMPOTENCY_KEY_REUSED", IDEMPOTENCY_KEY_REUSED)
            return _replay(existing, task, cast(Goal, session.get(Goal, task.goal_id)))

        goal = _lock_goal(session, task.goal_id, user.id)
        now = datetime.now(UTC)
        revision_before = goal.revision

        log = ExecutionLog(
            user_id=user.id,
            goal_id=goal.id,
            task_id=task.id,
            actual_minutes=payload.actualMinutes,
            content=payload.content,
            blocked_reason=payload.blockedReason,
            recorded_at=now,
            idempotency_key=key,
            request_fingerprint=fingerprint,
            source_version=revision_before + 1,
        )
        session.add(log)
        try:
            session.flush()
        except IntegrityError:
            session.rollback()
            existing = session.execute(
                select(ExecutionLog).where(
                    ExecutionLog.user_id == user.id,
                    ExecutionLog.task_id == task.id,
                    ExecutionLog.idempotency_key == key,
                )
            ).scalar_one_or_none()
            if existing is None:
                raise
            if existing.request_fingerprint != fingerprint:
                raise ApiError(409, "IDEMPOTENCY_KEY_REUSED", IDEMPOTENCY_KEY_REUSED) from None
            goal = cast(Goal, session.get(Goal, task.goal_id))
            return _replay(existing, task, goal)

        goal.revision = revision_before + 1
        session.add(
            GoalAudit(
                user_id=user.id,
                goal_id=goal.id,
                entity_type="EXECUTION_LOG",
                entity_public_id=log.public_id,
                operation="LOG",
                before_snapshot=None,
                after_snapshot={
                    "actualMinutes": payload.actualMinutes,
                    "content": payload.content,
                    "blockedReason": payload.blockedReason,
                    "recordedAt": _iso(now),
                    "clientRecordedAt": _iso(payload.recordedAt),
                },
                source_version_before=revision_before,
                source_version_after=goal.revision,
                actor="USER",
            )
        )
        session.commit()
        session.refresh(log)

        return JSONResponse(
            status_code=201,
            content=jsonable_encoder(
                ExecutionLogCreateResponse(
                    log=_log_out(log, task, goal),
                    sourceVersion=_source_version(goal.revision),
                    replayed=False,
                )
            ),
        )


@router.patch(
    "/{taskId}/execution-logs/{logId}",
    response_model=ExecutionLogCorrectResponse,
)
def correct_execution_log(
    taskId: str,
    logId: str,
    payload: ExecutionLogCorrectRequest,
    request: Request,
    user: User = Depends(require_user_with_csrf),
):
    """U-10 (D-2026-11-04-10): narrow correction, owner-only and time-boxed.

    Only `actualMinutes` and the note (`content`) are editable; `extra="forbid"`
    rejects every other field with `422 INVALID_REQUEST`. A log older than
    `EXECUTION_LOG_EDIT_WINDOW_HOURS` cannot be corrected. Each successful
    correction bumps the goal revision and writes an audited `UPDATE`.
    """

    window = request.app.state.settings.execution_log_edit_window_hours

    with session_scope(request.app.state.session_factory) as session:
        task, _ = _owned_task(session, taskId, user)
        log = _owned_log(session, task, logId, user)
        goal = _lock_goal(session, task.goal_id, user.id)

        created_at = log.created_at
        if created_at.tzinfo is None:
            created_at = created_at.replace(tzinfo=UTC)
        if datetime.now(UTC) - created_at > timedelta(hours=window):
            raise ApiError(
                422,
                "INVALID_REQUEST",
                "The execution log is past its correction window.",
                details={
                    "violations": [
                        {
                            "path": "logId",
                            "code": "EDIT_WINDOW_EXPIRED",
                            "message": (
                                f"Execution logs can only be corrected within {window} "
                                "hours of creation."
                            ),
                        }
                    ]
                },
            )

        if payload.actualMinutes == log.actual_minutes and payload.content == log.content:
            raise ApiError(
                422,
                "INVALID_REQUEST",
                "The correction does not change anything.",
                details={
                    "violations": [
                        {
                            "path": "actualMinutes",
                            "code": "NO_CHANGE",
                            "message": "actualMinutes and content are unchanged.",
                        }
                    ]
                },
            )

        before = {"actualMinutes": log.actual_minutes, "content": log.content}
        revision_before = goal.revision
        log.actual_minutes = payload.actualMinutes
        log.content = payload.content
        goal.revision = revision_before + 1
        session.add(
            GoalAudit(
                user_id=user.id,
                goal_id=goal.id,
                entity_type="EXECUTION_LOG",
                entity_public_id=log.public_id,
                operation="UPDATE",
                before_snapshot=before,
                after_snapshot={
                    "actualMinutes": payload.actualMinutes,
                    "content": payload.content,
                },
                source_version_before=revision_before,
                source_version_after=goal.revision,
                actor="USER",
            )
        )
        session.commit()
        session.refresh(log)

        return ExecutionLogCorrectResponse(
            log=_log_out(log, task, goal),
            sourceVersion=_source_version(goal.revision),
        )
