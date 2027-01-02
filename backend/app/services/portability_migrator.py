"""Data portability services: CSV migration engine, user backup & system audit (GoalRoute 4.0).

Part 1 (CSV Migration Engine) provides commercial-grade multi-platform CSV
migration supporting TickTick (滴答清单), Notion, Todoist, and generic
Chinese/English task CSVs with strict DoS bounds, malformed-input resilience,
read-only dry-run previews, and single-transaction Goal/Stage/Task persistence.
"""

from __future__ import annotations

import csv
import hashlib
import hmac
import io
import json
import math
import re
import time
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta
from typing import Any, Literal

from sqlalchemy import func, select, text
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.core.errors import ApiError
from app.models.agent_memory import PatrolAlert, PersonalSkill, UserMemoryItem
from app.models.channels_telemetry import PendingTelemetryRecord, ReviewCard, WechatBinding
from app.models.entities import TASK_STATUSES, ExecutionLog, Goal, Proposal, Stage, Task
from app.services.model_settings import describe_model_settings

# ---------------------------------------------------------------------------
# Locked Module Constants (Window 19 Contract)
# ---------------------------------------------------------------------------

MAX_CSV_BYTES: int = 2 * 1024 * 1024  # 2,097,152 bytes
MAX_CSV_ROWS: int = 300  # non-empty task/data rows (excluding preamble/header/blank rows)
BACKUP_SCHEMA_VERSION: str = "goalroute.backup.v4"
MAX_BACKUP_VERIFY_BYTES: int = 10 * 1024 * 1024

SourceApp = Literal["auto", "ticktick", "notion", "todoist", "generic"]
DetectedSource = Literal["ticktick", "notion", "todoist", "generic"]

_VALID_SOURCE_APPS: frozenset[str] = frozenset(
    {"auto", "ticktick", "notion", "todoist", "generic"}
)
_DEFAULT_STAGE_TITLE = "默认清单"
_DEFAULT_PLANNED_MINUTES = 30
_MIN_PLANNED_MINUTES = 0
_MAX_PLANNED_MINUTES = 1440
_MAX_GOAL_TITLE_LEN = 200
_MAX_STAGE_TITLE_LEN = 200
_MAX_TASK_TITLE_LEN = 200
_MAX_CRITERIA_LEN = 2000
_MAX_HEADER_SCAN_ROWS = 25
_MAX_WARNINGS = 100

_SOURCE_LABELS: dict[DetectedSource, str] = {
    "ticktick": "滴答清单",
    "notion": "Notion",
    "todoist": "Todoist",
    "generic": "CSV",
}

_DEFAULT_GOAL_TITLES: dict[DetectedSource, str] = {
    "ticktick": "从滴答清单迁入的计划",
    "notion": "从 Notion 迁入的计划",
    "todoist": "从 Todoist 迁入的计划",
    "generic": "从 CSV 迁入的计划",
}

# Dangerous control characters: NUL, C0 controls (except \n and \t), DEL, C1 controls,
# and Unicode bidi override / invisible formatting marks.
_CONTROL_CHAR_RE = re.compile(
    r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]"
)
_COMPACT_HEADER_RE = re.compile(r"[\s_\-/\\()（）\[\]【】]+")
_WHITESPACE_COLLAPSE_RE = re.compile(r"\s+")

# TickTick preamble line markers (e.g. "Date: 2026-05-01+0000", "Version: 7.1", "Status: ")
_TICKTICK_PREAMBLE_RE = re.compile(
    r"^(?:"
    r"date\s*:|version\s*:|status\s*:|0\s+normal|1\s+completed|2\s+archived|"
    r"导出时间\s*[:：]|版本\s*[:：]"
    r")",
    re.IGNORECASE,
)

# Header alias tables (all pre-compacted lowercase strings).
_PRIMARY_TITLE_ALIASES: tuple[str, ...] = (
    "title",
    "标题",
    "任务名称",
    "任务标题",
    "任务名",
    "taskname",
    "tasktitle",
    "name",
    "名称",
    "task",
    "任务",
    "事项",
    "待办",
    "todo",
    "item",
    "subject",
    "主题",
)

_STAGE_PRIMARY_ALIASES: tuple[str, ...] = (
    "listname",
    "清单",
    "清单名称",
    "stagetitle",
    "stage",
    "阶段",
    "阶段名称",
    "section",
    "分组",
    "category",
    "分类",
    "类别",
    "group",
    "list",
    "project",
    "projectname",
    "项目",
    "columnname",
    "column",
    "看板列",
)

_STAGE_FALLBACK_ALIASES: tuple[str, ...] = (
    "foldername",
    "文件夹",
    "folder",
    "tags",
    "tag",
    "标签",
    "area",
    "模块",
)

_FOLDER_ALIASES: frozenset[str] = frozenset({"foldername", "文件夹", "folder"})

_DUE_PRIMARY_ALIASES: tuple[str, ...] = (
    "duedate",
    "due",
    "deadline",
    "截止日期",
    "截止时间",
    "到期日期",
    "到期时间",
    "截止",
    "到期",
    "目标日期",
    "targetdate",
    "enddate",
    "结束日期",
)

_DUE_SECONDARY_ALIASES: tuple[str, ...] = (
    "date",
    "日期",
    "计划日期",
    "scheduleddate",
    "schedule",
)

_PRIORITY_ALIASES: tuple[str, ...] = (
    "priority",
    "优先级",
    "重要度",
    "重要程度",
    "紧急度",
    "level",
    "级别",
)

_STATUS_ALIASES: tuple[str, ...] = (
    "status",
    "状态",
    "任务状态",
    "完成状态",
    "进度",
    "state",
    "done",
    "completed",
    "是否完成",
    "已完成",
)

_BOOLEAN_STATUS_HEADERS: frozenset[str] = frozenset(
    {"done", "completed", "是否完成", "已完成"}
)

_DURATION_ALIASES: tuple[str, ...] = (
    "plannedminutes",
    "duration",
    "时长",
    "预计时长",
    "预估时长",
    "计划时长",
    "estimatedtime",
    "estimatedminutes",
    "estimate",
    "timeestimate",
    "minutes",
    "分钟",
    "分钟数",
    "耗时",
    "effort",
    "工时",
)

_DURATION_UNIT_ALIASES: frozenset[str] = frozenset(
    {"durationunit", "时长单位", "时间单位", "unit", "单位"}
)

_NOTES_PRIMARY_ALIASES: tuple[str, ...] = (
    "description",
    "描述",
    "说明",
    "详情",
    "detail",
    "details",
    "notes",
    "note",
    "备注",
    "completioncriteria",
    "完成标准",
    "验收标准",
    "criteria",
    "comment",
    "comments",
    "summary",
    "摘要",
)

_NOTES_SECONDARY_ALIASES: tuple[str, ...] = (
    "content",
    "内容",
)

_COMPLETED_TIME_ALIASES: frozenset[str] = frozenset(
    {"completedtime", "completedat", "完成时间"}
)

_TICKTICK_HEADER_SIGNALS: frozenset[str] = frozenset(
    {
        "listname",
        "foldername",
        "清单",
        "清单名称",
        "文件夹",
        "ischecklist",
        "isallday",
        "isfloating",
        "completedtime",
        "taskid",
    }
)

_NOTION_HEADER_SIGNALS: frozenset[str] = frozenset(
    {
        "name",
        "due",
        "category",
        "tags",
        "estimatedtime",
    }
)

# Priority & Status lexicons.
_HIGH_PRIORITY_TOKENS: frozenset[str] = frozenset(
    {
        "high",
        "urgent",
        "critical",
        "highest",
        "very high",
        "p0",
        "p1",
        "priority 1",
        "高",
        "最高",
        "非常高",
        "紧急",
        "重要",
        "高优先级",
        "!!!",
        "!!",
    }
)
_MEDIUM_PRIORITY_TOKENS: frozenset[str] = frozenset(
    {
        "medium",
        "med",
        "mid",
        "normal",
        "moderate",
        "default",
        "p2",
        "priority 2",
        "中",
        "中等",
        "普通",
        "一般",
        "中优先级",
        "!",
    }
)
_LOW_PRIORITY_TOKENS: frozenset[str] = frozenset(
    {
        "low",
        "lowest",
        "minor",
        "none",
        "trivial",
        "p3",
        "p4",
        "priority 3",
        "priority 4",
        "低",
        "最低",
        "无",
        "无优先级",
        "低优先级",
    }
)

_COMPLETED_STATUS_TOKENS: frozenset[str] = frozenset(
    {
        "completed",
        "complete",
        "done",
        "finished",
        "closed",
        "resolved",
        "archived",
        "已完成",
        "完成",
        "已结束",
        "已归档",
        "已关闭",
        "[x]",
        "x",
        "✓",
        "√",
        "✅",
    }
)
_IN_PROGRESS_STATUS_TOKENS: frozenset[str] = frozenset(
    {
        "in_progress",
        "in progress",
        "in-progress",
        "inprogress",
        "doing",
        "wip",
        "active",
        "started",
        "working",
        "ongoing",
        "running",
        "进行中",
        "执行中",
        "处理中",
        "开发中",
        "正在进行",
        "推进中",
    }
)
_BLOCKED_STATUS_TOKENS: frozenset[str] = frozenset(
    {
        "blocked",
        "block",
        "stuck",
        "paused",
        "on hold",
        "on_hold",
        "on-hold",
        "waiting",
        "deferred",
        "受阻",
        "阻塞",
        "已阻塞",
        "卡住",
        "暂停",
        "挂起",
        "搁置",
    }
)
_TODO_STATUS_TOKENS: frozenset[str] = frozenset(
    {
        "todo",
        "to do",
        "to-do",
        "to_do",
        "not started",
        "not_started",
        "not-started",
        "open",
        "new",
        "pending",
        "backlog",
        "normal",
        "planned",
        "unstarted",
        "待办",
        "待开始",
        "未开始",
        "待处理",
        "计划中",
        "新建",
        "未完成",
        "[ ]",
    }
)

