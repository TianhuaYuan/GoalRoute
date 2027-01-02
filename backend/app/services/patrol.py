"""Zero-daemon lazy proactive patrol engine (GoalRoute 2.0 B2).

Evaluates 5 deterministic, zero-token rules strictly scoped to the current user:
1. STALE_GOAL          — active goal with no recent progress (>= 7 days)
2. DEADLINE_RISK       — goal approaching/past deadline with insufficient capacity or overdue tasks
3. BLOCKED_CASCADE     — blocked tasks stalling a goal/stage
4. CROSS_GOAL_OVERLOAD — weekly planned minutes across goals exceeding portfolio capacity
5. CHRONIC_DEFERRAL    — tasks repeatedly deferred (dueDate pushed >= 2 times)

Supports:
- Lazy tick (`tick=True`) with 6-hour per-user cooldown throttling
- Forced evaluation (`force=True`) ignoring cooldown (`POST /assistant/patrol/run`)
- Deduplication against existing `OPEN` alerts for the same user + rule + scope key
- Strict user-isolated dismissal (`POST /assistant/patrol/alerts/{alertId}/dismiss`)
"""

from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta
from threading import Lock
from typing import Any, Literal

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.errors import ApiError
from app.models.agent_memory import PatrolAlert
from app.models.entities import ExecutionLog, Goal, Task, User
from app.services.cognitive_twin import count_task_deferrals, resolve_user_zone

PATROL_COOLDOWN = timedelta(hours=6)
STALE_THRESHOLD_DAYS = 7
STALE_CRITICAL_DAYS = 14
DEADLINE_HORIZON_DAYS = 14
DEFAULT_GOAL_WEEKLY_CAPACITY = 240
DEFAULT_PORTFOLIO_WEEKLY_CAPACITY = 600

PatrolRuleCode = Literal[
    "STALE_GOAL",
    "DEADLINE_RISK",
    "BLOCKED_CASCADE",
    "CROSS_GOAL_OVERLOAD",
    "CHRONIC_DEFERRAL",
]
PatrolSeverity = Literal["info", "warning", "critical"]

# In-process cooldown registry keyed by User.public_id (unique ULID per user row)
# so even zero-alert ticks respect the 6-hour throttle without leaking across DB resets.
_COOLDOWN_LOCK = Lock()
_LAST_TICK_BY_USER_PUBLIC_ID: dict[str, datetime] = {}


@dataclass(frozen=True)
class _CandidateAlert:
    rule_code: PatrolRuleCode
    goal_id: int | None
    dedup_token: str
    severity: PatrolSeverity
    title: str
    summary: str
    suggested_action: dict[str, Any]


def reset_patrol_cooldown(user_public_id: str | None = None) -> None:
    """Clear in-process lazy-tick cooldown state (for tests/admin resets)."""
    with _COOLDOWN_LOCK:
        if user_public_id is None:
            _LAST_TICK_BY_USER_PUBLIC_ID.clear()
        else:
            _LAST_TICK_BY_USER_PUBLIC_ID.pop(user_public_id, None)


def _ensure_utc(value: datetime) -> datetime:
    if value.tzinfo is None:
        return value.replace(tzinfo=UTC)
    return value.astimezone(UTC)


def _truncate(text: str, max_len: int) -> str:
    if len(text) <= max_len:
        return text
    return text[: max_len - 1] + "…"


def _dedup_key_from_alert(alert: PatrolAlert) -> tuple[str, int | None, str]:
    action = alert.suggested_action if isinstance(alert.suggested_action, dict) else {}
    payload = action.get("payload") if isinstance(action.get("payload"), dict) else None
    if alert.rule_code == "CHRONIC_DEFERRAL":
        task_id = (
            payload.get("taskId")
            if isinstance(payload, dict)
            else None
        ) or action.get("taskId")
        if isinstance(task_id, str) and task_id:
            return (alert.rule_code, alert.goal_id, f"task:{task_id}")
    return (alert.rule_code, alert.goal_id, "scope")


