"""China-native connectors, importers, push tester, and presets (GoalRoute 4.0 B8).

Provides six strictly user-scoped capabilities with zero new DB tables and zero
new pip dependencies:
1. ``parse_bilibili_course``: Extracts a valid BV id, fetches public Bilibili
   metadata via ``httpx.get(..., follow_redirects=False)``, applies personal
   cognitive optimism calibration, produces a staged course plan, and optionally
   persists ``Goal`` + ``Stage`` + ``Task`` + ``GoalAudit`` in one transaction.
2. ``clip_url_or_text``: Hardened SSRF-guarded streaming URL clipper (public
   ``http``/``https`` only, userinfo/localhost/private/loopback/link-local/
   CGNAT/reserved/decimal/IPv6-mapped IP rejection, ``socket.getaddrinfo``
   verification on every resolved address, ``follow_redirects=False``, 100KB
   hard streaming cap) with HTML extraction, action items, staged plan draft,
   and idempotent SM-2 ``review_cards`` persistence.
3. ``pull_leetcode_cn_progress``: Queries ``https://leetcode.cn/graphql/`` via
   ``httpx.post(..., follow_redirects=False)`` and stages progress idempotently
   into ``pending_telemetry_records(source='leetcode', status='PENDING')``.
   NEVER writes ``execution_logs`` and NEVER advances ``goals.revision``.
4. ``pull_gitee_public_events``: Fetches Gitee public events via
   ``httpx.get(..., follow_redirects=False)`` and stages idempotently into
   ``pending_telemetry_records(source='github', external_event_id='gitee:...',
   status='PENDING')`` with ``payload={'provider': 'gitee', 'connectorSource':
   'gitee', ...}`` to satisfy PostgreSQL ``ck_pending_telemetry_records_source_allowed``.
   NEVER writes ``execution_logs`` and NEVER advances ``goals.revision``.
5. ``send_channel_push_test``: Strictly allowlisted HTTPS webhook/key push
   tester for Bark, WeCom, ServerChan Turbo, Feishu, and DingTalk via
   ``httpx.post(..., follow_redirects=False)``. Zero hardcoded secrets and zero
   secret/URL echoing in error messages.
6. ``get_china_integration_presets``: Read-only ModelScope hosted MCP presets
   and six China/local OpenAI-Compatible LLM provider presets.

Mock seams for tests:
- ``httpx.get`` (Bilibili view API, Gitee public events API)
- ``httpx.post`` (LeetCode CN GraphQL API, 5-channel push test)
- ``httpx.stream`` / ``httpx.Client`` (URL clip streaming GET)
- ``socket.getaddrinfo`` (URL clip DNS resolution before HTTP fetch)
"""

from __future__ import annotations

import hashlib
import html
import ipaddress
import json
import math
import re
import socket
import time
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta
from html.parser import HTMLParser
from typing import Any, Literal
from urllib.parse import SplitResult, parse_qs, urlencode, urljoin, urlsplit

import httpx
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.errors import ApiError
from app.models.channels_telemetry import PendingTelemetryRecord, ReviewCard
from app.models.entities import Goal, GoalAudit, Stage, Task, User
from app.services.cognitive_twin import build_cognitive_profile, resolve_user_zone
from app.services.integrations.events import clamp_text
from app.services.integrations.github import filter_invisible_characters
from app.services.integrations.telemetry_inbox import (
    MAX_SUMMARY_LENGTH,
    MAX_TITLE_LENGTH,
    auto_match_goal_and_task_for_source,
    ingest_pending_record,
    resolve_owned_goal,
    resolve_record_references,
)
from app.services.memory import sm2

# ---------------------------------------------------------------------------
# Endpoint constants & regex allowlists
# ---------------------------------------------------------------------------

BILIBILI_VIEW_URL_TEMPLATE = "https://api.bilibili.com/x/web-interface/view?bvid={bvid}"
BILIBILI_TIMEOUT_SECONDS = 5.0
BILIBILI_BVID_PATTERN = re.compile(r"(?<![0-9A-Za-z])(BV[0-9A-Za-z]{10})(?![0-9A-Za-z])")

URL_CLIP_TIMEOUT_SECONDS = 5.0
URL_CLIP_MAX_BYTES = 102_400  # 100 KB hard streaming cap

LEETCODE_CN_GRAPHQL_URL = "https://leetcode.cn/graphql/"
LEETCODE_CN_TIMEOUT_SECONDS = 5.0
LEETCODE_USERNAME_PATTERN = re.compile(r"^[A-Za-z0-9_-]{1,40}$")

GITEE_EVENTS_URL_TEMPLATE = "https://gitee.com/api/v5/users/{username}/events/public?limit=10"
GITEE_TIMEOUT_SECONDS = 5.0
GITEE_USERNAME_PATTERN = re.compile(r"^[A-Za-z0-9](?:[A-Za-z0-9._-]{0,38}[A-Za-z0-9])?$")

PUSH_TIMEOUT_SECONDS = 5.0
PushChannel = Literal["bark", "wecom", "serverchan", "feishu", "dingtalk"]
UrlClipMode = Literal["goal_draft", "flashcards"]

_BROWSER_USER_AGENT = (
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) "
    "AppleWebKit/537.36 (KHTML, like Gecko) GoalRoute/4.0 Safari/537.36"
)

_CONTROL_CHAR_RE = re.compile(r"[\x00-\x1f\x7f]")
_WHITESPACE_RE = re.compile(r"\s")
_NUMERIC_HOST_RE = re.compile(r"^(?:0x[0-9a-f]+|0[0-7]*|[0-9]+)$")
_DNS_HOSTNAME_CHARS_RE = re.compile(r"^[a-z0-9.-]+$")
_DNS_LABEL_RE = re.compile(r"^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$")

_BILIBILI_MAX_TOTAL_MINUTES = 60_000
_BILIBILI_MAX_DURATION_SECONDS = _BILIBILI_MAX_TOTAL_MINUTES * 60

_BLOCKED_HOST_EXACT = frozenset({"localhost", "localhost.localdomain"})
_BLOCKED_HOST_SUFFIXES = (
    ".localhost",
    ".local",
    ".internal",
    ".localdomain",
    ".home.arpa",
)

_CGNAT_NETWORK = ipaddress.IPv4Network("100.64.0.0/10")
_LINK_LOCAL_V4_NETWORK = ipaddress.IPv4Network("169.254.0.0/16")
_BENCHMARK_V4_NETWORK = ipaddress.IPv4Network("198.18.0.0/15")
_NAT64_WELL_KNOWN_NETWORK = ipaddress.IPv6Network("64:ff9b::/96")
_NAT64_LOCAL_NETWORK = ipaddress.IPv6Network("64:ff9b:1::/48")
_IPV4_TRANSLATED_NETWORK = ipaddress.IPv6Network("::ffff:0:0/96")
_IPV4_COMPAT_NETWORK = ipaddress.IPv6Network("::/96")

_BARK_KEY_RE = re.compile(r"^[A-Za-z0-9_-]{8,64}$")
_BARK_PATH_RE = re.compile(r"^/([A-Za-z0-9_-]{8,64})/?$")
_WECOM_KEY_RE = re.compile(r"^[A-Za-z0-9-]{8,128}$")
_SERVERCHAN_KEY_RE = re.compile(r"^SCT[A-Za-z0-9]{8,80}$")
_SERVERCHAN_PATH_RE = re.compile(r"^/(SCT[A-Za-z0-9]{8,80})\.send$")
_FEISHU_PATH_RE = re.compile(r"^/open-apis/bot/v2/hook/([A-Za-z0-9_-]{8,128})$")
_DINGTALK_TOKEN_RE = re.compile(r"^[A-Za-z0-9]{16,128}$")
_DINGTALK_TIMESTAMP_RE = re.compile(r"^[0-9]{10,16}$")
_DINGTALK_SIGN_RE = re.compile(r"^[A-Za-z0-9+/=%_-]{16,256}$")

_CHANNEL_LABELS: dict[PushChannel, str] = {
    "bark": "Bark",
    "wecom": "企业微信机器人",
    "serverchan": "Server酱 Turbo",
    "feishu": "飞书自定义机器人",
    "dingtalk": "钉钉自定义机器人",
}

_LEETCODE_CN_PROGRESS_QUERY = (
    "query userQuestionProgress($userSlug: String!) {\n"
    "  userProfileUserQuestionProgressV2(userSlug: $userSlug) {\n"
    "    numAcceptedQuestions {\n"
    "      count\n"
    "      difficulty\n"
    "    }\n"
    "  }\n"
    "}"
)


@dataclass(frozen=True)
class _StagedTelemetryCandidate:
    external_event_id: str
    title: str
    summary: str
    observed_minutes: int
    payload: dict[str, Any]


@dataclass(frozen=True)
class _ParsedCoursePage:
    title: str
    minutes: int


@dataclass(frozen=True)
class _PushTarget:
    url: str
    payload: dict[str, Any]


# ---------------------------------------------------------------------------
# Shared utilities
# ---------------------------------------------------------------------------


def _ensure_utc(value: datetime) -> datetime:
    if value.tzinfo is None:
        return value.replace(tzinfo=UTC)
    return value.astimezone(UTC)


def _user_today(user: User, now: datetime | None = None) -> date:
    current_utc = _ensure_utc(now) if now is not None else datetime.now(UTC)
    zone = resolve_user_zone(user.timezone)
    return current_utc.astimezone(zone).date()


def _clean_text(value: Any, *, max_len: int = 500, default: str = "") -> str:
    if not isinstance(value, str):
        return default
    cleaned = filter_invisible_characters(value)
    cleaned = _CONTROL_CHAR_RE.sub(" ", cleaned)
    cleaned = re.sub(r"\s+", " ", cleaned).strip()
    if not cleaned:
        return default
    return clamp_text(cleaned, max_len)


def _safe_nonneg_int(value: Any, default: int = 0) -> int:
    if isinstance(value, bool):
        return default
    if isinstance(value, int):
        return max(0, value)
    if isinstance(value, float):
        if not math.isfinite(value):
            return default
        return max(0, int(value))
    if isinstance(value, str):
        stripped = value.strip()
        if stripped.isdigit():
            return int(stripped)
    return default


def _serialize_pending_record(
    record: PendingTelemetryRecord,
    *,
    goal_map: dict[int, str],
    task_map: dict[int, str],
    title_map: dict[int, str],
) -> dict[str, Any]:
    return {
        "recordId": record.public_id,
        "source": record.source,
        "externalEventId": record.external_event_id,
        "goalId": goal_map.get(record.goal_id) if record.goal_id is not None else None,
        "taskId": task_map.get(record.task_id) if record.task_id is not None else None,
        "matchedTaskTitle": title_map.get(record.task_id) if record.task_id is not None else None,
        "title": record.title,
        "summary": record.summary,
        "observedMinutes": record.observed_minutes,
        "payload": dict(record.payload or {}),
        "status": record.status,
        "createdAt": _ensure_utc(record.created_at),
        "resolvedAt": _ensure_utc(record.resolved_at) if record.resolved_at is not None else None,
    }


