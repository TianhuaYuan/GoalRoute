"""Real-data Life RPG gamification & Weekly Chronicle engine (GoalRoute Window 13).

Computes deterministic RPG progression (level, XP, Chinese rank title, 5-axis
attribute radar with explainable ``basis``, 8 achievement badges, 3 dynamic
daily quests, and real-time life progress bars) as well as a magazine-style
Weekly Chronicle JSON + Markdown digest strictly from the authenticated user's
PostgreSQL rows (`goals`, `stages`, `tasks`, `execution_logs`, `review_cards`,
`personal_skills`).

Engineering invariants:
- 100% real user-scoped PostgreSQL data; zero fake/hardcoded progress.
- Batch-fetched in <= 6 SQL queries and aggregated in memory in O(N) (<50ms at
  100+ execution logs, zero N+1 loops).
- Zero-division and cold-start safe: an empty 0-goal account cleanly returns
  level=1, xp=0, progressPct=0.0, all 5 attributes, all 8 badges, 3 cold-start
  daily quests, accurate lifeProgress, and a valid weekly chronicle.
- Strict cross-user isolation: every query filters by ``user.id``, and optional
  ``goalId`` is verified via ``resolve_owned_goal`` (404 ``RESOURCE_NOT_FOUND``).
"""

from __future__ import annotations

import calendar
from collections import defaultdict
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta
from typing import Any, Literal
from zoneinfo import ZoneInfo

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.agent_memory import PersonalSkill
from app.models.channels_telemetry import ReviewCard
from app.models.entities import ExecutionLog, Goal, Stage, Task, User
from app.services.cognitive_twin import resolve_user_zone
from app.services.integrations.telemetry_inbox import resolve_owned_goal

MAX_RPG_LEVEL: int = 99
DAILY_FOCUS_TARGET_MINUTES: int = 30
MIN_CHRONICLE_DAYS: int = 7
MAX_CHRONICLE_DAYS: int = 30

QuestTargetType = Literal["task", "review_card", "execution_log", "goal"]

_RANK_TIERS: tuple[tuple[int, str], ...] = (
    (25, "人生副本大师"),
    (17, "时空校准官"),
    (12, "知识铸造师"),
    (8, "心流领航员"),
    (5, "破壁行者"),
    (3, "节奏架构师"),
    (1, "初阶行者"),
)


@dataclass(frozen=True)
class _UserRpgDataset:
    goals: list[Goal]
    stages: list[Stage]
    tasks: list[Task]
    logs: list[ExecutionLog]
    review_cards: list[ReviewCard]
    personal_skills: list[PersonalSkill]


@dataclass(frozen=True)
class _RpgCoreMetrics:
    level: int
    title: str
    xp: int
    next_level_xp: int
    progress_pct: float
    streak_days: int
    tasks_completed: int
    tasks_in_progress: int
    completed_stages_count: int
    total_focus_minutes: int
    total_repetitions: int
    enabled_skills_count: int
    recovered_blockers_count: int
    blocked_logged_tasks_count: int
    accurate_estimation_count: int
    actual_by_task: dict[int, int]
    blocked_task_ids: set[int]
    latest_blocker_note_by_task: dict[int, str]
    tasks_by_id: dict[int, Task]
    stages_by_id: dict[int, Stage]
    goals_by_id: dict[int, Goal]
    completed_stage_ids: set[int]


def _ensure_utc(value: datetime) -> datetime:
    if value.tzinfo is None:
        return value.replace(tzinfo=UTC)
    return value.astimezone(UTC)


def _local_date(value: datetime, zone: ZoneInfo) -> date:
    return _ensure_utc(value).astimezone(zone).date()


def _clamp_score(value: float) -> int:
    return max(0, min(100, int(round(value))))


def _truncate(text: str, max_len: int) -> str:
    cleaned = " ".join(text.strip().split())
    if len(cleaned) <= max_len:
        return cleaned
    return cleaned[: max(1, max_len - 1)] + "…"


def xp_for_level(level: int) -> int:
    """Return cumulative XP required to reach ``level`` (1-indexed, capped at 99).

    ``xp_for_level(1) == 0`` and step from ``k`` to ``k + 1`` is ``120 + 30 * k``
    (Lv1->2 needs 150, Lv2->3 needs 180, etc.).
    """
    clamped = max(1, min(MAX_RPG_LEVEL, int(level)))
    n = clamped - 1
    return 120 * n + 15 * n * (n + 1)


def level_from_xp(xp: int) -> tuple[int, int, float]:
    """Compute ``(level, next_level_xp, progress_pct)`` monotonically from ``xp``."""
    safe_xp = max(0, int(xp))
    level = 1
    while level < MAX_RPG_LEVEL and safe_xp >= xp_for_level(level + 1):
        level += 1

    if level >= MAX_RPG_LEVEL:
        cap_xp = max(safe_xp, xp_for_level(MAX_RPG_LEVEL))
        return MAX_RPG_LEVEL, cap_xp, 100.0

    floor_xp = xp_for_level(level)
    next_xp = xp_for_level(level + 1)
    span = next_xp - floor_xp
    pct = round(max(0.0, min(100.0, ((safe_xp - floor_xp) / span) * 100.0)), 1)
    return level, next_xp, pct


def title_for_level(level: int) -> str:
    """Map an RPG level (1..99) to its Chinese rank title."""
    for threshold, label in _RANK_TIERS:
        if level >= threshold:
            return label
    return "初阶行者"


def _compute_streak_days(active_dates: set[date], today: date) -> int:
    """Count consecutive days with execution logs ending today or yesterday."""
    if today in active_dates:
        cursor = today
    elif (today - timedelta(days=1)) in active_dates:
        cursor = today - timedelta(days=1)
    else:
        return 0

    streak = 0
    while cursor in active_dates:
        streak += 1
        cursor -= timedelta(days=1)
    return streak


