"""Request/response models for the runtime model settings page."""

from __future__ import annotations

from pydantic import BaseModel, Field


class ModelSettingsSourcesOut(BaseModel):
    """Where each effective value came from (database wins over environment)."""

    provider: str
    baseUrl: str
    modelName: str
    apiKey: str
    timeoutSeconds: str


class ModelSettingsEnvOut(BaseModel):
    provider: str
    baseUrl: str
    modelName: str
    timeoutSeconds: int
    apiKeyConfigured: bool


class ModelSettingsOut(BaseModel):
    provider: str
    baseUrl: str
    modelName: str
    timeoutSeconds: int
    apiKeyConfigured: bool
    apiKeyState: str
    apiKeyLast4: str | None = None
    apiKeySource: str
    sources: ModelSettingsSourcesOut
    effective: str
    fallback: bool
    fallbackReason: str | None = None
    networkEgress: bool
    envDefaults: ModelSettingsEnvOut
    updatedAt: str | None = None
    updatedByUserId: int | None = None


class ModelSettingsUpdate(BaseModel):
    provider: str = Field(default="mock")
    baseUrl: str = Field(default="", max_length=500)
    modelName: str = Field(default="", max_length=200)
    timeoutSeconds: int = Field(default=30, ge=1, le=120)
    # None = keep the stored key; "" = clear it and fall back to `.env`.
    apiKey: str | None = Field(default=None, max_length=500)
    clearApiKey: bool = False


class ConnectionTestRequest(BaseModel):
    """Draft values so the page can test before saving."""

    provider: str | None = None
    baseUrl: str | None = None
    modelName: str | None = None
    timeoutSeconds: int | None = Field(default=None, ge=1, le=120)
    # A non-empty value wins over the stored key; None uses the stored one.
    apiKey: str | None = Field(default=None, max_length=500)


class ConnectionTestOut(BaseModel):
    ok: bool
    reasonCode: str
    message: str
    httpStatus: int | None = None
    latencyMs: int
    missingFields: list[str] | None = None
