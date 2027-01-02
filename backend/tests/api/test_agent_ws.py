"""AG-UI streaming over WebSocket for an agent session (copied kit, GoalRoute binding)."""

from __future__ import annotations

import uuid
from collections.abc import Iterator

import pytest
from fastapi.testclient import TestClient
from starlette.websockets import WebSocketDisconnect

from app.core.config import Settings
from app.main import create_app
from tests.api.test_agent_sessions import _append, _create_session, _goal, _register
from tests.api.test_tasks_execution import _require_database

PASSWORD = "correct-horse-battery"


@pytest.fixture
def app_client() -> Iterator[tuple[TestClient, list[str]]]:
    _require_database()
    app = create_app(Settings.from_env())
    emails: list[str] = []
    with TestClient(app) as client:
        yield client, emails


def _ws_path(session_id: str) -> str:
    return f"/api/v1/agent-sessions/{session_id}/ws"


def _run(ws, session_id: str, message_id: str, text: str) -> list[dict]:
    ws.send_json({"action": "ag_ui_run", "payload": {
        "threadId": session_id, "runId": uuid.uuid4().hex, "state": {},
        "messages": [{"id": message_id, "role": "user", "content": text}], "tools": [], "context": [],
        "forwardedProps": {"messageId": message_id}}})
    events: list[dict] = []
    for _ in range(60):
        frame = ws.receive_json()
        assert frame.get("action") == "ag_ui_event", frame
        events.append(frame["payload"])
        if events[-1]["type"] in ("RUN_FINISHED", "RUN_ERROR"):
            break
    return events


def _setup(client: TestClient, emails: list[str], text: str) -> tuple[str, dict]:
    _register(client, emails)
    goal = _goal(client)
    session_id = _create_session(client, goalId=goal["goalId"])["sessionId"]
    message = _append(client, session_id, "USER", text, str(uuid.uuid4())).json()["message"]
    return session_id, message


def test_ws_streams_scripted_reply_and_persists_it(app_client) -> None:
    client, emails = app_client
    session_id, message = _setup(client, emails, "你好")
    with client.websocket_connect(_ws_path(session_id)) as ws:
        assert ws.receive_json()["action"] == "subscribed"
        snapshot = ws.receive_json()["payload"]
        assert snapshot["type"] == "MESSAGES_SNAPSHOT"
        assert [(m["role"], m["content"]) for m in snapshot["messages"]] == [("user", "你好")]
        events = _run(ws, session_id, message["messageId"], "你好")
    types = [event["type"] for event in events]
    assert types[0] == "RUN_STARTED" and types[-1] == "RUN_FINISHED"
    assert "TEXT_MESSAGE_CONTENT" in types and "TOOL_CALL_START" not in types
    text = "".join(event.get("delta", "") for event in events if event["type"] == "TEXT_MESSAGE_CONTENT")
    assert text.strip() and "【模拟回复" not in text and "脚本生成" not in text
    stored = client.get(f"/api/v1/agent-sessions/{session_id}").json()["messages"]
    assert [m["role"] for m in stored] == ["USER", "ASSISTANT"]
    assert stored[1]["content"] == text
    assert stored[1]["payload"]["generatedByServer"] is True and stored[1]["payload"]["simulated"] is True


def test_ws_tool_call_streams_and_persists_card_action(app_client) -> None:
    client, emails = app_client
    session_id, message = _setup(client, emails, "帮我重新调整计划")
    with client.websocket_connect(_ws_path(session_id)) as ws:
        ws.receive_json()
        ws.receive_json()
        events = _run(ws, session_id, message["messageId"], "帮我重新调整计划")
    types = [event["type"] for event in events]
    assert "TOOL_CALL_START" in types and "TOOL_CALL_RESULT" in types and types[-1] == "RUN_FINISHED"
    call = next(event for event in events if event["type"] == "TOOL_CALL_START")
    assert call["toolCallName"] == "prepare_plan_review"
    stored = client.get(f"/api/v1/agent-sessions/{session_id}").json()["messages"][-1]
    assert stored["payload"]["usedTools"] == ["prepare_plan_review"]
    assert stored["payload"]["action"] == {"type": "plan_review", "intent": "帮我重新调整计划"}


def test_ws_refuses_stale_or_foreign_message_and_writes_nothing(app_client) -> None:
    client, emails = app_client
    session_id, message = _setup(client, emails, "第一条")
    newer = _append(client, session_id, "USER", "第二条", str(uuid.uuid4())).json()["message"]
    with client.websocket_connect(_ws_path(session_id)) as ws:
        ws.receive_json()
        ws.receive_json()
        events = _run(ws, session_id, message["messageId"], "第一条")
    assert events[-1]["type"] == "RUN_ERROR" and "latest" in events[-1]["message"]
    with client.websocket_connect(_ws_path(session_id)) as ws:
        ws.receive_json()
        ws.receive_json()
        events = _run(ws, session_id, newer["messageId"], "第二条")
    assert events[-1]["type"] == "RUN_FINISHED"
    stored = client.get(f"/api/v1/agent-sessions/{session_id}").json()["messages"]
    assert [m["role"] for m in stored] == ["USER", "USER", "ASSISTANT"]


