"""Sleep-time memory consolidation and Personal SKILL.md distillation (GoalRoute 3.0 B2).

Implements the §6.2 round-3 dream consolidation loop strictly scoped to the
authenticated user:
1. Bi-temporal memory consolidation on ``user_memory_items`` — clusters and
   compresses redundant or outdated active memories by closing superseded rows
   (``valid_to = now``) and inserting consolidated successors with matching
   ``(kind, goal_id)`` and overlapping tags so ``pg_store.build_memory_edges``
   emits deterministic ``supersedes`` edges.
2. Real-time cognitive calibration + actionable Chinese morning brief derived
   from ``build_cognitive_profile`` and upcoming tasks/goals.
3. Personal method card (``SKILL.md``) distillation into ``personal_skills``
   with 2 to 4 telemetry-grounded cards and idempotent ``(user_id, slug)``
   upsert that preserves user-configured ``enabled`` flags across re-runs.
4. Tenant-isolated CRUD helpers (list / patch / physical delete) returning
   ``404 RESOURCE_NOT_FOUND`` for missing or cross-user skill identifiers.
"""

from __future__ import annotations

import json
import re
import time
from collections import defaultdict
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta
from typing import Any

from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.core.errors import ApiError
from app.models.agent_memory import PersonalSkill, UserMemoryItem
from app.models.entities import ExecutionLog, Goal, Task, User
from app.services.cognitive_twin import (
    build_cognitive_profile,
    count_task_deferrals,
    resolve_user_zone,
)
from app.services.memory.episodic import _tokenize
from app.services.memory.pg_store import normalize_tags

DEFAULT_GOAL_WEEKLY_CAPACITY = 240
DEFAULT_PORTFOLIO_WEEKLY_CAPACITY = 600

_CONSOLIDATION_TAG = "夜间复盘"
_CALIBRATION_TAGS: tuple[str, ...] = ("复盘校准", "校准", "时间节奏", _CONSOLIDATION_TAG)
_INTERNAL_DEV_TAGS = frozenset(
    {
        "dream-calibration",
        "#dream-calibration",
        "dream-consolidated",
        "#dream-consolidated",
        "dream-consolidate",
        "#dream-consolidate",
        "dream",
        "#dream",
    }
)
_GENERIC_CONSOLIDATION_TAGS = frozenset(
    {_CONSOLIDATION_TAG, "复盘整合", "dream-consolidated", "dream"}
)
_CALIBRATION_RECOGNITION_TAGS = frozenset(
    {"复盘校准", "时间节奏", "dream-calibration", "#dream-calibration"}
)

_TOPIC_PATTERNS: tuple[tuple[str, re.Pattern[str]], ...] = (
    (
        "calibration",
        re.compile(
            r"(乐观|估算|耗时|偏差|校准|倍率|超时|预估|optimism|calibration|estimate)",
            re.IGNORECASE,
        ),
    ),
    (
        "golden_window",
        re.compile(
            r"(黄金时段|高效时段|专注时段|精力曲线|深度工作|上午专注|晚间专注|golden|focus\s*window)",
            re.IGNORECASE,
        ),
    ),
    (
        "friction",
        re.compile(
            r"(拖延|顺延|微步|破冰|受阻|启动阻力|拆分|friction|procrastinat|deferral|blocked)",
            re.IGNORECASE,
        ),
    ),
    (
        "overload",
        re.compile(
            r"(超载|负荷|周预算|错峰|并行目标|排期过满|overload|portfolio|capacity)",
            re.IGNORECASE,
        ),
    ),
)

_WHITESPACE_RE = re.compile(r"\s+")
_PUNCT_RE = re.compile(r"[\s,，。.;；:：!！?？、\-—_()（）\[\]【】\"'“”‘’]+")


@dataclass(frozen=True)
class _SkillSpec:
    slug: str
    title: str
    trigger_condition: str
    strategy: str
    confidence: float
    source_log_count: int
    evidence: tuple[str, ...]


def _ensure_utc(value: datetime) -> datetime:
    if value.tzinfo is None:
        return value.replace(tzinfo=UTC)
    return value.astimezone(UTC)


def _truncate(value: str, max_len: int) -> str:
    cleaned = value.strip()
    if len(cleaned) <= max_len:
        return cleaned
    return cleaned[: max_len - 1] + "…"


def _yaml_scalar(value: str) -> str:
    single_line = _WHITESPACE_RE.sub(" ", value).strip()
    return json.dumps(single_line, ensure_ascii=False)


def _normalize_text(value: str) -> str:
    return _PUNCT_RE.sub("", value).lower()


def _normalized_tag_set(tags: Sequence[str] | None) -> set[str]:
    if not tags:
        return set()
    return {t.strip().lower() for t in tags if isinstance(t, str) and t.strip()}


def _clean_user_tags(tags: Sequence[str] | None) -> list[str]:
    """Strip internal/English dev tags while keeping meaningful user & Chinese tags."""
    if not tags:
        return []
    cleaned: list[str] = []
    for raw in tags:
        if not isinstance(raw, str):
            continue
        tag = raw.strip()
        if not tag:
            continue
        if tag.lower() in _INTERNAL_DEV_TAGS:
            continue
        cleaned.append(tag)
    return cleaned


