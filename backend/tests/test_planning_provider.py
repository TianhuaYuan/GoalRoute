"""Provider abstraction and planner eval-set tests (no database required)."""

from __future__ import annotations

import json
from datetime import date, datetime, timedelta
from pathlib import Path
from types import SimpleNamespace
from typing import Any

import httpx
import pytest

from app.core.config import Settings
from app.core.errors import ApiError
from app.schemas.proposals import StageDraft, TaskDraft
from app.services.planning import evaluate_commands
from app.services.providers import (
    OUTPUT_MAX_TOKENS,
    SYSTEM_PROMPT,
    MockProvider,
    OpenAICompatibleProvider,
    ProviderError,
    build_provider,
    build_user_prompt,
    describe_provider,
    generate_plan,
    validate_command_shape,
)

EVAL_CASES = Path(__file__).parent / "evals" / "plan_cases.json"

# Minimal structurally valid planner payload, reused by the wrapping tests.
_VALID_PAYLOAD = json.dumps(
    {
        "commands": [
            {
                "operation": "CREATE",
                "entityType": "STAGE",
                "targetId": None,
                "localRef": "s1",
                "after": {"title": "阶段", "order": 1},
                "reason": "wrapped payload",
            }
        ]
    },
    ensure_ascii=False,
)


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


def test_openai_provider_runs_read_only_tools_before_final_plan(monkeypatch) -> None:
    requests: list[dict[str, Any]] = []

    def handler(request: httpx.Request) -> httpx.Response:
        body = json.loads(request.content)
        requests.append(body)
        if len(requests) == 1:
            return httpx.Response(200, json={"choices": [{"finish_reason": "tool_calls", "message": {
                "role": "assistant", "content": None, "tool_calls": [{
                    "id": "call-1", "type": "function",
                    "function": {"name": "get_weekly_load", "arguments": "{}"},
                }],
            }}]})
        return httpx.Response(200, json={"choices": [{"finish_reason": "stop", "message": {
            "role": "assistant", "content": _VALID_PAYLOAD,
        }}]})

    provider = OpenAICompatibleProvider(
        base_url="https://example.invalid/v1", api_key="test-key", model="test-model",
        transport=httpx.MockTransport(handler),
    )
    monkeypatch.setattr("app.services.providers.build_provider", lambda settings: provider)
    trace: list[dict[str, Any]] = []
    generate_plan(Settings(model_provider="openai"), _goal(_cases()[0]), _snapshot(_cases()[0]), trace=trace)
    assert requests[0]["tools"]
    tool_message = requests[1]["messages"][-1]
    assert tool_message["role"] == "tool"
    assert tool_message["tool_call_id"] == "call-1"
    assert json.loads(tool_message["content"])["weeklyAvailableMinutes"] == 600
    tool_steps = [step for step in trace if step["step"] == "TOOL_CALL"]
    assert len(tool_steps) == 1
    assert tool_steps[0]["detail"] == {"tool": "get_weekly_load"}


@pytest.mark.parametrize("name, arguments", [
    ("get_weekly_load", '{"goalId":"other"}'),
    ("delete_goal", "{}"),
    ("get_current_plan", "not-json"),
])
def test_openai_provider_rejects_unauthorized_or_invalid_tools(name: str, arguments: str) -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, json={"choices": [{"finish_reason": "tool_calls", "message": {
            "role": "assistant", "content": None, "tool_calls": [{
                "id": "call-1", "type": "function", "function": {"name": name, "arguments": arguments},
            }],
        }}]})

    provider = OpenAICompatibleProvider(
        base_url="https://example.invalid/v1", api_key="test-key", model="test-model",
        transport=httpx.MockTransport(handler),
    )
    with pytest.raises(ProviderError):
        provider.plan(_goal(_cases()[0]), _snapshot(_cases()[0]))
    assert provider.tool_observations[0]["status"] == "FAILED"
    assert provider.tool_observations[0]["name"] == ("unknown" if name == "delete_goal" else name)


