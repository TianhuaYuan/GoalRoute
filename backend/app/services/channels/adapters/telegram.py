# Copied from HKUDS/nanobot (MIT)，nanobot/channels/telegram/runtime.py（``_FENCE_OPEN_RE`` / ``_INLINE_FENCE_RE`` /
#   ``_opening_code_fence`` / ``_closes_code_fence`` / ``_replace_fenced_code`` / ``_strip_md`` / ``_render_table_box`` /
#   ``_escape_telegram_html`` / ``_markdown_to_telegram_html`` / ``_split_telegram_markdown`` / ``_has_mention_entity`` /
#   ``_is_group_message_for_bot`` / ``_handle_message`` 的元数据形态），
# 然后按 GoalRoute 适配：不依赖 python-telegram-bot，``Update`` 以 JSON 字典形态输入；不做媒体上传。
"""Telegram Bot API 适配器：Markdown → HTML，实体（entities）判定 @ 机器人。"""

from __future__ import annotations

import re
import unicodedata
from typing import Any

from app.services.channels.base import BaseChannel, DeliveryRejectedError
from app.services.channels.types import InboundMessage, MessageType, OutboundMessage


def _dict(value: Any) -> dict[str, Any]:
    """取字典字段；非字典返回空字典。"""
    return value if isinstance(value, dict) else {}


_FENCE_OPEN_RE = re.compile(r"^[ \t]*(`{3,}|~{3,})(.*)$")
_INLINE_FENCE_RE = re.compile(r"```(?:[^\n]*\n)?([\s\S]*?)```")

TELEGRAM_MAX_MESSAGE_LEN = 4096


def _opening_code_fence(line: str) -> str | None:
    match = _FENCE_OPEN_RE.match(line)
    if match and not (match.group(1)[0] == "`" and "`" in match.group(2)):
        return match.group(1)
    return None


def _closes_code_fence(line: str, fence: str) -> bool:
    closing = line.strip()
    return len(closing) >= len(fence) and closing == fence[0] * len(closing)


def _replace_fenced_code(text: str, replace: Any) -> str:
    """用 ``replace(code)`` 替换围栏代码块（Copied from nanobot）。

    支持比开头更长的同字符闭合行，因此波浪线围栏与 ```` 包裹 ``` 示例都能工作。
    """
    lines = text.split("\n")
    out: list[str] = []
    i = 0
    while i < len(lines):
        fence = _opening_code_fence(lines[i])
        if fence is not None:
            for j in range(i + 1, len(lines)):
                if _closes_code_fence(lines[j], fence):
                    out.append(replace("".join(line + "\n" for line in lines[i + 1 : j])))
                    i = j + 1
                    break
            else:
                out.append(lines[i])
                i += 1
            continue
        out.append(lines[i])
        i += 1
    text = "\n".join(out)
    return _INLINE_FENCE_RE.sub(lambda m: replace(m.group(1)), text)


def strip_md(s: str) -> str:
    """去掉行内 Markdown 标记（Copied from nanobot ``_strip_md``）。"""
    s = re.sub(r"\*\*(.+?)\*\*", r"\1", s)
    s = re.sub(r"__(.+?)__", r"\1", s)
    s = re.sub(r"~~(.+?)~~", r"\1", s)
    s = re.sub(r"`([^`]+)`", r"\1", s)
    return s.strip()


def render_table_box(table_lines: list[str]) -> str:
    """Markdown 表格 → 等宽文本框（按东亚字符宽度对齐，Copied from nanobot ``_render_table_box``）。"""

    def dw(s: str) -> int:
        return sum(2 if unicodedata.east_asian_width(c) in ("W", "F") else 1 for c in s)

    rows: list[list[str]] = []
    has_sep = False
    for line in table_lines:
        cells = [strip_md(c) for c in line.strip().strip("|").split("|")]
        if all(re.match(r"^:?-+:?$", c) for c in cells if c):
            has_sep = True
            continue
        rows.append(cells)
    if not rows or not has_sep:
        return "\n".join(table_lines)

    ncols = max(len(r) for r in rows)
    for r in rows:
        r.extend([""] * (ncols - len(r)))
    widths = [max(dw(r[c]) for r in rows) for c in range(ncols)]

    def dr(cells: list[str]) -> str:
        return "  ".join(f'{c}{" " * (w - dw(c))}' for c, w in zip(cells, widths))

    out = [dr(rows[0])]
    out.append("  ".join("─" * w for w in widths))
    for row in rows[1:]:
        out.append(dr(row))
    return "\n".join(out)


