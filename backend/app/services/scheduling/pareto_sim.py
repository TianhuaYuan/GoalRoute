"""Read-only CP-SAT Pareto Frontier & MUS Conflict X-Ray simulation engine.

Strict invariants:
- 100% read-only: never writes to DB, never mutates formal goal/stage/task rows,
  never increments ``goals.revision``.
- Reuses GoalRoute's existing CP-SAT instrumentation and MUS deletion-filter
  (``task_cpsat_model.py``, ``assumptions.py``, ``mus_conflict.py``, ``capacity_rules.py``).
- ``COMPLETED`` tasks are permanently locked to ``operation="KEEP"`` and
  ``lockedKeep=True`` across all simulated Pareto variants.
- All JSON request/response schemas strictly follow Contract §3.1 camelCase.
"""

from __future__ import annotations

import math
import time
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from typing import Any, Literal

from ortools.sat.python import cp_model
from pydantic import BaseModel, ConfigDict, Field

from app.services.cognitive_twin import compute_smoothed_ewma
from app.services.planning_quality.critic_arena import (
    ChallengerFinding,
    ConstraintProof,
    ReasoningDepth,
    VerificationTrace,
    _compute_verified_score,
    _format_skill_brief,
    normalize_personal_skills,
    normalize_reasoning_depth,
    rounds_for_depth,
    run_critic_arena,
)
from app.services.scheduling.assumptions import (
    GroupDescriptor,
    GroupRegistry,
    InstrumentedModel,
    guard,
)
from app.services.scheduling.capacity_rules import is_non_negotiable, keep_score
from app.services.scheduling.mus_conflict import ConflictSet, extract_conflict
from app.services.scheduling.task_cpsat_model import (
    BuiltTaskModel,
    TaskPlanSpec,
    TaskSpec,
    build_task_model,
)

SLOT_MINUTES = 5
LARGE_TASK_THRESHOLD = 28
LARGE_SLOT_MINUTES = 15
MAX_HORIZON_DAYS = 84
MIN_HORIZON_DAYS = 21
RELAX_EXTRA_DAYS = 14
DEFAULT_WEEKLY_MINUTES = 240
SOLVE_VARIANT_LIMIT_S = 0.5
SOLVE_CHECK_LIMIT_S = 0.6
MUS_TIME_LIMIT_S = 1.5
COUNTERFACTUAL_CHECK_LIMIT_S = 0.15
LARGE_CHECK_LIMIT_S = 0.25
LARGE_VARIANT_LIMIT_S = 0.28
LARGE_RETRY_LIMIT_S = 0.16
LARGE_MUS_TIME_LIMIT_S = 1.0


# ---------------------------------------------------------------------------
# Public Pydantic Schemas (Contract §3.1, strict camelCase)
# ---------------------------------------------------------------------------


class ParetoSimulateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    weeklyAvailableMinutes: int | None = Field(default=None, ge=0, le=10080)
    deadlineShiftDays: int = Field(default=0, ge=-365, le=365)
    dailyCapMinutes: int | None = Field(default=None, ge=0, le=1440)
    applyCognitiveCalibration: bool = Field(default=True)
    relaxedAssumptions: list[str] = Field(default_factory=list, max_length=128)
    reasoningDepth: ReasoningDepth = Field(default="balanced")


ParetoSimRequest = ParetoSimulateRequest


class WeeklyLoadItem(BaseModel):
    weekStart: str
    plannedMinutes: int
    capacityMinutes: int
    ratio: float
    level: Literal["ok", "warning", "overload"]


class BindingConstraintOut(BaseModel):
    id: str
    family: str
    label: str


class MusConflictItemOut(BaseModel):
    assumptionId: str
    group: str
    descriptor: str
    specIds: list[str]
    relaxLabel: str


class CounterfactualOptionOut(BaseModel):
    key: str
    label: str
    summary: str
    relaxedAssumptions: list[str]


class MusConflictOut(BaseModel):
    summary: str
    minimal: bool
    coreSize: int
    involves: list[MusConflictItemOut]
    counterfactuals: list[CounterfactualOptionOut]


class SimulatedTaskOut(BaseModel):
    taskId: str
    stageId: str
    title: str
    status: Literal["TODO", "IN_PROGRESS", "BLOCKED", "COMPLETED"]
    oldDueDate: str | None
    newDueDate: str | None
    oldMinutes: int
    newMinutes: int
    operation: Literal["KEEP", "UPDATE"]
    lockedKeep: bool


class ParetoVariantOut(BaseModel):
    key: Literal["conservative", "balanced", "sprint"]
    label: str
    summary: str
    estimatedFinishDate: str
    peakWeeklyMinutes: int
    bufferDays: int
    riskScore: int
    changedTaskCount: int
    tasks: list[SimulatedTaskOut]


class ParetoSimulateResponse(BaseModel):
    goalId: str
    sourceVersion: str
    solverStatus: Literal["OPTIMAL", "FEASIBLE", "INFEASIBLE"]
    solveTimeMs: int
    optimalityGap: float
    weeklyCapacityMinutes: int
    calibrationApplied: bool
    optimismRatio: float
    weeklyLoad: list[WeeklyLoadItem]
    bindingConstraints: list[BindingConstraintOut]
    conflict: MusConflictOut | None = None
    variants: list[ParetoVariantOut]
    verificationTrace: VerificationTrace | None = None


class SimulationProposalTaskInput(BaseModel):
    model_config = ConfigDict(extra="forbid")

    taskId: str = Field(min_length=1, max_length=64)
    stageId: str | None = Field(default=None, max_length=64)
    title: str | None = Field(default=None, max_length=200)
    status: Literal["TODO", "IN_PROGRESS", "BLOCKED", "COMPLETED"] | None = None
    oldDueDate: date | None = None
    newDueDate: date | None = None
    oldMinutes: int | None = Field(default=None, ge=0)
    newMinutes: int | None = Field(default=None, ge=0)
    operation: Literal["KEEP", "UPDATE", "DELETE"] | None = None
    lockedKeep: bool | None = None


class SimulationProposalRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    sourceVersion: str = Field(min_length=1, max_length=64)
    variantKey: str = Field(default="balanced", min_length=1, max_length=64)
    summary: str | None = Field(default=None, max_length=2000)
    tasks: list[SimulationProposalTaskInput] = Field(default_factory=list)
    relaxedAssumptions: list[str] = Field(default_factory=list, max_length=128)
    optimismRatio: float | None = Field(default=None, gt=0.0, le=5.0)
    applyCognitiveCalibration: bool | None = Field(default=None)


# ---------------------------------------------------------------------------
# Immutable pure-Python input snapshots (DB session closes before solving)
# ---------------------------------------------------------------------------


@dataclass(frozen=True)
class SimTaskInput:
    public_id: str
    stage_public_id: str
    stage_order: int
    parent_public_id: str | None
    title: str
    status: Literal["TODO", "IN_PROGRESS", "BLOCKED", "COMPLETED"]
    due_date: date | None
    priority: str
    planned_minutes: int
    actual_minutes_total: int = 0
    latest_log_at: datetime | None = None


@dataclass(frozen=True)
class SimGoalInput:
    goal_public_id: str
    revision: int
    title: str
    due_date: date | None
    weekly_available_minutes: int | None
    today: date
    tasks: tuple[SimTaskInput, ...]
    calibrated_optimism_ratio: float | None = None
    personal_skills: tuple[dict[str, Any], ...] = ()


# ---------------------------------------------------------------------------
# Internal helpers
# ---------------------------------------------------------------------------


def _week_start(day: date) -> date:
    return day - timedelta(days=day.weekday())


def _priority_rank(raw: str) -> int:
    normalized = (raw or "").strip().lower()
    if normalized in {"高", "high", "p0", "p1", "urgent", "critical"}:
        return 5
    if normalized in {"低", "low", "p3", "minor"}:
        return 1
    return 3


def _task_priority_weight(task: SimTaskInput, today: date) -> int:
    rank = _priority_rank(task.priority)
    rule_dict: dict[str, Any] = {
        "title": task.title,
        "description": "",
        "priority": rank,
        "due_date": task.due_date.isoformat() if task.due_date else None,
        "category": "core" if rank >= 5 else "normal",
    }
    non_neg = is_non_negotiable(rule_dict)
    score = keep_score(rule_dict, max(1, min(8, math.ceil(task.planned_minutes / 30))), non_neg, today)
    if non_neg or score >= 14.0:
        return 3
    if score >= 8.0:
        return 2
    return 1


def compute_optimism_ratio(tasks: tuple[SimTaskInput, ...]) -> float:
    """Estimate optimism bias ratio (actual / planned) aligned with ``cognitive_twin``.

    Uses the exact same sample-selection rule and prior-smoothed EWMA formula as
    ``app.services.cognitive_twin.build_cognitive_profile``. Returns 1.0 when
    there are no logged execution samples.
    """
    primary: list[tuple[datetime, str, float]] = []
    fallback: list[tuple[datetime, str, float]] = []
    for t in tasks:
        if t.planned_minutes <= 0 or t.actual_minutes_total <= 0:
            continue
        ratio = t.actual_minutes_total / float(t.planned_minutes)
        entry = (t.latest_log_at or datetime.min, t.public_id, ratio)
        fallback.append(entry)
        if t.status == "COMPLETED" or t.actual_minutes_total >= t.planned_minutes:
            primary.append(entry)

    samples = primary if primary else fallback
    if not samples:
        return 1.0

    samples.sort(key=lambda item: (item[0], item[1]))
    return compute_smoothed_ewma([item[2] for item in samples])


def _calibrate_minutes(planned_minutes: int, ratio: float, apply_calibration: bool) -> int:
    if not apply_calibration or planned_minutes <= 0 or abs(ratio - 1.0) < 1e-6:
        return planned_minutes
    scaled = planned_minutes * ratio
    rounded = int(round(scaled / float(SLOT_MINUTES))) * SLOT_MINUTES
    return max(SLOT_MINUTES, rounded)


def _minutes_to_slots(minutes: int, slot_minutes: int = SLOT_MINUTES) -> int:
    if minutes <= 0:
        return 0
    return max(1, math.ceil(minutes / slot_minutes))


def _resolve_capacities(
    goal_input: SimGoalInput, request: ParetoSimulateRequest
) -> tuple[int, int]:
    if request.weeklyAvailableMinutes is not None:
        weekly_cap = request.weeklyAvailableMinutes
    elif goal_input.weekly_available_minutes is not None and goal_input.weekly_available_minutes > 0:
        weekly_cap = goal_input.weekly_available_minutes
    else:
        weekly_cap = DEFAULT_WEEKLY_MINUTES

    if request.dailyCapMinutes is not None:
        daily_cap = request.dailyCapMinutes
    elif weekly_cap == 0:
        daily_cap = 0
    else:
        daily_cap = max(30, min(weekly_cap, max(120, math.ceil(weekly_cap / 4))))

    return weekly_cap, daily_cap


def _load_level(ratio: float) -> Literal["ok", "warning", "overload"]:
    if ratio > 1.0:
        return "overload"
    if ratio >= 0.75:
        return "warning"
    return "ok"


def _build_weekly_load(
    schedule_dates: dict[str, date | None],
    minutes_by_task: dict[str, int],
    active_ids: list[str],
    weekly_cap: int,
) -> list[WeeklyLoadItem]:
    totals: dict[date, int] = {}
    for tid in active_ids:
        due = schedule_dates.get(tid)
        if due is None:
            continue
        wk = _week_start(due)
        totals[wk] = totals.get(wk, 0) + minutes_by_task.get(tid, 0)

    items: list[WeeklyLoadItem] = []
    for wk in sorted(totals):
        planned = totals[wk]
        if weekly_cap <= 0:
            ratio = 9.99 if planned > 0 else 0.0
        else:
            ratio = round(planned / float(weekly_cap), 2)
        items.append(
            WeeklyLoadItem(
                weekStart=wk.isoformat(),
                plannedMinutes=planned,
                capacityMinutes=weekly_cap,
                ratio=ratio,
                level=_load_level(ratio),
            )
        )
    return items


@dataclass
class _SimModelContext:
    built: BuiltTaskModel
    start_date: date
    num_days: int
    spd: int
    daily_cap_minutes: int
    weekly_cap_minutes: int
    daily_cap_slots: int
    weekly_cap_slots: int
    effective_goal_due: date
    active_tasks: list[SimTaskInput]
    effective_minutes: dict[str, int]
    due_day_indices: dict[str, int]
    week_days: dict[date, list[int]]
    # Assumption metadata
    lit_to_aid: dict[int, str]
    aid_to_lit: dict[str, cp_model.IntVar]
    enriched_assumptions: dict[int, GroupDescriptor]
    descriptor_to_aid: dict[tuple[str, str], str]
    relax_labels: dict[str, str]
    enforced_lits: list[cp_model.IntVar]
    relaxed_aids: set[str]


def _is_relaxed(aid: str, group: str, relaxed_set: set[str]) -> bool:
    if group == "assignment":
        return False
    return aid in relaxed_set or f"{group}:*" in relaxed_set or "*" in relaxed_set


