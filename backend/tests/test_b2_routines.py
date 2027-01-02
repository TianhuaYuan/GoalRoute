"""B2 Round 4 tests for migration 0015 and scheduled personal agent routines (§7.1, §7.5).

Covers:
- Migration 0015_agent_routines full upgrade/downgrade/upgrade reversibility
- Auth (401) & CSRF (403) enforcement on GET / PATCH / POST endpoints
- Idempotent first-visit initialization of 4 Chinese default routines (08:30, 14:00, 22:00, 20:30)
- PATCH updates (enabled, scheduleLabel, pushToWechat) + validation (422)
- POST /run real domain side effects for all 4 kinds (morning_brief, overload_patrol,
  dream_consolidate, review_nudge), runCount increment, lastRunAt/lastSummary persistence,
  natural Chinese highlights, and safe pushToWechat without 500
- Cross-user 404 RESOURCE_NOT_FOUND matrix & zero cross-user leakage
- Multi-goal boundary stress (0 goals, 1 goal, 5 goals)
- Strict camelCase JSON & zero dev jargon audit
"""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

from alembic.config import Config
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, inspect, text

from alembic import command
from app.core.config import Settings
from app.core.db import session_scope
from app.core.timezone import USER_TIMEZONE
from app.main import create_app
from app.models.channels_telemetry import ReviewCard
from app.models.entities import ExecutionLog, Stage, Task
from tests.api._support import (
    CSRF_HEADER,
    create_goal,
    error_code,
    headers,
    register,
    require_database,
)
from tests.test_b2_calendar_global import _cleanup_b2_and_accounts

BACKEND_ROOT = Path(__file__).resolve().parents[1]

EXPECTED_ROUTINE_KEYS: set[str] = {
    "routineId",
    "slug",
    "title",
    "description",
    "scheduleLabel",
    "kind",
    "enabled",
    "pushToWechat",
    "lastRunAt",
    "lastSummary",
    "runCount",
    "createdAt",
    "updatedAt",
}

EXPECTED_RUN_KEYS: set[str] = {
    "routine",
    "summary",
    "highlights",
    "pushedToWechat",
}

FORBIDDEN_JARGON_SUBSTRINGS: tuple[str, ...] = (
    "#dream-calibration",
    "dream-calibration",
    "dream-consolidated",
    "provider=mock",
    "ULID",
    "Confirm Apply",
)


def _has_cjk(value: str) -> bool:
    return any("\u4e00" <= ch <= "\u9fff" for ch in value)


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
        # Standalone CAS acronym check (avoid false positive on lowercase English words)
        assert " CAS " not in f" {value} ", f"Forbidden dev jargon 'CAS' at {path}: {value!r}"
    elif isinstance(value, dict):
        for key, item in value.items():
            _assert_no_dev_jargon(item, f"{path}.{key}")
    elif isinstance(value, list):
        for idx, item in enumerate(value):
            _assert_no_dev_jargon(item, f"{path}[{idx}]")


def _cleanup_routines_and_accounts(app: Any, emails: list[str]) -> None:
    if not emails:
        return
    with session_scope(app.state.session_factory) as session:
        for email in emails:
            ids = [
                row[0]
                for row in session.execute(
                    text("SELECT id FROM users WHERE lower(email) = :email"),
                    {"email": email.lower()},
                ).all()
            ]
            if not ids:
                continue
            for table in (
                "agent_routines",
                "personal_skills",
                "review_cards",
                "pending_telemetry_records",
                "wechat_bindings",
            ):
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
    _cleanup_b2_and_accounts(app, emails)


