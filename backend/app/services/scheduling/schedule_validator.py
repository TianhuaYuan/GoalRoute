# Copied from EvanOman/tournament-scheduler (仓库无 LICENSE 文件)，tournament_scheduler/validator.py，然后按 GoalRoute 适配。
# 适配：保留 ValidationResult 与"独立于求解器、逐条硬约束校验、错误写进 result.errors"的结构；
# 把赛事检查项（场地双订、队伍同时比赛、最小休息、场地尺寸、对阵完整、教练冲突、场地可用、场次数）
# 替换为 GoalRoute 任务排期检查项（任务齐全、截止槽、单日容纳、每日容量、前置依赖、槽位非负）。
"""Independent task-plan validator.

Validates a solved task plan against all hard constraints, independent of the
solver.  This catches modeling bugs and provides confidence that the plan is
correct.
"""

from __future__ import annotations

from dataclasses import dataclass, field

from app.services.scheduling.task_cpsat_model import TaskPlacement, TaskPlanSpec


@dataclass
class ValidationResult:
    """Result of validating a schedule."""

    errors: list[str] = field(default_factory=list)
    warnings: list[str] = field(default_factory=list)

    @property
    def valid(self) -> bool:
        return len(self.errors) == 0

    def summary(self) -> str:
        lines = []
        if self.valid:
            lines.append("Schedule is VALID.")
        else:
            lines.append(f"Schedule has {len(self.errors)} error(s).")
        if self.warnings:
            lines.append(f"  {len(self.warnings)} warning(s).")
        for e in self.errors:
            lines.append(f"  ERROR: {e}")
        for w in self.warnings:
            lines.append(f"  WARNING: {w}")
        return "\n".join(lines)


def validate_task_plan(spec: TaskPlanSpec, placements: list[TaskPlacement]) -> ValidationResult:
    """Run all validation checks on a task plan."""
    result = ValidationResult()

    _check_all_tasks_placed(spec, placements, result)
    placed = _placements_by_id(spec, placements, result)
    if not placed:
        return result

    _check_slots_in_horizon(spec, placed, result)
    _check_due_slots(spec, placed, result)
    _check_single_day_fit(spec, placed, result)
    _check_daily_capacity(spec, placed, result)
    _check_dependencies(spec, placed, result)

    return result


def _placed_tasks(spec: TaskPlanSpec, placed: dict[str, int]):
    """Yield ``(task, start)`` for every task that actually has a placement."""
    by_id = {t.id: t for t in spec.tasks}
    for task_id, start in placed.items():
        if task_id in by_id:
            yield by_id[task_id], start


def _placements_by_id(
    spec: TaskPlanSpec, placements: list[TaskPlacement], result: ValidationResult
) -> dict[str, int]:
    known = {t.id for t in spec.tasks}
    placed: dict[str, int] = {}
    for item in placements:
        if item.task_id not in known:
            result.errors.append(f"Unknown task {item.task_id!r} in placements")
            continue
        if item.task_id in placed:
            result.errors.append(f"Task {item.task_id!r} is placed more than once")
            continue
        placed[item.task_id] = item.start_slot
    return placed


def _check_all_tasks_placed(
    spec: TaskPlanSpec, placements: list[TaskPlacement], result: ValidationResult
) -> None:
    """Verify every task appears exactly once in the plan."""
    placed_ids = {item.task_id for item in placements}
    for task in spec.tasks:
        if task.id not in placed_ids:
            result.errors.append(f"Missing task in plan: {task.id}")


def _check_slots_in_horizon(
    spec: TaskPlanSpec, placed: dict[str, int], result: ValidationResult
) -> None:
    """Verify no task starts before slot 0 or ends after the horizon."""
    for task, start in _placed_tasks(spec, placed):
        end = start + task.duration_slots
        if start < 0:
            result.errors.append(f"Task {task.id} starts at negative slot {start}")
        if end > spec.total_slots:
            result.errors.append(
                f"Task {task.id} ends at slot {end}, beyond the horizon of {spec.total_slots}"
            )


def _check_due_slots(
    spec: TaskPlanSpec, placed: dict[str, int], result: ValidationResult
) -> None:
    """Verify every task finishes before its due slot."""
    for task, start in _placed_tasks(spec, placed):
        if task.due_slot is None:
            continue
        end = start + task.duration_slots
        if end > task.due_slot:
            result.errors.append(
                f"Task {task.id} misses its due slot: ends at {end}, due by {task.due_slot}"
            )


def _check_single_day_fit(
    spec: TaskPlanSpec, placed: dict[str, int], result: ValidationResult
) -> None:
    """Verify no task spans two planning days."""
    spd = spec.slots_per_day
    for task, start in _placed_tasks(spec, placed):
        end = start + task.duration_slots
        if start // spd != (end - 1) // spd:
            result.errors.append(
                f"Task {task.id} spans two days: slots {start}-{end - 1} with {spd} slots per day"
            )


def _check_daily_capacity(
    spec: TaskPlanSpec, placed: dict[str, int], result: ValidationResult
) -> None:
    """Verify the planned load of each day stays within capacity."""
    spd = spec.slots_per_day
    loads = {d: 0 for d in range(spec.num_days)}
    for task, start in _placed_tasks(spec, placed):
        loads[start // spd] += task.duration_slots
    for day, load in loads.items():
        if load > spec.capacity_slots_per_day:
            result.errors.append(
                f"Day {day + 1} is over capacity: {load} slots planned, "
                f"capacity is {spec.capacity_slots_per_day}"
            )


def _check_dependencies(
    spec: TaskPlanSpec, placed: dict[str, int], result: ValidationResult
) -> None:
    """Verify every prerequisite finishes before its dependent task starts."""
    duration = {t.id: t.duration_slots for t in spec.tasks}
    for task, start in _placed_tasks(spec, placed):
        for dep in task.depends_on:
            if dep not in placed:
                continue
            dep_end = placed[dep] + duration[dep]
            if dep_end > start:
                result.errors.append(
                    f"Dependency violated: {task.id} starts at {start} "
                    f"before {dep} finishes at {dep_end}"
                )
