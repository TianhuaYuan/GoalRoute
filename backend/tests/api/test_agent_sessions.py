"""R12 minimal agent-session API contract.

Covers create / list isolation / detail with transcript / append with
server-assigned sequence and idempotent replay / cross-account 404 / title cap.
"""

from __future__ import annotations

import os
import uuid
from collections.abc import Iterator
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, date, datetime, timedelta
from threading import Barrier

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, text
from sqlalchemy.exc import IntegrityError

from app.core.config import Settings
from app.core.db import session_scope
from app.main import create_app

CSRF_COOKIE = "XSRF-TOKEN"
CSRF_HEADER = "X-XSRF-TOKEN"
PASSWORD = "correct-horse-battery"


def _require_database() -> None:
    url = os.environ.get("DATABASE_URL", "")
    if not url.startswith("postgresql"):
        pytest.skip("DATABASE_URL is not a PostgreSQL URL")
    engine = create_engine(url)
    try:
        with engine.connect() as connection:
            connection.execute(text("SELECT 1"))
    except Exception:
        engine.dispose()
        pytest.skip("PostgreSQL is not reachable")
    engine.dispose()


@pytest.fixture()
def app_client() -> Iterator[tuple[TestClient, list[str]]]:
    _require_database()
    app = create_app(Settings.from_env())
    emails: list[str] = []
    with TestClient(app) as client:
        try:
            yield client, emails
        finally:
            _cleanup(app, emails)


def _cleanup(app, emails: list[str]) -> None:
    with session_scope(app.state.session_factory) as session:
        ids = [
            row[0]
            for email in emails
            for row in session.execute(
                text("SELECT id FROM users WHERE lower(email) = :email"),
                {"email": email},
            ).all()
        ]
        if not ids:
            return
        for statement in (
            "DELETE FROM agent_messages WHERE user_id = ANY(:ids)",
            "DELETE FROM agent_sessions WHERE user_id = ANY(:ids)",
            "DELETE FROM execution_logs WHERE user_id = ANY(:ids)",
            "DELETE FROM goal_audits WHERE user_id = ANY(:ids)",
            "DELETE FROM confirmation_executions WHERE user_id = ANY(:ids)",
            "DELETE FROM proposals WHERE user_id = ANY(:ids)",
            "DELETE FROM planning_attempts WHERE user_id = ANY(:ids)",
            "DELETE FROM tasks WHERE goal_id IN (SELECT id FROM goals WHERE user_id = ANY(:ids))",
            "DELETE FROM stages WHERE goal_id IN (SELECT id FROM goals WHERE user_id = ANY(:ids))",
            "DELETE FROM goals WHERE user_id = ANY(:ids)",
            "DELETE FROM users WHERE id = ANY(:ids)",
        ):
            session.execute(text(statement), {"ids": ids})
        session.commit()


def _headers(client: TestClient) -> dict[str, str]:
    if client.cookies.get(CSRF_COOKIE) is None:
        assert client.get("/api/v1/auth/csrf").status_code == 204
    return {CSRF_HEADER: client.cookies.get(CSRF_COOKIE) or ""}


def _register(client: TestClient, emails: list[str], tag: str = "sessions") -> None:
    email = f"{tag}-{uuid.uuid4().hex}@example.com"
    emails.append(email)
    response = client.post(
        "/api/v1/auth/register",
        json={"email": email, "password": PASSWORD, "displayName": "Sessions"},
        headers=_headers(client),
    )
    assert response.status_code == 201, response.text


def _goal(client: TestClient) -> dict:
    response = client.post(
        "/api/v1/goals",
        json={
            "title": "Session goal",
            "description": "Goal used by agent session tests.",
            "category": "learning",
            "priority": "NORMAL",
            "dueDate": (date.today() + timedelta(days=30)).isoformat(),
            "weeklyAvailableMinutes": 300,
            "completionCriteria": "Explain it without notes.",
        },
        headers=_headers(client),
    )
    assert response.status_code == 201, response.text
    return response.json()


def _create_session(client: TestClient, **payload) -> dict:
    response = client.post("/api/v1/agent-sessions", json=payload, headers=_headers(client))
    assert response.status_code == 201, response.text
    return response.json()


def test_session_creation_reuses_key_and_rejects_changed_request(app_client):
    client, emails = app_client
    _register(client, emails)
    goal = _goal(client)
    key = str(uuid.uuid4())
    headers = {**_headers(client), 'Idempotency-Key': key}
    payload = {'goalId': goal['goalId'], 'title': None}
    first = client.post('/api/v1/agent-sessions', json=payload, headers=headers)
    second = client.post('/api/v1/agent-sessions', json=payload, headers=headers)
    assert first.status_code == second.status_code == 201
    assert first.json()['sessionId'] == second.json()['sessionId']
    assert client.get('/api/v1/agent-sessions').json()['total'] == 1
    conflict = client.post('/api/v1/agent-sessions', json={**payload, 'title': 'Different'}, headers=headers)
    assert conflict.status_code == 409
    assert conflict.json()['error']['code'] == 'IDEMPOTENCY_KEY_REUSED'
    concurrent_headers = {**_headers(client), 'Idempotency-Key': str(uuid.uuid4())}
    with ThreadPoolExecutor(max_workers=2) as pool:
        responses = list(pool.map(lambda _: client.post('/api/v1/agent-sessions', json=payload, headers=concurrent_headers), range(2)))
    assert [response.status_code for response in responses] == [201, 201]
    assert responses[0].json()['sessionId'] == responses[1].json()['sessionId']
    assert client.get('/api/v1/agent-sessions').json()['total'] == 2


def test_session_creation_key_is_user_scoped_and_validated(app_client):
    client, emails = app_client
    _register(client, emails)
    goal = _goal(client)
    key = str(uuid.uuid4())
    payload = {'goalId': goal['goalId'], 'title': None}
    malformed = client.post('/api/v1/agent-sessions', json=payload,
                            headers={**_headers(client), 'Idempotency-Key': 'not-a-uuid'})
    assert malformed.status_code == 400
    assert client.get('/api/v1/agent-sessions').json()['total'] == 0
    first = client.post('/api/v1/agent-sessions', json=payload, headers={**_headers(client), 'Idempotency-Key': key})
    assert first.status_code == 201
    with TestClient(client.app) as other:
        _register(other, emails)
        other_headers = {**_headers(other), 'Idempotency-Key': key}
        assert other.post('/api/v1/agent-sessions', json=payload, headers=other_headers).status_code == 404
        other_goal = _goal(other)
        second = other.post('/api/v1/agent-sessions', json={'goalId': other_goal['goalId']}, headers=other_headers)
        assert second.status_code == 201
        assert second.json()['sessionId'] != first.json()['sessionId']
        assert other.get('/api/v1/agent-sessions').json()['total'] == 1


