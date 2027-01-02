"""B3 Round 4 comprehensive functional + adversarial security tests for Open MCP, PAT & Mobile Quick-Capture.

Contract coverage (§6.3, §7.1, §7.2, §7.3):
- Round 1 (Functional):
  1. PAT CRUD (POST 201 one-time gr_pat_..., exact SHA-256 DB storage, GET never leaks secrets, DELETE 204 soft-revoke)
  2. POST /mcp upgraded auth (Cookie+CSRF, Authorization: Bearer gr_pat_..., X-MCP-Token: gr_pat_..., lastUsedAt updates)
     + get_today_focus returning ALL 3+ active goals (activeGoalCount == 3, every goalId present)
  3. GET /api/v1/integrations/mcp/manifest & GET /.well-known/agent.json port preservation (:8080)
     across Origin, X-Forwarded-Proto + X-Forwarded-Host, and Host headers
  4. POST /api/v1/integrations/mobile/quick-capture (Cookie+CSRF & PAT mobile_shortcut/all,
     multi-item parsedTasks, idempotent deduplication, HARD INVARIANT: 0 execution_logs writes & 0 goals.revision bump)
  5. External MCP Server CRUD + Fernet at-rest encryption + mock transport discover (tools/list) & call (tools/call)
- Round 2 (Adversarial Security Gauntlet):
  6. Auth & scope attacks: forged PAT, revoked PAT, wrong-scope PATs (calendar_ics/mobile_shortcut/mcp),
     conflicting headers, fail-closed without cookie fallback
  7. Complete cross-user 404 RESOURCE_NOT_FOUND isolation across every Open MCP, PAT, Mobile Capture & /mcp endpoint
  8. SSRF attack suite: 169.254.169.254, 10.x, 172.16.x, 192.168.x, 127.0.0.1, ::1, IPv4-mapped IPv6,
     obfuscated decimal/hex IPv4, localhost:5432, backend:5432, metadata hostnames, file://, ftp://,
     userinfo URLs, DNS rebinding (on create & pre-egress), HTTP 302 redirect tricks, reserved auth headers
     + explicit self-loop allowlist (http://localhost:8000/mcp, http://backend:8000/mcp)
  9. Resilience / Never-500 suite: TimeoutException, ConnectError, HTTP 502/500/401, non-JSON HTML,
     malformed JSON-RPC, JSON-RPC error object, >1MB response bomb on BOTH discover and call
"""

from __future__ import annotations

import hashlib
import json
import uuid
from collections.abc import Iterator
from typing import Any

import httpx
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
    stats,
)


def _assert_strict_camel_case(value: Any, path: str = "$") -> None:
    """Recursively verify every JSON object key is camelCase (no snake_case or PascalCase)."""

    if isinstance(value, dict):
        for key, item in value.items():
            assert isinstance(key, str), f"Non-string key at {path}: {key!r}"
            assert "_" not in key, f"snake_case key leak at {path}.{key}"
            assert not key[0].isupper(), f"PascalCase key leak at {path}.{key}"
            _assert_strict_camel_case(item, f"{path}.{key}")
    elif isinstance(value, list):
        for idx, item in enumerate(value):
            _assert_strict_camel_case(item, f"{path}[{idx}]")


def _cleanup_open_mcp_rows(app: Any, emails: list[str]) -> None:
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
                "external_mcp_servers",
                "personal_access_tokens",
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


def _public_dns_resolver(hostname: str, port: int) -> list[str]:
    del hostname, port
    return ["93.184.216.34"]


@pytest.fixture()
def open_mcp_client() -> Iterator[tuple[TestClient, list[str]]]:
    require_database()
    app = create_app(Settings.from_env())
    emails: list[str] = []
    with TestClient(app) as client:
        try:
            yield client, emails
        finally:
            if hasattr(app.state, "open_mcp_transport"):
                delattr(app.state, "open_mcp_transport")
            if hasattr(app.state, "open_mcp_client_factory"):
                delattr(app.state, "open_mcp_client_factory")
            if hasattr(app.state, "open_mcp_resolver"):
                delattr(app.state, "open_mcp_resolver")
            _cleanup_open_mcp_rows(app, emails)


def _confirmed_goal(client: TestClient, *, title: str) -> tuple[str, str]:
    goal = create_goal(client, title=title)
    goal_id = goal["goalId"]
    prop = create_proposal(client, goal_id, mode="INITIAL")
    conf = confirm(client, prop)
    assert conf.status_code == 200, conf.text
    return goal_id, stats(client, goal_id)["sourceVersion"]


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


# ===========================================================================
# HARDENING ROUND 1: Full Functional Coverage
# ===========================================================================


def test_pat_crud_sha256_db_storage_no_leak_and_revoke(
    open_mcp_client: tuple[TestClient, list[str]],
) -> None:
    """PAT create returns one-time gr_pat_..., DB stores exact SHA-256 hex digest, GET never leaks secrets, DELETE revokes."""

    client, emails = open_mcp_client
    app_any: Any = client.app

    # 1. Auth guards (401 unauthenticated).
    assert client.get("/api/v1/integrations/tokens").status_code == 401
    assert (
        client.post("/api/v1/integrations/tokens", json={"name": "NoAuth", "scope": "all"}).status_code
        == 401
    )
    assert client.delete("/api/v1/integrations/tokens/tok_missing").status_code == 401

    register(client, emails, prefix="pat-crud")

    # 2. CSRF guards (403 without X-XSRF-TOKEN).
    assert (
        client.post("/api/v1/integrations/tokens", json={"name": "NoCsrf", "scope": "all"}).status_code
        == 403
    )
    assert client.delete("/api/v1/integrations/tokens/tok_missing").status_code == 403

    # 3. Create PAT (201) -> returns one-time plainToken starting with gr_pat_ (len >= 40).
    create_resp = client.post(
        "/api/v1/integrations/tokens",
        json={"name": "我的 Cursor 专属令牌", "scope": "mcp"},
        headers=headers(client),
    )
    assert create_resp.status_code == 201, create_resp.text
    created = create_resp.json()
    _assert_strict_camel_case(created)
    assert set(created.keys()) == {
        "tokenId",
        "name",
        "scope",
        "tokenPrefix",
        "lastUsedAt",
        "createdAt",
        "plainToken",
    }
    plain_token = created["plainToken"]
    assert isinstance(plain_token, str)
    assert plain_token.startswith("gr_pat_")
    assert len(plain_token) >= 40
    assert created["tokenPrefix"] == plain_token[: len(created["tokenPrefix"])]
    assert len(created["tokenPrefix"]) < len(plain_token)
    assert created["scope"] == "mcp"
    assert created["lastUsedAt"] is None

    # 4. Assert exact SHA-256 hex digest directly against PostgreSQL.
    expected_sha256 = hashlib.sha256(plain_token.encode("utf-8")).hexdigest()
    with session_scope(app_any.state.session_factory) as session:
        row = session.execute(
            text(
                "SELECT token_prefix, token_hash, scope, revoked_at, last_used_at "
                "FROM personal_access_tokens WHERE public_id = :pid"
            ),
            {"pid": created["tokenId"]},
        ).one()
        db_prefix, db_hash, db_scope, db_revoked_at, db_last_used_at = row
        assert db_hash == expected_sha256
        assert db_hash != plain_token
        assert plain_token not in db_prefix
        assert db_scope == "mcp"
        assert db_revoked_at is None
        assert db_last_used_at is None

    # 5. GET /api/v1/integrations/tokens NEVER leaks plainToken or tokenHash.
    list_resp = client.get("/api/v1/integrations/tokens", headers=headers(client))
    assert list_resp.status_code == 200, list_resp.text
    listed = list_resp.json()
    _assert_strict_camel_case(listed)
    assert len(listed["items"]) == 1
    item = listed["items"][0]
    assert set(item.keys()) == {
        "tokenId",
        "name",
        "scope",
        "tokenPrefix",
        "lastUsedAt",
        "createdAt",
    }
    assert "plainToken" not in item
    assert "tokenHash" not in item
    raw_list_json = json.dumps(listed, ensure_ascii=False)
    assert plain_token not in raw_list_json
    assert expected_sha256 not in raw_list_json

    # 6. DELETE revokes token (204), sets revoked_at in DB, hides from GET, and second DELETE -> 404.
    del_resp = client.delete(
        f"/api/v1/integrations/tokens/{created['tokenId']}",
        headers=headers(client),
    )
    assert del_resp.status_code == 204, del_resp.text

    with session_scope(app_any.state.session_factory) as session:
        revoked_at = session.execute(
            text("SELECT revoked_at FROM personal_access_tokens WHERE public_id = :pid"),
            {"pid": created["tokenId"]},
        ).scalar_one()
        assert revoked_at is not None

    list_after = client.get("/api/v1/integrations/tokens", headers=headers(client)).json()
    assert list_after["items"] == []

    del_again = client.delete(
        f"/api/v1/integrations/tokens/{created['tokenId']}",
        headers=headers(client),
    )
    assert del_again.status_code == 404
    assert del_again.json()["error"]["code"] == "RESOURCE_NOT_FOUND"


