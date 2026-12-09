"""Goal routes: create, list and read one goal (local development, 2026-11-03).

Every query is filtered by the session user; the client never supplies userId.
`sourceVersion` is an opaque `sv-<revision>` token derived from goals.revision.
"""

from __future__ import annotations

from datetime import UTC, date, datetime, timedelta
from typing import cast
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from fastapi import APIRouter, Depends, Query, Request
from sqlalchemy import exists, func, select

from app.api.deps import require_user_with_csrf
from app.core.db import session_scope
from app.core.errors import ApiError
from app.core.timezone import USER_TIMEZONE
from app.models.entities import (
    TASK_STATUSES,
    AgentMessage,
    ConfirmationExecution,
    ExecutionLog,
    Goal,
    GoalAudit,
    Proposal,
    Stage,
    Task,
    User,
)
from app.schemas.goals import (
    CalendarEvent,
    CalendarWeek,
    GoalAuditItem,
    GoalAuditsOut,
    GoalCalendar,
    GoalCreateRequest,
    GoalDetail,
    GoalOut,
    GoalStats,
    GoalUpdateRequest,
    StageOut,
    StatusCounts,
    TaskOut,
)
from app.schemas.proposals import ProposalOut
from app.services.observations import due_soon_window

AUDIT_ENTITY_TYPES = ("GOAL", "STAGE", "TASK", "EXECUTION_LOG")

router = APIRouter(prefix="/goals", tags=["goals"])

NOT_FOUND = "The goal does not exist."


def _source_version(revision: int) -> str:
    return f"sv-{revision}"


def _as_utc(value: datetime | None) -> datetime | None:
    """Naive query timestamps are treated as UTC to keep comparisons stable."""

    if value is None or value.tzinfo is not None:
        return value
    return value.replace(tzinfo=UTC)


def _resolve_timezone(raw: str | None, user: User) -> tuple[ZoneInfo, str]:
    """Query value wins, then the stored user timezone, then the project default."""

    if raw:
        name, source = raw, "query"
    elif user.timezone:
        name, source = user.timezone, "user"
    else:
        name, source = "Asia/Shanghai", "default"
    try:
        return ZoneInfo(name), source
    except (ZoneInfoNotFoundError, ValueError):
        raise ApiError(
            422,
            "INVALID_REQUEST",
            "The timezone is not a valid IANA timezone.",
            details={
                "violations": [
                    {
                        "path": "timezone",
                        "code": "INVALID_TIMEZONE",
                        "message": f"{name!r} is not a valid IANA timezone.",
                    }
                ]
            },
        )


def _goal_out(goal: Goal) -> GoalOut:
    return GoalOut(
        goalId=goal.public_id,
        title=goal.title,
        description=goal.description,
        category=goal.category,
        priority=goal.priority,
        dueDate=goal.due_date,
        weeklyAvailableMinutes=goal.weekly_available_minutes,
        completionCriteria=goal.completion_criteria,
        sourceVersion=_source_version(goal.revision),
        createdAt=goal.created_at,
    )


@router.post("", status_code=201, response_model=GoalOut)
def create_goal(
    payload: GoalCreateRequest,
    request: Request,
    user: User = Depends(require_user_with_csrf),
) -> GoalOut:
    with session_scope(request.app.state.session_factory) as session:
        source_message = None
        if payload.sourceMessageId is not None:
            source_message = session.execute(select(AgentMessage).where(
                AgentMessage.public_id == payload.sourceMessageId, AgentMessage.user_id == user.id,
            ).with_for_update()).scalar_one_or_none()
            source_payload = source_message.payload if source_message else None
            action = source_payload.get('action') if isinstance(source_payload, dict) else None
            if not source_message or source_message.role != 'ASSISTANT' or not isinstance(source_payload, dict) or source_payload.get('generatedByServer') is not True or not isinstance(action, dict) or action.get('type') != 'goal_creation':
                raise ApiError(404, 'RESOURCE_NOT_FOUND', 'The goal draft does not exist.')
            existing_id = source_payload.get('createdGoalId')
            if isinstance(existing_id, str):
                if source_payload.get('createdGoalRequest') != payload.model_dump(mode='json', exclude={'sourceMessageId'}):
                    raise ApiError(409, 'DRAFT_ALREADY_USED', 'This draft already created a goal with different details.')
                existing = session.execute(select(Goal).where(Goal.public_id == existing_id, Goal.user_id == user.id)).scalar_one_or_none()
                if existing is None:
                    raise ApiError(409, 'DRAFT_ALREADY_USED', 'This draft was already used to create a goal.')
                return _goal_out(existing)
        goal = Goal(
            user_id=user.id,
            title=payload.title,
            description=payload.description,
            category=payload.category,
            priority=payload.priority,
            due_date=payload.dueDate,
            weekly_available_minutes=payload.weeklyAvailableMinutes,
            completion_criteria=payload.completionCriteria,
        )
        session.add(goal)
        session.flush()
        session.refresh(goal)
        if source_message is not None:
            stored = source_message.payload
            if isinstance(stored, dict):
                source_message.payload = {
                    **stored,
                    'createdGoalId': goal.public_id,
                    'createdGoalRequest': payload.model_dump(
                        mode='json', exclude={'sourceMessageId'}
                    ),
                }
        session.commit()
    return _goal_out(goal)


