"""演示数据接口测试：门控、一次填充、只清演示目标。

需要容器 PostgreSQL（DATABASE_URL）；不可达时跳过，与其它 API 测试一致。
"""

from __future__ import annotations

import os
import uuid
from collections.abc import Iterator

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, text

from app.core.config import Settings
from app.core.db import session_scope
from app.main import create_app

CSRF_COOKIE = "XSRF-TOKEN"
CSRF_HEADER = "X-XSRF-TOKEN"
PASSWORD = "correct-horse-battery"
DEMO_PREFIX = "演示 · "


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


def _settings(*, demo_enabled: bool) -> Settings:
    settings = Settings.from_env()
    settings.demo_data_enabled = demo_enabled
    return settings


def _cleanup(app: FastAPI, emails: list[str]) -> None:
    with session_scope(app.state.session_factory) as session:
        for email in emails:
            session.execute(
                text(
                    "DELETE FROM goal_audits WHERE user_id IN "
                    "(SELECT id FROM users WHERE lower(email) = :email)"
                ),
                {"email": email},
            )
            session.execute(
                text(
                    "DELETE FROM execution_logs WHERE user_id IN "
                    "(SELECT id FROM users WHERE lower(email) = :email)"
                ),
                {"email": email},
            )
            session.execute(
                text(
                    "DELETE FROM tasks WHERE goal_id IN "
                    "(SELECT id FROM goals WHERE user_id IN "
                    "(SELECT id FROM users WHERE lower(email) = :email))"
                ),
                {"email": email},
            )
            session.execute(
                text(
                    "DELETE FROM stages WHERE goal_id IN "
                    "(SELECT id FROM goals WHERE user_id IN "
                    "(SELECT id FROM users WHERE lower(email) = :email))"
                ),
                {"email": email},
            )
            session.execute(
                text(
                    "DELETE FROM goals WHERE user_id IN "
                    "(SELECT id FROM users WHERE lower(email) = :email)"
                ),
                {"email": email},
            )
            session.execute(
                text("DELETE FROM users WHERE lower(email) = :email"),
                {"email": email},
            )
        session.commit()


@pytest.fixture()
def demo_client() -> Iterator[tuple[TestClient, list[str]]]:
    _require_database()
    app = create_app(_settings(demo_enabled=True))
    emails: list[str] = []
    with TestClient(app) as client:
        try:
            yield client, emails
        finally:
            _cleanup(app, emails)


def _unique_email() -> str:
    return f"demo-seed-{uuid.uuid4().hex}@example.com"


def _csrf(client: TestClient) -> str:
    response = client.get("/api/v1/auth/csrf")
    assert response.status_code == 204
    token = client.cookies.get(CSRF_COOKIE)
    assert token is not None
    return token


def _headers(client: TestClient) -> dict[str, str]:
    return {CSRF_HEADER: client.cookies.get(CSRF_COOKIE) or _csrf(client)}


def _register(client: TestClient, emails: list[str]) -> None:
    email = _unique_email()
    emails.append(email)
    response = client.post(
        "/api/v1/auth/register",
        json={"email": email, "password": PASSWORD, "displayName": "Demo"},
        headers=_headers(client),
    )
    assert response.status_code == 201, response.text


def test_demo_routes_are_hidden_when_flag_is_off(demo_client: tuple[TestClient, list[str]]) -> None:
    # 另起一个关闭开关的应用，验证 404 门控（demo_client 本身是打开的）。
    _require_database()
    app = create_app(_settings(demo_enabled=False))
    emails: list[str] = []
    with TestClient(app) as client:
        try:
            _register(client, emails)
            for path in ("/api/v1/demo/seed", "/api/v1/demo/reset"):
                response = client.post(path, headers=_headers(client))
                assert response.status_code == 404
                assert response.json()["error"]["code"] == "RESOURCE_NOT_FOUND"
        finally:
            _cleanup(app, emails)


def test_seed_then_reset_only_removes_demo_goals(
    demo_client: tuple[TestClient, list[str]],
) -> None:
    client, emails = demo_client
    _register(client, emails)

    own_goal = client.post(
        "/api/v1/goals",
        json={
            "title": "用户自己的目标",
            "priority": "中",
            "dueDate": "2026-12-31",
        },
        headers=_headers(client),
    )
    assert own_goal.status_code == 201, own_goal.text

    seeded = client.post("/api/v1/demo/seed", headers=_headers(client))
    assert seeded.status_code == 200, seeded.text
    body = seeded.json()
    assert body["seeded"] is True
    assert body["goalCount"] == 2
    assert body["taskCount"] == 12
    assert body["logCount"] == 4
    assert len(body["goalIds"]) == 2

    goals = client.get("/api/v1/goals", headers=_headers(client)).json()
    assert len(goals) == 3
    demo_goals = [goal for goal in goals if goal["title"].startswith(DEMO_PREFIX)]
    assert len(demo_goals) == 2

    python_goal = next(goal for goal in demo_goals if "Python" in goal["title"])
    detail = client.get(
        f"/api/v1/goals/{python_goal['goalId']}", headers=_headers(client)
    ).json()
    assert len(detail["stages"]) == 4
    assert len(detail["tasks"]) == 8
    assert {task["status"] for task in detail["tasks"]} >= {"COMPLETED", "IN_PROGRESS", "TODO"}

    # 再次填充应替换而不是叠加。
    again = client.post("/api/v1/demo/seed", headers=_headers(client))
    assert again.status_code == 200
    assert len(client.get("/api/v1/goals", headers=_headers(client)).json()) == 3

    reset = client.post("/api/v1/demo/reset", headers=_headers(client))
    assert reset.status_code == 200
    assert reset.json()["removedGoals"] == 2

    remaining = client.get("/api/v1/goals", headers=_headers(client)).json()
    assert [goal["title"] for goal in remaining] == ["用户自己的目标"]


def test_seed_requires_authentication(
    demo_client: tuple[TestClient, list[str]],
) -> None:
    client, _ = demo_client
    response = client.post("/api/v1/demo/seed", headers={CSRF_HEADER: _csrf(client)})
    assert response.status_code == 401
    assert response.json()["error"]["code"] == "AUTH_REQUIRED"