def _distribute_calibrated_minutes(
    raw_minutes: list[int],
    target_total: int,
    *,
    min_each: int = 10,
    max_each: int = 480,
) -> list[int]:
    """Scale task minutes proportionally so sum matches ``target_total`` closely."""

    if not raw_minutes:
        return []
    min_total = len(raw_minutes) * min_each
    max_total = len(raw_minutes) * max_each
    clamped_target = max(min_total, min(max_total, int(target_total)))
    raw_sum = sum(max(1, m) for m in raw_minutes)
    scaled = [
        max(min_each, min(max_each, int(round(max(1, m) * clamped_target / raw_sum))))
        for m in raw_minutes
    ]
    diff = clamped_target - sum(scaled)
    if diff != 0 and scaled:
        step = 1 if diff > 0 else -1
        remaining = abs(diff)
        idx = 0
        guard = remaining * len(scaled) + len(scaled)
        while remaining > 0 and guard > 0:
            guard -= 1
            pos = idx % len(scaled)
            candidate = scaled[pos] + step
            if min_each <= candidate <= max_each:
                scaled[pos] = candidate
                remaining -= 1
            idx += 1
    return scaled


def _assign_task_due_dates(
    stages: list[dict[str, Any]],
    *,
    start_date: date,
    weekly_available_minutes: int,
) -> date:
    """Assign realistic sequential due dates across weeks respecting weekly capacity."""

    daily_budget = max(30, math.ceil(weekly_available_minutes / 5))
    cursor_date = start_date + timedelta(days=1)
    accumulated_today = 0
    last_due = cursor_date

    for stage in stages:
        for task in stage["tasks"]:
            minutes = int(task["plannedMinutes"])
            if accumulated_today > 0 and accumulated_today + minutes > daily_budget:
                days_step = max(1, math.ceil(accumulated_today / daily_budget))
                cursor_date = cursor_date + timedelta(days=days_step)
                accumulated_today = 0
            task["dueDate"] = cursor_date.isoformat()
            last_due = cursor_date
            accumulated_today += minutes
            if accumulated_today >= daily_budget:
                cursor_date = cursor_date + timedelta(days=1)
                accumulated_today = 0

    return last_due


def _persist_goal_from_draft(
    session: Session,
    *,
    user: User,
    title: str,
    description: str,
    category: str,
    weekly_available_minutes: int,
    completion_criteria: str,
    stages_draft: list[dict[str, Any]],
    due_date: date,
    audit_reason: str,
    now: datetime,
) -> Goal:
    """Persist Goal + Stage + Task + GoalAudit in the caller's active transaction."""

    goal = Goal(
        user_id=user.id,
        title=clamp_text(title, 200),
        description=clamp_text(description, 2000) if description else None,
        category=clamp_text(category, 100),
        priority="HIGH",
        due_date=due_date,
        weekly_available_minutes=max(0, int(weekly_available_minutes)),
        completion_criteria=clamp_text(completion_criteria, 2000),
        revision=1,
    )
    session.add(goal)
    session.flush()
    session.refresh(goal)

    session.add(
        GoalAudit(
            user_id=user.id,
            goal_id=goal.id,
            entity_type="GOAL",
            entity_public_id=goal.public_id,
            operation="CREATE",
            before_snapshot=None,
            after_snapshot={
                "goalId": goal.public_id,
                "title": goal.title,
                "description": goal.description,
                "category": goal.category,
                "priority": goal.priority,
                "dueDate": goal.due_date.isoformat() if goal.due_date else None,
                "weeklyAvailableMinutes": goal.weekly_available_minutes,
                "completionCriteria": goal.completion_criteria,
            },
            reason=clamp_text(audit_reason, 500),
            source_version_before=1,
            source_version_after=1,
            proposal_id=None,
            confirmation_id=None,
            actor="USER",
            created_at=now,
        )
    )

    for stage_idx, stage_item in enumerate(stages_draft, start=1):
        stage_order = max(1, int(stage_item.get("orderIndex", stage_idx)))
        stage = Stage(
            goal_id=goal.id,
            title=clamp_text(str(stage_item["title"]), 200),
            order_index=stage_order,
        )
        session.add(stage)
        session.flush()
        session.refresh(stage)

        session.add(
            GoalAudit(
                user_id=user.id,
                goal_id=goal.id,
                entity_type="STAGE",
                entity_public_id=stage.public_id,
                operation="CREATE",
                before_snapshot=None,
                after_snapshot={
                    "stageId": stage.public_id,
                    "title": stage.title,
                    "order": stage.order_index,
                },
                reason=clamp_text(audit_reason, 500),
                source_version_before=1,
                source_version_after=1,
                proposal_id=None,
                confirmation_id=None,
                actor="USER",
                created_at=now,
            )
        )

        for task_item in stage_item["tasks"]:
            priority = str(task_item.get("priority", "MEDIUM")).upper()
            if priority not in ("LOW", "MEDIUM", "HIGH"):
                priority = "MEDIUM"
            raw_due = task_item.get("dueDate")
            task_due: date | None = None
            if isinstance(raw_due, str) and raw_due:
                try:
                    task_due = date.fromisoformat(raw_due[:10])
                except ValueError:
                    task_due = due_date

            task = Task(
                goal_id=goal.id,
                stage_id=stage.id,
                parent_task_id=None,
                title=clamp_text(str(task_item["title"]), 200),
                status="TODO",
                due_date=task_due,
                priority=priority,
                planned_minutes=max(0, int(task_item.get("plannedMinutes", 30))),
                completion_criteria=clamp_text(
                    str(task_item.get("completionCriteria") or "完成本节学习并输出复盘笔记"),
                    2000,
                ),
            )
            session.add(task)
            session.flush()
            session.refresh(task)

            session.add(
                GoalAudit(
                    user_id=user.id,
                    goal_id=goal.id,
                    entity_type="TASK",
                    entity_public_id=task.public_id,
                    operation="CREATE",
                    before_snapshot=None,
                    after_snapshot={
                        "taskId": task.public_id,
                        "title": task.title,
                        "stageRef": stage.public_id,
                        "parentTaskRef": None,
                        "status": task.status,
                        "dueDate": task.due_date.isoformat() if task.due_date else None,
                        "priority": task.priority,
                        "plannedMinutes": task.planned_minutes,
                        "completionCriteria": task.completion_criteria,
                    },
                    reason=clamp_text(audit_reason, 500),
                    source_version_before=1,
                    source_version_after=1,
                    proposal_id=None,
                    confirmation_id=None,
                    actor="USER",
                    created_at=now,
                )
            )

    return goal


# ---------------------------------------------------------------------------
# 1. Bilibili Course Importer
# ---------------------------------------------------------------------------


def extract_bvid(url_or_bvid: str) -> str:
    """Extract and validate a canonical Bilibili BV id (``BV`` + 10 alnum chars)."""

    if not isinstance(url_or_bvid, str):
        raise ApiError(422, "INVALID_REQUEST", "Invalid Bilibili URL or BV id.")
    cleaned = filter_invisible_characters(url_or_bvid).strip()
    if not cleaned or _CONTROL_CHAR_RE.search(cleaned):
        raise ApiError(422, "INVALID_REQUEST", "Invalid Bilibili URL or BV id.")
    match = BILIBILI_BVID_PATTERN.search(cleaned)
    if match is None:
        raise ApiError(
            422,
            "INVALID_REQUEST",
            "Could not extract a valid Bilibili BV id (expected BV followed by 10 alphanumeric characters).",
        )
    return match.group(1)


def _group_course_pages_into_stages(
    pages: list[_ParsedCoursePage],
    *,
    course_title: str,
) -> list[dict[str, Any]]:
    """Group parsed video pages into 1..4 clean learning stages with bounded tasks."""

    if not pages:
        pages = [
            _ParsedCoursePage(title=f"精读主课：{clamp_text(course_title, 120)}", minutes=45),
            _ParsedCoursePage(title="核心案例复现与代码实操", minutes=45),
            _ParsedCoursePage(title="知识复盘与验收输出", minutes=30),
        ]

    # Merge overly granular multi-P courses (>24 episodes) into grouped chapter tasks.
    normalized_pages: list[_ParsedCoursePage] = []
    if len(pages) > 24:
        bucket_size = math.ceil(len(pages) / 16)
        for start in range(0, len(pages), bucket_size):
            chunk = pages[start : start + bucket_size]
            end_idx = start + len(chunk)
            first_title = clamp_text(chunk[0].title, 80)
            merged_title = f"P{start + 1}-P{end_idx} · {first_title}"
            merged_minutes = max(15, min(240, sum(p.minutes for p in chunk)))
            normalized_pages.append(_ParsedCoursePage(title=merged_title, minutes=merged_minutes))
    else:
        normalized_pages = list(pages)

    total_items = len(normalized_pages)
    if total_items <= 2:
        stage_count = 1
    elif total_items <= 5:
        stage_count = 2
    elif total_items <= 12:
        stage_count = 3
    else:
        stage_count = 4

    stage_names_by_count: dict[int, tuple[str, ...]] = {
        1: ("核心主课与实战验收",),
        2: ("阶段 1 · 基础导入与核心概念", "阶段 2 · 实战演练与总结输出"),
        3: (
            "阶段 1 · 入门搭建与核心基础",
            "阶段 2 · 核心模块深度实战",
            "阶段 3 · 综合复盘与成果验收",
        ),
        4: (
            "阶段 1 · 基础体系与环境准备",
            "阶段 2 · 核心原理与模块精讲",
            "阶段 3 · 工程实战与专题进阶",
            "阶段 4 · 复盘验收与知识沉淀",
        ),
    }
    stage_titles = stage_names_by_count[stage_count]

    stages: list[dict[str, Any]] = []
    base_size, remainder = divmod(total_items, stage_count)
    cursor = 0
    for idx in range(stage_count):
        take = base_size + (1 if idx < remainder else 0)
        slice_pages = normalized_pages[cursor : cursor + take]
        cursor += take
        if not slice_pages:
            continue
        stage_tasks: list[dict[str, Any]] = []
        for local_idx, page in enumerate(slice_pages):
            if idx == 0 and local_idx == 0:
                priority = "HIGH"
            elif idx == stage_count - 1 and local_idx == len(slice_pages) - 1:
                priority = "HIGH"
            elif page.minutes >= 45:
                priority = "HIGH"
            elif page.minutes <= 20:
                priority = "LOW"
            else:
                priority = "MEDIUM"
            stage_tasks.append(
                {
                    "title": clamp_text(page.title, 200),
                    "plannedMinutes": max(10, min(360, page.minutes)),
                    "priority": priority,
                    "completionCriteria": clamp_text(
                        f"看完「{clamp_text(page.title, 80)}」并输出至少 3 条结构化笔记或可运行练习",
                        2000,
                    ),
                    "dueDate": "",
                }
            )
        stages.append(
            {
                "title": stage_titles[idx],
                "orderIndex": len(stages) + 1,
                "tasks": stage_tasks,
            }
        )
    return stages


