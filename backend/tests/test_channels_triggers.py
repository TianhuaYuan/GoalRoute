"""触发器引擎测试：cron / schedule / event / condition / webhook / heartbeat，纯内存无 I/O。"""

from __future__ import annotations

import asyncio
from datetime import UTC, datetime
from zoneinfo import ZoneInfo

import pytest

from app.services.channels.triggers.cron import (
    CronSyntaxError,
    compute_next_run,
    next_cron_run,
    parse_cron,
    resume_next_run,
    schedule_from_trigger_config,
)
from app.services.channels.triggers.engine import TriggerEngine, validate_webhook, webhook_signature
from app.services.channels.triggers.heartbeat import (
    NO_REPLY,
    HeartbeatConfig,
    HeartbeatManager,
    heartbeat_has_active_tasks,
    is_in_active_hours,
    pick_heartbeat_target_from_sessions,
)
from app.services.channels.triggers.models import (
    CronSchedule,
    Trigger,
    TriggerAction,
    TriggerConfig,
    parse_duration_ms,
)


def test_cron_parser_and_next_run_replace_croniter() -> None:
    assert parse_cron("*/15 9-17 1 * 1-5") == ({0, 15, 30, 45}, set(range(9, 18)), {1}, set(range(1, 13)), {1, 2, 3, 4, 5})
    assert parse_cron("0 0 * * 7")[4] == {0}  # 0 与 7 均为周日
    with pytest.raises(CronSyntaxError):
        parse_cron("61 * * * *")
    base = datetime(2026, 12, 16, 9, 30, tzinfo=ZoneInfo("Asia/Shanghai"))
    assert next_cron_run("0 10 * * *", base) == base.replace(hour=10, minute=0)
    assert next_cron_run("*/15 * * * *", base) == base.replace(minute=45)
    assert next_cron_run("0 0 29 2 *", datetime(2027, 6, 1, tzinfo=UTC)) == datetime(2028, 2, 29, 0, 0, tzinfo=UTC)
    assert next_cron_run("0 0 29 2 *", base) is None  # 366 天内无解
    assert next_cron_run("0 0 * * 0", base) is not None


def test_compute_next_run_copied_from_nanobot() -> None:
    now = 1_000_000
    assert compute_next_run(CronSchedule(kind="at", at_ms=now - 1), now) is None
    assert compute_next_run(CronSchedule(kind="at", at_ms=now + 5), now) == now + 5
    assert compute_next_run(CronSchedule(kind="every", every_ms=500), now) == now + 500
    assert resume_next_run(CronSchedule(kind="every", every_ms=1000), now + 600, now) == now + 600
    assert resume_next_run(CronSchedule(kind="every", every_ms=1000), now + 5000, now) == now + 1000
    base = datetime(2026, 12, 16, 1, 0, tzinfo=UTC)
    nxt = compute_next_run(CronSchedule(kind="cron", expr="30 9 * * *", tz="UTC"), int(base.timestamp() * 1000))
    assert datetime.fromtimestamp(nxt / 1000, UTC).strftime("%H:%M") == "09:30"  # type: ignore[arg-type]
    assert compute_next_run(CronSchedule(kind="cron", expr="bad"), 0) is None
    assert parse_duration_ms("1h") == 3_600_000
    assert schedule_from_trigger_config(TriggerConfig(every="30s")).every_ms == 30_000


def _trigger(id_: str, type_: str, priority: int = 0, **config: object) -> Trigger:
    return Trigger(id=id_, type=type_, name=id_, priority=priority, config=TriggerConfig(**config))  # type: ignore[arg-type]


