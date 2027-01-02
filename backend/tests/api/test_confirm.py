"""Confirm Apply against the container PostgreSQL (CF-01 … CF-07, RT-04/05).

These are real-database experiments: concurrency, lease expiry, advisory-lock
recovery, response loss and readback backfill. Rows are cleaned up per test.
"""

from __future__ import annotations

import os
import threading
import uuid
from collections.abc import Iterator
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime, timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, select, text

from app.core.config import Settings
from app.core.db import session_scope
from app.main import create_app
from app.models.entities import ConfirmationExecution, Proposal, User
from app.schemas.proposals import ConfirmRequest
from app.services.confirm import run_confirmation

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


def _register(client: TestClient, emails: list[str]) -> str:
    email = f"confirm-{uuid.uuid4().hex}@example.com"
    emails.append(email)
    assert (
        client.post(
            "/api/v1/auth/register",
            json={"email": email, "password": PASSWORD, "displayName": "Ada"},
            headers=_headers(client),
        ).status_code
        == 201
    )
    return email


def _goal_and_proposal(client: TestClient) -> tuple[dict, dict]:
    goal = client.post(
        "/api/v1/goals",
        json={
            "title": "Confirm slice",
            "description": "Local development goal.",
            "category": "learning",
            "priority": "NORMAL",
            "dueDate": (datetime.now(UTC).date() + timedelta(days=60)).isoformat(),
            "weeklyAvailableMinutes": 600,
            "completionCriteria": "Explain it without notes.",
        },
        headers=_headers(client),
    ).json()
    attempt_resp = client.post(
        f"/api/v1/goals/{goal['goalId']}/planning-attempts",
        json={"clientRequestId": str(uuid.uuid4()), "mode": "INITIAL"},
        headers=_headers(client),
    )
    assert attempt_resp.status_code == 201, attempt_resp.text
    attempt = attempt_resp.json()
    proposal = client.get(
        f"/api/v1/proposals/{attempt['proposalId']}", headers=_headers(client)
    ).json()
    return goal, proposal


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


def _body(proposal: dict, commands: list[dict] | None = None) -> dict:
    return {
        "proposalRevision": proposal["proposalRevision"],
        "sourceVersion": proposal["sourceVersion"],
        "summary": proposal["summary"],
        "commands": commands if commands is not None else _commands(proposal),
    }


def _confirm(client: TestClient, proposal: dict, key: str, body: dict | None = None):
    return client.post(
        f"/api/v1/proposals/{proposal['proposalId']}/confirm",
        json=body or _body(proposal),
        headers={**_headers(client), "Idempotency-Key": key},
    )


def _goal_revision(client: TestClient, goal_id: str) -> str:
    return client.get(f"/api/v1/goals/{goal_id}", headers=_headers(client)).json()["goal"][
        "sourceVersion"
    ]


def test_confirm_applies_and_replays(
    app_client: tuple[TestClient, list[str]],
) -> None:
    client, emails = app_client
    _register(client, emails)
    goal, proposal = _goal_and_proposal(client)
    key = str(uuid.uuid4())

    first = _confirm(client, proposal, key)
    assert first.status_code == 200, first.text
    result = first.json()
    assert result["status"] == "APPLIED"
    assert result["replayed"] is False
    assert result["sourceVersion"] == proposal["sourceVersion"]
    assert result["currentVersion"] == "sv-2"
    assert len(result["readback"]["stages"]) == 1
    assert len(result["readback"]["tasks"]) == 3
    assert {item["operation"] for item in result["appliedEntities"]} == {"CREATE"}

    replay = _confirm(client, proposal, key)
    assert replay.status_code == 200, replay.text
    assert replay.json()["confirmationId"] == result["confirmationId"]
    assert replay.json()["replayed"] is True
    assert _goal_revision(client, goal["goalId"]) == "sv-2"

    read = client.get(
        f"/api/v1/proposals/{proposal['proposalId']}/confirmation",
        headers={**_headers(client), "Idempotency-Key": key},
    )
    assert read.status_code == 200, read.text
    assert read.json()["status"] == "APPLIED"
    assert read.json()["readback"]["tasks"][0]["taskId"]

    proposal_after = client.get(
        f"/api/v1/proposals/{proposal['proposalId']}", headers=_headers(client)
    ).json()
    assert proposal_after["status"] == "APPLIED"
    assert proposal_after["confirmation"]["confirmationId"] == result["confirmationId"]

    detail = client.get(f"/api/v1/goals/{goal['goalId']}", headers=_headers(client)).json()
    assert len(detail["tasks"]) == 3


