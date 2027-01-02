"""China-native connectors, importers, push tester, and presets routes (GoalRoute 4.0 B8).

Mounted under ``/api/v1`` as:
- ``POST /api/v1/importers/bilibili/parse``
- ``POST /api/v1/importers/url-clip``
- ``POST /api/v1/connectors/leetcode-cn/pull``
- ``POST /api/v1/connectors/gitee/pull``
- ``POST /api/v1/channels/push/test``
- ``GET  /api/v1/integrations/china-presets``
"""

from __future__ import annotations

from typing import Literal

from fastapi import APIRouter, Depends, Request
from pydantic import BaseModel, ConfigDict, Field

from app.api.deps import require_user, require_user_with_csrf
from app.api.routes.telemetry import PendingTelemetryDto
from app.core.db import session_scope
from app.models.entities import User
from app.services.china_connectors import (
    PushChannel,
    UrlClipMode,
    clip_url_or_text,
    get_china_integration_presets,
    parse_bilibili_course,
    pull_gitee_public_events,
    pull_leetcode_cn_progress,
    send_channel_push_test,
)

china_connectors_router = APIRouter(tags=["china-connectors"])
router = china_connectors_router


# ---------------------------------------------------------------------------
# Shared Draft DTOs (strict camelCase, extra="forbid")
# ---------------------------------------------------------------------------


class DraftTaskDto(BaseModel):
    model_config = ConfigDict(extra="forbid")

    title: str
    plannedMinutes: int
    priority: Literal["LOW", "MEDIUM", "HIGH"]
    completionCriteria: str
    dueDate: str


class DraftStageDto(BaseModel):
    model_config = ConfigDict(extra="forbid")

    title: str
    orderIndex: int
    tasks: list[DraftTaskDto]


class FlashcardDraftDto(BaseModel):
    model_config = ConfigDict(extra="forbid")

    front: str
    back: str


# ---------------------------------------------------------------------------
# 1. Bilibili Course Parser
# ---------------------------------------------------------------------------


class BilibiliParseRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    urlOrBvid: str = Field(min_length=1, max_length=2000)
    weeklyAvailableMinutes: int = Field(default=360, ge=60, le=4200)
    applyCognitiveCalibration: bool = True
    createGoal: bool = False


class BilibiliParseResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    source: Literal["bilibili_live", "offline_fallback"]
    bvid: str
    title: str
    author: str
    totalMinutes: int
    calibratedMinutes: int
    optimismRatio: float
    estimatedWeeks: int
    stages: list[DraftStageDto]
    createdGoalId: str | None
    goalId: str | None


@china_connectors_router.post(
    "/importers/bilibili/parse",
    response_model=BilibiliParseResponse,
)
def parse_bilibili_importer(
    body: BilibiliParseRequest,
    request: Request,
    user: User = Depends(require_user_with_csrf),
) -> BilibiliParseResponse:
    """Parse a Bilibili course URL/BV id into a calibrated staged goal draft."""

    with session_scope(request.app.state.session_factory) as session:
        result = parse_bilibili_course(
            session,
            user=user,
            url_or_bvid=body.urlOrBvid,
            weekly_available_minutes=body.weeklyAvailableMinutes,
            apply_cognitive_calibration=body.applyCognitiveCalibration,
            create_goal=body.createGoal,
        )
        response = BilibiliParseResponse.model_validate(result)
        if body.createGoal:
            session.commit()
    return response


# ---------------------------------------------------------------------------
# 2. SSRF-Safe URL Clipper & Flashcard Importer
# ---------------------------------------------------------------------------


class UrlClipRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    url: str | None = Field(default=None, max_length=2048)
    rawText: str | None = Field(default=None, max_length=100_000)
    mode: UrlClipMode = "goal_draft"
    goalId: str | None = Field(default=None, max_length=64)


class UrlClipResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    source: Literal["url_live", "raw_text", "raw_text_fallback", "offline_fallback"]
    mode: UrlClipMode
    url: str | None
    title: str
    summary: str
    excerpt: str
    bytesRead: int
    truncated: bool
    actionItems: list[str]
    stages: list[DraftStageDto]
    flashcards: list[FlashcardDraftDto]
    goalId: str | None
    savedFlashcardsCount: int
    duplicateFlashcardsCount: int
    cardIds: list[str]


@china_connectors_router.post(
    "/importers/url-clip",
    response_model=UrlClipResponse,
)
def clip_url_importer(
    body: UrlClipRequest,
    request: Request,
    user: User = Depends(require_user_with_csrf),
) -> UrlClipResponse:
    """Clip a public URL or pasted text into action drafts and optional SM-2 cards."""

    with session_scope(request.app.state.session_factory) as session:
        result = clip_url_or_text(
            session,
            user=user,
            url=body.url,
            raw_text=body.rawText,
            mode=body.mode,
            goal_public_id=body.goalId,
        )
        response = UrlClipResponse.model_validate(result)
        if response.savedFlashcardsCount > 0:
            session.commit()
    return response


# ---------------------------------------------------------------------------
# 3. LeetCode CN Connector Pull
# ---------------------------------------------------------------------------


class LeetCodeCnPullRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    username: str = Field(min_length=1, max_length=40)
    goalId: str | None = Field(default=None, max_length=64)


class LeetCodeCnPullResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    source: Literal["leetcode_cn_live", "offline_fallback"]
    username: str
    easySolved: int
    mediumSolved: int
    hardSolved: int
    totalSolved: int
    stagedNew: int
    duplicates: int
    records: list[PendingTelemetryDto]


@china_connectors_router.post(
    "/connectors/leetcode-cn/pull",
    response_model=LeetCodeCnPullResponse,
)
def pull_leetcode_cn(
    body: LeetCodeCnPullRequest,
    request: Request,
    user: User = Depends(require_user_with_csrf),
) -> LeetCodeCnPullResponse:
    """Pull LeetCode CN solved stats and stage them safely into pending telemetry."""

    with session_scope(request.app.state.session_factory) as session:
        result = pull_leetcode_cn_progress(
            session,
            user_id=user.id,
            username=body.username,
            goal_public_id=body.goalId,
        )
        response = LeetCodeCnPullResponse.model_validate(result)
        session.commit()
    return response


# ---------------------------------------------------------------------------
# 4. Gitee Public Events Connector Pull
# ---------------------------------------------------------------------------


class GiteePullRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    username: str = Field(min_length=1, max_length=40)
    goalId: str | None = Field(default=None, max_length=64)


class GiteePullResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    source: Literal["gitee_live", "offline_fallback"]
    username: str
    pulledCount: int
    stagedNew: int
    duplicates: int
    records: list[PendingTelemetryDto]


@china_connectors_router.post(
    "/connectors/gitee/pull",
    response_model=GiteePullResponse,
)
def pull_gitee_events(
    body: GiteePullRequest,
    request: Request,
    user: User = Depends(require_user_with_csrf),
) -> GiteePullResponse:
    """Pull Gitee public events and stage them safely into pending telemetry."""

    with session_scope(request.app.state.session_factory) as session:
        result = pull_gitee_public_events(
            session,
            user_id=user.id,
            username=body.username,
            goal_public_id=body.goalId,
        )
        response = GiteePullResponse.model_validate(result)
        session.commit()
    return response


# ---------------------------------------------------------------------------
# 5. 5-Channel Push Tester
# ---------------------------------------------------------------------------


class ChannelPushTestRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    channel: PushChannel
    endpointOrKey: str = Field(min_length=1, max_length=1024)
    title: str = Field(default="GoalRoute 个人助手提醒", min_length=1, max_length=200)
    body: str = Field(min_length=1, max_length=2000)


class ChannelPushTestResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    ok: bool
    channel: PushChannel
    latencyMs: int
    httpStatus: int
    message: str


@china_connectors_router.post(
    "/channels/push/test",
    response_model=ChannelPushTestResponse,
)
def test_channel_push(
    body: ChannelPushTestRequest,
    _user: User = Depends(require_user_with_csrf),
) -> ChannelPushTestResponse:
    """Test real HTTPS push delivery to Bark, WeCom, ServerChan, Feishu, or DingTalk."""

    result = send_channel_push_test(
        channel=body.channel,
        endpoint_or_key=body.endpointOrKey,
        title=body.title,
        body=body.body,
    )
    return ChannelPushTestResponse.model_validate(result)


# ---------------------------------------------------------------------------
# 6. China Integration Presets Directory
# ---------------------------------------------------------------------------


class McpPresetDto(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: str
    name: str
    category: str
    provider: str
    transport: str
    endpointTemplate: str
    description: str
    tags: list[str]
    docsUrl: str


class LlmProviderPresetDto(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: str
    name: str
    baseUrl: str
    defaultModel: str
    recommendedModels: list[str]
    apiKeyEnvHint: str
    supportsTools: bool
    notes: str


class ChinaPresetsResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    mcpPresets: list[McpPresetDto]
    llmProviders: list[LlmProviderPresetDto]


@china_connectors_router.get(
    "/integrations/china-presets",
    response_model=ChinaPresetsResponse,
)
def list_china_integration_presets(
    _user: User = Depends(require_user),
) -> ChinaPresetsResponse:
    """Return curated ModelScope MCP and China/local LLM provider presets."""

    return ChinaPresetsResponse.model_validate(get_china_integration_presets())


__all__ = [
    "BilibiliParseRequest",
    "BilibiliParseResponse",
    "ChannelPushTestRequest",
    "ChannelPushTestResponse",
    "ChinaPresetsResponse",
    "DraftStageDto",
    "DraftTaskDto",
    "FlashcardDraftDto",
    "GiteePullRequest",
    "GiteePullResponse",
    "LeetCodeCnPullRequest",
    "LeetCodeCnPullResponse",
    "LlmProviderPresetDto",
    "McpPresetDto",
    "UrlClipRequest",
    "UrlClipResponse",
    "china_connectors_router",
    "clip_url_importer",
    "list_china_integration_presets",
    "parse_bilibili_importer",
    "pull_gitee_events",
    "pull_leetcode_cn",
    "router",
    "test_channel_push",
]
