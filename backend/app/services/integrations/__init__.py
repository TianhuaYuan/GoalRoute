# GoalRoute original（各解析器文件分别标注上游来源），backend/app/services/integrations/__init__.py，然后按 GoalRoute 适配。
"""Automatic check-in data sources: pure parsers from external JSON to `ActivityEvent`.

See docs/research/14-借鉴落地-自动打卡与Webhook.md for the per-project copy map.
"""

from __future__ import annotations

from collections.abc import Callable
from typing import Any

from app.services.integrations.anki import parse_anki
from app.services.integrations.events import ActivityEvent, ActivitySource
from app.services.integrations.github import parse_github, verify_github_signature
from app.services.integrations.leetcode import parse_leetcode
from app.services.integrations.notion import parse_notion

# `payload` is the raw JSON the caller already fetched; keyword options are
# the per-source knobs a webhook body may set (all optional).
PARSERS: dict[ActivitySource, Callable[..., list[ActivityEvent]]] = {
    ActivitySource.LEETCODE: parse_leetcode,
    ActivitySource.ANKI: parse_anki,
    ActivitySource.NOTION: parse_notion,
    ActivitySource.GITHUB: parse_github,
}

# API (camelCase) option name -> parser keyword argument.
OPTION_KEYS: dict[ActivitySource, dict[str, str]] = {
    ActivitySource.LEETCODE: {"lookup": "lookup", "minutesPerProblem": "minutes_per_problem"},
    ActivitySource.ANKI: {"deck": "deck", "day": "day", "minutesPerReview": "minutes_per_review"},
    ActivitySource.NOTION: {"minutesPerUpdate": "minutes_per_update"},
    ActivitySource.GITHUB: {"minutesPerCommit": "minutes"},
}


def parse_events(
    source: ActivitySource,
    payload: object,
    options: dict[str, Any] | None = None,
) -> list[ActivityEvent]:
    """Run the parser for `source`; unknown option keys are rejected."""

    keys = OPTION_KEYS[source]
    unknown = sorted(set(options or {}) - set(keys))
    if unknown:
        raise ValueError(f"unsupported options for {source}: {', '.join(unknown)}")
    if not isinstance(payload, dict):
        raise ValueError(f"{source} payload must be a JSON object")
    kwargs = {keys[name]: value for name, value in (options or {}).items()}
    return PARSERS[source](payload, **kwargs)


__all__ = [
    "ActivityEvent",
    "ActivitySource",
    "OPTION_KEYS",
    "PARSERS",
    "parse_events",
    "verify_github_signature",
]