def test_openai_provider_limits_tool_rounds() -> None:
    calls = 0

    def handler(request: httpx.Request) -> httpx.Response:
        nonlocal calls
        calls += 1
        return httpx.Response(200, json={"choices": [{"finish_reason": "tool_calls", "message": {
            "role": "assistant", "content": None, "tool_calls": [{
                "id": f"call-{calls}", "type": "function",
                "function": {"name": "get_current_plan", "arguments": "{}"},
            }],
        }}]})

    provider = OpenAICompatibleProvider(
        base_url="https://example.invalid/v1", api_key="test-key", model="test-model",
        transport=httpx.MockTransport(handler),
    )
    with pytest.raises(ProviderError, match="limit"):
        provider.plan(_goal(_cases()[0]), _snapshot(_cases()[0]))
    assert calls == 4


def test_provider_stops_before_next_round_after_deadline(monkeypatch) -> None:
    import app.services.providers as providers

    class Clock:
        elapsed = 0.0

        def monotonic(self):
            return self.elapsed

        def perf_counter(self):
            return self.elapsed

    clock = Clock()
    calls = []

    def handler(request: httpx.Request) -> httpx.Response:
        calls.append(request)
        clock.elapsed = 2.0
        return httpx.Response(200, json={"choices": [{"finish_reason": "tool_calls", "message": {
            "role": "assistant", "content": None, "tool_calls": [{
                "id": "call-1", "type": "function",
                "function": {"name": "get_current_plan", "arguments": "{}"},
            }],
        }}]})

    monkeypatch.setattr(providers, "time", clock)
    provider = OpenAICompatibleProvider(
        base_url="https://example.invalid/v1", api_key="key", model="model",
        transport=httpx.MockTransport(handler), deadline_monotonic=1.0,
    )
    with pytest.raises(providers.PlanningDeadlineExceeded):
        provider.plan(_goal(_cases()[0]), _snapshot(_cases()[0]))
    assert len(calls) == 1


def test_provider_limits_request_timeout_to_remaining_budget(monkeypatch) -> None:
    import app.services.providers as providers

    class Clock:
        def monotonic(self):
            return 10.0

        def perf_counter(self):
            return 10.0

    captured = []

    def handler(request: httpx.Request) -> httpx.Response:
        captured.append(request.extensions["timeout"])
        return httpx.Response(200, json={"choices": [{"message": {"content": _VALID_PAYLOAD}}]})

    monkeypatch.setattr(providers, "time", Clock())
    provider = OpenAICompatibleProvider(
        base_url="https://example.invalid/v1", api_key="key", model="model", timeout_seconds=30,
        transport=httpx.MockTransport(handler), deadline_monotonic=12.0,
    )
    provider.plan(_goal(_cases()[0]), _snapshot(_cases()[0]))
    assert captured[0]["connect"] == 2.0
    assert captured[0]["read"] == 2.0


def test_provider_stops_after_cancellation_before_running_tools() -> None:
    from app.services.providers import PlanningStopped

    cancelled = False
    calls = []

    def checkpoint() -> None:
        if cancelled:
            raise PlanningStopped()

    def handler(request: httpx.Request) -> httpx.Response:
        nonlocal cancelled
        calls.append(request)
        cancelled = True
        return httpx.Response(200, json={"choices": [{"finish_reason": "tool_calls", "message": {
            "role": "assistant", "content": None, "tool_calls": [{
                "id": "call-1", "type": "function",
                "function": {"name": "get_current_plan", "arguments": "{}"},
            }],
        }}]})

    provider = OpenAICompatibleProvider(
        base_url="https://example.invalid/v1", api_key="key", model="model",
        transport=httpx.MockTransport(handler), checkpoint=checkpoint,
    )
    with pytest.raises(PlanningStopped):
        provider.plan(_goal(_cases()[0]), _snapshot(_cases()[0]))
    assert len(calls) == 1
    assert provider.tool_observations == []


def test_proposal_check_tool_uses_existing_validation_without_mutating_snapshot() -> None:
    provider = OpenAICompatibleProvider(base_url="https://example.invalid/v1", api_key="key", model="model")
    case = _cases()[0]
    goal, snapshot = _goal(case), _snapshot(case)
    before = json.dumps(snapshot, sort_keys=True)
    valid = provider._run_tool("check_proposal", _VALID_PAYLOAD, goal, snapshot)
    invalid = provider._run_tool("check_proposal", '{"commands": []}', goal, snapshot)
    assert valid == {"valid": True}
    assert invalid["valid"] is False
    assert json.dumps(snapshot, sort_keys=True) == before


