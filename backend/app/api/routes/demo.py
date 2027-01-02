"""演示数据一键填充与重置（默认关闭，支持 GoalRoute 2.0/3.0 全链路展示）。

- 只有 `DEMO_DATA_ENABLED=true` 才可用，否则返回普通 `404 RESOURCE_NOT_FOUND`，
  与诊断端点的门控方式一致；`.env.example` 默认 `false`，不会在生产路径裸奔。
- 所有日期与时间戳均相对于 `datetime.now(USER_TIMEZONE)` 动态生成，零硬编码历史日期。
- 数据直接写入当前登录用户：3 个演示目标（自然中文标题、无前缀污染，主目标排在
  `GET /api/v1/goals` 首位）、多状态与跨周超载任务、20 条双峰黄金时段执行记录（实时校准
  `confidence="high"`、`optimismRatio≈1.35`）、主目标 `sv-1..sv-4` 多帧真实审计快照、
  1 条 `PENDING_REVIEW` 调整方案、5 条双时态个人记忆（含 `same_tag` 与 `supersedes` 边）、
  3 条主动巡检告警、3 条待确认外部遥测记录、4 张今日到期的 SM-2 间隔重复复习卡片以及
  2 张预置中文个人方法卡（`SKILL.md`）。
- 重置时按安全外键顺序仅删除演示目标及其关联 2.0/3.0 演示记录，绝不触碰用户自建或复盘提炼数据。
"""

from __future__ import annotations

import calendar as py_calendar
import hashlib
import json
from datetime import date, datetime, time, timedelta
from typing import Any
from uuid import uuid4

from fastapi import APIRouter, Depends, Request
from sqlalchemy import delete, func, or_, select
from sqlalchemy.orm import Session

from app.api.deps import require_user_with_csrf
from app.core.db import session_scope
from app.core.errors import ApiError
from app.core.timezone import USER_TIMEZONE
from app.models.agent_memory import PatrolAlert, PersonalSkill, UserMemoryItem
from app.models.channels_telemetry import PendingTelemetryRecord, ReviewCard
from app.models.entities import (
    AgentMessage,
    AgentSession,
    ConfirmationExecution,
    ExecutionLog,
    Goal,
    GoalAudit,
    PlanningAttempt,
    PlanningTrace,
    Proposal,
    Stage,
    Task,
    User,
)
from app.schemas.demo import DemoResetOut, DemoSeedOut
from app.services.dream_consolidator import render_skill_markdown
from app.services.planning import capture_source, evaluate_commands, normalize_commands

router = APIRouter(prefix="/demo", tags=["demo"])

LEGACY_DEMO_TITLE_PREFIX = "演示 · "
DEMO_TITLE_PREFIX = ""
DEMO_SEED_TITLES: tuple[str, ...] = (
    "Python 与 FastAPI 工程实战",
    "2027 毕业设计与答辩冲刺",
    "体能与专注节律",
)
DEMO_DESCRIPTION = "演示数据，可通过「清空演示数据」一键重置。"
DEMO_TELEMETRY_PREFIX = "demo_"
DEMO_MEMORY_MARKER_TAG = "demo_seed"
DEMO_ALERT_MARKER_KEY = "demoSeed"
DEMO_SKILL_SLUG_PREFIX = "demo-"


def _ensure_enabled(request: Request) -> None:
    if not request.app.state.settings.demo_data_enabled:
        raise ApiError(404, "RESOURCE_NOT_FOUND", "Resource not found.")


def _demo_goal_rows(session: Session, user: User) -> list[tuple[int, str]]:
    rows = session.execute(
        select(Goal.id, Goal.public_id).where(
            Goal.user_id == user.id,
            or_(
                Goal.description == DEMO_DESCRIPTION,
                Goal.title.startswith(LEGACY_DEMO_TITLE_PREFIX),
                Goal.title.in_(DEMO_SEED_TITLES),
            ),
        )
    ).all()
    return [(int(row[0]), str(row[1])) for row in rows]


def _is_demo_patrol_alert(
    alert: PatrolAlert,
    demo_goal_ids: set[int],
    demo_goal_public_ids: set[str],
) -> bool:
    if alert.goal_id is not None and alert.goal_id in demo_goal_ids:
        return True
    action = alert.suggested_action if isinstance(alert.suggested_action, dict) else {}
    if action.get(DEMO_ALERT_MARKER_KEY) is True:
        return True
    if alert.goal_id is None and alert.rule_code == "CROSS_GOAL_OVERLOAD" and demo_goal_public_ids:
        payload = action.get("payload")
        if isinstance(payload, dict):
            by_goal = payload.get("byGoal")
            if isinstance(by_goal, dict) and by_goal:
                if all(str(gid) in demo_goal_public_ids for gid in by_goal):
                    return True
    return False


def _delete_demo_goals(session: Session, user: User) -> int:
    """按外键顺序清掉演示目标及其全部关联 2.0 演示数据，绝不碰用户自建记录。"""

    goal_rows = _demo_goal_rows(session, user)
    goal_ids = [gid for gid, _ in goal_rows]
    goal_id_set = set(goal_ids)
    goal_public_id_set = {pub_id for _, pub_id in goal_rows}

    # 1. 清理 2.0 巡检告警（含 goal_id=None 且带有 demoSeed 标记的跨目标告警）
    user_alerts = session.execute(
        select(PatrolAlert).where(PatrolAlert.user_id == user.id)
    ).scalars().all()
    demo_alert_ids = [
        alert.id
        for alert in user_alerts
        if _is_demo_patrol_alert(alert, goal_id_set, goal_public_id_set)
    ]
    if demo_alert_ids:
        session.execute(delete(PatrolAlert).where(PatrolAlert.id.in_(demo_alert_ids)))

    # 2. 清理 2.0 个人记忆（绑定演示目标或带 demo_seed 标记的记忆）
    user_memories = session.execute(
        select(UserMemoryItem).where(UserMemoryItem.user_id == user.id)
    ).scalars().all()
    demo_memory_ids = [
        item.id
        for item in user_memories
        if (item.goal_id is not None and item.goal_id in goal_id_set)
        or (
            isinstance(item.tags, list)
            and any(
                isinstance(tag, str) and tag.strip().lower() == DEMO_MEMORY_MARKER_TAG
                for tag in item.tags
            )
        )
    ]
    if demo_memory_ids:
        session.execute(delete(UserMemoryItem).where(UserMemoryItem.id.in_(demo_memory_ids)))

    # 3. 清理 2.0 外部遥测待确认记录（external_event_id 前缀 demo_ 或绑定演示目标）
    telemetry_filter = PendingTelemetryRecord.external_event_id.startswith(
        DEMO_TELEMETRY_PREFIX
    )
    if goal_ids:
        telemetry_filter = or_(
            telemetry_filter,
            PendingTelemetryRecord.goal_id.in_(goal_ids),
        )
    session.execute(
        delete(PendingTelemetryRecord).where(
            PendingTelemetryRecord.user_id == user.id,
            telemetry_filter,
        )
    )

    # 3.5 清理 3.0 演示预置个人方法卡（仅删 demo- 前缀，绝不触碰用户自建或夜间复盘提炼的卡）
    session.execute(
        delete(PersonalSkill).where(
            PersonalSkill.user_id == user.id,
            PersonalSkill.slug.startswith(DEMO_SKILL_SLUG_PREFIX),
        )
    )

    if not goal_ids:
        return 0

    # 4. 清理 2.0 复习卡片（全部绑定演示目标）
    session.execute(
        delete(ReviewCard).where(
            ReviewCard.user_id == user.id,
            ReviewCard.goal_id.in_(goal_ids),
        )
    )

    # 5. 按外键依赖顺序清理核心计划、审计、提案与任务树
    proposal_ids = select(Proposal.id).where(Proposal.goal_id.in_(goal_ids))
    attempt_ids = select(PlanningAttempt.id).where(PlanningAttempt.goal_id.in_(goal_ids))
    session_ids = select(AgentSession.id).where(AgentSession.goal_id.in_(goal_ids))

    session.execute(delete(GoalAudit).where(GoalAudit.goal_id.in_(goal_ids)))
    session.execute(
        delete(AgentMessage).where(
            or_(
                AgentMessage.session_id.in_(session_ids),
                AgentMessage.proposal_id.in_(proposal_ids),
                AgentMessage.attempt_id.in_(attempt_ids),
            )
        )
    )
    session.execute(delete(AgentSession).where(AgentSession.goal_id.in_(goal_ids)))
    session.execute(
        delete(ConfirmationExecution).where(
            ConfirmationExecution.proposal_id.in_(proposal_ids)
        )
    )
    session.execute(delete(Proposal).where(Proposal.goal_id.in_(goal_ids)))
    session.execute(
        delete(PlanningTrace).where(
            or_(
                PlanningTrace.attempt_id.in_(attempt_ids),
                PlanningTrace.goal_id.in_(goal_ids),
            )
        )
    )
    session.execute(delete(PlanningAttempt).where(PlanningAttempt.goal_id.in_(goal_ids)))
    session.execute(delete(ExecutionLog).where(ExecutionLog.goal_id.in_(goal_ids)))
    session.execute(delete(Task).where(Task.goal_id.in_(goal_ids)))
    session.execute(delete(Stage).where(Stage.goal_id.in_(goal_ids)))
    session.execute(delete(Goal).where(Goal.id.in_(goal_ids)))
    return len(goal_ids)


