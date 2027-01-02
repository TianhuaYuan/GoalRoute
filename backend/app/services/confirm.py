"""Confirm Apply: idempotent registration, single confirmation transaction, recovery.

Contract §5.1 and 02 §5.2–§5.5 / 03 §6:
- the key is registered (PROCESSING) before any business validation;
- one confirmation transaction holds pg_try_advisory_xact_lock plus a 60 s,
  never-renewed lease (U-04);
- success writes business rows, audits, proposal APPLIED and SUCCEEDED atomically;
- failures are rolled back and then persisted as BUSINESS_FAILED / FAILED_ROLLED_BACK;
- readback happens in a new short session (ADR-0005), so a readback failure is
  202 RESULT_PENDING_CHECK, never a rollback.
"""

from __future__ import annotations

import hashlib
import json
import logging
import time
from datetime import UTC, date, datetime, timedelta
from typing import Any, cast
from uuid import uuid4

from sqlalchemy import select, text, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.core.db import session_scope
from app.core.errors import ApiError
from app.models.base import new_public_id
from app.models.entities import (
    ConfirmationExecution,
    Goal,
    GoalAudit,
    Proposal,
    Stage,
    Task,
    User,
)
from app.services.planning import (
    STAGE_FIELDS,
    TASK_FIELDS,
    capture_source,
    evaluate_commands,
    has_effective_change,
    normalize_commands,
)

logger = logging.getLogger(__name__)

# I-08: fixed templates. Never interpolate user input, model text, SQL or stacks.
SAFE_MESSAGES: dict[str, str] = {
    "INVALID_PROPOSAL": "The proposal cannot be applied to the current goal.",
    "OPERATION_NOT_SUPPORTED": "This operation is not supported in the prototype.",
    "PROPOSAL_NOT_PENDING": "The proposal is no longer pending review.",
    "PROPOSAL_ALREADY_APPLIED": "The proposal was already applied.",
    "PROPOSAL_REVISION_CONFLICT": "The proposal revision changed. Reload the proposal.",
    "PROPOSAL_SOURCE_VERSION_MISMATCH": (
        "The submitted sourceVersion does not match the reviewed proposal."
    ),
    "SOURCE_VERSION_CONFLICT": (
        "The goal changed after this proposal was captured. Generate a new proposal."
    ),
    "CONFIRMATION_CONTENT_MISMATCH": (
        "The submitted summary or commands differ from the stored draft."
    ),
    "CONFIRMATION_IN_PROGRESS": (
        "Another confirmation for this proposal is still in progress."
    ),
    "CONFIRMATION_INTERRUPTED": (
        "The previous confirmation was interrupted and its outcome is still being verified."
    ),
    "CONFIRMATION_FAILED": (
        "The confirmation failed and the rollback was verified."
    ),
    "IDEMPOTENCY_KEY_REUSED": (
        "This Idempotency-Key was already used with a different request body."
    ),
}

RETRY_AFTER_SECONDS = 2


def _message(code: str) -> str:
    return SAFE_MESSAGES.get(code, "The confirmation did not succeed.")


def request_fingerprint(body: dict[str, Any]) -> str:
    encoded = json.dumps(body, sort_keys=True, separators=(",", ":"), ensure_ascii=False)
    return hashlib.sha256(encoded.encode("utf-8")).hexdigest()


def canonical_body(payload) -> dict[str, Any]:
    return {
        "proposalRevision": payload.proposalRevision,
        "sourceVersion": payload.sourceVersion,
        "summary": payload.summary,
        "commands": normalize_commands(payload.commands),
    }


def _source_version(revision: int | None) -> str | None:
    return f"sv-{revision}" if revision is not None else None


def _elapsed_ms(started_at: float) -> int:
    return max(0, int(round((time.perf_counter() - started_at) * 1000)))


def _build_telemetry(
    row: ConfirmationExecution,
    *,
    idempotency_ms: int,
    lock_and_cas_ms: int,
    audit_ms: int,
    readback_ms: int,
    replayed: bool,
) -> dict[str, Any]:
    return {
        "idempotencyMs": max(0, int(idempotency_ms)),
        "lockAndCasMs": max(0, int(lock_and_cas_ms)),
        "auditMs": max(0, int(audit_ms)),
        "readbackMs": max(0, int(readback_ms)),
        "versionBefore": _source_version(row.source_version),
        "versionAfter": _source_version(row.current_version),
        "replayed": replayed,
    }


