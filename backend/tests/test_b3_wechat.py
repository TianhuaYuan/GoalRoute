"""B3 verification tests for Personal WeChat Agent, Simulator & Approval Tiers (Contract §5.2).

Covers:
- GET /api/v1/channels/wechat/status (camelCase, graceful degradation to SIMULATOR without creds)
- POST /api/v1/channels/wechat/bind-code (SIMULATOR and graceful fallback for ILINK without creds)
- POST /api/v1/channels/wechat/simulate:
  - plan_adjust & friction_break create real PENDING_REVIEW proposals WITHOUT mutating goals/tasks
  - status_query summarizes progress read-only and records recentMessages
  - confirmation phrase ("确认" / "确认执行") executes real Confirm Apply pipeline
    (confirmed=True, goals.revision advances, COMPLETED tasks stay protected)
- History security fix: ApprovalPolicy().allow_l1_auto_write is False
- Cross-user 404 isolation on goalId & recentMessages isolation & auth/CSRF guards
"""

from __future__ import annotations

from collections.abc import Iterator
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text

from app.core.config import Settings
from app.core.db import session_scope
from app.main import create_app
from app.services.channels.adapters.wechat_ilink import (
    ILinkConfig,
    WeChatILinkAdapter,
)
from app.services.channels.approval.tiers import ApprovalPolicy, classify_action
from tests.api._support import (
    cleanup_accounts,
    confirm,
    create_goal,
    create_proposal,
    detail,
    headers,
    register,
    require_database,
    stats,
)


def _assert_strict_camel_case(value: Any, path: str = "$") -> None:
    """Recursively verify that every JSON object key is camelCase (no underscores)."""

    if isinstance(value, dict):
        for key, item in value.items():
            assert isinstance(key, str), f"Non-string key at {path}: {key!r}"
            assert "_" not in key, f"snake_case key leak at {path}.{key}"
            assert not key[0].isupper(), f"PascalCase key leak at {path}.{key}"
            _assert_strict_camel_case(item, f"{path}.{key}")
    elif isinstance(value, list):
        for idx, item in enumerate(value):
            _assert_strict_camel_case(item, f"{path}[{idx}]")


def _cleanup_b3_rows(app: Any, emails: list[str]) -> None:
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
            for table in ("review_cards", "pending_telemetry_records", "wechat_bindings"):
                session.execute(
                    text(f"DELETE FROM {table} WHERE user_id = ANY(:ids)"),
                    {"ids": ids},
                )
        session.commit()
    cleanup_accounts(app, emails)


@pytest.fixture()
def b3_client() -> Iterator[tuple[TestClient, list[str]]]:
    require_database()
    app = create_app(Settings.from_env())
    emails: list[str] = []
    with TestClient(app) as client:
        try:
            yield client, emails
        finally:
            _cleanup_b3_rows(app, emails)


def _confirmed_goal_with_tasks(
    client: TestClient, title: str = "WeChat Goal"
) -> tuple[str, list[dict[str, Any]], str]:
    goal = create_goal(client, title=title)
    goal_id = goal["goalId"]
    proposal = create_proposal(client, goal_id, mode="INITIAL")
    confirmed = confirm(client, proposal)
    assert confirmed.status_code == 200, confirmed.text
    goal_detail = detail(client, goal_id)
    goal_stats = stats(client, goal_id)
    assert goal_detail["tasks"], "Expected tasks after initial confirm"
    return goal_id, goal_detail["tasks"], goal_stats["sourceVersion"]


def test_approval_policy_disables_l1_auto_write_by_default() -> None:
    """History security fix: ApprovalPolicy().allow_l1_auto_write MUST default to False."""

    policy = ApprovalPolicy()
    assert policy.allow_l1_auto_write is False

    l1_action = {"type": "execution_log", "taskId": "task-1", "actualMinutes": 25}
    raw_check = classify_action(l1_action)
    assert raw_check.level == "L1"

    enforced = policy.apply(raw_check)
    assert enforced.level == "L2"
    assert enforced.requires_approval is True
    assert enforced.decision == "card_confirm"

    no_card_policy = ApprovalPolicy(channel="sms", supports_card=False)
    assert no_card_policy.allow_l1_auto_write is False
    escalated = no_card_policy.apply(raw_check)
    assert escalated.level == "L3"
    assert escalated.decision == "proposal_review"


