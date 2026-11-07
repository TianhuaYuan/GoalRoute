"""Planning attempts and Proposal persistence against the container PostgreSQL."""

from __future__ import annotations

import os
import uuid
from collections.abc import Iterator
from datetime import UTC, datetime, timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, select, text

from app.core.config import Settings
from app.core.db import session_scope
from app.main import create_app
from app.models.entities import Goal, PlanningAttempt

CSRF_COOKIE = "XSRF-TOKEN"
CSRF_HEADER = "X-XSRF-TOKEN"
PASSWORD = "correct-horse-battery"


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


@pytest.fixture()
def app_client() -> Iterator[tuple[TestClient, list[str]]]:
    _require_database()
    app = create_app(Settings.from_env())
    emails: list[str] = []
    with TestClient(app) as client:
        try:
            yield client, emails
        finally:
            with session_scope(app.state.session_factory) as session:
                for email in emails:
                    user_ids = [
                        row[0]
                        for row in session.execute(
                            text("SELECT id FROM users WHERE lower(email) = :email"),
                            {"email": email},
                        ).all()
                    ]
                    if not user_ids:
                        continue
                    session.execute(
                        text("DELETE FROM goal_audits WHERE user_id = ANY(:ids)"),
                        {"ids": user_ids},
                    )
                    session.execute(
                        text("DELETE FROM confirmation_executions WHERE user_id = ANY(:ids)"),
                        {"ids": user_ids},
                    )
                    session.execute(
                        text("DELETE FROM proposals WHERE user_id = ANY(:ids)"),
                        {"ids": user_ids},
                    )
                    session.execute(
                        text("DELETE FROM planning_attempts WHERE user_id = ANY(:ids)"),
                        {"ids": user_ids},
                    )
                    session.execute(
                        text("DELETE FROM tasks WHERE goal_id IN "
                             "(SELECT id FROM goals WHERE user_id = ANY(:ids))"),
                        {"ids": user_ids},
                    )
                    session.execute(
                        text("DELETE FROM stages WHERE goal_id IN "
                             "(SELECT id FROM goals WHERE user_id = ANY(:ids))"),
                        {"ids": user_ids},
                    )
                    session.execute(
                        text("DELETE FROM goals WHERE user_id = ANY(:ids)"),
                        {"ids": user_ids},
                    )
                    session.execute(
                        text("DELETE FROM users WHERE id = ANY(:ids)"), {"ids": user_ids}
                    )
                session.commit()


def _headers(client: TestClient) -> dict[str, str]:
    if client.cookies.get(CSRF_COOKIE) is None:
        assert client.get("/api/v1/auth/csrf").status_code == 204
    return {CSRF_HEADER: client.cookies.get(CSRF_COOKIE) or ""}


def _register(client: TestClient, emails: list[str]) -> str:
    email = f"proposal-{uuid.uuid4().hex}@example.com"
    emails.append(email)
    response = client.post(
        "/api/v1/auth/register",
        json={"email": email, "password": PASSWORD, "displayName": "Ada"},
        headers=_headers(client),
    )
    assert response.status_code == 201, response.text
    return email


def _create_goal(client: TestClient) -> dict:
    response = client.post(
        "/api/v1/goals",
        json={
            "title": "Ship the plan",
            "description": "Local development goal.",
            "category": "learning",
            "priority": "NORMAL",
            "dueDate": "2026-12-31",
            "weeklyAvailableMinutes": 600,
            "completionCriteria": "Explain it without notes.",
        },
        headers=_headers(client),
    )
    assert response.status_code == 201, response.text
    return response.json()


def _attempt(client: TestClient, goal_id: str, request_id: str | None = None, mode: str = "INITIAL"):
    body = {"clientRequestId": request_id or str(uuid.uuid4()), "mode": mode}
    return client.post(
        f"/api/v1/goals/{goal_id}/planning-attempts", json=body, headers=_headers(client)
    )


def _proposal(client: TestClient, attempt: dict) -> dict:
    response = client.get(f"/api/v1/proposals/{attempt['proposalId']}", headers=_headers(client))
    assert response.status_code == 200, response.text
    return response.json()


