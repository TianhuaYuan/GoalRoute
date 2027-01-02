"""B10 verification tests for Life RPG profile & Weekly Chronicle magazine engine.

Covers 3 mandatory QA hardening rounds against real PostgreSQL data:
- Round 1 (Core Signal & Domain Verification):
  * Real goals, stages, tasks (TODO/IN_PROGRESS/BLOCKED/COMPLETED), execution_logs
    (including blocker recovery), review_cards (due & reviewed), personal_skills
    (enabled & disabled)
  * Monotonic XP / level / nextLevelXp / progressPct progression
  * Exact 5 attributes (execution, focus, mastery, calibration, grit) with int 0..100,
    Chinese label, and non-empty data-backed basis
  * Exact 8 badges with `unlocked == (progress >= target)` and dynamic unlocking of
    all 8 badges as real data crosses each threshold
  * Exact 3 dailyQuests reflecting real unfinished tasks, due review cards, and today's
    30-minute focus check-in flipping `completed` from False -> True
  * Accurate lifeProgress bounds & leap-year unit tests via service `now=...`
  * GET /api/v1/rpg/weekly-chronicle (`days=7` and `days=30`) + `goalId` filtering
- Round 2 (Edge, Isolation & Performance Stress):
  * Brand-new empty 0-goal account (200, no ZeroDivisionError, level=1, xp=0,
    progressPct=0.0, 8 locked badges, 3 cold-start quests)
  * 120 execution logs service benchmark: `build_life_rpg_profile` &
    `build_weekly_chronicle` each execute in < 50 ms
  * Illegal query parameters rejected with 422 INVALID_REQUEST
  * Auth 401 AUTH_REQUIRED & strict cross-user isolation + 404 RESOURCE_NOT_FOUND
- Round 3 (Strict camelCase Wire Contract):
  * Recursive `_assert_strict_camel_case` on every JSON response payload
"""

from __future__ import annotations

import os
import re
import time
import uuid
from collections.abc import Iterator
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, event, select, text

from app.core.config import Settings
from app.core.db import session_scope
from app.core.timezone import USER_TIMEZONE
from app.main import create_app
from app.models.agent_memory import PersonalSkill
from app.models.channels_telemetry import ReviewCard
from app.models.entities import ExecutionLog, Goal, Stage, Task, User
from tests.api._support import (
    cleanup_accounts,
    create_goal,
    error_code,
    headers,
    register,
)

ISO_DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
DATE_RANGE_RE = re.compile(r"^\d{4}-\d{2}-\d{2} ~ \d{4}-\d{2}-\d{2}$")
ISSUE_NO_RE = re.compile(r"^NO\.\d{4}-W\d{2}$")

EXPECTED_PROFILE_KEYS: set[str] = {
    "level",
    "title",
    "xp",
    "nextLevelXp",
    "progressPct",
    "streakDays",
    "stats",
    "attributes",
    "badges",
    "dailyQuests",
    "lifeProgress",
}

EXPECTED_STATS_KEYS: set[str] = {
    "goalsCount",
    "stagesCount",
    "tasksTotal",
    "tasksCompleted",
    "executionLogsCount",
    "totalFocusMinutes",
    "reviewCardsCount",
    "personalSkillsCount",
}

EXPECTED_ATTRIBUTES: dict[str, str] = {
    "execution": "执行力",
    "focus": "专注深度",
    "mastery": "知识沉淀",
    "calibration": "估时准度",
    "grit": "破阻韧性",
}

EXPECTED_BADGES: dict[str, tuple[str, int]] = {
    "barrier_breaker": ("破壁先锋", 1),
    "estimation_master": ("估时大师", 3),
    "streak_keeper": ("连胜守望", 7),
    "podcast_scholar": ("播客学者", 5),
    "knowledge_forger": ("知识锻造师", 2),
    "first_spark": ("星火初燃", 1),
    "deep_flow_voyager": ("心流航海家", 300),
    "milestone_architect": ("里程碑建筑师", 1),
}

EXPECTED_CHRONICLE_KEYS: set[str] = {
    "issueNo",
    "dateRange",
    "windowDays",
    "generatedAt",
    "coverHeadline",
    "editorialSummary",
    "goldenFocusWindow",
    "metrics",
    "highlights",
    "topWins",
    "overcomeBlockers",
    "acquiredSkills",
    "nextWeekFocus",
    "shareMarkdown",
}

EXPECTED_CHRONICLE_METRICS_KEYS: set[str] = {
    "totalFocusMinutes",
    "logsCount",
    "completedTasksCount",
    "recoveredBlockersCount",
    "newSkillsCount",
    "reviewedCardsCount",
    "activeDays",
    "level",
    "title",
}

ALLOWED_QUEST_TARGET_TYPES: set[str] = {"task", "review_card", "execution_log", "goal"}

_EXTRA_CLEANUP_TABLES: tuple[str, ...] = (
    "personal_skills",
    "review_cards",
    "pending_telemetry_records",
    "wechat_bindings",
    "user_memory_items",
    "patrol_alerts",
)


def _has_cjk(value: str) -> bool:
    return any("\u4e00" <= ch <= "\u9fff" for ch in value)


def _assert_strict_camel_case(value: Any, path: str = "$") -> None:
    """Recursively verify that every JSON object key is strictly camelCase."""

    if isinstance(value, dict):
        for key, item in value.items():
            assert isinstance(key, str), f"Non-string key at {path}: {key!r}"
            assert "_" not in key, f"snake_case key leak at {path}.{key}"
            assert key and not key[0].isupper(), f"PascalCase key leak at {path}.{key}"
            _assert_strict_camel_case(item, f"{path}.{key}")
    elif isinstance(value, list):
        for idx, item in enumerate(value):
            _assert_strict_camel_case(item, f"{path}[{idx}]")


def _database_url_from_dotenv() -> str | None:
    """Read DATABASE_URL from the repository .env file when env var is unset."""

    env_path = Path(__file__).resolve().parents[2] / ".env"
    if not env_path.is_file():
        return None
    for raw_line in env_path.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, val = line.split("=", 1)
        if key.strip() == "DATABASE_URL":
            cleaned = val.strip().strip('"').strip("'")
            if cleaned.startswith("postgresql+psycopg://"):
                return cleaned
    return None


def _build_b10_settings() -> Settings:
    """Resolve reachable PostgreSQL settings without silently skipping tests."""

    settings = Settings.from_env()
    candidates = [settings.database_url]
    if not os.environ.get("DATABASE_URL"):
        dotenv_url = _database_url_from_dotenv()
        if dotenv_url and dotenv_url not in candidates:
            candidates.insert(0, dotenv_url)

    last_error: Exception | None = None
    for url in candidates:
        engine = create_engine(url, connect_args={"connect_timeout": 2})
        try:
            with engine.connect() as conn:
                conn.execute(text("SELECT 1"))
            return settings.model_copy(update={"database_url": url})
        except Exception as exc:  # pragma: no cover - diagnostic fallback
            last_error = exc
        finally:
            engine.dispose()

    raise RuntimeError(
        "PostgreSQL database is required for B10 tests but was unreachable. "
        f"Tried {len(candidates)} URL(s); last error: {last_error}"
    )


