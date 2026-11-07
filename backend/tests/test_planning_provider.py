"""Provider abstraction and planner eval-set tests (no database required)."""

from __future__ import annotations

import json
from datetime import date
from pathlib import Path
from types import SimpleNamespace
from typing import Any

import httpx
import pytest

from app.core.config import Settings
from app.services.providers import (
    MockProvider,
    OpenAICompatibleProvider,
    ProviderError,
    build_provider,
    describe_provider,
    generate_plan,
    validate_command_shape,
)

EVAL_CASES = Path(__file__).parent / "evals" / "plan_cases.json"


def _goal(case: dict[str, Any]) -> SimpleNamespace:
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


def _snapshot(case: dict[str, Any]) -> dict[str, Any]:
    return {
        "revision": 1,
        "capturedAt": None,
        "stages": [dict(item) for item in case["snapshot"]["stages"]],
        "tasks": [dict(item) for item in case["snapshot"]["tasks"]],
    }


def _cases() -> list[dict[str, Any]]:
    return json.loads(EVAL_CASES.read_text(encoding="utf-8"))["cases"]


def test_describe_provider_defaults_to_mock_without_egress() -> None:
    status = describe_provider(Settings())
    assert status["configured"] == "mock"
    assert status["effective"] == "mock"
    assert status["fallback"] is False
    assert status["networkEgress"] is False
    assert status["apiKeyConfigured"] is False


def test_describe_provider_openai_is_resolved_without_a_request() -> None:
    status = describe_provider(
        Settings(
            model_provider="openai",
            model_base_url="http://127.0.0.1:9/v1",
            model_name="example-model",
            model_api_key="test-placeholder-key",
        )
    )
    assert status["effective"] == "openai"
    assert status["fallback"] is False
    assert status["networkEgress"] is True
    assert status["apiKeyConfigured"] is True
    assert status["baseUrlConfigured"] is True
    assert status["modelNameConfigured"] is True


def test_describe_provider_missing_key_reports_fallback() -> None:
    status = describe_provider(
        Settings(
            model_provider="openai",
            model_base_url="http://127.0.0.1:9/v1",
            model_name="example-model",
        )
    )
    assert status["effective"] == "deterministic"
    assert status["fallback"] is True
    assert "MODEL_API_KEY" in status["fallbackReason"]
    assert status["networkEgress"] is False
    assert status["apiKeyConfigured"] is False


def test_describe_provider_unknown_name_reports_fallback() -> None:
    status = describe_provider(Settings(model_provider="anthropic-direct"))
    assert status["effective"] == "deterministic"
    assert status["fallback"] is True
    assert "unknown MODEL_PROVIDER" in status["fallbackReason"]
    assert status["networkEgress"] is False


def test_mock_provider_is_deterministic_and_valid() -> None:
    case = _cases()[0]
    goal, snapshot = _goal(case), _snapshot(case)
    first = MockProvider().plan(goal, snapshot)
    second = MockProvider().plan(goal, snapshot)
    assert first == second
    normalized = validate_command_shape(first)
    assert [item["operation"] for item in normalized].count("CREATE") >= 3


@pytest.mark.parametrize(
    "payload",
    [
        [],
        {"commands": []},
        [{"operation": "DELETE", "entityType": "TASK", "targetId": "tsk-1"}],
        [{"operation": "CREATE", "entityType": "STAGE", "localRef": None, "after": {}}],
        [{"operation": "KEEP", "entityType": "TASK", "targetId": None}],
        [{"operation": "CREATE", "entityType": "TASK", "localRef": "a", "after": {}},
         {"operation": "CREATE", "entityType": "TASK", "localRef": "a", "after": {}}],
    ],
)
def test_shape_validation_rejects_invalid_output(payload: Any) -> None:
    with pytest.raises(ProviderError):
        validate_command_shape(payload)


