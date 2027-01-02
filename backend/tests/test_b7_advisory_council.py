"""B7 verification tests for 4-Expert Advisory Council routes (Contract §8.2).

Covers:
- POST /api/v1/council/deliberate (real active goals, overdue/blocked tasks,
  weekly budget, EWMA optimism ratio, 4 distinct experts, 2 rounds with
  non-null targetId cross-rebuttals in Round 2, 5-axis radar, real taskIds
  in consensus actionItems, balanced/debate/rescue modes, read-only invariant)
- POST /api/v1/council/to-proposal (201 Created ProposalOut PENDING_REVIEW,
  strict COMPLETED -> KEEP immutability lock, never mutates formal tables or
  goals.revision directly, end-to-end Confirm Apply compatibility)
- Auth (401), CSRF (403), cross-user 404 isolation, strict camelCase JSON, zero jargon
"""

from __future__ import annotations

import json
import uuid
from collections.abc import Iterator
from datetime import date, timedelta
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text

from app.core.config import Settings
from app.core.db import session_scope
from app.main import create_app
from tests.api._support import (
    cleanup_accounts,
    confirm,
    create_goal,
    create_proposal,
    detail,
    headers,
    register,
    require_database,
)

FORBIDDEN_JARGON = (
    "mock",
    "provider=",
    "confirm apply",
    "ulid",
    "offline_fallback",
    "simulator",
)

EXPECTED_EXPERTS = {
    "architect": "务实架构师",
    "critic": "严苛评委",
    "coach": "反内耗精力教练",
    "actuary": "排期精算师",
}


def _assert_strict_camel_case(value: Any, path: str = "$") -> None:
    if isinstance(value, dict):
        for key, item in value.items():
            assert isinstance(key, str), f"Non-string key at {path}: {key!r}"
            assert "_" not in key, f"snake_case key leak at {path}.{key}"
            assert not key[0].isupper(), f"PascalCase key leak at {path}.{key}"
            _assert_strict_camel_case(item, f"{path}.{key}")
    elif isinstance(value, list):
        for idx, item in enumerate(value):
            _assert_strict_camel_case(item, f"{path}[{idx}]")


def _assert_no_forbidden_jargon(payload: Any) -> None:
    serialized = json.dumps(payload, ensure_ascii=False).lower()
    for term in FORBIDDEN_JARGON:
        assert term not in serialized, f"Forbidden jargon {term!r} leaked in response"


def _snapshot_goal_state(app: Any, goal_public_id: str) -> dict[str, Any]:
    with session_scope(app.state.session_factory) as session:
        row = session.execute(
            text("SELECT id, revision FROM goals WHERE public_id = :pid"),
            {"pid": goal_public_id},
        ).one()
        goal_pk, revision = int(row[0]), int(row[1])
        tasks = [
            (r[0], r[1], r[2], r[3], r[4])
            for r in session.execute(
                text(
                    "SELECT public_id, status, due_date, priority, planned_minutes "
                    "FROM tasks WHERE goal_id = :gid ORDER BY id"
                ),
                {"gid": goal_pk},
            ).all()
        ]
        proposals = int(
            session.execute(
                text("SELECT count(*) FROM proposals WHERE goal_id = :gid"),
                {"gid": goal_pk},
            ).scalar_one()
        )
    return {"revision": revision, "tasks": tasks, "proposals": proposals}


@pytest.fixture()
def b7_client() -> Iterator[tuple[TestClient, list[str]]]:
    require_database()
    app = create_app(Settings.from_env())
    emails: list[str] = []
    with TestClient(app) as client:
        try:
            yield client, emails
        finally:
            cleanup_accounts(app, emails)