def _cleanup_b10_rows(app: Any, emails: list[str]) -> None:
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
            for table in _EXTRA_CLEANUP_TABLES:
                session.execute(
                    text(f"DELETE FROM {table} WHERE user_id = ANY(:ids)"),
                    {"ids": ids},
                )
        session.commit()
    cleanup_accounts(app, emails)


@pytest.fixture()
def b10_client() -> Iterator[tuple[TestClient, list[str]]]:
    app = create_app(_build_b10_settings())
    emails: list[str] = []
    with TestClient(app) as client:
        try:
            yield client, emails
        finally:
            _cleanup_b10_rows(app, emails)


def _as_dict(result: Any) -> dict[str, Any]:
    if hasattr(result, "model_dump"):
        return result.model_dump(mode="json")
    assert isinstance(result, dict), f"Expected dict or Pydantic model, got {type(result)!r}"
    return result


def _get_user_by_email(session: Any, email: str) -> User:
    user = session.execute(
        select(User).where(text("lower(email) = :email")).params(email=email.lower())
    ).scalar_one()
    return user


def _get_goal_by_public_id(session: Any, goal_public_id: str) -> Goal:
    return session.execute(
        select(Goal).where(Goal.public_id == goal_public_id)
    ).scalar_one()


def _assert_profile_contract(payload: dict[str, Any]) -> dict[str, dict[str, Any]]:
    """Validate full LifeRpgProfileResponse structure and return badges keyed by id."""

    _assert_strict_camel_case(payload)
    assert EXPECTED_PROFILE_KEYS.issubset(payload.keys()), (
        f"Missing profile keys: {EXPECTED_PROFILE_KEYS - set(payload.keys())}"
    )

    assert isinstance(payload["level"], int) and 1 <= payload["level"] <= 99
    assert isinstance(payload["title"], str) and payload["title"] and _has_cjk(payload["title"])
    assert isinstance(payload["xp"], int) and payload["xp"] >= 0
    assert isinstance(payload["nextLevelXp"], int) and payload["nextLevelXp"] >= 150
    assert isinstance(payload["progressPct"], (int, float))
    assert 0.0 <= float(payload["progressPct"]) <= 100.0
    assert isinstance(payload["streakDays"], int) and payload["streakDays"] >= 0

    stats = payload["stats"]
    assert set(stats.keys()) == EXPECTED_STATS_KEYS
    for stat_key, stat_val in stats.items():
        assert isinstance(stat_val, int) and stat_val >= 0, f"Invalid stat {stat_key}={stat_val!r}"

    attrs = payload["attributes"]
    assert set(attrs.keys()) == set(EXPECTED_ATTRIBUTES.keys())
    for attr_key, expected_label in EXPECTED_ATTRIBUTES.items():
        attr = attrs[attr_key]
        assert set(attr.keys()) == {"score", "label", "basis"}
        assert isinstance(attr["score"], int) and 0 <= attr["score"] <= 100
        assert attr["label"] == expected_label
        assert isinstance(attr["basis"], str) and attr["basis"].strip()

    badges = payload["badges"]
    assert isinstance(badges, list) and len(badges) == 8
    badge_map: dict[str, dict[str, Any]] = {}
    for badge in badges:
        assert set(badge.keys()) == {
            "id",
            "name",
            "description",
            "unlocked",
            "progress",
            "target",
            "metricLabel",
        }
        badge_id = badge["id"]
        assert badge_id in EXPECTED_BADGES, f"Unexpected badge id: {badge_id!r}"
        expected_name, expected_target = EXPECTED_BADGES[badge_id]
        assert badge["name"] == expected_name
        assert badge["target"] == expected_target
        assert isinstance(badge["progress"], int) and badge["progress"] >= 0
        assert isinstance(badge["unlocked"], bool)
        assert badge["unlocked"] == (badge["progress"] >= badge["target"]), (
            f"Badge {badge_id} invariant violated: unlocked={badge['unlocked']}, "
            f"progress={badge['progress']}, target={badge['target']}"
        )
        assert isinstance(badge["description"], str) and badge["description"].strip()
        assert isinstance(badge["metricLabel"], str) and badge["metricLabel"].strip()
        badge_map[badge_id] = badge
    assert set(badge_map.keys()) == set(EXPECTED_BADGES.keys())

    quests = payload["dailyQuests"]
    assert isinstance(quests, list) and len(quests) == 3
    for quest in quests:
        assert set(quest.keys()) == {
            "questId",
            "title",
            "xpReward",
            "completed",
            "targetType",
            "targetId",
            "progressText",
        }
        assert isinstance(quest["questId"], str) and quest["questId"]
        assert isinstance(quest["title"], str) and quest["title"].strip()
        assert isinstance(quest["xpReward"], int) and quest["xpReward"] > 0
        assert isinstance(quest["completed"], bool)
        assert quest["targetType"] in ALLOWED_QUEST_TARGET_TYPES
        assert quest["targetId"] is None or isinstance(quest["targetId"], str)
        assert isinstance(quest["progressText"], str) and quest["progressText"].strip()

    lp = payload["lifeProgress"]
    assert set(lp.keys()) == {"timezone", "currentDate", "year", "month", "day"}
    assert isinstance(lp["timezone"], str) and lp["timezone"]
    assert ISO_DATE_RE.match(lp["currentDate"]), lp["currentDate"]

    year = lp["year"]
    assert set(year.keys()) == {
        "label",
        "elapsedDays",
        "totalDays",
        "remainingDays",
        "progressPct",
    }
    assert year["totalDays"] in (365, 366)
    assert 0 <= year["elapsedDays"] <= year["totalDays"]
    assert year["remainingDays"] >= 0
    assert 0.0 <= float(year["progressPct"]) <= 100.0

    month = lp["month"]
    assert set(month.keys()) == {
        "label",
        "elapsedDays",
        "totalDays",
        "remainingDays",
        "progressPct",
    }
    assert month["totalDays"] in (28, 29, 30, 31)
    assert 0 <= month["elapsedDays"] <= month["totalDays"]
    assert month["remainingDays"] >= 0
    assert 0.0 <= float(month["progressPct"]) <= 100.0

    day = lp["day"]
    assert set(day.keys()) == {
        "label",
        "elapsedMinutes",
        "totalMinutes",
        "remainingMinutes",
        "progressPct",
    }
    assert day["totalMinutes"] == 1440
    assert 0 <= day["elapsedMinutes"] <= 1440
    assert day["remainingMinutes"] >= 0
    assert day["elapsedMinutes"] + day["remainingMinutes"] == 1440
    assert 0.0 <= float(day["progressPct"]) <= 100.0

    return badge_map


