"""E2: bounded cross-task execution logs.

`/today` should read one range per day instead of one request per task. Bounds
are calendar dates in Asia/Shanghai — the same timezone behind goal stats'
"today" — so 15:59Z stays on that Shanghai day while 16:00Z rolls to the next.
Other accounts' rows never surface, and a missing bound is rejected before any
query runs.
"""

from __future__ import annotations

import uuid
from datetime import UTC, datetime

from _support import (  # noqa: F401 - real_db_client registers the app_client fixture
    PASSWORD,
    confirm,
    create_goal,
    create_proposal,
    detail,
    headers,
    real_db_client,
    register,
)
from sqlalchemy import text

from app.core.db import session_scope

RANGE_URL = "/api/v1/execution-logs"


def _log(client, task_id: str, minutes: int) -> str:
    response = client.post(
        f"/api/v1/tasks/{task_id}/execution-logs",
        json={"actualMinutes": minutes, "content": "Range boundary case."},
        headers={**headers(client), "Idempotency-Key": str(uuid.uuid4())},
    )
    assert response.status_code == 201, response.text
    return response.json()["log"]["logId"]


def _stamp(client, log_id: str, recorded_at: datetime) -> None:
    with session_scope(client.app.state.session_factory) as session:
        session.execute(
            text("UPDATE execution_logs SET recorded_at = :ts WHERE public_id = :pid"),
            {"ts": recorded_at, "pid": log_id},
        )
        session.commit()


def _seed_task(client, title: str) -> str:
    goal = create_goal(client, title)
    proposal = create_proposal(client, goal["goalId"])
    assert confirm(client, proposal).status_code == 200
    return detail(client, goal["goalId"])["tasks"][0]["taskId"]


def _login(client, email: str) -> None:
    response = client.post(
        "/api/v1/auth/login",
        json={"email": email, "password": PASSWORD},
        headers=headers(client),
    )
    assert response.status_code == 200, response.text


def test_range_uses_shanghai_days_and_stays_user_scoped(app_client) -> None:
    client, emails = app_client

    owner = register(client, emails, prefix="range-owner")
    task_id = _seed_task(client, "Range owner goal")
    before_midnight = _log(client, task_id, 30)
    after_midnight = _log(client, task_id, 45)
    # 23:59 and 00:00 in Shanghai, both still 2026-11-15 in UTC.
    _stamp(client, before_midnight, datetime(2026, 11, 15, 15, 59, tzinfo=UTC))
    _stamp(client, after_midnight, datetime(2026, 11, 15, 16, 0, tzinfo=UTC))

    # Another account records at the same instant; it must never surface.
    register(client, emails, prefix="range-other")
    other_log = _log(client, _seed_task(client, "Range other goal"), 600)
    _stamp(client, other_log, datetime(2026, 11, 15, 15, 59, tzinfo=UTC))

    _login(client, owner)
    same_day = client.get(
        RANGE_URL,
        params={"from": "2026-11-15", "to": "2026-11-15"},
        headers=headers(client),
    )
    assert same_day.status_code == 200, same_day.text
    body = same_day.json()
    assert [item["logId"] for item in body["items"]] == [before_midnight]
    assert body["count"] == 1
    assert body["totalMinutes"] == 30

    next_day = client.get(
        RANGE_URL,
        params={"from": "2026-11-16", "to": "2026-11-16"},
        headers=headers(client),
    )
    assert next_day.status_code == 200, next_day.text
    assert [item["logId"] for item in next_day.json()["items"]] == [after_midnight]
    assert next_day.json()["totalMinutes"] == 45


def test_range_requires_both_bounds(app_client) -> None:
    client, emails = app_client
    register(client, emails, prefix="range-bounds")
    headers(client)

    for params in ({}, {"from": "2026-11-15"}, {"to": "2026-11-15"}):
        response = client.get(RANGE_URL, params=params, headers=headers(client))
        assert response.status_code == 422, (params, response.text)


def test_range_rejects_invalid_date_format_with_422(app_client) -> None:
    """Malformed date strings are client errors, not 500s."""
    client, emails = app_client
    register(client, emails, prefix="range-invalid")
    headers(client)

    for bad in ("not-a-date", "2026-13-01", "2026-02-30", ""):
        response = client.get(
            RANGE_URL, params={"from": bad, "to": "2026-11-15"}, headers=headers(client)
        )
        assert response.status_code == 422, (bad, response.text)


def test_range_inverted_bounds_returns_empty(app_client) -> None:
    """`from` after `to` yields no rows without erroring."""
    client, emails = app_client
    owner = register(client, emails, prefix="range-inverted")
    task_id = _seed_task(client, "Inverted goal")
    log_id = _log(client, task_id, 30)
    _stamp(client, log_id, datetime(2026, 11, 15, 8, 0, tzinfo=UTC))

    _login(client, owner)
    response = client.get(
        RANGE_URL,
        params={"from": "2026-11-20", "to": "2026-11-15"},
        headers=headers(client),
    )
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["items"] == []
    assert body["count"] == 0
    assert body["totalMinutes"] == 0


def test_range_empty_day_returns_zero_minutes(app_client) -> None:
    """A day with no logs reports count 0 and totalMinutes 0."""
    client, emails = app_client
    owner = register(client, emails, prefix="range-empty")
    _login(client, owner)

    response = client.get(
        RANGE_URL,
        params={"from": "2026-11-15", "to": "2026-11-15"},
        headers=headers(client),
    )
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["items"] == []
    assert body["count"] == 0
    assert body["totalMinutes"] == 0
