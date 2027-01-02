# Copied from GoalRoute 既有测试模式（backend/tests/api/test_tasks_execution.py 的 _require_database / app_client）+ 各解析器上游见 app/services/integrations/*，backend/tests/api/test_webhooks_ingest.py，然后按 GoalRoute 适配。
"""`POST /api/v1/webhooks/ingest` against the real PostgreSQL database.

The router is not mounted by `app/api/router.py` yet, so the fixture includes
it explicitly after `create_app` — exactly the line `register_routes` will
add. Rows created by each test are removed in the fixture teardown.
"""

from __future__ import annotations

import hashlib
import hmac
import json
import os
import uuid
from collections.abc import Iterator
from datetime import UTC, datetime

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, text

from app.api.routes.webhooks import canonical_payload
from app.core.config import Settings
from app.core.db import session_scope
from app.main import create_app
from app.services.integrations.anki import calculate_streak, compute_retention, to_day_key
from app.services.integrations.events import ActivityEvent, ActivitySource, parse_timestamp
from app.services.integrations.github import verify_github_signature
from app.services.integrations.notion import unwrap_json_string

CSRF_COOKIE = "XSRF-TOKEN"
CSRF_HEADER = "X-XSRF-TOKEN"
PASSWORD = "correct-horse-battery"
WEBHOOK_TOKEN = "webhook-test-token-not-a-secret"
WEBHOOK_SECRET = "payload-secret-for-tests"
INGEST = "/api/v1/webhooks/ingest"

# 2025-12-16T00:00:00Z — 08:00 on the same calendar day in Asia/Shanghai.
ANKI_DAY = "2025-12-16"
ANKI_BASE_MS = 1765843200000


def _require_database() -> None:
    url = os.environ.get("DATABASE_URL", "")
    if not url.startswith("postgresql"):
        pytest.skip("DATABASE_URL is not a PostgreSQL URL")
    engine = create_engine(url)
    try:
        with engine.connect() as connection:
            connection.execute(text("SELECT 1"))
    except Exception:
        engine.dispose()
        pytest.skip("PostgreSQL is not reachable")
    engine.dispose()


def _purge(session, emails: list[str]) -> None:
    for email in emails:
        ids = [
            row[0]
            for row in session.execute(
                text("SELECT id FROM users WHERE lower(email) = :email"), {"email": email}
            ).all()
        ]
        if not ids:
            continue
        for table in ("pending_telemetry_records", "execution_logs", "goal_audits", "confirmation_executions",
                      "proposals", "planning_attempts"):
            session.execute(text(f"DELETE FROM {table} WHERE user_id = ANY(:ids)"), {"ids": ids})
        session.execute(
            text("DELETE FROM tasks WHERE goal_id IN "
                 "(SELECT id FROM goals WHERE user_id = ANY(:ids))"), {"ids": ids})
        session.execute(
            text("DELETE FROM stages WHERE goal_id IN "
                 "(SELECT id FROM goals WHERE user_id = ANY(:ids))"), {"ids": ids})
        session.execute(text("DELETE FROM goals WHERE user_id = ANY(:ids)"), {"ids": ids})
        session.execute(text("DELETE FROM users WHERE id = ANY(:ids)"), {"ids": ids})


@pytest.fixture()
def app_client(monkeypatch: pytest.MonkeyPatch) -> Iterator[tuple[TestClient, list[str]]]:
    _require_database()
    monkeypatch.setenv("WEBHOOK_INGEST_TOKEN", WEBHOOK_TOKEN)
    monkeypatch.setenv("WEBHOOK_PAYLOAD_SECRET", WEBHOOK_SECRET)
    app = create_app(Settings.from_env())
    emails: list[str] = []
    with TestClient(app) as client:
        try:
            yield client, emails
        finally:
            with session_scope(app.state.session_factory) as session:
                _purge(session, emails)
                session.commit()


def _headers(client: TestClient) -> dict[str, str]:
    if client.cookies.get(CSRF_COOKIE) is None:
        assert client.get("/api/v1/auth/csrf").status_code == 204
    return {CSRF_HEADER: client.cookies.get(CSRF_COOKIE) or ""}


