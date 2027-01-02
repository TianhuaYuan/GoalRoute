"""B14 adversarial QA & verification tests for Portability, Backup & System Audit.

Covers Window 19 (GoalRoute 4.0) locked contract:
- Round 1 (Functional):
  * POST /api/v1/portability/import-csv for TickTick (BOM + preamble), Notion
    (date ranges & natural dates), Todoist (section/task/note + duration unit),
    and Generic Chinese/English CSVs — both dryRun=true (zero DB writes) and
    dryRun=false (single-transaction insert, pre-existing goals untouched).
  * GET /api/v1/portability/backup.json across all 7 collections with
    deterministic SHA-256 canonical checksum verification.
  * POST /api/v1/portability/verify-backup happy path, tamper detection
    (task title, counts, checksum, schemaVersion, dangling reference, injected
    secret field), malformed shapes, and strict DB read-only invariant.
  * GET /api/v1/portability/system-audit with exact 6 live checks, valid status
    enum, score bounds [0, 100], and live DB metrics reflection.
- Round 2 (Adversarial Security & Boundaries):
  * Auth 401 (AUTH_REQUIRED) on all 4 endpoints; CSRF 403 (CSRF_TOKEN_INVALID)
    on both POST endpoints.
  * DoS guards: >2MB CSV -> 413 CSV_PAYLOAD_TOO_LARGE; 301 rows -> 422
    CSV_ROW_LIMIT_EXCEEDED; exact 300 rows accepted; >10MB verify-backup rejected
    cleanly without 500; extra forbidden fields -> 422.
  * Malformed CSV resilience (zero 500s): BOM, NUL bytes, control chars,
    unbalanced quotes, blank lines, empty titles, >200-char titles, bad dates
    and negative/weird durations.
  * Secret zero-leak audit on backup.json and system-audit (password_hash,
    api_key, bot_token_enc, token_hash, csrf_token_hash & raw secret values).
  * Cross-user isolation across backup.json, system-audit, and import-csv.
"""

from __future__ import annotations

import copy
import hashlib
import json
import os
import re
import uuid
from collections.abc import Iterator
from datetime import UTC, date, datetime, timedelta
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, text

from app.core.config import Settings
from app.core.db import session_scope
from app.core.timezone import USER_TIMEZONE
from app.main import create_app
from app.models.agent_memory import PatrolAlert, PersonalSkill, UserMemoryItem
from app.models.channels_telemetry import (
    PendingTelemetryRecord,
    ReviewCard,
    WechatBinding,
)
from app.models.entities import ExecutionLog, Stage, Task
from tests.api._support import (
    CSRF_HEADER,
    PASSWORD,
    cleanup_accounts,
    create_goal,
    create_proposal,
    detail,
    error_code,
    headers,
    register,
)

BACKUP_SCHEMA_VERSION = "goalroute.backup.v4"
MAX_CSV_BYTES = 2 * 1024 * 1024
MAX_CSV_ROWS = 300
MAX_BACKUP_VERIFY_BYTES = 10 * 1024 * 1024

SHA256_HEX_RE = re.compile(r"^[0-9a-f]{64}$")
ISO_DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")

EXPECTED_BACKUP_SECTIONS: set[str] = {
    "goals",
    "stages",
    "tasks",
    "executionLogs",
    "memories",
    "reviewCards",
    "personalSkills",
}
EXPECTED_AUDIT_CHECK_IDS: set[str] = {
    "dbLatency",
    "goalsTasksIntegrity",
    "executionLogConsistency",
    "proposalBacklog",
    "cognitiveMemoryHealth",
    "modelChannelReadiness",
}
VALID_AUDIT_STATUSES: set[str] = {"ok", "warn", "info"}
VALID_TASK_STATUSES: set[str] = {"TODO", "IN_PROGRESS", "BLOCKED", "COMPLETED"}
VALID_PRIORITIES: set[str] = {"HIGH", "MEDIUM", "LOW"}

FORBIDDEN_SECRET_KEYS_LOWER: set[str] = {
    "password",
    "password_hash",
    "passwordhash",
    "api_key",
    "apikey",
    "api_key_ciphertext",
    "apikeyciphertext",
    "bot_token_enc",
    "bottokenenc",
    "token_hash",
    "tokenhash",
    "csrf_token_hash",
    "csrftokenhash",
}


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


def _assert_no_secrets_leaked(
    value: Any,
    *,
    forbidden_substrings: tuple[str, ...],
    path: str = "$",
) -> None:
    """Recursively assert no secret field name or raw secret substring appears."""

    if isinstance(value, dict):
        for key, item in value.items():
            key_lower = str(key).lower()
            assert key_lower not in FORBIDDEN_SECRET_KEYS_LOWER, (
                f"Forbidden secret key leaked at {path}.{key}"
            )
            _assert_no_secrets_leaked(
                item,
                forbidden_substrings=forbidden_substrings,
                path=f"{path}.{key}",
            )
    elif isinstance(value, list):
        for idx, item in enumerate(value):
            _assert_no_secrets_leaked(
                item,
                forbidden_substrings=forbidden_substrings,
                path=f"{path}[{idx}]",
            )
    elif isinstance(value, str):
        for secret in forbidden_substrings:
            if secret:
                assert secret not in value, (
                    f"Forbidden secret value leaked at {path} (matched prefix {secret[:8]!r})"
                )


def _recompute_canonical_checksum(payload: dict[str, Any]) -> str:
    """Independently compute the locked canonical SHA-256 backup checksum."""

    canonical = {
        "schemaVersion": payload["schemaVersion"],
        "exportedAt": payload["exportedAt"],
        "counts": payload["counts"],
        "data": payload["data"],
    }
    encoded = json.dumps(
        canonical,
        sort_keys=True,
        separators=(",", ":"),
        ensure_ascii=False,
    ).encode("utf-8")
    return hashlib.sha256(encoded).hexdigest()


def _parse_iso_timestamp(value: Any) -> datetime:
    assert isinstance(value, str) and value.strip(), f"Expected ISO timestamp string, got {value!r}"
    normalized = value[:-1] + "+00:00" if value.endswith("Z") else value
    parsed = datetime.fromisoformat(normalized)
    assert parsed.tzinfo is not None, f"Timestamp missing timezone info: {value!r}"
    return parsed


def _database_url_from_dotenv() -> str | None:
    """Read DATABASE_URL from worktree or sibling main-repo .env when unset."""

    test_file = Path(__file__).resolve()
    candidates: list[Path] = [test_file.parents[2] / ".env"]
    if len(test_file.parents) >= 5:
        candidates.append(test_file.parents[4] / "GoalRoute" / ".env")

    for env_path in candidates:
        if not env_path.is_file():
            continue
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


def _build_b14_settings(**overrides: Any) -> Settings:
    """Resolve reachable PostgreSQL settings without silently skipping tests."""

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
            return settings.model_copy(update={"database_url": url, **overrides})
        except Exception as exc:  # pragma: no cover - diagnostic fallback
            last_error = exc
        finally:
            engine.dispose()

    raise RuntimeError(
        "PostgreSQL database is required for B14 portability tests but was unreachable. "
        f"Tried {len(candidates)} URL(s); last error: {last_error}"
    )


def _cleanup_b14_rows(app: Any, emails: list[str]) -> None:
    """Clean every per-user table in FK-safe order, then delete accounts."""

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
                "agent_messages",
                "agent_sessions",
                "planning_traces",
                "patrol_alerts",
                "user_memory_items",
                "personal_skills",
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
def b14_client() -> Iterator[tuple[TestClient, list[str]]]:
    app = create_app(_build_b14_settings())
    emails: list[str] = []
    with TestClient(app) as client:
        try:
            yield client, emails
        finally:
            _cleanup_b14_rows(app, emails)


def _user_id_by_email(app: Any, email: str) -> int:
    with session_scope(app.state.session_factory) as session:
        return int(
            session.execute(
                text("SELECT id FROM users WHERE lower(email) = :email"),
                {"email": email.lower()},
            ).scalar_one()
        )


def _user_db_secrets(app: Any, email: str) -> tuple[str, ...]:
    """Fetch real persisted password/session hashes so we can assert zero leakage."""

    with session_scope(app.state.session_factory) as session:
        row = session.execute(
            text("SELECT id, password_hash FROM users WHERE lower(email) = :email"),
            {"email": email.lower()},
        ).one()
        user_id, password_hash = int(row[0]), str(row[1])
        sess_rows = session.execute(
            text(
                "SELECT token_hash, csrf_token_hash FROM auth_sessions "
                "WHERE user_id = :uid"
            ),
            {"uid": user_id},
        ).all()
        secrets: list[str] = [password_hash]
        for token_hash, csrf_hash in sess_rows:
            if token_hash:
                secrets.append(str(token_hash))
            if csrf_hash:
                secrets.append(str(csrf_hash))
        return tuple(secrets)


