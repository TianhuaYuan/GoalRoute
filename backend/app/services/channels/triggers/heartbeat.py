# Copied from CreamyLong/quill (Apache-2.0)，backend/packages/harness/quill/scheduling/heartbeat_config.ts（``HeartbeatConfig`` /
#   ``defaultHeartbeatConfig`` / ``buildHeartbeatConfig`` 的 active_hours 免打扰时段字段）与 scheduling/heartbeat.ts
#   （``MonitorScratch`` / ``HEARTBEAT_PROMPT`` / ``NO_REPLY`` / ``isInActiveHours`` 含跨午夜窗口 / ``HeartbeatManager`` 的
#   ``shouldSuppress`` 连续 NO_REPLY 抑制与 ``recordTurn``）；
#   以及 HKUDS/nanobot (MIT)，nanobot/cli/gateway_runtime.py（``_heartbeat_has_active_tasks``：解析 HEARTBEAT.md 的
#   Active Tasks 段；``_pick_heartbeat_target_from_sessions``：挑选投递目标）。
# 然后按 GoalRoute 适配：TypeScript → Python；``now.getHours()`` 改为按 ``timezone`` 计算（源码注明生产应使用配置时区）。
"""主动心跳：免打扰时段、NO_REPLY 回执与监控清单。"""

from __future__ import annotations

import random
import string
from datetime import UTC, datetime
from typing import Any
from zoneinfo import ZoneInfo

from pydantic import BaseModel, Field, field_validator

HEARTBEAT_PROMPT = (
    "Follow the heartbeat monitor scratch when provided. "
    "Recurring tasks are automations; create or change their schedules with the "
    "automations tool, not heartbeat scratch. Do not infer or repeat old tasks "
    "from prior chats. If nothing needs attention, reply NO_REPLY."
)
NO_REPLY = "NO_REPLY"


class HeartbeatConfig(BaseModel):
    """心跳配置（Copied from quill ``HeartbeatConfig``）。"""

    enabled: bool = False
    cadence_minutes: int = Field(default=30, ge=1)
    use_cheaper_model: bool = True
    active_hours_start: int | None = Field(default=None, ge=0, le=23)
    active_hours_end: int | None = Field(default=None, ge=0, le=23)
    timezone: str = "UTC"
    isolated_session: bool = True
    light_context: bool = True
    delivery: str = "owner"  # "owner" | "last" | "none"
    max_consecutive_no_reply: int | None = None

    @field_validator("timezone")
    @classmethod
    def _tz_known(cls, value: str) -> str:
        try:
            ZoneInfo(value)
        except Exception:  # noqa: BLE001 - zoneinfo 对任何非法名都抛异常
            return "UTC"
        return value


def build_heartbeat_config(raw: dict[str, Any] | None = None) -> HeartbeatConfig:
    """Copied from quill ``buildHeartbeatConfig``：缺省值 + 部分覆盖。"""
    raw = raw or {}
    return HeartbeatConfig.model_validate(raw)


def is_in_active_hours(config: HeartbeatConfig, now: datetime | None = None) -> bool:
    """当前时间是否处于活跃时段；两端为 None 表示全天活跃，支持跨午夜窗口（Copied from quill ``isInActiveHours``）。"""
    if config.active_hours_start is None or config.active_hours_end is None:
        return True
    current = now or datetime.now(UTC)
    if current.tzinfo is None:
        current = current.replace(tzinfo=UTC)
    hour = current.astimezone(ZoneInfo(config.timezone)).hour
    start, end = config.active_hours_start, config.active_hours_end
    if start <= end:
        return start <= hour < end
    # 跨午夜窗口（例如 22:00–06:00）
    return hour >= start or hour < end


class ScratchEntry(BaseModel):
    id: str
    text: str
    active: bool = True
    created_at: str = Field(default_factory=lambda: datetime.now(UTC).isoformat())


class MonitorScratch(BaseModel):
    """监控清单（Copied from quill ``MonitorScratch``）。"""

    agent_id: str
    entries: list[ScratchEntry] = Field(default_factory=list)
    last_heartbeat_at: str | None = None
    consecutive_no_reply: int = 0
    version: int = 0