def _register(client: TestClient, emails: list[str]) -> str:
    email = f"webhook-{uuid.uuid4().hex}@example.com"
    emails.append(email)
    assert client.post(
        "/api/v1/auth/register",
        json={"email": email, "password": PASSWORD, "displayName": "Ada"},
        headers=_headers(client),
    ).status_code == 201
    return email


def _commands(proposal: dict) -> list[dict]:
    commands = []
    for diff in proposal["diffs"]:
        command = {
            "operation": diff["operation"],
            "entityType": diff["entityType"],
            "reason": diff["reason"],
        }
        if diff["operation"] == "CREATE":
            command["localRef"] = diff["localRef"]
            command["after"] = dict(diff["after"])
        else:
            command["targetId"] = diff["targetId"]
            if diff["operation"] == "UPDATE":
                command["after"] = dict(diff["after"])
        commands.append(command)
    return commands


def _confirmed_goal(client: TestClient) -> tuple[str, list[dict], str]:
    goal = client.post(
        "/api/v1/goals",
        json={
            "title": "Webhook ingest",
            "priority": "NORMAL",
            "weeklyAvailableMinutes": 600,
            "completionCriteria": "Ship it.",
        },
        headers=_headers(client),
    ).json()
    attempt = client.post(
        f"/api/v1/goals/{goal['goalId']}/planning-attempts",
        json={"clientRequestId": str(uuid.uuid4()), "mode": "INITIAL"},
        headers=_headers(client),
    ).json()
    proposal = client.get(
        f"/api/v1/proposals/{attempt['proposalId']}", headers=_headers(client)
    ).json()
    confirmed = client.post(
        f"/api/v1/proposals/{proposal['proposalId']}/confirm",
        json={
            "proposalRevision": proposal["proposalRevision"],
            "sourceVersion": proposal["sourceVersion"],
            "summary": proposal["summary"],
            "commands": _commands(proposal),
        },
        headers={**_headers(client), "Idempotency-Key": str(uuid.uuid4())},
    )
    assert confirmed.status_code == 200, confirmed.text
    detail = client.get(f"/api/v1/goals/{goal['goalId']}", headers=_headers(client)).json()
    stats = client.get(f"/api/v1/goals/{goal['goalId']}/stats", headers=_headers(client)).json()
    return goal["goalId"], detail["tasks"], stats["sourceVersion"]


def _rename(client: TestClient, task_id: str, title: str, source_version: str) -> None:
    response = client.patch(
        f"/api/v1/tasks/{task_id}",
        json={"sourceVersion": source_version, "title": title},
        headers=_headers(client),
    )
    assert response.status_code == 200, response.text


def _ingest(client: TestClient, body: dict, token: str | None = WEBHOOK_TOKEN,
            extra: dict | None = None, *, sign: bool = True) -> object:
    headers = dict(extra or {})
    if token is not None:
        headers["X-Webhook-Token"] = token
    if sign and "X-Webhook-Signature" not in headers and "X-Webhook-Signature-256" not in headers:
        payload_part = body.get("payload")
        if isinstance(payload_part, dict):
            digest = hmac.new(
                WEBHOOK_SECRET.encode("utf-8"),
                canonical_payload(payload_part),
                hashlib.sha256,
            ).hexdigest()
            headers["X-Webhook-Signature"] = f"sha256={digest}"
    return client.post(INGEST, json=body, headers=headers)


LEETCODE_LOOKUP = {
    "data": {
        "q0": {"questions": [{"questionFrontendId": "1", "titleSlug": "two-sum",
                              "title": "Two Sum", "difficulty": "Easy", "paidOnly": False}]},
        "q1": {"questions": [{"questionFrontendId": "3", "titleSlug": "longest-substring-without-repeating-characters",
                              "title": "Longest Substring Without Repeating Characters",
                              "difficulty": "Medium", "paidOnly": False}]},
    }
}