@router.get("", response_model=list[GoalOut])
def list_goals(request: Request, user: User = Depends(require_user_with_csrf)) -> list[GoalOut]:
    with session_scope(request.app.state.session_factory) as session:
        goals = session.execute(
            select(Goal)
            .where(Goal.user_id == user.id)
            .order_by(Goal.created_at.desc(), Goal.id.desc())
        ).scalars().all()
        return [_goal_out(goal) for goal in goals]


def _parse_source_version(raw: str) -> int:
    prefix = "sv-"
    if not raw.startswith(prefix) or not raw[len(prefix):].isdigit():
        raise ApiError(
            422,
            "INVALID_REQUEST",
            "sourceVersion must be an sv-<revision> token.",
            details={
                "violations": [
                    {
                        "path": "sourceVersion",
                        "code": "INVALID_SOURCE_VERSION",
                        "message": "sourceVersion must be an sv-<revision> token.",
                    }
                ]
            },
        )
    return int(raw[len(prefix):])


_GOAL_UPDATE_FIELDS = {
    "title": "title",
    "description": "description",
    "category": "category",
    "priority": "priority",
    "dueDate": "due_date",
    "weeklyAvailableMinutes": "weekly_available_minutes",
    "completionCriteria": "completion_criteria",
}


def _goal_snapshot(goal: Goal) -> dict[str, object]:
    return {
        camel: value.isoformat() if isinstance(value, date) else value
        for camel, value in (
            (camel, getattr(goal, attr)) for camel, attr in _GOAL_UPDATE_FIELDS.items()
        )
    }


@router.patch("/{goalId}", response_model=GoalOut)
def update_goal(
    goalId: str,
    payload: GoalUpdateRequest,
    request: Request,
    user: User = Depends(require_user_with_csrf),
) -> GoalOut:
    """R2: update user-owned goal fields with revision-guarded optimistic locking."""

    changes = payload.model_dump(exclude_unset=True, exclude={"sourceVersion"})
    if not changes:
        raise ApiError(
            422,
            "INVALID_REQUEST",
            "At least one editable goal field is required.",
            details={
                "violations": [
                    {
                        "path": "body",
                        "code": "NO_FIELDS",
                        "message": "Provide one of title, description, category, priority, dueDate, weeklyAvailableMinutes or completionCriteria.",
                    }
                ]
            },
        )
    for required in ("title", "priority"):
        if required in changes and changes[required] is None:
            raise ApiError(
                422,
                "INVALID_REQUEST",
                f"{required} cannot be null.",
                details={
                    "violations": [
                        {
                            "path": required,
                            "code": "NULL_NOT_ALLOWED",
                            "message": f"{required} cannot be cleared.",
                        }
                    ]
                },
            )

    with session_scope(request.app.state.session_factory) as session:
        goal = session.execute(
            select(Goal)
            .where(Goal.public_id == goalId, Goal.user_id == user.id)
            .with_for_update()
            .execution_options(populate_existing=True)
        ).scalar_one_or_none()
        if goal is None:
            raise ApiError(404, "RESOURCE_NOT_FOUND", NOT_FOUND)

        expected = _parse_source_version(payload.sourceVersion)
        if expected != goal.revision:
            raise ApiError(
                409,
                "SOURCE_VERSION_CONFLICT",
                "The goal sourceVersion does not match the current revision.",
                details={"sourceVersion": payload.sourceVersion},
            )

        before = _goal_snapshot(goal)
        applied: dict[str, object] = {}
        for camel, value in changes.items():
            attr = _GOAL_UPDATE_FIELDS[camel]
            if getattr(goal, attr) == value:
                continue
            setattr(goal, attr, value)
            applied[camel] = value
        if not applied:
            raise ApiError(
                422,
                "INVALID_REQUEST",
                "The submitted values already match the stored goal.",
                details={
                    "violations": [
                        {
                            "path": "body",
                            "code": "NO_CHANGES",
                            "message": "No submitted value differs from the stored goal.",
                        }
                    ]
                },
            )

        revision_before = goal.revision
        goal.revision = revision_before + 1
        session.add(
            GoalAudit(
                user_id=user.id,
                goal_id=goal.id,
                entity_type="GOAL",
                entity_public_id=goal.public_id,
                operation="UPDATE",
                before_snapshot=before,
                after_snapshot=_goal_snapshot(goal),
                source_version_before=revision_before,
                source_version_after=goal.revision,
                actor="USER",
            )
        )
        session.commit()
        session.refresh(goal)

    return _goal_out(goal)


