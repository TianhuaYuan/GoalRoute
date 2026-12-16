# Copied from HKUDS/nanobot (MIT)，nanobot/cron/service.py（``_compute_next_run`` / ``_resume_next_run`` 的 at / every 分支
#   与 cron 分支的时区基准时间），以及 SenseTime-FVG/sensenova-claw (MIT)，kernel/scheduler/scheduler.py（``_croniter_next_ms``：
#   tz 为 None 时用系统本地时区）。
# 然后按 GoalRoute 适配：croniter 不是 GoalRoute 依赖，改用标准库实现 5 段 cron（分 时 日 月 周）求下一次触发；
# 支持 ``*``、``*/n``、``a``、``a-b``、``a,b``、``a-b/n`` 与周字段 0-7（0 与 7 均为周日）。
"""定时计算：at / every / cron 的下一次触发时间。"""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from typing import Any
from zoneinfo import ZoneInfo

from app.services.channels.triggers.models import CronSchedule

_FIELD_RANGES: tuple[tuple[int, int], ...] = ((0, 59), (0, 23), (1, 31), (1, 12), (0, 7))
_DOW_NAMES = {"sun": 0, "mon": 1, "tue": 2, "wed": 3, "thu": 4, "fri": 5, "sat": 6}
_MONTH_NAMES = {"jan": 1, "feb": 2, "mar": 3, "apr": 4, "may": 5, "jun": 6, "jul": 7, "aug": 8, "sep": 9, "oct": 10,
                "nov": 11, "dec": 12}


class CronSyntaxError(ValueError):
    """cron 表达式非法。"""


def _parse_atom(atom: str, index: int) -> set[int]:
    low, high = _FIELD_RANGES[index]
    atom_raw = atom
    step = 1
    if "/" in atom:
        atom, step_raw = atom.split("/", 1)
        if not step_raw.isdigit() or int(step_raw) < 1:
            raise CronSyntaxError(f"invalid step {step_raw!r}")
        step = int(step_raw)
    names = _DOW_NAMES if index == 4 else _MONTH_NAMES if index == 3 else {}

    def to_int(token: str, default: int | None) -> int:
        token = token.strip()
        if not token:
            if default is None:
                raise CronSyntaxError(f"empty bound in field #{index}")
            return default
        value = names.get(token.lower())
        return value if value is not None else int(token)

    spans: list[range] = []
    if atom in ("*", ""):
        spans = [range(low, high + 1)]
    elif "-" in atom and "/" not in atom:
        a, b = atom.split("-", 1)
        start, end = to_int(a, low), to_int(b, high)
        if start > end:  # 跨午夜 / 跨周区间，例如 22-2
            spans = [range(start, high + 1), range(low, end + 1)]
        else:
            spans = [range(start, end + 1)]
    else:
        start = to_int(atom, None)
        if "/" in atom_raw:
            # ``a/n`` 等价于 ``a-high/n``（croniter 语义）；``*/n`` 已在上面处理。
            spans = [range(start, high + 1)]
        else:
            spans = [range(start, start + 1)]

    values: set[int] = set()
    for span in spans:
        for value in span:
            if low <= value <= high and (value - span.start) % step == 0:
                values.add(value)
    if index == 4 and 7 in values:
        values.discard(7)  # 周字段 0 与 7 均为周日
        values.add(0)
    if not values:
        raise CronSyntaxError(f"empty field #{index}")
    return values


def parse_cron(expr: str) -> tuple[set[int], set[int], set[int], set[int], set[int]]:
    """解析 5 段 cron 表达式。"""
    fields = expr.split()
    if len(fields) != 5:
        raise CronSyntaxError(f"cron expression must have 5 fields, got {len(fields)}")
    try:
        parsed = tuple(_parse_atom(f, i) for i, f in enumerate(fields))
    except ValueError as exc:
        if isinstance(exc, CronSyntaxError):
            raise
        raise CronSyntaxError(f"invalid cron expression {expr!r}: {exc}") from None
    minutes, hours, dom, month, dow = parsed
    return minutes, hours, dom, month, dow


def _dom_dow_match(day: datetime, dom: set[int], dow: set[int], dom_star: bool, dow_star: bool) -> bool:
    """Vixie cron 语义：日与周均为 ``*`` 时取交集，否则任一命中即可。"""
    dom_hit = day.day in dom
    dow_hit = (day.weekday() + 1) % 7 in dow  # Python Monday=0 → cron Sunday=0
    if dom_star and dow_star:
        return dom_hit and dow_hit
    if dom_star:
        return dow_hit
    if dow_star:
        return dom_hit
    return dom_hit or dow_hit


