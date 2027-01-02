"""WeChat Simulator service wired into GoalRoute's real Proposal + Confirm pipeline.

Simulated messages pass through:
1. Intent classification (``plan_adjust`` | ``confirm_proposal`` | ``friction_break`` | ``status_query``)
   and approval phrase/policy checks via ``app.services.channels.approval``
   (``phrases.py``, ``gate.py``, ``tiers.py``, ``cards.py``).
2. Real ``PlanningAttempt`` + ``Proposal(status='PENDING_REVIEW')`` creation
   validated by ``evaluate_commands`` (respecting ``COMPLETED -> KEEP`` and
   weekly capacity Q1, NEVER mutating ``goals``/``stages``/``tasks`` prior to
   confirmation).
3. Real ``run_confirmation`` (read-only import from ``app.services.confirm``)
   with deterministic UUIDv5 idempotency key when the user replies with a
   confirmation phrase.
"""

from __future__ import annotations

import hashlib
import json
import re
from datetime import UTC, date, datetime, timedelta
from typing import Any, Literal
from uuid import NAMESPACE_URL, uuid4, uuid5

from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.core.db import session_scope
from app.core.errors import ApiError
from app.core.timezone import USER_TIMEZONE
from app.models.base import new_public_id
from app.models.channels_telemetry import WechatBinding
from app.models.entities import Goal, PlanningAttempt, Proposal, User
from app.schemas.proposals import ChangeCommandInput, ConfirmRequest
from app.services.channels.adapters.wechat_ilink import (
    DEFAULT_SIMULATOR_DISPLAY_NAME,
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
from app.services.confirm import run_confirmation
from app.services.planning import (
    capture_source,
    design_plan,
    evaluate_commands,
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

_FRICTION_KEYWORDS = (
    "拆",
    "拆分",
    "细化",
    "微步",
    "5分钟",
    "五分钟",
    "起步",
    "卡住",
    "受阻",
    "拖延",
    "跑不通",
    "学不动",
    "friction",
    "micro",
    "break",
)
_ADJUST_KEYWORDS = (
    "顺延",
    "延期",
    "推迟",
    "延后",
    "调整",
    "重排",
    "改期",
    "安排",
    "规划",
    "计划",
    "只学了",
    "减负",
    "加班",
    "reschedule",
    "adjust",
    "plan",
)
_STATUS_KEYWORDS = (
    "进度",
    "状态",
    "怎么样",
    "还有多少",
    "总结",
    "汇报",
    "概览",
    "查看",
    "今日任务",
    "今天任务",
    "status",
    "progress",
    "summary",
    "overview",
)

_PROPOSAL_ID_RE = re.compile(r"#([0-9A-Za-z_-]{8,32})")
_DAYS_DIGIT_RE = re.compile(r"(\d+)\s*天")
_CHINESE_NUM_MAP = {"一": 1, "两": 2, "二": 2, "三": 3, "四": 4, "五": 5, "七": 7}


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


def _normalize_text(text: str) -> str:
    collapsed = " ".join(text.strip().split())
    return collapsed.strip(_EDGE_CHARS).strip().casefold()


def parse_confirmation_utterance(text: str) -> ApprovalUtterance | None:
    """Match confirmation phrases using ``phrases.py`` plus WeChat confirm phrases."""

    utterance = match_approval_utterance(text)
    if utterance is not None:
        return utterance
    norm = _normalize_text(text)
    if norm in _WECHAT_CONFIRM_EXACT:
        return ApprovalUtterance(kind="once")
    for prefix in _WECHAT_CONFIRM_PREFIXES:
        if norm.startswith(prefix):
            return ApprovalUtterance(kind="once")
    return None


def classify_intent(text: str) -> WechatIntent:
    """Classify a WeChat user utterance into one of the four contract intents."""

    utterance = parse_confirmation_utterance(text)
    if utterance is not None and utterance.kind in ("once", "tool", "all"):
        return "confirm_proposal"

    lowered = text.strip().casefold()
    if any(keyword in lowered for keyword in _FRICTION_KEYWORDS):
        return "friction_break"
    has_adjust = any(keyword in lowered for keyword in _ADJUST_KEYWORDS)
    has_status = any(keyword in lowered for keyword in _STATUS_KEYWORDS)
    if has_status and not has_adjust:
        return "status_query"
    return "plan_adjust"


def _extract_shift_days(text: str) -> int:
    digit_match = _DAYS_DIGIT_RE.search(text)
    if digit_match:
        return max(1, min(14, int(digit_match.group(1))))
    for ch, num in _CHINESE_NUM_MAP.items():
        if f"{ch}天" in text:
            return num
    return 2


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

    # Exact substring hit on task title keywords (>= 2 chars)
    for task in incomplete:
        title = str(task.get("title") or "")
        tokens = [tok for tok in re.split(r"[\s,，。、：:；;]+", title) if len(tok) >= 2]
        if any(tok.casefold() in lowered for tok in tokens) or (
            len(title) >= 2 and title.casefold() in lowered
        ):
            return task

    if prefer_blocked:
        blocked = [t for t in incomplete if t.get("status") == "BLOCKED"]
        if blocked:
            return max(blocked, key=lambda t: int(t.get("plannedMinutes") or 0))
        return max(incomplete, key=lambda t: int(t.get("plannedMinutes") or 0))

    # For adjustment, pick the earliest dated incomplete task (or first incomplete)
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
                "reason": "保留既有任务（已完成任务严格锁定 KEEP）。",
            }
        )
    return commands


