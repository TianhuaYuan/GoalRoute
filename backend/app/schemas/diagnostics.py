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


class PlanProviderOut(BaseModel):
    """Resolved planner provider; resolved without contacting any endpoint."""

    configured: str
    effective: str
    fallback: bool
    fallbackReason: str | None = None
    apiKeyConfigured: bool
    baseUrlConfigured: bool
    modelNameConfigured: bool
    networkEgress: bool


class MetricsOut(BaseModel):
    startedAt: str
    uptimeSeconds: float
    totalRequests: int
    statusCounts: dict[str, int]
    serverErrorCount: int
    averageDurationMs: float
    maxDurationMs: float
    planProvider: PlanProviderOut