def test_execution_records_are_available_to_prompt_and_read_only_tool() -> None:
    case = _cases()[0]
    goal, snapshot = _goal(case), _snapshot(case)
    snapshot["recentExecutionLogs"] = [{"content": "遇到难点", "blockedReason": "缺少资料"}]
    provider = OpenAICompatibleProvider(base_url="https://example.invalid/v1", api_key="key", model="model")
    assert "遇到难点" in build_user_prompt(goal, snapshot)
    assert provider._run_tool("get_recent_execution_logs", "{}", goal, snapshot) == {
        "records": snapshot["recentExecutionLogs"],
    }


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


@pytest.mark.parametrize(
    "content",
    [
        # Providers still wrap JSON objects even with response_format=json_object.
        "```json\n" + _VALID_PAYLOAD + "\n```",
        "```\n" + _VALID_PAYLOAD + "\n```",
        "这是计划：\n" + _VALID_PAYLOAD + "\n希望有帮助。",
        "\n\n  " + _VALID_PAYLOAD + "  \n",
        # DeepSeek occasionally appends a second object (a closing note, a
        # duplicate) which breaks "first brace .. last brace" extraction.
        _VALID_PAYLOAD + '\n{"note": "以上为初稿"}',
    ],
    ids=["fence-json", "fence-plain", "prose-around", "whitespace", "trailing-object"],
)
def test_openai_provider_tolerates_wrapped_json(content: str) -> None:
    transport = httpx.MockTransport(
        lambda request: httpx.Response(200, json={"choices": [{"message": {"content": content}}]})
    )
    provider = OpenAICompatibleProvider(
        base_url="https://example.invalid/v1",
        api_key="test-key",
        model="test-model",
        transport=transport,
    )
    commands = provider.plan(_goal(_cases()[0]), _snapshot(_cases()[0]))
    assert commands[0]["entityType"] == "STAGE"


def test_openai_provider_reports_empty_output_distinctly() -> None:
    transport = httpx.MockTransport(
        lambda request: httpx.Response(200, json={"choices": [{"message": {"content": "   "}}]})
    )
    provider = OpenAICompatibleProvider(
        base_url="https://example.invalid/v1",
        api_key="test-key",
        model="test-model",
        transport=transport,
    )
    with pytest.raises(ProviderError, match="empty"):
        provider.plan(_goal(_cases()[0]), _snapshot(_cases()[0]))


def test_openai_provider_retries_once_on_empty_output() -> None:
    """DeepSeek turns unparseable output into spaces and keeps finish_reason=stop.

    The documented mitigation is to re-request, so one empty reply must not cost
    a fallback to the deterministic planner.
    """

    calls = {"count": 0}

    def handler(request: httpx.Request) -> httpx.Response:
        calls["count"] += 1
        content = "   " if calls["count"] == 1 else _VALID_PAYLOAD
        return httpx.Response(
            200, json={"choices": [{"message": {"content": content}, "finish_reason": "stop"}]}
        )

    provider = OpenAICompatibleProvider(
        base_url="https://example.invalid/v1",
        api_key="test-key",
        model="test-model",
        transport=httpx.MockTransport(handler),
    )
    commands = provider.plan(_goal(_cases()[0]), _snapshot(_cases()[0]))
    assert calls["count"] == 2
    assert commands[0]["entityType"] == "STAGE"


def test_openai_provider_gives_up_after_the_output_attempt_budget() -> None:
    calls = {"count": 0}

    def handler(request: httpx.Request) -> httpx.Response:
        calls["count"] += 1
        return httpx.Response(200, json={"choices": [{"message": {"content": ""}}]})

    provider = OpenAICompatibleProvider(
        base_url="https://example.invalid/v1",
        api_key="test-key",
        model="test-model",
        transport=httpx.MockTransport(handler),
    )
    with pytest.raises(ProviderError):
        provider.plan(_goal(_cases()[0]), _snapshot(_cases()[0]))
    assert calls["count"] == 2


