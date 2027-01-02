"""Runtime model settings: database overrides with environment defaults.

Resolution order (per field): a non-empty value in the single-row
``model_settings`` table wins; otherwise the process environment (`.env`)
value is used. There is deliberately no process-level cache: every generation
request reads the row, so a save applies to the next request in every worker
and container without a restart or reload signal. A request that is already
running keeps the settings it resolved when it started.

The API key is Fernet-encrypted at rest and never leaves the process in
plaintext: responses expose only ``apiKeyConfigured`` and the last four
characters. Logs and traces record neither the key nor prompts.
"""

from __future__ import annotations

import base64
import hashlib
import logging
from dataclasses import dataclass, field
from datetime import UTC, datetime
from typing import Any

import httpx
from cryptography.fernet import Fernet, InvalidToken
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.core.errors import ApiError
from app.models.entities import ModelSetting, ModelSettingsAudit, User
from app.services.providers import normalize_provider_name

logger = logging.getLogger(__name__)

SETTINGS_ROW_ID = 1
PROVIDER_CHOICES = ("", "mock", "deterministic", "openai")
PROVIDER_WRITE_CHOICES = ("mock", "deterministic", "openai")
_PING_MAX_TOKENS = 1
_PING_MESSAGE = "ping"
_FERNET_SALT = "goalroute/model-settings/v1"
# A connectivity probe must not hang the settings page; the planner timeout
# still governs generation, this only bounds the explicit "test" action.
_TEST_TIMEOUT_CEILING = 20


@dataclass(frozen=True)
class ModelConfig:
    """Effective configuration plus where each field came from."""

    provider: str
    base_url: str
    model_name: str
    api_key: str
    timeout_seconds: int
    api_key_state: str = "missing"
    sources: dict[str, str] = field(default_factory=dict)
    updated_at: datetime | None = None
    updated_by_user_id: int | None = None

    @property
    def api_key_configured(self) -> bool:
        return bool(self.api_key)

    @property
    def api_key_last4(self) -> str | None:
        if not self.api_key:
            return None
        return self.api_key[-4:]


def _fernet(settings: Settings) -> Fernet:
    raw = settings.model_settings_encryption_key or (
        f"{settings.database_url}|{settings.app_env}"
    )
    digest = hashlib.sha256(f"{_FERNET_SALT}|{raw}".encode("utf-8")).digest()
    return Fernet(base64.urlsafe_b64encode(digest))


def encrypt_api_key(settings: Settings, value: str) -> str:
    return _fernet(settings).encrypt(value.encode("utf-8")).decode("ascii")


def decrypt_api_key(settings: Settings, ciphertext: str | None) -> str:
    """Return plaintext, or empty when the ciphertext cannot be decrypted.

    Kept for callers that only need the value; `_decrypt_checked` is used when
    the caller must distinguish "absent" from "unreadable".
    """

    return _decrypt_checked(settings, ciphertext)[0]


def _decrypt_checked(settings: Settings, ciphertext: str | None) -> tuple[str, bool]:
    """Return `(plaintext, readable)`; a rotated passphrase yields `("", False)`.

    The unreadable case is surfaced to the page as `apiKeyState=undecryptable`
    instead of being silently downgraded to "no key".
    """

    if not ciphertext:
        return "", True
    try:
        return _fernet(settings).decrypt(ciphertext.encode("ascii")).decode("utf-8"), True
    except (InvalidToken, ValueError):
        logger.warning(
            "model settings api key could not be decrypted; "
            "the stored key must be re-entered"
        )
        return "", False


def _pick(db_value: str | None, env_value: str, default: str = "") -> tuple[str, str]:
    if db_value is not None and db_value.strip():
        return db_value.strip(), "database"
    if env_value.strip():
        return env_value.strip(), "environment"
    return default, "default"


def load_row(session: Session) -> ModelSetting | None:
    return session.get(ModelSetting, SETTINGS_ROW_ID)


