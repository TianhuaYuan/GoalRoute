# Copied from blackopsrepl/yuga-planner (Apache-2.0)，src/constraint_solvers/timetable/working_hours.py + src/utils/extract_calendar.py + src/constraint_solvers/timetable/constraints.py，然后按 GoalRoute 适配。
# 适配：去掉 timefold / icalendar 依赖与 timefold 约束注解，只保留纯函数：
#   - 工作时段（30 分钟槽）↔ datetime / date 的换算、午休跨越判定、周末判定；
#   - 日历事件 → 槽位、时长槽位、最早日历日期、工作时段校验；
#   - 槽位重叠数、同项目任务顺序违反判定；
#   - 新增 find_free_slot_ranges：用 get_slot_overlap 把"已占用槽位"（日历事件/休息）之外的首个可容纳空档找出来（GoalRoute 新增组合函数）。
"""Working-hour slot calendar helpers (30-minute slots inside 09:00-18:00)."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date, datetime, timedelta

# =========================
#     WORKING HOURS CONFIG
# =========================

# Working hours: 9:00-18:00 (20 slots) = 20 slots per working day
# Each slot is 30 minutes, starting at 9:00 AM
SLOTS_PER_WORKING_DAY = 20  # 9:00-18:00 (9 hours * 2 slots/hour)
MORNING_SLOTS = 8  # 9:00-13:00 (4 hours * 2 slots/hour)
AFTERNOON_SLOTS = 10  # 14:00-18:00 (4 hours * 2 slots/hour)
LUNCH_BREAK_START_SLOT = 8  # 13:00-14:00
LUNCH_BREAK_END_SLOT = 10  # 14:00

WORK_DAY_START_HOUR = 9
SLOT_MINUTES = 30


def slot_to_datetime(slot: int, base_date: date | None = None) -> datetime:
    """
    Convert a slot index to a naive datetime in local time, accounting for working days.

    Args:
        slot: The slot index (each slot = 30 minutes within working hours)
        base_date: Base date for slot 0 (defaults to today)

    Returns:
        datetime: The corresponding naive datetime in local time
    """
    if base_date is None:
        base_date = date.today()

    # Calculate which working day and slot within that day
    working_day = get_working_day_from_slot(slot)
    slot_within_day = get_slot_within_day(slot)

    # Get the actual calendar date for this working day
    target_date = base_date + timedelta(days=working_day)

    # Calculate time within the working day (9:00 AM + slot_within_day * 30 minutes)
    minutes_from_9am = slot_within_day * SLOT_MINUTES
    target_time = datetime.combine(
        target_date, datetime.min.time().replace(hour=WORK_DAY_START_HOUR)
    ) + timedelta(minutes=minutes_from_9am)

    return target_time


def get_working_day_from_slot(slot: int) -> int:
    """Get the working day index (0=first working day) from a slot.

    Args:
        slot (int): The slot index.

    Returns:
        int: The working day index (0-based).
    """
    return slot // SLOTS_PER_WORKING_DAY


def get_slot_within_day(slot: int) -> int:
    """Get the slot position within a working day (0-19).

    Args:
        slot (int): The slot index.

    Returns:
        int: The slot position within the day (0-19).
    """
    return slot % SLOTS_PER_WORKING_DAY


def task_spans_lunch_break(task) -> bool:
    """Check if a task spans across the lunch break period (13:00-14:00).

    Args:
        task: The task to check (needs ``start_slot`` and ``duration_slots`` attributes).

    Returns:
        bool: True if the task spans across lunch break.
    """
    start_slot_in_day = get_slot_within_day(task.start_slot)
    end_slot_in_day = start_slot_in_day + task.duration_slots - 1

    # Check if task overlaps with lunch break slots (8-9, which is 13:00-14:00)
    return (
        start_slot_in_day <= LUNCH_BREAK_END_SLOT - 1
        and end_slot_in_day >= LUNCH_BREAK_START_SLOT
    )


def is_weekend_slot(slot: int) -> bool:
    """Check if a slot falls on a weekend.

    Args:
        slot: The slot index

    Returns:
        bool: True if the slot is on a weekend
    """
    working_day = get_working_day_from_slot(slot)
    # For simplicity, assume every 7th day starting from day 5 and 6 are weekends
    # This is a simplification - in practice you'd want to use actual calendar logic
    day_of_week = working_day % 7
    return day_of_week >= 5  # Saturday (5) and Sunday (6)


def get_slot_date(slot: int, base_date: date | None = None) -> date:
    """Get the date for a given slot.

    Args:
        slot: The slot index
        base_date: Base date for slot 0 (defaults to today)

    Returns:
        date: The date for this slot
    """
    if base_date is None:
        base_date = date.today()

    working_days = get_working_day_from_slot(slot)
    return base_date + timedelta(days=working_days)


# ---------------------------------------------------------------------------
# Calendar helpers (extract_calendar.py)
# ---------------------------------------------------------------------------


def get_earliest_calendar_date(calendar_entries: list[dict]) -> date | None:
    """
    Find the earliest date from calendar entries to use as base_date for scheduling.

    Args:
        calendar_entries: List of calendar entry dictionaries with ``start_datetime``

    Returns:
        The earliest date found, or None if no valid dates found
    """
    earliest_date = None

    for entry in calendar_entries:
        start_datetime = entry.get("start_datetime")
        if start_datetime and isinstance(start_datetime, datetime):
            entry_date = start_datetime.date()
            if earliest_date is None or entry_date < earliest_date:
                earliest_date = entry_date

    return earliest_date


def validate_calendar_working_hours(calendar_entries: list[dict]) -> tuple[bool, str]:
    """
    Validate that all calendar entries fall within standard working hours (9:00-18:00) and don't span lunch break (13:00-14:00).

    Each event is validated in its original timezone context.

    Args:
        calendar_entries: List of calendar entry dictionaries

    Returns:
        Tuple of (is_valid, error_message)
    """
    if not calendar_entries:
        return True, ""

    violations = []

    for entry in calendar_entries:
        summary = entry.get("summary", "Unknown Event")
        start_datetime = entry.get("start_datetime")
        end_datetime = entry.get("end_datetime")

        if start_datetime and isinstance(start_datetime, datetime):
            # Use the hour in the event's original timezone
            event_start_hour = start_datetime.hour
            event_start_minute = start_datetime.minute

            if event_start_hour < WORK_DAY_START_HOUR:
                violations.append(
                    f"'{summary}' starts at {event_start_hour:02d}:{event_start_minute:02d} (before 9:00)"
                )

        if end_datetime and isinstance(end_datetime, datetime):
            # Use the hour in the event's original timezone
            event_end_hour = end_datetime.hour
            event_end_minute = end_datetime.minute

            if event_end_hour > 18 or (event_end_hour == 18 and event_end_minute > 0):
                violations.append(
                    f"'{summary}' ends at {event_end_hour:02d}:{event_end_minute:02d} (after 18:00)"
                )

        # Check for lunch break spanning (13:00-14:00) in original timezone
        if (
            start_datetime
            and end_datetime
            and isinstance(start_datetime, datetime)
            and isinstance(end_datetime, datetime)
        ):
            start_hour_min = start_datetime.hour + start_datetime.minute / 60.0
            end_hour_min = end_datetime.hour + end_datetime.minute / 60.0

            # Check if task spans across lunch break (13:00-14:00)
            if start_hour_min < 14.0 and end_hour_min > 13.0:
                violations.append(
                    f"'{summary}' ({start_datetime.hour:02d}:{start_datetime.minute:02d}-{end_datetime.hour:02d}:{end_datetime.minute:02d}) spans lunch break (13:00-14:00)"
                )

    if violations:
        error_msg = "Calendar entries violate working constraints:\n" + "\n".join(
            violations
        )
        return False, error_msg

    return True, ""


def datetime_to_slot(dt: datetime, base_date: date) -> int:
    """
    Convert a datetime to a 30-minute slot index within working days.

    Args:
        dt: The datetime to convert (timezone-aware or naive)
        base_date: The base date (slot 0 = base_date at 9:00 AM)

    Returns:
        The slot index (each slot = 30 minutes within working hours)
    """
    # Convert timezone-aware datetime to naive for slot calculation
    if dt.tzinfo is not None:
        # Convert to local system timezone, then make naive
        dt = dt.astimezone().replace(tzinfo=None)

    # Calculate which working day this datetime falls on
    days_from_base = (dt.date() - base_date).days

    # Calculate time within the working day (minutes from 9:00 AM)
    minutes_from_9am = (dt.hour - WORK_DAY_START_HOUR) * 60 + dt.minute

    # Convert to slot within the day (each slot = 30 minutes)
    slot_within_day = round(minutes_from_9am / SLOT_MINUTES)

    # Calculate total slot index
    total_slot = days_from_base * SLOTS_PER_WORKING_DAY + slot_within_day

    # Ensure non-negative slot
    return max(0, total_slot)


def calculate_duration_slots(start_dt: datetime, end_dt: datetime) -> int:
    """
    Calculate duration in 30-minute slots between two datetimes.

    Args:
        start_dt: Start datetime (timezone-aware or naive)
        end_dt: End datetime (timezone-aware or naive)

    Returns:
        Duration in 30-minute slots (minimum 1 slot)
    """
    # Convert timezone-aware datetimes to naive for calculation
    if start_dt.tzinfo is not None:
        start_dt = start_dt.astimezone().replace(tzinfo=None)
    if end_dt.tzinfo is not None:
        end_dt = end_dt.astimezone().replace(tzinfo=None)

    # Calculate difference in minutes
    time_diff = end_dt - start_dt
    total_minutes = time_diff.total_seconds() / 60

    # Convert to 30-minute slots, rounding up to ensure task duration is preserved
    duration_slots = max(1, round(total_minutes / SLOT_MINUTES))

    return duration_slots


# ---------------------------------------------------------------------------
# Slot overlap helpers (constraints.py)
# ---------------------------------------------------------------------------


@dataclass
class SlottedTask:
    """Minimal slot-based task used by the overlap helpers (replaces the timefold planning entity)."""

    id: str
    start_slot: int
    duration_slots: int
    project_id: str = ""
    sequence_number: int = 0


def get_slot_overlap(task1: SlottedTask, task2: SlottedTask) -> int:
    """Calculate the number of overlapping slots between two tasks.

    Args:
        task1: The first task.
        task2: The second task.

    Returns:
        int: The number of overlapping slots.
    """
    task1_end: int = task1.start_slot + task1.duration_slots
    task2_end: int = task2.start_slot + task2.duration_slots
    overlap_start: int = max(task1.start_slot, task2.start_slot)
    overlap_end: int = min(task1_end, task2_end)
    return max(0, overlap_end - overlap_start)


def tasks_violate_sequence_order(task1: SlottedTask, task2: SlottedTask) -> bool:
    """Check if two tasks violate the project sequence order.

    Args:
        task1: The first task.
        task2: The second task.

    Returns:
        bool: True if task1 should come before task2 but overlaps with it.
    """
    # Different tasks only
    if task1.id == task2.id:
        return False

    # Task1 must belong to a project
    if task1.project_id == "":
        return False

    # Tasks must be in the same project
    if task1.project_id != task2.project_id:
        return False

    # Task1 must have lower sequence number (should come first)
    if task1.sequence_number >= task2.sequence_number:
        return False

    # Task1 overlaps with task2 (task1 should finish before task2 starts)
    return task1.start_slot + task1.duration_slots > task2.start_slot


# ---------------------------------------------------------------------------
# GoalRoute addition: find the first free gap that fits a task
# ---------------------------------------------------------------------------


def find_free_slot_ranges(
    occupied: list[SlottedTask],
    duration_slots: int,
    total_slots: int,
    *,
    earliest_slot: int = 0,
    skip_weekends: bool = True,
    skip_lunch: bool = True,
) -> list[range]:
    """Return every maximal free range of slots that can host ``duration_slots``.

    ``occupied`` holds the pinned items (calendar events, rest blocks). The
    ranges are computed with ``get_slot_overlap`` semantics (half-open
    ``[start, start + duration)``) and then filtered by the same working-hour
    rules the yuga-planner hard constraints enforce: nothing on a weekend
    (first *and* last slot, stricter than the original start-only check) and
    no lunch-break spanning.
    """
    if duration_slots <= 0:
        raise ValueError("duration_slots must be positive")
    if total_slots <= 0:
        return []

    busy: list[list[int]] = []
    for item in sorted(occupied, key=lambda t: t.start_slot):
        start = max(0, item.start_slot)
        end = min(total_slots, item.start_slot + item.duration_slots)
        if start >= end:
            continue
        if busy and start <= busy[-1][1]:
            busy[-1][1] = max(busy[-1][1], end)
        else:
            busy.append([start, end])

    free: list[tuple[int, int]] = []
    cursor = max(0, earliest_slot)
    for start, end in busy:
        if start > cursor:
            free.append((cursor, start))
        cursor = max(cursor, end)
    if cursor < total_slots:
        free.append((cursor, total_slots))

    ranges: list[range] = []
    for start, end in free:
        length = end - start
        if length < duration_slots:
            continue
        probe = SlottedTask(id="__probe__", start_slot=start, duration_slots=duration_slots)
        offset = 0
        while offset + duration_slots <= length:
            probe.start_slot = start + offset
            last = probe.start_slot + duration_slots - 1
            if skip_weekends and (is_weekend_slot(probe.start_slot) or is_weekend_slot(last)):
                offset += 1
                continue
            if skip_lunch and task_spans_lunch_break(probe):
                offset += 1
                continue
            ranges.append(range(probe.start_slot, probe.start_slot + duration_slots))
            offset += 1
    return ranges


def find_first_free_slot(
    occupied: list[SlottedTask],
    duration_slots: int,
    total_slots: int,
    *,
    earliest_slot: int = 0,
    skip_weekends: bool = True,
    skip_lunch: bool = True,
) -> int | None:
    """Return the earliest start slot where a task of ``duration_slots`` fits, or None."""
    ranges = find_free_slot_ranges(
        occupied,
        duration_slots,
        total_slots,
        earliest_slot=earliest_slot,
        skip_weekends=skip_weekends,
        skip_lunch=skip_lunch,
    )
    return ranges[0].start if ranges else None
