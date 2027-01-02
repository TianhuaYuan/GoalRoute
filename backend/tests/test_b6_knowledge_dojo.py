"""B6 verification tests for NotebookLM Knowledge Dojo routes (Contract §8.1).

Covers:
- POST /api/v1/dojo/goals/{goalId}/synthesize (real stages/tasks/logs + sourceText,
  6-10 concepts, connected edges, 8-12 dual-host podcast turns, 3-5 Feynman MCQs,
  both podcast_duo & feynman_coach styles, sparse goal handling, read-only invariant)
- POST /api/v1/dojo/goals/{goalId}/ask (grounded citations across source/log/task,
  suggestedFlashcard, honest zero-hallucination decline on out-of-corpus query)
- POST /api/v1/dojo/quiz/save-sm2 (real review_cards persistence, due-cards visibility,
  idempotent dedup on (user_id, goal_id, front), cross-goal taskId 422)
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


def _cleanup_b6_rows(app: Any, emails: list[str]) -> None:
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
            session.execute(
                text("DELETE FROM review_cards WHERE user_id = ANY(:ids)"),
                {"ids": ids},
            )
        session.commit()
    cleanup_accounts(app, emails)


@pytest.fixture()
def b6_client() -> Iterator[tuple[TestClient, list[str]]]:
    require_database()
    app = create_app(Settings.from_env())
    emails: list[str] = []
    with TestClient(app) as client:
        try:
            yield client, emails
        finally:
            _cleanup_b6_rows(app, emails)


def _create_rich_goal(
    client: TestClient,
    *,
    title: str = "Python 异步架构与高并发实战",
) -> tuple[str, dict[str, Any]]:
    resp = client.post(
        "/api/v1/goals",
        json={
            "title": title,
            "description": "掌握事件循环、背压控制与结构化并发，构建稳定异步服务。",
            "category": "工程进阶",
            "priority": "HIGH",
            "dueDate": (date.today() + timedelta(days=21)).isoformat(),
            "weeklyAvailableMinutes": 420,
            "completionCriteria": "完成高并发异步服务压测并输出零泄漏验收报告。",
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
    assert len(tasks) >= 2

    # Advance one task to COMPLETED and one to BLOCKED + log real execution_logs
    sv = goal_detail["goal"]["sourceVersion"]
    t0 = tasks[0]["taskId"]
    t1 = tasks[1]["taskId"]

    r1 = client.patch(
        f"/api/v1/tasks/{t0}",
        json={"status": "IN_PROGRESS", "sourceVersion": sv},
        headers=headers(client),
    )
    assert r1.status_code == 200, r1.text
    sv = r1.json()["sourceVersion"]

    log1 = client.post(
        f"/api/v1/tasks/{t0}/execution-logs",
        json={
            "actualMinutes": 45,
            "content": "完成 asyncio 事件循环剖析并验证 await 非阻塞调度机制。",
        },
        headers={**headers(client), "Idempotency-Key": str(uuid.uuid4())},
    )
    assert log1.status_code == 201, log1.text
    sv = log1.json()["sourceVersion"]

    r2 = client.patch(
        f"/api/v1/tasks/{t0}",
        json={"status": "COMPLETED", "sourceVersion": sv},
        headers=headers(client),
    )
    assert r2.status_code == 200, r2.text
    sv = r2.json()["sourceVersion"]

    r3 = client.patch(
        f"/api/v1/tasks/{t1}",
        json={"status": "BLOCKED", "sourceVersion": sv},
        headers=headers(client),
    )
    assert r3.status_code == 200, r3.text

    log2 = client.post(
        f"/api/v1/tasks/{t1}/execution-logs",
        json={
            "actualMinutes": 35,
            "content": "500 并发压测时队列无上限导致内存持续攀升。",
            "blockedReason": "缺少有界队列背压与 Semaphore 并发限流",
        },
        headers={**headers(client), "Idempotency-Key": str(uuid.uuid4())},
    )
    assert log2.status_code == 201, log2.text

    return goal_id, detail(client, goal_id)


def test_dojo_synthesize_rich_goal_and_styles(
    b6_client: tuple[TestClient, list[str]],
) -> None:
    client, emails = b6_client
    register(client, emails, prefix="b6-synth")
    goal_id, goal_detail = _create_rich_goal(client)
    tasks = goal_detail["tasks"]
    stage_titles = {s["title"] for s in goal_detail["stages"]}
    task_titles = {t["title"] for t in tasks}
    focus_task = tasks[1]

    source_text = (
        "## 结构化并发与背压笔记\n"
        "1. 背压控制：使用 asyncio.Semaphore 与有界队列 asyncio.Queue(maxsize=128) 可避免上游流量打爆内存。\n"
        "2. 取消安全：协程收到 CancelledError 时必须在 finally 中归还连接池并继续向上传播取消信号。\n"
    )

    resp = client.post(
        f"/api/v1/dojo/goals/{goal_id}/synthesize",
        json={
            "sourceText": source_text,
            "focusTaskId": focus_task["taskId"],
            "style": "podcast_duo",
        },
        headers=headers(client),
    )
    assert resp.status_code == 200, resp.text
    body = resp.json()
    _assert_strict_camel_case(body)
    _assert_no_forbidden_jargon(body)

    assert body["goalId"] == goal_id
    assert body["goalTitle"] == "Python 异步架构与高并发实战"
    assert body["generatedAt"]
    assert body["studyBrief"]

    # 6-10 rich concepts grounded in real stages, tasks, logs, and sourceText
    concepts = body["concepts"]
    assert 6 <= len(concepts) <= 10
    concept_ids = {c["id"] for c in concepts}
    for concept in concepts:
        assert set(concept.keys()) == {
            "id",
            "label",
            "stageTitle",
            "mastery",
            "summary",
            "sourceRef",
            "relatedIds",
        }
        assert 0.0 <= concept["mastery"] <= 1.0
        assert concept["summary"]
        assert concept["sourceRef"]
        for rid in concept["relatedIds"]:
            assert rid in concept_ids
    # Focus task should be prioritized as concept c1
    assert concepts[0]["label"] in focus_task["title"] or focus_task["title"].startswith(
        concepts[0]["label"].rstrip("…")
    )
    # Source material incorporated
    assert any(c["stageTitle"] == "贴入参考资料" for c in concepts)

    # Edges valid & connected
    edges = body["edges"]
    assert len(edges) >= len(concepts) - 1
    for edge in edges:
        assert set(edge.keys()) == {"source", "target", "label"}
        assert edge["source"] in concept_ids
        assert edge["target"] in concept_ids
        assert edge["source"] != edge["target"]

    # 8-12 lively dual-host podcast turns between 林深（主讲） and 苏澄（追问）
    script = body["podcastScript"]
    assert 8 <= len(script) <= 12
    speakers_seen = {turn["speaker"] for turn in script}
    speaker_names_seen = {turn["speakerName"] for turn in script}
    assert speakers_seen == {"host_a", "host_b"}
    assert speaker_names_seen == {"林深（主讲）", "苏澄（追问）"}
    for expected_idx, turn in enumerate(script):
        assert turn["index"] == expected_idx
        assert turn["conceptId"] in concept_ids
        assert turn["durationSec"] >= 8
        assert turn["text"]

    full_podcast_text = " ".join(turn["text"] for turn in script)
    assert body["goalTitle"] in full_podcast_text
    assert any(st in full_podcast_text for st in stage_titles) or any(
        tt[:8] in full_podcast_text for tt in task_titles
    )

    # 3-5 Feynman MCQs
    quizzes = body["quizItems"]
    assert 3 <= len(quizzes) <= 5
    for q in quizzes:
        assert set(q.keys()) == {
            "quizId",
            "question",
            "options",
            "answerIndex",
            "explanation",
            "front",
            "back",
        }
        assert len(q["options"]) == 4
        assert 0 <= q["answerIndex"] < 4
        assert q["explanation"]
        assert q["front"]
        assert q["back"]

    # Feynman coach style alters framing cleanly
    feynman_resp = client.post(
        f"/api/v1/dojo/goals/{goal_id}/synthesize",
        json={"sourceText": "", "focusTaskId": None, "style": "feynman_coach"},
        headers=headers(client),
    )
    assert feynman_resp.status_code == 200, feynman_resp.text
    feynman_body = feynman_resp.json()
    _assert_strict_camel_case(feynman_body)
    assert "费曼" in feynman_body["podcastScript"][0]["text"]
    assert 6 <= len(feynman_body["concepts"]) <= 10
    assert 8 <= len(feynman_body["podcastScript"]) <= 12
    assert 3 <= len(feynman_body["quizItems"]) <= 5

    # Read-only guarantee: goal revision unchanged
    after_detail = detail(client, goal_id)
    assert after_detail["goal"]["sourceVersion"] == goal_detail["goal"]["sourceVersion"]


def test_dojo_synthesize_sparse_goal_without_tasks(
    b6_client: tuple[TestClient, list[str]],
) -> None:
    client, emails = b6_client
    register(client, emails, prefix="b6-sparse")
    goal = create_goal(client, title="Rust 所有权与生命周期入门")
    goal_id = goal["goalId"]

    resp = client.post(
        f"/api/v1/dojo/goals/{goal_id}/synthesize",
        json={},
        headers=headers(client),
    )
    assert resp.status_code == 200, resp.text
    body = resp.json()
    _assert_strict_camel_case(body)
    _assert_no_forbidden_jargon(body)
    assert 6 <= len(body["concepts"]) <= 10
    assert 8 <= len(body["podcastScript"]) <= 12
    assert 3 <= len(body["quizItems"]) <= 5


def test_dojo_ask_grounded_citations_and_zero_hallucination(
    b6_client: tuple[TestClient, list[str]],
) -> None:
    client, emails = b6_client
    register(client, emails, prefix="b6-ask")
    goal_id, _ = _create_rich_goal(client)

    source_text = (
        "## 背压与连接池规范\n"
        "1. 使用 asyncio.Semaphore(32) 配合有界队列 asyncio.Queue(maxsize=128) 可有效防止高并发内存打爆。\n"
    )

    # 1. Grounded question matching both pasted sourceText and execution_logs
    ask_resp = client.post(
        f"/api/v1/dojo/goals/{goal_id}/ask",
        json={
            "question": "高并发压测内存攀升时，如何用 Semaphore 和有界队列做背压控制？",
            "sourceText": source_text,
        },
        headers=headers(client),
    )
    assert ask_resp.status_code == 200, ask_resp.text
    body = ask_resp.json()
    _assert_strict_camel_case(body)
    _assert_no_forbidden_jargon(body)
    assert set(body.keys()) == {"answer", "citations", "suggestedFlashcard"}
    assert len(body["citations"]) >= 1
    citation_types = {c["type"] for c in body["citations"]}
    assert citation_types <= {"task", "log", "source"}
    assert "source" in citation_types or "log" in citation_types
    assert body["suggestedFlashcard"]["front"]
    assert body["suggestedFlashcard"]["back"]

    # 2. Out-of-corpus question should honestly decline instead of hallucinating
    miss_resp = client.post(
        f"/api/v1/dojo/goals/{goal_id}/ask",
        json={
            "question": "量子引力弦理论在黑洞熵计算中的全息对偶推导是什么？",
            "sourceText": "",
        },
        headers=headers(client),
    )
    assert miss_resp.status_code == 200, miss_resp.text
    miss_body = miss_resp.json()
    _assert_strict_camel_case(miss_body)
    assert "暂未检索到" in miss_body["answer"]
    assert miss_body["suggestedFlashcard"]["front"]


def test_dojo_save_sm2_real_persistence_and_idempotent_dedup(
    b6_client: tuple[TestClient, list[str]],
) -> None:
    client, emails = b6_client
    register(client, emails, prefix="b6-sm2")
    goal_id, goal_detail = _create_rich_goal(client)
    other_goal = create_goal(client, title="另一个独立目标")
    task_id = goal_detail["tasks"][0]["taskId"]

    cards = [
        {
            "front": "为什么高并发异步服务需要有界队列与信号量？",
            "back": "信号量限制下游并发上限，有界队列向上游反压限速，防止内存持续膨胀。",
        },
        {
            "front": "协程捕获 CancelledError 时为何不可静默吞掉？",
            "back": "应在 finally 释放连接并继续传播取消信号，确保结构化并发及时收尾。",
        },
        # In-batch duplicate of card #1 should be deduplicated automatically
        {
            "front": "为什么高并发异步服务需要有界队列与信号量？",
            "back": "重复卡片内容",
        },
    ]

    first = client.post(
        "/api/v1/dojo/quiz/save-sm2",
        json={"goalId": goal_id, "taskId": task_id, "cards": cards},
        headers=headers(client),
    )
    assert first.status_code == 200, first.text
    first_body = first.json()
    _assert_strict_camel_case(first_body)
    assert set(first_body.keys()) == {"savedCount", "cardIds"}
    assert first_body["savedCount"] == 2
    assert len(first_body["cardIds"]) == 2

    # Cards must be immediately visible in real GET /api/v1/learning/review-cards/due
    due_resp = client.get(f"/api/v1/learning/review-cards/due?goalId={goal_id}")
    assert due_resp.status_code == 200, due_resp.text
    due_body = due_resp.json()
    assert due_body["dueCount"] == 2
    assert {item["cardId"] for item in due_body["items"]} == set(first_body["cardIds"])

    # Exact replay -> idempotent: 0 new rows inserted, same cardIds returned
    second = client.post(
        "/api/v1/dojo/quiz/save-sm2",
        json={"goalId": goal_id, "taskId": task_id, "cards": cards[:2]},
        headers=headers(client),
    )
    assert second.status_code == 200, second.text
    second_body = second.json()
    assert second_body["savedCount"] == 0
    assert second_body["cardIds"] == first_body["cardIds"]

    # Partial replay (1 existing + 1 brand new) -> savedCount == 1, DB total == 3
    third = client.post(
        "/api/v1/dojo/quiz/save-sm2",
        json={
            "goalId": goal_id,
            "taskId": None,
            "cards": [
                cards[0],
                {
                    "front": "事件循环滞后时长升高说明了什么？",
                    "back": "说明主线程事件循环中混入了同步阻塞 I/O 或重 CPU 计算。",
                },
            ],
        },
        headers=headers(client),
    )
    assert third.status_code == 200, third.text
    third_body = third.json()
    assert third_body["savedCount"] == 1
    assert len(third_body["cardIds"]) == 2

    due_after = client.get(f"/api/v1/learning/review-cards/due?goalId={goal_id}").json()
    assert due_after["dueCount"] == 3

    # Cross-goal taskId mismatch -> 422 INVALID_REQUEST
    mismatch = client.post(
        "/api/v1/dojo/quiz/save-sm2",
        json={
            "goalId": other_goal["goalId"],
            "taskId": task_id,
            "cards": [{"front": "问题", "back": "回答"}],
        },
        headers=headers(client),
    )
    assert mismatch.status_code == 422
    assert mismatch.json()["error"]["code"] == "INVALID_REQUEST"


def test_dojo_auth_csrf_and_cross_user_404_isolation(
    b6_client: tuple[TestClient, list[str]],
) -> None:
    client, emails = b6_client
    register(client, emails, prefix="b6-owner")
    goal_id, goal_detail = _create_rich_goal(client, title="Owner Private Goal")
    task_id = goal_detail["tasks"][0]["taskId"]

    # 1. Unauthenticated requests -> 401 AUTH_REQUIRED
    anon = TestClient(client.app)
    for path, payload in (
        (f"/api/v1/dojo/goals/{goal_id}/synthesize", {}),
        (f"/api/v1/dojo/goals/{goal_id}/ask", {"question": "核心概念是什么？"}),
        (
            "/api/v1/dojo/quiz/save-sm2",
            {"goalId": goal_id, "cards": [{"front": "Q", "back": "A"}]},
        ),
    ):
        r = anon.post(path, json=payload)
        assert r.status_code == 401, f"{path}: {r.text}"
        assert r.json()["error"]["code"] == "AUTH_REQUIRED"

    # 2. Authenticated without CSRF -> 403 CSRF_TOKEN_INVALID
    for path, payload in (
        (f"/api/v1/dojo/goals/{goal_id}/synthesize", {}),
        (f"/api/v1/dojo/goals/{goal_id}/ask", {"question": "核心概念是什么？"}),
        (
            "/api/v1/dojo/quiz/save-sm2",
            {"goalId": goal_id, "cards": [{"front": "Q", "back": "A"}]},
        ),
    ):
        r = client.post(path, json=payload)
        assert r.status_code == 403, f"{path}: {r.text}"
        assert r.json()["error"]["code"] == "CSRF_TOKEN_INVALID"

    # 3. Cross-user access -> 404 RESOURCE_NOT_FOUND
    other = TestClient(client.app)
    register(other, emails, prefix="b6-intruder")
    other_goal = create_goal(other, title="Intruder Own Goal")

    r_synth = other.post(
        f"/api/v1/dojo/goals/{goal_id}/synthesize",
        json={},
        headers=headers(other),
    )
    assert r_synth.status_code == 404
    assert r_synth.json()["error"]["code"] == "RESOURCE_NOT_FOUND"

    r_ask = other.post(
        f"/api/v1/dojo/goals/{goal_id}/ask",
        json={"question": "尝试越权提问"},
        headers=headers(other),
    )
    assert r_ask.status_code == 404
    assert r_ask.json()["error"]["code"] == "RESOURCE_NOT_FOUND"

    r_save_goal = other.post(
        "/api/v1/dojo/quiz/save-sm2",
        json={"goalId": goal_id, "cards": [{"front": "越权卡片", "back": "不可写入"}]},
        headers=headers(other),
    )
    assert r_save_goal.status_code == 404
    assert r_save_goal.json()["error"]["code"] == "RESOURCE_NOT_FOUND"

    r_save_task = other.post(
        "/api/v1/dojo/quiz/save-sm2",
        json={
            "goalId": other_goal["goalId"],
            "taskId": task_id,
            "cards": [{"front": "越权任务卡片", "back": "不可写入"}],
        },
        headers=headers(other),
    )
    assert r_save_task.status_code == 404
    assert r_save_task.json()["error"]["code"] == "RESOURCE_NOT_FOUND"
