"""WeChat Simulator service wired into GoalRoute's real Proposal + Confirm pipeline.

Simulated messages pass through:
1. Intent classification (``plan_adjust`` | ``confirm_proposal`` | ``friction_break`` | ``status_query``)
   and approval phrase/policy checks via ``app.services.channels.approval``
   (``phrases.py``, ``gate.py``, ``tiers.py``, ``cards.py``).
2. Real ``PlanningAttempt`` + ``Proposal(status='PENDING_REVIEW')`` creation
   validated by ``evaluate_commands`` (respecting ``COMPLETED -> KEEP`` and
   weekly capacity Q1, NEVER mutating ``goals``/``stages``/``tasks`` prior to
   confirmation).
3. Real PostgreSQL read-only briefing for ``status_query`` (querying open
   ``PatrolAlert`` rows, active/today/overdue/blocked ``Task`` rows, pending
   proposals, and pending telemetry strictly scoped to ``user.id``).
4. Real ``run_confirmation`` (read-only import from ``app.services.confirm``)
   with deterministic UUIDv5 idempotency key when the user replies with a
   confirmation phrase, surfacing the ``sourceVersion`` transition and 4-stage
   Confirm Apply latency telemetry.
"""

from __future__ import annotations

import hashlib
import json
import re
from datetime import UTC, date, datetime, timedelta
from typing import Any, Literal
from uuid import NAMESPACE_URL, uuid4, uuid5
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from pydantic import BaseModel
from sqlalchemy import func, select
from sqlalchemy.orm import Session
from sqlalchemy.orm.attributes import flag_modified

from app.core.config import Settings
from app.core.db import session_scope
from app.core.errors import ApiError
from app.core.timezone import USER_TIMEZONE
from app.models.agent_memory import PatrolAlert
from app.models.base import new_public_id
from app.models.channels_telemetry import PendingTelemetryRecord, WechatBinding
from app.models.entities import ExecutionLog, Goal, PlanningAttempt, Proposal, Task, User
from app.schemas.proposals import ChangeCommandInput, ConfirmRequest
from app.services.channels.adapters.wechat_ilink import (
    WeChatILinkAdapter,
    load_ilink_config,
)
from app.services.channels.approval.cards import build_approval_prompt
from app.services.channels.approval.gate import ApprovalGate
from app.services.channels.approval.phrases import (
    ApprovalUtterance,
    match_approval_utterance,
)
from app.services.channels.approval.tiers import ApprovalPolicy
from app.services.cognitive_twin import build_cognitive_profile, resolve_user_zone
from app.services.confirm import run_confirmation
from app.services.friction_breaker import generate_micro_steps
from app.services.patrol import run_patrol
from app.services.planning import (
    capture_source,
    design_plan,
    evaluate_commands,
    has_effective_change,
    normalize_commands,
)

WechatIntent = Literal[
    "plan_adjust",
    "confirm_proposal",
    "friction_break",
    "status_query",
]

CONFIRM_PHRASE = "确认执行"
MAX_RECENT_MESSAGES = 30
CLEAN_WECHAT_DISPLAY_NAME = "微信个人助手"

_NATIVE_EMOJI_RE = re.compile(
    r"[\U0001F1E0-\U0001FAFF\u2600-\u27BF\u2300-\u23FF\uFE0E\uFE0F\u200D\u20E3]"
)
_JARGON_DISPLAY_MARKERS = (
    "演示微信",
    "模拟器",
    "高保真",
    "clawbot",
)


def sanitize_wechat_display_name(raw: str | None) -> str:
    """Return a warm, human-friendly display name free of simulator jargon or emojis."""

    cleaned = _NATIVE_EMOJI_RE.sub("", (raw or "").strip()).strip()
    if not cleaned:
        return CLEAN_WECHAT_DISPLAY_NAME
    lowered = cleaned.casefold()
    if any(marker in lowered for marker in _JARGON_DISPLAY_MARKERS):
        return CLEAN_WECHAT_DISPLAY_NAME
    return cleaned

_EDGE_CHARS = "。．.!！?？,，、;；:：\"'“”‘’「」『』()（）[]【】"
_WECHAT_CONFIRM_EXACT = frozenset(
    {
        "确认",
        "确认执行",
        "确认应用",
        "确认方案",
        "确认修改",
        "确认调整",
        "confirm",
        "yes",
    }
)
_WECHAT_CONFIRM_PREFIXES = ("确认执行", "确认应用", "确认方案", "confirm ")

_FRICTION_STRONG_KEYWORDS = (
    "微步",
    "5分钟",
    "5 分钟",
    "五分钟",
    "拆成",
    "拆解",
    "拆分",
    "拆一下",
    "拆",
    "细化",
    "粉碎",
    "破冰",
    "起步",
    "friction",
    "micro",
    "break",
)
_FRICTION_STATE_KEYWORDS = (
    "受阻",
    "卡住",
    "拖延",
    "跑不通",
    "学不动",
    "下不去手",
    "无从下手",
)
_ADJUST_KEYWORDS = (
    "顺延",
    "延期",
    "推迟",
    "延后",
    "调整",
    "重排",
    "改期",
    "只学了",
    "减负",
    "加班",
    "reschedule",
    "adjust",
)
_STATUS_KEYWORDS = (
    "告警",
    "预警",
    "巡检",
    "待办",
    "清单",
    "简报",
    "快到期",
    "逾期",
    "进度",
    "状态",
    "怎么样",
    "还有多少",
    "还有哪些",
    "总结",
    "汇报",
    "概览",
    "查看",
    "看看",
    "今日任务",
    "今天任务",
    "今日待办",
    "今天待办",
    "今天有什么",
    "今天要做什么",
    "status",
    "progress",
    "summary",
    "overview",
    "alert",
    "todo",
    "patrol",
)

_GENERIC_TASK_TOKENS = frozenset(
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
        "顺延",
        "目标",
        "今天",
        "明天",
        "帮我",
        "一下",
    }
)

_PROPOSAL_ID_RE = re.compile(r"#([0-9A-Za-z_-]{8,32})")
_DAYS_DIGIT_RE = re.compile(r"(\d+)\s*[天日]")
_DAYS_ZH_RE = re.compile(r"([一二两三四五六七八九十]+)\s*[天日]")
_WEEKS_DIGIT_RE = re.compile(r"(\d+)\s*(?:个)?(?:周|星期)")
_WEEKS_ZH_RE = re.compile(r"([一二两])\s*(?:个)?(?:周|星期)")
_HOURS_DIGIT_RE = re.compile(r"(\d+(?:\.\d+)?)\s*(?:个)?小时")
_HOURS_ZH_RE = re.compile(r"([一二两三四五六])\s*(?:个)?小时")
_MINUTES_DIGIT_RE = re.compile(
    r"(\d+)\s*(?:分钟|mins?|m(?![a-zA-Z])|分(?=$|[\s,，。、!！?？；;]))",
    re.IGNORECASE,
)
_MINUTES_ZH_RE = re.compile(r"([一二两三四五六七八九十]+)\s*分钟")

_ZH_DIGIT_MAP = {
    "一": 1,
    "二": 2,
    "两": 2,
    "三": 3,
    "四": 4,
    "五": 5,
    "六": 6,
    "七": 7,
    "八": 8,
    "九": 9,
}

_SEVERITY_RANK = {"critical": 0, "warning": 1, "info": 2}
_SEVERITY_LABELS = {"critical": "严重", "warning": "预警", "info": "提示"}


class ActionCardResult(BaseModel):
    title: str
    summary: str
    confirmPhrase: str


class SimulateOutcome(BaseModel):
    replyText: str
    intent: WechatIntent
    proposalId: str | None = None
    actionCard: ActionCardResult | None = None
    confirmed: bool = False
    sourceVersion: str | None = None
    confirmTelemetry: dict[str, Any] | None = None


class HeartbeatWechatMessage(BaseModel):
    """Outbound proactive heartbeat message matching WechatRecentMessageOut (§5.2 & §6.3)."""

    id: str
    direction: Literal["out"] = "out"
    text: str
    proposalId: str | None = None
    createdAt: str


class HeartbeatDispatchOutcome(BaseModel):
    """Response payload for POST /api/v1/channels/heartbeat/dispatch (§6.3)."""

    dispatched: bool = True
    alertCount: int
    wechatMessage: HeartbeatWechatMessage
    brief: str


def _user_today(user: User) -> date:
    tz_name = (user.timezone or "").strip()
    if tz_name:
        try:
            return datetime.now(UTC).astimezone(ZoneInfo(tz_name)).date()
        except ZoneInfoNotFoundError:
            pass
    return datetime.now(USER_TIMEZONE).date()


def _clip(text: str, limit: int) -> str:
    cleaned = text.strip()
    if len(cleaned) <= limit:
        return cleaned
    return cleaned[: max(1, limit - 1)].rstrip() + "…"


def _normalize_text(text: str) -> str:
    collapsed = " ".join(text.strip().split())
    return collapsed.strip(_EDGE_CHARS).strip().casefold()


def _parse_chinese_number(raw: str) -> int | None:
    if not raw:
        return None
    if raw == "十":
        return 10
    if "十" in raw:
        left, _, right = raw.partition("十")
        tens = _ZH_DIGIT_MAP.get(left, 1) if left else 1
        ones = _ZH_DIGIT_MAP.get(right, 0) if right else 0
        return tens * 10 + ones
    if len(raw) == 1 and raw in _ZH_DIGIT_MAP:
        return _ZH_DIGIT_MAP[raw]
    return None