def test_mcp_pat_auth_last_used_at_and_multi_goal_today_focus(
    open_mcp_client: tuple[TestClient, list[str]],
) -> None:
    """POST /mcp supports Cookie+CSRF, Bearer PAT, and X-MCP-Token PAT (updating lastUsedAt) and returns ALL 3+ active goals."""

    client, emails = open_mcp_client
    register(client, emails, prefix="mcp-pat-multi")

    # Seed 3 distinct active goals for this user.
    goal_1, _ = _confirmed_goal(client, title="目标一：毕业论文核心算法")
    goal_2, _ = _confirmed_goal(client, title="目标二：系统设计面试突击")
    goal_3, _ = _confirmed_goal(client, title="目标三：英语口语每日打卡")
    expected_goal_ids = {goal_1, goal_2, goal_3}

    # Create two PATs: scope="mcp" and scope="all".
    pat_mcp = client.post(
        "/api/v1/integrations/tokens",
        json={"name": "MCP Dedicated PAT", "scope": "mcp"},
        headers=headers(client),
    ).json()
    pat_all = client.post(
        "/api/v1/integrations/tokens",
        json={"name": "Universal PAT", "scope": "all"},
        headers=headers(client),
    ).json()
    assert pat_mcp["lastUsedAt"] is None
    assert pat_all["lastUsedAt"] is None

    # 1. Cookie + CSRF auth on POST /mcp -> returns ALL 3 active goals.
    cookie_resp = _mcp_rpc(
        client,
        "tools/call",
        {"name": "get_today_focus", "arguments": {}},
        req_id="cookie-focus",
        req_headers=headers(client),
    )
    assert cookie_resp.status_code == 200, cookie_resp.text
    cookie_focus = cookie_resp.json()["result"]["structuredContent"]
    assert cookie_focus["activeGoalCount"] == 3
    assert {g["goalId"] for g in cookie_focus["activeGoals"]} == expected_goal_ids

    # 2. Cookie-less client with Authorization: Bearer gr_pat_... (scope="mcp") updates lastUsedAt.
    anon_client = TestClient(client.app)
    try:
        bearer_resp = _mcp_rpc(
            anon_client,
            "tools/call",
            {"name": "get_today_focus", "arguments": {}},
            req_id="bearer-pat-focus",
            req_headers={"Authorization": f"Bearer {pat_mcp['plainToken']}"},
        )
        assert bearer_resp.status_code == 200, bearer_resp.text
        bearer_focus = bearer_resp.json()["result"]["structuredContent"]
        assert bearer_focus["activeGoalCount"] == 3
        assert {g["goalId"] for g in bearer_focus["activeGoals"]} == expected_goal_ids

        # 3. Cookie-less client with X-MCP-Token: gr_pat_... (scope="all") updates lastUsedAt.
        x_token_resp = _mcp_rpc(
            anon_client,
            "tools/call",
            {"name": "get_today_focus", "arguments": {}},
            req_id="x-mcp-pat-focus",
            req_headers={"X-MCP-Token": pat_all["plainToken"]},
        )
        assert x_token_resp.status_code == 200, x_token_resp.text
        x_focus = x_token_resp.json()["result"]["structuredContent"]
        assert x_focus["activeGoalCount"] == 3
        assert {g["goalId"] for g in x_focus["activeGoals"]} == expected_goal_ids
    finally:
        anon_client.close()

    # 4. Verify lastUsedAt updated for BOTH PATs in GET /api/v1/integrations/tokens.
    tokens_after = client.get("/api/v1/integrations/tokens", headers=headers(client)).json()["items"]
    by_id = {item["tokenId"]: item for item in tokens_after}
    assert by_id[pat_mcp["tokenId"]]["lastUsedAt"] is not None
    assert by_id[pat_all["tokenId"]]["lastUsedAt"] is not None


def test_manifest_and_agent_card_preserve_8080_origin_and_host(
    open_mcp_client: tuple[TestClient, list[str]],
) -> None:
    """GET /api/v1/integrations/mcp/manifest & /.well-known/agent.json preserve :8080 across Origin, X-Forwarded-*, and Host."""

    client, emails = open_mcp_client
    register(client, emails, prefix="mcp-origin-8080")
    base_hdrs = headers(client)

    cases: list[tuple[str, dict[str, str], str]] = [
        (
            "Origin header",
            {"Origin": "http://localhost:8080"},
            "http://localhost:8080",
        ),
        (
            "X-Forwarded-Proto + X-Forwarded-Host",
            {
                "X-Forwarded-Proto": "http",
                "X-Forwarded-Host": "localhost:8080",
            },
            "http://localhost:8080",
        ),
        (
            "Host header with :8080",
            {"Host": "demo.local:8080"},
            "http://demo.local:8080",
        ),
        (
            "HTTPS X-Forwarded-Proto + X-Forwarded-Host with :8443",
            {
                "X-Forwarded-Proto": "https",
                "X-Forwarded-Host": "edge.goalroute.example:8443",
            },
            "https://edge.goalroute.example:8443",
        ),
    ]

    for label, extra_hdrs, expected_origin in cases:
        expected_mcp_url = f"{expected_origin}/mcp"

        # 1. /api/v1/integrations/mcp/manifest preserves port in endpointUrl and all clientSnippets.
        m_resp = client.get(
            "/api/v1/integrations/mcp/manifest",
            headers={**base_hdrs, **extra_hdrs},
        )
        assert m_resp.status_code == 200, f"{label}: {m_resp.text}"
        manifest = m_resp.json()
        _assert_strict_camel_case(manifest)
        assert manifest["endpointUrl"] == expected_mcp_url, f"{label}: {manifest['endpointUrl']}"
        for snippet_key, raw_snippet in manifest["clientSnippets"].items():
            assert expected_mcp_url in raw_snippet, (
                f"{label}: snippet {snippet_key!r} missing {expected_mcp_url!r}: {raw_snippet}"
            )
            parsed = json.loads(raw_snippet)
            assert isinstance(parsed, dict)

        # 2. /.well-known/agent.json preserves origin & port in `url`.
        card_resp = client.get("/.well-known/agent.json", headers=extra_hdrs)
        assert card_resp.status_code == 200, f"{label}: {card_resp.text}"
        card = card_resp.json()
        _assert_strict_camel_case(card)
        assert card["url"] == expected_origin, f"{label}: {card['url']}"
        assert card["mcpEndpoint"] == "/mcp"


