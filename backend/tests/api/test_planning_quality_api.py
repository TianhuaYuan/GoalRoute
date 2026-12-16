"""Read-only planning-quality endpoints: tool policy table and OKR draft check."""

from __future__ import annotations

from collections.abc import Iterator

import pytest
from fastapi.testclient import TestClient

from app.core.config import Settings
from app.main import create_app
from tests.api.test_agent_sessions import _headers, _register
from tests.api.test_tasks_execution import _require_database


@pytest.fixture
def app_client() -> Iterator[tuple[TestClient, list[str]]]:
    _require_database()
    app = create_app(Settings.from_env())
    emails: list[str] = []
    with TestClient(app) as client:
        yield client, emails


def _objective(**overrides) -> dict:
    body = {
        "title": "在 2027 年 3 月前通过雅思考试",
        "has_cycle": True,
        "has_timeframe": True,
        "champion_id": None,
        "reviewer_id": None,
        "objectives_in_unit": 1,
        "level": "individual",
    }
    body.update(overrides)
    return body


def _kr(**overrides) -> dict:
    body = {"text": "阅读成绩从 6.5 提升到 7.5", "baseline": 6.5, "target": 7.5, "due_on": "2027-03-31"}
    body.update(overrides)
    return body


def test_tool_policy_table_requires_login_and_lists_policies(app_client) -> None:
    client, emails = app_client
    assert client.get("/api/v1/planning-quality/tools").status_code == 401
    _register(client, emails)
    response = client.get("/api/v1/planning-quality/tools")
    assert response.status_code == 200
    body = response.json()
    assert body["knownTools"] == len(body["items"]) and body["knownTools"] > 30
    by_name = {item["name"]: item for item in body["items"]}
    assert by_name["list_tasks"]["policy"] == "read_only" and by_name["list_tasks"]["readOnly"] is True
    assert by_name["delete_task"]["policy"] == "confirm" and by_name["delete_task"]["destructive"] is True
    assert by_name["create_task"]["policy"] == "auto"
    inferred = client.get("/api/v1/planning-quality/infer", params={"name": "delete_goal"})
    assert inferred.status_code == 200 and inferred.json()["policy"] == "confirm"


def test_okr_check_requires_csrf_and_never_persists(app_client) -> None:
    client, emails = app_client
    _register(client, emails)
    payload = {"objective": _objective(), "keyResults": [_kr()]}
    assert client.post("/api/v1/planning-quality/okr/check", json=payload).status_code == 403
    before = client.get("/api/v1/goals").json()
    response = client.post("/api/v1/planning-quality/okr/check", json=payload, headers=_headers(client))
    assert response.status_code == 200, response.text
    body = response.json()
    assert set(body) == {"objective", "key_results", "alignment", "score", "flags", "key_result_flags", "blocking_flags"}
    assert isinstance(body["score"], (int, float)) and 0 <= body["score"] <= 100
    assert all(isinstance(flag, str) for flag in body["flags"])
    assert client.get("/api/v1/goals").json() == before


def test_okr_check_reports_missing_baseline_as_flag(app_client) -> None:
    client, emails = app_client
    _register(client, emails)
    payload = {"objective": _objective(has_timeframe=False, has_cycle=False), "keyResults": [_kr(baseline=None, target=None)]}
    response = client.post("/api/v1/planning-quality/okr/check", json=payload, headers=_headers(client))
    assert response.status_code == 200
    body = response.json()
    assert body["flags"]
    assert body["flags"] != []


def test_okr_check_validates_body(app_client) -> None:
    client, emails = app_client
    _register(client, emails)
    headers = _headers(client)
    assert client.post("/api/v1/planning-quality/okr/check", json={"objective": _objective()}, headers=headers).status_code == 422
    assert client.post("/api/v1/planning-quality/okr/check", json={"objective": _objective(), "keyResults": []}, headers=headers).status_code == 422
    bad = {"objective": {**_objective(), "unknown": 1}, "keyResults": [_kr()]}
    assert client.post("/api/v1/planning-quality/okr/check", json=bad, headers=headers).status_code == 422
