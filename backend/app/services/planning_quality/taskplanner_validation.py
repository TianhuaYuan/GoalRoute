# Copied from bconti123/ai-taskplanner (MIT)，src/lib/tasks/validation.ts，然后按 GoalRoute 适配。
"""服务端统一校验层：任务创建 / 更新请求的字段级解析（纯函数）。

TypeScript 的 `{ ok: true, data } | { ok: false, error }` 改为 Pydantic v2 的
ValidationOk[T] / ValidationErr；字段顺序、默认值与限制（标题 120、描述 1000、
优先级 0-10、预估 1-1440 分钟、标签最多 8 个且每个 <=32 字符）原样保留。
"""
from __future__ import annotations

from datetime import date, datetime
from typing import Any, Generic, Literal, TypeVar

from pydantic import BaseModel, ConfigDict, Field

TaskStatus = Literal["PENDING", "IN_PROGRESS", "BLOCKED", "DONE"]
TASK_STATUSES: tuple[TaskStatus, ...] = ("PENDING", "IN_PROGRESS", "BLOCKED", "DONE")

TITLE_MAX_LEN = 120
DESCRIPTION_MAX_LEN = 1000
PRIORITY_MIN, PRIORITY_MAX = 0, 10
ESTIMATE_MIN, ESTIMATE_MAX = 1, 1440
TAGS_MAX_COUNT, TAG_MAX_LEN = 8, 32

T = TypeVar("T")


class ValidationOk(BaseModel, Generic[T]):
    """校验通过，携带归一化后的数据。"""

    model_config = ConfigDict(extra="forbid", frozen=True)
    ok: Literal[True] = True
    data: T


class ValidationErr(BaseModel):
    """校验失败，携带给用户看的错误文案。"""

    model_config = ConfigDict(extra="forbid", frozen=True)
    ok: Literal[False] = False
    error: str


ValidationResult = ValidationOk[T] | ValidationErr


class CreateTaskInput(BaseModel):
    """创建任务的归一化输入。"""

    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    title: str = Field(min_length=1, max_length=TITLE_MAX_LEN)
    description: str | None = Field(default=None, max_length=DESCRIPTION_MAX_LEN)
    priority: int = Field(default=0, ge=PRIORITY_MIN, le=PRIORITY_MAX)
    due_date: date | None = None
    estimated_minutes: int | None = Field(default=None, ge=ESTIMATE_MIN, le=ESTIMATE_MAX)
    tags: list[str] = Field(default_factory=list, max_length=TAGS_MAX_COUNT)


class UpdateTaskInput(BaseModel):
    """更新任务：只包含请求里出现的字段；status 为空表示未传。"""

    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    title: str | None = Field(default=None, min_length=1, max_length=TITLE_MAX_LEN)
    description: str | None = Field(default=None, max_length=DESCRIPTION_MAX_LEN)
    priority: int | None = Field(default=None, ge=PRIORITY_MIN, le=PRIORITY_MAX)
    due_date: date | None = None
    estimated_minutes: int | None = Field(default=None, ge=ESTIMATE_MIN, le=ESTIMATE_MAX)
    tags: list[str] | None = Field(default=None, max_length=TAGS_MAX_COUNT)
    status: TaskStatus | None = None
    provided_fields: frozenset[str] = frozenset()

    def is_provided(self, field: str) -> bool:
        return field in self.provided_fields


def _is_object(value: object) -> bool:
    return isinstance(value, dict)


def parse_title(value: object) -> ValidationResult[str]:
    if not isinstance(value, str):
        return ValidationErr(error="标题为必填项。")
    title = value.strip()
    if not title:
        return ValidationErr(error="标题为必填项。")
    if len(title) > TITLE_MAX_LEN:
        return ValidationErr(error=f"标题最多 {TITLE_MAX_LEN} 个字符。")
    return ValidationOk(data=title)


def parse_description(value: object) -> ValidationResult[str | None]:
    if value is None or value == "":
        return ValidationOk(data=None)
    if not isinstance(value, str):
        return ValidationErr(error="描述必须是文本。")
    description = value.strip()
    if len(description) > DESCRIPTION_MAX_LEN:
        return ValidationErr(error=f"描述最多 {DESCRIPTION_MAX_LEN} 个字符。")
    return ValidationOk(data=description or None)


def parse_priority(value: object) -> ValidationResult[int]:
    if value is None or value == "":
        return ValidationOk(data=0)
    # bool 是 int 的子类，但 true/false 不是合法的优先级。
    if isinstance(value, bool) or not isinstance(value, int):
        return ValidationErr(error=f"优先级必须是 {PRIORITY_MIN} 到 {PRIORITY_MAX} 之间的整数。")
    if value < PRIORITY_MIN or value > PRIORITY_MAX:
        return ValidationErr(error=f"优先级必须介于 {PRIORITY_MIN} 和 {PRIORITY_MAX} 之间。")
    return ValidationOk(data=value)