def _detect_topic(content: str, tags: Sequence[str] | None) -> str | None:
    searchable = " ".join([content, *(tags or [])])
    for topic, pattern in _TOPIC_PATTERNS:
        if pattern.search(searchable):
            return topic
    return None


def _are_memories_redundant(first: UserMemoryItem, second: UserMemoryItem) -> bool:
    """Return True when two active memories with the same (kind, goal_id) overlap."""
    norm_a = _normalize_text(first.content)
    norm_b = _normalize_text(second.content)
    if norm_a and norm_a == norm_b:
        return True

    tokens_a = set(_tokenize(first.content))
    tokens_b = set(_tokenize(second.content))
    if tokens_a and tokens_b:
        inter = len(tokens_a & tokens_b)
        union = len(tokens_a | tokens_b)
        smaller = min(len(tokens_a), len(tokens_b))
        if union > 0 and (inter / union) >= 0.45:
            return True
        if smaller >= 3 and (inter / smaller) >= 0.65:
            return True

    tags_a = _normalized_tag_set(first.tags) - _GENERIC_CONSOLIDATION_TAGS
    tags_b = _normalized_tag_set(second.tags) - _GENERIC_CONSOLIDATION_TAGS
    if len(tags_a & tags_b) >= 2:
        return True

    topic_a = _detect_topic(first.content, first.tags)
    topic_b = _detect_topic(second.content, second.tags)
    if topic_a is not None and topic_a == topic_b:
        return True

    return False


def _cluster_redundant_items(
    items: Sequence[UserMemoryItem],
) -> list[list[UserMemoryItem]]:
    """Partition items within the same (kind, goal_id) into connected clusters."""
    n = len(items)
    if n < 2:
        return [[item] for item in items]

    parent = list(range(n))

    def find(x: int) -> int:
        while parent[x] != x:
            parent[x] = parent[parent[x]]
            x = parent[x]
        return x

    def union(a: int, b: int) -> None:
        ra, rb = find(a), find(b)
        if ra != rb:
            parent[rb] = ra

    for i in range(n):
        for j in range(i + 1, n):
            if _are_memories_redundant(items[i], items[j]):
                union(i, j)

    grouped: dict[int, list[UserMemoryItem]] = defaultdict(list)
    for idx, item in enumerate(items):
        grouped[find(idx)].append(item)

    clusters = list(grouped.values())
    for cluster in clusters:
        cluster.sort(key=lambda it: (_ensure_utc(it.valid_from), it.id))
    return clusters


def _merge_cluster_content(cluster: Sequence[UserMemoryItem]) -> str:
    """Synthesize a concise consolidated Chinese memory from a redundant cluster."""
    ordered = sorted(
        cluster,
        key=lambda it: (_ensure_utc(it.valid_from), it.id),
    )
    latest = ordered[-1].content.strip()
    latest_norm = _normalize_text(latest)
    latest_tokens = set(_tokenize(latest))

    supplements: list[str] = []
    seen_norms = {latest_norm}
    for older in reversed(ordered[:-1]):
        text_val = older.content.strip()
        norm_val = _normalize_text(text_val)
        if not norm_val or norm_val in seen_norms:
            continue
        older_tokens = set(_tokenize(text_val))
        if older_tokens and latest_tokens:
            containment = len(older_tokens & latest_tokens) / len(older_tokens)
            if containment >= 0.75:
                seen_norms.add(norm_val)
                continue
        seen_norms.add(norm_val)
        supplements.append(text_val)
        if len(supplements) >= 2:
            break

    if not supplements:
        return _truncate(latest, 4000)

    joined = f"{latest}；整合历史记录：{'；'.join(supplements)}"
    return _truncate(joined, 4000)


def _format_calibration_memory(
    profile: dict[str, Any],
    total_log_count: int,
) -> str:
    optimism_ratio = float(profile.get("optimismRatio", 1.0))
    sample_count = int(profile.get("sampleCount", 0))
    completion_pct = int(round(float(profile.get("completionRate30d", 0.0)) * 100))
    golden_windows = list(profile.get("goldenWindows") or [])
    windows_label = "、".join(golden_windows[:2]) if golden_windows else "09:00-11:00"

    if sample_count > 0:
        return (
            f"夜间复盘校准：基于 {sample_count} 条有效样本（累计 {total_log_count} 条执行日志），"
            f"时间估算乐观系数为 {optimism_ratio:.2f}x，近 30 天完成率 {completion_pct}%，"
            f"黄金专注时段为 {windows_label}。"
        )
    return (
        f"夜间复盘记录：目前按稳妥节奏 {optimism_ratio:.2f}x 作为时间估算参考，"
        f"建议优先在黄金时段 {windows_label} 推进关键任务，并随手记录真实耗时让预估越来越准。"
    )


