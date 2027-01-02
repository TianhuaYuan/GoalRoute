"""Scheduled personal agent routines service (GoalRoute 4.0 B2 §7.5).

Provides tenant-isolated lifecycle and execution logic for the four default
Chinese personal agent routines:
- ``morning-brief`` (``morning_brief``): active goals, today/overdue/in-progress tasks,
  natural-week load, and personal golden focus window.
- ``overload-patrol`` (``overload_patrol``): forced real patrol execution and alert briefing.
- ``dream-consolidate`` (``dream_consolidate``): real sleep-time memory consolidation and
  personal method card distillation.
- ``review-nudge`` (``review_nudge``): due and upcoming SM-2 spaced-repetition review cards.

When ``push_to_wechat=True``, outbound summaries are safely appended into the
user's ``wechat_bindings.recent_messages`` store inside a nested savepoint so
missing WeChat setup never causes HTTP 500.
"""

from __future__ import annotations

import logging
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta
from typing import Any

from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.orm import Session
from sqlalchemy.orm.attributes import flag_modified

from app.core.errors import ApiError
from app.models.agent_routines import AgentRoutine
from app.models.base import new_public_id
from app.models.channels_telemetry import ReviewCard, WechatBinding
from app.models.entities import Goal, Task, User
from app.services.cognitive_twin import build_cognitive_profile, resolve_user_zone
from app.services.dream_consolidator import run_dream_consolidation
from app.services.patrol import run_patrol

logger = logging.getLogger(__name__)

MAX_WECHAT_RECENT_MESSAGES = 30
DEFAULT_WECHAT_DISPLAY_NAME = "个人微信助手"

_SEVERITY_LABELS: dict[str, str] = {
    "critical": "紧急",
    "warning": "预警",
    "info": "提示",
}


@dataclass(frozen=True)
class _DefaultRoutineSpec:
    slug: str
    kind: str
    title: str
    schedule_label: str
    description: str


DEFAULT_ROUTINES: tuple[_DefaultRoutineSpec, ...] = (
    _DefaultRoutineSpec(
        slug="morning-brief",
        kind="morning_brief",
        title="晨间规划简报",
        schedule_label="每天 08:30",
        description="每天清晨汇总活跃目标、今日与逾期重点任务、本周剩余负荷与黄金专注时段，帮你迅速定好当天主攻节奏。",
    ),
    _DefaultRoutineSpec(
        slug="overload-patrol",
        kind="overload_patrol",
        title="过载与临期巡检",
        schedule_label="每天 14:00",
        description="午后自动扫描跨目标排期超载、临期风险与受阻卡点，提前发现失速苗头并给出减压建议。",
    ),
    _DefaultRoutineSpec(
        slug="dream-consolidate",
        kind="dream_consolidate",
        title="晚间复盘与方法卡提炼",
        schedule_label="每晚 22:00",
        description="睡前自动整理执行记忆、校准时间估算偏差，并提炼更新属于你的个人执行方法卡。",
    ),
    _DefaultRoutineSpec(
        slug="review-nudge",
        kind="review_nudge",
        title="知识防遗忘提醒",
        schedule_label="每晚 20:30",
        description="晚间盘点今日到期与近期即将到期的复习卡片，按间隔记忆节奏提醒巩固关键知识点。",
    ),
)

_DEFAULT_SLUG_ORDER: dict[str, int] = {
    spec.slug: idx for idx, spec in enumerate(DEFAULT_ROUTINES)
}


def _ensure_utc(value: datetime) -> datetime:
    if value.tzinfo is None:
        return value.replace(tzinfo=UTC)
    return value.astimezone(UTC)


def _clip(value: str, max_len: int) -> str:
    cleaned = value.strip()
    if len(cleaned) <= max_len:
        return cleaned
    return cleaned[: max(1, max_len - 1)].rstrip() + "…"


def serialize_routine(routine: AgentRoutine) -> dict[str, Any]:
    """Serialize an AgentRoutine ORM row into strict camelCase DTO."""
    return {
        "routineId": routine.public_id,
        "slug": routine.slug,
        "title": routine.title,
        "description": routine.description,
        "scheduleLabel": routine.schedule_label,
        "kind": routine.kind,
        "enabled": routine.enabled,
        "pushToWechat": routine.push_to_wechat,
        "lastRunAt": routine.last_run_at,
        "lastSummary": routine.last_summary,
        "runCount": routine.run_count,
        "createdAt": routine.created_at,
        "updatedAt": routine.updated_at,
    }


