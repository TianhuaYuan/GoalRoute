# Copied from bconti123/ai-taskplanner (MIT)，src/lib/audit.ts + prisma/schema.prisma model AuditLog + src/app/api/tasks/[id]/route.ts:52-58,84-90，然后按 GoalRoute 适配。
"""审计轨迹：AuditLog 结构与摘要生成（纯函数）。

Prisma 写入被抽掉，保留：
- AuditEntry 与 AuditLog 表字段一一对应（user_id / action / entity_type / entity_id / summary / metadata）。
- writeAuditLog 调用点使用的 action 命名与 summary 句式。
新增 diff_entity_changes 用于把“改了什么”写进 metadata。
"""

from datetime import datetime, timezone
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field

AuditAction = Literal["TASK_CREATED", "TASK_UPDATED", "TASK_DELETED"]
AUDIT_ACTIONS: tuple[AuditAction, ...] = ("TASK_CREATED", "TASK_UPDATED", "TASK_DELETED")

AuditSource = Literal["ui", "chat", "api", "eval"]


class AuditEntry(BaseModel):
    """一条审计记录；metadata 对应 Prisma 的 Json? 列。"""

    model_config = ConfigDict(extra="forbid")
    user_id: str = Field(min_length=1)
    action: str = Field(min_length=1)
    entity_type: str = Field(min_length=1)
    entity_id: str | None = None
    summary: str = Field(min_length=1)
    metadata: dict[str, Any] = Field(default_factory=dict)
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))

    def to_row(self) -> dict[str, Any]:
        """与 AuditLog 表列一一对应的字典（created_at 为 ISO 字符串）。"""
        return {
            "user_id": self.user_id,
            "action": self.action,
            "entity_type": self.entity_type,
            "entity_id": self.entity_id,
            "summary": self.summary,
            "metadata": self.metadata,
            "created_at": self.created_at.isoformat(),
        }


_SOURCE_LABELS: dict[str, str] = {"ui": "面板", "chat": "对话", "api": "接口", "eval": "评测"}


def build_audit_summary(
    action: AuditAction, title: str, *, source: AuditSource = "ui"
) -> str:
    """与路由中的 summary 句式一致：`Updated task "X" from the dashboard.`（中文化）。"""
    where = _SOURCE_LABELS.get(source, source)
    if action == "TASK_CREATED":
        return f"从{where}创建了任务“{title}”。"
    if action == "TASK_UPDATED":
        return f"从{where}更新了任务“{title}”。"
    return f"从{where}删除了任务“{title}”。"


def build_task_audit_entry(
    *,
    user_id: str,
    action: AuditAction,
    task_id: str,
    title: str,
    status: str,
    source: AuditSource = "ui",
    extra_metadata: dict[str, Any] | None = None,
) -> AuditEntry:
    """writeAuditLog 调用点的等价物：source + status 进 metadata。"""
    metadata: dict[str, Any] = {"source": source, "status": status}
    if extra_metadata:
        metadata.update(extra_metadata)
    return AuditEntry(
        user_id=user_id,
        action=action,
        entity_type="Task",
        entity_id=task_id,
        summary=build_audit_summary(action, title, source=source),
        metadata=metadata,
    )


class FieldChange(BaseModel):
    """一个字段的前后值。"""

    model_config = ConfigDict(extra="forbid")
    field: str
    before: Any = None
    after: Any = None


class EntityDiff(BaseModel):
    """实体变更差异；changed 为空表示没有实际变化。"""

    model_config = ConfigDict(extra="forbid")
    entity_id: str
    changed: list[FieldChange]

    @property
    def has_changes(self) -> bool:
        return bool(self.changed)

    def to_metadata(self) -> dict[str, Any]:
        return {"changes": {c.field: {"before": c.before, "after": c.after} for c in self.changed}}


def diff_entity_changes(entity_id: str, before: dict[str, Any], after: dict[str, Any]) -> EntityDiff:
    """比较前后快照，列出值发生变化的字段（GoalRoute 新增，用于审计 metadata）。"""
    changed = [
        FieldChange(field=key, before=before.get(key), after=after.get(key))
        for key in sorted(set(before) | set(after))
        if before.get(key) != after.get(key)
    ]
    return EntityDiff(entity_id=entity_id, changed=changed)


def filter_audit_entries(
    entries: list[AuditEntry],
    *,
    user_id: str | None = None,
    action: str | None = None,
    entity_type: str | None = None,
) -> list[AuditEntry]:
    """按用户 / 动作 / 实体类型筛选审计记录（对应 GET /api/audit 的查询参数）。"""
    return [
        e
        for e in entries
        if (user_id is None or e.user_id == user_id)
        and (action is None or e.action == action)
        and (entity_type is None or e.entity_type == entity_type)
    ]
