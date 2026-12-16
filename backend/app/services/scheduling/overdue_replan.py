# Copied from VijayPuttarevaiah/recalibrate (仓库无 LICENSE 文件)，backend/replan/detect/service.py +
# backend/replan/goal/service.py + backend/goals/goal/service.py + backend/goals/ai/llm_service.py，然后按 GoalRoute 适配。
# 适配：去掉 SQLAlchemy Session / FastAPI HTTPException / requests→OpenRouter 调用，只保留纯函数：
#   - detect_missed_tasks：逾期检测（pending 且 due_date < today）改为对任务列表求值；
#   - iter_chunk_windows：原 _generate_all_new_tasks / _gen_resume_tasks_chunks 的 29 天分块循环；
#   - build_replan_prompt / build_resume_prompt：原 _generate_replan_tasks / generate_resume_tasks 的提示词；
#   - build_pause_context / resolve_effective_end_date / fallback_explanation：暂停恢复上下文与确定性回退文案；
#   - strip_code_fences / extract_json / validate_task_list / parse_llm_json_response：LLM JSON 解析。
"""Overdue-task replanning and pause/resume helpers (pure, LLM-call free).

Flow (mirrors recalibrate's replan_goal):
1. Detect missed tasks (pending + overdue)
2. Summarize progress (compact, LLM-friendly)
3. Build replan prompts per ~30-day chunk from today → end_date
4. Parse the LLM's JSON task list; on failure use the deterministic explanation
"""

from __future__ import annotations

import json
import re
from collections.abc import Iterator
from dataclasses import dataclass
from datetime import date, timedelta
from typing import Any

CHUNK_DAYS = 29  # ~30-day windows to keep prompts within token limits
MAX_MISSED_TITLES_FOR_PROMPT = 10
PENDING = "pending"
MISSED = "missed"


# ─── Detection (replan/detect/service.py) ───────────────────────────────


def _get(task: Any, name: str) -> Any:
    if isinstance(task, dict):
        return task.get(name)
    return getattr(task, name, None)


def detect_missed_tasks(tasks: list[Any], today: date, *, status: str = PENDING) -> list[Any]:
    """Find all pending tasks whose due_date has passed (ordered by due_date)."""
    missed = [t for t in tasks if _get(t, "status") == status and _due(t) < today]  # type: ignore[operator]
    return sorted(missed, key=lambda t: _due(t) or date.min)


def _due(task: Any) -> date | None:
    raw = _get(task, "due_date")
    if raw is None:
        return None
    if isinstance(raw, date):
        return raw
    return date.fromisoformat(raw)


# ─── Chunked window iteration (replan/goal/service.py) ───────────────────


def iter_chunk_windows(start: date, end: date, chunk_days: int = CHUNK_DAYS) -> Iterator[tuple[date, date]]:
    """Yield ``(chunk_start, chunk_end)`` covering ``[start, end]`` in ~``chunk_days`` windows.

    This is the loop shape of ``_generate_all_new_tasks`` / ``_gen_resume_tasks_chunks``:
    ``current_end = min(current_start + CHUNK_DAYS, end_date)``, then advance to
    ``current_end + 1 day``.
    """
    current_start = start
    while current_start <= end:
        current_end = min(current_start + timedelta(days=chunk_days), end)
        yield current_start, current_end
        current_start = current_end + timedelta(days=1)


@dataclass
class ReplanContext:
    goal_title: str
    category: str
    start_date: date
    end_date: date
    goal_end_date: date
    notes: str | None
    progress_context: str
    research_context: str


# ─── Prompts (replan/goal/service.py) ───────────────────────────────────


def build_replan_prompt(context: ReplanContext) -> str:
    """Prompt for generating adjusted tasks using progress context + research."""
    prompt_lines = [
        "You are replanning a goal because the user fell behind schedule.",
        "",
        f"Goal: {context.goal_title}",
        f"Category: {context.category}",
        f"This chunk: {context.start_date} → {context.end_date}",
        f"Goal final deadline: {context.goal_end_date}",
        f"Notes: {context.notes or 'None'}",
        "",
        context.progress_context,
        "",
        context.research_context,
        "",
        "=== REPLANNING INSTRUCTIONS ===",
        "",
        "The user has fallen behind. You must create a REALISTIC adjusted plan:",
        "",
        "1. PRIORITIZE critical tasks that were missed — reschedule the most",
        "   important ones first",
        "2. COMBINE or COMPRESS lower-priority tasks to save time",
        "3. INCREASE intensity slightly where feasible (e.g., 2 topics per day",
        "   instead of 1) but stay realistic",
        "4. DROP tasks that are nice-to-have but not essential if time is tight",
        "5. Maintain proper sequencing — don't schedule advanced tasks before",
        "   prerequisites",
        "",
        "Rules:",
        "- One task per day (every day from",
        f"  {context.start_date} to {context.end_date})",
        "- Tasks must account for the user's actual progress (see completed tasks)",
        "- Tasks must pick up where the user left off, not restart from scratch",
        "- Be specific and actionable",
        "- Return ONLY valid JSON array",
        "",
        "Format:",
        "[",
        '  {"title": "Specific actionable task", "date": "YYYY-MM-DD"}',
        "]",
    ]
    return "\n".join(prompt_lines)


