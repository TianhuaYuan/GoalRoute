"""Daily mood/energy check-in journal and execution correlation engine (GoalRoute 4.0).

Zero-migration persistence: check-ins are stored in the existing
``user_memory_items`` table with ``kind="HABIT"`` and tag ``"daily_checkin"``,
carrying compact JSON metadata strictly within the 4000-character column CHECK
constraint. All queries are strictly scoped to the authenticated user's
``user.id`` and align dates using ``resolve_user_zone(user.timezone)``.
"""

from __future__ import annotations

import json
from collections import defaultdict
from dataclasses import dataclass
from datetime import UTC, date, datetime, time, timedelta
from typing import Any, Literal, cast

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.agent_memory import UserMemoryItem
from app.models.entities import ExecutionLog, Goal, Task, User
from app.services.cognitive_twin import resolve_user_zone

MoodKind = Literal["calm", "energized", "tired", "anxious", "breakthrough"]
CheckinSlot = Literal["morning", "evening"]

DAILY_CHECKIN_TAG = "daily_checkin"
DAILY_CHECKIN_KIND = "HABIT"
DAILY_CHECKIN_SCHEMA_VERSION = 1
MAX_MEMORY_CONTENT_CHARS = 4000

MOOD_ORDER: tuple[MoodKind, ...] = (
    "calm",
    "energized",
    "tired",
    "anxious",
    "breakthrough",
)
MOOD_LABELS: dict[MoodKind, str] = {
    "calm": "平静专注",
    "energized": "精力充沛",
    "tired": "疲惫低谷",
    "anxious": "焦虑承压",
    "breakthrough": "心流突破",
}
VALID_MOODS: frozenset[str] = frozenset(MOOD_ORDER)

SLOT_LABELS: dict[CheckinSlot, str] = {
    "morning": "晨间打卡",
    "evening": "晚间复盘",
}
VALID_SLOTS: frozenset[str] = frozenset(SLOT_LABELS.keys())

ENERGY_LEVELS: tuple[int, ...] = (1, 2, 3, 4, 5)
ENERGY_LABELS: dict[int, str] = {
    1: "1 级 · 极低精力",
    2: "2 级 · 偏低精力",
    3: "3 级 · 平稳精力",
    4: "4 级 · 充沛精力",
    5: "5 级 · 巅峰精力",
}


@dataclass(frozen=True)
class ParsedCheckin:
    entry_id: str
    row_id: int
    mood: MoodKind
    energy_level: int
    slot: CheckinSlot
    note: str
    tomorrow_intent: str
    checkin_date: date
    created_at: datetime


def _ensure_utc(value: datetime) -> datetime:
    if value.tzinfo is None:
        return value.replace(tzinfo=UTC)
    return value.astimezone(UTC)


def _dump_compact_json(payload: dict[str, Any]) -> str:
    return json.dumps(payload, ensure_ascii=False, separators=(",", ":"))


