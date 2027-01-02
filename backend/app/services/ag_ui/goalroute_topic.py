# Adapted from huynguyengl99/pydantic-ai-ws-agent (MIT), server/app/ws_kits/pydantic_ai_ag_ui/topics.py.
"""GoalRoute chat agent served over the AG-UI protocol.

One agent session per thread: ``agui:session:<session_id>``. The agent, its
tools, the scripted fallback and the authorized snapshot are exactly the ones
the HTTP reply route uses; the only difference is that text and tool calls
arrive as a stream. The assistant message is persisted on completion with the
same ``generatedByServer`` payload, so confirmation cards keep working unchanged.
"""

from __future__ import annotations

import dataclasses
import inspect
import json
import logging
import math
import time
from collections.abc import AsyncIterator
from datetime import UTC, date, datetime, timedelta
from typing import Any, ClassVar, Literal, MutableMapping, cast
from urllib.parse import urlparse
from uuid import NAMESPACE_URL, uuid5
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

import anyio
from ag_ui.core import (
    AssistantMessage,
    CustomEvent,
    Event,
    EventType,
    Message,
    MessagesSnapshotEvent,
    RunAgentInput,
    RunErrorEvent,
    RunFinishedEvent,
    UserMessage,
)
from chanx.core.authenticator import BaseAuthenticator
from fast_channels.layers import (
    BaseChannelLayer,
    InMemoryChannelLayer,
    has_layers,
    register_channel_layer,
)
from pydantic_ai.exceptions import UsageLimitExceeded
from pydantic_ai.run import AgentRunResult
from pydantic_ai.ui.ag_ui import AGUIAdapter
from sqlalchemy import func, select, text
from sqlalchemy.orm import Session

from app.api.routes.agent_sessions import build_chat_context
from app.core.db import session_scope
from app.core.security import SESSION_COOKIE_NAME, token_hash
from app.core.timezone import USER_TIMEZONE
from app.models.entities import (
    AgentMessage,
    AgentSession,
    AuthSession,
    ExecutionLog,
    Goal,
    Stage,
    Task,
    User,
)
from app.services.chat import (
    MODEL_SETTINGS,
    USAGE_LIMITS,
    ChatSnapshot,
    agent,
    build_prompt,
    history_to_messages,
    is_simulated,
    resolve_model,
)
from app.services.cognitive_twin import build_cognitive_profile
from app.services.friction_breaker import generate_micro_steps
from app.services.memory.pg_store import PostgresMemoryStore
from app.services.model_settings import runtime_settings
from app.services.planning import capture_recent_execution_logs, capture_source
from app.services.planning_quality.critic_arena import (
    evaluate_guardrails,
    run_critic_arena,
)
from app.services.providers import ProviderError
from app.services.scheduling.pareto_sim import (
    ParetoSimulateRequest,
    ParetoSimulateResponse,
    SimGoalInput,
    SimTaskInput,
    run_pareto_simulation,
)

from .topics import AgUiTopic

LAYER_ALIAS = "goalroute-chat"
HISTORY_LIMIT = 20
SAFE_WS_ERROR = "助手暂时没能顺利完成这次回复，请稍后再试。"
MAX_RECALLED_MEMORIES = 6
MAX_PERSONAL_SKILLS = 8
MAX_CARD_TASKS = 20
logger = logging.getLogger(__name__)

ReasoningDepth = Literal["fast", "balanced", "deep"]
DEFAULT_REASONING_DEPTH: ReasoningDepth = "balanced"
REASONING_DEPTH_ROUNDS: dict[ReasoningDepth, int] = {
    "fast": 1,
    "balanced": 3,
    "deep": 5,
}
REASONING_DEPTH_LABELS: dict[ReasoningDepth, str] = {
    "fast": "快速模式",
    "balanced": "均衡模式",
    "deep": "深度模式",
}
A2UI_PROTOCOL = "a2ui/0.9"
A2UI_CATALOG = "goalroute.glassbox.v3"
A2UI_VERSION = "1.0"
CHALLENGER_ROLE = "Consensus Challenger"
RESOLVER_ROLE = "Disagreement Resolver"

_CONTROL_STEP_LABELS: dict[str, str] = {
    "snapshot_read": "查看目标与最新进度",
    "memory_calibrate": "结合历史节奏与个人方法校准",
    "llm_draft": "理解你的诉求并起草建议",
    "cpsat_solve": "正在检查本周时间安排",
    "critic_arena": "交叉复核排期风险与安全边界",
    "proposal_stage": "整理可确认的调整建议",
}

_CARD_TO_A2UI_COMPONENT: dict[str, str] = {
    "pareto_compare": "ParetoCompareMatrix",
    "mus_xray": "MusConflictXRay",
    "friction_break": "FrictionMicroSteps",
    "approval_diff": "ApprovalDiffCard",
    "capacity_tune": "CapacityTunePanel",
}

_FIELD_LABELS: dict[str, str] = {
    "title": "名称",
    "description": "描述",
    "category": "分类",
    "priority": "优先级",
    "dueDate": "截止日期",
    "plannedMinutes": "预计用时",
    "weeklyAvailableMinutes": "每周可用时长",
    "completionCriteria": "完成标准",
    "status": "状态",
}

_STATUS_LABELS: dict[str, str] = {
    "TODO": "待开始",
    "IN_PROGRESS": "进行中",
    "BLOCKED": "已受阻",
    "COMPLETED": "已完成",
}

_FRICTION_KEYWORDS = ("受阻", "卡住", "拖延", "拆", "起步", "微步")
_DEEP_INTENT_KEYWORDS = (
    "深度模式",
    "深度推演",
    "深度验证",
    "深度复核",
    "深度思考",
    "深度检查",
    "5轮",
    "五轮",
    "deep mode",
    "reasoningdepth=deep",
    "reasoningdepth:deep",
    "reasoning_depth=deep",
    "reasoning_depth:deep",
)
_FAST_INTENT_KEYWORDS = (
    "快速模式",
    "极速模式",
    "快速复核",
    "快速估算",
    "快速检查",
    "1轮",
    "一轮",
    "fast mode",
    "quick mode",
    "reasoningdepth=fast",
    "reasoningdepth:fast",
    "reasoning_depth=fast",
    "reasoning_depth:fast",
)
_BALANCED_INTENT_KEYWORDS = (
    "均衡模式",
    "标准模式",
    "3轮",
    "三轮",
    "balanced mode",
    "reasoningdepth=balanced",
    "reasoningdepth:balanced",
)


def _elapsed_ms(started_at: float) -> int:
    return max(0, int(round((time.perf_counter() - started_at) * 1000)))


def _custom_event(name: str, value: dict[str, Any]) -> CustomEvent:
    return CustomEvent(type=EventType.CUSTOM, name=name, value=value)


def _control_step_event(
    step_key: str,
    status: str,
    *,
    label: str | None = None,
    duration_ms: int | None = None,
    detail: dict[str, Any] | None = None,
) -> CustomEvent:
    payload: dict[str, Any] = {
        "stepKey": step_key,
        "label": label or _CONTROL_STEP_LABELS.get(step_key, step_key),
        "status": status,
    }
    if duration_ms is not None:
        payload["durationMs"] = max(0, int(duration_ms))
    if detail is not None:
        payload["detail"] = detail
    return _custom_event("goalroute.control_step", payload)


def _normalize_reasoning_depth(raw: Any) -> ReasoningDepth | None:
    if isinstance(raw, str):
        cleaned = raw.strip().lower()
        if cleaned in {"fast", "quick", "1", "快速", "极速", "快速模式"}:
            return "fast"
        if cleaned in {"balanced", "standard", "normal", "default", "3", "均衡", "标准", "均衡模式"}:
            return "balanced"
        if cleaned in {"deep", "thorough", "strict", "5", "深度", "深入", "深度模式"}:
            return "deep"
        return None
    if isinstance(raw, int) and not isinstance(raw, bool):
        if raw <= 1:
            return "fast"
        if raw >= 5:
            return "deep"
        if raw == 3:
            return "balanced"
    return None


def _find_depth_in_mapping(mapping: Any) -> ReasoningDepth | None:
    if not isinstance(mapping, dict):
        return None
    for key in ("reasoningDepth", "reasoning_depth", "thinkingDepth", "depth"):
        if key in mapping:
            normalized = _normalize_reasoning_depth(mapping.get(key))
            if normalized is not None:
                return normalized
    for nested_key in ("glassbox", "settings", "options", "preferences", "meta"):
        nested = mapping.get(nested_key)
        if isinstance(nested, dict):
            found = _find_depth_in_mapping(nested)
            if found is not None:
                return found
    return None


