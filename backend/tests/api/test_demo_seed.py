"""演示数据接口测试（GoalRoute 2.0）：门控、鉴权、2.0 全链路集成、幂等与用户数据隔离。

需要容器 PostgreSQL（DATABASE_URL）；不可达时跳过，与其它 API 测试一致。
"""

from __future__ import annotations

import os
import uuid
from collections.abc import Iterator
from datetime import datetime, timedelta

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, text

from app.core.config import Settings
from app.core.db import session_scope
from app.core.timezone import USER_TIMEZONE
from app.main import create_app
from app.models.agent_memory import PersonalSkill
from app.models.entities import Stage, Task
from app.services.dream_consolidator import render_skill_markdown
from app.services.patrol import reset_patrol_cooldown

CSRF_COOKIE = "XSRF-TOKEN"
CSRF_HEADER = "X-XSRF-TOKEN"
PASSWORD = "correct-horse-battery"
DEMO_PREFIX = "演示 · "


def _require_database() -> None:
    url = os.environ.get("DATABASE_URL", "")
    if not url.startswith("postgresql"):
        pytest.skip("DATABASE_URL is not a PostgreSQL URL")
    engine = create_engine(url)
    try:
        with engine.connect() as connection:
            connection.execute(text("SELECT 1"))
    except Exception:
        engine.dispose()
        pytest.skip("PostgreSQL is not reachable")
    engine.dispose()


def _settings(*, demo_enabled: bool) -> Settings:
    settings = Settings.from_env()
    settings.demo_data_enabled = demo_enabled
    return settings


def _table_exists(session, table_name: str) -> bool:
    return (
        session.execute(
            text("SELECT to_regclass(:name)"),
            {"name": f"public.{table_name}"},
        ).scalar_one()
        is not None
    )


def _cleanup(app: FastAPI, emails: list[str]) -> None:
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

            for table in (
                "personal_skills",
                "patrol_alerts",
                "user_memory_items",
                "pending_telemetry_records",
                "review_cards",
                "goal_audits",
            ):
                if _table_exists(session, table):
                    session.execute(
                        text(f"DELETE FROM {table} WHERE user_id = ANY(:ids)"),
                        {"ids": ids},
                    )

            if _table_exists(session, "agent_messages"):
                session.execute(
                    text(
                        "DELETE FROM agent_messages WHERE session_id IN "
                        "(SELECT id FROM agent_sessions WHERE user_id = ANY(:ids)) "
                        "OR proposal_id IN (SELECT id FROM proposals WHERE user_id = ANY(:ids)) "
                        "OR attempt_id IN (SELECT id FROM planning_attempts WHERE user_id = ANY(:ids))"
                    ),
                    {"ids": ids},
                )
            if _table_exists(session, "agent_sessions"):
                session.execute(
                    text("DELETE FROM agent_sessions WHERE user_id = ANY(:ids)"),
                    {"ids": ids},
                )
            if _table_exists(session, "confirmation_executions"):
                session.execute(
                    text("DELETE FROM confirmation_executions WHERE user_id = ANY(:ids)"),
                    {"ids": ids},
                )
            if _table_exists(session, "proposals"):
                session.execute(
                    text("DELETE FROM proposals WHERE user_id = ANY(:ids)"),
                    {"ids": ids},
                )
            if _table_exists(session, "planning_traces"):
                session.execute(
                    text(
                        "DELETE FROM planning_traces WHERE goal_id IN "
                        "(SELECT id FROM goals WHERE user_id = ANY(:ids))"
                    ),
                    {"ids": ids},
                )
            if _table_exists(session, "planning_attempts"):
                session.execute(
                    text("DELETE FROM planning_attempts WHERE user_id = ANY(:ids)"),
                    {"ids": ids},
                )
            session.execute(
                text("DELETE FROM execution_logs WHERE user_id = ANY(:ids)"),
                {"ids": ids},
            )
            session.execute(
                text(
                    "DELETE FROM tasks WHERE goal_id IN "
                    "(SELECT id FROM goals WHERE user_id = ANY(:ids))"
                ),
                {"ids": ids},
            )
            session.execute(
                text(
                    "DELETE FROM stages WHERE goal_id IN "
                    "(SELECT id FROM goals WHERE user_id = ANY(:ids))"
                ),
                {"ids": ids},
            )
            session.execute(
                text("DELETE FROM goals WHERE user_id = ANY(:ids)"),
                {"ids": ids},
            )
            if _table_exists(session, "auth_sessions"):
                session.execute(
                    text("DELETE FROM auth_sessions WHERE user_id = ANY(:ids)"),
                    {"ids": ids},
                )
            session.execute(
                text("DELETE FROM users WHERE id = ANY(:ids)"),
                {"ids": ids},
            )
        session.commit()


