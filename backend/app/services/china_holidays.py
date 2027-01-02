"""China statutory holiday & compensatory workday engine (GoalRoute 4.0 B9).

Provides official State Council holiday and weekend compensatory-workday
schedules for 2026 and 2027 (元旦、春节、清明节、劳动节、端午节、中秋节、国庆节),
with in-memory TTL caching and optional live refresh against the open-source
``NateScarlet/holiday-cn`` JSON dataset (4s timeout, ``follow_redirects=False``).

Network failures, timeouts, non-200 responses, or malformed payloads ALWAYS fall
back cleanly to the built-in schedule without raising HTTP 500.
"""

from __future__ import annotations

import threading
import time
from datetime import UTC, date, datetime, timedelta
from typing import Any, Literal

import httpx

from app.core.errors import ApiError
from app.services.cognitive_twin import resolve_user_zone

MIN_HOLIDAY_YEAR = 2020
MAX_HOLIDAY_YEAR = 2035
DEFAULT_HOLIDAY_YEAR = 2027

HOLIDAY_CN_PRIMARY_URL = (
    "https://fastly.jsdelivr.net/gh/NateScarlet/holiday-cn@master/{year}.json"
)
HOLIDAY_CN_BACKUP_URL = (
    "https://cdn.jsdelivr.net/gh/NateScarlet/holiday-cn@master/{year}.json"
)
HOLIDAY_FETCH_TIMEOUT_SECONDS = 4.0
HOLIDAY_CACHE_TTL_SECONDS = 6 * 3600
_MAX_HOLIDAY_PAYLOAD_BYTES = 512 * 1024
_MAX_HOLIDAY_DAYS_PER_YEAR = 366
_UPCOMING_WINDOW_DAYS = 90

HolidaySource = Literal["builtin_cn_2026_2027", "holiday_cn_live", "builtin_fallback"]

_WEEKDAY_ZH: tuple[str, ...] = ("周一", "周二", "周三", "周四", "周五", "周六", "周日")


def _build_day(date_str: str, name: str, is_off_day: bool) -> dict[str, Any]:
    return {"date": date_str, "name": name, "isOffDay": is_off_day}


def _expand_range(
    start_iso: str, end_iso: str, name: str, is_off_day: bool = True
) -> list[dict[str, Any]]:
    start = date.fromisoformat(start_iso)
    end = date.fromisoformat(end_iso)
    items: list[dict[str, Any]] = []
    cur = start
    while cur <= end:
        items.append(_build_day(cur.isoformat(), name, is_off_day))
        cur += timedelta(days=1)
    return items


# Official State Council schedules (国务院办公厅关于 2026 / 2027 年部分节假日安排的通知)
BUILTIN_CN_HOLIDAYS: dict[int, tuple[dict[str, Any], ...]] = {
    2026: tuple(
        sorted(
            [
                # 元旦: 1月1日-3日放假调休（3天），1月4日（周日）上班
                *_expand_range("2026-01-01", "2026-01-03", "元旦", True),
                _build_day("2026-01-04", "元旦", False),
                # 春节: 2月15日（腊月二十八）-2月23日（正月初七）放假调休（9天），2月14日（周六）、2月28日（周六）上班
                _build_day("2026-02-14", "春节", False),
                *_expand_range("2026-02-15", "2026-02-23", "春节", True),
                _build_day("2026-02-28", "春节", False),
                # 清明节: 4月4日-6日放假（3天）
                *_expand_range("2026-04-04", "2026-04-06", "清明节", True),
                # 劳动节: 5月1日-5日放假调休（5天），5月9日（周六）上班
                *_expand_range("2026-05-01", "2026-05-05", "劳动节", True),
                _build_day("2026-05-09", "劳动节", False),
                # 端午节: 6月19日-21日放假（3天）
                *_expand_range("2026-06-19", "2026-06-21", "端午节", True),
                # 国庆节前调休补班: 9月20日（周日）上班
                _build_day("2026-09-20", "国庆节", False),
                # 中秋节: 9月25日-27日放假（3天）
                *_expand_range("2026-09-25", "2026-09-27", "中秋节", True),
                # 国庆节: 10月1日-7日放假调休（7天），10月10日（周六）上班
                *_expand_range("2026-10-01", "2026-10-07", "国庆节", True),
                _build_day("2026-10-10", "国庆节", False),
            ],
            key=lambda item: str(item["date"]),
        )
    ),
    2027: tuple(
        sorted(
            [
                # 元旦: 1月1日（周五）-1月3日（周日）放假（3天，无调休）
                *_expand_range("2027-01-01", "2027-01-03", "元旦", True),
                # 春节: 2月5日（除夕，周五）-2月13日（正月初八，周六）放假调休（9天），1月31日（周日）、2月14日（周日）上班
                _build_day("2027-01-31", "春节", False),
                *_expand_range("2027-02-05", "2027-02-13", "春节", True),
                _build_day("2027-02-14", "春节", False),
                # 清明节: 4月3日（周六）-4月5日（周一）放假（3天，无调休）
                *_expand_range("2027-04-03", "2027-04-05", "清明节", True),
                # 劳动节: 5月1日（周六）-5月5日（周三）放假调休（5天），5月8日（周六）上班
                *_expand_range("2027-05-01", "2027-05-05", "劳动节", True),
                _build_day("2027-05-08", "劳动节", False),
                # 端午节: 6月9日（周三）放假（1天，无调休）
                _build_day("2027-06-09", "端午节", True),
                # 中秋节: 9月15日（周三）放假（1天，无调休）
                _build_day("2027-09-15", "中秋节", True),
                # 国庆节: 10月1日（周五）-10月7日（周四）放假调休（7天），9月26日（周日）、10月9日（周六）上班
                _build_day("2027-09-26", "国庆节", False),
                *_expand_range("2027-10-01", "2027-10-07", "国庆节", True),
                _build_day("2027-10-09", "国庆节", False),
            ],
            key=lambda item: str(item["date"]),
        )
    ),
}