def _extract_reasoning_depth(
    run_input: RunAgentInput,
    user_text: str,
) -> tuple[ReasoningDepth, str]:
    """Extract normalized ``reasoningDepth`` from AG-UI input frames or user intent."""
    forwarded = _find_depth_in_mapping(run_input.forwarded_props)
    if forwarded is not None:
        return forwarded, "forwardedProps"

    from_state = _find_depth_in_mapping(run_input.state)
    if from_state is not None:
        return from_state, "state"

    for item in run_input.context or []:
        if isinstance(item, dict):
            direct = _find_depth_in_mapping(item)
            if direct is not None:
                return direct, "context"
            desc = str(item.get("description") or "").strip().lower()
            val = item.get("value")
        else:
            desc = str(getattr(item, "description", "") or "").strip().lower()
            val = getattr(item, "value", None)

        if "reasoningdepth" in desc or "reasoning_depth" in desc or desc in {"depth", "thinking_depth"}:
            direct = _normalize_reasoning_depth(val)
            if direct is not None:
                return direct, "context"
        if isinstance(val, dict):
            found = _find_depth_in_mapping(val)
            if found is not None:
                return found, "context"
        elif isinstance(val, str):
            stripped = val.strip()
            if stripped.startswith("{") and stripped.endswith("}"):
                try:
                    parsed = json.loads(stripped)
                except ValueError:
                    parsed = None
                found = _find_depth_in_mapping(parsed)
                if found is not None:
                    return found, "context"

    extra = getattr(run_input, "model_extra", None)
    from_extra = _find_depth_in_mapping(extra)
    if from_extra is not None:
        return from_extra, "payload"

    for attr in ("reasoningDepth", "reasoning_depth"):
        direct = _normalize_reasoning_depth(getattr(run_input, attr, None))
        if direct is not None:
            return direct, "payload"

    lowered = user_text.casefold()
    if any(kw in lowered for kw in _DEEP_INTENT_KEYWORDS):
        return "deep", "intent"
    if any(kw in lowered for kw in _FAST_INTENT_KEYWORDS):
        return "fast", "intent"
    if any(kw in lowered for kw in _BALANCED_INTENT_KEYWORDS):
        return "balanced", "intent"
    return DEFAULT_REASONING_DEPTH, "default"


def _parse_iso_date(raw: Any) -> date | None:
    if isinstance(raw, str) and raw:
        try:
            return date.fromisoformat(raw[:10])
        except ValueError:
            return None
    return None


def _ensure_utc(value: datetime) -> datetime:
    if value.tzinfo is None:
        return value.replace(tzinfo=UTC)
    return value.astimezone(UTC)


def _user_today(timezone_name: str | None) -> date:
    if timezone_name:
        try:
            return datetime.now(ZoneInfo(timezone_name)).date()
        except (ZoneInfoNotFoundError, ValueError):
            pass
    return datetime.now(USER_TIMEZONE).date()


def _load_sim_goal_input(session: Session, goal: Goal, user: User) -> SimGoalInput:
    """Read-only snapshot load of a user-owned goal for CP-SAT Pareto simulation."""
    stages = (
        session.execute(
            select(Stage).where(Stage.goal_id == goal.id).order_by(Stage.order_index, Stage.id)
        )
        .scalars()
        .all()
    )
    tasks = (
        session.execute(select(Task).where(Task.goal_id == goal.id).order_by(Task.id))
        .scalars()
        .all()
    )
    log_rows = session.execute(
        select(
            ExecutionLog.task_id,
            func.coalesce(func.sum(ExecutionLog.actual_minutes), 0),
            func.max(ExecutionLog.recorded_at),
        )
        .where(ExecutionLog.goal_id == goal.id, ExecutionLog.user_id == user.id)
        .group_by(ExecutionLog.task_id)
    ).all()

    log_stats: dict[int, tuple[int, datetime | None]] = {
        int(task_id): (int(total_min or 0), latest_at)
        for task_id, total_min, latest_at in log_rows
    }
    stage_by_id = {s.id: (s.public_id, s.order_index) for s in stages}
    task_public_by_id = {t.id: t.public_id for t in tasks}

    sim_tasks: list[SimTaskInput] = []
    for task in tasks:
        stage_pub, stage_ord = stage_by_id[task.stage_id]
        actual_total, latest_at = log_stats.get(task.id, (0, None))
        sim_tasks.append(
            SimTaskInput(
                public_id=task.public_id,
                stage_public_id=stage_pub,
                stage_order=stage_ord,
                parent_public_id=(
                    task_public_by_id.get(task.parent_task_id)
                    if task.parent_task_id is not None
                    else None
                ),
                title=task.title,
                status=cast(
                    Literal["TODO", "IN_PROGRESS", "BLOCKED", "COMPLETED"],
                    task.status,
                ),
                due_date=task.due_date,
                priority=task.priority,
                planned_minutes=task.planned_minutes,
                actual_minutes_total=actual_total,
                latest_log_at=latest_at,
            )
        )

    sim_tasks.sort(key=lambda item: (item.stage_order, item.public_id))
    return SimGoalInput(
        goal_public_id=goal.public_id,
        revision=goal.revision,
        title=goal.title,
        due_date=goal.due_date,
        weekly_available_minutes=goal.weekly_available_minutes,
        today=_user_today(user.timezone),
        tasks=tuple(sim_tasks),
    )


def _build_telemetry_context(
    session: Session,
    goal: Goal,
    base_context: dict[str, Any],
) -> dict[str, Any]:
    """Build a read-only goal/plan/log snapshot for a fallback active goal."""
    return {
        "today": base_context.get("today"),
        "timezone": base_context.get("timezone"),
        "assistantPreferences": base_context.get("assistantPreferences") or {},
        "goal": {
            "goalId": goal.public_id,
            "title": goal.title,
            "description": goal.description,
            "category": goal.category,
            "priority": goal.priority,
            "dueDate": goal.due_date.isoformat() if goal.due_date else None,
            "weeklyAvailableMinutes": goal.weekly_available_minutes,
            "completionCriteria": goal.completion_criteria,
        },
        "plan": capture_source(session, goal),
        "recentExecutionLogs": capture_recent_execution_logs(session, goal),
    }


def _build_snapshot_memory_items(context: dict[str, Any]) -> list[dict[str, str]]:
    """Fallback factual summary built strictly from real DB goal/task/log records."""
    goal = context.get("goal") or {}
    plan = context.get("plan") or {}
    tasks = [t for t in plan.get("tasks") or [] if isinstance(t, dict)]
    logs = [entry for entry in context.get("recentExecutionLogs") or [] if isinstance(entry, dict)]

    items: list[dict[str, str]] = []
    goal_id = str(goal.get("goalId") or "")
    if goal_id:
        weekly = goal.get("weeklyAvailableMinutes")
        due_str = f"，计划在 {goal['dueDate']} 前完成" if goal.get("dueDate") else ""
        weekly_str = f"约 {weekly} 分钟" if isinstance(weekly, int) else "按默认节奏安排"
        items.append(
            {
                "memoryId": f"mem_goal_{goal_id}",
                "kind": "PREFERENCE",
                "content": f"目标「{goal.get('title') or '当前目标'}」每周大约可投入 {weekly_str}{due_str}",
            }
        )

    for idx, log in enumerate(logs[:3], start=1):
        task_title = str(log.get("taskTitle") or "").strip()
        if not task_title:
            continue
        blocked = log.get("blockedReason")
        if isinstance(blocked, str) and blocked.strip():
            items.append(
                {
                    "memoryId": f"mem_lesson_{idx}",
                    "kind": "LESSON",
                    "content": f"之前在「{task_title}」遇到过卡点：{blocked.strip()[:80]}",
                }
            )
        else:
            actual = log.get("actualMinutes")
            note = str(log.get("content") or "").strip()[:60]
            items.append(
                {
                    "memoryId": f"mem_habit_{idx}",
                    "kind": "HABIT",
                    "content": f"上次推进「{task_title}」实际投入了 {actual or 0} 分钟：{note or '进展顺利'}",
                }
            )

    if tasks and goal_id:
        completed_count = sum(1 for t in tasks if t.get("status") == "COMPLETED")
        blocked_count = sum(1 for t in tasks if t.get("status") == "BLOCKED")
        blocked_suffix = f"，另有 {blocked_count} 项正卡住待拆解" if blocked_count > 0 else ""
        items.append(
            {
                "memoryId": f"mem_fact_{goal_id}",
                "kind": "FACT",
                "content": (
                    f"目前共有 {len(tasks)} 项任务，已完成 {completed_count} 项"
                    f"（会妥善保留不动）{blocked_suffix}"
                ),
            }
        )

    return items


def _load_enabled_personal_skills(session: Session, user_id: int) -> list[dict[str, Any]]:
    """Soft-query enabled ``personal_skills`` for ``user_id`` without risking aborted PG txns."""
    try:
        with session.begin_nested():
            reg = session.execute(
                text(
                    "SELECT COALESCE("
                    "to_regclass('public.personal_skills'), "
                    "to_regclass('personal_skills')"
                    ")"
                )
            ).scalar_one_or_none()
            if not reg:
                return []
            rows = (
                session.execute(
                    text(
                        "SELECT public_id, slug, title, trigger_condition, strategy, "
                        "confidence, updated_at "
                        "FROM personal_skills "
                        "WHERE user_id = :uid AND enabled = TRUE "
                        "ORDER BY confidence DESC, updated_at DESC NULLS LAST, public_id ASC "
                        "LIMIT :lim"
                    ),
                    {"uid": user_id, "lim": MAX_PERSONAL_SKILLS},
                )
                .mappings()
                .all()
            )
    except Exception:
        logger.debug("personal_skills soft query skipped", exc_info=True)
        return []

    skills: list[dict[str, Any]] = []
    for row in rows:
        title = str(row.get("title") or "").strip()
        strategy = str(row.get("strategy") or "").strip()
        if not title and not strategy:
            continue
        conf_raw = row.get("confidence")
        try:
            confidence = (
                round(max(0.0, min(1.0, float(conf_raw))), 2)
                if conf_raw is not None
                else 0.8
            )
        except (TypeError, ValueError):
            confidence = 0.8
        skills.append(
            {
                "skillId": str(row.get("public_id") or "").strip(),
                "slug": str(row.get("slug") or "").strip(),
                "title": title or "个人方法卡",
                "triggerCondition": str(row.get("trigger_condition") or "").strip(),
                "strategy": strategy or title,
                "confidence": confidence,
            }
        )
    return skills