def _user_row_counts(app: Any, email: str) -> dict[str, int]:
    """Return exact DB row counts across all user-scoped collections."""

    user_id = _user_id_by_email(app, email)
    with session_scope(app.state.session_factory) as session:
        goals = int(
            session.execute(
                text("SELECT COUNT(*) FROM goals WHERE user_id = :uid"),
                {"uid": user_id},
            ).scalar_one()
        )
        stages = int(
            session.execute(
                text(
                    "SELECT COUNT(*) FROM stages s "
                    "JOIN goals g ON g.id = s.goal_id WHERE g.user_id = :uid"
                ),
                {"uid": user_id},
            ).scalar_one()
        )
        tasks = int(
            session.execute(
                text(
                    "SELECT COUNT(*) FROM tasks t "
                    "JOIN goals g ON g.id = t.goal_id WHERE g.user_id = :uid"
                ),
                {"uid": user_id},
            ).scalar_one()
        )
        execution_logs = int(
            session.execute(
                text("SELECT COUNT(*) FROM execution_logs WHERE user_id = :uid"),
                {"uid": user_id},
            ).scalar_one()
        )
        memories = int(
            session.execute(
                text("SELECT COUNT(*) FROM user_memory_items WHERE user_id = :uid"),
                {"uid": user_id},
            ).scalar_one()
        )
        review_cards = int(
            session.execute(
                text("SELECT COUNT(*) FROM review_cards WHERE user_id = :uid"),
                {"uid": user_id},
            ).scalar_one()
        )
        personal_skills = int(
            session.execute(
                text("SELECT COUNT(*) FROM personal_skills WHERE user_id = :uid"),
                {"uid": user_id},
            ).scalar_one()
        )
        patrol_alerts = int(
            session.execute(
                text("SELECT COUNT(*) FROM patrol_alerts WHERE user_id = :uid"),
                {"uid": user_id},
            ).scalar_one()
        )
        proposals = int(
            session.execute(
                text("SELECT COUNT(*) FROM proposals WHERE user_id = :uid"),
                {"uid": user_id},
            ).scalar_one()
        )
        pending_telemetry = int(
            session.execute(
                text("SELECT COUNT(*) FROM pending_telemetry_records WHERE user_id = :uid"),
                {"uid": user_id},
            ).scalar_one()
        )
        wechat_bindings = int(
            session.execute(
                text("SELECT COUNT(*) FROM wechat_bindings WHERE user_id = :uid"),
                {"uid": user_id},
            ).scalar_one()
        )
    return {
        "goals": goals,
        "stages": stages,
        "tasks": tasks,
        "executionLogs": execution_logs,
        "memories": memories,
        "reviewCards": review_cards,
        "personalSkills": personal_skills,
        "patrolAlerts": patrol_alerts,
        "proposals": proposals,
        "pendingTelemetry": pending_telemetry,
        "wechatBindings": wechat_bindings,
    }


def _goal_snapshot(app: Any, goal_public_id: str) -> dict[str, Any]:
    """Capture immutable snapshot of an existing Goal + Stages + Tasks."""

    with session_scope(app.state.session_factory) as session:
        goal_row = session.execute(
            text(
                "SELECT id, title, revision, priority, due_date "
                "FROM goals WHERE public_id = :pid"
            ),
            {"pid": goal_public_id},
        ).one()
        goal_id = int(goal_row[0])
        stages = [
            (str(r[0]), str(r[1]), int(r[2]))
            for r in session.execute(
                text(
                    "SELECT public_id, title, order_index "
                    "FROM stages WHERE goal_id = :gid ORDER BY order_index, id"
                ),
                {"gid": goal_id},
            ).all()
        ]
        tasks = [
            (str(r[0]), str(r[1]), str(r[2]), r[3], str(r[4]), int(r[5]), r[6] is not None)
            for r in session.execute(
                text(
                    "SELECT public_id, title, status, due_date, priority, "
                    "planned_minutes, completed_at "
                    "FROM tasks WHERE goal_id = :gid ORDER BY id"
                ),
                {"gid": goal_id},
            ).all()
        ]
        return {
            "publicId": goal_public_id,
            "title": str(goal_row[1]),
            "revision": int(goal_row[2]),
            "priority": str(goal_row[3]),
            "dueDate": goal_row[4],
            "stages": stages,
            "tasks": tasks,
        }


def _seed_existing_goal_with_stage_task(
    client: TestClient,
    *,
    title: str = "已有存量目标不可被修改",
) -> str:
    goal_id = create_goal(client, title=title)["goalId"]
    with session_scope(client.app.state.session_factory) as session:
        gid = int(
            session.execute(
                text("SELECT id FROM goals WHERE public_id = :pid"),
                {"pid": goal_id},
            ).scalar_one()
        )
        stage = Stage(goal_id=gid, title="存量阶段一", order_index=1)
        session.add(stage)
        session.flush()
        session.add(
            Task(
                goal_id=gid,
                stage_id=stage.id,
                title="存量任务保持原样",
                status="TODO",
                due_date=date(2026, 6, 15),
                priority="MEDIUM",
                planned_minutes=45,
                completion_criteria="存量验收标准",
            )
        )
        session.commit()
    return goal_id


def _seed_full_user_dataset(
    client: TestClient,
    email: str,
    *,
    marker: str = "ALPHA_USER",
    wechat_sentinel: str = "",
) -> dict[str, Any]:
    """Populate all 7 backup collections plus audit/channel rows for a user."""

    if not wechat_sentinel:
        wechat_sentinel = "_".join(("SECRET", "WECHAT", "BOT", "TOKEN", "XYZ"))

    goal = create_goal(client, title=f"{marker} 全栈架构迁移目标")
    goal_public_id = goal["goalId"]
    # Create a real PENDING_REVIEW proposal via the API so FK to planning_attempts is valid.
    proposal = create_proposal(client, goal_public_id, mode="INITIAL")

    today = datetime.now(USER_TIMEZONE).date()
    now = datetime.now(UTC)

    with session_scope(client.app.state.session_factory) as session:
        goal_row = session.execute(
            text("SELECT id, user_id FROM goals WHERE public_id = :pid"),
            {"pid": goal_public_id},
        ).one()
        goal_id, user_id = int(goal_row[0]), int(goal_row[1])

        stage1 = Stage(goal_id=goal_id, title=f"{marker} 阶段一：架构设计", order_index=1)
        stage2 = Stage(goal_id=goal_id, title=f"{marker} 阶段二：安全压测", order_index=2)
        session.add_all([stage1, stage2])
        session.flush()

        task_done = Task(
            goal_id=goal_id,
            stage_id=stage1.id,
            title=f"{marker} 完成备份规范定稿",
            status="COMPLETED",
            due_date=today - timedelta(days=1),
            priority="HIGH",
            planned_minutes=60,
            completion_criteria="输出并通过 JSON Schema 与 SHA-256 规范评审",
            completed_at=now - timedelta(hours=2),
        )
        task_overdue = Task(
            goal_id=goal_id,
            stage_id=stage1.id,
            title=f"{marker} 补齐迁移边界用例",
            status="TODO",
            due_date=today - timedelta(days=3),
            priority="MEDIUM",
            planned_minutes=45,
            completion_criteria="覆盖 300 行边界与恶意控制字符",
        )
        task_blocked = Task(
            goal_id=goal_id,
            stage_id=stage2.id,
            title=f"{marker} 联调外部渠道告警",
            status="BLOCKED",
            due_date=today + timedelta(days=4),
            priority="LOW",
            planned_minutes=30,
            completion_criteria="完成脱敏校验与回归验证",
        )
        session.add_all([task_done, task_overdue, task_blocked])
        session.flush()

        log1 = ExecutionLog(
            user_id=user_id,
            goal_id=goal_id,
            task_id=task_done.id,
            actual_minutes=55,
            content=f"{marker} 执行日志：完成备份字段清单与校验算法实现",
            blocked_reason=None,
            recorded_at=now - timedelta(hours=2),
        )
        log2 = ExecutionLog(
            user_id=user_id,
            goal_id=goal_id,
            task_id=task_blocked.id,
            actual_minutes=20,
            content=f"{marker} 执行日志：排查渠道配置阻塞点",
            blocked_reason="等待外部沙箱回调白名单",
            recorded_at=now - timedelta(hours=1),
        )
        session.add_all([log1, log2])
        session.flush()

        memory1 = UserMemoryItem(
            user_id=user_id,
            goal_id=goal_id,
            kind="PREFERENCE",
            content=f"{marker} 偏好每天上午 9 点集中处理高难度编码任务",
            tags=["focus", "morning"],
            confidence=0.92,
            valid_from=now - timedelta(days=5),
        )
        memory2 = UserMemoryItem(
            user_id=user_id,
            goal_id=goal_id,
            kind="LESSON",
            content=f"{marker} 历史经验：单任务超过 90 分钟容易拖延，建议拆分",
            tags=["planning"],
            confidence=0.85,
            valid_from=now - timedelta(days=2),
        )
        session.add_all([memory1, memory2])
        session.flush()

        card_overdue = ReviewCard(
            user_id=user_id,
            goal_id=goal_id,
            task_id=task_done.id,
            front=f"{marker} 卡片问题：SHA-256 规范化序列化需要开启什么参数？",
            back="sort_keys=True, separators=(',', ':'), ensure_ascii=False",
            easiness_factor=2.5,
            interval_days=1,
            repetitions=1,
            due_date=today - timedelta(days=2),
        )
        card_future = ReviewCard(
            user_id=user_id,
            goal_id=goal_id,
            task_id=task_overdue.id,
            front=f"{marker} 卡片问题：CSV 迁移上限是多少？",
            back="2MB 与 300 条数据行",
            easiness_factor=2.6,
            interval_days=6,
            repetitions=2,
            due_date=today + timedelta(days=5),
        )
        session.add_all([card_overdue, card_future])
        session.flush()

        skill = PersonalSkill(
            user_id=user_id,
            slug=f"deep-work-{uuid.uuid4().hex[:8]}",
            title=f"{marker} 番茄钟三段式深度工作法",
            trigger_condition="面对复杂架构拆解或安全审计任务时触发",
            strategy="先列边界条件，再执行 45 分钟无打扰冲刺与复盘",
            markdown_body=f"# {marker} Skill\n\n- 明确输入边界\n- 校验输出不变量\n",
            enabled=True,
            confidence=0.9,
            source_log_count=2,
        )
        session.add(skill)
        session.flush()

        alert = PatrolAlert(
            user_id=user_id,
            goal_id=goal_id,
            rule_code="DEADLINE_RISK",
            severity="warning",
            title=f"{marker} 存在逾期任务需要处理",
            summary="检测到 1 个任务已超过截止日期，建议重新排期。",
            suggested_action={"action": "reschedule"},
            status="OPEN",
        )
        session.add(alert)

        telemetry = PendingTelemetryRecord(
            user_id=user_id,
            goal_id=goal_id,
            task_id=task_done.id,
            source="github",
            external_event_id=f"gh-audit-{uuid.uuid4().hex[:10]}",
            title=f"{marker} 外部提交待确认",
            summary="PushEvent 3 commits",
            observed_minutes=35,
            payload={"repo": "goalroute/core"},
            status="PENDING",
        )
        session.add(telemetry)

        binding = WechatBinding(
            user_id=user_id,
            mode="ILINK",
            status="BOUND",
            bot_token_enc=wechat_sentinel,
            ilink_base_url="https://ilink.example.internal",
            peer_id=f"wx-peer-{marker}",
            display_name=f"{marker} 微信助手",
            recent_messages=[],
            last_active_at=now,
        )
        session.add(binding)
        session.commit()

        return {
            "goalId": goal_public_id,
            "stageIds": {stage1.public_id, stage2.public_id},
            "taskIds": {task_done.public_id, task_overdue.public_id, task_blocked.public_id},
            "logIds": {log1.public_id, log2.public_id},
            "memoryIds": {memory1.public_id, memory2.public_id},
            "cardIds": {card_overdue.public_id, card_future.public_id},
            "skillIds": {skill.public_id},
            "proposalId": proposal["proposalId"],
            "expectedCounts": {
                "goals": 1,
                "stages": 2,
                "tasks": 3,
                "executionLogs": 2,
                "memories": 2,
                "reviewCards": 2,
                "personalSkills": 1,
            },
        }