def parse_due_date(value: object) -> ValidationResult[date | None]:
    if value is None or value == "":
        return ValidationOk(data=None)
    if not isinstance(value, str):
        return ValidationErr(error="截止日期必须是 ISO 日期字符串。")
    try:
        parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError:
        return ValidationErr(error="截止日期必须是合法日期。")
    return ValidationOk(data=parsed.date())


def parse_estimated_minutes(value: object) -> ValidationResult[int | None]:
    if value is None or value == "":
        return ValidationOk(data=None)
    if isinstance(value, bool) or not isinstance(value, int):
        return ValidationErr(error="预估时长必须是以分钟为单位的整数。")
    if value < ESTIMATE_MIN or value > ESTIMATE_MAX:
        return ValidationErr(error=f"预估时长必须介于 {ESTIMATE_MIN} 和 {ESTIMATE_MAX} 分钟之间。")
    return ValidationOk(data=value)


def parse_tags(value: object) -> ValidationResult[list[str]]:
    if value is None or value == "":
        return ValidationOk(data=[])
    raw_tags: list[str] | None = None
    if isinstance(value, str):
        raw_tags = value.split(",")
    elif isinstance(value, list):
        raw_tags = [item for item in value if isinstance(item, str)]
    if raw_tags is None:
        return ValidationErr(error="标签必须是用逗号分隔的字符串或字符串列表。")
    tags = [t.strip().lower() for t in raw_tags]
    tags = [t for t in tags if t][:TAGS_MAX_COUNT]
    if any(len(tag) > TAG_MAX_LEN for tag in tags):
        return ValidationErr(error=f"每个标签最多 {TAG_MAX_LEN} 个字符。")
    return ValidationOk(data=list(dict.fromkeys(tags)))


def parse_task_status(value: object) -> ValidationResult[TaskStatus]:
    if not isinstance(value, str):
        return ValidationErr(error="状态必须是合法的任务状态。")
    status = value.upper()
    if status not in TASK_STATUSES:
        return ValidationErr(error="状态必须是 PENDING、IN_PROGRESS、BLOCKED 或 DONE。")
    return ValidationOk(data=status)  # type: ignore[arg-type]


def parse_create_task_input(body: object) -> ValidationResult[CreateTaskInput]:
    """逐字段校验，第一个失败即返回（与源实现顺序一致）。"""
    if not _is_object(body):
        return ValidationErr(error="请求体必须是对象。")
    assert isinstance(body, dict)
    title = parse_title(body.get("title"))
    if not title.ok:
        return title
    description = parse_description(body.get("description"))
    if not description.ok:
        return description
    priority = parse_priority(body.get("priority"))
    if not priority.ok:
        return priority
    due_date = parse_due_date(body.get("dueDate"))
    if not due_date.ok:
        return due_date
    estimated_minutes = parse_estimated_minutes(body.get("estimatedMinutes"))
    if not estimated_minutes.ok:
        return estimated_minutes
    tags = parse_tags(body.get("tags"))
    if not tags.ok:
        return tags
    return ValidationOk(
        data=CreateTaskInput(
            title=title.data,
            description=description.data,
            priority=priority.data,
            due_date=due_date.data,
            estimated_minutes=estimated_minutes.data,
            tags=tags.data,
        )
    )


_UPDATE_PARSERS = {
    "title": parse_title,
    "description": parse_description,
    "priority": parse_priority,
    "dueDate": parse_due_date,
    "estimatedMinutes": parse_estimated_minutes,
    "tags": parse_tags,
    "status": parse_task_status,
}
_UPDATE_FIELDS = {
    "title": "title",
    "description": "description",
    "priority": "priority",
    "dueDate": "due_date",
    "estimatedMinutes": "estimated_minutes",
    "tags": "tags",
    "status": "status",
}


def parse_update_task_input(body: object) -> ValidationResult[UpdateTaskInput]:
    """部分更新：只解析请求里出现的字段，至少要有一个字段。"""
    if not _is_object(body):
        return ValidationErr(error="请求体必须是对象。")
    assert isinstance(body, dict)
    values: dict[str, Any] = {}
    provided: set[str] = set()
    for key, parser in _UPDATE_PARSERS.items():
        if key not in body:
            continue
        parsed = parser(body[key])
        if not parsed.ok:
            return parsed
        values[_UPDATE_FIELDS[key]] = parsed.data
        provided.add(_UPDATE_FIELDS[key])
    if not values:
        return ValidationErr(error="至少需要提供一个要更新的任务字段。")
    return ValidationOk(
        data=UpdateTaskInput.model_validate({**values, "provided_fields": frozenset(provided)})
    )


def completed_at_for_status(status: TaskStatus, existing_completed_at: datetime | None, now: datetime) -> datetime | None:
    """tasks/[id]/route.ts：状态为 DONE 时补 completedAt，否则清空。"""
    if status == "DONE":
        return existing_completed_at or now
    return None