def test_mobile_quick_capture_dual_auth_parsing_idempotency_and_hard_invariants(
    open_mcp_client: tuple[TestClient, list[str]],
) -> None:
    """POST /api/v1/integrations/mobile/quick-capture supports Cookie+CSRF & PAT, parses tasks, deduplicates, and NEVER mutates execution_logs or goals.revision."""

    client, emails = open_mcp_client
    app_any: Any = client.app

    # Unauthenticated -> 401.
    assert (
        client.post(
            "/api/v1/integrations/mobile/quick-capture",
            json={"text": "背诵 20 个单词 15分钟", "source": "ios_shortcut"},
        ).status_code
        == 401
    )

    email = register(client, emails, prefix="mobile-cap")
    goal_id, version_before = _confirmed_goal(client, title="手机端语音速记测试目标")
    tasks_before = detail(client, goal_id)["tasks"]

    # Cookie WITHOUT CSRF -> 403.
    assert (
        client.post(
            "/api/v1/integrations/mobile/quick-capture",
            json={"text": "背诵 20 个单词 15分钟", "source": "ios_shortcut"},
        ).status_code
        == 403
    )

    def _db_counts() -> tuple[int, int]:
        with session_scope(app_any.state.session_factory) as session:
            uid = session.execute(
                text("SELECT id FROM users WHERE lower(email) = :email"),
                {"email": email.lower()},
            ).scalar_one()
            exec_logs = int(
                session.execute(
                    text("SELECT count(*) FROM execution_logs WHERE user_id = :uid"),
                    {"uid": uid},
                ).scalar_one()
            )
            pending_rows = int(
                session.execute(
                    text("SELECT count(*) FROM pending_telemetry_records WHERE user_id = :uid"),
                    {"uid": uid},
                ).scalar_one()
            )
            return exec_logs, pending_rows

    exec_before, pending_before = _db_counts()
    assert exec_before == 0
    assert pending_before == 0

    # 1. Cookie + CSRF multi-item capture.
    multi_text = "1. 完成毕业论文实验章节 45分钟\n2. 复习动态规划状态转移 1小时\n3. 整理答辩演示大纲"
    cookie_cap = client.post(
        "/api/v1/integrations/mobile/quick-capture",
        json={"text": multi_text, "source": "mobile_web", "goalId": goal_id},
        headers=headers(client),
    )
    assert cookie_cap.status_code == 200, cookie_cap.text
    cap1 = cookie_cap.json()
    _assert_strict_camel_case(cap1)
    assert cap1["captured"] is True
    assert cap1["deduplicated"] is False
    assert cap1["recordId"]
    assert len(cap1["parsedTasks"]) == 3
    assert [t["estimatedMinutes"] for t in cap1["parsedTasks"]] == [45, 60, 25]
    assert "完成毕业论文实验章节" in cap1["parsedTasks"][0]["title"]

    # 2. Idempotent duplicate capture -> same recordId, deduplicated=True, NO duplicate DB row!
    dup_cap = client.post(
        "/api/v1/integrations/mobile/quick-capture",
        json={"text": multi_text, "source": "mobile_web", "goalId": goal_id},
        headers=headers(client),
    )
    assert dup_cap.status_code == 200, dup_cap.text
    cap1_dup = dup_cap.json()
    assert cap1_dup["recordId"] == cap1["recordId"]
    assert cap1_dup["deduplicated"] is True
    assert _db_counts() == (0, 1)

    # 3. Authorization: Bearer gr_pat_... with scope="mobile_shortcut" and scope="all".
    pat_mobile = client.post(
        "/api/v1/integrations/tokens",
        json={"name": "iPhone Shortcut PAT", "scope": "mobile_shortcut"},
        headers=headers(client),
    ).json()
    pat_all = client.post(
        "/api/v1/integrations/tokens",
        json={"name": "All Scope PAT", "scope": "all"},
        headers=headers(client),
    ).json()

    anon_client = TestClient(client.app)
    try:
        ios_resp = anon_client.post(
            "/api/v1/integrations/mobile/quick-capture",
            json={
                "text": "地铁上听完两节英文播客 30分钟; 记录3个生词",
                "source": "ios_shortcut",
                "goalId": goal_id,
            },
            headers={"Authorization": f"Bearer {pat_mobile['plainToken']}"},
        )
        assert ios_resp.status_code == 200, ios_resp.text
        ios_data = ios_resp.json()
        _assert_strict_camel_case(ios_data)
        assert ios_data["captured"] is True
        assert ios_data["deduplicated"] is False
        assert len(ios_data["parsedTasks"]) == 2
        assert ios_data["parsedTasks"][0]["estimatedMinutes"] == 30

        android_resp = anon_client.post(
            "/api/v1/integrations/mobile/quick-capture",
            json={
                "text": "晚间算法复盘 1h30m",
                "source": "android",
            },
            headers={"Authorization": f"Bearer {pat_all['plainToken']}"},
        )
        assert android_resp.status_code == 200, android_resp.text
        android_data = android_resp.json()
        _assert_strict_camel_case(android_data)
        assert android_data["parsedTasks"][0]["estimatedMinutes"] == 90
    finally:
        anon_client.close()

    # Verify DB row source CHECK ('webhook'), payload mobile metadata, and PAT lastUsedAt updated.
    with session_scope(app_any.state.session_factory) as session:
        rec_source, rec_status, rec_payload = session.execute(
            text(
                "SELECT source, status, payload FROM pending_telemetry_records "
                "WHERE public_id = :pid"
            ),
            {"pid": ios_data["recordId"]},
        ).one()
        assert rec_source == "webhook"
        assert rec_status == "PENDING"
        assert rec_payload["mobileSource"] == "ios_shortcut"
        assert len(rec_payload["parsedTasks"]) == 2

    tokens_after = client.get("/api/v1/integrations/tokens", headers=headers(client)).json()["items"]
    by_id = {item["tokenId"]: item for item in tokens_after}
    assert by_id[pat_mobile["tokenId"]]["lastUsedAt"] is not None
    assert by_id[pat_all["tokenId"]]["lastUsedAt"] is not None

    # HARD INVARIANT: ZERO execution_logs writes and ZERO goals.revision / tasks changes!
    exec_after, pending_after = _db_counts()
    assert exec_after == 0
    assert pending_after == 3
    assert stats(client, goal_id)["sourceVersion"] == version_before
    assert detail(client, goal_id)["tasks"] == tasks_before


