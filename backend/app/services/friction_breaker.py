"""防拖延 5 分钟微步粉碎机 / 受阻一键细化服务（GoalRoute 2.0 B1）。

严格对齐共享契约 §3.3 ``POST /api/v1/tasks/{taskId}/friction-break``：
- 归属校验：任务不存在或所属目标不属于当前用户，一律抛出 ``404 RESOURCE_NOT_FOUND``；
- ``COMPLETED -> KEEP`` 不变量：严禁对已完成任务生成改写/拆解写命令；
- 针对任意未完成任务（尤其是 ``BLOCKED`` 或 ``plannedMinutes >= 90``），确定性生成
  3 条高质量中文微步：固定包含 1 条 5 分钟零阻力启动微步（``plannedMinutes == 5``）
  + 2 条渐进微步，并输出精准 ``diagnosis``；
- 当 ``create_proposal=True`` 时，遵循 Proposal 先审后写规范（经 ``evaluate_commands`` 校验），
  将微步作为 ``CREATE`` 任务命令写入所属 Stage 创建 ``Proposal(status="PENDING_REVIEW")``，
  绝不直接修改 ``tasks`` 表或推进 ``goals.revision``。
"""

from __future__ import annotations

import hashlib
import json
from datetime import UTC, date, datetime, timedelta
from typing import Any
from uuid import uuid4

from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.errors import ApiError
from app.core.timezone import USER_TIMEZONE
from app.models.entities import ExecutionLog, Goal, PlanningAttempt, Proposal, Stage, Task
from app.services.planning import (
    _weekly_load_map,
    capture_source,
    evaluate_commands,
    normalize_commands,
)
from app.services.planning_quality.buddy_injection_guard import neutralize_injection_attempts

TASK_NOT_FOUND_MSG = "The task does not exist."
COMPLETED_TASK_BLOCKED_MSG = "已完成的任务受 COMPLETED -> KEEP 不变量保护，不可拆解或生成改写提案。"

_DEV_KEYWORDS = (
    "函数",
    "闭包",
    "代码",
    "测试",
    "单测",
    "bug",
    "接口",
    "api",
    "python",
    "sql",
    "算法",
    "前端",
    "后端",
    "脚本",
    "demo",
    "调试",
    "报错",
    "跑通",
    "部署",
    "联调",
    "重构",
    "模块",
)
_WRITING_KEYWORDS = (
    "文档",
    "论文",
    "报告",
    "方案",
    "设计",
    "ppt",
    "总结",
    "笔记",
    "文章",
    "提纲",
    "架构",
    "大纲",
    "综述",
    "开题",
)
_LEARNING_KEYWORDS = (
    "学习",
    "复习",
    "阅读",
    "背诵",
    "刷题",
    "课程",
    "章节",
    "练习",
    "英语",
    "单词",
    "面试",
    "教材",
    "真题",
    "笔记",
)


class FrictionBreakRequest(BaseModel):
    """``POST /api/v1/tasks/{taskId}/friction-break`` 请求体（strict camelCase）。"""

    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    reason: str | None = Field(default=None, max_length=1000)
    createProposal: bool = True


class FrictionMicroStep(BaseModel):
    """单条微步拆解结果（strict camelCase）。"""

    model_config = ConfigDict(extra="forbid")

    title: str = Field(min_length=1, max_length=200)
    plannedMinutes: int = Field(ge=1, le=240)
    completionCriteria: str = Field(min_length=1, max_length=2000)


class FrictionBreakResponse(BaseModel):
    """``POST /api/v1/tasks/{taskId}/friction-break`` 响应体（strict camelCase）。"""

    model_config = ConfigDict(extra="forbid")

    taskId: str
    goalId: str
    diagnosis: str
    microSteps: list[FrictionMicroStep]
    proposalId: str | None = None


def _clip(text: str, limit: int) -> str:
    cleaned = text.strip()
    if len(cleaned) <= limit:
        return cleaned
    return cleaned[: max(1, limit - 1)].rstrip() + "…"


def _detect_domain(text: str) -> str:
    lowered = text.lower()
    if any(kw in lowered for kw in _DEV_KEYWORDS):
        return "dev"
    if any(kw in lowered for kw in _WRITING_KEYWORDS):
        return "writing"
    if any(kw in lowered for kw in _LEARNING_KEYWORDS):
        return "learning"
    return "general"