def _merge_preserved_action_markers(
    existing_action: Any,
    candidate_action: dict[str, Any],
) -> dict[str, Any]:
    """Merge candidate suggested_action while preserving demoSeed markers in place."""
    merged: dict[str, Any] = dict(candidate_action)
    if isinstance(candidate_action.get("payload"), dict):
        merged["payload"] = dict(candidate_action["payload"])

    if not isinstance(existing_action, dict):
        return merged

    if existing_action.get("demoSeed"):
        merged["demoSeed"] = existing_action["demoSeed"]

    existing_payload = existing_action.get("payload")
    if isinstance(existing_payload, dict) and existing_payload.get("demoSeed"):
        merged_payload = (
            dict(merged["payload"])
            if isinstance(merged.get("payload"), dict)
            else {}
        )
        merged_payload["demoSeed"] = existing_payload["demoSeed"]
        merged["payload"] = merged_payload

    return merged


def _in_cooldown(
    session: Session,
    user_id: int,
    user_public_id: str,
    now_utc: datetime,
    cooldown: timedelta = PATROL_COOLDOWN,
) -> bool:
    with _COOLDOWN_LOCK:
        last_mem = _LAST_TICK_BY_USER_PUBLIC_ID.get(user_public_id)
    if last_mem is not None and (now_utc - last_mem) < cooldown:
        return True

    latest_db_created = session.execute(
        select(func.max(PatrolAlert.created_at)).where(PatrolAlert.user_id == user_id)
    ).scalar_one_or_none()
    if latest_db_created is not None:
        latest_utc = _ensure_utc(latest_db_created)
        if (now_utc - latest_utc) < cooldown:
            with _COOLDOWN_LOCK:
                _LAST_TICK_BY_USER_PUBLIC_ID[user_public_id] = latest_utc
            return True
    return False


def _record_tick(user_public_id: str, now_utc: datetime) -> None:
    with _COOLDOWN_LOCK:
        _LAST_TICK_BY_USER_PUBLIC_ID[user_public_id] = now_utc


def _goal_weekly_capacity(goal: Goal) -> int:
    cap = goal.weekly_available_minutes
    if cap is not None and cap > 0:
        return cap
    return DEFAULT_GOAL_WEEKLY_CAPACITY