def resolve_model_config(settings: Settings, session: Session | None) -> ModelConfig:
    """Merge the database row over the environment for the current request."""

    row = load_row(session) if session is not None else None
    provider, provider_source = _pick(
        row.provider if row else None, settings.model_provider, "mock"
    )
    provider = normalize_provider_name(provider)
    base_url, base_url_source = _pick(row.base_url if row else None, settings.model_base_url)
    model_name, model_name_source = _pick(
        row.model_name if row else None, settings.model_name
    )
    db_key, db_key_readable = _decrypt_checked(
        settings, row.api_key_ciphertext if row else None
    )
    if row is not None and row.api_key_ciphertext and not db_key_readable:
        # The database is authoritative: an unreadable key is reported as
        # broken rather than silently replaced by the `.env` key, so the page
        # can ask the operator to re-enter it.
        api_key, api_key_source, api_key_state = "", "database", "undecryptable"
    elif db_key:
        api_key, api_key_source, api_key_state = db_key, "database", "database"
    elif settings.model_api_key.strip():
        api_key, api_key_source, api_key_state = (
            settings.model_api_key.strip(),
            "environment",
            "environment",
        )
    else:
        api_key, api_key_source, api_key_state = "", "default", "missing"

    if row is not None and row.timeout_seconds is not None:
        timeout_seconds, timeout_source = row.timeout_seconds, "database"
    else:
        timeout_seconds, timeout_source = settings.model_timeout_seconds, "environment"

    return ModelConfig(
        provider=provider,
        base_url=base_url.rstrip("/"),
        model_name=model_name,
        api_key=api_key,
        timeout_seconds=timeout_seconds,
        api_key_state=api_key_state,
        sources={
            "provider": provider_source,
            "baseUrl": base_url_source,
            "modelName": model_name_source,
            "apiKey": api_key_source,
            "timeoutSeconds": timeout_source,
        },
        updated_at=row.updated_at if row else None,
        updated_by_user_id=row.updated_by_user_id if row else None,
    )


def apply_config(settings: Settings, config: ModelConfig) -> Settings:
    """Copy the process settings with the resolved values applied."""

    return settings.model_copy(
        update={
            "model_provider": config.provider,
            "model_base_url": config.base_url,
            "model_name": config.model_name,
            "model_api_key": config.api_key,
            "model_timeout_seconds": config.timeout_seconds,
        }
    )


def runtime_settings(settings: Settings, session: Session | None) -> Settings:
    """Settings a generation request should use right now (hot-reloaded)."""

    return apply_config(settings, resolve_model_config(settings, session))


def describe_model_settings(settings: Settings, session: Session | None) -> dict[str, Any]:
    """Read-only status for the settings page and diagnostics.

    Never returns the key. `effective` reuses `build_provider` so the page and
    the actual generation path agree on whether a fallback would happen.
    """

    # Imported lazily: providers imports nothing from this module, but keeping
    # the import local avoids a cycle if that ever changes.
    from app.services.providers import build_provider

    config = resolve_model_config(settings, session)
    effective = "deterministic"
    fallback = False
    fallback_reason: str | None = None
    try:
        effective = build_provider(apply_config(settings, config)).name
    except Exception as exc:  # ProviderError, but keep the status endpoint total
        fallback = True
        fallback_reason = str(exc)

    return {
        "provider": config.provider,
        "baseUrl": config.base_url,
        "modelName": config.model_name,
        "timeoutSeconds": config.timeout_seconds,
        "apiKeyConfigured": config.api_key_configured,
        "apiKeyState": config.api_key_state,
        "apiKeyLast4": config.api_key_last4,
        "apiKeySource": config.sources.get("apiKey", "default"),
        "sources": config.sources,
        "effective": effective,
        "fallback": fallback,
        "fallbackReason": fallback_reason,
        "networkEgress": effective == "openai",
        "envDefaults": {
            "provider": (settings.model_provider or "mock").strip().lower(),
            "baseUrl": settings.model_base_url,
            "modelName": settings.model_name,
            "timeoutSeconds": settings.model_timeout_seconds,
            "apiKeyConfigured": bool(settings.model_api_key),
        },
        "updatedAt": config.updated_at.isoformat() if config.updated_at else None,
        "updatedByUserId": config.updated_by_user_id,
    }


def admin_emails(settings: Settings) -> frozenset[str]:
    return frozenset(
        item.strip().lower()
        for item in settings.model_settings_admin_emails.split(",")
        if item.strip()
    )