def _commands(proposal: dict, *, drop_existing: bool = False):
    commands = []
    for diff in proposal["diffs"]:
        if diff["operation"] == "CREATE":
            commands.append(
                {
                    "operation": "CREATE",
                    "entityType": diff["entityType"],
                    "localRef": diff["localRef"],
                    "after": dict(diff["after"]),
                    "reason": diff["reason"],
                }
            )
        elif diff["operation"] == "UPDATE":
            commands.append(
                {
                    "operation": "UPDATE",
                    "entityType": diff["entityType"],
                    "targetId": diff["targetId"],
                    "after": dict(diff["after"]),
                    "reason": diff["reason"],
                }
            )
        elif not drop_existing:
            commands.append(
                {
                    "operation": "KEEP",
                    "entityType": diff["entityType"],
                    "targetId": diff["targetId"],
                    "reason": diff["reason"],
                }
            )
    return commands


def test_attempt_creates_a_persisted_proposal(
    app_client: tuple[TestClient, list[str]],
) -> None:
    client, emails = app_client
    _register(client, emails)
    goal = _create_goal(client)

    response = _attempt(client, goal["goalId"])
    assert response.status_code == 201, response.text
    attempt = response.json()
    assert attempt["status"] == "PENDING_REVIEW"
    assert attempt["proposalId"]

    proposal = _proposal(client, attempt)
    assert proposal["status"] == "PENDING_REVIEW"
    assert proposal["summary"] == "Planner output via provider=mock."
    assert proposal["proposalRevision"] == 1
    assert proposal["sourceVersion"] == goal["sourceVersion"]
    assert proposal["isStale"] is False
    operations = {(item["entityType"], item["operation"]) for item in proposal["diffs"]}
    assert ("STAGE", "CREATE") in operations
    task_creates = [item for item in proposal["diffs"] if item["entityType"] == "TASK"]
    assert len(task_creates) == 3
    assert all(item["operation"] == "CREATE" for item in task_creates)

    detail = client.get(f"/api/v1/goals/{goal['goalId']}", headers=_headers(client)).json()
    assert detail["tasks"] == []  # proposal is not applied yet


def test_same_client_request_id_replays_and_conflicts(
    app_client: tuple[TestClient, list[str]],
) -> None:
    client, emails = app_client
    _register(client, emails)
    goal = _create_goal(client)
    request_id = str(uuid.uuid4())

    first = _attempt(client, goal["goalId"], request_id)
    assert first.status_code == 201
    replay = _attempt(client, goal["goalId"], request_id)
    assert replay.status_code == 200
    assert replay.json()["attemptId"] == first.json()["attemptId"]
    assert replay.json()["proposalId"] == first.json()["proposalId"]

    conflict = client.post(
        f"/api/v1/goals/{goal['goalId']}/planning-attempts",
        json={"clientRequestId": request_id, "mode": "ADJUSTMENT"},
        headers=_headers(client),
    )
    assert conflict.status_code == 409
    assert conflict.json()["error"]["code"] == "GENERATION_REQUEST_CONFLICT"


def test_attempt_lookup_by_client_request_id(
    app_client: tuple[TestClient, list[str]],
) -> None:
    client, emails = app_client
    _register(client, emails)
    goal = _create_goal(client)
    request_id = str(uuid.uuid4())
    _attempt(client, goal["goalId"], request_id)

    found = client.get(
        f"/api/v1/goals/{goal['goalId']}/planning-attempts",
        params={"clientRequestId": request_id},
        headers=_headers(client),
    )
    assert found.status_code == 200, found.text
    assert found.json()["proposalId"]


def test_cross_user_proposal_and_attempt_return_404(
    app_client: tuple[TestClient, list[str]],
) -> None:
    client, emails = app_client
    _register(client, emails)
    goal = _create_goal(client)
    attempt = _attempt(client, goal["goalId"]).json()

    client.post("/api/v1/auth/logout", headers=_headers(client))
    _register(client, emails)

    assert (
        client.get(
            f"/api/v1/proposals/{attempt['proposalId']}", headers=_headers(client)
        ).status_code
        == 404
    )
    assert (
        client.get(
            f"/api/v1/goals/{goal['goalId']}/planning-attempts/{attempt['attemptId']}",
            headers=_headers(client),
        ).status_code
        == 404
    )