def _evaluate_rules(
    session: Session,
    user_id: int,
    *,
    now_utc: datetime,
    today: date,
) -> list[_CandidateAlert]:
    goals = session.execute(
        select(Goal).where(Goal.user_id == user_id).order_by(Goal.id.asc())
    ).scalars().all()
    if not goals:
        return []

    goal_by_id: dict[int, Goal] = {g.id: g for g in goals}

    tasks = session.execute(
        select(Task)
        .join(Goal, Goal.id == Task.goal_id)
        .where(Goal.user_id == user_id)
        .order_by(Task.id.asc())
    ).scalars().all()

    logs = session.execute(
        select(ExecutionLog)
        .where(ExecutionLog.user_id == user_id)
        .order_by(ExecutionLog.recorded_at.desc(), ExecutionLog.id.desc())
    ).scalars().all()

    deferral_counts = count_task_deferrals(session, user_id)

    tasks_by_goal: dict[int, list[Task]] = defaultdict(list)
    for task in tasks:
        tasks_by_goal[task.goal_id].append(task)

    latest_log_by_goal: dict[int, datetime] = {}
    for log in logs:
        rec = _ensure_utc(log.recorded_at)
        prev = latest_log_by_goal.get(log.goal_id)
        if prev is None or rec > prev:
            latest_log_by_goal[log.goal_id] = rec

    candidates: list[_CandidateAlert] = []
    stale_cutoff_date = today - timedelta(days=STALE_THRESHOLD_DAYS)

    # --- Per-goal rules: STALE_GOAL, DEADLINE_RISK, BLOCKED_CASCADE, CHRONIC_DEFERRAL ---
    for goal in goals:
        goal_tasks = tasks_by_goal.get(goal.id, [])
        incomplete = [t for t in goal_tasks if t.status != "COMPLETED"]
        if goal_tasks and not incomplete:
            continue

        # 1. STALE_GOAL
        completed_timestamps = [
            _ensure_utc(t.completed_at)
            for t in goal_tasks
            if t.status == "COMPLETED" and t.completed_at is not None
        ]
        last_log = latest_log_by_goal.get(goal.id)
        progress_dates: list[datetime] = []
        if last_log is not None:
            progress_dates.append(last_log)
        if completed_timestamps:
            progress_dates.append(max(completed_timestamps))

        stale_days: int | None = None
        if progress_dates:
            last_progress = max(progress_dates)
            delta_days = (now_utc - last_progress).days
            if delta_days >= STALE_THRESHOLD_DAYS:
                stale_days = delta_days
        else:
            goal_age_days = (now_utc - _ensure_utc(goal.created_at)).days
            earliest_due = min(
                (t.due_date for t in incomplete if t.due_date is not None),
                default=None,
            )
            if goal_age_days >= STALE_THRESHOLD_DAYS:
                stale_days = goal_age_days
            elif earliest_due is not None and earliest_due <= stale_cutoff_date:
                stale_days = (today - earliest_due).days

        if stale_days is not None:
            sev: PatrolSeverity = "critical" if stale_days >= STALE_CRITICAL_DAYS else "warning"
            candidates.append(
                _CandidateAlert(
                    rule_code="STALE_GOAL",
                    goal_id=goal.id,
                    dedup_token="scope",
                    severity=sev,
                    title=_truncate(f"目标「{goal.title}」已停滞 {stale_days} 天", 200),
                    summary=_truncate(
                        f"近 {stale_days} 天未检测到该目标的执行记录或完成推进，仍有 {len(incomplete)} 项未完成任务，建议复盘并重排节奏。",
                        2000,
                    ),
                    suggested_action={
                        "type": "plan_review",
                        "payload": {
                            "goalId": goal.public_id,
                            "staleDays": stale_days,
                            "incompleteCount": len(incomplete),
                        },
                    },
                )
            )

        if not incomplete:
            continue

        # 2. DEADLINE_RISK
        remaining_minutes = sum(max(0, t.planned_minutes) for t in incomplete)
        overdue_tasks = [
            t for t in incomplete if t.due_date is not None and t.due_date < today
        ]
        high_priority_overdue = [
            t
            for t in overdue_tasks
            if t.priority in ("高", "HIGH", "high", "P0", "P1")
        ]

        deadline_triggered = False
        deadline_sev: PatrolSeverity = "warning"
        deadline_title = ""
        deadline_summary = ""
        deadline_payload: dict[str, Any] = {
            "goalId": goal.public_id,
            "remainingMinutes": remaining_minutes,
            "overdueCount": len(overdue_tasks),
        }

        if goal.due_date is not None:
            days_left = (goal.due_date - today).days
            deadline_payload["goalDueDate"] = goal.due_date.isoformat()
            deadline_payload["daysLeft"] = days_left
            weekly_cap = _goal_weekly_capacity(goal)
            if days_left < 0:
                deadline_triggered = True
                deadline_sev = "critical"
                deadline_title = f"目标「{goal.title}」已逾期 {abs(days_left)} 天"
                deadline_summary = (
                    f"目标截止日 {goal.due_date.isoformat()} 已过，当前仍剩余 {len(incomplete)} 项任务（约 {remaining_minutes} 分钟），建议立即调整期限或压缩范围。"
                )
            elif days_left <= DEADLINE_HORIZON_DAYS:
                effective_days = max(1, days_left + 1)
                available_minutes = weekly_cap * (effective_days / 7.0)
                if remaining_minutes > available_minutes or days_left <= 3:
                    deadline_triggered = True
                    deadline_sev = (
                        "critical"
                        if remaining_minutes > available_minutes * 1.5 or days_left <= 1
                        else "warning"
                    )
                    deadline_title = f"目标「{goal.title}」临近截止存在延期风险"
                    deadline_summary = (
                        f"距离截止日 {goal.due_date.isoformat()} 仅剩 {days_left} 天，剩余工作量 {remaining_minutes}m，按当前周预算（{weekly_cap}m/周）预计可投入约 {int(round(available_minutes))}m。"
                    )
        if not deadline_triggered and (len(overdue_tasks) >= 2 or len(high_priority_overdue) >= 1):
            deadline_triggered = True
            deadline_sev = "critical" if len(overdue_tasks) >= 3 else "warning"
            deadline_title = f"目标「{goal.title}」出现 {len(overdue_tasks)} 项逾期任务"
            deadline_summary = (
                f"当前已有 {len(overdue_tasks)} 项任务超过原定截止日，建议在沙盘中重新平衡排期。"
            )

        if deadline_triggered:
            candidates.append(
                _CandidateAlert(
                    rule_code="DEADLINE_RISK",
                    goal_id=goal.id,
                    dedup_token="scope",
                    severity=deadline_sev,
                    title=_truncate(deadline_title, 200),
                    summary=_truncate(deadline_summary, 2000),
                    suggested_action={
                        "type": "open_simulator",
                        "payload": deadline_payload,
                    },
                )
            )

        # 3. BLOCKED_CASCADE
        blocked_tasks = [t for t in incomplete if t.status == "BLOCKED"]
        if blocked_tasks:
            blocked_ids = {t.id for t in blocked_tasks}
            blocked_stage_ids = {t.stage_id for t in blocked_tasks}
            impacted_downstream = [
                t
                for t in incomplete
                if t.id not in blocked_ids
                and (t.parent_task_id in blocked_ids or t.stage_id in blocked_stage_ids)
            ]
            primary_blocked = blocked_tasks[0]
            cascade_sev: PatrolSeverity = (
                "critical"
                if len(blocked_tasks) >= 2 or len(impacted_downstream) >= 2
                else "warning"
            )
            candidates.append(
                _CandidateAlert(
                    rule_code="BLOCKED_CASCADE",
                    goal_id=goal.id,
                    dedup_token="scope",
                    severity=cascade_sev,
                    title=_truncate(
                        f"目标「{goal.title}」存在 {len(blocked_tasks)} 项受阻任务", 200
                    ),
                    summary=_truncate(
                        f"受阻任务「{primary_blocked.title}」可能波及同阶段 {len(impacted_downstream)} 项后续任务，建议将其拆分为 5 分钟微步先破冰。",
                        2000,
                    ),
                    suggested_action={
                        "type": "friction_break",
                        "payload": {
                            "goalId": goal.public_id,
                            "taskId": primary_blocked.public_id,
                            "blockedCount": len(blocked_tasks),
                            "impactedCount": len(impacted_downstream),
                            "blockedTaskIds": [t.public_id for t in blocked_tasks[:5]],
                        },
                    },
                )
            )

        # 5. CHRONIC_DEFERRAL
        for task in incomplete:
            deferrals = deferral_counts.get(task.public_id, 0)
            if deferrals < 2:
                continue
            def_sev: PatrolSeverity = "critical" if deferrals >= 3 else "warning"
            candidates.append(
                _CandidateAlert(
                    rule_code="CHRONIC_DEFERRAL",
                    goal_id=goal.id,
                    dedup_token=f"task:{task.public_id}",
                    severity=def_sev,
                    title=_truncate(
                        f"任务「{task.title}」已连续顺延 {deferrals} 次", 200
                    ),
                    summary=_truncate(
                        f"该任务计划时长 {task.planned_minutes}m，截止日期已被推迟 {deferrals} 次，建议通过微步粉碎降低启动阻力。",
                        2000,
                    ),
                    suggested_action={
                        "type": "friction_break",
                        "payload": {
                            "goalId": goal.public_id,
                            "taskId": task.public_id,
                            "deferralCount": deferrals,
                            "plannedMinutes": task.planned_minutes,
                        },
                    },
                )
            )

    # --- 4. CROSS_GOAL_OVERLOAD (portfolio-wide across user's active goals) ---
    window_start = today - timedelta(days=7)
    window_end = today + timedelta(days=28)
    week_planned: dict[date, int] = defaultdict(int)
    week_by_goal: dict[date, dict[int, int]] = defaultdict(lambda: defaultdict(int))

    for task in tasks:
        if task.status == "COMPLETED" or task.due_date is None:
            continue
        if task.due_date < window_start or task.due_date > window_end:
            continue
        week_start = task.due_date - timedelta(days=task.due_date.weekday())
        mins = max(0, task.planned_minutes)
        week_planned[week_start] += mins
        week_by_goal[week_start][task.goal_id] += mins

    worst_week: date | None = None
    worst_ratio: float = 0.0
    worst_planned: int = 0
    worst_capacity: int = 0
    worst_goal_map: dict[str, int] = {}

    for week_start, total_planned in sorted(week_planned.items()):
        involved_goal_ids = list(week_by_goal[week_start].keys())
        if len(involved_goal_ids) < 2:
            continue
        capacity = sum(
            _goal_weekly_capacity(goal_by_id[gid]) for gid in involved_goal_ids
        )
        if capacity <= 0:
            capacity = DEFAULT_PORTFOLIO_WEEKLY_CAPACITY
        ratio = total_planned / capacity
        if ratio > 1.0 and ratio > worst_ratio:
            worst_week = week_start
            worst_ratio = ratio
            worst_planned = total_planned
            worst_capacity = capacity
            worst_goal_map = {
                goal_by_id[gid].public_id: mins
                for gid, mins in week_by_goal[week_start].items()
            }

    if worst_week is not None:
        overload_sev: PatrolSeverity = "critical" if worst_ratio >= 1.35 else "warning"
        pct = int(round(worst_ratio * 100))
        candidates.append(
            _CandidateAlert(
                rule_code="CROSS_GOAL_OVERLOAD",
                goal_id=None,
                dedup_token="scope",
                severity=overload_sev,
                title=_truncate(
                    f"{worst_week.isoformat()} 所在周跨目标工时超载（{pct}%）", 200
                ),
                summary=_truncate(
                    f"该周有 {len(worst_goal_map)} 个目标并行排期，合计计划 {worst_planned}m，超出综合周预算 {worst_capacity}m，建议在全局日历或沙盘中错峰调度。",
                    2000,
                ),
                suggested_action={
                    "type": "open_simulator",
                    "payload": {
                        "weekStart": worst_week.isoformat(),
                        "totalPlannedMinutes": worst_planned,
                        "totalCapacityMinutes": worst_capacity,
                        "ratio": round(worst_ratio, 2),
                        "byGoal": worst_goal_map,
                    },
                },
            )
        )

    return candidates