def _sort_routines(rows: list[AgentRoutine]) -> list[AgentRoutine]:
    return sorted(
        rows,
        key=lambda r: (_DEFAULT_SLUG_ORDER.get(r.slug, 999), r.id),
    )


def list_or_init_user_routines(
    session: Session,
    user: User,
    *,
    now: datetime | None = None,
) -> list[dict[str, Any]]:
    """Return user's routines, idempotently initializing the 4 defaults on first visit."""
    now_utc = _ensure_utc(now) if now is not None else datetime.now(UTC)

    existing = list(
        session.execute(
            select(AgentRoutine).where(AgentRoutine.user_id == user.id)
        )
        .scalars()
        .all()
    )
    existing_slugs = {row.slug for row in existing}
    missing = [spec for spec in DEFAULT_ROUTINES if spec.slug not in existing_slugs]

    if missing:
        values = [
            {
                "public_id": new_public_id(),
                "user_id": user.id,
                "slug": spec.slug,
                "title": spec.title,
                "description": spec.description,
                "schedule_label": spec.schedule_label,
                "kind": spec.kind,
                "enabled": True,
                "push_to_wechat": False,
                "last_run_at": None,
                "last_summary": None,
                "run_count": 0,
                "created_at": now_utc,
                "updated_at": now_utc,
            }
            for spec in missing
        ]
        stmt = pg_insert(AgentRoutine).values(values).on_conflict_do_nothing(
            constraint="uq_agent_routines_user_id_slug"
        )
        session.execute(stmt)
        session.commit()

        existing = list(
            session.execute(
                select(AgentRoutine).where(AgentRoutine.user_id == user.id)
            )
            .scalars()
            .all()
        )

    return [serialize_routine(row) for row in _sort_routines(existing)]


def update_user_routine(
    session: Session,
    user: User,
    routine_public_id: str,
    *,
    enabled: bool | None = None,
    schedule_label: str | None = None,
    push_to_wechat: bool | None = None,
    now: datetime | None = None,
) -> dict[str, Any]:
    """Update enabled / scheduleLabel / pushToWechat on a user-owned routine; foreign/missing -> 404."""
    routine = session.execute(
        select(AgentRoutine)
        .where(
            AgentRoutine.public_id == routine_public_id,
            AgentRoutine.user_id == user.id,
        )
        .with_for_update()
    ).scalar_one_or_none()
    if routine is None:
        raise ApiError(404, "RESOURCE_NOT_FOUND", "The agent routine does not exist.")

    mutated = False
    if enabled is not None and routine.enabled != enabled:
        routine.enabled = enabled
        mutated = True

    if schedule_label is not None:
        cleaned = schedule_label.strip()
        if not cleaned:
            raise ApiError(
                422,
                "VALIDATION_ERROR",
                "scheduleLabel must not be empty.",
            )
        if len(cleaned) > 120:
            raise ApiError(
                422,
                "VALIDATION_ERROR",
                "scheduleLabel must be at most 120 characters.",
            )
        if routine.schedule_label != cleaned:
            routine.schedule_label = cleaned
            mutated = True

    if push_to_wechat is not None and routine.push_to_wechat != push_to_wechat:
        routine.push_to_wechat = push_to_wechat
        mutated = True

    if mutated:
        routine.updated_at = _ensure_utc(now) if now is not None else datetime.now(UTC)
        session.commit()
        session.refresh(routine)

    return serialize_routine(routine)