def parse_bilibili_course(
    session: Session,
    *,
    user: User,
    url_or_bvid: str,
    weekly_available_minutes: int = 360,
    apply_cognitive_calibration: bool = True,
    create_goal: bool = False,
    now: datetime | None = None,
) -> dict[str, Any]:
    """Parse a Bilibili video/course into a calibrated GoalRoute learning plan."""

    bvid = extract_bvid(url_or_bvid)
    current_utc = _ensure_utc(now) if now is not None else datetime.now(UTC)
    today = _user_today(user, current_utc)
    weekly_budget = max(60, min(4200, int(weekly_available_minutes)))

    url = BILIBILI_VIEW_URL_TEMPLATE.format(bvid=bvid)
    source: Literal["bilibili_live", "offline_fallback"] = "offline_fallback"
    course_title = f"B站系统实战课程 · {bvid}"
    author = "B站精选 UP 主（离线估算草案）"
    course_desc = f"基于 B站视频 {bvid} 自动生成的结构化课程学习计划草案。"
    parsed_pages: list[_ParsedCoursePage] = []
    live_total_minutes: int | None = None

    try:
        response = httpx.get(
            url,
            headers={
                "User-Agent": _BROWSER_USER_AGENT,
                "Referer": "https://www.bilibili.com",
                "Accept": "application/json",
            },
            timeout=BILIBILI_TIMEOUT_SECONDS,
            follow_redirects=False,
        )
    except (httpx.HTTPError, TimeoutError, OSError):
        response = None

    if response is not None and response.status_code == 200:
        try:
            body = response.json()
        except (ValueError, TypeError):
            body = None
        if (
            isinstance(body, dict)
            and body.get("code") == 0
            and isinstance(body.get("data"), dict)
            and body["data"]
        ):
            data = body["data"]
            source = "bilibili_live"
            course_title = _clean_text(data.get("title"), max_len=180, default=f"B站课程 · {bvid}")
            owner = data.get("owner")
            if isinstance(owner, dict):
                author = _clean_text(owner.get("name"), max_len=100, default="B站 UP 主")
            else:
                author = "B站 UP 主"
            desc_clean = _clean_text(data.get("desc"), max_len=1200, default="")
            course_desc = desc_clean or f"来自 B站 UP 主 {author} 的课程视频（{bvid}）。"

            raw_pages = data.get("pages")
            if isinstance(raw_pages, list):
                for idx, page_item in enumerate(raw_pages, start=1):
                    if not isinstance(page_item, dict):
                        continue
                    part_title = _clean_text(
                        page_item.get("part"),
                        max_len=160,
                        default=f"第 {idx} 节课程内容",
                    )
                    dur_sec = _safe_nonneg_int(page_item.get("duration"))
                    part_minutes = max(10, min(360, round(dur_sec / 60))) if dur_sec > 0 else 25
                    parsed_pages.append(
                        _ParsedCoursePage(
                            title=f"P{idx} · {part_title}",
                            minutes=part_minutes,
                        )
                    )

            total_dur_sec = min(
                _BILIBILI_MAX_DURATION_SECONDS,
                _safe_nonneg_int(data.get("duration")),
            )
            if total_dur_sec > 0:
                live_total_minutes = min(
                    _BILIBILI_MAX_TOTAL_MINUTES,
                    max(15, round(total_dur_sec / 60)),
                )

    if source == "offline_fallback":
        parsed_pages = [
            _ParsedCoursePage(title=f"P1 · {bvid} 课程路线导览与环境搭建", minutes=30),
            _ParsedCoursePage(title="P2 · 核心概念拆解与基础语法梳理", minutes=45),
            _ParsedCoursePage(title="P3 · 关键机制与架构模式精讲", minutes=50),
            _ParsedCoursePage(title="P4 · 典型案例跟练与调试排错", minutes=50),
            _ParsedCoursePage(title="P5 · 工程化实战与边界处理", minutes=40),
            _ParsedCoursePage(title="P6 · 总结复盘与核心知识点卡片输出", minutes=25),
        ]
    elif len(parsed_pages) == 1 and live_total_minutes is not None and live_total_minutes > 90:
        # Split a single long video into structured watch + practice chunks.
        chunk_count = min(4, max(2, math.ceil(live_total_minutes / 45)))
        per_chunk = max(20, round(live_total_minutes / chunk_count))
        single_title = parsed_pages[0].title
        parsed_pages = [
            _ParsedCoursePage(
                title=f"第 {idx}/{chunk_count} 段 · {clamp_text(single_title, 120)}",
                minutes=per_chunk,
            )
            for idx in range(1, chunk_count + 1)
        ]

    stages = _group_course_pages_into_stages(parsed_pages, course_title=course_title)

    raw_task_minutes = [
        int(task["plannedMinutes"])
        for stage in stages
        for task in stage["tasks"]
    ]
    total_minutes = (
        live_total_minutes
        if live_total_minutes is not None and source == "bilibili_live" and not parsed_pages
        else max(15, sum(raw_task_minutes))
    )

    profile = build_cognitive_profile(
        session,
        user.id,
        user_timezone=user.timezone,
        now=current_utc,
    )
    raw_optimism = float(profile.get("optimismRatio", 1.0))
    optimism_ratio = round(max(0.5, min(3.0, raw_optimism)), 2)

    effective_ratio = optimism_ratio if apply_cognitive_calibration else 1.0
    calibrated_minutes = max(15, int(round(total_minutes * effective_ratio)))

    calibrated_per_task = _distribute_calibrated_minutes(
        raw_task_minutes,
        calibrated_minutes,
        min_each=10,
        max_each=480,
    )
    flat_idx = 0
    for stage in stages:
        for task in stage["tasks"]:
            task["plannedMinutes"] = calibrated_per_task[flat_idx]
            flat_idx += 1

    calibrated_minutes = sum(calibrated_per_task) if calibrated_per_task else calibrated_minutes
    estimated_weeks = max(1, math.ceil(calibrated_minutes / weekly_budget))
    last_due = _assign_task_due_dates(
        stages,
        start_date=today,
        weekly_available_minutes=weekly_budget,
    )

    created_goal_id: str | None = None
    if create_goal:
        total_tasks = sum(len(stage["tasks"]) for stage in stages)
        goal = _persist_goal_from_draft(
            session,
            user=user,
            title=course_title,
            description=f"{course_desc}（来源：B站 {bvid}，UP主：{author}）",
            category="学习",
            weekly_available_minutes=weekly_budget,
            completion_criteria=(
                f"完成 B站课程 {bvid} 全部 {total_tasks} 项学习任务并沉淀复盘笔记"
            ),
            stages_draft=stages,
            due_date=last_due,
            audit_reason=f"Imported Bilibili course {bvid} ({source})",
            now=current_utc,
        )
        created_goal_id = goal.public_id

    return {
        "source": source,
        "bvid": bvid,
        "title": course_title,
        "author": author,
        "totalMinutes": total_minutes,
        "calibratedMinutes": calibrated_minutes,
        "optimismRatio": optimism_ratio,
        "estimatedWeeks": estimated_weeks,
        "stages": stages,
        "createdGoalId": created_goal_id,
        "goalId": created_goal_id,
    }


# ---------------------------------------------------------------------------
# 2. SSRF-Hardened URL Clipper & SM-2 Flashcard Generator
# ---------------------------------------------------------------------------


def _is_blocked_ip(ip: ipaddress.IPv4Address | ipaddress.IPv6Address) -> bool:
    """Return True if the IP is non-global, private, loopback, link-local, CGNAT, etc."""

    if isinstance(ip, ipaddress.IPv6Address):
        if getattr(ip, "scope_id", None) is not None:
            return True
        if ip.ipv4_mapped is not None and _is_blocked_ip(ip.ipv4_mapped):
            return True
        if ip.sixtofour is not None and _is_blocked_ip(ip.sixtofour):
            return True
        if ip.teredo is not None:
            server_ip, client_ip = ip.teredo
            if _is_blocked_ip(server_ip) or _is_blocked_ip(client_ip):
                return True
        if (
            ip in _NAT64_WELL_KNOWN_NETWORK
            or ip in _NAT64_LOCAL_NETWORK
            or ip in _IPV4_TRANSLATED_NETWORK
            or ip in _IPV4_COMPAT_NETWORK
        ):
            embedded_v4 = ipaddress.IPv4Address(int(ip) & 0xFFFFFFFF)
            if _is_blocked_ip(embedded_v4):
                return True
            if ip in _NAT64_LOCAL_NETWORK or ip in _IPV4_TRANSLATED_NETWORK or ip in _IPV4_COMPAT_NETWORK:
                return True
        return (
            ip.is_private
            or ip.is_loopback
            or ip.is_link_local
            or ip.is_multicast
            or ip.is_reserved
            or ip.is_unspecified
            or not ip.is_global
        )

    return (
        ip.is_private
        or ip.is_loopback
        or ip.is_link_local
        or ip.is_multicast
        or ip.is_reserved
        or ip.is_unspecified
        or (ip in _CGNAT_NETWORK)
        or (ip in _LINK_LOCAL_V4_NETWORK)
        or (ip in _BENCHMARK_V4_NETWORK)
        or not ip.is_global
    )


def _parse_literal_or_encoded_ip(
    host: str,
) -> ipaddress.IPv4Address | ipaddress.IPv6Address | None:
    """Detect standard IPv4/IPv6 literals as well as decimal/hex/octal/shorthand IPv4."""

    candidate = host.split("%", 1)[0]
    try:
        return ipaddress.ip_address(candidate)
    except ValueError:
        pass

    # Pure numeric forms (e.g. 2130706433, 0x7f000001, 017700000001, 0)
    if _NUMERIC_HOST_RE.fullmatch(candidate):
        try:
            if candidate.startswith("0x"):
                numeric_val = int(candidate, 16)
            elif len(candidate) > 1 and candidate.startswith("0"):
                numeric_val = int(candidate, 8)
            else:
                numeric_val = int(candidate, 10)
        except ValueError:
            numeric_val = -1
        if 0 <= numeric_val <= 0xFFFFFFFF:
            return ipaddress.IPv4Address(numeric_val)
        raise ApiError(422, "SSRF_BLOCKED", "Blocked malformed numeric host.")

    # POSIX inet_aton catches shorthand/octal/hex dotted IPv4 (127.1, 0177.0.0.1, 0x7f.0.0.1)
    try:
        packed = socket.inet_aton(candidate)
    except OSError:
        return None
    return ipaddress.IPv4Address(packed)


