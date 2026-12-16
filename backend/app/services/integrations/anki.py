# Copied from ankimcp/anki-mcp-server (MIT)，src/mcp/utils/stats.utils.ts + src/mcp/utils/date.utils.ts + src/mcp/primitives/essential/tools/review-stats/review-stats.tool.ts + review-stats.types.ts，然后按 GoalRoute 适配。
"""Anki review-log parsing (AnkiConnect `cardReviews` / `getReviewsOfCards`).

Ported from the TypeScript MCP server:
* `computeRetention` and `calculateStreak` are `stats.utils.ts`.
* `to_day_key`, `day_start_ms` and `add_days` are `date.utils.ts`; GoalRoute
  uses the product timezone (`USER_TIMEZONE`, Asia/Shanghai) instead of the
  server's local clock.
* The `CardReviewTuple` layout, the `button > 0` filter and the per-day
  aggregation are `review-stats.tool.ts`; the `getReviewsOfCards` object →
  tuple mapping is its `fetchCollectionReviews` helper.

Adaptation: everything is a pure function over an already-fetched AnkiConnect
result; the Nest/MCP tool wrapper and the AnkiConnect client are not copied.
"""

from __future__ import annotations

import math
from datetime import datetime, timedelta, tzinfo

from pydantic import BaseModel

from app.core.timezone import USER_TIMEZONE
from app.services.integrations.events import (
    ActivityEvent,
    ActivitySource,
    clamp_text,
)

# Button values follow Anki's rating system: 1 = Again, 2 = Hard, 3 = Good, 4 = Easy.
BUTTON_AGAIN, BUTTON_HARD, BUTTON_GOOD, BUTTON_EASY = 1, 2, 3, 4
MS_PER_DAY = 86_400_000
DEFAULT_MINUTES_PER_REVIEW = 0
DEFAULT_TITLE = "Anki 复习"


class Retention(BaseModel):
    """Port of `RetentionMetrics`."""

    overall: float
    again: int
    hard: int
    good: int
    easy: int


class ReviewStats(BaseModel):
    """Port of the `summary` + `retention` blocks of `ReviewStatsResult`."""

    start: str
    end: str
    total_reviews: int
    average_per_day: float
    days_studied: int
    max_day: tuple[str, int] | None
    min_day: tuple[str, int] | None
    streak: int
    retention: Retention


def to_day_key(timestamp_ms: int, tz: tzinfo = USER_TIMEZONE) -> str:
    """Port of `toLocalDayKey`: the calendar day an instant falls on (YYYY-MM-DD)."""

    local = datetime.fromtimestamp(timestamp_ms / 1000, tz=tz)
    return f"{local.year:04d}-{local.month:02d}-{local.day:02d}"


def day_start_ms(day_key: str, tz: tzinfo = USER_TIMEZONE) -> int:
    """Port of `localDayStartMs`: the instant a local day begins."""

    year, month, day = (int(part) for part in day_key.split("-"))
    return int(
        datetime(year, month, day, tzinfo=tz).timestamp() * 1000
    )


def add_days(day_key: str, days: int) -> str:
    """Port of `addDaysToDayKey`: pure arithmetic on the key, independent of DST."""

    year, month, day = (int(part) for part in day_key.split("-"))
    shifted = datetime(year, month, day) + timedelta(days=days)
    return f"{shifted.year:04d}-{shifted.month:02d}-{shifted.day:02d}"


def compute_retention(button_presses: list[int]) -> Retention:
    """Port of `computeRetention`: (hard + good + easy) / total."""

    counts = {
        "again": sum(1 for button in button_presses if button == BUTTON_AGAIN),
        "hard": sum(1 for button in button_presses if button == BUTTON_HARD),
        "good": sum(1 for button in button_presses if button == BUTTON_GOOD),
        "easy": sum(1 for button in button_presses if button == BUTTON_EASY),
    }
    total = sum(counts.values())
    remembered = total - counts["again"]
    return Retention(overall=remembered / total if total else 0.0, **counts)


def calculate_streak(reviews_by_day: list[tuple[str, int]], today_key: str) -> int:
    """Port of `calculateStreak`: consecutive studied days counting back from today."""

    studied = {day for day, count in reviews_by_day if count > 0}
    streak = 0
    day_key = today_key
    while day_key in studied:
        streak += 1
        day_key = add_days(day_key, -1)
    return streak


def _as_number(value: object) -> float:
    return float(value) if isinstance(value, int | float) and not isinstance(value, bool) else 0.0


class CardReview(BaseModel):
    """Normalised review row: port of `CardReviewTuple` (named for readability)."""

    timestamp_ms: int
    card_id: int
    button: int
    # Time the answer took, in milliseconds (tuple index 7 / object `time`).
    time_ms: int