def test_ilink_adapter_degrades_gracefully_without_credentials() -> None:
    """WeChatILinkAdapter never crashes when iLink credentials are absent."""

    adapter = WeChatILinkAdapter(ILinkConfig(base_url="", bot_token=""))
    assert adapter.is_configured is False

    bind_res = adapter.request_bind_code(user_public_id="user_demo", requested_mode="ILINK")
    assert bind_res.mode == "SIMULATOR"
    assert bind_res.status == "BOUND"
    assert bind_res.degraded is True
    assert bind_res.qr_payload

    poll_res = adapter.poll_updates()
    assert poll_res.ok is False
    assert poll_res.degraded is True
    assert poll_res.messages == []

    send_res = adapter.send_message(peer_id="peer_1", text="hello")
    assert send_res.ok is False
    assert send_res.degraded is True


def test_wechat_status_and_bind_code_graceful_degradation(
    b3_client: tuple[TestClient, list[str]],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    client, emails = b3_client
    monkeypatch.delenv("WECHAT_ILINK_BASE_URL", raising=False)
    monkeypatch.delenv("WECHAT_ILINK_BOT_TOKEN", raising=False)

    # Unauthenticated access -> 401.
    assert client.get("/api/v1/channels/wechat/status").status_code == 401
    assert (
        client.post("/api/v1/channels/wechat/bind-code", json={"mode": "SIMULATOR"}).status_code
        == 401
    )
    assert (
        client.post("/api/v1/channels/wechat/simulate", json={"text": "进度怎么样"}).status_code
        == 401
    )

    register(client, emails, prefix="wx-status")

    # Missing CSRF on write routes -> 403.
    assert (
        client.post("/api/v1/channels/wechat/bind-code", json={"mode": "SIMULATOR"}).status_code
        == 403
    )
    assert (
        client.post("/api/v1/channels/wechat/simulate", json={"text": "进度怎么样"}).status_code
        == 403
    )

    # 1. GET /status degrades gracefully to SIMULATOR without iLink creds.
    status_resp = client.get("/api/v1/channels/wechat/status", headers=headers(client))
    assert status_resp.status_code == 200, status_resp.text
    status_data = status_resp.json()
    _assert_strict_camel_case(status_data)
    assert set(status_data.keys()) == {
        "mode",
        "status",
        "displayName",
        "qrUrl",
        "lastActiveAt",
        "recentMessages",
    }
    assert status_data["mode"] == "SIMULATOR"
    assert status_data["status"] == "UNBOUND"
    assert status_data["recentMessages"] == []

    # 2. POST /bind-code for SIMULATOR works cleanly.
    sim_bind = client.post(
        "/api/v1/channels/wechat/bind-code",
        json={"mode": "SIMULATOR"},
        headers=headers(client),
    )
    assert sim_bind.status_code == 200, sim_bind.text
    sim_bind_data = sim_bind.json()
    _assert_strict_camel_case(sim_bind_data)
    assert set(sim_bind_data.keys()) == {
        "status",
        "mode",
        "qrPayload",
        "expiresInSec",
        "note",
    }
    assert sim_bind_data["mode"] == "SIMULATOR"
    assert sim_bind_data["status"] == "BOUND"
    assert sim_bind_data["qrPayload"]
    assert sim_bind_data["expiresInSec"] > 0

    # 3. POST /bind-code for ILINK without creds gracefully falls back to SIMULATOR (no crash).
    ilink_bind = client.post(
        "/api/v1/channels/wechat/bind-code",
        json={"mode": "ILINK"},
        headers=headers(client),
    )
    assert ilink_bind.status_code == 200, ilink_bind.text
    ilink_bind_data = ilink_bind.json()
    _assert_strict_camel_case(ilink_bind_data)
    assert ilink_bind_data["mode"] == "SIMULATOR"
    assert ilink_bind_data["status"] == "BOUND"
    assert ilink_bind_data["qrPayload"]
    assert "模拟器" in ilink_bind_data["note"]

    # Subsequent /status reflects persisted BOUND simulator state.
    after_bind = client.get("/api/v1/channels/wechat/status", headers=headers(client)).json()
    _assert_strict_camel_case(after_bind)
    assert after_bind["mode"] == "SIMULATOR"
    assert after_bind["status"] == "BOUND"
    assert after_bind["lastActiveAt"] is not None


def test_wechat_simulate_proposal_staging_and_real_confirmation_pipeline(
    b3_client: tuple[TestClient, list[str]],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    client, emails = b3_client
    monkeypatch.delenv("WECHAT_ILINK_BASE_URL", raising=False)
    monkeypatch.delenv("WECHAT_ILINK_BOT_TOKEN", raising=False)

    register(client, emails, prefix="wx-flow")
    goal_id, initial_tasks, version_before = _confirmed_goal_with_tasks(
        client, title="八周 Python 实战"
    )
    # Mark first task COMPLETED (TODO -> IN_PROGRESS -> COMPLETED) to verify WeChat
    # plan adjustment NEVER mutates COMPLETED tasks.
    completed_task_id = initial_tasks[0]["taskId"]
    mark_in_progress = client.patch(
        f"/api/v1/tasks/{completed_task_id}",
        json={"sourceVersion": version_before, "status": "IN_PROGRESS"},
        headers=headers(client),
    )
    assert mark_in_progress.status_code == 200, mark_in_progress.text
    version_in_progress = stats(client, goal_id)["sourceVersion"]
    mark_done = client.patch(
        f"/api/v1/tasks/{completed_task_id}",
        json={"sourceVersion": version_in_progress, "status": "COMPLETED"},
        headers=headers(client),
    )
    assert mark_done.status_code == 200, mark_done.text
    version_after_done = stats(client, goal_id)["sourceVersion"]
    tasks_before = detail(client, goal_id)["tasks"]

    # 1. Read-only status_query does not mutate version or create proposal.
    status_q = client.post(
        "/api/v1/channels/wechat/simulate",
        json={"text": "帮我看看当前进度怎么样", "goalId": goal_id},
        headers=headers(client),
    )
    assert status_q.status_code == 200, status_q.text
    status_q_data = status_q.json()
    _assert_strict_camel_case(status_q_data)
    assert status_q_data["intent"] == "status_query"
    assert status_q_data["proposalId"] is None
    assert status_q_data["confirmed"] is False
    assert stats(client, goal_id)["sourceVersion"] == version_after_done

    # 2. plan_adjust generates real PENDING_REVIEW Proposal WITHOUT mutating goals/tasks!
    adjust_resp = client.post(
        "/api/v1/channels/wechat/simulate",
        json={"text": "今天只学了30分钟，把后面两天往后顺延", "goalId": goal_id},
        headers=headers(client),
    )
    assert adjust_resp.status_code == 200, adjust_resp.text
    adjust_data = adjust_resp.json()
    _assert_strict_camel_case(adjust_data)
    assert adjust_data["intent"] == "plan_adjust"
    assert adjust_data["confirmed"] is False
    proposal_id = adjust_data["proposalId"]
    assert proposal_id, "Expected a real proposalId to be generated"
    assert adjust_data["actionCard"] is not None
    assert adjust_data["actionCard"]["title"]
    assert adjust_data["actionCard"]["summary"]
    assert adjust_data["actionCard"]["confirmPhrase"]

    # Verify the Proposal genuinely exists in DB as PENDING_REVIEW.
    prop_resp = client.get(f"/api/v1/proposals/{proposal_id}", headers=headers(client))
    assert prop_resp.status_code == 200, prop_resp.text
    assert prop_resp.json()["status"] == "PENDING_REVIEW"

    # HARD INVARIANT: goals.revision and tasks MUST NOT have changed before confirmation!
    assert stats(client, goal_id)["sourceVersion"] == version_after_done
    assert detail(client, goal_id)["tasks"] == tasks_before

    # 3. Sending confirmation phrase ("确认") executes real Confirm Apply pipeline.
    confirm_resp = client.post(
        "/api/v1/channels/wechat/simulate",
        json={"text": "确认", "goalId": goal_id},
        headers=headers(client),
    )
    assert confirm_resp.status_code == 200, confirm_resp.text
    confirm_data = confirm_resp.json()
    _assert_strict_camel_case(confirm_data)
    assert confirm_data["intent"] == "confirm_proposal"
    assert confirm_data["proposalId"] == proposal_id
    assert confirm_data["confirmed"] is True

    # goals.revision advanced cleanly, proposal is now APPLIED, COMPLETED task stayed COMPLETED.
    version_after_adjust = stats(client, goal_id)["sourceVersion"]
    assert version_after_adjust != version_after_done
    prop_after = client.get(f"/api/v1/proposals/{proposal_id}", headers=headers(client)).json()
    assert prop_after["status"] == "APPLIED"
    tasks_after_adjust = detail(client, goal_id)["tasks"]
    completed_after = next(t for t in tasks_after_adjust if t["taskId"] == completed_task_id)
    assert completed_after["status"] == "COMPLETED"

    # 4. friction_break generates PENDING_REVIEW micro-step proposal, then "确认执行" applies it.
    friction_resp = client.post(
        "/api/v1/channels/wechat/simulate",
        json={"text": "帮我把明天的任务拆成5分钟起步微步", "goalId": goal_id},
        headers=headers(client),
    )
    assert friction_resp.status_code == 200, friction_resp.text
    friction_data = friction_resp.json()
    _assert_strict_camel_case(friction_data)
    assert friction_data["intent"] == "friction_break"
    assert friction_data["confirmed"] is False
    friction_proposal_id = friction_data["proposalId"]
    assert friction_proposal_id is not None
    assert friction_data["actionCard"] is not None
    confirm_phrase = friction_data["actionCard"]["confirmPhrase"]
    assert confirm_phrase == "确认执行"

    # Goals/tasks untouched before confirming friction_break proposal.
    assert stats(client, goal_id)["sourceVersion"] == version_after_adjust
    assert len(detail(client, goal_id)["tasks"]) == len(tasks_after_adjust)

    confirm_friction = client.post(
        "/api/v1/channels/wechat/simulate",
        json={"text": confirm_phrase, "goalId": goal_id},
        headers=headers(client),
    )
    assert confirm_friction.status_code == 200, confirm_friction.text
    confirm_friction_data = confirm_friction.json()
    _assert_strict_camel_case(confirm_friction_data)
    assert confirm_friction_data["intent"] == "confirm_proposal"
    assert confirm_friction_data["proposalId"] == friction_proposal_id
    assert confirm_friction_data["confirmed"] is True

    # Revision advanced again and new micro-step task(s) exist after Confirm Apply.
    assert stats(client, goal_id)["sourceVersion"] != version_after_adjust
    assert len(detail(client, goal_id)["tasks"]) > len(tasks_after_adjust)

    # 5. GET /status recentMessages records the conversation in strict camelCase.
    status_final = client.get("/api/v1/channels/wechat/status", headers=headers(client)).json()
    _assert_strict_camel_case(status_final)
    assert len(status_final["recentMessages"]) >= 6
    assert any(m["proposalId"] == proposal_id for m in status_final["recentMessages"])
    assert any(m["proposalId"] == friction_proposal_id for m in status_final["recentMessages"])


def test_wechat_cross_user_404_isolation(
    b3_client: tuple[TestClient, list[str]],
) -> None:
    client_a, emails = b3_client
    register(client_a, emails, prefix="wx-alice")
    goal_a, _, _ = _confirmed_goal_with_tasks(client_a, title="Alice Secret Goal")

    # Alice generates a pending proposal through WeChat simulator.
    alice_sim = client_a.post(
        "/api/v1/channels/wechat/simulate",
        json={"text": "帮我顺延两天计划", "goalId": goal_a},
        headers=headers(client_a),
    )
    assert alice_sim.status_code == 200, alice_sim.text
    alice_proposal_id = alice_sim.json()["proposalId"]
    assert alice_proposal_id

    client_b = TestClient(client_a.app)
    try:
        register(client_b, emails, prefix="wx-bob")

        # Bob's status does NOT leak Alice's recentMessages.
        bob_status = client_b.get("/api/v1/channels/wechat/status", headers=headers(client_b))
        assert bob_status.status_code == 200
        _assert_strict_camel_case(bob_status.json())
        assert bob_status.json()["recentMessages"] == []

        # Bob referencing Alice's goalId across all intents MUST return 404 RESOURCE_NOT_FOUND.
        for utterance in (
            "看看进度怎么样",
            "把后面两天顺延",
            "拆成5分钟微步",
            "确认执行",
        ):
            foreign = client_b.post(
                "/api/v1/channels/wechat/simulate",
                json={"text": utterance, "goalId": goal_a},
                headers=headers(client_b),
            )
            assert foreign.status_code == 404, f"Expected 404 for {utterance!r}, got {foreign.status_code}"
            assert foreign.json()["error"]["code"] == "RESOURCE_NOT_FOUND"

        # Bob trying to confirm Alice's proposal by explicit #id without goalId MUST NOT apply Alice's proposal.
        steal_confirm = client_b.post(
            "/api/v1/channels/wechat/simulate",
            json={"text": f"确认执行 #{alice_proposal_id}"},
            headers=headers(client_b),
        )
        assert steal_confirm.status_code == 200
        assert steal_confirm.json()["confirmed"] is False

        # Alice's proposal is still PENDING_REVIEW.
        alice_prop = client_a.get(
            f"/api/v1/proposals/{alice_proposal_id}", headers=headers(client_a)
        ).json()
        assert alice_prop["status"] == "PENDING_REVIEW"
    finally:
        client_b.close()
