"""Chat agent tests with deterministic, network-free models."""
from types import SimpleNamespace

import pytest
from pydantic_ai import ModelResponse, TextPart, ToolCallPart
from pydantic_ai.models.function import FunctionModel

from app.services.chat import SIMULATED_NOTE, agent, reply
from app.services.providers import ProviderError


@pytest.fixture
def settings():
    return SimpleNamespace(model_provider="openai", model_base_url="https://example.test/v1",
                           model_name="example", model_api_key="secret", model_timeout_seconds=10)


def test_tool_uses_authorized_snapshot(settings):
    seen = []
    def model(messages, info):
        seen.append(messages)
        if len(seen) == 1:
            assert {tool.name for tool in info.function_tools} == {"get_current_plan", "get_recent_execution_logs", "get_goal_observations", "get_goals_overview", "prepare_plan_review", "prepare_task_status", "prepare_execution_log", "prepare_goal_edit", "prepare_task_edit", "prepare_reminder_window", "prepare_goal_creation", "prepare_goal_handoff"}
            return ModelResponse(parts=[ToolCallPart("get_current_plan", {})])
        assert "练习" in str(messages[-1].parts[0].content)
        assert "秘密日志" not in str(messages[-1].parts[0].content)
        return ModelResponse(parts=[TextPart("先完成任务。")])
    context = {"goal": {"goalId": "g1", "title": "学习"}, "plan": {"tasks": [{"title": "练习"}]},
               "recentExecutionLogs": [{"content": "秘密日志"}]}
    history = [{"role": "user", "content": "下一步？"}]
    with agent.override(model=FunctionModel(model)):
        assert reply(settings, context, history) == ("先完成任务。", ["get_current_plan"], None)
    assert history == [{"role": "user", "content": "下一步？"}]


def test_cross_goal_observations_tool_uses_only_supplied_summary(settings):
    calls = []
    def model(messages, info):
        calls.append(1)
        if len(calls) == 1:
            return ModelResponse(parts=[ToolCallPart("get_goal_observations", {})])
        result = str(messages[-1].parts[0].content)
        assert "学习目标" in result and "blockedCount" in result
        assert "未提供的记录" not in result
        return ModelResponse(parts=[TextPart("学习目标有一项受阻。")])
    context = {"goalObservations": {"today": "2026-12-01", "items": [
        {"goalId": "g1", "goalTitle": "学习目标", "blockedCount": 1, "overdueCount": 0}]}}
    with agent.override(model=FunctionModel(model)):
        _, used, action = reply(settings, context, [{"role": "user", "content": "哪些目标受阻？"}])
    assert used == ["get_goal_observations"]
    assert action is None


def test_goals_overview_includes_goals_without_tasks(settings):
    calls = []
    def model(messages, info):
        calls.append(1)
        if len(calls) == 1:
            return ModelResponse(parts=[ToolCallPart("get_goals_overview", {})])
        result = str(messages[-1].parts[0].content)
        assert "新目标" in result and "taskCount" in result
        return ModelResponse(parts=[TextPart("新目标还没有任务。")])
    context = {"goalOverview": {"items": [{"goalId": "g1", "goalTitle": "新目标", "taskCount": 0, "completedCount": 0}]}}
    with agent.override(model=FunctionModel(model)):
        _, used, action = reply(settings, context, [{"role": "user", "content": "我有哪些目标？"}])
    assert used == ["get_goals_overview"]
    assert action is None


@pytest.mark.parametrize('goal_id, expected', [('g1', True), ('other-user', False)])
def test_handoff_only_targets_goals_in_authorized_snapshot(settings, goal_id, expected):
    calls = []
    def model(messages, info):
        calls.append(1)
        if len(calls) == 1:
            return ModelResponse(parts=[ToolCallPart('prepare_goal_handoff', {'goal_id': goal_id, 'intent': '调整学习计划'})])
        return ModelResponse(parts=[TextPart('请检查目标。')])
    context = {'goalOverview': {'items': [{'goalId': 'g1', 'goalTitle': '学习'}]}}
    with agent.override(model=FunctionModel(model)):
        _, _, action = reply(settings, context, [{'role': 'user', 'content': '调整学习计划'}])
    assert action == ({'type': 'goal_handoff', 'goalId': 'g1', 'intent': '调整学习计划'} if expected else None)