def ensure_can_write(settings: Settings, user: User) -> None:
    """Guard the global config write.

    GoalRoute has no role column, and adding an RBAC surface for one page was
    out of scope. Instead an optional allowlist narrows writes to named
    operators; when it is empty the app keeps its single-tenant behaviour and
    any authenticated user may write. Reads stay available to every user so
    the page can always explain the current effective provider.
    """

    allowed = admin_emails(settings)
    if allowed and (user.email or "").strip().lower() not in allowed:
        raise ApiError(
            403,
            "FORBIDDEN",
            "Only the configured administrators may change model settings.",
        )


def _validate_openai(config: ModelConfig) -> None:
    missing = [
        name
        for name, value in (
            ("baseUrl", config.base_url),
            ("modelName", config.model_name),
            ("apiKey", config.api_key),
        )
        if not value
    ]
    if missing:
        raise ApiError(
            400,
            "INVALID_MODEL_SETTINGS",
            "The openai provider requires a base URL, a model name and an API key.",
            details={"missingFields": missing},
        )


def save_model_config(
    session: Session,
    settings: Settings,
    user: User,
    *,
    provider: str,
    base_url: str,
    model_name: str,
    timeout_seconds: int,
    api_key: str | None,
    clear_api_key: bool,
    request_id: str | None = None,
) -> ModelConfig:
    """Upsert the single row, append an audit row, and return the new config.

    `api_key=None` keeps the stored key; an empty string (or `clear_api_key`)
    removes the database key so the `.env` value, if any, applies again.
    The audit trail records stored values (not effective ones) so removing an
    override is visible even when the effective value stays the same.
    """

    normalized_provider = normalize_provider_name(provider) if provider.strip() else ""
    if normalized_provider not in PROVIDER_CHOICES:
        raise ApiError(
            400,
            "INVALID_MODEL_SETTINGS",
            f"provider must be one of {', '.join(repr(item) for item in PROVIDER_WRITE_CHOICES)}.",
        )

    previous = load_row(session)
    # Snapshot before mutating: `row` aliases `previous` once it exists.
    previous_values = {
        "provider": previous.provider if previous else "",
        "baseUrl": previous.base_url if previous else "",
        "modelName": previous.model_name if previous else "",
        "timeoutSeconds": previous.timeout_seconds if previous else None,
    }
    row = previous or ModelSetting(id=SETTINGS_ROW_ID)
    previous_ciphertext = row.api_key_ciphertext
    row.provider = normalized_provider
    row.base_url = base_url.strip().rstrip("/")
    row.model_name = model_name.strip()
    row.timeout_seconds = timeout_seconds

    if clear_api_key or api_key == "":
        row.api_key_ciphertext = None
        row.api_key_last4 = None
    elif api_key is not None:
        row.api_key_ciphertext = encrypt_api_key(settings, api_key)
        row.api_key_last4 = api_key[-4:]
    elif previous_ciphertext:
        # Keeping the stored key also keeps its old last-four hint.
        row.api_key_last4 = row.api_key_last4 or decrypt_api_key(settings, previous_ciphertext)[-4:]

    row.updated_at = datetime.now(UTC)
    row.updated_by_user_id = user.id
    session.add(row)
    session.flush()

    config = resolve_model_config(settings, session)
    if config.provider == "openai":
        _validate_openai(config)

    changes = _describe_changes(
        previous_values, row, api_key, clear_api_key, previous_ciphertext
    )
    if changes:
        session.add(
            ModelSettingsAudit(
                user_id=user.id,
                actor_email=(user.email or "").strip().lower(),
                changes=changes,
                request_id=request_id,
            )
        )
        logger.info(
            "model settings updated",
            extra={
                "userId": user.id,
                "fields": [entry["field"] for entry in changes],
            },
        )
    session.commit()
    return config


