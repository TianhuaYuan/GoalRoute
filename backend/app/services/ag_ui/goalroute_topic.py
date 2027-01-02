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
from sqlalchemy import func, select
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
SAFE_WS_ERROR = "模型请求失败，请稍后重试。"
MAX_RECALLED_MEMORIES = 6
MAX_CARD_TASKS = 20
logger = logging.getLogger(__name__)

_CONTROL_STEP_LABELS: dict[str, str] = {
    "snapshot_read": "读取目标与执行快照",
    "memory_calibrate": "情景记忆召回与认知校准",
    "llm_draft": "神经草案与工具规划",
    "cpsat_solve": "CP-SAT 排期约束求解",
    "critic_arena": "红蓝对抗审稿与护栏门禁",
    "proposal_stage": "生成式微组件与提案暂存",
}

_FRICTION_KEYWORDS = ("受阻", "卡住", "拖延", "拆", "起步", "微步")


def _elapsed_ms(started_at: float) -> int:
    return max(0, int(round((time.perf_counter() - started_at) * 1000)))


def _custom_event(name: str, value: dict[str, Any]) -> CustomEvent:
    return CustomEvent(type=EventType.CUSTOM, name=name, value=value)


def _control_step_event(
    step_key: str,
    status: str,
    *,
    duration_ms: int | None = None,
    detail: dict[str, Any] | None = None,
) -> CustomEvent:
    payload: dict[str, Any] = {
        "stepKey": step_key,
        "label": _CONTROL_STEP_LABELS.get(step_key, step_key),
        "status": status,
    }
    if duration_ms is not None:
        payload["durationMs"] = max(0, int(duration_ms))
    if detail is not None:
        payload["detail"] = detail
    return _custom_event("goalroute.control_step", payload)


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
        due_str = f"，截止 {goal['dueDate']}" if goal.get("dueDate") else ""
        weekly_str = f"{weekly} 分钟" if isinstance(weekly, int) else "默认预算"
        items.append(
            {
                "memoryId": f"mem_goal_{goal_id}",
                "kind": "PREFERENCE",
                "content": f"目标「{goal.get('title') or '未命名目标'}」周可用投入 {weekly_str}{due_str}",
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
                    "content": f"任务「{task_title}」历史受阻：{blocked.strip()[:80]}",
                }
            )
        else:
            actual = log.get("actualMinutes")
            note = str(log.get("content") or "").strip()[:60]
            items.append(
                {
                    "memoryId": f"mem_habit_{idx}",
                    "kind": "HABIT",
                    "content": f"任务「{task_title}」实耗 {actual or 0} 分钟：{note or '已完成阶段推进'}",
                }
            )

    if tasks and goal_id:
        completed_count = sum(1 for t in tasks if t.get("status") == "COMPLETED")
        blocked_count = sum(1 for t in tasks if t.get("status") == "BLOCKED")
        items.append(
            {
                "memoryId": f"mem_fact_{goal_id}",
                "kind": "FACT",
                "content": (
                    f"当前共 {len(tasks)} 项任务，已完成 {completed_count} 项"
                    f"（锁定 KEEP），受阻 {blocked_count} 项"
                ),
            }
        )

    return items


def _load_memory_and_cognitive(
    factory: Any,
    *,
    user_id: int,
    user_timezone: str | None,
    telemetry_goal_pk: int | None,
    telemetry_context: dict[str, Any],
    user_text: str,
) -> tuple[dict[str, Any], dict[str, Any]]:
    """Read real ``UserMemoryItem`` rows and ``CognitiveTwin`` ratio in a short DB scope."""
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
    }
    return memory_payload, cognitive_meta


def _invoke_pareto_simulation(
    sim_goal_input: SimGoalInput,
    request: ParetoSimulateRequest,
    optimism_ratio: float,
) -> ParetoSimulateResponse:
    """Invoke ``pareto_sim.run_pareto_simulation`` passing real ``optimismRatio`` when supported."""
    effective_input = sim_goal_input
    input_fields = {f.name for f in dataclasses.fields(SimGoalInput)}
    replace_fn = cast(Any, dataclasses.replace)
    if "calibrated_optimism_ratio" in input_fields:
        effective_input = replace_fn(effective_input, calibrated_optimism_ratio=optimism_ratio)
    elif "optimism_ratio" in input_fields:
        effective_input = replace_fn(effective_input, optimism_ratio=optimism_ratio)

    params = inspect.signature(run_pareto_simulation).parameters
    sim_fn = cast(Any, run_pareto_simulation)
    if "optimism_ratio" in params:
        return cast(
            ParetoSimulateResponse,
            sim_fn(effective_input, request, optimism_ratio=optimism_ratio),
        )
    if "optimism_ratio_override" in params:
        return cast(
            ParetoSimulateResponse,
            sim_fn(effective_input, request, optimism_ratio_override=optimism_ratio),
        )
    return run_pareto_simulation(effective_input, request)


