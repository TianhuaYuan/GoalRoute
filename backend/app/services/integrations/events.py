# GoalRoute original（无上游文件；字段口径参考各 MCP server 的响应模型），backend/app/services/integrations/events.py，然后按 GoalRoute 适配。
"""Unified activity event produced by every webhook parser.

A parser never talks to the network: it receives JSON that the caller already
fetched (a LeetCode GraphQL response, an AnkiConnect result, a Notion page
list or a GitHub webhook payload) and turns it into `ActivityEvent` rows.
`webhooks.py` then matches each event to one of the user's tasks by title
keywords and appends an `execution_logs` row.
"""

from __future__ import annotations

from datetime import UTC, datetime
from enum import StrEnum

from pydantic import BaseModel, ConfigDict, Field, field_validator

MAX_MINUTES_PER_EVENT = 24 * 60
MAX_TITLE_LENGTH = 200
MAX_SUMMARY_LENGTH = 2000
MAX_EXTERNAL_ID_LENGTH = 200


class ActivitySource(StrEnum):
    """Supported automatic check-in data sources."""

    LEETCODE = "leetcode"
    ANKI = "anki"
    NOTION = "notion"
    GITHUB = "github"


class ActivityEvent(BaseModel):
    """One unit of external activity that may become an execution log."""

    model_config = ConfigDict(extra="forbid")

    source: ActivitySource
    # When the activity happened (always timezone-aware; normalised to UTC).
    occurred_at: datetime
    minutes: int = Field(ge=0, le=MAX_MINUTES_PER_EVENT)
    # Used for keyword matching against task titles.
    title: str = Field(min_length=1, max_length=MAX_TITLE_LENGTH)
    # Stable id at the source, e.g. `leetcode:1234` or `anki:2026-12-16`.
    external_id: str = Field(min_length=1, max_length=MAX_EXTERNAL_ID_LENGTH)
    # Raw digest stored verbatim as `execution_logs.content`.
    summary: str = Field(min_length=1, max_length=MAX_SUMMARY_LENGTH)

    @field_validator("occurred_at")
    @classmethod
    def _occurred_at_is_aware(cls, value: datetime) -> datetime:
        if value.tzinfo is None:
            raise ValueError("occurred_at must be timezone-aware")
        return value.astimezone(UTC)

    @field_validator("title", "external_id", "summary")
    @classmethod
    def _strip_and_require_text(cls, value: str) -> str:
        stripped = value.strip()
        if not stripped:
            raise ValueError("text fields must not be blank")
        return stripped

    def idempotency_key(self) -> str:
        """Stable key so a re-delivered webhook never inserts a second row."""

        return f"webhook:{self.source}:{self.external_id}"


def parse_timestamp(value: object) -> datetime:
    """Accept unix seconds, unix milliseconds or an ISO-8601 string."""

    if isinstance(value, bool):
        raise ValueError("timestamp must be a number or an ISO-8601 string")
    if isinstance(value, int | float):
        seconds = float(value) / 1000 if float(value) > 1e11 else float(value)
        return datetime.fromtimestamp(seconds, tz=UTC)
    if isinstance(value, str):
        text = value.strip()
        if text.isdigit():
            return parse_timestamp(int(text))
        parsed = datetime.fromisoformat(text.replace("Z", "+00:00"))
        if parsed.tzinfo is None:
            parsed = parsed.replace(tzinfo=UTC)
        return parsed
    raise ValueError("timestamp must be a number or an ISO-8601 string")


def clamp_text(value: str, limit: int) -> str:
    """Truncate to `limit` characters, marking the cut with an ellipsis."""

    if len(value) <= limit:
        return value
    return value[: limit - 1] + "…"


def parse_tz(name: str):
    """Resolve an IANA zone name, falling back to the product timezone."""

    from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

    from app.core.timezone import USER_TIMEZONE

    if not name or name == USER_TIMEZONE.key:
        return USER_TIMEZONE
    try:
        return ZoneInfo(name)
    except ZoneInfoNotFoundError as exc:
        raise ValueError(f"unknown timezone: {name}") from exc