# Date parsing regexes.
_DATE_RANGE_SPLIT_RE = re.compile(r"\s*(?:→|->|～|~|至|\bto\b)\s*", re.IGNORECASE)
_ISO_DATE_RE = re.compile(r"(?<!\d)(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?!\d)")
_CN_DATE_RE = re.compile(r"(\d{4})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*[日号]?")
_SLASH_MDY_RE = re.compile(r"(?<!\d)(\d{1,2})/(\d{1,2})/(\d{4})(?!\d)")
_ENG_MONTH_NAMES: dict[str, int] = {
    "jan": 1,
    "january": 1,
    "feb": 2,
    "february": 2,
    "mar": 3,
    "march": 3,
    "apr": 4,
    "april": 4,
    "may": 5,
    "jun": 6,
    "june": 6,
    "jul": 7,
    "july": 7,
    "aug": 8,
    "august": 8,
    "sep": 9,
    "sept": 9,
    "september": 9,
    "oct": 10,
    "october": 10,
    "nov": 11,
    "november": 11,
    "dec": 12,
    "december": 12,
}
_ENG_MDY_RE = re.compile(
    r"\b([A-Za-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?(?:\s*,?\s*|\s+)(\d{4})\b",
    re.IGNORECASE,
)
_ENG_DMY_RE = re.compile(
    r"\b(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z]{3,9})\.?(?:\s*,?\s*|\s+)(\d{4})\b",
    re.IGNORECASE,
)
_NOTION_DATE_DATA_RE = re.compile(
    r"(?:→|->|\b(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[a-z]*\.?\s+\d{1,2})",
    re.IGNORECASE,
)

# Duration parsing regexes.
_HHMM_RE = re.compile(r"^([+-]?\d{1,3}):(\d{1,2})(?::(\d{1,2}))?$")
_DURATION_TOKEN_RE = re.compile(
    r"([+-]?\d+(?:\.\d+)?)\s*"
    r"(days?|d|天|hours?|hrs?|hr|h|小时|时|minutes?|mins?|min|m|分钟|分|seconds?|secs?|sec|s|秒)?",
    re.IGNORECASE,
)
_SIGNED_NUMBER_RE = re.compile(r"^[+-]?\d+(?:\.\d+)?$")


@dataclass(frozen=True)
class _ColumnIndices:
    title: int
    stage_title: int | None
    folder_fallback: int | None
    due_date: int | None
    priority: int | None
    status: int | None
    status_is_boolean_header: bool
    planned_minutes: int | None
    duration_unit: int | None
    notes: int | None
    todoist_type: int | None
    completed_time: int | None
    mapping: dict[str, str]


@dataclass(frozen=True)
class _ParsedCsvTask:
    row_number: int
    title: str
    stage_title: str
    due_date: date | None
    priority: str
    status: str
    planned_minutes: int
    completion_criteria: str


class _WarningCollector:
    """Bounded warning list to avoid bloated responses on noisy CSV files."""

    def __init__(self, limit: int = _MAX_WARNINGS) -> None:
        self._items: list[str] = []
        self._seen: set[str] = set()
        self._limit = limit
        self._overflow = 0

    def add(self, message: str) -> None:
        if message in self._seen:
            return
        if len(self._items) < self._limit:
            self._items.append(message)
            self._seen.add(message)
        else:
            self._overflow += 1

    def to_list(self) -> list[str]:
        if self._overflow > 0:
            return [
                *self._items,
                f"其余 {self._overflow} 条格式提示已折叠。",
            ]
        return list(self._items)


def _compact_header(raw: str) -> str:
    cleaned = raw.replace("\ufeff", "").strip().lower()
    return _COMPACT_HEADER_RE.sub("", cleaned)


def _sanitize_text(raw: str, warnings: _WarningCollector, *, context: str = "CSV") -> str:
    """Strip BOM, lone surrogates, NUL bytes and dangerous control characters."""
    text = raw
    try:
        text.encode("utf-8")
    except UnicodeEncodeError:
        text = text.encode("utf-8", errors="replace").decode("utf-8")
        warnings.add(f"{context} 包含无效 Unicode 代理字符，已自动清理。")

    if "\ufeff" in text:
        text = text.replace("\ufeff", "")

    text = text.replace("\r\n", "\n").replace("\r", "\n")

    if _CONTROL_CHAR_RE.search(text):
        text = _CONTROL_CHAR_RE.sub("", text)
        warnings.add(f"检测到并已自动清理 {context} 中的 NUL 字节或不可见控制字符。")

    return text


def _clean_single_line_text(raw: str) -> str:
    return _WHITESPACE_COLLAPSE_RE.sub(" ", raw).strip()


def _cell(row: list[str], index: int | None) -> str:
    if index is None or index < 0 or index >= len(row):
        return ""
    return row[index]


def _is_blank_row(row: list[str]) -> bool:
    return all(not cell.strip() for cell in row)


def _strip_stray_outer_quotes(cell: str) -> str:
    value = cell.strip()
    if len(value) >= 2 and value[0] == '"' and value[-1] == '"':
        value = value[1:-1]
    elif value.startswith('"') and value.count('"') == 1:
        value = value[1:]
    elif value.endswith('"') and value.count('"') == 1:
        value = value[:-1]
    return value.replace('""', '"')


def _parse_single_line_tolerant(line: str, delimiter: str) -> tuple[list[str], bool]:
    """Parse one physical CSV line; fall back safely on broken quotes or oversized fields."""
    try:
        parsed = next(csv.reader([line], delimiter=delimiter, strict=True), [])
        return parsed, False
    except csv.Error:
        pass

    try:
        parsed = next(
            csv.reader([line], delimiter=delimiter, quoting=csv.QUOTE_NONE),
            [],
        )
        return [_strip_stray_outer_quotes(cell) for cell in parsed], True
    except csv.Error:
        return [_strip_stray_outer_quotes(cell) for cell in line.split(delimiter)], True


def _stream_csv_rows(
    cleaned_text: str,
    delimiter: str,
    warnings: _WarningCollector,
    *,
    hard_row_cap: int,
) -> list[tuple[int, list[str]]]:
    """Parse CSV rows with strict multiline support and automatic tolerant fallback.

    Stops early if non-empty rows exceed ``hard_row_cap`` to prevent memory DoS.
    Returns list of ``(1-indexed physical row number, row cells)`` for non-empty rows.
    """
    rows: list[tuple[int, list[str]]] = []
    strict_failed = False

    try:
        stream = io.StringIO(cleaned_text, newline="")
        reader = csv.reader(stream, delimiter=delimiter, strict=True)
        for row_idx, row in enumerate(reader, start=1):
            if _is_blank_row(row):
                continue
            rows.append((row_idx, row))
            if len(rows) > hard_row_cap:
                break
    except csv.Error:
        strict_failed = True

    if not strict_failed:
        return rows

    warnings.add("检测到 CSV 引号不匹配或格式异常，已切换至容错逐行解析模式。")
    recovered_rows: list[tuple[int, list[str]]] = []
    malformed_lines = 0
    for line_no, raw_line in enumerate(cleaned_text.split("\n"), start=1):
        if not raw_line.strip():
            continue
        parsed_row, was_malformed = _parse_single_line_tolerant(raw_line, delimiter)
        if was_malformed:
            malformed_lines += 1
        if _is_blank_row(parsed_row):
            continue
        recovered_rows.append((line_no, parsed_row))
        if len(recovered_rows) > hard_row_cap:
            break

    if malformed_lines > 0:
        warnings.add(f"共有 {malformed_lines} 行存在异常引号或格式问题，已按容错规则恢复。")

    return recovered_rows


def _find_first_alias(
    compacted_headers: list[str],
    aliases: tuple[str, ...],
    *,
    exclude: set[int] | None = None,
) -> int | None:
    excluded = exclude or set()
    for alias in aliases:
        for idx, header in enumerate(compacted_headers):
            if idx in excluded:
                continue
            if header == alias:
                return idx
    return None


def _is_todoist_header(compacted_set: set[str], source_app: SourceApp) -> bool:
    if source_app == "todoist":
        return True
    if source_app != "auto":
        return False
    if "type" in compacted_set and "content" in compacted_set:
        return True
    if "durationunit" in compacted_set and ("content" in compacted_set or "title" in compacted_set):
        return True
    return {"type", "indent", "priority"}.issubset(compacted_set)


def _match_header_row(
    raw_headers: list[str],
    source_app: SourceApp,
) -> _ColumnIndices | None:
    """Attempt to interpret a CSV row as the header row; return None if no title col."""
    cleaned_headers = [_clean_single_line_text(cell) for cell in raw_headers]
    compacted = [_compact_header(cell) for cell in cleaned_headers]
    compacted_set = {item for item in compacted if item}
    if not compacted_set:
        return None

    todoist_like = _is_todoist_header(compacted_set, source_app)

    title_idx: int | None = None
    if todoist_like:
        title_idx = _find_first_alias(compacted, ("content",) + _PRIMARY_TITLE_ALIASES)
    else:
        title_idx = _find_first_alias(compacted, _PRIMARY_TITLE_ALIASES)
        if title_idx is None:
            title_idx = _find_first_alias(compacted, ("content", "内容"))

    if title_idx is None:
        return None

    used: set[int] = {title_idx}

    todoist_type_idx = _find_first_alias(compacted, ("type",), exclude=used)
    if todoist_type_idx is not None:
        used.add(todoist_type_idx)

    stage_idx = _find_first_alias(compacted, _STAGE_PRIMARY_ALIASES, exclude=used)
    if stage_idx is None:
        stage_idx = _find_first_alias(compacted, _STAGE_FALLBACK_ALIASES, exclude=used)
    if stage_idx is not None:
        used.add(stage_idx)

    folder_fallback_idx: int | None = None
    for idx, header in enumerate(compacted):
        if idx in used:
            continue
        if header in _FOLDER_ALIASES:
            folder_fallback_idx = idx
            used.add(idx)
            break

    due_idx = _find_first_alias(compacted, _DUE_PRIMARY_ALIASES, exclude=used)
    if due_idx is None:
        due_idx = _find_first_alias(compacted, _DUE_SECONDARY_ALIASES, exclude=used)
    if due_idx is not None:
        used.add(due_idx)

    priority_idx = _find_first_alias(compacted, _PRIORITY_ALIASES, exclude=used)
    if priority_idx is not None:
        used.add(priority_idx)

    status_idx = _find_first_alias(compacted, _STATUS_ALIASES, exclude=used)
    status_is_bool_header = False
    if status_idx is not None:
        used.add(status_idx)
        status_is_bool_header = compacted[status_idx] in _BOOLEAN_STATUS_HEADERS

    duration_idx = _find_first_alias(compacted, _DURATION_ALIASES, exclude=used)
    if duration_idx is not None:
        used.add(duration_idx)

    duration_unit_idx: int | None = None
    for idx, header in enumerate(compacted):
        if idx in used:
            continue
        if header in _DURATION_UNIT_ALIASES:
            duration_unit_idx = idx
            used.add(idx)
            break

    notes_idx = _find_first_alias(compacted, _NOTES_PRIMARY_ALIASES, exclude=used)
    if notes_idx is None:
        notes_idx = _find_first_alias(compacted, _NOTES_SECONDARY_ALIASES, exclude=used)
    if notes_idx is not None:
        used.add(notes_idx)

    completed_time_idx: int | None = None
    for idx, header in enumerate(compacted):
        if idx in used:
            continue
        if header in _COMPLETED_TIME_ALIASES:
            completed_time_idx = idx
            used.add(idx)
            break

    mapping: dict[str, str] = {"title": cleaned_headers[title_idx]}
    if stage_idx is not None:
        mapping["stageTitle"] = cleaned_headers[stage_idx]
    if due_idx is not None:
        mapping["dueDate"] = cleaned_headers[due_idx]
    if priority_idx is not None:
        mapping["priority"] = cleaned_headers[priority_idx]
    if status_idx is not None:
        mapping["status"] = cleaned_headers[status_idx]
    if duration_idx is not None:
        mapping["plannedMinutes"] = cleaned_headers[duration_idx]
    if notes_idx is not None:
        mapping["notes"] = cleaned_headers[notes_idx]

    return _ColumnIndices(
        title=title_idx,
        stage_title=stage_idx,
        folder_fallback=folder_fallback_idx,
        due_date=due_idx,
        priority=priority_idx,
        status=status_idx,
        status_is_boolean_header=status_is_bool_header,
        planned_minutes=duration_idx,
        duration_unit=duration_unit_idx,
        notes=notes_idx,
        todoist_type=todoist_type_idx,
        completed_time=completed_time_idx,
        mapping=mapping,
    )


