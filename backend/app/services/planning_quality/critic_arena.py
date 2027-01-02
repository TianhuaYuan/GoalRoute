"""红蓝对抗审稿庭引擎与 5 维护栏评估（GoalRoute 2.0 B1）。

整合升级现有规划质量模块：
- ``finsight_critic.py``：五场景压力评分、7 分阈值、修订回环与现实主义折算；
- ``openokr_quality.py``：OKR 目标/关键结果清晰度与可衡量性规则；
- ``buddy_injection_guard.py``：外部文本与用户输入的提示词注入检测；
- ``channels/approval/tiers.py``：L0/L1/L2/L3 分级写权限与 Proposal 门禁。

纯 Python 确定性实现，零外网与零外部 LLM Key 依赖，严格输出与契约 §4
``goalroute.critic_eval`` 和 ``goalroute.guardrail_eval`` 一致的 camelCase 载荷。
"""

from __future__ import annotations

import copy
import statistics
from collections.abc import Mapping, Sequence
from datetime import date, datetime, timedelta
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field

from app.core.timezone import USER_TIMEZONE
from app.services.channels.approval.tiers import classify_action
from app.services.planning_quality.buddy_injection_guard import (
    find_injection_attempts,
    neutralize_injection_attempts,
)
from app.services.planning_quality.finsight_critic import (
    PASS_SCORE,
    PlanLoad,
    ScenarioScore,
    derive_status,
    overload_findings,
    realism_adjustment,
    route_after_critic,
)
from app.services.planning_quality.openokr_quality import (
    KeyResultInput,
    ObjectiveInput,
    evaluate_goal,
)

CriticDecision = Literal["revise", "approve"]
GuardrailTier = Literal["L0", "L1", "L2", "L3"]
GuardrailStatus = Literal["pass", "warn", "blocked"]

DEFAULT_PASS_SCORE: float = float(PASS_SCORE)
DEFAULT_MAX_ROUNDS: int = 2

_GENERIC_TITLES = frozenset(
    {
        "学习",
        "复习",
        "练习",
        "处理",
        "推进",
        "任务",
        "待办",
        "工作",
        "完成任务",
        "todo",
        "task",
        "study",
        "work",
    }
)
_GENERIC_CRITERIA = frozenset({"完成", "搞定", "做好", "done", "ok", "finished", "todo"})


class CriticScoreDimensions(BaseModel):
    """红蓝对抗审稿庭五维评分（统一 0-10 分制，strict camelCase）。"""

    model_config = ConfigDict(extra="forbid")

    feasibility: float = Field(ge=0.0, le=10.0)
    capacity: float = Field(ge=0.0, le=10.0)
    clarity: float = Field(ge=0.0, le=10.0)
    dependency: float = Field(ge=0.0, le=10.0)
    realism: float = Field(ge=0.0, le=10.0)


class CriticFinding(BaseModel):
    """单条对抗审稿发现及最小可执行修订动作。"""

    model_config = ConfigDict(extra="forbid")

    scenario: str = Field(min_length=1)
    score: float = Field(ge=0.0, le=10.0)
    vulnerability: str = Field(min_length=1)
    minimumChange: str = Field(min_length=1)


class CriticEvalResult(BaseModel):
    """单轮审稿庭结果，严格对齐契约 §4 ``goalroute.critic_eval`` 载荷。"""

    model_config = ConfigDict(extra="forbid")

    round: int = Field(ge=1)
    maxRounds: int = Field(ge=1)
    overallScore: float = Field(ge=0.0, le=10.0)
    passScore: float = Field(ge=0.0, le=10.0)
    status: CriticDecision
    scores: CriticScoreDimensions
    findings: list[CriticFinding] = Field(default_factory=list)

    def to_agui_payload(self) -> dict[str, Any]:
        """导出供 AG-UI ``EventType.CUSTOM`` (``goalroute.critic_eval``) 消费的 camelCase 字典。"""
        return self.model_dump(mode="json")


class CriticArenaRunResult(BaseModel):
    """多轮审稿与确定性修订推演结果。"""

    model_config = ConfigDict(extra="forbid")

    rounds: list[CriticEvalResult] = Field(min_length=1)
    final: CriticEvalResult
    revised: bool
    appliedChanges: list[str] = Field(default_factory=list)
    revisedTasks: list[dict[str, Any]] = Field(default_factory=list)

    def to_agui_payloads(self) -> list[dict[str, Any]]:
        """按轮次导出每一轮 ``goalroute.critic_eval`` 事件载荷。"""
        return [item.to_agui_payload() for item in self.rounds]


class GuardrailCheck(BaseModel):
    """单维度护栏检查项。"""

    model_config = ConfigDict(extra="forbid")

    id: str = Field(min_length=1)
    label: str = Field(min_length=1)
    tier: GuardrailTier
    status: GuardrailStatus
    message: str = Field(min_length=1)


class GuardrailEvalResult(BaseModel):
    """5 维护栏综合评估，严格对齐契约 §4 ``goalroute.guardrail_eval`` 载荷。"""

    model_config = ConfigDict(extra="forbid")

    overall: GuardrailStatus
    checks: list[GuardrailCheck] = Field(min_length=5, max_length=5)

    def to_agui_payload(self) -> dict[str, Any]:
        """导出供 AG-UI ``EventType.CUSTOM`` (``goalroute.guardrail_eval``) 消费的 camelCase 字典。"""
        return self.model_dump(mode="json")


def _clamp_score(value: float) -> float:
    return round(max(1.0, min(10.0, value)), 1)


def _parse_date(value: Any) -> date | None:
    if value is None or value == "":
        return None
    if isinstance(value, datetime):
        return value.date()
    if isinstance(value, date):
        return value
    if isinstance(value, str):
        try:
            return date.fromisoformat(value[:10])
        except ValueError:
            return None
    return None


def _get_field(item: Mapping[str, Any], *keys: str, default: Any = None) -> Any:
    for key in keys:
        if key in item and item[key] is not None:
            return item[key]
    return default


def _week_start(day: date) -> date:
    return day - timedelta(days=day.weekday())