def parse_confirmation_utterance(text: str) -> ApprovalUtterance | None:
    """Match confirmation phrases using ``phrases.py`` plus WeChat confirm phrases."""

    utterance = match_approval_utterance(text)
    if utterance is not None:
        return utterance

    stripped_id = _PROPOSAL_ID_RE.sub("", text).strip()
    if stripped_id != text.strip():
        utterance_no_id = match_approval_utterance(stripped_id)
        if utterance_no_id is not None:
            return utterance_no_id

    norm_no_id = _normalize_text(stripped_id)
    if norm_no_id in _WECHAT_CONFIRM_EXACT:
        return ApprovalUtterance(kind="once")

    norm = _normalize_text(text)
    if norm in _WECHAT_CONFIRM_EXACT:
        return ApprovalUtterance(kind="once")

    for prefix in _WECHAT_CONFIRM_PREFIXES:
        if norm.startswith(prefix):
            tail = norm[len(prefix) :].strip()
            has_other_intent = any(
                kw in tail
                for kw in (*_ADJUST_KEYWORDS, *_FRICTION_STRONG_KEYWORDS, *_STATUS_KEYWORDS)
            )
            if not has_other_intent and len(norm) <= 48:
                return ApprovalUtterance(kind="once")
    return None


def classify_intent(text: str) -> WechatIntent:
    """Classify a WeChat user utterance into one of the four contract intents."""

    utterance = parse_confirmation_utterance(text)
    if utterance is not None and utterance.kind in ("once", "tool", "all"):
        return "confirm_proposal"

    lowered = text.strip().casefold()
    has_friction_strong = any(keyword in lowered for keyword in _FRICTION_STRONG_KEYWORDS)
    has_friction_state = any(keyword in lowered for keyword in _FRICTION_STATE_KEYWORDS)
    has_adjust = any(keyword in lowered for keyword in _ADJUST_KEYWORDS)
    has_status = any(keyword in lowered for keyword in _STATUS_KEYWORDS)

    if has_friction_strong:
        return "friction_break"
    if has_status and not has_adjust:
        return "status_query"
    if has_friction_state and not has_adjust:
        return "friction_break"
    return "plan_adjust"


def _extract_shift_days(text: str) -> int:
    digit_match = _DAYS_DIGIT_RE.search(text)
    if digit_match:
        return max(1, min(14, int(digit_match.group(1))))

    zh_match = _DAYS_ZH_RE.search(text)
    if zh_match:
        parsed = _parse_chinese_number(zh_match.group(1))
        if parsed is not None:
            return max(1, min(14, parsed))

    week_digit = _WEEKS_DIGIT_RE.search(text)
    if week_digit:
        return max(1, min(14, int(week_digit.group(1)) * 7))

    week_zh = _WEEKS_ZH_RE.search(text)
    if week_zh:
        parsed_w = _parse_chinese_number(week_zh.group(1))
        if parsed_w is not None:
            return max(1, min(14, parsed_w * 7))

    return 2


def _extract_studied_minutes(text: str) -> int | None:
    if "半小时" in text or "半个小时" in text:
        return 30

    hour_digit = _HOURS_DIGIT_RE.search(text)
    if hour_digit:
        return max(1, min(600, int(round(float(hour_digit.group(1)) * 60))))

    hour_zh = _HOURS_ZH_RE.search(text)
    if hour_zh:
        parsed_h = _parse_chinese_number(hour_zh.group(1))
        if parsed_h is not None:
            return max(1, min(600, parsed_h * 60))

    min_digit = _MINUTES_DIGIT_RE.search(text)
    if min_digit:
        return max(1, min(600, int(min_digit.group(1))))

    min_zh = _MINUTES_ZH_RE.search(text)
    if min_zh:
        parsed_m = _parse_chinese_number(min_zh.group(1))
        if parsed_m is not None:
            return max(1, min(600, parsed_m))

    return None


def _extract_explicit_proposal_id(text: str) -> str | None:
    match = _PROPOSAL_ID_RE.search(text)
    return match.group(1) if match else None


def _week_start(day: date) -> date:
    return day - timedelta(days=day.weekday())


def _weekly_loads(tasks: list[dict[str, Any]]) -> dict[date, int]:
    loads: dict[date, int] = {}
    for task in tasks:
        if task.get("status") == "COMPLETED" or not task.get("dueDate"):
            continue
        due = date.fromisoformat(str(task["dueDate"]))
        week = _week_start(due)
        loads[week] = loads.get(week, 0) + int(task.get("plannedMinutes") or 0)
    return loads


def _find_capacity_safe_date(
    *,
    preferred: date,
    minutes: int,
    loads: dict[date, int],
    baseline_loads: dict[date, int],
    weekly_capacity: int | None,
    max_weeks: int = 8,
) -> date | None:
    if not weekly_capacity or weekly_capacity <= 0 or minutes <= 0:
        return preferred
    candidate = preferred
    for _ in range(max_weeks + 1):
        week = _week_start(candidate)
        limit = max(weekly_capacity, baseline_loads.get(week, 0))
        if loads.get(week, 0) + minutes <= limit:
            return candidate
        candidate = week + timedelta(days=7)
    return None


def _matches_title(title: str, lowered_text: str) -> bool:
    cleaned = title.strip()
    if len(cleaned) >= 2 and cleaned.casefold() in lowered_text:
        return True
    tokens = [
        tok
        for tok in re.split(r"[\s,，。、：:；;「」『』()（）\[\]【】·\-_/]+", cleaned)
        if len(tok) >= 2 and tok not in _GENERIC_TASK_TOKENS
    ]
    return any(tok.casefold() in lowered_text for tok in tokens)


def _pick_target_task(
    tasks: list[dict[str, Any]],
    text: str,
    *,
    prefer_blocked: bool = False,
) -> dict[str, Any] | None:
    incomplete = [t for t in tasks if t.get("status") != "COMPLETED"]
    if not incomplete:
        return None
    lowered = text.casefold()

    if prefer_blocked:
        blocked = [t for t in incomplete if t.get("status") == "BLOCKED"]
        if blocked:
            for task in blocked:
                if _matches_title(str(task.get("title") or ""), lowered):
                    return task
            return max(
                blocked,
                key=lambda t: (
                    int(t.get("plannedMinutes") or 0),
                    -(date.fromisoformat(str(t["dueDate"])).toordinal())
                    if t.get("dueDate")
                    else -9999999,
                ),
            )

    for task in incomplete:
        if _matches_title(str(task.get("title") or ""), lowered):
            return task

    if prefer_blocked:
        in_progress = [t for t in incomplete if t.get("status") == "IN_PROGRESS"]
        pool = in_progress or incomplete
        return max(pool, key=lambda t: int(t.get("plannedMinutes") or 0))

    dated = [t for t in incomplete if t.get("dueDate")]
    if dated:
        return min(dated, key=lambda t: str(t["dueDate"]))
    return incomplete[0]


def _base_keep_commands(snapshot: dict[str, Any]) -> list[dict[str, Any]]:
    commands: list[dict[str, Any]] = []
    for stage in sorted(snapshot["stages"], key=lambda item: item["order"]):
        commands.append(
            {
                "operation": "KEEP",
                "entityType": "STAGE",
                "targetId": stage["stageId"],
                "localRef": None,
                "after": None,
                "reason": "保留既有阶段结构。",
            }
        )
    for task in snapshot["tasks"]:
        commands.append(
            {
                "operation": "KEEP",
                "entityType": "TASK",
                "targetId": task["taskId"],
                "localRef": None,
                "after": None,
                "reason": "保留既有任务（已完成的任务会保持原样）。",
            }
        )
    return commands


