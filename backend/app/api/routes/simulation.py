"""B1 Simulation & Friction-Break API routes (Contract §3.1, §3.3).

Mounted under ``/api/v1``:
- ``POST /api/v1/goals/{goalId}/simulate-pareto`` (100% read-only CP-SAT + MUS)
- ``POST /api/v1/goals/{goalId}/proposals/from-simulation`` (201 ProposalOut, PENDING_REVIEW)
- ``POST /api/v1/tasks/{taskId}/friction-break`` (5-minute micro-step breaker)

Hard invariants:
- Cross-user access always returns ``404 RESOURCE_NOT_FOUND``.
- ``simulate-pareto`` executes strictly read-only queries and closes the DB
  session before running CP-SAT in an ``anyio`` worker thread.
- ``proposals/from-simulation`` always validates via ``evaluate_commands``,
  hard-locks all ``COMPLETED`` tasks to ``KEEP``, and never mutates formal
  goal/stage/task rows or ``goals.revision``.
"""

from __future__ import annotations

import hashlib
import json
from datetime import UTC, date, datetime, timedelta
from typing import Any, Literal, cast
from uuid import uuid4
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

import anyio
from fastapi import APIRouter, Body, Depends, Request, Response
from sqlalchemy import func, select, text
from sqlalchemy.orm import Session

from app.api.deps import require_user_with_csrf
from app.api.routes.proposals import proposal_out
from app.core.db import session_scope
from app.core.errors import ApiError
from app.core.timezone import USER_TIMEZONE
from app.models.entities import (
    ExecutionLog,
    Goal,
    PlanningAttempt,
    Proposal,
    Stage,
    Task,
    User,
)
from app.schemas.proposals import ProposalOut
from app.services.cognitive_twin import build_cognitive_profile
from app.services.friction_breaker import (
    FrictionBreakRequest,
    FrictionBreakResponse,
    break_task_friction,
)
from app.services.planning import capture_source, evaluate_commands, normalize_commands
from app.services.scheduling.pareto_sim import (
    ParetoSimulateRequest,
    ParetoSimulateResponse,
    SimGoalInput,
    SimTaskInput,
    SimulationProposalRequest,
    SimulationProposalTaskInput,
    run_pareto_simulation,
)

router = APIRouter(tags=["simulation"])

GOAL_NOT_FOUND = "The goal does not exist."
SOURCE_VERSION_CONFLICT = "The goal changed after this simulation. Please re-simulate."

_VARIANT_LABELS: dict[str, str] = {
    "conservative": "稳健保底",
    "balanced": "均衡推进",
    "sprint": "极限冲刺",
}


def _user_today(user: User) -> date:
    if user.timezone:
        try:
            return datetime.now(ZoneInfo(user.timezone)).date()
        except (ZoneInfoNotFoundError, ValueError):
            pass
    return datetime.now(USER_TIMEZONE).date()


def _parse_source_version(raw: str) -> int:
    prefix = "sv-"
    if not raw.startswith(prefix) or not raw[len(prefix) :].isdigit():
        raise ApiError(
            422,
            "INVALID_REQUEST",
            "sourceVersion must be an sv-<revision> token.",
            details={
                "violations": [
                    {
                        "path": "sourceVersion",
                        "code": "INVALID_SOURCE_VERSION",
                        "message": "sourceVersion must be an sv-<revision> token.",
                    }
                ]
            },
        )
    return int(raw[len(prefix) :])


def _load_owned_goal(session, goal_public_id: str, user: User) -> Goal:
    goal = session.execute(
        select(Goal).where(Goal.public_id == goal_public_id, Goal.user_id == user.id)
    ).scalar_one_or_none()
    if goal is None:
        raise ApiError(404, "RESOURCE_NOT_FOUND", GOAL_NOT_FOUND)
    return goal


