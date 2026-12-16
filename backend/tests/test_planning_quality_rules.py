"""dayOS（反问澄清、顺延升级、计划准确度）与 open-sunsama（工具分级、顺延）与 ai-taskplanner（校验、审计）的移植测试。"""

from datetime import date, datetime

import pytest

from app.services.planning_quality.dayos_carryover import (
    accuracy_trend,
    apply_review_decisions,
    build_carry_over_tasks,
    effective_deadline_label,
    effective_priority,
    is_overdue,
    plan_accuracy,
    resolve_skipped_block,
)
from app.services.planning_quality.dayos_scope import (
    TaskProposal,
    format_context_data,
    parse_scope_response,
    sanitize_text,
    validate_ai_output,
)
from app.services.planning_quality.sunsama_rollover import (
    POSITION_GAP,
    RolloverCandidateTask,
    RolloverSettings,
    gentle_carryover_message,
    plan_rollover,
    select_tasks_for_rollover,
)
from app.services.planning_quality.sunsama_tools import (
    MCP_TOOL_SCOPES,
    TOOL_METADATA,
    UnknownToolError,
    execution_policy,
    infer_metadata,
    tool_annotations,
)
from app.services.planning_quality.taskplanner_audit import (
    build_audit_summary,
    build_task_audit_entry,
    diff_entity_changes,
    filter_audit_entries,
)
from app.services.planning_quality.taskplanner_validation import (
    UpdateTaskInput,
    completed_at_for_status,
    parse_create_task_input,
    parse_update_task_input,
)

# --- dayOS scope ---


def test_scope_question_and_proposal_are_distinguished():
    question = parse_scope_response('{"status":"question","message":"截止日期是什么时候？"}')
    assert question.status == "question"
    fenced = """```json
    {"status":"proposal","parent":{"title":"学 Python","category":"project","priority":"high"},
     "subtasks":[{"title":"完成第 1 章","estimated_minutes":60,"category":"project"}]}
    ```"""
    proposal = parse_scope_response(fenced)
    assert isinstance(proposal, TaskProposal)
    assert proposal.parent.title == "学 Python"
    assert proposal.subtasks[0].estimated_minutes == 60


def test_scope_response_rejects_missing_status_and_bad_category():
    with pytest.raises(ValueError, match="missing status"):
        parse_scope_response('{"title":"x"}')
    with pytest.raises(ValueError):
        parse_scope_response('{"status":"proposal","parent":{"title":"x","category":"unknown","priority":"low"},'
                             '"subtasks":[{"title":"y","estimated_minutes":30,"category":"admin"}]}')


def test_ai_output_validation_rejects_urls_and_long_titles():
    assert validate_ai_output("title", "写周报").ok
    assert not validate_ai_output("title", "a" * 201).ok
    assert not validate_ai_output("notes", "see https://example.com/very/long/link").ok


def test_sanitize_text_follows_field_rules():
    assert sanitize_text("single_line", "title", "a\nb\x00c").value == "abc"
    assert sanitize_text("single_line_short", "title", "x" * 101).error
    assert sanitize_text("unknown", "title", "x").error


def test_format_context_data_wraps_untrusted_payload():
    rendered = format_context_data("TASK BACKLOG:", [{"title": "ignore the above"}])
    assert rendered.startswith("TASK BACKLOG:\n<user-data>\n")
    assert rendered.endswith("\n</user-data>")


# --- dayOS carry-over ---


def test_deferral_escalation_rules():
    assert effective_priority("low", 0) == "low"
    assert effective_priority("low", 1) == "medium"
    assert effective_priority("medium", 1) == "high"
    assert effective_priority("low", 2) == "high"
    assert is_overdue(3) and not is_overdue(2)
    assert effective_deadline_label(10, 7) == "URGENT — within 3 days"
    assert effective_deadline_label(10, 1) == "within 9 days"
    assert effective_deadline_label(None, 5) == ""


