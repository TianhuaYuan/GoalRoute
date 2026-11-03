"""Structured logs, request correlation and an in-process error inbox.

Free/local only (D-2026-11-04-13): JSON lines go to stdout and recent 5xx
events stay in a bounded in-memory buffer. Nothing is shipped to a third-party
service, nothing is persisted, and request bodies plus credentials never reach
a log record.
"""

from __future__ import annotations

import json
import logging
import re
import threading
import time
from collections import deque
from datetime import UTC, datetime
from typing import Any

# Connection strings and credential-looking pairs are removed before logging so
# a failed database connection cannot leak the DSN into CI logs or terminals.
_DSN_RE = re.compile(
    r"(?:postgres(?:ql)?|mysql|mariadb|redis)(?:\+\w+)?://\S+", re.IGNORECASE
)
_CREDENTIAL_RE = re.compile(
    r"(password|passwd|api_key|apikey|token|secret)=[^\s&\"']+", re.IGNORECASE
)

_LOG_FIELDS = (
    "event",
    "requestId",
    "method",
    "path",
    "statusCode",
    "durationMs",
    "userId",
    "code",
    "exceptionType",
)

_configured = False


def utc_now() -> str:
    return datetime.now(UTC).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def sanitize_text(value: str, limit: int = 200) -> str:
    """Strip DSNs and credentials, then cap the length."""
    cleaned = _CREDENTIAL_RE.sub(lambda match: f"{match.group(1)}=<redacted>", value)
    cleaned = _DSN_RE.sub("<redacted-dsn>", cleaned)
    return cleaned[:limit]


class JsonLogFormatter(logging.Formatter):
    """One JSON object per line; extra request fields travel via `extra=`."""

    def format(self, record: logging.LogRecord) -> str:
        payload: dict[str, Any] = {
            "ts": utc_now(),
            "level": record.levelname,
            "logger": record.name,
            "message": sanitize_text(record.getMessage(), limit=500),
        }
        for name in _LOG_FIELDS:
            value = getattr(record, name, None)
            if value is not None:
                payload[name] = value
        if record.exc_info and record.exc_info[0] is not None:
            payload.setdefault("exceptionType", record.exc_info[0].__name__)
            payload["exceptionMessage"] = sanitize_text(str(record.exc_info[1]))
        return json.dumps(payload, ensure_ascii=False, default=str)


def configure_logging(level: str = "INFO", json_output: bool = True) -> None:
    """Install one stdout handler. Safe to call from every app factory call."""

    global _configured
    root = logging.getLogger()
    root.setLevel(getattr(logging, level.upper(), logging.INFO))
    if _configured:
        return
    handler = logging.StreamHandler()
    if json_output:
        handler.setFormatter(JsonLogFormatter())
    else:
        handler.setFormatter(logging.Formatter("%(levelname)s %(name)s %(message)s"))
    handler.set_name("goalroute")
    root.addHandler(handler)
    _configured = True


class ErrorInbox:
    """Bounded, process-local record of recent server-side failures.

    Restarting the process clears it; no row leaves this process. Intended for
    local diagnostics only and never a replacement for persisted audit rows.
    """

    def __init__(self, capacity: int = 50) -> None:
        self.capacity = capacity
        self._items: deque[dict[str, Any]] = deque(maxlen=capacity)

    def record(
        self,
        *,
        request_id: str,
        method: str,
        path: str,
        status_code: int,
        code: str,
        message: str,
        exception_type: str | None = None,
    ) -> None:
        self._items.appendleft(
            {
                "timestamp": utc_now(),
                "requestId": request_id,
                "method": method,
                "path": path,
                "statusCode": status_code,
                "code": code,
                "exceptionType": exception_type,
                "message": sanitize_text(message),
            }
        )

    def recent(self, limit: int) -> list[dict[str, Any]]:
        return list(self._items)[:limit]

    def clear(self) -> None:
        self._items.clear()

    def __len__(self) -> int:
        return len(self._items)


class RequestMetrics:
    """Minimal process-local counters; no external metrics backend.

    Buckets are fixed and cheap on purpose: totals, per-status counts, count of
    5xx responses and duration sum/max. Percentiles are intentionally omitted
    because a real histogram would need a metrics store, which is out of scope.
    """

    def __init__(self) -> None:
        self.started_at = utc_now()
        self._monotonic_started = time.monotonic()
        self._lock = threading.Lock()
        self._total = 0
        self._status_counts: dict[str, int] = {}
        self._server_errors = 0
        self._duration_sum = 0.0
        self._duration_max = 0.0

    def observe(self, status_code: int, duration_ms: float) -> None:
        key = str(status_code)
        with self._lock:
            self._total += 1
            self._status_counts[key] = self._status_counts.get(key, 0) + 1
            if status_code >= 500:
                self._server_errors += 1
            self._duration_sum += duration_ms
            self._duration_max = max(self._duration_max, duration_ms)

    def snapshot(self) -> dict[str, Any]:
        with self._lock:
            average = round(self._duration_sum / self._total, 1) if self._total else 0.0
            return {
                "startedAt": self.started_at,
                "uptimeSeconds": round(time.monotonic() - self._monotonic_started, 1),
                "totalRequests": self._total,
                "statusCounts": dict(self._status_counts),
                "serverErrorCount": self._server_errors,
                "averageDurationMs": average,
                "maxDurationMs": round(self._duration_max, 1),
            }
