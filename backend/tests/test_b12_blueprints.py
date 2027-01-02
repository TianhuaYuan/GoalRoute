"""Window 17 B12 tests for the China Top-10 Goal Blueprint Market.

Covers:
- Round 1: All 10 curated China-context blueprints (3-4 stages, 8-12 concrete
  tasks with acceptance criteria, 4-6 SM-2 flashcards, DB CHECK limits),
  case-insensitive category filtering, detail lookup, real PostgreSQL atomic
  single-tx installation (Goal + Stages + Tasks + GoalAudit + ReviewCards),
  cognitive calibration scaling from real ExecutionLog history vs
  applyCognitiveCalibration=false, includeFlashcards=false, weekly capacity
  schedule scaling, duplicate installs, and atomic rollback on failure.
- Round 2: 401 AUTH_REQUIRED, 403 CSRF_TOKEN_INVALID, 404 BLUEPRINT_NOT_FOUND,
  422 strict validation (weeklyAvailableMinutes bounds/types, bool strictness,
  invalid startDate, extra="forbid"), and strict cross-user isolation (User B
  never sees User A's goals/cards and User B's calibration is unaffected by
  User A's execution logs).
- Round 3: Strict recursive camelCase verification on every API response.
"""

from __future__ import annotations

import math
import re
from collections.abc import Iterator
from datetime import UTC, date, datetime, timedelta
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select, text

from app.core.config import Settings
from app.core.db import session_scope
from app.core.timezone import USER_TIMEZONE
from app.main import create_app
from app.models.channels_telemetry import ReviewCard
from app.models.entities import ExecutionLog, Goal, GoalAudit, Stage, Task, User
from app.services.blueprint_market import install_blueprint
from tests.api._support import (
    cleanup_accounts,
    detail,
    headers,
    register,
    require_database,
)

EXPECTED_BLUEPRINT_SLUGS: set[str] = {
    "cs-thesis-2027-6w",
    "kaoyan-408-12w",
    "autumn-campus-hot100-8w",
    "ielts-7-8w",
    "fullstack-fastapi-react-agent",
    "ruankao-architect-guide",
    "fat-loss-energy-100d",
    "indie-micro-saas-30d",
    "cet6-550-6w",
    "opensource-github-habit",
}

EXPECTED_CATEGORIES: set[str] = {
    "academic",
    "exam",
    "career",
    "language",
    "engineering",
    "certification",
    "health",
    "indie",
    "opensource",
}


_CAMEL_CASE_RE = re.compile(r"^[a-z][a-zA-Z0-9]*$")


def _assert_strict_camel_case(value: Any, path: str = "$") -> None:
    """Recursively verify every JSON object key strictly matches camelCase."""
    if isinstance(value, dict):
        for key, item in value.items():
            assert isinstance(key, str), f"Non-string key at {path}: {key!r}"
            assert _CAMEL_CASE_RE.match(key), f"Non-camelCase key at {path}.{key}"
            _assert_strict_camel_case(item, f"{path}.{key}")
    elif isinstance(value, list):
        for idx, item in enumerate(value):
            _assert_strict_camel_case(item, f"{path}[{idx}]")


def _cleanup_blueprint_accounts(app: Any, emails: list[str]) -> None:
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
            session.execute(
                text("DELETE FROM review_cards WHERE user_id = ANY(:ids)"),
                {"ids": ids},
            )
        session.commit()
    cleanup_accounts(app, emails)


@pytest.fixture()
def blueprint_client() -> Iterator[tuple[TestClient, list[str]]]:
    require_database()
    app = create_app(Settings.from_env())
    emails: list[str] = []
    with TestClient(app) as client:
        try:
            yield client, emails
        finally:
            _cleanup_blueprint_accounts(app, emails)


