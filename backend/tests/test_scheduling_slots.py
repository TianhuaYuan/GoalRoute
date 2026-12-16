"""Tests for the working-hour slot calendar copied from blackopsrepl/yuga-planner."""

from __future__ import annotations

from datetime import date, datetime

from app.services.scheduling.slot_calendar import (
    SLOTS_PER_WORKING_DAY,
    SlottedTask,
    calculate_duration_slots,
    datetime_to_slot,
    find_first_free_slot,
    find_free_slot_ranges,
    get_earliest_calendar_date,
    get_slot_date,
    get_slot_overlap,
    get_slot_within_day,
    get_working_day_from_slot,
    is_weekend_slot,
    slot_to_datetime,
    task_spans_lunch_break,
    tasks_violate_sequence_order,
    validate_calendar_working_hours,
)

BASE = date(2026, 12, 14)  # a Monday


def test_slot_round_trips_to_datetime_and_back() -> None:
    assert SLOTS_PER_WORKING_DAY == 20
    assert slot_to_datetime(0, BASE) == datetime(2026, 12, 14, 9, 0)
    # slot 8 is 13:00 (lunch), slot 10 is 14:00, slot 19 is 18:30 start of the last slot
    assert slot_to_datetime(8, BASE) == datetime(2026, 12, 14, 13, 0)
    assert slot_to_datetime(10, BASE) == datetime(2026, 12, 14, 14, 0)
    assert slot_to_datetime(20, BASE) == datetime(2026, 12, 15, 9, 0)
    assert get_working_day_from_slot(45) == 2
    assert get_slot_within_day(45) == 5
    assert get_slot_date(45, BASE) == date(2026, 12, 16)
    assert datetime_to_slot(datetime(2026, 12, 16, 11, 30), BASE) == 45
    assert datetime_to_slot(datetime(2026, 12, 14, 8, 0), BASE) == 0  # clamped, never negative
    assert calculate_duration_slots(datetime(2026, 12, 14, 9, 0), datetime(2026, 12, 14, 10, 30)) == 3
    assert calculate_duration_slots(datetime(2026, 12, 14, 9, 0), datetime(2026, 12, 14, 9, 5)) == 1


def test_lunch_and_weekend_rules() -> None:
    assert task_spans_lunch_break(SlottedTask("a", start_slot=7, duration_slots=2))  # 12:30-13:30
    assert not task_spans_lunch_break(SlottedTask("a", start_slot=6, duration_slots=2))  # 12:00-13:00
    assert not task_spans_lunch_break(SlottedTask("a", start_slot=10, duration_slots=3))  # 14:00-15:30
    assert not is_weekend_slot(4 * SLOTS_PER_WORKING_DAY)  # day 4 = Friday
    assert is_weekend_slot(5 * SLOTS_PER_WORKING_DAY)  # day 5 = Saturday
    assert is_weekend_slot(6 * SLOTS_PER_WORKING_DAY + 3)  # Sunday


def test_overlap_and_sequence_order_helpers() -> None:
    assert get_slot_overlap(SlottedTask("a", 0, 4), SlottedTask("b", 2, 4)) == 2
    assert get_slot_overlap(SlottedTask("a", 0, 2), SlottedTask("b", 2, 2)) == 0
    first = SlottedTask("s1", 4, 2, project_id="p", sequence_number=1)
    second = SlottedTask("s2", 5, 2, project_id="p", sequence_number=2)
    assert tasks_violate_sequence_order(first, second)
    second.start_slot = 6
    assert not tasks_violate_sequence_order(first, second)
    assert not tasks_violate_sequence_order(first, SlottedTask("s2", 0, 2, project_id="q", sequence_number=2))


