"""B13 tests for Daily Mood/Energy Journal & Execution Correlation Engine (GoalRoute 4.0)."""

from __future__ import annotations

import json
import re
from datetime import UTC, datetime, time, timedelta
from typing import Any

from fastapi.testclient import TestClient
from sqlalchemy import select, text

from app.core.config import Settings
from app.core.db import session_scope
from app.core.timezone import USER_TIMEZONE
from app.main import create_app
from app.models.agent_memory import UserMemoryItem
from app.models.entities import ExecutionLog, Stage, Task
from tests.api._support import (
    CSRF_HEADER,
    cleanup_accounts,
    create_goal,
    error_code,
    headers,
    register,
    require_database,
)

CAMEL_CASE_RE = re.compile(r"^[a-z][a-zA-Z0-9]*$")


def _assert_strict_camel_case(payload: Any, path: str = "$") -> None:
    if isinstance(payload, dict):
        for key, value in payload.items():
            assert isinstance(key, str) and CAMEL_CASE_RE.match(key), (
                f"Non-camelCase key {key!r} at {path}"
            )
            _assert_strict_camel_case(value, f"{path}.{key}")
    elif isinstance(payload, list):
        for idx, item in enumerate(payload):
            _assert_strict_camel_case(item, f"{path}[{idx}]")


def _cleanup_journal_accounts(app: Any, emails: list[str]) -> None:
    if not emails:
        return
    with session_scope(app.state.session_factory) as session:
        for email in emails:
            ids = [
                row[0]
                for row in session.execute(
                    text("SELECT id FROM users WHERE lower(email) = :email"),
                    {"email": email},
                ).all()
            ]
            if not ids:
                continue
            for table in ("user_memory_items", "patrol_alerts"):
                exists = session.execute(
                    text("SELECT to_regclass(:name)"),
                    {"name": f"public.{table}"},
                ).scalar_one()
                if exists is not None:
                    session.execute(
                        text(f"DELETE FROM {table} WHERE user_id = ANY(:ids)"),
                        {"ids": ids},
                    )
        session.commit()
    cleanup_accounts(app, emails)


def _get_user_id(app: Any, email: str) -> int:
    with session_scope(app.state.session_factory) as session:
        row = session.execute(
            text("SELECT id FROM users WHERE lower(email) = :email"),
            {"email": email.lower()},
        ).one()
        return int(row[0])


def _seed_checkin_memory(
    session: Any,
    *,
    user_id: int,
    checkin_date_iso: str,
    slot: str,
    mood: str,
    energy_level: int,
    created_at_utc: datetime,
    note: str = "",
    tomorrow_intent: str = "",
    valid_to: datetime | None = None,
) -> UserMemoryItem:
    content = json.dumps(
        {
            "type": "daily_checkin",
            "version": 1,
            "checkinDate": checkin_date_iso,
            "slot": slot,
            "mood": mood,
            "energyLevel": energy_level,
            "note": note,
            "tomorrowIntent": tomorrow_intent,
        },
        ensure_ascii=False,
        separators=(",", ":"),
    )
    row = UserMemoryItem(
        user_id=user_id,
        goal_id=None,
        kind="HABIT",
        content=content,
        tags=[
            "daily_checkin",
            f"slot:{slot}",
            f"mood:{mood}",
            f"energy:{energy_level}",
            f"date:{checkin_date_iso}",
        ],
        confidence=1.0,
        valid_from=created_at_utc,
        valid_to=valid_to,
        created_at=created_at_utc,
    )
    session.add(row)
    session.flush()
    return row


