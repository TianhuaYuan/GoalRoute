"""China statutory holiday engine & Document/Obsidian/Flomo Vault routes (GoalRoute 4.0 B9).

Mounted under ``/api/v1`` as:
- ``GET  /api/v1/calendar/china-holidays``
- ``POST /api/v1/vault/import-document``
- ``GET  /api/v1/vault/export/obsidian``
- ``POST /api/v1/vault/flomo/push``
- ``GET  /api/v1/vault/automation-blueprints``
"""

from __future__ import annotations

from datetime import datetime
from typing import Literal

from fastapi import APIRouter, Depends, Query, Request, Response
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.api.deps import require_user, require_user_with_csrf
from app.core.db import session_scope
from app.models.entities import User
from app.services.china_holidays import (
    DEFAULT_HOLIDAY_YEAR,
    MAX_HOLIDAY_YEAR,
    MIN_HOLIDAY_YEAR,
    HolidaySource,
    get_china_holidays,
)
from app.services.doc_vault import (
    DocumentFormat,
    build_automation_blueprints,
    export_obsidian_vault,
    import_document_to_vault,
    push_flomo_memo,
)

vault_holidays_router = APIRouter(tags=["vault", "holidays"])
router = vault_holidays_router


# ---------------------------------------------------------------------------
# Strict camelCase Request & Response Schemas
# ---------------------------------------------------------------------------


class ChinaHolidayDayDto(BaseModel):
    model_config = ConfigDict(extra="forbid")

    date: str
    name: str
    isOffDay: bool


class ChinaHolidayUpcomingDto(BaseModel):
    model_config = ConfigDict(extra="forbid")

    date: str
    name: str
    isOffDay: bool
    daysUntil: int
    advice: str


class ChinaHolidaysResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    year: int
    source: HolidaySource
    days: list[ChinaHolidayDayDto]
    upcoming: list[ChinaHolidayUpcomingDto]


class VaultImportDocumentRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    filename: str = Field(min_length=1, max_length=255)
    contentBase64: str | None = None
    rawText: str | None = None
    weeklyAvailableMinutes: int = Field(default=360, ge=60, le=4200)
    createGoal: bool = False
    saveFlashcardsGoalId: str | None = Field(default=None, max_length=64)

    @field_validator("filename")
    @classmethod
    def _strip_filename(cls, value: str) -> str:
        stripped = value.strip()
        if not stripped:
            raise ValueError("filename cannot be empty.")
        return stripped

    @field_validator("saveFlashcardsGoalId")
    @classmethod
    def _normalize_goal_id(cls, value: str | None) -> str | None:
        if value is None:
            return None
        stripped = value.strip()
        return stripped or None