def test_handoff_refuses_duplicate_names_and_supplies_overview(settings):
    calls = []
    def model(messages, info):
        calls.append(1)
        if len(calls) == 1:
            return ModelResponse(parts=[ToolCallPart('prepare_goal_handoff', {'goal_id': 'g1', 'intent': '调整计划'})])
        assert '同名目标' in str(messages[-1].parts[0].content)
        return ModelResponse(parts=[TextPart('请在目标列表中选择。')])
    context = {'goalOverview': {'items': [{'goalId': 'g1', 'goalTitle': '学习'}, {'goalId': 'g2', 'goalTitle': ' 学习 '}]}}
    with agent.override(model=FunctionModel(model)):
        _, used, action = reply(settings, context, [{'role': 'user', 'content': '调整学习目标'}])
    assert action == {'type': 'goal_choice', 'goalIds': ['g1', 'g2'], 'intent': '调整计划'}
    assert 'get_goals_overview' in used


def test_tool_calls_are_bounded(settings):
    def model(messages, info):
        return ModelResponse(parts=[ToolCallPart("get_current_plan", {})])
    with agent.override(model=FunctionModel(model)), pytest.raises(ProviderError, match="超过限制"):
        reply(settings, {}, [{"role": "user", "content": "你好"}])


def test_local_date_and_timezone_reach_model(settings):
    def model(messages, info):
        prompt = str(messages[-1].parts[-1].content)
        assert '"today": "2026-11-30"' in prompt
        assert '"timezone": "America/Los_Angeles"' in prompt
        assert "明天" in prompt
        return ModelResponse(parts=[TextPart("明天是 2026-12-01。")])
    with agent.override(model=FunctionModel(model)):
        output, _, _ = reply(settings, {"today": "2026-11-30", "timezone": "America/Los_Angeles"},
                             [{"role": "user", "content": "明天是哪天？"}])
    assert "2026-12-01" in output


@pytest.mark.parametrize("before,days,expected", [(None, 7, True), (7, None, True), (7, 7, False)])
def test_reminder_window_produces_only_valid_draft(settings, before, days, expected):
    calls = []
    def model(messages, info):
        calls.append(1)
        if len(calls) == 1:
            return ModelResponse(parts=[ToolCallPart("prepare_reminder_window", {"days": days})])
        return ModelResponse(parts=[TextPart("请检查设置。")])
    context = {"assistantPreferences": {"dueSoonDays": before, "defaultDueSoonDays": 3}}
    with agent.override(model=FunctionModel(model)):
        _, _, action = reply(settings, context, [{"role": "user", "content": "调整提醒"}])
    assert action == ({"type": "reminder_window", "before": before, "after": days, "defaultDays": 3} if expected else None)
    assert context["assistantPreferences"]["dueSoonDays"] == before


def test_new_goal_creation_produces_reviewable_draft_without_write(settings):
    calls = []
    def model(messages, info):
        calls.append(1)
        if len(calls) == 1:
            return ModelResponse(parts=[ToolCallPart("prepare_goal_creation", {"draft": {"title": "学习绘画",
                "weeklyAvailableMinutes": 120}, "intent": "新建学习绘画目标，每周投入两小时"})])
        assert "尚未创建" in str(messages[-1].parts[0].content)
        return ModelResponse(parts=[TextPart("请检查新目标草稿。")])
    context = {"goal": {"goalId": "g1", "title": "学习 Python"}, "plan": {"revision": 1}}
    with agent.override(model=FunctionModel(model)):
        _, used, action = reply(settings, context, [{"role": "user", "content": "新建学习绘画目标，每周两小时"}])
    assert "prepare_goal_creation" in used
    assert action is not None and action["type"] == "goal_creation"
    assert action["draft"]["title"] == "学习绘画" and action["draft"]["weeklyAvailableMinutes"] == 120
    assert action["draft"]["dueDate"] is None
    assert context["goal"]["title"] == "学习 Python"


