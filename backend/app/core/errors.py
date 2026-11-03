"""Error body aligned with Contract §3.1.

Shape: {"error": {"code", "message", "details"?, "requestId"?}}.
The message is safe to show. Auth and goal routes carry no details.
"""

from __future__ import annotations

from typing import Any


class ApiError(Exception):
    """Raised by routes and dependencies; rendered by the app error handler."""

    def __init__(
        self,
        status_code: int,
        code: str,
        message: str,
        headers: dict[str, str] | None = None,
        details: dict[str, Any] | None = None,
    ) -> None:
        super().__init__(message)
        self.status_code = status_code
        self.code = code
        self.message = message
        self.headers = headers
        self.details = details


def error_body(
    *,
    code: str,
    message: str,
    request_id: str | None = None,
    details: dict[str, Any] | None = None,
) -> dict[str, Any]:
    error: dict[str, Any] = {"code": code, "message": message}
    if details is not None:
        error["details"] = details
    if request_id:
        error["requestId"] = request_id
    return {"error": error}