def test_alembic_0015_upgrade_downgrade_reversibility() -> None:
    """Migration 0015_agent_routines cleanly upgrades, downgrades to 0014, and re-upgrades."""
    require_database()
    settings = Settings.from_env()
    cfg = Config(str(BACKEND_ROOT / "alembic.ini"))
    cfg.set_main_option("script_location", str(BACKEND_ROOT / "alembic"))

    engine = create_engine(settings.database_url)
    try:
        # 1) Upgrade to head -> verify agent_routines table, columns, unique constraint, and user_id index
        command.upgrade(cfg, "head")
        with engine.connect() as conn:
            inspector = inspect(conn)
            tables = set(inspector.get_table_names())
            assert "agent_routines" in tables

            cols = {c["name"] for c in inspector.get_columns("agent_routines")}
            assert {
                "id",
                "public_id",
                "user_id",
                "slug",
                "title",
                "description",
                "schedule_label",
                "kind",
                "enabled",
                "push_to_wechat",
                "last_run_at",
                "last_summary",
                "run_count",
                "created_at",
                "updated_at",
            }.issubset(cols)

            indexes = inspector.get_indexes("agent_routines")
            index_names = {idx["name"] for idx in indexes}
            assert "ix_agent_routines_user_id" in index_names
            assert any(idx["column_names"] == ["user_id"] for idx in indexes)

            uqs = inspector.get_unique_constraints("agent_routines")
            assert any(set(uq["column_names"]) == {"user_id", "slug"} for uq in uqs)

            rev = conn.execute(text("SELECT version_num FROM alembic_version")).scalar_one()
            assert rev in {"0015_agent_routines", "0016_open_mcp_and_tokens"}

        # 2) Downgrade to 0014_personal_skills_and_dream -> verify agent_routines dropped
        command.downgrade(cfg, "0014_personal_skills_and_dream")
        with engine.connect() as conn:
            tables_down = set(inspect(conn).get_table_names())
            assert "agent_routines" not in tables_down
            assert "personal_skills" in tables_down
            rev_down = conn.execute(text("SELECT version_num FROM alembic_version")).scalar_one()
            assert rev_down == "0014_personal_skills_and_dream"

        # 3) Upgrade back to head -> verify agent_routines & user_id index restored
        command.upgrade(cfg, "head")
        with engine.connect() as conn:
            inspector = inspect(conn)
            tables_up = set(inspector.get_table_names())
            assert "agent_routines" in tables_up
            indexes_up = inspector.get_indexes("agent_routines")
            assert "ix_agent_routines_user_id" in {idx["name"] for idx in indexes_up}
            rev_up = conn.execute(text("SELECT version_num FROM alembic_version")).scalar_one()
            assert rev_up in {"0015_agent_routines", "0016_open_mcp_and_tokens"}
    finally:
        command.upgrade(cfg, "head")
        engine.dispose()


