"""Negative and fault-path inventory beyond the main security suite.

Each test targets one emitted error code that the existing suites do not reach
at the route level, plus the remaining cross-account reads on the planning
surface. The two generator failures are deterministic fault injection at the
planner boundary; the database, route and persistence layers stay real.
"""

from __future__ import annotations

import logging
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


class _ControlledClock:
    """Wall clock the planning route reads; only tests move it.

    Replacing the module-level ``datetime`` keeps the deadline comparison real
    while removing any dependence on how fast the host clock actually runs.
    """

    current = datetime(2026, 1, 1, 12, 0, 0, tzinfo=UTC)

    @classmethod
    def now(cls, tz=None):
        if tz is None:
            return cls.current.replace(tzinfo=None)
        return cls.current.astimezone(tz)

    @classmethod
    def reset(cls) -> None:
        cls.current = datetime(2026, 1, 1, 12, 0, 0, tzinfo=UTC)


class _ControlledTime:
    """Stands in for the ``time`` module inside the planning route."""

    def __init__(self) -> None:
        self.elapsed = 0.0

    def monotonic(self) -> float:
        return self.elapsed

    def perf_counter(self) -> float:
        return self.elapsed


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
    _ControlledClock.reset()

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


def test_generation_timeout_returns_504_when_wall_clock_regresses(monkeypatch, caplog) -> None:
    """P-2026-11-08-01: monotonic time decides the timeout, not the wall clock."""

    require_database()
    settings = Settings.from_env().model_copy(update={"planning_deadline_seconds": 1})
    app = create_app(settings)
    emails: list[str] = []
    real_generate = planning.generate_plan
    _ControlledClock.reset()
    fake_time = _ControlledTime()

    def regressing_generate(*args, **kwargs):
        # The host clock steps back 5s while monotonic time passes the deadline.
        _ControlledClock.current -= timedelta(seconds=5)
        fake_time.elapsed = settings.planning_deadline_seconds + 1
        return real_generate(*args, **kwargs)

    monkeypatch.setattr(planning, "datetime", _ControlledClock)
    monkeypatch.setattr(planning, "time", fake_time)
    monkeypatch.setattr(planning, "generate_plan", regressing_generate)
    try:
        with TestClient(app) as client:
            register(client, emails, prefix="clockback")
            goal = create_goal(client, "时钟回退目标")
            with caplog.at_level(logging.WARNING, logger=planning.__name__):
                response = client.post(
                    f"/api/v1/goals/{goal['goalId']}/planning-attempts",
                    json={"clientRequestId": str(uuid.uuid4()), "mode": "INITIAL"},
                    headers=headers(client),
                )
            assert response.status_code == 504, response.text
            assert error_code(response) == "GENERATION_TIMED_OUT", response.text
            warnings = [
                record.getMessage()
                for record in caplog.records
                if record.name == planning.__name__ and record.levelno == logging.WARNING
            ]
            assert any(
                "wall clock regressed by 5000 ms" in message
                and "startedAt=2026-01-01T12:00:00+00:00" in message
                and "now=2026-01-01T11:59:55+00:00" in message
                for message in warnings
            ), warnings
            detail = client.get(f"/api/v1/goals/{goal['goalId']}", headers=headers(client)).json()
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
