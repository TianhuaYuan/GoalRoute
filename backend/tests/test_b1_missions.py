"""GoalRoute 4.0 B1 comprehensive test suite:
- Round 1: POST /api/v1/agent/missions (all 5 intents + real DB + Confirm Apply loop + notifyWechat),
           chat read-only real DB statistics (zero false high-risk blocks),
           offline Chinese planning & goal_draft extraction (zero fake templates),
           demo/seed without "演示 · " prefix & idempotency.
- Round 2: Adversarial cross-user 404 RESOURCE_NOT_FOUND matrix,
           COMPLETED task 100% immutability across missions/friction-break/from-simulation/confirm,
           extreme boundary cases (empty goal repo, single-day overload INFEASIBLE + MUS,
           extreme colloquial Chinese inputs),
           global JSON response jargon cleanroom assertions.
- Round 3: 55-task heavy load stress tests (multi-stage, COMPLETED lock, dependency chains)
           for missions(replan) & end-to-end bounded latency recording.

All API tests run against the real isolated PostgreSQL database and clean up every
created account in foreign-key order during teardown.
"""

from __future__ import annotations

import re
import time
import uuid
from collections.abc import Iterator
from datetime import UTC, date, datetime, timedelta
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select, text

from app.core.config import Settings
from app.core.db import session_scope
from app.main import create_app
from app.models.agent_memory import PersonalSkill
from app.models.channels_telemetry import PendingTelemetryRecord
from app.models.entities import ExecutionLog, Goal, Stage, Task
from app.services.memory.pg_store import PostgresMemoryStore
from tests.api._support import (
    CSRF_HEADER,
    confirm,
    create_proposal,
    detail,
    error_code,
    headers,
    register,
    require_database,
)

# ---------------------------------------------------------------------------
# Global Jargon Cleanroom & Contract Assertions
# ---------------------------------------------------------------------------

# Keys whose values are pure opaque IDs, version tokens, or non-user-visible
# system enum/protocol identifiers (avoiding false positives from random ULID
# substrings such as "CAS" inside Crockford Base32 IDs or system enum keys).
_OPAQUE_SYSTEM_KEYS: frozenset[str] = frozenset(
    {
        "id",
        "missionId",
        "proposalId",
        "goalId",
        "taskId",
        "stageId",
        "sessionId",
        "messageId",
        "memoryId",
        "skillId",
        "runId",
        "confirmationId",
        "attemptId",
        "alertId",
        "recordId",
        "cardId",
        "targetId",
        "localRef",
        "stageRef",
        "parentTaskRef",
        "clientRequestId",
        "idempotencyKey",
        "surfaceId",
        "componentId",
        "externalEventId",
        "sourceVersion",
        "currentVersion",
        "versionBefore",
        "versionAfter",
        "specIds",
        "memoryIds",
        "goalIds",
        "provider",
        "mock",
        "simulated",
        "intent",
        "actionType",
        "scenarioId",
        "key",
        "stepKey",
        "rule",
        "ruleCode",
        "assumptionId",
        "relaxedAssumptions",
        "cardType",
        "componentType",
        "protocol",
        "catalog",
        "operation",
        "entityType",
        "status",
        "mode",
        "solverStatus",
        "reasoningDepth",
        "depth",
    }
)

_FORBIDDEN_JARGON_PATTERNS: tuple[tuple[str, re.Pattern[str]], ...] = (
    ("mock", re.compile(r"mock", re.IGNORECASE)),
    ("CAS", re.compile(r"(?<![A-Za-z])CAS(?![A-Za-z])")),
    ("ULID", re.compile(r"ulid", re.IGNORECASE)),
    ("模拟回复", re.compile(r"模拟回复")),
    ("未配置真实模型", re.compile(r"未配置真实模型")),
    ("脚本生成", re.compile(r"脚本生成")),
    ("provider=", re.compile(r"provider\s*=", re.IGNORECASE)),
    ("演示 · ", re.compile(r"演示\s*·\s*")),
)

FAKE_PLANNER_TEMPLATE_TITLES: tuple[str, ...] = (
    "定义目标与资料",
    "主体练习与产出",
    "复盘与巩固",
)


def assert_no_jargon(
    payload: Any,
    *,
    path: str = "$",
    extra_skip_keys: frozenset[str] = frozenset(),
) -> None:
    """Recursively scan all user-visible strings in a JSON payload for forbidden dev jargon."""

    skip_keys = _OPAQUE_SYSTEM_KEYS | extra_skip_keys
    if isinstance(payload, dict):
        for key, value in payload.items():
            if key in skip_keys:
                continue
            assert_no_jargon(value, path=f"{path}.{key}", extra_skip_keys=extra_skip_keys)
    elif isinstance(payload, list):
        for index, item in enumerate(payload):
            assert_no_jargon(item, path=f"{path}[{index}]", extra_skip_keys=extra_skip_keys)
    elif isinstance(payload, str):
        for label, pattern in _FORBIDDEN_JARGON_PATTERNS:
            assert not pattern.search(payload), (
                f"Forbidden jargon {label!r} leaked at {path}: {payload!r}"
            )


def _assert_strict_camel_case(obj: Any, path: str = "$") -> None:
    if isinstance(obj, dict):
        for key, value in obj.items():
            assert isinstance(key, str) and key, f"Invalid key at {path}: {key!r}"
            assert "_" not in key, f"Non-camelCase key {key!r} at {path}"
            assert not key[0].isupper(), f"PascalCase key {key!r} at {path}"
            _assert_strict_camel_case(value, f"{path}.{key}")
    elif isinstance(obj, list):
        for index, item in enumerate(obj):
            _assert_strict_camel_case(item, f"{path}[{index}]")


# ---------------------------------------------------------------------------
# Database cleanup & seeding fixtures
# ---------------------------------------------------------------------------


def _table_exists(session: Any, table_name: str) -> bool:
    return (
        session.execute(
            text("SELECT to_regclass(:name)"),
            {"name": f"public.{table_name}"},
        ).scalar_one()
        is not None
    )


def _cleanup_all_b1_accounts(app: Any, emails: list[str]) -> None:
    if not emails:
        return
    with session_scope(app.state.session_factory) as session:
        ids = [
            int(row[0])
            for email in emails
            for row in session.execute(
                text("SELECT id FROM users WHERE lower(email) = :email"),
                {"email": email.lower()},
            ).all()
        ]
        if not ids:
            return
        for table in (
            "personal_skills",
            "patrol_alerts",
            "user_memory_items",
            "pending_telemetry_records",
            "review_cards",
            "wechat_bindings",
        ):
            if _table_exists(session, table):
                session.execute(
                    text(f"DELETE FROM {table} WHERE user_id = ANY(:ids)"),
                    {"ids": ids},
                )
        if _table_exists(session, "agent_messages"):
            session.execute(
                text(
                    "DELETE FROM agent_messages WHERE user_id = ANY(:ids) "
                    "OR session_id IN (SELECT id FROM agent_sessions WHERE user_id = ANY(:ids)) "
                    "OR proposal_id IN (SELECT id FROM proposals WHERE user_id = ANY(:ids)) "
                    "OR attempt_id IN (SELECT id FROM planning_attempts WHERE user_id = ANY(:ids))"
                ),
                {"ids": ids},
            )
        for statement in (
            "DELETE FROM agent_sessions WHERE user_id = ANY(:ids)",
            "DELETE FROM execution_logs WHERE user_id = ANY(:ids)",
            "DELETE FROM goal_audits WHERE user_id = ANY(:ids)",
            "DELETE FROM confirmation_executions WHERE user_id = ANY(:ids)",
            "DELETE FROM planning_traces WHERE user_id = ANY(:ids)",
            "DELETE FROM proposals WHERE user_id = ANY(:ids)",
            "DELETE FROM planning_attempts WHERE user_id = ANY(:ids)",
            "DELETE FROM tasks WHERE goal_id IN (SELECT id FROM goals WHERE user_id = ANY(:ids))",
            "DELETE FROM stages WHERE goal_id IN (SELECT id FROM goals WHERE user_id = ANY(:ids))",
            "DELETE FROM goals WHERE user_id = ANY(:ids)",
            "DELETE FROM auth_sessions WHERE user_id = ANY(:ids)",
            "DELETE FROM users WHERE id = ANY(:ids)",
        ):
            session.execute(text(statement), {"ids": ids})
        session.commit()