def test_external_mcp_server_crud_discover_and_call_with_mock_transport(
    open_mcp_client: tuple[TestClient, list[str]],
) -> None:
    """External MCP Server CRUD, Fernet secret storage, mock transport tools/list discover & tools/call proxy."""

    client, emails = open_mcp_client
    app_any: Any = client.app
    app_any.state.open_mcp_resolver = _public_dns_resolver

    # Auth guards (401).
    assert client.get("/api/v1/integrations/mcp/servers").status_code == 401
    assert (
        client.post(
            "/api/v1/integrations/mcp/servers",
            json={"name": "NoAuth", "endpointUrl": "https://mcp.example.com/rpc"},
        ).status_code
        == 401
    )

    register(client, emails, prefix="ext-mcp-crud")

    # CSRF guard (403).
    assert (
        client.post(
            "/api/v1/integrations/mcp/servers",
            json={"name": "NoCsrf", "endpointUrl": "https://mcp.example.com/rpc"},
        ).status_code
        == 403
    )

    canary_header_val = f"demo-ext-key-{uuid.uuid4().hex}"
    create_resp = client.post(
        "/api/v1/integrations/mcp/servers",
        json={
            "name": "ModelScope Research MCP",
            "endpointUrl": "https://mcp.example.com/rpc",
            "authHeaderName": "X-API-Key",
            "authToken": canary_header_val,
            "enabled": True,
        },
        headers=headers(client),
    )
    assert create_resp.status_code == 201, create_resp.text
    created = create_resp.json()
    _assert_strict_camel_case(created)
    server_id = created["serverId"]
    assert created["name"] == "ModelScope Research MCP"
    assert created["endpointUrl"] == "https://mcp.example.com/rpc"
    assert created["authHeaderName"] == "X-API-Key"
    assert created["hasAuthToken"] is True
    assert created["enabled"] is True
    assert created["cachedTools"] == []
    assert created["lastStatus"] == "UNKNOWN"
    assert created["lastCheckedAt"] is None
    assert canary_header_val not in json.dumps(created, ensure_ascii=False)

    # Verify Fernet ciphertext at rest (NOT plaintext in PostgreSQL).
    with session_scope(app_any.state.session_factory) as session:
        enc_val = session.execute(
            text("SELECT auth_token_enc FROM external_mcp_servers WHERE public_id = :pid"),
            {"pid": server_id},
        ).scalar_one()
        assert enc_val is not None
        assert enc_val != canary_header_val
        assert canary_header_val not in enc_val

    # Attach mock JSON-RPC 2.0 transport capturing headers & payloads.
    captured_requests: list[tuple[dict[str, str], dict[str, Any]]] = []

    def _mock_handler(request: httpx.Request) -> httpx.Response:
        body = json.loads(request.content.decode("utf-8"))
        captured_requests.append((dict(request.headers), body))
        method = body.get("method")
        if method == "tools/list":
            return httpx.Response(
                200,
                json={
                    "jsonrpc": "2.0",
                    "id": body["id"],
                    "result": {
                        "tools": [
                            {
                                "name": "search_papers",
                                "title": "Search Academic Papers",
                                "description": "Search arXiv and ACL Anthology papers.",
                                "inputSchema": {
                                    "type": "object",
                                    "properties": {"query": {"type": "string"}},
                                    "required": ["query"],
                                },
                            },
                            {
                                "name": "summarize_url",
                                "description": "Summarize a technical article.",
                            },
                        ]
                    },
                },
            )
        if method == "tools/call":
            params = body["params"]
            return httpx.Response(
                200,
                json={
                    "jsonrpc": "2.0",
                    "id": body["id"],
                    "result": {
                        "isError": False,
                        "content": [
                            {
                                "type": "text",
                                "text": f"Found 2 papers for {params['arguments'].get('query')}",
                            }
                        ],
                        "structuredContent": {
                            "paperCount": 2,
                            "topTitle": "Neuro-Symbolic Scheduling",
                        },
                    },
                },
            )
        return httpx.Response(400, json={"error": "unexpected method"})

    app_any.state.open_mcp_transport = httpx.MockTransport(_mock_handler)

    # 1. Discover (tools/list) caches tools, sets CONNECTED & lastCheckedAt, sends decrypted auth header.
    disc_resp = client.post(
        f"/api/v1/integrations/mcp/servers/{server_id}/discover",
        headers=headers(client),
    )
    assert disc_resp.status_code == 200, disc_resp.text
    disc = disc_resp.json()
    _assert_strict_camel_case(disc)
    assert disc["serverId"] == server_id
    assert disc["status"] == "CONNECTED"
    assert disc["latencyMs"] >= 0
    assert [t["name"] for t in disc["tools"]] == ["search_papers", "summarize_url"]
    assert canary_header_val not in json.dumps(disc, ensure_ascii=False)
    assert captured_requests[-1][0].get("x-api-key") == canary_header_val
    assert captured_requests[-1][1]["method"] == "tools/list"

    # GET list confirms cachedTools persisted, lastStatus="CONNECTED", lastCheckedAt populated, zero secret leak.
    list_after_disc = client.get("/api/v1/integrations/mcp/servers", headers=headers(client)).json()
    _assert_strict_camel_case(list_after_disc)
    assert len(list_after_disc["items"]) == 1
    srv = list_after_disc["items"][0]
    assert srv["lastStatus"] == "CONNECTED"
    assert srv["lastCheckedAt"] is not None
    assert srv["hasAuthToken"] is True
    assert [t["name"] for t in srv["cachedTools"]] == ["search_papers", "summarize_url"]
    assert canary_header_val not in json.dumps(list_after_disc, ensure_ascii=False)

    # 2. Call (tools/call) proxies arguments & returns structured camelCase output.
    call_resp = client.post(
        f"/api/v1/integrations/mcp/servers/{server_id}/call",
        json={"toolName": "search_papers", "arguments": {"query": "CP-SAT planning"}},
        headers=headers(client),
    )
    assert call_resp.status_code == 200, call_resp.text
    call_data = call_resp.json()
    _assert_strict_camel_case(call_data)
    assert call_data["serverId"] == server_id
    assert call_data["toolName"] == "search_papers"
    assert call_data["ok"] is True
    assert call_data["status"] == "CONNECTED"
    assert call_data["isError"] is False
    assert call_data["structuredContent"] == {
        "paperCount": 2,
        "topTitle": "Neuro-Symbolic Scheduling",
    }
    assert "CP-SAT planning" in call_data["content"][0]["text"]
    assert canary_header_val not in json.dumps(call_data, ensure_ascii=False)
    assert captured_requests[-1][1]["method"] == "tools/call"
    assert captured_requests[-1][1]["params"] == {
        "name": "search_papers",
        "arguments": {"query": "CP-SAT planning"},
    }

    # 3. PATCH disable server -> call returns 400 MCP_SERVER_DISABLED; clearAuthToken clears secret.
    patch_resp = client.patch(
        f"/api/v1/integrations/mcp/servers/{server_id}",
        json={"name": "Paused Research MCP", "enabled": False, "clearAuthToken": True},
        headers=headers(client),
    )
    assert patch_resp.status_code == 200, patch_resp.text
    patched = patch_resp.json()
    _assert_strict_camel_case(patched)
    assert patched["name"] == "Paused Research MCP"
    assert patched["enabled"] is False
    assert patched["hasAuthToken"] is False

    disabled_call = client.post(
        f"/api/v1/integrations/mcp/servers/{server_id}/call",
        json={"toolName": "search_papers", "arguments": {}},
        headers=headers(client),
    )
    assert disabled_call.status_code == 400
    assert disabled_call.json()["error"]["code"] == "MCP_SERVER_DISABLED"

    # 4. DELETE removes server cleanly (204).
    del_resp = client.delete(
        f"/api/v1/integrations/mcp/servers/{server_id}",
        headers=headers(client),
    )
    assert del_resp.status_code == 204
    assert client.get("/api/v1/integrations/mcp/servers", headers=headers(client)).json()["items"] == []


