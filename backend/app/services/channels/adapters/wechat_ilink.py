"""Personal WeChat iLink outbound HTTPS long-polling adapter (zero public IP).

Follows the Tencent iLink / ClawBot (`corespeed-io/wechatbot`, MIT) outbound
long-polling pattern so GoalRoute works behind NAT without any inbound public
webhook URL. All credentials come strictly from environment variables:

- ``WECHAT_ILINK_BASE_URL``
- ``WECHAT_ILINK_BOT_TOKEN``
- ``WECHAT_ILINK_TIMEOUT_SECONDS`` (optional, default 8.0)
- ``WECHAT_ILINK_POLL_TIMEOUT_SECONDS`` (optional, default 25.0)

When credentials are absent or the remote gateway is unavailable, every public
operation degrades gracefully to ``SIMULATOR`` mode without raising unhandled
errors.
"""

from __future__ import annotations

import logging
import os
from collections.abc import Mapping
from typing import Any, Literal

import httpx
from pydantic import BaseModel, Field

from app.core.config import Settings
from app.services.channels.base import BaseChannel
from app.services.channels.credentials import ChannelCredentials
from app.services.channels.types import InboundMessage, OutboundMessage
from app.services.model_settings import decrypt_api_key, encrypt_api_key

logger = logging.getLogger(__name__)

DEFAULT_SIMULATOR_DISPLAY_NAME = "演示微信 · 个人助手"
DEFAULT_QR_EXPIRES_SECONDS = 180
ILINK_MAX_TEXT_LEN = 2000
ILINK_WINDOW_EXPIRED_RET = -2

WechatMode = Literal["SIMULATOR", "ILINK"]
WechatStatus = Literal["UNBOUND", "WAITING_SCAN", "BOUND"]


class ILinkConfig(BaseModel):
    """Runtime configuration for WeChat iLink loaded strictly from env vars."""

    base_url: str = ""
    bot_token: str = Field(default="", repr=False)
    timeout_seconds: float = Field(default=8.0, ge=1.0, le=60.0)
    poll_timeout_seconds: float = Field(default=25.0, ge=1.0, le=60.0)

    @property
    def configured(self) -> bool:
        return bool(self.base_url and self.bot_token)

    def normalized_base_url(self) -> str:
        return self.base_url.rstrip("/")


class ILinkBindResult(BaseModel):
    """Outcome of requesting a QR bind code or activating simulator mode."""

    mode: WechatMode
    status: WechatStatus
    qr_payload: str | None = None
    expires_in_sec: int = DEFAULT_QR_EXPIRES_SECONDS
    note: str
    degraded: bool = False
    display_name: str = DEFAULT_SIMULATOR_DISPLAY_NAME
    peer_id: str | None = None


class ILinkPollResult(BaseModel):
    """Outcome of one outbound long-polling tick against iLink."""

    ok: bool
    messages: list[InboundMessage] = Field(default_factory=list)
    cursor: str | None = None
    window_expired: bool = False
    degraded: bool = False
    error: str | None = None


class ILinkSendResult(BaseModel):
    """Outcome of sending a text message through iLink."""

    ok: bool
    window_expired: bool = False
    degraded: bool = False
    note: str = ""


def _parse_float(raw: str | None, default: float, *, low: float, high: float) -> float:
    if not raw:
        return default
    try:
        value = float(raw.strip())
    except ValueError:
        return default
    return max(low, min(high, value))


def load_ilink_config(env: Mapping[str, str] | None = None) -> ILinkConfig:
    """Load iLink settings exclusively from environment variables."""

    source = os.environ if env is None else env
    raw_url = (source.get("WECHAT_ILINK_BASE_URL") or "").strip()
    if raw_url and not raw_url.startswith(("http://", "https://")):
        logger.warning("Ignoring WECHAT_ILINK_BASE_URL with unsupported scheme")
        raw_url = ""
    raw_token = (source.get("WECHAT_ILINK_BOT_TOKEN") or "").strip()
    return ILinkConfig(
        base_url=raw_url,
        bot_token=raw_token,
        timeout_seconds=_parse_float(
            source.get("WECHAT_ILINK_TIMEOUT_SECONDS"), 8.0, low=1.0, high=60.0
        ),
        poll_timeout_seconds=_parse_float(
            source.get("WECHAT_ILINK_POLL_TIMEOUT_SECONDS"), 25.0, low=1.0, high=60.0
        ),
    )


