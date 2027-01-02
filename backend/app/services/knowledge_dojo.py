"""B6 NotebookLM Knowledge Dojo service (Contract §8.1).

Synthesizes structured study bundles (concept graph, dual-host Chinese podcast
script, Feynman comprehension quiz, study brief), source-grounded zero-hallucination
Q&A with citations, and idempotent SM-2 flashcard persistence strictly from the
authenticated user's real PostgreSQL goal/stage/task/execution_log records plus
optional user-pasted study material.

Hard invariants:
- Zero new database tables (reuses existing ``goals``, ``stages``, ``tasks``,
  ``execution_logs``, and ``review_cards``).
- Cross-user goal/task access always raises ``404 RESOURCE_NOT_FOUND``.
- Zero developer/debug jargon in any user-facing Chinese text.
- Idempotent SM-2 persistence deduplicates on ``(user_id, goal_id, front)``.
"""

from __future__ import annotations

import re
from collections import defaultdict
from dataclasses import dataclass
from datetime import UTC, date, datetime
from typing import Literal
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from pydantic import BaseModel, ConfigDict, Field, field_validator
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.errors import ApiError
from app.core.timezone import USER_TIMEZONE
from app.models.channels_telemetry import ReviewCard
from app.models.entities import ExecutionLog, Goal, Stage, Task, User
from app.services.memory import sm2

GOAL_NOT_FOUND = "The goal does not exist."
TASK_NOT_FOUND = "The task does not exist."

HOST_A_ID: Literal["host_a"] = "host_a"
HOST_B_ID: Literal["host_b"] = "host_b"
HOST_A_NAME = "林深（主讲）"
HOST_B_NAME = "苏澄（追问）"

DojoStyleMode = Literal["podcast_duo", "feynman_coach"]
PodcastSpeakerKey = Literal["host_a", "host_b"]
DojoCitationType = Literal["task", "log", "source"]


# ---------------------------------------------------------------------------
# Strict camelCase Request / Response Schemas (Contract §8.1 + F8 types.ts)
# ---------------------------------------------------------------------------


class DojoSynthesizeRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    sourceText: str = Field(default="", max_length=30000)
    focusTaskId: str | None = Field(default=None, max_length=64)
    style: DojoStyleMode = "podcast_duo"

    @field_validator("sourceText", mode="before")
    @classmethod
    def _coerce_source_text(cls, value: object) -> str:
        if value is None:
            return ""
        return str(value)

    @field_validator("focusTaskId", mode="before")
    @classmethod
    def _normalize_focus_task_id(cls, value: object) -> str | None:
        if value is None:
            return None
        cleaned = str(value).strip()
        return cleaned if cleaned else None