def load_enabled_personal_skills(
    session: Session, user_id: int, *, limit: int = 8
) -> list[dict[str, Any]]:
    """Soft-query enabled ``personal_skills`` for ``user_id`` (Contract §6.2).

    PostgreSQL transaction safety guarantee:
    - Always probes ``to_regclass('public.personal_skills')`` (falling back to
      search_path ``to_regclass('personal_skills')`` for temp tables) inside a
      ``SAVEPOINT`` (``session.begin_nested()``) wrapped in ``try/except``.
    - Never triggers ``InFailedSqlTransaction`` when the table has not been
      migrated yet; smoothly degrades to ``[]``.
    - Strictly isolates by ``user_id`` and ``enabled = TRUE``.
    """
    try:
        with session.begin_nested():
            reg = session.execute(
                text(
                    "SELECT COALESCE("
                    "to_regclass('public.personal_skills'), "
                    "to_regclass('personal_skills')"
                    ")"
                )
            ).scalar_one_or_none()
            if not reg:
                return []
            rows = (
                session.execute(
                    text(
                        "SELECT public_id, slug, title, trigger_condition, strategy, "
                        "confidence, updated_at "
                        "FROM personal_skills "
                        "WHERE user_id = :uid AND enabled = TRUE "
                        "ORDER BY confidence DESC, updated_at DESC NULLS LAST, public_id ASC "
                        "LIMIT :lim"
                    ),
                    {"uid": user_id, "lim": max(1, min(limit, 20))},
                )
                .mappings()
                .all()
            )
    except Exception:
        return []

    skills: list[dict[str, Any]] = []
    for row in rows:
        title = str(row.get("title") or "").strip()
        strategy = str(row.get("strategy") or "").strip()
        if not title and not strategy:
            continue
        conf_raw = row.get("confidence")
        try:
            confidence = round(max(0.0, min(1.0, float(conf_raw))), 2) if conf_raw is not None else 0.8
        except (TypeError, ValueError):
            confidence = 0.8
        updated_raw = row.get("updated_at")
        skills.append(
            {
                "skillId": str(row.get("public_id") or "").strip(),
                "slug": str(row.get("slug") or "").strip(),
                "title": title or "个人方法卡",
                "triggerCondition": str(row.get("trigger_condition") or "").strip(),
                "strategy": strategy or title,
                "confidence": confidence,
                "updatedAt": (
                    updated_raw.isoformat()
                    if updated_raw is not None and hasattr(updated_raw, "isoformat")
                    else (str(updated_raw) if updated_raw is not None else None)
                ),
            }
        )
    return skills


def _load_sim_goal_input(
    session, goal_public_id: str, user: User
) -> SimGoalInput:
    """Read-only snapshot load of goal, stages, tasks, and execution log aggregates."""
    goal = _load_owned_goal(session, goal_public_id, user)
    stages = (
        session.execute(
            select(Stage).where(Stage.goal_id == goal.id).order_by(Stage.order_index, Stage.id)
        )
        .scalars()
        .all()
    )
    tasks = (
        session.execute(select(Task).where(Task.goal_id == goal.id).order_by(Task.id))
        .scalars()
        .all()
    )
    log_rows = session.execute(
        select(
            ExecutionLog.task_id,
            func.coalesce(func.sum(ExecutionLog.actual_minutes), 0),
            func.max(ExecutionLog.recorded_at),
        )
        .where(ExecutionLog.goal_id == goal.id, ExecutionLog.user_id == user.id)
        .group_by(ExecutionLog.task_id)
    ).all()

    log_stats: dict[int, tuple[int, datetime | None]] = {
        int(task_id): (int(total_min or 0), latest_at)
        for task_id, total_min, latest_at in log_rows
    }
    stage_by_id = {s.id: (s.public_id, s.order_index) for s in stages}
    task_public_by_id = {t.id: t.public_id for t in tasks}

    sim_tasks: list[SimTaskInput] = []
    for t in tasks:
        stage_pub, stage_ord = stage_by_id[t.stage_id]
        actual_total, latest_at = log_stats.get(t.id, (0, None))
        sim_tasks.append(
            SimTaskInput(
                public_id=t.public_id,
                stage_public_id=stage_pub,
                stage_order=stage_ord,
                parent_public_id=(
                    task_public_by_id.get(t.parent_task_id)
                    if t.parent_task_id is not None
                    else None
                ),
                title=t.title,
                status=cast(
                    Literal["TODO", "IN_PROGRESS", "BLOCKED", "COMPLETED"], t.status
                ),
                due_date=t.due_date,
                priority=t.priority,
                planned_minutes=t.planned_minutes,
                actual_minutes_total=actual_total,
                latest_log_at=latest_at,
            )
        )

    profile = build_cognitive_profile(session, user.id, user_timezone=user.timezone)
    calibrated_ratio_raw = profile.get("optimismRatio")
    calibrated_ratio = (
        float(calibrated_ratio_raw)
        if isinstance(calibrated_ratio_raw, (int, float)) and calibrated_ratio_raw > 0
        else None
    )
    personal_skills = load_enabled_personal_skills(session, user.id)

    sim_tasks.sort(key=lambda item: (item.stage_order, item.public_id))
    return SimGoalInput(
        goal_public_id=goal.public_id,
        revision=goal.revision,
        title=goal.title,
        due_date=goal.due_date,
        weekly_available_minutes=goal.weekly_available_minutes,
        today=_user_today(user),
        tasks=tuple(sim_tasks),
        calibrated_optimism_ratio=calibrated_ratio,
        personal_skills=tuple(personal_skills),
    )


