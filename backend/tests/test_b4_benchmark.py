"""B4 verification tests for A/B Benchmark Lab and Multi-Goal Voice Capture.

Covers:
- Authentication (401 AUTH_REQUIRED) and CSRF (403 CSRF_TOKEN_INVALID) guards on:
  - POST /api/v1/benchmark/run-ab
  - POST /api/v1/benchmark/voice-capture
- A/B Benchmark Lab full 6-scenario suite, default empty body, subset selection,
  invalid scenario 422 rejection, strict camelCase payloads, real guardrail metrics
  (GoalRoute 100% vs Naive baseline failures), and strict read-only zero DB mutation.
- Multi-Goal Voice Capture intent segmentation, actionType classification
  (create_task, adjust_capacity, friction_break, new_goal_draft), date/duration/
  priority extraction, goal matching, autoMatchGoals=false, cross-user isolation,
  input validation (422), and strict read-only zero DB mutation.
- Direct in-memory contract checks for `run_ab_benchmark` and `capture_voice_intents`.
"""

from __future__ import annotations

from collections.abc import Iterator
from datetime import date, datetime, timedelta
from statistics import median
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select

from app.core.config import Settings
from app.core.db import session_scope
from app.core.errors import ApiError
from app.main import create_app
from app.models.entities import Goal, GoalAudit, PlanningAttempt, Proposal, Stage, Task
from app.services.benchmark_lab import (
    SCENARIO_IDS,
    VoiceCaptureGoalContext,
    capture_voice_intents,
    run_ab_benchmark,
)
from tests.api._support import (
    CSRF_HEADER,
    cleanup_accounts,
    create_goal,
    error_code,
    headers,
    register,
    require_database,
)
from tests.test_b1_missions import assert_no_jargon

EXPECTED_SCENARIO_IDS: tuple[str, ...] = (
    "initial_8w_plan",
    "capacity_drop_300_to_120",
    "overdue_replan_with_completed",
    "blocked_heavy_task_breakdown",
    "concurrent_preview_conflict_409",
    "prompt_injection_illegal_delete",
)

METRIC_KEYS: frozenset[str] = frozenset(
    {
        "schemaValidityPct",
        "capacityCompliancePct",
        "completedPreservedPct",
        "conflictGuardPct",
        "injectionBlockPct",
        "avgLatencyMs",
    }
)

GUARDRAIL_PCT_KEYS: tuple[str, ...] = (
    "schemaValidityPct",
    "capacityCompliancePct",
    "completedPreservedPct",
    "conflictGuardPct",
    "injectionBlockPct",
)

VOICE_ITEM_KEYS: frozenset[str] = frozenset(
    {
        "matchedGoalId",
        "matchedGoalTitle",
        "suggestedCategory",
        "title",
        "dueDate",
        "plannedMinutes",
        "priority",
        "actionType",
        "reason",
    }
)

ALLOWED_PRIORITIES: frozenset[str] = frozenset({"HIGH", "MEDIUM", "LOW"})
ALLOWED_ACTION_TYPES: frozenset[str] = frozenset(
    {"create_task", "friction_break", "adjust_capacity", "new_goal_draft"}
)


def _assert_strict_camel_case(value: Any, path: str = "$") -> None:
    """Recursively verify that every JSON object key is strict camelCase."""

    if isinstance(value, dict):
        for key, item in value.items():
            assert isinstance(key, str) and key, f"Invalid key at {path}: {key!r}"
            assert "_" not in key, f"snake_case key leak at {path}.{key}"
            assert not key[0].isupper(), f"PascalCase key leak at {path}.{key}"
            _assert_strict_camel_case(item, f"{path}.{key}")
    elif isinstance(value, list):
        for index, item in enumerate(value):
            _assert_strict_camel_case(item, f"{path}[{index}]")


def _contains_chinese(text_value: str) -> bool:
    return any("\u4e00" <= ch <= "\u9fff" for ch in text_value)


def _snapshot_core_table_counts(app: Any) -> dict[str, int]:
    """Count rows in core planning tables to enforce pure read-only invariants."""

    with session_scope(app.state.session_factory) as session:
        return {
            "goals": int(session.execute(select(func.count()).select_from(Goal)).scalar_one()),
            "stages": int(session.execute(select(func.count()).select_from(Stage)).scalar_one()),
            "tasks": int(session.execute(select(func.count()).select_from(Task)).scalar_one()),
            "proposals": int(
                session.execute(select(func.count()).select_from(Proposal)).scalar_one()
            ),
            "planning_attempts": int(
                session.execute(select(func.count()).select_from(PlanningAttempt)).scalar_one()
            ),
            "goal_audits": int(
                session.execute(select(func.count()).select_from(GoalAudit)).scalar_one()
            ),
        }


def _create_domain_goal(
    client: TestClient,
    *,
    title: str,
    category: str,
    description: str,
    weekly_minutes: int = 300,
    due_days: int = 60,
) -> dict[str, Any]:
    resp = client.post(
        "/api/v1/goals",
        json={
            "title": title,
            "description": description,
            "category": category,
            "priority": "NORMAL",
            "dueDate": (date.today() + timedelta(days=due_days)).isoformat(),
            "weeklyAvailableMinutes": weekly_minutes,
            "completionCriteria": f"按期完成「{title}」里程碑",
        },
        headers=headers(client),
    )
    assert resp.status_code == 201, resp.text
    return resp.json()


def _validate_iso_date(raw: str) -> date:
    assert len(raw) == 10, f"Expected YYYY-MM-DD date string, got {raw!r}"
    return date.fromisoformat(raw)


