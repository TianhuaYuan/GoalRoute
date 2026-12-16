# Copied from HKUDS/nanobot (MIT)，nanobot/channels/feishu/runtime.py
# （``_as_json_object`` / ``_as_json_list`` / ``_extract_share_card_content`` / ``_extract_interactive_content`` /
#   ``_extract_element_content`` / ``_extract_post_content`` / ``_extract_post_attachments`` / ``_resolve_mentions`` /
#   ``_strip_leading_bot_mention`` / ``_strip_md_formatting`` / ``_parse_md_table`` / ``_build_card_elements`` /
#   ``_split_elements_by_table_limit`` / ``_split_headings`` / ``_detect_msg_format`` / ``_markdown_to_post`` /
#   ``_fallback_text_chunks`` / ``_on_message`` 的 msg_type 分派与 ``send`` 的 receive_id_type / 卡片组装），
# 然后按 GoalRoute 适配：去掉 lark_oapi SDK、下载/上传、表情回应与流式卡片；mentions 用 dict 而非 SDK 对象。
"""飞书通道适配器：事件 JSON → ``InboundMessage``，``OutboundMessage`` → text / post / interactive 请求体。"""

from __future__ import annotations

import json
import re
from collections import OrderedDict
from typing import Any, cast

from app.services.channels.base import BaseChannel, DeliveryRejectedError
from app.services.channels.types import InboundMessage, OutboundMessage

MSG_TYPE_MAP = {
    "audio": "[audio message]",
    "media": "[video message]",
    "sticker": "[sticker]",
    "image": "[image]",
    "file": "[file]",
    "location": "[location]",
    "share_chat": "[shared chat]",
    "share_user": "[shared user]",
    "interactive": "[card]",
    "share_calendar_event": "[shared calendar event]",
    "system": "[system message]",
    "merge_forward": "[merged forward messages]",
}

_TEXT_MAX_LEN = 200
_POST_MAX_LEN = 2000


def _as_json_object(value: Any) -> dict[str, Any] | None:
    return cast(dict[str, Any], value) if isinstance(value, dict) else None


def _as_json_list(value: Any) -> list[Any] | None:
    return cast(list[Any], value) if isinstance(value, list) else None


def _extract_share_card_content(content_json: dict[str, Any], msg_type: str) -> str:
    parts: list[str] = []

    if msg_type == "share_chat":
        parts.append(f"[shared chat: {content_json.get('chat_id', '')}]")
    elif msg_type == "share_user":
        parts.append(f"[shared user: {content_json.get('user_id', '')}]")
    elif msg_type == "interactive":
        parts.extend(_extract_interactive_content(content_json))
    elif msg_type == "share_calendar_event":
        parts.append(f"[shared calendar event: {content_json.get('event_key', '')}]")
    elif msg_type == "system":
        parts.append("[system message]")
    elif msg_type == "merge_forward":
        parts.append("[merged forward messages]")

    return "\n".join(parts) if parts else f"[{msg_type}]"


def _extract_interactive_content(content: str | dict[str, Any]) -> list[str]:
    parts: list[str] = []

    if isinstance(content, str):
        try:
            parsed: Any = json.loads(content)
        except (json.JSONDecodeError, TypeError):
            return [content] if content.strip() else []
        if not isinstance(parsed, dict):
            return parts
        content = parsed

    if not isinstance(content, dict):
        return parts

    # user_dsl：卡片原始定义（渲染卡片的最佳文本来源）
    user_dsl = content.get("user_dsl")
    if isinstance(user_dsl, str) and user_dsl.strip():
        try:
            dsl = json.loads(user_dsl)
            dsl_object = _as_json_object(dsl)
            if dsl_object is not None:
                parts.extend(_extract_interactive_content(dsl_object))
                if parts:
                    return parts
        except (json.JSONDecodeError, TypeError):
            pass

    if "title" in content:
        title = content["title"]
        title_object = _as_json_object(title)
        if title_object is not None:
            title_content = title_object.get("content", "") or title_object.get("text", "")
            if title_content:
                parts.append(f"title: {title_content}")
        elif isinstance(title, str):
            parts.append(f"title: {title}")

    elements = content.get("elements")
    elements_list = _as_json_list(elements)
    if elements_list is not None:
        if elements_list and isinstance(elements_list[0], list):
            for row in elements_list:
                row_list = _as_json_list(row)
                if row_list is not None:
                    for element in row_list:
                        parts.extend(_extract_element_content(element))
        else:
            for element in elements_list:
                parts.extend(_extract_element_content(element))

    # Body elements（schema 2.0）
    body = content.get("body", {})
    body_object = _as_json_object(body)
    if body_object is not None:
        body_elements = _as_json_list(body_object.get("elements"))
        if body_elements is not None:
            for element in body_elements:
                parts.extend(_extract_element_content(element))

    card = content.get("card", {})
    card_object = _as_json_object(card)
    if card_object:
        parts.extend(_extract_interactive_content(card_object))

    header = content.get("header", {})
    header_object = _as_json_object(header)
    if header_object is not None:
        header_title = _as_json_object(header_object.get("title", {}))
        if header_title is not None:
            header_text = header_title.get("content", "") or header_title.get("text", "")
            if header_text:
                parts.append(f"title: {header_text}")

    return parts