def _execute_morning_brief(
    session: Session,
    user: User,
    *,
    now_utc: datetime,
    today: date,
) -> tuple[str, list[str]]:
    goals = list(
        session.execute(
            select(Goal)
            .where(Goal.user_id == user.id)
            .order_by(Goal.created_at.asc(), Goal.id.asc())
        )
        .scalars()
        .all()
    )
    tasks = list(
        session.execute(
            select(Task)
            .join(Goal, Goal.id == Task.goal_id)
            .where(Goal.user_id == user.id)
            .order_by(Task.due_date.asc().nullslast(), Task.id.asc())
        )
        .scalars()
        .all()
    )
    profile = build_cognitive_profile(
        session,
        user.id,
        user_timezone=user.timezone,
        now=now_utc,
    )

    tasks_by_goal: dict[int, list[Task]] = {}
    for task in tasks:
        tasks_by_goal.setdefault(task.goal_id, []).append(task)

    active_goals = [
        g
        for g in goals
        if not tasks_by_goal.get(g.id)
        or any(t.status != "COMPLETED" for t in tasks_by_goal[g.id])
    ]
    incomplete = [t for t in tasks if t.status != "COMPLETED"]
    overdue = [t for t in incomplete if t.due_date is not None and t.due_date < today]
    due_today = [t for t in incomplete if t.due_date is not None and t.due_date == today]
    in_progress = [t for t in incomplete if t.status == "IN_PROGRESS"]

    week_start = today - timedelta(days=today.weekday())
    week_end = week_start + timedelta(days=6)
    week_remaining_minutes = sum(
        max(0, t.planned_minutes)
        for t in incomplete
        if t.due_date is not None and week_start <= t.due_date <= week_end
    )
    total_capacity = sum(
        g.weekly_available_minutes
        for g in goals
        if g.weekly_available_minutes is not None and g.weekly_available_minutes > 0
    )

    golden_windows = [str(w) for w in (profile.get("goldenWindows") or []) if w]
    golden_label = "、".join(golden_windows[:2]) if golden_windows else "09:00-11:00"

    highlights: list[str] = []
    highlights.append(
        f"活跃目标 {len(active_goals)} 个：今日到期 {len(due_today)} 项、逾期 {len(overdue)} 项、进行中 {len(in_progress)} 项"
    )

    focus_pool = overdue + due_today + in_progress
    if not focus_pool:
        focus_pool = incomplete
    if focus_pool:
        seen_ids: set[int] = set()
        picked_titles: list[str] = []
        for t in focus_pool:
            if t.id in seen_ids:
                continue
            seen_ids.add(t.id)
            picked_titles.append(f"「{_clip(t.title, 26)}」")
            if len(picked_titles) >= 2:
                break
        highlights.append(f"今日优先主攻：{'、'.join(picked_titles)}")
    else:
        highlights.append("今日暂无待办任务，适合梳理下一阶段目标或享受留白")

    if total_capacity > 0:
        ratio_pct = int(round((week_remaining_minutes / total_capacity) * 100))
        load_note = (
            "偏满，建议优先保核心"
            if ratio_pct > 100
            else "紧凑，保持单线程推进"
            if ratio_pct >= 80
            else "节奏从容"
        )
        highlights.append(
            f"本周自然周（{week_start.isoformat()} 至 {week_end.isoformat()}）剩余待办 "
            f"{week_remaining_minutes} 分钟 / 周预算 {total_capacity} 分钟（{ratio_pct}%，{load_note}）"
        )
    else:
        highlights.append(
            f"本周自然周（{week_start.isoformat()} 至 {week_end.isoformat()}）剩余待办 {week_remaining_minutes} 分钟"
        )

    highlights.append(f"个人黄金专注时段：{golden_label}，建议优先安排高难度任务")

    if not goals:
        summary = (
            f"早安（{today.isoformat()}）：当前尚未创建活跃目标，黄金专注时段为 {golden_label}，"
            "随时可以定下你的第一个目标并拆分今日起步任务。"
        )
    elif overdue or due_today:
        summary = (
            f"早安（{today.isoformat()}）：当前共有 {len(active_goals)} 个活跃目标，"
            f"今日到期 {len(due_today)} 项、逾期 {len(overdue)} 项，本周剩余待办 {week_remaining_minutes} 分钟；"
            f"建议在黄金时段 {golden_label} 优先完成关键收口。"
        )
    elif in_progress:
        summary = (
            f"早安（{today.isoformat()}）：当前有 {len(active_goals)} 个活跃目标、"
            f"{len(in_progress)} 项任务推进中，本周剩余待办 {week_remaining_minutes} 分钟；"
            f"趁黄金时段 {golden_label} 稳步推进「{_clip(in_progress[0].title, 24)}」。"
        )
    else:
        summary = (
            f"早安（{today.isoformat()}）：当前共有 {len(active_goals)} 个活跃目标、"
            f"{len(incomplete)} 项未完成任务，本周剩余待办 {week_remaining_minutes} 分钟，"
            f"节奏平稳，可在黄金时段 {golden_label} 轻装推进。"
        )

    return _clip(summary, 2000), highlights


