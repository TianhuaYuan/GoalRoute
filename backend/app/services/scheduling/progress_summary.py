# Copied from VijayPuttarevaiah/recalibrate (仓库无 LICENSE 文件)，backend/goals/progress/summarizer.py，然后按 GoalRoute 适配。
# 适配：build_progress_summary 原先直接查 SQLAlchemy Session；这里改为接收任务列表（任何带
# title / due_date / status 属性的对象，或等价 dict），日期 as_of 由调用方传入，便于纯函数测试；
# 月度分组、完成率、最近完成、逾期清单、format_summary_for_llm 文本块均原样保留。
"""Compact progress digest for a goal (LLM-friendly, ~500 tokens even for multi-year goals)."""

from __future__ import annotations

from datetime import date, datetime
from typing import Any

RECENT_TASKS_LIMIT = 5
MISSED_TASKS_DISPLAY_LIMIT = 20

PENDING = "pending"
COMPLETED = "completed"


def _get(task: Any, name: str) -> Any:
    if isinstance(task, dict):
        return task.get(name)
    return getattr(task, name, None)


def _task_date(task: Any) -> date | None:
    raw = _get(task, "due_date")
    if raw is None:
        return None
    if isinstance(raw, datetime):
        return raw.date()
    if isinstance(raw, date):
        return raw
    if isinstance(raw, str):
        return date.fromisoformat(raw)
    return None


def _summarize_month_stats(all_tasks: list[Any], as_of: date) -> dict[str, dict[str, int]]:
    month_stats: dict[str, dict[str, int]] = {}
    for task in all_tasks:
        due = _task_date(task)
        if due is None or due >= as_of:
            continue
        key = due.strftime("%Y-%m")
        if key not in month_stats:
            month_stats[key] = {"total": 0, "completed": 0, "missed": 0}
        month_stats[key]["total"] += 1
        if _get(task, "status") == COMPLETED:
            month_stats[key]["completed"] += 1
        else:
            month_stats[key]["missed"] += 1
    return month_stats


def _build_task_items(tasks: list[Any]) -> list[dict[str, str]]:
    return [
        {"title": str(_get(task, "title")), "due_date": str(_task_date(task))}
        for task in tasks
        if _task_date(task) is not None
    ]


def _completion_rate(completed: int, missed: int) -> float:
    total = completed + missed
    if total == 0:
        return 0.0
    return round(completed / total * 100, 1)


def build_progress_summary(all_tasks: list[Any], as_of: date) -> dict:
    """
    Build a compact progress digest for a goal.

    Returns a dict with:
    - stats: completion rates, streak info
    - recent_completed: last 5 completed tasks (for continuity)
    - missed_tasks: all overdue pending tasks (what went wrong)
    - upcoming_preview: next 5 pending tasks (what's about to happen)
    - phase_summary: grouped completion by month
    """
    dated = [t for t in all_tasks if _task_date(t) is not None]

    # Categorize tasks
    completed = [t for t in dated if _get(t, "status") == COMPLETED]
    missed = [t for t in dated if _get(t, "status") == PENDING and _task_date(t) < as_of]  # type: ignore[operator]
    upcoming = [t for t in dated if _get(t, "status") == PENDING and _task_date(t) >= as_of]  # type: ignore[operator]

    # --- Phase summary: group by month for compact history ---
    month_stats = _summarize_month_stats(dated, as_of)

    # --- Recent completed (for continuity context) ---
    recent_completed = sorted(
        completed,
        key=lambda t: _task_date(t) or date.min,
        reverse=True,
    )[:RECENT_TASKS_LIMIT]

    # --- Build the summary ---
    return {
        "stats": {
            "total_tasks": len(all_tasks),
            "completed": len(completed),
            "missed": len(missed),
            "remaining_future": len(upcoming),
            "completion_rate": _completion_rate(len(completed), len(missed)),
        },
        "missed_tasks": _build_task_items(missed),
        "recent_completed": _build_task_items(recent_completed),
        "upcoming_preview": _build_task_items(upcoming[:RECENT_TASKS_LIMIT]),
        "phase_summary": month_stats,
    }


def _append_monthly_history(lines: list[str], summary: dict) -> None:
    if not summary["phase_summary"]:
        return
    lines.append("Monthly history:")
    for month, data in sorted(summary["phase_summary"].items()):
        lines.append(
            f"  {month}: {data['completed']}/{data['total']} done, {data['missed']} missed"
        )
    lines.append("")


def _append_recent_completed(lines: list[str], summary: dict) -> None:
    if not summary["recent_completed"]:
        return
    lines.append("Last completed tasks (for continuity):")
    for task in summary["recent_completed"]:
        lines.append(f"  - [{task['due_date']}] {task['title']}")
    lines.append("")


def _append_missed_tasks(lines: list[str], summary: dict) -> None:
    if not summary["missed_tasks"]:
        return
    lines.append("Missed tasks that need rescheduling:")
    display_missed = summary["missed_tasks"][:MISSED_TASKS_DISPLAY_LIMIT]
    for task in display_missed:
        lines.append(f"  - [{task['due_date']}] {task['title']}")
    remaining = len(summary["missed_tasks"]) - MISSED_TASKS_DISPLAY_LIMIT
    if remaining > 0:
        lines.append(f"  ... and {remaining} more missed tasks")
    lines.append("")


def format_summary_for_llm(summary: dict, goal_title: str) -> str:
    """
    Convert the progress summary into a compact text block
    the LLM can reason about. Stays under ~500 tokens even
    for multi-year goals.
    """
    stats = summary["stats"]

    lines = [
        "=== PROGRESS CONTEXT ===",
        f"Goal: {goal_title}",
        f"Overall: {stats['completed']}/{stats['total_tasks']} tasks done "
        f"({stats['completion_rate']}% of past tasks completed)",
        f"Missed/overdue: {stats['missed']} tasks",
        "Remaining to plan: from today onwards",
        "",
    ]

    _append_monthly_history(lines, summary)
    _append_recent_completed(lines, summary)
    _append_missed_tasks(lines, summary)

    return "\n".join(lines)
