"""SM-2 调度纯函数测试（StudyCoach 无公开源码，按公开算法实现）。"""

from __future__ import annotations

from datetime import date

import pytest

from app.services.memory.sm2 import (
    INITIAL_EASINESS,
    MIN_EASINESS,
    REVIEW_BUTTONS,
    ReviewCard,
    due_cards,
    format_interval,
    is_due,
    preview_intervals,
    schedule,
    update_easiness,
)

TODAY = date(2026, 12, 16)


def test_easiness_formula_and_floor() -> None:
    assert update_easiness(2.5, 5) == 2.6
    assert update_easiness(2.5, 4) == 2.5
    assert update_easiness(2.5, 3) == 2.36
    assert update_easiness(1.3, 0) == MIN_EASINESS
    assert update_easiness(2.5, 1) == 1.96
    with pytest.raises(ValueError):
        update_easiness(2.5, 6)


def test_good_grades_grow_intervals_1_6_then_ef() -> None:
    card = ReviewCard(id="c1", front="Q", back="A")
    card = schedule(card, 4, TODAY)
    assert (card.repetitions, card.interval_days, card.due_date) == (1, 1, date(2026, 12, 17))
    card = schedule(card, 4, TODAY)
    assert (card.repetitions, card.interval_days, card.due_date) == (2, 6, date(2026, 12, 22))
    card = schedule(card, 5, TODAY)
    # 6 天 × 更新后的 EF 2.6 = 15.6 → 16 天
    assert card.interval_days == 16
    assert card.reviews == 3 and card.last_reviewed == TODAY


def test_failing_grade_resets_repetitions_but_keeps_easiness() -> None:
    card = ReviewCard(id="c2", front="Q", back="A", repetitions=3, easiness=2.2, interval_days=15)
    card = schedule(card, 2, TODAY)
    assert card.repetitions == 0 and card.interval_days == 1
    assert card.easiness < 2.2 and card.easiness >= MIN_EASINESS
    assert card.due_date == date(2026, 12, 17)


def test_schedule_does_not_mutate_input() -> None:
    card = ReviewCard(id="c3", front="Q", back="A")
    schedule(card, 5, TODAY)
    assert card.repetitions == 0 and card.easiness == INITIAL_EASINESS and card.due_date is None


def test_due_cards_orders_unscheduled_first_then_due_date() -> None:
    cards = [
        ReviewCard(id="later", front="a", back="a", due_date=date(2026, 12, 20)),
        ReviewCard(id="unscheduled", front="b", back="b"),
        ReviewCard(id="overdue", front="c", back="c", due_date=date(2026, 12, 1)),
    ]
    assert [c.id for c in due_cards(cards, TODAY)] == ["unscheduled", "overdue"]
    assert is_due(cards[0], date(2026, 12, 20))
    assert not is_due(cards[0], TODAY)


def test_format_and_preview_copy_is_chinese() -> None:
    assert format_interval(0) == "今天"
    assert format_interval(6) == "6 天"
    assert format_interval(45) == "2 个月"
    assert format_interval(730) == "2 年"
    assert preview_intervals(0, TODAY) == "1 天"  # 忘了：间隔重置为 1 天
    assert preview_intervals(4, TODAY) == "1 天"
    assert [label for _, label in REVIEW_BUTTONS] == ["忘了", "困难", "良好", "简单"]