def test_general_session_can_reply_with_owned_goal_overview(app_client, monkeypatch):
    client, emails = app_client
    _register(client, emails)
    _goal(client)
    with TestClient(client.app) as other:
        _register(other, emails)
        _goal(other)
    session_id = _create_session(client)['sessionId']
    message = _append(client, session_id, 'USER', '我有哪些目标？', str(uuid.uuid4())).json()['message']
    def fake_reply(settings, context, history):
        assert context['goal'] == {} and context['plan'] == {}
        assert len(context['goalOverview']['items']) == 1
        return '你有一个目标。', ['get_goals_overview'], None
    monkeypatch.setattr('app.api.routes.agent_sessions.reply', fake_reply)
    result = client.post(f"/api/v1/agent-sessions/{session_id}/messages/{message['messageId']}/reply", headers=_headers(client))
    assert result.status_code == 200, result.text
    assert result.json()['message']['payload']['goalOverview']['items'][0]['goalTitle'] == 'Session goal'
    with TestClient(client.app) as other:
        _register(other, emails)
        assert other.get(f'/api/v1/agent-sessions/{session_id}').status_code == 404


def _append(
    client: TestClient,
    session_id: str,
    role: str,
    content: str,
    key: str | None = None,
) -> object:
    headers = _headers(client)
    if key is not None:
        headers["Idempotency-Key"] = key
    return client.post(
        f"/api/v1/agent-sessions/{session_id}/messages",
        json={"role": role, "content": content},
        headers=headers,
    )


def test_session_list_filters_by_owned_goal_before_pagination(app_client) -> None:
    client, emails = app_client
    _register(client, emails)
    first, second = _goal(client), _goal(client)
    first_sessions = [_create_session(client, goalId=first["goalId"]) for _ in range(2)]
    _create_session(client, goalId=second["goalId"])
    general = _create_session(client)
    page = client.get('/api/v1/agent-sessions', params={'scope': 'general'})
    assert page.json()['total'] == 1
    assert page.json()['items'][0]['sessionId'] == general['sessionId']
    assert client.get('/api/v1/agent-sessions', params={'scope': 'general', 'goalId': first['goalId']}).status_code == 400
    page = client.get("/api/v1/agent-sessions", params={"goalId": first["goalId"], "limit": 1})
    assert page.status_code == 200
    assert page.json()["total"] == 2
    assert page.json()["items"][0]["sessionId"] in {item["sessionId"] for item in first_sessions}
    next_page = client.get("/api/v1/agent-sessions", params={"goalId": first["goalId"], "limit": 1, "offset": 1})
    assert next_page.json()["total"] == 2
    assert next_page.json()["items"][0]["sessionId"] != page.json()["items"][0]["sessionId"]
    assert client.get("/api/v1/agent-sessions").json()["total"] == 4
    with TestClient(client.app) as other:
        _register(other, emails, "filter-intruder")
        assert other.get("/api/v1/agent-sessions", params={"goalId": first["goalId"]}).status_code == 404


def test_rename_session_requires_ownership_and_valid_title(app_client) -> None:
    client, emails = app_client
    _register(client, emails)
    item = _create_session(client, title='Old title')
    path = f"/api/v1/agent-sessions/{item['sessionId']}"
    assert client.patch(path, json={'title': '   '}, headers=_headers(client)).status_code == 422
    updated = client.patch(path, json={'title': '  New title  '}, headers=_headers(client))
    assert updated.status_code == 200
    assert updated.json()['title'] == 'New title'
    assert client.get(path).json()['title'] == 'New title'
    assert client.get('/api/v1/agent-sessions', params={'search': 'New title'}).json()['total'] == 1
    with TestClient(client.app) as other:
        _register(other, emails, 'rename-intruder')
        assert other.patch(path, json={'title': 'Forbidden'}, headers=_headers(other)).status_code == 404


def test_session_search_is_scoped_and_paginates_literal_titles(app_client) -> None:
    client, emails = app_client
    _register(client, emails)
    goal = _goal(client)
    first = _create_session(client, goalId=goal['goalId'], title='Python 100% 计划')
    _create_session(client, title='Python 100% 复习')
    _create_session(client, title='Python 1000 练习')
    page = client.get('/api/v1/agent-sessions', params={'search': '100%', 'limit': 1})
    assert page.status_code == 200
    assert page.json()['total'] == 2
    assert len(page.json()['items']) == 1
    scoped = client.get('/api/v1/agent-sessions', params={'search': 'python', 'goalId': goal['goalId']})
    assert scoped.json()['total'] == 1
    assert scoped.json()['items'][0]['sessionId'] == first['sessionId']
    with TestClient(client.app) as other:
        _register(other, emails, 'search-intruder')
        assert other.get('/api/v1/agent-sessions', params={'search': 'Python'}).json()['total'] == 0


def test_assistant_observations_prioritize_overdue_and_blocked_goals(app_client) -> None:
    from zoneinfo import ZoneInfo

    from sqlalchemy import select

    from app.models.entities import Goal, Stage, Task

    client, emails = app_client
    _register(client, emails)
    upcoming, blocked, overdue = (_goal(client) for _ in range(3))
    with session_scope(client.app.state.session_factory) as db:
        for goal, status, due in [
            (upcoming, 'TODO', datetime.now(UTC).astimezone(ZoneInfo('Asia/Shanghai')).date()),
            (blocked, 'BLOCKED', None),
            (overdue, 'TODO', date(2000, 1, 1)),
        ]:
            row = db.execute(select(Goal).where(Goal.public_id == goal['goalId'])).scalar_one()
            stage = Stage(goal_id=row.id, title='Stage', order_index=1)
            db.add(stage)
            db.flush()
            db.add(Task(goal_id=row.id, stage_id=stage.id, title='Task', status=status,
                        due_date=due, priority='NORMAL', planned_minutes=30, completion_criteria='Done'))
        db.commit()
    response = client.get('/api/v1/assistant/observations')
    assert response.status_code == 200
    assert [item['goalId'] for item in response.json()['items']] == [overdue['goalId'], blocked['goalId'], upcoming['goalId']]