def build_resume_prompt(context: ReplanContext) -> str:
    """Prompt for generating tasks for a resumed goal (was ``generate_resume_tasks``)."""

    return f"""
You are creating a plan for a goal that was paused and is now being resumed.

Goal: {context.goal_title}
Category: {context.category}
This chunk: {context.start_date} → {context.end_date}
Goal final deadline: {context.goal_end_date}
Notes: {context.notes or "None"}

{context.progress_context}

{context.research_context}

=== RESUME INSTRUCTIONS ===

The user paused this goal and is resuming. Create a REALISTIC adjusted plan:

1. CONTINUE from where the user left off — use completed tasks as context
2. COMPRESS remaining work into the available time
3. PRIORITIZE the most important remaining items
4. COMBINE or MERGE related tasks if time is tight
5. DROP nice-to-have tasks if essential ones need more time
6. Maintain proper sequencing — prerequisites before advanced tasks

Rules:
- One task per day (every day from {context.start_date} to {context.end_date})
- Tasks must build on the user's completed progress (see completed tasks)
- Tasks must pick up where the user left off, not restart from scratch
- Be specific and actionable
- Return ONLY valid JSON array

Format:
[
  {{"title": "Specific actionable task", "date": "YYYY-MM-DD"}}
]
"""


# ─── Pause / resume (goals/goal/service.py) ─────────────────────────────


def resolve_effective_end_date(goal_end_date: date, mode: str | None, new_end_date: date | None) -> date:
    """Resolve the end date to use when resuming a paused goal.

    ``mode`` is the resume request mode: ``"new_end_date"`` uses ``new_end_date``,
    anything else keeps the goal's current end date.
    """
    if mode == "new_end_date" and new_end_date is not None:
        return new_end_date
    return goal_end_date


def build_pause_context(*, progress_text: str, pause_days: int, remaining_days: int) -> str:
    return (
        f"{progress_text}\n\n"
        f"The user paused this goal for {pause_days} days. "
        f"There are {remaining_days} days remaining until the deadline."
    )


def pause_days(paused_at: date | None, today: date) -> int:
    """Days the goal stayed paused (0 when ``paused_at`` is unknown)."""
    if paused_at is None:
        return 0
    return max(0, (today - paused_at).days)


def fallback_explanation(*, missed: int, new_task_count: int, remaining_days: int) -> str:
    """Deterministic explanation used when the LLM explanation call fails (was the except-branch text)."""
    return (
        f"Your plan was adjusted because {missed} tasks were overdue. "
        f"The remaining {new_task_count} tasks have been redistributed across "
        f"{remaining_days} days. Some tasks were combined to catch up."
    )


# ─── LLM JSON parsing (goals/ai/llm_service.py) ─────────────────────────


def extract_json(text: str) -> str | None:
    match = re.search(r"\[.*\]", text, re.DOTALL)
    if match:
        return match.group(0)
    return None


def _strip_code_fences(content: str) -> str:
    if not content.startswith("```"):
        return content
    return content.replace("```json", "").replace("```", "").strip()


def strip_code_fences(content: str) -> str:
    """Public wrapper for removing markdown code fences from LLM outputs."""

    return _strip_code_fences(content)


def _validate_task_list(tasks: list) -> None:
    if not isinstance(tasks, list):
        raise ValueError("LLM did not return a list")
    for task in tasks:
        if "title" not in task or "date" not in task:
            raise ValueError("Invalid task structure")


def validate_task_list(tasks: list) -> None:
    """Public wrapper for validating the expected task list structure."""

    return _validate_task_list(tasks)


def parse_llm_json_response(content: str) -> list[dict[str, Any]]:
    """Strip fences, pull the first JSON array, validate ``[{"title", "date"}]`` shape."""
    content = _strip_code_fences(content)

    json_part = extract_json(content)
    if not json_part:
        raise ValueError("No JSON array found in response")

    tasks = json.loads(json_part)
    _validate_task_list(tasks)
    return tasks
