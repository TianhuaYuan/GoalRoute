"""Request dependencies: CSRF double-submit and current-user resolution.

Identity always comes from the server-side session cookie; a client-supplied
userId is never trusted.
"""

from __future__ import annotations

from datetime import UTC, datetime

from fastapi import Request
from sqlalchemy import select

from app.core.db import session_scope
from app.core.errors import ApiError
from app.core.security import (
    CSRF_COOKIE_NAME,
    CSRF_HEADER_NAME,
    SESSION_COOKIE_NAME,
    token_hash,
    token_matches_hash,
    tokens_match,
)
from app.models.entities import AuthSession, User

SAFE_METHODS = frozenset({"GET", "HEAD", "OPTIONS"})


def _csrf_error() -> ApiError:
    return ApiError(403, "CSRF_TOKEN_INVALID", "CSRF token is missing or does not match.")


def _auth_error() -> ApiError:
    return ApiError(401, "AUTH_REQUIRED", "Authentication is required.")


def require_csrf(request: Request) -> None:
    """Double-submit check for unsafe methods, bound to the session when present."""

    if request.method in SAFE_METHODS:
        return
    cookie_token = request.cookies.get(CSRF_COOKIE_NAME)
    header_token = request.headers.get(CSRF_HEADER_NAME)
    if not cookie_token or not header_token or not tokens_match(cookie_token, header_token):
        raise _csrf_error()
    session_token = request.cookies.get(SESSION_COOKIE_NAME)
    if not session_token:
        return
    with session_scope(request.app.state.session_factory) as session:
        row = session.execute(
            select(AuthSession).where(AuthSession.token_hash == token_hash(session_token))
        ).scalar_one_or_none()
    if row is not None and not token_matches_hash(cookie_token, row.csrf_token_hash):
        raise _csrf_error()


def require_user(request: Request) -> User:
    """Resolve an unexpired, non-revoked session to its user."""

    session_token = request.cookies.get(SESSION_COOKIE_NAME)
    if not session_token:
        raise _auth_error()
    now = datetime.now(UTC)
    with session_scope(request.app.state.session_factory) as session:
        row = session.execute(
            select(AuthSession).where(
                AuthSession.token_hash == token_hash(session_token),
                AuthSession.revoked_at.is_(None),
                AuthSession.expires_at > now,
            )
        ).scalar_one_or_none()
        if row is None:
            raise _auth_error()
        user = session.get(User, row.user_id)
        if user is None:
            raise _auth_error()
        # Correlates structured log lines with a user without logging identity data.
        request.state.user_id = user.id
    return user


def require_user_with_csrf(request: Request) -> User:
    """Business routes: authentication first (401), then CSRF (403).

    Contract §5.1.1 requires 401 AUTH_REQUIRED for unauthenticated requests,
    so CSRF is not evaluated before the identity check here.
    """

    user = require_user(request)
    require_csrf(request)
    return user