def _leetcode_payload() -> dict:
    return {"data": {"recentAcSubmissionList": [
        {"id": 101, "title": "Two Sum", "titleSlug": "two-sum", "time": ANKI_BASE_MS,
         "timestamp": ANKI_BASE_MS // 1000, "statusDisplay": "Accepted", "lang": "python3"},
        {"id": 102, "title": "Longest Substring Without Repeating Characters",
         "titleSlug": "longest-substring-without-repeating-characters", "time": ANKI_BASE_MS + 60_000,
         "timestamp": ANKI_BASE_MS // 1000 + 60, "statusDisplay": "Accepted", "lang": "python3"},
    ]}}


def _anki_payload() -> dict:
    reviews = [
        {"id": ANKI_BASE_MS + offset, "usn": 1, "ease": ease, "ivl": 4, "lastIvl": 1,
         "factor": 2500, "time": 30_000, "type": 1}
        for offset, ease in ((0, 3), (60_000, 1), (120_000, 4))
    ]
    return {"result": {"1493271606431": reviews}, "error": None}


def _github_push() -> dict:
    return {
        "ref": "refs/heads/main",
        "repository": {"full_name": "octocat/goalroute-demo", "pushed_at": "2025-12-16T02:00:00Z"},
        "commits": [
            {"id": "a1b2c3d4e5f60718293a4b5c6d7e8f9012345678",
             "message": "feat: add webhook ingest\n\nSigned-off-by: Ada",
             "author": {"name": "Ada", "email": "ada@example.com", "date": "2025-12-16T01:30:00Z"},
             "committer": {"name": "Ada", "email": "ada@example.com", "date": "2025-12-16T01:31:00Z"},
             "added": ["a.py"], "removed": [], "distinct": True},
        ],
    }


def _notion_page(page_id: str) -> dict:
    return {
        "object": "page",
        "id": page_id,
        "url": f"https://www.notion.so/{page_id.replace('-', '')}",
        "last_edited_time": "2025-12-16T03:00:00.000Z",
        "properties": {
            "Name": {"type": "title", "title": [{"plain_text": "周计划"}]},
            "Status": {"type": "select", "select": {"name": "Doing"}},
        },
    }


def test_ingest_requires_configured_token(app_client) -> None:
    client, _ = app_client
    body = {"source": "leetcode", "userEmail": "nobody@example.com", "payload": _leetcode_payload()}
    no_header = client.post(INGEST, json=body)
    assert no_header.status_code == 403
    assert no_header.json()["error"]["code"] == "WEBHOOK_TOKEN_INVALID"
    assert no_header.json()["error"]["requestId"]

    wrong = _ingest(client, body, token="not-the-token")
    assert wrong.status_code == 403
    assert wrong.json()["error"]["code"] == "WEBHOOK_TOKEN_INVALID"


def test_ingest_rejects_when_token_not_configured(app_client, monkeypatch) -> None:
    client, _ = app_client
    monkeypatch.delenv("WEBHOOK_INGEST_TOKEN")
    response = _ingest(client, {"source": "leetcode", "userEmail": "a@b.co", "payload": {}})
    assert response.status_code == 403
    assert response.json()["error"]["code"] == "WEBHOOK_TOKEN_INVALID"


def test_ingest_matches_tasks_by_title_and_skips_the_rest(app_client) -> None:
    client, emails = app_client
    email = _register(client, emails)
    goal_id, tasks, source_version = _confirmed_goal(client)
    first, second = tasks[0]["taskId"], tasks[1]["taskId"]
    _rename(client, first, "刷 Two Sum 并复盘", source_version)

    body = {
        "source": "leetcode",
        "userEmail": email,
        "payload": _leetcode_payload(),
        "options": {"lookup": LEETCODE_LOOKUP, "minutesPerProblem": 45},
    }
    response = _ingest(client, body)
    assert response.status_code == 200, response.text
    payload = response.json()
    # Both parsed LeetCode events are staged safely into pending_telemetry_records
    # (one matched to `first`, one staged unassigned with matchStatus=no_matching_task).
    assert payload["imported"] == 2
    assert payload["skipped"] == []

    # Hardened GRTP-v1 behavior: ingest stages into pending_telemetry_records
    # and NEVER writes execution_logs or advances goals.revision silently.
    listed = client.get(f"/api/v1/tasks/{first}/execution-logs", headers=_headers(client)).json()
    assert listed["items"] == []

    pending = client.get("/api/v1/telemetry/pending", headers=_headers(client)).json()
    assert len(pending["items"]) == 2
    by_title = {item["title"]: item for item in pending["items"]}
    two_sum = next(item for title, item in by_title.items() if "Two Sum" in title)
    unmatched = next(
        item
        for title, item in by_title.items()
        if "Longest Substring" in title
    )
    assert two_sum["observedMinutes"] == 45
    assert two_sum["taskId"] == first
    assert "[Easy]" in two_sum["summary"]
    assert unmatched["taskId"] is None

    stats = client.get(f"/api/v1/goals/{goal_id}/stats", headers=_headers(client)).json()
    assert stats["actualMinutes"] == 0
    # sv-2 (confirm) + rename; webhook staging must NOT bump sourceVersion.
    assert stats["sourceVersion"] == "sv-3"

    # A re-delivery of the same webhook must not insert duplicate rows.
    replay = _ingest(client, body).json()
    assert replay["imported"] == 0
    assert [item["reason"] for item in replay["skipped"]] == ["duplicate", "duplicate"]

    # Two tasks matching equally make the event ambiguous; staged unassigned, no log written.
    _rename(client, second, "Two Sum 另一种解法", "sv-3")
    ambiguous = _ingest(client, {
        **body, "payload": {"data": {"recentAcSubmissionList": [
            {"id": 103, "title": "Two Sum", "titleSlug": "two-sum", "timestamp": ANKI_BASE_MS // 1000,
             "statusDisplay": "Accepted", "lang": "python3"},
        ]}},
    }).json()
    assert ambiguous["imported"] == 1
    assert ambiguous["skipped"] == []
    assert client.get(f"/api/v1/tasks/{second}/execution-logs",
                      headers=_headers(client)).json()["items"] == []


def test_ingest_pinned_task_anki_github_and_notion(app_client, monkeypatch) -> None:
    client, emails = app_client
    email = _register(client, emails)
    goal_id, tasks, _ = _confirmed_goal(client)
    task_id = tasks[0]["taskId"]

    anki = _ingest(client, {
        "source": "anki", "userEmail": email, "taskId": task_id, "payload": _anki_payload(),
        "options": {"day": ANKI_DAY, "deck": "GoalRoute"},
    })
    assert anki.status_code == 200, anki.text
    assert anki.json() == {"imported": 1, "skipped": []}

    github = _ingest(client, {
        "source": "github", "userEmail": email, "taskId": task_id, "payload": _github_push(),
    })
    assert github.status_code == 200, github.text
    assert github.json()["imported"] == 1

    notion = _ingest(client, {
        "source": "notion", "userEmail": email, "taskId": task_id,
        "payload": {"payload": json.dumps({"results": [
            _notion_page("11111111-1111-1111-1111-111111111111"),
            _notion_page("22222222-2222-2222-2222-222222222222"),
        ]})},
    })
    assert notion.status_code == 200, notion.text
    assert notion.json() == {"imported": 2, "skipped": []}

    # All 4 events are safely staged in pending_telemetry_records; no silent execution_logs.
    listed = client.get(f"/api/v1/tasks/{task_id}/execution-logs", headers=_headers(client)).json()
    assert listed["items"] == []

    pending = client.get("/api/v1/telemetry/pending", headers=_headers(client)).json()
    assert len(pending["items"]) == 4
    assert sorted(item["observedMinutes"] for item in pending["items"]) == [2, 15, 15, 15]
    anki_staged = next(item for item in pending["items"] if item["source"] == "anki")
    assert "复习 3 张" in anki_staged["summary"] and "记住率 67%" in anki_staged["summary"]
    github_staged = next(item for item in pending["items"] if item["source"] == "github")
    assert "feat: add webhook ingest" in github_staged["title"]

    stats = client.get(f"/api/v1/goals/{goal_id}/stats", headers=_headers(client)).json()
    assert stats["actualMinutes"] == 0
    assert stats["sourceVersion"] == "sv-2"

    # Mandatory HMAC signature: missing header or bad signature is always refused (fail-closed).
    unsigned = _ingest(
        client,
        {"source": "github", "userEmail": email, "taskId": task_id, "payload": _github_push()},
        sign=False,
    )
    assert unsigned.status_code == 403
    assert unsigned.json()["error"]["code"] == "WEBHOOK_SIGNATURE_INVALID"

    monkeypatch.setenv("WEBHOOK_PAYLOAD_SECRET", "payload-secret-for-tests")
    signed = hmac.new(b"payload-secret-for-tests", canonical_payload(_github_push()),
                      hashlib.sha256).hexdigest()
    assert _ingest(client, {"source": "github", "userEmail": email, "taskId": task_id,
                            "payload": _github_push()},
                   extra={"X-Webhook-Signature-256": f"sha256={signed}"}).json()["imported"] == 0
    bad = _ingest(client, {"source": "github", "userEmail": email, "taskId": task_id,
                           "payload": _github_push()},
                  extra={"X-Webhook-Signature-256": "sha256=00"})
    assert bad.status_code == 403
    assert bad.json()["error"]["code"] == "WEBHOOK_SIGNATURE_INVALID"


def test_ingest_scopes_to_user_and_validates_payload(app_client) -> None:
    client, emails = app_client
    _register(client, emails)
    _goal_id, tasks, _sv = _confirmed_goal(client)
    task_id = tasks[0]["taskId"]

    unknown_user = _ingest(client, {
        "source": "leetcode", "userEmail": "missing-person@example.com",
        "taskId": task_id, "payload": _leetcode_payload(),
    })
    assert unknown_user.status_code == 404
    assert unknown_user.json()["error"]["code"] == "RESOURCE_NOT_FOUND"

    other = TestClient(client.app)
    try:
        other_email = _register(other, emails)
        foreign = _ingest(other, {
            "source": "leetcode", "userEmail": other_email, "taskId": task_id,
            "payload": _leetcode_payload(),
        })
        assert foreign.status_code == 404
        assert foreign.json()["error"]["code"] == "RESOURCE_NOT_FOUND"
        foreign_goal = _ingest(other, {
            "source": "leetcode", "userEmail": other_email, "goalId": _goal_id,
            "payload": _leetcode_payload(),
        })
        assert foreign_goal.status_code == 404
    finally:
        other.close()

    invalid_source = _ingest(client, {
        "source": "strava", "userEmail": emails[0], "payload": {},
    })
    assert invalid_source.status_code == 422
    assert invalid_source.json()["error"]["code"] == "INVALID_REQUEST"

    unknown_option = _ingest(client, {
        "source": "leetcode", "userEmail": emails[0], "taskId": task_id, "payload": {},
        "options": {"minutesPerReview": 5},
    })
    assert unknown_option.status_code == 422
    assert unknown_option.json()["error"]["code"] == "WEBHOOK_PAYLOAD_INVALID"

    extra_field = _ingest(client, {
        "source": "leetcode", "userEmail": emails[0], "payload": {}, "userId": 1,
    })
    assert extra_field.status_code == 422

    # Nothing above wrote a log for the first account.
    listed = client.get(f"/api/v1/tasks/{task_id}/execution-logs", headers=_headers(client)).json()
    assert listed["items"] == []


def test_parsers_are_pure_functions() -> None:
    # Notion: double-encoded strings are unwrapped, scalars left alone (proxy.ts port).
    assert unwrap_json_string('"{\\"results\\":[]}"') == {"results": []}
    assert unwrap_json_string("plain text") == "plain text"
    assert unwrap_json_string("42") == "42"

    # Anki: stats.utils.ts / date.utils.ts ports.
    assert compute_retention([3, 4, 2, 3, 1, 3]).model_dump() == {
        "overall": pytest.approx(5 / 6), "again": 1, "hard": 1, "good": 3, "easy": 1,
    }
    assert calculate_streak([("2026-01-15", 10), ("2026-01-14", 5), ("2026-01-13", 0),
                             ("2026-01-12", 8)], "2026-01-15") == 2
    assert to_day_key(ANKI_BASE_MS) == ANKI_DAY

    # GitHub: HMAC-SHA256 over the raw body, constant-time compare.
    body = json.dumps(_github_push()).encode()
    signature = "sha256=" + hmac.new(b"webhook-secret", body, hashlib.sha256).hexdigest()
    assert verify_github_signature(body, signature, "webhook-secret") is True
    assert verify_github_signature(body, signature, "other-secret") is False
    assert verify_github_signature(body + b" ", signature, "webhook-secret") is False
    assert verify_github_signature(body, None, "webhook-secret") is False
    assert verify_github_signature(body, signature, "") is False

    # Event model: naive timestamps are refused, offsets normalised to UTC.
    with pytest.raises(ValueError):
        ActivityEvent(source=ActivitySource.GITHUB, occurred_at=datetime(2026, 1, 1),
                      minutes=1, title="t", external_id="x", summary="s")
    assert parse_timestamp("2025-12-16T08:00:00+08:00") == datetime(2025, 12, 16, tzinfo=UTC)
