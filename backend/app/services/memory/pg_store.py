"""PostgreSQL-backed temporal episodic memory store for GoalRoute 2.0 B2.

Replaces in-memory storage with tenant-scoped persistence on
``user_memory_items`` while preserving ``services/memory/episodic.py``
semantics (pull-based recall, CJK-aware lexical scoring, real physical hard
deletes with zero tombstones, and ``MemoryDriftWatcher`` drift monitoring) and
declaring capabilities compatible with ``services/memory/storage_protocol.py``.
"""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Literal, cast

from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.models.agent_memory import MEMORY_KINDS, UserMemoryItem
from app.models.entities import Goal
from app.services.memory.episodic import (
    EpisodicEvent,
    MemoryDriftWatcher,
    RecallResult,
    _keyword_overlap,
    _tokenize,
)
from app.services.memory.storage_protocol import (
    StorageBackendCapabilities,
    StorageBackendKind,
    StorageMode,
)

MemoryKind = Literal["PREFERENCE", "HABIT", "LESSON", "FACT"]
EdgeRelation = Literal["same_tag", "supersedes"]
DriftStatus = Literal["healthy", "watch"]

MAX_SAME_TAG_EDGES = 250


class MemoryStoreError(Exception):
    """Base error for PostgreSQL memory store operations."""


class MemoryGoalNotFoundError(MemoryStoreError):
    """Raised when a referenced goal does not exist or is not owned by the user."""


class MemoryItemNotFoundError(MemoryStoreError):
    """Raised when a memory item does not exist or is not owned by the user."""


class InvalidMemoryWindowError(MemoryStoreError):
    """Raised when ``valid_to`` precedes ``valid_from`` or invalid kind is supplied."""


@dataclass(frozen=True)
class MemoryNodeRecord:
    memory_id: str
    goal_id: str | None
    kind: MemoryKind
    content: str
    tags: list[str]
    confidence: float
    valid_from: datetime
    valid_to: datetime | None
    recall_count: int
    last_recalled_at: datetime | None
    created_at: datetime


@dataclass(frozen=True)
class MemoryEdgeRecord:
    source: str
    target: str
    relation: EdgeRelation


@dataclass(frozen=True)
class MemoryDriftSnapshot:
    status: DriftStatus
    avg_recall_confidence: float


@dataclass(frozen=True)
class MemoryGraphSnapshot:
    nodes: list[MemoryNodeRecord]
    edges: list[MemoryEdgeRecord]
    drift: MemoryDriftSnapshot


def _as_utc(value: datetime | None) -> datetime | None:
    if value is None:
        return None
    if value.tzinfo is None:
        return value.replace(tzinfo=UTC)
    return value.astimezone(UTC)


def _require_utc(value: datetime) -> datetime:
    if value.tzinfo is None:
        return value.replace(tzinfo=UTC)
    return value.astimezone(UTC)


def normalize_tags(raw_tags: Sequence[str] | None) -> list[str]:
    """Trim whitespace, drop empties, and deduplicate preserving first casing."""

    if not raw_tags:
        return []
    seen: set[str] = set()
    cleaned: list[str] = []
    for raw in raw_tags:
        tag = raw.strip()
        if not tag:
            continue
        key = tag.lower()
        if key in seen:
            continue
        seen.add(key)
        cleaned.append(tag)
    return cleaned


def _normalized_tag_set(tags: Sequence[str] | None) -> set[str]:
    if not tags:
        return set()
    return {t.strip().lower() for t in tags if isinstance(t, str) and t.strip()}


def compute_drift(
    items: Sequence[UserMemoryItem],
    *,
    now: datetime | None = None,
) -> MemoryDriftSnapshot:
    """Compute recall confidence and drift status using ``MemoryDriftWatcher``."""

    current = _as_utc(now) or datetime.now(UTC)
    if not items:
        return MemoryDriftSnapshot(status="healthy", avg_recall_confidence=0.0)

    recalled = [item for item in items if item.recall_count > 0]
    if recalled:
        total_recalls = sum(item.recall_count for item in recalled)
        weighted = sum(float(item.confidence) * item.recall_count for item in recalled)
        avg_conf = weighted / total_recalls
    else:
        active = [
            item
            for item in items
            if item.valid_to is None or _require_utc(item.valid_to) > current
        ]
        pool = active if active else list(items)
        avg_conf = sum(float(item.confidence) for item in pool) / len(pool)

    watcher = MemoryDriftWatcher(window_size=20, drop_threshold=0.15)
    chronological = sorted(
        recalled if len(recalled) >= 4 else items,
        key=lambda item: (
            _require_utc(item.last_recalled_at or item.valid_from),
            _require_utc(item.created_at),
            item.id,
        ),
    )
    for item in chronological:
        ts_dt = _require_utc(item.last_recalled_at or item.valid_from)
        watcher.record(int(ts_dt.timestamp() * 1000), [float(item.confidence)])
    drift_state = watcher.state()

    expired_count = sum(
        1
        for item in items
        if item.valid_to is not None and _require_utc(item.valid_to) <= current
    )
    stale_ratio = expired_count / len(items)

    is_watch = (
        drift_state.alert
        or avg_conf < 0.65
        or (len(items) >= 4 and stale_ratio > 0.5 and avg_conf < 0.75)
    )
    status: DriftStatus = "watch" if is_watch else "healthy"
    return MemoryDriftSnapshot(
        status=status,
        avg_recall_confidence=round(avg_conf, 4),
    )