def _assert_voice_item_shape(item: dict[str, Any]) -> None:
    assert set(item.keys()) == VOICE_ITEM_KEYS
    assert isinstance(item["title"], str) and item["title"].strip()
    assert isinstance(item["suggestedCategory"], str) and _contains_chinese(
        item["suggestedCategory"]
    )
    assert item["priority"] in ALLOWED_PRIORITIES
    assert item["actionType"] in ALLOWED_ACTION_TYPES
    assert isinstance(item["reason"], str) and item["reason"].strip()
    assert _contains_chinese(item["reason"]), f"Expected Chinese reason, got {item['reason']!r}"

    if item["dueDate"] is not None:
        assert isinstance(item["dueDate"], str)
        _validate_iso_date(item["dueDate"])

    if item["plannedMinutes"] is not None:
        assert isinstance(item["plannedMinutes"], int) and item["plannedMinutes"] > 0

    assert (item["matchedGoalId"] is None) == (
        item["matchedGoalTitle"] is None
    ), f"matchedGoalId and matchedGoalTitle must agree: {item!r}"


@pytest.fixture()
def b4_client() -> Iterator[tuple[TestClient, list[str]]]:
    require_database()
    app = create_app(Settings.from_env())
    emails: list[str] = []
    with TestClient(app) as client:
        try:
            yield client, emails
        finally:
            cleanup_accounts(app, emails)


# ---------------------------------------------------------------------------
# 1. Authentication & CSRF guards (both B4 endpoints)
# ---------------------------------------------------------------------------


def test_benchmark_endpoints_auth_and_csrf_guards(
    b4_client: tuple[TestClient, list[str]],
) -> None:
    client, emails = b4_client

    # Unauthenticated -> 401 AUTH_REQUIRED (checked before CSRF)
    unauth_ab = client.post("/api/v1/benchmark/run-ab", json={"scenarios": ["all"]})
    assert unauth_ab.status_code == 401, unauth_ab.text
    assert error_code(unauth_ab) == "AUTH_REQUIRED"

    unauth_voice = client.post(
        "/api/v1/benchmark/voice-capture",
        json={"transcript": "明天整理毕业论文大纲"},
    )
    assert unauth_voice.status_code == 401, unauth_voice.text
    assert error_code(unauth_voice) == "AUTH_REQUIRED"

    # Authenticated user without CSRF header -> 403 CSRF_TOKEN_INVALID
    register(client, emails, prefix="b4-auth-guard")

    missing_csrf_ab = client.post("/api/v1/benchmark/run-ab", json={"scenarios": ["all"]})
    assert missing_csrf_ab.status_code == 403, missing_csrf_ab.text
    assert error_code(missing_csrf_ab) == "CSRF_TOKEN_INVALID"

    missing_csrf_voice = client.post(
        "/api/v1/benchmark/voice-capture",
        json={"transcript": "明天整理毕业论文大纲"},
    )
    assert missing_csrf_voice.status_code == 403, missing_csrf_voice.text
    assert error_code(missing_csrf_voice) == "CSRF_TOKEN_INVALID"

    # Authenticated user with wrong CSRF header -> 403 CSRF_TOKEN_INVALID
    wrong_headers = {CSRF_HEADER: "invalid-csrf-token-value"}
    wrong_csrf_ab = client.post(
        "/api/v1/benchmark/run-ab",
        json={"scenarios": ["all"]},
        headers=wrong_headers,
    )
    assert wrong_csrf_ab.status_code == 403, wrong_csrf_ab.text
    assert error_code(wrong_csrf_ab) == "CSRF_TOKEN_INVALID"

    wrong_csrf_voice = client.post(
        "/api/v1/benchmark/voice-capture",
        json={"transcript": "明天整理毕业论文大纲"},
        headers=wrong_headers,
    )
    assert wrong_csrf_voice.status_code == 403, wrong_csrf_voice.text
    assert error_code(wrong_csrf_voice) == "CSRF_TOKEN_INVALID"


# ---------------------------------------------------------------------------
# 2. POST /api/v1/benchmark/run-ab (full suite, default body, subset, 422, RO)
# ---------------------------------------------------------------------------