def test_assistant_observations_are_user_scoped_and_exclude_completed(app_client, monkeypatch) -> None:
    from sqlalchemy import select

    from app.models.entities import Goal, Stage, Task

    client, emails = app_client
    _register(client, emails)
    goal = _goal(client)
    with session_scope(client.app.state.session_factory) as db:
        row = db.execute(select(Goal).where(Goal.public_id == goal["goalId"])).scalar_one()
        stage = Stage(goal_id=row.id, title="Stage", order_index=1)
        db.add(stage)
        db.flush()
        for status, due in [("BLOCKED", date(2000, 1, 1)), ("COMPLETED", date(2000, 1, 1)),
                            ("TODO", date(2100, 1, 1))]:
            db.add(Task(goal_id=row.id, stage_id=stage.id, title="练习", status=status,
                        due_date=due, priority="NORMAL", planned_minutes=30, completion_criteria="完成"))
        db.commit()
    result = client.get('/api/v1/assistant/observations')
    assert result.status_code == 200
    assert result.json()["items"] == [{"goalId": goal["goalId"], "goalTitle": goal["title"],
                                       "blockedCount": 1, "overdueCount": 1, "dueTodayCount": 0, "dueSoonCount": 0}]
    assert result.json()["timezone"] == "Asia/Shanghai"
    conversation = _create_session(client, goalId=goal["goalId"])["sessionId"]
    message = _append(client, conversation, "USER", "哪些目标受阻？", str(uuid.uuid4())).json()["message"]
    def owner_reply(settings, context, history):
        return "有受阻任务。", ["get_goal_observations", "get_goals_overview"], None
    monkeypatch.setattr("app.api.routes.agent_sessions.reply", owner_reply)
    path = f"/api/v1/agent-sessions/{conversation}/messages/{message['messageId']}/reply"
    response = client.post(path, headers=_headers(client))
    snapshot = response.json()["message"]["payload"]["goalObservations"]
    overview = response.json()["message"]["payload"]["goalOverview"]
    assert overview["items"][0]["taskCount"] == 3
    assert overview["items"][0]["completedCount"] == 1
    assert snapshot["items"] == result.json()["items"]
    assert client.get(f"/api/v1/agent-sessions/{conversation}").json()["messages"][-1]["payload"]["goalObservations"] == snapshot
    assert client.post(path, headers=_headers(client)).json()["message"]["payload"]["goalObservations"] == snapshot
    with TestClient(client.app) as other:
        assert other.get('/api/v1/assistant/observations').status_code == 401
        _register(other, emails, "observation-intruder")
        assert other.get('/api/v1/assistant/observations').json()["items"] == []
        other_goal = _goal(other)
        other_session = _create_session(other, goalId=other_goal["goalId"])["sessionId"]
        msg = _append(other, other_session, "USER", "哪些目标受阻？", str(uuid.uuid4())).json()["message"]
        seen = []
        def fake_reply(settings, context, history):
            seen.append(context["goalObservations"])
            assert [item["goalId"] for item in context["goalOverview"]["items"]] == [other_goal["goalId"]]
            assert context["goalOverview"]["items"][0]["taskCount"] == 0
            return "没有受阻目标。", ["get_goal_observations"], None
        monkeypatch.setattr("app.api.routes.agent_sessions.reply", fake_reply)
        assert other.post(f"/api/v1/agent-sessions/{other_session}/messages/{msg['messageId']}/reply", headers=_headers(other)).status_code == 200
        assert seen[0]["items"] == []


@pytest.mark.parametrize("timezone,expected", [("Asia/Shanghai", 1), ("America/Los_Angeles", 0)])
def test_observations_use_users_local_date(app_client, monkeypatch, timezone, expected) -> None:
    from sqlalchemy import select

    from app.models.entities import Goal, Stage, Task

    client, emails = app_client
    _register(client, emails)
    goal = _goal(client)
    with session_scope(client.app.state.session_factory) as db:
        db.execute(text("UPDATE users SET timezone = :zone WHERE lower(email) = :email"),
                   {"zone": timezone, "email": emails[-1]})
        row = db.execute(select(Goal).where(Goal.public_id == goal["goalId"])).scalar_one()
        stage = Stage(goal_id=row.id, title="Stage", order_index=1)
        db.add(stage)
        db.flush()
        db.add(Task(goal_id=row.id, stage_id=stage.id, title="练习", status="TODO",
                    due_date=date(2026, 11, 30), priority="NORMAL", planned_minutes=30, completion_criteria="完成"))
        db.commit()
    class FixedDatetime(datetime):
        @classmethod
        def now(cls, tz=None):
            return cls(2026, 12, 1, 1, tzinfo=UTC).astimezone(tz)
    monkeypatch.setattr("app.api.routes.assistant.datetime", FixedDatetime)
    response = client.get('/api/v1/assistant/observations')
    assert response.status_code == 200
    assert response.json()["timezone"] == timezone
    assert sum(item["overdueCount"] for item in response.json()["items"]) == expected


def test_observations_classify_today_and_configured_future_window(app_client, monkeypatch) -> None:
    from sqlalchemy import select

    from app.models.entities import Goal, Stage, Task

    client, emails = app_client
    _register(client, emails)
    goal = _goal(client)
    client.app.state.settings.due_soon_days = 2
    with session_scope(client.app.state.session_factory) as db:
        row = db.execute(select(Goal).where(Goal.public_id == goal["goalId"])).scalar_one()
        stage = Stage(goal_id=row.id, title="Stage", order_index=1)
        db.add(stage)
        db.flush()
        for status, due in [("TODO", date(2026, 12, 1)), ("TODO", date(2026, 12, 3)),
                            ("TODO", date(2026, 12, 4)), ("COMPLETED", date(2026, 12, 1))]:
            db.add(Task(goal_id=row.id, stage_id=stage.id, title="练习", status=status,
                        due_date=due, priority="NORMAL", planned_minutes=30, completion_criteria="完成"))
        db.commit()
    class FixedDatetime(datetime):
        @classmethod
        def now(cls, tz=None):
            return cls(2026, 12, 1, 1, tzinfo=UTC).astimezone(tz)
    monkeypatch.setattr("app.api.routes.assistant.datetime", FixedDatetime)
    response = client.get('/api/v1/assistant/observations').json()
    assert response["dueSoonDays"] == 2
    assert response["items"][0]["dueTodayCount"] == 1
    assert response["items"][0]["dueSoonCount"] == 1
    assert response["items"][0]["overdueCount"] == 0