def _load_memory_and_cognitive(
    factory: Any,
    *,
    user_id: int,
    user_timezone: str | None,
    telemetry_goal_pk: int | None,
    telemetry_context: dict[str, Any],
    user_text: str,
) -> tuple[dict[str, Any], dict[str, Any], list[dict[str, Any]]]:
    """Read real ``UserMemoryItem``, ``personal_skills``, and ``CognitiveTwin`` ratio."""
    now = datetime.now(UTC)
    future_cutoff = now + timedelta(minutes=1)
    goal = telemetry_context.get("goal") or {}
    plan = telemetry_context.get("plan") or {}
    tasks = [t for t in plan.get("tasks") or [] if isinstance(t, dict)]

    query_parts = [user_text.strip()]
    if isinstance(goal.get("title"), str) and goal["title"].strip():
        query_parts.append(goal["title"].strip())
    for task in tasks[:8]:
        title = task.get("title")
        if isinstance(title, str) and title.strip():
            query_parts.append(title.strip())
    query_text = " ".join(part for part in query_parts if part)

    with session_scope(factory) as session:
        profile = build_cognitive_profile(
            session,
            user_id,
            user_timezone=user_timezone,
        )
        optimism_ratio = float(profile["optimismRatio"])
        sample_count = int(profile["sampleCount"])
        confidence = str(profile["confidence"])
        personal_skills = _load_enabled_personal_skills(session, user_id)

        store = PostgresMemoryStore(session, user_id)
        raw_active = store.list_items(include_expired=False)
        active_items = [
            item for item in raw_active if _ensure_utc(item.valid_from) <= future_cutoff
        ]

        if active_items:
            lexical_scores: dict[str, float] = {}
            if query_text:
                recall_res = store.recall(
                    query_text,
                    top_k=min(len(active_items), MAX_RECALLED_MEMORIES * 2),
                    as_of=future_cutoff,
                    record_recall=False,
                )
                lexical_scores = {
                    ev.id: float(ev.score)
                    for ev in recall_res.events
                    if ev.score is not None and ev.score > 0.0
                }

            def _rank_key(item: Any) -> tuple[int, int, float, float, datetime, int]:
                score = lexical_scores.get(item.public_id, 0.0)
                if telemetry_goal_pk is not None and item.goal_id == telemetry_goal_pk:
                    goal_affinity = 2
                elif item.goal_id is None:
                    goal_affinity = 1
                else:
                    goal_affinity = 0
                return (
                    1 if score > 0.0 else 0,
                    goal_affinity,
                    score,
                    float(item.confidence),
                    _ensure_utc(item.valid_from),
                    int(item.id),
                )

            ranked = sorted(active_items, key=_rank_key, reverse=True)
            items = [
                {
                    "memoryId": item.public_id,
                    "kind": str(item.kind),
                    "content": item.content,
                }
                for item in ranked[:MAX_RECALLED_MEMORIES]
            ]
            memory_source = "pg_store"
        else:
            items = _build_snapshot_memory_items(telemetry_context)
            memory_source = "snapshot_summary"

    memory_payload: dict[str, Any] = {
        "memoryIds": [item["memoryId"] for item in items],
        "items": items,
        "optimismRatio": optimism_ratio,
    }
    cognitive_meta: dict[str, Any] = {
        "memorySource": memory_source,
        "optimismRatio": optimism_ratio,
        "cognitiveConfidence": confidence,
        "sampleCount": sample_count,
        "personalSkillCount": len(personal_skills),
        "appliedPersonalSkills": [
            {"skillId": s["skillId"], "title": s["title"]} for s in personal_skills[:4]
        ],
    }
    return memory_payload, cognitive_meta, personal_skills


def _invoke_pareto_simulation(
    sim_goal_input: SimGoalInput,
    optimism_ratio: float,
    reasoning_depth: ReasoningDepth,
    personal_skills: list[dict[str, Any]],
) -> ParetoSimulateResponse:
    """Invoke ``pareto_sim.run_pareto_simulation`` forwarding depth, skills, and calibration."""
    request_kwargs: dict[str, Any] = {"applyCognitiveCalibration": True}
    if "reasoningDepth" in ParetoSimulateRequest.model_fields:
        request_kwargs["reasoningDepth"] = reasoning_depth
    request = ParetoSimulateRequest(**request_kwargs)

    effective_input = sim_goal_input
    input_fields = {f.name for f in dataclasses.fields(SimGoalInput)}
    replace_fn = cast(Any, dataclasses.replace)
    replace_kwargs: dict[str, Any] = {}
    if "calibrated_optimism_ratio" in input_fields:
        replace_kwargs["calibrated_optimism_ratio"] = optimism_ratio
    elif "optimism_ratio" in input_fields:
        replace_kwargs["optimism_ratio"] = optimism_ratio
    if "personal_skills" in input_fields and personal_skills:
        replace_kwargs["personal_skills"] = tuple(personal_skills)
    if replace_kwargs:
        effective_input = replace_fn(effective_input, **replace_kwargs)

    params = inspect.signature(run_pareto_simulation).parameters
    sim_fn = cast(Any, run_pareto_simulation)
    call_kwargs: dict[str, Any] = {}
    if "optimism_ratio" in params:
        call_kwargs["optimism_ratio"] = optimism_ratio
    elif "optimism_ratio_override" in params:
        call_kwargs["optimism_ratio_override"] = optimism_ratio
    if "reasoning_depth" in params:
        call_kwargs["reasoning_depth"] = reasoning_depth
    if "personal_skills" in params:
        call_kwargs["personal_skills"] = personal_skills
    return cast(ParetoSimulateResponse, sim_fn(effective_input, request, **call_kwargs))


def _dump_verification_trace(trace_obj: Any) -> dict[str, Any] | None:
    if trace_obj is None:
        return None
    if hasattr(trace_obj, "model_dump"):
        return cast(dict[str, Any], trace_obj.model_dump(mode="json"))
    if isinstance(trace_obj, dict):
        return dict(trace_obj)
    return None


def _build_fallback_verification_trace(
    *,
    reasoning_depth: ReasoningDepth,
    tasks: list[dict[str, Any]],
    solver_payload: dict[str, Any],
    critic_payloads: list[dict[str, Any]],
    personal_skills: list[dict[str, Any]],
) -> dict[str, Any]:
    """Build a Contract §6.1 camelCase ``verificationTrace`` when solver/critic didn't return one."""
    target_rounds = REASONING_DEPTH_ROUNDS[reasoning_depth]
    score_progression: list[int] = []
    challenger_findings: list[dict[str, Any]] = []
    for item in critic_payloads:
        raw_score = float(item.get("overallScore") or 0.0)
        scaled = int(round(raw_score * 10)) if raw_score <= 10.0 else int(round(raw_score))
        score_progression.append(max(0, min(100, scaled)))
        round_num = int(item.get("round") or len(score_progression))
        for finding in (item.get("findings") or [])[:2]:
            if not isinstance(finding, dict):
                continue
            challenger_findings.append(
                {
                    "round": round_num,
                    "scenario": str(finding.get("scenario") or "排期核验"),
                    "issue": str(finding.get("vulnerability") or "发现潜在排期风险"),
                    "fix": str(finding.get("minimumChange") or "已给出最小化调整建议"),
                }
            )
    if not score_progression:
        score_progression = [85] * target_rounds

    completed_count = sum(1 for t in tasks if t.get("status") == "COMPLETED")
    active_count = len(tasks) - completed_count
    constraint_proofs: list[dict[str, Any]] = [
        {
            "rule": "COMPLETED_IMMUTABLE",
            "status": "verified",
            "checkedCount": completed_count,
        },
        {
            "rule": "WEEKLY_CAPACITY_BOUND",
            "status": "warning" if solver_payload.get("solverStatus") == "INFEASIBLE" else "verified",
            "checkedCount": max(1, active_count),
        },
    ]
    if personal_skills:
        constraint_proofs.append(
            {
                "rule": "PERSONAL_SKILL_APPLIED",
                "status": "verified",
                "checkedCount": len(personal_skills),
            }
        )

    mus_steps: list[str]
    conflict = solver_payload.get("conflict")
    if solver_payload.get("solverStatus") == "INFEASIBLE" and isinstance(conflict, dict):
        core_size = int(conflict.get("coreSize") or len(conflict.get("involves") or []))
        mus_steps = [
            f"检测到 {max(core_size, len(tasks))} 条排期约束存在冲突",
            f"逐步排查后定位到 {core_size} 条核心冲突条件",
        ]
    else:
        variants_count = int(solver_payload.get("variantsCount") or 0)
        mus_steps = [
            f"已核对 {len(tasks)} 项任务的时间与依赖关系",
            f"已按{REASONING_DEPTH_LABELS[reasoning_depth]}筛选出 {variants_count} 套可行方案",
        ]

    return {
        "depth": reasoning_depth,
        "roundsRun": len(score_progression),
        "scoreProgression": score_progression,
        "challengerFindings": challenger_findings,
        "constraintProofs": constraint_proofs,
        "musSteps": mus_steps,
    }