# --------------------------------------------------------------------------- #
# registration + replay
# --------------------------------------------------------------------------- #


def register(
    factory,
    user: User,
    proposal: Proposal,
    key: str,
    body: dict[str, Any],
    settings: Settings,
) -> tuple[ConfirmationExecution | None, int]:
    """Insert the PROCESSING row in its own short transaction.

    Returns (existing_row, execution_id). A unique-key hit returns the original
    row; the caller compares fingerprints (Contract §5.1.2).
    """

    now = datetime.now(UTC)
    fingerprint = request_fingerprint(body)
    with session_scope(factory) as session:
        row = ConfirmationExecution(
            user_id=user.id,
            proposal_id=proposal.id,
            operation="CONFIRM",
            idempotency_key=key,
            request_fingerprint=fingerprint,
            request_body=body,
            status="PROCESSING",
            lease_owner=str(uuid4()),
            lease_expires_at=now + timedelta(seconds=settings.confirmation_lease_seconds),
        )
        session.add(row)
        try:
            session.commit()
        except IntegrityError:
            session.rollback()
            existing = session.execute(
                select(ConfirmationExecution).where(
                    ConfirmationExecution.user_id == user.id,
                    ConfirmationExecution.proposal_id == proposal.id,
                    ConfirmationExecution.operation == "CONFIRM",
                    ConfirmationExecution.idempotency_key == key,
                )
            ).scalar_one_or_none()
            if existing is None:
                raise
            if existing.request_fingerprint != fingerprint:
                raise ApiError(
                    409,
                    "IDEMPOTENCY_KEY_REUSED",
                    _message("IDEMPOTENCY_KEY_REUSED"),
                ) from None
            return existing, existing.id
        session.refresh(row)
        return None, row.id


def _load_row(session: Session, row_id: int) -> ConfirmationExecution:
    session.expire_all()
    return cast(ConfirmationExecution, session.get(ConfirmationExecution, row_id))


def _row_result(
    row: ConfirmationExecution,
    replayed: bool,
    settings: Settings,
    *,
    telemetry: dict[str, Any] | None = None,
) -> dict[str, Any]:
    status_map = {
        "PROCESSING": "PROCESSING",
        "SUCCEEDED": "APPLIED" if row.readback else "RESULT_PENDING_CHECK",
        "BUSINESS_FAILED": "BUSINESS_FAILED",
        "FAILED_ROLLED_BACK": "FAILED_ROLLED_BACK",
        "INTERRUPTED_UNCERTAIN": "INTERRUPTED_UNCERTAIN",
    }
    body: dict[str, Any] = {
        "confirmationId": row.public_id,
        "proposalId": row.request_body.get("proposalId") if row.request_body else None,
        "status": status_map[row.status],
        "replayed": replayed,
        "appliedAt": row.applied_at,
        "sourceVersion": _source_version(row.source_version),
        "currentVersion": _source_version(row.current_version),
        "appliedEntities": row.applied_entities,
        "savedError": (
            {
                "code": row.saved_error_code,
                "message": row.saved_error_message,
                "details": row.saved_error_details,
            }
            if row.saved_error_code
            else None
        ),
        "readback": row.readback,
    }
    if telemetry is not None:
        body["telemetry"] = telemetry
    if row.status in {"PROCESSING", "INTERRUPTED_UNCERTAIN"} or (
        row.status == "SUCCEEDED" and not row.readback
    ):
        body["retryAfterSeconds"] = RETRY_AFTER_SECONDS
    return body


def _status_code_for(body: dict[str, Any]) -> int:
    if body["status"] == "APPLIED":
        return 200
    if body["status"] in {"BUSINESS_FAILED", "FAILED_ROLLED_BACK"}:
        return 200
    return 202


def _error_from_row(row: ConfirmationExecution, replayed: bool) -> ApiError:
    details = dict(row.saved_error_details or {})
    details["replayed"] = replayed
    return ApiError(
        row.http_status or 500,
        row.saved_error_code or "CONFIRMATION_FAILED",
        row.saved_error_message or _message("CONFIRMATION_FAILED"),
        details=details,
    )


