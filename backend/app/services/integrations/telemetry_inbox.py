"""GRTP-v1 telemetry staging inbox service.

All external activity events (webhooks, MCP pullers, or demo sample generators)
enter ``pending_telemetry_records`` with ``status='PENDING'``. Ingesting into
the inbox NEVER writes ``execution_logs`` and NEVER advances ``goals.revision``.

Only an explicit user confirmation (``action='confirm_log'``) atomically creates
a formal ``ExecutionLog`` (with ``GoalAudit`` and ``goals.revision`` increment)
and transitions the staged record to ``CONFIRMED``.
"""

from __future__ import annotations

import hashlib
import hmac
import json
import os
from dataclasses import dataclass
from datetime import UTC, date, datetime
from typing import Any, Literal
from uuid import uuid4

from sqlalchemy import case, func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.errors import ApiError
from app.models.channels_telemetry import (
    TELEMETRY_SOURCES,
    TELEMETRY_STATUSES,
    PendingTelemetryRecord,
)
from app.models.entities import ExecutionLog, Goal, GoalAudit, Task, User
from app.services.integrations.events import clamp_text

TelemetrySource = Literal["github", "leetcode", "anki", "wakatime", "mcp", "webhook"]
SampleTelemetrySource = Literal["github", "leetcode", "anki", "wakatime", "mcp"]
TelemetryStatus = Literal["PENDING", "CONFIRMED", "DISMISSED"]
ConfirmAction = Literal["confirm_log", "dismiss"]

SIGNATURE_PREFIX = "sha256="
TELEMETRY_SECRET_ENV = "TELEMETRY_WEBHOOK_SECRET"
WEBHOOK_SECRET_ENV = "WEBHOOK_PAYLOAD_SECRET"

MAX_EXTERNAL_EVENT_ID_LENGTH = 255
MAX_TITLE_LENGTH = 300
MAX_SUMMARY_LENGTH = 2000
MAX_OBSERVED_MINUTES = 24 * 60

ACTIVE_TASK_STATUSES: tuple[str, ...] = ("IN_PROGRESS", "TODO", "BLOCKED")

_TASK_STATUS_PRIORITY = case(
    (Task.status == "IN_PROGRESS", 0),
    (Task.status == "TODO", 1),
    (Task.status == "BLOCKED", 2),
    else_=3,
)

_ACTIVE_STATUS_BONUS: dict[str, int] = {
    "IN_PROGRESS": 12,
    "TODO": 8,
    "BLOCKED": 5,
}

_SOURCE_AFFINITY_KEYWORDS: dict[SampleTelemetrySource, tuple[str, ...]] = {
    "github": (
        "代码",
        "脚本",
        "模块",
        "函数",
        "测试",
        "单测",
        "提交",
        "仓库",
        "重构",
        "异步",
        "接口",
        "项目",
        "实现",
        "修复",
        "开发",
        "编码",
        "联调",
        "部署",
        "api",
        "git",
        "github",
        "pr",
        "commit",
        "python",
        "typescript",
        "backend",
        "frontend",
        "fix",
        "feat",
    ),
    "leetcode": (
        "算法",
        "刷题",
        "动态规划",
        "拓扑",
        "排序",
        "缓存",
        "数据结构",
        "递归",
        "搜索",
        "循环",
        "复杂度",
        "链表",
        "贪心",
        "二分",
        "哈希",
        "编程",
        "练习",
        "题",
        "lru",
        "dp",
        "bfs",
        "dfs",
        "leetcode",
        "力扣",
    ),
    "anki": (
        "复习",
        "复盘",
        "记忆",
        "闪卡",
        "卡片",
        "概念",
        "总结",
        "知识",
        "英语",
        "词汇",
        "单词",
        "笔记",
        "理论",
        "基础",
        "变量",
        "巩固",
        "回顾",
        "阅读",
        "论文",
        "文档",
        "anki",
        "sm-2",
        "sm2",
    ),
    "wakatime": (
        "编码",
        "开发",
        "脚本",
        "项目",
        "重构",
        "调试",
        "实现",
        "函数",
        "模块",
        "编程",
        "前端",
        "后端",
        "论文",
        "实验",
        "系统",
        "测试",
        "写",
        "python",
        "typescript",
        "react",
        "fastapi",
        "vscode",
        "ide",
        "code",
    ),
    "mcp": (
        "mcp",
        "agent",
        "智能体",
        "工具",
        "协议",
        "上下文",
        "记忆",
        "调度",
        "求解",
        "模型",
        "集成",
        "自动化",
        "联调",
        "检索",
        "知识库",
        "文档",
        "论文",
        "实验",
        "环境",
        "配置",
        "架构",
        "设计",
        "分析",
        "评估",
        "数据",
        "api",
        "服务",
        "测试",
    ),
}


@dataclass(frozen=True)
class TaskMatchResult:
    """Result of auto-matching a telemetry sample to an owned goal/task."""

    goal: Goal | None
    task: Task | None
    strategy: str
    score: int
    matched_keywords: tuple[str, ...]


@dataclass(frozen=True)
class TelemetryConfirmResult:
    """Outcome of confirming or dismissing a staged telemetry record."""

    record: PendingTelemetryRecord
    goal_public_id: str | None
    task_public_id: str | None
    execution_log_id: str | None
    matched_task_title: str | None = None
    task_actual_minutes: int | None = None
    source_version: str | None = None


@dataclass(frozen=True)
class TelemetryBatchConfirmResult:
    """Outcome of atomically confirming or dismissing one or more staged records."""

    primary: TelemetryConfirmResult
    items: list[TelemetryConfirmResult]
    confirmed_count: int
    processed_count: int


