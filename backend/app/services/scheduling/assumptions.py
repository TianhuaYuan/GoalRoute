# Copied from EvanOman/tournament-scheduler (仓库无 LICENSE 文件)，tournament_scheduler/solver.py，然后按 GoalRoute 适配。
# 适配：抽出 GroupDescriptor / _GroupRegistry / _guard / _compute_slot_overlaps / _in_any_window /
# _slots_too_close 这几个与赛事业务无关的"假设字面量 + 时间槽"工具；
# 赛事专用的 build_model / solve（队伍、场地、轮转）属于业务壳，未复制。
"""Assumption-literal instrumentation for CP-SAT hard-constraint groups.

Every hard-constraint *group* is registered behind a CP-SAT assumption literal
(``BoolVar``) and enforced via ``only_enforce_if(lit)``.  Asserting a literal
true (``model.add_assumptions``) activates that group; dropping it
deactivates the group.  This lets ``mus_conflict.extract_conflict`` compute a
minimal unsat core (minimal infeasible subset of constraint groups) when a
model is infeasible.  With ``instrument=False`` the registry is a no-op and
constraints are added unguarded (the fast path).
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime, timedelta

from ortools.sat.python import cp_model


@dataclass(frozen=True)
class GroupDescriptor:
    """Human-readable descriptor for one instrumented hard-constraint group.

    Attached to the assumption literal that guards the group so that, when the
    group appears in an unsat core, the conflict can be explained in plain
    English and traced back to the spec objects involved.
    """

    group: str  # constraint family, e.g. "rest", "coaching", "field_double_booking"
    descriptor: str  # human-readable one-liner, e.g. "Minimum rest 90min for team u14b_team_03"
    spec_ids: tuple[str, ...]  # relevant spec object ids (team/field/division/pool ids, coach name)


@dataclass
class InstrumentedModel:
    """A constructed CP-SAT model plus the metadata needed to interpret it."""

    model: cp_model.CpModel
    # Populated only when instrument=True. ``assumption_lits`` are the group
    # literals to assert; ``assumptions`` maps each literal's index (CP-SAT
    # ``IntVar`` is not hashable) to its human-readable descriptor.
    assumption_lits: list[cp_model.IntVar] = field(default_factory=list)
    assumptions: dict[int, GroupDescriptor] = field(default_factory=dict)


class GroupRegistry:
    """Lazily mints one assumption literal per constraint-group key.

    When ``instrument`` is False the registry is a no-op: ``lit`` returns
    ``None`` and callers add their constraints unguarded (the fast path).
    """

    def __init__(self, model: cp_model.CpModel, instrument: bool) -> None:
        self._model = model
        self._instrument = instrument
        self._lits: dict[str, cp_model.IntVar] = {}
        self.lits: list[cp_model.IntVar] = []
        self.assumptions: dict[int, GroupDescriptor] = {}

    def lit(
        self,
        key: str,
        *,
        group: str,
        descriptor: str,
        spec_ids: tuple[str, ...],
    ) -> cp_model.IntVar | None:
        """Return the assumption literal for ``key`` (creating it once), or None."""
        if not self._instrument:
            return None
        existing = self._lits.get(key)
        if existing is not None:
            return existing
        var = self._model.new_bool_var(f"assume__{key}")
        self._lits[key] = var
        self.lits.append(var)
        self.assumptions[var.index] = GroupDescriptor(
            group=group, descriptor=descriptor, spec_ids=spec_ids
        )
        return var


def guard(constraint: cp_model.Constraint, lit: cp_model.IntVar | None) -> None:
    """Attach ``constraint`` to assumption literal ``lit`` when instrumenting."""
    if lit is not None:
        constraint.only_enforce_if(lit)


# ---------------------------------------------------------------------------
# Time-slot helpers (solver.py)
# ---------------------------------------------------------------------------


def compute_slot_overlaps(slots: list[dict]) -> set[tuple[int, int]]:
    """Compute which slot pairs overlap in time (on different resources).

    Since slots on the same resource are non-overlapping, this only returns
    cross-resource overlaps (for the simultaneous-use constraint).
    """
    overlaps: set[tuple[int, int]] = set()
    for i, s1 in enumerate(slots):
        for j, s2 in enumerate(slots):
            if i >= j:
                continue
            if s1["start"] < s2["end"] and s2["start"] < s1["end"]:
                if s1["field_id"] != s2["field_id"]:
                    overlaps.add((i, j))
                    overlaps.add((j, i))
    return overlaps


def slots_too_close(
    slot1: dict,
    slot2: dict,
    min_rest: timedelta,
    game_minutes: int,
) -> bool:
    """Check if two slots are too close together (violates min rest).

    Two slots violate min rest if the gap between the end of one item and
    the start of the other is less than min_rest.
    """
    game_dur = timedelta(minutes=game_minutes)

    end1 = slot1["start"] + game_dur
    end2 = slot2["start"] + game_dur

    gap_1_to_2 = (slot2["start"] - end1).total_seconds()
    gap_2_to_1 = (slot1["start"] - end2).total_seconds()

    min_rest_secs = min_rest.total_seconds()

    return gap_1_to_2 < min_rest_secs and gap_2_to_1 < min_rest_secs


def in_any_window(start: datetime, end: datetime, windows: list) -> bool:
    """Check if a time range falls within any of the given windows."""
    for w in windows:
        if start >= w.start and end <= w.end:
            return True
    return False
