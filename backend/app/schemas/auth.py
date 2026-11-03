"""Request and response shapes for /api/v1/auth (camelCase JSON)."""

from __future__ import annotations

from pydantic import BaseModel, ConfigDict, EmailStr, Field


class RegisterRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    email: EmailStr
    password: str
    displayName: str | None = Field(default=None, max_length=100)


class LoginRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    email: EmailStr
    password: str


class AuthUser(BaseModel):
    userId: str
    email: str
    displayName: str | None
    timezone: str