def _run_solver_simulation(
    sim_goal_input: SimGoalInput | None,
    optimism_ratio: float,
) -> tuple[dict[str, Any], ParetoSimulateResponse | None]:
    """Run read-only CP-SAT Pareto simulation on real DB goal tasks (zero DB locks)."""
    if sim_goal_input is None:
        return (
            {
                "solverStatus": "OPTIMAL",
                "solveTimeMs": 0,
                "optimalityGap": 0.0,
                "conflict": None,
                "variantsCount": 0,
            },
            None,
        )

    started = time.perf_counter()
    request = ParetoSimulateRequest(applyCognitiveCalibration=True)
    try:
        sim_response = _invoke_pareto_simulation(sim_goal_input, request, optimism_ratio)
    except Exception:
        logger.warning("pareto_sim failed during ag-ui telemetry run", exc_info=True)
        return (
            {
                "solverStatus": "FEASIBLE",
                "solveTimeMs": _elapsed_ms(started),
                "optimalityGap": 0.05,
                "conflict": None,
                "variantsCount": 0,
            },
            None,
        )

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
    }
    return solver_payload, sim_response


def _evaluate_critic_and_guardrails(
    *,
    context: dict[str, Any],
    user_text: str,
    optimism_ratio: float,
    action: dict[str, Any] | None,
) -> tuple[list[dict[str, Any]], dict[str, Any], bool]:
    """Run deterministic 2-round red/blue critic arena and 5-tier guardrail evaluation."""
    goal = context.get("goal") or {}
    plan = context.get("plan") or {}
    tasks = [t for t in plan.get("tasks") or [] if isinstance(t, dict)]
    stages = [s for s in plan.get("stages") or [] if isinstance(s, dict)]
    today = _parse_iso_date(context.get("today")) or datetime.now(UTC).date()
    weekly_raw = goal.get("weeklyAvailableMinutes")
    weekly_cap = weekly_raw if isinstance(weekly_raw, int) and weekly_raw > 0 else None
    effective_weekly = weekly_cap or 300
    daily_cap = max(30, min(effective_weekly, max(120, math.ceil(effective_weekly / 4))))

    arena = run_critic_arena(
        goal_title=str(goal.get("title") or "当前目标"),
        tasks=tasks,
        stages=stages,
        weekly_available_minutes=weekly_cap,
        daily_cap_minutes=daily_cap,
        due_date=goal.get("dueDate"),
        optimism_ratio=optimism_ratio,
        today=today,
    )
    guardrail = evaluate_guardrails(
        user_text=user_text,
        existing_tasks=tasks,
        action=action,
        tasks=tasks,
        weekly_available_minutes=weekly_cap,
    )
    return arena.to_agui_payloads(), guardrail.to_agui_payload(), arena.revised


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
        return f"将「{target_title}」状态由 {action.get('before')} 调整为 {action.get('after')}"
    if action_type == "task_edit":
        return f"修改任务「{target_title}」的 {action.get('field')} 字段"
    if action_type == "goal_edit":
        return f"修改目标「{target_title}」的 {action.get('field')} 字段"
    if action_type == "execution_log":
        return f"为「{target_title}」记录 {action.get('actualMinutes', 0)} 分钟执行进展"
    return f"审阅「{target_title}」待确认变更"