def _load_user_rpg_dataset(
    session: Session,
    *,
    user_id: int,
    goal_public_id: str | None = None,
) -> _UserRpgDataset:
    """Batch-load all user-scoped RPG entities in <= 6 SQL queries (zero N+1)."""
    owned_goal: Goal | None = None
    if goal_public_id is not None:
        owned_goal = resolve_owned_goal(session, goal_public_id, user_id)
        goals = [owned_goal]
    else:
        goals = list(
            session.execute(
                select(Goal).where(Goal.user_id == user_id).order_by(Goal.id.asc())
            )
            .scalars()
            .all()
        )

    goal_ids = [g.id for g in goals]
    stages: list[Stage] = []
    tasks: list[Task] = []
    logs: list[ExecutionLog] = []

    if goal_ids:
        stages = list(
            session.execute(
                select(Stage)
                .join(Goal, Goal.id == Stage.goal_id)
                .where(Goal.user_id == user_id, Stage.goal_id.in_(goal_ids))
                .order_by(Stage.goal_id.asc(), Stage.order_index.asc(), Stage.id.asc())
            )
            .scalars()
            .all()
        )
        tasks = list(
            session.execute(
                select(Task)
                .join(Goal, Goal.id == Task.goal_id)
                .where(Goal.user_id == user_id, Task.goal_id.in_(goal_ids))
                .order_by(Task.id.asc())
            )
            .scalars()
            .all()
        )
        log_stmt = (
            select(ExecutionLog)
            .where(ExecutionLog.user_id == user_id, ExecutionLog.goal_id.in_(goal_ids))
            .order_by(ExecutionLog.recorded_at.asc(), ExecutionLog.id.asc())
        )
        logs = list(session.execute(log_stmt).scalars().all())

    review_stmt = select(ReviewCard).where(ReviewCard.user_id == user_id)
    if owned_goal is not None:
        review_stmt = review_stmt.where(ReviewCard.goal_id == owned_goal.id)
    review_cards = list(
        session.execute(
            review_stmt.order_by(ReviewCard.due_date.asc(), ReviewCard.id.asc())
        )
        .scalars()
        .all()
    )

    personal_skills = list(
        session.execute(
            select(PersonalSkill)
            .where(PersonalSkill.user_id == user_id)
            .order_by(PersonalSkill.updated_at.desc(), PersonalSkill.id.desc())
        )
        .scalars()
        .all()
    )

    return _UserRpgDataset(
        goals=goals,
        stages=stages,
        tasks=tasks,
        logs=logs,
        review_cards=review_cards,
        personal_skills=personal_skills,
    )


def _aggregate_core_metrics(
    dataset: _UserRpgDataset,
    *,
    zone: ZoneInfo,
    today: date,
) -> _RpgCoreMetrics:
    """Single-pass O(N) aggregation of XP, level, streak, and badge counters."""
    goals_by_id = {g.id: g for g in dataset.goals}
    stages_by_id = {s.id: s for s in dataset.stages}
    tasks_by_id = {t.id: t for t in dataset.tasks}

    actual_by_task: dict[int, int] = defaultdict(int)
    blocked_task_ids: set[int] = set()
    latest_blocker_note_by_task: dict[int, str] = {}
    active_dates: set[date] = set()
    total_focus_minutes = 0
    logs_xp = 0

    for log in dataset.logs:
        mins = max(0, int(log.actual_minutes))
        total_focus_minutes += mins
        actual_by_task[log.task_id] += mins
        logs_xp += 20 + min(mins, 180) // 3

        local_day = _local_date(log.recorded_at, zone)
        if local_day <= today:
            active_dates.add(local_day)

        blocker_note = (log.blocked_reason or "").strip()
        if blocker_note:
            blocked_task_ids.add(log.task_id)
            latest_blocker_note_by_task[log.task_id] = blocker_note

    streak_days = _compute_streak_days(active_dates, today)

    tasks_by_stage: dict[int, list[Task]] = defaultdict(list)
    tasks_completed = 0
    tasks_in_progress = 0
    recovered_blockers_count = 0
    accurate_estimation_count = 0
    tasks_xp = 0

    for task in dataset.tasks:
        tasks_by_stage[task.stage_id].append(task)
        if task.status == "COMPLETED":
            tasks_completed += 1
            tasks_xp += 80
            if task.id in blocked_task_ids:
                recovered_blockers_count += 1
                tasks_xp += 20
            planned = max(0, int(task.planned_minutes))
            actual = actual_by_task.get(task.id, 0)
            if planned > 0 and actual > 0 and abs(actual - planned) * 4 <= planned:
                accurate_estimation_count += 1
        elif task.status == "IN_PROGRESS":
            tasks_in_progress += 1
            tasks_xp += 15

    completed_stage_ids: set[int] = set()
    for stage in dataset.stages:
        stage_tasks = tasks_by_stage.get(stage.id, [])
        if stage_tasks and all(t.status == "COMPLETED" for t in stage_tasks):
            completed_stage_ids.add(stage.id)
    completed_stages_count = len(completed_stage_ids)
    stages_xp = completed_stages_count * 50

    total_repetitions = 0
    cards_xp = 0
    for card in dataset.review_cards:
        reps = max(0, int(card.repetitions))
        total_repetitions += reps
        cards_xp += 10 + 15 * min(reps, 10)

    enabled_skills_count = 0
    skills_xp = 0
    for skill in dataset.personal_skills:
        if skill.enabled:
            enabled_skills_count += 1
            skills_xp += 60
        else:
            skills_xp += 20

    streak_xp = 25 * min(streak_days, 30)
    total_xp = tasks_xp + stages_xp + logs_xp + cards_xp + skills_xp + streak_xp

    level, next_level_xp, progress_pct = level_from_xp(total_xp)
    title = title_for_level(level)

    return _RpgCoreMetrics(
        level=level,
        title=title,
        xp=total_xp,
        next_level_xp=next_level_xp,
        progress_pct=progress_pct,
        streak_days=streak_days,
        tasks_completed=tasks_completed,
        tasks_in_progress=tasks_in_progress,
        completed_stages_count=completed_stages_count,
        total_focus_minutes=total_focus_minutes,
        total_repetitions=total_repetitions,
        enabled_skills_count=enabled_skills_count,
        recovered_blockers_count=recovered_blockers_count,
        blocked_logged_tasks_count=len(blocked_task_ids),
        accurate_estimation_count=accurate_estimation_count,
        actual_by_task=dict(actual_by_task),
        blocked_task_ids=blocked_task_ids,
        latest_blocker_note_by_task=latest_blocker_note_by_task,
        tasks_by_id=tasks_by_id,
        stages_by_id=stages_by_id,
        goals_by_id=goals_by_id,
        completed_stage_ids=completed_stage_ids,
    )