def verify_hmac_signature(raw: bytes, signature: str | None, secret: str) -> bool:
    """Verify an HMAC-SHA256 digest in constant time (fail-closed)."""

    if not secret or not signature:
        return False
    candidate = signature.strip()
    if not candidate:
        return False
    expected_hex = hmac.new(secret.encode("utf-8"), raw, hashlib.sha256).hexdigest()
    if candidate.startswith(SIGNATURE_PREFIX):
        expected = SIGNATURE_PREFIX + expected_hex
        return hmac.compare_digest(expected.encode("utf-8"), candidate.encode("utf-8"))
    return hmac.compare_digest(expected_hex.encode("utf-8"), candidate.encode("utf-8"))


def configured_telemetry_hmac_secret() -> str:
    """Return the configured HMAC secret for telemetry ingest, or empty string."""

    return (
        os.environ.get(TELEMETRY_SECRET_ENV, "").strip()
        or os.environ.get(WEBHOOK_SECRET_ENV, "").strip()
    )


def resolve_owned_goal(session: Session, goal_public_id: str, user_id: int) -> Goal:
    """Load a goal owned by ``user_id``, or raise 404 RESOURCE_NOT_FOUND."""

    goal = session.execute(
        select(Goal).where(Goal.public_id == goal_public_id, Goal.user_id == user_id)
    ).scalar_one_or_none()
    if goal is None:
        raise ApiError(404, "RESOURCE_NOT_FOUND", "The goal does not exist.")
    return goal


def resolve_owned_task(
    session: Session, task_public_id: str, user_id: int
) -> tuple[Task, Goal]:
    """Load a task and its goal owned by ``user_id``, or raise 404 RESOURCE_NOT_FOUND."""

    row = session.execute(
        select(Task, Goal)
        .join(Goal, Goal.id == Task.goal_id)
        .where(Task.public_id == task_public_id, Goal.user_id == user_id)
    ).one_or_none()
    if row is None:
        raise ApiError(404, "RESOURCE_NOT_FOUND", "The task does not exist.")
    return row[0], row[1]


def resolve_goal_and_task(
    session: Session,
    *,
    user_id: int,
    goal_public_id: str | None = None,
    task_public_id: str | None = None,
) -> tuple[Goal | None, Task | None]:
    """Validate optional ``goalId`` / ``taskId`` ownership for ``user_id``."""

    goal: Goal | None = None
    task: Task | None = None
    if goal_public_id is not None:
        goal = resolve_owned_goal(session, goal_public_id, user_id)
    if task_public_id is not None:
        task, task_goal = resolve_owned_task(session, task_public_id, user_id)
        if goal is not None and task.goal_id != goal.id:
            raise ApiError(
                422,
                "INVALID_REQUEST",
                "The task does not belong to the specified goal.",
                details={
                    "violations": [
                        {
                            "path": "taskId",
                            "code": "TASK_GOAL_MISMATCH",
                            "message": "taskId does not belong to the specified goalId.",
                        }
                    ]
                },
            )
        goal = task_goal
    return goal, task


def resolve_record_references(
    session: Session,
    records: list[PendingTelemetryRecord],
    *,
    user_id: int | None = None,
) -> tuple[dict[int, str], dict[int, str], dict[int, str]]:
    """Batch-resolve internal goal/task IDs to public ULIDs and task titles."""

    goal_ids = {rec.goal_id for rec in records if rec.goal_id is not None}
    task_ids = {rec.task_id for rec in records if rec.task_id is not None}
    goal_map: dict[int, str] = {}
    task_map: dict[int, str] = {}
    task_title_map: dict[int, str] = {}
    if goal_ids:
        goal_stmt = select(Goal.id, Goal.public_id).where(Goal.id.in_(goal_ids))
        if user_id is not None:
            goal_stmt = goal_stmt.where(Goal.user_id == user_id)
        goal_rows = session.execute(goal_stmt).all()
        goal_map = {row[0]: row[1] for row in goal_rows}
    if task_ids:
        task_stmt = (
            select(Task.id, Task.public_id, Task.title)
            .join(Goal, Goal.id == Task.goal_id)
            .where(Task.id.in_(task_ids))
        )
        if user_id is not None:
            task_stmt = task_stmt.where(Goal.user_id == user_id)
        task_rows = session.execute(task_stmt).all()
        task_map = {row[0]: row[1] for row in task_rows}
        task_title_map = {row[0]: row[2] for row in task_rows}
    return goal_map, task_map, task_title_map


def resolve_record_public_ids(
    session: Session, records: list[PendingTelemetryRecord]
) -> tuple[dict[int, str], dict[int, str]]:
    """Batch-resolve internal goal/task IDs on telemetry records to public ULIDs."""

    goal_map, task_map, _ = resolve_record_references(session, records)
    return goal_map, task_map


def _score_task_for_source(
    source: SampleTelemetrySource,
    task: Task,
    goal: Goal,
) -> tuple[int, int, int, tuple[str, ...]]:
    """Compute (total_score, keyword_score, status_bonus, matched_keywords)."""

    keywords = _SOURCE_AFFINITY_KEYWORDS[source]
    task_text = f"{task.title} {task.completion_criteria}".casefold()
    goal_text = f"{goal.title} {goal.category or ''} {goal.description or ''}".casefold()

    task_hits = [kw for kw in keywords if kw in task_text]
    goal_hits = [kw for kw in keywords if kw in goal_text]
    matched_unique: list[str] = []
    for kw in (*task_hits, *goal_hits):
        if kw not in matched_unique:
            matched_unique.append(kw)

    keyword_score = len(task_hits) * 15 + len(goal_hits) * 5
    status_bonus = _ACTIVE_STATUS_BONUS.get(task.status, 0)
    total_score = keyword_score + status_bonus
    return total_score, keyword_score, status_bonus, tuple(matched_unique[:8])


