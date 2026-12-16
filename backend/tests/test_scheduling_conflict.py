"""Tests for the assumption-literal / MUS conflict engine copied from EvanOman/tournament-scheduler."""

from __future__ import annotations

from datetime import datetime, timedelta

import pytest

from app.services.scheduling.assumptions import (
    GroupRegistry,
    InstrumentedModel,
    compute_slot_overlaps,
    guard,
    in_any_window,
    slots_too_close,
)
from app.services.scheduling.mus_conflict import ConflictSet, extract_conflict
from app.services.scheduling.schedule_validator import validate_task_plan
from app.services.scheduling.task_cpsat_model import (
    TaskPlacement,
    TaskPlanSpec,
    TaskSpec,
    build_task_model,
    solve_task_plan,
)

pytest.importorskip("ortools")

from ortools.sat.python import cp_model  # noqa: E402


def _spec(capacity: int = 2, **tasks: TaskSpec) -> TaskPlanSpec:
    return TaskPlanSpec(
        tasks=list(tasks.values()),
        total_slots=8,
        slots_per_day=4,
        capacity_slots_per_day=capacity,
    )


def test_group_registry_is_a_no_op_without_instrumentation() -> None:
    model = cp_model.CpModel()
    fast = GroupRegistry(model, instrument=False)
    lit = fast.lit("k", group="g", descriptor="d", spec_ids=("a",))
    assert lit is None
    assert fast.lits == [] and fast.assumptions == {}

    slow = GroupRegistry(model, instrument=True)
    a = slow.lit("k", group="g", descriptor="d", spec_ids=("a",))
    b = slow.lit("k", group="g", descriptor="d", spec_ids=("a",))
    assert a is b  # one literal per key
    assert a is not None
    assert slow.assumptions[a.index].group == "g"
    x = model.new_int_var(0, 1, "x")
    guard(model.add(x == 1), None)  # unguarded on the fast path
    guard(model.add(x == 1), a)
    assert len(slow.lits) == 1


def test_solve_task_plan_respects_due_dependency_and_capacity() -> None:
    spec = _spec(
        a=TaskSpec(id="a", duration_slots=2, due_slot=4, priority=3),
        b=TaskSpec(id="b", duration_slots=2, depends_on=["a"]),
    )
    status, placements = solve_task_plan(spec)
    assert status == "OPTIMAL"
    assert placements == [TaskPlacement(task_id="a", start_slot=0), TaskPlacement(task_id="b", start_slot=4)]
    assert validate_task_plan(spec, placements).valid


def test_extract_conflict_returns_minimal_capacity_core() -> None:
    # 3 x 2-slot tasks = 6 slots, but two days can hold only 2 + 2 = 4 slots.
    spec = _spec(t0=TaskSpec(id="t0", duration_slots=2), t1=TaskSpec(id="t1", duration_slots=2), t2=TaskSpec(id="t2", duration_slots=2))
    assert solve_task_plan(spec)[0] == "INFEASIBLE"

    conflict = extract_conflict(build_task_model(spec, instrument=True))
    assert isinstance(conflict, ConflictSet)
    assert conflict.minimal is True
    assert conflict.core_size == 2
    assert conflict.groups() == {"daily_capacity"}
    assert sorted(item.spec_ids for item in conflict.involves) == [["day:0"], ["day:1"]]
    assert "planned load of each day" in conflict.summary
    assert "Conflicting requirements:" in conflict.describe()


def test_extract_conflict_mingles_window_and_dependency_groups() -> None:
    # b depends on a; a ends at 3, so b can only start at 3 and would end at 5 > due 4.
    # Day capacity 4 is generous; the conflict is purely temporal: b depends on a,
    # a ends at 3, so b would end at 5 (after its due slot 4 and across the day boundary).
    spec = _spec(
        capacity=4,
        a=TaskSpec(id="a", duration_slots=3),
        b=TaskSpec(id="b", duration_slots=2, due_slot=4, depends_on=["a"]),
    )
    conflict = extract_conflict(build_task_model(spec, instrument=True))
    assert conflict is not None
    assert conflict.groups() <= {"task_window", "task_fit", "dependency"}
    assert "dependency" in conflict.groups()
    assert conflict.core_size == 2
    assert conflict.minimal is True