def test_openai_provider_parses_wrapped_json() -> None:
    class _Recorder:
        def __init__(self) -> None:
            self.requests: list[httpx.Request] = []

        def handler(self, request: httpx.Request) -> httpx.Response:
            self.requests.append(request)
            content = json.dumps(
                {
                    "commands": [
                        {
                            "operation": "CREATE",
                            "entityType": "STAGE",
                            "localRef": "new-stage-1",
                            "after": {"title": "起步", "order": 1},
                            "reason": "empty goal",
                        },
                        {
                            "operation": "CREATE",
                            "entityType": "TASK",
                            "localRef": "new-task-1",
                            "after": {
                                "title": "读文档",
                                "stageRef": "new-stage-1",
                                "status": "TODO",
                                "dueDate": "2026-11-20",
                                "priority": "NORMAL",
                                "plannedMinutes": 60,
                                "completionCriteria": "读完并记笔记",
                            },
                            "reason": "first step",
                        },
                    ]
                },
                ensure_ascii=False,
            )
            return httpx.Response(
                200,
                json={"choices": [{"message": {"content": content}}]},
            )

    recorder = _Recorder()
    provider = OpenAICompatibleProvider(
        base_url="https://example.invalid/v1",
        api_key="test-key",
        model="test-model",
        transport=httpx.MockTransport(recorder.handler),
    )
    commands = provider.plan(_goal(_cases()[0]), _snapshot(_cases()[0]))
    assert [item["operation"] for item in commands] == ["CREATE", "CREATE"]
    assert commands[0]["targetId"] is None
    assert commands[1]["localRef"] == "new-task-1"
    assert recorder.requests[0].headers["Authorization"] == "Bearer test-key"


def test_openai_provider_rejects_non_json() -> None:
    transport = httpx.MockTransport(
        lambda request: httpx.Response(200, json={"choices": [{"message": {"content": "not json"}}]})
    )
    provider = OpenAICompatibleProvider(
        base_url="https://example.invalid/v1",
        api_key="test-key",
        model="test-model",
        transport=transport,
    )
    with pytest.raises(ProviderError):
        provider.plan(_goal(_cases()[0]), _snapshot(_cases()[0]))


def test_openai_provider_requires_configuration() -> None:
    settings = Settings(model_provider="openai", model_api_key="", model_base_url="", model_name="")
    with pytest.raises(ProviderError):
        build_provider(settings)


def _provider_content() -> str:
    return json.dumps(
        {
            "commands": [
                {
                    "operation": "CREATE",
                    "entityType": "TASK",
                    "targetId": None,
                    "localRef": "task-1",
                    "after": {"title": "读文档"},
                    "reason": "retry test",
                }
            ]
        },
        ensure_ascii=False,
    )


def _retry_provider(handler: Any) -> OpenAICompatibleProvider:
    return OpenAICompatibleProvider(
        base_url="https://example.invalid/v1",
        api_key="test-key",
        model="test-model",
        transport=httpx.MockTransport(handler),
    )


def test_openai_provider_retries_transient_status_then_succeeds() -> None:
    calls = {"count": 0}

    def handler(request: httpx.Request) -> httpx.Response:
        calls["count"] += 1
        if calls["count"] < 3:
            return httpx.Response(503)
        return httpx.Response(200, json={"choices": [{"message": {"content": _provider_content()}}]})

    commands = _retry_provider(handler).plan(_goal(_cases()[0]), _snapshot(_cases()[0]))
    assert calls["count"] == 3
    assert commands[0]["operation"] == "CREATE"


def test_openai_provider_stops_after_max_attempts() -> None:
    calls = {"count": 0}

    def handler(request: httpx.Request) -> httpx.Response:
        calls["count"] += 1
        return httpx.Response(503)

    with pytest.raises(ProviderError):
        _retry_provider(handler).plan(_goal(_cases()[0]), _snapshot(_cases()[0]))
    assert calls["count"] == 3