def _locate_header_and_rows(
    cleaned_text: str,
    source_app: SourceApp,
    warnings: _WarningCollector,
) -> tuple[list[tuple[int, list[str]]], int, _ColumnIndices]:
    """Try comma, tab, then semicolon delimiters to locate header + data rows."""
    # Allow enough buffer for preamble + header + Todoist section rows + 1 overflow sentinel.
    hard_cap = _MAX_HEADER_SCAN_ROWS + 1 + MAX_CSV_ROWS * 2 + 5

    for delimiter in (",", "\t", ";"):
        attempt_warnings = _WarningCollector()
        rows = _stream_csv_rows(
            cleaned_text,
            delimiter,
            attempt_warnings,
            hard_row_cap=hard_cap,
        )
        if not rows:
            continue

        scan_limit = min(len(rows), _MAX_HEADER_SCAN_ROWS)
        for pos in range(scan_limit):
            _, candidate_row = rows[pos]
            columns = _match_header_row(candidate_row, source_app)
            if columns is not None:
                for msg in attempt_warnings.to_list():
                    warnings.add(msg)
                return rows, pos, columns

    raise ApiError(
        422,
        "CSV_EMPTY_OR_INVALID",
        "未在 CSV 中识别到有效的任务标题列（例如 Title / 标题 / Name / 任务名称 / CONTENT）。",
    )


def _detect_source(
    source_app: SourceApp,
    preamble_rows: list[list[str]],
    header_row: list[str],
    sample_data_rows: list[list[str]],
    columns: _ColumnIndices,
) -> DetectedSource:
    if source_app != "auto":
        return source_app

    compacted_set = {_compact_header(cell) for cell in header_row if cell.strip()}

    if _is_todoist_header(compacted_set, "auto"):
        return "todoist"

    has_ticktick_preamble = any(
        _TICKTICK_PREAMBLE_RE.match(cell.strip())
        for row in preamble_rows
        for cell in row
        if cell.strip()
    )
    if has_ticktick_preamble or bool(compacted_set & _TICKTICK_HEADER_SIGNALS):
        return "ticktick"

    if bool(compacted_set & _NOTION_HEADER_SIGNALS):
        return "notion"

    if columns.due_date is not None:
        for row in sample_data_rows[:30]:
            due_val = _cell(row, columns.due_date).strip()
            if due_val and _NOTION_DATE_DATA_RE.search(due_val):
                return "notion"

    return "generic"


def _safe_make_date(year: int, month: int, day: int) -> date | None:
    if not (1970 <= year <= 2100):
        return None
    try:
        return date(year, month, day)
    except ValueError:
        return None


def _parse_single_date(text: str) -> date | None:
    candidate = text.strip()
    if not candidate:
        return None

    # 1. Standard ISO datetime / date (supports TickTick "+0000" and "Z" in Python 3.12)
    iso_candidate = candidate.replace("Z", "+00:00")
    try:
        return datetime.fromisoformat(iso_candidate).date()
    except ValueError:
        pass

    # 2. YYYY-MM-DD / YYYY/M/D / YYYY.M.D (with optional trailing time/timezone)
    match = _ISO_DATE_RE.search(candidate)
    if match:
        parsed = _safe_make_date(int(match.group(1)), int(match.group(2)), int(match.group(3)))
        if parsed is not None:
            return parsed

    # 3. Chinese YYYY年M月D日
    match = _CN_DATE_RE.search(candidate)
    if match:
        parsed = _safe_make_date(int(match.group(1)), int(match.group(2)), int(match.group(3)))
        if parsed is not None:
            return parsed

    # 4. English "May 1, 2026" / "May 1st 2026"
    match = _ENG_MDY_RE.search(candidate)
    if match:
        month = _ENG_MONTH_NAMES.get(match.group(1).lower())
        if month is not None:
            parsed = _safe_make_date(int(match.group(3)), month, int(match.group(2)))
            if parsed is not None:
                return parsed

    # 5. English "1 May 2026" / "1st May 2026"
    match = _ENG_DMY_RE.search(candidate)
    if match:
        month = _ENG_MONTH_NAMES.get(match.group(2).lower())
        if month is not None:
            parsed = _safe_make_date(int(match.group(3)), month, int(match.group(1)))
            if parsed is not None:
                return parsed

    # 6. Slash MM/DD/YYYY
    match = _SLASH_MDY_RE.search(candidate)
    if match:
        first, second, year = int(match.group(1)), int(match.group(2)), int(match.group(3))
        if first <= 12:
            parsed = _safe_make_date(year, first, second)
        else:
            parsed = _safe_make_date(year, second, first)
        if parsed is not None:
            return parsed

    return None


def _parse_due_date(
    raw: str,
    *,
    row_number: int,
    warnings: _WarningCollector,
) -> date | None:
    cleaned = _clean_single_line_text(raw)
    if not cleaned or cleaned.lower() in {"-", "--", "none", "null", "n/a", "na", "无"}:
        return None

    # Handle Notion / spreadsheet date ranges (e.g. "2026-05-01 → 2026-05-03"):
    # prefer the end date as the task's dueDate, falling back to the start date.
    parts = [part.strip() for part in _DATE_RANGE_SPLIT_RE.split(cleaned) if part.strip()]
    if len(parts) >= 2:
        end_date = _parse_single_date(parts[-1])
        if end_date is not None:
            return end_date
        start_date = _parse_single_date(parts[0])
        if start_date is not None:
            return start_date

    parsed = _parse_single_date(cleaned)
    if parsed is not None:
        return parsed

    warnings.add(f"第 {row_number} 行截止日期 '{cleaned[:40]}' 无法解析，已置空。")
    return None


def _normalize_priority(
    raw: str,
    *,
    detected_source: DetectedSource,
    row_number: int,
    warnings: _WarningCollector,
) -> str:
    cleaned = _clean_single_line_text(raw)
    if not cleaned:
        return "MEDIUM"

    # Strip leading decorative emojis / punctuation while keeping exclamation marks.
    lowered = cleaned.lstrip("🔴🟠🟡🟢🔵⚪⚫🔥⭐⚡ ").lower()
    if not lowered:
        return "MEDIUM"

    if lowered in _HIGH_PRIORITY_TOKENS:
        return "HIGH"
    if lowered in _MEDIUM_PRIORITY_TOKENS:
        return "MEDIUM"
    if lowered in _LOW_PRIORITY_TOKENS:
        return "LOW"

    if _SIGNED_NUMBER_RE.match(lowered):
        try:
            float_val = float(lowered)
        except (ValueError, OverflowError):
            float_val = math.nan
        if not math.isfinite(float_val):
            warnings.add(
                f"第 {row_number} 行优先级 '{cleaned[:30]}' 数值超出范围，已默认设为 MEDIUM。"
            )
            return "MEDIUM"
        num = int(float_val)
        if detected_source == "ticktick":
            if num >= 4:
                return "HIGH"
            if num >= 2:
                return "MEDIUM"
            return "LOW"
        if detected_source == "todoist":
            # Todoist CSV template: 1 = P1 (highest), 2 = P2, 3 = P3, 4 = P4 (lowest).
            if num == 1 or num >= 5:
                return "HIGH"
            if num == 2:
                return "MEDIUM"
            return "LOW"
        if num >= 4:
            return "HIGH"
        if num >= 2:
            return "MEDIUM"
        return "LOW"

    warnings.add(f"第 {row_number} 行优先级 '{cleaned[:30]}' 无法识别，已默认设为 MEDIUM。")
    return "MEDIUM"


def _normalize_status(
    raw: str,
    *,
    detected_source: DetectedSource,
    status_is_boolean_header: bool,
    completed_time_raw: str,
    row_number: int,
    warnings: _WarningCollector,
) -> str:
    cleaned = _clean_single_line_text(raw)
    if not cleaned:
        if completed_time_raw.strip():
            return "COMPLETED"
        return "TODO"

    lowered = cleaned.lower()

    if detected_source == "ticktick" and not status_is_boolean_header:
        if lowered == "0":
            return "TODO"
        if lowered == "1":
            return "IN_PROGRESS"
        if lowered == "2":
            return "COMPLETED"

    if status_is_boolean_header:
        if lowered in {"1", "true", "yes", "y", "是", "已完成", "done", "completed"}:
            return "COMPLETED"
        if lowered in {"0", "false", "no", "n", "否", "未完成", "todo"}:
            return "TODO"

    if lowered in _COMPLETED_STATUS_TOKENS:
        return "COMPLETED"
    if lowered in _IN_PROGRESS_STATUS_TOKENS:
        return "IN_PROGRESS"
    if lowered in _BLOCKED_STATUS_TOKENS:
        return "BLOCKED"
    if lowered in _TODO_STATUS_TOKENS or lowered in {"0", "false", "no", "否"}:
        return "TODO"
    if lowered in {"true", "yes", "是"}:
        return "COMPLETED"
    if lowered == "1":
        return "IN_PROGRESS"
    if lowered == "2":
        return "COMPLETED"

    warnings.add(f"第 {row_number} 行状态 '{cleaned[:30]}' 无法识别，已默认设为 TODO。")
    return "TODO"