# --------------------------------------------------------------------------- #
# recovery (02 §5.5, 03 §6.3)
# --------------------------------------------------------------------------- #


def recover(factory, row_id: int, settings: Settings) -> ConfirmationExecution:
    """Converge an interrupted/expired execution without rerunning business writes."""

    with session_scope(factory) as session:
        row = session.get(ConfirmationExecution, row_id)
        if row is None:
            raise ApiError(404, "RESOURCE_NOT_FOUND", "The confirmation does not exist.")
        if row.status not in {"PROCESSING", "INTERRUPTED_UNCERTAIN"}:
            return row
        now = datetime.now(UTC)
        if row.status == "PROCESSING" and row.lease_expires_at >= now:
            return row  # the original executor may still be alive

        locked = session.execute(
            text("SELECT pg_try_advisory_xact_lock(hashtext(:key))"),
            {"key": f"goalroute.confirm:{row.proposal_id}"},
        ).scalar()
        if not locked:
            session.execute(
                update(ConfirmationExecution)
                .where(
                    ConfirmationExecution.id == row.id,
                    ConfirmationExecution.status.in_(("PROCESSING", "INTERRUPTED_UNCERTAIN")),
                )
                .values(status="INTERRUPTED_UNCERTAIN", updated_at=now)
            )
            session.commit()
            return _load_row(session, row.id)

        succeeded = session.execute(
            select(ConfirmationExecution).where(
                ConfirmationExecution.proposal_id == row.proposal_id,
                ConfirmationExecution.status == "SUCCEEDED",
            )
        ).scalar_one_or_none()

        if succeeded is not None:
            # A different key already committed this proposal. §5.5 says this
            # row "converges to SUCCEEDED", but the partial unique index in §3.9
            # forbids two SUCCEEDED rows per proposal; report the already-applied
            # outcome instead of inventing a second success marker.
            session.execute(
                update(ConfirmationExecution)
                .where(ConfirmationExecution.id == row.id)
                .values(
                    status="BUSINESS_FAILED",
                    http_status=409,
                    saved_error_code="PROPOSAL_ALREADY_APPLIED",
                    saved_error_message=_message("PROPOSAL_ALREADY_APPLIED"),
                    saved_error_details={
                        "proposalId": row.request_body.get("proposalId") if row.request_body else None
                    },
                    updated_at=now,
                )
            )
        else:
            session.execute(
                update(ConfirmationExecution)
                .where(ConfirmationExecution.id == row.id)
                .values(
                    status="FAILED_ROLLED_BACK",
                    http_status=503,
                    saved_error_code="CONFIRMATION_INTERRUPTED",
                    saved_error_message=_message("CONFIRMATION_INTERRUPTED"),
                    saved_error_details={},
                    updated_at=now,
                )
            )
        session.commit()
        return _load_row(session, row.id)


# --------------------------------------------------------------------------- #
# main confirmation path
# --------------------------------------------------------------------------- #


