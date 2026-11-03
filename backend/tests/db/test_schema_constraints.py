"""Real PostgreSQL constraint checks for docs/design/02-data-model.md.

These tests run inside the Docker backend container where DATABASE_URL points
at goalroute_dev. They roll back every row they insert. When no reachable
database is configured they skip instead of pretending to pass.
"""

from __future__ import annotations

import os
from collections.abc import Iterator

import pytest
from sqlalchemy import create_engine, text
from sqlalchemy.engine import Connection
from sqlalchemy.exc import IntegrityError
from sqlalchemy.sql import TableClause

from app.models import Base
from app.models.base import new_public_id

TABLES = {name: table for name, table in Base.metadata.tables.items()}


@pytest.fixture()
def conn() -> Iterator[Connection]:
    url = os.environ.get("DATABASE_URL", "")
    if not url.startswith("postgresql"):
        pytest.skip("DATABASE_URL is not a PostgreSQL URL")
    engine = create_engine(url)
    try:
        connection = engine.connect()
        connection.execute(text("SELECT 1"))
    except Exception:
        engine.dispose()
        pytest.skip("PostgreSQL is not reachable")
    try:
        yield connection
    finally:
        connection.rollback()
        connection.close()
        engine.dispose()


def _insert(conn: Connection, table: TableClause, **values: object) -> int:
    values.setdefault("public_id", new_public_id())
    statement = table.insert().values(**values).returning(table.c.id)
    return int(conn.execute(statement).scalar_one())


def _user(conn: Connection, email: str) -> int:
    return _insert(conn, TABLES["users"], email=email, password_hash="hash")


def _goal(conn: Connection, user_id: int, title: str) -> int:
    return _insert(conn, TABLES["goals"], user_id=user_id, title=title, priority="NORMAL")


def _stage(conn: Connection, goal_id: int, title: str, order_index: int) -> int:
    return _insert(conn, TABLES["stages"], goal_id=goal_id, title=title, order_index=order_index)


def _task(
    conn: Connection,
    goal_id: int,
    stage_id: int,
    title: str,
    *,
    parent_task_id: int | None = None,
    status: str = "TODO",
    completed_at: object | None = None,
    planned_minutes: int = 30,
) -> int:
    return _insert(
        conn,
        TABLES["tasks"],
        goal_id=goal_id,
        stage_id=stage_id,
        parent_task_id=parent_task_id,
        title=title,
        status=status,
        priority="NORMAL",
        planned_minutes=planned_minutes,
        completion_criteria="done",
        completed_at=completed_at,
    )


def test_task_stage_must_belong_to_the_same_goal(conn: Connection) -> None:
    user_id = _user(conn, "cross-goal@example.com")
    goal_a = _goal(conn, user_id, "A")
    goal_b = _goal(conn, user_id, "B")
    stage_a = _stage(conn, goal_a, "A1", 1)

    with pytest.raises(IntegrityError, match="fk_tasks_goal_id_stage_id_stages"):
        _task(conn, goal_b, stage_a, "wrong goal")
    conn.rollback()


def test_parent_task_must_share_goal_and_stage(conn: Connection) -> None:
    user_id = _user(conn, "cross-stage@example.com")
    goal_id = _goal(conn, user_id, "G")
    stage_1 = _stage(conn, goal_id, "S1", 1)
    stage_2 = _stage(conn, goal_id, "S2", 2)
    parent = _task(conn, goal_id, stage_1, "parent")

    with pytest.raises(IntegrityError, match="parent_task_id"):
        _task(conn, goal_id, stage_2, "child", parent_task_id=parent)
    conn.rollback()


def test_completed_at_requires_completed_status(conn: Connection) -> None:
    user_id = _user(conn, "completed-at@example.com")
    goal_id = _goal(conn, user_id, "G")
    stage_id = _stage(conn, goal_id, "S", 1)

    with pytest.raises(IntegrityError, match="ck_tasks_completed_at_requires_completed"):
        _task(
            conn,
            goal_id,
            stage_id,
            "todo with completion time",
            completed_at=text("now()"),
        )
    conn.rollback()


