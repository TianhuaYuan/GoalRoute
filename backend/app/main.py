"""FastAPI application factory for the local development shell."""

from __future__ import annotations

import asyncio
import contextlib
import json
import logging
import time
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from uuid import uuid4

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy import text
from starlette.exceptions import HTTPException as StarletteHTTPException

from app.api.router import register_routes
from app.core.config import Settings
from app.core.db import create_engine_from_settings, create_session_factory, session_scope
from app.core.errors import ApiError, error_body
from app.core.observability import ErrorInbox, RequestMetrics, configure_logging

logger = logging.getLogger(__name__)

INTERNAL_ERROR_CODE = "INTERNAL_ERROR"

# Applied to every response (D-2026-11-04-13). The API only returns JSON, so a
# minimal set is enough; CSP is left to the eventual frontend host.
_SECURITY_HEADERS = {
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "no-referrer",
    "Cache-Control": "no-store",
}

_HTTP_ERROR_CODES = {404: "RESOURCE_NOT_FOUND", 405: "METHOD_NOT_ALLOWED"}
_HTTP_ERROR_MESSAGES = {
    404: "Resource not found.",
    405: "Method not allowed.",
}


async def _purge_expired_sessions(settings: Settings, session_factory) -> None:
    """Delete expired auth sessions once per interval (single in-process task)."""

    while True:
        await asyncio.sleep(settings.session_cleanup_interval_seconds)
        try:
            with session_scope(session_factory) as session:
                session.execute(text("DELETE FROM auth_sessions WHERE expires_at < now()"))
                session.commit()
        except Exception as exc:  # pragma: no cover - logged, never fatal
            logger.warning("session cleanup failed: %s", type(exc).__name__)


def _route_template(request: Request) -> str:
    route = request.scope.get("route")
    template = getattr(route, "path", None)
    return template if isinstance(template, str) else "<unmatched>"


def _response_error(response: JSONResponse) -> tuple[str, str] | None:
    """Read the error code/message from a JSON error body, when present."""

    body = getattr(response, "body", None)
    if not body:
        return None
    try:
        payload = json.loads(body)
    except (TypeError, ValueError):
        return None
    error = payload.get("error") if isinstance(payload, dict) else None
    if not isinstance(error, dict):
        return None
    code = error.get("code")
    message = error.get("message")
    if not isinstance(code, str):
        return None
    return code, message if isinstance(message, str) else ""