class VaultOutlineNodeDto(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: str
    level: int
    title: str
    lineNumber: int
    childrenCount: int
    summary: str


class VaultPlanTaskDraftDto(BaseModel):
    model_config = ConfigDict(extra="forbid")

    title: str
    plannedMinutes: int
    priority: str
    completionCriteria: str
    dueDate: str


class VaultPlanStageDraftDto(BaseModel):
    model_config = ConfigDict(extra="forbid")

    title: str
    orderIndex: int
    tasks: list[VaultPlanTaskDraftDto]


class VaultFlashcardDraftDto(BaseModel):
    model_config = ConfigDict(extra="forbid")

    front: str
    back: str


class VaultImportDocumentResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    filename: str
    format: DocumentFormat
    markdown: str
    outline: list[VaultOutlineNodeDto]
    stages: list[VaultPlanStageDraftDto]
    flashcards: list[VaultFlashcardDraftDto]
    createdGoalId: str | None
    goalId: str | None
    savedFlashcardsCount: int
    cardIds: list[str]


class VaultObsidianExportResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    goalId: str | None
    filename: str
    generatedAt: datetime
    goalCount: int
    taskCount: int
    skillCount: int
    markdown: str
    mermaidGantt: str


class VaultFlomoPushRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    webhookUrl: str = Field(min_length=1, max_length=512)
    content: str = Field(min_length=1, max_length=4000)
    tags: list[str] = Field(default_factory=list, max_length=20)

    @field_validator("webhookUrl", "content")
    @classmethod
    def _strip_required(cls, value: str) -> str:
        stripped = value.strip()
        if not stripped:
            raise ValueError("Field cannot be empty.")
        return stripped


class VaultFlomoPushResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    ok: bool
    latencyMs: int
    httpStatus: int
    message: str


class VaultAutomationBlueprintsResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    baseUrl: str
    openclawSkillMd: str
    cherryStudioMcpJson: str
    n8nWebhookJson: str
    iosShortcutGuide: str


# ---------------------------------------------------------------------------
# Route Handlers
# ---------------------------------------------------------------------------


@vault_holidays_router.get(
    "/calendar/china-holidays",
    response_model=ChinaHolidaysResponse,
)
def get_china_holidays_route(
    year: int = Query(
        default=DEFAULT_HOLIDAY_YEAR,
        ge=MIN_HOLIDAY_YEAR,
        le=MAX_HOLIDAY_YEAR,
    ),
    refresh: bool = Query(default=False),
    user: User = Depends(require_user),
) -> ChinaHolidaysResponse:
    """Return China State Council statutory holidays, compensatory workdays, and 90-day advice."""

    payload = get_china_holidays(
        year=year,
        refresh=refresh,
        user_timezone=user.timezone,
    )
    return ChinaHolidaysResponse.model_validate(payload)


@vault_holidays_router.post(
    "/vault/import-document",
    response_model=VaultImportDocumentResponse,
)
def import_document_route(
    body: VaultImportDocumentRequest,
    request: Request,
    user: User = Depends(require_user_with_csrf),
) -> VaultImportDocumentResponse:
    """Convert `.docx`/`.md`/`.txt` into Markdown, PageIndex outline, staged plan & flashcards."""

    with session_scope(request.app.state.session_factory) as session:
        result = import_document_to_vault(
            session,
            user=user,
            filename=body.filename,
            content_base64=body.contentBase64,
            raw_text=body.rawText,
            weekly_available_minutes=body.weeklyAvailableMinutes,
            create_goal=body.createGoal,
            save_flashcards_goal_id=body.saveFlashcardsGoalId,
        )
        response = VaultImportDocumentResponse.model_validate(result)
        session.commit()
    return response


@vault_holidays_router.get("/vault/export/obsidian")
def export_obsidian_route(
    request: Request,
    goalId: str | None = Query(default=None),
    format: Literal["markdown", "zip"] = Query(default="markdown"),
    user: User = Depends(require_user),
) -> Response:
    """Export the authenticated user's goals, tasks, logs & SKILL.md cards as Obsidian Markdown or ZIP."""

    with session_scope(request.app.state.session_factory) as session:
        result = export_obsidian_vault(
            session,
            user=user,
            goal_public_id=goalId,
            export_format=format,
        )
        if format == "zip":
            zip_bytes = bytes(result["zipBytes"])
            return Response(
                content=zip_bytes,
                media_type="application/zip",
                headers={
                    "Content-Disposition": 'attachment; filename="goalroute-obsidian-vault.zip"'
                },
            )
        dto = VaultObsidianExportResponse.model_validate(result)
        return JSONResponse(content=dto.model_dump(mode="json"))


@vault_holidays_router.post(
    "/vault/flomo/push",
    response_model=VaultFlomoPushResponse,
)
def push_flomo_route(
    body: VaultFlomoPushRequest,
    user: User = Depends(require_user_with_csrf),
) -> VaultFlomoPushResponse:
    """Push a note with optional #tags to a strictly validated Flomo incoming webhook."""

    _ = user
    result = push_flomo_memo(
        webhook_url=body.webhookUrl,
        content=body.content,
        tags=body.tags,
    )
    return VaultFlomoPushResponse.model_validate(result)


@vault_holidays_router.get(
    "/vault/automation-blueprints",
    response_model=VaultAutomationBlueprintsResponse,
)
def get_automation_blueprints_route(
    request: Request,
    user: User = Depends(require_user),
) -> VaultAutomationBlueprintsResponse:
    """Return copy-ready OpenClaw, Cherry Studio MCP, n8n, and iOS Shortcut automation blueprints."""

    _ = user
    payload = build_automation_blueprints(request)
    return VaultAutomationBlueprintsResponse.model_validate(payload)


__all__ = [
    "ChinaHolidayDayDto",
    "ChinaHolidayUpcomingDto",
    "ChinaHolidaysResponse",
    "VaultAutomationBlueprintsResponse",
    "VaultFlashcardDraftDto",
    "VaultFlomoPushRequest",
    "VaultFlomoPushResponse",
    "VaultImportDocumentRequest",
    "VaultImportDocumentResponse",
    "VaultObsidianExportResponse",
    "VaultOutlineNodeDto",
    "VaultPlanStageDraftDto",
    "VaultPlanTaskDraftDto",
    "export_obsidian_route",
    "get_automation_blueprints_route",
    "get_china_holidays_route",
    "import_document_route",
    "push_flomo_route",
    "router",
    "vault_holidays_router",
]
