"""Hard calendar boundaries: DST switch days, leap day and the year boundary.

All requests go through the real FastAPI app and the real PostgreSQL database.
Due dates are set by editing the planner proposal through the public API, then
confirming it; no ORM shortcut is used. Rows created here are removed in the
fixture teardown.
"""

from __future__ import annotations

import os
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
    email = f"hard-{uuid.uuid4().hex}@example.com"
    emails.append(email)
    assert (
        client.post(
            "/api/v1/auth/register",
            json={"email": email, "password": PASSWORD, "displayName": "Ada"},
            headers=_headers(client),
        ).status_code
        == 201
    )


def _create_goal(client: TestClient, due_date: str) -> dict:
    response = client.post(
        "/api/v1/goals",
        json={
            "title": "Calendar boundary",
            "description": "Hard boundary check.",
            "category": "learning",
            "priority": "NORMAL",
            "dueDate": due_date,
            "weeklyAvailableMinutes": 300,
            "completionCriteria": "Finite steps.",
        },
        headers=_headers(client),
    )
    assert response.status_code == 201, response.text
    return response.json()


def _proposal(client: TestClient, goal_id: str) -> dict:
    attempt = client.post(
        f"/api/v1/goals/{goal_id}/planning-attempts",
        json={"clientRequestId": str(uuid.uuid4()), "mode": "INITIAL"},
        headers=_headers(client),
    )
    assert attempt.status_code == 201, attempt.text
    response = client.get(
        f"/api/v1/proposals/{attempt.json()['proposalId']}", headers=_headers(client)
    )
    assert response.status_code == 200, response.text
    return response.json()


def _commands(proposal: dict) -> list[dict]:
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
        else:
            commands.append(
                {
                    "operation": diff["operation"],
                    "entityType": diff["entityType"],
                    "targetId": diff["targetId"],
                    "reason": diff["reason"],
                }
            )
    return commands


def _apply_dates(
    client: TestClient, proposal: dict, due_dates: list[str], minutes: list[int]
) -> dict:
    """Rewrite every planned task's due date and minutes, then confirm."""

    commands = _commands(proposal)
    tasks = [
        command
        for command in commands
        if command["operation"] == "CREATE" and command["entityType"] == "TASK"
    ]
    assert len(tasks) == len(due_dates), f"expected {len(due_dates)} planned tasks"
    for command, due_date, planned in zip(tasks, due_dates, minutes, strict=True):
        command["after"]["dueDate"] = due_date
        command["after"]["plannedMinutes"] = planned

    updated = client.put(
        f"/api/v1/proposals/{proposal['proposalId']}",
        json={
            "proposalRevision": proposal["proposalRevision"],
            "commands": commands,
            "summary": "Boundary due dates.",
        },
        headers=_headers(client),
    )
    assert updated.status_code == 200, updated.text
    proposal = updated.json()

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
    return confirmed.json()


def _calendar(client: TestClient, goal_id: str, timezone: str) -> dict:
    response = client.get(
        f"/api/v1/goals/{goal_id}/calendar?timezone={timezone}", headers=_headers(client)
    )
    assert response.status_code == 200, response.text
    return response.json()


def _assert_weeks(calendar: dict, expected: list[tuple[str, str, int, float | None]]) -> None:
    actual = [
        (
            week["weekStart"],
            week["weekEnd"],
            week["plannedMinutes"],
            week["loadRate"],
        )
        for week in calendar["weeks"]
    ]
    assert actual == expected, f"weeks mismatch: {actual}"


def test_spring_forward_day_week_attribution(
    app_client: tuple[TestClient, list[str]],
) -> None:
    """2026-03-08 is the America/New_York spring-forward day."""

    client, emails = app_client
    _register(client, emails)
    goal = _create_goal(client, "2026-12-31")
    proposal = _proposal(client, goal["goalId"])
    # Sat 03-07 and the DST Sunday 03-08 share one week; Mon 03-09 starts the next.
    _apply_dates(
        client,
        proposal,
        ["2026-03-07", "2026-03-08", "2026-03-09"],
        [60, 90, 120],
    )

    calendar = _calendar(client, goal["goalId"], "America/New_York")
    assert calendar["timezone"] == "America/New_York"
    assert calendar["today"] == datetime.now(ZoneInfo("America/New_York")).date().isoformat()
    _assert_weeks(
        calendar,
        [
            ("2026-03-02", "2026-03-08", 150, 0.5),
            ("2026-03-09", "2026-03-15", 120, 0.4),
        ],
    )
    assert [event["dueDate"] for event in calendar["events"]] == [
        "2026-03-07",
        "2026-03-08",
        "2026-03-09",
    ]
    assert all(event["isOverdue"] for event in calendar["events"])


def _expected_overdue_and_due_soon(
    event: dict, today: date, cutoff: date
) -> tuple[bool, bool]:
    """Mirror GET /calendar: overdue and due-soon are exclusive open-task windows.

    `isOverdue` is `dueDate < today` and the task is not COMPLETED.
    `isDueSoon` is `today <= dueDate <= today + dueSoonDays` and not COMPLETED.
    """

    due = date.fromisoformat(event["dueDate"])
    open_task = event["status"] != "COMPLETED"
    return open_task and due < today, open_task and today <= due <= cutoff


