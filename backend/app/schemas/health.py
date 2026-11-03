"""Fixed response shapes for the ALLOW health routes."""

from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field


class HealthStatus(BaseModel):
    status: Literal["ok"]


class ErrorBody(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    code: str
    message: str
    details: dict[str, Any] | None = None
    request_id: str | None = Field(default=None, alias="requestId")


class ErrorResponse(BaseModel):
    error: ErrorBody
