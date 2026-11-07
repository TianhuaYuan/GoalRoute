"""Cookie attribute checks that do not need a database.

The HTTP test client cannot emulate a browser, so these assert the exact
`Set-Cookie` attributes the server emits.
"""

from __future__ import annotations

from fastapi import Response

from app.core.config import Settings
from app.core.security import (
    CSRF_COOKIE_NAME,
    SESSION_COOKIE_NAME,
    clear_auth_cookies,
    new_token,
    set_csrf_cookie,
    set_session_cookie,
    tokens_match,
)


def _lines(response: Response) -> list[str]:
    return [
        value.decode("latin-1") if isinstance(value, bytes) else value
        for key, value in response.raw_headers
        if key.decode("latin-1").lower() == "set-cookie"
    ]


def _settings(*, secure: bool) -> Settings:
    return Settings(
        database_url="postgresql+psycopg://postgres:postgres@127.0.0.1:1/goalroute_dev",
        session_ttl_hours=12,
        session_cookie_secure=secure,
    )


def test_local_http_cookies_are_not_secure_but_keep_other_flags() -> None:
    settings = _settings(secure=False)
    response = Response()
    set_session_cookie(response, new_token(), settings)
    set_csrf_cookie(response, new_token(), settings)

    session_line = next(
        line for line in _lines(response) if line.startswith(f"{SESSION_COOKIE_NAME}=")
    )
    csrf_line = next(
        line for line in _lines(response) if line.startswith(f"{CSRF_COOKIE_NAME}=")
    )

    for line in (session_line, csrf_line):
        lowered = line.lower()
        assert "path=/" in lowered
        assert "max-age=43200" in lowered
        assert "samesite=lax" in lowered
        assert "secure" not in lowered  # local plain HTTP

    assert "httponly" in session_line.lower()
    assert "httponly" not in csrf_line.lower()  # double submit needs a readable token


def test_production_configuration_marks_cookies_secure() -> None:
    settings = _settings(secure=True)
    response = Response()
    set_session_cookie(response, new_token(), settings)
    set_csrf_cookie(response, new_token(), settings)
    assert all("secure" in line.lower() for line in _lines(response))


def test_logout_clears_both_cookies() -> None:
    settings = _settings(secure=False)
    response = Response()
    clear_auth_cookies(response, settings)
    lines = _lines(response)
    assert any(line.startswith(f"{SESSION_COOKIE_NAME}=") for line in lines)
    assert any(line.startswith(f"{CSRF_COOKIE_NAME}=") for line in lines)
    assert all("max-age=0" in line.lower() for line in lines)


def test_compare_digest_rejects_non_ascii_without_raising() -> None:
    # Regression: a non-ASCII client token used to raise TypeError and surface
    # as a 500 instead of a CSRF 403.
    assert tokens_match("t\u00f6ken", "token") is False
    assert tokens_match("token", "t\u00f6ken") is False
    assert tokens_match("token", "token") is True
