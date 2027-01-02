"""Real-time SQL + EWMA personal cognitive twin profiler (GoalRoute 2.0 B2).

Computes explainable personal calibration metrics strictly from the
authenticated user's confirmed PostgreSQL facts (`goals`, `tasks`,
`execution_logs`, `goal_audits`). Cold-start users with zero or sparse
execution history receive conservative priors with `confidence="low"` and
never trigger division-by-zero or empty curves.
"""

from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta
from typing import Any, Literal
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.timezone import USER_TIMEZONE
from app.models.entities import ExecutionLog, Goal, GoalAudit, Task

ConfidenceLevel = Literal["low", "medium", "high"]

# Bayesian prior smoothing & EWMA parameters (docs/research/15 §3.2.5)
PRIOR_WEIGHT_M: float = 3.0
PRIOR_OPTIMISM_ALPHA: float = 1.0
EWMA_LAMBDA: float = 0.3
MIN_RATIO_CLAMP: float = 0.25
MAX_RATIO_CLAMP: float = 4.0

# Conservative circadian energy prior for cold-start / smoothing (hours 0..23)
_CIRCADIAN_PRIOR_24H: tuple[float, ...] = (
    0.15, 0.12, 0.10, 0.10, 0.12, 0.20,  # 00-05
    0.35, 0.55, 0.72, 0.86, 0.90, 0.84,  # 06-11 (morning focus window)
    0.62, 0.50, 0.48, 0.62, 0.72, 0.68,  # 12-17
    0.60, 0.78, 0.82, 0.74, 0.52, 0.30,  # 18-23 (evening focus window)
)


@dataclass(frozen=True)
class _CalibrationSample:
    task_id: int
    category: str
    ratio: float
    recorded_at: datetime


def resolve_user_zone(timezone_name: str | None) -> ZoneInfo:
    if timezone_name:
        try:
            return ZoneInfo(timezone_name)
        except (ZoneInfoNotFoundError, ValueError):
            pass
    return USER_TIMEZONE


def _ensure_utc(value: datetime) -> datetime:
    if value.tzinfo is None:
        return value.replace(tzinfo=UTC)
    return value.astimezone(UTC)


def _parse_snapshot_date(snapshot: dict[str, Any] | None) -> date | None:
    if not isinstance(snapshot, dict):
        return None
    raw = snapshot.get("dueDate")
    if raw is None:
        raw = snapshot.get("due_date")
    if isinstance(raw, date) and not isinstance(raw, datetime):
        return raw
    if isinstance(raw, str) and raw:
        try:
            return date.fromisoformat(raw[:10])
        except ValueError:
            return None
    return None


def compute_smoothed_ewma(
    ratios: list[float],
    *,
    prior_weight: float = PRIOR_WEIGHT_M,
    prior_alpha: float = PRIOR_OPTIMISM_ALPHA,
    ewma_lambda: float = EWMA_LAMBDA,
) -> float:
    """Compute prior-smoothed EWMA ratio over chronological observations."""
    n = len(ratios)
    if n == 0:
        return round(prior_alpha, 2)

    clamped = [max(MIN_RATIO_CLAMP, min(MAX_RATIO_CLAMP, r)) for r in ratios]
    ewma = clamped[0]
    for r in clamped[1:]:
        ewma = ewma_lambda * r + (1.0 - ewma_lambda) * ewma

    smoothed = (prior_weight * prior_alpha + n * ewma) / (prior_weight + n)
    return round(smoothed, 2)


def _confidence_from_samples(sample_count: int) -> ConfidenceLevel:
    if sample_count < 3:
        return "low"
    if sample_count < 8:
        return "medium"
    return "high"