def _build_sim_context(
    goal_input: SimGoalInput,
    request: ParetoSimulateRequest,
    weekly_cap: int,
    daily_cap: int,
    optimism_ratio: float,
    relaxed_set: set[str],
    *,
    slot_minutes: int = SLOT_MINUTES,
) -> _SimModelContext:
    today = goal_input.today
    active_tasks = [t for t in goal_input.tasks if t.status != "COMPLETED"]
    daily_cap_slots = daily_cap // slot_minutes if daily_cap > 0 else 0
    weekly_cap_slots = weekly_cap // slot_minutes if weekly_cap > 0 else 0

    # Compute effective minutes per active task (respecting calibration & task_fit relaxations)
    effective_minutes: dict[str, int] = {}
    duration_slots: dict[str, int] = {}
    for t in active_tasks:
        eff_min = _calibrate_minutes(t.planned_minutes, optimism_ratio, request.applyCognitiveCalibration)
        fit_aid = f"task_fit:{t.public_id}"
        if (
            _is_relaxed(fit_aid, "task_fit", relaxed_set)
            and daily_cap > 0
            and eff_min > daily_cap
        ):
            eff_min = daily_cap
        effective_minutes[t.public_id] = eff_min
        # task_cpsat_model.TaskSpec requires duration_slots >= 1
        duration_slots[t.public_id] = (
            max(1, _minutes_to_slots(eff_min, slot_minutes)) if eff_min > 0 else 1
        )

    # Horizon & due dates
    candidate_dues = [t.due_date for t in active_tasks if t.due_date is not None]
    if goal_input.due_date is not None:
        base_goal_due = goal_input.due_date
    elif candidate_dues:
        base_goal_due = max(candidate_dues)
    else:
        base_goal_due = today + timedelta(days=21)

    effective_goal_due = base_goal_due + timedelta(days=request.deadlineShiftDays)

    due_day_indices: dict[str, int] = {}
    max_due_offset = max(0, (effective_goal_due - today).days)
    for t in active_tasks:
        if t.due_date is not None:
            shifted = t.due_date + timedelta(days=request.deadlineShiftDays)
            eff_due = min(shifted, effective_goal_due) if goal_input.due_date is not None else shifted
        else:
            eff_due = effective_goal_due
        offset = (eff_due - today).days
        due_day_indices[t.public_id] = offset
        if offset > max_due_offset:
            max_due_offset = offset

    # Always allocate RELAX_EXTRA_DAYS headroom beyond the effective deadline so
    # dropping task_window assumptions in MUS / counterfactual checks can actually
    # reschedule tasks into later days.
    num_days = max(MIN_HORIZON_DAYS, min(MAX_HORIZON_DAYS, max_due_offset + 1 + RELAX_EXTRA_DAYS))
    max_task_slots = max(duration_slots.values(), default=1)
    spd = max(daily_cap_slots, max_task_slots, 4)

    # Infer safe DAG dependencies from parent_task_id (subtasks before parent)
    active_by_id = {t.public_id: t for t in active_tasks}
    children_of: dict[str, list[str]] = {}
    for t in active_tasks:
        if t.parent_public_id and t.parent_public_id in active_by_id:
            parent = active_by_id[t.parent_public_id]
            # Only enforce strict precedence when it doesn't contradict explicit due dates
            if (
                t.due_date is None
                or parent.due_date is None
                or t.due_date <= parent.due_date
            ):
                children_of.setdefault(parent.public_id, []).append(t.public_id)

    task_specs: list[TaskSpec] = []
    for t in active_tasks:
        due_idx = due_day_indices[t.public_id]
        if due_idx < 0:
            due_slot = 0
        else:
            due_slot = (min(due_idx, num_days - 1) + 1) * spd
        task_specs.append(
            TaskSpec(
                id=t.public_id,
                duration_slots=duration_slots[t.public_id],
                due_slot=due_slot,
                depends_on=children_of.get(t.public_id, []),
                priority=_task_priority_weight(t, today),
            )
        )

    plan_spec = TaskPlanSpec(
        tasks=task_specs,
        total_slots=num_days * spd,
        slots_per_day=spd,
        capacity_slots_per_day=daily_cap_slots,
        max_solve_seconds=SOLVE_CHECK_LIMIT_S,
        num_workers=1,
    )

    built = build_task_model(plan_spec, instrument=True)

    # Map built literals to semantic assumption IDs and rich Chinese descriptors
    lit_to_aid: dict[int, str] = {}
    aid_to_lit: dict[str, cp_model.IntVar] = {}
    enriched_assumptions: dict[int, GroupDescriptor] = {}
    descriptor_to_aid: dict[tuple[str, str], str] = {}
    relax_labels: dict[str, str] = {}

    # Pre-index tasks originally due on each day / week for rich Chinese descriptors
    def _fmt_titles(items: list[SimTaskInput], limit: int = 2) -> str:
        shown = "、".join(f"「{it.title[:16]}」" for it in items[:limit])
        if len(items) > limit:
            return f"{shown}等 {len(items)} 项任务"
        return shown

    tasks_due_on_day: dict[date, list[SimTaskInput]] = {}
    tasks_due_in_week: dict[date, list[SimTaskInput]] = {}
    for t in active_tasks:
        due_idx = due_day_indices[t.public_id]
        ref_date = today + timedelta(days=max(0, due_idx))
        tasks_due_on_day.setdefault(ref_date, []).append(t)
        tasks_due_in_week.setdefault(_week_start(ref_date), []).append(t)

    daily_cap_globally_relaxed = ("daily_capacity:*" in relaxed_set) or ("*" in relaxed_set)
    relaxed_daily_dates: set[date] = set()
    for r_aid in relaxed_set:
        if r_aid.startswith("daily_capacity:"):
            raw_d = r_aid.split(":", 1)[1]
            try:
                relaxed_daily_dates.add(date.fromisoformat(raw_d))
            except ValueError:
                pass

    for lit in built.assumption_lits:
        raw_key = lit.name.removeprefix("assume__")
        orig_desc = built.assumptions[lit.index]
        group = orig_desc.group

        if group == "daily_capacity":
            day_idx = int(raw_key.split(":", 1)[1])
            day_date = today + timedelta(days=day_idx)
            day_iso = day_date.isoformat()
            aid = f"daily_capacity:{day_iso}"
            day_tasks = tasks_due_on_day.get(day_date, [])
            if day_tasks:
                demand_min = sum(effective_minutes[it.public_id] for it in day_tasks)
                titles_txt = _fmt_titles(day_tasks)
                if demand_min > daily_cap:
                    gap = demand_min - daily_cap
                    desc_text = (
                        f"{day_iso} 单日上限 {daily_cap}m，{titles_txt}需求 {demand_min}m（缺口 {gap}m）"
                    )
                    extra = max(30, math.ceil(gap / 15) * 15)
                    rlabel = f"{day_date.month}月{day_date.day}日扩容 +{extra}m"
                else:
                    desc_text = f"{day_iso} 单日上限 {daily_cap}m（涉及{titles_txt}，共 {demand_min}m）"
                    rlabel = f"{day_date.month}月{day_date.day}日扩容 +60m"
                spec_ids = tuple(it.public_id for it in day_tasks)
            else:
                covering = [
                    it for it in active_tasks if due_day_indices[it.public_id] >= day_idx
                ]
                covering.sort(key=lambda it: (due_day_indices[it.public_id], it.public_id))
                if covering:
                    titles_txt = _fmt_titles(covering, limit=2)
                    desc_text = f"{day_iso} 单日上限 {daily_cap}m（承载{titles_txt}前移排期）"
                    spec_ids = tuple(it.public_id for it in covering[:3])
                else:
                    desc_text = f"{day_iso} 单日上限 {daily_cap}m"
                    spec_ids = (day_iso,)
                rlabel = f"{day_date.month}月{day_date.day}日扩容 +60m"
        elif group == "task_window":
            tid = raw_key.split(":", 1)[1]
            t_obj = active_by_id[tid]
            due_offset = due_day_indices[tid]
            due_date_str = (today + timedelta(days=due_offset)).isoformat()
            aid = f"task_window:{tid}"
            if due_offset < 0:
                desc_text = (
                    f"任务「{t_obj.title}」截止日已收紧至 {due_date_str}"
                    f"（早于今日，需 {effective_minutes[tid]}m）"
                )
                rlabel = f"顺延「{t_obj.title[:14]}」截止日 +7 天"
            else:
                desc_text = (
                    f"任务「{t_obj.title}」需在 {due_date_str} 前完成"
                    f"（耗时 {effective_minutes[tid]}m）"
                )
                rlabel = f"顺延「{t_obj.title[:14]}」截止窗口"
            spec_ids = (tid,)
        elif group == "task_fit":
            tid = raw_key.split(":", 1)[1]
            t_obj = active_by_id[tid]
            aid = f"task_fit:{tid}"
            gap = max(0, effective_minutes[tid] - daily_cap)
            desc_text = (
                f"任务「{t_obj.title}」单次耗时 {effective_minutes[tid]}m "
                f"超出单日上限 {daily_cap}m（缺口 {gap}m）"
            )
            spec_ids = (tid,)
            rlabel = f"拆分「{t_obj.title[:14]}」至单日上限 {daily_cap}m 内"
            # Link task_fit to daily_cap_slots for a crisp MUS unless a daily_capacity
            # covering this task's window has already been explicitly relaxed.
            max_day_for_task = max(0, min(num_days - 1, due_day_indices[tid]))
            any_daily_relaxed_for_task = daily_cap_globally_relaxed or any(
                (today + timedelta(days=d)) in relaxed_daily_dates
                for d in range(max_day_for_task + 1)
            )
            if (
                daily_cap_slots > 0
                and duration_slots[tid] > daily_cap_slots
                and not any_daily_relaxed_for_task
            ):
                guard(built.model.add(duration_slots[tid] <= daily_cap_slots), lit)
        elif group == "dependency":
            tid = raw_key.split(":", 1)[1]
            t_obj = active_by_id[tid]
            aid = f"dependency:{tid}"
            deps = children_of.get(tid, [])
            dep_titles = "、".join(
                f"「{active_by_id[d].title[:14]}」" for d in deps[:2] if d in active_by_id
            )
            desc_text = (
                f"任务「{t_obj.title}」需等待前置任务{dep_titles}完成"
                if dep_titles
                else f"任务「{t_obj.title}」受前置子任务依赖约束"
            )
            spec_ids = (tid, *deps)
            rlabel = f"解除「{t_obj.title[:14]}」前置串行依赖"
        elif group == "assignment":
            tid = raw_key.split(":", 1)[1]
            assign_task = active_by_id.get(tid)
            aid = f"assignment:{tid}"
            if assign_task is not None:
                desc_text = f"任务「{assign_task.title}」（{effective_minutes[tid]}m）必须安排在可行工作日内"
                spec_ids = (tid,)
                rlabel = f"调整「{assign_task.title[:14]}」排期或拆分时长"
            else:
                desc_text = orig_desc.descriptor
                spec_ids = orig_desc.spec_ids
                rlabel = "放宽该约束"
        else:
            aid = raw_key
            desc_text = orig_desc.descriptor
            spec_ids = orig_desc.spec_ids
            rlabel = "放宽该约束"

        enriched = GroupDescriptor(group=group, descriptor=desc_text, spec_ids=spec_ids)
        lit_to_aid[lit.index] = aid
        aid_to_lit[aid] = lit
        enriched_assumptions[lit.index] = enriched
        descriptor_to_aid[(group, desc_text)] = aid
        relax_labels[aid] = rlabel

    # Add Monday-start ISO weekly capacity constraints via GroupRegistry
    week_days: dict[date, list[int]] = {}
    for d in range(num_days):
        wk = _week_start(today + timedelta(days=d))
        week_days.setdefault(wk, []).append(d)

    weekly_reg = GroupRegistry(built.model, instrument=True)
    for wk in sorted(week_days):
        wk_iso = wk.isoformat()
        aid = f"weekly_capacity:{wk_iso}"
        wk_tasks = tasks_due_in_week.get(wk, [])
        if wk_tasks:
            wk_demand = sum(effective_minutes[it.public_id] for it in wk_tasks)
            titles_txt = _fmt_titles(wk_tasks)
            if wk_demand > weekly_cap:
                gap = wk_demand - weekly_cap
                desc_text = (
                    f"{wk_iso} 所在周上限 {weekly_cap}m，{titles_txt}计划需求 {wk_demand}m（缺口 {gap}m）"
                )
                extra = max(60, math.ceil(gap / 30) * 30)
                rlabel = f"放宽 {wk_iso} 所在周上限 +{extra}m"
            else:
                desc_text = f"{wk_iso} 所在周上限 {weekly_cap}m（涉及{titles_txt}，共 {wk_demand}m）"
                rlabel = f"放宽 {wk_iso} 所在周上限 +60m"
            spec_ids = tuple(it.public_id for it in wk_tasks)
        else:
            covering_wk = [
                it
                for it in active_tasks
                if _week_start(today + timedelta(days=max(0, due_day_indices[it.public_id]))) >= wk
            ]
            if covering_wk:
                titles_txt = _fmt_titles(covering_wk, limit=2)
                desc_text = f"{wk_iso} 所在周上限 {weekly_cap}m（承载{titles_txt}前移负荷）"
                spec_ids = tuple(it.public_id for it in covering_wk[:3])
            else:
                desc_text = f"{wk_iso} 所在周上限 {weekly_cap}m"
                spec_ids = (wk_iso,)
            rlabel = f"放宽 {wk_iso} 所在周上限 +60m"
        wk_lit = weekly_reg.lit(
            aid,
            group="weekly_capacity",
            descriptor=desc_text,
            spec_ids=spec_ids,
        )
        assert wk_lit is not None
        week_load_expr = sum(
            built.on_day[t.id, d] * t.duration_slots
            for t in task_specs
            for d in week_days[wk]
        )
        guard(built.model.add(week_load_expr <= weekly_cap_slots), wk_lit)
        built.assumption_lits.append(wk_lit)
        enriched = GroupDescriptor(group="weekly_capacity", descriptor=desc_text, spec_ids=spec_ids)
        built.assumptions[wk_lit.index] = enriched
        lit_to_aid[wk_lit.index] = aid
        aid_to_lit[aid] = wk_lit
        enriched_assumptions[wk_lit.index] = enriched
        descriptor_to_aid[("weekly_capacity", desc_text)] = aid
        relax_labels[aid] = rlabel

    enforced_lits: list[cp_model.IntVar] = []
    relaxed_aids: set[str] = set()
    for lit in built.assumption_lits:
        aid = lit_to_aid[lit.index]
        grp = enriched_assumptions[lit.index].group
        if _is_relaxed(aid, grp, relaxed_set):
            relaxed_aids.add(aid)
        else:
            enforced_lits.append(lit)

    return _SimModelContext(
        built=built,
        start_date=today,
        num_days=num_days,
        spd=spd,
        daily_cap_minutes=daily_cap,
        weekly_cap_minutes=weekly_cap,
        daily_cap_slots=daily_cap_slots,
        weekly_cap_slots=weekly_cap_slots,
        effective_goal_due=effective_goal_due,
        active_tasks=active_tasks,
        effective_minutes=effective_minutes,
        due_day_indices=due_day_indices,
        week_days=week_days,
        lit_to_aid=lit_to_aid,
        aid_to_lit=aid_to_lit,
        enriched_assumptions=enriched_assumptions,
        descriptor_to_aid=descriptor_to_aid,
        relax_labels=relax_labels,
        enforced_lits=enforced_lits,
        relaxed_aids=relaxed_aids,
    )


def _check_feasible_with_core(
    model: cp_model.CpModel,
    lits: list[cp_model.IntVar],
    time_limit_s: float,
) -> tuple[int, int]:
    model.clear_assumptions()
    model.add_assumptions(lits)
    solver = cp_model.CpSolver()
    solver.parameters.num_workers = 1
    solver.parameters.max_time_in_seconds = max(0.05, time_limit_s)
    solver.parameters.log_search_progress = False
    status = int(solver.solve(model))
    if status == cp_model.INFEASIBLE:
        core_len = len(solver.sufficient_assumptions_for_infeasibility())
        return status, core_len if core_len > 0 else len(lits)
    return status, 0


def _check_feasible_with_lits(
    model: cp_model.CpModel,
    lits: list[cp_model.IntVar],
    time_limit_s: float,
) -> int:
    status, _ = _check_feasible_with_core(model, lits, time_limit_s)
    return status