def test_ws_requires_a_session_cookie(app_client) -> None:
    client, emails = app_client
    session_id, _ = _setup(client, emails, "你好")
    fresh = TestClient(client.app)
    with pytest.raises(WebSocketDisconnect) as closed:
        with fresh.websocket_connect(_ws_path(session_id)) as ws:
            ws.receive_json()
    assert closed.value.code == 4401


def test_ws_rejects_another_users_session(app_client) -> None:
    client, emails = app_client
    session_id, _ = _setup(client, emails, "你好")
    other = TestClient(client.app)
    other.get("/api/v1/auth/csrf")
    other_emails: list[str] = []
    _register(other, other_emails, tag="ws-other")
    emails.extend(other_emails)
    with other.websocket_connect(_ws_path(session_id)) as ws:
        first = ws.receive_json()
    assert first["action"] == "error"
    assert "Not allowed" in first["payload"]["detail"]


def test_ws_then_http_reply_replays_same_idempotency_key(app_client) -> None:
    client, emails = app_client
    session_id, message = _setup(client, emails, "你好")
    with client.websocket_connect(_ws_path(session_id)) as ws:
        ws.receive_json()
        ws.receive_json()
        events = _run(ws, session_id, message["messageId"], "你好")
    assert events[-1]["type"] == "RUN_FINISHED"
    replay = client.post(
        f"/api/v1/agent-sessions/{session_id}/messages/{message['messageId']}/reply",
        headers={"X-XSRF-TOKEN": client.cookies.get("XSRF-TOKEN", "")},
    )
    assert replay.status_code == 200
    body = replay.json()
    assert body["replayed"] is True
    assert body["message"]["role"] == "ASSISTANT"


def test_ws_rejects_disallowed_origin_and_fails_closed_when_empty() -> None:
    _require_database()
    # 1. Explicit CORS whitelist: allow :8080, reject cross-origin.
    settings = Settings.from_env().model_copy(
        update={"cors_origins": "http://localhost:5173,http://localhost:8080"}
    )
    app = create_app(settings)
    emails: list[str] = []
    with TestClient(app) as client:
        session_id, _ = _setup(client, emails, "你好")
        with pytest.raises(WebSocketDisconnect) as closed:
            with client.websocket_connect(_ws_path(session_id), headers={"Origin": "https://evil.example"}) as ws:
                ws.receive_json()
        assert closed.value.code == 4403
        with client.websocket_connect(_ws_path(session_id), headers={"Origin": "http://localhost:8080"}) as ws:
            assert ws.receive_json()["action"] == "subscribed"

    # 2. Empty CORS_ORIGINS: fail-closed, only strict same-origin matching Host passes.
    empty_app = create_app(Settings.from_env().model_copy(update={"cors_origins": ""}))
    with TestClient(empty_app) as client:
        session_id, _ = _setup(client, emails, "你好")
        with pytest.raises(WebSocketDisconnect) as closed:
            with client.websocket_connect(_ws_path(session_id), headers={"Origin": "https://evil.example"}) as ws:
                ws.receive_json()
        assert closed.value.code == 4403
        with client.websocket_connect(_ws_path(session_id), headers={"Origin": "http://testserver"}) as ws:
            assert ws.receive_json()["action"] == "subscribed"


def test_ws_redacts_internal_exception_details_from_run_error(app_client, monkeypatch) -> None:
    from pydantic_ai.models.function import FunctionModel

    from app.services.ag_ui import goalroute_topic

    def _boom_sync(_messages, _info):
        raise RuntimeError("upstream provider failed at internal-gateway.local/v1 (trace=sensitive-detail)")

    async def _boom_stream(_messages, _info):
        raise RuntimeError("upstream provider failed at internal-gateway.local/v1 (trace=sensitive-detail)")
        yield ""  # pragma: no cover

    monkeypatch.setattr(
        goalroute_topic,
        "resolve_model",
        lambda _cfg: FunctionModel(_boom_sync, stream_function=_boom_stream),
    )
    client, emails = app_client
    session_id, message = _setup(client, emails, "你好")
    with client.websocket_connect(_ws_path(session_id)) as ws:
        ws.receive_json()
        ws.receive_json()
        events = _run(ws, session_id, message["messageId"], "你好")
    assert events[-1]["type"] == "RUN_ERROR"
    msg = events[-1]["message"]
    assert "internal-gateway.local" not in msg and "sensitive-detail" not in msg
    assert msg == goalroute_topic.SAFE_WS_ERROR