def test_general_chat_cannot_prepare_goal_specific_plan(settings):
    calls = []
    def model(messages, info):
        calls.append(1)
        if len(calls) == 1:
            return ModelResponse(parts=[ToolCallPart('prepare_plan_review', {'intent': '调整计划'})])
        assert '先选择' in str(messages[-1].parts[0].content)
        return ModelResponse(parts=[TextPart('请先选择目标。')])
    with agent.override(model=FunctionModel(model)):
        _, used, action = reply(settings, {'goal': {}, 'plan': {}}, [{'role': 'user', 'content': '调整计划'}])
    assert action is None
    assert 'prepare_plan_review' not in used


def test_general_chat_does_not_report_an_empty_current_plan(settings):
    calls = []
    def model(messages, info):
        calls.append(1)
        if len(calls) == 1:
            return ModelResponse(parts=[ToolCallPart('get_current_plan', {})])
        assert 'no_goal_selected' in str(messages[-1].parts[0].content)
        return ModelResponse(parts=[TextPart('请先选择目标。')])
    with agent.override(model=FunctionModel(model)):
        _, _, action = reply(settings, {'goal': {}, 'plan': {}}, [{'role': 'user', 'content': '查看计划'}])
    assert action is None


def test_planning_action_is_only_a_review_entry(settings):
    calls = []
    def model(messages, info):
        calls.append(messages)
        if len(calls) == 1:
            return ModelResponse(parts=[ToolCallPart("prepare_plan_review", {"intent": "下周减少任务"})])
        assert "自行确认" in str(messages[-1].parts[0].content)
        return ModelResponse(parts=[TextPart("可以先审阅方案。")])
    context = {"goal": {"goalId": "g1"}, "plan": {"tasks": [{"title": "原有任务"}]}}
    with agent.override(model=FunctionModel(model)):
        assert reply(settings, context, [{"role": "user", "content": "帮我调整计划"}]) == (
            "可以先审阅方案。", ["prepare_plan_review"], {"type": "plan_review", "intent": "下周减少任务"})
    assert context["plan"]["tasks"] == [{"title": "原有任务"}]


def test_task_status_draft_does_not_write_and_carries_source_version(settings):
    count = []
    def model(messages, info):
        count.append(1)
        if len(count) == 1:
            return ModelResponse(parts=[ToolCallPart("prepare_task_status", {"task_id": "t1", "status": "IN_PROGRESS"})])
        return ModelResponse(parts=[TextPart("请确认状态变更。")])
    context = {"plan": {"revision": 7, "tasks": [{"taskId": "t1", "title": "练习", "status": "TODO"}]}}
    with agent.override(model=FunctionModel(model)):
        text, tools, action = reply(settings, context, [{"role": "user", "content": "开始练习"}])
    assert "确认" in text and "prepare_task_status" in tools
    assert action == {"type": "task_status", "taskId": "t1", "title": "练习", "before": "TODO",
                      "after": "IN_PROGRESS", "sourceVersion": "sv-7"}
    assert context["plan"]["tasks"][0]["status"] == "TODO"


def test_task_status_draft_rejects_unknown_task(settings):
    count = []
    def model(messages, info):
        count.append(1)
        if len(count) == 1:
            return ModelResponse(parts=[ToolCallPart("prepare_task_status", {"task_id": "other", "status": "IN_PROGRESS"})])
        assert "未找到" in str(messages[-1].parts[0].content)
        return ModelResponse(parts=[TextPart("找不到该任务。")])
    with agent.override(model=FunctionModel(model)):
        _, _, action = reply(settings, {"plan": {"revision": 1, "tasks": []}}, [{"role": "user", "content": "开始"}])
    assert action is None