def auto_match_goal_and_task_for_source(
    session: Session,
    *,
    user_id: int,
    source: SampleTelemetrySource,
    goal_id: int | None = None,
    task_id: int | None = None,
) -> TaskMatchResult:
    """Strictly user-scoped auto-matcher for telemetry sample staging.

    - If ``task_id`` is explicitly pinned, resolves that owned task & goal.
    - If ``goal_id`` is specified, scores active (``IN_PROGRESS`` / ``TODO`` /
      ``BLOCKED``) tasks under that goal by source keyword affinity, falling back
      to the top active task of that goal.
    - If both are omitted, auto-picks the best active ``(goal, task)`` pair owned
      by ``user_id``, or cleanly returns ``(None, None)`` when no goals exist.
    """

    if task_id is not None:
        pinned = session.execute(
            select(Task, Goal)
            .join(Goal, Goal.id == Task.goal_id)
            .where(Task.id == task_id, Goal.user_id == user_id)
        ).one_or_none()
        if pinned is None:
            raise ApiError(404, "RESOURCE_NOT_FOUND", "The task does not exist.")
        pinned_task, pinned_goal = pinned[0], pinned[1]
        total, _kw, _sb, hits = _score_task_for_source(source, pinned_task, pinned_goal)
        return TaskMatchResult(
            goal=pinned_goal,
            task=pinned_task,
            strategy="pinned",
            score=total,
            matched_keywords=hits,
        )

    scoped_goal: Goal | None = None
    if goal_id is not None:
        scoped_goal = session.execute(
            select(Goal).where(Goal.id == goal_id, Goal.user_id == user_id)
        ).scalar_one_or_none()
        if scoped_goal is None:
            raise ApiError(404, "RESOURCE_NOT_FOUND", "The goal does not exist.")

    stmt = (
        select(Task, Goal)
        .join(Goal, Goal.id == Task.goal_id)
        .where(
            Goal.user_id == user_id,
            Task.status.in_(ACTIVE_TASK_STATUSES),
        )
    )
    if scoped_goal is not None:
        stmt = stmt.where(Task.goal_id == scoped_goal.id)

    candidates = session.execute(stmt).all()
    if candidates:
        best_rank: tuple[int, int, int, bool, date, int] | None = None
        best_result: TaskMatchResult | None = None
        for row in candidates:
            candidate_task, candidate_goal = row[0], row[1]
            total_score, keyword_score, status_bonus, hits = _score_task_for_source(
                source, candidate_task, candidate_goal
            )
            rank = (
                -total_score,
                -keyword_score,
                -status_bonus,
                candidate_task.due_date is None,
                candidate_task.due_date or date.max,
                candidate_task.id,
            )
            if best_rank is None or rank < best_rank:
                best_rank = rank
                best_result = TaskMatchResult(
                    goal=candidate_goal,
                    task=candidate_task,
                    strategy="keyword_affinity" if keyword_score > 0 else "top_active_fallback",
                    score=total_score,
                    matched_keywords=hits,
                )
        if best_result is not None:
            return best_result

    if scoped_goal is not None:
        return TaskMatchResult(
            goal=scoped_goal,
            task=None,
            strategy="goal_only",
            score=0,
            matched_keywords=(),
        )

    fallback_goal = session.execute(
        select(Goal)
        .where(Goal.user_id == user_id)
        .order_by(Goal.updated_at.desc(), Goal.id.desc())
        .limit(1)
    ).scalar_one_or_none()
    if fallback_goal is not None:
        return TaskMatchResult(
            goal=fallback_goal,
            task=None,
            strategy="goal_only",
            score=0,
            matched_keywords=(),
        )

    return TaskMatchResult(
        goal=None,
        task=None,
        strategy="unscoped",
        score=0,
        matched_keywords=(),
    )


def ingest_pending_record(
    session: Session,
    *,
    user_id: int,
    source: str,
    external_event_id: str,
    title: str,
    summary: str = "",
    observed_minutes: int = 0,
    payload: dict[str, Any] | None = None,
    goal_id: int | None = None,
    task_id: int | None = None,
) -> tuple[PendingTelemetryRecord, bool]:
    """Idempotently stage a telemetry event in ``pending_telemetry_records``.

    Deduplicates on ``(user_id, source, external_event_id)`` using a savepoint so
    concurrent deliveries never abort an outer transaction.

    HARD INVARIANT: Never writes ``execution_logs`` or increments ``goals.revision``.
    """

    if source not in TELEMETRY_SOURCES:
        raise ApiError(
            422,
            "INVALID_REQUEST",
            "Unsupported telemetry source.",
            details={
                "violations": [
                    {
                        "path": "source",
                        "code": "UNSUPPORTED_SOURCE",
                        "message": f"source must be one of: {', '.join(TELEMETRY_SOURCES)}.",
                    }
                ]
            },
        )

    normalized_event_id = clamp_text(external_event_id.strip(), MAX_EXTERNAL_EVENT_ID_LENGTH)
    normalized_title = clamp_text(title.strip(), MAX_TITLE_LENGTH)
    normalized_summary = clamp_text(summary.strip(), MAX_SUMMARY_LENGTH)
    if not normalized_event_id or not normalized_title:
        raise ApiError(
            422,
            "INVALID_REQUEST",
            "externalEventId and title must not be blank.",
        )

    clamped_minutes = max(0, min(int(observed_minutes), MAX_OBSERVED_MINUTES))

    existing = session.execute(
        select(PendingTelemetryRecord).where(
            PendingTelemetryRecord.user_id == user_id,
            PendingTelemetryRecord.source == source,
            PendingTelemetryRecord.external_event_id == normalized_event_id,
        )
    ).scalar_one_or_none()
    if existing is not None:
        return existing, False

    record = PendingTelemetryRecord(
        user_id=user_id,
        goal_id=goal_id,
        task_id=task_id,
        source=source,
        external_event_id=normalized_event_id,
        title=normalized_title,
        summary=normalized_summary,
        observed_minutes=clamped_minutes,
        payload=dict(payload) if payload is not None else {},
        status="PENDING",
        created_at=datetime.now(UTC),
    )

    try:
        with session.begin_nested():
            session.add(record)
            session.flush()
    except IntegrityError:
        existing = session.execute(
            select(PendingTelemetryRecord).where(
                PendingTelemetryRecord.user_id == user_id,
                PendingTelemetryRecord.source == source,
                PendingTelemetryRecord.external_event_id == normalized_event_id,
            )
        ).scalar_one_or_none()
        if existing is not None:
            return existing, False
        raise

    return record, True