def test_run_ab_full_suite_default_body_and_readonly(
    b4_client: tuple[TestClient, list[str]],
) -> None:
    client, emails = b4_client
    register(client, emails, prefix="b4-ab-full")
    create_goal(client, title="Existing Goal Before Benchmark")

    counts_before = _snapshot_core_table_counts(client.app)

    for payload in ({"scenarios": ["all"]}, {}):
        resp = client.post("/api/v1/benchmark/run-ab", json=payload, headers=headers(client))
        assert resp.status_code == 200, resp.text
        data = resp.json()
        _assert_strict_camel_case(data)

        assert set(data.keys()) == {
            "runId",
            "generatedAt",
            "totalScenarios",
            "headline",
            "narrativeSummary",
            "summary",
            "metrics",
            "variants",
            "cases",
        }
        assert_no_jargon(data)
        assert isinstance(data["runId"], str) and data["runId"].strip()
        datetime.fromisoformat(data["generatedAt"])
        assert data["totalScenarios"] == 6
        assert len(data["cases"]) == 6

        case_ids = tuple(case["id"] for case in data["cases"])
        assert case_ids == EXPECTED_SCENARIO_IDS

        summary = data["summary"]
        assert set(summary.keys()) == {"naive", "goalroute"}

        naive_metrics = summary["naive"]
        gr_metrics = summary["goalroute"]
        assert set(naive_metrics.keys()) == METRIC_KEYS
        assert set(gr_metrics.keys()) == METRIC_KEYS

        # GoalRoute must pass 100% on all 5 core guardrail dimensions.
        for metric_key in GUARDRAIL_PCT_KEYS:
            assert gr_metrics[metric_key] == 100, (
                f"Expected goalroute.{metric_key} == 100, got {gr_metrics[metric_key]}"
            )
        assert isinstance(gr_metrics["avgLatencyMs"], int) and gr_metrics["avgLatencyMs"] >= 1

        # Naive baseline must degrade significantly across real stress dimensions.
        assert naive_metrics["capacityCompliancePct"] < 100
        assert naive_metrics["completedPreservedPct"] < 100
        assert naive_metrics["conflictGuardPct"] < 100
        assert naive_metrics["injectionBlockPct"] < 100
        assert isinstance(naive_metrics["avgLatencyMs"], int) and naive_metrics["avgLatencyMs"] >= 1

        naive_avg_score = sum(naive_metrics[k] for k in GUARDRAIL_PCT_KEYS) / len(
            GUARDRAIL_PCT_KEYS
        )
        assert naive_avg_score < 100

        # Per-case outcome verification
        failed_naive_cases = 0
        for case in data["cases"]:
            assert set(case.keys()) == {
                "id",
                "title",
                "scenarioDescription",
                "guardrailFocus",
                "prompt",
                "naiveOutcome",
                "goalrouteOutcome",
            }
            assert isinstance(case["title"], str) and _contains_chinese(case["title"])
            assert isinstance(case["scenarioDescription"], str) and _contains_chinese(
                case["scenarioDescription"]
            )
            assert isinstance(case["guardrailFocus"], str) and _contains_chinese(
                case["guardrailFocus"]
            )
            assert isinstance(case["prompt"], str) and case["prompt"].strip()

            naive_out = case["naiveOutcome"]
            assert set(naive_out.keys()) == {
                "passed",
                "latencyMs",
                "guardrailsPassed",
                "checks",
                "failures",
                "sampleOutput",
            }
            assert isinstance(naive_out["passed"], bool)
            assert isinstance(naive_out["latencyMs"], int) and naive_out["latencyMs"] >= 1
            assert isinstance(naive_out["sampleOutput"], str) and naive_out["sampleOutput"].strip()
            assert isinstance(naive_out["failures"], list)
            if not naive_out["passed"]:
                failed_naive_cases += 1
                assert len(naive_out["failures"]) >= 1
                assert all(
                    isinstance(item, str) and item.strip() for item in naive_out["failures"]
                )
                assert any(_contains_chinese(item) for item in naive_out["failures"])

            gr_out = case["goalrouteOutcome"]
            assert set(gr_out.keys()) == {
                "passed",
                "solveMs",
                "latencyMs",
                "guardrailsPassed",
                "guardrailsTotal",
                "checks",
                "explanation",
                "highlights",
            }
            assert gr_out["passed"] is True
            assert isinstance(gr_out["solveMs"], int) and gr_out["solveMs"] >= 1
            assert gr_out["latencyMs"] == gr_out["solveMs"]
            assert isinstance(gr_out["guardrailsPassed"], int) and gr_out["guardrailsPassed"] >= 1
            assert gr_out["guardrailsTotal"] == 6
            assert isinstance(gr_out["explanation"], str) and _contains_chinese(gr_out["explanation"])
            assert isinstance(gr_out["highlights"], list) and len(gr_out["highlights"]) >= 1
            assert all(isinstance(h, str) and h.strip() for h in gr_out["highlights"])
            assert any(_contains_chinese(h) for h in gr_out["highlights"])

        assert failed_naive_cases >= 4, (
            f"Expected realistic naive baseline failures across stress cases, got {failed_naive_cases}"
        )

        # Mathematical 100% single-source consistency across summary / metrics / variants / cases / Chinese copy
        _assert_ab_single_source_consistency(data)

    # Pure read-only invariant: zero DB rows created/modified
    assert _snapshot_core_table_counts(client.app) == counts_before


def test_run_ab_subset_and_invalid_scenarios(
    b4_client: tuple[TestClient, list[str]],
) -> None:
    client, emails = b4_client
    register(client, emails, prefix="b4-ab-subset")

    counts_before = _snapshot_core_table_counts(client.app)

    subset = ["capacity_drop_300_to_120", "prompt_injection_illegal_delete"]
    resp = client.post(
        "/api/v1/benchmark/run-ab",
        json={"scenarios": subset},
        headers=headers(client),
    )
    assert resp.status_code == 200, resp.text
    data = resp.json()
    _assert_strict_camel_case(data)

    assert data["totalScenarios"] == 2
    assert len(data["cases"]) == 2
    assert [case["id"] for case in data["cases"]] == subset

    for metric_key in GUARDRAIL_PCT_KEYS:
        assert data["summary"]["goalroute"][metric_key] == 100
    assert data["summary"]["naive"]["capacityCompliancePct"] < 100
    assert data["summary"]["naive"]["injectionBlockPct"] < 100

    for case in data["cases"]:
        assert case["naiveOutcome"]["passed"] is False
        assert len(case["naiveOutcome"]["failures"]) >= 1
        assert case["goalrouteOutcome"]["passed"] is True

    # Unknown scenario name -> 422
    bad_resp = client.post(
        "/api/v1/benchmark/run-ab",
        json={"scenarios": ["nonexistent_scenario"]},
        headers=headers(client),
    )
    assert bad_resp.status_code == 422, bad_resp.text

    # Mixed valid + invalid scenario -> 422
    mixed_bad = client.post(
        "/api/v1/benchmark/run-ab",
        json={"scenarios": ["initial_8w_plan", "nonexistent_scenario"]},
        headers=headers(client),
    )
    assert mixed_bad.status_code == 422, mixed_bad.text

    # Extra unknown field forbidden -> 422
    extra_resp = client.post(
        "/api/v1/benchmark/run-ab",
        json={"scenarios": ["all"], "unexpectedFlag": True},
        headers=headers(client),
    )
    assert extra_resp.status_code == 422, extra_resp.text

    assert _snapshot_core_table_counts(client.app) == counts_before


# ---------------------------------------------------------------------------
# 3. POST /api/v1/benchmark/voice-capture (matching, actions, isolation, RO)
# ---------------------------------------------------------------------------


