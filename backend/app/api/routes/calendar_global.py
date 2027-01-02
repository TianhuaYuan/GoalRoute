"""Cross-goal global calendar endpoint (GoalRoute 2.0 §3.2).

Read-only, strictly user-scoped aggregation of all active goals and their
scheduled tasks within a date range, with deterministic semantic color tokens,
due badges, and weekly cross-goal portfolio load.
"""

from __future__ import annotations

import calendar as py_calendar
from collections import defaultdict
from datetime import date, datetime, timedelta
from typing import Literal, cast
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from fastapi import APIRouter, Depends, Query, Request
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import and_, func, or_, select

from app.api.deps import require_user
from app.core.db import session_scope
from app.core.errors import ApiError
from app.core.timezone import USER_TIMEZONE
from app.models.entities import ExecutionLog, Goal, Stage, Task, User
from app.services.observations import due_soon_window

router = APIRouter(prefix="/calendar", tags=["calendar"])

COLOR_TOKENS: tuple[str, ...] = (
    "accent",
    "emerald",
    "amber",
    "violet",
    "rose",
    "sky",
)

LoadLevel = Literal["normal", "warning", "overload"]


class GlobalCalendarGoal(BaseModel):
    goalId: str
    title: str
    category: str | None
    colorToken: str


class GlobalCalendarItem(BaseModel):
    taskId: str
    goalId: str
    goalTitle: str
    goalCategory: str | None
    stageId: str
    title: str
    status: str
    priority: str
    dueDate: date
    plannedMinutes: int
    actualMinutes: int
    dueBadge: str


class WeeklyPortfolioLoadItem(BaseModel):
    weekStart: date
    totalPlannedMinutes: int
    totalCapacityMinutes: int
    ratio: float
    byGoal: dict[str, int]


class CurrentWeekSummary(BaseModel):
    weekStart: date
    weekEnd: date
    plannedMinutes: int
    capacityMinutes: int
    ratio: float
    overdueCount: int
    dueTodayCount: int
    level: LoadLevel


class GlobalCalendarResponse(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    from_: date = Field(serialization_alias="from")
    to: date
    timezone: str
    goals: list[GlobalCalendarGoal]
    items: list[GlobalCalendarItem]
    weeklyPortfolioLoad: list[WeeklyPortfolioLoadItem]
    currentWeekSummary: CurrentWeekSummary


def compute_iso_week_bounds(target_date: date) -> tuple[date, date]:
    """Return ``(week_start, week_end)`` for the ISO natural week (Monday..Sunday)."""

    week_start = target_date - timedelta(days=target_date.weekday())
    week_end = week_start + timedelta(days=6)
    return week_start, week_end


def _compute_load_level(ratio: float, capacity_minutes: int) -> LoadLevel:
    if capacity_minutes <= 0:
        return "normal"
    if ratio >= 1.0:
        return "overload"
    if ratio >= 0.8:
        return "warning"
    return "normal"


def _is_goal_archived(goal: Goal) -> bool:
    if bool(getattr(goal, "archived", False)):
        return True
    status = getattr(goal, "status", None)
    return isinstance(status, str) and status.strip().upper() == "ARCHIVED"


def _resolve_timezone(raw: str | None, user: User) -> ZoneInfo:
    if raw:
        try:
            return ZoneInfo(raw)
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
                            "message": f"{raw!r} is not a valid IANA timezone.",
                        }
                    ]
                },
            ) from None
    if user.timezone:
        try:
            return ZoneInfo(user.timezone)
        except (ZoneInfoNotFoundError, ValueError):
            return USER_TIMEZONE
    return USER_TIMEZONE


def _resolve_date_range(
    from_: date | None,
    to: date | None,
    today: date,
) -> tuple[date, date]:
    if from_ is None and to is None:
        last_day = py_calendar.monthrange(today.year, today.month)[1]
        return date(today.year, today.month, 1), date(today.year, today.month, last_day)
    if from_ is not None and to is None:
        return from_, from_ + timedelta(days=30)
    if from_ is None and to is not None:
        return to - timedelta(days=30), to
    assert from_ is not None and to is not None
    if from_ > to:
        raise ApiError(
            422,
            "INVALID_REQUEST",
            "`from` must not be later than `to`.",
            details={
                "violations": [
                    {
                        "path": "from",
                        "code": "INVALID_DATE_RANGE",
                        "message": "`from` must be on or before `to`.",
                    }
                ]
            },
        )
    return from_, to


