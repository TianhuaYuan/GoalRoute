"""Liveness and optional MySQL readiness. No other routes live here."""

from __future__ import annotations

import logging

from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse

from app.core.db import ping_database
from app.core.errors import error_body
from app.schemas.health import ErrorResponse, HealthStatus

logger = logging.getLogger(__name__)

root_router = APIRouter(tags=["health"])
v1_router = APIRouter(tags=["health"])


def _ok() -> HealthStatus:
    return HealthStatus(status="ok")


@root_router.get("/health", response_model=HealthStatus, operation_id="getHealth")
def get_health() -> HealthStatus:
    return _ok()


@v1_router.get("/health", response_model=HealthStatus, operation_id="getHealthV1")
def get_health_v1() -> HealthStatus:
    return _ok()


@v1_router.get(
    "/ready",
    response_model=HealthStatus,
    operation_id="getReady",
    responses={
        503: {
            "model": ErrorResponse,
            "description": "MySQL is unreachable.",
        }
    },
)
def get_ready(request: Request) -> HealthStatus | JSONResponse:
    try:
        ping_database(request.app.state.engine)
    except Exception as exc:
        logger.warning("readiness check failed: %s", type(exc).__name__)
        return JSONResponse(
            status_code=503,
            content=error_body(
                code="NOT_READY",
                message="Database is unavailable.",
                request_id=getattr(request.state, "request_id", None),
            ),
        )
    return _ok()