def test_key_rules_and_conflicts(
    app_client: tuple[TestClient, list[str]],
) -> None:
    client, emails = app_client
    _register(client, emails)
    _goal, proposal = _goal_and_proposal(client)

    missing = client.post(
        f"/api/v1/proposals/{proposal['proposalId']}/confirm",
        json=_body(proposal),
        headers=_headers(client),
    )
    assert missing.status_code == 400
    assert missing.json()["error"]["code"] == "MISSING_IDEMPOTENCY_KEY"

    bad = _confirm(client, proposal, "not-a-uuid")
    assert bad.status_code == 400
    assert bad.json()["error"]["code"] == "MALFORMED_REQUEST"

    revision = _confirm(
        client,
        proposal,
        str(uuid.uuid4()),
        {**_body(proposal), "proposalRevision": 99},
    )
    assert revision.status_code == 409
    assert revision.json()["error"]["code"] == "PROPOSAL_REVISION_CONFLICT"

    source = _confirm(
        client,
        proposal,
        str(uuid.uuid4()),
        {**_body(proposal), "sourceVersion": "sv-9"},
    )
    assert source.status_code == 409
    assert source.json()["error"]["code"] == "PROPOSAL_SOURCE_VERSION_MISMATCH"

    content = _confirm(
        client,
        proposal,
        str(uuid.uuid4()),
        {**_body(proposal), "summary": "Edited on the client."},
    )
    assert content.status_code == 409
    assert content.json()["error"]["code"] == "CONFIRMATION_CONTENT_MISMATCH"

    key = str(uuid.uuid4())
    ok = _confirm(client, proposal, key)
    assert ok.status_code == 200

    reused = _confirm(
        client,
        proposal,
        key,
        {**_body(proposal), "summary": "Different body, same key."},
    )
    assert reused.status_code == 409
    assert reused.json()["error"]["code"] == "IDEMPOTENCY_KEY_REUSED"

    other_key = _confirm(client, proposal, str(uuid.uuid4()))
    assert other_key.status_code == 409
    assert other_key.json()["error"]["code"] == "PROPOSAL_ALREADY_APPLIED"


def test_stale_confirm_fails_and_replays_the_saved_error(
    app_client: tuple[TestClient, list[str]],
) -> None:
    client, emails = app_client
    _register(client, emails)
    goal, proposal = _goal_and_proposal(client)

    with session_scope(client.app.state.session_factory) as session:
        session.execute(
            text(
                "UPDATE goals SET revision = revision + 1 "
                "WHERE public_id = :pid AND user_id = (SELECT id FROM users WHERE lower(email) = :email)"
            ),
            {"pid": goal["goalId"], "email": emails[0]},
        )
        session.commit()

    stale_read = client.get(
        f"/api/v1/proposals/{proposal['proposalId']}", headers=_headers(client)
    )
    assert stale_read.status_code == 200, stale_read.text
    assert stale_read.json()["status"] == "PENDING_REVIEW"
    assert stale_read.json()["isStale"] is True
    assert stale_read.json()["diffs"]

    key = str(uuid.uuid4())
    stale = _confirm(client, proposal, key)
    assert stale.status_code == 409, stale.text
    assert stale.json()["error"]["code"] == "SOURCE_VERSION_CONFLICT"

    replay = _confirm(client, proposal, key)
    assert replay.status_code == 409
    assert replay.json()["error"]["details"]["replayed"] is True

    read = client.get(
        f"/api/v1/proposals/{proposal['proposalId']}/confirmation",
        headers={**_headers(client), "Idempotency-Key": key},
    )
    assert read.status_code == 200, read.text
    body = read.json()
    assert body["status"] == "BUSINESS_FAILED"
    assert body["savedError"]["code"] == "SOURCE_VERSION_CONFLICT"

    with session_scope(client.app.state.session_factory) as session:
        tasks = session.execute(
            text(
                "SELECT count(*) FROM tasks WHERE goal_id IN "
                "(SELECT id FROM goals WHERE user_id = "
                "(SELECT id FROM users WHERE lower(email) = :email))"
            ),
            {"email": emails[0]},
        ).scalar_one()
    assert tasks == 0