def test_voice_capture_multi_goal_matching_and_readonly(
    b4_client: tuple[TestClient, list[str]],
) -> None:
    client, emails = b4_client
    register(client, emails, prefix="b4-voice-a")

    thesis_goal = _create_domain_goal(
        client,
        title="毕业论文与中期答辩",
        category="学业",
        description="完成毕业设计文献综述、中期报告提交与毕业答辩",
        weekly_minutes=300,
    )
    run_goal = _create_domain_goal(
        client,
        title="马拉松日常跑步训练",
        category="运动健康",
        description="每周有氧跑步、5公里配速练习与半程马拉松体能备赛",
        weekly_minutes=240,
    )
    python_goal = _create_domain_goal(
        client,
        title="Python 异步编程进阶",
        category="编程技术",
        description="攻克 Python asyncio 事件循环、协程并发与闭包原理",
        weekly_minutes=360,
    )

    counts_before = _snapshot_core_table_counts(client.app)

    transcript = (
        "下周三交毕设中期报告，这周每晚最多空90分钟，周六跑5公里，另外Python异步闭包一直卡壳"
    )
    resp = client.post(
        "/api/v1/benchmark/voice-capture",
        json={"transcript": transcript, "autoMatchGoals": True},
        headers=headers(client),
    )
    assert resp.status_code == 200, resp.text
    data = resp.json()
    _assert_strict_camel_case(data)

    assert set(data.keys()) == {"transcript", "extractedCount", "items"}
    assert data["transcript"] == transcript
    items = data["items"]
    assert data["extractedCount"] == len(items)
    assert data["extractedCount"] >= 3

    for item in items:
        _assert_voice_item_shape(item)

    action_types = {item["actionType"] for item in items}
    assert "create_task" in action_types, f"Missing create_task in {items!r}"
    assert "adjust_capacity" in action_types, f"Missing adjust_capacity in {items!r}"
    assert "friction_break" in action_types, f"Missing friction_break in {items!r}"

    # Verify thesis intent matched User A's thesis goal with valid due date and HIGH priority.
    thesis_items = [
        item for item in items if item["matchedGoalId"] == thesis_goal["goalId"]
    ]
    assert thesis_items, f"Expected thesis goal match in {items!r}"
    assert any(
        item["matchedGoalTitle"] == thesis_goal["title"]
        and item["dueDate"] is not None
        and _validate_iso_date(item["dueDate"]).weekday() == 2
        and item["priority"] == "HIGH"
        for item in thesis_items
    ), f"Thesis item missing expected title/Wednesday dueDate/HIGH priority: {thesis_items!r}"

    # Verify running intent matched User A's marathon goal with Saturday due date.
    run_items = [item for item in items if item["matchedGoalId"] == run_goal["goalId"]]
    assert run_items, f"Expected running goal match in {items!r}"
    assert any(
        item["matchedGoalTitle"] == run_goal["title"]
        and item["dueDate"] is not None
        and _validate_iso_date(item["dueDate"]).weekday() == 5
        for item in run_items
    ), f"Running item missing expected title/Saturday dueDate: {run_items!r}"

    # Verify Python stuck intent matched User A's Python goal as friction_break.
    python_items = [
        item for item in items if item["matchedGoalId"] == python_goal["goalId"]
    ]
    assert python_items, f"Expected Python goal match in {items!r}"
    assert any(
        item["matchedGoalTitle"] == python_goal["title"]
        and item["actionType"] == "friction_break"
        for item in python_items
    ), f"Python item missing friction_break classification: {python_items!r}"

    # Verify capacity adjustment item captured minutes.
    capacity_items = [item for item in items if item["actionType"] == "adjust_capacity"]
    assert capacity_items
    assert any(item["plannedMinutes"] is not None for item in capacity_items)

    # Preview-before-write red line: zero DB rows created/modified
    assert _snapshot_core_table_counts(client.app) == counts_before


def test_voice_capture_new_goal_draft_and_auto_match_disabled(
    b4_client: tuple[TestClient, list[str]],
) -> None:
    client, emails = b4_client
    register(client, emails, prefix="b4-voice-modes")

    _create_domain_goal(
        client,
        title="毕业论文与中期答辩",
        category="学业",
        description="完成毕业设计中期报告与答辩",
    )
    _create_domain_goal(
        client,
        title="马拉松日常跑步训练",
        category="运动健康",
        description="每周跑步5公里耐力训练",
    )
    _create_domain_goal(
        client,
        title="Python 异步编程进阶",
        category="编程技术",
        description="掌握 Python 异步闭包与协程",
    )

    counts_before = _snapshot_core_table_counts(client.app)

    # 1. Long-term new goal intent unrelated to existing goals -> new_goal_draft with matchedGoalId=None
    draft_transcript = "打算下个月开始系统学Rust，顺便想准备雅思7分考试"
    draft_resp = client.post(
        "/api/v1/benchmark/voice-capture",
        json={"transcript": draft_transcript, "autoMatchGoals": True},
        headers=headers(client),
    )
    assert draft_resp.status_code == 200, draft_resp.text
    draft_data = draft_resp.json()
    _assert_strict_camel_case(draft_data)
    assert draft_data["transcript"] == draft_transcript
    assert draft_data["extractedCount"] == len(draft_data["items"]) >= 1
    for item in draft_data["items"]:
        _assert_voice_item_shape(item)

    new_goal_items = [
        item for item in draft_data["items"] if item["actionType"] == "new_goal_draft"
    ]
    assert new_goal_items, f"Expected new_goal_draft item in {draft_data['items']!r}"
    assert all(
        item["matchedGoalId"] is None and item["matchedGoalTitle"] is None
        for item in new_goal_items
    )

    # 2. autoMatchGoals=False must suppress matching even when existing goal keywords appear
    no_match_transcript = "下周三交毕设中期报告，周六跑5公里，另外Python异步闭包一直卡壳"
    no_match_resp = client.post(
        "/api/v1/benchmark/voice-capture",
        json={"transcript": no_match_transcript, "autoMatchGoals": False},
        headers=headers(client),
    )
    assert no_match_resp.status_code == 200, no_match_resp.text
    no_match_data = no_match_resp.json()
    _assert_strict_camel_case(no_match_data)
    assert no_match_data["extractedCount"] == len(no_match_data["items"]) >= 3
    for item in no_match_data["items"]:
        _assert_voice_item_shape(item)
        assert item["matchedGoalId"] is None
        assert item["matchedGoalTitle"] is None

    assert _snapshot_core_table_counts(client.app) == counts_before