# =============================================================================
# ROUND 1 — FUNCTIONAL VERIFICATION
# =============================================================================


def test_r1_csv_import_ticktick_preview_and_commit(
    b14_client: tuple[TestClient, list[str]],
) -> None:
    """TickTick CSV (UTF-8 BOM + preamble + status 0/1/2 + priority 0/1/3/5) preview & import."""

    client, emails = b14_client
    email = register(client, emails, prefix="b14-ticktick")
    existing_goal_id = _seed_existing_goal_with_stage_task(client)
    existing_snapshot_before = _goal_snapshot(client.app, existing_goal_id)
    counts_before = _user_row_counts(client.app, email)

    ticktick_csv = (
        "\ufeff"
        '"Date: 2026-04-30+0000"\r\n'
        '"Version: 7.1"\r\n'
        '"Status: 0 Normal, 1 In Progress, 2 Completed"\r\n'
        "Folder Name,List Name,Title,Kind,Tags,Content,Is Check list,Start Date,Due Date,"
        "Reminder,Repeat,Priority,Status,Created Time,Completed Time,Order,Timezone,"
        "Is All Day,Is Floating,Column Name,Column Order,View Mode,taskId,parentId\r\n"
        "研发,学习,撰写开题报告,TEXT,论文,完成前三章文献综述与实验设计,N,2026-05-01T09:00:00+0000,"
        "2026-05-05T18:00:00+0000,,,5,0,2026-04-28T08:00:00+0000,,1,Asia/Shanghai,false,false,,,,,1,\r\n"
        "研发,学习,整理数据集标注,TEXT,,校验 500 条样本一致性,N,,2026-05-08T12:00:00+0000,"
        ",,3,1,2026-04-28T09:00:00+0000,,2,Asia/Shanghai,false,false,,,,,2,\r\n"
        "研发,工作,上线性能基线监控,TEXT,,确认 Grafana 面板正常采集,N,,2026-05-02T10:00:00+0000,"
        ",,1,2,2026-04-20T08:00:00+0000,2026-04-29T10:00:00+0000,3,Asia/Shanghai,false,false,,,,,3,\r\n"
        "研发,工作,归档周会纪要,TEXT,,同步行动项到项目文档,N,,, "
        ",,0,0,2026-04-29T08:00:00+0000,,4,Asia/Shanghai,true,false,,,,,4,\r\n"
    )

    # 1. dryRun=true preview — ZERO DB writes!
    preview_resp = client.post(
        "/api/v1/portability/import-csv",
        json={
            "sourceApp": "auto",
            "csvText": ticktick_csv,
            "goalTitle": "滴答清单核心迁入计划",
            "dryRun": True,
        },
        headers=headers(client),
    )
    assert preview_resp.status_code == 200, preview_resp.text
    preview = preview_resp.json()
    _assert_strict_camel_case(preview)

    assert preview["dryRun"] is True
    assert preview["imported"] is False
    assert preview["detectedSource"] == "ticktick"
    assert preview["goalTitle"] == "滴答清单核心迁入计划"
    assert preview["goalId"] is None
    assert preview["validCount"] == 4
    assert preview["skippedCount"] == 0
    assert preview["stageCount"] == 2
    assert preview["taskCount"] == 4
    assert preview["stageNames"] == ["学习", "工作"]
    assert isinstance(preview["columnMapping"], dict)
    assert preview["columnMapping"].get("title")
    assert len(preview["previewTasks"]) == 4

    by_title = {item["title"]: item for item in preview["previewTasks"]}
    assert by_title["撰写开题报告"]["stageTitle"] == "学习"
    assert by_title["撰写开题报告"]["dueDate"] == "2026-05-05"
    assert by_title["撰写开题报告"]["priority"] == "HIGH"
    assert by_title["撰写开题报告"]["status"] == "TODO"
    assert by_title["整理数据集标注"]["priority"] == "MEDIUM"
    assert by_title["整理数据集标注"]["status"] == "IN_PROGRESS"
    assert by_title["上线性能基线监控"]["priority"] == "LOW"
    assert by_title["上线性能基线监控"]["status"] == "COMPLETED"
    assert by_title["归档周会纪要"]["priority"] == "LOW"
    assert by_title["归档周会纪要"]["status"] == "TODO"

    # Strict zero-DB-write assertion on dryRun=true.
    assert _user_row_counts(client.app, email) == counts_before
    assert _goal_snapshot(client.app, existing_goal_id) == existing_snapshot_before

    # 2. dryRun=false commit — single transaction creates new Goal + Stages + Tasks.
    commit_resp = client.post(
        "/api/v1/portability/import-csv",
        json={
            "sourceApp": "auto",
            "csvText": ticktick_csv,
            "goalTitle": "滴答清单核心迁入计划",
            "dryRun": False,
        },
        headers=headers(client),
    )
    assert commit_resp.status_code == 200, commit_resp.text
    committed = commit_resp.json()
    _assert_strict_camel_case(committed)

    assert committed["dryRun"] is False
    assert committed["imported"] is True
    assert committed["detectedSource"] == "ticktick"
    assert committed["goalId"] and isinstance(committed["goalId"], str)
    assert committed["goalId"] != existing_goal_id
    assert committed["stageCount"] == 2
    assert committed["taskCount"] == 4
    assert committed["validCount"] == 4
    assert committed["skippedCount"] == 0

    counts_after = _user_row_counts(client.app, email)
    assert counts_after["goals"] == counts_before["goals"] + 1
    assert counts_after["stages"] == counts_before["stages"] + 2
    assert counts_after["tasks"] == counts_before["tasks"] + 4

    # Verify new Goal detail & DB CHECK invariants (completed_at set iff COMPLETED).
    new_snap = _goal_snapshot(client.app, committed["goalId"])
    assert new_snap["title"] == "滴答清单核心迁入计划"
    assert new_snap["revision"] == 1
    assert [s[1] for s in new_snap["stages"]] == ["学习", "工作"]
    assert [s[2] for s in new_snap["stages"]] == [1, 2]
    assert len(new_snap["tasks"]) == 4
    for _, _, status, _, priority, planned_minutes, has_completed_at in new_snap["tasks"]:
        assert status in VALID_TASK_STATUSES
        assert priority in VALID_PRIORITIES
        assert planned_minutes >= 0
        assert has_completed_at is (status == "COMPLETED")

    goal_detail = detail(client, committed["goalId"])
    assert len(goal_detail["stages"]) == 2
    assert len(goal_detail["tasks"]) == 4

    # Pre-existing Goal + Stages + Tasks remain 100% untouched.
    assert _goal_snapshot(client.app, existing_goal_id) == existing_snapshot_before


