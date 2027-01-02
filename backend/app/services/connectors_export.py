"""External connectors (GitHub public events) & personal export services (GoalRoute 3.0 B5).

Provides three user-scoped capabilities:
1. ``pull_github_public_events``: SSRF-safe GitHub public events puller with
   graceful offline/rate-limit fallback. Strictly stages into
   ``pending_telemetry_records(status='PENDING')`` via ``telemetry_inbox``;
   NEVER writes ``execution_logs`` and NEVER advances ``goals.revision``.
2. ``export_user_calendar_ics``: RFC 5545 compliant iCalendar (``.ics``)
   exporter with proper TEXT escaping, UTF-8 75-octet line folding, and CRLF
   line endings.
3. ``build_weekly_brief``: Pure read-only weekly execution brief aggregating
   goals/stages/tasks/execution logs together with ``cognitive_twin`` metrics,
   a strict 3-layer acyclic Sankey DAG, daily heatmap, and Markdown report.
"""

from __future__ import annotations

import hashlib
import json
import re
from collections import Counter, defaultdict
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta
from typing import Any, Literal

import httpx
from sqlalchemy import select, text
from sqlalchemy.exc import OperationalError, ProgrammingError
from sqlalchemy.orm import Session

from app.core.errors import ApiError
from app.models.channels_telemetry import PendingTelemetryRecord
from app.models.entities import ExecutionLog, Goal, Stage, Task, User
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

GITHUB_EVENTS_URL_TEMPLATE = "https://api.github.com/users/{username}/events/public"
GITHUB_TIMEOUT_SECONDS = 5.0
GITHUB_USERNAME_PATTERN = re.compile(r"^[A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38}$")

_GITHUB_SUPPORTED_EVENT_TYPES: tuple[str, ...] = ("PushEvent", "PullRequestEvent")
_MIN_OBSERVED_MINUTES = 15
_MAX_OBSERVED_MINUTES = 180
_MIN_PULL_LIMIT = 1
_MAX_PULL_LIMIT = 20
_MIN_BRIEF_DAYS = 1
_MAX_BRIEF_DAYS = 30

_ICS_PRODID = "-//GoalRoute//GoalRoute 3.0 Calendar Export//ZH"
_ICS_MAX_OCTETS = 75

_OUTCOME_LABELS: dict[str, str] = {
    "COMPLETED": "已完成",
    "IN_PROGRESS": "进行中",
    "TODO": "待开始",
    "BLOCKED": "受阻",
}
_OUTCOME_ORDER: tuple[str, ...] = ("已完成", "进行中", "待开始", "受阻")

_HIGH_PRIORITIES = frozenset({"HIGH", "P0", "P1", "URGENT", "高", "紧急"})
_LOW_PRIORITIES = frozenset({"LOW", "P3", "P4", "低"})


@dataclass(frozen=True)
class _StagedEventCandidate:
    external_event_id: str
    title: str
    summary: str
    observed_minutes: int
    payload: dict[str, Any]


def _ensure_utc(value: datetime) -> datetime:
    if value.tzinfo is None:
        return value.replace(tzinfo=UTC)
    return value.astimezone(UTC)


def _safe_nonneg_int(value: Any, default: int = 0) -> int:
    if isinstance(value, bool):
        return default
    if isinstance(value, int):
        return max(0, value)
    if isinstance(value, float):
        return max(0, int(value))
    if isinstance(value, str):
        stripped = value.strip()
        if stripped.isdigit():
            return int(stripped)
    return default


def _is_goal_archived(goal: Goal) -> bool:
    if bool(getattr(goal, "archived", False)):
        return True
    status = getattr(goal, "status", None)
    return isinstance(status, str) and status.strip().upper() == "ARCHIVED"


def _clamp_observed_minutes(minutes: int) -> int:
    return max(_MIN_OBSERVED_MINUTES, min(_MAX_OBSERVED_MINUTES, int(minutes)))


def _stable_event_id(event: dict[str, Any], prefix: str) -> str:
    raw_id = event.get("id")
    if raw_id is not None and not isinstance(raw_id, bool):
        cleaned = str(raw_id).strip()
        if cleaned:
            return cleaned
    canonical = json.dumps(event, sort_keys=True, default=str, ensure_ascii=False)
    digest = hashlib.sha256(f"{prefix}:{canonical}".encode()).hexdigest()[:16]
    return digest


def _extract_repo_name(event: dict[str, Any], fallback_username: str) -> str:
    repo = event.get("repo")
    if isinstance(repo, dict):
        name = str(repo.get("name") or "").strip()
        if name:
            return filter_invisible_characters(name)
    return f"{fallback_username}/unknown"


def _first_line(text: str, default: str) -> str:
    cleaned = filter_invisible_characters(text).strip()
    if not cleaned:
        return default
    first = cleaned.splitlines()[0].strip()
    return first or default


def validate_github_username(username: str) -> str:
    """Validate a GitHub username against the strict allowlist regex (SSRF guard)."""

    if not isinstance(username, str):
        raise ApiError(422, "INVALID_REQUEST", "Invalid GitHub username.")
    cleaned = username.strip()
    if not cleaned or GITHUB_USERNAME_PATTERN.fullmatch(cleaned) is None:
        raise ApiError(422, "INVALID_REQUEST", "Invalid GitHub username.")
    return cleaned


