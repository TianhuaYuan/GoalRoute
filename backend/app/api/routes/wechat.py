"""Personal WeChat Personal Agent channel routes (Contract §5.2).

Endpoints (mounted under ``/api/v1``):
- ``GET  /channels/wechat/status``
- ``POST /channels/wechat/bind-code``
- ``POST /channels/wechat/simulate``
"""

from __future__ import annotations

from datetime import UTC, datetime
from typing import Literal

from fastapi import APIRouter, Depends, Request
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import select

from app.api.deps import require_user, require_user_with_csrf
from app.core.db import session_scope
from app.models.channels_telemetry import WechatBinding
from app.models.entities import User
from app.services.channels.adapters.wechat_ilink import (
    WeChatILinkAdapter,
    WechatMode,
    WechatStatus,
    encrypt_bot_token,
)
from app.services.channels.adapters.wechat_simulator import (
    WechatIntent,
    get_wechat_status_snapshot,
    simulate_wechat_message,
)

router = APIRouter(prefix="/channels/wechat", tags=["wechat"])


class WechatRecentMessageOut(BaseModel):
    id: str
    direction: Literal["in", "out"]
    text: str
    proposalId: str | None = None
    createdAt: str


class WechatStatusOut(BaseModel):
    mode: WechatMode
    status: WechatStatus
    displayName: str | None = None
    qrUrl: str | None = None
    lastActiveAt: datetime | None = None
    recentMessages: list[WechatRecentMessageOut] = Field(default_factory=list)


class WechatBindCodeRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    mode: WechatMode = "SIMULATOR"


class WechatBindCodeOut(BaseModel):
    status: Literal["WAITING_SCAN", "BOUND"]
    mode: WechatMode
    qrPayload: str | None = None
    expiresInSec: int
    note: str


class WechatSimulateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    text: str = Field(min_length=1, max_length=2000)
    goalId: str | None = Field(default=None, max_length=64)


class WechatActionCardOut(BaseModel):
    title: str
    summary: str
    confirmPhrase: str


class WechatConfirmTelemetryOut(BaseModel):
    model_config = ConfigDict(extra="forbid")

    idempotencyMs: int = Field(ge=0)
    lockAndCasMs: int = Field(ge=0)
    auditMs: int = Field(ge=0)
    readbackMs: int = Field(ge=0)
    versionBefore: str | None = None
    versionAfter: str | None = None
    replayed: bool = False


class WechatSimulateOut(BaseModel):
    replyText: str
    intent: WechatIntent
    proposalId: str | None = None
    actionCard: WechatActionCardOut | None = None
    confirmed: bool
    sourceVersion: str | None = None
    confirmTelemetry: WechatConfirmTelemetryOut | None = None


@router.get(
    "/status",
    response_model=WechatStatusOut,
    summary="查询个人微信通道状态（支持 iLink 零公网 IP 长轮询与本地模拟器无缝切换）",
)
def get_wechat_status(
    request: Request,
    user: User = Depends(require_user),
) -> WechatStatusOut:
    data = get_wechat_status_snapshot(
        session_factory=request.app.state.session_factory,
        user=user,
    )
    return WechatStatusOut.model_validate(data)


@router.post(
    "/bind-code",
    response_model=WechatBindCodeOut,
    summary="申请微信 iLink 零公网 IP 出向长轮询扫码绑定码，无凭证时自动切换本地高保真模拟器",
)
def create_wechat_bind_code(
    payload: WechatBindCodeRequest,
    request: Request,
    user: User = Depends(require_user_with_csrf),
) -> WechatBindCodeOut:
    adapter = WeChatILinkAdapter()
    result = adapter.request_bind_code(
        user_public_id=user.public_id,
        requested_mode=payload.mode,
    )
    now = datetime.now(UTC)
    encrypted_token = (
        encrypt_bot_token(request.app.state.settings, adapter.ilink_config.bot_token)
        if result.mode == "ILINK" and adapter.ilink_config.bot_token
        else None
    )

    with session_scope(request.app.state.session_factory) as session:
        binding = session.execute(
            select(WechatBinding).where(WechatBinding.user_id == user.id)
        ).scalar_one_or_none()
        if binding is None:
            binding = WechatBinding(
                user_id=user.id,
                mode=result.mode,
                status=result.status,
                bot_token_enc=encrypted_token,
                ilink_base_url=(
                    adapter.ilink_config.normalized_base_url()
                    if result.mode == "ILINK"
                    else None
                ),
                display_name=result.display_name,
                qr_payload=result.qr_payload,
                recent_messages=[],
                last_active_at=now,
            )
            session.add(binding)
        else:
            binding.mode = result.mode
            binding.status = result.status
            binding.display_name = result.display_name
            binding.qr_payload = result.qr_payload
            binding.last_active_at = now
            if result.mode == "ILINK":
                binding.bot_token_enc = encrypted_token
                binding.ilink_base_url = adapter.ilink_config.normalized_base_url()
            binding.updated_at = now
        session.commit()

    response_status: Literal["WAITING_SCAN", "BOUND"] = (
        "WAITING_SCAN" if result.status == "WAITING_SCAN" else "BOUND"
    )
    return WechatBindCodeOut(
        status=response_status,
        mode=result.mode,
        qrPayload=result.qr_payload,
        expiresInSec=result.expires_in_sec,
        note=result.note,
    )


@router.post(
    "/simulate",
    response_model=WechatSimulateOut,
    summary="发送个人微信指令并走真实 Proposal 先审后写 + Confirm Apply 原子落库闭环",
)
def simulate_wechat(
    payload: WechatSimulateRequest,
    request: Request,
    user: User = Depends(require_user_with_csrf),
) -> WechatSimulateOut:
    outcome = simulate_wechat_message(
        session_factory=request.app.state.session_factory,
        settings=request.app.state.settings,
        executor_owner=request.app.state.executor_owner,
        user=user,
        text=payload.text,
        goal_public_id=payload.goalId,
    )
    return WechatSimulateOut(
        replyText=outcome.replyText,
        intent=outcome.intent,
        proposalId=outcome.proposalId,
        actionCard=(
            WechatActionCardOut.model_validate(outcome.actionCard.model_dump())
            if outcome.actionCard is not None
            else None
        ),
        confirmed=outcome.confirmed,
        sourceVersion=outcome.sourceVersion,
        confirmTelemetry=(
            WechatConfirmTelemetryOut.model_validate(outcome.confirmTelemetry)
            if outcome.confirmTelemetry is not None
            else None
        ),
    )