def test_r1_csv_import_notion_preview_and_commit(
    b14_client: tuple[TestClient, list[str]],
) -> None:
    """Notion CSV with date ranges, English/Chinese dates, durations & categories."""

    client, emails = b14_client
    email = register(client, emails, prefix="b14-notion")
    counts_before = _user_row_counts(client.app, email)

    notion_csv = (
        "Name,Category,Status,Priority,Due Date,Duration,Notes\n"
        '"Design API Contract",Architecture,In progress,High,"2026-05-01 → 2026-05-03",1.5h,"Lock camelCase schema"\n'
        '"Write Security Tests",QA,Not started,Medium,"May 1, 2026",45m,"Cover auth and CSRF"\n'
        '"Release Retrospective",Operations,Done,Low,"2026年5月10日",1小时30分,"Publish release notes"\n'
        '"Investigate Flaky CI",QA,Blocked,P0,"2026/05/12",01:00,"Waiting on runner logs"\n'
    )

    preview_resp = client.post(
        "/api/v1/portability/import-csv",
        json={"sourceApp": "notion", "csvText": notion_csv, "dryRun": True},
        headers=headers(client),
    )
    assert preview_resp.status_code == 200, preview_resp.text
    preview = preview_resp.json()
    _assert_strict_camel_case(preview)

    assert preview["dryRun"] is True
    assert preview["imported"] is False
    assert preview["detectedSource"] == "notion"
    assert preview["validCount"] == 4
    assert preview["skippedCount"] == 0
    assert preview["stageCount"] == 3
    assert preview["stageNames"] == ["Architecture", "QA", "Operations"]
    assert _user_row_counts(client.app, email) == counts_before

    tasks_by_title = {item["title"]: item for item in preview["previewTasks"]}
    assert tasks_by_title["Design API Contract"]["dueDate"] in {"2026-05-01", "2026-05-03"}
    assert tasks_by_title["Design API Contract"]["plannedMinutes"] == 90
    assert tasks_by_title["Design API Contract"]["status"] == "IN_PROGRESS"
    assert tasks_by_title["Design API Contract"]["priority"] == "HIGH"

    assert tasks_by_title["Write Security Tests"]["dueDate"] == "2026-05-01"
    assert tasks_by_title["Write Security Tests"]["plannedMinutes"] == 45
    assert tasks_by_title["Write Security Tests"]["status"] == "TODO"
    assert tasks_by_title["Write Security Tests"]["priority"] == "MEDIUM"

    assert tasks_by_title["Release Retrospective"]["dueDate"] == "2026-05-10"
    assert tasks_by_title["Release Retrospective"]["plannedMinutes"] == 90
    assert tasks_by_title["Release Retrospective"]["status"] == "COMPLETED"
    assert tasks_by_title["Release Retrospective"]["priority"] == "LOW"

    assert tasks_by_title["Investigate Flaky CI"]["dueDate"] == "2026-05-12"
    assert tasks_by_title["Investigate Flaky CI"]["plannedMinutes"] == 60
    assert tasks_by_title["Investigate Flaky CI"]["status"] == "BLOCKED"
    assert tasks_by_title["Investigate Flaky CI"]["priority"] == "HIGH"

    commit_resp = client.post(
        "/api/v1/portability/import-csv",
        json={
            "sourceApp": "notion",
            "csvText": notion_csv,
            "goalTitle": "Notion 迁移冲刺",
            "dryRun": False,
        },
        headers=headers(client),
    )
    assert commit_resp.status_code == 200, commit_resp.text
    committed = commit_resp.json()
    _assert_strict_camel_case(committed)
    assert committed["imported"] is True
    assert committed["goalId"]
    assert committed["stageCount"] == 3
    assert committed["taskCount"] == 4

    snap = _goal_snapshot(client.app, committed["goalId"])
    assert len(snap["stages"]) == 3
    assert len(snap["tasks"]) == 4


def test_r1_csv_import_todoist_preview_and_commit(
    b14_client: tuple[TestClient, list[str]],
) -> None:
    """Todoist CSV: TYPE=section creates stages, TYPE=task imports, TYPE=note skips with warning."""

    client, emails = b14_client
    email = register(client, emails, prefix="b14-todoist")
    counts_before = _user_row_counts(client.app, email)

    todoist_csv = (
        "TYPE,CONTENT,DESCRIPTION,PRIORITY,INDENT,AUTHOR,RESPONSIBLE,DATE,DATE_LANG,TIMEZONE,DURATION,DURATION_UNIT\n"
        "section,阶段一：需求与设计,,,,,,,,,,\n"
        "task,梳理核心数据流,产出状态机图,4,1,Alice,,2026-05-06,zh,Asia/Shanghai,45,minute\n"
        "note,这是附加评论，不应成为正式任务,,1,1,Alice,,,,,,\n"
        "task,搭建接口原型,验证鉴权与错误信封,3,1,Alice,,2026-05-07,zh,Asia/Shanghai,2,hour\n"
        "section,阶段二：集成验收,,,,,,,,,,\n"
        "task,执行端到端回归测试,覆盖所有边界用例,2,1,Alice,,2026-05-09,zh,Asia/Shanghai,30,minute\n"
    )

    preview_resp = client.post(
        "/api/v1/portability/import-csv",
        json={"sourceApp": "auto", "csvText": todoist_csv, "dryRun": True},
        headers=headers(client),
    )
    assert preview_resp.status_code == 200, preview_resp.text
    preview = preview_resp.json()
    _assert_strict_camel_case(preview)

    assert preview["dryRun"] is True
    assert preview["imported"] is False
    assert preview["detectedSource"] == "todoist"
    assert preview["validCount"] == 3
    assert preview["skippedCount"] >= 1
    assert preview["stageCount"] == 2
    assert preview["taskCount"] == 3
    assert preview["stageNames"] == ["阶段一：需求与设计", "阶段二：集成验收"]
    assert len(preview["warnings"]) >= 1
    assert _user_row_counts(client.app, email) == counts_before

    tasks_by_title = {item["title"]: item for item in preview["previewTasks"]}
    assert "这是附加评论，不应成为正式任务" not in tasks_by_title
    assert tasks_by_title["梳理核心数据流"]["stageTitle"] == "阶段一：需求与设计"
    assert tasks_by_title["梳理核心数据流"]["plannedMinutes"] == 45
    assert tasks_by_title["梳理核心数据流"]["dueDate"] == "2026-05-06"
    assert tasks_by_title["搭建接口原型"]["stageTitle"] == "阶段一：需求与设计"
    assert tasks_by_title["搭建接口原型"]["plannedMinutes"] == 120
    assert tasks_by_title["执行端到端回归测试"]["stageTitle"] == "阶段二：集成验收"
    assert tasks_by_title["执行端到端回归测试"]["plannedMinutes"] == 30

    commit_resp = client.post(
        "/api/v1/portability/import-csv",
        json={
            "sourceApp": "auto",
            "csvText": todoist_csv,
            "goalTitle": "Todoist 迁移计划",
            "dryRun": False,
        },
        headers=headers(client),
    )
    assert commit_resp.status_code == 200, commit_resp.text
    committed = commit_resp.json()
    _assert_strict_camel_case(committed)
    assert committed["imported"] is True
    assert committed["goalId"]
    assert committed["stageCount"] == 2
    assert committed["taskCount"] == 3

    snap = _goal_snapshot(client.app, committed["goalId"])
    assert [s[1] for s in snap["stages"]] == ["阶段一：需求与设计", "阶段二：集成验收"]
    assert len(snap["tasks"]) == 3


def test_r1_csv_import_generic_chinese_preview_and_commit(
    b14_client: tuple[TestClient, list[str]],
) -> None:
    """Generic Chinese CSV headers map accurately and fall back to default stage when blank."""

    client, emails = b14_client
    email = register(client, emails, prefix="b14-generic")
    counts_before = _user_row_counts(client.app, email)

    generic_csv = (
        "任务名称,分组,截止日期,优先级,状态,时长,备注\n"
        "复习操作系统内存管理,基础课程,2026-05-15,高,进行中,60分钟,整理页表与缺页中断笔记\n"
        "刷完 10 道动态规划题,算法训练,2026-05-18,中,待办,90,重点复盘状态转移方程\n"
        "整理错题本,,2026-05-20,低,已完成,30分钟,归档到复习卡片\n"
    )

    preview_resp = client.post(
        "/api/v1/portability/import-csv",
        json={"sourceApp": "auto", "csvText": generic_csv, "dryRun": True},
        headers=headers(client),
    )
    assert preview_resp.status_code == 200, preview_resp.text
    preview = preview_resp.json()
    _assert_strict_camel_case(preview)

    assert preview["dryRun"] is True
    assert preview["imported"] is False
    assert preview["validCount"] == 3
    assert preview["skippedCount"] == 0
    assert preview["stageCount"] == 3
    assert _user_row_counts(client.app, email) == counts_before

    tasks_by_title = {item["title"]: item for item in preview["previewTasks"]}
    assert tasks_by_title["复习操作系统内存管理"]["status"] == "IN_PROGRESS"
    assert tasks_by_title["复习操作系统内存管理"]["priority"] == "HIGH"
    assert tasks_by_title["复习操作系统内存管理"]["plannedMinutes"] == 60
    assert tasks_by_title["刷完 10 道动态规划题"]["status"] == "TODO"
    assert tasks_by_title["刷完 10 道动态规划题"]["priority"] == "MEDIUM"
    assert tasks_by_title["刷完 10 道动态规划题"]["plannedMinutes"] == 90
    assert tasks_by_title["整理错题本"]["status"] == "COMPLETED"
    assert tasks_by_title["整理错题本"]["priority"] == "LOW"
    assert tasks_by_title["整理错题本"]["stageTitle"]  # defaulted to non-empty stage name

    commit_resp = client.post(
        "/api/v1/portability/import-csv",
        json={
            "sourceApp": "generic",
            "csvText": generic_csv,
            "goalTitle": "通用中文表格迁入计划",
            "dryRun": False,
        },
        headers=headers(client),
    )
    assert commit_resp.status_code == 200, commit_resp.text
    committed = commit_resp.json()
    _assert_strict_camel_case(committed)
    assert committed["imported"] is True
    assert committed["goalId"]
    assert committed["taskCount"] == 3

    snap = _goal_snapshot(client.app, committed["goalId"])
    assert snap["title"] == "通用中文表格迁入计划"
    assert len(snap["tasks"]) == 3


