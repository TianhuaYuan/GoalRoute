"""Password hashing, opaque tokens and cookie helpers (U-13 parameters).

Sessions carry an opaque token whose SHA-256 hash is the only stored value.
Cookies are HttpOnly session + readable CSRF (double submit), SameSite=Lax,
path `/`, 12-hour absolute expiry, Secure only when configured.
"""

from __future__ import annotations

import hashlib
import hmac
import secrets

from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError
from fastapi import Response

from app.core.config import Settings

SESSION_COOKIE_NAME = "goalroute_session"
CSRF_COOKIE_NAME = "XSRF-TOKEN"
CSRF_HEADER_NAME = "X-XSRF-TOKEN"

# U-13: Argon2id time_cost=3, memory_cost=64 MiB, parallelism=4,
# hash_len=32, salt_len=16.
_PASSWORD_HASHER = PasswordHasher(
    time_cost=3,
    memory_cost=64 * 1024,
    parallelism=4,
    hash_len=32,
    salt_len=16,
)


def hash_password(password: str) -> str:
    return _PASSWORD_HASHER.hash(password)


def verify_password(password_hash: str, password: str) -> bool:
    try:
        return _PASSWORD_HASHER.verify(password_hash, password)
    except (VerificationError, InvalidHashError):
        return False


# Verified when the email does not exist so that login spends the same Argon2
# work whether or not the account is real (no timing-based user enumeration).
_DUMMY_PASSWORD_HASH = _PASSWORD_HASHER.hash("goalroute-timing-dummy")


def verify_login_password(password_hash: str | None, password: str) -> bool:
    """Verify a login password, using a dummy hash for unknown accounts."""

    return verify_password(password_hash or _DUMMY_PASSWORD_HASH, password)


def new_token() -> str:
    return secrets.token_urlsafe(32)


def token_hash(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def token_matches_hash(token: str, stored_hash: str) -> bool:
    return hmac.compare_digest(token_hash(token), stored_hash)


def tokens_match(first: str, second: str) -> bool:
    """Compare two secrets in constant time.

    `hmac.compare_digest` raises `TypeError` for non-ASCII strings; encoding to
    bytes first turns a hostile header value into a normal mismatch instead of
    an unhandled exception (which surfaced as `500 INTERNAL_ERROR`).
    """

    return hmac.compare_digest(first.encode("utf-8"), second.encode("utf-8"))


def _max_age(settings: Settings) -> int:
    return settings.session_ttl_hours * 3600


def set_session_cookie(response: Response, token: str, settings: Settings) -> None:
    response.set_cookie(
        SESSION_COOKIE_NAME,
        token,
        max_age=_max_age(settings),
        path="/",
        httponly=True,
        samesite="lax",
        secure=settings.session_cookie_secure,
    )


def set_csrf_cookie(response: Response, token: str, settings: Settings) -> None:
    response.set_cookie(
        CSRF_COOKIE_NAME,
        token,
        max_age=_max_age(settings),
        path="/",
        httponly=False,
        samesite="lax",
        secure=settings.session_cookie_secure,
    )


def clear_auth_cookies(response: Response, settings: Settings) -> None:
    response.delete_cookie(
        SESSION_COOKIE_NAME,
        path="/",
        httponly=True,
        samesite="lax",
        secure=settings.session_cookie_secure,
    )
    response.delete_cookie(
        CSRF_COOKIE_NAME,
        path="/",
        httponly=False,
        samesite="lax",
        secure=settings.session_cookie_secure,
    )