def test_schedule_and_event_triggers_copied_from_ownpilot_and_sensenova() -> None:
    clock = {"now": 1_000_000}
    engine = TriggerEngine(now_ms=lambda: clock["now"])
    calls: list[dict[str, object]] = []

    async def handler(payload: dict[str, object]) -> dict[str, object]:
        calls.append(payload)
        return {"success": True, "data": payload.get("action")}

    engine.register_action_handler("chat", handler)
    engine.register_action_handler("notification", handler)

    due = _trigger("due", "schedule", at_ms=clock["now"] - 1)
    due.action = TriggerAction(type="chat")
    future = _trigger("future", "schedule", at_ms=clock["now"] + 10_000)
    every = _trigger("every", "schedule", every="1h")
    every.nextFire_ms = clock["now"] - 1  # 宿主持久化的上次 nextFire 已到期
    low_priority = _trigger("low", "schedule", 1, cron="* * * * *")
    high_priority = _trigger("high", "schedule", 5, cron="* * * * *")
    # cron 对齐到整分钟：把两者视为已到期（宿主在上一轮算出的 nextFire 已到）
    low_priority.nextFire_ms = clock["now"] - 1
    high_priority.nextFire_ms = clock["now"] - 1
    every.action = TriggerAction(type="chat", payload={"q": "hello"}, contextFrom="low")

    results = asyncio.run(engine.process_schedule_triggers([due, future, every, low_priority, high_priority]))
    assert len(results) == 4 and future.nextFire_ms == clock["now"] + 10_000
    assert [c.get("action") for c in calls[:4]] == [None, None, None, {"q": "hello"}]  # type: ignore[list-item]
    assert engine.resolve_chained_context("low") is None  # every 先于 low 执行，上游尚无成功结果
    assert engine.resolve_chained_context("every") == {"q": "hello"}
    assert every.nextFire_ms == clock["now"] + 3_600_000
    assert low_priority.state.total_runs == 1 and high_priority.fire_count == 1
    assert low_priority.nextFire_ms == 1_020_000  # * * * * *：下一整分钟（1970-01-01T00:17:00Z）
    assert [h.trigger_id for h in engine.history] == ["high", "low", "due", "every"]  # 按 priority 降序，同级保持声明顺序
    assert asyncio.run(engine.process_schedule_triggers([due, future, every, low_priority, high_priority])) == []  # 已重排
    clock["now"] += 60_001
    again = asyncio.run(engine.process_schedule_triggers([due, future, every, low_priority, high_priority]))
    assert [r["data"] for r in again].count({"q": "hello"}) == 0  # every 未到 1h；due 不再触发

    events = [
        _trigger("evt", "event", event_type="goal.updated", filters={"status": "done"}, debounce_ms=0),
        _trigger("legacy", "event", event_type="goal_updated", debounce_ms=0),
        _trigger("excluded", "event", event_type="goal.updated", exclude_payload={"source": "bot"}),
        _trigger("self", "event", event_type="trigger.fired", debounce_ms=0),
    ]
    clock["now"] += 1
    res = asyncio.run(engine.process_event_triggers(events, "goal.updated", {"status": "done"}))
    # evt + legacy（下划线旧写法）+ excluded（payload 无 source 字段，未被排除）
    assert len(res) == 3 and all(r["success"] for r in res)
    # status=open：evt 因 filters 不匹配被过滤；excluded 无 filters 仍触发；legacy 只监听下划线旧写法
    assert len(asyncio.run(engine.process_event_triggers(events, "goal.updated", {"status": "open"}))) == 1
    excluded = asyncio.run(engine.process_event_triggers(events[:3], "goal.updated", {"status": "done", "source": "bot"}))
    assert len(excluded) == 2  # evt + legacy 命中；excluded 被 exclude_payload 排除


def test_condition_triggers_copied_from_ownpilot() -> None:
    clock = {"now": 1_700_000_000_000}
    engine = TriggerEngine(now_ms=lambda: clock["now"])
    seen: list[dict[str, object]] = []

    async def handler(payload: dict[str, object]) -> dict[str, object]:
        seen.append(payload)
        return {"success": False, "error": "boom"}

    engine.register_action_handler("goal_check", handler)
    engine.register_action_handler("notification", handler)
    triggers = [
        _trigger("stale", "condition", condition="stale_goals", threshold=3),
        _trigger("deadline", "condition", condition="upcoming_deadline", threshold=7),
        _trigger("progress", "condition", condition="low_progress", threshold=20),
        _trigger("idle", "condition", condition="no_activity"),
        _trigger("mem", "condition", condition="memory_threshold", threshold=10),
    ]
    day = 86_400_000
    snapshot = {
        "goals": [{"updated_at_ms": clock["now"] - 4 * day, "progress": 10, "deadline_at_ms": clock["now"] + 2 * day}],
        "memory": {"total": 5, "recent_count": 0},
    }
    results = asyncio.run(engine.process_condition_triggers(triggers, snapshot))
    assert len(results) == 4 and seen[0]["goals"] is snapshot["goals"]  # type: ignore[index,union-attr]
    assert asyncio.run(engine.process_condition_triggers(triggers, snapshot)) == []  # checkInterval 内不重火
    assert triggers[0].state.consecutive_errors == 1