class DojoConcept(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: str
    label: str
    stageTitle: str
    mastery: float
    summary: str
    sourceRef: str
    relatedIds: list[str]


class DojoEdge(BaseModel):
    model_config = ConfigDict(extra="forbid")

    source: str
    target: str
    label: str


class PodcastTurn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    index: int
    speaker: PodcastSpeakerKey
    speakerName: str
    text: str
    durationSec: int
    conceptId: str


class FeynmanQuizItem(BaseModel):
    model_config = ConfigDict(extra="forbid")

    quizId: str
    question: str
    options: list[str]
    answerIndex: int
    explanation: str
    front: str
    back: str


class DojoSynthesizeResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    goalId: str
    goalTitle: str
    generatedAt: str
    concepts: list[DojoConcept]
    edges: list[DojoEdge]
    podcastScript: list[PodcastTurn]
    quizItems: list[FeynmanQuizItem]
    studyBrief: str


class DojoAskRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    question: str = Field(min_length=1, max_length=2000)
    sourceText: str = Field(default="", max_length=30000)

    @field_validator("sourceText", mode="before")
    @classmethod
    def _coerce_source_text(cls, value: object) -> str:
        if value is None:
            return ""
        return str(value)


class DojoCitation(BaseModel):
    model_config = ConfigDict(extra="forbid")

    label: str
    excerpt: str
    type: DojoCitationType


class DojoFlashcardDraft(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    front: str = Field(min_length=1, max_length=2000)
    back: str = Field(min_length=1, max_length=4000)


class DojoAskResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    answer: str
    citations: list[DojoCitation]
    suggestedFlashcard: DojoFlashcardDraft


class DojoSaveSm2Request(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    goalId: str = Field(min_length=1, max_length=64)
    taskId: str | None = Field(default=None, max_length=64)
    cards: list[DojoFlashcardDraft] = Field(min_length=1, max_length=50)

    @field_validator("taskId", mode="before")
    @classmethod
    def _normalize_task_id(cls, value: object) -> str | None:
        if value is None:
            return None
        cleaned = str(value).strip()
        return cleaned if cleaned else None


class DojoSaveSm2Response(BaseModel):
    model_config = ConfigDict(extra="forbid")

    savedCount: int
    cardIds: list[str]


# ---------------------------------------------------------------------------
# Internal helpers & data holders
# ---------------------------------------------------------------------------


@dataclass(frozen=True)
class _ConceptSeed:
    label: str
    stage_title: str
    mastery: float
    summary: str
    source_ref: str
    kind: Literal["task", "log", "source", "goal"]
    task_public_id: str | None = None
    parent_task_public_id: str | None = None
    stage_order: int = 99
    detail_hint: str = ""


@dataclass(frozen=True)
class _EvidenceChunk:
    label: str
    text: str
    excerpt: str
    citation_type: DojoCitationType
    priority_boost: float = 1.0


_TOKEN_SPLIT_RE = re.compile(r"[^\w\u4e00-\u9fff]+", re.UNICODE)
_HEADING_PREFIX_RE = re.compile(r"^(?:#+\s*|[-*•]\s*|\d+[.、)）]\s*)")
_CJK_RUN_RE = re.compile(r"[\u4e00-\u9fff]{2,}")

_STOP_TOKENS = frozenset(
    {
        "什么",
        "怎么",
        "为什么",
        "如何",
        "是否",
        "可以",
        "应该",
        "需要",
        "我们",
        "这个",
        "那个",
        "当前",
        "目标",
        "任务",
        "一下",
        "进行",
        "相关",
        "the",
        "and",
        "for",
        "with",
        "that",
        "this",
        "from",
        "what",
        "how",
    }
)


def _clip(text: str, limit: int) -> str:
    cleaned = " ".join(text.split()).strip()
    if len(cleaned) <= limit:
        return cleaned
    return cleaned[: max(1, limit - 1)].rstrip() + "…"


def _clean_line(raw: str) -> str:
    return _HEADING_PREFIX_RE.sub("", raw.strip()).strip()


def _estimate_duration_sec(text: str) -> int:
    return max(8, min(28, round(len(text) / 4.3)))


def _user_today(user: User) -> date:
    if user.timezone:
        try:
            return datetime.now(UTC).astimezone(ZoneInfo(user.timezone)).date()
        except (ZoneInfoNotFoundError, ValueError):
            pass
    return datetime.now(UTC).astimezone(USER_TIMEZONE).date()


def _load_owned_goal(session: Session, goal_public_id: str, user_id: int) -> Goal:
    goal = session.execute(
        select(Goal).where(Goal.public_id == goal_public_id, Goal.user_id == user_id)
    ).scalar_one_or_none()
    if goal is None:
        raise ApiError(404, "RESOURCE_NOT_FOUND", GOAL_NOT_FOUND)
    return goal


def _load_owned_task(session: Session, task_public_id: str, user_id: int) -> tuple[Task, Goal]:
    row = session.execute(
        select(Task, Goal)
        .join(Goal, Goal.id == Task.goal_id)
        .where(Task.public_id == task_public_id, Goal.user_id == user_id)
    ).one_or_none()
    if row is None:
        raise ApiError(404, "RESOURCE_NOT_FOUND", TASK_NOT_FOUND)
    return row[0], row[1]


def _tokenize(text: str) -> set[str]:
    lowered = text.lower()
    raw_parts = [part for part in _TOKEN_SPLIT_RE.split(lowered) if part]
    tokens: set[str] = set()
    for part in raw_parts:
        if len(part) >= 2 and part not in _STOP_TOKENS:
            tokens.add(part)
        for run in _CJK_RUN_RE.findall(part):
            if len(run) >= 2:
                for i in range(len(run) - 1):
                    bg = run[i : i + 2]
                    if bg not in _STOP_TOKENS:
                        tokens.add(bg)
                if len(run) >= 3:
                    for i in range(len(run) - 2):
                        tokens.add(run[i : i + 3])
    return tokens


def _extract_source_paragraphs(source_text: str) -> list[tuple[str, str]]:
    """Split user-pasted study material into (heading_or_label, body) pairs."""
    if not source_text.strip():
        return []

    blocks: list[tuple[str, str]] = []
    current_heading = ""
    raw_lines = [line.strip() for line in source_text.splitlines() if line.strip()]

    for line in raw_lines:
        if line.startswith("#"):
            current_heading = _clean_line(line)
            continue
        cleaned = _clean_line(line)
        if len(cleaned) < 6:
            continue
        if "：" in cleaned and len(cleaned.split("：", 1)[0]) <= 20:
            head, body = cleaned.split("：", 1)
            label = head.strip()
            body_text = cleaned if len(body.strip()) < 10 else body.strip()
        elif ":" in cleaned and len(cleaned.split(":", 1)[0]) <= 24:
            head, body = cleaned.split(":", 1)
            label = head.strip()
            body_text = cleaned if len(body.strip()) < 10 else body.strip()
        else:
            label = current_heading or _clip(cleaned, 16)
            body_text = cleaned
        blocks.append((_clip(label, 24), _clip(body_text, 240)))

    # Deduplicate while preserving order
    deduped: list[tuple[str, str]] = []
    seen_bodies: set[str] = set()
    for label, body in blocks:
        if body in seen_bodies:
            continue
        seen_bodies.add(body)
        deduped.append((label, body))
    return deduped[:8]


def _task_mastery(task: Task, logged_minutes: int) -> float:
    planned = max(task.planned_minutes, 15)
    ratio = min(1.0, logged_minutes / planned)
    if task.status == "COMPLETED":
        return round(min(0.96, 0.86 + 0.09 * ratio), 2)
    if task.status == "IN_PROGRESS":
        return round(min(0.79, 0.46 + 0.30 * ratio), 2)
    if task.status == "BLOCKED":
        return round(max(0.24, min(0.42, 0.28 + 0.12 * ratio)), 2)
    return round(min(0.44, 0.22 + 0.20 * ratio), 2)


def _status_zh(status: str) -> str:
    return {
        "COMPLETED": "已完成",
        "IN_PROGRESS": "进行中",
        "BLOCKED": "当前受阻",
        "TODO": "待推进",
    }.get(status, "推进中")


def _build_concept_seeds(
    *,
    goal: Goal,
    stages: list[Stage],
    tasks: list[Task],
    logs: list[ExecutionLog],
    source_text: str,
    focus_task_id: str | None,
) -> list[_ConceptSeed]:
    stage_by_id = {stage.id: stage for stage in stages}
    task_by_id = {task.id: task for task in tasks}

    logs_by_task: dict[int, list[ExecutionLog]] = defaultdict(list)
    actual_by_task: dict[int, int] = defaultdict(int)
    for log in logs:
        logs_by_task[log.task_id].append(log)
        actual_by_task[log.task_id] += max(0, log.actual_minutes)

    seeds: list[_ConceptSeed] = []
    used_labels: set[str] = set()

    def _add_seed(seed: _ConceptSeed) -> None:
        if len(seeds) >= 10:
            return
        label = seed.label.strip()
        if not label:
            return
        if label in used_labels:
            label = _clip(f"{label}（{seed.stage_title[:6]}）", 26)
        used_labels.add(label)
        seeds.append(
            _ConceptSeed(
                label=label,
                stage_title=seed.stage_title,
                mastery=seed.mastery,
                summary=seed.summary,
                source_ref=seed.source_ref,
                kind=seed.kind,
                task_public_id=seed.task_public_id,
                parent_task_public_id=seed.parent_task_public_id,
                stage_order=seed.stage_order,
                detail_hint=seed.detail_hint,
            )
        )

    # Order tasks: focusTaskId first, then by stage order & priority for rich coverage
    def _task_sort_key(task: Task) -> tuple[int, int, int, int]:
        stage = stage_by_id.get(task.stage_id)
        stage_ord = stage.order_index if stage is not None else 99
        is_focus = 0 if (focus_task_id and task.public_id == focus_task_id) else 1
        status_rank = {"BLOCKED": 0, "IN_PROGRESS": 1, "TODO": 2, "COMPLETED": 3}.get(
            task.status, 2
        )
        return (is_focus, stage_ord, status_rank, task.id)

    ordered_tasks = sorted(tasks, key=_task_sort_key)

    # Reserve up to 2 slots for user-pasted sourceText if present
    source_blocks = _extract_source_paragraphs(source_text)
    max_task_seeds = 7 if source_blocks else 8

    for task in ordered_tasks[:max_task_seeds]:
        stage = stage_by_id.get(task.stage_id)
        stage_title = stage.title if stage is not None else "核心推进阶段"
        stage_order = stage.order_index if stage is not None else 1
        logged_min = actual_by_task.get(task.id, 0)
        task_logs = logs_by_task.get(task.id, [])
        latest_log = task_logs[0] if task_logs else None
        mastery = _task_mastery(task, logged_min)

        summary_parts: list[str] = [
            f"隶属「{stage_title}」，当前状态为{_status_zh(task.status)}（预计 {task.planned_minutes} 分钟，已投入 {logged_min} 分钟）。"
        ]
        if task.completion_criteria:
            summary_parts.append(f"验收核心：{_clip(task.completion_criteria, 95)}。")
        if latest_log is not None:
            if latest_log.blocked_reason:
                summary_parts.append(f"近期卡点：{_clip(latest_log.blocked_reason, 70)}。")
            elif latest_log.content:
                summary_parts.append(f"最新实践记录：{_clip(latest_log.content, 70)}。")

        parent_pub = (
            task_by_id[task.parent_task_id].public_id
            if task.parent_task_id is not None and task.parent_task_id in task_by_id
            else None
        )
        source_ref = f"任务「{_clip(task.title, 26)}」· {stage_title}"
        if latest_log is not None and latest_log.blocked_reason:
            source_ref = f"执行日志 · 「{_clip(task.title, 22)}」受阻复盘"

        _add_seed(
            _ConceptSeed(
                label=_clip(task.title, 24),
                stage_title=stage_title,
                mastery=mastery,
                summary=" ".join(summary_parts),
                source_ref=source_ref,
                kind="task",
                task_public_id=task.public_id,
                parent_task_public_id=parent_pub,
                stage_order=stage_order,
                detail_hint=task.completion_criteria or task.title,
            )
        )

    # Add dedicated concept nodes from execution logs with blocked reasons or rich insights
    for log in logs:
        if len(seeds) >= (8 if source_blocks else 9):
            break
        if not log.blocked_reason and len(log.content.strip()) < 18:
            continue
        log_task = task_by_id.get(log.task_id)
        task_label = _clip(log_task.title, 18) if log_task is not None else _clip(goal.title, 18)
        if log.blocked_reason:
            label = _clip(f"排障聚焦：{log.blocked_reason}", 24)
            summary = (
                f"来自「{task_label}」的实际排阻记录（投入 {log.actual_minutes} 分钟）："
                f"{_clip(log.blocked_reason, 90)}。复盘内容：{_clip(log.content, 90)}。"
            )
            mastery = 0.34
        else:
            label = _clip(f"实战洞察：{task_label}", 24)
            summary = (
                f"来自执行日志的实操沉淀（投入 {log.actual_minutes} 分钟）："
                f"{_clip(log.content, 130)}。"
            )
            mastery = 0.68
        _add_seed(
            _ConceptSeed(
                label=label,
                stage_title="执行复盘沉淀",
                mastery=mastery,
                summary=summary,
                source_ref=f"执行日志 · {task_label}",
                kind="log",
                stage_order=90,
                detail_hint=log.blocked_reason or log.content,
            )
        )

    # Incorporate user-pasted study materials (always up to 3 concepts when provided)
    for idx, (label, body) in enumerate(source_blocks[:3], start=1):
        if len(seeds) >= 10:
            break
        _add_seed(
            _ConceptSeed(
                label=_clip(label, 24),
                stage_title="贴入参考资料",
                mastery=round(max(0.42, 0.56 - 0.04 * idx), 2),
                summary=f"提炼自你补充的学习资料：{body}",
                source_ref=f"用户补充讲义 · 要点 {idx}",
                kind="source",
                stage_order=95,
                detail_hint=body,
            )
        )

    # Guarantee 6..10 concepts even for brand-new / sparse goals using real goal metadata
    goal_short = _clip(goal.title, 18)
    criteria_snippet = _clip(goal.completion_criteria or goal.description or goal.title, 90)
    stage_titles = [stage.title for stage in stages]
    fallback_templates: list[tuple[str, str, float, str, str]] = [
        (
            f"{goal_short}：核心蓝图",
            stage_titles[0] if stage_titles else "目标定义",
            0.62,
            f"明确「{goal.title}」的最终交付边界与验收准则：{criteria_snippet}。先把主干路径画清楚，避免在支线细节里迷失。",
            f"目标设定 · {goal_short}",
        ),
        (
            "前置依赖与知识地基",
            stage_titles[0] if stage_titles else "基础夯实",
            0.55,
            f"围绕「{goal.title}」梳理必须先行打通的基础概念、工具链与常见前提假设，确保后续阶段推进零返工。",
            f"阶段前置分析 · {goal_short}",
        ),
        (
            "最小闭环实战演练",
            stage_titles[min(1, len(stage_titles) - 1)] if stage_titles else "动手实践",
            0.48,
            f"用最短路径跑通「{goal.title}」的第一个可验证闭环，把抽象概念转化为可运行的产物与真实反馈。",
            f"实践里程碑 · {goal_short}",
        ),
        (
            "高频卡点与边界排错",
            "排障与攻坚",
            0.39,
            f"提前识别「{goal.title}」推进中最容易拖延或出错的边界场景，通过最小复现定位根因并沉淀排错清单。",
            f"风险清单 · {goal_short}",
        ),
        (
            "费曼输出与质量验收",
            stage_titles[-1] if stage_titles else "验收收口",
            0.51,
            f"对照「{criteria_snippet}」尝试用通俗语言复述关键原理与决策权衡，检验是否真正掌握而非停留在眼熟阶段。",
            f"验收核对 · {goal_short}",
        ),
        (
            "间隔复盘与迁移应用",
            "长效巩固",
            0.44,
            f"将「{goal.title}」中的易错概念沉淀为间隔记忆卡片，定期主动回忆并迁移到相邻项目与真实场景中。",
            f"知识留存策略 · {goal_short}",
        ),
    ]

    for label, st_title, mastery, summary, ref in fallback_templates:
        if len(seeds) >= 6:
            break
        _add_seed(
            _ConceptSeed(
                label=_clip(label, 24),
                stage_title=st_title,
                mastery=mastery,
                summary=summary,
                source_ref=ref,
                kind="goal",
                stage_order=98,
                detail_hint=criteria_snippet,
            )
        )

    return seeds[:10]


def _build_graph(seeds: list[_ConceptSeed]) -> tuple[list[DojoConcept], list[DojoEdge]]:
    ids = [f"c{idx + 1}" for idx in range(len(seeds))]
    task_pub_to_cid: dict[str, str] = {
        seed.task_public_id: ids[idx]
        for idx, seed in enumerate(seeds)
        if seed.task_public_id is not None
    }
    token_sets = [_tokenize(f"{seed.label} {seed.summary}") for seed in seeds]

    edges: list[DojoEdge] = []
    seen_pairs: set[tuple[str, str]] = set()

    def _add_edge(src: str, dst: str, label: str) -> None:
        if src == dst or (src, dst) in seen_pairs or (dst, src) in seen_pairs:
            return
        seen_pairs.add((src, dst))
        edges.append(DojoEdge(source=src, target=dst, label=label))

    # 1. Explicit parent-child task links
    for idx, seed in enumerate(seeds):
        if seed.parent_task_public_id and seed.parent_task_public_id in task_pub_to_cid:
            _add_edge(task_pub_to_cid[seed.parent_task_public_id], ids[idx], "子任务拆解")

    # 2. Backbone progression edges across ordered concepts
    for idx in range(len(seeds) - 1):
        curr, nxt = seeds[idx], seeds[idx + 1]
        if nxt.kind == "source":
            # Link source note to most lexically related earlier concept
            best_idx = idx
            best_overlap = -1
            for prev_idx in range(idx + 1):
                if seeds[prev_idx].kind == "source":
                    continue
                overlap = len(token_sets[prev_idx] & token_sets[idx + 1])
                if overlap > best_overlap:
                    best_overlap = overlap
                    best_idx = prev_idx
            _add_edge(ids[best_idx], ids[idx + 1], "讲义印证")
        elif nxt.kind == "log":
            _add_edge(ids[idx], ids[idx + 1], "实战复盘")
        elif curr.stage_order < nxt.stage_order:
            _add_edge(ids[idx], ids[idx + 1], "阶段递进")
        else:
            _add_edge(ids[idx], ids[idx + 1], "前置依赖")

    # 3. Secondary semantic cross-links for richer graph connectivity
    for i in range(len(seeds)):
        if len(edges) >= min(14, len(seeds) + 4):
            break
        best_j = -1
        best_overlap = 1
        for j in range(i + 2, len(seeds)):
            if (ids[i], ids[j]) in seen_pairs or (ids[j], ids[i]) in seen_pairs:
                continue
            overlap = len(token_sets[i] & token_sets[j])
            if overlap > best_overlap:
                best_overlap = overlap
                best_j = j
        if best_j != -1:
            _add_edge(ids[i], ids[best_j], "概念联动")

    related_map: dict[str, list[str]] = {cid: [] for cid in ids}
    for edge in edges:
        if edge.target not in related_map[edge.source]:
            related_map[edge.source].append(edge.target)
        if edge.source not in related_map[edge.target]:
            related_map[edge.target].append(edge.source)

    concepts = [
        DojoConcept(
            id=ids[idx],
            label=seed.label,
            stageTitle=seed.stage_title,
            mastery=seed.mastery,
            summary=seed.summary,
            sourceRef=seed.source_ref,
            relatedIds=related_map[ids[idx]],
        )
        for idx, seed in enumerate(seeds)
    ]
    return concepts, edges


def _build_podcast_script(
    *,
    goal: Goal,
    concepts: list[DojoConcept],
    seeds: list[_ConceptSeed],
    style: DojoStyleMode,
    completed_count: int,
    total_tasks: int,
    blocked_tasks: list[Task],
    source_blocks: list[tuple[str, str]],
) -> list[PodcastTurn]:
    """Generate 8-12 lively alternating Chinese turns between 林深 & 苏澄."""
    turns_raw: list[tuple[PodcastSpeakerKey, str, str]] = []
    first = concepts[0]
    weakest = min(concepts, key=lambda item: item.mastery)
    strongest = max(concepts, key=lambda item: item.mastery)
    progress_phrase = (
        f"已完成 {completed_count}/{total_tasks} 项任务"
        if total_tasks > 0
        else "正处于前期路线搭建与资料吸收阶段"
    )

    # Turn 0 & 1: Opening framing
    if style == "feynman_coach":
        turns_raw.append(
            (
                HOST_A_ID,
                f"欢迎进入「{goal.title}」的费曼导学专场！当前你的目标{progress_phrase}。今天听完每一段，都试着把核心结论用自己的话讲给零基础同伴听。我们先从第一块基石「{first.label}」开场。",
                first.id,
            )
        )
        turns_raw.append(
            (
                HOST_B_ID,
                f"好主意！那我先替自己考一下：如果只用一句话向别人解释「{first.label}」为什么必须在「{first.stageTitle}」阶段先搞定，最不能漏掉的验收要点是什么？",
                first.id,
            )
        )
    else:
        turns_raw.append(
            (
                HOST_A_ID,
                f"欢迎收听今天的 GoalRoute 伴学播客，本期聚焦你的目标「{goal.title}」。目前整体{progress_phrase}，我们把真实阶段任务和学习资料串成了一条完整知识链，先从「{first.label}」聊起。",
                first.id,
            )
        )
        turns_raw.append(
            (
                HOST_B_ID,
                f"我看图谱里「{first.label}」挂在「{first.stageTitle}」下面，它是后面好几个节点的上游。能先帮大家把它的核心逻辑和出处讲透吗？",
                first.id,
            )
        )

    # Turn 2: Deep dive on first concept
    turns_raw.append(
        (
            HOST_A_ID,
            f"抓住关键就很简单：{first.summary} 只要把这一步的验收标准踩实，后面的知识点衔接起来就会顺很多。",
            first.id,
        )
    )

    # Middle turns: walk through key concepts (2nd, 3rd, weakest/blocked, source note)
    mid_concepts: list[tuple[DojoConcept, _ConceptSeed]] = []
    seen_cids = {first.id}
    for concept, seed in zip(concepts[1:], seeds[1:], strict=True):
        if concept.id not in seen_cids:
            mid_concepts.append((concept, seed))
            seen_cids.add(concept.id)

    # Ensure weakest concept appears prominently
    if mid_concepts:
        c_mid, s_mid = mid_concepts[0]
        turns_raw.append(
            (
                HOST_B_ID,
                f"接着往「{c_mid.stageTitle}」走，我注意到「{c_mid.label}」和前面衔接得很紧。实际动手时，很多人容易在这一步走弯路，问题通常出在哪？",
                c_mid.id,
            )
        )
        turns_raw.append(
            (
                HOST_A_ID,
                f"关键在于把概念落回具体产物。针对「{c_mid.label}」，核心要求是「{_clip(s_mid.detail_hint, 52)}」。建议边做边记录短复盘，别等全部看完再一次性补作业。",
                c_mid.id,
            )
        )

    # Weakest / blocked spotlight
    if blocked_tasks:
        bt = blocked_tasks[0]
        turns_raw.append(
            (
                HOST_B_ID,
                f"说到卡点，你的路线里「{_clip(bt.title, 22)}」目前标着受阻，而且图谱上「{weakest.label}」的掌握度只有 {round(weakest.mastery * 100)}%。这块怎么破冰最省力？",
                weakest.id,
            )
        )
        turns_raw.append(
            (
                HOST_A_ID,
                f"遇到受阻千万别硬啃大块。围绕「{weakest.label}」，先挑一个五分钟内能验证的小切片，把最小输入输出跑通，再把排错结论记进日志，掌握度很快就能拉起来。",
                weakest.id,
            )
        )
    else:
        turns_raw.append(
            (
                HOST_B_ID,
                f"对比整个知识图谱，「{strongest.label}」已经达到 {round(strongest.mastery * 100)}% 的掌握度，但「{weakest.label}」目前只有 {round(weakest.mastery * 100)}%，我们该怎么分配复习火力？",
                weakest.id,
            )
        )
        turns_raw.append(
            (
                HOST_A_ID,
                f"把高精力时段优先给「{weakest.label}」：{weakest.summary} 建议先用费曼法自己口头复述一遍，卡壳的那一句就是最该补齐的盲区。",
                weakest.id,
            )
        )

    # Extra concept or user-pasted source material spotlight
    source_concepts = [
        (c, s) for c, s in zip(concepts, seeds, strict=True) if s.kind == "source"
    ]
    if source_concepts:
        sc, ss = source_concepts[0]
        turns_raw.append(
            (
                HOST_B_ID,
                f"你刚刚补充进来的参考资料也很有含金量，特别是「{sc.label}」这段提到「{_clip(ss.detail_hint, 46)}」，它跟目标主干怎么串起来？",
                sc.id,
            )
        )
        turns_raw.append(
            (
                HOST_A_ID,
                f"这份讲义刚好补上了实操里的细节拼图。把「{sc.label}」和「{first.label}」对照着看，就能一眼看出原理和落地之间的对应关系。",
                sc.id,
            )
        )
    elif len(mid_concepts) >= 2:
        c2, s2 = mid_concepts[1]
        turns_raw.append(
            (
                HOST_B_ID,
                f"那继续看「{c2.label}」这一环，如果把「{c2.stageTitle}」的成果放进最终验收里，最值得优先打磨哪一点？",
                c2.id,
            )
        )
        turns_raw.append(
            (
                HOST_A_ID,
                f"优先盯紧可验证输出：{_clip(s2.detail_hint, 58)}。只要每个阶段都有看得见的验收证据，整条「{goal.title}」路线就稳了一大半。",
                c2.id,
            )
        )

    # Closing wrap-up (brings total cleanly to 10 or 11 turns, strictly inside 8..12)
    last_concept = concepts[-1]
    turns_raw.append(
        (
            HOST_B_ID,
            f"最后帮大家收个尾吧！听完这期关于「{goal.title}」的串讲，接下来十五分钟最推荐立刻做哪两件小事？",
            last_concept.id,
        )
    )
    turns_raw.append(
        (
            HOST_A_ID,
            f"第一，立刻完成下方的费曼抽查题，把答错或拿不准的知识点一键存进防遗忘记忆卡；第二，围绕「{weakest.label}」开启一个短专注块，把今天的理解沉淀成真实进度。我们下期伴学见！",
            last_concept.id,
        )
    )

    # Trim or pad safely to strict 8..12 bounds
    turns_raw = turns_raw[:12]
    return [
        PodcastTurn(
            index=idx,
            speaker=speaker,
            speakerName=HOST_A_NAME if speaker == HOST_A_ID else HOST_B_NAME,
            text=text,
            durationSec=_estimate_duration_sec(text),
            conceptId=cid,
        )
        for idx, (speaker, text, cid) in enumerate(turns_raw)
    ]


def _build_quiz_items(
    *,
    goal: Goal,
    concepts: list[DojoConcept],
    seeds: list[_ConceptSeed],
    style: DojoStyleMode,
) -> list[FeynmanQuizItem]:
    """Generate 3-5 grounded Feynman MCQs with varied answer indices & SM-2 card drafts."""
    # Prioritize lower-mastery & source/task concepts for highest study value
    paired = list(zip(concepts, seeds, strict=True))
    paired.sort(key=lambda pair: (0 if pair[1].kind == "source" else 1, pair[0].mastery))
    selected = paired[: min(4, len(paired))]
    if len(selected) < 3:
        selected = list(zip(concepts[:3], seeds[:3], strict=True))

    quiz_items: list[FeynmanQuizItem] = []
    for idx, (concept, seed) in enumerate(selected):
        hint = _clip(seed.detail_hint or concept.summary, 52)
        neighbor_label = (
            next((c.label for c in concepts if c.id in concept.relatedIds), concepts[0].label)
            if concepts
            else goal.title
        )

        correct_option = f"紧扣「{hint}」完成可验证输出，并与「{neighbor_label}」形成闭环联动"
        distractors = [
            f"跳过「{concept.stageTitle}」的前置验收，直接凭直觉推进后续高阶模块",
            f"只做被动浏览笔记，不针对「{concept.label}」建立独立检验标准或复盘记录",
            f"将「{concept.label}」无限扩大范围，直到涵盖与当前目标无关的全部延伸主题",
        ]

        answer_index = (idx + 1) % 4
        options: list[str] = []
        d_iter = iter(distractors)
        for pos in range(4):
            if pos == answer_index:
                options.append(correct_option)
            else:
                options.append(next(d_iter))

        if style == "feynman_coach":
            question = (
                f"【费曼抽查】如果你要向同伴讲清「{concept.label}」（出处：{concept.sourceRef}），"
                "以下哪项做法最能体现真正掌握而非表面熟悉？"
            )
        else:
            question = (
                f"围绕目标「{_clip(goal.title, 20)}」中的「{concept.label}」，"
                "结合当前阶段资料与验收要求，以下哪项理解最准确？"
            )

        explanation = (
            f"依据「{concept.sourceRef}」：{concept.summary} "
            f"真正掌握「{concept.label}」的关键在于落回可验证标准并打通与「{neighbor_label}」的关联。"
        )
        front = f"在「{_clip(goal.title, 18)}」中，如何准确把握并验证「{concept.label}」的核心要点？"
        back = _clip(f"{concept.label}（{concept.stageTitle}）：{concept.summary}", 380)

        quiz_items.append(
            FeynmanQuizItem(
                quizId=f"q{idx + 1}",
                question=question,
                options=options,
                answerIndex=answer_index,
                explanation=explanation,
                front=front,
                back=back,
            )
        )

    return quiz_items


# ---------------------------------------------------------------------------
# Public Service Operations
# ---------------------------------------------------------------------------


def synthesize_knowledge_dojo(
    session: Session,
    *,
    goal_public_id: str,
    user: User,
    payload: DojoSynthesizeRequest,
) -> DojoSynthesizeResponse:
    """Synthesize a real-data Knowledge Dojo study bundle for an owned goal."""
    goal = _load_owned_goal(session, goal_public_id, user.id)
    stages = list(
        session.execute(
            select(Stage).where(Stage.goal_id == goal.id).order_by(Stage.order_index, Stage.id)
        )
        .scalars()
        .all()
    )
    tasks = list(
        session.execute(select(Task).where(Task.goal_id == goal.id).order_by(Task.id))
        .scalars()
        .all()
    )
    logs = list(
        session.execute(
            select(ExecutionLog)
            .where(ExecutionLog.goal_id == goal.id, ExecutionLog.user_id == user.id)
            .order_by(ExecutionLog.recorded_at.desc(), ExecutionLog.id.desc())
            .limit(60)
        )
        .scalars()
        .all()
    )

    source_blocks = _extract_source_paragraphs(payload.sourceText)
    seeds = _build_concept_seeds(
        goal=goal,
        stages=stages,
        tasks=tasks,
        logs=logs,
        source_text=payload.sourceText,
        focus_task_id=payload.focusTaskId,
    )
    concepts, edges = _build_graph(seeds)

    completed_count = sum(1 for task in tasks if task.status == "COMPLETED")
    blocked_tasks = [task for task in tasks if task.status == "BLOCKED"]

    podcast_script = _build_podcast_script(
        goal=goal,
        concepts=concepts,
        seeds=seeds,
        style=payload.style,
        completed_count=completed_count,
        total_tasks=len(tasks),
        blocked_tasks=blocked_tasks,
        source_blocks=source_blocks,
    )
    quiz_items = _build_quiz_items(
        goal=goal,
        concepts=concepts,
        seeds=seeds,
        style=payload.style,
    )

    weakest_list = sorted(concepts, key=lambda item: item.mastery)[:2]
    weak_names = "、".join(f"「{c.label}」" for c in weakest_list)
    mode_label = "费曼主动回忆导学" if payload.style == "feynman_coach" else "双人深度播客导学"
    source_note = (
        f"，并融合你贴入的 {len(payload.sourceText.strip())} 字参考资料提炼出 {len(source_blocks)} 条关键线索"
        if source_blocks
        else ""
    )
    study_brief = (
        f"已围绕「{goal.title}」的 {len(stages)} 个阶段、{len(tasks)} 项真实任务与 {len(logs)} 条执行记录"
        f"{source_note}，生成 {len(concepts)} 个知识节点与 {len(podcast_script)} 轮{mode_label}脚本。"
        f"当前已完成 {completed_count}/{len(tasks)} 项任务，建议优先攻克掌握度偏低的 {weak_names}，"
        "并在测验后将薄弱题一键存入间隔复习记忆卡。"
    )

    return DojoSynthesizeResponse(
        goalId=goal.public_id,
        goalTitle=goal.title,
        generatedAt=datetime.now(UTC).isoformat(),
        concepts=concepts,
        edges=edges,
        podcastScript=podcast_script,
        quizItems=quiz_items,
        studyBrief=study_brief,
    )


def ask_knowledge_dojo(
    session: Session,
    *,
    goal_public_id: str,
    user: User,
    payload: DojoAskRequest,
) -> DojoAskResponse:
    """Answer a study question strictly grounded in owned goal tasks, logs, and sourceText."""
    goal = _load_owned_goal(session, goal_public_id, user.id)
    stages = list(
        session.execute(
            select(Stage).where(Stage.goal_id == goal.id).order_by(Stage.order_index, Stage.id)
        )
        .scalars()
        .all()
    )
    tasks = list(
        session.execute(select(Task).where(Task.goal_id == goal.id).order_by(Task.id))
        .scalars()
        .all()
    )
    logs = list(
        session.execute(
            select(ExecutionLog)
            .where(ExecutionLog.goal_id == goal.id, ExecutionLog.user_id == user.id)
            .order_by(ExecutionLog.recorded_at.desc(), ExecutionLog.id.desc())
            .limit(60)
        )
        .scalars()
        .all()
    )

    stage_title_by_id = {stage.id: stage.title for stage in stages}
    task_title_by_id = {task.id: task.title for task in tasks}

    chunks: list[_EvidenceChunk] = []

    for idx, (label, body) in enumerate(_extract_source_paragraphs(payload.sourceText), start=1):
        chunks.append(
            _EvidenceChunk(
                label=f"补充讲义 · 第 {idx} 段（{label}）",
                text=f"{label} {body}",
                excerpt=_clip(body, 160),
                citation_type="source",
                priority_boost=1.25,
            )
        )

    for log in logs:
        t_title = task_title_by_id.get(log.task_id, goal.title)
        detail = (
            f"记录：{log.content}"
            + (f"；受阻原因：{log.blocked_reason}" if log.blocked_reason else "")
            + f"（实际投入 {log.actual_minutes} 分钟）"
        )
        chunks.append(
            _EvidenceChunk(
                label=f"执行日志 · {_clip(t_title, 26)}",
                text=f"{t_title} {log.content} {log.blocked_reason or ''}",
                excerpt=_clip(detail, 160),
                citation_type="log",
                priority_boost=1.15,
            )
        )

    for task in tasks:
        st_title = stage_title_by_id.get(task.stage_id, "核心阶段")
        detail = (
            f"阶段「{st_title}」，状态：{_status_zh(task.status)}，"
            f"预计 {task.planned_minutes} 分钟；验收标准：{task.completion_criteria}"
        )
        chunks.append(
            _EvidenceChunk(
                label=f"任务 · {_clip(task.title, 28)}",
                text=f"{task.title} {st_title} {task.completion_criteria}",
                excerpt=_clip(detail, 160),
                citation_type="task",
                priority_boost=1.0,
            )
        )

    goal_overview_parts = [part for part in (goal.description, goal.completion_criteria) if part]
    if goal_overview_parts:
        overview_text = "；".join(goal_overview_parts)
        chunks.append(
            _EvidenceChunk(
                label=f"目标概览 · {_clip(goal.title, 26)}",
                text=f"{goal.title} {overview_text}",
                excerpt=_clip(overview_text, 160),
                citation_type="task",
                priority_boost=0.9,
            )
        )

    question = payload.question.strip()
    q_tokens = _tokenize(question)
    q_lower = question.lower()

    scored: list[tuple[float, _EvidenceChunk]] = []
    for chunk in chunks:
        hay_lower = chunk.text.lower()
        c_tokens = _tokenize(chunk.text)
        overlap = q_tokens & c_tokens
        score = 0.0
        for tok in overlap:
            score += 3.0 if len(tok) >= 3 else 1.5
        if len(q_lower) >= 4 and q_lower in hay_lower:
            score += 6.0
        if score > 0:
            scored.append((score * chunk.priority_boost, chunk))

    scored.sort(key=lambda item: (-item[0], item[1].label))
    top_hits = [chunk for _, chunk in scored[:3]]

    flashcard_front = (
        question if question.endswith(("？", "?")) else f"{question}？"
    )

    if not top_hits:
        anchor = chunks[0] if chunks else None
        citations = (
            [
                DojoCitation(
                    label=anchor.label,
                    excerpt=anchor.excerpt,
                    type=anchor.citation_type,
                )
            ]
            if anchor is not None
            else []
        )
        answer = (
            f"在目标「{goal.title}」当前的任务清单、执行日志与已贴入的参考资料中，"
            f"暂未检索到直接回答「{_clip(question, 40)}」的明确原文依据。"
            "为确保零幻觉，系统不会凭空补全未出现的结论；建议在上方补充相关讲义片段后再追问。"
        )
        if anchor is not None:
            answer += f" 目前可参考的最接近条目为「{anchor.label}」：{anchor.excerpt}"
        suggested = DojoFlashcardDraft(
            front=_clip(flashcard_front, 200),
            back=_clip(
                anchor.excerpt
                if anchor is not None
                else f"围绕「{goal.title}」需补充相关讲义或执行记录后再提炼精准结论。",
                360,
            ),
        )
        return DojoAskResponse(
            answer=answer,
            citations=citations,
            suggestedFlashcard=suggested,
        )

    citations = [
        DojoCitation(
            label=hit.label,
            excerpt=hit.excerpt,
            type=hit.citation_type,
        )
        for hit in top_hits
    ]

    answer_lines: list[str] = [
        f"结合目标「{goal.title}」的真实资料，针对你的问题梳理出以下有据可查的结论："
    ]
    for idx, hit in enumerate(top_hits, start=1):
        answer_lines.append(f"{idx}. 依据【{hit.label}】：{hit.excerpt}")
    if len(top_hits) >= 2:
        answer_lines.append(
            f"实践建议：将「{top_hits[0].label}」与「{top_hits[1].label}」对照检验，确保理解落回具体验收结果。"
        )

    back_summary = "；".join(f"{hit.label}：{hit.excerpt}" for hit in top_hits[:2])
    return DojoAskResponse(
        answer="\n\n".join(answer_lines),
        citations=citations,
        suggestedFlashcard=DojoFlashcardDraft(
            front=_clip(flashcard_front, 200),
            back=_clip(back_summary, 420),
        ),
    )


def save_dojo_quiz_to_sm2(
    session: Session,
    *,
    user: User,
    payload: DojoSaveSm2Request,
) -> DojoSaveSm2Response:
    """Persist dojo flashcards to ``review_cards`` with idempotent deduplication on (user_id, goal_id, front)."""
    goal = _load_owned_goal(session, payload.goalId, user.id)

    resolved_task: Task | None = None
    if payload.taskId is not None:
        task, _task_goal = _load_owned_task(session, payload.taskId, user.id)
        if task.goal_id != goal.id:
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
        resolved_task = task

    today = _user_today(user)
    normalized_cards: list[tuple[str, str]] = [
        (card.front.strip(), card.back.strip()) for card in payload.cards
    ]
    unique_fronts = list(dict.fromkeys(front for front, _ in normalized_cards))

    existing_rows = list(
        session.execute(
            select(ReviewCard)
            .where(
                ReviewCard.user_id == user.id,
                ReviewCard.goal_id == goal.id,
                ReviewCard.front.in_(unique_fronts),
            )
            .order_by(ReviewCard.id.asc())
        )
        .scalars()
        .all()
    )
    existing_by_front: dict[str, ReviewCard] = {}
    for row in existing_rows:
        existing_by_front.setdefault(row.front, row)

    ordered_rows: list[ReviewCard] = []
    seen_fronts: set[str] = set()
    created_cards: list[ReviewCard] = []

    for front, back in normalized_cards:
        if front in seen_fronts:
            continue
        seen_fronts.add(front)

        existing = existing_by_front.get(front)
        if existing is not None:
            ordered_rows.append(existing)
            continue

        new_card = ReviewCard(
            user_id=user.id,
            goal_id=goal.id,
            task_id=resolved_task.id if resolved_task is not None else None,
            front=front,
            back=back,
            easiness_factor=sm2.INITIAL_EASINESS,
            interval_days=1,
            repetitions=0,
            due_date=today,
        )
        session.add(new_card)
        existing_by_front[front] = new_card
        created_cards.append(new_card)
        ordered_rows.append(new_card)

    if created_cards:
        session.flush()
        session.commit()

    return DojoSaveSm2Response(
        savedCount=len(created_cards),
        cardIds=[row.public_id for row in ordered_rows],
    )