def _same_week_day(today: date, preferred_offset: int) -> date:
    """将日期落在当前周一所在周且处于当月范围内，确保跨目标周超载在任意日期稳定触发。"""

    this_monday = today - timedelta(days=today.weekday())
    this_sunday = this_monday + timedelta(days=6)
    month_start = date(today.year, today.month, 1)
    month_end = date(
        today.year,
        today.month,
        py_calendar.monthrange(today.year, today.month)[1],
    )
    low = max(this_monday, month_start)
    high = min(this_sunday, month_end)
    candidate = today + timedelta(days=preferred_offset)
    if candidate < low:
        return low
    if candidate > high:
        return high
    return candidate


def _local_dt(day: date, hour: int, minute: int) -> datetime:
    return datetime.combine(day, time(hour, minute), tzinfo=USER_TIMEZONE)


def _create_goal(
    session: Session,
    user: User,
    *,
    title: str,
    category: str,
    priority: str,
    due_in_days: int,
    weekly_minutes: int,
    criteria: str,
    today: date,
    revision: int = 1,
    created_at: datetime | None = None,
) -> Goal:
    goal = Goal(
        user_id=user.id,
        title=title,
        description=DEMO_DESCRIPTION,
        category=category,
        priority=priority,
        due_date=today + timedelta(days=due_in_days),
        weekly_available_minutes=weekly_minutes,
        completion_criteria=criteria,
        revision=revision,
    )
    if created_at is not None:
        goal.created_at = created_at
    session.add(goal)
    session.flush()
    return goal


def _create_stage(session: Session, goal: Goal, title: str, order_index: int) -> Stage:
    stage = Stage(goal_id=goal.id, title=title, order_index=order_index)
    session.add(stage)
    session.flush()
    return stage


def _create_task(
    session: Session,
    goal: Goal,
    stage: Stage,
    *,
    title: str,
    status: str,
    due_date: date | None,
    planned_minutes: int,
    criteria: str,
    priority: str = "中",
    completed_at: datetime | None = None,
) -> Task:
    resolved_completed_at = completed_at
    if status == "COMPLETED" and resolved_completed_at is None:
        anchor_day = due_date if due_date is not None else datetime.now(USER_TIMEZONE).date()
        resolved_completed_at = _local_dt(anchor_day, 10, 0)
    task = Task(
        goal_id=goal.id,
        stage_id=stage.id,
        parent_task_id=None,
        title=title,
        status=status,
        due_date=due_date,
        priority=priority,
        planned_minutes=planned_minutes,
        completion_criteria=criteria,
        completed_at=resolved_completed_at,
    )
    session.add(task)
    session.flush()
    return task


def _create_log(
    session: Session,
    user: User,
    goal: Goal,
    task: Task,
    *,
    minutes: int,
    content: str,
    recorded_at: datetime,
    blocked_reason: str | None = None,
) -> None:
    session.add(
        ExecutionLog(
            user_id=user.id,
            goal_id=goal.id,
            task_id=task.id,
            actual_minutes=minutes,
            content=content,
            blocked_reason=blocked_reason,
            recorded_at=recorded_at,
        )
    )


def _stage_snapshot(stage: Stage) -> dict[str, Any]:
    return {
        "stageId": stage.public_id,
        "title": stage.title,
        "order": stage.order_index,
    }


def _task_snapshot(
    task: Task,
    stage_public_id: str,
    *,
    status: str | None = None,
    due_date: date | None = None,
    override_due: bool = False,
) -> dict[str, Any]:
    effective_due = due_date if override_due else task.due_date
    return {
        "taskId": task.public_id,
        "title": task.title,
        "stageRef": stage_public_id,
        "parentTaskRef": None,
        "status": status if status is not None else task.status,
        "dueDate": effective_due.isoformat() if effective_due is not None else None,
        "priority": task.priority,
        "plannedMinutes": task.planned_minutes,
        "completionCriteria": task.completion_criteria,
    }


def _add_audit(
    session: Session,
    user: User,
    goal: Goal,
    *,
    entity_type: str,
    entity_public_id: str,
    operation: str,
    before_snapshot: dict[str, Any] | None,
    after_snapshot: dict[str, Any] | None,
    sv_before: int,
    sv_after: int,
    actor: str,
    created_at: datetime,
    reason: str | None = None,
) -> None:
    session.add(
        GoalAudit(
            user_id=user.id,
            goal_id=goal.id,
            entity_type=entity_type,
            entity_public_id=entity_public_id,
            operation=operation,
            before_snapshot=before_snapshot,
            after_snapshot=after_snapshot,
            reason=reason,
            source_version_before=sv_before,
            source_version_after=sv_after,
            proposal_id=None,
            confirmation_id=None,
            actor=actor,
            created_at=created_at,
        )
    )


