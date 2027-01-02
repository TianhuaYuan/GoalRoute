"""B2 tests for cognitive profile and lazy proactive patrol (§3.5)."""

from __future__ import annotations

import uuid
from datetime import UTC, datetime, timedelta

from fastapi.testclient import TestClient
from sqlalchemy import text

from app.core.config import Settings
from app.core.db import session_scope
from app.core.timezone import USER_TIMEZONE
from app.main import create_app
from app.models.entities import ExecutionLog, GoalAudit, Stage, Task
from app.services.patrol import reset_patrol_cooldown
from tests.api._support import (
    create_goal,
    headers,
    register,
    require_database,
)
from tests.test_b2_calendar_global import _cleanup_b2_and_accounts


def test_cognitive_profile_cold_start_and_ewma_with_logs() -> None:
    require_database()
    app = create_app(Settings.from_env())
    emails: list[str] = []
    try:
        with TestClient(app) as client:
            # Unauthenticated -> 401
            assert client.get("/api/v1/assistant/cognitive-profile").status_code == 401

            register(client, emails, prefix="b2-cog-cold")
            # Cold-start: zero goals/logs -> confidence == "low", safe priors
            cold_resp = client.get("/api/v1/assistant/cognitive-profile")
            assert cold_resp.status_code == 200, cold_resp.text
            cold = cold_resp.json()
            assert cold["sampleCount"] == 0
            assert cold["confidence"] == "low"
            assert cold["optimismRatio"] == 1.0
            assert cold["completionRate30d"] == 0.0
            assert cold["deferralRateOver90m"] == 0.0
            assert cold["byCategory"] == []
            assert len(cold["energyCurve24h"]) == 24
            assert len(cold["goldenWindows"]) >= 1
            assert cold["frictionCandidates"] == []

        # User with rich logs + deferrals
        with TestClient(app) as client_rich:
            register(client_rich, emails, prefix="b2-cog-rich")
            g_resp = client_rich.post(
                "/api/v1/goals",
                json={
                    "title": "算法专项突破",
                    "category": "学习",
                    "priority": "高",
                    "weeklyAvailableMinutes": 300,
                },
                headers=headers(client_rich),
            )
            assert g_resp.status_code == 201
            goal_pid = g_resp.json()["goalId"]

            today = datetime.now(USER_TIMEZONE).date()
            now_utc = datetime.now(UTC)

            with session_scope(app.state.session_factory) as session:
                row = session.execute(
                    text("SELECT id, user_id FROM goals WHERE public_id = :pid"),
                    {"pid": goal_pid},
                ).one()
                goal_id, user_id = int(row[0]), int(row[1])
                stage = Stage(goal_id=goal_id, title="阶段1", order_index=1)
                session.add(stage)
                session.flush()

                # Seed 4 completed tasks where actual = 1.5x planned (90m vs 60m)
                for idx in range(4):
                    t = Task(
                        goal_id=goal_id,
                        stage_id=stage.id,
                        title=f"编码任务 {idx + 1}",
                        status="COMPLETED",
                        due_date=today - timedelta(days=idx),
                        priority="高",
                        planned_minutes=60,
                        completion_criteria="通过单测",
                        completed_at=now_utc - timedelta(days=idx),
                    )
                    session.add(t)
                    session.flush()
                    session.add(
                        ExecutionLog(
                            user_id=user_id,
                            goal_id=goal_id,
                            task_id=t.id,
                            actual_minutes=90,
                            content="完成编码并调试",
                            recorded_at=now_utc - timedelta(days=idx),
                        )
                    )

                # Seed 1 heavy incomplete task (>90m) with 3 deferrals -> frictionCandidate
                heavy = Task(
                    goal_id=goal_id,
                    stage_id=stage.id,
                    title="大型重构任务",
                    status="TODO",
                    due_date=today + timedelta(days=3),
                    priority="高",
                    planned_minutes=150,
                    completion_criteria="全部模块迁移",
                )
                session.add(heavy)
                session.flush()
                for d_idx in range(3):
                    session.add(
                        GoalAudit(
                            user_id=user_id,
                            goal_id=goal_id,
                            entity_type="TASK",
                            entity_public_id=heavy.public_id,
                            operation="UPDATE",
                            before_snapshot={
                                "dueDate": (today + timedelta(days=d_idx)).isoformat()
                            },
                            after_snapshot={
                                "dueDate": (today + timedelta(days=d_idx + 1)).isoformat()
                            },
                            source_version_before=d_idx + 1,
                            source_version_after=d_idx + 2,
                            actor="USER",
                        )
                    )
                session.commit()

            prof_resp = client_rich.get("/api/v1/assistant/cognitive-profile")
            assert prof_resp.status_code == 200, prof_resp.text
            prof = prof_resp.json()
            assert prof["sampleCount"] == 4
            assert prof["confidence"] in {"medium", "high"}
            assert prof["optimismRatio"] > 1.05
            assert prof["completionRate30d"] > 0.5
            assert prof["deferralRateOver90m"] == 1.0
            assert any(c["category"] == "学习" and c["sampleCount"] == 4 for c in prof["byCategory"])
            assert len(prof["energyCurve24h"]) == 24
            assert any(fc["taskId"] == heavy.public_id and fc["deferralCount"] == 3 for fc in prof["frictionCandidates"])
    finally:
        _cleanup_b2_and_accounts(app, emails)