def test_routines_init_patch_and_run_all_four_kinds_with_wechat_push() -> None:
    """First-visit init, PATCH updates, real side-effect runs for all 4 kinds, and WeChat push."""
    require_database()
    app = create_app(Settings.from_env())
    emails: list[str] = []
    try:
        with TestClient(app) as client:
            # 1) Unauthenticated -> 401
            assert client.get("/api/v1/agent/routines").status_code == 401
            assert (
                client.patch("/api/v1/agent/routines/fake_id", json={"enabled": False}).status_code
                == 401
            )
            assert client.post("/api/v1/agent/routines/fake_id/run").status_code == 401

            register(client, emails, prefix="b2-rt-main")

            # 2) First GET idempotently initializes 4 Chinese default routines
            r1 = client.get("/api/v1/agent/routines")
            assert r1.status_code == 200, r1.text
            body1 = r1.json()
            _assert_strict_camel_case(body1)
            _assert_no_dev_jargon(body1)

            items1 = body1["items"]
            assert len(items1) == 4
            by_kind = {item["kind"]: item for item in items1}
            assert set(by_kind.keys()) == {
                "morning_brief",
                "overload_patrol",
                "dream_consolidate",
                "review_nudge",
            }
            for item in items1:
                assert set(item.keys()) == EXPECTED_ROUTINE_KEYS
                assert _has_cjk(item["title"])
                assert _has_cjk(item["description"])
                assert _has_cjk(item["scheduleLabel"])
                assert item["enabled"] is True
                assert item["pushToWechat"] is False
                assert item["lastRunAt"] is None
                assert item["lastSummary"] is None
                assert item["runCount"] == 0

            assert "08:30" in by_kind["morning_brief"]["scheduleLabel"]
            assert "14:00" in by_kind["overload_patrol"]["scheduleLabel"]
            assert "22:00" in by_kind["dream_consolidate"]["scheduleLabel"]
            assert "20:30" in by_kind["review_nudge"]["scheduleLabel"]

            # Repeated GET returns exact same 4 routineIds with no duplicates
            r2 = client.get("/api/v1/agent/routines")
            assert r2.status_code == 200, r2.text
            items2 = r2.json()["items"]
            assert [it["routineId"] for it in items2] == [it["routineId"] for it in items1]

            # 3) CSRF check on PATCH and POST /run
            morning_id = by_kind["morning_brief"]["routineId"]
            assert (
                client.patch(
                    f"/api/v1/agent/routines/{morning_id}",
                    json={"enabled": False},
                ).status_code
                == 403
            )
            assert (
                client.patch(
                    f"/api/v1/agent/routines/{morning_id}",
                    json={"enabled": False},
                    headers={CSRF_HEADER: "wrong-csrf"},
                ).status_code
                == 403
            )
            assert client.post(f"/api/v1/agent/routines/{morning_id}/run").status_code == 403

            # 4) PATCH enabled, scheduleLabel, pushToWechat
            patch_resp = client.patch(
                f"/api/v1/agent/routines/{morning_id}",
                json={
                    "enabled": False,
                    "scheduleLabel": "工作日 08:15",
                    "pushToWechat": True,
                },
                headers=headers(client),
            )
            assert patch_resp.status_code == 200, patch_resp.text
            patched = patch_resp.json()
            _assert_strict_camel_case(patched)
            _assert_no_dev_jargon(patched)
            assert patched["routineId"] == morning_id
            assert patched["enabled"] is False
            assert patched["scheduleLabel"] == "工作日 08:15"
            assert patched["pushToWechat"] is True

            # Invalid scheduleLabel (whitespace only) -> 422
            bad_patch = client.patch(
                f"/api/v1/agent/routines/{morning_id}",
                json={"scheduleLabel": "   "},
                headers=headers(client),
            )
            assert bad_patch.status_code == 422

            # Seed realistic multi-goal data, execution logs, overload, and review cards
            today = datetime.now(USER_TIMEZONE).date()
            now_utc = datetime.now(UTC)
            g1 = client.post(
                "/api/v1/goals",
                json={
                    "title": "后端系统架构冲刺",
                    "category": "工程",
                    "priority": "高",
                    "dueDate": (today + timedelta(days=5)).isoformat(),
                    "weeklyAvailableMinutes": 180,
                },
                headers=headers(client),
            )
            assert g1.status_code == 201, g1.text
            g1_pid = g1.json()["goalId"]

            g2 = client.post(
                "/api/v1/goals",
                json={
                    "title": "数据结构与算法精进",
                    "category": "学习",
                    "priority": "中",
                    "dueDate": (today + timedelta(days=12)).isoformat(),
                    "weeklyAvailableMinutes": 120,
                },
                headers=headers(client),
            )
            assert g2.status_code == 201, g2.text
            g2_pid = g2.json()["goalId"]

            with session_scope(app.state.session_factory) as session:
                g1_row = session.execute(
                    text("SELECT id, user_id FROM goals WHERE public_id = :pid"),
                    {"pid": g1_pid},
                ).one()
                g1_id, user_id = int(g1_row[0]), int(g1_row[1])
                g2_id = int(
                    session.execute(
                        text("SELECT id FROM goals WHERE public_id = :pid"),
                        {"pid": g2_pid},
                    ).scalar_one()
                )
                s1 = Stage(goal_id=g1_id, title="核心开发", order_index=1)
                s2 = Stage(goal_id=g2_id, title="专题训练", order_index=1)
                session.add_all([s1, s2])
                session.flush()

                t_done = Task(
                    goal_id=g1_id,
                    stage_id=s1.id,
                    title="完成状态机原型",
                    status="COMPLETED",
                    due_date=today - timedelta(days=1),
                    priority="高",
                    planned_minutes=60,
                    completion_criteria="单测通过",
                    completed_at=now_utc - timedelta(days=1),
                )
                t_overdue = Task(
                    goal_id=g1_id,
                    stage_id=s1.id,
                    title="补齐核心联调脚本",
                    status="TODO",
                    due_date=today - timedelta(days=1),
                    priority="高",
                    planned_minutes=150,
                    completion_criteria="联调通过",
                )
                t_today = Task(
                    goal_id=g1_id,
                    stage_id=s1.id,
                    title="编写压测监控报告",
                    status="IN_PROGRESS",
                    due_date=today,
                    priority="高",
                    planned_minutes=180,
                    completion_criteria="报告评审",
                )
                t_blocked = Task(
                    goal_id=g2_id,
                    stage_id=s2.id,
                    title="动态规划状态压缩专题",
                    status="BLOCKED",
                    due_date=today + timedelta(days=1),
                    priority="高",
                    planned_minutes=150,
                    completion_criteria="完成 3 道中等题",
                )
                session.add_all([t_done, t_overdue, t_today, t_blocked])
                session.flush()

                # Exactly 2 real execution_logs -> dream_consolidate sourceLogCount MUST be <= 2
                for idx in range(2):
                    session.add(
                        ExecutionLog(
                            user_id=user_id,
                            goal_id=g1_id,
                            task_id=t_done.id,
                            actual_minutes=45,
                            content=f"实录推进 #{idx + 1}",
                            recorded_at=now_utc - timedelta(hours=idx + 2),
                        )
                    )

                # Seed 2 due review cards + 1 upcoming card
                session.add_all(
                    [
                        ReviewCard(
                            user_id=user_id,
                            goal_id=g2_id,
                            front="什么是状态压缩 DP 的位运算转移技巧？",
                            back="用二进制掩码表示子集状态，通过低位枚举完成转移。",
                            due_date=today,
                        ),
                        ReviewCard(
                            user_id=user_id,
                            goal_id=g1_id,
                            front="PostgreSQL 行级悲观锁 FOR UPDATE 适用场景？",
                            back="适用于并发写同一资源且需要串行化状态跃迁的场景。",
                            due_date=today - timedelta(days=1),
                        ),
                        ReviewCard(
                            user_id=user_id,
                            goal_id=g2_id,
                            front="拓扑排序检测环路的核心判断依据？",
                            back="出队节点总数小于图中全部节点总数即存在有向环。",
                            due_date=today + timedelta(days=3),
                        ),
                    ]
                )
                session.commit()

            # 5) Run morning_brief (pushToWechat=True, even though WeChat wasn't bound yet!)
            run_morning = client.post(
                f"/api/v1/agent/routines/{morning_id}/run",
                headers=headers(client),
            )
            assert run_morning.status_code == 200, run_morning.text
            res_m = run_morning.json()
            _assert_strict_camel_case(res_m)
            _assert_no_dev_jargon(res_m)
            assert set(res_m.keys()) == EXPECTED_RUN_KEYS
            assert res_m["pushedToWechat"] is True
            assert res_m["routine"]["runCount"] == 1
            assert res_m["routine"]["lastRunAt"] is not None
            assert res_m["routine"]["lastSummary"] == res_m["summary"]
            assert _has_cjk(res_m["summary"])
            assert len(res_m["highlights"]) >= 3
            assert all(_has_cjk(h) for h in res_m["highlights"])

            # Verify WeChat message actually persisted cleanly without 500
            wechat_status = client.get("/api/v1/channels/wechat/status")
            assert wechat_status.status_code == 200, wechat_status.text
            recent_msgs = wechat_status.json()["recentMessages"]
            assert len(recent_msgs) >= 1
            assert recent_msgs[-1]["direction"] == "out"
            assert "晨间规划简报" in recent_msgs[-1]["text"]

            # Re-run morning_brief -> runCount increments to 2
            run_morning_2 = client.post(
                f"/api/v1/agent/routines/{morning_id}/run",
                headers=headers(client),
            )
            assert run_morning_2.status_code == 200, run_morning_2.text
            assert run_morning_2.json()["routine"]["runCount"] == 2

            # 6) Run overload_patrol (pushToWechat=False) -> creates real patrol alerts
            patrol_id = by_kind["overload_patrol"]["routineId"]
            run_patrol_resp = client.post(
                f"/api/v1/agent/routines/{patrol_id}/run",
                headers=headers(client),
            )
            assert run_patrol_resp.status_code == 200, run_patrol_resp.text
            res_p = run_patrol_resp.json()
            _assert_strict_camel_case(res_p)
            _assert_no_dev_jargon(res_p)
            assert res_p["pushedToWechat"] is False
            assert res_p["routine"]["runCount"] == 1
            assert res_p["routine"]["lastRunAt"] is not None
            assert _has_cjk(res_p["summary"])
            assert len(res_p["highlights"]) >= 1
            assert all(_has_cjk(h) for h in res_p["highlights"])

            # Verify real patrol side effect: patrol_alerts table has open alerts for this user
            alerts_resp = client.get("/api/v1/assistant/patrol/alerts")
            assert alerts_resp.status_code == 200, alerts_resp.text
            assert len(alerts_resp.json()["items"]) >= 1

            # 7) Run dream_consolidate -> real personal_skills created, sourceLogCount <= 2, zero jargon
            dream_id = by_kind["dream_consolidate"]["routineId"]
            run_dream_resp = client.post(
                f"/api/v1/agent/routines/{dream_id}/run",
                headers=headers(client),
            )
            assert run_dream_resp.status_code == 200, run_dream_resp.text
            res_d = run_dream_resp.json()
            _assert_strict_camel_case(res_d)
            _assert_no_dev_jargon(res_d)
            assert res_d["pushedToWechat"] is False
            assert res_d["routine"]["runCount"] == 1
            assert _has_cjk(res_d["summary"])
            assert len(res_d["highlights"]) >= 3

            skills_resp = client.get("/api/v1/assistant/skills")
            assert skills_resp.status_code == 200, skills_resp.text
            skills_items = skills_resp.json()["items"]
            assert len(skills_items) >= 2
            for skill in skills_items:
                assert skill["sourceLogCount"] <= 2
                _assert_no_dev_jargon(skill)

            # 8) Run review_nudge -> reflects 2 due cards and 1 upcoming card
            review_id = by_kind["review_nudge"]["routineId"]
            run_review_resp = client.post(
                f"/api/v1/agent/routines/{review_id}/run",
                headers=headers(client),
            )
            assert run_review_resp.status_code == 200, run_review_resp.text
            res_r = run_review_resp.json()
            _assert_strict_camel_case(res_r)
            _assert_no_dev_jargon(res_r)
            assert res_r["pushedToWechat"] is False
            assert res_r["routine"]["runCount"] == 1
            assert "2 张" in res_r["summary"]
            assert any("2 张" in h for h in res_r["highlights"])
            assert all(_has_cjk(h) for h in res_r["highlights"])
    finally:
        _cleanup_routines_and_accounts(app, emails)