def escape_telegram_html(text: str) -> str:
    return text.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")


def markdown_to_telegram_html(text: str) -> str:
    """Markdown → Telegram HTML（Copied from nanobot ``_markdown_to_telegram_html``）。"""
    if not text:
        return ""

    # 先把代码段存起来，避免参与后续 Markdown 替换。
    code_blocks: list[str] = []

    def save_code_block(code: str) -> str:
        code_blocks.append(code)
        return f"\x00CB{len(code_blocks) - 1}\x00"

    text = _replace_fenced_code(text, save_code_block)

    lines = text.split("\n")
    rebuilt: list[str] = []
    li = 0
    while li < len(lines):
        if re.match(r"^\s*\|.+\|", lines[li]):
            tbl: list[str] = []
            while li < len(lines) and re.match(r"^\s*\|.+\|", lines[li]):
                tbl.append(lines[li])
                li += 1
            box = render_table_box(tbl)
            if box != "\n".join(tbl):
                code_blocks.append(box)
                rebuilt.append(f"\x00CB{len(code_blocks) - 1}\x00")
            else:
                rebuilt.extend(tbl)
        else:
            rebuilt.append(lines[li])
            li += 1
    text = "\n".join(rebuilt)

    inline_codes: list[str] = []

    def save_inline_code(m: re.Match[str]) -> str:
        inline_codes.append(m.group(1))
        return f"\x00IC{len(inline_codes) - 1}\x00"

    text = re.sub(r"`([^`]+)`", save_inline_code, text)

    text = re.sub(r"^#{1,6}\s+(.+)$", r"⟪B⟫\1⟪/B⟫", text, flags=re.MULTILINE)

    text = re.sub(r"^>\s*(.*)$", r"\1", text, flags=re.MULTILINE)

    text = escape_telegram_html(text)

    # 只格式化链接文字，不格式化 URL：例如 __init__.py 必须保持原样。
    link_urls: list[str] = []

    def save_link(m: re.Match[str]) -> str:
        link_urls.append(m.group(2).replace('"', "&quot;"))
        return f'<a href="\x00LK{len(link_urls) - 1}\x00">{m.group(1)}</a>'

    text = re.sub(r"\[([^\]]+)\]\(([^)]+)\)", save_link, text)

    text = re.sub(r"\*\*(.+?)\*\*", r"<b>\1</b>", text)
    text = re.sub(r"__(.+?)__", r"<b>\1</b>", text)

    # 标识符里的下划线（如 some_var_name）不是斜体。
    text = re.sub(r"(?<![a-zA-Z0-9])_([^_]+)_(?![a-zA-Z0-9])", r"<i>\1</i>", text)

    text = re.sub(r"~~(.+?)~~", r"<s>\1</s>", text)

    text = re.sub(r"^[-*]\s+", "• ", text, flags=re.MULTILINE)

    text = re.sub(r"^(\d+)\.\s+", r"\1. ", text, flags=re.MULTILINE)

    for i, url in enumerate(link_urls):
        text = text.replace(f"\x00LK{i}\x00", url)

    for i, code in enumerate(inline_codes):
        escaped = escape_telegram_html(code)
        text = text.replace(f"\x00IC{i}\x00", f"<code>{escaped}</code>")

    for i, code in enumerate(code_blocks):
        escaped = escape_telegram_html(code)
        text = text.replace(f"\x00CB{i}\x00", f"<pre><code>{escaped}</code></pre>")

    text = text.replace("⟪B⟫", "<b>").replace("⟪/B⟫", "</b>")

    return text