def _assert_chronicle_contract(payload: dict[str, Any], *, expected_days: int) -> None:
    _assert_strict_camel_case(payload)
    assert EXPECTED_CHRONICLE_KEYS.issubset(payload.keys()), (
        f"Missing chronicle keys: {EXPECTED_CHRONICLE_KEYS - set(payload.keys())}"
    )
    assert ISSUE_NO_RE.match(payload["issueNo"]), f"Unexpected issueNo: {payload['issueNo']!r}"
    assert DATE_RANGE_RE.match(payload["dateRange"]), f"Unexpected dateRange: {payload['dateRange']!r}"
    assert payload["windowDays"] == expected_days
    assert isinstance(payload["generatedAt"], (str, datetime)) and bool(payload["generatedAt"])
    assert isinstance(payload["coverHeadline"], str) and payload["coverHeadline"].strip()
    assert isinstance(payload["editorialSummary"], str) and payload["editorialSummary"].strip()
    assert isinstance(payload["goldenFocusWindow"], str) and payload["goldenFocusWindow"].strip()

    metrics = payload["metrics"]
    assert set(metrics.keys()) == EXPECTED_CHRONICLE_METRICS_KEYS
    for key in (
        "totalFocusMinutes",
        "logsCount",
        "completedTasksCount",
        "recoveredBlockersCount",
        "newSkillsCount",
        "reviewedCardsCount",
        "activeDays",
    ):
        assert isinstance(metrics[key], int) and metrics[key] >= 0
    assert isinstance(metrics["level"], int) and 1 <= metrics["level"] <= 99
    assert isinstance(metrics["title"], str) and metrics["title"].strip()

    highlights = payload["highlights"]
    assert isinstance(highlights, list) and len(highlights) >= 1
    for item in highlights:
        assert set(item.keys()) == {"category", "title", "detail", "metric"}
        assert isinstance(item["title"], str) and item["title"].strip()

    for win in payload["topWins"]:
        assert set(win.keys()) == {"kind", "title", "detail", "xpEarned", "occurredAt"}
        assert isinstance(win["xpEarned"], int) and win["xpEarned"] >= 0

    for blocker in payload["overcomeBlockers"]:
        assert set(blocker.keys()) == {
            "taskId",
            "taskTitle",
            "blockerNote",
            "status",
            "loggedMinutes",
        }
        assert isinstance(blocker["loggedMinutes"], int) and blocker["loggedMinutes"] >= 0

    for skill in payload["acquiredSkills"]:
        assert set(skill.keys()) == {"skillId", "title", "strategy", "confidence"}
        assert 0.0 <= float(skill["confidence"]) <= 1.0

    next_focus = payload["nextWeekFocus"]
    assert isinstance(next_focus, list) and len(next_focus) >= 1
    for entry in next_focus:
        assert isinstance(entry, str) and entry.strip()

    share_md = payload["shareMarkdown"]
    assert isinstance(share_md, str) and len(share_md.strip()) > 20
    assert "#" in share_md


# ---------------------------------------------------------------------------
# Round 2: Authentication Guard
# ---------------------------------------------------------------------------


def test_rpg_auth_required(b10_client: tuple[TestClient, list[str]]) -> None:
    client, _ = b10_client

    profile_resp = client.get("/api/v1/rpg/profile")
    assert profile_resp.status_code == 401
    assert error_code(profile_resp) == "AUTH_REQUIRED"
    _assert_strict_camel_case(profile_resp.json())

    chronicle_resp = client.get("/api/v1/rpg/weekly-chronicle")
    assert chronicle_resp.status_code == 401
    assert error_code(chronicle_resp) == "AUTH_REQUIRED"
    _assert_strict_camel_case(chronicle_resp.json())


# ---------------------------------------------------------------------------
# Round 2: Brand-New Empty 0-Goal Account (Cold Start, ZeroDivision Safety)
# ---------------------------------------------------------------------------


def test_rpg_empty_zero_goal_account_cold_start(
    b10_client: tuple[TestClient, list[str]],
) -> None:
    client, emails = b10_client
    register(client, emails, prefix="b10-empty")

    prof_resp = client.get("/api/v1/rpg/profile", headers=headers(client))
    assert prof_resp.status_code == 200, prof_resp.text
    profile = prof_resp.json()
    badges = _assert_profile_contract(profile)

    assert profile["level"] == 1
    assert profile["xp"] == 0
    assert float(profile["progressPct"]) == 0.0
    assert profile["streakDays"] == 0
    assert all(val == 0 for val in profile["stats"].values())
    assert all(not b["unlocked"] and b["progress"] == 0 for b in badges.values())
    assert len(profile["dailyQuests"]) == 3

    chron_resp = client.get("/api/v1/rpg/weekly-chronicle", headers=headers(client))
    assert chron_resp.status_code == 200, chron_resp.text
    chronicle = chron_resp.json()
    _assert_chronicle_contract(chronicle, expected_days=7)
    assert chronicle["metrics"]["totalFocusMinutes"] == 0
    assert chronicle["metrics"]["logsCount"] == 0
    assert chronicle["metrics"]["completedTasksCount"] == 0
    assert chronicle["metrics"]["level"] == 1
    assert chronicle["overcomeBlockers"] == []
    assert chronicle["acquiredSkills"] == []


# ---------------------------------------------------------------------------
# Round 1: Monotonic XP/Level Growth, 5 Attributes, Dynamic Unlock of All 8 Badges
# ---------------------------------------------------------------------------


