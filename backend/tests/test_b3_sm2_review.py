"""B3 verification tests for SM-2 spaced repetition review routes (Contract §5.4).

Covers:
- POST /api/v1/learning/review-cards (create, camelCase, validation, task->goal derivation)
- GET /api/v1/learning/review-cards/due (with and without goalId, dueCount, ordering)
- POST /api/v1/learning/review-cards/{cardId}/grade (SM-2 progression 1->6->... and reset on fail)
- Authentication (401), CSRF (403), cross-user 404 isolation, strict camelCase JSON
"""

from __future__ import annotations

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
    client: TestClient, title: str = "SM-2 Goal"
) -> tuple[str, list[dict[str, Any]]]:
    goal = create_goal(client, title=title)
    goal_id = goal["goalId"]
    proposal = create_proposal(client, goal_id, mode="INITIAL")
    confirmed = confirm(client, proposal)
    assert confirmed.status_code == 200, confirmed.text
    goal_detail = detail(client, goal_id)
    assert goal_detail["tasks"], "Expected at least one task after confirming initial proposal"
    return goal_id, goal_detail["tasks"]


def test_review_cards_create_due_and_sm2_progression(
    b3_client: tuple[TestClient, list[str]],
) -> None:
    client, emails = b3_client
    register(client, emails, prefix="sm2-main")
    goal_a, tasks_a = _confirmed_goal_with_tasks(client, title="Python Closures")
    goal_b, _ = _confirmed_goal_with_tasks(client, title="SQL Indexes")
    task_a = tasks_a[0]["taskId"]

    # 1. Create a card linked to goal_a + task_a.
    created_resp = client.post(
        "/api/v1/learning/review-cards",
        json={
            "goalId": goal_a,
            "taskId": task_a,
            "front": "Python 闭包捕获变量的延迟绑定陷阱是什么？",
            "back": "闭包捕获变量引用而非创建时的值，循环中需通过默认参数或 functools.partial 绑定。",
        },
        headers=headers(client),
    )
    assert created_resp.status_code == 201, created_resp.text
    card = created_resp.json()
    _assert_strict_camel_case(card)
    assert set(card.keys()) == {
        "cardId",
        "goalId",
        "taskId",
        "front",
        "back",
        "easinessFactor",
        "intervalDays",
        "repetitions",
        "dueDate",
    }
    assert card["goalId"] == goal_a
    assert card["taskId"] == task_a
    assert card["easinessFactor"] == pytest.approx(2.5)
    assert card["intervalDays"] == 1
    assert card["repetitions"] == 0
    created_due = date.fromisoformat(card["dueDate"])

    # Create a second card under goal_b to verify goalId filtering.
    second_resp = client.post(
        "/api/v1/learning/review-cards",
        json={
            "goalId": goal_b,
            "front": "B+Tree 覆盖索引为什么能避免回表？",
            "back": "查询所需列全部包含在二级索引叶子节点中，无需再按主键查聚簇索引。",
        },
        headers=headers(client),
    )
    assert second_resp.status_code == 201, second_resp.text
    card_b = second_resp.json()
    _assert_strict_camel_case(card_b)
    assert card_b["goalId"] == goal_b
    assert card_b["taskId"] is None

    # Create a third card with only taskId -> goalId should be derived from the task.
    derived_resp = client.post(
        "/api/v1/learning/review-cards",
        json={
            "taskId": task_a,
            "front": "nonlocal 关键字的作用？",
            "back": "在嵌套函数中绑定外层非全局作用域的变量以便重新赋值。",
        },
        headers=headers(client),
    )
    assert derived_resp.status_code == 201, derived_resp.text
    card_derived = derived_resp.json()
    _assert_strict_camel_case(card_derived)
    assert card_derived["goalId"] == goal_a
    assert card_derived["taskId"] == task_a

    # 2. GET /due without goalId returns all 3 due cards.
    all_due_resp = client.get("/api/v1/learning/review-cards/due", headers=headers(client))
    assert all_due_resp.status_code == 200, all_due_resp.text
    all_due = all_due_resp.json()
    _assert_strict_camel_case(all_due)
    assert all_due["dueCount"] == 3
    assert len(all_due["items"]) == 3
    assert {item["cardId"] for item in all_due["items"]} == {
        card["cardId"],
        card_b["cardId"],
        card_derived["cardId"],
    }

    # GET /due with goalId filters accurately.
    goal_a_due_resp = client.get(
        "/api/v1/learning/review-cards/due",
        params={"goalId": goal_a},
        headers=headers(client),
    )
    assert goal_a_due_resp.status_code == 200, goal_a_due_resp.text
    goal_a_due = goal_a_due_resp.json()
    _assert_strict_camel_case(goal_a_due)
    assert goal_a_due["dueCount"] == 2
    assert {item["cardId"] for item in goal_a_due["items"]} == {
        card["cardId"],
        card_derived["cardId"],
    }

    goal_b_due_resp = client.get(
        "/api/v1/learning/review-cards/due",
        params={"goalId": goal_b},
        headers=headers(client),
    )
    assert goal_b_due_resp.status_code == 200, goal_b_due_resp.text
    goal_b_due = goal_b_due_resp.json()
    _assert_strict_camel_case(goal_b_due)
    assert goal_b_due["dueCount"] == 1
    assert [item["cardId"] for item in goal_b_due["items"]] == [card_b["cardId"]]

    # 3. Grade passing sequence: quality 4 -> interval 1, reps 1;
    #    quality 4 -> interval 6, reps 2;
    #    quality 5 -> EF 2.6, interval round(6 * 2.6)=16, reps 3.
    g1_resp = client.post(
        f"/api/v1/learning/review-cards/{card['cardId']}/grade",
        json={"quality": 4},
        headers=headers(client),
    )
    assert g1_resp.status_code == 200, g1_resp.text
    g1 = g1_resp.json()
    _assert_strict_camel_case(g1)
    assert set(g1.keys()) == {
        "cardId",
        "easinessFactor",
        "intervalDays",
        "repetitions",
        "nextDueDate",
    }
    assert g1["cardId"] == card["cardId"]
    assert g1["repetitions"] == 1
    assert g1["intervalDays"] == 1
    assert g1["easinessFactor"] == pytest.approx(2.5)
    assert date.fromisoformat(g1["nextDueDate"]) == created_due + timedelta(days=1)

    # Once graded into the future, card is no longer returned by /due.
    due_after_g1 = client.get(
        "/api/v1/learning/review-cards/due",
        params={"goalId": goal_a},
        headers=headers(client),
    ).json()
    assert due_after_g1["dueCount"] == 1
    assert [item["cardId"] for item in due_after_g1["items"]] == [card_derived["cardId"]]

    g2_resp = client.post(
        f"/api/v1/learning/review-cards/{card['cardId']}/grade",
        json={"quality": 4},
        headers=headers(client),
    )
    assert g2_resp.status_code == 200, g2_resp.text
    g2 = g2_resp.json()
    _assert_strict_camel_case(g2)
    assert g2["repetitions"] == 2
    assert g2["intervalDays"] == 6
    assert g2["easinessFactor"] == pytest.approx(2.5)
    assert date.fromisoformat(g2["nextDueDate"]) == created_due + timedelta(days=6)

    g3_resp = client.post(
        f"/api/v1/learning/review-cards/{card['cardId']}/grade",
        json={"quality": 5},
        headers=headers(client),
    )
    assert g3_resp.status_code == 200, g3_resp.text
    g3 = g3_resp.json()
    _assert_strict_camel_case(g3)
    assert g3["repetitions"] == 3
    assert g3["easinessFactor"] == pytest.approx(2.6)
    assert g3["intervalDays"] == 16
    assert date.fromisoformat(g3["nextDueDate"]) == created_due + timedelta(days=16)

    # 4. Failing grade (quality=1) resets repetitions to 0 and intervalDays to 1, lowers EF.
    fail_resp = client.post(
        f"/api/v1/learning/review-cards/{card['cardId']}/grade",
        json={"quality": 1},
        headers=headers(client),
    )
    assert fail_resp.status_code == 200, fail_resp.text
    failed = fail_resp.json()
    _assert_strict_camel_case(failed)
    assert failed["repetitions"] == 0
    assert failed["intervalDays"] == 1
    assert 1.3 <= failed["easinessFactor"] < g3["easinessFactor"]
    assert date.fromisoformat(failed["nextDueDate"]) == created_due + timedelta(days=1)


