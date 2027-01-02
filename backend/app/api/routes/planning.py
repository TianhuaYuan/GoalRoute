"""Planning attempts (Contract §3.2, §5; runtime design 03 §3–§5).

Generation runs inside the same bounded HTTP request through a pluggable
provider (`app.services.providers`). The default is the deterministic local
planner, so the chain works without a model key; `MODEL_PROVIDER=openai`
enables any OpenAI-compatible endpoint. Provider failures fall back to the
deterministic planner (see `MODEL_OUTPUT_INVALID` only when even that fails).
Failure codes stay internal (no new public codes, I-03 pending).
"""

from __future__ import annotations

import hashlib
import json
import logging
import time
from datetime import UTC, datetime, timedelta
from typing import Any, cast
from uuid import uuid4

from fastapi import APIRouter, Depends, Request
from fastapi.encoders import jsonable_encoder
from fastapi.responses import JSONResponse
from sqlalchemy import select, text, update
from sqlalchemy.exc import IntegrityError

from app.api.deps import require_user_with_csrf
from app.core.config import Settings
from app.core.db import session_scope
from app.core.errors import ApiError
from app.models.entities import Goal, PlanningAttempt, PlanningTrace, Proposal, User
from app.schemas.proposals import (
    AttemptFailure,
    AttemptMode,
    AttemptStatus,
    GenerationAttemptOut,
    PlanningAttemptRequest,
    PlanningTraceOut,
    PlanningTraceStepOut,
)
from app.services.model_settings import runtime_settings
from app.services.planning import capture_recent_execution_logs, capture_source
from app.services.providers import PlanningDeadlineExceeded, PlanningStopped, generate_plan

router = APIRouter(prefix="/goals/{goalId}/planning-attempts", tags=["planning"])

logger = logging.getLogger(__name__)

NOT_FOUND = "The goal or attempt does not exist."
CONFLICT = "The same clientRequestId was used with a different request."


def _fingerprint(mode: str, client_request_id: str, intent: str | None) -> str:
    payload = {"clientRequestId": client_request_id, "intent": intent or "", "mode": mode}
    encoded = json.dumps(payload, sort_keys=True, separators=(",", ":"), ensure_ascii=False)
    return hashlib.sha256(encoded.encode("utf-8")).hexdigest()


def _owner(request: Request) -> str:
    return request.app.state.executor_owner


def _attempt_out(
    session, attempt: PlanningAttempt, goal: Goal
) -> GenerationAttemptOut:
    proposal = session.execute(
        select(Proposal).where(Proposal.attempt_id == attempt.id)
    ).scalar_one_or_none()
    return GenerationAttemptOut(
        attemptId=attempt.public_id,
        goalId=goal.public_id,
        clientRequestId=attempt.client_request_id,
        mode=cast(AttemptMode, attempt.mode),
        status=cast(AttemptStatus, attempt.status),
        proposalId=proposal.public_id if proposal is not None else None,
        startedAt=attempt.started_at,
        deadlineAt=attempt.deadline_at,
        finishedAt=attempt.finished_at,
        failure=(
            AttemptFailure(code=attempt.failure_code, message=attempt.failure_message or "")
            if attempt.failure_code
            else None
        ),
    )


