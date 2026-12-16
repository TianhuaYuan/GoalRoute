"""Read-only planning-quality helpers (OKR check, tool execution policy).

Copied rules live in ``app.services.planning_quality`` (see docs/research/10-…).
Nothing here writes business data: the OKR check only evaluates the submitted
draft, and the tool list only exposes the metadata table.
"""

from __future__ import annotations

from fastapi import APIRouter, Depends
from pydantic import BaseModel, ConfigDict, Field

from app.api.deps import require_user, require_user_with_csrf
from app.models.entities import User
from app.services.planning_quality.openokr_quality import (
    AlignmentCheckInput,
    GoalQuality,
    KeyResultInput,
    ObjectiveInput,
    evaluate_goal,
)
from app.services.planning_quality.sunsama_tools import TOOL_METADATA, infer_metadata

router = APIRouter(prefix="/planning-quality", tags=["planning-quality"])


class OkrCheckRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    objective: ObjectiveInput
    keyResults: list[KeyResultInput] = Field(min_length=1, max_length=20)
    alignment: AlignmentCheckInput | None = None


class ToolPolicyOut(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: str
    title: str
    scopes: list[str]
    readOnly: bool
    destructive: bool
    idempotent: bool
    policy: str


class ToolPolicyListOut(BaseModel):
    model_config = ConfigDict(extra="forbid")
    items: list[ToolPolicyOut]
    knownTools: int


@router.get("/tools", response_model=ToolPolicyListOut, operation_id="listPlanningQualityTools")
def list_planning_quality_tools(user: User = Depends(require_user)) -> ToolPolicyListOut:
    """The copied tool-classification table, with GoalRoute's execution policy per tool."""
    items = []
    for name in sorted(TOOL_METADATA):
        meta = TOOL_METADATA[name]
        policy = "read_only" if meta.read_only else "confirm" if meta.destructive else "auto"
        items.append(ToolPolicyOut(
            name=name, title=meta.title, scopes=list(meta.scopes), readOnly=meta.read_only,
            destructive=meta.destructive, idempotent=meta.idempotent, policy=policy,
        ))
    return ToolPolicyListOut(items=items, knownTools=len(items))


@router.get("/infer")
def infer_tool_policy(name: str = "list_goals", user: User = Depends(require_user)) -> ToolPolicyOut:
    """Infer the policy for a tool absent from the copied table (GoalRoute's own tools)."""
    meta = infer_metadata(name, scopes=("tasks:read", "tasks:write"))
    return ToolPolicyOut(
        name=name, title=meta.title, scopes=list(meta.scopes), readOnly=meta.read_only,
        destructive=meta.destructive, idempotent=meta.idempotent,
        policy="read_only" if meta.read_only else "confirm" if meta.destructive else "auto",
    )


@router.post("/okr/check", response_model=GoalQuality, operation_id="checkOkrDraft")
def check_okr_draft(payload: OkrCheckRequest, user: User = Depends(require_user_with_csrf)) -> GoalQuality:
    """Evaluate an unsaved objective + key results draft; never persists anything."""
    return evaluate_goal(payload.objective, payload.keyResults, alignment=payload.alignment)
