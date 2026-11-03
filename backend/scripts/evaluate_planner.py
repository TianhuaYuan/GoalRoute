"""Re-runnable planner evaluation harness (no database, no external service).

Reads `tests/evals/plan_cases.json`, runs `generate_plan` for every case with
the configured provider, re-validates the command shape and prints one JSON
report. With no `MODEL_API_KEY` the provider is `mock`, so every row and the
aggregate label say so: these numbers must never be read as real-model quality.

Usage (inside the backend container):

    python scripts/evaluate_planner.py
    python scripts/evaluate_planner.py --out /tmp/planner-eval.json
"""

from __future__ import annotations

import argparse
import json
import time
from datetime import date
from pathlib import Path
from types import SimpleNamespace
from typing import Any

from app.core.config import Settings
from app.services.providers import generate_plan, validate_command_shape

CASES = Path(__file__).resolve().parent.parent / "tests" / "evals" / "plan_cases.json"


def load_cases() -> list[dict[str, Any]]:
    return json.loads(CASES.read_text(encoding="utf-8"))["cases"]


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


def evaluate(settings: Settings) -> dict[str, Any]:
    rows: list[dict[str, Any]] = []
    for case in load_cases():
        started = time.perf_counter()
        commands, diffs, label = generate_plan(
            settings, build_goal(case), build_snapshot(case)
        )
        duration_ms = round((time.perf_counter() - started) * 1000, 2)
        try:
            validate_command_shape(commands)
            shape_valid = True
        except Exception:  # noqa: BLE001 - report instead of crashing the run
            shape_valid = False
        creates = [item for item in commands if item["operation"] == "CREATE"]
        rows.append(
            {
                "case": case["name"],
                "providerLabel": label,
                "shapeValid": shape_valid,
                "commands": len(commands),
                "creates": len(creates),
                "minCreateTasks": case["expect"]["minCreateTasks"],
                "meetsMinCreateTasks": len(creates) >= case["expect"]["minCreateTasks"],
                "diffs": len(diffs),
                "durationMs": duration_ms,
            }
        )

    fallbacks = [row for row in rows if row["providerLabel"].startswith("deterministic")]
    labels = sorted({row["providerLabel"] for row in rows})
    return {
        "generatedAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "modelProvider": settings.model_provider or "mock(default)",
        "providerLabels": labels,
        "cases": len(rows),
        "casesPassingMinCreateTasks": sum(1 for row in rows if row["meetsMinCreateTasks"]),
        "structuralValidRate": round(
            sum(1 for row in rows if row["shapeValid"]) / len(rows), 4
        )
        if rows
        else 0.0,
        "fallbackCount": len(fallbacks),
        "fallbackRate": round(len(fallbacks) / len(rows), 4) if rows else 0.0,
        "avgDurationMs": round(
            sum(row["durationMs"] for row in rows) / len(rows), 2
        )
        if rows
        else 0.0,
        "maxDurationMs": max((row["durationMs"] for row in rows), default=0.0),
        "note": "Mock/deterministic run unless providerLabels contains a real model name.",
        "results": rows,
    }


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", help="optional path for the JSON report")
    args = parser.parse_args()
    report = evaluate(Settings())
    text = json.dumps(report, ensure_ascii=False, indent=2)
    if args.out:
        Path(args.out).write_text(text + "\n", encoding="utf-8")
    print(text)


if __name__ == "__main__":
    main()