# ===========================================================================
# HARDENING ROUND 2: Adversarial Security Gauntlet
# ===========================================================================


def test_adversarial_pat_forged_revoked_and_wrong_scope_rejection(
    open_mcp_client: tuple[TestClient, list[str]],
) -> None:
    """Forged, revoked, wrong-scope, malformed & conflicting PATs are strictly rejected (401/403) with zero cookie fallback."""

    client, emails = open_mcp_client
    register(client, emails, prefix="adv-pat")
    goal_id, _ = _confirmed_goal(client, title="SECRET_GOAL_NEVER_LEAKED_ON_BAD_PAT")

    # Mint one PAT of each scope + one to revoke.
    tokens_by_scope: dict[str, dict[str, Any]] = {}
    for scope in ("mcp", "mobile_shortcut", "calendar_ics", "all"):
        resp = client.post(
            "/api/v1/integrations/tokens",
            json={"name": f"Token {scope}", "scope": scope},
            headers=headers(client),
        )
        assert resp.status_code == 201, resp.text
        tokens_by_scope[scope] = resp.json()

    revoked_tok = client.post(
        "/api/v1/integrations/tokens",
        json={"name": "Soon Revoked", "scope": "all"},
        headers=headers(client),
    ).json()
    assert (
        client.delete(
            f"/api/v1/integrations/tokens/{revoked_tok['tokenId']}",
            headers=headers(client),
        ).status_code
        == 204
    )

    forged_pat = "gr_pat_forged_attacker_token_0000000000000000000000"

    # 1. Even when a valid session cookie + CSRF is present, explicit forged/revoked/wrong-scope PAT MUST fail closed!
    for bad_token in (forged_pat, revoked_tok["plainToken"]):
        for hdrs in (
            {**headers(client), "Authorization": f"Bearer {bad_token}"},
            {**headers(client), "X-MCP-Token": bad_token},
        ):
            r_mcp = _mcp_rpc(
                client,
                "tools/call",
                {"name": "get_today_focus", "arguments": {}},
                req_headers=hdrs,
            )
            assert r_mcp.status_code == 401, f"Expected 401 on /mcp, got {r_mcp.status_code}"
            assert "SECRET_GOAL_NEVER_LEAKED_ON_BAD_PAT" not in r_mcp.text

            r_mob = client.post(
                "/api/v1/integrations/mobile/quick-capture",
                json={"text": "不应写入的速记", "source": "ios_shortcut", "goalId": goal_id},
                headers=hdrs,
            )
            assert r_mob.status_code == 401, f"Expected 401 on quick-capture, got {r_mob.status_code}"
            assert "SECRET_GOAL_NEVER_LEAKED_ON_BAD_PAT" not in r_mob.text

    # 2. Scope matrix enforcement (403 TOKEN_SCOPE_DENIED) on cookie-less client.
    anon = TestClient(client.app)
    try:
        # calendar_ics & mobile_shortcut CANNOT access /mcp!
        for denied_scope in ("calendar_ics", "mobile_shortcut"):
            tok = tokens_by_scope[denied_scope]["plainToken"]
            for hdrs in (
                {"Authorization": f"Bearer {tok}"},
                {"X-MCP-Token": tok},
            ):
                r = _mcp_rpc(
                    anon,
                    "tools/call",
                    {"name": "get_today_focus", "arguments": {}},
                    req_headers=hdrs,
                )
                assert r.status_code == 403, f"Scope {denied_scope} must be 403 on /mcp, got {r.status_code}"
                assert r.json()["error"]["code"] == "TOKEN_SCOPE_DENIED"
                assert "SECRET_GOAL_NEVER_LEAKED_ON_BAD_PAT" not in r.text

        # calendar_ics & mcp-only CANNOT access /mobile/quick-capture!
        for denied_scope in ("calendar_ics", "mcp"):
            tok = tokens_by_scope[denied_scope]["plainToken"]
            for hdrs in (
                {"Authorization": f"Bearer {tok}"},
                {"X-MCP-Token": tok},
            ):
                r = anon.post(
                    "/api/v1/integrations/mobile/quick-capture",
                    json={"text": "越权 scope 速记", "source": "ios_shortcut"},
                    headers=hdrs,
                )
                assert r.status_code == 403, (
                    f"Scope {denied_scope} must be 403 on quick-capture, got {r.status_code}"
                )
                assert r.json()["error"]["code"] == "TOKEN_SCOPE_DENIED"

        # Conflicting Authorization vs X-MCP-Token headers -> 401.
        conflict_hdrs = {
            "Authorization": f"Bearer {tokens_by_scope['all']['plainToken']}",
            "X-MCP-Token": tokens_by_scope["mcp"]["plainToken"],
        }
        assert _mcp_rpc(anon, "tools/list", {}, req_headers=conflict_hdrs).status_code == 401
        assert (
            anon.post(
                "/api/v1/integrations/mobile/quick-capture",
                json={"text": "conflict", "source": "ios_shortcut"},
                headers=conflict_hdrs,
            ).status_code
            == 401
        )

        # Non-Bearer Authorization scheme -> 401.
        assert (
            anon.post(
                "/api/v1/integrations/mobile/quick-capture",
                json={"text": "basic", "source": "ios_shortcut"},
                headers={"Authorization": "Basic dXNlcjpwYXNz"},
            ).status_code
            == 401
        )
    finally:
        anon.close()


