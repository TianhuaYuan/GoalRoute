"""Personal Agent autonomous mission execution hub (GoalRoute 4.0 B1, Contract §7.4).

Implements ``POST /api/v1/agent/missions`` with zero fabricated data and strict
architectural invariants:
- Tenant isolation: every query filters by ``user_id``; supplying a missing or
  foreign ``goalId`` immediately raises ``404 RESOURCE_NOT_FOUND``.
- Real execution context: aggregates active goals, stages, tasks, execution
  logs, real weekly remaining load vs capacity, ``user_memory_items`` via
  ``PostgresMemoryStore``, enabled ``personal_skills`` (savepoint +
  ``to_regclass`` soft query), and real ``optimismRatio`` via
  ``cognitive_twin.build_cognitive_profile``.
- Five-way intent routing:
  ``replan`` | ``friction_break`` | ``daily_brief`` | ``dream_review`` | ``ecosystem_sync``.
- Safe staging only: schedule/task changes always stage a standard
  ``Proposal(status="PENDING_REVIEW")`` verified by ``evaluate_commands`` with
  all ``COMPLETED`` tasks locked to ``KEEP``; formal ``goals/stages/tasks`` and
  ``goals.revision`` are NEVER mutated directly here.
- DB session discipline: the read session is closed before running CPU-bound
  CP-SAT scheduling in ``anyio.to_thread.run_sync``.
- Optional WeChat briefing (``notifyWechat=True``): safely appends a readable
  Chinese briefing message to the user's ``WechatBinding.recent_messages``
  stream inside a savepoint, never raising or touching business task tables.
"""

from __future__ import annotations

import hashlib
import json
import re
import secrets
import time
from collections import defaultdict
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta
from typing import Any, Literal, cast
from uuid import uuid4

import anyio
from pydantic import BaseModel, ConfigDict, Field, field_validator
from sqlalchemy import select, text
from sqlalchemy.orm import Session
from sqlalchemy.orm.attributes import flag_modified

from app.core.db import session_scope
from app.core.errors import ApiError
from app.models.channels_telemetry import WechatBinding
from app.models.entities import (
    ExecutionLog,
    Goal,
    PlanningAttempt,
    Proposal,
    Stage,
    Task,
    User,
)
from app.services.cognitive_twin import build_cognitive_profile, resolve_user_zone
from app.services.friction_breaker import (
    FrictionMicroStep,
    break_task_friction,
    generate_micro_steps,
)
from app.services.memory.pg_store import PostgresMemoryStore
from app.services.patrol import _evaluate_rules as evaluate_patrol_rules
from app.services.planning import (
    _weekly_load_map,
    capture_source,
    evaluate_commands,
    has_effective_change,
    normalize_commands,
)
from app.services.planning_quality.critic_arena import ReasoningDepth
from app.services.scheduling.pareto_sim import (
    ParetoSimulateRequest,
    ParetoSimulateResponse,
    ParetoVariantOut,
    SimGoalInput,
    SimTaskInput,
    run_pareto_simulation,
)

MissionIntent = Literal[
    "replan",
    "friction_break",
    "daily_brief",
    "dream_review",
    "ecosystem_sync",
]
MissionStepStatus = Literal["done", "warning", "skipped"]
SuggestedActionType = Literal[
    "review_proposal",
    "start_5min",
    "open_sandbox",
    "open_connect",
]

GOAL_NOT_FOUND_MSG = "The goal does not exist."
DEFAULT_GOAL_WEEKLY_CAPACITY = 240
MAX_WECHAT_RECENT_MESSAGES = 30

_REPLAN_STRONG_KEYWORDS: tuple[str, ...] = (
    "重排",
    "重新平衡",
    "重平衡",
    "平衡排期",
    "调整排期",
    "重新排期",
    "排期重排",
    "排期调整",
    "顺延",
    "推迟",
    "延后",
    "改期",
    "错峰",
    "重新规划",
    "重规划",
    "答辩",
    "replan",
    "reschedule",
    "pareto",
)
_REPLAN_SOFT_KEYWORDS: tuple[str, ...] = (
    "平衡",
    "排期",
    "延期",
    "调整",
    "重算",
    "压缩",
    "挪动",
    "挪到",
    "加急",
)
_REPLAN_SCHEDULE_VERBS: tuple[str, ...] = (
    "调整",
    "平衡",
    "延期",
    "优化",
    "改",
    "重",
    "压",
    "挪",
)
_FRICTION_KEYWORDS: tuple[str, ...] = (
    "卡住",
    "拖延",
    "拆解",
    "拆分",
    "拆成",
    "拆出",
    "拆一下",
    "5分钟",
    "5 分钟",
    "五分钟",
    "微步",
    "起步步",
    "起步动作",
    "破冰",
    "受阻",
    "学不动",
    "下不去手",
    "无从下手",
    "启动阻力",
    "粉碎",
    "friction",
    "micro",
)
_DREAM_REVIEW_KEYWORDS: tuple[str, ...] = (
    "夜间",
    "复盘",
    "方法卡",
    "记忆整理",
    "整理记忆",
    "睡前",
    "技能卡",
    "习惯总结",
    "估时偏差",
    "认知画像",
    "经验提炼",
    "dream",
    "review",
    "consolidat",
    "skill",
)
_ECOSYSTEM_SYNC_KEYWORDS: tuple[str, ...] = (
    "微信",
    "收件箱",
    "同步",
    "外部",
    "github",
    "leetcode",
    "力扣",
    "anki",
    "wakatime",
    "gitee",
    "遥测",
    "连接器",
    "外部动态",
    "待确认记录",
    "webhook",
    "mcp",
    "telemetry",
    "ecosystem",
    "inbox",
)
_DAILY_BRIEF_KEYWORDS: tuple[str, ...] = (
    "今天",
    "今日",
    "先做",
    "最先",
    "日报",
    "简报",
    "晨报",
    "进度",
    "负荷",
    "待办",
    "巡检",
    "告警",
    "风险",
    "概览",
    "总览",
    "还有多少",
    "忙不忙",
    "brief",
    "daily",
    "today",
    "focus",
    "status",
)
_GENERIC_TITLE_STOPWORDS = frozenset(
    {
        "任务",
        "受阻",
        "卡住",
        "微步",
        "5分钟",
        "五分钟",
        "起步",
        "拆解",
        "拆分",
        "拆成",
        "计划",
        "排期",
        "目标",
        "今天",
        "明天",
        "帮我",
        "一下",
    }
)
_SOURCE_DISPLAY_NAMES: dict[str, str] = {
    "github": "GitHub",
    "leetcode": "LeetCode",
    "anki": "Anki",
    "wakatime": "WakaTime",
    "mcp": "外部工具",
    "webhook": "外部推送",
    "gitee": "Gitee",
}
_VARIANT_LABELS: dict[str, str] = {
    "conservative": "稳健保底",
    "balanced": "均衡推进",
    "sprint": "提速冲刺",
}
_HIGH_PRIORITIES = frozenset({"高", "high", "p0", "p1", "urgent", "critical"})


# ---------------------------------------------------------------------------
# Public Pydantic Schemas (Contract §7.4, strict camelCase)
# ---------------------------------------------------------------------------