def _parse_push_event(
    event: dict[str, Any],
    *,
    username: str,
) -> _StagedEventCandidate:
    event_id = _stable_event_id(event, "push")
    repo_name = _extract_repo_name(event, username)
    raw_payload = event.get("payload")
    ev_payload: dict[str, Any] = raw_payload if isinstance(raw_payload, dict) else {}

    raw_ref = str(ev_payload.get("ref") or "").strip()
    branch = raw_ref.removeprefix("refs/heads/") if raw_ref else "main"
    branch = filter_invisible_characters(branch).strip() or "main"

    raw_commits = ev_payload.get("commits")
    commits = [c for c in raw_commits if isinstance(c, dict)] if isinstance(raw_commits, list) else []

    size_hint = _safe_nonneg_int(ev_payload.get("size"))
    distinct_hint = _safe_nonneg_int(ev_payload.get("distinct_size"))
    commit_count = size_hint or distinct_hint or len(commits) or 1

    first_message = "代码推送"
    head_sha = str(ev_payload.get("head") or "").strip()[:12]
    for commit in commits:
        msg = _first_line(str(commit.get("message") or ""), "")
        if msg:
            first_message = clamp_text(msg, 120)
            if not head_sha:
                head_sha = str(commit.get("sha") or "").strip()[:12]
            break
    if not head_sha and commits:
        head_sha = str(commits[0].get("sha") or "").strip()[:12]

    observed_minutes = _clamp_observed_minutes(commit_count * 15)
    created_at_str = str(event.get("created_at") or "").strip()

    title = clamp_text(
        f"GitHub Push · {repo_name} ({branch}): {first_message}",
        MAX_TITLE_LENGTH,
    )
    summary = clamp_text(
        f"仓库 {repo_name} 分支 {branch} 推送 {commit_count} 次提交，首条提交：{first_message}",
        MAX_SUMMARY_LENGTH,
    )
    payload: dict[str, Any] = {
        "connector": "githubPublicEvents",
        "eventType": "PushEvent",
        "eventId": event_id,
        "username": username,
        "repository": repo_name,
        "branch": branch,
        "commitCount": commit_count,
        "firstCommitMessage": first_message,
        "headSha": head_sha,
        "eventCreatedAt": created_at_str,
        "auditableFallback": False,
    }
    return _StagedEventCandidate(
        external_event_id=f"github:push:{event_id}",
        title=title,
        summary=summary,
        observed_minutes=observed_minutes,
        payload=payload,
    )


