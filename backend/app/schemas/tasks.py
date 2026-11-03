"""Request and response shapes for /api/v1/tasks (camelCase JSON).

Scope is D-2026-11-03-13: status writes plus append-only execution logs.
No correction (U-10) endpoint exists.
"""

from __future__ import annotations

from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field

from app.schemas.goals import TaskOut


class TaskStatusUpdateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    status: str
    sourceVersion: str


class TaskStatusUpdateResponse(BaseModel):
    task: TaskOut
    sourceVersion: str


class ExecutionLogCreateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    actualMinutes: int = Field(ge=0)
    content: str = Field(min_length=1, max_length=2000)
    blockedReason: str | None = Field(default=None, max_length=1000)
    # Client clock is a reference only; the server time is authoritative
    # (D-2026-11-03-13 DEC-04).
    recordedAt: datetime | None = None


class ExecutionLogOut(BaseModel):
    logId: str
    taskId: str
    goalId: str
    actualMinutes: int
    content: str
    blockedReason: str | None
    recordedAt: datetime
    createdAt: datetime


class ExecutionLogCreateResponse(BaseModel):
    log: ExecutionLogOut
    sourceVersion: str
    replayed: bool


class ExecutionLogListResponse(BaseModel):
    items: list[ExecutionLogOut]
