"""B5 verification tests for GitHub connector pull, RFC 5545 .ics export, and weekly brief export.

Covers:
- Auth (401 AUTH_REQUIRED) & CSRF (403 CSRF_TOKEN_INVALID) across all 3 endpoints
- POST /api/v1/connectors/github/pull live parsing (PushEvent + PullRequestEvent),
  strict camelCase validation, idempotent deduplication, and hard invariants
  (zero execution_logs writes, goals.revision strictly unchanged, status='PENDING' only)
- POST /api/v1/connectors/github/pull graceful fallback on ConnectTimeout,
  ConnectError, HTTP 403/429 rate limits, SSRF/invalid username 422 rejection,
  and cross-user goalId 404 isolation
- GET /api/v1/export/calendar.ics RFC 5545 compliance (VCALENDAR/VEVENT headers,
  CRLF line endings, special character escaping, 75-octet UTF-8-safe folding,
  goalId filter, cross-user 404 isolation, empty user handling)
- GET /api/v1/export/weekly-brief strict camelCase, exact metrics, acyclic
  three-tier Sankey DAG (goal -> stage -> outcome) with unique node names,
  heatmap date/minutes/count accuracy, highlights/risks/nextWeekFocus/markdown,
  empty user 200 handling, goalId filtering, and cross-user isolation
"""

from __future__ import annotations

import hashlib
import os
import re
import uuid
from collections.abc import Iterator
from datetime import UTC, datetime, time, timedelta
from pathlib import Path
from typing import Any

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, text

from app.core.config import Settings
from app.core.db import session_scope
from app.core.errors import ApiError
from app.core.timezone import USER_TIMEZONE
from app.main import create_app
from app.models.entities import ExecutionLog, Stage, Task
from app.services.connectors_export import (
    GITHUB_EVENTS_URL_TEMPLATE,
    validate_github_username,
)
from tests.api._support import (
    CSRF_HEADER,
    cleanup_accounts,
    confirm,
    create_goal,
    create_proposal,
    detail,
    error_code,
    headers,
    register,
    stats,
)

ISO_DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
PERIOD_LABEL_RE = re.compile(r"^\d{4}-\d{2}-\d{2} ~ \d{4}-\d{2}-\d{2}$")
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


FORBIDDEN_JARGON_SUBSTRINGS: tuple[str, ...] = (
    "#dream-calibration",
    "dream-calibration",
    "provider=mock",
    "ULID",
    "Confirm Apply",
)


def _has_cjk(value: str) -> bool:
    return any("\u4e00" <= ch <= "\u9fff" for ch in value)


def _assert_no_dev_jargon(value: Any, path: str = "$") -> None:
    if isinstance(value, str):
        for token in FORBIDDEN_JARGON_SUBSTRINGS:
            assert token not in value, f"Forbidden dev jargon {token!r} at {path}: {value!r}"
        assert " CAS " not in f" {value} ", f"Forbidden dev jargon 'CAS' at {path}: {value!r}"
    elif isinstance(value, dict):
        for key, item in value.items():
            _assert_no_dev_jargon(item, f"{path}.{key}")
    elif isinstance(value, list):
        for idx, item in enumerate(value):
            _assert_no_dev_jargon(item, f"{path}[{idx}]")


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
    """Read DATABASE_URL from the repository .env file when env var is unset."""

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


def _build_b5_settings() -> Settings:
    """Resolve reachable PostgreSQL settings without silently skipping tests."""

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
        "PostgreSQL database is required for B5 tests but was unreachable. "
        f"Tried {len(candidates)} URL(s); last error: {last_error}"
    )


def _cleanup_b5_rows(app: Any, emails: list[str]) -> None:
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
            for table in ("review_cards", "pending_telemetry_records", "wechat_bindings"):
                session.execute(
                    text(f"DELETE FROM {table} WHERE user_id = ANY(:ids)"),
                    {"ids": ids},
                )
        session.commit()
    cleanup_accounts(app, emails)


@pytest.fixture()
def b5_client() -> Iterator[tuple[TestClient, list[str]]]:
    app = create_app(_build_b5_settings())
    emails: list[str] = []
    with TestClient(app) as client:
        try:
            yield client, emails
        finally:
            _cleanup_b5_rows(app, emails)


def _confirmed_goal_with_tasks(
    client: TestClient, title: str = "B5 Connector Goal"
) -> tuple[str, list[dict[str, Any]], str]:
    goal = create_goal(client, title=title)
    goal_id = goal["goalId"]
    proposal = create_proposal(client, goal_id, mode="INITIAL")
    confirmed = confirm(client, proposal)
    assert confirmed.status_code == 200, confirmed.text
    goal_detail = detail(client, goal_id)
    goal_stats = stats(client, goal_id)
    assert goal_detail["tasks"], "Expected tasks after initial confirm"
    return goal_id, goal_detail["tasks"], goal_stats["sourceVersion"]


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


def _pending_rows_for_user(app: Any, user_email: str) -> list[tuple[str, str, str]]:
    with session_scope(app.state.session_factory) as session:
        rows = session.execute(
            text(
                "SELECT ptr.source, ptr.external_event_id, ptr.status "
                "FROM pending_telemetry_records ptr "
                "JOIN users u ON u.id = ptr.user_id "
                "WHERE lower(u.email) = :email "
                "ORDER BY ptr.id ASC"
            ),
            {"email": user_email.lower()},
        ).all()
        return [(str(r[0]), str(r[1]), str(r[2])) for r in rows]


def _mock_github_events_response(
    username: str,
    status_code: int = 200,
    payload: Any = None,
) -> httpx.Response:
    url = GITHUB_EVENTS_URL_TEMPLATE.format(username=username)
    request = httpx.Request("GET", url)
    return httpx.Response(status_code=status_code, json=payload, request=request)


def _sample_github_events(suffix: str) -> list[dict[str, Any]]:
    return [
        {
            "id": f"9001{suffix}",
            "type": "WatchEvent",
            "repo": {"name": "octocat/ignored-star"},
            "payload": {"action": "started"},
            "created_at": "2027-01-02T01:00:00Z",
        },
        {
            "id": f"9002{suffix}",
            "type": "PushEvent",
            "repo": {"name": "octocat/goalroute-core"},
            "payload": {
                "ref": "refs/heads/main",
                "size": 3,
                "commits": [
                    {"message": "feat: add github public connector parser"},
                    {"message": "test: verify pending telemetry staging"},
                ],
            },
            "created_at": "2027-01-02T02:00:00Z",
        },
        {
            "id": f"9003{suffix}",
            "type": "PullRequestEvent",
            "repo": {"name": "octocat/goalroute-core"},
            "payload": {
                "action": "closed",
                "number": 88,
                "pull_request": {
                    "title": "Add RFC 5545 calendar export and weekly brief",
                    "merged": True,
                    "commits": 4,
                    "additions": 260,
                    "deletions": 24,
                },
            },
            "created_at": "2027-01-02T03:00:00Z",
        },
    ]


