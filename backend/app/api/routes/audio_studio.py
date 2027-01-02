"""Real Audio & Podcast Subtitle Studio routes (Window 13 / B11).

Mounted under ``/api/v1`` as:
- ``GET  /api/v1/audio/ambient-presets`` (public catalog)
- ``GET  /api/v1/audio/ambient-wav``     (authenticated real stereo PCM WAV)
- ``POST /api/v1/audio/podcast-export``  (authenticated + CSRF SRT/LRC/multitrack export)
"""

from __future__ import annotations

import math
from typing import Literal

from fastapi import APIRouter, Depends, Query, Request, Response
from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.api.deps import require_user, require_user_with_csrf
from app.core.db import session_scope
from app.models.entities import User
from app.services.audio_studio import (
    DEFAULT_DURATION_SECONDS,
    MAX_DURATION_SECONDS,
    MIN_DURATION_SECONDS,
    SAMPLE_RATE_HZ,
    AmbientPresetId,
    AmbientPresetMode,
    PodcastLineInput,
    build_podcast_export,
    list_ambient_presets,
    synthesize_ambient_wav,
)
from app.services.integrations.telemetry_inbox import resolve_owned_goal
from app.services.model_settings import resolve_model_config

audio_studio_router = APIRouter(prefix="/audio", tags=["audio-studio"])
router = audio_studio_router