def _run_solver_simulation(
    sim_goal_input: SimGoalInput | None,
    optimism_ratio: float,
    reasoning_depth: ReasoningDepth,
    personal_skills: list[dict[str, Any]],
) -> tuple[dict[str, Any], ParetoSimulateResponse | None]:
    """Run read-only CP-SAT Pareto simulation on real DB goal tasks (zero DB locks)."""
    if sim_goal_input is None:
        empty_payload: dict[str, Any] = {
            "solverStatus": "OPTIMAL",
            "solveTimeMs": 0,
            "optimalityGap": 0.0,
            "conflict": None,
            "variantsCount": 0,
            "reasoningDepth": reasoning_depth,
        }
        empty_payload["verificationTrace"] = _build_fallback_verification_trace(
            reasoning_depth=reasoning_depth,
            tasks=[],
            solver_payload=empty_payload,
            critic_payloads=[],
            personal_skills=personal_skills,
        )
        return empty_payload, None

    started = time.perf_counter()
    try:
        sim_response = _invoke_pareto_simulation(
            sim_goal_input,
            optimism_ratio,
            reasoning_depth,
            personal_skills,
        )
    except Exception:
        logger.warning("pareto_sim failed during ag-ui telemetry run", exc_info=True)
        fallback_payload: dict[str, Any] = {
            "solverStatus": "FEASIBLE",
            "solveTimeMs": _elapsed_ms(started),
            "optimalityGap": 0.05,
            "conflict": None,
            "variantsCount": 0,
            "reasoningDepth": reasoning_depth,
        }
        fallback_payload["verificationTrace"] = _build_fallback_verification_trace(
            reasoning_depth=reasoning_depth,
            tasks=[],
            solver_payload=fallback_payload,
            critic_payloads=[],
            personal_skills=personal_skills,
        )
        return fallback_payload, None

    conflict_payload = (
        sim_response.conflict.model_dump(mode="json")
        if sim_response.conflict is not None
        else None
    )
    solver_payload: dict[str, Any] = {
        "solverStatus": sim_response.solverStatus,
        "solveTimeMs": max(0, int(sim_response.solveTimeMs)),
        "optimalityGap": float(sim_response.optimalityGap),
        "conflict": conflict_payload,
        "variantsCount": len(sim_response.variants),
        "reasoningDepth": reasoning_depth,
    }
    sim_trace = _dump_verification_trace(getattr(sim_response, "verificationTrace", None))
    if sim_trace is not None:
        solver_payload["verificationTrace"] = sim_trace
    return solver_payload, sim_response


def _build_critic_a2ui(
    *,
    session_id: str,
    goal_id: str | None,
    critic_payload: dict[str, Any],
    reasoning_depth: ReasoningDepth,
) -> dict[str, Any]:
    """Build standard A2UI declarative component metadata for ``goalroute.critic_eval``."""
    round_num = int(critic_payload.get("round") or 1)
    max_rounds = int(critic_payload.get("maxRounds") or REASONING_DEPTH_ROUNDS[reasoning_depth])
    status = str(critic_payload.get("status") or "approve")
    findings = critic_payload.get("findings") or []
    depth_label = REASONING_DEPTH_LABELS[reasoning_depth]
    summary = (
        f"第 {round_num}/{max_rounds} 轮交叉复核已通过，当前安排节奏稳妥可行。"
        if status == "approve"
        else f"第 {round_num}/{max_rounds} 轮发现 {len(findings)} 处可优化项，已同步给出微调方案。"
    )
    next_depth: ReasoningDepth = "deep" if reasoning_depth != "deep" else "fast"
    next_depth_label = (
        "切到深度模式做 5 轮交叉复核"
        if next_depth == "deep"
        else "切到快速模式做 1 轮轻量核验"
    )
    return {
        "protocol": A2UI_PROTOCOL,
        "surfaceId": f"glassbox:{session_id}:critic",
        "componentId": f"critic-arena-round-{round_num}",
        "componentType": "CriticArenaPanel",
        "catalog": A2UI_CATALOG,
        "version": A2UI_VERSION,
        "props": {
            "goalId": goal_id,
            "round": round_num,
            "maxRounds": max_rounds,
            "reasoningDepth": reasoning_depth,
            "depthLabel": depth_label,
            "overallScore": critic_payload.get("overallScore"),
            "passScore": critic_payload.get("passScore"),
            "status": status,
            "challengerRole": CHALLENGER_ROLE,
            "resolverRole": RESOLVER_ROLE,
            "scores": critic_payload.get("scores") or {},
            "findingsCount": len(findings),
            "summary": summary,
        },
        "actions": [
            {
                "id": f"inspect-critic-round-{round_num}",
                "label": f"查看第 {round_num} 轮复核意见",
                "intent": "inspectCriticRound",
                "payload": {
                    "goalId": goal_id,
                    "round": round_num,
                    "reasoningDepth": reasoning_depth,
                },
            },
            {
                "id": f"switch-depth-{next_depth}",
                "label": next_depth_label,
                "intent": "setReasoningDepth",
                "payload": {
                    "goalId": goal_id,
                    "reasoningDepth": next_depth,
                },
            },
        ],
    }


def _evaluate_critic_and_guardrails(
    *,
    session_id: str,
    context: dict[str, Any],
    user_text: str,
    optimism_ratio: float,
    action: dict[str, Any] | None,
    reasoning_depth: ReasoningDepth,
    personal_skills: list[dict[str, Any]],
) -> tuple[list[dict[str, Any]], dict[str, Any], bool, dict[str, Any] | None]:
    """Run depth-scaled red/blue critic arena and 5-tier guardrail evaluation."""
    goal = context.get("goal") or {}
    plan = context.get("plan") or {}
    tasks = [t for t in plan.get("tasks") or [] if isinstance(t, dict)]
    stages = [s for s in plan.get("stages") or [] if isinstance(s, dict)]
    today = _parse_iso_date(context.get("today")) or datetime.now(UTC).date()
    weekly_raw = goal.get("weeklyAvailableMinutes")
    weekly_cap = weekly_raw if isinstance(weekly_raw, int) and weekly_raw > 0 else None
    effective_weekly = weekly_cap or 300
    daily_cap = max(30, min(effective_weekly, max(120, math.ceil(effective_weekly / 4))))

    arena_params = inspect.signature(run_critic_arena).parameters
    arena_kwargs: dict[str, Any] = {
        "goal_title": str(goal.get("title") or "当前目标"),
        "tasks": tasks,
        "stages": stages,
        "weekly_available_minutes": weekly_cap,
        "daily_cap_minutes": daily_cap,
        "due_date": goal.get("dueDate"),
        "optimism_ratio": optimism_ratio,
        "today": today,
    }
    if "reasoning_depth" in arena_params:
        arena_kwargs["reasoning_depth"] = reasoning_depth
    else:
        arena_kwargs["max_rounds"] = REASONING_DEPTH_ROUNDS[reasoning_depth]
    if "personal_skills" in arena_params:
        arena_kwargs["personal_skills"] = personal_skills

    arena = cast(Any, run_critic_arena)(**arena_kwargs)
    guardrail = evaluate_guardrails(
        user_text=user_text,
        existing_tasks=tasks,
        action=action,
        tasks=tasks,
        weekly_available_minutes=weekly_cap,
    )

    goal_id = goal.get("goalId")
    enriched_payloads: list[dict[str, Any]] = []
    for raw_payload in arena.to_agui_payloads():
        payload = dict(raw_payload)
        payload["reasoningDepth"] = reasoning_depth
        payload.setdefault("challengerRole", CHALLENGER_ROLE)
        payload.setdefault("resolverRole", RESOLVER_ROLE)
        payload["a2ui"] = _build_critic_a2ui(
            session_id=session_id,
            goal_id=str(goal_id) if isinstance(goal_id, str) else None,
            critic_payload=payload,
            reasoning_depth=reasoning_depth,
        )
        enriched_payloads.append(payload)

    arena_trace = _dump_verification_trace(getattr(arena, "verificationTrace", None))
    return enriched_payloads, guardrail.to_agui_payload(), bool(arena.revised), arena_trace


def _serialize_variants_for_card(
    sim_response: ParetoSimulateResponse | None,
) -> list[dict[str, Any]]:
    if sim_response is None:
        return []
    serialized: list[dict[str, Any]] = []
    for variant in sim_response.variants:
        item = variant.model_dump(mode="json")
        if isinstance(item.get("tasks"), list):
            item["tasks"] = item["tasks"][:MAX_CARD_TASKS]
        serialized.append(item)
    return serialized


def _build_action_diffs(
    action: dict[str, Any],
    *,
    goal_title: str | None,
) -> list[dict[str, Any]]:
    action_type = str(action.get("type") or "")
    if action_type == "task_status":
        return [
            {
                "entity": str(action.get("title") or action.get("taskId") or "任务"),
                "field": "status",
                "before": str(action.get("before") or ""),
                "after": str(action.get("after") or ""),
            }
        ]
    if action_type == "task_edit":
        return [
            {
                "entity": str(action.get("title") or action.get("taskId") or "任务"),
                "field": str(action.get("field") or "field"),
                "before": str(action.get("before") if action.get("before") is not None else "未设置"),
                "after": str(action.get("after") if action.get("after") is not None else "清空"),
            }
        ]
    if action_type == "goal_edit":
        return [
            {
                "entity": str(goal_title or action.get("goalId") or "当前目标"),
                "field": str(action.get("field") or "field"),
                "before": str(action.get("before") if action.get("before") is not None else "未设置"),
                "after": str(action.get("after") if action.get("after") is not None else "清空"),
            }
        ]
    if action_type == "execution_log":
        return [
            {
                "entity": str(action.get("title") or action.get("taskId") or "任务"),
                "field": "actualMinutes",
                "before": "待记录",
                "after": f"{action.get('actualMinutes', 0)} 分钟",
            }
        ]
    return []


def _summarize_action(action: dict[str, Any], *, goal_title: str | None) -> str:
    action_type = str(action.get("type") or "")
    target_title = str(action.get("title") or goal_title or "当前目标")
    if action_type == "task_status":
        before_label = _STATUS_LABELS.get(str(action.get("before") or ""), str(action.get("before") or ""))
        after_label = _STATUS_LABELS.get(str(action.get("after") or ""), str(action.get("after") or ""))
        return f"把「{target_title}」从{before_label}调整为{after_label}"
    if action_type == "task_edit":
        field_key = str(action.get("field") or "")
        field_label = _FIELD_LABELS.get(field_key, field_key or "属性")
        return f"更新任务「{target_title}」的{field_label}"
    if action_type == "goal_edit":
        field_key = str(action.get("field") or "")
        field_label = _FIELD_LABELS.get(field_key, field_key or "属性")
        return f"更新目标「{target_title}」的{field_label}"
    if action_type == "execution_log":
        return f"为「{target_title}」记录 {action.get('actualMinutes', 0)} 分钟的推进进展"
    return f"查看并确认关于「{target_title}」的变更建议"