@pytest.mark.parametrize("finish_reason", ["insufficient_system_resource", "aborted"])
def test_openai_provider_retries_transient_finish_reasons(finish_reason: str) -> None:
    calls = {"count": 0}

    def handler(request: httpx.Request) -> httpx.Response:
        calls["count"] += 1
        return httpx.Response(
            200,
            json={
                "choices": [
                    {"message": {"content": _VALID_PAYLOAD}, "finish_reason": finish_reason}
                ]
            },
        )

    provider = OpenAICompatibleProvider(
        base_url="https://example.invalid/v1",
        api_key="test-key",
        model="test-model",
        transport=httpx.MockTransport(handler),
    )
    with pytest.raises(ProviderError, match="finish_reason"):
        provider.plan(_goal(_cases()[0]), _snapshot(_cases()[0]))
    assert calls["count"] == 2


def test_openai_provider_fails_fast_when_the_token_budget_is_exceeded() -> None:
    """`length` means the budget is too small; a same-budget retry cannot help.

    A 13-entity ADJUSTMENT plan hit this with max_tokens=4096, because DeepSeek
    counts reasoning tokens inside completion_tokens.
    """

    calls = {"count": 0}

    def handler(request: httpx.Request) -> httpx.Response:
        calls["count"] += 1
        return httpx.Response(
            200,
            json={"choices": [{"message": {"content": _VALID_PAYLOAD}, "finish_reason": "length"}]},
        )

    provider = OpenAICompatibleProvider(
        base_url="https://example.invalid/v1",
        api_key="test-key",
        model="test-model",
        transport=httpx.MockTransport(handler),
    )
    with pytest.raises(ProviderError, match="max_tokens"):
        provider.plan(_goal(_cases()[0]), _snapshot(_cases()[0]))
    assert calls["count"] == 1


def test_openai_provider_sends_json_output_constraints() -> None:
    """JSON Output has documented obligations: json_object, max_tokens, "json" in prompt."""

    captured: dict[str, Any] = {}

    def handler(request: httpx.Request) -> httpx.Response:
        captured.update(json.loads(request.content))
        return httpx.Response(
            200,
            json={"choices": [{"message": {"content": _VALID_PAYLOAD}, "finish_reason": "stop"}]},
        )

    provider = OpenAICompatibleProvider(
        base_url="https://example.invalid/v1",
        api_key="test-key",
        model="test-model",
        transport=httpx.MockTransport(handler),
    )
    provider.plan(_goal(_cases()[0]), _snapshot(_cases()[0]))

    assert captured["response_format"] == {"type": "json_object"}
    assert captured["max_tokens"] == OUTPUT_MAX_TOKENS
    assert OUTPUT_MAX_TOKENS >= 8192  # an ADJUSTMENT plan needs room for reasoning
    assert "json" in captured["messages"][0]["content"].lower()
    assert '"commands"' in captured["messages"][0]["content"]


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
def test_deterministic_plan_satisfies_eval_contract(case: dict[str, Any], monkeypatch) -> None:
    class EvalDateTime(datetime):
        @classmethod
        def now(cls, tz=None):
            return cls(2026, 11, 3, 12, tzinfo=tz)

    monkeypatch.setattr("app.services.planning.datetime", EvalDateTime)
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


# --- prompt/schema alignment -------------------------------------------------
# A real provider is rejected unless its `after` objects match StageDraft and
# TaskDraft exactly (extra="forbid"). The system prompt is the only place the
# model is told those shapes, so it has to name every required key.


def test_system_prompt_names_every_draft_field() -> None:
    stage_fields = set(StageDraft.model_fields)
    task_fields = set(TaskDraft.model_fields)
    assert {"title", "order"} == stage_fields
    for field in stage_fields | task_fields:
        assert field in SYSTEM_PROMPT, f"SYSTEM_PROMPT never mentions {field}"
    assert "DELETE" in SYSTEM_PROMPT
    assert "不得增删" in SYSTEM_PROMPT