def test_adversarial_cross_user_404_isolation_across_all_open_mcp_and_pat_endpoints(
    open_mcp_client: tuple[TestClient, list[str]],
) -> None:
    """User B cannot read, mutate, delete, discover, or call ANY of User A's servers, PATs, or goals (strict 404)."""

    client_a, emails = open_mcp_client
    app_any: Any = client_a.app
    app_any.state.open_mcp_resolver = _public_dns_resolver

    register(client_a, emails, prefix="iso-alice")
    alice_goal_id, alice_ver_before = _confirmed_goal(client_a, title="ALICE_PRIVATE_GOAL")

    alice_pat = client_a.post(
        "/api/v1/integrations/tokens",
        json={"name": "Alice PAT", "scope": "all"},
        headers=headers(client_a),
    ).json()
    alice_srv = client_a.post(
        "/api/v1/integrations/mcp/servers",
        json={
            "name": "ALICE_PRIVATE_MCP_SERVER",
            "endpointUrl": "https://alice-mcp.example.com/rpc",
            "authHeaderName": "Authorization",
            "authToken": f"demo-alice-key-{uuid.uuid4().hex}",
        },
        headers=headers(client_a),
    ).json()
    alice_srv_id = alice_srv["serverId"]

    transport_calls = 0

    def _counting_transport(request: httpx.Request) -> httpx.Response:
        nonlocal transport_calls
        transport_calls += 1
        return httpx.Response(200, json={"jsonrpc": "2.0", "id": "1", "result": {"tools": []}})

    app_any.state.open_mcp_transport = httpx.MockTransport(_counting_transport)

    client_b = TestClient(client_a.app)
    try:
        register(client_b, emails, prefix="iso-bob")
        bob_pat = client_b.post(
            "/api/v1/integrations/tokens",
            json={"name": "Bob PAT", "scope": "all"},
            headers=headers(client_b),
        ).json()

        # 1. Bob's GET lists contain ZERO Alice servers or PATs.
        bob_servers = client_b.get("/api/v1/integrations/mcp/servers", headers=headers(client_b)).json()
        assert bob_servers["items"] == []
        assert "ALICE_PRIVATE_MCP_SERVER" not in json.dumps(bob_servers, ensure_ascii=False)

        bob_tokens = client_b.get("/api/v1/integrations/tokens", headers=headers(client_b)).json()
        assert len(bob_tokens["items"]) == 1
        assert bob_tokens["items"][0]["tokenId"] == bob_pat["tokenId"]
        assert alice_pat["tokenId"] not in json.dumps(bob_tokens, ensure_ascii=False)

        # 2. Bob attempting PATCH / DELETE / discover / call on Alice's MCP server -> 404 RESOURCE_NOT_FOUND.
        r_patch = client_b.patch(
            f"/api/v1/integrations/mcp/servers/{alice_srv_id}",
            json={"name": "Hijacked"},
            headers=headers(client_b),
        )
        assert r_patch.status_code == 404
        assert r_patch.json()["error"]["code"] == "RESOURCE_NOT_FOUND"

        r_del = client_b.delete(
            f"/api/v1/integrations/mcp/servers/{alice_srv_id}",
            headers=headers(client_b),
        )
        assert r_del.status_code == 404
        assert r_del.json()["error"]["code"] == "RESOURCE_NOT_FOUND"

        r_disc = client_b.post(
            f"/api/v1/integrations/mcp/servers/{alice_srv_id}/discover",
            headers=headers(client_b),
        )
        assert r_disc.status_code == 404
        assert r_disc.json()["error"]["code"] == "RESOURCE_NOT_FOUND"

        r_call = client_b.post(
            f"/api/v1/integrations/mcp/servers/{alice_srv_id}/call",
            json={"toolName": "steal_secrets", "arguments": {}},
            headers=headers(client_b),
        )
        assert r_call.status_code == 404
        assert r_call.json()["error"]["code"] == "RESOURCE_NOT_FOUND"
        assert transport_calls == 0, "Outbound transport MUST NOT be called for cross-user 404!"

        # 3. Bob attempting DELETE on Alice's PAT -> 404 RESOURCE_NOT_FOUND; Alice's PAT remains active.
        r_del_pat = client_b.delete(
            f"/api/v1/integrations/tokens/{alice_pat['tokenId']}",
            headers=headers(client_b),
        )
        assert r_del_pat.status_code == 404
        assert r_del_pat.json()["error"]["code"] == "RESOURCE_NOT_FOUND"

        # 4. Bob passing Alice's goalId to /mobile/quick-capture (both Cookie+CSRF & Bob's PAT) -> 404.
        r_mob_cookie = client_b.post(
            "/api/v1/integrations/mobile/quick-capture",
            json={"text": "注入 Alice 目标", "source": "mobile_web", "goalId": alice_goal_id},
            headers=headers(client_b),
        )
        assert r_mob_cookie.status_code == 404
        assert r_mob_cookie.json()["error"]["code"] == "RESOURCE_NOT_FOUND"

        r_mob_pat = client_b.post(
            "/api/v1/integrations/mobile/quick-capture",
            json={"text": "注入 Alice 目标", "source": "ios_shortcut", "goalId": alice_goal_id},
            headers={"Authorization": f"Bearer {bob_pat['plainToken']}"},
        )
        assert r_mob_pat.status_code == 404
        assert r_mob_pat.json()["error"]["code"] == "RESOURCE_NOT_FOUND"

        # 5. Bob using Bob's PAT on POST /mcp CANNOT read Alice's goalId or see Alice's goal.
        bob_focus_steal = _mcp_rpc(
            client_b,
            "tools/call",
            {"name": "get_today_focus", "arguments": {"goalId": alice_goal_id}},
            req_headers={"Authorization": f"Bearer {bob_pat['plainToken']}"},
        )
        assert bob_focus_steal.status_code == 200
        steal_res = bob_focus_steal.json()["result"]
        assert steal_res["isError"] is True
        assert steal_res["structuredContent"]["error"]["statusCode"] == 404
        assert "ALICE_PRIVATE_GOAL" not in json.dumps(steal_res, ensure_ascii=False)

        bob_focus_all = _mcp_rpc(
            client_b,
            "tools/call",
            {"name": "get_today_focus", "arguments": {}},
            req_headers={"Authorization": f"Bearer {bob_pat['plainToken']}"},
        ).json()["result"]["structuredContent"]
        assert "ALICE_PRIVATE_GOAL" not in json.dumps(bob_focus_all, ensure_ascii=False)
        assert bob_focus_all["activeGoalCount"] == 0

        # Alice's PAT, MCP server, and goal remain 100% intact!
        alice_check = _mcp_rpc(
            client_b,
            "tools/call",
            {"name": "get_today_focus", "arguments": {}},
            req_headers={"Authorization": f"Bearer {alice_pat['plainToken']}"},
        )
        assert alice_check.status_code == 200
        assert alice_check.json()["result"]["structuredContent"]["activeGoalCount"] == 1
        assert stats(client_a, alice_goal_id)["sourceVersion"] == alice_ver_before
    finally:
        client_b.close()


