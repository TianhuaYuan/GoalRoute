"""B3 verification tests for Personal WeChat Agent, Simulator & Approval Tiers (Contract §5.2).

Covers:
- GET /api/v1/channels/wechat/status (camelCase, graceful degradation to SIMULATOR without creds)
- POST /api/v1/channels/wechat/bind-code (SIMULATOR and graceful fallback for ILINK without creds,
  explicitly explaining zero-public-IP outbound HTTPS long-polling + seamless local simulator fallback)
- POST /api/v1/channels/wechat/simulate (all 4 Round 2 defense commands):
  - ①「帮我把受阻任务拆成5分钟微步」-> real PENDING_REVIEW micro-step Proposal (zero premature mutation)
  - ②「今天只学了30分钟，把后面两天顺延」-> real PENDING_REVIEW shift Proposal (zero premature mutation)
  - ③「看看今天的告警和待办」-> real PostgreSQL query of patrol_alerts + active/today tasks (with cross-user isolation)
  - ④「确认执行」-> executes real confirm.run_confirmation, advances sourceVersion, returns 4-stage timing summary
- History security fix: ApprovalPolicy().allow_l1_auto_write is False
- Cross-user 404 isolation on goalId & alerts/tasks/recentMessages isolation & auth/CSRF guards
"""

from __future__ import annotations

import re
from collections.abc import Iterator
from datetime import UTC, date, datetime
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text

from app.core.config import Settings
from app.core.db import session_scope
from app.main import create_app
from app.models.agent_memory import PatrolAlert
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

_NATIVE_EMOJI_RE = re.compile(
    r"[\U0001F1E0-\U0001FAFF\u2600-\u27BF\u2300-\u23FF\uFE0E\uFE0F\u200D\u20E3]"
)
_FORBIDDEN_WECHAT_JARGON_RE = re.compile(
    r"Confirm\s+Apply|单事务落库|单事务生效|原子落库|原子生效|\bCAS\b|加锁CAS|"
    r"\bULID\b|离线高保真|高保真本地模拟器|本地高保真模拟器|高保真本地|"
    r"演示微信\s*·\s*个人助手|【模拟回复】|\bKEEP\b|\bsv-\d+\b|业务表",
    re.IGNORECASE,
)


def _assert_clean_human_wechat_copy(text: str | None, *, context: str) -> None:
    """Assert ZERO native emojis and ZERO developer jargon in user-facing WeChat copy."""

    if not text:
        return
    emojis = _NATIVE_EMOJI_RE.findall(text)
    assert not emojis, f"Native emoji leaked in {context}: {emojis!r} within {text!r}"
    jargon = _FORBIDDEN_WECHAT_JARGON_RE.findall(text)
    assert not jargon, f"Developer jargon leaked in {context}: {jargon!r} within {text!r}"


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
            for table in (
                "patrol_alerts",
                "review_cards",
                "pending_telemetry_records",
                "wechat_bindings",
            ):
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
    assert "零公网 IP" in bind_res.note
    assert "出向 HTTPS 长轮询" in bind_res.note
    assert "模拟器" in bind_res.note

    poll_res = adapter.poll_updates()
    assert poll_res.ok is False
    assert poll_res.degraded is True
    assert poll_res.messages == []
    assert poll_res.error and "零公网 IP" in poll_res.error

    send_res = adapter.send_message(peer_id="peer_1", text="hello")
    assert send_res.ok is False
    assert send_res.degraded is True
    assert "模拟器" in send_res.note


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
    assert status_data["displayName"] == "微信个人助手"
    _assert_clean_human_wechat_copy(status_data["displayName"], context="status.displayName")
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
    assert "零公网 IP" in sim_bind_data["note"]
    assert "长轮询" in sim_bind_data["note"]
    assert "本地微信助手对话" in sim_bind_data["note"]
    _assert_clean_human_wechat_copy(sim_bind_data["note"], context="bind-code(SIMULATOR).note")

    # 3. POST /bind-code for ILINK without creds gracefully falls back to SIMULATOR (no crash).
    ilink_bind = client.post(
        "/api/v1/channels/wechat/bind-code",
        json={"mode": "ILINK"},
        headers=headers(client),
    )
    assert ilink_bind.status_code == 200, ilink_bind.text
    ilink_bind_data = ilink_bind.json()
    _assert_strict_camel_case(ilink_bind_data)
    assert set(ilink_bind_data.keys()) == {
        "status",
        "mode",
        "qrPayload",
        "expiresInSec",
        "note",
    }
    assert ilink_bind_data["mode"] == "SIMULATOR"
    assert ilink_bind_data["status"] == "BOUND"
    assert ilink_bind_data["qrPayload"]
    assert "零公网 IP" in ilink_bind_data["note"]
    assert "长轮询" in ilink_bind_data["note"]
    assert "本地微信助手对话" in ilink_bind_data["note"]
    _assert_clean_human_wechat_copy(ilink_bind_data["note"], context="bind-code(ILINK).note")

    # Subsequent /status reflects persisted BOUND simulator state with clean displayName.
    after_bind = client.get("/api/v1/channels/wechat/status", headers=headers(client)).json()
    _assert_strict_camel_case(after_bind)
    assert after_bind["mode"] == "SIMULATOR"
    assert after_bind["status"] == "BOUND"
    assert after_bind["displayName"] == "微信个人助手"
    _assert_clean_human_wechat_copy(after_bind["displayName"], context="status-after-bind.displayName")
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