def _seed_primary_goal_audits(
    session: Session,
    user: User,
    goal_a: Goal,
    *,
    stages: tuple[Stage, Stage, Stage, Stage],
    tasks: tuple[Task, Task, Task, Task, Task, Task, Task, Task],
    today: date,
) -> None:
    """在主目标写入 sv-1..sv-4 多帧真实审计快照（与 timeline.reconstruct_snapshot 完全一致）。"""

    stage_a1, stage_a2, stage_a3, stage_a4 = stages
    task_a1, task_a2, task_a3, task_a4, task_a5, task_a6, task_a7, task_a8 = tasks
    stage_pub = {
        stage_a1.id: stage_a1.public_id,
        stage_a2.id: stage_a2.public_id,
        stage_a3.id: stage_a3.public_id,
        stage_a4.id: stage_a4.public_id,
    }

    assert task_a5.due_date is not None
    assert task_a6.due_date is not None
    a5_due_sv1 = task_a5.due_date - timedelta(days=6)
    a5_due_sv2 = task_a5.due_date - timedelta(days=3)
    a5_due_sv3 = task_a5.due_date
    a6_due_sv1 = task_a6.due_date - timedelta(days=2)
    a6_due_sv3 = task_a6.due_date

    sv1_at = _local_dt(today - timedelta(days=12), 9, 15)
    sv2_at = _local_dt(today - timedelta(days=7), 10, 0)
    sv3_at = _local_dt(today - timedelta(days=4), 19, 45)
    sv4_at = _local_dt(today - timedelta(days=1), 20, 30)

    # sv-1: 初始蓝图确认（创建 3 个初始阶段与 6 项 TODO 任务）
    for st in (stage_a1, stage_a2, stage_a3):
        _add_audit(
            session,
            user,
            goal_a,
            entity_type="STAGE",
            entity_public_id=st.public_id,
            operation="CREATE",
            before_snapshot=None,
            after_snapshot=_stage_snapshot(st),
            sv_before=0,
            sv_after=1,
            actor="CONFIRMATION",
            created_at=sv1_at,
            reason="初始蓝图建立核心阶段",
        )
    sv1_task_specs: list[tuple[Task, date | None, bool]] = [
        (task_a1, task_a1.due_date, True),
        (task_a2, task_a2.due_date, True),
        (task_a3, task_a3.due_date, True),
        (task_a4, task_a4.due_date, True),
        (task_a5, a5_due_sv1, True),
        (task_a6, a6_due_sv1, True),
    ]
    for tk, due_val, override in sv1_task_specs:
        _add_audit(
            session,
            user,
            goal_a,
            entity_type="TASK",
            entity_public_id=tk.public_id,
            operation="CREATE",
            before_snapshot=None,
            after_snapshot=_task_snapshot(
                tk,
                stage_pub[tk.stage_id],
                status="TODO",
                due_date=due_val,
                override_due=override,
            ),
            sv_before=0,
            sv_after=1,
            actor="CONFIRMATION",
            created_at=sv1_at,
            reason="初始蓝图创建任务",
        )

    # sv-2: 方案调整确认（扩展第 4 阶段与 2 项测试/压测任务，完成前两项任务，task_a5 第 1 次顺延）
    _add_audit(
        session,
        user,
        goal_a,
        entity_type="STAGE",
        entity_public_id=stage_a4.public_id,
        operation="CREATE",
        before_snapshot=None,
        after_snapshot=_stage_snapshot(stage_a4),
        sv_before=1,
        sv_after=2,
        actor="CONFIRMATION",
        created_at=sv2_at,
        reason="补充压测与复盘阶段",
    )
    for tk in (task_a7, task_a8):
        _add_audit(
            session,
            user,
            goal_a,
            entity_type="TASK",
            entity_public_id=tk.public_id,
            operation="CREATE",
            before_snapshot=None,
            after_snapshot=_task_snapshot(tk, stage_pub[tk.stage_id], status="TODO"),
            sv_before=1,
            sv_after=2,
            actor="CONFIRMATION",
            created_at=sv2_at,
            reason="补全集成测试与压测交付物",
        )
    for tk in (task_a1, task_a2):
        _add_audit(
            session,
            user,
            goal_a,
            entity_type="TASK",
            entity_public_id=tk.public_id,
            operation="UPDATE",
            before_snapshot=_task_snapshot(tk, stage_pub[tk.stage_id], status="TODO"),
            after_snapshot=_task_snapshot(tk, stage_pub[tk.stage_id], status="COMPLETED"),
            sv_before=1,
            sv_after=2,
            actor="CONFIRMATION",
            created_at=sv2_at,
            reason="基础阶段任务验收完成",
        )
    _add_audit(
        session,
        user,
        goal_a,
        entity_type="TASK",
        entity_public_id=task_a5.public_id,
        operation="UPDATE",
        before_snapshot=_task_snapshot(
            task_a5,
            stage_pub[task_a5.stage_id],
            status="TODO",
            due_date=a5_due_sv1,
            override_due=True,
        ),
        after_snapshot=_task_snapshot(
            task_a5,
            stage_pub[task_a5.stage_id],
            status="IN_PROGRESS",
            due_date=a5_due_sv2,
            override_due=True,
        ),
        sv_before=1,
        sv_after=2,
        actor="CONFIRMATION",
        created_at=sv2_at,
        reason="因数据层复杂度顺延鉴权任务（第 1 次顺延）",
    )

    # sv-3: 用户手动排期调整（task_a5 第 2 次顺延 -> 触发 CHRONIC_DEFERRAL，完成 task_a3，推进 task_a6）
    _add_audit(
        session,
        user,
        goal_a,
        entity_type="TASK",
        entity_public_id=task_a5.public_id,
        operation="UPDATE",
        before_snapshot=_task_snapshot(
            task_a5,
            stage_pub[task_a5.stage_id],
            status="IN_PROGRESS",
            due_date=a5_due_sv2,
            override_due=True,
        ),
        after_snapshot=_task_snapshot(
            task_a5,
            stage_pub[task_a5.stage_id],
            status="IN_PROGRESS",
            due_date=a5_due_sv3,
            override_due=True,
        ),
        sv_before=2,
        sv_after=3,
        actor="USER",
        created_at=sv3_at,
        reason="跨目标并发导致再次顺延（第 2 次顺延）",
    )
    _add_audit(
        session,
        user,
        goal_a,
        entity_type="TASK",
        entity_public_id=task_a3.public_id,
        operation="UPDATE",
        before_snapshot=_task_snapshot(task_a3, stage_pub[task_a3.stage_id], status="TODO"),
        after_snapshot=_task_snapshot(task_a3, stage_pub[task_a3.stage_id], status="COMPLETED"),
        sv_before=2,
        sv_after=3,
        actor="USER",
        created_at=sv3_at,
        reason="异步仓储层完成验收",
    )
    _add_audit(
        session,
        user,
        goal_a,
        entity_type="TASK",
        entity_public_id=task_a6.public_id,
        operation="UPDATE",
        before_snapshot=_task_snapshot(
            task_a6,
            stage_pub[task_a6.stage_id],
            status="TODO",
            due_date=a6_due_sv1,
            override_due=True,
        ),
        after_snapshot=_task_snapshot(
            task_a6,
            stage_pub[task_a6.stage_id],
            status="IN_PROGRESS",
            due_date=a6_due_sv3,
            override_due=True,
        ),
        sv_before=2,
        sv_after=3,
        actor="USER",
        created_at=sv3_at,
        reason="开始联调 OAuth2 回调并微调截止日",
    )

    # sv-4: 最新执行进展（完成 task_a4，task_a6 因外部白名单审批进入 BLOCKED）
    _add_audit(
        session,
        user,
        goal_a,
        entity_type="TASK",
        entity_public_id=task_a4.public_id,
        operation="UPDATE",
        before_snapshot=_task_snapshot(task_a4, stage_pub[task_a4.stage_id], status="TODO"),
        after_snapshot=_task_snapshot(task_a4, stage_pub[task_a4.stage_id], status="COMPLETED"),
        sv_before=3,
        sv_after=4,
        actor="USER",
        created_at=sv4_at,
        reason="REST API 与错误契约单测全部通过",
    )
    _add_audit(
        session,
        user,
        goal_a,
        entity_type="TASK",
        entity_public_id=task_a6.public_id,
        operation="UPDATE",
        before_snapshot=_task_snapshot(
            task_a6, stage_pub[task_a6.stage_id], status="IN_PROGRESS"
        ),
        after_snapshot=_task_snapshot(task_a6, stage_pub[task_a6.stage_id], status="BLOCKED"),
        sv_before=3,
        sv_after=4,
        actor="USER",
        created_at=sv4_at,
        reason="等待第三方 OAuth2 回调白名单审批，标记受阻",
    )