def test_task_edit_draft_validates_target_and_preserves_snapshot(settings):
    calls = []
    def model(messages, info):
        calls.append(1)
        if len(calls) == 1:
            return ModelResponse(parts=[ToolCallPart("prepare_task_edit", {"task_id": "t1", "field_name": "plannedMinutes", "value": "90"})])
        return ModelResponse(parts=[TextPart("请确认任务修改。")])
    context = {"plan": {"revision": 7, "tasks": [{"taskId": "t1", "title": "练习", "plannedMinutes": 30}]}}
    with agent.override(model=FunctionModel(model)):
        _, _, action = reply(settings, context, [{"role": "user", "content": "把练习预计时长改成90分钟"}])
    assert action == {"type": "task_edit", "taskId": "t1", "title": "练习", "field": "plannedMinutes",
                      "before": 30, "after": 90, "sourceVersion": "sv-7"}
    assert context["plan"]["tasks"][0]["plannedMinutes"] == 30


def test_invalid_status_transition_explains_available_steps(settings):
    calls = []
    def model(messages, info):
        calls.append(1)
        if len(calls) == 1:
            return ModelResponse(parts=[ToolCallPart("prepare_task_status", {"task_id": "t1", "status": "COMPLETED"})])
        result = str(messages[-1].parts[0].content)
        assert "不能直接变为已完成" in result
        assert "进行中" in result
        return ModelResponse(parts=[TextPart("可以先将任务改为进行中。")])
    context = {"plan": {"revision": 1, "tasks": [{"taskId": "t1", "title": "练习", "status": "TODO"}]}}
    with agent.override(model=FunctionModel(model)):
        _, _, action = reply(settings, context, [{"role": "user", "content": "完成练习"}])
    assert action is None
    assert context["plan"]["tasks"][0]["status"] == "TODO"


def test_task_edit_rejects_invalid_date(settings):
    calls = []
    def model(messages, info):
        calls.append(1)
        if len(calls) == 1:
            return ModelResponse(parts=[ToolCallPart("prepare_task_edit", {"task_id": "t1", "field_name": "dueDate", "value": "2026-02-30"})])
        return ModelResponse(parts=[TextPart("请提供有效日期。")])
    with agent.override(model=FunctionModel(model)):
        _, _, action = reply(settings, {"plan": {"revision": 1, "tasks": [{"taskId": "t1", "title": "练习"}]}}, [{"role": "user", "content": "改日期"}])
    assert action is None


def test_task_edit_normalizes_priority(settings):
    calls = []
    def model(messages, info):
        calls.append(1)
        if len(calls) == 1:
            return ModelResponse(parts=[ToolCallPart("prepare_task_edit", {"task_id": "t1", "field_name": "priority", "value": "HIGH"})])
        return ModelResponse(parts=[TextPart("请确认。")])
    context = {"plan": {"revision": 1, "tasks": [{"taskId": "t1", "title": "练习", "priority": "NORMAL"}]}}
    with agent.override(model=FunctionModel(model)):
        _, _, action = reply(settings, context, [{"role": "user", "content": "将练习优先级改为高"}])
    assert action is not None and action["after"] == "高"


def test_task_priority_equivalent_values_do_not_create_a_draft(settings):
    calls = []
    def model(messages, info):
        calls.append(1)
        if len(calls) == 1:
            return ModelResponse(parts=[ToolCallPart("prepare_task_edit", {"task_id": "t1", "field_name": "priority", "value": "高"})])
        assert "当前值相同" in str(messages[-1].parts[0].content)
        return ModelResponse(parts=[TextPart("已经是高优先级。")])
    context = {"plan": {"revision": 1, "tasks": [{"taskId": "t1", "title": "练习", "priority": "HIGH"}]}}
    with agent.override(model=FunctionModel(model)):
        _, _, action = reply(settings, context, [{"role": "user", "content": "优先级改高"}])
    assert action is None


def test_task_edit_rejects_task_outside_snapshot(settings):
    calls = []
    def model(messages, info):
        calls.append(1)
        if len(calls) == 1:
            return ModelResponse(parts=[ToolCallPart("prepare_task_edit", {"task_id": "other", "field_name": "title", "value": "新名称"})])
        return ModelResponse(parts=[TextPart("找不到该任务。")])
    with agent.override(model=FunctionModel(model)):
        _, _, action = reply(settings, {"plan": {"revision": 1, "tasks": []}}, [{"role": "user", "content": "改名称"}])
    assert action is None