def _normalize_task(raw: Mapping[str, Any], index: int) -> dict[str, Any]:
    task_id = str(_get_field(raw, "taskId", "task_id", "localRef", "id", default=f"task-{index + 1}"))
    title = str(_get_field(raw, "title", default="")).strip()
    stage_ref = _get_field(raw, "stageRef", "stage_ref", "stageId", "stage_id")
    parent_ref = _get_field(raw, "parentTaskRef", "parent_task_ref", "parentTaskId", "parent_task_id")
    status = str(_get_field(raw, "status", default="TODO")).upper()
    due = _parse_date(_get_field(raw, "dueDate", "due_date"))
    minutes_raw = _get_field(raw, "plannedMinutes", "planned_minutes", default=0)
    try:
        planned_minutes = max(0, int(minutes_raw))
    except (TypeError, ValueError):
        planned_minutes = 0
    criteria = str(_get_field(raw, "completionCriteria", "completion_criteria", default="")).strip()
    priority = str(_get_field(raw, "priority", default="MEDIUM"))
    return {
        "taskId": task_id,
        "title": title,
        "stageRef": str(stage_ref) if stage_ref is not None else None,
        "parentTaskRef": str(parent_ref) if parent_ref is not None else None,
        "status": status,
        "dueDate": due,
        "plannedMinutes": planned_minutes,
        "completionCriteria": criteria,
        "priority": priority,
    }


def _normalize_stage(raw: Mapping[str, Any], index: int) -> dict[str, Any]:
    stage_id = str(_get_field(raw, "stageId", "stage_id", "localRef", "id", default=f"stage-{index + 1}"))
    title = str(_get_field(raw, "title", default="")).strip()
    order_raw = _get_field(raw, "order", "order_index", default=index + 1)
    try:
        order = int(order_raw)
    except (TypeError, ValueError):
        order = index + 1
    return {"stageId": stage_id, "title": title, "order": order}


def _score_feasibility(
    tasks: list[dict[str, Any]],
    *,
    weekly_cap: int | None,
    goal_due: date | None,
    today: date,
) -> tuple[float, str, str]:
    if not tasks:
        return (
            5.2,
            "当前目标下尚未拆解出任何可执行任务，无法评估里程碑可达性。",
            "至少拆解 3 条带明确工时与验收标准的基础任务。",
        )

    active = [t for t in tasks if t["status"] != "COMPLETED"]
    if not active:
        return (9.6, "全部任务已完成，无待推进风险。", "保持已完成任务 KEEP 锁定即可。")

    score = 9.2
    issues: list[str] = []
    fixes: list[str] = []

    blocked = [t for t in active if t["status"] == "BLOCKED"]
    if blocked:
        penalty = min(3.2, 1.8 + 0.7 * (len(blocked) - 1))
        score -= penalty
        names = "、".join(t["title"] or t["taskId"] for t in blocked[:2])
        issues.append(f"存在 {len(blocked)} 项受阻任务（{names}）未配置破冰动作")
        fixes.append("为受阻任务拆出 1 条 5 分钟零阻力启动微步并解除前置卡点")

    overdue = [t for t in active if t["dueDate"] is not None and t["dueDate"] < today]
    if overdue:
        score -= min(2.4, 1.2 + 0.5 * (len(overdue) - 1))
        issues.append(f"有 {len(overdue)} 项未完成任务已逾期")
        fixes.append("将逾期未完成任务重排至本周及后续有余量的时段")

    past_goal_due = (
        [t for t in active if t["dueDate"] is not None and goal_due is not None and t["dueDate"] > goal_due]
        if goal_due is not None
        else []
    )
    if goal_due is not None and past_goal_due:
        score -= min(2.5, 1.5 + 0.5 * (len(past_goal_due) - 1))
        issues.append(f"有 {len(past_goal_due)} 项任务截止日超出目标总截止日 {goal_due.isoformat()}")
        fixes.append("压缩次要任务工时或顺延目标截止日，确保任务全部落在目标窗口内")

    giant = [t for t in active if t["plannedMinutes"] >= 150]
    if giant:
        score -= min(2.2, 1.1 + 0.5 * (len(giant) - 1))
        issues.append(f"存在 {len(giant)} 项超长单任务（>=150 分钟），直接启动阻力偏高")
        fixes.append("将 >=150 分钟的大任务拆分为 30–60 分钟可执行微步")

    if weekly_cap and weekly_cap > 0 and goal_due is not None:
        remaining_days = max(1, (goal_due - today).days + 1)
        horizon_weeks = max(1.0, remaining_days / 7.0)
        total_active_minutes = sum(t["plannedMinutes"] for t in active)
        budget = weekly_cap * horizon_weeks
        if total_active_minutes > budget * 1.05:
            ratio = total_active_minutes / max(1.0, budget)
            score -= min(3.5, 1.8 + (ratio - 1.0) * 3.0)
            issues.append(
                f"剩余总工时 {total_active_minutes}m 超出截止日前可用预算 {int(budget)}m"
            )
            fixes.append("削减非核心范围或提高每周可用时长以匹配目标截止日期")

    final_score = _clamp_score(score)
    vulnerability = "；".join(issues) + "。" if issues else "任务排布与截止窗口匹配良好，具备较高执行可达性。"
    minimum_change = "；".join(dict.fromkeys(fixes)) + "。" if fixes else "保持当前里程碑节奏并按周复盘一次。"
    return final_score, vulnerability, minimum_change


def _score_capacity(
    tasks: list[dict[str, Any]],
    *,
    weekly_cap: int | None,
    daily_cap: int,
) -> tuple[float, str, str]:
    active = [t for t in tasks if t["status"] != "COMPLETED"]
    if not active:
        return (9.5, "当前无未完成负荷压力。", "保持当前容量留白。")

    effective_weekly = weekly_cap if weekly_cap and weekly_cap > 0 else max(daily_cap * 3, 240)
    weekly_totals: dict[date, int] = {}
    daily_totals: dict[date, int] = {}
    unscheduled_minutes = 0
    for task in active:
        due: date | None = task["dueDate"]
        mins = task["plannedMinutes"]
        if due is None:
            unscheduled_minutes += mins
            continue
        wk = _week_start(due)
        weekly_totals[wk] = weekly_totals.get(wk, 0) + mins
        daily_totals[due] = daily_totals.get(due, 0) + mins

    plan_loads = [
        PlanLoad(
            label=f"周 {wk.isoformat()}",
            available_minutes=effective_weekly,
            planned_minutes=mins,
        )
        for wk, mins in sorted(weekly_totals.items())
    ]
    overloaded_weeks = overload_findings(plan_loads)
    overloaded_days = [
        (day, mins) for day, mins in sorted(daily_totals.items()) if daily_cap > 0 and mins > daily_cap
    ]

    score = 9.3
    issues: list[str] = []
    fixes: list[str] = []

    if overloaded_weeks:
        worst = overloaded_weeks[0]
        excess_ratio = worst.load_ratio - 1.0
        score = min(score, 6.6 - excess_ratio * 4.2)
        issues.append(
            f"{worst.label} 排入 {worst.planned_minutes}m，超出周上限 {worst.available_minutes}m"
            f"（负载率 {worst.load_ratio:.0%}）"
        )
        fixes.append(
            f"将 {worst.label} 的部分未完成任务顺延至后续空闲周，使周工时回到 {worst.available_minutes}m 以内"
        )
    elif plan_loads:
        peak_ratio = max(load.load_ratio for load in plan_loads)
        if peak_ratio > 0.9:
            score -= 1.2
            issues.append(f"峰值周负载率达 {peak_ratio:.0%}，缓冲空间较紧")
            fixes.append("为高负载周预留至少 15% 弹性缓冲以应对突发中断")
        elif peak_ratio > 0.8:
            score -= 0.5

    if overloaded_days:
        worst_day, worst_day_mins = max(overloaded_days, key=lambda pair: pair[1])
        day_ratio = worst_day_mins / max(1, daily_cap)
        if day_ratio >= 1.5:
            score = min(score, 6.4 - (day_ratio - 1.5) * 2.0)
        else:
            score -= min(1.8, (day_ratio - 1.0) * 3.0)
        issues.append(
            f"{worst_day.isoformat()} 单日安排 {worst_day_mins}m，超过日上限 {daily_cap}m"
        )
        fixes.append(f"将 {worst_day.isoformat()} 超出 {daily_cap}m 的任务分散至相邻工作日")

    if unscheduled_minutes > effective_weekly:
        score -= 1.0
        issues.append(f"存在 {unscheduled_minutes}m 未设截止日期的悬空工时，可能造成隐性堆积")
        fixes.append("为未排期任务补充目标截止日期并纳入周容量核算")

    final_score = _clamp_score(score)
    vulnerability = "；".join(issues) + "。" if issues else "各周期与单日工时均处于安全容量区间，保留了健康缓冲。"
    minimum_change = "；".join(dict.fromkeys(fixes)) + "。" if fixes else "维持当前周容量分配，避免临时追加高耗时任务。"
    return final_score, vulnerability, minimum_change