@router.post(
    "/goals/{goalId}/simulate-pareto",
    response_model=ParetoSimulateResponse,
    operation_id="simulateGoalPareto",
)
async def simulate_goal_pareto(
    goalId: str,
    request: Request,
    payload: ParetoSimulateRequest = Body(default_factory=ParetoSimulateRequest),
    user: User = Depends(require_user_with_csrf),
) -> ParetoSimulateResponse:
    """Read-only CP-SAT Pareto frontier & MUS conflict simulation (zero DB writes)."""
    with session_scope(request.app.state.session_factory) as session:
        sim_input = _load_sim_goal_input(session, goalId, user)

    # DB session is already closed; execute bounded CP-SAT solve off the event loop.
    return await anyio.to_thread.run_sync(run_pareto_simulation, sim_input, payload)


def _sim_proposal_fingerprint(
    goal_public_id: str,
    variant_key: str,
    commands: list[dict[str, Any]],
    *,
    relaxed_assumptions: list[str] | None = None,
    optimism_ratio: float | None = None,
    apply_calibration: bool | None = None,
) -> str:
    encoded = json.dumps(
        {
            "source": "from_simulation",
            "goalId": goal_public_id,
            "variantKey": variant_key,
            "relaxedAssumptions": list(relaxed_assumptions or ()),
            "optimismRatio": optimism_ratio,
            "applyCognitiveCalibration": apply_calibration,
            "commands": commands,
        },
        sort_keys=True,
        separators=(",", ":"),
        ensure_ascii=False,
    )
    return hashlib.sha256(encoded.encode("utf-8")).hexdigest()


def _compose_simulation_summary(
    payload: SimulationProposalRequest,
    variant_label: str,
    updated_count: int,
) -> str:
    """Build a Chinese Proposal.summary with structured Time Machine provenance (<= 2000 chars)."""
    base = (
        payload.summary.strip()
        if isinstance(payload.summary, str) and payload.summary.strip()
        else f"时间坍缩沙盘方案（{variant_label}）：调整 {updated_count} 项任务，已完成任务强锁保留。"
    )

    meta_parts: list[str] = [f"档位={variant_label}({payload.variantKey})"]

    if payload.applyCognitiveCalibration is False:
        meta_parts.append("校准=未启用校准")
    elif payload.optimismRatio is not None:
        meta_parts.append(f"校准={payload.optimismRatio:.2f}x")
    elif payload.applyCognitiveCalibration is True:
        meta_parts.append("校准=已启用校准")

    cleaned_relaxed = [
        item.strip()
        for item in dict.fromkeys(payload.relaxedAssumptions)
        if isinstance(item, str) and item.strip()
    ]
    if cleaned_relaxed:
        shown = cleaned_relaxed[:6]
        relaxed_str = ",".join(shown)
        if len(cleaned_relaxed) > 6:
            relaxed_str = f"{relaxed_str}等共{len(cleaned_relaxed)}项"
        meta_parts.append(f"松弛假设={relaxed_str}")

    provenance_tag = f"｜溯源[{'；'.join(meta_parts)}]"
    max_len = 2000
    if len(provenance_tag) >= max_len:
        return provenance_tag[:max_len]
    if len(base) + len(provenance_tag) <= max_len:
        return f"{base}{provenance_tag}"
    trimmed_base = base[: max_len - len(provenance_tag) - 1].rstrip() + "…"
    return f"{trimmed_base}{provenance_tag}"