class AgentMissionRequest(BaseModel):
    """Request body for ``POST /api/v1/agent/missions`` (strict camelCase)."""

    model_config = ConfigDict(extra="forbid")

    instruction: str = Field(min_length=1, max_length=2000)
    goalId: str | None = Field(default=None, max_length=64)
    reasoningDepth: ReasoningDepth = Field(default="balanced")
    notifyWechat: bool = Field(default=False)

    @field_validator("instruction")
    @classmethod
    def _validate_instruction(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("instruction must not be blank")
        return cleaned

    @field_validator("goalId")
    @classmethod
    def _normalize_goal_id(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        return cleaned if cleaned else None


class RecalledMemoryOut(BaseModel):
    model_config = ConfigDict(extra="forbid")

    memoryId: str
    content: str


class AppliedSkillOut(BaseModel):
    model_config = ConfigDict(extra="forbid")

    skillId: str
    title: str


class MissionStepOut(BaseModel):
    model_config = ConfigDict(extra="forbid")

    key: str
    label: str
    status: MissionStepStatus
    durationMs: int = Field(ge=0)
    detail: str


class SuggestedActionOut(BaseModel):
    model_config = ConfigDict(extra="forbid")

    type: SuggestedActionType
    label: str
    payload: dict[str, Any] = Field(default_factory=dict)


class AgentMissionResponse(BaseModel):
    """Response body for ``POST /api/v1/agent/missions`` (Contract §7.4)."""

    model_config = ConfigDict(extra="forbid")

    missionId: str
    intent: MissionIntent
    headline: str
    summary: str
    durationMs: int = Field(ge=0)
    recalledMemories: list[RecalledMemoryOut] = Field(default_factory=list)
    appliedSkills: list[AppliedSkillOut] = Field(default_factory=list)
    steps: list[MissionStepOut] = Field(default_factory=list)
    proposalId: str | None = None
    microSteps: list[FrictionMicroStep] = Field(default_factory=list)
    suggestedActions: list[SuggestedActionOut] = Field(default_factory=list)


# ---------------------------------------------------------------------------
# Immutable snapshots so DB sessions close before CPU-bound CP-SAT runs
# ---------------------------------------------------------------------------


@dataclass(frozen=True)
class _GoalSnap:
    id: int
    public_id: str
    title: str
    category: str | None
    priority: str
    due_date: date | None
    weekly_available_minutes: int | None
    revision: int


@dataclass(frozen=True)
class _StageSnap:
    id: int
    public_id: str
    goal_id: int
    title: str
    order_index: int


@dataclass(frozen=True)
class _TaskSnap:
    id: int
    public_id: str
    goal_id: int
    stage_id: int
    parent_task_id: int | None
    title: str
    status: Literal["TODO", "IN_PROGRESS", "BLOCKED", "COMPLETED"]
    due_date: date | None
    priority: str
    planned_minutes: int
    completion_criteria: str
    completed_at: datetime | None


@dataclass(frozen=True)
class _LogSnap:
    task_id: int
    goal_id: int
    actual_minutes: int
    blocked_reason: str | None
    recorded_at: datetime


@dataclass(frozen=True)
class _PatrolAlertSnap:
    goal_id: int | None
    severity: str
    title: str
    summary: str


@dataclass(frozen=True)
class _PendingTelemetrySnap:
    public_id: str
    source: str
    title: str
    summary: str
    observed_minutes: int
    goal_id: int | None


@dataclass(frozen=True)
class _WechatSnap:
    table_available: bool
    status: str
    display_name: str | None
    recent_message_count: int
    last_active_at: datetime | None


@dataclass(frozen=True)
class _MissionContext:
    today: date
    now_utc: datetime
    scoped_goal: _GoalSnap | None
    goals: tuple[_GoalSnap, ...]
    active_goals: tuple[_GoalSnap, ...]
    stages: tuple[_StageSnap, ...]
    tasks: tuple[_TaskSnap, ...]
    logs: tuple[_LogSnap, ...]
    this_week_remaining_minutes: int
    total_remaining_minutes: int
    weekly_capacity_minutes: int
    recalled_memories: tuple[RecalledMemoryOut, ...]
    enabled_skills_raw: tuple[dict[str, Any], ...]
    applied_skills: tuple[AppliedSkillOut, ...]
    cognitive_profile: dict[str, Any]
    optimism_ratio: float
    patrol_alerts: tuple[_PatrolAlertSnap, ...]
    telemetry_table_available: bool
    pending_telemetry: tuple[_PendingTelemetrySnap, ...]
    wechat: _WechatSnap


# ---------------------------------------------------------------------------
# Pure helpers & intent classifier
# ---------------------------------------------------------------------------


def _elapsed_ms(started: float) -> int:
    return max(0, int(round((time.perf_counter() - started) * 1000)))


def _clip(text_val: str, limit: int) -> str:
    cleaned = text_val.strip()
    if len(cleaned) <= limit:
        return cleaned
    return cleaned[: max(1, limit - 1)].rstrip() + "…"


def _week_start(day: date) -> date:
    return day - timedelta(days=day.weekday())


def _is_high_priority(priority: str) -> bool:
    return (priority or "").strip().lower() in _HIGH_PRIORITIES


def _new_mission_id() -> str:
    return f"mis_{secrets.token_hex(12)}"


def _ensure_utc(value: datetime) -> datetime:
    if value.tzinfo is None:
        return value.replace(tzinfo=UTC)
    return value.astimezone(UTC)


def classify_mission_intent(instruction: str) -> tuple[MissionIntent, bool]:
    """Classify a natural-language instruction into one of 5 mission intents.

    Returns ``(intent, also_include_micro_steps)``. Compound requests that ask
    for both schedule rebalancing and 5-minute micro-step breakdown (e.g.
    Contract §7.4's flagship example) route to ``replan`` with
    ``also_include_micro_steps=True``.
    """
    lowered = instruction.strip().casefold()

    has_replan_strong = any(kw in lowered for kw in _REPLAN_STRONG_KEYWORDS) or (
        "排期" in lowered and any(v in lowered for v in _REPLAN_SCHEDULE_VERBS)
    )
    has_replan_soft = any(kw in lowered for kw in _REPLAN_SOFT_KEYWORDS)
    has_friction = any(kw in lowered for kw in _FRICTION_KEYWORDS)
    has_dream = any(kw in lowered for kw in _DREAM_REVIEW_KEYWORDS)
    has_ecosystem = any(kw in lowered for kw in _ECOSYSTEM_SYNC_KEYWORDS)
    has_brief = any(kw in lowered for kw in _DAILY_BRIEF_KEYWORDS)

    if has_replan_strong and has_friction:
        return "replan", True
    if has_friction and not has_replan_strong:
        return "friction_break", True
    if has_dream and not has_replan_strong:
        return "dream_review", False
    if has_ecosystem and not has_replan_strong and not has_replan_soft:
        return "ecosystem_sync", False
    if has_replan_strong or (has_replan_soft and not has_brief):
        return "replan", has_friction
    if has_brief:
        return "daily_brief", False
    if has_ecosystem:
        return "ecosystem_sync", False
    return "daily_brief", False


def _matches_task_title(title: str, lowered_instruction: str) -> bool:
    cleaned = title.strip()
    if len(cleaned) >= 2 and cleaned.casefold() in lowered_instruction:
        return True
    tokens = [
        tok
        for tok in re.split(r"[\s,，。、：:；;「」『』()（）\[\]【】·\-_/]+", cleaned)
        if len(tok) >= 2 and tok not in _GENERIC_TITLE_STOPWORDS
    ]
    return any(tok.casefold() in lowered_instruction for tok in tokens)


# ---------------------------------------------------------------------------
# Savepoint-safe DB soft queries (zero InFailedSqlTransaction risk)
# ---------------------------------------------------------------------------


def _table_exists(session: Session, table_name: str) -> bool:
    reg = session.execute(
        text(
            "SELECT COALESCE("
            "to_regclass(:qualified), "
            "to_regclass(:plain)"
            ")"
        ),
        {"qualified": f"public.{table_name}", "plain": table_name},
    ).scalar_one_or_none()
    return bool(reg)


def _load_enabled_personal_skills(
    session: Session,
    user_id: int,
    *,
    limit: int = 8,
) -> list[dict[str, Any]]:
    """Soft-query enabled ``personal_skills`` strictly scoped to ``user_id``."""
    try:
        with session.begin_nested():
            if not _table_exists(session, "personal_skills"):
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
                    {"uid": user_id, "lim": max(1, min(limit, 20))},
                )
                .mappings()
                .all()
            )
    except Exception:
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
        updated_raw = row.get("updated_at")
        skills.append(
            {
                "skillId": str(row.get("public_id") or "").strip(),
                "slug": str(row.get("slug") or "").strip(),
                "title": title or "个人方法卡",
                "triggerCondition": str(row.get("trigger_condition") or "").strip(),
                "strategy": strategy or title,
                "confidence": confidence,
                "updatedAt": (
                    updated_raw.isoformat()
                    if updated_raw is not None and hasattr(updated_raw, "isoformat")
                    else (str(updated_raw) if updated_raw is not None else None)
                ),
            }
        )
    return skills


def _recall_user_memories(
    session: Session,
    *,
    user_id: int,
    instruction: str,
    goal_public_id: str | None,
    goal_db_id: int | None,
    now_utc: datetime,
    top_k: int = 5,
) -> list[RecalledMemoryOut]:
    """Recall active memories strictly via ``PostgresMemoryStore`` for ``user_id``.

    Prioritizes lexical matches for the instruction, then tops up with the
    highest-confidence active habits/preferences so real user memories always
    inform planning even when wording differs.
    """
    try:
        with session.begin_nested():
            if not _table_exists(session, "user_memory_items"):
                return []
            store = PostgresMemoryStore(session, user_id)
            recalled: list[RecalledMemoryOut] = []
            seen_ids: set[str] = set()

            if goal_public_id is not None:
                scoped_res = store.recall(
                    instruction,
                    goal_public_id=goal_public_id,
                    top_k=top_k,
                    as_of=now_utc,
                    record_recall=False,
                )
                for ev in scoped_res.events:
                    if ev.id not in seen_ids:
                        seen_ids.add(ev.id)
                        recalled.append(RecalledMemoryOut(memoryId=ev.id, content=ev.text))

            if len(recalled) < top_k:
                global_res = store.recall(
                    instruction,
                    top_k=top_k,
                    as_of=now_utc,
                    record_recall=False,
                )
                for ev in global_res.events:
                    if ev.id not in seen_ids and len(recalled) < top_k:
                        seen_ids.add(ev.id)
                        recalled.append(RecalledMemoryOut(memoryId=ev.id, content=ev.text))

            if len(recalled) < top_k:
                active_items = store.list_items(include_expired=False, as_of=now_utc)
                active_items.sort(
                    key=lambda item: (
                        1 if (goal_db_id is not None and item.goal_id == goal_db_id) else 0,
                        float(item.confidence),
                        _ensure_utc(item.valid_from),
                        item.id,
                    ),
                    reverse=True,
                )
                for item in active_items:
                    if item.public_id not in seen_ids and len(recalled) < top_k:
                        seen_ids.add(item.public_id)
                        recalled.append(
                            RecalledMemoryOut(memoryId=item.public_id, content=item.content)
                        )
            return recalled
    except Exception:
        return []


def _load_pending_telemetry(
    session: Session,
    *,
    user_id: int,
    scoped_goal_id: int | None,
) -> tuple[bool, list[_PendingTelemetrySnap]]:
    """Read-only savepoint query of ``pending_telemetry_records`` for ``user_id``."""
    try:
        with session.begin_nested():
            if not _table_exists(session, "pending_telemetry_records"):
                return False, []
            sql = (
                "SELECT public_id, source, title, summary, observed_minutes, goal_id "
                "FROM pending_telemetry_records "
                "WHERE user_id = :uid AND status = 'PENDING' "
            )
            params: dict[str, Any] = {"uid": user_id}
            if scoped_goal_id is not None:
                sql += "AND (goal_id = :gid OR goal_id IS NULL) "
                params["gid"] = scoped_goal_id
            sql += "ORDER BY created_at DESC, id DESC LIMIT 20"
            rows = session.execute(text(sql), params).mappings().all()
            records = [
                _PendingTelemetrySnap(
                    public_id=str(row["public_id"]),
                    source=str(row["source"] or "webhook"),
                    title=str(row["title"] or "外部动态"),
                    summary=str(row["summary"] or ""),
                    observed_minutes=max(0, int(row["observed_minutes"] or 0)),
                    goal_id=int(row["goal_id"]) if row["goal_id"] is not None else None,
                )
                for row in rows
            ]
            return True, records
    except Exception:
        return False, []


def _load_wechat_status(session: Session, *, user_id: int) -> _WechatSnap:
    """Read-only savepoint query of ``wechat_bindings`` for ``user_id``."""
    try:
        with session.begin_nested():
            if not _table_exists(session, "wechat_bindings"):
                return _WechatSnap(
                    table_available=False,
                    status="UNBOUND",
                    display_name=None,
                    recent_message_count=0,
                    last_active_at=None,
                )
            binding = session.execute(
                select(WechatBinding).where(WechatBinding.user_id == user_id)
            ).scalar_one_or_none()
            if binding is None:
                return _WechatSnap(
                    table_available=True,
                    status="UNBOUND",
                    display_name=None,
                    recent_message_count=0,
                    last_active_at=None,
                )
            raw_msgs = binding.recent_messages if isinstance(binding.recent_messages, list) else []
            return _WechatSnap(
                table_available=True,
                status=binding.status,
                display_name=binding.display_name,
                recent_message_count=len(raw_msgs),
                last_active_at=binding.last_active_at,
            )
    except Exception:
        return _WechatSnap(
            table_available=False,
            status="UNBOUND",
            display_name=None,
            recent_message_count=0,
            last_active_at=None,
        )