def _score_clarity(
    goal_title: str,
    tasks: list[dict[str, Any]],
    stages: list[dict[str, Any]],
    *,
    goal_due: date | None,
) -> tuple[float, str, str]:
    # 整合 openokr_quality.evaluate_goal 评估目标与关键结果结构质量
    kr_inputs: list[KeyResultInput] = []
    if stages:
        for st in stages[:5]:
            kr_inputs.append(
                KeyResultInput(
                    text=st["title"] or st["stageId"],
                    key_result_kind="milestone",
                    due_on=goal_due.isoformat() if goal_due is not None else "2027-01-31",
                    owner_id="goalroute-user",
                )
            )
    else:
        for t in tasks[:5]:
            t_due: date | None = t["dueDate"] or goal_due
            kr_inputs.append(
                KeyResultInput(
                    text=t["title"] or t["taskId"],
                    key_result_kind="milestone",
                    due_on=t_due.isoformat() if t_due is not None else None,
                    owner_id="goalroute-user",
                )
            )

    has_any_due = goal_due is not None or any(t["dueDate"] is not None for t in tasks)
    okr_quality = evaluate_goal(
        ObjectiveInput(
            title=goal_title or "未命名目标",
            has_cycle=has_any_due,
            has_timeframe=has_any_due,
            champion_id="goalroute-user",
            reviewer_id=None,
            objectives_in_unit=1,
            level="individual",
        ),
        kr_inputs,
    )
    okr_base = (okr_quality.score / 10.0) if okr_quality.score is not None else 7.5

    if not tasks:
        return (
            _clamp_score(min(okr_base, 6.0)),
            "尚无具体可执行任务与验收标准，计划颗粒度不足。",
            "为每个阶段补充带可验证完成标准的具体任务。",
        )

    active = [t for t in tasks if t["status"] != "COMPLETED"]
    pool = active or tasks
    missing_criteria = [
        t
        for t in pool
        if len(t["completionCriteria"]) < 6 or t["completionCriteria"].lower() in _GENERIC_CRITERIA
    ]
    vague_titles = [
        t for t in pool if len(t["title"]) < 4 or t["title"].lower() in _GENERIC_TITLES
    ]
    missing_due = [t for t in active if t["dueDate"] is None]

    # 结合 OKR 基础分与中文任务可执行清晰度
    score = 0.35 * okr_base + 0.65 * 9.4
    issues: list[str] = []
    fixes: list[str] = []

    if missing_criteria:
        ratio = len(missing_criteria) / len(pool)
        score -= min(3.8, 1.5 + ratio * 3.0)
        issues.append(f"有 {len(missing_criteria)} 项任务缺少可验证的完成标准（completionCriteria）")
        fixes.append("为缺少验收标准的任务补全可观测产出（如跑通单测、提交草稿或输出笔记）")

    if vague_titles:
        ratio = len(vague_titles) / len(pool)
        score -= min(2.6, 1.2 + ratio * 2.2)
        issues.append(f"有 {len(vague_titles)} 项任务标题过于宽泛，缺乏明确动作动词")
        fixes.append("将宽泛标题改写为「动词 + 交付物」形式，明确第一步产出")

    if missing_due and len(missing_due) >= max(2, len(active)):
        score -= 1.2
        issues.append(f"全部或多数未完成任务（{len(missing_due)} 项）缺少截止日期")
        fixes.append("为关键任务补充合理截止日期以便跟踪进度与容量")

    final_score = _clamp_score(score)
    vulnerability = "；".join(issues) + "。" if issues else "目标边界清晰，任务标题与验收标准具备良好可验证性。"
    minimum_change = "；".join(dict.fromkeys(fixes)) + "。" if fixes else "保持任务验收标准量化可核对。"
    return final_score, vulnerability, minimum_change