def run_confirmation(
    *,
    factory,
    settings: Settings,
    user: User,
    proposal_public_id: str,
    payload,
    key: str,
) -> tuple[int, dict[str, Any]]:
    body = canonical_body(payload)
    body["proposalId"] = proposal_public_id

    with session_scope(factory) as session:
        proposal = session.execute(
            select(Proposal).where(
                Proposal.public_id == proposal_public_id, Proposal.user_id == user.id
            )
        ).scalar_one_or_none()
        if proposal is None:
            raise ApiError(404, "RESOURCE_NOT_FOUND", "The proposal does not exist.")
        proposal_id = proposal.id

    t_idempotency = time.perf_counter()
    existing_row, execution_id = register(factory, user, proposal, key, body, settings)
    idempotency_ms = _elapsed_ms(t_idempotency)
    if existing_row is not None:
        return replay(factory, settings, existing_row.id, idempotency_ms=idempotency_ms)

    lock_and_cas_ms = 0
    audit_ms = 0
    failure: ApiError | None = None
    try:
        with session_scope(factory) as session:
            t_lock_cas = time.perf_counter()
            locked = session.execute(
                text("SELECT pg_try_advisory_xact_lock(hashtext(:key))"),
                {"key": f"goalroute.confirm:{proposal_id}"},
            ).scalar()
            if not locked:
                raise ApiError(
                    409, "CONFIRMATION_IN_PROGRESS", _message("CONFIRMATION_IN_PROGRESS")
                )

            proposal = session.execute(
                select(Proposal).where(Proposal.id == proposal_id).with_for_update()
            ).scalar_one()

            if proposal.status == "APPLIED":
                raise ApiError(
                    409, "PROPOSAL_ALREADY_APPLIED", _message("PROPOSAL_ALREADY_APPLIED")
                )
            if proposal.status != "PENDING_REVIEW":
                raise ApiError(409, "PROPOSAL_NOT_PENDING", _message("PROPOSAL_NOT_PENDING"))
            if proposal.proposal_revision != payload.proposalRevision:
                raise ApiError(
                    409, "PROPOSAL_REVISION_CONFLICT", _message("PROPOSAL_REVISION_CONFLICT")
                )
            if payload.sourceVersion != _source_version(proposal.source_version):
                raise ApiError(
                    409,
                    "PROPOSAL_SOURCE_VERSION_MISMATCH",
                    _message("PROPOSAL_SOURCE_VERSION_MISMATCH"),
                )
            if body["summary"] != proposal.summary or body["commands"] != proposal.commands:
                raise ApiError(
                    409,
                    "CONFIRMATION_CONTENT_MISMATCH",
                    _message("CONFIRMATION_CONTENT_MISMATCH"),
                )

            goal = session.execute(
                select(Goal)
                .where(Goal.id == proposal.goal_id, Goal.user_id == user.id)
                .with_for_update()
            ).scalar_one()
            if goal.revision != proposal.source_version:
                raise ApiError(
                    409, "SOURCE_VERSION_CONFLICT", _message("SOURCE_VERSION_CONFLICT")
                )
            if not has_effective_change(proposal.commands):
                raise ApiError(
                    422,
                    "INVALID_PROPOSAL",
                    _message("INVALID_PROPOSAL"),
                    details={
                        "violations": [
                            {
                                "path": "commands",
                                "code": "NO_EFFECTIVE_CHANGE",
                                "message": "The proposal has no effective change.",
                            }
                        ]
                    },
                )

            current = capture_source(session, goal)
            # Re-check against the CURRENT goal state, including the weekly
            # capacity (Q1, D-2026-11-16-01): a proposal generated under a
            # higher weeklyAvailableMinutes is rejected here after the user
            # lowered it, before any row is written.
            diffs = evaluate_commands(
                proposal.commands, current,
                weekly_capacity=goal.weekly_available_minutes,
            )
            _ = diffs  # validation only; the stored diffs stay untouched

            applied_entities, pending_audits = _apply_commands(
                session, goal, proposal, execution_id, current
            )

            bumped = cast(Any, session.execute(
                update(Goal)
                .where(Goal.id == goal.id, Goal.revision == proposal.source_version)
                .values(revision=Goal.revision + 1, updated_at=datetime.now(UTC))
            )).rowcount
            if bumped != 1:
                raise ApiError(
                    409, "SOURCE_VERSION_CONFLICT", _message("SOURCE_VERSION_CONFLICT")
                )
            lock_and_cas_ms = _elapsed_ms(t_lock_cas)

            t_audit = time.perf_counter()
            if pending_audits:
                session.add_all(pending_audits)
                session.flush()

            now = datetime.now(UTC)
            session.execute(
                update(Proposal)
                .where(Proposal.id == proposal.id, Proposal.status == "PENDING_REVIEW")
                .values(status="APPLIED", decided_at=now, updated_at=now)
            )

            session.execute(
                update(ConfirmationExecution)
                .where(
                    ConfirmationExecution.id == execution_id,
                    ConfirmationExecution.status == "PROCESSING",
                )
                .values(
                    status="SUCCEEDED",
                    applied_at=now,
                    source_version=proposal.source_version,
                    current_version=proposal.source_version + 1,
                    applied_entities=applied_entities,
                    executor_backend_pid=session.execute(
                        text("SELECT pg_backend_pid()")
                    ).scalar(),
                    updated_at=now,
                )
            )
            session.commit()
            audit_ms = _elapsed_ms(t_audit)
    except ApiError as exc:
        failure = exc
    except Exception:
        # The row still records FAILED_ROLLED_BACK, but a 503 with no cause is
        # undebuggable. Log the exception type and message (never user data).
        logger.exception(
            "confirmation apply failed and rolled back",
            extra={"execution_id": execution_id},
        )
        failure = ApiError(503, "CONFIRMATION_FAILED", _message("CONFIRMATION_FAILED"))

    if failure is not None:
        _persist_failure(factory, execution_id, failure)
        raise failure

    return _finalise(
        factory,
        settings,
        execution_id,
        idempotency_ms=idempotency_ms,
        lock_and_cas_ms=lock_and_cas_ms,
        audit_ms=audit_ms,
    )


