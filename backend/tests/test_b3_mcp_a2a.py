"""B3 Round 3 verification tests for Native MCP Server, A2A Discovery Card & Heartbeat-to-WeChat (Contract §6.3).

Covers:
1. GET /.well-known/agent.json:
   - Public (200 OK without auth), strict camelCase, exact contract metadata
     (name, version="3.0.0", protocol="a2a/1.0", mcpEndpoint="/mcp", capabilities, skills)
   - ZERO user PII, emails, or env secrets leaked
2. POST /mcp Auth & Security (fail-closed):
   - Unauthenticated requests rejected (401) for initialize, tools/list, and tools/call
   - Invalid/malformed/conflicting X-MCP-Token & Authorization: Bearer rejected (401),
     even when a valid session cookie is present (no silent cookie fallback)
   - Session Cookie + CSRF auth, active AuthSession token via X-MCP-Token / Bearer,
     and env-configured GOALROUTE_MCP_TOKEN + user email ALL succeed; revoked session tokens fail (401)
3. POST /mcp JSON-RPC 2.0 Protocol & All 5 Tools:
   - initialize, ping, notifications/initialized, malformed/unknown method/tool error handling
   - tools/list returns all 5 required tools in strict camelCase
   - tools/call for get_today_focus, get_cognitive_profile, list_patrol_alerts,
     simulate_replan (read-only AND createProposal=true PENDING_REVIEW with COMPLETED->KEEP),
     and create_friction_break_proposal (PENDING_REVIEW) with ZERO direct mutation to goals.revision/tasks
   - Strict cross-user isolation across all 5 tools (404 / zero foreign data leakage)
4. GET /api/v1/integrations/mcp/manifest:
   - 401 unauthenticated; 200 strict camelCase when authenticated
   - Lists all 5 tools, live protocol status, and valid JSON clientSnippets for
     cursor, claudeDesktop, and openclaw (zero real secrets leaked)
5. POST /api/v1/channels/heartbeat/dispatch -> WeChat Simulator Flow:
   - 401 unauthenticated, 403 missing CSRF
   - Authenticated dispatch runs real patrol + cognitive profile, returns strict camelCase
     { dispatched: true, alertCount, wechatMessage, brief } and immediately persists
     outbound wechatMessage in GET /api/v1/channels/wechat/status recentMessages
   - Cross-user isolation (Bob never sees Alice's briefing; foreign goalId -> 404)
   - Hard invariant: NEVER mutates goals.revision or tasks
"""

from __future__ import annotations

import json
import uuid
from collections.abc import Iterator
from datetime import date
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text