def _consolidate_memories(
    session: Session,
    user_id: int,
    *,
    profile: dict[str, Any],
    total_log_count: int,
    task_count: int,
    now_utc: datetime,
) -> tuple[int, int]:
    """Run bi-temporal memory consolidation and return (consolidated, superseded)."""
    clock_grace = now_utc + timedelta(minutes=1)
    active_items = list(
        session.execute(
            select(UserMemoryItem)
            .where(
                UserMemoryItem.user_id == user_id,
                UserMemoryItem.valid_to.is_(None),
                UserMemoryItem.valid_from <= clock_grace,
            )
            .order_by(UserMemoryItem.valid_from.asc(), UserMemoryItem.id.asc())
            .with_for_update()
        )
        .scalars()
        .all()
    )

    consolidated_count = 0
    superseded_count = 0
    calibration_text = _format_calibration_memory(profile, total_log_count)
    sample_count = int(profile.get("sampleCount", 0))
    cal_confidence = round(min(0.95, 0.72 + min(sample_count, 12) * 0.018), 2)

    calibration_handled = False
    superseded_ids: set[int] = set()

    # Step 1: Deduplicate / compress redundant clusters within each (kind, goal_id)
    by_scope: dict[tuple[str, int | None], list[UserMemoryItem]] = defaultdict(list)
    for item in active_items:
        by_scope[(item.kind, item.goal_id)].append(item)

    for (kind, goal_id), scoped_items in by_scope.items():
        if len(scoped_items) < 2:
            continue
        for cluster in _cluster_redundant_items(scoped_items):
            if len(cluster) < 2:
                continue

            cluster_tags: list[str] = []
            max_conf = 0.0
            eff_ts = max(
                now_utc,
                *(_ensure_utc(it.valid_from) for it in cluster),
            )
            is_global_calibration = (
                goal_id is None
                and kind in ("HABIT", "FACT")
                and any(
                    _detect_topic(it.content, it.tags) == "calibration"
                    for it in cluster
                )
            )
            for item in cluster:
                item.valid_to = eff_ts
                superseded_ids.add(item.id)
                cluster_tags.extend(_clean_user_tags(item.tags))
                max_conf = max(max_conf, float(item.confidence))

            superseded_count += len(cluster)

            if is_global_calibration:
                merged_content = calibration_text
                cluster_tags.extend(_CALIBRATION_TAGS)
                merged_conf = max(cal_confidence, min(0.96, round(max_conf + 0.04, 2)))
                calibration_handled = True
            else:
                merged_content = _merge_cluster_content(cluster)
                cluster_tags.append(_CONSOLIDATION_TAG)
                merged_conf = min(0.96, round(max_conf + 0.04, 2))

            session.add(
                UserMemoryItem(
                    user_id=user_id,
                    goal_id=goal_id,
                    kind=kind,
                    content=merged_content,
                    tags=normalize_tags(cluster_tags),
                    confidence=merged_conf,
                    valid_from=eff_ts,
                    valid_to=None,
                    recall_count=0,
                    last_recalled_at=None,
                )
            )
            consolidated_count += 1

    # Step 2: Ensure global calibration habit/fact reflects latest telemetry
    if not calibration_handled:
        remaining_global_cal = [
            item
            for item in active_items
            if item.id not in superseded_ids
            and item.goal_id is None
            and item.kind in ("HABIT", "FACT")
            and (
                _detect_topic(item.content, item.tags) == "calibration"
                or bool(_normalized_tag_set(item.tags) & _CALIBRATION_RECOGNITION_TAGS)
            )
        ]

        if remaining_global_cal:
            already_current = (
                len(remaining_global_cal) == 1
                and remaining_global_cal[0].content.strip() == calibration_text
                and not (
                    _normalized_tag_set(remaining_global_cal[0].tags)
                    & _INTERNAL_DEV_TAGS
                )
            )
            if not already_current:
                # Group by kind so every superseded row has a same-kind successor
                by_kind: dict[str, list[UserMemoryItem]] = defaultdict(list)
                for item in remaining_global_cal:
                    by_kind[item.kind].append(item)

                for kind, outdated in by_kind.items():
                    eff_ts = max(
                        now_utc,
                        *(_ensure_utc(it.valid_from) for it in outdated),
                    )
                    merged_tags_list: list[str] = []
                    for item in outdated:
                        item.valid_to = eff_ts
                        superseded_ids.add(item.id)
                        merged_tags_list.extend(_clean_user_tags(item.tags))
                    superseded_count += len(outdated)

                    merged_tags_list.extend(_CALIBRATION_TAGS)
                    session.add(
                        UserMemoryItem(
                            user_id=user_id,
                            goal_id=None,
                            kind=kind,
                            content=calibration_text,
                            tags=normalize_tags(merged_tags_list),
                            confidence=cal_confidence,
                            valid_from=eff_ts,
                            valid_to=None,
                            recall_count=0,
                            last_recalled_at=None,
                        )
                    )
                    consolidated_count += 1
        elif sample_count > 0 or total_log_count > 0 or task_count > 0:
            session.add(
                UserMemoryItem(
                    user_id=user_id,
                    goal_id=None,
                    kind="HABIT",
                    content=calibration_text,
                    tags=list(_CALIBRATION_TAGS),
                    confidence=cal_confidence,
                    valid_from=now_utc,
                    valid_to=None,
                    recall_count=0,
                    last_recalled_at=None,
                )
            )
            consolidated_count += 1

    return consolidated_count, superseded_count