def _unit_multiplier_minutes(unit_raw: str) -> float | None:
    unit = _clean_single_line_text(unit_raw).lower()
    if not unit:
        return None
    if unit in {"d", "day", "days", "天"}:
        return 1440.0
    if unit in {"h", "hr", "hrs", "hour", "hours", "小时", "时"}:
        return 60.0
    if unit in {"m", "min", "mins", "minute", "minutes", "分钟", "分"}:
        return 1.0
    if unit in {"s", "sec", "secs", "second", "seconds", "秒"}:
        return 1.0 / 60.0
    return None


def _safe_float(text: str) -> float:
    try:
        return float(text)
    except (ValueError, OverflowError):
        return math.nan


def _clamp_planned_minutes(
    raw_minutes: float,
    *,
    raw_display: str,
    row_number: int,
    warnings: _WarningCollector,
) -> int:
    if math.isnan(raw_minutes):
        warnings.add(
            f"第 {row_number} 行预计时长 '{raw_display[:30]}' 数值无效，已默认设为 {_DEFAULT_PLANNED_MINUTES} 分钟。"
        )
        return _DEFAULT_PLANNED_MINUTES
    if raw_minutes < _MIN_PLANNED_MINUTES:
        warnings.add(
            f"第 {row_number} 行预计时长 '{raw_display[:30]}' 为负值，已修正为 0 分钟。"
        )
        return _MIN_PLANNED_MINUTES
    if raw_minutes > _MAX_PLANNED_MINUTES:
        warnings.add(
            f"第 {row_number} 行预计时长 '{raw_display[:30]}' 超过 1440 分钟，已截断至 1440 分钟。"
        )
        return _MAX_PLANNED_MINUTES
    if not math.isfinite(raw_minutes):
        warnings.add(
            f"第 {row_number} 行预计时长 '{raw_display[:30]}' 数值无效，已默认设为 {_DEFAULT_PLANNED_MINUTES} 分钟。"
        )
        return _DEFAULT_PLANNED_MINUTES
    return int(round(raw_minutes))


def _parse_planned_minutes(
    raw: str,
    *,
    duration_unit_raw: str,
    row_number: int,
    warnings: _WarningCollector,
) -> int:
    cleaned = _clean_single_line_text(raw)
    if not cleaned or cleaned.lower() in {"-", "--", "none", "null", "n/a", "无"}:
        return _DEFAULT_PLANNED_MINUTES

    lowered = cleaned.lower()

    # Common Chinese colloquial phrases.
    if lowered in {"半小时", "半个小时"}:
        return 30
    if lowered in {"1个半小时", "一个半小时", "一小时半"}:
        return 90

    # HH:MM or HH:MM:SS format (e.g. "01:30" -> 90).
    hhmm = _HHMM_RE.match(lowered)
    if hhmm:
        hours = int(hhmm.group(1))
        minutes = int(hhmm.group(2))
        if minutes < 60:
            total = hours * 60 + (minutes if hours >= 0 else -minutes)
            return _clamp_planned_minutes(
                float(total),
                raw_display=cleaned,
                row_number=row_number,
                warnings=warnings,
            )

    # Pure numeric value (optionally paired with Todoist DURATION_UNIT).
    if _SIGNED_NUMBER_RE.match(lowered):
        val = _safe_float(lowered)
        multiplier = _unit_multiplier_minutes(duration_unit_raw)
        if multiplier is None:
            multiplier = 1.0
        return _clamp_planned_minutes(
            val * multiplier,
            raw_display=cleaned,
            row_number=row_number,
            warnings=warnings,
        )

    # Compound / unit-tagged durations: "30m", "1.5h", "45分钟", "1小时30分", "1h 30m".
    matches = list(_DURATION_TOKEN_RE.finditer(lowered))
    if matches:
        # Ensure we didn't match an unrelated number inside arbitrary garbage text
        # by verifying the non-matched residual contains no ASCII letters/CJK words.
        residual = _DURATION_TOKEN_RE.sub("", lowered).strip(" ,，、+约大概大约~左右个")
        if not residual:
            total_minutes = 0.0
            has_unit = False
            for idx, match in enumerate(matches):
                val = _safe_float(match.group(1))
                unit_str = match.group(2) or ""
                if unit_str:
                    has_unit = True
                    mult = _unit_multiplier_minutes(unit_str) or 1.0
                    total_minutes += val * mult
                elif idx > 0 and has_unit:
                    # Handle "1小时30" shorthand -> trailing bare number treated as minutes.
                    total_minutes += val
                else:
                    mult = _unit_multiplier_minutes(duration_unit_raw) or 1.0
                    total_minutes += val * mult
            return _clamp_planned_minutes(
                total_minutes,
                raw_display=cleaned,
                row_number=row_number,
                warnings=warnings,
            )

    warnings.add(
        f"第 {row_number} 行预计时长 '{cleaned[:30]}' 无法解析，已默认设为 {_DEFAULT_PLANNED_MINUTES} 分钟。"
    )
    return _DEFAULT_PLANNED_MINUTES


def _normalize_stage_title(
    raw: str,
    *,
    fallback: str,
    row_number: int,
    warnings: _WarningCollector,
) -> str:
    cleaned = _clean_single_line_text(raw)
    if not cleaned:
        cleaned = _clean_single_line_text(fallback) or _DEFAULT_STAGE_TITLE
    if len(cleaned) > _MAX_STAGE_TITLE_LEN:
        warnings.add(f"第 {row_number} 行阶段名称超过 200 字符，已自动截断。")
        cleaned = cleaned[:_MAX_STAGE_TITLE_LEN].rstrip() or _DEFAULT_STAGE_TITLE
    return cleaned


def _resolve_goal_title(
    goal_title: str | None,
    detected_source: DetectedSource,
    warnings: _WarningCollector,
) -> str:
    if goal_title is None:
        return _DEFAULT_GOAL_TITLES[detected_source]
    sanitized = _sanitize_text(goal_title, warnings, context="目标标题")
    cleaned = _clean_single_line_text(sanitized)
    if not cleaned:
        return _DEFAULT_GOAL_TITLES[detected_source]
    if len(cleaned) > _MAX_GOAL_TITLE_LEN:
        warnings.add("自定义目标标题超过 200 字符，已自动截断。")
        return cleaned[:_MAX_GOAL_TITLE_LEN].rstrip() or _DEFAULT_GOAL_TITLES[detected_source]
    return cleaned


