"""Personal Agent autonomous mission runner route (GoalRoute 4.0 B1, Contract §7.4).

Mounted under ``/api/v1``:
- ``POST /api/v1/agent/missions``
"""

from __future__ import annotations

from fastapi import APIRouter, Depends, Request

from app.api.deps import require_user_with_csrf
from app.models.entities import User
from app.services.agent_missions import (
    AgentMissionRequest,
    AgentMissionResponse,
    run_agent_mission,
)

router = APIRouter(prefix="/agent", tags=["agent-missions"])


@router.post(
    "/missions",
    response_model=AgentMissionResponse,
    operation_id="runAgentMission",
    summary="执行个人助手多步自主规划任务（只读诊断或生成待审变更单，绝不绕过确认写入业务表）",
)
async def run_agent_mission_route(
    payload: AgentMissionRequest,
    request: Request,
    user: User = Depends(require_user_with_csrf),
) -> AgentMissionResponse:
    """Run a multi-step Personal Agent mission scoped strictly to the signed-in user."""
    return await run_agent_mission(
        session_factory=request.app.state.session_factory,
        user=user,
        payload=payload,
        executor_owner=getattr(request.app.state, "executor_owner", None),
    )


__all__ = ["router"]