def count_task_deferrals(
    session: Session,
    user_id: int,
    *,
    since: datetime | None = None,
) -> dict[str, int]:
    """Count dueDate forward shifts per task public_id from `goal_audits`."""
    stmt = (
        select(
            GoalAudit.entity_public_id,
            GoalAudit.before_snapshot,
            GoalAudit.after_snapshot,
        )
        .where(
            GoalAudit.user_id == user_id,
            GoalAudit.entity_type == "TASK",
            GoalAudit.operation == "UPDATE",
        )
        .order_by(GoalAudit.created_at.asc(), GoalAudit.id.asc())
    )
    if since is not None:
        stmt = stmt.where(GoalAudit.created_at >= since)

    counts: dict[str, int] = defaultdict(int)
    for entity_public_id, before_snap, after_snap in session.execute(stmt).all():
        before_due = _parse_snapshot_date(before_snap)
        after_due = _parse_snapshot_date(after_snap)
        if before_due is not None and after_due is not None and after_due > before_due:
            counts[entity_public_id] += 1
    return dict(counts)


def _extract_golden_windows(curve: list[dict[str, Any]]) -> list[str]:
    """Extract top contiguous high-energy windows formatted as HH:00-HH:00."""
    if not curve:
        return []
    scores = sorted(float(entry["score"]) for entry in curve)
    max_score = scores[-1]
    if max_score <= 0.0:
        return []

    mid = len(scores) // 2
    median = (
        scores[mid]
        if len(scores) % 2 == 1
        else (scores[mid - 1] + scores[mid]) / 2.0
    )
    # Anchor threshold on median + 45% of dynamic range so both cold-start
    # circadian priors (high baseline) and sparse observed dual-peak curves
    # (low baseline, unequal primary/secondary peaks) surface all real peaks.
    threshold = max(0.35, round(median + 0.45 * (max_score - median), 4))
    hot_hours = sorted(
        int(entry["hour"]) for entry in curve if float(entry["score"]) >= threshold
    )
    if not hot_hours:
        top_hours = sorted(curve, key=lambda e: (-float(e["score"]), int(e["hour"])))[:2]
        hot_hours = sorted(int(e["hour"]) for e in top_hours)

    # Group consecutive hours into contiguous windows
    ranges: list[tuple[int, int]] = []
    start = prev = hot_hours[0]
    for h in hot_hours[1:]:
        if h == prev + 1:
            prev = h
        else:
            ranges.append((start, prev))
            start = prev = h
    ranges.append((start, prev))

    score_by_hour = {int(entry["hour"]): float(entry["score"]) for entry in curve}
    ranked = sorted(
        ranges,
        key=lambda rng: (
            -(sum(score_by_hour[h] for h in range(rng[0], rng[1] + 1)) / (rng[1] - rng[0] + 1)),
            rng[0],
        ),
    )
    top_ranges = sorted(ranked[:3], key=lambda rng: rng[0])
    return [f"{s:02d}:00-{e + 1:02d}:00" for s, e in top_ranges]