def _build_plan_adjust_commands(
    goal: Goal,
    snapshot: dict[str, Any],
    text: str,
) -> tuple[list[dict[str, Any]], str]:
    """Build capacity-safe, invariant-compliant commands for ``plan_adjust``."""

    today = datetime.now(USER_TIMEZONE).date()
    shift_days = _extract_shift_days(text)
    weekly_capacity = goal.weekly_available_minutes
    tasks: list[dict[str, Any]] = list(snapshot["tasks"])
    incomplete = [t for t in tasks if t.get("status") != "COMPLETED"]

    if not incomplete:
        raw = design_plan(goal, snapshot)
        return raw, f"目标下暂无未完成任务，已为你起草 {len([c for c in raw if c['operation'] == 'CREATE'])} 项新推进任务。"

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

    # Select up to 2 incomplete tasks to reschedule smoothly
    sorted_incomplete = sorted(
        incomplete,
        key=lambda t: (t.get("dueDate") is None, str(t.get("dueDate") or "9999-12-31")),
    )
    selected_ids = {t["taskId"] for t in sorted_incomplete[:2]}
    updated_titles: list[str] = []

    for task in tasks:
        if task.get("status") == "COMPLETED" or task["taskId"] not in selected_ids:
            commands.append(
                {
                    "operation": "KEEP",
                    "entityType": "TASK",
                    "targetId": task["taskId"],
                    "localRef": None,
                    "after": None,
                    "reason": "保持当前任务不变。",
                }
            )
            continue

        minutes = int(task.get("plannedMinutes") or 0)
        old_due_str = task.get("dueDate")
        old_due = date.fromisoformat(old_due_str) if old_due_str else today
        preferred_due = max(old_due, today) + timedelta(days=shift_days)

        # Free old week's minutes before testing placement
        if old_due_str:
            old_week = _week_start(old_due)
            working_loads[old_week] = max(0, working_loads.get(old_week, 0) - minutes)

        safe_due = _find_capacity_safe_date(
            preferred=preferred_due,
            minutes=minutes,
            loads=working_loads,
            baseline_loads=baseline_loads,
            weekly_capacity=weekly_capacity,
        )

        new_due_iso: str | None = safe_due.isoformat() if safe_due is not None else None
        new_minutes = minutes
        if new_due_iso == old_due_str:
            # Ensure UPDATE actually mutates at least one field
            if weekly_capacity and new_minutes > weekly_capacity:
                new_minutes = max(5, weekly_capacity)
            else:
                new_due_iso = (old_due + timedelta(days=1)).isoformat()
                cand_week = _week_start(date.fromisoformat(new_due_iso))
                limit = max(weekly_capacity or 10**9, baseline_loads.get(cand_week, 0))
                if weekly_capacity and working_loads.get(cand_week, 0) + new_minutes > limit:
                    new_due_iso = None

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
                "reason": f"按微信指令顺延 {shift_days} 天并遵守周工时容量约束。",
            }
        )
        updated_titles.append(str(task["title"]))

    summary = (
        f"微信调整提案：顺延 {len(updated_titles)} 项未完成任务（"
        f"{'、'.join(updated_titles[:2])}）+{shift_days} 天，已完成任务严格保持不变。"
    )
    return commands, summary