def test_rpg_profile_monotonic_growth_attributes_and_all_8_badges(
    b10_client: tuple[TestClient, list[str]],
) -> None:
    client, emails = b10_client
    email = register(client, emails, prefix="b10-rich")
    goal_dto = create_goal(client, title="构建高可用分布式调度系统")
    goal_public_id = goal_dto["goalId"]

    # Baseline: 1 goal, no tasks/logs yet -> xp == 0
    r0 = client.get("/api/v1/rpg/profile", headers=headers(client))
    assert r0.status_code == 200, r0.text
    p0 = r0.json()
    _assert_profile_contract(p0)
    assert p0["stats"]["goalsCount"] == 1
    assert p0["xp"] == 0
    assert p0["level"] == 1

    now_local = datetime.now(USER_TIMEZONE).replace(hour=10, minute=0, second=0, microsecond=0)
    now_utc = now_local.astimezone(UTC)
    today_local = now_local.date()

    # Phase 1: Seed 2 stages + 6 tasks covering all 4 statuses (TODO, IN_PROGRESS, BLOCKED, COMPLETED)
    with session_scope(client.app.state.session_factory) as session:
        user = _get_user_by_email(session, email)
        goal = _get_goal_by_public_id(session, goal_public_id)

        stage_done = Stage(goal_id=goal.id, title="阶段一：核心架构攻坚", order_index=1)
        stage_active = Stage(goal_id=goal.id, title="阶段二：压测与演进", order_index=2)
        session.add_all([stage_done, stage_active])
        session.flush()

        task_blocker_recovered = Task(
            goal_id=goal.id,
            stage_id=stage_done.id,
            title="攻克并发锁竞争瓶颈",
            status="COMPLETED",
            due_date=today_local + timedelta(days=5),
            priority="HIGH",
            planned_minutes=60,
            completion_criteria="压测 P99 延迟低于 50ms",
            completed_at=now_utc - timedelta(days=1),
        )
        task_est_2 = Task(
            goal_id=goal.id,
            stage_id=stage_done.id,
            title="实现 Raft 心跳检测模块",
            status="COMPLETED",
            due_date=today_local + timedelta(days=6),
            priority="NORMAL",
            planned_minutes=60,
            completion_criteria="单测全绿",
            completed_at=now_utc - timedelta(days=1),
        )
        task_est_3 = Task(
            goal_id=goal.id,
            stage_id=stage_done.id,
            title="补齐快照恢复校验",
            status="COMPLETED",
            due_date=today_local + timedelta(days=7),
            priority="NORMAL",
            planned_minutes=40,
            completion_criteria="校验和通过",
            completed_at=now_utc - timedelta(hours=18),
        )
        task_in_progress = Task(
            goal_id=goal.id,
            stage_id=stage_active.id,
            title="持续多日混沌压测迭代",
            status="IN_PROGRESS",
            due_date=today_local + timedelta(days=3),
            priority="HIGH",
            planned_minutes=120,
            completion_criteria="完成 7 天稳定性观测",
        )
        task_todo = Task(
            goal_id=goal.id,
            stage_id=stage_active.id,
            title="撰写容量规划报告",
            status="TODO",
            due_date=today_local + timedelta(days=4),
            priority="NORMAL",
            planned_minutes=45,
            completion_criteria="输出峰值 QPS 曲线",
        )
        task_blocked = Task(
            goal_id=goal.id,
            stage_id=stage_active.id,
            title="接入多机房专线联调",
            status="BLOCKED",
            due_date=today_local + timedelta(days=2),
            priority="HIGH",
            planned_minutes=60,
            completion_criteria="跨机房 RTT 达标",
        )
        session.add_all(
            [
                task_blocker_recovered,
                task_est_2,
                task_est_3,
                task_in_progress,
                task_todo,
                task_blocked,
            ]
        )
        session.flush()

        # Logs for stage_done tasks (today & yesterday) -> unlocks barrier_breaker,
        # estimation_master (55/60, 60/60, 45/40 all within ±25%), first_spark,
        # and milestone_architect (stage_done has 3/3 COMPLETED).
        session.add_all(
            [
                ExecutionLog(
                    user_id=user.id,
                    goal_id=goal.id,
                    task_id=task_blocker_recovered.id,
                    actual_minutes=55,
                    content="排查锁冲突并通过分段锁彻底解决",
                    blocked_reason="高并发下共享互斥锁产生严重队列堆积",
                    recorded_at=now_utc - timedelta(days=1),
                ),
                ExecutionLog(
                    user_id=user.id,
                    goal_id=goal.id,
                    task_id=task_est_2.id,
                    actual_minutes=60,
                    content="完成心跳检测与超时选举单测",
                    blocked_reason=None,
                    recorded_at=now_utc - timedelta(days=1),
                ),
                ExecutionLog(
                    user_id=user.id,
                    goal_id=goal.id,
                    task_id=task_est_3.id,
                    actual_minutes=45,
                    content="完成快照校验和与回滚测试",
                    blocked_reason=None,
                    recorded_at=now_utc,
                ),
            ]
        )
        session.commit()
        in_progress_task_id = task_in_progress.id
        goal_int_id = goal.id
        user_int_id = user.id

    r1 = client.get("/api/v1/rpg/profile", headers=headers(client))
    assert r1.status_code == 200, r1.text
    p1 = r1.json()
    b1 = _assert_profile_contract(p1)

    assert p1["xp"] > p0["xp"]
    assert p1["level"] >= p0["level"]
    assert p1["stats"]["stagesCount"] == 2
    assert p1["stats"]["tasksTotal"] == 6
    assert p1["stats"]["tasksCompleted"] == 3
    assert p1["stats"]["executionLogsCount"] == 3
    assert p1["stats"]["totalFocusMinutes"] == 160

    # 4 badges unlocked now, 4 still locked
    assert b1["barrier_breaker"]["unlocked"] is True
    assert b1["barrier_breaker"]["progress"] >= 1
    assert b1["estimation_master"]["unlocked"] is True
    assert b1["estimation_master"]["progress"] >= 3
    assert b1["first_spark"]["unlocked"] is True
    assert b1["milestone_architect"]["unlocked"] is True
    assert b1["streak_keeper"]["unlocked"] is False
    assert b1["deep_flow_voyager"]["unlocked"] is False
    assert b1["podcast_scholar"]["unlocked"] is False
    assert b1["knowledge_forger"]["unlocked"] is False

    # Phase 2: Add 7-day consecutive focus logs (30 min/day for days 0..6 ago)
    # Total focus becomes 160 + 210 = 370 min (>= 300), streakDays >= 7
    with session_scope(client.app.state.session_factory) as session:
        for offset in range(7):
            session.add(
                ExecutionLog(
                    user_id=user_int_id,
                    goal_id=goal_int_id,
                    task_id=in_progress_task_id,
                    actual_minutes=30,
                    content=f"连续第 {7 - offset} 天稳定性压测巡检",
                    blocked_reason=None,
                    recorded_at=now_utc - timedelta(days=offset),
                )
            )
        session.commit()

    r2 = client.get("/api/v1/rpg/profile", headers=headers(client))
    assert r2.status_code == 200, r2.text
    p2 = r2.json()
    b2 = _assert_profile_contract(p2)

    assert p2["xp"] > p1["xp"]
    assert p2["level"] >= p1["level"]
    assert p2["streakDays"] >= 7
    assert p2["stats"]["totalFocusMinutes"] == 370
    assert b2["streak_keeper"]["unlocked"] is True
    assert b2["deep_flow_voyager"]["unlocked"] is True

    # Phase 3: Seed review cards (total repetitions = 3 + 2 = 5 -> unlocks podcast_scholar)
    with session_scope(client.app.state.session_factory) as session:
        session.add_all(
            [
                ReviewCard(
                    user_id=user_int_id,
                    goal_id=goal_int_id,
                    task_id=in_progress_task_id,
                    front="分段锁相比全局锁的核心收益是什么？",
                    back="缩小临界区粒度并降低多核缓存行争用。",
                    easiness_factor=2.5,
                    interval_days=6,
                    repetitions=3,
                    due_date=today_local + timedelta(days=4),
                    last_reviewed_at=now_utc - timedelta(days=1),
                ),
                ReviewCard(
                    user_id=user_int_id,
                    goal_id=goal_int_id,
                    task_id=in_progress_task_id,
                    front="Raft Leader 租约为何能避免线性读走日志？",
                    back="在租约窗口内可确保不会出现新 Leader 提交新任期。",
                    easiness_factor=2.4,
                    interval_days=1,
                    repetitions=2,
                    due_date=today_local,
                    last_reviewed_at=now_utc - timedelta(days=2),
                ),
            ]
        )
        session.commit()

    r3 = client.get("/api/v1/rpg/profile", headers=headers(client))
    assert r3.status_code == 200, r3.text
    p3 = r3.json()
    b3 = _assert_profile_contract(p3)

    assert p3["xp"] > p2["xp"]
    assert p3["stats"]["reviewCardsCount"] == 2
    assert b3["podcast_scholar"]["unlocked"] is True
    assert b3["podcast_scholar"]["progress"] == 5

    # Phase 4: Seed 1 enabled skill + 1 disabled skill -> knowledge_forger still locked (1/2)
    with session_scope(client.app.state.session_factory) as session:
        session.add_all(
            [
                PersonalSkill(
                    user_id=user_int_id,
                    slug=f"morning-lock-debug-{uuid.uuid4().hex[:6]}",
                    title="上午黄金窗口排查并发瓶颈",
                    trigger_condition="遇到高并发延迟抖动时",
                    strategy="先采集火焰图，再拆分临界区做基准压测",
                    markdown_body="# 策略\n先采样再优化",
                    enabled=True,
                    confidence=0.9,
                    source_log_count=3,
                ),
                PersonalSkill(
                    user_id=user_int_id,
                    slug=f"disabled-draft-skill-{uuid.uuid4().hex[:6]}",
                    title="未启用的草稿方法卡",
                    trigger_condition="草稿阶段",
                    strategy="暂未启用，不应计入知识锻造师目标",
                    markdown_body="# 草稿",
                    enabled=False,
                    confidence=0.6,
                    source_log_count=1,
                ),
            ]
        )
        session.commit()

    r4 = client.get("/api/v1/rpg/profile", headers=headers(client))
    assert r4.status_code == 200, r4.text
    p4 = r4.json()
    b4 = _assert_profile_contract(p4)
    assert p4["xp"] > p3["xp"]
    assert b4["knowledge_forger"]["progress"] == 1
    assert b4["knowledge_forger"]["unlocked"] is False

    # Phase 5: Add a 2nd enabled personal skill -> ALL 8 badges unlocked!
    with session_scope(client.app.state.session_factory) as session:
        session.add(
            PersonalSkill(
                user_id=user_int_id,
                slug=f"checklist-estimation-{uuid.uuid4().hex[:6]}",
                title="三点估时校准法",
                trigger_condition="拆分 60 分钟以上任务时",
                strategy="按历史实际耗时均值校准乐观偏差",
                markdown_body="# 策略\n记录实际耗时并复盘偏差",
                enabled=True,
                confidence=0.88,
                source_log_count=4,
            )
        )
        session.commit()

    r5 = client.get("/api/v1/rpg/profile", headers=headers(client))
    assert r5.status_code == 200, r5.text
    p5 = r5.json()
    b5 = _assert_profile_contract(p5)

    assert p5["xp"] > p4["xp"]
    assert p5["level"] > p0["level"]
    assert b5["knowledge_forger"]["progress"] == 2
    assert b5["knowledge_forger"]["unlocked"] is True
    for badge_id, badge in b5.items():
        assert badge["unlocked"] is True, f"Expected badge {badge_id} to be unlocked: {badge}"

    # All 5 attributes must be elevated (> 0) with rich real data
    for attr_key, attr in p5["attributes"].items():
        assert attr["score"] > 0, f"Expected positive attribute score for {attr_key}: {attr}"


