"""The model returns a constrained draft, never a business write."""
from datetime import date
from types import SimpleNamespace

import pytest
from pydantic_ai import ModelResponse, ToolCallPart
from pydantic_ai.models.function import FunctionModel

from app.services.goal_draft import agent, extract_goal_draft
from app.services.providers import ProviderError


def settings():
    return SimpleNamespace(model_provider="openai", model_base_url="https://example.test/v1",
                           model_name="test", model_api_key="secret", model_timeout_seconds=10)


def test_extracts_optional_fields_without_creating_missing_values():
    def model(messages, info):
        assert "2026-12-02" in str(messages[-1].parts[-1].content)
        return ModelResponse(parts=[ToolCallPart(info.output_tools[0].name, {
            "title": "学习 Python", "category": None, "priority": None, "dueDate": None,
            "weeklyAvailableMinutes": 240, "completionCriteria": None,
        })])
    with agent.override(model=FunctionModel(model)):
        result = extract_goal_draft(settings(), "学习 Python，每周 4 小时", date(2026, 12, 2), "Asia/Shanghai")
    assert result.title == "学习 Python" and result.weeklyAvailableMinutes == 240
    assert result.dueDate is None and result.completionCriteria is None


def test_invalid_model_output_is_rejected_without_exposing_provider_details():
    def model(messages, info):
        return ModelResponse(parts=[ToolCallPart(info.output_tools[0].name, {"title": "目标", "weeklyAvailableMinutes": -1})])
    with agent.override(model=FunctionModel(model)), pytest.raises(ProviderError) as error:
        extract_goal_draft(settings(), "目标", date(2026, 12, 2), "Asia/Shanghai")
    assert "secret" not in str(error.value)


def test_unconfigured_provider_returns_actionable_error():
    config = settings()
    config.model_provider = "mock"
    draft = extract_goal_draft(config, "三个月学完 Python 与 FastAPI 工程实战", date(2026, 12, 2), "Asia/Shanghai")
    assert draft.title and "Python" in draft.title
