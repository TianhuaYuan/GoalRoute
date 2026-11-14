"""Bounded cross-task execution-log reads (E2).

`/today` needs one request per day instead of one per task. Both bounds are
calendar dates in Asia/Shanghai — the same timezone behind goal stats' "today" —
so a log recorded at 15:59Z belongs to that Shanghai day and 16:00Z to the next.

Unbounded reads are not allowed: `from` and `to` are required query parameters,
and FastAPI rejects a missing one with 422 before the query runs.
"""

from __future__ import annotations

from datetime import date, datetime, time, timedelta

from fastapi import APIRouter, Depends, Query, Request
from sqlalchemy import select

from app.api.deps import require_user
from app.api.routes.tasks import _log_out
from app.core.db import session_scope
from app.core.timezone import USER_TIMEZONE
from app.models.entities import ExecutionLog, Goal, Task, User
from app.schemas.tasks import ExecutionLogOut, ExecutionLogRangeResponse

router = APIRouter(prefix="/execution-logs", tags=["execution-logs"])


@router.get("", response_model=ExecutionLogRangeResponse)
def list_execution_logs_by_range(
    request: Request,
    from_: date = Query(alias="from"),
    to: date = Query(),
    user: User = Depends(require_user),
) -> ExecutionLogRangeResponse:
    """Return this user's logs recorded in `from`..`to` (Shanghai dates, inclusive)."""
    start = datetime.combine(from_, time.min, tzinfo=USER_TIMEZONE)
    end = datetime.combine(to + timedelta(days=1), time.min, tzinfo=USER_TIMEZONE)
    with session_scope(request.app.state.session_factory) as session:
        rows = session.execute(
            select(ExecutionLog, Task, Goal)
            .join(Task, Task.id == ExecutionLog.task_id)
            .join(Goal, Goal.id == Task.goal_id)
            .where(
                ExecutionLog.user_id == user.id,
                ExecutionLog.recorded_at >= start,
                ExecutionLog.recorded_at < end,
            )
            .order_by(ExecutionLog.recorded_at.desc(), ExecutionLog.id.desc())
        ).all()
        items: list[ExecutionLogOut] = [_log_out(log, task, goal) for log, task, goal in rows]
    return ExecutionLogRangeResponse(
        items=items,
        totalMinutes=sum(item.actualMinutes for item in items),
        count=len(items),
    )