@router.get("/{goalId}/stats", response_model=GoalStats)
def get_goal_stats(
    goalId: str,
    request: Request,
    user: User = Depends(require_user_with_csrf),
) -> GoalStats:
    """Read-only U-12 projection: same source as detail/list; pending proposals excluded."""

    with session_scope(request.app.state.session_factory) as session:
        goal = session.execute(
            select(Goal).where(Goal.public_id == goalId, Goal.user_id == user.id)
        ).scalar_one_or_none()
        if goal is None:
            raise ApiError(404, "RESOURCE_NOT_FOUND", NOT_FOUND)
        today = datetime.now(USER_TIMEZONE).date()
        has_log = exists(
            select(1)
            .select_from(ExecutionLog)
            .where(
                ExecutionLog.goal_id == goal.id,
                ExecutionLog.task_id == Task.id,
            )
        )
        task_rows = session.execute(
            select(
                Task.status,
                func.count(),
                func.coalesce(func.sum(Task.planned_minutes), 0),
                func.count().filter(
                    Task.due_date.is_not(None),
                    Task.due_date < today,
                    Task.status != "COMPLETED",
                ),
                func.count().filter(has_log),
                func.coalesce(func.sum(Task.planned_minutes).filter(has_log), 0),
            )
            .where(Task.goal_id == goal.id)
            .group_by(Task.status)
        ).all()
        log_row = session.execute(
            select(
                func.count(),
                func.coalesce(func.sum(ExecutionLog.actual_minutes), 0),
            ).where(ExecutionLog.goal_id == goal.id)
        ).one()

    counts = {status: 0 for status in TASK_STATUSES}
    total_tasks = 0
    planned_minutes = 0
    overdue_tasks = 0
    logged_tasks = 0
    planned_logged = 0
    for status, count, planned, overdue, logged, planned_in_logged in task_rows:
        counts[status] += count
        total_tasks += count
        planned_minutes += planned
        overdue_tasks += overdue
        logged_tasks += logged
        planned_logged += planned_in_logged
    completed_tasks = counts["COMPLETED"]
    completion_rate = completed_tasks / total_tasks if total_tasks else None
    actual_minutes = log_row[1]
    difference = actual_minutes - planned_logged if logged_tasks else None

    return GoalStats(
        goalId=goal.public_id,
        sourceVersion=_source_version(goal.revision),
        totalTasks=total_tasks,
        completedTasks=completed_tasks,
        completionRate=completion_rate,
        plannedMinutes=planned_minutes,
        actualMinutes=actual_minutes,
        plannedActualDifference=difference,
        overdueTasks=overdue_tasks,
        statusCounts=StatusCounts(**counts),
    )