def _seed_overrun_execution_history(
    app: Any,
    email: str,
    *,
    planned_minutes: int = 60,
    actual_minutes: int = 120,
    task_count: int = 4,
) -> None:
    """Insert real completed tasks + ExecutionLogs producing optimismRatio > 1.0."""
    today = datetime.now(USER_TIMEZONE).date()
    now_utc = datetime.now(UTC)

    with session_scope(app.state.session_factory) as session:
        user_id = int(
            session.execute(
                text("SELECT id FROM users WHERE lower(email) = :email"),
                {"email": email.lower()},
            ).scalar_one()
        )
        goal = Goal(
            user_id=user_id,
            title="历史基线校准目标",
            description="用于生成真实执行耗时校准样本",
            category="engineering",
            priority="HIGH",
            due_date=today + timedelta(days=30),
            weekly_available_minutes=360,
            completion_criteria="完成所有历史基准任务",
            revision=1,
        )
        session.add(goal)
        session.flush()

        stage = Stage(goal_id=goal.id, title="历史阶段", order_index=1)
        session.add(stage)
        session.flush()

        for idx in range(task_count):
            t = Task(
                goal_id=goal.id,
                stage_id=stage.id,
                title=f"历史实测任务 {idx + 1}",
                status="COMPLETED",
                due_date=today - timedelta(days=idx + 1),
                priority="HIGH",
                planned_minutes=planned_minutes,
                completion_criteria="代码与单测全部通过",
                completed_at=now_utc - timedelta(days=idx + 1),
            )
            session.add(t)
            session.flush()
            session.add(
                ExecutionLog(
                    user_id=user_id,
                    goal_id=goal.id,
                    task_id=t.id,
                    actual_minutes=actual_minutes,
                    content="真实执行记录：调试与边界处理耗时超出预期",
                    recorded_at=now_utc - timedelta(days=idx + 1),
                )
            )
        session.commit()


