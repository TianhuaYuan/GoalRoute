"""B2 tests for Plan Time Machine & 3-Way Rebase Preview (§3.4)."""

from __future__ import annotations

import uuid

from fastapi.testclient import TestClient

from app.core.config import Settings
from app.main import create_app
from tests.api._support import (
    commands_from_diffs,
    confirm,
    create_goal,
    create_proposal,
    detail,
    headers,
    register,
    require_database,
)
from tests.test_b2_calendar_global import _cleanup_b2_and_accounts


def _seed_initial_plan(client: TestClient) -> tuple[str, dict]:
    goal = create_goal(client, title="时间旅行测试目标")
    goal_id = goal["goalId"]
    prop = create_proposal(client, goal_id, mode="INITIAL")
    conf = confirm(client, prop)
    assert conf.status_code == 200, conf.text
    return goal_id, detail(client, goal_id)


def test_timeline_snapshot_and_rollback_locks_completed_and_preserves_logs() -> None:
    require_database()
    app = create_app(Settings.from_env())
    emails: list[str] = []
    try:
        with TestClient(app) as client_a, TestClient(app) as client_b:
            register(client_a, emails, prefix="b2-tl-a")
            register(client_b, emails, prefix="b2-tl-b")

            goal_id, snap_after_init = _seed_initial_plan(client_a)
            base_rev_str = snap_after_init["goal"]["sourceVersion"]
            base_rev = int(base_rev_str.removeprefix("sv-"))
            tasks = snap_after_init["tasks"]
            assert len(tasks) >= 2
            task_to_complete = tasks[0]
            task_to_mutate = tasks[1]
            orig_mutated_title = task_to_mutate["title"]

            # 1) Transition task_to_complete: TODO -> IN_PROGRESS -> COMPLETED, and log execution
            p1 = client_a.patch(
                f"/api/v1/tasks/{task_to_complete['taskId']}",
                json={"sourceVersion": base_rev_str, "status": "IN_PROGRESS"},
                headers=headers(client_a),
            )
            assert p1.status_code == 200, p1.text
            sv = p1.json()["sourceVersion"]

            log_resp = client_a.post(
                f"/api/v1/tasks/{task_to_complete['taskId']}/execution-logs",
                json={"actualMinutes": 45, "content": "完成了核心实现并验证通过"},
                headers={**headers(client_a), "Idempotency-Key": str(uuid.uuid4())},
            )
            assert log_resp.status_code == 201, log_resp.text
            log_id = log_resp.json()["log"]["logId"]
            sv = log_resp.json()["sourceVersion"]

            p2 = client_a.patch(
                f"/api/v1/tasks/{task_to_complete['taskId']}",
                json={"sourceVersion": sv, "status": "COMPLETED"},
                headers=headers(client_a),
            )
            assert p2.status_code == 200, p2.text
            sv = p2.json()["sourceVersion"]

            # 2) Mutate second task's title
            p3 = client_a.patch(
                f"/api/v1/tasks/{task_to_mutate['taskId']}",
                json={"sourceVersion": sv, "title": "被后续改歪的任务标题"},
                headers=headers(client_a),
            )
            assert p3.status_code == 200, p3.text
            latest_sv = p3.json()["sourceVersion"]

            # 3) GET /goals/{goalId}/timeline -> ascending frames
            tl_resp = client_a.get(f"/api/v1/goals/{goal_id}/timeline")
            assert tl_resp.status_code == 200, tl_resp.text
            tl = tl_resp.json()
            assert tl["goalId"] == goal_id
            assert tl["currentVersion"] == latest_sv
            revisions = [f["revision"] for f in tl["frames"]]
            assert revisions == sorted(revisions)
            assert base_rev in revisions
            assert all(
                {"revision", "sourceVersion", "actor", "label", "summary", "changedCount", "createdAt"}.issubset(
                    frame.keys()
                )
                for frame in tl["frames"]
            )

            # 4) GET /goals/{goalId}/timeline/{base_rev} -> read-only historical snapshot
            snap_resp = client_a.get(f"/api/v1/goals/{goal_id}/timeline/{base_rev}")
            assert snap_resp.status_code == 200, snap_resp.text
            hist = snap_resp.json()
            assert hist["goalId"] == goal_id
            assert hist["revision"] == base_rev
            assert hist["sourceVersion"] == base_rev_str
            hist_tasks = {t["taskId"]: t for t in hist["tasks"]}
            assert hist_tasks[task_to_complete["taskId"]]["status"] == "TODO"
            assert hist_tasks[task_to_mutate["taskId"]]["title"] == orig_mutated_title

            # Verify zero DB writes occurred from reading snapshot
            live_after_read = detail(client_a, goal_id)
            assert live_after_read["goal"]["sourceVersion"] == latest_sv

            # Out-of-range revisions -> 404
            assert client_a.get(f"/api/v1/goals/{goal_id}/timeline/0").status_code == 404
            assert client_a.get(f"/api/v1/goals/{goal_id}/timeline/999").status_code == 404

            # Cross-user 404 isolation
            assert client_b.get(f"/api/v1/goals/{goal_id}/timeline").status_code == 404
            assert client_b.get(f"/api/v1/goals/{goal_id}/timeline/{base_rev}").status_code == 404
            assert (
                client_b.post(
                    f"/api/v1/goals/{goal_id}/timeline/{base_rev}/rollback-proposal",
                    headers=headers(client_b),
                ).status_code
                == 404
            )

            # 5) POST /goals/{goalId}/timeline/{base_rev}/rollback-proposal -> PENDING_REVIEW
            rb_resp = client_a.post(
                f"/api/v1/goals/{goal_id}/timeline/{base_rev}/rollback-proposal",
                json={"reason": "回滚到初始版本"},
                headers=headers(client_a),
            )
            assert rb_resp.status_code == 201, rb_resp.text
            rb_prop = rb_resp.json()
            assert rb_prop["status"] == "PENDING_REVIEW"
            assert rb_prop["sourceVersion"] == latest_sv

            # CRITICAL SAFETY INVARIANT: COMPLETED task MUST be locked as KEEP
            diffs_by_target = {
                d["targetId"]: d for d in rb_prop["diffs"] if d.get("targetId") is not None
            }
            assert diffs_by_target[task_to_complete["taskId"]]["operation"] == "KEEP"
            assert diffs_by_target[task_to_mutate["taskId"]]["operation"] == "UPDATE"
            assert diffs_by_target[task_to_mutate["taskId"]]["after"]["title"] == orig_mutated_title

            # Confirm rollback proposal through standard Confirm Apply
            rb_confirm = confirm(client_a, rb_prop)
            assert rb_confirm.status_code == 200, rb_confirm.text

            after_rb = detail(client_a, goal_id)
            after_tasks = {t["taskId"]: t for t in after_rb["tasks"]}
            # COMPLETED task remains COMPLETED; mutated task reverted to original title
            assert after_tasks[task_to_complete["taskId"]]["status"] == "COMPLETED"
            assert after_tasks[task_to_mutate["taskId"]]["title"] == orig_mutated_title

            # All execution_logs are strictly preserved
            logs_after = client_a.get(
                f"/api/v1/tasks/{task_to_complete['taskId']}/execution-logs"
            )
            assert logs_after.status_code == 200
            assert any(item["logId"] == log_id for item in logs_after.json()["items"])
    finally:
        _cleanup_b2_and_accounts(app, emails)