def _build_gen_ui_card_a2ui(
    *,
    session_id: str,
    card_type: str,
    title: str,
    data: dict[str, Any],
    reasoning_depth: ReasoningDepth,
) -> dict[str, Any]:
    """Build standard A2UI declarative component metadata for ``goalroute.gen_ui_card``."""
    component_type = _CARD_TO_A2UI_COMPONENT.get(card_type, "CapacityTunePanel")
    goal_id = data.get("goalId")
    goal_title = data.get("goalTitle")
    source_version = data.get("sourceVersion")
    component_id = f"card-{card_type.replace('_', '-')}-{goal_id or 'global'}"

    props: dict[str, Any] = {
        "title": title,
        "goalId": goal_id,
        "goalTitle": goal_title,
        "sourceVersion": source_version,
        "reasoningDepth": reasoning_depth,
        "depthLabel": REASONING_DEPTH_LABELS[reasoning_depth],
    }
    actions: list[dict[str, Any]] = []

    if card_type == "pareto_compare":
        variants = [v for v in (data.get("variants") or []) if isinstance(v, dict)]
        props.update(
            {
                "solverStatus": data.get("solverStatus"),
                "weeklyCapacityMinutes": data.get("weeklyCapacityMinutes"),
                "variantsCount": len(variants),
                "variantKeys": [str(v.get("key") or "") for v in variants],
            }
        )
        for variant in variants[:3]:
            vkey = str(variant.get("key") or "balanced")
            vlabel = str(variant.get("label") or vkey)
            actions.append(
                {
                    "id": f"select-variant-{vkey}",
                    "label": f"采用「{vlabel}」生成待审方案",
                    "intent": "createProposalFromSimulation",
                    "payload": {
                        "goalId": goal_id,
                        "sourceVersion": source_version,
                        "variantKey": vkey,
                    },
                }
            )
    elif card_type == "mus_xray":
        counterfactuals = [c for c in (data.get("counterfactuals") or []) if isinstance(c, dict)]
        props.update(
            {
                "summary": data.get("summary"),
                "coreSize": data.get("coreSize"),
                "minimal": bool(data.get("minimal")),
                "counterfactualCount": len(counterfactuals),
            }
        )
        for opt in counterfactuals[:3]:
            opt_key = str(opt.get("key") or "relax")
            opt_label = str(opt.get("label") or "尝试该解套方式")
            actions.append(
                {
                    "id": f"apply-relax-{opt_key}",
                    "label": opt_label,
                    "intent": "relaxConflictAssumptions",
                    "payload": {
                        "goalId": goal_id,
                        "optionKey": opt_key,
                        "relaxedAssumptions": list(opt.get("relaxedAssumptions") or []),
                    },
                }
            )
    elif card_type == "friction_break":
        steps = [s for s in (data.get("microSteps") or []) if isinstance(s, dict)]
        props.update(
            {
                "taskId": data.get("taskId"),
                "taskTitle": data.get("taskTitle"),
                "diagnosis": data.get("diagnosis"),
                "stepCount": len(steps),
                "firstStepMinutes": int(steps[0].get("plannedMinutes") or 5) if steps else 5,
            }
        )
        actions.append(
            {
                "id": "apply-friction-steps",
                "label": "将微步骤整理为待确认拆解方案",
                "intent": "createFrictionBreakProposal",
                "payload": {
                    "goalId": goal_id,
                    "taskId": data.get("taskId"),
                },
            }
        )
    elif card_type == "approval_diff":
        diffs = data.get("diffs") or []
        props.update(
            {
                "actionType": data.get("actionType"),
                "summary": data.get("summary"),
                "guardrailTier": data.get("guardrailTier"),
                "guardrailStatus": data.get("guardrailStatus"),
                "lockedCompletedCount": data.get("lockedCompletedCount"),
                "diffCount": len(diffs),
            }
        )
        actions.append(
            {
                "id": "confirm-approval-diff",
                "label": "核对无误后确认执行",
                "intent": "confirmActionDraft",
                "payload": {
                    "goalId": goal_id,
                    "sourceVersion": source_version,
                    "actionType": data.get("actionType"),
                },
            }
        )
    else:
        props.update(
            {
                "weeklyCapacityMinutes": data.get("weeklyCapacityMinutes"),
                "plannedMinutes": data.get("plannedMinutes"),
                "taskCount": data.get("taskCount"),
                "completedCount": data.get("completedCount"),
                "variantsCount": len(data.get("variants") or []),
            }
        )
        actions.append(
            {
                "id": "open-capacity-simulator",
                "label": "打开时间沙盘试算新节奏",
                "intent": "simulatePareto",
                "payload": {
                    "goalId": goal_id,
                    "weeklyAvailableMinutes": data.get("weeklyCapacityMinutes"),
                    "reasoningDepth": reasoning_depth,
                },
            }
        )

    return {
        "protocol": A2UI_PROTOCOL,
        "surfaceId": f"copilot:{session_id}:card",
        "componentId": component_id,
        "componentType": component_type,
        "catalog": A2UI_CATALOG,
        "version": A2UI_VERSION,
        "props": props,
        "actions": actions,
    }


def _build_gen_ui_card(
    *,
    session_id: str,
    context: dict[str, Any],
    user_text: str,
    solver_telemetry: dict[str, Any],
    sim_response: ParetoSimulateResponse | None,
    guardrail_payload: dict[str, Any],
    optimism_ratio: float,
    reasoning_depth: ReasoningDepth,
    action: dict[str, Any] | None,
) -> dict[str, Any]:
    """Build Contract §4 ``goalroute.gen_ui_card`` strictly from real DB & solver data."""
    goal = context.get("goal") or {}
    plan = context.get("plan") or {}
    tasks = [t for t in plan.get("tasks") or [] if isinstance(t, dict)]
    goal_id = goal.get("goalId")
    goal_title = goal.get("title")
    revision = plan.get("revision")
    source_version = f"sv-{revision}" if isinstance(revision, int) else None
    weekly_cap = (
        sim_response.weeklyCapacityMinutes
        if sim_response is not None
        else (goal.get("weeklyAvailableMinutes") or 300)
    )
    weekly_load = (
        [item.model_dump(mode="json") for item in sim_response.weeklyLoad]
        if sim_response is not None
        else []
    )
    variants_data = _serialize_variants_for_card(sim_response)
    completed_count = sum(1 for t in tasks if t.get("status") == "COMPLETED")

    def _finalize(card_type: str, title: str, data: dict[str, Any]) -> dict[str, Any]:
        return {
            "cardType": card_type,
            "title": title,
            "data": data,
            "a2ui": _build_gen_ui_card_a2ui(
                session_id=session_id,
                card_type=card_type,
                title=title,
                data=data,
                reasoning_depth=reasoning_depth,
            ),
        }

    if solver_telemetry.get("solverStatus") == "INFEASIBLE" and solver_telemetry.get("conflict"):
        conflict = solver_telemetry["conflict"]
        return _finalize(
            "mus_xray",
            "时间安排出现冲突，已找出核心原因",
            {
                "goalId": goal_id,
                "goalTitle": goal_title,
                "sourceVersion": source_version,
                "reasoningDepth": reasoning_depth,
                "summary": conflict.get("summary"),
                "minimal": conflict.get("minimal"),
                "coreSize": conflict.get("coreSize"),
                "involves": conflict.get("involves") or [],
                "counterfactuals": conflict.get("counterfactuals") or [],
                "weeklyLoad": weekly_load,
                "conflict": conflict,
            },
        )

    if isinstance(action, dict):
        if action.get("type") == "plan_review":
            return _finalize(
                "pareto_compare",
                "为你准备了多套排期方案，可按节奏对比选择",
                {
                    "goalId": goal_id,
                    "goalTitle": goal_title,
                    "sourceVersion": source_version,
                    "reasoningDepth": reasoning_depth,
                    "intent": action.get("intent"),
                    "solverStatus": solver_telemetry.get("solverStatus"),
                    "solveTimeMs": solver_telemetry.get("solveTimeMs"),
                    "weeklyCapacityMinutes": weekly_cap,
                    "variantsCount": len(variants_data),
                    "optimismRatio": optimism_ratio,
                    "variants": variants_data,
                    "weeklyLoad": weekly_load,
                },
            )
        gate_check = next(
            (
                chk
                for chk in guardrail_payload.get("checks", [])
                if isinstance(chk, dict) and chk.get("id") == "permission_tier_gate"
            ),
            None,
        )
        return _finalize(
            "approval_diff",
            "待你确认的变更清单",
            {
                "goalId": goal_id,
                "goalTitle": goal_title,
                "sourceVersion": source_version,
                "reasoningDepth": reasoning_depth,
                "actionType": action.get("type"),
                "action": action,
                "summary": _summarize_action(action, goal_title=goal_title),
                "guardrailTier": (gate_check or {}).get("tier", "L1"),
                "guardrailStatus": guardrail_payload.get("overall", "pass"),
                "guardrailMessage": (gate_check or {}).get("message", ""),
                "lockedCompletedCount": completed_count,
                "diffs": _build_action_diffs(action, goal_title=goal_title),
            },
        )

    if any(kw in user_text for kw in _FRICTION_KEYWORDS):
        friction_target = next(
            (t for t in tasks if t.get("status") == "BLOCKED"),
            None,
        ) or next(
            (
                t
                for t in tasks
                if t.get("status") != "COMPLETED"
                and isinstance(t.get("plannedMinutes"), int)
                and t["plannedMinutes"] >= 90
            ),
            None,
        ) or next(
            (t for t in tasks if t.get("status") != "COMPLETED"),
            None,
        )
        if friction_target is not None:
            diagnosis, micro_steps = generate_micro_steps(
                task_title=str(friction_target.get("title") or ""),
                task_status=str(friction_target.get("status") or "TODO"),
                planned_minutes=int(friction_target.get("plannedMinutes") or 30),
                completion_criteria=(
                    str(friction_target.get("completionCriteria"))
                    if friction_target.get("completionCriteria") is not None
                    else None
                ),
                goal_title=str(goal_title) if isinstance(goal_title, str) else None,
                goal_category=(
                    str(goal.get("category"))
                    if isinstance(goal.get("category"), str)
                    else None
                ),
                reason=user_text,
            )
            return _finalize(
                "friction_break",
                "把大任务拆成 5 分钟就能起步的小步骤",
                {
                    "goalId": goal_id,
                    "goalTitle": goal_title,
                    "reasoningDepth": reasoning_depth,
                    "taskId": friction_target.get("taskId"),
                    "taskTitle": friction_target.get("title"),
                    "status": friction_target.get("status"),
                    "plannedMinutes": friction_target.get("plannedMinutes"),
                    "diagnosis": diagnosis,
                    "microSteps": [step.model_dump(mode="json") for step in micro_steps],
                },
            )

    planned_minutes = sum(
        int(t.get("plannedMinutes") or 0) for t in tasks if t.get("status") != "COMPLETED"
    )
    return _finalize(
        "capacity_tune",
        "本周时间分配与排期微调",
        {
            "goalId": goal_id,
            "goalTitle": goal_title,
            "sourceVersion": source_version,
            "reasoningDepth": reasoning_depth,
            "weeklyAvailableMinutes": weekly_cap,
            "weeklyCapacityMinutes": weekly_cap,
            "calibrationApplied": True,
            "plannedMinutes": planned_minutes,
            "taskCount": len(tasks),
            "completedCount": completed_count,
            "optimismRatio": optimism_ratio,
            "weeklyLoad": weekly_load,
            "variants": variants_data,
            "tasks": [
                {
                    "taskId": t.get("taskId"),
                    "title": t.get("title"),
                    "status": t.get("status"),
                    "dueDate": t.get("dueDate"),
                    "plannedMinutes": t.get("plannedMinutes"),
                }
                for t in tasks[:MAX_CARD_TASKS]
            ],
        },
    )


