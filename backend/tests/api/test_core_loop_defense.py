"""Core-loop defence: create -> plan -> diff -> confirm -> execute -> read models.

One coherent scenario exercises the primary value path end to end against the
real PostgreSQL database inside the Docker backend container. It also checks the
two invariants that matter for defence: pending proposals never touch formal
rows, and a confirmed adjustment keeps completed tasks and execution logs.

Rows created here are removed in the fixture teardown (see `_support.py`).
"""

from __future__ import annotations

import uuid
from datetime import date, timedelta

from _support import (  # noqa: F401 - real_db_client registers the app_client fixture
    calendar,
    confirm,
    confirm_body,
    create_goal,
    create_proposal,
    detail,
    error_code,
    headers,
    real_db_client,
    register,
    stats,
)


def _patch(client, task_id: str, sv: str, **fields) -> dict:
    response = client.patch(
        f"/api/v1/tasks/{task_id}",
        json={"sourceVersion": sv, **fields},
        headers=headers(client),
    )
    assert response.status_code == 200, response.text
    return response.json()


def _log(client, task_id: str, minutes: int, content: str, blocked: str | None = None):
    payload: dict[str, object] = {"actualMinutes": minutes, "content": content}
    if blocked is not None:
        payload["blockedReason"] = blocked
    response = client.post(
        f"/api/v1/tasks/{task_id}/execution-logs",
        json=payload,
        headers={**headers(client), "Idempotency-Key": str(uuid.uuid4())},
    )
    assert response.status_code == 201, response.text
    return response.json()


def _expected_week_totals(tasks: list[dict]) -> dict[str, int]:
    totals: dict[str, int] = {}
    for task in tasks:
        if task["status"] == "COMPLETED" or task["dueDate"] is None:
            continue
        due = date.fromisoformat(task["dueDate"])
        week_start = (due - timedelta(days=due.weekday())).isoformat()
        totals[week_start] = totals.get(week_start, 0) + task["plannedMinutes"]
    return totals