def _append_wechat_mission_brief(
    session: Session,
    *,
    user_id: int,
    headline: str,
    summary: str,
    proposal_id: str | None,
    now_utc: datetime,
) -> tuple[bool, str]:
    """Safely append a readable Chinese summary message to ``WechatBinding``.

    Never mutates business tables or ``goals.revision`` and never raises.
    """
    try:
        with session.begin_nested():
            if not _table_exists(session, "wechat_bindings"):
                return False, "当前环境暂未启用微信消息存储，已跳过通知推送"

            binding = session.execute(
                select(WechatBinding).where(WechatBinding.user_id == user_id)
            ).scalar_one_or_none()
            if binding is None:
                binding = WechatBinding(
                    user_id=user_id,
                    mode="SIMULATOR",
                    status="BOUND",
                    display_name="微信个人助手",
                    recent_messages=[],
                    last_active_at=now_utc,
                )
                session.add(binding)
                session.flush()
            else:
                if binding.mode == "SIMULATOR" and binding.status == "UNBOUND":
                    binding.status = "BOUND"
                if not binding.display_name:
                    binding.display_name = "微信个人助手"

            tail_hint = (
                "本次生成的调整草案已安全暂存，请回到工作台审阅确认后再统一生效。"
                if proposal_id is not None
                else "以上为当前实时执行摘要，未改动任何既有任务。"
            )
            brief_text = _clip(f"【个人助手简报】{headline}\n{summary}\n{tail_hint}", 1200)
            entry: dict[str, Any] = {
                "id": f"wx_{secrets.token_hex(12)}",
                "direction": "out",
                "text": brief_text,
                "proposalId": proposal_id,
                "createdAt": now_utc.isoformat(),
            }
            existing = list(binding.recent_messages or [])
            existing.append(entry)
            binding.recent_messages = existing[-MAX_WECHAT_RECENT_MESSAGES:]
            flag_modified(binding, "recent_messages")
            binding.last_active_at = now_utc
            binding.updated_at = now_utc
            session.flush()
            return True, "已将本次执行摘要写入你的微信消息流"
    except Exception:
        return False, "微信通道暂时不可用，已安全跳过通知推送"


# ---------------------------------------------------------------------------
# Phase 1: Context + memory loader (read-only session)
# ---------------------------------------------------------------------------


def _load_mission_context(
    session: Session,
    *,
    user: User,
    payload: AgentMissionRequest,
    intent: MissionIntent,
) -> tuple[_MissionContext, list[MissionStepOut]]:
    now_utc = datetime.now(UTC)
    zone = resolve_user_zone(user.timezone)
    today = now_utc.astimezone(zone).date()

    # Cross-user isolation check MUST run first before any other query.
    scoped_goal_row: Goal | None = None
    if payload.goalId is not None:
        scoped_goal_row = session.execute(
            select(Goal).where(
                Goal.public_id == payload.goalId,
                Goal.user_id == user.id,
            )
        ).scalar_one_or_none()
        if scoped_goal_row is None:
            raise ApiError(404, "RESOURCE_NOT_FOUND", GOAL_NOT_FOUND_MSG)

    # Step 1: Read all user goals, stages, tasks, logs, and weekly load
    t_ctx = time.perf_counter()
    goal_rows = list(
        session.execute(
            select(Goal).where(Goal.user_id == user.id).order_by(Goal.id.asc())
        )
        .scalars()
        .all()
    )
    stage_rows = list(
        session.execute(
            select(Stage)
            .join(Goal, Goal.id == Stage.goal_id)
            .where(Goal.user_id == user.id)
            .order_by(Stage.order_index.asc(), Stage.id.asc())
        )
        .scalars()
        .all()
    )
    task_rows = list(
        session.execute(
            select(Task)
            .join(Goal, Goal.id == Task.goal_id)
            .where(Goal.user_id == user.id)
            .order_by(Task.id.asc())
        )
        .scalars()
        .all()
    )
    log_rows = list(
        session.execute(
            select(ExecutionLog)
            .where(ExecutionLog.user_id == user.id)
            .order_by(ExecutionLog.recorded_at.desc(), ExecutionLog.id.desc())
        )
        .scalars()
        .all()
    )

    goals = tuple(
        _GoalSnap(
            id=g.id,
            public_id=g.public_id,
            title=g.title,
            category=g.category,
            priority=g.priority,
            due_date=g.due_date,
            weekly_available_minutes=g.weekly_available_minutes,
            revision=g.revision,
        )
        for g in goal_rows
    )
    goal_by_id = {g.id: g for g in goals}
    scoped_goal = goal_by_id[scoped_goal_row.id] if scoped_goal_row is not None else None

    stages = tuple(
        _StageSnap(
            id=s.id,
            public_id=s.public_id,
            goal_id=s.goal_id,
            title=s.title,
            order_index=s.order_index,
        )
        for s in stage_rows
    )
    tasks = tuple(
        _TaskSnap(
            id=t.id,
            public_id=t.public_id,
            goal_id=t.goal_id,
            stage_id=t.stage_id,
            parent_task_id=t.parent_task_id,
            title=t.title,
            status=cast(Literal["TODO", "IN_PROGRESS", "BLOCKED", "COMPLETED"], t.status),
            due_date=t.due_date,
            priority=t.priority,
            planned_minutes=t.planned_minutes,
            completion_criteria=t.completion_criteria,
            completed_at=t.completed_at,
        )
        for t in task_rows
    )
    logs = tuple(
        _LogSnap(
            task_id=lg.task_id,
            goal_id=lg.goal_id,
            actual_minutes=lg.actual_minutes,
            blocked_reason=lg.blocked_reason,
            recorded_at=_ensure_utc(lg.recorded_at),
        )
        for lg in log_rows
    )

    tasks_by_goal: dict[int, list[_TaskSnap]] = defaultdict(list)
    for t in tasks:
        tasks_by_goal[t.goal_id].append(t)

    active_goals = tuple(
        g
        for g in goals
        if not tasks_by_goal[g.id] or any(t.status != "COMPLETED" for t in tasks_by_goal[g.id])
    )

    # Real weekly remaining load & weekly capacity
    week_end = _week_start(today) + timedelta(days=6)
    scope_tasks = (
        [t for t in tasks if t.goal_id == scoped_goal.id]
        if scoped_goal is not None
        else list(tasks)
    )
    incomplete_scope_tasks = [t for t in scope_tasks if t.status != "COMPLETED"]
    this_week_remaining = sum(
        max(0, t.planned_minutes)
        for t in incomplete_scope_tasks
        if t.due_date is not None and t.due_date <= week_end
    )
    total_remaining = sum(max(0, t.planned_minutes) for t in incomplete_scope_tasks)

    capacity_goals = (
        (scoped_goal,)
        if scoped_goal is not None
        else (active_goals if active_goals else goals)
    )
    weekly_capacity = sum(
        (
            g.weekly_available_minutes
            if (g.weekly_available_minutes is not None and g.weekly_available_minutes > 0)
            else DEFAULT_GOAL_WEEKLY_CAPACITY
        )
        for g in capacity_goals
    )

    ctx_ms = _elapsed_ms(t_ctx)
    if not goals:
        ctx_label = "检查个人目标库与本周负荷"
        ctx_detail = "当前暂无活跃目标与待办任务，已准备好为你开启首个计划"
    elif scoped_goal is not None:
        ctx_label = f"读取目标「{_clip(scoped_goal.title, 18)}」与本周真实负荷"
        ctx_detail = (
            f"本周剩余 {this_week_remaining} 分钟 / {weekly_capacity} 分钟上限"
            f"（共 {len(incomplete_scope_tasks)} 项未完成任务，总待办 {total_remaining} 分钟）"
        )
    else:
        ctx_label = f"读取 {len(active_goals)} 个活跃目标与本周真实负荷"
        ctx_detail = (
            f"本周剩余 {this_week_remaining} 分钟 / {weekly_capacity} 分钟上限"
            f"（全部未完成共 {len(incomplete_scope_tasks)} 项 / {total_remaining} 分钟）"
        )

    steps: list[MissionStepOut] = [
        MissionStepOut(
            key="context",
            label=ctx_label,
            status="done",
            durationMs=ctx_ms,
            detail=ctx_detail,
        )
    ]

    # Step 2: Recall personal memories, enabled skills, and cognitive optimism ratio
    t_mem = time.perf_counter()
    recalled_memories = _recall_user_memories(
        session,
        user_id=user.id,
        instruction=payload.instruction,
        goal_public_id=scoped_goal.public_id if scoped_goal is not None else None,
        goal_db_id=scoped_goal.id if scoped_goal is not None else None,
        now_utc=now_utc,
        top_k=5,
    )
    enabled_skills_raw = _load_enabled_personal_skills(session, user.id, limit=8)
    applied_skills = [
        AppliedSkillOut(skillId=s["skillId"], title=s["title"])
        for s in enabled_skills_raw
        if s.get("skillId") and s.get("title")
    ]
    cognitive_profile = build_cognitive_profile(
        session,
        user.id,
        user_timezone=user.timezone,
        now=now_utc,
    )
    optimism_ratio = round(float(cognitive_profile.get("optimismRatio") or 1.0), 2)
    sample_count = int(cognitive_profile.get("sampleCount") or 0)
    mem_ms = _elapsed_ms(t_mem)

    if sample_count > 0:
        cal_detail = f"已按 {optimism_ratio:.2f}× 真实估时节奏校准（基于 {sample_count} 条执行样本）"
    else:
        cal_detail = f"当前按 {optimism_ratio:.2f}× 基线节奏评估（积累更多执行记录后会自动校准）"

    steps.append(
        MissionStepOut(
            key="memory",
            label=f"加载 {len(recalled_memories)} 条长期习惯与 {len(applied_skills)} 张个人方法卡",
            status="done",
            durationMs=mem_ms,
            detail=cal_detail,
        )
    )

    # Read-only patrol candidates when needed for daily_brief
    patrol_alerts: list[_PatrolAlertSnap] = []
    if intent == "daily_brief" and goals:
        candidates = evaluate_patrol_rules(
            session,
            user.id,
            now_utc=now_utc,
            today=today,
        )
        for cand in candidates:
            if scoped_goal is not None and cand.goal_id is not None and cand.goal_id != scoped_goal.id:
                continue
            patrol_alerts.append(
                _PatrolAlertSnap(
                    goal_id=cand.goal_id,
                    severity=cand.severity,
                    title=cand.title,
                    summary=cand.summary,
                )
            )

    # Read-only external telemetry + WeChat status when needed for ecosystem_sync
    telemetry_ok = False
    pending_telemetry: list[_PendingTelemetrySnap] = []
    wechat_snap = _WechatSnap(
        table_available=False,
        status="UNBOUND",
        display_name=None,
        recent_message_count=0,
        last_active_at=None,
    )
    if intent == "ecosystem_sync":
        telemetry_ok, pending_telemetry = _load_pending_telemetry(
            session,
            user_id=user.id,
            scoped_goal_id=scoped_goal.id if scoped_goal is not None else None,
        )
        wechat_snap = _load_wechat_status(session, user_id=user.id)

    ctx = _MissionContext(
        today=today,
        now_utc=now_utc,
        scoped_goal=scoped_goal,
        goals=goals,
        active_goals=active_goals,
        stages=stages,
        tasks=tasks,
        logs=logs,
        this_week_remaining_minutes=this_week_remaining,
        total_remaining_minutes=total_remaining,
        weekly_capacity_minutes=weekly_capacity,
        recalled_memories=tuple(recalled_memories),
        enabled_skills_raw=tuple(enabled_skills_raw),
        applied_skills=tuple(applied_skills),
        cognitive_profile=cognitive_profile,
        optimism_ratio=optimism_ratio,
        patrol_alerts=tuple(patrol_alerts),
        telemetry_table_available=telemetry_ok,
        pending_telemetry=tuple(pending_telemetry),
        wechat=wechat_snap,
    )
    return ctx, steps