def render_skill_markdown(
    *,
    slug: str,
    title: str,
    trigger_condition: str,
    strategy: str,
    confidence: float = 0.8,
    source_log_count: int = 0,
    evidence: Sequence[str] | None = None,
) -> str:
    """Render a PersonalSkill card into an exportable SKILL.md document."""
    clamped_conf = max(0.0, min(1.0, float(confidence)))
    safe_logs = max(0, int(source_log_count))
    conf_pct = int(round(clamped_conf * 100))

    lines = [
        "---",
        f"name: {_yaml_scalar(slug)}",
        f"description: {_yaml_scalar(title)}",
        f"trigger: {_yaml_scalar(trigger_condition)}",
        f"confidence: {clamped_conf:.2f}",
        f"source_log_count: {safe_logs}",
        "---",
        "",
        f"# {title.strip()}",
        "",
        "## 触发条件",
        trigger_condition.strip(),
        "",
        "## 执行策略",
        strategy.strip(),
        "",
        "## 校准依据",
        f"- 置信度：{conf_pct}%",
        f"- 支撑执行日志：{safe_logs} 条",
    ]
    if evidence:
        for bullet in evidence:
            cleaned = bullet.strip()
            if cleaned:
                lines.append(f"- {cleaned}")

    return _truncate("\n".join(lines) + "\n", 16000)


def _goal_weekly_capacity(goal: Goal | None) -> int:
    if goal is not None and goal.weekly_available_minutes is not None:
        if goal.weekly_available_minutes > 0:
            return goal.weekly_available_minutes
    return DEFAULT_GOAL_WEEKLY_CAPACITY


def _compute_portfolio_load(
    goals: Sequence[Goal],
    tasks: Sequence[Task],
    today: date,
) -> tuple[int, int, float, int]:
    """Return (active_goal_count, peak_planned_min, peak_ratio, peak_capacity_min)."""
    goal_by_id = {g.id: g for g in goals}
    incomplete_goals: set[int] = set()
    window_start = today - timedelta(days=7)
    window_end = today + timedelta(days=28)

    week_planned: dict[date, int] = defaultdict(int)
    week_goals: dict[date, set[int]] = defaultdict(set)

    for task in tasks:
        if task.status == "COMPLETED":
            continue
        incomplete_goals.add(task.goal_id)
        if task.due_date is None or task.due_date < window_start or task.due_date > window_end:
            continue
        week_start = task.due_date - timedelta(days=task.due_date.weekday())
        week_planned[week_start] += max(0, task.planned_minutes)
        week_goals[week_start].add(task.goal_id)

    active_goal_count = len(incomplete_goals) if incomplete_goals else len(goals)
    peak_planned = 0
    peak_capacity = DEFAULT_PORTFOLIO_WEEKLY_CAPACITY
    peak_ratio = 0.0

    for week_start, planned in week_planned.items():
        gids = week_goals[week_start]
        cap = sum(_goal_weekly_capacity(goal_by_id.get(gid)) for gid in gids)
        if cap <= 0:
            cap = DEFAULT_PORTFOLIO_WEEKLY_CAPACITY
        ratio = planned / cap
        if ratio > peak_ratio:
            peak_ratio = ratio
            peak_planned = planned
            peak_capacity = cap

    return active_goal_count, peak_planned, round(peak_ratio, 2), peak_capacity