def _unfold_and_verify_ics(raw_bytes: bytes) -> list[str]:
    """Verify UTF-8 decoding, strict CRLF endings, 75-octet folding, and return unfolded lines."""

    raw_text = raw_bytes.decode("utf-8")
    assert "\r\n" in raw_text, "RFC 5545 requires CRLF line endings"
    without_crlf = raw_text.replace("\r\n", "")
    assert "\n" not in without_crlf, "Found bare LF in .ics output"
    assert "\r" not in without_crlf, "Found bare CR in .ics output"

    physical_lines = raw_text.split("\r\n")
    for idx, line in enumerate(physical_lines):
        octet_len = len(line.encode("utf-8"))
        assert octet_len <= 75, (
            f"Physical line {idx + 1} exceeds 75 UTF-8 octets ({octet_len}): {line!r}"
        )

    unfolded_text = re.sub(r"\r\n[ \t]", "", raw_text)
    unfolded_lines = unfolded_text.split("\r\n")
    while unfolded_lines and unfolded_lines[-1] == "":
        unfolded_lines.pop()
    return unfolded_lines


def _extract_vevents(unfolded_lines: list[str]) -> list[list[str]]:
    events: list[list[str]] = []
    current: list[str] | None = None
    for line in unfolded_lines:
        if line == "BEGIN:VEVENT":
            assert current is None, "Nested BEGIN:VEVENT detected"
            current = []
        elif line == "END:VEVENT":
            assert current is not None, "Unexpected END:VEVENT without BEGIN:VEVENT"
            events.append(current)
            current = None
        elif current is not None:
            current.append(line)
    assert current is None, "Unclosed BEGIN:VEVENT detected"
    return events


def _assert_valid_three_tier_sankey(sankey: dict[str, Any]) -> None:
    nodes = sankey["nodes"]
    links = sankey["links"]
    names = [node["name"] for node in nodes]
    assert len(names) == len(set(names)), f"Duplicate Sankey node names: {names}"

    category_by_name: dict[str, str] = {}
    for node in nodes:
        assert node["category"] in {"goal", "stage", "outcome"}, (
            f"Unexpected Sankey category: {node}"
        )
        category_by_name[node["name"]] = node["category"]

    allowed_edges = {("goal", "stage"), ("stage", "outcome")}
    adjacency: dict[str, list[str]] = {}
    for link in links:
        src = link["source"]
        tgt = link["target"]
        val = link["value"]
        assert src in category_by_name, f"Sankey link source not in nodes: {src!r}"
        assert tgt in category_by_name, f"Sankey link target not in nodes: {tgt!r}"
        assert isinstance(val, int) and val > 0, f"Sankey link value must be > 0: {link}"
        edge_tiers = (category_by_name[src], category_by_name[tgt])
        assert edge_tiers in allowed_edges, (
            f"Invalid Sankey flow tier transition {edge_tiers}: {link}"
        )
        adjacency.setdefault(src, []).append(tgt)

    # Explicit DFS cycle verification across the graph.
    visiting: set[str] = set()
    visited: set[str] = set()

    def _visit(node_name: str) -> None:
        assert node_name not in visiting, f"Cycle detected in Sankey at {node_name!r}"
        if node_name in visited:
            return
        visiting.add(node_name)
        for nxt in adjacency.get(node_name, []):
            _visit(nxt)
        visiting.remove(node_name)
        visited.add(node_name)

    for name in names:
        _visit(name)


def _seed_stage_tasks_and_logs(
    app: Any,
    goal_public_id: str,
    stage_title: str,
    task_specs: list[dict[str, Any]],
) -> list[str]:
    """Seed stage, tasks, and optional execution logs directly for deterministic tests."""

    with session_scope(app.state.session_factory) as session:
        goal_row = session.execute(
            text("SELECT id, user_id FROM goals WHERE public_id = :pid"),
            {"pid": goal_public_id},
        ).one()
        goal_id, user_id = int(goal_row[0]), int(goal_row[1])
        stage = Stage(goal_id=goal_id, title=stage_title, order_index=1)
        session.add(stage)
        session.flush()

        task_public_ids: list[str] = []
        for spec in task_specs:
            status = str(spec.get("status", "TODO"))
            completed_at = spec.get("completed_at")
            if status == "COMPLETED" and completed_at is None:
                completed_at = datetime.now(UTC)
            task = Task(
                goal_id=goal_id,
                stage_id=stage.id,
                title=str(spec["title"]),
                status=status,
                due_date=spec.get("due_date"),
                priority=str(spec.get("priority", "高")),
                planned_minutes=int(spec.get("planned_minutes", 60)),
                completion_criteria=str(spec.get("completion_criteria", "完成验收标准")),
                completed_at=completed_at,
            )
            session.add(task)
            session.flush()
            task_public_ids.append(task.public_id)

            for log_spec in spec.get("logs", []):
                session.add(
                    ExecutionLog(
                        user_id=user_id,
                        goal_id=goal_id,
                        task_id=task.id,
                        actual_minutes=int(log_spec["actual_minutes"]),
                        content=str(log_spec.get("content", "完成阶段推进")),
                        blocked_reason=log_spec.get("blocked_reason"),
                        recorded_at=log_spec["recorded_at"],
                    )
                )
        session.commit()
        return task_public_ids


def test_validate_github_username_unit() -> None:
    """Service-layer username validation accepts valid handles and rejects SSRF payloads."""

    assert validate_github_username("  octocat  ") == "octocat"
    assert validate_github_username("a") == "a"
    assert validate_github_username("goal-route-3") == "goal-route-3"

    for invalid in (
        "",
        "   ",
        "../admin",
        "user/repo",
        "-bad",
        "bad-",
        "a--b",
        "http://127.0.0.1",
        "user?x=1",
        "user#frag",
        "a" * 40,
    ):
        with pytest.raises(ApiError) as exc_info:
            validate_github_username(invalid)
        assert exc_info.value.status_code == 422


def test_b5_auth_and_csrf_protection(
    b5_client: tuple[TestClient, list[str]],
) -> None:
    """All 3 endpoints reject anonymous requests with 401 AUTH_REQUIRED; POST enforces CSRF 403."""

    client, emails = b5_client

    # 1. Anonymous requests to all 3 endpoints -> 401 AUTH_REQUIRED.
    unauth_pull = client.post(
        "/api/v1/connectors/github/pull",
        json={"username": "octocat"},
    )
    assert unauth_pull.status_code == 401, unauth_pull.text
    assert error_code(unauth_pull) == "AUTH_REQUIRED"

    unauth_ics = client.get("/api/v1/export/calendar.ics")
    assert unauth_ics.status_code == 401, unauth_ics.text
    assert error_code(unauth_ics) == "AUTH_REQUIRED"

    unauth_upcoming = client.get("/api/v1/export/upcoming-schedule")
    assert unauth_upcoming.status_code == 401, unauth_upcoming.text
    assert error_code(unauth_upcoming) == "AUTH_REQUIRED"

    unauth_brief = client.get("/api/v1/export/weekly-brief")
    assert unauth_brief.status_code == 401, unauth_brief.text
    assert error_code(unauth_brief) == "AUTH_REQUIRED"

    # 2. Signed-in user calling POST /connectors/github/pull without or with wrong CSRF -> 403.
    register(client, emails, prefix="b5-auth")

    missing_csrf = client.post(
        "/api/v1/connectors/github/pull",
        json={"username": "octocat"},
    )
    assert missing_csrf.status_code == 403, missing_csrf.text
    assert error_code(missing_csrf) == "CSRF_TOKEN_INVALID"

    wrong_csrf = client.post(
        "/api/v1/connectors/github/pull",
        json={"username": "octocat"},
        headers={CSRF_HEADER: "invalid-csrf-token-value"},
    )
    assert wrong_csrf.status_code == 403, wrong_csrf.text
    assert error_code(wrong_csrf) == "CSRF_TOKEN_INVALID"


