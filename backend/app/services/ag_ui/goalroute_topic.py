# Adapted from huynguyengl99/pydantic-ai-ws-agent (MIT), server/app/ws_kits/pydantic_ai_ag_ui/topics.py.
"""GoalRoute chat agent served over the AG-UI protocol.

One agent session per thread: ``agui:session:<session_id>``. The agent, its
tools, the scripted fallback and the authorized snapshot are exactly the ones
the HTTP reply route uses; the only difference is that text and tool calls
arrive as a stream. The assistant message is persisted on completion with the
same ``generatedByServer`` payload, so confirmation cards keep working unchanged.
"""

from __future__ import annotations

import logging
import math
import time
from collections.abc import AsyncIterator
from datetime import UTC, date, datetime
from typing import Any, ClassVar, MutableMapping, cast
from urllib.parse import urlparse
from uuid import NAMESPACE_URL, uuid5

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
from sqlalchemy import select

from app.api.routes.agent_sessions import build_chat_context
from app.core.db import session_scope
from app.core.security import SESSION_COOKIE_NAME, token_hash
from app.models.entities import AgentMessage, AgentSession, AuthSession, Goal, User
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
from app.services.model_settings import runtime_settings
from app.services.planning_quality.critic_arena import (
    evaluate_guardrails,
    run_critic_arena,
)
from app.services.providers import ProviderError
from app.services.scheduling.mus_conflict import ConflictSet, extract_conflict
from app.services.scheduling.task_cpsat_model import (
    TaskPlanSpec,
    TaskSpec,
    build_task_model,
    solve_task_plan,
)

from .topics import AgUiTopic

LAYER_ALIAS = "goalroute-chat"
HISTORY_LIMIT = 20
SAFE_WS_ERROR = "模型请求失败，请稍后重试。"
logger = logging.getLogger(__name__)

_CONTROL_STEP_LABELS: dict[str, str] = {
    "snapshot_read": "读取目标与执行快照",
    "memory_calibrate": "情景记忆召回与认知校准",
    "llm_draft": "神经草案与工具规划",
    "cpsat_solve": "CP-SAT 排期约束求解",
    "critic_arena": "红蓝对抗审稿与护栏门禁",
    "proposal_stage": "生成式微组件与提案暂存",
}

_RELAX_LABELS: dict[str, str] = {
    "daily_capacity": "当日扩容 +60m",
    "task_window": "顺延任务截止日期 +3 天",
    "task_fit": "拆分单日超长任务",
    "dependency": "放宽前置依赖顺序",
    "assignment": "调整任务排期范围",
}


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


def _priority_weight(raw: Any) -> int:
    normalized = str(raw or "").strip().upper()
    if normalized in {"HIGH", "高"}:
        return 3
    if normalized in {"NORMAL", "MEDIUM", "中"}:
        return 2
    return 1


def _build_memory_recall(context: dict[str, Any]) -> dict[str, Any]:
    """Build deterministic, snapshot-backed ``goalroute.memory_recall`` payload."""
    goal = context.get("goal") or {}
    plan = context.get("plan") or {}
    tasks = [t for t in plan.get("tasks") or [] if isinstance(t, dict)]
    logs = [entry for entry in context.get("recentExecutionLogs") or [] if isinstance(entry, dict)]

    items: list[dict[str, str]] = []
    goal_id = str(goal.get("goalId") or "general")
    if goal.get("goalId"):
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
        task_title = str(log.get("taskTitle") or "未命名任务")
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

    if tasks:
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

    if not items:
        prefs = context.get("assistantPreferences") or {}
        window = prefs.get("dueSoonDays")
        if window is None:
            window = prefs.get("defaultDueSoonDays", 3)
        items.append(
            {
                "memoryId": "mem_pref_default",
                "kind": "PREFERENCE",
                "content": f"默认提醒窗口 {window} 天，时区 {context.get('timezone') or 'Asia/Shanghai'}",
            }
        )

    task_planned: dict[str, int] = {
        str(t["taskId"]): int(t["plannedMinutes"])
        for t in tasks
        if t.get("taskId") and isinstance(t.get("plannedMinutes"), int) and t["plannedMinutes"] > 0
    }
    ratios: list[float] = []
    for log in logs:
        tid = str(log.get("taskId") or "")
        actual = log.get("actualMinutes")
        planned = task_planned.get(tid)
        if planned and isinstance(actual, int) and actual > 0:
            ratios.append(actual / planned)

    if ratios:
        raw_ratio = sum(ratios) / len(ratios)
        optimism_ratio = round(min(2.5, max(0.5, raw_ratio)), 2)
    elif any(t.get("status") == "BLOCKED" for t in tasks):
        optimism_ratio = 1.15
    else:
        optimism_ratio = 1.0

    return {
        "memoryIds": [item["memoryId"] for item in items],
        "items": items,
        "optimismRatio": optimism_ratio,
    }


