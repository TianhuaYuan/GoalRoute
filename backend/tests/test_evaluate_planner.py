"""Guard the evaluation harness so the mock baseline stays reproducible."""

from app.core.config import Settings
from scripts.evaluate_planner import evaluate


def test_planner_eval_harness_reports_mock_baseline() -> None:
    report = evaluate(Settings(model_provider="mock", model_api_key=""))

    assert report["cases"] == 10
    assert report["structuralValidRate"] == 1.0
    assert report["casesPassingMinCreateTasks"] == 10
    assert report["casesPassingAllExpectations"] == 10
    assert report["fallbackCount"] == 0
    assert report["providerLabels"] == ["mock"]
    assert report["modelProvider"] == "mock"
    assert all(row["shapeValid"] for row in report["results"])
    assert all(row["meetsMinCreateTasks"] for row in report["results"])
    assert all(row["passesExpectations"] for row in report["results"])
    assert all(row["failedExpectations"] == [] for row in report["results"])


def test_planner_eval_harness_counts_existing_tasks_per_case() -> None:
    report = evaluate(Settings(model_provider="mock", model_api_key=""))

    crowded = next(
        row for row in report["results"] if row["case"] == "crowded-existing-plan"
    )
    assert crowded["existingTasks"] == 12
    assert crowded["coversExistingTasks"] is True
    assert crowded["completedKept"] is True

    frozen = next(
        row for row in report["results"] if row["case"] == "completed-task-is-frozen"
    )
    assert frozen["existingTasks"] == 3
    assert frozen["completedKept"] is True

    empty = next(
        row for row in report["results"] if row["case"] == "empty-goal-with-deadline"
    )
    assert empty["existingTasks"] == 0


def test_planner_eval_harness_records_quality_metrics_for_every_case() -> None:
    report = evaluate(Settings(model_provider="mock", model_api_key=""))

    for row in report["results"]:
        quality = row["quality"]
        assert set(quality) == {
            "capacityRespected",
            "weeksOverCapacity",
            "maxWeeklyLoadRatio",
            "oversizedCreates",
            "dependencyOrderViolations",
            "unscheduledTasks",
        }

    # tight-weekly-capacity: the dev planner creates three 60-minute tasks in
    # three different weeks, so Q1/Q2 hold under the 180-minute cap.
    tight = next(row for row in report["results"] if row["case"] == "tight-weekly-capacity")
    assert tight["quality"]["capacityRespected"] is True
    assert tight["quality"]["oversizedCreates"] == 0
    assert tight["passesExpectations"] is True

    # fuzzy-goal sets a 120-minute cap; the dev planner's 40-minute tasks fit.
    fuzzy = next(row for row in report["results"] if row["case"] == "fuzzy-goal")
    assert fuzzy["quality"]["capacityRespected"] is True
    assert fuzzy["quality"]["oversizedCreates"] == 0

    # parent-child-chain: the subtask is due after its parent.
    chain = next(row for row in report["results"] if row["case"] == "parent-child-chain")
    assert chain["quality"]["dependencyOrderViolations"] == 0
    assert chain["passesExpectations"] is True


def test_quality_metrics_flag_a_plan_that_breaks_the_rules() -> None:
    """Unit-level check of the Q1/Q2/Q3 computations with a synthetic plan.

    The inputs are diff-shaped (operation/entityType/targetId/localRef/after/
    reason): a KEEP diff re-states the unchanged fields in `after`, while a
    KEEP *command* carries `after=None` — the metric must be fed the diff view
    or every kept task vanishes from the weekly load.
    """
    from scripts.evaluate_planner import _quality_metrics

    def diff(operation, ref, after=None):
        return {
            "operation": operation,
            "entityType": "TASK",
            "targetId": None,
            "localRef": ref,
            "after": after,
            "reason": "",
        }

    diffs = [
        diff("CREATE", "t1", {  # Q2: 300 minutes against a 180-minute weekly budget
            "title": "巨型任务", "stageRef": "s1", "parentTaskRef": None,
            "status": "TODO", "dueDate": "2026-11-18", "priority": "HIGH",
            "plannedMinutes": 300, "completionCriteria": "x",
        }),
        diff("CREATE", "t2", {  # Q1: same week as t1 -> weekly load 400 > 180
            "title": "同周任务", "stageRef": "s1", "parentTaskRef": "t1",
            "status": "TODO", "dueDate": "2026-11-19", "priority": "HIGH",
            "plannedMinutes": 100, "completionCriteria": "x",
        }),
    ]
    quality = _quality_metrics(diffs, 180)
    assert quality["oversizedCreates"] == 1
    assert quality["capacityRespected"] is False
    assert len(quality["weeksOverCapacity"]) == 1
    assert quality["dependencyOrderViolations"] == 0  # child 11-19 >= parent 11-18
    assert quality["unscheduledTasks"] == 0

    # Q3: subtask due BEFORE its parent -> the dependency criterion fires.
    # (2026-11-17 is in the same ISO week as 11-18, so the weekly load stays 400.)
    diffs[1]["after"]["dueDate"] = "2026-11-17"
    quality = _quality_metrics(diffs, 180)
    assert quality["dependencyOrderViolations"] == 1
    assert quality["capacityRespected"] is False
    assert quality["oversizedCreates"] == 1
    assert len(quality["weeksOverCapacity"]) == 1

    # a KEEP diff re-states unchanged fields, so kept tasks stay in the load
    diffs.append(diff("KEEP", "k1", {
        "title": "既有任务", "stageRef": "s1", "parentTaskRef": None,
        "status": "TODO", "dueDate": "2026-11-18", "priority": "HIGH",
        "plannedMinutes": 60, "completionCriteria": "x",
    }))
    quality = _quality_metrics(diffs, 180)
    assert quality["unscheduledTasks"] == 0
    assert len(quality["weeksOverCapacity"]) == 1
    assert quality["weeksOverCapacity"]["2026-W47"] == 460

    # no capacity configured: Q1/Q2 are not applicable, not "failed".
    quality = _quality_metrics(diffs, None)
    assert quality["capacityRespected"] is True
    assert quality["maxWeeklyLoadRatio"] is None
    assert quality["oversizedCreates"] == 0