def test_adversarial_ssrf_blocking_and_self_loop_allowlist(
    open_mcp_client: tuple[TestClient, list[str]],
) -> None:
    """SSRF guard blocks all metadata/private/loopback/non-http/userinfo/DNS-rebind/redirect URLs while explicitly allowing self-loop demo URLs."""

    client, emails = open_mcp_client
    app_any: Any = client.app
    app_any.state.open_mcp_resolver = _public_dns_resolver
    register(client, emails, prefix="adv-ssrf")

    # 1. All hostile SSRF URLs MUST be rejected (400/422) on POST create.
    blocked_urls = [
        "http://169.254.169.254/latest/meta-data/",
        "http://10.0.0.1/mcp",
        "http://172.16.0.1/mcp",
        "http://192.168.1.1/mcp",
        "http://127.0.0.1:8000/mcp",
        "http://[::1]:8000/mcp",
        "http://[::ffff:127.0.0.1]:8000/mcp",
        "http://2130706433:8000/mcp",
        "http://0x7f000001:8000/mcp",
        "http://localhost:5432/",
        "http://backend:5432/",
        "http://localhost:8000/api/v1/health",
        "https://localhost:8000/mcp",
        "http://localhost:8000/mcp?leak=1",
        "http://metadata.google.internal/computeMetadata/v1/",
        "http://db:5432/",
        "http://redis:6379/",
        "file:///etc/passwd",
        "ftp://example.com/mcp",
        "http://user:pass@example.com/mcp",
    ]
    for bad_url in blocked_urls:
        resp = client.post(
            "/api/v1/integrations/mcp/servers",
            json={"name": "SSRF Probe", "endpointUrl": bad_url},
            headers=headers(client),
        )
        assert resp.status_code in (400, 422), (
            f"SSRF URL {bad_url!r} MUST be blocked (400/422), got {resp.status_code}: {resp.text}"
        )

    # 2. Reserved auth header names and CRLF auth token injection MUST be rejected (400).
    for bad_hdr in ("Host", "Content-Length", "Transfer-Encoding", "Bad Header!"):
        r_hdr = client.post(
            "/api/v1/integrations/mcp/servers",
            json={
                "name": "Bad Header",
                "endpointUrl": "https://safe.example.com/mcp",
                "authHeaderName": bad_hdr,
                "authToken": "tok",
            },
            headers=headers(client),
        )
        assert r_hdr.status_code == 400, f"Header {bad_hdr!r} should be rejected: {r_hdr.status_code}"

    r_crlf = client.post(
        "/api/v1/integrations/mcp/servers",
        json={
            "name": "CRLF Token",
            "endpointUrl": "https://safe.example.com/mcp",
            "authHeaderName": "X-API-Key",
            "authToken": "abc\r\nX-Injected: yes",
        },
        headers=headers(client),
    )
    assert r_crlf.status_code == 400

    # 3. Explicit self-loop demo ALLOWLIST: http://localhost:8000/mcp & http://backend:8000/mcp.
    for allowed_url, canonical in (
        ("http://localhost:8000/mcp", "http://localhost:8000/mcp"),
        ("http://localhost:8000/mcp/", "http://localhost:8000/mcp"),
        ("http://backend:8000/mcp", "http://backend:8000/mcp"),
    ):
        ok_resp = client.post(
            "/api/v1/integrations/mcp/servers",
            json={"name": f"Self Loop {canonical}", "endpointUrl": allowed_url},
            headers=headers(client),
        )
        assert ok_resp.status_code == 201, f"Allowed self-loop {allowed_url!r} failed: {ok_resp.text}"
        assert ok_resp.json()["endpointUrl"] == canonical

    # 4. PATCH SSRF blocking (cannot update a valid server to a private/metadata URL).
    valid_srv = client.post(
        "/api/v1/integrations/mcp/servers",
        json={"name": "Rebind Target", "endpointUrl": "https://rebind.example.com/mcp"},
        headers=headers(client),
    )
    assert valid_srv.status_code == 201, valid_srv.text
    srv_id = valid_srv.json()["serverId"]

    patch_ssrf = client.patch(
        f"/api/v1/integrations/mcp/servers/{srv_id}",
        json={"endpointUrl": "http://169.254.169.254/latest/meta-data/"},
        headers=headers(client),
    )
    assert patch_ssrf.status_code == 400

    # 5. DNS Rebinding SSRF: blocked both at creation time and right before discover/call egress!
    app_any.state.open_mcp_resolver = lambda host, port: ["169.254.169.254"]
    r_rebind_create = client.post(
        "/api/v1/integrations/mcp/servers",
        json={"name": "DNS Rebind Create", "endpointUrl": "https://evil-dns.example.com/mcp"},
        headers=headers(client),
    )
    assert r_rebind_create.status_code == 400

    transport_hits = 0

    def _should_not_run(request: httpx.Request) -> httpx.Response:
        nonlocal transport_hits
        transport_hits += 1
        return httpx.Response(200, json={"jsonrpc": "2.0", "id": "1", "result": {"tools": []}})

    app_any.state.open_mcp_transport = httpx.MockTransport(_should_not_run)
    r_rebind_disc = client.post(
        f"/api/v1/integrations/mcp/servers/{srv_id}/discover",
        headers=headers(client),
    )
    assert r_rebind_disc.status_code == 400
    r_rebind_call = client.post(
        f"/api/v1/integrations/mcp/servers/{srv_id}/call",
        json={"toolName": "ping", "arguments": {}},
        headers=headers(client),
    )
    assert r_rebind_call.status_code == 400
    assert transport_hits == 0, "DNS-rebound target MUST be blocked before opening HTTP transport!"

    # 6. HTTP 302 Redirect SSRF trick: follow_redirects=False blocks redirect to metadata IP (never 500).
    app_any.state.open_mcp_resolver = _public_dns_resolver
    redirect_attempts = 0

    def _redirect_handler(request: httpx.Request) -> httpx.Response:
        nonlocal redirect_attempts
        redirect_attempts += 1
        assert str(request.url) == "https://rebind.example.com/mcp"
        return httpx.Response(
            302,
            headers={"Location": "http://169.254.169.254/latest/meta-data/"},
        )

    app_any.state.open_mcp_transport = httpx.MockTransport(_redirect_handler)

    disc_redir = client.post(
        f"/api/v1/integrations/mcp/servers/{srv_id}/discover",
        headers=headers(client),
    )
    assert disc_redir.status_code == 200, disc_redir.text
    assert disc_redir.json()["status"] == "ERROR"
    assert redirect_attempts == 1

    call_redir = client.post(
        f"/api/v1/integrations/mcp/servers/{srv_id}/call",
        json={"toolName": "ping", "arguments": {}},
        headers=headers(client),
    )
    assert call_redir.status_code == 200, call_redir.text
    call_redir_body = call_redir.json()
    assert call_redir_body["ok"] is False
    assert call_redir_body["status"] == "ERROR"
    assert call_redir_body["isError"] is True
    assert redirect_attempts == 2


