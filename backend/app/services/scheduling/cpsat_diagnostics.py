# Copied from IBM/chuk-mcp-solver (Apache-2.0)，src/chuk_mcp_solver/diagnostics.py，然后按 GoalRoute 适配。
# 适配：只保留 InfeasibilityDiagnosis 与 diagnose_infeasibility（纯函数）；
# 去掉依赖全局 observability 统计的 check_solver_health / compute_problem_hash / get_solver_diagnostics。
"""Diagnostics for constraint solver: explain why a model is infeasible."""

from dataclasses import dataclass

from app.services.scheduling.cpsat_models import SolveConstraintModelRequest, SolverStatus


@dataclass
class InfeasibilityDiagnosis:
    """Diagnosis of why a problem is infeasible."""

    status: SolverStatus
    summary: str
    conflicting_constraints: list[str]
    suggestions: list[str]
    variable_bounds_conflicts: list[dict]

    def to_dict(self) -> dict:
        """Convert to dictionary."""
        return {
            "status": self.status.value,
            "summary": self.summary,
            "conflicting_constraints": self.conflicting_constraints,
            "suggestions": self.suggestions,
            "variable_bounds_conflicts": self.variable_bounds_conflicts,
        }


def diagnose_infeasibility(request: SolveConstraintModelRequest) -> InfeasibilityDiagnosis:
    """Analyze infeasible problem to identify likely causes.

    Args:
        request: The infeasible solver request

    Returns:
        Diagnosis with potential conflicts and suggestions
    """
    conflicting_constraints = []
    suggestions = []
    bounds_conflicts = []

    # Check for obvious variable domain conflicts
    for var in request.variables:
        if var.domain.type.value == "integer":
            if var.domain.lower > var.domain.upper:
                bounds_conflicts.append(
                    {
                        "variable": var.id,
                        "issue": "lower_bound > upper_bound",
                        "lower": var.domain.lower,
                        "upper": var.domain.upper,
                    }
                )
                suggestions.append(
                    f"Variable '{var.id}' has invalid bounds: "
                    f"lower ({var.domain.lower}) > upper ({var.domain.upper})"
                )

            if var.domain.lower == var.domain.upper:
                suggestions.append(
                    f"Variable '{var.id}' is fixed to {var.domain.lower} "
                    "(lower == upper), which may over-constrain the problem"
                )

    # Analyze constraints for potential conflicts
    # Look for multiple equality constraints on same variable
    equality_constraints: dict[str, list[str]] = {}
    for constraint in request.constraints:
        if constraint.kind.value == "linear":
            params = constraint.params
            if hasattr(params, "sense") and params.sense == "==":
                # Extract variables involved
                if hasattr(params, "terms"):
                    for term in params.terms:
                        var_id = term.var
                        if var_id not in equality_constraints:
                            equality_constraints[var_id] = []
                        equality_constraints[var_id].append(constraint.id)

    # Check for multiple equalities on same variable
    for var_id, constraint_ids in equality_constraints.items():
        if len(constraint_ids) > 1:
            conflicting_constraints.extend(constraint_ids)
            suggestions.append(
                f"Variable '{var_id}' appears in {len(constraint_ids)} equality constraints: "
                f"{', '.join(constraint_ids)}. These may be conflicting."
            )

    # Check for contradictory bounds
    if request.mode.value == "optimize" and not request.objective:
        suggestions.append(
            "Optimization mode requires an objective function, but none was provided"
        )

    # Generic suggestions
    if not suggestions:
        suggestions.extend(
            [
                "Try relaxing some constraints (e.g., <= instead of ==)",
                "Check if variable domains are too restrictive",
                "Verify that precedence/dependency constraints form a valid DAG",
                "Consider increasing search time limit if using timeout",
            ]
        )

    summary = "Problem is infeasible. "
    if bounds_conflicts:
        summary += f"Found {len(bounds_conflicts)} variable bound conflicts. "
    if conflicting_constraints:
        summary += (
            f"Identified {len(conflicting_constraints)} potentially conflicting constraints. "
        )
    if not bounds_conflicts and not conflicting_constraints:
        summary += (
            "No obvious conflicts detected. Problem may be inherently infeasible "
            "due to combination of constraints."
        )

    return InfeasibilityDiagnosis(
        status=SolverStatus.INFEASIBLE,
        summary=summary,
        conflicting_constraints=conflicting_constraints,
        suggestions=suggestions,
        variable_bounds_conflicts=bounds_conflicts,
    )