# ---------------------------------------------------------------------------
# Round 1: Daily Quests State Flip (Unfinished Task, Due Card, Today 30-Min Check-in)
# ---------------------------------------------------------------------------


def test_rpg_daily_quests_flip_completion_from_real_data(
    b10_client: tuple[TestClient, list[str]],
) -> None:
    client, emails = b10_client
    email = register(client, emails, prefix="b10-quests")
    goal_dto = create_goal(client, title="每日任务联动校验目标")
    goal_public_id = goal_dto["goalId"]

    now_local = datetime.now(USER_TIMEZONE).replace(hour=11, minute=0, second=0, microsecond=0)
    now_utc = now_local.astimezone(UTC)
    today_local = now_local.date()

    with session_scope(client.app.state.session_factory) as session:
        user = _get_user_by_email(session, email)
        goal = _get_goal_by_public_id(session, goal_public_id)
        stage = Stage(goal_id=goal.id, title="执行阶段", order_index=1)
        session.add(stage)
        session.flush()

        task = Task(
            goal_id=goal.id,
            stage_id=stage.id,
            title="完成核心算法推导笔记",
            status="TODO",
            due_date=today_local + timedelta(days=1),
            priority="HIGH",
            planned_minutes=45,
            completion_criteria="产出完整公式与示例",
        )
        session.add(task)
        session.flush()

        due_card = ReviewCard(
            user_id=user.id,
            goal_id=goal.id,
            task_id=task.id,
            front="SM-2 算法的间隔更新规则是什么？",
            back="首次 1 天、第二次 6 天，之后按 EF 系数递推。",
            easiness_factor=2.5,
            interval_days=1,
            repetitions=1,
            due_date=today_local,
            last_reviewed_at=now_utc - timedelta(days=1),
        )
        session.add(due_card)
        session.commit()
        user_id = user.id
        goal_id = goal.id
        task_id = task.id
        task_public_id = task.public_id
        card_id = due_card.id

    before_resp = client.get("/api/v1/rpg/profile", headers=headers(client))
    assert before_resp.status_code == 200, before_resp.text
    before = before_resp.json()
    _assert_profile_contract(before)

    quests_before = {q["targetType"]: q for q in before["dailyQuests"]}
    assert "execution_log" in quests_before, before["dailyQuests"]
    assert quests_before["execution_log"]["completed"] is False
    assert "task" in quests_before, before["dailyQuests"]
    assert quests_before["task"]["completed"] is False
    assert quests_before["task"]["targetId"] == task_public_id
    assert "review_card" in quests_before, before["dailyQuests"]
    assert quests_before["review_card"]["completed"] is False

    # Log 35 minutes of real focus today -> today's 30-min check-in flips to completed=True!
    with session_scope(client.app.state.session_factory) as session:
        session.add(
            ExecutionLog(
                user_id=user_id,
                goal_id=goal_id,
                task_id=task_id,
                actual_minutes=35,
                content="今日专注推导完成并记录笔记",
                blocked_reason=None,
                recorded_at=now_utc,
            )
        )
        card = session.get(ReviewCard, card_id)
        assert card is not None
        card.repetitions = 2
        card.due_date = today_local + timedelta(days=6)
        card.last_reviewed_at = now_utc
        session.commit()

    after_resp = client.get("/api/v1/rpg/profile", headers=headers(client))
    assert after_resp.status_code == 200, after_resp.text
    after = after_resp.json()
    _assert_profile_contract(after)

    quests_after = {q["targetType"]: q for q in after["dailyQuests"]}
    assert "execution_log" in quests_after
    assert quests_after["execution_log"]["completed"] is True
    assert "review_card" in quests_after
    assert quests_after["review_card"]["completed"] is True


# ---------------------------------------------------------------------------
# Round 1: Life Progress Bounds & Leap-Year Service Unit Verification
# ---------------------------------------------------------------------------