def test_patrol_five_rules_dedup_cooldown_force_run_and_dismiss_isolation() -> None:
    require_database()
    reset_patrol_cooldown()
    app = create_app(Settings.from_env())
    emails: list[str] = []
    try:
        with TestClient(app) as client_a, TestClient(app) as client_b:
            register(client_a, emails, prefix="b2-patrol-a")
            register(client_b, emails, prefix="b2-patrol-b")

            # Goal 1: stale (>=10d old, no logs) + deadline risk + blocked + chronic deferral + overload
            g1_resp = client_a.post(
                "/api/v1/goals",
                json={
                    "title": "后端重构目标",
                    "category": "工程",
                    "priority": "高",
                    "dueDate": (datetime.now(USER_TIMEZONE).date() + timedelta(days=2)).isoformat(),
                    "weeklyAvailableMinutes": 240,
                },
                headers=headers(client_a),
            )
            assert g1_resp.status_code == 201
            g1_pid = g1_resp.json()["goalId"]

            # Goal 2: contributes to CROSS_GOAL_OVERLOAD in same week
            g2_resp = client_a.post(
                "/api/v1/goals",
                json={
                    "title": "论文撰写目标",
                    "category": "写作",
                    "priority": "高",
                    "weeklyAvailableMinutes": 240,
                },
                headers=headers(client_a),
            )
            assert g2_resp.status_code == 201
            g2_pid = g2_resp.json()["goalId"]

            today = datetime.now(USER_TIMEZONE).date()
            monday = today - timedelta(days=today.weekday())
            in_week_due = monday + timedelta(days=3)
            old_ts = datetime.now(UTC) - timedelta(days=12)

            with session_scope(app.state.session_factory) as session:
                g1_row = session.execute(
                    text("SELECT id, user_id FROM goals WHERE public_id = :pid"),
                    {"pid": g1_pid},
                ).one()
                g1_id, user_a_id = int(g1_row[0]), int(g1_row[1])
                g2_id = int(
                    session.execute(
                        text("SELECT id FROM goals WHERE public_id = :pid"),
                        {"pid": g2_pid},
                    ).scalar_one()
                )
                # Backdate g1.created_at so STALE_GOAL triggers
                session.execute(
                    text("UPDATE goals SET created_at = :ts WHERE id = :gid"),
                    {"ts": old_ts, "gid": g1_id},
                )

                s1 = Stage(goal_id=g1_id, title="阶段1", order_index=1)
                s2 = Stage(goal_id=g2_id, title="阶段2", order_index=1)
                session.add_all([s1, s2])
                session.flush()

                # Blocked task in g1 -> BLOCKED_CASCADE + contributes to DEADLINE_RISK + OVERLOAD
                t_blocked = Task(
                    goal_id=g1_id,
                    stage_id=s1.id,
                    title="卡住的接口联调",
                    status="BLOCKED",
                    due_date=in_week_due,
                    priority="高",
                    planned_minutes=200,
                    completion_criteria="联调通过",
                )
                # Chronic deferral task in g1 -> CHRONIC_DEFERRAL + OVERLOAD
                t_deferred = Task(
                    goal_id=g1_id,
                    stage_id=s1.id,
                    title="屡次推迟的压测",
                    status="TODO",
                    due_date=in_week_due,
                    priority="高",
                    planned_minutes=200,
                    completion_criteria="压测报告",
                )
                # Task in g2 -> pushes total planned this week to 200+200+250 = 650 > 480 capacity
                t_g2 = Task(
                    goal_id=g2_id,
                    stage_id=s2.id,
                    title="第三章初稿",
                    status="TODO",
                    due_date=in_week_due,
                    priority="高",
                    planned_minutes=250,
                    completion_criteria="完成3000字",
                )
                session.add_all([t_blocked, t_deferred, t_g2])
                session.flush()

                for i in range(2):
                    session.add(
                        GoalAudit(
                            user_id=user_a_id,
                            goal_id=g1_id,
                            entity_type="TASK",
                            entity_public_id=t_deferred.public_id,
                            operation="UPDATE",
                            before_snapshot={
                                "dueDate": (today + timedelta(days=i)).isoformat()
                            },
                            after_snapshot={
                                "dueDate": (today + timedelta(days=i + 1)).isoformat()
                            },
                            source_version_before=i + 1,
                            source_version_after=i + 2,
                            actor="USER",
                        )
                    )
                session.commit()

            # 1) Lazy tick=true runs patrol and emits all 5 rules
            first = client_a.get("/api/v1/assistant/patrol/alerts", params={"tick": "true"})
            assert first.status_code == 200, first.text
            body1 = first.json()
            assert body1["ranTick"] is True
            rule_codes = {item["ruleCode"] for item in body1["items"]}
            assert rule_codes == {
                "STALE_GOAL",
                "DEADLINE_RISK",
                "BLOCKED_CASCADE",
                "CROSS_GOAL_OVERLOAD",
                "CHRONIC_DEFERRAL",
            }
            initial_count = len(body1["items"])

            # 2) Immediate second tick=true is throttled by 6h cooldown
            second = client_a.get("/api/v1/assistant/patrol/alerts", params={"tick": "true"})
            assert second.status_code == 200, second.text
            body2 = second.json()
            assert body2["ranTick"] is False
            assert len(body2["items"]) == initial_count

            # 3) POST /assistant/patrol/run forces fresh evaluation AND deduplicates (no duplicate rows)
            forced = client_a.post("/api/v1/assistant/patrol/run", headers=headers(client_a))
            assert forced.status_code == 200, forced.text
            body3 = forced.json()
            assert body3["ranTick"] is True
            assert len(body3["items"]) == initial_count

            target_alert_id = body3["items"][0]["alertId"]

            # 4) Cross-user isolation: user B cannot see or dismiss user A's alert
            create_goal(client_b, title="B's clean goal")
            b_alerts = client_b.get("/api/v1/assistant/patrol/alerts")
            assert b_alerts.status_code == 200
            assert all(item["alertId"] != target_alert_id for item in b_alerts.json()["items"])

            cross_dismiss = client_b.post(
                f"/api/v1/assistant/patrol/alerts/{target_alert_id}/dismiss",
                headers=headers(client_b),
            )
            assert cross_dismiss.status_code == 404
            assert cross_dismiss.json()["error"]["code"] == "RESOURCE_NOT_FOUND"

            # Unknown alertId -> 404
            unknown_dismiss = client_a.post(
                f"/api/v1/assistant/patrol/alerts/{uuid.uuid4().hex[:26]}/dismiss",
                headers=headers(client_a),
            )
            assert unknown_dismiss.status_code == 404

            # 5) Owner dismiss succeeds -> status DISMISSED, removed from OPEN list
            dismiss = client_a.post(
                f"/api/v1/assistant/patrol/alerts/{target_alert_id}/dismiss",
                headers=headers(client_a),
            )
            assert dismiss.status_code == 200, dismiss.text
            dismissed = dismiss.json()
            assert dismissed["alertId"] == target_alert_id
            assert dismissed["status"] == "DISMISSED"
            assert dismissed["resolvedAt"] is not None

            after_dismiss = client_a.get("/api/v1/assistant/patrol/alerts")
            assert after_dismiss.status_code == 200
            assert all(
                item["alertId"] != target_alert_id for item in after_dismiss.json()["items"]
            )
    finally:
        reset_patrol_cooldown()
        _cleanup_b2_and_accounts(app, emails)