def _converge(
    session, attempt: PlanningAttempt, settings: Settings, *, deadline_passed: bool = False
) -> None:
    """Close a stale RUNNING attempt without rerunning generation (03 §3.3).

    ``deadline_passed`` carries the in-request monotonic overrun (P-2026-11-08-01);
    callers that converge an attempt seen in an earlier request keep the default
    and stay on the persisted absolute ``deadline_at``.
    """

    if attempt.status != "RUNNING":
        return
    now = datetime.now(UTC)
    if attempt.cancel_requested_at is not None:
        session.execute(
            update(PlanningAttempt)
            .where(PlanningAttempt.id == attempt.id, PlanningAttempt.status == "RUNNING")
            .values(status="CANCELLED", finished_at=now)
        )
    elif deadline_passed or now >= attempt.deadline_at:
        session.execute(
            update(PlanningAttempt)
            .where(PlanningAttempt.id == attempt.id, PlanningAttempt.status == "RUNNING")
            .values(status="TIMED_OUT", finished_at=now)
        )
    elif attempt.lease_expires_at < now:
        taken = session.execute(
            update(PlanningAttempt)
            .where(
                PlanningAttempt.id == attempt.id,
                PlanningAttempt.status == "RUNNING",
                PlanningAttempt.lease_expires_at < now,
            )
            .values(
                executor_owner=uuid4(),
                executor_epoch=PlanningAttempt.executor_epoch + 1,
                lease_expires_at=now + timedelta(seconds=settings.attempt_lease_seconds),
            )
        ).rowcount
        if taken == 1:
            session.execute(
                update(PlanningAttempt)
                .where(PlanningAttempt.id == attempt.id, PlanningAttempt.status == "RUNNING")
                .values(
                    status="FAILED",
                    failure_code="INTERRUPTED",
                    failure_message="Generation was interrupted before it finished.",
                    finished_at=now,
                )
            )
    session.commit()
    session.refresh(attempt)


def _load_goal(session, goal_public_id: str, user: User) -> Goal:
    goal = session.execute(
        select(Goal).where(Goal.public_id == goal_public_id, Goal.user_id == user.id)
    ).scalar_one_or_none()
    if goal is None:
        raise ApiError(404, "RESOURCE_NOT_FOUND", NOT_FOUND)
    return goal


def _load_attempt(session, goal: Goal, attempt_public_id: str) -> PlanningAttempt:
    attempt = session.execute(
        select(PlanningAttempt).where(
            PlanningAttempt.public_id == attempt_public_id,
            PlanningAttempt.goal_id == goal.id,
            PlanningAttempt.user_id == goal.user_id,
        ).execution_options(populate_existing=True)
    ).scalar_one_or_none()
    if attempt is None:
        raise ApiError(404, "RESOURCE_NOT_FOUND", NOT_FOUND)
    return attempt


def _find_by_request_id(session, goal: Goal, client_request_id: str) -> PlanningAttempt | None:
    return session.execute(
        select(PlanningAttempt).where(
            PlanningAttempt.goal_id == goal.id,
            PlanningAttempt.client_request_id == client_request_id,
        )
    ).scalar_one_or_none()


def _trace_step(
    step: str,
    status: str,
    started: float,
    provider: str | None,
    detail: dict[str, Any] | None = None,
) -> dict[str, Any]:
    return {
        "step": step,
        "status": status,
        "provider": provider,
        "durationMs": max(0, int((time.perf_counter() - started) * 1000)),
        "detail": detail or {},
    }


TRACE_PROVIDER_MAX = 32


def _trace_provider(item: dict[str, Any]) -> tuple[str | None, dict[str, Any]]:
    """Split a provider label into the bounded name plus its fallback reason.

    `planning_traces.provider` is capped at 32 characters, while the proposal
    summary carries labels like `deterministic(fallback=INVALID_PROPOSAL)`.
    Writing that label straight into the column raised a CheckViolation and,
    because the whole batch commits at once, silently dropped every step of the
    trace. The name goes to the column, the reason goes to `detail`.
    """

    detail = dict(item.get("detail") or {})
    raw = item.get("provider")
    if not raw:
        return None, detail
    label = str(raw)
    if "(" in label:
        base, _, rest = label.partition("(")
        inner = rest.rstrip(")").strip()
        reason = inner.partition("=")[2] if "=" in inner else inner
        if reason:
            detail.setdefault("fallbackReason", reason)
        label = base
    label = label.strip()[:TRACE_PROVIDER_MAX]
    return (label or None), detail


def _persist_trace(
    session, user: User, goal: Goal, attempt: PlanningAttempt, trace: list[dict[str, Any]]
) -> None:
    """Best-effort append of pipeline observations; never blocks generation."""

    if not trace:
        return
    try:
        rows = []
        for index, item in enumerate(trace, start=1):
            provider, detail = _trace_provider(item)
            rows.append(
                PlanningTrace(
                    user_id=user.id,
                    goal_id=goal.id,
                    attempt_id=attempt.id,
                    sequence=index,
                    step=str(item["step"])[:32],
                    status=str(item["status"]),
                    provider=provider,
                    duration_ms=int(item.get("durationMs") or 0),
                    detail=detail,
                )
            )
        session.add_all(rows)
        session.commit()
    except Exception:  # noqa: BLE001 - observability must not fail the request
        session.rollback()
        logger.warning("planning trace persist failed", exc_info=True)