def test_no_effective_change_is_rejected(
    app_client: tuple[TestClient, list[str]],
) -> None:
    client, emails = app_client
    _register(client, emails)
    goal, proposal = _goal_and_proposal(client)

    key = str(uuid.uuid4())
    plain = _confirm(client, proposal, key)
    assert plain.status_code == 200
    applied = client.get(f"/api/v1/proposals/{proposal['proposalId']}", headers=_headers(client)).json()

    second_attempt_resp = client.post(
        f"/api/v1/goals/{goal['goalId']}/planning-attempts",
        json={"clientRequestId": str(uuid.uuid4()), "mode": "ADJUSTMENT"},
        headers=_headers(client),
    )
    assert second_attempt_resp.status_code == 201, second_attempt_resp.text
    second_attempt = second_attempt_resp.json()
    second = client.get(
        f"/api/v1/proposals/{second_attempt['proposalId']}", headers=_headers(client)
    ).json()
    keeps = [item for item in second["diffs"] if item["operation"] == "KEEP"]
    put = client.put(
        f"/api/v1/proposals/{second['proposalId']}",
        json={
            "proposalRevision": 1,
            "summary": second["summary"],
            "commands": [
                {
                    "operation": "KEEP",
                    "entityType": item["entityType"],
                    "targetId": item["targetId"],
                }
                for item in keeps
            ],
        },
        headers=_headers(client),
    )
    assert put.status_code == 200, put.text

    no_change = _confirm(client, put.json(), str(uuid.uuid4()))
    assert no_change.status_code == 422, no_change.text
    assert no_change.json()["error"]["code"] == "INVALID_PROPOSAL"
    assert no_change.json()["error"]["details"]["violations"][0]["code"] == "NO_EFFECTIVE_CHANGE"
    assert applied["status"] == "APPLIED"


def test_recovery_after_interrupted_process(
    app_client: tuple[TestClient, list[str]],
) -> None:
    client, emails = app_client
    _register(client, emails)
    goal, proposal = _goal_and_proposal(client)
    key = str(uuid.uuid4())
    confirmed = _confirm(client, proposal, key)
    assert confirmed.status_code == 200
    confirmation_id = confirmed.json()['confirmationId']

    factory = client.app.state.session_factory
    with session_scope(factory) as session:
        row = session.execute(
            select(ConfirmationExecution).where(
                ConfirmationExecution.idempotency_key == key
            )
        ).scalar_one()
        # Simulate a lost readback (process died after the business commit).
        session.execute(
            text("UPDATE confirmation_executions SET readback = NULL WHERE id = :id"),
            {"id": row.id},
        )
        session.commit()

    read_by_id = client.get(
        f"/api/v1/proposals/{proposal['proposalId']}/confirmations/{confirmation_id}",
        headers=_headers(client),
    )
    assert read_by_id.status_code == 200, read_by_id.text
    assert read_by_id.json()['status'] == 'APPLIED'
    assert read_by_id.json()['readback']['tasks']
    with TestClient(client.app) as other:
        _register(other, emails)
        forbidden = other.get(
            f"/api/v1/proposals/{proposal['proposalId']}/confirmations/{confirmation_id}",
            headers=_headers(other),
        )
        assert forbidden.status_code == 404

    read = client.get(
        f"/api/v1/proposals/{proposal['proposalId']}/confirmation",
        headers={**_headers(client), "Idempotency-Key": key},
    )
    assert read.status_code == 200, read.text
    assert read.json()["status"] == "APPLIED"
    assert read.json()["readback"]["tasks"]


def test_recheck_does_not_treat_later_goal_revision_as_original_readback(
    app_client: tuple[TestClient, list[str]],
) -> None:
    client, emails = app_client
    _register(client, emails)
    goal, proposal = _goal_and_proposal(client)
    key = str(uuid.uuid4())
    confirmed = _confirm(client, proposal, key).json()
    with session_scope(client.app.state.session_factory) as session:
        session.execute(
            text('UPDATE confirmation_executions SET readback = NULL WHERE idempotency_key = :key'),
            {'key': key},
        )
        session.commit()
    changed = client.patch(
        f"/api/v1/goals/{goal['goalId']}",
        json={'sourceVersion': confirmed['currentVersion'], 'title': 'Later edit'},
        headers=_headers(client),
    )
    assert changed.status_code == 200, changed.text
    check = client.get(
        f"/api/v1/proposals/{proposal['proposalId']}/confirmations/{confirmed['confirmationId']}",
        headers=_headers(client),
    )
    assert check.status_code == 202, check.text
    assert check.json()['status'] == 'RESULT_PENDING_CHECK'
    assert check.json()['readback'] is None