def import_csv_plan(
    session: Session,
    *,
    user_id: int,
    source_app: SourceApp = "auto",
    csv_text: str,
    goal_title: str | None = None,
    dry_run: bool = True,
) -> dict[str, Any]:
    """Parse and optionally import a multi-platform task CSV into a new Goal plan.

    Supports TickTick (滴答清单), Notion, Todoist, and generic Chinese/English CSVs.
    When ``dry_run=True``, performs zero database writes and returns a full preview.
    When ``dry_run=False``, creates one new Goal, grouped Stages, and Tasks via
    ``session.add`` / ``session.flush`` without touching any existing goals; the
    caller owns transaction commit/rollback.
    """
    if not isinstance(csv_text, str):
        raise ApiError(422, "CSV_EMPTY_OR_INVALID", "CSV 内容必须为文本字符串。")

    normalized_source = (source_app or "auto").strip().lower()
    if normalized_source not in _VALID_SOURCE_APPS:
        raise ApiError(
            422,
            "CSV_EMPTY_OR_INVALID",
            f"不支持的 CSV 来源类型：{source_app!r}。",
        )
    typed_source: SourceApp = normalized_source  # type: ignore[assignment]

    warnings = _WarningCollector()

    # 1. Byte-size DoS guard FIRST before parsing.
    try:
        encoded_size = len(csv_text.encode("utf-8"))
    except UnicodeEncodeError:
        csv_text = csv_text.encode("utf-8", errors="replace").decode("utf-8")
        warnings.add("CSV 包含无效 Unicode 代理字符，已自动清理。")
        encoded_size = len(csv_text.encode("utf-8"))

    if encoded_size > MAX_CSV_BYTES:
        raise ApiError(
            413,
            "CSV_PAYLOAD_TOO_LARGE",
            f"CSV 内容超过大小上限（最大 {MAX_CSV_BYTES // (1024 * 1024)} MB）。",
        )

    # 2. Sanitize BOM, line endings, NUL bytes and dangerous control characters.
    cleaned_text = _sanitize_text(csv_text, warnings, context="CSV")
    if not cleaned_text.strip():
        raise ApiError(422, "CSV_EMPTY_OR_INVALID", "CSV 内容为空。")

    # 3. Parse rows with delimiter & preamble-aware header detection.
    rows, header_pos, columns = _locate_header_and_rows(
        cleaned_text,
        typed_source,
        warnings,
    )

    preamble_rows = [row for _, row in rows[:header_pos]]
    _, header_row = rows[header_pos]
    data_entries = rows[header_pos + 1 :]

    detected_source = _detect_source(
        typed_source,
        preamble_rows,
        header_row,
        [row for _, row in data_entries[:30]],
        columns,
    )

    # 4. Iterate data rows, enforce MAX_CSV_ROWS DoS cap, normalize fields.
    parsed_tasks: list[_ParsedCsvTask] = []
    stage_names: list[str] = []
    seen_stages: set[str] = set()
    total_rows = 0
    skipped_count = 0
    active_todoist_section = _DEFAULT_STAGE_TITLE
    raw_post_header_count = 0

    for row_number, row in data_entries:
        raw_post_header_count += 1
        # Hard guard against Todoist section-flooding DoS as well.
        if raw_post_header_count > MAX_CSV_ROWS * 2:
            raise ApiError(
                422,
                "CSV_ROW_LIMIT_EXCEEDED",
                f"CSV 数据行超过单次导入上限（最多 {MAX_CSV_ROWS} 行）。",
            )

        # Todoist special TYPE handling: section updates stage; note skips with warning.
        if detected_source == "todoist" and columns.todoist_type is not None:
            row_type = _clean_single_line_text(_cell(row, columns.todoist_type)).lower()
            if row_type == "section":
                section_name = _cell(row, columns.title)
                active_todoist_section = _normalize_stage_title(
                    section_name,
                    fallback=_DEFAULT_STAGE_TITLE,
                    row_number=row_number,
                    warnings=warnings,
                )
                continue

            total_rows += 1
            if total_rows > MAX_CSV_ROWS:
                raise ApiError(
                    422,
                    "CSV_ROW_LIMIT_EXCEEDED",
                    f"CSV 任务行数超过单次导入上限（最多 {MAX_CSV_ROWS} 行）。",
                )

            if row_type == "note":
                skipped_count += 1
                warnings.add(f"第 {row_number} 行 Todoist 备注（TYPE=note）已跳过。")
                continue

            if row_type and row_type != "task":
                skipped_count += 1
                warnings.add(
                    f"第 {row_number} 行 Todoist 非任务记录（TYPE={row_type[:20]}）已跳过。"
                )
                continue
        else:
            total_rows += 1
            if total_rows > MAX_CSV_ROWS:
                raise ApiError(
                    422,
                    "CSV_ROW_LIMIT_EXCEEDED",
                    f"CSV 任务行数超过单次导入上限（最多 {MAX_CSV_ROWS} 行）。",
                )

        # Title normalization & blank-row skip.
        title_raw = _clean_single_line_text(_cell(row, columns.title))
        if not title_raw:
            skipped_count += 1
            warnings.add(f"第 {row_number} 行任务标题为空，已跳过。")
            continue

        if len(title_raw) > _MAX_TASK_TITLE_LEN:
            warnings.add(f"第 {row_number} 行任务标题超过 200 字符，已自动截断。")
            title = title_raw[:_MAX_TASK_TITLE_LEN].rstrip()
            if not title:
                skipped_count += 1
                warnings.add(f"第 {row_number} 行任务标题截断后为空，已跳过。")
                continue
        else:
            title = title_raw

        # Stage title resolution (List Name -> Folder Name fallback / Todoist active section).
        stage_raw = _cell(row, columns.stage_title)
        if not stage_raw.strip() and columns.folder_fallback is not None:
            stage_raw = _cell(row, columns.folder_fallback)
        stage_fallback = (
            active_todoist_section if detected_source == "todoist" else _DEFAULT_STAGE_TITLE
        )
        stage_title = _normalize_stage_title(
            stage_raw,
            fallback=stage_fallback,
            row_number=row_number,
            warnings=warnings,
        )

        # Due date, priority, status, planned minutes.
        due_date = _parse_due_date(
            _cell(row, columns.due_date),
            row_number=row_number,
            warnings=warnings,
        )
        priority = _normalize_priority(
            _cell(row, columns.priority),
            detected_source=detected_source,
            row_number=row_number,
            warnings=warnings,
        )
        status = _normalize_status(
            _cell(row, columns.status),
            detected_source=detected_source,
            status_is_boolean_header=columns.status_is_boolean_header,
            completed_time_raw=_cell(row, columns.completed_time),
            row_number=row_number,
            warnings=warnings,
        )
        # Defensive invariant guard against PostgreSQL CHECK constraint.
        if status not in TASK_STATUSES:
            status = "TODO"

        planned_minutes = _parse_planned_minutes(
            _cell(row, columns.planned_minutes),
            duration_unit_raw=_cell(row, columns.duration_unit),
            row_number=row_number,
            warnings=warnings,
        )

        # Completion criteria from notes/content/description or safe non-empty fallback.
        notes_raw = _cell(row, columns.notes).strip()
        if notes_raw:
            if len(notes_raw) > _MAX_CRITERIA_LEN:
                warnings.add(f"第 {row_number} 行任务备注超过 2000 字符，已自动截断。")
                completion_criteria = notes_raw[:_MAX_CRITERIA_LEN].rstrip() or f"完成任务：{title}"
            else:
                completion_criteria = notes_raw
        else:
            completion_criteria = f"完成任务：{title}"[:_MAX_CRITERIA_LEN]

        if stage_title not in seen_stages:
            seen_stages.add(stage_title)
            stage_names.append(stage_title)

        parsed_tasks.append(
            _ParsedCsvTask(
                row_number=row_number,
                title=title,
                stage_title=stage_title,
                due_date=due_date,
                priority=priority,
                status=status,
                planned_minutes=planned_minutes,
                completion_criteria=completion_criteria,
            )
        )

    resolved_goal_title = _resolve_goal_title(goal_title, detected_source, warnings)
    preview_tasks: list[dict[str, Any]] = [
        {
            "rowNumber": task.row_number,
            "title": task.title,
            "stageTitle": task.stage_title,
            "dueDate": task.due_date.isoformat() if task.due_date is not None else None,
            "priority": task.priority,
            "status": task.status,
            "plannedMinutes": task.planned_minutes,
            "completionCriteria": task.completion_criteria,
        }
        for task in parsed_tasks
    ]

    valid_count = len(parsed_tasks)
    stage_count = len(stage_names)

    # 5. Pure read-only dry-run preview (ZERO DB writes).
    if dry_run:
        return {
            "dryRun": True,
            "imported": False,
            "detectedSource": detected_source,
            "goalTitle": resolved_goal_title,
            "columnMapping": dict(columns.mapping),
            "totalRows": total_rows,
            "validCount": valid_count,
            "skippedCount": skipped_count,
            "stageNames": stage_names,
            "previewTasks": preview_tasks,
            "warnings": warnings.to_list(),
            "goalId": None,
            "stageCount": stage_count,
            "taskCount": valid_count,
        }

    # 6. Single-transaction DB insert (never touches existing goals; caller commits).
    if valid_count == 0:
        raise ApiError(
            422,
            "CSV_EMPTY_OR_INVALID",
            "CSV 中未解析出任何有效任务，无法执行导入。",
        )

    priorities_present = {item.priority for item in parsed_tasks}
    if "HIGH" in priorities_present:
        goal_priority = "HIGH"
    elif "MEDIUM" in priorities_present:
        goal_priority = "MEDIUM"
    else:
        goal_priority = "LOW"

    due_dates = [item.due_date for item in parsed_tasks if item.due_date is not None]
    goal_due_date = max(due_dates) if due_dates else None
    source_label = _SOURCE_LABELS[detected_source]

    goal = Goal(
        user_id=user_id,
        title=resolved_goal_title,
        description=f"通过 CSV 迁移导入（来源：{source_label}，共 {valid_count} 项任务）"[:2000],
        category=f"csv:{detected_source}",
        priority=goal_priority,
        due_date=goal_due_date,
        weekly_available_minutes=None,
        completion_criteria=f"完成从{source_label}迁入的全部 {valid_count} 项任务"[:2000],
        revision=1,
    )
    session.add(goal)
    session.flush()

    stage_by_title: dict[str, Stage] = {}
    for order_idx, stage_name in enumerate(stage_names, start=1):
        stage = Stage(
            goal_id=goal.id,
            title=stage_name,
            order_index=order_idx,
        )
        session.add(stage)
        stage_by_title[stage_name] = stage
    session.flush()

    completed_now = datetime.now(UTC)
    for item in parsed_tasks:
        stage = stage_by_title[item.stage_title]
        task = Task(
            goal_id=goal.id,
            stage_id=stage.id,
            parent_task_id=None,
            title=item.title,
            status=item.status,
            due_date=item.due_date,
            priority=item.priority,
            planned_minutes=item.planned_minutes,
            completion_criteria=item.completion_criteria,
            completed_at=completed_now if item.status == "COMPLETED" else None,
        )
        session.add(task)
    session.flush()

    return {
        "dryRun": False,
        "imported": True,
        "detectedSource": detected_source,
        "goalTitle": resolved_goal_title,
        "columnMapping": dict(columns.mapping),
        "totalRows": total_rows,
        "validCount": valid_count,
        "skippedCount": skipped_count,
        "stageNames": stage_names,
        "previewTasks": preview_tasks,
        "warnings": warnings.to_list(),
        "goalId": goal.public_id,
        "stageCount": stage_count,
        "taskCount": valid_count,
    }


# ---------------------------------------------------------------------------
# Part 2: User Backup Export, Integrity Verification & System Audit Radar
# ---------------------------------------------------------------------------

BACKUP_COLLECTIONS: tuple[str, ...] = (
    "goals",
    "stages",
    "tasks",
    "executionLogs",
    "memories",
    "reviewCards",
    "personalSkills",
)

FORBIDDEN_SECRET_KEYS: frozenset[str] = frozenset(
    {
        "password_hash",
        "passwordHash",
        "api_key",
        "apiKey",
        "api_key_ciphertext",
        "apiKeyCiphertext",
        "bot_token_enc",
        "botTokenEnc",
        "token_hash",
        "tokenHash",
        "csrf_token_hash",
        "csrfTokenHash",
    }
)
_FORBIDDEN_SECRET_KEYS_LOWER: frozenset[str] = frozenset(
    key.lower() for key in FORBIDDEN_SECRET_KEYS
)
_SHA256_HEX_RE = re.compile(r"^[0-9a-f]{64}$")
_MAX_VERIFY_ISSUES = 50


def _format_iso_utc(value: datetime) -> str:
    dt = value.replace(tzinfo=UTC) if value.tzinfo is None else value.astimezone(UTC)
    return dt.isoformat().replace("+00:00", "Z")


def _format_optional_iso_utc(value: datetime | None) -> str | None:
    if value is None:
        return None
    return _format_iso_utc(value)


def _format_optional_iso_date(value: date | None) -> str | None:
    if value is None:
        return None
    return value.isoformat()


def _find_forbidden_secret_keys(obj: Any) -> list[str]:
    """Iteratively scan a nested JSON-like object for forbidden secret keys."""
    found: set[str] = set()
    stack: list[Any] = [obj]
    while stack:
        current = stack.pop()
        if isinstance(current, dict):
            for key, value in current.items():
                if isinstance(key, str) and (
                    key in FORBIDDEN_SECRET_KEYS
                    or key.lower() in _FORBIDDEN_SECRET_KEYS_LOWER
                ):
                    found.add(key)
                if isinstance(value, (dict, list, tuple)):
                    stack.append(value)
        elif isinstance(current, (list, tuple)):
            for item in current:
                if isinstance(item, (dict, list, tuple)):
                    stack.append(item)
    return sorted(found)


def _assert_no_forbidden_secret_keys(obj: Any, *, context: str) -> None:
    found = _find_forbidden_secret_keys(obj)
    if found:
        raise RuntimeError(
            f"{context} unexpectedly contained forbidden secret keys: {', '.join(found)}"
        )


def compute_backup_checksum(
    *,
    schema_version: str,
    exported_at: str,
    counts: dict[str, int],
    data: dict[str, list[dict[str, Any]]],
) -> str:
    """Compute canonical SHA-256 hex digest of a GoalRoute backup payload."""
    canonical_payload = {
        "schemaVersion": schema_version,
        "exportedAt": exported_at,
        "counts": counts,
        "data": data,
    }
    serialized = json.dumps(
        canonical_payload,
        sort_keys=True,
        separators=(",", ":"),
        ensure_ascii=False,
    ).encode("utf-8")
    return hashlib.sha256(serialized).hexdigest()


