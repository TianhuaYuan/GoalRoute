"""U-12 same-source coverage gaps (2026-11-20).

The U-12 formula spec (docs/decisions/2026-11-03-u-parameters-finalization.md §3)
defines five metrics. Existing suite covers completionRate, plannedActualDifference,
overdueTasks and statusCounts well. Two boundary relationships were not asserted:

  1. weekly load with capacity == 0 and confirmed tasks present: loadRate must be
     null ("未设置"), NOT 0.0 -- schema allows it and the route implements it, but
     no test exercised capacity 0 WITH tasks (only empty goal / capacity 600).
  2. stats.plannedMinutes (all confirmed tasks) vs calendar.weeks sum
     (UNCOMPLETED tasks only) must stay same-source: after completing one task,
     stats total is unchanged while calendar week total drops by that task.

Real-database only; rows cleaned up by the real_db_client fixture.
"""

from __future__ import annotations

import uuid
from datetime import date, timedelta

import pytest
from fastapi.testclient import TestClient

from _support import (  # noqa: F401 - real_db_client registers the app_client fixture
    calendar,
    confirm,
    create_proposal,
    headers,
    real_db_client,
    register,
    stats,
)


def _goal(client: TestClient, weekly_minutes: int, emails: list[str]) -> dict:
    register(client, emails, prefix="u12gap")
    body = {
        "title": "U12 same-source",
        "description": "Local development goal.",
        "category": "learning",
        "priority": "NORMAL",
        "dueDate": (date.today() + timedelta(days=21)).isoformat(),
        "weeklyAvailableMinutes": weekly_minutes,
        "completionCriteria": "Consistent across views.",
    }
    response = client.post("/api/v1/goals", json=body, headers=headers(client))
    assert response.status_code == 201, response.text
    return response.json()


def _confirmed(client: TestClient, goal: dict) -> None:
    proposal = create_proposal(client, goal["goalId"])
    response = confirm(client, proposal)
    assert response.status_code == 200, response.text


def test_weekly_load_rate_is_null_when_capacity_zero_with_tasks(
    app_client: tuple[TestClient, list[str]],
) -> None:
    """capacity 0 + confirmed tasks => loadRate null, never 0.0 (U-12 未设置)."""
    client, emails = app_client
    goal = _goal(client, 0, emails)
    _confirmed(client, goal)

    cal = calendar(client, goal["goalId"])
    assert cal["events"], "confirmed tasks must be scheduled"
    assert cal["weeks"], "weeks must exist when uncompleted tasks have due dates"
    for week in cal["weeks"]:
        assert week["capacityMinutes"] == 0
        assert week["loadRate"] is None, week
        assert week["plannedMinutes"] > 0, "planned minutes are still counted"


def test_stats_and_calendar_weeks_are_same_source_after_completion(
    app_client: tuple[TestClient, list[str]],
) -> None:
    """stats counts ALL confirmed tasks; calendar weeks count UNCOMPLETED only."""
    client, emails = app_client
    goal = _goal(client, 600, emails)
    _confirmed(client, goal)

    before_stats = stats(client, goal["goalId"])
    before_cal = calendar(client, goal["goalId"])
    week_sum = sum(w["plannedMinutes"] for w in before_cal["weeks"])
    assert before_stats["plannedMinutes"] == week_sum, (
        before_stats["plannedMinutes"], week_sum
    )

    # complete one task with a due date
    event = next(e for e in before_cal["events"] if not e["isCompleted"])
    # transition matrix requires TODO -> IN_PROGRESS -> COMPLETED
    started = client.patch(
        f"/api/v1/tasks/{event['taskId']}",
        json={"status": "IN_PROGRESS", "sourceVersion": "sv-2"},
        headers=headers(client),
    )
    assert started.status_code == 200, started.text
    response = client.patch(
        f"/api/v1/tasks/{event['taskId']}",
        json={"status": "COMPLETED", "sourceVersion": started.json()["sourceVersion"]},
        headers=headers(client),
    )
    assert response.status_code == 200, response.text

    after_stats = stats(client, goal["goalId"])
    after_cal = calendar(client, goal["goalId"])
    week_sum_after = sum(w["plannedMinutes"] for w in after_cal["weeks"])

    # stats still counts the completed task's planned minutes
    assert after_stats["plannedMinutes"] == before_stats["plannedMinutes"]
    # calendar weekly load excludes completed tasks
    assert week_sum_after == week_sum - event["plannedMinutes"]
    assert after_stats["statusCounts"]["COMPLETED"] == 1