def test_goal_draft_endpoint_requires_auth_and_csrf_and_does_not_create_goal(app_client, monkeypatch) -> None:
    from app.services.goal_draft import GoalDraft

    client, emails = app_client
    assert client.post('/api/v1/assistant/goal-draft', json={"text": "学 Python"}).status_code == 401
    _register(client, emails)
    assert client.post('/api/v1/assistant/goal-draft', json={"text": "学 Python"}).status_code == 403
    before = client.get('/api/v1/goals').json()
    seen = []
    def fake_extract(settings, text, today, timezone):
        seen.append((text, today, timezone))
        return GoalDraft(title="学 Python", weeklyAvailableMinutes=240)
    monkeypatch.setattr("app.api.routes.assistant.extract_goal_draft", fake_extract)
    response = client.post('/api/v1/assistant/goal-draft', json={"text": "学 Python，每周 4 小时"}, headers=_headers(client))
    assert response.status_code == 200
    assert response.json()["title"] == "学 Python" and response.json()["weeklyAvailableMinutes"] == 240
    assert response.json()["dueDate"] is None
    assert seen[0][2] == "Asia/Shanghai"
    assert client.get('/api/v1/goals').json() == before
    assert client.post('/api/v1/assistant/goal-draft', json={"text": "   "}, headers=_headers(client)).status_code == 422


def test_assistant_preferences_are_user_scoped_and_shared_with_calendar_and_chat(app_client, monkeypatch) -> None:
    client, emails = app_client
    _register(client, emails)
    goal = _goal(client)
    assert client.get('/api/v1/assistant/preferences').json()["dueSoonDays"] is None
    assert client.put('/api/v1/assistant/preferences', json={"dueSoonDays": 7}).status_code == 403
    assert client.put('/api/v1/assistant/preferences', json={"dueSoonDays": 31}, headers=_headers(client)).status_code == 422
    updated = client.put('/api/v1/assistant/preferences', json={"dueSoonDays": 7}, headers=_headers(client))
    assert updated.json() == {"dueSoonDays": 7, "effectiveDueSoonDays": 7}
    assert client.get('/api/v1/assistant/observations').json()["dueSoonDays"] == 7
    assert client.get(f"/api/v1/goals/{goal['goalId']}/calendar").json()["dueSoonDays"] == 7
    session_id = _create_session(client, goalId=goal["goalId"])["sessionId"]
    message = _append(client, session_id, "USER", "看看任务", str(uuid.uuid4())).json()["message"]
    def fake_reply(settings, context, history):
        assert context["goalObservations"]["dueSoonDays"] == 7
        return "好的。", [], None
    monkeypatch.setattr("app.api.routes.agent_sessions.reply", fake_reply)
    assert client.post(f"/api/v1/agent-sessions/{session_id}/messages/{message['messageId']}/reply", headers=_headers(client)).status_code == 200
    with TestClient(client.app) as other:
        _register(other, emails, "preference-other")
        assert other.get('/api/v1/assistant/preferences').json()["dueSoonDays"] is None
        assert other.get('/api/v1/assistant/observations').json()["dueSoonDays"] == client.app.state.settings.due_soon_days
    reset = client.put('/api/v1/assistant/preferences', json={"dueSoonDays": None}, headers=_headers(client))
    assert reset.json()["dueSoonDays"] is None
    assert reset.json()["effectiveDueSoonDays"] == client.app.state.settings.due_soon_days


def test_chat_new_goal_draft_does_not_create_goal_and_survives_reload(app_client, monkeypatch) -> None:
    client, emails = app_client
    _register(client, emails)
    goal = _goal(client)
    session_id = _create_session(client, goalId=goal["goalId"])["sessionId"]
    msg = _append(client, session_id, "USER", "新建绘画目标", str(uuid.uuid4())).json()["message"]
    def fake_reply(settings, context, history):
        return "请检查草稿。", ["prepare_goal_creation"], {"type": "goal_creation", "intent": "新建绘画目标",
            "draft": {"title": "学习绘画", "category": None, "priority": None, "dueDate": None,
                      "weeklyAvailableMinutes": None, "completionCriteria": None}}
    monkeypatch.setattr("app.api.routes.agent_sessions.reply", fake_reply)
    before = client.get('/api/v1/goals').json()
    response = client.post(f"/api/v1/agent-sessions/{session_id}/messages/{msg['messageId']}/reply", headers=_headers(client))
    assert response.status_code == 200
    action = response.json()["message"]["payload"]["action"]
    assert action["type"] == "goal_creation" and action["draft"]["title"] == "学习绘画"
    assert client.get('/api/v1/goals').json() == before
    assert client.get(f"/api/v1/agent-sessions/{session_id}").json()["messages"][-1]["payload"]["action"] == action
    draft_id = response.json()['message']['messageId']
    body = {'title': '学习绘画', 'category': '学习', 'priority': 'NORMAL', 'sourceMessageId': draft_id}
    with ThreadPoolExecutor(max_workers=2) as pool:
        results = list(pool.map(lambda _: client.post('/api/v1/goals', json=body, headers=_headers(client)), range(2)))
    assert [r.status_code for r in results] == [201, 201]
    assert results[0].json()['goalId'] == results[1].json()['goalId']
    assert client.post('/api/v1/goals', json={**body, 'title': '另一个目标'}, headers=_headers(client)).status_code == 409
    assert len(client.get('/api/v1/goals').json()) == len(before) + 1
    assert client.get(f'/api/v1/agent-sessions/{session_id}').json()['messages'][-1]['payload']['createdGoalId'] == results[0].json()['goalId']
    with TestClient(client.app, base_url='https://testserver') as other:
        _register(other, emails, 'draft-intruder')
        assert other.post('/api/v1/goals', json=body, headers=_headers(other)).status_code == 404
    from sqlalchemy import delete

    from app.models.entities import Goal
    created_id = results[0].json()['goalId']
    with session_scope(client.app.state.session_factory) as db:
        db.execute(delete(Goal).where(Goal.public_id == created_id))
        db.commit()
    payload = client.get(f'/api/v1/agent-sessions/{session_id}').json()['messages'][-1]['payload']
    assert payload['actionResult'] == 'goal_unavailable'