def test_rpg_life_progress_leap_year_service_unit(
    b10_client: tuple[TestClient, list[str]],
) -> None:
    from app.services.life_rpg_engine import build_life_rpg_profile

    client, emails = b10_client
    email = register(client, emails, prefix="b10-leap")

    with session_scope(client.app.state.session_factory) as session:
        user = _get_user_by_email(session, email)

        # Leap year: 2028-02-29 12:00 Asia/Shanghai
        leap_now = datetime(2028, 2, 29, 12, 0, tzinfo=USER_TIMEZONE)
        leap_profile = _as_dict(build_life_rpg_profile(session, user=user, now=leap_now))
        _assert_profile_contract(leap_profile)
        lp_leap = leap_profile["lifeProgress"]
        assert lp_leap["currentDate"] == "2028-02-29"
        assert lp_leap["year"]["totalDays"] == 366
        assert lp_leap["year"]["remainingDays"] >= 0
        assert lp_leap["month"]["totalDays"] == 29
        assert lp_leap["month"]["remainingDays"] >= 0
        assert lp_leap["day"]["elapsedMinutes"] == 720
        assert lp_leap["day"]["remainingMinutes"] == 720
        assert float(lp_leap["day"]["progressPct"]) == pytest.approx(50.0, abs=0.2)

        # Non-leap year: 2027-02-28 06:00 Asia/Shanghai
        common_now = datetime(2027, 2, 28, 6, 0, tzinfo=USER_TIMEZONE)
        common_profile = _as_dict(build_life_rpg_profile(session, user=user, now=common_now))
        _assert_profile_contract(common_profile)
        lp_common = common_profile["lifeProgress"]
        assert lp_common["currentDate"] == "2027-02-28"
        assert lp_common["year"]["totalDays"] == 365
        assert lp_common["month"]["totalDays"] == 28
        assert lp_common["day"]["elapsedMinutes"] == 360
        assert lp_common["day"]["remainingMinutes"] == 1080
        assert float(lp_common["day"]["progressPct"]) == pytest.approx(25.0, abs=0.2)

        # End of leap year boundary: 2028-12-31 23:59 Asia/Shanghai
        eoy_now = datetime(2028, 12, 31, 23, 59, tzinfo=USER_TIMEZONE)
        eoy_profile = _as_dict(build_life_rpg_profile(session, user=user, now=eoy_now))
        _assert_profile_contract(eoy_profile)
        assert eoy_profile["lifeProgress"]["year"]["totalDays"] == 366
        assert eoy_profile["lifeProgress"]["year"]["remainingDays"] == 0
        assert eoy_profile["lifeProgress"]["day"]["remainingMinutes"] == 1


# ---------------------------------------------------------------------------
# Round 1: Weekly Chronicle Magazine (days=7, days=30, goalId Scoping)
# ---------------------------------------------------------------------------


def test_rpg_weekly_chronicle_7d_30d_and_goal_filter(
    b10_client: tuple[TestClient, list[str]],
) -> None:
    client, emails = b10_client
    email = register(client, emails, prefix="b10-chron")
    goal_1 = create_goal(client, title="目标一：后端引擎攻坚")["goalId"]
    goal_2 = create_goal(client, title="目标二：英语口语提升")["goalId"]

    now_local = datetime.now(USER_TIMEZONE).replace(hour=9, minute=30, second=0, microsecond=0)
    now_utc = now_local.astimezone(UTC)
    today_local = now_local.date()

    with session_scope(client.app.state.session_factory) as session:
        user = _get_user_by_email(session, email)
        g1 = _get_goal_by_public_id(session, goal_1)
        g2 = _get_goal_by_public_id(session, goal_2)

        s1 = Stage(goal_id=g1.id, title="核心模块", order_index=1)
        s2 = Stage(goal_id=g2.id, title="每日跟读", order_index=1)
        session.add_all([s1, s2])
        session.flush()

        t1 = Task(
            goal_id=g1.id,
            stage_id=s1.id,
            title="修复连接池泄漏并验证",
            status="COMPLETED",
            due_date=today_local + timedelta(days=2),
            priority="HIGH",
            planned_minutes=90,
            completion_criteria="长时间压测连接数稳定",
            completed_at=now_utc - timedelta(days=1),
        )
        t2 = Task(
            goal_id=g2.id,
            stage_id=s2.id,
            title="精听 2 篇技术播客",
            status="IN_PROGRESS",
            due_date=today_local + timedelta(days=5),
            priority="NORMAL",
            planned_minutes=60,
            completion_criteria="完成复述总结",
        )
        session.add_all([t1, t2])
        session.flush()

        # Goal 1: one log 2 days ago (inside 7d), one log 15 days ago (only inside 30d)
        # Goal 2: one log 1 day ago (inside 7d)
        session.add_all(
            [
                ExecutionLog(
                    user_id=user.id,
                    goal_id=g1.id,
                    task_id=t1.id,
                    actual_minutes=80,
                    content="定位到未释放会话并修复",
                    blocked_reason="测试库偶发连接耗尽报错",
                    recorded_at=now_utc - timedelta(days=2),
                ),
                ExecutionLog(
                    user_id=user.id,
                    goal_id=g1.id,
                    task_id=t1.id,
                    actual_minutes=70,
                    content="两周前的初始压力基线采样",
                    blocked_reason=None,
                    recorded_at=now_utc - timedelta(days=15),
                ),
                ExecutionLog(
                    user_id=user.id,
                    goal_id=g2.id,
                    task_id=t2.id,
                    actual_minutes=45,
                    content="精听系统设计播客并摘录术语",
                    blocked_reason=None,
                    recorded_at=now_utc - timedelta(days=1),
                ),
            ]
        )
        session.add(
            ReviewCard(
                user_id=user.id,
                goal_id=g1.id,
                task_id=t1.id,
                front="SQLAlchemy session_scope 如何防止连接泄漏？",
                back="在 finally 中显式关闭并回滚未提交事务。",
                easiness_factor=2.5,
                interval_days=6,
                repetitions=2,
                due_date=today_local + timedelta(days=5),
                last_reviewed_at=now_utc - timedelta(days=1),
            )
        )
        session.add(
            PersonalSkill(
                user_id=user.id,
                slug=f"pool-leak-audit-{uuid.uuid4().hex[:6]}",
                title="连接池泄漏快速排查法",
                trigger_condition="出现连接超时或连接数飙升时",
                strategy="开启 pool_pre_ping 并核对 context manager 生命周期",
                markdown_body="# 连接池审计\n检查所有 session 退出路径",
                enabled=True,
                confidence=0.92,
                source_log_count=2,
            )
        )
        session.commit()

    # 7-day chronicle (global): 80 + 45 = 125 focus minutes
    c7_resp = client.get("/api/v1/rpg/weekly-chronicle?days=7", headers=headers(client))
    assert c7_resp.status_code == 200, c7_resp.text
    c7 = c7_resp.json()
    _assert_chronicle_contract(c7, expected_days=7)
    assert c7["metrics"]["totalFocusMinutes"] == 125
    assert c7["metrics"]["logsCount"] == 2
    assert c7["metrics"]["recoveredBlockersCount"] >= 1
    assert c7["metrics"]["newSkillsCount"] >= 1
    assert c7["metrics"]["reviewedCardsCount"] >= 1
    assert len(c7["topWins"]) >= 1
    assert any("修复连接池泄漏" in item["taskTitle"] for item in c7["overcomeBlockers"])
    assert any("连接池泄漏快速排查法" in item["title"] for item in c7["acquiredSkills"])
    assert c7["issueNo"] in c7["shareMarkdown"] or c7["coverHeadline"] in c7["shareMarkdown"]

    # 30-day chronicle (global): includes the 15-day-old 70-minute log -> 195 focus minutes
    c30_resp = client.get("/api/v1/rpg/weekly-chronicle?days=30", headers=headers(client))
    assert c30_resp.status_code == 200, c30_resp.text
    c30 = c30_resp.json()
    _assert_chronicle_contract(c30, expected_days=30)
    assert c30["metrics"]["totalFocusMinutes"] == 195
    assert c30["metrics"]["logsCount"] == 3
    assert c30["metrics"]["totalFocusMinutes"] > c7["metrics"]["totalFocusMinutes"]

    # Goal-scoped chronicle & profile for Goal 1 exclude Goal 2's 45-minute log
    c30_g1_resp = client.get(
        f"/api/v1/rpg/weekly-chronicle?days=30&goalId={goal_1}",
        headers=headers(client),
    )
    assert c30_g1_resp.status_code == 200, c30_g1_resp.text
    c30_g1 = c30_g1_resp.json()
    _assert_chronicle_contract(c30_g1, expected_days=30)
    assert c30_g1["metrics"]["totalFocusMinutes"] == 150
    assert c30_g1["metrics"]["logsCount"] == 2

    p_global = client.get("/api/v1/rpg/profile", headers=headers(client)).json()
    p_g1_resp = client.get(f"/api/v1/rpg/profile?goalId={goal_1}", headers=headers(client))
    assert p_g1_resp.status_code == 200, p_g1_resp.text
    p_g1 = p_g1_resp.json()
    _assert_profile_contract(p_g1)
    assert p_g1["stats"]["goalsCount"] == 1
    assert p_g1["stats"]["totalFocusMinutes"] == 150
    assert p_g1["stats"]["totalFocusMinutes"] < p_global["stats"]["totalFocusMinutes"]