def _build_plan_adjust_commands(
    goal: Goal,
    snapshot: dict[str, Any],
    text: str,
    *,
    today: date,
) -> tuple[list[dict[str, Any]], str, dict[str, Any]]:
    """Build capacity-safe, invariant-compliant commands for ``plan_adjust``."""

    shift_days = _extract_shift_days(text)
    studied_minutes = _extract_studied_minutes(text)
    weekly_capacity = goal.weekly_available_minutes
    tasks: list[dict[str, Any]] = list(snapshot["tasks"])
    incomplete = [t for t in tasks if t.get("status") != "COMPLETED"]

    if not incomplete:
        raw = design_plan(goal, snapshot)
        created_n = len([c for c in raw if c["operation"] == "CREATE"])
        summary = f"目标下暂无未完成任务，已为你起草 {created_n} 项新推进任务，已完成的任务会保持原样。"
        return raw, summary, {
            "shiftDays": shift_days,
            "studiedMinutes": studied_minutes,
            "affected": [],
        }

    baseline_loads = _weekly_loads(tasks)
    working_loads = dict(baseline_loads)
    commands: list[dict[str, Any]] = []
    for stage in sorted(snapshot["stages"], key=lambda item: item["order"]):
        commands.append(
            {
                "operation": "KEEP",
                "entityType": "STAGE",
                "targetId": stage["stageId"],
                "localRef": None,
                "after": None,
                "reason": "保留既有阶段。",
            }
        )

    # Prioritize upcoming dated incomplete tasks (due >= today), then overdue, then undated.
    upcoming_dated = sorted(
        [
            t
            for t in incomplete
            if t.get("dueDate") and date.fromisoformat(str(t["dueDate"])) >= today
        ],
        key=lambda t: (str(t["dueDate"]), str(t["taskId"])),
    )
    overdue_dated = sorted(
        [
            t
            for t in incomplete
            if t.get("dueDate") and date.fromisoformat(str(t["dueDate"])) < today
        ],
        key=lambda t: (str(t["dueDate"]), str(t["taskId"])),
    )
    undated = [t for t in incomplete if not t.get("dueDate")]
    ordered_candidates = upcoming_dated + overdue_dated + undated
    selected = ordered_candidates[:3]
    selected_ids = {t["taskId"] for t in selected}

    # Vacate old weekly loads of all selected tasks before computing destination dates
    # so consecutive tasks shifted together do not falsely collide with each other's old slots.
    for task in selected:
        old_due_str = task.get("dueDate")
        if old_due_str:
            old_week = _week_start(date.fromisoformat(str(old_due_str)))
            minutes = int(task.get("plannedMinutes") or 0)
            working_loads[old_week] = max(0, working_loads.get(old_week, 0) - minutes)

    affected: list[dict[str, str]] = []
    update_reason = (
        f"微信指令：今日实学 {studied_minutes} 分钟，顺延 {shift_days} 天并遵守周容量约束。"
        if studied_minutes is not None
        else f"按微信指令顺延 {shift_days} 天并遵守周工时容量约束。"
    )

    for task in tasks:
        if task.get("status") == "COMPLETED" or task["taskId"] not in selected_ids:
            commands.append(
                {
                    "operation": "KEEP",
                    "entityType": "TASK",
                    "targetId": task["taskId"],
                    "localRef": None,
                    "after": None,
                    "reason": (
                        "已完成的任务会保持原样。"
                        if task.get("status") == "COMPLETED"
                        else "保持当前任务不变。"
                    ),
                }
            )
            continue

        minutes = int(task.get("plannedMinutes") or 0)
        old_due_str = task.get("dueDate")
        old_due = date.fromisoformat(str(old_due_str)) if old_due_str else today
        preferred_due = max(old_due, today) + timedelta(days=shift_days)

        safe_due = _find_capacity_safe_date(
            preferred=preferred_due,
            minutes=minutes,
            loads=working_loads,
            baseline_loads=baseline_loads,
            weekly_capacity=weekly_capacity,
        )

        new_due_iso: str | None = safe_due.isoformat() if safe_due is not None else None
        new_minutes = minutes

        # Never emit a no-op UPDATE (where all fields stay identical).
        if new_due_iso == old_due_str:
            if weekly_capacity and new_minutes > weekly_capacity:
                new_minutes = max(5, weekly_capacity)
            else:
                if old_due_str:
                    old_week = _week_start(old_due)
                    working_loads[old_week] = working_loads.get(old_week, 0) + minutes
                commands.append(
                    {
                        "operation": "KEEP",
                        "entityType": "TASK",
                        "targetId": task["taskId"],
                        "localRef": None,
                        "after": None,
                        "reason": "目标周容量已满，保持当前任务排期不变。",
                    }
                )
                continue

        if new_due_iso:
            new_week = _week_start(date.fromisoformat(new_due_iso))
            working_loads[new_week] = working_loads.get(new_week, 0) + new_minutes

        after = {
            "title": task["title"],
            "stageRef": task["stageRef"],
            "parentTaskRef": task["parentTaskRef"],
            "status": task["status"],
            "dueDate": new_due_iso,
            "priority": task["priority"],
            "plannedMinutes": new_minutes,
            "completionCriteria": task["completionCriteria"],
        }
        commands.append(
            {
                "operation": "UPDATE",
                "entityType": "TASK",
                "targetId": task["taskId"],
                "localRef": None,
                "after": after,
                "reason": update_reason,
            }
        )
        affected.append(
            {
                "title": str(task["title"]),
                "oldDue": str(old_due_str) if old_due_str else "未定日期",
                "newDue": new_due_iso if new_due_iso else "弹性排期",
            }
        )

    studied_prefix = (
        f"已识别今日实学 {studied_minutes} 分钟，"
        if studied_minutes is not None
        else ""
    )
    if affected:
        preview = "、".join(
            f"「{_clip(item['title'], 22)}」({item['oldDue']}→{item['newDue']})"
            for item in affected[:3]
        )
        summary = (
            f"排期顺延方案：{studied_prefix}将 {len(affected)} 项未完成任务顺延 +{shift_days} 天"
            f"（{preview}），已完成的任务会保持原样。"
        )
    else:
        summary = f"排期顺延方案：{studied_prefix}当前本周时间预算较紧，已为你准备 5 分钟轻松起步方案。"

    return commands, summary, {
        "shiftDays": shift_days,
        "studiedMinutes": studied_minutes,
        "affected": affected,
    }


def _lookup_blocked_reason(
    session: Session,
    *,
    user_id: int,
    goal_id: int,
    task_public_id: str,
) -> str | None:
    task_id = session.execute(
        select(Task.id).where(
            Task.public_id == task_public_id,
            Task.goal_id == goal_id,
        )
    ).scalar_one_or_none()
    if task_id is None:
        return None
    reason = session.execute(
        select(ExecutionLog.blocked_reason)
        .where(
            ExecutionLog.task_id == task_id,
            ExecutionLog.user_id == user_id,
            ExecutionLog.blocked_reason.is_not(None),
        )
        .order_by(ExecutionLog.recorded_at.desc(), ExecutionLog.id.desc())
        .limit(1)
    ).scalar_one_or_none()
    return reason.strip() if isinstance(reason, str) and reason.strip() else None


def _build_friction_break_commands(
    session: Session,
    *,
    user: User,
    goal: Goal,
    snapshot: dict[str, Any],
    text: str,
    today: date,
) -> tuple[list[dict[str, Any]], str, dict[str, Any]]:
    """Build a high-quality 5-minute starter micro-step breakdown Proposal."""

    weekly_capacity = goal.weekly_available_minutes
    stages = sorted(snapshot["stages"], key=lambda item: item["order"])
    tasks: list[dict[str, Any]] = list(snapshot["tasks"])
    target = _pick_target_task(tasks, text, prefer_blocked=True)

    commands = _base_keep_commands(snapshot)
    if not stages:
        stage_ref = "wx-micro-stage-1"
        commands.append(
            {
                "operation": "CREATE",
                "entityType": "STAGE",
                "targetId": None,
                "localRef": stage_ref,
                "after": {"title": "微步启动阶段", "order": 1},
                "reason": "为防拖延微步拆解补充起步阶段。",
            }
        )
    elif target is not None:
        stage_ref = str(target["stageRef"])
    else:
        stage_ref = str(stages[-1]["stageId"])

    # Respect max depth = 1: attach as subtask if target is top-level, else attach as sibling.
    parent_ref: str | None = None
    subject_label = goal.title
    target_status = "TODO"
    target_minutes = 60
    target_criteria: str | None = None
    blocked_reason: str | None = None
    target_priority = goal.priority or "高"

    if target is not None:
        subject_label = str(target["title"])
        target_status = str(target.get("status") or "TODO")
        target_minutes = int(target.get("plannedMinutes") or 60)
        target_criteria = str(target.get("completionCriteria") or "")
        target_priority = str(target.get("priority") or target_priority)
        if target.get("parentTaskRef") is None:
            parent_ref = str(target["taskId"])
        else:
            parent_ref = str(target["parentTaskRef"])
        blocked_reason = _lookup_blocked_reason(
            session,
            user_id=user.id,
            goal_id=goal.id,
            task_public_id=str(target["taskId"]),
        )

    diagnosis, micro_steps = generate_micro_steps(
        task_title=subject_label,
        task_status=target_status,
        planned_minutes=target_minutes,
        completion_criteria=target_criteria,
        goal_title=goal.title,
        goal_category=goal.category,
        reason=blocked_reason,
    )

    baseline_loads = _weekly_loads(tasks)
    working_loads = dict(baseline_loads)
    step_summaries: list[dict[str, Any]] = []

    for idx, step in enumerate(micro_steps, start=1):
        preferred = today + timedelta(days=idx - 1)
        safe_due = _find_capacity_safe_date(
            preferred=preferred,
            minutes=step.plannedMinutes,
            loads=working_loads,
            baseline_loads=baseline_loads,
            weekly_capacity=weekly_capacity,
        )
        due_iso = safe_due.isoformat() if safe_due is not None else None
        if safe_due is not None:
            week = _week_start(safe_due)
            working_loads[week] = working_loads.get(week, 0) + step.plannedMinutes
        commands.append(
            {
                "operation": "CREATE",
                "entityType": "TASK",
                "targetId": None,
                "localRef": f"wx-micro-{idx}",
                "after": {
                    "title": step.title[:200],
                    "stageRef": stage_ref,
                    "parentTaskRef": parent_ref,
                    "status": "TODO",
                    "dueDate": due_iso,
                    "priority": target_priority,
                    "plannedMinutes": step.plannedMinutes,
                    "completionCriteria": step.completionCriteria,
                },
                "reason": "微信防拖延微步拆解（5分钟零阻力起步）。",
            }
        )
        step_summaries.append(
            {
                "title": step.title,
                "plannedMinutes": step.plannedMinutes,
                "dueDate": due_iso or "弹性排期",
            }
        )

    minute_chain = "/".join(f"{s['plannedMinutes']}m" for s in step_summaries)
    status_label = "受阻任务" if target_status == "BLOCKED" else "目标任务"
    summary = (
        f"5 分钟微步拆解方案：已定位{status_label}「{_clip(subject_label, 28)}」，"
        f"拆出 {minute_chain} 三步轻松起步安排，已完成的任务会保持原样。"
    )
    return commands, summary, {
        "targetTitle": subject_label,
        "targetStatus": target_status,
        "diagnosis": diagnosis,
        "steps": step_summaries,
    }