@router.get("/{goalId}/calendar", response_model=GoalCalendar)
def get_goal_calendar(
    goalId: str,
    request: Request,
    timezone: str | None = Query(default=None),
    user: User = Depends(require_user_with_csrf),
) -> GoalCalendar:
    """Read-only calendar projection (U-12): due dates plus Monday-based weeks.

    Dates are stored as calendar dates, so projection only changes which day
    counts as "today" and how dates fall into weeks. Pending proposals are
    excluded because they have no confirmed tasks. `isDueSoon` applies U-08
    with the configurable `DUE_SOON_DAYS` window.
    """

    zone, timezone_source = _resolve_timezone(timezone, user)
    due_soon_days = due_soon_window(user, request.app.state.settings.due_soon_days)
    with session_scope(request.app.state.session_factory) as session:
        goal = session.execute(
            select(Goal).where(Goal.public_id == goalId, Goal.user_id == user.id)
        ).scalar_one_or_none()
        if goal is None:
            raise ApiError(404, "RESOURCE_NOT_FOUND", NOT_FOUND)
        stages = session.execute(
            select(Stage).where(Stage.goal_id == goal.id).order_by(Stage.order_index, Stage.id)
        ).scalars().all()
        tasks = session.execute(
            select(Task).where(Task.goal_id == goal.id).order_by(Task.id)
        ).scalars().all()

    stage_ids = {stage.id: stage.public_id for stage in stages}
    today = datetime.now(zone).date()
    due_soon_cutoff = today + timedelta(days=due_soon_days)
    scheduled = [task for task in tasks if task.due_date is not None]
    events = [
        CalendarEvent(
            taskId=task.public_id,
            stageId=stage_ids.get(task.stage_id, ""),
            title=task.title,
            status=task.status,
            dueDate=cast(date, task.due_date),
            plannedMinutes=task.planned_minutes,
            isCompleted=task.status == "COMPLETED",
            isOverdue=cast(date, task.due_date) < today and task.status != "COMPLETED",
            isDueSoon=(
                task.status != "COMPLETED"
                and today <= cast(date, task.due_date) <= due_soon_cutoff
            ),
        )
        for task in sorted(scheduled, key=lambda task: (task.due_date, task.id))
    ]

    week_totals: dict[date, int] = {}
    for task in scheduled:
        if task.status == "COMPLETED":
            continue
        due = cast(date, task.due_date)
        week_start = due - timedelta(days=due.weekday())
        week_totals[week_start] = week_totals.get(week_start, 0) + task.planned_minutes

    capacity = goal.weekly_available_minutes
    weeks = [
        CalendarWeek(
            weekStart=week_start,
            weekEnd=week_start + timedelta(days=6),
            plannedMinutes=planned,
            capacityMinutes=capacity,
            loadRate=round(planned / capacity, 1) if capacity and capacity > 0 else None,
        )
        for week_start, planned in sorted(week_totals.items())
    ]

    return GoalCalendar(
        goalId=goal.public_id,
        sourceVersion=_source_version(goal.revision),
        timezone=str(zone),
        timezoneSource=timezone_source,
        today=today,
        events=events,
        weeks=weeks,
        unscheduledTaskCount=len(tasks) - len(scheduled),
        dueSoonDays=due_soon_days,
    )


@router.get("/{goalId}/proposals", response_model=list[ProposalOut])
def list_goal_proposals(
    goalId: str,
    request: Request,
    status: str | None = Query(default=None),
    limit: int = Query(default=5, ge=1, le=50),
    user: User = Depends(require_user_with_csrf),
) -> list[ProposalOut]:
    """Newest-first proposal list for one goal (read-only discovery).

    The frontend needs this instead of caching `proposalId` in localStorage;
    it only reads rows the user already owns and never writes.
    """

    from app.api.routes.proposals import proposal_out

    with session_scope(request.app.state.session_factory) as session:
        goal = session.execute(
            select(Goal).where(Goal.public_id == goalId, Goal.user_id == user.id)
        ).scalar_one_or_none()
        if goal is None:
            raise ApiError(404, "RESOURCE_NOT_FOUND", NOT_FOUND)
        query = select(Proposal).where(
            Proposal.goal_id == goal.id, Proposal.user_id == user.id
        )
        if status:
            query = query.where(Proposal.status == status)
        proposals = session.execute(
            query.order_by(Proposal.created_at.desc(), Proposal.id.desc()).limit(limit)
        ).scalars().all()
        return [proposal_out(session, proposal, goal) for proposal in proposals]