def _build_attributes(
    dataset: _UserRpgDataset,
    core: _RpgCoreMetrics,
) -> dict[str, dict[str, Any]]:
    tasks_total = len(dataset.tasks)
    stages_count = len(dataset.stages)
    logs_count = len(dataset.logs)
    cards_count = len(dataset.review_cards)
    skills_count = len(dataset.personal_skills)

    # 1. Execution (执行力)
    if tasks_total == 0 and logs_count == 0:
        execution_score = 0
        execution_basis = "暂无任务与执行记录；创建目标并完成首个任务即可点亮执行力。"
    else:
        effective_ratio = (
            min(1.0, (core.tasks_completed + 0.35 * core.tasks_in_progress) / tasks_total)
            if tasks_total > 0
            else 0.0
        )
        volume_pts = min(25.0, core.tasks_completed * 5.0 + min(logs_count, 10) * 1.0)
        stage_pts = min(10.0, core.completed_stages_count * 5.0)
        execution_score = _clamp_score(effective_ratio * 65.0 + volume_pts + stage_pts)
        execution_basis = (
            f"已完成 {core.tasks_completed}/{tasks_total} 个任务、"
            f"达成 {core.completed_stages_count}/{stages_count} 个完整阶段（共 {logs_count} 条执行日志）。"
        )

    # 2. Focus (专注深度)
    if logs_count == 0 or core.total_focus_minutes == 0:
        focus_score = 0
        focus_basis = "尚无专注时长记录；提交执行日志累计专注分钟数后自动评估。"
    else:
        avg_minutes = core.total_focus_minutes / logs_count
        vol_pts = min(55.0, (core.total_focus_minutes / 300.0) * 55.0)
        depth_pts = min(25.0, (avg_minutes / 45.0) * 25.0)
        streak_pts = min(20.0, (core.streak_days / 7.0) * 20.0)
        focus_score = _clamp_score(vol_pts + depth_pts + streak_pts)
        focus_basis = (
            f"累计专注 {core.total_focus_minutes} 分钟（{logs_count} 条记录，单次均值 {avg_minutes:.1f} 分钟），"
            f"连续打卡 {core.streak_days} 天。"
        )

    # 3. Mastery (知识沉淀)
    if cards_count == 0 and skills_count == 0:
        mastery_score = 0
        mastery_basis = "暂无闪卡或个人方法卡；通过 SM-2 闪卡复习或沉淀个人方法卡提升知识沉淀。"
    else:
        cards_pts = min(25.0, cards_count * 5.0)
        reps_pts = min(35.0, core.total_repetitions * 4.0)
        disabled_skills = skills_count - core.enabled_skills_count
        skills_pts = min(40.0, core.enabled_skills_count * 15.0 + disabled_skills * 5.0)
        mastery_score = _clamp_score(cards_pts + reps_pts + skills_pts)
        mastery_basis = (
            f"累计沉淀 {cards_count} 张闪卡（复习 {core.total_repetitions} 次）"
            f"与 {core.enabled_skills_count}/{skills_count} 张已启用个人方法卡。"
        )

    # 4. Calibration (估时准度)
    completed_samples: list[tuple[int, int]] = []
    fallback_samples: list[tuple[int, int]] = []
    for task in dataset.tasks:
        planned = max(0, int(task.planned_minutes))
        actual = core.actual_by_task.get(task.id, 0)
        if planned > 0 and actual > 0:
            fallback_samples.append((planned, actual))
            if task.status == "COMPLETED":
                completed_samples.append((planned, actual))

    cal_samples = completed_samples if completed_samples else fallback_samples
    if not cal_samples:
        calibration_score = 0
        calibration_basis = "尚无计划与实际耗时对照样本；完成带计划时长的任务并记录耗时后自动校准。"
    else:
        rel_errors = [min(abs(actual - planned) / planned, 2.0) for planned, actual in cal_samples]
        mean_err = sum(rel_errors) / len(rel_errors)
        avg_ratio = sum(actual / planned for planned, actual in cal_samples) / len(cal_samples)
        raw_accuracy = max(0.0, 100.0 * (1.0 - mean_err))
        sample_factor = 0.75 + 0.25 * min(1.0, len(cal_samples) / 3.0)
        calibration_score = _clamp_score(raw_accuracy * sample_factor)
        calibration_basis = (
            f"基于 {len(cal_samples)} 项耗时样本（平均偏差 {round(mean_err * 100)}%，实估比 {avg_ratio:.2f}x），"
            f"其中 {core.accurate_estimation_count} 项达 ±25% 精准估时。"
        )

    # 5. Grit (破阻韧性)
    if core.blocked_logged_tasks_count > 0:
        recovery_rate = core.recovered_blockers_count / core.blocked_logged_tasks_count
        recovery_pts = recovery_rate * 45.0 + min(20.0, core.recovered_blockers_count * 10.0)
        streak_resilience = min(35.0, core.streak_days * 5.0)
        grit_score = _clamp_score(recovery_pts + streak_resilience)
        grit_basis = (
            f"遭遇 {core.blocked_logged_tasks_count} 项受阻任务并成功攻克 {core.recovered_blockers_count} 项"
            f"（破阻率 {round(recovery_rate * 100)}%），当前连续打卡 {core.streak_days} 天。"
        )
    elif core.streak_days > 0 or core.tasks_completed > 0:
        grit_score = _clamp_score(
            min(45.0, core.streak_days * 6.5) + min(20.0, core.tasks_completed * 4.0)
        )
        grit_basis = (
            f"尚无受阻记录，依靠连续打卡 {core.streak_days} 天与完成 {core.tasks_completed} 项任务维持稳健推进。"
        )
    else:
        grit_score = 0
        grit_basis = "暂无破阻或连续打卡记录；在受阻后记录原因并攻克任务，或保持连续打卡即可提升韧性。"

    return {
        "execution": {"score": execution_score, "label": "执行力", "basis": execution_basis},
        "focus": {"score": focus_score, "label": "专注深度", "basis": focus_basis},
        "mastery": {"score": mastery_score, "label": "知识沉淀", "basis": mastery_basis},
        "calibration": {
            "score": calibration_score,
            "label": "估时准度",
            "basis": calibration_basis,
        },
        "grit": {"score": grit_score, "label": "破阻韧性", "basis": grit_basis},
    }


