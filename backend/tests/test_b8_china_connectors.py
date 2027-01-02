"""B8 verification & security tests for China-native connectors, importers, push tester, and presets.

Covers all 6 endpoints under /api/v1 against real PostgreSQL (0 skipped):
1. POST /api/v1/importers/bilibili/parse
2. POST /api/v1/importers/url-clip
3. POST /api/v1/connectors/leetcode-cn/pull
4. POST /api/v1/connectors/gitee/pull
5. POST /api/v1/channels/push/test
6. GET  /api/v1/integrations/china-presets

Includes:
- 401 AUTH_REQUIRED & 403 CSRF_TOKEN_INVALID enforcement across all endpoints
- Strict recursive camelCase verification on every JSON response
- Live httpx mocks, offline/timeout/502 graceful degradation, and real DB persistence
- GRTP hard invariants for LeetCode CN & Gitee (zero execution_logs writes,
  goals.revision strictly unchanged, pending_telemetry_records status='PENDING')
- Red-team SSRF gauntlet (IPv4/IPv6/169.254/100.64/decimal/hex/octal/shorthand/
  IPv4-mapped/NAT64/localhost/file/gopher/ftp/userinfo/DNS-rebinding/302-redirect)
- 5-channel webhook allowlist bypass attempts and zero-secret-leak assertions
- Cross-user 404 isolation
"""

from __future__ import annotations

import os
import socket
import uuid
from collections.abc import Iterator
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, text

from app.core.config import Settings
from app.core.db import session_scope
from app.main import create_app
from app.models.entities import ExecutionLog, Stage, Task
from app.services import china_connectors
from tests.api._support import (
    CSRF_HEADER,
    cleanup_accounts,
    create_goal,
    detail,
    error_code,
    headers,
    register,
)

EXPECTED_PENDING_DTO_KEYS: set[str] = {
    "recordId",
    "source",
    "externalEventId",
    "goalId",
    "taskId",
    "matchedTaskTitle",
    "title",
    "summary",
    "observedMinutes",
    "payload",
    "status",
    "createdAt",
    "resolvedAt",
}


def _assert_strict_camel_case(value: Any, path: str = "$") -> None:
    """Recursively verify that every JSON object key is strictly camelCase."""

    if isinstance(value, dict):
        for key, item in value.items():
            assert isinstance(key, str), f"Non-string key at {path}: {key!r}"
            assert "_" not in key, f"snake_case key leak at {path}.{key}"
            assert key and not key[0].isupper(), f"PascalCase key leak at {path}.{key}"
            _assert_strict_camel_case(item, f"{path}.{key}")
    elif isinstance(value, list):
        for idx, item in enumerate(value):
            _assert_strict_camel_case(item, f"{path}[{idx}]")


def _database_url_from_dotenv() -> str | None:
    env_path = Path(__file__).resolve().parents[2] / ".env"
    if not env_path.is_file():
        return None
    for raw_line in env_path.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, val = line.split("=", 1)
        if key.strip() == "DATABASE_URL":
            cleaned = val.strip().strip('"').strip("'")
            if cleaned.startswith("postgresql+psycopg://"):
                return cleaned
    return None


def _build_b8_settings() -> Settings:
    """Resolve reachable PostgreSQL settings without ever silently skipping."""

    settings = Settings.from_env()
    candidates = [settings.database_url]
    if not os.environ.get("DATABASE_URL"):
        dotenv_url = _database_url_from_dotenv()
        if dotenv_url and dotenv_url not in candidates:
            candidates.insert(0, dotenv_url)

    last_error: Exception | None = None
    for url in candidates:
        engine = create_engine(url, connect_args={"connect_timeout": 2})
        try:
            with engine.connect() as conn:
                conn.execute(text("SELECT 1"))
            return settings.model_copy(update={"database_url": url})
        except Exception as exc:  # pragma: no cover - diagnostic fallback
            last_error = exc
        finally:
            engine.dispose()

    raise RuntimeError(
        "PostgreSQL database is required for B8 tests but was unreachable. "
        f"Tried {len(candidates)} URL(s); last error: {last_error}"
    )


def _cleanup_b8_rows(app: Any, emails: list[str]) -> None:
    if not emails:
        return
    with session_scope(app.state.session_factory) as session:
        for email in emails:
            ids = [
                row[0]
                for row in session.execute(
                    text("SELECT id FROM users WHERE lower(email) = :email"),
                    {"email": email.lower()},
                ).all()
            ]
            if not ids:
                continue
            for table in (
                "review_cards",
                "pending_telemetry_records",
                "wechat_bindings",
                "personal_skills",
                "patrol_alerts",
                "user_memory_items",
            ):
                session.execute(
                    text(f"DELETE FROM {table} WHERE user_id = ANY(:ids)"),
                    {"ids": ids},
                )
        session.commit()
    cleanup_accounts(app, emails)


@pytest.fixture()
def b8_client() -> Iterator[tuple[TestClient, list[str]]]:
    app = create_app(_build_b8_settings())
    emails: list[str] = []
    with TestClient(app) as client:
        try:
            yield client, emails
        finally:
            _cleanup_b8_rows(app, emails)


def _count_execution_logs(app: Any, user_email: str) -> int:
    with session_scope(app.state.session_factory) as session:
        return int(
            session.execute(
                text(
                    "SELECT COUNT(*) FROM execution_logs el "
                    "JOIN users u ON u.id = el.user_id "
                    "WHERE lower(u.email) = :email"
                ),
                {"email": user_email.lower()},
            ).scalar_one()
        )


def _goal_revision(app: Any, goal_public_id: str) -> int:
    with session_scope(app.state.session_factory) as session:
        return int(
            session.execute(
                text("SELECT revision FROM goals WHERE public_id = :pid"),
                {"pid": goal_public_id},
            ).scalar_one()
        )


def _count_review_cards(app: Any, user_email: str, goal_public_id: str) -> int:
    with session_scope(app.state.session_factory) as session:
        return int(
            session.execute(
                text(
                    "SELECT COUNT(*) FROM review_cards rc "
                    "JOIN users u ON u.id = rc.user_id "
                    "JOIN goals g ON g.id = rc.goal_id "
                    "WHERE lower(u.email) = :email AND g.public_id = :pid"
                ),
                {"email": user_email.lower(), "pid": goal_public_id},
            ).scalar_one()
        )


def _pending_rows_for_user(
    app: Any, user_email: str
) -> list[tuple[str, str, str, dict[str, Any]]]:
    with session_scope(app.state.session_factory) as session:
        rows = session.execute(
            text(
                "SELECT ptr.source, ptr.external_event_id, ptr.status, ptr.payload "
                "FROM pending_telemetry_records ptr "
                "JOIN users u ON u.id = ptr.user_id "
                "WHERE lower(u.email) = :email "
                "ORDER BY ptr.id ASC"
            ),
            {"email": user_email.lower()},
        ).all()
        return [(str(r[0]), str(r[1]), str(r[2]), dict(r[3] or {})) for r in rows]