def build_user_backup_snapshot(
    session: Session,
    *,
    user_id: int,
) -> dict[str, Any]:
    """Build a deterministic, secret-free JSON backup snapshot for one user.

    Exports ONLY rows owned by ``user_id`` across the 7 portable collections
    using opaque ``public_id`` references and ISO-8601 UTC timestamps. Never
    reads or serializes credentials, auth sessions, model settings, or channel
    tokens.
    """
    goals = list(
        session.execute(
            select(Goal)
            .where(Goal.user_id == user_id)
            .order_by(Goal.created_at.asc(), Goal.id.asc())
        ).scalars()
    )
    goal_public_by_id: dict[int, str] = {goal.id: goal.public_id for goal in goals}
    goal_ids = list(goal_public_by_id.keys())

    stages: list[Stage] = (
        list(
            session.execute(
                select(Stage)
                .where(Stage.goal_id.in_(goal_ids))
                .order_by(Stage.created_at.asc(), Stage.id.asc())
            ).scalars()
        )
        if goal_ids
        else []
    )
    stage_public_by_id: dict[int, str] = {stage.id: stage.public_id for stage in stages}

    tasks: list[Task] = (
        list(
            session.execute(
                select(Task)
                .where(Task.goal_id.in_(goal_ids))
                .order_by(Task.created_at.asc(), Task.id.asc())
            ).scalars()
        )
        if goal_ids
        else []
    )
    task_public_by_id: dict[int, str] = {task.id: task.public_id for task in tasks}

    execution_logs: list[ExecutionLog] = (
        list(
            session.execute(
                select(ExecutionLog)
                .where(
                    ExecutionLog.user_id == user_id,
                    ExecutionLog.goal_id.in_(goal_ids),
                )
                .order_by(ExecutionLog.created_at.asc(), ExecutionLog.id.asc())
            ).scalars()
        )
        if goal_ids
        else []
    )

    memories = list(
        session.execute(
            select(UserMemoryItem)
            .where(UserMemoryItem.user_id == user_id)
            .order_by(UserMemoryItem.created_at.asc(), UserMemoryItem.id.asc())
        ).scalars()
    )

    review_cards = list(
        session.execute(
            select(ReviewCard)
            .where(ReviewCard.user_id == user_id)
            .order_by(ReviewCard.created_at.asc(), ReviewCard.id.asc())
        ).scalars()
    )

    personal_skills = list(
        session.execute(
            select(PersonalSkill)
            .where(PersonalSkill.user_id == user_id)
            .order_by(PersonalSkill.created_at.asc(), PersonalSkill.id.asc())
        ).scalars()
    )

    goals_data: list[dict[str, Any]] = [
        {
            "goalId": goal.public_id,
            "title": goal.title,
            "description": goal.description,
            "category": goal.category,
            "priority": goal.priority,
            "dueDate": _format_optional_iso_date(goal.due_date),
            "weeklyAvailableMinutes": goal.weekly_available_minutes,
            "completionCriteria": goal.completion_criteria,
            "revision": int(goal.revision),
            "createdAt": _format_iso_utc(goal.created_at),
            "updatedAt": _format_iso_utc(goal.updated_at),
        }
        for goal in goals
    ]

    stages_data: list[dict[str, Any]] = [
        {
            "stageId": stage.public_id,
            "goalId": goal_public_by_id[stage.goal_id],
            "title": stage.title,
            "orderIndex": int(stage.order_index),
            "createdAt": _format_iso_utc(stage.created_at),
            "updatedAt": _format_iso_utc(stage.updated_at),
        }
        for stage in stages
        if stage.goal_id in goal_public_by_id
    ]

    tasks_data: list[dict[str, Any]] = [
        {
            "taskId": task.public_id,
            "goalId": goal_public_by_id[task.goal_id],
            "stageId": stage_public_by_id[task.stage_id],
            "parentTaskId": (
                task_public_by_id.get(task.parent_task_id)
                if task.parent_task_id is not None
                else None
            ),
            "title": task.title,
            "status": task.status,
            "dueDate": _format_optional_iso_date(task.due_date),
            "priority": task.priority,
            "plannedMinutes": int(task.planned_minutes),
            "completionCriteria": task.completion_criteria,
            "completedAt": _format_optional_iso_utc(task.completed_at),
            "createdAt": _format_iso_utc(task.created_at),
            "updatedAt": _format_iso_utc(task.updated_at),
        }
        for task in tasks
        if task.goal_id in goal_public_by_id and task.stage_id in stage_public_by_id
    ]

    execution_logs_data: list[dict[str, Any]] = [
        {
            "logId": log.public_id,
            "goalId": goal_public_by_id[log.goal_id],
            "taskId": task_public_by_id[log.task_id],
            "actualMinutes": int(log.actual_minutes),
            "content": log.content,
            "blockedReason": log.blocked_reason,
            "recordedAt": _format_iso_utc(log.recorded_at),
            "createdAt": _format_iso_utc(log.created_at),
        }
        for log in execution_logs
        if log.goal_id in goal_public_by_id and log.task_id in task_public_by_id
    ]

    memories_data: list[dict[str, Any]] = [
        {
            "memoryId": item.public_id,
            "goalId": (
                goal_public_by_id.get(item.goal_id)
                if item.goal_id is not None
                else None
            ),
            "kind": item.kind,
            "content": item.content,
            "tags": [str(tag) for tag in (item.tags or [])],
            "confidence": float(item.confidence),
            "validFrom": _format_iso_utc(item.valid_from),
            "validTo": _format_optional_iso_utc(item.valid_to),
            "recallCount": int(item.recall_count),
            "lastRecalledAt": _format_optional_iso_utc(item.last_recalled_at),
            "createdAt": _format_iso_utc(item.created_at),
        }
        for item in memories
    ]

    review_cards_data: list[dict[str, Any]] = [
        {
            "cardId": card.public_id,
            "goalId": (
                goal_public_by_id.get(card.goal_id)
                if card.goal_id is not None
                else None
            ),
            "taskId": (
                task_public_by_id.get(card.task_id)
                if card.task_id is not None
                else None
            ),
            "front": card.front,
            "back": card.back,
            "easinessFactor": float(card.easiness_factor),
            "intervalDays": int(card.interval_days),
            "repetitions": int(card.repetitions),
            "dueDate": card.due_date.isoformat(),
            "lastReviewedAt": _format_optional_iso_utc(card.last_reviewed_at),
            "createdAt": _format_iso_utc(card.created_at),
        }
        for card in review_cards
    ]

    personal_skills_data: list[dict[str, Any]] = [
        {
            "skillId": skill.public_id,
            "slug": skill.slug,
            "title": skill.title,
            "triggerCondition": skill.trigger_condition,
            "strategy": skill.strategy,
            "markdownBody": skill.markdown_body,
            "enabled": bool(skill.enabled),
            "confidence": float(skill.confidence),
            "sourceLogCount": int(skill.source_log_count),
            "createdAt": _format_iso_utc(skill.created_at),
            "updatedAt": _format_iso_utc(skill.updated_at),
        }
        for skill in personal_skills
    ]

    data: dict[str, list[dict[str, Any]]] = {
        "goals": goals_data,
        "stages": stages_data,
        "tasks": tasks_data,
        "executionLogs": execution_logs_data,
        "memories": memories_data,
        "reviewCards": review_cards_data,
        "personalSkills": personal_skills_data,
    }
    counts: dict[str, int] = {key: len(data[key]) for key in BACKUP_COLLECTIONS}
    exported_at = _format_iso_utc(datetime.now(UTC))
    checksum = compute_backup_checksum(
        schema_version=BACKUP_SCHEMA_VERSION,
        exported_at=exported_at,
        counts=counts,
        data=data,
    )

    snapshot: dict[str, Any] = {
        "schemaVersion": BACKUP_SCHEMA_VERSION,
        "exportedAt": exported_at,
        "checksumSha256": checksum,
        "counts": counts,
        "data": data,
    }
    _assert_no_forbidden_secret_keys(snapshot, context="Backup snapshot")
    return snapshot