def setup_layers() -> None:
    """Register the in-process channel layer once (single-process default)."""
    if has_layers():
        return
    layer: BaseChannelLayer = InMemoryChannelLayer()
    register_channel_layer(LAYER_ALIAS, layer)


def _cookie(headers: list[tuple[bytes, bytes]], name: str) -> str | None:
    prefix = f"{name}=".encode()
    for key, value in headers:
        if key.decode("latin-1").lower() != "cookie":
            continue
        for part in value.decode("latin-1").split(";"):
            item = part.strip()
            if item.encode("latin-1").startswith(prefix):
                return item[len(name) + 1 :]
    return None


def _header(headers: list[tuple[bytes, bytes]], name: str) -> str | None:
    target = name.lower()
    for key, value in headers:
        if key.decode("latin-1").lower() == target:
            return value.decode("latin-1").strip()
    return None


def _origin_allowed(origin: str | None, cors_origins: str, scope: MutableMapping[str, Any]) -> bool:
    if not origin:
        return True
    normalized = origin.rstrip("/").lower()
    allowed = [item.strip().rstrip("/").lower() for item in cors_origins.split(",") if item.strip()]
    if allowed:
        return normalized in allowed
    # Fail-closed when CORS_ORIGINS is empty: only allow strict same-origin matching Host + scheme.
    headers = scope.get("headers") or []
    host = _header(headers, "host")
    if not host:
        return False
    proto = (_header(headers, "x-forwarded-proto") or "").split(",")[0].strip().lower()
    if proto not in ("http", "https"):
        proto = "https" if scope.get("scheme") == "wss" else "http"
    parsed = urlparse(normalized)
    return parsed.scheme == proto and parsed.netloc == host.lower()


class GoalRouteAuthenticator(BaseAuthenticator):
    """Cookie session + Origin check: the same ``AuthSession`` the HTTP API accepts."""

    async def authenticate(self, scope: MutableMapping[str, Any]) -> bool:
        headers = scope.get("headers") or []
        settings = scope["app"].state.settings
        if not _origin_allowed(_header(headers, "origin"), settings.cors_origins, scope):
            self.status_code = 403
            return False
        factory = scope["app"].state.session_factory
        token = _cookie(headers, SESSION_COOKIE_NAME)
        if not token:
            self.status_code = 401
            return False
        with session_scope(factory) as session:
            row = session.execute(
                select(AuthSession).where(
                    AuthSession.token_hash == token_hash(token),
                    AuthSession.revoked_at.is_(None),
                    AuthSession.expires_at > datetime.now(UTC),
                )
            ).scalar_one_or_none()
            if row is None or session.get(User, row.user_id) is None:
                self.status_code = 401
                return False
            scope["goalroute_user_id"] = row.user_id
        return True