def normalize_card_reviews(result: object) -> list[CardReview]:
    """Accept either AnkiConnect shape and return `CardReview` rows.

    * `cardReviews` → list of tuples `[timestamp, cardId, usn, button, newIvl,
      prevIvl, ease, timeTaken, reviewType]`.
    * `getReviewsOfCards` → `{ "<cardId>": [{id, usn, ease, ivl, lastIvl,
      factor, time, type}, ...] }` mapped the same way as
      `fetchCollectionReviews` (`ease` is the button, `time` is the time taken).
    """

    node: object = result
    if isinstance(node, dict) and "result" in node:
        if node.get("error") is not None:
            raise ValueError(f"AnkiConnect error: {node['error']}")
        node = node["result"]
    rows: list[CardReview] = []
    if isinstance(node, list):
        for item in node:
            if isinstance(item, list) and len(item) >= 8:
                rows.append(
                    CardReview(
                        timestamp_ms=int(_as_number(item[0])),
                        card_id=int(_as_number(item[1])),
                        button=int(_as_number(item[3])),
                        time_ms=int(_as_number(item[7])),
                    )
                )
        return rows
    if isinstance(node, dict):
        for card_id, reviews in node.items():
            if not isinstance(reviews, list):
                continue
            for review in reviews:
                if isinstance(review, dict):
                    rows.append(
                        CardReview(
                            timestamp_ms=int(_as_number(review.get("id"))),
                            card_id=int(_as_number(card_id)),
                            button=int(_as_number(review.get("ease"))),
                            time_ms=int(_as_number(review.get("time"))),
                        )
                    )
    return rows


def review_stats(
    reviews: list[CardReview],
    *,
    start_ms: int,
    end_ms: int,
    today_key: str,
) -> ReviewStats:
    """Port of the aggregation in `review_stats`: bound by time, skip button 0, bucket by day."""

    # Rows with button 0 were written by manual rescheduling, not by answering a
    # card; Anki's own statistics skip them too (`button_chosen > 0`).
    filtered = [r for r in reviews if start_ms < r.timestamp_ms <= end_ms and r.button > 0]
    by_day: dict[str, int] = {}
    for review in filtered:
        day = to_day_key(review.timestamp_ms)
        by_day[day] = by_day.get(day, 0) + 1
    reviews_by_day = sorted(by_day.items())

    total = sum(count for _, count in reviews_by_day)
    non_zero = [(day, count) for day, count in reviews_by_day if count > 0]
    max_day = max(non_zero, key=lambda item: item[1]) if non_zero else None
    min_day = min(non_zero, key=lambda item: item[1]) if non_zero else None
    return ReviewStats(
        start=to_day_key(start_ms + 1),
        end=to_day_key(end_ms),
        total_reviews=total,
        average_per_day=total / len(reviews_by_day) if reviews_by_day else 0.0,
        days_studied=len(non_zero),
        max_day=max_day,
        min_day=min_day,
        streak=calculate_streak(reviews_by_day, today_key),
        retention=compute_retention([r.button for r in filtered]),
    )


def parse_anki(
    payload: object,
    *,
    deck: str | None = None,
    day: str | None = None,
    minutes_per_review: int = DEFAULT_MINUTES_PER_REVIEW,
) -> list[ActivityEvent]:
    """Turn review logs into one event per studied day.

    Duration is the summed answer time (`time_ms`) rounded up to whole minutes;
    when the log carries no timing it falls back to `minutes_per_review` per
    review. `day` (YYYY-MM-DD, default today in the product timezone) bounds
    the window to `[day - 6, day]` — the same seven-day look-back the review
    statistics tool uses by default.
    """

    reviews = normalize_card_reviews(payload)
    today_key = day or to_day_key(int(datetime.now(USER_TIMEZONE).timestamp() * 1000))
    start_ms = day_start_ms(add_days(today_key, -6))
    end_ms = day_start_ms(add_days(today_key, 1))
    stats = review_stats(reviews, start_ms=start_ms, end_ms=end_ms, today_key=today_key)

    per_day: dict[str, list[CardReview]] = {}
    for review in reviews:
        if start_ms < review.timestamp_ms <= end_ms and review.button > 0:
            per_day.setdefault(to_day_key(review.timestamp_ms), []).append(review)

    title = f"{DEFAULT_TITLE} {deck}".strip() if deck else DEFAULT_TITLE
    events: list[ActivityEvent] = []
    for day_key in sorted(per_day):
        rows = per_day[day_key]
        spent_ms = sum(r.time_ms for r in rows)
        minutes = math.ceil(spent_ms / 60_000) if spent_ms else len(rows) * max(
            0, int(minutes_per_review)
        )
        last = max(rows, key=lambda r: r.timestamp_ms)
        events.append(
            ActivityEvent(
                source=ActivitySource.ANKI,
                occurred_at=datetime.fromtimestamp(last.timestamp_ms / 1000, tz=USER_TIMEZONE),
                minutes=min(minutes, 24 * 60),
                title=title,
                external_id=f"anki:{day_key}",
                summary=(
                    f"{title} {day_key}：复习 {len(rows)} 张，用时 {minutes} 分钟，"
                    f"区间 {stats.start}..{stats.end} 共 {stats.total_reviews} 次、"
                    f"学习 {stats.days_studied} 天、连续 {stats.streak} 天，"
                    f"记住率 {stats.retention.overall:.0%}"
                    f"（Again {stats.retention.again}/Hard {stats.retention.hard}"
                    f"/Good {stats.retention.good}/Easy {stats.retention.easy}）"
                ),
            )
        )
    return [event.model_copy(update={"summary": clamp_text(event.summary, 2000)}) for event in events]
