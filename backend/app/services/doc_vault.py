"""Document-to-Plan Vault (MarkItDown + PageIndex), Obsidian export, Flomo push & automation blueprints (GoalRoute 4.0 B9).

Zero external packages beyond Python 3.12 standard library + existing httpx/SQLAlchemy/FastAPI.
Capabilities:
1. ``import_document_to_vault``: Pure-stdlib ``.docx`` (``zipfile`` + ``xml.etree.ElementTree``),
   ``.md``, ``.markdown``, ``.txt`` parser with multi-layer zip-bomb & XXE defenses,
   PageIndex outline tree, cognitive-twin-calibrated staged plan draft, SM-2 flashcards,
   optional transactional Goal/Stage/Task/GoalAudit creation, and idempotent ReviewCard save.
2. ``export_obsidian_vault``: Read-only user-scoped Obsidian / SiYuan exporter supporting
   both ``markdown`` JSON payload and in-memory ``zip`` archive (``00-总览看板.md``,
   ``01-目标路线/``, ``02-个人方法卡/``, ``03-每日复盘模板.md``) with YAML frontmatter,
   ``[[wikilinks]]``, personal ``SKILL.md`` cards, and valid ``mermaid gantt``.
3. ``push_flomo_memo``: Strict ``https://flomoapp.com/iwh/...`` whitelist-validated Flomo
   webhook push with zero hardcoded secrets and zero secret leakage in error messages.
4. ``build_automation_blueprints``: Header-injection-safe dynamic ``baseUrl`` extraction and
   ready-to-copy OpenClaw SKILL.md, Cherry Studio MCP JSON, n8n workflow JSON, and iOS Shortcut guide.
"""

from __future__ import annotations

import base64
import binascii
import io
import ipaddress
import json
import math
import re
import time
import xml.etree.ElementTree as ET
import zipfile
import zlib
from collections import defaultdict
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta
from pathlib import PurePosixPath
from typing import Any, Literal
from urllib.parse import urlsplit

import httpx
from fastapi import Request
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.errors import ApiError
from app.models.agent_memory import PersonalSkill
from app.models.channels_telemetry import ReviewCard
from app.models.entities import ExecutionLog, Goal, GoalAudit, Stage, Task, User
from app.services.cognitive_twin import build_cognitive_profile, resolve_user_zone
from app.services.integrations.telemetry_inbox import resolve_owned_goal
from app.services.memory import sm2

# ---------------------------------------------------------------------------
# Constants & Security Limits
# ---------------------------------------------------------------------------

ALLOWED_DOCUMENT_EXTENSIONS = frozenset({".docx", ".md", ".markdown", ".txt"})

MAX_DOCUMENT_BYTES = 5 * 1024 * 1024  # 5 MiB raw / decompressed hard cap
MAX_BASE64_CHARS = 7_000_000  # pre-decode base64 ceiling (~5.25 MiB decoded)
MAX_RAW_TEXT_CHARS = 500_000
MAX_DOCX_ENTRIES = 200
MAX_DOCX_COMPRESSION_RATIO = 100.0
DOCX_RATIO_CHECK_THRESHOLD = 1 * 1024 * 1024  # 1 MiB
DOCX_STREAM_CHUNK_SIZE = 65_536

FLOMO_TIMEOUT_SECONDS = 5.0
_FLOMO_PATH_RE = re.compile(r"^/iwh/[A-Za-z0-9_=-]{1,64}/[A-Za-z0-9_-]{8,128}/?$")

_XML_DTD_ENTITY_BYTES_RE = re.compile(rb"<!\s*(?:DOCTYPE|ENTITY)\b", re.IGNORECASE)
_DATA_URI_PREFIX_RE = re.compile(r"^data:[^;,]{0,128};base64,", re.IGNORECASE)

_MD_HEADING_RE = re.compile(r"^(#{1,6})\s+(.+?)\s*#*$")
_PLAIN_SECTION_RE = re.compile(
    r"^(?:第[一二三四五六七八九十百0-9]+[章节部分篇]|[一二三四五六七八九十]+[、.．]|[0-9]+(?:\.[0-9]+){0,2}[、.．\s])\s*\S+"
)
_WORD_HEADING_STYLE_RE = re.compile(
    r"^(?:heading\s*([1-6])|标题\s*([1-6])|title|标题|subtitle|副标题)$",
    re.IGNORECASE,
)

_HOSTNAME_RE = re.compile(
    r"^[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?"
    r"(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)*$"
)
_UNSAFE_URL_CHARS_RE = re.compile(r'[\x00-\x20\x7f"\'`<>\\;${}]')
_SAFE_FILENAME_STRIP_RE = re.compile(r'[<>:"/\\|?*\x00-\x1f\x7f]+')

DEFAULT_SAFE_BASE_URL = "http://localhost:8000"

DocumentFormat = Literal["docx", "markdown", "txt"]


@dataclass
class _OutlineNode:
    id: str
    level: int
    title: str
    line_number: int
    body_lines: list[str]
    children_count: int = 0


# ---------------------------------------------------------------------------
# Generic Text & Date Helpers
# ---------------------------------------------------------------------------


def _ensure_utc(value: datetime) -> datetime:
    if value.tzinfo is None:
        return value.replace(tzinfo=UTC)
    return value.astimezone(UTC)


def _user_today(user: User, now: datetime | None = None) -> date:
    zone = resolve_user_zone(user.timezone)
    current = _ensure_utc(now) if now is not None else datetime.now(UTC)
    return current.astimezone(zone).date()


def _clamp_str(text: str, max_len: int) -> str:
    cleaned = text.strip()
    if len(cleaned) <= max_len:
        return cleaned
    return cleaned[: max(1, max_len - 1)].rstrip() + "…"


def _collapse_ws(text: str) -> str:
    return re.sub(r"\s+", " ", text).strip()


def _yaml_quote(value: str) -> str:
    return json.dumps(value, ensure_ascii=False)


def _sanitize_vault_filename(raw: str, *, fallback: str = "untitled") -> str:
    cleaned = raw.replace("..", "").strip()
    cleaned = _SAFE_FILENAME_STRIP_RE.sub("-", cleaned)
    cleaned = re.sub(r"\s+", "-", cleaned)
    cleaned = re.sub(r"-{2,}", "-", cleaned).strip(".- ")
    if not cleaned:
        return fallback
    return cleaned[:64]


def _sanitize_mermaid_label(raw: str, *, fallback: str = "任务") -> str:
    cleaned = raw.replace("\r", " ").replace("\n", " ").replace("`", "")
    cleaned = cleaned.replace(":", "：").replace(";", "；").replace("#", "")
    cleaned = _collapse_ws(cleaned)
    if not cleaned:
        return fallback
    return cleaned[:48]


def _local_xml_tag(tag: str) -> str:
    if "}" in tag:
        return tag.rsplit("}", 1)[1]
    return tag


# ---------------------------------------------------------------------------
# 1. MarkItDown + PageIndex Document Importer (B9 #8)
# ---------------------------------------------------------------------------


def _normalize_document_filename(raw_filename: str) -> tuple[str, str]:
    """Return ``(safe_display_filename, lower_extension)``."""

    normalized = raw_filename.strip().replace("\\", "/")
    if not normalized or "\x00" in normalized:
        raise ApiError(422, "INVALID_REQUEST", "Invalid document filename.")
    basename = PurePosixPath(normalized).name
    if not basename or basename in (".", "..") or basename.startswith("."):
        raise ApiError(422, "INVALID_REQUEST", "Invalid document filename.")
    ext = PurePosixPath(basename).suffix.lower()
    return basename[:255], ext


def _decode_base64_payload(content_base64: str) -> bytes:
    stripped = content_base64.strip()
    if not stripped:
        raise ApiError(422, "INVALID_REQUEST", "contentBase64 cannot be empty.")

    prefix_match = _DATA_URI_PREFIX_RE.match(stripped)
    if prefix_match is not None:
        stripped = stripped[prefix_match.end() :]

    if len(stripped) > MAX_BASE64_CHARS:
        raise ApiError(
            422,
            "DOCUMENT_TOO_LARGE",
            "Encoded document exceeds the 5MB size limit.",
        )

    compact = re.sub(r"[\r\n\t ]+", "", stripped)
    if not compact:
        raise ApiError(422, "INVALID_REQUEST", "contentBase64 cannot be empty.")
    if len(compact) > MAX_BASE64_CHARS:
        raise ApiError(
            422,
            "DOCUMENT_TOO_LARGE",
            "Encoded document exceeds the 5MB size limit.",
        )

    try:
        raw_bytes = base64.b64decode(compact, validate=True)
    except (binascii.Error, ValueError) as exc:
        raise ApiError(422, "INVALID_REQUEST", "Invalid base64 document content.") from exc

    if not raw_bytes:
        raise ApiError(422, "INVALID_REQUEST", "Decoded document content is empty.")
    if len(raw_bytes) > MAX_DOCUMENT_BYTES:
        raise ApiError(
            422,
            "DOCUMENT_TOO_LARGE",
            "Decoded document exceeds the 5MB size limit.",
        )
    return raw_bytes