def test_checkin_persistence_coexistence_and_entries_window() -> None:
    """Round 1: real user_memory_items persistence, HABIT coexistence, and window filtering."""
    require_database()
    app = create_app(Settings.from_env())
    emails: list[str] = []
    try:
        with TestClient(app) as client:
            email = register(client, emails, prefix="b13-persist")
            user_id = _get_user_id(app, email)
            today_local = datetime.now(USER_TIMEZONE).date()

            # 1. Create morning check-in via HTTP
            resp1 = client.post(
                "/api/v1/journal/checkin",
                json={
                    "mood": "energized",
                    "energyLevel": 5,
                    "slot": "morning",
                    "note": "  昨晚睡眠充足，准备攻克核心模块  ",
                    "tomorrowIntent": "  完成接口集成与单测  ",
                },
                headers=headers(client),
            )
            assert resp1.status_code == 201, resp1.text
            dto1 = resp1.json()
            _assert_strict_camel_case(dto1)
            assert dto1["mood"] == "energized"
            assert dto1["moodLabel"] == "精力充沛"
            assert dto1["energyLevel"] == 5
            assert dto1["slot"] == "morning"
            assert dto1["slotLabel"] == "晨间打卡"
            assert dto1["note"] == "昨晚睡眠充足，准备攻克核心模块"
            assert dto1["tomorrowIntent"] == "完成接口集成与单测"
            assert dto1["checkinDate"] == today_local.isoformat()
            assert dto1["entryId"]
            assert dto1["createdAt"]

            # 2. Verify real row persisted in PostgreSQL user_memory_items
            with session_scope(app.state.session_factory) as session:
                row = session.execute(
                    select(UserMemoryItem).where(
                        UserMemoryItem.public_id == dto1["entryId"]
                    )
                ).scalar_one()
                assert row.user_id == user_id
                assert row.goal_id is None
                assert row.kind == "HABIT"
                assert row.confidence == 1.0
                assert row.valid_to is None
                assert "daily_checkin" in row.tags
                assert "slot:morning" in row.tags
                assert "mood:energized" in row.tags
                assert "energy:5" in row.tags
                assert f"date:{today_local.isoformat()}" in row.tags
                assert len(row.content) <= 4000
                stored_payload = json.loads(row.content)
                assert stored_payload == {
                    "type": "daily_checkin",
                    "version": 1,
                    "checkinDate": today_local.isoformat(),
                    "slot": "morning",
                    "mood": "energized",
                    "energyLevel": 5,
                    "note": "昨晚睡眠充足，准备攻克核心模块",
                    "tomorrowIntent": "完成接口集成与单测",
                }

                # Seed ordinary HABIT memory + malformed tagged rows + historical check-ins
                session.add(
                    UserMemoryItem(
                        user_id=user_id,
                        goal_id=None,
                        kind="HABIT",
                        content="每天早上 8:30 先完成 45 分钟核心算法题",
                        tags=["morning_routine", "deep_work"],
                        confidence=0.9,
                        valid_from=datetime.now(UTC),
                    )
                )
                # Malformed non-JSON row carrying daily_checkin tag (must be safely ignored)
                session.add(
                    UserMemoryItem(
                        user_id=user_id,
                        goal_id=None,
                        kind="HABIT",
                        content="corrupted non-json payload",
                        tags=["daily_checkin"],
                        confidence=0.5,
                        valid_from=datetime.now(UTC),
                    )
                )
                # Malformed wrong-type JSON row carrying daily_checkin tag (must be ignored)
                session.add(
                    UserMemoryItem(
                        user_id=user_id,
                        goal_id=None,
                        kind="HABIT",
                        content=json.dumps({"type": "unrelated", "mood": "calm"}),
                        tags=["daily_checkin"],
                        confidence=0.5,
                        valid_from=datetime.now(UTC),
                    )
                )
                # Check-in from 5 days ago (inside 14-day window)
                day_5 = today_local - timedelta(days=5)
                ts_5 = datetime.combine(day_5, time(9, 0), tzinfo=USER_TIMEZONE).astimezone(UTC)
                entry_5d = _seed_checkin_memory(
                    session,
                    user_id=user_id,
                    checkin_date_iso=day_5.isoformat(),
                    slot="morning",
                    mood="calm",
                    energy_level=4,
                    created_at_utc=ts_5,
                    note="五天前稳步推进",
                )
                # Check-in from 20 days ago (outside 14-day window, inside 30-day window)
                day_20 = today_local - timedelta(days=20)
                ts_20 = datetime.combine(day_20, time(21, 0), tzinfo=USER_TIMEZONE).astimezone(UTC)
                entry_20d = _seed_checkin_memory(
                    session,
                    user_id=user_id,
                    checkin_date_iso=day_20.isoformat(),
                    slot="evening",
                    mood="tired",
                    energy_level=2,
                    created_at_utc=ts_20,
                    note="二十天前略感疲惫",
                )
                # Expired check-in (valid_to set -> excluded)
                _seed_checkin_memory(
                    session,
                    user_id=user_id,
                    checkin_date_iso=(today_local - timedelta(days=2)).isoformat(),
                    slot="evening",
                    mood="anxious",
                    energy_level=1,
                    created_at_utc=datetime.now(UTC) - timedelta(days=2),
                    valid_to=datetime.now(UTC) - timedelta(days=1),
                )
                session.commit()
                id_5d = entry_5d.public_id
                id_20d = entry_20d.public_id

            # 3. Create evening check-in today via HTTP
            resp2 = client.post(
                "/api/v1/journal/checkin",
                json={
                    "mood": "breakthrough",
                    "energyLevel": 4,
                    "slot": "evening",
                    "note": "攻克复杂状态关联算法",
                    "tomorrowIntent": "补充边界测试",
                },
                headers=headers(client),
            )
            assert resp2.status_code == 201, resp2.text
            dto2 = resp2.json()
            _assert_strict_camel_case(dto2)

            # 4. Query entries?days=14 -> newest-first, excludes 20d, ordinary HABIT, malformed, expired
            list_14 = client.get("/api/v1/journal/entries?days=14")
            assert list_14.status_code == 200, list_14.text
            body_14 = list_14.json()
            _assert_strict_camel_case(body_14)
            assert body_14["days"] == 14
            assert body_14["total"] == 3
            assert [item["entryId"] for item in body_14["items"]] == [
                dto2["entryId"],
                dto1["entryId"],
                id_5d,
            ]

            # 5. Query entries?days=30 -> includes 20-days-ago entry at tail
            list_30 = client.get("/api/v1/journal/entries?days=30")
            assert list_30.status_code == 200, list_30.text
            body_30 = list_30.json()
            _assert_strict_camel_case(body_30)
            assert body_30["days"] == 30
            assert body_30["total"] == 4
            assert [item["entryId"] for item in body_30["items"]] == [
                dto2["entryId"],
                dto1["entryId"],
                id_5d,
                id_20d,
            ]

            # 6. Query entries?days=1 -> only today's 2 check-ins
            list_1 = client.get("/api/v1/journal/entries?days=1")
            assert list_1.status_code == 200, list_1.text
            body_1 = list_1.json()
            _assert_strict_camel_case(body_1)
            assert body_1["total"] == 2

            # 7. Ordinary HABIT memory remains untouched in /api/v1/memory/graph
            graph_resp = client.get("/api/v1/memory/graph", headers=headers(client))
            assert graph_resp.status_code == 200, graph_resp.text
            contents = [node["content"] for node in graph_resp.json()["nodes"]]
            assert "每天早上 8:30 先完成 45 分钟核心算法题" in contents
    finally:
        _cleanup_journal_accounts(app, emails)


