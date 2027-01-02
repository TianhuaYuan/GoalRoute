"""Open ecosystem routes: External MCP servers (§7.2), PATs & Mobile Quick-Capture (§7.3).

Mounted under ``/api/v1`` by ``app.api.router``:
- ``GET    /api/v1/integrations/mcp/servers``
- ``POST   /api/v1/integrations/mcp/servers`` (201)
- ``PATCH  /api/v1/integrations/mcp/servers/{serverId}``
- ``DELETE /api/v1/integrations/mcp/servers/{serverId}`` (204)
- ``POST   /api/v1/integrations/mcp/servers/{serverId}/discover``
- ``POST   /api/v1/integrations/mcp/servers/{serverId}/call``
- ``GET    /api/v1/integrations/tokens``
- ``POST   /api/v1/integrations/tokens`` (201)
- ``DELETE /api/v1/integrations/tokens/{tokenId}`` (204)
- ``POST   /api/v1/integrations/mobile/quick-capture`` (dual auth: Cookie+CSRF or PAT)
"""

from __future__ import annotations

from fastapi import APIRouter, Depends, Header, Request, Response

from app.api.deps import require_user, require_user_with_csrf
from app.core.db import session_scope
from app.models.entities import User
from app.services.integrations.open_mcp import (
    ExternalMcpCallOut,
    ExternalMcpCallRequest,
    ExternalMcpDiscoverOut,
    ExternalMcpServerCreateRequest,
    ExternalMcpServerListOut,
    ExternalMcpServerOut,
    ExternalMcpServerUpdateRequest,
    call_external_mcp_tool,
    create_external_mcp_server,
    delete_external_mcp_server,
    discover_external_mcp_server,
    list_external_mcp_servers,
    update_external_mcp_server,
)
from app.services.integrations.pat_tokens import (
    MobileQuickCaptureOut,
    MobileQuickCaptureRequest,
    PatTokenCreatedOut,
    PatTokenCreateRequest,
    PatTokenListOut,
    authenticate_mobile_capture_user,
    capture_mobile_quick_note,
    create_user_token,
    list_user_tokens,
    revoke_user_token,
)

router = APIRouter(prefix="/integrations", tags=["open-mcp"])

AUTHORIZATION_HEADER = "Authorization"
MCP_TOKEN_HEADER = "X-MCP-Token"


# ---------------------------------------------------------------------------
# §7.2 External MCP Server CRUD, Discovery & Proxy Call
# ---------------------------------------------------------------------------


@router.get(
    "/mcp/servers",
    response_model=ExternalMcpServerListOut,
    operation_id="listExternalMcpServers",
    summary="查看当前用户已连接的外部 MCP 服务列表",
)
def list_external_mcp_servers_route(
    request: Request,
    user: User = Depends(require_user),
) -> ExternalMcpServerListOut:
    with session_scope(request.app.state.session_factory) as session:
        items = list_external_mcp_servers(session, user)
    return ExternalMcpServerListOut(items=items)


@router.post(
    "/mcp/servers",
    status_code=201,
    response_model=ExternalMcpServerOut,
    operation_id="createExternalMcpServer",
    summary="添加新的外部 MCP 服务连接",
)
def create_external_mcp_server_route(
    payload: ExternalMcpServerCreateRequest,
    request: Request,
    user: User = Depends(require_user_with_csrf),
) -> ExternalMcpServerOut:
    resolve_host = getattr(request.app.state, "open_mcp_resolver", None)
    with session_scope(request.app.state.session_factory) as session:
        created = create_external_mcp_server(
            session,
            request.app.state.settings,
            user,
            payload,
            resolve_host=resolve_host,
        )
        session.commit()
    return created


@router.patch(
    "/mcp/servers/{serverId}",
    response_model=ExternalMcpServerOut,
    operation_id="updateExternalMcpServer",
    summary="更新外部 MCP 服务配置",
)
def update_external_mcp_server_route(
    serverId: str,
    payload: ExternalMcpServerUpdateRequest,
    request: Request,
    user: User = Depends(require_user_with_csrf),
) -> ExternalMcpServerOut:
    resolve_host = getattr(request.app.state, "open_mcp_resolver", None)
    with session_scope(request.app.state.session_factory) as session:
        updated = update_external_mcp_server(
            session,
            request.app.state.settings,
            user,
            serverId,
            payload,
            resolve_host=resolve_host,
        )
        session.commit()
    return updated


@router.delete(
    "/mcp/servers/{serverId}",
    status_code=204,
    operation_id="deleteExternalMcpServer",
    summary="删除外部 MCP 服务连接",
)
def delete_external_mcp_server_route(
    serverId: str,
    request: Request,
    user: User = Depends(require_user_with_csrf),
) -> Response:
    with session_scope(request.app.state.session_factory) as session:
        delete_external_mcp_server(session, user, serverId)
        session.commit()
    return Response(status_code=204)