def test_expired_lease_without_lock_rolls_back(
    app_client: tuple[TestClient, list[str]],
) -> None:
    client, emails = app_client
    _register(client, emails)
    goal, proposal = _goal_and_proposal(client)
    key = str(uuid.uuid4())
    factory = client.app.state.session_factory

    with session_scope(factory) as session:
        proposal_row = session.execute(
            select(Proposal).where(Proposal.public_id == proposal["proposalId"])
        ).scalar_one()
        user_id = proposal_row.user_id
        session.add(
            ConfirmationExecution(
                user_id=user_id,
                proposal_id=proposal_row.id,
                operation="CONFIRM",
                idempotency_key=key,
                request_fingerprint="expired",
                request_body={**_body(proposal), "proposalId": proposal["proposalId"]},
                status="PROCESSING",
                lease_owner=str(uuid.uuid4()),
                lease_expires_at=datetime.now(UTC) - timedelta(minutes=5),
            )
        )
        session.commit()

    read = client.get(
        f"/api/v1/proposals/{proposal['proposalId']}/confirmation",
        headers={**_headers(client), "Idempotency-Key": key},
    )
    assert read.status_code == 200, read.text
    assert read.json()["status"] == "FAILED_ROLLED_BACK"
    assert read.json()["savedError"]["code"] == "CONFIRMATION_INTERRUPTED"
    assert _goal_revision(client, goal["goalId"]) == "sv-1"


def test_live_lock_reports_interrupted_uncertain(
    app_client: tuple[TestClient, list[str]],
) -> None:
    client, emails = app_client
    _register(client, emails)
    _goal, proposal = _goal_and_proposal(client)
    key = str(uuid.uuid4())
    factory = client.app.state.session_factory

    with session_scope(factory) as session:
        proposal_row = session.execute(
            select(Proposal).where(Proposal.public_id == proposal["proposalId"])
        ).scalar_one()
        proposal_id = proposal_row.id
        session.add(
            ConfirmationExecution(
                user_id=proposal_row.user_id,
                proposal_id=proposal_id,
                operation="CONFIRM",
                idempotency_key=key,
                request_fingerprint="expired",
                request_body={**_body(proposal), "proposalId": proposal["proposalId"]},
                status="PROCESSING",
                lease_owner=str(uuid.uuid4()),
                lease_expires_at=datetime.now(UTC) - timedelta(minutes=5),
            )
        )
        session.commit()

    lock_key = f"goalroute.confirm:{proposal_id}"
    engine = create_engine(os.environ["DATABASE_URL"])
    holder = engine.connect()
    try:
        holder.execute(text("SELECT pg_advisory_lock(hashtext(:k))"), {"k": lock_key})
        read = client.get(
            f"/api/v1/proposals/{proposal['proposalId']}/confirmation",
            headers={**_headers(client), "Idempotency-Key": key},
        )
        assert read.status_code == 202, read.text
        assert read.json()["status"] == "INTERRUPTED_UNCERTAIN"
        assert read.json()["retryAfterSeconds"] == 2
    finally:
        holder.execute(text("SELECT pg_advisory_unlock(hashtext(:k))"), {"k": lock_key})
        holder.close()
        engine.dispose()

    read_again = client.get(
        f"/api/v1/proposals/{proposal['proposalId']}/confirmation",
        headers={**_headers(client), "Idempotency-Key": key},
    )
    assert read_again.status_code == 200, read_again.text
    assert read_again.json()["status"] == "FAILED_ROLLED_BACK"