def test_execution_log_draft_is_read_only_and_scoped(settings):
    count = []
    def model(messages, info):
        count.append(1)
        if len(count) == 1:
            return ModelResponse(parts=[ToolCallPart("prepare_execution_log", {
                "task_id": "t1", "actual_minutes": 30, "content": "阅读第一章", "blocked_reason": None})])
        return ModelResponse(parts=[TextPart("请确认记录。")])
    context = {"plan": {"revision": 7, "tasks": [{"taskId": "t1", "title": "阅读", "status": "TODO"}]}}
    with agent.override(model=FunctionModel(model)):
        _, tools, action = reply(settings, context, [{"role": "user", "content": "阅读第一章用了30分钟"}])
    assert "prepare_execution_log" in tools
    assert action == {"type": "execution_log", "taskId": "t1", "title": "阅读", "actualMinutes": 30,
                      "content": "阅读第一章", "blockedReason": None}
    assert context["plan"]["tasks"][0]["status"] == "TODO"


def test_goal_edit_draft_preserves_original(settings):
    calls = []
    def model(messages, info):
        calls.append(1)
        if len(calls) == 1:
            return ModelResponse(parts=[ToolCallPart("prepare_goal_edit", {"goal_id": "g1", "field_name": "weeklyAvailableMinutes", "value": "120"})])
        return ModelResponse(parts=[TextPart("请确认目标修改。")])
    context = {"goal": {"goalId": "g1", "weeklyAvailableMinutes": 300}, "plan": {"revision": 7}}
    with agent.override(model=FunctionModel(model)):
        _, _, action = reply(settings, context, [{"role": "user", "content": "每周时间改为两小时"}])
    assert action == {"type": "goal_edit", "goalId": "g1", "field": "weeklyAvailableMinutes", "before": 300,
                      "after": 120, "sourceVersion": "sv-7"}
    assert context["goal"]["weeklyAvailableMinutes"] == 300


def test_goal_edit_rejects_another_goal(settings):
    calls = []
    def model(messages, info):
        calls.append(1)
        if len(calls) == 1:
            return ModelResponse(parts=[ToolCallPart("prepare_goal_edit", {"goal_id": "g2", "field_name": "title", "value": "新名称"})])
        assert "切换到该目标" in str(messages[-1].parts[0].content)
        return ModelResponse(parts=[TextPart("请先切换目标。")])
    with agent.override(model=FunctionModel(model)):
        _, _, action = reply(settings, {"goal": {"goalId": "g1", "title": "学习"}, "plan": {"revision": 1}},
                             [{"role": "user", "content": "把另一个目标改名"}])
    assert action is None


def test_goal_edit_rejects_invalid_date(settings):
    calls = []
    def model(messages, info):
        calls.append(1)
        if len(calls) == 1:
            return ModelResponse(parts=[ToolCallPart("prepare_goal_edit", {"goal_id": "g1", "field_name": "dueDate", "value": "2026-02-30"})])
        return ModelResponse(parts=[TextPart("请提供有效日期。")])
    with agent.override(model=FunctionModel(model)):
        _, _, action = reply(settings, {"goal": {"goalId": "g1"}, "plan": {"revision": 1}}, [{"role": "user", "content": "修改日期"}])
    assert action is None


@pytest.mark.parametrize("field,value,before,after", [
    ("description", "新的目标说明", "旧说明", "新的目标说明"),
    ("category", "工作", "学习", "工作"),
    ("priority", "HIGH", "NORMAL", "高"),
    ("priority", "NORMAL", "中", None),
    ("category", "x" * 101, "学习", None),
])
def test_additional_goal_fields_prepare_valid_drafts(settings, field, value, before, after):
    calls = []
    def model(messages, info):
        calls.append(1)
        if len(calls) == 1:
            return ModelResponse(parts=[ToolCallPart("prepare_goal_edit", {"goal_id": "g1", "field_name": field, "value": value})])
        return ModelResponse(parts=[TextPart("已检查。")])
    context = {"goal": {"goalId": "g1", field: before}, "plan": {"revision": 7}}
    with agent.override(model=FunctionModel(model)):
        _, _, action = reply(settings, context, [{"role": "user", "content": "修改目标"}])
    if after is None:
        assert action is None
    else:
        assert action == {"type": "goal_edit", "goalId": "g1", "field": field,
                          "before": before, "after": after, "sourceVersion": "sv-7"}
    assert context["goal"][field] == before


