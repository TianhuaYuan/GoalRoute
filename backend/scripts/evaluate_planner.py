"""Re-runnable planner evaluation harness (no database, no external service).

Reads `tests/evals/plan_cases.json`, runs `generate_plan` for every case with
the configured provider, re-validates the command shape and prints one JSON
report. With no `MODEL_API_KEY` the provider is `mock`, so every row and the
aggregate label say so: these numbers must never be read as real-model quality.

Each case declares up to three structural/semantic expectations:

- `minCreateTasks`: floor on CREATE/TASK commands (0 means "no floor");
- `coversExistingTasks`: every task in the snapshot must appear exactly once
  as KEEP or UPDATE;
- `completedKept`: no COMPLETED task may appear with an operation other than
  KEEP;

and three quality expectations (v1; asserted for every case since the eval
set reached version 3, recorded either way):

- `capacityRespected` (Q1): per calendar week the planned minutes of
  non-COMPLETED tasks due that week must not exceed `weeklyAvailableMinutes`;
- `noOversizedCreates` (Q2): a CREATE task must not carry more planned
  minutes than one week of capacity;
- `dependencyOrder` (Q3): a subtask must not be due before its parent.

The deterministic fallback planner KEEPs everything and adds three
capacity-sized tasks placed capacity-aware (D-2026-11-13-08: a saturated
week is skipped when a week with headroom exists), so it satisfies every
expectation by construction; a failing row therefore measures the real
model, not the harness.

Case dates in `plan_cases.json` are the 2026-11-16 calendar. `load_cases`
rebases them forward by whole weeks so "today" in Asia/Shanghai stays in the
same weekday position relative to that calendar. Week buckets do not move,
and a later wall clock does not push the deadlines into the past.

Usage (inside the backend container):

    python scripts/evaluate_planner.py
    python scripts/evaluate_planner.py --out /tmp/planner-eval.json
"""

from __future__ import annotations

import argparse
import json
import time
from datetime import date, datetime, timedelta
from pathlib import Path
from types import SimpleNamespace
from typing import Any

from app.core.config import Settings
from app.core.errors import ApiError
from app.core.timezone import USER_TIMEZONE
from app.services.providers import generate_plan, validate_command_shape

CASES = Path(__file__).resolve().parent.parent / "tests" / "evals" / "plan_cases.json"
# Monday of the week the v3 absolute dates still satisfied the mock contract.
CASE_DATE_ANCHOR = date(2026, 11, 16)


def _shift_iso(value: str, delta: timedelta) -> str:
    return (date.fromisoformat(value) + delta).isoformat()


def _rebase_case(case: dict[str, Any], delta: timedelta) -> dict[str, Any]:
    if delta.days == 0:
        return case
    goal = dict(case["goal"])
    if goal.get("dueDate"):
        goal["dueDate"] = _shift_iso(goal["dueDate"], delta)
    tasks = []
    for task in case["snapshot"]["tasks"]:
        item = dict(task)
        if item.get("dueDate"):
            item["dueDate"] = _shift_iso(item["dueDate"], delta)
        tasks.append(item)
    snapshot = {
        "stages": [dict(item) for item in case["snapshot"]["stages"]],
        "tasks": tasks,
    }
    return {**case, "goal": goal, "snapshot": snapshot}


