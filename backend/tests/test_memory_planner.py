"""Dynamic Planner 反馈调优（mini-aime 复制件）测试。"""

from __future__ import annotations

import json
from datetime import UTC, datetime

from app.services.memory.dynamic_planner import (
    MAX_TOTAL_TASKS,
    ExecutionStep,
    PlannerConfig,
    Task,
    TaskStatus,
    apply_replan,
    apply_task_updates,
    create_progress_bar,
    find_task_depth,
    format_execution_history,
    format_planning_history,
    format_task_tree,
    select_next_task,
)
from app.services.memory.dynamic_planner import DynamicPlanner as Planner

NOW = datetime(2026, 12, 16, tzinfo=UTC)


def _tree() -> list[Task]:
    return [
        Task(
            id="t1",
            description="研究意大利主要城市和景点",
            status=TaskStatus.IN_PROGRESS,
            subtasks=[Task(id="t1a", description="罗马"), Task(id="t1b", description="威尼斯")],
        ),
        Task(id="t2", description="估算三个月旅行预算", status=TaskStatus.PENDING),
    ]


def test_add_modify_remove_updates() -> None:
    original = _tree()
    tasks, notes = apply_task_updates(
        original,
        [
            {"action": "add", "parent_id": "t1", "task": {"id": "t1c", "description": "佛罗伦萨"}},
            {"action": "add", "task": {"id": "t3", "description": "汇总最终报告"}},
            {"action": "modify", "task_id": "t2", "changes": {"description": "估算预算和签证"}},
            {"action": "remove", "task_id": "t1a"},
            {"action": "modify", "task_id": "missing", "changes": {"description": "x"}},
        ],
        now=NOW,
    )
    assert notes == []
    assert [t.id for t in tasks] == ["t1", "t2", "t3"]
    assert [s.id for s in tasks[0].subtasks] == ["t1b", "t1c"]
    assert tasks[1].description == "估算预算和签证" and tasks[1].updated_at == NOW
    # 入参未被修改
    assert [s.id for s in original[0].subtasks] == ["t1a", "t1b"]
    assert original[1].description == "估算三个月旅行预算"


def test_parent_with_incomplete_subtasks_cannot_complete() -> None:
    tasks, notes = apply_task_updates(
        _tree(), [{"action": "modify", "task_id": "t1", "changes": {"status": "completed"}}]
    )
    assert tasks[0].status == TaskStatus.IN_PROGRESS
    assert "未完成子任务" in notes[0]

    tasks, notes = apply_task_updates(
        _tree(),
        [
            {"action": "modify", "task_id": "t1a", "changes": {"status": "completed"}},
            {"action": "modify", "task_id": "t1b", "changes": {"status": "completed"}},
            {"action": "modify", "task_id": "t1", "changes": {"status": "completed"}},
        ],
    )
    assert tasks[0].status == TaskStatus.COMPLETED and notes == []


def test_invalid_status_is_reported_not_raised() -> None:
    tasks, notes = apply_task_updates(
        _tree(), [{"action": "modify", "task_id": "t2", "changes": {"status": "done?"}}]
    )
    assert tasks[1].status == TaskStatus.PENDING and "无效" in notes[0]


def test_depth_limit_moves_deep_child_to_root() -> None:
    tasks, _ = apply_task_updates(
        _tree(),
        [{"action": "add", "parent_id": "t1b", "task": {"id": "deep", "description": "过深"}}],
        PlannerConfig(max_task_depth=2),
    )
    assert [t.id for t in tasks] == ["t1", "t2", "deep"]
    assert find_task_depth(tasks, "deep") == 1 and find_task_depth(tasks, "t1b") == 2
    assert find_task_depth(tasks, "nope") is None


