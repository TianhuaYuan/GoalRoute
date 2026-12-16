"""Tests for the overdue replanning helpers copied from VijayPuttarevaiah/recalibrate."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date

import pytest

from app.services.scheduling.overdue_replan import (
    CHUNK_DAYS,
    ReplanContext,
    build_pause_context,
    build_replan_prompt,
    build_resume_prompt,
    detect_missed_tasks,
    extract_json,
    fallback_explanation,
    iter_chunk_windows,
    parse_llm_json_response,
    resolve_effective_end_date,
    strip_code_fences,
    validate_task_list,
)
from app.services.scheduling.progress_summary import (
    build_progress_summary,
    format_summary_for_llm,
)

TODAY = date(2026, 12, 16)


@dataclass
class Task:
    id: int
    title: str
    due_date: date
    status: str = "pending"


def _tasks() -> list[Task]:
    return [
        Task(1, "写开题报告", date(2026, 11, 30), "completed"),
        Task(2, "读第三章", date(2026, 12, 10), "completed"),
        Task(3, "提交初稿", date(2026, 12, 12)),  # overdue
        Task(4, "回复导师", date(2026, 12, 15)),  # overdue
        Task(5, "修订第二稿", date(2026, 12, 20)),
        Task(6, "答辩准备", date(2026, 12, 28)),
    ]


def test_detect_missed_tasks_only_returns_overdue_pending() -> None:
    missed = detect_missed_tasks(_tasks(), TODAY)
    assert [t.id for t in missed] == [3, 4]
    assert detect_missed_tasks(_tasks(), date(2026, 12, 13)) == [Task(3, "提交初稿", date(2026, 12, 12))]
    assert detect_missed_tasks([Task(3, "x", date(2026, 12, 12), "missed")], TODAY) == []
    assert detect_missed_tasks([{"status": "pending", "due_date": "2026-12-01"}], TODAY) == [
        {"status": "pending", "due_date": "2026-12-01"}
    ]


def test_chunk_windows_follow_the_29_day_loop() -> None:
    assert CHUNK_DAYS == 29
    windows = list(iter_chunk_windows(date(2026, 1, 1), date(2026, 3, 5)))
    assert windows == [
        (date(2026, 1, 1), date(2026, 1, 30)),
        (date(2026, 1, 31), date(2026, 3, 1)),
        (date(2026, 3, 2), date(2026, 3, 5)),
    ]
    assert list(iter_chunk_windows(date(2026, 1, 1), date(2026, 1, 1))) == [(date(2026, 1, 1), date(2026, 1, 1))]
    assert list(iter_chunk_windows(date(2026, 1, 2), date(2026, 1, 1))) == []
    # Every day of the horizon is covered exactly once.
    covered = [d for start, end in windows for d in range((end - start).days + 1)]
    assert len(covered) == (date(2026, 3, 5) - date(2026, 1, 1)).days + 1


def test_progress_summary_counts_and_formats_like_recalibrate() -> None:
    summary = build_progress_summary(_tasks(), TODAY)
    assert summary["stats"] == {
        "total_tasks": 6,
        "completed": 2,
        "missed": 2,
        "remaining_future": 2,
        "completion_rate": 50.0,
    }
    assert summary["missed_tasks"] == [
        {"title": "提交初稿", "due_date": "2026-12-12"},
        {"title": "回复导师", "due_date": "2026-12-15"},
    ]
    assert [t["title"] for t in summary["recent_completed"]] == ["读第三章", "写开题报告"]
    assert summary["upcoming_preview"][0]["title"] == "修订第二稿"
    assert summary["phase_summary"] == {
        "2026-11": {"total": 1, "completed": 1, "missed": 0},
        "2026-12": {"total": 3, "completed": 1, "missed": 2},
    }

    text = format_summary_for_llm(summary, "毕业论文")
    assert text.startswith("=== PROGRESS CONTEXT ===\nGoal: 毕业论文")
    assert "Overall: 2/6 tasks done (50.0% of past tasks completed)" in text
    assert "Missed/overdue: 2 tasks" in text
    assert "Monthly history:\n  2026-11: 1/1 done, 0 missed\n  2026-12: 1/3 done, 2 missed" in text
    assert "Last completed tasks (for continuity):\n  - [2026-12-10] 读第三章" in text
    assert "Missed tasks that need rescheduling:\n  - [2026-12-12] 提交初稿" in text
    # The "... and N more" branch only fires past the display limit.
    many = [Task(i, f"t{i}", date(2026, 12, 1)) for i in range(25)]
    assert "... and 5 more missed tasks" in format_summary_for_llm(build_progress_summary(many, TODAY), "g")


def test_replan_and_resume_prompts_carry_chunk_and_progress_context() -> None:
    summary = build_progress_summary(_tasks(), TODAY)
    context = ReplanContext(
        goal_title="毕业论文",
        category="学业",
        start_date=date(2026, 12, 16),
        end_date=date(2026, 12, 28),
        goal_end_date=date(2026, 12, 28),
        notes=None,
        progress_context=format_summary_for_llm(summary, "毕业论文"),
        research_context="",
    )
    replan = build_replan_prompt(context)
    assert "You are replanning a goal because the user fell behind schedule." in replan
    assert "This chunk: 2026-12-16 → 2026-12-28" in replan
    assert "Notes: None" in replan
    assert "=== PROGRESS CONTEXT ===" in replan
    assert "=== REPLANNING INSTRUCTIONS ===" in replan
    assert '  {"title": "Specific actionable task", "date": "YYYY-MM-DD"}' in replan
    assert replan.endswith("]")

    resume = build_resume_prompt(context)
    assert "paused and is now being resumed" in resume
    assert "=== RESUME INSTRUCTIONS ===" in resume
    assert '  {"title": "Specific actionable task", "date": "YYYY-MM-DD"}' in resume


def test_pause_resume_helpers_and_fallback_explanation() -> None:
    assert resolve_effective_end_date(date(2026, 12, 31), "new_end_date", date(2027, 1, 15)) == date(2027, 1, 15)
    assert resolve_effective_end_date(date(2026, 12, 31), "new_end_date", None) == date(2026, 12, 31)
    assert resolve_effective_end_date(date(2026, 12, 31), None, date(2027, 1, 15)) == date(2026, 12, 31)
    context = build_pause_context(progress_text="PROGRESS", pause_days=10, remaining_days=20)
    assert context == "PROGRESS\n\nThe user paused this goal for 10 days. There are 20 days remaining until the deadline."
    assert fallback_explanation(missed=3, new_task_count=12, remaining_days=30) == (
        "Your plan was adjusted because 3 tasks were overdue. "
        "The remaining 12 tasks have been redistributed across 30 days. "
        "Some tasks were combined to catch up."
    )


def test_llm_json_parsing_helpers() -> None:
    fenced = '```json\n[{"title": "复习", "date": "2026-12-17"}, {"title": "刷题", "date": "2026-12-18"}]\n```'
    assert strip_code_fences(fenced).startswith('[{"title"')
    assert strip_code_fences("plain") == "plain"
    assert extract_json("noise [1, 2] tail") == "[1, 2]"
    assert extract_json("no array") is None
    assert parse_llm_json_response(fenced) == [
        {"title": "复习", "date": "2026-12-17"},
        {"title": "刷题", "date": "2026-12-18"},
    ]
    with pytest.raises(ValueError, match="No JSON array found"):
        parse_llm_json_response("nothing here")
    with pytest.raises(ValueError, match="LLM did not return a list"):
        validate_task_list({"title": "x"})
    with pytest.raises(ValueError, match="Invalid task structure"):
        parse_llm_json_response('[{"title": "missing date"}]')