def split_telegram_markdown(content: str, max_len: int) -> list[str]:
    """在不超过 Telegram 长度上限的前提下切分 Markdown，并在代码块内补全围栏（Copied from nanobot）。"""
    if not content:
        return []
    content = content.lstrip()
    if not content:
        return []
    if len(content) <= max_len:
        return [content]

    def fence_line(fence_pos: int) -> str:
        line_end = content.find("\n", fence_pos)
        if line_end < 0:
            return content[fence_pos:]
        return content[fence_pos:line_end]

    def split_inside_fenced_code_block(pos: int) -> tuple[int, str, str] | None:
        fence: str | None = None
        opening = -1
        inline = False
        offset = 0
        for line in content[:pos].split("\n"):
            if fence is not None and not inline:
                if _closes_code_fence(line, fence):
                    fence = None
            else:
                marker = _opening_code_fence(line) if fence is None else None
                if marker is not None:
                    fence = marker
                    opening = offset
                    inline = False
                else:
                    # 兼容旧渲染器的行内三反引号代码块。
                    for match in re.finditer("```", line):
                        if fence is None:
                            fence = "```"
                            opening = offset + match.start()
                            inline = True
                        else:
                            fence = None
                            inline = False
            offset += len(line) + 1
        return (opening, fence_line(opening), fence) if fence is not None else None

    chunks: list[str] = []
    while content:
        if len(content) <= max_len:
            chunks.append(content)
            break

        cut = content[:max_len]
        pos = cut.rfind("\n")
        if pos <= 0:
            pos = cut.rfind(" ")
        if pos <= 0:
            pos = max_len

        active_fence = split_inside_fenced_code_block(pos)
        if active_fence is not None:
            opening, fence, marker = active_fence
            if opening > 0:
                pos = opening
            else:
                closing = "\n" + marker
                min_code_pos = len(fence)
                if content.startswith(fence + "\n"):
                    min_code_pos += 1
                # 当范围内唯一断点是开围栏换行时，在那里切会重复发出同一围栏且永不前进。
                if pos < min_code_pos:
                    if min_code_pos + len(closing) >= max_len:
                        chunks.append(content[:max_len])
                        content = content[max_len:].lstrip()
                        continue
                    budget = max_len - len(closing)
                    recut = content[:budget]
                    adjusted = recut.rfind("\n", min_code_pos)
                    if adjusted < min_code_pos:
                        adjusted = recut.rfind(" ", min_code_pos)
                    pos = adjusted if adjusted > min_code_pos else budget
                elif pos + len(closing) > max_len:
                    budget = max_len - len(closing)
                    if budget <= min_code_pos:
                        chunks.append(content[:max_len])
                        content = content[max_len:].lstrip()
                        continue
                    recut = content[:budget]
                    adjusted = recut.rfind("\n", min_code_pos)
                    if adjusted < min_code_pos:
                        adjusted = recut.rfind(" ", min_code_pos)
                    pos = adjusted if adjusted > min_code_pos else budget
                if pos <= min_code_pos:
                    chunks.append(content[:max_len])
                    content = content[max_len:].lstrip()
                    continue
                chunks.append(content[:pos] + closing)
                remainder = content[pos:]
                if remainder.startswith("\n"):
                    remainder = remainder[1:]
                content = f"{fence}\n{remainder}"
                continue

        chunks.append(content[:pos])
        content = content[pos:].lstrip()
    return chunks


def has_mention_entity(
    text: str,
    entities: list[dict[str, Any]] | None,
    bot_username: str,
    bot_id: int | None,
) -> bool:
    """按 Telegram 实体检查是否 @ 了机器人（Copied from nanobot ``_has_mention_entity``）。"""
    handle = f"@{bot_username}".lower()
    for entity in entities or []:
        entity_type = entity.get("type")
        if entity_type == "text_mention":
            user = entity.get("user")
            if isinstance(user, dict) and bot_id is not None and user.get("id") == bot_id:
                return True
            continue
        if entity_type != "mention":
            continue
        offset = entity.get("offset")
        length = entity.get("length")
        if offset is None or length is None:
            continue
        if text[offset : offset + length].lower() == handle:
            return True
    return handle in text.lower()


