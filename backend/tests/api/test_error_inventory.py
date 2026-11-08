"""Negative and fault-path inventory beyond the main security suite.

Each test targets one emitted error code that the existing suites do not reach
at the route level, plus the remaining cross-account reads on the planning
surface. The two generator failures are deterministic fault injection at the
planner boundary; the database, route and persistence layers stay real.
"""

from __future__ import annotations

import uuid
from datetime import UTC, datetime, timedelta

from _support import (  # noqa: F401 - real_db_client registers the app_client fixture
    cleanup_accounts,
    create_goal,
    error_code,
    headers,
    real_db_client,
    register,
    require_database,
)
from fastapi.testclient import TestClient

from app.api.routes import planning
from app.core.config import Settings
from app.core.errors import ApiError
from app.main import create_app


def test_planning_attempt_reads_and_goal_update_are_isolated(app_client: tuple) -> None:
    client, emails = app_client
    register(client, emails, prefix="iso-a")
    goal = create_goal(client, "A 的隔离目标")
    goal_id = goal["goalId"]
    request_id = str(uuid.uuid4())
    attempt = client.post(
        f"/api/v1/goals/{goal_id}/planning-attempts",
        json={"clientRequestId": request_id, "mode": "INITIAL"},
        headers=headers(client),
    )
    assert attempt.status_code == 201, attempt.text
    attempt_id = attempt.json()["attemptId"]
    assert attempt.json()["status"] == "PENDING_REVIEW"

    client.post("/api/v1/auth/logout", headers=headers(client))
    register(client, emails, prefix="iso-b")

    cases = [
        ("get", f"/api/v1/goals/{goal_id}/planning-attempts?clientRequestId={request_id}"),
        ("get", f"/api/v1/goals/{goal_id}/planning-attempts/{attempt_id}"),
        ("post", f"/api/v1/goals/{goal_id}/planning-attempts/{attempt_id}/cancel"),
        ("patch", f"/api/v1/goals/{goal_id}"),
    ]
    for method, url in cases:
        kwargs: dict[str, object] = {
            "headers": {**headers(client), "Idempotency-Key": str(uuid.uuid4())}
        }
        if method == "patch":
            kwargs["json"] = {"sourceVersion": "sv-1", "title": "Intrusion title"}
        response = getattr(client, method)(url, **kwargs)
        assert response.status_code == 404, response.text
        assert error_code(response) == "RESOURCE_NOT_FOUND", response.text

    listed = client.get("/api/v1/goals", headers=headers(client))
    assert listed.status_code == 200, listed.text
    assert goal_id not in {item["goalId"] for item in listed.json()}
    own = create_goal(client, "B 自己的目标")
    assert own["goalId"] in {
        item["goalId"] for item in client.get("/api/v1/goals", headers=headers(client)).json()
    }


def test_generation_timeout_returns_504(monkeypatch) -> None:
    require_database()
    settings = Settings.from_env().model_copy(update={"planning_deadline_seconds": 1})
    app = create_app(settings)
    emails: list[str] = []
    real_generate = planning.generate_plan

    class _ControlledClock:
        """Route-visible wall clock that only this test moves.

        The old version slept 1.3s against a 1s deadline and relied on the real
        clock advancing. When the host clock stepped backwards during that
        sleep, the attempt looked younger than its deadline and the route
        answered 201 instead of 504.
        """

        current = datetime(2026, 1, 1, 12, 0, 0, tzinfo=UTC)

        @classmethod
        def now(cls, tz=None):
            if tz is None:
                return cls.current.replace(tzinfo=None)
            return cls.current.astimezone(tz)

    def overrun_generate(*args, **kwargs):
        # Pass the deadline without waiting: the timeout is a comparison, not a
        # measurement of real elapsed time.
        _ControlledClock.current += timedelta(seconds=settings.planning_deadline_seconds + 1)
        return real_generate(*args, **kwargs)

    monkeypatch.setattr(planning, "datetime", _ControlledClock)
    monkeypatch.setattr(planning, "generate_plan", overrun_generate)
    try:
        with TestClient(app) as client:
            register(client, emails, prefix="timeout")
            goal = create_goal(client, "超时目标")
            response = client.post(
                f"/api/v1/goals/{goal['goalId']}/planning-attempts",
                json={"clientRequestId": str(uuid.uuid4()), "mode": "INITIAL"},
                headers=headers(client),
            )
            assert response.status_code == 504, response.text
            assert error_code(response) == "GENERATION_TIMED_OUT", response.text
            detail = client.get(f"/api/v1/goals/{goal['goalId']}", headers=headers(client)).json()
            # A timed-out generation must not leave partial formal rows.
            assert detail["tasks"] == [] and detail["stages"] == []
    finally:
        cleanup_accounts(app, emails)


def test_planner_structural_failure_returns_502_and_marks_attempt_failed(
    app_client: tuple, monkeypatch
) -> None:
    client, emails = app_client
    register(client, emails, prefix="badplan")
    goal = create_goal(client, "结构非法目标")
    request_id = str(uuid.uuid4())

    def invalid_generate(*args, **kwargs):
        raise ApiError(422, "INVALID_PROPOSAL", "Planner produced an unusable plan.")

    monkeypatch.setattr(planning, "generate_plan", invalid_generate)
    response = client.post(
        f"/api/v1/goals/{goal['goalId']}/planning-attempts",
        json={"clientRequestId": request_id, "mode": "INITIAL"},
        headers=headers(client),
    )
    assert response.status_code == 502, response.text
    assert error_code(response) == "MODEL_OUTPUT_INVALID", response.text
    attempt_id = response.json()["error"]["details"]["attemptId"]
    attempt = client.get(
        f"/api/v1/goals/{goal['goalId']}/planning-attempts/{attempt_id}",
        headers=headers(client),
    )
    assert attempt.status_code == 200, attempt.text
    assert attempt.json()["status"] == "FAILED"
    assert attempt.json()["failure"]["code"] == "MODEL_OUTPUT_INVALID"
    assert attempt.json()["proposalId"] is None
    assert (
        client.get(f"/api/v1/goals/{goal['goalId']}", headers=headers(client)).json()["tasks"] == []
    )
    # Retrying with the same clientRequestId must not silently re-run the planner.
    retry = client.post(
        f"/api/v1/goals/{goal['goalId']}/planning-attempts",
        json={"clientRequestId": request_id, "mode": "INITIAL"},
        headers=headers(client),
    )
    assert retry.status_code == 200, retry.text
    assert retry.json()["status"] == "FAILED"
    assert retry.json()["proposalId"] is None