def _extract_safe_docx_xml(raw_bytes: bytes) -> bytes:
    """Safely extract ``word/document.xml`` with multi-layer zip-bomb & XXE defenses."""

    try:
        zf = zipfile.ZipFile(io.BytesIO(raw_bytes), mode="r")
    except (zipfile.BadZipFile, zipfile.LargeZipFile, zlib.error, ValueError, OSError) as exc:
        raise ApiError(422, "INVALID_REQUEST", "Invalid or corrupted .docx archive.") from exc

    with zf:
        infos = zf.infolist()
        if not infos:
            raise ApiError(422, "INVALID_REQUEST", "Empty .docx archive.")
        if len(infos) > MAX_DOCX_ENTRIES:
            raise ApiError(
                422,
                "DOCUMENT_TOO_LARGE",
                f".docx archive contains too many entries (limit: {MAX_DOCX_ENTRIES}).",
            )

        declared_total = 0
        doc_info: zipfile.ZipInfo | None = None
        for info in infos:
            entry_name = info.filename
            if (
                not entry_name
                or "\x00" in entry_name
                or entry_name.startswith(("/", "\\"))
                or ".." in PurePosixPath(entry_name.replace("\\", "/")).parts
            ):
                raise ApiError(
                    422,
                    "INVALID_REQUEST",
                    "Unsafe file path detected inside .docx archive.",
                )
            if info.file_size < 0 or info.file_size > MAX_DOCUMENT_BYTES:
                raise ApiError(
                    422,
                    "DOCUMENT_TOO_LARGE",
                    ".docx entry exceeds the 5MB uncompressed size limit.",
                )
            declared_total += info.file_size
            if declared_total > MAX_DOCUMENT_BYTES:
                raise ApiError(
                    422,
                    "DOCUMENT_TOO_LARGE",
                    "Total uncompressed .docx size exceeds the 5MB limit.",
                )
            if info.file_size > DOCX_RATIO_CHECK_THRESHOLD:
                denom = max(1, info.compress_size)
                if (info.file_size / denom) > MAX_DOCX_COMPRESSION_RATIO:
                    raise ApiError(
                        422,
                        "DOCUMENT_TOO_LARGE",
                        "Suspicious zip compression ratio detected in .docx archive.",
                    )
            if entry_name == "word/document.xml":
                doc_info = info

        if doc_info is None:
            raise ApiError(
                422,
                "INVALID_REQUEST",
                ".docx archive is missing word/document.xml.",
            )

        buffer = bytearray()
        actual_bytes = 0
        compress_denom = max(1, doc_info.compress_size)
        try:
            with zf.open(doc_info, mode="r") as stream:
                while True:
                    chunk = stream.read(DOCX_STREAM_CHUNK_SIZE)
                    if not chunk:
                        break
                    actual_bytes += len(chunk)
                    if actual_bytes > MAX_DOCUMENT_BYTES:
                        raise ApiError(
                            422,
                            "DOCUMENT_TOO_LARGE",
                            "Decompressed word/document.xml exceeds the 5MB limit.",
                        )
                    if (
                        actual_bytes > DOCX_RATIO_CHECK_THRESHOLD
                        and (actual_bytes / compress_denom) > MAX_DOCX_COMPRESSION_RATIO
                    ):
                        raise ApiError(
                            422,
                            "DOCUMENT_TOO_LARGE",
                            "Suspicious zip compression ratio detected during decompression.",
                        )
                    buffer.extend(chunk)
        except ApiError:
            raise
        except (zipfile.BadZipFile, zlib.error, RuntimeError, EOFError, OSError) as exc:
            raise ApiError(
                422,
                "INVALID_REQUEST",
                "Failed to decompress word/document.xml from .docx archive.",
            ) from exc

    xml_bytes = bytes(buffer)
    if not xml_bytes.strip():
        raise ApiError(422, "INVALID_REQUEST", "word/document.xml is empty.")

    # Pre-parse XXE / DTD / Entity-expansion defense (covers UTF-8, UTF-16LE/BE, UTF-32LE/BE).
    if _XML_DTD_ENTITY_BYTES_RE.search(xml_bytes) is not None:
        raise ApiError(
            422,
            "INVALID_REQUEST",
            "XML DOCTYPE/ENTITY declarations are not permitted in .docx files.",
        )
    if b"\x00" in xml_bytes:
        collapsed = xml_bytes.replace(b"\x00", b"")
        if _XML_DTD_ENTITY_BYTES_RE.search(collapsed) is not None:
            raise ApiError(
                422,
                "INVALID_REQUEST",
                "XML DOCTYPE/ENTITY declarations are not permitted in .docx files.",
            )

    return xml_bytes


def _attr_by_local_name(elem: ET.Element, target_local: str) -> str | None:
    for key, val in elem.attrib.items():
        if _local_xml_tag(key) == target_local:
            return val
    return None


def _heading_level_from_paragraph(p_elem: ET.Element) -> tuple[int | None, bool]:
    """Inspect ``<w:pPr>`` and return ``(heading_level_1_to_6 | None, is_list_item)``."""

    level: int | None = None
    is_list = False
    for child in p_elem:
        if _local_xml_tag(child.tag) != "pPr":
            continue
        for prop in child:
            tag = _local_xml_tag(prop.tag)
            if tag == "pStyle":
                style_val = (_attr_by_local_name(prop, "val") or "").strip()
                match = _WORD_HEADING_STYLE_RE.fullmatch(style_val)
                if match is not None:
                    digits = match.group(1) or match.group(2)
                    if digits is not None:
                        level = int(digits)
                    elif style_val.lower() in ("title", "标题"):
                        level = 1
                    else:
                        level = 2
            elif tag == "outlineLvl" and level is None:
                raw_lvl = (_attr_by_local_name(prop, "val") or "").strip()
                if raw_lvl.isdigit():
                    parsed_lvl = int(raw_lvl)
                    if 0 <= parsed_lvl <= 5:
                        level = parsed_lvl + 1
            elif tag == "numPr":
                is_list = True
    return level, is_list


def _extract_paragraph_text(p_elem: ET.Element) -> str:
    parts: list[str] = []
    for node in p_elem.iter():
        tag = _local_xml_tag(node.tag)
        if tag == "t" and node.text:
            parts.append(node.text)
        elif tag == "tab":
            parts.append(" ")
        elif tag in ("br", "cr"):
            parts.append("\n")
    joined = "".join(parts)
    lines = [re.sub(r"[ \t]+", " ", line).strip() for line in joined.splitlines()]
    return "\n".join(line for line in lines if line).strip()


def _extract_table_markdown(tbl_elem: ET.Element) -> list[str]:
    rows: list[list[str]] = []
    for tr in tbl_elem:
        if _local_xml_tag(tr.tag) != "tr":
            continue
        cells: list[str] = []
        for tc in tr:
            if _local_xml_tag(tc.tag) != "tc":
                continue
            cell_parts: list[str] = []
            for p in tc:
                if _local_xml_tag(p.tag) == "p":
                    txt = _extract_paragraph_text(p)
                    if txt:
                        cell_parts.append(txt.replace("\n", " "))
            cell_text = " ".join(cell_parts).replace("|", "\\|").strip()
            cells.append(cell_text)
        if cells and any(cell for cell in cells):
            rows.append(cells)

    if not rows:
        return []
    width = max(len(r) for r in rows)
    normalized_rows = [r + [""] * (width - len(r)) for r in rows]
    md_lines = [
        "| " + " | ".join(normalized_rows[0]) + " |",
        "| " + " | ".join("---" for _ in range(width)) + " |",
    ]
    for row in normalized_rows[1:]:
        md_lines.append("| " + " | ".join(row) + " |")
    return md_lines


def _convert_docx_xml_to_markdown(xml_bytes: bytes) -> str:
    try:
        root = ET.fromstring(xml_bytes)
    except (ET.ParseError, UnicodeDecodeError, ValueError) as exc:
        raise ApiError(422, "INVALID_REQUEST", "Malformed XML inside .docx archive.") from exc

    body: ET.Element | None = None
    for child in root:
        if _local_xml_tag(child.tag) == "body":
            body = child
            break
    if body is None:
        body = root

    blocks: list[str] = []
    for elem in body:
        tag = _local_xml_tag(elem.tag)
        if tag == "p":
            text = _extract_paragraph_text(elem)
            if not text:
                continue
            heading_level, is_list = _heading_level_from_paragraph(elem)
            if heading_level is not None:
                single_line = _collapse_ws(text)
                blocks.append(f"{'#' * heading_level} {single_line}")
            elif is_list:
                single_line = _collapse_ws(text)
                blocks.append(f"- {single_line}")
            else:
                blocks.append(text)
        elif tag == "tbl":
            table_lines = _extract_table_markdown(elem)
            if table_lines:
                blocks.append("\n".join(table_lines))

    return "\n\n".join(blocks).strip()