def verify_user_backup_snapshot(
    payload: dict[str, Any],
) -> dict[str, Any]:
    """Verify backup schema, constant-time SHA-256 checksum, counts, refs, and secret absence."""
    actual_counts: dict[str, int] = {key: 0 for key in BACKUP_COLLECTIONS}
    if not isinstance(payload, dict):
        return {
            "valid": False,
            "checksumMatch": False,
            "schemaVersion": None,
            "counts": actual_counts,
            "issues": ["Backup payload must be a JSON object."],
        }

    issues: list[str] = []

    def add_issue(message: str) -> None:
        if len(issues) < _MAX_VERIFY_ISSUES:
            issues.append(message)

    forbidden_found = _find_forbidden_secret_keys(payload)
    if forbidden_found:
        add_issue(
            f"Backup payload contains forbidden secret keys: {', '.join(forbidden_found)}."
        )

    expected_top_keys = (
        "schemaVersion",
        "exportedAt",
        "checksumSha256",
        "counts",
        "data",
    )
    for required_key in expected_top_keys:
        if required_key not in payload:
            add_issue(f"Missing required top-level field '{required_key}'.")

    extra_top_keys = sorted(
        str(key) for key in payload if key not in expected_top_keys
    )
    if extra_top_keys:
        add_issue(f"Unexpected top-level keys: {', '.join(extra_top_keys)}.")

    raw_schema_version = payload.get("schemaVersion")
    schema_version: str | None = (
        raw_schema_version if isinstance(raw_schema_version, str) else None
    )
    if "schemaVersion" in payload:
        if not isinstance(raw_schema_version, str):
            add_issue("Field 'schemaVersion' must be a string.")
        elif raw_schema_version != BACKUP_SCHEMA_VERSION:
            add_issue(
                f"Unsupported schemaVersion '{raw_schema_version}'; expected '{BACKUP_SCHEMA_VERSION}'."
            )

    raw_exported_at = payload.get("exportedAt")
    if "exportedAt" in payload:
        if not isinstance(raw_exported_at, str) or not raw_exported_at.strip():
            add_issue("Field 'exportedAt' must be a non-empty ISO-8601 string.")

    raw_data = payload.get("data")
    valid_sections: dict[str, list[dict[str, Any]]] = {}
    if "data" in payload:
        if not isinstance(raw_data, dict):
            add_issue("Field 'data' must be an object.")
        else:
            extra_data_keys = sorted(
                str(key) for key in raw_data if key not in BACKUP_COLLECTIONS
            )
            if extra_data_keys:
                add_issue(
                    f"Unexpected collection keys in 'data': {', '.join(extra_data_keys)}."
                )
            for key in BACKUP_COLLECTIONS:
                if key not in raw_data:
                    add_issue(f"Missing required collection 'data.{key}'.")
                    continue
                section = raw_data[key]
                if not isinstance(section, list):
                    add_issue(f"Collection 'data.{key}' must be a list.")
                    continue
                actual_counts[key] = len(section)
                if any(not isinstance(item, dict) for item in section):
                    add_issue(f"Every entry in 'data.{key}' must be a JSON object.")
                else:
                    valid_sections[key] = section

    raw_counts = payload.get("counts")
    if "counts" in payload:
        if not isinstance(raw_counts, dict):
            add_issue("Field 'counts' must be an object.")
        else:
            extra_count_keys = sorted(
                str(key) for key in raw_counts if key not in BACKUP_COLLECTIONS
            )
            if extra_count_keys:
                add_issue(
                    f"Unexpected keys in 'counts': {', '.join(extra_count_keys)}."
                )
            for key in BACKUP_COLLECTIONS:
                if key not in raw_counts:
                    add_issue(f"Missing required count field 'counts.{key}'.")
                    continue
                declared = raw_counts[key]
                if isinstance(declared, bool) or not isinstance(declared, int) or declared < 0:
                    add_issue(f"Field 'counts.{key}' must be a non-negative integer.")
                elif declared != actual_counts[key]:
                    add_issue(
                        f"Count mismatch for '{key}': declared {declared}, actual {actual_counts[key]}."
                    )

    # Referential consistency across collections.
    goals_list = valid_sections.get("goals")
    stages_list = valid_sections.get("stages")
    tasks_list = valid_sections.get("tasks")
    logs_list = valid_sections.get("executionLogs")
    memories_list = valid_sections.get("memories")
    cards_list = valid_sections.get("reviewCards")

    goal_ids: set[str] = set()
    if goals_list is not None:
        for idx, goal in enumerate(goals_list):
            goal_id = goal.get("goalId")
            if not isinstance(goal_id, str) or not goal_id.strip():
                add_issue(f"data.goals[{idx}] is missing a valid 'goalId'.")
            elif goal_id in goal_ids:
                add_issue(f"Duplicate goalId '{goal_id}' in data.goals.")
            else:
                goal_ids.add(goal_id)

    stage_ids: set[str] = set()
    stage_goal_by_id: dict[str, str] = {}
    if stages_list is not None:
        for idx, stage in enumerate(stages_list):
            stage_id = stage.get("stageId")
            stage_goal_id = stage.get("goalId")
            if not isinstance(stage_id, str) or not stage_id.strip():
                add_issue(f"data.stages[{idx}] is missing a valid 'stageId'.")
            elif stage_id in stage_ids:
                add_issue(f"Duplicate stageId '{stage_id}' in data.stages.")
            else:
                stage_ids.add(stage_id)
                if isinstance(stage_goal_id, str):
                    stage_goal_by_id[stage_id] = stage_goal_id

            if goals_list is not None:
                if not isinstance(stage_goal_id, str) or stage_goal_id not in goal_ids:
                    add_issue(
                        f"data.stages[{idx}] references unknown goalId '{stage_goal_id}'."
                    )

    task_ids: set[str] = set()
    if tasks_list is not None:
        for idx, task in enumerate(tasks_list):
            task_id = task.get("taskId")
            if not isinstance(task_id, str) or not task_id.strip():
                add_issue(f"data.tasks[{idx}] is missing a valid 'taskId'.")
            elif task_id in task_ids:
                add_issue(f"Duplicate taskId '{task_id}' in data.tasks.")
            else:
                task_ids.add(task_id)

        for idx, task in enumerate(tasks_list):
            task_id = task.get("taskId")
            task_goal_id = task.get("goalId")
            task_stage_id = task.get("stageId")
            parent_task_id = task.get("parentTaskId")

            if goals_list is not None and (
                not isinstance(task_goal_id, str) or task_goal_id not in goal_ids
            ):
                add_issue(
                    f"data.tasks[{idx}] references unknown goalId '{task_goal_id}'."
                )
            if stages_list is not None and (
                not isinstance(task_stage_id, str) or task_stage_id not in stage_ids
            ):
                add_issue(
                    f"data.tasks[{idx}] references unknown stageId '{task_stage_id}'."
                )
            elif (
                isinstance(task_stage_id, str)
                and task_stage_id in stage_goal_by_id
                and isinstance(task_goal_id, str)
                and stage_goal_by_id[task_stage_id] != task_goal_id
            ):
                add_issue(
                    f"data.tasks[{idx}] stageId '{task_stage_id}' does not belong to goalId '{task_goal_id}'."
                )

            if parent_task_id is not None:
                if not isinstance(parent_task_id, str) or parent_task_id not in task_ids:
                    add_issue(
                        f"data.tasks[{idx}] references unknown parentTaskId '{parent_task_id}'."
                    )
                elif isinstance(task_id, str) and parent_task_id == task_id:
                    add_issue(f"data.tasks[{idx}] cannot reference itself as parentTaskId.")

    if logs_list is not None:
        for idx, log in enumerate(logs_list):
            log_goal_id = log.get("goalId")
            log_task_id = log.get("taskId")
            if goals_list is not None and (
                not isinstance(log_goal_id, str) or log_goal_id not in goal_ids
            ):
                add_issue(
                    f"data.executionLogs[{idx}] references unknown goalId '{log_goal_id}'."
                )
            if tasks_list is not None and (
                not isinstance(log_task_id, str) or log_task_id not in task_ids
            ):
                add_issue(
                    f"data.executionLogs[{idx}] references unknown taskId '{log_task_id}'."
                )

    if memories_list is not None and goals_list is not None:
        for idx, mem in enumerate(memories_list):
            mem_goal_id = mem.get("goalId")
            if mem_goal_id is not None and (
                not isinstance(mem_goal_id, str) or mem_goal_id not in goal_ids
            ):
                add_issue(
                    f"data.memories[{idx}] references unknown goalId '{mem_goal_id}'."
                )

    if cards_list is not None:
        for idx, card in enumerate(cards_list):
            card_goal_id = card.get("goalId")
            card_task_id = card.get("taskId")
            if goals_list is not None and card_goal_id is not None and (
                not isinstance(card_goal_id, str) or card_goal_id not in goal_ids
            ):
                add_issue(
                    f"data.reviewCards[{idx}] references unknown goalId '{card_goal_id}'."
                )
            if tasks_list is not None and card_task_id is not None and (
                not isinstance(card_task_id, str) or card_task_id not in task_ids
            ):
                add_issue(
                    f"data.reviewCards[{idx}] references unknown taskId '{card_task_id}'."
                )

    # Constant-time SHA-256 checksum recomputation.
    checksum_match = False
    raw_checksum = payload.get("checksumSha256")
    if "checksumSha256" in payload:
        if not isinstance(raw_checksum, str) or _SHA256_HEX_RE.fullmatch(raw_checksum) is None:
            add_issue(
                "Field 'checksumSha256' must be a 64-character lowercase hex SHA-256 digest."
            )
        elif (
            isinstance(raw_schema_version, str)
            and isinstance(raw_exported_at, str)
            and isinstance(raw_counts, dict)
            and isinstance(raw_data, dict)
        ):
            try:
                expected_checksum = compute_backup_checksum(
                    schema_version=raw_schema_version,
                    exported_at=raw_exported_at,
                    counts=raw_counts,
                    data=raw_data,
                )
            except (TypeError, ValueError, RecursionError):
                add_issue(
                    "Backup payload could not be serialized canonically for checksum verification."
                )
            else:
                checksum_match = hmac.compare_digest(raw_checksum, expected_checksum)
                if not checksum_match:
                    add_issue(
                        "SHA-256 checksum mismatch: backup content does not match checksumSha256."
                    )

    return {
        "valid": checksum_match and len(issues) == 0,
        "checksumMatch": checksum_match,
        "schemaVersion": schema_version,
        "counts": actual_counts,
        "issues": issues,
    }