# ---------------------------------------------------------------------------
# Round 2: Illegal Parameters Rejected With 422
# ---------------------------------------------------------------------------


@pytest.mark.parametrize("bad_days", ["1", "6", "31", "99", "0", "-5", "abc"])
def test_rpg_invalid_query_params_rejected_422(
    b10_client: tuple[TestClient, list[str]],
    bad_days: str,
) -> None:
    client, emails = b10_client
    register(client, emails, prefix="b10-badparam")

    resp = client.get(
        f"/api/v1/rpg/weekly-chronicle?days={bad_days}",
        headers=headers(client),
    )
    assert resp.status_code == 422, resp.text
    assert error_code(resp) == "INVALID_REQUEST"
    _assert_strict_camel_case(resp.json())


# ---------------------------------------------------------------------------
# Round 2: Cross-User Strict Isolation & Foreign goalId 404
# ---------------------------------------------------------------------------


def test_rpg_cross_user_isolation_and_goal_404(
    b10_client: tuple[TestClient, list[str]],
) -> None:
    client_a, emails = b10_client
    email_a = register(client_a, emails, prefix="b10-user-a")
    goal_a = create_goal(client_a, title="用户 A 私有旗舰目标")["goalId"]

    now_utc = datetime.now(USER_TIMEZONE).astimezone(UTC)
    today_local = datetime.now(USER_TIMEZONE).date()

    with session_scope(client_a.app.state.session_factory) as session:
        user_a = _get_user_by_email(session, email_a)
        goal = _get_goal_by_public_id(session, goal_a)
        stage = Stage(goal_id=goal.id, title="A 私有阶段", order_index=1)
        session.add(stage)
        session.flush()
        task = Task(
            goal_id=goal.id,
            stage_id=stage.id,
            title="A 私有任务",
            status="COMPLETED",
            due_date=today_local + timedelta(days=3),
            priority="HIGH",
            planned_minutes=60,
            completion_criteria="done",
            completed_at=now_utc,
        )
        session.add(task)
        session.flush()
        session.add(
            ExecutionLog(
                user_id=user_a.id,
                goal_id=goal.id,
                task_id=task.id,
                actual_minutes=60,
                content="A 私有专注记录",
                blocked_reason="私有阻塞已解决",
                recorded_at=now_utc,
            )
        )
        session.add(
            PersonalSkill(
                user_id=user_a.id,
                slug=f"private-a-{uuid.uuid4().hex[:6]}",
                title="A 私有方法卡",
                trigger_condition="私有场景",
                strategy="私有策略",
                markdown_body="# Private",
                enabled=True,
                confidence=0.9,
                source_log_count=1,
            )
        )
        session.commit()

    # User B in a separate TestClient sharing the same app/DB
    with TestClient(client_a.app) as client_b:
        register(client_b, emails, prefix="b10-user-b")

        b_prof = client_b.get("/api/v1/rpg/profile", headers=headers(client_b))
        assert b_prof.status_code == 200, b_prof.text
        b_profile = b_prof.json()
        b_badges = _assert_profile_contract(b_profile)
        assert b_profile["xp"] == 0
        assert b_profile["level"] == 1
        assert all(v == 0 for v in b_profile["stats"].values())
        assert all(not b["unlocked"] for b in b_badges.values())

        b_chron = client_b.get("/api/v1/rpg/weekly-chronicle", headers=headers(client_b))
        assert b_chron.status_code == 200, b_chron.text
        b_chronicle = b_chron.json()
        _assert_chronicle_contract(b_chronicle, expected_days=7)
        assert b_chronicle["metrics"]["totalFocusMinutes"] == 0
        assert b_chronicle["overcomeBlockers"] == []
        assert b_chronicle["acquiredSkills"] == []

        # Passing User A's goalId -> 404 RESOURCE_NOT_FOUND
        cross_prof = client_b.get(
            f"/api/v1/rpg/profile?goalId={goal_a}",
            headers=headers(client_b),
        )
        assert cross_prof.status_code == 404, cross_prof.text
        assert error_code(cross_prof) == "RESOURCE_NOT_FOUND"
        _assert_strict_camel_case(cross_prof.json())

        cross_chron = client_b.get(
            f"/api/v1/rpg/weekly-chronicle?goalId={goal_a}",
            headers=headers(client_b),
        )
        assert cross_chron.status_code == 404, cross_chron.text
        assert error_code(cross_chron) == "RESOURCE_NOT_FOUND"
        _assert_strict_camel_case(cross_chron.json())

        # Non-existent goalId -> 404 RESOURCE_NOT_FOUND
        missing_prof = client_b.get(
            "/api/v1/rpg/profile?goalId=nonexistent-goal-id-404",
            headers=headers(client_b),
        )
        assert missing_prof.status_code == 404, missing_prof.text
        assert error_code(missing_prof) == "RESOURCE_NOT_FOUND"