def test_mood_correlation_real_math_timezone_and_chinese_advice() -> None:
    """Round 1: multi-day mood correlation joining check-ins, ExecutionLogs, and completed Tasks."""
    require_database()
    app = create_app(Settings.from_env())
    emails: list[str] = []
    try:
        with TestClient(app) as client:
            email = register(client, emails, prefix="b13-corr")
            user_id = _get_user_id(app, email)
            goal = create_goal(client, title="GoalRoute 核心研发冲刺")
            goal_pid = goal["goalId"]
            today_local = datetime.now(USER_TIMEZONE).date()

            day_1 = today_local - timedelta(days=1)
            day_2 = today_local - timedelta(days=2)
            day_3 = today_local - timedelta(days=3)
            day_4 = today_local - timedelta(days=4)
            day_40 = today_local - timedelta(days=40)

            with session_scope(app.state.session_factory) as session:
                goal_id = int(
                    session.execute(
                        text("SELECT id FROM goals WHERE public_id = :pid"),
                        {"pid": goal_pid},
                    ).scalar_one()
                )
                stage = Stage(goal_id=goal_id, title="核心开发阶段", order_index=1)
                session.add(stage)
                session.flush()

                # Day T-1: energized (energy=5), TWO check-ins same day (must deduplicate!)
                t1_morning = datetime.combine(day_1, time(8, 30), tzinfo=USER_TIMEZONE).astimezone(UTC)
                t1_evening = datetime.combine(day_1, time(21, 0), tzinfo=USER_TIMEZONE).astimezone(UTC)
                _seed_checkin_memory(
                    session,
                    user_id=user_id,
                    checkin_date_iso=day_1.isoformat(),
                    slot="morning",
                    mood="energized",
                    energy_level=5,
                    created_at_utc=t1_morning,
                    note="晨间精力满格",
                )
                _seed_checkin_memory(
                    session,
                    user_id=user_id,
                    checkin_date_iso=day_1.isoformat(),
                    slot="evening",
                    mood="energized",
                    energy_level=5,
                    created_at_utc=t1_evening,
                    note="晚间依然高效",
                )
                # Day T-1 tasks: 1 on-time (due == day_1), 1 due_date=None (counts as on-time), 1 TODO (ignored)
                t1_a = Task(
                    goal_id=goal_id,
                    stage_id=stage.id,
                    title="实现核心服务",
                    status="COMPLETED",
                    due_date=day_1,
                    priority="HIGH",
                    planned_minutes=90,
                    completion_criteria="通过测试",
                    completed_at=datetime.combine(day_1, time(11, 0), tzinfo=USER_TIMEZONE).astimezone(UTC),
                )
                t1_b = Task(
                    goal_id=goal_id,
                    stage_id=stage.id,
                    title="补充无截止日期文档",
                    status="COMPLETED",
                    due_date=None,
                    priority="MEDIUM",
                    planned_minutes=60,
                    completion_criteria="文档齐全",
                    completed_at=datetime.combine(day_1, time(16, 0), tzinfo=USER_TIMEZONE).astimezone(UTC),
                )
                t1_todo = Task(
                    goal_id=goal_id,
                    stage_id=stage.id,
                    title="未完成任务不应计入",
                    status="TODO",
                    due_date=day_1,
                    priority="LOW",
                    planned_minutes=30,
                    completion_criteria="待完成",
                    completed_at=None,
                )
                session.add_all([t1_a, t1_b, t1_todo])
                session.flush()
                # One log at 00:30 Asia/Shanghai (16:30 UTC previous day!) + one at 14:00 = 150m on day_1
                session.add_all(
                    [
                        ExecutionLog(
                            user_id=user_id,
                            goal_id=goal_id,
                            task_id=t1_a.id,
                            actual_minutes=90,
                            content="凌晨后快速收尾核心接口",
                            recorded_at=datetime.combine(
                                day_1, time(0, 30), tzinfo=USER_TIMEZONE
                            ).astimezone(UTC),
                        ),
                        ExecutionLog(
                            user_id=user_id,
                            goal_id=goal_id,
                            task_id=t1_b.id,
                            actual_minutes=60,
                            content="下午编写文档",
                            recorded_at=datetime.combine(
                                day_1, time(14, 0), tzinfo=USER_TIMEZONE
                            ).astimezone(UTC),
                        ),
                    ]
                )

                # Day T-2: energized (energy=5), 90m focus, 1 on-time task (completed early)
                _seed_checkin_memory(
                    session,
                    user_id=user_id,
                    checkin_date_iso=day_2.isoformat(),
                    slot="morning",
                    mood="energized",
                    energy_level=5,
                    created_at_utc=datetime.combine(day_2, time(9, 0), tzinfo=USER_TIMEZONE).astimezone(UTC),
                )
                t2_a = Task(
                    goal_id=goal_id,
                    stage_id=stage.id,
                    title="完成状态关联查询",
                    status="COMPLETED",
                    due_date=day_1,
                    priority="HIGH",
                    planned_minutes=90,
                    completion_criteria="SQL 聚合准确",
                    completed_at=datetime.combine(day_2, time(15, 0), tzinfo=USER_TIMEZONE).astimezone(UTC),
                )
                session.add(t2_a)
                session.flush()
                session.add(
                    ExecutionLog(
                        user_id=user_id,
                        goal_id=goal_id,
                        task_id=t2_a.id,
                        actual_minutes=90,
                        content="专注 SQL 聚合开发",
                        recorded_at=datetime.combine(day_2, time(15, 0), tzinfo=USER_TIMEZONE).astimezone(UTC),
                    )
                )

                # Day T-3: tired (energy=2), 30m focus, 2 completed tasks (1 overdue, 1 on-time -> 0.5)
                _seed_checkin_memory(
                    session,
                    user_id=user_id,
                    checkin_date_iso=day_3.isoformat(),
                    slot="morning",
                    mood="tired",
                    energy_level=2,
                    created_at_utc=datetime.combine(day_3, time(10, 0), tzinfo=USER_TIMEZONE).astimezone(UTC),
                )
                t3_overdue = Task(
                    goal_id=goal_id,
                    stage_id=stage.id,
                    title="逾期补交任务",
                    status="COMPLETED",
                    due_date=day_3 - timedelta(days=2),
                    priority="HIGH",
                    planned_minutes=60,
                    completion_criteria="补齐验收",
                    completed_at=datetime.combine(day_3, time(18, 0), tzinfo=USER_TIMEZONE).astimezone(UTC),
                )
                t3_ontime = Task(
                    goal_id=goal_id,
                    stage_id=stage.id,
                    title="轻量整理任务",
                    status="COMPLETED",
                    due_date=day_3,
                    priority="LOW",
                    planned_minutes=20,
                    completion_criteria="整理完毕",
                    completed_at=datetime.combine(day_3, time(19, 0), tzinfo=USER_TIMEZONE).astimezone(UTC),
                )
                session.add_all([t3_overdue, t3_ontime])
                session.flush()
                session.add(
                    ExecutionLog(
                        user_id=user_id,
                        goal_id=goal_id,
                        task_id=t3_overdue.id,
                        actual_minutes=30,
                        content="状态不佳仅推进半小时",
                        recorded_at=datetime.combine(day_3, time(18, 0), tzinfo=USER_TIMEZONE).astimezone(UTC),
                    )
                )

                # Day T-4: anxious (energy=1), check-in ONLY, zero logs and zero completed tasks
                _seed_checkin_memory(
                    session,
                    user_id=user_id,
                    checkin_date_iso=day_4.isoformat(),
                    slot="evening",
                    mood="anxious",
                    energy_level=1,
                    created_at_utc=datetime.combine(day_4, time(22, 0), tzinfo=USER_TIMEZONE).astimezone(UTC),
                )

                # Day T-40: outside 30-day window (must be excluded from ?days=30!)
                _seed_checkin_memory(
                    session,
                    user_id=user_id,
                    checkin_date_iso=day_40.isoformat(),
                    slot="morning",
                    mood="breakthrough",
                    energy_level=4,
                    created_at_utc=datetime.combine(day_40, time(9, 0), tzinfo=USER_TIMEZONE).astimezone(UTC),
                )
                session.add(
                    ExecutionLog(
                        user_id=user_id,
                        goal_id=goal_id,
                        task_id=t1_a.id,
                        actual_minutes=500,
                        content="四十天前超长专注，不应落入 30 天窗口",
                        recorded_at=datetime.combine(day_40, time(11, 0), tzinfo=USER_TIMEZONE).astimezone(UTC),
                    )
                )
                session.commit()

            resp = client.get("/api/v1/journal/mood-correlation?days=30")
            assert resp.status_code == 200, resp.text
            data = resp.json()
            _assert_strict_camel_case(data)

            assert data["windowDays"] == 30
            assert data["totalCheckins"] == 5
            assert data["totalExecutionLogs"] == 4
            assert data["matchedDays"] == 3
            assert data["overallAvgFocusMinutes"] == 90.0
            assert data["overallOnTimeCompletionRate"] == 0.8
            assert data["bestMood"] == "energized"
            assert data["bestEnergyLevel"] == 5

            assert len(data["byMood"]) == 5
            mood_by_key = {m["mood"]: m for m in data["byMood"]}
            assert mood_by_key["energized"] == {
                "mood": "energized",
                "moodLabel": "精力充沛",
                "checkinCount": 3,
                "matchedDayCount": 2,
                "totalFocusMinutes": 240,
                "avgFocusMinutes": 120.0,
                "completedTaskCount": 3,
                "onTimeTaskCount": 3,
                "onTimeCompletionRate": 1.0,
            }
            assert mood_by_key["tired"] == {
                "mood": "tired",
                "moodLabel": "疲惫低谷",
                "checkinCount": 1,
                "matchedDayCount": 1,
                "totalFocusMinutes": 30,
                "avgFocusMinutes": 30.0,
                "completedTaskCount": 2,
                "onTimeTaskCount": 1,
                "onTimeCompletionRate": 0.5,
            }
            assert mood_by_key["anxious"] == {
                "mood": "anxious",
                "moodLabel": "焦虑承压",
                "checkinCount": 1,
                "matchedDayCount": 0,
                "totalFocusMinutes": 0,
                "avgFocusMinutes": 0.0,
                "completedTaskCount": 0,
                "onTimeTaskCount": 0,
                "onTimeCompletionRate": 0.0,
            }
            assert mood_by_key["calm"]["checkinCount"] == 0
            assert mood_by_key["calm"]["avgFocusMinutes"] == 0.0
            assert mood_by_key["breakthrough"]["checkinCount"] == 0

            assert len(data["byEnergyLevel"]) == 5
            energy_by_level = {e["energyLevel"]: e for e in data["byEnergyLevel"]}
            assert energy_by_level[5]["checkinCount"] == 3
            assert energy_by_level[5]["matchedDayCount"] == 2
            assert energy_by_level[5]["totalFocusMinutes"] == 240
            assert energy_by_level[5]["avgFocusMinutes"] == 120.0
            assert energy_by_level[5]["onTimeCompletionRate"] == 1.0
            assert energy_by_level[2]["avgFocusMinutes"] == 30.0
            assert energy_by_level[2]["onTimeCompletionRate"] == 0.5
            assert energy_by_level[1]["checkinCount"] == 1
            assert energy_by_level[1]["matchedDayCount"] == 0
            assert energy_by_level[1]["avgFocusMinutes"] == 0.0

            # Advice must be data-grounded Chinese reflecting observed best/worst states
            assert "精力充沛" in data["headlineAdvice"]
            assert "120.0" in data["headlineAdvice"]
            assert "5" in data["headlineAdvice"]
            assert len(data["personalizedAdvice"]) >= 3
            joined_advice = "\n".join(data["personalizedAdvice"])
            assert "精力充沛" in joined_advice
            assert "疲惫低谷" in joined_advice
            assert "90.0" in joined_advice
    finally:
        _cleanup_journal_accounts(app, emails)