def test_review_cards_validation_and_auth_guards(
    b3_client: tuple[TestClient, list[str]],
) -> None:
    client, emails = b3_client

    # Unauthenticated requests must be rejected with 401.
    assert client.get("/api/v1/learning/review-cards/due").status_code == 401
    assert (
        client.post(
            "/api/v1/learning/review-cards",
            json={"front": "Q", "back": "A"},
        ).status_code
        == 401
    )
    assert (
        client.post(
            f"/api/v1/learning/review-cards/{uuid.uuid4().hex}/grade",
            json={"quality": 4},
        ).status_code
        == 401
    )

    register(client, emails, prefix="sm2-val")
    goal_a, tasks_a = _confirmed_goal_with_tasks(client, title="Goal A")
    goal_b, _ = _confirmed_goal_with_tasks(client, title="Goal B")
    task_a = tasks_a[0]["taskId"]

    # Missing CSRF on write routes -> 403.
    no_csrf = client.post(
        "/api/v1/learning/review-cards",
        json={"front": "Q", "back": "A"},
    )
    assert no_csrf.status_code == 403

    # Task/goal mismatch -> 422.
    mismatch = client.post(
        "/api/v1/learning/review-cards",
        json={"goalId": goal_b, "taskId": task_a, "front": "Q", "back": "A"},
        headers=headers(client),
    )
    assert mismatch.status_code == 422

    # Extra unknown field -> 422.
    extra = client.post(
        "/api/v1/learning/review-cards",
        json={"front": "Q", "back": "A", "unknownField": 1},
        headers=headers(client),
    )
    assert extra.status_code == 422

    # Create valid card, then verify invalid grades (out of 0..5 or bool) -> 422.
    created = client.post(
        "/api/v1/learning/review-cards",
        json={"goalId": goal_a, "front": "Q", "back": "A"},
        headers=headers(client),
    ).json()
    for bad_quality in (-1, 6, True, "4"):
        resp = client.post(
            f"/api/v1/learning/review-cards/{created['cardId']}/grade",
            json={"quality": bad_quality},
            headers=headers(client),
        )
        assert resp.status_code == 422, f"Expected 422 for quality={bad_quality!r}, got {resp.status_code}"