def _attempt_response(out: GenerationAttemptOut, status_code: int) -> JSONResponse:
    return JSONResponse(status_code=status_code, content=jsonable_encoder(out))


@router.post("", status_code=201, response_model=GenerationAttemptOut)
def create_attempt(
    goalId: str,
    payload: PlanningAttemptRequest,
    request: Request,
    user: User = Depends(require_user_with_csrf),
):
    settings: Settings = request.app.state.settings
    factory = request.app.state.session_factory
    client_request_id = str(payload.clientRequestId)
    fingerprint = _fingerprint(payload.mode, client_request_id, payload.intent)

    with session_scope(factory) as session:
        goal = _load_goal(session, goalId, user)

        existing = _find_by_request_id(session, goal, client_request_id)
        if existing is not None:
            if existing.request_fingerprint != fingerprint:
                raise ApiError(409, "GENERATION_REQUEST_CONFLICT", CONFLICT)
            _converge(session, existing, settings)
            return _attempt_response(_attempt_out(session, existing, goal), 200)

        now = datetime.now(UTC)
        monotonic_started = time.monotonic()
        deadline = now + timedelta(seconds=settings.planning_deadline_seconds)
        attempt = PlanningAttempt(
            user_id=user.id,
            goal_id=goal.id,
            client_request_id=client_request_id,
            request_fingerprint=fingerprint,
            mode=payload.mode,
            status="RUNNING",
            source_version=goal.revision,
            started_at=now,
            deadline_at=deadline,
            executor_owner=_owner(request),
            executor_epoch=1,
            lease_expires_at=min(
                now + timedelta(seconds=settings.attempt_lease_seconds), deadline
            ),
        )
        session.add(attempt)
        try:
            session.commit()
        except IntegrityError:
            session.rollback()
            existing = _find_by_request_id(session, goal, client_request_id)
            if existing is None or existing.request_fingerprint != fingerprint:
                raise ApiError(409, "GENERATION_REQUEST_CONFLICT", CONFLICT) from None
            _converge(session, existing, settings)
            return _attempt_response(_attempt_out(session, existing, goal), 200)
        session.refresh(attempt)

        # Pluggable provider (mock/deterministic by default) with fallback.
        trace: list[dict[str, Any]] = []
        snapshot_started = time.perf_counter()
        snapshot = capture_source(session, goal)
        snapshot["capturedAt"] = now.isoformat()
        provider_snapshot = {**snapshot, "recentExecutionLogs": capture_recent_execution_logs(session, goal)}
        trace.append(
            _trace_step(
                "SNAPSHOT",
                "OK",
                snapshot_started,
                None,
                {
                    "stageCount": len(snapshot.get("stages", [])),
                    "taskCount": len(snapshot.get("tasks", [])),
                    "revision": snapshot.get("revision"),
                },
            )
        )
        # Resolve settings and release the snapshot transaction before waiting
        # for the model. The source version is rechecked when saving the result.
        provider_settings = runtime_settings(settings, session)
        session.commit()

        def checkpoint_attempt() -> None:
            check_now = datetime.now(UTC)
            if check_now >= attempt.deadline_at:
                raise PlanningDeadlineExceeded()
            with session_scope(factory) as check_session:
                renewed = cast(Any, check_session.execute(
                    update(PlanningAttempt)
                    .where(
                        PlanningAttempt.id == attempt.id,
                        PlanningAttempt.status == "RUNNING",
                        PlanningAttempt.cancel_requested_at.is_(None),
                        PlanningAttempt.executor_owner == _owner(request),
                        PlanningAttempt.executor_epoch == 1,
                        PlanningAttempt.deadline_at > check_now,
                    )
                    .values(lease_expires_at=min(
                        check_now + timedelta(seconds=max(
                            settings.attempt_lease_seconds,
                            provider_settings.model_timeout_seconds + 5,
                        )),
                        attempt.deadline_at,
                    ))
                )).rowcount
                check_session.commit()
            if renewed != 1:
                raise PlanningStopped()

        try:
            commands, diffs, provider_name = generate_plan(
                provider_settings,
                goal,
                provider_snapshot,
                trace=trace,
                intent=payload.intent,
                deadline_monotonic=monotonic_started + settings.planning_deadline_seconds,
                checkpoint=checkpoint_attempt,
            )
        except PlanningStopped:
            fresh = _load_attempt(session, goal, attempt.public_id)
            _converge(session, fresh, settings)
            _persist_trace(session, user, goal, fresh, trace)
            if fresh.status == "TIMED_OUT":
                raise ApiError(504, "GENERATION_TIMED_OUT", "Generation timed out.") from None
            return _attempt_response(_attempt_out(session, fresh, goal), 200)
        except PlanningDeadlineExceeded:
            fresh = _load_attempt(session, goal, attempt.public_id)
            _converge(session, fresh, settings, deadline_passed=True)
            _persist_trace(session, user, goal, fresh, trace)
            if fresh.status == "TIMED_OUT":
                raise ApiError(504, "GENERATION_TIMED_OUT", "Generation timed out.") from None
            return _attempt_response(_attempt_out(session, fresh, goal), 200)
        except ApiError as exc:
            # Structural violations and, since D-2026-11-16-01, weekly-capacity
            # rejections (Q1) both land here. The capacity case means even the
            # deterministic fallback could not fit the goal inside
            # weeklyAvailableMinutes before the deadline — surface the concrete
            # reason instead of the generic structural message.
            failure_message = f"Planner output failed validation: {exc.message}"
            finished_now = datetime.now(UTC)
            monotonic_overrun = (
                time.monotonic() - monotonic_started >= settings.planning_deadline_seconds
            )
            failed = 0
            if not monotonic_overrun:
                failed = cast(Any, session.execute(
                    update(PlanningAttempt)
                    .where(
                        PlanningAttempt.id == attempt.id,
                        PlanningAttempt.status == "RUNNING",
                        PlanningAttempt.cancel_requested_at.is_(None),
                        PlanningAttempt.executor_owner == _owner(request),
                        PlanningAttempt.executor_epoch == 1,
                        PlanningAttempt.deadline_at > finished_now,
                    )
                    .values(
                        status="FAILED",
                        failure_code="MODEL_OUTPUT_INVALID",
                        failure_message=failure_message,
                        finished_at=finished_now,
                    )
                )).rowcount
            if failed != 1:
                session.rollback()
                fresh = _load_attempt(session, goal, attempt.public_id)
                _converge(session, fresh, settings, deadline_passed=monotonic_overrun)
                _persist_trace(session, user, goal, fresh, trace)
                if fresh.status == "TIMED_OUT":
                    raise ApiError(504, "GENERATION_TIMED_OUT", "Generation timed out.") from None
                return _attempt_response(_attempt_out(session, fresh, goal), 200)
            session.commit()
            _persist_trace(session, user, goal, attempt, trace)
            raise ApiError(
                502,
                "MODEL_OUTPUT_INVALID",
                failure_message,
                details={
                    "attemptId": attempt.public_id,
                    "violations": (getattr(exc, "details", None) or {}).get("violations"),
                },
            ) from None
        attempt_public_id = attempt.public_id
        finished_now = datetime.now(UTC)
        regression_ms = int((attempt.started_at - finished_now).total_seconds() * 1000)
        if regression_ms > 0:
            logger.warning(
                "planning wall clock regressed by %d ms (startedAt=%s, now=%s)",
                regression_ms,
                attempt.started_at.isoformat(),
                finished_now.isoformat(),
            )
        # P-2026-11-08-01: the deadline is enforced on monotonic time inside this
        # request; the persisted absolute deadline still governs later requests.
        monotonic_overrun = (
            time.monotonic() - monotonic_started >= settings.planning_deadline_seconds
        )

        saved = 0
        if not monotonic_overrun:
            current_revision = session.execute(
                select(Goal.revision).where(Goal.id == goal.id).with_for_update()
            ).scalar_one_or_none()
            # Acquiring the goal lock can itself consume the remaining budget.
            finished_now = datetime.now(UTC)
            monotonic_overrun = (
                time.monotonic() - monotonic_started >= settings.planning_deadline_seconds
            )
            if monotonic_overrun or finished_now >= attempt.deadline_at:
                session.rollback()
                fresh = _load_attempt(session, goal, attempt_public_id)
                _converge(session, fresh, settings, deadline_passed=monotonic_overrun)
                _persist_trace(session, user, goal, fresh, trace)
                if fresh.status == "TIMED_OUT":
                    raise ApiError(504, "GENERATION_TIMED_OUT", "Generation timed out.")
                return _attempt_response(_attempt_out(session, fresh, goal), 200)
            if current_revision != attempt.source_version:
                failed = cast(Any, session.execute(
                    update(PlanningAttempt)
                    .where(
                        PlanningAttempt.id == attempt.id,
                        PlanningAttempt.status == "RUNNING",
                        PlanningAttempt.cancel_requested_at.is_(None),
                        PlanningAttempt.executor_owner == _owner(request),
                        PlanningAttempt.executor_epoch == 1,
                        PlanningAttempt.deadline_at > finished_now,
                    )
                    .values(
                        status="FAILED",
                        failure_code="SOURCE_VERSION_CONFLICT",
                        failure_message="目标数据已变化，请重新生成方案。",
                        finished_at=finished_now,
                    )
                )).rowcount
                if failed == 1:
                    session.commit()
                    session.refresh(attempt)
                    _persist_trace(session, user, goal, attempt, trace)
                    return _attempt_response(_attempt_out(session, attempt, goal), 200)
            saved = cast(Any, session.execute(
                update(PlanningAttempt)
                .where(
                    PlanningAttempt.id == attempt.id,
                    PlanningAttempt.status == "RUNNING",
                    PlanningAttempt.cancel_requested_at.is_(None),
                    PlanningAttempt.executor_owner == _owner(request),
                    PlanningAttempt.executor_epoch == 1,
                    PlanningAttempt.deadline_at > finished_now,
                    text("EXISTS (SELECT 1 FROM goals WHERE id = :goal_id AND revision = :rev)").bindparams(
                        goal_id=goal.id, rev=attempt.source_version
                    ),
                )
                .values(status="PENDING_REVIEW", finished_at=finished_now)
            )).rowcount

        if saved != 1:
            session.rollback()
            fresh = _load_attempt(session, goal, attempt_public_id)
            _converge(session, fresh, settings, deadline_passed=monotonic_overrun)
            _persist_trace(session, user, goal, fresh, trace)
            if fresh.status == "TIMED_OUT":
                raise ApiError(504, "GENERATION_TIMED_OUT", "Generation timed out.")
            return _attempt_response(_attempt_out(session, fresh, goal), 200)

        created_tasks = sum(
            1
            for cmd in commands
            if cmd.get("operation") == "CREATE" and cmd.get("entityType") == "TASK"
        )
        updated_tasks = sum(
            1
            for cmd in commands
            if cmd.get("operation") == "UPDATE" and cmd.get("entityType") == "TASK"
        )
        kept_tasks = sum(
            1
            for cmd in commands
            if cmd.get("operation") == "KEEP" and cmd.get("entityType") == "TASK"
        )
        summary_parts: list[str] = []
        if created_tasks:
            summary_parts.append(f"新增 {created_tasks} 项任务")
        if updated_tasks:
            summary_parts.append(f"调整 {updated_tasks} 项任务")
        if kept_tasks:
            summary_parts.append(f"保留 {kept_tasks} 项既有任务")
        change_desc = "、".join(summary_parts) or "整理阶段与任务安排"
        proposal = Proposal(
            user_id=user.id,
            goal_id=goal.id,
            attempt_id=attempt.id,
            mode=payload.mode,
            status="PENDING_REVIEW",
            proposal_revision=1,
            source_version=attempt.source_version,
            source_captured_at=now,
            source_snapshot=snapshot,
            commands=commands,
            diffs=diffs,
            summary=f"已围绕「{goal.title}」生成待审规划方案：{change_desc}，确认后将统一生效。",
        )
        persist_started = time.perf_counter()
        session.add(proposal)
        session.commit()
        session.refresh(attempt)
        trace.append(
            _trace_step(
                "PERSIST_PROPOSAL",
                "OK",
                persist_started,
                provider_name,
                {"proposalId": proposal.public_id, "attemptStatus": attempt.status},
            )
        )
        _persist_trace(session, user, goal, attempt, trace)
        return _attempt_out(session, attempt, goal)


