"""Requirement-aligned guards for R5, R8, R10 and R12.

These tests pin the observable acceptance statements from
`docs/acceptance/acceptance-criteria.md` that the rest of the suite does not
cover as one scenario:

- R5: proposal generation trajectory (attempt -> editable draft -> reject ->
  regenerate -> confirm) with zero formal writes before confirmation, plus the
  read-only `planning-attempts/{id}/trace` contract (six ordered pipeline steps,
  no extra rows on replay/rejection, no source-version bump when read).
- R8: list, calendar and stats are projections of one persisted task set.
- R10: stats follow records, not placeholders, and every field agrees with the
  detail view.
- R12: a new auth session reads the latest persisted state and a stale session
  cannot overwrite it. There is no product-level `agent_sessions` table yet, so
  this only proves the contract that exists; the evidence index records that gap.

R3 field editing is already pinned by
`test_tasks_execution.py::test_task_field_edits_persist_and_are_audited`, and
the R10 page rendering by `frontend/src/pages/DashboardPage.test.tsx`; those are
referenced in the evidence index instead of duplicated here.
"""

from __future__ import annotations

import uuid
from datetime import date, timedelta

from _support import (  # noqa: F401 - real_db_client registers the app_client fixture
    PASSWORD,
    calendar,
    commands_from_diffs,
    confirm,
    create_goal,
    create_proposal,
    detail,
    error_code,
    headers,
    real_db_client,
    register,
    stats,
)
from fastapi.testclient import TestClient


def _patch(client, url: str, payload: dict):
    response = client.patch(url, json=payload, headers=headers(client))
    assert response.status_code == 200, response.text
    return response.json()


def _trace(client, goal_id: str, attempt_id: str) -> dict:
    response = client.get(
        f"/api/v1/goals/{goal_id}/planning-attempts/{attempt_id}/trace",
        headers=headers(client),
    )
    assert response.status_code == 200, response.text
    return response.json()


def _week_totals(tasks: list[dict]) -> dict[str, int]:
    totals: dict[str, int] = {}
    for task in tasks:
        if task["status"] == "COMPLETED" or task["dueDate"] is None:
            continue
        due = date.fromisoformat(task["dueDate"])
        start = (due - timedelta(days=due.weekday())).isoformat()
        totals[start] = totals.get(start, 0) + task["plannedMinutes"]
    return totals