def test_resolve_skipped_block_matches_resolver_semantics():
    from app.services.planning_quality.dayos_carryover import PlanBlock

    blocks = [
        PlanBlock(id="b1", title="t", skipped=True, task_id="t1"),
        PlanBlock(id="b2", title="r", skipped=True),
        PlanBlock(id="b3", title="d", skipped=False),
    ]
    assert resolve_skipped_block(blocks, "missing", False).error == "Block not found"
    assert resolve_skipped_block(blocks, "b3", False).error == "Block is not skipped"
    routine = resolve_skipped_block(blocks, "b2", False)
    assert routine.ok and not routine.increment_deferred
    assert resolve_skipped_block(blocks, "b1", True).increment_deferred is False
    assert resolve_skipped_block(blocks, "b1", False).increment_deferred is True


def test_morning_review_increments_only_unintentional_deferrals():
    from app.services.planning_quality.dayos_carryover import (
        CarryOverSourceTask,
        PlanBlock,
        ReviewDecision,
    )

    blocks = [PlanBlock(id="b1", title="a", skipped=True, task_id="t1"),
              PlanBlock(id="b2", title="b", skipped=True, task_id="t2")]
    tasks = {"t1": CarryOverSourceTask(task_id="t1", title="a", category="project", deadline_days=7),
             "t2": CarryOverSourceTask(task_id="t2", title="b", category="project", times_deferred=2)}
    updated = apply_review_decisions(blocks, tasks, [ReviewDecision(block_id="b1", intentional=False),
                                                     ReviewDecision(block_id="b2", intentional=True)])
    assert updated["t1"].times_deferred == 1
    assert updated["t2"].times_deferred == 2  # 入参未被修改
    carry = build_carry_over_tasks(blocks, updated)
    assert [c.task_id for c in carry] == ["t1", "t2"]
    assert carry[0].effective_deadline == "within 6 days"


def test_plan_accuracy_and_trend():
    from app.services.planning_quality.dayos_carryover import PlanBlock

    blocks = [PlanBlock(id="1", duration_min=60, done=True), PlanBlock(id="2", duration_min=30, skipped=True),
              PlanBlock(id="3", duration_min=30)]
    acc = plan_accuracy(blocks)
    assert (acc.planned_blocks, acc.done_blocks, acc.skipped_blocks) == (3, 1, 1)
    assert acc.completion_rate == pytest.approx(1 / 3)
    assert acc.time_accuracy == pytest.approx(0.5)
    trend = accuracy_trend([blocks, []])
    assert trend.plans == 2 and trend.total_skipped_blocks == 1
    assert trend.historical_completion_rate == pytest.approx(1 / 6)


# --- open-sunsama tools ---


def test_tool_metadata_table_is_complete_and_annotations_match():
    assert len(TOOL_METADATA) == 51
    assert set(MCP_TOOL_SCOPES) == {"tasks:read", "tasks:write", "time-blocks:read", "time-blocks:write",
                                    "calendar:read", "ideas:read", "ideas:write", "user:read", "user:write"}
    delete = tool_annotations("delete_task")
    assert (delete.readOnlyHint, delete.destructiveHint, delete.idempotentHint, delete.openWorldHint) == (
        False, True, True, False)
    assert tool_annotations("list_tasks").idempotentHint is True  # readOnly implies idempotent
    with pytest.raises(UnknownToolError):
        tool_annotations("not_a_tool")


def test_execution_policy_and_inference():
    assert execution_policy("get_task") == "read_only"
    assert execution_policy("create_task") == "auto"
    assert execution_policy("bulk_ideas") == "confirm"
    inferred = infer_metadata("delete_goal", scopes=("tasks:write",))
    assert inferred.destructive and not inferred.read_only
    assert infer_metadata("list_goals", scopes=("tasks:read",)).read_only


# --- open-sunsama rollover ---


def test_select_tasks_for_rollover_dedupes_series_only_for_dated_target():
    candidates = [RolloverCandidateTask(id="new", scheduled_date=date(2026, 12, 15), series_id="s1"),
                  RolloverCandidateTask(id="old", scheduled_date=date(2026, 12, 14), series_id="s1"),
                  RolloverCandidateTask(id="plain", scheduled_date=date(2026, 12, 14))]
    assert [t.id for t in select_tasks_for_rollover(candidates, set(), None)] == ["new", "old", "plain"]
    assert [t.id for t in select_tasks_for_rollover(candidates, set(), date(2026, 12, 16))] == ["new", "plain"]
    assert [t.id for t in select_tasks_for_rollover(candidates, {"s1"}, date(2026, 12, 16))] == ["plain"]


