"""演示数据一键填充与重置（仅本机/演示环境，默认关闭）。

- `DEMO_DATA_ENABLED=true` 且 `APP_ENV` 为 `local`/`demo` 时才可用，其余环境返回
  普通 `404 RESOURCE_NOT_FOUND`，与诊断端点的门控方式一致。
- 数据直接写入当前登录用户：两个目标，其中一个带完整阶段与已确认任务，含逾期、
  临期任务和执行记录，便于日历与统计有真实内容可看。
- 所有演示目标的标题都以 `演示 · ` 开头，重置时只删除这些目标，不碰用户自己的数据。
"""

from __future__ import annotations

from datetime import datetime, time, timedelta
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, Request
from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from app.api.deps import require_user_with_csrf
from app.core.db import session_scope
from app.core.errors import ApiError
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

router = APIRouter(prefix="/demo", tags=["demo"])

USER_TIMEZONE = ZoneInfo("Asia/Shanghai")
DEMO_TITLE_PREFIX = "演示 · "
DEMO_DESCRIPTION = "演示数据，可通过「清空演示数据」一键重置。"


def _ensure_enabled(request: Request) -> None:
    settings = request.app.state.settings
    if not settings.demo_data_enabled or settings.app_env not in {"local", "demo"}:
        raise ApiError(404, "RESOURCE_NOT_FOUND", "Resource not found.")


def _demo_goal_ids(session: Session, user: User) -> list[int]:
    return list(
        session.execute(
            select(Goal.id).where(
                Goal.user_id == user.id,
                Goal.title.startswith(DEMO_TITLE_PREFIX),
            )
        ).scalars()
    )


def _delete_demo_goals(session: Session, user: User) -> int:
    """按外键顺序清掉演示目标及其派生数据；只匹配带演示前缀的标题。"""

    goal_ids = _demo_goal_ids(session, user)
    if not goal_ids:
        return 0

    proposal_ids = select(Proposal.id).where(Proposal.goal_id.in_(goal_ids))
    attempt_ids = select(PlanningAttempt.id).where(PlanningAttempt.goal_id.in_(goal_ids))
    session_ids = select(AgentSession.id).where(AgentSession.goal_id.in_(goal_ids))

    session.execute(delete(GoalAudit).where(GoalAudit.goal_id.in_(goal_ids)))
    session.execute(delete(AgentMessage).where(AgentMessage.session_id.in_(session_ids)))
    session.execute(delete(AgentSession).where(AgentSession.goal_id.in_(goal_ids)))
    session.execute(
        delete(ConfirmationExecution).where(
            ConfirmationExecution.proposal_id.in_(proposal_ids)
        )
    )
    session.execute(delete(Proposal).where(Proposal.goal_id.in_(goal_ids)))
    session.execute(delete(PlanningTrace).where(PlanningTrace.attempt_id.in_(attempt_ids)))
    session.execute(delete(PlanningAttempt).where(PlanningAttempt.goal_id.in_(goal_ids)))
    session.execute(delete(ExecutionLog).where(ExecutionLog.goal_id.in_(goal_ids)))
    session.execute(delete(Task).where(Task.goal_id.in_(goal_ids)))
    session.execute(delete(Stage).where(Stage.goal_id.in_(goal_ids)))
    session.execute(delete(Goal).where(Goal.id.in_(goal_ids)))
    return len(goal_ids)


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
    today,
) -> Goal:
    goal = Goal(
        user_id=user.id,
        title=DEMO_TITLE_PREFIX + title,
        description=DEMO_DESCRIPTION,
        category=category,
        priority=priority,
        due_date=today + timedelta(days=due_in_days),
        weekly_available_minutes=weekly_minutes,
        completion_criteria=criteria,
        revision=1,
    )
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
    due_in_days: int | None,
    planned_minutes: int,
    criteria: str,
    today,
) -> Task:
    completed_at = None
    if status == "COMPLETED":
        completed_at = datetime.combine(
            today + timedelta(days=due_in_days if due_in_days is not None else 0),
            time(18, 0),
            tzinfo=USER_TIMEZONE,
        )
    task = Task(
        goal_id=goal.id,
        stage_id=stage.id,
        parent_task_id=None,
        title=title,
        status=status,
        due_date=None if due_in_days is None else today + timedelta(days=due_in_days),
        priority="中",
        planned_minutes=planned_minutes,
        completion_criteria=criteria,
        completed_at=completed_at,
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
) -> None:
    session.add(
        ExecutionLog(
            user_id=user.id,
            goal_id=goal.id,
            task_id=task.id,
            actual_minutes=minutes,
            content=content,
            blocked_reason=None,
            recorded_at=recorded_at,
        )
    )