def _normalize_plain_text_to_markdown(text: str, *, ext: str) -> str:
    normalized = text.replace("\x00", "").replace("\r\n", "\n").replace("\r", "\n").strip()
    if not normalized:
        return ""
    if ext in (".md", ".markdown") or _MD_HEADING_RE.search(normalized):
        return normalized

    # For plain .txt without markdown headings, lightly promote structured numbered headings.
    out_lines: list[str] = []
    for line in normalized.split("\n"):
        stripped = line.strip()
        if (
            stripped
            and len(stripped) <= 60
            and _PLAIN_SECTION_RE.match(stripped) is not None
            and not stripped.endswith(("。", ".", "；", ";"))
        ):
            out_lines.append(f"## {stripped}")
        else:
            out_lines.append(line.rstrip())
    return "\n".join(out_lines).strip()


def _extract_pageindex_outline(markdown: str, fallback_title: str) -> list[_OutlineNode]:
    lines = markdown.split("\n")
    nodes: list[_OutlineNode] = []
    in_fence = False

    for idx, raw_line in enumerate(lines, start=1):
        stripped = raw_line.strip()
        if stripped.startswith("```"):
            in_fence = not in_fence
            if nodes:
                nodes[-1].body_lines.append(raw_line)
            continue
        if not in_fence:
            match = _MD_HEADING_RE.match(stripped)
            if match is not None:
                level = len(match.group(1))
                title = _collapse_ws(match.group(2))
                if title:
                    nodes.append(
                        _OutlineNode(
                            id=f"sec-{len(nodes) + 1}",
                            level=level,
                            title=_clamp_str(title, 160),
                            line_number=idx,
                            body_lines=[],
                        )
                    )
                    continue
        if nodes and stripped:
            nodes[-1].body_lines.append(stripped)

    if not nodes:
        paragraphs = [p.strip() for p in re.split(r"\n{2,}", markdown) if p.strip()]
        if not paragraphs:
            nodes.append(
                _OutlineNode(
                    id="sec-1",
                    level=1,
                    title=_clamp_str(fallback_title, 160),
                    line_number=1,
                    body_lines=[],
                )
            )
        else:
            current_line = 1
            for p_idx, para in enumerate(paragraphs[:8], start=1):
                first_line = _collapse_ws(para.splitlines()[0])
                title = _clamp_str(first_line, 64) if p_idx > 1 else _clamp_str(fallback_title, 100)
                nodes.append(
                    _OutlineNode(
                        id=f"sec-{p_idx}",
                        level=1 if p_idx == 1 else 2,
                        title=title,
                        line_number=current_line,
                        body_lines=[line.strip() for line in para.splitlines() if line.strip()],
                    )
                )
                current_line += para.count("\n") + 2

    # Compute direct children counts via monotonic level stack.
    stack: list[_OutlineNode] = []
    for node in nodes:
        while stack and stack[-1].level >= node.level:
            stack.pop()
        if stack:
            stack[-1].children_count += 1
        stack.append(node)

    return nodes


def _outline_summary(node: _OutlineNode) -> str:
    usable: list[str] = []
    for line in node.body_lines:
        clean = line.strip()
        if not clean or clean.startswith("```") or set(clean) <= {"|", "-", " ", ":"}:
            continue
        clean = re.sub(r"^[-*+]\s+", "", clean)
        clean = re.sub(r"^\|(.+)\|$", lambda m: " / ".join(c.strip() for c in m.group(1).split("|") if c.strip()), clean)
        if clean:
            usable.append(clean)
        if sum(len(x) for x in usable) >= 180:
            break
    if not usable:
        return f"围绕「{node.title}」梳理核心要点并拆解可执行动作。"
    return _clamp_str(" ".join(usable), 180)


def _calibrate_minutes(base_minutes: int, optimism_ratio: float) -> int:
    clamped_ratio = max(0.75, min(2.0, float(optimism_ratio)))
    raw = int(round((base_minutes * clamped_ratio) / 5.0) * 5)
    return max(15, min(180, raw))