def test_empty_and_partial_db_zero_division_safety() -> None:
    """Round 2: empty, checkins-only, logs-only, and zero-minute scenarios never 500."""
    require_database()
    app = create_app(Settings.from_env())
    emails: list[str] = []
    try:
        # Scenario A: completely empty account (0 check-ins, 0 logs, 0 tasks)
        with TestClient(app) as client_empty:
            register(client_empty, emails, prefix="b13-empty")

            entries_resp = client_empty.get("/api/v1/journal/entries")
            assert entries_resp.status_code == 200, entries_resp.text
            entries_body = entries_resp.json()
            _assert_strict_camel_case(entries_body)
            assert entries_body == {"days": 14, "total": 0, "items": []}

            corr_resp = client_empty.get("/api/v1/journal/mood-correlation")
            assert corr_resp.status_code == 200, corr_resp.text
            corr = corr_resp.json()
            _assert_strict_camel_case(corr)
            assert corr["windowDays"] == 30
            assert corr["totalCheckins"] == 0
            assert corr["totalExecutionLogs"] == 0
            assert corr["matchedDays"] == 0
            assert corr["overallAvgFocusMinutes"] == 0.0
            assert corr["overallOnTimeCompletionRate"] == 0.0
            assert corr["bestMood"] is None
            assert corr["bestEnergyLevel"] is None
            assert len(corr["byMood"]) == 5
            assert len(corr["byEnergyLevel"]) == 5
            assert all(m["avgFocusMinutes"] == 0.0 and m["onTimeCompletionRate"] == 0.0 for m in corr["byMood"])
            assert all(e["avgFocusMinutes"] == 0.0 and e["onTimeCompletionRate"] == 0.0 for e in corr["byEnergyLevel"])
            assert corr["headlineAdvice"]
            assert len(corr["personalizedAdvice"]) >= 1

            # Scenario B: check-ins present, still 0 execution logs & 0 completed tasks
            c_resp = client_empty.post(
                "/api/v1/journal/checkin",
                json={"mood": "calm", "energyLevel": 3, "slot": "morning"},
                headers=headers(client_empty),
            )
            assert c_resp.status_code == 201, c_resp.text

            corr_checkins_only = client_empty.get("/api/v1/journal/mood-correlation")
            assert corr_checkins_only.status_code == 200, corr_checkins_only.text
            body_b = corr_checkins_only.json()
            _assert_strict_camel_case(body_b)
            assert body_b["totalCheckins"] == 1
            assert body_b["totalExecutionLogs"] == 0
            assert body_b["matchedDays"] == 0
            assert body_b["overallAvgFocusMinutes"] == 0.0
            assert body_b["overallOnTimeCompletionRate"] == 0.0
            assert body_b["bestMood"] is None
            assert body_b["bestEnergyLevel"] is None
            assert body_b["headlineAdvice"]
            assert len(body_b["personalizedAdvice"]) >= 1

        # Scenario C: 0 check-ins, real execution logs exist -> safe cold-start guidance
        with TestClient(app) as client_logs_only:
            email_c = register(client_logs_only, emails, prefix="b13-logs-only")
            uid_c = _get_user_id(app, email_c)
            goal_c = create_goal(client_logs_only, title="无打卡纯执行目标")
            with session_scope(app.state.session_factory) as session:
                gid_c = int(
                    session.execute(
                        text("SELECT id FROM goals WHERE public_id = :pid"),
                        {"pid": goal_c["goalId"]},
                    ).scalar_one()
                )
                stage_c = Stage(goal_id=gid_c, title="阶段1", order_index=1)
                session.add(stage_c)
                session.flush()
                task_c = Task(
                    goal_id=gid_c,
                    stage_id=stage_c.id,
                    title="执行日志任务",
                    status="IN_PROGRESS",
                    due_date=None,
                    priority="MEDIUM",
                    planned_minutes=45,
                    completion_criteria="推进即可",
                )
                session.add(task_c)
                session.flush()
                session.add(
                    ExecutionLog(
                        user_id=uid_c,
                        goal_id=gid_c,
                        task_id=task_c.id,
                        actual_minutes=45,
                        content="专注完成第一轮",
                        recorded_at=datetime.now(UTC),
                    )
                )
                session.commit()

            corr_c = client_logs_only.get("/api/v1/journal/mood-correlation")
            assert corr_c.status_code == 200, corr_c.text
            body_c = corr_c.json()
            _assert_strict_camel_case(body_c)
            assert body_c["totalCheckins"] == 0
            assert body_c["totalExecutionLogs"] == 1
            assert body_c["matchedDays"] == 0
            assert body_c["overallAvgFocusMinutes"] == 0.0
            assert body_c["overallOnTimeCompletionRate"] == 0.0
            assert body_c["bestMood"] is None
            assert body_c["bestEnergyLevel"] is None
            assert "1 条" in body_c["headlineAdvice"]
            assert len(body_c["personalizedAdvice"]) >= 1

            # Scenario D: add check-in on same day (has 1 log, 0 completed tasks) -> 0.0 on-time rate, no div-by-zero
            r_d = client_logs_only.post(
                "/api/v1/journal/checkin",
                json={"mood": "calm", "energyLevel": 4, "slot": "evening"},
                headers=headers(client_logs_only),
            )
            assert r_d.status_code == 201
            corr_d = client_logs_only.get("/api/v1/journal/mood-correlation")
            assert corr_d.status_code == 200, corr_d.text
            body_d = corr_d.json()
            _assert_strict_camel_case(body_d)
            assert body_d["matchedDays"] == 1
            assert body_d["overallAvgFocusMinutes"] == 45.0
            assert body_d["overallOnTimeCompletionRate"] == 0.0
            assert body_d["bestMood"] == "calm"
            assert body_d["bestEnergyLevel"] == 4

        # Scenario E: check-in + completed task (due_date=None), ZERO execution logs -> never 500
        with TestClient(app) as client_tasks_only:
            register(client_tasks_only, emails, prefix="b13-tasks-only")
            goal_e = create_goal(client_tasks_only, title="纯任务闭环无专注日志目标")
            with session_scope(app.state.session_factory) as session:
                gid_e = int(
                    session.execute(
                        text("SELECT id FROM goals WHERE public_id = :pid"),
                        {"pid": goal_e["goalId"]},
                    ).scalar_one()
                )
                stage_e = Stage(goal_id=gid_e, title="阶段1", order_index=1)
                session.add(stage_e)
                session.flush()
                session.add(
                    Task(
                        goal_id=gid_e,
                        stage_id=stage_e.id,
                        title="无截止日期已完成任务",
                        status="COMPLETED",
                        due_date=None,
                        priority="LOW",
                        planned_minutes=20,
                        completion_criteria="已完成",
                        completed_at=datetime.now(UTC),
                    )
                )
                session.commit()

            r_e = client_tasks_only.post(
                "/api/v1/journal/checkin",
                json={"mood": "breakthrough", "energyLevel": 5, "slot": "morning"},
                headers=headers(client_tasks_only),
            )
            assert r_e.status_code == 201
            corr_e = client_tasks_only.get("/api/v1/journal/mood-correlation")
            assert corr_e.status_code == 200, corr_e.text
            body_e = corr_e.json()
            _assert_strict_camel_case(body_e)
            assert body_e["totalCheckins"] == 1
            assert body_e["totalExecutionLogs"] == 0
            assert body_e["matchedDays"] == 1
            assert body_e["overallAvgFocusMinutes"] == 0.0
            assert body_e["overallOnTimeCompletionRate"] == 1.0
            assert body_e["bestMood"] == "breakthrough"
            assert body_e["bestEnergyLevel"] == 5
    finally:
        _cleanup_journal_accounts(app, emails)