def _distill_skill_specs(
    *,
    profile: dict[str, Any],
    goals: Sequence[Goal],
    tasks: Sequence[Task],
    logs: Sequence[ExecutionLog],
    deferral_counts: dict[str, int],
    today: date,
) -> list[_SkillSpec]:
    """Distill 2 to 4 Chinese PersonalSkill method cards grounded in user telemetry."""
    optimism_ratio = float(profile.get("optimismRatio", 1.0))
    sample_count = int(profile.get("sampleCount", 0))
    completion_rate = float(profile.get("completionRate30d", 0.0))
    deferral_rate_90 = float(profile.get("deferralRateOver90m", 0.0))
    golden_windows = list(profile.get("goldenWindows") or [])
    by_category = list(profile.get("byCategory") or [])
    friction_candidates = list(profile.get("frictionCandidates") or [])

    total_logs = len(logs)
    incomplete_tasks = [t for t in tasks if t.status != "COMPLETED"]
    blocked_tasks = [t for t in incomplete_tasks if t.status == "BLOCKED"]
    large_incomplete = [t for t in incomplete_tasks if t.planned_minutes >= 90]
    total_deferrals = sum(deferral_counts.values())

    specs: list[_SkillSpec] = []

    # Card 1 (always): Optimism Calibration Card
    top_cat: dict[str, Any] | None = None
    if by_category:
        top_cat = max(
            by_category,
            key=lambda item: (
                abs(float(item.get("optimismRatio", 1.0)) - 1.0),
                int(item.get("sampleCount", 0)),
            ),
        )

    cal_evidence: tuple[str, ...]
    if sample_count > 0:
        cat_name = str(top_cat["category"]) if top_cat is not None else "核心目标"
        cat_ratio = (
            float(top_cat["optimismRatio"]) if top_cat is not None else optimism_ratio
        )
        cal_conf = round(min(0.95, 0.70 + min(sample_count, 12) * 0.02), 2)
        if optimism_ratio >= 1.12:
            buffer_pct = int(round((optimism_ratio - 1.0) * 100))
            cal_trigger = (
                f"新建或重排「{cat_name}」类任务，或单次预估时长 ≥ 60 分钟时"
            )
            cal_strategy = (
                f"将直觉预估工时乘以 {optimism_ratio:.2f}x（额外预留约 {buffer_pct}% 缓冲），"
                f"重点校准「{cat_name}」类任务（类目倍率 {cat_ratio:.2f}x），并在完成后补录真实耗时。"
            )
        elif optimism_ratio <= 0.88:
            cal_trigger = f"规划「{cat_name}」类常规任务，发现周排期过度保守时"
            cal_strategy = (
                f"历史实际耗时仅为预估的 {optimism_ratio:.2f}x，可适度收紧单块预算约 "
                f"{int(round((1.0 - optimism_ratio) * 100))}%，将省出的空档优先分配给高价值里程碑。"
            )
        else:
            cal_trigger = "制定下周计划或拆解超过 60 分钟的核心交付任务时"
            cal_strategy = (
                f"当前估算准确度良好（乐观系数 {optimism_ratio:.2f}x），保持现有时间颗粒度，"
                "对含外部依赖的任务额外保留 15% 机动缓冲。"
            )
        cal_evidence = (
            f"有效校准样本 {sample_count} 条，近 30 天完成率 {int(round(completion_rate * 100))}%",
            f"当前时间估算乐观系数 {optimism_ratio:.2f}x（{cat_name} 类目 {cat_ratio:.2f}x）",
        )
    else:
        cal_conf = 0.65
        cal_trigger = "为新目标拆分首次周计划或估算超过 60 分钟任务时"
        cal_strategy = (
            "在积累前 3 条完成记录前，统一按 1.20x 预留保守时间缓冲，"
            "每次专注结束随手记录真实耗时，让时间估算越来越贴合你的节奏。"
        )
        cal_evidence = (
            "初始参考策略：记录 3 次以上实际耗时后，系统会自动按你的真实节奏校准时间预估",
        )

    specs.append(
        _SkillSpec(
            slug="optimism-calibration",
            title="时间估算校准卡",
            trigger_condition=_truncate(cal_trigger, 1000),
            strategy=_truncate(cal_strategy, 2000),
            confidence=cal_conf,
            source_log_count=min(total_logs, sample_count) if sample_count > 0 else total_logs,
            evidence=cal_evidence,
        )
    )

    # Card 2 (always): Golden Window Deep Focus Card
    windows_text = "、".join(golden_windows[:2]) if golden_windows else "09:00-11:00"
    primary_window = golden_windows[0] if golden_windows else "09:00-11:00"
    completed_with_ts = sum(
        1 for t in tasks if t.status == "COMPLETED" and t.completed_at is not None
    )
    energy_signals = total_logs + completed_with_ts
    window_conf = round(min(0.93, 0.68 + min(energy_signals, 12) * 0.02), 2)

    priority_focus = next(
        (
            t.title
            for t in incomplete_tasks
            if t.priority in ("高", "HIGH", "high", "P0", "P1")
        ),
        incomplete_tasks[0].title if incomplete_tasks else "核心里程碑任务",
    )
    specs.append(
        _SkillSpec(
            slug="golden-window-focus",
            title="黄金时段深潜卡",
            trigger_condition=_truncate(
                f"进入个人高能窗口 {windows_text} 且存在高优先级深度任务时",
                1000,
            ),
            strategy=_truncate(
                f"将 {primary_window} 设为免打扰单线程深潜时段，优先攻坚「{priority_focus}」等高认知负荷任务；"
                "将机械整理、消息回复等低耗能事务统一延后至低谷时段处理。",
                2000,
            ),
            confidence=window_conf,
            source_log_count=total_logs,
            evidence=(
                f"24 小时精力曲线识别黄金窗口：{windows_text}",
                f"基于 {total_logs} 条执行记录与 {completed_with_ts} 次完成时刻整理",
            ),
        )
    )

    # Card 3 (conditional): Anti-Procrastination Friction Micro-Break Card
    has_friction_signal = bool(
        friction_candidates
        or blocked_tasks
        or deferral_rate_90 > 0.0
        or total_deferrals > 0
        or large_incomplete
    )
    if has_friction_signal:
        f_evidence: tuple[str, ...]
        if friction_candidates:
            top_f = friction_candidates[0]
            sample_title = str(top_f["title"])
            f_reason = str(top_f["reason"])
            f_trigger = (
                f"任务体量 ≥ 90 分钟、进入受阻状态或被连续顺延时（如「{sample_title}」）"
            )
            f_evidence = (
                f"高摩擦候选 {len(friction_candidates)} 项，首要信号：{sample_title}（{f_reason}）",
                f"大任务（>90m）顺延率 {int(round(deferral_rate_90 * 100))}%，累计顺延 {total_deferrals} 次",
            )
        elif blocked_tasks:
            top_b = blocked_tasks[0]
            f_trigger = f"任务处于受阻状态（如「{top_b.title}」）或卡顿超过 20 分钟时"
            f_evidence = (
                f"当前存在 {len(blocked_tasks)} 项受阻任务，建议优先通过微步破冰解除阻塞",
            )
        else:
            top_l = large_incomplete[0] if large_incomplete else None
            title_hint = f"（如「{top_l.title}」）" if top_l is not None else ""
            f_trigger = f"单次计划时长 ≥ 90 分钟的大体量任务启动前{title_hint}"
            f_evidence = (
                f"待办中含 {len(large_incomplete)} 项 ≥90m 大任务，拆出 5 分钟起步动作可显著降低拖延率",
            )

        friction_conf = round(
            min(
                0.94,
                0.72
                + min(len(friction_candidates) + len(blocked_tasks) + total_deferrals, 8)
                * 0.025,
            ),
            2,
        )
        specs.append(
            _SkillSpec(
                slug="friction-micro-break",
                title="防拖延微步破冰卡",
                trigger_condition=_truncate(f_trigger, 1000),
                strategy=_truncate(
                    "严禁直接硬啃 90 分钟以上整块任务：先强制切出一个 5 分钟零阻力起步动作"
                    "（含明确可验证的完成判据），跑通后再决定进入 25–45 分钟推进块；遇阻立即调用微步粉碎。",
                    2000,
                ),
                confidence=friction_conf,
                source_log_count=total_logs,
                evidence=f_evidence,
            )
        )

    # Card 4 (conditional): Cross-Goal Portfolio Load Guard Card
    active_goals, peak_planned, peak_ratio, peak_capacity = _compute_portfolio_load(
        goals, tasks, today
    )
    if active_goals >= 2 or peak_ratio >= 0.85 or len(incomplete_tasks) >= 5:
        pct = int(round(peak_ratio * 100))
        load_conf = round(
            min(0.92, 0.70 + min(active_goals, 4) * 0.04 + (0.06 if peak_ratio > 1.0 else 0.0)),
            2,
        )
        load_evidence: tuple[str, ...]
        if peak_planned > 0:
            load_trigger = (
                f"并行推进 {active_goals} 个目标且单周计划负荷接近或超过 85% "
                f"（当前峰值 {peak_planned}m / {peak_capacity}m，占比 {pct}%）时"
            )
            load_evidence = (
                f"当前活跃目标 {active_goals} 个，未来四周峰值周负荷 {peak_planned}m / {peak_capacity}m（{pct}%）",
            )
        else:
            load_trigger = f"同时推进 {active_goals} 个以上目标并规划下周待办时"
            load_evidence = (
                f"当前并行活跃目标 {active_goals} 个，未完成任务 {len(incomplete_tasks)} 项",
            )

        specs.append(
            _SkillSpec(
                slug="portfolio-load-guard",
                title="跨目标负荷守卫卡",
                trigger_condition=_truncate(load_trigger, 1000),
                strategy=_truncate(
                    "单周跨目标总承诺工时严格控制在综合周预算的 85% 以内，为主里程碑预留防连锁延期的缓冲带；"
                    "当周负荷超载时优先使用帕累托沙盘将次要目标顺延错峰，避免全面失速。",
                    2000,
                ),
                confidence=load_conf,
                source_log_count=total_logs,
                evidence=load_evidence,
            )
        )

    return [
        _SkillSpec(
            slug=s.slug,
            title=s.title,
            trigger_condition=s.trigger_condition,
            strategy=s.strategy,
            confidence=s.confidence,
            source_log_count=min(max(0, s.source_log_count), total_logs),
            evidence=s.evidence,
        )
        for s in specs[:4]
    ]