# ---------------------------------------------------------------------------
# Candidate selection & CP-SAT snapshot helpers
# ---------------------------------------------------------------------------


def _select_target_goal_for_replan(ctx: _MissionContext) -> _GoalSnap | None:
    if ctx.scoped_goal is not None:
        return ctx.scoped_goal
    if not ctx.goals:
        return None

    tasks_by_goal: dict[int, list[_TaskSnap]] = defaultdict(list)
    for t in ctx.tasks:
        tasks_by_goal[t.goal_id].append(t)

    def _goal_score(g: _GoalSnap) -> tuple[int, int, int, int, int]:
        gtasks = tasks_by_goal.get(g.id, [])
        incomplete = [t for t in gtasks if t.status != "COMPLETED"]
        blocked_cnt = sum(1 for t in incomplete if t.status == "BLOCKED")
        overdue_cnt = sum(
            1 for t in incomplete if t.due_date is not None and t.due_date < ctx.today
        )
        total_mins = sum(max(0, t.planned_minutes) for t in incomplete)
        return (
            1 if incomplete else 0,
            blocked_cnt + overdue_cnt,
            len(incomplete),
            total_mins,
            -g.id,
        )

    return max(ctx.goals, key=_goal_score)


def _select_friction_candidate(
    ctx: _MissionContext,
    *,
    instruction: str,
    goal_id_filter: int | None = None,
) -> tuple[_TaskSnap | None, _GoalSnap | None]:
    """Select the highest-friction incomplete task (NEVER returns a COMPLETED task).

    Priority:
    1. Explicit title match in ``instruction`` (preferring BLOCKED, then >= 90m)
    2. BLOCKED tasks
    3. Incomplete tasks with ``planned_minutes >= 90``
    4. Remaining incomplete tasks (IN_PROGRESS before TODO, largest minutes first)
    """
    goal_by_id = {g.id: g for g in ctx.goals}
    effective_gid = (
        goal_id_filter
        if goal_id_filter is not None
        else (ctx.scoped_goal.id if ctx.scoped_goal is not None else None)
    )
    incomplete = [
        t
        for t in ctx.tasks
        if t.status != "COMPLETED" and (effective_gid is None or t.goal_id == effective_gid)
    ]
    if not incomplete:
        return None, (goal_by_id.get(effective_gid) if effective_gid is not None else None)

    lowered = instruction.strip().casefold()

    def _base_rank(t: _TaskSnap) -> tuple[int, int, int, date, int]:
        if t.status == "BLOCKED":
            tier = 0
        elif t.planned_minutes >= 90:
            tier = 1
        elif t.status == "IN_PROGRESS":
            tier = 2
        else:
            tier = 3
        due_sort = t.due_date or date(9999, 12, 31)
        return (
            tier,
            0 if _is_high_priority(t.priority) else 1,
            -t.planned_minutes,
            due_sort,
            t.id,
        )

    title_matched = [t for t in incomplete if _matches_task_title(t.title, lowered)]
    pool = title_matched if title_matched else incomplete
    chosen = min(pool, key=_base_rank)
    return chosen, goal_by_id.get(chosen.goal_id)


def _build_sim_goal_input(ctx: _MissionContext, goal: _GoalSnap) -> SimGoalInput:
    goal_stages = [s for s in ctx.stages if s.goal_id == goal.id]
    goal_tasks = [t for t in ctx.tasks if t.goal_id == goal.id]
    stage_by_id = {s.id: (s.public_id, s.order_index) for s in goal_stages}
    task_pub_by_id = {t.id: t.public_id for t in goal_tasks}

    actual_by_task: dict[int, int] = defaultdict(int)
    latest_by_task: dict[int, datetime] = {}
    for lg in ctx.logs:
        if lg.goal_id != goal.id:
            continue
        actual_by_task[lg.task_id] += max(0, lg.actual_minutes)
        prev = latest_by_task.get(lg.task_id)
        if prev is None or lg.recorded_at > prev:
            latest_by_task[lg.task_id] = lg.recorded_at

    sim_tasks: list[SimTaskInput] = []
    for t in goal_tasks:
        stage_pub, stage_ord = stage_by_id[t.stage_id]
        sim_tasks.append(
            SimTaskInput(
                public_id=t.public_id,
                stage_public_id=stage_pub,
                stage_order=stage_ord,
                parent_public_id=(
                    task_pub_by_id.get(t.parent_task_id)
                    if t.parent_task_id is not None
                    else None
                ),
                title=t.title,
                status=t.status,
                due_date=t.due_date,
                priority=t.priority,
                planned_minutes=t.planned_minutes,
                actual_minutes_total=actual_by_task.get(t.id, 0),
                latest_log_at=latest_by_task.get(t.id),
            )
        )
    sim_tasks.sort(key=lambda item: (item.stage_order, item.public_id))

    return SimGoalInput(
        goal_public_id=goal.public_id,
        revision=goal.revision,
        title=goal.title,
        due_date=goal.due_date,
        weekly_available_minutes=goal.weekly_available_minutes,
        today=ctx.today,
        tasks=tuple(sim_tasks),
        calibrated_optimism_ratio=ctx.optimism_ratio,
        personal_skills=ctx.enabled_skills_raw,
    )


def _place_micro_step_due(
    preferred: date,
    minutes: int,
    *,
    weekly_capacity: int | None,
    weekly_loads: dict[date, int],
    goal_due: date | None,
) -> date | None:
    if not weekly_capacity or weekly_capacity <= 0:
        return preferred
    horizon = max(goal_due or (preferred + timedelta(days=28)), preferred + timedelta(days=21))
    probe = preferred
    while probe <= horizon:
        wk = _week_start(probe)
        if weekly_loads.get(wk, 0) + minutes <= weekly_capacity:
            weekly_loads[wk] = weekly_loads.get(wk, 0) + minutes
            return probe
        probe = wk + timedelta(days=7)
    return None


def _build_replan_commands_from_variant(
    *,
    snapshot: dict[str, Any],
    goal: Goal,
    variant: ParetoVariantOut,
    today: date,
    attach_micro: tuple[str, str | None, str, str, list[FrictionMicroStep]] | None = None,
) -> tuple[list[dict[str, Any]], int]:
    """Build normalized commands for a Pareto variant with hard COMPLETED -> KEEP lock."""
    variant_by_id = {item.taskId: item for item in variant.tasks}
    variant_label = _VARIANT_LABELS.get(variant.key, variant.label)

    raw_commands: list[dict[str, Any]] = []
    for stage in snapshot["stages"]:
        raw_commands.append(
            {
                "operation": "KEEP",
                "entityType": "STAGE",
                "targetId": stage["stageId"],
                "localRef": None,
                "after": None,
                "reason": "保留现有阶段结构。",
            }
        )

    updated_count = 0
    projected_tasks: list[dict[str, Any]] = []
    for snap_task in snapshot["tasks"]:
        tid = snap_task["taskId"]
        # Absolute invariant: COMPLETED tasks are unconditionally KEEP.
        if snap_task["status"] == "COMPLETED":
            raw_commands.append(
                {
                    "operation": "KEEP",
                    "entityType": "TASK",
                    "targetId": tid,
                    "localRef": None,
                    "after": None,
                    "reason": "已完成任务严格锁定保留，不做任何改动。",
                }
            )
            projected_tasks.append(dict(snap_task))
            continue

        sim_t = variant_by_id.get(tid)
        if sim_t is None or sim_t.operation == "KEEP" or sim_t.lockedKeep:
            raw_commands.append(
                {
                    "operation": "KEEP",
                    "entityType": "TASK",
                    "targetId": tid,
                    "localRef": None,
                    "after": None,
                    "reason": f"排期重平衡（{variant_label}）保持该任务不变。",
                }
            )
            projected_tasks.append(dict(snap_task))
            continue

        target_due = sim_t.newDueDate if sim_t.newDueDate is not None else snap_task["dueDate"]
        target_minutes = sim_t.newMinutes
        if target_due == snap_task["dueDate"] and target_minutes == snap_task["plannedMinutes"]:
            raw_commands.append(
                {
                    "operation": "KEEP",
                    "entityType": "TASK",
                    "targetId": tid,
                    "localRef": None,
                    "after": None,
                    "reason": f"排期重平衡（{variant_label}）无需调整该任务。",
                }
            )
            projected_tasks.append(dict(snap_task))
            continue

        updated_count += 1
        after_dict = {
            "title": snap_task["title"],
            "stageRef": snap_task["stageRef"],
            "parentTaskRef": snap_task["parentTaskRef"],
            "status": snap_task["status"],
            "dueDate": target_due,
            "priority": snap_task["priority"],
            "plannedMinutes": target_minutes,
            "completionCriteria": snap_task["completionCriteria"],
        }
        raw_commands.append(
            {
                "operation": "UPDATE",
                "entityType": "TASK",
                "targetId": tid,
                "localRef": None,
                "after": after_dict,
                "reason": f"个人助手排期重平衡（{variant_label}）调整任务排期。",
            }
        )
        projected_tasks.append({"taskId": tid, **after_dict})

    # Optional micro-step CREATE commands when variant itself needed zero shifts
    if attach_micro is not None:
        stage_pub_id, attach_parent_pub_id, priority, _task_title, steps_list = attach_micro
        weekly_loads = _weekly_load_map(projected_tasks)
        for idx, step in enumerate(steps_list, start=1):
            preferred = today + timedelta(days=idx - 1)
            due = _place_micro_step_due(
                preferred,
                step.plannedMinutes,
                weekly_capacity=goal.weekly_available_minutes,
                weekly_loads=weekly_loads,
                goal_due=goal.due_date,
            )
            raw_commands.append(
                {
                    "operation": "CREATE",
                    "entityType": "TASK",
                    "targetId": None,
                    "localRef": f"mission-micro-{idx}",
                    "after": {
                        "title": step.title,
                        "stageRef": stage_pub_id,
                        "parentTaskRef": attach_parent_pub_id,
                        "status": "TODO",
                        "dueDate": due.isoformat() if due is not None else None,
                        "priority": priority,
                        "plannedMinutes": step.plannedMinutes,
                        "completionCriteria": step.completionCriteria,
                    },
                    "reason": "个人助手同步拆出 5 分钟零阻力微步，降低启动摩擦。",
                }
            )
            updated_count += 1

    return normalize_commands(raw_commands), updated_count


