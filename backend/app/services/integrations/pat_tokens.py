"""Personal Access Tokens (PAT) & Mobile Quick-Capture service (Contract §7.3).

Hard invariants:
- PAT hashing is byte-aligned with B5 ``calendar.ics`` token lookup:
  ``hashlib.sha256(plain_token.encode("utf-8")).hexdigest()``.
- Plaintext tokens (``gr_pat_...``) are generated from 32 cryptographically
  random bytes and returned ONCE on creation; the database stores ONLY
  ``token_prefix`` and ``token_hash`` (never plaintext).
- Every CRUD query and quick-capture operation is strictly scoped to the
  authenticated ``User.id``; foreign or missing resources return
  ``404 RESOURCE_NOT_FOUND`` with zero metadata leakage.
- Mobile quick-capture ONLY stages records into ``pending_telemetry_records``
  using a valid DB CHECK ``source`` (``"webhook"``) while preserving mobile
  metadata in ``payload``; it NEVER writes ``execution_logs`` and NEVER
  advances ``goals.revision``.
"""

from __future__ import annotations

import hashlib
import re
import secrets
from datetime import UTC, datetime
from typing import Any, Literal, cast

from fastapi import Request
from pydantic import BaseModel, ConfigDict, Field, field_validator
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import require_user_with_csrf
from app.core.db import session_scope
from app.core.errors import ApiError
from app.core.security import tokens_match
from app.models.entities import User
from app.models.open_ecosystem import PAT_SCOPES, PersonalAccessToken
from app.services.integrations.events import clamp_text
from app.services.integrations.telemetry_inbox import (
    MAX_EXTERNAL_EVENT_ID_LENGTH,
    MAX_OBSERVED_MINUTES,
    MAX_SUMMARY_LENGTH,
    MAX_TITLE_LENGTH,
    ingest_pending_record,
    resolve_owned_goal,
)

# ---------------------------------------------------------------------------
# Constants & Types
# ---------------------------------------------------------------------------

PAT_PREFIX = "gr_pat_"
PAT_PREFIX_DISPLAY_LEN = 14
MAX_TOKEN_NAME_LENGTH = 100
MAX_MOBILE_TEXT_LENGTH = 2000
MAX_PARSED_TASKS = 20
MAX_PARSED_TASK_TITLE_LENGTH = 120
DEFAULT_ESTIMATED_MINUTES = 25
MIN_ESTIMATED_MINUTES = 5
MAX_ESTIMATED_MINUTES = 480

PatScope = Literal["mcp", "mobile_shortcut", "calendar_ics", "all"]
MobileCaptureSource = Literal["ios_shortcut", "android", "mobile_web"]

_MOBILE_SOURCE_LABELS: dict[MobileCaptureSource, str] = {
    "ios_shortcut": "iOS 快捷指令",
    "android": "Android 快捷捕获",
    "mobile_web": "手机端速记",
}

_LIST_MARKER_RE = re.compile(
    r"^\s*(?:[-*•·▪▫◦]|(?:\[\s*[xX ]?\s*\])|(?:\d{1,2}[.\)、\)])|(?:[（(]\d{1,2}[）)]))\s*"
)
_COMBINED_HOURS_MINS_RE = re.compile(
    r"(?<!\d)(\d{1,2})\s*(?:个)?\s*(?:小时|钟头|hours?|hrs?|h)\s*"
    r"(\d{1,2})\s*(?:分钟|分|minutes?|mins?|m)(?![A-Za-z])",
    re.IGNORECASE,
)
_HOURS_AND_HALF_RE = re.compile(r"(?<!\d)(\d{1,2})\s*(?:个)?\s*(?:小时|钟头)\s*半")
_HALF_HOUR_RE = re.compile(r"半\s*(?:个)?\s*(?:小时|钟头)")
_DECIMAL_HOURS_RE = re.compile(
    r"(?<!\d)(\d{1,2}(?:\.\d{1,2})?)\s*(?:个)?\s*(?:小时|钟头|hours?|hrs?|h)(?![A-Za-z])",
    re.IGNORECASE,
)
_MINUTES_RE = re.compile(
    r"(?<!\d)(\d{1,4})\s*(?:(?:分钟|minutes?|mins?|m)(?![A-Za-z])|分(?=$|[\s，。,；;）)\]]))",
    re.IGNORECASE,
)
_EMPTY_BRACKETS_RE = re.compile(r"[（(]\s*[）)]")
_EDGE_PUNCT_RE = re.compile(r"^[\s,，。；;：:·\-—]+|[\s,，。；;：:·\-—]+$")