def test_chat_reminder_draft_requires_confirmation_and_detects_conflict(app_client, monkeypatch) -> None:
    client, emails = app_client
    _register(client, emails)
    goal = _goal(client)
    session_id = _create_session(client, goalId=goal["goalId"])["sessionId"]
    def fake_reply(settings, context, history):
        return "请确认。", ["prepare_reminder_window"], {"type": "reminder_window",
            "before": context["assistantPreferences"]["dueSoonDays"], "after": 7,
            "defaultDays": context["assistantPreferences"]["defaultDueSoonDays"]}
    monkeypatch.setattr("app.api.routes.agent_sessions.reply", fake_reply)
    msg = _append(client, session_id, "USER", "提前七天提醒", str(uuid.uuid4())).json()["message"]
    reply = client.post(f"/api/v1/agent-sessions/{session_id}/messages/{msg['messageId']}/reply", headers=_headers(client))
    action = reply.json()["message"]["payload"]["action"]
    assert action["before"] is None and action["after"] == 7
    assert client.get('/api/v1/assistant/preferences').json()["dueSoonDays"] is None
    assert client.put('/api/v1/assistant/preferences', json={"dueSoonDays": 5}, headers=_headers(client)).status_code == 200
    stale = client.put('/api/v1/assistant/preferences', json={"dueSoonDays": 7, "expectedDueSoonDays": None}, headers=_headers(client))
    assert stale.status_code == 409
    assert client.get('/api/v1/assistant/preferences').json()["dueSoonDays"] == 5
    assert client.get(f"/api/v1/agent-sessions/{session_id}").json()["messages"][-1]["payload"]["actionResult"] == "changed"
    confirmed = client.put('/api/v1/assistant/preferences', json={"dueSoonDays": 7, "expectedDueSoonDays": 5}, headers=_headers(client))
    assert confirmed.status_code == 200
    assert client.get(f"/api/v1/agent-sessions/{session_id}").json()["messages"][-1]["payload"]["actionResult"] == "current_value_matches"


def test_first_user_message_titles_unnamed_session_without_overwriting_explicit_title(app_client) -> None:
    client, emails = app_client
    _register(client, emails)
    unnamed = _create_session(client)
    explicit = _create_session(client, title="自己的标题")
    assert _append(client, unnamed["sessionId"], "SYSTEM", "系统消息", str(uuid.uuid4())).status_code == 201
    assert client.get(f"/api/v1/agent-sessions/{unnamed['sessionId']}").json()["title"] is None
    text = "  帮我规划\n  " + "学习" * 30
    key = str(uuid.uuid4())
    assert _append(client, unnamed["sessionId"], "USER", text, key).status_code == 201
    expected = " ".join(text.split())[:40]
    assert client.get(f"/api/v1/agent-sessions/{unnamed['sessionId']}").json()["title"] == expected
    assert _append(client, unnamed["sessionId"], "USER", text, key).status_code == 200
    assert _append(client, unnamed["sessionId"], "USER", "新的问题", str(uuid.uuid4())).status_code == 201
    assert client.get(f"/api/v1/agent-sessions/{unnamed['sessionId']}").json()["title"] == expected
    assert _append(client, explicit["sessionId"], "USER", "新的问题", str(uuid.uuid4())).status_code == 201
    assert client.get(f"/api/v1/agent-sessions/{explicit['sessionId']}").json()["title"] == "自己的标题"


def test_chat_reply_replays_and_keeps_business_state(app_client, monkeypatch) -> None:
    client, emails = app_client
    _register(client, emails)
    goal = _goal(client)
    conversation = _create_session(client, goalId=goal["goalId"])
    session_id = conversation["sessionId"]
    message = _append(client, session_id, "USER", "如何调整？", str(uuid.uuid4())).json()["message"]
    before = client.get(f"/api/v1/goals/{goal['goalId']}").json()
    calls = []

    def fake_reply(settings, context, history):
        calls.append((context, history))
        return "请先审阅调整方案。", ["get_current_plan"], None

    monkeypatch.setattr("app.api.routes.agent_sessions.reply", fake_reply)
    path = f"/api/v1/agent-sessions/{session_id}/messages/{message['messageId']}/reply"
    first = client.post(path, headers=_headers(client))
    second = client.post(path, headers=_headers(client))
    assert first.status_code == second.status_code == 200
    assert first.json()["message"]["content"] == "请先审阅调整方案。"
    assert first.json()["message"]["payload"]["usedTools"] == ["get_current_plan"]
    assert "goalObservations" not in first.json()["message"]["payload"]
    assert second.json()["replayed"] is True
    assert second.json()["message"]["payload"]["usedTools"] == ["get_current_plan"]
    assert client.get(f"/api/v1/agent-sessions/{session_id}").json()["messages"][-1]["payload"]["usedTools"] == ["get_current_plan"]
    assert len(calls) == 1
    assert calls[0][0]["goal"]["title"] == goal["title"]
    assert calls[0][1][-1]["content"] == "如何调整？"
    assert client.get(f"/api/v1/goals/{goal['goalId']}").json() == before

    with TestClient(client.app) as other:
        _register(other, emails, "chat-intruder")
        assert other.post(path, headers=_headers(other)).status_code == 404


@pytest.mark.parametrize("timezone,expected", [("Asia/Shanghai", "2026-12-01"),
                                               ("America/Los_Angeles", "2026-11-30")])
def test_chat_uses_users_local_date_at_utc_boundary(app_client, monkeypatch, timezone, expected) -> None:
    client, emails = app_client
    _register(client, emails)
    goal = _goal(client)
    session_id = _create_session(client, goalId=goal["goalId"])["sessionId"]
    message = _append(client, session_id, "USER", "明天完成", str(uuid.uuid4())).json()["message"]
    with session_scope(client.app.state.session_factory) as db:
        db.execute(text("UPDATE users SET timezone = :zone WHERE lower(email) = :email"),
                   {"zone": timezone, "email": emails[-1]})
        db.commit()
    class FixedDatetime(datetime):
        @classmethod
        def now(cls, tz=None):
            return cls(2026, 12, 1, 1, tzinfo=UTC).astimezone(tz)
    monkeypatch.setattr("app.api.routes.agent_sessions.datetime", FixedDatetime)
    seen = []
    def fake_reply(settings, context, history):
        seen.append(context)
        return "请确认日期。", [], None
    monkeypatch.setattr("app.api.routes.agent_sessions.reply", fake_reply)
    response = client.post(f"/api/v1/agent-sessions/{session_id}/messages/{message['messageId']}/reply", headers=_headers(client))
    assert response.status_code == 200
    assert seen[0]["today"] == expected
    assert seen[0]["timezone"] == timezone