def _extract_element_content(element: Any) -> list[str]:
    parts: list[str] = []

    element_object = _as_json_object(element)
    if element_object is None:
        return parts

    element = element_object

    tag = element.get("tag", "")

    if tag in ("markdown", "lark_md"):
        content = element.get("content", "")
        if content:
            parts.append(content)

    elif tag == "text":
        text = element.get("text", "")
        if isinstance(text, str) and text.strip():
            parts.append(text)

    elif tag == "div":
        text = element.get("text", {})
        text_object = _as_json_object(text)
        if text_object is not None:
            text_content = text_object.get("content", "") or text_object.get("text", "")
            if text_content:
                parts.append(text_content)
        elif isinstance(text, str):
            parts.append(text)
        for field in _as_json_list(element.get("fields")) or []:
            field_object = _as_json_object(field)
            if field_object is not None:
                field_text = _as_json_object(field_object.get("text", {}))
                if field_text is not None:
                    c = field_text.get("content", "")
                    if c:
                        parts.append(c)

    elif tag == "a":
        href = element.get("href", "")
        text = element.get("text", "")
        if href:
            parts.append(f"link: {href}")
        if text:
            parts.append(text)

    elif tag == "button":
        text = element.get("text", {})
        text_object = _as_json_object(text)
        if text_object is not None:
            c = text_object.get("content", "")
            if c:
                parts.append(c)
        multi_url: Any = element.get("multi_url") or {}
        multi_url_object = _as_json_object(multi_url)
        url = element.get("url", "") or (
            multi_url_object.get("url", "") if multi_url_object is not None else ""
        )
        if url:
            parts.append(f"link: {url}")

    elif tag == "img":
        alt = _as_json_object(element.get("alt", {}))
        parts.append(alt.get("content", "[image]") if alt is not None else "[image]")

    elif tag == "note":
        for ne in _as_json_list(element.get("elements")) or []:
            parts.extend(_extract_element_content(ne))

    elif tag == "column_set":
        for col in _as_json_list(element.get("columns")) or []:
            col_object = _as_json_object(col)
            if col_object is None:
                continue
            for ce in _as_json_list(col_object.get("elements")) or []:
                parts.extend(_extract_element_content(ce))

    elif tag == "plain_text":
        content = element.get("content", "")
        if content:
            parts.append(content)

    elif tag == "table":
        columns: list[tuple[str, str]] = []
        for column in _as_json_list(element.get("columns")) or []:
            column_object = _as_json_object(column)
            if column_object is None:
                continue
            name = column_object.get("name")
            if isinstance(name, str) and name:
                columns.append((name, str(column_object.get("display_name") or name)))
        rows = _as_json_list(element.get("rows")) or []
        if columns:
            parts.append(" | ".join(header for _, header in columns))
        if rows:
            for row in rows:
                row_object = _as_json_object(row)
                if row_object is None:
                    continue
                values: list[str] = []
                for name, _ in columns:
                    value = row_object.get(name)
                    if isinstance(value, list):
                        value = " ".join(
                            str(item).strip()
                            for item in cast(list[Any], value)
                            if item is not None
                        )
                    values.append("" if value is None else str(value).strip())
                row_text = " | ".join(values).strip()
                if row_text:
                    parts.append(row_text)

    else:
        for ne in _as_json_list(element.get("elements")) or []:
            parts.extend(_extract_element_content(ne))

    return parts