@pytest.mark.parametrize("field,before,allowed", [
    ("description", "说明", True), ("category", "学习", True), ("dueDate", "2026-12-31", True),
    ("weeklyAvailableMinutes", 120, True), ("completionCriteria", "完成", True),
    ("title", "目标", False), ("priority", "高", False), ("description", None, False),
])
def test_goal_field_clear_requires_nullable_field_and_existing_value(settings, field, before, allowed):
    calls = []
    def model(messages, info):
        calls.append(1)
        if len(calls) == 1:
            return ModelResponse(parts=[ToolCallPart("prepare_goal_edit", {"goal_id": "g1", "field_name": field, "value": None})])
        return ModelResponse(parts=[TextPart("请确认。")])
    context = {"goal": {"goalId": "g1", field: before}, "plan": {"revision": 3}}
    with agent.override(model=FunctionModel(model)):
        _, _, action = reply(settings, context, [{"role": "user", "content": "清除这个字段"}])
    if allowed:
        assert action == {"type": "goal_edit", "goalId": "g1", "field": field, "before": before,
                          "after": None, "sourceVersion": "sv-3"}
    else:
        assert action is None


def test_missing_provider_and_history(settings):
    with pytest.raises(ProviderError):
        reply(settings, {}, [{"role": "assistant", "content": "你好"}])
    settings.model_api_key = ""
    with pytest.raises(ProviderError, match="模型配置"):
        reply(settings, {}, [{"role": "user", "content": "你好"}])


def test_unconfigured_provider_uses_scripted_model_and_labels_output(settings):
    settings.model_provider = "mock"
    output, used, action = reply(settings, {}, [{"role": "user", "content": "你好"}])
    assert output.strip() and "【模拟回复" not in output and "模拟" not in output
    assert used == [] and action is None
    with pytest.raises(ProviderError):
        reply(settings, {}, [{"role": "assistant", "content": "你好"}])


PLAN = {"goal": {"goalId": "g1", "title": "学习", "weeklyAvailableMinutes": 300}, "plan": {"revision": 7, "tasks": [
    {"taskId": "t1", "title": "练习", "status": "TODO", "plannedMinutes": 30, "priority": "NORMAL"}]}}


def test_scripted_task_status_prepares_card_without_writing(settings):
    settings.model_provider = "mock"
    text, used, action = reply(settings, PLAN, [{"role": "user", "content": "开始练习"}])
    assert text.startswith(SIMULATED_NOTE) and "确认卡片" in text
    assert used == ["get_current_plan", "prepare_task_status"]
    assert action == {"type": "task_status", "taskId": "t1", "title": "练习", "before": "TODO",
                      "after": "IN_PROGRESS", "sourceVersion": "sv-7"}
    assert PLAN["plan"]["tasks"][0]["status"] == "TODO"


def test_scripted_model_keeps_tool_validation(settings):
    settings.model_provider = "mock"
    text, used, action = reply(settings, PLAN, [{"role": "user", "content": "完成练习"}])
    assert action is None and used == ["get_current_plan"]
    assert "无法准备" in text and "进行中" in text


def test_scripted_execution_log_and_task_edit_use_real_task_ids(settings):
    settings.model_provider = "mock"
    _, used, action = reply(settings, PLAN, [{"role": "user", "content": "练习记录 1 小时"}])
    assert action == {"type": "execution_log", "taskId": "t1", "title": "练习", "actualMinutes": 60,
                      "content": "练习记录 1 小时", "blockedReason": None}
    _, used, action = reply(settings, PLAN, [{"role": "user", "content": "把练习的期限改为 2026-12-31"}])
    assert action == {"type": "task_edit", "taskId": "t1", "title": "练习", "field": "dueDate",
                      "before": None, "after": "2026-12-31", "sourceVersion": "sv-7"}