def _execute_overload_patrol(
    session: Session,
    user: User,
    *,
    now_utc: datetime,
) -> tuple[str, list[str]]:
    patrol_result = run_patrol(
        session,
        user,
        tick=True,
        force=True,
        now=now_utc,
    )
    alerts = [
        item for item in (patrol_result.get("items") or []) if isinstance(item, dict)
    ]

    if not alerts:
        summary = (
            "已完成全目标过载与临期巡检，当前未发现排期超载、逾期或受阻提醒，整体推进节奏很稳。"
        )
        return summary, [
            "当前待处理风险提醒：0 条",
            "跨目标排期负荷与临期状态处于健康区间",
            "可继续按既定计划推进本周核心里程碑",
        ]

    severity_order = {"critical": 0, "warning": 1, "info": 2}
    ordered_alerts = sorted(
        alerts,
        key=lambda a: severity_order.get(str(a.get("severity") or ""), 9),
    )
    critical_cnt = sum(1 for a in ordered_alerts if a.get("severity") == "critical")
    warning_cnt = sum(1 for a in ordered_alerts if a.get("severity") == "warning")
    top_title = _clip(str(ordered_alerts[0].get("title") or "关键排期提醒"), 40)

    parts: list[str] = []
    if critical_cnt:
        parts.append(f"紧急 {critical_cnt} 条")
    if warning_cnt:
        parts.append(f"预警 {warning_cnt} 条")
    breakdown = f"（其中{'、'.join(parts)}）" if parts else ""

    summary = (
        f"已完成全目标过载与临期巡检，当前共有 {len(ordered_alerts)} 条待处理提醒{breakdown}，"
        f"建议优先处理「{top_title}」。"
    )

    highlights: list[str] = []
    for alert in ordered_alerts[:3]:
        sev = _SEVERITY_LABELS.get(str(alert.get("severity") or "info"), "提示")
        title = _clip(str(alert.get("title") or "巡检提醒"), 48)
        detail = _clip(str(alert.get("summary") or "").strip(), 68)
        if detail:
            highlights.append(f"[{sev}] {title}：{detail}")
        else:
            highlights.append(f"[{sev}] {title}")
    if len(ordered_alerts) > 3:
        highlights.append(f"另有 {len(ordered_alerts) - 3} 条提醒可在守护中心查看详情")

    return _clip(summary, 2000), highlights


def _execute_dream_consolidate(
    session: Session,
    user: User,
    *,
    now_utc: datetime,
) -> tuple[str, list[str]]:
    result = run_dream_consolidation(session, user, now=now_utc)
    consolidated = int(result.get("consolidatedMemories") or 0)
    superseded = int(result.get("supersededMemories") or 0)
    optimism_ratio = float(result.get("optimismRatio") or 1.0)
    morning_brief = str(result.get("morningBrief") or "").strip()
    skills = [
        item for item in (result.get("distilledSkills") or []) if isinstance(item, dict)
    ]

    skill_titles = [
        str(s.get("title") or "").strip()
        for s in skills
        if str(s.get("title") or "").strip()
    ]
    skill_preview = "、".join(skill_titles[:3]) if skill_titles else "个人节奏卡"

    summary = (
        f"已完成晚间复盘与方法卡提炼：整理更新 {consolidated} 条个人记忆（归档旧记录 {superseded} 条），"
        f"时间估算偏差系数校准为 {optimism_ratio:.2f}x，共沉淀 {len(skills)} 张个人方法卡。"
    )

    highlights: list[str] = [
        f"记忆整理：整合 {consolidated} 条，归档更新 {superseded} 条历史记录",
        f"时间校准：当前估算偏差系数约 {optimism_ratio:.2f}x",
        f"个人方法卡：已更新 {len(skills)} 张（{skill_preview}）",
    ]
    if morning_brief:
        highlights.append(f"明日建议：{_clip(morning_brief, 96)}")

    return _clip(summary, 2000), highlights