def _build_badges(
    dataset: _UserRpgDataset,
    core: _RpgCoreMetrics,
) -> list[dict[str, Any]]:
    specs: tuple[tuple[str, str, str, int, int, str], ...] = (
        (
            "barrier_breaker",
            "破壁先锋",
            "记录受阻原因并最终攻克完成至少 1 项受阻任务。",
            core.recovered_blockers_count,
            1,
            "个破阻任务",
        ),
        (
            "estimation_master",
            "估时大师",
            "完成至少 3 项实际耗时与计划时长偏差在 ±25% 以内的任务。",
            core.accurate_estimation_count,
            3,
            "项精准估时任务",
        ),
        (
            "streak_keeper",
            "连胜守望",
            "保持连续执行打卡至少 7 天，锻造稳定节奏。",
            core.streak_days,
            7,
            "天连续打卡",
        ),
        (
            "podcast_scholar",
            "播客学者",
            "累计完成至少 5 次 SM-2 闪卡巩固复习。",
            core.total_repetitions,
            5,
            "次闪卡巩固",
        ),
        (
            "knowledge_forger",
            "知识锻造师",
            "沉淀并启用至少 2 张个人方法卡（SKILL.md）。",
            core.enabled_skills_count,
            2,
            "张个人方法卡",
        ),
        (
            "first_spark",
            "星火初燃",
            "提交首条真实执行日志，点亮个人执行闭环。",
            len(dataset.logs),
            1,
            "条执行日志",
        ),
        (
            "deep_flow_voyager",
            "心流航海家",
            "累计投入至少 300 分钟深度专注时长。",
            core.total_focus_minutes,
            300,
            "分钟专注时长",
        ),
        (
            "milestone_architect",
            "里程碑建筑师",
            "将至少 1 个包含任务的完整阶段全部推进至完成状态。",
            core.completed_stages_count,
            1,
            "个完整阶段",
        ),
    )

    badges: list[dict[str, Any]] = []
    for badge_id, name, description, raw_progress, target, metric_label in specs:
        progress = max(0, int(raw_progress))
        badges.append(
            {
                "id": badge_id,
                "name": name,
                "description": description,
                "unlocked": progress >= target,
                "progress": progress,
                "target": target,
                "metricLabel": metric_label,
            }
        )
    return badges


def _build_daily_quests(
    dataset: _UserRpgDataset,
    core: _RpgCoreMetrics,
    *,
    zone: ZoneInfo,
    today: date,
) -> list[dict[str, Any]]:
    today_logs = [
        log for log in dataset.logs if _local_date(log.recorded_at, zone) == today
    ]
    today_minutes = sum(max(0, int(log.actual_minutes)) for log in today_logs)
    task_ids_logged_today = {log.task_id for log in today_logs}

    completed_today_tasks = [
        t
        for t in dataset.tasks
        if t.status == "COMPLETED"
        and (
            (t.completed_at is not None and _local_date(t.completed_at, zone) == today)
            or (t.id in task_ids_logged_today)
        )
    ]

    status_rank = {"BLOCKED": 0, "IN_PROGRESS": 1, "TODO": 2}
    unfinished_tasks = [t for t in dataset.tasks if t.status != "COMPLETED"]
    unfinished_tasks.sort(
        key=lambda t: (
            status_rank.get(t.status, 3),
            t.due_date is None,
            t.due_date or date.max,
            t.id,
        )
    )

    # Quest 1: Task execution / breakthrough
    if completed_today_tasks:
        latest_done = max(
            completed_today_tasks,
            key=lambda t: (
                _ensure_utc(t.completed_at) if t.completed_at is not None else _ensure_utc(t.updated_at),
                t.id,
            ),
        )
        quest_task: dict[str, Any] = {
            "questId": "daily_task_push",
            "title": f"攻克任务：{_truncate(latest_done.title, 28)}",
            "xpReward": 80,
            "completed": True,
            "targetType": "task",
            "targetId": latest_done.public_id,
            "progressText": f"今日已完成 {len(completed_today_tasks)} 项任务",
        }
    elif unfinished_tasks:
        top_task = unfinished_tasks[0]
        if top_task.status == "BLOCKED":
            q_title = f"破阻攻坚：{_truncate(top_task.title, 28)}"
            q_progress = "当前处于受阻状态，待破局完成"
            q_reward = 100
        else:
            q_title = f"推进核心任务：{_truncate(top_task.title, 26)}"
            q_progress = f"计划 {max(0, int(top_task.planned_minutes))} 分钟，待推进完成"
            q_reward = 80
        quest_task = {
            "questId": "daily_task_push",
            "title": q_title,
            "xpReward": q_reward,
            "completed": False,
            "targetType": "task",
            "targetId": top_task.public_id,
            "progressText": q_progress,
        }
    elif dataset.tasks and core.tasks_completed == len(dataset.tasks):
        last_completed = dataset.tasks[-1]
        quest_task = {
            "questId": "daily_task_push",
            "title": f"阶段收官：{_truncate(last_completed.title, 28)}",
            "xpReward": 80,
            "completed": True,
            "targetType": "task",
            "targetId": last_completed.public_id,
            "progressText": f"全部 {core.tasks_completed}/{len(dataset.tasks)} 项任务已完成",
        }
    elif dataset.goals:
        first_goal = dataset.goals[0]
        quest_task = {
            "questId": "daily_task_push",
            "title": f"为目标「{_truncate(first_goal.title, 22)}」拆解首个任务",
            "xpReward": 60,
            "completed": False,
            "targetType": "goal",
            "targetId": first_goal.public_id,
            "progressText": "0/1 可执行任务待拆解",
        }
    else:
        quest_task = {
            "questId": "daily_task_push",
            "title": "创建首个核心目标，开启人生副本",
            "xpReward": 60,
            "completed": False,
            "targetType": "goal",
            "targetId": None,
            "progressText": "0/1 核心目标待创建",
        }

    # Quest 2: SM-2 review card consolidation
    due_cards = [c for c in dataset.review_cards if c.due_date <= today]
    reviewed_today_cards = [
        c
        for c in dataset.review_cards
        if c.last_reviewed_at is not None and _local_date(c.last_reviewed_at, zone) == today
    ]
    if due_cards:
        next_card = due_cards[0]
        quest_review: dict[str, Any] = {
            "questId": "daily_review_cards",
            "title": f"闪卡巩固：{_truncate(next_card.front, 26)}",
            "xpReward": 40,
            "completed": False,
            "targetType": "review_card",
            "targetId": next_card.public_id,
            "progressText": f"待复习 {len(due_cards)} 张（今日已复习 {len(reviewed_today_cards)} 张）",
        }
    elif dataset.review_cards:
        ref_card = reviewed_today_cards[0] if reviewed_today_cards else dataset.review_cards[0]
        progress_msg = (
            f"今日已复习 {len(reviewed_today_cards)} 张，到期闪卡已清零"
            if reviewed_today_cards
            else f"共 {len(dataset.review_cards)} 张闪卡，今日无到期卡片"
        )
        quest_review = {
            "questId": "daily_review_cards",
            "title": "完成今日到期闪卡复习",
            "xpReward": 40,
            "completed": True,
            "targetType": "review_card",
            "targetId": ref_card.public_id,
            "progressText": progress_msg,
        }
    else:
        quest_review = {
            "questId": "daily_review_cards",
            "title": "创建并复习首张 SM-2 知识闪卡",
            "xpReward": 40,
            "completed": False,
            "targetType": "review_card",
            "targetId": None,
            "progressText": "0/1 闪卡待建立",
        }

    # Quest 3: Daily 30-minute focus check-in
    focus_done = today_minutes >= DAILY_FOCUS_TARGET_MINUTES
    latest_today_log_id = today_logs[-1].public_id if today_logs else None
    quest_focus: dict[str, Any] = {
        "questId": "daily_focus_checkin",
        "title": (
            f"今日深度专注打卡（{DAILY_FOCUS_TARGET_MINUTES} 分钟）"
            if focus_done
            else f"完成今日 {DAILY_FOCUS_TARGET_MINUTES} 分钟深度专注打卡"
        ),
        "xpReward": 50,
        "completed": focus_done,
        "targetType": "execution_log",
        "targetId": latest_today_log_id,
        "progressText": (
            f"今日已专注 {today_minutes}/{DAILY_FOCUS_TARGET_MINUTES} 分钟，达成打卡！"
            if focus_done
            else f"今日已专注 {today_minutes}/{DAILY_FOCUS_TARGET_MINUTES} 分钟"
        ),
    }

    return [quest_task, quest_review, quest_focus]


