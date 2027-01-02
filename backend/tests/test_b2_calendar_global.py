"""B2 tests for GET /api/v1/calendar/global (GoalRoute 2.0 §3.2)."""

from __future__ import annotations

import uuid
from datetime import UTC, date, datetime, timedelta
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text

from app.api.routes import calendar_global as calendar_global_route
from app.core.db import session_scope
from app.core.timezone import USER_TIMEZONE
from app.models.entities import Stage, Task
from tests.api._support import (
    cleanup_accounts,
    create_goal,
    headers,
    register,
    require_database,
)

FORBIDDEN_JARGON_SUBSTRINGS: tuple[str, ...] = (
    "#dream-calibration",
    "dream-calibration",
    "provider=mock",
    "ULID",
    "Confirm Apply",
)


def _assert_strict_camel_case(value: Any, path: str = "$") -> None:
    if isinstance(value, dict):
        for key, item in value.items():
            assert isinstance(key, str), f"Non-string key at {path}: {key!r}"
            assert "_" not in key, f"snake_case key leak at {path}.{key}"
            assert key and not key[0].isupper(), f"PascalCase key leak at {path}.{key}"
            _assert_strict_camel_case(item, f"{path}.{key}")
    elif isinstance(value, list):
        for idx, item in enumerate(value):
            _assert_strict_camel_case(item, f"{path}[{idx}]")


def _assert_no_dev_jargon(value: Any, path: str = "$") -> None:
    if isinstance(value, str):
        for token in FORBIDDEN_JARGON_SUBSTRINGS:
            assert token not in value, f"Forbidden dev jargon {token!r} at {path}: {value!r}"
        assert " CAS " not in f" {value} ", f"Forbidden dev jargon 'CAS' at {path}: {value!r}"
    elif isinstance(value, dict):
        for key, item in value.items():
            _assert_no_dev_jargon(item, f"{path}.{key}")
    elif isinstance(value, list):
        for idx, item in enumerate(value):
            _assert_no_dev_jargon(item, f"{path}[{idx}]")


def _cleanup_b2_and_accounts(app, emails: list[str]) -> None:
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


def _seed_stage_and_tasks(
    app,
    goal_public_id: str,
    task_specs: list[dict[str, object]],
) -> tuple[str, list[str]]:
    with session_scope(app.state.session_factory) as session:
        goal = session.execute(
            text("SELECT id FROM goals WHERE public_id = :pid"),
            {"pid": goal_public_id},
        ).one()
        goal_id = int(goal[0])
        stage = Stage(goal_id=goal_id, title="核心阶段", order_index=1)
        session.add(stage)
        session.flush()
        task_pids: list[str] = []
        for spec in task_specs:
            status = str(spec.get("status", "TODO"))
            completed_at = datetime.now(UTC) if status == "COMPLETED" else None
            task = Task(
                goal_id=goal_id,
                stage_id=stage.id,
                title=str(spec["title"]),
                status=status,
                due_date=spec.get("due_date"),  # type: ignore[arg-type]
                priority=str(spec.get("priority", "高")),
                planned_minutes=int(spec.get("planned_minutes", 60)),  # type: ignore[arg-type]
                completion_criteria="完成交付",
                completed_at=completed_at,
            )
            session.add(task)
            session.flush()
            task_pids.append(task.public_id)
        session.commit()
        return stage.public_id, task_pids