def _execute_review_nudge(
    session: Session,
    user: User,
    *,
    today: date,
) -> tuple[str, list[str]]:
    cards = list(
        session.execute(
            select(ReviewCard)
            .where(ReviewCard.user_id == user.id)
            .order_by(ReviewCard.due_date.asc(), ReviewCard.id.asc())
        )
        .scalars()
        .all()
    )
    due_cards = [c for c in cards if c.due_date <= today]
    week_horizon = today + timedelta(days=7)
    upcoming_cards = [c for c in cards if today < c.due_date <= week_horizon]

    if due_cards:
        summary = (
            f"今日共有 {len(due_cards)} 张知识复习卡到期等待回顾"
            f"（未来 7 天还将陆续到期 {len(upcoming_cards)} 张），建议今晚花 5–10 分钟完成巩固。"
        )
        highlights: list[str] = [
            f"今日到期复习卡：{len(due_cards)} 张（总计已建卡片 {len(cards)} 张）"
        ]
        for card in due_cards[:3]:
            front = _clip(card.front, 42)
            due_hint = (
                "今日到期"
                if card.due_date == today
                else f"已到期 {(today - card.due_date).days} 天"
            )
            highlights.append(f"待巩固：{front}（{due_hint}）")
        if upcoming_cards:
            highlights.append(
                f"未来 7 天预计新增 {len(upcoming_cards)} 张复习卡，最早于 {upcoming_cards[0].due_date.isoformat()} 到期"
            )
        return _clip(summary, 2000), highlights

    if upcoming_cards:
        earliest = upcoming_cards[0]
        summary = (
            f"今日没有到期复习卡，未来 7 天内共有 {len(upcoming_cards)} 张卡片将陆续进入复习窗口，"
            f"最早一张将于 {earliest.due_date.isoformat()} 到期。"
        )
        highlights = [
            f"今日到期复习卡：0 张（卡片库共 {len(cards)} 张）",
            f"即将到期：{_clip(earliest.front, 42)}（{earliest.due_date.isoformat()}）",
        ]
        if len(upcoming_cards) > 1:
            highlights.append(
                f"其余 {len(upcoming_cards) - 1} 张卡片将在未来一周内错峰提醒"
            )
        return _clip(summary, 2000), highlights

    if cards:
        next_card = cards[0]
        summary = (
            f"今日和未来 7 天均无到期复习卡（当前共有 {len(cards)} 张巩固中的卡片），"
            f"下一次提醒将在 {next_card.due_date.isoformat()} 到来。"
        )
        highlights = [
            f"今日到期复习卡：0 张（共 {len(cards)} 张已巩固）",
            f"下次复习预告：{next_card.due_date.isoformat()} · {_clip(next_card.front, 38)}",
        ]
        return _clip(summary, 2000), highlights

    summary = (
        "今日暂无到期复习卡，目前还没有创建知识卡片；完成学习任务后随时可以沉淀重点卡片，按遗忘曲线自动提醒巩固。"
    )
    highlights = [
        "今日到期复习卡：0 张",
        "学习完核心知识点后可一键建卡，系统将自动安排间隔复习节奏",
    ]
    return summary, highlights