def build_memory_edges(items: Sequence[UserMemoryItem]) -> list[MemoryEdgeRecord]:
    """Build deterministic ``supersedes`` and ``same_tag`` edges across items."""

    if len(items) < 2:
        return []

    ordered = sorted(
        items,
        key=lambda item: (
            _require_utc(item.valid_from),
            0 if item.valid_to is not None else 1,
            _require_utc(item.created_at),
            item.id,
        ),
    )
    tag_sets: dict[int, set[str]] = {
        item.id: _normalized_tag_set(item.tags) for item in ordered
    }

    edges: list[MemoryEdgeRecord] = []
    supersedes_pairs: set[frozenset[str]] = set()

    # 1. Temporal supersedes chains: expired item -> earliest compatible successor
    for idx, older in enumerate(ordered):
        if older.valid_to is None:
            continue
        older_valid_to = _require_utc(older.valid_to)
        older_tags = tag_sets[older.id]
        for newer in ordered[idx + 1 :]:
            if newer.kind != older.kind or newer.goal_id != older.goal_id:
                continue
            if _require_utc(newer.valid_from) < older_valid_to:
                continue
            newer_tags = tag_sets[newer.id]
            if older_tags and newer_tags and not (older_tags & newer_tags):
                continue
            pair = frozenset({newer.public_id, older.public_id})
            if pair not in supersedes_pairs:
                supersedes_pairs.add(pair)
                edges.append(
                    MemoryEdgeRecord(
                        source=newer.public_id,
                        target=older.public_id,
                        relation="supersedes",
                    )
                )
            break

    # 2. Shared-tag semantic links (deduplicated, skipping pairs already linked by supersedes)
    same_tag_count = 0
    for i, first in enumerate(ordered):
        first_tags = tag_sets[first.id]
        if not first_tags:
            continue
        for second in ordered[i + 1 :]:
            if same_tag_count >= MAX_SAME_TAG_EDGES:
                return edges
            second_tags = tag_sets[second.id]
            if not second_tags or not (first_tags & second_tags):
                continue
            pair = frozenset({first.public_id, second.public_id})
            if pair in supersedes_pairs:
                continue
            edges.append(
                MemoryEdgeRecord(
                    source=first.public_id,
                    target=second.public_id,
                    relation="same_tag",
                )
            )
            same_tag_count += 1

    return edges


