"""Local-only failure inspection and minimal runtime metrics.

No external error-reporting or metrics service is used (D-2026-11-04-13/-15).
Both endpoints are registered everywhere but answer only when `APP_ENV=local`;
every other environment gets the ordinary `404 RESOURCE_NOT_FOUND`.
"""

from __future__ import annotations

import logging

from fastapi import APIRouter, Query, Request
from sqlalchemy.exc import SQLAlchemyError

from app.core.db import session_scope
from app.core.errors import ApiError
from app.schemas.diagnostics import MetricsOut, PlanProviderOut, RecentErrorsOut
from app.services.model_settings import runtime_settings
from app.services.providers import describe_provider

router = APIRouter(tags=["diagnostics"])
logger = logging.getLogger(__name__)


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
    # Provider status is resolved locally; this endpoint never calls out.
    # The database row is merged when reachable so the same view reflects a
    # hot-saved configuration; a closed database keeps the endpoint total.
    settings = request.app.state.settings
    try:
        with session_scope(request.app.state.session_factory) as session:
            settings = runtime_settings(settings, session)
    except SQLAlchemyError:
        logger.warning("model settings unavailable for metrics; using environment values")
    return MetricsOut(
        **request.app.state.metrics.snapshot(),
        planProvider=PlanProviderOut(**describe_provider(settings)),
    )
