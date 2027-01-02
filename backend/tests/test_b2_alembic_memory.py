"""B2 tests for Alembic 0012 reversibility and auditable personal memory (§2, §3.5)."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from pathlib import Path

from alembic.config import Config
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, inspect, text

from alembic import command
from app.core.config import Settings
from app.core.db import session_scope
from app.main import create_app
from tests.api._support import (
    create_goal,
    headers,
    register,
    require_database,
)
from tests.test_b2_calendar_global import _cleanup_b2_and_accounts

BACKEND_ROOT = Path(__file__).resolve().parents[1]


def test_alembic_0012_upgrade_downgrade_reversibility() -> None:
    require_database()
    settings = Settings.from_env()
    cfg = Config(str(BACKEND_ROOT / "alembic.ini"))
    cfg.set_main_option("script_location", str(BACKEND_ROOT / "alembic"))

    engine = create_engine(settings.database_url)
    try:
        # Upgrade to 0012 (or downgrade from 0013 if already at head) and verify B2 tables
        command.upgrade(cfg, "head")
        command.downgrade(cfg, "0012_agent_memory_and_patrol")
        with engine.connect() as conn:
            tables = set(inspect(conn).get_table_names())
            assert "user_memory_items" in tables
            assert "patrol_alerts" in tables
            rev = conn.execute(text("SELECT version_num FROM alembic_version")).scalar_one()
            assert rev == "0012_agent_memory_and_patrol"

        # Downgrade to 0011 -> both B2 tables must be cleanly removed
        command.downgrade(cfg, "0011_session_create_idempotency")
        with engine.connect() as conn:
            tables_down = set(inspect(conn).get_table_names())
            assert "user_memory_items" not in tables_down
            assert "patrol_alerts" not in tables_down
            rev_down = conn.execute(text("SELECT version_num FROM alembic_version")).scalar_one()
            assert rev_down == "0011_session_create_idempotency"

        # Upgrade back to 0012 -> B2 tables & columns restored cleanly (finally restores head=0013)
        command.upgrade(cfg, "0012_agent_memory_and_patrol")
        with engine.connect() as conn:
            inspector = inspect(conn)
            tables_up = set(inspector.get_table_names())
            assert "user_memory_items" in tables_up
            assert "patrol_alerts" in tables_up
            mem_cols = {c["name"] for c in inspector.get_columns("user_memory_items")}
            assert {
                "id",
                "public_id",
                "user_id",
                "goal_id",
                "kind",
                "content",
                "tags",
                "confidence",
                "valid_from",
                "valid_to",
                "recall_count",
                "last_recalled_at",
                "created_at",
            }.issubset(mem_cols)
            patrol_cols = {c["name"] for c in inspector.get_columns("patrol_alerts")}
            assert {
                "id",
                "public_id",
                "user_id",
                "goal_id",
                "rule_code",
                "severity",
                "title",
                "summary",
                "suggested_action",
                "status",
                "created_at",
                "resolved_at",
            }.issubset(patrol_cols)
            rev_up = conn.execute(text("SELECT version_num FROM alembic_version")).scalar_one()
            assert rev_up == "0012_agent_memory_and_patrol"
    finally:
        # Always guarantee DB is left at head even if an assertion failed
        command.upgrade(cfg, "head")
        engine.dispose()


def test_memory_graph_create_physical_delete_and_cross_user_isolation() -> None:
    require_database()
    app = create_app(Settings.from_env())
    emails: list[str] = []
    try:
        with TestClient(app) as client_a, TestClient(app) as client_b:
            # Unauthenticated -> 401
            assert client_a.get("/api/v1/memory/graph").status_code == 401

            register(client_a, emails, prefix="b2-mem-a")
            register(client_b, emails, prefix="b2-mem-b")

            goal_a = create_goal(client_a, title="Python 实战目标")
            goal_b = create_goal(client_b, title="Other user goal")

            # Empty graph is healthy
            empty_g = client_a.get("/api/v1/memory/graph")
            assert empty_g.status_code == 200, empty_g.text
            assert empty_g.json()["nodes"] == []
            assert empty_g.json()["edges"] == []
            assert empty_g.json()["drift"]["status"] == "healthy"

            now = datetime.now(UTC)
            # Create first memory event
            e1_resp = client_a.post(
                "/api/v1/memory/events",
                json={
                    "goalId": goal_a["goalId"],
                    "kind": "HABIT",
                    "content": "早上 9 点到 11 点专注力最高",
                    "tags": ["morning", "focus"],
                    "confidence": 0.9,
                    "validFrom": (now - timedelta(days=5)).isoformat(),
                },
                headers=headers(client_a),
            )
            assert e1_resp.status_code == 201, e1_resp.text
            e1 = e1_resp.json()
            assert e1["goalId"] == goal_a["goalId"]
            assert e1["kind"] == "HABIT"
            assert e1["confidence"] == 0.9

            # Create second memory event superseding e1 and sharing tag "focus"
            e2_resp = client_a.post(
                "/api/v1/memory/events",
                json={
                    "goalId": goal_a["goalId"],
                    "kind": "HABIT",
                    "content": "早上 8 点半到 11 点专注力最高，晚间适合复盘",
                    "tags": ["focus", "evening"],
                    "confidence": 0.86,
                    "validFrom": now.isoformat(),
                    "supersedesMemoryId": e1["memoryId"],
                },
                headers=headers(client_a),
            )
            assert e2_resp.status_code == 201, e2_resp.text
            e2 = e2_resp.json()

            # Create third memory event sharing tag "focus" (independent -> same_tag edge)
            e3_resp = client_a.post(
                "/api/v1/memory/events",
                json={
                    "goalId": goal_a["goalId"],
                    "kind": "PREFERENCE",
                    "content": "深度编码前先关闭即时消息通知",
                    "tags": ["focus", "environment"],
                    "confidence": 0.92,
                    "validFrom": now.isoformat(),
                },
                headers=headers(client_a),
            )
            assert e3_resp.status_code == 201, e3_resp.text
            e3 = e3_resp.json()

            # Graph returns all nodes, both same_tag and supersedes edges, and drift
            graph_resp = client_a.get("/api/v1/memory/graph")
            assert graph_resp.status_code == 200, graph_resp.text
            graph = graph_resp.json()
            node_ids = {n["memoryId"] for n in graph["nodes"]}
            assert {e1["memoryId"], e2["memoryId"], e3["memoryId"]}.issubset(node_ids)
            relations = {edge["relation"] for edge in graph["edges"]}
            assert "same_tag" in relations
            assert "supersedes" in relations
            assert graph["drift"]["status"] in {"healthy", "watch"}
            assert 0.0 <= graph["drift"]["avgRecallConfidence"] <= 1.0

            # Cross-user 404 isolation:
            # 1) User A referencing User B's goalId on POST /memory/events -> 404
            cross_create = client_a.post(
                "/api/v1/memory/events",
                json={
                    "goalId": goal_b["goalId"],
                    "kind": "FACT",
                    "content": "cross-user probe",
                },
                headers=headers(client_a),
            )
            assert cross_create.status_code == 404
            assert cross_create.json()["error"]["code"] == "RESOURCE_NOT_FOUND"

            # 2) User B querying User A's goalId on GET /memory/graph -> 404
            cross_graph = client_b.get(
                "/api/v1/memory/graph",
                params={"goalId": goal_a["goalId"]},
            )
            assert cross_graph.status_code == 404
            assert cross_graph.json()["error"]["code"] == "RESOURCE_NOT_FOUND"

            # 3) User B attempting to DELETE User A's memory event -> 404
            cross_del = client_b.delete(
                f"/api/v1/memory/events/{e2['memoryId']}",
                headers=headers(client_b),
            )
            assert cross_del.status_code == 404
            assert cross_del.json()["error"]["code"] == "RESOURCE_NOT_FOUND"

            # 4) User B's own graph has zero of User A's nodes
            b_graph = client_b.get("/api/v1/memory/graph")
            assert b_graph.status_code == 200
            assert b_graph.json()["nodes"] == []

            # Real physical DELETE by owner -> 204 No Content and row physically absent from DB
            del_resp = client_a.delete(
                f"/api/v1/memory/events/{e2['memoryId']}",
                headers=headers(client_a),
            )
            assert del_resp.status_code == 204, del_resp.text

            with session_scope(app.state.session_factory) as session:
                remaining = session.execute(
                    text("SELECT COUNT(*) FROM user_memory_items WHERE public_id = :pid"),
                    {"pid": e2["memoryId"]},
                ).scalar_one()
                assert remaining == 0

            # Second DELETE returns 404 (not tombstone)
            del_again = client_a.delete(
                f"/api/v1/memory/events/{e2['memoryId']}",
                headers=headers(client_a),
            )
            assert del_again.status_code == 404
    finally:
        _cleanup_b2_and_accounts(app, emails)