def _build_friction_break_commands(
    goal: Goal,
    snapshot: dict[str, Any],
    text: str,
) -> tuple[list[dict[str, Any]], str]:
    """Build a 5-minute starter micro-step breakdown Proposal."""

    today = datetime.now(USER_TIMEZONE).date()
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

    # Respect max depth = 1: only attach as subtask when target has no parent.
    parent_ref: str | None = None
    subject_label = goal.title
    if target is not None:
        subject_label = str(target["title"])
        if target.get("parentTaskRef") is None:
            parent_ref = str(target["taskId"])

    short_subject = subject_label[:40]
    micro_specs = (
        (f"5分钟起步：{short_subject}（搭好最小骨架）", 5, "写出最小可运行骨架或提纲，零阻力启动。"),
        (f"核心推进：{short_subject}（完成最简验证）", 15, "跑通 1 个最小示例或关键步骤。"),
        (f"收口巩固：{short_subject}（记录结果与复盘）", 20, "整理产出并登记执行日志。"),
    )

    baseline_loads = _weekly_loads(tasks)
    working_loads = dict(baseline_loads)
    for idx, (title, mins, criteria) in enumerate(micro_specs, start=1):
        preferred = today + timedelta(days=idx - 1)
        safe_due = _find_capacity_safe_date(
            preferred=preferred,
            minutes=mins,
            loads=working_loads,
            baseline_loads=baseline_loads,
            weekly_capacity=weekly_capacity,
        )
        due_iso = safe_due.isoformat() if safe_due is not None else None
        if safe_due is not None:
            week = _week_start(safe_due)
            working_loads[week] = working_loads.get(week, 0) + mins
        commands.append(
            {
                "operation": "CREATE",
                "entityType": "TASK",
                "targetId": None,
                "localRef": f"wx-micro-{idx}",
                "after": {
                    "title": title[:200],
                    "stageRef": stage_ref,
                    "parentTaskRef": parent_ref,
                    "status": "TODO",
                    "dueDate": due_iso,
                    "priority": goal.priority or "高",
                    "plannedMinutes": mins,
                    "completionCriteria": criteria,
                },
                "reason": "微信防拖延微步拆解（5分钟零阻力起步）。",
            }
        )

    summary = f"微步粉碎提案：已将「{short_subject}」拆出 5m/15m/20m 三步零阻力启动方案，待你确认后落库。"
    return commands, summary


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
        display_name=DEFAULT_SIMULATOR_DISPLAY_NAME,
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
    if not binding.display_name:
        binding.display_name = DEFAULT_SIMULATOR_DISPLAY_NAME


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


def _create_staged_proposal(
    session: Session,
    *,
    user: User,
    goal: Goal,
    settings: Settings,
    executor_owner: str,
    intent: Literal["plan_adjust", "friction_break"],
    user_text: str,
) -> tuple[Proposal, str]:
    """Create a real PlanningAttempt + PENDING_REVIEW Proposal (0 formal writes)."""

    now = datetime.now(UTC)
    snapshot = capture_source(session, goal)
    snapshot["capturedAt"] = now.isoformat()
    mode = "ADJUSTMENT" if (snapshot["stages"] or snapshot["tasks"]) else "INITIAL"

    if intent == "friction_break":
        raw_commands, summary = _build_friction_break_commands(goal, snapshot, user_text)
    else:
        raw_commands, summary = _build_plan_adjust_commands(goal, snapshot, user_text)

    commands = normalize_commands(raw_commands)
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
        summary = f"容量安全提案：为「{goal.title[:40]}」生成 5 分钟零阻力微步方案，待确认执行。"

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
    return proposal, summary