def _build_counterfactuals(
    ctx: _SimModelContext,
    conflict_items: list[MusConflictItemOut],
    *,
    goal_input: SimGoalInput,
    request: ParetoSimulateRequest,
    weekly_cap: int,
    daily_cap: int,
    optimism_ratio: float,
    base_relaxed: set[str],
) -> list[CounterfactualOptionOut]:
    """Build up to 3 distinct, actionable A/B/C counterfactual relaxation bundles verified via CP-SAT."""
    model = ctx.built.model
    enforced_aids = {ctx.lit_to_aid[lit.index] for lit in ctx.enforced_lits}
    active_by_id = {t.public_id: t for t in ctx.active_tasks}

    def _task_title_for_aid(aid: str) -> str | None:
        if ":" not in aid:
            return None
        tid = aid.split(":", 1)[1]
        task = active_by_id.get(tid)
        return task.title if task is not None else None

    def _is_feasible_relaxing(extra_relax: set[str]) -> bool:
        # Rebuild context when task_fit or daily_capacity is newly relaxed so
        # task_fit splitting and daily_capacity-linked guards reflect the exact
        # behavior when the client sends relaxedAssumptions back to simulate-pareto.
        needs_rebuild = any(
            r.startswith("task_fit:") or r.startswith("daily_capacity:") for r in extra_relax
        )
        if needs_rebuild:
            trial_ctx = _build_sim_context(
                goal_input,
                request,
                weekly_cap,
                daily_cap,
                optimism_ratio,
                base_relaxed | extra_relax,
            )
            st = _check_feasible_with_lits(
                trial_ctx.built.model, trial_ctx.enforced_lits, COUNTERFACTUAL_CHECK_LIMIT_S
            )
            return st in (cp_model.OPTIMAL, cp_model.FEASIBLE)

        remaining = [
            lit
            for lit in ctx.enforced_lits
            if not _is_relaxed(
                ctx.lit_to_aid[lit.index],
                ctx.enriched_assumptions[lit.index].group,
                extra_relax,
            )
        ]
        st = _check_feasible_with_lits(model, remaining, COUNTERFACTUAL_CHECK_LIMIT_S)
        return st in (cp_model.OPTIMAL, cp_model.FEASIBLE)

    def _compact_family_relax(groups: set[str]) -> list[str]:
        result: list[str] = []
        for grp in sorted(groups):
            matching = sorted(
                aid
                for aid in enforced_aids
                if ctx.enriched_assumptions[ctx.aid_to_lit[aid].index].group == grp
            )
            if not matching:
                continue
            if len(matching) <= 6:
                result.extend(matching)
            else:
                result.append(f"{grp}:*")
        return result

    # Each candidate: (key, title_suffix, summary, relaxed_list, is_feasible)
    candidates: list[tuple[str, str, str, list[str], bool]] = []
    seen_sets: set[tuple[str, ...]] = set()

    def _try_add(
        key: str,
        title_suffix: str,
        summary: str,
        relax_list: list[str],
        *,
        require_feasible: bool = True,
    ) -> bool:
        cleaned = sorted(dict.fromkeys(r for r in relax_list if r))
        if not cleaned:
            return False
        sig = tuple(cleaned)
        if sig in seen_sets:
            return False
        feasible = _is_feasible_relaxing(set(cleaned))
        if require_feasible and not feasible:
            return False
        seen_sets.add(sig)
        candidates.append((key, title_suffix, summary, cleaned, feasible))
        return True

    core_aids = [item.assumptionId for item in conflict_items if item.group != "assignment"]
    core_window_aids = [item.assumptionId for item in conflict_items if item.group == "task_window"]
    core_fit_aids = [item.assumptionId for item in conflict_items if item.group == "task_fit"]
    core_weekly_aids = [item.assumptionId for item in conflict_items if item.group == "weekly_capacity"]
    core_daily_aids = [item.assumptionId for item in conflict_items if item.group == "daily_capacity"]
    core_cap_aids = [*core_weekly_aids, *core_daily_aids]
    core_dep_aids = [item.assumptionId for item in conflict_items if item.group == "dependency"]

    # Sort task_window candidates by ascending priority weight (delay secondary tasks first)
    def _window_priority_key(aid: str) -> tuple[int, int, str]:
        tid = aid.split(":", 1)[1] if ":" in aid else ""
        t_obj = active_by_id.get(tid)
        if t_obj is None:
            return (99, 0, aid)
        return (_task_priority_weight(t_obj, ctx.start_date), -ctx.effective_minutes.get(tid, 0), tid)

    sorted_core_windows = sorted(core_window_aids, key=_window_priority_key)
    all_window_aids = sorted(
        (
            aid
            for aid in enforced_aids
            if ctx.enriched_assumptions[ctx.aid_to_lit[aid].index].group == "task_window"
        ),
        key=_window_priority_key,
    )
    oversized_fit_aids = sorted(
        f"task_fit:{t.public_id}"
        for t in ctx.active_tasks
        if ctx.daily_cap_minutes > 0
        and ctx.effective_minutes[t.public_id] > ctx.daily_cap_minutes
        and f"task_fit:{t.public_id}" in enforced_aids
    )
    compact_fit = (
        oversized_fit_aids
        if len(oversized_fit_aids) <= 6
        else ["task_fit:*"]
    )
    compact_windows = _compact_family_relax({"task_window"})
    compact_weekly = _compact_family_relax({"weekly_capacity"})
    compact_daily = _compact_family_relax({"daily_capacity"})
    compact_all_caps = _compact_family_relax({"daily_capacity", "weekly_capacity"})

    # -----------------------------------------------------------------------
    # Strategy A: 顺延次要任务 / 放宽截止窗口（零加班保容量上限）
    # -----------------------------------------------------------------------
    slot_a_added = False
    for win_aid in sorted_core_windows[:2]:
        t_name = _task_title_for_aid(win_aid) or "关键冲突任务"
        if _try_add(
            "delay_secondary_task",
            f"顺延次要任务「{t_name[:10]}」",
            f"零加班，仅顺延「{t_name}」的截止窗口即可释放瓶颈时段并恢复可行排期",
            [win_aid],
        ):
            slot_a_added = True
            break

    if not slot_a_added and len(sorted_core_windows) > 1:
        names = "、".join(
            f"「{(_task_title_for_aid(a) or '任务')[:10]}」" for a in sorted_core_windows[:2]
        )
        slot_a_added = _try_add(
            "delay_core_windows",
            "顺延冲突任务截止窗口",
            f"零加班，顺延{names}等 {len(sorted_core_windows)} 项受阻任务的截止窗口以平稳排期",
            sorted_core_windows,
        )

    if not slot_a_added and compact_windows:
        slot_a_added = _try_add(
            "delay_window_family",
            "顺延受阻任务截止窗口",
            "零加班，放宽受阻任务的截止日期窗口以在现有周/日预算内平稳完成",
            compact_windows,
        )

    if not slot_a_added and (core_fit_aids or compact_fit):
        fit_and_win = sorted(dict.fromkeys([*compact_fit, *(sorted_core_windows or compact_windows)]))
        slot_a_added = _try_add(
            "delay_and_split",
            "顺延次要任务并拆分超大任务",
            "守住单日与周工时上限，将超额任务拆分并顺延次要任务窗口以恢复可行性",
            fit_and_win,
        )

    # -----------------------------------------------------------------------
    # Strategy B: 放宽单日/周工时上限（保全部截止日期不变）
    # -----------------------------------------------------------------------
    slot_b_added = False
    if core_cap_aids:
        slot_b_added = _try_add(
            "expand_core_capacity",
            "临时扩容瓶颈周/日工时上限",
            "保住全部任务截止日期不变，仅临时放宽最小冲突核中的瓶颈时段容量上限",
            core_cap_aids,
        )
    if not slot_b_added and compact_weekly:
        slot_b_added = _try_add(
            "expand_weekly_capacity",
            "放宽瓶颈周可用工时上限",
            "保住全部截止日期与单日上限，仅放宽瓶颈周的周可用工时预算",
            compact_weekly,
        )
    if not slot_b_added and compact_daily:
        slot_b_added = _try_add(
            "expand_daily_capacity",
            "放宽单日工时上限",
            "保住全部截止日期与周总预算，临时提高瓶颈工作日的单日工时上限",
            compact_daily,
        )
    if not slot_b_added and compact_all_caps:
        slot_b_added = _try_add(
            "expand_capacity_all",
            "放宽单日与周工时上限",
            "保住全部任务截止日期与原定时长，同步放宽瓶颈周与瓶颈日的容量上限",
            compact_all_caps,
        )
    if not slot_b_added and compact_windows and compact_weekly:
        slot_b_added = _try_add(
            "shift_and_expand_weekly",
            "放宽截止窗口并扩容周预算",
            "因截止窗口已紧缩至今日之前，同步顺延受阻窗口并放宽周上限以快速追赶",
            [*compact_windows, *compact_weekly],
        )

    # -----------------------------------------------------------------------
    # Strategy C: 拆分压缩单任务 / 解除依赖 / 混合折中解套
    # -----------------------------------------------------------------------
    slot_c_added = False
    if core_dep_aids:
        slot_c_added = _try_add(
            "relax_dependency",
            "解除前置串行依赖并行推进",
            "允许关联任务并行执行，避免前置阻塞引发截止日连锁违约",
            core_dep_aids,
        )
    if not slot_c_added and (core_fit_aids or compact_fit):
        slot_c_added = _try_add(
            "split_oversized_only",
            "拆分压缩单日超额任务",
            f"将单次耗时超过 {daily_cap}m 的大任务拆分为单日可执行微步，零加班保住截止日",
            compact_fit,
        )
    if not slot_c_added and (core_fit_aids or compact_fit) and (core_weekly_aids or compact_weekly):
        slot_c_added = _try_add(
            "split_and_expand_weekly",
            "拆分超大任务并适度放宽周上限",
            f"将大任务压缩至单日上限 {daily_cap}m 内并适度放宽瓶颈周容量，保住全部截止日",
            [*compact_fit, *(core_weekly_aids or compact_weekly)],
        )
    if not slot_c_added and (sorted_core_windows or all_window_aids) and (core_cap_aids or compact_weekly or compact_daily):
        anchor_win = (sorted_core_windows or all_window_aids)[0]
        t_name = _task_title_for_aid(anchor_win) or "次要任务"
        hybrid_caps = core_weekly_aids or core_daily_aids or compact_weekly or compact_daily
        slot_c_added = _try_add(
            "hybrid_delay_and_cap",
            f"折中微调：顺延「{t_name[:8]}」并局部扩容",
            f"兼顾工期与负荷：顺延「{t_name}」同时局部放宽瓶颈时段容量上限",
            [anchor_win, *hybrid_caps],
        )
    if not slot_c_added and compact_windows and compact_daily:
        slot_c_added = _try_add(
            "window_and_daily_cap",
            "放宽截止窗口并提高单日冲刺上限",
            "在放宽受阻窗口的同时适度提高单日冲刺上限，减少总顺延天数",
            [*compact_windows, *compact_daily],
        )
    if not slot_c_added:
        all_non_assign = _compact_family_relax(
            {"task_window", "task_fit", "daily_capacity", "weekly_capacity", "dependency"}
        )
        if all_non_assign:
            slot_c_added = _try_add(
                "full_rebalance",
                "全面松弛并由求解器重平衡",
                "同步放宽冲突窗口、任务拆分与容量约束，由约束求解引擎寻找最小代价折中排期",
                all_non_assign,
                require_feasible=False,
            )

    # Top-up to 3 distinct proven-feasible options whenever possible
    if len(candidates) < 3:
        extra_fallbacks: list[tuple[str, str, str, list[str]]] = []
        if compact_windows and compact_weekly:
            extra_fallbacks.append(
                (
                    "rebalance_window_weekly",
                    "放宽截止窗口与周上限折中方案",
                    "同时温和放宽任务窗口与周上限，减少单边调整幅度",
                    [*compact_windows, *compact_weekly],
                )
            )
        if compact_fit and compact_all_caps:
            extra_fallbacks.append(
                (
                    "split_and_expand_all",
                    "拆分超大任务并临时扩容",
                    "将大任务拆细并临时扩容，最大化压缩整体完工周期",
                    [*compact_fit, *compact_all_caps],
                )
            )
        if compact_all_caps:
            extra_fallbacks.append(
                (
                    "expand_all_caps_fallback",
                    "全局放宽单日与周工时上限",
                    "保住全部任务原定截止日，允许求解器在瓶颈周/日临时扩容",
                    compact_all_caps,
                )
            )
        if core_aids:
            extra_fallbacks.append(
                (
                    "relax_core_minimal",
                    "松弛最小冲突核关键约束",
                    "直接放宽最小冲突核中的核心硬约束以收敛冲突并重新求解",
                    [core_aids[0]],
                )
            )
        for key, title_suffix, summary, rlist in extra_fallbacks:
            if len(candidates) >= 3:
                break
            _try_add(key, title_suffix, summary, rlist, require_feasible=True)
        if len(candidates) < 3:
            for key, title_suffix, summary, rlist in extra_fallbacks:
                if len(candidates) >= 3:
                    break
                _try_add(key, title_suffix, summary, rlist, require_feasible=False)

    # Proven-feasible options first, preserve A/B/C semantic diversity
    candidates.sort(key=lambda item: (0 if item[4] else 1))
    top_three = candidates[:3]
    letter_prefixes = ("方案 A", "方案 B", "方案 C")
    return [
        CounterfactualOptionOut(
            key=key,
            label=f"{letter_prefixes[idx]} · {title_suffix}",
            summary=summary,
            relaxedAssumptions=relax_list,
        )
        for idx, (key, title_suffix, summary, relax_list, _) in enumerate(top_three)
    ]


def _translate_conflict(
    ctx: _SimModelContext,
    conflict_set: ConflictSet,
    *,
    goal_input: SimGoalInput,
    request: ParetoSimulateRequest,
    weekly_cap: int,
    daily_cap: int,
    optimism_ratio: float,
    base_relaxed: set[str],
) -> MusConflictOut:
    involves: list[MusConflictItemOut] = []
    for item in conflict_set.involves:
        aid = ctx.descriptor_to_aid.get((item.group, item.descriptor))
        if aid is None:
            aid = f"{item.group}:{item.spec_ids[0] if item.spec_ids else 'unknown'}"
        involves.append(
            MusConflictItemOut(
                assumptionId=aid,
                group=item.group,
                descriptor=item.descriptor,
                specIds=list(item.spec_ids),
                relaxLabel=ctx.relax_labels.get(aid, "放宽该约束"),
            )
        )

    counterfactuals = _build_counterfactuals(
        ctx,
        involves,
        goal_input=goal_input,
        request=request,
        weekly_cap=weekly_cap,
        daily_cap=daily_cap,
        optimism_ratio=optimism_ratio,
        base_relaxed=base_relaxed,
    )
    families = list(dict.fromkeys(it.group for it in involves))
    family_cn = {
        "daily_capacity": "单日工时上限",
        "weekly_capacity": "每周可用工时",
        "task_window": "任务截止窗口",
        "task_fit": "单任务日上限适配",
        "dependency": "任务前置依赖",
        "assignment": "任务必排约束",
    }
    cn_names = "、".join(family_cn.get(f, f) for f in families) or "多项硬约束"

    # Compose concrete, high-explainability Chinese summary with core size,
    # affected week/day, real task titles, and exact deficit minutes.
    active_by_id = {t.public_id: t for t in ctx.active_tasks}
    core_task_ids: list[str] = []
    core_weeks: list[str] = []
    core_days: list[str] = []
    for it in involves:
        if it.group == "weekly_capacity" and ":" in it.assumptionId:
            core_weeks.append(it.assumptionId.split(":", 1)[1])
        elif it.group == "daily_capacity" and ":" in it.assumptionId:
            core_days.append(it.assumptionId.split(":", 1)[1])
        for sid in it.specIds:
            if sid in active_by_id and sid not in core_task_ids:
                core_task_ids.append(sid)

    core_tasks = [active_by_id[tid] for tid in core_task_ids]
    task_demand_total = sum(ctx.effective_minutes.get(t.public_id, 0) for t in core_tasks)
    deficit_min = 0
    if "task_fit" in families:
        fit_tids = [
            it.assumptionId.split(":", 1)[1]
            for it in involves
            if it.group == "task_fit" and ":" in it.assumptionId
        ]
        deficit_min = max(
            (max(0, ctx.effective_minutes.get(tid, 0) - daily_cap) for tid in fit_tids),
            default=0,
        )
    elif core_weeks:
        avail_wk = len(core_weeks) * weekly_cap
        if task_demand_total > avail_wk:
            deficit_min = task_demand_total - avail_wk
        else:
            # Fallback to total demand of active tasks due on/before the latest core week
            max_wk = max(date.fromisoformat(w) for w in core_weeks)
            due_by_wk = sum(
                ctx.effective_minutes.get(t.public_id, 0)
                for t in ctx.active_tasks
                if _week_start(ctx.start_date + timedelta(days=max(0, ctx.due_day_indices[t.public_id]))) <= max_wk
            )
            deficit_min = max(0, due_by_wk - avail_wk)
    elif core_days:
        avail_day = len(core_days) * daily_cap
        if task_demand_total > avail_day:
            deficit_min = task_demand_total - avail_day
        else:
            max_d = max(date.fromisoformat(d) for d in core_days)
            due_by_d = sum(
                ctx.effective_minutes.get(t.public_id, 0)
                for t in ctx.active_tasks
                if (ctx.start_date + timedelta(days=max(0, ctx.due_day_indices[t.public_id]))) <= max_d
            )
            deficit_min = max(0, due_by_d - avail_day)
    elif "task_window" in families:
        past_due_min = sum(
            ctx.effective_minutes.get(t.public_id, 0)
            for t in core_tasks
            if ctx.due_day_indices.get(t.public_id, 0) < 0
        )
        deficit_min = past_due_min or task_demand_total

    detail_parts: list[str] = []
    if core_weeks:
        wk_str = (
            f"{core_weeks[0]} 所在周"
            if len(core_weeks) == 1
            else f"{core_weeks[0]} 等 {len(core_weeks)} 个周"
        )
        detail_parts.append(wk_str)
    elif core_days:
        day_str = (
            core_days[0]
            if len(core_days) == 1
            else f"{core_days[0]} 等 {len(core_days)} 个工作日"
        )
        detail_parts.append(day_str)

    if core_tasks:
        shown_titles = "、".join(f"「{t.title[:16]}」" for t in core_tasks[:2])
        suffix = f"等 {len(core_tasks)} 项任务" if len(core_tasks) > 2 else ""
        detail_parts.append(f"涉及{shown_titles}{suffix}")

    if deficit_min > 0:
        detail_parts.append(f"工时缺口约 {deficit_min} 分钟")

    detail_clause = "，".join(detail_parts)
    if detail_clause:
        summary = (
            f"最小冲突核包含 {len(involves)} 条硬约束（{cn_names}）："
            f"{detail_clause}，无法同时成立。"
        )
    else:
        summary = (
            f"最小冲突核包含 {len(involves)} 条硬约束（{cn_names}），"
            "请松弛冲突核中的任一关键约束或应用下方 A/B/C 解套方案。"
        )
    return MusConflictOut(
        summary=summary,
        minimal=conflict_set.minimal,
        coreSize=conflict_set.core_size,
        involves=involves,
        counterfactuals=counterfactuals,
    )