def _fallback_safe_commands(
    goal: Goal,
    snapshot: dict[str, Any],
    *,
    label: str,
) -> list[dict[str, Any]]:
    """Guaranteed Q1-safe fallback command set (dueDate=None carries 0 weekly load)."""

    commands = _base_keep_commands(snapshot)
    stages = sorted(snapshot["stages"], key=lambda item: item["order"])
    if not stages:
        stage_ref = "wx-fallback-stage-1"
        commands.append(
            {
                "operation": "CREATE",
                "entityType": "STAGE",
                "targetId": None,
                "localRef": stage_ref,
                "after": {"title": "起步阶段", "order": 1},
                "reason": "自动补充起步阶段。",
            }
        )
    else:
        stage_ref = str(stages[-1]["stageId"])

    commands.append(
        {
            "operation": "CREATE",
            "entityType": "TASK",
            "targetId": None,
            "localRef": "wx-fallback-micro-1",
            "after": {
                "title": f"5分钟零阻力起步：{label[:60]}",
                "stageRef": stage_ref,
                "parentTaskRef": None,
                "status": "TODO",
                "dueDate": None,
                "priority": goal.priority or "中",
                "plannedMinutes": 5,
                "completionCriteria": "完成 5 分钟启动动作并记录进度。",
            },
            "reason": "容量安全兜底微步任务。",
        }
    )
    return commands


def _get_or_create_binding(session: Session, user: User) -> WechatBinding:
    binding = session.execute(
        select(WechatBinding).where(WechatBinding.user_id == user.id)
    ).scalar_one_or_none()
    if binding is not None:
        return binding

    cfg = load_ilink_config()
    mode = "ILINK" if cfg.configured else "SIMULATOR"
    binding = WechatBinding(
        user_id=user.id,
        mode=mode,
        status="BOUND" if mode == "SIMULATOR" else "UNBOUND",
        display_name=CLEAN_WECHAT_DISPLAY_NAME,
        recent_messages=[],
    )
    session.add(binding)
    session.flush()
    return binding


def _append_recent_messages(
    binding: WechatBinding,
    *,
    user_text: str,
    reply_text: str,
    proposal_id: str | None,
    now: datetime,
) -> None:
    existing = list(binding.recent_messages or [])
    ts = now.isoformat()
    existing.append(
        {
            "id": new_public_id(),
            "direction": "in",
            "text": user_text[:1000],
            "proposalId": None,
            "createdAt": ts,
        }
    )
    existing.append(
        {
            "id": new_public_id(),
            "direction": "out",
            "text": reply_text[:1500],
            "proposalId": proposal_id,
            "createdAt": ts,
        }
    )
    # Reassign a new list so SQLAlchemy marks JSONB column dirty
    binding.recent_messages = existing[-MAX_RECENT_MESSAGES:]
    binding.last_active_at = now
    if binding.mode == "SIMULATOR" and binding.status == "UNBOUND":
        binding.status = "BOUND"
    binding.display_name = sanitize_wechat_display_name(binding.display_name)


def _resolve_goal(
    session: Session,
    user: User,
    goal_public_id: str | None,
) -> Goal | None:
    if goal_public_id:
        goal = session.execute(
            select(Goal).where(
                Goal.public_id == goal_public_id,
                Goal.user_id == user.id,
            )
        ).scalar_one_or_none()
        if goal is None:
            raise ApiError(404, "RESOURCE_NOT_FOUND", "The goal does not exist.")
        return goal
    return session.execute(
        select(Goal)
        .where(Goal.user_id == user.id)
        .order_by(Goal.updated_at.desc(), Goal.id.desc())
        .limit(1)
    ).scalar_one_or_none()


def _resolve_goal_for_intent(
    session: Session,
    user: User,
    goal_public_id: str | None,
    *,
    intent: Literal["plan_adjust", "friction_break"],
    text: str,
) -> Goal | None:
    """Resolve explicit ``goalId`` (404 on foreign) or auto-pick best owned goal."""

    if goal_public_id:
        return _resolve_goal(session, user, goal_public_id)

    goals = list(
        session.execute(
            select(Goal)
            .where(Goal.user_id == user.id)
            .order_by(Goal.updated_at.desc(), Goal.id.desc())
        )
        .scalars()
        .all()
    )
    if not goals:
        return None

    goal_ids = [g.id for g in goals]
    incomplete_tasks = list(
        session.execute(
            select(Task)
            .where(Task.goal_id.in_(goal_ids), Task.status != "COMPLETED")
            .order_by(Task.id.asc())
        )
        .scalars()
        .all()
    )
    tasks_by_goal: dict[int, list[Task]] = {}
    for task in incomplete_tasks:
        tasks_by_goal.setdefault(task.goal_id, []).append(task)

    lowered = text.casefold()
    if intent == "friction_break":
        blocked_goals: list[tuple[int, int, int, Goal]] = []
        for idx, goal in enumerate(goals):
            blocked = [t for t in tasks_by_goal.get(goal.id, []) if t.status == "BLOCKED"]
            if not blocked:
                continue
            title_hit = (
                1
                if _matches_title(goal.title, lowered)
                or any(_matches_title(t.title, lowered) for t in blocked)
                else 0
            )
            max_mins = max(t.planned_minutes for t in blocked)
            blocked_goals.append((title_hit, max_mins, -idx, goal))
        if blocked_goals:
            blocked_goals.sort(key=lambda item: (item[0], item[1], item[2]), reverse=True)
            return blocked_goals[0][3]

    active_goals: list[tuple[int, int, int, Goal]] = []
    for idx, goal in enumerate(goals):
        g_tasks = tasks_by_goal.get(goal.id, [])
        if not g_tasks:
            continue
        title_hit = (
            1
            if _matches_title(goal.title, lowered)
            or any(_matches_title(t.title, lowered) for t in g_tasks)
            else 0
        )
        active_bonus = (
            1
            if any(t.status in ("BLOCKED", "IN_PROGRESS") or t.planned_minutes >= 90 for t in g_tasks)
            else 0
        )
        active_goals.append((title_hit, active_bonus, -idx, goal))
    if active_goals:
        active_goals.sort(key=lambda item: (item[0], item[1], item[2]), reverse=True)
        return active_goals[0][3]

    return goals[0]