def test_concurrent_different_keys_apply_once(
    app_client: tuple[TestClient, list[str]],
) -> None:
    client, emails = app_client
    _register(client, emails)
    goal, proposal = _goal_and_proposal(client)
    factory = client.app.state.session_factory
    settings = client.app.state.settings
    email = emails[0]
    payload = ConfirmRequest.model_validate(_body(proposal))
    barrier = threading.Barrier(2)
    outcomes: list[tuple[str, object]] = []

    def worker(key: str) -> None:
        with session_scope(factory) as session:
            user = session.execute(
                select(User).where(User.email == email)
            ).scalar_one()
        barrier.wait()
        try:
            outcomes.append(("ok", run_confirmation(
                factory=factory,
                settings=settings,
                user=user,
                proposal_public_id=proposal["proposalId"],
                payload=payload,
                key=key,
            )))
        except Exception as exc:  # ApiError carries status/code
            outcomes.append(("err", exc))

    with ThreadPoolExecutor(max_workers=2) as pool:
        for key in (str(uuid.uuid4()), str(uuid.uuid4())):
            pool.submit(worker, key)
        pool.shutdown(wait=True)

    successes = [value for kind, value in outcomes if kind == "ok"]
    errors = [value for kind, value in outcomes if kind == "err"]
    assert len(successes) == 1
    assert len(errors) == 1
    assert getattr(errors[0], "code") in {
        "CONFIRMATION_IN_PROGRESS",
        "PROPOSAL_ALREADY_APPLIED",
    }
    assert _goal_revision(client, goal["goalId"]) == "sv-2"

    with session_scope(factory) as session:
        succeeded = session.execute(
            select(ConfirmationExecution).where(
                ConfirmationExecution.status == "SUCCEEDED",
                ConfirmationExecution.proposal_id
                == session.execute(
                    select(Proposal.id).where(
                        Proposal.public_id == proposal["proposalId"]
                    )
                ).scalar_one(),
            )
        ).scalars().all()
    assert len(succeeded) == 1


def test_concurrent_same_key_is_idempotent(
    app_client: tuple[TestClient, list[str]],
) -> None:
    client, emails = app_client
    _register(client, emails)
    goal, proposal = _goal_and_proposal(client)
    factory = client.app.state.session_factory
    settings = client.app.state.settings
    email = emails[0]
    payload = ConfirmRequest.model_validate(_body(proposal))
    key = str(uuid.uuid4())
    barrier = threading.Barrier(2)
    outcomes: list[object] = []

    def worker() -> None:
        with session_scope(factory) as session:
            user = session.execute(select(User).where(User.email == email)).scalar_one()
        barrier.wait()
        outcomes.append(
            run_confirmation(
                factory=factory,
                settings=settings,
                user=user,
                proposal_public_id=proposal["proposalId"],
                payload=payload,
                key=key,
            )
        )

    with ThreadPoolExecutor(max_workers=2) as pool:
        pool.submit(worker)
        pool.submit(worker)
        pool.shutdown(wait=True)

    assert len(outcomes) == 2
    for code, body in outcomes:
        assert code in {200, 202}
        assert body["status"] in {"APPLIED", "PROCESSING", "RESULT_PENDING_CHECK"}
    assert sum(1 for _code, body in outcomes if body["status"] == "APPLIED") >= 1
    assert _goal_revision(client, goal["goalId"]) == "sv-2"


def test_terminated_lock_holder_releases_lock_and_converges(
    app_client: tuple[TestClient, list[str]],
) -> None:
    """A killed confirmation backend must release the advisory lock.

    Seeds an expired-lease PROCESSING row, holds the confirmation advisory lock
    on a separate connection, observes INTERRUPTED_UNCERTAIN, then terminates
    that backend with pg_terminate_backend (real connection loss) and expects
    the recovery read to converge to FAILED_ROLLED_BACK without applying.
    """

    client, emails = app_client
    _register(client, emails)
    goal, proposal = _goal_and_proposal(client)
    key = str(uuid.uuid4())
    factory = client.app.state.session_factory

    with session_scope(factory) as session:
        proposal_row = session.execute(
            select(Proposal).where(Proposal.public_id == proposal["proposalId"])
        ).scalar_one()
        proposal_id = proposal_row.id
        session.add(
            ConfirmationExecution(
                user_id=proposal_row.user_id,
                proposal_id=proposal_id,
                operation="CONFIRM",
                idempotency_key=key,
                request_fingerprint="expired",
                request_body={**_body(proposal), "proposalId": proposal["proposalId"]},
                status="PROCESSING",
                lease_owner=str(uuid.uuid4()),
                lease_expires_at=datetime.now(UTC) - timedelta(minutes=5),
            )
        )
        session.commit()

    lock_key = f"goalroute.confirm:{proposal_id}"
    engine = create_engine(os.environ["DATABASE_URL"])
    holder = engine.connect()
    try:
        holder.execute(text("SELECT pg_advisory_lock(hashtext(:k))"), {"k": lock_key})
        backend_pid = holder.execute(text("SELECT pg_backend_pid()")).scalar_one()

        held = client.get(
            f"/api/v1/proposals/{proposal['proposalId']}/confirmation",
            headers={**_headers(client), "Idempotency-Key": key},
        )
        assert held.status_code == 202, held.text
        assert held.json()["status"] == "INTERRUPTED_UNCERTAIN"

        killer = engine.connect()
        try:
            killer.execute(
                text("SELECT pg_terminate_backend(:pid)"), {"pid": backend_pid}
            )
        finally:
            killer.close()
    finally:
        try:
            holder.close()
        except Exception:
            pass

    converged = client.get(
        f"/api/v1/proposals/{proposal['proposalId']}/confirmation",
        headers={**_headers(client), "Idempotency-Key": key},
    )
    engine.dispose()
    assert converged.status_code == 200, converged.text
    assert converged.json()["status"] == "FAILED_ROLLED_BACK"
    assert _goal_revision(client, goal["goalId"]) == "sv-1"


