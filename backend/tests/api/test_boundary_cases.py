"""Boundary cases on the real API and real PostgreSQL.

Covers cross-week scheduling, a very long goal horizon, calendar timezone
handling, an empty (unconfirmed) goal, and stats/calendar behaviour with many
tasks. Rows created here are removed in fixture teardown; nothing is reset or
dropped, and every response comes from the running application, not a mock.
"""

from __future__ import annotations

import os
import time
import uuid
from collections.abc import Iterator
from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, text

from app.core.config import Settings
from app.core.db import session_scope
from app.main import create_app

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
                    ids = [
                        row[0]
                        for row in session.execute(
                            text("SELECT id FROM users WHERE lower(email) = :email"),
                            {"email": email},
                        ).all()
                    ]
                    if not ids:
                        continue
                    session.execute(
                        text("DELETE FROM execution_logs WHERE user_id = ANY(:ids)"),
                        {"ids": ids},
                    )
                    session.execute(
                        text("DELETE FROM goal_audits WHERE user_id = ANY(:ids)"),
                        {"ids": ids},
                    )
                    session.execute(
                        text("DELETE FROM confirmation_executions WHERE user_id = ANY(:ids)"),
                        {"ids": ids},
                    )
                    session.execute(
                        text("DELETE FROM proposals WHERE user_id = ANY(:ids)"),
                        {"ids": ids},
                    )
                    session.execute(
                        text("DELETE FROM planning_attempts WHERE user_id = ANY(:ids)"),
                        {"ids": ids},
                    )
                    session.execute(
                        text("DELETE FROM tasks WHERE goal_id IN "
                             "(SELECT id FROM goals WHERE user_id = ANY(:ids))"),
                        {"ids": ids},
                    )
                    session.execute(
                        text("DELETE FROM stages WHERE goal_id IN "
                             "(SELECT id FROM goals WHERE user_id = ANY(:ids))"),
                        {"ids": ids},
                    )
                    session.execute(
                        text("DELETE FROM goals WHERE user_id = ANY(:ids)"),
                        {"ids": ids},
                    )
                    session.execute(
                        text("DELETE FROM users WHERE id = ANY(:ids)"), {"ids": ids}
                    )
                session.commit()


def _headers(client: TestClient) -> dict[str, str]:
    if client.cookies.get(CSRF_COOKIE) is None:
        assert client.get("/api/v1/auth/csrf").status_code == 204
    return {CSRF_HEADER: client.cookies.get(CSRF_COOKIE) or ""}


def _register(client: TestClient, emails: list[str]) -> None:
    email = f"boundary-{uuid.uuid4().hex}@example.com"
    emails.append(email)
    response = client.post(
        "/api/v1/auth/register",
        json={"email": email, "password": PASSWORD, "displayName": "Boundary"},
        headers=_headers(client),
    )
    assert response.status_code == 201, response.text


def _goal(client: TestClient, due: date | None, minutes: int | None = 600) -> dict:
    body = {
        "title": "Boundary goal",
        "description": "Boundary case.",
        "category": "learning",
        "priority": "NORMAL",
        "dueDate": due.isoformat() if due else None,
        "weeklyAvailableMinutes": minutes,
        "completionCriteria": "Explain it without notes.",
    }
    response = client.post("/api/v1/goals", json=body, headers=_headers(client))
    assert response.status_code == 201, response.text
    return response.json()


def _proposal(client: TestClient, goal_id: str) -> dict:
    attempt = client.post(
        f"/api/v1/goals/{goal_id}/planning-attempts",
        json={"clientRequestId": str(uuid.uuid4()), "mode": "INITIAL"},
        headers=_headers(client),
    )
    assert attempt.status_code in (200, 201), attempt.text
    proposal = client.get(
        f"/api/v1/proposals/{attempt.json()['proposalId']}", headers=_headers(client)
    )
    assert proposal.status_code == 200, proposal.text
    return proposal.json()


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


def _confirm(client: TestClient, proposal: dict) -> dict:
    response = client.post(
        f"/api/v1/proposals/{proposal['proposalId']}/confirm",
        json={
            "proposalRevision": proposal["proposalRevision"],
            "sourceVersion": proposal["sourceVersion"],
            "summary": proposal["summary"],
            "commands": _commands(proposal),
        },
        headers={**_headers(client), "Idempotency-Key": str(uuid.uuid4())},
    )
    assert response.status_code == 200, response.text
    return response.json()


def _calendar(client: TestClient, goal_id: str, timezone: str | None = None) -> dict:
    url = f"/api/v1/goals/{goal_id}/calendar"
    params = {"timezone": timezone} if timezone else None
    response = client.get(url, params=params, headers=_headers(client))
    assert response.status_code == 200, response.text
    return response.json()