def validate_url_syntax_for_ssrf(raw_url: str) -> tuple[str, str, int]:
    """Validate URL scheme, userinfo, host syntax, and literal/encoded IP addresses.

    Always raises ``ApiError(422, 'SSRF_BLOCKED', ...)`` on any disallowed target
    without issuing DNS or network requests.
    """

    cleaned = raw_url.strip()
    if (
        not cleaned
        or _CONTROL_CHAR_RE.search(cleaned)
        or _WHITESPACE_RE.search(cleaned)
        or "\\" in cleaned
    ):
        raise ApiError(422, "SSRF_BLOCKED", "URL contains invalid or disallowed characters.")

    try:
        parsed = urlsplit(cleaned)
    except ValueError as exc:
        raise ApiError(422, "SSRF_BLOCKED", "URL is malformed.") from exc

    scheme = parsed.scheme.lower()
    if scheme not in ("http", "https"):
        raise ApiError(422, "SSRF_BLOCKED", "Only public http and https URLs are allowed.")

    if (
        parsed.username is not None
        or parsed.password is not None
        or "@" in parsed.netloc
    ):
        raise ApiError(422, "SSRF_BLOCKED", "URLs with embedded userinfo are not allowed.")

    if "%" in parsed.netloc:
        raise ApiError(
            422,
            "SSRF_BLOCKED",
            "Percent-encoded hostnames and IPv6 zone IDs are not allowed.",
        )

    try:
        port = parsed.port
    except ValueError as exc:
        raise ApiError(422, "SSRF_BLOCKED", "URL contains an invalid port.") from exc

    if port is not None and not (1 <= port <= 65535):
        raise ApiError(422, "SSRF_BLOCKED", "URL port is out of range.")

    host = parsed.hostname
    if not host or len(host) > 253 or "%" in host:
        raise ApiError(422, "SSRF_BLOCKED", "URL must specify a valid public hostname.")

    # Normalize Unicode / fullwidth-dot hostnames (e.g. 127。0。0。1, ⓛⓞⓒⓐⓛⓗⓞⓢⓣ)
    raw_host = host.lower().rstrip(".")
    if not raw_host:
        raise ApiError(422, "SSRF_BLOCKED", "URL must specify a valid public hostname.")
    if not raw_host.isascii():
        try:
            normalized_host = raw_host.encode("idna").decode("ascii").lower().rstrip(".")
        except UnicodeError as exc:
            raise ApiError(422, "SSRF_BLOCKED", "URL contains an invalid hostname.") from exc
    else:
        normalized_host = raw_host

    if not normalized_host or len(normalized_host) > 253:
        raise ApiError(422, "SSRF_BLOCKED", "URL must specify a valid public hostname.")

    if normalized_host in _BLOCKED_HOST_EXACT or any(
        normalized_host.endswith(suffix) for suffix in _BLOCKED_HOST_SUFFIXES
    ):
        raise ApiError(422, "SSRF_BLOCKED", "Local and internal hostnames are blocked.")

    literal_ip = _parse_literal_or_encoded_ip(normalized_host)
    if literal_ip is not None:
        if _is_blocked_ip(literal_ip):
            raise ApiError(
                422,
                "SSRF_BLOCKED",
                "Blocked private, loopback, or restricted IP address.",
            )
    else:
        # Reject single-label internal hostnames (e.g. goalroute-db, redis, metadata)
        # and any non-RFC1123 DNS hostname characters or empty labels.
        if (
            "." not in normalized_host
            or ".." in normalized_host
            or _DNS_HOSTNAME_CHARS_RE.fullmatch(normalized_host) is None
        ):
            raise ApiError(422, "SSRF_BLOCKED", "URL must specify a valid public domain name.")
        labels = normalized_host.split(".")
        if any(_DNS_LABEL_RE.fullmatch(label) is None for label in labels):
            raise ApiError(422, "SSRF_BLOCKED", "URL must specify a valid public domain name.")

    resolved_port = port if port is not None else (443 if scheme == "https" else 80)
    return cleaned, normalized_host, resolved_port


def resolve_and_validate_dns_ips(host: str, port: int) -> list[str] | None:
    """Resolve ``host`` via ``socket.getaddrinfo`` and block any non-public IP.

    Returns a list of validated public IP strings, or ``None`` if DNS cannot
    resolve the host (allowing caller to gracefully degrade). Any resolved
    private/loopback/link-local/CGNAT/reserved IP strictly raises
    ``ApiError(422, 'SSRF_BLOCKED', ...)`` and never degrades.
    """

    try:
        infos = socket.getaddrinfo(host, port, type=socket.SOCK_STREAM)
    except OSError:
        return None

    if not infos:
        return None

    public_ips: list[str] = []
    for info in infos:
        sockaddr = info[4]
        if not sockaddr:
            continue
        raw_ip = str(sockaddr[0]).split("%", 1)[0]
        try:
            ip_obj = ipaddress.ip_address(raw_ip)
        except ValueError as exc:
            raise ApiError(422, "SSRF_BLOCKED", "Resolved invalid network address.") from exc
        if _is_blocked_ip(ip_obj):
            raise ApiError(
                422,
                "SSRF_BLOCKED",
                "Blocked private, loopback, link-local, or restricted destination IP.",
            )
        public_ips.append(str(ip_obj))

    return public_ips or None


class _ReadableHtmlExtractor(HTMLParser):
    """Lightweight stdlib HTML-to-structured-text extractor."""

    _SKIP_TAGS = frozenset({"script", "style", "noscript", "iframe", "svg", "template"})
    _HEADING_TAGS = frozenset({"h1", "h2", "h3"})
    _BLOCK_TAGS = frozenset({"p", "li", "article", "section", "blockquote", "pre", "div", "tr"})

    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self._skip_depth = 0
        self._in_title = False
        self._in_heading = False
        self._title_parts: list[str] = []
        self._heading_parts: list[str] = []
        self._current_block: list[str] = []
        self.meta_title: str = ""
        self.meta_description: str = ""
        self.headings: list[str] = []
        self.paragraphs: list[str] = []

    def _flush_block(self) -> None:
        if not self._current_block:
            return
        text = re.sub(r"\s+", " ", "".join(self._current_block)).strip()
        self._current_block.clear()
        if len(text) >= 4:
            self.paragraphs.append(text)

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        lower = tag.lower()
        if lower in self._SKIP_TAGS:
            self._skip_depth += 1
            return
        if self._skip_depth > 0:
            return
        if lower == "title":
            self._in_title = True
            return
        if lower == "meta":
            attr_map = {k.lower(): (v or "") for k, v in attrs}
            key = (attr_map.get("name") or attr_map.get("property") or "").lower()
            content = attr_map.get("content", "").strip()
            if content:
                if key in ("og:title", "twitter:title") and not self.meta_title:
                    self.meta_title = content
                elif key in ("description", "og:description") and not self.meta_description:
                    self.meta_description = content
            return
        if lower in self._HEADING_TAGS:
            self._flush_block()
            self._in_heading = True
            self._heading_parts.clear()
            return
        if lower in self._BLOCK_TAGS or lower == "br":
            self._flush_block()

    def handle_endtag(self, tag: str) -> None:
        lower = tag.lower()
        if lower in self._SKIP_TAGS:
            if self._skip_depth > 0:
                self._skip_depth -= 1
            return
        if self._skip_depth > 0:
            return
        if lower == "title":
            self._in_title = False
            return
        if lower in self._HEADING_TAGS and self._in_heading:
            self._in_heading = False
            heading = re.sub(r"\s+", " ", "".join(self._heading_parts)).strip()
            self._heading_parts.clear()
            if heading:
                self.headings.append(heading)
            return
        if lower in self._BLOCK_TAGS:
            self._flush_block()

    def handle_data(self, data: str) -> None:
        if self._skip_depth > 0:
            return
        if self._in_title:
            self._title_parts.append(data)
            return
        if self._in_heading:
            self._heading_parts.append(data)
            return
        self._current_block.append(data)

    @property
    def page_title(self) -> str:
        raw = re.sub(r"\s+", " ", "".join(self._title_parts)).strip()
        return raw or self.meta_title or (self.headings[0] if self.headings else "")

    def finalize(self) -> None:
        self._flush_block()


def _extract_structure_from_html_or_text(
    raw_content: str,
    *,
    is_html: bool,
    fallback_title: str,
) -> tuple[str, str, str, list[str], list[str]]:
    """Return ``(title, summary, excerpt, headings, paragraphs)``."""

    if is_html or ("<" in raw_content and ">" in raw_content and re.search(r"<(html|body|p|h[1-3]|div|article|title)\b", raw_content, re.I)):
        parser = _ReadableHtmlExtractor()
        parser.feed(raw_content)
        parser.finalize()
        title = _clean_text(html.unescape(parser.page_title), max_len=180, default=fallback_title)
        headings = [_clean_text(h, max_len=160) for h in parser.headings]
        headings = [h for h in headings if h]
        paragraphs = [_clean_text(p, max_len=600) for p in parser.paragraphs]
        paragraphs = [p for p in paragraphs if p]
        meta_desc = _clean_text(html.unescape(parser.meta_description), max_len=400)
    else:
        lines = [line.strip() for line in raw_content.replace("\r\n", "\n").splitlines()]
        headings = []
        paragraphs = []
        for line in lines:
            if not line:
                continue
            if line.startswith("#"):
                h = _clean_text(line.lstrip("#").strip(), max_len=160)
                if h:
                    headings.append(h)
            else:
                cleaned = _clean_text(line, max_len=600)
                if cleaned:
                    paragraphs.append(cleaned)
        title = headings[0] if headings else (clamp_text(paragraphs[0], 100) if paragraphs else fallback_title)
        meta_desc = ""

    excerpt_parts = [*headings[:4], *paragraphs[:8]]
    excerpt = clamp_text("\n".join(excerpt_parts), 2000) if excerpt_parts else title
    if meta_desc:
        summary = clamp_text(meta_desc, 500)
    elif paragraphs:
        summary = clamp_text(" ".join(paragraphs[:2]), 500)
    elif headings:
        summary = clamp_text(f"围绕「{title}」整理的 {len(headings)} 个核心要点。", 500)
    else:
        summary = clamp_text(f"已提取「{title}」的可执行摘要与知识复习卡草案。", 500)

    return title, summary, excerpt, headings, paragraphs


def _build_clip_action_items_and_stages(
    *,
    title: str,
    headings: list[str],
    paragraphs: list[str],
    today: date,
) -> tuple[list[str], list[dict[str, Any]]]:
    """Build 3..6 actionable bullets and staged tasks from clipped content."""

    candidates: list[str] = []
    for h in headings[:6]:
        cleaned = _clean_text(h, max_len=120)
        if cleaned and cleaned not in candidates:
            candidates.append(cleaned)

    if len(candidates) < 3:
        for para in paragraphs:
            sentence = re.split(r"[。！？.!?；;\n]", para)[0].strip()
            cleaned = _clean_text(sentence, max_len=120)
            if len(cleaned) >= 8 and cleaned not in candidates:
                candidates.append(cleaned)
            if len(candidates) >= 5:
                break

    defaults = [
        f"精读「{clamp_text(title, 60)}」并提炼核心结论",
        "将文中的关键方法转化为 1 个最小实践样例",
        "对照自身当前目标校验可落地的改进点",
        "整理核心概念为 SM-2 闪卡并安排次日复习",
    ]
    for item in defaults:
        if len(candidates) >= 4:
            break
        if item not in candidates:
            candidates.append(item)

    action_items = candidates[:6]
    pages = [
        _ParsedCoursePage(title=item, minutes=30 if idx < 2 else 25)
        for idx, item in enumerate(action_items)
    ]
    stages = _group_course_pages_into_stages(pages, course_title=title)
    _assign_task_due_dates(stages, start_date=today, weekly_available_minutes=360)
    return action_items, stages


def _build_clip_flashcards(
    *,
    title: str,
    summary: str,
    headings: list[str],
    paragraphs: list[str],
    action_items: list[str],
) -> list[dict[str, str]]:
    """Build 3..6 distinct SM-2 flashcards (``front`` <= 2000, ``back`` <= 4000)."""

    cards: list[dict[str, str]] = []
    seen_fronts: set[str] = set()

    def _add(front: str, back: str) -> None:
        clean_front = _clean_text(front, max_len=2000)
        clean_back = _clean_text(back, max_len=4000)
        if not clean_front or not clean_back or clean_front in seen_fronts:
            return
        seen_fronts.add(clean_front)
        cards.append({"front": clean_front, "back": clean_back})

    _add(
        f"「{clamp_text(title, 120)}」的核心主旨是什么？",
        summary,
    )

    for idx, heading in enumerate(headings[:4]):
        supporting = (
            paragraphs[idx]
            if idx < len(paragraphs)
            else (paragraphs[0] if paragraphs else summary)
        )
        _add(
            f"在「{clamp_text(title, 80)}」中，如何理解「{clamp_text(heading, 120)}」？",
            supporting,
        )

    for item in action_items:
        if len(cards) >= 5:
            break
        _add(
            f"如何将「{clamp_text(item, 120)}」落地到日常执行？",
            f"结合「{clamp_text(title, 80)}」：{summary}",
        )

    fallback_pairs = [
        (
            f"复盘「{clamp_text(title, 100)}」时最值得检验的 1 个关键问题是什么？",
            f"对照摘要验证是否已闭环：{summary}",
        ),
        (
            f"学习「{clamp_text(title, 100)}」后的下一步最小行动是什么？",
            action_items[0] if action_items else summary,
        ),
    ]
    for front, back in fallback_pairs:
        if len(cards) >= 3:
            break
        _add(front, back)

    return cards[:6]