def test_github_pull_live_parsing_idempotency_and_hard_invariants(
    b5_client: tuple[TestClient, list[str]],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Live GitHub 200 parsing stages PushEvent & PullRequestEvent idempotently without mutating logs/revision."""

    client, emails = b5_client
    email = register(client, emails, prefix="b5-gh-live")
    goal_id, _, version_before = _confirmed_goal_with_tasks(
        client, title="GitHub 实时遥测联调目标"
    )
    revision_before = _goal_revision(client.app, goal_id)
    logs_before = _count_execution_logs(client.app, email)

    suffix = uuid.uuid4().hex[:8]
    sample_events = _sample_github_events(suffix)
    recorded_calls: list[dict[str, Any]] = []

    def fake_httpx_get(url: str, **kwargs: Any) -> httpx.Response:
        recorded_calls.append({"url": url, "kwargs": kwargs})
        return _mock_github_events_response("octocat", status_code=200, payload=sample_events)

    monkeypatch.setattr(httpx, "get", fake_httpx_get)

    # 1. First pull -> github_live, fetched=2, stagedNew=2, duplicates=0.
    first_resp = client.post(
        "/api/v1/connectors/github/pull",
        json={"username": "octocat", "goalId": goal_id, "limit": 5},
        headers=headers(client),
    )
    assert first_resp.status_code == 200, first_resp.text
    first_body = first_resp.json()
    _assert_strict_camel_case(first_body)

    assert len(recorded_calls) == 1
    assert recorded_calls[0]["url"] == "https://api.github.com/users/octocat/events/public"
    assert recorded_calls[0]["kwargs"].get("follow_redirects") is False

    assert first_body["username"] == "octocat"
    assert first_body["source"] == "github_live"
    assert first_body["fetched"] == 2
    assert first_body["stagedNew"] == 2
    assert first_body["duplicates"] == 0
    assert len(first_body["items"]) == 2

    event_ids: list[str] = []
    for item in first_body["items"]:
        assert EXPECTED_PENDING_DTO_KEYS.issubset(item.keys())
        assert item["source"] == "github"
        assert item["status"] == "PENDING"
        assert item["goalId"] == goal_id
        assert item["resolvedAt"] is None
        assert 15 <= int(item["observedMinutes"]) <= 180
        assert isinstance(item["payload"], dict)
        event_ids.append(item["externalEventId"])

    assert f"github:push:9002{suffix}" in event_ids
    assert f"github:pr:9003{suffix}" in event_ids

    # HARD INVARIANTS: zero execution_logs added, goals.revision strictly unchanged,
    # and only pending_telemetry_records(status='PENDING') written.
    assert _count_execution_logs(client.app, email) == logs_before
    assert _goal_revision(client.app, goal_id) == revision_before
    assert stats(client, goal_id)["sourceVersion"] == version_before

    db_pending = _pending_rows_for_user(client.app, email)
    assert len(db_pending) == 2
    assert all(src == "github" and st == "PENDING" for src, _, st in db_pending)

    # Confirm the staged records also appear in the GRTP pending inbox.
    inbox_resp = client.get(
        "/api/v1/telemetry/pending",
        params={"status": "PENDING"},
        headers=headers(client),
    )
    assert inbox_resp.status_code == 200, inbox_resp.text
    assert len(inbox_resp.json()["items"]) == 2

    # 2. Second pull of identical events -> stagedNew=0, duplicates=2, no duplicate DB rows.
    second_resp = client.post(
        "/api/v1/connectors/github/pull",
        json={"username": "octocat", "goalId": goal_id, "limit": 5},
        headers=headers(client),
    )
    assert second_resp.status_code == 200, second_resp.text
    second_body = second_resp.json()
    _assert_strict_camel_case(second_body)

    assert second_body["source"] == "github_live"
    assert second_body["fetched"] == 2
    assert second_body["stagedNew"] == 0
    assert second_body["duplicates"] == 2
    assert [it["recordId"] for it in second_body["items"]] == [
        it["recordId"] for it in first_body["items"]
    ]
    assert len(_pending_rows_for_user(client.app, email)) == 2
    assert _count_execution_logs(client.app, email) == logs_before
    assert _goal_revision(client.app, goal_id) == revision_before
    assert stats(client, goal_id)["sourceVersion"] == version_before

    # 3. HTTP 200 with no matching Push/PR events -> github_live, 0 fetched/staged.
    monkeypatch.setattr(
        httpx,
        "get",
        lambda url, **kwargs: _mock_github_events_response(
            "empty-user", status_code=200, payload=[{"id": "1", "type": "WatchEvent"}]
        ),
    )
    empty_resp = client.post(
        "/api/v1/connectors/github/pull",
        json={"username": "empty-user", "goalId": goal_id},
        headers=headers(client),
    )
    assert empty_resp.status_code == 200, empty_resp.text
    empty_body = empty_resp.json()
    _assert_strict_camel_case(empty_body)
    assert empty_body["source"] == "github_live"
    assert empty_body["fetched"] == 0
    assert empty_body["stagedNew"] == 0
    assert empty_body["duplicates"] == 0
    assert empty_body["items"] == []


def test_github_pull_fallback_ssrf_and_cross_user_isolation(
    b5_client: tuple[TestClient, list[str]],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Offline/timeout/rate-limit errors gracefully fall back; SSRF usernames 422; foreign goalId 404."""

    client_a, emails = b5_client
    email_a = register(client_a, emails, prefix="b5-gh-fb-a")
    goal_a, _, version_before = _confirmed_goal_with_tasks(
        client_a, title="GitHub 降级与安全校验目标"
    )
    revision_before = _goal_revision(client_a.app, goal_a)
    logs_before = _count_execution_logs(client_a.app, email_a)

    # 1. Timeout, ConnectError, HTTP 403, HTTP 429 -> NEVER 500, always 200 source="fallback".
    failure_cases: list[tuple[str, Any]] = [
        (
            "timeout-handle",
            lambda url, **kw: (_ for _ in ()).throw(httpx.ConnectTimeout("connect timeout")),
        ),
        (
            "offline-handle",
            lambda url, **kw: (_ for _ in ()).throw(httpx.ConnectError("network down")),
        ),
        (
            "rate403-handle",
            lambda url, **kw: _mock_github_events_response(
                "rate403-handle", status_code=403, payload={"message": "API rate limit exceeded"}
            ),
        ),
        (
            "rate429-handle",
            lambda url, **kw: _mock_github_events_response(
                "rate429-handle", status_code=429, payload={"message": "Too Many Requests"}
            ),
        ),
    ]

    expected_total_pending = 0
    for handle, stub_get in failure_cases:
        monkeypatch.setattr(httpx, "get", stub_get)
        resp = client_a.post(
            "/api/v1/connectors/github/pull",
            json={"username": handle, "goalId": goal_a, "limit": 5},
            headers=headers(client_a),
        )
        assert resp.status_code == 200, f"Expected 200 fallback for {handle}, got {resp.text}"
        body = resp.json()
        _assert_strict_camel_case(body)
        assert body["username"] == handle
        assert body["source"] == "fallback"
        assert body["fetched"] == 2
        assert body["stagedNew"] == 2
        assert body["duplicates"] == 0
        assert len(body["items"]) == 2
        for item in body["items"]:
            assert EXPECTED_PENDING_DTO_KEYS.issubset(item.keys())
            assert item["source"] == "github"
            assert item["status"] == "PENDING"
            assert item["goalId"] == goal_a
            assert item["payload"].get("auditableFallback") is True
            assert item["payload"].get("fallbackReason")
        expected_total_pending += 2

        # Hard invariants hold across every fallback pull.
        assert _count_execution_logs(client_a.app, email_a) == logs_before
        assert _goal_revision(client_a.app, goal_a) == revision_before
        assert stats(client_a, goal_a)["sourceVersion"] == version_before

    all_pending = _pending_rows_for_user(client_a.app, email_a)
    assert len(all_pending) == expected_total_pending
    assert all(st == "PENDING" for _, _, st in all_pending)

    # Re-running the same fallback handle deduplicates idempotently.
    monkeypatch.setattr(httpx, "get", failure_cases[-1][1])
    replay_fb = client_a.post(
        "/api/v1/connectors/github/pull",
        json={"username": "rate429-handle", "goalId": goal_a, "limit": 5},
        headers=headers(client_a),
    )
    assert replay_fb.status_code == 200, replay_fb.text
    assert replay_fb.json()["source"] == "fallback"
    assert replay_fb.json()["stagedNew"] == 0
    assert replay_fb.json()["duplicates"] == 2

    # Non-list HTTP 200 JSON also degrades safely to fallback, respecting limit=1.
    monkeypatch.setattr(
        httpx,
        "get",
        lambda url, **kw: _mock_github_events_response(
            "bad-json-handle", status_code=200, payload={"unexpected": True}
        ),
    )
    limited_fb = client_a.post(
        "/api/v1/connectors/github/pull",
        json={"username": "bad-json-handle", "goalId": goal_a, "limit": 1},
        headers=headers(client_a),
    )
    assert limited_fb.status_code == 200, limited_fb.text
    limited_body = limited_fb.json()
    _assert_strict_camel_case(limited_body)
    assert limited_body["source"] == "fallback"
    assert limited_body["fetched"] == 1
    assert limited_body["stagedNew"] == 1
    assert len(limited_body["items"]) == 1

    # Out-of-range limit -> 422.
    assert (
        client_a.post(
            "/api/v1/connectors/github/pull",
            json={"username": "octocat", "limit": 0},
            headers=headers(client_a),
        ).status_code
        == 422
    )
    assert (
        client_a.post(
            "/api/v1/connectors/github/pull",
            json={"username": "octocat", "limit": 21},
            headers=headers(client_a),
        ).status_code
        == 422
    )

    # 2. SSRF / illegal GitHub usernames -> 422 and httpx.get is NEVER invoked.
    called_on_invalid = False

    def fail_if_called(url: str, **kwargs: Any) -> httpx.Response:
        nonlocal called_on_invalid
        called_on_invalid = True
        raise AssertionError(f"httpx.get should not be called for invalid username: {url}")

    monkeypatch.setattr(httpx, "get", fail_if_called)
    for bad_username in (
        "../admin",
        "user/repo",
        "-bad",
        "a--b",
        "http://127.0.0.1",
        "bad-",
        "octo?cat=1",
        " ",
    ):
        bad_resp = client_a.post(
            "/api/v1/connectors/github/pull",
            json={"username": bad_username},
            headers=headers(client_a),
        )
        assert bad_resp.status_code == 422, (
            f"Expected 422 for {bad_username!r}, got {bad_resp.status_code}: {bad_resp.text}"
        )
    assert not called_on_invalid

    # 3. Cross-user goalId isolation -> 404 RESOURCE_NOT_FOUND.
    client_b = TestClient(client_a.app)
    try:
        register(client_b, emails, prefix="b5-gh-fb-b")
        goal_b = create_goal(client_b, title="Bob 私有目标")["goalId"]

        cross_resp = client_a.post(
            "/api/v1/connectors/github/pull",
            json={"username": "octocat", "goalId": goal_b},
            headers=headers(client_a),
        )
        assert cross_resp.status_code == 404, cross_resp.text
        assert error_code(cross_resp) == "RESOURCE_NOT_FOUND"
        assert not called_on_invalid
    finally:
        client_b.close()


def test_export_calendar_ics_rfc5545_filtering_and_isolation(
    b5_client: tuple[TestClient, list[str]],
) -> None:
    """iCalendar export emits valid RFC 5545 UTF-8 CRLF feeds with escaping, folding, filtering, and user isolation."""

    client_a, emails = b5_client
    register(client_a, emails, prefix="b5-ics-a")

    today = datetime.now(USER_TIMEZONE).date()
    goal_a1 = create_goal(client_a, title="全栈冲刺, 第一阶段; 路径\\验证")["goalId"]
    goal_a2 = create_goal(client_a, title="算法强化计划")["goalId"]

    long_special_title = (
        "实现日历导出, 校验分号; 反斜杠\\转义与超长中文多字节字符折叠测试"
        "确保七十五字节行宽限制不会截断任何UTF8字符编码序列"
    )
    special_criteria = "步骤1, 检查转义; 路径C:\\goalroute\\export\n步骤2: 校验展开解析无误"

    _seed_stage_tasks_and_logs(
        client_a.app,
        goal_a1,
        "导出核心阶段",
        [
            {
                "title": long_special_title,
                "status": "IN_PROGRESS",
                "due_date": today + timedelta(days=2),
                "planned_minutes": 90,
                "completion_criteria": special_criteria,
            },
            {
                "title": "无截止日期回退任务",
                "status": "TODO",
                "due_date": None,
                "planned_minutes": 45,
                "completion_criteria": "验证默认日期回退",
            },
        ],
    )
    _seed_stage_tasks_and_logs(
        client_a.app,
        goal_a2,
        "图论阶段",
        [
            {
                "title": "拓扑排序专题训练",
                "status": "TODO",
                "due_date": today + timedelta(days=4),
                "planned_minutes": 60,
                "completion_criteria": "完成3道中等题",
            },
        ],
    )

    # Seed User B with private data to verify strict cross-user isolation.
    client_b = TestClient(client_a.app)
    client_empty = TestClient(client_a.app)
    try:
        register(client_b, emails, prefix="b5-ics-b")
        goal_b = create_goal(client_b, title="Bob 机密目标")["goalId"]
        _seed_stage_tasks_and_logs(
            client_b.app,
            goal_b,
            "Bob 阶段",
            [
                {
                    "title": "Bob 绝密任务不可泄露",
                    "status": "TODO",
                    "due_date": today + timedelta(days=1),
                    "planned_minutes": 60,
                }
            ],
        )

        # 1. Full export for User A.
        resp = client_a.get("/api/v1/export/calendar.ics")
        assert resp.status_code == 200, resp.text
        content_type = resp.headers.get("content-type", "").lower()
        assert "text/calendar" in content_type
        assert "charset=utf-8" in content_type

        raw_text = resp.content.decode("utf-8")
        # Confirm long lines actually underwent RFC 5545 folding (\r\n + space).
        assert "\r\n " in raw_text, "Expected RFC 5545 line folding for long SUMMARY/DESCRIPTION"

        unfolded = _unfold_and_verify_ics(resp.content)
        assert unfolded[0] == "BEGIN:VCALENDAR"
        assert unfolded[-1] == "END:VCALENDAR"
        assert "VERSION:2.0" in unfolded
        assert any(line.startswith("PRODID:") for line in unfolded)
        assert "X-WR-CALNAME:GoalRoute 个人执行日程" in unfolded
        assert "REFRESH-INTERVAL;VALUE=DURATION:PT1H" in unfolded
        assert "X-PUBLISHED-TTL:PT1H" in unfolded

        events = _extract_vevents(unfolded)
        assert len(events) == 3

        for ev in events:
            assert any(line.startswith("UID:") for line in ev)
            assert any(line.startswith("DTSTAMP:") for line in ev)
            assert any(line.startswith("DTSTART") for line in ev)
            assert any(line.startswith("SUMMARY:") for line in ev)
            assert any(line.startswith("DESCRIPTION:") for line in ev)
            assert any(line.startswith("CATEGORIES:") for line in ev)

        # Verify RFC 5545 escaping on the long special-character task after unfolding.
        joined_unfolded = "\n".join(unfolded)
        assert (
            "实现日历导出\\, 校验分号\\; 反斜杠\\\\转义与超长中文多字节字符折叠测试"
            "确保七十五字节行宽限制不会截断任何UTF8字符编码序列"
        ) in joined_unfolded
        assert (
            "步骤1\\, 检查转义\\; 路径C:\\\\goalroute\\\\export\\n步骤2: 校验展开解析无误"
            in joined_unfolded
        )
        # User B's task MUST NEVER appear in User A's feed.
        assert "Bob 绝密任务不可泄露" not in joined_unfolded
        assert "Bob 机密目标" not in joined_unfolded

        # 2. goalId & multi-goal goalIds filtering
        filtered = client_a.get(
            "/api/v1/export/calendar.ics",
            params={"goalId": goal_a1},
        )
        assert filtered.status_code == 200, filtered.text
        filtered_unfolded = _unfold_and_verify_ics(filtered.content)
        filtered_events = _extract_vevents(filtered_unfolded)
        assert len(filtered_events) == 2
        filtered_joined = "\n".join(filtered_unfolded)
        assert "无截止日期回退任务" in filtered_joined
        assert "拓扑排序专题训练" not in filtered_joined
        assert "Bob 绝密任务不可泄露" not in filtered_joined

        # Multi-goal ?goalIds= filter (both goals)
        multi_filtered = client_a.get(
            "/api/v1/export/calendar.ics",
            params={"goalIds": f"{goal_a1},{goal_a2}"},
        )
        assert multi_filtered.status_code == 200, multi_filtered.text
        multi_events = _extract_vevents(_unfold_and_verify_ics(multi_filtered.content))
        assert len(multi_events) == 3

        # Single goal via ?goalIds=
        single_via_multi = client_a.get(
            "/api/v1/export/calendar.ics",
            params={"goalIds": goal_a2},
        )
        assert single_via_multi.status_code == 200, single_via_multi.text
        single_events = _extract_vevents(_unfold_and_verify_ics(single_via_multi.content))
        assert len(single_events) == 1

        # 3. User A passing User B's goalId or goalIds -> 404 RESOURCE_NOT_FOUND.
        cross_ics = client_a.get(
            "/api/v1/export/calendar.ics",
            params={"goalId": goal_b},
        )
        assert cross_ics.status_code == 404, cross_ics.text
        assert error_code(cross_ics) == "RESOURCE_NOT_FOUND"

        cross_ics_multi = client_a.get(
            "/api/v1/export/calendar.ics",
            params={"goalIds": f"{goal_a1},{goal_b}"},
        )
        assert cross_ics_multi.status_code == 404, cross_ics_multi.text
        assert error_code(cross_ics_multi) == "RESOURCE_NOT_FOUND"

        # 4. Empty user with zero goals gets a valid empty VCALENDAR (200).
        register(client_empty, emails, prefix="b5-ics-empty")
        empty_ics = client_empty.get("/api/v1/export/calendar.ics")
        assert empty_ics.status_code == 200, empty_ics.text
        empty_unfolded = _unfold_and_verify_ics(empty_ics.content)
        assert empty_unfolded[0] == "BEGIN:VCALENDAR"
        assert empty_unfolded[-1] == "END:VCALENDAR"
        assert _extract_vevents(empty_unfolded) == []
    finally:
        client_b.close()
        client_empty.close()


def test_export_weekly_brief_metrics_sankey_heatmap_markdown_and_isolation(
    b5_client: tuple[TestClient, list[str]],
) -> None:
    """Weekly brief returns accurate camelCase metrics, acyclic 3-tier Sankey, heatmap, Markdown, and isolates users."""

    client_a, emails = b5_client
    client_b = TestClient(client_a.app)
    client_empty = TestClient(client_a.app)
    try:
        # 1. Fresh user with zero goals/logs -> 200 with safe empty values.
        register(client_empty, emails, prefix="b5-brief-empty")
        empty_resp = client_empty.get("/api/v1/export/weekly-brief")
        assert empty_resp.status_code == 200, empty_resp.text
        empty_data = empty_resp.json()
        _assert_strict_camel_case(empty_data)
        assert PERIOD_LABEL_RE.fullmatch(empty_data["periodLabel"])
        assert datetime.fromisoformat(empty_data["generatedAt"].replace("Z", "+00:00"))
        assert empty_data["metrics"]["totalPlannedMinutes"] == 0
        assert empty_data["metrics"]["totalActualMinutes"] == 0
        assert empty_data["metrics"]["completedTasks"] == 0
        assert empty_data["metrics"]["blockedTasks"] == 0
        assert empty_data["metrics"]["optimismRatio"] == 1.0
        assert empty_data["metrics"]["streakDays"] == 0
        assert empty_data["sankey"] == {"nodes": [], "links": []}
        assert len(empty_data["heatmap"]) == 7
        assert all(
            ISO_DATE_RE.fullmatch(pt["date"]) and pt["minutes"] == 0 and pt["count"] == 0
            for pt in empty_data["heatmap"]
        )
        assert empty_data["highlights"]
        assert empty_data["risks"]
        assert empty_data["nextWeekFocus"]
        assert empty_data["markdown"].startswith("# GoalRoute 个人执行周报")

        # 2. Rich multi-goal User A + isolated User B.
        register(client_a, emails, prefix="b5-brief-a")
        register(client_b, emails, prefix="b5-brief-b")

        now_local = datetime.now(USER_TIMEZONE)
        today = now_local.date()
        # Keep today's timestamp safely on `today` in USER_TIMEZONE and <= now_local.
        today_start = datetime.combine(today, time(0, 0, 1), tzinfo=USER_TIMEZONE)
        today_ts = max(today_start, now_local - timedelta(minutes=1)).astimezone(UTC)
        day_minus_1_ts = datetime.combine(
            today - timedelta(days=1), time(12, 0), tzinfo=USER_TIMEZONE
        ).astimezone(UTC)
        day_minus_2_ts = datetime.combine(
            today - timedelta(days=2), time(12, 0), tzinfo=USER_TIMEZONE
        ).astimezone(UTC)

        goal_a1 = create_goal(client_a, title="后端架构升级")["goalId"]
        goal_a2 = create_goal(client_a, title="算法能力突破")["goalId"]

        # Both goals intentionally share the same stage name ("核心阶段")
        # to verify Sankey disambiguates duplicate stage names across goals.
        _seed_stage_tasks_and_logs(
            client_a.app,
            goal_a1,
            "核心阶段",
            [
                {
                    "title": "完成事件连接器实现",
                    "status": "COMPLETED",
                    "due_date": today,
                    "planned_minutes": 60,
                    "completed_at": today_ts,
                    "logs": [
                        {
                            "actual_minutes": 90,
                            "content": "完成核心拉取与去重逻辑",
                            "recorded_at": today_ts,
                        }
                    ],
                },
                {
                    "title": "跨团队鉴权联调",
                    "status": "BLOCKED",
                    "due_date": today,
                    "planned_minutes": 120,
                    "logs": [
                        {
                            "actual_minutes": 30,
                            "content": "排查鉴权配置卡点",
                            "blocked_reason": "等待外部测试账号审批",
                            "recorded_at": day_minus_1_ts,
                        }
                    ],
                },
            ],
        )
        _seed_stage_tasks_and_logs(
            client_a.app,
            goal_a2,
            "核心阶段",
            [
                {
                    "title": "动态规划专项刷题",
                    "status": "IN_PROGRESS",
                    "due_date": today,
                    "planned_minutes": 90,
                    "logs": [
                        {
                            "actual_minutes": 45,
                            "content": "完成两道区间 DP 题",
                            "recorded_at": day_minus_2_ts,
                        }
                    ],
                },
                {
                    "title": "整理错题复盘笔记",
                    "status": "TODO",
                    "due_date": today,
                    "planned_minutes": 40,
                },
            ],
        )

        # User B seeds large values that MUST NOT leak into User A's brief.
        goal_b = create_goal(client_b, title="Bob 绝密业务线")["goalId"]
        _seed_stage_tasks_and_logs(
            client_b.app,
            goal_b,
            "Bob 阶段",
            [
                {
                    "title": "Bob 高耗时任务",
                    "status": "COMPLETED",
                    "due_date": today,
                    "planned_minutes": 500,
                    "completed_at": today_ts,
                    "logs": [
                        {
                            "actual_minutes": 400,
                            "content": "Bob 的私密执行记录",
                            "recorded_at": today_ts,
                        }
                    ],
                }
            ],
        )

        resp = client_a.get("/api/v1/export/weekly-brief", params={"days": 7})
        assert resp.status_code == 200, resp.text
        brief = resp.json()
        _assert_strict_camel_case(brief)

        expected_start = (today - timedelta(days=6)).isoformat()
        assert brief["periodLabel"] == f"{expected_start} ~ {today.isoformat()}"
        assert datetime.fromisoformat(brief["generatedAt"].replace("Z", "+00:00"))

        # Exact metrics verification (strictly User A only, including Round 4 top-level fields).
        _assert_no_dev_jargon(brief)
        metrics = brief["metrics"]
        assert metrics["totalPlannedMinutes"] == 60 + 120 + 90 + 40
        assert metrics["totalActualMinutes"] == 90 + 30 + 45
        assert metrics["totalFocusMinutes"] == 90 + 30 + 45
        assert metrics["completedTasks"] == 1
        assert metrics["completedTaskCount"] == 1
        assert metrics["focusSessionsCount"] == 3
        assert metrics["blockedTasks"] == 1
        assert metrics["optimismRatio"] > 1.0
        assert metrics["streakDays"] == 3
        assert isinstance(metrics["goldenWindow"], str) and metrics["goldenWindow"]

        assert brief["totalFocusMinutes"] == 90 + 30 + 45
        assert brief["completedTaskCount"] == 1
        assert brief["focusSessionsCount"] == 3
        assert brief["streakDays"] == 3
        assert brief["goldenWindow"] == metrics["goldenWindow"]
        assert brief["optimismRatio"] == metrics["optimismRatio"]
        assert isinstance(brief["growthComment"], str) and _has_cjk(brief["growthComment"])

        # Sankey DAG verification.
        sankey = brief["sankey"]
        _assert_valid_three_tier_sankey(sankey)
        categories_present = {node["category"] for node in sankey["nodes"]}
        assert categories_present == {"goal", "stage", "outcome"}
        node_names = [node["name"] for node in sankey["nodes"]]
        assert not any("Bob" in name for name in node_names)

        # Heatmap verification (7 ascending days, exact minutes & log counts).
        heatmap = brief["heatmap"]
        assert len(heatmap) == 7
        heatmap_dates = [pt["date"] for pt in heatmap]
        assert heatmap_dates == [
            (today - timedelta(days=offset)).isoformat() for offset in range(6, -1, -1)
        ]
        by_date = {pt["date"]: pt for pt in heatmap}
        assert by_date[today.isoformat()] == {
            "date": today.isoformat(),
            "minutes": 90,
            "count": 1,
        }
        assert by_date[(today - timedelta(days=1)).isoformat()] == {
            "date": (today - timedelta(days=1)).isoformat(),
            "minutes": 30,
            "count": 1,
        }
        assert by_date[(today - timedelta(days=2)).isoformat()] == {
            "date": (today - timedelta(days=2)).isoformat(),
            "minutes": 45,
            "count": 1,
        }
        for offset in (3, 4, 5, 6):
            d_iso = (today - timedelta(days=offset)).isoformat()
            assert by_date[d_iso] == {"date": d_iso, "minutes": 0, "count": 0}

        # Narrative arrays & Markdown verification.
        assert len(brief["highlights"]) >= 1
        assert len(brief["risks"]) >= 1
        assert len(brief["nextWeekFocus"]) >= 1
        assert brief["markdown"].startswith("# GoalRoute 个人执行周报")
        assert brief["periodLabel"] in brief["markdown"]
        assert "Bob 绝密业务线" not in brief["markdown"]

        # 3. goalId filter scopes metrics & Sankey strictly to Goal A1.
        scoped_resp = client_a.get(
            "/api/v1/export/weekly-brief",
            params={"days": 7, "goalId": goal_a1},
        )
        assert scoped_resp.status_code == 200, scoped_resp.text
        scoped = scoped_resp.json()
        _assert_strict_camel_case(scoped)
        assert scoped["metrics"]["totalPlannedMinutes"] == 60 + 120
        assert scoped["metrics"]["totalActualMinutes"] == 90 + 30
        assert scoped["metrics"]["completedTasks"] == 1
        assert scoped["metrics"]["blockedTasks"] == 1
        _assert_valid_three_tier_sankey(scoped["sankey"])
        scoped_goal_nodes = [
            node["name"] for node in scoped["sankey"]["nodes"] if node["category"] == "goal"
        ]
        assert len(scoped_goal_nodes) == 1
        assert "后端架构升级" in scoped_goal_nodes[0]

        # 4. Cross-user goalId -> 404 RESOURCE_NOT_FOUND; invalid days -> 422.
        cross_brief = client_a.get(
            "/api/v1/export/weekly-brief",
            params={"goalId": goal_b},
        )
        assert cross_brief.status_code == 404, cross_brief.text
        assert error_code(cross_brief) == "RESOURCE_NOT_FOUND"

        assert client_a.get("/api/v1/export/weekly-brief", params={"days": 0}).status_code == 422
        assert client_a.get("/api/v1/export/weekly-brief", params={"days": 31}).status_code == 422
    finally:
        client_b.close()
        client_empty.close()


def test_export_calendar_ics_pat_token_auth_boundaries(
    b5_client: tuple[TestClient, list[str]],
) -> None:
    """PAT token auth for calendar.ics: missing-table 401 fallback + full SHA-256 scope/revoke/last_used_at matrix."""

    client_a, emails = b5_client
    client_b = TestClient(client_a.app)
    client_anon = TestClient(client_a.app)
    created_temp_table = False
    try:
        email_a = register(client_a, emails, prefix="b5-pat-a")
        register(client_b, emails, prefix="b5-pat-b")

        today = datetime.now(USER_TIMEZONE).date()
        goal_a1 = create_goal(client_a, title="PAT 订阅目标一")["goalId"]
        goal_a2 = create_goal(client_a, title="PAT 订阅目标二")["goalId"]
        goal_b = create_goal(client_b, title="Bob 私有订阅目标")["goalId"]

        _seed_stage_tasks_and_logs(
            client_a.app,
            goal_a1,
            "阶段一",
            [{"title": "PAT 目标一任务", "status": "TODO", "due_date": today + timedelta(days=1), "planned_minutes": 45}],
        )
        _seed_stage_tasks_and_logs(
            client_a.app,
            goal_a2,
            "阶段二",
            [{"title": "PAT 目标二任务", "status": "TODO", "due_date": today + timedelta(days=2), "planned_minutes": 60}],
        )
        _seed_stage_tasks_and_logs(
            client_b.app,
            goal_b,
            "Bob 阶段",
            [{"title": "Bob 绝密订阅任务", "status": "TODO", "due_date": today + timedelta(days=1), "planned_minutes": 30}],
        )

        # 1) When personal_access_tokens table does NOT exist -> MUST return 401 AUTH_REQUIRED (never 500)
        with session_scope(client_a.app.state.session_factory) as session:
            table_exists = (
                session.execute(
                    text("SELECT to_regclass('public.personal_access_tokens')")
                ).scalar_one()
                is not None
            )

        if not table_exists:
            missing_tbl_resp = client_anon.get(
                "/api/v1/export/calendar.ics",
                params={"token": "gr_pat_table_not_migrated_yet"},
            )
            assert missing_tbl_resp.status_code == 401, missing_tbl_resp.text
            assert error_code(missing_tbl_resp) == "AUTH_REQUIRED"

            empty_tok_resp = client_anon.get(
                "/api/v1/export/calendar.ics",
                params={"token": "   "},
            )
            assert empty_tok_resp.status_code == 401, empty_tok_resp.text
            assert error_code(empty_tok_resp) == "AUTH_REQUIRED"

            # Create temporary personal_access_tokens table matching §7.1 schema for full PAT coverage
            with session_scope(client_a.app.state.session_factory) as session:
                session.execute(
                    text(
                        "CREATE TABLE personal_access_tokens ("
                        "  id BIGSERIAL PRIMARY KEY,"
                        "  public_id VARCHAR(32) NOT NULL UNIQUE,"
                        "  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,"
                        "  name TEXT NOT NULL,"
                        "  scope TEXT NOT NULL,"
                        "  token_prefix VARCHAR(32) NOT NULL,"
                        "  token_hash VARCHAR(64) NOT NULL UNIQUE,"
                        "  revoked_at TIMESTAMPTZ NULL,"
                        "  last_used_at TIMESTAMPTZ NULL,"
                        "  created_at TIMESTAMPTZ NOT NULL DEFAULT now()"
                        ")"
                    )
                )
                session.commit()
            created_temp_table = True

        # 2) Seed valid, revoked, and wrong-scope SHA-256 tokens for User A
        tok_cal = f"gr_pat_cal_{uuid.uuid4().hex}"
        tok_all = f"gr_pat_all_{uuid.uuid4().hex}"
        tok_revoked = f"gr_pat_rev_{uuid.uuid4().hex}"
        tok_mcp = f"gr_pat_mcp_{uuid.uuid4().hex}"
        tok_mobile = f"gr_pat_mob_{uuid.uuid4().hex}"

        def _sha256(raw: str) -> str:
            return hashlib.sha256(raw.encode("utf-8")).hexdigest()

        with session_scope(client_a.app.state.session_factory) as session:
            user_a_id = int(
                session.execute(
                    text("SELECT id FROM users WHERE lower(email) = :email"),
                    {"email": email_a.lower()},
                ).scalar_one()
            )
            token_rows = [
                ("pat_cal", "cal-token", "calendar_ics", tok_cal, None),
                ("pat_all", "all-token", "all", tok_all, None),
                ("pat_rev", "rev-token", "calendar_ics", tok_revoked, datetime.now(UTC)),
                ("pat_mcp", "mcp-token", "mcp", tok_mcp, None),
                ("pat_mob", "mob-token", "mobile_shortcut", tok_mobile, None),
            ]
            for pid_prefix, name, scope, raw_tok, revoked_at in token_rows:
                session.execute(
                    text(
                        "INSERT INTO personal_access_tokens "
                        "(public_id, user_id, name, scope, token_prefix, token_hash, revoked_at) "
                        "VALUES (:pid, :uid, :name, :scope, :prefix, :thash, :revoked_at)"
                    ),
                    {
                        "pid": f"{pid_prefix}_{uuid.uuid4().hex[:8]}",
                        "uid": user_a_id,
                        "name": name,
                        "scope": scope,
                        "prefix": raw_tok[:12],
                        "thash": _sha256(raw_tok),
                        "revoked_at": revoked_at,
                    },
                )
            session.commit()

        # Malformed, unknown, revoked, and wrong-scope tokens -> 401 AUTH_REQUIRED
        for bad_token in ("", "   ", "not-a-valid-token", tok_revoked, tok_mcp, tok_mobile):
            bad_resp = client_anon.get(
                "/api/v1/export/calendar.ics",
                params={"token": bad_token},
            )
            assert bad_resp.status_code == 401, (
                f"Expected 401 for token {bad_token!r}, got {bad_resp.status_code}"
            )
            assert error_code(bad_resp) == "AUTH_REQUIRED"

        # Valid calendar_ics token -> 200, exports all User A tasks (never User B), updates last_used_at
        cal_resp = client_anon.get(
            "/api/v1/export/calendar.ics",
            params={"token": tok_cal},
        )
        assert cal_resp.status_code == 200, cal_resp.text
        unfolded_cal = _unfold_and_verify_ics(cal_resp.content)
        assert "X-WR-CALNAME:GoalRoute 个人执行日程" in unfolded_cal
        assert "REFRESH-INTERVAL;VALUE=DURATION:PT1H" in unfolded_cal
        joined_cal = "\n".join(unfolded_cal)
        assert "PAT 目标一任务" in joined_cal
        assert "PAT 目标二任务" in joined_cal
        assert "Bob 绝密订阅任务" not in joined_cal

        with session_scope(client_a.app.state.session_factory) as session:
            last_used_cal = session.execute(
                text("SELECT last_used_at FROM personal_access_tokens WHERE token_hash = :h"),
                {"h": _sha256(tok_cal)},
            ).scalar_one()
            assert last_used_cal is not None

        # Valid 'all' scope token with ?goalIds= filter -> 200, updates last_used_at
        all_resp = client_anon.get(
            "/api/v1/export/calendar.ics",
            params={"token": tok_all, "goalIds": goal_a1},
        )
        assert all_resp.status_code == 200, all_resp.text
        joined_all = "\n".join(_unfold_and_verify_ics(all_resp.content))
        assert "PAT 目标一任务" in joined_all
        assert "PAT 目标二任务" not in joined_all

        with session_scope(client_a.app.state.session_factory) as session:
            last_used_all = session.execute(
                text("SELECT last_used_at FROM personal_access_tokens WHERE token_hash = :h"),
                {"h": _sha256(tok_all)},
            ).scalar_one()
            assert last_used_all is not None

        # Valid PAT token querying User B's goalId -> 404 RESOURCE_NOT_FOUND
        cross_pat = client_anon.get(
            "/api/v1/export/calendar.ics",
            params={"token": tok_cal, "goalIds": goal_b},
        )
        assert cross_pat.status_code == 404, cross_pat.text
        assert error_code(cross_pat) == "RESOURCE_NOT_FOUND"
    finally:
        if created_temp_table:
            with session_scope(client_a.app.state.session_factory) as session:
                session.execute(text("DROP TABLE IF EXISTS personal_access_tokens"))
                session.commit()
        client_b.close()
        client_anon.close()


def test_export_upcoming_schedule_and_weekly_brief_multi_goal_stress(
    b5_client: tuple[TestClient, list[str]],
) -> None:
    """Stress 0 goals, 1 goal, and 5 goals across upcoming-schedule, calendar.ics, and weekly-brief Sankey."""

    client_a, emails = b5_client
    client_b = TestClient(client_a.app)
    try:
        today = datetime.now(USER_TIMEZONE).date()
        now_local = datetime.now(USER_TIMEZONE)
        today_ts = max(
            datetime.combine(today, time(0, 0, 1), tzinfo=USER_TIMEZONE),
            now_local - timedelta(minutes=1),
        ).astimezone(UTC)

        # Seed User B data to verify zero leakage across all endpoints
        register(client_b, emails, prefix="b5-stress-b")
        goal_b = create_goal(client_b, title="Bob 隔离目标")["goalId"]
        _seed_stage_tasks_and_logs(
            client_b.app,
            goal_b,
            "Bob 阶段",
            [{"title": "Bob 绝密待办", "status": "TODO", "due_date": today, "planned_minutes": 90}],
        )

        # Stress 0 goals, 1 goal, and 5 goals
        for goal_count in (0, 1, 5):
            client = TestClient(client_a.app)
            try:
                register(client, emails, prefix=f"b5-stress-g{goal_count}")
                created_goals: list[tuple[str, str]] = []
                for idx in range(goal_count):
                    title = f"全组合目标 {idx + 1}"
                    gid = create_goal(client, title=title)["goalId"]
                    created_goals.append((gid, title))
                    # Leave the 5th goal without tasks intentionally to verify Sankey still includes it!
                    if idx < 4:
                        _seed_stage_tasks_and_logs(
                            client.app,
                            gid,
                            f"冲刺阶段 {idx + 1}",
                            [
                                {
                                    "title": f"目标 {idx + 1} 逾期任务",
                                    "status": "TODO",
                                    "due_date": today - timedelta(days=1),
                                    "planned_minutes": 45,
                                },
                                {
                                    "title": f"目标 {idx + 1} 已完成任务",
                                    "status": "COMPLETED",
                                    "due_date": today,
                                    "planned_minutes": 30,
                                    "completed_at": today_ts,
                                    "logs": [
                                        {
                                            "actual_minutes": 35,
                                            "content": f"完成目标 {idx + 1} 核心项",
                                            "recorded_at": today_ts,
                                        }
                                    ],
                                },
                            ],
                        )

                # 1) GET /api/v1/export/upcoming-schedule
                up_resp = client.get("/api/v1/export/upcoming-schedule")
                assert up_resp.status_code == 200, up_resp.text
                up_data = up_resp.json()
                _assert_strict_camel_case(up_data)
                _assert_no_dev_jargon(up_data)
                assert len(up_data["goals"]) == goal_count
                expected_unfinished = min(goal_count, 4)
                assert len(up_data["items"]) == expected_unfinished
                assert all(item["overdue"] is True for item in up_data["items"])
                assert all(item["status"] != "COMPLETED" for item in up_data["items"])
                assert not any("Bob" in item["title"] for item in up_data["items"])

                # Cross-user goalIds on upcoming-schedule -> 404
                cross_up = client.get(
                    "/api/v1/export/upcoming-schedule",
                    params={"goalIds": goal_b},
                )
                assert cross_up.status_code == 404, cross_up.text
                assert error_code(cross_up) == "RESOURCE_NOT_FOUND"

                # 2) GET /api/v1/export/calendar.ics
                ics_resp = client.get("/api/v1/export/calendar.ics")
                assert ics_resp.status_code == 200, ics_resp.text
                ics_unfolded = _unfold_and_verify_ics(ics_resp.content)
                assert len(_extract_vevents(ics_unfolded)) == min(goal_count, 4) * 2
                assert "Bob 绝密待办" not in "\n".join(ics_unfolded)

                # 3) GET /api/v1/export/weekly-brief -> ALL goals represented in Sankey links!
                brief_resp = client.get("/api/v1/export/weekly-brief", params={"days": 7})
                assert brief_resp.status_code == 200, brief_resp.text
                brief = brief_resp.json()
                _assert_strict_camel_case(brief)
                _assert_no_dev_jargon(brief)

                assert brief["totalFocusMinutes"] == min(goal_count, 4) * 35
                assert brief["completedTaskCount"] == min(goal_count, 4)
                assert brief["focusSessionsCount"] == min(goal_count, 4)
                assert isinstance(brief["goldenWindow"], str) and brief["goldenWindow"]
                assert isinstance(brief["optimismRatio"], (int, float))
                assert isinstance(brief["growthComment"], str) and _has_cjk(brief["growthComment"])
                assert "Bob" not in brief["markdown"]

                sankey = brief["sankey"]
                _assert_valid_three_tier_sankey(sankey)
                goal_nodes = {
                    node["name"]
                    for node in sankey["nodes"]
                    if node["category"] == "goal"
                }
                link_sources = {link["source"] for link in sankey["links"]}
                if goal_count == 0:
                    assert sankey == {"nodes": [], "links": []}
                else:
                    assert len(goal_nodes) == goal_count
                    for _, expected_title in created_goals:
                        assert expected_title in goal_nodes, (
                            f"Goal {expected_title!r} missing from Sankey nodes: {goal_nodes}"
                        )
                        assert expected_title in link_sources, (
                            f"Goal {expected_title!r} missing from Sankey links: {link_sources}"
                        )
            finally:
                client.close()
    finally:
        client_b.close()