def test_routines_cross_user_404_matrix_and_isolation() -> None:
    """Strict tenant isolation: cross-user PATCH/RUN returns 404 RESOURCE_NOT_FOUND, zero leakage."""
    require_database()
    app = create_app(Settings.from_env())
    emails: list[str] = []
    try:
        with TestClient(app) as client_a, TestClient(app) as client_b:
            register(client_a, emails, prefix="b2-rt-iso-a")
            register(client_b, emails, prefix="b2-rt-iso-b")

            routines_a = client_a.get("/api/v1/agent/routines").json()["items"]
            routines_b = client_b.get("/api/v1/agent/routines").json()["items"]

            ids_a = {r["routineId"] for r in routines_a}
            ids_b = {r["routineId"] for r in routines_b}
            assert len(ids_a) == 4
            assert len(ids_b) == 4
            assert ids_a.isdisjoint(ids_b)

            target_a = routines_a[0]["routineId"]

            # User B PATCH User A's routine -> 404 RESOURCE_NOT_FOUND
            cross_patch = client_b.patch(
                f"/api/v1/agent/routines/{target_a}",
                json={"enabled": False, "scheduleLabel": "越权修改"},
                headers=headers(client_b),
            )
            assert cross_patch.status_code == 404, cross_patch.text
            assert error_code(cross_patch) == "RESOURCE_NOT_FOUND"

            # User B POST /run User A's routine -> 404 RESOURCE_NOT_FOUND
            cross_run = client_b.post(
                f"/api/v1/agent/routines/{target_a}/run",
                headers=headers(client_b),
            )
            assert cross_run.status_code == 404, cross_run.text
            assert error_code(cross_run) == "RESOURCE_NOT_FOUND"

            # Unknown routine ID -> 404 RESOURCE_NOT_FOUND
            missing_patch = client_a.patch(
                "/api/v1/agent/routines/nonexistent_routine_id",
                json={"enabled": False},
                headers=headers(client_a),
            )
            assert missing_patch.status_code == 404
            assert error_code(missing_patch) == "RESOURCE_NOT_FOUND"

            missing_run = client_a.post(
                "/api/v1/agent/routines/nonexistent_routine_id/run",
                headers=headers(client_a),
            )
            assert missing_run.status_code == 404
            assert error_code(missing_run) == "RESOURCE_NOT_FOUND"

            # Confirm User A's routine state remained completely untouched
            after_a = {
                r["routineId"]: r
                for r in client_a.get("/api/v1/agent/routines").json()["items"]
            }
            assert after_a[target_a]["enabled"] is True
            assert after_a[target_a]["runCount"] == 0
            assert after_a[target_a]["lastRunAt"] is None
    finally:
        _cleanup_routines_and_accounts(app, emails)