def test_attempt_trace_exposes_ordered_pipeline_steps(
    app_client: tuple[TestClient, list[str]],
) -> None:
    client, emails = app_client
    _register(client, emails)
    goal = _create_goal(client)
    attempt = _attempt(client, goal["goalId"]).json()

    trace = client.get(
        f"/api/v1/goals/{goal['goalId']}/planning-attempts/{attempt['attemptId']}/trace",
        headers=_headers(client),
    )
    assert trace.status_code == 200, trace.text
    body = trace.json()
    assert body["attemptId"] == attempt["attemptId"]
    assert body["goalId"] == goal["goalId"]
    assert body["provider"] == "mock"
    assert body["mock"] is True
    assert body["fallbackReason"] is None
    assert body["status"] == "PENDING_REVIEW"
    steps = body["steps"]
    assert [item["step"] for item in steps] == [
        "SNAPSHOT",
        "PROVIDER_SELECT",
        "PROVIDER_PLAN",
        "VALIDATE_COMMANDS",
        "EVALUATE_DIFFS",
        "PERSIST_PROPOSAL",
    ]
    assert [item["sequence"] for item in steps] == [1, 2, 3, 4, 5, 6]
    assert all(item["durationMs"] >= 0 for item in steps)
    assert steps[0]["detail"]["taskCount"] == 0
    assert steps[-1]["detail"]["proposalId"] == attempt["proposalId"]


def test_replayed_attempt_does_not_duplicate_trace(
    app_client: tuple[TestClient, list[str]],
) -> None:
    client, emails = app_client
    _register(client, emails)
    goal = _create_goal(client)
    request_id = str(uuid.uuid4())
    first = _attempt(client, goal["goalId"], request_id).json()
    replay = _attempt(client, goal["goalId"], request_id)
    assert replay.status_code == 200

    trace = client.get(
        f"/api/v1/goals/{goal['goalId']}/planning-attempts/{first['attemptId']}/trace",
        headers=_headers(client),
    ).json()
    assert len(trace["steps"]) == 6


def test_cross_user_trace_returns_404(
    app_client: tuple[TestClient, list[str]],
) -> None:
    client, emails = app_client
    _register(client, emails)
    goal = _create_goal(client)
    attempt = _attempt(client, goal["goalId"]).json()

    client.post("/api/v1/auth/logout", headers=_headers(client))
    _register(client, emails)

    response = client.get(
        f"/api/v1/goals/{goal['goalId']}/planning-attempts/{attempt['attemptId']}/trace",
        headers=_headers(client),
    )
    assert response.status_code == 404
    assert response.json()["error"]["code"] == "RESOURCE_NOT_FOUND"


def test_put_rebuilds_diffs_and_bumps_revision(
    app_client: tuple[TestClient, list[str]],
) -> None:
    client, emails = app_client
    _register(client, emails)
    goal = _create_goal(client)
    attempt = _attempt(client, goal["goalId"]).json()
    proposal = _proposal(client, attempt)

    commands = _commands(proposal)
    for command in commands:
        if command["operation"] == "CREATE" and command["entityType"] == "TASK":
            command["after"]["title"] = "重新定义目标"
            break
    response = client.put(
        f"/api/v1/proposals/{proposal['proposalId']}",
        json={
            "proposalRevision": 1,
            "summary": "Renamed first task.",
            "commands": commands,
        },
        headers=_headers(client),
    )
    assert response.status_code == 200, response.text
    updated = response.json()
    assert updated["proposalRevision"] == 2
    assert updated["summary"] == "Renamed first task."
    titles = [item["after"]["title"] for item in updated["diffs"] if item["entityType"] == "TASK"]
    assert "重新定义目标" in titles

    stale = client.put(
        f"/api/v1/proposals/{proposal['proposalId']}",
        json={"proposalRevision": 1, "commands": _commands(proposal)},
        headers=_headers(client),
    )
    assert stale.status_code == 409
    assert stale.json()["error"]["code"] == "PROPOSAL_REVISION_CONFLICT"