def test_blueprints_catalog_structure_category_filter_and_detail(
    blueprint_client: tuple[TestClient, list[str]],
) -> None:
    client, emails = blueprint_client
    register(client, emails, prefix="bp-catalog")

    resp = client.get("/api/v1/blueprints")
    assert resp.status_code == 200, resp.text
    body = resp.json()
    _assert_strict_camel_case(body)

    assert body["total"] == 10
    assert len(body["items"]) == 10
    assert set(body["categories"]) == EXPECTED_CATEGORIES

    slugs = {item["slug"] for item in body["items"]}
    assert slugs == EXPECTED_BLUEPRINT_SLUGS

    required_blueprint_keys = {
        "slug",
        "title",
        "subtitle",
        "category",
        "categoryLabel",
        "difficulty",
        "recommendedWeeklyMinutes",
        "estimatedWeeks",
        "tags",
        "summary",
        "completionCriteria",
        "stageCount",
        "taskCount",
        "flashcardCount",
        "totalPlannedMinutes",
        "stages",
        "flashcards",
    }

    for item in body["items"]:
        assert set(item.keys()) == required_blueprint_keys
        assert item["difficulty"] in {"medium", "high"}
        assert 1 <= len(item["title"]) <= 200
        assert 1 <= len(item["summary"]) <= 2000
        assert 1 <= len(item["completionCriteria"]) <= 2000
        assert item["recommendedWeeklyMinutes"] >= 60
        assert item["estimatedWeeks"] >= 1
        assert len(item["tags"]) >= 3

        stages = item["stages"]
        assert 3 <= len(stages) <= 4, f"{item['slug']} has {len(stages)} stages"
        assert item["stageCount"] == len(stages)

        all_tasks: list[dict[str, Any]] = []
        prev_offset = -1
        for idx, stage in enumerate(stages, start=1):
            assert stage["orderIndex"] == idx
            assert 1 <= len(stage["title"]) <= 200
            assert len(stage["tasks"]) >= 1
            for task in stage["tasks"]:
                assert 1 <= len(task["title"]) <= 200
                assert task["priority"] in {"HIGH", "MEDIUM", "LOW"}
                assert task["plannedMinutes"] >= 20
                assert task["dayOffset"] >= 0
                assert task["dayOffset"] >= prev_offset, (
                    f"Non-monotonic dayOffset in {item['slug']}"
                )
                prev_offset = task["dayOffset"]
                assert 15 <= len(task["completionCriteria"]) <= 2000
                all_tasks.append(task)

        assert 8 <= len(all_tasks) <= 12, f"{item['slug']} has {len(all_tasks)} tasks"
        assert item["taskCount"] == len(all_tasks)
        assert item["totalPlannedMinutes"] == sum(t["plannedMinutes"] for t in all_tasks)
        assert (
            math.ceil(item["totalPlannedMinutes"] / item["recommendedWeeklyMinutes"])
            == item["estimatedWeeks"]
        )

        flashcards = item["flashcards"]
        assert 4 <= len(flashcards) <= 6, f"{item['slug']} has {len(flashcards)} flashcards"
        assert item["flashcardCount"] == len(flashcards)
        for card in flashcards:
            assert 10 <= len(card["front"]) <= 2000
            assert 20 <= len(card["back"]) <= 4000

    # Case-insensitive category filter ("language" has IELTS + CET-6)
    lang_upper = client.get("/api/v1/blueprints", params={"category": "LANGUAGE"})
    assert lang_upper.status_code == 200, lang_upper.text
    lang_body = lang_upper.json()
    _assert_strict_camel_case(lang_body)
    assert lang_body["total"] == 2
    assert {item["slug"] for item in lang_body["items"]} == {"ielts-7-8w", "cet6-550-6w"}
    assert set(lang_body["categories"]) == EXPECTED_CATEGORIES

    # Whitespace/empty category returns full catalog
    blank_cat = client.get("/api/v1/blueprints", params={"category": "   "})
    assert blank_cat.status_code == 200
    assert blank_cat.json()["total"] == 10

    # Unknown category -> 200 with empty items and full categories list
    unknown_cat = client.get("/api/v1/blueprints", params={"category": "unknown-category"})
    assert unknown_cat.status_code == 200, unknown_cat.text
    unknown_body = unknown_cat.json()
    _assert_strict_camel_case(unknown_body)
    assert unknown_body["total"] == 0
    assert unknown_body["items"] == []
    assert set(unknown_body["categories"]) == EXPECTED_CATEGORIES

    # Detail lookup
    detail_resp = client.get("/api/v1/blueprints/cs-thesis-2027-6w")
    assert detail_resp.status_code == 200, detail_resp.text
    detail_body = detail_resp.json()
    _assert_strict_camel_case(detail_body)
    assert detail_body["slug"] == "cs-thesis-2027-6w"
    assert detail_body["category"] == "academic"
    assert detail_body["stageCount"] == 4
    assert detail_body["taskCount"] == 10
    assert detail_body["flashcardCount"] == 5