def _build_status_briefing(
    session: Session,
    *,
    user: User,
    goal: Goal | None,
    explicit_goal_scope: bool,
    today: date,
) -> tuple[str, str | None]:
    """Read-only PostgreSQL query for open patrol alerts and today's/active tasks."""

    open_alerts = list(
        session.execute(
            select(PatrolAlert)
            .where(
                PatrolAlert.user_id == user.id,
                PatrolAlert.status == "OPEN",
            )
            .order_by(PatrolAlert.created_at.desc(), PatrolAlert.id.desc())
        )
        .scalars()
        .all()
    )

    def _alert_sort_key(alert: PatrolAlert) -> tuple[int, int, float, int]:
        sev_rank = _SEVERITY_RANK.get(alert.severity, 9)
        goal_rank = (
            0
            if (explicit_goal_scope and goal is not None and alert.goal_id == goal.id)
            else (1 if alert.goal_id is None else 2)
        )
        created_ts = alert.created_at.timestamp() if alert.created_at else 0.0
        return (sev_rank, goal_rank, -created_ts, -alert.id)

    open_alerts.sort(key=_alert_sort_key)

    task_query = (
        select(Task, Goal)
        .join(Goal, Goal.id == Task.goal_id)
        .where(Goal.user_id == user.id)
    )
    if explicit_goal_scope and goal is not None:
        task_query = task_query.where(Goal.id == goal.id)
    task_rows = list(session.execute(task_query.order_by(Task.id.asc())).all())

    pending_proposal_query = select(func.count(Proposal.id)).where(
        Proposal.user_id == user.id,
        Proposal.status == "PENDING_REVIEW",
    )
    if explicit_goal_scope and goal is not None:
        pending_proposal_query = pending_proposal_query.where(Proposal.goal_id == goal.id)
    pending_proposals = int(session.execute(pending_proposal_query).scalar_one() or 0)

    pending_telemetry = int(
        session.execute(
            select(func.count(PendingTelemetryRecord.id)).where(
                PendingTelemetryRecord.user_id == user.id,
                PendingTelemetryRecord.status == "PENDING",
            )
        ).scalar_one()
        or 0
    )

    source_version = f"sv-{goal.revision}" if goal is not None else None
    today_iso = today.isoformat()

    if not task_rows and goal is None and not open_alerts:
        return (
            f"今日简报（{today_iso}）：当前还没有活跃目标、待办任务或需要留意的提醒，"
            "可以先在 GoalRoute 工作台创建一个目标。",
            None,
        )

    total = len(task_rows)
    completed = sum(1 for task, _ in task_rows if task.status == "COMPLETED")
    blocked = sum(1 for task, _ in task_rows if task.status == "BLOCKED")
    in_progress = sum(1 for task, _ in task_rows if task.status == "IN_PROGRESS")
    incomplete_rows = [(task, g) for task, g in task_rows if task.status != "COMPLETED"]
    overdue_count = sum(
        1 for task, _ in incomplete_rows if task.due_date is not None and task.due_date < today
    )
    due_today_count = sum(
        1 for task, _ in incomplete_rows if task.due_date is not None and task.due_date == today
    )

    lines: list[str] = []
    if explicit_goal_scope and goal is not None:
        lines.append(
            f"今日提醒与待办简报（{today_iso}）· 目标「{_clip(goal.title, 24)}」："
            f"共 {total} 项任务，已完成 {completed}，进行中 {in_progress}，受阻 {blocked}，"
            f"今日到期 {due_today_count}，逾期 {overdue_count}。"
        )
    else:
        distinct_goal_ids = {g.id for _, g in task_rows}
        goal_count = len(distinct_goal_ids) or (1 if goal is not None else 0)
        lines.append(
            f"今日提醒与待办简报（{today_iso}）· 覆盖 {goal_count} 个目标："
            f"共 {total} 项任务，已完成 {completed}，进行中 {in_progress}，受阻 {blocked}，"
            f"今日到期 {due_today_count}，逾期 {overdue_count}。"
        )

    # Patrol alerts section
    if open_alerts:
        lines.append(f"【巡检提醒（{len(open_alerts)} 条待处理）】")
        for alert in open_alerts[:5]:
            sev_cn = _SEVERITY_LABELS.get(alert.severity, alert.severity)
            lines.append(f"• [{sev_cn}] {_clip(alert.title, 60)}")
        if len(open_alerts) > 5:
            lines.append(f"• 另有 {len(open_alerts) - 5} 条未处理巡检提醒。")
    else:
        lines.append("【巡检提醒】当前没有待处理提醒。")

    # Active & today tasks section
    def _task_priority_key(item: tuple[Task, Goal]) -> tuple[int, date, int]:
        task, _ = item
        if task.status == "BLOCKED":
            bucket = 0
        elif task.due_date is not None and task.due_date < today:
            bucket = 1
        elif task.due_date is not None and task.due_date == today:
            bucket = 2
        elif task.status == "IN_PROGRESS":
            bucket = 3
        elif task.due_date is not None and task.due_date <= today + timedelta(days=7):
            bucket = 4
        else:
            bucket = 5
        due_sort = task.due_date or date(9999, 12, 31)
        return (bucket, due_sort, -task.planned_minutes)

    incomplete_rows.sort(key=_task_priority_key)
    if incomplete_rows:
        lines.append(f"【今日与重点待办（共 {len(incomplete_rows)} 项未完成）】")
        show_goal_tag = (not explicit_goal_scope) and len({g.id for _, g in incomplete_rows}) > 1
        for task, task_goal in incomplete_rows[:6]:
            if task.status == "BLOCKED":
                tag = "受阻"
            elif task.due_date is not None and task.due_date < today:
                tag = f"逾期{(today - task.due_date).days}天"
            elif task.due_date is not None and task.due_date == today:
                tag = "今日到期"
            elif task.status == "IN_PROGRESS":
                tag = "进行中"
            else:
                tag = "待办"
            due_part = task.due_date.isoformat() if task.due_date else "弹性排期"
            goal_part = f"｜{_clip(task_goal.title, 14)}" if show_goal_tag else ""
            lines.append(
                f"• [{tag}] {_clip(task.title, 36)}（{due_part} · {task.planned_minutes}m{goal_part}）"
            )
        if len(incomplete_rows) > 6:
            lines.append(f"• 另有 {len(incomplete_rows) - 6} 项待办任务。")
    else:
        lines.append("【今日与重点待办】当前目标下所有任务均已完成。")

    # Optional pending confirmation queues
    queue_parts: list[str] = []
    if pending_proposals > 0:
        queue_parts.append(f"待确认调整方案 {pending_proposals} 份（回复「{CONFIRM_PHRASE}」生效）")
    if pending_telemetry > 0:
        queue_parts.append(f"待确认外部进度记录 {pending_telemetry} 条")
    if queue_parts:
        lines.append("【待确认队列】" + "；".join(queue_parts) + "。")

    return "\n".join(lines), source_version


def _create_staged_proposal(
    session: Session,
    *,
    user: User,
    goal: Goal,
    settings: Settings,
    executor_owner: str,
    intent: Literal["plan_adjust", "friction_break"],
    user_text: str,
    today: date,
) -> tuple[Proposal, str, dict[str, Any]]:
    """Create a real PlanningAttempt + PENDING_REVIEW Proposal (0 formal writes)."""

    now = datetime.now(UTC)
    snapshot = capture_source(session, goal)
    snapshot["capturedAt"] = now.isoformat()
    mode = "ADJUSTMENT" if (snapshot["stages"] or snapshot["tasks"]) else "INITIAL"

    if intent == "friction_break":
        raw_commands, summary, meta = _build_friction_break_commands(
            session,
            user=user,
            goal=goal,
            snapshot=snapshot,
            text=user_text,
            today=today,
        )
    else:
        raw_commands, summary, meta = _build_plan_adjust_commands(
            goal,
            snapshot,
            user_text,
            today=today,
        )

    commands = normalize_commands(raw_commands)
    if not has_effective_change(commands):
        fallback_raw = _fallback_safe_commands(goal, snapshot, label=goal.title)
        commands = normalize_commands(fallback_raw)
        summary = f"轻松起步方案：为「{_clip(goal.title, 32)}」准备了 5 分钟微步计划，等你确认后生效。"
        meta["fallback"] = True

    try:
        diffs = evaluate_commands(
            commands,
            snapshot,
            weekly_capacity=goal.weekly_available_minutes,
        )
    except ApiError:
        fallback_raw = _fallback_safe_commands(goal, snapshot, label=goal.title)
        commands = normalize_commands(fallback_raw)
        diffs = evaluate_commands(
            commands,
            snapshot,
            weekly_capacity=goal.weekly_available_minutes,
        )
        summary = f"轻松起步方案：为「{_clip(goal.title, 32)}」准备了 5 分钟微步计划，等你确认后生效。"
        meta["fallback"] = True

    client_request_id = str(uuid4())
    fp_payload = {
        "channel": "wechat_simulator",
        "clientRequestId": client_request_id,
        "intent": intent,
        "text": user_text[:200],
    }
    fingerprint = hashlib.sha256(
        json.dumps(fp_payload, sort_keys=True, ensure_ascii=False).encode("utf-8")
    ).hexdigest()

    attempt = PlanningAttempt(
        user_id=user.id,
        goal_id=goal.id,
        client_request_id=client_request_id,
        request_fingerprint=fingerprint,
        mode=mode,
        status="PENDING_REVIEW",
        source_version=goal.revision,
        started_at=now,
        deadline_at=now + timedelta(seconds=settings.planning_deadline_seconds),
        finished_at=now,
        executor_owner=executor_owner,
        executor_epoch=1,
        lease_expires_at=now + timedelta(seconds=settings.attempt_lease_seconds),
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
        summary=summary[:2000],
    )
    session.add(proposal)
    session.flush()
    return proposal, summary, meta


def _find_pending_proposal_for_confirm(
    session: Session,
    *,
    user: User,
    goal: Goal | None,
    explicit_goal_scope: bool,
    binding: WechatBinding,
    text: str,
) -> Proposal | None:
    explicit_id = _extract_explicit_proposal_id(text)
    if explicit_id:
        explicit = session.execute(
            select(Proposal).where(
                Proposal.public_id == explicit_id,
                Proposal.user_id == user.id,
                Proposal.status == "PENDING_REVIEW",
            )
        ).scalar_one_or_none()
        if explicit is not None:
            return explicit

    if explicit_goal_scope and goal is not None:
        by_goal = session.execute(
            select(Proposal)
            .where(
                Proposal.user_id == user.id,
                Proposal.goal_id == goal.id,
                Proposal.status == "PENDING_REVIEW",
            )
            .order_by(Proposal.created_at.desc(), Proposal.id.desc())
            .limit(1)
        ).scalar_one_or_none()
        if by_goal is not None:
            return by_goal

    # Prefer the most recent pending proposal surfaced in this user's WeChat thread
    for msg in reversed(binding.recent_messages or []):
        pid = msg.get("proposalId") if isinstance(msg, dict) else None
        if pid:
            stmt = select(Proposal).where(
                Proposal.public_id == str(pid),
                Proposal.user_id == user.id,
                Proposal.status == "PENDING_REVIEW",
            )
            if explicit_goal_scope and goal is not None:
                stmt = stmt.where(Proposal.goal_id == goal.id)
            found = session.execute(stmt).scalar_one_or_none()
            if found is not None:
                return found

    if goal is not None:
        by_recent_goal = session.execute(
            select(Proposal)
            .where(
                Proposal.user_id == user.id,
                Proposal.goal_id == goal.id,
                Proposal.status == "PENDING_REVIEW",
            )
            .order_by(Proposal.created_at.desc(), Proposal.id.desc())
            .limit(1)
        ).scalar_one_or_none()
        if by_recent_goal is not None:
            return by_recent_goal

    return session.execute(
        select(Proposal)
        .where(
            Proposal.user_id == user.id,
            Proposal.status == "PENDING_REVIEW",
        )
        .order_by(Proposal.created_at.desc(), Proposal.id.desc())
        .limit(1)
    ).scalar_one_or_none()


