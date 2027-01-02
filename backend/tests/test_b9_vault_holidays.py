"""B9 verification & security tests for China holidays, MarkItDown vault, Obsidian export,
Flomo push, and automation blueprints.

Covers all 5 endpoints under /api/v1 against real PostgreSQL (0 skipped):
1. GET  /api/v1/calendar/china-holidays
2. POST /api/v1/vault/import-document
3. GET  /api/v1/vault/export/obsidian
4. POST /api/v1/vault/flomo/push
5. GET  /api/v1/vault/automation-blueprints

Includes:
- 401 AUTH_REQUIRED & 403 CSRF_TOKEN_INVALID enforcement across all endpoints
- Strict recursive camelCase verification on every JSON response
- 2026 & 2027 statutory holidays + compensatory workdays, 90-day upcoming advice,
  live CDN refresh + TTL cache + timeout/502 fallback
- Genuine in-memory .docx construction (Heading1/Heading2/body/list/table),
  PageIndex outline tree, transactional Goal/Stage/Task/GoalAudit creation,
  idempotent SM-2 review_cards save, and cross-user 404 isolation
- Red-team .docx zip-bomb / compression-ratio bomb / >200 entries / path traversal /
  XXE (UTF-8 & UTF-16LE) / corrupted zip / bad XML / invalid base64 / forbidden extensions
- Obsidian markdown & ZIP archive inspection (YAML frontmatter, [[wikilinks]],
  PersonalSkill SKILL.md, mermaid gantt, zero cross-user leakage)
- Flomo strict whitelist bypass gauntlet & zero secret leakage
- Automation blueprints valid JSON & header injection sanitization
"""

from __future__ import annotations

import base64
import io
import json
import os
import struct
import zipfile
from collections.abc import Iterator
from datetime import UTC, date, datetime, timedelta
from pathlib import Path
from typing import Any

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, text

from app.core.config import Settings
from app.core.db import session_scope
from app.main import create_app
from app.models.agent_memory import PersonalSkill
from app.models.entities import ExecutionLog, Stage, Task
from app.services import china_holidays, doc_vault
from tests.api._support import (
    CSRF_HEADER,
    cleanup_accounts,
    create_goal,
    detail,
    error_code,
    headers,
    register,
)

_W_NS = "http://schemas.openxmlformats.org/wordprocessingml/2006/main"


def _assert_strict_camel_case(value: Any, path: str = "$") -> None:
    """Recursively verify that every JSON object key is strictly camelCase."""

    if isinstance(value, dict):
        for key, item in value.items():
            assert isinstance(key, str), f"Non-string key at {path}: {key!r}"
            assert "_" not in key, f"snake_case key leak at {path}.{key}"
            assert key and not key[0].isupper(), f"PascalCase key leak at {path}.{key}"
            _assert_strict_camel_case(item, f"{path}.{key}")
    elif isinstance(value, list):
        for idx, item in enumerate(value):
            _assert_strict_camel_case(item, f"{path}[{idx}]")


def _database_url_from_dotenv() -> str | None:
    env_path = Path(__file__).resolve().parents[2] / ".env"
    if not env_path.is_file():
        return None
    for raw_line in env_path.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, val = line.split("=", 1)
        if key.strip() == "DATABASE_URL":
            cleaned = val.strip().strip('"').strip("'")
            if cleaned.startswith("postgresql+psycopg://"):
                return cleaned
    return None


def _build_b9_settings() -> Settings:
    """Resolve reachable PostgreSQL settings without ever silently skipping."""

    settings = Settings.from_env()
    candidates = [settings.database_url]
    if not os.environ.get("DATABASE_URL"):
        dotenv_url = _database_url_from_dotenv()
        if dotenv_url and dotenv_url not in candidates:
            candidates.insert(0, dotenv_url)

    last_error: Exception | None = None
    for url in candidates:
        engine = create_engine(url, connect_args={"connect_timeout": 2})
        try:
            with engine.connect() as conn:
                conn.execute(text("SELECT 1"))
            return settings.model_copy(update={"database_url": url})
        except Exception as exc:  # pragma: no cover - diagnostic fallback
            last_error = exc
        finally:
            engine.dispose()

    raise RuntimeError(
        "PostgreSQL database is required for B9 tests but was unreachable. "
        f"Tried {len(candidates)} URL(s); last error: {last_error}"
    )


def _cleanup_b9_rows(app: Any, emails: list[str]) -> None:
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
                "review_cards",
                "pending_telemetry_records",
                "wechat_bindings",
                "personal_skills",
                "patrol_alerts",
                "user_memory_items",
            ):
                session.execute(
                    text(f"DELETE FROM {table} WHERE user_id = ANY(:ids)"),
                    {"ids": ids},
                )
        session.commit()
    cleanup_accounts(app, emails)


@pytest.fixture()
def b9_client() -> Iterator[tuple[TestClient, list[str]]]:
    china_holidays.clear_holiday_cache()
    app = create_app(_build_b9_settings())
    emails: list[str] = []
    with TestClient(app) as client:
        try:
            yield client, emails
        finally:
            china_holidays.clear_holiday_cache()
            _cleanup_b9_rows(app, emails)


def _build_real_docx_bytes(document_xml: bytes, extra_entries: dict[str, bytes] | None = None) -> bytes:
    """Build a minimal standards-compliant .docx ZIP archive entirely in memory."""

    content_types = (
        b'<?xml version="1.0" encoding="UTF-8"?>'
        b'<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
        b'<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
        b'<Default Extension="xml" ContentType="application/xml"/>'
        b'<Override PartName="/word/document.xml" '
        b'ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>'
        b"</Types>"
    )
    rels = (
        b'<?xml version="1.0" encoding="UTF-8"?>'
        b'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        b'<Relationship Id="rId1" '
        b'Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" '
        b'Target="word/document.xml"/>'
        b"</Relationships>"
    )
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, mode="w", compression=zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("[Content_Types].xml", content_types)
        zf.writestr("_rels/.rels", rels)
        zf.writestr("word/document.xml", document_xml)
        if extra_entries:
            for name, payload in extra_entries.items():
                zf.writestr(name, payload)
    return buf.getvalue()