@router.get("", response_model=GenerationAttemptOut)
def find_attempt(
    goalId: str,
    clientRequestId: str,
    request: Request,
    user: User = Depends(require_user_with_csrf),
) -> GenerationAttemptOut:
    settings: Settings = request.app.state.settings
    with session_scope(request.app.state.session_factory) as session:
        goal = _load_goal(session, goalId, user)
        attempt = _find_by_request_id(session, goal, clientRequestId)
        if attempt is None:
            raise ApiError(404, "RESOURCE_NOT_FOUND", NOT_FOUND)
        _converge(session, attempt, settings)
        return _attempt_out(session, attempt, goal)


@router.get("/{attemptId}", response_model=GenerationAttemptOut)
def get_attempt(
    goalId: str,
    attemptId: str,
    request: Request,
    user: User = Depends(require_user_with_csrf),
) -> GenerationAttemptOut:
    settings: Settings = request.app.state.settings
    with session_scope(request.app.state.session_factory) as session:
        goal = _load_goal(session, goalId, user)
        attempt = _load_attempt(session, goal, attemptId)
        _converge(session, attempt, settings)
        return _attempt_out(session, attempt, goal)


@router.get("/{attemptId}/trace", response_model=PlanningTraceOut)
def get_attempt_trace(
    goalId: str,
    attemptId: str,
    request: Request,
    user: User = Depends(require_user_with_csrf),
) -> PlanningTraceOut:
    """Read-only pipeline observations for one attempt (R5)."""

    with session_scope(request.app.state.session_factory) as session:
        goal = _load_goal(session, goalId, user)
        attempt = _load_attempt(session, goal, attemptId)
        rows = (
            session.execute(
                select(PlanningTrace)
                .where(PlanningTrace.attempt_id == attempt.id)
                .order_by(PlanningTrace.sequence)
            )
            .scalars()
            .all()
        )
        provider = next((row.provider for row in reversed(rows) if row.provider), None)
        fallback_reason = next(
            (
                (row.detail or {}).get("reason")
                for row in rows
                if row.status == "FALLBACK"
            ),
            None,
        )
        return PlanningTraceOut(
            attemptId=attempt.public_id,
            goalId=goal.public_id,
            status=cast(AttemptStatus, attempt.status),
            provider=provider,
            mock=provider == "mock",
            fallbackReason=fallback_reason,
            startedAt=attempt.started_at,
            finishedAt=attempt.finished_at,
            steps=[
                PlanningTraceStepOut(
                    sequence=row.sequence,
                    step=row.step,
                    status=cast(Any, row.status),
                    provider=row.provider,
                    durationMs=row.duration_ms,
                    detail=row.detail or {},
                    recordedAt=row.created_at,
                )
                for row in rows
            ],
        )


@router.post("/{attemptId}/cancel", status_code=202, response_model=GenerationAttemptOut)
def cancel_attempt(
    goalId: str,
    attemptId: str,
    request: Request,
    user: User = Depends(require_user_with_csrf),
) -> GenerationAttemptOut:
    settings: Settings = request.app.state.settings
    with session_scope(request.app.state.session_factory) as session:
        goal = _load_goal(session, goalId, user)
        attempt = _load_attempt(session, goal, attemptId)
        now = datetime.now(UTC)
        session.execute(
            update(PlanningAttempt)
            .where(
                PlanningAttempt.id == attempt.id,
                PlanningAttempt.status == "RUNNING",
                PlanningAttempt.cancel_requested_at.is_(None),
            )
            .values(cancel_requested_at=now)
        )
        session.commit()
        session.refresh(attempt)
        _converge(session, attempt, settings)
        return _attempt_out(session, attempt, goal)
