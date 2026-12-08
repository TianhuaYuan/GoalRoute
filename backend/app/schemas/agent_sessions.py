"""Request and response shapes for /api/v1/agent-sessions (R12).

Session and message shapes, shared by append and model-generated replies.
"""

from __future__ import annotations

from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field

MessageRole = Literal["USER", "ASSISTANT", "TOOL", "SYSTEM"]


class AgentSessionCreateRequest(BaseModel):
    """`goalId` is optional; `title` is optional and capped at 200 characters."""

    model_config = ConfigDict(extra="forbid")

    goalId: str | None = None
    title: str | None = Field(default=None, min_length=1, max_length=200)


class AgentSessionRenameRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    title: str = Field(min_length=1, max_length=200)


class AgentSessionOut(BaseModel):
    sessionId: str
    goalId: str | None
    title: str | None
    status: Literal["ACTIVE", "CLOSED"]
    startedAt: datetime
    lastActivityAt: datetime
    createdAt: datetime


class AgentMessageOut(BaseModel):
    messageId: str
    sessionId: str
    role: MessageRole
    content: str
    sequenceNo: int
    payload: dict[str, Any] | None
    createdAt: datetime


class AgentSessionDetail(AgentSessionOut):
    messages: list[AgentMessageOut]


class AgentSessionListResponse(BaseModel):
    items: list[AgentSessionOut]
    total: int
    limit: int
    offset: int


class AgentMessageCreateRequest(BaseModel):
    """Server assigns `sequenceNo`; clients must not send it.

    `payload` is intentionally not accepted: structured references stay
    server-side until a later contract explicitly opens them.
    """

    model_config = ConfigDict(extra="forbid")

    role: MessageRole
    content: str = Field(min_length=1, max_length=8000)


class AgentMessageCreateResponse(BaseModel):
    message: AgentMessageOut
    replayed: bool
