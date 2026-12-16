# Copied from celador/openclaw (MIT)，src/auto-reply/inbound-debounce.ts 与 src/gateway/server-channels.ts 的“统一 Gateway 按通道分发”
# 思路，以及 TencentCloud/Octop (MIT)，octop/infra/gateway/channels/catalog.py（``BUILTINS`` 通道集合与 ``canonical_config`` 别名归一）；
# 然后按 GoalRoute 适配：只保留通道注册、入站去重 / 防抖、出站分发与会话键解析；不含 WebSocket / 轮询循环。
"""统一网关：把不同 IM 的原始事件交给对应适配器，并产出 GoalRoute 会话键。"""

from __future__ import annotations

import time
from collections import OrderedDict
from typing import Any

from app.services.channels.adapters.feishu import FeishuChannel
from app.services.channels.adapters.onebot import OneBotChannel
from app.services.channels.adapters.telegram import TelegramChannel
from app.services.channels.base import BaseChannel, ChannelNotReadyError, DeliveryRejectedError
from app.services.channels.routing import (
    ResolveAgentRouteInput,
    RouteBinding,
    RoutePeer,
    get_debounce_key,
    resolve_agent_route,
    session_key_from_message,
)
from app.services.channels.types import InboundMessage, MessageType, OutboundMessage

BUILTIN_CHANNELS: tuple[type[BaseChannel], ...] = (FeishuChannel, OneBotChannel, TelegramChannel)

# 入站防抖窗口（毫秒）：同一 debounce 键在该窗口内的重复事件只处理一次。
INBOUND_DEBOUNCE_MS = 750


class ChannelGateway:
    """多通道统一入口。

    - ``register``：登记通道实例（凭据由通道自己从环境变量读取）。
    - ``handle_inbound``：原始事件 → ``InboundMessage``，按 ``get_debounce_key`` 去重，
      再用 ``resolve_agent_route`` / ``session_key_from_message`` 得到 GoalRoute 会话键。
    - ``send``：按 ``OutboundMessage.channel`` 分发给适配器渲染。
    """

    def __init__(
        self,
        *,
        owner_user_id: str | None,
        bindings: list[RouteBinding] | None = None,
        debounce_ms: int = INBOUND_DEBOUNCE_MS,
    ) -> None:
        self.owner_user_id = owner_user_id
        self.bindings = bindings or []
        self.debounce_ms = debounce_ms
        self._channels: dict[str, BaseChannel] = {}
        self._recent: OrderedDict[str, float] = OrderedDict()

    def register(self, channel: BaseChannel) -> None:
        self._channels[channel.name] = channel

    def channel(self, name: str) -> BaseChannel | None:
        return self._channels.get(name)

    def public_status(self) -> list[dict[str, Any]]:
        """每个通道的脱敏状态（凭据只显示末 4 位，见 ``ChannelCredentials.public_view``）。"""
        return [
            {"name": c.name, "display_name": c.display_name, "running": c.is_running,
             **c.credentials.public_view()}
            for c in self._channels.values()
        ]

    def _is_duplicate(self, key: str, now: float) -> bool:
        last = self._recent.get(key)
        if last is not None and (now - last) * 1000 < self.debounce_ms:
            return True
        self._recent[key] = now
        while len(self._recent) > 1024:
            self._recent.popitem(last=False)
        return False

    def handle_inbound(self, channel_name: str, raw: dict[str, Any]) -> InboundMessage | None:
        """解析并去重一条入站事件；返回带 ``session_key`` 元数据的消息或 ``None``。"""
        channel = self._channels.get(channel_name)
        if channel is None:
            return None
        msg = channel.parse_inbound(raw)
        if msg is None:
            return None
        if self._is_duplicate(get_debounce_key(msg), time.monotonic()):
            return None
        msg.metadata["session_key"] = session_key_from_message(msg, owner_user_id=self.owner_user_id)
        return msg

    def route(self, msg: InboundMessage, *, account_id: str | None = None) -> dict[str, Any]:
        """Copied from openclaw ``resolveAgentRoute`` 调用形态：peer 为会话对方，父会话取 root/thread。"""
        peer_kind_raw = "group" if msg.metadata.get("is_group") or msg.metadata.get("chat_type") in (
            "group", "GroupMessage",
        ) else "direct"
        parent_id = msg.metadata.get("root_id") or msg.metadata.get("thread_id")
        route = resolve_agent_route(
            ResolveAgentRouteInput(
                channel=msg.channel,
                account_id=account_id,
                peer=RoutePeer(kind=peer_kind_raw, id=msg.chat_id),  # type: ignore[arg-type]
                parent_peer=RoutePeer(kind=peer_kind_raw, id=str(parent_id))  # type: ignore[arg-type]
                if isinstance(parent_id, str) and parent_id else None,
            ),
            self.bindings,
        )
        return route.model_dump()

    async def send(self, msg: OutboundMessage) -> list[dict[str, Any]]:
        """按通道分发；通道未注册抛 ``ChannelNotReadyError``，空消息抛 ``DeliveryRejectedError``。"""
        channel = self._channels.get(msg.channel)
        if channel is None:
            raise ChannelNotReadyError(f"gateway: channel {msg.channel!r} is not registered")
        try:
            return await channel.send(msg)
        except DeliveryRejectedError:
            raise


def message_type_for_inbound(msg: InboundMessage) -> MessageType:
    """``InboundMessage`` → ``MessageType``（AstrBot 会话形态）。"""
    if msg.metadata.get("is_group") or msg.metadata.get("chat_type") in ("group", "GroupMessage"):
        return MessageType.GROUP_MESSAGE
    if msg.channel == "system":
        return MessageType.OTHER_MESSAGE
    return MessageType.FRIEND_MESSAGE


__all__ = [
    "BUILTIN_CHANNELS",
    "INBOUND_DEBOUNCE_MS",
    "ChannelGateway",
    "message_type_for_inbound",
]