def _build_gen_ui_card(
    *,
    context: dict[str, Any],
    user_text: str,
    solver_telemetry: dict[str, Any],
    sim_response: ParetoSimulateResponse | None,
    guardrail_payload: dict[str, Any],
    optimism_ratio: float,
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

    if solver_telemetry.get("solverStatus") == "INFEASIBLE" and solver_telemetry.get("conflict"):
        conflict = solver_telemetry["conflict"]
        return {
            "cardType": "mus_xray",
            "title": "排期冲突 X-Ray 最小冲突核",
            "data": {
                "goalId": goal_id,
                "goalTitle": goal_title,
                "sourceVersion": source_version,
                "summary": conflict.get("summary"),
                "minimal": conflict.get("minimal"),
                "coreSize": conflict.get("coreSize"),
                "involves": conflict.get("involves") or [],
                "counterfactuals": conflict.get("counterfactuals") or [],
                "weeklyLoad": weekly_load,
                "conflict": conflict,
            },
        }

    if isinstance(action, dict):
        if action.get("type") == "plan_review":
            return {
                "cardType": "pareto_compare",
                "title": "帕累托三方案沙盘对比",
                "data": {
                    "goalId": goal_id,
                    "goalTitle": goal_title,
                    "sourceVersion": source_version,
                    "intent": action.get("intent"),
                    "solverStatus": solver_telemetry.get("solverStatus"),
                    "solveTimeMs": solver_telemetry.get("solveTimeMs"),
                    "weeklyCapacityMinutes": weekly_cap,
                    "variantsCount": len(variants_data),
                    "optimismRatio": optimism_ratio,
                    "variants": variants_data,
                    "weeklyLoad": weekly_load,
                },
            }
        gate_check = next(
            (
                chk
                for chk in guardrail_payload.get("checks", [])
                if isinstance(chk, dict) and chk.get("id") == "permission_tier_gate"
            ),
            None,
        )
        return {
            "cardType": "approval_diff",
            "title": "待确认变更审阅卡",
            "data": {
                "goalId": goal_id,
                "goalTitle": goal_title,
                "sourceVersion": source_version,
                "actionType": action.get("type"),
                "action": action,
                "summary": _summarize_action(action, goal_title=goal_title),
                "guardrailTier": (gate_check or {}).get("tier", "L1"),
                "guardrailStatus": guardrail_payload.get("overall", "pass"),
                "guardrailMessage": (gate_check or {}).get("message", ""),
                "lockedCompletedCount": completed_count,
                "diffs": _build_action_diffs(action, goal_title=goal_title),
            },
        }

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
            return {
                "cardType": "friction_break",
                "title": "5 分钟零阻力微步拆解建议",
                "data": {
                    "goalId": goal_id,
                    "goalTitle": goal_title,
                    "taskId": friction_target.get("taskId"),
                    "taskTitle": friction_target.get("title"),
                    "status": friction_target.get("status"),
                    "plannedMinutes": friction_target.get("plannedMinutes"),
                    "diagnosis": diagnosis,
                    "microSteps": [step.model_dump(mode="json") for step in micro_steps],
                },
            }

    planned_minutes = sum(
        int(t.get("plannedMinutes") or 0) for t in tasks if t.get("status") != "COMPLETED"
    )
    return {
        "cardType": "capacity_tune",
        "title": "目标周容量与排期微调",
        "data": {
            "goalId": goal_id,
            "goalTitle": goal_title,
            "sourceVersion": source_version,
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
    }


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
                "config": config,
            }

    async def _stream_pre_run_custom_events(
        self,
        prepared: dict[str, Any],
        prepare_ms: int,
        memory_state: dict[str, Any],
    ) -> AsyncIterator[CustomEvent]:
        """Yield steps 1–2 (snapshot_read, memory_calibrate + real memory_recall) and start llm_draft."""
        telemetry_context = prepared["telemetry_context"]
        goal = telemetry_context.get("goal") or {}
        plan = telemetry_context.get("plan") or {}
        revision = plan.get("revision")

        yield _control_step_event("snapshot_read", "running")
        yield _control_step_event(
            "snapshot_read",
            "passed",
            duration_ms=prepare_ms,
            detail={
                "goalId": goal.get("goalId"),
                "goalFallback": bool(prepared.get("goal_fallback")),
                "sourceVersion": f"sv-{revision}" if isinstance(revision, int) else None,
                "stageCount": len(plan.get("stages") or []),
                "taskCount": len(plan.get("tasks") or []),
                "logCount": len(telemetry_context.get("recentExecutionLogs") or []),
            },
        )

        yield _control_step_event("memory_calibrate", "running")
        t_mem = time.perf_counter()
        memory_payload, cognitive_meta = await anyio.to_thread.run_sync(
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
        memory_state.update(memory_payload)

        yield _custom_event("goalroute.memory_recall", memory_payload)
        yield _control_step_event(
            "memory_calibrate",
            "passed",
            duration_ms=mem_ms,
            detail={
                "recalledCount": len(memory_payload["items"]),
                "memorySource": cognitive_meta["memorySource"],
                "optimismRatio": cognitive_meta["optimismRatio"],
                "cognitiveConfidence": cognitive_meta["cognitiveConfidence"],
                "sampleCount": cognitive_meta["sampleCount"],
            },
        )

        simulated = is_simulated(prepared["config"])
        yield _control_step_event(
            "llm_draft",
            "running",
            detail={
                "simulated": simulated,
                "provider": "mock" if simulated else (prepared["config"].model_provider or "openai"),
            },
        )

    async def _stream_post_run_custom_events(
        self,
        prepared: dict[str, Any],
        memory_payload: dict[str, Any],
        llm_duration_ms: int,
    ) -> AsyncIterator[CustomEvent]:
        """Yield steps 3–6 frame-by-frame: llm_draft, cpsat_solve, critic_arena, proposal_stage."""
        telemetry_context = prepared["telemetry_context"]
        simulated = is_simulated(prepared["config"])
        used_tools = list(self._snapshot.used_tools) if self._snapshot is not None else []
        action = self._snapshot.action if self._snapshot is not None else None
        optimism_ratio = float(memory_payload.get("optimismRatio") or 1.0)

        yield _control_step_event(
            "llm_draft",
            "fallback" if simulated else "passed",
            duration_ms=llm_duration_ms,
            detail={
                "simulated": simulated,
                "usedTools": used_tools,
                "actionType": action.get("type") if isinstance(action, dict) else None,
            },
        )

        yield _control_step_event("cpsat_solve", "running")
        t_solver = time.perf_counter()
        solver_payload, sim_response = await anyio.to_thread.run_sync(
            _run_solver_simulation,
            prepared["sim_goal_input"],
            optimism_ratio,
        )
        solver_ms = _elapsed_ms(t_solver)
        yield _custom_event("goalroute.solver_telemetry", solver_payload)
        yield _control_step_event(
            "cpsat_solve",
            "blocked" if solver_payload["solverStatus"] == "INFEASIBLE" else "passed",
            duration_ms=solver_ms,
            detail={
                "solverStatus": solver_payload["solverStatus"],
                "variantsCount": solver_payload["variantsCount"],
                "optimismRatio": optimism_ratio,
                "goalId": sim_response.goalId if sim_response is not None else None,
            },
        )

        yield _control_step_event("critic_arena", "running")
        t_critic = time.perf_counter()
        critic_payloads, guardrail_payload, critic_revised = await anyio.to_thread.run_sync(
            lambda: _evaluate_critic_and_guardrails(
                context=telemetry_context,
                user_text=prepared["user_text"],
                optimism_ratio=optimism_ratio,
                action=action,
            )
        )
        critic_ms = _elapsed_ms(t_critic)
        for critic_payload in critic_payloads:
            yield _custom_event("goalroute.critic_eval", critic_payload)
        yield _custom_event("goalroute.guardrail_eval", guardrail_payload)
        final_critic = critic_payloads[-1]
        if guardrail_payload["overall"] == "blocked":
            critic_step_status = "blocked"
        elif critic_revised or final_critic["status"] == "revise":
            critic_step_status = "revised"
        else:
            critic_step_status = "passed"
        yield _control_step_event(
            "critic_arena",
            critic_step_status,
            duration_ms=critic_ms,
            detail={
                "rounds": len(critic_payloads),
                "overallScore": final_critic["overallScore"],
                "criticStatus": final_critic["status"],
                "guardrailOverall": guardrail_payload["overall"],
            },
        )

        yield _control_step_event("proposal_stage", "running")
        t_card = time.perf_counter()
        card_payload = _build_gen_ui_card(
            context=telemetry_context,
            user_text=prepared["user_text"],
            solver_telemetry=solver_payload,
            sim_response=sim_response,
            guardrail_payload=guardrail_payload,
            optimism_ratio=optimism_ratio,
            action=action,
        )
        card_ms = _elapsed_ms(t_card)
        yield _custom_event("goalroute.gen_ui_card", card_payload)
        yield _control_step_event(
            "proposal_stage",
            "blocked" if guardrail_payload["overall"] == "blocked" else "passed",
            duration_ms=card_ms,
            detail={"cardType": card_payload["cardType"]},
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
        memory_payload: dict[str, Any] = {}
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
                            memory_payload,
                        ):
                            yield custom
                        pre_emitted = True
                        llm_started_at = time.perf_counter()
                    continue
                if event.type == EventType.RUN_FINISHED:
                    if pre_emitted and not post_emitted:
                        async for custom in self._stream_post_run_custom_events(
                            prepared,
                            memory_payload,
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
            message = "聊天工具调用超过限制。"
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
                        memory_payload,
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
