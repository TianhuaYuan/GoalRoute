"""Tests for the capacity-aware daily planner copied from Llawlietcyd/Daymark."""

from __future__ import annotations

from datetime import date

from app.services.scheduling.capacity_rules import (
    DEFAULT_CAPACITY_UNITS,
    build_capacity_snapshot,
    estimate_effort_units,
    is_non_negotiable,
    keep_score,
    localize_rule_reasons,
    normalize_capacity_units,
)
from app.services.scheduling.daily_planner import (
    MockDecisionProvider,
    apply_outcome_penalty,
    build_replan_preview,
    generate_daily_plan,
)

TODAY = date(2026, 12, 16)


def _tasks() -> list[dict]:
    return [
        {"id": 1, "title": "提交论文 must", "priority": 5, "category": "core", "effort_units": 2},
        {"id": 2, "title": "读论文", "priority": 1, "effort_units": 1, "deferral_count": 3},
        {"id": 3, "title": "复习考试", "priority": 3, "due_date": "2026-12-17", "effort_units": 2},
        {"id": 4, "title": "运动", "priority": 1, "effort_units": 2, "deferral_count": 2, "completion_count": 1},
        {"id": 5, "title": "整理笔记", "priority": 2, "effort_units": 1},
    ]


def test_capacity_rules_are_deterministic() -> None:
    assert normalize_capacity_units(None) == DEFAULT_CAPACITY_UNITS == 6
    assert normalize_capacity_units(0) == 1
    assert normalize_capacity_units(99) == 24
    assert estimate_effort_units({"title": "x"}) == 1
    assert estimate_effort_units({"title": "x", "priority": 3}) == 3
    assert estimate_effort_units({"title": "deadline tomorrow", "priority": 5}) == 5
    assert estimate_effort_units({"title": "x", "effort_units": 20}) == 8
    assert is_non_negotiable({"title": "x", "category": "core"})
    assert is_non_negotiable({"title": "一定要交", "priority": 0})
    assert not is_non_negotiable({"title": "x", "priority": 4})
    assert keep_score({"title": "due", "priority": 1}, 1, False, TODAY) == 2.0
    assert keep_score({"title": "due", "priority": 1, "due_date": "2026-12-16"}, 1, False, TODAY) == 10.0
    assert keep_score({"title": "due", "priority": 1, "due_date": "2026-12-17"}, 1, False, TODAY) == 7.0
    assert keep_score({"title": "due", "priority": 1, "deferral_count": 4}, 1, False, TODAY) == -2.0
    assert localize_rule_reasons(["Deferred 3 times.", "Low completion rate 33% (1/3).", "Deferred by capacity constraints in the current plan."], "zh") == [
        "已被推迟 3 次。",
        "完成率偏低 33%（1/3）。",
        "这一轮因为容量限制被推后。",
    ]


def test_snapshot_keeps_non_negotiable_tasks_even_when_over_capacity() -> None:
    snapshot = build_capacity_snapshot(_tasks(), capacity_units=4, today=TODAY)
    # Required 2+1+2+2+1 = 8 units against 4; the core task is always selected.
    assert snapshot["required_units"] == 8
    assert snapshot["selected_units"] == 4
    assert snapshot["overload_units"] == 4
    assert snapshot["is_overloaded"] is True
    assert 1 in snapshot["selected_task_ids"] and 3 in snapshot["selected_task_ids"]
    assert set(snapshot["deferred_task_ids"]) == {2, 4, 5}
    assert snapshot["non_negotiable_task_ids"] == [1]
    # Deletion candidates are ranked by number of rule reasons, then keep score.
    assert [c["task_id"] for c in snapshot["deletion_candidates"]] == [2, 4, 5]
    assert snapshot["deletion_candidates"][0]["rule_reasons"] == ["Deferred 3 times.", "Low completion rate 0% (0/3).", "Deferred by capacity constraints in the current plan."]
    # Without overload nothing is deferred and the hard-overload counter is zero.
    relaxed = build_capacity_snapshot(_tasks(), capacity_units=24, today=TODAY)
    assert relaxed["deferred_task_ids"] == [] and relaxed["hard_commitment_overload"] == 0
    assert relaxed["deletion_candidates"][0]["task_id"] == 2


class _GarbageProvider:
    lang = "en"

    def recommend_decisions(self, context: dict) -> dict:
        return {"keep": ["nope", None], "delete": [{"task_id": "x"}, "junk"], "reasoning": "", "confidence": "bad"}

    def generate_deletion_reasoning(self, task: dict, rule_reasons: list[str]) -> str:
        return "unused"


class _GreedyProvider:
    lang = "en"

    def recommend_decisions(self, context: dict) -> dict:
        return {
            "keep": [2, 4, 5],  # ignore the non-negotiable core task and the exam
            "delete": [],
            "reasoning": "keep the easy ones",
            "confidence": 0.9,
        }

    def generate_deletion_reasoning(self, task: dict, rule_reasons: list[str]) -> str:
        return f"greedy: {task['title']}"