def clip_url_or_text(
    session: Session,
    *,
    user: User,
    url: str | None = None,
    raw_text: str | None = None,
    mode: UrlClipMode = "goal_draft",
    goal_public_id: str | None = None,
    now: datetime | None = None,
) -> dict[str, Any]:
    """Clip a public URL (with strict SSRF protection) or raw text into drafts/cards."""

    cleaned_url = url.strip() if isinstance(url, str) and url.strip() else None
    cleaned_raw = raw_text.strip() if isinstance(raw_text, str) and raw_text.strip() else None
    if cleaned_url is None and cleaned_raw is None:
        raise ApiError(
            422,
            "INVALID_REQUEST",
            "Provide at least one of url or rawText.",
        )

    # 1. Always enforce SSRF syntax & literal IP validation FIRST whenever url is supplied,
    #    even if rawText is also present (prevents probing via fallback).
    validated_url: str | None = None
    validated_host: str | None = None
    validated_port: int | None = None
    if cleaned_url is not None:
        validated_url, validated_host, validated_port = validate_url_syntax_for_ssrf(cleaned_url)

    # 2. Enforce strict cross-user 404 ownership check on goalId regardless of mode.
    owned_goal: Goal | None = None
    if goal_public_id is not None and goal_public_id.strip():
        owned_goal = resolve_owned_goal(session, goal_public_id.strip(), user.id)

    current_utc = _ensure_utc(now) if now is not None else datetime.now(UTC)
    today = _user_today(user, current_utc)

    source: Literal["url_live", "raw_text", "raw_text_fallback", "offline_fallback"]
    fetched_text: str | None = None
    fetched_is_html = False
    bytes_read = 0
    truncated = False

    if validated_url is not None and validated_host is not None and validated_port is not None:
        # 3. Resolve DNS and verify EVERY IP is globally routable; SSRF raises 422 immediately.
        resolved_ips = resolve_and_validate_dns_ips(validated_host, validated_port)

        if resolved_ips is not None:
            try:
                with httpx.stream(
                    "GET",
                    validated_url,
                    headers={
                        "User-Agent": _BROWSER_USER_AGENT,
                        "Accept": "text/html, text/plain, application/xhtml+xml;q=0.9",
                        "Accept-Encoding": "identity",
                    },
                    timeout=URL_CLIP_TIMEOUT_SECONDS,
                    follow_redirects=False,
                ) as response:
                    if response.status_code in (301, 302, 303, 307, 308):
                        location = response.headers.get("location", "").strip()
                        if location:
                            try:
                                redirect_target = urljoin(validated_url, location)
                            except ValueError as exc:
                                raise ApiError(
                                    422,
                                    "SSRF_BLOCKED",
                                    "Blocked malformed redirect target.",
                                ) from exc
                            r_url, r_host, r_port = validate_url_syntax_for_ssrf(redirect_target)
                            _ = r_url
                            resolve_and_validate_dns_ips(r_host, r_port)
                        # Never follow redirects (follow_redirects=False); degrade gracefully.
                    elif response.status_code == 200:
                        chunks: list[bytes] = []
                        total_read = 0
                        for chunk in response.iter_bytes(chunk_size=8192):
                            if not chunk:
                                continue
                            remaining = URL_CLIP_MAX_BYTES - total_read
                            if remaining <= 0:
                                truncated = True
                                break
                            if len(chunk) > remaining:
                                chunks.append(chunk[:remaining])
                                total_read += remaining
                                truncated = True
                                break
                            chunks.append(chunk)
                            total_read += len(chunk)
                        raw_bytes = b"".join(chunks)
                        bytes_read = total_read
                        encoding = response.encoding or "utf-8"
                        try:
                            decoded = raw_bytes.decode(encoding, errors="replace")
                        except LookupError:
                            decoded = raw_bytes.decode("utf-8", errors="replace")
                        content_type = response.headers.get("content-type", "").lower()
                        fetched_is_html = "html" in content_type or "<html" in decoded[:512].lower()
                        if decoded.strip():
                            fetched_text = decoded
            except ApiError:
                raise
            except (httpx.HTTPError, TimeoutError, OSError):
                fetched_text = None

        if fetched_text is not None:
            source = "url_live"
            content_to_parse = fetched_text
            is_html_content = fetched_is_html
            fallback_title = f"网页剪藏 · {validated_host}"
        elif cleaned_raw is not None:
            source = "raw_text_fallback"
            content_to_parse = cleaned_raw
            is_html_content = False
            fallback_title = f"剪藏笔记 · {validated_host}"
        else:
            source = "offline_fallback"
            path_hint = urlsplit(validated_url).path.strip("/") or validated_host
            content_to_parse = (
                f"# {validated_host} 资料摘要草案\n"
                f"当前未能直接拉取目标页面（路径：{path_hint}），已生成可审计学习草案，可补充正文后继续细化。\n"
                "建议拆解为阅读核心观点、提炼行动项与建立 SM-2 复习卡三个步骤。"
            )
            is_html_content = False
            fallback_title = f"资料草案 · {validated_host}"
    else:
        assert cleaned_raw is not None
        source = "raw_text"
        content_to_parse = cleaned_raw
        is_html_content = False
        fallback_title = "文本剪藏学习笔记"

    title, summary, excerpt, headings, paragraphs = _extract_structure_from_html_or_text(
        content_to_parse,
        is_html=is_html_content,
        fallback_title=fallback_title,
    )
    action_items, stages = _build_clip_action_items_and_stages(
        title=title,
        headings=headings,
        paragraphs=paragraphs,
        today=today,
    )
    flashcards = _build_clip_flashcards(
        title=title,
        summary=summary,
        headings=headings,
        paragraphs=paragraphs,
        action_items=action_items,
    )

    saved_count = 0
    duplicate_count = 0
    card_ids: list[str] = []
    if mode == "flashcards" and owned_goal is not None and flashcards:
        fronts = [card["front"] for card in flashcards]
        existing_rows = (
            session.execute(
                select(ReviewCard).where(
                    ReviewCard.user_id == user.id,
                    ReviewCard.goal_id == owned_goal.id,
                    ReviewCard.front.in_(fronts),
                )
            )
            .scalars()
            .all()
        )
        existing_by_front: dict[str, ReviewCard] = {row.front: row for row in existing_rows}

        for card_draft in flashcards:
            front = card_draft["front"]
            back = card_draft["back"]
            existing = existing_by_front.get(front)
            if existing is not None:
                duplicate_count += 1
                card_ids.append(existing.public_id)
                continue
            new_card = ReviewCard(
                user_id=user.id,
                goal_id=owned_goal.id,
                task_id=None,
                front=front,
                back=back,
                easiness_factor=sm2.INITIAL_EASINESS,
                interval_days=1,
                repetitions=0,
                due_date=today,
            )
            session.add(new_card)
            session.flush()
            session.refresh(new_card)
            existing_by_front[front] = new_card
            saved_count += 1
            card_ids.append(new_card.public_id)

    return {
        "source": source,
        "mode": mode,
        "url": validated_url,
        "title": title,
        "summary": summary,
        "excerpt": excerpt,
        "bytesRead": bytes_read,
        "truncated": truncated,
        "actionItems": action_items,
        "stages": stages,
        "flashcards": flashcards,
        "goalId": owned_goal.public_id if owned_goal is not None else None,
        "savedFlashcardsCount": saved_count,
        "duplicateFlashcardsCount": duplicate_count,
        "cardIds": card_ids,
    }


# ---------------------------------------------------------------------------
# 3. LeetCode CN Connector (GRTP Staging Only)
# ---------------------------------------------------------------------------


def validate_leetcode_username(username: str) -> str:
    """Validate LeetCode CN username against strict allowlist regex."""

    if not isinstance(username, str):
        raise ApiError(422, "INVALID_REQUEST", "Invalid LeetCode CN username.")
    cleaned = username.strip()
    if not cleaned or LEETCODE_USERNAME_PATTERN.fullmatch(cleaned) is None:
        raise ApiError(422, "INVALID_REQUEST", "Invalid LeetCode CN username.")
    return cleaned