def test_system_prompt_names_the_quality_rules_the_validator_cannot_check() -> None:
    """Prompt v2.1: rules the harness measures but `evaluate_commands` cannot.

    Task depth, same-stage parents, dueDate ordering and weekly capacity are
    quality criteria computed in the eval harness (D-2026-11-13-07); the model
    is only told about them through the system prompt, so the prompt has to
    state each one explicitly.
    """
    assert "子任务必须与父任务同阶段" in SYSTEM_PROMPT
    assert "一层子任务" in SYSTEM_PROMPT
    assert "子任务的 dueDate 不得早于父任务的 dueDate" in SYSTEM_PROMPT
    assert "weeklyAvailableMinutes 是每周可投入分钟的上限" in SYSTEM_PROMPT
    assert "周一为界" in SYSTEM_PROMPT
    assert "单个任务的 plannedMinutes 不超过该上限" in SYSTEM_PROMPT
    # v2.2: the 10-round distribution showed the model front-loading near-
    # deadline weeks instead of budgeting per week, so rule 7 now spells out
    # the weekly-budget procedure and the "prefer a conservative plan" rule.
    assert "先按周做预算" in SYSTEM_PROMPT
    assert "宁可整体计划保守，也不要任何一周超载" in SYSTEM_PROMPT
    # v2.3: the budget wording made the model leak budget keys into `after`,
    # so rule 7 also forbids extra fields born from the budgeting process.
    assert "绝不能因此在上面的 after 字段之外添加任何额外字段" in SYSTEM_PROMPT


def test_user_prompt_carries_today_and_intent() -> None:
    case = _cases()[0]
    prompt = build_user_prompt(_goal(case), _snapshot(case), "本周只能投入三小时")
    assert date.today().isoformat() in prompt
    assert "本周只能投入三小时" in prompt
    # No intent means no dangling section rather than an empty heading.
    assert "本次要求" not in build_user_prompt(_goal(case), _snapshot(case))


def test_openai_provider_sends_intent_and_today_to_the_model() -> None:
    captured: dict[str, Any] = {}

    def handler(request: httpx.Request) -> httpx.Response:
        captured.update(json.loads(request.content))
        content = json.dumps({"commands": []})
        return httpx.Response(200, json={"choices": [{"message": {"content": content}}]})

    provider = OpenAICompatibleProvider(
        base_url="https://example.invalid",
        api_key="test-key",
        model="test-model",
        transport=httpx.MockTransport(handler),
    )
    case = _cases()[0]
    with pytest.raises(ProviderError):
        provider.plan(_goal(case), _snapshot(case), "把每周时间砍到三小时")

    messages = captured["messages"]
    assert messages[0]["role"] == "system"
    assert messages[1]["role"] == "user"
    assert "把每周时间砍到三小时" in messages[1]["content"]
    assert date.today().isoformat() in messages[1]["content"]


def test_generate_plan_forwards_intent_to_the_provider(monkeypatch: pytest.MonkeyPatch) -> None:
    seen: dict[str, Any] = {}

    class _Recorder:
        name = "openai"

        def plan(self, goal, snapshot, intent=None):  # noqa: ANN001, ANN202
            seen["intent"] = intent
            return MockProvider().plan(goal, snapshot)

    monkeypatch.setattr("app.services.providers.build_provider", lambda _settings: _Recorder())
    case = _cases()[0]
    settings = Settings(model_provider="openai", model_api_key="k", model_base_url="http://x", model_name="m")
    generate_plan(settings, _goal(case), _snapshot(case), intent="减少投入时间")
    assert seen["intent"] == "减少投入时间"


def test_trace_failure_records_the_offending_field() -> None:
    """A shape mismatch has to name the key, otherwise a fallback is undebuggable."""

    command = {
        "operation": "CREATE",
        "entityType": "STAGE",
        "targetId": None,
        "localRef": "s1",
        "after": {"title": "阶段", "status": "TODO"},
        "reason": "missing order",
    }
    with pytest.raises(ApiError) as excinfo:
        evaluate_commands([command], {"revision": 1, "stages": [], "tasks": []})
    violations = excinfo.value.details["violations"]
    assert "order" in violations[0]["message"]