def _compute_progressive_minutes(planned_minutes: int) -> tuple[int, int, int]:
    """固定第 1 步为 5 分钟零阻力启动步，后 2 步按原任务体量渐进递增。"""
    step1 = 5
    if planned_minutes >= 120:
        return step1, 20, 35
    if planned_minutes >= 60:
        return step1, 15, 30
    if planned_minutes > 0:
        step2 = max(10, min(20, planned_minutes // 3 or 10))
        step3 = max(step2 + 5, min(35, (planned_minutes * 2) // 3 or 20))
        return step1, step2, step3
    return step1, 15, 25


def _build_diagnosis(
    *,
    task_title: str,
    task_status: str,
    planned_minutes: int,
    effective_reason: str | None,
) -> str:
    reason_snippet = _clip(effective_reason, 80) if effective_reason else None
    if task_status == "BLOCKED" and planned_minutes >= 90:
        if reason_snippet:
            return (
                f"任务「{_clip(task_title, 28)}」体量 {planned_minutes}m 且已受阻"
                f"（卡点：{reason_snippet}），启动摩擦偏高，建议先拆出 5 分钟零阻力启动步破冰。"
            )
        return (
            f"任务「{_clip(task_title, 28)}」体量 {planned_minutes}m 且已受阻，"
            "建议先拆出 5 分钟零阻力启动步并分两步渐进验证。"
        )
    if task_status == "BLOCKED":
        if reason_snippet:
            return (
                f"任务当前受阻（卡点：{reason_snippet}），建议先用 5 分钟建立最小复现入口，"
                "再分 2 条渐进微步解除阻塞。"
            )
        return "任务当前处于受阻状态，建议先拆出 5 分钟零阻力启动步建立最小突破口。"
    if planned_minutes >= 90:
        reason_part = f"并结合反馈「{reason_snippet}」" if reason_snippet else ""
        return (
            f"任务体量达 {planned_minutes}m（超过 90 分钟高摩擦阈值），易引发启动拖延；"
            f"已{reason_part}拆出 1 条 5 分钟零阻力启动步 + 2 条渐进微步。"
        )
    if reason_snippet:
        return (
            f"结合当前卡点「{reason_snippet}」，已将任务拆解为 1 条 5 分钟零阻力启动步"
            "与 2 条渐进微步，降低动手阻力。"
        )
    return "已将任务拆解为 1 条 5 分钟零阻力启动微步与 2 条渐进微步，帮助快速进入执行心流。"


def generate_micro_steps(
    *,
    task_title: str,
    task_status: str,
    planned_minutes: int,
    completion_criteria: str | None = None,
    goal_title: str | None = None,
    goal_category: str | None = None,
    reason: str | None = None,
) -> tuple[str, list[FrictionMicroStep]]:
    """纯函数：确定性生成中文诊断文案与 3 条微步（首条恒为 5 分钟零阻力启动步）。"""
    safe_reason = neutralize_injection_attempts(reason).strip() if reason else None
    safe_title = neutralize_injection_attempts(task_title).strip() or "当前任务"
    short_title = _clip(safe_title, 26)
    focus = _clip(safe_reason, 24) if safe_reason else short_title

    domain = _detect_domain(
        " ".join(
            part
            for part in (safe_title, safe_reason or "", goal_title or "", goal_category or "")
            if part
        )
    )
    m1, m2, m3 = _compute_progressive_minutes(planned_minutes)
    criteria_hint = _clip(completion_criteria or "", 48)

    if domain == "dev":
        steps = [
            FrictionMicroStep(
                title=_clip(f"新建最小复现草稿并写出「{focus}」首个可运行入口", 180),
                plannedMinutes=m1,
                completionCriteria="最小脚本或模块文件已创建并可被正常导入或启动，零环境阻塞",
            ),
            FrictionMicroStep(
                title=_clip(f"针对「{focus}」补全最小核心逻辑并打印验证输出", 180),
                plannedMinutes=m2,
                completionCriteria="终端或运行结果输出符合预期，已定位并打通关键卡点",
            ),
            FrictionMicroStep(
                title=_clip(f"将验证通过的片段合入「{short_title}」并跑通 1 条验收检查", 180),
                plannedMinutes=m3,
                completionCriteria=(
                    f"主流程衔接通过并满足核心检查（{criteria_hint}）"
                    if criteria_hint
                    else "主流程合入无报错，至少 1 条核心单测或验收检查通过"
                ),
            ),
        ]
    elif domain == "writing":
        steps = [
            FrictionMicroStep(
                title=_clip(f"打开文档并写出「{short_title}」的 3 条核心小标题骨架", 180),
                plannedMinutes=m1,
                completionCriteria="文档已保存且包含 3 条结构清晰的小标题，消除空白页阻力",
            ),
            FrictionMicroStep(
                title=_clip(f"围绕「{focus}」补全首段要点与 1 组支撑论据或案例", 180),
                plannedMinutes=m2,
                completionCriteria="完成首节可阅读草稿，直接回应核心卡点问题",
            ),
            FrictionMicroStep(
                title=_clip(f"串联关键段落并按目标标准自检「{short_title}」草稿", 180),
                plannedMinutes=m3,
                completionCriteria=(
                    f"形成完整可审阅草稿并核对完成标准（{criteria_hint}）"
                    if criteria_hint
                    else "产出完整可审阅版本并完成 1 轮结构与措辞自检"
                ),
            ),
        ]
    elif domain == "learning":
        steps = [
            FrictionMicroStep(
                title=_clip(f"打开资料定位「{focus}」并抄写 3 个核心概念或题干", 180),
                plannedMinutes=m1,
                completionCriteria="已完成资料定位并记下 3 条关键要点，顺利进入专注状态",
            ),
            FrictionMicroStep(
                title=_clip(f"不看答案独立演练「{focus}」的 1 个最简例题并核对差异", 180),
                plannedMinutes=m2,
                completionCriteria="完成至少 1 道核心例题或 1 节独立复述，并标出薄弱点",
            ),
            FrictionMicroStep(
                title=_clip(f"整理「{short_title}」错因总结与下一步巩固练习清单", 180),
                plannedMinutes=m3,
                completionCriteria=(
                    f"产出 3 条以上复盘要点并衔接原标准（{criteria_hint}）"
                    if criteria_hint
                    else "产出 3 条以上可执行复盘笔记，主任务可无缝继续推进"
                ),
            ),
        ]
    else:
        steps = [
            FrictionMicroStep(
                title=_clip(f"打开工作区并列出「{short_title}」首个 5 分钟可执行动作", 180),
                plannedMinutes=m1,
                completionCriteria="工作环境与参考资料已打开，并写下可直接动手的第一步",
            ),
            FrictionMicroStep(
                title=_clip(f"聚焦「{focus}」完成最小可验证片段或首段成果", 180),
                plannedMinutes=m2,
                completionCriteria="产出 1 份可见阶段结果，确认原有卡点已被拆解",
            ),
            FrictionMicroStep(
                title=_clip(f"整合阶段产出回接「{short_title}」并完成 1 项核心自检", 180),
                plannedMinutes=m3,
                completionCriteria=(
                    f"阶段产出已合入主任务并对齐验收标准（{criteria_hint}）"
                    if criteria_hint
                    else "主任务恢复推进并达到可验收检查点"
                ),
            ),
        ]

    diagnosis = _build_diagnosis(
        task_title=safe_title,
        task_status=task_status,
        planned_minutes=planned_minutes,
        effective_reason=safe_reason,
    )
    return diagnosis, steps


def _week_start(day: date) -> date:
    return day - timedelta(days=day.weekday())


def _place_due_date(
    candidate: date | None,
    minutes: int,
    *,
    weekly_capacity: int | None,
    weekly_loads: dict[date, int],
    today: date,
    goal_due: date | None,
) -> date | None:
    """容量安全地为微步挑选截止日；若目标周容量已满则留空 dueDate，确保 Q1 门禁 100% 通过。"""
    base = candidate if (candidate is not None and candidate >= today) else today
    if not weekly_capacity or weekly_capacity <= 0:
        return base

    horizon = max(goal_due or (today + timedelta(days=28)), base + timedelta(days=21))
    probe = base
    while probe <= horizon:
        wk = _week_start(probe)
        if weekly_loads.get(wk, 0) + minutes <= weekly_capacity:
            weekly_loads[wk] = weekly_loads.get(wk, 0) + minutes
            return probe
        probe = wk + timedelta(days=7)

    # 所有候选周均已饱和时返回 None（TaskDraft 允许 dueDate=None，且不增加周超载）
    return None


def _build_proposal_commands(
    *,
    snapshot: dict[str, Any],
    goal: Goal,
    task: Task,
    stage_public_id: str,
    parent_public_id: str | None,
    micro_steps: list[FrictionMicroStep],
    reason_note: str,
) -> list[dict[str, Any]]:
    """构造严格满足 evaluate_commands 全部不变量的命令列表。

    - 所有既有 Stage / Task 一律 KEEP（严禁修改或删除 COMPLETED 任务及既有任务）；
    - 新增 3 条微步以 CREATE 写入目标任务所属 Stage；
    - 严格遵守任务树深度 <= 2：仅当原任务为顶层任务时将微步挂为其子任务，
      若原任务已是子任务则挂在同级父任务下。
    """
    commands: list[dict[str, Any]] = []
    for stage_item in snapshot["stages"]:
        commands.append(
            {
                "operation": "KEEP",
                "entityType": "STAGE",
                "targetId": stage_item["stageId"],
                "localRef": None,
                "after": None,
                "reason": "保留既有阶段结构。",
            }
        )
    for task_item in snapshot["tasks"]:
        commands.append(
            {
                "operation": "KEEP",
                "entityType": "TASK",
                "targetId": task_item["taskId"],
                "localRef": None,
                "after": None,
                "reason": "保留既有任务与已完成成果（COMPLETED -> KEEP）。",
            }
        )

    today = datetime.now(USER_TIMEZONE).date()
    weekly_loads = _weekly_load_map(snapshot["tasks"])
    attach_parent = task.public_id if task.parent_task_id is None else parent_public_id
    step_reason = _clip(f"防拖延微步粉碎机拆解：{reason_note}", 480)

    for idx, step in enumerate(micro_steps, start=1):
        preferred = (
            today
            if idx == 1
            else (
                min(today + timedelta(days=idx - 1), task.due_date)
                if task.due_date is not None and task.due_date >= today
                else today + timedelta(days=idx - 1)
            )
        )
        due = _place_due_date(
            preferred,
            step.plannedMinutes,
            weekly_capacity=goal.weekly_available_minutes,
            weekly_loads=weekly_loads,
            today=today,
            goal_due=goal.due_date,
        )
        commands.append(
            {
                "operation": "CREATE",
                "entityType": "TASK",
                "targetId": None,
                "localRef": f"friction-step-{idx}",
                "after": {
                    "title": step.title,
                    "stageRef": stage_public_id,
                    "parentTaskRef": attach_parent,
                    "status": "TODO",
                    "dueDate": due.isoformat() if due is not None else None,
                    "priority": task.priority,
                    "plannedMinutes": step.plannedMinutes,
                    "completionCriteria": step.completionCriteria,
                },
                "reason": step_reason,
            }
        )

    return normalize_commands(commands)


def _request_fingerprint(task_public_id: str, reason: str | None) -> str:
    payload = {"source": "friction_break", "taskId": task_public_id, "reason": reason or ""}
    encoded = json.dumps(payload, sort_keys=True, separators=(",", ":"), ensure_ascii=False)
    return hashlib.sha256(encoded.encode("utf-8")).hexdigest()


def break_task_friction(
    session: Session,
    *,
    task_public_id: str,
    user_id: int,
    reason: str | None = None,
    create_proposal: bool = True,
    executor_owner: str | None = None,
    commit: bool = True,
) -> FrictionBreakResponse:
    """对指定任务执行 5 分钟微步粉碎拆解，并按需生成标准待审 Proposal。

    - 跨用户或不存在任务：统一抛出 ``ApiError(404, "RESOURCE_NOT_FOUND", ...)``；
    - 已完成任务（``COMPLETED``）：
      - ``create_proposal=True`` 时抛出 ``422 COMPLETED_TASK_MUST_KEEP``，严禁生成改写提案；
      - ``create_proposal=False`` 时返回只读保护诊断（``microSteps=[]``, ``proposalId=None``）；
    - 未完成任务：返回 3 条中文微步（第 1 条固定 5 分钟零阻力启动步），
      当 ``create_proposal=True`` 时经 ``evaluate_commands`` 校验后写入 ``PENDING_REVIEW`` Proposal，
      绝不直接修改 ``tasks`` 表或推进 ``goals.revision``。
    """
    task = session.execute(
        select(Task).where(Task.public_id == task_public_id)
    ).scalar_one_or_none()
    if task is None:
        raise ApiError(404, "RESOURCE_NOT_FOUND", TASK_NOT_FOUND_MSG)

    goal = session.execute(
        select(Goal).where(Goal.id == task.goal_id, Goal.user_id == user_id)
    ).scalar_one_or_none()
    if goal is None:
        raise ApiError(404, "RESOURCE_NOT_FOUND", TASK_NOT_FOUND_MSG)

    if task.status == "COMPLETED":
        if create_proposal:
            raise ApiError(
                422,
                "COMPLETED_TASK_MUST_KEEP",
                COMPLETED_TASK_BLOCKED_MSG,
                details={
                    "violations": [
                        {
                            "path": "taskId",
                            "code": "COMPLETED_TASK_MUST_KEEP",
                            "message": "A completed task can only be kept.",
                        }
                    ]
                },
            )
        return FrictionBreakResponse(
            taskId=task.public_id,
            goalId=goal.public_id,
            diagnosis="该任务已完成并受 COMPLETED -> KEEP 不变量保护，无需拆解；如需延伸复盘请新建独立跟进任务。",
            microSteps=[],
            proposalId=None,
        )

    effective_reason = reason.strip() if isinstance(reason, str) and reason.strip() else None
    if effective_reason is None:
        latest_blocked = session.execute(
            select(ExecutionLog.blocked_reason)
            .where(
                ExecutionLog.task_id == task.id,
                ExecutionLog.user_id == user_id,
                ExecutionLog.blocked_reason.is_not(None),
            )
            .order_by(ExecutionLog.recorded_at.desc(), ExecutionLog.id.desc())
            .limit(1)
        ).scalar_one_or_none()
        if latest_blocked and latest_blocked.strip():
            effective_reason = latest_blocked.strip()

    diagnosis, micro_steps = generate_micro_steps(
        task_title=task.title,
        task_status=task.status,
        planned_minutes=task.planned_minutes,
        completion_criteria=task.completion_criteria,
        goal_title=goal.title,
        goal_category=goal.category,
        reason=effective_reason,
    )

    if not create_proposal:
        return FrictionBreakResponse(
            taskId=task.public_id,
            goalId=goal.public_id,
            diagnosis=diagnosis,
            microSteps=micro_steps,
            proposalId=None,
        )

    stage_public_id = session.execute(
        select(Stage.public_id).where(Stage.id == task.stage_id, Stage.goal_id == goal.id)
    ).scalar_one()
    parent_public_id: str | None = None
    if task.parent_task_id is not None:
        parent_public_id = session.execute(
            select(Task.public_id).where(Task.id == task.parent_task_id, Task.goal_id == goal.id)
        ).scalar_one_or_none()

    now = datetime.now(UTC)
    snapshot = capture_source(session, goal)
    snapshot["capturedAt"] = now.isoformat()

    commands = _build_proposal_commands(
        snapshot=snapshot,
        goal=goal,
        task=task,
        stage_public_id=stage_public_id,
        parent_public_id=parent_public_id,
        micro_steps=micro_steps,
        reason_note=effective_reason or task.title,
    )
    diffs = evaluate_commands(
        commands,
        snapshot,
        weekly_capacity=goal.weekly_available_minutes,
    )

    attempt = PlanningAttempt(
        user_id=user_id,
        goal_id=goal.id,
        client_request_id=str(uuid4()),
        request_fingerprint=_request_fingerprint(task.public_id, effective_reason),
        mode="ADJUSTMENT",
        status="PENDING_REVIEW",
        source_version=goal.revision,
        started_at=now,
        deadline_at=now + timedelta(seconds=60),
        finished_at=now,
        executor_owner=executor_owner or str(uuid4()),
        executor_epoch=1,
        lease_expires_at=now + timedelta(seconds=60),
    )
    session.add(attempt)
    session.flush()

    proposal = Proposal(
        user_id=user_id,
        goal_id=goal.id,
        attempt_id=attempt.id,
        mode="ADJUSTMENT",
        status="PENDING_REVIEW",
        proposal_revision=1,
        source_version=goal.revision,
        source_captured_at=now,
        source_snapshot=snapshot,
        commands=commands,
        diffs=diffs,
        summary=_clip(f"防拖延微步粉碎机：{diagnosis}", 2000),
    )
    session.add(proposal)
    session.flush()
    proposal_public_id = proposal.public_id
    if commit:
        session.commit()

    return FrictionBreakResponse(
        taskId=task.public_id,
        goalId=goal.public_id,
        diagnosis=diagnosis,
        microSteps=micro_steps,
        proposalId=proposal_public_id,
    )


__all__ = [
    "FrictionBreakRequest",
    "FrictionBreakResponse",
    "FrictionMicroStep",
    "break_task_friction",
    "generate_micro_steps",
]
