"""Response models for the local-only diagnostics surface."""

from __future__ import annotations

from pydantic import BaseModel


class RecentErrorOut(BaseModel):
    timestamp: str
    requestId: str
    method: str
    path: str
    statusCode: int
    code: str
    exceptionType: str | None = None
    message: str


class RecentErrorsOut(BaseModel):
    capacity: int
    count: int
    items: list[RecentErrorOut]