def _seed_overrun_execution_logs(app: Any, goal_public_id: str) -> None:
    """Seed completed tasks whose actual_minutes = 2x planned_minutes to raise optimismRatio > 1."""

    with session_scope(app.state.session_factory) as session:
        goal_row = session.execute(
            text("SELECT id, user_id FROM goals WHERE public_id = :pid"),
            {"pid": goal_public_id},
        ).one()
        goal_id, user_id = int(goal_row[0]), int(goal_row[1])
        stage = Stage(goal_id=goal_id, title="Calibration Stage", order_index=1)
        session.add(stage)
        session.flush()

        now = datetime.now(UTC)
        for idx in range(3):
            task = Task(
                goal_id=goal_id,
                stage_id=stage.id,
                title=f"Calibrated Task {idx + 1}",
                status="COMPLETED",
                due_date=(now.date() - timedelta(days=idx + 1)),
                priority="HIGH",
                planned_minutes=30,
                completion_criteria="Done",
                completed_at=now - timedelta(days=idx + 1),
            )
            session.add(task)
            session.flush()
            session.add(
                ExecutionLog(
                    user_id=user_id,
                    goal_id=goal_id,
                    task_id=task.id,
                    actual_minutes=60,
                    content="Took twice as long as estimated.",
                    recorded_at=now - timedelta(days=idx + 1),
                )
            )
        session.commit()


class _FakeStreamResponse:
    """Minimal context-manager mock for ``httpx.stream`` supporting chunk-level counting."""

    def __init__(
        self,
        *,
        status_code: int = 200,
        chunks: list[bytes] | None = None,
        headers_map: dict[str, str] | None = None,
        encoding: str = "utf-8",
    ) -> None:
        self.status_code = status_code
        self._chunks = chunks or []
        self.headers = httpx.Headers(headers_map or {"content-type": "text/html; charset=utf-8"})
        self.encoding = encoding
        self.chunks_yielded = 0

    def __enter__(self) -> _FakeStreamResponse:
        return self

    def __exit__(self, exc_type: Any, exc: Any, tb: Any) -> bool:
        return False

    def iter_bytes(self, chunk_size: int = 8192) -> Iterator[bytes]:
        _ = chunk_size
        for chunk in self._chunks:
            self.chunks_yielded += 1
            yield chunk


_REAL_GETADDRINFO = socket.getaddrinfo


def _make_dns_stub(
    intercepted_hosts: dict[str, list[str]],
) -> Any:
    """Stub ``socket.getaddrinfo`` only for specified test hosts, leaving DB host untouched."""

    def _stub(
        host: Any,
        port: Any,
        family: int = 0,
        type: int = 0,
        proto: int = 0,
        flags: int = 0,
    ) -> list[Any]:
        if isinstance(host, str) and host.lower() in intercepted_hosts:
            ips = intercepted_hosts[host.lower()]
            resolved_port = int(port) if isinstance(port, (int, str)) and str(port).isdigit() else 443
            return [
                (
                    socket.AF_INET6 if ":" in ip else socket.AF_INET,
                    socket.SOCK_STREAM,
                    6,
                    "",
                    (ip, resolved_port),
                )
                for ip in ips
            ]
        return _REAL_GETADDRINFO(host, port, family, type, proto, flags)

    return _stub


# ---------------------------------------------------------------------------
# 1. Auth (401) & CSRF (403) Protection Across All 6 B8 Endpoints
# ---------------------------------------------------------------------------


def test_b8_auth_and_csrf_protection(
    b8_client: tuple[TestClient, list[str]],
) -> None:
    """All 6 B8 endpoints enforce 401 AUTH_REQUIRED; all 5 POST endpoints enforce 403 CSRF."""

    client, emails = b8_client
    post_cases: list[tuple[str, dict[str, Any]]] = [
        (
            "/api/v1/importers/bilibili/parse",
            {"urlOrBvid": "BV1xx411c7mD"},
        ),
        (
            "/api/v1/importers/url-clip",
            {"rawText": "# 标题\n这是一段测试剪藏内容。"},
        ),
        (
            "/api/v1/connectors/leetcode-cn/pull",
            {"username": "goalroute_cn"},
        ),
        (
            "/api/v1/connectors/gitee/pull",
            {"username": "goalroute-cn"},
        ),
        (
            "/api/v1/channels/push/test",
            {
                "channel": "bark",
                "endpointOrKey": "AbCdEf1234567890",
                "title": "测试",
                "body": "内容",
            },
        ),
    ]

    # Anonymous calls -> 401 AUTH_REQUIRED
    anon_get = client.get("/api/v1/integrations/china-presets")
    assert anon_get.status_code == 401, anon_get.text
    assert error_code(anon_get) == "AUTH_REQUIRED"

    csrf_hdrs = headers(client)
    for path, payload in post_cases:
        resp = client.post(path, json=payload, headers=csrf_hdrs)
        assert resp.status_code == 401, f"{path}: {resp.text}"
        assert error_code(resp) == "AUTH_REQUIRED", path

    # Authenticated without CSRF header / wrong CSRF header -> 403 CSRF_TOKEN_INVALID
    register(client, emails, prefix="b8-auth")
    for path, payload in post_cases:
        missing_csrf = client.post(path, json=payload)
        assert missing_csrf.status_code == 403, f"{path} missing CSRF: {missing_csrf.text}"
        assert error_code(missing_csrf) == "CSRF_TOKEN_INVALID", path

        wrong_csrf = client.post(
            path,
            json=payload,
            headers={CSRF_HEADER: "wrong-csrf-token"},
        )
        assert wrong_csrf.status_code == 403, f"{path} wrong CSRF: {wrong_csrf.text}"
        assert error_code(wrong_csrf) == "CSRF_TOKEN_INVALID", path


# ---------------------------------------------------------------------------
# 2. Bilibili Course Importer
# ---------------------------------------------------------------------------