def test_generate_plan_trace_keeps_violations_on_semantic_failure() -> None:
    """The code alone ("INVALID_PROPOSAL") hides which rule broke."""

    case = _cases()[0]
    trace: list[dict[str, Any]] = []

    class _BadProvider:
        name = "openai"

        def plan(self, goal, snapshot, intent=None):  # noqa: ANN001, ANN202
            return [
                {
                    "operation": "CREATE",
                    "entityType": "TASK",
                    "targetId": None,
                    "localRef": "t1",
                    "after": {
                        "title": "脱离阶段的任务",
                        "stageRef": "does-not-exist",
                        "parentTaskRef": None,
                        "status": "TODO",
                        "dueDate": "2026-12-01",
                        "priority": "HIGH",
                        "plannedMinutes": 60,
                        "completionCriteria": "完成",
                    },
                    "reason": "bad stageRef",
                }
            ]

    import app.services.providers as providers_module

    original = providers_module.build_provider
    providers_module.build_provider = lambda _settings: _BadProvider()
    try:
        settings = Settings(model_provider="openai", model_api_key="k",
                            model_base_url="http://x", model_name="m")
        _, _, label = generate_plan(settings, _goal(case), _snapshot(case), trace=trace)
    finally:
        providers_module.build_provider = original

    assert label.startswith("deterministic(fallback=INVALID_PROPOSAL)")
    failed = [item for item in trace if item["status"] == "FAILED"]
    assert failed, "the semantic failure must leave a trace entry"
    assert failed[-1]["detail"]["violationCount"] >= 1
    assert failed[-1]["detail"]["firstViolations"][0]["message"]


def test_dev_planner_moves_new_tasks_out_of_a_saturated_week() -> None:
    """Q1 on every case (eval set v3, D-2026-11-13-08).

    The dev planner used to place its three fixed tasks by date ratio alone,
    which stacked a task on top of an already-full week (the eval case
    `parent-child-chain` makes criterion Q1 fail by construction). The
    placement must now scan for a week with headroom, so the fallback keeps
    satisfying every expectation the harness asserts. The snapshot here is
    built relative to `today` so the test never rots.
    """
    from datetime import timedelta

    from app.services.planning import design_plan

    today = date.today()
    goal = SimpleNamespace(
        title="依赖链计划核对",
        description=None,
        category="project",
        priority="NORMAL",
        due_date=today + timedelta(days=27),
        weekly_available_minutes=300,
        completion_criteria=None,
    )
    # Saturate the exact week the 0.95-ratio step would land in (today+25).
    saturated_due = today + timedelta(days=25)
    snapshot = {
        "stages": [{"stageId": "stg-1", "title": "准备", "order": 1}],
        "tasks": [
            {
                "taskId": "tsk-1",
                "title": "写实现方案",
                "stageRef": "stg-1",
                "parentTaskRef": None,
                "status": "TODO",
                "dueDate": saturated_due.isoformat(),
                "priority": "HIGH",
                "plannedMinutes": 300,
                "completionCriteria": "方案评审通过。",
            }
        ],
    }

    commands = design_plan(goal, snapshot)  # type: ignore[arg-type]
    creates = [
        item["after"]
        for item in commands
        if item["operation"] == "CREATE" and item["entityType"] == "TASK"
    ]
    assert len(creates) == 3

    saturated_week = saturated_due.isocalendar()[:2]
    loads: dict[tuple[int, int], int] = {saturated_week: 300}
    for after in creates:
        due = date.fromisoformat(after["dueDate"])
        assert due.isocalendar()[:2] != saturated_week, "must not land in the full week"
        key = due.isocalendar()[:2]
        loads[key] = loads.get(key, 0) + after["plannedMinutes"]
        assert due >= today, "due dates must not move before today"
        assert due <= goal.due_date, "due dates must not move past the goal deadline"
    assert all(minutes <= 300 for minutes in loads.values()), "Q1: weekly cap"