def test_r1_backup_export_all_seven_collections_and_checksum(
    b14_client: tuple[TestClient, list[str]],
) -> None:
    """GET /portability/backup.json exports all 7 collections with valid canonical SHA-256."""

    client, emails = b14_client
    email = register(client, emails, prefix="b14-backup")
    seeded = _seed_full_user_dataset(client, email, marker="BACKUP_USER_A")

    resp = client.get("/api/v1/portability/backup.json", headers=headers(client))
    assert resp.status_code == 200, resp.text
    assert resp.headers.get("content-type", "").startswith("application/json")
    disposition = resp.headers.get("content-disposition", "")
    assert "attachment" in disposition.lower()
    assert "goalroute-backup-v4.json" in disposition

    payload = resp.json()
    _assert_strict_camel_case(payload)

    assert payload["schemaVersion"] == BACKUP_SCHEMA_VERSION
    _parse_iso_timestamp(payload["exportedAt"])
    assert isinstance(payload["checksumSha256"], str)
    assert SHA256_HEX_RE.fullmatch(payload["checksumSha256"])
    assert payload["checksumSha256"] == _recompute_canonical_checksum(payload)

    assert set(payload["counts"].keys()) == EXPECTED_BACKUP_SECTIONS
    assert set(payload["data"].keys()) == EXPECTED_BACKUP_SECTIONS
    assert payload["counts"] == seeded["expectedCounts"]
    for section, expected_len in seeded["expectedCounts"].items():
        assert len(payload["data"][section]) == expected_len

    # Verify actual seeded content and opaque public_id referential links.
    goal_ids = {item["goalId"] for item in payload["data"]["goals"]}
    stage_ids = {item["stageId"] for item in payload["data"]["stages"]}
    task_ids = {item["taskId"] for item in payload["data"]["tasks"]}
    assert goal_ids == {seeded["goalId"]}
    assert stage_ids == seeded["stageIds"]
    assert task_ids == seeded["taskIds"]

    for stage in payload["data"]["stages"]:
        assert stage["goalId"] in goal_ids
    for task in payload["data"]["tasks"]:
        assert task["goalId"] in goal_ids
        assert task["stageId"] in stage_ids
    for log in payload["data"]["executionLogs"]:
        assert log["goalId"] in goal_ids
        assert log["taskId"] in task_ids
    assert any("BACKUP_USER_A" in m["content"] for m in payload["data"]["memories"])
    assert any("BACKUP_USER_A" in c["front"] for c in payload["data"]["reviewCards"])
    assert any("BACKUP_USER_A" in s["title"] for s in payload["data"]["personalSkills"])


def test_r1_verify_backup_happy_path_tamper_detection_and_readonly(
    b14_client: tuple[TestClient, list[str]],
) -> None:
    """POST /portability/verify-backup validates checksums, catches all tampering, never mutates DB."""

    client, emails = b14_client
    email = register(client, emails, prefix="b14-verify")
    _seed_full_user_dataset(client, email, marker="VERIFY_USER")

    backup_resp = client.get("/api/v1/portability/backup.json", headers=headers(client))
    assert backup_resp.status_code == 200, backup_resp.text
    original_backup = backup_resp.json()
    counts_before = _user_row_counts(client.app, email)

    # 1. Valid untouched backup -> valid=True, checksumMatch=True, issues=[].
    ok_resp = client.post(
        "/api/v1/portability/verify-backup",
        json=original_backup,
        headers=headers(client),
    )
    assert ok_resp.status_code == 200, ok_resp.text
    ok_body = ok_resp.json()
    _assert_strict_camel_case(ok_body)
    assert ok_body["valid"] is True
    assert ok_body["checksumMatch"] is True
    assert ok_body["schemaVersion"] == BACKUP_SCHEMA_VERSION
    assert ok_body["counts"] == original_backup["counts"]
    assert ok_body["issues"] == []

    # 2. Tampered task title -> valid=False, checksumMatch=False.
    tampered_title = copy.deepcopy(original_backup)
    tampered_title["data"]["tasks"][0]["title"] = "被恶意篡改的任务标题"
    resp_title = client.post(
        "/api/v1/portability/verify-backup",
        json=tampered_title,
        headers=headers(client),
    )
    assert resp_title.status_code == 200, resp_title.text
    body_title = resp_title.json()
    _assert_strict_camel_case(body_title)
    assert body_title["valid"] is False
    assert body_title["checksumMatch"] is False
    assert len(body_title["issues"]) >= 1

    # 3. Tampered counts -> valid=False.
    tampered_counts = copy.deepcopy(original_backup)
    tampered_counts["counts"]["tasks"] = int(tampered_counts["counts"]["tasks"]) + 1
    resp_counts = client.post(
        "/api/v1/portability/verify-backup",
        json=tampered_counts,
        headers=headers(client),
    )
    assert resp_counts.status_code == 200, resp_counts.text
    body_counts = resp_counts.json()
    _assert_strict_camel_case(body_counts)
    assert body_counts["valid"] is False
    assert len(body_counts["issues"]) >= 1

    # 4. Tampered checksum -> valid=False, checksumMatch=False.
    tampered_checksum = copy.deepcopy(original_backup)
    orig_hex = tampered_checksum["checksumSha256"]
    flipped_first = "0" if orig_hex[0] != "0" else "1"
    tampered_checksum["checksumSha256"] = flipped_first + orig_hex[1:]
    resp_csum = client.post(
        "/api/v1/portability/verify-backup",
        json=tampered_checksum,
        headers=headers(client),
    )
    assert resp_csum.status_code == 200, resp_csum.text
    body_csum = resp_csum.json()
    _assert_strict_camel_case(body_csum)
    assert body_csum["valid"] is False
    assert body_csum["checksumMatch"] is False
    assert len(body_csum["issues"]) >= 1

    # 5. Wrong schemaVersion -> valid=False.
    wrong_schema = copy.deepcopy(original_backup)
    wrong_schema["schemaVersion"] = "goalroute.backup.v3"
    resp_schema = client.post(
        "/api/v1/portability/verify-backup",
        json=wrong_schema,
        headers=headers(client),
    )
    assert resp_schema.status_code == 200, resp_schema.text
    body_schema = resp_schema.json()
    _assert_strict_camel_case(body_schema)
    assert body_schema["valid"] is False
    assert len(body_schema["issues"]) >= 1

    # 6. Referential integrity failure even with recomputed valid SHA-256!
    dangling_ref = copy.deepcopy(original_backup)
    dangling_ref["data"]["tasks"][0]["stageId"] = "nonexistent-stage-id"
    dangling_ref["checksumSha256"] = _recompute_canonical_checksum(dangling_ref)
    resp_ref = client.post(
        "/api/v1/portability/verify-backup",
        json=dangling_ref,
        headers=headers(client),
    )
    assert resp_ref.status_code == 200, resp_ref.text
    body_ref = resp_ref.json()
    _assert_strict_camel_case(body_ref)
    assert body_ref["checksumMatch"] is True
    assert body_ref["valid"] is False
    assert len(body_ref["issues"]) >= 1

    # 7. Forbidden secret key injected even with recomputed valid SHA-256!
    injected_secret = copy.deepcopy(original_backup)
    injected_secret["data"]["goals"][0]["passwordHash"] = "leaked-hash"
    injected_secret["checksumSha256"] = _recompute_canonical_checksum(injected_secret)
    resp_sec = client.post(
        "/api/v1/portability/verify-backup",
        json=injected_secret,
        headers=headers(client),
    )
    assert resp_sec.status_code == 200, resp_sec.text
    body_sec = resp_sec.json()
    _assert_strict_camel_case(body_sec)
    assert body_sec["valid"] is False
    assert len(body_sec["issues"]) >= 1

    # 8. Malformed shapes & non-object / invalid JSON never return 500.
    for bad_payload in (
        {},
        [],
        {"schemaVersion": 999, "data": "not-a-dict", "counts": []},
        {"schemaVersion": BACKUP_SCHEMA_VERSION, "checksumSha256": None, "data": {}},
    ):
        bad_resp = client.post(
            "/api/v1/portability/verify-backup",
            json=bad_payload,
            headers=headers(client),
        )
        assert bad_resp.status_code in {200, 422}, (
            f"Unexpected status {bad_resp.status_code} for {bad_payload}: {bad_resp.text}"
        )
        if bad_resp.status_code == 200:
            body_bad = bad_resp.json()
            _assert_strict_camel_case(body_bad)
            assert body_bad["valid"] is False
            assert len(body_bad["issues"]) >= 1

    broken_json_resp = client.post(
        "/api/v1/portability/verify-backup",
        content=b"{not-valid-json",
        headers={**headers(client), "Content-Type": "application/json"},
    )
    assert broken_json_resp.status_code == 400, broken_json_resp.text
    assert error_code(broken_json_resp) == "MALFORMED_REQUEST"

    # 9. Boolean in counts (Python bool is subclass of int!) must be rejected.
    bool_count = copy.deepcopy(original_backup)
    bool_count["counts"]["goals"] = True
    bool_count["checksumSha256"] = _recompute_canonical_checksum(bool_count)
    resp_bool = client.post(
        "/api/v1/portability/verify-backup",
        json=bool_count,
        headers=headers(client),
    )
    assert resp_bool.status_code == 200, resp_bool.text
    body_bool = resp_bool.json()
    _assert_strict_camel_case(body_bool)
    assert body_bool["valid"] is False
    assert len(body_bool["issues"]) >= 1

    # 10. Deeply nested JSON bombs (2000-level & 12000-level) and 5000-digit int bomb -> NEVER 500!
    deep_bomb_2k = (b'{"a":' * 2000) + b"1" + (b"}" * 2000)
    bomb_2k_resp = client.post(
        "/api/v1/portability/verify-backup",
        content=deep_bomb_2k,
        headers={**headers(client), "Content-Type": "application/json"},
    )
    assert bomb_2k_resp.status_code in {200, 400}, bomb_2k_resp.text
    if bomb_2k_resp.status_code == 200:
        assert bomb_2k_resp.json()["valid"] is False

    deep_bomb_12k = (b'{"a":' * 12000) + b"1" + (b"}" * 12000)
    bomb_12k_resp = client.post(
        "/api/v1/portability/verify-backup",
        content=deep_bomb_12k,
        headers={**headers(client), "Content-Type": "application/json"},
    )
    assert bomb_12k_resp.status_code == 400, bomb_12k_resp.text
    assert error_code(bomb_12k_resp) == "MALFORMED_REQUEST"

    huge_int_bomb = b'{"x": ' + (b"9" * 5000) + b"}"
    huge_int_resp = client.post(
        "/api/v1/portability/verify-backup",
        content=huge_int_bomb,
        headers={**headers(client), "Content-Type": "application/json"},
    )
    assert huge_int_resp.status_code == 400, huge_int_resp.text
    assert error_code(huge_int_resp) == "MALFORMED_REQUEST"

    # 11. Non-standard JSON constants (NaN/Infinity) -> 400 MALFORMED_REQUEST.
    for bad_const_body in (b'{"x": NaN}', b'{"x": Infinity}', b'{"x": -Infinity}'):
        const_resp = client.post(
            "/api/v1/portability/verify-backup",
            content=bad_const_body,
            headers={**headers(client), "Content-Type": "application/json"},
        )
        assert const_resp.status_code == 400, const_resp.text
        assert error_code(const_resp) == "MALFORMED_REQUEST"

    # 12. Unexpected unsigned top-level key must fail validation even when checksum matches!
    extra_top = copy.deepcopy(original_backup)
    extra_top["unsignedExtra"] = "injected-outside-checksum"
    resp_extra_top = client.post(
        "/api/v1/portability/verify-backup",
        json=extra_top,
        headers=headers(client),
    )
    assert resp_extra_top.status_code == 200, resp_extra_top.text
    body_extra_top = resp_extra_top.json()
    _assert_strict_camel_case(body_extra_top)
    assert body_extra_top["checksumMatch"] is True
    assert body_extra_top["valid"] is False
    assert len(body_extra_top["issues"]) >= 1

    # Verify-backup must be strictly read-only.
    assert _user_row_counts(client.app, email) == counts_before


