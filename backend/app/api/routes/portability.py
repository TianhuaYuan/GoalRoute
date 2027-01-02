"""Portability, encrypted-free backup, integrity verification, and system audit routes.

Mounted under ``/api/v1`` as:
- ``POST /api/v1/portability/import-csv``
- ``GET  /api/v1/portability/backup.json``
- ``POST /api/v1/portability/verify-backup``
- ``GET  /api/v1/portability/system-audit``
"""

from __future__ import annotations

import json
from typing import Literal

from fastapi import APIRouter, Depends, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict, Field

from app.api.deps import require_user, require_user_with_csrf
from app.core.db import session_scope
from app.core.errors import ApiError
from app.models.entities import User
from app.services.portability_migrator import (
    MAX_BACKUP_VERIFY_BYTES,
    build_user_backup_snapshot,
    import_csv_plan,
    run_user_system_audit,
    verify_user_backup_snapshot,
)

portability_router = APIRouter(tags=["portability"])
router = portability_router


class CsvImportRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    sourceApp: Literal["auto", "ticktick", "notion", "todoist", "generic"] = "auto"
    csvText: str
    goalTitle: str | None = None
    dryRun: bool = True


class CsvPreviewTaskDto(BaseModel):
    model_config = ConfigDict(extra="forbid")

    rowNumber: int
    title: str
    stageTitle: str
    dueDate: str | None = None
    priority: str
    status: str
    plannedMinutes: int
    completionCriteria: str


class CsvImportResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    dryRun: bool
    imported: bool
    detectedSource: Literal["ticktick", "notion", "todoist", "generic"]
    goalTitle: str
    columnMapping: dict[str, str | None]
    totalRows: int
    validCount: int
    skippedCount: int
    stageNames: list[str]
    previewTasks: list[CsvPreviewTaskDto]
    warnings: list[str]
    goalId: str | None = None
    stageCount: int
    taskCount: int


class BackupCountsDto(BaseModel):
    model_config = ConfigDict(extra="forbid")

    goals: int = 0
    stages: int = 0
    tasks: int = 0
    executionLogs: int = 0
    memories: int = 0
    reviewCards: int = 0
    personalSkills: int = 0


class BackupGoalItemDto(BaseModel):
    model_config = ConfigDict(extra="forbid")

    goalId: str
    title: str
    description: str | None = None
    category: str | None = None
    priority: str
    dueDate: str | None = None
    weeklyAvailableMinutes: int | None = None
    completionCriteria: str | None = None
    revision: int
    createdAt: str
    updatedAt: str


class BackupStageItemDto(BaseModel):
    model_config = ConfigDict(extra="forbid")

    stageId: str
    goalId: str
    title: str
    orderIndex: int
    createdAt: str
    updatedAt: str


class BackupTaskItemDto(BaseModel):
    model_config = ConfigDict(extra="forbid")

    taskId: str
    goalId: str
    stageId: str
    parentTaskId: str | None = None
    title: str
    status: str
    dueDate: str | None = None
    priority: str
    plannedMinutes: int
    completionCriteria: str
    completedAt: str | None = None
    createdAt: str
    updatedAt: str


class BackupExecutionLogItemDto(BaseModel):
    model_config = ConfigDict(extra="forbid")

    logId: str
    goalId: str
    taskId: str
    actualMinutes: int
    content: str
    blockedReason: str | None = None
    recordedAt: str
    createdAt: str


class BackupMemoryItemDto(BaseModel):
    model_config = ConfigDict(extra="forbid")

    memoryId: str
    goalId: str | None = None
    kind: str
    content: str
    tags: list[str]
    confidence: float
    validFrom: str
    validTo: str | None = None
    recallCount: int
    lastRecalledAt: str | None = None
    createdAt: str


class BackupReviewCardItemDto(BaseModel):
    model_config = ConfigDict(extra="forbid")

    cardId: str
    goalId: str | None = None
    taskId: str | None = None
    front: str
    back: str
    easinessFactor: float
    intervalDays: int
    repetitions: int
    dueDate: str
    lastReviewedAt: str | None = None
    createdAt: str


class BackupPersonalSkillItemDto(BaseModel):
    model_config = ConfigDict(extra="forbid")

    skillId: str
    slug: str
    title: str
    triggerCondition: str
    strategy: str
    markdownBody: str
    enabled: bool
    confidence: float
    sourceLogCount: int
    createdAt: str
    updatedAt: str


class BackupDataDto(BaseModel):
    model_config = ConfigDict(extra="forbid")

    goals: list[BackupGoalItemDto]
    stages: list[BackupStageItemDto]
    tasks: list[BackupTaskItemDto]
    executionLogs: list[BackupExecutionLogItemDto]
    memories: list[BackupMemoryItemDto]
    reviewCards: list[BackupReviewCardItemDto]
    personalSkills: list[BackupPersonalSkillItemDto]


class BackupSnapshotResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    schemaVersion: str
    exportedAt: str
    checksumSha256: str
    counts: BackupCountsDto
    data: BackupDataDto


class BackupVerifyResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    valid: bool
    checksumMatch: bool
    schemaVersion: str | None = None
    counts: BackupCountsDto
    issues: list[str]


class SystemAuditCheckDto(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: str
    label: str
    status: Literal["ok", "warn", "info"]
    metric: str
    detail: str


class SystemAuditResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    checkedAt: str
    healthScore: int = Field(ge=0, le=100)
    summary: str
    checks: list[SystemAuditCheckDto]


@portability_router.post(
    "/portability/import-csv",
    response_model=CsvImportResponse,
)
def import_csv_route(
    body: CsvImportRequest,
    request: Request,
    user: User = Depends(require_user_with_csrf),
) -> CsvImportResponse:
    """Preview or import a multi-platform CSV task plan into a new goal."""

    with session_scope(request.app.state.session_factory) as session:
        result = import_csv_plan(
            session,
            user_id=user.id,
            source_app=body.sourceApp,
            csv_text=body.csvText,
            goal_title=body.goalTitle,
            dry_run=body.dryRun,
        )
        response = CsvImportResponse.model_validate(result)
        if not body.dryRun:
            session.commit()
    return response


@portability_router.get(
    "/portability/backup.json",
    response_model=BackupSnapshotResponse,
)
def export_backup_json_route(
    request: Request,
    user: User = Depends(require_user),
) -> JSONResponse:
    """Export the signed-in user's full secret-free backup snapshot with SHA-256 checksum."""

    with session_scope(request.app.state.session_factory) as session:
        snapshot = build_user_backup_snapshot(
            session,
            user_id=user.id,
        )
        validated = BackupSnapshotResponse.model_validate(snapshot)
    return JSONResponse(
        content=validated.model_dump(mode="json"),
        media_type="application/json",
        headers={
            "Content-Disposition": 'attachment; filename="goalroute-backup-v4.json"',
        },
    )


def _reject_json_constant(token: str) -> None:
    raise ValueError(f"Invalid JSON constant: {token}")


@portability_router.post(
    "/portability/verify-backup",
    response_model=BackupVerifyResponse,
)
async def verify_backup_route(
    request: Request,
    user: User = Depends(require_user_with_csrf),
) -> BackupVerifyResponse:
    """Verify backup schema, SHA-256 checksum, counts, referential integrity, and secret absence."""

    _ = user
    content_length = request.headers.get("content-length")
    if content_length is not None:
        try:
            declared_size = int(content_length)
        except ValueError:
            declared_size = -1
        if declared_size > MAX_BACKUP_VERIFY_BYTES:
            raise ApiError(
                413,
                "BACKUP_PAYLOAD_TOO_LARGE",
                f"Backup payload exceeds the {MAX_BACKUP_VERIFY_BYTES} byte limit.",
            )

    raw_body = await request.body()
    if len(raw_body) > MAX_BACKUP_VERIFY_BYTES:
        raise ApiError(
            413,
            "BACKUP_PAYLOAD_TOO_LARGE",
            f"Backup payload exceeds the {MAX_BACKUP_VERIFY_BYTES} byte limit.",
        )

    try:
        parsed = json.loads(
            raw_body.decode("utf-8"),
            parse_constant=_reject_json_constant,
        )
    except (UnicodeDecodeError, ValueError, RecursionError):
        raise ApiError(
            400,
            "MALFORMED_REQUEST",
            "The request body is not valid JSON.",
        ) from None

    if not isinstance(parsed, dict):
        return BackupVerifyResponse(
            valid=False,
            checksumMatch=False,
            schemaVersion=None,
            counts=BackupCountsDto(),
            issues=["Backup payload must be a JSON object."],
        )

    result = verify_user_backup_snapshot(parsed)
    return BackupVerifyResponse.model_validate(result)


@portability_router.get(
    "/portability/system-audit",
    response_model=SystemAuditResponse,
)
def system_audit_route(
    request: Request,
    user: User = Depends(require_user),
) -> SystemAuditResponse:
    """Run 6 live read-only system integrity and readiness checks for the current user."""

    with session_scope(request.app.state.session_factory) as session:
        audit = run_user_system_audit(
            session,
            user_id=user.id,
            settings=request.app.state.settings,
        )
        response = SystemAuditResponse.model_validate(audit)
    return response


__all__ = [
    "BackupCountsDto",
    "BackupDataDto",
    "BackupExecutionLogItemDto",
    "BackupGoalItemDto",
    "BackupMemoryItemDto",
    "BackupPersonalSkillItemDto",
    "BackupReviewCardItemDto",
    "BackupSnapshotResponse",
    "BackupStageItemDto",
    "BackupTaskItemDto",
    "BackupVerifyResponse",
    "CsvImportRequest",
    "CsvImportResponse",
    "CsvPreviewTaskDto",
    "SystemAuditCheckDto",
    "SystemAuditResponse",
    "export_backup_json_route",
    "import_csv_route",
    "portability_router",
    "router",
    "system_audit_route",
    "verify_backup_route",
]