def test_routines_multi_goal_boundary_stress_zero_one_five_goals() -> None:
    """Stress all 4 routines across 0 goals, 1 goal, and 5 goals (cold-start sourceLogCount == 0)."""
    require_database()
    app = create_app(Settings.from_env())
    emails: list[str] = []
    try:
        today = datetime.now(USER_TIMEZONE).date()
        for goal_count in (0, 1, 5):
            with TestClient(app) as client:
                register(client, emails, prefix=f"b2-rt-g{goal_count}")
                for idx in range(goal_count):
                    g = create_goal(client, title=f"边界压测目标 {idx + 1}")
                    with session_scope(app.state.session_factory) as session:
                        gid = int(
                            session.execute(
                                text("SELECT id FROM goals WHERE public_id = :pid"),
                                {"pid": g["goalId"]},
                            ).scalar_one()
                        )
                        stage = Stage(goal_id=gid, title=f"阶段 {idx + 1}", order_index=1)
                        session.add(stage)
                        session.flush()
                        session.add(
                            Task(
                                goal_id=gid,
                                stage_id=stage.id,
                                title=f"目标 {idx + 1} 本周关键任务",
                                status="TODO",
                                due_date=today + timedelta(days=idx % 3),
                                priority="高",
                                planned_minutes=60,
                                completion_criteria="验收通过",
                            )
                        )
                        session.commit()

                routines = client.get("/api/v1/agent/routines").json()["items"]
                assert len(routines) == 4
                for rt in routines:
                    resp = client.post(
                        f"/api/v1/agent/routines/{rt['routineId']}/run",
                        headers=headers(client),
                    )
                    assert resp.status_code == 200, (
                        f"Failed {rt['kind']} with {goal_count} goals: {resp.text}"
                    )
                    payload = resp.json()
                    _assert_strict_camel_case(payload)
                    _assert_no_dev_jargon(payload)
                    assert payload["routine"]["runCount"] == 1
                    assert _has_cjk(payload["summary"])
                    assert len(payload["highlights"]) >= 2

                    if rt["kind"] == "morning_brief":
                        assert f"活跃目标 {goal_count} 个" in payload["highlights"][0]

                # User has 0 execution_logs -> every distilled skill MUST have sourceLogCount == 0
                skills = client.get("/api/v1/assistant/skills").json()["items"]
                assert len(skills) >= 2
                for skill in skills:
                    assert skill["sourceLogCount"] == 0, (
                        f"Expected sourceLogCount == 0 for 0 logs, got {skill}"
                    )
                    _assert_no_dev_jargon(skill)
    finally:
        _cleanup_routines_and_accounts(app, emails)