def compute_life_progress(
    *,
    local_now: datetime,
    timezone_name: str,
) -> dict[str, Any]:
    """Compute exact year, month, and day progress bars in the user's timezone."""
    today = local_now.date()

    total_year_days = 366 if calendar.isleap(today.year) else 365
    elapsed_year_days = today.timetuple().tm_yday
    remaining_year_days = max(0, total_year_days - elapsed_year_days)
    year_pct = round((elapsed_year_days / total_year_days) * 100.0, 1)

    total_month_days = calendar.monthrange(today.year, today.month)[1]
    elapsed_month_days = today.day
    remaining_month_days = max(0, total_month_days - elapsed_month_days)
    month_pct = round((elapsed_month_days / total_month_days) * 100.0, 1)

    total_day_minutes = 24 * 60
    elapsed_day_minutes = local_now.hour * 60 + local_now.minute
    remaining_day_minutes = max(0, total_day_minutes - elapsed_day_minutes)
    day_pct = round((elapsed_day_minutes / total_day_minutes) * 100.0, 1)

    return {
        "timezone": timezone_name,
        "currentDate": today.isoformat(),
        "year": {
            "label": f"{today.year} 年",
            "elapsedDays": elapsed_year_days,
            "totalDays": total_year_days,
            "remainingDays": remaining_year_days,
            "progressPct": year_pct,
        },
        "month": {
            "label": f"{today.year} 年 {today.month:02d} 月",
            "elapsedDays": elapsed_month_days,
            "totalDays": total_month_days,
            "remainingDays": remaining_month_days,
            "progressPct": month_pct,
        },
        "day": {
            "label": f"{today.isoformat()} {local_now.strftime('%H:%M')}",
            "elapsedMinutes": elapsed_day_minutes,
            "totalMinutes": total_day_minutes,
            "remainingMinutes": remaining_day_minutes,
            "progressPct": day_pct,
        },
    }


def _compute_golden_focus_window(
    logs: list[ExecutionLog],
    *,
    zone: ZoneInfo,
) -> str:
    """Identify the peak focus window in O(N) without extra DB queries."""
    if not logs:
        return "09:00-11:00（默认推荐窗口）"

    minutes_by_hour: list[int] = [0] * 24
    for log in logs:
        hour = _ensure_utc(log.recorded_at).astimezone(zone).hour
        minutes_by_hour[hour] += max(1, int(log.actual_minutes))

    active_hours = [h for h, mins in enumerate(minutes_by_hour) if mins > 0]
    if not active_hours:
        return "09:00-11:00（默认推荐窗口）"
    if len(active_hours) == 1:
        h = active_hours[0]
        return f"{h:02d}:00-{h + 1:02d}:00"

    best_start = max(
        range(23),
        key=lambda h: (
            minutes_by_hour[h] + minutes_by_hour[h + 1],
            minutes_by_hour[h],
            -h,
        ),
    )
    if minutes_by_hour[best_start] == 0:
        h = best_start + 1
        return f"{h:02d}:00-{h + 1:02d}:00"
    if minutes_by_hour[best_start + 1] == 0:
        return f"{best_start:02d}:00-{best_start + 1:02d}:00"
    return f"{best_start:02d}:00-{best_start + 2:02d}:00"