def _find_pending_proposal_for_confirm(
    session: Session,
    *,
    user: User,
    goal: Goal | None,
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

    if goal is not None:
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

    # Fall back to latest proposalId recorded in recent_messages
    for msg in reversed(binding.recent_messages or []):
        pid = msg.get("proposalId") if isinstance(msg, dict) else None
        if pid:
            found = session.execute(
                select(Proposal).where(
                    Proposal.public_id == str(pid),
                    Proposal.user_id == user.id,
                    Proposal.status == "PENDING_REVIEW",
                )
            ).scalar_one_or_none()
            if found is not None:
                return found

    return session.execute(
        select(Proposal)
        .where(
            Proposal.user_id == user.id,
            Proposal.status == "PENDING_REVIEW",
        )
        .order_by(Proposal.created_at.desc(), Proposal.id.desc())
        .limit(1)
    ).scalar_one_or_none()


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

    # Instantiate ApprovalGate with hardened policy (allow_l1_auto_write=False)
    policy = ApprovalPolicy(channel="wechat_simulator", supports_card=True)
    gate = ApprovalGate(policy=policy)
    session_key = f"wechat:{user.public_id}"

    # 1) status_query: read-only goal & task progress summary
    if intent == "status_query":
        with session_scope(session_factory) as session:
            goal = _resolve_goal(session, user, goal_public_id)
            binding = _get_or_create_binding(session, user)
            if goal is None:
                reply = "当前还没有活跃目标，请先在 GoalRoute 工作台创建一个目标。"
            else:
                snapshot = capture_source(session, goal)
                tasks = snapshot["tasks"]
                total = len(tasks)
                completed = sum(1 for t in tasks if t["status"] == "COMPLETED")
                blocked = sum(1 for t in tasks if t["status"] == "BLOCKED")
                pending_count = len(
                    session.execute(
                        select(Proposal.id).where(
                            Proposal.user_id == user.id,
                            Proposal.goal_id == goal.id,
                            Proposal.status == "PENDING_REVIEW",
                        )
                    )
                    .scalars()
                    .all()
                )
                reply = (
                    f"目标「{goal.title}」（版本 sv-{goal.revision}）："
                    f"共 {total} 项任务，已完成 {completed} 项，受阻 {blocked} 项，"
                    f"待审提案 {pending_count} 份。"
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
        )

    # 2) confirm_proposal: locate pending proposal and invoke real run_confirmation
    if intent == "confirm_proposal":
        proposal_public_id: str | None = None
        confirm_payload: ConfirmRequest | None = None
        idempotency_key: str | None = None

        with session_scope(session_factory) as session:
            goal = _resolve_goal(session, user, goal_public_id)
            binding = _get_or_create_binding(session, user)
            proposal = _find_pending_proposal_for_confirm(
                session,
                user=user,
                goal=goal,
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
            confirm_payload = ConfirmRequest(
                proposalRevision=proposal.proposal_revision,
                sourceVersion=f"sv-{proposal.source_version}",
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
                current_ver = confirm_body.get("currentVersion") or ""
                reply = (
                    f"已通过 Confirm Apply 单事务生效（方案 #{proposal_public_id[:8]}，"
                    f"版本更新至 {current_ver}），目标与任务视图已同步刷新。"
                )
            else:
                saved_err = confirm_body.get("savedError") or {}
                reason = saved_err.get("message") or "确认未能生效，请稍后重试。"
                reply = f"方案 #{proposal_public_id[:8]} 确认未生效：{reason}"
        except ApiError as exc:
            if exc.status_code == 404:
                raise
            reply = f"方案 #{proposal_public_id[:8]} 确认受阻（{exc.code}）：{exc.message}"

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
        )

    # 3) plan_adjust / friction_break: gate check + create real PENDING_REVIEW Proposal
    with session_scope(session_factory) as session:
        goal = _resolve_goal(session, user, goal_public_id)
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

        proposal, summary = _create_staged_proposal(
            session,
            user=user,
            goal=goal,
            settings=settings,
            executor_owner=executor_owner,
            intent=intent,
            user_text=text,
        )
        card_title = (
            "5 分钟防拖延微步提案（待确认）"
            if intent == "friction_break"
            else "目标排期调整提案（待确认）"
        )
        prompt = build_approval_prompt(
            pending_id=proposal.public_id,
            title=card_title,
            body=summary,
        )
        reply = (
            f"已为你生成待审提案 #{proposal.public_id[:8]}（业务表尚未改动，遵守先审后写红线）："
            f"{summary} 回复「{CONFIRM_PHRASE}」或「确认」即可通过 Confirm Apply 原子生效。"
        )
        _append_recent_messages(
            binding,
            user_text=text,
            reply_text=reply,
            proposal_id=proposal.public_id,
            now=now,
        )
        proposal_pid = proposal.public_id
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
                "displayName": DEFAULT_SIMULATOR_DISPLAY_NAME,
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
                "direction": item.get("direction") if item.get("direction") in ("in", "out") else "out",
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
            "displayName": binding.display_name or DEFAULT_SIMULATOR_DISPLAY_NAME,
            "qrUrl": qr_url,
            "lastActiveAt": binding.last_active_at,
            "recentMessages": messages,
        }


__all__ = [
    "CONFIRM_PHRASE",
    "ActionCardResult",
    "SimulateOutcome",
    "WechatIntent",
    "classify_intent",
    "get_wechat_status_snapshot",
    "parse_confirmation_utterance",
    "simulate_wechat_message",
]