@pytest.fixture()
def missions_client() -> Iterator[tuple[TestClient, list[str]]]:
    require_database()
    app = create_app(Settings.from_env())
    emails: list[str] = []
    with TestClient(app) as client:
        try:
            yield client, emails
        finally:
            _cleanup_all_b1_accounts(app, emails)


@pytest.fixture()
def demo_enabled_client() -> Iterator[tuple[TestClient, list[str]]]:
    require_database()
    settings = Settings.from_env().model_copy(update={"demo_data_enabled": True})
    app = create_app(settings)
    emails: list[str] = []
    with TestClient(app) as client:
        try:
            yield client, emails
        finally:
            _cleanup_all_b1_accounts(app, emails)


def _user_id_by_email(app: Any, email: str) -> int:
    with session_scope(app.state.session_factory) as session:
        return int(
            session.execute(
                text("SELECT id FROM users WHERE lower(email) = :email"),
                {"email": email.lower()},
            ).scalar_one()
        )


def _snapshot_goal_state(app: Any, goal_public_id: str) -> dict[str, int]:
    with session_scope(app.state.session_factory) as session:
        row = session.execute(
            text("SELECT id, revision FROM goals WHERE public_id = :pid"),
            {"pid": goal_public_id},
        ).one()
        goal_pk, revision = int(row[0]), int(row[1])
        tasks = int(
            session.execute(
                text("SELECT count(*) FROM tasks WHERE goal_id = :gid"),
                {"gid": goal_pk},
            ).scalar_one()
        )
        proposals = int(
            session.execute(
                text("SELECT count(*) FROM proposals WHERE goal_id = :gid"),
                {"gid": goal_pk},
            ).scalar_one()
        )
        logs = int(
            session.execute(
                text("SELECT count(*) FROM execution_logs WHERE goal_id = :gid"),
                {"gid": goal_pk},
            ).scalar_one()
        )
    return {"revision": revision, "tasks": tasks, "proposals": proposals, "logs": logs}


def _snapshot_completed_tasks(app: Any, goal_public_id: str) -> list[dict[str, Any]]:
    with session_scope(app.state.session_factory) as session:
        goal_pk = int(
            session.execute(
                text("SELECT id FROM goals WHERE public_id = :pid"),
                {"pid": goal_public_id},
            ).scalar_one()
        )
        rows = session.execute(
            select(Task)
            .where(Task.goal_id == goal_pk, Task.status == "COMPLETED")
            .order_by(Task.id.asc())
        ).scalars().all()
        snapshots: list[dict[str, Any]] = []
        for task in rows:
            logs = session.execute(
                select(ExecutionLog)
                .where(ExecutionLog.task_id == task.id)
                .order_by(ExecutionLog.id.asc())
            ).scalars().all()
            snapshots.append(
                {
                    "taskId": task.public_id,
                    "title": task.title,
                    "status": task.status,
                    "dueDate": task.due_date.isoformat() if task.due_date else None,
                    "plannedMinutes": task.planned_minutes,
                    "completionCriteria": task.completion_criteria,
                    "logs": [
                        (log.actual_minutes, log.content, log.blocked_reason) for log in logs
                    ],
                }
            )
        return snapshots


def _create_confirmed_goal(
    client: TestClient,
    *,
    title: str = "毕业设计与系统答辩冲刺",
    category: str = "学习",
    due_days: int = 35,
    weekly_minutes: int = 360,
) -> tuple[str, dict[str, Any]]:
    resp = client.post(
        "/api/v1/goals",
        json={
            "title": title,
            "description": "完成核心工程模块、实验评估与答辩材料准备。",
            "category": category,
            "priority": "HIGH",
            "dueDate": (date.today() + timedelta(days=due_days)).isoformat(),
            "weeklyAvailableMinutes": weekly_minutes,
            "completionCriteria": "全部核心任务交付并通过最终答辩评审。",
        },
        headers=headers(client),
    )
    assert resp.status_code == 201, resp.text
    goal_id = resp.json()["goalId"]
    proposal = create_proposal(client, goal_id, mode="INITIAL")
    conf = confirm(client, proposal)
    assert conf.status_code == 200, conf.text
    return goal_id, detail(client, goal_id)


def _mark_task_completed(client: TestClient, task_id: str, source_version: str) -> str:
    step1 = client.patch(
        f"/api/v1/tasks/{task_id}",
        json={"status": "IN_PROGRESS", "sourceVersion": source_version},
        headers=headers(client),
    )
    assert step1.status_code == 200, step1.text
    step2 = client.patch(
        f"/api/v1/tasks/{task_id}",
        json={"status": "COMPLETED", "sourceVersion": step1.json()["sourceVersion"]},
        headers=headers(client),
    )
    assert step2.status_code == 200, step2.text
    return step2.json()["sourceVersion"]


def _mark_task_blocked(client: TestClient, task_id: str, source_version: str) -> str:
    resp = client.patch(
        f"/api/v1/tasks/{task_id}",
        json={"status": "BLOCKED", "sourceVersion": source_version},
        headers=headers(client),
    )
    assert resp.status_code == 200, resp.text
    return resp.json()["sourceVersion"]


def _seed_memory_and_skills(
    app: Any,
    *,
    owner_id: int,
    goal_public_id: str | None,
    other_id: int | None = None,
) -> dict[str, str]:
    """Seed real UserMemoryItem and PersonalSkill rows (including disabled/other-user guards)."""

    owner_mem_content = "晚间20点后专攻论文与核心排期，单任务超过90分钟优先拆块"
    other_mem_content = "他人机密习惯_CROSS_USER_MEMORY_GUARD"
    owner_skill_title = "大块任务90分钟切分法"
    disabled_skill_title = "已停用策略_DISABLED_SKILL_GUARD"
    other_skill_title = "他人私密方法卡_CROSS_USER_SKILL_GUARD"

    with session_scope(app.state.session_factory) as session:
        owner_store = PostgresMemoryStore(session, owner_id)
        owner_mem = owner_store.create_event(
            kind="HABIT",
            content=owner_mem_content,
            goal_public_id=goal_public_id,
            tags=["排期", "答辩", "拆解"],
            confidence=0.92,
        )
        other_mem_id = ""
        if other_id is not None:
            other_store = PostgresMemoryStore(session, other_id)
            other_mem = other_store.create_event(
                kind="FACT",
                content=other_mem_content,
                goal_public_id=None,
                tags=["排期", "答辩"],
                confidence=0.99,
            )
            other_mem_id = other_mem.memory_id

        owner_skill_id = ""
        if _table_exists(session, "personal_skills"):
            enabled_skill = PersonalSkill(
                user_id=owner_id,
                slug=f"mission-split-{uuid.uuid4().hex[:8]}",
                title=owner_skill_title,
                trigger_condition="单任务预计时长超过 90 分钟",
                strategy="拆分为 5 分钟破冰起步步与 45 分钟核心推进块",
                markdown_body=f"# {owner_skill_title}\n",
                enabled=True,
                confidence=0.91,
                source_log_count=5,
            )
            disabled_skill = PersonalSkill(
                user_id=owner_id,
                slug=f"mission-dis-{uuid.uuid4().hex[:8]}",
                title=disabled_skill_title,
                trigger_condition="停用隔离测试",
                strategy="不得被召回",
                markdown_body=f"# {disabled_skill_title}\n",
                enabled=False,
                confidence=0.99,
                source_log_count=2,
            )
            session.add_all([enabled_skill, disabled_skill])
            if other_id is not None:
                session.add(
                    PersonalSkill(
                        user_id=other_id,
                        slug=f"mission-oth-{uuid.uuid4().hex[:8]}",
                        title=other_skill_title,
                        trigger_condition="跨用户隔离测试",
                        strategy="严禁跨用户泄露",
                        markdown_body=f"# {other_skill_title}\n",
                        enabled=True,
                        confidence=0.99,
                        source_log_count=4,
                    )
                )
            session.flush()
            owner_skill_id = enabled_skill.public_id
        session.commit()

    return {
        "ownerMemoryId": owner_mem.memory_id,
        "ownerMemoryContent": owner_mem_content,
        "otherMemoryId": other_mem_id,
        "otherMemoryContent": other_mem_content,
        "ownerSkillId": owner_skill_id,
        "ownerSkillTitle": owner_skill_title,
        "disabledSkillTitle": disabled_skill_title,
        "otherSkillTitle": other_skill_title,
    }