def _sample_thesis_docx_bytes() -> bytes:
    xml_str = f"""<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="{_W_NS}">
  <w:body>
    <w:p>
      <w:pPr><w:pStyle w:val="Heading1"/></w:pPr>
      <w:r><w:t>毕业设计开题与系统落地计划</w:t></w:r>
    </w:p>
    <w:p>
      <w:r><w:t>本项目旨在构建支持认知校准与多模态知识库导出的个人目标路由系统。</w:t></w:r>
    </w:p>
    <w:p>
      <w:pPr><w:pStyle w:val="Heading2"/></w:pPr>
      <w:r><w:t>第一阶段：文献调研与需求建模</w:t></w:r>
    </w:p>
    <w:p>
      <w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr></w:pPr>
      <w:r><w:t>核心指标：完成 20 篇目标规划与 SM-2 记忆曲线论文综述。</w:t></w:r>
    </w:p>
    <w:p>
      <w:pPr><w:pStyle w:val="Heading2"/></w:pPr>
      <w:r><w:t>第二阶段：核心引擎实现与压测验收</w:t></w:r>
    </w:p>
    <w:p>
      <w:r><w:t>基于 FastAPI 与 PostgreSQL 完成事务持久化与安全红队验证。</w:t></w:r>
    </w:p>
    <w:tbl>
      <w:tr>
        <w:tc><w:p><w:r><w:t>里程碑</w:t></w:r></w:p></w:tc>
        <w:tc><w:p><w:r><w:t>交付产物</w:t></w:r></w:p></w:tc>
      </w:tr>
      <w:tr>
        <w:tc><w:p><w:r><w:t>M1 开题答辩</w:t></w:r></w:p></w:tc>
        <w:tc><w:p><w:r><w:t>开题报告与原型架构图</w:t></w:r></w:p></w:tc>
      </w:tr>
      <w:tr>
        <w:tc><w:p><w:r><w:t>M2 系统验收</w:t></w:r></w:p></w:tc>
        <w:tc><w:p><w:r><w:t>全绿测试报告与论文终稿</w:t></w:r></w:p></w:tc>
      </w:tr>
    </w:tbl>
  </w:body>
</w:document>
"""
    return _build_real_docx_bytes(xml_str.encode("utf-8"))


def _count_review_cards(app: Any, user_email: str, goal_public_id: str) -> int:
    with session_scope(app.state.session_factory) as session:
        return int(
            session.execute(
                text(
                    "SELECT COUNT(*) FROM review_cards rc "
                    "JOIN users u ON u.id = rc.user_id "
                    "JOIN goals g ON g.id = rc.goal_id "
                    "WHERE lower(u.email) = :email AND g.public_id = :pid"
                ),
                {"email": user_email.lower(), "pid": goal_public_id},
            ).scalar_one()
        )


def _seed_goal_tasks_logs_and_skill(
    app: Any,
    user_email: str,
    goal_public_id: str,
    *,
    skill_slug: str,
    skill_title: str,
    skill_body: str,
) -> None:
    with session_scope(app.state.session_factory) as session:
        goal_row = session.execute(
            text("SELECT id, user_id FROM goals WHERE public_id = :pid"),
            {"pid": goal_public_id},
        ).one()
        goal_id, user_id = int(goal_row[0]), int(goal_row[1])
        stage = Stage(goal_id=goal_id, title="核心交付阶段", order_index=1)
        session.add(stage)
        session.flush()

        now = datetime.now(UTC)
        t_done = Task(
            goal_id=goal_id,
            stage_id=stage.id,
            title="完成需求文档：核心架构",
            status="COMPLETED",
            due_date=now.date(),
            priority="HIGH",
            planned_minutes=60,
            completion_criteria="文档评审通过",
            completed_at=now,
        )
        t_active = Task(
            goal_id=goal_id,
            stage_id=stage.id,
            title="联调 Obsidian 导出接口",
            status="IN_PROGRESS",
            due_date=now.date() + timedelta(days=3),
            priority="MEDIUM",
            planned_minutes=90,
            completion_criteria="ZIP 可正常解压",
        )
        t_blocked = Task(
            goal_id=goal_id,
            stage_id=stage.id,
            title="等待外部接口审批",
            status="BLOCKED",
            due_date=now.date() + timedelta(days=5),
            priority="LOW",
            planned_minutes=45,
            completion_criteria="拿到审批单",
        )
        session.add_all([t_done, t_active, t_blocked])
        session.flush()

        session.add(
            ExecutionLog(
                user_id=user_id,
                goal_id=goal_id,
                task_id=t_done.id,
                actual_minutes=55,
                content="顺利完成核心架构评审并沉淀关键决策。",
                recorded_at=now,
            )
        )
        session.add(
            PersonalSkill(
                user_id=user_id,
                slug=skill_slug,
                title=skill_title,
                trigger_condition="面对超过 90 分钟的复杂任务产生启动阻力时",
                strategy="先拆解为 15 分钟最小可验证切片并立即写下首个验收输出",
                markdown_body=skill_body,
                enabled=True,
                confidence=0.92,
                source_log_count=6,
            )
        )
        session.commit()


# ---------------------------------------------------------------------------
# 1. Auth (401) & CSRF (403) Protection Across All 5 B9 Endpoints
# ---------------------------------------------------------------------------


def test_b9_auth_and_csrf_protection(
    b9_client: tuple[TestClient, list[str]],
) -> None:
    """All 5 B9 endpoints enforce 401 AUTH_REQUIRED; both POST endpoints enforce 403 CSRF."""

    client, emails = b9_client

    for get_path in (
        "/api/v1/calendar/china-holidays?year=2027",
        "/api/v1/vault/export/obsidian?format=markdown",
        "/api/v1/vault/export/obsidian?format=zip",
        "/api/v1/vault/automation-blueprints",
    ):
        resp = client.get(get_path)
        assert resp.status_code == 401, f"{get_path}: {resp.text}"
        assert error_code(resp) == "AUTH_REQUIRED"

    post_cases: list[tuple[str, dict[str, Any]]] = [
        (
            "/api/v1/vault/import-document",
            {"filename": "notes.md", "rawText": "# 测试文档\n内容"},
        ),
        (
            "/api/v1/vault/flomo/push",
            {
                "webhookUrl": "https://flomoapp.com/iwh/12345/abcdef0123456789/",
                "content": "测试同步",
                "tags": ["GoalRoute"],
            },
        ),
    ]

    anon_csrf = headers(client)
    for path, payload in post_cases:
        resp = client.post(path, json=payload, headers=anon_csrf)
        assert resp.status_code == 401, f"{path}: {resp.text}"
        assert error_code(resp) == "AUTH_REQUIRED"

    register(client, emails, prefix="b9-auth")
    for path, payload in post_cases:
        no_csrf = client.post(path, json=payload)
        assert no_csrf.status_code == 403, f"{path}: {no_csrf.text}"
        assert error_code(no_csrf) == "CSRF_TOKEN_INVALID"

        bad_csrf = client.post(
            path,
            json=payload,
            headers={CSRF_HEADER: "invalid-csrf"},
        )
        assert bad_csrf.status_code == 403, f"{path}: {bad_csrf.text}"
        assert error_code(bad_csrf) == "CSRF_TOKEN_INVALID"