@pytest.fixture()
def demo_client() -> Iterator[tuple[FastAPI, TestClient, list[str]]]:
    _require_database()
    reset_patrol_cooldown()
    app = create_app(_settings(demo_enabled=True))
    emails: list[str] = []
    with TestClient(app) as client:
        try:
            yield app, client, emails
        finally:
            reset_patrol_cooldown()
            _cleanup(app, emails)


def _unique_email() -> str:
    return f"demo-seed-{uuid.uuid4().hex}@example.com"


def _csrf(client: TestClient) -> str:
    response = client.get("/api/v1/auth/csrf")
    assert response.status_code == 204
    token = client.cookies.get(CSRF_COOKIE)
    assert token is not None
    return token


def _headers(client: TestClient) -> dict[str, str]:
    return {CSRF_HEADER: client.cookies.get(CSRF_COOKIE) or _csrf(client)}


def _register(client: TestClient, emails: list[str]) -> str:
    email = _unique_email()
    emails.append(email)
    response = client.post(
        "/api/v1/auth/register",
        json={"email": email, "password": PASSWORD, "displayName": "Demo"},
        headers=_headers(client),
    )
    assert response.status_code == 201, response.text
    return email


def _hhmm_to_minutes(hhmm: str) -> int:
    hour_str, minute_str = hhmm.split(":")
    return int(hour_str) * 60 + int(minute_str)


def _windows_cover(windows: list[str], start_hhmm: str, end_hhmm: str) -> bool:
    target_start = _hhmm_to_minutes(start_hhmm)
    target_end = _hhmm_to_minutes(end_hhmm)
    for window in windows:
        if "-" not in window:
            continue
        w_start_str, w_end_str = window.split("-", 1)
        w_start = _hhmm_to_minutes(w_start_str.strip())
        w_end = _hhmm_to_minutes(w_end_str.strip())
        if w_start <= target_start and w_end >= target_end:
            return True
    return False


def test_demo_routes_are_hidden_when_flag_is_off(
    demo_client: tuple[FastAPI, TestClient, list[str]],
) -> None:
    # 另起一个关闭开关的应用，验证 404 门控（demo_client 本身是打开的）。
    _require_database()
    app = create_app(_settings(demo_enabled=False))
    emails: list[str] = []
    with TestClient(app) as client:
        try:
            _register(client, emails)
            for path in ("/api/v1/demo/seed", "/api/v1/demo/reset"):
                response = client.post(path, headers=_headers(client))
                assert response.status_code == 404
                assert response.json()["error"]["code"] == "RESOURCE_NOT_FOUND"
        finally:
            _cleanup(app, emails)


def test_seed_and_reset_require_authentication(
    demo_client: tuple[FastAPI, TestClient, list[str]],
) -> None:
    _, client, _ = demo_client
    for path in ("/api/v1/demo/seed", "/api/v1/demo/reset"):
        response = client.post(path, headers={CSRF_HEADER: _csrf(client)})
        assert response.status_code == 401
        assert response.json()["error"]["code"] == "AUTH_REQUIRED"