def test_task_count_limits_prioritize_summary_tasks() -> None:
    many = [Task(id=f"n{i}", description=f"任务 {i}") for i in range(MAX_TOTAL_TASKS - 1)]
    updates = [
        {
            "action": "add",
            "task": {
                "id": f"final_report_{i}",
                "description": "生成最终汇总报告并整合所有研究文件" if i < 3 else "短",
            },
        }
        for i in range(6)
    ]
    tasks, notes = apply_task_updates(many, updates)
    assert len(tasks) == MAX_TOTAL_TASKS
    assert len(notes) == 2
    added = [t.id for t in tasks if t.id.startswith("final_report_")]
    assert added == ["final_report_0"]
    assert "超过上限" in notes[0] and "仅保留" in notes[1]


def test_full_tree_rejects_all_additions() -> None:
    many = [Task(id=f"n{i}", description=f"任务 {i}") for i in range(MAX_TOTAL_TASKS)]
    tasks, notes = apply_task_updates(many, [{"action": "add", "task": {"id": "x"}}])
    assert len(tasks) == MAX_TOTAL_TASKS and "拒绝全部新增" in notes[0]


def test_select_next_task_prefers_recommendation() -> None:
    tree = _tree()
    first = select_next_task(tree, None)
    second = select_next_task(tree, {"task_id": "t2"})
    third = select_next_task(tree, {"task_id": "t1"})
    assert first is not None and first.id == "t1a"
    assert second is not None and second.id == "t2"
    assert third is not None and third.id == "t1a"
    assert select_next_task([], {}) is None


def test_replan_subtree_and_global() -> None:
    original = _tree()
    subtree = apply_replan(original, {"target_task_id": "t1", "hint": "只看北部"})
    assert subtree[0].id != "t1" and subtree[0].subtree_revision == 1
    assert "只看北部" in subtree[0].description
    assert original[0].id == "t1"
    missing = apply_replan(_tree(), {"target_task_id": "missing"})
    assert missing[0].id == "t1"
    globe = apply_replan(_tree(), {"scope": "global", "hint": "换个目标"})
    assert len(globe) == 1 and "换个目标" in globe[0].description


def test_planner_tune_records_decision_and_applies_replan_feedback() -> None:
    planner = Planner()
    history = [ExecutionStep(thought="先查城市", action="brave_search", observation="罗马很热")]
    result = planner.tune(
        "规划意大利旅行",
        _tree(),
        history,
        {
            "analysis": "需要补充预算",
            "task_updates": [{"action": "add", "task": {"id": "t3", "description": "查签证"}}],
            "next_action": {"task_id": "t3"},
        },
        now=NOW,
    )
    assert result.next_task is not None and result.next_task.id == "t3"
    assert result.notes == []
    assert result.decision.task_updates_count == 1
    state = planner.get_current_state(result.tasks)
    assert state["task_count"] == 5 and state["pending_tasks"] == 4
    assert state["planning_decisions"] == 1

    feedback = json.dumps({"replan": {"target_task_id": "t1", "hint": "只看北部", "scope": "subtree"}})
    replanned = planner.tune("规划意大利旅行", result.tasks, history, {}, feedback, now=NOW)
    assert replanned.tasks[0].id != "t1"
    assert planner.planning_history[-1].analysis == ""
    assert "决策 1" in format_planning_history(planner.planning_history)


def test_formatters_produce_chinese_context() -> None:
    tree_text = format_task_tree(_tree())
    assert "[~] 研究意大利主要城市和景点 (ID: t1)" in tree_text
    assert "  [ ] 罗马 (ID: t1a)" in tree_text
    assert format_task_tree([]) == "暂无任务 - 需要初始分解"
    assert format_execution_history([]) == "暂无执行历史"
    step_text = format_execution_history([ExecutionStep("t", "a", "罗马很热")])
    assert "观察: 罗马很热" in step_text
    assert format_planning_history([]) == "暂无之前的规划决策"
    assert create_progress_bar(1, 4, length=8) == "██░░░░░░ 25%"
    assert create_progress_bar(0, 0) == "░" * 20