def _format_match_suffix(
    goal_title: str | None,
    task_title: str | None,
    *,
    strategy: str = "keyword_affinity",
) -> str:
    clean_goal = clamp_text((goal_title or "").strip(), 60)
    clean_task = clamp_text((task_title or "").strip(), 80)
    task_verb = "关联任务" if strategy == "pinned" else "自动匹配任务"
    if clean_task and clean_goal:
        return f" · {task_verb}「{clean_task}」（目标「{clean_goal}」）"
    if clean_task:
        return f" · {task_verb}「{clean_task}」"
    if clean_goal:
        return f" · 关联目标「{clean_goal}」"
    return ""


def simulate_sample(
    session: Session,
    *,
    user_id: int,
    source: SampleTelemetrySource,
    goal_id: int | None = None,
    task_id: int | None = None,
    goal_title: str | None = None,
    task_title: str | None = None,
    auto_match: bool = True,
) -> PendingTelemetryRecord:
    """Generate a high-fidelity Chinese staged telemetry event for demos & tests.

    Supports all 5 sources (``github``, ``leetcode``, ``anki``, ``wakatime``,
    ``mcp``) and automatically matches an owned active task when ``task_id`` is
    omitted. HARD INVARIANT: NEVER writes ``execution_logs`` or advances
    ``goals.revision``.
    """

    now = datetime.now(UTC)
    token = uuid4().hex[:10]

    matched_goal_id = goal_id
    matched_task_id = task_id
    resolved_goal_title = goal_title
    resolved_task_title = task_title
    match_strategy = "pinned" if task_id is not None else "unscoped"
    match_score = 0
    matched_keywords: list[str] = []

    if auto_match:
        match = auto_match_goal_and_task_for_source(
            session,
            user_id=user_id,
            source=source,
            goal_id=goal_id,
            task_id=task_id,
        )
        matched_goal_id = match.goal.id if match.goal is not None else None
        matched_task_id = match.task.id if match.task is not None else None
        resolved_goal_title = (
            match.goal.title if match.goal is not None else resolved_goal_title
        )
        resolved_task_title = (
            match.task.title if match.task is not None else resolved_task_title
        )
        match_strategy = match.strategy
        match_score = match.score
        matched_keywords = list(match.matched_keywords)

    variant_count = int(
        session.execute(
            select(func.count(PendingTelemetryRecord.id)).where(
                PendingTelemetryRecord.user_id == user_id,
                PendingTelemetryRecord.source == source,
            )
        ).scalar_one()
    )
    variant = variant_count % 2

    context_label = clamp_text((resolved_goal_title or "GoalRoute 实战项目").strip(), 60)
    match_suffix = _format_match_suffix(
        resolved_goal_title, resolved_task_title, strategy=match_strategy
    )
    common_payload: dict[str, Any] = {
        "simulated": True,
        "protocol": "GRTP-v1",
        "matchedGoalTitle": resolved_goal_title,
        "matchedTaskTitle": resolved_task_title,
        "matchStrategy": match_strategy,
        "matchScore": match_score,
        "matchedKeywords": matched_keywords,
        "observedAt": now.isoformat(),
    }

    if source == "github":
        external_event_id = f"gh_sim_{token}"
        if variant == 0:
            title = "GitHub 提交 · feat: 补齐异步调度单测与边界校验"
            summary = (
                f"分支 feat/milestone-sync 提交 {token[:7]}（3 个文件变更，+142 / -18 行，CI 全绿）"
                f"{match_suffix}"
            )
            observed_minutes = 45
            payload: dict[str, Any] = {
                **common_payload,
                "eventType": "push",
                "repository": "goalroute/workspace",
                "branch": "feat/milestone-sync",
                "pullRequestNumber": 48,
                "commitSha": f"{token}a9c4e1",
                "commitMessage": "feat: 补齐异步调度单测与边界校验",
                "filesChanged": 3,
                "additions": 142,
                "deletions": 18,
                "ciStatus": "passed",
            }
        else:
            title = "GitHub PR 合并 · #52 优化约束松弛与回滚一致性校验"
            summary = (
                f"PR #52 合并至 main 分支（5 个文件变更，+218 / -34 行，代码评审通过）"
                f"{match_suffix}"
            )
            observed_minutes = 55
            payload = {
                **common_payload,
                "eventType": "pull_request_merged",
                "repository": "goalroute/workspace",
                "branch": "feat/pareto-relaxation",
                "pullRequestNumber": 52,
                "commitSha": f"{token}b3d8f2",
                "commitMessage": "feat: 优化约束松弛与回滚一致性校验",
                "filesChanged": 5,
                "additions": 218,
                "deletions": 34,
                "ciStatus": "passed",
            }
    elif source == "leetcode":
        external_event_id = f"lc_sim_{token}"
        if variant == 0:
            title = "LeetCode AC · #146 LRU 缓存机制（中等）"
            summary = (
                "Python3 一次通过 · 执行用时 108ms（超越 91.4% 提交），内存 76.2MB · 约 35 分钟"
                f"{match_suffix}"
            )
            observed_minutes = 35
            payload = {
                **common_payload,
                "problemId": "146",
                "problemTitle": "LRU 缓存机制",
                "titleSlug": "lru-cache",
                "difficulty": "Medium",
                "language": "python3",
                "statusDisplay": "Accepted",
                "runtimeMs": 108,
                "runtimePercentile": 91.4,
                "memoryMb": 76.2,
                "submissionAttempts": 1,
            }
        else:
            title = "LeetCode AC · #207 课程表·拓扑排序（中等）"
            summary = (
                "Python3 Kahn BFS 一次通过 · 执行用时 32ms（超越 94.8% 提交），内存 18.4MB · 约 30 分钟"
                f"{match_suffix}"
            )
            observed_minutes = 30
            payload = {
                **common_payload,
                "problemId": "207",
                "problemTitle": "课程表",
                "titleSlug": "course-schedule",
                "difficulty": "Medium",
                "language": "python3",
                "statusDisplay": "Accepted",
                "runtimeMs": 32,
                "runtimePercentile": 94.8,
                "memoryMb": 18.4,
                "submissionAttempts": 1,
            }
    elif source == "anki":
        external_event_id = f"anki_sim_{token}"
        if variant == 0:
            deck_name = f"{context_label}核心知识卡组"
            title = f"Anki 记忆复习 · {deck_name}（42 张）"
            summary = (
                "今日完成 42 张卡片复习，记忆保持率 89.5%，平均回忆 3.8 秒，连续打卡 7 天 · 约 25 分钟"
                f"{match_suffix}"
            )
            observed_minutes = 25
            payload = {
                **common_payload,
                "deckName": deck_name,
                "reviewedCards": 42,
                "matureCards": 28,
                "againCards": 4,
                "retentionRate": 0.895,
                "avgAnswerSeconds": 3.8,
                "streakDays": 7,
            }
        else:
            deck_name = "分布式事务与排期算法卡组"
            title = f"Anki 记忆复习 · {deck_name}（28 张）"
            summary = (
                "今日完成 28 张卡片复习，记忆保持率 92.9%，平均回忆 4.1 秒，连续打卡 8 天 · 约 20 分钟"
                f"{match_suffix}"
            )
            observed_minutes = 20
            payload = {
                **common_payload,
                "deckName": deck_name,
                "reviewedCards": 28,
                "matureCards": 21,
                "againCards": 2,
                "retentionRate": 0.929,
                "avgAnswerSeconds": 4.1,
                "streakDays": 8,
            }
    elif source == "wakatime":
        external_event_id = f"wk_sim_{token}"
        if variant == 0:
            title = f"WakaTime 深度编码 · {context_label}"
            summary = (
                "VS Code 连续专注编码 50 分钟 · Python 68% / TypeScript 32%（专注占比 92%）"
                f"{match_suffix}"
            )
            observed_minutes = 50
            payload = {
                **common_payload,
                "editor": "VS Code",
                "projectName": context_label,
                "primaryLanguage": "Python",
                "languageBreakdown": [
                    {"language": "Python", "percent": 68, "minutes": 34},
                    {"language": "TypeScript", "percent": 32, "minutes": 16},
                ],
                "activeMinutes": 50,
                "focusRatio": 0.92,
            }
        else:
            title = "WakaTime 深度编码 · goalroute-backend 核心模块"
            summary = (
                "Cursor IDE 连续专注编码 42 分钟 · Python 81% / SQL 19%（专注占比 89%）"
                f"{match_suffix}"
            )
            observed_minutes = 42
            payload = {
                **common_payload,
                "editor": "Cursor",
                "projectName": "goalroute-backend",
                "primaryLanguage": "Python",
                "languageBreakdown": [
                    {"language": "Python", "percent": 81, "minutes": 34},
                    {"language": "SQL", "percent": 19, "minutes": 8},
                ],
                "activeMinutes": 42,
                "focusRatio": 0.89,
            }
    elif source == "mcp":
        external_event_id = f"mcp_sim_{token}"
        if variant == 0:
            title = "MCP 工具实证 · 自动化测试与消融实验核验通过"
            summary = (
                "MCP Server「goalroute-dev-mcp」调用工具 pytest.runSuite 核验资源 "
                "mcp://workspace/reports/eval-summary.json（24/24 用例全绿，覆盖率 91.2%）· 约 40 分钟"
                f"{match_suffix}"
            )
            observed_minutes = 40
            payload = {
                **common_payload,
                "mcpServer": "goalroute-dev-mcp",
                "mcpProtocolVersion": "2025-03-26",
                "toolName": "pytest.runSuite",
                "resourceUri": "mcp://workspace/reports/eval-summary.json",
                "evidenceSummary": "24 passed, 0 failed, coverage 91.2%",
                "evidenceDigest": f"sha256:{token}e7b2c4",
                "durationSeconds": 2400,
            }
        else:
            title = "MCP 资源同步 · 本地知识库与论文实验章节修订完成"
            summary = (
                "MCP Server「obsidian-vault-mcp」调用工具 vault.diffSummary 读取资源 "
                "mcp://vault/goalroute/chapter4-eval.md（净增 1,280 字与 2 张对比实验表）· 约 35 分钟"
                f"{match_suffix}"
            )
            observed_minutes = 35
            payload = {
                **common_payload,
                "mcpServer": "obsidian-vault-mcp",
                "mcpProtocolVersion": "2025-03-26",
                "toolName": "vault.diffSummary",
                "resourceUri": "mcp://vault/goalroute/chapter4-eval.md",
                "evidenceSummary": "+1280 chars, 2 ablation tables verified",
                "evidenceDigest": f"sha256:{token}f9a1d6",
                "durationSeconds": 2100,
            }
    else:
        raise ApiError(
            422,
            "INVALID_REQUEST",
            "Unsupported sample telemetry source.",
        )

    record, _ = ingest_pending_record(
        session,
        user_id=user_id,
        source=source,
        external_event_id=external_event_id,
        title=title,
        summary=summary,
        observed_minutes=observed_minutes,
        payload=payload,
        goal_id=matched_goal_id,
        task_id=matched_task_id,
    )
    return record