def create_app(settings: Settings | None = None) -> FastAPI:
    settings = settings or Settings.from_env()
    configure_logging(settings.log_level, settings.log_json)
    engine = create_engine_from_settings(settings)
    session_factory = create_session_factory(engine)

    @asynccontextmanager
    async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
        cleanup_task = asyncio.create_task(
            _purge_expired_sessions(settings, session_factory)
        )
        try:
            yield
        finally:
            cleanup_task.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await cleanup_task
            engine.dispose()

    app = FastAPI(
        title="GoalRoute API",
        version="0.1.0",
        description=(
            "Local development shell: health/readiness, auth, goals, planning "
            "attempts, proposals and confirm."
        ),
        lifespan=lifespan,
    )
    app.state.settings = settings
    app.state.engine = engine
    app.state.session_factory = session_factory
    # Process-local generation owner; a restart creates a new owner id.
    app.state.executor_owner = str(uuid4())
    # Process-local diagnostics buffer; cleared by a restart (D-2026-11-04-13).
    app.state.error_inbox = ErrorInbox(settings.error_buffer_size)
    app.state.metrics = RequestMetrics()

    def record_failure(
        request: Request,
        request_id: str,
        code: str,
        message: str,
        status_code: int = 500,
        exception: BaseException | None = None,
    ) -> None:
        app.state.error_inbox.record(
            request_id=request_id,
            method=request.method,
            path=_route_template(request),
            status_code=status_code,
            code=code,
            message=message,
            exception_type=type(exception).__name__ if exception else None,
        )

    @app.middleware("http")
    async def observe_request(request: Request, call_next):
        request_id = str(uuid4())
        request.state.request_id = request_id
        started = time.perf_counter()

        try:
            response = await call_next(request)
        except Exception as exc:
            duration_ms = round((time.perf_counter() - started) * 1000, 1)
            logger.error(
                "unhandled exception",
                exc_info=exc,
                extra={
                    "event": "http_request",
                    "requestId": request_id,
                    "method": request.method,
                    "path": _route_template(request),
                    "statusCode": 500,
                    "durationMs": duration_ms,
                    "userId": getattr(request.state, "user_id", None),
                    "exceptionType": type(exc).__name__,
                },
            )
            record_failure(
                request,
                request_id,
                INTERNAL_ERROR_CODE,
                "Unexpected server error.",
                exception=exc,
            )
            response = JSONResponse(
                status_code=500,
                content=error_body(
                    code=INTERNAL_ERROR_CODE,
                    message="Unexpected server error.",
                    request_id=request_id,
                ),
            )
        else:
            duration_ms = round((time.perf_counter() - started) * 1000, 1)
            logger.info(
                "http_request",
                extra={
                    "event": "http_request",
                    "requestId": request_id,
                    "method": request.method,
                    "path": _route_template(request),
                    "statusCode": response.status_code,
                    "durationMs": duration_ms,
                    "userId": getattr(request.state, "user_id", None),
                },
            )
            if response.status_code >= 500:
                parsed = _response_error(response)
                code, message = parsed if parsed else (f"HTTP_{response.status_code}", "")
                record_failure(request, request_id, code, message, response.status_code)

        app.state.metrics.observe(response.status_code, duration_ms)
        response.headers["X-Request-ID"] = request_id
        for header, value in _SECURITY_HEADERS.items():
            response.headers.setdefault(header, value)
        return response

    @app.exception_handler(ApiError)
    async def api_error_handler(request: Request, exc: ApiError) -> JSONResponse:
        return JSONResponse(
            status_code=exc.status_code,
            content=error_body(
                code=exc.code,
                message=exc.message,
                request_id=getattr(request.state, "request_id", None),
                details=exc.details,
            ),
            headers=exc.headers,
        )

    @app.exception_handler(RequestValidationError)
    async def validation_error_handler(
        request: Request, exc: RequestValidationError
    ) -> JSONResponse:
        malformed = any(item.get("type") == "json_invalid" for item in exc.errors())
        if malformed:
            return JSONResponse(
                status_code=400,
                content=error_body(
                    code="MALFORMED_REQUEST",
                    message="The request body is not valid JSON.",
                    request_id=getattr(request.state, "request_id", None),
                ),
            )
        return JSONResponse(
            status_code=422,
            content=error_body(
                code="INVALID_REQUEST",
                message="Request body is invalid.",
                request_id=getattr(request.state, "request_id", None),
            ),
        )

    @app.exception_handler(StarletteHTTPException)
    async def http_exception_handler(
        request: Request, exc: StarletteHTTPException
    ) -> JSONResponse:
        # Framework-level 404/405 must still use the Contract §3.1 envelope.
        return JSONResponse(
            status_code=exc.status_code,
            content=error_body(
                code=_HTTP_ERROR_CODES.get(exc.status_code, "INVALID_REQUEST"),
                message=_HTTP_ERROR_MESSAGES.get(
                    exc.status_code, "Request could not be completed."
                ),
                request_id=getattr(request.state, "request_id", None),
            ),
            headers=getattr(exc, "headers", None),
        )

    @app.exception_handler(Exception)
    async def unhandled_exception_handler(
        request: Request, exc: Exception
    ) -> JSONResponse:
        # Fallback for failures raised inside the handlers above.
        request_id = getattr(request.state, "request_id", None) or str(uuid4())
        logger.error(
            "unhandled exception",
            exc_info=exc,
            extra={
                "event": "http_request",
                "requestId": request_id,
                "method": request.method,
                "path": _route_template(request),
                "statusCode": 500,
                "exceptionType": type(exc).__name__,
            },
        )
        record_failure(request, request_id, INTERNAL_ERROR_CODE, "Unexpected server error.", exception=exc)
        return JSONResponse(
            status_code=500,
            content=error_body(
                code=INTERNAL_ERROR_CODE,
                message="Unexpected server error.",
                request_id=request_id,
            ),
        )

    register_routes(app)

    origins = [item.strip() for item in settings.cors_origins.split(",") if item.strip()]
    if origins:
        app.add_middleware(
            CORSMiddleware,
            allow_origins=origins,
            allow_credentials=True,
            allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
            allow_headers=["Content-Type", "X-XSRF-TOKEN", "Idempotency-Key"],
            expose_headers=["X-Request-ID"],
        )

    return app


app = create_app()