def test_install_blueprint_atomic_postgres_persistence_and_options(
    blueprint_client: tuple[TestClient, list[str]],
) -> None:
    client, emails = blueprint_client
    register(client, emails, prefix="bp-install")

    bp = client.get("/api/v1/blueprints/cs-thesis-2027-6w").json()
    today = datetime.now(USER_TIMEZONE).date()

    # 1. Install with defaults + today startDate (cold-start user -> optimismRatio == 1.0)
    install_resp = client.post(
        "/api/v1/blueprints/cs-thesis-2027-6w/install",
        json={
            "weeklyAvailableMinutes": 420,
            "startDate": today.isoformat(),
            "applyCognitiveCalibration": True,
            "includeFlashcards": True,
        },
        headers=headers(client),
    )
    assert install_resp.status_code == 201, install_resp.text
    installed = install_resp.json()
    _assert_strict_camel_case(installed)

    assert set(installed.keys()) == {
        "goalId",
        "slug",
        "title",
        "stageCount",
        "taskCount",
        "flashcardCount",
        "estimatedWeeks",
        "appliedOptimismRatio",
        "startDate",
        "dueDate",
        "totalPlannedMinutes",
    }
    assert installed["slug"] == "cs-thesis-2027-6w"
    assert installed["title"] == bp["title"]
    assert installed["stageCount"] == bp["stageCount"]
    assert installed["taskCount"] == bp["taskCount"]
    assert installed["flashcardCount"] == bp["flashcardCount"]
    assert installed["appliedOptimismRatio"] == pytest.approx(1.0)
    assert installed["totalPlannedMinutes"] == bp["totalPlannedMinutes"]
    assert installed["estimatedWeeks"] == bp["estimatedWeeks"]
    assert installed["startDate"] == today.isoformat()
    expected_due = today + timedelta(days=installed["estimatedWeeks"] * 7)
    assert date.fromisoformat(installed["dueDate"]) >= expected_due

    goal_public_id = installed["goalId"]

    # Verify via Goal Detail API
    goal_detail = detail(client, goal_public_id)
    assert goal_detail["goal"]["title"] == bp["title"]
    assert goal_detail["goal"]["category"] == "academic"
    assert goal_detail["goal"]["weeklyAvailableMinutes"] == 420
    assert goal_detail["goal"]["sourceVersion"] == "sv-1"
    assert len(goal_detail["stages"]) == bp["stageCount"]
    assert [s["order"] for s in goal_detail["stages"]] == list(range(1, bp["stageCount"] + 1))
    assert len(goal_detail["tasks"]) == bp["taskCount"]
    prev_due = today
    for task in goal_detail["tasks"]:
        assert task["status"] == "TODO"
        assert task["plannedMinutes"] >= 15
        task_due = date.fromisoformat(task["dueDate"])
        assert task_due >= prev_due
        prev_due = task_due

    # Verify via Goal Audits API
    audits_resp = client.get(
        f"/api/v1/goals/{goal_public_id}/audits",
        headers=headers(client),
    )
    assert audits_resp.status_code == 200, audits_resp.text
    audits_body = audits_resp.json()
    _assert_strict_camel_case(audits_body)
    assert len(audits_body["items"]) == 1
    audit_item = audits_body["items"][0]
    assert audit_item["entityType"] == "GOAL"
    assert audit_item["operation"] == "CREATE"
    assert audit_item["actor"] == "USER"
    assert audit_item["sourceVersionBefore"] == "sv-0"
    assert audit_item["sourceVersionAfter"] == "sv-1"
    assert audit_item["afterSnapshot"]["blueprintSlug"] == "cs-thesis-2027-6w"

    # Verify ReviewCards directly in PostgreSQL and via /learning/review-cards/due
    with session_scope(client.app.state.session_factory) as session:
        goal_row = session.execute(
            select(Goal).where(Goal.public_id == goal_public_id)
        ).scalar_one()
        cards = (
            session.execute(
                select(ReviewCard)
                .where(ReviewCard.goal_id == goal_row.id)
                .order_by(ReviewCard.due_date.asc(), ReviewCard.id.asc())
            )
            .scalars()
            .all()
        )
        assert len(cards) == bp["flashcardCount"]
        for idx, card in enumerate(cards):
            assert card.user_id == goal_row.user_id
            assert card.easiness_factor == pytest.approx(2.5)
            assert card.interval_days == 1
            assert card.repetitions == 0
            assert card.due_date == today + timedelta(days=idx)
            assert card.front == bp["flashcards"][idx]["front"]
            assert card.back == bp["flashcards"][idx]["back"]

    due_resp = client.get(
        "/api/v1/learning/review-cards/due",
        params={"goalId": goal_public_id},
        headers=headers(client),
    )
    assert due_resp.status_code == 200, due_resp.text
    # Card idx=0 has due_date == today so it is immediately due
    assert due_resp.json()["dueCount"] == 1

    # 2. Install same blueprint with includeFlashcards=False & smaller weekly capacity (duplicate allowed)
    no_cards_resp = client.post(
        "/api/v1/blueprints/cs-thesis-2027-6w/install",
        json={
            "weeklyAvailableMinutes": 210,
            "startDate": today.isoformat(),
            "applyCognitiveCalibration": False,
            "includeFlashcards": False,
        },
        headers=headers(client),
    )
    assert no_cards_resp.status_code == 201, no_cards_resp.text
    no_cards = no_cards_resp.json()
    _assert_strict_camel_case(no_cards)
    assert no_cards["goalId"] != goal_public_id
    assert no_cards["flashcardCount"] == 0
    assert no_cards["appliedOptimismRatio"] == pytest.approx(1.0)
    assert no_cards["estimatedWeeks"] > installed["estimatedWeeks"]
    assert date.fromisoformat(no_cards["dueDate"]) > date.fromisoformat(installed["dueDate"])

    with session_scope(client.app.state.session_factory) as session:
        goal2 = session.execute(
            select(Goal).where(Goal.public_id == no_cards["goalId"])
        ).scalar_one()
        cards2 = (
            session.execute(select(ReviewCard).where(ReviewCard.goal_id == goal2.id))
            .scalars()
            .all()
        )
        assert cards2 == []

    # 3. Install with omitted body (defaults apply cleanly)
    default_resp = client.post(
        "/api/v1/blueprints/cet6-550-6w/install",
        headers=headers(client),
    )
    assert default_resp.status_code == 201, default_resp.text
    default_body = default_resp.json()
    _assert_strict_camel_case(default_body)
    assert default_body["slug"] == "cet6-550-6w"
    assert default_body["startDate"] == today.isoformat()
    assert default_body["flashcardCount"] == 4


