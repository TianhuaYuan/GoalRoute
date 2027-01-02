"""B7 4-Expert Advisory Council service (Karpathy Council + MiroFish, Contract §8.2).

Orchestrates a structured 2-round deliberation across 4 distinct domain experts
(``architect``, ``critic``, ``coach``, ``actuary``) grounded in the authenticated
user's real active goals, task statuses (overdue / blocked / large), weekly
minute budgets, and real EWMA cognitive twin calibration ratio.

Also converts consensus action items into a standard ``Proposal(status="PENDING_REVIEW")``
through the formal ``capture_source`` -> ``normalize_commands`` -> ``evaluate_commands``
pipeline, strictly enforcing ``COMPLETED -> KEEP`` immutability and NEVER mutating
formal goal/stage/task rows or ``goals.revision`` directly.
"""

from __future__ import annotations

import hashlib
import json
import re
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta
from time import perf_counter
from typing import Any, Literal
from uuid import uuid4
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from pydantic import BaseModel, ConfigDict, Field, field_validator
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.routes.proposals import proposal_out
from app.core.errors import ApiError
from app.core.timezone import USER_TIMEZONE
from app.models.base import new_public_id
from app.models.entities import Goal, PlanningAttempt, Proposal, Task, User
from app.schemas.proposals import ProposalOut
from app.services.cognitive_twin import build_cognitive_profile
from app.services.planning import capture_source, evaluate_commands, normalize_commands

GOAL_NOT_FOUND = "The goal does not exist."
TASK_NOT_FOUND = "The task does not exist."

CouncilMode = Literal["balanced", "debate", "rescue"]
ExpertId = Literal["architect", "critic", "coach", "actuary"]
CouncilActionType = Literal["keep", "defer", "split_5min", "focus_now"]

RADAR_AXES: tuple[str, ...] = (
    "交付稳健",
    "精力可持续",
    "硬约束达标",
    "创新亮点",
    "返工风险低",
)

_PRIORITY_RANK: dict[str, int] = {
    "URGENT": 0,
    "CRITICAL": 0,
    "P0": 0,
    "HIGH": 1,
    "P1": 1,
    "NORMAL": 2,
    "MEDIUM": 2,
    "P2": 2,
    "LOW": 3,
    "P3": 3,
}

_DEFENSE_RE = re.compile(r"答辩|论文|毕设|汇报|演示|ppt|开题|代码|实验", re.IGNORECASE)
_OVERLOAD_RE = re.compile(r"超负荷|过载|排满|太多|顺延|砍掉|熬夜|撑不住|急救|精力|爆了", re.IGNORECASE)
_EXAM_RE = re.compile(r"备考|复习|面试|算法|刷题|考研|考试|冲刺|撞车", re.IGNORECASE)


# ---------------------------------------------------------------------------
# Strict camelCase Request / Response Schemas (Contract §8.2 + F9 types.ts)
# ---------------------------------------------------------------------------


class CouncilDeliberateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    topic: str = Field(min_length=1, max_length=1000)
    goalId: str | None = Field(default=None, max_length=64)
    mode: CouncilMode = "balanced"
    weeklyBudgetMinutes: int | None = Field(default=None, ge=30, le=10080)

    @field_validator("goalId", mode="before")
    @classmethod
    def _normalize_goal_id(cls, value: object) -> str | None:
        if value is None:
            return None
        cleaned = str(value).strip()
        return cleaned if cleaned else None