def test_global_calendar_aggregation_colors_badges_and_overload() -> None:
    require_database()
    from app.core.config import Settings
    from app.main import create_app

    app = create_app(Settings.from_env())
    emails: list[str] = []
    try:
        with TestClient(app) as client:
            # Unauthenticated -> 401
            unauth = client.get("/api/v1/calendar/global")
            assert unauth.status_code == 401

            register(client, emails, prefix="b2-cal-a")

            # Create 2 goals with explicit capacities (300 + 300 = 600 weekly capacity)
            r1 = client.post(
                "/api/v1/goals",
                json={
                    "title": "八周 Python 实战",
                    "category": "学习",
                    "priority": "高",
                    "weeklyAvailableMinutes": 300,
                },
                headers=headers(client),
            )
            assert r1.status_code == 201, r1.text
            g1 = r1.json()

            r2 = client.post(
                "/api/v1/goals",
                json={
                    "title": "半程马拉松备赛",
                    "category": "健康",
                    "priority": "中",
                    "weeklyAvailableMinutes": 300,
                },
                headers=headers(client),
            )
            assert r2.status_code == 201, r2.text
            g2 = r2.json()

            today = datetime.now(USER_TIMEZONE).date()
            monday = today - timedelta(days=today.weekday())
            target_monday = monday + timedelta(days=14)

            # Seed tasks across different badges and an isolated future week (`target_monday`):
            # Week of `target_monday`: g1 has 420m + g2 has 300m = 720m / 600m -> ratio 1.2 (overload!)
            # Also include a completed task (should get dueBadge="completed" and not add to load)
            # and an unscheduled task (should be omitted) and an out-of-range task (omitted).
            _, g1_tasks = _seed_stage_and_tasks(
                app,
                g1["goalId"],
                [
                    {
                        "title": "已逾期任务",
                        "status": "TODO",
                        "due_date": today - timedelta(days=2),
                        "planned_minutes": 60,
                    },
                    {
                        "title": "今日任务",
                        "status": "IN_PROGRESS",
                        "due_date": today,
                        "planned_minutes": 90,
                    },
                    {
                        "title": "即将到期任务",
                        "status": "TODO",
                        "due_date": today + timedelta(days=2),
                        "planned_minutes": 45,
                    },
                    {
                        "title": "下周重度任务",
                        "status": "TODO",
                        "due_date": target_monday + timedelta(days=1),
                        "planned_minutes": 420,
                    },
                    {
                        "title": "下周已完成任务",
                        "status": "COMPLETED",
                        "due_date": target_monday + timedelta(days=2),
                        "planned_minutes": 180,
                    },
                    {
                        "title": "无截止日期任务",
                        "status": "TODO",
                        "due_date": None,
                        "planned_minutes": 50,
                    },
                    {
                        "title": "远期范围外任务",
                        "status": "TODO",
                        "due_date": target_monday + timedelta(days=40),
                        "planned_minutes": 50,
                    },
                ],
            )
            _, g2_tasks = _seed_stage_and_tasks(
                app,
                g2["goalId"],
                [
                    {
                        "title": "下周配速跑",
                        "status": "TODO",
                        "due_date": target_monday + timedelta(days=3),
                        "planned_minutes": 300,
                    },
                ],
            )

            # Log 30 actual minutes on today's task
            log_resp = client.post(
                f"/api/v1/tasks/{g1_tasks[1]}/execution-logs",
                json={"actualMinutes": 30, "content": "完成了第一轮编码"},
                headers={**headers(client), "Idempotency-Key": str(uuid.uuid4())},
            )
            assert log_resp.status_code == 201, log_resp.text

            # Invalid date range -> 422
            bad_range = client.get(
                "/api/v1/calendar/global",
                params={
                    "from": (target_monday + timedelta(days=10)).isoformat(),
                    "to": monday.isoformat(),
                },
            )
            assert bad_range.status_code == 422

            range_from = today - timedelta(days=7)
            range_to = target_monday + timedelta(days=6)
            resp = client.get(
                "/api/v1/calendar/global",
                params={"from": range_from.isoformat(), "to": range_to.isoformat()},
            )
            assert resp.status_code == 200, resp.text
            body = resp.json()
            _assert_strict_camel_case(body)
            _assert_no_dev_jargon(body)

            assert body["from"] == range_from.isoformat()
            assert body["to"] == range_to.isoformat()
            assert body["timezone"] == "Asia/Shanghai"

            # Verify authoritative currentWeekSummary aligns 100% with Monday..Sunday unfinished tasks
            # and with weeklyPortfolioLoad for the current natural week.
            week_end = monday + timedelta(days=6)
            expected_cur_week_planned = 0
            for d_offset, mins in ((-2, 60), (0, 90), (2, 45)):
                due_d = today + timedelta(days=d_offset)
                if monday <= due_d <= week_end:
                    expected_cur_week_planned += mins
            expected_cur_ratio = round(expected_cur_week_planned / 600, 2)
            expected_cur_level = (
                "overload"
                if expected_cur_ratio >= 1.0
                else "warning"
                if expected_cur_ratio >= 0.8
                else "normal"
            )
            cur_summary = body["currentWeekSummary"]
            assert cur_summary == {
                "weekStart": monday.isoformat(),
                "weekEnd": week_end.isoformat(),
                "plannedMinutes": expected_cur_week_planned,
                "capacityMinutes": 600,
                "ratio": expected_cur_ratio,
                "overdueCount": 1,
                "dueTodayCount": 1,
                "level": expected_cur_level,
            }

            # Deterministic color tokens
            assert len(body["goals"]) == 2
            assert body["goals"][0]["goalId"] == g1["goalId"]
            assert body["goals"][0]["colorToken"] == "accent"
            assert body["goals"][1]["goalId"] == g2["goalId"]
            assert body["goals"][1]["colorToken"] == "emerald"

            # Items exclude unscheduled and out-of-range tasks
            by_title = {item["title"]: item for item in body["items"]}
            assert set(by_title.keys()) == {
                "已逾期任务",
                "今日任务",
                "即将到期任务",
                "下周重度任务",
                "下周已完成任务",
                "下周配速跑",
            }
            assert by_title["已逾期任务"]["dueBadge"] == "overdue"
            assert by_title["今日任务"]["dueBadge"] == "due_today"
            assert by_title["今日任务"]["actualMinutes"] == 30
            assert by_title["今日任务"]["goalTitle"] == "八周 Python 实战"
            assert by_title["今日任务"]["goalCategory"] == "学习"
            assert by_title["即将到期任务"]["dueBadge"] == "due_soon"
            assert by_title["下周已完成任务"]["dueBadge"] == "completed"
            assert by_title["下周配速跑"]["dueBadge"] == "on_track"
            assert by_title["下周配速跑"]["taskId"] == g2_tasks[0]

            # Weekly portfolio load check for target_monday (overload!) and current week alignment
            weeks = {w["weekStart"]: w for w in body["weeklyPortfolioLoad"]}
            assert monday.isoformat() in weeks
            cur_week_portfolio = weeks[monday.isoformat()]
            assert cur_week_portfolio["totalPlannedMinutes"] == cur_summary["plannedMinutes"]
            assert cur_week_portfolio["totalCapacityMinutes"] == cur_summary["capacityMinutes"]
            assert cur_week_portfolio["ratio"] == cur_summary["ratio"]

            assert target_monday.isoformat() in weeks
            overload_week = weeks[target_monday.isoformat()]
            assert overload_week["totalPlannedMinutes"] == 720
            assert overload_week["totalCapacityMinutes"] == 600
            assert overload_week["ratio"] == 1.2
            assert overload_week["byGoal"] == {
                g1["goalId"]: 420,
                g2["goalId"]: 300,
            }

        # Cross-user isolation: second user must see none of user A's goals/tasks
        with TestClient(app) as client_b:
            register(client_b, emails, prefix="b2-cal-b")
            g_other = create_goal(client_b, title="Other user goal")
            resp_b = client_b.get(
                "/api/v1/calendar/global",
                params={"from": range_from.isoformat(), "to": range_to.isoformat()},
            )
            assert resp_b.status_code == 200
            body_b = resp_b.json()
            _assert_strict_camel_case(body_b)
            assert [g["goalId"] for g in body_b["goals"]] == [g_other["goalId"]]
            assert body_b["items"] == []
            assert body_b["weeklyPortfolioLoad"] == []
            assert body_b["currentWeekSummary"]["plannedMinutes"] == 0
            assert body_b["currentWeekSummary"]["overdueCount"] == 0
            assert body_b["currentWeekSummary"]["dueTodayCount"] == 0
            assert body_b["currentWeekSummary"]["level"] == "normal"
    finally:
        _cleanup_b2_and_accounts(app, emails)


