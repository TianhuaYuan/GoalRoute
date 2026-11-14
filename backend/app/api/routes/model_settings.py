"""Runtime model settings: read, hot-save and probe the planner provider.

The save applies to the next generation request in every worker because
resolution reads the database row per request (no process cache, no restart).
The API key is write-only: responses carry `apiKeyConfigured` and the last
four characters, never the plaintext.
"""

from __future__ import annotations

from dataclasses import replace

from fastapi import APIRouter, Depends, Request

from app.api.deps import require_user, require_user_with_csrf
from app.core.db import session_scope
from app.models.entities import User
from app.schemas.model_settings import (
    ConnectionTestOut,
    ConnectionTestRequest,
    ModelSettingsOut,
    ModelSettingsUpdate,
)
from app.services.model_settings import (
    ModelConfig,
    describe_model_settings,
    ensure_can_write,
    resolve_model_config,
    save_model_config,
    test_connection,
)

router = APIRouter(tags=["model-settings"])


@router.get(
    "/model-settings",
    response_model=ModelSettingsOut,
    operation_id="getModelSettings",
)
def get_model_settings(
    request: Request, _user: User = Depends(require_user)
) -> ModelSettingsOut:
    with session_scope(request.app.state.session_factory) as session:
        return ModelSettingsOut(
            **describe_model_settings(request.app.state.settings, session)
        )


@router.put(
    "/model-settings",
    response_model=ModelSettingsOut,
    operation_id="updateModelSettings",
)
def update_model_settings(
    payload: ModelSettingsUpdate,
    request: Request,
    user: User = Depends(require_user_with_csrf),
) -> ModelSettingsOut:
    settings = request.app.state.settings
    ensure_can_write(settings, user)
    with session_scope(request.app.state.session_factory) as session:
        save_model_config(
            session,
            settings,
            user,
            provider=payload.provider,
            base_url=payload.baseUrl,
            model_name=payload.modelName,
            timeout_seconds=payload.timeoutSeconds,
            api_key=payload.apiKey,
            clear_api_key=payload.clearApiKey,
            request_id=getattr(request.state, "request_id", None),
        )
        return ModelSettingsOut(**describe_model_settings(settings, session))


@router.post(
    "/model-settings/test-connection",
    response_model=ConnectionTestOut,
    operation_id="testModelConnection",
)
def test_model_connection(
    payload: ConnectionTestRequest,
    request: Request,
    _user: User = Depends(require_user_with_csrf),
) -> ConnectionTestOut:
    with session_scope(request.app.state.session_factory) as session:
        config = _draft_config(request, session, payload)
    return ConnectionTestOut(**test_connection(config, timeout_seconds=payload.timeoutSeconds))


def _draft_config(request: Request, session, payload: ConnectionTestRequest) -> ModelConfig:
    """Overlay the unsaved form values onto the stored configuration.

    Blank strings mean "not edited", so a user can probe a saved key without
    retyping it. An explicit key wins only when it is non-empty.
    """

    base = resolve_model_config(request.app.state.settings, session)
    provider = (payload.provider or "").strip().lower()
    return replace(
        base,
        provider=provider or base.provider,
        base_url=(payload.baseUrl or base.base_url).strip().rstrip("/"),
        model_name=(payload.modelName or base.model_name).strip(),
        timeout_seconds=payload.timeoutSeconds or base.timeout_seconds,
        api_key=(payload.apiKey or base.api_key).strip(),
    )