def test_rebase_preview_separates_auto_applicable_and_field_conflicts() -> None:
    require_database()
    app = create_app(Settings.from_env())
    emails: list[str] = []
    try:
        with TestClient(app) as client_a, TestClient(app) as client_b:
            register(client_a, emails, prefix="b2-rb-a")
            register(client_b, emails, prefix="b2-rb-b")

            goal_id, snap = _seed_initial_plan(client_a)
            base_sv = snap["goal"]["sourceVersion"]
            tasks = snap["tasks"]
            assert len(tasks) >= 2
            task_conflict = tasks[0]
            task_clean = tasks[1]

            # Create an ADJUSTMENT proposal at base_sv
            prop = create_proposal(client_a, goal_id, mode="ADJUSTMENT")
            assert prop["sourceVersion"] == base_sv

            # Edit proposal commands so both task_conflict and task_clean have explicit UPDATEs
            edited_commands = commands_from_diffs(prop)
            for cmd in edited_commands:
                if cmd.get("targetId") == task_conflict["taskId"] and cmd["operation"] in (
                    "UPDATE",
                    "KEEP",
                ):
                    cmd["operation"] = "UPDATE"
                    cmd["after"] = {
                        "title": "提案改名-冲突项",
                        "stageRef": task_conflict["stageId"],
                        "parentTaskRef": task_conflict["parentTaskId"],
                        "status": task_conflict["status"],
                        "dueDate": task_conflict["dueDate"],
                        "priority": task_conflict["priority"],
                        "plannedMinutes": task_conflict["plannedMinutes"],
                        "completionCriteria": task_conflict["completionCriteria"],
                    }
                elif cmd.get("targetId") == task_clean["taskId"] and cmd["operation"] in (
                    "UPDATE",
                    "KEEP",
                ):
                    cmd["operation"] = "UPDATE"
                    cmd["after"] = {
                        "title": "提案改名-无冲突可自动合并",
                        "stageRef": task_clean["stageId"],
                        "parentTaskRef": task_clean["parentTaskId"],
                        "status": task_clean["status"],
                        "dueDate": task_clean["dueDate"],
                        "priority": task_clean["priority"],
                        "plannedMinutes": task_clean["plannedMinutes"],
                        "completionCriteria": task_clean["completionCriteria"],
                    }

            put_resp = client_a.put(
                f"/api/v1/proposals/{prop['proposalId']}",
                json={
                    "proposalRevision": prop["proposalRevision"],
                    "summary": "调整两项任务标题",
                    "commands": edited_commands,
                },
                headers=headers(client_a),
            )
            assert put_resp.status_code == 200, put_resp.text
            prop = put_resp.json()

            # Concurrently advance live goal on task_conflict (change title + status)
            patch_resp = client_a.patch(
                f"/api/v1/tasks/{task_conflict['taskId']}",
                json={
                    "sourceVersion": base_sv,
                    "title": "用户手动改名-造成冲突",
                    "status": "IN_PROGRESS",
                },
                headers=headers(client_a),
            )
            assert patch_resp.status_code == 200, patch_resp.text
            current_sv = patch_resp.json()["sourceVersion"]

            # Confirming stale proposal returns 409 SOURCE_VERSION_CONFLICT
            stale_confirm = confirm(client_a, prop)
            assert stale_confirm.status_code == 409
            assert stale_confirm.json()["error"]["code"] == "SOURCE_VERSION_CONFLICT"

            # GET /proposals/{proposalId}/rebase-preview separates autoApplicable vs conflicts
            preview_resp = client_a.get(
                f"/api/v1/proposals/{prop['proposalId']}/rebase-preview"
            )
            assert preview_resp.status_code == 200, preview_resp.text
            preview = preview_resp.json()
            assert preview["proposalId"] == prop["proposalId"]
            assert preview["baseVersion"] == base_sv
            assert preview["currentVersion"] == current_sv

            # task_clean's title update has no concurrent edit -> autoApplicable
            assert any(
                item["taskId"] == task_clean["taskId"]
                and item["field"] == "title"
                and item["proposalValue"] == "提案改名-无冲突可自动合并"
                for item in preview["autoApplicable"]
            )

            # task_conflict's title was modified in both live and proposal -> conflicts
            assert any(
                c["taskId"] == task_conflict["taskId"]
                and c["field"] == "title"
                and c["baseValue"] == task_conflict["title"]
                and c["currentValue"] == "用户手动改名-造成冲突"
                and c["proposalValue"] == "提案改名-冲突项"
                for c in preview["conflicts"]
            )

            # Cross-user 404 isolation
            cross_preview = client_b.get(
                f"/api/v1/proposals/{prop['proposalId']}/rebase-preview"
            )
            assert cross_preview.status_code == 404
            assert cross_preview.json()["error"]["code"] == "RESOURCE_NOT_FOUND"
    finally:
        _cleanup_b2_and_accounts(app, emails)