@router.post(
    "/mcp/servers/{serverId}/discover",
    response_model=ExternalMcpDiscoverOut,
    operation_id="discoverExternalMcpServer",
    summary="探测外部 MCP 服务并拉取可用工具列表",
)
def discover_external_mcp_server_route(
    serverId: str,
    request: Request,
    user: User = Depends(require_user_with_csrf),
) -> ExternalMcpDiscoverOut:
    transport = getattr(request.app.state, "open_mcp_transport", None)
    client_factory = getattr(request.app.state, "open_mcp_client_factory", None)
    resolve_host = getattr(request.app.state, "open_mcp_resolver", None)
    with session_scope(request.app.state.session_factory) as session:
        outcome = discover_external_mcp_server(
            session,
            request.app.state.settings,
            user,
            serverId,
            transport=transport,
            client_factory=client_factory,
            resolve_host=resolve_host,
        )
        session.commit()
    return outcome


@router.post(
    "/mcp/servers/{serverId}/call",
    response_model=ExternalMcpCallOut,
    operation_id="callExternalMcpTool",
    summary="代理调用外部 MCP 服务提供的工具",
)
def call_external_mcp_tool_route(
    serverId: str,
    payload: ExternalMcpCallRequest,
    request: Request,
    user: User = Depends(require_user_with_csrf),
) -> ExternalMcpCallOut:
    transport = getattr(request.app.state, "open_mcp_transport", None)
    client_factory = getattr(request.app.state, "open_mcp_client_factory", None)
    resolve_host = getattr(request.app.state, "open_mcp_resolver", None)
    with session_scope(request.app.state.session_factory) as session:
        outcome = call_external_mcp_tool(
            session,
            request.app.state.settings,
            user,
            serverId,
            payload,
            transport=transport,
            client_factory=client_factory,
            resolve_host=resolve_host,
        )
        session.commit()
    return outcome


# ---------------------------------------------------------------------------
# §7.3 Personal Access Tokens (PAT) & Mobile Quick-Capture (Thin Delegation)
# ---------------------------------------------------------------------------


@router.get(
    "/tokens",
    response_model=PatTokenListOut,
    operation_id="listPersonalAccessTokens",
    summary="查看当前用户有效的个人访问令牌列表",
)
def list_pat_tokens_route(
    request: Request,
    user: User = Depends(require_user),
) -> PatTokenListOut:
    with session_scope(request.app.state.session_factory) as session:
        items = list_user_tokens(session, user)
    return PatTokenListOut(items=items)


@router.post(
    "/tokens",
    status_code=201,
    response_model=PatTokenCreatedOut,
    operation_id="createPersonalAccessToken",
    summary="创建新的个人访问令牌（仅创建时展示一次明文）",
)
def create_pat_token_route(
    payload: PatTokenCreateRequest,
    request: Request,
    user: User = Depends(require_user_with_csrf),
) -> PatTokenCreatedOut:
    with session_scope(request.app.state.session_factory) as session:
        created = create_user_token(
            session,
            user,
            name=payload.name,
            scope=payload.scope,
        )
        session.commit()
    return created


@router.delete(
    "/tokens/{tokenId}",
    status_code=204,
    operation_id="revokePersonalAccessToken",
    summary="吊销指定的个人访问令牌",
)
def revoke_pat_token_route(
    tokenId: str,
    request: Request,
    user: User = Depends(require_user_with_csrf),
) -> Response:
    with session_scope(request.app.state.session_factory) as session:
        revoke_user_token(session, user, tokenId)
        session.commit()
    return Response(status_code=204)


@router.post(
    "/mobile/quick-capture",
    response_model=MobileQuickCaptureOut,
    operation_id="mobileQuickCapture",
    summary="手机快捷指令与速记一键投喂至待确认收件箱",
)
def mobile_quick_capture_route(
    payload: MobileQuickCaptureRequest,
    request: Request,
    authorization: str | None = Header(default=None, alias=AUTHORIZATION_HEADER),
    x_mcp_token: str | None = Header(default=None, alias=MCP_TOKEN_HEADER),
) -> MobileQuickCaptureOut:
    user = authenticate_mobile_capture_user(
        request,
        authorization=authorization,
        x_mcp_token=x_mcp_token,
    )
    with session_scope(request.app.state.session_factory) as session:
        outcome = capture_mobile_quick_note(session, user, payload)
        session.commit()
    return outcome


__all__ = ["router"]