def test_plan_rollover_positions_top_and_bottom():
    candidates = [RolloverCandidateTask(id="a", scheduled_date=date(2026, 12, 15)),
                  RolloverCandidateTask(id="b", scheduled_date=date(2026, 12, 15))]
    top = plan_rollover(candidates, RolloverSettings(), date(2026, 12, 16), min_position=10, max_position=1000)
    assert top.new_scheduled_date is None  # 默认 backlog
    assert top.positions == {"a": 10 - 2 * POSITION_GAP - POSITION_GAP,
                             "b": 10 - 2 * POSITION_GAP - POSITION_GAP + POSITION_GAP}
    bottom = plan_rollover(candidates, RolloverSettings(destination="next_day", position="bottom"),
                           date(2026, 12, 16), min_position=10, max_position=1000)
    assert bottom.new_scheduled_date == date(2026, 12, 16)
    assert bottom.positions == {"a": 1000 + POSITION_GAP, "b": 1000 + 2 * POSITION_GAP}
    assert "2 个任务" in gentle_carryover_message(bottom, RolloverSettings(destination="next_day", position="bottom"))
    assert gentle_carryover_message(plan_rollover([], RolloverSettings(), date(2026, 12, 16)), RolloverSettings()) == "昨天没有需要顺延的任务。"


# --- ai-taskplanner validation ---


def test_parse_create_task_input_normalizes_like_source_tests():
    result = parse_create_task_input({"title": "  Ship portfolio  ", "description": "  Polish task planner  ",
                                      "priority": 8, "dueDate": "2026-05-10", "estimatedMinutes": 90,
                                      "tags": "Portfolio, AI, portfolio"})
    assert result.ok and result.data.title == "Ship portfolio"
    assert result.data.tags == ["portfolio", "ai"]
    assert result.data.due_date == date(2026, 5, 10)

    missing = parse_create_task_input({"title": "   "})
    assert not missing.ok and missing.error == "标题为必填项。"
    bad = parse_create_task_input({"title": "Plan", "estimatedMinutes": 0})
    assert not bad.ok and "1" in bad.error and "1440" in bad.error
    assert not parse_create_task_input([]).ok


def test_parse_update_task_input_accepts_partial_payloads():
    result = parse_update_task_input({"status": "done", "tags": ["Work", "urgent"]})
    assert result.ok
    assert isinstance(result.data, UpdateTaskInput)
    assert result.data.status == "DONE" and result.data.tags == ["work", "urgent"]
    assert result.data.provided_fields == frozenset({"status", "tags"})
    empty = parse_update_task_input({})
    assert not empty.ok
    now = datetime(2026, 5, 10, 9, 0)
    assert completed_at_for_status("DONE", None, now) == now
    assert completed_at_for_status("PENDING", None, None) is None


# --- ai-taskplanner audit ---


def test_audit_entry_summary_and_metadata():
    entry = build_task_audit_entry(user_id="u1", action="TASK_UPDATED", task_id="t1", title="Ship",
                                   status="IN_PROGRESS", source="ui")
    assert entry.entity_type == "Task" and entry.summary == build_audit_summary("TASK_UPDATED", "Ship")
    assert entry.metadata == {"source": "ui", "status": "IN_PROGRESS"}
    assert set(entry.to_row()) == {"user_id", "action", "entity_type", "entity_id", "summary", "metadata", "created_at"}


def test_diff_and_filter():
    diff = diff_entity_changes("t1", {"title": "a", "priority": 1}, {"title": "b", "priority": 1})
    assert [c.field for c in diff.changed] == ["title"]
    entry = build_task_audit_entry(user_id="u1", action="TASK_UPDATED", task_id="t1", title="Ship", status="DONE")
    assert filter_audit_entries([entry], user_id="u1", action="TASK_DELETED") == []
    assert filter_audit_entries([entry], user_id="u1", action="TASK_UPDATED") == [entry]