def test_chat_failure_keeps_user_message_and_can_retry(app_client, monkeypatch) -> None:
    from app.services.providers import ProviderError

    client, emails = app_client
    _register(client, emails)
    goal = _goal(client)
    session_id = _create_session(client, goalId=goal["goalId"])["sessionId"]
    message = _append(client, session_id, "USER", "下一步？", str(uuid.uuid4())).json()["message"]
    path = f"/api/v1/agent-sessions/{session_id}/messages/{message['messageId']}/reply"

    def failure(*args):
        raise ProviderError("unavailable")

    monkeypatch.setattr("app.api.routes.agent_sessions.reply", failure)
    assert client.post(path, headers=_headers(client)).status_code == 502
    assert len(client.get(f"/api/v1/agent-sessions/{session_id}").json()["messages"]) == 1
    monkeypatch.setattr("app.api.routes.agent_sessions.reply", lambda *args: ("先完成当前任务。", [], None))
    assert client.post(path, headers=_headers(client)).status_code == 200


def test_chat_task_draft_requires_explicit_versioned_write(app_client, monkeypatch) -> None:
    from sqlalchemy import select

    from app.models.entities import Goal, Stage, Task

    client, emails = app_client
    _register(client, emails)
    goal = _goal(client)
    with session_scope(client.app.state.session_factory) as session:
        row = session.execute(select(Goal).where(Goal.public_id == goal["goalId"])).scalar_one()
        stage = Stage(goal_id=row.id, title="Stage", order_index=1)
        session.add(stage)
        session.flush()
        task = Task(goal_id=row.id, stage_id=stage.id, title="练习", status="TODO",
                    priority="NORMAL", planned_minutes=30, completion_criteria="完成")
        session.add(task)
        session.flush()
        task_id = task.public_id
        session.commit()
    conversation = _create_session(client, goalId=goal["goalId"])
    session_id = conversation["sessionId"]
    user_message = _append(client, session_id, "USER", "开始练习", str(uuid.uuid4())).json()["message"]

    def fake_reply(settings, context, history):
        snapshot = context["plan"]
        item = snapshot["tasks"][0]
        return "请确认", ["prepare_task_status"], {"type": "task_status", "taskId": item["taskId"],
            "title": item["title"], "before": item["status"], "after": "IN_PROGRESS",
            "sourceVersion": f"sv-{snapshot['revision']}"}

    monkeypatch.setattr("app.api.routes.agent_sessions.reply", fake_reply)
    response = client.post(f"/api/v1/agent-sessions/{session_id}/messages/{user_message['messageId']}/reply", headers=_headers(client))
    assert response.status_code == 200
    action = response.json()["message"]["payload"]["action"]
    assert "actionResult" not in client.get(f"/api/v1/agent-sessions/{session_id}").json()["messages"][-1]["payload"]
    before = client.get(f"/api/v1/goals/{goal['goalId']}").json()
    assert before["tasks"][0]["status"] == "TODO"
    update = client.patch(f"/api/v1/tasks/{task_id}", json={"status": action["after"],
                          "sourceVersion": action["sourceVersion"]}, headers=_headers(client))
    assert update.status_code == 200, update.text
    assert client.get(f"/api/v1/agent-sessions/{session_id}").json()["messages"][-1]["payload"]["actionResult"] == "updated"
    assert client.get(f"/api/v1/goals/{goal['goalId']}").json()["tasks"][0]["status"] == "IN_PROGRESS"
    stale = client.patch(f"/api/v1/tasks/{task_id}", json={"status": action["after"],
                         "sourceVersion": action["sourceVersion"]}, headers=_headers(client))
    assert stale.status_code == 409

    def fake_log_reply(settings, context, history):
        return "请确认记录", ["prepare_execution_log"], {"type": "execution_log", "taskId": task_id,
            "title": "练习", "actualMinutes": 30, "content": "阅读第一章", "blockedReason": None}

    monkeypatch.setattr("app.api.routes.agent_sessions.reply", fake_log_reply)
    log_message = _append(client, session_id, "USER", "记录阅读30分钟", str(uuid.uuid4())).json()["message"]
    log_reply = client.post(f"/api/v1/agent-sessions/{session_id}/messages/{log_message['messageId']}/reply", headers=_headers(client))
    assert log_reply.status_code == 200
    log_action = log_reply.json()["message"]["payload"]["action"]
    assert "actionResult" not in client.get(f"/api/v1/agent-sessions/{session_id}").json()["messages"][-1]["payload"]
    log_url = f"/api/v1/tasks/{task_id}/execution-logs"
    assert client.get(log_url).json()["items"] == []
    log_data = {"actualMinutes": log_action["actualMinutes"], "content": log_action["content"],
                "blockedReason": log_action["blockedReason"], "recordedAt": None}
    log_headers = {**_headers(client), "Idempotency-Key": log_action["idempotencyKey"]}
    first_log = client.post(log_url, json=log_data, headers=log_headers)
    second_log = client.post(log_url, json=log_data, headers=log_headers)
    assert first_log.status_code == 201 and second_log.status_code == 200
    assert second_log.json()["replayed"] is True
    assert len(client.get(log_url).json()["items"]) == 1
    assert client.get(f"/api/v1/agent-sessions/{session_id}").json()["messages"][-1]["payload"]["actionResult"] == "saved"

    def fake_edit_reply(settings, context, history):
        snapshot = context["plan"]
        item = snapshot["tasks"][0]
        return "请确认", ["prepare_task_edit"], {"type": "task_edit", "taskId": item["taskId"],
            "title": item["title"], "field": "plannedMinutes", "before": item["plannedMinutes"],
            "after": 90, "sourceVersion": f"sv-{snapshot['revision']}"}

    monkeypatch.setattr("app.api.routes.agent_sessions.reply", fake_edit_reply)
    edit_message = _append(client, session_id, "USER", "预计改为90分钟", str(uuid.uuid4())).json()["message"]
    edit_reply = client.post(f"/api/v1/agent-sessions/{session_id}/messages/{edit_message['messageId']}/reply", headers=_headers(client))
    assert edit_reply.status_code == 200
    edit = edit_reply.json()["message"]["payload"]["action"]
    assert client.get(f"/api/v1/goals/{goal['goalId']}").json()["tasks"][0]["plannedMinutes"] == 30
    edit_payload = {"sourceVersion": edit["sourceVersion"], edit["field"]: edit["after"]}
    assert client.patch(f"/api/v1/tasks/{task_id}", json=edit_payload, headers=_headers(client)).status_code == 200
    assert client.patch(f"/api/v1/tasks/{task_id}", json=edit_payload, headers=_headers(client)).status_code == 409
    assert client.get(f"/api/v1/agent-sessions/{session_id}").json()["messages"][-1]["payload"]["actionResult"] == "updated"


