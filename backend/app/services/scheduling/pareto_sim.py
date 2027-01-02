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
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from typing import Any, Literal

from ortools.sat.python import cp_model
from pydantic import BaseModel, ConfigDict, Field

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
MAX_HORIZON_DAYS = 84
MIN_HORIZON_DAYS = 21
RELAX_EXTRA_DAYS = 14
DEFAULT_WEEKLY_MINUTES = 240
SOLVE_VARIANT_LIMIT_S = 0.5
SOLVE_CHECK_LIMIT_S = 0.6
MUS_TIME_LIMIT_S = 1.5
COUNTERFACTUAL_CHECK_LIMIT_S = 0.15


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
    """Estimate optimism bias ratio (actual / planned) via EWMA + Bayesian prior smoothing.

    Returns 1.0 when there are no logged execution samples.
    """
    samples = [
        t
        for t in tasks
        if t.actual_minutes_total > 0 and t.planned_minutes > 0
    ]
    if not samples:
        return 1.0

    samples.sort(
        key=lambda t: (
            t.latest_log_at or datetime.min,
            t.public_id,
        )
    )
    ratios = [
        max(0.5, min(2.5, t.actual_minutes_total / float(t.planned_minutes)))
        for t in samples
    ]
    alpha = 0.35
    ewma = ratios[0]
    for r in ratios[1:]:
        ewma = alpha * r + (1.0 - alpha) * ewma

    prior_weight = 2.0
    n = float(len(ratios))
    smoothed = (prior_weight * 1.0 + n * ewma) / (prior_weight + n)
    return round(max(0.75, min(2.0, smoothed)), 2)


def _calibrate_minutes(planned_minutes: int, ratio: float, apply_calibration: bool) -> int:
    if not apply_calibration or planned_minutes <= 0 or abs(ratio - 1.0) < 1e-6:
        return planned_minutes
    scaled = planned_minutes * ratio
    rounded = int(round(scaled / float(SLOT_MINUTES))) * SLOT_MINUTES
    return max(SLOT_MINUTES, rounded)