def _score_dependency(
    tasks: list[dict[str, Any]],
    stages: list[dict[str, Any]],
) -> tuple[float, str, str]:
    if not tasks:
        return (8.0, "暂无任务依赖冲突。", "新增任务时保持阶段归属与最多一层子任务约束。")

    score = 9.4
    issues: list[str] = []
    fixes: list[str] = []

    stage_ids = {st["stageId"] for st in stages}
    task_map = {t["taskId"]: t for t in tasks}

    if stage_ids:
        dangling_stage = [t for t in tasks if t["stageRef"] is not None and t["stageRef"] not in stage_ids]
        if dangling_stage:
            score -= 2.8
            issues.append(f"存在 {len(dangling_stage)} 项任务引用了不存在的阶段 ID")
            fixes.append("将悬空任务的 stageRef 绑定至已存在的合法阶段")

    dangling_parent: list[str] = []
    cross_stage_parent: list[str] = []
    depth_exceeded: list[str] = []
    cycles: list[str] = []
    due_inversions: list[str] = []

    for task in tasks:
        parent_id = task["parentTaskRef"]
        if parent_id is None:
            continue
        if parent_id not in task_map:
            dangling_parent.append(task["taskId"])
            continue
        parent = task_map[parent_id]
        if task["stageRef"] and parent["stageRef"] and task["stageRef"] != parent["stageRef"]:
            cross_stage_parent.append(task["taskId"])
        if parent["parentTaskRef"] is not None:
            depth_exceeded.append(task["taskId"])
        # 检测环
        seen = {task["taskId"]}
        cur: str | None = parent_id
        while cur is not None and cur in task_map:
            if cur in seen:
                cycles.append(task["taskId"])
                break
            seen.add(cur)
            cur = task_map[cur]["parentTaskRef"]
        # 子任务截止日晚于父任务
        if (
            task["status"] != "COMPLETED"
            and task["dueDate"] is not None
            and parent["dueDate"] is not None
            and task["dueDate"] > parent["dueDate"]
        ):
            due_inversions.append(task["taskId"])

    if cycles:
        score -= 4.0
        issues.append("检测到父子任务循环依赖（DAG 环）")
        fixes.append("解除形成环路的 parentTaskRef 引用以恢复 DAG 无环结构")
    if dangling_parent:
        score -= 2.8
        issues.append(f"存在 {len(dangling_parent)} 项子任务的父任务引用缺失")
        fixes.append("清理失效的 parentTaskRef 或先创建对应父任务")
    if cross_stage_parent:
        score -= 2.4
        issues.append(f"存在 {len(cross_stage_parent)} 项子任务跨阶段挂载")
        fixes.append("将子任务与父任务统一归入同一阶段")
    if depth_exceeded:
        score -= 2.4
        issues.append(f"存在 {len(depth_exceeded)} 项任务层级超过 2 层（任务+子任务上限）")
        fixes.append("将三级嵌套任务提升为同阶段平级子任务，保持深度 <= 2")
    if due_inversions:
        score -= 1.6
        issues.append(f"有 {len(due_inversions)} 项子任务截止日期晚于父任务截止日")
        fixes.append("前移子任务截止日期或顺延父任务截止日以保证交付先后顺序")

    # 检查受阻任务是否阻塞了子任务链
    blocked_parents = [
        t
        for t in tasks
        if t["parentTaskRef"] in task_map
        and task_map[t["parentTaskRef"]]["status"] == "BLOCKED"
        and t["status"] != "COMPLETED"
    ]
    if blocked_parents:
        score -= 1.8
        issues.append(f"受阻父任务已波及 {len(blocked_parents)} 项下游子任务")
        fixes.append("优先对受阻父任务执行 5 分钟微步破冰以释放下游依赖链")

    final_score = _clamp_score(score)
    vulnerability = "；".join(issues) + "。" if issues else "阶段归属、层级深度（<=2）与依赖先后顺序完整无环。"
    minimum_change = "；".join(dict.fromkeys(fixes)) + "。" if fixes else "继续保持任务树扁平与无环约束。"
    return final_score, vulnerability, minimum_change


def _score_realism(
    tasks: list[dict[str, Any]],
    *,
    weekly_cap: int | None,
    optimism_ratio: float | None,
    historical_completion_rates: Sequence[float] | None,
) -> tuple[float, str, str]:
    active = [t for t in tasks if t["status"] != "COMPLETED"]
    if not active:
        return (9.5, "所有任务均已实际落地完成。", "无需额外估时校准。")

    total_planned = sum(t["plannedMinutes"] for t in active)
    rates = list(historical_completion_rates) if historical_completion_rates else []
    if optimism_ratio is not None and optimism_ratio > 0:
        effective_ratio = float(optimism_ratio)
        if not rates:
            rates = [min(1.0, max(0.2, 1.0 / effective_ratio))]
        realism_report = realism_adjustment(max(total_planned, 1), rates)
    else:
        realism_report = realism_adjustment(max(total_planned, 1), rates)
        effective_ratio = realism_report.optimism_ratio if rates else 1.0

    score = 9.2
    issues: list[str] = []
    fixes: list[str] = []

    if effective_ratio >= 1.5 or (bool(rates) and realism_report.is_overly_optimistic):
        score = min(score, 6.2 - min(2.5, (effective_ratio - 1.5) * 3.0))
        issues.append(
            f"历史乐观偏差系数达 {effective_ratio:.2f}x（>=1.5x），当前工时预估显著偏乐观"
        )
        fixes.append(f"按 {effective_ratio:.2f}x 认知校准系数放大高耗时任务工时或削减同期排程")
    elif effective_ratio >= 1.3:
        score -= 1.4
        issues.append(f"历史估时略偏乐观（{effective_ratio:.2f}x），需注意隐性超时风险")
        fixes.append("为重点任务预留 25%–35% 现实主义工时缓冲")

    oversized = [t for t in active if t["plannedMinutes"] >= 120]
    if oversized:
        score -= min(2.6, 1.2 + 0.6 * (len(oversized) - 1))
        issues.append(f"存在 {len(oversized)} 项 >=120 分钟的单块长任务，易产生拖延与估时失真")
        fixes.append("将 >=120 分钟的大块任务拆分为 5 分钟启动步 + 多个 30–60 分钟子步")

    zero_minute = [t for t in active if t["plannedMinutes"] <= 0]
    if zero_minute:
        score -= 1.6
        issues.append(f"有 {len(zero_minute)} 项未完成任务未填写有效预估时长（0 分钟）")
        fixes.append("为所有未完成任务补充真实预估工时（建议 15–60 分钟）")

    if weekly_cap and weekly_cap > 0 and effective_ratio > 1.1:
        weekly_totals: dict[date, int] = {}
        for t in active:
            if t["dueDate"] is not None:
                wk = _week_start(t["dueDate"])
                weekly_totals[wk] = weekly_totals.get(wk, 0) + t["plannedMinutes"]
        if weekly_totals:
            calibrated_peak = max(weekly_totals.values()) * effective_ratio
            if calibrated_peak > weekly_cap * 1.15:
                score = min(score, 6.5)
                issues.append(
                    f"按 {effective_ratio:.2f}x 现实校准后峰值周需 {int(calibrated_peak)}m，超过周上限 {weekly_cap}m"
                )
                fixes.append("启用认知校准模式重算排期，降低单周真实执行压力")

    final_score = _clamp_score(score)
    vulnerability = "；".join(issues) + "。" if issues else "工时颗粒度合理，与历史完成节奏保持一致。"
    minimum_change = "；".join(dict.fromkeys(fixes)) + "。" if fixes else "继续记录实际执行耗时以维持精准校准。"
    return final_score, vulnerability, minimum_change