def _assert_four_stage_confirm_telemetry(
    confirm_data: dict[str, Any],
    *,
    expected_before: str,
    expected_after: str,
) -> None:
    telemetry = confirm_data["confirmTelemetry"]
    assert telemetry is not None, f"Expected confirmTelemetry in {confirm_data!r}"
    assert set(telemetry.keys()) == {
        "idempotencyMs",
        "lockAndCasMs",
        "auditMs",
        "readbackMs",
        "versionBefore",
        "versionAfter",
        "replayed",
    }
    for key in ("idempotencyMs", "lockAndCasMs", "auditMs", "readbackMs"):
        assert isinstance(telemetry[key], int) and telemetry[key] >= 0
    assert telemetry["versionBefore"] == expected_before
    assert telemetry["versionAfter"] == expected_after
    assert telemetry["replayed"] is False
    assert confirm_data["sourceVersion"] == expected_after

    reply = confirm_data["replyText"]
    _assert_clean_human_wechat_copy(reply, context="confirm_proposal.replyText")
    assert "已同步更新计划" in reply
    for stage_label in ("共耗时", "校验", "落库", "记录", "确认", "ms"):
        assert stage_label in reply, f"Missing {stage_label!r} in replyText: {reply!r}"


def test_wechat_round2_defense_commands_friction_shift_and_confirm_telemetry(
    b3_client: tuple[TestClient, list[str]],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Round 2 defense commands ① (5-min micro-step on BLOCKED task), ② (30m studied + 2-day shift), and ④ (确认执行 with 4-stage telemetry)."""

    client, emails = b3_client
    monkeypatch.delenv("WECHAT_ILINK_BASE_URL", raising=False)
    monkeypatch.delenv("WECHAT_ILINK_BOT_TOKEN", raising=False)

    register(client, emails, prefix="wx-r2-def")

    # Goal 1 has no BLOCKED tasks; Goal 2 has a COMPLETED task and a BLOCKED task.
    _confirmed_goal_with_tasks(client, title="常规英语阅读计划")
    goal_id, initial_tasks, ver0 = _confirmed_goal_with_tasks(
        client, title="毕设核心调度模块攻关"
    )
    assert len(initial_tasks) >= 2, "Expected at least 2 tasks in goal"

    completed_task_id = initial_tasks[0]["taskId"]
    blocked_task = initial_tasks[1]
    blocked_task_id = blocked_task["taskId"]
    blocked_task_title = blocked_task["title"]

    # Mark task[0] COMPLETED and task[1] BLOCKED.
    assert (
        client.patch(
            f"/api/v1/tasks/{completed_task_id}",
            json={"sourceVersion": ver0, "status": "IN_PROGRESS"},
            headers=headers(client),
        ).status_code
        == 200
    )
    ver1 = stats(client, goal_id)["sourceVersion"]
    assert (
        client.patch(
            f"/api/v1/tasks/{completed_task_id}",
            json={"sourceVersion": ver1, "status": "COMPLETED"},
            headers=headers(client),
        ).status_code
        == 200
    )
    ver2 = stats(client, goal_id)["sourceVersion"]
    assert (
        client.patch(
            f"/api/v1/tasks/{blocked_task_id}",
            json={"sourceVersion": ver2, "status": "BLOCKED"},
            headers=headers(client),
        ).status_code
        == 200
    )

    version_before_cmd1 = stats(client, goal_id)["sourceVersion"]
    tasks_before_cmd1 = detail(client, goal_id)["tasks"]

    # Command ①: 「帮我把受阻任务拆成5分钟微步」 (omit goalId to verify auto-locating BLOCKED task)
    cmd1_resp = client.post(
        "/api/v1/channels/wechat/simulate",
        json={"text": "帮我把受阻任务拆成5分钟微步"},
        headers=headers(client),
    )
    assert cmd1_resp.status_code == 200, cmd1_resp.text
    cmd1 = cmd1_resp.json()
    _assert_strict_camel_case(cmd1)
    assert cmd1["intent"] == "friction_break"
    assert cmd1["confirmed"] is False
    assert cmd1["sourceVersion"] == version_before_cmd1
    assert cmd1["confirmTelemetry"] is None
    assert cmd1["actionCard"] is not None
    assert cmd1["actionCard"]["confirmPhrase"] == "确认执行"
    friction_pid = cmd1["proposalId"]
    assert friction_pid is not None
    assert "受阻任务" in cmd1["replyText"]
    assert blocked_task_title[:12] in cmd1["replyText"]
    assert "5m" in cmd1["replyText"]
    _assert_clean_human_wechat_copy(cmd1["replyText"], context="friction_break.replyText")
    _assert_clean_human_wechat_copy(cmd1["actionCard"]["title"], context="friction_break.actionCard.title")
    _assert_clean_human_wechat_copy(cmd1["actionCard"]["summary"], context="friction_break.actionCard.summary")

    # Real PENDING_REVIEW Proposal created; zero premature mutation before confirm!
    prop1 = client.get(f"/api/v1/proposals/{friction_pid}", headers=headers(client)).json()
    assert prop1["status"] == "PENDING_REVIEW"
    assert stats(client, goal_id)["sourceVersion"] == version_before_cmd1
    assert detail(client, goal_id)["tasks"] == tasks_before_cmd1

    # Command ④: 「确认执行」 -> real confirm.run_confirmation + sourceVersion bump + 4-stage ms telemetry
    confirm1_resp = client.post(
        "/api/v1/channels/wechat/simulate",
        json={"text": "确认执行"},
        headers=headers(client),
    )
    assert confirm1_resp.status_code == 200, confirm1_resp.text
    confirm1 = confirm1_resp.json()
    _assert_strict_camel_case(confirm1)
    assert confirm1["intent"] == "confirm_proposal"
    assert confirm1["proposalId"] == friction_pid
    assert confirm1["confirmed"] is True

    version_after_cmd1 = stats(client, goal_id)["sourceVersion"]
    assert version_after_cmd1 != version_before_cmd1
    _assert_four_stage_confirm_telemetry(
        confirm1,
        expected_before=version_before_cmd1,
        expected_after=version_after_cmd1,
    )
    assert (
        client.get(f"/api/v1/proposals/{friction_pid}", headers=headers(client)).json()["status"]
        == "APPLIED"
    )
    tasks_after_cmd1 = detail(client, goal_id)["tasks"]
    assert len(tasks_after_cmd1) > len(tasks_before_cmd1)
    assert any(t["plannedMinutes"] == 5 for t in tasks_after_cmd1)
    assert (
        next(t for t in tasks_after_cmd1 if t["taskId"] == completed_task_id)["status"]
        == "COMPLETED"
    )

    # Command ②: 「今天只学了30分钟，把后面两天顺延」 -> real PENDING_REVIEW shift Proposal (zero premature mutation)
    due_dates_before_cmd2 = {t["taskId"]: t["dueDate"] for t in tasks_after_cmd1}
    cmd2_resp = client.post(
        "/api/v1/channels/wechat/simulate",
        json={"text": "今天只学了30分钟，把后面两天顺延", "goalId": goal_id},
        headers=headers(client),
    )
    assert cmd2_resp.status_code == 200, cmd2_resp.text
    cmd2 = cmd2_resp.json()
    _assert_strict_camel_case(cmd2)
    assert cmd2["intent"] == "plan_adjust"
    assert cmd2["confirmed"] is False
    assert cmd2["sourceVersion"] == version_after_cmd1
    assert cmd2["confirmTelemetry"] is None
    assert cmd2["actionCard"] is not None
    assert cmd2["actionCard"]["confirmPhrase"] == "确认执行"
    shift_pid = cmd2["proposalId"]
    assert shift_pid is not None
    assert "30 分钟" in cmd2["replyText"]
    assert "+2 天" in cmd2["replyText"]
    assert "→" in cmd2["replyText"]
    _assert_clean_human_wechat_copy(cmd2["replyText"], context="plan_adjust.replyText")
    _assert_clean_human_wechat_copy(cmd2["actionCard"]["title"], context="plan_adjust.actionCard.title")
    _assert_clean_human_wechat_copy(cmd2["actionCard"]["summary"], context="plan_adjust.actionCard.summary")

    # Hard invariant: zero premature mutation before confirm!
    prop2 = client.get(f"/api/v1/proposals/{shift_pid}", headers=headers(client)).json()
    assert prop2["status"] == "PENDING_REVIEW"
    assert stats(client, goal_id)["sourceVersion"] == version_after_cmd1
    assert detail(client, goal_id)["tasks"] == tasks_after_cmd1

    # Command ④ again: 「确认执行」 applies the shift Proposal with 4-stage timing telemetry
    confirm2_resp = client.post(
        "/api/v1/channels/wechat/simulate",
        json={"text": "确认执行", "goalId": goal_id},
        headers=headers(client),
    )
    assert confirm2_resp.status_code == 200, confirm2_resp.text
    confirm2 = confirm2_resp.json()
    _assert_strict_camel_case(confirm2)
    assert confirm2["intent"] == "confirm_proposal"
    assert confirm2["proposalId"] == shift_pid
    assert confirm2["confirmed"] is True

    version_after_cmd2 = stats(client, goal_id)["sourceVersion"]
    assert version_after_cmd2 != version_after_cmd1
    _assert_four_stage_confirm_telemetry(
        confirm2,
        expected_before=version_after_cmd1,
        expected_after=version_after_cmd2,
    )
    assert (
        client.get(f"/api/v1/proposals/{shift_pid}", headers=headers(client)).json()["status"]
        == "APPLIED"
    )
    tasks_after_cmd2 = detail(client, goal_id)["tasks"]
    due_dates_after_cmd2 = {t["taskId"]: t["dueDate"] for t in tasks_after_cmd2}
    assert due_dates_after_cmd2 != due_dates_before_cmd2, "Expected shifted due dates after confirm"
    assert (
        next(t for t in tasks_after_cmd2 if t["taskId"] == completed_task_id)["status"]
        == "COMPLETED"
    )


def test_wechat_alerts_and_todos_briefing_with_cross_user_isolation(
    b3_client: tuple[TestClient, list[str]],
) -> None:
    """Round 2 defense command ③「看看今天的告警和待办」 queries real patrol_alerts + user tasks with strict cross-user isolation."""

    client_a, emails = b3_client
    email_a = register(client_a, emails, prefix="wx-alert-alice")
    goal_a, tasks_a, ver_a = _confirmed_goal_with_tasks(client_a, title="Alice 论文实验冲刺")
    blocked_a = tasks_a[0]

    # Mark Alice's first task BLOCKED with a distinct title and due today.
    alice_task_title = "ALICE_TASK_核心求解器受阻排查"
    bob_task_title = "BOB_TASK_特征工程数据清洗"
    today_iso = date.today().isoformat()
    patch_a = client_a.patch(
        f"/api/v1/tasks/{blocked_a['taskId']}",
        json={
            "sourceVersion": ver_a,
            "status": "BLOCKED",
            "dueDate": today_iso,
            "title": alice_task_title,
        },
        headers=headers(client_a),
    )
    assert patch_a.status_code == 200, patch_a.text
    ver_a_ready = stats(client_a, goal_a)["sourceVersion"]

    client_b = TestClient(client_a.app)
    try:
        email_b = register(client_b, emails, prefix="wx-alert-bob")
        goal_b, tasks_b, ver_b = _confirmed_goal_with_tasks(client_b, title="Bob 机器学习复盘")
        in_prog_b = tasks_b[0]
        assert (
            client_b.patch(
                f"/api/v1/tasks/{in_prog_b['taskId']}",
                json={
                    "sourceVersion": ver_b,
                    "status": "IN_PROGRESS",
                    "dueDate": today_iso,
                    "title": bob_task_title,
                },
                headers=headers(client_b),
            ).status_code
            == 200
        )

        # Seed real PatrolAlert rows in PostgreSQL for Alice (2 OPEN + 1 DISMISSED) and Bob (1 OPEN).
        alice_critical_title = "ALICE_CRITICAL_阻塞级联风险"
        alice_warning_title = "ALICE_WARNING_截止日期临近"
        alice_dismissed_title = "ALICE_DISMISSED_历史已忽略告警"
        bob_warning_title = "BOB_ONLY_专属巡检提醒"

        app_a: Any = client_a.app
        with session_scope(app_a.state.session_factory) as session:
            alice_uid, alice_gid = session.execute(
                text(
                    "SELECT u.id, g.id FROM users u JOIN goals g ON g.user_id = u.id "
                    "WHERE lower(u.email) = :email AND g.public_id = :gid"
                ),
                {"email": email_a.lower(), "gid": goal_a},
            ).one()
            bob_uid, bob_gid = session.execute(
                text(
                    "SELECT u.id, g.id FROM users u JOIN goals g ON g.user_id = u.id "
                    "WHERE lower(u.email) = :email AND g.public_id = :gid"
                ),
                {"email": email_b.lower(), "gid": goal_b},
            ).one()
            now = datetime.now(UTC)
            session.add_all(
                [
                    PatrolAlert(
                        user_id=alice_uid,
                        goal_id=alice_gid,
                        rule_code="BLOCKED_CASCADE",
                        severity="critical",
                        title=alice_critical_title,
                        summary="Alice 受阻任务已影响后续排期。",
                        suggested_action={"type": "friction_break"},
                        status="OPEN",
                        created_at=now,
                    ),
                    PatrolAlert(
                        user_id=alice_uid,
                        goal_id=alice_gid,
                        rule_code="DEADLINE_RISK",
                        severity="warning",
                        title=alice_warning_title,
                        summary="Alice 实验目标临近截止。",
                        suggested_action={"type": "plan_adjust"},
                        status="OPEN",
                        created_at=now,
                    ),
                    PatrolAlert(
                        user_id=alice_uid,
                        goal_id=alice_gid,
                        rule_code="STALE_GOAL",
                        severity="info",
                        title=alice_dismissed_title,
                        summary="该条告警已被用户忽略。",
                        suggested_action={},
                        status="DISMISSED",
                        created_at=now,
                        resolved_at=now,
                    ),
                    PatrolAlert(
                        user_id=bob_uid,
                        goal_id=bob_gid,
                        rule_code="DEADLINE_RISK",
                        severity="warning",
                        title=bob_warning_title,
                        summary="Bob 专属告警，绝不可泄漏给 Alice。",
                        suggested_action={},
                        status="OPEN",
                        created_at=now,
                    ),
                ]
            )
            session.commit()

        # Alice queries 「看看今天的告警和待办」 -> sees ONLY Alice's OPEN alerts + Alice's active/today tasks.
        alice_resp = client_a.post(
            "/api/v1/channels/wechat/simulate",
            json={"text": "看看今天的告警和待办"},
            headers=headers(client_a),
        )
        assert alice_resp.status_code == 200, alice_resp.text
        alice_data = alice_resp.json()
        _assert_strict_camel_case(alice_data)
        assert alice_data["intent"] == "status_query"
        assert alice_data["proposalId"] is None
        assert alice_data["actionCard"] is None
        assert alice_data["confirmed"] is False
        assert alice_data["confirmTelemetry"] is None

        alice_reply = alice_data["replyText"]
        _assert_clean_human_wechat_copy(alice_reply, context="status_query.alice_reply")
        assert alice_critical_title in alice_reply
        assert alice_warning_title in alice_reply
        assert "严重" in alice_reply
        assert "预警" in alice_reply
        assert alice_dismissed_title not in alice_reply
        assert alice_task_title in alice_reply
        assert bob_warning_title not in alice_reply
        assert bob_task_title not in alice_reply
        assert "Bob 机器学习复盘" not in alice_reply
        assert stats(client_a, goal_a)["sourceVersion"] == ver_a_ready

        # Bob queries 「看看今天的告警和待办」 -> sees ONLY Bob's alert + task, ZERO Alice leakage!
        bob_resp = client_b.post(
            "/api/v1/channels/wechat/simulate",
            json={"text": "看看今天的告警和待办"},
            headers=headers(client_b),
        )
        assert bob_resp.status_code == 200, bob_resp.text
        bob_data = bob_resp.json()
        _assert_strict_camel_case(bob_data)
        assert bob_data["intent"] == "status_query"
        assert bob_data["proposalId"] is None
        assert bob_data["confirmed"] is False

        bob_reply = bob_data["replyText"]
        _assert_clean_human_wechat_copy(bob_reply, context="status_query.bob_reply")
        assert bob_warning_title in bob_reply
        assert bob_task_title in bob_reply
        assert alice_critical_title not in bob_reply
        assert alice_warning_title not in bob_reply
        assert alice_dismissed_title not in bob_reply
        assert alice_task_title not in bob_reply
        assert "Alice 论文实验冲刺" not in bob_reply

        # Bob querying Alice's goalId explicitly -> 404 RESOURCE_NOT_FOUND.
        bob_foreign = client_b.post(
            "/api/v1/channels/wechat/simulate",
            json={"text": "看看今天的告警和待办", "goalId": goal_a},
            headers=headers(client_b),
        )
        assert bob_foreign.status_code == 404
        assert bob_foreign.json()["error"]["code"] == "RESOURCE_NOT_FOUND"
    finally:
        client_b.close()


def test_wechat_heartbeat_dispatch_chains_into_simulator_reply(
    b3_client: tuple[TestClient, list[str]],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Round 3 light integration: heartbeat push lands in WeChat Simulator, then user replies to stage a micro-step proposal."""

    client, emails = b3_client
    monkeypatch.delenv("WECHAT_ILINK_BASE_URL", raising=False)
    monkeypatch.delenv("WECHAT_ILINK_BOT_TOKEN", raising=False)

    register(client, emails, prefix="wx-hb-chain")
    goal_id, initial_tasks, ver0 = _confirmed_goal_with_tasks(
        client, title="微信主动心跳联调目标"
    )
    blocked_id = initial_tasks[0]["taskId"]
    assert (
        client.patch(
            f"/api/v1/tasks/{blocked_id}",
            json={"sourceVersion": ver0, "status": "BLOCKED"},
            headers=headers(client),
        ).status_code
        == 200
    )
    version_before = stats(client, goal_id)["sourceVersion"]
    tasks_before = detail(client, goal_id)["tasks"]

    # 1. Proactive heartbeat dispatches outbound briefing into WeChat Simulator.
    hb_resp = client.post(
        "/api/v1/channels/heartbeat/dispatch",
        json={"goalId": goal_id, "forceTick": True},
        headers=headers(client),
    )
    assert hb_resp.status_code == 200, hb_resp.text
    hb = hb_resp.json()
    _assert_strict_camel_case(hb)
    assert hb["dispatched"] is True
    assert hb["alertCount"] >= 1
    hb_msg_id = hb["wechatMessage"]["id"]

    # 2. User immediately replies in WeChat Simulator to act on the proactive briefing.
    sim_resp = client.post(
        "/api/v1/channels/wechat/simulate",
        json={"text": "帮我把受阻任务拆成5分钟微步", "goalId": goal_id},
        headers=headers(client),
    )
    assert sim_resp.status_code == 200, sim_resp.text
    sim = sim_resp.json()
    _assert_strict_camel_case(sim)
    assert sim["intent"] == "friction_break"
    assert sim["confirmed"] is False
    assert sim["proposalId"] is not None

    # Hard invariant: neither heartbeat nor unconfirmed simulator reply mutates goals/tasks.
    assert stats(client, goal_id)["sourceVersion"] == version_before
    assert detail(client, goal_id)["tasks"] == tasks_before

    # 3. GET /status preserves both the proactive heartbeat message and the simulator exchange.
    status_data = client.get("/api/v1/channels/wechat/status", headers=headers(client)).json()
    _assert_strict_camel_case(status_data)
    _assert_clean_human_wechat_copy(hb["brief"], context="heartbeat.brief")
    _assert_clean_human_wechat_copy(hb["wechatMessage"]["text"], context="heartbeat.wechatMessage.text")
    _assert_clean_human_wechat_copy(status_data["displayName"], context="heartbeat.status.displayName")
    for msg in status_data["recentMessages"]:
        _assert_clean_human_wechat_copy(msg["text"], context=f"recentMessages[{msg['id']}]")
    msg_ids = [m["id"] for m in status_data["recentMessages"]]
    assert hb_msg_id in msg_ids
    assert any(m["proposalId"] == sim["proposalId"] for m in status_data["recentMessages"])


def test_wechat_copy_purification_zero_emoji_zero_jargon_across_all_endpoints(
    b3_client: tuple[TestClient, list[str]],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """P1-13 strict regex audit: ZERO native emojis and ZERO dev jargon across OpenAPI, status, bind-code, all 4 intents & heartbeat."""

    client, emails = b3_client
    monkeypatch.delenv("WECHAT_ILINK_BASE_URL", raising=False)
    monkeypatch.delenv("WECHAT_ILINK_BOT_TOKEN", raising=False)

    # 1. OpenAPI route summaries for /api/v1/channels/wechat/* must be clean human Chinese.
    app_any: Any = client.app
    schema = app_any.openapi()
    for path in (
        "/api/v1/channels/wechat/status",
        "/api/v1/channels/wechat/bind-code",
        "/api/v1/channels/wechat/simulate",
    ):
        path_item = schema["paths"][path]
        for method_spec in path_item.values():
            if isinstance(method_spec, dict) and "summary" in method_spec:
                _assert_clean_human_wechat_copy(
                    method_spec["summary"],
                    context=f"openapi.summary[{path}]",
                )

    email = register(client, emails, prefix="wx-purify")
    goal_id, initial_tasks, ver0 = _confirmed_goal_with_tasks(
        client, title="自然语言表达验证目标"
    )
    assert (
        client.patch(
            f"/api/v1/tasks/{initial_tasks[0]['taskId']}",
            json={"sourceVersion": ver0, "status": "BLOCKED"},
            headers=headers(client),
        ).status_code
        == 200
    )

    # 2. Legacy persisted jargon displayName in DB is sanitized on GET /status.
    for req_mode in ("SIMULATOR", "ILINK"):
        bind_data = client.post(
            "/api/v1/channels/wechat/bind-code",
            json={"mode": req_mode},
            headers=headers(client),
        ).json()
        _assert_clean_human_wechat_copy(bind_data["note"], context=f"bind-code({req_mode}).note")
        assert "零公网 IP" in bind_data["note"]
        assert "长轮询" in bind_data["note"]

    with session_scope(app_any.state.session_factory) as session:
        session.execute(
            text(
                "UPDATE wechat_bindings SET display_name = :legacy "
                "WHERE user_id = (SELECT id FROM users WHERE lower(email) = :email)"
            ),
            {"legacy": "演示微信 · 个人助手", "email": email.lower()},
        )
        session.commit()

    sanitized_status = client.get(
        "/api/v1/channels/wechat/status", headers=headers(client)
    ).json()
    assert sanitized_status["displayName"] == "微信个人助手"
    _assert_clean_human_wechat_copy(
        sanitized_status["displayName"], context="status.sanitized_legacy_displayName"
    )

    # 3. Heartbeat dispatch (both with alerts and unscoped).
    hb_data = client.post(
        "/api/v1/channels/heartbeat/dispatch",
        json={"goalId": goal_id, "forceTick": True},
        headers=headers(client),
    ).json()
    _assert_clean_human_wechat_copy(hb_data["brief"], context="purify.heartbeat.brief")
    _assert_clean_human_wechat_copy(
        hb_data["wechatMessage"]["text"], context="purify.heartbeat.wechatMessage.text"
    )

    # 4. All 4 simulate intents: status_query, friction_break, confirm_proposal, plan_adjust, confirm_proposal.
    for label, prompt_text in (
        ("status_query", "看看今天的告警和待办"),
        ("friction_break", "帮我把受阻任务拆成5分钟微步"),
        ("confirm_friction", "确认执行"),
        ("plan_adjust", "今天只学了30分钟，把后面两天顺延"),
        ("confirm_adjust", "确认执行"),
    ):
        resp = client.post(
            "/api/v1/channels/wechat/simulate",
            json={"text": prompt_text, "goalId": goal_id},
            headers=headers(client),
        )
        assert resp.status_code == 200, f"{label} failed: {resp.text}"
        body = resp.json()
        _assert_strict_camel_case(body)
        _assert_clean_human_wechat_copy(body["replyText"], context=f"purify.{label}.replyText")
        if body["actionCard"] is not None:
            _assert_clean_human_wechat_copy(
                body["actionCard"]["title"], context=f"purify.{label}.actionCard.title"
            )
            _assert_clean_human_wechat_copy(
                body["actionCard"]["summary"], context=f"purify.{label}.actionCard.summary"
            )
            _assert_clean_human_wechat_copy(
                body["actionCard"]["confirmPhrase"],
                context=f"purify.{label}.actionCard.confirmPhrase",
            )

    # 5. Final status snapshot recentMessages are 100% clean.
    final_status = client.get(
        "/api/v1/channels/wechat/status", headers=headers(client)
    ).json()
    _assert_clean_human_wechat_copy(final_status["displayName"], context="purify.final.displayName")
    assert len(final_status["recentMessages"]) >= 6
    for idx, msg in enumerate(final_status["recentMessages"]):
        _assert_clean_human_wechat_copy(msg["text"], context=f"purify.recentMessages[{idx}]")