def test_r5_proposal_trajectory_is_ordered_and_rejection_keeps_history(
    app_client: tuple,
) -> None:
    client, emails = app_client
    register(client, emails, prefix="r5-trajectory")
    goal = create_goal(client, "R5 生成轨迹")
    goal_id = goal["goalId"]
    request_id = str(uuid.uuid4())
    attempt = client.post(
        f"/api/v1/goals/{goal_id}/planning-attempts",
        json={"clientRequestId": request_id, "mode": "INITIAL"},
        headers=headers(client),
    )
    assert attempt.status_code == 201, attempt.text
    attempt_id = attempt.json()["attemptId"]
    proposal_id = attempt.json()["proposalId"]

    # R5 trace: the six pipeline steps are stored in order and the last step
    # points at the draft proposal. Reading the trace is observation only.
    first_trace = _trace(client, goal_id, attempt_id)
    assert first_trace["attemptId"] == attempt_id
    assert first_trace["provider"] == "mock" and first_trace["mock"] is True
    assert first_trace["fallbackReason"] is None
    steps = first_trace["steps"]
    assert [item["step"] for item in steps] == [
        "SNAPSHOT",
        "PROVIDER_SELECT",
        "PROVIDER_PLAN",
        "VALIDATE_COMMANDS",
        "EVALUATE_DIFFS",
        "PERSIST_PROPOSAL",
    ]
    assert [item["sequence"] for item in steps] == [1, 2, 3, 4, 5, 6]
    assert steps[0]["detail"] == {"stageCount": 0, "taskCount": 0, "revision": 1}
    assert steps[-1]["detail"]["proposalId"] == proposal_id
    assert all(item["durationMs"] >= 0 for item in steps)
    assert detail(client, goal_id)["goal"]["sourceVersion"] == "sv-1"

    # The attempt can be found again by the client request id and points at the
    # same draft proposal.
    found = client.get(
        f"/api/v1/goals/{goal_id}/planning-attempts?clientRequestId={request_id}",
        headers=headers(client),
    )
    assert found.status_code == 200, found.text
    assert found.json()["attemptId"] == attempt_id
    assert found.json()["status"] == "PENDING_REVIEW"
    assert found.json()["proposalId"] == proposal_id

    proposal = client.get(f"/api/v1/proposals/{proposal_id}", headers=headers(client))
    assert proposal.status_code == 200, proposal.text
    assert proposal.json()["proposalRevision"] == 1
    edited = client.put(
        f"/api/v1/proposals/{proposal_id}",
        json={
            "proposalRevision": 1,
            "summary": "人工审阅后的摘要",
            "commands": commands_from_diffs(proposal.json()),
        },
        headers={**headers(client), "Idempotency-Key": str(uuid.uuid4())},
    )
    assert edited.status_code == 200, edited.text
    assert edited.json()["proposalRevision"] == 2

    rejected = client.post(
        f"/api/v1/proposals/{proposal_id}/reject",
        json={"proposalRevision": 2, "reason": "优先级与本周可用时间不符"},
        headers={**headers(client), "Idempotency-Key": str(uuid.uuid4())},
    )
    assert rejected.status_code == 200, rejected.text
    assert rejected.json()["status"] == "REJECTED"
    assert rejected.json()["rejectionReason"] == "优先级与本周可用时间不符"
    assert rejected.json()["decidedAt"] is not None

    # A rejected proposal leaves formal rows and source version untouched.
    after_reject = detail(client, goal_id)
    assert after_reject["goal"]["sourceVersion"] == "sv-1"
    assert after_reject["tasks"] == [] and after_reject["stages"] == []
    assert (
        client.get(f"/api/v1/goals/{goal_id}/audits", headers=headers(client)).json()["items"] == []
    )

    history = client.get(f"/api/v1/goals/{goal_id}/proposals", headers=headers(client))
    assert history.status_code == 200, history.text
    assert [item["status"] for item in history.json()] == ["REJECTED"]

    # Rejection appends no trace rows and does not rewrite the recorded steps.
    rejected_trace = _trace(client, goal_id, attempt_id)
    assert rejected_trace["steps"] == first_trace["steps"]
    assert rejected_trace["finishedAt"] == first_trace["finishedAt"]

    second = create_proposal(client, goal_id, mode="ADJUSTMENT")
    confirmed = confirm(client, second)
    assert confirmed.status_code == 200, confirmed.text
    assert confirmed.json()["status"] == "APPLIED"

    # A new attempt owns its own trace; the rejected attempt keeps its history.
    second_trace = _trace(client, goal_id, second["attemptId"])
    assert [item["step"] for item in second_trace["steps"]] == [
        item["step"] for item in first_trace["steps"]
    ]
    assert second_trace["steps"][0]["detail"]["revision"] == 1
    assert second_trace["steps"][-1]["detail"]["proposalId"] == second["proposalId"]
    assert _trace(client, goal_id, attempt_id)["steps"] == first_trace["steps"]
    ordered = client.get(f"/api/v1/goals/{goal_id}/proposals", headers=headers(client)).json()
    assert [item["status"] for item in ordered] == ["APPLIED", "REJECTED"]
    assert [item["proposalId"] for item in ordered] == [second["proposalId"], proposal_id]
    audits = client.get(f"/api/v1/goals/{goal_id}/audits", headers=headers(client)).json()
    applied_ids = {item["proposalId"] for item in audits["items"] if item["proposalId"]}
    assert applied_ids == {second["proposalId"]}
    assert len(audits["items"]) == len(confirmed.json()["appliedEntities"])