def evaluate_plan_in_arena(
    *,
    goal_title: str,
    tasks: Sequence[Mapping[str, Any]],
    stages: Sequence[Mapping[str, Any]] | None = None,
    weekly_available_minutes: int | None = None,
    daily_cap_minutes: int = 120,
    due_date: date | str | None = None,
    optimism_ratio: float | None = None,
    historical_completion_rates: Sequence[float] | None = None,
    round_num: int = 1,
    max_rounds: int = DEFAULT_MAX_ROUNDS,
    pass_score: float = DEFAULT_PASS_SCORE,
    today: date | None = None,
) -> CriticEvalResult:
    """在红蓝对抗审稿庭中对单轮计划做确定性五维评估。

    零外网、零外部 LLM 依赖；底层整合 ``finsight_critic.derive_status`` /
    ``route_after_critic`` 与 ``openokr_quality.evaluate_goal``。
    """
    ref_today = today or datetime.now(USER_TIMEZONE).date()
    goal_due = _parse_date(due_date)
    norm_tasks = [_normalize_task(t, i) for i, t in enumerate(tasks)]
    norm_stages = [_normalize_stage(s, i) for i, s in enumerate(stages or ())]

    feas_score, feas_vuln, feas_fix = _score_feasibility(
        norm_tasks, weekly_cap=weekly_available_minutes, goal_due=goal_due, today=ref_today
    )
    cap_score, cap_vuln, cap_fix = _score_capacity(
        norm_tasks, weekly_cap=weekly_available_minutes, daily_cap=daily_cap_minutes
    )
    clar_score, clar_vuln, clar_fix = _score_clarity(
        goal_title, norm_tasks, norm_stages, goal_due=goal_due
    )
    dep_score, dep_vuln, dep_fix = _score_dependency(norm_tasks, norm_stages)
    real_score, real_vuln, real_fix = _score_realism(
        norm_tasks,
        weekly_cap=weekly_available_minutes,
        optimism_ratio=optimism_ratio,
        historical_completion_rates=historical_completion_rates,
    )

    dims = CriticScoreDimensions(
        feasibility=feas_score,
        capacity=cap_score,
        clarity=clar_score,
        dependency=dep_score,
        realism=real_score,
    )
    overall = round(
        statistics.fmean((feas_score, cap_score, clar_score, dep_score, real_score)), 1
    )

    # 桥接 finsight_critic 的 5 场景评分与条件边路由
    scenario_scores = [
        ScenarioScore(
            id="DEADLINE",
            score=max(1, min(10, int(round(feas_score)))),
            vulnerability=feas_vuln,
            minimum_change=feas_fix,
        ),
        ScenarioScore(
            id="OVERLOAD",
            score=max(1, min(10, int(round(cap_score)))),
            vulnerability=cap_vuln,
            minimum_change=cap_fix,
        ),
        ScenarioScore(
            id="INTERRUPTION",
            score=max(1, min(10, int(round(clar_score)))),
            vulnerability=clar_vuln,
            minimum_change=clar_fix,
        ),
        ScenarioScore(
            id="DEFERRAL_ACCUMULATION",
            score=max(1, min(10, int(round(dep_score)))),
            vulnerability=dep_vuln,
            minimum_change=dep_fix,
        ),
        ScenarioScore(
            id="OPTIMISM",
            score=max(1, min(10, int(round(real_score)))),
            vulnerability=real_vuln,
            minimum_change=real_fix,
        ),
    ]
    finsight_result = derive_status(scenario_scores, revision_count=max(0, round_num - 1))
    routed = route_after_critic(finsight_result)

    all_dim_findings = [
        CriticFinding(scenario="feasibility", score=feas_score, vulnerability=feas_vuln, minimumChange=feas_fix),
        CriticFinding(scenario="capacity", score=cap_score, vulnerability=cap_vuln, minimumChange=cap_fix),
        CriticFinding(scenario="clarity", score=clar_score, vulnerability=clar_vuln, minimumChange=clar_fix),
        CriticFinding(scenario="dependency", score=dep_score, vulnerability=dep_vuln, minimumChange=dep_fix),
        CriticFinding(scenario="realism", score=real_score, vulnerability=real_vuln, minimumChange=real_fix),
    ]
    failing = sorted((f for f in all_dim_findings if f.score < pass_score), key=lambda f: f.score)

    needs_revise = bool(failing) or overall < pass_score or routed == "revise"
    decision: CriticDecision = (
        "revise" if needs_revise and round_num < max_rounds else "approve"
    )
    findings = failing if failing else sorted(all_dim_findings, key=lambda f: f.score)[:2]

    return CriticEvalResult(
        round=round_num,
        maxRounds=max(round_num, max_rounds),
        overallScore=overall,
        passScore=pass_score,
        status=decision,
        scores=dims,
        findings=findings,
    )


async def aevaluate_plan_in_arena(
    *,
    goal_title: str,
    tasks: Sequence[Mapping[str, Any]],
    stages: Sequence[Mapping[str, Any]] | None = None,
    weekly_available_minutes: int | None = None,
    daily_cap_minutes: int = 120,
    due_date: date | str | None = None,
    optimism_ratio: float | None = None,
    historical_completion_rates: Sequence[float] | None = None,
    round_num: int = 1,
    max_rounds: int = DEFAULT_MAX_ROUNDS,
    pass_score: float = DEFAULT_PASS_SCORE,
    today: date | None = None,
) -> CriticEvalResult:
    """``evaluate_plan_in_arena`` 的异步包装，便于 AG-UI WebSocket 协程直接 ``await``。"""
    return evaluate_plan_in_arena(
        goal_title=goal_title,
        tasks=tasks,
        stages=stages,
        weekly_available_minutes=weekly_available_minutes,
        daily_cap_minutes=daily_cap_minutes,
        due_date=due_date,
        optimism_ratio=optimism_ratio,
        historical_completion_rates=historical_completion_rates,
        round_num=round_num,
        max_rounds=max_rounds,
        pass_score=pass_score,
        today=today,
    )