def next_cron_run(expr: str, base: datetime) -> datetime | None:
    """从 ``base``（已含时区）之后的第一分钟开始逐分钟扫描，返回下一次触发时间；366 天内无解返回 ``None``。"""
    minutes, hours, dom, month, dow = parse_cron(expr)
    dom_star = expr.split()[2] == "*"
    dow_star = expr.split()[4] == "*"
    cursor = base.replace(second=0, microsecond=0) + timedelta(minutes=1)
    limit = base + timedelta(days=366)
    while cursor <= limit:
        if cursor.month not in month:
            # 跳到下一个月份的第一天 00:00
            year, month_idx = (cursor.year + 1, 1) if cursor.month == 12 else (cursor.year, cursor.month + 1)
            cursor = cursor.replace(year=year, month=month_idx, day=1, hour=0, minute=0)
            continue
        if not _dom_dow_match(cursor, dom, dow, dom_star, dow_star):
            cursor = (cursor + timedelta(days=1)).replace(hour=0, minute=0)
            continue
        if cursor.hour not in hours:
            cursor = (cursor + timedelta(hours=1)).replace(minute=0)
            continue
        if cursor.minute not in minutes:
            cursor += timedelta(minutes=1)
            continue
        return cursor
    return None


def resolve_tz(tz: str | None):
    """Copied from sensenova-claw：指定时区非法时回退本地时区；None 表示本地时区。"""
    if tz:
        try:
            return ZoneInfo(tz)
        except Exception:  # noqa: BLE001 - zoneinfo 对任何非法名都抛异常
            pass
    return datetime.now().astimezone().tzinfo


def compute_next_run(schedule: CronSchedule, now_ms: int) -> int | None:
    """Copied from nanobot ``_compute_next_run``，用标准库 cron 替换 croniter。"""
    if schedule.kind == "at":
        return schedule.at_ms if schedule.at_ms and schedule.at_ms > now_ms else None

    if schedule.kind == "every":
        if not schedule.every_ms or schedule.every_ms <= 0:
            return None
        return now_ms + schedule.every_ms

    if schedule.kind == "cron" and schedule.expr:
        try:
            tz = resolve_tz(schedule.tz)
            base_dt = datetime.fromtimestamp(now_ms / 1000, tz=tz)
            next_dt = next_cron_run(schedule.expr, base_dt)
            if next_dt is None:
                return None
            return int(next_dt.timestamp() * 1000)
        except (CronSyntaxError, OverflowError, ValueError):
            return None

    return None


def resume_next_run(schedule: CronSchedule, persisted_ms: int | None, now_ms: int) -> int | None:
    """重载后的下次运行时间，保留尚未到期的间隔任务（Copied from nanobot ``_resume_next_run``）。

    ``every`` 任务相对上一次运行计时；若每次启动都从 ``now`` 重算，网关每重启一次任务就推迟一个完整间隔。
    """
    if (
        schedule.kind == "every"
        and schedule.every_ms
        and schedule.every_ms > 0
        and persisted_ms is not None
        and now_ms < persisted_ms <= now_ms + schedule.every_ms
    ):
        return persisted_ms
    return compute_next_run(schedule, now_ms)


def schedule_from_trigger_config(config: Any) -> CronSchedule:
    """从 ``TriggerConfig``（duck typing）得到 ``CronSchedule``。"""
    if getattr(config, "at_ms", None) is not None:
        return CronSchedule(kind="at", at_ms=int(config.at_ms))
    if getattr(config, "every", None):
        from app.services.channels.triggers.models import parse_duration_ms

        return CronSchedule(kind="every", every_ms=parse_duration_ms(str(config.every)))
    expr = getattr(config, "cron", None)
    if not expr:
        raise CronSyntaxError("schedule trigger requires cron / every / at_ms")
    return CronSchedule(kind="cron", expr=str(expr), tz=getattr(config, "timezone", None))


def utc_now_ms() -> int:
    return int(datetime.now(UTC).timestamp() * 1000)


__all__ = [
    "CronSyntaxError",
    "compute_next_run",
    "next_cron_run",
    "parse_cron",
    "resolve_tz",
    "resume_next_run",
    "schedule_from_trigger_config",
    "utc_now_ms",
]