def _normalize_confirm_telemetry(
    confirm_body: dict[str, Any],
    *,
    fallback_version_before: str | None,
) -> dict[str, Any]:
    raw = confirm_body.get("telemetry")
    raw_dict = raw if isinstance(raw, dict) else {}
    version_before = (
        raw_dict.get("versionBefore")
        or confirm_body.get("sourceVersion")
        or fallback_version_before
    )
    version_after = raw_dict.get("versionAfter") or confirm_body.get("currentVersion")
    return {
        "idempotencyMs": max(0, int(raw_dict.get("idempotencyMs") or 0)),
        "lockAndCasMs": max(0, int(raw_dict.get("lockAndCasMs") or 0)),
        "auditMs": max(0, int(raw_dict.get("auditMs") or 0)),
        "readbackMs": max(0, int(raw_dict.get("readbackMs") or 0)),
        "versionBefore": str(version_before) if version_before is not None else None,
        "versionAfter": str(version_after) if version_after is not None else None,
        "replayed": bool(raw_dict.get("replayed", confirm_body.get("replayed", False))),
    }


def _format_staged_reply(
    *,
    intent: Literal["plan_adjust", "friction_break"],
    goal: Goal,
    proposal_public_id: str,
    summary: str,
    meta: dict[str, Any],
) -> str:
    del proposal_public_id
    if intent == "friction_break" and not meta.get("fallback") and meta.get("steps"):
        target_title = _clip(str(meta.get("targetTitle") or goal.title), 32)
        target_tag = "受阻任务" if meta.get("targetStatus") == "BLOCKED" else "任务"
        step_lines = [
            f"{idx}. [{s['plannedMinutes']}m{' · 轻松起步' if idx == 1 else ''}] "
            f"{_clip(str(s['title']), 56)}"
            for idx, s in enumerate(meta["steps"], start=1)
        ]
        return (
            f"已定位{target_tag}「{target_title}」（目标「{_clip(goal.title, 20)}」），"
            "为你起草了 5 分钟微步拆解方案（确认前不会改动你现有的计划）：\n"
            + "\n".join(step_lines)
            + f"\n已完成的任务会保持原样。回复「{CONFIRM_PHRASE}」即可同步更新计划。"
        )

    if intent == "plan_adjust" and not meta.get("fallback") and meta.get("affected"):
        studied = meta.get("studiedMinutes")
        shift_days = meta.get("shiftDays", 2)
        studied_note = f"今日实学 {studied} 分钟，" if studied is not None else ""
        affected_lines = [
            f"• 「{_clip(item['title'], 32)}」：{item['oldDue']} → {item['newDue']}"
            for item in meta["affected"]
        ]
        return (
            f"已识别{studied_note}顺延 +{shift_days} 天，为目标「{_clip(goal.title, 22)}」"
            "起草了排期调整方案（确认前不会改动你现有的计划）：\n"
            + "\n".join(affected_lines)
            + f"\n已完成的任务会保持原样。回复「{CONFIRM_PHRASE}」即可同步更新计划。"
        )

    return (
        f"已为你起草调整方案（确认前不会改动你现有的计划）：{summary}"
        f" 回复「{CONFIRM_PHRASE}」或「确认」即可同步更新计划。"
    )


def simulate_wechat_message(
    *,
    session_factory: Any,
    settings: Settings,
    executor_owner: str,
    user: User,
    text: str,
    goal_public_id: str | None = None,
) -> SimulateOutcome:
    """Process one simulated WeChat message through the real approval/confirm loop."""

    intent = classify_intent(text)
    now = datetime.now(UTC)
    today = _user_today(user)
    explicit_goal_scope = bool(goal_public_id)

    # Instantiate ApprovalGate with hardened policy (allow_l1_auto_write=False)
    policy = ApprovalPolicy(channel="wechat_simulator", supports_card=True)
    gate = ApprovalGate(policy=policy)
    session_key = f"wechat:{user.public_id}"

    # 1) status_query: read-only PostgreSQL query of PatrolAlert + active/today tasks
    if intent == "status_query":
        with session_scope(session_factory) as session:
            goal = _resolve_goal(session, user, goal_public_id)
            binding = _get_or_create_binding(session, user)
            reply, source_version = _build_status_briefing(
                session,
                user=user,
                goal=goal,
                explicit_goal_scope=explicit_goal_scope,
                today=today,
            )
            _append_recent_messages(
                binding,
                user_text=text,
                reply_text=reply,
                proposal_id=None,
                now=now,
            )
            session.commit()
        return SimulateOutcome(
            replyText=reply,
            intent="status_query",
            proposalId=None,
            actionCard=None,
            confirmed=False,
            sourceVersion=source_version,
            confirmTelemetry=None,
        )

    # 2) confirm_proposal: locate pending proposal and invoke real run_confirmation
    if intent == "confirm_proposal":
        proposal_public_id: str | None = None
        proposal_source_version: str | None = None
        confirm_payload: ConfirmRequest | None = None
        idempotency_key: str | None = None

        with session_scope(session_factory) as session:
            goal = _resolve_goal(session, user, goal_public_id)
            binding = _get_or_create_binding(session, user)
            proposal = _find_pending_proposal_for_confirm(
                session,
                user=user,
                goal=goal,
                explicit_goal_scope=explicit_goal_scope,
                binding=binding,
                text=text,
            )
            if proposal is None:
                reply = "当前没有待确认的调整提案。你可以先描述要顺延的计划或要拆解的受阻任务。"
                _append_recent_messages(
                    binding,
                    user_text=text,
                    reply_text=reply,
                    proposal_id=None,
                    now=now,
                )
                session.commit()
                return SimulateOutcome(
                    replyText=reply,
                    intent="confirm_proposal",
                    proposalId=None,
                    actionCard=None,
                    confirmed=False,
                    sourceVersion=f"sv-{goal.revision}" if goal is not None else None,
                    confirmTelemetry=None,
                )

            # Verify approval gate utterance semantics before confirming
            utterance = parse_confirmation_utterance(text)
            record, _ = gate.register(
                session_key=session_key,
                action={"type": "plan_review", "proposalId": proposal.public_id},
                originator_open_id=user.public_id,
            )
            if utterance is not None:
                gate.decide(record, utterance, operator_open_id=user.public_id)

            proposal_public_id = proposal.public_id
            proposal_source_version = f"sv-{proposal.source_version}"
            confirm_payload = ConfirmRequest(
                proposalRevision=proposal.proposal_revision,
                sourceVersion=proposal_source_version,
                summary=proposal.summary,
                commands=[
                    ChangeCommandInput.model_validate(cmd)
                    for cmd in proposal.commands
                ],
            )
            idempotency_key = str(
                uuid5(
                    NAMESPACE_URL,
                    f"goalroute:wechat:confirm:{user.id}:{proposal.public_id}:rev-{proposal.proposal_revision}",
                )
            )
            session.commit()

        # Execute real Confirm Apply outside any held DB transaction
        assert proposal_public_id is not None
        assert confirm_payload is not None
        assert idempotency_key is not None
        confirmed = False
        final_source_version: str | None = None
        confirm_telemetry: dict[str, Any] | None = None
        try:
            _status_code, confirm_body = run_confirmation(
                factory=session_factory,
                settings=settings,
                user=user,
                proposal_public_id=proposal_public_id,
                payload=confirm_payload,
                key=idempotency_key,
            )
            status_val = str(confirm_body.get("status") or "")
            if status_val in ("APPLIED", "RESULT_PENDING_CHECK"):
                confirmed = True
                confirm_telemetry = _normalize_confirm_telemetry(
                    confirm_body,
                    fallback_version_before=proposal_source_version,
                )
                version_before = confirm_telemetry["versionBefore"]
                version_after = confirm_telemetry["versionAfter"]
                final_source_version = version_after or version_before
                applied_count = len(confirm_body.get("appliedEntities") or [])
                total_ms = (
                    confirm_telemetry["idempotencyMs"]
                    + confirm_telemetry["lockAndCasMs"]
                    + confirm_telemetry["auditMs"]
                    + confirm_telemetry["readbackMs"]
                )
                replay_tag = "（该方案此前已确认生效）" if confirm_telemetry["replayed"] else ""
                reply = (
                    f"已同步更新计划{replay_tag}，本次更新 {applied_count} 项安排，"
                    f"共耗时 {total_ms}ms（校验 {confirm_telemetry['idempotencyMs']}ms / "
                    f"落库 {confirm_telemetry['lockAndCasMs']}ms / "
                    f"记录 {confirm_telemetry['auditMs']}ms / "
                    f"确认 {confirm_telemetry['readbackMs']}ms）。\n"
                    "目标与任务列表已自动刷新。"
                )
            else:
                saved_err = confirm_body.get("savedError") or {}
                reason = saved_err.get("message") or "确认未能生效，请稍后重试。"
                reply = f"该调整方案暂时未能生效：{reason}"
        except ApiError as exc:
            if exc.status_code == 404:
                raise
            reply = f"该调整方案暂无法直接应用：{exc.message}"

        with session_scope(session_factory) as session:
            binding = _get_or_create_binding(session, user)
            _append_recent_messages(
                binding,
                user_text=text,
                reply_text=reply,
                proposal_id=proposal_public_id,
                now=datetime.now(UTC),
            )
            session.commit()

        return SimulateOutcome(
            replyText=reply,
            intent="confirm_proposal",
            proposalId=proposal_public_id,
            actionCard=None,
            confirmed=confirmed,
            sourceVersion=final_source_version,
            confirmTelemetry=confirm_telemetry,
        )

    # 3) plan_adjust / friction_break: gate check + create real PENDING_REVIEW Proposal
    with session_scope(session_factory) as session:
        goal = _resolve_goal_for_intent(
            session,
            user,
            goal_public_id,
            intent=intent,
            text=text,
        )
        binding = _get_or_create_binding(session, user)
        if goal is None:
            reply = "当前没有可调整的目标，请先创建一个目标后再发送调整或微步拆解指令。"
            _append_recent_messages(
                binding,
                user_text=text,
                reply_text=reply,
                proposal_id=None,
                now=now,
            )
            session.commit()
            return SimulateOutcome(
                replyText=reply,
                intent=intent,
                proposalId=None,
                actionCard=None,
                confirmed=False,
                sourceVersion=None,
                confirmTelemetry=None,
            )

        # Enforce approval tier policy: plan_review is always L3 -> requires Proposal review
        outcome = gate.submit(
            session_key=session_key,
            action={
                "type": "plan_review",
                "goalId": goal.public_id,
                "intent": intent,
            },
            originator_open_id=user.public_id,
        )
        assert outcome.kind in ("proposal", "card", "blocked")

        proposal, summary, meta = _create_staged_proposal(
            session,
            user=user,
            goal=goal,
            settings=settings,
            executor_owner=executor_owner,
            intent=intent,
            user_text=text,
            today=today,
        )
        card_title = (
            "5 分钟微步拆解方案（待确认）"
            if intent == "friction_break"
            else "目标排期调整方案（待确认）"
        )
        prompt = build_approval_prompt(
            pending_id=proposal.public_id,
            title=card_title,
            body=summary,
        )
        reply = _format_staged_reply(
            intent=intent,
            goal=goal,
            proposal_public_id=proposal.public_id,
            summary=summary,
            meta=meta,
        )
        _append_recent_messages(
            binding,
            user_text=text,
            reply_text=reply,
            proposal_id=proposal.public_id,
            now=now,
        )
        proposal_pid = proposal.public_id
        goal_source_version = f"sv-{goal.revision}"
        session.commit()

    return SimulateOutcome(
        replyText=reply,
        intent=intent,
        proposalId=proposal_pid,
        actionCard=ActionCardResult(
            title=prompt.title,
            summary=prompt.body,
            confirmPhrase=CONFIRM_PHRASE,
        ),
        confirmed=False,
        sourceVersion=goal_source_version,
        confirmTelemetry=None,
    )