# ---------------------------------------------------------------------------
# Round 2: 120 Execution Logs Performance Benchmark (< 50 ms each)
# ---------------------------------------------------------------------------


def test_rpg_performance_benchmark_120_execution_logs_under_50ms(
    b10_client: tuple[TestClient, list[str]],
) -> None:
    from app.services.life_rpg_engine import build_life_rpg_profile, build_weekly_chronicle

    client, emails = b10_client
    email = register(client, emails, prefix="b10-perf")
    goal_1 = create_goal(client, title="性能基准目标 A")["goalId"]
    goal_2 = create_goal(client, title="性能基准目标 B")["goalId"]

    now_local = datetime.now(USER_TIMEZONE).replace(hour=14, minute=0, second=0, microsecond=0)
    now_utc = now_local.astimezone(UTC)
    today_local = now_local.date()

    with session_scope(client.app.state.session_factory) as session:
        user = _get_user_by_email(session, email)
        g1 = _get_goal_by_public_id(session, goal_1)
        g2 = _get_goal_by_public_id(session, goal_2)

        tasks_list: list[Task] = []
        for goal_obj in (g1, g2):
            for s_idx in range(1, 3):
                stage = Stage(goal_id=goal_obj.id, title=f"阶段 {s_idx}", order_index=s_idx)
                session.add(stage)
                session.flush()
                for t_idx in range(3):
                    is_done = t_idx < 2
                    task = Task(
                        goal_id=goal_obj.id,
                        stage_id=stage.id,
                        title=f"压测任务 {goal_obj.id}-{s_idx}-{t_idx}",
                        status="COMPLETED" if is_done else "IN_PROGRESS",
                        due_date=today_local + timedelta(days=t_idx + 1),
                        priority="NORMAL",
                        planned_minutes=60,
                        completion_criteria="基准达标",
                        completed_at=(now_utc - timedelta(days=t_idx)) if is_done else None,
                    )
                    session.add(task)
                    tasks_list.append(task)
        session.flush()

        # Seed 120 execution logs across 25 days (well inside 30-day chronicle window)
        logs_to_insert: list[ExecutionLog] = []
        for i in range(120):
            task = tasks_list[i % len(tasks_list)]
            logs_to_insert.append(
                ExecutionLog(
                    user_id=user.id,
                    goal_id=task.goal_id,
                    task_id=task.id,
                    actual_minutes=20 + (i % 45),
                    content=f"批量执行日志 #{i + 1}：稳步推进并记录耗时",
                    blocked_reason="环境波动已排查" if (i % 15 == 0) else None,
                    recorded_at=now_utc - timedelta(days=i % 25, minutes=(i * 7) % 180),
                )
            )
        session.add_all(logs_to_insert)

        for c_idx in range(10):
            session.add(
                ReviewCard(
                    user_id=user.id,
                    goal_id=g1.id,
                    task_id=tasks_list[0].id,
                    front=f"压测知识点 #{c_idx}",
                    back=f"答案解析 #{c_idx}",
                    easiness_factor=2.5,
                    interval_days=6,
                    repetitions=2,
                    due_date=today_local + timedelta(days=c_idx % 5),
                    last_reviewed_at=now_utc - timedelta(days=c_idx % 7),
                )
            )

        for k_idx in range(4):
            session.add(
                PersonalSkill(
                    user_id=user.id,
                    slug=f"perf-skill-{k_idx}-{uuid.uuid4().hex[:6]}",
                    title=f"方法卡 #{k_idx + 1}",
                    trigger_condition="高频执行场景",
                    strategy="保持小步快跑与定量复盘",
                    markdown_body="# 方法卡",
                    enabled=True,
                    confidence=0.85,
                    source_log_count=10,
                )
            )
        session.commit()

    # Warm session + direct service timing & SQL query count benchmark (<= 6 queries, < 50 ms each)
    with session_scope(client.app.state.session_factory) as session:
        session.execute(text("SELECT 1")).scalar_one()
        user = _get_user_by_email(session, email)

        engine = client.app.state.engine
        sql_counter = [0]

        def _count_sql(*_args: Any) -> None:
            sql_counter[0] += 1

        event.listen(engine, "before_cursor_execute", _count_sql)
        try:
            sql_counter[0] = 0
            t0 = time.perf_counter()
            profile_result = build_life_rpg_profile(session, user=user, now=now_utc)
            profile_ms = (time.perf_counter() - t0) * 1000.0
            profile_queries = sql_counter[0]

            sql_counter[0] = 0
            t1 = time.perf_counter()
            chronicle_result = build_weekly_chronicle(session, user=user, days=30, now=now_utc)
            chronicle_ms = (time.perf_counter() - t1) * 1000.0
            chronicle_queries = sql_counter[0]
        finally:
            event.remove(engine, "before_cursor_execute", _count_sql)

    profile_dict = _as_dict(profile_result)
    chronicle_dict = _as_dict(chronicle_result)
    _assert_profile_contract(profile_dict)
    _assert_chronicle_contract(chronicle_dict, expected_days=30)

    assert profile_dict["stats"]["goalsCount"] == 2
    assert profile_dict["stats"]["stagesCount"] == 4
    assert profile_dict["stats"]["tasksTotal"] == 12
    assert profile_dict["stats"]["executionLogsCount"] == 120
    assert chronicle_dict["metrics"]["logsCount"] == 120
    assert profile_queries <= 6, f"build_life_rpg_profile executed {profile_queries} queries (budget <= 6)"
    assert chronicle_queries <= 6, f"build_weekly_chronicle executed {chronicle_queries} queries (budget <= 6)"
    assert profile_ms < 50.0, f"build_life_rpg_profile took {profile_ms:.2f}ms (budget < 50ms)"
    assert chronicle_ms < 50.0, f"build_weekly_chronicle took {chronicle_ms:.2f}ms (budget < 50ms)"


def test_rpg_xp_curve_monotonicity_and_level_99_cap() -> None:
    from app.services.life_rpg_engine import level_from_xp, title_for_level, xp_for_level

    assert xp_for_level(1) == 0
    assert xp_for_level(2) == 150
    assert xp_for_level(3) == 330

    prev_xp = -1
    for lvl in range(1, 100):
        req = xp_for_level(lvl)
        assert req > prev_xp
        prev_xp = req
        got_lvl, next_xp, pct = level_from_xp(req)
        assert got_lvl == lvl
        assert next_xp >= 150
        assert 0.0 <= pct <= 100.0
        assert title_for_level(lvl)

    # Extreme XP safely caps at Lv 99 without overflow or error
    cap_lvl, cap_next, cap_pct = level_from_xp(10_000_000)
    assert cap_lvl == 99
    assert cap_next >= 10_000_000
    assert cap_pct == 100.0

    # Negative XP clamps safely to Lv 1, 0%
    neg_lvl, neg_next, neg_pct = level_from_xp(-500)
    assert neg_lvl == 1
    assert neg_next == 150
    assert neg_pct == 0.0