def test_scripted_goal_overview_and_plan_review(settings):
    settings.model_provider = "mock"
    context = {**PLAN, "goalOverview": {"items": [{"goalId": "g1", "goalTitle": "学习", "taskCount": 3, "completedCount": 1},
                                               {"goalId": "g2", "goalTitle": "新目标", "taskCount": 0, "completedCount": 0}]}}
    text, used, _ = reply(settings, context, [{"role": "user", "content": "我有哪些目标？"}])
    assert used == ["get_goals_overview"] and "学习：已完成 1/3" in text and "新目标：还没有任务" in text
    _, used, action = reply(settings, context, [{"role": "user", "content": "帮我重新调整计划"}])
    assert used == ["prepare_plan_review"] and action == {"type": "plan_review", "intent": "帮我重新调整计划"}


def test_scripted_goal_creation_and_reminder_window(settings):
    settings.model_provider = "mock"
    _, used, action = reply(settings, {}, [{"role": "user", "content": "新建目标 学习绘画，每周两小时"}])
    assert "prepare_goal_creation" in used
    assert action["type"] == "goal_creation" and action["draft"]["title"] == "学习绘画"
    context = {"assistantPreferences": {"dueSoonDays": 7, "defaultDueSoonDays": 3}}
    _, _, action = reply(settings, context, [{"role": "user", "content": "提醒改为 3 天"}])
    assert action == {"type": "reminder_window", "before": 7, "after": 3, "defaultDays": 3}


def test_scripted_goal_edit_targets_current_goal_only(settings):
    settings.model_provider = "mock"
    _, used, action = reply(settings, PLAN, [{"role": "user", "content": "把目标每周投入改为 120 分钟"}])
    assert used == ["get_current_plan", "prepare_goal_edit"]
    assert action == {"type": "goal_edit", "goalId": "g1", "field": "weeklyAvailableMinutes",
                      "before": 300, "after": 120, "sourceVersion": "sv-7"}
    assert PLAN["goal"]["weeklyAvailableMinutes"] == 300


def test_provider_failure_does_not_expose_details(settings):
    def model(messages, info):
        raise RuntimeError("secret provider detail")
    with agent.override(model=FunctionModel(model)), pytest.raises(ProviderError) as error:
        reply(settings, {}, [{"role": "user", "content": "你好"}])
    assert "secret" not in str(error.value)


def test_goal_creation_carries_advisory_quality_flags(settings):
    settings.model_provider = "mock"
    _, used, action = reply(settings, {}, [{"role": "user", "content": "新建目标 学习绘画"}])
    assert "prepare_goal_creation" in used and action["type"] == "goal_creation"
    quality = action["quality"]
    assert isinstance(quality["score"], (int, float)) and 0 <= quality["score"] <= 100
    assert isinstance(quality["flags"], list) and isinstance(quality["blockingFlags"], list)
    # Advisory only: a draft without a due date still produces a reviewable card.
    assert action["draft"]["title"] == "学习绘画"


def test_goal_creation_quality_reflects_provided_criteria():
    from datetime import date

    from app.services.chat import _draft_quality
    from app.services.goal_draft import GoalDraft

    with_plan = _draft_quality(GoalDraft(title="学习绘画", dueDate=date(2027, 6, 30), completionCriteria="完成 10 幅临摹作品"))
    bare = _draft_quality(GoalDraft(title="学习绘画"))
    assert with_plan["score"] is not None and 0 <= with_plan["score"] <= 100
    assert isinstance(with_plan["flags"], list) and isinstance(with_plan["blockingFlags"], list)
    assert bare["score"] is not None and 0 <= bare["score"] <= 100
    # 给出期限与完成标准后，质量判定不应变差
    assert (bare["score"] or 0) <= (with_plan["score"] or 0)