def test_seed_populates_full_20_experience_and_b2_endpoints(
    demo_client: tuple[FastAPI, TestClient, list[str]],
) -> None:
    _, client, emails = demo_client
    _register(client, emails)
    today = datetime.now(USER_TIMEZONE).date()
    this_monday = today - timedelta(days=today.weekday())

    seeded = client.post("/api/v1/demo/seed", headers=_headers(client))
    assert seeded.status_code == 200, seeded.text
    body = seeded.json()
    assert body["seeded"] is True
    assert body["goalCount"] == 3
    assert len(body["goalIds"]) == 3
    assert body["taskCount"] >= 20
    assert body["logCount"] >= 15

    # 1) 3 dynamic-date goals (no hardcoded past dates) & flagship goal unambiguously at index 0
    goals = client.get("/api/v1/goals", headers=_headers(client)).json()
    assert len(goals) == 3
    # 4.0: demo goal titles are clean human titles without artificial "演示 · " prefix
    assert all(not goal["title"].startswith(DEMO_PREFIX) for goal in goals)
    for goal in goals:
        assert goal["dueDate"] is not None
        assert goal["dueDate"] >= today.isoformat()

    flagship_goal = goals[0]
    assert "Python" in flagship_goal["title"]
    assert flagship_goal["goalId"] == body["goalIds"][0]
    python_goal_id = flagship_goal["goalId"]
    assert flagship_goal["sourceVersion"] == "sv-4"

    detail = client.get(f"/api/v1/goals/{python_goal_id}", headers=_headers(client)).json()
    assert len(detail["stages"]) == 4
    assert len(detail["tasks"]) == 8
    assert {task["status"] for task in detail["tasks"]} >= {
        "COMPLETED",
        "IN_PROGRESS",
        "BLOCKED",
        "TODO",
    }

    # 2) 1 pending Proposal on primary goal
    proposals_resp = client.get(
        f"/api/v1/goals/{python_goal_id}/proposals", headers=_headers(client)
    )
    assert proposals_resp.status_code == 200, proposals_resp.text
    proposals = proposals_resp.json()
    assert len(proposals) == 1
    pending = proposals[0]
    assert pending["status"] == "PENDING_REVIEW"
    assert pending["mode"] == "ADJUSTMENT"
    assert pending["sourceVersion"] == "sv-4"
    assert pending["isStale"] is False
    diff_ops = {diff["operation"] for diff in pending["diffs"]}
    assert {"KEEP", "UPDATE", "CREATE"}.issubset(diff_ops)

    # 3) Plan Time Machine: sv-1..sv-4 frames and read-only historical reconstruction
    audits_resp = client.get(
        f"/api/v1/goals/{python_goal_id}/audits", headers=_headers(client)
    )
    assert audits_resp.status_code == 200, audits_resp.text
    audit_versions = {item["sourceVersionAfter"] for item in audits_resp.json()["items"]}
    assert {"sv-1", "sv-2", "sv-3", "sv-4"}.issubset(audit_versions)

    tl_resp = client.get(f"/api/v1/goals/{python_goal_id}/timeline")
    assert tl_resp.status_code == 200, tl_resp.text
    tl = tl_resp.json()
    assert tl["goalId"] == python_goal_id
    assert tl["currentVersion"] == "sv-4"
    assert [frame["revision"] for frame in tl["frames"]] == [1, 2, 3, 4]
    assert all(frame["changedCount"] > 0 and frame["label"] for frame in tl["frames"])

    frame_signatures: list[tuple[int, tuple[tuple[str, str, str | None], ...]]] = []
    frame_snapshots: dict[int, dict] = {}
    for rev in (1, 2, 3, 4):
        snap_resp = client.get(f"/api/v1/goals/{python_goal_id}/timeline/{rev}")
        assert snap_resp.status_code == 200, snap_resp.text
        snap = snap_resp.json()
        assert snap["revision"] == rev
        assert snap["sourceVersion"] == f"sv-{rev}"
        frame_snapshots[rev] = snap
        sig = (
            len(snap["stages"]),
            tuple(
                sorted(
                    (task["taskId"], task["status"], task["dueDate"])
                    for task in snap["tasks"]
                )
            ),
        )
        frame_signatures.append(sig)

    # Every frame 1..4 must represent a distinct task/stage state
    assert len(set(frame_signatures)) == 4
    assert len(frame_snapshots[1]["stages"]) == 3
    assert len(frame_snapshots[1]["tasks"]) == 6
    assert all(t["status"] == "TODO" for t in frame_snapshots[1]["tasks"])
    assert len(frame_snapshots[2]["stages"]) == 4
    assert len(frame_snapshots[2]["tasks"]) == 8
    assert sum(1 for t in frame_snapshots[2]["tasks"] if t["status"] == "COMPLETED") == 2
    assert sum(1 for t in frame_snapshots[3]["tasks"] if t["status"] == "COMPLETED") == 3
    assert sum(1 for t in frame_snapshots[4]["tasks"] if t["status"] == "COMPLETED") == 4
    assert any(t["status"] == "BLOCKED" for t in frame_snapshots[4]["tasks"])

    # Time-machine reads must remain strictly read-only
    live_after_tl = client.get(f"/api/v1/goals/{python_goal_id}").json()
    assert live_after_tl["goal"]["sourceVersion"] == "sv-4"

    # 4) Cognitive Twin profile: high confidence, ~1.35 optimismRatio, dual-peak golden windows
    cog_resp = client.get("/api/v1/assistant/cognitive-profile")
    assert cog_resp.status_code == 200, cog_resp.text
    cog = cog_resp.json()
    assert cog["confidence"] == "high"
    assert cog["sampleCount"] >= 10
    assert 1.2 <= cog["optimismRatio"] <= 1.55
    assert len(cog["energyCurve24h"]) == 24

    curve_by_hour = {entry["hour"]: entry["score"] for entry in cog["energyCurve24h"]}
    morning_peak = max(curve_by_hour[h] for h in (9, 10, 11))
    evening_peak = max(curve_by_hour[h] for h in (19, 20, 21))
    midday_trough = min(curve_by_hour[h] for h in (13, 14, 15, 16))
    night_trough = min(curve_by_hour[h] for h in (1, 2, 3, 4, 5))
    assert morning_peak > midday_trough
    assert morning_peak > night_trough
    assert evening_peak > midday_trough
    assert evening_peak > night_trough

    assert _windows_cover(cog["goldenWindows"], "09:00", "11:30"), cog["goldenWindows"]
    assert _windows_cover(cog["goldenWindows"], "19:30", "21:30"), cog["goldenWindows"]
    assert {"学习", "项目", "健康"}.issubset({c["category"] for c in cog["byCategory"]})
    assert len(cog["frictionCandidates"]) >= 1

    # 5) Proactive Patrol: 3 seeded alerts + patrol/run detects overload & blocked without duplicating
    seeded_alerts_resp = client.get("/api/v1/assistant/patrol/alerts")
    assert seeded_alerts_resp.status_code == 200, seeded_alerts_resp.text
    seeded_alerts = seeded_alerts_resp.json()["items"]
    assert len(seeded_alerts) == 3
    seeded_by_rule = {item["ruleCode"]: item["alertId"] for item in seeded_alerts}
    assert set(seeded_by_rule.keys()) == {
        "CROSS_GOAL_OVERLOAD",
        "BLOCKED_CASCADE",
        "DEADLINE_RISK",
    }

    run_resp = client.post("/api/v1/assistant/patrol/run", headers=_headers(client))
    assert run_resp.status_code == 200, run_resp.text
    run_body = run_resp.json()
    assert run_body["ranTick"] is True
    after_run_items = run_body["items"]
    after_rules = [item["ruleCode"] for item in after_run_items]
    assert "CROSS_GOAL_OVERLOAD" in after_rules
    assert "BLOCKED_CASCADE" in after_rules
    # No duplicates of pre-seeded open alerts (refreshed in-place with same alertId)
    for rule in ("CROSS_GOAL_OVERLOAD", "BLOCKED_CASCADE", "DEADLINE_RISK"):
        matching = [item for item in after_run_items if item["ruleCode"] == rule]
        assert len(matching) == 1, f"Duplicate alerts for {rule}: {matching}"
        assert matching[0]["alertId"] == seeded_by_rule[rule]

    # Second force run produces identical alert IDs with zero duplicates
    run_again = client.post("/api/v1/assistant/patrol/run", headers=_headers(client))
    assert run_again.status_code == 200, run_again.text
    assert {item["alertId"] for item in run_again.json()["items"]} == {
        item["alertId"] for item in after_run_items
    }

    # 6) Auditable Personal Memory Graph: 5 nodes, same_tag + supersedes edges, healthy drift
    mem_resp = client.get("/api/v1/memory/graph")
    assert mem_resp.status_code == 200, mem_resp.text
    mem = mem_resp.json()
    assert len(mem["nodes"]) == 5
    assert {node["kind"] for node in mem["nodes"]} == {"PREFERENCE", "HABIT", "LESSON", "FACT"}
    edge_relations = {edge["relation"] for edge in mem["edges"]}
    assert "same_tag" in edge_relations
    assert "supersedes" in edge_relations
    assert mem["drift"]["status"] == "healthy"
    assert mem["drift"]["avgRecallConfidence"] >= 0.8

    # 7) Global Calendar: 3 goals, scheduled items, and cross-goal overload week
    cal_resp = client.get(
        "/api/v1/calendar/global",
        params={
            "from": (this_monday - timedelta(days=14)).isoformat(),
            "to": (this_monday + timedelta(days=27)).isoformat(),
        },
    )
    assert cal_resp.status_code == 200, cal_resp.text
    cal = cal_resp.json()
    assert len(cal["goals"]) == 3
    assert len(cal["items"]) >= 15
    assert any(week["ratio"] > 1.0 for week in cal["weeklyPortfolioLoad"])

    # 8) Pending Telemetry: 3 records (github / leetcode / anki)
    tel_resp = client.get("/api/v1/telemetry/pending")
    assert tel_resp.status_code == 200, tel_resp.text
    tel_items = tel_resp.json()["items"]
    assert len(tel_items) == 3
    assert {item["source"] for item in tel_items} == {"github", "leetcode", "anki"}
    assert all(item["status"] == "PENDING" for item in tel_items)

    # 9) SM-2 Review Cards Due Today: 4 due cards
    cards_resp = client.get("/api/v1/learning/review-cards/due")
    assert cards_resp.status_code == 200, cards_resp.text
    cards_body = cards_resp.json()
    assert cards_body["dueCount"] == 4
    assert len(cards_body["items"]) == 4
    assert all(card["dueDate"] == today.isoformat() for card in cards_body["items"])

    # 10) Personal Skills: 2 pre-seeded Chinese SKILL.md demo cards immediately available
    skills_resp = client.get("/api/v1/assistant/skills")
    assert skills_resp.status_code == 200, skills_resp.text
    skill_items = skills_resp.json()["items"]
    assert len(skill_items) == 2
    assert all(item["slug"].startswith("demo-") for item in skill_items)
    assert all(item["enabled"] is True for item in skill_items)
    assert all(isinstance(item["markdownBody"], str) and item["markdownBody"].strip() for item in skill_items)