def _seed_heavy_55_task_goal(
    client: TestClient,
    *,
    owner_email: str,
    title: str = "五十五任务大型研发与答辩总计划",
) -> tuple[str, list[str]]:
    """Create a realistic 55-task goal across 5 stages with 10 COMPLETED tasks + dependency chains."""

    today = date.today()
    goal_resp = client.post(
        "/api/v1/goals",
        json={
            "title": title,
            "description": "55 任务多阶段压测目标，含已完成锁定任务、父子依赖链与跨周负荷。",
            "category": "工程",
            "priority": "HIGH",
            "dueDate": (today + timedelta(days=84)).isoformat(),
            "weeklyAvailableMinutes": 900,
            "completionCriteria": "全部 55 项任务在 12 周内有序交付且零回归。",
        },
        headers=headers(client),
    )
    assert goal_resp.status_code == 201, goal_resp.text
    goal_public_id = goal_resp.json()["goalId"]
    owner_id = _user_id_by_email(client.app, owner_email)

    completed_public_ids: list[str] = []
    with session_scope(client.app.state.session_factory) as session:
        goal_row = session.execute(
            select(Goal).where(Goal.public_id == goal_public_id, Goal.user_id == owner_id)
        ).scalar_one()

        stages: list[Stage] = []
        stage_names = [
            "阶段一：需求冻结与架构设计",
            "阶段二：核心数据层与契约搭建",
            "阶段三：引擎求解与链路联调",
            "阶段四：压力测试与边界加固",
            "阶段五：文档归档与最终答辩",
        ]
        for idx, stage_title in enumerate(stage_names, start=1):
            st = Stage(goal_id=goal_row.id, title=stage_title, order_index=idx)
            session.add(st)
            stages.append(st)
        session.flush()

        now = datetime.now(UTC)
        # 5 stages x 11 tasks = 55 tasks total
        # First 10 tasks (stage 0 tasks 0..9): COMPLETED with real execution logs
        # Within every stage, create dependency chains: task[k] depends on task[k-1] for k in (1,2,4,5,7,8,10)
        global_idx = 0
        for stage_idx, stage in enumerate(stages):
            stage_tasks: list[Task] = []
            for local_idx in range(11):
                global_idx += 1
                is_completed = global_idx <= 10
                if is_completed:
                    status = "COMPLETED"
                    due_dt = today - timedelta(days=max(1, 12 - global_idx))
                    planned = 45 if global_idx % 2 == 0 else 60
                else:
                    if global_idx in (15, 29):
                        status = "BLOCKED"
                    elif global_idx in (11, 12, 23):
                        status = "IN_PROGRESS"
                    else:
                        status = "TODO"
                    # Spread remaining 45 tasks across 10 weeks with realistic load
                    offset_days = 2 + ((global_idx - 11) * 70) // 45
                    due_dt = today + timedelta(days=offset_days)
                    planned = (45, 60, 75, 90, 30)[global_idx % 5]

                parent_id: int | None = None
                if local_idx in (1, 2) and stage_tasks:
                    parent_id = stage_tasks[0].id
                elif local_idx in (4, 5) and len(stage_tasks) > 3:
                    parent_id = stage_tasks[3].id
                elif local_idx in (7, 8) and len(stage_tasks) > 6:
                    parent_id = stage_tasks[6].id
                elif local_idx == 10 and len(stage_tasks) > 9:
                    parent_id = stage_tasks[9].id

                task = Task(
                    goal_id=goal_row.id,
                    stage_id=stage.id,
                    parent_task_id=parent_id,
                    title=f"阶段{stage_idx + 1}任务{local_idx + 1:02d}：核心模块交付项{global_idx:02d}",
                    status=status,
                    due_date=due_dt,
                    priority=("HIGH" if global_idx % 3 == 0 else "MEDIUM"),
                    planned_minutes=planned,
                    completion_criteria=f"完成模块{global_idx:02d}验收清单并通过自动化校验",
                    completed_at=(now - timedelta(days=1)) if is_completed else None,
                )
                session.add(task)
                session.flush()
                stage_tasks.append(task)

                if is_completed:
                    completed_public_ids.append(task.public_id)
                    session.add(
                        ExecutionLog(
                            user_id=owner_id,
                            goal_id=goal_row.id,
                            task_id=task.id,
                            actual_minutes=int(planned * 1.25),
                            content=f"已完成任务{global_idx:02d}并归档验收证据",
                            recorded_at=now - timedelta(hours=global_idx * 3),
                        )
                    )

        goal_row.revision = 2
        session.commit()

    assert len(completed_public_ids) == 10
    return goal_public_id, completed_public_ids


def _assert_mission_base_contract(body: dict[str, Any], *, expected_intent: str) -> None:
    _assert_strict_camel_case(body)
    assert_no_jargon(body)
    required = {
        "missionId",
        "intent",
        "headline",
        "summary",
        "durationMs",
        "recalledMemories",
        "appliedSkills",
        "steps",
        "proposalId",
        "microSteps",
        "suggestedActions",
    }
    assert required <= set(body.keys()), f"Missing contract §7.4 fields: {required - set(body.keys())}"
    assert isinstance(body["missionId"], str) and body["missionId"].startswith("mis_")
    assert body["intent"] == expected_intent
    assert isinstance(body["headline"], str) and body["headline"].strip()
    assert isinstance(body["summary"], str) and body["summary"].strip()
    assert isinstance(body["durationMs"], int) and not isinstance(body["durationMs"], bool)
    assert body["durationMs"] >= 0
    assert isinstance(body["recalledMemories"], list)
    for mem in body["recalledMemories"]:
        assert {"memoryId", "content"} <= set(mem.keys())
        assert isinstance(mem["memoryId"], str) and mem["memoryId"]
        assert isinstance(mem["content"], str) and mem["content"].strip()
    assert isinstance(body["appliedSkills"], list)
    for skill in body["appliedSkills"]:
        assert {"skillId", "title"} <= set(skill.keys())
        assert isinstance(skill["skillId"], str) and skill["skillId"]
        assert isinstance(skill["title"], str) and skill["title"].strip()
    assert isinstance(body["steps"], list) and len(body["steps"]) >= 1
    for step in body["steps"]:
        assert {"key", "label", "status", "durationMs", "detail"} <= set(step.keys())
        assert isinstance(step["label"], str) and step["label"].strip()
        assert isinstance(step["durationMs"], int) and not isinstance(step["durationMs"], bool)
        assert step["durationMs"] >= 0
        assert isinstance(step["detail"], str) and step["detail"].strip()
    assert isinstance(body["microSteps"], list)
    assert isinstance(body["suggestedActions"], list)
    for action in body["suggestedActions"]:
        assert {"type", "label", "payload"} <= set(action.keys())
        assert isinstance(action["label"], str) and action["label"].strip()
        assert isinstance(action["payload"], dict)


# ===========================================================================
# ROUND 1: Full Functional & Real DB Transaction Loop Verification
# ===========================================================================