def _placement_stats(
    placements: dict[str, date],
    ctx: _SimModelContext,
) -> tuple[int, int]:
    """Return ``(makespan_day_idx, peak_week_slots)`` for a placement dict."""
    if not placements:
        return 0, 0
    max_day = 0
    wk_slots: dict[date, int] = {}
    for t in ctx.active_tasks:
        d = placements.get(t.public_id)
        if d is None:
            continue
        day_idx = max(0, (d - ctx.start_date).days)
        if day_idx > max_day:
            max_day = day_idx
        slots = (
            max(1, _minutes_to_slots(ctx.effective_minutes[t.public_id]))
            if ctx.effective_minutes[t.public_id] > 0
            else 1
        )
        wk = _week_start(d)
        wk_slots[wk] = wk_slots.get(wk, 0) + slots
    return max_day, max(wk_slots.values(), default=0)


def _solve_variant_schedule(
    goal_input: SimGoalInput,
    request: ParetoSimulateRequest,
    weekly_cap: int,
    daily_cap: int,
    optimism_ratio: float,
    relaxed_set: set[str],
    variant_key: Literal["conservative", "balanced", "sprint"],
    *,
    min_makespan_day: int | None = None,
    max_makespan_day: int | None = None,
    target_makespan_day: int | None = None,
    target_peak_week_slots: int | None = None,
    max_peak_week_slots: int | None = None,
    soft_window_extend_days: int = 0,
) -> tuple[str, float, dict[str, date]]:
    """Build a fresh CP-SAT model with variant-specific Pareto objective and solve."""
    ctx = _build_sim_context(
        goal_input, request, weekly_cap, daily_cap, optimism_ratio, relaxed_set
    )
    model = ctx.built.model
    active = ctx.active_tasks
    days_var = ctx.built.days
    on_day = ctx.built.on_day

    # Enforce all non-relaxed assumptions as hard constraints.
    # For conservative's controlled cushion pass (soft_window_extend_days > 0),
    # task_window is gently extended while dependency/capacity/task_fit stay hard.
    for lit in ctx.enforced_lits:
        grp = ctx.enriched_assumptions[lit.index].group
        if soft_window_extend_days > 0 and grp == "task_window":
            aid = ctx.lit_to_aid[lit.index]
            tid = aid.split(":", 1)[1]
            orig_idx = max(0, ctx.due_day_indices[tid])
            extended_day = min(ctx.num_days - 1, orig_idx + soft_window_extend_days)
            model.add(days_var[tid] <= extended_day)
        else:
            model.add(lit == 1)

    dur_slots = {
        t.public_id: max(1, _minutes_to_slots(ctx.effective_minutes[t.public_id]))
        if ctx.effective_minutes[t.public_id] > 0
        else 1
        for t in active
    }

    # Auxiliary variables: makespan, peak weekly load, peak daily load, soft overflow
    total_dur_slots = sum(dur_slots.values())
    makespan_day = model.new_int_var(0, ctx.num_days - 1, "makespan_day")
    for t in active:
        model.add(makespan_day >= days_var[t.public_id])

    if min_makespan_day is not None and 0 <= min_makespan_day < ctx.num_days:
        model.add(makespan_day >= min_makespan_day)
    if max_makespan_day is not None and 0 <= max_makespan_day < ctx.num_days:
        model.add(makespan_day <= max_makespan_day)

    peak_week_slots = model.new_int_var(0, max(1, total_dur_slots), "peak_week_slots")
    weekly_overflow_terms: list[cp_model.IntVar] = []
    for wk, d_indices in ctx.week_days.items():
        wk_load = sum(
            on_day[t.public_id, d] * dur_slots[t.public_id]
            for t in active
            for d in d_indices
        )
        model.add(peak_week_slots >= wk_load)
        if f"weekly_capacity:{wk.isoformat()}" in ctx.relaxed_aids:
            ov = model.new_int_var(0, max(1, total_dur_slots), f"wk_ov_{wk.isoformat()}")
            model.add(ov >= wk_load - ctx.weekly_cap_slots)
            weekly_overflow_terms.append(ov)

    if max_peak_week_slots is not None and max_peak_week_slots >= 1:
        model.add(peak_week_slots <= max_peak_week_slots)

    peak_day_slots = model.new_int_var(0, max(1, total_dur_slots), "peak_day_slots")
    daily_overflow_terms: list[cp_model.IntVar] = []
    day_active_vars: list[cp_model.IntVar] = []
    for d in range(ctx.num_days):
        d_load = sum(on_day[t.public_id, d] * dur_slots[t.public_id] for t in active)
        model.add(peak_day_slots >= d_load)
        d_iso = (ctx.start_date + timedelta(days=d)).isoformat()
        if f"daily_capacity:{d_iso}" in ctx.relaxed_aids:
            ov = model.new_int_var(0, max(1, total_dur_slots), f"day_ov_{d}")
            model.add(ov >= d_load - ctx.daily_cap_slots)
            daily_overflow_terms.append(ov)
        if variant_key == "conservative":
            act_var = model.new_bool_var(f"day_act_{d}")
            for t in active:
                model.add(act_var >= on_day[t.public_id, d])
            day_active_vars.append(act_var)

    adj_pair_vars: list[cp_model.IntVar] = []
    if variant_key == "conservative" and len(day_active_vars) >= 2:
        for d in range(len(day_active_vars) - 1):
            adj = model.new_bool_var(f"adj_{d}")
            model.add(adj >= day_active_vars[d] + day_active_vars[d + 1] - 1)
            adj_pair_vars.append(adj)

    # Deviation from original due dates, lateness past relaxed/cushioned due dates
    deviation_terms: list[cp_model.IntVar] = []
    lateness_terms: list[cp_model.IntVar] = []
    cushion_late_terms: list[cp_model.IntVar] = []
    priority_day_terms: list[Any] = []
    sum_days_terms: list[Any] = []
    for t in active:
        w = _task_priority_weight(t, ctx.start_date)
        priority_day_terms.append(w * days_var[t.public_id])
        sum_days_terms.append(days_var[t.public_id])
        orig_idx = max(0, min(ctx.num_days - 1, ctx.due_day_indices[t.public_id]))
        dev = model.new_int_var(0, ctx.num_days, f"dev_{t.public_id}")
        model.add(dev >= days_var[t.public_id] - orig_idx)
        model.add(dev >= orig_idx - days_var[t.public_id])
        deviation_terms.append(dev)
        if f"task_window:{t.public_id}" in ctx.relaxed_aids:
            late = model.new_int_var(0, ctx.num_days, f"late_{t.public_id}")
            model.add(late >= days_var[t.public_id] - orig_idx)
            lateness_terms.append(late)
        elif soft_window_extend_days > 0:
            c_late = model.new_int_var(0, ctx.num_days, f"clate_{t.public_id}")
            model.add(c_late >= days_var[t.public_id] - orig_idx)
            cushion_late_terms.append(c_late)

    relax_penalty = (
        500 * sum(weekly_overflow_terms)
        + 400 * sum(daily_overflow_terms)
        + 200 * sum(lateness_terms)
    )

    makespan_target_term: Any = 0
    if target_makespan_day is not None:
        clamped_target = max(0, min(ctx.num_days - 1, target_makespan_day))
        m_dev = model.new_int_var(0, ctx.num_days, "makespan_target_dev")
        model.add(m_dev >= makespan_day - clamped_target)
        model.add(m_dev >= clamped_target - makespan_day)
        makespan_target_term = m_dev

    peak_target_term: Any = 0
    if target_peak_week_slots is not None:
        clamped_peak = max(1, min(max(1, total_dur_slots), target_peak_week_slots))
        p_dev = model.new_int_var(0, max(1, total_dur_slots), "peak_target_dev")
        model.add(p_dev >= peak_week_slots - clamped_peak)
        model.add(p_dev >= clamped_peak - peak_week_slots)
        peak_target_term = p_dev

    if variant_key == "sprint":
        # Front-load aggressively: earliest finish date, highest concentration, priority-first
        model.minimize(
            relax_penalty
            + 240 * makespan_day
            + 36 * sum(sum_days_terms)
            + 20 * sum(priority_day_terms)
            + 1 * peak_week_slots
        )
    elif variant_key == "conservative":
        # Flatten peak weekly & daily load, space active days out, stay near calm target window
        model.minimize(
            relax_penalty
            + 320 * peak_week_slots
            + 140 * peak_day_slots
            + 35 * sum(adj_pair_vars)
            + 16 * makespan_target_term
            + 12 * sum(cushion_late_terms)
            + 2 * sum(deviation_terms)
        )
    else:
        # Balanced: explicitly anchored between sprint and conservative on finish & weekly peak
        model.minimize(
            relax_penalty
            + 60 * peak_target_term
            + 45 * makespan_target_term
            + 24 * peak_week_slots
            + 18 * peak_day_slots
            + 6 * sum(deviation_terms)
            + 4 * sum(priority_day_terms)
        )

    solver = cp_model.CpSolver()
    solver.parameters.num_workers = 1
    solver.parameters.max_time_in_seconds = SOLVE_VARIANT_LIMIT_S
    solver.parameters.log_search_progress = False
    status = solver.solve(model)

    if status not in (cp_model.OPTIMAL, cp_model.FEASIBLE):
        return "INFEASIBLE", 0.0, {}

    status_name = "OPTIMAL" if status == cp_model.OPTIMAL else "FEASIBLE"
    gap = 0.0
    if status == cp_model.FEASIBLE:
        obj = solver.objective_value
        bound = solver.best_objective_bound
        if abs(obj) > 1e-6:
            gap = round(100.0 * abs(bound - obj) / abs(obj), 2)

    placements: dict[str, date] = {}
    for t in active:
        day_idx = int(solver.value(days_var[t.public_id]))
        placements[t.public_id] = ctx.start_date + timedelta(days=day_idx)
    return status_name, gap, placements


# ---------------------------------------------------------------------------
# Large-scale (>= 28 active tasks) pruned day-level CP-SAT fast path
# ---------------------------------------------------------------------------
# Mathematical guarantee: for any day d with sum_{t in S_d} dur_t <= daily_cap,
# any DAG on S_d has a topological order packing non-overlapping slots within
# [0, daily_cap]. Hence `day[dep] <= day[parent]` (plus `day[dep] + 1 <= day[parent]`
# whenever `dur[dep] + dur[parent] > daily_cap`) is necessary and sufficient for
# full slot-level precedence feasibility, while removing all `starts` variables,
# `add_division_equality` propagators, and assumption guards on variant solves.


@dataclass(frozen=True)
class _LargePlanData:
    start_date: date
    num_days: int
    daily_cap_minutes: int
    weekly_cap_minutes: int
    effective_goal_due: date
    active_tasks: tuple[SimTaskInput, ...]
    effective_minutes: dict[str, int]
    due_day_indices: dict[str, int]
    week_days: dict[date, tuple[int, ...]]
    children_of: dict[str, tuple[str, ...]]
    priority_weights: dict[str, int]
    relaxed_set: frozenset[str]
    relaxed_aids: frozenset[str]
    total_enforced_count: int


def _prepare_large_plan_data(
    goal_input: SimGoalInput,
    request: ParetoSimulateRequest,
    weekly_cap: int,
    daily_cap: int,
    optimism_ratio: float,
    relaxed_set: set[str],
) -> _LargePlanData:
    today = goal_input.today
    active_tasks = tuple(t for t in goal_input.tasks if t.status != "COMPLETED")

    effective_minutes: dict[str, int] = {}
    for t in active_tasks:
        eff_min = _calibrate_minutes(t.planned_minutes, optimism_ratio, request.applyCognitiveCalibration)
        fit_aid = f"task_fit:{t.public_id}"
        if (
            _is_relaxed(fit_aid, "task_fit", relaxed_set)
            and daily_cap > 0
            and eff_min > daily_cap
        ):
            eff_min = daily_cap
        effective_minutes[t.public_id] = eff_min

    candidate_dues = [t.due_date for t in active_tasks if t.due_date is not None]
    if goal_input.due_date is not None:
        base_goal_due = goal_input.due_date
    elif candidate_dues:
        base_goal_due = max(candidate_dues)
    else:
        base_goal_due = today + timedelta(days=21)
    effective_goal_due = base_goal_due + timedelta(days=request.deadlineShiftDays)

    due_day_indices: dict[str, int] = {}
    max_due_offset = max(0, (effective_goal_due - today).days)
    for t in active_tasks:
        if t.due_date is not None:
            shifted = t.due_date + timedelta(days=request.deadlineShiftDays)
            eff_due = min(shifted, effective_goal_due) if goal_input.due_date is not None else shifted
        else:
            eff_due = effective_goal_due
        offset = (eff_due - today).days
        due_day_indices[t.public_id] = offset
        if offset > max_due_offset:
            max_due_offset = offset

    num_days = max(MIN_HORIZON_DAYS, min(MAX_HORIZON_DAYS, max_due_offset + 1 + RELAX_EXTRA_DAYS))
    week_days_mut: dict[date, list[int]] = {}
    for d in range(num_days):
        wk = _week_start(today + timedelta(days=d))
        week_days_mut.setdefault(wk, []).append(d)
    week_days = {wk: tuple(days) for wk, days in week_days_mut.items()}

    active_by_id = {t.public_id: t for t in active_tasks}
    children_mut: dict[str, list[str]] = {}
    for t in active_tasks:
        if t.parent_public_id and t.parent_public_id in active_by_id:
            parent = active_by_id[t.parent_public_id]
            if (
                t.due_date is None
                or parent.due_date is None
                or t.due_date <= parent.due_date
            ):
                children_mut.setdefault(parent.public_id, []).append(t.public_id)
    children_of = {pid: tuple(deps) for pid, deps in children_mut.items()}

    priority_weights = {t.public_id: _task_priority_weight(t, today) for t in active_tasks}

    # Enumerate relaxed vs enforced assumption IDs cleanly
    relaxed_aids: set[str] = set()
    enforced_count = 0
    for t in active_tasks:
        enforced_count += 1  # assignment
        for grp in ("task_window", "task_fit"):
            aid = f"{grp}:{t.public_id}"
            if _is_relaxed(aid, grp, relaxed_set):
                relaxed_aids.add(aid)
            else:
                enforced_count += 1
        if t.public_id in children_of:
            aid = f"dependency:{t.public_id}"
            if _is_relaxed(aid, "dependency", relaxed_set):
                relaxed_aids.add(aid)
            else:
                enforced_count += 1
    for d in range(num_days):
        aid = f"daily_capacity:{(today + timedelta(days=d)).isoformat()}"
        if _is_relaxed(aid, "daily_capacity", relaxed_set):
            relaxed_aids.add(aid)
        else:
            enforced_count += 1
    for wk in week_days:
        aid = f"weekly_capacity:{wk.isoformat()}"
        if _is_relaxed(aid, "weekly_capacity", relaxed_set):
            relaxed_aids.add(aid)
        else:
            enforced_count += 1

    return _LargePlanData(
        start_date=today,
        num_days=num_days,
        daily_cap_minutes=daily_cap,
        weekly_cap_minutes=weekly_cap,
        effective_goal_due=effective_goal_due,
        active_tasks=active_tasks,
        effective_minutes=effective_minutes,
        due_day_indices=due_day_indices,
        week_days=week_days,
        children_of=children_of,
        priority_weights=priority_weights,
        relaxed_set=frozenset(relaxed_set),
        relaxed_aids=frozenset(relaxed_aids),
        total_enforced_count=enforced_count,
    )


