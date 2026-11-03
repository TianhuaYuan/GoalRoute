"""Guard the evaluation harness so the mock baseline stays reproducible."""

from app.core.config import Settings
from scripts.evaluate_planner import evaluate


def test_planner_eval_harness_reports_mock_baseline() -> None:
    report = evaluate(Settings(model_provider="mock", model_api_key=""))

    assert report["cases"] == 3
    assert report["structuralValidRate"] == 1.0
    assert report["casesPassingMinCreateTasks"] == 3
    assert report["fallbackCount"] == 0
    assert report["providerLabels"] == ["mock"]
    assert report["modelProvider"] == "mock"
    assert all(row["shapeValid"] for row in report["results"])
    assert all(row["meetsMinCreateTasks"] for row in report["results"])