def build_cognitive_profile(
    session: Session,
    user_id: int,
    *,
    user_timezone: str | None = None,
    now: datetime | None = None,
) -> dict[str, Any]:
    """Compute the authenticated user's real-time cognitive twin profile."""
    zone = resolve_user_zone(user_timezone)
    current_utc = _ensure_utc(now) if now is not None else datetime.now(UTC)
    today = current_utc.astimezone(zone).date()
    cutoff_30d_date = today - timedelta(days=30)
    cutoff_30d_utc = current_utc - timedelta(days=30)

    goals = session.execute(
        select(Goal).where(Goal.user_id == user_id).order_by(Goal.id.asc())
    ).scalars().all()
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
        .order_by(ExecutionLog.recorded_at.asc(), ExecutionLog.id.asc())
    ).scalars().all()

    deferral_counts = count_task_deferrals(session, user_id)

    # Aggregate logs per task
    actual_by_task: dict[int, int] = defaultdict(int)
    log_count_by_task: dict[int, int] = defaultdict(int)
    last_log_at_by_task: dict[int, datetime] = {}
    for log in logs:
        actual_by_task[log.task_id] += max(0, log.actual_minutes)
        log_count_by_task[log.task_id] += 1
        rec_utc = _ensure_utc(log.recorded_at)
        prev_ts = last_log_at_by_task.get(log.task_id)
        if prev_ts is None or rec_utc > prev_ts:
            last_log_at_by_task[log.task_id] = rec_utc

    # Build chronological calibration samples (prefer COMPLETED or already-overrun tasks;
    # fall back to all logged tasks if user has logs but no completed/overrun tasks yet).
    primary_samples: list[_CalibrationSample] = []
    fallback_samples: list[_CalibrationSample] = []

    for task in tasks:
        if task.planned_minutes <= 0:
            continue
        actual_total = actual_by_task.get(task.id, 0)
        if actual_total <= 0:
            continue
        goal = goal_by_id.get(task.goal_id)
        raw_cat = (goal.category or "").strip() if goal is not None else ""
        category = raw_cat if raw_cat else "未分类"
        ts = last_log_at_by_task[task.id]
        sample = _CalibrationSample(
            task_id=task.id,
            category=category,
            ratio=actual_total / task.planned_minutes,
            recorded_at=ts,
        )
        fallback_samples.append(sample)
        if task.status == "COMPLETED" or actual_total >= task.planned_minutes:
            primary_samples.append(sample)

    samples = primary_samples if primary_samples else fallback_samples
    samples.sort(key=lambda s: (s.recorded_at, s.task_id))

    sample_count = len(samples)
    confidence = _confidence_from_samples(sample_count)
    optimism_ratio = compute_smoothed_ewma([s.ratio for s in samples])

    # Per-category breakdown
    samples_by_category: dict[str, list[float]] = defaultdict(list)
    for sample in samples:
        samples_by_category[sample.category].append(sample.ratio)

    by_category = [
        {
            "category": cat,
            "optimismRatio": compute_smoothed_ewma(cat_ratios),
            "sampleCount": len(cat_ratios),
        }
        for cat, cat_ratios in sorted(
            samples_by_category.items(),
            key=lambda item: (-len(item[1]), item[0]),
        )
    ]

    # 30-day completion rate
    window_tasks: list[Task] = []
    for task in tasks:
        due_in_window = (
            task.due_date is not None and cutoff_30d_date <= task.due_date <= today
        )
        completed_in_window = (
            task.completed_at is not None
            and _ensure_utc(task.completed_at) >= cutoff_30d_utc
        )
        if due_in_window or completed_in_window:
            window_tasks.append(task)

    if window_tasks:
        completed_30d = sum(1 for t in window_tasks if t.status == "COMPLETED")
        completion_rate_30d = round(completed_30d / len(window_tasks), 2)
    elif tasks:
        completed_all = sum(1 for t in tasks if t.status == "COMPLETED")
        completion_rate_30d = round(completed_all / len(tasks), 2)
    else:
        completion_rate_30d = 0.0

    # Deferral / slip rate on tasks > 90m planned
    over_90_tasks = [t for t in tasks if t.planned_minutes > 90]
    if over_90_tasks:
        slipped_over_90 = sum(
            1
            for t in over_90_tasks
            if deferral_counts.get(t.public_id, 0) > 0
            or (t.status != "COMPLETED" and t.due_date is not None and t.due_date < today)
        )
        deferral_rate_over_90m = round(slipped_over_90 / len(over_90_tasks), 2)
    else:
        deferral_rate_over_90m = 0.0

    # 24-hour energy curve (all 24 hours 0..23)
    completed_by_hour: list[int] = [0] * 24
    weighted_minutes_by_hour: list[float] = [0.0] * 24
    activity_events = 0

    for task in tasks:
        if task.status != "COMPLETED":
            continue
        ts_ref = task.completed_at or last_log_at_by_task.get(task.id)
        if ts_ref is None:
            continue
        hour = _ensure_utc(ts_ref).astimezone(zone).hour
        completed_by_hour[hour] += 1
        weighted_minutes_by_hour[hour] += max(float(task.planned_minutes), 30.0)
        activity_events += 1

    for log in logs:
        hour = _ensure_utc(log.recorded_at).astimezone(zone).hour
        weight = 0.4 if log.blocked_reason else 1.0
        weighted_minutes_by_hour[hour] += max(float(log.actual_minutes), 10.0) * weight
        activity_events += 1

    max_activity = max(weighted_minutes_by_hour)
    energy_curve_24h: list[dict[str, Any]] = []
    if max_activity <= 0.0:
        for h in range(24):
            energy_curve_24h.append(
                {
                    "hour": h,
                    "score": round(_CIRCADIAN_PRIOR_24H[h], 2),
                    "completedCount": 0,
                }
            )
    else:
        blend_w = min(1.0, activity_events / 6.0)
        for h in range(24):
            observed_norm = weighted_minutes_by_hour[h] / max_activity
            blended = blend_w * observed_norm + (1.0 - blend_w) * _CIRCADIAN_PRIOR_24H[h]
            energy_curve_24h.append(
                {
                    "hour": h,
                    "score": round(max(0.0, min(1.0, blended)), 2),
                    "completedCount": completed_by_hour[h],
                }
            )

    golden_windows = _extract_golden_windows(energy_curve_24h)

    # High-friction task candidates (JITAI detector)
    friction_ranked: list[tuple[tuple[int, int, int, int], dict[str, Any]]] = []
    soon_cutoff = today + timedelta(days=2)
    for task in tasks:
        if task.status == "COMPLETED":
            continue
        goal = goal_by_id.get(task.goal_id)
        if goal is None:
            continue
        deferrals = deferral_counts.get(task.public_id, 0)
        has_logs = log_count_by_task.get(task.id, 0) > 0
        is_blocked = task.status == "BLOCKED"
        is_large_unstarted_soon = (
            task.planned_minutes >= 120
            and not has_logs
            and task.due_date is not None
            and task.due_date <= soon_cutoff
        )
        is_overdue_large = (
            task.planned_minutes > 90
            and task.due_date is not None
            and task.due_date < today
        )

        reason: str | None = None
        if deferrals >= 2 and task.planned_minutes > 90:
            reason = f"连续顺延 {deferrals} 次且体量偏大（{task.planned_minutes}m），建议拆分为微步"
        elif deferrals >= 2:
            reason = f"连续顺延 {deferrals} 次，启动摩擦偏高"
        elif is_blocked:
            reason = "任务处于受阻状态，建议先拆出 5 分钟最小推进步"
        elif is_large_unstarted_soon:
            reason = f"体量达 {task.planned_minutes}m 且临近截止尚无执行记录"
        elif is_overdue_large:
            reason = f"已逾期且计划时长 {task.planned_minutes}m 偏大"
        elif deferrals >= 1 and task.planned_minutes > 90:
            reason = f"已顺延 {deferrals} 次且计划时长 {task.planned_minutes}m 偏大，建议拆分为小步"

        if reason is None:
            continue

        rank_key = (
            -deferrals,
            0 if is_blocked else 1,
            -task.planned_minutes,
            task.id,
        )
        friction_ranked.append(
            (
                rank_key,
                {
                    "taskId": task.public_id,
                    "goalId": goal.public_id,
                    "title": task.title,
                    "plannedMinutes": task.planned_minutes,
                    "deferralCount": deferrals,
                    "reason": reason,
                },
            )
        )

    friction_ranked.sort(key=lambda item: item[0])
    friction_candidates = [item[1] for item in friction_ranked[:10]]

    return {
        "sampleCount": sample_count,
        "confidence": confidence,
        "optimismRatio": optimism_ratio,
        "completionRate30d": completion_rate_30d,
        "deferralRateOver90m": deferral_rate_over_90m,
        "byCategory": by_category,
        "energyCurve24h": energy_curve_24h,
        "goldenWindows": golden_windows,
        "frictionCandidates": friction_candidates,
    }
