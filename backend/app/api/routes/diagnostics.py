"""Local-only failure inspection and minimal runtime metrics.

No external error-reporting or metrics service is used (D-2026-11-04-13/-15).
Both endpoints are registered everywhere but answer only when `APP_ENV=local`;
every other environment gets the ordinary `404 RESOURCE_NOT_FOUND`.
"""

from __future__ import annotations

from fastapi import APIRouter, Query, Request

from app.core.errors import ApiError
from app.schemas.diagnostics import MetricsOut, RecentErrorsOut

router = APIRouter(tags=["diagnostics"])


def _ensure_local(request: Request) -> None:
    if request.app.state.settings.app_env != "local":
        raise ApiError(404, "RESOURCE_NOT_FOUND", "Resource not found.")


@router.get(
    "/diagnostics/errors",
    response_model=RecentErrorsOut,
    operation_id="listRecentErrors",
)
def list_recent_errors(
    request: Request, limit: int = Query(20, ge=1, le=50)
) -> RecentErrorsOut:
    _ensure_local(request)
    inbox = request.app.state.error_inbox
    return RecentErrorsOut(
        capacity=inbox.capacity,
        count=len(inbox),
        items=inbox.recent(limit),
    )


@router.get(
    "/diagnostics/metrics",
    response_model=MetricsOut,
    operation_id="getRuntimeMetrics",
)
def get_runtime_metrics(request: Request) -> MetricsOut:
    _ensure_local(request)
    return MetricsOut(**request.app.state.metrics.snapshot())