def test_review_cards_cross_user_404_isolation(
    b3_client: tuple[TestClient, list[str]],
) -> None:
    client_a, emails = b3_client
    register(client_a, emails, prefix="sm2-alice")
    goal_a, tasks_a = _confirmed_goal_with_tasks(client_a, title="Alice Goal")
    task_a = tasks_a[0]["taskId"]

    card_a = client_a.post(
        "/api/v1/learning/review-cards",
        json={"goalId": goal_a, "taskId": task_a, "front": "Alice Q", "back": "Alice A"},
        headers=headers(client_a),
    )
    assert card_a.status_code == 201, card_a.text
    card_a_id = card_a.json()["cardId"]

    client_b = TestClient(client_a.app)
    try:
        register(client_b, emails, prefix="sm2-bob")

        # User B listing due cards sees 0 (no leakage of Alice's cards).
        bob_due = client_b.get("/api/v1/learning/review-cards/due", headers=headers(client_b))
        assert bob_due.status_code == 200
        assert bob_due.json() == {"dueCount": 0, "items": []}

        # User B filtering due cards by Alice's goalId -> 404.
        foreign_due = client_b.get(
            "/api/v1/learning/review-cards/due",
            params={"goalId": goal_a},
            headers=headers(client_b),
        )
        assert foreign_due.status_code == 404
        assert foreign_due.json()["error"]["code"] == "RESOURCE_NOT_FOUND"

        # User B creating card referencing Alice's goalId -> 404.
        foreign_goal_create = client_b.post(
            "/api/v1/learning/review-cards",
            json={"goalId": goal_a, "front": "Steal", "back": "Nope"},
            headers=headers(client_b),
        )
        assert foreign_goal_create.status_code == 404
        assert foreign_goal_create.json()["error"]["code"] == "RESOURCE_NOT_FOUND"

        # User B creating card referencing Alice's taskId -> 404.
        foreign_task_create = client_b.post(
            "/api/v1/learning/review-cards",
            json={"taskId": task_a, "front": "Steal", "back": "Nope"},
            headers=headers(client_b),
        )
        assert foreign_task_create.status_code == 404
        assert foreign_task_create.json()["error"]["code"] == "RESOURCE_NOT_FOUND"

        # User B grading Alice's cardId -> 404.
        foreign_grade = client_b.post(
            f"/api/v1/learning/review-cards/{card_a_id}/grade",
            json={"quality": 5},
            headers=headers(client_b),
        )
        assert foreign_grade.status_code == 404
        assert foreign_grade.json()["error"]["code"] == "RESOURCE_NOT_FOUND"
    finally:
        client_b.close()