def load_cases() -> list[dict[str, Any]]:
    raw = json.loads(CASES.read_text(encoding="utf-8"))["cases"]
    today = datetime.now(USER_TIMEZONE).date()
    weeks = max((today - CASE_DATE_ANCHOR).days // 7, 0)
    delta = timedelta(days=weeks * 7)
    return [_rebase_case(case, delta) for case in raw]


def build_goal(case: dict[str, Any]) -> SimpleNamespace:
    raw = case["goal"]
    due = date.fromisoformat(raw["dueDate"]) if raw.get("dueDate") else None
    return SimpleNamespace(
        title=raw["title"],
        description=raw["description"],
        category=raw["category"],
        priority=raw["priority"],
        due_date=due,
        weekly_available_minutes=raw["weeklyAvailableMinutes"],
        completion_criteria=raw["completionCriteria"],
    )


def build_snapshot(case: dict[str, Any]) -> dict[str, Any]:
    return {
        "revision": 1,
        "capturedAt": None,
        "stages": [dict(item) for item in case["snapshot"]["stages"]],
        "tasks": [dict(item) for item in case["snapshot"]["tasks"]],
    }


def _covers_existing_tasks(commands: list[dict[str, Any]], snapshot: dict[str, Any]) -> bool:
    """Every existing task must appear exactly once as KEEP or UPDATE."""
    existing = {item["taskId"] for item in snapshot["tasks"]}
    if not existing:
        return True
    seen: dict[str, int] = {}
    for command in commands:
        if command["entityType"] == "TASK" and command["targetId"] in existing:
            seen[command["targetId"]] = seen.get(command["targetId"], 0) + 1
    return all(seen.get(task_id, 0) == 1 for task_id in existing)


def _completed_tasks_kept(commands: list[dict[str, Any]], snapshot: dict[str, Any]) -> bool:
    """No COMPLETED task may appear with an operation other than KEEP."""
    completed = {
        item["taskId"] for item in snapshot["tasks"] if item["status"] == "COMPLETED"
    }
    if not completed:
        return True
    for command in commands:
        if (
            command["entityType"] == "TASK"
            and command["targetId"] in completed
            and command["operation"] != "KEEP"
        ):
            return False
    return True


def _planned_minutes_sum(diffs: list[dict[str, Any]]) -> int:
    """Total planned minutes covered by the proposal.

    Counted over `diffs` rather than raw commands because a KEEP command
    carries `after=None` while its diff re-states the unchanged fields;
    the diff view therefore reflects the whole plan, not just new writes.
    """
    total = 0
    for diff in diffs:
        after = diff.get("after") or {}
        if diff["entityType"] == "TASK":
            total += int(after.get("plannedMinutes") or 0)
    return total


def _quality_metrics(
    diffs: list[dict[str, Any]], weekly_minutes: int | None
) -> dict[str, Any]:
    """Quality criteria v1 (D-2026-11-13-07), computed from final plan state.

    Q1 capacity: per calendar week (Monday start, same as the U-12 load
    projection) the planned minutes of non-COMPLETED tasks due that week must
    not exceed `weeklyAvailableMinutes`. Tasks without a dueDate are not
    loadable and are reported separately.
    Q2 granularity: a single CREATE task must not carry more planned minutes
    than one week of capacity.
    Q3 dependency order: a subtask must not be due before its parent.

    All three are computable without a database by applying KEEP/UPDATE/CREATE
    to the snapshot in memory. Since D-2026-11-16-01 Q1 is ALSO enforced as a
    server-side rejection inside `evaluate_commands` (when the caller passes
    `weekly_capacity`), so an over-capacity plan surfaces as a fallback or a
    rejection in `generate_plan` rather than only as a quality observation
    here; Q2/Q3 remain observational only.

    Computed over `diffs` rather than raw commands: a KEEP command carries
    `after=None` while its diff re-states the unchanged fields, so the command
    view would silently drop every kept task from the weekly load (and
    miscount them as unscheduled).
    """
    tasks: list[dict[str, Any]] = []
    for diff in diffs:
        if diff["entityType"] != "TASK":
            continue
        after = diff.get("after") or {}
        tasks.append(
            {
                "id": diff.get("targetId") or diff.get("localRef"),
                "parentTaskRef": after.get("parentTaskRef"),
                "status": after.get("status"),
                "dueDate": after.get("dueDate"),
                "plannedMinutes": int(after.get("plannedMinutes") or 0),
            }
        )
    by_id = {t["id"]: t for t in tasks}

    loads: dict[tuple[int, int], int] = {}
    unscheduled = 0
    for t in tasks:
        if t["status"] == "COMPLETED":
            continue
        if not t["dueDate"]:
            unscheduled += 1
            continue
        y, w, _ = date.fromisoformat(t["dueDate"]).isocalendar()
        loads[(y, w)] = loads.get((y, w), 0) + t["plannedMinutes"]

    capacity = weekly_minutes or 0
    if capacity:
        weeks_over = {f"{y}-W{w:02d}": m for (y, w), m in loads.items() if m > capacity}
        max_weekly_ratio = round(max(loads.values()) / capacity, 4) if loads else 0.0
        capacity_respected = not weeks_over
    else:
        weeks_over = {}
        max_weekly_ratio = None  # capacity not configured -> criterion not applicable
        capacity_respected = True

    oversized_creates = 0
    if capacity:
        oversized_creates = sum(
            1
            for diff in diffs
            if diff["operation"] == "CREATE"
            and diff["entityType"] == "TASK"
            and int((diff.get("after") or {}).get("plannedMinutes") or 0) > capacity
        )

    dependency_violations = 0
    for t in tasks:
        parent = t["parentTaskRef"]
        if parent and parent in by_id and t["dueDate"] and by_id[parent]["dueDate"]:
            if date.fromisoformat(t["dueDate"]) < date.fromisoformat(by_id[parent]["dueDate"]):
                dependency_violations += 1

    return {
        "capacityRespected": capacity_respected,
        "weeksOverCapacity": weeks_over,
        "maxWeeklyLoadRatio": max_weekly_ratio,
        "oversizedCreates": oversized_creates,
        "dependencyOrderViolations": dependency_violations,
        "unscheduledTasks": unscheduled,
    }


def evaluate(settings: Settings) -> dict[str, Any]:
    rows: list[dict[str, Any]] = []
    for case in load_cases():
        started = time.perf_counter()
        goal = build_goal(case)
        snapshot = build_snapshot(case)
        # build_goal returns a SimpleNamespace that quacks like a Goal; the
        # planner only reads the attributes listed there.
        try:
            commands, diffs, label = generate_plan(settings, goal, snapshot)  # type: ignore[arg-type]
        except ApiError as exc:
            # D-2026-11-16-01: weekly capacity (Q1) is now a server-side
            # rejection. Landing here means even the deterministic fallback
            # could not fit the goal inside weeklyAvailableMinutes before the
            # deadline — record it as a first-class outcome instead of
            # crashing the run.
            violations = (getattr(exc, "details", None) or {}).get("violations") or []
            rows.append(
                {
                    "case": case["name"],
                    "providerLabel": "rejected",
                    "capacityRejected": True,
                    "rejectionCode": getattr(exc, "code", None),
                    "rejectionMessage": getattr(exc, "message", None),
                    "firstViolations": violations[:3],
                    "existingTasks": len(snapshot["tasks"]),
                    "commands": 0,
                    "creates": 0,
                    "meetsMinCreateTasks": False,
                    "passesExpectations": False,
                    "failedExpectations": ["capacityRejected"],
                    "durationMs": round((time.perf_counter() - started) * 1000, 2),
                }
            )
            continue
        duration_ms = round((time.perf_counter() - started) * 1000, 2)
        try:
            validate_command_shape(commands)
            shape_valid = True
        except Exception:  # noqa: BLE001 - report instead of crashing the run
            shape_valid = False
        creates = [item for item in commands if item["operation"] == "CREATE"]
        expect = case["expect"]
        covers = _covers_existing_tasks(commands, snapshot)
        completed_kept = _completed_tasks_kept(commands, snapshot)
        quality = _quality_metrics(diffs, goal.weekly_available_minutes)
        checks = {
            "minCreateTasks": len(creates) >= int(expect.get("minCreateTasks", 0)),
            "coversExistingTasks": covers if expect.get("coversExistingTasks") else True,
            "completedKept": completed_kept if expect.get("completedKept") else True,
            "capacityRespected": (
                quality["capacityRespected"] if expect.get("capacityRespected") else True
            ),
            "noOversizedCreates": (
                quality["oversizedCreates"] == 0 if expect.get("noOversizedCreates") else True
            ),
            "dependencyOrder": (
                quality["dependencyOrderViolations"] == 0
                if expect.get("dependencyOrder")
                else True
            ),
        }
        rows.append(
            {
                "case": case["name"],
                "providerLabel": label,
                "shapeValid": shape_valid,
                "commands": len(commands),
                "creates": len(creates),
                "minCreateTasks": expect.get("minCreateTasks", 0),
                "meetsMinCreateTasks": checks["minCreateTasks"],
                "coversExistingTasks": covers,
                "completedKept": completed_kept,
                "existingTasks": len(snapshot["tasks"]),
                "plannedMinutesSum": _planned_minutes_sum(diffs),
                "quality": quality,
                "passesExpectations": all(checks.values()),
                "failedExpectations": [key for key, ok in checks.items() if not ok],
                "diffs": len(diffs),
                "durationMs": duration_ms,
            }
        )

    fallbacks = [row for row in rows if row["providerLabel"].startswith("deterministic")]
    rejected = [row for row in rows if row.get("capacityRejected")]
    deliverable = [row for row in rows if not row.get("capacityRejected")]
    labels = sorted({row["providerLabel"] for row in rows})
    return {
        "generatedAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "modelProvider": settings.model_provider or "mock(default)",
        "providerLabels": labels,
        "cases": len(rows),
        "casesPassingMinCreateTasks": sum(1 for row in rows if row["meetsMinCreateTasks"]),
        "casesPassingAllExpectations": sum(1 for row in rows if row["passesExpectations"]),
        "structuralValidRate": round(
            sum(1 for row in deliverable if row["shapeValid"]) / len(deliverable), 4
        )
        if deliverable
        else 0.0,
        "fallbackCount": len(fallbacks),
        "fallbackRate": round(len(fallbacks) / len(rows), 4) if rows else 0.0,
        "capacityRejectionCount": len(rejected),
        "capacityRejectionRate": round(len(rejected) / len(rows), 4) if rows else 0.0,
        "avgDurationMs": round(
            sum(row["durationMs"] for row in rows) / len(rows), 2
        )
        if rows
        else 0.0,
        "maxDurationMs": max((row["durationMs"] for row in rows), default=0.0),
        "note": (
            "Mock/deterministic run unless providerLabels contains a real model name. "
            "Since D-2026-11-16-01 over-capacity plans are rejected server-side (Q1): "
            "model-side Q1 violations surface as fallbacks, and rows with "
            "capacityRejected=true mean even the deterministic fallback could not fit."
        ),
        "results": rows,
    }


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", help="optional path for the JSON report")
    args = parser.parse_args()
    # `Settings()` only returns field defaults, so it always looked like `mock`
    # even with MODEL_PROVIDER=openai in the container environment. The report
    # has to describe the provider that would actually serve a request.
    report = evaluate(Settings.from_env())
    text = json.dumps(report, ensure_ascii=False, indent=2)
    if args.out:
        Path(args.out).write_text(text + "\n", encoding="utf-8")
    print(text)


if __name__ == "__main__":
    main()