def test_put_rejects_delete_missing_entities_and_noop_update(
    app_client: tuple[TestClient, list[str]],
) -> None:
    client, emails = app_client
    _register(client, emails)
    goal = _create_goal(client)
    attempt = _attempt(client, goal["goalId"]).json()
    proposal = _proposal(client, attempt)

    delete = client.put(
        f"/api/v1/proposals/{proposal['proposalId']}",
        json={
            "proposalRevision": 1,
            "commands": [
                {
                    "operation": "DELETE",
                    "entityType": "TASK",
                    "targetId": proposal["diffs"][0]["targetId"],
                }
            ],
        },
        headers=_headers(client),
    )
    assert delete.status_code == 422
    assert delete.json()["error"]["code"] == "OPERATION_NOT_SUPPORTED"

    # Materialise the plan, then edit the follow-up proposal that starts from
    # existing stages/tasks.
    confirm = client.post(
        f"/api/v1/proposals/{proposal['proposalId']}/confirm",
        json={
            "proposalRevision": proposal["proposalRevision"],
            "sourceVersion": proposal["sourceVersion"],
            "summary": proposal["summary"],
            "commands": _commands(proposal),
        },
        headers={**_headers(client), "Idempotency-Key": str(uuid.uuid4())},
    )
    assert confirm.status_code == 200, confirm.text

    adjustment = _proposal(client, _attempt(client, goal["goalId"], mode="ADJUSTMENT").json())

    missing = client.put(
        f"/api/v1/proposals/{adjustment['proposalId']}",
        json={"proposalRevision": 1, "commands": []},
        headers=_headers(client),
    )
    assert missing.status_code == 422
    codes = [item["code"] for item in missing.json()["error"]["details"]["violations"]]
    assert "MISSING_EXISTING_ENTITY" in codes

    keep_stage = next(
        item
        for item in adjustment["diffs"]
        if item["entityType"] == "STAGE" and item["operation"] == "KEEP"
    )
    commands = _commands(adjustment)
    for command in commands:
        if command.get("targetId") == keep_stage["targetId"]:
            command["operation"] = "UPDATE"
            command["after"] = dict(keep_stage["before"])
    noop = client.put(
        f"/api/v1/proposals/{adjustment['proposalId']}",
        json={"proposalRevision": 1, "commands": commands},
        headers=_headers(client),
    )
    assert noop.status_code == 422, noop.text
    codes = [item["code"] for item in noop.json()["error"]["details"]["violations"]]
    assert codes == ["INVALID_PROPOSAL"]



def test_completed_task_must_be_kept(
    app_client: tuple[TestClient, list[str]],
) -> None:
    client, emails = app_client
    _register(client, emails)
    goal = _create_goal(client)

    # Materialise one task through a first proposal, then mark it completed.
    first = _attempt(client, goal["goalId"]).json()
    proposal = _proposal(client, first)
    confirm = client.post(
        f"/api/v1/proposals/{proposal['proposalId']}/confirm",
        json={
            "proposalRevision": proposal["proposalRevision"],
            "sourceVersion": proposal["sourceVersion"],
            "summary": proposal["summary"],
            "commands": _commands(proposal),
        },
        headers={**_headers(client), "Idempotency-Key": str(uuid.uuid4())},
    )
    assert confirm.status_code == 200, confirm.text
    readback = confirm.json()["readback"]
    task_id = readback["tasks"][0]["taskId"]

    with session_scope(client.app.state.session_factory) as session:
        session.execute(
            text("UPDATE tasks SET status = 'COMPLETED', completed_at = now() "
                 "WHERE public_id = :pid"),
            {"pid": task_id},
        )
        session.commit()

    adjustment = _attempt(client, goal["goalId"], mode="ADJUSTMENT").json()
    adjustment_proposal = _proposal(client, adjustment)
    task_keeps = [
        item
        for item in adjustment_proposal["diffs"]
        if item["entityType"] == "TASK" and item["targetId"] == task_id
    ]
    assert task_keeps and task_keeps[0]["operation"] == "KEEP"

    commands = _commands(adjustment_proposal)
    for command in commands:
        if command.get("targetId") == task_id:
            command["operation"] = "UPDATE"
            command["after"] = {
                "title": task_keeps[0]["before"]["title"],
                "stageRef": task_keeps[0]["before"]["stageRef"],
                "parentTaskRef": None,
                "status": "TODO",
                "dueDate": task_keeps[0]["before"]["dueDate"],
                "priority": task_keeps[0]["before"]["priority"],
                "plannedMinutes": task_keeps[0]["before"]["plannedMinutes"],
                "completionCriteria": task_keeps[0]["before"]["completionCriteria"],
            }
    response = client.put(
        f"/api/v1/proposals/{adjustment_proposal['proposalId']}",
        json={"proposalRevision": 1, "commands": commands},
        headers=_headers(client),
    )
    assert response.status_code == 422, response.text
    codes = [item["code"] for item in response.json()["error"]["details"]["violations"]]
    assert "COMPLETED_TASK_MUST_KEEP" in codes