def test_missions_auth_and_csrf_guards(
    missions_client: tuple[TestClient, list[str]],
) -> None:
    client, emails = missions_client

    unauth = client.post(
        "/api/v1/agent/missions",
        json={"instruction": "看看今天最先做什么"},
    )
    assert unauth.status_code == 401, unauth.text
    assert error_code(unauth) == "AUTH_REQUIRED"

    register(client, emails, prefix="b1-mis-auth")

    no_csrf = client.post(
        "/api/v1/agent/missions",
        json={"instruction": "看看今天最先做什么"},
    )
    assert no_csrf.status_code == 403, no_csrf.text
    assert error_code(no_csrf) == "CSRF_TOKEN_INVALID"

    bad_csrf = client.post(
        "/api/v1/agent/missions",
        json={"instruction": "看看今天最先做什么"},
        headers={CSRF_HEADER: "invalid-csrf-token"},
    )
    assert bad_csrf.status_code == 403, bad_csrf.text
    assert error_code(bad_csrf) == "CSRF_TOKEN_INVALID"


def test_missions_replan_real_db_confirm_loop_and_isolation(
    missions_client: tuple[TestClient, list[str]],
) -> None:
    client, emails = missions_client
    owner_email = register(client, emails, prefix="b1-mis-replan")
    with TestClient(client.app) as other_client:
        other_email = register(other_client, emails, prefix="b1-mis-replan-other")

    goal_id, goal_detail = _create_confirmed_goal(client, due_days=35, weekly_minutes=360)
    tasks = goal_detail["tasks"]
    assert len(tasks) >= 2

    # Record actual log & mark first task COMPLETED (drives real optimismRatio > 1.0)
    log_resp = client.post(
        f"/api/v1/tasks/{tasks[0]['taskId']}/execution-logs",
        json={"actualMinutes": 90, "content": "完成首阶段调研与实验基线"},
        headers={**headers(client), "Idempotency-Key": str(uuid.uuid4())},
    )
    assert log_resp.status_code in (200, 201), log_resp.text
    _mark_task_completed(client, tasks[0]["taskId"], log_resp.json()["sourceVersion"])

    owner_id = _user_id_by_email(client.app, owner_email)
    other_id = _user_id_by_email(client.app, other_email)
    seeded = _seed_memory_and_skills(
        client.app,
        owner_id=owner_id,
        goal_public_id=goal_id,
        other_id=other_id,
    )

    counts_before = _snapshot_goal_state(client.app, goal_id)
    completed_before = _snapshot_completed_tasks(client.app, goal_id)

    resp = client.post(
        "/api/v1/agent/missions",
        json={
            "instruction": "这周多了答辩排练任务，帮我结合历史习惯重新平衡排期",
            "goalId": goal_id,
            "reasoningDepth": "balanced",
            "notifyWechat": False,
        },
        headers=headers(client),
    )
    assert resp.status_code == 200, resp.text
    body = resp.json()
    _assert_mission_base_contract(body, expected_intent="replan")

    # Verify real memory & skill recall + strict isolation
    recalled_ids = {m["memoryId"] for m in body["recalledMemories"]}
    assert seeded["ownerMemoryId"] in recalled_ids
    assert seeded["otherMemoryId"] not in recalled_ids

    if seeded["ownerSkillId"]:
        skill_titles = {s["title"] for s in body["appliedSkills"]}
        assert seeded["ownerSkillTitle"] in skill_titles
        assert seeded["disabledSkillTitle"] not in skill_titles
        assert seeded["otherSkillTitle"] not in skill_titles

    # Zero direct mutation to goals.revision / tasks before Confirm Apply
    counts_after_mission = _snapshot_goal_state(client.app, goal_id)
    assert counts_after_mission["revision"] == counts_before["revision"]
    assert counts_after_mission["tasks"] == counts_before["tasks"]
    assert counts_after_mission["proposals"] == counts_before["proposals"] + 1

    # Standard PENDING_REVIEW proposal -> real Confirm Apply loop
    proposal_id = body["proposalId"]
    assert isinstance(proposal_id, str) and proposal_id
    prop_resp = client.get(f"/api/v1/proposals/{proposal_id}", headers=headers(client))
    assert prop_resp.status_code == 200, prop_resp.text
    proposal = prop_resp.json()
    assert_no_jargon(proposal)
    assert proposal["status"] == "PENDING_REVIEW"

    # COMPLETED task locked KEEP in proposal diffs
    completed_diffs = [
        d
        for d in proposal["diffs"]
        if d["entityType"] == "TASK" and d["targetId"] == tasks[0]["taskId"]
    ]
    assert len(completed_diffs) == 1
    assert completed_diffs[0]["operation"] == "KEEP"

    conf = confirm(client, proposal)
    assert conf.status_code == 200, conf.text
    conf_body = conf.json()
    assert_no_jargon(conf_body)
    assert conf_body["status"] == "APPLIED"

    counts_after_confirm = _snapshot_goal_state(client.app, goal_id)
    assert counts_after_confirm["revision"] == counts_before["revision"] + 1
    assert _snapshot_completed_tasks(client.app, goal_id) == completed_before


def test_missions_friction_break_real_db_and_confirm_loop(
    missions_client: tuple[TestClient, list[str]],
) -> None:
    client, emails = missions_client
    owner_email = register(client, emails, prefix="b1-mis-fb")
    goal_id, goal_detail = _create_confirmed_goal(client, due_days=30, weekly_minutes=360)
    tasks = goal_detail["tasks"]
    assert len(tasks) >= 2
    sv = goal_detail["goal"]["sourceVersion"]

    # Lock task[0] COMPLETED; make task[1] BLOCKED and 150m
    sv = _mark_task_completed(client, tasks[0]["taskId"], sv)
    patch = client.patch(
        f"/api/v1/tasks/{tasks[1]['taskId']}",
        json={"plannedMinutes": 150, "sourceVersion": sv},
        headers=headers(client),
    )
    assert patch.status_code == 200, patch.text
    _mark_task_blocked(client, tasks[1]["taskId"], patch.json()["sourceVersion"])

    owner_id = _user_id_by_email(client.app, owner_email)
    _seed_memory_and_skills(client.app, owner_id=owner_id, goal_public_id=goal_id)

    counts_before = _snapshot_goal_state(client.app, goal_id)
    completed_before = _snapshot_completed_tasks(client.app, goal_id)

    resp = client.post(
        "/api/v1/agent/missions",
        json={
            "instruction": "这个受阻任务一直卡住拖延，帮我拆成 5 分钟起步微步",
            "goalId": goal_id,
            "reasoningDepth": "balanced",
            "notifyWechat": False,
        },
        headers=headers(client),
    )
    assert resp.status_code == 200, resp.text
    body = resp.json()
    _assert_mission_base_contract(body, expected_intent="friction_break")

    micro_steps = body["microSteps"]
    assert len(micro_steps) == 3
    assert micro_steps[0]["plannedMinutes"] == 5

    counts_after_mission = _snapshot_goal_state(client.app, goal_id)
    assert counts_after_mission["revision"] == counts_before["revision"]
    assert counts_after_mission["tasks"] == counts_before["tasks"]
    assert counts_after_mission["proposals"] == counts_before["proposals"] + 1

    proposal_id = body["proposalId"]
    assert isinstance(proposal_id, str) and proposal_id
    proposal = client.get(f"/api/v1/proposals/{proposal_id}", headers=headers(client)).json()
    assert proposal["status"] == "PENDING_REVIEW"

    conf = confirm(client, proposal)
    assert conf.status_code == 200, conf.text
    counts_after_confirm = _snapshot_goal_state(client.app, goal_id)
    assert counts_after_confirm["revision"] == counts_before["revision"] + 1
    assert counts_after_confirm["tasks"] == counts_before["tasks"] + 3
    assert _snapshot_completed_tasks(client.app, goal_id) == completed_before


