# Copied from EvanOman/tournament-scheduler (仓库无 LICENSE 文件)，tournament_scheduler/solver.py (build_model / solve 的结构)，然后按 GoalRoute 适配。
# 适配：把"赛事 Spec → CP-SAT"的业务壳换成 GoalRoute 的任务排期 Spec（任务时长槽、截止槽、前置依赖、
# 每日容量）；沿用原项目的建模套路——决策变量 + 按 (约束族, 实体) 注册假设字面量 + _guard 守门 +
# instrument=False 快速路径 / instrument=True 冲突提取路径；软约束与目标沿用"加权惩罚求和后 minimize"。
"""GoalRoute task-plan CP-SAT model with instrumented hard-constraint groups.

Hard constraints (all must hold, one assumption group each):
  - ``assignment``  — per task: the task occupies exactly one planning day.
  - ``task_window`` — per task: the task finishes before its due slot (and the horizon).
  - ``task_fit``    — per task: the task does not span two planning days.
  - ``daily_capacity`` — per day: the planned slots that day stay within capacity.
  - ``dependency``  — per task: every prerequisite finishes before the task starts.

Soft constraints (weighted penalties in the objective):
  - Prefer earlier starts for higher-priority tasks (earliness weight = priority).
"""

from __future__ import annotations

from dataclasses import dataclass, field

from ortools.sat.python import cp_model
from pydantic import BaseModel, Field, model_validator

from app.services.scheduling.assumptions import GroupRegistry, InstrumentedModel, guard


class TaskSpec(BaseModel):
    """A task expressed in planning slots (one slot = ``slots_per_day``-th of a day)."""

    id: str = Field(min_length=1)
    duration_slots: int = Field(ge=1)
    due_slot: int | None = Field(default=None, ge=0)
    depends_on: list[str] = Field(default_factory=list)
    priority: int = Field(default=1, ge=1)


class TaskPlanSpec(BaseModel):
    """A day-grid plan: ``total_slots`` slots split into days of ``slots_per_day``."""

    tasks: list[TaskSpec] = Field(min_length=1)
    total_slots: int = Field(ge=1)
    slots_per_day: int = Field(ge=1)
    capacity_slots_per_day: int = Field(ge=0)
    max_solve_seconds: float = Field(default=10.0, gt=0)
    num_workers: int = Field(default=1, ge=1)

    @model_validator(mode="after")
    def _check_grid(self) -> TaskPlanSpec:
        if self.total_slots % self.slots_per_day != 0:
            raise ValueError("total_slots must be a multiple of slots_per_day")
        ids = [t.id for t in self.tasks]
        if len(set(ids)) != len(ids):
            raise ValueError("task ids must be unique")
        for task in self.tasks:
            for dep in task.depends_on:
                if dep not in ids:
                    raise ValueError(f"task {task.id!r} depends on unknown task {dep!r}")
        return self

    @property
    def num_days(self) -> int:
        return self.total_slots // self.slots_per_day


class TaskPlacement(BaseModel):
    """Where a task was placed (start slot, inclusive; end = start + duration)."""

    task_id: str
    start_slot: int


@dataclass
class BuiltTaskModel(InstrumentedModel):
    """Instrumented model plus the decision variables of the task plan."""

    starts: dict[str, cp_model.IntVar] = field(default_factory=dict)
    days: dict[str, cp_model.IntVar] = field(default_factory=dict)
    on_day: dict[tuple[str, int], cp_model.IntVar] = field(default_factory=dict)


