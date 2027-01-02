"""B3 verification tests for GRTP-v1 telemetry inbox & webhooks security (Contract §5.3).

Covers:
- POST /api/v1/telemetry/ingest auth enforcement (401/403 without session+CSRF or valid HMAC)
- POST /api/v1/telemetry/ingest valid session+CSRF AND valid HMAC-SHA256 ingest
- Idempotent (source, externalEventId) deduplication (201 then 200, single DB row)
- Hard invariant: ingest & simulate-sample NEVER write execution_logs, update task actual duration, or advance goals.revision
- POST /api/v1/webhooks/ingest fail-closed HMAC enforcement (missing/bad signature -> 403)
- POST /api/v1/webhooks/ingest stages into pending_telemetry_records without mutating execution_logs or goals.revision
- POST /api/v1/telemetry/simulate-sample for ALL 5 sources (github, leetcode, anki, wakatime, mcp)
  with high-fidelity Chinese events and automatic goal/task matching
- GET /api/v1/telemetry/pending?status=PENDING strict camelCase listing
- POST /api/v1/telemetry/pending/{recordId}/confirm with confirm_log, dismiss, taskActualMinutes linkage, and atomic batch recordIds
- Cross-user 404 isolation across goalId, taskId, recordId, and atomic batch rollback
"""

from __future__ import annotations

import hashlib
import hmac
import json
import re
import uuid
from collections.abc import Iterator
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text

from app.core.config import Settings
from app.core.db import session_scope
from app.main import create_app
from tests.api._support import (
    cleanup_accounts,
    confirm,
    create_goal,
    create_proposal,
    detail,
    headers,
    register,
    require_database,
    stats,
)

WEBHOOK_TOKEN = f"b3-wh-{uuid.uuid4().hex}"
WEBHOOK_SECRET = f"b3-hmac-{uuid.uuid4().hex}"


def _assert_strict_camel_case(value: Any, path: str = "$") -> None:
    """Recursively verify that every JSON object key is camelCase (no underscores)."""

    if isinstance(value, dict):
        for key, item in value.items():
            assert isinstance(key, str), f"Non-string key at {path}: {key!r}"
            assert "_" not in key, f"snake_case key leak at {path}.{key}"
            assert not key[0].isupper(), f"PascalCase key leak at {path}.{key}"
            _assert_strict_camel_case(item, f"{path}.{key}")
    elif isinstance(value, list):
        for idx, item in enumerate(value):
            _assert_strict_camel_case(item, f"{path}[{idx}]")


def _cleanup_b3_rows(app: Any, emails: list[str]) -> None:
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
def b3_client() -> Iterator[tuple[TestClient, list[str]]]:
    require_database()
    app = create_app(Settings.from_env())
    emails: list[str] = []
    with TestClient(app) as client:
        try:
            yield client, emails
        finally:
            _cleanup_b3_rows(app, emails)