def test_missions_daily_brief_dream_review_and_ecosystem_sync(
    missions_client: tuple[TestClient, list[str]],
) -> None:
    client, emails = missions_client
    owner_email = register(client, emails, prefix="b1-mis-ro")
    with TestClient(client.app) as other_client:
        other_email = register(other_client, emails, prefix="b1-mis-ro-other")

    goal_id, goal_detail = _create_confirmed_goal(
        client,
        title="算法竞赛与系统性能提升",
        due_days=28,
        weekly_minutes=420,
    )
    first_task = goal_detail["tasks"][0]
    log_resp = client.post(
        f"/api/v1/tasks/{first_task['taskId']}/execution-logs",
        json={"actualMinutes": 75, "content": "完成核心动态规划模板与复杂度推导"},
        headers={**headers(client), "Idempotency-Key": str(uuid.uuid4())},
    )
    assert log_resp.status_code in (200, 201), log_resp.text

    owner_id = _user_id_by_email(client.app, owner_email)
    other_id = _user_id_by_email(client.app, other_email)
    seeded = _seed_memory_and_skills(
        client.app,
        owner_id=owner_id,
        goal_public_id=goal_id,
        other_id=other_id,
    )

    # Seed PendingTelemetryRecord for owner & other user (verify strict isolation)
    owner_telem_title = "提交 feat: 补齐异步求解器单测"
    other_telem_title = "他人私密提交_TELEMETRY_CROSS_USER_GUARD"
    with session_scope(client.app.state.session_factory) as session:
        if _table_exists(session, "pending_telemetry_records"):
            session.add_all(
                [
                    PendingTelemetryRecord(
                        user_id=owner_id,
                        source="github",
                        external_event_id=f"gh_evt_{uuid.uuid4().hex[:8]}",
                        title=owner_telem_title,
                        summary="新增 8 条单元测试用例",
                        observed_minutes=50,
                        payload={},
                        status="PENDING",
                    ),
                    PendingTelemetryRecord(
                        user_id=other_id,
                        source="github",
                        external_event_id=f"gh_oth_{uuid.uuid4().hex[:8]}",
                        title=other_telem_title,
                        summary="严禁泄露给其他用户",
                        observed_minutes=60,
                        payload={},
                        status="PENDING",
                    ),
                ]
            )
            session.commit()

    counts_before = _snapshot_goal_state(client.app, goal_id)

    # 1. daily_brief
    brief_resp = client.post(
        "/api/v1/agent/missions",
        json={"instruction": "给我一份今日简报，看看今天最先做什么以及本周剩余负荷"},
        headers=headers(client),
    )
    assert brief_resp.status_code == 200, brief_resp.text
    brief_body = brief_resp.json()
    _assert_mission_base_contract(brief_body, expected_intent="daily_brief")
    assert brief_body["proposalId"] is None
    assert _snapshot_goal_state(client.app, goal_id) == counts_before

    # 2. dream_review
    dream_resp = client.post(
        "/api/v1/agent/missions",
        json={"instruction": "帮我做一次夜间复盘与方法卡记忆整理"},
        headers=headers(client),
    )
    assert dream_resp.status_code == 200, dream_resp.text
    dream_body = dream_resp.json()
    _assert_mission_base_contract(dream_body, expected_intent="dream_review")
    assert dream_body["proposalId"] is None
    assert seeded["ownerMemoryId"] in {m["memoryId"] for m in dream_body["recalledMemories"]}
    assert _snapshot_goal_state(client.app, goal_id) == counts_before

    # 3. ecosystem_sync
    eco_resp = client.post(
        "/api/v1/agent/missions",
        json={"instruction": "帮我检查外部遥测收件箱和 GitHub 同步动态"},
        headers=headers(client),
    )
    assert eco_resp.status_code == 200, eco_resp.text
    eco_body = eco_resp.json()
    _assert_mission_base_contract(eco_body, expected_intent="ecosystem_sync")
    assert eco_body["proposalId"] is None
    # Must not auto-write execution_logs or mutate goal revision
    assert _snapshot_goal_state(client.app, goal_id) == counts_before
    # Must never leak other user's telemetry
    assert other_telem_title not in str(eco_body)


def test_missions_notify_wechat_writes_readable_chinese_summary(
    missions_client: tuple[TestClient, list[str]],
) -> None:
    client, emails = missions_client
    register(client, emails, prefix="b1-mis-wx")
    goal_id, _ = _create_confirmed_goal(client, title="微信通知简报验证目标")
    counts_before = _snapshot_goal_state(client.app, goal_id)

    resp = client.post(
        "/api/v1/agent/missions",
        json={
            "instruction": "生成今日执行简报，看看今天最先做什么",
            "goalId": goal_id,
            "notifyWechat": True,
        },
        headers=headers(client),
    )
    assert resp.status_code == 200, resp.text
    body = resp.json()
    _assert_mission_base_contract(body, expected_intent="daily_brief")
    assert _snapshot_goal_state(client.app, goal_id) == counts_before

    wx_status = client.get("/api/v1/channels/wechat/status", headers=headers(client))
    assert wx_status.status_code == 200, wx_status.text
    wx_body = wx_status.json()
    assert_no_jargon(wx_body)
    recent = wx_body.get("recentMessages", [])
    assert len(recent) >= 1, "notifyWechat=true should append a readable summary to WeChat feed"
    latest_text = recent[-1]["text"]
    assert any("\u4e00" <= ch <= "\u9fff" for ch in latest_text)
    assert_no_jargon(latest_text)


def test_missions_compound_replan_with_micro_steps_and_all_completed_friction_break(
    missions_client: tuple[TestClient, list[str]],
) -> None:
    """Verify compound replan+friction_break populates both proposalId & microSteps,
    and friction_break on an all-completed goal stays read-only with proposalId=None.
    """
    client, emails = missions_client
    register(client, emails, prefix="b1-mis-cmp")
    goal_id, goal_detail = _create_confirmed_goal(client, due_days=30, weekly_minutes=360)
    tasks = goal_detail["tasks"]
    assert len(tasks) >= 2
    sv = goal_detail["goal"]["sourceVersion"]

    patch = client.patch(
        f"/api/v1/tasks/{tasks[0]['taskId']}",
        json={"plannedMinutes": 105, "sourceVersion": sv},
        headers=headers(client),
    )
    assert patch.status_code == 200, patch.text
    sv = _mark_task_blocked(client, tasks[0]["taskId"], patch.json()["sourceVersion"])

    # Compound §7.4 flagship instruction: replan + 5-minute micro-step breakdown
    cmp_resp = client.post(
        "/api/v1/agent/missions",
        json={
            "instruction": "这周多了答辩任务，帮我结合历史习惯重新平衡排期并把卡住的任务拆出 5 分钟起步步",
            "goalId": goal_id,
            "reasoningDepth": "balanced",
        },
        headers=headers(client),
    )
    assert cmp_resp.status_code == 200, cmp_resp.text
    cmp_body = cmp_resp.json()
    _assert_mission_base_contract(cmp_body, expected_intent="replan")
    assert cmp_body["proposalId"] is not None
    assert len(cmp_body["microSteps"]) == 3
    assert cmp_body["microSteps"][0]["plannedMinutes"] == 5

    # Mark all tasks COMPLETED -> friction_break must stay read-only with proposalId=None
    for task in tasks:
        if task["status"] != "COMPLETED":
            sv = _mark_task_completed(client, task["taskId"], sv)
    counts_all_done = _snapshot_goal_state(client.app, goal_id)
    completed_all_done = _snapshot_completed_tasks(client.app, goal_id)

    all_done_resp = client.post(
        "/api/v1/agent/missions",
        json={
            "instruction": "任务卡住了帮我拆成 5 分钟起步微步",
            "goalId": goal_id,
        },
        headers=headers(client),
    )
    assert all_done_resp.status_code == 200, all_done_resp.text
    all_done_body = all_done_resp.json()
    _assert_mission_base_contract(all_done_body, expected_intent="friction_break")
    assert all_done_body["proposalId"] is None
    assert _snapshot_goal_state(client.app, goal_id) == counts_all_done
    assert _snapshot_completed_tasks(client.app, goal_id) == completed_all_done