@router.post(
    "/demo/seed",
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

    with session_scope(request.app.state.session_factory) as session:
        # 重复点击不会叠加：先清掉上一轮演示数据，再写入一份新的。
        _delete_demo_goals(session, user)

        goal_a = _create_goal(
            session,
            user,
            title="八周 Python 基础",
            category="学习",
            priority="中",
            due_in_days=50,
            weekly_minutes=240,
            criteria="能独立写脚本并讲清思路",
            today=today,
        )
        stage_a1 = _create_stage(session, goal_a, "打基础", 1)
        stage_a2 = _create_stage(session, goal_a, "函数与模块", 2)
        stage_a3 = _create_stage(session, goal_a, "小项目", 3)
        stage_a4 = _create_stage(session, goal_a, "复盘", 4)

        task_a1 = _create_task(
            session,
            goal_a,
            stage_a1,
            title="装好环境并跑通 Hello World",
            status="COMPLETED",
            due_in_days=-7,
            planned_minutes=60,
            criteria="终端能打印 Hello World",
            today=today,
        )
        task_a2 = _create_task(
            session,
            goal_a,
            stage_a1,
            title="掌握变量与循环",
            status="COMPLETED",
            due_in_days=-4,
            planned_minutes=90,
            criteria="能写出 3 个循环小练习",
            today=today,
        )
        task_a3 = _create_task(
            session,
            goal_a,
            stage_a1,
            title="写第一个小脚本",
            status="IN_PROGRESS",
            due_in_days=1,
            planned_minutes=120,
            criteria="脚本能读取文件并输出结果",
            today=today,
        )
        task_a4 = _create_task(
            session,
            goal_a,
            stage_a2,
            title="拆函数练习",
            status="TODO",
            due_in_days=-2,
            planned_minutes=90,
            criteria="把脚本拆成 4 个函数",
            today=today,
        )
        task_a5 = _create_task(
            session,
            goal_a,
            stage_a2,
            title="读标准库文档",
            status="TODO",
            due_in_days=3,
            planned_minutes=60,
            criteria="列出 5 个常用模块",
            today=today,
        )
        _create_task(
            session,
            goal_a,
            stage_a3,
            title="命令行记账工具",
            status="TODO",
            due_in_days=8,
            planned_minutes=180,
            criteria="能记录并汇总一周开销",
            today=today,
        )
        _create_task(
            session,
            goal_a,
            stage_a3,
            title="给项目加测试",
            status="TODO",
            due_in_days=12,
            planned_minutes=90,
            criteria="至少 6 条测试通过",
            today=today,
        )
        _create_task(
            session,
            goal_a,
            stage_a4,
            title="写复盘笔记",
            status="TODO",
            due_in_days=20,
            planned_minutes=45,
            criteria="写清三个卡点与下一步",
            today=today,
        )

        _create_log(
            session,
            user,
            goal_a,
            task_a1,
            minutes=55,
            content="装好 Python 与编辑器，跑通 Hello World。",
            recorded_at=now - timedelta(days=6),
        )
        _create_log(
            session,
            user,
            goal_a,
            task_a2,
            minutes=100,
            content="练了 for/while 与列表推导，完成 3 个小练习。",
            recorded_at=now - timedelta(days=3),
        )
        # 24 小时窗口内的记录，演示「更正」按钮可用。
        _create_log(
            session,
            user,
            goal_a,
            task_a2,
            minutes=45,
            content="又补了一次循环练习，顺手整理了笔记。",
            recorded_at=now - timedelta(hours=2),
        )

        goal_b = _create_goal(
            session,
            user,
            title="每周三次跑步",
            category="健康",
            priority="高",
            due_in_days=30,
            weekly_minutes=180,
            criteria="连续四周每周完成 3 次训练",
            today=today,
        )
        stage_b1 = _create_stage(session, goal_b, "适应期", 1)
        stage_b2 = _create_stage(session, goal_b, "稳定期", 2)

        task_b1 = _create_task(
            session,
            goal_b,
            stage_b1,
            title="跑 3 公里 × 2 次",
            status="COMPLETED",
            due_in_days=-5,
            planned_minutes=90,
            criteria="两次都跑完 3 公里",
            today=today,
        )
        _create_task(
            session,
            goal_b,
            stage_b1,
            title="跑一次 5 公里",
            status="TODO",
            due_in_days=-1,
            planned_minutes=60,
            criteria="配速稳定在 7 分以内",
            today=today,
        )
        _create_task(
            session,
            goal_b,
            stage_b1,
            title="力量训练 2 次",
            status="IN_PROGRESS",
            due_in_days=2,
            planned_minutes=60,
            criteria="完成深蹲与核心各 2 组",
            today=today,
        )
        _create_task(
            session,
            goal_b,
            stage_b2,
            title="周末长距离 8 公里",
            status="TODO",
            due_in_days=6,
            planned_minutes=90,
            criteria="中途不停，配速不超过 7 分 30 秒",
            today=today,
        )

        _create_log(
            session,
            user,
            goal_b,
            task_b1,
            minutes=85,
            content="两次 3 公里都完成，最后一次配速 6 分 40 秒。",
            recorded_at=now - timedelta(days=4),
        )

        seeded_goal_ids = [goal_a.id, goal_b.id]
        task_count = session.execute(
            select(func.count()).select_from(Task).where(Task.goal_id.in_(seeded_goal_ids))
        ).scalar_one()
        log_count = session.execute(
            select(func.count())
            .select_from(ExecutionLog)
            .where(ExecutionLog.goal_id.in_(seeded_goal_ids))
        ).scalar_one()
        session.commit()
        public_ids = [goal_a.public_id, goal_b.public_id]

    return DemoSeedOut(
        seeded=True,
        goalIds=public_ids,
        goalCount=len(public_ids),
        taskCount=task_count,
        logCount=log_count,
    )


@router.post(
    "/demo/reset",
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