def test_negative_minutes_are_rejected(conn: Connection) -> None:
    user_id = _user(conn, "minutes@example.com")
    goal_id = _goal(conn, user_id, "G")
    stage_id = _stage(conn, goal_id, "S", 1)

    with pytest.raises(IntegrityError, match="ck_tasks_planned_minutes_non_negative"):
        _task(conn, goal_id, stage_id, "negative", planned_minutes=-1)
    conn.rollback()


def test_execution_log_must_reference_a_task_of_the_same_goal(conn: Connection) -> None:
    user_id = _user(conn, "execution@example.com")
    goal_a = _goal(conn, user_id, "A")
    goal_b = _goal(conn, user_id, "B")
    stage_a = _stage(conn, goal_a, "S", 1)
    task_a = _task(conn, goal_a, stage_a, "task")

    with pytest.raises(IntegrityError, match="fk_execution_logs_goal_id_task_id_tasks"):
        _insert(
            conn,
            TABLES["execution_logs"],
            user_id=user_id,
            goal_id=goal_b,
            task_id=task_a,
            actual_minutes=10,
            content="log",
            recorded_at=text("now()"),
        )
    conn.rollback()


def test_only_one_successful_confirmation_per_proposal(conn: Connection) -> None:
    user_id = _user(conn, "confirm@example.com")
    goal_id = _goal(conn, user_id, "G")
    attempt_id = _insert(
        conn,
        TABLES["planning_attempts"],
        user_id=user_id,
        goal_id=goal_id,
        client_request_id="11111111-1111-1111-1111-111111111111",
        request_fingerprint="f" * 64,
        mode="INITIAL",
        source_version=1,
        started_at=text("now()"),
        deadline_at=text("now() + interval '120 seconds'"),
        executor_owner="22222222-2222-2222-2222-222222222222",
        lease_expires_at=text("now() + interval '30 seconds'"),
    )
    proposal_id = _insert(
        conn,
        TABLES["proposals"],
        user_id=user_id,
        goal_id=goal_id,
        attempt_id=attempt_id,
        mode="INITIAL",
        source_version=1,
        source_captured_at=text("now()"),
        source_snapshot={},
        commands=[],
        diffs=[],
    )
    success_values = {
        "user_id": user_id,
        "proposal_id": proposal_id,
        "idempotency_key": "key-1",
        "request_fingerprint": "a" * 64,
        "request_body": {},
        "lease_owner": "33333333-3333-3333-3333-333333333333",
        "lease_expires_at": text("now() + interval '60 seconds'"),
        "status": "SUCCEEDED",
        "applied_at": text("now()"),
        "current_version": 2,
    }
    _insert(conn, TABLES["confirmation_executions"], **success_values)

    second = dict(success_values, idempotency_key="key-2")
    with pytest.raises(IntegrityError, match="uq_confirmation_executions_success_per_proposal"):
        _insert(conn, TABLES["confirmation_executions"], **second)
    conn.rollback()


def _attempt(conn: Connection, user_id: int, goal_id: int, request_id: str) -> int:
    return _insert(
        conn,
        TABLES["planning_attempts"],
        user_id=user_id,
        goal_id=goal_id,
        client_request_id=request_id,
        request_fingerprint="f" * 64,
        mode="INITIAL",
        source_version=1,
        started_at=text("now()"),
        deadline_at=text("now() + interval '120 seconds'"),
        executor_owner="77777777-7777-7777-7777-777777777777",
        lease_expires_at=text("now() + interval '30 seconds'"),
    )


def test_agent_message_sequence_is_unique_per_session(conn: Connection) -> None:
    user_id = _user(conn, "session-sequence@example.com")
    goal_id = _goal(conn, user_id, "G")
    session_id = _insert(conn, TABLES["agent_sessions"], user_id=user_id, goal_id=goal_id)
    _insert(
        conn,
        TABLES["agent_messages"],
        session_id=session_id,
        user_id=user_id,
        role="USER",
        content="hello",
        sequence_no=1,
    )

    with pytest.raises(IntegrityError, match="uq_agent_messages_session_sequence"):
        _insert(
            conn,
            TABLES["agent_messages"],
            session_id=session_id,
            user_id=user_id,
            role="ASSISTANT",
            content="duplicate sequence",
            sequence_no=1,
        )
    conn.rollback()