from app.core.config import Settings
from app.core.db import session_scope
from app.main import create_app
from tests.api._support import (
    SESSION_COOKIE,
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

EXPECTED_MCP_TOOLS: tuple[str, ...] = (
    "get_today_focus",
    "get_cognitive_profile",
    "list_patrol_alerts",
    "simulate_replan",
    "create_friction_break_proposal",
)


def _assert_strict_camel_case(value: Any, path: str = "$") -> None:
    """Recursively verify that every JSON object key is strict camelCase."""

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
                "user_memory_items",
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
def mcp_client() -> Iterator[tuple[TestClient, list[str]]]:
    require_database()
    app = create_app(Settings.from_env())
    emails: list[str] = []
    with TestClient(app) as client:
        try:
            yield client, emails
        finally:
            _cleanup_b3_rows(app, emails)


def _confirmed_goal_with_tasks(
    client: TestClient,
    *,
    title: str = "MCP Verification Goal",
) -> tuple[str, list[dict[str, Any]], str]:
    goal = create_goal(client, title=title)
    goal_id = goal["goalId"]
    proposal = create_proposal(client, goal_id, mode="INITIAL")
    confirmed = confirm(client, proposal)
    assert confirmed.status_code == 200, confirmed.text
    goal_detail = detail(client, goal_id)
    goal_stats = stats(client, goal_id)
    assert len(goal_detail["tasks"]) >= 2, "Expected at least 2 tasks after initial confirm"
    return goal_id, goal_detail["tasks"], goal_stats["sourceVersion"]


def _seed_user_execution_state(
    client: TestClient,
    *,
    goal_title: str,
    blocked_task_title: str,
) -> dict[str, Any]:
    """Create a confirmed goal with 1 COMPLETED+logged task and 1 BLOCKED due-today task."""

    goal_id, initial_tasks, ver0 = _confirmed_goal_with_tasks(client, title=goal_title)
    completed_task = initial_tasks[0]
    blocked_task = initial_tasks[1]
    today_iso = date.today().isoformat()

    # Transition task[0] -> IN_PROGRESS -> COMPLETED and record a real ExecutionLog.
    assert (
        client.patch(
            f"/api/v1/tasks/{completed_task['taskId']}",
            json={"sourceVersion": ver0, "status": "IN_PROGRESS"},
            headers=headers(client),
        ).status_code
        == 200
    )
    ver1 = stats(client, goal_id)["sourceVersion"]
    assert (
        client.patch(
            f"/api/v1/tasks/{completed_task['taskId']}",
            json={"sourceVersion": ver1, "status": "COMPLETED"},
            headers=headers(client),
        ).status_code
        == 200
    )
    log_resp = client.post(
        f"/api/v1/tasks/{completed_task['taskId']}/execution-logs",
        json={
            "actualMinutes": max(45, int(completed_task["plannedMinutes"]) + 30),
            "content": "Real execution log for cognitive twin calibration.",
        },
        headers={**headers(client), "Idempotency-Key": str(uuid.uuid4())},
    )
    assert log_resp.status_code == 201, log_resp.text

    # Mark task[1] BLOCKED and due today with a distinctive title.
    ver2 = stats(client, goal_id)["sourceVersion"]
    patch_blocked = client.patch(
        f"/api/v1/tasks/{blocked_task['taskId']}",
        json={
            "sourceVersion": ver2,
            "status": "BLOCKED",
            "dueDate": today_iso,
            "title": blocked_task_title,
        },
        headers=headers(client),
    )
    assert patch_blocked.status_code == 200, patch_blocked.text

    return {
        "goalId": goal_id,
        "completedTaskId": completed_task["taskId"],
        "blockedTaskId": blocked_task["taskId"],
        "blockedTaskTitle": blocked_task_title,
        "sourceVersion": stats(client, goal_id)["sourceVersion"],
        "tasks": detail(client, goal_id)["tasks"],
    }


def _mcp_rpc(
    client: TestClient,
    method: str,
    params: dict[str, Any] | None = None,
    *,
    req_id: int | str = 1,
    req_headers: dict[str, str] | None = None,
) -> Any:
    body: dict[str, Any] = {
        "jsonrpc": "2.0",
        "id": req_id,
        "method": method,
    }
    if params is not None:
        body["params"] = params
    return client.post("/mcp", json=body, headers=req_headers or {})


def test_a2a_agent_card_is_public_camel_case_and_leaks_zero_pii_or_secrets(
    mcp_client: tuple[TestClient, list[str]],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """GET /.well-known/agent.json is public (200), strict camelCase, and free of user PII or secrets."""

    client, emails = mcp_client
    canary_token = f"mcp-canary-{uuid.uuid4().hex}"
    canary_email = "private-owner-canary@example.com"
    monkeypatch.setenv("GOALROUTE_MCP_TOKEN", canary_token)
    monkeypatch.setenv("GOALROUTE_MCP_USER_EMAIL", canary_email)

    # Register a real user + goal in DB to verify public card never leaks DB rows.
    authed = TestClient(client.app)
    try:
        user_email = register(authed, emails, prefix="a2a-pii-check")
        create_goal(authed, title="PRIVATE_USER_GOAL_NEVER_EXPOSED")
    finally:
        authed.close()

    # Unauthenticated client fetches /.well-known/agent.json.
    resp = client.get("/.well-known/agent.json")
    assert resp.status_code == 200, resp.text
    card = resp.json()
    _assert_strict_camel_case(card)

    assert card["name"] == "GoalRoute Personal Execution OS"
    assert card["version"] == "3.0.0"
    assert card["protocol"] == "a2a/1.0"
    assert card["mcpEndpoint"] == "/mcp"
    assert isinstance(card["capabilities"], list) and len(card["capabilities"]) >= 4
    assert isinstance(card["skills"], list) and len(card["skills"]) == 5
    skill_tools = {skill["mcpTool"] for skill in card["skills"]}
    assert skill_tools == set(EXPECTED_MCP_TOOLS)

    raw_text = json.dumps(card, ensure_ascii=False)
    for forbidden in (
        user_email,
        canary_token,
        canary_email,
        "PRIVATE_USER_GOAL_NEVER_EXPOSED",
        "@example.com",
        "password",
    ):
        assert forbidden not in raw_text, f"Sensitive leak in A2A agent card: {forbidden!r}"


def test_mcp_auth_and_security_fail_closed(
    mcp_client: tuple[TestClient, list[str]],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """POST /mcp enforces fail-closed auth across initialize, tools/list, and tools/call."""

    client, emails = mcp_client
    monkeypatch.delenv("GOALROUTE_MCP_TOKEN", raising=False)
    monkeypatch.delenv("MCP_ACCESS_TOKEN", raising=False)
    monkeypatch.delenv("GOALROUTE_MCP_USER_EMAIL", raising=False)
    monkeypatch.delenv("MCP_USER_EMAIL", raising=False)

    # 1. Unauthenticated requests MUST be rejected (401) for all core MCP methods.
    for method, params in (
        ("initialize", {"protocolVersion": "2025-03-26"}),
        ("tools/list", {}),
        ("tools/call", {"name": "get_today_focus", "arguments": {}}),
    ):
        unauth = _mcp_rpc(client, method, params)
        assert unauth.status_code == 401, f"Expected 401 for unauth {method}, got {unauth.status_code}"
        assert unauth.json()["error"]["code"] == "MCP_AUTH_REQUIRED"

    # 2. Invalid / malformed / empty token headers MUST be rejected (401).
    bad_header_cases = [
        {"X-MCP-Token": "invalid-nonexistent-token"},
        {"X-MCP-Token": "   "},
        {"Authorization": "Bearer invalid-nonexistent-token"},
        {"Authorization": "Bearer "},
        {"Authorization": "Basic dXNlcjpwYXNz"},
        {"X-MCP-Token": "token-a", "Authorization": "Bearer token-b"},
    ]
    for bad_hdrs in bad_header_cases:
        resp = _mcp_rpc(client, "tools/list", {}, req_headers=bad_hdrs)
        assert resp.status_code == 401, f"Expected 401 for {bad_hdrs!r}, got {resp.status_code}"
        assert resp.json()["error"]["code"] == "MCP_AUTH_REQUIRED"

    # Register a real user and grab the raw session token from cookie.
    user_email = register(client, emails, prefix="mcp-auth")
    session_token = client.cookies.get(SESSION_COOKIE)
    assert session_token, "Expected session cookie after register"
    create_goal(client, title="MCP_AUTH_OWNED_GOAL")

    # 3. Session cookie WITHOUT CSRF token -> 403.
    no_csrf = _mcp_rpc(client, "initialize", {})
    assert no_csrf.status_code == 403, no_csrf.text
    assert no_csrf.json()["error"]["code"] == "CSRF_TOKEN_INVALID"

    # 4. Session cookie WITH invalid X-MCP-Token MUST fail closed (401, no cookie fallback).
    bad_token_with_cookie = _mcp_rpc(
        client,
        "tools/list",
        {},
        req_headers={**headers(client), "X-MCP-Token": "wrong-token-despite-cookie"},
    )
    assert bad_token_with_cookie.status_code == 401
    assert bad_token_with_cookie.json()["error"]["code"] == "MCP_AUTH_REQUIRED"

    # 5. Valid Session Cookie + CSRF succeeds!
    cookie_ok = _mcp_rpc(
        client,
        "tools/call",
        {"name": "get_today_focus", "arguments": {}},
        req_headers=headers(client),
    )
    assert cookie_ok.status_code == 200, cookie_ok.text
    cookie_payload = cookie_ok.json()["result"]["structuredContent"]
    assert any(g["title"] == "MCP_AUTH_OWNED_GOAL" for g in cookie_payload["activeGoals"])

    # 6. Fresh cookie-less client using real session token via X-MCP-Token AND Authorization: Bearer succeeds!
    token_client = TestClient(client.app)
    try:
        x_token_ok = _mcp_rpc(
            token_client,
            "tools/call",
            {"name": "get_today_focus", "arguments": {}},
            req_headers={"X-MCP-Token": session_token},
        )
        assert x_token_ok.status_code == 200, x_token_ok.text
        assert any(
            g["title"] == "MCP_AUTH_OWNED_GOAL"
            for g in x_token_ok.json()["result"]["structuredContent"]["activeGoals"]
        )

        bearer_ok = _mcp_rpc(
            token_client,
            "tools/list",
            {},
            req_headers={"Authorization": f"Bearer {session_token}"},
        )
        assert bearer_ok.status_code == 200, bearer_ok.text
        assert len(bearer_ok.json()["result"]["tools"]) == 5

        # 7. Configured env GOALROUTE_MCP_TOKEN succeeds via X-MCP-Token and Bearer when email resolves user.
        env_token_val = f"mcp-env-{uuid.uuid4().hex}"
        monkeypatch.setenv("GOALROUTE_MCP_TOKEN", env_token_val)

        # Without email configured or passed -> fail closed (401).
        missing_email = _mcp_rpc(
            token_client,
            "initialize",
            {},
            req_headers={"X-MCP-Token": env_token_val},
        )
        assert missing_email.status_code == 401

        # With X-MCP-User-Email header -> succeeds!
        env_header_ok = _mcp_rpc(
            token_client,
            "tools/call",
            {"name": "get_today_focus", "arguments": {}},
            req_headers={"X-MCP-Token": env_token_val, "X-MCP-User-Email": user_email},
        )
        assert env_header_ok.status_code == 200, env_header_ok.text
        assert any(
            g["title"] == "MCP_AUTH_OWNED_GOAL"
            for g in env_header_ok.json()["result"]["structuredContent"]["activeGoals"]
        )

        # With GOALROUTE_MCP_USER_EMAIL env var + Authorization: Bearer -> succeeds!
        monkeypatch.setenv("GOALROUTE_MCP_USER_EMAIL", user_email)
        env_bearer_ok = _mcp_rpc(
            token_client,
            "initialize",
            {},
            req_headers={"Authorization": f"Bearer {env_token_val}"},
        )
        assert env_bearer_ok.status_code == 200, env_bearer_ok.text

        # Unknown user email with valid env token -> fail closed (401).
        unknown_email = _mcp_rpc(
            token_client,
            "initialize",
            {},
            req_headers={
                "X-MCP-Token": env_token_val,
                "X-MCP-User-Email": "nobody-registered@example.com",
            },
        )
        assert unknown_email.status_code == 401

        # 8. After logout, the revoked AuthSession token MUST be rejected (401).
        monkeypatch.delenv("GOALROUTE_MCP_TOKEN", raising=False)
        monkeypatch.delenv("GOALROUTE_MCP_USER_EMAIL", raising=False)
        logout_resp = client.post("/api/v1/auth/logout", headers=headers(client))
        assert logout_resp.status_code == 204
        revoked_resp = _mcp_rpc(
            token_client,
            "tools/list",
            {},
            req_headers={"X-MCP-Token": session_token},
        )
        assert revoked_resp.status_code == 401
        assert revoked_resp.json()["error"]["code"] == "MCP_AUTH_REQUIRED"
    finally:
        token_client.close()


def test_mcp_jsonrpc_protocol_and_all_five_tools_end_to_end(
    mcp_client: tuple[TestClient, list[str]],
) -> None:
    """JSON-RPC 2.0 handshake, tools/list, and all 5 real tools uphold Proposal-then-Confirm invariants."""

    client, emails = mcp_client
    register(client, emails, prefix="mcp-tools")
    seeded = _seed_user_execution_state(
        client,
        goal_title="MCP 神经符号规划演练",
        blocked_task_title="MCP_BLOCKED_求解器边界调试",
    )
    goal_id = seeded["goalId"]
    completed_task_id = seeded["completedTaskId"]
    blocked_task_id = seeded["blockedTaskId"]
    version_before = seeded["sourceVersion"]
    tasks_before = seeded["tasks"]

    session_token = client.cookies.get(SESSION_COOKIE)
    assert session_token
    auth_hdrs = {"X-MCP-Token": session_token}

    # --- 1. JSON-RPC 2.0 initialize, version negotiation, ping, notifications, error codes ---
    init_resp = _mcp_rpc(
        client,
        "initialize",
        {"protocolVersion": "2024-11-05"},
        req_id="init-1",
        req_headers=auth_hdrs,
    )
    assert init_resp.status_code == 200, init_resp.text
    init_body = init_resp.json()
    _assert_strict_camel_case(init_body)
    assert init_body["jsonrpc"] == "2.0"
    assert init_body["id"] == "init-1"
    init_res = init_body["result"]
    assert init_res["protocolVersion"] == "2024-11-05"
    assert init_res["capabilities"]["tools"]["listChanged"] is False
    assert init_res["serverInfo"] == {"name": "goalroute-mcp", "version": "3.0.0"}

    ping_resp = _mcp_rpc(client, "ping", {}, req_id=2, req_headers=auth_hdrs)
    assert ping_resp.status_code == 200
    assert ping_resp.json()["result"] == {}

    notif_resp = _mcp_rpc(
        client, "notifications/initialized", {}, req_id=3, req_headers=auth_hdrs
    )
    assert notif_resp.status_code == 200
    assert notif_resp.json()["result"] == {}

    parse_err = client.post(
        "/mcp",
        content="{bad json",
        headers={**auth_hdrs, "Content-Type": "application/json"},
    )
    assert parse_err.status_code == 200
    assert parse_err.json()["error"]["code"] == -32700

    method_err = _mcp_rpc(client, "nonexistent/method", {}, req_id=4, req_headers=auth_hdrs)
    assert method_err.status_code == 200
    assert method_err.json()["error"]["code"] == -32601

    tool_err = _mcp_rpc(
        client,
        "tools/call",
        {"name": "unknown_tool_xyz", "arguments": {}},
        req_id=5,
        req_headers=auth_hdrs,
    )
    assert tool_err.status_code == 200
    assert tool_err.json()["error"]["code"] == -32602

    # --- 2. tools/list returns all 5 required tools ---
    list_resp = _mcp_rpc(client, "tools/list", {}, req_id=10, req_headers=auth_hdrs)
    assert list_resp.status_code == 200, list_resp.text
    list_body = list_resp.json()
    _assert_strict_camel_case(list_body)
    tools = list_body["result"]["tools"]
    assert [t["name"] for t in tools] == list(EXPECTED_MCP_TOOLS)
    for tool_desc in tools:
        assert tool_desc["description"]
        assert tool_desc["inputSchema"]["type"] == "object"
        assert tool_desc["annotations"]["destructiveHint"] is False

    # --- 3. Tool 3: list_patrol_alerts (force=True runs real patrol on BLOCKED task) ---
    patrol_resp = _mcp_rpc(
        client,
        "tools/call",
        {"name": "list_patrol_alerts", "arguments": {"tick": True, "force": True}},
        req_id=11,
        req_headers=auth_hdrs,
    )
    assert patrol_resp.status_code == 200, patrol_resp.text
    patrol_res = patrol_resp.json()["result"]
    _assert_strict_camel_case(patrol_res)
    assert patrol_res["isError"] is False
    patrol_data = patrol_res["structuredContent"]
    assert json.loads(patrol_res["content"][0]["text"]) == patrol_data
    assert patrol_data["ranTick"] is True
    assert patrol_data["openCount"] >= 1
    assert any(
        item["ruleCode"] == "BLOCKED_CASCADE" and item["goalId"] == goal_id
        for item in patrol_data["items"]
    )

    # --- 4. Tool 1: get_today_focus ---
    focus_resp = _mcp_rpc(
        client,
        "tools/call",
        {"name": "get_today_focus", "arguments": {"goalId": goal_id}},
        req_id=12,
        req_headers=auth_hdrs,
    )
    assert focus_resp.status_code == 200, focus_resp.text
    focus_res = focus_resp.json()["result"]
    _assert_strict_camel_case(focus_res)
    assert focus_res["isError"] is False
    focus_data = focus_res["structuredContent"]
    assert focus_data["activeGoalCount"] == 1
    assert focus_data["activeGoals"][0]["goalId"] == goal_id
    assert focus_data["openPatrolAlertCount"] >= 1
    assert any(
        t["taskId"] == blocked_task_id and t["title"] == "MCP_BLOCKED_求解器边界调试"
        for t in focus_data["focusTasks"]
    )

    # --- 5. Tool 2: get_cognitive_profile ---
    profile_resp = _mcp_rpc(
        client,
        "tools/call",
        {"name": "get_cognitive_profile", "arguments": {}},
        req_id=13,
        req_headers=auth_hdrs,
    )
    assert profile_resp.status_code == 200, profile_resp.text
    profile_res = profile_resp.json()["result"]
    _assert_strict_camel_case(profile_res)
    assert profile_res["isError"] is False
    profile_data = profile_res["structuredContent"]
    assert profile_data["sampleCount"] >= 1
    assert isinstance(profile_data["optimismRatio"], (int, float))
    assert profile_data["optimismRatio"] > 1.0
    assert len(profile_data["energyCurve24h"]) == 24
    assert isinstance(profile_data["goldenWindows"], list) and len(profile_data["goldenWindows"]) >= 1
    assert any(
        c["taskId"] == blocked_task_id for c in profile_data["frictionCandidates"]
    )

    # --- 6. Tool 4a: simulate_replan (read-only: createProposal=False) ---
    proposals_before_sim = client.get(
        f"/api/v1/goals/{goal_id}/proposals", headers=headers(client)
    ).json()
    sim_ro_resp = _mcp_rpc(
        client,
        "tools/call",
        {
            "name": "simulate_replan",
            "arguments": {
                "goalId": goal_id,
                "weeklyAvailableMinutes": 720,
                "dailyCapMinutes": 360,
                "deadlineShiftDays": 7,
                "applyCognitiveCalibration": True,
                "createProposal": False,
            },
        },
        req_id=14,
        req_headers=auth_hdrs,
    )
    assert sim_ro_resp.status_code == 200, sim_ro_resp.text
    sim_ro_res = sim_ro_resp.json()["result"]
    _assert_strict_camel_case(sim_ro_res)
    assert sim_ro_res["isError"] is False
    sim_ro_data = sim_ro_res["structuredContent"]
    assert sim_ro_data["goalId"] == goal_id
    assert sim_ro_data["solverStatus"] in ("OPTIMAL", "FEASIBLE")
    assert len(sim_ro_data["variants"]) >= 1
    assert sim_ro_data["proposalCreated"] is False
    assert sim_ro_data["proposalId"] is None
    assert (
        len(client.get(f"/api/v1/goals/{goal_id}/proposals", headers=headers(client)).json())
        == len(proposals_before_sim)
    )
    assert stats(client, goal_id)["sourceVersion"] == version_before
    assert detail(client, goal_id)["tasks"] == tasks_before

    # --- 7. Tool 4b: simulate_replan (createProposal=True -> PENDING_REVIEW, zero direct mutation) ---
    sim_stage_resp = _mcp_rpc(
        client,
        "tools/call",
        {
            "name": "simulate_replan",
            "arguments": {
                "goalId": goal_id,
                "weeklyAvailableMinutes": 720,
                "dailyCapMinutes": 360,
                "deadlineShiftDays": 7,
                "applyCognitiveCalibration": True,
                "createProposal": True,
                "variantKey": "balanced",
            },
        },
        req_id=15,
        req_headers=auth_hdrs,
    )
    assert sim_stage_resp.status_code == 200, sim_stage_resp.text
    sim_stage_res = sim_stage_resp.json()["result"]
    _assert_strict_camel_case(sim_stage_res)
    assert sim_stage_res["isError"] is False
    sim_stage_data = sim_stage_res["structuredContent"]
    assert sim_stage_data["proposalCreated"] is True
    assert sim_stage_data["proposalStatus"] == "PENDING_REVIEW"
    replan_proposal_id = sim_stage_data["proposalId"]
    assert replan_proposal_id

    replan_prop = client.get(
        f"/api/v1/proposals/{replan_proposal_id}", headers=headers(client)
    )
    assert replan_prop.status_code == 200, replan_prop.text
    replan_prop_data = replan_prop.json()
    assert replan_prop_data["status"] == "PENDING_REVIEW"
    completed_diff = next(
        d for d in replan_prop_data["diffs"] if d.get("targetId") == completed_task_id
    )
    assert completed_diff["operation"] == "KEEP"

    # HARD INVARIANT: ZERO direct mutation to goals.revision or tasks!
    assert stats(client, goal_id)["sourceVersion"] == version_before
    assert detail(client, goal_id)["tasks"] == tasks_before

    # --- 8. Tool 5: create_friction_break_proposal (PENDING_REVIEW, zero direct mutation) ---
    friction_resp = _mcp_rpc(
        client,
        "tools/call",
        {
            "name": "create_friction_break_proposal",
            "arguments": {
                "taskId": blocked_task_id,
                "reason": "求解器边界约束一直无法收敛，需要5分钟破冰微步。",
            },
        },
        req_id=16,
        req_headers=auth_hdrs,
    )
    assert friction_resp.status_code == 200, friction_resp.text
    friction_res = friction_resp.json()["result"]
    _assert_strict_camel_case(friction_res)
    assert friction_res["isError"] is False
    friction_data = friction_res["structuredContent"]
    assert friction_data["taskId"] == blocked_task_id
    assert friction_data["goalId"] == goal_id
    assert friction_data["diagnosis"]
    assert len(friction_data["microSteps"]) == 3
    assert friction_data["microSteps"][0]["plannedMinutes"] == 5
    assert friction_data["proposalStatus"] == "PENDING_REVIEW"
    friction_proposal_id = friction_data["proposalId"]
    assert friction_proposal_id

    friction_prop = client.get(
        f"/api/v1/proposals/{friction_proposal_id}", headers=headers(client)
    )
    assert friction_prop.status_code == 200, friction_prop.text
    assert friction_prop.json()["status"] == "PENDING_REVIEW"

    # HARD INVARIANT: ZERO direct mutation to goals.revision or tasks!
    assert stats(client, goal_id)["sourceVersion"] == version_before
    assert detail(client, goal_id)["tasks"] == tasks_before

    # Attempting friction_break on a COMPLETED task returns clean MCP error with no mutation.
    completed_break = _mcp_rpc(
        client,
        "tools/call",
        {"name": "create_friction_break_proposal", "arguments": {"taskId": completed_task_id}},
        req_id=17,
        req_headers=auth_hdrs,
    )
    assert completed_break.status_code == 200
    assert completed_break.json()["result"]["isError"] is True
    assert stats(client, goal_id)["sourceVersion"] == version_before
    assert detail(client, goal_id)["tasks"] == tasks_before


def test_mcp_cross_user_isolation_zero_leakage(
    mcp_client: tuple[TestClient, list[str]],
) -> None:
    """User B calling any MCP tool against User A's resources gets 404/isolated output with zero leakage."""

    client_a, emails = mcp_client
    register(client_a, emails, prefix="mcp-iso-alice")
    alice = _seed_user_execution_state(
        client_a,
        goal_title="ALICE_SECRET_THESIS_GOAL",
        blocked_task_title="ALICE_SECRET_BLOCKED_TASK",
    )
    alice_token = client_a.cookies.get(SESSION_COOKIE)
    assert alice_token
    # Trigger Alice's patrol alerts so Alice has real OPEN alerts in DB.
    alice_patrol = _mcp_rpc(
        client_a,
        "tools/call",
        {"name": "list_patrol_alerts", "arguments": {"tick": True, "force": True}},
        req_headers={"X-MCP-Token": alice_token},
    )
    assert alice_patrol.status_code == 200
    assert alice_patrol.json()["result"]["structuredContent"]["openCount"] >= 1
    alice_proposals_before = len(
        client_a.get(
            f"/api/v1/goals/{alice['goalId']}/proposals", headers=headers(client_a)
        ).json()
    )

    client_b = TestClient(client_a.app)
    try:
        register(client_b, emails, prefix="mcp-iso-bob")
        bob = _seed_user_execution_state(
            client_b,
            goal_title="BOB_OWNED_ML_GOAL",
            blocked_task_title="BOB_OWNED_BLOCKED_TASK",
        )
        bob_token = client_b.cookies.get(SESSION_COOKIE)
        assert bob_token
        bob_hdrs = {"X-MCP-Token": bob_token}

        # 1. Bob calling simulate_replan (read-only & createProposal=True) on Alice's goalId -> 404 error.
        for stage_flag in (False, True):
            sim_steal = _mcp_rpc(
                client_b,
                "tools/call",
                {
                    "name": "simulate_replan",
                    "arguments": {
                        "goalId": alice["goalId"],
                        "createProposal": stage_flag,
                    },
                },
                req_headers=bob_hdrs,
            )
            assert sim_steal.status_code == 200
            sim_res = sim_steal.json()["result"]
            assert sim_res["isError"] is True
            assert sim_res["structuredContent"]["error"]["statusCode"] == 404
            assert sim_res["structuredContent"]["error"]["code"] == "RESOURCE_NOT_FOUND"
            assert "ALICE_SECRET" not in json.dumps(sim_res, ensure_ascii=False)

        # 2. Bob calling create_friction_break_proposal on Alice's taskId -> 404 error.
        break_steal = _mcp_rpc(
            client_b,
            "tools/call",
            {
                "name": "create_friction_break_proposal",
                "arguments": {"taskId": alice["blockedTaskId"]},
            },
            req_headers=bob_hdrs,
        )
        assert break_steal.status_code == 200
        break_res = break_steal.json()["result"]
        assert break_res["isError"] is True
        assert break_res["structuredContent"]["error"]["statusCode"] == 404
        assert break_res["structuredContent"]["error"]["code"] == "RESOURCE_NOT_FOUND"
        assert "ALICE_SECRET" not in json.dumps(break_res, ensure_ascii=False)

        # 3. Bob calling get_today_focus on Alice's goalId -> 404 error.
        focus_steal = _mcp_rpc(
            client_b,
            "tools/call",
            {"name": "get_today_focus", "arguments": {"goalId": alice["goalId"]}},
            req_headers=bob_hdrs,
        )
        assert focus_steal.status_code == 200
        focus_steal_res = focus_steal.json()["result"]
        assert focus_steal_res["isError"] is True
        assert focus_steal_res["structuredContent"]["error"]["statusCode"] == 404

        # 4. Bob calling unscoped get_today_focus, list_patrol_alerts, and get_cognitive_profile
        #    sees ONLY Bob's data and ZERO Alice data.
        bob_focus = _mcp_rpc(
            client_b,
            "tools/call",
            {"name": "get_today_focus", "arguments": {}},
            req_headers=bob_hdrs,
        ).json()["result"]["structuredContent"]
        bob_focus_raw = json.dumps(bob_focus, ensure_ascii=False)
        assert bob["goalId"] in bob_focus_raw
        assert "BOB_OWNED_BLOCKED_TASK" in bob_focus_raw
        assert alice["goalId"] not in bob_focus_raw
        assert "ALICE_SECRET" not in bob_focus_raw

        bob_patrol = _mcp_rpc(
            client_b,
            "tools/call",
            {"name": "list_patrol_alerts", "arguments": {"tick": True, "force": True}},
            req_headers=bob_hdrs,
        ).json()["result"]["structuredContent"]
        bob_patrol_raw = json.dumps(bob_patrol, ensure_ascii=False)
        assert bob_patrol["openCount"] >= 1
        assert bob["goalId"] in bob_patrol_raw
        assert alice["goalId"] not in bob_patrol_raw
        assert "ALICE_SECRET" not in bob_patrol_raw

        bob_profile = _mcp_rpc(
            client_b,
            "tools/call",
            {"name": "get_cognitive_profile", "arguments": {}},
            req_headers=bob_hdrs,
        ).json()["result"]["structuredContent"]
        bob_profile_raw = json.dumps(bob_profile, ensure_ascii=False)
        assert alice["goalId"] not in bob_profile_raw
        assert alice["blockedTaskId"] not in bob_profile_raw
        assert "ALICE_SECRET" not in bob_profile_raw

        # Verify Alice's proposals and state were completely untouched.
        assert (
            len(
                client_a.get(
                    f"/api/v1/goals/{alice['goalId']}/proposals", headers=headers(client_a)
                ).json()
            )
            == alice_proposals_before
        )
        assert stats(client_a, alice["goalId"])["sourceVersion"] == alice["sourceVersion"]
    finally:
        client_b.close()


def test_mcp_manifest_auth_camel_case_tools_and_safe_client_snippets(
    mcp_client: tuple[TestClient, list[str]],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """GET /api/v1/integrations/mcp/manifest requires auth, returns strict camelCase, 5 tools & safe snippets."""

    client, emails = mcp_client
    canary_env_val = f"mcp-manifest-canary-{uuid.uuid4().hex}"
    monkeypatch.setenv("GOALROUTE_MCP_TOKEN", canary_env_val)

    # Unauthenticated -> 401.
    unauth = client.get("/api/v1/integrations/mcp/manifest")
    assert unauth.status_code == 401

    register(client, emails, prefix="mcp-manifest")
    session_token = client.cookies.get(SESSION_COOKIE) or ""

    resp = client.get("/api/v1/integrations/mcp/manifest", headers=headers(client))
    assert resp.status_code == 200, resp.text
    manifest = resp.json()
    _assert_strict_camel_case(manifest)

    assert manifest["protocol"] == "mcp"
    assert manifest["status"] == "active"
    assert manifest["endpoint"] == "/mcp"
    assert manifest["a2aCardUrl"] == "/.well-known/agent.json"
    assert manifest["toolCount"] == 5
    assert [t["name"] for t in manifest["tools"]] == list(EXPECTED_MCP_TOOLS)
    assert all(t["mutatesDirectly"] is False for t in manifest["tools"])

    snippets = manifest["clientSnippets"]
    assert set(snippets.keys()) == {"cursor", "claudeDesktop", "openclaw"}
    for client_key, raw_snippet in snippets.items():
        parsed = json.loads(raw_snippet)
        assert isinstance(parsed, dict), f"Snippet {client_key} must parse to JSON object"
        assert "/mcp" in raw_snippet
        assert "X-MCP-Token" in raw_snippet
        assert "<YOUR_GOALROUTE_MCP_TOKEN>" in raw_snippet

    manifest_raw = json.dumps(manifest, ensure_ascii=False)
    assert canary_env_val not in manifest_raw
    if session_token:
        assert session_token not in manifest_raw


def test_heartbeat_dispatch_to_wechat_flow_isolation_and_read_only_invariant(
    mcp_client: tuple[TestClient, list[str]],
) -> None:
    """POST /api/v1/channels/heartbeat/dispatch runs real patrol+cognitive brief, pushes to WeChat, isolates users, and never mutates goals/tasks."""

    client_a, emails = mcp_client

    # 1. Auth & CSRF guards.
    assert client_a.post("/api/v1/channels/heartbeat/dispatch", json={}).status_code == 401

    register(client_a, emails, prefix="hb-alice")
    assert client_a.post("/api/v1/channels/heartbeat/dispatch", json={}).status_code == 403

    alice = _seed_user_execution_state(
        client_a,
        goal_title="ALICE_HEARTBEAT_论文冲刺目标",
        blocked_task_title="ALICE_HEARTBEAT_受阻实验任务",
    )
    alice_goal_id = alice["goalId"]
    version_before = alice["sourceVersion"]
    tasks_before = alice["tasks"]

    # 2. Authenticated dispatch with omitted body runs real patrol + cognitive profile.
    hb_resp = client_a.post(
        "/api/v1/channels/heartbeat/dispatch",
        headers=headers(client_a),
    )
    assert hb_resp.status_code == 200, hb_resp.text
    hb_data = hb_resp.json()
    _assert_strict_camel_case(hb_data)
    assert set(hb_data.keys()) == {"dispatched", "alertCount", "wechatMessage", "brief"}
    assert hb_data["dispatched"] is True
    assert hb_data["alertCount"] >= 1
    assert isinstance(hb_data["brief"], str) and hb_data["brief"].strip()

    msg = hb_data["wechatMessage"]
    assert set(msg.keys()) == {"id", "direction", "text", "proposalId", "createdAt"}
    assert msg["id"]
    assert msg["direction"] == "out"
    assert msg["text"] == hb_data["brief"]
    assert msg["proposalId"] is None
    assert msg["createdAt"]

    # Grounded in real patrol alert + cognitive profile + actionable WeChat guidance.
    brief = hb_data["brief"]
    assert "ALICE_HEARTBEAT_受阻实验任务" in brief or "ALICE_HEARTBEAT_论文冲刺目标" in brief
    assert "估时偏差系数" in brief or "黄金专注时段" in brief
    assert "确认执行" in brief

    # 3. GET /api/v1/channels/wechat/status IMMEDIATELY contains that outbound message.
    status_a = client_a.get("/api/v1/channels/wechat/status", headers=headers(client_a))
    assert status_a.status_code == 200, status_a.text
    status_a_data = status_a.json()
    _assert_strict_camel_case(status_a_data)
    matching_msgs = [
        m for m in status_a_data["recentMessages"] if m["id"] == msg["id"]
    ]
    assert len(matching_msgs) == 1
    assert matching_msgs[0]["direction"] == "out"
    assert matching_msgs[0]["text"] == hb_data["brief"]
    assert matching_msgs[0]["proposalId"] is None

    # 4. Scoped goalId dispatch also works and appends a new outbound message.
    hb_scoped = client_a.post(
        "/api/v1/channels/heartbeat/dispatch",
        json={"goalId": alice_goal_id, "forceTick": True},
        headers=headers(client_a),
    )
    assert hb_scoped.status_code == 200, hb_scoped.text
    hb_scoped_data = hb_scoped.json()
    _assert_strict_camel_case(hb_scoped_data)
    assert hb_scoped_data["dispatched"] is True
    assert hb_scoped_data["alertCount"] >= 1
    assert hb_scoped_data["wechatMessage"]["id"] != msg["id"]

    # HARD INVARIANT: heartbeat/dispatch NEVER mutates goals.revision or tasks!
    assert stats(client_a, alice_goal_id)["sourceVersion"] == version_before
    assert detail(client_a, alice_goal_id)["tasks"] == tasks_before

    # 5. Cross-user isolation for WeChat status & heartbeat dispatch.
    client_b = TestClient(client_a.app)
    try:
        register(client_b, emails, prefix="hb-bob")
        bob = _seed_user_execution_state(
            client_b,
            goal_title="BOB_HEARTBEAT_独立目标",
            blocked_task_title="BOB_HEARTBEAT_独立受阻任务",
        )

        # Bob's WeChat status NEVER contains Alice's heartbeat briefing.
        bob_status_before = client_b.get(
            "/api/v1/channels/wechat/status", headers=headers(client_b)
        )
        assert bob_status_before.status_code == 200
        assert bob_status_before.json()["recentMessages"] == []

        # Bob passing Alice's goalId -> 404 RESOURCE_NOT_FOUND.
        bob_foreign = client_b.post(
            "/api/v1/channels/heartbeat/dispatch",
            json={"goalId": alice_goal_id},
            headers=headers(client_b),
        )
        assert bob_foreign.status_code == 404, bob_foreign.text
        assert bob_foreign.json()["error"]["code"] == "RESOURCE_NOT_FOUND"

        # Bob's own heartbeat dispatch contains ONLY Bob's context, ZERO Alice strings.
        bob_hb = client_b.post(
            "/api/v1/channels/heartbeat/dispatch",
            json={},
            headers=headers(client_b),
        )
        assert bob_hb.status_code == 200, bob_hb.text
        bob_hb_data = bob_hb.json()
        _assert_strict_camel_case(bob_hb_data)
        assert bob_hb_data["dispatched"] is True
        assert "ALICE_HEARTBEAT" not in bob_hb_data["brief"]
        assert (
            "BOB_HEARTBEAT_独立受阻任务" in bob_hb_data["brief"]
            or "BOB_HEARTBEAT_独立目标" in bob_hb_data["brief"]
        )

        bob_status_after = client_b.get(
            "/api/v1/channels/wechat/status", headers=headers(client_b)
        ).json()
        bob_status_raw = json.dumps(bob_status_after, ensure_ascii=False)
        assert bob_hb_data["wechatMessage"]["id"] in bob_status_raw
        assert "ALICE_HEARTBEAT" not in bob_status_raw
        assert stats(client_b, bob["goalId"])["sourceVersion"] == bob["sourceVersion"]
        assert detail(client_b, bob["goalId"])["tasks"] == bob["tasks"]
    finally:
        client_b.close()