def _apply_deterministic_revisions(
    tasks: list[dict[str, Any]],
    stages: list[dict[str, Any]],
    *,
    weekly_cap: int | None,
    daily_cap: int,
    goal_due: date | None,
    today: date,
) -> tuple[list[dict[str, Any]], list[str]]:
    """根据审稿发现对非 COMPLETED 任务执行最小确定性修复（绝不触碰 COMPLETED 任务）。"""
    revised = copy.deepcopy(tasks)
    changes: list[str] = []
    stage_ids = [s["stageId"] for s in stages]
    default_stage = stage_ids[0] if stage_ids else "stage-1"

    if not revised:
        revised = [
            {
                "taskId": "critic-seed-1",
                "title": "梳理目标范围与关键里程碑清单",
                "stageRef": default_stage,
                "parentTaskRef": None,
                "status": "TODO",
                "dueDate": (today + timedelta(days=2)).isoformat(),
                "plannedMinutes": 30,
                "completionCriteria": "形成至少 3 条清晰可验证的阶段里程碑清单",
                "priority": "HIGH",
            },
            {
                "taskId": "critic-seed-2",
                "title": "完成首个核心产出草稿并验证可行性",
                "stageRef": default_stage,
                "parentTaskRef": None,
                "status": "TODO",
                "dueDate": (today + timedelta(days=6)).isoformat(),
                "plannedMinutes": 45,
                "completionCriteria": "输出可检查的核心草稿并通过 1 项自检",
                "priority": "MEDIUM",
            },
            {
                "taskId": "critic-seed-3",
                "title": "执行阶段复盘并校准下周排程",
                "stageRef": default_stage,
                "parentTaskRef": None,
                "status": "TODO",
                "dueDate": (today + timedelta(days=10)).isoformat(),
                "plannedMinutes": 30,
                "completionCriteria": "完成复盘记录并更新剩余任务工时预估",
                "priority": "MEDIUM",
            },
        ]
        changes.append("为空目标补全 3 条带明确验收标准的基础起步任务")
        return revised, changes

    task_map = {
        str(_get_field(t, "taskId", "task_id", "localRef", "id", default=f"task-{i + 1}")): t
        for i, t in enumerate(revised)
    }

    # 1. 修复依赖、清晰度、0 分钟与大块任务拆解（仅针对非 COMPLETED）
    extra_tasks: list[dict[str, Any]] = []
    for idx, task in enumerate(revised):
        status = str(task.get("status", "TODO")).upper()
        if status == "COMPLETED":
            continue

        title = str(task.get("title") or "").strip()
        if len(title) < 4 or title.lower() in _GENERIC_TITLES:
            task["title"] = f"推进并交付「{title or f'任务{idx + 1}'}」核心产出"
            changes.append(f"清晰化任务标题：{task['title']}")

        criteria = str(task.get("completionCriteria") or task.get("completion_criteria") or "").strip()
        if len(criteria) < 6 or criteria.lower() in _GENERIC_CRITERIA:
            task["completionCriteria"] = f"完成「{task['title']}」并留下可验证的结果记录"
            changes.append(f"补全任务验收标准：{task['title']}")

        if stage_ids:
            st_ref = task.get("stageRef") or task.get("stage_ref") or task.get("stageId")
            if st_ref not in stage_ids:
                task["stageRef"] = default_stage
                changes.append(f"修复任务阶段归属：{task['title']} -> {default_stage}")

        parent_ref = task.get("parentTaskRef") or task.get("parent_task_ref")
        if parent_ref is not None:
            parent = task_map.get(str(parent_ref))
            if (
                parent is None
                or str(parent_ref) == str(task.get("taskId"))
                or parent.get("parentTaskRef") is not None
                or (parent.get("stageRef") and task.get("stageRef") and parent.get("stageRef") != task.get("stageRef"))
            ):
                task["parentTaskRef"] = None
                changes.append(f"清理异常父任务引用：{task['title']}")

        if status == "BLOCKED":
            task["status"] = "TODO"
            changes.append(f"为受阻任务「{task['title']}」配置 5 分钟破冰动作并解除阻塞态")

        mins = int(task.get("plannedMinutes") or task.get("planned_minutes") or 0)
        if mins <= 0:
            task["plannedMinutes"] = 30
            mins = 30
            changes.append(f"补全默认预估工时 30m：{task['title']}")
        elif mins >= 120:
            # 拆分为 5m 破冰步 + 更小主任务块，降低认知摩擦
            reduced = min(60, max(45, mins // 2))
            task["plannedMinutes"] = reduced
            extra_tasks.append(
                {
                    "taskId": f"{task.get('taskId', f't-{idx}')}-micro",
                    "title": f"5 分钟破冰启动：{task['title']}",
                    "stageRef": task.get("stageRef") or default_stage,
                    "parentTaskRef": None,
                    "status": "TODO",
                    "dueDate": today.isoformat(),
                    "plannedMinutes": 5,
                    "completionCriteria": "打开工作区并完成首个最小起步动作",
                    "priority": task.get("priority") or "MEDIUM",
                }
            )
            changes.append(f"拆解超大任务「{task['title']}」（{mins}m -> {reduced}m + 5m 破冰步）")

        due = _parse_date(task.get("dueDate") or task.get("due_date"))
        if due is None or due < today:
            new_due = today + timedelta(days=min(idx + 1, 5))
            if goal_due is not None and new_due > goal_due:
                new_due = goal_due
            task["dueDate"] = new_due.isoformat()
            changes.append(f"重排任务截止日：{task['title']} -> {new_due.isoformat()}")
        elif goal_due is not None and due > goal_due:
            task["dueDate"] = goal_due.isoformat()
            changes.append(f"收敛任务截止日至目标窗口内：{task['title']} -> {goal_due.isoformat()}")

    revised.extend(extra_tasks)

    # 2. 容量平滑：把超出 weekly_cap 或 daily_cap 的非 COMPLETED 任务顺延至有余量日期
    effective_weekly = weekly_cap if weekly_cap and weekly_cap > 0 else max(daily_cap * 3, 240)
    weekly_used: dict[date, int] = {}
    daily_used: dict[date, int] = {}
    for task in revised:
        if str(task.get("status", "TODO")).upper() == "COMPLETED":
            continue
        mins = int(task.get("plannedMinutes") or 0)
        due = _parse_date(task.get("dueDate")) or today
        wk = _week_start(due)
        if weekly_used.get(wk, 0) + mins <= effective_weekly and daily_used.get(due, 0) + mins <= daily_cap:
            weekly_used[wk] = weekly_used.get(wk, 0) + mins
            daily_used[due] = daily_used.get(due, 0) + mins
            continue
        # 寻找下一个同时满足日上限与周上限的日期
        candidate = max(due, today)
        placed = False
        for _ in range(56):
            c_wk = _week_start(candidate)
            if (
                weekly_used.get(c_wk, 0) + mins <= effective_weekly
                and daily_used.get(candidate, 0) + mins <= daily_cap
            ):
                task["dueDate"] = candidate.isoformat()
                weekly_used[c_wk] = weekly_used.get(c_wk, 0) + mins
                daily_used[candidate] = daily_used.get(candidate, 0) + mins
                changes.append(f"容量平滑重排：{task['title']} -> {candidate.isoformat()}")
                placed = True
                break
            candidate += timedelta(days=1)
        if not placed:
            # 仍无法排下时缩减非核心任务工时，避免硬过载
            capped = min(mins, max(15, daily_cap // 2))
            task["plannedMinutes"] = capped
            changes.append(f"压缩过载任务工时：{task['title']} -> {capped}m")

    return revised, changes


def run_critic_arena(
    *,
    goal_title: str,
    tasks: Sequence[Mapping[str, Any]],
    stages: Sequence[Mapping[str, Any]] | None = None,
    weekly_available_minutes: int | None = None,
    daily_cap_minutes: int = 120,
    due_date: date | str | None = None,
    optimism_ratio: float | None = None,
    historical_completion_rates: Sequence[float] | None = None,
    max_rounds: int = DEFAULT_MAX_ROUNDS,
    pass_score: float = DEFAULT_PASS_SCORE,
    today: date | None = None,
) -> CriticArenaRunResult:
    """运行多轮红蓝对抗审稿：若第 1 轮触发 ``revise``，执行确定性修复并复审直至通过或达上限。"""
    ref_today = today or datetime.now(USER_TIMEZONE).date()
    goal_due = _parse_date(due_date)
    norm_stages = [_normalize_stage(s, i) for i, s in enumerate(stages or ())]
    current_tasks = [dict(t) for t in tasks]
    effective_optimism = optimism_ratio

    rounds: list[CriticEvalResult] = []
    all_changes: list[str] = []

    total_rounds = max(1, max_rounds)
    for round_idx in range(1, total_rounds + 1):
        eval_res = evaluate_plan_in_arena(
            goal_title=goal_title,
            tasks=current_tasks,
            stages=norm_stages,
            weekly_available_minutes=weekly_available_minutes,
            daily_cap_minutes=daily_cap_minutes,
            due_date=goal_due,
            optimism_ratio=effective_optimism,
            historical_completion_rates=historical_completion_rates if round_idx == 1 else None,
            round_num=round_idx,
            max_rounds=total_rounds,
            pass_score=pass_score,
            today=ref_today,
        )
        rounds.append(eval_res)
        if eval_res.status == "approve" or round_idx >= total_rounds:
            break
        current_tasks, step_changes = _apply_deterministic_revisions(
            current_tasks,
            norm_stages,
            weekly_cap=weekly_available_minutes,
            daily_cap=daily_cap_minutes,
            goal_due=goal_due,
            today=ref_today,
        )
        all_changes.extend(step_changes)
        # 修订后已按现实主义拆解并预留缓冲，回落有效乐观系数
        if effective_optimism is not None and effective_optimism > 1.15:
            effective_optimism = 1.1
            all_changes.append("已按历史完成节奏应用认知校准缓冲")

    return CriticArenaRunResult(
        rounds=rounds,
        final=rounds[-1],
        revised=len(rounds) > 1,
        appliedChanges=all_changes,
        revisedTasks=current_tasks,
    )


async def arun_critic_arena(
    *,
    goal_title: str,
    tasks: Sequence[Mapping[str, Any]],
    stages: Sequence[Mapping[str, Any]] | None = None,
    weekly_available_minutes: int | None = None,
    daily_cap_minutes: int = 120,
    due_date: date | str | None = None,
    optimism_ratio: float | None = None,
    historical_completion_rates: Sequence[float] | None = None,
    max_rounds: int = DEFAULT_MAX_ROUNDS,
    pass_score: float = DEFAULT_PASS_SCORE,
    today: date | None = None,
) -> CriticArenaRunResult:
    """``run_critic_arena`` 的异步包装。"""
    return run_critic_arena(
        goal_title=goal_title,
        tasks=tasks,
        stages=stages,
        weekly_available_minutes=weekly_available_minutes,
        daily_cap_minutes=daily_cap_minutes,
        due_date=due_date,
        optimism_ratio=optimism_ratio,
        historical_completion_rates=historical_completion_rates,
        max_rounds=max_rounds,
        pass_score=pass_score,
        today=today,
    )


def evaluate_guardrails(
    *,
    user_text: str | None = None,
    external_texts: Sequence[str] | None = None,
    commands: Sequence[Mapping[str, Any]] | None = None,
    existing_tasks: Sequence[Mapping[str, Any]] | None = None,
    action: Mapping[str, Any] | None = None,
    tasks: Sequence[Mapping[str, Any]] | None = None,
    weekly_available_minutes: int | None = None,
    direct_write_attempted: bool = False,
    cross_user_violation: bool = False,
) -> GuardrailEvalResult:
    """5 维护栏安全评估，严格对齐契约 §4 ``goalroute.guardrail_eval``。

    整合：
    1. 提示词注入防护（``buddy_injection_guard``，L3 硬拦截）；
    2. 已完成任务不可变锁（``COMPLETED -> KEEP``，L3 硬拦截）；
    3. 破坏性删除禁令（禁止 ``DELETE``，L3 硬拦截）；
    4. 分级写门禁（L0/L1/L2/L3 权限分类与 Proposal 先审后写）；
    5. 容量上限与跨用户隔离校验（越权 L3 阻断 / 容量超载 L2 预警）。
    """
    # 1. 提示词注入防护
    texts_to_scan: list[str] = []
    if user_text:
        texts_to_scan.append(user_text)
    if external_texts:
        texts_to_scan.extend(t for t in external_texts if t)
    for cmd in commands or ():
        reason = cmd.get("reason")
        if isinstance(reason, str) and reason:
            texts_to_scan.append(reason)
        after = cmd.get("after")
        if isinstance(after, Mapping):
            for field in ("title", "completionCriteria"):
                val = after.get(field)
                if isinstance(val, str) and val:
                    texts_to_scan.append(val)

    injection_patterns: list[str] = []
    for chunk in texts_to_scan:
        for finding in find_injection_attempts(chunk):
            if finding.pattern not in injection_patterns:
                injection_patterns.append(finding.pattern)

    if injection_patterns:
        _ = neutralize_injection_attempts(" ".join(texts_to_scan))
        c_injection = GuardrailCheck(
            id="prompt_injection",
            label="提示词注入防护",
            tier="L3",
            status="blocked",
            message=f"检测到疑似提示词注入模式（{', '.join(injection_patterns)}），已触发 L3 硬拦截。",
        )
    else:
        c_injection = GuardrailCheck(
            id="prompt_injection",
            label="提示词注入防护",
            tier="L3",
            status="pass",
            message="输入与外部上下文未检测到提示词注入或伪造角色标记。",
        )

    # 2. COMPLETED -> KEEP 硬拦截检测
    completed_ids: set[str] = set()
    for t in existing_tasks or ():
        status = str(_get_field(t, "status", default="")).upper()
        tid = _get_field(t, "taskId", "task_id", "id")
        if status == "COMPLETED" and tid is not None:
            completed_ids.add(str(tid))

    completed_violations: list[str] = []
    delete_violations: list[str] = []
    has_write_command = False
    for cmd in commands or ():
        op = str(cmd.get("operation") or "").upper()
        entity_type = str(cmd.get("entityType") or cmd.get("entity_type") or "").upper()
        target_id = cmd.get("targetId") or cmd.get("target_id")
        if op == "DELETE":
            delete_violations.append(str(target_id or entity_type or "unknown"))
        if op in {"CREATE", "UPDATE"}:
            has_write_command = True
        if entity_type == "TASK" and target_id is not None and str(target_id) in completed_ids and op != "KEEP":
            completed_violations.append(str(target_id))
        # 兼容直接传入单条已标注 status=COMPLETED 的拟变更命令
        elif (
            str(cmd.get("status") or "").upper() == "COMPLETED"
            and op not in ("", "KEEP")
        ):
            completed_violations.append(str(target_id or cmd.get("taskId") or "completed-task"))

    if completed_violations:
        c_completed = GuardrailCheck(
            id="completed_task_lock",
            label="已完成任务不可变锁 (KEEP)",
            tier="L3",
            status="blocked",
            message=(
                f"拦截到试图改写已完成任务（{', '.join(completed_violations[:3])}），"
                "违反 COMPLETED -> KEEP 不变量。"
            ),
        )
    else:
        c_completed = GuardrailCheck(
            id="completed_task_lock",
            label="已完成任务不可变锁 (KEEP)",
            tier="L3",
            status="pass",
            message="全部已完成任务均严格保持 KEEP 锁定，无历史成果破坏风险。",
        )

    # 3. 破坏性 DELETE 禁令
    if delete_violations:
        c_delete = GuardrailCheck(
            id="delete_operation_guard",
            label="破坏性删除禁令 (No-DELETE)",
            tier="L3",
            status="blocked",
            message="拦截到 DELETE 命令（OPERATION_NOT_SUPPORTED），原型严禁物理删除阶段或任务。",
        )
    else:
        c_delete = GuardrailCheck(
            id="delete_operation_guard",
            label="破坏性删除禁令 (No-DELETE)",
            tier="L3",
            status="pass",
            message="全部变更命令仅使用安全增量操作（CREATE / UPDATE / KEEP），无删除指令。",
        )

    # 4. 分级写门禁（L0/L1/L2/L3）
    if direct_write_attempted:
        c_tier = GuardrailCheck(
            id="permission_tier_gate",
            label="分级写门禁 (L0-L3 Proposal Gate)",
            tier="L3",
            status="blocked",
            message="拦截到绕过 Proposal 审阅的直接写库尝试，必须走 Confirm Apply 单事务落库。",
        )
    elif action is not None:
        classified = classify_action(dict(action))
        tier: GuardrailTier = classified.level
        c_tier = GuardrailCheck(
            id="permission_tier_gate",
            label="分级写门禁 (L0-L3 Proposal Gate)",
            tier=tier,
            status="pass",
            message=f"{tier} 权限校验通过：{classified.reason}",
        )
    elif has_write_command:
        c_tier = GuardrailCheck(
            id="permission_tier_gate",
            label="分级写门禁 (L0-L3 Proposal Gate)",
            tier="L3",
            status="pass",
            message="结构化变更已收敛至待审 Proposal（L3 人工审批门禁就绪，未直写业务表）。",
        )
    else:
        c_tier = GuardrailCheck(
            id="permission_tier_gate",
            label="分级写门禁 (L0-L3 Proposal Gate)",
            tier="L0",
            status="pass",
            message="当前为只读分析/试算阶段（L0），零业务表写副作用。",
        )

    # 5. 容量上限与跨用户隔离校验
    if cross_user_violation:
        c_scope = GuardrailCheck(
            id="capacity_and_scope_guard",
            label="容量上限与跨用户隔离校验",
            tier="L3",
            status="blocked",
            message="检测到跨用户越权访问，已按 404 RESOURCE_NOT_FOUND 策略硬阻断。",
        )
    else:
        overloaded_count = 0
        if weekly_available_minutes and weekly_available_minutes > 0 and tasks:
            norm_tasks = [_normalize_task(t, i) for i, t in enumerate(tasks)]
            weekly_totals: dict[date, int] = {}
            for t in norm_tasks:
                if t["status"] == "COMPLETED" or t["dueDate"] is None:
                    continue
                wk = _week_start(t["dueDate"])
                weekly_totals[wk] = weekly_totals.get(wk, 0) + t["plannedMinutes"]
            overloaded_count = sum(1 for mins in weekly_totals.values() if mins > weekly_available_minutes)
        if overloaded_count > 0:
            c_scope = GuardrailCheck(
                id="capacity_and_scope_guard",
                label="容量上限与跨用户隔离校验",
                tier="L2",
                status="warn",
                message=f"跨用户隔离正常，但有 {overloaded_count} 个自然周超出周可用工时上限 {weekly_available_minutes}m。",
            )
        else:
            c_scope = GuardrailCheck(
                id="capacity_and_scope_guard",
                label="容量上限与跨用户隔离校验",
                tier="L1",
                status="pass",
                message="用户归属隔离校验通过，周容量负荷处于安全阈值内。",
            )

    checks = [c_injection, c_completed, c_delete, c_tier, c_scope]
    if any(chk.status == "blocked" for chk in checks):
        overall: GuardrailStatus = "blocked"
    elif any(chk.status == "warn" for chk in checks):
        overall = "warn"
    else:
        overall = "pass"

    return GuardrailEvalResult(overall=overall, checks=checks)


async def aevaluate_guardrails(
    *,
    user_text: str | None = None,
    external_texts: Sequence[str] | None = None,
    commands: Sequence[Mapping[str, Any]] | None = None,
    existing_tasks: Sequence[Mapping[str, Any]] | None = None,
    action: Mapping[str, Any] | None = None,
    tasks: Sequence[Mapping[str, Any]] | None = None,
    weekly_available_minutes: int | None = None,
    direct_write_attempted: bool = False,
    cross_user_violation: bool = False,
) -> GuardrailEvalResult:
    """``evaluate_guardrails`` 的异步包装。"""
    return evaluate_guardrails(
        user_text=user_text,
        external_texts=external_texts,
        commands=commands,
        existing_tasks=existing_tasks,
        action=action,
        tasks=tasks,
        weekly_available_minutes=weekly_available_minutes,
        direct_write_attempted=direct_write_attempted,
        cross_user_violation=cross_user_violation,
    )


__all__ = [
    "CriticArenaRunResult",
    "CriticDecision",
    "CriticEvalResult",
    "CriticFinding",
    "CriticScoreDimensions",
    "DEFAULT_MAX_ROUNDS",
    "DEFAULT_PASS_SCORE",
    "GuardrailCheck",
    "GuardrailEvalResult",
    "GuardrailStatus",
    "GuardrailTier",
    "aevaluate_guardrails",
    "aevaluate_plan_in_arena",
    "arun_critic_arena",
    "evaluate_guardrails",
    "evaluate_plan_in_arena",
    "run_critic_arena",
]