def test_install_blueprint_cognitive_calibration_vs_uncalibrated(
    blueprint_client: tuple[TestClient, list[str]],
) -> None:
    client, emails = blueprint_client
    email = register(client, emails, prefix="bp-calib")

    # Seed real ExecutionLogs: 4 tasks planned 60m, actual 120m (ratio 2.0) ->
    # smoothed EWMA = (3*1.0 + 4*2.0)/(3+4) = 1.57
    _seed_overrun_execution_history(
        client.app, email, planned_minutes=60, actual_minutes=120, task_count=4
    )

    profile_resp = client.get("/api/v1/assistant/cognitive-profile")
    assert profile_resp.status_code == 200, profile_resp.text
    expected_ratio = round(float(profile_resp.json()["optimismRatio"]), 2)
    assert expected_ratio > 1.3

    fixed_start = date(2027, 2, 1)
    bp = client.get("/api/v1/blueprints/indie-micro-saas-30d").json()

    # Calibrated install
    cal_resp = client.post(
        "/api/v1/blueprints/indie-micro-saas-30d/install",
        json={
            "weeklyAvailableMinutes": 480,
            "startDate": fixed_start.isoformat(),
            "applyCognitiveCalibration": True,
            "includeFlashcards": True,
        },
        headers=headers(client),
    )
    assert cal_resp.status_code == 201, cal_resp.text
    cal = cal_resp.json()
    _assert_strict_camel_case(cal)

    # Uncalibrated install
    raw_resp = client.post(
        "/api/v1/blueprints/indie-micro-saas-30d/install",
        json={
            "weeklyAvailableMinutes": 480,
            "startDate": fixed_start.isoformat(),
            "applyCognitiveCalibration": False,
            "includeFlashcards": False,
        },
        headers=headers(client),
    )
    assert raw_resp.status_code == 201, raw_resp.text
    raw = raw_resp.json()
    _assert_strict_camel_case(raw)

    assert cal["appliedOptimismRatio"] == pytest.approx(expected_ratio)
    assert raw["appliedOptimismRatio"] == pytest.approx(1.0)
    assert raw["totalPlannedMinutes"] == bp["totalPlannedMinutes"]
    assert cal["totalPlannedMinutes"] > raw["totalPlannedMinutes"]
    assert cal["estimatedWeeks"] > raw["estimatedWeeks"]
    assert date.fromisoformat(cal["dueDate"]) > date.fromisoformat(raw["dueDate"])

    cal_detail = detail(client, cal["goalId"])
    raw_detail = detail(client, raw["goalId"])
    assert len(cal_detail["tasks"]) == len(raw_detail["tasks"]) == bp["taskCount"]

    prev_cal_due = fixed_start
    for cal_task, raw_task in zip(cal_detail["tasks"], raw_detail["tasks"], strict=True):
        assert cal_task["plannedMinutes"] > raw_task["plannedMinutes"]
        assert cal_task["plannedMinutes"] % 5 == 0
        assert cal_task["plannedMinutes"] >= 15
        cal_due = date.fromisoformat(cal_task["dueDate"])
        raw_due = date.fromisoformat(raw_task["dueDate"])
        assert cal_due >= prev_cal_due
        assert cal_due >= raw_due
        prev_cal_due = cal_due

    # Also verify downward calibration (optimismRatio < 1.0) on a fast-finishing user
    fast_client = TestClient(client.app)
    try:
        fast_email = register(fast_client, emails, prefix="bp-fast")
        _seed_overrun_execution_history(
            client.app, fast_email, planned_minutes=120, actual_minutes=30, task_count=4
        )
        fast_resp = fast_client.post(
            "/api/v1/blueprints/indie-micro-saas-30d/install",
            json={
                "weeklyAvailableMinutes": 480,
                "startDate": fixed_start.isoformat(),
                "applyCognitiveCalibration": True,
                "includeFlashcards": False,
            },
            headers=headers(fast_client),
        )
        assert fast_resp.status_code == 201, fast_resp.text
        fast_body = fast_resp.json()
        _assert_strict_camel_case(fast_body)
        assert 0.25 <= fast_body["appliedOptimismRatio"] < 0.8
        assert fast_body["totalPlannedMinutes"] < raw["totalPlannedMinutes"]
        assert fast_body["estimatedWeeks"] <= raw["estimatedWeeks"]
        fast_detail = detail(fast_client, fast_body["goalId"])
        for t in fast_detail["tasks"]:
            assert t["plannedMinutes"] >= 15
            assert t["plannedMinutes"] % 5 == 0
    finally:
        fast_client.close()