def list_pending_records(
    session: Session,
    *,
    user_id: int,
    status: str | None = "PENDING",
    limit: int = 100,
) -> list[PendingTelemetryRecord]:
    """List staged telemetry records strictly scoped to ``user_id``."""

    statement = select(PendingTelemetryRecord).where(
        PendingTelemetryRecord.user_id == user_id
    )
    if status is not None and status != "ALL":
        if status not in TELEMETRY_STATUSES:
            raise ApiError(
                422,
                "INVALID_REQUEST",
                "Invalid telemetry status filter.",
            )
        statement = statement.where(PendingTelemetryRecord.status == status)
    statement = statement.order_by(
        PendingTelemetryRecord.created_at.desc(),
        PendingTelemetryRecord.id.desc(),
    ).limit(limit)
    return list(session.execute(statement).scalars().all())


def _confirm_idempotency_key(record_public_id: str) -> str:
    return f"telemetry:{record_public_id}"


def _confirm_fingerprint(
    record_public_id: str,
    task_public_id: str,
    actual_minutes: int,
    content: str,
) -> str:
    body = {
        "recordId": record_public_id,
        "taskId": task_public_id,
        "actualMinutes": actual_minutes,
        "content": content,
    }
    encoded = json.dumps(body, sort_keys=True, separators=(",", ":"), ensure_ascii=False)
    return hashlib.sha256(encoded.encode("utf-8")).hexdigest()