def _compute_due_badge(status: str, due_date: date, today: date, due_soon_days: int) -> str:
    if status == "COMPLETED":
        return "completed"
    if due_date < today:
        return "overdue"
    if due_date == today:
        return "due_today"
    if due_date <= today + timedelta(days=due_soon_days):
        return "due_soon"
    return "on_track"


@router.get("/global", response_model=GlobalCalendarResponse)
def get_global_calendar(
    request: Request,
    from_: date | None = Query(default=None, alias="from"),
    to: date | None = Query(default=None),
    timezone: str | None = Query(default=None),
    user: User = Depends(require_user),
) -> GlobalCalendarResponse:
    """Aggregate all active goals and tasks in [from, to] for the current user."""

    zone = _resolve_timezone(timezone, user)
    today = datetime.now(zone).date()
    current_week_start, current_week_end = compute_iso_week_bounds(today)
    range_from, range_to = _resolve_date_range(from_, to, today)
    range_week_start, _ = compute_iso_week_bounds(range_from)
    _, range_week_end = compute_iso_week_bounds(range_to)
    due_soon_days = due_soon_window(user, request.app.state.settings.due_soon_days)

    with session_scope(request.app.state.session_factory) as session:
        all_goals = session.execute(
            select(Goal)
            .where(Goal.user_id == user.id)
            .order_by(Goal.created_at.asc(), Goal.id.asc())
        ).scalars().all()
        goals = [goal for goal in all_goals if not _is_goal_archived(goal)]

        goal_by_id: dict[int, Goal] = {goal.id: goal for goal in goals}
        goal_ids = list(goal_by_id.keys())

        goal_entries = [
            GlobalCalendarGoal(
                goalId=goal.public_id,
                title=goal.title,
                category=goal.category,
                colorToken=COLOR_TOKENS[index % len(COLOR_TOKENS)],
            )
            for index, goal in enumerate(goals)
        ]

        if not goal_ids:
            return GlobalCalendarResponse(
                from_=range_from,
                to=range_to,
                timezone=str(zone),
                goals=[],
                items=[],
                weeklyPortfolioLoad=[],
                currentWeekSummary=CurrentWeekSummary(
                    weekStart=current_week_start,
                    weekEnd=current_week_end,
                    plannedMinutes=0,
                    capacityMinutes=0,
                    ratio=0.0,
                    overdueCount=0,
                    dueTodayCount=0,
                    level="normal",
                ),
            )

        tasks = session.execute(
            select(Task)
            .where(
                Task.goal_id.in_(goal_ids),
                Task.due_date.is_not(None),
                Task.due_date >= range_from,
                Task.due_date <= range_to,
            )
            .order_by(Task.due_date.asc(), Task.goal_id.asc(), Task.id.asc())
        ).scalars().all()

        # Query unfinished tasks across full ISO natural weeks (Monday..Sunday)
        # covering both the requested calendar range AND the current natural week,
        # so cross-month/cross-year boundaries never truncate weekly load and
        # `currentWeekSummary` is strictly identical to `weeklyPortfolioLoad`.
        load_tasks = session.execute(
            select(Task)
            .where(
                Task.goal_id.in_(goal_ids),
                Task.status != "COMPLETED",
                Task.due_date.is_not(None),
                or_(
                    and_(
                        Task.due_date >= range_week_start,
                        Task.due_date <= range_week_end,
                    ),
                    and_(
                        Task.due_date >= current_week_start,
                        Task.due_date <= current_week_end,
                    ),
                ),
            )
            .order_by(Task.due_date.asc(), Task.goal_id.asc(), Task.id.asc())
        ).scalars().all()

        overdue_count = int(
            session.execute(
                select(func.count(Task.id)).where(
                    Task.goal_id.in_(goal_ids),
                    Task.status != "COMPLETED",
                    Task.due_date.is_not(None),
                    Task.due_date < today,
                )
            ).scalar_one()
        )
        due_today_count = int(
            session.execute(
                select(func.count(Task.id)).where(
                    Task.goal_id.in_(goal_ids),
                    Task.status != "COMPLETED",
                    Task.due_date == today,
                )
            ).scalar_one()
        )

        stage_ids = {task.stage_id for task in tasks}
        stage_public_ids: dict[int, str] = {}
        if stage_ids:
            stage_rows = session.execute(
                select(Stage.id, Stage.public_id).where(Stage.id.in_(stage_ids))
            ).all()
            stage_public_ids = {row[0]: row[1] for row in stage_rows}

        task_ids = [task.id for task in tasks]
        actual_minutes_by_task: dict[int, int] = {}
        if task_ids:
            log_rows = session.execute(
                select(
                    ExecutionLog.task_id,
                    func.coalesce(func.sum(ExecutionLog.actual_minutes), 0),
                )
                .where(
                    ExecutionLog.user_id == user.id,
                    ExecutionLog.task_id.in_(task_ids),
                )
                .group_by(ExecutionLog.task_id)
            ).all()
            actual_minutes_by_task = {int(row[0]): int(row[1]) for row in log_rows}

    items: list[GlobalCalendarItem] = []
    for task in tasks:
        goal = goal_by_id[task.goal_id]
        due = cast(date, task.due_date)
        items.append(
            GlobalCalendarItem(
                taskId=task.public_id,
                goalId=goal.public_id,
                goalTitle=goal.title,
                goalCategory=goal.category,
                stageId=stage_public_ids.get(task.stage_id, ""),
                title=task.title,
                status=task.status,
                priority=task.priority,
                dueDate=due,
                plannedMinutes=task.planned_minutes,
                actualMinutes=actual_minutes_by_task.get(task.id, 0),
                dueBadge=_compute_due_badge(task.status, due, today, due_soon_days),
            )
        )

    week_goal_minutes: dict[date, dict[str, int]] = defaultdict(dict)
    current_week_planned = 0
    for task in load_tasks:
        goal = goal_by_id[task.goal_id]
        due = cast(date, task.due_date)
        minutes = max(0, int(task.planned_minutes))
        if range_week_start <= due <= range_week_end:
            week_start, _ = compute_iso_week_bounds(due)
            by_goal = week_goal_minutes[week_start]
            by_goal[goal.public_id] = by_goal.get(goal.public_id, 0) + minutes
        if current_week_start <= due <= current_week_end:
            current_week_planned += minutes

    total_capacity = sum(
        goal.weekly_available_minutes
        for goal in goals
        if goal.weekly_available_minutes is not None and goal.weekly_available_minutes > 0
    )

    weekly_load: list[WeeklyPortfolioLoadItem] = []
    for week_start in sorted(week_goal_minutes):
        by_goal = week_goal_minutes[week_start]
        total_planned = sum(by_goal.values())
        ratio = round(total_planned / total_capacity, 2) if total_capacity > 0 else 0.0
        weekly_load.append(
            WeeklyPortfolioLoadItem(
                weekStart=week_start,
                totalPlannedMinutes=total_planned,
                totalCapacityMinutes=total_capacity,
                ratio=ratio,
                byGoal=by_goal,
            )
        )

    current_week_ratio = (
        round(current_week_planned / total_capacity, 2) if total_capacity > 0 else 0.0
    )
    current_week_summary = CurrentWeekSummary(
        weekStart=current_week_start,
        weekEnd=current_week_end,
        plannedMinutes=current_week_planned,
        capacityMinutes=total_capacity,
        ratio=current_week_ratio,
        overdueCount=overdue_count,
        dueTodayCount=due_today_count,
        level=_compute_load_level(current_week_ratio, total_capacity),
    )

    return GlobalCalendarResponse(
        from_=range_from,
        to=range_to,
        timezone=str(zone),
        goals=goal_entries,
        items=items,
        weeklyPortfolioLoad=weekly_load,
        currentWeekSummary=current_week_summary,
    )