def test_chat_readonly_queries_return_real_db_stats_and_never_false_block(
    missions_client: tuple[TestClient, list[str]],
) -> None:
    client, emails = missions_client
    register(client, emails, prefix="b1-chat-ro")
    goal_id, goal_detail = _create_confirmed_goal(
        client,
        title="研究生论文写作与实验交付",
        due_days=25,
        weekly_minutes=300,
    )
    tasks = goal_detail["tasks"]
    assert len(tasks) >= 2
    sv = goal_detail["goal"]["sourceVersion"]

    # Configure real due dates in current week & mark task[0] completed
    today = date.today()
    sv = _mark_task_completed(client, tasks[0]["taskId"], sv)
    patch = client.patch(
        f"/api/v1/tasks/{tasks[1]['taskId']}",
        json={
            "title": "完成第三章实验对比分析图表",
            "plannedMinutes": 90,
            "dueDate": today.isoformat(),
            "priority": "HIGH",
            "sourceVersion": sv,
        },
        headers=headers(client),
    )
    assert patch.status_code == 200, patch.text

    counts_before = _snapshot_goal_state(client.app, goal_id)

    queries = (
        "这周总负荷是多少",
        "今天最先做什么",
        "进度怎么样",
    )
    for query_text in queries:
        sess_resp = client.post(
            "/api/v1/agent-sessions",
            json={"goalId": goal_id},
            headers=headers(client),
        )
        assert sess_resp.status_code == 201, sess_resp.text
        session_id = sess_resp.json()["sessionId"]

        msg_resp = client.post(
            f"/api/v1/agent-sessions/{session_id}/messages",
            json={"role": "USER", "content": query_text},
            headers={**headers(client), "Idempotency-Key": str(uuid.uuid4())},
        )
        assert msg_resp.status_code == 201, msg_resp.text
        message_id = msg_resp.json()["message"]["messageId"]

        reply_resp = client.post(
            f"/api/v1/agent-sessions/{session_id}/messages/{message_id}/reply",
            headers=headers(client),
        )
        assert reply_resp.status_code == 200, reply_resp.text
        reply_body = reply_resp.json()
        assert_no_jargon(reply_body)

        content = reply_body["message"]["content"]
        payload = reply_body["message"].get("payload") or {}

        # Must NEVER falsely trigger high-risk interception or write action card
        for forbidden_block in ("已拦截高风险变更", "高风险拦截", "冲突卡", "模拟回复"):
            assert forbidden_block not in content, (
                f"Read-only query {query_text!r} triggered forbidden text {forbidden_block!r}: {content!r}"
            )
        assert payload.get("action") is None, (
            f"Read-only query {query_text!r} should not produce write action: {payload!r}"
        )

        # Must contain real DB statistics or real task names
        if "负荷" in query_text:
            assert any(ch.isdigit() for ch in content) and ("分钟" in content or "小时" in content)
        elif "最先" in query_text:
            assert "完成第三章实验对比分析图表" in content or any(
                t["title"] in content for t in tasks[1:]
            )
        elif "进度" in query_text:
            assert any(ch.isdigit() for ch in content)

    assert _snapshot_goal_state(client.app, goal_id) == counts_before


def test_planning_and_goal_draft_offline_chinese_extraction_no_fake_template(
    missions_client: tuple[TestClient, list[str]],
) -> None:
    client, emails = missions_client
    register(client, emails, prefix="b1-plan-zh")

    goal_resp = client.post(
        "/api/v1/goals",
        json={
            "title": "毕业设计中期冲刺",
            "description": "完成论文文献综述、后端异步接口联调与答辩PPT准备",
            "category": "学业",
            "priority": "HIGH",
            "dueDate": (date.today() + timedelta(days=30)).isoformat(),
            "weeklyAvailableMinutes": 600,
            "completionCriteria": "按期完成全部中期交付项",
        },
        headers=headers(client),
    )
    assert goal_resp.status_code == 201, goal_resp.text
    goal_id = goal_resp.json()["goalId"]

    intent_text = (
        "明天花90分钟完成毕业论文文献综述，"
        "后天用2小时联调后端异步接口，"
        "大后天半小时整理答辩PPT提纲"
    )
    attempt = client.post(
        f"/api/v1/goals/{goal_id}/planning-attempts",
        json={
            "clientRequestId": str(uuid.uuid4()),
            "mode": "INITIAL",
            "intent": intent_text,
        },
        headers=headers(client),
    )
    assert attempt.status_code == 201, attempt.text
    proposal_id = attempt.json()["proposalId"]
    assert proposal_id

    prop_resp = client.get(f"/api/v1/proposals/{proposal_id}", headers=headers(client))
    assert prop_resp.status_code == 200, prop_resp.text
    proposal = prop_resp.json()
    assert_no_jargon(proposal)

    task_diffs = [
        d for d in proposal["diffs"] if d["entityType"] == "TASK" and d["operation"] == "CREATE"
    ]
    assert len(task_diffs) >= 3, f"Expected >= 3 extracted tasks, got {task_diffs}"
    titles = [d["after"]["title"] for d in task_diffs]

    # Must NEVER degrade into the old 3-item hardcoded fake template
    for fake_title in FAKE_PLANNER_TEMPLATE_TITLES:
        assert fake_title not in titles, f"Degraded to fake template title {fake_title!r}: {titles}"

    # Must retain real task names, parsed dates, and parsed minutes
    today = date.today()
    joined_titles = " ".join(titles)
    assert "文献综述" in joined_titles
    assert "异步接口" in joined_titles
    assert "答辩PPT" in joined_titles or "PPT" in joined_titles

    minutes_set = {d["after"]["plannedMinutes"] for d in task_diffs}
    assert {90, 120, 30} <= minutes_set, f"Expected parsed minutes {{90, 120, 30}}, got {minutes_set}"

    dates_set = {d["after"]["dueDate"] for d in task_diffs}
    expected_dates = {
        (today + timedelta(days=1)).isoformat(),
        (today + timedelta(days=2)).isoformat(),
        (today + timedelta(days=3)).isoformat(),
    }
    assert expected_dates <= dates_set, f"Expected parsed dates {expected_dates}, got {dates_set}"

    # Also verify /api/v1/assistant/goal-draft offline extraction
    draft_resp = client.post(
        "/api/v1/assistant/goal-draft",
        json={"text": "我要在2027-06-20前完成分布式系统论文写作，每周投入6小时，优先级高"},
        headers=headers(client),
    )
    assert draft_resp.status_code == 200, draft_resp.text
    draft = draft_resp.json()
    assert_no_jargon(draft)
    assert draft["title"] and "分布式系统" in draft["title"]
    assert draft["dueDate"] == "2027-06-20"
    assert draft["weeklyAvailableMinutes"] == 360


def test_demo_seed_removes_prefix_and_is_idempotent(
    demo_enabled_client: tuple[TestClient, list[str]],
) -> None:
    client, emails = demo_enabled_client
    register(client, emails, prefix="b1-demo-seed")

    first = client.post("/api/v1/demo/seed", headers=headers(client))
    assert first.status_code in (200, 201), first.text
    assert_no_jargon(first.json())

    goals_1 = client.get("/api/v1/goals", headers=headers(client))
    assert goals_1.status_code == 200, goals_1.text
    raw_1 = goals_1.json()
    items_1 = raw_1["items"] if isinstance(raw_1, dict) else raw_1
    assert len(items_1) >= 3
    for g in items_1:
        assert not g["title"].startswith("演示 · "), f"Legacy prefix leaked: {g['title']!r}"
        assert "演示 · " not in g["title"]
    assert_no_jargon(raw_1)

    # Second seed call must be idempotent (no duplicate goals created)
    second = client.post("/api/v1/demo/seed", headers=headers(client))
    assert second.status_code in (200, 201), second.text
    assert_no_jargon(second.json())

    goals_2 = client.get("/api/v1/goals", headers=headers(client))
    assert goals_2.status_code == 200, goals_2.text
    raw_2 = goals_2.json()
    items_2 = raw_2["items"] if isinstance(raw_2, dict) else raw_2
    assert len(items_2) == len(items_1), (
        f"Demo seed is not idempotent: {len(items_1)} -> {len(items_2)}"
    )
    assert {g["title"] for g in items_2} == {g["title"] for g in items_1}