_CACHE_LOCK = threading.Lock()
_HOLIDAY_CACHE: dict[int, tuple[float, HolidaySource, tuple[dict[str, Any], ...]]] = {}


def clear_holiday_cache() -> None:
    """Clear the in-memory holiday TTL cache (useful in unit tests)."""

    with _CACHE_LOCK:
        _HOLIDAY_CACHE.clear()


def _clone_days(days: tuple[dict[str, Any], ...] | list[dict[str, Any]]) -> list[dict[str, Any]]:
    return [
        {
            "date": str(item["date"]),
            "name": str(item["name"]),
            "isOffDay": bool(item["isOffDay"]),
        }
        for item in days
    ]


def _builtin_for_year(year: int) -> tuple[HolidaySource, list[dict[str, Any]]]:
    if year in BUILTIN_CN_HOLIDAYS:
        return "builtin_cn_2026_2027", _clone_days(BUILTIN_CN_HOLIDAYS[year])
    return "builtin_fallback", []


def _parse_holiday_cn_payload(raw_payload: Any, year: int) -> list[dict[str, Any]] | None:
    if not isinstance(raw_payload, dict):
        return None
    raw_days = raw_payload.get("days")
    if not isinstance(raw_days, list) or not raw_days or len(raw_days) > _MAX_HOLIDAY_DAYS_PER_YEAR:
        return None

    dedup: dict[str, dict[str, Any]] = {}
    for entry in raw_days:
        if not isinstance(entry, dict):
            return None
        raw_date = entry.get("date")
        raw_name = entry.get("name")
        raw_off = entry.get("isOffDay")
        if (
            not isinstance(raw_date, str)
            or not isinstance(raw_name, str)
            or not isinstance(raw_off, bool)
        ):
            return None
        clean_date_str = raw_date.strip()
        clean_name = raw_name.strip()
        if not clean_name or len(clean_name) > 64:
            return None
        try:
            parsed_date = date.fromisoformat(clean_date_str)
        except ValueError:
            return None
        if parsed_date.year != year:
            return None
        iso = parsed_date.isoformat()
        dedup[iso] = {"date": iso, "name": clean_name, "isOffDay": raw_off}

    if not dedup:
        return None
    return [dedup[key] for key in sorted(dedup)]


def _fetch_holiday_cn_live(year: int) -> list[dict[str, Any]] | None:
    headers = {
        "Accept": "application/json",
        "User-Agent": "GoalRoute-Holiday/4.0",
    }
    for template in (HOLIDAY_CN_PRIMARY_URL, HOLIDAY_CN_BACKUP_URL):
        url = template.format(year=year)
        try:
            response = httpx.get(
                url,
                headers=headers,
                timeout=HOLIDAY_FETCH_TIMEOUT_SECONDS,
                follow_redirects=False,
            )
            if response.status_code != 200:
                continue
            if len(response.content) > _MAX_HOLIDAY_PAYLOAD_BYTES:
                continue
            parsed = _parse_holiday_cn_payload(response.json(), year)
            if parsed is not None:
                return parsed
        except (httpx.HTTPError, TimeoutError, OSError, ValueError, TypeError, KeyError):
            continue
    return None


def _compute_off_day_span_lengths(days: list[dict[str, Any]]) -> dict[str, int]:
    """Map each off-day ISO date to the total contiguous length of its holiday break."""

    off_dates: list[date] = sorted(
        date.fromisoformat(str(item["date"]))
        for item in days
        if bool(item["isOffDay"])
    )
    span_by_iso: dict[str, int] = {}
    if not off_dates:
        return span_by_iso

    run: list[date] = [off_dates[0]]
    for current in off_dates[1:]:
        if (current - run[-1]).days == 1:
            run.append(current)
        else:
            for d in run:
                span_by_iso[d.isoformat()] = len(run)
            run = [current]
    for d in run:
        span_by_iso[d.isoformat()] = len(run)
    return span_by_iso


