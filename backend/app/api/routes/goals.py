"""Goal routes: create, list and read one goal (local development, 2026-11-03).

Every query is filtered by the session user; the client never supplies userId.
`sourceVersion` is an opaque `sv-<revision>` token derived from goals.revision.
"""

from __future__ import annotations

from fastapi import APIRouter, Depends, Request
from sqlalchemy import select

from app.api.deps import require_user_with_csrf
from app.core.db import session_scope
from app.core.errors import ApiError
from app.models.entities import Goal, Stage, Task, User
from app.schemas.goals import (
    GoalCreateRequest,
    GoalDetail,
    GoalOut,
    StageOut,
    TaskOut,
)

router = APIRouter(prefix="/goals", tags=["goals"])

NOT_FOUND = "The goal does not exist."


def _source_version(revision: int) -> str:
    return f"sv-{revision}"


def _goal_out(goal: Goal) -> GoalOut:
    return GoalOut(
        goalId=goal.public_id,
        title=goal.title,
        description=goal.description,
        category=goal.category,
        priority=goal.priority,
        dueDate=goal.due_date,
        weeklyAvailableMinutes=goal.weekly_available_minutes,
        completionCriteria=goal.completion_criteria,
        sourceVersion=_source_version(goal.revision),
        createdAt=goal.created_at,
    )


@router.post("", status_code=201, response_model=GoalOut)
def create_goal(
    payload: GoalCreateRequest,
    request: Request,
    user: User = Depends(require_user_with_csrf),
) -> GoalOut:
    with session_scope(request.app.state.session_factory) as session:
        goal = Goal(
            user_id=user.id,
            title=payload.title,
            description=payload.description,
            category=payload.category,
            priority=payload.priority,
            due_date=payload.dueDate,
            weekly_available_minutes=payload.weeklyAvailableMinutes,
            completion_criteria=payload.completionCriteria,
        )
        session.add(goal)
        session.flush()
        session.refresh(goal)
        session.commit()
    return _goal_out(goal)


@router.get("", response_model=list[GoalOut])
def list_goals(request: Request, user: User = Depends(require_user_with_csrf)) -> list[GoalOut]:
    with session_scope(request.app.state.session_factory) as session:
        goals = session.execute(
            select(Goal)
            .where(Goal.user_id == user.id)
            .order_by(Goal.created_at.desc(), Goal.id.desc())
        ).scalars().all()
        return [_goal_out(goal) for goal in goals]


@router.get("/{goalId}", response_model=GoalDetail)
def get_goal(
    goalId: str,
    request: Request,
    user: User = Depends(require_user_with_csrf),
) -> GoalDetail:
    with session_scope(request.app.state.session_factory) as session:
        goal = session.execute(
            select(Goal).where(Goal.public_id == goalId, Goal.user_id == user.id)
        ).scalar_one_or_none()
        if goal is None:
            raise ApiError(404, "RESOURCE_NOT_FOUND", NOT_FOUND)
        stages = session.execute(
            select(Stage)
            .where(Stage.goal_id == goal.id)
            .order_by(Stage.order_index, Stage.id)
        ).scalars().all()
        tasks = session.execute(
            select(Task)
            .where(Task.goal_id == goal.id)
            .order_by(Task.id)
        ).scalars().all()
        stage_ids = {stage.id: stage.public_id for stage in stages}
        task_ids = {task.id: task.public_id for task in tasks}
        return GoalDetail(
            goal=_goal_out(goal),
            stages=[
                StageOut(
                    stageId=stage.public_id,
                    goalId=goal.public_id,
                    title=stage.title,
                    order=stage.order_index,
                )
                for stage in stages
            ],
            tasks=[
                TaskOut(
                    taskId=task.public_id,
                    goalId=goal.public_id,
                    stageId=stage_ids.get(task.stage_id, ""),
                    parentTaskId=(
                        task_ids.get(task.parent_task_id)
                        if task.parent_task_id is not None
                        else None
                    ),
                    title=task.title,
                    status=task.status,
                    dueDate=task.due_date,
                    priority=task.priority,
                    plannedMinutes=task.planned_minutes,
                    completionCriteria=task.completion_criteria,
                )
                for task in tasks
            ],
        )