def _lock_owned_goal(session: Session, goal_id: int, user_id: int) -> Goal:
    goal = session.execute(
        select(Goal)
        .where(Goal.id == goal_id, Goal.user_id == user_id)
        .with_for_update()
        .execution_options(populate_existing=True)
    ).scalar_one_or_none()
    if goal is None:
        raise ApiError(404, "RESOURCE_NOT_FOUND", "The goal does not exist.")
    return goal


def _resolve_confirm_target_task(
    session: Session,
    *,
    user_id: int,
    record: PendingTelemetryRecord,
    task_public_id: str | None,
) -> tuple[Task, Goal]:
    """Resolve the target task for ``confirm_log`` with strict ownership checks."""

    if task_public_id is not None:
        return resolve_owned_task(session, task_public_id, user_id)

    if record.task_id is not None:
        row = session.execute(
            select(Task, Goal)
            .join(Goal, Goal.id == Task.goal_id)
            .where(Task.id == record.task_id, Goal.user_id == user_id)
        ).one_or_none()
        if row is not None:
            return row[0], row[1]

    if record.goal_id is not None:
        goal = session.execute(
            select(Goal).where(Goal.id == record.goal_id, Goal.user_id == user_id)
        ).scalar_one_or_none()
        if goal is not None:
            candidate = session.execute(
                select(Task)
                .where(Task.goal_id == goal.id)
                .order_by(
                    _TASK_STATUS_PRIORITY,
                    Task.due_date.asc().nulls_last(),
                    Task.id.asc(),
                )
                .limit(1)
            ).scalar_one_or_none()
            if candidate is not None:
                return candidate, goal

    raise ApiError(
        422,
        "TELEMETRY_TASK_REQUIRED",
        "A valid taskId is required to confirm this telemetry record as an execution log.",
        details={
            "violations": [
                {
                    "path": "taskId",
                    "code": "TASK_REQUIRED",
                    "message": "Provide a valid taskId owned by the current user.",
                }
            ]
        },
    )


def _format_log_content(record: PendingTelemetryRecord) -> str:
    if record.summary and record.summary != record.title:
        combined = f"{record.title} — {record.summary}"
    else:
        combined = record.title
    return clamp_text(combined.strip() or record.source, MAX_SUMMARY_LENGTH)


def _task_actual_minutes(session: Session, *, user_id: int, task_id: int) -> int:
    """Compute authoritative cumulative actual minutes logged for a task."""

    return int(
        session.execute(
            select(func.coalesce(func.sum(ExecutionLog.actual_minutes), 0)).where(
                ExecutionLog.task_id == task_id,
                ExecutionLog.user_id == user_id,
            )
        ).scalar_one()
    )


def _goal_source_version(session: Session, *, user_id: int, goal_id: int) -> str | None:
    revision = session.execute(
        select(Goal.revision).where(Goal.id == goal_id, Goal.user_id == user_id)
    ).scalar_one_or_none()
    return f"sv-{revision}" if revision is not None else None