def test_core_loop_create_plan_confirm_execute_and_read_models(
    app_client: tuple,
) -> None:
    client, emails = app_client
    register(client, emails, prefix="coreloop")

    goal = create_goal(client, "八周 Python 基础")
    goal_id = goal["goalId"]
    assert goal["sourceVersion"] == "sv-1"

    empty_detail = detail(client, goal_id)
    assert empty_detail["stages"] == [] and empty_detail["tasks"] == []
    empty_stats = stats(client, goal_id)
    assert empty_stats["totalTasks"] == 0
    assert empty_stats["completionRate"] is None
    assert empty_stats["actualMinutes"] == 0
    assert empty_stats["plannedActualDifference"] is None
    assert calendar(client, goal_id)["events"] == []
    print(f"\ncoreloop_before_plan stats={empty_stats['totalTasks']} tasks")

    # 1. Generate a proposal. Nothing formal may change while it is pending.
    proposal = create_proposal(client, goal_id)
    assert proposal["status"] == "PENDING_REVIEW"
    operations = {diff["operation"] for diff in proposal["diffs"]}
    assert operations == {"CREATE"}, proposal["diffs"]
    entity_types = {diff["entityType"] for diff in proposal["diffs"]}
    assert entity_types == {"STAGE", "TASK"}
    pending_detail = detail(client, goal_id)
    assert pending_detail["tasks"] == []
    assert pending_detail["goal"]["sourceVersion"] == "sv-1"
    assert stats(client, goal_id)["totalTasks"] == 0

    # 2. Confirm exactly the reviewed commands.
    confirm_key = str(uuid.uuid4())
    confirmed = confirm(client, proposal, key=confirm_key)
    assert confirmed.status_code == 200, confirmed.text
    body = confirmed.json()
    assert body["status"] == "APPLIED"
    assert body["replayed"] is False
    assert body["readback"]["goalId"] == goal_id
    assert len(body["readback"]["stages"]) == 1
    assert len(body["readback"]["tasks"]) == 3
    applied = body["appliedEntities"]
    assert {item["operation"] for item in applied} == {"CREATE"}
    assert len(applied) == 4

    # Formal detail must equal the confirmation readback (same source).
    readback_tasks = {item["taskId"]: item for item in body["readback"]["tasks"]}
    after_confirm = detail(client, goal_id)
    assert after_confirm["goal"]["sourceVersion"] == "sv-2"
    assert len(after_confirm["tasks"]) == 3
    for task in after_confirm["tasks"]:
        readback = readback_tasks[task["taskId"]]
        assert readback["status"] == task["status"]
        assert readback["dueDate"] == task["dueDate"]
        assert readback["plannedMinutes"] == task["plannedMinutes"]
        assert readback["completionCriteria"] == task["completionCriteria"]

    # 3. Task status flow: TODO -> IN_PROGRESS -> COMPLETED, and a blocked task.
    first, second, third = after_confirm["tasks"]
    started = _patch(client, first["taskId"], "sv-2", status="IN_PROGRESS")
    assert started["sourceVersion"] == "sv-3"
    completed = _patch(client, first["taskId"], "sv-3", status="COMPLETED")
    assert completed["task"]["status"] == "COMPLETED"
    assert completed["sourceVersion"] == "sv-4"
    blocked = _patch(client, second["taskId"], "sv-4", status="BLOCKED")
    assert blocked["task"]["status"] == "BLOCKED"
    assert blocked["sourceVersion"] == "sv-5"

    # 4. Execution records: actual minutes for the completed task, blocked reason
    #    for the blocked one. Neither invents progress before it is recorded.
    log_a = _log(client, first["taskId"], 45, "Finished the first exercise.")
    assert log_a["sourceVersion"] == "sv-6"
    log_b = _log(
        client, second["taskId"], 10, "Hit an unclear section.", blocked="Missing reference"
    )
    assert log_b["sourceVersion"] == "sv-7"
    logs_a = client.get(f"/api/v1/tasks/{first['taskId']}/execution-logs", headers=headers(client))
    assert logs_a.status_code == 200, logs_a.text
    items_a = logs_a.json()["items"]
    assert len(items_a) == 1 and items_a[0]["actualMinutes"] == 45
    logs_b = client.get(
        f"/api/v1/tasks/{second['taskId']}/execution-logs", headers=headers(client)
    ).json()["items"]
    assert len(logs_b) == 1 and logs_b[0]["blockedReason"] == "Missing reference"

    # 5. Stats read the same formal tasks/logs that the detail endpoint returned.
    final_detail = detail(client, goal_id)
    final_stats = stats(client, goal_id)
    assert final_detail["goal"]["sourceVersion"] == final_stats["sourceVersion"] == "sv-7"
    assert final_stats["totalTasks"] == 3
    assert final_stats["completedTasks"] == 1
    assert abs(final_stats["completionRate"] - 1 / 3) < 1e-12
    assert final_stats["statusCounts"] == {
        "TODO": 1,
        "IN_PROGRESS": 0,
        "BLOCKED": 1,
        "COMPLETED": 1,
    }
    assert final_stats["plannedMinutes"] == sum(
        task["plannedMinutes"] for task in final_detail["tasks"]
    )
    assert final_stats["actualMinutes"] == 55
    logged_planned = first["plannedMinutes"] + second["plannedMinutes"]
    assert final_stats["plannedActualDifference"] == 55 - logged_planned
    assert final_stats["overdueTasks"] == 0

    # 6. Calendar projection is Monday-based over the same tasks.
    final_calendar = calendar(client, goal_id)
    assert final_calendar["sourceVersion"] == "sv-7"
    assert final_calendar["unscheduledTaskCount"] == 0
    assert len(final_calendar["events"]) == 3
    by_task = {event["taskId"]: event for event in final_calendar["events"]}
    for task in final_detail["tasks"]:
        event = by_task[task["taskId"]]
        assert event["status"] == task["status"]
        assert event["dueDate"] == task["dueDate"]
        assert event["plannedMinutes"] == task["plannedMinutes"]
        assert event["isCompleted"] is (task["status"] == "COMPLETED")
    week_totals = {week["weekStart"]: week["plannedMinutes"] for week in final_calendar["weeks"]}
    assert week_totals == _expected_week_totals(final_detail["tasks"])

    # 7. Audit trail is readable and linked to the confirmation.
    audits = client.get(f"/api/v1/goals/{goal_id}/audits", headers=headers(client))
    assert audits.status_code == 200, audits.text
    items = audits.json()["items"]
    assert audits.json()["sourceVersion"] == "sv-7"
    assert sum(1 for item in items if item["proposalId"] is not None) == len(applied)
    assert sum(1 for item in items if item["operation"] == "LOG") == 2
    assert (
        sum(1 for item in items if item["entityType"] == "TASK" and item["operation"] == "UPDATE")
        == 3
    )

    # 8. Idempotent replay does not apply the same proposal twice.
    replay = client.post(
        f"/api/v1/proposals/{proposal['proposalId']}/confirm",
        json=confirm_body(proposal),
        headers={**headers(client), "Idempotency-Key": confirm_key},
    )
    assert replay.status_code == 200, replay.text
    assert replay.json()["replayed"] is True
    assert replay.json()["confirmationId"] == body["confirmationId"]
    assert len(detail(client, goal_id)["tasks"]) == 3
    assert detail(client, goal_id)["goal"]["sourceVersion"] == "sv-7"
    print(
        "\ncoreloop_after_execute "
        f"tasks={final_stats['totalTasks']} completed={final_stats['completedTasks']} "
        f"actual={final_stats['actualMinutes']} weeks={len(final_calendar['weeks'])} "
        f"audits={len(items)}"
    )