def test_r8_list_calendar_stats_are_one_persisted_task_set(app_client: tuple) -> None:
    client, emails = app_client
    register(client, emails, prefix="r8-single-source")
    goal = create_goal(client, "R8 三视图同源")
    goal_id = goal["goalId"]
    assert confirm(client, create_proposal(client, goal_id)).status_code == 200
    initial = detail(client, goal_id)
    first, second, _ = initial["tasks"]

    started = _patch(
        client,
        f"/api/v1/tasks/{first['taskId']}",
        {"sourceVersion": "sv-2", "status": "IN_PROGRESS"},
    )
    assert started["sourceVersion"] == "sv-3"
    completed = _patch(
        client, f"/api/v1/tasks/{first['taskId']}", {"sourceVersion": "sv-3", "status": "COMPLETED"}
    )
    assert completed["sourceVersion"] == "sv-4"
    new_due = (date.today() + timedelta(days=12)).isoformat()
    rescheduled = _patch(
        client,
        f"/api/v1/tasks/{second['taskId']}",
        {
            "sourceVersion": "sv-4",
            "dueDate": new_due,
            "priority": "P2",
            "plannedMinutes": 45,
            "completionCriteria": "完成并复盘",
        },
    )
    assert rescheduled["sourceVersion"] == "sv-5"
    after = detail(client, goal_id)
    tasks = {task["taskId"]: task for task in after["tasks"]}
    assert tasks[first["taskId"]]["status"] == "COMPLETED"
    assert tasks[second["taskId"]]["dueDate"] == new_due
    assert tasks[second["taskId"]]["plannedMinutes"] == 45

    calendar_view = calendar(client, goal_id)
    events = {event["taskId"]: event for event in calendar_view["events"]}
    assert set(events) == set(tasks)
    assert events[first["taskId"]]["status"] == "COMPLETED"
    assert events[second["taskId"]]["dueDate"] == new_due
    assert events[second["taskId"]]["plannedMinutes"] == 45
    week_totals = {week["weekStart"]: week["plannedMinutes"] for week in calendar_view["weeks"]}
    assert week_totals == _week_totals(after["tasks"])

    current_stats = stats(client, goal_id)
    assert current_stats["sourceVersion"] == "sv-5"
    assert current_stats["plannedMinutes"] == sum(task["plannedMinutes"] for task in after["tasks"])
    assert current_stats["completedTasks"] == 1
    assert sum(current_stats["statusCounts"].values()) == current_stats["totalTasks"]

    # Completing the second task immediately moves it out of the week projection
    # and into the completion counters; there is no second copy to update.
    _patch(
        client,
        f"/api/v1/tasks/{second['taskId']}",
        {"sourceVersion": "sv-5", "status": "IN_PROGRESS"},
    )
    _patch(
        client,
        f"/api/v1/tasks/{second['taskId']}",
        {"sourceVersion": "sv-6", "status": "COMPLETED"},
    )
    refreshed = detail(client, goal_id)
    refreshed_calendar = calendar(client, goal_id)
    refreshed_stats = stats(client, goal_id)
    assert refreshed["goal"]["sourceVersion"] == "sv-7"
    assert refreshed_calendar["sourceVersion"] == "sv-7"
    assert refreshed_stats["sourceVersion"] == "sv-7"
    week_totals = {
        week["weekStart"]: week["plannedMinutes"] for week in refreshed_calendar["weeks"]
    }
    assert week_totals == _week_totals(refreshed["tasks"])
    assert refreshed_stats["completedTasks"] == 2
    assert sum(refreshed_stats["statusCounts"].values()) == refreshed_stats["totalTasks"]