def test_webhook_fail_closed_and_hmac_copied_from_ownpilot() -> None:
    engine = TriggerEngine()
    calls: list[dict[str, object]] = []

    async def handler(payload: dict[str, object]) -> dict[str, object]:
        calls.append(payload)
        return {"success": True, "data": payload}

    engine.register_action_handler("chat", handler)
    hook = _trigger("hook", "webhook", webhookPath="/hooks/goalroute", secret_env="HOOK_SECRET_VALUE")
    hook.action = TriggerAction(type="chat")
    body = b'{"x": 1}'
    headers = {"X-Webhook-Signature": webhook_signature("k3y", body)}
    assert validate_webhook(hook.config, body, headers, {}) is False  # 未配置密钥 → 拒绝
    assert not validate_webhook(hook.config, body, {"x-webhook-signature": "sha256=" + headers["X-Webhook-Signature"]},
                                {"HOOK_SECRET_VALUE": "k3y"})  # 前缀 / 不匹配一律拒绝
    assert validate_webhook(hook.config, body, {"x-webhook-signature": webhook_signature("k3y", body)},
                           {"HOOK_SECRET_VALUE": "k3y"})
    env = {"HOOK_SECRET_VALUE": "k3y"}
    denied = asyncio.run(engine.process_webhook([hook], path="/hooks/other", body=body, headers=headers, env=env))
    assert denied == {"success": False, "error": "No webhook trigger for this path", "status": 404}
    bad = asyncio.run(engine.process_webhook([hook], path="/hooks/goalroute", body=body, headers={}, env=env))
    assert bad["status"] == 403
    ok = asyncio.run(engine.process_webhook([hook], path="/hooks/goalroute", body=body,
                                            headers={"x-webhook-signature": webhook_signature("k3y", body)}, env=env))
    assert ok["status"] == 200 and calls == [{"x": 1}]


def test_heartbeat_active_hours_and_no_reply_copied_from_quill_and_nanobot() -> None:
    cfg = HeartbeatConfig(active_hours_start=9, active_hours_end=18, timezone="Asia/Shanghai")
    assert is_in_active_hours(cfg, datetime(2026, 12, 16, 9, tzinfo=UTC))  # 17:00 上海
    assert not is_in_active_hours(cfg, datetime(2026, 12, 16, 10, tzinfo=UTC))  # 18:00 上海（右开区间）
    assert not is_in_active_hours(cfg, datetime(2026, 12, 16, 13, tzinfo=UTC))  # 21:00 上海
    overnight = HeartbeatConfig(active_hours_start=22, active_hours_end=6, timezone="UTC")
    assert is_in_active_hours(overnight, datetime(2026, 1, 1, 23, tzinfo=UTC))
    assert is_in_active_hours(overnight, datetime(2026, 1, 1, 5, tzinfo=UTC))
    assert not is_in_active_hours(overnight, datetime(2026, 1, 1, 12, tzinfo=UTC))
    assert is_in_active_hours(HeartbeatConfig(), datetime(2026, 1, 1, 3, tzinfo=UTC))

    manager = HeartbeatManager("main", HeartbeatConfig(enabled=True, max_consecutive_no_reply=2))
    assert manager.is_active() and manager.build_prompt().endswith("reply NO_REPLY.")
    manager.add_entry("跟进论文实验")
    assert "<heartbeat-monitor-scratch>" in manager.build_prompt()
    manager.record_turn(alerted=False, response=NO_REPLY)
    manager.record_turn(alerted=False, response="  " + NO_REPLY)
    assert manager.should_suppress()
    manager.record_turn(alerted=True, response="有任务逾期")
    assert not manager.should_suppress()
    assert manager.dismiss_entry(manager.scratch.entries[0].id)

    assert heartbeat_has_active_tasks("## Other\n- x\n## Active Tasks\n<!-- c -->\n- follow up\n")
    assert not heartbeat_has_active_tasks("## Active Tasks\n<!-- \n- hidden \n-->\n\n")
    assert pick_heartbeat_target_from_sessions(
        enabled_channels=["feishu"], archived_keys=["cli:direct"],
        sessions=[{"key": "cli:direct"}, {"key": "feishu:oc_1"}],
    ) == ("feishu", "oc_1")
    assert pick_heartbeat_target_from_sessions(enabled_channels=[], sessions=[], archived_keys=[]) == ("cli", "direct")