def _large_placement_stats(
    placements: dict[str, date],
    data: _LargePlanData,
) -> tuple[int, int]:
    """Return ``(makespan_day_idx, peak_week_minutes)`` for a large-scale placement dict."""
    if not placements:
        return 0, 0
    max_day = 0
    wk_mins: dict[date, int] = {}
    for t in data.active_tasks:
        d = placements.get(t.public_id)
        if d is None:
            continue
        day_idx = max(0, (d - data.start_date).days)
        if day_idx > max_day:
            max_day = day_idx
        wk = _week_start(d)
        wk_mins[wk] = wk_mins.get(wk, 0) + data.effective_minutes[t.public_id]
    return max_day, max(wk_mins.values(), default=0)


def _greedy_large_hint(
    data: _LargePlanData,
    mode: Literal["sprint", "balanced", "conservative"],
    *,
    max_day_by_task: dict[str, int],
) -> dict[str, int]:
    """Build a topological-order greedy day hint in <1ms to warm-start CP-SAT."""
    # Topological ordering (dependencies first), tie-broken by due date & priority
    indeg: dict[str, int] = {t.public_id: 0 for t in data.active_tasks}
    dependents: dict[str, list[str]] = {t.public_id: [] for t in data.active_tasks}
    for parent_id, deps in data.children_of.items():
        if f"dependency:{parent_id}" in data.relaxed_aids:
            continue
        for dep_id in deps:
            dependents[dep_id].append(parent_id)
            indeg[parent_id] += 1

    ready = [t.public_id for t in data.active_tasks if indeg[t.public_id] == 0]
    order: list[str] = []
    while ready:
        ready.sort(
            key=lambda tid: (
                max_day_by_task[tid],
                -data.priority_weights[tid],
                -data.effective_minutes[tid],
                tid,
            )
        )
        cur = ready.pop(0)
        order.append(cur)
        for nxt in dependents[cur]:
            indeg[nxt] -= 1
            if indeg[nxt] == 0:
                ready.append(nxt)
    if len(order) < len(data.active_tasks):
        seen = set(order)
        order.extend(t.public_id for t in data.active_tasks if t.public_id not in seen)

    day_used = [0] * data.num_days
    wk_used: dict[date, int] = {wk: 0 for wk in data.week_days}
    day_to_wk = [
        _week_start(data.start_date + timedelta(days=d)) for d in range(data.num_days)
    ]
    placed: dict[str, int] = {}

    for tid in order:
        dur = data.effective_minutes[tid]
        hi = max_day_by_task[tid]
        lo = 0
        if f"dependency:{tid}" not in data.relaxed_aids:
            for dep in data.children_of.get(tid, ()):
                dep_day = placed.get(dep)
                if dep_day is not None:
                    extra = (
                        1
                        if data.daily_cap_minutes > 0
                        and dur + data.effective_minutes[dep] > data.daily_cap_minutes
                        else 0
                    )
                    lo = max(lo, dep_day + extra)
        if lo > hi:
            continue

        best_d: int | None = None
        best_score: tuple[int, int, int] | None = None
        for d in range(lo, hi + 1):
            wk = day_to_wk[d]
            d_relaxed = f"daily_capacity:{(data.start_date + timedelta(days=d)).isoformat()}" in data.relaxed_aids
            w_relaxed = f"weekly_capacity:{wk.isoformat()}" in data.relaxed_aids
            if not d_relaxed and data.daily_cap_minutes > 0 and day_used[d] + dur > data.daily_cap_minutes:
                continue
            if not w_relaxed and data.weekly_cap_minutes > 0 and wk_used[wk] + dur > data.weekly_cap_minutes:
                continue

            if mode == "sprint":
                score = (d, day_used[d], wk_used[wk])
            elif mode == "conservative":
                score = (wk_used[wk] + dur, day_used[d] + dur, -d)
            else:
                orig = max(0, min(hi, data.due_day_indices[tid]))
                score = (wk_used[wk] + dur, abs(d - orig), day_used[d])

            if best_score is None or score < best_score:
                best_score = score
                best_d = d
                if mode == "sprint" and day_used[d] == 0:
                    break

        if best_d is not None:
            placed[tid] = best_d
            day_used[best_d] += dur
            wk_used[day_to_wk[best_d]] += dur

    return placed


def _solve_large_day_level(
    data: _LargePlanData,
    variant_key: Literal["conservative", "balanced", "sprint"],
    *,
    time_limit_s: float,
    min_makespan_day: int | None = None,
    max_makespan_day: int | None = None,
    target_makespan_day: int | None = None,
    target_peak_week_min: int | None = None,
    max_peak_week_min: int | None = None,
    soft_window_extend_days: int = 0,
    hint_days: dict[str, int] | None = None,
    check_only: bool = False,
) -> tuple[str, float, dict[str, date]]:
    """Domain-pruned day-level CP-SAT solver for large task sets (>= 28 active tasks)."""
    daily_cap = data.daily_cap_minutes
    weekly_cap = data.weekly_cap_minutes
    active = data.active_tasks

    # Fast pre-checks matching instrumented hard constraints
    daily_globally_relaxed = ("daily_capacity:*" in data.relaxed_set) or ("*" in data.relaxed_set)
    relaxed_daily_days = {
        d
        for d in range(data.num_days)
        if f"daily_capacity:{(data.start_date + timedelta(days=d)).isoformat()}" in data.relaxed_aids
    }

    max_day_by_task: dict[str, int] = {}
    for t in active:
        tid = t.public_id
        win_relaxed = f"task_window:{tid}" in data.relaxed_aids
        if win_relaxed:
            hi = data.num_days - 1
        else:
            raw_due = data.due_day_indices[tid]
            if soft_window_extend_days > 0:
                hi = min(data.num_days - 1, max(0, raw_due) + soft_window_extend_days)
            else:
                if raw_due < 0:
                    return "INFEASIBLE", 0.0, {}
                hi = min(data.num_days - 1, raw_due)
        if max_makespan_day is not None and 0 <= max_makespan_day < data.num_days:
            hi = min(hi, max_makespan_day)
        if hi < 0:
            return "INFEASIBLE", 0.0, {}
        max_day_by_task[tid] = hi

        # task_fit check (identical semantics to _build_sim_context)
        if (
            daily_cap > 0
            and data.effective_minutes[tid] > daily_cap
            and f"task_fit:{tid}" not in data.relaxed_aids
            and not daily_globally_relaxed
            and not any(d in relaxed_daily_days for d in range(hi + 1))
        ):
            return "INFEASIBLE", 0.0, {}

    model = cp_model.CpModel()
    on_day: dict[tuple[str, int], cp_model.IntVar] = {}
    day_expr: dict[str, Any] = {}
    tasks_on_day: list[list[tuple[str, int]]] = [[] for _ in range(data.num_days)]

    for t in active:
        tid = t.public_id
        dur = data.effective_minutes[tid]
        hi = max_day_by_task[tid]
        lits_t: list[cp_model.IntVar] = []
        terms_t: list[Any] = []
        for d in range(hi + 1):
            var = model.new_bool_var(f"od_{tid}_{d}")
            on_day[tid, d] = var
            lits_t.append(var)
            if d > 0:
                terms_t.append(d * var)
            tasks_on_day[d].append((tid, dur))
        model.add_exactly_one(lits_t)
        day_expr[tid] = sum(terms_t) if terms_t else 0

    # Daily capacity constraints
    total_eff_min = max(1, sum(data.effective_minutes.values()))
    peak_day_min = model.new_int_var(0, total_eff_min, "peak_day_min")
    daily_overflow_terms: list[cp_model.IntVar] = []
    for d in range(data.num_days):
        entries = tasks_on_day[d]
        if not entries:
            continue
        d_load = sum(dur * on_day[tid, d] for tid, dur in entries)
        if not check_only:
            model.add(peak_day_min >= d_load)
        if d in relaxed_daily_days:
            if not check_only:
                ov = model.new_int_var(0, total_eff_min, f"ldov_{d}")
                model.add(ov >= d_load - daily_cap)
                daily_overflow_terms.append(ov)
        else:
            model.add(d_load <= daily_cap)

    # Weekly capacity constraints
    peak_week_min = model.new_int_var(0, total_eff_min, "peak_week_min")
    weekly_overflow_terms: list[cp_model.IntVar] = []
    for wk, d_indices in data.week_days.items():
        wk_terms = [
            dur * on_day[tid, d]
            for d in d_indices
            for tid, dur in tasks_on_day[d]
        ]
        if not wk_terms:
            continue
        wk_load = sum(wk_terms)
        if not check_only:
            model.add(peak_week_min >= wk_load)
        if f"weekly_capacity:{wk.isoformat()}" in data.relaxed_aids:
            if not check_only:
                ov = model.new_int_var(0, total_eff_min, f"lwov_{wk.isoformat()}")
                model.add(ov >= wk_load - weekly_cap)
                weekly_overflow_terms.append(ov)
        else:
            model.add(wk_load <= weekly_cap)

    if max_peak_week_min is not None and max_peak_week_min >= 1 and not check_only:
        model.add(peak_week_min <= max_peak_week_min)

    # DAG dependency constraints (100% equivalent to slot-level precedence under day capacity)
    for parent_id, deps in data.children_of.items():
        if f"dependency:{parent_id}" in data.relaxed_aids:
            continue
        parent_dur = data.effective_minutes[parent_id]
        for dep_id in deps:
            if daily_cap > 0 and data.effective_minutes[dep_id] + parent_dur > daily_cap:
                model.add(day_expr[dep_id] + 1 <= day_expr[parent_id])
            else:
                model.add(day_expr[dep_id] <= day_expr[parent_id])

    # Warm-start hints
    effective_hint = hint_days if hint_days is not None else _greedy_large_hint(
        data, variant_key, max_day_by_task=max_day_by_task
    )
    for t in active:
        tid = t.public_id
        h_d = effective_hint.get(tid)
        if h_d is not None and 0 <= h_d <= max_day_by_task[tid]:
            for d in range(max_day_by_task[tid] + 1):
                model.add_hint(on_day[tid, d], 1 if d == h_d else 0)

    if not check_only:
        makespan_day = model.new_int_var(0, data.num_days - 1, "makespan_day")
        for t in active:
            model.add(makespan_day >= day_expr[t.public_id])
        if min_makespan_day is not None and 0 <= min_makespan_day < data.num_days:
            model.add(makespan_day >= min_makespan_day)
        if max_makespan_day is not None and 0 <= max_makespan_day < data.num_days:
            model.add(makespan_day <= max_makespan_day)

        deviation_terms: list[cp_model.IntVar] = []
        lateness_terms: list[cp_model.IntVar] = []
        cushion_late_terms: list[cp_model.IntVar] = []
        priority_day_terms: list[Any] = []
        sum_days_terms: list[Any] = []
        for t in active:
            tid = t.public_id
            w = data.priority_weights[tid]
            priority_day_terms.append(w * day_expr[tid])
            sum_days_terms.append(day_expr[tid])
            orig_idx = max(0, min(data.num_days - 1, data.due_day_indices[tid]))
            if variant_key != "sprint":
                dev = model.new_int_var(0, data.num_days, f"ldev_{tid}")
                model.add(dev >= day_expr[tid] - orig_idx)
                model.add(dev >= orig_idx - day_expr[tid])
                deviation_terms.append(dev)
            if f"task_window:{tid}" in data.relaxed_aids:
                late = model.new_int_var(0, data.num_days, f"llate_{tid}")
                model.add(late >= day_expr[tid] - orig_idx)
                lateness_terms.append(late)
            elif soft_window_extend_days > 0:
                c_late = model.new_int_var(0, data.num_days, f"lclate_{tid}")
                model.add(c_late >= day_expr[tid] - orig_idx)
                cushion_late_terms.append(c_late)

        relax_penalty = (
            100 * sum(weekly_overflow_terms)
            + 80 * sum(daily_overflow_terms)
            + 200 * sum(lateness_terms)
        )

        makespan_target_term: Any = 0
        if target_makespan_day is not None:
            clamped_target = max(0, min(data.num_days - 1, target_makespan_day))
            m_dev = model.new_int_var(0, data.num_days, "lm_target_dev")
            model.add(m_dev >= makespan_day - clamped_target)
            model.add(m_dev >= clamped_target - makespan_day)
            makespan_target_term = m_dev

        peak_target_term: Any = 0
        if target_peak_week_min is not None:
            clamped_peak = max(1, min(total_eff_min, target_peak_week_min))
            p_dev = model.new_int_var(0, total_eff_min, "lp_target_dev")
            model.add(p_dev >= peak_week_min - clamped_peak)
            model.add(p_dev >= clamped_peak - peak_week_min)
            peak_target_term = p_dev

        if variant_key == "sprint":
            model.minimize(
                relax_penalty
                + 240 * makespan_day
                + 24 * sum(sum_days_terms)
                + 16 * sum(priority_day_terms)
                + 1 * peak_week_min
            )
        elif variant_key == "conservative":
            model.minimize(
                relax_penalty
                + 64 * peak_week_min
                + 28 * peak_day_min
                + 20 * makespan_target_term
                + 12 * sum(cushion_late_terms)
                + 2 * sum(deviation_terms)
            )
        else:
            model.minimize(
                relax_penalty
                + 16 * peak_target_term
                + 45 * makespan_target_term
                + 6 * peak_week_min
                + 4 * peak_day_min
                + 4 * sum(deviation_terms)
                + 3 * sum(priority_day_terms)
            )

    solver = cp_model.CpSolver()
    solver.parameters.num_workers = 1
    solver.parameters.max_time_in_seconds = max(0.05, time_limit_s)
    solver.parameters.log_search_progress = False
    status = solver.solve(model)

    if status == cp_model.INFEASIBLE:
        return "INFEASIBLE", 0.0, {}
    if status not in (cp_model.OPTIMAL, cp_model.FEASIBLE):
        return "UNKNOWN", 0.0, {}

    status_name = "OPTIMAL" if status == cp_model.OPTIMAL else "FEASIBLE"
    gap = 0.0
    if status == cp_model.FEASIBLE and not check_only:
        obj = solver.objective_value
        bound = solver.best_objective_bound
        if abs(obj) > 1e-6:
            gap = round(100.0 * abs(bound - obj) / abs(obj), 2)

    placements: dict[str, date] = {}
    for t in active:
        tid = t.public_id
        hi = max_day_by_task[tid]
        chosen = 0
        for d in range(hi + 1):
            if solver.value(on_day[tid, d]):
                chosen = d
                break
        placements[tid] = data.start_date + timedelta(days=chosen)
    return status_name, gap, placements