def test_reject_is_terminal(
    app_client: tuple[TestClient, list[str]],
) -> None:
    client, emails = app_client
    _register(client, emails)
    goal = _create_goal(client)
    attempt = _attempt(client, goal["goalId"]).json()
    proposal = _proposal(client, attempt)

    rejected = client.post(
        f"/api/v1/proposals/{proposal['proposalId']}/reject",
        json={"proposalRevision": 1, "reason": "Not what I wanted."},
        headers=_headers(client),
    )
    assert rejected.status_code == 200, rejected.text
    assert rejected.json()["status"] == "REJECTED"

    again = client.post(
        f"/api/v1/proposals/{proposal['proposalId']}/reject",
        json={"proposalRevision": 1},
        headers=_headers(client),
    )
    assert again.status_code == 409
    assert again.json()["error"]["code"] == "PROPOSAL_NOT_PENDING"


def test_terminal_proposal_guards(
    app_client: tuple[TestClient, list[str]],
) -> None:
    """Rejected and applied proposals are terminal: no edit and no confirm again."""

    client, emails = app_client
    _register(client, emails)

    goal = _create_goal(client)
    attempt = _attempt(client, goal["goalId"]).json()
    proposal = _proposal(client, attempt)

    rejected = client.post(
        f"/api/v1/proposals/{proposal['proposalId']}/reject",
        json={"proposalRevision": proposal["proposalRevision"], "reason": "Try another plan."},
        headers=_headers(client),
    )
    assert rejected.status_code == 200, rejected.text
    assert rejected.json()["status"] == "REJECTED"

    read_after_reject = _proposal(client, attempt)
    assert read_after_reject["status"] == "REJECTED"
    assert read_after_reject["confirmation"] is None

    edit_rejected = client.put(
        f"/api/v1/proposals/{proposal['proposalId']}",
        json={
            "proposalRevision": proposal["proposalRevision"],
            "commands": _commands(proposal),
        },
        headers=_headers(client),
    )
    assert edit_rejected.status_code == 409, edit_rejected.text
    assert edit_rejected.json()["error"]["code"] == "PROPOSAL_NOT_PENDING"

    confirm_rejected = client.post(
        f"/api/v1/proposals/{proposal['proposalId']}/confirm",
        json={
            "proposalRevision": proposal["proposalRevision"],
            "sourceVersion": proposal["sourceVersion"],
            "summary": proposal["summary"],
            "commands": _commands(proposal),
        },
        headers={**_headers(client), "Idempotency-Key": str(uuid.uuid4())},
    )
    assert confirm_rejected.status_code == 409, confirm_rejected.text
    assert confirm_rejected.json()["error"]["code"] == "PROPOSAL_NOT_PENDING"

    second_goal = _create_goal(client)
    second_attempt = _attempt(client, second_goal["goalId"]).json()
    applied = _proposal(client, second_attempt)
    confirmed = client.post(
        f"/api/v1/proposals/{applied['proposalId']}/confirm",
        json={
            "proposalRevision": applied["proposalRevision"],
            "sourceVersion": applied["sourceVersion"],
            "summary": applied["summary"],
            "commands": _commands(applied),
        },
        headers={**_headers(client), "Idempotency-Key": str(uuid.uuid4())},
    )
    assert confirmed.status_code == 200, confirmed.text
    assert confirmed.json()["status"] == "APPLIED"

    read_after_apply = _proposal(client, second_attempt)
    assert read_after_apply["status"] == "APPLIED"
    assert read_after_apply["confirmation"]["status"] == "APPLIED"

    edit_applied = client.put(
        f"/api/v1/proposals/{applied['proposalId']}",
        json={
            "proposalRevision": applied["proposalRevision"],
            "commands": _commands(applied),
        },
        headers=_headers(client),
    )
    assert edit_applied.status_code == 409, edit_applied.text
    assert edit_applied.json()["error"]["code"] == "PROPOSAL_NOT_PENDING"

    reject_applied = client.post(
        f"/api/v1/proposals/{applied['proposalId']}/reject",
        json={"proposalRevision": applied["proposalRevision"]},
        headers=_headers(client),
    )
    assert reject_applied.status_code == 409, reject_applied.text
    assert reject_applied.json()["error"]["code"] == "PROPOSAL_NOT_PENDING"