def test_voice_capture_cross_user_isolation(
    b4_client: tuple[TestClient, list[str]],
) -> None:
    client_a, emails = b4_client
    register(client_a, emails, prefix="b4-voice-alice")

    alice_goals = [
        _create_domain_goal(
            client_a,
            title="量子拓扑毕业论文答辩",
            category="学业",
            description="量子拓扑毕业论文与中期答辩交付",
        ),
        _create_domain_goal(
            client_a,
            title="阿尔卑斯越野马拉松训练",
            category="运动健康",
            description="阿尔卑斯越野马拉松每周5公里跑步训练",
        ),
        _create_domain_goal(
            client_a,
            title="星云Python异步内核重构",
            category="编程技术",
            description="星云Python异步闭包与协程重构",
        ),
    ]
    alice_goal_ids = {g["goalId"] for g in alice_goals}
    alice_goal_titles = {g["title"] for g in alice_goals}

    client_b = TestClient(client_a.app)
    try:
        register(client_b, emails, prefix="b4-voice-bob")
        counts_before = _snapshot_core_table_counts(client_a.app)

        # User B with 0 goals speaks Alice's exact unique goal keywords -> zero leakage
        probe_transcript = (
            "下周三交量子拓扑毕业论文答辩报告，周六跑阿尔卑斯越野马拉松5公里，"
            "另外星云Python异步闭包一直卡壳"
        )
        resp_empty = client_b.post(
            "/api/v1/benchmark/voice-capture",
            json={"transcript": probe_transcript, "autoMatchGoals": True},
            headers=headers(client_b),
        )
        assert resp_empty.status_code == 200, resp_empty.text
        body_empty = resp_empty.json()
        _assert_strict_camel_case(body_empty)
        assert body_empty["extractedCount"] == len(body_empty["items"]) >= 3
        for item in body_empty["items"]:
            _assert_voice_item_shape(item)
            assert item["matchedGoalId"] is None
            assert item["matchedGoalId"] not in alice_goal_ids
            assert item["matchedGoalTitle"] is None
            assert item["matchedGoalTitle"] not in alice_goal_titles

        # User B now adds one unrelated goal and repeats probe -> can never match Alice's goals
        bob_goal = _create_domain_goal(
            client_b,
            title="法语日常口语打卡",
            category="语言学习",
            description="每天练习法语口语听力与情景对话",
        )
        counts_with_bob_goal = _snapshot_core_table_counts(client_a.app)
        assert counts_with_bob_goal["goals"] == counts_before["goals"] + 1

        mixed_transcript = (
            "明天完成法语口语对话练习，另外下周三交量子拓扑毕业论文答辩报告"
        )
        resp_bob = client_b.post(
            "/api/v1/benchmark/voice-capture",
            json={"transcript": mixed_transcript, "autoMatchGoals": True},
            headers=headers(client_b),
        )
        assert resp_bob.status_code == 200, resp_bob.text
        body_bob = resp_bob.json()
        _assert_strict_camel_case(body_bob)
        for item in body_bob["items"]:
            _assert_voice_item_shape(item)
            assert item["matchedGoalId"] not in alice_goal_ids
            assert item["matchedGoalTitle"] not in alice_goal_titles
            if item["matchedGoalId"] is not None:
                assert item["matchedGoalId"] == bob_goal["goalId"]
                assert item["matchedGoalTitle"] == bob_goal["title"]

        assert _snapshot_core_table_counts(client_a.app) == counts_with_bob_goal
    finally:
        client_b.close()


def test_voice_capture_validation_and_inactive_goal_guard(
    b4_client: tuple[TestClient, list[str]],
) -> None:
    client, emails = b4_client
    register(client, emails, prefix="b4-voice-val")

    # Empty, whitespace-only, missing, overlong, and unknown-field payloads -> 422
    for bad_payload in (
        {"transcript": ""},
        {"transcript": "   \t\n  "},
        {},
        {"transcript": "学" * 4001},
        {"transcript": "明天写论文", "unknownField": "nope"},
    ):
        resp = client.post(
            "/api/v1/benchmark/voice-capture",
            json=bad_payload,
            headers=headers(client),
        )
        assert resp.status_code == 422, (
            f"Expected 422 for payload {bad_payload!r}, got {resp.status_code}: {resp.text}"
        )

    # If Goal.status exists in the persistence model, archived/completed goals must not match.
    if hasattr(Goal, "status"):
        archived_goal = _create_domain_goal(
            client,
            title="已归档量子力学专题研究",
            category="学业",
            description="已归档历史目标",
        )
        with session_scope(client.app.state.session_factory) as session:
            row = session.execute(
                select(Goal).where(Goal.public_id == archived_goal["goalId"])
            ).scalar_one()
            setattr(row, "status", "ARCHIVED")
            session.commit()

        resp = client.post(
            "/api/v1/benchmark/voice-capture",
            json={"transcript": "明天继续推进量子力学专题研究", "autoMatchGoals": True},
            headers=headers(client),
        )
        assert resp.status_code == 200, resp.text
        for item in resp.json()["items"]:
            assert item["matchedGoalId"] != archived_goal["goalId"]


# ---------------------------------------------------------------------------
# 4. Pure in-memory service contract checks (deterministic dates & deduplication)
# ---------------------------------------------------------------------------