def _persist_failure(factory, execution_id: int, failure: ApiError) -> None:
    status = "BUSINESS_FAILED" if failure.status_code < 500 else "FAILED_ROLLED_BACK"
    details = failure.details if isinstance(failure.details, dict) else {}
    with session_scope(factory) as session:
        session.execute(
            update(ConfirmationExecution)
            .where(
                ConfirmationExecution.id == execution_id,
                ConfirmationExecution.status == "PROCESSING",
            )
            .values(
                status=status,
                http_status=failure.status_code,
                saved_error_code=failure.code,
                saved_error_message=failure.message[:300],
                saved_error_details=details,
                updated_at=datetime.now(UTC),
            )
        )
        session.commit()


def _apply_commands(
    session: Session,
    goal: Goal,
    proposal: Proposal,
    execution_id: int,
    current: dict[str, Any],
) -> tuple[list[dict[str, Any]], list[GoalAudit]]:
    stage_rows = {
        row.public_id: row
        for row in session.execute(select(Stage).where(Stage.goal_id == goal.id)).scalars()
    }
    task_rows = {
        row.public_id: row
        for row in session.execute(select(Task).where(Task.goal_id == goal.id)).scalars()
    }
    # `proposal.commands` only ever carries the six command keys — `before` is not
    # one of them (planning.normalize_commands). The pre-change snapshot for the
    # audit trail therefore has to come from the source snapshot captured at the
    # start of the transaction, not from the command itself.
    before_stages = {item["stageId"]: item for item in current["stages"]}
    before_tasks = {item["taskId"]: item for item in current["tasks"]}
    created_stages: dict[str, Stage] = {}
    created_tasks: dict[str, Task] = {}
    applied: list[dict[str, Any]] = []
    audits: list[GoalAudit] = []
    now = datetime.now(UTC)
    before_revision = proposal.source_version
    after_revision = proposal.source_version + 1

    def audit(
        entity_type: str,
        entity_public_id: str,
        operation: str,
        before: dict | None,
        after: dict | None,
        reason: str | None,
    ) -> None:
        audits.append(
            GoalAudit(
                user_id=goal.user_id,
                goal_id=goal.id,
                entity_type=entity_type,
                entity_public_id=entity_public_id,
                operation=operation,
                before_snapshot=before,
                after_snapshot=after,
                reason=reason,
                source_version_before=before_revision,
                source_version_after=after_revision,
                proposal_id=proposal.id,
                confirmation_id=execution_id,
                actor="CONFIRMATION",
            )
        )

    for command in proposal.commands:
        if command["entityType"] != "STAGE":
            continue
        after = command["after"]
        if command["operation"] == "CREATE":
            stage = Stage(
                public_id=new_public_id(),
                goal_id=goal.id,
                title=after["title"],
                order_index=after["order"],
            )
            session.add(stage)
            session.flush()
            created_stages[command["localRef"]] = stage
            stage_rows[stage.public_id] = stage
            applied.append(
                {
                    "entityType": "STAGE",
                    "operation": "CREATE",
                    "targetId": stage.public_id,
                    "localRef": command["localRef"],
                }
            )
            audit("STAGE", stage.public_id, "CREATE", None, after, command["reason"])
        elif command["operation"] == "UPDATE":
            stage = stage_rows[command["targetId"]]
            before = {key: before_stages[command["targetId"]][key] for key in STAGE_FIELDS}
            stage.title = after["title"]
            stage.order_index = after["order"]
            stage.updated_at = now
            applied.append(
                {
                    "entityType": "STAGE",
                    "operation": "UPDATE",
                    "targetId": stage.public_id,
                }
            )
            audit("STAGE", stage.public_id, "UPDATE", before, after, command["reason"])

    session.flush()

    for command in proposal.commands:
        if command["entityType"] != "TASK" or command["operation"] != "CREATE":
            continue
        after = command["after"]
        stage = _resolve_stage(after["stageRef"], stage_rows, created_stages)
        task = Task(
            public_id=new_public_id(),
            goal_id=goal.id,
            stage_id=stage.id,
            parent_task_id=None,
            title=after["title"],
            status=after["status"],
            due_date=_parse_date(after["dueDate"]),
            priority=after["priority"],
            planned_minutes=after["plannedMinutes"],
            completion_criteria=after["completionCriteria"],
            completed_at=now if after["status"] == "COMPLETED" else None,
        )
        session.add(task)
        session.flush()
        created_tasks[command["localRef"]] = task
        task_rows[task.public_id] = task
        applied.append(
            {
                "entityType": "TASK",
                "operation": "CREATE",
                "targetId": task.public_id,
                "localRef": command["localRef"],
            }
        )
        audit("TASK", task.public_id, "CREATE", None, after, command["reason"])

    for command in proposal.commands:
        if command["entityType"] != "TASK" or command["operation"] != "CREATE":
            continue
        parent_ref = command["after"]["parentTaskRef"]
        if parent_ref is None:
            continue
        parent = task_rows.get(parent_ref) or created_tasks[parent_ref]
        task = created_tasks[command["localRef"]]
        task.parent_task_id = parent.id

    session.flush()

    for command in proposal.commands:
        if command["entityType"] != "TASK" or command["operation"] != "UPDATE":
            continue
        after = command["after"]
        task = task_rows[command["targetId"]]
        before = {key: before_tasks[command["targetId"]][key] for key in TASK_FIELDS}
        stage = _resolve_stage(after["stageRef"], stage_rows, created_stages)
        task.title = after["title"]
        task.stage_id = stage.id
        parent_task = task_rows.get(after["parentTaskRef"]) or created_tasks.get(after["parentTaskRef"])
        task.parent_task_id = (
            cast(Task, parent_task).id if after["parentTaskRef"] is not None else None
        )
        task.status = after["status"]
        task.due_date = _parse_date(after["dueDate"])
        task.priority = after["priority"]
        task.planned_minutes = after["plannedMinutes"]
        task.completion_criteria = after["completionCriteria"]
        if after["status"] == "COMPLETED" and task.completed_at is None:
            task.completed_at = now
        task.updated_at = now
        applied.append(
            {"entityType": "TASK", "operation": "UPDATE", "targetId": task.public_id}
        )
        audit("TASK", task.public_id, "UPDATE", before, after, command["reason"])

    session.flush()
    return applied, audits