def _create_council_goal(
    client: TestClient,
    *,
    title: str = "智能体规划系统设计与毕业答辩",
    weekly_minutes: int = 360,
) -> tuple[str, dict[str, Any], str, str]:
    resp = client.post(
        "/api/v1/goals",
        json={
            "title": title,
            "description": "完成核心调度引擎联调、对比实验与答辩讲稿。",
            "category": "研究交付",
            "priority": "HIGH",
            "dueDate": (date.today() + timedelta(days=14)).isoformat(),
            "weeklyAvailableMinutes": weekly_minutes,
            "completionCriteria": "主链路演示稳定通过，论文实验数据完整。",
        },
        headers=headers(client),
    )
    assert resp.status_code == 201, resp.text
    goal_id = resp.json()["goalId"]
    proposal = create_proposal(client, goal_id, mode="INITIAL")
    conf = confirm(client, proposal)
    assert conf.status_code == 200, conf.text
    goal_detail = detail(client, goal_id)
    tasks = goal_detail["tasks"]
    assert len(tasks) >= 3

    sv = goal_detail["goal"]["sourceVersion"]
    completed_task_id = tasks[0]["taskId"]
    blocked_task_id = tasks[1]["taskId"]

    # Complete task[0] with overrun execution log (drives real EWMA optimismRatio > 1.0)
    r1 = client.patch(
        f"/api/v1/tasks/{completed_task_id}",
        json={"status": "IN_PROGRESS", "sourceVersion": sv},
        headers=headers(client),
    )
    assert r1.status_code == 200, r1.text
    sv = r1.json()["sourceVersion"]

    overrun_min = max(120, int(tasks[0]["plannedMinutes"]) * 2)
    log_resp = client.post(
        f"/api/v1/tasks/{completed_task_id}/execution-logs",
        json={
            "actualMinutes": overrun_min,
            "content": "联调边界用例耗时超出预期，已完成验证并记录指标。",
        },
        headers={**headers(client), "Idempotency-Key": str(uuid.uuid4())},
    )
    assert log_resp.status_code == 201, log_resp.text
    sv = log_resp.json()["sourceVersion"]

    r2 = client.patch(
        f"/api/v1/tasks/{completed_task_id}",
        json={"status": "COMPLETED", "sourceVersion": sv},
        headers=headers(client),
    )
    assert r2.status_code == 200, r2.text
    sv = r2.json()["sourceVersion"]

    # Mark task[1] BLOCKED
    r3 = client.patch(
        f"/api/v1/tasks/{blocked_task_id}",
        json={"status": "BLOCKED", "sourceVersion": sv},
        headers=headers(client),
    )
    assert r3.status_code == 200, r3.text

    return goal_id, detail(client, goal_id), completed_task_id, blocked_task_id