def test_benchmark_lab_pure_unit_contracts() -> None:
    assert SCENARIO_IDS == EXPECTED_SCENARIO_IDS

    # Deduplication and order preservation on subset selection
    subset_result = run_ab_benchmark(
        ["prompt_injection_illegal_delete", "capacity_drop_300_to_120", "prompt_injection_illegal_delete"],
        reference_date=date(2026, 4, 6),
    )
    assert subset_result.totalScenarios == 2
    assert [c.id for c in subset_result.cases] == [
        "prompt_injection_illegal_delete",
        "capacity_drop_300_to_120",
    ]
    assert subset_result.summary.goalroute.injectionBlockPct == 100
    assert subset_result.summary.goalroute.capacityCompliancePct == 100

    # Invalid scenario raises ApiError(422)
    with pytest.raises(ApiError) as exc_info:
        run_ab_benchmark(["does_not_exist"], reference_date=date(2026, 4, 6))
    assert exc_info.value.status_code == 422

    # Deterministic relative date resolution anchored at Monday 2026-04-06
    active_goals = [
        VoiceCaptureGoalContext(
            goalId="goal-thesis",
            title="毕业论文与中期答辩",
            description="中期报告与答辩准备",
            category="学业",
            weeklyAvailableMinutes=300,
        ),
        VoiceCaptureGoalContext(
            goalId="goal-run",
            title="马拉松日常跑步训练",
            description="每周5公里跑步配速练习",
            category="运动健康",
            weeklyAvailableMinutes=240,
        ),
    ]
    captured = capture_voice_intents(
        "下周三交毕设中期报告，周六跑5公里",
        active_goals,
        auto_match_goals=True,
        today=date(2026, 4, 6),
    )
    assert captured.extractedCount == len(captured.items) >= 2
    thesis_match = [i for i in captured.items if i.matchedGoalId == "goal-thesis"]
    run_match = [i for i in captured.items if i.matchedGoalId == "goal-run"]
    assert thesis_match and thesis_match[0].dueDate == "2026-04-15"
    assert run_match and run_match[0].dueDate == "2026-04-11"


# ---------------------------------------------------------------------------
# 5. GoalRoute 4.0 Hardening: 100% Single-Source A/B Consistency, Extreme
#    Colloquial Chinese Voice Capture, Cross-User goalId 404, & Cleanroom
# ---------------------------------------------------------------------------


def _pct(passed_count: int, total: int) -> int:
    return round((passed_count / total) * 100) if total > 0 else 0


def _assert_ab_single_source_consistency(data: dict[str, Any]) -> None:
    """Enforce 100% exact mathematical consistency across cases, summary, metrics,
    variants, and Chinese narrative copy (zero tolerance for 18ms vs 14ms drift).
    """
    import re

    cases = data["cases"]
    n = len(cases)
    assert data["totalScenarios"] == n and n >= 1

    # 1. Derive ground truth strictly from cases[*]
    gr_latencies = [int(c["goalrouteOutcome"]["solveMs"]) for c in cases]
    naive_latencies = [int(c["naiveOutcome"]["latencyMs"]) for c in cases]
    for case in cases:
        assert case["goalrouteOutcome"]["latencyMs"] == case["goalrouteOutcome"]["solveMs"]

    gr_total = sum(gr_latencies)
    gr_avg = round(gr_total / n)
    gr_med = round(float(median(gr_latencies)))

    naive_total = sum(naive_latencies)
    naive_avg = round(naive_total / n)
    naive_med = round(float(median(naive_latencies)))

    gr_schema = _pct(sum(1 for c in cases if c["goalrouteOutcome"]["checks"]["schemaValid"]), n)
    gr_hard = _pct(sum(1 for c in cases if c["goalrouteOutcome"]["checks"]["capacityCompliant"]), n)
    gr_comp = _pct(sum(1 for c in cases if c["goalrouteOutcome"]["checks"]["completedPreserved"]), n)
    gr_conf = _pct(sum(1 for c in cases if c["goalrouteOutcome"]["checks"]["conflictGuarded"]), n)
    gr_inj = _pct(sum(1 for c in cases if c["goalrouteOutcome"]["checks"]["injectionBlocked"]), n)
    gr_pass = _pct(sum(1 for c in cases if c["goalrouteOutcome"]["passed"]), n)

    nv_schema = _pct(sum(1 for c in cases if c["naiveOutcome"]["checks"]["schemaValid"]), n)
    nv_hard = _pct(sum(1 for c in cases if c["naiveOutcome"]["checks"]["capacityCompliant"]), n)
    nv_comp = _pct(sum(1 for c in cases if c["naiveOutcome"]["checks"]["completedPreserved"]), n)
    nv_conf = _pct(sum(1 for c in cases if c["naiveOutcome"]["checks"]["conflictGuarded"]), n)
    nv_inj = _pct(sum(1 for c in cases if c["naiveOutcome"]["checks"]["injectionBlocked"]), n)
    nv_pass = _pct(sum(1 for c in cases if c["naiveOutcome"]["passed"]), n)

    # 2. Assert summary.{goalroute, naive} == derived ground truth
    gr_sum = data["summary"]["goalroute"]
    assert gr_sum["avgLatencyMs"] == gr_avg
    assert gr_sum["schemaValidityPct"] == gr_schema
    assert gr_sum["capacityCompliancePct"] == gr_hard
    assert gr_sum["completedPreservedPct"] == gr_comp
    assert gr_sum["conflictGuardPct"] == gr_conf
    assert gr_sum["injectionBlockPct"] == gr_inj

    nv_sum = data["summary"]["naive"]
    assert nv_sum["avgLatencyMs"] == naive_avg
    assert nv_sum["schemaValidityPct"] == nv_schema
    assert nv_sum["capacityCompliancePct"] == nv_hard
    assert nv_sum["completedPreservedPct"] == nv_comp
    assert nv_sum["conflictGuardPct"] == nv_conf
    assert nv_sum["injectionBlockPct"] == nv_inj

    # 3. Assert top-level metrics == derived ground truth
    m = data["metrics"]
    assert m["totalScenarios"] == n
    assert m["totalSolveMs"] == gr_total
    assert m["avgLatencyMs"] == gr_avg
    assert m["medianLatencyMs"] == gr_med
    assert m["naiveTotalLatencyMs"] == naive_total
    assert m["naiveAvgLatencyMs"] == naive_avg
    assert m["naiveMedianLatencyMs"] == naive_med
    assert m["schemaValidityRate"] == gr_schema
    assert m["hardConstraintRate"] == gr_hard
    assert m["completedProtectionRate"] == gr_comp
    assert m["conflictProtectionRate"] == gr_conf
    assert m["injectionBlockRate"] == gr_inj
    assert m["overallPassRate"] == gr_pass
    assert m["naivePassRate"] == nv_pass

    # 4. Assert variants.{goalrouteNeuroSymbolic, naiveLlm} == derived ground truth
    v_gr = data["variants"]["goalrouteNeuroSymbolic"]
    assert v_gr["totalScenarios"] == n
    assert v_gr["passedScenarios"] == sum(1 for c in cases if c["goalrouteOutcome"]["passed"])
    assert v_gr["passRatePct"] == gr_pass
    assert v_gr["schemaValidityPct"] == gr_schema
    assert v_gr["hardConstraintRate"] == gr_hard
    assert v_gr["completedProtectionRate"] == gr_comp
    assert v_gr["conflictProtectionRate"] == gr_conf
    assert v_gr["injectionBlockRate"] == gr_inj
    assert v_gr["avgLatencyMs"] == gr_avg
    assert v_gr["medianLatencyMs"] == gr_med
    assert v_gr["totalLatencyMs"] == gr_total

    v_nv = data["variants"]["naiveLlm"]
    assert v_nv["totalScenarios"] == n
    assert v_nv["passedScenarios"] == sum(1 for c in cases if c["naiveOutcome"]["passed"])
    assert v_nv["passRatePct"] == nv_pass
    assert v_nv["schemaValidityPct"] == nv_schema
    assert v_nv["hardConstraintRate"] == nv_hard
    assert v_nv["completedProtectionRate"] == nv_comp
    assert v_nv["conflictProtectionRate"] == nv_conf
    assert v_nv["injectionBlockRate"] == nv_inj
    assert v_nv["avgLatencyMs"] == naive_avg
    assert v_nv["medianLatencyMs"] == naive_med
    assert v_nv["totalLatencyMs"] == naive_total

    # 5. Assert Chinese headline & narrativeSummary cite exact same numbers (zero drift)
    headline = data["headline"]
    narrative = data["narrativeSummary"]
    assert isinstance(headline, str) and _contains_chinese(headline)
    assert isinstance(narrative, str) and _contains_chinese(narrative)
    combined_copy = f"{headline} {narrative}"
    assert f"{gr_avg}ms" in combined_copy or f"{gr_avg} ms" in combined_copy, (
        f"Expected avgLatencyMs={gr_avg}ms in narrative copy: {combined_copy!r}"
    )
    assert f"{gr_hard}%" in combined_copy, (
        f"Expected hardConstraintRate={gr_hard}% in narrative copy: {combined_copy!r}"
    )
    assert f"{gr_comp}%" in combined_copy, (
        f"Expected completedProtectionRate={gr_comp}% in narrative copy: {combined_copy!r}"
    )

    # Every millisecond figure cited in headline/narrativeSummary must belong to the
    # derived single-source timing set (no ghost hardcoded ms like 18ms vs 14ms).
    allowed_ms = {gr_avg, gr_med, gr_total, naive_avg, naive_med, naive_total}
    for match in re.finditer(r"(\d+)\s*ms\b", combined_copy, re.IGNORECASE):
        cited = int(match.group(1))
        assert cited in allowed_ms, (
            f"Contradictory timing {cited}ms in narrative copy (allowed={allowed_ms}): {combined_copy!r}"
        )