def _serialize_checkin_content(
    *,
    checkin_date: date,
    slot: CheckinSlot,
    mood: MoodKind,
    energy_level: int,
    note: str,
    tomorrow_intent: str,
) -> tuple[str, str, str]:
    """Serialize check-in JSON strictly within PostgreSQL's 4000-char CHECK limit."""

    clean_note = note.strip()
    clean_intent = tomorrow_intent.strip()

    def _build(cur_note: str, cur_intent: str) -> str:
        return _dump_compact_json(
            {
                "type": DAILY_CHECKIN_TAG,
                "version": DAILY_CHECKIN_SCHEMA_VERSION,
                "checkinDate": checkin_date.isoformat(),
                "slot": slot,
                "mood": mood,
                "energyLevel": energy_level,
                "note": cur_note,
                "tomorrowIntent": cur_intent,
            }
        )

    serialized = _build(clean_note, clean_intent)
    if len(serialized) <= MAX_MEMORY_CONTENT_CHARS:
        return serialized, clean_note, clean_intent

    # Defensive guard for adversarial escape-heavy inputs (e.g., thousands of quotes
    # or control characters whose JSON-escaped representation could exceed 4000 chars).
    while len(serialized) > MAX_MEMORY_CONTENT_CHARS and (clean_note or clean_intent):
        overflow = len(serialized) - MAX_MEMORY_CONTENT_CHARS
        step = max(1, (overflow + 1) // 2)
        if len(clean_note) >= len(clean_intent) and clean_note:
            clean_note = clean_note[: max(0, len(clean_note) - step)]
        elif clean_intent:
            clean_intent = clean_intent[: max(0, len(clean_intent) - step)]
        else:
            break
        serialized = _build(clean_note, clean_intent)

    return serialized, clean_note, clean_intent


def _entry_dict(parsed: ParsedCheckin) -> dict[str, Any]:
    return {
        "entryId": parsed.entry_id,
        "mood": parsed.mood,
        "moodLabel": MOOD_LABELS[parsed.mood],
        "energyLevel": parsed.energy_level,
        "slot": parsed.slot,
        "slotLabel": SLOT_LABELS[parsed.slot],
        "note": parsed.note,
        "tomorrowIntent": parsed.tomorrow_intent,
        "checkinDate": parsed.checkin_date.isoformat(),
        "createdAt": parsed.created_at,
    }


def _parse_checkin_row(
    row: UserMemoryItem,
    *,
    zone_fallback: Any,
) -> ParsedCheckin | None:
    """Safely parse a `UserMemoryItem` row into a `ParsedCheckin`, ignoring non-checkins."""

    if row.kind != DAILY_CHECKIN_KIND:
        return None
    raw_tags = row.tags
    if not isinstance(raw_tags, list) or DAILY_CHECKIN_TAG not in raw_tags:
        return None

    try:
        payload = json.loads(row.content)
    except (TypeError, ValueError):
        return None

    if not isinstance(payload, dict) or payload.get("type") != DAILY_CHECKIN_TAG:
        return None

    raw_mood = payload.get("mood")
    raw_slot = payload.get("slot")
    raw_energy = payload.get("energyLevel")
    if not isinstance(raw_mood, str) or raw_mood not in VALID_MOODS:
        return None
    if not isinstance(raw_slot, str) or raw_slot not in VALID_SLOTS:
        return None
    if isinstance(raw_energy, bool) or not isinstance(raw_energy, int):
        return None
    if raw_energy < 1 or raw_energy > 5:
        return None

    raw_date = payload.get("checkinDate")
    checkin_date: date | None = None
    if isinstance(raw_date, str) and len(raw_date) >= 10:
        try:
            checkin_date = date.fromisoformat(raw_date[:10])
        except ValueError:
            checkin_date = None
    if checkin_date is None:
        ref_dt = _ensure_utc(row.valid_from or row.created_at)
        checkin_date = ref_dt.astimezone(zone_fallback).date()

    raw_note = payload.get("note", "")
    raw_intent = payload.get("tomorrowIntent", "")
    note = raw_note if isinstance(raw_note, str) else ""
    tomorrow_intent = raw_intent if isinstance(raw_intent, str) else ""

    return ParsedCheckin(
        entry_id=row.public_id,
        row_id=row.id,
        mood=cast(MoodKind, raw_mood),
        energy_level=raw_energy,
        slot=cast(CheckinSlot, raw_slot),
        note=note,
        tomorrow_intent=tomorrow_intent,
        checkin_date=checkin_date,
        created_at=_ensure_utc(row.created_at),
    )


def _load_user_checkins(
    session: Session,
    user: User,
    *,
    days: int,
    now: datetime | None = None,
) -> tuple[list[ParsedCheckin], date, date]:
    """Load valid daily check-ins for `user` within the last `days` local calendar days."""

    zone = resolve_user_zone(user.timezone)
    current_utc = _ensure_utc(now) if now is not None else datetime.now(UTC)
    today_local = current_utc.astimezone(zone).date()
    start_date = today_local - timedelta(days=days - 1)

    stmt = (
        select(UserMemoryItem)
        .where(
            UserMemoryItem.user_id == user.id,
            UserMemoryItem.kind == DAILY_CHECKIN_KIND,
            UserMemoryItem.tags.contains([DAILY_CHECKIN_TAG]),
            UserMemoryItem.valid_to.is_(None),
        )
        .order_by(UserMemoryItem.created_at.desc(), UserMemoryItem.id.desc())
    )
    rows = session.execute(stmt).scalars().all()

    parsed_entries: list[ParsedCheckin] = []
    for row in rows:
        entry = _parse_checkin_row(row, zone_fallback=zone)
        if entry is None:
            continue
        if start_date <= entry.checkin_date <= today_local:
            parsed_entries.append(entry)

    parsed_entries.sort(
        key=lambda item: (item.checkin_date, item.created_at, item.row_id),
        reverse=True,
    )
    return parsed_entries, start_date, today_local


def create_checkin(
    session: Session,
    user: User,
    *,
    mood: MoodKind,
    energy_level: int,
    slot: CheckinSlot,
    note: str = "",
    tomorrow_intent: str = "",
    now: datetime | None = None,
) -> dict[str, Any]:
    """Persist a daily mood/energy check-in into `user_memory_items`."""

    zone = resolve_user_zone(user.timezone)
    current_utc = _ensure_utc(now) if now is not None else datetime.now(UTC)
    local_date = current_utc.astimezone(zone).date()

    content_json, saved_note, saved_intent = _serialize_checkin_content(
        checkin_date=local_date,
        slot=slot,
        mood=mood,
        energy_level=energy_level,
        note=note,
        tomorrow_intent=tomorrow_intent,
    )

    tags = [
        DAILY_CHECKIN_TAG,
        f"slot:{slot}",
        f"mood:{mood}",
        f"energy:{energy_level}",
        f"date:{local_date.isoformat()}",
    ]

    item = UserMemoryItem(
        user_id=user.id,
        goal_id=None,
        kind=DAILY_CHECKIN_KIND,
        content=content_json,
        tags=tags,
        confidence=1.0,
        valid_from=current_utc,
        valid_to=None,
        created_at=current_utc,
    )
    session.add(item)
    session.flush()

    parsed = ParsedCheckin(
        entry_id=item.public_id,
        row_id=item.id,
        mood=mood,
        energy_level=energy_level,
        slot=slot,
        note=saved_note,
        tomorrow_intent=saved_intent,
        checkin_date=local_date,
        created_at=_ensure_utc(item.created_at),
    )
    return _entry_dict(parsed)


def list_entries(
    session: Session,
    user: User,
    *,
    days: int = 14,
    now: datetime | None = None,
) -> dict[str, Any]:
    """Return the authenticated user's recent daily check-ins ordered newest-first."""

    entries, _start_date, _today_local = _load_user_checkins(
        session, user, days=days, now=now
    )
    return {
        "days": days,
        "total": len(entries),
        "items": [_entry_dict(entry) for entry in entries],
    }


def _productivity_rank_key(
    *,
    avg_focus_minutes: float,
    on_time_rate: float,
    completed_task_count: int,
    matched_day_count: int,
    tie_breaker: int,
) -> tuple[float, float, float, int, int]:
    efficiency_multiplier = (
        0.6 + 0.4 * on_time_rate if completed_task_count > 0 else 0.7
    )
    composite = avg_focus_minutes * efficiency_multiplier + (
        on_time_rate * 15.0 if completed_task_count > 0 else 0.0
    )
    return (
        round(composite, 4),
        avg_focus_minutes,
        on_time_rate,
        matched_day_count,
        -tie_breaker,
    )


def _format_pct(rate: float) -> str:
    return f"{round(rate * 100, 1):.1f}%"


def _build_advice(
    *,
    window_days: int,
    total_checkins: int,
    total_execution_logs: int,
    matched_days: int,
    overall_avg_focus: float,
    overall_completed_tasks: int,
    overall_on_time_rate: float,
    best_mood: MoodKind | None,
    best_energy_level: int | None,
    by_mood: list[dict[str, Any]],
    by_energy: list[dict[str, Any]],
) -> tuple[str, list[str]]:
    """Generate authentic, metric-grounded Chinese headline and scheduling advice."""

    if total_checkins == 0 and total_execution_logs == 0:
        headline = (
            f"近 {window_days} 天尚无情绪打卡与专注执行记录，"
            "建议从下一次晨间或晚间 30 秒打卡起步，建立你的个人身心节律基线。"
        )
        advice = [
            "每天在「晨间打卡」记录情绪状态与 1-5 级精力值，并写下一条今日关键推进意图，连续 3 天即可开启状态-效率关联分析。",
            "搭配任务执行日志记录真实专注分钟数，系统将自动量化你在不同情绪与精力下的产出差异。",
            "冷启动阶段建议把高认知负荷任务安排在精力 4-5 级窗口，低谷时段优先处理整理、复盘或 15 分钟微步任务。",
        ]
        return headline, advice

    if total_checkins == 0 and total_execution_logs > 0:
        headline = (
            f"近 {window_days} 天已记录 {total_execution_logs} 条专注执行日志，"
            "但尚无情绪精力打卡，补齐每日打卡即可解锁状态-效率关联分析。"
        )
        advice = [
            f"你已累计 {total_execution_logs} 条执行记录，建议在开启专注前完成「晨间打卡」或在收尾时进行「晚间复盘」，把主观状态与客观时长关联起来。",
            "只需累计 2-3 个同时包含打卡与执行日志的日期，即可定位你的高产情绪状态与最佳精力档位。",
            "打卡时顺手写下明日意图，可显著降低次日高优先级任务的启动摩擦。",
        ]
        return headline, advice

    if matched_days == 0:
        headline = (
            f"近 {window_days} 天已累计 {total_checkins} 次情绪精力打卡，"
            "但打卡日暂无对应的专注执行日志或已完成任务，暂无法计算跨日效率关联。"
        )
        advice = [
            "在打卡当天为推进中的任务记录至少一条执行日志（哪怕仅 15 分钟）或勾选完成微步任务，即可生成你的个人状态-产出画像。",
            "建议在打卡精力达到 4-5 级时立即启动当日最核心的 1 项任务，用客观执行数据验证主观状态判断。",
            "若近期任务推进受阻，可借助微步拆解把大任务切分为 20 分钟以内可当日闭环的节点。",
        ]
        return headline, advice

    mood_map = {item["mood"]: item for item in by_mood}
    energy_map = {item["energyLevel"]: item for item in by_energy}

    best_mood_stat = mood_map[best_mood] if best_mood is not None else None
    best_energy_stat = (
        energy_map[best_energy_level] if best_energy_level is not None else None
    )

    if best_mood_stat is not None and best_energy_stat is not None:
        headline = (
            f"近 {window_days} 天共匹配 {matched_days} 个执行日："
            f"你在「{best_mood_stat['moodLabel']}」状态下表现最佳"
            f"（日均专注 {best_mood_stat['avgFocusMinutes']:.1f} 分钟，"
            f"按时完成率 {_format_pct(best_mood_stat['onTimeCompletionRate'])}），"
            f"精力 {best_energy_stat['energyLevel']} 级时综合产出最高。"
        )
    else:
        headline = (
            f"近 {window_days} 天共匹配 {matched_days} 个执行日，"
            f"日均专注 {overall_avg_focus:.1f} 分钟，"
            f"按时完成率 {_format_pct(overall_on_time_rate)}。"
        )

    advice = []
    if best_mood_stat is not None:
        advice.append(
            f"高产情绪窗口：处于「{best_mood_stat['moodLabel']}」状态时"
            f"（匹配 {best_mood_stat['matchedDayCount']} 天，日均专注 "
            f"{best_mood_stat['avgFocusMinutes']:.1f} 分钟，完成 "
            f"{best_mood_stat['completedTaskCount']} 项任务，按时率 "
            f"{_format_pct(best_mood_stat['onTimeCompletionRate'])}），"
            "优先安排深度攻关、核心产出与高难度学习任务。"
        )

    if best_energy_stat is not None:
        advice.append(
            f"最佳精力档位：精力 {best_energy_stat['energyLevel']} 级"
            f"（{best_energy_stat['energyLabel']}）日均专注 "
            f"{best_energy_stat['avgFocusMinutes']:.1f} 分钟、按时完成率 "
            f"{_format_pct(best_energy_stat['onTimeCompletionRate'])}，"
            "建议将每天最关键的 1-2 个高优任务锁定在该精力窗口。"
        )

    observed_moods = [item for item in by_mood if item["matchedDayCount"] > 0]
    if len(observed_moods) >= 2 and best_mood_stat is not None:
        worst_mood_stat = min(
            (item for item in observed_moods if item["mood"] != best_mood),
            key=lambda item: _productivity_rank_key(
                avg_focus_minutes=float(item["avgFocusMinutes"]),
                on_time_rate=float(item["onTimeCompletionRate"]),
                completed_task_count=int(item["completedTaskCount"]),
                matched_day_count=int(item["matchedDayCount"]),
                tie_breaker=MOOD_ORDER.index(item["mood"]),
            ),
        )
        focus_diff = round(
            float(best_mood_stat["avgFocusMinutes"])
            - float(worst_mood_stat["avgFocusMinutes"]),
            1,
        )
        rate_diff_pct = round(
            (
                float(best_mood_stat["onTimeCompletionRate"])
                - float(worst_mood_stat["onTimeCompletionRate"])
            )
            * 100.0,
            1,
        )
        if focus_diff > 0:
            advice.append(
                f"低谷状态保护：当处于「{worst_mood_stat['moodLabel']}」状态时，"
                f"日均专注降至 {worst_mood_stat['avgFocusMinutes']:.1f} 分钟"
                f"（较最佳状态低 {focus_diff:.1f} 分钟，按时率 "
                f"{_format_pct(worst_mood_stat['onTimeCompletionRate'])}），"
                "建议主动将大任务拆解为 15-25 分钟微步推进或切换为轻量复盘，避免硬扛造成连续逾期。"
            )
        elif rate_diff_pct > 0:
            advice.append(
                f"低谷状态保护：当处于「{worst_mood_stat['moodLabel']}」状态时，"
                f"虽然日均专注达 {worst_mood_stat['avgFocusMinutes']:.1f} 分钟，"
                f"但按时完成率仅为 {_format_pct(worst_mood_stat['onTimeCompletionRate'])}"
                f"（较「{best_mood_stat['moodLabel']}」状态的 "
                f"{_format_pct(best_mood_stat['onTimeCompletionRate'])} 低 "
                f"{rate_diff_pct:.1f} 个百分点），呈现高投入低按时交付特征；"
                "建议主动缩减并行任务并拆分为 15-25 分钟可闭环微步，避免无效硬扛。"
            )
        else:
            advice.append(
                f"低谷状态保护：当处于「{worst_mood_stat['moodLabel']}」状态时，"
                f"日均专注为 {worst_mood_stat['avgFocusMinutes']:.1f} 分钟、"
                f"按时完成率为 {_format_pct(worst_mood_stat['onTimeCompletionRate'])}，"
                "综合推进效率相对偏弱；建议为该状态预留明确验收边界与 15-25 分钟微步缓冲，减少启动与收尾损耗。"
            )
    else:
        advice.append(
            "对比样本积累：当前仅覆盖单一情绪状态，建议在疲惫或承压日同样坚持简短打卡，"
            "系统将为你识别低谷保护阈值并动态调整排期负荷。"
        )

    if overall_completed_tasks > 0 and overall_on_time_rate < 0.7:
        advice.append(
            f"按时率校准：匹配日整体按时完成率为 {_format_pct(overall_on_time_rate)}"
            f"（日均专注 {overall_avg_focus:.1f} 分钟），建议结合认知孪生校准适当拉宽任务工时预估，"
            "并在低精力日为关键节点预留缓冲时间。"
        )
    elif overall_completed_tasks > 0:
        advice.append(
            f"节律保持建议：匹配日整体按时完成率达 {_format_pct(overall_on_time_rate)}、"
            f"日均专注 {overall_avg_focus:.1f} 分钟，当前状态与任务体量匹配良好，"
            "建议继续坚持晨间定意图 + 晚间轻复盘的双节点节奏。"
        )
    else:
        advice.append(
            f"闭环推进建议：匹配日日均专注已达 {overall_avg_focus:.1f} 分钟，"
            "建议把长周期任务拆分为可当日闭环的小验收步，以便持续追踪按时完成率。"
        )

    return headline, advice


def compute_mood_correlation(
    session: Session,
    user: User,
    *,
    days: int = 30,
    now: datetime | None = None,
) -> dict[str, Any]:
    """Correlate user check-ins with real ExecutionLogs and completed Tasks by local date."""

    zone = resolve_user_zone(user.timezone)
    current_utc = _ensure_utc(now) if now is not None else datetime.now(UTC)
    checkins, start_date, today_local = _load_user_checkins(
        session, user, days=days, now=current_utc
    )

    window_start_utc = datetime.combine(start_date, time.min, tzinfo=zone).astimezone(
        UTC
    )
    window_end_utc = datetime.combine(
        today_local + timedelta(days=1), time.min, tzinfo=zone
    ).astimezone(UTC)

    logs = session.execute(
        select(ExecutionLog).where(
            ExecutionLog.user_id == user.id,
            ExecutionLog.recorded_at >= window_start_utc,
            ExecutionLog.recorded_at < window_end_utc,
        )
    ).scalars().all()

    focus_minutes_by_date: dict[date, int] = defaultdict(int)
    log_count_by_date: dict[date, int] = defaultdict(int)
    total_execution_logs = 0
    for log in logs:
        local_day = _ensure_utc(log.recorded_at).astimezone(zone).date()
        if start_date <= local_day <= today_local:
            focus_minutes_by_date[local_day] += max(0, int(log.actual_minutes))
            log_count_by_date[local_day] += 1
            total_execution_logs += 1

    completed_tasks = session.execute(
        select(Task)
        .join(Goal, Goal.id == Task.goal_id)
        .where(
            Goal.user_id == user.id,
            Task.status == "COMPLETED",
            Task.completed_at.is_not(None),
            Task.completed_at >= window_start_utc,
            Task.completed_at < window_end_utc,
        )
    ).scalars().all()

    completed_tasks_by_date: dict[date, int] = defaultdict(int)
    ontime_tasks_by_date: dict[date, int] = defaultdict(int)
    for task in completed_tasks:
        if task.completed_at is None:
            continue
        completed_local_day = _ensure_utc(task.completed_at).astimezone(zone).date()
        if not (start_date <= completed_local_day <= today_local):
            continue
        completed_tasks_by_date[completed_local_day] += 1
        if task.due_date is None or completed_local_day <= task.due_date:
            ontime_tasks_by_date[completed_local_day] += 1

    active_dates: set[date] = set(log_count_by_date.keys()) | set(
        completed_tasks_by_date.keys()
    )

    all_checkin_dates: set[date] = set()
    mood_checkin_counts: dict[MoodKind, int] = defaultdict(int)
    mood_dates: dict[MoodKind, set[date]] = defaultdict(set)
    energy_checkin_counts: dict[int, int] = defaultdict(int)
    energy_dates: dict[int, set[date]] = defaultdict(set)

    for entry in checkins:
        all_checkin_dates.add(entry.checkin_date)
        mood_checkin_counts[entry.mood] += 1
        mood_dates[entry.mood].add(entry.checkin_date)
        energy_checkin_counts[entry.energy_level] += 1
        energy_dates[entry.energy_level].add(entry.checkin_date)

    overall_matched_dates = all_checkin_dates & active_dates
    matched_days = len(overall_matched_dates)

    if matched_days > 0:
        overall_total_focus = sum(
            focus_minutes_by_date.get(day, 0) for day in overall_matched_dates
        )
        overall_avg_focus = round(overall_total_focus / matched_days, 1)
        overall_completed = sum(
            completed_tasks_by_date.get(day, 0) for day in overall_matched_dates
        )
        overall_ontime = sum(
            ontime_tasks_by_date.get(day, 0) for day in overall_matched_dates
        )
        overall_on_time_rate = (
            round(overall_ontime / overall_completed, 3)
            if overall_completed > 0
            else 0.0
        )
    else:
        overall_avg_focus = 0.0
        overall_completed = 0
        overall_on_time_rate = 0.0

    by_mood: list[dict[str, Any]] = []
    mood_candidates: list[tuple[tuple[float, float, float, int, int], MoodKind]] = []
    for idx, mood in enumerate(MOOD_ORDER):
        matched_set = mood_dates[mood] & active_dates
        matched_count = len(matched_set)
        total_focus = sum(focus_minutes_by_date.get(day, 0) for day in matched_set)
        avg_focus = round(total_focus / matched_count, 1) if matched_count > 0 else 0.0
        comp_count = sum(completed_tasks_by_date.get(day, 0) for day in matched_set)
        ontime_count = sum(ontime_tasks_by_date.get(day, 0) for day in matched_set)
        ontime_rate = (
            round(ontime_count / comp_count, 3) if comp_count > 0 else 0.0
        )
        by_mood.append(
            {
                "mood": mood,
                "moodLabel": MOOD_LABELS[mood],
                "checkinCount": mood_checkin_counts[mood],
                "matchedDayCount": matched_count,
                "totalFocusMinutes": total_focus,
                "avgFocusMinutes": avg_focus,
                "completedTaskCount": comp_count,
                "onTimeTaskCount": ontime_count,
                "onTimeCompletionRate": ontime_rate,
            }
        )
        if matched_count > 0:
            mood_candidates.append(
                (
                    _productivity_rank_key(
                        avg_focus_minutes=avg_focus,
                        on_time_rate=ontime_rate,
                        completed_task_count=comp_count,
                        matched_day_count=matched_count,
                        tie_breaker=idx,
                    ),
                    mood,
                )
            )

    by_energy: list[dict[str, Any]] = []
    energy_candidates: list[tuple[tuple[float, float, float, int, int], int]] = []
    for level in ENERGY_LEVELS:
        matched_set = energy_dates[level] & active_dates
        matched_count = len(matched_set)
        total_focus = sum(focus_minutes_by_date.get(day, 0) for day in matched_set)
        avg_focus = round(total_focus / matched_count, 1) if matched_count > 0 else 0.0
        comp_count = sum(completed_tasks_by_date.get(day, 0) for day in matched_set)
        ontime_count = sum(ontime_tasks_by_date.get(day, 0) for day in matched_set)
        ontime_rate = (
            round(ontime_count / comp_count, 3) if comp_count > 0 else 0.0
        )
        by_energy.append(
            {
                "energyLevel": level,
                "energyLabel": ENERGY_LABELS[level],
                "checkinCount": energy_checkin_counts[level],
                "matchedDayCount": matched_count,
                "totalFocusMinutes": total_focus,
                "avgFocusMinutes": avg_focus,
                "completedTaskCount": comp_count,
                "onTimeTaskCount": ontime_count,
                "onTimeCompletionRate": ontime_rate,
            }
        )
        if matched_count > 0:
            energy_candidates.append(
                (
                    _productivity_rank_key(
                        avg_focus_minutes=avg_focus,
                        on_time_rate=ontime_rate,
                        completed_task_count=comp_count,
                        matched_day_count=matched_count,
                        tie_breaker=level,
                    ),
                    level,
                )
            )

    best_mood: MoodKind | None = (
        max(mood_candidates, key=lambda item: item[0])[1] if mood_candidates else None
    )
    best_energy_level: int | None = (
        max(energy_candidates, key=lambda item: item[0])[1]
        if energy_candidates
        else None
    )

    headline_advice, personalized_advice = _build_advice(
        window_days=days,
        total_checkins=len(checkins),
        total_execution_logs=total_execution_logs,
        matched_days=matched_days,
        overall_avg_focus=overall_avg_focus,
        overall_completed_tasks=overall_completed,
        overall_on_time_rate=overall_on_time_rate,
        best_mood=best_mood,
        best_energy_level=best_energy_level,
        by_mood=by_mood,
        by_energy=by_energy,
    )

    return {
        "windowDays": days,
        "totalCheckins": len(checkins),
        "totalExecutionLogs": total_execution_logs,
        "matchedDays": matched_days,
        "overallAvgFocusMinutes": overall_avg_focus,
        "overallOnTimeCompletionRate": overall_on_time_rate,
        "bestMood": best_mood,
        "bestEnergyLevel": best_energy_level,
        "byMood": by_mood,
        "byEnergyLevel": by_energy,
        "headlineAdvice": headline_advice,
        "personalizedAdvice": personalized_advice,
    }