# ---------------------------------------------------------------------------
# 2. China Statutory Holidays & Compensatory Workdays Engine
# ---------------------------------------------------------------------------


def test_b9_china_holidays_builtin_upcoming_refresh_and_fallback(
    b9_client: tuple[TestClient, list[str]],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """China holidays returns accurate 2026 & 2027 statutory + compensatory schedules,
    90-day upcoming advice, live CDN refresh with cache, and graceful timeout/502 fallback."""

    client, emails = b9_client
    register(client, emails, prefix="b9-hol")

    # 1. 2026 built-in schedule
    resp_2026 = client.get(
        "/api/v1/calendar/china-holidays?year=2026&refresh=false",
        headers=headers(client),
    )
    assert resp_2026.status_code == 200, resp_2026.text
    d2026 = resp_2026.json()
    _assert_strict_camel_case(d2026)
    assert d2026["year"] == 2026
    assert d2026["source"] == "builtin_cn_2026_2027"
    days_2026 = {item["date"]: item for item in d2026["days"]}
    names_2026 = {item["name"] for item in d2026["days"]}
    assert {"元旦", "春节", "清明节", "劳动节", "端午节", "中秋节", "国庆节"} <= names_2026
    assert days_2026["2026-01-01"]["isOffDay"] is True
    assert days_2026["2026-01-04"]["isOffDay"] is False  # 元旦调休补班
    assert days_2026["2026-02-14"]["isOffDay"] is False  # 春节调休补班
    assert days_2026["2026-02-15"]["isOffDay"] is True
    assert days_2026["2026-10-10"]["isOffDay"] is False  # 国庆调休补班

    # 2. 2027 built-in schedule + deterministic 90-day upcoming check
    resp_2027 = client.get(
        "/api/v1/calendar/china-holidays?year=2027&refresh=false",
        headers=headers(client),
    )
    assert resp_2027.status_code == 200, resp_2027.text
    d2027 = resp_2027.json()
    _assert_strict_camel_case(d2027)
    assert d2027["year"] == 2027
    assert d2027["source"] == "builtin_cn_2026_2027"
    days_2027 = {item["date"]: item for item in d2027["days"]}
    assert days_2027["2027-01-01"]["isOffDay"] is True
    assert days_2027["2027-01-31"]["isOffDay"] is False  # 春节补班
    assert days_2027["2027-02-05"]["isOffDay"] is True
    assert days_2027["2027-05-08"]["isOffDay"] is False  # 五一补班
    assert days_2027["2027-09-26"]["isOffDay"] is False  # 国庆补班
    assert days_2027["2027-10-09"]["isOffDay"] is False  # 国庆补班

    # Service-level deterministic 90-day window check (today=2027-01-02 -> covers 元旦 & 春节 & 补班)
    det = china_holidays.get_china_holidays(year=2027, refresh=False, today=date(2027, 1, 2))
    _assert_strict_camel_case(det)
    upcoming_by_date = {u["date"]: u for u in det["upcoming"]}
    assert "2027-01-31" in upcoming_by_date
    assert upcoming_by_date["2027-01-31"]["isOffDay"] is False
    assert upcoming_by_date["2027-01-31"]["daysUntil"] == 29
    assert "补班" in upcoming_by_date["2027-01-31"]["advice"]
    assert "2027-02-05" in upcoming_by_date
    assert upcoming_by_date["2027-02-05"]["isOffDay"] is True
    assert "收口" in upcoming_by_date["2027-02-05"]["advice"]
    assert all(0 <= u["daysUntil"] <= 90 for u in det["upcoming"])

    # 3. refresh=true live CDN success + cache reuse
    cdn_calls: list[dict[str, Any]] = []

    def _fake_cdn_get(url: str, **kwargs: Any) -> httpx.Response:
        cdn_calls.append({"url": url, "kwargs": kwargs})
        return httpx.Response(
            200,
            request=httpx.Request("GET", url),
            json={
                "year": 2027,
                "days": [
                    {"name": "元旦", "date": "2027-01-01", "isOffDay": True},
                    {"name": "春节", "date": "2027-01-31", "isOffDay": False},
                    {"name": "春节", "date": "2027-02-05", "isOffDay": True},
                ],
            },
        )

    monkeypatch.setattr(china_holidays.httpx, "get", _fake_cdn_get)
    resp_live = client.get(
        "/api/v1/calendar/china-holidays?year=2027&refresh=true",
        headers=headers(client),
    )
    assert resp_live.status_code == 200, resp_live.text
    dlive = resp_live.json()
    _assert_strict_camel_case(dlive)
    assert dlive["source"] == "holiday_cn_live"
    assert len(dlive["days"]) == 3
    assert cdn_calls[0]["kwargs"]["follow_redirects"] is False

    # Subsequent refresh=false returns cached live data without additional HTTP call
    resp_cached = client.get(
        "/api/v1/calendar/china-holidays?year=2027&refresh=false",
        headers=headers(client),
    )
    assert resp_cached.status_code == 200
    assert resp_cached.json()["source"] == "holiday_cn_live"
    assert len(cdn_calls) == 1

    # 4. refresh=true timeout & 502 smoothly fall back to built-in schedule (never 500)
    china_holidays.clear_holiday_cache()
    monkeypatch.setattr(
        china_holidays.httpx,
        "get",
        lambda url, **kw: (_ for _ in ()).throw(
            httpx.ConnectTimeout("timeout", request=httpx.Request("GET", url))
        ),
    )
    resp_to = client.get(
        "/api/v1/calendar/china-holidays?year=2027&refresh=true",
        headers=headers(client),
    )
    assert resp_to.status_code == 200, resp_to.text
    assert resp_to.json()["source"] == "builtin_cn_2026_2027"
    assert len(resp_to.json()["days"]) >= 20

    monkeypatch.setattr(
        china_holidays.httpx,
        "get",
        lambda url, **kw: httpx.Response(502, request=httpx.Request("GET", url), text="bad gw"),
    )
    resp_502 = client.get(
        "/api/v1/calendar/china-holidays?year=2026&refresh=true",
        headers=headers(client),
    )
    assert resp_502.status_code == 200, resp_502.text
    assert resp_502.json()["source"] == "builtin_cn_2026_2027"

    # Out-of-builtin year (2025) returns builtin_fallback empty list; invalid year 422
    resp_2025 = client.get(
        "/api/v1/calendar/china-holidays?year=2025&refresh=false",
        headers=headers(client),
    )
    assert resp_2025.status_code == 200
    assert resp_2025.json()["source"] == "builtin_fallback"
    assert resp_2025.json()["days"] == []

    resp_bad_year = client.get(
        "/api/v1/calendar/china-holidays?year=1999",
        headers=headers(client),
    )
    assert resp_bad_year.status_code == 422


# ---------------------------------------------------------------------------
# 3. MarkItDown + PageIndex Document Importer (.docx / .md / .txt)
# ---------------------------------------------------------------------------


def test_b9_import_docx_md_txt_create_goal_and_idempotent_flashcards(
    b9_client: tuple[TestClient, list[str]],
) -> None:
    """In-memory real .docx converts cleanly to Markdown, PageIndex outline, stages, flashcards;
    createGoal persists Goal/Stage/Task/GoalAudit in one transaction; saveFlashcardsGoalId writes
    idempotent review_cards and rejects cross-user goalId with 404."""

    client, emails = b9_client
    user_a = register(client, emails, prefix="b9-doc-a")
    target_goal = create_goal(client, title="User A Flashcard Target Goal")
    target_goal_id = target_goal["goalId"]

    with TestClient(client.app) as client_b:
        register(client_b, emails, prefix="b9-doc-b")
        other_goal_id = create_goal(client_b, title="User B Secret Goal")["goalId"]

    docx_b64 = base64.b64encode(_sample_thesis_docx_bytes()).decode("ascii")

    # 1. Import real .docx with createGoal=True & saveFlashcardsGoalId
    resp_docx = client.post(
        "/api/v1/vault/import-document",
        json={
            "filename": "毕业设计开题报告.docx",
            "contentBase64": docx_b64,
            "weeklyAvailableMinutes": 420,
            "createGoal": True,
            "saveFlashcardsGoalId": target_goal_id,
        },
        headers=headers(client),
    )
    assert resp_docx.status_code == 200, resp_docx.text
    d = resp_docx.json()
    _assert_strict_camel_case(d)
    assert d["filename"] == "毕业设计开题报告.docx"
    assert d["format"] == "docx"
    assert "# 毕业设计开题与系统落地计划" in d["markdown"]
    assert "## 第一阶段：文献调研与需求建模" in d["markdown"]
    assert "## 第二阶段：核心引擎实现与压测验收" in d["markdown"]
    assert "| 里程碑 | 交付产物 |" in d["markdown"]
    assert "| M1 开题答辩 | 开题报告与原型架构图 |" in d["markdown"]

    assert len(d["outline"]) == 3
    assert d["outline"][0]["level"] == 1
    assert d["outline"][0]["childrenCount"] == 2
    assert len(d["stages"]) >= 2
    assert 3 <= len(d["flashcards"]) <= 6

    created_gid = d["createdGoalId"]
    assert created_gid and created_gid == d["goalId"]
    goal_view = detail(client, created_gid)
    assert goal_view["goal"]["title"] == "毕业设计开题与系统落地计划"
    assert len(goal_view["stages"]) == len(d["stages"])
    assert len(goal_view["tasks"]) == sum(len(s["tasks"]) for s in d["stages"])

    # Verify review_cards persisted and deduplicated on repeat import
    assert d["savedFlashcardsCount"] == len(d["flashcards"])
    assert len(d["cardIds"]) == d["savedFlashcardsCount"]
    assert _count_review_cards(client.app, user_a, target_goal_id) == d["savedFlashcardsCount"]

    resp_dup = client.post(
        "/api/v1/vault/import-document",
        json={
            "filename": "毕业设计开题报告.docx",
            "contentBase64": docx_b64,
            "createGoal": False,
            "saveFlashcardsGoalId": target_goal_id,
        },
        headers=headers(client),
    )
    assert resp_dup.status_code == 200, resp_dup.text
    assert resp_dup.json()["savedFlashcardsCount"] == 0
    assert resp_dup.json()["cardIds"] == []
    assert _count_review_cards(client.app, user_a, target_goal_id) == d["savedFlashcardsCount"]

    # 2. Import .md via rawText and .txt via base64
    resp_md = client.post(
        "/api/v1/vault/import-document",
        json={
            "filename": "rust-roadmap.md",
            "rawText": "# Rust 系统编程\n## 所有权与借用检查\n理解栈内存与生命周期标注。\n## 异步运行时\n掌握 Tokio 任务调度。\n",
        },
        headers=headers(client),
    )
    assert resp_md.status_code == 200, resp_md.text
    md_data = resp_md.json()
    _assert_strict_camel_case(md_data)
    assert md_data["format"] == "markdown"
    assert len(md_data["outline"]) == 3

    txt_b64 = base64.b64encode(
        "第一章 算法基础\n掌握排序与二分查找模板。\n第二章 图论进阶\n练习最短路径与拓扑排序。\n".encode(
            "utf-8"
        )
    ).decode("ascii")
    resp_txt = client.post(
        "/api/v1/vault/import-document",
        json={"filename": "study-notes.txt", "contentBase64": txt_b64},
        headers=headers(client),
    )
    assert resp_txt.status_code == 200, resp_txt.text
    txt_data = resp_txt.json()
    _assert_strict_camel_case(txt_data)
    assert txt_data["format"] == "txt"
    assert "## 第一章 算法基础" in txt_data["markdown"]

    # 3. Cross-user saveFlashcardsGoalId -> 404 RESOURCE_NOT_FOUND
    resp_cross = client.post(
        "/api/v1/vault/import-document",
        json={
            "filename": "notes.md",
            "rawText": "# 私有笔记\n不应写入他人目标",
            "createGoal": True,
            "saveFlashcardsGoalId": other_goal_id,
        },
        headers=headers(client),
    )
    assert resp_cross.status_code == 404, resp_cross.text
    assert error_code(resp_cross) == "RESOURCE_NOT_FOUND"


def test_b9_import_document_zip_bomb_xxe_and_malformed_hell(
    b9_client: tuple[TestClient, list[str]],
) -> None:
    """Red-team .docx security gauntlet: zip-bomb, high compression ratio, >200 entries,
    path traversal, UTF-8/UTF-16LE XXE, corrupted zip, missing XML, malformed XML,
    bad base64, oversized base64, and dangerous extensions all return 422 (never 500)."""

    client, emails = b9_client
    register(client, emails, prefix="b9-sec-doc")

    # 1. >5MB uncompressed zip-bomb (compresses to ~6KB of deflate!)
    bomb_6mb_xml = (
        f'<w:document xmlns:w="{_W_NS}"><w:body><w:p><w:r><w:t>'
        + ("A" * (6 * 1024 * 1024))
        + "</w:t></w:r></w:p></w:body></w:document>"
    ).encode("utf-8")
    bomb_6mb_docx = _build_real_docx_bytes(bomb_6mb_xml)
    assert len(bomb_6mb_docx) < 100_000, "Sanity: bomb should compress well under 100KB"
    resp_bomb = client.post(
        "/api/v1/vault/import-document",
        json={
            "filename": "bomb6mb.docx",
            "contentBase64": base64.b64encode(bomb_6mb_docx).decode("ascii"),
        },
        headers=headers(client),
    )
    assert resp_bomb.status_code == 422, resp_bomb.text
    assert error_code(resp_bomb) == "DOCUMENT_TOO_LARGE"

    # 1b. Forged ZIP header: declared file_size=10 while real decompressed stream is 6MB
    forged_bytes = bytearray(bomb_6mb_docx)
    target_name = b"word/document.xml"
    # Patch local file header uncompressed size (offset +22..+26 from PK\x03\x04)
    pos = 0
    while True:
        lh = forged_bytes.find(b"PK\x03\x04", pos)
        if lh == -1:
            break
        fname_len = struct.unpack_from("<H", forged_bytes, lh + 26)[0]
        if forged_bytes[lh + 30 : lh + 30 + fname_len] == target_name:
            struct.pack_into("<I", forged_bytes, lh + 22, 10)
        pos = lh + 4
    # Patch central directory header uncompressed size (offset +24..+28 from PK\x01\x02)
    pos = 0
    while True:
        cd = forged_bytes.find(b"PK\x01\x02", pos)
        if cd == -1:
            break
        fname_len = struct.unpack_from("<H", forged_bytes, cd + 28)[0]
        if forged_bytes[cd + 46 : cd + 46 + fname_len] == target_name:
            struct.pack_into("<I", forged_bytes, cd + 24, 10)
        pos = cd + 4
    # Verify header forgery took effect so only streaming decompression can stop it
    with zipfile.ZipFile(io.BytesIO(bytes(forged_bytes)), mode="r") as check_zf:
        assert check_zf.getinfo("word/document.xml").file_size == 10
    resp_forged = client.post(
        "/api/v1/vault/import-document",
        json={
            "filename": "forged_header_bomb.docx",
            "contentBase64": base64.b64encode(bytes(forged_bytes)).decode("ascii"),
        },
        headers=headers(client),
    )
    assert resp_forged.status_code == 422, resp_forged.text
    assert error_code(resp_forged) in {"DOCUMENT_TOO_LARGE", "INVALID_REQUEST"}

    # 2. High compression ratio bomb (>1MB uncompressed, >100x compression ratio)
    bomb_ratio_xml = (
        f'<w:document xmlns:w="{_W_NS}"><w:body><w:p><w:r><w:t>'
        + ("B" * (2 * 1024 * 1024))
        + "</w:t></w:r></w:p></w:body></w:document>"
    ).encode("utf-8")
    bomb_ratio_docx = _build_real_docx_bytes(bomb_ratio_xml)
    resp_ratio = client.post(
        "/api/v1/vault/import-document",
        json={
            "filename": "ratio_bomb.docx",
            "contentBase64": base64.b64encode(bomb_ratio_docx).decode("ascii"),
        },
        headers=headers(client),
    )
    assert resp_ratio.status_code == 422, resp_ratio.text
    assert error_code(resp_ratio) == "DOCUMENT_TOO_LARGE"

    # 3. Too many entries (>200)
    many_entries = {f"word/extra_{i}.xml": b"<x/>" for i in range(205)}
    many_docx = _build_real_docx_bytes(
        f'<w:document xmlns:w="{_W_NS}"><w:body><w:p><w:r><w:t>hi</w:t></w:r></w:p></w:body></w:document>'.encode(),
        extra_entries=many_entries,
    )
    resp_many = client.post(
        "/api/v1/vault/import-document",
        json={
            "filename": "many.docx",
            "contentBase64": base64.b64encode(many_docx).decode("ascii"),
        },
        headers=headers(client),
    )
    assert resp_many.status_code == 422, resp_many.text
    assert error_code(resp_many) == "DOCUMENT_TOO_LARGE"

    # 4. Path traversal inside ZIP
    traversal_docx = _build_real_docx_bytes(
        f'<w:document xmlns:w="{_W_NS}"><w:body><w:p><w:r><w:t>ok</w:t></w:r></w:p></w:body></w:document>'.encode(),
        extra_entries={"../evil.txt": b"pwn"},
    )
    resp_trav = client.post(
        "/api/v1/vault/import-document",
        json={
            "filename": "trav.docx",
            "contentBase64": base64.b64encode(traversal_docx).decode("ascii"),
        },
        headers=headers(client),
    )
    assert resp_trav.status_code == 422, resp_trav.text
    assert error_code(resp_trav) == "INVALID_REQUEST"

    # 5. XXE payload (UTF-8 and UTF-16LE)
    xxe_xml = (
        '<?xml version="1.0"?>'
        '<!DOCTYPE foo [<!ENTITY xxe SYSTEM "file:///etc/passwd">]>'
        f'<w:document xmlns:w="{_W_NS}"><w:body><w:p><w:r><w:t>&xxe;</w:t></w:r></w:p></w:body></w:document>'
    )
    for label, xml_bytes in (
        ("xxe-utf8.docx", xxe_xml.encode("utf-8")),
        ("xxe-utf16.docx", xxe_xml.encode("utf-16-le")),
    ):
        xxe_docx = _build_real_docx_bytes(xml_bytes)
        resp_xxe = client.post(
            "/api/v1/vault/import-document",
            json={
                "filename": label,
                "contentBase64": base64.b64encode(xxe_docx).decode("ascii"),
            },
            headers=headers(client),
        )
        assert resp_xxe.status_code == 422, f"{label}: {resp_xxe.text}"
        assert error_code(resp_xxe) == "INVALID_REQUEST"

    # 6. Corrupted ZIP, missing word/document.xml, malformed XML, invalid base64
    corrupt_b64 = base64.b64encode(b"NOT_A_ZIP_FILE_CONTENT").decode("ascii")
    missing_xml_buf = io.BytesIO()
    with zipfile.ZipFile(missing_xml_buf, mode="w") as zf:
        zf.writestr("[Content_Types].xml", b"<Types/>")
    missing_xml_b64 = base64.b64encode(missing_xml_buf.getvalue()).decode("ascii")
    malformed_xml_b64 = base64.b64encode(
        _build_real_docx_bytes(b"<w:document><unclosed>")
    ).decode("ascii")

    for fname, bad_b64 in (
        ("corrupt.docx", corrupt_b64),
        ("missing.docx", missing_xml_b64),
        ("badxml.docx", malformed_xml_b64),
        ("badb64.docx", "!!!not-valid-base64!!!"),
    ):
        resp_bad = client.post(
            "/api/v1/vault/import-document",
            json={"filename": fname, "contentBase64": bad_b64},
            headers=headers(client),
        )
        assert resp_bad.status_code == 422, f"{fname}: {resp_bad.text}"

    # 7. Oversized base64 string (>7_000_000 chars)
    resp_huge_b64 = client.post(
        "/api/v1/vault/import-document",
        json={
            "filename": "oversized.txt",
            "contentBase64": "A" * (doc_vault.MAX_BASE64_CHARS + 100),
        },
        headers=headers(client),
    )
    assert resp_huge_b64.status_code == 422, resp_huge_b64.text
    assert error_code(resp_huge_b64) == "DOCUMENT_TOO_LARGE"

    # 8. Forbidden / dangerous file extensions (including dotfiles like ".exe")
    for evil_name in (
        "malware.exe",
        ".exe",
        ".bashrc",
        "page.html",
        "thesis.pdf",
        "script.js",
        "run.sh",
    ):
        resp_ext = client.post(
            "/api/v1/vault/import-document",
            json={"filename": evil_name, "rawText": "some content"},
            headers=headers(client),
        )
        assert resp_ext.status_code == 422, f"{evil_name}: {resp_ext.text}"
        assert error_code(resp_ext) == "INVALID_REQUEST"


# ---------------------------------------------------------------------------
# 4. Obsidian / SiYuan Export (Markdown + ZIP + Cross-User Isolation)
# ---------------------------------------------------------------------------


def test_b9_obsidian_export_markdown_zip_filter_and_isolation(
    b9_client: tuple[TestClient, list[str]],
) -> None:
    """Obsidian export generates YAML frontmatter, [[wikilinks]], PersonalSkill SKILL.md,
    valid mermaid gantt, and complete ZIP vault with strict per-user isolation."""

    client, emails = b9_client
    user_a = register(client, emails, prefix="b9-obs-a")
    goal_a1 = create_goal(client, title="考研英语与数据结构冲刺")
    create_goal(client, title="开源作品集与面试准备")
    _seed_goal_tasks_logs_and_skill(
        client.app,
        user_a,
        goal_a1["goalId"],
        skill_slug="micro-slice-start",
        skill_title="15分钟微切片启动法",
        skill_body="## 执行口诀\n把宏大目标拆成 15 分钟可验证产出，立即开始。",
    )

    # User B with secret goal & secret skill that MUST NEVER leak to User A
    with TestClient(client.app) as client_b:
        user_b = register(client_b, emails, prefix="b9-obs-b")
        goal_b = create_goal(client_b, title="USER_B_SECRET_GOAL_ONLY")
        _seed_goal_tasks_logs_and_skill(
            client.app,
            user_b,
            goal_b["goalId"],
            skill_slug="user-b-secret-skill",
            skill_title="USER_B_SECRET_SKILL_TITLE",
            skill_body="USER_B_CONFIDENTIAL_BODY",
        )

    # 1. format=markdown (all goals for User A)
    resp_md = client.get(
        "/api/v1/vault/export/obsidian?format=markdown",
        headers=headers(client),
    )
    assert resp_md.status_code == 200, resp_md.text
    md_json = resp_md.json()
    _assert_strict_camel_case(md_json)
    assert md_json["goalId"] is None
    assert md_json["goalCount"] == 2
    assert md_json["taskCount"] == 3
    assert md_json["skillCount"] == 1
    md_text = md_json["markdown"]
    assert md_text.startswith("---\n")
    assert "[[00-总览看板]]" in md_text
    assert "[[03-每日复盘模板]]" in md_text
    assert "[[01-目标路线/" in md_text
    assert "[[02-个人方法卡/micro-slice-start|15分钟微切片启动法]]" in md_text
    assert "15分钟微切片启动法" in md_text
    assert md_json["mermaidGantt"].startswith("```mermaid\ngantt\n")
    assert "dateFormat YYYY-MM-DD" in md_json["mermaidGantt"]
    assert "```mermaid\ngantt\n" in md_text
    # Zero cross-user leakage
    assert "USER_B_SECRET_GOAL_ONLY" not in md_text
    assert "USER_B_SECRET_SKILL_TITLE" not in md_text
    assert "USER_B_CONFIDENTIAL_BODY" not in md_text

    # 2. format=markdown filtered by ?goalId=goal_a1
    resp_single = client.get(
        f"/api/v1/vault/export/obsidian?goalId={goal_a1['goalId']}&format=markdown",
        headers=headers(client),
    )
    assert resp_single.status_code == 200, resp_single.text
    single_json = resp_single.json()
    _assert_strict_camel_case(single_json)
    assert single_json["goalId"] == goal_a1["goalId"]
    assert single_json["goalCount"] == 1
    assert "考研英语与数据结构冲刺" in single_json["markdown"]
    assert "开源作品集与面试准备" not in single_json["markdown"]

    # 3. format=zip binary archive inspection
    resp_zip = client.get(
        "/api/v1/vault/export/obsidian?format=zip",
        headers=headers(client),
    )
    assert resp_zip.status_code == 200, resp_zip.text
    assert resp_zip.headers["content-type"] == "application/zip"
    assert "goalroute-obsidian-vault.zip" in resp_zip.headers["content-disposition"]

    with zipfile.ZipFile(io.BytesIO(resp_zip.content), mode="r") as zf:
        names = set(zf.namelist())
        assert "00-总览看板.md" in names
        assert "03-每日复盘模板.md" in names
        goal_files = [n for n in names if n.startswith("01-目标路线/") and n.endswith(".md")]
        skill_files = [n for n in names if n.startswith("02-个人方法卡/") and n.endswith(".md")]
        assert len(goal_files) == 2
        assert len(skill_files) == 1
        assert "02-个人方法卡/micro-slice-start.md" in names

        for entry_name in names:
            content = zf.read(entry_name).decode("utf-8")
            assert content.startswith("---\n"), f"{entry_name} missing YAML frontmatter"
            assert "USER_B_SECRET_GOAL_ONLY" not in content
            assert "USER_B_SECRET_SKILL_TITLE" not in content
            assert "USER_B_CONFIDENTIAL_BODY" not in content

        dashboard = zf.read("00-总览看板.md").decode("utf-8")
        assert "[[01-目标路线/" in dashboard
        assert "[[02-个人方法卡/micro-slice-start|15分钟微切片启动法]]" in dashboard
        assert "```mermaid\ngantt\n" in dashboard

    # 4. Cross-user goalId -> 404 RESOURCE_NOT_FOUND (both markdown and zip)
    for fmt in ("markdown", "zip"):
        resp_cross = client.get(
            f"/api/v1/vault/export/obsidian?goalId={goal_b['goalId']}&format={fmt}",
            headers=headers(client),
        )
        assert resp_cross.status_code == 404, f"fmt={fmt}: {resp_cross.text}"
        assert error_code(resp_cross) == "RESOURCE_NOT_FOUND"

    # 5. Empty user (0 goals, 0 skills) exports cleanly in both markdown and zip
    with TestClient(client.app) as client_c:
        register(client_c, emails, prefix="b9-obs-empty")
        empty_md = client_c.get(
            "/api/v1/vault/export/obsidian?format=markdown",
            headers=headers(client_c),
        )
        assert empty_md.status_code == 200
        assert empty_md.json()["goalCount"] == 0
        assert empty_md.json()["skillCount"] == 0

        empty_zip = client_c.get(
            "/api/v1/vault/export/obsidian?format=zip",
            headers=headers(client_c),
        )
        assert empty_zip.status_code == 200
        with zipfile.ZipFile(io.BytesIO(empty_zip.content), mode="r") as zf:
            names = set(zf.namelist())
            assert "00-总览看板.md" in names
            assert "02-个人方法卡/README.md" in names
            assert "03-每日复盘模板.md" in names


# ---------------------------------------------------------------------------
# 5. Flomo Push (Strict Whitelist + Tags + Zero Secret Leakage)
# ---------------------------------------------------------------------------


def test_b9_flomo_push_tags_errors_and_whitelist_bypass(
    b9_client: tuple[TestClient, list[str]],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Flomo push formats tags, posts to strictly validated https://flomoapp.com/iwh/...,
    degrades cleanly without leaking the secret webhook URL, and rejects all bypasses."""

    client, emails = b9_client
    register(client, emails, prefix="b9-flomo")

    canary_marker = "canary_flomo_987654321"
    valid_webhook = f"https://flomoapp.com/iwh/889900/{canary_marker}/"
    posted: list[dict[str, Any]] = []

    def _ok_flomo_post(url: str, **kwargs: Any) -> httpx.Response:
        posted.append({"url": url, "kwargs": kwargs})
        return httpx.Response(200, request=httpx.Request("POST", url), json={"code": 0})

    monkeypatch.setattr(doc_vault.httpx, "post", _ok_flomo_post)

    resp_ok = client.post(
        "/api/v1/vault/flomo/push",
        json={
            "webhookUrl": valid_webhook,
            "content": "今日完成 B9 文档导入与节假日引擎验证。",
            "tags": ["#GoalRoute", "复盘", "#GoalRoute"],
        },
        headers=headers(client),
    )
    assert resp_ok.status_code == 200, resp_ok.text
    dok = resp_ok.json()
    _assert_strict_camel_case(dok)
    assert dok["ok"] is True
    assert dok["httpStatus"] == 200
    assert isinstance(dok["latencyMs"], int) and dok["latencyMs"] >= 0
    assert len(posted) == 1
    assert posted[0]["url"] == valid_webhook
    assert posted[0]["kwargs"]["follow_redirects"] is False
    sent_content = posted[0]["kwargs"]["json"]["content"]
    assert "今日完成 B9 文档导入与节假日引擎验证。" in sent_content
    assert "#GoalRoute" in sent_content
    assert "#复盘" in sent_content
    assert sent_content.count("#GoalRoute") == 1

    # 1b. Real Flomo webhook with Base64 user ID containing '=' padding succeeds
    b64_flomo_url = "https://flomoapp.com/iwh/MTIzNDU=/a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4/"
    resp_b64_id = client.post(
        "/api/v1/vault/flomo/push",
        json={
            "webhookUrl": b64_flomo_url,
            "content": "支持真实 Flomo Base64 用户 ID 路径。",
            "tags": ["GoalRoute"],
        },
        headers=headers(client),
    )
    assert resp_b64_id.status_code == 200, resp_b64_id.text
    assert resp_b64_id.json()["ok"] is True

    # Remote HTTP 502 & ConnectTimeout -> ok=False & ZERO secret leakage
    monkeypatch.setattr(
        doc_vault.httpx,
        "post",
        lambda url, **kw: httpx.Response(
            502,
            request=httpx.Request("POST", url),
            text=f"bad gateway for {canary_marker}",
        ),
    )
    resp_502 = client.post(
        "/api/v1/vault/flomo/push",
        json={"webhookUrl": valid_webhook, "content": "测试 502"},
        headers=headers(client),
    )
    assert resp_502.status_code == 200, resp_502.text
    assert resp_502.json()["ok"] is False
    assert resp_502.json()["httpStatus"] == 502
    assert canary_marker not in resp_502.text
    assert "flomoapp.com/iwh" not in resp_502.text

    monkeypatch.setattr(
        doc_vault.httpx,
        "post",
        lambda url, **kw: (_ for _ in ()).throw(
            httpx.ConnectTimeout(f"timeout {url}", request=httpx.Request("POST", url))
        ),
    )
    resp_to = client.post(
        "/api/v1/vault/flomo/push",
        json={"webhookUrl": valid_webhook, "content": "测试超时"},
        headers=headers(client),
    )
    assert resp_to.status_code == 200, resp_to.text
    assert resp_to.json()["ok"] is False
    assert resp_to.json()["httpStatus"] == 0
    assert canary_marker not in resp_to.text

    # Whitelist bypass gauntlet -> 422 INVALID_REQUEST, zero HTTP calls
    monkeypatch.setattr(
        doc_vault.httpx,
        "post",
        lambda *a, **kw: (_ for _ in ()).throw(AssertionError("must not call network")),
    )
    for evil_url in (
        "http://flomoapp.com/iwh/889900/abcdef0123456789/",
        "https://flomoapp.com.evil.com/iwh/889900/abcdef0123456789/",
        "https://flomoapp.com@evil.com/iwh/889900/abcdef0123456789/",
        "https://flomoapp.com:8443/iwh/889900/abcdef0123456789/",
        "https://flomoapp.com:abc/iwh/12345/abcdefgh",
        "https://flomoapp.com:99999/iwh/12345/abcdefgh",
        "https://[invalid/iwh/12345/abcdefgh",
        "https://flomoapp.com/iwh/../../admin",
        "https://flomoapp.com/iwh/889900/abcdef0123456789?extra=1",
        "https://flomoapp.com/iwh/889900/abcdef0123456789#frag",
        "https://flomoapp.com/iwh/889900/%2e%2e/abcdef0123456789",
        "https://flomoapp.com/other/889900/abcdef0123456789",
        "https://127.0.0.1/iwh/889900/abcdef0123456789",
    ):
        resp_bad = client.post(
            "/api/v1/vault/flomo/push",
            json={"webhookUrl": evil_url, "content": "绕过测试"},
            headers=headers(client),
        )
        assert resp_bad.status_code == 422, f"Flomo bypass not blocked: {evil_url!r}"
        assert error_code(resp_bad) == "INVALID_REQUEST"


# ---------------------------------------------------------------------------
# 6. Automation Blueprints & Header Injection Defense
# ---------------------------------------------------------------------------


def test_b9_automation_blueprints_and_header_injection_defense(
    b9_client: tuple[TestClient, list[str]],
) -> None:
    """Automation blueprints embed sanitized Origin/Host into valid JSON & Markdown,
    and neutralize malicious header injection payloads."""

    client, emails = b9_client
    register(client, emails, prefix="b9-auto")

    # 1. Clean Origin header
    resp_origin = client.get(
        "/api/v1/vault/automation-blueprints",
        headers={**headers(client), "Origin": "https://goalroute.example.cn"},
    )
    assert resp_origin.status_code == 200, resp_origin.text
    data = resp_origin.json()
    _assert_strict_camel_case(data)
    assert data["baseUrl"] == "https://goalroute.example.cn"
    assert "https://goalroute.example.cn/mcp" in data["openclawSkillMd"]
    assert "https://goalroute.example.cn/api/v1/vault/import-document" in data["iosShortcutGuide"]

    cherry = json.loads(data["cherryStudioMcpJson"])
    assert cherry["mcpServers"]["goalroute"]["url"] == "https://goalroute.example.cn/mcp"
    assert cherry["mcpServers"]["goalroute"]["metadata"]["baseUrl"] == "https://goalroute.example.cn"

    n8n = json.loads(data["n8nWebhookJson"])
    assert n8n["meta"]["goalrouteBaseUrl"] == "https://goalroute.example.cn"
    assert any(
        node["parameters"].get("url") == "https://goalroute.example.cn/api/v1/vault/import-document"
        for node in n8n["nodes"]
    )

    # 2. X-Forwarded-Host + X-Forwarded-Proto when Origin is absent
    resp_fwd = client.get(
        "/api/v1/vault/automation-blueprints",
        headers={
            **headers(client),
            "X-Forwarded-Host": "studio.goalroute.cn:8443",
            "X-Forwarded-Proto": "https",
        },
    )
    assert resp_fwd.status_code == 200, resp_fwd.text
    assert resp_fwd.json()["baseUrl"] == "https://studio.goalroute.cn:8443"

    # 3. Malicious Origin / X-Forwarded-Host headers are rejected and fall back safely
    for malicious_origin in (
        "https://evil.com/injected-path",
        'https://evil.com"><script>alert(1)</script>',
        "https://evil.com`whoami`",
        "javascript:alert(1)",
        "https://user:pass@evil.com",
        # Round 2 red-team IPv6 scope_id injection vectors
        "http://[fe80::1%25(evil)=1]:8000",
    ):
        resp_inj = client.get(
            "/api/v1/vault/automation-blueprints",
            headers={
                **headers(client),
                "Origin": malicious_origin,
                "X-Forwarded-Host": "bad host;rm -rf /",
            },
        )
        assert resp_inj.status_code == 200, resp_inj.text
        inj_data = resp_inj.json()
        _assert_strict_camel_case(inj_data)
        assert inj_data["baseUrl"] == "http://testserver"
        assert "evil" not in inj_data["openclawSkillMd"]
        assert "rm -rf" not in inj_data["iosShortcutGuide"]
        # JSON outputs remain valid JSON even under attack headers
        json.loads(inj_data["cherryStudioMcpJson"])
        json.loads(inj_data["n8nWebhookJson"])

    # 3b. Malicious X-Forwarded-Host with IPv6 scope_id markdown link injection
    resp_xfh_inj = client.get(
        "/api/v1/vault/automation-blueprints",
        headers={
            **headers(client),
            "X-Forwarded-Host": "[fe80::1%25](https://evil.com)[x]:8000",
            "X-Forwarded-Proto": "https",
        },
    )
    assert resp_xfh_inj.status_code == 200, resp_xfh_inj.text
    xfh_data = resp_xfh_inj.json()
    _assert_strict_camel_case(xfh_data)
    assert xfh_data["baseUrl"] == "http://testserver"
    assert "evil.com" not in xfh_data["openclawSkillMd"]
    assert "evil.com" not in xfh_data["iosShortcutGuide"]

    # 4. Unit-level CRLF / quote / userinfo / IPv6 scope_id sanitization check
    for raw_bad in (
        "https://evil.com\r\nX-Injected: 1",
        "https://evil.com\nfoo",
        "https://evil.com?x=1",
        "https://evil.com#frag",
        "ftp://evil.com",
        "https://evil.com:99999",
        "http://[fe80::1%25(evil)=1]:8000",
        "http://[fe80::1%eth0]:8000",
    ):
        assert doc_vault.sanitize_base_url(raw_bad) is None