def _build_morning_brief(
    *,
    profile: dict[str, Any],
    goals: Sequence[Goal],
    tasks: Sequence[Task],
    today: date,
) -> str:
    """Craft a concise, concrete Chinese morning brief grounded in real telemetry."""
    tomorrow = today + timedelta(days=1)
    optimism_ratio = float(profile.get("optimismRatio", 1.0))
    golden_windows = list(profile.get("goldenWindows") or [])
    friction_candidates = list(profile.get("frictionCandidates") or [])
    windows_label = "、".join(golden_windows[:2]) if golden_windows else "09:00-11:00"

    incomplete = [t for t in tasks if t.status != "COMPLETED"]
    due_by_tomorrow = [
        t for t in incomplete if t.due_date is not None and t.due_date <= tomorrow
    ]
    due_by_tomorrow.sort(
        key=lambda t: (
            t.due_date or tomorrow,
            0 if t.priority in ("高", "HIGH", "high", "P0", "P1") else 1,
            t.id,
        )
    )
    overdue = [t for t in incomplete if t.due_date is not None and t.due_date < today]
    blocked = [t for t in incomplete if t.status == "BLOCKED"]

    if due_by_tomorrow:
        focus_titles = "、".join(f"「{t.title}」" for t in due_by_tomorrow[:2])
        focus_part = (
            f"明日（{tomorrow.isoformat()}）共 {len(due_by_tomorrow)} 项重点任务需收口，"
            f"建议优先聚焦 {focus_titles}。"
        )
    elif incomplete:
        focus_part = (
            f"明日（{tomorrow.isoformat()}）无紧迫到期项，可从「{incomplete[0].title}」"
            f"推进当前 {len(incomplete)} 项待办。"
        )
    else:
        focus_part = f"明日（{tomorrow.isoformat()}）暂无未完成任务，可规划下一阶段新里程碑。"

    if optimism_ratio >= 1.15:
        extra_pct = int(round((optimism_ratio - 1.0) * 100))
        cal_part = (
            f"当前估算乐观系数 {optimism_ratio:.2f}x（偏乐观），排期建议预留约 {extra_pct}% 缓冲，"
            f"并将硬核块锁定在黄金时段 {windows_label}。"
        )
    elif optimism_ratio <= 0.85:
        cal_part = (
            f"当前估算系数 {optimism_ratio:.2f}x（偏保守），可在黄金时段 {windows_label} "
            "适度提升单块推进密度。"
        )
    else:
        cal_part = (
            f"当前估算系数 {optimism_ratio:.2f}x 节奏稳健，建议继续守护黄金时段 {windows_label} "
            "完成核心产出。"
        )

    risks: list[str] = []
    if blocked:
        risks.append(f"{len(blocked)} 项任务受阻（首要：「{blocked[0].title}」）")
    if overdue:
        risks.append(f"{len(overdue)} 项任务已逾期")
    if friction_candidates and not blocked:
        top_f = friction_candidates[0]
        risks.append(f"高摩擦任务「{top_f['title']}」需先拆 5 分钟微步破冰")

    active_goals, peak_planned, peak_ratio, peak_cap = _compute_portfolio_load(
        goals, tasks, today
    )
    if peak_ratio > 1.0:
        risks.append(
            f"多目标周负荷达 {int(round(peak_ratio * 100))}%（{peak_planned}m/{peak_cap}m）建议错峰"
        )

    if risks:
        risk_part = f"首要风险提醒：{'；'.join(risks[:2])}。"
    else:
        risk_part = f"当前 {active_goals} 个活跃目标整体节奏健康，无显著阻断风险。"

    return f"{focus_part}{cal_part}{risk_part}"