def _extract_post_content(content_json: dict[str, Any]) -> tuple[str, list[str]]:

    def _parse_block(block: dict[str, Any]) -> tuple[str | None, list[str]]:
        content = _as_json_list(block.get("content"))
        if content is None:
            return None, []
        texts: list[str] = []
        images: list[str] = []
        title = block.get("title")
        if isinstance(title, str) and title:
            texts.append(title)
        for row in content:
            row_items = _as_json_list(row)
            if row_items is None:
                continue
            for el in row_items:
                element = _as_json_object(el)
                if element is None:
                    continue
                tag = element.get("tag")
                if tag in ("text", "a"):
                    text = element.get("text", "")
                    if isinstance(text, str):
                        texts.append(text)
                elif tag == "at":
                    user = element.get("user_name", "user")
                    texts.append(f"@{user if isinstance(user, str) and user else 'user'}")
                elif tag == "code_block":
                    lang = element.get("language", "")
                    code_text = element.get("text", "")
                    if not isinstance(lang, str):
                        lang = ""
                    if not isinstance(code_text, str):
                        code_text = ""
                    texts.append(f"\n```{lang}\n{code_text}\n```\n")
                elif tag == "img" and isinstance((key := element.get("image_key")), str):
                    images.append(key)
        return (" ".join(texts).strip() or None), images

    root = content_json
    post = _as_json_object(root.get("post"))
    if post is not None:
        root = post

    if "content" in root:
        text, imgs = _parse_block(root)
        if text or imgs:
            return text or "", imgs

    for key in ("zh_cn", "en_us", "ja_jp"):
        if key in root:
            block = _as_json_object(root[key])
            if block is None:
                continue
            text, imgs = _parse_block(block)
            if text or imgs:
                return text or "", imgs
    for val in root.values():
        block = _as_json_object(val)
        if block is not None:
            text, imgs = _parse_block(block)
            if text or imgs:
                return text or "", imgs

    return "", []


def _extract_post_attachments(
    content_json: dict[str, Any],
) -> tuple[list[dict[str, Any]], list[str]]:
    """从飞书 post（富文本）消息中提取文件附件（Copied from nanobot）。

    返回 ``(files, folders)``：可用 ``file_key`` 的条目，以及文件夹名（``is_folder: true``）。
    """

    def _files_in(block: Any) -> tuple[list[dict[str, Any]], list[str]] | None:
        obj = _as_json_object(block)
        if obj is None or "files" not in obj:
            return None
        files: list[dict[str, Any]] = []
        folders: list[str] = []
        for item in _as_json_list(obj.get("files")) or []:
            entry = _as_json_object(item)
            if entry is None:
                continue
            if entry.get("is_folder") is True:
                name = entry.get("file_name")
                folders.append(name if isinstance(name, str) and name else "folder")
            elif isinstance(entry.get("file_key"), str) and entry["file_key"]:
                files.append(entry)
        return files, folders

    root = content_json
    post = _as_json_object(root.get("post"))
    if post is not None:
        root = post

    found = _files_in(root)
    if found is not None:
        return found

    for key in ("zh_cn", "en_us", "ja_jp"):
        found = _files_in(root.get(key))
        if found is not None:
            return found
    for val in root.values():
        found = _files_in(val)
        if found is not None:
            return found

    return [], []


# --- Markdown → 卡片 / post（Copied from nanobot FeishuChannel 类方法） ---

_TABLE_RE = re.compile(
    r"((?:^[ \t]*\|.+\|[ \t]*\n)(?:^[ \t]*\|[-:\s|]+\|[ \t]*\n)(?:^[ \t]*\|.+\|[ \t]*\n?)+)",
    re.MULTILINE,
)
_HEADING_RE = re.compile(r"^(#{1,6})\s+(.+)$", re.MULTILINE)
_CODE_BLOCK_RE = re.compile(r"(```[\s\S]*?```)", re.MULTILINE)
_MD_BOLD_RE = re.compile(r"\*\*(.+?)\*\*")
_MD_BOLD_UNDERSCORE_RE = re.compile(r"__(.+?)__")
_MD_ITALIC_RE = re.compile(r"(?<!\*)\*(?!\*)(.+?)(?<!\*)\*(?!\*)")
_MD_STRIKE_RE = re.compile(r"~~(.+?)~~")

