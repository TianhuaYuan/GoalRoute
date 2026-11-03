"""Local-only failure inspection over the in-process error buffer.

No external error-reporting service is used (D-2026-11-04-13). The endpoint is
registered everywhere but answers only when `APP_ENV=local`; every other
environment gets the ordinary `404 RESOURCE_NOT_FOUND`.
"""

from __future__ import annotations

from fastapi import APIRouter, Query, Request

from app.core.errors import ApiError
from app.schemas.diagnostics import RecentErrorsOut

router = APIRouter(tags=["diagnostics"])


@router.get(
    "/diagnostics/errors",
    response_model=RecentErrorsOut,
    operation_id="listRecentErrors",
)
def list_recent_errors(
    request: Request, limit: int = Query(20, ge=1, le=50)
) -> RecentErrorsOut:
    if request.app.state.settings.app_env != "local":
        raise ApiError(404, "RESOURCE_NOT_FOUND", "Resource not found.")
    inbox = request.app.state.error_inbox
    return RecentErrorsOut(
        capacity=inbox.capacity,
        count=len(inbox),
        items=inbox.recent(limit),
    )