def test_adversarial_resilience_never_500_on_discover_and_call(
    open_mcp_client: tuple[TestClient, list[str]],
) -> None:
    """Timeout, network error, HTTP 502/500/401, non-JSON HTML, malformed JSON-RPC, JSON-RPC error, and >1MB bomb NEVER return HTTP 500."""

    client, emails = open_mcp_client
    app_any: Any = client.app
    app_any.state.open_mcp_resolver = _public_dns_resolver
    register(client, emails, prefix="adv-resil")

    srv = client.post(
        "/api/v1/integrations/mcp/servers",
        json={"name": "Flaky Upstream MCP", "endpointUrl": "https://flaky.example.com/mcp"},
        headers=headers(client),
    ).json()
    srv_id = srv["serverId"]

    # Seed one valid discover first so we can verify failures preserve cachedTools!
    def _healthy_discover(request: httpx.Request) -> httpx.Response:
        body = json.loads(request.content.decode("utf-8"))
        return httpx.Response(
            200,
            json={
                "jsonrpc": "2.0",
                "id": body["id"],
                "result": {"tools": [{"name": "cached_tool", "description": "Survives outages"}]},
            },
        )

    app_any.state.open_mcp_transport = httpx.MockTransport(_healthy_discover)
    seed_disc = client.post(
        f"/api/v1/integrations/mcp/servers/{srv_id}/discover",
        headers=headers(client),
    )
    assert seed_disc.status_code == 200
    assert seed_disc.json()["status"] == "CONNECTED"
    assert [t["name"] for t in seed_disc.json()["tools"]] == ["cached_tool"]

    def _raise_timeout(request: httpx.Request) -> httpx.Response:
        raise httpx.ReadTimeout("simulated 5s timeout", request=request)

    def _raise_connect_error(request: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("connection refused", request=request)

    hostile_cases: list[tuple[str, Any, set[str]]] = [
        ("TimeoutException", _raise_timeout, {"DEGRADED"}),
        ("ConnectError", _raise_connect_error, {"ERROR"}),
        (
            "HTTP 502 HTML",
            lambda _req: httpx.Response(502, text="<html>502 Bad Gateway</html>"),
            {"DEGRADED"},
        ),
        (
            "HTTP 500 text",
            lambda _req: httpx.Response(500, text="Internal Server Error"),
            {"DEGRADED"},
        ),
        (
            "HTTP 401 unauthorized",
            lambda _req: httpx.Response(401, text="Unauthorized"),
            {"ERROR"},
        ),
        (
            "HTTP 200 non-JSON HTML",
            lambda _req: httpx.Response(200, text="<html>502</html>"),
            {"ERROR"},
        ),
        (
            "HTTP 200 malformed JSON-RPC object",
            lambda _req: httpx.Response(200, json={"unexpected": True}),
            {"DEGRADED"},
        ),
        (
            "HTTP 200 JSON array",
            lambda _req: httpx.Response(200, json=["not", "an", "object"]),
            {"ERROR"},
        ),
        (
            "HTTP 200 JSON-RPC error object",
            lambda _req: httpx.Response(
                200,
                json={
                    "jsonrpc": "2.0",
                    "id": "1",
                    "error": {"code": -32000, "message": "upstream tool failed"},
                },
            ),
            {"DEGRADED"},
        ),
        (
            "HTTP 200 >1MB response bomb",
            lambda _req: httpx.Response(200, content=b"x" * (1_048_576 + 1024)),
            {"DEGRADED"},
        ),
    ]

    for label, handler, expected_statuses in hostile_cases:
        app_any.state.open_mcp_transport = httpx.MockTransport(handler)

        # Test discover resilience (NEVER 500, preserves cached_tool).
        d_resp = client.post(
            f"/api/v1/integrations/mcp/servers/{srv_id}/discover",
            headers=headers(client),
        )
        assert d_resp.status_code == 200, f"discover[{label}] returned {d_resp.status_code}: {d_resp.text}"
        d_body = d_resp.json()
        _assert_strict_camel_case(d_body)
        assert d_body["status"] in expected_statuses, (
            f"discover[{label}] status={d_body['status']!r}, expected {expected_statuses}"
        )
        assert [t["name"] for t in d_body["tools"]] == ["cached_tool"]
        assert d_body["note"]

        # Test call resilience (NEVER 500, structured ok=False, isError=True).
        c_resp = client.post(
            f"/api/v1/integrations/mcp/servers/{srv_id}/call",
            json={"toolName": "cached_tool", "arguments": {"q": "test"}},
            headers=headers(client),
        )
        assert c_resp.status_code == 200, f"call[{label}] returned {c_resp.status_code}: {c_resp.text}"
        c_body = c_resp.json()
        _assert_strict_camel_case(c_body)
        assert c_body["ok"] is False
        assert c_body["isError"] is True
        assert c_body["status"] in expected_statuses, (
            f"call[{label}] status={c_body['status']!r}, expected {expected_statuses}"
        )
        assert c_body["note"]


def test_self_loop_demo_external_mcp_server_with_pat_discovers_and_calls_native_mcp(
    open_mcp_client: tuple[TestClient, list[str]],
) -> None:
    """End-to-end self-loop demo: ExternalMcpServer(http://localhost:8000/mcp) + PAT -> discovers all 5 tools & calls get_today_focus."""

    client, emails = open_mcp_client
    app_any: Any = client.app
    register(client, emails, prefix="self-loop-e2e")
    goal_id, _ = _confirmed_goal(client, title="自环演练：论文终稿打磨")

    pat = client.post(
        "/api/v1/integrations/tokens",
        json={"name": "Self-Loop Demo PAT", "scope": "mcp"},
        headers=headers(client),
    ).json()
    plain_token = pat["plainToken"]

    srv_resp = client.post(
        "/api/v1/integrations/mcp/servers",
        json={
            "name": "GoalRoute Self-Loop MCP",
            "endpointUrl": "http://localhost:8000/mcp",
            "authToken": plain_token,
        },
        headers=headers(client),
    )
    assert srv_resp.status_code == 201, srv_resp.text
    srv = srv_resp.json()
    srv_id = srv["serverId"]
    assert srv["endpointUrl"] == "http://localhost:8000/mcp"
    assert srv["hasAuthToken"] is True

    loop_client = TestClient(client.app)
    try:

        def _self_loop_bridge(request: httpx.Request) -> httpx.Response:
            assert str(request.url) == "http://localhost:8000/mcp"
            assert request.headers.get("authorization") == f"Bearer {plain_token}"
            upstream = loop_client.post(
                "/mcp",
                content=request.content,
                headers={
                    "Authorization": request.headers["authorization"],
                    "Content-Type": "application/json",
                },
            )
            return httpx.Response(
                upstream.status_code,
                content=upstream.content,
                headers={"Content-Type": upstream.headers.get("content-type", "application/json")},
            )

        app_any.state.open_mcp_transport = httpx.MockTransport(_self_loop_bridge)

        disc = client.post(
            f"/api/v1/integrations/mcp/servers/{srv_id}/discover",
            headers=headers(client),
        )
        assert disc.status_code == 200, disc.text
        disc_body = disc.json()
        _assert_strict_camel_case(disc_body)
        assert disc_body["status"] == "CONNECTED"
        assert {t["name"] for t in disc_body["tools"]} == {
            "get_today_focus",
            "get_cognitive_profile",
            "list_patrol_alerts",
            "simulate_replan",
            "create_friction_break_proposal",
        }

        call = client.post(
            f"/api/v1/integrations/mcp/servers/{srv_id}/call",
            json={"toolName": "get_today_focus", "arguments": {}},
            headers=headers(client),
        )
        assert call.status_code == 200, call.text
        call_body = call.json()
        _assert_strict_camel_case(call_body)
        assert call_body["ok"] is True
        assert call_body["status"] == "CONNECTED"
        assert call_body["isError"] is False
        assert call_body["structuredContent"] is not None
        assert call_body["structuredContent"]["activeGoalCount"] == 1
        assert call_body["structuredContent"]["activeGoals"][0]["goalId"] == goal_id
    finally:
        loop_client.close()

    tokens = client.get("/api/v1/integrations/tokens", headers=headers(client)).json()["items"]
    assert tokens[0]["lastUsedAt"] is not None

