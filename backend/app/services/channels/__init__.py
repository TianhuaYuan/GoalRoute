"""IM 多端接入、主动触发与分级审批（借鉴落地层）。

本包只做消息格式解析与构造、触发器判定和审批分级，不发起任何真实网络调用；
凭据一律从环境变量读取（见 ``credentials.py``）。各模块文件头注明来源仓库与原路径，
逐项说明见 ``docs/research/11-借鉴落地-多端接入与主动触发.md``。
"""

from app.services.channels.types import (
    Channel,
    InboundMessage,
    MessageSession,
    MessageType,
    OutboundMessage,
)

__all__ = [
    "Channel",
    "InboundMessage",
    "MessageSession",
    "MessageType",
    "OutboundMessage",
]