def _seed_running_attempt(
    client: TestClient,
    goal_id: str,
    *,
    lease_seconds: int = 30,
    deadline_seconds: int = 120,
    cancel_requested: bool = False,
) -> str:
    """Insert a RUNNING attempt as a crashed generator would leave it behind."""

    factory = client.app.state.session_factory
    request_id = str(uuid.uuid4())
    with session_scope(factory) as session:
        goal = session.execute(
            select(Goal).where(Goal.public_id == goal_id)
        ).scalar_one()
        now = datetime.now(UTC)
        session.add(
            PlanningAttempt(
                user_id=goal.user_id,
                goal_id=goal.id,
                client_request_id=request_id,
                request_fingerprint="seeded",
                mode="INITIAL",
                status="RUNNING",
                source_version=goal.revision,
                started_at=now - timedelta(seconds=60),
                deadline_at=now + timedelta(seconds=deadline_seconds),
                executor_owner=str(uuid.uuid4()),
                executor_epoch=1,
                lease_expires_at=now + timedelta(seconds=lease_seconds),
                cancel_requested_at=now if cancel_requested else None,
            )
        )
        session.commit()
    return request_id


def _find_attempt(client: TestClient, goal_id: str, request_id: str) -> dict:
    response = client.get(
        f"/api/v1/goals/{goal_id}/planning-attempts",
        params={"clientRequestId": request_id},
        headers=_headers(client),
    )
    assert response.status_code == 200, response.text
    return response.json()


def test_cancel_converges_running_attempt_to_cancelled(
    app_client: tuple[TestClient, list[str]],
) -> None:
    client, emails = app_client
    _register(client, emails)
    goal = _create_goal(client)
    request_id = _seed_running_attempt(client, goal["goalId"])

    attempt = _find_attempt(client, goal["goalId"], request_id)
    cancelled = client.post(
        f"/api/v1/goals/{goal['goalId']}/planning-attempts/{attempt['attemptId']}/cancel",
        headers=_headers(client),
    )
    assert cancelled.status_code == 202, cancelled.text
    body = cancelled.json()
    assert body["status"] == "CANCELLED"
    assert body["proposalId"] is None
    assert body["finishedAt"] is not None


def test_expired_lease_is_taken_over_as_interrupted(
    app_client: tuple[TestClient, list[str]],
) -> None:
    client, emails = app_client
    _register(client, emails)
    goal = _create_goal(client)
    request_id = _seed_running_attempt(client, goal["goalId"], lease_seconds=-5)

    body = _find_attempt(client, goal["goalId"], request_id)
    assert body["status"] == "FAILED"
    assert body["failure"]["code"] == "INTERRUPTED"
    assert body["proposalId"] is None


def test_past_deadline_converges_to_timed_out(
    app_client: tuple[TestClient, list[str]],
) -> None:
    client, emails = app_client
    _register(client, emails)
    goal = _create_goal(client)
    request_id = _seed_running_attempt(client, goal["goalId"], deadline_seconds=-5)

    body = _find_attempt(client, goal["goalId"], request_id)
    assert body["status"] == "TIMED_OUT"
    assert body["failure"] is None
    assert body["proposalId"] is None
