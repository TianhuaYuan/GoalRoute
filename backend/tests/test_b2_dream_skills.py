"""B2 Round 3 tests for migration 0014, sleep-time dream consolidation, and personal skills (§6.2)."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from pathlib import Path

from alembic.config import Config
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, inspect, text

from alembic import command
from app.core.config import Settings
from app.core.db import session_scope
from app.core.timezone import USER_TIMEZONE
from app.main import create_app
from app.models.entities import ExecutionLog, GoalAudit, Stage, Task
from tests.api._support import (
    headers,
    register,
    require_database,
)
from tests.test_b2_calendar_global import _cleanup_b2_and_accounts

BACKEND_ROOT = Path(__file__).resolve().parents[1]

EXPECTED_SKILL_KEYS = {
    "skillId",
    "slug",
    "title",
    "triggerCondition",
    "strategy",
    "markdownBody",
    "enabled",
    "confidence",
    "sourceLogCount",
    "updatedAt",
}

EXPECTED_DREAM_KEYS = {
    "durationMs",
    "optimismRatio",
    "consolidatedMemories",
    "supersededMemories",
    "morningBrief",
    "distilledSkills",
}


def _cleanup_dream_and_accounts(app, emails: list[str]) -> None:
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
            exists = session.execute(
                text("SELECT to_regclass(:name)"),
                {"name": "public.personal_skills"},
            ).scalar_one()
            if exists is not None:
                session.execute(
                    text("DELETE FROM personal_skills WHERE user_id = ANY(:ids)"),
                    {"ids": ids},
                )
        session.commit()
    _cleanup_b2_and_accounts(app, emails)


def _has_cjk(value: str) -> bool:
    return any("\u4e00" <= ch <= "\u9fff" for ch in value)


def _assert_valid_skill_dto(skill: dict) -> None:
    assert set(skill.keys()) == EXPECTED_SKILL_KEYS
    assert isinstance(skill["skillId"], str) and skill["skillId"]
    assert isinstance(skill["slug"], str) and skill["slug"]
    assert isinstance(skill["title"], str) and _has_cjk(skill["title"])
    assert isinstance(skill["triggerCondition"], str) and _has_cjk(skill["triggerCondition"])
    assert isinstance(skill["strategy"], str) and _has_cjk(skill["strategy"])
    assert isinstance(skill["enabled"], bool)
    assert isinstance(skill["confidence"], (int, float))
    assert 0.0 <= float(skill["confidence"]) <= 1.0
    assert isinstance(skill["sourceLogCount"], int) and skill["sourceLogCount"] >= 0
    assert isinstance(skill["updatedAt"], str) and skill["updatedAt"]

    md = skill["markdownBody"]
    assert isinstance(md, str)
    assert md.startswith("---\n"), md
    assert "name:" in md
    assert "description:" in md
    assert "trigger:" in md
    assert "## 触发条件" in md
    assert "## 执行策略" in md


def test_alembic_0014_upgrade_downgrade_reversibility() -> None:
    require_database()
    settings = Settings.from_env()
    cfg = Config(str(BACKEND_ROOT / "alembic.ini"))
    cfg.set_main_option("script_location", str(BACKEND_ROOT / "alembic"))

    engine = create_engine(settings.database_url)
    try:
        # 1) Upgrade to head then pin to 0014 -> verify personal_skills table, columns, and user_id index
        command.upgrade(cfg, "head")
        command.downgrade(cfg, "0014_personal_skills_and_dream")
        with engine.connect() as conn:
            inspector = inspect(conn)
            tables = set(inspector.get_table_names())
            assert "personal_skills" in tables
            cols = {c["name"] for c in inspector.get_columns("personal_skills")}
            assert {
                "id",
                "public_id",
                "user_id",
                "slug",
                "title",
                "trigger_condition",
                "strategy",
                "markdown_body",
                "enabled",
                "confidence",
                "source_log_count",
                "created_at",
                "updated_at",
            }.issubset(cols)
            indexes = inspector.get_indexes("personal_skills")
            index_names = {idx["name"] for idx in indexes}
            assert "ix_personal_skills_user_id" in index_names
            assert any(idx["column_names"] == ["user_id"] for idx in indexes)
            rev = conn.execute(text("SELECT version_num FROM alembic_version")).scalar_one()
            assert rev == "0014_personal_skills_and_dream"

        # 2) Downgrade to 0013_wechat_telemetry_sm2 -> verify personal_skills cleanly dropped
        command.downgrade(cfg, "0013_wechat_telemetry_sm2")
        with engine.connect() as conn:
            tables_down = set(inspect(conn).get_table_names())
            assert "personal_skills" not in tables_down
            rev_down = conn.execute(text("SELECT version_num FROM alembic_version")).scalar_one()
            assert rev_down == "0013_wechat_telemetry_sm2"

        # 3) Upgrade back to 0014 -> verify personal_skills table & user_id index restored (finally restores head)
        command.upgrade(cfg, "0014_personal_skills_and_dream")
        with engine.connect() as conn:
            inspector = inspect(conn)
            tables_up = set(inspector.get_table_names())
            assert "personal_skills" in tables_up
            indexes_up = inspector.get_indexes("personal_skills")
            assert "ix_personal_skills_user_id" in {idx["name"] for idx in indexes_up}
            rev_up = conn.execute(text("SELECT version_num FROM alembic_version")).scalar_one()
            assert rev_up == "0014_personal_skills_and_dream"
    finally:
        command.upgrade(cfg, "head")
        engine.dispose()


def test_dream_consolidate_distills_skills_idempotently_and_emits_supersedes_edges() -> None:
    require_database()
    app = create_app(Settings.from_env())
    emails: list[str] = []
    try:
        with TestClient(app) as client:
            # Unauthenticated -> 401
            unauth = client.post(
                "/api/v1/assistant/dream-consolidate",
                headers=headers(client),
            )
            assert unauth.status_code == 401

            register(client, emails, prefix="b2-dream")

            today = datetime.now(USER_TIMEZONE).date()
            now_utc = datetime.now(UTC)

            g1_resp = client.post(
                "/api/v1/goals",
                json={
                    "title": "Python 与系统设计实战",
                    "category": "学习",
                    "priority": "高",
                    "dueDate": (today + timedelta(days=30)).isoformat(),
                    "weeklyAvailableMinutes": 240,
                },
                headers=headers(client),
            )
            assert g1_resp.status_code == 201, g1_resp.text
            goal1_pid = g1_resp.json()["goalId"]

            g2_resp = client.post(
                "/api/v1/goals",
                json={
                    "title": "开源项目文档重构",
                    "category": "项目",
                    "priority": "中",
                    "dueDate": (today + timedelta(days=25)).isoformat(),
                    "weeklyAvailableMinutes": 180,
                },
                headers=headers(client),
            )
            assert g2_resp.status_code == 201, g2_resp.text
            goal2_pid = g2_resp.json()["goalId"]

            # Seed real execution_logs, tasks, and goal_audits
            with session_scope(app.state.session_factory) as session:
                g1_row = session.execute(
                    text("SELECT id, user_id FROM goals WHERE public_id = :pid"),
                    {"pid": goal1_pid},
                ).one()
                goal1_id, user_id = int(g1_row[0]), int(g1_row[1])
                goal2_id = int(
                    session.execute(
                        text("SELECT id FROM goals WHERE public_id = :pid"),
                        {"pid": goal2_pid},
                    ).scalar_one()
                )

                stage1 = Stage(goal_id=goal1_id, title="核心模块", order_index=1)
                stage2 = Stage(goal_id=goal2_id, title="文档推进", order_index=1)
                session.add_all([stage1, stage2])
                session.flush()

                # 5 completed tasks where actual = 90m vs planned = 60m -> optimismRatio ~1.5x
                for idx in range(5):
                    task = Task(
                        goal_id=goal1_id,
                        stage_id=stage1.id,
                        title=f"核心编码任务 {idx + 1}",
                        status="COMPLETED",
                        due_date=today - timedelta(days=idx + 1),
                        priority="高",
                        planned_minutes=60,
                        completion_criteria="单测通过",
                        completed_at=now_utc - timedelta(days=idx + 1),
                    )
                    session.add(task)
                    session.flush()
                    session.add(
                        ExecutionLog(
                            user_id=user_id,
                            goal_id=goal1_id,
                            task_id=task.id,
                            actual_minutes=90,
                            content=f"完成编码与调试 #{idx + 1}",
                            recorded_at=now_utc - timedelta(days=idx + 1),
                        )
                    )

                # Heavy >90m task with 3 deferral audits -> friction signal
                heavy_task = Task(
                    goal_id=goal1_id,
                    stage_id=stage1.id,
                    title="分布式缓存架构改造",
                    status="TODO",
                    due_date=today + timedelta(days=1),
                    priority="高",
                    planned_minutes=150,
                    completion_criteria="压测达标",
                )
                blocked_task = Task(
                    goal_id=goal2_id,
                    stage_id=stage2.id,
                    title="接口契约联调梳理",
                    status="BLOCKED",
                    due_date=today + timedelta(days=2),
                    priority="高",
                    planned_minutes=120,
                    completion_criteria="联调文档签字",
                )
                extra_load_task = Task(
                    goal_id=goal2_id,
                    stage_id=stage2.id,
                    title="核心指南重写",
                    status="TODO",
                    due_date=today + timedelta(days=3),
                    priority="中",
                    planned_minutes=210,
                    completion_criteria="评审通过",
                )
                session.add_all([heavy_task, blocked_task, extra_load_task])
                session.flush()

                for d_idx in range(3):
                    session.add(
                        GoalAudit(
                            user_id=user_id,
                            goal_id=goal1_id,
                            entity_type="TASK",
                            entity_public_id=heavy_task.public_id,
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

            # Seed redundant & outdated user_memory_items via API
            m1 = client.post(
                "/api/v1/memory/events",
                json={
                    "goalId": goal1_pid,
                    "kind": "HABIT",
                    "content": "上午 9 点到 11 点深度编码效率最高，适合攻克核心任务",
                    "tags": ["morning", "focus"],
                    "confidence": 0.82,
                    "validFrom": (now_utc - timedelta(days=10)).isoformat(),
                },
                headers=headers(client),
            )
            assert m1.status_code == 201, m1.text

            m2 = client.post(
                "/api/v1/memory/events",
                json={
                    "goalId": goal1_pid,
                    "kind": "HABIT",
                    "content": "上午 9 点到 11 点深度编码效率最高，关闭消息提醒更专注",
                    "tags": ["morning", "focus", "deep-work"],
                    "confidence": 0.88,
                    "validFrom": (now_utc - timedelta(days=3)).isoformat(),
                },
                headers=headers(client),
            )
            assert m2.status_code == 201, m2.text

            # Outdated global calibration memory
            m3 = client.post(
                "/api/v1/memory/events",
                json={
                    "kind": "HABIT",
                    "content": "旧时间估算习惯：按 1.0x 估算开发耗时即可",
                    "tags": ["校准", "estimate"],
                    "confidence": 0.70,
                    "validFrom": (now_utc - timedelta(days=15)).isoformat(),
                },
                headers=headers(client),
            )
            assert m3.status_code == 201, m3.text

            # Trigger dream-consolidate (first run)
            dream_resp = client.post(
                "/api/v1/assistant/dream-consolidate",
                headers=headers(client),
            )
            assert dream_resp.status_code == 200, dream_resp.text
            dream = dream_resp.json()

            assert set(dream.keys()) == EXPECTED_DREAM_KEYS
            assert isinstance(dream["durationMs"], int) and dream["durationMs"] >= 0
            assert isinstance(dream["optimismRatio"], (int, float))
            assert float(dream["optimismRatio"]) > 1.1
            assert dream["consolidatedMemories"] >= 2
            assert dream["supersededMemories"] >= 3
            assert isinstance(dream["morningBrief"], str) and _has_cjk(dream["morningBrief"])

            distilled = dream["distilledSkills"]
            assert 2 <= len(distilled) <= 4
            for skill in distilled:
                _assert_valid_skill_dto(skill)
                assert skill["enabled"] is True
                # Round 4 invariant: sourceLogCount strictly <= real execution_logs count (5)
                assert skill["sourceLogCount"] <= 5
                for forbidden in (
                    "#dream-calibration",
                    "dream-calibration",
                    "dream-consolidated",
                    "provider=mock",
                    "ULID",
                    "Confirm Apply",
                ):
                    assert forbidden not in skill["markdownBody"]
                    assert forbidden not in skill["title"]
                    assert forbidden not in skill["strategy"]
                    assert forbidden not in dream["morningBrief"]

            first_slugs = [s["slug"] for s in distilled]
            assert len(first_slugs) == len(set(first_slugs))
            first_ids_by_slug = {s["slug"]: s["skillId"] for s in distilled}

            # Verify GET /api/v1/memory/graph reflects supersedes edges and zero English dev tags
            graph_resp = client.get("/api/v1/memory/graph")
            assert graph_resp.status_code == 200, graph_resp.text
            graph = graph_resp.json()
            supersedes_edges = [e for e in graph["edges"] if e["relation"] == "supersedes"]
            assert len(supersedes_edges) >= 1
            for node in graph["nodes"]:
                for tag in node.get("tags", []):
                    assert tag.lower() not in {
                        "#dream-calibration",
                        "dream-calibration",
                        "#dream-consolidated",
                        "dream-consolidated",
                    }, f"Forbidden dev tag leaked into memory node: {node}"
                assert "#dream-calibration" not in node.get("content", "")

            # Toggle enabled=False on the first distilled skill
            toggled_skill = distilled[0]
            patch_resp = client.patch(
                f"/api/v1/assistant/skills/{toggled_skill['skillId']}",
                json={"enabled": False},
                headers=headers(client),
            )
            assert patch_resp.status_code == 200, patch_resp.text
            assert patch_resp.json()["enabled"] is False

            # Re-run dream-consolidate -> idempotent upsert, no duplicate slugs, preserves enabled=False
            dream_again_resp = client.post(
                "/api/v1/assistant/dream-consolidate",
                headers=headers(client),
            )
            assert dream_again_resp.status_code == 200, dream_again_resp.text
            dream_again = dream_again_resp.json()
            second_distilled = dream_again["distilledSkills"]
            second_slugs = [s["slug"] for s in second_distilled]
            assert len(second_slugs) == len(set(second_slugs))
            assert set(second_slugs) == set(first_slugs)

            for skill in second_distilled:
                assert skill["skillId"] == first_ids_by_slug[skill["slug"]]
                if skill["slug"] == toggled_skill["slug"]:
                    assert skill["enabled"] is False
                else:
                    assert skill["enabled"] is True

            # Verify GET /api/v1/assistant/skills has no duplicate slugs and preserves enabled=False
            list_resp = client.get("/api/v1/assistant/skills")
            assert list_resp.status_code == 200, list_resp.text
            listed = list_resp.json()["items"]
            assert len(listed) == len(first_slugs)
            listed_by_slug = {s["slug"]: s for s in listed}
            assert listed_by_slug[toggled_skill["slug"]]["enabled"] is False
    finally:
        _cleanup_dream_and_accounts(app, emails)


def test_skills_crud_and_cross_user_404_isolation() -> None:
    require_database()
    app = create_app(Settings.from_env())
    emails: list[str] = []
    try:
        with TestClient(app) as client_a, TestClient(app) as client_b:
            # Unauthenticated GET -> 401
            assert client_a.get("/api/v1/assistant/skills").status_code == 401

            register(client_a, emails, prefix="b2-skills-a")
            register(client_b, emails, prefix="b2-skills-b")

            # Empty initially for both users
            assert client_a.get("/api/v1/assistant/skills").json() == {"items": []}
            assert client_b.get("/api/v1/assistant/skills").json() == {"items": []}

            # Distill starter skills for User A (0 real execution_logs -> sourceLogCount MUST be 0)
            dream_a = client_a.post(
                "/api/v1/assistant/dream-consolidate",
                headers=headers(client_a),
            )
            assert dream_a.status_code == 200, dream_a.text
            skills_a = client_a.get("/api/v1/assistant/skills").json()["items"]
            assert len(skills_a) >= 2
            for skill in skills_a:
                _assert_valid_skill_dto(skill)
                assert skill["sourceLogCount"] == 0, (
                    f"Cold-start user with 0 logs must have sourceLogCount == 0, got {skill}"
                )

            # User B sees zero of User A's skills
            skills_b = client_b.get("/api/v1/assistant/skills")
            assert skills_b.status_code == 200, skills_b.text
            assert skills_b.json()["items"] == []

            target = skills_a[0]
            target_id = target["skillId"]

            # Owner PATCH: toggle enabled and edit title / triggerCondition / strategy
            patched_resp = client_a.patch(
                f"/api/v1/assistant/skills/{target_id}",
                json={
                    "enabled": False,
                    "title": "自定义估算校准卡",
                    "triggerCondition": "当新建架构设计或复杂联调任务时",
                    "strategy": "统一按 1.35x 预留工时，并拆成 45 分钟聚焦块执行。",
                },
                headers=headers(client_a),
            )
            assert patched_resp.status_code == 200, patched_resp.text
            patched = patched_resp.json()
            _assert_valid_skill_dto(patched)
            assert patched["skillId"] == target_id
            assert patched["enabled"] is False
            assert patched["title"] == "自定义估算校准卡"
            assert patched["triggerCondition"] == "当新建架构设计或复杂联调任务时"
            assert patched["strategy"] == "统一按 1.35x 预留工时，并拆成 45 分钟聚焦块执行。"
            # Re-rendered markdownBody reflects updated fields
            assert "自定义估算校准卡" in patched["markdownBody"]
            assert "当新建架构设计或复杂联调任务时" in patched["markdownBody"]
            assert "1.35x" in patched["markdownBody"]

            # Cross-user PATCH by User B -> 404 RESOURCE_NOT_FOUND
            cross_patch = client_b.patch(
                f"/api/v1/assistant/skills/{target_id}",
                json={"enabled": True, "title": "越权修改"},
                headers=headers(client_b),
            )
            assert cross_patch.status_code == 404, cross_patch.text
            assert cross_patch.json()["error"]["code"] == "RESOURCE_NOT_FOUND"

            # Unknown skillId PATCH -> 404 RESOURCE_NOT_FOUND
            missing_patch = client_a.patch(
                "/api/v1/assistant/skills/nonexistent_skill_id",
                json={"enabled": True},
                headers=headers(client_a),
            )
            assert missing_patch.status_code == 404, missing_patch.text
            assert missing_patch.json()["error"]["code"] == "RESOURCE_NOT_FOUND"

            # Cross-user DELETE by User B -> 404 RESOURCE_NOT_FOUND
            cross_delete = client_b.delete(
                f"/api/v1/assistant/skills/{target_id}",
                headers=headers(client_b),
            )
            assert cross_delete.status_code == 404, cross_delete.text
            assert cross_delete.json()["error"]["code"] == "RESOURCE_NOT_FOUND"

            # Verify User A's skill is still untouched after User B's probes
            still_there = {
                s["skillId"]: s
                for s in client_a.get("/api/v1/assistant/skills").json()["items"]
            }
            assert target_id in still_there
            assert still_there[target_id]["title"] == "自定义估算校准卡"

            # Owner DELETE -> 204 No Content & physical removal from DB
            del_resp = client_a.delete(
                f"/api/v1/assistant/skills/{target_id}",
                headers=headers(client_a),
            )
            assert del_resp.status_code == 204, del_resp.text

            with session_scope(app.state.session_factory) as session:
                remaining_rows = session.execute(
                    text("SELECT COUNT(*) FROM personal_skills WHERE public_id = :pid"),
                    {"pid": target_id},
                ).scalar_one()
                assert remaining_rows == 0

            # Subsequent GET excludes deleted skill
            after_del_ids = {
                s["skillId"]
                for s in client_a.get("/api/v1/assistant/skills").json()["items"]
            }
            assert target_id not in after_del_ids

            # Second DELETE returns 404 RESOURCE_NOT_FOUND
            del_again = client_a.delete(
                f"/api/v1/assistant/skills/{target_id}",
                headers=headers(client_a),
            )
            assert del_again.status_code == 404, del_again.text
            assert del_again.json()["error"]["code"] == "RESOURCE_NOT_FOUND"
    finally:
        _cleanup_dream_and_accounts(app, emails)