def test_b8_bilibili_live_calibration_db_create_and_fallback(
    b8_client: tuple[TestClient, list[str]],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Bilibili importer parses live multi-P JSON, calibrates via cognitive twin, creates DB goal,
    gracefully falls back when offline, and rejects invalid BV ids with 422."""

    client, emails = b8_client
    register(client, emails, prefix="b8-bili")
    seed_goal = create_goal(client, title="B8 Bilibili Calibration Seed")
    _seed_overrun_execution_logs(client.app, seed_goal["goalId"])

    captured_calls: list[dict[str, Any]] = []

    def _fake_bili_get(url: str, **kwargs: Any) -> httpx.Response:
        captured_calls.append({"url": url, "kwargs": kwargs})
        req = httpx.Request("GET", url)
        return httpx.Response(
            200,
            request=req,
            json={
                "code": 0,
                "data": {
                    "bvid": "BV1xx411c7mD",
                    "title": "Python 3.12 工程实战全栈课程",
                    "desc": "覆盖 FastAPI、PostgreSQL 与异步架构。",
                    "duration": 9600,
                    "owner": {"name": "码农实验室"},
                    "pages": [
                        {"page": 1, "part": "环境搭建与项目结构", "duration": 1800},
                        {"page": 2, "part": "FastAPI 路由与依赖注入", "duration": 2400},
                        {"page": 3, "part": "SQLAlchemy 2.0 事务建模", "duration": 2700},
                        {"page": 4, "part": "自动化测试与容器部署", "duration": 2700},
                    ],
                },
            },
        )

    monkeypatch.setattr(china_connectors.httpx, "get", _fake_bili_get)

    # 1. Live parse with full URL + cognitive calibration enabled
    resp_cal = client.post(
        "/api/v1/importers/bilibili/parse",
        json={
            "urlOrBvid": "https://www.bilibili.com/video/BV1xx411c7mD/?p=2",
            "weeklyAvailableMinutes": 240,
            "applyCognitiveCalibration": True,
            "createGoal": False,
        },
        headers=headers(client),
    )
    assert resp_cal.status_code == 200, resp_cal.text
    data_cal = resp_cal.json()
    _assert_strict_camel_case(data_cal)
    assert data_cal["source"] == "bilibili_live"
    assert data_cal["bvid"] == "BV1xx411c7mD"
    assert data_cal["author"] == "码农实验室"
    assert "Python 3.12" in data_cal["title"]
    assert data_cal["optimismRatio"] > 1.0
    assert data_cal["calibratedMinutes"] > data_cal["totalMinutes"]
    assert data_cal["createdGoalId"] is None
    assert data_cal["goalId"] is None
    assert len(data_cal["stages"]) >= 2
    assert sum(len(s["tasks"]) for s in data_cal["stages"]) == 4

    assert len(captured_calls) == 1
    assert captured_calls[0]["url"] == (
        "https://api.bilibili.com/x/web-interface/view?bvid=BV1xx411c7mD"
    )
    assert captured_calls[0]["kwargs"]["follow_redirects"] is False
    assert captured_calls[0]["kwargs"]["headers"]["Referer"] == "https://www.bilibili.com"

    # 2. Live parse without cognitive calibration -> calibratedMinutes == totalMinutes
    resp_raw = client.post(
        "/api/v1/importers/bilibili/parse",
        json={
            "urlOrBvid": "BV1xx411c7mD",
            "weeklyAvailableMinutes": 240,
            "applyCognitiveCalibration": False,
            "createGoal": False,
        },
        headers=headers(client),
    )
    assert resp_raw.status_code == 200, resp_raw.text
    data_raw = resp_raw.json()
    _assert_strict_camel_case(data_raw)
    assert data_raw["calibratedMinutes"] == data_raw["totalMinutes"]

    # 3. createGoal=True persists Goal + Stage + Task + GoalAudit in real DB
    resp_create = client.post(
        "/api/v1/importers/bilibili/parse",
        json={
            "urlOrBvid": "BV1xx411c7mD",
            "weeklyAvailableMinutes": 360,
            "applyCognitiveCalibration": True,
            "createGoal": True,
        },
        headers=headers(client),
    )
    assert resp_create.status_code == 200, resp_create.text
    data_create = resp_create.json()
    _assert_strict_camel_case(data_create)
    created_gid = data_create["createdGoalId"]
    assert created_gid and created_gid == data_create["goalId"]

    goal_view = detail(client, created_gid)
    assert goal_view["goal"]["title"] == data_create["title"]
    assert len(goal_view["stages"]) == len(data_create["stages"])
    assert len(goal_view["tasks"]) == 4

    with session_scope(client.app.state.session_factory) as session:
        audit_count = int(
            session.execute(
                text(
                    "SELECT COUNT(*) FROM goal_audits ga "
                    "JOIN goals g ON g.id = ga.goal_id "
                    "WHERE g.public_id = :pid"
                ),
                {"pid": created_gid},
            ).scalar_one()
        )
        assert audit_count >= 1 + len(data_create["stages"]) + 4

    # 4. Offline fallback on timeout and HTTP 502
    def _timeout_get(url: str, **kwargs: Any) -> httpx.Response:
        raise httpx.ConnectTimeout("timeout", request=httpx.Request("GET", url))

    monkeypatch.setattr(china_connectors.httpx, "get", _timeout_get)
    resp_offline = client.post(
        "/api/v1/importers/bilibili/parse",
        json={"urlOrBvid": "BV1Ab2Cd3Ef4", "createGoal": False},
        headers=headers(client),
    )
    assert resp_offline.status_code == 200, resp_offline.text
    data_offline = resp_offline.json()
    _assert_strict_camel_case(data_offline)
    assert data_offline["source"] == "offline_fallback"
    assert data_offline["bvid"] == "BV1Ab2Cd3Ef4"
    assert len(data_offline["stages"]) >= 2

    def _error_502_get(url: str, **kwargs: Any) -> httpx.Response:
        return httpx.Response(502, request=httpx.Request("GET", url), text="Bad Gateway")

    monkeypatch.setattr(china_connectors.httpx, "get", _error_502_get)
    resp_502 = client.post(
        "/api/v1/importers/bilibili/parse",
        json={"urlOrBvid": "BV1Ab2Cd3Ef4"},
        headers=headers(client),
    )
    assert resp_502.status_code == 200, resp_502.text
    assert resp_502.json()["source"] == "offline_fallback"

    # 4b. Edge case: pages=[] + huge duration must complete fast without CPU spin/DoS
    def _huge_duration_get(url: str, **kwargs: Any) -> httpx.Response:
        return httpx.Response(
            200,
            request=httpx.Request("GET", url),
            json={
                "code": 0,
                "data": {
                    "bvid": "BV1Ab2Cd3Ef4",
                    "title": "超长公开课合集",
                    "desc": "无分P但总时长极大边界测试",
                    "duration": 999_999_999,
                    "owner": {"name": "边界测试UP"},
                    "pages": [],
                },
            },
        )

    monkeypatch.setattr(china_connectors.httpx, "get", _huge_duration_get)
    started = datetime.now(UTC)
    resp_huge_dur = client.post(
        "/api/v1/importers/bilibili/parse",
        json={"urlOrBvid": "BV1Ab2Cd3Ef4", "createGoal": False},
        headers=headers(client),
    )
    elapsed_sec = (datetime.now(UTC) - started).total_seconds()
    assert resp_huge_dur.status_code == 200, resp_huge_dur.text
    assert elapsed_sec < 2.0, f"Bilibili huge duration took too long ({elapsed_sec:.2f}s)"
    _assert_strict_camel_case(resp_huge_dur.json())
    assert resp_huge_dur.json()["source"] == "bilibili_live"

    # 5. Invalid BV ids rejected with 422 without outbound HTTP calls
    def _must_not_call(*args: Any, **kwargs: Any) -> Any:
        raise AssertionError("httpx.get must not be called for invalid BV ids")

    monkeypatch.setattr(china_connectors.httpx, "get", _must_not_call)
    for bad_bv in (
        "av170001",
        "BV12345",
        "BV12345678901",
        "https://www.bilibili.com/video/not-a-bvid",
        "BV1xx411c7mD\r\nX-Inject: 1",
    ):
        bad_resp = client.post(
            "/api/v1/importers/bilibili/parse",
            json={"urlOrBvid": bad_bv},
            headers=headers(client),
        )
        assert bad_resp.status_code == 422, f"Expected 422 for {bad_bv!r}: {bad_resp.text}"
        assert error_code(bad_resp) == "INVALID_REQUEST"


# ---------------------------------------------------------------------------
# 3. URL Clipper + Streaming 100KB Cap + Flashcard Idempotency + SSRF Gauntlet
# ---------------------------------------------------------------------------


def test_b8_url_clip_live_truncation_rawtext_flashcards_and_isolation(
    b8_client: tuple[TestClient, list[str]],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """URL clipper extracts HTML safely, enforces 100KB streaming cap, saves idempotent SM-2 cards,
    supports rawText & offline fallback, and returns 404 on cross-user goalId."""

    client, emails = b8_client
    user_a = register(client, emails, prefix="b8-clip-a")
    goal_a = create_goal(client, title="User A Clip Goal")
    goal_a_id = goal_a["goalId"]

    # Register User B in a separate TestClient cookie jar to test cross-user 404 isolation
    with TestClient(client.app) as client_b:
        register(client_b, emails, prefix="b8-clip-b")
        goal_b = create_goal(client_b, title="User B Private Goal")
        goal_b_id = goal_b["goalId"]

    monkeypatch.setattr(
        china_connectors.socket,
        "getaddrinfo",
        _make_dns_stub({"example.com": ["93.184.216.34"]}),
    )

    stream_kwargs_log: list[dict[str, Any]] = []
    sample_html = (
        "<!doctype html><html><head>"
        "<title>分布式系统一致性笔记</title>"
        '<meta name="description" content="深入梳理 Raft 选主与日志复制核心不变量。">'
        "<script>alert('xss_should_strip')</script>"
        "</head><body>"
        "<h1>Raft 共识算法拆解</h1>"
        "<p>Raft 将一致性问题拆分为领导者选举、日志复制与安全性三个子问题。</p>"
        "<h2>任期与心跳机制</h2>"
        "<p>领导者通过周期性 AppendEntries 心跳维持权威并同步提交索引。</p>"
        "<h2>日志匹配特性</h2>"
        "<p>如果两个日志条目拥有相同的索引与任期，则它们存储相同的指令。</p>"
        "</body></html>"
    ).encode("utf-8")

    def _fake_stream_live(method: str, url: str, **kwargs: Any) -> _FakeStreamResponse:
        stream_kwargs_log.append({"method": method, "url": url, "kwargs": kwargs})
        return _FakeStreamResponse(status_code=200, chunks=[sample_html])

    monkeypatch.setattr(china_connectors.httpx, "stream", _fake_stream_live)

    # 1. Live URL clip in goal_draft mode
    resp_live = client.post(
        "/api/v1/importers/url-clip",
        json={"url": "https://example.com/raft-notes", "mode": "goal_draft"},
        headers=headers(client),
    )
    assert resp_live.status_code == 200, resp_live.text
    live_data = resp_live.json()
    _assert_strict_camel_case(live_data)
    assert live_data["source"] == "url_live"
    assert live_data["title"] == "分布式系统一致性笔记"
    assert "xss_should_strip" not in live_data["excerpt"]
    assert live_data["truncated"] is False
    assert live_data["bytesRead"] == len(sample_html)
    assert len(live_data["actionItems"]) >= 3
    assert len(live_data["flashcards"]) >= 3
    assert stream_kwargs_log[0]["kwargs"]["follow_redirects"] is False
    stream_hdrs = {
        k.lower(): v for k, v in (stream_kwargs_log[0]["kwargs"].get("headers") or {}).items()
    }
    assert stream_hdrs.get("accept-encoding") == "identity"

    # 2. >100KB streaming truncation without OOM (stops reading early)
    big_chunk = ("<p>" + ("A" * 16_377) + "</p>").encode("utf-8")
    big_stream = _FakeStreamResponse(status_code=200, chunks=[big_chunk] * 40)
    monkeypatch.setattr(
        china_connectors.httpx,
        "stream",
        lambda method, url, **kwargs: big_stream,
    )
    resp_big = client.post(
        "/api/v1/importers/url-clip",
        json={"url": "https://example.com/huge-article", "mode": "goal_draft"},
        headers=headers(client),
    )
    assert resp_big.status_code == 200, resp_big.text
    big_data = resp_big.json()
    _assert_strict_camel_case(big_data)
    assert big_data["bytesRead"] == china_connectors.URL_CLIP_MAX_BYTES
    assert big_data["truncated"] is True
    assert big_stream.chunks_yielded < 40, "Streaming cap must stop reading before consuming full body"

    # 3. mode='flashcards' + own goalId writes review_cards idempotently
    raw_note = (
        "# 计算机网络高频考点\n"
        "## TCP 三次握手与四次挥手\n"
        "三次握手同步双方初始序列号，防止历史失效连接请求造成资源浪费。\n"
        "## 拥塞控制四个阶段\n"
        "慢启动、拥塞避免、快重传与快恢复共同动态调整拥塞窗口。\n"
    )
    resp_fc1 = client.post(
        "/api/v1/importers/url-clip",
        json={"rawText": raw_note, "mode": "flashcards", "goalId": goal_a_id},
        headers=headers(client),
    )
    assert resp_fc1.status_code == 200, resp_fc1.text
    fc1 = resp_fc1.json()
    _assert_strict_camel_case(fc1)
    assert fc1["source"] == "raw_text"
    assert fc1["goalId"] == goal_a_id
    assert fc1["savedFlashcardsCount"] == len(fc1["flashcards"])
    assert fc1["savedFlashcardsCount"] >= 3
    assert fc1["duplicateFlashcardsCount"] == 0
    assert len(fc1["cardIds"]) == fc1["savedFlashcardsCount"]
    assert _count_review_cards(client.app, user_a, goal_a_id) == fc1["savedFlashcardsCount"]

    # Repeat exact call -> deduplicated in DB
    resp_fc2 = client.post(
        "/api/v1/importers/url-clip",
        json={"rawText": raw_note, "mode": "flashcards", "goalId": goal_a_id},
        headers=headers(client),
    )
    assert resp_fc2.status_code == 200, resp_fc2.text
    fc2 = resp_fc2.json()
    _assert_strict_camel_case(fc2)
    assert fc2["savedFlashcardsCount"] == 0
    assert fc2["duplicateFlashcardsCount"] == len(fc2["flashcards"])
    assert fc2["cardIds"] == fc1["cardIds"]
    assert _count_review_cards(client.app, user_a, goal_a_id) == fc1["savedFlashcardsCount"]

    # 4. Offline / timeout degradation (with and without rawText)
    def _timeout_stream(method: str, url: str, **kwargs: Any) -> Any:
        raise httpx.ConnectTimeout("timeout", request=httpx.Request(method, url))

    monkeypatch.setattr(china_connectors.httpx, "stream", _timeout_stream)
    resp_fallback_raw = client.post(
        "/api/v1/importers/url-clip",
        json={
            "url": "https://example.com/slow-page",
            "rawText": "# 备用正文\n网络超时时回退使用直贴文本。",
            "mode": "goal_draft",
        },
        headers=headers(client),
    )
    assert resp_fallback_raw.status_code == 200, resp_fallback_raw.text
    assert resp_fallback_raw.json()["source"] == "raw_text_fallback"

    resp_fallback_offline = client.post(
        "/api/v1/importers/url-clip",
        json={"url": "https://example.com/slow-page", "mode": "goal_draft"},
        headers=headers(client),
    )
    assert resp_fallback_offline.status_code == 200, resp_fallback_offline.text
    assert resp_fallback_offline.json()["source"] == "offline_fallback"

    # 5. Cross-user goalId -> 404 RESOURCE_NOT_FOUND
    resp_cross = client.post(
        "/api/v1/importers/url-clip",
        json={"rawText": raw_note, "mode": "flashcards", "goalId": goal_b_id},
        headers=headers(client),
    )
    assert resp_cross.status_code == 404, resp_cross.text
    assert error_code(resp_cross) == "RESOURCE_NOT_FOUND"

    # 6. Neither url nor rawText -> 422
    resp_empty = client.post(
        "/api/v1/importers/url-clip",
        json={"mode": "goal_draft"},
        headers=headers(client),
    )
    assert resp_empty.status_code == 422, resp_empty.text


def test_b8_url_clip_ssrf_hell_gauntlet(
    b8_client: tuple[TestClient, list[str]],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Red-team SSRF gauntlet: every private/loopback/metadata/scheme/userinfo/DNS-rebind/
    redirect attack vector returns 422 SSRF_BLOCKED without issuing any outbound request."""

    client, emails = b8_client
    register(client, emails, prefix="b8-ssrf")

    def _forbid_network(*args: Any, **kwargs: Any) -> Any:
        raise AssertionError("Outbound httpx.stream MUST NOT execute for SSRF URLs")

    monkeypatch.setattr(china_connectors.httpx, "stream", _forbid_network)

    blocked_urls = [
        "http://127.0.0.1/",
        "http://127.0.0.1:8000/health",
        "http://[::1]/",
        "http://[::ffff:127.0.0.1]/",
        "http://[::ffff:169.254.169.254]/latest/meta-data/",
        "http://[64:ff9b::127.0.0.1]/",
        "http://0.0.0.0/",
        "http://169.254.169.254/latest/meta-data/",
        "http://10.0.0.1/",
        "http://172.16.0.1/",
        "http://192.168.1.1/",
        "http://100.64.0.1/",
        "http://2130706433/",
        "http://0x7f000001/",
        "http://0177.0.0.1/",
        "http://127.1/",
        "http://localhost/",
        "http://sub.localhost/secret",
        "http://metadata.google.internal/",
        "http://printer.local/",
        "file:///etc/passwd",
        "gopher://127.0.0.1:6379/_INFO",
        "ftp://example.com/file.txt",
        "javascript:alert(1)",
        "data:text/html,<h1>hi</h1>",
        "https://example.com@127.0.0.1/",
        "https://user:pass@example.com/path",
        "http://127。0。0。1/",
        # Round 2 red-team vectors: malformed IPv6, percent-encoded hosts, Zone-ID,
        # single-label internal Docker hostnames, special IPv6 encodings, fragment/backslash tricks
        "http://[::1",
        "http://[invalid/path",
        "http://%31%32%37%2e%30%2e%30%2e%31/",
        "http://127.0.0.%31/",
        "http://%6c%6f%63%61%6c%68%6f%73%74/",
        "http://[2001:4860:4860::8888%25eth0]/",
        "http://goalroute-db:5432/",
        "http://redis:6379/",
        "http://metadata/",
        "http://[::ffff:0:127.0.0.1]/",
        "http://[::127.0.0.1]/",
        "http://[64:ff9b:1::127.0.0.1]/",
        "https://127.0.0.1#@example.com/",
        "https://example.com\\@127.0.0.1/",
    ]

    for evil_url in blocked_urls:
        resp = client.post(
            "/api/v1/importers/url-clip",
            json={"url": evil_url, "mode": "goal_draft"},
            headers=headers(client),
        )
        assert resp.status_code == 422, f"SSRF not blocked for {evil_url!r}: {resp.text}"
        assert error_code(resp) == "SSRF_BLOCKED", f"Wrong code for {evil_url!r}: {resp.text}"

    # Even when rawText is also supplied, malicious URL must STILL be strictly blocked (no downgrade)
    resp_with_raw = client.post(
        "/api/v1/importers/url-clip",
        json={
            "url": "http://169.254.169.254/latest/meta-data/",
            "rawText": "harmless fallback text",
            "mode": "goal_draft",
        },
        headers=headers(client),
    )
    assert resp_with_raw.status_code == 422, resp_with_raw.text
    assert error_code(resp_with_raw) == "SSRF_BLOCKED"

    # DNS resolution returning private / loopback / metadata / mixed IPs -> 422 SSRF_BLOCKED
    for resolved_ips in (
        ["127.0.0.1"],
        ["169.254.169.254"],
        ["10.0.0.9"],
        ["::1"],
        ["::ffff:192.168.0.1"],
        ["93.184.216.34", "100.64.0.12"],
    ):
        monkeypatch.setattr(
            china_connectors.socket,
            "getaddrinfo",
            _make_dns_stub({"rebind.example.com": resolved_ips}),
        )
        resp_dns = client.post(
            "/api/v1/importers/url-clip",
            json={"url": "https://rebind.example.com/page", "mode": "goal_draft"},
            headers=headers(client),
        )
        assert resp_dns.status_code == 422, f"DNS SSRF not blocked for {resolved_ips}: {resp_dns.text}"
        assert error_code(resp_dns) == "SSRF_BLOCKED"

    # 302 redirect targeting metadata IP -> 422 SSRF_BLOCKED (never follows redirect)
    monkeypatch.setattr(
        china_connectors.socket,
        "getaddrinfo",
        _make_dns_stub({"example.com": ["93.184.216.34"]}),
    )
    monkeypatch.setattr(
        china_connectors.httpx,
        "stream",
        lambda method, url, **kwargs: _FakeStreamResponse(
            status_code=302,
            headers_map={"location": "http://169.254.169.254/latest/meta-data/"},
        ),
    )
    resp_redir = client.post(
        "/api/v1/importers/url-clip",
        json={"url": "https://example.com/redirect-to-meta", "mode": "goal_draft"},
        headers=headers(client),
    )
    assert resp_redir.status_code == 422, resp_redir.text
    assert error_code(resp_redir) == "SSRF_BLOCKED"

    # 302 redirect with malformed IPv6 Location -> 422 SSRF_BLOCKED (never 500)
    monkeypatch.setattr(
        china_connectors.httpx,
        "stream",
        lambda method, url, **kwargs: _FakeStreamResponse(
            status_code=302,
            headers_map={"location": "http://[::1"},
        ),
    )
    resp_redir_bad = client.post(
        "/api/v1/importers/url-clip",
        json={"url": "https://example.com/redirect-malformed-ipv6", "mode": "goal_draft"},
        headers=headers(client),
    )
    assert resp_redir_bad.status_code == 422, resp_redir_bad.text
    assert error_code(resp_redir_bad) == "SSRF_BLOCKED"


# ---------------------------------------------------------------------------
# 4. LeetCode CN Connector (GRTP Invariants)
# ---------------------------------------------------------------------------


def test_b8_leetcode_cn_live_idempotent_fallback_and_invariants(
    b8_client: tuple[TestClient, list[str]],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """LeetCode CN pull stages idempotently into pending_telemetry_records(source='leetcode',
    status='PENDING'), never writes execution_logs, never advances goals.revision, degrades
    gracefully offline, and isolates cross-user goalId with 404."""

    client, emails = b8_client
    user_a = register(client, emails, prefix="b8-lc-a")
    goal_a = create_goal(client, title="LeetCode CN 算法冲刺")
    goal_a_id = goal_a["goalId"]
    rev_before = _goal_revision(client.app, goal_a_id)
    logs_before = _count_execution_logs(client.app, user_a)

    with TestClient(client.app) as client_b:
        register(client_b, emails, prefix="b8-lc-b")
        goal_b_id = create_goal(client_b, title="User B Goal")["goalId"]

    captured: list[dict[str, Any]] = []

    def _fake_lc_post(url: str, **kwargs: Any) -> httpx.Response:
        captured.append({"url": url, "kwargs": kwargs})
        return httpx.Response(
            200,
            request=httpx.Request("POST", url),
            json={
                "data": {
                    "userProfileUserQuestionProgressV2": {
                        "numAcceptedQuestions": [
                            {"difficulty": "EASY", "count": 55},
                            {"difficulty": "MEDIUM", "count": 38},
                            {"difficulty": "HARD", "count": 12},
                        ]
                    }
                }
            },
        )

    monkeypatch.setattr(china_connectors.httpx, "post", _fake_lc_post)

    resp1 = client.post(
        "/api/v1/connectors/leetcode-cn/pull",
        json={"username": "algo_master_cn", "goalId": goal_a_id},
        headers=headers(client),
    )
    assert resp1.status_code == 200, resp1.text
    d1 = resp1.json()
    _assert_strict_camel_case(d1)
    assert d1["source"] == "leetcode_cn_live"
    assert d1["username"] == "algo_master_cn"
    assert d1["easySolved"] == 55
    assert d1["mediumSolved"] == 38
    assert d1["hardSolved"] == 12
    assert d1["totalSolved"] == 105
    assert d1["stagedNew"] == 1
    assert d1["duplicates"] == 0
    assert len(d1["records"]) == 1
    assert set(d1["records"][0].keys()) == EXPECTED_PENDING_DTO_KEYS
    assert d1["records"][0]["source"] == "leetcode"
    assert d1["records"][0]["status"] == "PENDING"
    assert d1["records"][0]["goalId"] == goal_a_id

    assert captured[0]["url"] == "https://leetcode.cn/graphql/"
    assert captured[0]["kwargs"]["follow_redirects"] is False
    assert captured[0]["kwargs"]["headers"]["Referer"] == "https://leetcode.cn/u/algo_master_cn/"

    # Hard invariants: execution_logs unchanged & goals.revision unchanged
    assert _count_execution_logs(client.app, user_a) == logs_before
    assert _goal_revision(client.app, goal_a_id) == rev_before
    rows = _pending_rows_for_user(client.app, user_a)
    assert len(rows) == 1
    assert rows[0][0] == "leetcode"
    assert rows[0][2] == "PENDING"

    # Repeat pull -> idempotent deduplication
    resp2 = client.post(
        "/api/v1/connectors/leetcode-cn/pull",
        json={"username": "algo_master_cn", "goalId": goal_a_id},
        headers=headers(client),
    )
    assert resp2.status_code == 200, resp2.text
    d2 = resp2.json()
    _assert_strict_camel_case(d2)
    assert d2["stagedNew"] == 0
    assert d2["duplicates"] == 1
    assert len(_pending_rows_for_user(client.app, user_a)) == 1
    assert _count_execution_logs(client.app, user_a) == logs_before
    assert _goal_revision(client.app, goal_a_id) == rev_before

    # Offline fallback on timeout
    def _timeout_post(url: str, **kwargs: Any) -> httpx.Response:
        raise httpx.ConnectTimeout("timeout", request=httpx.Request("POST", url))

    monkeypatch.setattr(china_connectors.httpx, "post", _timeout_post)
    resp_off = client.post(
        "/api/v1/connectors/leetcode-cn/pull",
        json={"username": "offline_coder", "goalId": goal_a_id},
        headers=headers(client),
    )
    assert resp_off.status_code == 200, resp_off.text
    doff = resp_off.json()
    _assert_strict_camel_case(doff)
    assert doff["source"] == "offline_fallback"
    assert doff["stagedNew"] == 1
    assert doff["records"][0]["status"] == "PENDING"
    assert _count_execution_logs(client.app, user_a) == logs_before
    assert _goal_revision(client.app, goal_a_id) == rev_before

    # Cross-user goalId -> 404
    resp_cross = client.post(
        "/api/v1/connectors/leetcode-cn/pull",
        json={"username": "algo_master_cn", "goalId": goal_b_id},
        headers=headers(client),
    )
    assert resp_cross.status_code == 404, resp_cross.text
    assert error_code(resp_cross) == "RESOURCE_NOT_FOUND"

    # Invalid username -> 422
    for bad_user in ("../admin", "user/repo", "http://127.0.0.1", "a b"):
        bad = client.post(
            "/api/v1/connectors/leetcode-cn/pull",
            json={"username": bad_user},
            headers=headers(client),
        )
        assert bad.status_code == 422, f"{bad_user!r}: {bad.text}"


# ---------------------------------------------------------------------------
# 5. Gitee Connector (DB Constraint Compatibility + GRTP Invariants)
# ---------------------------------------------------------------------------


def test_b8_gitee_live_idempotent_fallback_and_invariants(
    b8_client: tuple[TestClient, list[str]],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Gitee pull stages into pending_telemetry_records with provider='gitee' and
    externalEventId='gitee:...', never mutates execution_logs or goals.revision,
    degrades cleanly offline, rejects invalid usernames with 422, and isolates cross-user goalId."""

    client, emails = b8_client
    user_a = register(client, emails, prefix="b8-gitee-a")
    goal_a = create_goal(client, title="Gitee 开源项目交付")
    goal_a_id = goal_a["goalId"]
    rev_before = _goal_revision(client.app, goal_a_id)
    logs_before = _count_execution_logs(client.app, user_a)

    with TestClient(client.app) as client_b:
        register(client_b, emails, prefix="b8-gitee-b")
        goal_b_id = create_goal(client_b, title="User B Gitee Goal")["goalId"]

    suffix = uuid.uuid4().hex[:6]
    sample_events = [
        {
            "id": f"gt-push-{suffix}",
            "type": "PushEvent",
            "repo": {"full_name": "dev-cn/goalroute-demo"},
            "payload": {
                "ref": "refs/heads/master",
                "size": 3,
                "commits": [{"message": "feat: implement china connectors"}],
            },
            "created_at": "2027-01-02T08:00:00+08:00",
        },
        {
            "id": f"gt-pr-{suffix}",
            "type": "PullRequestEvent",
            "repo": {"full_name": "dev-cn/goalroute-demo"},
            "payload": {
                "action": "merged",
                "pull_request": {
                    "number": 12,
                    "title": "Add Gitee telemetry sync",
                    "merged": True,
                },
            },
            "created_at": "2027-01-02T09:00:00+08:00",
        },
    ]

    captured: list[dict[str, Any]] = []

    def _fake_gitee_get(url: str, **kwargs: Any) -> httpx.Response:
        captured.append({"url": url, "kwargs": kwargs})
        return httpx.Response(200, request=httpx.Request("GET", url), json=sample_events)

    monkeypatch.setattr(china_connectors.httpx, "get", _fake_gitee_get)

    resp1 = client.post(
        "/api/v1/connectors/gitee/pull",
        json={"username": "dev-cn", "goalId": goal_a_id},
        headers=headers(client),
    )
    assert resp1.status_code == 200, resp1.text
    d1 = resp1.json()
    _assert_strict_camel_case(d1)
    assert d1["source"] == "gitee_live"
    assert d1["username"] == "dev-cn"
    assert d1["pulledCount"] == 2
    assert d1["stagedNew"] == 2
    assert d1["duplicates"] == 0
    assert len(d1["records"]) == 2
    for rec in d1["records"]:
        assert set(rec.keys()) == EXPECTED_PENDING_DTO_KEYS
        assert rec["status"] == "PENDING"
        assert rec["externalEventId"].startswith("gitee:")
        assert rec["payload"]["provider"] == "gitee"
        assert rec["payload"]["connectorSource"] == "gitee"

    assert captured[0]["url"] == "https://gitee.com/api/v5/users/dev-cn/events/public?limit=10"
    assert captured[0]["kwargs"]["follow_redirects"] is False

    # Hard invariants + visible in GET /api/v1/telemetry/pending
    assert _count_execution_logs(client.app, user_a) == logs_before
    assert _goal_revision(client.app, goal_a_id) == rev_before
    pending_list = client.get("/api/v1/telemetry/pending", headers=headers(client))
    assert pending_list.status_code == 200, pending_list.text
    _assert_strict_camel_case(pending_list.json())
    assert len(pending_list.json()["items"]) >= 2

    # Idempotent second pull
    resp2 = client.post(
        "/api/v1/connectors/gitee/pull",
        json={"username": "dev-cn", "goalId": goal_a_id},
        headers=headers(client),
    )
    assert resp2.status_code == 200, resp2.text
    d2 = resp2.json()
    assert d2["stagedNew"] == 0
    assert d2["duplicates"] == 2
    assert _count_execution_logs(client.app, user_a) == logs_before
    assert _goal_revision(client.app, goal_a_id) == rev_before

    # Offline fallback on 502
    monkeypatch.setattr(
        china_connectors.httpx,
        "get",
        lambda url, **kw: httpx.Response(502, request=httpx.Request("GET", url), text="bad gw"),
    )
    resp_off = client.post(
        "/api/v1/connectors/gitee/pull",
        json={"username": "offline-dev", "goalId": goal_a_id},
        headers=headers(client),
    )
    assert resp_off.status_code == 200, resp_off.text
    doff = resp_off.json()
    _assert_strict_camel_case(doff)
    assert doff["source"] == "offline_fallback"
    assert doff["pulledCount"] == 2
    assert doff["stagedNew"] == 2
    assert all(r["externalEventId"].startswith("gitee:fallback:") for r in doff["records"])
    assert all(r["payload"]["provider"] == "gitee" for r in doff["records"])
    assert _count_execution_logs(client.app, user_a) == logs_before
    assert _goal_revision(client.app, goal_a_id) == rev_before

    # Cross-user goalId -> 404
    resp_cross = client.post(
        "/api/v1/connectors/gitee/pull",
        json={"username": "dev-cn", "goalId": goal_b_id},
        headers=headers(client),
    )
    assert resp_cross.status_code == 404, resp_cross.text
    assert error_code(resp_cross) == "RESOURCE_NOT_FOUND"

    # Invalid usernames -> 422
    monkeypatch.setattr(
        china_connectors.httpx,
        "get",
        lambda *a, **kw: (_ for _ in ()).throw(AssertionError("must not call network")),
    )
    for bad_user in ("../admin", "a..b", "-bad", "bad-", "user/repo", "http://127.0.0.1"):
        bad = client.post(
            "/api/v1/connectors/gitee/pull",
            json={"username": bad_user},
            headers=headers(client),
        )
        assert bad.status_code == 422, f"{bad_user!r}: {bad.text}"


# ---------------------------------------------------------------------------
# 6. 5-Channel Push Tester (Allowlist, Real Payloads, Graceful Errors, Zero Secret Leak)
# ---------------------------------------------------------------------------


def test_b8_five_channel_push_payloads_errors_and_allowlist_bypass(
    b8_client: tuple[TestClient, list[str]],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """All 5 push channels build expected payloads, handle 502/timeout gracefully without
    leaking keys/tokens, and reject every domain/protocol/path/userinfo bypass with 422."""

    client, emails = b8_client
    register(client, emails, prefix="b8-push")

    posted: list[dict[str, Any]] = []

    def _ok_post(url: str, **kwargs: Any) -> httpx.Response:
        posted.append({"url": url, "kwargs": kwargs})
        return httpx.Response(
            200,
            request=httpx.Request("POST", url),
            json={"code": 0, "errcode": 0, "errmsg": "ok"},
        )

    monkeypatch.setattr(china_connectors.httpx, "post", _ok_post)

    valid_cases: list[tuple[str, str, str]] = [
        ("bark", "BarkSecretKey_123456", "https://api.day.app/BarkSecretKey_123456"),
        (
            "bark",
            "https://api.day.app/BarkFullKey_987654/",
            "https://api.day.app/BarkFullKey_987654",
        ),
        (
            "wecom",
            "https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=11223344-aabb-ccdd",
            "https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=11223344-aabb-ccdd",
        ),
        (
            "serverchan",
            "SCT1234567890abcdef",
            "https://sctapi.ftqq.com/SCT1234567890abcdef.send",
        ),
        (
            "serverchan",
            "https://sctapi.ftqq.com/SCT9876543210fedcba.send",
            "https://sctapi.ftqq.com/SCT9876543210fedcba.send",
        ),
        (
            "feishu",
            "https://open.feishu.cn/open-apis/bot/v2/hook/feishu_hook_token_12345",
            "https://open.feishu.cn/open-apis/bot/v2/hook/feishu_hook_token_12345",
        ),
        (
            "dingtalk",
            "https://oapi.dingtalk.com/robot/send?access_token=abcdef0123456789abcdef01",
            "https://oapi.dingtalk.com/robot/send?access_token=abcdef0123456789abcdef01",
        ),
    ]

    for channel, endpoint_or_key, expected_url in valid_cases:
        posted.clear()
        resp = client.post(
            "/api/v1/channels/push/test",
            json={
                "channel": channel,
                "endpointOrKey": endpoint_or_key,
                "title": "晚间复盘提醒",
                "body": "今天还有 1 项核心任务待收尾。",
            },
            headers=headers(client),
        )
        assert resp.status_code == 200, f"{channel}: {resp.text}"
        data = resp.json()
        _assert_strict_camel_case(data)
        assert data["ok"] is True
        assert data["channel"] == channel
        assert data["httpStatus"] == 200
        assert isinstance(data["latencyMs"], int) and data["latencyMs"] >= 0
        assert len(posted) == 1
        assert posted[0]["url"] == expected_url
        assert posted[0]["kwargs"]["follow_redirects"] is False
        sent_json = posted[0]["kwargs"]["json"]
        if channel == "bark":
            assert sent_json["group"] == "GoalRoute"
            assert sent_json["title"] == "晚间复盘提醒"
        elif channel == "wecom":
            assert sent_json["msgtype"] == "markdown"
            assert "晚间复盘提醒" in sent_json["markdown"]["content"]
        elif channel == "serverchan":
            assert sent_json["title"] == "晚间复盘提醒"
            assert "今天还有 1 项核心任务待收尾" in sent_json["desp"]
        elif channel == "feishu":
            assert sent_json["msg_type"] == "text"
            assert "晚间复盘提醒" in sent_json["content"]["text"]
        elif channel == "dingtalk":
            assert sent_json["msgtype"] == "markdown"
            assert sent_json["markdown"]["title"] == "晚间复盘提醒"

    # Remote HTTP 502 & ConnectTimeout -> ok=False & ZERO secret leakage
    canary_marker = "canary-marker-999888777"
    wecom_canary_url = (
        f"https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key={canary_marker}"
    )

    monkeypatch.setattr(
        china_connectors.httpx,
        "post",
        lambda url, **kw: httpx.Response(
            502,
            request=httpx.Request("POST", url),
            text=f"upstream error for {canary_marker}",
        ),
    )
    resp_502 = client.post(
        "/api/v1/channels/push/test",
        json={
            "channel": "wecom",
            "endpointOrKey": wecom_canary_url,
            "title": "测试",
            "body": "正文",
        },
        headers=headers(client),
    )
    assert resp_502.status_code == 200, resp_502.text
    d502 = resp_502.json()
    _assert_strict_camel_case(d502)
    assert d502["ok"] is False
    assert d502["httpStatus"] == 502
    assert canary_marker not in resp_502.text
    assert "qyapi.weixin.qq.com" not in d502["message"]

    def _timeout_with_canary(url: str, **kw: Any) -> httpx.Response:
        raise httpx.ConnectTimeout(
            f"timed out connecting to {url}",
            request=httpx.Request("POST", url),
        )

    monkeypatch.setattr(china_connectors.httpx, "post", _timeout_with_canary)
    resp_to = client.post(
        "/api/v1/channels/push/test",
        json={
            "channel": "wecom",
            "endpointOrKey": wecom_canary_url,
            "title": "测试",
            "body": "正文",
        },
        headers=headers(client),
    )
    assert resp_to.status_code == 200, resp_to.text
    dto = resp_to.json()
    assert dto["ok"] is False
    assert dto["httpStatus"] == 0
    assert canary_marker not in resp_to.text

    # Domain / protocol / userinfo / port / path-traversal bypass gauntlet -> 422, zero HTTP calls
    monkeypatch.setattr(
        china_connectors.httpx,
        "post",
        lambda *a, **kw: (_ for _ in ()).throw(AssertionError("must not call network")),
    )
    bypass_cases: list[tuple[str, str]] = [
        ("bark", "http://api.day.app/AbCdEf1234567890"),
        ("bark", "https://api.day.app.evil.com/AbCdEf1234567890"),
        ("bark", "https://api.day.app@evil.com/AbCdEf1234567890"),
        ("bark", "https://api.day.app:8443/AbCdEf1234567890"),
        ("bark", "https://api.day.app:abc/abcdefgh1234"),
        ("bark", "https://api.day.app:99999/abcdefgh1234"),
        ("bark", "https://[invalid/abcdefgh1234"),
        ("bark", "https://api.day.app/../../secret"),
        ("bark", "https://api.day.app/AbCdEf1234567890?extra=1"),
        ("wecom", "https://qyapi.weixin.qq.com/cgi-bin/webhook/send"),
        ("wecom", "https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key="),
        ("wecom", "https://qyapi.weixin.qq.com:abc/cgi-bin/webhook/send?key=abcdefgh1234"),
        ("wecom", "https://qyapi.weixin.qq.com:99999/cgi-bin/webhook/send?key=abcdefgh1234"),
        ("wecom", "http://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=11223344-aabb"),
        ("wecom", "https://qyapi.weixin.qq.com.evil.com/cgi-bin/webhook/send?key=11223344-aabb"),
        ("wecom", "https://qyapi.weixin.qq.com@evil.com/cgi-bin/webhook/send?key=11223344-aabb"),
        ("wecom", "https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=11223344-aabb&evil=1"),
        ("serverchan", "http://sctapi.ftqq.com/SCT1234567890abcdef.send"),
        ("serverchan", "https://sctapi.ftqq.com.evil.com/SCT1234567890abcdef.send"),
        ("serverchan", "https://sctapi.ftqq.com/NOT_SCT_12345678.send"),
        ("serverchan", "NOT_SCT_KEY_12345"),
        ("feishu", "https://open.feishu.cn/open-apis/bot/v2/hook/"),
        ("feishu", "http://open.feishu.cn/open-apis/bot/v2/hook/token12345678"),
        ("feishu", "https://open.feishu.cn.evil.com/open-apis/bot/v2/hook/token12345678"),
        ("feishu", "https://open.feishu.cn/open-apis/bot/v2/hook/../../admin"),
        ("feishu", "https://open.feishu.cn:8443/open-apis/bot/v2/hook/token12345678"),
        ("feishu", "https://[invalid/open-apis/bot/v2/hook/token12345678"),
        ("dingtalk", "https://oapi.dingtalk.com/robot/send?access_token="),
        ("dingtalk", "https://oapi.dingtalk.com/robot/send?access_token=short"),
        ("dingtalk", "http://oapi.dingtalk.com/robot/send?access_token=abcdef0123456789abcdef"),
        ("dingtalk", "https://oapi.dingtalk.com.evil.com/robot/send?access_token=abcdef0123456789abcdef"),
        ("dingtalk", "https://oapi.dingtalk.com@evil.com/robot/send?access_token=abcdef0123456789abcdef"),
    ]
    for channel, bad_endpoint in bypass_cases:
        bad_resp = client.post(
            "/api/v1/channels/push/test",
            json={
                "channel": channel,
                "endpointOrKey": bad_endpoint,
                "title": "测试",
                "body": "正文",
            },
            headers=headers(client),
        )
        assert bad_resp.status_code == 422, f"{channel} bypass not rejected: {bad_endpoint!r}"
        assert error_code(bad_resp) == "INVALID_REQUEST"


# ---------------------------------------------------------------------------
# 7. China Presets Directory
# ---------------------------------------------------------------------------


def test_b8_china_presets_directory(
    b8_client: tuple[TestClient, list[str]],
) -> None:
    """GET /api/v1/integrations/china-presets returns ModelScope MCP presets & all 6 China LLMs."""

    client, emails = b8_client
    register(client, emails, prefix="b8-presets")

    resp = client.get("/api/v1/integrations/china-presets", headers=headers(client))
    assert resp.status_code == 200, resp.text
    data = resp.json()
    _assert_strict_camel_case(data)

    mcp_presets = data["mcpPresets"]
    assert len(mcp_presets) >= 4
    assert any(p["provider"] == "ModelScope" for p in mcp_presets)
    for preset in mcp_presets:
        assert preset["id"]
        assert preset["name"]
        assert preset["endpointTemplate"].startswith("https://")
        assert preset["docsUrl"].startswith("https://")

    llm_providers = data["llmProviders"]
    provider_ids = {p["id"] for p in llm_providers}
    assert provider_ids == {
        "deepseek",
        "qwen",
        "kimi",
        "zhipu",
        "siliconflow",
        "ollama",
    }
    for provider in llm_providers:
        assert provider["baseUrl"].startswith(("https://", "http://127.0.0.1"))
        assert provider["defaultModel"] in provider["recommendedModels"]
        assert provider["supportsTools"] is True