def test_adjustment_preserves_completed_task_and_execution_logs(
    app_client: tuple,
) -> None:
    client, emails = app_client
    register(client, emails, prefix="coreloop-adj")

    goal = create_goal(client, "调整保留已完成任务")
    goal_id = goal["goalId"]
    assert confirm(client, create_proposal(client, goal_id)).status_code == 200
    initial = detail(client, goal_id)
    first = initial["tasks"][0]
    _patch(client, first["taskId"], initial["goal"]["sourceVersion"], status="IN_PROGRESS")
    completed = _patch(client, first["taskId"], "sv-3", status="COMPLETED")
    assert completed["task"]["status"] == "COMPLETED"
    log = _log(client, first["taskId"], 30, "Completed before adjustment.")
    original_log_id = log["log"]["logId"]
    sv_before = detail(client, goal_id)["goal"]["sourceVersion"]

    adjustment = create_proposal(client, goal_id, mode="ADJUSTMENT")
    completed_diff = next(
        diff
        for diff in adjustment["diffs"]
        if diff["entityType"] == "TASK" and diff["targetId"] == first["taskId"]
    )
    assert completed_diff["operation"] == "KEEP", completed_diff
    assert detail(client, goal_id)["goal"]["sourceVersion"] == sv_before
    assert len(detail(client, goal_id)["tasks"]) == 3

    # A non-KEEP command on completed work must be rejected before any write.
    rejected = client.put(
        f"/api/v1/proposals/{adjustment['proposalId']}",
        json={
            "proposalRevision": adjustment["proposalRevision"],
            "summary": adjustment["summary"],
            "commands": [
                {
                    "operation": "DELETE",
                    "entityType": "TASK",
                    "targetId": first["taskId"],
                    "reason": "try to remove completed work",
                }
            ],
        },
        headers={**headers(client), "Idempotency-Key": str(uuid.uuid4())},
    )
    assert rejected.status_code in (409, 422), rejected.text
    assert error_code(rejected) in {"OPERATION_NOT_SUPPORTED", "INVALID_PROPOSAL"}, rejected.text
    assert detail(client, goal_id)["goal"]["sourceVersion"] == sv_before
    assert len(detail(client, goal_id)["tasks"]) == 3

    applied = confirm(client, adjustment)
    assert applied.status_code == 200, applied.text
    assert applied.json()["status"] == "APPLIED"
    after = detail(client, goal_id)
    assert len(after["tasks"]) == 6
    kept = next(task for task in after["tasks"] if task["taskId"] == first["taskId"])
    assert kept["status"] == "COMPLETED"
    logs = client.get(
        f"/api/v1/tasks/{first['taskId']}/execution-logs", headers=headers(client)
    ).json()["items"]
    assert [item["logId"] for item in logs] == [original_log_id]
    assert logs[0]["actualMinutes"] == 30
    print(f"\nadjustment_after_confirm tasks={len(after['tasks'])} kept={kept['status']}")