@router.get("/{goalId}/audits", response_model=GoalAuditsOut)
def list_goal_audits(
    goalId: str,
    request: Request,
    since: datetime | None = Query(default=None),
    until: datetime | None = Query(default=None),
    entityType: str | None = Query(default=None),
    limit: int = Query(default=20, ge=1, le=100),
    user: User = Depends(require_user_with_csrf),
) -> GoalAuditsOut:
    """Read-only audit history for one goal: who changed what, and when.

    Rows are append-only and filtered by both goal owner and the session user,
    so a foreign goal id still yields 404. Time bounds are inclusive; a naive
    timestamp is interpreted as UTC so the database comparison stays stable.
    """

    if entityType is not None and entityType not in AUDIT_ENTITY_TYPES:
        raise ApiError(
            422,
            "INVALID_REQUEST",
            "entityType must be one of GOAL, STAGE, TASK or EXECUTION_LOG.",
            details={
                "violations": [
                    {
                        "path": "entityType",
                        "code": "INVALID_ENTITY_TYPE",
                        "message": f"{entityType!r} is not a supported audit entity type.",
                    }
                ]
            },
        )
    start, end = _as_utc(since), _as_utc(until)
    if start is not None and end is not None and start > end:
        raise ApiError(
            422,
            "INVALID_REQUEST",
            "`since` must not be later than `until`.",
            details={
                "violations": [
                    {
                        "path": "since",
                        "code": "INVALID_TIME_RANGE",
                        "message": "`since` must not be later than `until`.",
                    }
                ]
            },
        )

    with session_scope(request.app.state.session_factory) as session:
        goal = session.execute(
            select(Goal).where(Goal.public_id == goalId, Goal.user_id == user.id)
        ).scalar_one_or_none()
        if goal is None:
            raise ApiError(404, "RESOURCE_NOT_FOUND", NOT_FOUND)
        query = select(GoalAudit).where(
            GoalAudit.goal_id == goal.id, GoalAudit.user_id == user.id
        )
        if entityType is not None:
            query = query.where(GoalAudit.entity_type == entityType)
        if start is not None:
            query = query.where(GoalAudit.created_at >= start)
        if end is not None:
            query = query.where(GoalAudit.created_at <= end)
        audits = session.execute(
            query.order_by(GoalAudit.created_at.desc(), GoalAudit.id.desc()).limit(limit)
        ).scalars().all()

        proposal_ids = {audit.proposal_id for audit in audits if audit.proposal_id is not None}
        confirmation_ids = {
            audit.confirmation_id for audit in audits if audit.confirmation_id is not None
        }
        proposal_ids_map = {
            row.id: row.public_id
            for row in session.execute(
                select(Proposal.id, Proposal.public_id).where(Proposal.id.in_(proposal_ids))
            )
        }
        confirmation_ids_map = {
            row.id: row.public_id
            for row in session.execute(
                select(ConfirmationExecution.id, ConfirmationExecution.public_id).where(
                    ConfirmationExecution.id.in_(confirmation_ids)
                )
            )
        }

    return GoalAuditsOut(
        goalId=goal.public_id,
        sourceVersion=_source_version(goal.revision),
        items=[
            GoalAuditItem(
                auditId=audit.public_id,
                entityType=audit.entity_type,
                entityId=audit.entity_public_id,
                operation=audit.operation,
                actor=audit.actor,
                sourceVersionBefore=_source_version(audit.source_version_before),
                sourceVersionAfter=_source_version(audit.source_version_after),
                reason=audit.reason,
                beforeSnapshot=audit.before_snapshot,
                afterSnapshot=audit.after_snapshot,
                proposalId=(
                    proposal_ids_map.get(audit.proposal_id)
                    if audit.proposal_id is not None
                    else None
                ),
                confirmationId=(
                    confirmation_ids_map.get(audit.confirmation_id)
                    if audit.confirmation_id is not None
                    else None
                ),
                createdAt=audit.created_at,
            )
            for audit in audits
        ],
    )


@router.get("/{goalId}", response_model=GoalDetail)
def get_goal(
    goalId: str,
    request: Request,
    user: User = Depends(require_user_with_csrf),
) -> GoalDetail:
    with session_scope(request.app.state.session_factory) as session:
        goal = session.execute(
            select(Goal).where(Goal.public_id == goalId, Goal.user_id == user.id)
        ).scalar_one_or_none()
        if goal is None:
            raise ApiError(404, "RESOURCE_NOT_FOUND", NOT_FOUND)
        stages = session.execute(
            select(Stage)
            .where(Stage.goal_id == goal.id)
            .order_by(Stage.order_index, Stage.id)
        ).scalars().all()
        tasks = session.execute(
            select(Task)
            .where(Task.goal_id == goal.id)
            .order_by(Task.id)
        ).scalars().all()
        stage_ids = {stage.id: stage.public_id for stage in stages}
        task_ids = {task.id: task.public_id for task in tasks}
        return GoalDetail(
            goal=_goal_out(goal),
            stages=[
                StageOut(
                    stageId=stage.public_id,
                    goalId=goal.public_id,
                    title=stage.title,
                    order=stage.order_index,
                )
                for stage in stages
            ],
            tasks=[
                TaskOut(
                    taskId=task.public_id,
                    goalId=goal.public_id,
                    stageId=stage_ids.get(task.stage_id, ""),
                    parentTaskId=(
                        task_ids.get(task.parent_task_id)
                        if task.parent_task_id is not None
                        else None
                    ),
                    title=task.title,
                    status=task.status,
                    dueDate=task.due_date,
                    priority=task.priority,
                    plannedMinutes=task.planned_minutes,
                    completionCriteria=task.completion_criteria,
                )
                for task in tasks
            ],
        )