def run_user_system_audit(
    session: Session,
    *,
    user_id: int,
    settings: Settings,
) -> dict[str, Any]:
    """Run 6 live read-only integrity and readiness checks scoped to ``user_id``."""
    now = datetime.now(UTC)
    today_utc = now.date()

    # 1. Database response latency (live SELECT 1).
    t0 = time.perf_counter()
    session.execute(text("SELECT 1")).scalar_one()
    latency_ms = round((time.perf_counter() - t0) * 1000.0, 2)
    db_status: Literal["ok", "warn", "info"] = "ok" if latency_ms < 200.0 else "warn"
    db_detail = (
        "PostgreSQL SELECT 1 探活正常，响应迅速。"
        if db_status == "ok"
        else "PostgreSQL SELECT 1 响应超过 200 ms，建议检查连接池与数据库负载。"
    )

    # 2. Goals, stages & tasks structural integrity.
    goals = list(
        session.execute(select(Goal).where(Goal.user_id == user_id)).scalars()
    )
    goal_ids = [goal.id for goal in goals]
    stages: list[Stage] = (
        list(session.execute(select(Stage).where(Stage.goal_id.in_(goal_ids))).scalars())
        if goal_ids
        else []
    )
    tasks: list[Task] = (
        list(session.execute(select(Task).where(Task.goal_id.in_(goal_ids))).scalars())
        if goal_ids
        else []
    )

    stages_by_goal: dict[int, int] = {}
    for stage in stages:
        stages_by_goal[stage.goal_id] = stages_by_goal.get(stage.goal_id, 0) + 1

    tasks_by_goal: dict[int, int] = {}
    tasks_by_stage: dict[int, int] = {}
    for task in tasks:
        tasks_by_goal[task.goal_id] = tasks_by_goal.get(task.goal_id, 0) + 1
        tasks_by_stage[task.stage_id] = tasks_by_stage.get(task.stage_id, 0) + 1

    empty_goals = sum(
        1
        for goal in goals
        if stages_by_goal.get(goal.id, 0) == 0 or tasks_by_goal.get(goal.id, 0) == 0
    )
    empty_stages = sum(1 for stage in stages if tasks_by_stage.get(stage.id, 0) == 0)
    blocked_tasks = sum(1 for task in tasks if task.status == "BLOCKED")
    overdue_tasks = sum(
        1
        for task in tasks
        if task.status != "COMPLETED"
        and task.due_date is not None
        and task.due_date < today_utc
    )

    if not goals:
        gt_status: Literal["ok", "warn", "info"] = "info"
        gt_detail = "当前尚无目标记录，可通过规划创建或 CSV 迁移导入首份计划。"
    elif overdue_tasks > 0 or blocked_tasks > 0 or empty_goals > 0:
        gt_status = "warn"
        gt_detail = (
            f"检测到 {overdue_tasks} 项逾期未完成任务、{blocked_tasks} 项阻塞任务、"
            f"{empty_goals} 个空目标与 {empty_stages} 个空阶段。"
        )
    else:
        gt_status = "ok"
        gt_detail = (
            f"全部 {len(goals)} 个目标、{len(stages)} 个阶段与 {len(tasks)} 项任务结构完整，"
            f"无逾期与阻塞项（空阶段 {empty_stages} 个）。"
        )

    # 3. Completed tasks & execution logs consistency.
    logs = list(
        session.execute(
            select(ExecutionLog).where(ExecutionLog.user_id == user_id)
        ).scalars()
    )
    user_task_ids = {task.id for task in tasks}
    completed_tasks = [task for task in tasks if task.status == "COMPLETED"]
    completed_missing_ts = sum(1 for task in completed_tasks if task.completed_at is None)
    non_completed_with_ts = sum(
        1 for task in tasks if task.status != "COMPLETED" and task.completed_at is not None
    )
    negative_minute_logs = sum(1 for log in logs if log.actual_minutes < 0)
    orphan_logs = sum(1 for log in logs if log.task_id not in user_task_ids)
    logged_task_ids = {log.task_id for log in logs if log.task_id in user_task_ids}
    completed_backed_by_logs = sum(
        1 for task in completed_tasks if task.id in logged_task_ids
    )

    if (
        negative_minute_logs > 0
        or orphan_logs > 0
        or completed_missing_ts > 0
        or non_completed_with_ts > 0
    ):
        log_status: Literal["ok", "warn", "info"] = "warn"
        log_detail = (
            f"检测到一致性异常：负时长日志 {negative_minute_logs} 条、孤立日志 {orphan_logs} 条、"
            f"缺少完成时间的已完成任务 {completed_missing_ts} 项、"
            f"非完成态误带完成时间 {non_completed_with_ts} 项。"
        )
    elif not logs and not completed_tasks:
        log_status = "info"
        log_detail = "尚无执行日志与已完成任务记录，日志与完成态基线正常。"
    else:
        log_status = "ok"
        log_detail = (
            f"共 {len(logs)} 条执行日志均满足时长非负且任务关联有效；"
            f"{len(completed_tasks)} 项已完成任务均具备合法完成时间，"
            f"其中 {completed_backed_by_logs} 项有执行日志支撑。"
        )

    # 4. Pending proposal backlog (>7d staleness check).
    pending_proposals = list(
        session.execute(
            select(Proposal).where(
                Proposal.user_id == user_id,
                Proposal.status == "PENDING_REVIEW",
            )
        ).scalars()
    )
    stale_cutoff = now - timedelta(days=7)
    stale_proposals = 0
    for proposal in pending_proposals:
        created_utc = (
            proposal.created_at.replace(tzinfo=UTC)
            if proposal.created_at.tzinfo is None
            else proposal.created_at.astimezone(UTC)
        )
        if created_utc < stale_cutoff:
            stale_proposals += 1

    pending_count = len(pending_proposals)
    if stale_proposals > 0 or pending_count >= 5:
        proposal_status: Literal["ok", "warn", "info"] = "warn"
        proposal_detail = (
            f"当前有 {pending_count} 条待审提案（其中 {stale_proposals} 条超过 7 天未处理），"
            "建议及时确认或拒绝以避免计划漂移。"
        )
    elif pending_count > 0:
        proposal_status = "info"
        proposal_detail = f"当前有 {pending_count} 条近期生成的待审提案，均在 7 天以内。"
    else:
        proposal_status = "ok"
        proposal_detail = "无待审提案积压，计划审批队列保持清空。"

    # 5. Cognitive memory, patrol alerts, personal skills & SM-2 review cards.
    memory_rows = list(
        session.execute(
            select(UserMemoryItem).where(UserMemoryItem.user_id == user_id)
        ).scalars()
    )
    active_memories = 0
    for mem in memory_rows:
        if mem.valid_to is None:
            active_memories += 1
        else:
            valid_to_utc = (
                mem.valid_to.replace(tzinfo=UTC)
                if mem.valid_to.tzinfo is None
                else mem.valid_to.astimezone(UTC)
            )
            if valid_to_utc > now:
                active_memories += 1

    open_alert_severities = list(
        session.execute(
            select(PatrolAlert.severity).where(
                PatrolAlert.user_id == user_id,
                PatrolAlert.status == "OPEN",
            )
        ).scalars()
    )
    open_alerts = len(open_alert_severities)
    critical_alerts = sum(1 for severity in open_alert_severities if severity == "critical")

    enabled_skills = int(
        session.execute(
            select(func.count(PersonalSkill.id)).where(
                PersonalSkill.user_id == user_id,
                PersonalSkill.enabled.is_(True),
            )
        ).scalar_one()
    )

    card_due_dates = list(
        session.execute(
            select(ReviewCard.due_date).where(ReviewCard.user_id == user_id)
        ).scalars()
    )
    total_cards = len(card_due_dates)
    due_cards = sum(1 for due in card_due_dates if due <= today_utc)
    overdue_cards = sum(1 for due in card_due_dates if due < today_utc)

    if critical_alerts > 0 or open_alerts > 0 or overdue_cards > 0:
        cog_status: Literal["ok", "warn", "info"] = "warn"
        cog_detail = (
            f"活跃记忆 {active_memories} 条、启用技能 {enabled_skills} 项；"
            f"当前存在 {open_alerts} 条未处理巡检告警（高危 {critical_alerts} 条）"
            f"与 {due_cards} 张待复习卡片（逾期 {overdue_cards} 张）。"
        )
    elif active_memories == 0 and enabled_skills == 0 and total_cards == 0:
        cog_status = "info"
        cog_detail = "尚无个人记忆、技能卡与 SM-2 复习卡，认知底座处于初始空态。"
    else:
        cog_status = "ok"
        cog_detail = (
            f"活跃记忆 {active_memories} 条、启用技能 {enabled_skills} 项、"
            f"复习卡 {total_cards} 张（待复习 {due_cards} 张），无未处理巡检告警。"
        )

    # 6. Model provider & multi-channel readiness (ZERO secret exposure).
    model_desc = describe_model_settings(settings, session)
    effective_provider = str(model_desc.get("effective") or "deterministic")
    configured_provider = str(model_desc.get("provider") or "mock")
    is_fallback = bool(model_desc.get("fallback", False))
    api_key_state = str(model_desc.get("apiKeyState") or "missing")

    # Select ONLY non-secret status/mode columns (never bot_token_enc).
    wechat_row = session.execute(
        select(WechatBinding.mode, WechatBinding.status).where(
            WechatBinding.user_id == user_id
        )
    ).one_or_none()
    wechat_status = str(wechat_row.status) if wechat_row is not None else "UNBOUND"
    wechat_mode = str(wechat_row.mode) if wechat_row is not None else "NONE"

    pending_telemetry = int(
        session.execute(
            select(func.count(PendingTelemetryRecord.id)).where(
                PendingTelemetryRecord.user_id == user_id,
                PendingTelemetryRecord.status == "PENDING",
            )
        ).scalar_one()
    )

    if is_fallback or api_key_state == "undecryptable" or pending_telemetry >= 10:
        mc_status: Literal["ok", "warn", "info"] = "warn"
    elif pending_telemetry > 0:
        mc_status = "info"
    else:
        mc_status = "ok"

    fallback_note = "（已自动回退至本地确定性引擎）" if is_fallback else ""
    key_note = "；模型密钥不可解密，请重新配置" if api_key_state == "undecryptable" else ""
    wechat_note = (
        f"微信通道已绑定（{wechat_mode}）"
        if wechat_status == "BOUND"
        else f"微信通道状态 {wechat_status}"
    )
    mc_detail = (
        f"当前生效模型提供方：{effective_provider}（配置项：{configured_provider}）"
        f"{fallback_note}{key_note}；{wechat_note}；待确认外部遥测 {pending_telemetry} 条。"
    )

    checks: list[dict[str, Any]] = [
        {
            "id": "dbLatency",
            "label": "数据库响应延迟",
            "status": db_status,
            "metric": f"{latency_ms:.1f} ms",
            "detail": db_detail,
        },
        {
            "id": "goalsTasksIntegrity",
            "label": "目标与任务结构完整性",
            "status": gt_status,
            "metric": f"{len(goals)} 目标 / {len(stages)} 阶段 / {len(tasks)} 任务",
            "detail": gt_detail,
        },
        {
            "id": "executionLogConsistency",
            "label": "执行日志与完成态一致性",
            "status": log_status,
            "metric": f"{len(logs)} 日志 / {completed_backed_by_logs}/{len(completed_tasks)} 已完成有记录",
            "detail": log_detail,
        },
        {
            "id": "proposalBacklog",
            "label": "待审提案积压状态",
            "status": proposal_status,
            "metric": f"{pending_count} 待审 / {stale_proposals} 超7天",
            "detail": proposal_detail,
        },
        {
            "id": "cognitiveMemoryHealth",
            "label": "认知记忆与复盘健康度",
            "status": cog_status,
            "metric": (
                f"{active_memories} 记忆 / {open_alerts} 告警 / "
                f"{enabled_skills} 技能 / {due_cards} 待复习"
            ),
            "detail": cog_detail,
        },
        {
            "id": "modelChannelReadiness",
            "label": "模型与多通道就绪状态",
            "status": mc_status,
            "metric": (
                f"{effective_provider} / 微信:{wechat_status} / 待确认遥测:{pending_telemetry}"
            ),
            "detail": mc_detail,
        },
    ]

    warn_penalties: dict[str, int] = {
        "dbLatency": 20,
        "goalsTasksIntegrity": 12,
        "executionLogConsistency": 15,
        "proposalBacklog": 10,
        "cognitiveMemoryHealth": 10,
        "modelChannelReadiness": 10,
    }
    score = 100
    ok_count = 0
    warn_count = 0
    info_count = 0
    for check in checks:
        status_val = check["status"]
        if status_val == "ok":
            ok_count += 1
        elif status_val == "warn":
            warn_count += 1
            score -= warn_penalties.get(check["id"], 10)
        else:
            info_count += 1
            score -= 2

    health_score = max(0, min(100, int(score)))
    summary = (
        f"系统自检完成：综合健康分 {health_score}/100，"
        f"6 项检查中 {ok_count} 项正常、{warn_count} 项需关注、{info_count} 项提示。"
    )

    result: dict[str, Any] = {
        "checkedAt": _format_iso_utc(now),
        "healthScore": health_score,
        "summary": summary,
        "checks": checks,
    }
    _assert_no_forbidden_secret_keys(result, context="System audit")
    return result


__all__ = [
    "BACKUP_COLLECTIONS",
    "BACKUP_SCHEMA_VERSION",
    "FORBIDDEN_SECRET_KEYS",
    "MAX_BACKUP_VERIFY_BYTES",
    "MAX_CSV_BYTES",
    "MAX_CSV_ROWS",
    "build_user_backup_snapshot",
    "compute_backup_checksum",
    "import_csv_plan",
    "run_user_system_audit",
    "verify_user_backup_snapshot",
]