class TelegramChannel(BaseChannel):
    """Telegram 适配器。``parse_inbound`` 接收 Bot API ``Update`` 的字典形态。"""

    name = "telegram"
    display_name = "Telegram"

    def __init__(self, bot_username: str = "", bot_id: int | None = None, **kwargs: Any) -> None:
        super().__init__(**kwargs)
        self._bot_username = bot_username
        self._bot_id = bot_id

    def is_group_message_for_bot(self, message: dict[str, Any]) -> bool:
        """Copied from nanobot ``_is_group_message_for_bot``。"""
        chat = _dict(message.get("chat"))
        if chat.get("type") == "private" or self.credentials.group_policy == "open":
            return True
        return has_mention_entity(
            str(message.get("text") or ""),
            message.get("entities") if isinstance(message.get("entities"), list) else None,
            self._bot_username,
            self._bot_id,
        )

    def parse_inbound(self, raw: dict[str, Any]) -> InboundMessage | None:
        """Copied from nanobot ``_handle_message`` 调用处的字段抽取。"""
        message = raw.get("message")
        if not isinstance(message, dict):
            message = raw.get("edited_message")
        if not isinstance(message, dict):
            return None
        if message.get("sender_chat") is not None or message.get("via_bot") is not None:
            return None

        chat = _dict(message.get("chat"))
        user = _dict(message.get("from"))
        chat_id = chat.get("id")
        user_id = user.get("id")
        text = message.get("text")
        if not isinstance(chat_id, int) or not isinstance(user_id, int) or not isinstance(text, str):
            return None

        is_group = chat.get("type") != "private"
        if is_group and not self.is_group_message_for_bot(message):
            return None
        if not self.is_allowed(str(user_id)):
            return None

        thread_id = message.get("message_thread_id")
        metadata: dict[str, Any] = {
            "message_id": message.get("message_id"),
            "chat_type": chat.get("type"),
            "chat_id": chat_id,
            "is_group": is_group,
        }
        session_key_override: str | None = None
        if is_group and isinstance(thread_id, int) and self.credentials.group_policy == "topic":
            session_key_override = f"{self.name}:{chat_id}:{thread_id}"
            metadata["message_thread_id"] = thread_id
            metadata["topic_isolation"] = True

        return InboundMessage(
            channel=self.name,
            sender_id=str(user_id),
            chat_id=str(chat_id),
            content=text,
            metadata=metadata,
            session_key_override=session_key_override,
        )

    def render_outbound(self, msg: OutboundMessage) -> list[dict[str, Any]]:
        """Markdown 先转 HTML 再按 4096 字符切分；每块对应一次 ``sendMessage``。"""
        if not msg.content or not msg.content.strip():
            raise DeliveryRejectedError("telegram: empty message")
        try:
            chat_id = int(msg.chat_id)
        except ValueError as exc:
            raise DeliveryRejectedError(f"telegram: invalid chat_id {msg.chat_id!r}") from exc

        chunks = split_telegram_markdown(msg.content, TELEGRAM_MAX_MESSAGE_LEN)
        payloads: list[dict[str, Any]] = []
        for chunk in chunks:
            body: dict[str, Any] = {
                "chat_id": chat_id,
                "text": markdown_to_telegram_html(chunk),
                "parse_mode": "HTML",
            }
            thread_id = msg.metadata.get("message_thread_id")
            if isinstance(thread_id, int):
                body["message_thread_id"] = thread_id
            reply_to = msg.reply_to if msg.reply_to is not None else msg.metadata.get("message_id")
            if isinstance(reply_to, int) or (isinstance(reply_to, str) and reply_to.isdigit()):
                body["reply_to_message_id"] = int(reply_to)
            payloads.append(body)
        return payloads


def message_type_for(chat_type: str | None) -> MessageType:
    """Telegram ``chat.type`` → ``MessageType``（AstrBot 三类消息形态）。"""
    if chat_type in ("group", "supergroup"):
        return MessageType.GROUP_MESSAGE
    if chat_type == "private":
        return MessageType.FRIEND_MESSAGE
    return MessageType.OTHER_MESSAGE


__all__ = [
    "TELEGRAM_MAX_MESSAGE_LEN",
    "TelegramChannel",
    "escape_telegram_html",
    "has_mention_entity",
    "markdown_to_telegram_html",
    "message_type_for",
    "render_table_box",
    "split_telegram_markdown",
    "strip_md",
]