class AmbientPresetDto(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: AmbientPresetId
    name: str
    shortLabel: str
    mode: AmbientPresetMode
    beatHz: float | None
    carrierHz: float | None
    description: str
    recommendedScene: str
    defaultSeconds: int


class AmbientPresetsResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    sampleRateHz: int
    channels: int
    bitDepth: int
    minSeconds: int
    maxSeconds: int
    defaultSeconds: int
    presets: list[AmbientPresetDto]


class PodcastLineIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    speakerName: str = Field(min_length=1, max_length=80)
    text: str = Field(min_length=1, max_length=2000)
    durationSec: float | None = Field(default=None, gt=0.0, le=600.0)

    @field_validator("speakerName")
    @classmethod
    def _validate_speaker_name(cls, value: str) -> str:
        stripped = value.strip()
        if not stripped:
            raise ValueError("speakerName must not be blank.")
        return stripped

    @field_validator("text")
    @classmethod
    def _validate_text(cls, value: str) -> str:
        stripped = value.strip()
        if not stripped:
            raise ValueError("text must not be blank.")
        return stripped

    @field_validator("durationSec")
    @classmethod
    def _validate_duration_sec(cls, value: float | None) -> float | None:
        if value is not None and not math.isfinite(value):
            raise ValueError("durationSec must be finite.")
        return value


class PodcastExportRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    title: str = Field(min_length=1, max_length=200)
    lines: list[PodcastLineIn] = Field(min_length=1, max_length=500)
    gapSec: float = Field(default=0.3, ge=0.0, le=5.0)
    goalId: str | None = None

    @field_validator("title")
    @classmethod
    def _validate_title(cls, value: str) -> str:
        stripped = value.strip()
        if not stripped:
            raise ValueError("title must not be blank.")
        return stripped

    @field_validator("gapSec")
    @classmethod
    def _validate_gap_sec(cls, value: float) -> float:
        if not math.isfinite(value):
            raise ValueError("gapSec must be finite.")
        return value


class PodcastTimelineCueDto(BaseModel):
    model_config = ConfigDict(extra="forbid")

    index: int
    speakerName: str
    trackId: str
    text: str
    startSec: float
    endSec: float
    durationSec: float
    srtStart: str
    srtEnd: str
    lrcTag: str


class PodcastTrackSegmentDto(BaseModel):
    model_config = ConfigDict(extra="forbid")

    cueIndex: int
    startSec: float
    endSec: float
    durationSec: float
    srtRange: str
    text: str


class PodcastTrackDto(BaseModel):
    model_config = ConfigDict(extra="forbid")

    trackId: str
    speakerName: str
    segmentCount: int
    totalSpeakingSec: float
    voiceHint: str
    segments: list[PodcastTrackSegmentDto]


class PodcastSlideCueDto(BaseModel):
    model_config = ConfigDict(extra="forbid")

    cueIndex: int
    timestamp: str
    speakerName: str
    headline: str
    speakerNotes: str


class PodcastMultitrackScriptDto(BaseModel):
    model_config = ConfigDict(extra="forbid")

    formatVersion: str
    compatibleTools: list[str]
    totalDurationSec: float
    tracks: list[PodcastTrackDto]
    slideCues: list[PodcastSlideCueDto]
    scriptMarkdown: str


class PodcastRecommendedVoiceDto(BaseModel):
    model_config = ConfigDict(extra="forbid")

    speakerName: str
    suggestedVoice: str


class PodcastTtsExtensionDto(BaseModel):
    model_config = ConfigDict(extra="forbid")

    available: bool
    mode: Literal["openai_compatible_ready", "local_script_only"]
    provider: str
    modelName: str
    audioSpeechEndpoint: str | None
    recommendedVoices: list[PodcastRecommendedVoiceDto]
    note: str


class PodcastExportResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    title: str
    lineCount: int
    speakerCount: int
    speakers: list[str]
    totalDurationSec: float
    srt: str
    lrc: str
    timeline: list[PodcastTimelineCueDto]
    multitrackScript: PodcastMultitrackScriptDto
    ttsExtension: PodcastTtsExtensionDto


@audio_studio_router.get(
    "/ambient-presets",
    response_model=AmbientPresetsResponse,
)
def get_ambient_presets() -> AmbientPresetsResponse:
    """Return static scientific ambient preset metadata and PCM WAV parameters."""

    return AmbientPresetsResponse.model_validate(list_ambient_presets())


@audio_studio_router.get("/ambient-wav")
def get_ambient_wav(
    preset: AmbientPresetId = Query(default="gamma_focus"),
    seconds: int = Query(
        default=DEFAULT_DURATION_SECONDS,
        ge=MIN_DURATION_SECONDS,
        le=MAX_DURATION_SECONDS,
    ),
    _user: User = Depends(require_user),
) -> Response:
    """Synthesize and stream a real 16-bit 44.1kHz stereo PCM WAV focus track."""

    wav_bytes = synthesize_ambient_wav(preset, seconds=seconds)
    return Response(
        content=wav_bytes,
        media_type="audio/wav",
        headers={
            "Content-Disposition": f'attachment; filename="goalroute-{preset}-{seconds}s.wav"',
            "X-Audio-Preset": preset,
            "X-Audio-Duration-Seconds": str(seconds),
            "X-Audio-Sample-Rate": str(SAMPLE_RATE_HZ),
        },
    )


@audio_studio_router.post(
    "/podcast-export",
    response_model=PodcastExportResponse,
)
def export_podcast_script(
    body: PodcastExportRequest,
    request: Request,
    user: User = Depends(require_user_with_csrf),
) -> PodcastExportResponse:
    """Generate SRT, LRC, structured timeline, Jianying/PPT script, and TTS extension info."""

    with session_scope(request.app.state.session_factory) as session:
        if body.goalId is not None:
            resolve_owned_goal(session, body.goalId, user.id)
        model_config = resolve_model_config(request.app.state.settings, session)

    line_inputs = [
        PodcastLineInput(
            speaker_name=item.speakerName,
            text=item.text,
            duration_sec=item.durationSec,
        )
        for item in body.lines
    ]
    payload = build_podcast_export(
        title=body.title,
        lines=line_inputs,
        gap_sec=body.gapSec,
        model_config=model_config,
    )
    return PodcastExportResponse.model_validate(payload)


__all__ = [
    "AmbientPresetDto",
    "AmbientPresetsResponse",
    "PodcastExportRequest",
    "PodcastExportResponse",
    "PodcastLineIn",
    "PodcastMultitrackScriptDto",
    "PodcastRecommendedVoiceDto",
    "PodcastSlideCueDto",
    "PodcastTimelineCueDto",
    "PodcastTrackDto",
    "PodcastTrackSegmentDto",
    "PodcastTtsExtensionDto",
    "audio_studio_router",
    "export_podcast_script",
    "get_ambient_presets",
    "get_ambient_wav",
    "router",
]
