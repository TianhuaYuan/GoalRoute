"""Native MCP JSON-RPC 2.0, A2A Agent Discovery Card & Heartbeat-to-WeChat routes (Contract §6.3).

Exports two routers mounted in ``app.api.router``:
- ``root_router`` (mounted at application root, NO ``/api/v1`` prefix):
  - ``GET /.well-known/agent.json`` — public read-only A2A discovery card (zero PII/secrets)
  - ``POST /mcp`` — fail-closed JSON-RPC 2.0 MCP Server endpoint
- ``v1_router`` (mounted under ``/api/v1``):
  - ``GET /api/v1/integrations/mcp/manifest`` — authenticated MCP manifest & client snippets
  - ``POST /api/v1/channels/heartbeat/dispatch`` — proactive patrol + cognitive brief -> WeChat
"""

from __future__ import annotations

import functools
import json
import os
from datetime import UTC, datetime
from typing import Any, Literal

import anyio
from fastapi import APIRouter, Body, Depends, Header, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict, Field, field_validator
from sqlalchemy import func, select

from app.api.deps import require_user, require_user_with_csrf
from app.core.db import session_scope
from app.core.errors import ApiError
from app.core.security import SESSION_COOKIE_NAME, token_hash, tokens_match
from app.models.entities import AuthSession, User
from app.services.channels.adapters.wechat_simulator import (
    HeartbeatDispatchOutcome,
    dispatch_heartbeat_to_wechat,
)
from app.services.integrations.mcp_server import (
    JSONRPC_PARSE_ERROR,
    build_a2a_agent_card,
    build_mcp_manifest,
    dispatch_mcp_jsonrpc,
    jsonrpc_error,
)

root_router = APIRouter(tags=["mcp-a2a"])
v1_router = APIRouter(tags=["mcp-a2a"])

MCP_TOKEN_HEADER = "X-MCP-Token"
AUTHORIZATION_HEADER = "Authorization"
MCP_USER_EMAIL_HEADER = "X-MCP-User-Email"

_MCP_TOKEN_ENV_VARS: tuple[str, ...] = ("GOALROUTE_MCP_TOKEN", "MCP_ACCESS_TOKEN")
_MCP_USER_EMAIL_ENV_VARS: tuple[str, ...] = ("GOALROUTE_MCP_USER_EMAIL", "MCP_USER_EMAIL")


# ---------------------------------------------------------------------------
# Strict camelCase Response & Request Schemas
# ---------------------------------------------------------------------------


class A2AAuthenticationOut(BaseModel):
    model_config = ConfigDict(extra="forbid")

    schemes: list[str]
    failClosed: bool


