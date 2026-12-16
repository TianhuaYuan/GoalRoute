# Copied from HKUDS/nanobot (MIT)，nanobot/channels/napcat/runtime.py（``_normalize_segments`` / ``_parse_segments`` /
#   ``_should_reply_in_group`` / ``_format_group_content`` / ``_on_message`` / ``send`` 的 send_msg 参数组装），
# 以及 SenseTime-FVG/sensenova-claw (MIT)，sensenova_claw/adapters/plugins/qq/runtime_onebot.py
#   （``_normalize_event`` / ``_extract_text`` / ``_is_mentioned`` 的 raw_message 回退与 ``reply`` 段），
# 然后按 GoalRoute 适配：去掉 WebSocket / 图片下载 / 成员名查询；``self_id`` 从凭据读取。
"""QQ OneBot（NapCat / go-cqhttp 数组段格式）适配器。"""

from __future__ import annotations

import random
from collections import OrderedDict
from typing import Any, cast

from app.services.channels.base import BaseChannel, DeliveryRejectedError
from app.services.channels.types import InboundMessage, OutboundMessage


def normalize_segments(message: Any) -> list[dict[str, Any]]:
    """NapCat 默认数组格式；原始字符串视为单个 text 段，不解析 CQ 码（Copied from nanobot）。"""
    if isinstance(message, list):
        return [cast(dict[str, Any], seg) for seg in cast(list[Any], message) if isinstance(seg, dict)]
    if isinstance(message, str) and message:
        return [{"type": "text", "data": {"text": message}}]
    return []


def parse_segments(
    segments: list[dict[str, Any]], self_id: str | None
) -> tuple[str, list[dict[str, Any]], bool, int | None]:
    """返回 ``(text, images, mentioned_self, reply_to)``（Copied from nanobot ``_parse_segments``）。"""
    parts: list[str] = []
    images: list[dict[str, Any]] = []
    mentioned_self = False
    reply_to: int | None = None
    self_id_str = str(self_id) if self_id is not None else None

    for seg in segments:
        stype = seg.get("type")
        raw_data = seg.get("data")
        data = cast(dict[str, Any], raw_data) if isinstance(raw_data, dict) else {}
        if stype == "text":
            if txt := data.get("text"):
                parts.append(str(txt))
        elif stype == "image":
            # OneBot 在 ``url`` 暴露可下载图片；Napcat 额外提供 ``file`` 与 ``file_size``。
            url = data.get("url")
            if isinstance(url, str) and url.startswith(("http://", "https://")):
                images.append(
                    {
                        "url": url,
                        "file": data.get("file"),
                        "file_size": data.get("file_size"),
                    }
                )
        elif stype == "at":
            qq = str(data.get("qq", ""))
            if self_id_str and qq == self_id_str:
                mentioned_self = True
            else:
                parts.append(f"@{qq}")
        elif stype == "reply":
            rid = data.get("id")
            try:
                reply_to = int(rid) if rid is not None else None
            except (TypeError, ValueError):
                pass
        elif stype == "face":
            parts.append(f"[face:{data.get('id', '')}]")

    text = " ".join(p.strip() for p in parts if p.strip()).strip()
    return text, images, mentioned_self, reply_to


def extract_text(data: dict[str, Any]) -> str:
    """优先拼接 text 段，否则回退到 ``raw_message``（Copied from sensenova-claw ``_extract_text``）。"""
    segments = data.get("message")
    if isinstance(segments, list):
        parts: list[str] = []
        for segment in cast(list[Any], segments):
            if isinstance(segment, dict) and segment.get("type") == "text":
                seg_data = segment.get("data")
                parts.append(str((seg_data or {}).get("text", "")) if isinstance(seg_data, dict) else "")
        if parts:
            return "".join(parts)
    return str(data.get("raw_message", "")).strip()


def is_mentioned(data: dict[str, Any], self_id: str) -> bool:
    """检查 ``at`` 段与 CQ 码 ``qq=<self_id>``（Copied from sensenova-claw ``_is_mentioned``）。"""
    self_id = self_id.strip()
    if not self_id:
        return False
    for segment in cast(list[Any], data.get("message") or []):
        if not isinstance(segment, dict):
            continue
        seg_data = segment.get("data")
        if segment.get("type") == "at" and isinstance(seg_data, dict) \
                and str(seg_data.get("qq", "")).strip() == self_id:
            return True
    raw_message = str(data.get("raw_message", ""))
    return f"qq={self_id}" in raw_message


def should_reply_in_group(
    *, group_id: Any, mentioned_self: bool, replying_to_bot: bool, group_policy: str
) -> bool:
    """群聊是否响应：被 @ / 回复机器人 / 策略 open（Copied from nanobot ``_should_reply_in_group``）。

    策略为数字字符串时按概率响应（源实现用 ``random.random() < policy``）。
    """
    if mentioned_self or replying_to_bot:
        return True
    policy = str(group_policy)
    if policy == "open":
        return True
    if policy == "mention":
        return False
    try:
        return random.random() < float(policy)
    except ValueError:
        return False