def get_wechat_status_snapshot(
    *,
    session_factory: Any,
    user: User,
) -> dict[str, Any]:
    """Read the user's WeChat channel status with graceful degradation to SIMULATOR."""

    ilink_adapter = WeChatILinkAdapter()
    with session_scope(session_factory) as session:
        binding = session.execute(
            select(WechatBinding).where(WechatBinding.user_id == user.id)
        ).scalar_one_or_none()
        if binding is None:
            return {
                "mode": "ILINK" if ilink_adapter.is_configured else "SIMULATOR",
                "status": "UNBOUND",
                "displayName": CLEAN_WECHAT_DISPLAY_NAME,
                "qrUrl": None,
                "lastActiveAt": None,
                "recentMessages": [],
            }

        effective_mode = binding.mode
        if effective_mode == "ILINK" and not ilink_adapter.is_configured:
            effective_mode = "SIMULATOR"

        qr_url = binding.qr_payload if binding.status == "WAITING_SCAN" else None
        raw_messages = binding.recent_messages or []
        messages = [
            {
                "id": str(item.get("id") or ""),
                "direction": (
                    item.get("direction")
                    if item.get("direction") in ("in", "out")
                    else "out"
                ),
                "text": str(item.get("text") or ""),
                "proposalId": item.get("proposalId"),
                "createdAt": str(item.get("createdAt") or ""),
            }
            for item in raw_messages
            if isinstance(item, dict)
        ]
        return {
            "mode": effective_mode,
            "status": binding.status,
            "displayName": sanitize_wechat_display_name(binding.display_name),
            "qrUrl": qr_url,
            "lastActiveAt": binding.last_active_at,
            "recentMessages": messages,
        }


def _heartbeat_greeting(local_hour: int) -> str:
    if 5 <= local_hour <= 11:
        return "早安"
    if 12 <= local_hour <= 13:
        return "午安"
    if 14 <= local_hour <= 17:
        return "下午好"
    if 18 <= local_hour <= 22:
        return "晚上好"
    return "夜深了，辛苦啦"


def _alert_matches_goal(alert_item: dict[str, Any], goal_public_id: str) -> bool:
    alert_goal_id = alert_item.get("goalId")
    if alert_goal_id is not None:
        return str(alert_goal_id) == goal_public_id
    action = alert_item.get("suggestedAction")
    payload = action.get("payload") if isinstance(action, dict) else None
    by_goal = payload.get("byGoal") if isinstance(payload, dict) else None
    if isinstance(by_goal, dict) and by_goal:
        return goal_public_id in by_goal
    return True


def _alert_created_ts(alert_item: dict[str, Any]) -> float:
    raw = alert_item.get("createdAt")
    if isinstance(raw, datetime):
        return raw.timestamp()
    if isinstance(raw, str) and raw:
        try:
            return datetime.fromisoformat(raw.replace("Z", "+00:00")).timestamp()
        except ValueError:
            return 0.0
    return 0.0


