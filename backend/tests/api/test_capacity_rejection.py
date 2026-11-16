"""Weekly-capacity rejection (Q1, D-2026-11-16-01) at the API surface.

Three behaviours, mirroring the decision record:

1. A proposal generated under a higher weeklyAvailableMinutes is rejected at
   confirm time after the user lowers the goal's weekly time — before any row
   is written (goal revision, task list and proposal status unchanged).
2. Keeping an *existing* overload is allowed: with the weekly time lowered, a
   plan that leaves the loaded weeks untouched and puts new work into weeks
   with headroom still confirms.
3. When even the deterministic fallback cannot fit the goal inside the weekly
   capacity before the deadline, generation fails outright (502) carrying the
   concrete over-capacity reason, and no proposal is persisted.
"""

from __future__ import annotations

import uuid
from datetime import date, timedelta
from typing import Any

from _support import (  # noqa: F401 - real_db_client registers the app_client fixture
    confirm,
    create_proposal,
    detail,
    headers,
    real_db_client,
    register,
)
from fastapi.testclient import TestClient


def _goal_body(title: str, *, weekly: int, due_in_days: int) -> dict[str, Any]:
    return {
        "title": title,
        "description": "Capacity rejection case.",
        "category": "learning",
        "priority": "NORMAL",
        "dueDate": (date.today() + timedelta(days=due_in_days)).isoformat(),
        "weeklyAvailableMinutes": weekly,
        "completionCriteria": "记录产出。",
    }


def _create_goal(
    client: TestClient, title: str, *, weekly: int, due_in_days: int
) -> dict[str, Any]:
    response = client.post(
        "/api/v1/goals",
        json=_goal_body(title, weekly=weekly, due_in_days=due_in_days),
        headers=headers(client),
    )
    assert response.status_code == 201, response.text
    return response.json()


def _patch_weekly(client: TestClient, goal_id: str, weekly: int) -> dict[str, Any]:
    current = detail(client, goal_id)
    response = client.patch(
        f"/api/v1/goals/{goal_id}",
        json={
            "sourceVersion": current["goal"]["sourceVersion"],
            "weeklyAvailableMinutes": weekly,
        },
        headers=headers(client),
    )
    assert response.status_code == 200, response.text
    return response.json()


def test_confirm_rejects_plan_after_weekly_time_lowered(
    app_client: tuple[TestClient, list[str]],
) -> None:
    """The stale-proposal guard fires first: lowering the weekly time bumps the
    revision, so confirming the old proposal returns 409 with nothing written.
    The regenerated proposal then schedules within the lowered capacity."""

    client, emails = app_client
    register(client, emails, prefix="cap-reject")
    goal = _create_goal(client, "容量拒绝目标", weekly=600, due_in_days=90)
    stale = create_proposal(client, goal["goalId"])

    _patch_weekly(client, goal["goalId"], 100)
    response = confirm(client, stale)
    assert response.status_code == 409, response.text
    body = response.json()["error"]
    assert body["code"] == "SOURCE_VERSION_CONFLICT", body
    # Nothing was written by the rejected confirm.
    after = detail(client, goal["goalId"])
    assert after["tasks"] == [], after
    stale_view = client.get(
        f"/api/v1/proposals/{stale['proposalId']}", headers=headers(client)
    )
    assert stale_view.status_code == 200, stale_view.text
    assert stale_view.json()["status"] == "PENDING_REVIEW", stale_view.text

    # The regenerated plan schedules within the lowered 100-minute capacity.
    fresh = create_proposal(client, goal["goalId"])
    applied = confirm(client, fresh)
    assert applied.status_code == 200, applied.text
    tasks = detail(client, goal["goalId"])["tasks"]
    assert len(tasks) == 3, tasks
    week_loads: dict[str, int] = {}
    for task in tasks:
        due = date.fromisoformat(task["dueDate"])
        week = (due - timedelta(days=due.weekday())).isoformat()
        week_loads[week] = week_loads.get(week, 0) + int(task["plannedMinutes"] or 0)
    assert week_loads
    assert all(load <= 100 for load in week_loads.values()), week_loads


def test_confirm_allows_keeping_existing_overload(
    app_client: tuple[TestClient, list[str]],
) -> None:
    client, emails = app_client
    register(client, emails, prefix="cap-keep")
    goal = _create_goal(client, "保留既有超载目标", weekly=600, due_in_days=42)
    first = create_proposal(client, goal["goalId"])
    applied = confirm(client, first)
    assert applied.status_code == 200, applied.text
    assert len(detail(client, goal["goalId"])["tasks"]) == 3

    # The user lowers the weekly time: the three confirmed weeks (200 minutes
    # each under the old 600) are now individually over the 100-minute cap.
    # An ADJUSTMENT plan that keeps them and places new work into weeks with
    # headroom must still confirm (exempt up to the current load).
    _patch_weekly(client, goal["goalId"], 100)
    adjustment = create_proposal(client, goal["goalId"], mode="ADJUSTMENT")
    adjusted = confirm(client, adjustment)
    assert adjusted.status_code == 200, adjusted.text
    tasks = detail(client, goal["goalId"])["tasks"]
    assert len(tasks) == 6, tasks


def test_generation_fails_when_even_fallback_cannot_fit(
    app_client: tuple[TestClient, list[str]],
) -> None:
    client, emails = app_client
    register(client, emails, prefix="cap-nofit")
    # 30 minutes/week with a deadline tomorrow: the deterministic planner
    # wants 15 minutes x 3, the third task cannot fit, and no week with
    # headroom exists before the deadline.
    goal = _create_goal(client, "物理放不下目标", weekly=30, due_in_days=1)

    attempt = client.post(
        f"/api/v1/goals/{goal['goalId']}/planning-attempts",
        json={"clientRequestId": str(uuid.uuid4()), "mode": "INITIAL"},
        headers=headers(client),
    )
    assert attempt.status_code == 502, attempt.text
    body = attempt.json()["error"]
    assert body["code"] == "MODEL_OUTPUT_INVALID", body
    assert "weeklyAvailableMinutes" in body["message"], body
    violations = (body["details"] or {}).get("violations") or []
    assert violations and "weeklyAvailableMinutes" in violations[0]["message"], body

    # The attempt is FAILED with no proposal, and no task was written.
    attempt_id = body["details"]["attemptId"]
    fetched = client.get(
        f"/api/v1/goals/{goal['goalId']}/planning-attempts/{attempt_id}",
        headers=headers(client),
    )
    assert fetched.status_code == 200, fetched.text
    assert fetched.json()["status"] == "FAILED", fetched.text
    assert fetched.json()["proposalId"] is None, fetched.text
    assert detail(client, goal["goalId"])["tasks"] == []
