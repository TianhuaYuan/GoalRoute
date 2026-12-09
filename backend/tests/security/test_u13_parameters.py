"""U-13 参数定稿中被文档点名、但此前没有独立断言的两项（2026-11-20）。

1. 会话清理：每小时一次，删除 auth_sessions 中 expires_at < now() 的行。
2. Argon2id：time_cost=3、memory_cost=64 MiB、parallelism=4、hash_len=32、
   salt_len=16。

本文件只做 characterization，不改产品行为、不新增错误码、不引入依赖。
其余 U-13 参数（Cookie/CSRF/登录轮换/退出）已由 test_cookie_flags.py 与
test_csrf_session.py 覆盖，这里不重复。
"""

from __future__ import annotations

import asyncio
import base64
from contextlib import contextmanager
from types import SimpleNamespace

import pytest

import app.main as main_module
from app.core import security


def _decode_b64url_no_padding(value: str) -> bytes:
    return base64.b64decode(value + "=" * (-len(value) % 4))


def test_argon2_parameters_match_u13_finalization() -> None:
    encoded = security.hash_password("u13-parameter-check")

    parts = encoded.split("$")
    assert parts[1:] and parts[1] == "argon2id"
    assert "v=19" in parts[2]
    parameters = dict(item.split("=", 1) for item in parts[3].split(","))
    assert parameters == {"m": "65536", "t": "3", "p": "4"}

    salt = _decode_b64url_no_padding(parts[4])
    digest = _decode_b64url_no_padding(parts[5])
    assert len(salt) == 16
    assert len(digest) == 32

    assert security.verify_password(encoded, "u13-parameter-check") is True
    assert security.verify_password(encoded, "wrong-password") is False


def test_expired_session_cleanup_runs_hourly_and_deletes_expired_rows(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    settings = main_module.Settings()
    assert settings.session_cleanup_interval_seconds == 3600

    marker = object()
    statements: list[str] = []
    commits: list[int] = []
    sleeps: list[int] = []

    class _Session:
        def execute(self, statement: object) -> None:
            statements.append(str(statement))

        def commit(self) -> None:
            commits.append(1)

    @contextmanager
    def _scope(factory: object):
        assert factory is marker
        yield _Session()

    async def _fake_sleep(seconds: int) -> None:
        sleeps.append(seconds)
        if len(sleeps) > 1:
            # Break the infinite loop after one completed cleanup pass.
            raise asyncio.CancelledError

    monkeypatch.setattr(
        main_module, "asyncio", SimpleNamespace(sleep=_fake_sleep)
    )
    monkeypatch.setattr(main_module, "session_scope", _scope)

    with pytest.raises(asyncio.CancelledError):
        asyncio.run(main_module._purge_expired_sessions(settings, marker))

    assert sleeps[0] == 3600
    assert statements == ["DELETE FROM auth_sessions WHERE expires_at < now()"]
    assert len(commits) == 1
