# Copied from ownpilot/OwnPilot (MIT)，packages/gateway/src/triggers/engine.ts（``TriggerEngine``：``processScheduleTriggers`` /
#   ``processEventTriggers`` 的 legacy 下划线事件名 + 回路熔断 + filters 全等匹配 / ``processConditionTriggers`` 的
#   ``checkInterval`` 最小重火间隔 / ``evaluateCondition`` 的 stale_goals / upcoming_deadline / low_progress / no_activity /
#   memory_threshold 五类条件 / ``resolveActionResult`` 的 ``contextFrom`` 链式上下文 / 触发历史记录），
#   以及 packages/gateway/src/routes/webhooks.ts（webhook 共享密钥 fail-closed 与 HMAC-SHA256 ``X-Webhook-Signature`` 校验）。
# 然后按 GoalRoute 适配：去掉 Node 定时器 / EventBus / worker 沙箱 preRun；条件评估改为对 ``GoalSnapshot`` 的纯函数；
#   时间与随机依赖通过参数注入以便单测。
"""触发器引擎：四类触发器的判定、执行与历史记录（纯内存，无 I/O）。"""

from __future__ import annotations

import hashlib
import hmac
import json
import time
import uuid
from collections.abc import Awaitable, Callable
from typing import Any, Literal

from app.services.channels.triggers.cron import compute_next_run, schedule_from_trigger_config
from app.services.channels.triggers.models import (
    Trigger,
    TriggerActionType,
    TriggerConfig,
    TriggerHistoryEntry,
    event_type_candidates,
    filters_match,
)

MS_PER_DAY = 86_400_000

ActionResult = dict[str, Any]
ActionHandler = Callable[[dict[str, Any]], Awaitable[ActionResult]]

# OwnPilot 在事件订阅时跳过的高频内部事件，防止 trigger.* 自触发形成无限循环。
SKIPPED_EVENT_PREFIXES = ("trigger.",)
SKIPPED_EVENT_TYPES = frozenset({"tool.registered", "tool.unregistered"})


def _now_ms() -> int:
    return int(time.time() * 1000)


# --- 条件评估（Copied from OwnPilot ``evaluateCondition``） ---


def evaluate_condition(config: TriggerConfig, snapshot: dict[str, Any], *, now_ms: int | None = None) -> bool:
    """根据 ``snapshot``（``goals`` / ``memory`` 统计）判断条件是否成立。

    ``snapshot["goals"]``：``[{"updated_at_ms", "progress", "deadline_at_ms"}]``；
    ``snapshot["memory"]``：``{"total": int, "recent_count": int}``。
    """
    now = _now_ms() if now_ms is None else now_ms
    threshold = config.threshold or 0
    goals: list[dict[str, Any]] = list(snapshot.get("goals") or [])
    memory: dict[str, Any] = dict(snapshot.get("memory") or {})

    if config.condition == "stale_goals":
        # 有目标超过 X 天未更新则触发
        stale_days = threshold or 3
        return any(
            (now - int(g.get("updated_at_ms", now))) / MS_PER_DAY > stale_days for g in goals
        )

    if config.condition == "upcoming_deadline":
        # 有目标在 X 天内到期则触发
        upcoming = [
            g for g in goals
            if g.get("deadline_at_ms") is not None
            and int(g["deadline_at_ms"]) <= now + (threshold or 7) * MS_PER_DAY
            and int(g["deadline_at_ms"]) >= now - MS_PER_DAY
        ]
        return len(upcoming) > 0

    if config.condition == "memory_threshold":
        return int(memory.get("total", 0)) >= (threshold or 100)

    if config.condition == "low_progress":
        low = [g for g in goals if float(g.get("progress", 100)) < (threshold or 20)]
        return len(low) > 0

    if config.condition == "no_activity":
        return int(memory.get("recent_count", 0)) == 0

    return False


# --- Webhook 校验（Copied from OwnPilot routes/webhooks.ts） ---


def safe_key_compare(provided: str, expected: str) -> bool:
    """时间恒定比较，避免按字节短路。"""
    return hmac.compare_digest(provided.encode(), expected.encode())


def webhook_signature(secret: str, body: bytes) -> str:
    return hmac.new(secret.encode(), body, hashlib.sha256).hexdigest()


