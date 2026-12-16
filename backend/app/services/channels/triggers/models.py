# Copied from ownpilot/OwnPilot (MIT)，packages/ui/src/api/types/triggers.ts（``Trigger`` / ``TriggerConfig`` / ``TriggerAction`` /
#   ``TriggerHistoryEntry`` 的四类触发器与动作字段）；
#   SenseTime-FVG/sensenova-claw (MIT)，sensenova_claw/kernel/proactive/models.py（``parse_duration_ms`` / ``TimeTrigger`` /
#   ``EventTrigger`` / ``JobState`` / ``SafetyConfig``）与 kernel/proactive/triggers.py（``is_event_match`` / ``should_debounce``）；
#   HKUDS/nanobot (MIT)，nanobot/cron/types.py（``CronSchedule`` 的 at / every / cron 三种形态）。
# 然后按 GoalRoute 适配：TypeScript interface → Pydantic v2；动作类型收敛为 GoalRoute 的 chat / notification / goal_check /
#   memory_summary；去掉 preRun 沙箱脚本（宿主不执行用户代码）。
"""触发器数据模型与事件匹配纯函数。"""

from __future__ import annotations

import re
import time
from typing import Any, Literal

from pydantic import BaseModel, Field, model_validator

TriggerKind = Literal["schedule", "event", "condition", "webhook"]

ConditionName = Literal[
    "stale_goals", "upcoming_deadline", "low_progress", "no_activity", "memory_threshold",
]

TriggerActionType = Literal["chat", "notification", "goal_check", "memory_summary"]


def parse_duration_ms(s: str) -> int:
    """将时间字符串解析为毫秒数，支持 s/m/h/d 单位（Copied from sensenova-claw）。"""
    match = re.fullmatch(r"(\d+)([smhd])", s.strip())
    if not match:
        raise ValueError(f"无法解析时间字符串: {s!r}，支持格式如 '5m', '1h', '30s', '2d'")
    value, unit = int(match.group(1)), match.group(2)
    multipliers = {"s": 1_000, "m": 60_000, "h": 3_600_000, "d": 86_400_000}
    return value * multipliers[unit]


class CronSchedule(BaseModel):
    """定时定义（Copied from nanobot ``CronSchedule``）：at（一次性）/ every（间隔）/ cron（表达式）。"""

    kind: Literal["at", "every", "cron"]
    at_ms: int | None = None
    every_ms: int | None = None
    expr: str | None = None
    tz: str | None = None

    @model_validator(mode="after")
    def _check(self) -> CronSchedule:
        # Copied from nanobot ``_validate_schedule_for_add``。
        if self.tz and self.kind != "cron":
            raise ValueError("tz can only be used with cron schedules")
        if self.kind == "every" and (self.every_ms is None or self.every_ms <= 0):
            raise ValueError("every schedule requires a positive 'every_ms'")
        if self.kind == "cron" and not (self.expr and self.expr.strip()):
            raise ValueError("cron schedule requires a non-empty 'expr'")
        if self.kind == "at" and self.at_ms is None:
            raise ValueError("at schedule requires 'at_ms'")
        return self


class TriggerConfig(BaseModel):
    """触发器配置（Copied from OwnPilot ``TriggerConfig``，字段按四类触发器共用）。"""

    cron: str | None = None
    every: str | None = None  # sensenova-claw 风格：'5m' / '1h'
    at_ms: int | None = None  # nanobot 风格：一次性时间戳
    timezone: str | None = None
    eventType: str | None = None  # OwnPilot 原字段名
    event_type: str | None = None
    condition: ConditionName | None = None
    threshold: int | None = None
    checkInterval: int = 60  # 条件触发最小重检间隔（分钟），OwnPilot 默认 60
    filters: dict[str, Any] | None = None
    exclude_payload: dict[str, Any] | None = None  # 排除匹配：防止自触发（sensenova-claw）
    debounce_ms: int = 5000
    webhookPath: str | None = None
    secret_env: str | None = None  # webhook 共享密钥的环境变量名；未配置则拒绝请求

    @property
    def resolved_event_type(self) -> str:
        return (self.event_type or self.eventType or "").strip()


