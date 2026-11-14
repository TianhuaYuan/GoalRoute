"""Environment settings.

Model provider, base URL, and model name stay configurable (ADR-0001 D3)
and are unused in this shell. Nothing here selects a vendor.
"""

from __future__ import annotations

import os
from typing import Self

from pydantic import BaseModel, Field, field_validator

_ENV_FIELDS = {
    "APP_ENV": "app_env",
    "DATABASE_URL": "database_url",
    "DB_CONNECT_TIMEOUT_SECONDS": "db_connect_timeout_seconds",
    "CORS_ORIGINS": "cors_origins",
    "MODEL_PROVIDER": "model_provider",
    "MODEL_BASE_URL": "model_base_url",
    "MODEL_NAME": "model_name",
    "MODEL_API_KEY": "model_api_key",
    "MODEL_TIMEOUT_SECONDS": "model_timeout_seconds",
    "MODEL_SETTINGS_ENCRYPTION_KEY": "model_settings_encryption_key",
    "MODEL_SETTINGS_ADMIN_EMAILS": "model_settings_admin_emails",
    "SESSION_COOKIE_SECURE": "session_cookie_secure",
    "PLANNING_DEADLINE_SECONDS": "planning_deadline_seconds",
    "ATTEMPT_LEASE_SECONDS": "attempt_lease_seconds",
    "CONFIRMATION_LEASE_SECONDS": "confirmation_lease_seconds",
    "DUE_SOON_DAYS": "due_soon_days",
    "EXECUTION_LOG_EDIT_WINDOW_HOURS": "execution_log_edit_window_hours",
    "LOG_LEVEL": "log_level",
    "LOG_JSON": "log_json",
    "ERROR_BUFFER_SIZE": "error_buffer_size",
    "DEMO_DATA_ENABLED": "demo_data_enabled",
}


class Settings(BaseModel):
    app_env: str = "local"
    database_url: str = "postgresql+psycopg://postgres:postgres@127.0.0.1:5432/goalroute_dev"
    db_connect_timeout_seconds: int = Field(default=3, ge=1, le=5)
    cors_origins: str = "http://localhost:5173"
    model_provider: str = ""
    model_base_url: str = ""
    model_name: str = ""
    # Secrets come from .env only; never persisted or logged.
    model_api_key: str = ""
    model_timeout_seconds: int = Field(default=30, ge=1, le=120)
    # Passphrase for the API key stored by the runtime model-settings page.
    # Empty means a key derived from DATABASE_URL (keeps plaintext out of a DB
    # dump; set this to keep the ciphertext useless on its own).
    model_settings_encryption_key: str = ""
    # Comma-separated emails allowed to change the global model settings.
    # Empty keeps the single-tenant default: any authenticated user may write.
    model_settings_admin_emails: str = ""
    # U-13: 12-hour absolute session expiry; plain HTTP locally means no Secure.
    session_ttl_hours: int = Field(default=12, ge=1)
    session_cookie_secure: bool = False
    session_cleanup_interval_seconds: int = Field(default=3600, ge=60)
    # ADR-0002: 120 s is the starting bound for one generation request.
    planning_deadline_seconds: int = Field(default=120, ge=1, le=600)
    # 03 §3.2: generation lease is min(30 s, remaining deadline).
    attempt_lease_seconds: int = Field(default=30, ge=1, le=120)
    # U-04: confirmation lease is 60 s and is never renewed.
    confirmation_lease_seconds: int = Field(default=60, ge=1, le=600)
    # U-08 (D-2026-11-04-09): "due soon" window, configurable via env.
    due_soon_days: int = Field(default=3, ge=0, le=30)
    # U-10 (D-2026-11-04-10): execution-log correction window, configurable.
    execution_log_edit_window_hours: int = Field(default=24, ge=1, le=168)
    # Observability (D-2026-11-04-13): JSON logs on stdout, local error inbox.
    log_level: str = "INFO"
    log_json: bool = True
    error_buffer_size: int = Field(default=50, ge=1, le=500)
    # 演示数据写入开关：默认关闭，只有本机/演示档位显式打开才会注册可用接口。
    demo_data_enabled: bool = False

    @field_validator("database_url")
    @classmethod
    def database_url_uses_psycopg_driver(cls, value: str) -> str:
        if not value.startswith("postgresql+psycopg://"):
            raise ValueError("DATABASE_URL must use the postgresql+psycopg driver")
        return value

    @classmethod
    def from_env(cls) -> Self:
        raw: dict[str, str] = {}
        for env_name, field_name in _ENV_FIELDS.items():
            if env_name in os.environ:
                raw[field_name] = os.environ[env_name]
        return cls.model_validate(raw)