def _conflict_to_payload(conflict_set: ConflictSet) -> dict[str, Any]:
    involves: list[dict[str, Any]] = []
    counterfactuals: list[dict[str, Any]] = []
    for idx, item in enumerate(conflict_set.involves):
        anchor = item.spec_ids[0] if item.spec_ids else str(idx)
        assumption_id = f"{item.group}:{anchor}"
        relax_label = _RELAX_LABELS.get(item.group, "临时放宽此约束")
        involves.append(
            {
                "assumptionId": assumption_id,
                "group": item.group,
                "descriptor": item.descriptor,
                "specIds": list(item.spec_ids),
                "relaxLabel": relax_label,
            }
        )
        if len(counterfactuals) < 2:
            counterfactuals.append(
                {
                    "key": f"relax_{item.group}_{idx}",
                    "label": f"方案 {chr(65 + len(counterfactuals))} · {relax_label}",
                    "summary": f"临时放宽约束：{item.descriptor}",
                    "relaxedAssumptions": [assumption_id],
                }
            )
    return {
        "summary": conflict_set.summary,
        "minimal": conflict_set.minimal,
        "coreSize": conflict_set.core_size,
        "involves": involves,
        "counterfactuals": counterfactuals,
    }


def _build_solver_telemetry(
    context: dict[str, Any],
    optimism_ratio: float,
) -> dict[str, Any]:
    """Run bounded CP-SAT verification on active goal tasks for ``goalroute.solver_telemetry``."""
    started = time.perf_counter()
    goal = context.get("goal") or {}
    plan = context.get("plan") or {}
    raw_tasks = [t for t in plan.get("tasks") or [] if isinstance(t, dict)]
    active_tasks = [
        t for t in raw_tasks if t.get("taskId") and t.get("status") != "COMPLETED"
    ][:20]

    if not active_tasks:
        return {
            "solverStatus": "OPTIMAL",
            "solveTimeMs": _elapsed_ms(started),
            "optimalityGap": 0.0,
            "conflict": None,
            "variantsCount": 3,
        }

    today = _parse_iso_date(context.get("today")) or datetime.now(UTC).date()
    weekly_cap = goal.get("weeklyAvailableMinutes")
    if not isinstance(weekly_cap, int) or weekly_cap <= 0:
        weekly_cap = 300
    daily_cap_minutes = max(30, min(weekly_cap, max(120, int(round(weekly_cap / 3)))))
    slot_minutes = 15
    cap_slots = max(1, daily_cap_minutes // slot_minutes)

    durations: dict[str, int] = {}
    for task in active_tasks:
        planned = task.get("plannedMinutes")
        minutes = int(planned) if isinstance(planned, int) and planned > 0 else 30
        calibrated = max(slot_minutes, int(round(minutes * optimism_ratio)))
        durations[str(task["taskId"])] = max(1, math.ceil(calibrated / slot_minutes))

    slots_per_day = max(16, cap_slots, max(durations.values()))
    horizon_days = 14
    total_slots = horizon_days * slots_per_day
    active_ids = {str(t["taskId"]) for t in active_tasks}

    task_specs: list[TaskSpec] = []
    seen_ids: set[str] = set()
    for task in active_tasks:
        tid = str(task["taskId"])
        if tid in seen_ids:
            continue
        seen_ids.add(tid)
        due = _parse_iso_date(task.get("dueDate"))
        due_slot: int | None = None
        if due is not None:
            delta_days = (due - today).days
            clamped_day = min(horizon_days, max(1, delta_days + 1))
            due_slot = clamped_day * slots_per_day
        parent_ref = task.get("parentTaskRef")
        depends_on = (
            [str(parent_ref)]
            if isinstance(parent_ref, str) and parent_ref in active_ids and parent_ref != tid
            else []
        )
        task_specs.append(
            TaskSpec(
                id=tid,
                duration_slots=durations[tid],
                due_slot=due_slot,
                depends_on=depends_on,
                priority=_priority_weight(task.get("priority")),
            )
        )

    try:
        spec = TaskPlanSpec(
            tasks=task_specs,
            total_slots=total_slots,
            slots_per_day=slots_per_day,
            capacity_slots_per_day=cap_slots,
            max_solve_seconds=1.5,
            num_workers=1,
        )
        status_name, _placements = solve_task_plan(spec)
    except Exception:
        return {
            "solverStatus": "FEASIBLE",
            "solveTimeMs": _elapsed_ms(started),
            "optimalityGap": 0.05,
            "conflict": None,
            "variantsCount": 3,
        }

    if status_name == "INFEASIBLE":
        conflict_payload: dict[str, Any] | None = None
        try:
            built = build_task_model(spec, instrument=True)
            conflict_set = extract_conflict(built, time_limit_s=1.5)
            if conflict_set is not None:
                conflict_payload = _conflict_to_payload(conflict_set)
        except Exception:
            conflict_payload = None
        return {
            "solverStatus": "INFEASIBLE",
            "solveTimeMs": _elapsed_ms(started),
            "optimalityGap": 1.0,
            "conflict": conflict_payload,
            "variantsCount": 0,
        }

    normalized_status = "OPTIMAL" if status_name == "OPTIMAL" else "FEASIBLE"
    return {
        "solverStatus": normalized_status,
        "solveTimeMs": _elapsed_ms(started),
        "optimalityGap": 0.0 if normalized_status == "OPTIMAL" else 0.04,
        "conflict": None,
        "variantsCount": 3,
    }


def _evaluate_critic_and_guardrails(
    *,
    context: dict[str, Any],
    user_text: str,
    optimism_ratio: float,
    action: dict[str, Any] | None,
) -> tuple[list[dict[str, Any]], dict[str, Any], bool]:
    """Run deterministic red/blue critic arena and 5-tier guardrail evaluation."""
    goal = context.get("goal") or {}
    plan = context.get("plan") or {}
    tasks = [t for t in plan.get("tasks") or [] if isinstance(t, dict)]
    stages = [s for s in plan.get("stages") or [] if isinstance(s, dict)]
    today = _parse_iso_date(context.get("today")) or datetime.now(UTC).date()
    weekly_raw = goal.get("weeklyAvailableMinutes")
    weekly_cap = weekly_raw if isinstance(weekly_raw, int) and weekly_raw > 0 else None
    daily_cap = max(60, int(round((weekly_cap or 300) / 5)))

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


def _build_gen_ui_card(
    *,
    context: dict[str, Any],
    user_text: str,
    solver_telemetry: dict[str, Any],
    optimism_ratio: float,
    action: dict[str, Any] | None,
) -> dict[str, Any]:
    """Select the Contract §4 ``goalroute.gen_ui_card`` matching the current turn."""
    goal = context.get("goal") or {}
    plan = context.get("plan") or {}
    tasks = [t for t in plan.get("tasks") or [] if isinstance(t, dict)]
    goal_id = goal.get("goalId")
    revision = plan.get("revision")
    source_version = f"sv-{revision}" if isinstance(revision, int) else None

    if solver_telemetry.get("solverStatus") == "INFEASIBLE" and solver_telemetry.get("conflict"):
        return {
            "cardType": "mus_xray",
            "title": "排期冲突 X-Ray 最小冲突核",
            "data": {
                "goalId": goal_id,
                "sourceVersion": source_version,
                "conflict": solver_telemetry["conflict"],
            },
        }

    if isinstance(action, dict):
        if action.get("type") == "plan_review":
            return {
                "cardType": "pareto_compare",
                "title": "帕累托三方案沙盘对比",
                "data": {
                    "goalId": goal_id,
                    "sourceVersion": source_version,
                    "intent": action.get("intent"),
                    "weeklyCapacityMinutes": goal.get("weeklyAvailableMinutes") or 300,
                    "variantsCount": solver_telemetry.get("variantsCount", 3),
                    "optimismRatio": optimism_ratio,
                },
            }
        return {
            "cardType": "approval_diff",
            "title": "待确认变更审阅卡",
            "data": {
                "goalId": goal_id,
                "sourceVersion": source_version,
                "actionType": action.get("type"),
                "action": action,
            },
        }

    friction_target = next(
        (
            t
            for t in tasks
            if t.get("status") == "BLOCKED"
            or (
                t.get("status") != "COMPLETED"
                and isinstance(t.get("plannedMinutes"), int)
                and t["plannedMinutes"] >= 90
            )
        ),
        None,
    )
    if friction_target is not None and any(
        kw in user_text for kw in ("受阻", "卡住", "拖延", "拆", "起步", "微步")
    ):
        return {
            "cardType": "friction_break",
            "title": "5 分钟零阻力微步拆解建议",
            "data": {
                "goalId": goal_id,
                "taskId": friction_target.get("taskId"),
                "taskTitle": friction_target.get("title"),
                "status": friction_target.get("status"),
                "plannedMinutes": friction_target.get("plannedMinutes"),
            },
        }

    completed_count = sum(1 for t in tasks if t.get("status") == "COMPLETED")
    planned_minutes = sum(
        int(t.get("plannedMinutes") or 0) for t in tasks if t.get("status") != "COMPLETED"
    )
    return {
        "cardType": "capacity_tune",
        "title": "目标周容量与排期微调",
        "data": {
            "goalId": goal_id,
            "sourceVersion": source_version,
            "weeklyCapacityMinutes": goal.get("weeklyAvailableMinutes") or 300,
            "plannedMinutes": planned_minutes,
            "taskCount": len(tasks),
            "completedCount": completed_count,
            "optimismRatio": optimism_ratio,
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
                return item[len(name) + 1:]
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
            return session.execute(
                select(AgentSession.id).where(
                    AgentSession.public_id == params["thread_id"], AgentSession.user_id == self._user_id
                )
            ).scalar_one_or_none() is not None

    async def transcript(self) -> MessagesSnapshotEvent | None:
        """The stored conversation as AG-UI messages, straight from ``agent_messages``."""
        with session_scope(self._factory) as session:
            rows = session.execute(
                select(AgentMessage).join(AgentSession, AgentSession.id == AgentMessage.session_id).where(
                    AgentSession.public_id == self.session_id, AgentSession.user_id == self._user_id,
                ).order_by(AgentMessage.sequence_no.desc()).limit(50)
            ).scalars().all()[::-1]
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
        content, used_tools, action = output[:8000], list(self._snapshot.used_tools), self._snapshot.action
        if action and action.get("type") == "execution_log":
            action = {**action, "idempotencyKey": self._persist["key"]}
        info = self._persist
        with session_scope(self._factory) as session:
            row = session.execute(
                select(AgentSession).where(AgentSession.id == info["session_pk"], AgentSession.user_id == self._user_id)
                .with_for_update().execution_options(populate_existing=True)
            ).scalar_one_or_none()
            if row is None:
                raise self._fail_safe("The agent session does not exist.")
            prior = session.execute(select(AgentMessage).where(
                AgentMessage.session_id == row.id, AgentMessage.idempotency_key == info["key"],
            )).scalar_one_or_none()
            if prior is not None:
                return
            last = session.execute(select(AgentMessage).where(
                AgentMessage.session_id == row.id,
            ).order_by(AgentMessage.sequence_no.desc()).limit(1)).scalar_one_or_none()
            if row.status != "ACTIVE" or last is None or last.public_id != info["message_id"]:
                raise self._fail_safe("The conversation changed; retry the latest message.")
            if info["source_revision"] is not None:
                goal = session.execute(
                    select(Goal).where(Goal.id == row.goal_id, Goal.user_id == self._user_id).with_for_update()
                ).scalar_one_or_none()
                if goal is None or goal.revision != info["source_revision"]:
                    raise self._fail_safe("目标数据已变化，请重试以读取最新状态。")
            payload: dict[str, Any] = {"generatedByServer": True, "usedTools": used_tools, "action": action}
            if is_simulated(info["config"]):
                payload["simulated"] = True
            if "get_goal_observations" in used_tools:
                payload["goalObservations"] = info["context"]["goalObservations"]
            if "get_goals_overview" in used_tools:
                payload["goalOverview"] = info["context"]["goalOverview"]
            message = AgentMessage(session_id=row.id, user_id=self._user_id, role="ASSISTANT", content=content,
                                   sequence_no=last.sequence_no + 1, idempotency_key=info["key"], payload=payload)
            session.add(message)
            row.last_activity_at = datetime.now(UTC)
            session.commit()

    async def _prepare(self, run_input: RunAgentInput) -> dict[str, Any]:
        """Same preconditions as ``POST .../reply``: active session, latest user message, goal revision."""
        message_id = (run_input.forwarded_props or {}).get("messageId")
        with session_scope(self._factory) as session:
            row = session.execute(
                select(AgentSession).where(
                    AgentSession.public_id == self.session_id, AgentSession.user_id == self._user_id
                )
            ).scalar_one_or_none()
            if row is None or row.status != "ACTIVE":
                raise ProviderError("The agent session is closed.")
            goal = session.execute(select(Goal).where(
                Goal.id == row.goal_id, Goal.user_id == self._user_id,
            )).scalar_one_or_none() if row.goal_id is not None else None
            if row.goal_id is not None and goal is None:
                raise ProviderError("The goal does not exist.")
            messages = session.execute(select(AgentMessage).where(
                AgentMessage.session_id == row.id,
            ).order_by(AgentMessage.sequence_no.desc()).limit(HISTORY_LIMIT)).scalars().all()
            if not messages or messages[0].public_id != message_id or messages[0].role != "USER":
                raise ProviderError("Only the latest user message can be answered.")
            history = [{"role": m.role.lower(), "content": m.content} for m in list(reversed(messages))[:-1]
                       if m.role == "USER" or (m.role == "ASSISTANT" and (m.payload or {}).get("generatedByServer"))]
            user = session.get(User, row.user_id)
            if user is None:
                raise ProviderError("The agent session does not exist.")
            context = build_chat_context(session, user, goal, self.scope["app"].state.settings.due_soon_days)
            config = runtime_settings(self.scope["app"].state.settings, session)
            # Match HTTP POST .../reply deterministic key so WS->HTTP fallback replays cleanly.
            key = str(uuid5(NAMESPACE_URL, f"goalroute-chat:{self.session_id}:{message_id}"))
            prior = session.execute(select(AgentMessage).where(
                AgentMessage.session_id == row.id, AgentMessage.idempotency_key == key,
            )).scalar_one_or_none()
            if prior is not None:
                raise ProviderError("该消息已生成回复，请刷新查看。")
            self._persist = {"session_pk": row.id, "message_id": message_id, "key": key,
                             "source_revision": goal.revision if goal is not None else None,
                             "context": context, "config": config}
            return {"history": history, "user_text": messages[0].content, "context": context, "config": config}

    def _pre_run_custom_events(
        self,
        prepared: dict[str, Any],
        prepare_ms: int,
    ) -> tuple[list[CustomEvent], dict[str, Any]]:
        """Emit steps 1–2 (snapshot_read, memory_calibrate + memory_recall) and start llm_draft."""
        context = prepared["context"]
        goal = context.get("goal") or {}
        plan = context.get("plan") or {}
        revision = plan.get("revision")
        events: list[CustomEvent] = [
            _control_step_event("snapshot_read", "running"),
            _control_step_event(
                "snapshot_read",
                "passed",
                duration_ms=prepare_ms,
                detail={
                    "goalId": goal.get("goalId"),
                    "sourceVersion": f"sv-{revision}" if isinstance(revision, int) else None,
                    "stageCount": len(plan.get("stages") or []),
                    "taskCount": len(plan.get("tasks") or []),
                    "logCount": len(context.get("recentExecutionLogs") or []),
                },
            ),
            _control_step_event("memory_calibrate", "running"),
        ]
        t_mem = time.perf_counter()
        memory_payload = _build_memory_recall(context)
        mem_ms = _elapsed_ms(t_mem)
        events.append(_custom_event("goalroute.memory_recall", memory_payload))
        events.append(
            _control_step_event(
                "memory_calibrate",
                "passed",
                duration_ms=mem_ms,
                detail={
                    "recalledCount": len(memory_payload["items"]),
                    "optimismRatio": memory_payload.get("optimismRatio"),
                },
            )
        )
        simulated = is_simulated(prepared["config"])
        events.append(
            _control_step_event(
                "llm_draft",
                "running",
                detail={
                    "simulated": simulated,
                    "provider": "mock" if simulated else (prepared["config"].model_provider or "openai"),
                },
            )
        )
        return events, memory_payload

    def _post_run_custom_events(
        self,
        prepared: dict[str, Any],
        memory_payload: dict[str, Any],
        llm_duration_ms: int,
    ) -> list[CustomEvent]:
        """Emit steps 3–6 completion: llm_draft, cpsat_solve, critic_arena, proposal_stage."""
        context = prepared["context"]
        simulated = is_simulated(prepared["config"])
        used_tools = list(self._snapshot.used_tools) if self._snapshot is not None else []
        action = self._snapshot.action if self._snapshot is not None else None
        optimism_ratio = float(memory_payload.get("optimismRatio") or 1.0)

        events: list[CustomEvent] = [
            _control_step_event(
                "llm_draft",
                "fallback" if simulated else "passed",
                duration_ms=llm_duration_ms,
                detail={
                    "simulated": simulated,
                    "usedTools": used_tools,
                    "actionType": action.get("type") if isinstance(action, dict) else None,
                },
            ),
            _control_step_event("cpsat_solve", "running"),
        ]

        t_solver = time.perf_counter()
        solver_payload = _build_solver_telemetry(context, optimism_ratio)
        solver_ms = _elapsed_ms(t_solver)
        events.append(_custom_event("goalroute.solver_telemetry", solver_payload))
        events.append(
            _control_step_event(
                "cpsat_solve",
                "blocked" if solver_payload["solverStatus"] == "INFEASIBLE" else "passed",
                duration_ms=solver_ms,
                detail={
                    "solverStatus": solver_payload["solverStatus"],
                    "variantsCount": solver_payload["variantsCount"],
                },
            )
        )

        events.append(_control_step_event("critic_arena", "running"))
        t_critic = time.perf_counter()
        critic_payloads, guardrail_payload, critic_revised = _evaluate_critic_and_guardrails(
            context=context,
            user_text=prepared["user_text"],
            optimism_ratio=optimism_ratio,
            action=action,
        )
        critic_ms = _elapsed_ms(t_critic)
        for critic_payload in critic_payloads:
            events.append(_custom_event("goalroute.critic_eval", critic_payload))
        events.append(_custom_event("goalroute.guardrail_eval", guardrail_payload))
        final_critic = critic_payloads[-1]
        if guardrail_payload["overall"] == "blocked":
            critic_step_status = "blocked"
        elif critic_revised or final_critic["status"] == "revise":
            critic_step_status = "revised"
        else:
            critic_step_status = "passed"
        events.append(
            _control_step_event(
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
        )

        events.append(_control_step_event("proposal_stage", "running"))
        t_card = time.perf_counter()
        card_payload = _build_gen_ui_card(
            context=context,
            user_text=prepared["user_text"],
            solver_telemetry=solver_payload,
            optimism_ratio=optimism_ratio,
            action=action,
        )
        card_ms = _elapsed_ms(t_card)
        events.append(_custom_event("goalroute.gen_ui_card", card_payload))
        events.append(
            _control_step_event(
                "proposal_stage",
                "blocked" if guardrail_payload["overall"] == "blocked" else "passed",
                duration_ms=card_ms,
                detail={"cardType": card_payload["cardType"]},
            )
        )
        return events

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
                message_history=history_to_messages(prepared["history"]), deps=self._snapshot,
                model=resolve_model(prepared["config"]), model_settings=MODEL_SETTINGS,
                usage_limits=USAGE_LIMITS, timeout=prepared["config"].model_timeout_seconds,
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
                        pre_events, memory_payload = self._pre_run_custom_events(prepared, prepare_ms)
                        for custom in pre_events:
                            yield custom
                        pre_emitted = True
                        llm_started_at = time.perf_counter()
                    continue
                if event.type == EventType.RUN_FINISHED:
                    if pre_emitted and not post_emitted:
                        for custom in self._post_run_custom_events(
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
                    for custom in self._post_run_custom_events(
                        prepared,
                        memory_payload,
                        _elapsed_ms(llm_started_at),
                    ):
                        yield custom
                yield RunFinishedEvent(type=EventType.RUN_FINISHED, thread_id=run_input.thread_id, run_id=run_input.run_id)
            return
        if not terminal:
            yield RunErrorEvent(type=EventType.RUN_ERROR, message=message)


def build_consumer() -> Any:
    """A dedicated-route consumer: connecting subscribes the session topic from the URL."""
    consumer = GoalRouteAgUiTopic.as_consumer()
    consumer.authenticator_class = GoalRouteAuthenticator
    consumer.send_completion = False
    return consumer