def _stage_replan_proposal(
    session: Session,
    *,
    user: User,
    goal_public_id: str,
    sim_result: ParetoSimulateResponse,
    today: date,
    optimism_ratio: float,
    instruction: str,
    executor_owner: str,
    micro_target: tuple[_TaskSnap, list[FrictionMicroStep]] | None = None,
) -> tuple[str | None, ParetoVariantOut | None, int]:
    """Persist a verified ``Proposal(status='PENDING_REVIEW')`` for the best feasible variant.

    Never writes ``goals``, ``stages``, ``tasks``, or advances ``goals.revision``.
    """
    goal = session.execute(
        select(Goal).where(Goal.public_id == goal_public_id, Goal.user_id == user.id)
    ).scalar_one_or_none()
    if goal is None:
        raise ApiError(404, "RESOURCE_NOT_FOUND", GOAL_NOT_FOUND_MSG)

    now = datetime.now(UTC)
    snapshot = capture_source(session, goal)
    snapshot["capturedAt"] = now.isoformat()

    # Prefer balanced, then conservative, then sprint
    order_keys = ("balanced", "conservative", "sprint")
    by_key = {v.key: v for v in sim_result.variants}
    ordered_variants = [by_key[k] for k in order_keys if k in by_key] + [
        v for v in sim_result.variants if v.key not in order_keys
    ]

    chosen_variant: ParetoVariantOut | None = None
    chosen_commands: list[dict[str, Any]] | None = None
    chosen_diffs: list[dict[str, Any]] | None = None
    chosen_changed = 0

    for variant in ordered_variants:
        commands, changed_cnt = _build_replan_commands_from_variant(
            snapshot=snapshot,
            goal=goal,
            variant=variant,
            today=today,
            attach_micro=None,
        )
        if not has_effective_change(commands):
            continue
        try:
            diffs = evaluate_commands(
                commands,
                snapshot,
                weekly_capacity=goal.weekly_available_minutes,
            )
        except ApiError:
            continue
        chosen_variant = variant
        chosen_commands = commands
        chosen_diffs = diffs
        chosen_changed = changed_cnt
        break

    # If all variants kept every task unchanged, and the user also asked for
    # micro-step breakdown on a non-completed task, attach the 3 micro-steps.
    if chosen_commands is None and ordered_variants and micro_target is not None:
        target_task, micro_steps = micro_target
        if target_task.status != "COMPLETED" and micro_steps:
            stage_pub = session.execute(
                select(Stage.public_id).where(
                    Stage.id == target_task.stage_id, Stage.goal_id == goal.id
                )
            ).scalar_one_or_none()
            parent_pub: str | None = None
            if target_task.parent_task_id is None:
                parent_pub = target_task.public_id
            else:
                parent_pub = session.execute(
                    select(Task.public_id).where(
                        Task.id == target_task.parent_task_id, Task.goal_id == goal.id
                    )
                ).scalar_one_or_none()
            if stage_pub is not None:
                commands, changed_cnt = _build_replan_commands_from_variant(
                    snapshot=snapshot,
                    goal=goal,
                    variant=ordered_variants[0],
                    today=today,
                    attach_micro=(
                        stage_pub,
                        parent_pub,
                        target_task.priority,
                        target_task.title,
                        micro_steps,
                    ),
                )
                if has_effective_change(commands):
                    try:
                        diffs = evaluate_commands(
                            commands,
                            snapshot,
                            weekly_capacity=goal.weekly_available_minutes,
                        )
                        chosen_variant = ordered_variants[0]
                        chosen_commands = commands
                        chosen_diffs = diffs
                        chosen_changed = changed_cnt
                    except ApiError:
                        pass

    if chosen_commands is None or chosen_diffs is None or chosen_variant is None:
        fallback_variant = ordered_variants[0] if ordered_variants else None
        return None, fallback_variant, 0

    variant_label = _VARIANT_LABELS.get(chosen_variant.key, chosen_variant.label)
    summary_text = _clip(
        f"个人助手周排期重平衡（{variant_label}，按 {optimism_ratio:.2f}× 估时校准）："
        f"拟调整 {chosen_changed} 项未完成任务，已完成进度全部锁定保护。",
        2000,
    )
    fp_payload = {
        "source": "agent_mission_replan",
        "goalId": goal.public_id,
        "variantKey": chosen_variant.key,
        "instruction": instruction[:200],
        "commands": chosen_commands,
    }
    fingerprint = hashlib.sha256(
        json.dumps(fp_payload, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode(
            "utf-8"
        )
    ).hexdigest()

    mode: Literal["INITIAL", "ADJUSTMENT"] = (
        "ADJUSTMENT" if (snapshot["stages"] or snapshot["tasks"]) else "INITIAL"
    )
    attempt = PlanningAttempt(
        user_id=user.id,
        goal_id=goal.id,
        client_request_id=str(uuid4()),
        request_fingerprint=fingerprint,
        mode=mode,
        status="PENDING_REVIEW",
        source_version=goal.revision,
        started_at=now,
        deadline_at=now + timedelta(seconds=60),
        finished_at=now,
        executor_owner=executor_owner,
        executor_epoch=1,
        lease_expires_at=now + timedelta(seconds=60),
    )
    session.add(attempt)
    session.flush()

    proposal = Proposal(
        user_id=user.id,
        goal_id=goal.id,
        attempt_id=attempt.id,
        mode=mode,
        status="PENDING_REVIEW",
        proposal_revision=1,
        source_version=goal.revision,
        source_captured_at=now,
        source_snapshot=snapshot,
        commands=chosen_commands,
        diffs=chosen_diffs,
        summary=summary_text,
    )
    session.add(proposal)
    session.commit()
    return proposal.public_id, chosen_variant, chosen_changed


# ---------------------------------------------------------------------------
# Intent executors
# ---------------------------------------------------------------------------


def _run_empty_goal_brief(
    ctx: _MissionContext,
    steps: list[MissionStepOut],
    *,
    original_intent: MissionIntent,
) -> tuple[MissionIntent, str, str, str | None, list[FrictionMicroStep], list[SuggestedActionOut]]:
    t_step = time.perf_counter()
    note = (
        "当前尚未创建目标，已自动切换为轻量引导简报，先建立首个目标后即可重排或拆解任务"
        if original_intent in ("replan", "friction_break")
        else "当前目标库为空，建议先创建一个明确的目标与截止日期"
    )
    steps.append(
        MissionStepOut(
            key="brief",
            label="生成空目标库起步引导",
            status="done",
            durationMs=_elapsed_ms(t_step),
            detail=note,
        )
    )
    headline = "当前还没有活跃目标，先创建一个小目标开启行动吧"
    summary = (
        "目前你的目标库中暂无活跃目标与待办任务，本周负荷为 0 分钟。"
        "你可以先创建一个近期最想推进的目标（设定截止日期与每周可投入时间），"
        "随后即可让我帮你自动拆解微步、平衡排期并持续跟踪节奏。"
    )
    actions = [
        SuggestedActionOut(
            type="open_sandbox",
            label="新建首个目标并开始规划",
            payload={},
        )
    ]
    return "daily_brief", headline, summary, None, [], actions


def _run_daily_brief(
    ctx: _MissionContext,
    steps: list[MissionStepOut],
) -> tuple[str, str, list[SuggestedActionOut]]:
    t_brief = time.perf_counter()
    goal_by_id = {g.id: g for g in ctx.goals}
    scoped_tasks = (
        [t for t in ctx.tasks if t.goal_id == ctx.scoped_goal.id]
        if ctx.scoped_goal is not None
        else list(ctx.tasks)
    )
    incomplete = [t for t in scoped_tasks if t.status != "COMPLETED"]
    completed_count = len(scoped_tasks) - len(incomplete)
    blocked = [t for t in incomplete if t.status == "BLOCKED"]
    overdue = [t for t in incomplete if t.due_date is not None and t.due_date < ctx.today]
    due_today = [t for t in incomplete if t.due_date is not None and t.due_date == ctx.today]

    def _priority_sort_key(t: _TaskSnap) -> tuple[int, int, date, int, int]:
        if t.status == "BLOCKED":
            bucket = 0
        elif t.due_date is not None and t.due_date < ctx.today:
            bucket = 1
        elif t.due_date is not None and t.due_date == ctx.today:
            bucket = 2
        elif t.status == "IN_PROGRESS":
            bucket = 3
        else:
            bucket = 4
        return (
            bucket,
            0 if _is_high_priority(t.priority) else 1,
            t.due_date or date(9999, 12, 31),
            -t.planned_minutes,
            t.id,
        )

    ranked = sorted(incomplete, key=_priority_sort_key)
    top_task = ranked[0] if ranked else None
    alert_count = len(ctx.patrol_alerts)

    brief_ms = _elapsed_ms(t_brief)
    risk_brief = (
        f"发现 {alert_count} 条巡检提醒（逾期 {len(overdue)} 项、受阻 {len(blocked)} 项）"
        if (alert_count or overdue or blocked)
        else "未发现逾期或受阻高风险项"
    )
    steps.append(
        MissionStepOut(
            key="brief",
            label="汇总今日最优先待办与风险巡检",
            status="done",
            durationMs=brief_ms,
            detail=risk_brief,
        )
    )

    active_count = len(ctx.active_goals) if ctx.scoped_goal is None else 1
    if top_task is None:
        headline = f"当前全部 {completed_count} 项任务已完成，整体节奏非常稳健"
        summary = (
            f"覆盖 {len(ctx.goals)} 个目标，共 {completed_count} 项任务均已收官，"
            f"本周剩余负荷 0 分钟 / {ctx.weekly_capacity_minutes} 分钟上限。"
            "现在适合回顾沉淀方法卡，或规划下一阶段的新里程碑。"
        )
        primary_goal = ctx.scoped_goal or (ctx.goals[0] if ctx.goals else None)
        actions = [
            SuggestedActionOut(
                type="open_sandbox",
                label="查看全局排期与下一阶段规划",
                payload={"goalId": primary_goal.public_id} if primary_goal is not None else {},
            )
        ]
        return headline, summary, actions

    top_goal = goal_by_id.get(top_task.goal_id)
    top_goal_pub = top_goal.public_id if top_goal is not None else ""
    headline = f"今日行动简报：{active_count} 个活跃目标，最优先推进「{_clip(top_task.title, 24)}」"

    top_lines = "、".join(
        f"「{_clip(t.title, 20)}」（{t.due_date.isoformat() if t.due_date else '弹性日期'}，{t.planned_minutes} 分钟）"
        for t in ranked[:3]
    )
    load_ratio_pct = (
        int(round((ctx.this_week_remaining_minutes / ctx.weekly_capacity_minutes) * 100))
        if ctx.weekly_capacity_minutes > 0
        else 0
    )
    parts: list[str] = [
        f"当前共有 {active_count} 个活跃目标、{len(incomplete)} 项未完成任务（已完成 {completed_count} 项），"
        f"本周剩余负荷 {ctx.this_week_remaining_minutes} 分钟 / {ctx.weekly_capacity_minutes} 分钟上限"
        f"（负荷占比 {load_ratio_pct}%）。",
        f"建议今天最先推进：{top_lines}。",
    ]
    if due_today:
        parts.append(f"今日到期 {len(due_today)} 项，建议优先收口。")
    if ctx.patrol_alerts:
        alert_titles = "；".join(_clip(a.title, 40) for a in ctx.patrol_alerts[:2])
        parts.append(f"风险巡检提醒（共 {alert_count} 条）：{alert_titles}。")
    elif overdue or blocked:
        parts.append(f"需留意 {len(overdue)} 项逾期任务与 {len(blocked)} 项受阻任务。")
    else:
        parts.append("当前未发现逾期或阻塞风险，按既有节奏稳步推进即可。")

    actions = []
    if top_task.status == "BLOCKED" or top_task.planned_minutes >= 90:
        actions.append(
            SuggestedActionOut(
                type="start_5min",
                label="把首要高阻力任务拆出 5 分钟起步步",
                payload={"goalId": top_goal_pub, "taskId": top_task.public_id},
            )
        )
    actions.append(
        SuggestedActionOut(
            type="open_sandbox",
            label="进入排期沙盘微调本周节奏",
            payload={"goalId": top_goal_pub},
        )
    )
    return headline, "".join(parts), actions


def _run_dream_review(
    ctx: _MissionContext,
    steps: list[MissionStepOut],
) -> tuple[str, str, list[SuggestedActionOut]]:
    t_rev = time.perf_counter()
    scoped_goal = ctx.scoped_goal
    scoped_tasks = (
        [t for t in ctx.tasks if t.goal_id == scoped_goal.id]
        if scoped_goal is not None
        else list(ctx.tasks)
    )
    scoped_logs = (
        [lg for lg in ctx.logs if lg.goal_id == scoped_goal.id]
        if scoped_goal is not None
        else list(ctx.logs)
    )

    cutoff_7d = ctx.now_utc - timedelta(days=7)
    recent_logs = [lg for lg in scoped_logs if lg.recorded_at >= cutoff_7d]
    total_logged_mins = sum(max(0, lg.actual_minutes) for lg in scoped_logs)
    recent_logged_mins = sum(max(0, lg.actual_minutes) for lg in recent_logs)
    blocked_log_cnt = sum(1 for lg in scoped_logs if lg.blocked_reason and lg.blocked_reason.strip())

    completed_cnt = sum(1 for t in scoped_tasks if t.status == "COMPLETED")
    total_cnt = len(scoped_tasks)
    completion_rate_30d = float(ctx.cognitive_profile.get("completionRate30d") or 0.0)
    completion_pct = int(round(completion_rate_30d * 100))
    golden_windows = [str(w) for w in (ctx.cognitive_profile.get("goldenWindows") or []) if w]
    windows_label = "、".join(golden_windows[:2]) if golden_windows else "09:00-11:00"
    friction_candidates = [
        item
        for item in (ctx.cognitive_profile.get("frictionCandidates") or [])
        if isinstance(item, dict)
        and (scoped_goal is None or str(item.get("goalId") or "") == scoped_goal.public_id)
    ]

    rev_ms = _elapsed_ms(t_rev)
    steps.append(
        MissionStepOut(
            key="review",
            label="汇总执行日志、估算偏差与个人方法卡复盘",
            status="done",
            durationMs=rev_ms,
            detail=(
                f"累计 {len(scoped_logs)} 条执行记录（实投入 {total_logged_mins} 分钟），"
                f"近 30 天完成率 {completion_pct}%，估算系数 {ctx.optimism_ratio:.2f}×"
            ),
        )
    )

    skill_count = len(ctx.applied_skills)
    mem_count = len(ctx.recalled_memories)
    headline = (
        f"深度复盘完成：近 30 天完成率 {completion_pct}%，真实估算节奏 {ctx.optimism_ratio:.2f}×"
    )

    summary_parts: list[str] = [
        f"共回看 {len(scoped_logs)} 条真实执行记录（近 7 天投入 {recent_logged_mins} 分钟，"
        f"任务完成 {completed_cnt}/{total_cnt} 项，近 30 天完成率 {completion_pct}%）。"
    ]
    if ctx.optimism_ratio >= 1.15:
        extra_pct = int(round((ctx.optimism_ratio - 1.0) * 100))
        summary_parts.append(
            f"你的真实耗时约为预估的 {ctx.optimism_ratio:.2f}×（偏乐观），"
            f"后续排期建议自动多留约 {extra_pct}% 缓冲，并将核心任务锁定在黄金专注时段 {windows_label}。"
        )
    elif ctx.optimism_ratio <= 0.85:
        summary_parts.append(
            f"你的真实耗时约为预估的 {ctx.optimism_ratio:.2f}×（推进高效），"
            f"可在黄金专注时段 {windows_label} 适度提升重点交付密度。"
        )
    else:
        summary_parts.append(
            f"你的估时准确度很稳健（系数 {ctx.optimism_ratio:.2f}×），"
            f"建议继续守住 {windows_label} 的高能深度时段。"
        )

    if skill_count > 0:
        skill_titles = "、".join(f"「{_clip(s.title, 18)}」" for s in ctx.applied_skills[:3])
        summary_parts.append(f"当前已启用 {skill_count} 张个人方法卡：{skill_titles}。")
    else:
        summary_parts.append("当前尚未启用个人方法卡，积累更多执行日志后可随时提炼专属执行策略。")

    if mem_count > 0:
        summary_parts.append(
            f"本次同步召回 {mem_count} 条个人习惯记忆（如「{_clip(ctx.recalled_memories[0].content, 30)}」）。"
        )
    if blocked_log_cnt > 0 or friction_candidates:
        if friction_candidates:
            top_f = friction_candidates[0]
            summary_parts.append(
                f"需要留意的启动阻力项：「{_clip(str(top_f.get('title') or ''), 22)}」，"
                "建议下次优先拆出 5 分钟起步动作再动手。"
            )
        else:
            summary_parts.append(f"历史记录中有 {blocked_log_cnt} 次受阻反馈，建议对大块任务提前拆小。")

    actions: list[SuggestedActionOut] = []
    if friction_candidates:
        top_f = friction_candidates[0]
        actions.append(
            SuggestedActionOut(
                type="start_5min",
                label="对高阻力任务拆出 5 分钟起步步",
                payload={
                    "goalId": str(top_f.get("goalId") or ""),
                    "taskId": str(top_f.get("taskId") or ""),
                },
            )
        )
    primary_goal = scoped_goal or (ctx.active_goals[0] if ctx.active_goals else (ctx.goals[0] if ctx.goals else None))
    actions.append(
        SuggestedActionOut(
            type="open_sandbox",
            label="按最新估时节奏校准下周排期",
            payload={"goalId": primary_goal.public_id} if primary_goal is not None else {},
        )
    )
    return headline, "".join(summary_parts), actions


def _run_ecosystem_sync(
    ctx: _MissionContext,
    steps: list[MissionStepOut],
) -> tuple[str, str, list[SuggestedActionOut]]:
    t_eco = time.perf_counter()
    pending = ctx.pending_telemetry
    pending_count = len(pending)
    total_obs_minutes = sum(rec.observed_minutes for rec in pending)

    by_source: dict[str, int] = defaultdict(int)
    for rec in pending:
        label = _SOURCE_DISPLAY_NAMES.get(rec.source.lower(), rec.source)
        by_source[label] += 1

    if not ctx.wechat.table_available:
        wechat_desc = "当前环境未启用微信通道记录"
    elif ctx.wechat.status == "BOUND":
        wechat_desc = (
            f"微信个人助手已连接（近期保留 {ctx.wechat.recent_message_count} 条交互消息）"
        )
    elif ctx.wechat.status == "WAITING_SCAN":
        wechat_desc = "微信通道正在等待扫码确认绑定"
    else:
        wechat_desc = "微信通道尚未绑定，可随时前往连接中心开启"

    eco_ms = _elapsed_ms(t_eco)
    if not ctx.telemetry_table_available:
        step_status: MissionStepStatus = "warning"
        step_detail = f"外部收件箱暂未初始化；{wechat_desc}"
    else:
        step_status = "done"
        step_detail = f"发现 {pending_count} 条待确认外部动态（累计 {total_obs_minutes} 分钟）；{wechat_desc}"

    steps.append(
        MissionStepOut(
            key="ecosystem",
            label="检查外部遥测收件箱与微信通道状态",
            status=step_status,
            durationMs=eco_ms,
            detail=step_detail,
        )
    )

    if pending_count > 0:
        source_summary = "、".join(
            f"{src} {cnt} 条" for src, cnt in sorted(by_source.items(), key=lambda item: -item[1])
        )
        preview_titles = "、".join(
            f"「{_clip(rec.title, 22)}」（{rec.observed_minutes} 分钟）" for rec in pending[:3]
        )
        headline = (
            f"外部收件箱发现 {pending_count} 条待确认动态（累计 {total_obs_minutes} 分钟），等待你核对入账"
        )
        summary = (
            f"已为你只读扫描外部收件箱：来自 {source_summary}，近期动态包括 {preview_titles}。"
            f"{wechat_desc}。"
            "为保护你的真实执行记录，所有外部动态均保持待确认状态，不会自动写入执行日志，请前往连接中心逐项核对确认。"
        )
        action_label = f"前往收件箱确认 {pending_count} 条外部动态"
    else:
        headline = "外部收件箱已清空，当前无待确认的外部动态"
        summary = (
            f"已为你检查外部同步通道：目前没有等待确认的外部活动记录。{wechat_desc}。"
            "当你有新的代码提交、刷题或外部学习动态同步进来时，会先安全暂存在收件箱等你确认。"
        )
        action_label = "前往连接中心管理微信与外部通道"

    actions = [
        SuggestedActionOut(
            type="open_connect",
            label=action_label,
            payload={
                "pendingCount": pending_count,
                "observedMinutes": total_obs_minutes,
                "wechatStatus": ctx.wechat.status,
            },
        )
    ]
    return headline, summary, actions


async def _run_replan(
    *,
    session_factory: Any,
    user: User,
    ctx: _MissionContext,
    payload: AgentMissionRequest,
    include_micro_steps: bool,
    steps: list[MissionStepOut],
    executor_owner: str,
) -> tuple[str, str, str | None, list[FrictionMicroStep], list[SuggestedActionOut]]:
    target_goal = _select_target_goal_for_replan(ctx)
    assert target_goal is not None

    goal_tasks = [t for t in ctx.tasks if t.goal_id == target_goal.id]
    incomplete_tasks = [t for t in goal_tasks if t.status != "COMPLETED"]
    completed_count = len(goal_tasks) - len(incomplete_tasks)

    if not incomplete_tasks:
        t_done = time.perf_counter()
        if completed_count > 0:
            detail = f"目标「{_clip(target_goal.title, 20)}」全部 {completed_count} 项任务已完成并锁定保护，无需调整排期"
            headline = f"目标「{_clip(target_goal.title, 22)}」已全部完成，无需重新排期"
            summary = (
                f"该目标下的 {completed_count} 项任务均已收官并受保护，不会做任何改动。"
                "如需规划下一阶段任务，可以新建后续里程碑。"
            )
        else:
            detail = f"目标「{_clip(target_goal.title, 20)}」尚无待排期任务"
            headline = f"目标「{_clip(target_goal.title, 22)}」暂无待排期任务"
            summary = "该目标下还没有可安排的任务条目，建议先拆分初始任务后再进行周排期平衡。"
        steps.append(
            MissionStepOut(
                key="solve",
                label="核对目标任务与排期可行性",
                status="done",
                durationMs=_elapsed_ms(t_done),
                detail=detail,
            )
        )
        return (
            headline,
            summary,
            None,
            [],
            [
                SuggestedActionOut(
                    type="open_sandbox",
                    label="前往目标沙盘查看详情",
                    payload={"goalId": target_goal.public_id},
                )
            ],
        )

    # Pure CPU simulation off the event loop (DB session is already closed!)
    sim_input = _build_sim_goal_input(ctx, target_goal)
    sim_request = ParetoSimulateRequest(
        applyCognitiveCalibration=True,
        reasoningDepth=payload.reasoningDepth,
    )
    t_solve = time.perf_counter()
    sim_result: ParetoSimulateResponse = await anyio.to_thread.run_sync(
        run_pareto_simulation,
        sim_input,
        sim_request,
    )
    solve_ms = _elapsed_ms(t_solve)

    # Optional micro-step generation when user also mentioned stuck/5-min tasks
    micro_steps: list[FrictionMicroStep] = []
    micro_target_task: _TaskSnap | None = None
    if include_micro_steps:
        chosen_task, _ = _select_friction_candidate(
            ctx,
            instruction=payload.instruction,
            goal_id_filter=target_goal.id,
        )
        if chosen_task is not None and chosen_task.status != "COMPLETED":
            micro_target_task = chosen_task
            _, micro_steps = generate_micro_steps(
                task_title=chosen_task.title,
                task_status=chosen_task.status,
                planned_minutes=chosen_task.planned_minutes,
                completion_criteria=chosen_task.completion_criteria,
                goal_title=target_goal.title,
                goal_category=target_goal.category,
                reason=payload.instruction,
            )

    # INFEASIBLE path: clear Chinese conflict diagnosis + relaxation options, NO illegal proposal
    if sim_result.solverStatus == "INFEASIBLE":
        conflict = sim_result.conflict
        conflict_summary = (
            conflict.summary
            if conflict is not None
            else "当前截止日期与单日/每周时间预算存在硬冲突，无法同时满足全部任务排期。"
        )
        core_size = conflict.coreSize if conflict is not None else 0
        steps.append(
            MissionStepOut(
                key="solve",
                label="运行约束求解与冲突核定位",
                status="warning",
                durationMs=solve_ms,
                detail=f"定位到 {core_size} 条最小冲突约束，已生成可执行解套建议（未强写非法方案）",
            )
        )

        cf_advice = ""
        first_relaxed: list[str] = []
        if conflict is not None and conflict.counterfactuals:
            first_relaxed = list(conflict.counterfactuals[0].relaxedAssumptions)
            cf_lines = "；".join(
                f"{cf.label}（{cf.summary}）" for cf in conflict.counterfactuals[:2]
            )
            cf_advice = f"推荐解套方向：{cf_lines}。"
        elif conflict is not None and conflict.involves:
            relax_hints = "、".join(item.relaxLabel for item in conflict.involves[:2])
            cf_advice = f"建议优先尝试：{relax_hints}。"

        headline = f"目标「{_clip(target_goal.title, 20)}」当前排期存在容量冲突，已定位解套路径"
        micro_note = (
            f"同时已为你将「{_clip(micro_target_task.title, 18)}」拆出 5 分钟零阻力起步步，方便先动手破冰。"
            if (micro_steps and micro_target_task is not None)
            else ""
        )
        summary = (
            f"在 {ctx.optimism_ratio:.2f}× 真实估时节奏下，{conflict_summary}"
            f"{cf_advice}{micro_note}为确保排期可靠，本次未强行生成超载草案，建议在沙盘中一键松弛瓶颈约束。"
        )
        actions = [
            SuggestedActionOut(
                type="open_sandbox",
                label="打开沙盘查看冲突并一键解套",
                payload={
                    "goalId": target_goal.public_id,
                    "relaxedAssumptions": first_relaxed,
                },
            )
        ]
        if micro_steps and micro_target_task is not None:
            actions.append(
                SuggestedActionOut(
                    type="start_5min",
                    label="先执行 5 分钟起步微步",
                    payload={
                        "goalId": target_goal.public_id,
                        "taskId": micro_target_task.public_id,
                    },
                )
            )
        return headline, summary, None, micro_steps, actions

    # FEASIBLE / OPTIMAL path: stage recommended variant into PENDING_REVIEW Proposal
    rounds_note = (
        f"并完成 {sim_result.verificationTrace.roundsRun} 轮自检"
        if sim_result.verificationTrace is not None
        else ""
    )
    steps.append(
        MissionStepOut(
            key="solve",
            label="运行约束求解与多轮自检",
            status="done",
            durationMs=solve_ms,
            detail=(
                f"生成 {len(sim_result.variants)} 套可行排期方案{rounds_note}，"
                f"{completed_count} 项已完成进度已锁定保护"
            ),
        )
    )

    t_stage = time.perf_counter()
    with session_scope(session_factory) as write_session:
        proposal_id, chosen_variant, changed_count = _stage_replan_proposal(
            write_session,
            user=user,
            goal_public_id=target_goal.public_id,
            sim_result=sim_result,
            today=ctx.today,
            optimism_ratio=ctx.optimism_ratio,
            instruction=payload.instruction,
            executor_owner=executor_owner,
            micro_target=(
                (micro_target_task, micro_steps)
                if (micro_target_task is not None and micro_steps)
                else None
            ),
        )
    stage_ms = _elapsed_ms(t_stage)

    skill_prefix = (
        f"结合 {len(ctx.applied_skills)} 张个人方法卡与 "
        if ctx.applied_skills
        else "结合历史习惯与 "
    )
    variant_label = (
        _VARIANT_LABELS.get(chosen_variant.key, chosen_variant.label)
        if chosen_variant is not None
        else "均衡推进"
    )

    if proposal_id is not None:
        steps.append(
            MissionStepOut(
                key="stage",
                label="起草变更确认单等待你拍板",
                status="done",
                durationMs=stage_ms,
                detail=f"已安全暂存 {changed_count} 项调整（{variant_label}），确认后统一生效",
            )
        )
        headline = f"已为你{skill_prefix}{ctx.optimism_ratio:.2f}× 真实节奏完成周排期重平衡"
        finish_note = (
            f"预计 {chosen_variant.estimatedFinishDate} 收官，峰值周负荷 {chosen_variant.peakWeeklyMinutes} 分钟，"
            f"预留缓冲 {chosen_variant.bufferDays} 天。"
            if chosen_variant is not None
            else ""
        )
        micro_note = (
            f"同时已将「{_clip(micro_target_task.title, 18)}」拆出 {len(micro_steps)} 条微步（首步仅需 5 分钟）。"
            if (micro_steps and micro_target_task is not None)
            else ""
        )
        summary = (
            f"针对目标「{_clip(target_goal.title, 22)}」起草了「{variant_label}」重平衡方案，"
            f"拟调整 {changed_count} 项待办任务，全部 {completed_count} 项已完成任务已严格锁定不动。"
            f"{finish_note}{micro_note}方案已安全暂存，确认后才会正式写入你的计划。"
        )
        actions = [
            SuggestedActionOut(
                type="review_proposal",
                label="查看并确认变更",
                payload={"proposalId": proposal_id, "goalId": target_goal.public_id},
            ),
            SuggestedActionOut(
                type="open_sandbox",
                label="在沙盘对比 3 档排期方案",
                payload={"goalId": target_goal.public_id},
            ),
        ]
        if micro_steps and micro_target_task is not None:
            actions.append(
                SuggestedActionOut(
                    type="start_5min",
                    label="立刻开始 5 分钟起步步",
                    payload={
                        "goalId": target_goal.public_id,
                        "taskId": micro_target_task.public_id,
                    },
                )
            )
        return headline, summary, proposal_id, micro_steps, actions

    steps.append(
        MissionStepOut(
            key="stage",
            label="核验排期变更差异",
            status="done",
            durationMs=stage_ms,
            detail="现有排期已满足容量与截止约束，无需新增改动单",
        )
    )
    headline = f"目标「{_clip(target_goal.title, 22)}」当前排期已处于最优可行状态"
    summary = (
        f"经 {ctx.optimism_ratio:.2f}× 估时校准与可行性核验，当前待办排期已满足单日与每周预算，"
        f"无需改动既有任务（{completed_count} 项已完成进度均受保护）。"
    )
    actions = [
        SuggestedActionOut(
            type="open_sandbox",
            label="在沙盘微调时间预算试算",
            payload={"goalId": target_goal.public_id},
        )
    ]
    return headline, summary, None, micro_steps, actions


def _run_friction_break(
    *,
    session_factory: Any,
    user: User,
    ctx: _MissionContext,
    payload: AgentMissionRequest,
    steps: list[MissionStepOut],
    executor_owner: str,
) -> tuple[str, str, str | None, list[FrictionMicroStep], list[SuggestedActionOut]]:
    t_sel = time.perf_counter()
    chosen_task, chosen_goal = _select_friction_candidate(
        ctx,
        instruction=payload.instruction,
    )
    scoped_tasks = (
        [t for t in ctx.tasks if t.goal_id == ctx.scoped_goal.id]
        if ctx.scoped_goal is not None
        else list(ctx.tasks)
    )
    completed_count = sum(1 for t in scoped_tasks if t.status == "COMPLETED")
    sel_ms = _elapsed_ms(t_sel)

    if chosen_task is None:
        if completed_count > 0:
            headline = f"太棒了，当前 {completed_count} 项任务已全部完成，无需拆解"
            summary = (
                f"检查范围内的 {completed_count} 项任务均已收官并受保护，不会对已完成任务做任何修改。"
                "你可以继续规划下一个新目标或复盘沉淀个人方法卡。"
            )
            detail = f"全部 {completed_count} 项任务均已完成并锁定保护，未创建改动单"
        else:
            headline = "当前目标下还没有可拆解的待办任务"
            summary = "目标中暂无待办任务条目，建议先添加核心任务后再一键拆出 5 分钟起步动作。"
            detail = "未发现待拆解任务，保持只读返回"
        steps.append(
            MissionStepOut(
                key="friction",
                label="筛选高阻力待办任务",
                status="done",
                durationMs=sel_ms,
                detail=detail,
            )
        )
        primary_goal = ctx.scoped_goal or (ctx.goals[0] if ctx.goals else None)
        return (
            headline,
            summary,
            None,
            [],
            [
                SuggestedActionOut(
                    type="open_sandbox",
                    label="前往目标视图查看进度",
                    payload={"goalId": primary_goal.public_id} if primary_goal is not None else {},
                )
            ],
        )

    status_tag = "受阻任务" if chosen_task.status == "BLOCKED" else "高摩擦任务"
    steps.append(
        MissionStepOut(
            key="friction",
            label=f"定位最需破冰的{status_tag}",
            status="done",
            durationMs=sel_ms,
            detail=(
                f"已锁定「{_clip(chosen_task.title, 20)}」（{chosen_task.planned_minutes} 分钟），"
                f"{completed_count} 项已完成任务保持锁定不动"
            ),
        )
    )

    t_fb = time.perf_counter()
    with session_scope(session_factory) as write_session:
        fb_res = break_task_friction(
            write_session,
            task_public_id=chosen_task.public_id,
            user_id=user.id,
            reason=payload.instruction,
            create_proposal=True,
            executor_owner=executor_owner,
            commit=True,
        )
    fb_ms = _elapsed_ms(t_fb)

    first_step_title = fb_res.microSteps[0].title if fb_res.microSteps else "5 分钟零阻力起步动作"
    steps.append(
        MissionStepOut(
            key="stage",
            label="拆解 3 条微步并起草变更确认单",
            status="done",
            durationMs=fb_ms,
            detail="首步仅需 5 分钟即可零阻力启动，全部 3 条微步已安全暂存等待你拍板",
        )
    )

    goal_title_note = (
        f"（所属目标「{_clip(chosen_goal.title, 18)}」）"
        if chosen_goal is not None
        else ""
    )
    headline = f"已为「{_clip(chosen_task.title, 22)}」拆出 5 分钟零阻力起步微步"
    summary = (
        f"{fb_res.diagnosis}{goal_title_note} "
        f"建议先花 5 分钟完成第一步「{_clip(first_step_title, 34)}」。"
        "全部 3 条微步已暂存为待确认变更单，你确认后再写入正式计划。"
    )
    actions: list[SuggestedActionOut] = []
    if fb_res.proposalId is not None:
        actions.append(
            SuggestedActionOut(
                type="review_proposal",
                label="查看并确认微步拆解方案",
                payload={"proposalId": fb_res.proposalId, "goalId": fb_res.goalId},
            )
        )
    actions.append(
        SuggestedActionOut(
            type="start_5min",
            label="立刻开始 5 分钟起步步",
            payload={
                "goalId": fb_res.goalId,
                "taskId": fb_res.taskId,
                "firstStepTitle": first_step_title,
            },
        )
    )
    return headline, summary, fb_res.proposalId, fb_res.microSteps, actions


# ---------------------------------------------------------------------------
# Main async orchestrator
# ---------------------------------------------------------------------------


async def run_agent_mission(
    *,
    session_factory: Any,
    user: User,
    payload: AgentMissionRequest,
    executor_owner: str | None = None,
) -> AgentMissionResponse:
    """Execute one autonomous Personal Agent mission end-to-end."""
    total_started = time.perf_counter()
    mission_id = _new_mission_id()
    owner = executor_owner or str(uuid4())

    classified_intent, include_micro_steps = classify_mission_intent(payload.instruction)

    # Phase 1: Short read-only DB session (validates goalId 404, loads full real context)
    with session_scope(session_factory) as read_session:
        ctx, steps = _load_mission_context(
            read_session,
            user=user,
            payload=payload,
            intent=classified_intent,
        )

    # Phase 2: Execute intent (DB session is closed before any CP-SAT thread offload)
    effective_intent: MissionIntent = classified_intent
    proposal_id: str | None = None
    micro_steps: list[FrictionMicroStep] = []
    suggested_actions: list[SuggestedActionOut] = []

    if not ctx.goals and classified_intent in ("replan", "friction_break", "daily_brief"):
        (
            effective_intent,
            headline,
            summary,
            proposal_id,
            micro_steps,
            suggested_actions,
        ) = _run_empty_goal_brief(ctx, steps, original_intent=classified_intent)
    elif classified_intent == "replan":
        (
            headline,
            summary,
            proposal_id,
            micro_steps,
            suggested_actions,
        ) = await _run_replan(
            session_factory=session_factory,
            user=user,
            ctx=ctx,
            payload=payload,
            include_micro_steps=include_micro_steps,
            steps=steps,
            executor_owner=owner,
        )
    elif classified_intent == "friction_break":
        (
            headline,
            summary,
            proposal_id,
            micro_steps,
            suggested_actions,
        ) = _run_friction_break(
            session_factory=session_factory,
            user=user,
            ctx=ctx,
            payload=payload,
            steps=steps,
            executor_owner=owner,
        )
    elif classified_intent == "dream_review":
        headline, summary, suggested_actions = _run_dream_review(ctx, steps)
    elif classified_intent == "ecosystem_sync":
        headline, summary, suggested_actions = _run_ecosystem_sync(ctx, steps)
    else:
        headline, summary, suggested_actions = _run_daily_brief(ctx, steps)

    # Phase 3: Optional safe WeChat briefing write (never fails request, never mutates tasks)
    if payload.notifyWechat:
        t_wx = time.perf_counter()
        wx_ok = False
        wx_detail = "微信通道暂时不可用，已安全跳过通知推送"
        try:
            with session_scope(session_factory) as wx_session:
                wx_ok, wx_detail = _append_wechat_mission_brief(
                    wx_session,
                    user_id=user.id,
                    headline=headline,
                    summary=summary,
                    proposal_id=proposal_id,
                    now_utc=datetime.now(UTC),
                )
                if wx_ok:
                    wx_session.commit()
        except Exception:
            wx_ok = False
            wx_detail = "微信通道暂时不可用，已安全跳过通知推送"
        steps.append(
            MissionStepOut(
                key="wechat",
                label="同步发送中文简报至微信助手",
                status="done" if wx_ok else "warning",
                durationMs=_elapsed_ms(t_wx),
                detail=wx_detail,
            )
        )

    step_sum_ms = sum(step.durationMs for step in steps)
    total_ms = max(1, step_sum_ms, _elapsed_ms(total_started))

    return AgentMissionResponse(
        missionId=mission_id,
        intent=effective_intent,
        headline=headline,
        summary=summary,
        durationMs=total_ms,
        recalledMemories=list(ctx.recalled_memories),
        appliedSkills=list(ctx.applied_skills),
        steps=steps,
        proposalId=proposal_id,
        microSteps=micro_steps,
        suggestedActions=suggested_actions,
    )


__all__ = [
    "AgentMissionRequest",
    "AgentMissionResponse",
    "AppliedSkillOut",
    "MissionIntent",
    "MissionStepOut",
    "MissionStepStatus",
    "RecalledMemoryOut",
    "SuggestedActionOut",
    "SuggestedActionType",
    "classify_mission_intent",
    "run_agent_mission",
]