def _seed_pending_proposal(
    session: Session,
    user: User,
    goal_a: Goal,
    *,
    stage_a3: Stage,
    task_a5: Task,
    task_a6: Task,
    this_monday: date,
    now: datetime,
) -> None:
    """为主目标创建 1 条合法的 PENDING_REVIEW 调整方案（供提案确认与 3-Way Rebase 预览）。"""

    snapshot = capture_source(session, goal_a)
    captured_at = now - timedelta(minutes=15)
    snapshot["capturedAt"] = captured_at.isoformat()

    next_monday = this_monday + timedelta(days=7)
    raw_commands: list[dict[str, Any]] = []

    for st in snapshot["stages"]:
        raw_commands.append(
            {
                "operation": "KEEP",
                "entityType": "STAGE",
                "targetId": st["stageId"],
                "localRef": None,
                "after": None,
                "reason": "保持现有阶段结构不变。",
            }
        )

    for tk in snapshot["tasks"]:
        tid = tk["taskId"]
        if tid == task_a5.public_id:
            raw_commands.append(
                {
                    "operation": "UPDATE",
                    "entityType": "TASK",
                    "targetId": tid,
                    "localRef": None,
                    "after": {
                        "title": tk["title"],
                        "stageRef": tk["stageRef"],
                        "parentTaskRef": None,
                        "status": "IN_PROGRESS",
                        "dueDate": (next_monday + timedelta(days=1)).isoformat(),
                        "priority": tk["priority"],
                        "plannedMinutes": 90,
                        "completionCriteria": tk["completionCriteria"],
                    },
                    "reason": "缓解本周跨目标过载，将连续顺延的大任务压缩为 90m 并排入下周二。",
                }
            )
        elif tid == task_a6.public_id:
            raw_commands.append(
                {
                    "operation": "UPDATE",
                    "entityType": "TASK",
                    "targetId": tid,
                    "localRef": None,
                    "after": {
                        "title": tk["title"],
                        "stageRef": tk["stageRef"],
                        "parentTaskRef": None,
                        "status": "IN_PROGRESS",
                        "dueDate": (next_monday + timedelta(days=2)).isoformat(),
                        "priority": "高",
                        "plannedMinutes": 60,
                        "completionCriteria": "使用本地测试回调跑通授权码换取流程，解除主链路阻塞",
                    },
                    "reason": "改为本地测试回调先行破冰，缩短单次工时并解除受阻状态。",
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
                    "reason": "已完成或排期合理，保持原状。",
                }
            )

    raw_commands.append(
        {
            "operation": "CREATE",
            "entityType": "TASK",
            "targetId": None,
            "localRef": "t-demo-micro-1",
            "after": {
                "title": "拆分 OAuth2 回调联调最小验证用例",
                "stageRef": stage_a3.public_id,
                "parentTaskRef": None,
                "status": "TODO",
                "dueDate": (next_monday + timedelta(days=3)).isoformat(),
                "priority": "高",
                "plannedMinutes": 30,
                "completionCriteria": "本地跑通单次 OAuth2 回调并记录完整请求/响应报文",
            },
            "reason": "拆出 30 分钟最小破冰微步，降低重启摩擦。",
        }
    )

    commands = normalize_commands(raw_commands)
    diffs = evaluate_commands(
        commands,
        snapshot,
        weekly_capacity=goal_a.weekly_available_minutes,
    )

    client_request_id = str(uuid4())
    fingerprint = hashlib.sha256(
        json.dumps(
            {
                "kind": "demo_pending_proposal",
                "goalId": goal_a.public_id,
                "sourceVersion": goal_a.revision,
                "clientRequestId": client_request_id,
            },
            sort_keys=True,
            separators=(",", ":"),
        ).encode("utf-8")
    ).hexdigest()

    attempt = PlanningAttempt(
        user_id=user.id,
        goal_id=goal_a.id,
        client_request_id=client_request_id,
        request_fingerprint=fingerprint,
        mode="ADJUSTMENT",
        status="PENDING_REVIEW",
        source_version=goal_a.revision,
        started_at=captured_at,
        deadline_at=captured_at + timedelta(seconds=60),
        finished_at=captured_at + timedelta(seconds=12),
        executor_owner=str(uuid4()),
        executor_epoch=1,
        lease_expires_at=captured_at + timedelta(seconds=60),
    )
    session.add(attempt)
    session.flush()

    proposal = Proposal(
        user_id=user.id,
        goal_id=goal_a.id,
        attempt_id=attempt.id,
        mode="ADJUSTMENT",
        status="PENDING_REVIEW",
        proposal_revision=1,
        source_version=goal_a.revision,
        source_captured_at=captured_at,
        source_snapshot=snapshot,
        commands=commands,
        diffs=diffs,
        summary="基于认知画像（乐观偏差约 1.35x）与跨目标工时预警，拆分受阻与顺延任务并错峰重排下周节奏。",
    )
    session.add(proposal)
    session.flush()


