# Copied from makenotion/notion-mcp-server (MIT)，src/openapi-mcp-server/mcp/proxy.ts，然后按 GoalRoute 适配。
"""Notion page-update parsing.

Ported from the TypeScript MCP server (`mcp/proxy.ts`):
* `deserialize_params`, `deserialize_value` and `unwrap_json_string` with
  `MAX_UNWRAP_DEPTH = 3` — the fix for double-JSON-encoded arguments
  (makenotion/notion-mcp-server#176). GoalRoute reuses it so a webhook whose
  `payload` is a JSON-encoded string (the shape most automation relays
  deliver) is decoded before parsing.

Not copied: the OpenAPI → MCP converter, the HTTP client and the proxy
itself. The upstream server is a generic Notion API proxy with no
page-specific field mapping, so `page_title` / `parse_notion` below are
GoalRoute originals written against the Notion API page object.
"""

from __future__ import annotations

import json
from datetime import UTC
from typing import Any

from app.services.integrations.events import (
    ActivityEvent,
    ActivitySource,
    clamp_text,
    parse_timestamp,
)

MAX_UNWRAP_DEPTH = 3
DEFAULT_MINUTES_PER_UPDATE = 15


def _could_be_encoded(trimmed: str) -> bool:
    first, last = trimmed[0], trimmed[-1]
    return (
        first == "{" and last == "}"
    ) or (first == "[" and last == "]") or (first == '"' and last == '"')


def unwrap_json_string(value: str) -> object:
    """Port of `unwrapJsonString`: resolve a (multiply) JSON-encoded string.

    Only strings that decode to an object or array are transformed; a string
    that decodes to a scalar or another plain string is returned unchanged.
    """

    current = value
    for _ in range(MAX_UNWRAP_DEPTH):
        trimmed = current.strip()
        if not trimmed or not _could_be_encoded(trimmed):
            break
        try:
            parsed = json.loads(trimmed)
        except ValueError:
            break
        if isinstance(parsed, dict | list):
            return deserialize_value(parsed)
        if isinstance(parsed, str):
            # Peeled one layer of JSON-string encoding; check for double encoding.
            current = parsed
            continue
        break
    return value


def deserialize_value(value: object) -> object:
    """Port of `deserializeValue`: walk arrays/objects and decode JSON-looking strings."""

    if isinstance(value, str):
        return unwrap_json_string(value)
    if isinstance(value, list):
        return [deserialize_value(item) for item in value]
    if isinstance(value, dict):
        return {key: deserialize_value(item) for key, item in value.items()}
    return value


def deserialize_params(params: dict[str, Any]) -> dict[str, Any]:
    """Port of `deserializeParams`."""

    return {key: deserialize_value(value) for key, value in params.items()}


def _plain_text(rich_text: object) -> str:
    if not isinstance(rich_text, list):
        return ""
    parts: list[str] = []
    for item in rich_text:
        if isinstance(item, dict):
            text = item.get("plain_text")
            if isinstance(text, str):
                parts.append(text)
    return "".join(parts).strip()


def page_title(page: dict[str, Any]) -> str:
    """First `title`-typed property of a Notion page object, else "Untitled"."""

    properties = page.get("properties")
    if isinstance(properties, dict):
        for prop in properties.values():
            if isinstance(prop, dict) and prop.get("type") == "title":
                title = _plain_text(prop.get("title"))
                if title:
                    return title
    return "Untitled"


def _pages(payload: object) -> list[dict[str, Any]]:
    node: object = payload
    # Relays commonly wrap the Notion body as a string under `payload`/`body`/`data`.
    if isinstance(node, dict) and set(node) <= {"payload", "body", "data"} and any(
        isinstance(v, str) for v in node.values()
    ):
        node = deserialize_params(node)
        node = next(iter(node.values()))
    if isinstance(node, dict) and isinstance(node.get("results"), list):
        node = node["results"]
    if isinstance(node, dict):
        return [node]
    if isinstance(node, list):
        return [item for item in node if isinstance(item, dict)]
    return []


def parse_notion(
    payload: object,
    *,
    minutes_per_update: int = DEFAULT_MINUTES_PER_UPDATE,
) -> list[ActivityEvent]:
    """Turn Notion page objects (search results or a single page) into update events."""

    events: list[ActivityEvent] = []
    for page in _pages(payload):
        if page.get("object") not in (None, "page"):
            continue
        edited = page.get("last_edited_time") or page.get("created_time")
        if edited is None:
            continue
        occurred_at = parse_timestamp(edited)
        title = page_title(page)
        properties = page.get("properties")
        changed = sorted(properties) if isinstance(properties, dict) else []
        events.append(
            ActivityEvent(
                source=ActivitySource.NOTION,
                occurred_at=occurred_at.astimezone(UTC),
                minutes=max(0, int(minutes_per_update)),
                title=clamp_text(title, 200),
                external_id=f"notion:{page.get('id')}",
                summary=(
                    f"Notion 页面「{title}」更新于 {occurred_at.isoformat()}，"
                    f"属性 {len(changed)} 项（{', '.join(changed[:8]) or '无'}），"
                    f"链接 {page.get('url') or 'n/a'}"
                ),
            )
        )
    events.sort(key=lambda event: (event.occurred_at, event.external_id))
    return events