def confirm_pending_record(
    session: Session,
    *,
    user: User,
    record_public_id: str,
    action: ConfirmAction,
    task_public_id: str | None = None,
    minutes: int | None = None,
) -> TelemetryConfirmResult:
    """Confirm a staged telemetry record into an ``ExecutionLog`` or dismiss it.

    - Cross-user ``recordId`` or ``taskId`` always raises ``404 RESOURCE_NOT_FOUND``.
    - Re-sending the same terminal action is idempotent (no duplicate log write).
    - Sending the opposite action on an already-resolved record raises ``409``.
    - On ``confirm_log``, atomically writes ``ExecutionLog`` + ``GoalAudit``, bumps
      ``goals.revision``, and computes the linked task's cumulative ``task_actual_minutes``.
    """

    record = session.execute(
        select(PendingTelemetryRecord)
        .where(
            PendingTelemetryRecord.public_id == record_public_id,
            PendingTelemetryRecord.user_id == user.id,
        )
        .with_for_update()
    ).scalar_one_or_none()
    if record is None:
        raise ApiError(404, "RESOURCE_NOT_FOUND", "The telemetry record does not exist.")

    # Validate explicit taskId ownership even on already-resolved records so cross-user
    # probes never leak state via 409 instead of 404.
    if task_public_id is not None:
        resolve_owned_task(session, task_public_id, user.id)

    if record.status == "CONFIRMED":
        if action != "confirm_log":
            raise ApiError(
                409,
                "TELEMETRY_ALREADY_RESOLVED",
                "This telemetry record has already been confirmed.",
            )
        existing_log = session.execute(
            select(ExecutionLog).where(
                ExecutionLog.user_id == user.id,
                ExecutionLog.idempotency_key == _confirm_idempotency_key(record.public_id),
            )
        ).scalar_one_or_none()
        goal_map, task_map, title_map = resolve_record_references(
            session, [record], user_id=user.id
        )
        task_actual = (
            _task_actual_minutes(session, user_id=user.id, task_id=record.task_id)
            if record.task_id is not None
            else None
        )
        source_version = (
            _goal_source_version(session, user_id=user.id, goal_id=record.goal_id)
            if record.goal_id is not None
            else None
        )
        return TelemetryConfirmResult(
            record=record,
            goal_public_id=goal_map.get(record.goal_id) if record.goal_id is not None else None,
            task_public_id=task_map.get(record.task_id) if record.task_id is not None else None,
            execution_log_id=existing_log.public_id if existing_log is not None else None,
            matched_task_title=(
                title_map.get(record.task_id) if record.task_id is not None else None
            ),
            task_actual_minutes=task_actual,
            source_version=source_version,
        )

    if record.status == "DISMISSED":
        if action != "dismiss":
            raise ApiError(
                409,
                "TELEMETRY_ALREADY_RESOLVED",
                "This telemetry record has already been dismissed.",
            )
        goal_map, task_map, title_map = resolve_record_references(
            session, [record], user_id=user.id
        )
        return TelemetryConfirmResult(
            record=record,
            goal_public_id=goal_map.get(record.goal_id) if record.goal_id is not None else None,
            task_public_id=task_map.get(record.task_id) if record.task_id is not None else None,
            execution_log_id=None,
            matched_task_title=(
                title_map.get(record.task_id) if record.task_id is not None else None
            ),
            task_actual_minutes=None,
            source_version=None,
        )

    now = datetime.now(UTC)

    if action == "dismiss":
        record.status = "DISMISSED"
        record.resolved_at = now
        session.flush()
        goal_map, task_map, title_map = resolve_record_references(
            session, [record], user_id=user.id
        )
        return TelemetryConfirmResult(
            record=record,
            goal_public_id=goal_map.get(record.goal_id) if record.goal_id is not None else None,
            task_public_id=task_map.get(record.task_id) if record.task_id is not None else None,
            execution_log_id=None,
            matched_task_title=(
                title_map.get(record.task_id) if record.task_id is not None else None
            ),
            task_actual_minutes=None,
            source_version=None,
        )

    task, _task_goal = _resolve_confirm_target_task(
        session,
        user_id=user.id,
        record=record,
        task_public_id=task_public_id,
    )
    goal = _lock_owned_goal(session, task.goal_id, user.id)
    actual_minutes = (
        max(0, min(int(minutes), MAX_OBSERVED_MINUTES))
        if minutes is not None
        else max(0, int(record.observed_minutes))
    )
    content = _format_log_content(record)
    idempotency_key = _confirm_idempotency_key(record.public_id)
    fingerprint = _confirm_fingerprint(
        record.public_id, task.public_id, actual_minutes, content
    )

    existing_log = session.execute(
        select(ExecutionLog).where(
            ExecutionLog.user_id == user.id,
            ExecutionLog.task_id == task.id,
            ExecutionLog.idempotency_key == idempotency_key,
        )
    ).scalar_one_or_none()

    if existing_log is None:
        revision_before = goal.revision
        log = ExecutionLog(
            user_id=user.id,
            goal_id=goal.id,
            task_id=task.id,
            actual_minutes=actual_minutes,
            content=content,
            blocked_reason=None,
            recorded_at=now,
            idempotency_key=idempotency_key,
            request_fingerprint=fingerprint,
            source_version=revision_before + 1,
        )
        session.add(log)
        session.flush()
        task_actual_minutes = _task_actual_minutes(
            session, user_id=user.id, task_id=task.id
        )
        goal.revision = revision_before + 1
        session.add(
            GoalAudit(
                user_id=user.id,
                goal_id=goal.id,
                entity_type="EXECUTION_LOG",
                entity_public_id=log.public_id,
                operation="LOG",
                before_snapshot=None,
                after_snapshot={
                    "actualMinutes": actual_minutes,
                    "taskActualMinutes": task_actual_minutes,
                    "content": content,
                    "blockedReason": None,
                    "recordedAt": now.isoformat(),
                    "telemetryRecordId": record.public_id,
                    "telemetrySource": record.source,
                    "externalEventId": record.external_event_id,
                },
                reason=f"telemetry:{record.source}:{record.public_id}",
                source_version_before=revision_before,
                source_version_after=goal.revision,
                actor="USER",
            )
        )
    else:
        log = existing_log
        task_actual_minutes = _task_actual_minutes(
            session, user_id=user.id, task_id=task.id
        )

    record.goal_id = goal.id
    record.task_id = task.id
    record.observed_minutes = actual_minutes
    record.status = "CONFIRMED"
    record.resolved_at = now
    session.flush()

    return TelemetryConfirmResult(
        record=record,
        goal_public_id=goal.public_id,
        task_public_id=task.public_id,
        execution_log_id=log.public_id,
        matched_task_title=task.title,
        task_actual_minutes=task_actual_minutes,
        source_version=f"sv-{goal.revision}",
    )