def test_calendar_entries_are_validated_against_working_hours() -> None:
    entries = [
        {
            "summary": "站会",
            "start_datetime": datetime(2026, 12, 14, 14, 30),
            "end_datetime": datetime(2026, 12, 14, 15, 30),
        }
    ]
    assert get_earliest_calendar_date(entries) == date(2026, 12, 14)
    assert get_earliest_calendar_date([]) is None
    ok, message = validate_calendar_working_hours(entries)
    assert ok and message == ""
    bad = [
        {"summary": "早会", "start_datetime": datetime(2026, 12, 14, 8, 30), "end_datetime": datetime(2026, 12, 14, 9, 0)},
        {"summary": "长会", "start_datetime": datetime(2026, 12, 14, 12, 0), "end_datetime": datetime(2026, 12, 14, 14, 0)},
        {"summary": "晚课", "start_datetime": datetime(2026, 12, 14, 17, 0), "end_datetime": datetime(2026, 12, 14, 18, 30)},
    ]
    ok, message = validate_calendar_working_hours(bad)
    assert not ok
    assert "before 9:00" in message
    assert "spans lunch break" in message
    assert "after 18:00" in message
    assert validate_calendar_working_hours([]) == (True, "")


def test_find_first_free_slot_skips_calendar_events_lunch_and_weekends() -> None:
    # Morning of day 0 is taken by two calendar events (9:00-10:00 and 10:30-11:30).
    events = [SlottedTask("cal-1", 0, 2), SlottedTask("cal-2", 3, 2)]
    # A 2-slot task fits in the 10:00-10:30 gap? No (1 slot); it goes to 11:30 (slot 5).
    assert find_first_free_slot(events, 2, SLOTS_PER_WORKING_DAY * 2) == 5
    # A 1-slot task fits in the 10:00 gap.
    assert find_first_free_slot(events, 1, SLOTS_PER_WORKING_DAY * 2) == 2
    # A 4-slot task cannot fit before lunch (11:30 + 4h = 15:30 spans lunch), so 14:00 (slot 10).
    assert find_first_free_slot(events, 4, SLOTS_PER_WORKING_DAY * 2) == 10
    # Without the lunch rule it would start at 11:30 (slot 5).
    assert find_first_free_slot(events, 4, SLOTS_PER_WORKING_DAY * 2, skip_lunch=False) == 5
    # The whole first day is blocked -> the next day (Tuesday) slot 0.
    full_day = [SlottedTask("all-day", 0, SLOTS_PER_WORKING_DAY)]
    assert find_first_free_slot(full_day, 2, SLOTS_PER_WORKING_DAY * 8) == SLOTS_PER_WORKING_DAY
    # Mon-Fri blocked -> weekend days are skipped -> next Monday (day 7) slot 0.
    work_week = [SlottedTask("busy-week", 0, SLOTS_PER_WORKING_DAY * 5)]
    assert find_first_free_slot(work_week, 2, SLOTS_PER_WORKING_DAY * 8) == 7 * SLOTS_PER_WORKING_DAY
    assert find_first_free_slot(work_week, 2, SLOTS_PER_WORKING_DAY * 8, skip_weekends=False) == 5 * SLOTS_PER_WORKING_DAY
    # Friday has exactly two free slots left (18:00-19:00 is outside working hours, so slots 18-19):
    # A 2-slot task fits there (98); a 3-slot task would run into Saturday and is skipped (next Monday).
    friday_evening = [SlottedTask("fri", 0, SLOTS_PER_WORKING_DAY * 5 - 2)]
    assert find_first_free_slot(friday_evening, 2, SLOTS_PER_WORKING_DAY * 8) == 5 * SLOTS_PER_WORKING_DAY - 2
    assert find_first_free_slot(friday_evening, 3, SLOTS_PER_WORKING_DAY * 8) == 7 * SLOTS_PER_WORKING_DAY
    assert find_first_free_slot(friday_evening, 3, SLOTS_PER_WORKING_DAY * 8, skip_weekends=False) == 5 * SLOTS_PER_WORKING_DAY - 2
    # Nothing fits an oversized task or a negative duration.
    assert find_first_free_slot([], 25, SLOTS_PER_WORKING_DAY) is None
    ranges = find_free_slot_ranges(events, 1, SLOTS_PER_WORKING_DAY)
    assert ranges[0] == range(2, 3) and range(5, 6) in ranges and range(7, 8) in ranges
    assert range(8, 9) not in ranges and range(9, 10) not in ranges  # lunch slots 13:00-14:00
    assert ranges[-1] == range(19, 20) and len(ranges) == 14
    assert all(r.start == r.stop - 1 for r in ranges)
