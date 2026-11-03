"""Error body aligned with Contract §3.1.

Shape: {"error": {"code", "message", "details"?, "requestId"?}}.
The message is safe to show. Auth and goal routes carry no details.
"""

from __future__ import annotations


class ApiError(Exception):
    """Raised by routes and dependencies; rendered by the app error handler."""

    def __init__(
        self,
        status_code: int,
        code: str,
        message: str,
        headers: dict[str, str] | None = None,
    ) -> None:
        super().__init__(message)
        self.status_code = status_code
        self.code = code
        self.message = message
        self.headers = headers


def error_body(
    *,
    code: str,
    message: str,
    request_id: str | None = None,
) -> dict[str, dict[str, str]]:
    error: dict[str, str] = {"code": code, "message": message}
    if request_id:
        error["requestId"] = request_id
    return {"error": error}