def test_evaluate_commands_enforces_weekly_capacity() -> None:
    """D-2026-11-16-01: Q1 as a server-side rejection inside evaluate_commands.

    An existing overload may be kept unchanged (exempt up to the current
    load), adding load to that week is rejected, and without a configured
    capacity the same commands stay valid.
    """

    due = date.today().isoformat()
    snapshot = {
        "revision": 1,
        "stages": [{"stageId": "s1", "title": "阶段一", "order": 1}],
        "tasks": [
            {
                "taskId": "t1",
                "title": "已有任务",
                "stageRef": "s1",
                "parentTaskRef": None,
                "status": "TODO",
                "dueDate": due,
                "priority": "HIGH",
                "plannedMinutes": 200,
                "completionCriteria": "c",
            }
        ],
    }
    keep = [
        {
            "operation": "KEEP",
            "entityType": "STAGE",
            "targetId": "s1",
            "localRef": None,
            "after": None,
            "reason": "keep",
        },
        {
            "operation": "KEEP",
            "entityType": "TASK",
            "targetId": "t1",
            "localRef": None,
            "after": None,
            "reason": "keep",
        },
    ]
    # 200 minutes already exceed the 100-minute capacity; keeping it is allowed.
    evaluate_commands(keep, snapshot, weekly_capacity=100)

    overloaded = keep + [
        {
            "operation": "CREATE",
            "entityType": "TASK",
            "targetId": None,
            "localRef": "t2",
            "after": {
                "title": "加塞任务",
                "stageRef": "s1",
                "parentTaskRef": None,
                "status": "TODO",
                "dueDate": due,
                "priority": "HIGH",
                "plannedMinutes": 50,
                "completionCriteria": "c",
            },
            "reason": "r",
        }
    ]
    with pytest.raises(ApiError) as excinfo:
        evaluate_commands(overloaded, snapshot, weekly_capacity=100)
    violations = excinfo.value.details["violations"]
    assert violations[0]["code"] == "INVALID_PROPOSAL"
    assert "weeklyAvailableMinutes" in violations[0]["message"]

    # No capacity configured -> the same commands stay valid.
    evaluate_commands(overloaded, snapshot)


def test_generate_plan_falls_back_on_over_capacity_model_output(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """A structurally valid model plan that breaks the weekly capacity (Q1) is
    rejected by evaluate_commands and replaced by the capacity-aware
    deterministic fallback, whose delivered plan respects the cap."""

    case = _cases()[0]  # empty-goal-with-deadline, weekly capacity configured
    goal, snapshot = _goal(case), _snapshot(case)
    capacity = goal.weekly_available_minutes
    assert capacity

    class _GreedyProvider:
        name = "openai"

        def plan(self, goal, snapshot, intent=None):  # noqa: ANN001, ANN202
            return [
                {
                    "operation": "CREATE",
                    "entityType": "STAGE",
                    "targetId": None,
                    "localRef": "s-greedy",
                    "after": {"title": "加塞阶段", "order": 1},
                    "reason": "r",
                },
                {
                    "operation": "CREATE",
                    "entityType": "TASK",
                    "targetId": None,
                    "localRef": "t-greedy",
                    "after": {
                        "title": "超载任务",
                        "stageRef": "s-greedy",
                        "parentTaskRef": None,
                        "status": "TODO",
                        "dueDate": (date.today() + timedelta(days=1)).isoformat(),
                        "priority": "HIGH",
                        "plannedMinutes": capacity + 1,
                        "completionCriteria": "c",
                    },
                    "reason": "r",
                },
            ]

    monkeypatch.setattr(
        "app.services.providers.build_provider", lambda _settings: _GreedyProvider()
    )
    settings = Settings(
        model_provider="openai",
        model_api_key="k",
        model_base_url="http://x",
        model_name="m",
    )
    commands, diffs, label = generate_plan(settings, goal, snapshot)
    assert label.startswith("deterministic(fallback=INVALID_PROPOSAL)")

    week_loads: dict[date, int] = {}
    for diff in diffs:
        if diff["entityType"] != "TASK":
            continue
        after = diff["after"]
        if after["status"] == "COMPLETED" or not after["dueDate"]:
            continue
        due = date.fromisoformat(after["dueDate"])
        week = due - timedelta(days=due.weekday())
        week_loads[week] = week_loads.get(week, 0) + int(after["plannedMinutes"] or 0)
    assert week_loads
    assert all(load <= capacity for load in week_loads.values()), week_loads