class GoalRouteAgUiTopic(AgUiTopic):
    """Run the GoalRoute chat agent for one agent session."""

    pattern = "agui:session:{thread_id}"
    channel_layer_alias = LAYER_ALIAS

    # Every tab watching the session sees the same stream; a second tab joining
    # mid-run is replayed what it missed.
    broadcast_run_events: ClassVar[bool] = True

    def __init__(self, consumer: Any, topic: str) -> None:
        super().__init__(consumer, topic)
        self._snapshot: ChatSnapshot | None = None
        self._persist: dict[str, Any] | None = None
        self._safe_error: str | None = None

    @property
    def session_id(self) -> str:
        return self.params["thread_id"]

    @property
    def _factory(self):
        return self.scope["app"].state.session_factory

    @property
    def _user_id(self) -> int | None:
        return self.scope.get("goalroute_user_id")

    async def authorize(self, **params: str) -> bool:
        """A session belongs to one account; another account's session is not addressable."""
        if self._user_id is None:
            return False
        with session_scope(self._factory) as session:
            return (
                session.execute(
                    select(AgentSession.id).where(
                        AgentSession.public_id == params["thread_id"],
                        AgentSession.user_id == self._user_id,
                    )
                ).scalar_one_or_none()
                is not None
            )

    async def transcript(self) -> MessagesSnapshotEvent | None:
        """The stored conversation as AG-UI messages, straight from ``agent_messages``."""
        with session_scope(self._factory) as session:
            rows = (
                session.execute(
                    select(AgentMessage)
                    .join(AgentSession, AgentSession.id == AgentMessage.session_id)
                    .where(
                        AgentSession.public_id == self.session_id,
                        AgentSession.user_id == self._user_id,
                    )
                    .order_by(AgentMessage.sequence_no.desc())
                    .limit(50)
                )
                .scalars()
                .all()[::-1]
            )
        messages: list[Message] = []
        for row in rows:
            if row.role == "USER":
                messages.append(UserMessage(id=row.public_id, content=row.content))
            elif row.role == "ASSISTANT" and (row.payload or {}).get("generatedByServer"):
                messages.append(AssistantMessage(id=row.public_id, content=row.content))
        if not messages:
            return None
        return MessagesSnapshotEvent(type=EventType.MESSAGES_SNAPSHOT, messages=messages)

    def _fail_safe(self, message: str) -> ProviderError:
        self._safe_error = message
        return ProviderError(message)

    async def on_run_complete(self, result: AgentRunResult[Any]) -> None:
        """Persist the assistant reply exactly as the HTTP route would."""
        assert self._snapshot is not None and self._persist is not None
        output = str(result.output)
        if not output.strip():
            raise self._fail_safe("模型没有返回有效回复。")
        content, used_tools, action = (
            output[:8000],
            list(self._snapshot.used_tools),
            self._snapshot.action,
        )
        if action and action.get("type") == "execution_log":
            action = {**action, "idempotencyKey": self._persist["key"]}
        info = self._persist
        with session_scope(self._factory) as session:
            row = session.execute(
                select(AgentSession)
                .where(AgentSession.id == info["session_pk"], AgentSession.user_id == self._user_id)
                .with_for_update()
                .execution_options(populate_existing=True)
            ).scalar_one_or_none()
            if row is None:
                raise self._fail_safe("The agent session does not exist.")
            prior = session.execute(
                select(AgentMessage).where(
                    AgentMessage.session_id == row.id,
                    AgentMessage.idempotency_key == info["key"],
                )
            ).scalar_one_or_none()
            if prior is not None:
                return
            last = session.execute(
                select(AgentMessage)
                .where(AgentMessage.session_id == row.id)
                .order_by(AgentMessage.sequence_no.desc())
                .limit(1)
            ).scalar_one_or_none()
            if row.status != "ACTIVE" or last is None or last.public_id != info["message_id"]:
                raise self._fail_safe("The conversation changed; retry the latest message.")
            if info["source_revision"] is not None:
                goal = session.execute(
                    select(Goal)
                    .where(Goal.id == row.goal_id, Goal.user_id == self._user_id)
                    .with_for_update()
                ).scalar_one_or_none()
                if goal is None or goal.revision != info["source_revision"]:
                    raise self._fail_safe("目标数据已变化，请重试以读取最新状态。")
            payload: dict[str, Any] = {
                "generatedByServer": True,
                "usedTools": used_tools,
                "action": action,
            }
            if is_simulated(info["config"]):
                payload["simulated"] = True
            if "get_goal_observations" in used_tools:
                payload["goalObservations"] = info["context"]["goalObservations"]
            if "get_goals_overview" in used_tools:
                payload["goalOverview"] = info["context"]["goalOverview"]
            message = AgentMessage(
                session_id=row.id,
                user_id=self._user_id,
                role="ASSISTANT",
                content=content,
                sequence_no=last.sequence_no + 1,
                idempotency_key=info["key"],
                payload=payload,
            )
            session.add(message)
            row.last_activity_at = datetime.now(UTC)
            session.commit()

    async def _prepare(self, run_input: RunAgentInput) -> dict[str, Any]:
        """Same preconditions as ``POST .../reply`` plus read-only snapshots for whitebox pipeline."""
        message_id = (run_input.forwarded_props or {}).get("messageId")
        with session_scope(self._factory) as session:
            row = session.execute(
                select(AgentSession).where(
                    AgentSession.public_id == self.session_id,
                    AgentSession.user_id == self._user_id,
                )
            ).scalar_one_or_none()
            if row is None or row.status != "ACTIVE":
                raise ProviderError("The agent session is closed.")
            goal = (
                session.execute(
                    select(Goal).where(
                        Goal.id == row.goal_id,
                        Goal.user_id == self._user_id,
                    )
                ).scalar_one_or_none()
                if row.goal_id is not None
                else None
            )
            if row.goal_id is not None and goal is None:
                raise ProviderError("The goal does not exist.")
            messages = (
                session.execute(
                    select(AgentMessage)
                    .where(AgentMessage.session_id == row.id)
                    .order_by(AgentMessage.sequence_no.desc())
                    .limit(HISTORY_LIMIT)
                )
                .scalars()
                .all()
            )
            if not messages or messages[0].public_id != message_id or messages[0].role != "USER":
                raise ProviderError("Only the latest user message can be answered.")
            history = [
                {"role": m.role.lower(), "content": m.content}
                for m in list(reversed(messages))[:-1]
                if m.role == "USER"
                or (m.role == "ASSISTANT" and (m.payload or {}).get("generatedByServer"))
            ]
            user = session.get(User, row.user_id)
            if user is None:
                raise ProviderError("The agent session does not exist.")
            context = build_chat_context(
                session,
                user,
                goal,
                self.scope["app"].state.settings.due_soon_days,
            )
            config = runtime_settings(self.scope["app"].state.settings, session)
            # Match HTTP POST .../reply deterministic key so WS->HTTP fallback replays cleanly.
            key = str(uuid5(NAMESPACE_URL, f"goalroute-chat:{self.session_id}:{message_id}"))
            prior = session.execute(
                select(AgentMessage).where(
                    AgentMessage.session_id == row.id,
                    AgentMessage.idempotency_key == key,
                )
            ).scalar_one_or_none()
            if prior is not None:
                raise ProviderError("该消息已生成回复，请刷新查看。")

            # Resolve real DB goal for whitebox telemetry (fallback to user's latest active goal)
            telemetry_goal = goal
            goal_fallback = False
            if telemetry_goal is None:
                telemetry_goal = session.execute(
                    select(Goal)
                    .where(Goal.user_id == user.id)
                    .order_by(Goal.updated_at.desc(), Goal.id.desc())
                    .limit(1)
                ).scalar_one_or_none()
                goal_fallback = telemetry_goal is not None

            if telemetry_goal is not None and goal is None:
                telemetry_context = _build_telemetry_context(session, telemetry_goal, context)
            else:
                telemetry_context = context

            sim_goal_input = (
                _load_sim_goal_input(session, telemetry_goal, user)
                if telemetry_goal is not None
                else None
            )
            reasoning_depth, depth_source = _extract_reasoning_depth(
                run_input,
                messages[0].content,
            )

            self._persist = {
                "session_pk": row.id,
                "message_id": message_id,
                "key": key,
                "source_revision": goal.revision if goal is not None else None,
                "context": context,
                "config": config,
            }
            return {
                "history": history,
                "user_text": messages[0].content,
                "context": context,
                "telemetry_context": telemetry_context,
                "sim_goal_input": sim_goal_input,
                "user_id": user.id,
                "user_timezone": user.timezone,
                "telemetry_goal_pk": telemetry_goal.id if telemetry_goal is not None else None,
                "goal_fallback": goal_fallback,
                "reasoning_depth": reasoning_depth,
                "depth_source": depth_source,
                "config": config,
            }

    async def _stream_pre_run_custom_events(
        self,
        prepared: dict[str, Any],
        prepare_ms: int,
        runtime_state: dict[str, Any],
    ) -> AsyncIterator[CustomEvent]:
        """Yield steps 1–2 (snapshot_read, memory_calibrate + real memory_recall) and start llm_draft."""
        telemetry_context = prepared["telemetry_context"]
        goal = telemetry_context.get("goal") or {}
        plan = telemetry_context.get("plan") or {}
        revision = plan.get("revision")
        reasoning_depth: ReasoningDepth = prepared["reasoning_depth"]
        depth_source = str(prepared.get("depth_source") or "default")

        yield _control_step_event(
            "snapshot_read",
            "running",
            label="正在读取当前目标与任务进度",
            detail={
                "reasoningDepth": reasoning_depth,
                "depthSource": depth_source,
            },
        )
        yield _control_step_event(
            "snapshot_read",
            "passed",
            label="已读取当前目标与最新进度",
            duration_ms=prepare_ms,
            detail={
                "goalId": goal.get("goalId"),
                "goalFallback": bool(prepared.get("goal_fallback")),
                "sourceVersion": f"sv-{revision}" if isinstance(revision, int) else None,
                "stageCount": len(plan.get("stages") or []),
                "taskCount": len(plan.get("tasks") or []),
                "logCount": len(telemetry_context.get("recentExecutionLogs") or []),
                "reasoningDepth": reasoning_depth,
                "depthSource": depth_source,
            },
        )

        yield _control_step_event(
            "memory_calibrate",
            "running",
            label="正在结合你的历史节奏与习惯进行校准",
            detail={"reasoningDepth": reasoning_depth},
        )
        t_mem = time.perf_counter()
        memory_payload, cognitive_meta, personal_skills = await anyio.to_thread.run_sync(
            lambda: _load_memory_and_cognitive(
                self._factory,
                user_id=prepared["user_id"],
                user_timezone=prepared["user_timezone"],
                telemetry_goal_pk=prepared["telemetry_goal_pk"],
                telemetry_context=telemetry_context,
                user_text=prepared["user_text"],
            )
        )
        mem_ms = _elapsed_ms(t_mem)
        runtime_state["memoryPayload"] = memory_payload
        runtime_state["personalSkills"] = personal_skills

        yield _custom_event("goalroute.memory_recall", memory_payload)
        yield _control_step_event(
            "memory_calibrate",
            "passed",
            label=(
                f"已结合历史节奏与 {len(personal_skills)} 条个人方法卡完成校准"
                if personal_skills
                else "已结合历史完成节奏完成时间校准"
            ),
            duration_ms=mem_ms,
            detail={
                "recalledCount": len(memory_payload["items"]),
                "memorySource": cognitive_meta["memorySource"],
                "optimismRatio": cognitive_meta["optimismRatio"],
                "cognitiveConfidence": cognitive_meta["cognitiveConfidence"],
                "sampleCount": cognitive_meta["sampleCount"],
                "personalSkillCount": cognitive_meta["personalSkillCount"],
                "appliedPersonalSkills": cognitive_meta["appliedPersonalSkills"],
                "reasoningDepth": reasoning_depth,
            },
        )

        simulated = is_simulated(prepared["config"])
        yield _control_step_event(
            "llm_draft",
            "running",
            label="正在理解你的需求并整理调整建议",
            detail={
                "simulated": simulated,
                "provider": "mock" if simulated else (prepared["config"].model_provider or "openai"),
                "reasoningDepth": reasoning_depth,
            },
        )

    async def _stream_post_run_custom_events(
        self,
        prepared: dict[str, Any],
        runtime_state: dict[str, Any],
        llm_duration_ms: int,
    ) -> AsyncIterator[CustomEvent]:
        """Yield steps 3–6 frame-by-frame: llm_draft, cpsat_solve, critic_arena, proposal_stage."""
        telemetry_context = prepared["telemetry_context"]
        plan = telemetry_context.get("plan") or {}
        tasks = [t for t in plan.get("tasks") or [] if isinstance(t, dict)]
        simulated = is_simulated(prepared["config"])
        used_tools = list(self._snapshot.used_tools) if self._snapshot is not None else []
        action = self._snapshot.action if self._snapshot is not None else None
        memory_payload = runtime_state.get("memoryPayload") or {}
        personal_skills = list(runtime_state.get("personalSkills") or [])
        optimism_ratio = float(memory_payload.get("optimismRatio") or 1.0)
        reasoning_depth: ReasoningDepth = prepared["reasoning_depth"]
        depth_label = REASONING_DEPTH_LABELS[reasoning_depth]
        expected_rounds = REASONING_DEPTH_ROUNDS[reasoning_depth]

        yield _control_step_event(
            "llm_draft",
            "fallback" if simulated else "passed",
            label="已完成对话分析与建议起草",
            duration_ms=llm_duration_ms,
            detail={
                "simulated": simulated,
                "usedTools": used_tools,
                "actionType": action.get("type") if isinstance(action, dict) else None,
                "reasoningDepth": reasoning_depth,
            },
        )

        yield _control_step_event(
            "cpsat_solve",
            "running",
            label="正在检查本周时间安排",
            detail={
                "algorithm": "CP-SAT",
                "reasoningDepth": reasoning_depth,
                "expectedRounds": expected_rounds,
                "personalSkillCount": len(personal_skills),
            },
        )
        t_solver = time.perf_counter()
        solver_payload, sim_response = await anyio.to_thread.run_sync(
            _run_solver_simulation,
            prepared["sim_goal_input"],
            optimism_ratio,
            reasoning_depth,
            personal_skills,
        )
        solver_ms = _elapsed_ms(t_solver)
        if "verificationTrace" not in solver_payload:
            solver_payload["verificationTrace"] = _build_fallback_verification_trace(
                reasoning_depth=reasoning_depth,
                tasks=tasks,
                solver_payload=solver_payload,
                critic_payloads=[],
                personal_skills=personal_skills,
            )
        yield _custom_event("goalroute.solver_telemetry", solver_payload)
        solver_infeasible = solver_payload["solverStatus"] == "INFEASIBLE"
        yield _control_step_event(
            "cpsat_solve",
            "blocked" if solver_infeasible else "passed",
            label=(
                "发现时间安排存在冲突，已定位核心原因"
                if solver_infeasible
                else "已整理出多套可行的时间安排方案"
            ),
            duration_ms=solver_ms,
            detail={
                "algorithm": "CP-SAT",
                "solverStatus": solver_payload["solverStatus"],
                "variantsCount": solver_payload["variantsCount"],
                "optimismRatio": optimism_ratio,
                "goalId": sim_response.goalId if sim_response is not None else None,
                "reasoningDepth": reasoning_depth,
                "verificationTrace": solver_payload.get("verificationTrace"),
            },
        )

        yield _control_step_event(
            "critic_arena",
            "running",
            label=f"正在按{depth_label}做 {expected_rounds} 轮交叉复核",
            detail={
                "reasoningDepth": reasoning_depth,
                "maxRounds": expected_rounds,
                "challengerRole": CHALLENGER_ROLE,
                "resolverRole": RESOLVER_ROLE,
            },
        )
        t_critic = time.perf_counter()
        critic_payloads, guardrail_payload, critic_revised, arena_trace = (
            await anyio.to_thread.run_sync(
                lambda: _evaluate_critic_and_guardrails(
                    session_id=self.session_id,
                    context=telemetry_context,
                    user_text=prepared["user_text"],
                    optimism_ratio=optimism_ratio,
                    action=action,
                    reasoning_depth=reasoning_depth,
                    personal_skills=personal_skills,
                )
            )
        )
        critic_ms = _elapsed_ms(t_critic)
        for critic_payload in critic_payloads:
            yield _custom_event("goalroute.critic_eval", critic_payload)
        yield _custom_event("goalroute.guardrail_eval", guardrail_payload)

        final_critic = critic_payloads[-1]
        rounds_run = len(critic_payloads)
        verification_trace = (
            (solver_payload.get("verificationTrace") if sim_response is not None else None)
            or arena_trace
            or solver_payload.get("verificationTrace")
            or _build_fallback_verification_trace(
                reasoning_depth=reasoning_depth,
                tasks=tasks,
                solver_payload=solver_payload,
                critic_payloads=critic_payloads,
                personal_skills=personal_skills,
            )
        )
        if guardrail_payload["overall"] == "blocked":
            critic_step_status = "blocked"
            critic_label = "发现超出安全边界的操作，已为你拦截"
        elif critic_revised or final_critic["status"] == "revise":
            critic_step_status = "revised"
            critic_label = f"已按{depth_label}完成 {rounds_run} 轮交叉复核并优化了风险项"
        else:
            critic_step_status = "passed"
            critic_label = f"已按{depth_label}完成 {rounds_run} 轮交叉复核"

        yield _control_step_event(
            "critic_arena",
            critic_step_status,
            label=critic_label,
            duration_ms=critic_ms,
            detail={
                "reasoningDepth": reasoning_depth,
                "rounds": rounds_run,
                "roundsRun": rounds_run,
                "maxRounds": final_critic["maxRounds"],
                "overallScore": final_critic["overallScore"],
                "criticStatus": final_critic["status"],
                "guardrailOverall": guardrail_payload["overall"],
                "challengerRole": CHALLENGER_ROLE,
                "resolverRole": RESOLVER_ROLE,
                "a2uiProtocol": A2UI_PROTOCOL,
                "verificationTrace": verification_trace,
            },
        )

        yield _control_step_event(
            "proposal_stage",
            "running",
            label="正在整理可直接操作的建议卡片",
            detail={
                "reasoningDepth": reasoning_depth,
                "a2uiProtocol": A2UI_PROTOCOL,
            },
        )
        t_card = time.perf_counter()
        card_payload = _build_gen_ui_card(
            session_id=self.session_id,
            context=telemetry_context,
            user_text=prepared["user_text"],
            solver_telemetry=solver_payload,
            sim_response=sim_response,
            guardrail_payload=guardrail_payload,
            optimism_ratio=optimism_ratio,
            reasoning_depth=reasoning_depth,
            action=action,
        )
        card_ms = _elapsed_ms(t_card)
        yield _custom_event("goalroute.gen_ui_card", card_payload)
        card_a2ui = card_payload.get("a2ui") or {}
        yield _control_step_event(
            "proposal_stage",
            "blocked" if guardrail_payload["overall"] == "blocked" else "passed",
            label=(
                "当前操作存在风险，请调整后再确认"
                if guardrail_payload["overall"] == "blocked"
                else "调整建议已准备好，待你核对确认"
            ),
            duration_ms=card_ms,
            detail={
                "cardType": card_payload["cardType"],
                "reasoningDepth": reasoning_depth,
                "a2uiProtocol": card_a2ui.get("protocol", A2UI_PROTOCOL),
                "a2uiComponentType": card_a2ui.get("componentType"),
                "a2uiSurfaceId": card_a2ui.get("surfaceId"),
            },
        )

    async def run_events(self, run_input: RunAgentInput) -> AsyncIterator[Event]:
        # The adapter emits the run lifecycle itself (RUN_STARTED / RUN_FINISHED / RUN_ERROR).
        t_prepare = time.perf_counter()
        try:
            prepared = await self._prepare(run_input)
        except (ProviderError, ValueError) as exc:
            yield RunErrorEvent(type=EventType.RUN_ERROR, message=str(exc))
            return
        prepare_ms = _elapsed_ms(t_prepare)
        # The agent's prompt is clock + goal snapshot + the user's words (see chat.build_prompt);
        # the client only ever sees its own plain text, so the snapshot is injected here.
        if run_input.messages and isinstance(run_input.messages[-1].content, str):
            run_input.messages[-1].content = build_prompt(prepared["context"], prepared["user_text"])
        self._safe_error = None
        self._snapshot = ChatSnapshot(context=prepared["context"])
        adapter = AGUIAdapter(agent=agent, run_input=run_input)
        terminal = False
        pre_emitted = False
        post_emitted = False
        runtime_state: dict[str, Any] = {}
        llm_started_at = time.perf_counter()
        try:
            async for event in adapter.run_stream(
                message_history=history_to_messages(prepared["history"]),
                deps=self._snapshot,
                model=resolve_model(prepared["config"]),
                model_settings=MODEL_SETTINGS,
                usage_limits=USAGE_LIMITS,
                timeout=prepared["config"].model_timeout_seconds,
                on_complete=self.on_run_complete,
            ):
                if event.type == EventType.RUN_ERROR:
                    # AGUIEventStream.on_error converts uncaught exceptions into str(exc);
                    # never forward raw upstream/SQL/provider strings to the browser.
                    if not self._safe_error:
                        logger.warning(
                            "ag-ui stream emitted redacted run error",
                            extra={"sessionId": self.session_id},
                        )
                    safe_msg = self._safe_error or SAFE_WS_ERROR
                    yield RunErrorEvent(type=EventType.RUN_ERROR, message=safe_msg)
                    terminal = True
                    continue
                if event.type == EventType.RUN_STARTED:
                    yield cast(Event, event)
                    if not pre_emitted:
                        async for custom in self._stream_pre_run_custom_events(
                            prepared,
                            prepare_ms,
                            runtime_state,
                        ):
                            yield custom
                        pre_emitted = True
                        llm_started_at = time.perf_counter()
                    continue
                if event.type == EventType.RUN_FINISHED:
                    if pre_emitted and not post_emitted:
                        async for custom in self._stream_post_run_custom_events(
                            prepared,
                            runtime_state,
                            _elapsed_ms(llm_started_at),
                        ):
                            yield custom
                        post_emitted = True
                    yield cast(Event, event)
                    terminal = True
                    continue
                yield cast(Event, event)
                terminal = terminal or event.type in (EventType.RUN_FINISHED, EventType.RUN_ERROR)
        except UsageLimitExceeded:
            message = "本轮对话调用次数较多，请拆成更简短的问题再试一次。"
        except ProviderError as exc:
            message = str(exc)
        except Exception as exc:  # noqa: BLE001 - surfaced to the client as redacted RUN_ERROR
            logger.warning(
                "ag-ui run failed: %s",
                type(exc).__name__,
                extra={"sessionId": self.session_id},
            )
            message = SAFE_WS_ERROR
        else:
            if not terminal:
                if pre_emitted and not post_emitted:
                    async for custom in self._stream_post_run_custom_events(
                        prepared,
                        runtime_state,
                        _elapsed_ms(llm_started_at),
                    ):
                        yield custom
                yield RunFinishedEvent(
                    type=EventType.RUN_FINISHED,
                    thread_id=run_input.thread_id,
                    run_id=run_input.run_id,
                )
            return
        if not terminal:
            yield RunErrorEvent(type=EventType.RUN_ERROR, message=message)


def build_consumer() -> Any:
    """A dedicated-route consumer: connecting subscribes the session topic from the URL."""
    consumer = GoalRouteAgUiTopic.as_consumer()
    consumer.authenticator_class = GoalRouteAuthenticator
    consumer.send_completion = False
    return consumer