def test_chat_goal_draft_requires_confirmation_and_recovers_result(app_client, monkeypatch) -> None:
    client, emails = app_client
    _register(client, emails)
    goal = _goal(client)
    conversation = _create_session(client, goalId=goal["goalId"])
    session_id = conversation["sessionId"]
    user_message = _append(client, session_id, "USER", "每周改为两小时", str(uuid.uuid4())).json()["message"]

    def fake_reply(settings, context, history):
        return "请确认", ["prepare_goal_edit"], {"type": "goal_edit", "goalId": context["goal"]["goalId"],
            "field": "weeklyAvailableMinutes", "before": context["goal"]["weeklyAvailableMinutes"],
            "after": 120, "sourceVersion": f"sv-{context['plan']['revision']}"}

    monkeypatch.setattr("app.api.routes.agent_sessions.reply", fake_reply)
    response = client.post(f"/api/v1/agent-sessions/{session_id}/messages/{user_message['messageId']}/reply", headers=_headers(client))
    assert response.status_code == 200
    action = response.json()["message"]["payload"]["action"]
    assert client.get(f"/api/v1/goals/{goal['goalId']}").json()["goal"]["weeklyAvailableMinutes"] == 300
    payload = {"sourceVersion": action["sourceVersion"], action["field"]: action["after"]}
    update = client.patch(f"/api/v1/goals/{goal['goalId']}", json=payload, headers=_headers(client))
    assert update.status_code == 200
    assert client.patch(f"/api/v1/goals/{goal['goalId']}", json=payload, headers=_headers(client)).status_code == 409
    assert client.get(f"/api/v1/agent-sessions/{session_id}").json()["messages"][-1]["payload"]["actionResult"] == "updated"


@pytest.mark.parametrize("field,value", [("description", "新的说明"), ("category", "工作"), ("priority", "高"),
                                          ("description", None), ("category", None), ("dueDate", None),
                                          ("weeklyAvailableMinutes", None), ("completionCriteria", None)])
def test_additional_goal_fields_can_be_confirmed_and_recovered(app_client, monkeypatch, field, value) -> None:
    client, emails = app_client
    _register(client, emails)
    goal = _goal(client)
    session_id = _create_session(client, goalId=goal["goalId"])["sessionId"]
    message = _append(client, session_id, "USER", "修改目标", str(uuid.uuid4())).json()["message"]

    def fake_reply(settings, context, history):
        return "请确认", ["prepare_goal_edit"], {"type": "goal_edit", "goalId": goal["goalId"],
            "field": field, "before": context["goal"][field], "after": value,
            "sourceVersion": f"sv-{context['plan']['revision']}"}

    monkeypatch.setattr("app.api.routes.agent_sessions.reply", fake_reply)
    response = client.post(f"/api/v1/agent-sessions/{session_id}/messages/{message['messageId']}/reply", headers=_headers(client))
    assert response.status_code == 200
    action = response.json()["message"]["payload"]["action"]
    assert client.get(f"/api/v1/goals/{goal['goalId']}").json()["goal"][field] == action["before"]
    assert client.patch(f"/api/v1/goals/{goal['goalId']}", json={"sourceVersion": action["sourceVersion"], field: value}, headers=_headers(client)).status_code == 200
    assert client.get(f"/api/v1/agent-sessions/{session_id}").json()["messages"][-1]["payload"]["actionResult"] == "updated"


def test_concurrent_chat_replies_are_saved_once(app_client, monkeypatch) -> None:
    client, emails = app_client
    _register(client, emails)
    goal = _goal(client)
    session_id = _create_session(client, goalId=goal["goalId"])["sessionId"]
    message = _append(client, session_id, "USER", "下一步？", str(uuid.uuid4())).json()["message"]
    path = f"/api/v1/agent-sessions/{session_id}/messages/{message['messageId']}/reply"
    barrier = Barrier(2, timeout=10)

    def delayed_reply(*args):
        barrier.wait()
        return "先完成当前任务。", [], None

    monkeypatch.setattr("app.api.routes.agent_sessions.reply", delayed_reply)
    headers = _headers(client)
    with ThreadPoolExecutor(max_workers=2) as pool:
        responses = list(pool.map(lambda _: client.post(path, headers=headers), range(2)))
    assert [response.status_code for response in responses] == [200, 200]
    assert sorted(response.json()["replayed"] for response in responses) == [False, True]
    assert len(client.get(f"/api/v1/agent-sessions/{session_id}").json()["messages"]) == 2


def test_chat_discards_reply_if_goal_changes_during_model_call(app_client, monkeypatch) -> None:
    client, emails = app_client
    _register(client, emails)
    goal = _goal(client)
    session_id = _create_session(client, goalId=goal["goalId"])["sessionId"]
    message = _append(client, session_id, "USER", "下一步？", str(uuid.uuid4())).json()["message"]
    path = f"/api/v1/agent-sessions/{session_id}/messages/{message['messageId']}/reply"

    def change_goal(*args):
        with session_scope(client.app.state.session_factory) as db:
            db.execute(text("UPDATE goals SET revision = revision + 1 WHERE public_id = :id"),
                       {"id": goal["goalId"]})
            db.commit()
        return "基于旧数据的回复", [], None

    monkeypatch.setattr("app.api.routes.agent_sessions.reply", change_goal)
    response = client.post(path, headers=_headers(client))
    assert response.status_code == 409
    assert response.json()["error"]["code"] == "CHAT_CONTEXT_CHANGED"
    assert len(client.get(f"/api/v1/agent-sessions/{session_id}").json()["messages"]) == 1
    monkeypatch.setattr("app.api.routes.agent_sessions.reply", lambda *args: ("这是最新回复。", [], None))
    assert client.post(path, headers=_headers(client)).json()["message"]["content"] == "这是最新回复。"


