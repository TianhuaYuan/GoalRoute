"""Compute read-only goal observations from an authenticated user's tasks."""

from datetime import date, timedelta

from sqlalchemy import case, func, select
from sqlalchemy.orm import Session

from app.models.entities import Goal, Task, User


def due_soon_window(user: User, default: int) -> int:
    return user.assistant_due_soon_days if user.assistant_due_soon_days is not None else default


def goal_observations(session: Session, user_id: int, today: date, due_soon_days: int) -> list[dict[str, str | int]]:
    blocked = func.sum(case((Task.status == "BLOCKED", 1), else_=0))
    overdue = func.sum(case(((Task.status != "COMPLETED") & (Task.due_date < today), 1), else_=0))
    due_today = func.sum(case(((Task.status != "COMPLETED") & (Task.due_date == today), 1), else_=0))
    due_soon = func.sum(case(((Task.status != "COMPLETED") & (Task.due_date > today) &
                              (Task.due_date <= today + timedelta(days=due_soon_days)), 1), else_=0))
    rows = session.execute(
        select(Goal.public_id, Goal.title, blocked, overdue, due_today, due_soon)
        .join(Task, Task.goal_id == Goal.id)
        .where(Goal.user_id == user_id)
        .group_by(Goal.id, Goal.public_id, Goal.title)
        .having((blocked > 0) | (overdue > 0) | (due_today > 0) | (due_soon > 0))
        .order_by(overdue.desc(), blocked.desc(), due_today.desc(), due_soon.desc(), Goal.id)
    ).all()
    return [{"goalId": goal_id, "goalTitle": title, "blockedCount": blocked_count, "overdueCount": overdue_count,
             "dueTodayCount": today_count, "dueSoonCount": soon_count}
            for goal_id, title, blocked_count, overdue_count, today_count, soon_count in rows]


def goal_overview(session: Session, user_id: int) -> list[dict[str, str | int | None]]:
    completed = func.sum(case((Task.status == "COMPLETED", 1), else_=0))
    rows = session.execute(
        select(Goal.public_id, Goal.title, Goal.due_date, func.count(Task.id), completed)
        .outerjoin(Task, Task.goal_id == Goal.id)
        .where(Goal.user_id == user_id)
        .group_by(Goal.id, Goal.public_id, Goal.title, Goal.due_date)
        .order_by(Goal.id)
    ).all()
    return [{"goalId": goal_id, "goalTitle": title, "dueDate": due.isoformat() if due else None,
             "taskCount": count, "completedCount": done} for goal_id, title, due, count, done in rows]
