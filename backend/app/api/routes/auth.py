"""Auth routes: register, login, logout, current user, CSRF bootstrap.

These paths follow docs/design/api-skeleton.md §5.2 (local development,
2026-11-03). They are not part of the frozen Contract. Every unsafe method
(including register/login/logout) passes the double-submit CSRF dependency.
"""

from __future__ import annotations

from datetime import UTC, datetime, timedelta

from fastapi import APIRouter, Depends, Request, Response
from fastapi.responses import JSONResponse
from sqlalchemy import func, select, update
from sqlalchemy.exc import IntegrityError

from app.api.deps import require_csrf, require_user
from app.core.config import Settings
from app.core.db import session_scope
from app.core.errors import ApiError
from app.core.security import (
    CSRF_COOKIE_NAME,
    SESSION_COOKIE_NAME,
    clear_auth_cookies,
    hash_password,
    new_token,
    set_csrf_cookie,
    set_session_cookie,
    token_hash,
    token_matches_hash,
    verify_login_password,
)
from app.models.entities import AuthSession, User
from app.schemas.auth import AuthUser, LoginRequest, RegisterRequest

router = APIRouter(
    prefix="/auth",
    tags=["auth"],
    dependencies=[Depends(require_csrf)],
)

EMAIL_TAKEN = "This email is already registered."
INVALID_CREDENTIALS = "Email or password is incorrect."


def _auth_user(user: User) -> AuthUser:
    return AuthUser(
        userId=user.public_id,
        email=user.email,
        displayName=user.display_name,
        timezone=user.timezone,
    )


def _start_session(
    session,
    user: User,
    now: datetime,
    settings: Settings,
    *,
    rotated_from_id: int | None = None,
) -> tuple[str, str]:
    """Insert a new session row and return the raw session/CSRF tokens."""

    session_token = new_token()
    csrf_token = new_token()
    session.add(
        AuthSession(
            user_id=user.id,
            token_hash=token_hash(session_token),
            csrf_token_hash=token_hash(csrf_token),
            expires_at=now + timedelta(hours=settings.session_ttl_hours),
            rotated_from_id=rotated_from_id,
        )
    )
    return session_token, csrf_token


def _credential_response(
    status_code: int,
    user: User,
    session_token: str,
    csrf_token: str,
    settings: Settings,
) -> JSONResponse:
    response = JSONResponse(status_code=status_code, content=_auth_user(user).model_dump())
    set_session_cookie(response, session_token, settings)
    set_csrf_cookie(response, csrf_token, settings)
    return response


@router.get("/csrf", status_code=204)
def issue_csrf(request: Request) -> Response:
    """Issue a CSRF cookie, keeping it bound to the current session.

    With an existing session whose cookie already matches, nothing rotates.
    Otherwise a fresh token is issued and the session's stored hash follows it.
    """

    settings: Settings = request.app.state.settings
    response = Response(status_code=204)
    session_token = request.cookies.get(SESSION_COOKIE_NAME)
    if not session_token:
        set_csrf_cookie(response, new_token(), settings)
        return response

    cookie_token = request.cookies.get(CSRF_COOKIE_NAME)
    now = datetime.now(UTC)
    with session_scope(request.app.state.session_factory) as session:
        row = session.execute(
            select(AuthSession).where(AuthSession.token_hash == token_hash(session_token))
        ).scalar_one_or_none()
        if row is not None and row.revoked_at is None and row.expires_at > now:
            if cookie_token and token_matches_hash(cookie_token, row.csrf_token_hash):
                return response
            rotated = new_token()
            row.csrf_token_hash = token_hash(rotated)
            session.commit()
            set_csrf_cookie(response, rotated, settings)
            return response

    set_csrf_cookie(response, new_token(), settings)
    return response


@router.post("/register", status_code=201, response_model=AuthUser)
def register(payload: RegisterRequest, request: Request) -> JSONResponse:
    settings: Settings = request.app.state.settings
    factory = request.app.state.session_factory
    email = str(payload.email).lower()
    now = datetime.now(UTC)
    try:
        with session_scope(factory) as session:
            existing = session.execute(
                select(User.id).where(func.lower(User.email) == email)
            ).first()
            if existing is not None:
                raise ApiError(409, "EMAIL_ALREADY_REGISTERED", EMAIL_TAKEN)
            user = User(
                email=email,
                password_hash=hash_password(payload.password),
                display_name=payload.displayName,
            )
            session.add(user)
            session.flush()
            session.refresh(user)
            session_token, csrf_token = _start_session(session, user, now, settings)
            session.commit()
    except IntegrityError:
        raise ApiError(409, "EMAIL_ALREADY_REGISTERED", EMAIL_TAKEN) from None
    return _credential_response(201, user, session_token, csrf_token, settings)


@router.post("/login", response_model=AuthUser)
def login(payload: LoginRequest, request: Request) -> JSONResponse:
    settings: Settings = request.app.state.settings
    factory = request.app.state.session_factory
    email = str(payload.email).lower()
    with session_scope(factory) as session:
        user = session.execute(
            select(User).where(func.lower(User.email) == email)
        ).scalar_one_or_none()
        if user is None:
            # Spend the same Argon2 work as a wrong password before failing.
            verify_login_password(None, payload.password)
            raise ApiError(401, "INVALID_CREDENTIALS", INVALID_CREDENTIALS)
        if not verify_login_password(user.password_hash, payload.password):
            raise ApiError(401, "INVALID_CREDENTIALS", INVALID_CREDENTIALS)
        now = datetime.now(UTC)
        previous_id = session.execute(
            select(AuthSession.id)
            .where(AuthSession.user_id == user.id, AuthSession.revoked_at.is_(None))
            .order_by(AuthSession.id.desc())
            .limit(1)
        ).scalar_one_or_none()
        session.execute(
            update(AuthSession)
            .where(AuthSession.user_id == user.id, AuthSession.revoked_at.is_(None))
            .values(revoked_at=now)
        )
        session_token, csrf_token = _start_session(
            session, user, now, settings, rotated_from_id=previous_id
        )
        session.commit()
    return _credential_response(200, user, session_token, csrf_token, settings)


@router.post("/logout", status_code=204)
def logout(request: Request) -> Response:
    settings: Settings = request.app.state.settings
    factory = request.app.state.session_factory
    session_token = request.cookies.get(SESSION_COOKIE_NAME)
    if session_token:
        with session_scope(factory) as session:
            row = session.execute(
                select(AuthSession).where(
                    AuthSession.token_hash == token_hash(session_token)
                )
            ).scalar_one_or_none()
            if row is not None and row.revoked_at is None:
                row.revoked_at = datetime.now(UTC)
                session.commit()
    response = Response(status_code=204)
    clear_auth_cookies(response, settings)
    return response


@router.get("/me", response_model=AuthUser)
def me(user: User = Depends(require_user)) -> AuthUser:
    return _auth_user(user)