def serialize_alert(
    alert: PatrolAlert,
    goal_public_id_map: dict[int, str],
) -> dict[str, Any]:
    return {
        "alertId": alert.public_id,
        "goalId": (
            goal_public_id_map.get(alert.goal_id) if alert.goal_id is not None else None
        ),
        "ruleCode": alert.rule_code,
        "severity": alert.severity,
        "title": alert.title,
        "summary": alert.summary,
        "suggestedAction": alert.suggested_action if isinstance(alert.suggested_action, dict) else {},
        "status": alert.status,
        "createdAt": alert.created_at,
        "resolvedAt": alert.resolved_at,
    }


def _load_open_alerts(
    session: Session,
    user_id: int,
) -> list[dict[str, Any]]:
    alerts = session.execute(
        select(PatrolAlert)
        .where(PatrolAlert.user_id == user_id, PatrolAlert.status == "OPEN")
        .order_by(PatrolAlert.created_at.desc(), PatrolAlert.id.desc())
    ).scalars().all()
    goal_ids = {a.goal_id for a in alerts if a.goal_id is not None}
    goal_map: dict[int, str] = {}
    if goal_ids:
        goal_map = {
            row.id: row.public_id
            for row in session.execute(
                select(Goal.id, Goal.public_id).where(Goal.id.in_(goal_ids))
            )
        }
    return [serialize_alert(alert, goal_map) for alert in alerts]