def _minutes_to_slots(minutes: int) -> int:
    if minutes <= 0:
        return 0
    return max(1, math.ceil(minutes / SLOT_MINUTES))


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
) -> _SimModelContext:
    today = goal_input.today
    active_tasks = [t for t in goal_input.tasks if t.status != "COMPLETED"]
    daily_cap_slots = daily_cap // SLOT_MINUTES if daily_cap > 0 else 0
    weekly_cap_slots = weekly_cap // SLOT_MINUTES if weekly_cap > 0 else 0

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
        duration_slots[t.public_id] = max(1, _minutes_to_slots(eff_min)) if eff_min > 0 else 1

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

    # Pre-index tasks originally due on each day / week for informative specIds
    tasks_due_on_day: dict[date, list[str]] = {}
    tasks_due_in_week: dict[date, list[str]] = {}
    for t in active_tasks:
        due_idx = due_day_indices[t.public_id]
        ref_date = today + timedelta(days=max(0, due_idx))
        tasks_due_on_day.setdefault(ref_date, []).append(t.public_id)
        tasks_due_in_week.setdefault(_week_start(ref_date), []).append(t.public_id)

    for lit in built.assumption_lits:
        raw_key = lit.name.removeprefix("assume__")
        orig_desc = built.assumptions[lit.index]
        group = orig_desc.group

        if group == "daily_capacity":
            day_idx = int(raw_key.split(":", 1)[1])
            day_date = today + timedelta(days=day_idx)
            day_iso = day_date.isoformat()
            aid = f"daily_capacity:{day_iso}"
            day_tids = tasks_due_on_day.get(day_date, [])
            demand_min = sum(effective_minutes[tid] for tid in day_tids)
            if demand_min > daily_cap:
                desc_text = f"{day_iso} 当日上限 {daily_cap}m（相关任务需求 {demand_min}m）"
                extra = max(30, math.ceil((demand_min - daily_cap) / 15) * 15)
                rlabel = f"当日扩容 +{extra}m"
            else:
                desc_text = f"{day_iso} 当日上限 {daily_cap}m"
                rlabel = "当日扩容 +60m"
            spec_ids = tuple(day_tids) if day_tids else (day_iso,)
        elif group == "task_window":
            tid = raw_key.split(":", 1)[1]
            t_obj = active_by_id[tid]
            due_date_str = (today + timedelta(days=due_day_indices[tid])).isoformat()
            aid = f"task_window:{tid}"
            desc_text = f"任务「{t_obj.title}」需在 {due_date_str} 前完成（{effective_minutes[tid]}m）"
            spec_ids = (tid,)
            rlabel = f"顺延「{t_obj.title[:12]}」截止日"
        elif group == "task_fit":
            tid = raw_key.split(":", 1)[1]
            t_obj = active_by_id[tid]
            aid = f"task_fit:{tid}"
            desc_text = (
                f"任务「{t_obj.title}」单次耗时 {effective_minutes[tid]}m "
                f"超出单日上限 {daily_cap}m"
            )
            spec_ids = (tid,)
            rlabel = f"拆分「{t_obj.title[:12]}」适配单日上限"
            # Explicitly link task_fit to daily_cap_slots so oversized tasks yield a clean MUS
            if daily_cap_slots > 0 and duration_slots[tid] > daily_cap_slots:
                guard(built.model.add(duration_slots[tid] <= daily_cap_slots), lit)
        elif group == "dependency":
            tid = raw_key.split(":", 1)[1]
            t_obj = active_by_id[tid]
            aid = f"dependency:{tid}"
            deps = children_of.get(tid, [])
            desc_text = f"任务「{t_obj.title}」受前置子任务依赖约束"
            spec_ids = (tid, *deps)
            rlabel = f"解除「{t_obj.title[:12]}」前置依赖"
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
        wk_tids = tasks_due_in_week.get(wk, [])
        wk_demand = sum(effective_minutes[tid] for tid in wk_tids)
        if wk_demand > weekly_cap:
            desc_text = f"{wk_iso} 所在周上限 {weekly_cap}m（计划需求 {wk_demand}m）"
            extra = max(60, math.ceil((wk_demand - weekly_cap) / 30) * 30)
            rlabel = f"当周扩容 +{extra}m"
        else:
            desc_text = f"{wk_iso} 所在周上限 {weekly_cap}m"
            rlabel = "当周扩容 +60m"
        spec_ids = tuple(wk_tids) if wk_tids else (wk_iso,)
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


