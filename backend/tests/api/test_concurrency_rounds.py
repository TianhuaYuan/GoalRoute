"""Repeatable concurrency races: three fixed rounds per contention shape.

The single-round races in `test_concurrency.py` guard the mechanics. These
tests pin the same shapes to a fixed worker count and assert the exact
distribution on every round, so a lucky first pass cannot hide a regression.
Each round starts from a fresh goal, and every round is reported separately.
"""

from __future__ import annotations

import uuid
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier

from _support import (  # noqa: F401 - real_db_client registers the app_client fixture
    confirm,
    confirm_body,
    create_goal,
    create_proposal,
    detail,
    error_code,
    headers,
    real_db_client,
    register,
)

ROUNDS = 3
TASK_WORKERS = 8
GOAL_WORKERS = 9
CONFIRM_WORKERS = 6


def _race(workers: int, action) -> list[tuple[int, str]]:
    barrier = Barrier(workers)

    def run(index: int) -> tuple[int, str]:
        barrier.wait()
        return action(index)

    with ThreadPoolExecutor(max_workers=workers) as pool:
        return list(pool.map(run, range(workers)))


def _ok_or_conflict(results: list[tuple[int, str]], winners: int) -> None:
    assert all(status in (200, 409) for status, _ in results), results
    assert sum(1 for status, _ in results if status == 200) == winners, results
    assert (
        sum(1 for _, code in results if code == "SOURCE_VERSION_CONFLICT") == len(results) - winners
    ), results


def test_same_task_race_three_rounds(app_client: tuple) -> None:
    client, emails = app_client
    register(client, emails, prefix="round-task")
    for round_no in range(1, ROUNDS + 1):
        goal = create_goal(client, f"同任务竞态 第{round_no}轮")
        assert confirm(client, create_proposal(client, goal["goalId"])).status_code == 200
        before = detail(client, goal["goalId"])
        task_id = before["tasks"][0]["taskId"]
        sv = before["goal"]["sourceVersion"]

        def write(_: int) -> tuple[int, str]:
            response = client.patch(
                f"/api/v1/tasks/{task_id}",
                json={"status": "IN_PROGRESS", "sourceVersion": sv},
                headers=headers(client),
            )
            return response.status_code, error_code(response)

        results = _race(TASK_WORKERS, write)
        _ok_or_conflict(results, winners=1)
        after = detail(client, goal["goalId"])
        assert after["goal"]["sourceVersion"] == "sv-3"
        assert next(t for t in after["tasks"] if t["taskId"] == task_id)["status"] == "IN_PROGRESS"
        print(f"round={round_no} same_task workers={TASK_WORKERS} results={results}")


def test_same_goal_race_three_rounds(app_client: tuple) -> None:
    client, emails = app_client
    register(client, emails, prefix="round-goal")
    for round_no in range(1, ROUNDS + 1):
        goal = create_goal(client, f"同目标竞态 第{round_no}轮")
        assert confirm(client, create_proposal(client, goal["goalId"])).status_code == 200
        before = detail(client, goal["goalId"])
        task_ids = [task["taskId"] for task in before["tasks"]]
        assert len(task_ids) == 3
        sv = before["goal"]["sourceVersion"]

        def write(index: int) -> tuple[int, str]:
            response = client.patch(
                f"/api/v1/tasks/{task_ids[index % 3]}",
                json={"status": "IN_PROGRESS", "sourceVersion": sv},
                headers=headers(client),
            )
            return response.status_code, error_code(response)

        results = _race(GOAL_WORKERS, write)
        _ok_or_conflict(results, winners=1)
        after = detail(client, goal["goalId"])
        assert after["goal"]["sourceVersion"] == "sv-3"
        assert sum(1 for task in after["tasks"] if task["status"] == "IN_PROGRESS") == 1
        print(f"round={round_no} same_goal workers={GOAL_WORKERS} results={results}")


def test_same_proposal_race_three_rounds(app_client: tuple) -> None:
    client, emails = app_client
    register(client, emails, prefix="round-confirm")
    for round_no in range(1, ROUNDS + 1):
        goal = create_goal(client, f"同方案竞态 第{round_no}轮")
        proposal = create_proposal(client, goal["goalId"])
        payload = confirm_body(proposal)

        def write(_: int) -> tuple[int, str, bool]:
            response = client.post(
                f"/api/v1/proposals/{proposal['proposalId']}/confirm",
                json=payload,
                headers={**headers(client), "Idempotency-Key": str(uuid.uuid4())},
            )
            body = response.json() if response.status_code == 200 else {}
            return response.status_code, error_code(response), bool(body.get("replayed"))

        results = _race(CONFIRM_WORKERS, write)
        applied = [item for item in results if item[0] == 200 and not item[2]]
        assert len(applied) == 1, results
        assert all(status in (200, 409) for status, _, _ in results), results
        assert all(
            code
            in (
                "OK",
                "PROPOSAL_NOT_PENDING",
                "PROPOSAL_ALREADY_APPLIED",
                "CONFIRMATION_IN_PROGRESS",
            )
            for _, code, _ in results
        ), results
        after = detail(client, goal["goalId"])
        assert len(after["tasks"]) == 3, "confirm applied more than once"
        assert after["goal"]["sourceVersion"] == "sv-2"
        print(f"round={round_no} same_proposal workers={CONFIRM_WORKERS} results={results}")