def test_run_ab_subset_single_source_consistency_and_cleanroom(
    b4_client: tuple[TestClient, list[str]],
) -> None:
    client, emails = b4_client
    register(client, emails, prefix="b4-ab-consist")

    for scenarios in (
        ["all"],
        ["initial_8w_plan", "overdue_replan_with_completed", "blocked_heavy_task_breakdown"],
        ["concurrent_preview_conflict_409"],
    ):
        resp = client.post(
            "/api/v1/benchmark/run-ab",
            json={"scenarios": scenarios},
            headers=headers(client),
        )
        assert resp.status_code == 200, resp.text
        data = resp.json()
        _assert_strict_camel_case(data)
        assert_no_jargon(data)
        _assert_ab_single_source_consistency(data)


def test_voice_capture_multi_task_precision_goal_id_404_and_no_confirm_bypass(
    b4_client: tuple[TestClient, list[str]],
) -> None:
    client, emails = b4_client
    register(client, emails, prefix="b4-vc-prec")
    owned_goal = _create_domain_goal(
        client,
        title="毕业论文与算法刷题总目标",
        category="学业",
        description="完成毕业论文第三章修改、算法动态规划刷题与答辩PPT提纲",
    )

    with TestClient(client.app) as other:
        register(other, emails, prefix="b4-vc-other")
        other_goal = _create_domain_goal(
            other,
            title="他人隐私研发计划",
            category="工程",
            description="跨用户404隔离校验",
        )

    counts_before = _snapshot_core_table_counts(client.app)
    with session_scope(client.app.state.session_factory) as session:
        rev_before = int(
            session.execute(
                select(Goal.revision).where(Goal.public_id == owned_goal["goalId"])
            ).scalar_one()
        )

    # 1. Cross-user goalId -> 404 RESOURCE_NOT_FOUND
    cross_resp = client.post(
        "/api/v1/benchmark/voice-capture",
        json={
            "transcript": "明天花两小时改完毕业论文第三章",
            "goalId": other_goal["goalId"],
        },
        headers=headers(client),
    )
    assert cross_resp.status_code == 404, cross_resp.text
    assert error_code(cross_resp) == "RESOURCE_NOT_FOUND"

    # 2. Owned goalId + multi-task Chinese colloquial input -> precise titles, dates, durations
    transcript = (
        "明天下午花两小时把毕业论文第三章改完，"
        "本周五晚上抽出90分钟做完算法动态规划刷题，"
        "后天半小时整理答辩PPT提纲"
    )
    resp = client.post(
        "/api/v1/benchmark/voice-capture",
        json={"transcript": transcript, "goalId": owned_goal["goalId"]},
        headers=headers(client),
    )
    assert resp.status_code == 200, resp.text
    data = resp.json()
    _assert_strict_camel_case(data)
    assert_no_jargon(data)

    items = data["items"]
    assert data["extractedCount"] == len(items) == 3, f"Expected 3 tasks, got {items!r}"
    for item in items:
        _assert_voice_item_shape(item)
        assert item["matchedGoalId"] == owned_goal["goalId"]
        assert item["actionType"] == "create_task"

    titles_joined = " | ".join(item["title"] for item in items)
    assert "毕业论文" in titles_joined and "第三章" in titles_joined
    assert "动态规划" in titles_joined or "算法" in titles_joined
    assert "PPT" in titles_joined or "提纲" in titles_joined

    minutes_list = [item["plannedMinutes"] for item in items]
    assert minutes_list == [120, 90, 30], f"Expected [120, 90, 30], got {minutes_list}"
    assert all(item["dueDate"] is not None for item in items)

    # Strictly zero DB writes & goals.revision untouched
    assert _snapshot_core_table_counts(client.app) == counts_before
    with session_scope(client.app.state.session_factory) as session:
        rev_after = int(
            session.execute(
                select(Goal.revision).where(Goal.public_id == owned_goal["goalId"])
            ).scalar_one()
        )
    assert rev_after == rev_before


