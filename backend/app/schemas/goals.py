"""Request and response shapes for /api/v1/goals (camelCase JSON)."""

from __future__ import annotations

from datetime import date, datetime
from typing import Any

from pydantic import BaseModel, ConfigDict, Field


class GoalCreateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    title: str = Field(min_length=1, max_length=200)
    description: str | None = Field(default=None, max_length=2000)
    category: str | None = Field(default=None, max_length=100)
    # Priority values are still pending U-03; only the column width is enforced.
    priority: str = Field(min_length=1, max_length=32)
    dueDate: date | None = None
    weeklyAvailableMinutes: int | None = Field(default=None, ge=0)
    completionCriteria: str | None = Field(default=None, max_length=2000)
    sourceMessageId: str | None = Field(default=None, min_length=1, max_length=64)


class GoalUpdateRequest(BaseModel):
    """Partial update of user-owned goal fields (R2).

    Omitted fields stay unchanged; explicit `null` clears nullable fields.
    `title` and `priority` still describe non-null columns, so sending `null`
    for them is rejected by the route.
    """

    model_config = ConfigDict(extra="forbid")

    sourceVersion: str
    title: str | None = Field(default=None, min_length=1, max_length=200)
    description: str | None = Field(default=None, max_length=2000)
    category: str | None = Field(default=None, max_length=100)
    priority: str | None = Field(default=None, min_length=1, max_length=32)
    dueDate: date | None = None
    weeklyAvailableMinutes: int | None = Field(default=None, ge=0)
    completionCriteria: str | None = Field(default=None, max_length=2000)


class GoalOut(BaseModel):
    goalId: str
    title: str
    description: str | None
    category: str | None
    priority: str
    dueDate: date | None
    weeklyAvailableMinutes: int | None
    completionCriteria: str | None
    sourceVersion: str
    createdAt: datetime


class StageOut(BaseModel):
    stageId: str
    goalId: str
    title: str
    order: int


class TaskOut(BaseModel):
    taskId: str
    goalId: str
    stageId: str
    parentTaskId: str | None
    title: str
    status: str
    dueDate: date | None
    priority: str
    plannedMinutes: int
    completionCriteria: str


class GoalDetail(BaseModel):
    goal: GoalOut
    stages: list[StageOut]
    tasks: list[TaskOut]


class StatusCounts(BaseModel):
    TODO: int
    IN_PROGRESS: int
    BLOCKED: int
    COMPLETED: int


class GoalStats(BaseModel):
    """Read-only projection of U-12 metrics over confirmed goal data."""

    goalId: str
    sourceVersion: str
    totalTasks: int
    completedTasks: int
    # null when there are no tasks; the UI must render "—", not 0%.
    completionRate: float | None
    plannedMinutes: int
    actualMinutes: int
    # actual − planned over tasks that have execution logs; null when no logs.
    plannedActualDifference: int | None
    overdueTasks: int
    statusCounts: StatusCounts


class CalendarEvent(BaseModel):
    """A confirmed task's due date, projected into the requested timezone."""

    taskId: str
    stageId: str
    title: str
    status: str
    dueDate: date
    plannedMinutes: int
    isCompleted: bool
    # dueDate < today in the requested timezone and the task is not COMPLETED.
    isOverdue: bool
    # today <= dueDate <= today + dueSoonDays and the task is not COMPLETED (U-08).
    isDueSoon: bool


class CalendarWeek(BaseModel):
    """One Monday-based week from the U-12 schedule formula."""

    weekStart: date
    weekEnd: date
    # Sum over unfinished tasks whose dueDate falls inside this week.
    plannedMinutes: int
    # null when the goal has no weekly capacity configured.
    capacityMinutes: int | None
    # plannedMinutes / capacityMinutes, one decimal; null when capacity <= 0.
    loadRate: float | None


class GoalCalendar(BaseModel):
    """Read-only calendar projection over confirmed tasks (U-12 time rules)."""

    goalId: str
    sourceVersion: str
    timezone: str
    # "query" | "user" | "default"
    timezoneSource: str
    today: date
    events: list[CalendarEvent]
    weeks: list[CalendarWeek]
    unscheduledTaskCount: int
    # U-08 window applied to `isDueSoon`; configurable via DUE_SOON_DAYS.
    dueSoonDays: int


class GoalAuditItem(BaseModel):
    """One append-only `goal_audits` row exposed for read-only review."""

    auditId: str
    entityType: str
    entityId: str
    operation: str
    actor: str
    sourceVersionBefore: str
    sourceVersionAfter: str
    reason: str | None
    beforeSnapshot: dict[str, Any] | None
    afterSnapshot: dict[str, Any] | None
    proposalId: str | None
    confirmationId: str | None
    createdAt: datetime


class GoalAuditsOut(BaseModel):
    """Newest-first audit page for one goal; no pagination cursor yet."""

    goalId: str
    sourceVersion: str
    items: list[GoalAuditItem]