@router.post(
    "/seed",
    response_model=DemoSeedOut,
    operation_id="seedDemoData",
)
def seed_demo_data(
    request: Request,
    user: User = Depends(require_user_with_csrf),
) -> DemoSeedOut:
    _ensure_enabled(request)
    now = datetime.now(USER_TIMEZONE)
    today = now.date()
    this_monday = today - timedelta(days=today.weekday())

    with session_scope(request.app.state.session_factory) as session:
        # 重复点击幂等：先彻底清掉上一轮演示目标与 2.0 演示数据，再写入一份新的。
        _delete_demo_goals(session, user)

        # ------------------------------------------------------------------ #
        # 目标 A（主目标，revision=4）：Python 与 FastAPI 工程实战（学习）
        # 使用最新 created_at=now，确保按 GET /api/v1/goals (created_at DESC, id DESC)
        # 排序时始终稳居 goals[0]，打开沙盘/时光机即可直接看到满血数据。
        # ------------------------------------------------------------------ #
        goal_a = _create_goal(
            session,
            user,
            title="Python 与 FastAPI 工程实战",
            category="学习",
            priority="高",
            due_in_days=42,
            weekly_minutes=240,
            criteria="独立完成 FastAPI 工程脚手架、异步数据层、鉴权测试与性能压测复盘",
            today=today,
            revision=4,
            created_at=now,
        )
        stage_a1 = _create_stage(session, goal_a, "核心语法与工程基础", 1)
        stage_a2 = _create_stage(session, goal_a, "FastAPI 接口与数据层", 2)
        stage_a3 = _create_stage(session, goal_a, "鉴权、测试与可观测性", 3)
        stage_a4 = _create_stage(session, goal_a, "性能压测与复盘总结", 4)

        task_a1 = _create_task(
            session,
            goal_a,
            stage_a1,
            title="搭建 uv + FastAPI 工程脚手架",
            status="COMPLETED",
            due_date=today - timedelta(days=10),
            planned_minutes=60,
            criteria="本地一键启动 uvicorn 并返回 /health 200",
            priority="中",
            completed_at=_local_dt(today - timedelta(days=10), 9, 30),
        )
        task_a2 = _create_task(
            session,
            goal_a,
            stage_a1,
            title="梳理 Pydantic v2 校验与依赖注入",
            status="COMPLETED",
            due_date=today - timedelta(days=8),
            planned_minutes=60,
            criteria="完成 4 个接口的 Schema 校验与 Depends 复用",
            priority="中",
            completed_at=_local_dt(today - timedelta(days=8), 10, 25),
        )
        task_a3 = _create_task(
            session,
            goal_a,
            stage_a2,
            title="实现 SQLAlchemy 2.0 异步仓储层",
            status="COMPLETED",
            due_date=today - timedelta(days=5),
            planned_minutes=90,
            criteria="跑通 CRUD、事务回滚与 Alembic 迁移脚本",
            priority="高",
            completed_at=_local_dt(today - timedelta(days=5), 20, 20),
        )
        task_a4 = _create_task(
            session,
            goal_a,
            stage_a2,
            title="编写 REST API 与统一错误契约",
            status="COMPLETED",
            due_date=today - timedelta(days=3),
            planned_minutes=60,
            criteria="统一 camelCase 错误信封并通过 12 条单测",
            priority="中",
            completed_at=_local_dt(today - timedelta(days=3), 11, 10),
        )
        task_a5 = _create_task(
            session,
            goal_a,
            stage_a3,
            title="集成 JWT 会话鉴权与 CSRF 防护",
            status="IN_PROGRESS",
            due_date=_same_week_day(today, 1),
            planned_minutes=120,
            criteria="完成登录态轮换、CSRF 双提交校验与跨用户 404 防护",
            priority="高",
        )
        task_a6 = _create_task(
            session,
            goal_a,
            stage_a3,
            title="攻克 OAuth2 第三方回调与联调阻塞",
            status="BLOCKED",
            due_date=today - timedelta(days=1),
            planned_minutes=120,
            criteria="完成回调签名验签并写入用户会话绑定",
            priority="中",
        )
        task_a7 = _create_task(
            session,
            goal_a,
            stage_a3,
            title="补齐核心路由集成测试与覆盖率",
            status="TODO",
            due_date=_same_week_day(today, 2),
            planned_minutes=120,
            criteria="核心业务接口测试覆盖率达到 85% 以上",
            priority="中",
        )
        task_a8 = _create_task(
            session,
            goal_a,
            stage_a4,
            title="完成 Locust 压测报告与复盘文档",
            status="TODO",
            due_date=this_monday + timedelta(days=17),
            planned_minutes=120,
            criteria="输出 P95 延迟曲线、瓶颈分析与优化结论",
            priority="低",
        )

        # ------------------------------------------------------------------ #
        # 目标 B：2027 毕业设计与答辩冲刺（项目，临期高负载 -> DEADLINE_RISK）
        # ------------------------------------------------------------------ #
        goal_b = _create_goal(
            session,
            user,
            title="2027 毕业设计与答辩冲刺",
            category="项目",
            priority="高",
            due_in_days=10,
            weekly_minutes=210,
            criteria="完成对比实验章节、论文定稿查重并通过正式答辩预演",
            today=today,
            revision=1,
            created_at=_local_dt(today - timedelta(days=13), 10, 0),
        )
        stage_b1 = _create_stage(session, goal_b, "文献综述与基线搭建", 1)
        stage_b2 = _create_stage(session, goal_b, "核心实验与论文撰写", 2)
        stage_b3 = _create_stage(session, goal_b, "答辩准备与终稿定稿", 3)

        task_b1 = _create_task(
            session,
            goal_b,
            stage_b1,
            title="完成开题综述与相关工作调研",
            status="COMPLETED",
            due_date=today - timedelta(days=11),
            planned_minutes=90,
            criteria="整理 25 篇核心文献对比矩阵与研究空白",
            priority="高",
            completed_at=_local_dt(today - timedelta(days=11), 19, 40),
        )
        task_b2 = _create_task(
            session,
            goal_b,
            stage_b1,
            title="搭建实验评估数据集与基线脚本",
            status="COMPLETED",
            due_date=today - timedelta(days=7),
            planned_minutes=90,
            criteria="基线评测脚本可复现并输出完整 CSV 指标",
            priority="高",
            completed_at=_local_dt(today - timedelta(days=7), 21, 10),
        )
        task_b3 = _create_task(
            session,
            goal_b,
            stage_b2,
            title="整理系统架构图与核心时序图",
            status="COMPLETED",
            due_date=today - timedelta(days=4),
            planned_minutes=60,
            criteria="完成 4 张高分辨率架构/时序图并嵌入正文",
            priority="中",
            completed_at=_local_dt(today - timedelta(days=4), 10, 35),
        )
        task_b4 = _create_task(
            session,
            goal_b,
            stage_b2,
            title="撰写真实负载对比实验章节",
            status="IN_PROGRESS",
            due_date=today,
            planned_minutes=180,
            criteria="完成吞吐量、延迟与认知校准准确率 3 组对比图表与分析",
            priority="高",
        )
        task_b5 = _create_task(
            session,
            goal_b,
            stage_b2,
            title="补全消融实验统计与误差分析",
            status="TODO",
            due_date=today - timedelta(days=2),
            planned_minutes=150,
            criteria="输出 4 组消融对照表并解释显著性差异",
            priority="高",
        )
        task_b6 = _create_task(
            session,
            goal_b,
            stage_b3,
            title="制作答辩 PPT 与演示录屏脚本",
            status="TODO",
            due_date=_same_week_day(today, 2),
            planned_minutes=180,
            criteria="完成 15 页答辩幻灯片与 3 分钟端到端演示脚本",
            priority="高",
        )
        task_b7 = _create_task(
            session,
            goal_b,
            stage_b3,
            title="完成论文排版查重与终稿校对",
            status="TODO",
            due_date=today + timedelta(days=8),
            planned_minutes=150,
            criteria="查重率低于 8%，参考文献与图表编号零错误",
            priority="高",
        )

        # ------------------------------------------------------------------ #
        # 目标 C：体能与专注节律（健康）
        # ------------------------------------------------------------------ #
        goal_c = _create_goal(
            session,
            user,
            title="体能与专注节律",
            category="健康",
            priority="中",
            due_in_days=30,
            weekly_minutes=150,
            criteria="维持每周 3 次有氧/力量训练与稳定昼夜专注节律",
            today=today,
            revision=1,
            created_at=_local_dt(today - timedelta(days=14), 9, 30),
        )
        stage_c1 = _create_stage(session, goal_c, "耐力与节律建立", 1)
        stage_c2 = _create_stage(session, goal_c, "稳定进阶与复盘", 2)

        task_c1 = _create_task(
            session,
            goal_c,
            stage_c1,
            title="晨间 5 公里有氧配速跑",
            status="COMPLETED",
            due_date=today - timedelta(days=9),
            planned_minutes=45,
            criteria="配速稳定在 6 分 20 秒以内且心率处于有氧区间",
            priority="中",
            completed_at=_local_dt(today - timedelta(days=9), 9, 40),
        )
        task_c2 = _create_task(
            session,
            goal_c,
            stage_c1,
            title="核心肌群与拉伸恢复训练",
            status="COMPLETED",
            due_date=today - timedelta(days=6),
            planned_minutes=45,
            criteria="完成 3 组核心稳定训练与 15 分钟下肢拉伸",
            priority="中",
            completed_at=_local_dt(today - timedelta(days=6), 21, 15),
        )
        task_c3 = _create_task(
            session,
            goal_c,
            stage_c1,
            title="晚间番茄钟专注节律打卡",
            status="COMPLETED",
            due_date=today - timedelta(days=2),
            planned_minutes=60,
            criteria="在 19:30-21:30 窗口完成 2 轮无打断番茄钟",
            priority="中",
            completed_at=_local_dt(today - timedelta(days=2), 20, 30),
        )
        task_c4 = _create_task(
            session,
            goal_c,
            stage_c2,
            title="10 公里耐力拉练与心率记录",
            status="IN_PROGRESS",
            due_date=_same_week_day(today, 1),
            planned_minutes=120,
            criteria="分段完成 10 公里耐力拉练并记录恢复心率",
            priority="中",
        )
        task_c5 = _create_task(
            session,
            goal_c,
            stage_c2,
            title="力量循环训练 × 2 组",
            status="TODO",
            due_date=_same_week_day(today, 2),
            planned_minutes=120,
            criteria="完成深蹲、俯卧撑与划船循环训练 2 组",
            priority="中",
        )
        task_c6 = _create_task(
            session,
            goal_c,
            stage_c2,
            title="下周作息与睡眠节律复盘",
            status="TODO",
            due_date=today + timedelta(days=9),
            planned_minutes=60,
            criteria="核对近两周睡眠与黄金专注窗口匹配度",
            priority="低",
        )

        # ------------------------------------------------------------------ #
        # 20 条执行记录：集中分布在 09:00-11:30 与 19:30-21:30 双峰黄金窗口
        # 10 项已完成任务构成 10 个校准样本 -> confidence="high", optimismRatio≈1.35
        # 另含 1 条 24 小时内的记录供「更正」按钮演示
        # ------------------------------------------------------------------ #
        # Goal A 已完成任务日志（4 项任务 -> 5 条日志）
        _create_log(
            session,
            user,
            goal_a,
            task_a1,
            minutes=88,
            content="初始化 uv 虚拟环境、FastAPI 路由骨架与日志中间件，调试依赖耗时略超预期。",
            recorded_at=_local_dt(today - timedelta(days=10), 9, 30),
        )
        _create_log(
            session,
            user,
            goal_a,
            task_a2,
            minutes=86,
            content="逐条梳理 Pydantic v2 ConfigDict 与自定义验证器，顺手补了依赖注入单测。",
            recorded_at=_local_dt(today - timedelta(days=8), 10, 25),
        )
        _create_log(
            session,
            user,
            goal_a,
            task_a3,
            minutes=65,
            content="搭建 SQLAlchemy 2.0 异步会话工厂与基础仓储查询。",
            recorded_at=_local_dt(today - timedelta(days=6), 19, 45),
        )
        _create_log(
            session,
            user,
            goal_a,
            task_a3,
            minutes=68,
            content="补齐事务回滚与 Alembic 迁移验证，异步仓储层全部通过。",
            recorded_at=_local_dt(today - timedelta(days=5), 20, 20),
        )
        _create_log(
            session,
            user,
            goal_a,
            task_a4,
            minutes=88,
            content="统一 REST API 错误码与响应模型，补齐 12 条边界条件单测。",
            recorded_at=_local_dt(today - timedelta(days=3), 11, 10),
        )

        # Goal B 已完成任务日志（3 项任务 -> 5 条日志）
        _create_log(
            session,
            user,
            goal_b,
            task_b1,
            minutes=60,
            content="精读个人智能体记忆与规划校准方向 12 篇论文并摘录指标。",
            recorded_at=_local_dt(today - timedelta(days=12), 9, 20),
        )
        _create_log(
            session,
            user,
            goal_b,
            task_b1,
            minutes=72,
            content="补齐剩余 13 篇文献对比矩阵并提炼研究空白章节。",
            recorded_at=_local_dt(today - timedelta(days=11), 19, 40),
        )
        _create_log(
            session,
            user,
            goal_b,
            task_b2,
            minutes=62,
            content="清洗基准测试样本并固化随机种子脚本。",
            recorded_at=_local_dt(today - timedelta(days=7), 11, 15),
        )
        _create_log(
            session,
            user,
            goal_b,
            task_b2,
            minutes=70,
            content="跑通完整基线评测流水线，生成可复现 CSV 指标快照。",
            recorded_at=_local_dt(today - timedelta(days=7), 21, 10),
        )
        _create_log(
            session,
            user,
            goal_b,
            task_b3,
            minutes=87,
            content="绘制系统分层架构图、确认状态机与认知双胞胎数据流图。",
            recorded_at=_local_dt(today - timedelta(days=4), 10, 35),
        )

        # Goal C 已完成任务日志（3 项任务 -> 3 条日志）
        _create_log(
            session,
            user,
            goal_c,
            task_c1,
            minutes=64,
            content="晨间 5 公里有氧配速跑加 15 分钟跑后冷身拉伸，状态稳定。",
            recorded_at=_local_dt(today - timedelta(days=9), 9, 40),
        )
        _create_log(
            session,
            user,
            goal_c,
            task_c2,
            minutes=66,
            content="完成 3 组核心稳定循环训练与深度筋膜放松。",
            recorded_at=_local_dt(today - timedelta(days=6), 21, 15),
        )
        _create_log(
            session,
            user,
            goal_c,
            task_c3,
            minutes=88,
            content="晚间黄金窗口完成 2 轮深度番茄钟并整理次日清单。",
            recorded_at=_local_dt(today - timedelta(days=2), 20, 30),
        )

        # 进行中 / 受阻任务的阶段性进展日志（7 条，保持 actual < planned 不污染已完成校准样本）
        _create_log(
            session,
            user,
            goal_a,
            task_a5,
            minutes=55,
            content="完成 JWT 签发与刷新逻辑，正在补充 CSRF 双提交中间件。",
            recorded_at=_local_dt(today - timedelta(days=1), 11, 20),
        )
        # 24 小时窗口内的记录，演示「更正」按钮可用（体量小，不破坏双峰曲线）。
        _create_log(
            session,
            user,
            goal_a,
            task_a5,
            minutes=25,
            content="补写两条跨用户 404 防护用例，准备收尾鉴权模块。",
            recorded_at=now - timedelta(hours=2),
        )
        _create_log(
            session,
            user,
            goal_a,
            task_a6,
            minutes=35,
            content="完成回调验签本地单测，但线上回调域名白名单仍在等待审批。",
            recorded_at=_local_dt(today - timedelta(days=1), 21, 20),
            blocked_reason="第三方 OAuth2 回调白名单尚未审批通过",
        )
        _create_log(
            session,
            user,
            goal_b,
            task_b4,
            minutes=30,
            content="整理真实负载对比实验的指标口径与图表模板。",
            recorded_at=_local_dt(today - timedelta(days=2), 10, 20),
        )
        _create_log(
            session,
            user,
            goal_b,
            task_b4,
            minutes=85,
            content="完成吞吐量与 EWMA 校准准确率两组核心实验绘图与初稿段落。",
            recorded_at=_local_dt(today - timedelta(days=1), 19, 50),
        )
        _create_log(
            session,
            user,
            goal_c,
            task_c4,
            minutes=50,
            content="完成前 5 公里分段配速测试，记录有氧阈值心率。",
            recorded_at=_local_dt(today - timedelta(days=1), 11, 15),
        )
        _create_log(
            session,
            user,
            goal_c,
            task_c4,
            minutes=30,
            content="晚间补充恢复性拉伸与步频记录。",
            recorded_at=_local_dt(today - timedelta(days=1), 21, 10),
        )

        # ------------------------------------------------------------------ #
        # 主目标 sv-1..sv-4 多帧真实审计快照 + 1 条 PENDING_REVIEW 调整方案
        # ------------------------------------------------------------------ #
        _seed_primary_goal_audits(
            session,
            user,
            goal_a,
            stages=(stage_a1, stage_a2, stage_a3, stage_a4),
            tasks=(
                task_a1,
                task_a2,
                task_a3,
                task_a4,
                task_a5,
                task_a6,
                task_a7,
                task_a8,
            ),
            today=today,
        )
        _seed_pending_proposal(
            session,
            user,
            goal_a,
            stage_a3=stage_a3,
            task_a5=task_a5,
            task_a6=task_a6,
            this_monday=this_monday,
            now=now,
        )

        # ------------------------------------------------------------------ #
        # GoalRoute 2.0：5 条双时态个人记忆（含 supersedes 链 + same_tag 边，healthy）
        # 全部关联到演示目标，重置时精确删除不触碰用户自建记忆
        # ------------------------------------------------------------------ #
        memory_items = [
            UserMemoryItem(
                user_id=user.id,
                goal_id=goal_a.id,
                kind="PREFERENCE",
                content="早期习惯在 22:30 后深夜集中编写后端代码，但次日上午容易精力透支并引发任务顺延。",
                tags=["黄金时段", "专注节律"],
                confidence=0.84,
                valid_from=now - timedelta(days=21),
                valid_to=now - timedelta(days=10),
                recall_count=2,
                last_recalled_at=now - timedelta(days=11),
                created_at=now - timedelta(days=21),
            ),
            UserMemoryItem(
                user_id=user.id,
                goal_id=goal_a.id,
                kind="PREFERENCE",
                content="已将深度编码与复杂架构设计稳定切换至上午 09:00-11:30 与晚间 19:30-21:30 双黄金时段。",
                tags=["黄金时段", "专注节律", "深度工作"],
                confidence=0.92,
                valid_from=now - timedelta(days=10),
                valid_to=None,
                recall_count=5,
                last_recalled_at=now - timedelta(hours=4),
                created_at=now - timedelta(days=10),
            ),
            UserMemoryItem(
                user_id=user.id,
                goal_id=goal_c.id,
                kind="HABIT",
                content="晨跑或核心拉伸后的 90 分钟内专注度最高，适合安排核心编码或实验分析任务。",
                tags=["专注节律", "体能恢复"],
                confidence=0.88,
                valid_from=now - timedelta(days=14),
                valid_to=None,
                recall_count=4,
                last_recalled_at=now - timedelta(days=1),
                created_at=now - timedelta(days=14),
            ),
            UserMemoryItem(
                user_id=user.id,
                goal_id=goal_a.id,
                kind="LESSON",
                content="实际耗时通常约为预估工时的 1.35 倍；超过 90 分钟的任务必须先拆出 15-30 分钟微步再启动。",
                tags=["工时估算", "任务拆分", "微步启动"],
                confidence=0.90,
                valid_from=now - timedelta(days=7),
                valid_to=None,
                recall_count=4,
                last_recalled_at=now - timedelta(hours=6),
                created_at=now - timedelta(days=7),
            ),
            UserMemoryItem(
                user_id=user.id,
                goal_id=goal_b.id,
                kind="FACT",
                content="毕业设计答辩冲刺仅剩 10 天，对比实验章节与消融统计需优先锁定上午黄金窗口推进。",
                tags=["毕业答辩", "任务拆分", "工时估算"],
                confidence=0.87,
                valid_from=now - timedelta(days=5),
                valid_to=None,
                recall_count=3,
                last_recalled_at=now - timedelta(hours=12),
                created_at=now - timedelta(days=5),
            ),
        ]
        session.add_all(memory_items)

        # ------------------------------------------------------------------ #
        # GoalRoute 2.0：3 条主动巡检告警（与 patrol.py 去重键 100% 对齐）
        # ------------------------------------------------------------------ #
        this_week_end = this_monday + timedelta(days=6)
        this_week_by_goal: dict[str, int] = {}
        for goal_obj, goal_tasks in (
            (goal_a, (task_a5, task_a6, task_a7, task_a8)),
            (goal_b, (task_b4, task_b5, task_b6, task_b7)),
            (goal_c, (task_c4, task_c5, task_c6)),
        ):
            mins = sum(
                tk.planned_minutes
                for tk in goal_tasks
                if tk.status != "COMPLETED"
                and tk.due_date is not None
                and this_monday <= tk.due_date <= this_week_end
            )
            if mins > 0:
                this_week_by_goal[goal_obj.public_id] = mins

        total_week_planned = sum(this_week_by_goal.values())
        total_week_capacity = (
            (goal_a.weekly_available_minutes or 0)
            + (goal_b.weekly_available_minutes or 0)
            + (goal_c.weekly_available_minutes or 0)
        )
        overload_ratio = round(total_week_planned / max(1, total_week_capacity), 2)
        overload_pct = int(round((total_week_planned / max(1, total_week_capacity)) * 100))

        assert goal_b.due_date is not None
        alert_created_at = now - timedelta(hours=1)
        patrol_alerts = [
            PatrolAlert(
                user_id=user.id,
                goal_id=None,
                rule_code="CROSS_GOAL_OVERLOAD",
                severity="critical" if overload_ratio >= 1.35 else "warning",
                title=f"{this_monday.isoformat()} 所在周跨目标工时超载（{overload_pct}%）",
                summary=(
                    f"该周有 {len(this_week_by_goal)} 个目标并行排期，合计计划 {total_week_planned}m，"
                    f"超出综合周预算 {total_week_capacity}m，建议在全局日历或沙盘中错峰调度。"
                ),
                suggested_action={
                    "type": "open_simulator",
                    DEMO_ALERT_MARKER_KEY: True,
                    "payload": {
                        "weekStart": this_monday.isoformat(),
                        "totalPlannedMinutes": total_week_planned,
                        "totalCapacityMinutes": total_week_capacity,
                        "ratio": overload_ratio,
                        "byGoal": this_week_by_goal,
                    },
                },
                status="OPEN",
                created_at=alert_created_at,
            ),
            PatrolAlert(
                user_id=user.id,
                goal_id=goal_a.id,
                rule_code="BLOCKED_CASCADE",
                severity="critical",
                title=f"目标「{goal_a.title}」存在 1 项受阻任务",
                summary=(
                    f"受阻任务「{task_a6.title}」可能波及同阶段 2 项后续任务，"
                    "建议将其拆分为 5 分钟微步先破冰。"
                ),
                suggested_action={
                    "type": "friction_break",
                    DEMO_ALERT_MARKER_KEY: True,
                    "payload": {
                        "goalId": goal_a.public_id,
                        "taskId": task_a6.public_id,
                        "blockedCount": 1,
                        "impactedCount": 2,
                        "blockedTaskIds": [task_a6.public_id],
                    },
                },
                status="OPEN",
                created_at=alert_created_at,
            ),
            PatrolAlert(
                user_id=user.id,
                goal_id=goal_b.id,
                rule_code="DEADLINE_RISK",
                severity="critical",
                title=f"目标「{goal_b.title}」临近截止存在延期风险",
                summary=(
                    f"距离截止日 {goal_b.due_date.isoformat()} 仅剩 10 天，剩余工作量 660m，"
                    "按当前周预算（210m/周）预计可投入约 330m。"
                ),
                suggested_action={
                    "type": "open_simulator",
                    DEMO_ALERT_MARKER_KEY: True,
                    "payload": {
                        "goalId": goal_b.public_id,
                        "remainingMinutes": 660,
                        "overdueCount": 1,
                        "goalDueDate": goal_b.due_date.isoformat(),
                        "daysLeft": 10,
                    },
                },
                status="OPEN",
                created_at=alert_created_at,
            ),
        ]
        session.add_all(patrol_alerts)

        # ------------------------------------------------------------------ #
        # GoalRoute 2.0：3 条待确认外部遥测记录（GitHub / LeetCode / Anki）
        # ------------------------------------------------------------------ #
        telemetry_records = [
            PendingTelemetryRecord(
                user_id=user.id,
                goal_id=goal_a.id,
                task_id=task_a5.id,
                source="github",
                external_event_id=f"{DEMO_TELEMETRY_PREFIX}github_pr_142",
                title="GitHub PR #142: 补充 JWT 会话刷新与 CSRF 中间件单元测试",
                summary="提交 4 个 commit，改动 7 个文件（+312 / -48），CI 全部通过，待确认写入执行记录。",
                observed_minutes=50,
                payload={
                    "repo": "goalroute/fastapi-practice",
                    "prNumber": 142,
                    "commits": 4,
                    "branch": "feat/jwt-csrf",
                    DEMO_ALERT_MARKER_KEY: True,
                },
                status="PENDING",
                created_at=now - timedelta(hours=5),
            ),
            PendingTelemetryRecord(
                user_id=user.id,
                goal_id=goal_a.id,
                task_id=task_a7.id,
                source="leetcode",
                external_event_id=f"{DEMO_TELEMETRY_PREFIX}leetcode_sub_207",
                title="LeetCode #207 课程表（拓扑排序）一次通过",
                summary="Python3 用时 36ms（击败 92%），可作为依赖图调度练习记录待确认入库。",
                observed_minutes=35,
                payload={
                    "problemSlug": "course-schedule",
                    "difficulty": "Medium",
                    "runtimeMs": 36,
                    "language": "python3",
                    DEMO_ALERT_MARKER_KEY: True,
                },
                status="PENDING",
                created_at=now - timedelta(hours=3),
            ),
            PendingTelemetryRecord(
                user_id=user.id,
                goal_id=goal_b.id,
                task_id=task_b4.id,
                source="anki",
                external_event_id=f"{DEMO_TELEMETRY_PREFIX}anki_deck_thesis",
                title="Anki 牌组「毕业答辩高频追问」完成 28 张卡片复习",
                summary="正确率 89%，平均响应 6.4 秒，待确认同步为今日答辩准备执行日志。",
                observed_minutes=25,
                payload={
                    "deck": "毕业答辩高频追问",
                    "cardsReviewed": 28,
                    "accuracy": 0.89,
                    DEMO_ALERT_MARKER_KEY: True,
                },
                status="PENDING",
                created_at=now - timedelta(hours=1),
            ),
        ]
        session.add_all(telemetry_records)

        # ------------------------------------------------------------------ #
        # GoalRoute 2.0：4 张今日到期的 SM-2 间隔重复复习卡片
        # ------------------------------------------------------------------ #
        review_cards = [
            ReviewCard(
                user_id=user.id,
                goal_id=goal_a.id,
                task_id=task_a2.id,
                front="FastAPI 依赖注入（Depends）在单次请求中的缓存行为是什么？",
                back="默认 use_cache=True，同一请求内多次声明同一依赖只执行一次并复用返回值；需要每次重新求值时显式传 use_cache=False。",
                easiness_factor=2.5,
                interval_days=1,
                repetitions=0,
                due_date=today,
                last_reviewed_at=None,
                created_at=now - timedelta(days=2),
            ),
            ReviewCard(
                user_id=user.id,
                goal_id=goal_a.id,
                task_id=task_a3.id,
                front="SQLAlchemy 2.0 中 session.flush() 与 session.commit() 的核心区别是什么？",
                back="flush() 将待定 SQL 发送到数据库并生成自增主键，但仍在当前事务内可回滚；commit() 才正式提交事务并持久化。",
                easiness_factor=2.46,
                interval_days=3,
                repetitions=1,
                due_date=today,
                last_reviewed_at=now - timedelta(days=3),
                created_at=now - timedelta(days=5),
            ),
            ReviewCard(
                user_id=user.id,
                goal_id=goal_b.id,
                task_id=task_b4.id,
                front="EWMA 乐观偏差校准中，引入贝叶斯先验平滑（m=3, alpha0=1.0）的作用是什么？",
                back="在冷启动或样本数较少时抑制单次极端耗时对估算倍率的剧烈抖动，随样本增多逐步向用户真实 EWMA 收敛。",
                easiness_factor=2.5,
                interval_days=1,
                repetitions=0,
                due_date=today,
                last_reviewed_at=None,
                created_at=now - timedelta(days=1),
            ),
            ReviewCard(
                user_id=user.id,
                goal_id=goal_c.id,
                task_id=task_c3.id,
                front="为什么超过 90 分钟的高摩擦任务更容易触发连续顺延？",
                back="单次启动认知门槛过高且反馈延迟；将首步拆解为 5-15 分钟可执行微步，可显著降低启动阻力并形成完成动量。",
                easiness_factor=2.36,
                interval_days=6,
                repetitions=2,
                due_date=today,
                last_reviewed_at=now - timedelta(days=6),
                created_at=now - timedelta(days=8),
            ),
        ]
        session.add_all(review_cards)

        # ------------------------------------------------------------------ #
        # GoalRoute 3.0：2 张预置中文个人方法卡（slug 以 demo- 开头，重置时精确清理）
        # ------------------------------------------------------------------ #
        optimism_slug = f"{DEMO_SKILL_SLUG_PREFIX}optimism-buffer"
        optimism_title = "工时乐观偏差 1.35x 缓冲校准卡"
        optimism_trigger = (
            "规划或调整单次超过 60 分钟的后端开发、算法攻关与实验章节任务，"
            "或本周计划总工时超过可用预算 85% 时触发。"
        )
        optimism_strategy = (
            "依据近 10 项已完成任务的 EWMA 认知校准（实际耗时约为预估的 1.35 倍），"
            "在排期阶段统一为大任务预留 1.35x 工时缓冲；凡超过 90 分钟的任务必须先拆出"
            " 15-30 分钟零阻力破冰微步与 60 分钟核心交付块，避免连续顺延。"
        )

        golden_slug = f"{DEMO_SKILL_SLUG_PREFIX}golden-window-sprint"
        golden_title = "双峰黄金时段深度冲刺卡"
        golden_trigger = (
            "安排高优先级架构设计、FastAPI 核心联调或毕业论文实验分析等高认知负荷任务时触发。"
        )
        golden_strategy = (
            "严格将高难度深度任务锚定在实测双峰黄金专注窗口（上午 09:00-11:30 与晚间 19:30-21:30），"
            "每次专注 45-60 分钟并屏蔽外部消息打断；午后精力低谷（13:30-16:00）仅承接文档校对、"
            "依赖整理与 SM-2 记忆卡片复习。"
        )

        demo_skills = [
            PersonalSkill(
                user_id=user.id,
                slug=optimism_slug,
                title=optimism_title,
                trigger_condition=optimism_trigger,
                strategy=optimism_strategy,
                markdown_body=render_skill_markdown(
                    slug=optimism_slug,
                    title=optimism_title,
                    trigger_condition=optimism_trigger,
                    strategy=optimism_strategy,
                    confidence=0.91,
                    source_log_count=10,
                    evidence=(
                        "近 10 项已完成任务 EWMA 乐观系数稳定在 1.35x",
                        "超过 90 分钟的大体量任务先拆出 15-30 分钟微步可显著降低顺延率",
                    ),
                ),
                enabled=True,
                confidence=0.91,
                source_log_count=10,
                created_at=now - timedelta(days=2),
                updated_at=now - timedelta(hours=3),
            ),
            PersonalSkill(
                user_id=user.id,
                slug=golden_slug,
                title=golden_title,
                trigger_condition=golden_trigger,
                strategy=golden_strategy,
                markdown_body=render_skill_markdown(
                    slug=golden_slug,
                    title=golden_title,
                    trigger_condition=golden_trigger,
                    strategy=golden_strategy,
                    confidence=0.89,
                    source_log_count=14,
                    evidence=(
                        "24 小时精力曲线呈显著双峰分布：09:00-11:30 与 19:30-21:30",
                        "午后低谷 13:30-16:00 适合安排 SM-2 复习卡片与外部遥测确认",
                    ),
                ),
                enabled=True,
                confidence=0.89,
                source_log_count=14,
                created_at=now - timedelta(days=1),
                updated_at=now - timedelta(hours=2),
            ),
        ]
        session.add_all(demo_skills)

        seeded_goal_ids = [goal_a.id, goal_b.id, goal_c.id]
        # session factory 关闭了 autoflush，先显式 flush 再统计。
        session.flush()
        task_count = session.execute(
            select(func.count()).select_from(Task).where(Task.goal_id.in_(seeded_goal_ids))
        ).scalar_one()
        log_count = session.execute(
            select(func.count())
            .select_from(ExecutionLog)
            .where(ExecutionLog.goal_id.in_(seeded_goal_ids))
        ).scalar_one()
        session.commit()
        public_ids = [goal_a.public_id, goal_b.public_id, goal_c.public_id]

    return DemoSeedOut(
        seeded=True,
        goalIds=public_ids,
        goalCount=len(public_ids),
        taskCount=task_count,
        logCount=log_count,
    )


@router.post(
    "/reset",
    response_model=DemoResetOut,
    operation_id="resetDemoData",
)
def reset_demo_data(
    request: Request,
    user: User = Depends(require_user_with_csrf),
) -> DemoResetOut:
    _ensure_enabled(request)
    with session_scope(request.app.state.session_factory) as session:
        removed = _delete_demo_goals(session, user)
        session.commit()
    return DemoResetOut(removedGoals=removed)