def confirm_pending_records_batch(
    session: Session,
    *,
    user: User,
    primary_record_public_id: str,
    record_public_ids: list[str] | None = None,
    action: ConfirmAction,
    task_public_id: str | None = None,
    minutes: int | None = None,
) -> TelemetryBatchConfirmResult:
    """Atomically confirm or dismiss one or more staged telemetry records.

    All records are locked and processed within the caller's single DB
    transaction. Any missing/foreign ``recordId`` or ``taskId`` immediately
    raises ``404 RESOURCE_NOT_FOUND``, causing the entire batch to roll back.
    """

    ordered_ids: list[str] = [primary_record_public_id]
    if record_public_ids:
        for rid in record_public_ids:
            cleaned = rid.strip()
            if cleaned and cleaned not in ordered_ids:
                ordered_ids.append(cleaned)

    if len(ordered_ids) == 1:
        single = confirm_pending_record(
            session,
            user=user,
            record_public_id=primary_record_public_id,
            action=action,
            task_public_id=task_public_id,
            minutes=minutes,
        )
        return TelemetryBatchConfirmResult(
            primary=single,
            items=[single],
            confirmed_count=1 if single.record.status == "CONFIRMED" else 0,
            processed_count=1,
        )

    if task_public_id is not None:
        resolve_owned_task(session, task_public_id, user.id)

    # Lock all requested records in deterministic primary-key order to prevent
    # deadlocks and fail fast with 404 if any record is missing or cross-user.
    locked_records = list(
        session.execute(
            select(PendingTelemetryRecord)
            .where(
                PendingTelemetryRecord.public_id.in_(ordered_ids),
                PendingTelemetryRecord.user_id == user.id,
            )
            .order_by(PendingTelemetryRecord.id.asc())
            .with_for_update()
        ).scalars().all()
    )
    if len(locked_records) != len(ordered_ids):
        raise ApiError(404, "RESOURCE_NOT_FOUND", "The telemetry record does not exist.")

    # Pre-lock distinct candidate goals in ascending PK order when confirming.
    if action == "confirm_log":
        goal_ids_to_lock: set[int] = {
            rec.goal_id for rec in locked_records if rec.goal_id is not None
        }
        task_ids_without_goal = [
            rec.task_id
            for rec in locked_records
            if rec.goal_id is None and rec.task_id is not None
        ]
        if task_ids_without_goal:
            rows = session.execute(
                select(Task.goal_id)
                .join(Goal, Goal.id == Task.goal_id)
                .where(Task.id.in_(task_ids_without_goal), Goal.user_id == user.id)
            ).scalars().all()
            goal_ids_to_lock.update(rows)
        if task_public_id is not None:
            _pinned_task, pinned_goal = resolve_owned_task(session, task_public_id, user.id)
            goal_ids_to_lock.add(pinned_goal.id)
        if goal_ids_to_lock:
            session.execute(
                select(Goal.id)
                .where(Goal.id.in_(sorted(goal_ids_to_lock)), Goal.user_id == user.id)
                .order_by(Goal.id.asc())
                .with_for_update()
            ).all()

    results: list[TelemetryConfirmResult] = []
    for rid in ordered_ids:
        results.append(
            confirm_pending_record(
                session,
                user=user,
                record_public_id=rid,
                action=action,
                task_public_id=task_public_id,
                minutes=minutes,
            )
        )

    primary = results[0]
    if action == "confirm_log":
        refreshed_task_actual = (
            _task_actual_minutes(
                session, user_id=user.id, task_id=primary.record.task_id
            )
            if primary.record.task_id is not None
            else primary.task_actual_minutes
        )
        refreshed_source_version = (
            _goal_source_version(
                session, user_id=user.id, goal_id=primary.record.goal_id
            )
            if primary.record.goal_id is not None
            else primary.source_version
        )
        primary = TelemetryConfirmResult(
            record=primary.record,
            goal_public_id=primary.goal_public_id,
            task_public_id=primary.task_public_id,
            execution_log_id=primary.execution_log_id,
            matched_task_title=primary.matched_task_title,
            task_actual_minutes=refreshed_task_actual,
            source_version=refreshed_source_version,
        )

    confirmed_count = sum(1 for item in results if item.record.status == "CONFIRMED")
    return TelemetryBatchConfirmResult(
        primary=primary,
        items=results,
        confirmed_count=confirmed_count,
        processed_count=len(results),
    )


__all__ = [
    "ACTIVE_TASK_STATUSES",
    "ConfirmAction",
    "MAX_EXTERNAL_EVENT_ID_LENGTH",
    "MAX_OBSERVED_MINUTES",
    "MAX_SUMMARY_LENGTH",
    "MAX_TITLE_LENGTH",
    "SIGNATURE_PREFIX",
    "SampleTelemetrySource",
    "TELEMETRY_SECRET_ENV",
    "TaskMatchResult",
    "TelemetryBatchConfirmResult",
    "TelemetryConfirmResult",
    "TelemetrySource",
    "TelemetryStatus",
    "WEBHOOK_SECRET_ENV",
    "auto_match_goal_and_task_for_source",
    "configured_telemetry_hmac_secret",
    "confirm_pending_record",
    "confirm_pending_records_batch",
    "ingest_pending_record",
    "list_pending_records",
    "resolve_goal_and_task",
    "resolve_owned_goal",
    "resolve_owned_task",
    "resolve_record_public_ids",
    "resolve_record_references",
    "simulate_sample",
    "verify_hmac_signature",
]