# ===========================================================================
# ROUND 2: Adversarial Security, Extreme Boundaries, & Jargon Cleanroom
# ===========================================================================


def test_cross_user_404_matrix_across_all_b1_and_b4_endpoints(
    missions_client: tuple[TestClient, list[str]],
) -> None:
    owner, emails = missions_client
    register(owner, emails, prefix="b1-sec-owner")
    goal_id, goal_detail = _create_confirmed_goal(owner, title="机密个人研发目标")
    task_id = goal_detail["tasks"][0]["taskId"]
    sv = goal_detail["goal"]["sourceVersion"]

    sess_resp = owner.post(
        "/api/v1/agent-sessions",
        json={"goalId": goal_id},
        headers=headers(owner),
    )
    assert sess_resp.status_code == 201, sess_resp.text
    owner_session_id = sess_resp.json()["sessionId"]

    with TestClient(owner.app) as intruder:
        register(intruder, emails, prefix="b1-sec-intruder")
        h = headers(intruder)

        # 1. missions with other user's goalId
        r_mission = intruder.post(
            "/api/v1/agent/missions",
            json={"instruction": "帮我重排这个目标", "goalId": goal_id},
            headers=h,
        )
        assert r_mission.status_code == 404, r_mission.text
        assert error_code(r_mission) == "RESOURCE_NOT_FOUND"

        # 2. simulate-pareto
        r_sim = intruder.post(
            f"/api/v1/goals/{goal_id}/simulate-pareto",
            json={"weeklyAvailableMinutes": 300},
            headers=h,
        )
        assert r_sim.status_code == 404, r_sim.text
        assert error_code(r_sim) == "RESOURCE_NOT_FOUND"

        # 3. from-simulation
        r_from_sim = intruder.post(
            f"/api/v1/goals/{goal_id}/proposals/from-simulation",
            json={
                "sourceVersion": sv,
                "variantKey": "balanced",
                "summary": "cross-user probe",
                "tasks": [],
            },
            headers=h,
        )
        assert r_from_sim.status_code == 404, r_from_sim.text
        assert error_code(r_from_sim) == "RESOURCE_NOT_FOUND"

        # 4. friction-break
        r_fb = intruder.post(
            f"/api/v1/tasks/{task_id}/friction-break",
            json={"reason": "cross-user probe", "createProposal": False},
            headers=h,
        )
        assert r_fb.status_code == 404, r_fb.text
        assert error_code(r_fb) == "RESOURCE_NOT_FOUND"

        # 5. voice-capture with other user's goalId
        r_voice = intruder.post(
            "/api/v1/benchmark/voice-capture",
            json={"transcript": "明天写两小时代码", "goalId": goal_id},
            headers=h,
        )
        assert r_voice.status_code == 404, r_voice.text
        assert error_code(r_voice) == "RESOURCE_NOT_FOUND"

        # 6. chat (creating session on other's goal & appending to other's session)
        r_chat_goal = intruder.post(
            "/api/v1/agent-sessions",
            json={"goalId": goal_id},
            headers=h,
        )
        assert r_chat_goal.status_code == 404, r_chat_goal.text
        assert error_code(r_chat_goal) == "RESOURCE_NOT_FOUND"

        r_chat_msg = intruder.post(
            f"/api/v1/agent-sessions/{owner_session_id}/messages",
            json={"role": "USER", "content": "越权探测"},
            headers={**h, "Idempotency-Key": str(uuid.uuid4())},
        )
        assert r_chat_msg.status_code == 404, r_chat_msg.text
        assert error_code(r_chat_msg) == "RESOURCE_NOT_FOUND"

        # 7. planning
        r_plan = intruder.post(
            f"/api/v1/goals/{goal_id}/planning-attempts",
            json={"clientRequestId": str(uuid.uuid4()), "mode": "ADJUSTMENT"},
            headers=h,
        )
        assert r_plan.status_code == 404, r_plan.text
        assert error_code(r_plan) == "RESOURCE_NOT_FOUND"


def test_completed_task_immutability_across_all_write_flows(
    missions_client: tuple[TestClient, list[str]],
) -> None:
    """Verify COMPLETED tasks & their execution logs are 100% immutable across:
    1) missions(replan) -> confirm
    2) missions(friction_break) -> confirm
    3) from-simulation (tampered payload) -> confirm
    """
    client, emails = missions_client
    register(client, emails, prefix="b1-imm")
    goal_id, goal_detail = _create_confirmed_goal(client, due_days=40, weekly_minutes=420)
    tasks = goal_detail["tasks"]
    assert len(tasks) >= 2
    sv = goal_detail["goal"]["sourceVersion"]

    # Record log and mark task[0] COMPLETED
    log_resp = client.post(
        f"/api/v1/tasks/{tasks[0]['taskId']}/execution-logs",
        json={"actualMinutes": 65, "content": "已完成不可变校验基线日志"},
        headers={**headers(client), "Idempotency-Key": str(uuid.uuid4())},
    )
    assert log_resp.status_code in (200, 201), log_resp.text
    sv = _mark_task_completed(client, tasks[0]["taskId"], log_resp.json()["sourceVersion"])

    # Make task[1] heavy & BLOCKED for friction-break
    patch = client.patch(
        f"/api/v1/tasks/{tasks[1]['taskId']}",
        json={"plannedMinutes": 150, "sourceVersion": sv},
        headers=headers(client),
    )
    assert patch.status_code == 200, patch.text
    _mark_task_blocked(client, tasks[1]["taskId"], patch.json()["sourceVersion"])

    golden_completed = _snapshot_completed_tasks(client.app, goal_id)
    assert len(golden_completed) == 1

    # Flow 1: missions(replan) -> confirm
    r1 = client.post(
        "/api/v1/agent/missions",
        json={"instruction": "重新平衡本周排期", "goalId": goal_id},
        headers=headers(client),
    )
    assert r1.status_code == 200, r1.text
    p1_id = r1.json()["proposalId"]
    if p1_id:
        p1 = client.get(f"/api/v1/proposals/{p1_id}", headers=headers(client)).json()
        assert confirm(client, p1).status_code == 200
    assert _snapshot_completed_tasks(client.app, goal_id) == golden_completed

    # Flow 2: missions(friction_break) -> confirm
    r2 = client.post(
        "/api/v1/agent/missions",
        json={"instruction": "受阻任务卡住了帮我拆解成5分钟微步", "goalId": goal_id},
        headers=headers(client),
    )
    assert r2.status_code == 200, r2.text
    p2_id = r2.json()["proposalId"]
    assert p2_id
    p2 = client.get(f"/api/v1/proposals/{p2_id}", headers=headers(client)).json()
    assert confirm(client, p2).status_code == 200
    assert _snapshot_completed_tasks(client.app, goal_id) == golden_completed

    # Flow 3A: from-simulation attempting DELETE on COMPLETED task -> rejected 422
    latest_detail = detail(client, goal_id)
    latest_sv = latest_detail["goal"]["sourceVersion"]
    sim_resp = client.post(
        f"/api/v1/goals/{goal_id}/simulate-pareto",
        json={"weeklyAvailableMinutes": 420, "dailyCapMinutes": 180},
        headers=headers(client),
    )
    assert sim_resp.status_code == 200, sim_resp.text
    balanced = next(v for v in sim_resp.json()["variants"] if v["key"] == "balanced")

    delete_tampered = []
    for item in balanced["tasks"]:
        row = dict(item)
        if row["taskId"] == tasks[0]["taskId"]:
            row["operation"] = "DELETE"
            row["lockedKeep"] = False
        delete_tampered.append(row)

    fs_del_resp = client.post(
        f"/api/v1/goals/{goal_id}/proposals/from-simulation",
        json={
            "sourceVersion": latest_sv,
            "variantKey": "balanced",
            "summary": "拒绝删除已完成任务",
            "tasks": delete_tampered,
        },
        headers=headers(client),
    )
    assert fs_del_resp.status_code == 422, fs_del_resp.text
    assert _snapshot_completed_tasks(client.app, goal_id) == golden_completed

    # Flow 3B: from-simulation attempting UPDATE on COMPLETED task -> server forces KEEP -> confirm
    update_tampered = []
    for item in balanced["tasks"]:
        row = dict(item)
        if row["taskId"] == tasks[0]["taskId"]:
            row["operation"] = "UPDATE"
            row["lockedKeep"] = False
            row["title"] = "恶意篡改已完成任务"
            row["newMinutes"] = 999
            row["newDueDate"] = (date.today() + timedelta(days=50)).isoformat()
        elif row["taskId"] == tasks[1]["taskId"]:
            row["operation"] = "UPDATE"
            row["newDueDate"] = (date.today() + timedelta(days=20)).isoformat()
        update_tampered.append(row)

    fs_resp = client.post(
        f"/api/v1/goals/{goal_id}/proposals/from-simulation",
        json={
            "sourceVersion": latest_sv,
            "variantKey": "balanced",
            "summary": "不可变防篡改压测确认",
            "tasks": update_tampered,
        },
        headers=headers(client),
    )
    assert fs_resp.status_code == 201, fs_resp.text
    p3 = fs_resp.json()
    assert_no_jargon(p3)
    completed_p3_diffs = [
        d for d in p3["diffs"] if d["entityType"] == "TASK" and d["targetId"] == tasks[0]["taskId"]
    ]
    assert len(completed_p3_diffs) == 1 and completed_p3_diffs[0]["operation"] == "KEEP"
    assert confirm(client, p3).status_code == 200
    assert _snapshot_completed_tasks(client.app, goal_id) == golden_completed