def build_task_model(spec: TaskPlanSpec, *, instrument: bool = False) -> BuiltTaskModel:
    """Construct the CP-SAT model (decision vars + all hard constraints)."""
    model = cp_model.CpModel()
    reg = GroupRegistry(model, instrument)
    tasks_by_id = {t.id: t for t in spec.tasks}
    num_days = spec.num_days
    spd = spec.slots_per_day

    # -- Decision variables ---------------------------------------------------
    starts: dict[str, cp_model.IntVar] = {}
    days: dict[str, cp_model.IntVar] = {}
    on_day: dict[tuple[str, int], cp_model.IntVar] = {}
    for task in spec.tasks:
        starts[task.id] = model.new_int_var(0, spec.total_slots - 1, f"start_{task.id}")
        days[task.id] = model.new_int_var(0, num_days - 1, f"day_{task.id}")
        model.add_division_equality(days[task.id], starts[task.id], spd)
        for d in range(num_days):
            on_day[task.id, d] = model.new_bool_var(f"on_day_{task.id}_{d}")
            model.add(days[task.id] == d).only_enforce_if(on_day[task.id, d])
            model.add(days[task.id] != d).only_enforce_if(~on_day[task.id, d])

    # -- Hard constraint 1: each task occupies exactly one day -----------------
    for task in spec.tasks:
        lit = reg.lit(
            f"assignment:{task.id}",
            group="assignment",
            descriptor=f"Task {task.id} must be planned on exactly one day",
            spec_ids=(task.id,),
        )
        guard(model.add(sum(on_day[task.id, d] for d in range(num_days)) == 1), lit)

    # -- Hard constraint 2: task finishes before its due slot / the horizon ---
    for task in spec.tasks:
        label = f"Task {task.id} must finish by slot {task.due_slot}"
        lit = reg.lit(
            f"task_window:{task.id}",
            group="task_window",
            descriptor=label if task.due_slot is not None else f"Task {task.id} must finish within the horizon",
            spec_ids=(task.id,),
        )
        limit = spec.total_slots if task.due_slot is None else min(task.due_slot, spec.total_slots)
        guard(model.add(starts[task.id] + task.duration_slots <= limit), lit)

    # -- Hard constraint 3: a task never spans two planning days --------------
    for task in spec.tasks:
        lit = reg.lit(
            f"task_fit:{task.id}",
            group="task_fit",
            descriptor=f"Task {task.id} ({task.duration_slots} slots) must fit inside one day",
            spec_ids=(task.id,),
        )
        guard(
            model.add(starts[task.id] + task.duration_slots <= (days[task.id] + 1) * spd),
            lit,
        )

    # -- Hard constraint 4: daily capacity ------------------------------------
    for d in range(num_days):
        lit = reg.lit(
            f"daily_capacity:{d}",
            group="daily_capacity",
            descriptor=f"Day {d + 1} can hold at most {spec.capacity_slots_per_day} slots",
            spec_ids=(f"day:{d}",),
        )
        load = sum(
            on_day[task.id, d] * task.duration_slots for task in spec.tasks if (task.id, d) in on_day
        )
        guard(model.add(load <= spec.capacity_slots_per_day), lit)

    # -- Hard constraint 5: prerequisites finish before the task starts -------
    for task in spec.tasks:
        if not task.depends_on:
            continue
        lit = reg.lit(
            f"dependency:{task.id}",
            group="dependency",
            descriptor=f"Task {task.id} must start after {', '.join(task.depends_on)} finish",
            spec_ids=(task.id, *task.depends_on),
        )
        for dep in task.depends_on:
            guard(
                model.add(starts[dep] + tasks_by_id[dep].duration_slots <= starts[task.id]),
                lit,
            )

    return BuiltTaskModel(
        model=model,
        starts=starts,
        days=days,
        on_day=on_day,
        assumption_lits=list(reg.lits),
        assumptions=dict(reg.assumptions),
    )


def solve_task_plan(spec: TaskPlanSpec) -> tuple[str, list[TaskPlacement]]:
    """Build (fast path) + solve the task plan; returns ``(status_name, placements)``.

    Placements are empty unless the status is ``OPTIMAL`` or ``FEASIBLE``.
    """
    built = build_task_model(spec, instrument=False)
    model = built.model

    # -- Soft constraint: earlier starts for higher-priority tasks ------------
    penalties = [
        task.priority * built.starts[task.id]
        for task in spec.tasks
        if task.priority > 1
    ]
    if penalties:
        model.minimize(sum(penalties))

    solver = cp_model.CpSolver()
    solver.parameters.max_time_in_seconds = spec.max_solve_seconds
    solver.parameters.num_workers = spec.num_workers
    solver.parameters.log_search_progress = False

    status = solver.solve(model)
    status_name = solver.status_name(status)
    placements: list[TaskPlacement] = []
    if status in (cp_model.OPTIMAL, cp_model.FEASIBLE):
        for task in spec.tasks:
            placements.append(
                TaskPlacement(task_id=task.id, start_slot=solver.value(built.starts[task.id]))
            )
    return status_name, placements