def test_council_deliberate_experts_rounds_radar_and_real_tasks(
    b7_client: tuple[TestClient, list[str]],
) -> None:
    client, emails = b7_client
    register(client, emails, prefix="b7-delib")
    goal_id, goal_detail, completed_task_id, _blocked_task_id = _create_council_goal(client)
    open_task_ids = {t["taskId"] for t in goal_detail["tasks"] if t["status"] != "COMPLETED"}
    before_snap = _snapshot_goal_state(client.app, goal_id)

    for mode in ("balanced", "debate", "rescue"):
        resp = client.post(
            "/api/v1/council/deliberate",
            json={
                "topic": "这周多了答辩排练，到底先保核心代码还是先写论文？",
                "goalId": goal_id,
                "mode": mode,
                "weeklyBudgetMinutes": 420,
            },
            headers=headers(client),
        )
        assert resp.status_code == 200, resp.text
        body = resp.json()
        _assert_strict_camel_case(body)
        _assert_no_forbidden_jargon(body)

        assert set(body.keys()) == {
            "sessionId",
            "topic",
            "goalId",
            "durationMs",
            "experts",
            "rounds",
            "radar",
            "consensus",
        }
        assert body["sessionId"].startswith("cnc_")
        assert body["goalId"] == goal_id
        assert body["durationMs"] >= 1

        # 4 distinct experts with exact IDs & Chinese names
        experts = body["experts"]
        assert len(experts) == 4
        assert {e["id"]: e["name"] for e in experts} == EXPECTED_EXPERTS
        for e in experts:
            assert 0.5 <= e["confidence"] <= 1.0
            assert e["role"]
            assert e["stance"]

        # 2 rounds: Round 1 (4 opening statements, targetId=None) + Round 2 (4 cross-rebuttals)
        rounds = body["rounds"]
        r1 = [r for r in rounds if r["round"] == 1]
        r2 = [r for r in rounds if r["round"] == 2]
        assert len(r1) == 4
        assert len(r2) == 4
        assert {r["speakerId"] for r in r1} == set(EXPECTED_EXPERTS.keys())
        assert {r["speakerId"] for r in r2} == set(EXPECTED_EXPERTS.keys())
        for turn in r1:
            assert turn["targetId"] is None
            assert turn["claim"]
            assert turn["evidence"]
            assert turn["stanceTag"]
        for turn in r2:
            assert turn["targetId"] in EXPECTED_EXPERTS
            assert turn["targetId"] != turn["speakerId"]
            assert turn["claim"]
            assert turn["evidence"]
            assert turn["stanceTag"]

        # 5-axis radar
        radar = body["radar"]
        assert len(radar["axes"]) == 5
        assert len(radar["scores"]) == 5
        assert all(20 <= score <= 100 for score in radar["scores"])

        # Consensus references real open taskIds and NEVER targets COMPLETED task
        consensus = body["consensus"]
        assert consensus["headline"]
        assert consensus["rationale"]
        action_items = consensus["actionItems"]
        assert 3 <= len(action_items) <= 5
        referenced_ids = [item["taskId"] for item in action_items if item["taskId"] is not None]
        assert len(referenced_ids) >= 1
        assert completed_task_id not in referenced_ids
        assert set(referenced_ids) <= open_task_ids

    # Also works with goalId=None (auto-resolves active goal across user portfolio)
    auto_resp = client.post(
        "/api/v1/council/deliberate",
        json={"topic": "本周超负荷 40%，哪些任务该果断顺延？", "goalId": None},
        headers=headers(client),
    )
    assert auto_resp.status_code == 200, auto_resp.text
    assert auto_resp.json()["goalId"] == goal_id

    # Strictly read-only: zero mutations to goals, tasks, or proposals
    after_snap = _snapshot_goal_state(client.app, goal_id)
    assert after_snap == before_snap