def test_extract_conflict_is_none_when_feasible() -> None:
    spec = _spec(a=TaskSpec(id="a", duration_slots=2))
    assert extract_conflict(build_task_model(spec, instrument=True)) is None


def test_independent_validator_catches_injected_violations() -> None:
    spec = _spec(
        a=TaskSpec(id="a", duration_slots=2, due_slot=4),
        b=TaskSpec(id="b", duration_slots=2, depends_on=["a"]),
        c=TaskSpec(id="c", duration_slots=2),
    )
    bad = [
        TaskPlacement(task_id="a", start_slot=3),  # ends at 5 > due 4, spans two days
        TaskPlacement(task_id="b", start_slot=0),  # before a finishes
        TaskPlacement(task_id="ghost", start_slot=0),  # unknown task
        # c is missing
    ]
    result = validate_task_plan(spec, bad)
    assert not result.valid
    text = result.summary()
    assert "misses its due slot" in text
    assert "spans two days" in text
    assert "Dependency violated" in text
    assert "Unknown task 'ghost'" in text
    assert "Missing task in plan: c" in text
    # Duplicate placement keeps the first placement; a start past the horizon end is an error.
    result = validate_task_plan(spec, [TaskPlacement(task_id="a", start_slot=0), TaskPlacement(task_id="a", start_slot=6), TaskPlacement(task_id="b", start_slot=2), TaskPlacement(task_id="c", start_slot=0)])
    assert "placed more than once" in result.summary()
    assert result.errors == ["Task 'a' is placed more than once", "Day 1 is over capacity: 6 slots planned, capacity is 2"]
    result = validate_task_plan(_spec(a=TaskSpec(id="a", duration_slots=2)), [TaskPlacement(task_id="a", start_slot=7)])
    assert "beyond the horizon of 8" in result.summary()
    # Over-capacity day is an error even when every individual placement is legal.
    result = validate_task_plan(
        _spec(a=TaskSpec(id="a", duration_slots=2), b=TaskSpec(id="b", duration_slots=2)),
        [TaskPlacement(task_id="a", start_slot=0), TaskPlacement(task_id="b", start_slot=2)],
    )
    assert "Day 1 is over capacity: 4 slots planned, capacity is 2" in result.errors


def test_slot_helpers_from_tournament_solver() -> None:
    base = datetime(2026, 12, 14, 9, 0)
    slots = [
        {"field_id": "f1", "start": base, "end": base + timedelta(hours=1)},
        {"field_id": "f1", "start": base + timedelta(hours=1), "end": base + timedelta(hours=2)},
        {"field_id": "f2", "start": base + timedelta(minutes=30), "end": base + timedelta(hours=1, minutes=30)},
    ]
    assert compute_slot_overlaps(slots) == {(0, 2), (2, 0), (1, 2), (2, 1)}
    assert slots_too_close(slots[0], slots[1], timedelta(0), game_minutes=60) is False
    assert slots_too_close(slots[0], slots[1], timedelta(minutes=30), game_minutes=60) is True  # back-to-back
    assert slots_too_close(slots[0], slots[2], timedelta(minutes=30), game_minutes=60) is True  # overlapping

    class _W:
        def __init__(self, start: datetime, end: datetime) -> None:
            self.start, self.end = start, end

    window = _W(base, base + timedelta(hours=2))
    assert in_any_window(base, base + timedelta(hours=1), [window])
    assert not in_any_window(base - timedelta(minutes=1), base, [window])


def test_instrumented_model_dataclass_defaults() -> None:
    built = InstrumentedModel(model=cp_model.CpModel())
    assert built.assumption_lits == [] and built.assumptions == {}
