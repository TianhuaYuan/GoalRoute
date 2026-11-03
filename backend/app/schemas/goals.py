"""Request and response shapes for /api/v1/goals (camelCase JSON)."""

from __future__ import annotations

from datetime import date, datetime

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