def test_agent_message_role_is_limited(conn: Connection) -> None:
    user_id = _user(conn, "session-role@example.com")
    session_id = _insert(conn, TABLES["agent_sessions"], user_id=user_id)

    with pytest.raises(IntegrityError, match="ck_agent_messages_role_allowed"):
        _insert(
            conn,
            TABLES["agent_messages"],
            session_id=session_id,
            user_id=user_id,
            role="ROBOT",
            content="invalid role",
            sequence_no=1,
        )
    conn.rollback()


def test_tool_invocation_sequence_is_unique_per_attempt(conn: Connection) -> None:
    user_id = _user(conn, "tool-sequence@example.com")
    goal_id = _goal(conn, user_id, "G")
    attempt_id = _attempt(conn, user_id, goal_id, "88888888-8888-8888-8888-888888888888")
    _insert(
        conn,
        TABLES["planning_tool_invocations"],
        user_id=user_id,
        goal_id=goal_id,
        attempt_id=attempt_id,
        sequence_no=1,
        tool_name="get_goal_snapshot",
        started_at=text("now()"),
        duration_ms=12,
    )

    with pytest.raises(IntegrityError, match="uq_planning_tool_invocations_sequence"):
        _insert(
            conn,
            TABLES["planning_tool_invocations"],
            user_id=user_id,
            goal_id=goal_id,
            attempt_id=attempt_id,
            sequence_no=1,
            tool_name="get_goal_snapshot",
            started_at=text("now()"),
        )
    conn.rollback()


def test_tool_invocation_duration_is_non_negative(conn: Connection) -> None:
    user_id = _user(conn, "tool-duration@example.com")
    goal_id = _goal(conn, user_id, "G")
    attempt_id = _attempt(conn, user_id, goal_id, "99999999-9999-9999-9999-999999999999")

    with pytest.raises(IntegrityError, match="ck_planning_tool_invocations_duration_non_negative"):
        _insert(
            conn,
            TABLES["planning_tool_invocations"],
            user_id=user_id,
            goal_id=goal_id,
            attempt_id=attempt_id,
            sequence_no=1,
            tool_name="get_goal_snapshot",
            started_at=text("now()"),
            duration_ms=-1,
        )
    conn.rollback()


def test_idempotency_key_is_unique_per_user_proposal_and_operation(conn: Connection) -> None:
    user_id = _user(conn, "idem@example.com")
    goal_id = _goal(conn, user_id, "G")
    attempt_id = _insert(
        conn,
        TABLES["planning_attempts"],
        user_id=user_id,
        goal_id=goal_id,
        client_request_id="44444444-4444-4444-4444-444444444444",
        request_fingerprint="f" * 64,
        mode="INITIAL",
        source_version=1,
        started_at=text("now()"),
        deadline_at=text("now() + interval '120 seconds'"),
        executor_owner="55555555-5555-5555-5555-555555555555",
        lease_expires_at=text("now() + interval '30 seconds'"),
    )
    proposal_id = _insert(
        conn,
        TABLES["proposals"],
        user_id=user_id,
        goal_id=goal_id,
        attempt_id=attempt_id,
        mode="INITIAL",
        source_version=1,
        source_captured_at=text("now()"),
        source_snapshot={},
        commands=[],
        diffs=[],
    )
    values = {
        "user_id": user_id,
        "proposal_id": proposal_id,
        "idempotency_key": "same-key",
        "request_fingerprint": "b" * 64,
        "request_body": {},
        "lease_owner": "66666666-6666-6666-6666-666666666666",
        "lease_expires_at": text("now() + interval '60 seconds'"),
    }
    _insert(conn, TABLES["confirmation_executions"], **values)

    with pytest.raises(IntegrityError, match="uq_confirmation_executions_idempotency"):
        _insert(conn, TABLES["confirmation_executions"], **values)
    conn.rollback()