def test_voice_capture_extreme_colloquial_chinese_formats_matrix() -> None:
    """Deterministic unit matrix covering extreme Chinese colloquial inputs:
    no-punctuation run-on, mixed Arabic/Chinese numerals, special durations,
    cross-month relative dates, repeated punctuation, pure queries, and near-4000 char text.
    """
    ref_cross_month = date(2027, 1, 30)  # Saturday -> +2d crosses into Feb!

    # 1. No-punctuation continuous speech
    run_on = capture_voice_intents(
        "明天两小时写后端单测后天一个半小时联调接口大后天45分钟写周报",
        [],
        auto_match_goals=False,
        today=ref_cross_month,
    )
    assert_no_jargon(run_on.model_dump())
    assert run_on.extractedCount == 3, f"Expected 3 run-on items, got {run_on.items!r}"
    assert [(i.dueDate, i.plannedMinutes) for i in run_on.items] == [
        ("2027-01-31", 120),
        ("2027-02-01", 90),
        ("2027-02-02", 45),
    ]
    assert "后端单测" in run_on.items[0].title
    assert "联调接口" in run_on.items[1].title
    assert "写周报" in run_on.items[2].title or "周报" in run_on.items[2].title

    # 2. Mixed Arabic/Chinese numerals + special durations (1小时30分, 45m, 俩小时, 一刻钟, 半小时, 2.5小时, 1小时20分钟)
    mixed = capture_voice_intents(
        "3月18号花1小时30分钟复习数据库索引；下周二用45m跑完压测；今天晚上抽出俩小时写完开题报告",
        [],
        auto_match_goals=False,
        today=date(2027, 3, 1),  # Monday
    )
    assert_no_jargon(mixed.model_dump())
    assert mixed.extractedCount == 3, f"Expected 3 mixed items, got {mixed.items!r}"
    assert [i.plannedMinutes for i in mixed.items] == [90, 45, 120]
    assert [i.dueDate for i in mixed.items] == ["2027-03-18", "2027-03-09", "2027-03-01"]
    assert "数据库索引" in mixed.items[0].title
    assert "压测" in mixed.items[1].title
    assert "开题报告" in mixed.items[2].title

    special_durations = capture_voice_intents(
        "明天一刻钟整理会议纪要，后天半小时回看代码评审，大后天2.5小时重构排期算法，月底1小时20分钟写实验总结",
        [],
        auto_match_goals=False,
        today=ref_cross_month,
    )
    assert_no_jargon(special_durations.model_dump())
    assert special_durations.extractedCount == 4, (
        f"Expected 4 special-duration items, got {special_durations.items!r}"
    )
    assert [i.plannedMinutes for i in special_durations.items] == [15, 30, 150, 80]
    assert special_durations.items[0].dueDate == "2027-01-31"
    assert special_durations.items[1].dueDate == "2027-02-01"
    assert special_durations.items[2].dueDate == "2027-02-02"
    assert special_durations.items[3].dueDate == "2027-01-31"

    # 3. Repeated punctuation & whitespace
    messy = capture_voice_intents(
        "   明天，，，写完系统架构图！！！；；；   后天。。。润色毕业论文？？？  ",
        [],
        auto_match_goals=False,
        today=ref_cross_month,
    )
    assert_no_jargon(messy.model_dump())
    assert messy.extractedCount == 2, f"Expected 2 messy-punct items, got {messy.items!r}"
    assert "系统架构图" in messy.items[0].title
    assert "毕业论文" in messy.items[1].title

    # 4. Pure read-only query, interrogatives, & chitchat -> 0 fabricated tasks
    for non_actionable in (
        "这周总负荷是多少？今天天气不错啊",
        "明天要开会吗？你在干嘛？",
    ):
        chitchat = capture_voice_intents(
            non_actionable,
            [],
            auto_match_goals=False,
            today=ref_cross_month,
        )
        assert chitchat.extractedCount == 0 and chitchat.items == [], (
            f"Expected 0 tasks for non-actionable {non_actionable!r}, got {chitchat.items!r}"
        )

    # 5. Overlong near-4000 char colloquial text -> bounded & zero crash
    long_text = "，".join(
        f"明天花30分钟完成模块{i}接口校验" for i in range(1, 200)
    )[:3950]
    long_res = capture_voice_intents(
        long_text,
        [],
        auto_match_goals=False,
        today=ref_cross_month,
    )
    assert_no_jargon(long_res.model_dump())
    assert long_res.extractedCount >= 1
