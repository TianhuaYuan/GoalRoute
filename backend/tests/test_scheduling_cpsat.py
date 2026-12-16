"""Tests for the CP-SAT modules copied from IBM/chuk-mcp-solver."""

from __future__ import annotations

import pytest

from app.services.scheduling import cpsat_models as m
from app.services.scheduling.cpsat_diagnostics import diagnose_infeasibility
from app.services.scheduling.cpsat_scheduling import (
    convert_cpsat_to_scheduling_response,
    convert_scheduling_to_cpsat,
)
from app.services.scheduling.cpsat_solver import solve_constraint_model
from app.services.scheduling.cpsat_validation import validate_model

pytest.importorskip("ortools")


def _solve(tasks: list[m.Task], **kwargs) -> tuple[m.SolverStatus, m.SolveSchedulingProblemResponse]:
    request = m.SolveSchedulingProblemRequest(tasks=tasks, **kwargs)
    response = solve_constraint_model(convert_scheduling_to_cpsat(request))
    return response.status, convert_cpsat_to_scheduling_response(response, request)


def test_scheduling_respects_dependencies_and_minimises_makespan() -> None:
    status, plan = _solve(
        [
            m.Task(id="a", duration=3, deadline=4),
            m.Task(id="b", duration=3, dependencies=["a"]),
        ]
    )
    assert status == m.SolverStatus.OPTIMAL
    assert [(t.task_id, t.start_time, t.end_time) for t in plan.schedule] == [
        ("a", 0, 3),
        ("b", 3, 6),
    ]
    assert plan.makespan == 6
    assert "optimal" in plan.explanation.summary


def test_scheduling_earliest_start_and_deadline_are_honoured() -> None:
    status, plan = _solve([m.Task(id="a", duration=2, earliest_start=5, deadline=7)])
    assert status == m.SolverStatus.OPTIMAL
    assert plan.schedule[0].start_time == 5
    assert plan.schedule[0].end_time == 7


def test_scheduling_no_overlap_group_is_infeasible_when_deadlines_conflict() -> None:
    status, plan = _solve(
        [
            m.Task(id="a", duration=5, deadline=4),
            m.Task(id="b", duration=5, deadline=4),
        ],
        no_overlap_tasks=[["a", "b"]],
    )
    assert status == m.SolverStatus.INFEASIBLE
    assert plan.schedule == []
    assert "infeasible" in plan.explanation.summary.lower()
    assert plan.explanation.recommendations == []


def test_scheduling_cumulative_capacity_limits_parallel_work() -> None:
    resources = [m.Resource(id="gpu", capacity=1)]
    tasks = [
        m.Task(id="a", duration=2, resources_required={"gpu": 1}),
        m.Task(id="b", duration=2, resources_required={"gpu": 1}),
    ]
    status, plan = _solve(tasks, resources=resources)
    assert status == m.SolverStatus.OPTIMAL
    assert plan.makespan == 4  # serialized on the single GPU


def test_scheduling_diagnosis_points_at_invalid_variable_bounds() -> None:
    request = m.SolveConstraintModelRequest(
        mode=m.SolverMode.SATISFY,
        variables=[
            m.Variable(id="x", domain=m.VariableDomain(type=m.VariableDomainType.INTEGER, lower=5, upper=1))
        ],
        constraints=[],
    )
    result = validate_model(request)
    assert not result.is_valid
    assert any("lower bound" in issue.message for issue in result.errors)

    response = solve_constraint_model(request)
    assert response.status == m.SolverStatus.ERROR
    assert "Model validation failed" in response.explanation.summary

    diagnosis = diagnose_infeasibility(request)
    assert diagnosis.status == m.SolverStatus.INFEASIBLE
    assert diagnosis.variable_bounds_conflicts == [
        {"variable": "x", "issue": "lower_bound > upper_bound", "lower": 5, "upper": 1}
    ]
    assert any("'x'" in suggestion for suggestion in diagnosis.suggestions)


def test_constraint_model_optimise_mode_and_binding_constraints() -> None:
    # x + y == 7, x, y in [0, 10]; minimise x -> x = 0, y = 7 (both equalities binding).
    request = m.SolveConstraintModelRequest(
        mode=m.SolverMode.OPTIMIZE,
        variables=[
            m.Variable(id="x", domain=m.VariableDomain(type=m.VariableDomainType.INTEGER, lower=0, upper=10)),
            m.Variable(id="y", domain=m.VariableDomain(type=m.VariableDomainType.INTEGER, lower=0, upper=10)),
        ],
        constraints=[
            m.Constraint(
                id="sum",
                kind=m.ConstraintKind.LINEAR,
                params=m.LinearConstraintParams(
                    terms=[m.LinearTerm(var="x", coef=1), m.LinearTerm(var="y", coef=1)],
                    sense=m.ConstraintSense.EQUAL,
                    rhs=7,
                ),
            )
        ],
        objective=m.Objective(sense=m.ObjectiveSense.MINIMIZE, terms=[m.LinearTerm(var="x", coef=1)]),
        search=m.SearchConfig(max_time_ms=5_000, random_seed=1),
    )
    response = solve_constraint_model(request)
    assert response.status == m.SolverStatus.OPTIMAL
    values = {v.id: v.value for v in response.solutions[0].variables}
    assert values == {"x": 0.0, "y": 7.0}
    assert response.objective_value == 0.0
    assert response.optimality_gap == 0.0
    assert [b.id for b in response.explanation.binding_constraints] == ["sum"]


def test_constraint_model_rejects_undefined_variable_in_constraint() -> None:
    request = m.SolveConstraintModelRequest(
        mode=m.SolverMode.SATISFY,
        variables=[
            m.Variable(id="x", domain=m.VariableDomain(type=m.VariableDomainType.INTEGER, lower=0, upper=10))
        ],
        constraints=[
            m.Constraint(
                id="c",
                kind=m.ConstraintKind.LINEAR,
                params=m.LinearConstraintParams(terms=[m.LinearTerm(var="z", coef=1)], sense=m.ConstraintSense.GREATER_EQUAL, rhs=1),
            )
        ],
    )
    result = validate_model(request)
    assert not result.is_valid
    assert any("not defined" in issue.message for issue in result.errors)