def test_council_to_proposal_completed_keep_lock_and_confirm_apply(
    b7_client: tuple[TestClient, list[str]],
) -> None:
    client, emails = b7_client
    register(client, emails, prefix="b7-prop")
    goal_id, goal_detail, completed_task_id, blocked_task_id = _create_council_goal(client)
    other_open_task = next(
        t for t in goal_detail["tasks"] if t["taskId"] not in {completed_task_id, blocked_task_id}
    )
    before_snap = _snapshot_goal_state(client.app, goal_id)

    # Deliberately include a defer attempt on the COMPLETED task to verify COMPLETED -> KEEP lock!
    action_items = [
        {
            "title": "尝试顺延已完成任务（必须被强锁保留）",
            "actionType": "defer",
            "taskId": completed_task_id,
            "deltaDays": 5,
            "minutes": 60,
        },
        {
            "title": "为受阻任务拆解 5 分钟启动破冰步",
            "actionType": "split_5min",
            "taskId": blocked_task_id,
            "deltaDays": 0,
            "minutes": 5,
        },
        {
            "title": "顺延低优先级待办 3 天释放本周负荷",
            "actionType": "defer",
            "taskId": other_open_task["taskId"],
            "deltaDays": 3,
            "minutes": other_open_task["plannedMinutes"],
        },
    ]

    prop_resp = client.post(
        "/api/v1/council/to-proposal",
        json={
            "goalId": goal_id,
            "headline": "锁定主干演示并顺延外围事项 3 天，已完成任务严格保留",
            "actionItems": action_items,
        },
        headers=headers(client),
    )
    assert prop_resp.status_code == 201, prop_resp.text
    prop = prop_resp.json()
    _assert_strict_camel_case(prop)
    _assert_no_forbidden_jargon(prop)

    assert prop["status"] == "PENDING_REVIEW"
    assert prop["goalId"] == goal_id
    assert prop["sourceVersion"] == goal_detail["goal"]["sourceVersion"]
    assert prop["proposalRevision"] == 1
    assert prop["proposalId"]
    assert prop["attemptId"]

    # Verify COMPLETED -> KEEP hard invariant in generated diffs
    diffs = prop["diffs"]
    completed_diffs = [d for d in diffs if d["targetId"] == completed_task_id]
    assert len(completed_diffs) == 1
    assert completed_diffs[0]["operation"] == "KEEP"
    assert completed_diffs[0]["fieldChanges"] == []

    # Verify deferred open task produced UPDATE and split_5min produced CREATE(5m)
    deferred_diffs = [d for d in diffs if d["targetId"] == other_open_task["taskId"]]
    assert len(deferred_diffs) == 1
    assert deferred_diffs[0]["operation"] == "UPDATE"
    assert any(fc["path"] == "dueDate" for fc in deferred_diffs[0]["fieldChanges"])

    created_task_diffs = [
        d for d in diffs if d["operation"] == "CREATE" and d["entityType"] == "TASK"
    ]
    assert len(created_task_diffs) == 1
    assert created_task_diffs[0]["after"]["plannedMinutes"] == 5

    # Formal tables & goals.revision MUST NOT be mutated prior to Confirm Apply
    mid_snap = _snapshot_goal_state(client.app, goal_id)
    assert mid_snap["revision"] == before_snap["revision"]
    assert mid_snap["tasks"] == before_snap["tasks"]
    assert mid_snap["proposals"] == before_snap["proposals"] + 1

    # End-to-end Confirm Apply succeeds cleanly!
    conf_resp = confirm(client, prop)
    assert conf_resp.status_code == 200, conf_resp.text
    assert conf_resp.json()["status"] == "APPLIED"

    final_detail = detail(client, goal_id)
    completed_after = next(
        t for t in final_detail["tasks"] if t["taskId"] == completed_task_id
    )
    assert completed_after["status"] == "COMPLETED"
    assert len(final_detail["tasks"]) == len(goal_detail["tasks"]) + 1


def test_council_to_proposal_from_deliberate_and_empty_goal(
    b7_client: tuple[TestClient, list[str]],
) -> None:
    client, emails = b7_client
    register(client, emails, prefix="b7-e2e")
    empty_goal = create_goal(client, title="全新待拆解目标")
    empty_goal_id = empty_goal["goalId"]

    delib = client.post(
        "/api/v1/council/deliberate",
        json={"topic": "刚立项不知道从哪下手，帮我排出第一步", "goalId": empty_goal_id},
        headers=headers(client),
    )
    assert delib.status_code == 200, delib.text
    delib_body = delib.json()

    prop_resp = client.post(
        "/api/v1/council/to-proposal",
        json={
            "goalId": delib_body["goalId"],
            "headline": delib_body["consensus"]["headline"],
            "actionItems": delib_body["consensus"]["actionItems"],
        },
        headers=headers(client),
    )
    assert prop_resp.status_code == 201, prop_resp.text
    prop = prop_resp.json()
    assert prop["status"] == "PENDING_REVIEW"
    assert prop["mode"] == "INITIAL"
    # Confirming the initial proposal works cleanly
    conf = confirm(client, prop)
    assert conf.status_code == 200, conf.text
    assert conf.json()["status"] == "APPLIED"