def test_seed_idempotency_and_reset_preserves_user_data_across_all_20_entities(
    demo_client: tuple[FastAPI, TestClient, list[str]],
) -> None:
    app, client, emails = demo_client
    _register(client, emails)
    today = datetime.now(USER_TIMEZONE).date()

    # 1) Create user-owned goal + blocked task (to generate a user-owned patrol alert)
    own_goal_resp = client.post(
        "/api/v1/goals",
        json={
            "title": "用户自己的目标",
            "category": "工程",
            "priority": "中",
            "dueDate": (today + timedelta(days=45)).isoformat(),
            "weeklyAvailableMinutes": 60,
        },
        headers=_headers(client),
    )
    assert own_goal_resp.status_code == 201, own_goal_resp.text
    own_goal_id = own_goal_resp.json()["goalId"]

    with session_scope(app.state.session_factory) as session:
        own_goal_row = session.execute(
            text("SELECT id, user_id FROM goals WHERE public_id = :pid"),
            {"pid": own_goal_id},
        ).one()
        own_goal_pk, own_user_pk = int(own_goal_row[0]), int(own_goal_row[1])
        own_stage = Stage(goal_id=own_goal_pk, title="用户自建阶段", order_index=1)
        session.add(own_stage)
        session.flush()
        own_blocked_task = Task(
            goal_id=own_goal_pk,
            stage_id=own_stage.id,
            title="用户自建受阻任务",
            status="BLOCKED",
            due_date=today + timedelta(days=20),
            priority="高",
            planned_minutes=60,
            completion_criteria="解除阻塞",
        )
        session.add(own_blocked_task)
        own_skill = PersonalSkill(
            user_id=own_user_pk,
            slug="user-custom-focus",
            title="用户自建专注方法卡",
            trigger_condition="进行每周架构评审前",
            strategy="先用 15 分钟写下核心决策问题，再进入 45 分钟深潜评审。",
            markdown_body=render_skill_markdown(
                slug="user-custom-focus",
                title="用户自建专注方法卡",
                trigger_condition="进行每周架构评审前",
                strategy="先用 15 分钟写下核心决策问题，再进入 45 分钟深潜评审。",
                confidence=0.9,
                source_log_count=3,
            ),
            enabled=True,
            confidence=0.9,
            source_log_count=3,
        )
        session.add(own_skill)
        session.flush()
        own_skill_id = own_skill.public_id
        session.commit()

    # Generate user's own BLOCKED_CASCADE patrol alert before seeding demo
    own_patrol = client.post("/api/v1/assistant/patrol/run", headers=_headers(client))
    assert own_patrol.status_code == 200, own_patrol.text
    own_alerts = [
        item for item in own_patrol.json()["items"] if item["goalId"] == own_goal_id
    ]
    assert len(own_alerts) == 1
    own_alert_id = own_alerts[0]["alertId"]

    # 2) Create user-owned memories (one linked to user goal, one global goalId=None)
    own_mem_1 = client.post(
        "/api/v1/memory/events",
        json={
            "goalId": own_goal_id,
            "kind": "PREFERENCE",
            "content": "用户自建记忆：每周五下午复盘架构文档",
            "tags": ["custom_user_tag"],
            "confidence": 0.91,
        },
        headers=_headers(client),
    )
    assert own_mem_1.status_code == 201, own_mem_1.text
    own_mem_2 = client.post(
        "/api/v1/memory/events",
        json={
            "kind": "FACT",
            "content": "用户自建全局记忆：偏好番茄钟 45 分钟节奏",
            "tags": ["custom_global"],
            "confidence": 0.88,
        },
        headers=_headers(client),
    )
    assert own_mem_2.status_code == 201, own_mem_2.text
    own_mem_ids = {own_mem_1.json()["memoryId"], own_mem_2.json()["memoryId"]}

    # 3) Create user-owned pending telemetry record
    own_tel = client.post(
        "/api/v1/telemetry/ingest",
        json={
            "source": "github",
            "externalEventId": "user_custom_pr_999",
            "goalId": own_goal_id,
            "title": "用户自己的 PR #999",
            "summary": "个人仓库功能提交",
            "observedMinutes": 40,
            "payload": {"repo": "me/personal"},
        },
        headers=_headers(client),
    )
    assert own_tel.status_code == 201, own_tel.text
    own_tel_id = own_tel.json()["recordId"]

    # 4) Create user-owned review cards (one linked to user goal, one unlinked)
    own_card_1 = client.post(
        "/api/v1/learning/review-cards",
        json={
            "goalId": own_goal_id,
            "front": "用户自建卡片 1 正面",
            "back": "用户自建卡片 1 背面",
        },
        headers=_headers(client),
    )
    assert own_card_1.status_code == 201, own_card_1.text
    own_card_2 = client.post(
        "/api/v1/learning/review-cards",
        json={
            "front": "用户自建全局卡片 2 正面",
            "back": "用户自建全局卡片 2 背面",
        },
        headers=_headers(client),
    )
    assert own_card_2.status_code == 201, own_card_2.text
    own_card_ids = {own_card_1.json()["cardId"], own_card_2.json()["cardId"]}

    # Seed demo data once
    first_seed = client.post("/api/v1/demo/seed", headers=_headers(client))
    assert first_seed.status_code == 200, first_seed.text
    assert first_seed.json()["goalCount"] == 3

    assert len(client.get("/api/v1/goals").json()) == 4
    assert len(client.get("/api/v1/memory/graph").json()["nodes"]) == 7
    assert len(client.get("/api/v1/telemetry/pending").json()["items"]) == 4
    assert client.get("/api/v1/learning/review-cards/due").json()["dueCount"] == 6
    assert len(client.get("/api/v1/assistant/skills").json()["items"]) == 3

    # Re-seed must be 100% idempotent (replace demo data cleanly, never duplicate)
    second_seed = client.post("/api/v1/demo/seed", headers=_headers(client))
    assert second_seed.status_code == 200, second_seed.text
    assert second_seed.json()["goalCount"] == 3
    assert len(client.get("/api/v1/goals").json()) == 4
    assert len(client.get("/api/v1/memory/graph").json()["nodes"]) == 7
    assert len(client.get("/api/v1/telemetry/pending").json()["items"]) == 4
    assert client.get("/api/v1/learning/review-cards/due").json()["dueCount"] == 6
    assert len(client.get("/api/v1/assistant/skills").json()["items"]) == 3

    # Run patrol on the mixed portfolio so demo alerts get refreshed in-place (preserving demoSeed)
    mixed_patrol = client.post("/api/v1/assistant/patrol/run", headers=_headers(client))
    assert mixed_patrol.status_code == 200, mixed_patrol.text
    mixed_alert_ids = {item["alertId"] for item in mixed_patrol.json()["items"]}
    assert own_alert_id in mixed_alert_ids
    assert len(mixed_alert_ids) >= 4

    # Reset demo data -> removes ONLY demo goals + demo 2.0 records; keeps ALL user records intact
    reset = client.post("/api/v1/demo/reset", headers=_headers(client))
    assert reset.status_code == 200, reset.text
    assert reset.json()["removedGoals"] == 3

    remaining_goals = client.get("/api/v1/goals").json()
    assert [goal["title"] for goal in remaining_goals] == ["用户自己的目标"]

    remaining_memories = client.get("/api/v1/memory/graph").json()["nodes"]
    assert {node["memoryId"] for node in remaining_memories} == own_mem_ids

    remaining_alerts = client.get("/api/v1/assistant/patrol/alerts").json()["items"]
    assert [item["alertId"] for item in remaining_alerts] == [own_alert_id]

    remaining_telemetry = client.get("/api/v1/telemetry/pending").json()["items"]
    assert [item["recordId"] for item in remaining_telemetry] == [own_tel_id]

    remaining_cards = client.get("/api/v1/learning/review-cards/due").json()
    assert remaining_cards["dueCount"] == 2
    assert {card["cardId"] for card in remaining_cards["items"]} == own_card_ids

    remaining_skills = client.get("/api/v1/assistant/skills").json()["items"]
    assert [item["skillId"] for item in remaining_skills] == [own_skill_id]
    assert [item["slug"] for item in remaining_skills] == ["user-custom-focus"]

    # Second reset when no demo data remains is a clean no-op
    reset_again = client.post("/api/v1/demo/reset", headers=_headers(client))
    assert reset_again.status_code == 200, reset_again.text
    assert reset_again.json()["removedGoals"] == 0