def test_r1_system_audit_six_checks_and_live_metrics(
    b14_client: tuple[TestClient, list[str]],
) -> None:
    """GET /portability/system-audit returns 6 live checks with valid score, statuses & metrics."""

    client, emails = b14_client
    email = register(client, emails, prefix="b14-audit")

    # 1. Empty user baseline audit.
    empty_resp = client.get("/api/v1/portability/system-audit", headers=headers(client))
    assert empty_resp.status_code == 200, empty_resp.text
    empty_audit = empty_resp.json()
    _assert_strict_camel_case(empty_audit)

    _parse_iso_timestamp(empty_audit["checkedAt"])
    assert isinstance(empty_audit["healthScore"], int)
    assert 0 <= empty_audit["healthScore"] <= 100
    assert isinstance(empty_audit["summary"], str) and empty_audit["summary"].strip()
    assert len(empty_audit["checks"]) == 6
    assert {c["id"] for c in empty_audit["checks"]} == EXPECTED_AUDIT_CHECK_IDS
    for check in empty_audit["checks"]:
        assert check["status"] in VALID_AUDIT_STATUSES
        assert isinstance(check["label"], str) and check["label"].strip()
        assert isinstance(check["metric"], str) and check["metric"].strip()
        assert isinstance(check["detail"], str) and check["detail"].strip()

    empty_by_id = {c["id"]: c for c in empty_audit["checks"]}
    assert "ms" in empty_by_id["dbLatency"]["metric"].lower()

    # 2. Seed rich DB state (pending proposal, open alert, overdue card, completed/blocked tasks).
    _seed_full_user_dataset(client, email, marker="AUDIT_USER")
    counts_before = _user_row_counts(client.app, email)

    rich_resp = client.get("/api/v1/portability/system-audit", headers=headers(client))
    assert rich_resp.status_code == 200, rich_resp.text
    rich_audit = rich_resp.json()
    _assert_strict_camel_case(rich_audit)

    _parse_iso_timestamp(rich_audit["checkedAt"])
    assert isinstance(rich_audit["healthScore"], int)
    assert 0 <= rich_audit["healthScore"] <= 100
    assert len(rich_audit["checks"]) == 6
    assert {c["id"] for c in rich_audit["checks"]} == EXPECTED_AUDIT_CHECK_IDS
    for check in rich_audit["checks"]:
        assert check["status"] in VALID_AUDIT_STATUSES
        assert check["label"].strip()
        assert check["metric"].strip()
        assert check["detail"].strip()

    rich_by_id = {c["id"]: c for c in rich_audit["checks"]}
    assert "ms" in rich_by_id["dbLatency"]["metric"].lower()

    # Verify live metrics reflect real DB changes compared to empty baseline.
    changed_checks = [
        cid
        for cid in (
            "goalsTasksIntegrity",
            "executionLogConsistency",
            "proposalBacklog",
            "cognitiveMemoryHealth",
        )
        if rich_by_id[cid]["metric"] != empty_by_id[cid]["metric"]
        or rich_by_id[cid]["detail"] != empty_by_id[cid]["detail"]
    ]
    assert len(changed_checks) == 4, (
        f"Expected all 4 user-data audit checks to reflect seeded DB rows; "
        f"changed={changed_checks}, empty={empty_by_id}, rich={rich_by_id}"
    )

    # Audit endpoint must be strictly read-only.
    assert _user_row_counts(client.app, email) == counts_before


# =============================================================================
# ROUND 2 — ADVERSARIAL SECURITY & BOUNDARIES
# =============================================================================


def test_r2_auth_and_csrf_enforcement_all_four_endpoints(
    b14_client: tuple[TestClient, list[str]],
) -> None:
    """All 4 endpoints reject anonymous requests with 401; both POST endpoints enforce CSRF 403."""

    client, emails = b14_client

    # 1. Anonymous requests -> 401 AUTH_REQUIRED.
    r_import = client.post(
        "/api/v1/portability/import-csv",
        json={"csvText": "Title\nTask 1\n", "dryRun": True},
    )
    assert r_import.status_code == 401, r_import.text
    assert error_code(r_import) == "AUTH_REQUIRED"

    r_backup = client.get("/api/v1/portability/backup.json")
    assert r_backup.status_code == 401, r_backup.text
    assert error_code(r_backup) == "AUTH_REQUIRED"

    r_verify = client.post("/api/v1/portability/verify-backup", json={})
    assert r_verify.status_code == 401, r_verify.text
    assert error_code(r_verify) == "AUTH_REQUIRED"

    r_audit = client.get("/api/v1/portability/system-audit")
    assert r_audit.status_code == 401, r_audit.text
    assert error_code(r_audit) == "AUTH_REQUIRED"

    # 2. Authenticated user missing/invalid CSRF on both POST endpoints -> 403 CSRF_TOKEN_INVALID.
    register(client, emails, prefix="b14-auth")

    for url, payload in (
        ("/api/v1/portability/import-csv", {"csvText": "Title\nTask 1\n", "dryRun": True}),
        ("/api/v1/portability/verify-backup", {}),
    ):
        missing_csrf = client.post(url, json=payload)
        assert missing_csrf.status_code == 403, f"{url} missing CSRF: {missing_csrf.text}"
        assert error_code(missing_csrf) == "CSRF_TOKEN_INVALID"

        wrong_csrf = client.post(
            url,
            json=payload,
            headers={CSRF_HEADER: "forged-invalid-csrf-token"},
        )
        assert wrong_csrf.status_code == 403, f"{url} wrong CSRF: {wrong_csrf.text}"
        assert error_code(wrong_csrf) == "CSRF_TOKEN_INVALID"