def test_council_auth_csrf_and_cross_user_404_isolation(
    b7_client: tuple[TestClient, list[str]],
) -> None:
    client, emails = b7_client
    register(client, emails, prefix="b7-owner")
    goal_id, goal_detail, _completed_id, open_task_id = _create_council_goal(
        client, title="Owner Council Goal"
    )

    sample_action = {
        "title": "聚焦核心任务",
        "actionType": "focus_now",
        "taskId": open_task_id,
        "deltaDays": 0,
        "minutes": 45,
    }

    # 1. Unauthenticated -> 401 AUTH_REQUIRED
    anon = TestClient(client.app)
    for path, payload in (
        ("/api/v1/council/deliberate", {"topic": "先做什么？", "goalId": goal_id}),
        (
            "/api/v1/council/to-proposal",
            {"goalId": goal_id, "headline": "共识", "actionItems": [sample_action]},
        ),
    ):
        r = anon.post(path, json=payload)
        assert r.status_code == 401, f"{path}: {r.text}"
        assert r.json()["error"]["code"] == "AUTH_REQUIRED"

    # 2. Missing CSRF -> 403 CSRF_TOKEN_INVALID
    for path, payload in (
        ("/api/v1/council/deliberate", {"topic": "先做什么？", "goalId": goal_id}),
        (
            "/api/v1/council/to-proposal",
            {"goalId": goal_id, "headline": "共识", "actionItems": [sample_action]},
        ),
    ):
        r = client.post(path, json=payload)
        assert r.status_code == 403, f"{path}: {r.text}"
        assert r.json()["error"]["code"] == "CSRF_TOKEN_INVALID"

    # 3. Cross-user goalId & taskId -> 404 RESOURCE_NOT_FOUND
    other = TestClient(client.app)
    register(other, emails, prefix="b7-intruder")
    other_goal = create_goal(other, title="Intruder Goal")

    r_delib = other.post(
        "/api/v1/council/deliberate",
        json={"topic": "越权推演", "goalId": goal_id},
        headers=headers(other),
    )
    assert r_delib.status_code == 404
    assert r_delib.json()["error"]["code"] == "RESOURCE_NOT_FOUND"

    r_prop_goal = other.post(
        "/api/v1/council/to-proposal",
        json={
            "goalId": goal_id,
            "headline": "越权提案",
            "actionItems": [{"title": "动作", "actionType": "focus_now", "minutes": 30}],
        },
        headers=headers(other),
    )
    assert r_prop_goal.status_code == 404
    assert r_prop_goal.json()["error"]["code"] == "RESOURCE_NOT_FOUND"

    r_prop_task = other.post(
        "/api/v1/council/to-proposal",
        json={
            "goalId": other_goal["goalId"],
            "headline": "越权引用他人任务",
            "actionItems": [sample_action],
        },
        headers=headers(other),
    )
    assert r_prop_task.status_code == 404
    assert r_prop_task.json()["error"]["code"] == "RESOURCE_NOT_FOUND"

    # 4. Same-user cross-goal taskId -> 422 INVALID_PROPOSAL
    owner_second_goal = create_goal(client, title="Owner Second Goal")
    r_cross_goal = client.post(
        "/api/v1/council/to-proposal",
        json={
            "goalId": owner_second_goal["goalId"],
            "headline": "跨目标任务校验",
            "actionItems": [sample_action],
        },
        headers=headers(client),
    )
    assert r_cross_goal.status_code == 422
    assert r_cross_goal.json()["error"]["code"] == "INVALID_PROPOSAL"

    # 5. Unknown goalId -> 404 RESOURCE_NOT_FOUND
    r_missing = client.post(
        "/api/v1/council/deliberate",
        json={"topic": "不存在的目标", "goalId": f"goal_{uuid.uuid4().hex[:12]}"},
        headers=headers(client),
    )
    assert r_missing.status_code == 404
    assert r_missing.json()["error"]["code"] == "RESOURCE_NOT_FOUND"
