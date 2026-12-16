# Copied from HKUDS/nanobot (MIT)，nanobot/channels/base.py（``BaseChannel`` 抽象契约、``is_allowed`` 的
# star > allowlist > deny 判定、``should_retry_send_error`` / ``start_error_message`` 钩子），
# 然后按 GoalRoute 适配：移除 loguru / MessageBus / pairing / 图片渲染依赖；``send`` 改为写入内存 outbox，
# 真实投递由宿主接入层完成，便于单测。
"""通道基类：定义 ``start`` / ``stop`` / ``send`` 契约与发送者白名单。"""

from __future__ import annotations

from abc import ABC, abstractmethod
from typing import Any

from app.services.channels.credentials import ChannelCredentials, load_credentials
from app.services.channels.types import InboundMessage, OutboundMessage


class ChannelNotReadyError(RuntimeError):
    """通道尚未就绪（Copied from nanobot/bus/delivery.py ``ChannelNotReadyError``）。"""


class DeliveryRejectedError(ValueError):
    """目标地址或策略拒绝投递（Copied from nanobot/bus/delivery.py ``DeliveryRejectedError``）。"""


class BaseChannel(ABC):
    """所有 IM 适配器的抽象基类（Copied from nanobot ``BaseChannel``）。

    每个通道（飞书 / QQ OneBot / Telegram）实现 ``parse_inbound`` 与 ``render_outbound``，
    把平台事件转成统一消息、把统一消息转成平台请求体；本类不发起网络请求。
    """

    name: str = "base"
    display_name: str = "Base"
    send_progress: bool = True
    send_tool_hints: bool = True

    def __init__(self, credentials: ChannelCredentials | None = None) -> None:
        self.credentials = credentials or load_credentials(self.name)
        self._running = False
        self.outbox: list[dict[str, Any]] = []

    async def start(self) -> None:
        """标记通道就绪。子类可在此校验凭据是否齐全。"""
        if not self.credentials.configured:
            raise ChannelNotReadyError(f"{self.name}: credentials are not configured")
        self._running = True

    async def stop(self) -> None:
        """停止通道并清理资源。"""
        self._running = False

    @property
    def is_running(self) -> bool:
        """通道是否在运行。"""
        return self._running

    @abstractmethod
    def parse_inbound(self, raw: dict[str, Any]) -> InboundMessage | None:
        """平台原始事件 → ``InboundMessage``；无法识别时返回 ``None``。"""

    @abstractmethod
    def render_outbound(self, msg: OutboundMessage) -> list[dict[str, Any]]:
        """``OutboundMessage`` → 平台请求体列表（长消息会被切分）。"""

    async def send(self, msg: OutboundMessage) -> list[dict[str, Any]]:
        """渲染并写入内存 outbox，返回平台请求体；宿主负责真正投递。

        Copied from nanobot ``send`` 的异常契约：未就绪抛 ``ChannelNotReadyError``，
        非法目标抛 ``DeliveryRejectedError``。
        """
        if not self._running:
            raise ChannelNotReadyError(f"{self.name}: channel is not running")
        payloads = self.render_outbound(msg)
        self.outbox.extend(payloads)
        return payloads

    def is_allowed(self, sender_id: str) -> bool:
        """发送者权限：star > allowlist > deny（Copied from nanobot ``BaseChannel.is_allowed``）。"""
        allow_list = self.credentials.allow_from
        if "*" in allow_list:
            return True
        # allowFrom 条目是不透明令牌，必须精确匹配。
        return str(sender_id) in allow_list

    def should_retry_send_error(self, error: Exception) -> bool:
        """投递失败是否可重试（Copied from nanobot）。默认传输层与未知错误均可重试。"""
        return not isinstance(error, DeliveryRejectedError)

    def start_error_message(self, error: Exception) -> str | None:
        """启动失败的对外可读提示；``None`` 表示使用通用文案（Copied from nanobot）。"""
        return None


__all__ = [
    "BaseChannel",
    "ChannelNotReadyError",
    "DeliveryRejectedError",
]