def _build_plan_stages(
    outline: list[_OutlineNode],
    *,
    fallback_title: str,
    weekly_available_minutes: int,
    optimism_ratio: float,
    today: date,
) -> list[dict[str, Any]]:
    """Build cognitive-twin-calibrated staged tasks from the PageIndex outline."""

    # Group outline into top-level sections + sub-items.
    groups: list[tuple[str, list[_OutlineNode]]] = []
    if len(outline) == 1:
        root = outline[0]
        groups.append((root.title, [root]))
    else:
        min_level = min(node.level for node in outline)
        # If there's only 1 H1 document title and multiple H2 children, promote H2 as stage groups.
        top_nodes = [n for n in outline if n.level == min_level]
        group_level = min_level
        start_nodes = outline
        if len(top_nodes) == 1 and any(n.level > min_level for n in outline):
            next_level = min(n.level for n in outline if n.level > min_level)
            group_level = next_level
            start_nodes = [n for n in outline if n.level >= next_level]

        current_title: str | None = None
        current_items: list[_OutlineNode] = []
        for node in start_nodes:
            if node.level <= group_level:
                if current_title is not None:
                    groups.append((current_title, current_items))
                current_title = node.title
                current_items = [node]
            else:
                if current_title is None:
                    current_title = fallback_title
                    current_items = [node]
                else:
                    current_items.append(node)
        if current_title is not None:
            groups.append((current_title, current_items))

    if not groups:
        groups = [(fallback_title, outline[:1])]

    # Cap at 5 stages while preserving all later sections in the final stage.
    if len(groups) > 5:
        head = groups[:4]
        tail_nodes: list[_OutlineNode] = []
        for _, g_nodes in groups[4:]:
            tail_nodes.extend(g_nodes)
        head.append(("整合交付与复盘收口", tail_nodes[:6]))
        groups = head

    daily_budget = max(30, weekly_available_minutes // 5)
    cumulative_minutes = 0
    stages: list[dict[str, Any]] = []

    for stage_idx, (stage_title, nodes) in enumerate(groups, start=1):
        tasks: list[dict[str, Any]] = []
        if len(nodes) == 1:
            primary = nodes[0]
            body_points = [
                re.sub(r"^[-*+]\s+", "", line).strip()
                for line in primary.body_lines
                if line.strip() and not line.strip().startswith(("| ---", "```"))
            ]
            # Produce 2 concrete tasks for single-node stages so every stage is actionable.
            sub_specs = [
                (
                    f"研读与提炼：{primary.title}",
                    45,
                    "HIGH" if stage_idx == 1 else "MEDIUM",
                    f"完成「{primary.title}」关键概念梳理并形成结构化笔记。",
                ),
                (
                    f"实践与验收：{body_points[0][:40]}" if body_points else f"输出与复核：{primary.title}",
                    60,
                    "MEDIUM",
                    f"基于「{primary.title}」产出可验证成果或自测清单并记录耗时。",
                ),
            ]
            for t_title, base_min, prio, criteria in sub_specs:
                planned = _calibrate_minutes(base_min, optimism_ratio)
                cumulative_minutes += planned
                offset_days = max(1, math.ceil(cumulative_minutes / daily_budget))
                due = today + timedelta(days=offset_days)
                tasks.append(
                    {
                        "title": _clamp_str(t_title, 200),
                        "plannedMinutes": planned,
                        "priority": prio,
                        "completionCriteria": _clamp_str(criteria, 2000),
                        "dueDate": due.isoformat(),
                    }
                )
        else:
            for item_idx, node in enumerate(nodes[:6]):
                word_weight = sum(len(line) for line in node.body_lines)
                base_min = 35 if word_weight < 80 else (50 if word_weight < 240 else 75)
                planned = _calibrate_minutes(base_min, optimism_ratio)
                cumulative_minutes += planned
                offset_days = max(1, math.ceil(cumulative_minutes / daily_budget))
                due = today + timedelta(days=offset_days)
                priority = "HIGH" if (stage_idx == 1 and item_idx == 0) else ("MEDIUM" if item_idx < 3 else "LOW")
                summary = _outline_summary(node)
                tasks.append(
                    {
                        "title": _clamp_str(f"完成「{node.title}」核心拆解与落地", 200),
                        "plannedMinutes": planned,
                        "priority": priority,
                        "completionCriteria": _clamp_str(
                            f"覆盖要点：{summary}，并形成可复查的产出与执行记录。",
                            2000,
                        ),
                        "dueDate": due.isoformat(),
                    }
                )

        stages.append(
            {
                "title": _clamp_str(f"阶段 {stage_idx}：{stage_title}", 200),
                "orderIndex": stage_idx,
                "tasks": tasks,
            }
        )

    return stages


def _build_flashcards(
    outline: list[_OutlineNode],
    *,
    doc_title: str,
) -> list[dict[str, str]]:
    """Generate 3-6 concise SM-2 flashcards derived from document outline & body."""

    cards: list[dict[str, str]] = []
    seen_fronts: set[str] = set()

    def _add(front: str, back: str) -> None:
        clean_front = _clamp_str(_collapse_ws(front), 2000)
        clean_back = _clamp_str(_collapse_ws(back), 4000)
        if not clean_front or not clean_back or clean_front in seen_fronts:
            return
        seen_fronts.add(clean_front)
        cards.append({"front": clean_front, "back": clean_back})

    for node in outline:
        if len(cards) >= 6:
            break
        summary = _outline_summary(node)
        _add(
            f"在《{doc_title}》中，「{node.title}」的核心目标与关键要点是什么？",
            summary,
        )

    # Extract bullet / table facts if we still have fewer than 4 cards.
    if len(cards) < 4:
        for node in outline:
            for line in node.body_lines:
                if len(cards) >= 6:
                    break
                stripped = re.sub(r"^[-*+]\s+", "", line).strip()
                if not stripped or set(stripped) <= {"|", "-", " ", ":"}:
                    continue
                if "：" in stripped or ":" in stripped:
                    sep = "：" if "：" in stripped else ":"
                    lhs, _, rhs = stripped.partition(sep)
                    if lhs.strip() and rhs.strip():
                        _add(f"如何理解「{lhs.strip()[:80]}」？", rhs.strip())

    # Guarantee at least 3 high-value cards even for very short documents.
    fallback_templates = [
        (
            f"《{doc_title}》的总体推进主线与阶段顺序是什么？",
            " -> ".join(node.title for node in outline[:5]) or doc_title,
        ),
        (
            f"执行《{doc_title}》计划时，如何验证阶段产出是否达标？",
            "逐项核对每个阶段任务的完成标准，并通过执行日志记录实际耗时与阻塞点。",
        ),
        (
            f"在《{doc_title}》中，最容易产生延期风险的环节及应对策略是什么？",
            "优先拆解耗时超过 90 分钟的复合任务，结合个人认知乐观系数预留缓冲时间。",
        ),
    ]
    for front, back in fallback_templates:
        if len(cards) >= 3:
            break
        _add(front, back)

    return cards[:6]


def import_document_to_vault(
    session: Session,
    *,
    user: User,
    filename: str,
    content_base64: str | None = None,
    raw_text: str | None = None,
    weekly_available_minutes: int = 360,
    create_goal: bool = False,
    save_flashcards_goal_id: str | None = None,
    now: datetime | None = None,
) -> dict[str, Any]:
    """Parse `.docx`/`.md`/`.txt` into Markdown, PageIndex outline, staged plan & flashcards."""

    clean_filename, ext = _normalize_document_filename(filename)

    has_b64 = content_base64 is not None and content_base64.strip() != ""
    has_raw = raw_text is not None and raw_text.strip() != ""

    if not has_b64 and not has_raw:
        raise ApiError(
            422,
            "INVALID_REQUEST",
            "Either contentBase64 or rawText must be provided.",
        )

    # Strict extension allowlist: dangerous/unsupported suffixes ALWAYS 422.
    if ext:
        if ext not in ALLOWED_DOCUMENT_EXTENSIONS:
            raise ApiError(
                422,
                "INVALID_REQUEST",
                f"Unsupported document extension '{ext}'. Allowed: .docx, .md, .markdown, .txt.",
            )
    else:
        if has_b64:
            raise ApiError(
                422,
                "INVALID_REQUEST",
                "Documents uploaded via contentBase64 must include an allowed extension (.docx, .md, .markdown, .txt).",
            )

    # Ownership check upfront so cross-user saveFlashcardsGoalId always 404s before writes.
    save_target_goal: Goal | None = None
    if save_flashcards_goal_id is not None and save_flashcards_goal_id.strip():
        save_target_goal = resolve_owned_goal(session, save_flashcards_goal_id.strip(), user.id)

    doc_format: DocumentFormat
    markdown: str

    if has_b64:
        assert content_base64 is not None
        raw_bytes = _decode_base64_payload(content_base64)
        if ext == ".docx":
            xml_bytes = _extract_safe_docx_xml(raw_bytes)
            markdown = _convert_docx_xml_to_markdown(xml_bytes)
            doc_format = "docx"
        else:
            try:
                decoded_text = raw_bytes.decode("utf-8-sig")
            except UnicodeDecodeError as exc:
                raise ApiError(
                    422,
                    "INVALID_REQUEST",
                    "Text document must be valid UTF-8.",
                ) from exc
            markdown = _normalize_plain_text_to_markdown(decoded_text, ext=ext)
            doc_format = "markdown" if ext in (".md", ".markdown") else "txt"
    else:
        assert raw_text is not None
        if len(raw_text) > MAX_RAW_TEXT_CHARS:
            raise ApiError(
                422,
                "DOCUMENT_TOO_LARGE",
                "rawText exceeds the maximum allowed length.",
            )
        effective_ext = ext if ext in (".md", ".markdown", ".txt") else ".md"
        markdown = _normalize_plain_text_to_markdown(raw_text, ext=effective_ext)
        doc_format = "txt" if effective_ext == ".txt" else "markdown"

    if not markdown.strip():
        raise ApiError(422, "INVALID_REQUEST", "Document contains no extractable text content.")

    stem = PurePosixPath(clean_filename).stem or "导入文档"
    outline_nodes = _extract_pageindex_outline(markdown, fallback_title=stem)
    doc_title = outline_nodes[0].title if outline_nodes else stem

    today = _user_today(user, now=now)
    profile = build_cognitive_profile(
        session,
        user.id,
        user_timezone=user.timezone,
        now=now,
    )
    optimism_ratio = float(profile.get("optimismRatio", 1.0))

    stages_draft = _build_plan_stages(
        outline_nodes,
        fallback_title=doc_title,
        weekly_available_minutes=weekly_available_minutes,
        optimism_ratio=optimism_ratio,
        today=today,
    )
    flashcards_draft = _build_flashcards(outline_nodes, doc_title=doc_title)

    outline_out = [
        {
            "id": node.id,
            "level": node.level,
            "title": node.title,
            "lineNumber": node.line_number,
            "childrenCount": node.children_count,
            "summary": _outline_summary(node),
        }
        for node in outline_nodes
    ]

    created_goal_id: str | None = None
    if create_goal:
        all_due_dates = [
            date.fromisoformat(task["dueDate"])
            for stage in stages_draft
            for task in stage["tasks"]
        ]
        goal_due = max(all_due_dates) if all_due_dates else (today + timedelta(days=14))
        summary_desc = _clamp_str(
            f"由文档《{clean_filename}》自动解析生成（共 {len(outline_nodes)} 个知识节点，"
            f"认知乐观系数 {optimism_ratio:.2f}）。",
            2000,
        )
        goal = Goal(
            user_id=user.id,
            title=_clamp_str(doc_title, 200),
            description=summary_desc,
            category="文档学习",
            priority="HIGH",
            due_date=goal_due,
            weekly_available_minutes=weekly_available_minutes,
            completion_criteria=_clamp_str(
                f"完成《{doc_title}》全部 {len(stages_draft)} 个阶段的核心任务并通过验收。",
                2000,
            ),
            revision=1,
        )
        session.add(goal)
        session.flush()
        created_goal_id = goal.public_id

        session.add(
            GoalAudit(
                user_id=user.id,
                goal_id=goal.id,
                entity_type="GOAL",
                entity_public_id=goal.public_id,
                operation="CREATE",
                before_snapshot=None,
                after_snapshot={
                    "title": goal.title,
                    "priority": goal.priority,
                    "dueDate": goal.due_date.isoformat() if goal.due_date else None,
                    "weeklyAvailableMinutes": goal.weekly_available_minutes,
                },
                reason=_clamp_str(f"Document vault import: {clean_filename}", 500),
                source_version_before=1,
                source_version_after=1,
                actor="USER",
            )
        )

        for stage_spec in stages_draft:
            stage = Stage(
                goal_id=goal.id,
                title=_clamp_str(str(stage_spec["title"]), 200),
                order_index=max(1, int(stage_spec["orderIndex"])),
            )
            session.add(stage)
            session.flush()
            session.add(
                GoalAudit(
                    user_id=user.id,
                    goal_id=goal.id,
                    entity_type="STAGE",
                    entity_public_id=stage.public_id,
                    operation="CREATE",
                    before_snapshot=None,
                    after_snapshot={
                        "title": stage.title,
                        "orderIndex": stage.order_index,
                    },
                    reason=_clamp_str(f"Document vault import: {clean_filename}", 500),
                    source_version_before=1,
                    source_version_after=1,
                    actor="USER",
                )
            )

            for task_spec in stage_spec["tasks"]:
                task_due = date.fromisoformat(str(task_spec["dueDate"]))
                task = Task(
                    goal_id=goal.id,
                    stage_id=stage.id,
                    title=_clamp_str(str(task_spec["title"]), 200),
                    status="TODO",
                    due_date=task_due,
                    priority=str(task_spec["priority"])[:32],
                    planned_minutes=max(0, int(task_spec["plannedMinutes"])),
                    completion_criteria=_clamp_str(str(task_spec["completionCriteria"]), 2000),
                )
                session.add(task)
                session.flush()
                session.add(
                    GoalAudit(
                        user_id=user.id,
                        goal_id=goal.id,
                        entity_type="TASK",
                        entity_public_id=task.public_id,
                        operation="CREATE",
                        before_snapshot=None,
                        after_snapshot={
                            "title": task.title,
                            "status": task.status,
                            "priority": task.priority,
                            "plannedMinutes": task.planned_minutes,
                            "dueDate": task.due_date.isoformat() if task.due_date else None,
                        },
                        reason=_clamp_str(f"Document vault import: {clean_filename}", 500),
                        source_version_before=1,
                        source_version_after=1,
                        actor="USER",
                    )
                )

    saved_card_ids: list[str] = []
    if save_target_goal is not None and flashcards_draft:
        fronts = [card["front"] for card in flashcards_draft]
        existing_fronts = set(
            session.execute(
                select(ReviewCard.front).where(
                    ReviewCard.user_id == user.id,
                    ReviewCard.goal_id == save_target_goal.id,
                    ReviewCard.front.in_(fronts),
                )
            )
            .scalars()
            .all()
        )
        for card_spec in flashcards_draft:
            front = card_spec["front"]
            if front in existing_fronts:
                continue
            existing_fronts.add(front)
            card = ReviewCard(
                user_id=user.id,
                goal_id=save_target_goal.id,
                task_id=None,
                front=front,
                back=card_spec["back"],
                easiness_factor=sm2.INITIAL_EASINESS,
                interval_days=1,
                repetitions=0,
                due_date=today,
            )
            session.add(card)
            session.flush()
            saved_card_ids.append(card.public_id)

    return {
        "filename": clean_filename,
        "format": doc_format,
        "markdown": markdown,
        "outline": outline_out,
        "stages": stages_draft,
        "flashcards": flashcards_draft,
        "createdGoalId": created_goal_id,
        "goalId": created_goal_id,
        "savedFlashcardsCount": len(saved_card_ids),
        "cardIds": saved_card_ids,
    }


# ---------------------------------------------------------------------------
# 2. Obsidian / SiYuan Knowledge Vault Exporter (B9 #9)
# ---------------------------------------------------------------------------


def _build_mermaid_gantt(
    goals: list[Goal],
    tasks_by_goal: dict[int, list[Task]],
    *,
    today: date,
) -> str:
    lines: list[str] = [
        "```mermaid",
        "gantt",
        "    title GoalRoute 目标排期甘特图",
        "    dateFormat YYYY-MM-DD",
        "    axisFormat %m-%d",
    ]
    task_seq = 0
    for goal in goals:
        section_label = _sanitize_mermaid_label(goal.title, fallback="未命名目标")
        lines.append(f"    section {section_label}")
        goal_tasks = tasks_by_goal.get(goal.id, [])
        if not goal_tasks:
            anchor_date = (goal.due_date or today).isoformat()
            task_seq += 1
            lines.append(f"    待拆解里程碑 :milestone, m{task_seq}, {anchor_date}, 1d")
            continue
        for task in goal_tasks:
            task_seq += 1
            label = _sanitize_mermaid_label(task.title, fallback=f"任务{task_seq}")
            duration_days = max(1, min(7, math.ceil(max(task.planned_minutes, 30) / 120)))
            if task.due_date is not None:
                start_dt = task.due_date - timedelta(days=duration_days - 1)
            elif goal.due_date is not None:
                start_dt = goal.due_date - timedelta(days=duration_days - 1)
            else:
                start_dt = today
            status_tag = ""
            if task.status == "COMPLETED":
                status_tag = "done, "
            elif task.status == "IN_PROGRESS":
                status_tag = "active, "
            elif task.status == "BLOCKED":
                status_tag = "crit, "
            lines.append(
                f"    {label} :{status_tag}t{task_seq}, {start_dt.isoformat()}, {duration_days}d"
            )

    if not goals:
        lines.append("    section 起步规划")
        lines.append(f"    创建首个目标路线 :milestone, m1, {today.isoformat()}, 1d")

    lines.append("```")
    return "\n".join(lines)


def _render_goal_markdown(
    goal: Goal,
    *,
    stages: list[Stage],
    tasks: list[Task],
    logs: list[ExecutionLog],
    skill_links: list[tuple[str, str]],
    exported_at_iso: str,
    zone_today: date,
) -> str:
    tasks_by_stage: dict[int, list[Task]] = defaultdict(list)
    for t in tasks:
        tasks_by_stage[t.stage_id].append(t)

    actual_by_task: dict[int, int] = defaultdict(int)
    for log in logs:
        actual_by_task[log.task_id] += max(0, log.actual_minutes)

    completed_count = sum(1 for t in tasks if t.status == "COMPLETED")
    goal_gantt = _build_mermaid_gantt([goal], {goal.id: tasks}, today=zone_today)

    lines: list[str] = [
        "---",
        f"title: {_yaml_quote(goal.title)}",
        f"goalId: {_yaml_quote(goal.public_id)}",
        f"exportedAt: {_yaml_quote(exported_at_iso)}",
        f"priority: {_yaml_quote(goal.priority)}",
        f"dueDate: {_yaml_quote(goal.due_date.isoformat()) if goal.due_date else 'null'}",
        f"taskCount: {len(tasks)}",
        f"completedTasks: {completed_count}",
        "tags:",
        "  - GoalRoute",
        "  - 目标路线",
        "---",
        "",
        f"# {goal.title}",
        "",
        "返回总览：[[00-总览看板]] · 复盘模板：[[03-每日复盘模板]]",
        "",
    ]
    if goal.description:
        lines.extend([f"> {goal.description}", ""])

    lines.append("## 阶段与任务清单")
    lines.append("")
    if not stages and not tasks:
        lines.append("- [ ] 暂无阶段任务，可在 GoalRoute 中生成并确认执行计划。")
        lines.append("")
    else:
        matched_stage_ids = {s.id for s in stages}
        for stage in stages:
            lines.append(f"### {stage.order_index}. {stage.title}")
            lines.append("")
            stage_tasks = tasks_by_stage.get(stage.id, [])
            if not stage_tasks:
                lines.append("- [ ] （本阶段暂无任务）")
            for task in stage_tasks:
                checkbox = "x" if task.status == "COMPLETED" else " "
                due_part = f"截止 {task.due_date.isoformat()}" if task.due_date else "未设截止日"
                actual_min = actual_by_task.get(task.id, 0)
                lines.append(
                    f"- [{checkbox}] {task.title} "
                    f"（状态 `{task.status}` / 计划 {task.planned_minutes}m / 实际 {actual_min}m / {due_part}）"
                )
            lines.append("")

        orphan_tasks = [t for t in tasks if t.stage_id not in matched_stage_ids]
        if orphan_tasks:
            lines.append("### 其他任务")
            lines.append("")
            for task in orphan_tasks:
                checkbox = "x" if task.status == "COMPLETED" else " "
                lines.append(f"- [{checkbox}] {task.title}（{task.planned_minutes}m）")
            lines.append("")

    lines.append("## 执行记录摘录")
    lines.append("")
    if logs:
        for log in logs[:10]:
            rec_date = _ensure_utc(log.recorded_at).date().isoformat()
            snippet = _clamp_str(_collapse_ws(log.content), 160)
            block_note = f"（受阻：{_clamp_str(log.blocked_reason, 80)}）" if log.blocked_reason else ""
            lines.append(f"- `{rec_date}` · {log.actual_minutes}m：{snippet}{block_note}")
    else:
        lines.append("- 暂无执行日志记录。")
    lines.append("")

    if skill_links:
        lines.append("## 关联个人方法卡")
        lines.append("")
        for slug_stem, skill_title in skill_links:
            lines.append(f"- [[02-个人方法卡/{slug_stem}|{skill_title}]]")
        lines.append("")

    lines.append("## 排期甘特图")
    lines.append("")
    lines.append(goal_gantt)
    lines.append("")
    return "\n".join(lines)


def _render_skill_markdown(skill: PersonalSkill, *, exported_at_iso: str) -> str:
    lines: list[str] = [
        "---",
        f"title: {_yaml_quote(skill.title)}",
        f"slug: {_yaml_quote(skill.slug)}",
        f"exportedAt: {_yaml_quote(exported_at_iso)}",
        f"confidence: {round(skill.confidence, 2)}",
        f"enabled: {'true' if skill.enabled else 'false'}",
        "tags:",
        "  - GoalRoute",
        "  - SKILL",
        "---",
        "",
        f"# {skill.title}",
        "",
        "返回总览：[[00-总览看板]]",
        "",
        f"- **触发条件**：{skill.trigger_condition}",
        f"- **核心策略**：{skill.strategy}",
        f"- **来源日志数**：{skill.source_log_count}",
        "",
        "## SKILL.md 正文",
        "",
        skill.markdown_body.strip(),
        "",
    ]
    return "\n".join(lines)


def _render_daily_review_template(
    goals: list[Goal],
    goal_links: list[tuple[str, str]],
    *,
    exported_at_iso: str,
) -> str:
    lines: list[str] = [
        "---",
        'title: "每日复盘模板"',
        f"exportedAt: {_yaml_quote(exported_at_iso)}",
        "tags:",
        "  - GoalRoute",
        "  - 每日复盘",
        "---",
        "",
        "# 每日复盘模板",
        "",
        "返回总览：[[00-总览看板]]",
        "",
        "## 今日推进目标",
        "",
    ]
    if goal_links:
        for file_stem, title in goal_links:
            lines.append(f"- [ ] [[01-目标路线/{file_stem}|{title}]]")
    else:
        lines.append("- [ ] 在 GoalRoute 中创建并推进首个目标")
    lines.extend(
        [
            "",
            "## 执行三问",
            "",
            "1. **今天完成了哪项最关键任务？实际耗时与计划偏差多少？**",
            "2. **遇到什么启动摩擦或阻塞？明天如何拆成 5 分钟微步？**",
            "3. **今天沉淀了哪条可复用的方法经验（可沉淀为个人 SKILL.md）？**",
            "",
        ]
    )
    return "\n".join(lines)


def export_obsidian_vault(
    session: Session,
    *,
    user: User,
    goal_public_id: str | None = None,
    export_format: Literal["markdown", "zip"] = "markdown",
    now: datetime | None = None,
) -> dict[str, Any]:
    """Export the authenticated user's goals, tasks, logs & PersonalSkills for Obsidian/SiYuan."""

    current_utc = _ensure_utc(now) if now is not None else datetime.now(UTC)
    exported_at_iso = current_utc.isoformat()
    today = _user_today(user, now=current_utc)

    normalized_goal_id = goal_public_id.strip() if goal_public_id else None
    if normalized_goal_id:
        single_goal = resolve_owned_goal(session, normalized_goal_id, user.id)
        goals = [single_goal]
    else:
        goals = list(
            session.execute(
                select(Goal)
                .where(Goal.user_id == user.id)
                .order_by(Goal.created_at.asc(), Goal.id.asc())
            )
            .scalars()
            .all()
        )

    goal_ids = [g.id for g in goals]
    stages_by_goal: dict[int, list[Stage]] = defaultdict(list)
    tasks_by_goal: dict[int, list[Task]] = defaultdict(list)
    logs_by_goal: dict[int, list[ExecutionLog]] = defaultdict(list)

    if goal_ids:
        stages = (
            session.execute(
                select(Stage)
                .where(Stage.goal_id.in_(goal_ids))
                .order_by(Stage.order_index.asc(), Stage.id.asc())
            )
            .scalars()
            .all()
        )
        for stage in stages:
            stages_by_goal[stage.goal_id].append(stage)

        tasks = (
            session.execute(
                select(Task)
                .where(Task.goal_id.in_(goal_ids))
                .order_by(Task.stage_id.asc(), Task.due_date.asc().nulls_last(), Task.id.asc())
            )
            .scalars()
            .all()
        )
        for task in tasks:
            tasks_by_goal[task.goal_id].append(task)

        logs = (
            session.execute(
                select(ExecutionLog)
                .where(
                    ExecutionLog.user_id == user.id,
                    ExecutionLog.goal_id.in_(goal_ids),
                )
                .order_by(ExecutionLog.recorded_at.desc(), ExecutionLog.id.desc())
            )
            .scalars()
            .all()
        )
        for log in logs:
            logs_by_goal[log.goal_id].append(log)

    # Strictly scoped to current user's PersonalSkill rows.
    skills = list(
        session.execute(
            select(PersonalSkill)
            .where(PersonalSkill.user_id == user.id)
            .order_by(PersonalSkill.updated_at.desc(), PersonalSkill.id.desc())
        )
        .scalars()
        .all()
    )

    total_tasks = sum(len(v) for v in tasks_by_goal.values())
    mermaid_gantt = _build_mermaid_gantt(goals, tasks_by_goal, today=today)

    # Assign unique safe file stems for goals & skills.
    goal_file_entries: list[tuple[Goal, str]] = []
    used_goal_stems: set[str] = set()
    for idx, goal in enumerate(goals, start=1):
        base_stem = _sanitize_vault_filename(goal.title, fallback=f"goal-{idx}")
        stem = base_stem
        suffix = 2
        while stem in used_goal_stems:
            stem = f"{base_stem}-{suffix}"
            suffix += 1
        used_goal_stems.add(stem)
        goal_file_entries.append((goal, stem))

    skill_file_entries: list[tuple[PersonalSkill, str]] = []
    used_skill_stems: set[str] = set()
    for idx, skill in enumerate(skills, start=1):
        base_stem = _sanitize_vault_filename(skill.slug or skill.title, fallback=f"skill-{idx}")
        stem = base_stem
        suffix = 2
        while stem in used_skill_stems:
            stem = f"{base_stem}-{suffix}"
            suffix += 1
        used_skill_stems.add(stem)
        skill_file_entries.append((skill, stem))

    goal_links = [(stem, goal.title) for goal, stem in goal_file_entries]
    skill_links = [(stem, skill.title) for skill, stem in skill_file_entries]

    # Build combined Markdown (also serves as 00-总览看板.md core).
    title_label = goals[0].title if normalized_goal_id and goals else "GoalRoute 个人知识库总览"
    md_lines: list[str] = [
        "---",
        f"title: {_yaml_quote(title_label)}",
        f"exportedAt: {_yaml_quote(exported_at_iso)}",
        "tags:",
        "  - GoalRoute",
        "  - Obsidian",
        "  - 思源笔记",
        f"goalCount: {len(goals)}",
        f"taskCount: {total_tasks}",
        f"skillCount: {len(skills)}",
        "---",
        "",
        f"# {title_label}",
        "",
        f"> 导出时间：{exported_at_iso} · 目标数：{len(goals)} · 任务数：{total_tasks} · 个人方法卡：{len(skills)}",
        "",
        "## 知识库导航（双链）",
        "",
        "- [[00-总览看板]]",
        "- [[03-每日复盘模板]]",
    ]
    for stem, g_title in goal_links:
        md_lines.append(f"- [[01-目标路线/{stem}|{g_title}]]")
    for stem, s_title in skill_links:
        md_lines.append(f"- [[02-个人方法卡/{stem}|{s_title}]]")
    md_lines.append("")

    md_lines.append("## 目标路线与阶段任务")
    md_lines.append("")
    if not goals:
        md_lines.append("- [ ] 当前尚无目标，可在 GoalRoute 中导入文档或创建首个目标。")
        md_lines.append("")
    else:
        for goal, stem in goal_file_entries:
            md_lines.append(f"### [[01-目标路线/{stem}|{goal.title}]]")
            md_lines.append("")
            g_stages = stages_by_goal.get(goal.id, [])
            g_tasks = tasks_by_goal.get(goal.id, [])
            tasks_by_stage_local: dict[int, list[Task]] = defaultdict(list)
            for t in g_tasks:
                tasks_by_stage_local[t.stage_id].append(t)

            if g_stages:
                for stage in g_stages:
                    md_lines.append(f"#### {stage.order_index}. {stage.title}")
                    for task in tasks_by_stage_local.get(stage.id, []):
                        box = "x" if task.status == "COMPLETED" else " "
                        due_str = f" / 截止 {task.due_date.isoformat()}" if task.due_date else ""
                        md_lines.append(
                            f"- [{box}] {task.title}（{task.planned_minutes}m{due_str}）"
                        )
                    md_lines.append("")
            elif g_tasks:
                for task in g_tasks:
                    box = "x" if task.status == "COMPLETED" else " "
                    md_lines.append(f"- [{box}] {task.title}（{task.planned_minutes}m）")
                md_lines.append("")
            else:
                md_lines.append("- [ ] （暂无任务）")
                md_lines.append("")

    md_lines.append("## 个人方法卡（SKILL.md）")
    md_lines.append("")
    if skills:
        for skill, stem in skill_file_entries:
            md_lines.append(f"### [[02-个人方法卡/{stem}|{skill.title}]] (`{skill.slug}`)")
            md_lines.append("")
            md_lines.append(f"- **触发条件**：{skill.trigger_condition}")
            md_lines.append(f"- **执行策略**：{skill.strategy}")
            md_lines.append("")
            md_lines.append(skill.markdown_body.strip())
            md_lines.append("")
    else:
        md_lines.append("- 暂无已沉淀的个人 SKILL.md 方法卡，可在睡眠巩固模块自动提炼。")
        md_lines.append("")

    md_lines.append("## 排期甘特图（Mermaid Gantt）")
    md_lines.append("")
    md_lines.append(mermaid_gantt)
    md_lines.append("")
    combined_markdown = "\n".join(md_lines)

    if export_format == "markdown":
        filename = (
            f"goalroute-{_sanitize_vault_filename(goals[0].title, fallback='goal')}.md"
            if normalized_goal_id and goals
            else "goalroute-obsidian-vault.md"
        )
        return {
            "goalId": normalized_goal_id,
            "filename": filename,
            "generatedAt": current_utc,
            "goalCount": len(goals),
            "taskCount": total_tasks,
            "skillCount": len(skills),
            "markdown": combined_markdown,
            "mermaidGantt": mermaid_gantt,
        }

    # Build standard Obsidian Vault ZIP archive in memory.
    zip_buffer = io.BytesIO()
    with zipfile.ZipFile(zip_buffer, mode="w", compression=zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("00-总览看板.md", combined_markdown.encode("utf-8"))

        if goal_file_entries:
            for goal, stem in goal_file_entries:
                goal_md = _render_goal_markdown(
                    goal,
                    stages=stages_by_goal.get(goal.id, []),
                    tasks=tasks_by_goal.get(goal.id, []),
                    logs=logs_by_goal.get(goal.id, []),
                    skill_links=skill_links,
                    exported_at_iso=exported_at_iso,
                    zone_today=today,
                )
                zf.writestr(f"01-目标路线/{stem}.md", goal_md.encode("utf-8"))
        else:
            guide_md = (
                "---\n"
                'title: "创建首个目标"\n'
                f"exportedAt: {_yaml_quote(exported_at_iso)}\n"
                "tags:\n  - GoalRoute\n---\n\n"
                "# 引导：创建你的首个目标路线\n\n"
                "返回总览：[[00-总览看板]]\n\n"
                "- [ ] 在 GoalRoute 导入 `.docx` / `.md` 文档或创建新目标\n"
            )
            zf.writestr("01-目标路线/引导-创建首个目标.md", guide_md.encode("utf-8"))

        if skill_file_entries:
            for skill, stem in skill_file_entries:
                skill_md = _render_skill_markdown(skill, exported_at_iso=exported_at_iso)
                zf.writestr(f"02-个人方法卡/{stem}.md", skill_md.encode("utf-8"))
        else:
            default_skill_readme = (
                "---\n"
                'title: "个人方法卡模板"\n'
                f"exportedAt: {_yaml_quote(exported_at_iso)}\n"
                "tags:\n  - GoalRoute\n  - SKILL\n---\n\n"
                "# 个人方法卡（SKILL.md）说明\n\n"
                "返回总览：[[00-总览看板]]\n\n"
                "当你在 GoalRoute 中记录执行日志并运行睡眠巩固后，系统会自动在此目录沉淀个人专属方法卡。\n"
            )
            zf.writestr("02-个人方法卡/README.md", default_skill_readme.encode("utf-8"))

        review_md = _render_daily_review_template(
            goals,
            goal_links,
            exported_at_iso=exported_at_iso,
        )
        zf.writestr("03-每日复盘模板.md", review_md.encode("utf-8"))

    return {"zipBytes": zip_buffer.getvalue()}


# ---------------------------------------------------------------------------
# 3. Flomo Webhook Push (B9 #10)
# ---------------------------------------------------------------------------


def validate_flomo_webhook_url(raw_url: str) -> str:
    """Strictly validate Flomo incoming webhook URL against exact domain & path rules."""

    cleaned = raw_url.strip()
    if not cleaned or len(cleaned) > 512:
        raise ApiError(
            422,
            "INVALID_REQUEST",
            "Invalid Flomo webhook URL. Expected https://flomoapp.com/iwh/<id>/<token>.",
        )
    if any(ch.isspace() or ord(ch) < 0x20 or ord(ch) == 0x7F for ch in cleaned) or "\\" in cleaned:
        raise ApiError(
            422,
            "INVALID_REQUEST",
            "Invalid Flomo webhook URL. Expected https://flomoapp.com/iwh/<id>/<token>.",
        )

    try:
        parsed = urlsplit(cleaned)
        port = parsed.port
    except ValueError as exc:
        raise ApiError(
            422,
            "INVALID_REQUEST",
            "Invalid Flomo webhook URL. Expected https://flomoapp.com/iwh/<id>/<token>.",
        ) from exc

    if (
        parsed.scheme.lower() != "https"
        or parsed.username is not None
        or parsed.password is not None
        or "@" in parsed.netloc
        or ":" in parsed.netloc
        or port is not None
        or (parsed.hostname or "").lower() != "flomoapp.com"
        or parsed.netloc.lower() != "flomoapp.com"
        or parsed.query != ""
        or parsed.fragment != ""
        or ".." in parsed.path
        or "%" in parsed.path
        or _FLOMO_PATH_RE.fullmatch(parsed.path) is None
    ):
        raise ApiError(
            422,
            "INVALID_REQUEST",
            "Invalid Flomo webhook URL. Expected https://flomoapp.com/iwh/<id>/<token>.",
        )

    return f"https://flomoapp.com{parsed.path}"


def _format_flomo_content(content: str, tags: list[str]) -> str:
    body = content.strip()
    if not body:
        raise ApiError(422, "INVALID_REQUEST", "Flomo content cannot be empty.")

    normalized_tags: list[str] = []
    seen: set[str] = set()
    for raw_tag in tags:
        stripped = re.sub(r"\s+", "", raw_tag.strip()).lstrip("#")
        if not stripped:
            continue
        formatted = f"#{stripped[:48]}"
        if formatted not in seen and formatted not in body:
            seen.add(formatted)
            normalized_tags.append(formatted)

    if not normalized_tags:
        return body
    return f"{body}\n\n{' '.join(normalized_tags)}"


def push_flomo_memo(
    *,
    webhook_url: str,
    content: str,
    tags: list[str] | None = None,
) -> dict[str, Any]:
    """Push a formatted note to the user's Flomo webhook without leaking secrets."""

    validated_url = validate_flomo_webhook_url(webhook_url)
    final_content = _format_flomo_content(content, tags or [])

    started = time.perf_counter()
    try:
        response = httpx.post(
            validated_url,
            json={"content": final_content},
            headers={
                "Content-Type": "application/json",
                "User-Agent": "GoalRoute-Flomo/4.0",
            },
            timeout=FLOMO_TIMEOUT_SECONDS,
            follow_redirects=False,
        )
        latency_ms = max(0, int(round((time.perf_counter() - started) * 1000)))
    except (httpx.TimeoutException, TimeoutError):
        latency_ms = max(0, int(round((time.perf_counter() - started) * 1000)))
        return {
            "ok": False,
            "latencyMs": latency_ms,
            "httpStatus": 0,
            "message": "连接 Flomo 服务超时，请稍后重试。",
        }
    except (httpx.HTTPError, OSError):
        latency_ms = max(0, int(round((time.perf_counter() - started) * 1000)))
        return {
            "ok": False,
            "latencyMs": latency_ms,
            "httpStatus": 0,
            "message": "无法连接 Flomo 服务，请检查网络环境后重试。",
        }

    status_code = int(response.status_code)
    if 200 <= status_code < 300:
        try:
            payload = response.json()
        except ValueError:
            payload = None
        if (
            isinstance(payload, dict)
            and not isinstance(payload.get("code"), bool)
            and isinstance(payload.get("code"), int)
            and payload["code"] != 0
        ):
            return {
                "ok": False,
                "latencyMs": latency_ms,
                "httpStatus": status_code,
                "message": "Flomo API 拒绝了本次同步，请检查专属 Webhook 是否有效。",
            }
        return {
            "ok": True,
            "latencyMs": latency_ms,
            "httpStatus": status_code,
            "message": "已成功同步至 Flomo 浮墨笔记。",
        }

    return {
        "ok": False,
        "latencyMs": latency_ms,
        "httpStatus": status_code,
        "message": f"Flomo 服务返回异常状态（HTTP {status_code}），请稍后重试或检查配置。",
    }


# ---------------------------------------------------------------------------
# 4. Automation Blueprints (B9 #11)
# ---------------------------------------------------------------------------


def sanitize_base_url(raw_candidate: str | None) -> str | None:
    """Validate and canonically reconstruct an HTTP(S) origin to block header injection."""

    if raw_candidate is None:
        return None
    candidate = raw_candidate.strip()
    if not candidate or len(candidate) > 256:
        return None
    if _UNSAFE_URL_CHARS_RE.search(candidate) is not None:
        return None

    try:
        parsed = urlsplit(candidate)
        port = parsed.port
    except ValueError:
        return None

    scheme = parsed.scheme.lower()
    if scheme not in ("http", "https"):
        return None
    if parsed.username is not None or parsed.password is not None or "@" in parsed.netloc:
        return None
    if "%" in parsed.netloc:
        return None
    if parsed.path not in ("", "/") or parsed.query != "" or parsed.fragment != "":
        return None

    hostname = (parsed.hostname or "").strip().lower()
    if not hostname or len(hostname) > 253 or "%" in hostname:
        return None

    is_ipv6 = False
    try:
        ip_obj = ipaddress.ip_address(hostname)
        if getattr(ip_obj, "scope_id", None) is not None:
            return None
        is_ipv6 = ip_obj.version == 6
        canonical_host = ip_obj.compressed
    except ValueError:
        if _HOSTNAME_RE.fullmatch(hostname) is None:
            return None
        canonical_host = hostname

    if port is not None and not (1 <= port <= 65535):
        return None

    host_part = f"[{canonical_host}]" if is_ipv6 else canonical_host
    if port is None or (scheme == "http" and port == 80) or (scheme == "https" and port == 443):
        return f"{scheme}://{host_part}"
    return f"{scheme}://{host_part}:{port}"


def resolve_safe_base_url(request: Request) -> str:
    """Extract a header-injection-safe public base URL from the incoming FastAPI request."""

    origin = request.headers.get("origin")
    cleaned_origin = sanitize_base_url(origin)
    if cleaned_origin is not None:
        return cleaned_origin

    forwarded_host = request.headers.get("x-forwarded-host")
    if forwarded_host:
        first_host = forwarded_host.split(",", 1)[0].strip()
        raw_proto = (request.headers.get("x-forwarded-proto") or "").split(",", 1)[0].strip().lower()
        proto = raw_proto if raw_proto in ("http", "https") else (
            request.url.scheme.lower() if request.url.scheme.lower() in ("http", "https") else "https"
        )
        cleaned_forwarded = sanitize_base_url(f"{proto}://{first_host}")
        if cleaned_forwarded is not None:
            return cleaned_forwarded

    host_header = request.headers.get("host")
    if host_header:
        proto = request.url.scheme.lower() if request.url.scheme.lower() in ("http", "https") else "http"
        cleaned_host = sanitize_base_url(f"{proto}://{host_header.strip()}")
        if cleaned_host is not None:
            return cleaned_host

    base_url_str = str(request.base_url).rstrip("/")
    parsed_base = urlsplit(base_url_str)
    base_origin = f"{parsed_base.scheme}://{parsed_base.netloc}" if parsed_base.scheme and parsed_base.netloc else ""
    cleaned_base = sanitize_base_url(base_origin)
    if cleaned_base is not None:
        return cleaned_base

    return DEFAULT_SAFE_BASE_URL


def build_automation_blueprints(request: Request) -> dict[str, str]:
    """Generate copy-ready OpenClaw, Cherry Studio MCP, n8n, and iOS Shortcut blueprints."""

    base_url = resolve_safe_base_url(request)
    mcp_url = f"{base_url}/mcp"
    agent_card_url = f"{base_url}/.well-known/agent.json"
    import_doc_url = f"{base_url}/api/v1/vault/import-document"
    obsidian_url = f"{base_url}/api/v1/vault/export/obsidian?format=zip"
    flomo_url = f"{base_url}/api/v1/vault/flomo/push"
    holidays_url = f"{base_url}/api/v1/calendar/china-holidays?year=2027"
    telemetry_url = f"{base_url}/api/v1/telemetry/pending"

    openclaw_skill_md = "\n".join(
        [
            "---",
            "name: goalroute-personal-agent",
            'version: "4.0.0"',
            f"homepage: {_yaml_quote(base_url)}",
            'description: "连接 GoalRoute 目标路由、文档变计划、中国节假日避坑与 Obsidian 知识库导出"',
            "---",
            "",
            "# GoalRoute 个人目标与知识库技能（OpenClaw SKILL.md）",
            "",
            "## 服务端点",
            "",
            f"- **MCP JSON-RPC 2.0**：`{mcp_url}`",
            f"- **A2A Agent 发现卡**：`{agent_card_url}`",
            f"- **中国法定节假日与调休**：`GET {holidays_url}`",
            f"- **文档秒变计划（.docx/.md/.txt）**：`POST {import_doc_url}`",
            f"- **Obsidian 知识库打包导出**：`GET {obsidian_url}`",
            f"- **Flomo 浮墨同步**：`POST {flomo_url}`",
            f"- **GRTP 待确认遥测收件箱**：`GET {telemetry_url}`",
            "",
            "## 鉴权规范",
            "",
            "- MCP 调用请在环境变量中配置 `GOALROUTE_MCP_TOKEN` 与 `GOALROUTE_USER_EMAIL`，通过 `Authorization: Bearer $GOALROUTE_MCP_TOKEN` 传递。",
            "- 浏览器/快捷指令调用写接口时携带登录 Cookie 与 `X-XSRF-TOKEN` 请求头。",
            "- 严禁在提示词或配置文件中硬编码真实密钥。",
            "",
        ]
    )

    cherry_studio_obj = {
        "mcpServers": {
            "goalroute": {
                "name": "GoalRoute Personal Agent",
                "type": "streamableHttp",
                "url": mcp_url,
                "headers": {
                    "Authorization": "Bearer ${GOALROUTE_MCP_TOKEN}",
                    "X-MCP-User-Email": "${GOALROUTE_USER_EMAIL}",
                },
                "metadata": {
                    "baseUrl": base_url,
                    "a2aAgentCard": agent_card_url,
                    "holidaysApi": holidays_url,
                    "obsidianExportApi": obsidian_url,
                },
            }
        }
    }
    cherry_studio_mcp_json = json.dumps(cherry_studio_obj, indent=2, ensure_ascii=False)

    n8n_workflow_obj = {
        "name": "GoalRoute 4.0 文档导入与每日知识同步",
        "active": False,
        "nodes": [
            {
                "id": "trigger-1",
                "name": "Webhook Trigger",
                "type": "n8n-nodes-base.webhook",
                "typeVersion": 2,
                "position": [240, 260],
                "parameters": {
                    "httpMethod": "POST",
                    "path": "goalroute-doc-intake",
                    "responseMode": "lastNode",
                },
            },
            {
                "id": "holidays-check",
                "name": "查询中国节假日调休",
                "type": "n8n-nodes-base.httpRequest",
                "typeVersion": 4,
                "position": [500, 180],
                "parameters": {
                    "method": "GET",
                    "url": holidays_url,
                    "sendHeaders": True,
                    "headerParameters": {
                        "parameters": [
                            {"name": "Cookie", "value": "={{ $env.GOALROUTE_COOKIE }}"},
                        ]
                    },
                },
            },
            {
                "id": "import-document",
                "name": "GoalRoute 文档转计划",
                "type": "n8n-nodes-base.httpRequest",
                "typeVersion": 4,
                "position": [500, 360],
                "parameters": {
                    "method": "POST",
                    "url": import_doc_url,
                    "sendHeaders": True,
                    "headerParameters": {
                        "parameters": [
                            {"name": "Cookie", "value": "={{ $env.GOALROUTE_COOKIE }}"},
                            {"name": "X-XSRF-TOKEN", "value": "={{ $env.GOALROUTE_CSRF_TOKEN }}"},
                        ]
                    },
                    "sendBody": True,
                    "specifyBody": "json",
                    "jsonBody": (
                        '={"filename": $json.filename || "notes.md", '
                        '"rawText": $json.rawText, "weeklyAvailableMinutes": 360, '
                        '"createGoal": false}'
                    ),
                },
            },
        ],
        "connections": {
            "Webhook Trigger": {
                "main": [
                    [
                        {"node": "查询中国节假日调休", "type": "main", "index": 0},
                        {"node": "GoalRoute 文档转计划", "type": "main", "index": 0},
                    ]
                ]
            }
        },
        "meta": {
            "goalrouteBaseUrl": base_url,
            "obsidianZipEndpoint": obsidian_url,
            "flomoPushEndpoint": flomo_url,
        },
    }
    n8n_webhook_json = json.dumps(n8n_workflow_obj, indent=2, ensure_ascii=False)

    ios_shortcut_guide = "\n".join(
        [
            "# iOS 快捷指令（Shortcuts）接入 GoalRoute 指南",
            "",
            f"当前服务地址：`{base_url}`",
            "",
            "## 场景一：共享表单一键将文档 / 文本转为 GoalRoute 计划",
            "",
            "1. 在 iPhone「快捷指令」App 新建指令，开启「在共享表单中显示」，接受「文本 / 文件」。",
            f"2. 添加「获取 URL 内容」动作，地址填写：`{import_doc_url}`，方法选 `POST`。",
            "3. 请求头添加：",
            "   - `Content-Type`: `application/json`",
            "   - `Cookie`: `gr_session=<你的会话令牌>; gr_csrf=<你的 CSRF 令牌>`",
            "   - `X-XSRF-TOKEN`: `<你的 CSRF 令牌>`",
            "4. 请求体（JSON）传入 `filename`、`rawText`（或经 Base64 编码的 `contentBase64`）与 `weeklyAvailableMinutes: 360`。",
            "",
            "## 场景二：晨间查询中国法定节假日与调休避坑",
            "",
            f"- 添加 `GET {holidays_url}` 请求，读取返回 JSON 中的 `upcoming` 数组即可在锁屏播报未来 90 天调休提醒。",
            "",
            "## 场景三：灵感秒同步 Flomo / 下载 Obsidian Vault",
            "",
            f"- Flomo 推送：`POST {flomo_url}`，传入个人 Flomo `webhookUrl`、`content` 与 `tags`。",
            f"- Obsidian 打包下载：`GET {obsidian_url}`，将返回的 `goalroute-obsidian-vault.zip` 存入 iCloud Obsidian 仓库目录。",
            "",
        ]
    )

    return {
        "baseUrl": base_url,
        "openclawSkillMd": openclaw_skill_md,
        "cherryStudioMcpJson": cherry_studio_mcp_json,
        "n8nWebhookJson": n8n_webhook_json,
        "iosShortcutGuide": ios_shortcut_guide,
    }


__all__ = [
    "ALLOWED_DOCUMENT_EXTENSIONS",
    "DEFAULT_SAFE_BASE_URL",
    "DOCX_RATIO_CHECK_THRESHOLD",
    "DOCX_STREAM_CHUNK_SIZE",
    "FLOMO_TIMEOUT_SECONDS",
    "MAX_BASE64_CHARS",
    "MAX_DOCX_COMPRESSION_RATIO",
    "MAX_DOCX_ENTRIES",
    "MAX_DOCUMENT_BYTES",
    "MAX_RAW_TEXT_CHARS",
    "build_automation_blueprints",
    "export_obsidian_vault",
    "import_document_to_vault",
    "push_flomo_memo",
    "resolve_safe_base_url",
    "sanitize_base_url",
    "validate_flomo_webhook_url",
]