def _resolve_stage(
    ref: str,
    stage_rows: dict[str, Stage],
    created: dict[str, Stage],
) -> Stage:
    stage = stage_rows.get(ref) or created.get(ref)
    if stage is None:
        raise ApiError(422, "INVALID_PROPOSAL", _message("INVALID_PROPOSAL"))
    return stage


def _parse_date(value: str | None) -> date | None:
    return date.fromisoformat(value) if value is not None else None


def _finalise(
    factory,
    settings: Settings,
    execution_id: int,
    *,
    idempotency_ms: int = 0,
    lock_and_cas_ms: int = 0,
    audit_ms: int = 0,
) -> tuple[int, dict[str, Any]]:
    """Read back in a new short session and backfill the stored readback."""

    t_readback = time.perf_counter()
    readback: dict[str, Any] | None = None
    try:
        with session_scope(factory) as session:
            row = cast(ConfirmationExecution, session.get(ConfirmationExecution, execution_id))
            proposal = cast(Proposal, session.get(Proposal, row.proposal_id))
            goal = cast(Goal, session.get(Goal, proposal.goal_id))
            fresh = capture_source(session, goal)
            readback = {
                "goalId": goal.public_id,
                "stages": fresh["stages"],
                "tasks": fresh["tasks"],
            }
            if goal.revision != (row.current_version or 0):
                readback = None
            elif not all(
                any(item["stageId"] == entity["targetId"] for item in fresh["stages"])
                or any(item["taskId"] == entity["targetId"] for item in fresh["tasks"])
                for entity in (row.applied_entities or [])
                if entity["operation"] in {"CREATE", "UPDATE"}
            ):
                readback = None
            if readback is not None:
                session.execute(
                    update(ConfirmationExecution)
                    .where(ConfirmationExecution.id == row.id)
                    .values(readback=readback, updated_at=datetime.now(UTC))
                )
                session.commit()
    except Exception:
        readback = None
    readback_ms = _elapsed_ms(t_readback)

    with session_scope(factory) as session:
        row = _load_row(session, execution_id)
        telemetry = _build_telemetry(
            row,
            idempotency_ms=idempotency_ms,
            lock_and_cas_ms=lock_and_cas_ms,
            audit_ms=audit_ms,
            readback_ms=readback_ms,
            replayed=False,
        )
        result = _row_result(row, replayed=False, settings=settings, telemetry=telemetry)
        return _status_code_for(result), result