def _compose_heartbeat_brief(
    *,
    local_now: datetime,
    today: date,
    scoped_goal_title: str | None,
    scoped_goal_public_id: str | None,
    alerts: list[dict[str, Any]],
    profile: dict[str, Any],
    task_rows: list[tuple[Task, Goal]],
) -> str:
    """Compose a warm, grounded Chinese proactive patrol briefing for WeChat."""

    greeting = _heartbeat_greeting(local_now.hour)
    today_iso = today.isoformat()
    tomorrow = today + timedelta(days=1)
    week_horizon = today + timedelta(days=7)

    scope_prefix = (
        f"针对目标「{_clip(scoped_goal_title, 24)}」"
        if scoped_goal_title is not None
        else ""
    )

    lines: list[str] = []
    if alerts:
        lines.append(
            f"{greeting}，刚刚{scope_prefix}帮你完成了一次主动巡检（{today_iso}），"
            f"发现 {len(alerts)} 条需要留意的提醒："
        )
        for alert in alerts[:3]:
            sev = str(alert.get("severity") or "info")
            sev_cn = _SEVERITY_LABELS.get(sev, sev)
            title = _clip(str(alert.get("title") or "巡检提醒"), 52)
            summary = _clip(str(alert.get("summary") or "").strip(), 72)
            if summary:
                lines.append(f"• [{sev_cn}] {title} — {summary}")
            else:
                lines.append(f"• [{sev_cn}] {title}")
        if len(alerts) > 3:
            lines.append(f"• 另有 {len(alerts) - 3} 条巡检提醒可在工作台「个人助手」查看。")
    else:
        lines.append(
            f"{greeting}，刚刚{scope_prefix}帮你完成了一次主动巡检（{today_iso}），"
            "目前没有风险提醒，整体节奏很稳。"
        )

    # Grounded task rhythm summary
    incomplete_rows = [(t, g) for t, g in task_rows if t.status != "COMPLETED"]
    completed_count = len(task_rows) - len(incomplete_rows)
    blocked_rows = [(t, g) for t, g in incomplete_rows if t.status == "BLOCKED"]
    overdue_rows = [
        (t, g) for t, g in incomplete_rows if t.due_date is not None and t.due_date < today
    ]
    due_today_rows = [
        (t, g) for t, g in incomplete_rows if t.due_date is not None and t.due_date == today
    ]
    due_tomorrow_rows = [
        (t, g) for t, g in incomplete_rows if t.due_date is not None and t.due_date == tomorrow
    ]
    in_progress_rows = [(t, g) for t, g in incomplete_rows if t.status == "IN_PROGRESS"]

    if incomplete_rows:
        summary_bits: list[str] = []
        if blocked_rows:
            summary_bits.append(f"受阻 {len(blocked_rows)} 项")
        if overdue_rows:
            summary_bits.append(f"逾期 {len(overdue_rows)} 项")
        if due_today_rows:
            summary_bits.append(f"今日到期 {len(due_today_rows)} 项")
        if due_tomorrow_rows:
            summary_bits.append(f"明日到期 {len(due_tomorrow_rows)} 项")
        if not summary_bits and in_progress_rows:
            summary_bits.append(f"进行中 {len(in_progress_rows)} 项")

        detail_suffix = f"（{'、'.join(summary_bits)}）" if summary_bits else ""
        lines.append(f"近期任务节奏：当前有 {len(incomplete_rows)} 项未完成任务{detail_suffix}：")

        def _focus_sort_key(item: tuple[Task, Goal]) -> tuple[int, date, int]:
            task, _ = item
            if task.status == "BLOCKED":
                bucket = 0
            elif task.due_date is not None and task.due_date < today:
                bucket = 1
            elif task.due_date is not None and task.due_date == today:
                bucket = 2
            elif task.due_date is not None and task.due_date == tomorrow:
                bucket = 3
            elif task.status == "IN_PROGRESS":
                bucket = 4
            elif task.due_date is not None and task.due_date <= week_horizon:
                bucket = 5
            else:
                bucket = 6
            return (bucket, task.due_date or date(9999, 12, 31), -task.planned_minutes)

        ranked_tasks = sorted(incomplete_rows, key=_focus_sort_key)
        multi_goal = (scoped_goal_public_id is None) and len({g.id for _, g in incomplete_rows}) > 1
        for task, task_goal in ranked_tasks[:3]:
            if task.status == "BLOCKED":
                tag = "受阻"
            elif task.due_date is not None and task.due_date < today:
                tag = f"逾期{(today - task.due_date).days}天"
            elif task.due_date is not None and task.due_date == today:
                tag = "今日到期"
            elif task.due_date is not None and task.due_date == tomorrow:
                tag = "明日到期"
            elif task.status == "IN_PROGRESS":
                tag = "进行中"
            else:
                tag = "即将推进"
            due_part = task.due_date.isoformat() if task.due_date else "弹性排期"
            goal_part = f"｜{_clip(task_goal.title, 14)}" if multi_goal else ""
            lines.append(
                f"• [{tag}] {_clip(task.title, 34)}（{due_part} · {task.planned_minutes}m{goal_part}）"
            )
    elif completed_count > 0:
        lines.append(f"近期任务节奏：当前 {completed_count} 项任务已全部完成，继续保持这份手感。")
    else:
        lines.append("近期任务节奏：目前还没有进行中的任务，随时可以在工作台新建目标并排期。")

    # Cognitive twin insights
    sample_count = int(profile.get("sampleCount") or 0)
    optimism_ratio = float(profile.get("optimismRatio") or 1.0)
    deferral_rate = float(profile.get("deferralRateOver90m") or 0.0)
    golden_windows = [str(w) for w in (profile.get("goldenWindows") or []) if w]
    raw_friction = [
        item
        for item in (profile.get("frictionCandidates") or [])
        if isinstance(item, dict)
        and (
            scoped_goal_public_id is None
            or str(item.get("goalId") or "") == scoped_goal_public_id
        )
    ]

    insight_parts: list[str] = []
    if sample_count > 0:
        if optimism_ratio >= 1.15:
            insight_parts.append(
                f"你的估时偏差系数约 {optimism_ratio:.2f}x（实耗常略高于预估），建议给重点任务多留缓冲"
            )
        elif optimism_ratio <= 0.85:
            insight_parts.append(
                f"你的估时偏差系数约 {optimism_ratio:.2f}x，执行效率高于预期，状态很棒"
            )
        else:
            insight_parts.append(f"你的估时偏差系数约 {optimism_ratio:.2f}x，时间把握很稳")
    else:
        insight_parts.append(
            f"当前估时样本尚在积累（基线系数 {optimism_ratio:.2f}x），多记录实耗时我会帮你校准得更准"
        )

    if golden_windows:
        insight_parts.append(
            f"黄金专注时段在 {' / '.join(golden_windows[:2])}，最适合攻坚高脑力任务"
        )

    if raw_friction:
        top_friction = raw_friction[0]
        f_title = _clip(str(top_friction.get("title") or "高阻力任务"), 22)
        f_mins = int(top_friction.get("plannedMinutes") or 0)
        f_reason = _clip(str(top_friction.get("reason") or "启动阻力偏高"), 36)
        insight_parts.append(f"高阻力提示：「{f_title}」（{f_mins}m，{f_reason}）")
    elif deferral_rate >= 0.4:
        insight_parts.append(
            f"超过 90m 的大任务顺延率约 {int(round(deferral_rate * 100))}%，拆小一步更容易进入状态"
        )

    if insight_parts:
        lines.append("节奏洞察：" + "；".join(insight_parts) + "。")

    # Actionable WeChat simulator reply suggestions
    alert_codes = {str(a.get("ruleCode") or "") for a in alerts}
    has_friction_signal = bool(
        blocked_rows
        or raw_friction
        or ("BLOCKED_CASCADE" in alert_codes)
        or ("CHRONIC_DEFERRAL" in alert_codes)
    )
    has_schedule_signal = bool(
        overdue_rows
        or due_tomorrow_rows
        or ("DEADLINE_RISK" in alert_codes)
        or ("CROSS_GOAL_OVERLOAD" in alert_codes)
    )

    if has_friction_signal:
        lines.append(
            "下一步可直接回复：「帮我把受阻任务拆成5分钟微步」或「今天只学了30分钟，把后面两天顺延」"
            "（调整都会先起草待确认方案，等你回复「确认执行」后才会生效）。"
        )
    elif has_schedule_signal:
        lines.append(
            "下一步可直接回复：「今天只学了30分钟，把后面两天顺延」或「帮我把受阻任务拆成5分钟微步」"
            "（调整都会先起草待确认方案，等你回复「确认执行」后才会生效）。"
        )
    else:
        lines.append(
            "随时可以在这里回复「看看今天的告警和待办」、「今天只学了30分钟，把后面两天顺延」"
            "或「帮我把受阻任务拆成5分钟微步」，我会先为你拟好待确认方案。"
        )

    return _clip("\n".join(lines), 1480)


def dispatch_heartbeat_to_wechat(
    session: Session,
    user: User,
    *,
    force_tick: bool = True,
    goal_public_id: str | None = None,
) -> HeartbeatDispatchOutcome:
    """Run proactive patrol + cognitive profiling and push a briefing to WeChat Simulator.

    Hard invariants:
    - Strictly scoped to ``user.id`` (cross-user or missing ``goal_public_id`` raises 404).
    - NEVER mutates ``goals``, ``stages``, ``tasks``, ``execution_logs``, or ``goals.revision``.
    - Flushes ``WechatBinding`` changes on ``session`` so the caller's ``session_scope`` commits.
    """

    scoped_goal_id: int | None = None
    scoped_goal_public_id: str | None = None
    scoped_goal_title: str | None = None
    if goal_public_id:
        scoped_goal = session.execute(
            select(Goal).where(
                Goal.public_id == goal_public_id,
                Goal.user_id == user.id,
            )
        ).scalar_one_or_none()
        if scoped_goal is None:
            raise ApiError(404, "RESOURCE_NOT_FOUND", "The goal does not exist.")
        scoped_goal_id = scoped_goal.id
        scoped_goal_public_id = scoped_goal.public_id
        scoped_goal_title = scoped_goal.title

    now = datetime.now(UTC)
    zone = resolve_user_zone(user.timezone)
    local_now = now.astimezone(zone)
    today = local_now.date()

    # 1. Real proactive patrol scan (strictly scoped to user.id)
    patrol_result = run_patrol(
        session,
        user,
        tick=force_tick,
        force=force_tick,
        now=now,
    )
    raw_alerts: list[dict[str, Any]] = [
        item for item in (patrol_result.get("items") or []) if isinstance(item, dict)
    ]
    if scoped_goal_public_id is not None:
        alerts = [
            item for item in raw_alerts if _alert_matches_goal(item, scoped_goal_public_id)
        ]
    else:
        alerts = raw_alerts

    alerts.sort(
        key=lambda item: (
            _SEVERITY_RANK.get(str(item.get("severity") or ""), 9),
            -_alert_created_ts(item),
        )
    )

    # 2. Real cognitive twin profile (read-only, strictly scoped to user.id)
    profile = build_cognitive_profile(
        session,
        user.id,
        user_timezone=user.timezone,
        now=now,
    )

    # 3. Grounded read-only task query (scoped to user.id and optional goal)
    task_stmt = (
        select(Task, Goal)
        .join(Goal, Goal.id == Task.goal_id)
        .where(Goal.user_id == user.id)
        .order_by(Task.id.asc())
    )
    if scoped_goal_id is not None:
        task_stmt = task_stmt.where(Goal.id == scoped_goal_id)
    task_rows = [(row[0], row[1]) for row in session.execute(task_stmt).all()]

    # 4. Compose warm, grounded Chinese briefing
    brief = _compose_heartbeat_brief(
        local_now=local_now,
        today=today,
        scoped_goal_title=scoped_goal_title,
        scoped_goal_public_id=scoped_goal_public_id,
        alerts=alerts,
        profile=profile,
        task_rows=task_rows,
    )

    # 5. Load or create WechatBinding without downgrading an existing binding
    binding = session.execute(
        select(WechatBinding).where(WechatBinding.user_id == user.id)
    ).scalar_one_or_none()
    if binding is None:
        binding = WechatBinding(
            user_id=user.id,
            mode="SIMULATOR",
            status="BOUND",
            display_name=CLEAN_WECHAT_DISPLAY_NAME,
            recent_messages=[],
            last_active_at=now,
        )
        session.add(binding)
        session.flush()
    else:
        if binding.mode == "SIMULATOR" and binding.status == "UNBOUND":
            binding.status = "BOUND"
        binding.display_name = sanitize_wechat_display_name(binding.display_name)

    wechat_message = HeartbeatWechatMessage(
        id=new_public_id(),
        direction="out",
        text=brief,
        proposalId=None,
        createdAt=now.isoformat(),
    )
    existing = list(binding.recent_messages or [])
    existing.append(wechat_message.model_dump())
    binding.recent_messages = existing[-MAX_RECENT_MESSAGES:]
    flag_modified(binding, "recent_messages")
    binding.last_active_at = now
    binding.updated_at = now
    session.flush()

    return HeartbeatDispatchOutcome(
        dispatched=True,
        alertCount=len(alerts),
        wechatMessage=wechat_message,
        brief=brief,
    )


__all__ = [
    "CLEAN_WECHAT_DISPLAY_NAME",
    "CONFIRM_PHRASE",
    "ActionCardResult",
    "HeartbeatDispatchOutcome",
    "HeartbeatWechatMessage",
    "SimulateOutcome",
    "WechatIntent",
    "classify_intent",
    "dispatch_heartbeat_to_wechat",
    "get_wechat_status_snapshot",
    "parse_confirmation_utterance",
    "sanitize_wechat_display_name",
    "simulate_wechat_message",
]
