"""Error body aligned with Contract §3.1.

Shape: {"error": {"code", "message", "details"?, "requestId"?}}.
The message is safe to show. This shell does not attach details.
"""

from __future__ import annotations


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