def test_auth_csrf_strict_validation_and_content_length_guard() -> None:
    """Round 2: 401 AUTH_REQUIRED, 403 CSRF, 422 strict validation, and 4000-char JSON guard."""
    require_database()
    app = create_app(Settings.from_env())
    emails: list[str] = []
    try:
        with TestClient(app) as client:
            # 1. Unauthenticated -> 401 AUTH_REQUIRED
            r_unauth_post = client.post(
                "/api/v1/journal/checkin",
                json={"mood": "calm", "energyLevel": 3, "slot": "morning"},
            )
            assert r_unauth_post.status_code == 401
            assert error_code(r_unauth_post) == "AUTH_REQUIRED"

            r_unauth_entries = client.get("/api/v1/journal/entries")
            assert r_unauth_entries.status_code == 401
            assert error_code(r_unauth_entries) == "AUTH_REQUIRED"

            r_unauth_corr = client.get("/api/v1/journal/mood-correlation")
            assert r_unauth_corr.status_code == 401
            assert error_code(r_unauth_corr) == "AUTH_REQUIRED"

            # Register authenticated session
            register(client, emails, prefix="b13-valid")

            # 2. Missing / wrong CSRF header on POST -> 403 CSRF_TOKEN_INVALID
            r_no_csrf = client.post(
                "/api/v1/journal/checkin",
                json={"mood": "calm", "energyLevel": 3, "slot": "morning"},
            )
            assert r_no_csrf.status_code == 403
            assert error_code(r_no_csrf) == "CSRF_TOKEN_INVALID"

            r_bad_csrf = client.post(
                "/api/v1/journal/checkin",
                json={"mood": "calm", "energyLevel": 3, "slot": "morning"},
                headers={CSRF_HEADER: "wrong-csrf-token"},
            )
            assert r_bad_csrf.status_code == 403
            assert error_code(r_bad_csrf) == "CSRF_TOKEN_INVALID"

            # 3. Strict 422 validation on energyLevel (0, 6, -1, float, bool, str, None)
            hdrs = headers(client)
            for bad_energy in (0, 6, -1, 2.5, 3.0, True, False, "3", None):
                resp = client.post(
                    "/api/v1/journal/checkin",
                    json={"mood": "calm", "energyLevel": bad_energy, "slot": "morning"},
                    headers=hdrs,
                )
                assert resp.status_code == 422, (
                    f"Expected 422 for energyLevel={bad_energy!r}, got {resp.status_code}: {resp.text}"
                )

            # 4. Invalid mood & slot -> 422
            for bad_mood in ("happy", "", "CALM", 123, None):
                resp = client.post(
                    "/api/v1/journal/checkin",
                    json={"mood": bad_mood, "energyLevel": 3, "slot": "morning"},
                    headers=hdrs,
                )
                assert resp.status_code == 422, f"Expected 422 for mood={bad_mood!r}"

            for bad_slot in ("afternoon", "", "MORNING", 1, None):
                resp = client.post(
                    "/api/v1/journal/checkin",
                    json={"mood": "calm", "energyLevel": 3, "slot": bad_slot},
                    headers=hdrs,
                )
                assert resp.status_code == 422, f"Expected 422 for slot={bad_slot!r}"

            # 5. Extra forbidden field -> 422
            r_extra = client.post(
                "/api/v1/journal/checkin",
                json={
                    "mood": "calm",
                    "energyLevel": 3,
                    "slot": "morning",
                    "extraField": "forbidden",
                },
                headers=hdrs,
            )
            assert r_extra.status_code == 422

            # 6. Over-length note / tomorrowIntent & non-string note -> 422
            assert (
                client.post(
                    "/api/v1/journal/checkin",
                    json={
                        "mood": "calm",
                        "energyLevel": 3,
                        "slot": "morning",
                        "note": "a" * 1501,
                    },
                    headers=hdrs,
                ).status_code
                == 422
            )
            assert (
                client.post(
                    "/api/v1/journal/checkin",
                    json={
                        "mood": "calm",
                        "energyLevel": 3,
                        "slot": "morning",
                        "tomorrowIntent": "b" * 1001,
                    },
                    headers=hdrs,
                ).status_code
                == 422
            )
            assert (
                client.post(
                    "/api/v1/journal/checkin",
                    json={
                        "mood": "calm",
                        "energyLevel": 3,
                        "slot": "morning",
                        "note": 12345,
                    },
                    headers=hdrs,
                ).status_code
                == 422
            )

            # 7. Invalid query params (`days`) -> 422
            for bad_entries_days in ("0", "-1", "91", "abc"):
                assert (
                    client.get(f"/api/v1/journal/entries?days={bad_entries_days}").status_code
                    == 422
                )
            for bad_corr_days in ("0", "-5", "181", "xyz"):
                assert (
                    client.get(
                        f"/api/v1/journal/mood-correlation?days={bad_corr_days}"
                    ).status_code
                    == 422
                )

            # 8. Adversarial escape-heavy max-length note + tomorrowIntent must stay <= 4000 chars in DB
            r_escape = client.post(
                "/api/v1/journal/checkin",
                json={
                    "mood": "anxious",
                    "energyLevel": 2,
                    "slot": "evening",
                    "note": '"' * 1500,
                    "tomorrowIntent": "\\" * 1000,
                },
                headers=hdrs,
            )
            assert r_escape.status_code == 201, r_escape.text
            escaped_dto = r_escape.json()
            _assert_strict_camel_case(escaped_dto)
            with session_scope(app.state.session_factory) as session:
                db_row = session.execute(
                    select(UserMemoryItem).where(
                        UserMemoryItem.public_id == escaped_dto["entryId"]
                    )
                ).scalar_one()
                assert len(db_row.content) <= 4000
                parsed = json.loads(db_row.content)
                assert parsed["type"] == "daily_checkin"
    finally:
        _cleanup_journal_accounts(app, emails)