class TriggerAction(BaseModel):
    """触发后动作（Copied from OwnPilot ``TriggerAction``）。"""

    type: TriggerActionType = "notification"
    payload: dict[str, Any] = Field(default_factory=dict)
    contextFrom: str | None = None  # 链式输入：注入上游触发器最近一次成功结果


class JobState(BaseModel):
    """运行时状态（Copied from sensenova-claw ``JobState``）。"""

    last_triggered_at_ms: int | None = None
    last_completed_at_ms: int | None = None
    last_status: str = "idle"
    consecutive_errors: int = 0
    total_runs: int = 0
    next_trigger_at_ms: int | None = None


class SafetyConfig(BaseModel):
    """安全限制（Copied from sensenova-claw ``SafetyConfig``）。"""

    allowed_tools: list[str] | None = None
    blocked_tools: list[str] | None = None
    max_tool_calls: int = 20
    max_llm_calls: int = 10
    max_duration_ms: int = 300_000
    auto_disable_after_errors: int = 3


class Trigger(BaseModel):
    """触发器定义（Copied from OwnPilot ``Trigger``）。"""

    id: str
    type: TriggerKind
    name: str
    description: str | None = None
    config: TriggerConfig = Field(default_factory=TriggerConfig)
    action: TriggerAction = Field(default_factory=TriggerAction)
    enabled: bool = True
    priority: int = 0
    lastFired_ms: int | None = None
    nextFire_ms: int | None = None
    fire_count: int = 0
    state: JobState = Field(default_factory=JobState)
    safety: SafetyConfig = Field(default_factory=SafetyConfig)

    @property
    def last_fired_ms(self) -> int | None:
        return self.lastFired_ms

    @property
    def next_fire_ms(self) -> int | None:
        return self.nextFire_ms


class TriggerHistoryEntry(BaseModel):
    """触发历史（Copied from OwnPilot ``TriggerHistoryEntry``）。"""

    id: str
    trigger_id: str | None
    trigger_name: str | None
    fired_at: str
    status: Literal["success", "failure", "skipped"]
    result: Any = None
    error: str | None = None
    duration_ms: int | None = None


class TriggerEvent(BaseModel):
    """事件（Copied from OwnPilot ``TriggerEvent``）。"""

    type: str
    payload: dict[str, Any] = Field(default_factory=dict)
    timestamp_ms: int = Field(default_factory=lambda: int(time.time() * 1000))


# --- 事件匹配（Copied from sensenova-claw triggers.py） ---


def is_event_match(config: TriggerConfig, event_type: str, payload: dict[str, Any]) -> bool:
    """事件是否匹配：类型相等、``filters`` 全等、``exclude_payload`` 不命中。"""
    if config.resolved_event_type != event_type:
        return False
    if config.filters:
        for k, v in config.filters.items():
            if payload.get(k) != v:
                return False
    if config.exclude_payload:
        for k, v in config.exclude_payload.items():
            if payload.get(k) == v:
                return False
    return True


def event_type_candidates(event_type: str) -> list[str]:
    """OwnPilot 同时查询点号与旧下划线写法（``processEventTriggers`` 的 legacyType）。"""
    legacy = event_type.replace(".", "_")
    return [event_type] if legacy == event_type else [event_type, legacy]


def filters_match(filters: dict[str, Any] | None, payload: dict[str, Any]) -> bool:
    """Copied from OwnPilot ``processEventTriggers``：``Object.entries(filters).every(payload[k] === v)``。"""
    if not filters:
        return True
    return all(payload.get(k) == v for k, v in filters.items())


def should_debounce(job_id: str, debounce_ms: int, last_fires: dict[str, int], *, now_ms: int | None = None) -> bool:
    """Leading-edge 防抖：debounce 窗口内已触发过则返回 True（Copied from sensenova-claw）。"""
    now = int(time.time() * 1000) if now_ms is None else now_ms
    last = last_fires.get(job_id)
    if last is None:
        return False
    return (now - last) < debounce_ms


__all__ = [
    "ConditionName",
    "CronSchedule",
    "JobState",
    "SafetyConfig",
    "Trigger",
    "TriggerAction",
    "TriggerConfig",
    "TriggerEvent",
    "TriggerHistoryEntry",
    "TriggerKind",
    "event_type_candidates",
    "filters_match",
    "is_event_match",
    "parse_duration_ms",
    "should_debounce",
]