def _backfill_readback(factory, execution_id: int) -> None:
    with session_scope(factory) as session:
        row = session.get(ConfirmationExecution, execution_id)
        if row is None or row.status != "SUCCEEDED" or row.readback:
            return
        proposal = cast(Proposal, session.get(Proposal, row.proposal_id))
        goal = cast(Goal, session.get(Goal, proposal.goal_id))
        fresh = capture_source(session, goal)
        if goal.revision != row.current_version:
            return
        session.execute(
            update(ConfirmationExecution)
            .where(ConfirmationExecution.id == execution_id)
            .values(
                readback={
                    "goalId": goal.public_id,
                    "stages": fresh["stages"],
                    "tasks": fresh["tasks"],
                },
                updated_at=datetime.now(UTC),
            )
        )
        session.commit()


def replay(
    factory,
    settings: Settings,
    execution_id: int,
    *,
    idempotency_ms: int = 0,
) -> tuple[int, dict[str, Any]]:
    t_lookup = time.perf_counter()
    with session_scope(factory) as session:
        row = session.get(ConfirmationExecution, execution_id)
        if row is None:
            raise ApiError(404, "RESOURCE_NOT_FOUND", "The confirmation does not exist.")
        needs_recovery = row.status in {"PROCESSING", "INTERRUPTED_UNCERTAIN"}
        needs_readback = row.status == "SUCCEEDED" and not row.readback

    if needs_recovery:
        row = recover(factory, execution_id, settings)
        if row.status == "BUSINESS_FAILED":
            raise _error_from_row(row, replayed=True)

    t_readback = time.perf_counter()
    if needs_readback:
        _backfill_readback(factory, execution_id)

    with session_scope(factory) as session:
        row = _load_row(session, execution_id)
    readback_ms = _elapsed_ms(t_readback)
    total_idempotency_ms = idempotency_ms if idempotency_ms > 0 else _elapsed_ms(t_lookup)

    telemetry = _build_telemetry(
        row,
        idempotency_ms=total_idempotency_ms,
        lock_and_cas_ms=0,
        audit_ms=0,
        readback_ms=readback_ms,
        replayed=True,
    )
    result = _row_result(row, replayed=True, settings=settings, telemetry=telemetry)
    if result["status"] in {"BUSINESS_FAILED", "FAILED_ROLLED_BACK"}:
        raise _error_from_row(row, replayed=True)
    return _status_code_for(result), result


def get_confirmation(factory, settings: Settings, execution_id: int) -> tuple[int, dict[str, Any]]:
    with session_scope(factory) as session:
        row = session.get(ConfirmationExecution, execution_id)
        if row is None:
            raise ApiError(404, "RESOURCE_NOT_FOUND", "The confirmation does not exist.")
        needs_recovery = row.status in {"PROCESSING", "INTERRUPTED_UNCERTAIN"}
        needs_readback = row.status == "SUCCEEDED" and not row.readback

    if needs_recovery:
        recover(factory, execution_id, settings)
    t_readback = time.perf_counter()
    if needs_readback:
        _backfill_readback(factory, execution_id)

    with session_scope(factory) as session:
        row = _load_row(session, execution_id)
    readback_ms = _elapsed_ms(t_readback)

    telemetry = _build_telemetry(
        row,
        idempotency_ms=0,
        lock_and_cas_ms=0,
        audit_ms=0,
        readback_ms=readback_ms,
        replayed=False,
    )
    result = _row_result(row, replayed=False, settings=settings, telemetry=telemetry)
    return _status_code_for(result), result