def encrypt_bot_token(settings: Settings, token: str) -> str | None:
    """Encrypt an iLink bot token for at-rest storage using app Fernet key."""

    cleaned = token.strip()
    if not cleaned:
        return None
    return encrypt_api_key(settings, cleaned)


def decrypt_bot_token(settings: Settings, ciphertext: str | None) -> str:
    """Decrypt a stored iLink bot token; returns empty string if unreadable."""

    if not ciphertext:
        return ""
    return decrypt_api_key(settings, ciphertext)


def _split_text(text: str, limit: int = ILINK_MAX_TEXT_LEN) -> list[str]:
    if not text:
        return [""]
    chunks: list[str] = []
    remaining = text
    while len(remaining) > limit:
        cut = remaining.rfind("\n", 0, limit)
        if cut <= 0:
            cut = limit
        chunks.append(remaining[:cut])
        remaining = remaining[cut:].lstrip("\n")
    if remaining:
        chunks.append(remaining)
    return chunks


class WeChatILinkAdapter(BaseChannel):
    """Outbound HTTPS long-polling adapter for personal WeChat iLink."""

    name: str = "wechat_ilink"
    display_name: str = "个人微信 iLink"

    def __init__(
        self,
        ilink_config: ILinkConfig | None = None,
        *,
        http_client: httpx.Client | None = None,
    ) -> None:
        self.ilink_config = ilink_config or load_ilink_config()
        creds = ChannelCredentials(
            channel=self.name,
            api_base_url=self.ilink_config.base_url,
            bot_token=self.ilink_config.bot_token,
            allow_from=("*",),
        )
        super().__init__(credentials=creds)
        self._http_client = http_client

    @property
    def is_configured(self) -> bool:
        return self.ilink_config.configured

    def _headers(self) -> dict[str, str]:
        return {
            "Authorization": f"Bearer {self.ilink_config.bot_token}",
            "Content-Type": "application/json",
            "Accept": "application/json",
        }

    def _post_json(
        self,
        path: str,
        payload: dict[str, Any],
        *,
        timeout: float | None = None,
    ) -> dict[str, Any]:
        url = f"{self.ilink_config.normalized_base_url()}/{path.lstrip('/')}"
        effective_timeout = timeout or self.ilink_config.timeout_seconds
        if self._http_client is not None:
            response = self._http_client.post(
                url,
                json=payload,
                headers=self._headers(),
                timeout=effective_timeout,
            )
            response.raise_for_status()
            data = response.json()
            return data if isinstance(data, dict) else {}

        with httpx.Client(timeout=effective_timeout) as client:
            response = client.post(url, json=payload, headers=self._headers())
            response.raise_for_status()
            data = response.json()
            return data if isinstance(data, dict) else {}

    def parse_inbound(self, raw: dict[str, Any]) -> InboundMessage | None:
        """Convert one iLink long-poll message dict into ``InboundMessage``."""

        if not isinstance(raw, dict):
            return None
        content = str(raw.get("text") or raw.get("content") or "").strip()
        sender_id = str(raw.get("from_user_id") or raw.get("peer_id") or "").strip()
        if not content or not sender_id:
            return None
        chat_id = str(raw.get("chat_id") or sender_id).strip()
        metadata: dict[str, Any] = {}
        if raw.get("context_token"):
            metadata["context_token"] = str(raw["context_token"])
        if raw.get("msg_id"):
            metadata["msg_id"] = str(raw["msg_id"])
        return InboundMessage(
            channel=self.name,
            sender_id=sender_id,
            chat_id=chat_id,
            content=content,
            metadata=metadata,
        )

    def render_outbound(self, msg: OutboundMessage) -> list[dict[str, Any]]:
        """Render ``OutboundMessage`` into one or more iLink send payloads."""

        context_token = str(msg.metadata.get("context_token") or "")
        payloads: list[dict[str, Any]] = []
        for chunk in _split_text(msg.content):
            body: dict[str, Any] = {
                "to_user_id": msg.chat_id,
                "msg_type": "text",
                "text": chunk,
            }
            if context_token:
                body["context_token"] = context_token
            payloads.append(body)
        return payloads

    def request_bind_code(
        self,
        *,
        user_public_id: str,
        requested_mode: WechatMode = "ILINK",
    ) -> ILinkBindResult:
        """Start QR-scan binding via iLink, or gracefully degrade to SIMULATOR."""

        simulator_qr = f"ilink://simulator/bind/{user_public_id}"
        if requested_mode == "SIMULATOR":
            return ILinkBindResult(
                mode="SIMULATOR",
                status="BOUND",
                qr_payload=simulator_qr,
                expires_in_sec=DEFAULT_QR_EXPIRES_SECONDS,
                note=(
                    "已切换为本地高保真微信模拟器模式（直连真实 Proposal 先审后写与 Confirm Apply 原子落库链路）；"
                    "配置 iLink 环境凭证后可无缝切换为零公网 IP 出向 HTTPS 长轮询接入真实个人微信。"
                ),
                degraded=False,
                display_name=DEFAULT_SIMULATOR_DISPLAY_NAME,
            )

        if not self.is_configured:
            return ILinkBindResult(
                mode="SIMULATOR",
                status="BOUND",
                qr_payload=simulator_qr,
                expires_in_sec=DEFAULT_QR_EXPIRES_SECONDS,
                note=(
                    "个人微信 iLink 采用零公网 IP 出向 HTTPS 长轮询架构（无需公网域名或入向 Webhook 端口，扫码即绑）；"
                    "当前未检测到 iLink 环境凭证，已无缝切换为高保真本地模拟器模式（仍运行真实 Proposal + Confirm Apply 全链路）。"
                ),
                degraded=True,
                display_name=DEFAULT_SIMULATOR_DISPLAY_NAME,
            )

        try:
            data = self._post_json(
                "ilink/bot/get_bot_qrcode",
                {"user_ref": user_public_id, "bot_type": "clawbot"},
            )
            qr_payload = str(
                data.get("qrcode")
                or data.get("qr_url")
                or data.get("qrPayload")
                or ""
            ).strip()
            if not qr_payload:
                raise ValueError("iLink gateway did not return a QR payload")
            expires = int(
                data.get("expires_in")
                or data.get("expiresInSec")
                or DEFAULT_QR_EXPIRES_SECONDS
            )
            display_name = str(data.get("display_name") or "个人微信 · ClawBot").strip()
            return ILinkBindResult(
                mode="ILINK",
                status="WAITING_SCAN",
                qr_payload=qr_payload,
                expires_in_sec=max(30, min(600, expires)),
                note=(
                    "请使用个人微信扫描二维码完成绑定：iLink 通过零公网 IP 出向 HTTPS 长轮询接收指令"
                    "（无需开放公网 Webhook 端口），所有计划变更均严格走真实 Proposal + Confirm Apply 审批闭环。"
                ),
                degraded=False,
                display_name=display_name,
            )
        except Exception as exc:  # noqa: BLE001 - intentional graceful degradation
            logger.warning(
                "WeChat iLink QR request unavailable (%s); degrading to SIMULATOR",
                type(exc).__name__,
            )
            return ILinkBindResult(
                mode="SIMULATOR",
                status="BOUND",
                qr_payload=simulator_qr,
                expires_in_sec=DEFAULT_QR_EXPIRES_SECONDS,
                note=(
                    "个人微信 iLink 支持零公网 IP 出向 HTTPS 长轮询（无需公网 Webhook 端口），"
                    "当前远程 iLink 网关暂不可达，已无缝切换为高保真本地模拟器模式（继续运行真实 Proposal + Confirm Apply 全链路）。"
                ),
                degraded=True,
                display_name=DEFAULT_SIMULATOR_DISPLAY_NAME,
            )

    def poll_updates(self, *, cursor: str | None = None) -> ILinkPollResult:
        """Execute one outbound HTTPS long-poll request; never raises."""

        if not self.is_configured:
            return ILinkPollResult(
                ok=False,
                degraded=True,
                error="未配置 iLink 环境凭证，零公网 IP 出向 HTTPS 长轮询已自动切换为本地模拟器模式。",
            )
        try:
            body: dict[str, Any] = {}
            if cursor:
                body["get_updates_buf"] = cursor
            data = self._post_json(
                "ilink/bot/getupdates",
                body,
                timeout=self.ilink_config.poll_timeout_seconds,
            )
            ret = data.get("ret", 0)
            if ret == ILINK_WINDOW_EXPIRED_RET:
                return ILinkPollResult(
                    ok=False,
                    window_expired=True,
                    degraded=True,
                    error="WeChat iLink 24h context window expired.",
                )
            raw_msgs = data.get("msgs") or data.get("messages") or []
            parsed: list[InboundMessage] = []
            if isinstance(raw_msgs, list):
                for item in raw_msgs:
                    msg = self.parse_inbound(item)
                    if msg is not None:
                        parsed.append(msg)
            next_cursor = data.get("get_updates_buf") or data.get("cursor") or cursor
            return ILinkPollResult(
                ok=True,
                messages=parsed,
                cursor=str(next_cursor) if next_cursor is not None else None,
            )
        except Exception as exc:  # noqa: BLE001 - intentional graceful degradation
            logger.warning("WeChat iLink poll failed (%s)", type(exc).__name__)
            return ILinkPollResult(
                ok=False,
                degraded=True,
                error="iLink 出向 HTTPS 长轮询网关暂不可达，已自动切换为本地模拟器模式。",
            )

    def send_message(
        self,
        *,
        peer_id: str,
        text: str,
        context_token: str | None = None,
    ) -> ILinkSendResult:
        """Send an outbound WeChat text reply via iLink; never raises."""

        if not self.is_configured:
            return ILinkSendResult(
                ok=False,
                degraded=True,
                note="未配置 iLink 环境凭证，消息已无缝切换并记录到本地高保真模拟器队列。",
            )
        outbound = OutboundMessage(
            channel=self.name,
            chat_id=peer_id,
            content=text,
            metadata={"context_token": context_token} if context_token else {},
        )
        try:
            for payload in self.render_outbound(outbound):
                data = self._post_json("ilink/bot/sendmessage", payload)
                if data.get("ret") == ILINK_WINDOW_EXPIRED_RET:
                    return ILinkSendResult(
                        ok=False,
                        window_expired=True,
                        degraded=True,
                        note="微信 24 小时互动窗口已超时，消息已自动降级保留在 Web 待办中。",
                    )
            return ILinkSendResult(ok=True, note="已通过零公网 IP 出向 HTTPS iLink 通道投递。")
        except Exception as exc:  # noqa: BLE001 - intentional graceful degradation
            logger.warning("WeChat iLink send failed (%s)", type(exc).__name__)
            return ILinkSendResult(
                ok=False,
                degraded=True,
                note="iLink 出向 HTTPS 网关暂不可达，已无缝降级保留在本地高保真模拟器会话记录中。",
            )


__all__ = [
    "DEFAULT_QR_EXPIRES_SECONDS",
    "DEFAULT_SIMULATOR_DISPLAY_NAME",
    "ILinkBindResult",
    "ILinkConfig",
    "ILinkPollResult",
    "ILinkSendResult",
    "WeChatILinkAdapter",
    "WechatMode",
    "WechatStatus",
    "decrypt_bot_token",
    "encrypt_bot_token",
    "load_ilink_config",
]