# ---------------------------------------------------------------------------
# Strict camelCase Pydantic DTOs
# ---------------------------------------------------------------------------


class PatTokenCreateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str = Field(min_length=1, max_length=MAX_TOKEN_NAME_LENGTH)
    scope: PatScope = Field(default="all")

    @field_validator("name")
    @classmethod
    def _validate_name(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Token name must not be blank.")
        if len(cleaned) > MAX_TOKEN_NAME_LENGTH:
            raise ValueError(
                f"Token name must be at most {MAX_TOKEN_NAME_LENGTH} characters."
            )
        return cleaned


class PatTokenOut(BaseModel):
    """Public metadata for an active Personal Access Token (never contains secret/hash)."""

    model_config = ConfigDict(extra="forbid")

    tokenId: str
    name: str
    scope: PatScope
    tokenPrefix: str
    lastUsedAt: datetime | None
    createdAt: datetime


class PatTokenListOut(BaseModel):
    model_config = ConfigDict(extra="forbid")

    items: list[PatTokenOut]


class PatTokenCreatedOut(PatTokenOut):
    """One-time response returned ONLY when a PAT is created."""

    model_config = ConfigDict(extra="forbid")

    plainToken: str


class MobileQuickCaptureRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    text: str = Field(min_length=1, max_length=MAX_MOBILE_TEXT_LENGTH)
    source: MobileCaptureSource = Field(default="ios_shortcut")
    goalId: str | None = Field(default=None, max_length=64)
    externalEventId: str | None = Field(
        default=None, max_length=MAX_EXTERNAL_EVENT_ID_LENGTH
    )

    @field_validator("text")
    @classmethod
    def _validate_text(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Capture text must not be blank.")
        if len(cleaned) > MAX_MOBILE_TEXT_LENGTH:
            raise ValueError(
                f"Capture text must be at most {MAX_MOBILE_TEXT_LENGTH} characters."
            )
        return cleaned

    @field_validator("goalId", "externalEventId")
    @classmethod
    def _normalize_optional_id(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        return cleaned or None


class MobileQuickCaptureOut(BaseModel):
    model_config = ConfigDict(extra="forbid")

    captured: bool = True
    recordId: str
    summary: str
    parsedTasks: list[dict[str, Any]]
    deduplicated: bool = False


# ---------------------------------------------------------------------------
# Byte-Aligned PAT Hashing & Generation (Matches B5)
# ---------------------------------------------------------------------------


def hash_pat_token(plain_token: str) -> str:
    """Compute the exact SHA-256 hex digest stored in ``personal_access_tokens.token_hash``."""

    return hashlib.sha256(plain_token.encode("utf-8")).hexdigest()


def generate_pat_token() -> tuple[str, str, str]:
    """Generate ``(plain_token, token_prefix, token_hash)`` from 32 CSPRNG bytes."""

    plain_token = f"{PAT_PREFIX}{secrets.token_urlsafe(32)}"
    token_prefix = plain_token[:PAT_PREFIX_DISPLAY_LEN]
    token_hash = hash_pat_token(plain_token)
    return plain_token, token_prefix, token_hash


# ---------------------------------------------------------------------------
# PAT CRUD Services (Strictly Scoped to User)
# ---------------------------------------------------------------------------


def _to_pat_out(row: PersonalAccessToken) -> PatTokenOut:
    return PatTokenOut(
        tokenId=row.public_id,
        name=row.name,
        scope=cast(PatScope, row.scope),
        tokenPrefix=row.token_prefix,
        lastUsedAt=row.last_used_at,
        createdAt=row.created_at,
    )


def list_user_tokens(session: Session, user: User) -> list[PatTokenOut]:
    """Return active (non-revoked) tokens owned by ``user``, newest first."""

    rows = (
        session.execute(
            select(PersonalAccessToken)
            .where(
                PersonalAccessToken.user_id == user.id,
                PersonalAccessToken.revoked_at.is_(None),
            )
            .order_by(
                PersonalAccessToken.created_at.desc(),
                PersonalAccessToken.id.desc(),
            )
        )
        .scalars()
        .all()
    )
    return [_to_pat_out(row) for row in rows]


def create_user_token(
    session: Session,
    user: User,
    *,
    name: str,
    scope: PatScope = "all",
) -> PatTokenCreatedOut:
    """Create a new PAT for ``user`` and return its one-time ``plainToken``."""

    cleaned_name = name.strip()
    if not cleaned_name:
        raise ApiError(422, "INVALID_REQUEST", "Token name must not be blank.")
    if len(cleaned_name) > MAX_TOKEN_NAME_LENGTH:
        raise ApiError(
            422,
            "INVALID_REQUEST",
            f"Token name must be at most {MAX_TOKEN_NAME_LENGTH} characters.",
        )
    if scope not in PAT_SCOPES:
        raise ApiError(
            422,
            "INVALID_REQUEST",
            f"Invalid token scope. Must be one of: {', '.join(PAT_SCOPES)}.",
        )

    plain_token, token_prefix, digest = generate_pat_token()
    row = PersonalAccessToken(
        user_id=user.id,
        name=cleaned_name,
        scope=scope,
        token_prefix=token_prefix,
        token_hash=digest,
        created_at=datetime.now(UTC),
    )
    session.add(row)
    session.flush()

    return PatTokenCreatedOut(
        tokenId=row.public_id,
        name=row.name,
        scope=cast(PatScope, row.scope),
        tokenPrefix=row.token_prefix,
        lastUsedAt=row.last_used_at,
        createdAt=row.created_at,
        plainToken=plain_token,
    )


def revoke_user_token(
    session: Session,
    user: User,
    token_public_id: str,
) -> None:
    """Soft-revoke an active PAT owned by ``user`` via ``revoked_at``.

    Raises ``404 RESOURCE_NOT_FOUND`` if missing, owned by another user, or
    already revoked.
    """

    cleaned_id = token_public_id.strip()
    if not cleaned_id:
        raise ApiError(404, "RESOURCE_NOT_FOUND", "The access token does not exist.")

    row = session.execute(
        select(PersonalAccessToken).where(
            PersonalAccessToken.public_id == cleaned_id,
            PersonalAccessToken.user_id == user.id,
            PersonalAccessToken.revoked_at.is_(None),
        )
    ).scalar_one_or_none()
    if row is None:
        raise ApiError(404, "RESOURCE_NOT_FOUND", "The access token does not exist.")

    row.revoked_at = datetime.now(UTC)
    session.flush()


# ---------------------------------------------------------------------------
# PAT & Dual-Auth Verification Helpers
# ---------------------------------------------------------------------------


def authenticate_pat_token(
    session: Session,
    raw_token: str,
    *,
    required_scope: PatScope,
) -> tuple[User, PersonalAccessToken]:
    """Authenticate a ``gr_pat_...`` token, enforce scope, and update ``last_used_at``.

    - Invalid format, unknown hash, or revoked token -> ``401 INVALID_TOKEN``.
    - Valid active token with incompatible scope -> ``403 TOKEN_SCOPE_DENIED``.
    """

    cleaned = raw_token.strip()
    if not cleaned or not cleaned.startswith(PAT_PREFIX):
        raise ApiError(401, "INVALID_TOKEN", "Invalid personal access token.")

    pat = session.execute(
        select(PersonalAccessToken).where(
            PersonalAccessToken.token_hash == hash_pat_token(cleaned)
        )
    ).scalar_one_or_none()
    if pat is None or pat.revoked_at is not None:
        raise ApiError(
            401,
            "INVALID_TOKEN",
            "Invalid or revoked personal access token.",
        )

    if pat.scope != "all" and pat.scope != required_scope:
        raise ApiError(
            403,
            "TOKEN_SCOPE_DENIED",
            f"Token scope '{pat.scope}' does not grant '{required_scope}' access.",
        )

    user = session.get(User, pat.user_id)
    if user is None:
        raise ApiError(401, "INVALID_TOKEN", "Invalid personal access token.")

    pat.last_used_at = datetime.now(UTC)
    session.flush()
    return user, pat


def _extract_mobile_token_header(
    *,
    authorization: str | None,
    x_mcp_token: str | None,
) -> tuple[bool, str | None]:
    """Extract an explicit PAT header without ever falling back to session cookies."""

    has_auth = authorization is not None
    has_mcp = x_mcp_token is not None
    if not has_auth and not has_mcp:
        return False, None

    mcp_val: str | None = None
    if has_mcp:
        assert x_mcp_token is not None
        mcp_val = x_mcp_token.strip()
        if not mcp_val:
            raise ApiError(401, "INVALID_TOKEN", "Invalid personal access token.")

    bearer_val: str | None = None
    if has_auth:
        assert authorization is not None
        scheme, sep, rest = authorization.strip().partition(" ")
        if not sep or scheme.lower() != "bearer" or not rest.strip():
            raise ApiError(
                401,
                "INVALID_TOKEN",
                "Authorization header must use Bearer token format.",
            )
        bearer_val = rest.strip()

    if mcp_val is not None and bearer_val is not None:
        if not tokens_match(mcp_val, bearer_val):
            raise ApiError(
                401,
                "INVALID_TOKEN",
                "Conflicting authentication token headers.",
            )
        return True, mcp_val

    return True, mcp_val or bearer_val


def authenticate_mobile_capture_user(
    request: Request,
    *,
    authorization: str | None = None,
    x_mcp_token: str | None = None,
) -> User:
    """Dual authentication for ``POST /api/v1/integrations/mobile/quick-capture``.

    1. When either ``Authorization`` or ``X-MCP-Token`` header is supplied:
       authenticates strictly via PAT requiring ``mobile_shortcut`` or ``all``
       scope (invalid/revoked -> ``401``, wrong scope -> ``403``; NEVER falls
       back to session cookies!).
    2. Otherwise falls back to session Cookie + CSRF (``require_user_with_csrf``).
    """

    has_token_header, raw_token = _extract_mobile_token_header(
        authorization=authorization,
        x_mcp_token=x_mcp_token,
    )
    if has_token_header:
        assert raw_token is not None
        with session_scope(request.app.state.session_factory) as session:
            user, _pat = authenticate_pat_token(
                session,
                raw_token,
                required_scope="mobile_shortcut",
            )
            session.commit()
            request.state.user_id = user.id
            return user

    return require_user_with_csrf(request)


# ---------------------------------------------------------------------------
# Mobile Quick-Capture Parser & Safe Staging Service
# ---------------------------------------------------------------------------


def _strip_list_markers(segment: str) -> str:
    current = segment.strip()
    while True:
        updated = _LIST_MARKER_RE.sub("", current, count=1).strip()
        if updated == current:
            return current
        current = updated


def _extract_duration_and_clean_title(segment: str) -> tuple[str, int]:
    """Extract duration hints (e.g. ``30分钟``, ``1小时``, ``1h30m``, ``45m``) from text."""

    minutes: int | None = None
    cleaned = segment

    combined_match = _COMBINED_HOURS_MINS_RE.search(cleaned)
    if combined_match is not None:
        hours_val = int(combined_match.group(1))
        mins_val = int(combined_match.group(2))
        minutes = hours_val * 60 + mins_val
        cleaned = (
            cleaned[: combined_match.start()] + " " + cleaned[combined_match.end() :]
        )
    else:
        hours_half_match = _HOURS_AND_HALF_RE.search(cleaned)
        if hours_half_match is not None:
            minutes = int(hours_half_match.group(1)) * 60 + 30
            cleaned = (
                cleaned[: hours_half_match.start()]
                + " "
                + cleaned[hours_half_match.end() :]
            )
        else:
            half_hour_match = _HALF_HOUR_RE.search(cleaned)
            if half_hour_match is not None:
                minutes = 30
                cleaned = (
                    cleaned[: half_hour_match.start()]
                    + " "
                    + cleaned[half_hour_match.end() :]
                )
            else:
                decimal_hours_match = _DECIMAL_HOURS_RE.search(cleaned)
                if decimal_hours_match is not None:
                    minutes = round(float(decimal_hours_match.group(1)) * 60)
                    cleaned = (
                        cleaned[: decimal_hours_match.start()]
                        + " "
                        + cleaned[decimal_hours_match.end() :]
                    )
                else:
                    mins_match = _MINUTES_RE.search(cleaned)
                    if mins_match is not None:
                        minutes = int(mins_match.group(1))
                        cleaned = (
                            cleaned[: mins_match.start()]
                            + " "
                            + cleaned[mins_match.end() :]
                        )

    cleaned = _EMPTY_BRACKETS_RE.sub("", cleaned)
    cleaned = " ".join(cleaned.split())
    cleaned = _EDGE_PUNCT_RE.sub("", cleaned).strip()
    if not cleaned:
        cleaned = segment.strip()

    title = clamp_text(cleaned, MAX_PARSED_TASK_TITLE_LENGTH)
    if minutes is None or minutes <= 0:
        estimated = DEFAULT_ESTIMATED_MINUTES
    else:
        estimated = max(MIN_ESTIMATED_MINUTES, min(minutes, MAX_ESTIMATED_MINUTES))
    return title, estimated


def parse_mobile_quick_note_tasks(text: str) -> list[dict[str, Any]]:
    """Split shortcut text into clean camelCase candidate task items."""

    raw_segments: list[str] = []
    for line in text.replace("\r\n", "\n").replace("\r", "\n").split("\n"):
        for piece in re.split(r"[;；]+", line):
            stripped = _strip_list_markers(piece)
            if stripped:
                raw_segments.append(stripped)

    if not raw_segments:
        fallback = text.strip()
        if fallback:
            raw_segments.append(fallback)

    parsed: list[dict[str, Any]] = []
    for idx, segment in enumerate(raw_segments[:MAX_PARSED_TASKS], start=1):
        title, estimated_minutes = _extract_duration_and_clean_title(segment)
        parsed.append(
            {
                "title": title,
                "estimatedMinutes": estimated_minutes,
                "orderIndex": idx,
            }
        )
    return parsed


def capture_mobile_quick_note(
    session: Session,
    user: User,
    payload: MobileQuickCaptureRequest,
) -> MobileQuickCaptureOut:
    """Parse mobile shortcut text and idempotently stage it into ``pending_telemetry_records``.

    HARD INVARIANT:
    - Validates ``goalId`` ownership (``404 RESOURCE_NOT_FOUND`` on cross-user/missing).
    - Writes ONLY to ``pending_telemetry_records`` with valid DB CHECK ``source="webhook"``.
    - NEVER writes ``execution_logs`` and NEVER advances ``goals.revision``.
    """

    goal = (
        resolve_owned_goal(session, payload.goalId, user.id)
        if payload.goalId is not None
        else None
    )

    parsed_tasks = parse_mobile_quick_note_tasks(payload.text)
    observed_minutes = min(
        MAX_OBSERVED_MINUTES,
        sum(int(item["estimatedMinutes"]) for item in parsed_tasks),
    )

    if payload.externalEventId is not None:
        external_event_id = clamp_text(
            payload.externalEventId, MAX_EXTERNAL_EVENT_ID_LENGTH
        )
    else:
        normalized_text = " ".join(payload.text.strip().split())
        digest_basis = (
            f"{payload.source}|{goal.public_id if goal is not None else ''}|{normalized_text}"
        )
        sha256_prefix = hashlib.sha256(digest_basis.encode("utf-8")).hexdigest()[:24]
        external_event_id = f"mobile:{payload.source}:{sha256_prefix}"

    source_label = _MOBILE_SOURCE_LABELS[payload.source]
    first_title = parsed_tasks[0]["title"] if parsed_tasks else payload.text.strip()
    record_title = clamp_text(
        f"{source_label} · {clamp_text(first_title, 80)}",
        MAX_TITLE_LENGTH,
    )
    if len(parsed_tasks) == 1:
        record_summary = clamp_text(
            f"来自{source_label}，已暂存 1 条待确认记录（预计 {observed_minutes} 分钟）：{first_title}",
            MAX_SUMMARY_LENGTH,
        )
    else:
        record_summary = clamp_text(
            f"来自{source_label}，已解析 {len(parsed_tasks)} 项任务（合计约 {observed_minutes} 分钟）"
            "并暂存至收件箱等待确认。",
            MAX_SUMMARY_LENGTH,
        )

    record_payload: dict[str, Any] = {
        "mobileSource": payload.source,
        "rawText": payload.text,
        "parsedTasks": parsed_tasks,
    }

    record, created = ingest_pending_record(
        session,
        user_id=user.id,
        source="webhook",
        external_event_id=external_event_id,
        title=record_title,
        summary=record_summary,
        observed_minutes=observed_minutes,
        payload=record_payload,
        goal_id=goal.id if goal is not None else None,
        task_id=None,
    )

    returned_tasks: list[dict[str, Any]] = parsed_tasks
    if not created and isinstance(record.payload, dict):
        stored_tasks = record.payload.get("parsedTasks")
        if isinstance(stored_tasks, list):
            returned_tasks = stored_tasks

    return MobileQuickCaptureOut(
        captured=True,
        recordId=record.public_id,
        summary=record.summary,
        parsedTasks=returned_tasks,
        deduplicated=not created,
    )


__all__ = [
    "DEFAULT_ESTIMATED_MINUTES",
    "MAX_ESTIMATED_MINUTES",
    "MAX_MOBILE_TEXT_LENGTH",
    "MAX_PARSED_TASKS",
    "MAX_TOKEN_NAME_LENGTH",
    "MIN_ESTIMATED_MINUTES",
    "MobileCaptureSource",
    "MobileQuickCaptureOut",
    "MobileQuickCaptureRequest",
    "PAT_PREFIX",
    "PatScope",
    "PatTokenCreateRequest",
    "PatTokenCreatedOut",
    "PatTokenListOut",
    "PatTokenOut",
    "authenticate_mobile_capture_user",
    "authenticate_pat_token",
    "capture_mobile_quick_note",
    "create_user_token",
    "generate_pat_token",
    "hash_pat_token",
    "list_user_tokens",
    "parse_mobile_quick_note_tasks",
    "revoke_user_token",
]