def _describe_changes(
    previous: dict[str, Any],
    row: ModelSetting,
    api_key: str | None,
    clear_api_key: bool,
    previous_ciphertext: str | None,
) -> list[dict[str, Any]]:
    """Diff stored values; the key is reduced to set/cleared."""

    changes: list[dict[str, Any]] = []

    def record(field: str, before: Any, after: Any) -> None:
        if before != after:
            changes.append({"field": field, "before": before, "after": after})

    record("provider", previous["provider"], row.provider)
    record("baseUrl", previous["baseUrl"], row.base_url)
    record("modelName", previous["modelName"], row.model_name)
    record("timeoutSeconds", previous["timeoutSeconds"], row.timeout_seconds)

    if clear_api_key or api_key == "":
        if previous_ciphertext:
            changes.append({"field": "apiKey", "action": "cleared"})
    elif api_key is not None:
        changes.append({"field": "apiKey", "action": "set"})
    return changes


def test_connection(config: ModelConfig, *, timeout_seconds: int | None = None) -> dict[str, Any]:
    """Send one minimal chat request to prove URL + key + model work.

    Returns a machine-readable `reasonCode` so the page can show a readable
    hint without ever echoing the key or the provider's raw body.
    """

    if config.provider != "openai":
        return {
            "ok": False,
            "reasonCode": "NOT_APPLICABLE",
            "message": "当前是本地确定性 planner，不需要网络连接。",
            "latencyMs": 0,
        }
    missing = [
        name
        for name, value in (
            ("baseUrl", config.base_url),
            ("modelName", config.model_name),
            ("apiKey", config.api_key),
        )
        if not value
    ]
    if missing:
        return {
            "ok": False,
            "reasonCode": "NOT_CONFIGURED",
            "message": "Base URL、模型名与密钥都需要填写后才能测试连接。",
            "missingFields": missing,
            "latencyMs": 0,
        }

    timeout = min(_TEST_TIMEOUT_CEILING, timeout_seconds or config.timeout_seconds)
    endpoint = config.base_url.rstrip("/") + "/chat/completions"
    body = {
        "model": config.model_name,
        "messages": [{"role": "user", "content": _PING_MESSAGE}],
        "max_tokens": _PING_MAX_TOKENS,
        "temperature": 0,
    }
    headers = {
        "Authorization": f"Bearer {config.api_key}",
        "Content-Type": "application/json",
    }

    started = datetime.now(UTC)
    try:
        with httpx.Client(timeout=timeout) as client:
            response = client.post(endpoint, headers=headers, json=body)
    except httpx.TimeoutException:
        return _probe_result(False, "TIMEOUT", f"连接超时（{timeout} 秒内无响应），请检查 Base URL 与网络。", started)
    except httpx.HTTPError:
        return _probe_result(False, "NETWORK_ERROR", "无法连接到该地址，请检查 Base URL、DNS 与出网代理。", started)

    latency = _elapsed_ms(started)
    if response.status_code < 400:
        return {
            "ok": True,
            "reasonCode": "OK",
            "message": "连接成功，配置可用。",
            "httpStatus": response.status_code,
            "latencyMs": latency,
        }

    if response.status_code in (401, 403):
        return _probe_result(
            False, "AUTH_FAILED", "认证失败（401/403），请检查 API Key 是否有效。", started, response.status_code
        )
    if response.status_code == 404:
        lowered = response.text.lower()
        if "model" in lowered:
            return _probe_result(
                False,
                "MODEL_NOT_FOUND",
                "模型不存在（404），请检查模型名是否与供应商文档一致。",
                started,
                response.status_code,
            )
        return _probe_result(
            False,
            "ENDPOINT_NOT_FOUND",
            "接口不存在（404），Base URL 通常应以 /v1 结尾且不含 /chat/completions。",
            started,
            response.status_code,
        )
    if response.status_code == 429:
        return _probe_result(
            False, "RATE_LIMITED", "请求被限流（429），请稍后重试或检查配额。", started, response.status_code
        )
    return _probe_result(
        False,
        "HTTP_ERROR",
        f"供应商返回 HTTP {response.status_code}，请检查端点与模型配置。",
        started,
        response.status_code,
    )


def _elapsed_ms(started: datetime) -> int:
    return max(0, int((datetime.now(UTC) - started).total_seconds() * 1000))


def _probe_result(
    ok: bool,
    reason_code: str,
    message: str,
    started: datetime,
    http_status: int | None = None,
) -> dict[str, Any]:
    return {
        "ok": ok,
        "reasonCode": reason_code,
        "message": message,
        "httpStatus": http_status,
        "latencyMs": _elapsed_ms(started),
    }