def _scratch_id() -> str:
    suffix = "".join(random.choice(string.ascii_lowercase + string.digits) for _ in range(6))
    return f"scratch_{int(datetime.now(UTC).timestamp() * 1000)}_{suffix}"


class HeartbeatManager:
    """Copied from quill ``HeartbeatManager``：持有监控清单并决定“是否该触发”。"""

    def __init__(self, agent_id: str, config: HeartbeatConfig | None = None) -> None:
        self.config = config or HeartbeatConfig()
        self._scratch = MonitorScratch(agent_id=agent_id)

    @property
    def scratch(self) -> MonitorScratch:
        return self._scratch

    def is_active(self, now: datetime | None = None) -> bool:
        return self.config.enabled and is_in_active_hours(self.config, now)

    def should_suppress(self) -> bool:
        if self.config.max_consecutive_no_reply is None:
            return False
        return self._scratch.consecutive_no_reply >= self.config.max_consecutive_no_reply

    def add_entry(self, text: str) -> ScratchEntry:
        entry = ScratchEntry(id=_scratch_id(), text=text)
        self._scratch.entries.append(entry)
        self._scratch.version += 1
        return entry

    def dismiss_entry(self, entry_id: str) -> bool:
        for entry in self._scratch.entries:
            if entry.id == entry_id:
                entry.active = False
                self._scratch.version += 1
                return True
        return False

    def record_turn(self, *, alerted: bool, response: str) -> None:
        is_no_reply = not alerted or response.strip() == NO_REPLY
        self._scratch.last_heartbeat_at = datetime.now(UTC).isoformat()
        self._scratch.consecutive_no_reply = self._scratch.consecutive_no_reply + 1 if is_no_reply else 0
        self._scratch.version += 1

    def build_prompt(self) -> str:
        active = [e for e in self._scratch.entries if e.active]
        if not active:
            return HEARTBEAT_PROMPT
        scratch = "\n".join(f"{i + 1}. {e.text}" for i, e in enumerate(active))
        return f"{HEARTBEAT_PROMPT}\n\n<heartbeat-monitor-scratch>\n{scratch}\n</heartbeat-monitor-scratch>"


# --- nanobot：HEARTBEAT.md 解析与投递目标 ---


def heartbeat_has_active_tasks(content: str) -> bool:
    """HEARTBEAT.md 的 ``## Active Tasks`` 段下是否有非注释、非标题内容（Copied from nanobot）。"""
    in_comment = False
    in_active_section = False
    for line in content.splitlines():
        stripped = line.strip()
        if in_comment:
            if "-->" in stripped:
                in_comment = False
            continue
        if not stripped or stripped.startswith("#"):
            if stripped.startswith("##") and not stripped.startswith("###"):
                heading = stripped.lstrip("#").strip().lower()
                in_active_section = heading.startswith("active tasks")
            continue
        if stripped.startswith("<!--"):
            if "-->" not in stripped[4:]:
                in_comment = True
            continue
        if in_active_section is False:
            continue
        return True
    return False


def pick_heartbeat_target_from_sessions(
    *,
    enabled_channels: list[str] | tuple[str, ...] | set[str],
    sessions: list[dict[str, Any]],
    archived_keys: list[str] | tuple[str, ...] | set[str],
) -> tuple[str, str]:
    """选择心跳投递目标：跳过已归档、cli / system 会话，返回第一个启用通道的 ``(channel, chat_id)``（Copied from nanobot）。"""
    enabled = set(enabled_channels)
    archived = set(archived_keys)
    for item in sessions:
        key = item.get("key") or ""
        if key in archived:
            continue
        if ":" not in key:
            continue
        channel, chat_id = key.split(":", 1)
        if channel in {"cli", "system"}:
            continue
        if channel in enabled and chat_id:
            return channel, chat_id
    return "cli", "direct"


__all__ = [
    "HEARTBEAT_PROMPT",
    "NO_REPLY",
    "HeartbeatConfig",
    "HeartbeatManager",
    "MonitorScratch",
    "ScratchEntry",
    "build_heartbeat_config",
    "heartbeat_has_active_tasks",
    "is_in_active_hours",
    "pick_heartbeat_target_from_sessions",
]