def _parse_pull_request_event(
    event: dict[str, Any],
    *,
    username: str,
) -> _StagedEventCandidate:
    event_id = _stable_event_id(event, "pr")
    repo_name = _extract_repo_name(event, username)
    raw_payload = event.get("payload")
    ev_payload: dict[str, Any] = raw_payload if isinstance(raw_payload, dict) else {}
    raw_pr = ev_payload.get("pull_request")
    pr_obj: dict[str, Any] = raw_pr if isinstance(raw_pr, dict) else {}

    action = filter_invisible_characters(str(ev_payload.get("action") or "updated")).strip() or "updated"
    pr_number = _safe_nonneg_int(pr_obj.get("number")) or _safe_nonneg_int(ev_payload.get("number"))
    pr_title = clamp_text(
        _first_line(str(pr_obj.get("title") or ""), f"Pull Request #{pr_number or 1}"),
        160,
    )
    merged = bool(pr_obj.get("merged", False)) or bool(pr_obj.get("merged_at"))

    pr_commits = _safe_nonneg_int(pr_obj.get("commits"))
    changed_files = _safe_nonneg_int(pr_obj.get("changed_files"))
    additions = _safe_nonneg_int(pr_obj.get("additions"))
    deletions = _safe_nonneg_int(pr_obj.get("deletions"))

    if pr_commits > 0 or changed_files > 0 or (additions + deletions) > 0:
        estimated = 20 + pr_commits * 10 + changed_files * 5 + ((additions + deletions) // 50) * 5
    elif merged:
        estimated = 45
    elif action == "opened":
        estimated = 35
    else:
        estimated = 25
    observed_minutes = _clamp_observed_minutes(estimated)

    created_at_str = str(event.get("created_at") or "").strip()
    pr_label = f"#{pr_number}" if pr_number > 0 else "PR"
    status_label = "已合并" if merged else action

    title = clamp_text(
        f"GitHub PR {pr_label} ({status_label}) · {pr_title}",
        MAX_TITLE_LENGTH,
    )
    summary = clamp_text(
        f"仓库 {repo_name} PR {pr_label}（{status_label}）：{pr_title}",
        MAX_SUMMARY_LENGTH,
    )
    payload: dict[str, Any] = {
        "connector": "githubPublicEvents",
        "eventType": "PullRequestEvent",
        "eventId": event_id,
        "username": username,
        "repository": repo_name,
        "pullRequestNumber": pr_number,
        "action": action,
        "pullRequestTitle": pr_title,
        "merged": merged,
        "eventCreatedAt": created_at_str,
        "auditableFallback": False,
    }
    return _StagedEventCandidate(
        external_event_id=f"github:pr:{event_id}",
        title=title,
        summary=summary,
        observed_minutes=observed_minutes,
        payload=payload,
    )


def _build_github_fallback_candidates(
    *,
    username: str,
    today_iso: str,
    fallback_reason: str,
    limit: int,
) -> list[_StagedEventCandidate]:
    username_key = username.lower()
    repo_name = f"{username}/goalroute-workspace"
    push_candidate = _StagedEventCandidate(
        external_event_id=f"github:fallback:{username_key}:{today_iso}:push-1",
        title=clamp_text(
            f"GitHub Push（离线样例）· {repo_name} (main)",
            MAX_TITLE_LENGTH,
        ),
        summary=clamp_text(
            f"GitHub 公开事件接口暂不可用（{fallback_reason}），已生成可审计 PushEvent 样例（2 次提交）待人工确认。",
            MAX_SUMMARY_LENGTH,
        ),
        observed_minutes=35,
        payload={
            "connector": "githubPublicEvents",
            "eventType": "PushEvent",
            "username": username,
            "repository": repo_name,
            "branch": "main",
            "commitCount": 2,
            "firstCommitMessage": "feat: sync milestone execution progress",
            "auditableFallback": True,
            "fallbackReason": fallback_reason,
        },
    )
    pr_candidate = _StagedEventCandidate(
        external_event_id=f"github:fallback:{username_key}:{today_iso}:pr-1",
        title=clamp_text(
            f"GitHub PR #101（离线样例）· {repo_name}",
            MAX_TITLE_LENGTH,
        ),
        summary=clamp_text(
            f"GitHub 公开事件接口暂不可用（{fallback_reason}），已生成可审计 PullRequestEvent 样例（已合并）待人工确认。",
            MAX_SUMMARY_LENGTH,
        ),
        observed_minutes=50,
        payload={
            "connector": "githubPublicEvents",
            "eventType": "PullRequestEvent",
            "username": username,
            "repository": repo_name,
            "pullRequestNumber": 101,
            "action": "closed",
            "pullRequestTitle": "feat: finalize milestone checklist and tests",
            "merged": True,
            "auditableFallback": True,
            "fallbackReason": fallback_reason,
        },
    )
    return [push_candidate, pr_candidate][:limit]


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


def pull_github_public_events(
    session: Session,
    *,
    user_id: int,
    username: str,
    goal_public_id: str | None = None,
    limit: int = 5,
    now: datetime | None = None,
) -> dict[str, Any]:
    """Pull public GitHub Push/PR events and safely stage them in the telemetry inbox.

    HARD INVARIANT: Only writes to ``pending_telemetry_records(status='PENDING')``
    via ``ingest_pending_record``; NEVER writes ``execution_logs`` and NEVER
    advances ``goals.revision``.
    """

    clean_username = validate_github_username(username)
    effective_limit = max(_MIN_PULL_LIMIT, min(int(limit), _MAX_PULL_LIMIT))
    current_utc = _ensure_utc(now) if now is not None else datetime.now(UTC)

    scoped_goal: Goal | None = None
    if goal_public_id is not None:
        scoped_goal = resolve_owned_goal(session, goal_public_id, user_id)

    url = GITHUB_EVENTS_URL_TEMPLATE.format(username=clean_username)
    headers = {
        "Accept": "application/vnd.github+json",
        "User-Agent": "GoalRoute-Connector/3.0",
    }

    source: Literal["github_live", "fallback"] = "github_live"
    fallback_reason: str | None = None
    raw_events: list[Any] | None = None

    try:
        response = httpx.get(
            url,
            headers=headers,
            timeout=GITHUB_TIMEOUT_SECONDS,
            follow_redirects=False,
        )
    except (httpx.HTTPError, TimeoutError) as exc:
        source = "fallback"
        fallback_reason = f"http_error:{type(exc).__name__}"
    else:
        if response.status_code != 200:
            source = "fallback"
            fallback_reason = f"http_status_{response.status_code}"
        else:
            try:
                parsed_json = response.json()
            except (ValueError, TypeError):
                source = "fallback"
                fallback_reason = "invalid_json"
            else:
                if isinstance(parsed_json, list):
                    raw_events = parsed_json
                else:
                    source = "fallback"
                    fallback_reason = "unexpected_payload_type"

    candidates: list[_StagedEventCandidate] = []
    if source == "github_live" and raw_events is not None:
        for raw_event in raw_events:
            if len(candidates) >= effective_limit:
                break
            if not isinstance(raw_event, dict):
                continue
            event_type = raw_event.get("type")
            if event_type not in _GITHUB_SUPPORTED_EVENT_TYPES:
                continue
            if event_type == "PushEvent":
                candidates.append(_parse_push_event(raw_event, username=clean_username))
            elif event_type == "PullRequestEvent":
                candidates.append(_parse_pull_request_event(raw_event, username=clean_username))
        if not candidates:
            return {
                "username": clean_username,
                "source": "github_live",
                "fetched": 0,
                "stagedNew": 0,
                "duplicates": 0,
                "items": [],
            }
    else:
        candidates = _build_github_fallback_candidates(
            username=clean_username,
            today_iso=current_utc.date().isoformat(),
            fallback_reason=fallback_reason or "unavailable",
            limit=effective_limit,
        )

    match = auto_match_goal_and_task_for_source(
        session,
        user_id=user_id,
        source="github",
        goal_id=scoped_goal.id if scoped_goal is not None else None,
    )
    matched_goal_id = scoped_goal.id if scoped_goal is not None else (
        match.goal.id if match.goal is not None else None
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
    items = [
        _serialize_pending_record(
            rec,
            goal_map=goal_map,
            task_map=task_map,
            title_map=title_map,
        )
        for rec in records
    ]

    return {
        "username": clean_username,
        "source": source,
        "fetched": len(candidates),
        "stagedNew": staged_new,
        "duplicates": duplicates,
        "items": items,
    }


def _ics_escape(value: str) -> str:
    """Escape TEXT values per RFC 5545 Section 3.3.11."""

    normalized = value.replace("\r\n", "\n").replace("\r", "\n")
    return (
        normalized.replace("\\", "\\\\")
        .replace(";", "\\;")
        .replace(",", "\\,")
        .replace("\n", "\\n")
    )


def _ics_fold_line(line: str, max_octets: int = _ICS_MAX_OCTETS) -> str:
    """Fold a single content line at 75 UTF-8 octets without splitting characters."""

    if len(line.encode("utf-8")) <= max_octets:
        return line

    chunks: list[str] = []
    current_chars: list[str] = []
    current_bytes = 0
    limit = max_octets

    for ch in line:
        ch_bytes = len(ch.encode("utf-8"))
        if current_bytes + ch_bytes > limit and current_chars:
            chunks.append("".join(current_chars))
            current_chars = [ch]
            current_bytes = ch_bytes
            limit = max_octets - 1
        else:
            current_chars.append(ch)
            current_bytes += ch_bytes

    if current_chars:
        chunks.append("".join(current_chars))

    return "\r\n ".join(chunks)


def _ics_priority_value(priority: str) -> int:
    normalized = priority.strip().upper()
    if normalized in _HIGH_PRIORITIES or priority.strip() in _HIGH_PRIORITIES:
        return 1
    if normalized in _LOW_PRIORITIES or priority.strip() in _LOW_PRIORITIES:
        return 9
    return 5


def authenticate_calendar_ics_token(
    session: Session,
    token: str,
    *,
    now: datetime | None = None,
) -> User:
    """Authenticate a Personal Access Token (``?token=gr_pat_...``) for calendar.ics.

    Validates ``hashlib.sha256(token.encode("utf-8")).hexdigest()`` against
    ``personal_access_tokens`` where ``revoked_at IS NULL`` and
    ``scope IN ('calendar_ics', 'all')``, updating ``last_used_at`` on success.
    Gracefully degrades to ``401 AUTH_REQUIRED`` (never ``500``) when the
    ``personal_access_tokens`` table has not been migrated yet.
    """

    if not isinstance(token, str) or not token.strip():
        raise ApiError(401, "AUTH_REQUIRED", "Authentication is required.")

    hashed = hashlib.sha256(token.encode("utf-8")).hexdigest()
    current_utc = _ensure_utc(now) if now is not None else datetime.now(UTC)

    try:
        row = session.execute(
            text(
                "SELECT id, user_id "
                "FROM personal_access_tokens "
                "WHERE token_hash = :token_hash "
                "  AND revoked_at IS NULL "
                "  AND scope IN ('calendar_ics', 'all') "
                "LIMIT 1"
            ),
            {"token_hash": hashed},
        ).first()
    except (ProgrammingError, OperationalError):
        session.rollback()
        raise ApiError(401, "AUTH_REQUIRED", "Authentication is required.") from None

    if row is None:
        raise ApiError(401, "AUTH_REQUIRED", "Authentication is required.")

    token_id = int(row[0])
    user_id = int(row[1])

    try:
        session.execute(
            text(
                "UPDATE personal_access_tokens "
                "SET last_used_at = :now "
                "WHERE id = :token_id"
            ),
            {"now": current_utc, "token_id": token_id},
        )
    except (ProgrammingError, OperationalError):
        session.rollback()
        raise ApiError(401, "AUTH_REQUIRED", "Authentication is required.") from None

    user = session.get(User, user_id)
    if user is None:
        session.rollback()
        raise ApiError(401, "AUTH_REQUIRED", "Authentication is required.")

    return user


def _resolve_active_goals(
    session: Session,
    *,
    user_id: int,
    goal_public_id: str | None = None,
    goal_public_ids: Sequence[str] | None = None,
) -> list[Goal]:
    """Resolve user-owned active goals with strict cross-user 404 isolation."""

    requested_ids: list[str] = []
    seen_ids: set[str] = set()
    if goal_public_id is not None:
        cleaned = goal_public_id.strip()
        if cleaned and cleaned not in seen_ids:
            seen_ids.add(cleaned)
            requested_ids.append(cleaned)
    if goal_public_ids is not None:
        for raw_pid in goal_public_ids:
            cleaned = str(raw_pid).strip()
            if cleaned and cleaned not in seen_ids:
                seen_ids.add(cleaned)
                requested_ids.append(cleaned)

    if requested_ids:
        resolved: list[Goal] = []
        for pid in requested_ids:
            owned_goal = resolve_owned_goal(session, pid, user_id)
            if not _is_goal_archived(owned_goal):
                resolved.append(owned_goal)
        return resolved

    all_goals = session.execute(
        select(Goal).where(Goal.user_id == user_id).order_by(Goal.id.asc())
    ).scalars().all()
    return [g for g in all_goals if not _is_goal_archived(g)]


def export_user_calendar_ics(
    session: Session,
    *,
    user: User,
    goal_public_id: str | None = None,
    goal_public_ids: Sequence[str] | None = None,
    now: datetime | None = None,
) -> str:
    """Export the authenticated user's tasks as a standard RFC 5545 iCalendar string."""

    zone = resolve_user_zone(user.timezone)
    current_utc = _ensure_utc(now) if now is not None else datetime.now(UTC)
    dtstamp = current_utc.strftime("%Y%m%dT%H%M%SZ")
    tz_name = str(getattr(zone, "key", "") or user.timezone or "Asia/Shanghai")

    goals = _resolve_active_goals(
        session,
        user_id=user.id,
        goal_public_id=goal_public_id,
        goal_public_ids=goal_public_ids,
    )
    cal_name = "GoalRoute 个人执行日程"

    goal_by_id: dict[int, Goal] = {g.id: g for g in goals}
    goal_ids = list(goal_by_id.keys())

    stages_by_id: dict[int, Stage] = {}
    tasks: list[Task] = []
    if goal_ids:
        stage_rows = session.execute(
            select(Stage)
            .where(Stage.goal_id.in_(goal_ids))
            .order_by(Stage.goal_id.asc(), Stage.order_index.asc(), Stage.id.asc())
        ).scalars().all()
        stages_by_id = {s.id: s for s in stage_rows}

        tasks = list(
            session.execute(
                select(Task)
                .join(Goal, Goal.id == Task.goal_id)
                .where(Goal.user_id == user.id, Task.goal_id.in_(goal_ids))
                .order_by(Task.id.asc())
            ).scalars().all()
        )
        tasks.sort(
            key=lambda t: (
                t.due_date is None,
                t.due_date or date.max,
                t.goal_id,
                t.stage_id,
                t.id,
            )
        )

    lines: list[str] = [
        "BEGIN:VCALENDAR",
        "VERSION:2.0",
        f"PRODID:{_ICS_PRODID}",
        "CALSCALE:GREGORIAN",
        "METHOD:PUBLISH",
        f"X-WR-CALNAME:{_ics_escape(cal_name)}",
        f"X-WR-TIMEZONE:{_ics_escape(tz_name)}",
        "REFRESH-INTERVAL;VALUE=DURATION:PT1H",
        "X-PUBLISHED-TTL:PT1H",
    ]

    for task in tasks:
        goal = goal_by_id.get(task.goal_id)
        if goal is None:
            continue
        stage = stages_by_id.get(task.stage_id)

        if task.due_date is not None:
            start_date = task.due_date
        elif goal.due_date is not None:
            start_date = goal.due_date
        elif task.created_at is not None:
            start_date = _ensure_utc(task.created_at).astimezone(zone).date()
        else:
            start_date = current_utc.astimezone(zone).date()
        end_date = start_date + timedelta(days=1)

        desc_parts = [f"目标：{goal.title}"]
        if stage is not None:
            desc_parts.append(f"阶段：{stage.title}")
        desc_parts.append(f"计划时长：{task.planned_minutes} 分钟")
        desc_parts.append(f"状态：{task.status}")
        desc_parts.append(f"优先级：{task.priority}")
        if task.completion_criteria:
            desc_parts.append(f"完成标准：{task.completion_criteria}")
        description = "\n".join(desc_parts)

        raw_categories: list[str] = []
        if goal.category and goal.category.strip():
            raw_categories.append(goal.category.strip())
        if goal.title and goal.title.strip() and goal.title.strip() not in raw_categories:
            raw_categories.append(goal.title.strip())
        if not raw_categories:
            raw_categories.append("GoalRoute")
        categories_str = ",".join(_ics_escape(cat) for cat in raw_categories)

        lines.extend(
            [
                "BEGIN:VEVENT",
                f"UID:task-{task.public_id}@goalroute.local",
                f"DTSTAMP:{dtstamp}",
                f"DTSTART;VALUE=DATE:{start_date.strftime('%Y%m%d')}",
                f"DTEND;VALUE=DATE:{end_date.strftime('%Y%m%d')}",
                f"SUMMARY:{_ics_escape(task.title)}",
                f"DESCRIPTION:{_ics_escape(description)}",
                f"CATEGORIES:{categories_str}",
                "STATUS:CONFIRMED",
                f"PRIORITY:{_ics_priority_value(task.priority)}",
                f"X-GOALROUTE-STATUS:{_ics_escape(task.status)}",
                "END:VEVENT",
            ]
        )

    lines.append("END:VCALENDAR")
    folded = [_ics_fold_line(line) for line in lines]
    return "\r\n".join(folded) + "\r\n"


def _compute_streak_days(active_dates: set[date], today: date) -> int:
    """Count consecutive days with execution logs starting from today (or yesterday)."""

    if today in active_dates:
        cursor = today
    elif (today - timedelta(days=1)) in active_dates:
        cursor = today - timedelta(days=1)
    else:
        return 0

    streak = 0
    while cursor in active_dates:
        streak += 1
        cursor -= timedelta(days=1)
    return streak


def _allocate_unique_name(
    preferred: str,
    used_names: set[str],
    *,
    fallback_suffix: str,
) -> str:
    candidate = preferred
    if candidate not in used_names:
        used_names.add(candidate)
        return candidate
    suffixed = f"{preferred} ({fallback_suffix})"
    if suffixed not in used_names:
        used_names.add(suffixed)
        return suffixed
    index = 2
    while True:
        numbered = f"{preferred} ({fallback_suffix}-{index})"
        if numbered not in used_names:
            used_names.add(numbered)
            return numbered
        index += 1


def build_upcoming_schedule(
    session: Session,
    *,
    user: User,
    goal_public_ids: Sequence[str] | None = None,
    now: datetime | None = None,
) -> dict[str, Any]:
    """Return the user's real active goals and upcoming unfinished tasks."""

    zone = resolve_user_zone(user.timezone)
    current_utc = _ensure_utc(now) if now is not None else datetime.now(UTC)
    today = current_utc.astimezone(zone).date()

    goals = _resolve_active_goals(
        session,
        user_id=user.id,
        goal_public_ids=goal_public_ids,
    )
    if not goals:
        return {"goals": [], "items": []}

    goal_by_id = {g.id: g for g in goals}
    goal_ids = list(goal_by_id.keys())

    stages = session.execute(
        select(Stage)
        .where(Stage.goal_id.in_(goal_ids))
        .order_by(Stage.goal_id.asc(), Stage.order_index.asc(), Stage.id.asc())
    ).scalars().all()
    stage_title_by_id = {s.id: s.title for s in stages}

    unfinished_tasks = list(
        session.execute(
            select(Task)
            .join(Goal, Goal.id == Task.goal_id)
            .where(
                Goal.user_id == user.id,
                Task.goal_id.in_(goal_ids),
                Task.status != "COMPLETED",
            )
            .order_by(Task.id.asc())
        ).scalars().all()
    )
    unfinished_tasks.sort(
        key=lambda t: (
            t.due_date is None,
            t.due_date or date.max,
            t.goal_id,
            t.id,
        )
    )

    remaining_count_by_goal: dict[int, int] = defaultdict(int)
    remaining_minutes_by_goal: dict[int, int] = defaultdict(int)
    items: list[dict[str, Any]] = []

    for task in unfinished_tasks:
        goal = goal_by_id.get(task.goal_id)
        if goal is None:
            continue
        planned = max(0, int(task.planned_minutes))
        remaining_count_by_goal[goal.id] += 1
        remaining_minutes_by_goal[goal.id] += planned
        items.append(
            {
                "taskId": task.public_id,
                "goalId": goal.public_id,
                "goalTitle": goal.title,
                "stageTitle": stage_title_by_id.get(task.stage_id, "默认阶段"),
                "title": task.title,
                "status": task.status,
                "priority": task.priority,
                "dueDate": task.due_date,
                "plannedMinutes": planned,
                "overdue": bool(task.due_date is not None and task.due_date < today),
            }
        )

    goal_entries: list[dict[str, Any]] = []
    for goal in goals:
        goal_entries.append(
            {
                "goalId": goal.public_id,
                "title": goal.title,
                "category": goal.category,
                "dueDate": goal.due_date,
                "weeklyAvailableMinutes": goal.weekly_available_minutes,
                "remainingTaskCount": remaining_count_by_goal.get(goal.id, 0),
                "remainingMinutes": remaining_minutes_by_goal.get(goal.id, 0),
            }
        )

    return {
        "goals": goal_entries,
        "items": items,
    }


def _build_sankey_graph(
    *,
    goals: list[Goal],
    stages: list[Stage],
    tasks: list[Task],
    actual_by_task: dict[int, int],
) -> dict[str, list[dict[str, Any]]]:
    """Build a strict 3-layer acyclic Sankey DAG: goal -> stage -> outcome.

    Covers ALL active goals of the user (including goals not yet broken into
    tasks, via a deterministic ``待拆解 -> 待开始`` path) with zero duplicate or
    dangling node references.
    """

    if not goals:
        return {"nodes": [], "links": []}

    goal_by_id = {g.id: g for g in goals}

    # Reserve outcome labels first so goals and stages never collide with outcomes.
    reserved_outcomes = set(_OUTCOME_ORDER)
    used_names: set[str] = set(reserved_outcomes)

    goal_node_name: dict[int, str] = {}
    for goal in goals:
        base_title = goal.title.strip() or f"目标 #{goal.id}"
        goal_node_name[goal.id] = _allocate_unique_name(
            base_title,
            used_names,
            fallback_suffix=goal.public_id[-4:] if goal.public_id else str(goal.id),
        )

    stage_title_counts = Counter(
        (s.title.strip() or f"阶段 {s.order_index}") for s in stages
    )
    stage_node_name: dict[int, str] = {}
    for stage in stages:
        parent_goal = goal_by_id.get(stage.goal_id)
        if parent_goal is None:
            continue
        base_stage = stage.title.strip() or f"阶段 {stage.order_index}"
        if stage_title_counts[base_stage] > 1 or base_stage in used_names:
            preferred = f"{goal_node_name[parent_goal.id]} · {base_stage}"
        else:
            preferred = base_stage
        stage_node_name[stage.id] = _allocate_unique_name(
            preferred,
            used_names,
            fallback_suffix=f"S{stage.order_index}",
        )

    fallback_stage_name_by_goal: dict[int, str] = {}
    goal_to_stage: dict[tuple[str, str], int] = defaultdict(int)
    stage_to_outcome: dict[tuple[str, str], int] = defaultdict(int)
    active_goals: list[str] = []
    active_goals_set: set[str] = set()
    active_stages: list[str] = []
    active_stages_set: set[str] = set()
    active_outcomes_set: set[str] = set()

    for task in tasks:
        if task.goal_id not in goal_node_name:
            continue
        g_name = goal_node_name[task.goal_id]
        if task.stage_id in stage_node_name:
            s_name = stage_node_name[task.stage_id]
        else:
            if task.goal_id not in fallback_stage_name_by_goal:
                fallback_stage_name_by_goal[task.goal_id] = _allocate_unique_name(
                    f"{g_name} · 默认阶段",
                    used_names,
                    fallback_suffix=f"G{task.goal_id}",
                )
            s_name = fallback_stage_name_by_goal[task.goal_id]

        outcome_name = _OUTCOME_LABELS.get(task.status, _OUTCOME_LABELS["TODO"])
        weight = max(1, actual_by_task.get(task.id, 0) or max(0, task.planned_minutes))

        goal_to_stage[(g_name, s_name)] += weight
        stage_to_outcome[(s_name, outcome_name)] += weight

        if g_name not in active_goals_set:
            active_goals_set.add(g_name)
            active_goals.append(g_name)
        if s_name not in active_stages_set:
            active_stages_set.add(s_name)
            active_stages.append(s_name)
        active_outcomes_set.add(outcome_name)

    # Ensure every active goal is represented in the Sankey portfolio even if
    # it has not yet been broken down into tasks.
    for goal in goals:
        g_name = goal_node_name[goal.id]
        if g_name in active_goals_set:
            continue
        s_name = _allocate_unique_name(
            f"{g_name} · 待拆解",
            used_names,
            fallback_suffix=f"P{goal.id}",
        )
        outcome_name = _OUTCOME_LABELS["TODO"]
        weight = max(1, int(goal.weekly_available_minutes or 30))
        goal_to_stage[(g_name, s_name)] += weight
        stage_to_outcome[(s_name, outcome_name)] += weight
        active_goals_set.add(g_name)
        active_goals.append(g_name)
        if s_name not in active_stages_set:
            active_stages_set.add(s_name)
            active_stages.append(s_name)
        active_outcomes_set.add(outcome_name)

    if not goal_to_stage or not stage_to_outcome:
        return {"nodes": [], "links": []}

    nodes: list[dict[str, Any]] = []
    for name in active_goals:
        nodes.append({"name": name, "category": "goal"})
    for name in active_stages:
        nodes.append({"name": name, "category": "stage"})
    for outcome in _OUTCOME_ORDER:
        if outcome in active_outcomes_set:
            nodes.append({"name": outcome, "category": "outcome"})

    links: list[dict[str, Any]] = []
    for (source_name, target_name), value in goal_to_stage.items():
        if value > 0:
            links.append({"source": source_name, "target": target_name, "value": value})
    for (source_name, target_name), value in stage_to_outcome.items():
        if value > 0:
            links.append({"source": source_name, "target": target_name, "value": value})

    return {"nodes": nodes, "links": links}


def _build_warm_growth_comment(
    *,
    goal_count: int,
    total_focus_minutes: int,
    completed_tasks: int,
    streak_days: int,
) -> str:
    """Return a single warm, encouraging Chinese growth sentence with zero dev jargon."""

    if total_focus_minutes > 0 and completed_tasks > 0:
        if streak_days >= 3:
            return (
                f"连续 {streak_days} 天保持行动、累计专注 {total_focus_minutes} 分钟并完成 "
                f"{completed_tasks} 项任务，你正在用稳健的日常节律把长期目标一步步变成现实。"
            )
        return (
            f"本周期你累计专注 {total_focus_minutes} 分钟并拿下 {completed_tasks} 项任务，"
            "每一次扎实推进都在让远期目标变得触手可及。"
        )
    if total_focus_minutes > 0:
        return (
            f"本周期你已投入 {total_focus_minutes} 分钟专注前行，"
            "持续积累的每段专注都在为下一次关键突破蓄力。"
        )
    if completed_tasks > 0:
        return (
            f"你已完成 {completed_tasks} 项任务，沿着现在的节奏把下一步拆小推进，会越来越顺手。"
        )
    if goal_count > 0:
        return (
            f"你已清晰立下 {goal_count} 个成长目标，"
            "挑一个最轻巧的小步骤开始 5 分钟专注，美好的正循环就会由此启动。"
        )
    return "新的成长旅程正等着你开启，先定下一个最想实现的小目标，一步步走出属于自己的清晰节奏。"


def build_weekly_brief(
    session: Session,
    *,
    user: User,
    days: int = 7,
    goal_public_id: str | None = None,
    goal_public_ids: Sequence[str] | None = None,
    now: datetime | None = None,
) -> dict[str, Any]:
    """Build a pure read-only personal execution brief with Sankey, heatmap, and Markdown."""

    window_days = max(_MIN_BRIEF_DAYS, min(int(days), _MAX_BRIEF_DAYS))
    zone = resolve_user_zone(user.timezone)
    current_utc = _ensure_utc(now) if now is not None else datetime.now(UTC)
    local_now = current_utc.astimezone(zone)
    today = local_now.date()
    period_start = today - timedelta(days=window_days - 1)
    period_label = f"{period_start.isoformat()} ~ {today.isoformat()}"

    goals = _resolve_active_goals(
        session,
        user_id=user.id,
        goal_public_id=goal_public_id,
        goal_public_ids=goal_public_ids,
    )
    scoped_filter = goal_public_id is not None or bool(goal_public_ids)

    goal_ids = [g.id for g in goals]
    stages: list[Stage] = []
    tasks: list[Task] = []
    logs: list[ExecutionLog] = []

    if goal_ids:
        stages = list(
            session.execute(
                select(Stage)
                .where(Stage.goal_id.in_(goal_ids))
                .order_by(Stage.goal_id.asc(), Stage.order_index.asc(), Stage.id.asc())
            ).scalars().all()
        )
        tasks = list(
            session.execute(
                select(Task)
                .join(Goal, Goal.id == Task.goal_id)
                .where(Goal.user_id == user.id, Task.goal_id.in_(goal_ids))
                .order_by(Task.id.asc())
            ).scalars().all()
        )
        logs = list(
            session.execute(
                select(ExecutionLog)
                .where(
                    ExecutionLog.user_id == user.id,
                    ExecutionLog.goal_id.in_(goal_ids),
                )
                .order_by(ExecutionLog.recorded_at.asc(), ExecutionLog.id.asc())
            ).scalars().all()
        )

    cognitive_profile = build_cognitive_profile(
        session,
        user.id,
        user_timezone=user.timezone,
        now=current_utc,
    )
    optimism_ratio = float(cognitive_profile.get("optimismRatio", 1.0))
    golden_windows = [str(w) for w in cognitive_profile.get("goldenWindows", [])]
    golden_window = golden_windows[0] if golden_windows else "上午 09:00-12:00（参考时段）"
    confidence = str(cognitive_profile.get("confidence", "low"))
    sample_count = int(cognitive_profile.get("sampleCount", 0))
    completion_rate_30d = float(cognitive_profile.get("completionRate30d", 0.0))
    scoped_goal_public_ids = {g.public_id for g in goals}
    raw_friction_candidates = list(cognitive_profile.get("frictionCandidates", []))
    friction_candidates = (
        [
            fc
            for fc in raw_friction_candidates
            if fc.get("goalId") in scoped_goal_public_ids
        ]
        if scoped_filter
        else raw_friction_candidates
    )

    minutes_by_day: dict[date, int] = defaultdict(int)
    count_by_day: dict[date, int] = defaultdict(int)
    actual_by_task_all: dict[int, int] = defaultdict(int)
    all_active_dates: set[date] = set()
    period_logs: list[ExecutionLog] = []

    for log in logs:
        local_day = _ensure_utc(log.recorded_at).astimezone(zone).date()
        actual_minutes = max(0, int(log.actual_minutes))
        actual_by_task_all[log.task_id] += actual_minutes
        if local_day <= today:
            all_active_dates.add(local_day)
        if period_start <= local_day <= today:
            period_logs.append(log)
            minutes_by_day[local_day] += actual_minutes
            count_by_day[local_day] += 1

    for task in tasks:
        if task.status == "COMPLETED" and task.completed_at is not None:
            completed_day = _ensure_utc(task.completed_at).astimezone(zone).date()
            if completed_day <= today:
                all_active_dates.add(completed_day)

    heatmap: list[dict[str, Any]] = []
    for offset in range(window_days):
        day = period_start + timedelta(days=offset)
        heatmap.append(
            {
                "date": day.isoformat(),
                "minutes": minutes_by_day.get(day, 0),
                "count": count_by_day.get(day, 0),
            }
        )

    total_planned_minutes = sum(max(0, int(t.planned_minutes)) for t in tasks)
    total_actual_minutes = sum(max(0, int(log.actual_minutes)) for log in period_logs)
    focus_sessions_count = len(period_logs)
    completed_tasks = sum(1 for t in tasks if t.status == "COMPLETED")
    blocked_tasks = sum(1 for t in tasks if t.status == "BLOCKED")
    streak_days = _compute_streak_days(all_active_dates, today)
    growth_comment = _build_warm_growth_comment(
        goal_count=len(goals),
        total_focus_minutes=total_actual_minutes,
        completed_tasks=completed_tasks,
        streak_days=streak_days,
    )

    metrics: dict[str, Any] = {
        "totalPlannedMinutes": total_planned_minutes,
        "totalActualMinutes": total_actual_minutes,
        "totalFocusMinutes": total_actual_minutes,
        "completedTasks": completed_tasks,
        "completedTaskCount": completed_tasks,
        "focusSessionsCount": focus_sessions_count,
        "blockedTasks": blocked_tasks,
        "optimismRatio": optimism_ratio,
        "streakDays": streak_days,
        "goldenWindow": golden_window,
    }

    sankey = _build_sankey_graph(
        goals=goals,
        stages=stages,
        tasks=tasks,
        actual_by_task=actual_by_task_all,
    )

    active_days_in_period = sum(1 for pt in heatmap if pt["count"] > 0)
    total_tasks = len(tasks)
    blocked_task_objs = [t for t in tasks if t.status == "BLOCKED"]
    overdue_task_objs = [
        t
        for t in tasks
        if t.status != "COMPLETED" and t.due_date is not None and t.due_date < today
    ]
    in_progress_or_todo = [
        t for t in tasks if t.status in ("IN_PROGRESS", "TODO")
    ]
    in_progress_or_todo.sort(
        key=lambda t: (
            0 if t.status == "IN_PROGRESS" else 1,
            t.due_date is None,
            t.due_date or date.max,
            t.id,
        )
    )

    highlights: list[str] = []
    if total_actual_minutes > 0:
        highlights.append(
            f"本周期累计投入 {total_actual_minutes} 分钟（共 {len(period_logs)} 条执行记录），活跃 {active_days_in_period}/{window_days} 天。"
        )
    if completed_tasks > 0 and total_tasks > 0:
        pct = round(completed_tasks * 100 / total_tasks)
        highlights.append(f"已完成 {completed_tasks}/{total_tasks} 个任务（总体完成度 {pct}%）。")
    if streak_days >= 2:
        highlights.append(f"已连续执行打卡 {streak_days} 天，保持稳定推进节奏。")
    if golden_windows:
        highlights.append(f"认知孪生黄金专注时段：{', '.join(golden_windows[:2])}。")
    if not highlights:
        highlights.append("已建立个人执行周报基线，完成并记录首条任务执行日志后将自动生成趋势洞察。")

    risks: list[str] = []
    if blocked_task_objs:
        sample_titles = "、".join(t.title for t in blocked_task_objs[:2])
        risks.append(f"存在 {blocked_tasks} 个受阻任务（如「{sample_titles}」），需优先排障或拆分为微步。")
    if overdue_task_objs:
        risks.append(f"有 {len(overdue_task_objs)} 个未完成任务已逾期，建议尽快重排截止日期与优先级。")
    if optimism_ratio >= 1.25:
        risks.append(
            f"个人估算乐观系数偏高（{optimism_ratio:.2f}x），实际耗时常高于计划，建议为新任务预留时间缓冲。"
        )
    if friction_candidates:
        first_friction = friction_candidates[0]
        risks.append(
            f"认知孪生识别到 {len(friction_candidates)} 个高摩擦任务，首要关注「{first_friction['title']}」。"
        )
    if total_actual_minutes == 0:
        risks.append("本周期尚无已确认的执行日志，计划与实际耗时偏差暂无法充分校准。")
    if not risks:
        risks.append("当前未检测到显著逾期或阻塞风险，请继续保持每日复盘节奏。")

    next_week_focus: list[str] = []
    priority_queue = blocked_task_objs[:2] + [
        t for t in overdue_task_objs if t.status != "BLOCKED"
    ][:2]
    seen_focus_ids: set[int] = set()
    for task in priority_queue:
        if task.id in seen_focus_ids:
            continue
        seen_focus_ids.add(task.id)
        tag = "疏通受阻任务" if task.status == "BLOCKED" else "处理逾期任务"
        next_week_focus.append(
            f"{tag}：「{task.title}」（计划 {task.planned_minutes} 分钟）。"
        )
    for task in in_progress_or_todo:
        if len(next_week_focus) >= 3:
            break
        if task.id in seen_focus_ids:
            continue
        seen_focus_ids.add(task.id)
        due_hint = f"，截止 {task.due_date.isoformat()}" if task.due_date is not None else ""
        next_week_focus.append(
            f"推进关键任务：「{task.title}」（计划 {task.planned_minutes} 分钟{due_hint}）。"
        )
    if golden_windows:
        next_week_focus.append(
            f"将高难度任务优先排入黄金时段（{golden_windows[0]}），并按 {optimism_ratio:.2f}x 乐观系数预留缓冲。"
        )
    if not next_week_focus:
        next_week_focus.append("创建首个核心目标并拆解出 2~3 个可执行小任务，启动个人执行闭环。")

    golden_summary = "、".join(golden_windows) if golden_windows else "暂无足够样本（使用默认昼夜节律先验）"
    confidence_label = {"high": "高", "medium": "中", "low": "低"}.get(confidence, confidence)

    markdown_lines = [
        "# GoalRoute 个人执行周报",
        "",
        f"- 统计周期：`{period_label}`（共 {window_days} 天）",
        f"- 生成时间：`{local_now.strftime('%Y-%m-%d %H:%M %Z')}`",
        "",
        "## 核心指标",
        "",
        "| 指标 | 数值 |",
        "| --- | --- |",
        f"| 总计划时长 | {total_planned_minutes} 分钟 |",
        f"| 本周期实际投入 | {total_actual_minutes} 分钟 |",
        f"| 已完成任务 | {completed_tasks} |",
        f"| 受阻任务 | {blocked_tasks} |",
        f"| 估算乐观系数 | {optimism_ratio:.2f}x |",
        f"| 连续执行天数 | {streak_days} 天 |",
        "",
        "## 认知孪生洞察",
        "",
        f"- 估算乐观系数：`{optimism_ratio:.2f}x`（样本数：{sample_count}，置信度：{confidence_label}）",
        f"- 近 30 日完成率：`{round(completion_rate_30d * 100)}%`",
        f"- 黄金专注时段：{golden_summary}",
        "",
        "## 成长寄语",
        "",
        growth_comment,
        "",
        "## 本周亮点",
        "",
        *[f"- {item}" for item in highlights],
        "",
        "## 风险预警",
        "",
        *[f"- {item}" for item in risks],
        "",
        "## 下周聚焦",
        "",
        *[f"- {item}" for item in next_week_focus],
        "",
    ]
    markdown = "\n".join(markdown_lines)

    return {
        "periodLabel": period_label,
        "generatedAt": current_utc,
        "metrics": metrics,
        "totalFocusMinutes": total_actual_minutes,
        "completedTaskCount": completed_tasks,
        "focusSessionsCount": focus_sessions_count,
        "streakDays": streak_days,
        "goldenWindow": golden_window,
        "optimismRatio": optimism_ratio,
        "growthComment": growth_comment,
        "sankey": sankey,
        "heatmap": heatmap,
        "highlights": highlights,
        "risks": risks,
        "nextWeekFocus": next_week_focus,
        "markdown": markdown,
    }


__all__ = [
    "GITHUB_EVENTS_URL_TEMPLATE",
    "GITHUB_TIMEOUT_SECONDS",
    "GITHUB_USERNAME_PATTERN",
    "authenticate_calendar_ics_token",
    "build_upcoming_schedule",
    "build_weekly_brief",
    "export_user_calendar_ics",
    "pull_github_public_events",
    "validate_github_username",
]