def test_r10_stats_follow_records_including_overdue(app_client: tuple) -> None:
    client, emails = app_client
    register(client, emails, prefix="r10-stats")
    goal = create_goal(client, "R10 真实统计")
    goal_id = goal["goalId"]
    assert confirm(client, create_proposal(client, goal_id)).status_code == 200
    initial = detail(client, goal_id)
    first, second, _ = initial["tasks"]

    _patch(
        client,
        f"/api/v1/tasks/{first['taskId']}",
        {"sourceVersion": "sv-2", "dueDate": (date.today() - timedelta(days=1)).isoformat()},
    )
    _patch(
        client,
        f"/api/v1/tasks/{second['taskId']}",
        {"sourceVersion": "sv-3", "status": "IN_PROGRESS"},
    )
    _patch(
        client,
        f"/api/v1/tasks/{second['taskId']}",
        {"sourceVersion": "sv-4", "status": "COMPLETED"},
    )
    log = client.post(
        f"/api/v1/tasks/{second['taskId']}/execution-logs",
        json={"actualMinutes": 35, "content": "完成并记录"},
        headers={**headers(client), "Idempotency-Key": str(uuid.uuid4())},
    )
    assert log.status_code == 201, log.text

    stats_view = stats(client, goal_id)
    tasks = detail(client, goal_id)["tasks"]
    assert stats_view["totalTasks"] == 3
    assert stats_view["completedTasks"] == 1
    assert abs(stats_view["completionRate"] - 1 / 3) < 1e-12
    assert stats_view["overdueTasks"] == 1
    assert stats_view["statusCounts"] == {
        "TODO": 2,
        "IN_PROGRESS": 0,
        "BLOCKED": 0,
        "COMPLETED": 1,
    }
    assert stats_view["plannedMinutes"] == sum(task["plannedMinutes"] for task in tasks)
    assert stats_view["actualMinutes"] == 35
    assert stats_view["plannedActualDifference"] == 35 - second["plannedMinutes"]
    assert sum(stats_view["statusCounts"].values()) == stats_view["totalTasks"]
    assert stats_view["sourceVersion"] == detail(client, goal_id)["goal"]["sourceVersion"]


def test_r12_new_auth_session_reads_latest_and_stale_session_cannot_overwrite(
    app_client: tuple,
) -> None:
    client, emails = app_client
    email = register(client, emails, prefix="r12-session")
    goal = create_goal(client, "R12 跨会话续接")
    goal_id = goal["goalId"]
    assert confirm(client, create_proposal(client, goal_id)).status_code == 200
    first_state = detail(client, goal_id)
    assert first_state["goal"]["sourceVersion"] == "sv-2"

    with TestClient(client.app) as second:
        assert second.get("/api/v1/auth/csrf").status_code == 204
        login = second.post(
            "/api/v1/auth/login",
            json={"email": email, "password": PASSWORD},
            headers=headers(second),
        )
        assert login.status_code == 200, login.text

        # Login rotates the single active session: the old cookie is revoked,
        # so a stale session cannot even reach the write path.
        revoked = client.get("/api/v1/auth/me")
        assert revoked.status_code == 401, revoked.text

        resumed = second.get(f"/api/v1/goals/{goal_id}", headers=headers(second))
        assert resumed.status_code == 200, resumed.text
        assert resumed.json()["goal"]["sourceVersion"] == "sv-2"
        assert {task["taskId"] for task in resumed.json()["tasks"]} == {
            task["taskId"] for task in first_state["tasks"]
        }

        # A stale version carried over from the earlier state cannot overwrite
        # the current formal state, even in a live session.
        stale = second.patch(
            f"/api/v1/goals/{goal_id}",
            json={"sourceVersion": "sv-1", "title": "旧状态覆盖"},
            headers=headers(second),
        )
        assert stale.status_code == 409, stale.text
        assert error_code(stale) == "SOURCE_VERSION_CONFLICT"

        advanced = second.patch(
            f"/api/v1/goals/{goal_id}",
            json={"sourceVersion": "sv-2", "title": "新会话续接后的标题"},
            headers=headers(second),
        )
        assert advanced.status_code == 200, advanced.text
        assert advanced.json()["sourceVersion"] == "sv-3"

        latest = second.get(f"/api/v1/goals/{goal_id}", headers=headers(second))
        assert latest.status_code == 200, latest.text
        assert latest.json()["goal"]["title"] == "新会话续接后的标题"
        assert latest.json()["goal"]["sourceVersion"] == "sv-3"

        client.post("/api/v1/auth/logout", headers=headers(client))
        second.post("/api/v1/auth/logout", headers=headers(second))
        assert second.get("/api/v1/auth/me").status_code == 401
