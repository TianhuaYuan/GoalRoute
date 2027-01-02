"""Auditable personal episodic memory routes (GoalRoute 2.0 B2, §3.5).

Mounted under ``/api/v1`` by ``app.api.router``:
- ``GET /api/v1/memory/graph``
- ``POST /api/v1/memory/events``
- ``DELETE /api/v1/memory/events/{eventId}``

All queries are strictly scoped to the authenticated session user; cross-user
or missing references always return ``404 RESOURCE_NOT_FOUND``. Deletions are
real physical SQL ``DELETE`` statements with zero tombstones.
"""

from __future__ import annotations

from datetime import datetime
from typing import Literal

from fastapi import APIRouter, Depends, Query, Request, Response
from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.api.deps import require_user_with_csrf
from app.core.db import session_scope
from app.core.errors import ApiError
from app.models.entities import User
from app.services.memory.pg_store import (
    DriftStatus,
    EdgeRelation,
    InvalidMemoryWindowError,
    MemoryGoalNotFoundError,
    MemoryItemNotFoundError,
    MemoryKind,
    MemoryNodeRecord,
    PostgresMemoryStore,
)

router = APIRouter(prefix="/memory", tags=["memory"])

GOAL_NOT_FOUND = "The goal does not exist."
MEMORY_NOT_FOUND = "The memory event does not exist."


class MemoryEventCreateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    goalId: str | None = Field(default=None, min_length=1, max_length=64)
    kind: Literal["PREFERENCE", "HABIT", "LESSON", "FACT"]
    content: str = Field(min_length=1, max_length=4000)
    tags: list[str] = Field(default_factory=list, max_length=20)
    confidence: float = Field(default=0.8, ge=0.0, le=1.0)
    validFrom: datetime | None = None
    validTo: datetime | None = None
    supersedesMemoryId: str | None = Field(default=None, min_length=1, max_length=64)

    @field_validator("content")
    @classmethod
    def _validate_content(cls, value: str) -> str:
        stripped = value.strip()
        if not stripped:
            raise ValueError("content must not be blank")
        return stripped

    @field_validator("tags")
    @classmethod
    def _validate_tags(cls, values: list[str]) -> list[str]:
        cleaned: list[str] = []
        for raw in values:
            tag = raw.strip()
            if not tag:
                continue
            if len(tag) > 64:
                raise ValueError("each tag must be at most 64 characters")
            cleaned.append(tag)
        return cleaned


class MemoryNodeOut(BaseModel):
    memoryId: str
    goalId: str | None
    kind: MemoryKind
    content: str
    tags: list[str]
    confidence: float
    validFrom: datetime
    validTo: datetime | None
    recallCount: int
    lastRecalledAt: datetime | None = None
    createdAt: datetime


class MemoryEdgeOut(BaseModel):
    source: str
    target: str
    relation: EdgeRelation


class MemoryDriftOut(BaseModel):
    status: DriftStatus
    avgRecallConfidence: float


class MemoryGraphOut(BaseModel):
    nodes: list[MemoryNodeOut]
    edges: list[MemoryEdgeOut]
    drift: MemoryDriftOut


def _node_out(record: MemoryNodeRecord) -> MemoryNodeOut:
    return MemoryNodeOut(
        memoryId=record.memory_id,
        goalId=record.goal_id,
        kind=record.kind,
        content=record.content,
        tags=record.tags,
        confidence=record.confidence,
        validFrom=record.valid_from,
        validTo=record.valid_to,
        recallCount=record.recall_count,
        lastRecalledAt=record.last_recalled_at,
        createdAt=record.created_at,
    )


@router.get("/graph", response_model=MemoryGraphOut)
def get_memory_graph(
    request: Request,
    goalId: str | None = Query(default=None, min_length=1, max_length=64),
    kind: Literal["PREFERENCE", "HABIT", "LESSON", "FACT"] | None = Query(default=None),
    includeExpired: bool = Query(default=True),
    asOf: datetime | None = Query(default=None),
    user: User = Depends(require_user_with_csrf),
) -> MemoryGraphOut:
    """Return the user's auditable memory graph (nodes, edges, drift)."""

    with session_scope(request.app.state.session_factory) as session:
        store = PostgresMemoryStore(session, user.id)
        try:
            snapshot = store.build_graph(
                goal_public_id=goalId,
                kind=kind,
                include_expired=includeExpired,
                as_of=asOf,
            )
        except MemoryGoalNotFoundError:
            raise ApiError(404, "RESOURCE_NOT_FOUND", GOAL_NOT_FOUND) from None

    return MemoryGraphOut(
        nodes=[_node_out(node) for node in snapshot.nodes],
        edges=[
            MemoryEdgeOut(source=edge.source, target=edge.target, relation=edge.relation)
            for edge in snapshot.edges
        ],
        drift=MemoryDriftOut(
            status=snapshot.drift.status,
            avgRecallConfidence=snapshot.drift.avg_recall_confidence,
        ),
    )


@router.post("/events", status_code=201, response_model=MemoryNodeOut)
def create_memory_event(
    payload: MemoryEventCreateRequest,
    request: Request,
    user: User = Depends(require_user_with_csrf),
) -> MemoryNodeOut:
    """Create a temporal personal memory event for the current user."""

    with session_scope(request.app.state.session_factory) as session:
        store = PostgresMemoryStore(session, user.id)
        try:
            record = store.create_event(
                kind=payload.kind,
                content=payload.content,
                goal_public_id=payload.goalId,
                tags=payload.tags,
                confidence=payload.confidence,
                valid_from=payload.validFrom,
                valid_to=payload.validTo,
                supersedes_memory_id=payload.supersedesMemoryId,
            )
        except MemoryGoalNotFoundError:
            raise ApiError(404, "RESOURCE_NOT_FOUND", GOAL_NOT_FOUND) from None
        except MemoryItemNotFoundError:
            raise ApiError(404, "RESOURCE_NOT_FOUND", MEMORY_NOT_FOUND) from None
        except InvalidMemoryWindowError as exc:
            raise ApiError(
                422,
                "INVALID_REQUEST",
                str(exc),
                details={
                    "violations": [
                        {
                            "path": "validTo",
                            "code": "INVALID_VALID_WINDOW",
                            "message": str(exc),
                        }
                    ]
                },
            ) from None
        session.commit()
    return _node_out(record)


@router.delete("/events/{eventId}", status_code=204)
def delete_memory_event(
    eventId: str,
    request: Request,
    user: User = Depends(require_user_with_csrf),
) -> Response:
    """Physically delete a user-owned memory event (no tombstones)."""

    with session_scope(request.app.state.session_factory) as session:
        store = PostgresMemoryStore(session, user.id)
        deleted = store.delete_event(eventId)
        if not deleted:
            raise ApiError(404, "RESOURCE_NOT_FOUND", MEMORY_NOT_FOUND)
        session.commit()
    return Response(status_code=204)