def format_group_content(*, text: str, nickname: str, user_id: Any) -> str:
    """群消息加发言人前缀（Copied from nanobot ``_format_group_content``）。"""
    label = nickname or str(user_id)
    return f"{label}: {text}"


def build_send_params(
    *, chat_id: str, text: str, reply_to_message_id: str | None = None
) -> dict[str, Any]:
    """组装 ``send_msg`` 参数（Copied from nanobot ``send``；``reply`` 段来自 sensenova-claw）。"""
    kind, _, target = chat_id.partition(":")
    if kind not in ("private", "group") or not target:
        raise DeliveryRejectedError(f"onebot: invalid chat_id {chat_id!r}")

    segments: list[dict[str, Any]] = []
    if reply_to_message_id:
        segments.append({"type": "reply", "data": {"id": str(reply_to_message_id)}})
    if text.strip():
        segments.append({"type": "text", "data": {"text": text.strip()}})
    if not segments:
        raise DeliveryRejectedError("onebot: empty message")

    params: dict[str, Any] = {"message": segments}
    if kind == "group":
        params["message_type"] = "group"
        params["group_id"] = int(target)
    else:
        params["message_type"] = "private"
        params["user_id"] = int(target)
    return params


class OneBotChannel(BaseChannel):
    """QQ OneBot 适配器。``parse_inbound`` 接收 OneBot 上报事件字典（``post_type == "message"``）。"""

    name = "onebot"
    display_name = "QQ (OneBot)"

    def __init__(self, **kwargs: Any) -> None:
        super().__init__(**kwargs)
        self._processed_ids: OrderedDict[int, None] = OrderedDict()
        self._bot_outbound_ids: list[int] = []

    def parse_inbound(self, raw: dict[str, Any]) -> InboundMessage | None:
        """Copied from nanobot ``_on_message`` 与 sensenova-claw ``_normalize_event``。"""
        if raw.get("post_type") not in (None, "message"):
            return None
        msg_id = raw.get("message_id")
        if isinstance(msg_id, int):
            if msg_id in self._processed_ids:
                return None
            self._processed_ids[msg_id] = None

        message_type = raw.get("message_type")
        user_id = raw.get("user_id")
        if user_id is None or message_type not in ("group", "private"):
            return None

        self_id = self.credentials.self_id or None
        segments = normalize_segments(raw.get("message"))
        text, images, mentioned_self, reply_to_id = parse_segments(segments, self_id)
        if not text:
            text = extract_text(raw)

        sender_raw = raw.get("sender")
        sender = cast(dict[str, Any], sender_raw) if isinstance(sender_raw, dict) else {}
        nickname = sender.get("card") or sender.get("nickname")

        if message_type == "group":
            group_id = raw.get("group_id")
            if group_id is None:
                return None

            replying_to_bot = isinstance(reply_to_id, int) and reply_to_id in self._bot_outbound_ids
            if not should_reply_in_group(
                group_id=group_id,
                mentioned_self=mentioned_self or is_mentioned(raw, self_id or ""),
                replying_to_bot=replying_to_bot,
                group_policy=self.credentials.group_policy,
            ):
                return None

            chat_id = f"group:{group_id}"
            content = format_group_content(
                text=text,
                nickname=cast(str, nickname) if isinstance(nickname, str) else "",
                user_id=user_id,
            )
        else:
            chat_id = f"private:{user_id}"
            content = text

        if not content and not images:
            return None
        if not self.is_allowed(str(user_id)):
            return None

        return InboundMessage(
            channel=self.name,
            sender_id=str(user_id),
            chat_id=chat_id,
            content=content,
            media=[img["url"] for img in images if isinstance(img.get("url"), str)],
            metadata={
                "message_id": msg_id,
                "is_group": message_type == "group",
                "nickname": nickname,
                "reply_to": reply_to_id,
            },
        )

    def render_outbound(self, msg: OutboundMessage) -> list[dict[str, Any]]:
        """Copied from nanobot ``send``：返回 ``send_msg`` 的 action 参数。"""
        reply_to = msg.metadata.get("message_id") if msg.reply_to is None else msg.reply_to
        params = build_send_params(
            chat_id=msg.chat_id,
            text=msg.content,
            reply_to_message_id=str(reply_to) if isinstance(reply_to, (int, str)) else None,
        )
        return [{"action": "send_msg", "params": params}]


__all__ = [
    "OneBotChannel",
    "build_send_params",
    "extract_text",
    "format_group_content",
    "is_mentioned",
    "normalize_segments",
    "parse_segments",
    "should_reply_in_group",
]