def build_life_rpg_profile(
    session: Session,
    user: User,
    *,
    goal_public_id: str | None = None,
    now: datetime | None = None,
) -> dict[str, Any]:
    """Build the authenticated user's real-data Life RPG profile."""
    zone = resolve_user_zone(user.timezone)
    tz_name = str(getattr(zone, "key", "") or user.timezone or "Asia/Shanghai")
    current_utc = _ensure_utc(now) if now is not None else datetime.now(UTC)
    local_now = current_utc.astimezone(zone)
    today = local_now.date()

    dataset = _load_user_rpg_dataset(
        session,
        user_id=user.id,
        goal_public_id=goal_public_id,
    )
    core = _aggregate_core_metrics(dataset, zone=zone, today=today)

    stats = {
        "goalsCount": len(dataset.goals),
        "stagesCount": len(dataset.stages),
        "tasksTotal": len(dataset.tasks),
        "tasksCompleted": core.tasks_completed,
        "executionLogsCount": len(dataset.logs),
        "totalFocusMinutes": core.total_focus_minutes,
        "reviewCardsCount": len(dataset.review_cards),
        "personalSkillsCount": len(dataset.personal_skills),
    }

    return {
        "level": core.level,
        "title": core.title,
        "xp": core.xp,
        "nextLevelXp": core.next_level_xp,
        "progressPct": core.progress_pct,
        "streakDays": core.streak_days,
        "stats": stats,
        "attributes": _build_attributes(dataset, core),
        "badges": _build_badges(dataset, core),
        "dailyQuests": _build_daily_quests(dataset, core, zone=zone, today=today),
        "lifeProgress": compute_life_progress(local_now=local_now, timezone_name=tz_name),
    }