class CouncilExpert(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: ExpertId
    name: str
    role: str
    stance: str
    confidence: float


class CouncilRound(BaseModel):
    model_config = ConfigDict(extra="forbid")

    round: Literal[1, 2]
    speakerId: ExpertId
    speakerName: str
    targetId: ExpertId | None
    claim: str
    evidence: str
    stanceTag: str


class CouncilRadar(BaseModel):
    model_config = ConfigDict(extra="forbid")

    axes: list[str]
    scores: list[int]


class CouncilActionItem(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    title: str = Field(min_length=1, max_length=200)
    actionType: CouncilActionType
    taskId: str | None = Field(default=None, max_length=64)
    deltaDays: int = Field(default=0, ge=-30, le=90)
    minutes: int = Field(default=30, ge=1, le=600)

    @field_validator("taskId", mode="before")
    @classmethod
    def _normalize_task_id(cls, value: object) -> str | None:
        if value is None:
            return None
        cleaned = str(value).strip()
        return cleaned if cleaned else None


class CouncilConsensus(BaseModel):
    model_config = ConfigDict(extra="forbid")

    headline: str
    rationale: str
    actionItems: list[CouncilActionItem]


class CouncilDeliberateResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    sessionId: str
    topic: str
    goalId: str | None
    durationMs: int
    experts: list[CouncilExpert]
    rounds: list[CouncilRound]
    radar: CouncilRadar
    consensus: CouncilConsensus


class CouncilToProposalRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    goalId: str | None = Field(default=None, max_length=64)
    headline: str = Field(min_length=1, max_length=500)
    actionItems: list[CouncilActionItem] = Field(min_length=1, max_length=30)

    @field_validator("goalId", mode="before")
    @classmethod
    def _normalize_goal_id(cls, value: object) -> str | None:
        if value is None:
            return None
        cleaned = str(value).strip()
        return cleaned if cleaned else None


# ---------------------------------------------------------------------------
# Internal context snapshot & helper utilities
# ---------------------------------------------------------------------------


@dataclass(frozen=True)
class _CouncilContext:
    today: date
    primary_goal: Goal | None
    active_goals: list[Goal]
    all_open_tasks: list[Task]
    primary_open_tasks: list[Task]
    total_tasks: int
    completed_tasks: int
    overdue_tasks: list[Task]
    blocked_tasks: list[Task]
    large_open_tasks: list[Task]
    weekly_budget_minutes: int
    upcoming_7d_minutes: int
    calibrated_load_minutes: int
    utilization_pct: int
    optimism_ratio: float
    completion_rate_30d: float
    deferral_rate_over_90m: float
    golden_windows: list[str]


def _clip(text: str, limit: int) -> str:
    cleaned = " ".join(text.split()).strip()
    if len(cleaned) <= limit:
        return cleaned
    return cleaned[: max(1, limit - 1)].rstrip() + "…"


def _user_today(user: User) -> date:
    if user.timezone:
        try:
            return datetime.now(UTC).astimezone(ZoneInfo(user.timezone)).date()
        except (ZoneInfoNotFoundError, ValueError):
            pass
    return datetime.now(UTC).astimezone(USER_TIMEZONE).date()


def _priority_rank(priority: str) -> int:
    return _PRIORITY_RANK.get(priority.upper(), 2)


def _clamp_score(value: float) -> int:
    return int(round(max(20.0, min(100.0, value))))


def _clamp_confidence(value: float) -> float:
    return round(max(0.55, min(0.98, value)), 2)


def _detect_archetype(topic: str) -> Literal["defense", "overload", "exam", "general"]:
    if _DEFENSE_RE.search(topic):
        return "defense"
    if _OVERLOAD_RE.search(topic):
        return "overload"
    if _EXAM_RE.search(topic):
        return "exam"
    return "general"


def _load_owned_goal(session: Session, goal_public_id: str, user_id: int) -> Goal:
    goal = session.execute(
        select(Goal).where(Goal.public_id == goal_public_id, Goal.user_id == user_id)
    ).scalar_one_or_none()
    if goal is None:
        raise ApiError(404, "RESOURCE_NOT_FOUND", GOAL_NOT_FOUND)
    return goal


def _load_owned_task(session: Session, task_public_id: str, user_id: int) -> tuple[Task, Goal]:
    row = session.execute(
        select(Task, Goal)
        .join(Goal, Goal.id == Task.goal_id)
        .where(Task.public_id == task_public_id, Goal.user_id == user_id)
    ).one_or_none()
    if row is None:
        raise ApiError(404, "RESOURCE_NOT_FOUND", TASK_NOT_FOUND)
    return row[0], row[1]


def _load_council_context(
    session: Session,
    *,
    user: User,
    requested_goal_id: str | None,
    weekly_budget_override: int | None,
    topic: str,
) -> _CouncilContext:
    today = _user_today(user)

    explicit_goal: Goal | None = None
    if requested_goal_id is not None:
        explicit_goal = _load_owned_goal(session, requested_goal_id, user.id)

    all_goals = list(
        session.execute(
            select(Goal)
            .where(Goal.user_id == user.id)
            .order_by(Goal.updated_at.desc(), Goal.id.desc())
        )
        .scalars()
        .all()
    )
    all_tasks = list(
        session.execute(
            select(Task)
            .join(Goal, Goal.id == Task.goal_id)
            .where(Goal.user_id == user.id)
            .order_by(Task.id.asc())
        )
        .scalars()
        .all()
    )

    open_goal_ids = {t.goal_id for t in all_tasks if t.status != "COMPLETED"}
    active_goals = [g for g in all_goals if g.id in open_goal_ids] or all_goals

    primary_goal = explicit_goal
    if primary_goal is None and active_goals:
        topic_lower = topic.lower()
        matched = next(
            (g for g in active_goals if g.title.lower() in topic_lower or any(w in g.title.lower() for w in topic_lower.split() if len(w) >= 2)),
            None,
        )
        primary_goal = matched or active_goals[0]

    scoped_tasks = (
        [t for t in all_tasks if t.goal_id == explicit_goal.id]
        if explicit_goal is not None
        else all_tasks
    )
    all_open_tasks = [t for t in scoped_tasks if t.status != "COMPLETED"]
    primary_open_tasks = (
        [t for t in all_tasks if t.goal_id == primary_goal.id and t.status != "COMPLETED"]
        if primary_goal is not None
        else []
    )
    completed_tasks = sum(1 for t in scoped_tasks if t.status == "COMPLETED")
    overdue_tasks = [
        t for t in all_open_tasks if t.due_date is not None and t.due_date < today
    ]
    blocked_tasks = [t for t in all_open_tasks if t.status == "BLOCKED"]
    large_open_tasks = [t for t in all_open_tasks if t.planned_minutes >= 90]

    profile = build_cognitive_profile(session, user.id, user_timezone=user.timezone)
    optimism_raw = profile.get("optimismRatio")
    optimism_ratio = (
        round(float(optimism_raw), 2)
        if isinstance(optimism_raw, (int, float)) and optimism_raw > 0
        else 1.0
    )
    comp_rate_raw = profile.get("completionRate30d")
    completion_rate_30d = (
        float(comp_rate_raw) if isinstance(comp_rate_raw, (int, float)) else 0.0
    )
    defer_rate_raw = profile.get("deferralRateOver90m")
    deferral_rate_over_90m = (
        float(defer_rate_raw) if isinstance(defer_rate_raw, (int, float)) else 0.0
    )
    golden_raw = profile.get("goldenWindows")
    golden_windows = (
        [str(w) for w in golden_raw if isinstance(w, str) and w]
        if isinstance(golden_raw, list)
        else []
    )
    if not golden_windows:
        golden_windows = ["09:00-12:00", "19:00-21:00"]

    if weekly_budget_override is not None:
        weekly_budget = weekly_budget_override
    elif explicit_goal is not None and explicit_goal.weekly_available_minutes:
        weekly_budget = max(60, explicit_goal.weekly_available_minutes)
    else:
        budgets = [
            g.weekly_available_minutes
            for g in active_goals
            if g.weekly_available_minutes and g.weekly_available_minutes > 0
        ]
        if budgets:
            weekly_budget = min(2400, sum(budgets))
        else:
            weekly_budget = 360

    horizon = today + timedelta(days=7)
    upcoming_tasks = [
        t for t in all_open_tasks if t.due_date is not None and t.due_date <= horizon
    ]
    if upcoming_tasks:
        upcoming_7d_minutes = sum(max(0, t.planned_minutes) for t in upcoming_tasks)
    else:
        upcoming_7d_minutes = sum(max(0, t.planned_minutes) for t in all_open_tasks[:6])

    calibrated_load = round(upcoming_7d_minutes * optimism_ratio)
    utilization_pct = round((calibrated_load / max(weekly_budget, 60)) * 100)

    return _CouncilContext(
        today=today,
        primary_goal=primary_goal,
        active_goals=active_goals,
        all_open_tasks=all_open_tasks,
        primary_open_tasks=primary_open_tasks,
        total_tasks=len(scoped_tasks),
        completed_tasks=completed_tasks,
        overdue_tasks=overdue_tasks,
        blocked_tasks=blocked_tasks,
        large_open_tasks=large_open_tasks,
        weekly_budget_minutes=weekly_budget,
        upcoming_7d_minutes=upcoming_7d_minutes,
        calibrated_load_minutes=calibrated_load,
        utilization_pct=utilization_pct,
        optimism_ratio=optimism_ratio,
        completion_rate_30d=completion_rate_30d,
        deferral_rate_over_90m=deferral_rate_over_90m,
        golden_windows=golden_windows,
    )


def _select_role_tasks(
    ctx: _CouncilContext,
) -> tuple[Task | None, Task | None, Task | None, Task | None]:
    """Select distinct non-COMPLETED tasks from primary_goal for (focus, split, keep, defer)."""
    pool = list(ctx.primary_open_tasks)
    if not pool:
        return None, None, None, None

    far_future = ctx.today + timedelta(days=3650)
    used_ids: set[int] = set()

    def _pick(
        candidates: list[Task],
        key_fn: Any,
    ) -> Task | None:
        avail = [t for t in candidates if t.id not in used_ids]
        if not avail:
            return None
        chosen = min(avail, key=key_fn)
        used_ids.add(chosen.id)
        return chosen

    # 1. focus_now: overdue / in-progress / highest priority / earliest due
    focus_task = _pick(
        pool,
        lambda t: (
            0 if (t.due_date is not None and t.due_date < ctx.today) else 1,
            0 if t.status == "IN_PROGRESS" else (1 if t.status == "BLOCKED" else 2),
            _priority_rank(t.priority),
            t.due_date or far_future,
            t.id,
        ),
    )

    # 2. split_5min: blocked or >= 90m high-friction task
    split_task = _pick(
        pool,
        lambda t: (
            0 if t.status == "BLOCKED" else 1,
            0 if t.planned_minutes >= 90 else 1,
            -t.planned_minutes,
            t.id,
        ),
    )

    # 3. defer: lowest priority & latest due date (or largest low-priority task)
    defer_task = _pick(
        pool,
        lambda t: (
            -_priority_rank(t.priority),
            0 if (t.due_date is None or t.due_date >= ctx.today) else 1,
            -(t.due_date.toordinal() if t.due_date is not None else far_future.toordinal()),
            -t.planned_minutes,
            t.id,
        ),
    )

    # 4. keep: remaining important task
    keep_task = _pick(
        pool,
        lambda t: (
            _priority_rank(t.priority),
            t.due_date or far_future,
            t.id,
        ),
    )

    return focus_task, split_task, keep_task, defer_task


def _compute_radar(ctx: _CouncilContext, mode: CouncilMode) -> CouncilRadar:
    overload_excess = max(0, ctx.utilization_pct - 100)
    blocked_penalty = min(18, len(ctx.blocked_tasks) * 6)
    overdue_penalty = min(18, len(ctx.overdue_tasks) * 5)

    delivery = 86.0 + ctx.completion_rate_30d * 8.0 - blocked_penalty * 0.4 - overdue_penalty * 0.4
    energy = 88.0 - overload_excess * 0.28 - ctx.deferral_rate_over_90m * 10.0
    constraints = 92.0 - overdue_penalty * 0.35
    innovation = 82.0 + (4.0 if len(ctx.active_goals) >= 2 else 0.0)
    low_rework = 89.0 - blocked_penalty * 0.35 - max(0.0, ctx.optimism_ratio - 1.15) * 12.0

    deltas: dict[CouncilMode, tuple[float, float, float, float, float]] = {
        "balanced": (2.0, 2.0, 2.0, 2.0, 2.0),
        "debate": (3.0, -7.0, 5.0, 7.0, -2.0),
        "rescue": (0.0, 9.0, -1.0, -6.0, 5.0),
    }
    d = deltas[mode]
    scores = [
        _clamp_score(delivery + d[0]),
        _clamp_score(energy + d[1]),
        _clamp_score(constraints + d[2]),
        _clamp_score(innovation + d[3]),
        _clamp_score(low_rework + d[4]),
    ]
    return CouncilRadar(axes=list(RADAR_AXES), scores=scores)


# ---------------------------------------------------------------------------
# Public Service Operations
# ---------------------------------------------------------------------------


def deliberate_council(
    session: Session,
    *,
    user: User,
    payload: CouncilDeliberateRequest,
) -> CouncilDeliberateResponse:
    """Run a 2-round, 4-expert deliberation strictly grounded in live PostgreSQL state."""
    t0 = perf_counter()
    topic = payload.topic.strip()
    mode = payload.mode
    archetype = _detect_archetype(topic)

    ctx = _load_council_context(
        session,
        user=user,
        requested_goal_id=payload.goalId,
        weekly_budget_override=payload.weeklyBudgetMinutes,
        topic=topic,
    )
    focus_task, split_task, keep_task, defer_task = _select_role_tasks(ctx)

    goal_title = ctx.primary_goal.title if ctx.primary_goal is not None else "当前活跃目标"
    short_topic = _clip(topic, 28)
    budget_hours = round(ctx.weekly_budget_minutes / 60.0, 1)
    load_hours = round(ctx.calibrated_load_minutes / 60.0, 1)
    golden_slot = ctx.golden_windows[0]
    defer_days = 5 if mode == "rescue" else 3

    focus_label = f"「{_clip(focus_task.title, 22)}」" if focus_task is not None else f"「{_clip(goal_title, 20)}」核心主线"
    split_label = f"「{_clip(split_task.title, 22)}」" if split_task is not None else "高摩擦关键任务"
    defer_label = f"「{_clip(defer_task.title, 22)}」" if defer_task is not None else "低优先级外围事项"

    overdue_n = len(ctx.overdue_tasks)
    blocked_n = len(ctx.blocked_tasks)
    open_n = len(ctx.all_open_tasks)
    active_goals_n = len(ctx.active_goals)

    # 4 Distinct Experts
    experts = [
        CouncilExpert(
            id="architect",
            name="务实架构师",
            role="主干交付与范围收敛",
            stance=(
                f"冻结非主干分支，先锁定{focus_label}跑通最小可验证闭环"
                if mode == "rescue"
                else f"主干优先：以{focus_label}为核心交付线，主动裁剪低杠杆枝节"
            ),
            confidence=_clamp_confidence(0.92 if mode != "rescue" else 0.90),
        ),
        CouncilExpert(
            id="critic",
            name="严苛评委",
            role="质量红线与现场追问",
            stance=(
                "先清零逾期与受阻红线，拒绝表面忙碌式的伪进度"
                if (overdue_n > 0 or blocked_n > 0 or mode == "debate")
                else "前置锁死验收标准与边界反例，避免临近截止大返工"
            ),
            confidence=_clamp_confidence(0.94 if mode == "debate" else 0.88),
        ),
        CouncilExpert(
            id="coach",
            name="反内耗精力教练",
            role="可持续节奏与防拖延",
            stance=(
                f"严防过载僵直：把{split_label}拆成 5 分钟起步步，保护恢复窗口"
                if (ctx.utilization_pct >= 100 or mode == "rescue")
                else f"把高难度推进放进 {golden_slot} 黄金专注窗，其余时段轻负荷收口"
            ),
            confidence=_clamp_confidence(0.95 if mode == "rescue" else 0.89),
        ),
        CouncilExpert(
            id="actuary",
            name="排期精算师",
            role="工时容量与缓冲测算",
            stance=(
                f"本周预算 {budget_hours}h，按 {ctx.optimism_ratio:.2f}x 校准后负荷 {ctx.utilization_pct}%，"
                + ("必须顺延非核心条目回落至 85% 以内" if ctx.utilization_pct > 90 else "建议保留 15% 机动缓冲应对突发波动")
            ),
            confidence=_clamp_confidence(0.93 if ctx.weekly_budget_minutes > 0 else 0.87),
        ),
    ]

    # Mode / archetype flavor hints
    archetype_focus_note = {
        "defense": "答辩与核心交付撞车时，必须先立住可演示主干与量化数据支撑，再同步推进文档论证。",
        "overload": "高负荷周继续并行铺摊只会触发连锁顺延，立刻按依赖深度做减法才是唯一正解。",
        "exam": "备考记忆与工程实现属于两套认知模式，必须按半天硬隔离避免上下文切换损耗。",
        "general": f"围绕「{short_topic}」，先划清必须交付的最小闭环与可顺延的锦上添花项。",
    }[archetype]

    # Round 1: 4 independent opening statements (targetId=None)
    r1_architect = CouncilRound(
        round=1,
        speakerId="architect",
        speakerName="务实架构师",
        targetId=None,
        claim=(
            f"{archetype_focus_note} 结合当前「{_clip(goal_title, 20)}」路线，建议优先把主力时间锁在"
            f"{focus_label}，将{defer_label}等低耦合事项移出本周主战线。"
        ),
        evidence=(
            f"实时盘点 {active_goals_n} 个活跃目标、{open_n} 项待完成任务"
            f"（已完成 {ctx.completed_tasks}/{ctx.total_tasks}），主干收口后可减少上下文切换损耗。"
        ),
        stanceTag="收敛范围",
    )

    r1_critic = CouncilRound(
        round=1,
        speakerId="critic",
        speakerName="严苛评委",
        targetId=None,
        claim=(
            (
                f"先看硬风险：当前已有 {overdue_n} 项逾期、{blocked_n} 项受阻任务，如果只挑顺手的做而不先正面拆解卡点，"
                f"「{short_topic}」在验收节点一定会暴露逻辑断层。"
            )
            if (overdue_n > 0 or blocked_n > 0)
            else (
                f"围绕「{short_topic}」，最危险的不是速度慢，而是验收标准模糊。"
                f"动工推进{focus_label}前，必须先明确 3 条可量化通过标准，杜绝低质量返工。"
            )
        ),
        evidence=(
            f"风险扫描：逾期 {overdue_n} 项 · 受阻 {blocked_n} 项 · 30 日完成率 {round(ctx.completion_rate_30d * 100)}%。"
        ),
        stanceTag="守住红线",
    )

    r1_coach = CouncilRound(
        round=1,
        speakerId="coach",
        speakerName="反内耗精力教练",
        targetId=None,
        claim=(
            f"面对「{short_topic}」，人的精力带宽才是真正瓶颈。把最烧脑的{focus_label}精准安排在你的黄金专注窗 "
            f"{golden_slot}，而对体量偏大或易拖延的{split_label}先切出 5 分钟零阻力破冰步。"
        ),
        evidence=(
            f"个人认知画像显示黄金窗口为 {', '.join(ctx.golden_windows[:2])}，"
            f"超过 90 分钟大任务顺延率为 {round(ctx.deferral_rate_over_90m * 100)}%（当前大任务 {len(ctx.large_open_tasks)} 项）。"
        ),
        stanceTag="精力保护",
    )

    gap_minutes = max(0, ctx.calibrated_load_minutes - round(ctx.weekly_budget_minutes * 0.85))
    r1_actuary = CouncilRound(
        round=1,
        speakerId="actuary",
        speakerName="排期精算师",
        targetId=None,
        claim=(
            f"按本周可用预算 {ctx.weekly_budget_minutes} 分钟（{budget_hours}h）与你的真实认知乐观系数 "
            f"{ctx.optimism_ratio:.2f}x 核算，近 7 天待办原始工时 {ctx.upcoming_7d_minutes} 分钟，校准后真实需投入 "
            f"{ctx.calibrated_load_minutes} 分钟（{load_hours}h，负荷率 {ctx.utilization_pct}%）。"
            + (
                f" 存在 {gap_minutes} 分钟净缺口，必须顺延至少 1 项任务 {defer_days} 天。"
                if gap_minutes > 0
                else " 当前仍在可控区间，但需锁死 15% 应急缓冲防突发挤占。"
            )
        ),
        evidence=(
            f"预算 {ctx.weekly_budget_minutes}m · 原始 7 日负载 {ctx.upcoming_7d_minutes}m · "
            f"乐观系数 {ctx.optimism_ratio:.2f}x · 校准负载 {ctx.calibrated_load_minutes}m。"
        ),
        stanceTag="量化容量",
    )

    # Round 2: 4 cross-rebuttals (EVERY entry MUST carry a non-null targetId != speakerId)
    r2_critic = CouncilRound(
        round=2,
        speakerId="critic",
        speakerName="严苛评委",
        targetId="architect",
        claim=(
            f"回应务实架构师：我赞同先收口{focus_label}，但反对为了求快跳过验收检查点。"
            "必须给主干推进设硬时间盒，结束前同步产出可核验结果，避免一边收敛一边留下隐性技术债。"
        ),
        evidence=(
            f"当前模式为「{'硬核辩论' if mode == 'debate' else '急救减负' if mode == 'rescue' else '均衡推进'}」，"
            f"受阻项 {blocked_n} 项需配明确出口标准。"
        ),
        stanceTag="设硬止损",
    )

    r2_coach = CouncilRound(
        round=2,
        speakerId="coach",
        speakerName="反内耗精力教练",
        targetId="critic",
        claim=(
            f"回应严苛评委：红线提醒非常必要，但高压倒逼容易让人在{split_label}前彻底卡死。"
            "折中做法是把验收清单压缩成 3 条要点，并先用 5 分钟微步跑出第一段草稿，立刻拿到正反馈再推进。"
        ),
        evidence=(
            f"针对 {len(ctx.large_open_tasks)} 项大块任务拆出 5 分钟微步后，启动阻力显著低于整块硬啃。"
        ),
        stanceTag="微步破冰",
    )

    defer_minutes_saved = defer_task.planned_minutes if defer_task is not None else 60
    r2_architect = CouncilRound(
        round=2,
        speakerId="architect",
        speakerName="务实架构师",
        targetId="actuary",
        claim=(
            f"回应排期精算师：接受你测算的 {ctx.weekly_budget_minutes} 分钟容量硬边界。"
            f"我主动把{defer_label}（约 {defer_minutes_saved} 分钟）顺延 {defer_days} 天，把完整无打扰时段让给核心交付。"
        ),
        evidence=(
            f"顺延释放约 {defer_minutes_saved} 分钟后，主干目标「{_clip(goal_title, 20)}」获得连续专注块。"
        ),
        stanceTag="主动做减法",
    )

    projected_load = max(0, ctx.calibrated_load_minutes - round(defer_minutes_saved * ctx.optimism_ratio))
    projected_pct = min(100, round((projected_load / max(ctx.weekly_budget_minutes, 60)) * 100))
    r2_actuary = CouncilRound(
        round=2,
        speakerId="actuary",
        speakerName="排期精算师",
        targetId="coach",
        claim=(
            f"回应反内耗精力教练并收口全局：将{focus_label}锚定在 {golden_slot}，为{split_label}配 5 分钟破冰步，"
            f"并顺延{defer_label} {defer_days} 天后，校准负荷从 {ctx.utilization_pct}% 回落至约 {projected_pct}%，"
            "交付把握与精力可持续性同时达标。"
        ),
        evidence=(
            f"优化后预计周负荷 {projected_pct}%（目标安全带 <= 88%），保留每日低负荷缓冲。"
        ),
        stanceTag="方案闭环",
    )

    rounds = [
        r1_architect,
        r1_critic,
        r1_coach,
        r1_actuary,
        r2_critic,
        r2_coach,
        r2_architect,
        r2_actuary,
    ]

    # Action items grounded in real non-COMPLETED taskIds when available
    action_items: list[CouncilActionItem] = []

    focus_minutes = (
        max(15, min(focus_task.planned_minutes, 90))
        if focus_task is not None
        else max(25, min(60, round(ctx.weekly_budget_minutes / 10)))
    )
    action_items.append(
        CouncilActionItem(
            title=(
                _clip(f"黄金时段聚焦攻坚：{focus_task.title}", 180)
                if focus_task is not None
                else _clip(f"围绕「{short_topic}」开启首个核心主干专注块", 180)
            ),
            actionType="focus_now",
            taskId=focus_task.public_id if focus_task is not None else None,
            deltaDays=0,
            minutes=focus_minutes,
        )
    )

    action_items.append(
        CouncilActionItem(
            title=(
                _clip(f"5 分钟微步破冰：{split_task.title}", 180)
                if split_task is not None
                else _clip(f"为「{short_topic}」拆出 5 分钟最小验证起步步", 180)
            ),
            actionType="split_5min",
            taskId=split_task.public_id if split_task is not None else None,
            deltaDays=0,
            minutes=5,
        )
    )

    if keep_task is not None:
        action_items.append(
            CouncilActionItem(
                title=_clip(f"保持核心里程碑节奏：{keep_task.title}", 180),
                actionType="keep",
                taskId=keep_task.public_id,
                deltaDays=0,
                minutes=max(15, min(keep_task.planned_minutes, 120)),
            )
        )
    else:
        action_items.append(
            CouncilActionItem(
                title=_clip(f"稳住「{_clip(goal_title, 20)}」既有交付节点并对齐 3 条验收标准", 180),
                actionType="keep",
                taskId=None,
                deltaDays=0,
                minutes=45,
            )
        )

    action_items.append(
        CouncilActionItem(
            title=(
                _clip(f"顺延低优先级任务 {defer_days} 天释放负荷：{defer_task.title}", 180)
                if defer_task is not None
                else _clip(f"将外围锦上添花事项顺延 {defer_days} 天保护精力缓冲", 180)
            ),
            actionType="defer",
            taskId=defer_task.public_id if defer_task is not None else None,
            deltaDays=defer_days,
            minutes=max(15, min(defer_minutes_saved, 180)),
        )
    )

    headline_by_mode: dict[CouncilMode, str] = {
        "balanced": (
            f"在 {golden_slot} 锁定{focus_label}，为{split_label}配 5 分钟破冰，"
            f"顺延{defer_label} {defer_days} 天（负荷 {ctx.utilization_pct}% -> {projected_pct}%）"
        ),
        "debate": (
            f"立住硬验收红线：先打穿{focus_label}核心风险点，顺延{defer_label} {defer_days} 天确保高质量交付"
        ),
        "rescue": (
            f"启动减负护航：立刻顺延{defer_label} {defer_days} 天，今天只保{focus_label}加 5 分钟起步微步"
        ),
    }
    rationale = (
        f"四位专家结合你名下 {active_goals_n} 个活跃目标、{open_n} 项待办（逾期 {overdue_n} 项、受阻 {blocked_n} 项）"
        f"与 {ctx.optimism_ratio:.2f}x 真实认知校准系数，在交付稳健、验收红线、精力节律与周预算 {budget_hours}h "
        "之间达成可执行共识；一键转入待审提案后仍需经由你最终确认才会生效，已完成任务全程锁定保护。"
    )

    radar = _compute_radar(ctx, mode)
    duration_ms = max(1, int(round((perf_counter() - t0) * 1000)))

    return CouncilDeliberateResponse(
        sessionId=f"cnc_{new_public_id().lower()}",
        topic=topic,
        goalId=ctx.primary_goal.public_id if ctx.primary_goal is not None else None,
        durationMs=duration_ms,
        experts=experts,
        rounds=rounds,
        radar=radar,
        consensus=CouncilConsensus(
            headline=_clip(headline_by_mode[mode], 240),
            rationale=rationale,
            actionItems=action_items,
        ),
    )


def _council_proposal_fingerprint(
    goal_public_id: str,
    headline: str,
    commands: list[dict[str, Any]],
) -> str:
    encoded = json.dumps(
        {
            "source": "advisory_council",
            "goalId": goal_public_id,
            "headline": headline,
            "commands": commands,
        },
        sort_keys=True,
        separators=(",", ":"),
        ensure_ascii=False,
    )
    return hashlib.sha256(encoded.encode("utf-8")).hexdigest()


def convert_council_to_proposal(
    session: Session,
    *,
    user: User,
    payload: CouncilToProposalRequest,
    executor_owner: str | None = None,
) -> ProposalOut:
    """Convert council consensus items into a standard PENDING_REVIEW Proposal.

    Hard invariants:
    - Cross-user goalId or taskId raises ``404 RESOURCE_NOT_FOUND``.
    - Every existing ``COMPLETED`` task is hard-locked to ``KEEP`` regardless of
      what ``actionItems`` asks for.
    - All commands pass ``normalize_commands`` + ``evaluate_commands``.
    - Formal ``goals``, ``stages``, ``tasks`` tables and ``goals.revision`` are
      NEVER mutated here.
    """
    today = _user_today(user)
    now = datetime.now(UTC)

    goal: Goal | None = None
    if payload.goalId is not None:
        goal = _load_owned_goal(session, payload.goalId, user.id)
    else:
        for item in payload.actionItems:
            if item.taskId is not None:
                _task, task_goal = _load_owned_task(session, item.taskId, user.id)
                goal = task_goal
                break
        if goal is None:
            goal = session.execute(
                select(Goal)
                .where(Goal.user_id == user.id)
                .order_by(Goal.updated_at.desc(), Goal.id.desc())
                .limit(1)
            ).scalar_one_or_none()
        if goal is None:
            raise ApiError(404, "RESOURCE_NOT_FOUND", GOAL_NOT_FOUND)

    snapshot = capture_source(session, goal)
    snapshot["capturedAt"] = now.isoformat()
    existing_tasks_by_id: dict[str, dict[str, Any]] = {
        item["taskId"]: item for item in snapshot["tasks"]
    }

    # Validate every explicitly referenced taskId for cross-user / cross-goal isolation
    for item in payload.actionItems:
        if item.taskId is None:
            continue
        if item.taskId in existing_tasks_by_id:
            continue
        # Verify whether the task belongs to another user (404) or another owned goal (422)
        _other_task, other_goal = _load_owned_task(session, item.taskId, user.id)
        if other_goal.id != goal.id:
            raise ApiError(
                422,
                "INVALID_PROPOSAL",
                "targetId does not belong to this goal.",
                details={
                    "violations": [
                        {
                            "path": "actionItems",
                            "code": "INVALID_PROPOSAL",
                            "message": f"Task {item.taskId!r} does not belong to goal {goal.public_id!r}.",
                        }
                    ]
                },
            )

    raw_commands: list[dict[str, Any]] = []
    if snapshot["stages"]:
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
        default_stage_ref: str = snapshot["stages"][0]["stageId"]
        mode: Literal["INITIAL", "ADJUSTMENT"] = "ADJUSTMENT"
    else:
        default_stage_ref = "council_stage_1"
        raw_commands.append(
            {
                "operation": "CREATE",
                "entityType": "STAGE",
                "targetId": None,
                "localRef": default_stage_ref,
                "after": {
                    "title": "圆桌共识推进阶段",
                    "order": 1,
                },
                "reason": "目标尚无阶段结构，由四专家圆桌共识创建初始推进阶段。",
            }
        )
        mode = "INITIAL"

    task_updates: dict[str, tuple[dict[str, Any], str]] = {}
    created_task_commands: list[dict[str, Any]] = []
    protected_completed_count = 0

    def _base_after(snap_task: dict[str, Any]) -> dict[str, Any]:
        return {
            "title": snap_task["title"],
            "stageRef": snap_task["stageRef"],
            "parentTaskRef": snap_task["parentTaskRef"],
            "status": snap_task["status"],
            "dueDate": snap_task["dueDate"],
            "priority": snap_task["priority"],
            "plannedMinutes": snap_task["plannedMinutes"],
            "completionCriteria": snap_task["completionCriteria"],
        }

    for idx, item in enumerate(payload.actionItems, start=1):
        if item.taskId is not None:
            snap_task = existing_tasks_by_id[item.taskId]
            # HARD INVARIANT: COMPLETED tasks are unconditionally locked to KEEP.
            if snap_task["status"] == "COMPLETED":
                protected_completed_count += 1
                continue

            if item.actionType == "keep":
                continue

            if item.actionType == "defer":
                current_after = (
                    dict(task_updates[item.taskId][0])
                    if item.taskId in task_updates
                    else _base_after(snap_task)
                )
                base_due = (
                    date.fromisoformat(current_after["dueDate"])
                    if current_after["dueDate"]
                    else today
                )
                shift_days = item.deltaDays if item.deltaDays != 0 else 3
                new_due = (base_due + timedelta(days=shift_days)).isoformat()
                if new_due == snap_task["dueDate"]:
                    new_due = (base_due + timedelta(days=1)).isoformat()
                current_after["dueDate"] = new_due
                task_updates[item.taskId] = (
                    current_after,
                    _clip(f"四专家圆桌共识顺延 {shift_days} 天：{item.title}", 480),
                )
                continue

            if item.actionType == "focus_now":
                current_after = (
                    dict(task_updates[item.taskId][0])
                    if item.taskId in task_updates
                    else _base_after(snap_task)
                )
                changed = False
                if current_after["priority"] != "HIGH":
                    current_after["priority"] = "HIGH"
                    changed = True
                today_iso = today.isoformat()
                if current_after["dueDate"] is None or current_after["dueDate"] > today_iso:
                    current_after["dueDate"] = today_iso
                    changed = True
                if not changed and item.minutes != current_after["plannedMinutes"]:
                    current_after["plannedMinutes"] = item.minutes
                    changed = True
                if not changed:
                    criteria = str(current_after["completionCriteria"] or "").strip()
                    suffix = "（圆桌共识列为优先攻坚项）"
                    if suffix not in criteria:
                        current_after["completionCriteria"] = _clip(f"{criteria}{suffix}", 1950)
                        changed = True
                if changed:
                    task_updates[item.taskId] = (
                        current_after,
                        _clip(f"四专家圆桌共识提权攻坚：{item.title}", 480),
                    )
                continue

            if item.actionType == "split_5min":
                # GoalRoute enforces max 1 subtask depth: only attach parentTaskRef to top-level tasks
                parent_ref = item.taskId if snap_task["parentTaskRef"] is None else None
                created_task_commands.append(
                    {
                        "operation": "CREATE",
                        "entityType": "TASK",
                        "targetId": None,
                        "localRef": f"council_micro_{idx}",
                        "after": {
                            "title": _clip(f"5 分钟破冰：{item.title}", 200),
                            "stageRef": snap_task["stageRef"],
                            "parentTaskRef": parent_ref,
                            "status": "TODO",
                            "dueDate": today.isoformat(),
                            "priority": "HIGH",
                            "plannedMinutes": 5,
                            "completionCriteria": _clip(
                                f"完成「{snap_task['title']}」的首个 5 分钟最小推进步并写下进展记录。",
                                1900,
                            ),
                        },
                        "reason": _clip(f"四专家圆桌共识拆解 5 分钟启动微步：{item.title}", 480),
                    }
                )
                continue

        # Unbound actionItem (taskId is None)
        if item.actionType == "keep":
            continue

        if item.actionType == "split_5min":
            created_task_commands.append(
                {
                    "operation": "CREATE",
                    "entityType": "TASK",
                    "targetId": None,
                    "localRef": f"council_micro_{idx}",
                    "after": {
                        "title": _clip(item.title, 200),
                        "stageRef": default_stage_ref,
                        "parentTaskRef": None,
                        "status": "TODO",
                        "dueDate": today.isoformat(),
                        "priority": "HIGH",
                        "plannedMinutes": 5,
                        "completionCriteria": _clip(
                            f"在 5 分钟内完成「{item.title}」的最小起步动作并确认下一步。",
                            1900,
                        ),
                    },
                    "reason": _clip(f"四专家圆桌共识新增 5 分钟破冰微步：{item.title}", 480),
                }
            )
            continue

        if item.actionType == "focus_now":
            created_task_commands.append(
                {
                    "operation": "CREATE",
                    "entityType": "TASK",
                    "targetId": None,
                    "localRef": f"council_focus_{idx}",
                    "after": {
                        "title": _clip(item.title, 200),
                        "stageRef": default_stage_ref,
                        "parentTaskRef": None,
                        "status": "TODO",
                        "dueDate": today.isoformat(),
                        "priority": "HIGH",
                        "plannedMinutes": max(5, min(item.minutes, 180)),
                        "completionCriteria": _clip(
                            f"在黄金专注窗口内完成「{item.title}」并沉淀可核验成果。",
                            1900,
                        ),
                    },
                    "reason": _clip(f"四专家圆桌共识新增优先攻坚任务：{item.title}", 480),
                }
            )
            continue

        if item.actionType == "defer":
            shift_days = item.deltaDays if item.deltaDays > 0 else 3
            # Defer an untouched non-COMPLETED existing task if available, else create a scheduled follow-up
            eligible = [
                snap
                for snap in snapshot["tasks"]
                if snap["status"] != "COMPLETED" and snap["taskId"] not in task_updates
            ]
            if eligible:
                eligible.sort(
                    key=lambda s: (
                        -_priority_rank(str(s["priority"])),
                        -(s["plannedMinutes"] or 0),
                        s["taskId"],
                    )
                )
                chosen = eligible[0]
                after = _base_after(chosen)
                base_due = date.fromisoformat(after["dueDate"]) if after["dueDate"] else today
                after["dueDate"] = (base_due + timedelta(days=shift_days)).isoformat()
                task_updates[chosen["taskId"]] = (
                    after,
                    _clip(f"四专家圆桌共识顺延 {shift_days} 天释放周负荷：{item.title}", 480),
                )
            else:
                created_task_commands.append(
                    {
                        "operation": "CREATE",
                        "entityType": "TASK",
                        "targetId": None,
                        "localRef": f"council_defer_{idx}",
                        "after": {
                            "title": _clip(item.title, 200),
                            "stageRef": default_stage_ref,
                            "parentTaskRef": None,
                            "status": "TODO",
                            "dueDate": (today + timedelta(days=shift_days)).isoformat(),
                            "priority": "LOW",
                            "plannedMinutes": max(15, min(item.minutes, 180)),
                            "completionCriteria": _clip(
                                f"在顺延后的缓冲窗口内完成「{item.title}」。",
                                1900,
                            ),
                        },
                        "reason": _clip(f"四专家圆桌共识安排延后窗口推进：{item.title}", 480),
                    }
                )

    # Emit exactly one command per existing task (COMPLETED ALWAYS locked to KEEP)
    for snap_task in snapshot["tasks"]:
        tid = snap_task["taskId"]
        if snap_task["status"] == "COMPLETED":
            raw_commands.append(
                {
                    "operation": "KEEP",
                    "entityType": "TASK",
                    "targetId": tid,
                    "localRef": None,
                    "after": None,
                    "reason": "已完成任务受不可变保护规则锁定保留。",
                }
            )
            continue

        if tid in task_updates:
            after_payload, reason_text = task_updates[tid]
            raw_commands.append(
                {
                    "operation": "UPDATE",
                    "entityType": "TASK",
                    "targetId": tid,
                    "localRef": None,
                    "after": after_payload,
                    "reason": reason_text,
                }
            )
        else:
            raw_commands.append(
                {
                    "operation": "KEEP",
                    "entityType": "TASK",
                    "targetId": tid,
                    "localRef": None,
                    "after": None,
                    "reason": "圆桌共识保持该任务当前排期不变。",
                }
            )

    raw_commands.extend(created_task_commands)

    commands = normalize_commands(raw_commands)
    diffs = evaluate_commands(commands, snapshot)

    lock_note = (
        f"（已自动锁定保护 {protected_completed_count} 项已完成任务不被改写）"
        if protected_completed_count > 0
        else ""
    )
    summary_text = _clip(
        f"四专家圆桌共识：{payload.headline}｜拟调整 {len(task_updates)} 项任务、新增 {len(created_task_commands)} 项微步/动作{lock_note}。",
        2000,
    )

    attempt = PlanningAttempt(
        user_id=user.id,
        goal_id=goal.id,
        client_request_id=str(uuid4()),
        request_fingerprint=_council_proposal_fingerprint(
            goal.public_id,
            payload.headline,
            commands,
        ),
        mode=mode,
        status="PENDING_REVIEW",
        source_version=goal.revision,
        started_at=now,
        deadline_at=now + timedelta(seconds=60),
        finished_at=now,
        executor_owner=executor_owner or str(uuid4()),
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
        commands=commands,
        diffs=diffs,
        summary=summary_text,
    )
    session.add(proposal)
    session.commit()
    session.refresh(proposal)
    return proposal_out(session, proposal, goal)