def test_daily_plan_falls_back_to_rules_when_provider_is_missing_or_useless() -> None:
    plan = generate_daily_plan(_tasks(), "2026-12-16", capacity_units=4, today=TODAY)
    assert plan["selected_task_ids"] == [1, 3]
    assert plan["deferred_task_ids"] == [2, 4, 5]
    assert plan["capacity_summary"] == {
        "capacity_units": 4,
        "required_units": 8,
        "selected_units": 4,
        "overload_units": 4,
    }
    assert "Plan is overloaded" in plan["reasoning"]
    assert "Remove at least 4 units" in plan["overload_warning"]
    assert [d["id"] for d in plan["deletion_suggestions"]] == [2, 4, 5]
    assert plan["deletion_suggestions"][0]["deletion_reasoning"] == 'Rule signals repeated low commitment for "读论文".'  # mock provider reason wins
    assert {c["category"] for c in plan["classified_tasks"]} == {"core", "deletion_candidate"}  # every deferred task is a deletion candidate here
    assert plan["decision_summary"]["keep_count"] == 2 and plan["decision_summary"]["delete_count"] == 3
    assert plan["coach_notes"][0].startswith("The active backlog exceeds capacity by about 4 unit(s)")

    garbage = generate_daily_plan(_tasks(), "2026-12-16", capacity_units=4, provider=_GarbageProvider(), today=TODAY)
    assert garbage["selected_task_ids"] == plan["selected_task_ids"]
    assert garbage["reasoning"].startswith("Selected 2 task(s), deferred 3.")  # deterministic fallback reasoning


def test_guardrails_repair_a_bad_llm_result() -> None:
    plan = generate_daily_plan(_tasks(), "2026-12-16", capacity_units=4, provider=_GreedyProvider(), today=TODAY)
    # The non-negotiable task is re-added; the lowest-scored removable tasks (2, then 4) are
    # evicted to fit 4 units, and the rule-selected exam task (3) no longer fits to be re-added.
    assert plan["selected_task_ids"] == [1, 5]
    assert plan["deferred_task_ids"] == [2, 3, 4]
    assert plan["reasoning"] == "keep the easy ones"
    assert plan["capacity_summary"]["selected_units"] == 4  # rule-snapshot figure, as in Daymark
    assert plan["overload_warning"] == "Current commitments require 8 units but capacity is 4. Remove at least 4 units."
    assert [d["id"] for d in plan["deletion_suggestions"]] == [2, 4]
    assert plan["deletion_suggestions"][0]["deletion_reasoning"] == "greedy: 读论文"


def test_empty_task_list_and_zh_copy() -> None:
    empty = generate_daily_plan([], "2026-12-16", capacity_units=3)
    assert empty["selected_task_ids"] == [] and empty["capacity_summary"]["capacity_units"] == 3
    assert empty["decision_summary"] == {}

    zh = generate_daily_plan(_tasks(), "2026-12-16", lang="zh", capacity_units=4, today=TODAY)
    assert zh["reasoning"] == "当前容量是 4，需求工作量是 8。计划已超载，需要继续删减承诺。"
    assert zh["selected_tasks"][0]["reason"] == "受硬性规则保护。"
    assert zh["selected_tasks"][1]["reason"] == "符合当前容量。"
    assert zh["overload_warning"] == "当前任务大约需要 8 个单位，但容量只有 4。至少要移出 4 个单位的工作量。"
    assert zh["decision_summary"]["headline"] == "今天只保留 2 项，先释放过载。"
    assert zh["coach_notes"][1] == "被推迟的任务包括：读论文、运动、整理笔记。"

    calm = generate_daily_plan(_tasks()[:2], "2026-12-16", lang="zh", capacity_units=24, today=TODAY)
    assert calm["decision_summary"]["next_step"] == "如果今天再次滑坡，明天应该继续缩小承诺。"
    assert calm["coach_notes"] == ["当前计划已经比较克制，重点是保护执行，而不是继续加任务。"]


def test_next_day_capacity_penalty_and_preview() -> None:
    assert apply_outcome_penalty(6, missed_count=0, deferred_count=1) == 6
    assert apply_outcome_penalty(6, missed_count=1, deferred_count=1) == 5
    assert apply_outcome_penalty(6, missed_count=2, deferred_count=0) == 4
    assert apply_outcome_penalty(6, missed_count=3, deferred_count=2) == 4
    assert apply_outcome_penalty(1, missed_count=2, deferred_count=2) == 1  # floor at MIN

    preview = build_replan_preview(_tasks(), "2026-12-17", base_capacity_units=6, missed_count=2, deferred_count=1, today=TODAY)
    assert preview["base_capacity_units"] == 6
    assert preview["adjusted_capacity_units"] == 4
    assert preview["adaptive_reason"] == "Tomorrow's preview trims capacity to 4 based on today's misses and deferrals."
    assert preview["capacity_summary"]["capacity_units"] == 4
    assert preview["preview_tasks"][0]["status"] == "planned"
    assert preview["preview_tasks"][0]["task"]["id"] == 1

    stable = build_replan_preview(_tasks(), "2026-12-17", lang="zh", base_capacity_units=6, missed_count=0, deferred_count=0, today=TODAY)
    assert stable["adaptive_reason"] == "根据今天的结果，明天先保持 6 的容量。"
    floored = build_replan_preview(_tasks(), "2026-12-17", base_capacity_units=1, missed_count=3, deferred_count=3, today=TODAY)
    assert floored["adaptive_reason"].endswith("keeps capacity at 1 because today's load still looks stable.")


def test_mock_provider_shapes() -> None:
    mock = MockDecisionProvider(lang="zh")
    result = mock.recommend_decisions(
        {
            "tasks": _tasks(),
            "rule_snapshot": build_capacity_snapshot(_tasks(), 4, today=TODAY),
        }
    )
    assert result["keep"] == [1, 3] and result["confidence"] == 0.65
    assert result["delete"][0]["reason"] == '规则层判断"读论文"重复表现出低承诺信号。'
    assert mock.generate_deletion_reasoning({"title": "运动"}, ["Deferred 2 times."]) == '考虑删除"运动"。 原因：已被推迟 2 次。'
    assert mock.generate_deletion_reasoning({"title": "运动"}, []) == '考虑删除"运动"。'
