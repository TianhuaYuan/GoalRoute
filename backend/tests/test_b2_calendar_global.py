"""B2 tests for GET /api/v1/calendar/global (GoalRoute 2.0 §3.2)."""

from __future__ import annotations

import uuid
from datetime import UTC, datetime, timedelta

from fastapi.testclient import TestClient
from sqlalchemy import text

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

            assert body["from"] == range_from.isoformat()
            assert body["to"] == range_to.isoformat()
            assert body["timezone"] == "Asia/Shanghai"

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

            # Weekly portfolio load check for target_monday (overload!)
            weeks = {w["weekStart"]: w for w in body["weeklyPortfolioLoad"]}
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
            assert [g["goalId"] for g in body_b["goals"]] == [g_other["goalId"]]
            assert body_b["items"] == []
            assert body_b["weeklyPortfolioLoad"] == []
    finally:
        _cleanup_b2_and_accounts(app, emails)