def test_calendar_groups_tasks_across_weeks(app_client) -> None:
    client, emails = app_client
    _register(client, emails)
    goal = _goal(client, date.today() + timedelta(days=28), minutes=300)
    _confirm(client, _proposal(client, goal["goalId"]))

    calendar = _calendar(client, goal["goalId"])
    assert len(calendar["events"]) == 3
    assert calendar["unscheduledTaskCount"] == 0
    total_planned = sum(event["plannedMinutes"] for event in calendar["events"])

    assert len(calendar["weeks"]) >= 2, calendar["weeks"]
    for week in calendar["weeks"]:
        week_start = date.fromisoformat(week["weekStart"])
        week_end = date.fromisoformat(week["weekEnd"])
        assert week_start.weekday() == 0
        assert week_end == week_start + timedelta(days=6)
        assert week["capacityMinutes"] == 300
        assert week["loadRate"] == round(week["plannedMinutes"] / 300, 1)

    for event in calendar["events"]:
        due = date.fromisoformat(event["dueDate"])
        week_start = due - timedelta(days=due.weekday())
        assert any(week["weekStart"] == week_start.isoformat() for week in calendar["weeks"])

    assert sum(week["plannedMinutes"] for week in calendar["weeks"]) == total_planned


def test_long_horizon_goal_plan_stays_within_due_date(app_client) -> None:
    client, emails = app_client
    _register(client, emails)
    due = date.today() + timedelta(days=3650)
    goal = _goal(client, due)
    _confirm(client, _proposal(client, goal["goalId"]))

    detail = client.get(f"/api/v1/goals/{goal['goalId']}", headers=_headers(client))
    assert detail.status_code == 200, detail.text
    tasks = detail.json()["tasks"]
    assert len(tasks) == 3

    due_dates = [date.fromisoformat(task["dueDate"]) for task in tasks]
    assert due_dates == sorted(due_dates)
    assert all(date.today() <= value <= due for value in due_dates)
    assert due_dates[-1] > date.today() + timedelta(days=3000)

    calendar = _calendar(client, goal["goalId"])
    assert len(calendar["events"]) == 3
    assert calendar["unscheduledTaskCount"] == 0


def test_calendar_timezone_query_and_invalid_zone(app_client) -> None:
    client, emails = app_client
    _register(client, emails)
    goal = _goal(client, date.today() + timedelta(days=21))
    _confirm(client, _proposal(client, goal["goalId"]))

    kiritimati = _calendar(client, goal["goalId"], "Pacific/Kiritimati")
    assert kiritimati["timezone"] == "Pacific/Kiritimati"
    assert kiritimati["timezoneSource"] == "query"
    assert kiritimati["today"] == datetime.now(ZoneInfo("Pacific/Kiritimati")).date().isoformat()
    assert kiritimati["dueSoonDays"] >= 0

    pago = _calendar(client, goal["goalId"], "Pacific/Pago_Pago")
    assert pago["today"] == datetime.now(ZoneInfo("Pacific/Pago_Pago")).date().isoformat()
    assert pago["events"] == kiritimati["events"]

    for event in kiritimati["events"]:
        due = date.fromisoformat(event["dueDate"])
        today = date.fromisoformat(kiritimati["today"])
        assert event["isOverdue"] == (due < today and event["status"] != "COMPLETED")

    invalid = client.get(
        f"/api/v1/goals/{goal['goalId']}/calendar",
        params={"timezone": "Mars/Olympus_Mons"},
        headers=_headers(client),
    )
    assert invalid.status_code == 422, invalid.text
    assert invalid.json()["error"]["code"] == "INVALID_REQUEST"
    assert invalid.json()["error"]["details"]["violations"][0]["code"] == "INVALID_TIMEZONE"


def test_empty_goal_stats_and_calendar(app_client) -> None:
    client, emails = app_client
    _register(client, emails)
    goal = _goal(client, date.today() + timedelta(days=30))

    stats = client.get(f"/api/v1/goals/{goal['goalId']}/stats", headers=_headers(client))
    assert stats.status_code == 200, stats.text
    body = stats.json()
    assert body["totalTasks"] == 0
    assert body["completedTasks"] == 0
    assert body["completionRate"] is None
    assert body["plannedMinutes"] == 0
    assert body["actualMinutes"] == 0
    assert body["plannedActualDifference"] is None
    assert body["overdueTasks"] == 0
    assert body["statusCounts"] == {
        "TODO": 0,
        "IN_PROGRESS": 0,
        "BLOCKED": 0,
        "COMPLETED": 0,
    }

    calendar = _calendar(client, goal["goalId"])
    assert calendar["events"] == []
    assert calendar["weeks"] == []
    assert calendar["unscheduledTaskCount"] == 0

    detail = client.get(f"/api/v1/goals/{goal['goalId']}", headers=_headers(client))
    assert detail.status_code == 200
    assert detail.json()["stages"] == []
    assert detail.json()["tasks"] == []


