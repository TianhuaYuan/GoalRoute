"""Scheduling algorithms borrowed from open-source projects (pure functions, no DB).

Provenance (one header line per file) and the adaptation notes are documented in
``docs/research/09-借鉴落地-排期算法.md``:

- ``cpsat_*``      — IBM/chuk-mcp-solver (Apache-2.0): generic CP-SAT model, solver, scheduling
                     converter, validator and infeasibility diagnosis (requires ``ortools``).
- ``slot_calendar`` — blackopsrepl/yuga-planner (Apache-2.0): 30-minute working-hour slots,
                     lunch/weekend rules, calendar → slot conversion, free-gap search.
- ``assumptions`` / ``mus_conflict`` / ``task_cpsat_model`` / ``schedule_validator``
                   — EvanOman/tournament-scheduler: assumption literals, MUS conflict extraction,
                     GoalRoute task-plan model and an independent validator.
- ``progress_summary`` / ``overdue_replan``
                   — VijayPuttarevaiah/recalibrate: progress digest, overdue detection, chunked
                     replan/resume prompts, LLM JSON parsing.
- ``capacity_rules`` / ``daily_planner``
                   — Llawlietcyd/Daymark: capacity snapshot, keep/defer/delete guardrails,
                     deterministic fallback provider, next-day capacity penalty.

Importing ``app.services.scheduling.cpsat_*``, ``assumptions``, ``mus_conflict``,
``task_cpsat_model`` or ``schedule_validator`` requires ``ortools``; the other modules are
stdlib + pydantic only.
"""

from app.services.scheduling.capacity_rules import build_capacity_snapshot
from app.services.scheduling.daily_planner import (
    MockDecisionProvider,
    apply_outcome_penalty,
    build_replan_preview,
    generate_daily_plan,
)
from app.services.scheduling.overdue_replan import (
    build_replan_prompt,
    build_resume_prompt,
    detect_missed_tasks,
    iter_chunk_windows,
    parse_llm_json_response,
)
from app.services.scheduling.progress_summary import build_progress_summary, format_summary_for_llm
from app.services.scheduling.slot_calendar import (
    SlottedTask,
    datetime_to_slot,
    find_first_free_slot,
    find_free_slot_ranges,
    get_slot_date,
    get_slot_overlap,
    get_slot_within_day,
    get_working_day_from_slot,
    is_weekend_slot,
    slot_to_datetime,
    task_spans_lunch_break,
)

__all__ = [
    "MockDecisionProvider",
    "SlottedTask",
    "apply_outcome_penalty",
    "build_capacity_snapshot",
    "build_progress_summary",
    "build_replan_preview",
    "build_replan_prompt",
    "build_resume_prompt",
    "datetime_to_slot",
    "detect_missed_tasks",
    "find_first_free_slot",
    "find_free_slot_ranges",
    "format_summary_for_llm",
    "generate_daily_plan",
    "get_slot_date",
    "get_slot_overlap",
    "get_slot_within_day",
    "get_working_day_from_slot",
    "is_weekend_slot",
    "iter_chunk_windows",
    "parse_llm_json_response",
    "slot_to_datetime",
    "task_spans_lunch_break",
]