def test_create_list_and_detail_are_user_scoped(app_client) -> None:
    client, emails = app_client
    _register(client, emails)
    goal = _goal(client)
    first = _create_session(client, title="Free chat")
    second = _create_session(client, title="With goal", goalId=goal["goalId"])

    listing = client.get("/api/v1/agent-sessions", headers=_headers(client))
    assert listing.status_code == 200, listing.text
    body = listing.json()
    assert body["total"] == 2
    assert [item["sessionId"] for item in body["items"]] == [
        second["sessionId"],
        first["sessionId"],
    ]
    assert body["items"][0]["goalId"] == goal["goalId"]
    assert body["items"][1]["goalId"] is None

    detail = client.get(f"/api/v1/agent-sessions/{second['sessionId']}", headers=_headers(client))
    assert detail.status_code == 200, detail.text
    assert detail.json()["messages"] == []
    assert detail.json()["status"] == "ACTIVE"

    paged = client.get(
        "/api/v1/agent-sessions", params={"limit": 1, "offset": 1}, headers=_headers(client)
    )
    assert paged.status_code == 200
    assert [item["sessionId"] for item in paged.json()["items"]] == [first["sessionId"]]


def test_foreign_session_and_goal_return_404(app_client) -> None:
    client, emails = app_client
    _register(client, emails, "owner")
    session = _create_session(client, title="Owner only")
    goal = _goal(client)

    other = TestClient(client.app)
    with other:
        _register(other, emails, "intruder")
        assert other.get(f"/api/v1/agent-sessions/{session['sessionId']}", headers=_headers(other)).status_code == 404
        assert other.get("/api/v1/agent-sessions", headers=_headers(other)).json()["total"] == 0
        response = other.post(
            "/api/v1/agent-sessions",
            json={"title": "Steal", "goalId": goal["goalId"]},
            headers=_headers(other),
        )
        assert response.status_code == 404, response.text
        assert response.json()["error"]["code"] == "RESOURCE_NOT_FOUND"


def test_title_over_200_chars_is_rejected(app_client) -> None:
    client, emails = app_client
    _register(client, emails)
    response = client.post(
        "/api/v1/agent-sessions", json={"title": "x" * 201}, headers=_headers(client)
    )
    assert response.status_code == 422, response.text
    assert response.json()["error"]["code"] == "INVALID_REQUEST"


def test_append_assigns_sequence_and_replays_idempotently(app_client) -> None:
    client, emails = app_client
    _register(client, emails)
    session = _create_session(client, title="Transcript")
    key = str(uuid.uuid4())

    user_message = _append(client, session["sessionId"], "USER", "Plan my week", key)
    assert user_message.status_code == 201, user_message.text
    assert user_message.json()["message"]["sequenceNo"] == 1
    assert user_message.json()["replayed"] is False

    replay = _append(client, session["sessionId"], "USER", "Plan my week", key)
    assert replay.status_code == 200, replay.text
    assert replay.json()["replayed"] is True
    assert replay.json()["message"]["messageId"] == user_message.json()["message"]["messageId"]

    reused = _append(client, session["sessionId"], "USER", "Different body", key)
    assert reused.status_code == 409
    assert reused.json()["error"]["code"] == "IDEMPOTENCY_KEY_REUSED"

    assistant = _append(client, session["sessionId"], "ASSISTANT", "Stub reply", str(uuid.uuid4()))
    assert assistant.status_code == 201, assistant.text
    assert assistant.json()["message"]["sequenceNo"] == 2

    missing_key = _append(client, session["sessionId"], "TOOL", "no key")
    assert missing_key.status_code == 400
    assert missing_key.json()["error"]["code"] == "MISSING_IDEMPOTENCY_KEY"

    detail = client.get(
        f"/api/v1/agent-sessions/{session['sessionId']}", headers=_headers(client)
    ).json()
    assert [message["sequenceNo"] for message in detail["messages"]] == [1, 2]
    assert [message["role"] for message in detail["messages"]] == ["USER", "ASSISTANT"]


def test_sequence_conflict_is_prevented(app_client) -> None:
    client, emails = app_client
    _register(client, emails)
    session = _create_session(client, title="Sequence")

    with session_scope(client.app.state.session_factory) as db:
        session_id = db.execute(
            text("SELECT id FROM agent_sessions WHERE public_id = :public_id"),
            {"public_id": session["sessionId"]},
        ).scalar_one()
        db.execute(
            text(
                "INSERT INTO agent_messages (public_id, session_id, user_id, role, content, sequence_no) "
                "SELECT :public_id, :session_id, user_id, 'TOOL', 'seed', :seq "
                "FROM agent_sessions WHERE id = :session_id"
            ),
            {"public_id": uuid.uuid4().hex[:26], "session_id": session_id, "seq": 5},
        )
        db.commit()

    appended = _append(client, session["sessionId"], "USER", "After seed", str(uuid.uuid4()))
    assert appended.status_code == 201, appended.text
    assert appended.json()["message"]["sequenceNo"] == 6

    with session_scope(client.app.state.session_factory) as db:
        session_id = db.execute(
            text("SELECT id FROM agent_sessions WHERE public_id = :public_id"),
            {"public_id": session["sessionId"]},
        ).scalar_one()
        with pytest.raises(IntegrityError):
            db.execute(
                text(
                    "INSERT INTO agent_messages (public_id, session_id, user_id, role, content, sequence_no) "
                    "SELECT :public_id, :session_id, user_id, 'TOOL', 'duplicate', 6 "
                    "FROM agent_sessions WHERE id = :session_id"
                ),
                {"public_id": uuid.uuid4().hex[:26], "session_id": session_id},
            )
        db.rollback()


def test_closed_session_rejects_append(app_client) -> None:
    client, emails = app_client
    _register(client, emails)
    session = _create_session(client, title="Closed")

    with session_scope(client.app.state.session_factory) as db:
        db.execute(
            text("UPDATE agent_sessions SET status = 'CLOSED' WHERE public_id = :public_id"),
            {"public_id": session["sessionId"]},
        )
        db.commit()

    response = _append(client, session["sessionId"], "USER", "Too late", str(uuid.uuid4()))
    assert response.status_code == 409
    assert response.json()["error"]["code"] == "SESSION_CLOSED"