def validate_webhook(config: TriggerConfig, body: bytes, headers: dict[str, str], env: dict[str, str]) -> bool:
    """校验 webhook 请求：密钥未配置或缺失一律拒绝（fail-closed），提供则做 HMAC-SHA256 比对。"""
    secret = env.get(config.secret_env, "") if config.secret_env else ""
    if not secret:
        return False
    provided = next((v for k, v in headers.items() if k.lower() == "x-webhook-signature"), "")
    if not provided:
        return False
    return safe_key_compare(provided, webhook_signature(secret, body))


# --- 引擎 ---


class TriggerEngine:
    """Copied from OwnPilot ``TriggerEngine``：按 ``now_ms`` 驱动的纯逻辑版本。"""

    def __init__(
        self,
        *,
        now_ms: Callable[[], int] = _now_ms,
        history_limit: int = 500,
    ) -> None:
        self._now_ms = now_ms
        self.history: list[TriggerHistoryEntry] = []
        self._history_limit = history_limit
        self._processing_events: set[str] = set()
        self._last_fires: dict[str, int] = {}
        self._last_success_result: dict[str, Any] = {}
        self._action_handlers: dict[str, ActionHandler] = {}
        self._is_processing_schedule = False
        self._is_processing_conditions = False

    def register_action_handler(self, action_type: TriggerActionType, handler: ActionHandler) -> None:
        self._action_handlers[action_type] = handler

    def set_action_handler(self, action_type: str, handler: ActionHandler) -> None:
        self._action_handlers[action_type] = handler

    # -- 调度 --

    def due_schedule_triggers(self, triggers: list[Trigger]) -> list[Trigger]:
        """返回到期且启用的 schedule 触发器（Copied from ``processScheduleTriggers`` 的查询部分）。"""
        now = self._now_ms()
        due: list[Trigger] = []
        for trigger in triggers:
            if trigger.type != "schedule" or not trigger.enabled:
                continue
            if trigger.nextFire_ms is None:
                trigger.nextFire_ms = compute_next_run(schedule_from_trigger_config(trigger.config), now)
                # 一次性 ``at`` 任务：时间已过且从未触发过，仍应触发一次（nanobot ``_compute_next_run`` 对过去的 at 返回 None）。
                if trigger.nextFire_ms is None and trigger.config.at_ms is not None and trigger.fire_count == 0:
                    trigger.nextFire_ms = now
            if trigger.nextFire_ms is not None and trigger.nextFire_ms <= now:
                due.append(trigger)
        return due

    async def process_schedule_triggers(self, triggers: list[Trigger]) -> list[ActionResult]:
        if self._is_processing_schedule:
            return []
        self._is_processing_schedule = True
        try:
            results: list[ActionResult] = []
            for trigger in sorted(self.due_schedule_triggers(triggers), key=lambda t: -t.priority):
                results.append(await self.execute_trigger(trigger, triggers))
            return results
        finally:
            self._is_processing_schedule = False

    async def process_event_triggers(
        self, triggers: list[Trigger], event_type: str, payload: dict[str, Any]
    ) -> list[ActionResult]:
        """Copied from ``processEventTriggers``：回路熔断 + 点号/下划线事件名 + filters 全等。"""
        if event_type.startswith(SKIPPED_EVENT_PREFIXES) or event_type in SKIPPED_EVENT_TYPES:
            return []
        if event_type in self._processing_events:
            return []
        self._processing_events.add(event_type)
        try:
            candidates = set(event_type_candidates(event_type))
            results: list[ActionResult] = []
            for trigger in triggers:
                if trigger.type != "event" or not trigger.enabled:
                    continue
                if trigger.config.resolved_event_type not in candidates:
                    continue
                if not filters_match(trigger.config.filters, payload):
                    continue
                if self._now_ms() - self._last_fires.get(trigger.id, 0) < trigger.config.debounce_ms:
                    continue
                self._last_fires[trigger.id] = self._now_ms()
                results.append(await self.execute_trigger(trigger, triggers, payload))
            return results
        finally:
            self._processing_events.discard(event_type)

    async def process_condition_triggers(
        self, triggers: list[Trigger], snapshot: dict[str, Any]
    ) -> list[ActionResult]:
        """Copied from ``processConditionTriggers``：``checkInterval`` 内不重火。"""
        if self._is_processing_conditions:
            return []
        self._is_processing_conditions = True
        try:
            results: list[ActionResult] = []
            for trigger in triggers:
                if trigger.type != "condition" or not trigger.enabled:
                    continue
                if trigger.lastFired_ms is not None:
                    min_interval_ms = trigger.config.checkInterval * 60 * 1000  # 默认 60 分钟
                    if self._now_ms() - trigger.lastFired_ms < min_interval_ms:
                        continue
                if evaluate_condition(trigger.config, snapshot, now_ms=self._now_ms()):
                    results.append(await self.execute_trigger(trigger, triggers, snapshot))
            return results
        finally:
            self._is_processing_conditions = False

    async def process_webhook(
        self,
        triggers: list[Trigger],
        *,
        path: str,
        body: bytes,
        headers: dict[str, str],
        env: dict[str, str],
    ) -> ActionResult:
        """Copied from OwnPilot webhook 路由：路径匹配 → 密钥校验 → 执行；校验失败返回 ``success=False``。"""
        matches = [
            t for t in triggers
            if t.type == "webhook" and t.enabled and t.config.webhookPath == path
        ]
        if not matches:
            return {"success": False, "error": "No webhook trigger for this path", "status": 404}
        trigger = max(matches, key=lambda t: t.priority)
        if not validate_webhook(trigger.config, body, headers, env):
            return {"success": False, "error": "Invalid webhook signature", "status": 403}
        try:
            payload = json.loads(body or b"{}")
        except json.JSONDecodeError:
            payload = {"raw": body.decode("utf-8", errors="replace")}
        result = await self.execute_trigger(trigger, triggers, payload if isinstance(payload, dict) else {"data": payload})
        return {**result, "status": 200 if result.get("success") else 500}

    # -- 执行 --

    def resolve_chained_context(self, upstream_trigger_id: str) -> Any:
        """Copied from ``resolveChainedContext``：取上游触发器最近一次成功结果。"""
        return self._last_success_result.get(upstream_trigger_id)

    async def resolve_action_result(
        self, trigger: Trigger, base_payload: dict[str, Any]
    ) -> tuple[ActionResult, bool]:
        """Copied from ``resolveActionResult``：注入链式上下文后调用动作处理器；返回 ``(result, skipped)``。"""
        handler = self._action_handlers.get(trigger.action.type)
        if handler is None:
            return {"success": False, "error": f"No handler for action type: {trigger.action.type}"}, False

        payload: dict[str, Any] = {**base_payload}
        context_from = trigger.action.contextFrom
        if context_from and context_from != trigger.id:
            chained = self.resolve_chained_context(context_from)
            if chained is not None:
                payload["chainedContext"] = chained
        if trigger.action.payload:
            payload["action"] = dict(trigger.action.payload)

        result = await handler(payload)
        return result, False

    async def execute_trigger(
        self, trigger: Trigger, triggers: list[Trigger], payload: dict[str, Any] | None = None
    ) -> ActionResult:
        """执行一次触发：记录历史、更新 ``lastFired`` / ``fireCount`` / ``nextFire`` 与链式结果。"""
        started = self._now_ms()
        result, skipped = await self.resolve_action_result(trigger, payload or {})
        duration = self._now_ms() - started
        status: Literal["success", "failure", "skipped"] = (
            "skipped" if skipped else "success" if result.get("success") else "failure"
        )
        self.history.append(
            TriggerHistoryEntry(
                id=uuid.uuid4().hex,
                trigger_id=trigger.id,
                trigger_name=trigger.name,
                fired_at=str(started),
                status=status,
                result=result.get("data"),
                error=result.get("error"),
                duration_ms=duration,
            )
        )
        del self.history[: max(0, len(self.history) - self._history_limit)]
        trigger.lastFired_ms = started
        trigger.fire_count += 1
        trigger.state.last_triggered_at_ms = started
        trigger.state.last_completed_at_ms = self._now_ms()
        trigger.state.total_runs += 1
        trigger.state.last_status = status
        trigger.state.consecutive_errors = trigger.state.consecutive_errors + 1 if status == "failure" else 0
        if trigger.type == "schedule":
            trigger.nextFire_ms = compute_next_run(
                schedule_from_trigger_config(trigger.config), self._now_ms()
            )
        if status == "success":
            self._last_success_result[trigger.id] = result.get("data", result)
        if (
            trigger.safety.auto_disable_after_errors
            and trigger.state.consecutive_errors >= trigger.safety.auto_disable_after_errors
        ):
            trigger.enabled = False
        return result


__all__ = [
    "MS_PER_DAY",
    "SKIPPED_EVENT_PREFIXES",
    "SKIPPED_EVENT_TYPES",
    "TriggerEngine",
    "evaluate_condition",
    "safe_key_compare",
    "validate_webhook",
    "webhook_signature",
]