def _push_routine_summary_to_wechat(
    session: Session,
    user: User,
    *,
    routine_title: str,
    summary: str,
    highlights: list[str],
    now_utc: datetime,
) -> bool:
    """Safely record an outbound routine summary in ``wechat_bindings.recent_messages``.

    Runs inside a nested savepoint so missing bindings or unexpected storage
    errors never break the routine run with HTTP 500.
    """
    lines = [f"【{routine_title}】", summary]
    for item in highlights[:3]:
        lines.append(f"• {item}")
    message_text = _clip("\n".join(lines), 1400)

    try:
        with session.begin_nested():
            binding = session.execute(
                select(WechatBinding)
                .where(WechatBinding.user_id == user.id)
                .with_for_update()
            ).scalar_one_or_none()
            if binding is None:
                binding = WechatBinding(
                    user_id=user.id,
                    mode="SIMULATOR",
                    status="BOUND",
                    display_name=DEFAULT_WECHAT_DISPLAY_NAME,
                    recent_messages=[],
                    last_active_at=now_utc,
                )
                session.add(binding)
                session.flush()
            else:
                if binding.mode == "SIMULATOR" and binding.status == "UNBOUND":
                    binding.status = "BOUND"
                if not binding.display_name:
                    binding.display_name = DEFAULT_WECHAT_DISPLAY_NAME

            outbound = {
                "id": new_public_id(),
                "direction": "out",
                "text": message_text,
                "proposalId": None,
                "createdAt": now_utc.isoformat(),
            }
            messages = list(binding.recent_messages or [])
            messages.append(outbound)
            binding.recent_messages = messages[-MAX_WECHAT_RECENT_MESSAGES:]
            flag_modified(binding, "recent_messages")
            binding.last_active_at = now_utc
            binding.updated_at = now_utc
            session.flush()
        return True
    except Exception:  # pragma: no cover - defensive guard against any DB/driver error
        logger.exception(
            "Failed to persist routine summary to WeChat store for user_id=%s",
            user.id,
        )
        return False


def run_user_routine(
    session: Session,
    user: User,
    routine_public_id: str,
    *,
    now: datetime | None = None,
) -> dict[str, Any]:
    """Execute a user-owned routine's real domain logic and persist run metadata."""
    routine = session.execute(
        select(AgentRoutine).where(
            AgentRoutine.public_id == routine_public_id,
            AgentRoutine.user_id == user.id,
        )
    ).scalar_one_or_none()
    if routine is None:
        raise ApiError(404, "RESOURCE_NOT_FOUND", "The agent routine does not exist.")

    routine_id = routine.id
    routine_kind = routine.kind
    routine_title = routine.title
    should_push_wechat = bool(routine.push_to_wechat)

    now_utc = _ensure_utc(now) if now is not None else datetime.now(UTC)
    zone = resolve_user_zone(user.timezone)
    today = now_utc.astimezone(zone).date()

    if routine_kind == "morning_brief":
        summary, highlights = _execute_morning_brief(
            session,
            user,
            now_utc=now_utc,
            today=today,
        )
    elif routine_kind == "overload_patrol":
        summary, highlights = _execute_overload_patrol(
            session,
            user,
            now_utc=now_utc,
        )
    elif routine_kind == "dream_consolidate":
        summary, highlights = _execute_dream_consolidate(
            session,
            user,
            now_utc=now_utc,
        )
    elif routine_kind == "review_nudge":
        summary, highlights = _execute_review_nudge(
            session,
            user,
            today=today,
        )
    else:
        raise ApiError(
            422,
            "VALIDATION_ERROR",
            f"Unsupported routine kind: {routine_kind!r}.",
        )

    # Re-lock the routine row after inner domain services (which may commit)
    locked_routine = session.execute(
        select(AgentRoutine)
        .where(
            AgentRoutine.id == routine_id,
            AgentRoutine.user_id == user.id,
        )
        .with_for_update()
    ).scalar_one_or_none()
    if locked_routine is None:
        raise ApiError(404, "RESOURCE_NOT_FOUND", "The agent routine does not exist.")

    locked_routine.last_run_at = now_utc
    locked_routine.last_summary = _clip(summary, 2000)
    locked_routine.run_count = int(locked_routine.run_count) + 1
    locked_routine.updated_at = now_utc

    pushed_to_wechat = False
    if should_push_wechat:
        pushed_to_wechat = _push_routine_summary_to_wechat(
            session,
            user,
            routine_title=routine_title,
            summary=summary,
            highlights=highlights,
            now_utc=now_utc,
        )

    session.commit()
    session.refresh(locked_routine)

    return {
        "routine": serialize_routine(locked_routine),
        "summary": summary,
        "highlights": highlights,
        "pushedToWechat": pushed_to_wechat,
    }


__all__ = [
    "DEFAULT_ROUTINES",
    "list_or_init_user_routines",
    "run_user_routine",
    "serialize_routine",
    "update_user_routine",
]