def run_patrol(
    session: Session,
    user: User,
    *,
    tick: bool = False,
    force: bool = False,
    now: datetime | None = None,
) -> dict[str, Any]:
    """Read OPEN patrol alerts, optionally executing a lazy or forced patrol tick."""
    now_utc = _ensure_utc(now) if now is not None else datetime.now(UTC)
    zone = resolve_user_zone(user.timezone)
    today = now_utc.astimezone(zone).date()

    ran_tick = False
    should_run = force or (
        tick and not _in_cooldown(session, user.id, user.public_id, now_utc)
    )

    if should_run:
        ran_tick = True
        candidates = _evaluate_rules(session, user.id, now_utc=now_utc, today=today)
        existing_open = session.execute(
            select(PatrolAlert)
            .where(PatrolAlert.user_id == user.id, PatrolAlert.status == "OPEN")
            .with_for_update()
        ).scalars().all()
        open_by_key: dict[tuple[str, int | None, str], PatrolAlert] = {
            _dedup_key_from_alert(alert): alert for alert in existing_open
        }

        mutated = False
        for candidate in candidates:
            key = (candidate.rule_code, candidate.goal_id, candidate.dedup_token)
            existing = open_by_key.get(key)
            if existing is not None:
                merged_action = _merge_preserved_action_markers(
                    existing.suggested_action,
                    candidate.suggested_action,
                )
                # Refresh summary/severity/action in place without duplicating the OPEN alert
                if (
                    existing.severity != candidate.severity
                    or existing.title != candidate.title
                    or existing.summary != candidate.summary
                    or existing.suggested_action != merged_action
                ):
                    existing.severity = candidate.severity
                    existing.title = candidate.title
                    existing.summary = candidate.summary
                    existing.suggested_action = merged_action
                    mutated = True
                continue

            alert = PatrolAlert(
                user_id=user.id,
                goal_id=candidate.goal_id,
                rule_code=candidate.rule_code,
                severity=candidate.severity,
                title=candidate.title,
                summary=candidate.summary,
                suggested_action=candidate.suggested_action,
                status="OPEN",
                created_at=now_utc,
            )
            session.add(alert)
            open_by_key[key] = alert
            mutated = True

        if mutated:
            session.commit()
        _record_tick(user.public_id, now_utc)

    items = _load_open_alerts(session, user.id)
    return {
        "generatedAt": now_utc,
        "ranTick": ran_tick,
        "items": items,
    }


def dismiss_patrol_alert(
    session: Session,
    user: User,
    alert_public_id: str,
    *,
    now: datetime | None = None,
) -> dict[str, Any]:
    """Dismiss a user-owned patrol alert; foreign or missing alerts raise 404."""
    alert = session.execute(
        select(PatrolAlert)
        .where(
            PatrolAlert.public_id == alert_public_id,
            PatrolAlert.user_id == user.id,
        )
        .with_for_update()
    ).scalar_one_or_none()
    if alert is None:
        raise ApiError(404, "RESOURCE_NOT_FOUND", "The patrol alert does not exist.")

    now_utc = _ensure_utc(now) if now is not None else datetime.now(UTC)
    if alert.status != "DISMISSED":
        alert.status = "DISMISSED"
        alert.resolved_at = now_utc
        session.commit()
        session.refresh(alert)

    goal_map: dict[int, str] = {}
    if alert.goal_id is not None:
        goal_pub = session.execute(
            select(Goal.public_id).where(Goal.id == alert.goal_id)
        ).scalar_one_or_none()
        if goal_pub is not None:
            goal_map[alert.goal_id] = goal_pub

    return serialize_alert(alert, goal_map)