def _check_feasible_with_lits(
    model: cp_model.CpModel,
    lits: list[cp_model.IntVar],
    time_limit_s: float,
) -> int:
    model.clear_assumptions()
    model.add_assumptions(lits)
    solver = cp_model.CpSolver()
    solver.parameters.num_workers = 1
    solver.parameters.max_time_in_seconds = max(0.05, time_limit_s)
    solver.parameters.log_search_progress = False
    return int(solver.solve(model))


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
    """Build compact, actionable counterfactual relaxation bundles verified via CP-SAT."""
    model = ctx.built.model
    enforced_aids = {ctx.lit_to_aid[lit.index] for lit in ctx.enforced_lits}

    def _is_feasible_relaxing(extra_relax: set[str]) -> bool:
        # If task_fit is newly relaxed, rebuild context because task_fit relaxation
        # splits/caps oversized tasks to daily_cap_minutes.
        if any(r.startswith("task_fit:") for r in extra_relax):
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

    candidates: list[tuple[str, str, str, list[str], bool]] = []
    seen_sets: set[tuple[str, ...]] = set()

    def _add_candidate(key: str, label: str, summary: str, relax_list: list[str]) -> None:
        cleaned = sorted(dict.fromkeys(relax_list))
        if not cleaned:
            return
        sig = tuple(cleaned)
        if sig in seen_sets:
            return
        feasible = _is_feasible_relaxing(set(cleaned))
        seen_sets.add(sig)
        candidates.append((key, label, summary, cleaned, feasible))

    core_aids = [item.assumptionId for item in conflict_items]
    core_window_aids = [item.assumptionId for item in conflict_items if item.group == "task_window"]
    core_fit_aids = [item.assumptionId for item in conflict_items if item.group == "task_fit"]
    core_cap_aids = [
        item.assumptionId
        for item in conflict_items
        if item.group in {"daily_capacity", "weekly_capacity"}
    ]
    core_dep_aids = [item.assumptionId for item in conflict_items if item.group == "dependency"]

    # 1. Targeted minimal relaxations derived directly from the MUS core
    if core_window_aids:
        target = core_window_aids[-1]
        if _is_feasible_relaxing({target}):
            _add_candidate(
                "delay_single_task",
                "方案 A · 顺延关键冲突任务",
                "零加班，仅放宽冲突核内 1 项任务的截止窗口即可恢复可行排期",
                [target],
            )
        else:
            all_windows = _compact_family_relax({"task_window"})
            if all_windows and _is_feasible_relaxing(set(all_windows)):
                _add_candidate(
                    "delay_secondary",
                    "方案 A · 顺延受阻任务窗口",
                    "零加班，放宽受阻任务的截止日期窗口以换取平稳排期",
                    all_windows,
                )

    oversized_fit_aids = [
        f"task_fit:{t.public_id}"
        for t in ctx.active_tasks
        if ctx.daily_cap_minutes > 0 and ctx.effective_minutes[t.public_id] > ctx.daily_cap_minutes
    ]
    if core_fit_aids or oversized_fit_aids:
        fit_bundle = oversized_fit_aids if len(oversized_fit_aids) <= 6 else ["task_fit:*"]
        if fit_bundle and _is_feasible_relaxing(set(fit_bundle)):
            _add_candidate(
                "split_oversized",
                "方案 A · 拆分超额单任务",
                "将超过单日工时上限的大任务拆分为可落入单日上限的子任务",
                fit_bundle,
            )

    if core_cap_aids:
        if _is_feasible_relaxing(set(core_cap_aids)):
            _add_candidate(
                "expand_core_capacity",
                "方案 B · 临时扩容瓶颈时段",
                "保持全部任务截止日期不变，仅临时放宽冲突瓶颈日/周的容量上限",
                core_cap_aids,
            )
        else:
            all_caps = _compact_family_relax({"daily_capacity", "weekly_capacity"})
            if all_caps and _is_feasible_relaxing(set(all_caps)):
                _add_candidate(
                    "expand_capacity",
                    "方案 B · 放宽瓶颈周/日容量",
                    "保住现有截止日期，通过增加瓶颈周与瓶颈日的可用工时化解冲突",
                    all_caps,
                )

    if core_dep_aids and _is_feasible_relaxing(set(core_dep_aids)):
        _add_candidate(
            "relax_dependency",
            "方案 C · 解除前置串行依赖",
            "允许关联任务并行推进，避免前置阻塞引发截止日连锁违约",
            core_dep_aids,
        )

    # 2. Combined fallback relaxations when multiple constraint families conflict jointly
    if not any(c[4] for c in candidates):
        combo_cap_fit = _compact_family_relax({"task_fit", "daily_capacity", "weekly_capacity"})
        if combo_cap_fit:
            _add_candidate(
                "expand_capacity_and_split",
                "方案 B · 扩容并拆分大任务",
                "同时放宽单日/每周容量上限并允许拆分超额任务，保住里程碑截止日",
                combo_cap_fit,
            )
        combo_win_fit = _compact_family_relax({"task_fit", "task_window"})
        if combo_win_fit:
            _add_candidate(
                "delay_and_split",
                "方案 A · 顺延截止日并拆分超额任务",
                "不强行加班，通过顺延冲突任务截止日并拆分大任务恢复可行性",
                combo_win_fit,
            )
        if not any(c[4] for c in candidates):
            all_non_assign = _compact_family_relax(
                {"task_window", "task_fit", "daily_capacity", "weekly_capacity", "dependency"}
            )
            if all_non_assign:
                _add_candidate(
                    "full_rebalance",
                    "方案 C · 全面松弛重平衡",
                    "同步放宽冲突窗口与容量限制，由求解器重新寻找最小代价可行方案",
                    all_non_assign,
                )

    if not candidates and core_aids:
        _add_candidate(
            "relax_core",
            "方案 A · 松弛最小冲突核约束",
            "放宽最小冲突核中的关键约束以重新求解",
            [core_aids[0]],
        )

    # Proven-feasible and smallest relaxation bundles come first
    candidates.sort(key=lambda item: (0 if item[4] else 1, len(item[3])))
    return [
        CounterfactualOptionOut(
            key=key,
            label=label,
            summary=summary,
            relaxedAssumptions=relax_list,
        )
        for key, label, summary, relax_list, _ in candidates[:3]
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
    summary = (
        f"{len(involves)} 条硬约束无法同时成立（涉及{cn_names}），"
        "请松弛冲突核中的任一关键约束或应用下方推荐解套方案"
    )
    return MusConflictOut(
        summary=summary,
        minimal=conflict_set.minimal,
        coreSize=conflict_set.core_size,
        involves=involves,
        counterfactuals=counterfactuals,
    )


def _solve_variant_schedule(
    goal_input: SimGoalInput,
    request: ParetoSimulateRequest,
    weekly_cap: int,
    daily_cap: int,
    optimism_ratio: float,
    relaxed_set: set[str],
    variant_key: Literal["conservative", "balanced", "sprint"],
) -> tuple[str, float, dict[str, date]]:
    """Build a fresh CP-SAT model with variant-specific Pareto objective and solve."""
    ctx = _build_sim_context(
        goal_input, request, weekly_cap, daily_cap, optimism_ratio, relaxed_set
    )
    model = ctx.built.model
    # Enforce all non-relaxed assumptions as hard constraints
    for lit in ctx.enforced_lits:
        model.add(lit == 1)

    active = ctx.active_tasks
    days_var = ctx.built.days
    on_day = ctx.built.on_day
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

    peak_day_slots = model.new_int_var(0, max(1, total_dur_slots), "peak_day_slots")
    daily_overflow_terms: list[cp_model.IntVar] = []
    for d in range(ctx.num_days):
        d_load = sum(on_day[t.public_id, d] * dur_slots[t.public_id] for t in active)
        model.add(peak_day_slots >= d_load)
        d_iso = (ctx.start_date + timedelta(days=d)).isoformat()
        if f"daily_capacity:{d_iso}" in ctx.relaxed_aids:
            ov = model.new_int_var(0, max(1, total_dur_slots), f"day_ov_{d}")
            model.add(ov >= d_load - ctx.daily_cap_slots)
            daily_overflow_terms.append(ov)

    # Deviation from original due dates & lateness past relaxed due dates
    deviation_terms: list[cp_model.IntVar] = []
    lateness_terms: list[cp_model.IntVar] = []
    priority_day_terms: list[Any] = []
    for t in active:
        w = _task_priority_weight(t, ctx.start_date)
        priority_day_terms.append(w * days_var[t.public_id])
        orig_idx = max(0, min(ctx.num_days - 1, ctx.due_day_indices[t.public_id]))
        dev = model.new_int_var(0, ctx.num_days, f"dev_{t.public_id}")
        model.add(dev >= days_var[t.public_id] - orig_idx)
        model.add(dev >= orig_idx - days_var[t.public_id])
        deviation_terms.append(dev)
        if f"task_window:{t.public_id}" in ctx.relaxed_aids:
            late = model.new_int_var(0, ctx.num_days, f"late_{t.public_id}")
            model.add(late >= days_var[t.public_id] - orig_idx)
            lateness_terms.append(late)

    relax_penalty = (
        500 * sum(weekly_overflow_terms)
        + 400 * sum(daily_overflow_terms)
        + 200 * sum(lateness_terms)
    )

    if variant_key == "conservative":
        # Minimize peak weekly load & peak daily load (smooth load, lowest burnout risk)
        model.minimize(
            relax_penalty
            + 120 * peak_week_slots
            + 40 * peak_day_slots
            + 2 * sum(deviation_terms)
            + 1 * makespan_day
        )
    elif variant_key == "sprint":
        # Minimize makespan & priority-weighted finish days (fastest completion, max buffer)
        model.minimize(
            relax_penalty
            + 150 * makespan_day
            + 20 * sum(priority_day_terms)
            + 1 * peak_week_slots
        )
    else:
        # Balanced: trade off makespan, peak weekly load, and schedule stability
        model.minimize(
            relax_penalty
            + 30 * peak_week_slots
            + 25 * makespan_day
            + 8 * sum(deviation_terms)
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


def _build_variant_output(
    variant_key: Literal["conservative", "balanced", "sprint"],
    goal_input: SimGoalInput,
    placements: dict[str, date],
    effective_minutes: dict[str, int],
    effective_goal_due: date,
    weekly_cap: int,
    daily_cap: int,
) -> ParetoVariantOut:
    meta = {
        "conservative": ("稳健保底", "压低单周峰值负荷，节奏平稳且预留恢复余量"),
        "balanced": ("均衡推进", "兼顾完工进度、周负荷均衡与现有排期稳定性"),
        "sprint": ("极限冲刺", "优先前置高价值任务，争取最早完工与最大缓冲天数"),
    }
    label, base_summary = meta[variant_key]

    sim_tasks: list[SimulatedTaskOut] = []
    changed_count = 0
    active_dates: list[date] = []
    weekly_totals: dict[date, int] = {}
    daily_totals: dict[date, int] = {}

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
    buffer_days = max(0, (effective_goal_due - finish_date).days)

    peak_ratio = (peak_weekly / float(weekly_cap)) if weekly_cap > 0 else (1.5 if peak_weekly > 0 else 0.0)
    tight_days = sum(1 for m in daily_totals.values() if daily_cap > 0 and m >= daily_cap)
    util_risk = min(65, int(round(peak_ratio * 55)))
    buffer_risk = max(0, 18 - min(buffer_days, 9) * 2)
    density_risk = min(15, tight_days * 3)
    if variant_key == "conservative":
        risk_score = max(8, min(95, util_risk + buffer_risk + density_risk - 4))
    elif variant_key == "sprint":
        risk_score = max(15, min(98, util_risk + buffer_risk + density_risk + 8))
    else:
        risk_score = max(10, min(96, util_risk + buffer_risk + density_risk))

    pct = int(round(peak_ratio * 100)) if weekly_cap > 0 else 0
    summary = f"{base_summary}（峰值周负荷 {pct}%，完工前缓冲 {buffer_days} 天）"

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
# Public simulation entry point (pure CPU, safe in anyio worker thread)
# ---------------------------------------------------------------------------


def run_pareto_simulation(
    goal_input: SimGoalInput,
    request: ParetoSimulateRequest,
) -> ParetoSimulateResponse:
    """Execute read-only CP-SAT Pareto simulation or MUS conflict extraction."""
    started = time.perf_counter()
    weekly_cap, daily_cap = _resolve_capacities(goal_input, request)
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
                key, goal_input, {}, {}, base_due, weekly_cap, daily_cap
            )
            for key in variant_keys
        ]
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
        )

    relaxed_set = set(request.relaxedAssumptions)
    ctx = _build_sim_context(
        goal_input, request, weekly_cap, daily_cap, applied_ratio, relaxed_set
    )

    # Step 1: Fast feasibility check under active (non-relaxed) assumptions
    feas_status = _check_feasible_with_lits(
        ctx.built.model, ctx.enforced_lits, SOLVE_CHECK_LIMIT_S
    )

    if feas_status == cp_model.INFEASIBLE:
        # Step 2 (INFEASIBLE path): Real deletion-filter MUS extraction via mus_conflict.py
        mus_input = InstrumentedModel(
            model=ctx.built.model,
            assumption_lits=list(ctx.enforced_lits),
            assumptions=dict(ctx.enriched_assumptions),
        )
        conflict_set = extract_conflict(mus_input, time_limit_s=MUS_TIME_LIMIT_S)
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
                summary="当前约束集合无可行排期，建议放宽容量或截止日期约束后重试",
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
        )

    # Step 2 (FEASIBLE/OPTIMAL path): Solve 3 real Pareto variants
    variants: list[ParetoVariantOut] = []
    balanced_placements: dict[str, date] = {}
    overall_status: Literal["OPTIMAL", "FEASIBLE"] = "OPTIMAL"
    overall_gap = 0.0

    for vkey in variant_keys:
        v_status, v_gap, placements = _solve_variant_schedule(
            goal_input, request, weekly_cap, daily_cap, applied_ratio, relaxed_set, vkey
        )
        if v_status == "FEASIBLE":
            overall_status = "FEASIBLE"
            overall_gap = max(overall_gap, v_gap)
        if vkey == "balanced":
            balanced_placements = placements
        variants.append(
            _build_variant_output(
                vkey,
                goal_input,
                placements,
                ctx.effective_minutes,
                ctx.effective_goal_due,
                weekly_cap,
                daily_cap,
            )
        )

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
    )