class PostgresMemoryStore:
    """Tenant-scoped PostgreSQL store for auditable bi-temporal personal memory."""

    id: str = "postgresql-local"
    kind: StorageBackendKind = "postgresql"
    mode: StorageMode = "local"

    def __init__(self, session: Session, user_id: int) -> None:
        self._session = session
        self._user_id = user_id

    def capabilities(self) -> StorageBackendCapabilities:
        return StorageBackendCapabilities(
            backend_id="postgresql-local",
            backend="postgresql",
            mode=self.mode,
            schema_version="0012",
            full_text="none",
            vector="none",
            change_log=False,
            idempotency=False,
            jobs=False,
            import_export=True,
        )

    def _resolve_owned_goal(self, goal_public_id: str | None) -> Goal | None:
        if goal_public_id is None:
            return None
        goal = self._session.execute(
            select(Goal).where(
                Goal.public_id == goal_public_id,
                Goal.user_id == self._user_id,
            )
        ).scalar_one_or_none()
        if goal is None:
            raise MemoryGoalNotFoundError("The goal does not exist.")
        return goal

    def _goal_public_id_map(self, items: Sequence[UserMemoryItem]) -> dict[int, str]:
        goal_ids = {item.goal_id for item in items if item.goal_id is not None}
        if not goal_ids:
            return {}
        rows = self._session.execute(
            select(Goal.id, Goal.public_id).where(
                Goal.id.in_(goal_ids),
                Goal.user_id == self._user_id,
            )
        ).all()
        return {int(row[0]): str(row[1]) for row in rows}

    def _to_node_record(
        self,
        item: UserMemoryItem,
        goal_public_id: str | None,
    ) -> MemoryNodeRecord:
        return MemoryNodeRecord(
            memory_id=item.public_id,
            goal_id=goal_public_id,
            kind=cast(MemoryKind, item.kind),
            content=item.content,
            tags=list(item.tags or []),
            confidence=round(float(item.confidence), 4),
            valid_from=item.valid_from,
            valid_to=item.valid_to,
            recall_count=item.recall_count,
            last_recalled_at=item.last_recalled_at,
            created_at=item.created_at,
        )

    def create_event(
        self,
        *,
        kind: str,
        content: str,
        goal_public_id: str | None = None,
        tags: Sequence[str] | None = None,
        confidence: float = 0.8,
        valid_from: datetime | None = None,
        valid_to: datetime | None = None,
        supersedes_memory_id: str | None = None,
    ) -> MemoryNodeRecord:
        """Persist a new temporal memory event; optionally closes a superseded item."""

        if kind not in MEMORY_KINDS:
            raise InvalidMemoryWindowError(f"Unsupported memory kind: {kind!r}.")

        goal = self._resolve_owned_goal(goal_public_id)
        now = datetime.now(UTC)
        resolved_valid_from = _as_utc(valid_from) or now
        resolved_valid_to = _as_utc(valid_to)
        if resolved_valid_to is not None and resolved_valid_to < resolved_valid_from:
            raise InvalidMemoryWindowError(
                "validTo must be greater than or equal to validFrom."
            )

        if supersedes_memory_id is not None:
            prior = self._session.execute(
                select(UserMemoryItem).where(
                    UserMemoryItem.public_id == supersedes_memory_id,
                    UserMemoryItem.user_id == self._user_id,
                )
            ).scalar_one_or_none()
            if prior is None:
                raise MemoryItemNotFoundError("The memory event does not exist.")
            if resolved_valid_from < _require_utc(prior.valid_from):
                raise InvalidMemoryWindowError(
                    "validFrom cannot precede the superseded memory event's validFrom."
                )
            if prior.valid_to is None or _require_utc(prior.valid_to) > resolved_valid_from:
                prior.valid_to = resolved_valid_from

        item = UserMemoryItem(
            user_id=self._user_id,
            goal_id=goal.id if goal is not None else None,
            kind=kind,
            content=content.strip(),
            tags=normalize_tags(tags),
            confidence=float(confidence),
            valid_from=resolved_valid_from,
            valid_to=resolved_valid_to,
            recall_count=0,
            last_recalled_at=None,
        )
        self._session.add(item)
        self._session.flush()
        self._session.refresh(item)
        return self._to_node_record(item, goal.public_id if goal is not None else None)

    def get_event(self, event_public_id: str) -> MemoryNodeRecord | None:
        item = self._session.execute(
            select(UserMemoryItem).where(
                UserMemoryItem.public_id == event_public_id,
                UserMemoryItem.user_id == self._user_id,
            )
        ).scalar_one_or_none()
        if item is None:
            return None
        goal_map = self._goal_public_id_map([item])
        goal_public_id = goal_map.get(item.goal_id) if item.goal_id is not None else None
        return self._to_node_record(item, goal_public_id)

    def list_items(
        self,
        *,
        goal_public_id: str | None = None,
        kind: str | None = None,
        include_expired: bool = True,
        as_of: datetime | None = None,
    ) -> list[UserMemoryItem]:
        """List tenant-scoped memory ORM rows with optional temporal/goal filters."""

        stmt = select(UserMemoryItem).where(UserMemoryItem.user_id == self._user_id)
        if goal_public_id is not None:
            goal = self._resolve_owned_goal(goal_public_id)
            assert goal is not None
            stmt = stmt.where(UserMemoryItem.goal_id == goal.id)
        if kind is not None:
            stmt = stmt.where(UserMemoryItem.kind == kind)

        reference_time = _as_utc(as_of) or datetime.now(UTC)
        if as_of is not None:
            stmt = stmt.where(UserMemoryItem.valid_from <= reference_time)
        if not include_expired:
            stmt = stmt.where(
                (UserMemoryItem.valid_to.is_(None))
                | (UserMemoryItem.valid_to > reference_time)
            )

        stmt = stmt.order_by(
            UserMemoryItem.valid_from.asc(),
            UserMemoryItem.created_at.asc(),
            UserMemoryItem.id.asc(),
        )
        return list(self._session.execute(stmt).scalars().all())

    def delete_event(self, event_public_id: str) -> bool:
        """Execute a REAL physical SQL DELETE (zero tombstones).

        Returns ``True`` when a row owned by the current user was removed, or
        ``False`` when the item does not exist or belongs to another user.
        """

        deleted_id = self._session.execute(
            delete(UserMemoryItem)
            .where(
                UserMemoryItem.public_id == event_public_id,
                UserMemoryItem.user_id == self._user_id,
            )
            .returning(UserMemoryItem.id)
        ).scalar_one_or_none()
        return deleted_id is not None

    def build_graph(
        self,
        *,
        goal_public_id: str | None = None,
        kind: str | None = None,
        include_expired: bool = True,
        as_of: datetime | None = None,
    ) -> MemoryGraphSnapshot:
        """Project tenant memory items into graph nodes, edges and drift state."""

        items = self.list_items(
            goal_public_id=goal_public_id,
            kind=kind,
            include_expired=include_expired,
            as_of=as_of,
        )
        goal_map = self._goal_public_id_map(items)
        nodes = [
            self._to_node_record(
                item,
                goal_map.get(item.goal_id) if item.goal_id is not None else None,
            )
            for item in items
        ]
        edges = build_memory_edges(items)
        drift = compute_drift(items, now=as_of)
        return MemoryGraphSnapshot(nodes=nodes, edges=edges, drift=drift)

    def recall(
        self,
        query: str,
        *,
        goal_public_id: str | None = None,
        kind: str | None = None,
        top_k: int = 5,
        as_of: datetime | None = None,
        record_recall: bool = True,
    ) -> RecallResult:
        """Pull-based retrieval aligned with ``services/memory/episodic.py``."""

        now = _as_utc(as_of) or datetime.now(UTC)
        candidates = self.list_items(
            goal_public_id=goal_public_id,
            kind=kind,
            include_expired=False,
            as_of=now,
        )
        query_tokens = _tokenize(query)
        scored: list[tuple[float, UserMemoryItem]] = []
        for item in candidates:
            searchable = " ".join([item.content, *(item.tags or [])])
            overlap = _keyword_overlap(query_tokens, _tokenize(searchable))
            if overlap <= 0.0:
                continue
            weighted_score = round(overlap * float(item.confidence), 6)
            scored.append((weighted_score, item))

        scored.sort(key=lambda pair: (pair[0], pair[1].valid_from, pair[1].id), reverse=True)
        top_matches = scored[: max(1, top_k)]

        goal_map = self._goal_public_id_map([item for _, item in top_matches])
        events: list[EpisodicEvent] = []
        for score, item in top_matches:
            if record_recall:
                item.recall_count += 1
                item.last_recalled_at = now
            events.append(
                EpisodicEvent(
                    id=item.public_id,
                    session_id=goal_map.get(item.goal_id, "global")
                    if item.goal_id is not None
                    else "global",
                    ts=int(item.valid_from.timestamp() * 1000),
                    kind=item.kind,
                    text=item.content,
                    meta={
                        "goalId": goal_map.get(item.goal_id)
                        if item.goal_id is not None
                        else None,
                        "tags": list(item.tags or []),
                        "confidence": float(item.confidence),
                    },
                    score=score,
                )
            )
        if record_recall and top_matches:
            self._session.flush()

        drift_snapshot = compute_drift(candidates, now=now)
        return RecallResult(
            summary="",
            event_ids=[ev.id for ev in events],
            events=events,
            drift={
                "status": drift_snapshot.status,
                "avgRecallConfidence": drift_snapshot.avg_recall_confidence,
            },
        )


PostgresEpisodicStore = PostgresMemoryStore

__all__ = [
    "DriftStatus",
    "EdgeRelation",
    "InvalidMemoryWindowError",
    "MemoryDriftSnapshot",
    "MemoryEdgeRecord",
    "MemoryGoalNotFoundError",
    "MemoryGraphSnapshot",
    "MemoryItemNotFoundError",
    "MemoryKind",
    "MemoryNodeRecord",
    "MemoryStoreError",
    "PostgresEpisodicStore",
    "PostgresMemoryStore",
    "build_memory_edges",
    "compute_drift",
    "normalize_tags",
]