def build_weekly_chronicle(
    session: Session,
    user: User,
    *,
    days: int = 7,
    goal_public_id: str | None = None,
    now: datetime | None = None,
) -> dict[str, Any]:
    """Build the authenticated user's magazine-style Weekly Chronicle JSON & Markdown."""
    window_days = max(MIN_CHRONICLE_DAYS, min(MAX_CHRONICLE_DAYS, int(days)))
    zone = resolve_user_zone(user.timezone)
    current_utc = _ensure_utc(now) if now is not None else datetime.now(UTC)
    local_now = current_utc.astimezone(zone)
    today = local_now.date()
    period_start = today - timedelta(days=window_days - 1)
    date_range = f"{period_start.isoformat()} ~ {today.isoformat()}"

    iso_year, iso_week, _ = today.isocalendar()
    issue_no = f"NO.{iso_year}-W{iso_week:02d}"

    dataset = _load_user_rpg_dataset(
        session,
        user_id=user.id,
        goal_public_id=goal_public_id,
    )
    core = _aggregate_core_metrics(dataset, zone=zone, today=today)

    # Filter logs in the [period_start, today] window
    period_logs: list[ExecutionLog] = []
    period_active_dates: set[date] = set()
    period_task_ids_logged: set[int] = set()
    period_blocked_task_ids: set[int] = set()
    period_focus_minutes = 0

    for log in dataset.logs:
        local_day = _local_date(log.recorded_at, zone)
        if period_start <= local_day <= today:
            period_logs.append(log)
            period_active_dates.add(local_day)
            period_task_ids_logged.add(log.task_id)
            period_focus_minutes += max(0, int(log.actual_minutes))
            if (log.blocked_reason or "").strip():
                period_blocked_task_ids.add(log.task_id)

    # Tasks completed within the window
    period_completed_tasks: list[tuple[Task, datetime]] = []
    for task in dataset.tasks:
        if task.status != "COMPLETED":
            continue
        ref_dt = _ensure_utc(task.completed_at or task.updated_at)
        ref_day = ref_dt.astimezone(zone).date()
        if period_start <= ref_day <= today:
            period_completed_tasks.append((task, ref_dt))

    completed_task_ids_in_period = {t.id for t, _ in period_completed_tasks}

    # Recovered blockers in window
    period_recovered_blocker_tasks = [
        task
        for task in dataset.tasks
        if task.status == "COMPLETED"
        and task.id in core.blocked_task_ids
        and (task.id in completed_task_ids_in_period or task.id in period_task_ids_logged)
    ]
    recovered_blockers_count = len(period_recovered_blocker_tasks)

    # Skills created / updated in window
    new_skills = [
        skill
        for skill in dataset.personal_skills
        if period_start <= _local_date(skill.created_at, zone) <= today
    ]
    period_skills = [
        skill
        for skill in dataset.personal_skills
        if (
            period_start <= _local_date(skill.created_at, zone) <= today
            or period_start <= _local_date(skill.updated_at, zone) <= today
        )
    ]

    # Review cards practiced in window
    reviewed_cards_in_period = [
        card
        for card in dataset.review_cards
        if (
            card.last_reviewed_at is not None
            and period_start <= _local_date(card.last_reviewed_at, zone) <= today
        )
        or (
            card.last_reviewed_at is None
            and card.repetitions > 0
            and period_start <= _local_date(card.created_at, zone) <= today
        )
    ]

    active_days = len(period_active_dates)
    completed_tasks_count = len(period_completed_tasks)
    logs_count = len(period_logs)
    new_skills_count = len(new_skills)
    reviewed_cards_count = len(reviewed_cards_in_period)

    golden_focus_window = _compute_golden_focus_window(
        period_logs if period_logs else dataset.logs,
        zone=zone,
    )

    # Cover headline & editorial summary
    if period_focus_minutes > 0 and recovered_blockers_count > 0:
        cover_headline = (
            f"破壁前行：累计专注 {period_focus_minutes} 分钟，攻克 {recovered_blockers_count} 项受阻难关"
        )
    elif period_focus_minutes > 0 and completed_tasks_count > 0:
        cover_headline = (
            f"稳步跃迁：{active_days} 天活跃打卡，交付 {completed_tasks_count} 项关键任务"
        )
    elif period_focus_minutes > 0:
        cover_headline = (
            f"深耕当下：本周期累计专注 {period_focus_minutes} 分钟，持续夯实推进底座"
        )
    elif completed_tasks_count > 0:
        cover_headline = (
            f"成果落地：本周期收官 {completed_tasks_count} 项任务，稳步累积成长动能"
        )
    else:
        cover_headline = f"新卷启程：Lv.{core.level} {core.title} 的个人执行周刊已就绪"

    if logs_count > 0 or completed_tasks_count > 0 or new_skills_count > 0 or reviewed_cards_count > 0:
        editorial_summary = (
            f"在 {date_range} 的 {window_days} 天周期内，你累计投入 {period_focus_minutes} 分钟专注时间"
            f"（{logs_count} 条执行日志，活跃 {active_days} 天），完成 {completed_tasks_count} 项任务，"
            f"攻克 {recovered_blockers_count} 项受阻瓶颈，巩固 {reviewed_cards_count} 张闪卡，"
            f"新增 {new_skills_count} 张个人方法卡。当前人生副本等级 Lv.{core.level}「{core.title}」"
            f"（累计 {core.xp} XP，黄金专注时段 {golden_focus_window}）。"
        )
    else:
        editorial_summary = (
            f"欢迎翻开 {issue_no} 期 GoalRoute 个人执行周刊（{date_range}）。"
            f"你当前处于 Lv.{core.level}「{core.title}」，本周期尚无执行日志与完工记录；"
            f"创建首个目标并记录 30 分钟专注后，下一期周刊将自动为你编排战绩与破阻复盘。"
        )

    metrics = {
        "totalFocusMinutes": period_focus_minutes,
        "logsCount": logs_count,
        "completedTasksCount": completed_tasks_count,
        "recoveredBlockersCount": recovered_blockers_count,
        "newSkillsCount": new_skills_count,
        "reviewedCardsCount": reviewed_cards_count,
        "activeDays": active_days,
        "level": core.level,
        "title": core.title,
    }

    # Highlights (guaranteed non-empty)
    highlights: list[dict[str, str]] = []
    if period_focus_minutes > 0:
        highlights.append(
            {
                "category": "focus",
                "title": "深度专注蓄能",
                "detail": f"本周期共记录 {logs_count} 次执行，活跃 {active_days}/{window_days} 天，黄金时段集中在 {golden_focus_window}。",
                "metric": f"{period_focus_minutes} 分钟",
            }
        )
    if completed_tasks_count > 0:
        highlights.append(
            {
                "category": "execution",
                "title": "关键任务交付",
                "detail": f"按计划完成 {completed_tasks_count} 项任务，持续推动人生副本主线进度。",
                "metric": f"{completed_tasks_count} 项完成",
            }
        )
    if recovered_blockers_count > 0:
        highlights.append(
            {
                "category": "grit",
                "title": "破阻攻坚突破",
                "detail": f"直面并攻克 {recovered_blockers_count} 项曾受阻的任务，积累高质量韧性经验。",
                "metric": f"{recovered_blockers_count} 项破阻",
            }
        )
    if new_skills_count > 0 or reviewed_cards_count > 0:
        highlights.append(
            {
                "category": "mastery",
                "title": "知识体系沉淀",
                "detail": f"本周期新增 {new_skills_count} 张个人方法卡并巩固 {reviewed_cards_count} 张 SM-2 闪卡。",
                "metric": f"{new_skills_count} 方法卡 / {reviewed_cards_count} 闪卡",
            }
        )
    if not highlights:
        highlights.append(
            {
                "category": "onboarding",
                "title": "人生副本启航",
                "detail": "完成首个可执行任务或提交首条专注日志，周刊会自动收录你的每一次高光推进。",
                "metric": f"Lv.{core.level} · {core.xp} XP",
            }
        )

    # Top wins
    raw_wins: list[dict[str, Any]] = []
    for task, done_at in period_completed_tasks:
        is_recovered = task.id in core.blocked_task_ids
        xp_earned = 100 if is_recovered else 80
        goal_obj = core.goals_by_id.get(task.goal_id)
        goal_prefix = f"所属目标「{goal_obj.title}」 · " if goal_obj is not None else ""
        actual_mins = core.actual_by_task.get(task.id, 0)
        raw_wins.append(
            {
                "kind": "blocker_overcome" if is_recovered else "task_completed",
                "title": task.title,
                "detail": (
                    f"{goal_prefix}克服阻塞并完成交付（累计投入 {actual_mins} 分钟）"
                    if is_recovered
                    else f"{goal_prefix}任务顺利交付（累计投入 {actual_mins} 分钟）"
                ),
                "xpEarned": xp_earned,
                "occurredAt": done_at,
            }
        )

    for skill in new_skills:
        raw_wins.append(
            {
                "kind": "skill_forged",
                "title": f"沉淀方法卡：{skill.title}",
                "detail": _truncate(skill.strategy, 90),
                "xpEarned": 60 if skill.enabled else 20,
                "occurredAt": _ensure_utc(skill.created_at),
            }
        )

    if len(raw_wins) < 5 and period_logs:
        top_logs = sorted(
            period_logs,
            key=lambda lg: (-max(0, int(lg.actual_minutes)), -_ensure_utc(lg.recorded_at).timestamp()),
        )[: 5 - len(raw_wins)]
        for log in top_logs:
            mins = max(0, int(log.actual_minutes))
            task_obj = core.tasks_by_id.get(log.task_id)
            task_title = task_obj.title if task_obj is not None else "专注推进"
            raw_wins.append(
                {
                    "kind": "focus_session",
                    "title": f"深度专注：{task_title}",
                    "detail": _truncate(log.content, 90) or f"完成 {mins} 分钟专注执行",
                    "xpEarned": 20 + min(mins, 180) // 3,
                    "occurredAt": _ensure_utc(log.recorded_at),
                }
            )

    raw_wins.sort(key=lambda w: (-int(w["xpEarned"]), -w["occurredAt"].timestamp()))
    top_wins = raw_wins[:8]

    # Overcome blockers (recovered blockers first, plus any tasks with blocked_reason logged in window)
    blocker_candidate_ids = {t.id for t in period_recovered_blocker_tasks} | period_blocked_task_ids
    overcome_blockers: list[dict[str, Any]] = []
    for task_id in blocker_candidate_ids:
        task_obj = core.tasks_by_id.get(task_id)
        if task_obj is None:
            continue
        blocker_note = core.latest_blocker_note_by_task.get(task_id, "").strip()
        if not blocker_note:
            continue
        overcome_blockers.append(
            {
                "taskId": task_obj.public_id,
                "taskTitle": task_obj.title,
                "blockerNote": _truncate(blocker_note, 200),
                "status": task_obj.status,
                "loggedMinutes": core.actual_by_task.get(task_id, 0),
            }
        )
    overcome_blockers.sort(
        key=lambda item: (
            0 if item["status"] == "COMPLETED" else 1,
            -int(item["loggedMinutes"]),
            str(item["taskId"]),
        )
    )

    # Acquired skills
    acquired_skills: list[dict[str, Any]] = [
        {
            "skillId": skill.public_id,
            "title": skill.title,
            "strategy": _truncate(skill.strategy, 240),
            "confidence": round(float(skill.confidence), 2),
        }
        for skill in period_skills[:10]
    ]

    # Next week focus (guaranteed non-empty)
    next_week_focus: list[str] = []
    blocked_open = [t for t in dataset.tasks if t.status == "BLOCKED"]
    for task in blocked_open[:2]:
        next_week_focus.append(
            f"优先疏通受阻任务「{task.title}」（计划 {max(0, int(task.planned_minutes))} 分钟），拆出 10 分钟最小突破步。"
        )

    due_cards_now = [c for c in dataset.review_cards if c.due_date <= today]
    if due_cards_now:
        next_week_focus.append(
            f"清空 {len(due_cards_now)} 张到期 SM-2 闪卡，巩固长期记忆曲线。"
        )

    active_open = [t for t in dataset.tasks if t.status in ("IN_PROGRESS", "TODO")]
    active_open.sort(
        key=lambda t: (
            0 if t.status == "IN_PROGRESS" else 1,
            t.due_date is None,
            t.due_date or date.max,
            t.id,
        )
    )
    for task in active_open:
        if len(next_week_focus) >= 3:
            break
        due_hint = f"，截止 {task.due_date.isoformat()}" if task.due_date is not None else ""
        next_week_focus.append(
            f"推进关键任务「{task.title}」（计划 {max(0, int(task.planned_minutes))} 分钟{due_hint}）。"
        )

    if period_focus_minutes > 0:
        next_week_focus.append(
            f"将高认知负荷任务锁定在黄金专注时段 {golden_focus_window}，稳固连续打卡势头。"
        )

    if not next_week_focus:
        next_week_focus = [
            "创建首个核心目标并拆解 2~3 个可执行小任务，启动个人执行闭环。",
            "每日完成至少 30 分钟深度专注并记录执行日志，点亮星火初燃徽章。",
            "将学习收获沉淀为 SM-2 闪卡或个人方法卡，形成复利积累。",
        ]

    # Magazine-formatted Markdown
    md_lines: list[str] = [
        f"# GoalRoute 个人执行周刊 · {issue_no}",
        "",
        f"> **{cover_headline}**",
        "",
        f"- 刊期范围：`{date_range}`（共 {window_days} 天）",
        f"- 角色等级：`Lv.{core.level} · {core.title}`（累计 `{core.xp} XP`）",
        f"- 黄金专注时段：`{golden_focus_window}`",
        f"- 编排时间：`{local_now.strftime('%Y-%m-%d %H:%M %Z')}`",
        "",
        "## 卷首语",
        "",
        editorial_summary,
        "",
        "## 本期数据面板",
        "",
        "| 指标 | 数值 |",
        "| --- | --- |",
        f"| 专注总时长 | {period_focus_minutes} 分钟 |",
        f"| 执行日志数 | {logs_count} 条 |",
        f"| 完成任务数 | {completed_tasks_count} 项 |",
        f"| 攻克受阻任务 | {recovered_blockers_count} 项 |",
        f"| 新增方法卡 | {new_skills_count} 张 |",
        f"| 巩固闪卡数 | {reviewed_cards_count} 张 |",
        f"| 活跃打卡天数 | {active_days} / {window_days} 天 |",
        "",
        "## 本期高光",
        "",
        *[
            f"- **[{item['metric']}] {item['title']}**：{item['detail']}"
            for item in highlights
        ],
        "",
    ]

    if top_wins:
        md_lines.extend(
            [
                "## 关键战绩",
                "",
                *[
                    f"- **+{win['xpEarned']} XP** · {win['title']} — {win['detail']}"
                    for win in top_wins
                ],
                "",
            ]
        )

    if overcome_blockers:
        md_lines.extend(
            [
                "## 破壁记录",
                "",
                *[
                    f"- **{blk['taskTitle']}**（{blk['status']} · {blk['loggedMinutes']}m）：{blk['blockerNote']}"
                    for blk in overcome_blockers
                ],
                "",
            ]
        )

    if acquired_skills:
        md_lines.extend(
            [
                "## 方法论沉淀",
                "",
                *[
                    f"- **{sk['title']}**（置信度 {int(round(float(sk['confidence']) * 100))}%）：{sk['strategy']}"
                    for sk in acquired_skills
                ],
                "",
            ]
        )

    md_lines.extend(
        [
            "## 下期行动清单",
            "",
            *[f"- {item}" for item in next_week_focus],
            "",
            "---",
            "*由 GoalRoute Life RPG Engine 基于真实执行数据自动编排生成*",
            "",
        ]
    )

    return {
        "issueNo": issue_no,
        "dateRange": date_range,
        "windowDays": window_days,
        "generatedAt": current_utc,
        "coverHeadline": cover_headline,
        "editorialSummary": editorial_summary,
        "goldenFocusWindow": golden_focus_window,
        "metrics": metrics,
        "highlights": highlights,
        "topWins": top_wins,
        "overcomeBlockers": overcome_blockers,
        "acquiredSkills": acquired_skills,
        "nextWeekFocus": next_week_focus,
        "shareMarkdown": "\n".join(md_lines),
    }


__all__ = [
    "DAILY_FOCUS_TARGET_MINUTES",
    "MAX_CHRONICLE_DAYS",
    "MAX_RPG_LEVEL",
    "MIN_CHRONICLE_DAYS",
    "QuestTargetType",
    "build_life_rpg_profile",
    "build_weekly_chronicle",
    "compute_life_progress",
    "level_from_xp",
    "title_for_level",
    "xp_for_level",
]