def test_r2_csv_dos_guards_size_row_limits_and_extra_fields(
    b14_client: tuple[TestClient, list[str]],
) -> None:
    """DoS guards reject >2MB (413) and 301 rows (422), accept exact 300 rows, and forbid extra fields."""

    client, emails = b14_client
    email = register(client, emails, prefix="b14-dos")
    counts_before = _user_row_counts(client.app, email)

    # 1. > 2MB CSV payload (2MB + 100 bytes) -> 413 CSV_PAYLOAD_TOO_LARGE.
    header_line = "Title,List Name\n"
    oversized_csv = header_line + ("a" * (MAX_CSV_BYTES - len(header_line) + 100))
    assert len(oversized_csv.encode("utf-8")) > MAX_CSV_BYTES
    resp_big = client.post(
        "/api/v1/portability/import-csv",
        json={"csvText": oversized_csv, "dryRun": True},
        headers=headers(client),
    )
    assert resp_big.status_code == 413, resp_big.text
    assert error_code(resp_big) == "CSV_PAYLOAD_TOO_LARGE"

    # 2. 301 data rows -> 422 CSV_ROW_LIMIT_EXCEEDED.
    rows_301 = ["Title,List Name,Priority,Duration"] + [
        f"Task #{i},Stage {i % 3},MEDIUM,25" for i in range(1, MAX_CSV_ROWS + 2)
    ]
    resp_301 = client.post(
        "/api/v1/portability/import-csv",
        json={"csvText": "\n".join(rows_301), "dryRun": True},
        headers=headers(client),
    )
    assert resp_301.status_code == 422, resp_301.text
    assert error_code(resp_301) == "CSV_ROW_LIMIT_EXCEEDED"

    # 3. Exact boundary 300 data rows (+ blank lines that must not be miscounted) -> 200 accepted!
    rows_300 = ["Title,List Name,Priority,Duration", ""] + [
        f"Boundary Task #{i},Stage {i % 5},LOW,20" for i in range(1, MAX_CSV_ROWS + 1)
    ] + ["", "   "]
    resp_300_dry = client.post(
        "/api/v1/portability/import-csv",
        json={"csvText": "\n".join(rows_300), "dryRun": True},
        headers=headers(client),
    )
    assert resp_300_dry.status_code == 200, resp_300_dry.text
    body_300_dry = resp_300_dry.json()
    _assert_strict_camel_case(body_300_dry)
    assert body_300_dry["validCount"] == MAX_CSV_ROWS
    assert body_300_dry["taskCount"] == MAX_CSV_ROWS
    assert body_300_dry["imported"] is False
    assert _user_row_counts(client.app, email) == counts_before

    # Also verify exact 300 rows commit cleanly in a single DB transaction.
    resp_300_commit = client.post(
        "/api/v1/portability/import-csv",
        json={
            "csvText": "\n".join(rows_300),
            "goalTitle": "300行满载边界验证目标",
            "dryRun": False,
        },
        headers=headers(client),
    )
    assert resp_300_commit.status_code == 200, resp_300_commit.text
    body_300_commit = resp_300_commit.json()
    _assert_strict_camel_case(body_300_commit)
    assert body_300_commit["imported"] is True
    assert body_300_commit["taskCount"] == MAX_CSV_ROWS
    assert body_300_commit["stageCount"] == 5

    # 4. Extra forbidden fields & invalid sourceApp -> 422.
    extra_resp = client.post(
        "/api/v1/portability/import-csv",
        json={
            "csvText": "Title\nTask 1\n",
            "dryRun": True,
            "unexpectedField": "forbidden",
        },
        headers=headers(client),
    )
    assert extra_resp.status_code == 422, extra_resp.text

    snake_resp = client.post(
        "/api/v1/portability/import-csv",
        json={"csv_text": "Title\nTask 1\n", "dry_run": True},
        headers=headers(client),
    )
    assert snake_resp.status_code == 422, snake_resp.text

    bad_source_resp = client.post(
        "/api/v1/portability/import-csv",
        json={"sourceApp": "unknown_tool", "csvText": "Title\nTask 1\n", "dryRun": True},
        headers=headers(client),
    )
    assert bad_source_resp.status_code == 422, bad_source_resp.text

    # 5. Oversized >10MB verify-backup payload rejected cleanly without 500.
    huge_verify_body = (
        b'{"schemaVersion":"goalroute.backup.v4","pad":"'
        + (b"x" * (MAX_BACKUP_VERIFY_BYTES + 1024))
        + b'"}'
    )
    huge_verify_resp = client.post(
        "/api/v1/portability/verify-backup",
        content=huge_verify_body,
        headers={**headers(client), "Content-Type": "application/json"},
    )
    assert huge_verify_resp.status_code == 413, (
        f"Expected 413 for >10MB verify-backup, got {huge_verify_resp.status_code}: "
        f"{huge_verify_resp.text[:300]}"
    )
    assert error_code(huge_verify_resp) == "BACKUP_PAYLOAD_TOO_LARGE"

    # 6. Todoist section-flooding DoS (>600 TYPE=section rows) rejected with 422.
    section_flood = ["TYPE,CONTENT"] + [f"section,Stage {i}" for i in range(650)]
    flood_resp = client.post(
        "/api/v1/portability/import-csv",
        json={"sourceApp": "todoist", "csvText": "\n".join(section_flood), "dryRun": True},
        headers=headers(client),
    )
    assert flood_resp.status_code == 422, flood_resp.text
    assert error_code(flood_resp) == "CSV_ROW_LIMIT_EXCEEDED"


def test_r2_csv_malformed_input_resilience_zero_500s(
    b14_client: tuple[TestClient, list[str]],
) -> None:
    """Malformed CSV (BOM, NUL, control chars, broken quotes, >200-char titles, bad dates/durations) never 500s."""

    client, emails = b14_client
    email = register(client, emails, prefix="b14-malformed")
    counts_before = _user_row_counts(client.app, email)

    # 1. Empty / whitespace-only CSV -> 422 CSV_EMPTY_OR_INVALID.
    for empty_csv in ("", "   \r\n\t  "):
        resp_empty = client.post(
            "/api/v1/portability/import-csv",
            json={"csvText": empty_csv, "dryRun": True},
            headers=headers(client),
        )
        assert resp_empty.status_code == 422, resp_empty.text
        assert error_code(resp_empty) == "CSV_EMPTY_OR_INVALID"

    # 2. Missing recognizable title column -> 422 CSV_EMPTY_OR_INVALID.
    resp_no_title = client.post(
        "/api/v1/portability/import-csv",
        json={"csvText": "Foo,Bar,Baz\n1,2,3\n", "dryRun": True},
        headers=headers(client),
    )
    assert resp_no_title.status_code == 422, resp_no_title.text
    assert error_code(resp_no_title) == "CSV_EMPTY_OR_INVALID"

    # 3. All data rows have blank titles -> dryRun=false must reject 422 CSV_EMPTY_OR_INVALID & write nothing.
    resp_all_blank = client.post(
        "/api/v1/portability/import-csv",
        json={"csvText": "Title,Stage\n,工作\n   ,学习\n", "dryRun": False},
        headers=headers(client),
    )
    assert resp_all_blank.status_code == 422, resp_all_blank.text
    assert error_code(resp_all_blank) == "CSV_EMPTY_OR_INVALID"
    assert _user_row_counts(client.app, email) == counts_before

    # 4. Hostile multi-anomaly CSV: BOM + NUL + control chars + broken quotes + overlong fields + bad dates/durations.
    overlong_title = "超长任务标题测试_" + ("甲" * 260)
    overlong_stage = "超长阶段名_" + ("乙" * 230)
    overlong_notes = "超长备注_" + ("丙" * 2500)
    hostile_csv = (
        "\ufeff"
        "Title,Stage,Due Date,Priority,Status,Duration,Notes\r\n"
        "\r\n"
        f",空标题应跳过,2026-05-01,HIGH,TODO,30,空标题行\r\n"
        f"包含\x00空字节与\x01\x07控制字符的任务,正常阶段,not-a-valid-date,HIGH,TODO,-45,{overlong_notes}\r\n"
        f"{overlong_title},{overlong_stage},2026-13-45,URGENT,UNKNOWN_STATUS,weird_999999h,正常备注\r\n"
        '"未闭合引号的脏行,正常阶段,2026-05-20,LOW,COMPLETED,30m,备注\r\n'
    )

    dry_resp = client.post(
        "/api/v1/portability/import-csv",
        json={"csvText": hostile_csv, "dryRun": True},
        headers=headers(client),
    )
    assert dry_resp.status_code == 200, dry_resp.text
    dry_body = dry_resp.json()
    _assert_strict_camel_case(dry_body)
    assert dry_body["validCount"] >= 2
    assert dry_body["skippedCount"] >= 1
    assert len(dry_body["warnings"]) >= 1
    for item in dry_body["previewTasks"]:
        assert 1 <= len(item["title"]) <= 200
        assert "\x00" not in item["title"]
        assert 1 <= len(item["stageTitle"]) <= 200
        assert item["status"] in VALID_TASK_STATUSES
        assert item["priority"] in VALID_PRIORITIES
        assert isinstance(item["plannedMinutes"], int) and item["plannedMinutes"] >= 0
        assert 1 <= len(item["completionCriteria"]) <= 2000
        if item["dueDate"] is not None:
            assert ISO_DATE_RE.fullmatch(item["dueDate"])

    assert _user_row_counts(client.app, email) == counts_before

    # Commit the same hostile CSV -> MUST succeed cleanly without PostgreSQL CHECK violation or 500!
    commit_resp = client.post(
        "/api/v1/portability/import-csv",
        json={
            "csvText": hostile_csv,
            "goalTitle": "脏数据" + ("长" * 250),
            "dryRun": False,
        },
        headers=headers(client),
    )
    assert commit_resp.status_code == 200, commit_resp.text
    commit_body = commit_resp.json()
    _assert_strict_camel_case(commit_body)
    assert commit_body["imported"] is True
    assert commit_body["goalId"]
    assert commit_body["taskCount"] >= 2

    snap = _goal_snapshot(client.app, commit_body["goalId"])
    assert len(snap["title"]) <= 200
    for _, st_title, _ in snap["stages"]:
        assert len(st_title) <= 200
    for _, t_title, t_status, _, t_prio, t_mins, has_completed_at in snap["tasks"]:
        assert len(t_title) <= 200
        assert "\x00" not in t_title
        assert t_status in VALID_TASK_STATUSES
        assert len(t_prio) <= 32
        assert t_mins >= 0
        assert has_completed_at is (t_status == "COMPLETED")

    # 5. Multiline quoted cells + escaped quotes + >128KB single field (exceeding csv.field_size_limit) -> zero 500s!
    multiline_csv = (
        'Title,Stage,Notes\n'
        '"Task, with ""quotes"" and comma","Stage A","Line 1\nLine 2\nLine 3"\n'
    )
    ml_resp = client.post(
        "/api/v1/portability/import-csv",
        json={"csvText": multiline_csv, "dryRun": True},
        headers=headers(client),
    )
    assert ml_resp.status_code == 200, ml_resp.text
    ml_body = ml_resp.json()
    _assert_strict_camel_case(ml_body)
    assert ml_body["validCount"] == 1
    assert ml_body["previewTasks"][0]["title"] == 'Task, with "quotes" and comma'
    assert "Line 2" in ml_body["previewTasks"][0]["completionCriteria"]

    huge_cell_csv = "Title,Stage,Notes\nHugeCellTask,Stage B," + ("Z" * 180_000) + "\n"
    hc_resp = client.post(
        "/api/v1/portability/import-csv",
        json={"csvText": huge_cell_csv, "goalTitle": "NUL\x00SafeGoal", "dryRun": False},
        headers=headers(client),
    )
    assert hc_resp.status_code == 200, hc_resp.text
    hc_body = hc_resp.json()
    _assert_strict_camel_case(hc_body)
    assert hc_body["imported"] is True
    assert "\x00" not in hc_body["goalTitle"]
    assert len(hc_body["previewTasks"][0]["completionCriteria"]) <= 2000

    # 6. Lone UTF-16 surrogate in JSON string -> sanitized without 500!
    surrogate_resp = client.post(
        "/api/v1/portability/import-csv",
        content=b'{"csvText": "Title\\nSurrogate \\ud800 Task\\n", "dryRun": true}',
        headers={**headers(client), "Content-Type": "application/json"},
    )
    assert surrogate_resp.status_code == 200, surrogate_resp.text
    surr_body = surrogate_resp.json()
    _assert_strict_camel_case(surr_body)
    assert surr_body["validCount"] == 1

    # 7. Float-infinity / NaN numeric overflow strings (400+ digits) in Priority & Duration -> ZERO 500s!
    huge_num = "9" * 400
    overflow_csv = (
        "Title,Priority,Duration\n"
        f"OverflowPosDur,HIGH,{huge_num}\n"
        f"OverflowNegDur,LOW,-{huge_num}\n"
        f"OverflowUnitDur,MEDIUM,{huge_num}h\n"
        f"OverflowNaNDur,MEDIUM,{huge_num}h -{huge_num}h\n"
        f"OverflowPrio,{huge_num},30\n"
    )
    overflow_resp = client.post(
        "/api/v1/portability/import-csv",
        json={"csvText": overflow_csv, "dryRun": True},
        headers=headers(client),
    )
    assert overflow_resp.status_code == 200, overflow_resp.text
    overflow_body = overflow_resp.json()
    _assert_strict_camel_case(overflow_body)
    assert overflow_body["validCount"] == 5
    for item in overflow_body["previewTasks"]:
        assert item["priority"] in VALID_PRIORITIES
        assert isinstance(item["plannedMinutes"], int)
        assert 0 <= item["plannedMinutes"] <= 1440