def serialize_personal_skill(skill: PersonalSkill) -> dict[str, Any]:
    """Serialize a PersonalSkill ORM row into contract §6.2 camelCase shape."""
    return {
        "skillId": skill.public_id,
        "slug": skill.slug,
        "title": skill.title,
        "triggerCondition": skill.trigger_condition,
        "strategy": skill.strategy,
        "markdownBody": skill.markdown_body,
        "enabled": skill.enabled,
        "confidence": round(float(skill.confidence), 4),
        "sourceLogCount": skill.source_log_count,
        "updatedAt": skill.updated_at,
    }


def _upsert_distilled_skills(
    session: Session,
    user_id: int,
    specs: Sequence[_SkillSpec],
    *,
    now_utc: datetime,
) -> list[PersonalSkill]:
    """Idempotently upsert distilled skills by (user_id, slug), preserving `enabled`."""
    slugs = [spec.slug for spec in specs]
    existing_rows = session.execute(
        select(PersonalSkill)
        .where(
            PersonalSkill.user_id == user_id,
            PersonalSkill.slug.in_(slugs),
        )
        .with_for_update()
    ).scalars().all()
    existing_by_slug = {row.slug: row for row in existing_rows}

    persisted: list[PersonalSkill] = []
    for spec in specs:
        md_body = render_skill_markdown(
            slug=spec.slug,
            title=spec.title,
            trigger_condition=spec.trigger_condition,
            strategy=spec.strategy,
            confidence=spec.confidence,
            source_log_count=spec.source_log_count,
            evidence=spec.evidence,
        )
        existing = existing_by_slug.get(spec.slug)
        if existing is not None:
            existing.title = spec.title
            existing.trigger_condition = spec.trigger_condition
            existing.strategy = spec.strategy
            existing.markdown_body = md_body
            existing.confidence = spec.confidence
            existing.source_log_count = spec.source_log_count
            existing.updated_at = now_utc
            # Deliberately preserve existing.enabled across re-runs
            persisted.append(existing)
        else:
            row = PersonalSkill(
                user_id=user_id,
                slug=spec.slug,
                title=spec.title,
                trigger_condition=spec.trigger_condition,
                strategy=spec.strategy,
                markdown_body=md_body,
                enabled=True,
                confidence=spec.confidence,
                source_log_count=spec.source_log_count,
                created_at=now_utc,
                updated_at=now_utc,
            )
            session.add(row)
            persisted.append(row)

    return persisted


def run_dream_consolidation(
    session: Session,
    user: User,
    *,
    now: datetime | None = None,
) -> dict[str, Any]:
    """Execute sleep-time memory consolidation and SKILL.md distillation for `user`."""
    started = time.perf_counter()
    now_utc = _ensure_utc(now) if now is not None else datetime.now(UTC)
    zone = resolve_user_zone(user.timezone)
    today = now_utc.astimezone(zone).date()

    goals = list(
        session.execute(
            select(Goal).where(Goal.user_id == user.id).order_by(Goal.id.asc())
        )
        .scalars()
        .all()
    )
    tasks = list(
        session.execute(
            select(Task)
            .join(Goal, Goal.id == Task.goal_id)
            .where(Goal.user_id == user.id)
            .order_by(Task.id.asc())
        )
        .scalars()
        .all()
    )
    logs = list(
        session.execute(
            select(ExecutionLog)
            .where(ExecutionLog.user_id == user.id)
            .order_by(ExecutionLog.recorded_at.asc(), ExecutionLog.id.asc())
        )
        .scalars()
        .all()
    )
    deferral_counts = count_task_deferrals(session, user.id)

    profile = build_cognitive_profile(
        session,
        user.id,
        user_timezone=user.timezone,
        now=now_utc,
    )

    consolidated_memories, superseded_memories = _consolidate_memories(
        session,
        user.id,
        profile=profile,
        total_log_count=len(logs),
        task_count=len(tasks),
        now_utc=now_utc,
    )

    specs = _distill_skill_specs(
        profile=profile,
        goals=goals,
        tasks=tasks,
        logs=logs,
        deferral_counts=deferral_counts,
        today=today,
    )
    persisted_skills = _upsert_distilled_skills(
        session,
        user.id,
        specs,
        now_utc=now_utc,
    )

    session.commit()
    for skill in persisted_skills:
        session.refresh(skill)

    morning_brief = _build_morning_brief(
        profile=profile,
        goals=goals,
        tasks=tasks,
        today=today,
    )
    duration_ms = max(1, int(round((time.perf_counter() - started) * 1000)))

    return {
        "durationMs": duration_ms,
        "optimismRatio": float(profile["optimismRatio"]),
        "consolidatedMemories": consolidated_memories,
        "supersededMemories": superseded_memories,
        "morningBrief": morning_brief,
        "distilledSkills": [serialize_personal_skill(s) for s in persisted_skills],
    }