_COMPLEX_MD_RE = re.compile(
    r"```"
    r"|^\|.+\|.*\n\s*\|[-:\s|]+\|"
    r"|^#{1,6}\s+",
    re.MULTILINE,
)
_SIMPLE_MD_RE = re.compile(
    r"\*\*.+?\*\*"
    r"|__.+?__"
    r"|(?<!\*)\*(?!\*)(.+?)(?<!\*)\*(?!\*)"
    r"|~~.+?~~",
    re.DOTALL,
)
_MD_LINK_RE = re.compile(r"\[([^\]]+)\]\((https?://[^\)]+)\)")
_LIST_RE = re.compile(r"^[\s]*[-*+]\s+", re.MULTILINE)
_OLIST_RE = re.compile(r"^[\s]*\d+\.\s+", re.MULTILINE)


def strip_md_formatting(text: str) -> str:
    """去掉 Markdown 标记以便纯文本展示（飞书表格单元格不支持 Markdown）。"""
    text = _MD_BOLD_RE.sub(r"\1", text)
    text = _MD_BOLD_UNDERSCORE_RE.sub(r"\1", text)
    text = _MD_ITALIC_RE.sub(r"\1", text)
    text = _MD_STRIKE_RE.sub(r"\1", text)
    return text


def parse_md_table(table_text: str) -> dict[str, Any] | None:
    """Markdown 表格 → 飞书表格元素。"""
    lines = [_line.strip() for _line in table_text.strip().split("\n") if _line.strip()]
    if len(lines) < 3:
        return None

    def split(_line: str) -> list[str]:
        return [c.strip() for c in _line.strip("|").split("|")]

    headers = [strip_md_formatting(h) for h in split(lines[0])]
    rows = [[strip_md_formatting(c) for c in split(_line)] for _line in lines[2:]]
    columns = [
        {"tag": "column", "name": f"c{i}", "display_name": h, "width": "auto"}
        for i, h in enumerate(headers)
    ]
    return {
        "tag": "table",
        "page_size": len(rows) + 1,
        "columns": columns,
        "rows": [
            {f"c{i}": r[i] if i < len(r) else "" for i in range(len(headers))} for r in rows
        ],
    }


def _protect_code_blocks(content: str) -> tuple[str, list[str]]:
    code_blocks: list[str] = []
    protected = content
    for m in _CODE_BLOCK_RE.finditer(content):
        code_blocks.append(m.group(1))
        protected = protected.replace(m.group(1), f"\x00CODE{len(code_blocks) - 1}\x00", 1)
    return protected, code_blocks


def _restore_code_blocks(elements: list[dict[str, Any]], code_blocks: list[str]) -> None:
    for i, cb in enumerate(code_blocks):
        for el in elements:
            if el.get("tag") == "markdown":
                el["content"] = el["content"].replace(f"\x00CODE{i}\x00", cb)


def split_headings(content: str) -> list[dict[str, Any]]:
    protected, code_blocks = _protect_code_blocks(content)

    elements: list[dict[str, Any]] = []
    last_end = 0
    for m in _HEADING_RE.finditer(protected):
        before = protected[last_end : m.start()].strip()
        if before:
            elements.append({"tag": "markdown", "content": before})
        text = strip_md_formatting(m.group(2).strip())
        display_text = f"**{text}**" if text else ""
        elements.append(
            {
                "tag": "div",
                "text": {
                    "tag": "lark_md",
                    "content": display_text,
                },
            }
        )
        last_end = m.end()
    remaining = protected[last_end:].strip()
    if remaining:
        elements.append({"tag": "markdown", "content": remaining})

    _restore_code_blocks(elements, code_blocks)

    return elements or [{"tag": "markdown", "content": content}]


def build_card_elements(content: str) -> list[dict[str, Any]]:
    protected, code_blocks = _protect_code_blocks(content)

    elements: list[dict[str, Any]] = []
    last_end = 0
    for m in _TABLE_RE.finditer(protected):
        before = protected[last_end : m.start()]
        if before.strip():
            elements.extend(split_headings(before))
        elements.append(
            parse_md_table(m.group(1)) or {"tag": "markdown", "content": m.group(1)}
        )
        last_end = m.end()
    remaining = protected[last_end:]
    if remaining.strip():
        elements.extend(split_headings(remaining))

    _restore_code_blocks(elements, code_blocks)

    return elements or [{"tag": "markdown", "content": content}]


