# Copied from HKUDS/nanobot (MIT)，nanobot/bus/events.py（InboundMessage / OutboundMessage 字段与 session_key）
# 与 astrbot/core/platform/message_session.py、message_type.py（AGPL-3.0，AstrBotDevs/AstrBot，会话标识形态），
# 以及 openclaw/src/infra/outbound/session-binding.types.ts（MIT，celador/openclaw，ConversationRef），
# 然后按 GoalRoute 适配：去掉消息总线 / asyncio.Future 依赖，统一为 Pydantic v2 模型。
"""通道层共享数据模型：入站 / 出站消息、会话标识与 ``Channel`` 协议。"""

from __future__ import annotations

from datetime import UTC, datetime
from enum import Enum
from typing import Any, Protocol, runtime_checkable

from pydantic import BaseModel, Field


class MessageType(str, Enum):
    """消息类型（Copied from AstrBot message_type.py）。"""

    GROUP_MESSAGE = "GroupMessage"  # 群组形式的消息
    FRIEND_MESSAGE = "FriendMessage"  # 私聊、好友等单聊消息
    OTHER_MESSAGE = "OtherMessage"  # 其他类型的消息，如系统消息等


class MessageSession(BaseModel):
    """一条消息在 GoalRoute 中对应的会话唯一标识。

    Copied from AstrBot message_session.py：``platform_id:message_type:session_id``。
    """

    platform_name: str
    """平台适配器实例的唯一标识符（Copied 源里同时作为 platform_id）。"""
    message_type: MessageType
    session_id: str

    @property
    def platform_id(self) -> str:
        return self.platform_name

    def __str__(self) -> str:
        return f"{self.platform_id}:{self.message_type.value}:{self.session_id}"

    @classmethod
    def from_str(cls, session_str: str) -> MessageSession:
        platform_id, message_type, session_id = session_str.split(":", 2)
        return cls(platform_name=platform_id, message_type=MessageType(message_type), session_id=session_id)


class ConversationRef(BaseModel):
    """会话引用（Copied from openclaw session-binding.types.ts ``ConversationRef``）。"""

    channel: str
    account_id: str
    conversation_id: str
    parent_conversation_id: str | None = None


class InboundMessage(BaseModel):
    """通道收到的消息（Copied from nanobot/bus/events.py ``InboundMessage``）。"""

    channel: str
    sender_id: str
    chat_id: str
    content: str
    timestamp: datetime = Field(default_factory=lambda: datetime.now(UTC).astimezone())
    media: list[str] = Field(default_factory=list)  # 媒体路径或 URL
    metadata: dict[str, Any] = Field(default_factory=dict)
    session_key_override: str | None = None  # 线程级会话的可选覆盖
    require_existing_session: bool = False
    input_role: str | None = None  # "user" | "system"

    @property
    def session_key(self) -> str:
        """会话唯一键。"""
        return self.session_key_override or f"{self.channel}:{self.chat_id}"

    @property
    def is_user_input(self) -> bool:
        """该消息是否应作为用户输入进入对话。"""
        if self.input_role is not None:
            return self.input_role == "user"
        return self.channel != "system"


class OutboundMessage(BaseModel):
    """待发送消息（Copied from nanobot/bus/events.py ``OutboundMessage``，去掉 event/delivery 运行时字段）。"""

    channel: str
    chat_id: str
    content: str
    reply_to: str | None = None
    media: list[str] = Field(default_factory=list)
    metadata: dict[str, Any] = Field(default_factory=dict)
    buttons: list[list[str]] = Field(default_factory=list)


@runtime_checkable
class Channel(Protocol):
    """通道抽象（Copied from nanobot/channels/base.py ``BaseChannel`` 的抽象契约）。

    适配器只实现 ``parse_inbound``（平台原始事件 → ``InboundMessage``）与
    ``render_outbound``（``OutboundMessage`` → 平台请求体），不做真实网络调用。
    """

    name: str
    display_name: str

    def is_allowed(self, sender_id: str) -> bool: ...

    def parse_inbound(self, raw: dict[str, Any]) -> InboundMessage | None: ...

    def render_outbound(self, msg: OutboundMessage) -> list[dict[str, Any]]: ...


__all__ = [
    "Channel",
    "ConversationRef",
    "InboundMessage",
    "MessageSession",
    "MessageType",
    "OutboundMessage",
]