def test_many_tasks_stats_and_calendar(app_client) -> None:
    client, emails = app_client
    _register(client, emails)
    goal = _goal(client, date.today() + timedelta(days=365), minutes=300)
    confirmations = 21

    for _ in range(confirmations):
        _confirm(client, _proposal(client, goal["goalId"]))

    detail = client.get(f"/api/v1/goals/{goal['goalId']}", headers=_headers(client))
    assert detail.status_code == 200, detail.text
    tasks = detail.json()["tasks"]
    assert len(tasks) == confirmations * 3
    assert all(task["status"] == "TODO" for task in tasks)
    assert all(task["dueDate"] is not None for task in tasks)

    started = time.perf_counter()
    stats = client.get(f"/api/v1/goals/{goal['goalId']}/stats", headers=_headers(client))
    stats_ms = (time.perf_counter() - started) * 1000
    assert stats.status_code == 200, stats.text
    body = stats.json()
    assert body["totalTasks"] == confirmations * 3
    assert body["completionRate"] == 0
    assert body["statusCounts"]["TODO"] == confirmations * 3
    assert body["plannedMinutes"] == sum(task["plannedMinutes"] for task in tasks)
    assert body["overdueTasks"] == 0

    started = time.perf_counter()
    calendar = _calendar(client, goal["goalId"])
    calendar_ms = (time.perf_counter() - started) * 1000
    assert len(calendar["events"]) == confirmations * 3
    assert calendar["unscheduledTaskCount"] == 0
    assert sum(week["plannedMinutes"] for week in calendar["weeks"]) == body["plannedMinutes"]

    # Degradation guard: with this many tasks the projections must still answer
    # in the same order of magnitude (local dev bound, not a production SLO).
    assert stats_ms < 1000, f"stats took {stats_ms:.1f}ms"
    assert calendar_ms < 1000, f"calendar took {calendar_ms:.1f}ms"
    print(
        f"\nmanyTasks tasks={len(tasks)} statsMs={stats_ms:.2f} calendarMs={calendar_ms:.2f}"
    )
def test_scale_315_tasks_stats_and_calendar(app_client) -> None:
    """315 tasks in one goal: correctness plus repeated local timings."""

    client, emails = app_client
    _register(client, emails)
    # No weekly capacity: this case measures stats/calendar at 315 tasks, not
    # capacity placement. Since D-2026-11-16-01 a 300-minute cap would make the
    # deterministic planner refuse (315 x 100 minutes cannot fit in 52 x 300),
    # so the goal is created without one — U-12/Q1 are simply not applicable.
    goal = _goal(client, date.today() + timedelta(days=365), minutes=None)
    confirmations = 105

    for _ in range(confirmations):
        _confirm(client, _proposal(client, goal["goalId"]))

    detail = client.get(f"/api/v1/goals/{goal['goalId']}", headers=_headers(client))
    assert detail.status_code == 200, detail.text
    tasks = detail.json()["tasks"]
    assert len(tasks) == confirmations * 3 == 315
    assert all(task["status"] == "TODO" for task in tasks)

    stats_samples: list[float] = []
    calendar_samples: list[float] = []
    body: dict | None = None
    for _ in range(5):
        started = time.perf_counter()
        stats = client.get(f"/api/v1/goals/{goal['goalId']}/stats", headers=_headers(client))
        stats_samples.append((time.perf_counter() - started) * 1000)
        assert stats.status_code == 200, stats.text
        body = stats.json()

        started = time.perf_counter()
        calendar = _calendar(client, goal["goalId"])
        calendar_samples.append((time.perf_counter() - started) * 1000)

    assert body is not None
    assert body["totalTasks"] == 315
    assert body["completedTasks"] == 0
    assert body["completionRate"] == 0
    assert body["statusCounts"]["TODO"] == 315
    assert body["plannedMinutes"] == sum(task["plannedMinutes"] for task in tasks)
    assert body["overdueTasks"] == 0

    assert len(calendar["events"]) == 315
    assert calendar["unscheduledTaskCount"] == 0
    assert sum(week["plannedMinutes"] for week in calendar["weeks"]) == body["plannedMinutes"]

    stats_sorted = sorted(stats_samples)
    calendar_sorted = sorted(calendar_samples)
    assert stats_sorted[-1] < 1000, f"stats max {stats_sorted[-1]:.1f}ms"
    assert calendar_sorted[-1] < 1000, f"calendar max {calendar_sorted[-1]:.1f}ms"
    print(
        "\nscale315 "
        f"tasks={len(tasks)} statsMs[min/med/max]="
        f"{stats_sorted[0]:.2f}/{stats_sorted[2]:.2f}/{stats_sorted[-1]:.2f} "
        f"calendarMs[min/med/max]="
        f"{calendar_sorted[0]:.2f}/{calendar_sorted[2]:.2f}/{calendar_sorted[-1]:.2f}"
    )