def split_elements_by_table_limit(
    elements: list[dict[str, Any]], max_tables: int = 1
) -> list[list[dict[str, Any]]]:
    """按最多 *max_tables* 个表格元素切分卡片元素（飞书每张卡片限一个表格，API 错误 11310）。"""
    if not elements:
        return [[]]
    groups: list[list[dict[str, Any]]] = []
    current: list[dict[str, Any]] = []
    table_count = 0
    for el in elements:
        if el.get("tag") == "table":
            if table_count >= max_tables:
                if current:
                    groups.append(current)
                current = []
                table_count = 0
            current.append(el)
            table_count += 1
        else:
            current.append(el)
    if current:
        groups.append(current)
    return groups or [[]]


def detect_msg_format(content: str) -> str:
    """为 *content* 选择最合适的飞书消息格式：``text`` / ``post`` / ``interactive``。"""
    stripped = content.strip()

    if _COMPLEX_MD_RE.search(stripped):
        return "interactive"

    if len(stripped) > _POST_MAX_LEN:
        return "interactive"

    # 粗体 / 斜体 / 删除线 → 卡片（post 无法渲染）
    if _SIMPLE_MD_RE.search(stripped):
        return "interactive"

    # 列表项 → 卡片（post 无法很好地渲染列表符号）
    if _LIST_RE.search(stripped) or _OLIST_RE.search(stripped):
        return "interactive"

    # 链接 → post（支持 <a> 标签）
    if _MD_LINK_RE.search(stripped):
        return "post"

    if len(stripped) <= _TEXT_MAX_LEN:
        return "text"

    return "post"


def markdown_to_post(content: str) -> str:
    """Markdown → 飞书 post 消息 JSON：``[text](url)`` 转为 ``a`` 标签，每行一个段落。"""
    lines = content.strip().split("\n")
    paragraphs: list[list[dict[str, Any]]] = []

    for line in lines:
        elements: list[dict[str, Any]] = []
        last_end = 0

        for m in _MD_LINK_RE.finditer(line):
            before = line[last_end : m.start()]
            if before:
                elements.append({"tag": "text", "text": before})
            elements.append(
                {
                    "tag": "a",
                    "text": m.group(1),
                    "href": m.group(2),
                }
            )
            last_end = m.end()

        remaining = line[last_end:]
        if remaining:
            elements.append({"tag": "text", "text": remaining})

        if not elements:
            elements.append({"tag": "text", "text": ""})

        paragraphs.append(elements)

    post_body = {
        "zh_cn": {
            "content": paragraphs,
        }
    }
    return json.dumps(post_body, ensure_ascii=False)


def fallback_text_chunks(text: str, limit: int = 3500) -> list[str]:
    """按换行优先切分长文本，避免超过飞书单条消息长度。"""
    text = text.strip()
    if not text:
        return []
    chunks: list[str] = []
    remaining = text
    while remaining:
        if len(remaining) <= limit:
            chunks.append(remaining)
            break
        split_at = remaining.rfind("\n", 0, limit)
        if split_at < limit // 2:
            split_at = limit
        chunks.append(remaining[:split_at].strip())
        remaining = remaining[split_at:].strip()
    return [chunk for chunk in chunks if chunk]


def resolve_mentions(text: str, mentions: list[dict[str, Any]] | None) -> str:
    """把 ``@_user_n`` 占位符替换为真实的提及信息（Copied from nanobot ``_resolve_mentions``）。"""
    if not mentions or not text:
        return text

    for mention in mentions:
        key = mention.get("key") or None
        if not key:
            continue
        # 飞书占位符是 @_user_1 这样的编号键；紧邻标点的提及也要有效，且不能误匹配 @_user_10。
        pattern = rf"{re.escape(str(key))}(?![A-Za-z0-9_])"
        if not re.search(pattern, text):
            continue

        user_id_obj = _as_json_object(mention.get("id")) or {}
        if not user_id_obj:
            continue

        open_id = user_id_obj.get("open_id")
        user_id = user_id_obj.get("user_id")
        name = mention.get("name") or key

        if open_id and user_id:
            replacement = f"@{name} ({open_id}, user id: {user_id})"
        elif open_id:
            replacement = f"@{name} ({open_id})"
        else:
            replacement = f"@{name}"

        text = re.sub(pattern, replacement, text)

    return text