def _confirmed_goal_with_tasks(
    client: TestClient, title: str = "Telemetry Goal"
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


def _count_pending_records(app: Any, user_email: str) -> int:
    with session_scope(app.state.session_factory) as session:
        return int(
            session.execute(
                text(
                    "SELECT COUNT(*) FROM pending_telemetry_records ptr "
                    "JOIN users u ON u.id = ptr.user_id "
                    "WHERE lower(u.email) = :email"
                ),
                {"email": user_email.lower()},
            ).scalar_one()
        )


def _has_chinese(text_value: str) -> bool:
    return bool(re.search(r"[\u4e00-\u9fff]", text_value))


def _task_logged_minutes(client: TestClient, task_id: str) -> int:
    logs_resp = client.get(
        f"/api/v1/tasks/{task_id}/execution-logs", headers=headers(client)
    )
    assert logs_resp.status_code == 200, logs_resp.text
    return sum(int(item["actualMinutes"]) for item in logs_resp.json()["items"])


def _hmac_sha256(raw: bytes, secret: str) -> str:
    return "sha256=" + hmac.new(secret.encode("utf-8"), raw, hashlib.sha256).hexdigest()


def _github_push_payload(commit_sha: str = "a1b2c3d4e5f60718293a4b5c6d7e8f9012345678") -> dict[str, Any]:
    return {
        "ref": "refs/heads/main",
        "repository": {
            "full_name": "octocat/goalroute-demo",
            "pushed_at": "2027-01-02T02:00:00Z",
        },
        "commits": [
            {
                "id": commit_sha,
                "message": "feat: add telemetry staging test",
                "author": {
                    "name": "Ada",
                    "email": "ada@example.com",
                    "date": "2027-01-02T01:30:00Z",
                },
                "committer": {
                    "name": "Ada",
                    "email": "ada@example.com",
                    "date": "2027-01-02T01:31:00Z",
                },
                "added": ["test_b3.py"],
                "removed": [],
                "distinct": True,
            }
        ],
    }


def test_telemetry_ingest_rejects_unauthenticated_and_invalid_hmac(
    b3_client: tuple[TestClient, list[str]],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    client, emails = b3_client
    email = register(client, emails, prefix="tel-auth")
    goal_id, _, _ = _confirmed_goal_with_tasks(client)

    body_dict: dict[str, Any] = {
        "source": "github",
        "externalEventId": f"gh_unauth_{uuid.uuid4().hex[:8]}",
        "goalId": goal_id,
        "taskId": None,
        "title": "Unauthorized commit",
        "summary": "Should be rejected",
        "observedMinutes": 30,
        "payload": {},
    }
    raw = json.dumps(body_dict).encode("utf-8")

    # Separate anonymous client (no session cookie).
    anon = TestClient(client.app)
    try:
        # 1. No session cookie AND no signature -> 401.
        no_auth = anon.post(
            "/api/v1/telemetry/ingest",
            content=raw,
            headers={"Content-Type": "application/json"},
        )
        assert no_auth.status_code in (401, 403), no_auth.text

        # 2. Signature provided when secret is NOT configured -> 403.
        monkeypatch.delenv("TELEMETRY_WEBHOOK_SECRET", raising=False)
        monkeypatch.delenv("WEBHOOK_PAYLOAD_SECRET", raising=False)
        no_secret = anon.post(
            "/api/v1/telemetry/ingest",
            content=raw,
            headers={
                "Content-Type": "application/json",
                "X-Webhook-Signature": _hmac_sha256(raw, WEBHOOK_SECRET),
                "X-Telemetry-User-Email": email,
            },
        )
        assert no_secret.status_code in (401, 403), no_secret.text

        # 3. Secret configured, wrong HMAC signature -> 403.
        monkeypatch.setenv("TELEMETRY_WEBHOOK_SECRET", WEBHOOK_SECRET)
        bad_sig = anon.post(
            "/api/v1/telemetry/ingest",
            content=raw,
            headers={
                "Content-Type": "application/json",
                "X-Webhook-Signature": "sha256=" + "0" * 64,
                "X-Telemetry-User-Email": email,
            },
        )
        assert bad_sig.status_code in (401, 403), bad_sig.text

        # 4. Valid HMAC signature -> 201 Created!
        good_sig = anon.post(
            "/api/v1/telemetry/ingest",
            content=raw,
            headers={
                "Content-Type": "application/json",
                "X-Webhook-Signature": _hmac_sha256(raw, WEBHOOK_SECRET),
                "X-Telemetry-User-Email": email,
            },
        )
        assert good_sig.status_code == 201, good_sig.text
        staged = good_sig.json()
        _assert_strict_camel_case(staged)
        assert staged["status"] == "PENDING"
        assert staged["goalId"] == goal_id
    finally:
        anon.close()

    # Session cookie WITHOUT CSRF header on /telemetry/ingest -> 403.
    no_csrf = client.post("/api/v1/telemetry/ingest", json=body_dict)
    assert no_csrf.status_code == 403


def test_webhooks_ingest_enforces_hmac_and_stages_without_mutating_logs_or_revision(
    b3_client: tuple[TestClient, list[str]],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    client, emails = b3_client
    email = register(client, emails, prefix="wh-sec")
    goal_id, tasks, version_before = _confirmed_goal_with_tasks(client, title="Webhook Staging")
    task_id = tasks[0]["taskId"]
    logs_before = _count_execution_logs(client.app, email)

    monkeypatch.setenv("WEBHOOK_INGEST_TOKEN", WEBHOOK_TOKEN)
    monkeypatch.setenv("WEBHOOK_PAYLOAD_SECRET", WEBHOOK_SECRET)

    webhook_body = {
        "source": "github",
        "userEmail": email,
        "goalId": goal_id,
        "taskId": task_id,
        "payload": _github_push_payload(commit_sha=uuid.uuid4().hex + "12345678"),
    }
    raw = json.dumps(webhook_body).encode("utf-8")

    # 1. Missing X-Webhook-Signature MUST be rejected with 401/403 (HMAC bypass fixed).
    missing_sig = client.post(
        "/api/v1/webhooks/ingest",
        content=raw,
        headers={
            "Content-Type": "application/json",
            "X-Webhook-Token": WEBHOOK_TOKEN,
        },
    )
    assert missing_sig.status_code in (401, 403), missing_sig.text

    # 2. Invalid X-Webhook-Signature MUST be rejected with 401/403.
    invalid_sig = client.post(
        "/api/v1/webhooks/ingest",
        content=raw,
        headers={
            "Content-Type": "application/json",
            "X-Webhook-Token": WEBHOOK_TOKEN,
            "X-Webhook-Signature": "sha256=deadbeef",
        },
    )
    assert invalid_sig.status_code in (401, 403), invalid_sig.text

    # 3. Valid token + valid X-Webhook-Signature -> stages into pending_telemetry_records ONLY.
    valid_resp = client.post(
        "/api/v1/webhooks/ingest",
        content=raw,
        headers={
            "Content-Type": "application/json",
            "X-Webhook-Token": WEBHOOK_TOKEN,
            "X-Webhook-Signature": _hmac_sha256(raw, WEBHOOK_SECRET),
        },
    )
    assert valid_resp.status_code == 200, valid_resp.text
    result = valid_resp.json()
    _assert_strict_camel_case(result)
    assert result["imported"] == 1
    assert result["skipped"] == []

    # HARD INVARIANT: execution_logs count and goals.revision MUST stay strictly unchanged.
    assert _count_execution_logs(client.app, email) == logs_before
    assert stats(client, goal_id)["sourceVersion"] == version_before
    assert _count_pending_records(client.app, email) == 1

    # Pending inbox shows the staged webhook record in camelCase.
    pending_resp = client.get(
        "/api/v1/telemetry/pending",
        params={"status": "PENDING"},
        headers=headers(client),
    )
    assert pending_resp.status_code == 200, pending_resp.text
    pending_body = pending_resp.json()
    _assert_strict_camel_case(pending_body)
    assert len(pending_body["items"]) == 1
    assert pending_body["items"][0]["source"] == "github"
    assert pending_body["items"][0]["status"] == "PENDING"
    assert pending_body["items"][0]["taskId"] == task_id

    # Re-delivery of the same webhook is deduplicated without writing any extra row.
    replay = client.post(
        "/api/v1/webhooks/ingest",
        content=raw,
        headers={
            "Content-Type": "application/json",
            "X-Webhook-Token": WEBHOOK_TOKEN,
            "X-Webhook-Signature": _hmac_sha256(raw, WEBHOOK_SECRET),
        },
    )
    assert replay.status_code == 200, replay.text
    assert replay.json()["imported"] == 0
    assert replay.json()["skipped"][0]["reason"] == "duplicate"
    assert _count_pending_records(client.app, email) == 1
    assert _count_execution_logs(client.app, email) == logs_before
    assert stats(client, goal_id)["sourceVersion"] == version_before


def test_telemetry_ingest_idempotency_samples_and_confirm_dismiss_lifecycle(
    b3_client: tuple[TestClient, list[str]],
) -> None:
    client, emails = b3_client
    email = register(client, emails, prefix="tel-life")
    goal_id, tasks, version_before = _confirmed_goal_with_tasks(client, title="GRTP Inbox")
    task_id = tasks[0]["taskId"]
    logs_before = _count_execution_logs(client.app, email)

    event_id = f"gh_commit_{uuid.uuid4().hex[:10]}"
    ingest_payload = {
        "source": "github",
        "externalEventId": event_id,
        "goalId": goal_id,
        "taskId": None,
        "title": "提交 feat: 补齐异步单测",
        "summary": "3 files changed, +142 lines",
        "observedMinutes": 45,
        "payload": {"commitSha": "abc1234", "filesChanged": 3},
    }

    # 1. First ingest -> 201 Created, PENDING.
    first = client.post(
        "/api/v1/telemetry/ingest",
        json=ingest_payload,
        headers=headers(client),
    )
    assert first.status_code == 201, first.text
    first_dto = first.json()
    _assert_strict_camel_case(first_dto)
    assert first_dto["status"] == "PENDING"
    assert first_dto["externalEventId"] == event_id
    assert first_dto["observedMinutes"] == 45
    assert first_dto["goalId"] == goal_id
    assert first_dto["taskId"] is None

    # 2. Duplicate (source, externalEventId) -> 200 OK, same recordId, single DB row.
    duplicate = client.post(
        "/api/v1/telemetry/ingest",
        json=ingest_payload,
        headers=headers(client),
    )
    assert duplicate.status_code == 200, duplicate.text
    dup_dto = duplicate.json()
    _assert_strict_camel_case(dup_dto)
    assert dup_dto["recordId"] == first_dto["recordId"]
    assert _count_pending_records(client.app, email) == 1

    # HARD INVARIANT: goals.revision and execution_logs strictly unchanged prior to confirmation.
    assert stats(client, goal_id)["sourceVersion"] == version_before
    assert _count_execution_logs(client.app, email) == logs_before

    # 3. simulate-sample generates realistic Chinese events for all 5 sources and auto-matches tasks.
    sample_ids: dict[str, str] = {}
    goal_task_ids = {t["taskId"] for t in tasks}
    for source in ("github", "leetcode", "anki", "wakatime", "mcp"):
        sim = client.post(
            "/api/v1/telemetry/simulate-sample",
            json={"source": source, "goalId": goal_id},
            headers=headers(client),
        )
        assert sim.status_code == 201, f"simulate-sample failed for {source}: {sim.text}"
        sim_dto = sim.json()
        _assert_strict_camel_case(sim_dto)
        assert sim_dto["source"] == source
        assert sim_dto["status"] == "PENDING"
        assert sim_dto["goalId"] == goal_id
        assert sim_dto["taskId"] in goal_task_ids
        assert sim_dto["matchedTaskTitle"]
        assert _has_chinese(sim_dto["title"])
        assert _has_chinese(sim_dto["summary"])
        assert sim_dto["observedMinutes"] > 0
        sample_ids[source] = sim_dto["recordId"]

    # Still zero execution_logs, zero actualMinutes, and unchanged goals.revision after all sample injections.
    assert stats(client, goal_id)["sourceVersion"] == version_before
    assert stats(client, goal_id)["actualMinutes"] == 0
    assert _task_logged_minutes(client, task_id) == 0
    assert _count_execution_logs(client.app, email) == logs_before

    # 4. GET /api/v1/telemetry/pending?status=PENDING lists all 6 staged items in camelCase.
    pending_resp = client.get(
        "/api/v1/telemetry/pending",
        params={"status": "PENDING"},
        headers=headers(client),
    )
    assert pending_resp.status_code == 200, pending_resp.text
    pending_data = pending_resp.json()
    _assert_strict_camel_case(pending_data)
    assert len(pending_data["items"]) == 6

    # 5. Confirm one record with action="confirm_log" -> atomically writes ExecutionLog & bumps revision.
    confirm_resp = client.post(
        f"/api/v1/telemetry/pending/{first_dto['recordId']}/confirm",
        json={"action": "confirm_log", "taskId": task_id, "minutes": 50},
        headers=headers(client),
    )
    assert confirm_resp.status_code == 200, confirm_resp.text
    confirmed_dto = confirm_resp.json()
    _assert_strict_camel_case(confirmed_dto)
    assert confirmed_dto["status"] == "CONFIRMED"
    assert confirmed_dto["taskId"] == task_id
    assert confirmed_dto["observedMinutes"] == 50
    assert confirmed_dto["executionLogId"] is not None
    assert confirmed_dto["taskActualMinutes"] == 50
    assert confirmed_dto["sourceVersion"] is not None
    assert confirmed_dto["sourceVersion"] != version_before
    assert confirmed_dto["confirmedCount"] == 1
    assert confirmed_dto["processedCount"] == 1
    assert confirmed_dto["batchResults"] is None
    assert confirmed_dto["resolvedAt"] is not None

    # Formal ExecutionLog exists, task actual duration reflected, and goals.revision advanced.
    assert _count_execution_logs(client.app, email) == logs_before + 1
    goal_stats_after_confirm = stats(client, goal_id)
    assert goal_stats_after_confirm["sourceVersion"] == confirmed_dto["sourceVersion"]
    assert goal_stats_after_confirm["actualMinutes"] == 50
    assert _task_logged_minutes(client, task_id) == 50
    task_logs = client.get(
        f"/api/v1/tasks/{task_id}/execution-logs", headers=headers(client)
    ).json()
    assert len(task_logs["items"]) == 1
    assert task_logs["items"][0]["actualMinutes"] == 50
    assert "补齐异步单测" in task_logs["items"][0]["content"]

    # Re-confirming the same record is idempotent (no second ExecutionLog).
    reconfirm = client.post(
        f"/api/v1/telemetry/pending/{first_dto['recordId']}/confirm",
        json={"action": "confirm_log", "taskId": task_id, "minutes": 50},
        headers=headers(client),
    )
    assert reconfirm.status_code == 200, reconfirm.text
    assert reconfirm.json()["executionLogId"] == confirmed_dto["executionLogId"]
    assert reconfirm.json()["taskActualMinutes"] == 50
    assert _count_execution_logs(client.app, email) == logs_before + 1

    # 6. Dismiss another record -> status=DISMISSED, no ExecutionLog added.
    version_after_confirm = stats(client, goal_id)["sourceVersion"]
    dismiss_id = sample_ids["anki"]
    dismiss_resp = client.post(
        f"/api/v1/telemetry/pending/{dismiss_id}/confirm",
        json={"action": "dismiss"},
        headers=headers(client),
    )
    assert dismiss_resp.status_code == 200, dismiss_resp.text
    dismissed_dto = dismiss_resp.json()
    _assert_strict_camel_case(dismissed_dto)
    assert dismissed_dto["status"] == "DISMISSED"
    assert dismissed_dto["executionLogId"] is None
    assert dismissed_dto["resolvedAt"] is not None
    assert _count_execution_logs(client.app, email) == logs_before + 1
    assert stats(client, goal_id)["sourceVersion"] == version_after_confirm
    assert stats(client, goal_id)["actualMinutes"] == 50

    # Pending filter now shows 4 remaining PENDING items.
    remaining = client.get(
        "/api/v1/telemetry/pending",
        params={"status": "PENDING"},
        headers=headers(client),
    ).json()
    assert len(remaining["items"]) == 4


def test_telemetry_cross_user_404_isolation(
    b3_client: tuple[TestClient, list[str]],
) -> None:
    client_a, emails = b3_client
    register(client_a, emails, prefix="tel-alice")
    goal_a, tasks_a, _ = _confirmed_goal_with_tasks(client_a, title="Alice Telemetry")
    task_a = tasks_a[0]["taskId"]

    rec_a = client_a.post(
        "/api/v1/telemetry/simulate-sample",
        json={"source": "leetcode", "goalId": goal_a},
        headers=headers(client_a),
    )
    assert rec_a.status_code == 201, rec_a.text
    record_a_id = rec_a.json()["recordId"]

    client_b = TestClient(client_a.app)
    try:
        register(client_b, emails, prefix="tel-bob")
        goal_b, _, _ = _confirmed_goal_with_tasks(client_b, title="Bob Telemetry")
        rec_b = client_b.post(
            "/api/v1/telemetry/simulate-sample",
            json={"source": "github", "goalId": goal_b},
            headers=headers(client_b),
        )
        assert rec_b.status_code == 201, rec_b.text
        record_b_id = rec_b.json()["recordId"]

        # User B's pending list contains ONLY Bob's record (no Alice leakage).
        bob_pending = client_b.get(
            "/api/v1/telemetry/pending",
            params={"status": "PENDING"},
            headers=headers(client_b),
        ).json()
        assert [item["recordId"] for item in bob_pending["items"]] == [record_b_id]

        # User B ingesting with Alice's goalId or taskId -> 404.
        foreign_goal_ingest = client_b.post(
            "/api/v1/telemetry/ingest",
            json={
                "source": "github",
                "externalEventId": f"steal_g_{uuid.uuid4().hex[:8]}",
                "goalId": goal_a,
                "title": "Steal goal",
                "observedMinutes": 10,
            },
            headers=headers(client_b),
        )
        assert foreign_goal_ingest.status_code == 404
        assert foreign_goal_ingest.json()["error"]["code"] == "RESOURCE_NOT_FOUND"

        foreign_task_ingest = client_b.post(
            "/api/v1/telemetry/ingest",
            json={
                "source": "github",
                "externalEventId": f"steal_t_{uuid.uuid4().hex[:8]}",
                "taskId": task_a,
                "title": "Steal task",
                "observedMinutes": 10,
            },
            headers=headers(client_b),
        )
        assert foreign_task_ingest.status_code == 404
        assert foreign_task_ingest.json()["error"]["code"] == "RESOURCE_NOT_FOUND"

        # User B simulating sample with Alice's goalId -> 404.
        foreign_sim = client_b.post(
            "/api/v1/telemetry/simulate-sample",
            json={"source": "github", "goalId": goal_a},
            headers=headers(client_b),
        )
        assert foreign_sim.status_code == 404
        assert foreign_sim.json()["error"]["code"] == "RESOURCE_NOT_FOUND"

        # User B confirming or dismissing Alice's recordId -> 404.
        foreign_confirm = client_b.post(
            f"/api/v1/telemetry/pending/{record_a_id}/confirm",
            json={"action": "confirm_log"},
            headers=headers(client_b),
        )
        assert foreign_confirm.status_code == 404
        assert foreign_confirm.json()["error"]["code"] == "RESOURCE_NOT_FOUND"

        foreign_dismiss = client_b.post(
            f"/api/v1/telemetry/pending/{record_a_id}/confirm",
            json={"action": "dismiss"},
            headers=headers(client_b),
        )
        assert foreign_dismiss.status_code == 404
        assert foreign_dismiss.json()["error"]["code"] == "RESOURCE_NOT_FOUND"

        # User B confirming Bob's own record against Alice's taskId -> 404.
        foreign_target_task = client_b.post(
            f"/api/v1/telemetry/pending/{record_b_id}/confirm",
            json={"action": "confirm_log", "taskId": task_a, "minutes": 20},
            headers=headers(client_b),
        )
        assert foreign_target_task.status_code == 404
        assert foreign_target_task.json()["error"]["code"] == "RESOURCE_NOT_FOUND"
    finally:
        client_b.close()


def test_telemetry_simulate_sample_five_sources_chinese_auto_match_and_duration_linkage(
    b3_client: tuple[TestClient, list[str]],
) -> None:
    """Round 2: all 5 sources produce rich Chinese events, auto-match tasks, obey pre-confirm redline, and accumulate task actual duration upon confirm."""

    client, emails = b3_client
    email = register(client, emails, prefix="tel-r2-5src")

    # 1. Fresh user with zero goals can still invoke simulate-sample cleanly (unscoped, no crash).
    unscoped = client.post(
        "/api/v1/telemetry/simulate-sample",
        json={"source": "mcp"},
        headers=headers(client),
    )
    assert unscoped.status_code == 201, unscoped.text
    unscoped_dto = unscoped.json()
    _assert_strict_camel_case(unscoped_dto)
    assert unscoped_dto["goalId"] is None
    assert unscoped_dto["taskId"] is None
    assert unscoped_dto["payload"]["matchStrategy"] == "unscoped"
    assert _count_execution_logs(client.app, email) == 0

    # 2. Create a confirmed goal with active tasks and mark one IN_PROGRESS.
    goal_id, tasks, version_before = _confirmed_goal_with_tasks(
        client, title="MCP 智能体与全栈实战"
    )
    task_map = {t["taskId"]: t["title"] for t in tasks}
    logs_before = _count_execution_logs(client.app, email)
    assert stats(client, goal_id)["actualMinutes"] == 0

    expected_payload_keys: dict[str, set[str]] = {
        "github": {"repository", "branch", "commitSha", "filesChanged", "ciStatus"},
        "leetcode": {"problemId", "difficulty", "runtimeMs", "runtimePercentile", "memoryMb"},
        "anki": {"deckName", "reviewedCards", "retentionRate", "avgAnswerSeconds", "streakDays"},
        "wakatime": {"editor", "projectName", "primaryLanguage", "languageBreakdown", "focusRatio"},
        "mcp": {
            "mcpServer",
            "mcpProtocolVersion",
            "toolName",
            "resourceUri",
            "evidenceSummary",
            "evidenceDigest",
            "durationSeconds",
        },
    }

    staged_by_source: dict[str, dict[str, Any]] = {}
    for source, required_keys in expected_payload_keys.items():
        resp = client.post(
            "/api/v1/telemetry/simulate-sample",
            json={"source": source, "goalId": goal_id},
            headers=headers(client),
        )
        assert resp.status_code == 201, f"simulate-sample failed for {source}: {resp.text}"
        dto = resp.json()
        _assert_strict_camel_case(dto)
        assert dto["source"] == source
        assert dto["status"] == "PENDING"
        assert dto["goalId"] == goal_id
        assert dto["taskId"] in task_map, f"Expected auto-matched taskId for {source}"
        expected_task_title = task_map[dto["taskId"]]
        assert dto["matchedTaskTitle"] == expected_task_title
        assert dto["payload"]["matchedTaskTitle"] == expected_task_title
        assert dto["payload"]["matchedGoalTitle"] == "MCP 智能体与全栈实战"
        assert dto["payload"]["matchStrategy"] in ("keyword_affinity", "top_active_fallback")
        assert _has_chinese(dto["title"])
        assert _has_chinese(dto["summary"])
        assert expected_task_title[:12] in dto["summary"]
        assert required_keys.issubset(dto["payload"].keys()), (
            f"Missing payload keys for {source}: {required_keys - set(dto['payload'].keys())}"
        )
        staged_by_source[source] = dto

    # 3. Omitting goalId automatically picks the user's active goal + task (user-scoped).
    auto_goal_resp = client.post(
        "/api/v1/telemetry/simulate-sample",
        json={"source": "mcp"},
        headers=headers(client),
    )
    assert auto_goal_resp.status_code == 201, auto_goal_resp.text
    auto_goal_dto = auto_goal_resp.json()
    _assert_strict_camel_case(auto_goal_dto)
    assert auto_goal_dto["goalId"] == goal_id
    assert auto_goal_dto["taskId"] in task_map
    assert auto_goal_dto["matchedTaskTitle"] == task_map[auto_goal_dto["taskId"]]

    # 4. HARD INVARIANT: before confirmation, goals.revision, execution_logs, and task actual duration are strictly unchanged.
    assert stats(client, goal_id)["sourceVersion"] == version_before
    assert stats(client, goal_id)["actualMinutes"] == 0
    assert _count_execution_logs(client.app, email) == logs_before
    for tid in task_map:
        assert _task_logged_minutes(client, tid) == 0

    # 5. Confirm the auto-matched MCP record WITHOUT passing explicit taskId -> writes ExecutionLog & updates task actual duration.
    mcp_rec = staged_by_source["mcp"]
    mcp_task_id = mcp_rec["taskId"]
    mcp_minutes = mcp_rec["observedMinutes"]
    c1 = client.post(
        f"/api/v1/telemetry/pending/{mcp_rec['recordId']}/confirm",
        json={"action": "confirm_log"},
        headers=headers(client),
    )
    assert c1.status_code == 200, c1.text
    c1_dto = c1.json()
    _assert_strict_camel_case(c1_dto)
    assert c1_dto["status"] == "CONFIRMED"
    assert c1_dto["taskId"] == mcp_task_id
    assert c1_dto["matchedTaskTitle"] == task_map[mcp_task_id]
    assert c1_dto["executionLogId"] is not None
    assert c1_dto["taskActualMinutes"] == mcp_minutes
    assert c1_dto["sourceVersion"] != version_before
    assert _count_execution_logs(client.app, email) == logs_before + 1
    assert _task_logged_minutes(client, mcp_task_id) == mcp_minutes
    assert stats(client, goal_id)["actualMinutes"] == mcp_minutes

    # 6. Confirming a second record (github) onto the SAME task accumulates taskActualMinutes atomically.
    gh_rec = staged_by_source["github"]
    c2 = client.post(
        f"/api/v1/telemetry/pending/{gh_rec['recordId']}/confirm",
        json={"action": "confirm_log", "taskId": mcp_task_id, "minutes": 30},
        headers=headers(client),
    )
    assert c2.status_code == 200, c2.text
    c2_dto = c2.json()
    _assert_strict_camel_case(c2_dto)
    assert c2_dto["status"] == "CONFIRMED"
    assert c2_dto["taskId"] == mcp_task_id
    assert c2_dto["taskActualMinutes"] == mcp_minutes + 30
    assert c2_dto["sourceVersion"] != c1_dto["sourceVersion"]
    assert _count_execution_logs(client.app, email) == logs_before + 2
    assert _task_logged_minutes(client, mcp_task_id) == mcp_minutes + 30
    assert stats(client, goal_id)["actualMinutes"] == mcp_minutes + 30


def test_telemetry_batch_confirm_atomic_and_cross_user_rollback(
    b3_client: tuple[TestClient, list[str]],
) -> None:
    """Round 2: batch confirm via recordIds is atomic, returns strict camelCase batchResults, and rolls back completely on cross-user 404."""

    client_a, emails = b3_client
    email_a = register(client_a, emails, prefix="tel-batch-a")
    goal_a, tasks_a, version_a_before = _confirmed_goal_with_tasks(
        client_a, title="批量确认实战目标"
    )
    target_task_a = tasks_a[0]["taskId"]

    # Stage 3 samples for User A across distinct sources.
    staged_a: list[dict[str, Any]] = []
    for src in ("github", "leetcode", "mcp"):
        r = client_a.post(
            "/api/v1/telemetry/simulate-sample",
            json={"source": src, "goalId": goal_a, "taskId": target_task_a},
            headers=headers(client_a),
        )
        assert r.status_code == 201, r.text
        staged_a.append(r.json())

    expected_total_minutes = sum(int(item["observedMinutes"]) for item in staged_a)
    assert stats(client_a, goal_a)["sourceVersion"] == version_a_before
    assert stats(client_a, goal_a)["actualMinutes"] == 0
    assert _count_execution_logs(client_a.app, email_a) == 0

    # Atomic batch confirm of all 3 records.
    ids_a = [item["recordId"] for item in staged_a]
    batch_resp = client_a.post(
        f"/api/v1/telemetry/pending/{ids_a[0]}/confirm",
        json={"action": "confirm_log", "recordIds": ids_a},
        headers=headers(client_a),
    )
    assert batch_resp.status_code == 200, batch_resp.text
    batch_dto = batch_resp.json()
    _assert_strict_camel_case(batch_dto)
    assert batch_dto["status"] == "CONFIRMED"
    assert batch_dto["confirmedCount"] == 3
    assert batch_dto["processedCount"] == 3
    assert batch_dto["taskActualMinutes"] == expected_total_minutes
    assert batch_dto["batchResults"] is not None
    assert len(batch_dto["batchResults"]) == 3
    assert [item["recordId"] for item in batch_dto["batchResults"]] == ids_a
    for item in batch_dto["batchResults"]:
        assert item["status"] == "CONFIRMED"
        assert item["executionLogId"] is not None
        assert item["taskId"] == target_task_a
        assert item["sourceVersion"] is not None

    assert _count_execution_logs(client_a.app, email_a) == 3
    assert _task_logged_minutes(client_a, target_task_a) == expected_total_minutes
    assert stats(client_a, goal_a)["actualMinutes"] == expected_total_minutes
    assert stats(client_a, goal_a)["sourceVersion"] == batch_dto["sourceVersion"]

    # Stage 2 more records and batch-dismiss them without mutating execution_logs or revision.
    version_after_batch_confirm = stats(client_a, goal_a)["sourceVersion"]
    dismiss_ids: list[str] = []
    for src in ("anki", "wakatime"):
        r = client_a.post(
            "/api/v1/telemetry/simulate-sample",
            json={"source": src, "goalId": goal_a},
            headers=headers(client_a),
        )
        assert r.status_code == 201, r.text
        dismiss_ids.append(r.json()["recordId"])

    batch_dismiss = client_a.post(
        f"/api/v1/telemetry/pending/{dismiss_ids[0]}/confirm",
        json={"action": "dismiss", "recordIds": dismiss_ids},
        headers=headers(client_a),
    )
    assert batch_dismiss.status_code == 200, batch_dismiss.text
    bd_dto = batch_dismiss.json()
    _assert_strict_camel_case(bd_dto)
    assert bd_dto["status"] == "DISMISSED"
    assert bd_dto["confirmedCount"] == 0
    assert bd_dto["processedCount"] == 2
    assert len(bd_dto["batchResults"]) == 2
    assert _count_execution_logs(client_a.app, email_a) == 3
    assert stats(client_a, goal_a)["sourceVersion"] == version_after_batch_confirm

    # Stage one fresh PENDING record for User A to test User B's cross-user batch probe.
    alice_pending = client_a.post(
        "/api/v1/telemetry/simulate-sample",
        json={"source": "mcp", "goalId": goal_a},
        headers=headers(client_a),
    ).json()["recordId"]

    client_b = TestClient(client_a.app)
    try:
        email_b = register(client_b, emails, prefix="tel-batch-b")
        goal_b, _, version_b_before = _confirmed_goal_with_tasks(
            client_b, title="Bob 隔离测试目标"
        )
        bob_pending = client_b.post(
            "/api/v1/telemetry/simulate-sample",
            json={"source": "github", "goalId": goal_b},
            headers=headers(client_b),
        ).json()["recordId"]

        # User B mixes Alice's recordId into recordIds -> 404 AND full rollback (Bob's record stays PENDING).
        mixed_batch = client_b.post(
            f"/api/v1/telemetry/pending/{bob_pending}/confirm",
            json={"action": "confirm_log", "recordIds": [bob_pending, alice_pending]},
            headers=headers(client_b),
        )
        assert mixed_batch.status_code == 404, mixed_batch.text
        assert mixed_batch.json()["error"]["code"] == "RESOURCE_NOT_FOUND"

        assert _count_execution_logs(client_b.app, email_b) == 0
        assert stats(client_b, goal_b)["sourceVersion"] == version_b_before
        assert stats(client_b, goal_b)["actualMinutes"] == 0
        bob_remaining = client_b.get(
            "/api/v1/telemetry/pending",
            params={"status": "PENDING"},
            headers=headers(client_b),
        ).json()["items"]
        assert [item["recordId"] for item in bob_remaining] == [bob_pending]
    finally:
        client_b.close()