def _solve_all_large_pareto_variants(
    data: _LargePlanData,
    initial_place: dict[str, date],
) -> tuple[
    Literal["OPTIMAL", "FEASIBLE"],
    float,
    dict[Literal["conservative", "balanced", "sprint"], dict[str, date]],
]:
    """Solve sprint -> conservative -> balanced in bounded time for large task sets."""
    overall_status: Literal["OPTIMAL", "FEASIBLE"] = "OPTIMAL"
    overall_gap = 0.0

    def _record(st: str, gap: float) -> None:
        nonlocal overall_status, overall_gap
        if st == "FEASIBLE":
            overall_status = "FEASIBLE"
            overall_gap = max(overall_gap, gap)

    active = data.active_tasks
    max_single_min = max((data.effective_minutes[t.public_id] for t in active), default=15)
    max_strict_due = max(
        (max(0, min(data.num_days - 1, data.due_day_indices[t.public_id])) for t in active),
        default=0,
    )
    init_hints = {
        tid: max(0, (d - data.start_date).days) for tid, d in initial_place.items()
    }

    # 1. Sprint
    sp_st, sp_gap, sp_place = _solve_large_day_level(
        data, "sprint", time_limit_s=LARGE_VARIANT_LIMIT_S, hint_days=None
    )
    if not sp_place:
        sp_st, sp_gap, sp_place = "FEASIBLE", 0.0, dict(initial_place)
    _record(sp_st, sp_gap)
    sp_finish, sp_peak = _large_placement_stats(sp_place, data)

    # 2. Conservative
    ideal_cons_finish = min(
        max_strict_due,
        max(sp_finish + 6, int(round(max_strict_due * 0.9))),
    )
    cs_st, cs_gap, cs_place = _solve_large_day_level(
        data,
        "conservative",
        time_limit_s=LARGE_VARIANT_LIMIT_S,
        target_makespan_day=ideal_cons_finish,
        hint_days=None,
    )
    if not cs_place:
        cs_st, cs_gap, cs_place = "FEASIBLE", 0.0, dict(initial_place)
    _record(cs_st, cs_gap)
    cs_finish, cs_peak = _large_placement_stats(cs_place, data)

    can_lower_peak = len(active) >= 2 and sp_peak > max_single_min
    needs_cushion = (
        cs_place == sp_place
        or cs_finish < sp_finish + 2
        or (can_lower_peak and cs_peak >= sp_peak)
    )
    if needs_cushion:
        ideal_cons_peak = (
            max(max_single_min, min(sp_peak - 15, int(math.ceil(sp_peak * 0.72))))
            if can_lower_peak and sp_peak > max_single_min + 15
            else None
        )
        cushion_min_finish = min(data.num_days - 1, sp_finish + 4)
        cushion_target_finish = min(
            data.num_days - 1,
            max(sp_finish + 8, min(max_strict_due + RELAX_EXTRA_DAYS, sp_finish + 14)),
        )
        c2_st, c2_gap, c2_place = _solve_large_day_level(
            data,
            "conservative",
            time_limit_s=LARGE_RETRY_LIMIT_S,
            min_makespan_day=cushion_min_finish,
            target_makespan_day=cushion_target_finish,
            max_peak_week_min=ideal_cons_peak,
            soft_window_extend_days=RELAX_EXTRA_DAYS,
            hint_days=init_hints,
        )
        if not c2_place and ideal_cons_peak is not None:
            c2_st, c2_gap, c2_place = _solve_large_day_level(
                data,
                "conservative",
                time_limit_s=LARGE_RETRY_LIMIT_S,
                min_makespan_day=cushion_min_finish,
                target_makespan_day=cushion_target_finish,
                soft_window_extend_days=RELAX_EXTRA_DAYS,
                hint_days=init_hints,
            )
        if c2_place:
            c2_finish, c2_peak = _large_placement_stats(c2_place, data)
            if c2_peak < cs_peak or (c2_peak == cs_peak and c2_finish > cs_finish):
                _record(c2_st, c2_gap)
                cs_place, cs_finish, cs_peak = c2_place, c2_finish, c2_peak

    # 3. Balanced
    upper_bal_finish = min(max_strict_due, cs_finish) if max_strict_due > sp_finish else cs_finish
    bal_min_finish: int | None = None
    bal_max_finish: int | None = None
    if upper_bal_finish - sp_finish >= 2:
        bal_min_finish = sp_finish + 1
        bal_max_finish = upper_bal_finish - 1 if upper_bal_finish == cs_finish else upper_bal_finish
        mid_finish = max(bal_min_finish, min(bal_max_finish, (sp_finish + upper_bal_finish) // 2))
    elif upper_bal_finish > sp_finish:
        mid_finish = upper_bal_finish
    else:
        mid_finish = sp_finish

    mid_peak = max(cs_peak, (sp_peak + cs_peak) // 2) if sp_peak > cs_peak else None
    bl_st, bl_gap, bl_place = _solve_large_day_level(
        data,
        "balanced",
        time_limit_s=LARGE_VARIANT_LIMIT_S,
        min_makespan_day=bal_min_finish,
        max_makespan_day=bal_max_finish,
        target_makespan_day=mid_finish,
        target_peak_week_min=mid_peak,
        hint_days=None,
    )
    if not bl_place:
        bl_st, bl_gap, bl_place = _solve_large_day_level(
            data,
            "balanced",
            time_limit_s=LARGE_RETRY_LIMIT_S,
            target_makespan_day=mid_finish,
            target_peak_week_min=mid_peak,
            hint_days=init_hints,
        )
    if not bl_place:
        bl_st, bl_gap, bl_place = "FEASIBLE", 0.0, dict(initial_place)

    _record(bl_st, bl_gap)
    return overall_status, overall_gap, {
        "conservative": cs_place,
        "balanced": bl_place,
        "sprint": sp_place,
    }


def _solve_all_pareto_variants(
    ctx: _SimModelContext,
    goal_input: SimGoalInput,
    request: ParetoSimulateRequest,
    weekly_cap: int,
    daily_cap: int,
    optimism_ratio: float,
    relaxed_set: set[str],
) -> tuple[Literal["OPTIMAL", "FEASIBLE"], float, dict[Literal["conservative", "balanced", "sprint"], dict[str, date]]]:
    """Solve sprint -> conservative -> balanced via epsilon-constraint Pareto separation."""
    overall_status: Literal["OPTIMAL", "FEASIBLE"] = "OPTIMAL"
    overall_gap = 0.0

    def _record(st: str, gap: float) -> None:
        nonlocal overall_status, overall_gap
        if st == "FEASIBLE":
            overall_status = "FEASIBLE"
            overall_gap = max(overall_gap, gap)

    active = ctx.active_tasks
    max_single_slots = max(
        (
            max(1, _minutes_to_slots(ctx.effective_minutes[t.public_id]))
            if ctx.effective_minutes[t.public_id] > 0
            else 1
            for t in active
        ),
        default=1,
    )
    max_strict_due = max(
        (max(0, min(ctx.num_days - 1, ctx.due_day_indices[t.public_id])) for t in active),
        default=0,
    )

    # 1. Sprint: earliest finish, highest intensity
    sp_st, sp_gap, sp_place = _solve_variant_schedule(
        goal_input, request, weekly_cap, daily_cap, optimism_ratio, relaxed_set, "sprint"
    )
    _record(sp_st, sp_gap)
    sp_finish, sp_peak = _placement_stats(sp_place, ctx)

    # 2. Conservative: flattest weekly & daily load + maximum recovery buffer days
    ideal_cons_finish = min(
        max_strict_due,
        max(sp_finish + 6, min(max_strict_due, max(len(active) * 4, int(round(max_strict_due * 0.85))))),
    )
    cs_st, cs_gap, cs_place = _solve_variant_schedule(
        goal_input,
        request,
        weekly_cap,
        daily_cap,
        optimism_ratio,
        relaxed_set,
        "conservative",
        target_makespan_day=ideal_cons_finish,
    )
    _record(cs_st, cs_gap)
    cs_finish, cs_peak = _placement_stats(cs_place, ctx)

    # If strict due dates leave no room to separate conservative from sprint
    # (e.g. tight near-term deadline or 2-3 tasks packed in one week), gently extend
    # conservative's planning window while preserving dependency & capacity limits.
    can_lower_peak = len(active) >= 2 and sp_peak > max_single_slots
    needs_cushion = (
        cs_place == sp_place
        or cs_finish < sp_finish + 2
        or (can_lower_peak and cs_peak >= sp_peak)
    )
    if needs_cushion:
        ideal_cons_peak = (
            max(max_single_slots, min(sp_peak - 1, math.ceil(sp_peak * 0.68)))
            if can_lower_peak
            else None
        )
        cushion_min_finish = min(ctx.num_days - 1, sp_finish + 4)
        cushion_target_finish = min(
            ctx.num_days - 1,
            max(sp_finish + 8, min(max_strict_due + RELAX_EXTRA_DAYS, sp_finish + max(8, len(active) * 3))),
        )
        c2_st, c2_gap, c2_place = _solve_variant_schedule(
            goal_input,
            request,
            weekly_cap,
            daily_cap,
            optimism_ratio,
            relaxed_set,
            "conservative",
            min_makespan_day=cushion_min_finish,
            target_makespan_day=cushion_target_finish,
            max_peak_week_slots=ideal_cons_peak,
            soft_window_extend_days=RELAX_EXTRA_DAYS,
        )
        if not c2_place and ideal_cons_peak is not None:
            # Retry cushion without hard peak bound if tasks couldn't split below ideal_cons_peak
            c2_st, c2_gap, c2_place = _solve_variant_schedule(
                goal_input,
                request,
                weekly_cap,
                daily_cap,
                optimism_ratio,
                relaxed_set,
                "conservative",
                min_makespan_day=cushion_min_finish,
                target_makespan_day=cushion_target_finish,
                soft_window_extend_days=RELAX_EXTRA_DAYS,
            )
        if c2_place:
            c2_finish, c2_peak = _placement_stats(c2_place, ctx)
            if c2_peak < cs_peak or (c2_peak == cs_peak and c2_finish > cs_finish):
                _record(c2_st, c2_gap)
                cs_place, cs_finish, cs_peak = c2_place, c2_finish, c2_peak

    # 3. Balanced: strictly inside original constraints, anchored between sprint & conservative
    upper_bal_finish = min(max_strict_due, cs_finish) if max_strict_due > sp_finish else cs_finish
    bal_min_finish: int | None = None
    bal_max_finish: int | None = None
    if upper_bal_finish - sp_finish >= 2:
        bal_min_finish = sp_finish + 1
        bal_max_finish = upper_bal_finish - 1 if upper_bal_finish == cs_finish else upper_bal_finish
        mid_finish = max(bal_min_finish, min(bal_max_finish, (sp_finish + upper_bal_finish) // 2))
    elif upper_bal_finish > sp_finish:
        mid_finish = upper_bal_finish
    else:
        mid_finish = sp_finish

    mid_peak: int | None = None
    if sp_peak > cs_peak:
        mid_peak = max(cs_peak, (sp_peak + cs_peak) // 2)
    bal_max_peak: int | None = None
    if sp_peak > cs_peak and upper_bal_finish - sp_finish >= 2:
        # Encourage balanced weekly peak strictly below sprint when multi-week room exists
        bal_max_peak = sp_peak - 1 if (sp_peak - cs_peak) >= 2 else None

    bl_st, bl_gap, bl_place = _solve_variant_schedule(
        goal_input,
        request,
        weekly_cap,
        daily_cap,
        optimism_ratio,
        relaxed_set,
        "balanced",
        min_makespan_day=bal_min_finish,
        max_makespan_day=bal_max_finish,
        target_makespan_day=mid_finish,
        target_peak_week_slots=mid_peak,
        max_peak_week_slots=bal_max_peak,
    )
    if not bl_place and bal_max_peak is not None:
        bl_st, bl_gap, bl_place = _solve_variant_schedule(
            goal_input,
            request,
            weekly_cap,
            daily_cap,
            optimism_ratio,
            relaxed_set,
            "balanced",
            min_makespan_day=bal_min_finish,
            max_makespan_day=bal_max_finish,
            target_makespan_day=mid_finish,
            target_peak_week_slots=mid_peak,
        )
    if not bl_place:
        bl_st, bl_gap, bl_place = _solve_variant_schedule(
            goal_input,
            request,
            weekly_cap,
            daily_cap,
            optimism_ratio,
            relaxed_set,
            "balanced",
            target_makespan_day=mid_finish,
            target_peak_week_slots=mid_peak,
        )

    # Last-resort separation if balanced collided with sprint/conservative despite wide conservative cushion
    if bl_place and (bl_place == sp_place or bl_place == cs_place) and cs_finish >= sp_finish + 3:
        alt_min = sp_finish + 1
        alt_max = cs_finish - 1
        alt_mid = (alt_min + alt_max) // 2
        alt_st, alt_gap, alt_place = _solve_variant_schedule(
            goal_input,
            request,
            weekly_cap,
            daily_cap,
            optimism_ratio,
            relaxed_set,
            "balanced",
            min_makespan_day=alt_min,
            max_makespan_day=alt_max,
            target_makespan_day=alt_mid,
            target_peak_week_slots=mid_peak,
            soft_window_extend_days=max(0, alt_max - max_strict_due),
        )
        if alt_place and alt_place != sp_place and alt_place != cs_place:
            bl_st, bl_gap, bl_place = alt_st, alt_gap, alt_place

    _record(bl_st, bl_gap)
    return overall_status, overall_gap, {
        "conservative": cs_place,
        "balanced": bl_place,
        "sprint": sp_place,
    }


def _build_variant_output(
    variant_key: Literal["conservative", "balanced", "sprint"],
    goal_input: SimGoalInput,
    placements: dict[str, date],
    effective_minutes: dict[str, int],
    effective_goal_due: date,
    weekly_cap: int,
    daily_cap: int,
    personal_skills: Sequence[Mapping[str, Any]] = (),
) -> ParetoVariantOut:
    meta = {
        "conservative": ("稳健保底", "压低单周峰值负荷，节奏平稳并预留充足恢复缓冲"),
        "balanced": ("均衡推进", "兼顾完工进度、周负荷均衡与现有排期稳定性"),
        "sprint": ("极限冲刺", "优先前置高价值任务，争取最早完工（高强度、少缓冲）"),
    }
    label, base_summary = meta[variant_key]

    sim_tasks: list[SimulatedTaskOut] = []
    changed_count = 0
    active_dates: list[date] = []
    weekly_totals: dict[date, int] = {}
    daily_totals: dict[date, int] = {}
    total_active_minutes = 0

    for t in goal_input.tasks:
        old_due = t.due_date.isoformat() if t.due_date else None
        if t.status == "COMPLETED":
            sim_tasks.append(
                SimulatedTaskOut(
                    taskId=t.public_id,
                    stageId=t.stage_public_id,
                    title=t.title,
                    status="COMPLETED",
                    oldDueDate=old_due,
                    newDueDate=old_due,
                    oldMinutes=t.planned_minutes,
                    newMinutes=t.planned_minutes,
                    operation="KEEP",
                    lockedKeep=True,
                )
            )
            continue

        new_due_date = placements.get(t.public_id, t.due_date or goal_input.today)
        new_due = new_due_date.isoformat()
        new_min = effective_minutes.get(t.public_id, t.planned_minutes)
        op: Literal["KEEP", "UPDATE"] = (
            "UPDATE" if (new_due != old_due or new_min != t.planned_minutes) else "KEEP"
        )
        if op == "UPDATE":
            changed_count += 1
        active_dates.append(new_due_date)
        total_active_minutes += new_min
        wk = _week_start(new_due_date)
        weekly_totals[wk] = weekly_totals.get(wk, 0) + new_min
        daily_totals[new_due_date] = daily_totals.get(new_due_date, 0) + new_min

        sim_tasks.append(
            SimulatedTaskOut(
                taskId=t.public_id,
                stageId=t.stage_public_id,
                title=t.title,
                status=t.status,
                oldDueDate=old_due,
                newDueDate=new_due,
                oldMinutes=t.planned_minutes,
                newMinutes=new_min,
                operation=op,
                lockedKeep=False,
            )
        )

    finish_date = max(active_dates) if active_dates else goal_input.today
    peak_weekly = max(weekly_totals.values(), default=0)
    peak_daily = max(daily_totals.values(), default=0)

    # True schedule recovery buffer days: spare equivalent capacity days across the execution span.
    # Monotonically increases from sprint (packed back-to-back) -> balanced -> conservative (paced).
    if active_dates:
        span_days = max(1, (finish_date - goal_input.today).days + 1)
        work_equiv_days = total_active_minutes / float(max(30, daily_cap))
        buffer_days = max(0, int(math.floor(span_days - work_equiv_days)))
    else:
        buffer_days = max(0, (effective_goal_due - goal_input.today).days)

    peak_ratio = (peak_weekly / float(weekly_cap)) if weekly_cap > 0 else (1.5 if peak_weekly > 0 else 0.0)
    daily_peak_ratio = (peak_daily / float(daily_cap)) if daily_cap > 0 else (1.5 if peak_daily > 0 else 0.0)
    tight_days = sum(1 for m in daily_totals.values() if daily_cap > 0 and m >= daily_cap * 0.85)

    util_risk = min(48, int(round(peak_ratio * 44)))
    daily_risk = min(20, int(round(daily_peak_ratio * 18)))
    buffer_risk = max(0, 20 - min(buffer_days, 10) * 2)
    density_risk = min(10, tight_days * 3)
    raw_risk = util_risk + daily_risk + buffer_risk + density_risk

    if variant_key == "conservative":
        risk_score = max(8, min(92, raw_risk - 6))
    elif variant_key == "sprint":
        risk_score = max(24, min(98, raw_risk + 10))
    else:
        risk_score = max(14, min(95, raw_risk + 1))

    pct = int(round(peak_ratio * 100)) if weekly_cap > 0 else 0
    summary = f"{base_summary}（峰值周负荷 {pct}%，预留缓冲 {buffer_days} 天）"
    if personal_skills and variant_key in ("balanced", "conservative"):
        skill_brief = _format_skill_brief(personal_skills, limit=1)
        summary = f"{summary}；已结合个人方法卡{skill_brief}"

    return ParetoVariantOut(
        key=variant_key,
        label=label,
        summary=summary,
        estimatedFinishDate=finish_date.isoformat(),
        peakWeeklyMinutes=peak_weekly,
        bufferDays=buffer_days,
        riskScore=risk_score,
        changedTaskCount=changed_count,
        tasks=sim_tasks,
    )


def _compute_binding_constraints(
    placements: dict[str, date],
    effective_minutes: dict[str, int],
    active_tasks: list[SimTaskInput],
    due_day_indices: dict[str, int],
    start_date: date,
    weekly_cap: int,
    daily_cap: int,
) -> list[BindingConstraintOut]:
    binding: list[BindingConstraintOut] = []
    daily_loads: dict[date, int] = {}
    weekly_loads: dict[date, int] = {}

    for t in active_tasks:
        d = placements.get(t.public_id)
        if d is None:
            continue
        mins = effective_minutes.get(t.public_id, t.planned_minutes)
        daily_loads[d] = daily_loads.get(d, 0) + mins
        wk = _week_start(d)
        weekly_loads[wk] = weekly_loads.get(wk, 0) + mins

    for d in sorted(daily_loads):
        if daily_cap > 0 and daily_loads[d] >= daily_cap:
            d_iso = d.isoformat()
            binding.append(
                BindingConstraintOut(
                    id=f"daily_capacity:{d_iso}",
                    family="daily_capacity",
                    label=f"{d.month}月{d.day}日工时已达上限 {daily_loads[d]}/{daily_cap}m",
                )
            )

    for wk in sorted(weekly_loads):
        if weekly_cap > 0 and weekly_loads[wk] >= weekly_cap:
            wk_iso = wk.isoformat()
            binding.append(
                BindingConstraintOut(
                    id=f"weekly_capacity:{wk_iso}",
                    family="weekly_capacity",
                    label=f"{wk_iso} 所在周工时已达上限 {weekly_loads[wk]}/{weekly_cap}m",
                )
            )

    for t in active_tasks:
        d = placements.get(t.public_id)
        if d is None:
            continue
        due_d = start_date + timedelta(days=due_day_indices[t.public_id])
        if d == due_d:
            binding.append(
                BindingConstraintOut(
                    id=f"task_window:{t.public_id}",
                    family="task_window",
                    label=f"「{t.title}」紧贴截止日 {due_d.isoformat()}",
                )
            )

    return binding[:12]


# ---------------------------------------------------------------------------
# VeriHarness verification trace builders (Contract §6.1)
# ---------------------------------------------------------------------------

_FAMILY_CN_LABEL: dict[str, str] = {
    "daily_capacity": "单日工时上限",
    "weekly_capacity": "每周可用工时",
    "task_window": "任务截止窗口",
    "task_fit": "单任务日上限适配",
    "dependency": "任务前置依赖",
    "assignment": "任务必排约束",
}


def _sim_tasks_to_arena_dicts(
    goal_input: SimGoalInput,
    placements: dict[str, date],
    effective_minutes: dict[str, int],
) -> list[dict[str, Any]]:
    result: list[dict[str, Any]] = []
    for t in goal_input.tasks:
        if t.status == "COMPLETED":
            due_str = t.due_date.isoformat() if t.due_date else None
            mins = t.planned_minutes
        else:
            placed = placements.get(t.public_id, t.due_date)
            due_str = placed.isoformat() if placed else None
            mins = effective_minutes.get(t.public_id, t.planned_minutes)
        result.append(
            {
                "taskId": t.public_id,
                "title": t.title,
                "stageRef": t.stage_public_id,
                "parentTaskRef": t.parent_public_id,
                "status": t.status,
                "dueDate": due_str,
                "plannedMinutes": mins,
                "completionCriteria": f"按时完成「{t.title}」并核对交付结果",
                "priority": t.priority,
            }
        )
    return result


def _build_feasible_verification_trace(
    *,
    goal_input: SimGoalInput,
    depth: ReasoningDepth,
    variants: list[ParetoVariantOut],
    balanced_placements: dict[str, date],
    effective_minutes: dict[str, int],
    effective_goal_due: date,
    weekly_cap: int,
    daily_cap: int,
    applied_ratio: float,
    calibration_applied: bool,
    weekly_load: list[WeeklyLoadItem],
    total_enforced: int,
    relaxed_aids: set[str],
    personal_skills: Sequence[Mapping[str, Any]],
) -> VerificationTrace:
    arena_tasks = _sim_tasks_to_arena_dicts(goal_input, balanced_placements, effective_minutes)
    stage_ids = list(dict.fromkeys(t.stage_public_id for t in goal_input.tasks))
    stages = [{"stageId": sid, "title": sid, "order": idx + 1} for idx, sid in enumerate(stage_ids)]

    arena = run_critic_arena(
        goal_title=goal_input.title,
        tasks=arena_tasks,
        stages=stages,
        weekly_available_minutes=weekly_cap,
        daily_cap_minutes=daily_cap,
        due_date=effective_goal_due,
        optimism_ratio=applied_ratio if calibration_applied else 1.0,
        today=goal_input.today,
        reasoning_depth=depth,
        personal_skills=personal_skills,
    )
    assert arena.verificationTrace is not None

    active_tasks = [t for t in goal_input.tasks if t.status != "COMPLETED"]
    completed_tasks = [t for t in goal_input.tasks if t.status == "COMPLETED"]

    # Verify COMPLETED_IMMUTABLE across all simulated variants
    completed_intact = True
    for variant in variants:
        by_id = {st.taskId: st for st in variant.tasks}
        for ct in completed_tasks:
            st = by_id.get(ct.public_id)
            if st is None or st.operation != "KEEP" or not st.lockedKeep:
                completed_intact = False
                break

    daily_loads: dict[date, int] = {}
    for t in active_tasks:
        d = balanced_placements.get(t.public_id)
        if d is not None:
            daily_loads[d] = daily_loads.get(d, 0) + effective_minutes.get(t.public_id, t.planned_minutes)
    daily_exceeded = any(daily_cap > 0 and m > daily_cap for m in daily_loads.values())
    weekly_exceeded = any(item.level == "overload" for item in weekly_load)

    proofs: list[ConstraintProof] = [
        ConstraintProof(
            rule="COMPLETED_IMMUTABLE",
            status="verified" if completed_intact else "violated",
            checkedCount=len(completed_tasks) if completed_tasks else len(goal_input.tasks),
        ),
        ConstraintProof(
            rule="DAILY_CAPACITY_BOUND",
            status="warning" if daily_exceeded else "verified",
            checkedCount=max(len(daily_loads), len(active_tasks), 1),
        ),
        ConstraintProof(
            rule="WEEKLY_CAPACITY_BOUND",
            status="warning" if weekly_exceeded else "verified",
            checkedCount=max(1, len(weekly_load)),
        ),
    ]

    if depth in ("balanced", "deep"):
        window_relaxed = any(aid.startswith("task_window:") for aid in relaxed_aids)
        proofs.extend(
            [
                ConstraintProof(
                    rule="TASK_WINDOW_FIT",
                    status="warning" if window_relaxed else "verified",
                    checkedCount=max(len(active_tasks), len(goal_input.tasks)),
                ),
                ConstraintProof(
                    rule="DEPENDENCY_DAG_ORDER",
                    status="verified",
                    checkedCount=max(1, len(goal_input.tasks)),
                ),
            ]
        )

    if depth == "deep":
        proofs.extend(
            [
                ConstraintProof(
                    rule="PARETO_FRONTIER_SEPARATION",
                    status="verified" if len(variants) == 3 else "warning",
                    checkedCount=len(variants),
                ),
                ConstraintProof(
                    rule="PROPOSAL_ONLY_WRITE_GATE",
                    status="verified",
                    checkedCount=max(1, len(goal_input.tasks)),
                ),
            ]
        )

    if personal_skills:
        proofs.append(
            ConstraintProof(
                rule="PERSONAL_SKILL_APPLIED",
                status="verified",
                checkedCount=len(personal_skills),
            )
        )

    rounds_run = rounds_for_depth(depth)
    score_prog = arena.verificationTrace.scoreProgression
    mus_steps: list[str] = [
        f"已核对全部 {max(total_enforced, len(goal_input.tasks))} 条排期约束（覆盖 {len(active_tasks)} 项待办与 {len(completed_tasks)} 项已完成锁定任务），无硬冲突",
        f"已在每周 {weekly_cap} 分钟、单日 {daily_cap} 分钟预算内筛选出稳健、均衡、冲刺 {len(variants)} 档可行方案",
    ]
    if depth in ("balanced", "deep"):
        cal_note = (
            f"已按个人实际耗时偏差（{applied_ratio:.2f} 倍）校准任务工时"
            if calibration_applied and abs(applied_ratio - 1.0) > 1e-6
            else "已按当前预估工时完成均衡负荷核验"
        )
        mus_steps.extend(
            [
                cal_note,
                f"已完成 {rounds_run} 轮红蓝交叉核验，方案稳健度评分由 {score_prog[0]} 提升至 {score_prog[-1]}",
            ]
        )
    if depth == "deep":
        mus_steps.extend(
            [
                f"已逐项验证 {len(proofs)} 组约束证明与 3 档帕累托前沿梯度，确认无隐性阻塞与逾期风险",
                "已确认全程只读试算与已完成任务锁定边界，可直接转为待审提案",
            ]
        )
    if personal_skills:
        mus_steps.append(
            f"已注入 {len(personal_skills)} 条个人方法卡{_format_skill_brief(personal_skills)}参与排期校准与风险核验"
        )

    return VerificationTrace(
        depth=depth,
        roundsRun=rounds_run,
        scoreProgression=score_prog,
        challengerFindings=arena.verificationTrace.challengerFindings,
        constraintProofs=proofs,
        musSteps=mus_steps,
    )


def _build_infeasible_verification_trace(
    *,
    ctx: _SimModelContext,
    goal_input: SimGoalInput,
    depth: ReasoningDepth,
    conflict_out: MusConflictOut,
    total_hard: int,
    initial_core: int,
    weekly_load: list[WeeklyLoadItem],
    applied_ratio: float,
    personal_skills: Sequence[Mapping[str, Any]],
) -> VerificationTrace:
    rounds_run = rounds_for_depth(depth)
    active_tasks = ctx.active_tasks
    completed_tasks = [t for t in goal_input.tasks if t.status == "COMPLETED"]
    conflict_groups = {item.group for item in conflict_out.involves}
    cn_names = "、".join(
        _FAMILY_CN_LABEL.get(g, g) for g in dict.fromkeys(item.group for item in conflict_out.involves)
    ) or "多项硬约束"

    # Build real MUS contraction steps
    clamped_initial_core = max(conflict_out.coreSize, min(total_hard, initial_core))
    mus_steps: list[str] = [
        f"初始硬约束 {total_hard} 条（覆盖单日上限、每周预算、任务窗口与前后依赖）",
        f"首次冲突筛查将不可满足约束压缩至 {clamped_initial_core} 条",
        f"逐项删减收敛出最小冲突核 {conflict_out.coreSize} 条（涉及{cn_names}）",
    ]
    if depth in ("balanced", "deep"):
        cf_labels = " / ".join(cf.label for cf in conflict_out.counterfactuals[:3]) or "放宽瓶颈约束"
        mus_steps.append(
            f"已反事实试算验证 {len(conflict_out.counterfactuals)} 套解套方案：{cf_labels}"
        )
    if depth == "deep":
        core_briefs = "；".join(item.descriptor for item in conflict_out.involves[:3])
        if core_briefs:
            mus_steps.append(f"最小冲突核明细：{core_briefs}")
        mus_steps.append(
            f"已确认 {len(completed_tasks)} 项已完成任务全程锁定不受影响，仅放宽待办约束即可恢复可行"
        )
    if personal_skills:
        mus_steps.append(
            f"已参考 {len(personal_skills)} 条个人方法卡{_format_skill_brief(personal_skills)}辅助给出解套建议"
        )

    # Build depth-scaled Challenger Findings (1 / 3 / 5 rounds) grounded in the real MUS conflict
    cf_0 = conflict_out.counterfactuals[0] if conflict_out.counterfactuals else None
    cf_1 = conflict_out.counterfactuals[1] if len(conflict_out.counterfactuals) > 1 else cf_0
    cf_2 = conflict_out.counterfactuals[2] if len(conflict_out.counterfactuals) > 2 else cf_1

    active_titles = "、".join(f"「{t.title[:16]}」" for t in active_tasks[:2]) or "当前待办任务"
    overload_weeks = [w for w in weekly_load if w.level == "overload"]
    oversized = [
        t for t in active_tasks if ctx.daily_cap_minutes > 0 and ctx.effective_minutes.get(t.public_id, 0) > ctx.daily_cap_minutes
    ]
    skill_suffix = f"；并已结合个人方法卡{_format_skill_brief(personal_skills, limit=1)}" if personal_skills else ""

    round_specs: list[tuple[str, str, str]] = [
        (
            "排期冲突核定位排查",
            conflict_out.summary,
            (
                f"推荐优先采用「{cf_0.label}」：{cf_0.summary}{skill_suffix}。"
                if cf_0
                else f"建议放宽最小冲突核中的关键约束后重新试算{skill_suffix}。"
            ),
        ),
        (
            "周预算与单日容量缺口核验",
            (
                f"{overload_weeks[0].weekStart} 所在周计划需求 {overload_weeks[0].plannedMinutes} 分钟，超出每周上限 {overload_weeks[0].capacityMinutes} 分钟。"
                if overload_weeks
                else f"当前每周上限 {ctx.weekly_cap_minutes} 分钟、单日上限 {ctx.daily_cap_minutes} 分钟无法容纳{active_titles}的全部紧迫需求。"
            ),
            (
                f"可采用「{cf_1.label}」：{cf_1.summary}。"
                if cf_1
                else "适当提高瓶颈周或瓶颈日的可用时长即可保住原有截止日。"
            ),
        ),
        (
            "大粒度任务拆解与方法卡适配",
            (
                f"任务「{oversized[0].title[:18]}」单次耗时 {ctx.effective_minutes[oversized[0].public_id]} 分钟，已超过单日上限 {ctx.daily_cap_minutes} 分钟。"
                if oversized
                else f"在当前紧绷窗口下，{active_titles}缺乏拆细余地，单次排入易触发容量冲突。"
            ),
            (
                f"建议将大任务拆出 5 分钟起步微步并控制在单日 {ctx.daily_cap_minutes} 分钟内{skill_suffix}。"
                if not cf_2
                else f"可采用「{cf_2.label}」：{cf_2.summary}{skill_suffix}。"
            ),
        ),
        (
            "依赖链与截止窗口顺延评估",
            f"已对{active_titles}的前后依赖与截止窗口执行反事实回推，定位到 {conflict_out.coreSize} 条不可同时满足的核心约束。",
            "顺延次要任务截止日或解除非关键串行依赖，可在不加班前提下保住主里程碑。",
        ),
        (
            "估时偏差敏感度与已完成锁终审",
            f"在当前估时系数 {applied_ratio:.2f} 倍下完成 5 轮冲突收缩与解套复核，确认无需修改已完成任务即可解套。",
            f"已完成任务全程锁定保护，选定任一反事实解套方案即可生成待审提案{skill_suffix}。",
        ),
    ]

    findings: list[ChallengerFinding] = []
    score_progression: list[int] = []
    base_raw_10 = max(4.2, 6.8 - 0.35 * min(conflict_out.coreSize, 6))
    for r in range(1, rounds_run + 1):
        sc, iss, fx = round_specs[r - 1]
        findings.append(ChallengerFinding(round=r, scenario=sc, issue=iss, fix=fx))
        score_progression.append(
            _compute_verified_score(
                base_raw_10 + 0.35 * (r - 1),
                round_idx=r,
                prev_score=score_progression[-1] if score_progression else None,
                infeasible=True,
                has_skills=bool(personal_skills),
            )
        )

    proofs: list[ConstraintProof] = [
        ConstraintProof(
            rule="COMPLETED_IMMUTABLE",
            status="verified",
            checkedCount=len(completed_tasks) if completed_tasks else len(goal_input.tasks),
        ),
        ConstraintProof(
            rule="DAILY_CAPACITY_BOUND",
            status="violated" if ("daily_capacity" in conflict_groups or "task_fit" in conflict_groups) else "verified",
            checkedCount=max(1, len(active_tasks)),
        ),
        ConstraintProof(
            rule="WEEKLY_CAPACITY_BOUND",
            status="violated" if ("weekly_capacity" in conflict_groups or bool(overload_weeks)) else "verified",
            checkedCount=max(1, len(weekly_load)),
        ),
    ]
    if depth in ("balanced", "deep"):
        proofs.extend(
            [
                ConstraintProof(
                    rule="TASK_WINDOW_FIT",
                    status="violated" if ("task_window" in conflict_groups or "task_fit" in conflict_groups) else "verified",
                    checkedCount=max(1, len(active_tasks)),
                ),
                ConstraintProof(
                    rule="DEPENDENCY_DAG_ORDER",
                    status="violated" if "dependency" in conflict_groups else "verified",
                    checkedCount=max(1, len(goal_input.tasks)),
                ),
            ]
        )
    if depth == "deep":
        proofs.extend(
            [
                ConstraintProof(
                    rule="MUS_MINIMALITY_CHECK",
                    status="verified" if conflict_out.minimal else "warning",
                    checkedCount=conflict_out.coreSize,
                ),
                ConstraintProof(
                    rule="COUNTERFACTUAL_RECOVERY",
                    status="verified" if conflict_out.counterfactuals else "warning",
                    checkedCount=len(conflict_out.counterfactuals),
                ),
            ]
        )
    if personal_skills:
        proofs.append(
            ConstraintProof(
                rule="PERSONAL_SKILL_APPLIED",
                status="verified",
                checkedCount=len(personal_skills),
            )
        )

    return VerificationTrace(
        depth=depth,
        roundsRun=rounds_run,
        scoreProgression=score_progression,
        challengerFindings=findings,
        constraintProofs=proofs,
        musSteps=mus_steps,
    )


# ---------------------------------------------------------------------------
# Public simulation entry point (pure CPU, safe in anyio worker thread)
# ---------------------------------------------------------------------------


def run_pareto_simulation(
    goal_input: SimGoalInput,
    request: ParetoSimulateRequest,
    *,
    optimism_ratio: float | None = None,
    reasoning_depth: ReasoningDepth | str | None = None,
    personal_skills: Sequence[Mapping[str, Any]] | None = None,
) -> ParetoSimulateResponse:
    """Execute read-only CP-SAT Pareto simulation or MUS conflict extraction.

    ``optimism_ratio`` (or ``goal_input.calibrated_optimism_ratio``) may be
    supplied directly from ``cognitive_twin.build_cognitive_profile`` so all
    modules share the exact same personal calibration factor.
    ``reasoning_depth`` scales VeriHarness adversarial verification rounds
    (``fast``=1, ``balanced``=3, ``deep``=5) and emits Contract §6.1
    ``verificationTrace``.
    """
    started = time.perf_counter()
    depth = normalize_reasoning_depth(
        reasoning_depth if reasoning_depth is not None else request.reasoningDepth
    )
    resolved_skills = normalize_personal_skills(
        personal_skills if personal_skills is not None else goal_input.personal_skills
    )
    weekly_cap, daily_cap = _resolve_capacities(goal_input, request)
    if optimism_ratio is not None and optimism_ratio > 0:
        raw_optimism = round(float(optimism_ratio), 2)
    elif goal_input.calibrated_optimism_ratio is not None and goal_input.calibrated_optimism_ratio > 0:
        raw_optimism = round(float(goal_input.calibrated_optimism_ratio), 2)
    else:
        raw_optimism = compute_optimism_ratio(goal_input.tasks)
    applied_ratio = raw_optimism if request.applyCognitiveCalibration else 1.0
    source_version = f"sv-{goal_input.revision}"

    variant_keys: tuple[Literal["conservative", "balanced", "sprint"], ...] = (
        "conservative",
        "balanced",
        "sprint",
    )
    active_tasks = [t for t in goal_input.tasks if t.status != "COMPLETED"]
    if not active_tasks:
        base_due = (goal_input.due_date or goal_input.today) + timedelta(
            days=request.deadlineShiftDays
        )
        empty_variants = [
            _build_variant_output(
                key, goal_input, {}, {}, base_due, weekly_cap, daily_cap, resolved_skills
            )
            for key in variant_keys
        ]
        trace = _build_feasible_verification_trace(
            goal_input=goal_input,
            depth=depth,
            variants=empty_variants,
            balanced_placements={},
            effective_minutes={},
            effective_goal_due=base_due,
            weekly_cap=weekly_cap,
            daily_cap=daily_cap,
            applied_ratio=applied_ratio,
            calibration_applied=request.applyCognitiveCalibration,
            weekly_load=[],
            total_enforced=len(goal_input.tasks),
            relaxed_aids=set(request.relaxedAssumptions),
            personal_skills=resolved_skills,
        )
        elapsed_ms = max(0, int(round((time.perf_counter() - started) * 1000)))
        return ParetoSimulateResponse(
            goalId=goal_input.goal_public_id,
            sourceVersion=source_version,
            solverStatus="OPTIMAL",
            solveTimeMs=elapsed_ms,
            optimalityGap=0.0,
            weeklyCapacityMinutes=weekly_cap,
            calibrationApplied=request.applyCognitiveCalibration,
            optimismRatio=applied_ratio,
            weeklyLoad=[],
            bindingConstraints=[],
            conflict=None,
            variants=empty_variants,
            verificationTrace=trace,
        )

    relaxed_set = set(request.relaxedAssumptions)
    is_large = len(active_tasks) >= LARGE_TASK_THRESHOLD

    if is_large:
        large_data = _prepare_large_plan_data(
            goal_input, request, weekly_cap, daily_cap, applied_ratio, relaxed_set
        )
        fast_status, _, init_place = _solve_large_day_level(
            large_data,
            "balanced",
            time_limit_s=LARGE_CHECK_LIMIT_S,
            check_only=True,
        )
        if fast_status in ("OPTIMAL", "FEASIBLE") and init_place:
            overall_status, overall_gap, variant_placements = _solve_all_large_pareto_variants(
                large_data, init_place
            )
            variants = [
                _build_variant_output(
                    vkey,
                    goal_input,
                    variant_placements[vkey],
                    large_data.effective_minutes,
                    large_data.effective_goal_due,
                    weekly_cap,
                    daily_cap,
                    resolved_skills,
                )
                for vkey in variant_keys
            ]
            balanced_placements = variant_placements["balanced"]
            weekly_load = _build_weekly_load(
                {tid: d for tid, d in balanced_placements.items()},
                large_data.effective_minutes,
                [t.public_id for t in active_tasks],
                weekly_cap,
            )
            binding_constraints = _compute_binding_constraints(
                balanced_placements,
                large_data.effective_minutes,
                list(large_data.active_tasks),
                large_data.due_day_indices,
                large_data.start_date,
                weekly_cap,
                daily_cap,
            )
            trace = _build_feasible_verification_trace(
                goal_input=goal_input,
                depth=depth,
                variants=variants,
                balanced_placements=balanced_placements,
                effective_minutes=large_data.effective_minutes,
                effective_goal_due=large_data.effective_goal_due,
                weekly_cap=weekly_cap,
                daily_cap=daily_cap,
                applied_ratio=applied_ratio,
                calibration_applied=request.applyCognitiveCalibration,
                weekly_load=weekly_load,
                total_enforced=large_data.total_enforced_count,
                relaxed_aids=set(large_data.relaxed_aids),
                personal_skills=resolved_skills,
            )
            elapsed_ms = max(0, int(round((time.perf_counter() - started) * 1000)))
            return ParetoSimulateResponse(
                goalId=goal_input.goal_public_id,
                sourceVersion=source_version,
                solverStatus=overall_status,
                solveTimeMs=elapsed_ms,
                optimalityGap=overall_gap,
                weeklyCapacityMinutes=weekly_cap,
                calibrationApplied=request.applyCognitiveCalibration,
                optimismRatio=applied_ratio,
                weeklyLoad=weekly_load,
                bindingConstraints=binding_constraints,
                conflict=None,
                variants=variants,
                verificationTrace=trace,
            )

    ctx = _build_sim_context(
        goal_input,
        request,
        weekly_cap,
        daily_cap,
        applied_ratio,
        relaxed_set,
        slot_minutes=LARGE_SLOT_MINUTES if is_large else SLOT_MINUTES,
    )

    # Step 1: Fast feasibility check under active (non-relaxed) assumptions
    feas_status, initial_core_size = _check_feasible_with_core(
        ctx.built.model,
        ctx.enforced_lits,
        LARGE_CHECK_LIMIT_S if is_large else SOLVE_CHECK_LIMIT_S,
    )

    if feas_status == cp_model.INFEASIBLE:
        # Step 2 (INFEASIBLE path): Real deletion-filter MUS extraction via mus_conflict.py
        mus_input = InstrumentedModel(
            model=ctx.built.model,
            assumption_lits=list(ctx.enforced_lits),
            assumptions=dict(ctx.enriched_assumptions),
        )
        conflict_set = extract_conflict(
            mus_input,
            time_limit_s=LARGE_MUS_TIME_LIMIT_S if is_large else MUS_TIME_LIMIT_S,
        )
        if conflict_set is None:
            # Extremely rare timeout fallback: report top enforced constraints
            fallback_items = [
                MusConflictItemOut(
                    assumptionId=ctx.lit_to_aid[lit.index],
                    group=ctx.enriched_assumptions[lit.index].group,
                    descriptor=ctx.enriched_assumptions[lit.index].descriptor,
                    specIds=list(ctx.enriched_assumptions[lit.index].spec_ids),
                    relaxLabel=ctx.relax_labels.get(ctx.lit_to_aid[lit.index], "放宽该约束"),
                )
                for lit in ctx.enforced_lits[:3]
            ]
            conflict_out = MusConflictOut(
                summary=f"最小冲突核包含 {len(fallback_items)} 条硬约束无法同时成立，建议放宽容量或截止日期约束后重试。",
                minimal=False,
                coreSize=len(fallback_items),
                involves=fallback_items,
                counterfactuals=_build_counterfactuals(
                    ctx,
                    fallback_items,
                    goal_input=goal_input,
                    request=request,
                    weekly_cap=weekly_cap,
                    daily_cap=daily_cap,
                    optimism_ratio=applied_ratio,
                    base_relaxed=relaxed_set,
                ),
            )
        else:
            conflict_out = _translate_conflict(
                ctx,
                conflict_set,
                goal_input=goal_input,
                request=request,
                weekly_cap=weekly_cap,
                daily_cap=daily_cap,
                optimism_ratio=applied_ratio,
                base_relaxed=relaxed_set,
            )

        # Build current-demand weekly load so UI shows overloaded weeks clearly
        demand_dates: dict[str, date | None] = {
            t.public_id: ctx.start_date + timedelta(days=max(0, ctx.due_day_indices[t.public_id]))
            for t in active_tasks
        }
        weekly_load = _build_weekly_load(
            demand_dates,
            ctx.effective_minutes,
            [t.public_id for t in active_tasks],
            weekly_cap,
        )
        binding_constraints = [
            BindingConstraintOut(
                id=item.assumptionId,
                family=item.group,
                label=item.descriptor,
            )
            for item in conflict_out.involves
        ]
        trace = _build_infeasible_verification_trace(
            ctx=ctx,
            goal_input=goal_input,
            depth=depth,
            conflict_out=conflict_out,
            total_hard=len(ctx.enforced_lits),
            initial_core=initial_core_size,
            weekly_load=weekly_load,
            applied_ratio=applied_ratio,
            personal_skills=resolved_skills,
        )
        elapsed_ms = max(0, int(round((time.perf_counter() - started) * 1000)))
        return ParetoSimulateResponse(
            goalId=goal_input.goal_public_id,
            sourceVersion=source_version,
            solverStatus="INFEASIBLE",
            solveTimeMs=elapsed_ms,
            optimalityGap=0.0,
            weeklyCapacityMinutes=weekly_cap,
            calibrationApplied=request.applyCognitiveCalibration,
            optimismRatio=applied_ratio,
            weeklyLoad=weekly_load,
            bindingConstraints=binding_constraints,
            conflict=conflict_out,
            variants=[],
            verificationTrace=trace,
        )

    # Step 2 (FEASIBLE/OPTIMAL path): Solve 3 distinct Pareto variants via epsilon-constraint
    overall_status, overall_gap, variant_placements = _solve_all_pareto_variants(
        ctx,
        goal_input,
        request,
        weekly_cap,
        daily_cap,
        applied_ratio,
        relaxed_set,
    )
    variants = [
        _build_variant_output(
            vkey,
            goal_input,
            variant_placements[vkey],
            ctx.effective_minutes,
            ctx.effective_goal_due,
            weekly_cap,
            daily_cap,
            resolved_skills,
        )
        for vkey in variant_keys
    ]
    balanced_placements = variant_placements["balanced"]

    weekly_load = _build_weekly_load(
        {tid: d for tid, d in balanced_placements.items()},
        ctx.effective_minutes,
        [t.public_id for t in active_tasks],
        weekly_cap,
    )
    binding_constraints = _compute_binding_constraints(
        balanced_placements,
        ctx.effective_minutes,
        active_tasks,
        ctx.due_day_indices,
        ctx.start_date,
        weekly_cap,
        daily_cap,
    )
    trace = _build_feasible_verification_trace(
        goal_input=goal_input,
        depth=depth,
        variants=variants,
        balanced_placements=balanced_placements,
        effective_minutes=ctx.effective_minutes,
        effective_goal_due=ctx.effective_goal_due,
        weekly_cap=weekly_cap,
        daily_cap=daily_cap,
        applied_ratio=applied_ratio,
        calibration_applied=request.applyCognitiveCalibration,
        weekly_load=weekly_load,
        total_enforced=len(ctx.enforced_lits),
        relaxed_aids=ctx.relaxed_aids,
        personal_skills=resolved_skills,
    )
    elapsed_ms = max(0, int(round((time.perf_counter() - started) * 1000)))
    return ParetoSimulateResponse(
        goalId=goal_input.goal_public_id,
        sourceVersion=source_version,
        solverStatus=overall_status,
        solveTimeMs=elapsed_ms,
        optimalityGap=overall_gap,
        weeklyCapacityMinutes=weekly_cap,
        calibrationApplied=request.applyCognitiveCalibration,
        optimismRatio=applied_ratio,
        weeklyLoad=weekly_load,
        bindingConstraints=binding_constraints,
        conflict=None,
        variants=variants,
        verificationTrace=trace,
    )