def test_fall_back_day_week_and_due_soon_window(
    app_client: tuple[TestClient, list[str]],
) -> None:
    """2026-11-01 is the fall-back day; due-soon follows today + dueSoonDays."""

    client, emails = app_client
    _register(client, emails)
    goal = _create_goal(client, "2026-12-31")
    proposal = _proposal(client, goal["goalId"])
    # DST Sunday 11-01 closes its week; Mon 11-02 and Sat 11-06 share the next.
    _apply_dates(
        client,
        proposal,
        ["2026-11-01", "2026-11-02", "2026-11-06"],
        [60, 90, 120],
    )

    calendar = _calendar(client, goal["goalId"], "America/New_York")
    assert calendar["today"] == datetime.now(ZoneInfo("America/New_York")).date().isoformat()
    _assert_weeks(
        calendar,
        [
            ("2026-10-26", "2026-11-01", 60, 0.2),
            ("2026-11-02", "2026-11-08", 210, 0.7),
        ],
    )
    today = date.fromisoformat(calendar["today"])
    assert calendar["dueSoonDays"] == 3
    cutoff = today + timedelta(days=calendar["dueSoonDays"])
    expected_due_soon: dict[str, bool] = {}
    for event in calendar["events"]:
        expected_overdue, expected_soon = _expected_overdue_and_due_soon(event, today, cutoff)
        assert event["isOverdue"] is expected_overdue
        assert event["isDueSoon"] is expected_soon
        assert not (expected_overdue and expected_soon)
        expected_due_soon[event["dueDate"]] = expected_soon
    due_soon = {event["dueDate"]: event["isDueSoon"] for event in calendar["events"]}
    assert due_soon == expected_due_soon
    assert set(due_soon) == {"2026-11-01", "2026-11-02", "2026-11-06"}


def test_leap_day_week_spanning_february_and_march(
    app_client: tuple[TestClient, list[str]],
) -> None:
    """2028-02-29 falls on a Tuesday; its week crosses into March."""

    client, emails = app_client
    _register(client, emails)
    goal = _create_goal(client, "2028-12-31")
    proposal = _proposal(client, goal["goalId"])
    _apply_dates(
        client,
        proposal,
        ["2028-02-28", "2028-02-29", "2028-03-01"],
        [60, 90, 120],
    )

    calendar = _calendar(client, goal["goalId"], "Asia/Shanghai")
    _assert_weeks(calendar, [("2028-02-28", "2028-03-05", 270, 0.9)])
    assert [event["dueDate"] for event in calendar["events"]] == [
        "2028-02-28",
        "2028-02-29",
        "2028-03-01",
    ]

    detail = client.get(f"/api/v1/goals/{goal['goalId']}", headers=_headers(client)).json()
    leap_task = next(
        task for task in detail["tasks"] if task["dueDate"] == "2028-02-29"
    )
    started = client.patch(
        f"/api/v1/tasks/{leap_task['taskId']}",
        json={"status": "IN_PROGRESS", "sourceVersion": detail["goal"]["sourceVersion"]},
        headers=_headers(client),
    )
    assert started.status_code == 200, started.text
    completed = client.patch(
        f"/api/v1/tasks/{leap_task['taskId']}",
        json={"status": "COMPLETED", "sourceVersion": started.json()["sourceVersion"]},
        headers=_headers(client),
    )
    assert completed.status_code == 200, completed.text

    # Week load counts unfinished tasks only; events still list the completed one.
    after = _calendar(client, goal["goalId"], "Asia/Shanghai")
    _assert_weeks(after, [("2028-02-28", "2028-03-05", 180, 0.6)])
    assert len(after["events"]) == 3
    assert all(event["isCompleted"] for event in after["events"] if event["dueDate"] == "2028-02-29")


def test_year_boundary_week_groups_december_and_january(
    app_client: tuple[TestClient, list[str]],
) -> None:
    """2026-12-31 (Thu) and 2027-01-01 (Fri) share the week starting 12-28."""

    client, emails = app_client
    _register(client, emails)
    goal = _create_goal(client, "2027-12-31")
    proposal = _proposal(client, goal["goalId"])
    _apply_dates(
        client,
        proposal,
        ["2026-12-31", "2027-01-01", "2027-01-04"],
        [60, 90, 120],
    )

    calendar = _calendar(client, goal["goalId"], "Asia/Shanghai")
    assert calendar["today"] == datetime.now(ZoneInfo("Asia/Shanghai")).date().isoformat()
    _assert_weeks(
        calendar,
        [
            ("2026-12-28", "2027-01-03", 150, 0.5),
            ("2027-01-04", "2027-01-10", 120, 0.4),
        ],
    )
    assert calendar["events"][0]["dueDate"] == "2026-12-31"