def test_confirm_applies_update_commands(
    app_client: tuple[TestClient, list[str]],
) -> None:
    """UPDATE commands must actually apply.

    `proposal.commands` only ever carries the six command keys from
    `planning.normalize_commands`; the pre-change snapshot for the audit trail
    has to be read back from the source snapshot. Before this was fixed the
    apply path raised `KeyError: 'before'` and aborted the whole transaction
    with a generic 503. The deterministic planner emits only KEEP and CREATE, so
    no other test could reach that branch.
    """

    client, emails = app_client
    _register(client, emails)
    goal, proposal = _goal_and_proposal(client)
    assert _confirm(client, proposal, str(uuid.uuid4())).status_code == 200

    attempt_resp = client.post(
        f"/api/v1/goals/{goal['goalId']}/planning-attempts",
        json={"clientRequestId": str(uuid.uuid4()), "mode": "ADJUSTMENT"},
        headers=_headers(client),
    )
    assert attempt_resp.status_code == 201, attempt_resp.text
    attempt = attempt_resp.json()
    second = client.get(
        f"/api/v1/proposals/{attempt['proposalId']}", headers=_headers(client)
    ).json()

    kept_tasks = [
        item
        for item in second["diffs"]
        if item["entityType"] == "TASK" and item["operation"] == "KEEP"
    ]
    assert kept_tasks, "the adjustment attempt must keep the existing tasks"
    target = kept_tasks[0]
    renamed = "改名后的任务标题"

    commands = []
    for item in second["diffs"]:
        if item["entityType"] == "TASK" and item["targetId"] == target["targetId"]:
            after = dict(item["after"])
            after["title"] = renamed
            commands.append(
                {
                    "operation": "UPDATE",
                    "entityType": "TASK",
                    "targetId": item["targetId"],
                    "after": after,
                    "reason": "rename for the regression test",
                }
            )
        elif item["operation"] == "CREATE":
            commands.append(
                {
                    "operation": "CREATE",
                    "entityType": item["entityType"],
                    "localRef": item["localRef"],
                    "after": dict(item["after"]),
                    "reason": item["reason"],
                }
            )
        else:
            commands.append(
                {
                    "operation": "KEEP",
                    "entityType": item["entityType"],
                    "targetId": item["targetId"],
                    "reason": item["reason"],
                }
            )

    put = client.put(
        f"/api/v1/proposals/{second['proposalId']}",
        json={
            "proposalRevision": second["proposalRevision"],
            "summary": second["summary"],
            "commands": commands,
        },
        headers=_headers(client),
    )
    assert put.status_code == 200, put.text
    updated_proposal = put.json()
    assert any(
        item["operation"] == "UPDATE" and item["entityType"] == "TASK"
        for item in updated_proposal["diffs"]
    )

    applied = _confirm(client, updated_proposal, str(uuid.uuid4()))
    assert applied.status_code == 200, applied.text
    assert applied.json()["status"] == "APPLIED"

    detail = client.get(f"/api/v1/goals/{goal['goalId']}", headers=_headers(client)).json()
    titles = {task["taskId"]: task["title"] for task in detail["tasks"]}
    assert titles[target["targetId"]] == renamed

    with session_scope(client.app.state.session_factory) as session:
        row = session.execute(
            text(
                "SELECT before_snapshot, after_snapshot FROM goal_audits "
                "WHERE entity_public_id = :entity AND operation = 'UPDATE'"
            ),
            {"entity": target["targetId"]},
        ).one()
    assert row[0]["title"] == target["after"]["title"]
    assert row[1]["title"] == renamed