def test_openai_provider_retries_transport_errors() -> None:
    calls = {"count": 0}

    def handler(request: httpx.Request) -> httpx.Response:
        calls["count"] += 1
        if calls["count"] < 2:
            raise httpx.ConnectError("connection reset", request=request)
        return httpx.Response(200, json={"choices": [{"message": {"content": _provider_content()}}]})

    commands = _retry_provider(handler).plan(_goal(_cases()[0]), _snapshot(_cases()[0]))
    assert calls["count"] == 2
    assert commands[0]["entityType"] == "TASK"


def test_generate_plan_records_ordered_trace_without_model_text() -> None:
    settings = Settings(model_provider="mock")
    trace: list[dict[str, Any]] = []
    case = _cases()[0]
    commands, diffs, label = generate_plan(
        settings, _goal(case), _snapshot(case), trace=trace
    )
    assert label == "mock"
    assert [item["step"] for item in trace] == [
        "PROVIDER_SELECT",
        "PROVIDER_PLAN",
        "VALIDATE_COMMANDS",
        "EVALUATE_DIFFS",
    ]
    assert trace[0]["provider"] == "mock"
    assert trace[1]["detail"]["commandCount"] == len(commands)
    assert trace[3]["detail"]["diffCount"] == len(diffs)
    assert all(item["durationMs"] >= 0 for item in trace)
    serialized = json.dumps(trace, ensure_ascii=False)
    assert "SYSTEM_PROMPT" not in serialized
    assert "你是 GoalRoute" not in serialized


def test_generate_plan_trace_marks_deterministic_fallback() -> None:
    settings = Settings(model_provider="openai", model_api_key="", model_base_url="", model_name="")
    trace: list[dict[str, Any]] = []
    case = _cases()[0]
    _, _, label = generate_plan(settings, _goal(case), _snapshot(case), trace=trace)
    assert label.startswith("deterministic(fallback=")
    assert trace[0]["step"] == "PROVIDER_SELECT"
    assert trace[0]["status"] == "FAILED"
    assert trace[1]["step"] == "PROVIDER_PLAN"
    assert trace[1]["status"] == "FALLBACK"
    assert trace[1]["provider"] == "deterministic"
    assert trace[1]["detail"]["reason"]
    assert trace[-1]["step"] == "EVALUATE_DIFFS"


@pytest.mark.parametrize("case", _cases(), ids=lambda case: case["name"])
def test_deterministic_plan_satisfies_eval_contract(case: dict[str, Any]) -> None:
    settings = Settings(model_provider="mock")
    goal, snapshot = _goal(case), _snapshot(case)
    commands, diffs, label = generate_plan(settings, goal, snapshot)
    assert label == "mock"
    assert len(diffs) >= case["expect"]["minCreateTasks"]
    creates = [item for item in commands if item["operation"] == "CREATE"]
    assert len(creates) >= case["expect"]["minCreateTasks"]
    existing_stages = {item["stageId"] for item in snapshot["stages"]}
    existing_tasks = {item["taskId"] for item in snapshot["tasks"]}
    seen_stages = {item["targetId"] for item in commands if item["entityType"] == "STAGE"}
    seen_tasks = {item["targetId"] for item in commands if item["entityType"] == "TASK"}
    assert existing_stages <= seen_stages
    assert existing_tasks <= seen_tasks
    for item in commands:
        if item["operation"] == "CREATE" and item["entityType"] == "TASK":
            assert item["after"]["completionCriteria"]
            if goal.due_date is not None:
                assert date.fromisoformat(item["after"]["dueDate"]) <= goal.due_date


def test_generate_plan_falls_back_when_provider_is_misconfigured() -> None:
    settings = Settings(model_provider="openai")
    case = _cases()[0]
    commands, diffs, label = generate_plan(settings, _goal(case), _snapshot(case))
    assert label.startswith("deterministic(fallback=")
    assert len(diffs) >= case["expect"]["minCreateTasks"]
    assert commands[0]["operation"] in {"KEEP", "CREATE"}