def test_global_calendar_natural_week_cross_month_and_cross_year_boundaries(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """ISO Mon..Sun natural week aligns cleanly across month and year boundaries (Dec 28..Jan 3)."""
    require_database()
    from app.core.config import Settings
    from app.main import create_app

    # Unit checks for cross-month and cross-year ISO weeks
    assert calendar_global_route.compute_iso_week_bounds(date(2026, 11, 30)) == (
        date(2026, 11, 30),
        date(2026, 12, 6),
    )
    assert calendar_global_route.compute_iso_week_bounds(date(2026, 12, 1)) == (
        date(2026, 11, 30),
        date(2026, 12, 6),
    )
    assert calendar_global_route.compute_iso_week_bounds(date(2026, 12, 31)) == (
        date(2026, 12, 28),
        date(2027, 1, 3),
    )
    assert calendar_global_route.compute_iso_week_bounds(date(2027, 1, 1)) == (
        date(2026, 12, 28),
        date(2027, 1, 3),
    )

    class _FrozenDateTime(datetime):
        @classmethod
        def now(cls, tz=None):  # type: ignore[override]
            fixed = datetime(2026, 12, 31, 10, 0, tzinfo=USER_TIMEZONE)
            return fixed.astimezone(tz) if tz is not None else fixed.replace(tzinfo=None)

    monkeypatch.setattr(calendar_global_route, "datetime", _FrozenDateTime)

    app = create_app(Settings.from_env())
    emails: list[str] = []
    try:
        with TestClient(app) as client:
            register(client, emails, prefix="b2-cal-year")
            g1 = client.post(
                "/api/v1/goals",
                json={
                    "title": "跨年架构冲刺",
                    "category": "工程",
                    "priority": "高",
                    "weeklyAvailableMinutes": 300,
                },
                headers=headers(client),
            ).json()

            _seed_stage_and_tasks(
                app,
                g1["goalId"],
                [
                    # Prior week Sunday (excluded from Dec 28..Jan 3 load, counts as overdue)
                    {
                        "title": "上周日遗留任务",
                        "status": "TODO",
                        "due_date": date(2026, 12, 27),
                        "planned_minutes": 90,
                    },
                    # Cross-year natural week: Mon Dec 28 .. Sun Jan 3
                    {
                        "title": "跨年周一任务",
                        "status": "TODO",
                        "due_date": date(2026, 12, 28),
                        "planned_minutes": 60,
                    },
                    {
                        "title": "除夕当日任务",
                        "status": "IN_PROGRESS",
                        "due_date": date(2026, 12, 31),
                        "planned_minutes": 90,
                    },
                    {
                        "title": "元旦推进任务",
                        "status": "TODO",
                        "due_date": date(2027, 1, 1),
                        "planned_minutes": 75,
                    },
                    {
                        "title": "跨年已完成任务",
                        "status": "COMPLETED",
                        "due_date": date(2027, 1, 2),
                        "planned_minutes": 120,
                    },
                    {
                        "title": "跨年周日收尾",
                        "status": "TODO",
                        "due_date": date(2027, 1, 3),
                        "planned_minutes": 45,
                    },
                    # Next week Monday (excluded from Dec 28..Jan 3 load)
                    {
                        "title": "下周一新任务",
                        "status": "TODO",
                        "due_date": date(2027, 1, 4),
                        "planned_minutes": 110,
                    },
                ],
            )

            # Query ONLY January 2027 (starts Friday Jan 1, mid-week!) ->
            # Both currentWeekSummary AND weeklyPortfolioLoad["2026-12-28"] MUST
            # include the full Mon Dec 28..Sun Jan 3 unfinished load (60+90+75+45 = 270m).
            resp = client.get(
                "/api/v1/calendar/global",
                params={"from": "2027-01-01", "to": "2027-01-31"},
            )
            assert resp.status_code == 200, resp.text
            body = resp.json()
            _assert_strict_camel_case(body)
            _assert_no_dev_jargon(body)

            expected_planned = 60 + 90 + 75 + 45  # 270m / 300m = 0.9 -> warning
            summary = body["currentWeekSummary"]
            assert summary == {
                "weekStart": "2026-12-28",
                "weekEnd": "2027-01-03",
                "plannedMinutes": expected_planned,
                "capacityMinutes": 300,
                "ratio": 0.9,
                "overdueCount": 2,  # Dec 27 + Dec 28
                "dueTodayCount": 1,  # Dec 31
                "level": "warning",
            }

            weeks = {w["weekStart"]: w for w in body["weeklyPortfolioLoad"]}
            assert "2026-12-28" in weeks
            assert weeks["2026-12-28"]["totalPlannedMinutes"] == expected_planned
            assert weeks["2026-12-28"]["totalCapacityMinutes"] == 300
            assert weeks["2026-12-28"]["ratio"] == 0.9
            assert weeks["2027-01-04"]["totalPlannedMinutes"] == 110
    finally:
        _cleanup_b2_and_accounts(app, emails)


def test_global_calendar_multi_goal_boundary_zero_one_five_goals() -> None:
    """Stress 0 goals, 1 goal (warning), and 5 goals (overload) with zero division safety."""
    require_database()
    from app.core.config import Settings
    from app.main import create_app

    app = create_app(Settings.from_env())
    emails: list[str] = []
    try:
        today = datetime.now(USER_TIMEZONE).date()
        monday, sunday = calendar_global_route.compute_iso_week_bounds(today)

        # 1) 0 goals -> safe 200, ratio=0.0, level="normal"
        with TestClient(app) as client0:
            register(client0, emails, prefix="b2-cal-g0")
            r0 = client0.get("/api/v1/calendar/global")
            assert r0.status_code == 200, r0.text
            b0 = r0.json()
            _assert_strict_camel_case(b0)
            _assert_no_dev_jargon(b0)
            assert b0["goals"] == []
            assert b0["items"] == []
            assert b0["weeklyPortfolioLoad"] == []
            assert b0["currentWeekSummary"] == {
                "weekStart": monday.isoformat(),
                "weekEnd": sunday.isoformat(),
                "plannedMinutes": 0,
                "capacityMinutes": 0,
                "ratio": 0.0,
                "overdueCount": 0,
                "dueTodayCount": 0,
                "level": "normal",
            }

        # 2) 1 goal -> warning (85% load)
        with TestClient(app) as client1:
            register(client1, emails, prefix="b2-cal-g1")
            g1 = client1.post(
                "/api/v1/goals",
                json={
                    "title": "单目标负荷测试",
                    "category": "学习",
                    "priority": "高",
                    "weeklyAvailableMinutes": 200,
                },
                headers=headers(client1),
            ).json()
            _seed_stage_and_tasks(
                app,
                g1["goalId"],
                [{"title": "本周高密任务", "status": "TODO", "due_date": today, "planned_minutes": 170}],
            )
            r1 = client1.get(
                "/api/v1/calendar/global",
                params={"from": monday.isoformat(), "to": sunday.isoformat()},
            )
            assert r1.status_code == 200, r1.text
            b1 = r1.json()
            _assert_strict_camel_case(b1)
            assert len(b1["goals"]) == 1
            assert b1["currentWeekSummary"]["plannedMinutes"] == 170
            assert b1["currentWeekSummary"]["capacityMinutes"] == 200
            assert b1["currentWeekSummary"]["ratio"] == 0.85
            assert b1["currentWeekSummary"]["level"] == "warning"

        # 3) 5 goals -> overload (125% load), all 5 goals represented in goals & byGoal
        with TestClient(app) as client5:
            register(client5, emails, prefix="b2-cal-g5")
            goal_ids: list[str] = []
            for idx in range(5):
                g = client5.post(
                    "/api/v1/goals",
                    json={
                        "title": f"五目标组合 #{idx + 1}",
                        "category": "综合",
                        "priority": "高",
                        "weeklyAvailableMinutes": 100,
                    },
                    headers=headers(client5),
                ).json()
                goal_ids.append(g["goalId"])
                _seed_stage_and_tasks(
                    app,
                    g["goalId"],
                    [
                        {
                            "title": f"组合任务 {idx + 1}",
                            "status": "TODO",
                            "due_date": monday + timedelta(days=idx),
                            "planned_minutes": 125,
                        }
                    ],
                )
            r5 = client5.get(
                "/api/v1/calendar/global",
                params={"from": monday.isoformat(), "to": sunday.isoformat()},
            )
            assert r5.status_code == 200, r5.text
            b5 = r5.json()
            _assert_strict_camel_case(b5)
            _assert_no_dev_jargon(b5)
            assert len(b5["goals"]) == 5
            assert b5["currentWeekSummary"]["plannedMinutes"] == 625
            assert b5["currentWeekSummary"]["capacityMinutes"] == 500
            assert b5["currentWeekSummary"]["ratio"] == 1.25
            assert b5["currentWeekSummary"]["level"] == "overload"
            week_map = {w["weekStart"]: w for w in b5["weeklyPortfolioLoad"]}
            assert week_map[monday.isoformat()]["totalPlannedMinutes"] == 625
            assert set(week_map[monday.isoformat()]["byGoal"].keys()) == set(goal_ids)
    finally:
        _cleanup_b2_and_accounts(app, emails)