class A2ASkillOut(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: str
    name: str
    description: str
    mode: str
    mcpTool: str
    tags: list[str]
    examples: list[str]


class A2AAgentCardOut(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str
    version: str
    protocol: str
    description: str
    url: str
    mcpEndpoint: str
    authentication: A2AAuthenticationOut
    capabilities: list[str]
    skills: list[A2ASkillOut]


class McpAuthModeOut(BaseModel):
    model_config = ConfigDict(extra="forbid")

    mode: str
    header: str
    description: str


class McpToolAnnotationsOut(BaseModel):
    model_config = ConfigDict(extra="forbid")

    readOnlyHint: bool
    destructiveHint: bool
    idempotentHint: bool
    openWorldHint: bool


class McpManifestToolOut(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str
    title: str
    description: str
    safetyTier: Literal["L0", "L1"]
    readOnly: bool
    mutatesDirectly: bool
    inputSchema: dict[str, Any]
    annotations: McpToolAnnotationsOut


class McpClientSnippetsOut(BaseModel):
    model_config = ConfigDict(extra="forbid")

    cursor: str
    claudeDesktop: str
    openclaw: str


class McpManifestOut(BaseModel):
    model_config = ConfigDict(extra="forbid")

    protocol: Literal["mcp"]
    protocolVersion: str
    serverName: str
    serverVersion: str
    transport: str
    endpoint: str
    endpointUrl: str
    a2aCardUrl: str
    status: str
    authModes: list[McpAuthModeOut]
    toolCount: int
    tools: list[McpManifestToolOut]
    clientSnippets: McpClientSnippetsOut


class HeartbeatDispatchRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    goalId: str | None = Field(default=None, max_length=64)
    forceTick: bool = Field(default=True)

    @field_validator("goalId")
    @classmethod
    def _normalize_goal_id(cls, value: str | None) -> str | None:
        if value is None:
            return None
        stripped = value.strip()
        return stripped or None


# ---------------------------------------------------------------------------
# Fail-Closed MCP Authentication
# ---------------------------------------------------------------------------


def _mcp_auth_error(message: str = "Valid MCP credentials are required.") -> ApiError:
    return ApiError(401, "MCP_AUTH_REQUIRED", message)


def _configured_mcp_tokens() -> list[str]:
    tokens: list[str] = []
    for env_name in _MCP_TOKEN_ENV_VARS:
        val = os.environ.get(env_name, "").strip()
        if val:
            tokens.append(val)
    return tokens


def _resolve_mcp_email(header_email: str | None) -> str:
    if header_email and header_email.strip():
        return header_email.strip()
    for env_name in _MCP_USER_EMAIL_ENV_VARS:
        val = os.environ.get(env_name, "").strip()
        if val:
            return val
    return ""


def _extract_explicit_mcp_token(
    x_mcp_token: str | None,
    authorization: str | None,
) -> tuple[bool, str | None]:
    """Return ``(header_supplied, token)``; fail-closed on malformed or conflicting headers."""
    has_mcp = x_mcp_token is not None
    has_auth = authorization is not None
    if not has_mcp and not has_auth:
        return False, None

    mcp_val: str | None = None
    if has_mcp:
        assert x_mcp_token is not None
        mcp_val = x_mcp_token.strip()
        if not mcp_val:
            raise _mcp_auth_error()

    bearer_val: str | None = None
    if has_auth:
        assert authorization is not None
        scheme, sep, rest = authorization.strip().partition(" ")
        if not sep or scheme.lower() != "bearer" or not rest.strip():
            raise _mcp_auth_error()
        bearer_val = rest.strip()

    if mcp_val is not None and bearer_val is not None:
        if not tokens_match(mcp_val, bearer_val):
            raise _mcp_auth_error("Conflicting MCP credential headers.")
        return True, mcp_val

    return True, mcp_val or bearer_val


def _authenticate_mcp_user(
    request: Request,
    *,
    x_mcp_token: str | None,
    authorization: str | None,
    x_mcp_user_email: str | None,
) -> User:
    """Fail-closed authentication for ``POST /mcp``.

    1. Explicit ``X-MCP-Token`` or ``Authorization: Bearer <token>``:
       (a) active ``AuthSession`` matching ``token_hash(token)`` in PostgreSQL, OR
       (b) env-configured ``GOALROUTE_MCP_TOKEN`` / ``MCP_ACCESS_TOKEN`` paired with
           ``X-MCP-User-Email`` / ``GOALROUTE_MCP_USER_EMAIL`` (constant-time compare).
       Invalid/expired token always fails closed with HTTP ``401 MCP_AUTH_REQUIRED``.
    2. Otherwise fall back to authenticated session cookie + CSRF (``require_user_with_csrf``).
    3. Missing credentials always fail closed with HTTP ``401 MCP_AUTH_REQUIRED``.
    """
    has_token_header, token = _extract_explicit_mcp_token(x_mcp_token, authorization)
    if has_token_header:
        assert token is not None
        now = datetime.now(UTC)
        with session_scope(request.app.state.session_factory) as session:
            row = session.execute(
                select(AuthSession).where(
                    AuthSession.token_hash == token_hash(token),
                    AuthSession.revoked_at.is_(None),
                    AuthSession.expires_at > now,
                )
            ).scalar_one_or_none()
            if row is not None:
                user = session.get(User, row.user_id)
                if user is not None:
                    request.state.user_id = user.id
                    return user

        env_tokens = _configured_mcp_tokens()
        if any(tokens_match(token, candidate) for candidate in env_tokens):
            email = _resolve_mcp_email(x_mcp_user_email)
            if not email:
                raise _mcp_auth_error()
            with session_scope(request.app.state.session_factory) as session:
                user = session.execute(
                    select(User).where(func.lower(User.email) == email.lower())
                ).scalar_one_or_none()
                if user is not None:
                    request.state.user_id = user.id
                    return user
        raise _mcp_auth_error()

    if request.cookies.get(SESSION_COOKIE_NAME):
        return require_user_with_csrf(request)

    raise _mcp_auth_error("Authentication is required for MCP endpoint.")


# ---------------------------------------------------------------------------
# Root Routes: /.well-known/agent.json & /mcp
# ---------------------------------------------------------------------------


@root_router.get(
    "/.well-known/agent.json",
    response_model=A2AAgentCardOut,
    operation_id="getA2AAgentCard",
    summary="公开只读 A2A Agent 发现名片（零用户 PII / 零密钥）",
)
def get_a2a_agent_card(request: Request) -> A2AAgentCardOut:
    card = build_a2a_agent_card(str(request.base_url).rstrip("/"))
    return A2AAgentCardOut.model_validate(card)


@root_router.post(
    "/mcp",
    operation_id="handleMcpJsonRpc",
    summary="GoalRoute 原生 MCP JSON-RPC 2.0 端点（默认拒绝鉴权 + 先审后写红线）",
)
async def handle_mcp_jsonrpc(
    request: Request,
    x_mcp_token: str | None = Header(default=None, alias=MCP_TOKEN_HEADER),
    authorization: str | None = Header(default=None, alias=AUTHORIZATION_HEADER),
    x_mcp_user_email: str | None = Header(default=None, alias=MCP_USER_EMAIL_HEADER),
) -> JSONResponse:
    user = _authenticate_mcp_user(
        request,
        x_mcp_token=x_mcp_token,
        authorization=authorization,
        x_mcp_user_email=x_mcp_user_email,
    )

    raw_body = await request.body()
    try:
        payload = json.loads(raw_body.decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError):
        return JSONResponse(
            status_code=200,
            content=jsonrpc_error(
                None,
                JSONRPC_PARSE_ERROR,
                "Parse error: request body is not valid JSON.",
            ),
        )

    runner = functools.partial(
        dispatch_mcp_jsonrpc,
        payload,
        session_factory=request.app.state.session_factory,
        user=user,
        executor_owner=getattr(request.app.state, "executor_owner", None),
    )
    response_payload = await anyio.to_thread.run_sync(runner)
    return JSONResponse(status_code=200, content=response_payload)


# ---------------------------------------------------------------------------
# /api/v1 Routes: MCP Manifest & Heartbeat -> WeChat Dispatch
# ---------------------------------------------------------------------------


@v1_router.get(
    "/integrations/mcp/manifest",
    response_model=McpManifestOut,
    operation_id="getMcpManifest",
    summary="查询已注册 MCP 工具清单、协议状态及 Cursor/Claude Desktop/OpenClaw 配置片段",
)
def get_mcp_manifest(
    request: Request,
    _user: User = Depends(require_user),
) -> McpManifestOut:
    manifest = build_mcp_manifest(str(request.base_url).rstrip("/"))
    return McpManifestOut.model_validate(manifest)


@v1_router.post(
    "/channels/heartbeat/dispatch",
    response_model=HeartbeatDispatchOutcome,
    operation_id="dispatchHeartbeatToWechat",
    summary="执行真实主动巡检与认知画像分析，并推送简报至个人微信模拟器消息流",
)
def dispatch_heartbeat_route(
    request: Request,
    payload: HeartbeatDispatchRequest = Body(default_factory=HeartbeatDispatchRequest),
    user: User = Depends(require_user_with_csrf),
) -> HeartbeatDispatchOutcome:
    with session_scope(request.app.state.session_factory) as session:
        outcome = dispatch_heartbeat_to_wechat(
            session,
            user,
            force_tick=payload.forceTick,
            goal_public_id=payload.goalId,
        )
        session.commit()
    return outcome


__all__ = [
    "A2AAgentCardOut",
    "HeartbeatDispatchRequest",
    "McpManifestOut",
    "root_router",
    "v1_router",
]