def test_install_all_ten_blueprints_satisfy_postgres_constraints(
    blueprint_client: tuple[TestClient, list[str]],
) -> None:
    """Every single one of the 10 curated blueprints installs cleanly into PostgreSQL."""
    client, emails = blueprint_client
    register(client, emails, prefix="bp-all10")

    catalog = client.get("/api/v1/blueprints").json()
    assert catalog["total"] == 10
    hdrs = headers(client)
    start_str = date(2027, 3, 1).isoformat()

    created_goal_ids: set[str] = set()
    for bp in catalog["items"]:
        resp = client.post(
            f"/api/v1/blueprints/{bp['slug']}/install",
            json={
                "weeklyAvailableMinutes": bp["recommendedWeeklyMinutes"],
                "startDate": start_str,
                "applyCognitiveCalibration": True,
                "includeFlashcards": True,
            },
            headers=hdrs,
        )
        assert resp.status_code == 201, f"{bp['slug']} failed: {resp.text}"
        body = resp.json()
        _assert_strict_camel_case(body)
        assert body["slug"] == bp["slug"]
        assert body["stageCount"] == bp["stageCount"]
        assert body["taskCount"] == bp["taskCount"]
        assert body["flashcardCount"] == bp["flashcardCount"]
        assert body["estimatedWeeks"] == bp["estimatedWeeks"]
        assert body["totalPlannedMinutes"] == bp["totalPlannedMinutes"]
        created_goal_ids.add(body["goalId"])

    assert len(created_goal_ids) == 10