def _build_day_advice(
    *,
    entry_date: date,
    name: str,
    is_off_day: bool,
    days_until: int,
    span_length: int,
) -> str:
    weekday_label = _WEEKDAY_ZH[entry_date.weekday()]
    if not is_off_day:
        if days_until <= 7:
            return (
                f"{name}调休补班（{weekday_label}）：本周即将补班，请预留常规工作负荷，"
                "切勿将该周末排满整块冲刺任务。"
            )
        return (
            f"{name}调休补班（{weekday_label}）：周末需正常上班，建议按工作日配额排期，"
            "将高耗时任务分散至非补班时段。"
        )

    if span_length >= 5:
        if days_until <= 7:
            return (
                f"{name}长假连休（共 {span_length} 天，{weekday_label}）："
                "建议节前提前完成关键里程碑收口与交付备份，假期仅保留每日 15-30 分钟轻量复盘。"
            )
        return (
            f"{name}长假连休（共 {span_length} 天，{weekday_label}）："
            "长假前 2 个工作日建议提前收口，避免把硬截止任务压在节后首日造成积压。"
        )
    if span_length >= 2:
        return (
            f"{name}小长假（共 {span_length} 天，{weekday_label}）："
            "适合安排弹性推进或阶段复盘，尽量避免在假期最后一天集中堆砌硬截止任务。"
        )
    return (
        f"{name}单日法定休假（{weekday_label}）："
        "次日即恢复常规工作节奏，建议安排轻量巩固或卡片复习，保持连续性。"
    )


def _build_upcoming(
    days: list[dict[str, Any]],
    *,
    today: date,
) -> list[dict[str, Any]]:
    span_lengths = _compute_off_day_span_lengths(days)
    upcoming: list[dict[str, Any]] = []
    for item in days:
        iso = str(item["date"])
        entry_date = date.fromisoformat(iso)
        delta_days = (entry_date - today).days
        if delta_days < 0 or delta_days > _UPCOMING_WINDOW_DAYS:
            continue
        name = str(item["name"])
        is_off_day = bool(item["isOffDay"])
        span_len = span_lengths.get(iso, 1) if is_off_day else 0
        upcoming.append(
            {
                "date": iso,
                "name": name,
                "isOffDay": is_off_day,
                "daysUntil": delta_days,
                "advice": _build_day_advice(
                    entry_date=entry_date,
                    name=name,
                    is_off_day=is_off_day,
                    days_until=delta_days,
                    span_length=span_len,
                ),
            }
        )
    return upcoming


def get_china_holidays(
    year: int = DEFAULT_HOLIDAY_YEAR,
    *,
    refresh: bool = False,
    user_timezone: str | None = None,
    today: date | None = None,
) -> dict[str, Any]:
    """Return China statutory holidays, compensatory workdays, and 90-day advice."""

    if isinstance(year, bool) or not isinstance(year, int) or year < MIN_HOLIDAY_YEAR or year > MAX_HOLIDAY_YEAR:
        raise ApiError(
            422,
            "INVALID_REQUEST",
            f"year must be between {MIN_HOLIDAY_YEAR} and {MAX_HOLIDAY_YEAR}.",
        )

    now_mono = time.monotonic()
    source: HolidaySource
    days: list[dict[str, Any]]

    if refresh:
        live_days = _fetch_holiday_cn_live(year)
        if live_days is not None:
            source = "holiday_cn_live"
            days = live_days
            with _CACHE_LOCK:
                _HOLIDAY_CACHE[year] = (
                    now_mono + HOLIDAY_CACHE_TTL_SECONDS,
                    source,
                    tuple(dict(item) for item in live_days),
                )
        else:
            source, days = _builtin_for_year(year)
    else:
        cached: tuple[float, HolidaySource, tuple[dict[str, Any], ...]] | None = None
        with _CACHE_LOCK:
            entry = _HOLIDAY_CACHE.get(year)
            if entry is not None and entry[0] > now_mono:
                cached = entry
        if cached is not None:
            source = cached[1]
            days = _clone_days(cached[2])
        else:
            source, days = _builtin_for_year(year)

    if today is None:
        zone = resolve_user_zone(user_timezone)
        resolved_today = datetime.now(UTC).astimezone(zone).date()
    else:
        resolved_today = today

    upcoming = _build_upcoming(days, today=resolved_today)
    return {
        "year": year,
        "source": source,
        "days": days,
        "upcoming": upcoming,
    }


__all__ = [
    "BUILTIN_CN_HOLIDAYS",
    "DEFAULT_HOLIDAY_YEAR",
    "HOLIDAY_CACHE_TTL_SECONDS",
    "HOLIDAY_CN_BACKUP_URL",
    "HOLIDAY_CN_PRIMARY_URL",
    "HOLIDAY_FETCH_TIMEOUT_SECONDS",
    "MAX_HOLIDAY_YEAR",
    "MIN_HOLIDAY_YEAR",
    "HolidaySource",
    "clear_holiday_cache",
    "get_china_holidays",
]