def pull_leetcode_cn_progress(
    session: Session,
    *,
    user_id: int,
    username: str,
    goal_public_id: str | None = None,
    now: datetime | None = None,
) -> dict[str, Any]:
    """Pull LeetCode CN solved stats and idempotently stage into pending telemetry.

    HARD INVARIANT: Only writes ``pending_telemetry_records(status='PENDING')``;
    NEVER writes ``execution_logs`` and NEVER advances ``goals.revision``.
    """

    clean_username = validate_leetcode_username(username)
    current_utc = _ensure_utc(now) if now is not None else datetime.now(UTC)
    today_iso = current_utc.date().isoformat()

    scoped_goal: Goal | None = None
    if goal_public_id is not None and goal_public_id.strip():
        scoped_goal = resolve_owned_goal(session, goal_public_id.strip(), user_id)

    source: Literal["leetcode_cn_live", "offline_fallback"] = "offline_fallback"
    fallback_reason: str | None = None
    easy_solved = 0
    medium_solved = 0
    hard_solved = 0

    try:
        response = httpx.post(
            LEETCODE_CN_GRAPHQL_URL,
            json={
                "operationName": "userQuestionProgress",
                "variables": {"userSlug": clean_username},
                "query": _LEETCODE_CN_PROGRESS_QUERY,
            },
            headers={
                "Content-Type": "application/json",
                "Referer": f"https://leetcode.cn/u/{clean_username}/",
                "Origin": "https://leetcode.cn",
                "User-Agent": _BROWSER_USER_AGENT,
            },
            timeout=LEETCODE_CN_TIMEOUT_SECONDS,
            follow_redirects=False,
        )
    except (httpx.HTTPError, TimeoutError, OSError) as exc:
        fallback_reason = f"httpError:{type(exc).__name__}"
        response = None

    if response is not None:
        if response.status_code != 200:
            fallback_reason = f"httpStatus{response.status_code}"
        else:
            try:
                body = response.json()
            except (ValueError, TypeError):
                body = None
                fallback_reason = "invalidJson"
            if isinstance(body, dict):
                data = body.get("data")
                progress = (
                    data.get("userProfileUserQuestionProgressV2")
                    if isinstance(data, dict)
                    else None
                )
                accepted = (
                    progress.get("numAcceptedQuestions")
                    if isinstance(progress, dict)
                    else None
                )
                if isinstance(accepted, list) and accepted:
                    parsed_any = False
                    for item in accepted:
                        if not isinstance(item, dict):
                            continue
                        diff = str(item.get("difficulty") or "").strip().upper()
                        cnt = _safe_nonneg_int(item.get("count"))
                        if diff == "EASY":
                            easy_solved = cnt
                            parsed_any = True
                        elif diff == "MEDIUM":
                            medium_solved = cnt
                            parsed_any = True
                        elif diff == "HARD":
                            hard_solved = cnt
                            parsed_any = True
                    if parsed_any:
                        source = "leetcode_cn_live"
                        fallback_reason = None
                    else:
                        fallback_reason = "emptyDifficultyCounts"
                else:
                    fallback_reason = "emptyProgressPayload"

    if source == "offline_fallback":
        easy_solved = 42
        medium_solved = 28
        hard_solved = 6
        if fallback_reason is None:
            fallback_reason = "unavailable"

    total_solved = easy_solved + medium_solved + hard_solved
    observed_minutes = max(
        15,
        min(180, 15 + (easy_solved + medium_solved * 2 + hard_solved * 3) // 2),
    )

    if source == "leetcode_cn_live":
        external_event_id = (
            f"leetcode-cn:{clean_username.lower()}:{today_iso}:"
            f"e{easy_solved}-m{medium_solved}-h{hard_solved}"
        )
        title = clamp_text(
            f"力扣中国刷题进度 · {clean_username}（共 {total_solved} 题）",
            MAX_TITLE_LENGTH,
        )
        summary = clamp_text(
            f"已同步力扣中国账号 {clean_username}：简单 {easy_solved} 题、中等 {medium_solved} 题、困难 {hard_solved} 题（总计 {total_solved} 题），待确认记入执行日志。",
            MAX_SUMMARY_LENGTH,
        )
    else:
        external_event_id = f"leetcode-cn:fallback:{clean_username.lower()}:{today_iso}"
        title = clamp_text(
            f"力扣中国刷题进度（离线估算）· {clean_username}（共 {total_solved} 题）",
            MAX_TITLE_LENGTH,
        )
        summary = clamp_text(
            f"力扣中国接口暂不可用，已生成可审计样例进度（简单 {easy_solved} / 中等 {medium_solved} / 困难 {hard_solved}）待人工确认。",
            MAX_SUMMARY_LENGTH,
        )

    payload: dict[str, Any] = {
        "provider": "leetcodeCn",
        "connectorSource": "leetcodeCn",
        "username": clean_username,
        "easySolved": easy_solved,
        "mediumSolved": medium_solved,
        "hardSolved": hard_solved,
        "totalSolved": total_solved,
        "auditableFallback": source != "leetcode_cn_live",
        "fallbackReason": fallback_reason,
    }

    match = auto_match_goal_and_task_for_source(
        session,
        user_id=user_id,
        source="leetcode",
        goal_id=scoped_goal.id if scoped_goal is not None else None,
    )
    matched_goal_id = (
        scoped_goal.id
        if scoped_goal is not None
        else (match.goal.id if match.goal is not None else None)
    )
    matched_task_id = match.task.id if match.task is not None else None

    record, created = ingest_pending_record(
        session,
        user_id=user_id,
        source="leetcode",
        external_event_id=external_event_id,
        title=title,
        summary=summary,
        observed_minutes=observed_minutes,
        payload=payload,
        goal_id=matched_goal_id,
        task_id=matched_task_id,
    )
    records = [record]
    goal_map, task_map, title_map = resolve_record_references(
        session, records, user_id=user_id
    )
    dto_records = [
        _serialize_pending_record(
            rec,
            goal_map=goal_map,
            task_map=task_map,
            title_map=title_map,
        )
        for rec in records
    ]

    return {
        "source": source,
        "username": clean_username,
        "easySolved": easy_solved,
        "mediumSolved": medium_solved,
        "hardSolved": hard_solved,
        "totalSolved": total_solved,
        "stagedNew": 1 if created else 0,
        "duplicates": 0 if created else 1,
        "records": dto_records,
    }


# ---------------------------------------------------------------------------
# 4. Gitee Public Events Connector (GRTP Staging Only, DB Constraint Compatible)
# ---------------------------------------------------------------------------


def validate_gitee_username(username: str) -> str:
    """Validate Gitee username against strict allowlist regex and forbid ``..``."""

    if not isinstance(username, str):
        raise ApiError(422, "INVALID_REQUEST", "Invalid Gitee username.")
    cleaned = username.strip()
    if (
        not cleaned
        or ".." in cleaned
        or GITEE_USERNAME_PATTERN.fullmatch(cleaned) is None
    ):
        raise ApiError(422, "INVALID_REQUEST", "Invalid Gitee username.")
    return cleaned


def _stable_gitee_event_id(event: dict[str, Any], prefix: str) -> str:
    raw_id = event.get("id")
    if raw_id is not None and not isinstance(raw_id, bool):
        cleaned = str(raw_id).strip()
        if cleaned:
            return cleaned
    canonical = json.dumps(event, sort_keys=True, default=str, ensure_ascii=False)
    return hashlib.sha256(f"{prefix}:{canonical}".encode()).hexdigest()[:16]


def _parse_gitee_event(
    event: dict[str, Any],
    *,
    username: str,
) -> _StagedTelemetryCandidate:
    raw_type = _clean_text(event.get("type"), max_len=64, default="ActivityEvent")
    event_id = _stable_gitee_event_id(event, raw_type.lower())

    repo_obj = event.get("repo")
    repo_name = f"{username}/workspace"
    if isinstance(repo_obj, dict):
        repo_name = _clean_text(
            repo_obj.get("full_name") or repo_obj.get("name"),
            max_len=160,
            default=repo_name,
        )

    ev_payload_raw = event.get("payload")
    ev_payload: dict[str, Any] = ev_payload_raw if isinstance(ev_payload_raw, dict) else {}
    created_at_str = _clean_text(event.get("created_at"), max_len=64, default="")

    if raw_type == "PushEvent":
        raw_ref = _clean_text(ev_payload.get("ref"), max_len=120, default="refs/heads/master")
        branch = raw_ref.removeprefix("refs/heads/") or "master"
        raw_commits = ev_payload.get("commits")
        commits = (
            [c for c in raw_commits if isinstance(c, dict)]
            if isinstance(raw_commits, list)
            else []
        )
        commit_count = _safe_nonneg_int(ev_payload.get("size")) or len(commits) or 1
        first_msg = "代码提交"
        for commit in commits:
            msg = _clean_text(commit.get("message"), max_len=120, default="")
            if msg:
                first_msg = msg
                break
        observed_minutes = max(15, min(180, commit_count * 15))
        title = clamp_text(
            f"Gitee Push · {repo_name} ({branch}): {first_msg}",
            MAX_TITLE_LENGTH,
        )
        summary = clamp_text(
            f"Gitee 仓库 {repo_name} 分支 {branch} 推送 {commit_count} 次提交，首条说明：{first_msg}",
            MAX_SUMMARY_LENGTH,
        )
        payload: dict[str, Any] = {
            "provider": "gitee",
            "connectorSource": "gitee",
            "eventType": "PushEvent",
            "eventId": event_id,
            "username": username,
            "repository": repo_name,
            "branch": branch,
            "commitCount": commit_count,
            "firstCommitMessage": first_msg,
            "eventCreatedAt": created_at_str,
            "auditableFallback": False,
        }
        return _StagedTelemetryCandidate(
            external_event_id=f"gitee:push:{event_id}",
            title=title,
            summary=summary,
            observed_minutes=observed_minutes,
            payload=payload,
        )

    if raw_type == "PullRequestEvent":
        action = _clean_text(ev_payload.get("action"), max_len=40, default="updated")
        pr_obj = ev_payload.get("pull_request")
        pr_dict: dict[str, Any] = pr_obj if isinstance(pr_obj, dict) else {}
        pr_num = _safe_nonneg_int(pr_dict.get("number")) or _safe_nonneg_int(ev_payload.get("number"))
        pr_title = _clean_text(
            pr_dict.get("title") or ev_payload.get("title"),
            max_len=140,
            default=f"PR #{pr_num or 1}",
        )
        merged = bool(pr_dict.get("merged", False)) or action == "merged"
        observed_minutes = 45 if merged else 30
        pr_label = f"#{pr_num}" if pr_num > 0 else "PR"
        title = clamp_text(
            f"Gitee PR {pr_label} ({action}) · {pr_title}",
            MAX_TITLE_LENGTH,
        )
        summary = clamp_text(
            f"Gitee 仓库 {repo_name} PR {pr_label}（{action}）：{pr_title}",
            MAX_SUMMARY_LENGTH,
        )
        payload = {
            "provider": "gitee",
            "connectorSource": "gitee",
            "eventType": "PullRequestEvent",
            "eventId": event_id,
            "username": username,
            "repository": repo_name,
            "pullRequestNumber": pr_num,
            "action": action,
            "pullRequestTitle": pr_title,
            "merged": merged,
            "eventCreatedAt": created_at_str,
            "auditableFallback": False,
        }
        return _StagedTelemetryCandidate(
            external_event_id=f"gitee:pr:{event_id}",
            title=title,
            summary=summary,
            observed_minutes=observed_minutes,
            payload=payload,
        )

    title = clamp_text(
        f"Gitee {raw_type} · {repo_name}",
        MAX_TITLE_LENGTH,
    )
    summary = clamp_text(
        f"Gitee 仓库 {repo_name} 产生公开动态 {raw_type}，已暂存待确认。",
        MAX_SUMMARY_LENGTH,
    )
    payload = {
        "provider": "gitee",
        "connectorSource": "gitee",
        "eventType": raw_type,
        "eventId": event_id,
        "username": username,
        "repository": repo_name,
        "eventCreatedAt": created_at_str,
        "auditableFallback": False,
    }
    return _StagedTelemetryCandidate(
        external_event_id=f"gitee:event:{event_id}",
        title=title,
        summary=summary,
        observed_minutes=20,
        payload=payload,
    )


def _build_gitee_fallback_candidates(
    *,
    username: str,
    today_iso: str,
    fallback_reason: str,
) -> list[_StagedTelemetryCandidate]:
    username_lower = username.lower()
    repo_name = f"{username}/goalroute-cn-practice"
    return [
        _StagedTelemetryCandidate(
            external_event_id=f"gitee:fallback:{username_lower}:{today_iso}:push-1",
            title=clamp_text(
                f"Gitee Push（离线样例）· {repo_name} (master)",
                MAX_TITLE_LENGTH,
            ),
            summary=clamp_text(
                f"Gitee 公开动态接口暂不可用（{fallback_reason}），已生成可审计 PushEvent 样例（2 次提交）待人工确认。",
                MAX_SUMMARY_LENGTH,
            ),
            observed_minutes=35,
            payload={
                "provider": "gitee",
                "connectorSource": "gitee",
                "eventType": "PushEvent",
                "username": username,
                "repository": repo_name,
                "branch": "master",
                "commitCount": 2,
                "firstCommitMessage": "feat: 完成阶段目标核心模块提交",
                "auditableFallback": True,
                "fallbackReason": fallback_reason,
            },
        ),
        _StagedTelemetryCandidate(
            external_event_id=f"gitee:fallback:{username_lower}:{today_iso}:pr-1",
            title=clamp_text(
                f"Gitee PR #18（离线样例）· {repo_name}",
                MAX_TITLE_LENGTH,
            ),
            summary=clamp_text(
                f"Gitee 公开动态接口暂不可用（{fallback_reason}），已生成可审计 PullRequestEvent 样例待人工确认。",
                MAX_SUMMARY_LENGTH,
            ),
            observed_minutes=45,
            payload={
                "provider": "gitee",
                "connectorSource": "gitee",
                "eventType": "PullRequestEvent",
                "username": username,
                "repository": repo_name,
                "pullRequestNumber": 18,
                "action": "merged",
                "pullRequestTitle": "feat: 补齐文档与测试校验",
                "merged": True,
                "auditableFallback": True,
                "fallbackReason": fallback_reason,
            },
        ),
    ]


def pull_gitee_public_events(
    session: Session,
    *,
    user_id: int,
    username: str,
    goal_public_id: str | None = None,
    now: datetime | None = None,
) -> dict[str, Any]:
    """Pull Gitee public events and stage them idempotently into pending telemetry.

    NOTE: PostgreSQL ``ck_pending_telemetry_records_source_allowed`` constrains
    ``source`` to ``('github','leetcode','anki','wakatime','mcp','webhook')``.
    We persist with ``source='github'``, ``external_event_id='gitee:...'`` and
    ``payload={'provider': 'gitee', 'connectorSource': 'gitee', ...}``.
    HARD INVARIANT: NEVER writes ``execution_logs`` and NEVER advances ``goals.revision``.
    """

    clean_username = validate_gitee_username(username)
    current_utc = _ensure_utc(now) if now is not None else datetime.now(UTC)
    today_iso = current_utc.date().isoformat()

    scoped_goal: Goal | None = None
    if goal_public_id is not None and goal_public_id.strip():
        scoped_goal = resolve_owned_goal(session, goal_public_id.strip(), user_id)

    url = GITEE_EVENTS_URL_TEMPLATE.format(username=clean_username)
    source: Literal["gitee_live", "offline_fallback"] = "offline_fallback"
    fallback_reason: str | None = None
    raw_events: list[Any] | None = None

    try:
        response = httpx.get(
            url,
            headers={
                "Accept": "application/json",
                "User-Agent": _BROWSER_USER_AGENT,
            },
            timeout=GITEE_TIMEOUT_SECONDS,
            follow_redirects=False,
        )
    except (httpx.HTTPError, TimeoutError, OSError) as exc:
        fallback_reason = f"httpError:{type(exc).__name__}"
        response = None

    if response is not None:
        if response.status_code != 200:
            fallback_reason = f"httpStatus{response.status_code}"
        else:
            try:
                parsed = response.json()
            except (ValueError, TypeError):
                fallback_reason = "invalidJson"
            else:
                if isinstance(parsed, list):
                    source = "gitee_live"
                    raw_events = parsed
                else:
                    fallback_reason = "unexpectedPayloadType"

    candidates: list[_StagedTelemetryCandidate] = []
    if source == "gitee_live" and raw_events is not None:
        for raw_event in raw_events:
            if len(candidates) >= 10:
                break
            if not isinstance(raw_event, dict):
                continue
            candidates.append(_parse_gitee_event(raw_event, username=clean_username))
        if not candidates:
            return {
                "source": "gitee_live",
                "username": clean_username,
                "pulledCount": 0,
                "stagedNew": 0,
                "duplicates": 0,
                "records": [],
            }
    else:
        candidates = _build_gitee_fallback_candidates(
            username=clean_username,
            today_iso=today_iso,
            fallback_reason=fallback_reason or "unavailable",
        )

    match = auto_match_goal_and_task_for_source(
        session,
        user_id=user_id,
        source="github",
        goal_id=scoped_goal.id if scoped_goal is not None else None,
    )
    matched_goal_id = (
        scoped_goal.id
        if scoped_goal is not None
        else (match.goal.id if match.goal is not None else None)
    )
    matched_task_id = match.task.id if match.task is not None else None

    records: list[PendingTelemetryRecord] = []
    staged_new = 0
    duplicates = 0
    for candidate in candidates:
        record, created = ingest_pending_record(
            session,
            user_id=user_id,
            source="github",
            external_event_id=candidate.external_event_id,
            title=candidate.title,
            summary=candidate.summary,
            observed_minutes=candidate.observed_minutes,
            payload=candidate.payload,
            goal_id=matched_goal_id,
            task_id=matched_task_id,
        )
        records.append(record)
        if created:
            staged_new += 1
        else:
            duplicates += 1

    goal_map, task_map, title_map = resolve_record_references(
        session, records, user_id=user_id
    )
    dto_records = [
        _serialize_pending_record(
            rec,
            goal_map=goal_map,
            task_map=task_map,
            title_map=title_map,
        )
        for rec in records
    ]

    return {
        "source": source,
        "username": clean_username,
        "pulledCount": len(candidates),
        "stagedNew": staged_new,
        "duplicates": duplicates,
        "records": dto_records,
    }


# ---------------------------------------------------------------------------
# 5. Strict-Allowlist 5-Channel Push Tester (Zero Hardcoded Secrets)
# ---------------------------------------------------------------------------


def _reject_push_endpoint(channel: PushChannel) -> ApiError:
    return ApiError(
        422,
        "INVALID_REQUEST",
        f"Invalid webhook URL or key format for push channel '{channel}'.",
    )


def _parse_strict_channel_url(
    raw: str,
    *,
    expected_host: str,
    channel: PushChannel,
) -> SplitResult:
    lowered = raw.lower()
    if (
        ".." in raw
        or "%2e" in lowered
        or "%2f" in lowered
        or "%5c" in lowered
        or "\\" in raw
    ):
        raise _reject_push_endpoint(channel)

    try:
        parsed = urlsplit(raw)
        port = parsed.port
    except ValueError as exc:
        raise _reject_push_endpoint(channel) from exc
    if parsed.scheme != "https":
        raise _reject_push_endpoint(channel)
    if (
        parsed.username is not None
        or parsed.password is not None
        or port is not None
        or parsed.fragment != ""
        or "@" in parsed.netloc
        or ":" in parsed.netloc
    ):
        raise _reject_push_endpoint(channel)
    if parsed.netloc.lower() != expected_host or (parsed.hostname or "").lower() != expected_host:
        raise _reject_push_endpoint(channel)
    return parsed


def resolve_push_channel_target(
    *,
    channel: PushChannel,
    endpoint_or_key: str,
    title: str,
    body: str,
) -> _PushTarget:
    """Strictly validate channel endpoint/key against the exact HTTPS allowlist."""

    if not isinstance(endpoint_or_key, str):
        raise _reject_push_endpoint(channel)
    raw = endpoint_or_key.strip()
    if (
        not raw
        or _CONTROL_CHAR_RE.search(raw)
        or _WHITESPACE_RE.search(raw)
        or "\\" in raw
        or ".." in raw
    ):
        raise _reject_push_endpoint(channel)

    clean_title = _clean_text(title, max_len=200, default="GoalRoute 个人助手提醒")
    clean_body = filter_invisible_characters(body).strip()
    if not clean_body:
        raise ApiError(422, "INVALID_REQUEST", "Push message body must not be blank.")

    if channel == "bark":
        if _BARK_KEY_RE.fullmatch(raw):
            key = raw
        else:
            parsed = _parse_strict_channel_url(raw, expected_host="api.day.app", channel=channel)
            if parsed.query:
                raise _reject_push_endpoint(channel)
            match = _BARK_PATH_RE.fullmatch(parsed.path)
            if match is None:
                raise _reject_push_endpoint(channel)
            key = match.group(1)
        return _PushTarget(
            url=f"https://api.day.app/{key}",
            payload={
                "title": clean_title,
                "body": clean_body,
                "group": "GoalRoute",
            },
        )

    if channel == "wecom":
        parsed = _parse_strict_channel_url(
            raw, expected_host="qyapi.weixin.qq.com", channel=channel
        )
        if parsed.path != "/cgi-bin/webhook/send" or not parsed.query:
            raise _reject_push_endpoint(channel)
        try:
            params = parse_qs(parsed.query, keep_blank_values=True, strict_parsing=True)
        except ValueError as exc:
            raise _reject_push_endpoint(channel) from exc
        if set(params.keys()) != {"key"} or len(params["key"]) != 1:
            raise _reject_push_endpoint(channel)
        key = params["key"][0]
        if _WECOM_KEY_RE.fullmatch(key) is None:
            raise _reject_push_endpoint(channel)
        return _PushTarget(
            url=f"https://qyapi.weixin.qq.com/cgi-bin/webhook/send?{urlencode({'key': key})}",
            payload={
                "msgtype": "markdown",
                "markdown": {"content": f"### {clean_title}\n{clean_body}"},
            },
        )

    if channel == "serverchan":
        if _SERVERCHAN_KEY_RE.fullmatch(raw):
            send_key = raw
        else:
            parsed = _parse_strict_channel_url(
                raw, expected_host="sctapi.ftqq.com", channel=channel
            )
            if parsed.query:
                raise _reject_push_endpoint(channel)
            match = _SERVERCHAN_PATH_RE.fullmatch(parsed.path)
            if match is None:
                raise _reject_push_endpoint(channel)
            send_key = match.group(1)
        return _PushTarget(
            url=f"https://sctapi.ftqq.com/{send_key}.send",
            payload={
                "title": clean_title,
                "desp": clean_body,
            },
        )

    if channel == "feishu":
        parsed = _parse_strict_channel_url(
            raw, expected_host="open.feishu.cn", channel=channel
        )
        if parsed.query:
            raise _reject_push_endpoint(channel)
        match = _FEISHU_PATH_RE.fullmatch(parsed.path)
        if match is None:
            raise _reject_push_endpoint(channel)
        token = match.group(1)
        return _PushTarget(
            url=f"https://open.feishu.cn/open-apis/bot/v2/hook/{token}",
            payload={
                "msg_type": "text",
                "content": {"text": f"{clean_title}\n{clean_body}"},
            },
        )

    if channel == "dingtalk":
        parsed = _parse_strict_channel_url(
            raw, expected_host="oapi.dingtalk.com", channel=channel
        )
        if parsed.path != "/robot/send" or not parsed.query:
            raise _reject_push_endpoint(channel)
        try:
            params = parse_qs(parsed.query, keep_blank_values=True, strict_parsing=True)
        except ValueError as exc:
            raise _reject_push_endpoint(channel) from exc
        allowed_keys = {"access_token", "timestamp", "sign"}
        if not set(params.keys()).issubset(allowed_keys) or "access_token" not in params:
            raise _reject_push_endpoint(channel)
        if len(params["access_token"]) != 1:
            raise _reject_push_endpoint(channel)
        access_token = params["access_token"][0]
        if _DINGTALK_TOKEN_RE.fullmatch(access_token) is None:
            raise _reject_push_endpoint(channel)
        clean_params: dict[str, str] = {"access_token": access_token}
        if "timestamp" in params:
            if len(params["timestamp"]) != 1 or _DINGTALK_TIMESTAMP_RE.fullmatch(params["timestamp"][0]) is None:
                raise _reject_push_endpoint(channel)
            clean_params["timestamp"] = params["timestamp"][0]
        if "sign" in params:
            if len(params["sign"]) != 1 or _DINGTALK_SIGN_RE.fullmatch(params["sign"][0]) is None:
                raise _reject_push_endpoint(channel)
            clean_params["sign"] = params["sign"][0]
        return _PushTarget(
            url=f"https://oapi.dingtalk.com/robot/send?{urlencode(clean_params)}",
            payload={
                "msgtype": "markdown",
                "markdown": {
                    "title": clean_title,
                    "text": f"### {clean_title}\n{clean_body}",
                },
            },
        )

    raise _reject_push_endpoint(channel)


def _check_channel_business_error(channel: PushChannel, body: Any) -> int | None:
    """Return a non-zero provider error code if JSON body indicates rejection."""

    if not isinstance(body, dict):
        return None
    if channel in ("wecom", "dingtalk"):
        errcode = body.get("errcode")
        if isinstance(errcode, int) and not isinstance(errcode, bool) and errcode != 0:
            return errcode
    elif channel == "feishu":
        for key in ("code", "StatusCode"):
            val = body.get(key)
            if isinstance(val, int) and not isinstance(val, bool) and val != 0:
                return val
    elif channel == "serverchan":
        code = body.get("code")
        if isinstance(code, int) and not isinstance(code, bool) and code != 0:
            return code
    elif channel == "bark":
        code = body.get("code")
        if isinstance(code, int) and not isinstance(code, bool) and code not in (200, 0):
            return code
    return None


def send_channel_push_test(
    *,
    channel: PushChannel,
    endpoint_or_key: str,
    title: str = "GoalRoute 个人助手提醒",
    body: str,
) -> dict[str, Any]:
    """Validate and send a real HTTPS push test to a supported China push channel.

    SECURITY: Never echoes ``endpoint_or_key``, token, key, or raw exception
    strings containing the URL in the returned ``message``.
    """

    target = resolve_push_channel_target(
        channel=channel,
        endpoint_or_key=endpoint_or_key,
        title=title,
        body=body,
    )
    label = _CHANNEL_LABELS[channel]
    started = time.perf_counter()

    try:
        response = httpx.post(
            target.url,
            json=target.payload,
            headers={
                "Content-Type": "application/json",
                "User-Agent": _BROWSER_USER_AGENT,
            },
            timeout=PUSH_TIMEOUT_SECONDS,
            follow_redirects=False,
        )
    except (httpx.HTTPError, TimeoutError, OSError) as exc:
        latency_ms = max(0, int(round((time.perf_counter() - started) * 1000)))
        return {
            "ok": False,
            "channel": channel,
            "latencyMs": latency_ms,
            "httpStatus": 0,
            "message": f"{label}推送请求超时或网络异常（{type(exc).__name__}），请稍后重试。",
        }

    latency_ms = max(0, int(round((time.perf_counter() - started) * 1000)))
    status_code = int(response.status_code)
    if not (200 <= status_code < 300):
        return {
            "ok": False,
            "channel": channel,
            "latencyMs": latency_ms,
            "httpStatus": status_code,
            "message": f"{label}通道返回 HTTP {status_code}，推送未送达，请检查通道配置。",
        }

    parsed_body: Any = None
    try:
        parsed_body = response.json()
    except (ValueError, TypeError):
        parsed_body = None

    biz_error = _check_channel_business_error(channel, parsed_body)
    if biz_error is not None:
        return {
            "ok": False,
            "channel": channel,
            "latencyMs": latency_ms,
            "httpStatus": status_code,
            "message": f"{label}通道返回业务错误码 {biz_error}，请核对机器人配置与安全关键词。",
        }

    return {
        "ok": True,
        "channel": channel,
        "latencyMs": latency_ms,
        "httpStatus": status_code,
        "message": f"{label}测试消息已成功发送。",
    }


# ---------------------------------------------------------------------------
# 6. China Integration Presets (ModelScope MCP + 6 LLM Providers)
# ---------------------------------------------------------------------------


def get_china_integration_presets() -> dict[str, Any]:
    """Return curated China-native ModelScope MCP presets & 6 LLM provider presets."""

    mcp_presets: list[dict[str, Any]] = [
        {
            "id": "modelscope-fetch",
            "name": "魔搭 · 网页与长文抓取 MCP",
            "category": "知识摄取",
            "provider": "ModelScope",
            "transport": "sse",
            "endpointTemplate": "https://mcp.api-inference.modelscope.cn/sse/fetch",
            "description": "将技术博客、课程页面与中文文档自动转换为结构化正文，配合 GoalRoute 生成阶段任务与 SM-2 闪卡。",
            "tags": ["魔搭MCP", "网页剪藏", "资料整理"],
            "docsUrl": "https://modelscope.cn/mcp",
        },
        {
            "id": "modelscope-amap",
            "name": "魔搭 · 高德地图行程感知 MCP",
            "category": "生活与日程",
            "provider": "ModelScope",
            "transport": "sse",
            "endpointTemplate": "https://mcp.api-inference.modelscope.cn/sse/amap-maps",
            "description": "结合通勤时间与线下地点自动评估当日可用精力窗口，防止外出日排期过载。",
            "tags": ["魔搭MCP", "高德地图", "日程排期"],
            "docsUrl": "https://modelscope.cn/mcp",
        },
        {
            "id": "modelscope-gitee",
            "name": "魔搭 · Gitee 码云研发协同 MCP",
            "category": "开发遥测",
            "provider": "ModelScope",
            "transport": "sse",
            "endpointTemplate": "https://mcp.api-inference.modelscope.cn/sse/gitee",
            "description": "零墙直连 Gitee 仓库 Commit、PR 与 Issue 动态，作为 GoalRoute 个人目标的现实执行证据源。",
            "tags": ["魔搭MCP", "Gitee", "研发进度"],
            "docsUrl": "https://modelscope.cn/mcp",
        },
        {
            "id": "modelscope-sequential-thinking",
            "name": "魔搭 · 结构化深度拆解 MCP",
            "category": "规划推理",
            "provider": "ModelScope",
            "transport": "streamable-http",
            "endpointTemplate": "https://mcp.api-inference.modelscope.cn/mcp/sequential-thinking",
            "description": "对复杂论文、毕设或求职备考目标进行多步依赖推理，输出更稳健的里程碑与风险缓冲。",
            "tags": ["魔搭MCP", "目标拆解", "深度推理"],
            "docsUrl": "https://modelscope.cn/mcp",
        },
        {
            "id": "modelscope-bilibili-search",
            "name": "魔搭 · B站课程与资料检索 MCP",
            "category": "学习伴侣",
            "provider": "ModelScope",
            "transport": "sse",
            "endpointTemplate": "https://mcp.api-inference.modelscope.cn/sse/bilibili",
            "description": "检索高质量中文技术公开课与合集目录，一键导入 GoalRoute 课程学习路线。",
            "tags": ["魔搭MCP", "B站网课", "自主学习"],
            "docsUrl": "https://modelscope.cn/mcp",
        },
    ]

    llm_providers: list[dict[str, Any]] = [
        {
            "id": "deepseek",
            "name": "DeepSeek 深度求索",
            "baseUrl": "https://api.deepseek.com/v1",
            "defaultModel": "deepseek-chat",
            "recommendedModels": ["deepseek-chat", "deepseek-reasoner"],
            "apiKeyEnvHint": "DEEPSEEK_API_KEY",
            "supportsTools": True,
            "notes": "标准 OpenAI 兼容接口，推理性价比极高，适合目标拆解、红蓝审稿与复杂排期解释。",
        },
        {
            "id": "qwen",
            "name": "通义千问 Qwen（阿里云百炼）",
            "baseUrl": "https://dashscope.aliyuncs.com/compatible-mode/v1",
            "defaultModel": "qwen-plus",
            "recommendedModels": ["qwen-plus", "qwen-max", "qwen-turbo", "qwq-plus"],
            "apiKeyEnvHint": "DASHSCOPE_API_KEY",
            "supportsTools": True,
            "notes": "阿里云百炼 OpenAI 兼容模式，中文长文档理解与工具调用稳定，国内直连低延迟。",
        },
        {
            "id": "kimi",
            "name": "Moonshot Kimi 月之暗面",
            "baseUrl": "https://api.moonshot.cn/v1",
            "defaultModel": "moonshot-v1-8k",
            "recommendedModels": [
                "moonshot-v1-8k",
                "moonshot-v1-32k",
                "kimi-k2-0711-preview",
            ],
            "apiKeyEnvHint": "MOONSHOT_API_KEY",
            "supportsTools": True,
            "notes": "擅长超长中文讲义、论文与课程笔记消化，适合文档伴学与大纲提炼。",
        },
        {
            "id": "zhipu",
            "name": "智谱清言 GLM",
            "baseUrl": "https://open.bigmodel.cn/api/paas/v4",
            "defaultModel": "glm-4-plus",
            "recommendedModels": ["glm-4-plus", "glm-4-air", "glm-4-flash"],
            "apiKeyEnvHint": "ZHIPUAI_API_KEY",
            "supportsTools": True,
            "notes": "支持标准 Function Calling 与结构化 JSON 输出，glm-4-flash 适合轻量级巡检与闪卡生成。",
        },
        {
            "id": "siliconflow",
            "name": "硅基流动 SiliconFlow",
            "baseUrl": "https://api.siliconflow.cn/v1",
            "defaultModel": "Qwen/Qwen2.5-72B-Instruct",
            "recommendedModels": [
                "Qwen/Qwen2.5-72B-Instruct",
                "deepseek-ai/DeepSeek-V3",
                "deepseek-ai/DeepSeek-R1",
            ],
            "apiKeyEnvHint": "SILICONFLOW_API_KEY",
            "supportsTools": True,
            "notes": "一站式聚合国内主流开源旗舰模型，OpenAI 兼容接口即填即用。",
        },
        {
            "id": "ollama",
            "name": "本地 Ollama（隐私优先零费用）",
            "baseUrl": "http://127.0.0.1:11434/v1",
            "defaultModel": "qwen2.5:14b",
            "recommendedModels": ["qwen2.5:14b", "deepseek-r1:14b", "llama3.1:8b"],
            "apiKeyEnvHint": "OLLAMA_API_KEY（本地部署可填 ollama）",
            "supportsTools": True,
            "notes": "100% 本地离线运行，敏感个人计划与复盘数据完全不出本机。",
        },
    ]

    return {
        "mcpPresets": mcp_presets,
        "llmProviders": llm_providers,
    }


__all__ = [
    "BILIBILI_BVID_PATTERN",
    "BILIBILI_TIMEOUT_SECONDS",
    "BILIBILI_VIEW_URL_TEMPLATE",
    "GITEE_EVENTS_URL_TEMPLATE",
    "GITEE_TIMEOUT_SECONDS",
    "GITEE_USERNAME_PATTERN",
    "LEETCODE_CN_GRAPHQL_URL",
    "LEETCODE_CN_TIMEOUT_SECONDS",
    "LEETCODE_USERNAME_PATTERN",
    "PUSH_TIMEOUT_SECONDS",
    "PushChannel",
    "URL_CLIP_MAX_BYTES",
    "URL_CLIP_TIMEOUT_SECONDS",
    "UrlClipMode",
    "clip_url_or_text",
    "extract_bvid",
    "get_china_integration_presets",
    "parse_bilibili_course",
    "pull_gitee_public_events",
    "pull_leetcode_cn_progress",
    "resolve_and_validate_dns_ips",
    "resolve_push_channel_target",
    "send_channel_push_test",
    "validate_gitee_username",
    "validate_leetcode_username",
    "validate_url_syntax_for_ssrf",
]