def test_install_blueprint_atomic_rollback_on_mid_tx_error(
    blueprint_client: tuple[TestClient, list[str]],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    client, emails = blueprint_client
    email = register(client, emails, prefix="bp-rollback")

    with session_scope(client.app.state.session_factory) as session:
        user = session.execute(
            select(User).where(text("lower(email) = :email").bindparams(email=email.lower()))
        ).scalar_one()

        original_commit = session.commit

        def _boom() -> None:
            raise RuntimeError("simulated DB commit failure")

        monkeypatch.setattr(session, "commit", _boom)
        with pytest.raises(RuntimeError, match="simulated DB commit failure"):
            install_blueprint(
                session,
                user,
                "opensource-github-habit",
                weekly_available_minutes=240,
                include_flashcards=True,
            )
        monkeypatch.setattr(session, "commit", original_commit)

    # Confirm zero partial rows persisted in PostgreSQL
    with session_scope(client.app.state.session_factory) as session:
        user_id = int(
            session.execute(
                text("SELECT id FROM users WHERE lower(email) = :email"),
                {"email": email.lower()},
            ).scalar_one()
        )
        assert session.execute(select(Goal).where(Goal.user_id == user_id)).scalars().all() == []
        assert (
            session.execute(select(GoalAudit).where(GoalAudit.user_id == user_id)).scalars().all()
            == []
        )
        assert (
            session.execute(select(ReviewCard).where(ReviewCard.user_id == user_id))
            .scalars()
            .all()
            == []
        )


def test_blueprints_auth_csrf_not_found_and_validation_guards(
    blueprint_client: tuple[TestClient, list[str]],
) -> None:
    client, emails = blueprint_client

    # 1. Unauthenticated -> 401 AUTH_REQUIRED on all endpoints
    for method, url in (
        ("GET", "/api/v1/blueprints"),
        ("GET", "/api/v1/blueprints/cs-thesis-2027-6w"),
        ("POST", "/api/v1/blueprints/cs-thesis-2027-6w/install"),
    ):
        resp = client.request(method, url)
        assert resp.status_code == 401, f"{method} {url} -> {resp.status_code}"
        assert resp.json()["error"]["code"] == "AUTH_REQUIRED"

    register(client, emails, prefix="bp-guards")

    # 2. Authenticated POST without CSRF -> 403 CSRF_TOKEN_INVALID
    no_csrf = client.post(
        "/api/v1/blueprints/cs-thesis-2027-6w/install",
        json={"weeklyAvailableMinutes": 360},
    )
    assert no_csrf.status_code == 403, no_csrf.text
    assert no_csrf.json()["error"]["code"] == "CSRF_TOKEN_INVALID"

    bad_csrf = client.post(
        "/api/v1/blueprints/cs-thesis-2027-6w/install",
        json={"weeklyAvailableMinutes": 360},
        headers={"X-XSRF-TOKEN": "wrong-csrf-token"},
    )
    assert bad_csrf.status_code == 403, bad_csrf.text
    assert bad_csrf.json()["error"]["code"] == "CSRF_TOKEN_INVALID"

    # 3. Unknown slug -> 404 BLUEPRINT_NOT_FOUND
    missing_detail = client.get("/api/v1/blueprints/does-not-exist-slug")
    assert missing_detail.status_code == 404, missing_detail.text
    assert missing_detail.json()["error"]["code"] == "BLUEPRINT_NOT_FOUND"

    missing_install = client.post(
        "/api/v1/blueprints/does-not-exist-slug/install",
        json={"weeklyAvailableMinutes": 360},
        headers=headers(client),
    )
    assert missing_install.status_code == 404, missing_install.text
    assert missing_install.json()["error"]["code"] == "BLUEPRINT_NOT_FOUND"

    # 4. Strict 422 payload validation
    invalid_payloads: list[dict[str, Any]] = [
        {"weeklyAvailableMinutes": 0},
        {"weeklyAvailableMinutes": -120},
        {"weeklyAvailableMinutes": 29},
        {"weeklyAvailableMinutes": 5041},
        {"weeklyAvailableMinutes": True},
        {"weeklyAvailableMinutes": "360"},
        {"weeklyAvailableMinutes": 360.5},
        {"applyCognitiveCalibration": "true"},
        {"applyCognitiveCalibration": 1},
        {"includeFlashcards": "false"},
        {"includeFlashcards": 0},
        {"startDate": "not-a-date"},
        {"startDate": "2027-02-30"},
        {"startDate": "2027-01-01T12:00:00Z"},
        {"startDate": "1999-12-31"},
        {"startDate": "2101-01-01"},
        {"startDate": "9999-12-31"},
        {"startDate": 1234567890},
        {"startDate": True},
        {"weeklyAvailableMinutes": 360, "extraUnexpectedKey": "forbid-me"},
    ]
    for bad_body in invalid_payloads:
        resp = client.post(
            "/api/v1/blueprints/cs-thesis-2027-6w/install",
            json=bad_body,
            headers=headers(client),
        )
        assert resp.status_code == 422, (
            f"Expected 422 for payload={bad_body!r}, got {resp.status_code}: {resp.text}"
        )


def test_blueprints_cross_user_isolation(
    blueprint_client: tuple[TestClient, list[str]],
) -> None:
    client_a, emails = blueprint_client
    email_a = register(client_a, emails, prefix="bp-alice")

    # Alice has strong overrun logs -> optimismRatio > 1.3
    _seed_overrun_execution_history(
        client_a.app, email_a, planned_minutes=60, actual_minutes=150, task_count=4
    )
    today = datetime.now(USER_TIMEZONE).date()

    alice_install = client_a.post(
        "/api/v1/blueprints/kaoyan-408-12w/install",
        json={
            "weeklyAvailableMinutes": 480,
            "startDate": today.isoformat(),
            "applyCognitiveCalibration": True,
            "includeFlashcards": True,
        },
        headers=headers(client_a),
    )
    assert alice_install.status_code == 201, alice_install.text
    alice_body = alice_install.json()
    assert alice_body["appliedOptimismRatio"] > 1.4
    alice_goal_id = alice_body["goalId"]

    client_b = TestClient(client_a.app)
    try:
        register(client_b, emails, prefix="bp-bob")

        # Bob has zero execution logs -> his calibration MUST stay 1.0 (unaffected by Alice)
        bob_install = client_b.post(
            "/api/v1/blueprints/kaoyan-408-12w/install",
            json={
                "weeklyAvailableMinutes": 480,
                "startDate": today.isoformat(),
                "applyCognitiveCalibration": True,
                "includeFlashcards": True,
            },
            headers=headers(client_b),
        )
        assert bob_install.status_code == 201, bob_install.text
        bob_body = bob_install.json()
        assert bob_body["appliedOptimismRatio"] == pytest.approx(1.0)
        assert bob_body["totalPlannedMinutes"] < alice_body["totalPlannedMinutes"]
        assert bob_body["goalId"] != alice_goal_id

        # Bob cannot read Alice's installed goal or review cards
        bob_goals = client_b.get("/api/v1/goals", headers=headers(client_b))
        assert bob_goals.status_code == 200
        assert all(g["goalId"] != alice_goal_id for g in bob_goals.json())

        bob_read_alice = client_b.get(
            f"/api/v1/goals/{alice_goal_id}",
            headers=headers(client_b),
        )
        assert bob_read_alice.status_code == 404
        assert bob_read_alice.json()["error"]["code"] == "RESOURCE_NOT_FOUND"

        bob_cards = client_b.get(
            "/api/v1/learning/review-cards/due",
            headers=headers(client_b),
        )
        assert bob_cards.status_code == 200
        assert all(c["goalId"] != alice_goal_id for c in bob_cards.json()["items"])

        bob_alice_cards = client_b.get(
            "/api/v1/learning/review-cards/due",
            params={"goalId": alice_goal_id},
            headers=headers(client_b),
        )
        assert bob_alice_cards.status_code == 404
        assert bob_alice_cards.json()["error"]["code"] == "RESOURCE_NOT_FOUND"
    finally:
        client_b.close()