def test_cross_user_isolation() -> None:
    """Round 2: User B never sees User A's journal entries, logs, or mood correlations."""
    require_database()
    app = create_app(Settings.from_env())
    emails: list[str] = []
    try:
        with TestClient(app) as client_a, TestClient(app) as client_b:
            email_a = register(client_a, emails, prefix="b13-iso-a")
            email_b = register(client_b, emails, prefix="b13-iso-b")
            uid_a = _get_user_id(app, email_a)
            uid_b = _get_user_id(app, email_b)

            # User A posts check-in + logs 180 minutes + completes 2 on-time tasks
            a_checkin = client_a.post(
                "/api/v1/journal/checkin",
                json={
                    "mood": "breakthrough",
                    "energyLevel": 5,
                    "slot": "morning",
                    "note": "用户A专属高产记录",
                    "tomorrowIntent": "用户A专属计划",
                },
                headers=headers(client_a),
            )
            assert a_checkin.status_code == 201, a_checkin.text
            a_entry_id = a_checkin.json()["entryId"]

            goal_a = create_goal(client_a, title="用户A专属目标")
            goal_b = create_goal(client_b, title="用户B专属目标")
            today_local = datetime.now(USER_TIMEZONE).date()
            now_utc = datetime.now(UTC)

            with session_scope(app.state.session_factory) as session:
                gid_a = int(
                    session.execute(
                        text("SELECT id FROM goals WHERE public_id = :pid"),
                        {"pid": goal_a["goalId"]},
                    ).scalar_one()
                )
                gid_b = int(
                    session.execute(
                        text("SELECT id FROM goals WHERE public_id = :pid"),
                        {"pid": goal_b["goalId"]},
                    ).scalar_one()
                )
                stage_a = Stage(goal_id=gid_a, title="A阶段", order_index=1)
                stage_b = Stage(goal_id=gid_b, title="B阶段", order_index=1)
                session.add_all([stage_a, stage_b])
                session.flush()

                task_a = Task(
                    goal_id=gid_a,
                    stage_id=stage_a.id,
                    title="A高产任务",
                    status="COMPLETED",
                    due_date=today_local,
                    priority="HIGH",
                    planned_minutes=180,
                    completion_criteria="A验收",
                    completed_at=now_utc,
                )
                task_b = Task(
                    goal_id=gid_b,
                    stage_id=stage_b.id,
                    title="B轻量任务",
                    status="COMPLETED",
                    due_date=today_local - timedelta(days=1),
                    priority="MEDIUM",
                    planned_minutes=45,
                    completion_criteria="B验收",
                    completed_at=now_utc,
                )
                session.add_all([task_a, task_b])
                session.flush()

                session.add(
                    ExecutionLog(
                        user_id=uid_a,
                        goal_id=gid_a,
                        task_id=task_a.id,
                        actual_minutes=180,
                        content="A专注三小时",
                        recorded_at=now_utc,
                    )
                )
                session.add(
                    ExecutionLog(
                        user_id=uid_b,
                        goal_id=gid_b,
                        task_id=task_b.id,
                        actual_minutes=45,
                        content="B专注四十五分钟",
                        recorded_at=now_utc,
                    )
                )
                session.commit()

            # Before User B checks in: User B sees 0 check-ins (never User A's) and only 1 own log
            b_entries_before = client_b.get("/api/v1/journal/entries")
            assert b_entries_before.status_code == 200
            assert b_entries_before.json()["total"] == 0

            b_corr_before = client_b.get("/api/v1/journal/mood-correlation")
            assert b_corr_before.status_code == 200
            b_before = b_corr_before.json()
            _assert_strict_camel_case(b_before)
            assert b_before["totalCheckins"] == 0
            assert b_before["totalExecutionLogs"] == 1
            assert b_before["matchedDays"] == 0
            assert b_before["bestMood"] is None

            # User B posts their own check-in (calm, energy=3)
            b_checkin = client_b.post(
                "/api/v1/journal/checkin",
                json={
                    "mood": "calm",
                    "energyLevel": 3,
                    "slot": "evening",
                    "note": "用户B专属复盘",
                },
                headers=headers(client_b),
            )
            assert b_checkin.status_code == 201, b_checkin.text
            b_entry_id = b_checkin.json()["entryId"]

            # Verify strict isolation in entries
            b_entries = client_b.get("/api/v1/journal/entries").json()
            _assert_strict_camel_case(b_entries)
            assert [item["entryId"] for item in b_entries["items"]] == [b_entry_id]
            assert a_entry_id not in [item["entryId"] for item in b_entries["items"]]

            a_entries = client_a.get("/api/v1/journal/entries").json()
            _assert_strict_camel_case(a_entries)
            assert [item["entryId"] for item in a_entries["items"]] == [a_entry_id]
            assert b_entry_id not in [item["entryId"] for item in a_entries["items"]]

            # Verify strict isolation in mood-correlation
            a_corr = client_a.get("/api/v1/journal/mood-correlation").json()
            b_corr = client_b.get("/api/v1/journal/mood-correlation").json()
            _assert_strict_camel_case(a_corr)
            _assert_strict_camel_case(b_corr)

            assert a_corr["totalCheckins"] == 1
            assert a_corr["totalExecutionLogs"] == 1
            assert a_corr["overallAvgFocusMinutes"] == 180.0
            assert a_corr["overallOnTimeCompletionRate"] == 1.0
            assert a_corr["bestMood"] == "breakthrough"
            assert a_corr["bestEnergyLevel"] == 5

            assert b_corr["totalCheckins"] == 1
            assert b_corr["totalExecutionLogs"] == 1
            assert b_corr["overallAvgFocusMinutes"] == 45.0
            assert b_corr["overallOnTimeCompletionRate"] == 0.0
            assert b_corr["bestMood"] == "calm"
            assert b_corr["bestEnergyLevel"] == 3
    finally:
        _cleanup_journal_accounts(app, emails)