def test_extreme_boundaries_empty_user_and_single_day_overload_mus(
    missions_client: tuple[TestClient, list[str]],
) -> None:
    client, emails = missions_client
    register(client, emails, prefix="b1-extreme")

    # 1. Empty goal repo user: all 5 mission intents + general chat must succeed gracefully
    for instruction, expected_intent in (
        ("帮我看看今日简报", "daily_brief"),
        ("帮我重新平衡本周排期", "replan"),
        ("帮我拆解卡住的任务", "friction_break"),
        ("帮我做夜间复盘总结", "dream_review"),
        ("帮我检查外部遥测收件箱同步", "ecosystem_sync"),
    ):
        resp = client.post(
            "/api/v1/agent/missions",
            json={"instruction": instruction},
            headers=headers(client),
        )
        assert resp.status_code == 200, f"Empty-repo failed for {expected_intent}: {resp.text}"
        body = resp.json()
        _assert_strict_camel_case(body)
        assert_no_jargon(body)
        assert body["proposalId"] is None

    # Empty user general chat
    sess_resp = client.post("/api/v1/agent-sessions", json={}, headers=headers(client))
    assert sess_resp.status_code == 201, sess_resp.text
    sid = sess_resp.json()["sessionId"]
    msg_resp = client.post(
        f"/api/v1/agent-sessions/{sid}/messages",
        json={"role": "USER", "content": "这周总负荷是多少"},
        headers={**headers(client), "Idempotency-Key": str(uuid.uuid4())},
    )
    assert msg_resp.status_code == 201, msg_resp.text
    rep = client.post(
        f"/api/v1/agent-sessions/{sid}/messages/{msg_resp.json()['message']['messageId']}/reply",
        headers=headers(client),
    )
    assert rep.status_code == 200, rep.text
    assert_no_jargon(rep.json())
    assert "已拦截高风险变更" not in rep.json()["message"]["content"]

    # 2. Single-day extreme overload -> INFEASIBLE + MUS without crash
    goal_id, goal_detail = _create_confirmed_goal(client, due_days=10, weekly_minutes=60)
    sv = goal_detail["goal"]["sourceVersion"]
    tomorrow = (date.today() + timedelta(days=1)).isoformat()
    for t in goal_detail["tasks"]:
        patch = client.patch(
            f"/api/v1/tasks/{t['taskId']}",
            json={"plannedMinutes": 180, "dueDate": tomorrow, "sourceVersion": sv},
            headers=headers(client),
        )
        assert patch.status_code == 200, patch.text
        sv = patch.json()["sourceVersion"]

    sim_inf = client.post(
        f"/api/v1/goals/{goal_id}/simulate-pareto",
        json={
            "weeklyAvailableMinutes": 60,
            "dailyCapMinutes": 30,
            "applyCognitiveCalibration": False,
        },
        headers=headers(client),
    )
    assert sim_inf.status_code == 200, sim_inf.text
    sim_body = sim_inf.json()
    assert_no_jargon(sim_body)
    assert sim_body["solverStatus"] == "INFEASIBLE"
    assert sim_body["conflict"] is not None and sim_body["conflict"]["coreSize"] >= 1

    # Mission replan under extreme single-day overload must also degrade cleanly without 500
    mis_inf = client.post(
        "/api/v1/agent/missions",
        json={"instruction": "帮我重新平衡排期", "goalId": goal_id},
        headers=headers(client),
    )
    assert mis_inf.status_code == 200, mis_inf.text
    assert_no_jargon(mis_inf.json())


# ===========================================================================
# ROUND 3: 55-Task Heavy Load Performance Stress Test
# ===========================================================================


def test_missions_replan_55_tasks_stress_latency_and_completed_lock(
    missions_client: tuple[TestClient, list[str]],
) -> None:
    """55-task multi-stage stress test (10 COMPLETED + dependency chains) on missions(replan)."""
    client, emails = missions_client
    owner_email = register(client, emails, prefix="b1-stress-mis")
    goal_id, completed_ids = _seed_heavy_55_task_goal(client, owner_email=owner_email)

    counts_before = _snapshot_goal_state(client.app, goal_id)
    completed_before = _snapshot_completed_tasks(client.app, goal_id)
    assert counts_before["tasks"] == 55
    assert len(completed_before) == 10

    t0 = time.perf_counter()
    resp = client.post(
        "/api/v1/agent/missions",
        json={
            "instruction": "这周新增答辩演练，请结合所有任务重新平衡排期",
            "goalId": goal_id,
            "reasoningDepth": "balanced",
            "notifyWechat": False,
        },
        headers=headers(client),
    )
    elapsed_ms = int((time.perf_counter() - t0) * 1000)

    assert resp.status_code == 200, resp.text
    body = resp.json()
    _assert_mission_base_contract(body, expected_intent="replan")
    assert elapsed_ms < 4000, f"55-task missions(replan) exceeded 4000ms budget: {elapsed_ms}ms"

    # Zero direct mutation to goals.revision / tasks
    counts_after = _snapshot_goal_state(client.app, goal_id)
    assert counts_after["revision"] == counts_before["revision"]
    assert counts_after["tasks"] == 55

    # Proposal must strictly lock all 10 COMPLETED tasks to KEEP
    proposal_id = body["proposalId"]
    assert isinstance(proposal_id, str) and proposal_id
    proposal = client.get(f"/api/v1/proposals/{proposal_id}", headers=headers(client)).json()
    assert_no_jargon(proposal)
    assert proposal["status"] == "PENDING_REVIEW"

    diffs_by_target = {
        d["targetId"]: d["operation"]
        for d in proposal["diffs"]
        if d["entityType"] == "TASK" and d.get("targetId")
    }
    for cid in completed_ids:
        assert diffs_by_target.get(cid) == "KEEP", (
            f"COMPLETED task {cid} not locked KEEP in 55-task mission proposal"
        )

    print(f"[STRESS] missions(replan) 55 tasks: elapsed_ms={elapsed_ms}ms, mission_durationMs={body['durationMs']}ms")