def list_user_skills(session: Session, user: User) -> list[dict[str, Any]]:
    """List all personal skill cards owned by `user`, newest updated first."""
    rows = session.execute(
        select(PersonalSkill)
        .where(PersonalSkill.user_id == user.id)
        .order_by(PersonalSkill.updated_at.desc(), PersonalSkill.id.asc())
    ).scalars().all()
    return [serialize_personal_skill(row) for row in rows]


def _validate_non_empty_field(value: str, *, field_name: str, max_len: int) -> str:
    cleaned = value.strip()
    if not cleaned:
        raise ApiError(
            422,
            "VALIDATION_ERROR",
            f"{field_name} must not be empty.",
        )
    if len(cleaned) > max_len:
        raise ApiError(
            422,
            "VALIDATION_ERROR",
            f"{field_name} must be at most {max_len} characters.",
        )
    return cleaned


def update_user_skill(
    session: Session,
    user: User,
    skill_public_id: str,
    *,
    enabled: bool | None = None,
    title: str | None = None,
    trigger_condition: str | None = None,
    strategy: str | None = None,
    markdown_body: str | None = None,
    now: datetime | None = None,
) -> dict[str, Any]:
    """Update a user-owned personal skill card; cross-user or missing -> 404."""
    skill = session.execute(
        select(PersonalSkill)
        .where(
            PersonalSkill.public_id == skill_public_id,
            PersonalSkill.user_id == user.id,
        )
        .with_for_update()
    ).scalar_one_or_none()
    if skill is None:
        raise ApiError(404, "RESOURCE_NOT_FOUND", "The personal skill does not exist.")

    mutated = False
    core_changed = False

    if enabled is not None and skill.enabled != enabled:
        skill.enabled = enabled
        mutated = True

    if title is not None:
        cleaned_title = _validate_non_empty_field(title, field_name="title", max_len=200)
        if skill.title != cleaned_title:
            skill.title = cleaned_title
            mutated = True
            core_changed = True

    if trigger_condition is not None:
        cleaned_trigger = _validate_non_empty_field(
            trigger_condition,
            field_name="triggerCondition",
            max_len=1000,
        )
        if skill.trigger_condition != cleaned_trigger:
            skill.trigger_condition = cleaned_trigger
            mutated = True
            core_changed = True

    if strategy is not None:
        cleaned_strategy = _validate_non_empty_field(
            strategy,
            field_name="strategy",
            max_len=2000,
        )
        if skill.strategy != cleaned_strategy:
            skill.strategy = cleaned_strategy
            mutated = True
            core_changed = True

    if markdown_body is not None:
        cleaned_md = _validate_non_empty_field(
            markdown_body,
            field_name="markdownBody",
            max_len=16000,
        )
        if skill.markdown_body != cleaned_md:
            skill.markdown_body = cleaned_md
            mutated = True
    elif core_changed:
        skill.markdown_body = render_skill_markdown(
            slug=skill.slug,
            title=skill.title,
            trigger_condition=skill.trigger_condition,
            strategy=skill.strategy,
            confidence=skill.confidence,
            source_log_count=skill.source_log_count,
        )
        mutated = True

    if mutated:
        skill.updated_at = _ensure_utc(now) if now is not None else datetime.now(UTC)
        session.commit()
        session.refresh(skill)

    return serialize_personal_skill(skill)


def delete_user_skill(
    session: Session,
    user: User,
    skill_public_id: str,
) -> None:
    """Physically delete a user-owned personal skill card; cross-user or missing -> 404."""
    deleted_id = session.execute(
        delete(PersonalSkill)
        .where(
            PersonalSkill.public_id == skill_public_id,
            PersonalSkill.user_id == user.id,
        )
        .returning(PersonalSkill.id)
    ).scalar_one_or_none()
    if deleted_id is None:
        raise ApiError(404, "RESOURCE_NOT_FOUND", "The personal skill does not exist.")
    session.commit()


__all__ = [
    "delete_user_skill",
    "list_user_skills",
    "render_skill_markdown",
    "run_dream_consolidation",
    "serialize_personal_skill",
    "update_user_skill",
]