def test_r2_secret_zero_leak_backup_and_system_audit() -> None:
    """backup.json and system-audit NEVER leak credentials, hashes, API keys, or WeChat bot tokens."""

    wechat_sentinel = "_".join(("SECRET", "WECHAT", "BOT", "TOKEN", "XYZ"))
    model_sentinel = "_".join(("SUPER", "SECRET", "MODEL", "API", "KEY", "999"))
    app = create_app(
        _build_b14_settings(
            model_provider="openai",
            model_base_url="https://api.example.invalid/v1",
            model_name="gpt-4o-mini",
            model_api_key=model_sentinel,
        )
    )
    emails: list[str] = []
    with TestClient(app) as client:
        try:
            email = register(client, emails, prefix="b14-secret")
            _seed_full_user_dataset(
                client,
                email,
                marker="SECRET_AUDIT",
                wechat_sentinel=wechat_sentinel,
            )
            db_hashes = _user_db_secrets(app, email)
            forbidden_substrings = (
                PASSWORD,
                wechat_sentinel,
                model_sentinel,
                *db_hashes,
            )

            # 1. Backup export secret audit.
            backup_resp = client.get("/api/v1/portability/backup.json", headers=headers(client))
            assert backup_resp.status_code == 200, backup_resp.text
            backup_json = backup_resp.json()
            _assert_strict_camel_case(backup_json)
            _assert_no_secrets_leaked(backup_json, forbidden_substrings=forbidden_substrings)
            for secret in forbidden_substrings:
                assert secret not in backup_resp.text
            for raw_key in (
                "password_hash",
                "passwordHash",
                "api_key",
                "apiKey",
                "api_key_ciphertext",
                "apiKeyCiphertext",
                "bot_token_enc",
                "botTokenEnc",
                "token_hash",
                "tokenHash",
                "csrf_token_hash",
                "csrfTokenHash",
            ):
                assert f'"{raw_key}"' not in backup_resp.text

            # 2. System audit secret audit.
            audit_resp = client.get("/api/v1/portability/system-audit", headers=headers(client))
            assert audit_resp.status_code == 200, audit_resp.text
            audit_json = audit_resp.json()
            _assert_strict_camel_case(audit_json)
            _assert_no_secrets_leaked(audit_json, forbidden_substrings=forbidden_substrings)
            for secret in forbidden_substrings:
                assert secret not in audit_resp.text
            for raw_key in (
                "password_hash",
                "passwordHash",
                "api_key",
                "apiKey",
                "api_key_ciphertext",
                "apiKeyCiphertext",
                "bot_token_enc",
                "botTokenEnc",
                "token_hash",
                "tokenHash",
                "csrf_token_hash",
                "csrfTokenHash",
            ):
                assert f'"{raw_key}"' not in audit_resp.text
        finally:
            _cleanup_b14_rows(app, emails)


def test_r2_cross_user_isolation_all_endpoints(
    b14_client: tuple[TestClient, list[str]],
) -> None:
    """User B cannot see any User A data in backup.json or system-audit, nor pollute User A via CSV import."""

    client_a, emails = b14_client
    email_a = register(client_a, emails, prefix="b14-iso-a")
    alice_marker = "ALICE_PRIVATE_TOKEN_99187"
    seeded_a = _seed_full_user_dataset(client_a, email_a, marker=alice_marker)
    alice_counts_before = _user_row_counts(client_a.app, email_a)
    alice_goal_before = _goal_snapshot(client_a.app, seeded_a["goalId"])

    client_b = TestClient(client_a.app)
    try:
        email_b = register(client_b, emails, prefix="b14-iso-b")

        # 1. User B backup.json -> ALL 7 counts 0, ZERO User A IDs/strings.
        bob_backup_resp = client_b.get(
            "/api/v1/portability/backup.json",
            headers=headers(client_b),
        )
        assert bob_backup_resp.status_code == 200, bob_backup_resp.text
        bob_backup = bob_backup_resp.json()
        _assert_strict_camel_case(bob_backup)

        assert bob_backup["schemaVersion"] == BACKUP_SCHEMA_VERSION
        assert bob_backup["checksumSha256"] == _recompute_canonical_checksum(bob_backup)
        for section in EXPECTED_BACKUP_SECTIONS:
            assert bob_backup["counts"][section] == 0
            assert bob_backup["data"][section] == []

        assert alice_marker not in bob_backup_resp.text
        for alice_id in (
            seeded_a["goalId"],
            *seeded_a["stageIds"],
            *seeded_a["taskIds"],
            *seeded_a["logIds"],
            *seeded_a["memoryIds"],
            *seeded_a["cardIds"],
            *seeded_a["skillIds"],
            seeded_a["proposalId"],
        ):
            assert alice_id not in bob_backup_resp.text

        # 2. User B system-audit -> ZERO User A strings or metrics leaked.
        bob_audit_resp = client_b.get(
            "/api/v1/portability/system-audit",
            headers=headers(client_b),
        )
        assert bob_audit_resp.status_code == 200, bob_audit_resp.text
        bob_audit = bob_audit_resp.json()
        _assert_strict_camel_case(bob_audit)
        assert alice_marker not in bob_audit_resp.text
        assert len(bob_audit["checks"]) == 6

        alice_audit_resp = client_a.get(
            "/api/v1/portability/system-audit",
            headers=headers(client_a),
        )
        assert alice_audit_resp.status_code == 200, alice_audit_resp.text
        alice_by_id = {c["id"]: c for c in alice_audit_resp.json()["checks"]}
        bob_by_id = {c["id"]: c for c in bob_audit["checks"]}
        for cid in ("goalsTasksIntegrity", "proposalBacklog", "cognitiveMemoryHealth"):
            assert bob_by_id[cid]["metric"] != alice_by_id[cid]["metric"] or (
                bob_by_id[cid]["detail"] != alice_by_id[cid]["detail"]
            ), f"User B audit check {cid} unexpectedly matched User A's seeded metrics"

        # 3. User B imports CSV -> User A's goals/revision/counts completely untouched.
        bob_marker = "BOB_IMPORTED_PLAN_77421"
        bob_import_resp = client_b.post(
            "/api/v1/portability/import-csv",
            json={
                "sourceApp": "generic",
                "csvText": f"任务名称,分组,优先级\n{bob_marker} 任务一,研发,高\n",
                "goalTitle": f"{bob_marker} 目标",
                "dryRun": False,
            },
            headers=headers(client_b),
        )
        assert bob_import_resp.status_code == 200, bob_import_resp.text
        bob_import = bob_import_resp.json()
        _assert_strict_camel_case(bob_import)
        assert bob_import["imported"] is True
        assert bob_import["goalId"] != seeded_a["goalId"]

        assert _user_row_counts(client_a.app, email_a) == alice_counts_before
        assert _goal_snapshot(client_a.app, seeded_a["goalId"]) == alice_goal_before
        assert _user_row_counts(client_a.app, email_b)["goals"] == 1

        # Verify User A's backup still contains zero Bob data.
        alice_backup_after = client_a.get(
            "/api/v1/portability/backup.json",
            headers=headers(client_a),
        )
        assert alice_backup_after.status_code == 200, alice_backup_after.text
        assert bob_marker not in alice_backup_after.text
        assert bob_import["goalId"] not in alice_backup_after.text
    finally:
        client_b.close()