def test_mood_correlation_advice_when_best_mood_wins_on_ontime_rate() -> None:
    """QA hardening: when bestMood has lower avgFocusMinutes but higher onTimeCompletionRate, advice copy stays accurate."""
    require_database()
    app = create_app(Settings.from_env())
    emails: list[str] = []
    try:
        with TestClient(app) as client:
            email = register(client, emails, prefix="b13-ontime-win")
            user_id = _get_user_id(app, email)
            goal = create_goal(client, title="按时交付优先验证目标")
            today_local = datetime.now(USER_TIMEZONE).date()
            day_1 = today_local - timedelta(days=1)
            day_2 = today_local - timedelta(days=2)

            with session_scope(app.state.session_factory) as session:
                goal_id = int(
                    session.execute(
                        text("SELECT id FROM goals WHERE public_id = :pid"),
                        {"pid": goal["goalId"]},
                    ).scalar_one()
                )
                stage = Stage(goal_id=goal_id, title="阶段1", order_index=1)
                session.add(stage)
                session.flush()

                # Day T-1: calm (energy=4), 80m focus, 2/2 on-time tasks -> composite = 80*1.0 + 15 = 95.0 (best!)
                _seed_checkin_memory(
                    session,
                    user_id=user_id,
                    checkin_date_iso=day_1.isoformat(),
                    slot="morning",
                    mood="calm",
                    energy_level=4,
                    created_at_utc=datetime.combine(day_1, time(9, 0), tzinfo=USER_TIMEZONE).astimezone(UTC),
                )
                t_calm_1 = Task(
                    goal_id=goal_id,
                    stage_id=stage.id,
                    title="按时交付任务1",
                    status="COMPLETED",
                    due_date=day_1,
                    priority="HIGH",
                    planned_minutes=40,
                    completion_criteria="完成1",
                    completed_at=datetime.combine(day_1, time(11, 0), tzinfo=USER_TIMEZONE).astimezone(UTC),
                )
                t_calm_2 = Task(
                    goal_id=goal_id,
                    stage_id=stage.id,
                    title="按时交付任务2",
                    status="COMPLETED",
                    due_date=day_1,
                    priority="HIGH",
                    planned_minutes=40,
                    completion_criteria="完成2",
                    completed_at=datetime.combine(day_1, time(15, 0), tzinfo=USER_TIMEZONE).astimezone(UTC),
                )
                session.add_all([t_calm_1, t_calm_2])
                session.flush()
                session.add(
                    ExecutionLog(
                        user_id=user_id,
                        goal_id=goal_id,
                        task_id=t_calm_1.id,
                        actual_minutes=80,
                        content="高效按时交付两项任务",
                        recorded_at=datetime.combine(day_1, time(14, 0), tzinfo=USER_TIMEZONE).astimezone(UTC),
                    )
                )

                # Day T-2: anxious (energy=2), 100m focus, 0/2 on-time (both overdue) -> composite = 100*0.6 + 0 = 60.0 (worst)
                _seed_checkin_memory(
                    session,
                    user_id=user_id,
                    checkin_date_iso=day_2.isoformat(),
                    slot="evening",
                    mood="anxious",
                    energy_level=2,
                    created_at_utc=datetime.combine(day_2, time(20, 0), tzinfo=USER_TIMEZONE).astimezone(UTC),
                )
                t_anx_1 = Task(
                    goal_id=goal_id,
                    stage_id=stage.id,
                    title="逾期任务1",
                    status="COMPLETED",
                    due_date=day_2 - timedelta(days=3),
                    priority="HIGH",
                    planned_minutes=50,
                    completion_criteria="补交1",
                    completed_at=datetime.combine(day_2, time(17, 0), tzinfo=USER_TIMEZONE).astimezone(UTC),
                )
                t_anx_2 = Task(
                    goal_id=goal_id,
                    stage_id=stage.id,
                    title="逾期任务2",
                    status="COMPLETED",
                    due_date=day_2 - timedelta(days=2),
                    priority="HIGH",
                    planned_minutes=50,
                    completion_criteria="补交2",
                    completed_at=datetime.combine(day_2, time(18, 0), tzinfo=USER_TIMEZONE).astimezone(UTC),
                )
                session.add_all([t_anx_1, t_anx_2])
                session.flush()
                session.add(
                    ExecutionLog(
                        user_id=user_id,
                        goal_id=goal_id,
                        task_id=t_anx_1.id,
                        actual_minutes=100,
                        content="焦虑硬扛但均已逾期",
                        recorded_at=datetime.combine(day_2, time(17, 30), tzinfo=USER_TIMEZONE).astimezone(UTC),
                    )
                )
                session.commit()

            resp = client.get("/api/v1/journal/mood-correlation?days=30")
            assert resp.status_code == 200, resp.text
            data = resp.json()
            _assert_strict_camel_case(data)

            assert data["bestMood"] == "calm"
            assert data["bestEnergyLevel"] == 4
            mood_map = {m["mood"]: m for m in data["byMood"]}
            assert mood_map["calm"]["avgFocusMinutes"] == 80.0
            assert mood_map["calm"]["onTimeCompletionRate"] == 1.0
            assert mood_map["anxious"]["avgFocusMinutes"] == 100.0
            assert mood_map["anxious"]["onTimeCompletionRate"] == 0.0

            low_state_lines = [
                line for line in data["personalizedAdvice"] if line.startswith("低谷状态保护：")
            ]
            assert len(low_state_lines) == 1
            low_line = low_state_lines[0]
            assert "降至" not in low_line
            assert "低 0.0 分钟" not in low_line
            assert "焦虑承压" in low_line
            assert "100.0 分钟" in low_line
            assert "0.0%" in low_line
            assert "100.0%" in low_line
            assert "100.0 个百分点" in low_line
    finally:
        _cleanup_journal_accounts(app, emails)
