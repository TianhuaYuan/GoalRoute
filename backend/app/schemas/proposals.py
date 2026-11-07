"""Request/response shapes for planning attempts, proposals and confirmation.

Field names follow Contract v0.1 §3.2–§3.5 (camelCase, unknown fields rejected).
"""

from __future__ import annotations

from datetime import date, datetime
from typing import Any, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, model_validator

EntityType = Literal["STAGE", "TASK"]
DiffOperation = Literal["CREATE", "UPDATE", "DELETE", "KEEP"]
AttemptMode = Literal["INITIAL", "ADJUSTMENT"]
AttemptStatus = Literal["RUNNING", "PENDING_REVIEW", "FAILED", "TIMED_OUT", "CANCELLED"]


class PlanningAttemptRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    clientRequestId: UUID
    mode: AttemptMode
    intent: str | None = Field(default=None, max_length=2000)


class AttemptFailure(BaseModel):
    code: str
    message: str


class GenerationAttemptOut(BaseModel):
    attemptId: str
    goalId: str
    clientRequestId: str
    mode: AttemptMode
    status: AttemptStatus
    proposalId: str | None
    startedAt: datetime
    deadlineAt: datetime
    finishedAt: datetime | None
    failure: AttemptFailure | None


TraceStatus = Literal["OK", "FALLBACK", "FAILED"]


class PlanningTraceStepOut(BaseModel):
    sequence: int
    step: str
    status: TraceStatus
    provider: str | None
    durationMs: int
    detail: dict[str, Any]
    recordedAt: datetime


class PlanningTraceOut(BaseModel):
    attemptId: str
    goalId: str
    status: AttemptStatus
    provider: str | None
    mock: bool
    fallbackReason: str | None
    startedAt: datetime
    finishedAt: datetime | None
    steps: list[PlanningTraceStepOut]


class StageDraft(BaseModel):
    model_config = ConfigDict(extra="forbid")

    title: str = Field(min_length=1, max_length=200)
    order: int = Field(ge=1)


class TaskDraft(BaseModel):
    model_config = ConfigDict(extra="forbid")

    title: str = Field(min_length=1, max_length=200)
    stageRef: str = Field(min_length=1, max_length=64)
    parentTaskRef: str | None = Field(default=None, max_length=64)
    status: Literal["TODO", "IN_PROGRESS", "BLOCKED", "COMPLETED"]
    dueDate: date | None = None
    priority: str = Field(min_length=1, max_length=32)
    plannedMinutes: int = Field(ge=0)
    completionCriteria: str = Field(min_length=1, max_length=2000)


class ChangeCommandInput(BaseModel):
    """Raw command from a client or the planner.

    `after` stays a plain object here because its shape depends on entityType;
    the planning service validates it into StageDraft or TaskDraft.
    """

    model_config = ConfigDict(extra="forbid")

    operation: DiffOperation
    entityType: EntityType
    targetId: str | None = Field(default=None, max_length=64)
    localRef: str | None = Field(default=None, max_length=64)
    after: dict[str, Any] | None = None
    reason: str | None = Field(default=None, max_length=500)


class ProposalUpdateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    proposalRevision: int = Field(ge=1)
    summary: str | None = Field(default=None, max_length=2000)
    commands: list[ChangeCommandInput]


class ProposalRejectRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    proposalRevision: int = Field(ge=1)
    reason: str | None = Field(default=None, max_length=500)


class ConfirmRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    proposalRevision: int = Field(ge=1)
    sourceVersion: str = Field(min_length=1, max_length=64)
    summary: str | None = Field(default=None, max_length=2000)
    commands: list[ChangeCommandInput]


class FieldChange(BaseModel):
    path: str
    before: Any
    after: Any


class ProposalDiff(BaseModel):
    operation: DiffOperation
    entityType: EntityType
    targetId: str | None
    localRef: str | None
    before: dict[str, Any] | None
    after: dict[str, Any] | None
    fieldChanges: list[FieldChange]
    reason: str | None


class ConfirmationSummary(BaseModel):
    confirmationId: str
    status: Literal["APPLIED", "RESULT_PENDING_CHECK"]


class FormalReadbackStage(BaseModel):
    stageId: str
    title: str
    order: int


class FormalReadbackTask(BaseModel):
    taskId: str
    title: str
    stageRef: str
    parentTaskRef: str | None
    status: str
    dueDate: date | None
    priority: str
    plannedMinutes: int
    completionCriteria: str


class FormalReadback(BaseModel):
    goalId: str
    stages: list[FormalReadbackStage]
    tasks: list[FormalReadbackTask]


class ProposalOut(BaseModel):
    proposalId: str
    attemptId: str
    goalId: str
    mode: AttemptMode
    status: Literal["PENDING_REVIEW", "APPLIED", "REJECTED"]
    proposalRevision: int
    sourceVersion: str
    sourceCapturedAt: datetime
    summary: str | None
    diffs: list[ProposalDiff]
    isStale: bool
    createdAt: datetime
    updatedAt: datetime
    rejectionReason: str | None = None
    decidedAt: datetime | None = None
    confirmation: ConfirmationSummary | None


class AppliedEntity(BaseModel):
    entityType: EntityType
    operation: Literal["CREATE", "UPDATE"]
    targetId: str
    localRef: str | None = None


class SavedError(BaseModel):
    code: str
    message: str
    details: dict[str, Any] | None = None


class ConfirmationResult(BaseModel):
    confirmationId: str
    proposalId: str
    status: Literal[
        "PROCESSING",
        "APPLIED",
        "RESULT_PENDING_CHECK",
        "BUSINESS_FAILED",
        "FAILED_ROLLED_BACK",
        "INTERRUPTED_UNCERTAIN",
    ]
    replayed: bool
    appliedAt: datetime | None = None
    sourceVersion: str | None = None
    currentVersion: str | None = None
    appliedEntities: list[AppliedEntity] | None = None
    savedError: SavedError | None = None
    readback: FormalReadback | None = None
    retryAfterSeconds: int | None = None

    @model_validator(mode="after")
    def _applied_shape(self) -> "ConfirmationResult":
        if self.status == "APPLIED" and self.readback is None:
            raise ValueError("APPLIED requires a readback")
        if self.status == "RESULT_PENDING_CHECK" and self.readback is not None:
            raise ValueError("RESULT_PENDING_CHECK must not carry a readback")
        return self