def is_bot_mention_event(mention: dict[str, Any], bot_open_id: str) -> bool:
    mid = _as_json_object(mention.get("id")) or {}
    if not mid:
        return False
    mention_open_id = mid.get("open_id") or ""
    if bot_open_id:
        return mention_open_id == bot_open_id
    return not mid.get("user_id") and str(mention_open_id).startswith("ou_")


def strip_leading_bot_mention(
    text: str, mentions: list[dict[str, Any]] | None, bot_open_id: str
) -> str:
    """去掉群消息开头对机器人的 @（Copied from nanobot ``_strip_leading_bot_mention``）。"""
    if not mentions or not text:
        return text

    candidate = text.lstrip()
    for mention in mentions:
        key = mention.get("key") or ""
        if not key or not re.match(rf"{re.escape(str(key))}(?![A-Za-z0-9_])", candidate):
            continue
        if not is_bot_mention_event(mention, bot_open_id):
            continue

        stripped = candidate[len(str(key)) :].strip()
        return stripped or text

    return text


class FeishuChannel(BaseChannel):
    """飞书适配器。``parse_inbound`` 接收 ``im.message.receive_v1`` 事件的字典形态。"""

    name = "feishu"
    display_name = "Feishu / Lark"

    def __init__(self, bot_open_id: str = "", topic_isolation: bool = False, **kwargs: Any) -> None:
        super().__init__(**kwargs)
        self._bot_open_id = bot_open_id
        self.topic_isolation = topic_isolation
        self._processed_message_ids: OrderedDict[str, None] = OrderedDict()

    def _is_bot_mentioned(self, message: dict[str, Any]) -> bool:
        raw_content = message.get("content") or ""
        if "@_all" in str(raw_content):
            return True
        for mention in cast(list[Any], message.get("mentions") or []):
            if isinstance(mention, dict) and is_bot_mention_event(mention, self._bot_open_id):
                return True
        return False

    def _is_group_message_for_bot(self, message: dict[str, Any], group_policy: str) -> bool:
        if group_policy == "open":
            return True
        return self._is_bot_mentioned(message)

    def parse_inbound(self, raw: dict[str, Any]) -> InboundMessage | None:
        """Copied from nanobot ``_on_message``：校验路由字段、去重、按 msg_type 抽取文本。"""
        event = _as_json_object(raw.get("event")) or {}
        message = _as_json_object(event.get("message"))
        sender = _as_json_object(event.get("sender"))
        if not message or not sender:
            return None

        if sender.get("sender_type") == "bot":
            return None

        sender_id_obj = _as_json_object(sender.get("sender_id")) or {}
        sender_id = sender_id_obj.get("open_id") if sender_id_obj else "unknown"
        chat_id = message.get("chat_id")
        chat_type = message.get("chat_type")
        msg_type = message.get("message_type")
        message_id = message.get("message_id")
        if not all(isinstance(value, str) and value for value in (
            message_id, sender_id, chat_id, chat_type, msg_type,
        )):
            return None
        message_id = cast(str, message_id)
        sender_id = cast(str, sender_id)
        chat_id = cast(str, chat_id)
        chat_type = cast(str, chat_type)
        msg_type = cast(str, msg_type)

        group_policy = self.credentials.group_policy
        if chat_type == "group" and not self._is_group_message_for_bot(message, group_policy):
            return None

        if message_id in self._processed_message_ids:
            return None
        self._processed_message_ids[message_id] = None
        while len(self._processed_message_ids) > 1000:
            self._processed_message_ids.popitem(last=False)

        if not self.is_allowed(sender_id):
            return None

        content_parts: list[str] = []
        media: list[str] = []

        raw_content = message.get("content") if isinstance(message.get("content"), str) else ""
        content_json: dict[str, Any] = {}
        try:
            content_json = _as_json_object(json.loads(raw_content)) or {} if raw_content else {}
        except json.JSONDecodeError:
            content_json = {}

        mentions = [m for m in cast(list[Any], message.get("mentions") or []) if isinstance(m, dict)]

        if msg_type == "text":
            text = content_json.get("text", "")
            if isinstance(text, str) and text:
                text = strip_leading_bot_mention(text, mentions, self._bot_open_id)
                text = resolve_mentions(text, mentions)
                content_parts.append(text)

        elif msg_type == "post":
            text, image_keys = _extract_post_content(content_json)
            if text:
                content_parts.append(text)
            for img_key in image_keys:
                media.append(f"feishu-image:{img_key}")
            post_files, post_folders = _extract_post_attachments(content_json)
            for folder_name in post_folders:
                content_parts.append(
                    f"[folder: {folder_name} — folder attachments cannot be downloaded; "
                    "ask the user to send a zip archive]"
                )
            for entry in post_files:
                media.append(f"feishu-file:{entry['file_key']}")

        elif msg_type in ("image", "audio", "file", "media"):
            key = content_json.get("image_key") or content_json.get("file_key")
            if isinstance(key, str) and key:
                media.append(f"feishu-{msg_type}:{key}")
            content_parts.append(MSG_TYPE_MAP.get(msg_type, f"[{msg_type}]"))

        elif msg_type in (
            "share_chat",
            "share_user",
            "interactive",
            "share_calendar_event",
            "system",
            "merge_forward",
        ):
            text = _extract_share_card_content(content_json, msg_type)
            if text:
                content_parts.append(text)

        else:
            content_parts.append(MSG_TYPE_MAP.get(msg_type, f"[{msg_type}]"))

        content = "\n".join(content_parts) if content_parts else ""

        if not content and not media:
            return None

        root_id = message.get("root_id")
        thread_id = message.get("thread_id")
        if chat_type == "group":
            if self.topic_isolation:
                session_key = f"{self.name}:{chat_id}:{root_id if isinstance(root_id, str) and root_id else message_id}"
            else:
                session_key = f"{self.name}:{chat_id}"
        else:
            session_key = None

        reply_to = chat_id if chat_type == "group" else sender_id
        return InboundMessage(
            channel=self.name,
            sender_id=sender_id,
            chat_id=str(reply_to),
            content=content,
            media=media,
            metadata={
                "message_id": message_id,
                "chat_type": chat_type,
                "msg_type": msg_type,
                "parent_id": message.get("parent_id") if isinstance(message.get("parent_id"), str) else None,
                "root_id": root_id if isinstance(root_id, str) else None,
                "thread_id": thread_id if isinstance(thread_id, str) else None,
            },
            session_key_override=session_key,
        )

    def render_outbound(self, msg: OutboundMessage) -> list[dict[str, Any]]:
        """Copied from nanobot ``send``：``oc_`` 开头用 ``chat_id``，否则用 ``open_id``；按格式组装请求体。"""
        if not msg.content or not msg.content.strip():
            raise DeliveryRejectedError("feishu: empty message")
        receive_id_type = "chat_id" if msg.chat_id.startswith("oc_") else "open_id"

        fmt = msg.metadata.get("force_format") or detect_msg_format(msg.content)
        payloads: list[dict[str, Any]] = []
        body: dict[str, Any] = {"receive_id_type": receive_id_type, "receive_id": msg.chat_id}
        if msg.reply_to:
            body["reply_to"] = msg.reply_to

        if fmt == "text":
            payloads.append({**body, "msg_type": "text", "content": json.dumps(
                {"text": msg.content.strip()}, ensure_ascii=False)})
        elif fmt == "post":
            payloads.append({**body, "msg_type": "post", "content": markdown_to_post(msg.content)})
        else:
            elements = build_card_elements(msg.content)
            for chunk in split_elements_by_table_limit(elements):
                card = {"config": {"wide_screen_mode": True}, "elements": chunk}
                payloads.append({**body, "msg_type": "interactive", "content": json.dumps(
                    card, ensure_ascii=False)})
        return payloads


__all__ = [
    "MSG_TYPE_MAP",
    "FeishuChannel",
    "build_card_elements",
    "detect_msg_format",
    "fallback_text_chunks",
    "markdown_to_post",
    "parse_md_table",
    "resolve_mentions",
    "split_elements_by_table_limit",
    "split_headings",
    "strip_leading_bot_mention",
    "strip_md_formatting",
]