@router.post(
    "/goals/{goalId}/proposals/from-simulation",
    status_code=201,
    response_model=ProposalOut,
    operation_id="createProposalFromSimulation",
)
def create_proposal_from_simulation(
    goalId: str,
    payload: SimulationProposalRequest,
    request: Request,
    user: User = Depends(require_user_with_csrf),
) -> ProposalOut:
    """Convert a selected simulation variant into a PENDING_REVIEW Proposal.

    Enforces ``sourceVersion`` check, ``evaluate_commands`` validation, and
    ``COMPLETED -> KEEP`` lock. Never writes formal business tables directly.
    """
    expected_revision = _parse_source_version(payload.sourceVersion)

    with session_scope(request.app.state.session_factory) as session:
        goal = _load_owned_goal(session, goalId, user)
        if goal.revision != expected_revision:
            raise ApiError(409, "SOURCE_VERSION_CONFLICT", SOURCE_VERSION_CONFLICT)

        now = datetime.now(UTC)
        snapshot = capture_source(session, goal)
        snapshot["capturedAt"] = now.isoformat()

        existing_tasks_by_id = {item["taskId"]: item for item in snapshot["tasks"]}
        overrides: dict[str, SimulationProposalTaskInput] = {}
        for item in payload.tasks:
            if item.operation == "DELETE":
                raise ApiError(
                    422,
                    "OPERATION_NOT_SUPPORTED",
                    "Delete is not supported in the prototype.",
                    details={
                        "violations": [
                            {
                                "path": "tasks",
                                "code": "OPERATION_NOT_SUPPORTED",
                                "message": "Delete is not supported in the prototype.",
                            }
                        ]
                    },
                )
            if item.taskId not in existing_tasks_by_id:
                raise ApiError(
                    422,
                    "INVALID_PROPOSAL",
                    "targetId does not belong to this goal.",
                    details={
                        "violations": [
                            {
                                "path": "tasks",
                                "code": "INVALID_PROPOSAL",
                                "message": f"Task {item.taskId!r} does not belong to this goal.",
                            }
                        ]
                    },
                )
            if item.taskId in overrides:
                raise ApiError(
                    422,
                    "INVALID_PROPOSAL",
                    "An existing task must appear at most once.",
                    details={
                        "violations": [
                            {
                                "path": "tasks",
                                "code": "INVALID_PROPOSAL",
                                "message": f"Duplicate taskId {item.taskId!r}.",
                            }
                        ]
                    },
                )
            overrides[item.taskId] = item

        raw_commands: list[dict[str, Any]] = []
        for stage in snapshot["stages"]:
            raw_commands.append(
                {
                    "operation": "KEEP",
                    "entityType": "STAGE",
                    "targetId": stage["stageId"],
                    "localRef": None,
                    "after": None,
                    "reason": "保留现有阶段结构。",
                }
            )

        variant_label = _VARIANT_LABELS.get(payload.variantKey, payload.variantKey)
        updated_count = 0

        for snap_task in snapshot["tasks"]:
            tid = snap_task["taskId"]
            # Hard invariant: COMPLETED tasks are ALWAYS locked to KEEP regardless of input.
            if snap_task["status"] == "COMPLETED":
                raw_commands.append(
                    {
                        "operation": "KEEP",
                        "entityType": "TASK",
                        "targetId": tid,
                        "localRef": None,
                        "after": None,
                        "reason": "已完成任务受 COMPLETED -> KEEP 不变量强锁保护。",
                    }
                )
                continue

            ov = overrides.get(tid)
            if ov is None or (ov.operation == "KEEP" and ov.lockedKeep):
                raw_commands.append(
                    {
                        "operation": "KEEP",
                        "entityType": "TASK",
                        "targetId": tid,
                        "localRef": None,
                        "after": None,
                        "reason": f"沙盘方案（{variant_label}）保持该任务不变。",
                    }
                )
                continue

            target_due = (
                ov.newDueDate.isoformat()
                if "newDueDate" in ov.model_fields_set and ov.newDueDate is not None
                else snap_task["dueDate"]
            )
            target_minutes = (
                ov.newMinutes
                if "newMinutes" in ov.model_fields_set and ov.newMinutes is not None
                else snap_task["plannedMinutes"]
            )

            if target_due == snap_task["dueDate"] and target_minutes == snap_task["plannedMinutes"]:
                raw_commands.append(
                    {
                        "operation": "KEEP",
                        "entityType": "TASK",
                        "targetId": tid,
                        "localRef": None,
                        "after": None,
                        "reason": f"沙盘方案（{variant_label}）无需调整该任务。",
                    }
                )
                continue

            updated_count += 1
            raw_commands.append(
                {
                    "operation": "UPDATE",
                    "entityType": "TASK",
                    "targetId": tid,
                    "localRef": None,
                    "after": {
                        "title": snap_task["title"],
                        "stageRef": snap_task["stageRef"],
                        "parentTaskRef": snap_task["parentTaskRef"],
                        "status": snap_task["status"],
                        "dueDate": target_due,
                        "priority": snap_task["priority"],
                        "plannedMinutes": target_minutes,
                        "completionCriteria": snap_task["completionCriteria"],
                    },
                    "reason": f"时间坍缩沙盘方案（{variant_label}）重排任务排期。",
                }
            )

        commands = normalize_commands(raw_commands)
        diffs = evaluate_commands(commands, snapshot)

        summary_text = _compose_simulation_summary(payload, variant_label, updated_count)
        mode: Literal["INITIAL", "ADJUSTMENT"] = "ADJUSTMENT"
        attempt = PlanningAttempt(
            user_id=user.id,
            goal_id=goal.id,
            client_request_id=str(uuid4()),
            request_fingerprint=_sim_proposal_fingerprint(
                goal.public_id,
                payload.variantKey,
                commands,
                relaxed_assumptions=payload.relaxedAssumptions,
                optimism_ratio=payload.optimismRatio,
                apply_calibration=payload.applyCognitiveCalibration,
            ),
            mode=mode,
            status="PENDING_REVIEW",
            source_version=goal.revision,
            started_at=now,
            deadline_at=now + timedelta(seconds=60),
            finished_at=now,
            executor_owner=getattr(request.app.state, "executor_owner", None) or str(uuid4()),
            executor_epoch=1,
            lease_expires_at=now + timedelta(seconds=60),
        )
        session.add(attempt)
        session.flush()

        proposal = Proposal(
            user_id=user.id,
            goal_id=goal.id,
            attempt_id=attempt.id,
            mode=mode,
            status="PENDING_REVIEW",
            proposal_revision=1,
            source_version=goal.revision,
            source_captured_at=now,
            source_snapshot=snapshot,
            commands=commands,
            diffs=diffs,
            summary=summary_text[:2000],
        )
        session.add(proposal)
        session.commit()
        session.refresh(proposal)
        return proposal_out(session, proposal, goal)


@router.post(
    "/tasks/{taskId}/friction-break",
    response_model=FrictionBreakResponse,
    operation_id="breakTaskFriction",
)
def break_task_friction_route(
    taskId: str,
    request: Request,
    response: Response,
    payload: FrictionBreakRequest = Body(default_factory=FrictionBreakRequest),
    user: User = Depends(require_user_with_csrf),
) -> FrictionBreakResponse:
    """5-minute anti-procrastination micro-step breakdown (Contract §3.3)."""
    with session_scope(request.app.state.session_factory) as session:
        result = break_task_friction(
            session,
            task_public_id=taskId,
            user_id=user.id,
            reason=payload.reason,
            create_proposal=payload.createProposal,
            executor_owner=getattr(request.app.state, "executor_owner", None),
            commit=True,
        )
    response.status_code = 201 if result.proposalId is not None else 200
    return result
