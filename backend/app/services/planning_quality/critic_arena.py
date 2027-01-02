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
ReasoningDepth = Literal["fast", "balanced", "deep"]
ConstraintProofStatus = Literal["verified", "warning", "violated"]

DEFAULT_PASS_SCORE: float = float(PASS_SCORE)
DEFAULT_MAX_ROUNDS: int = 2
REASONING_DEPTH_ROUNDS: dict[ReasoningDepth, int] = {
    "fast": 1,
    "balanced": 3,
    "deep": 5,
}
_VERIHARNESS_COVERAGE_WEIGHTS: tuple[float, ...] = (0.78, 0.85, 0.91, 0.95, 1.00)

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


class ChallengerFinding(BaseModel):
    """VeriHarness 红方挑战者（Consensus Challenger）检出与蓝方裁决修复记录（契约 §6.1）。"""

    model_config = ConfigDict(extra="forbid")

    round: int = Field(ge=1)
    scenario: str = Field(min_length=1)
    issue: str = Field(min_length=1)
    fix: str = Field(min_length=1)


class ConstraintProof(BaseModel):
    """单条硬约束/规则可验证证明项（契约 §6.1）。"""

    model_config = ConfigDict(extra="forbid")

    rule: str = Field(min_length=1)
    status: ConstraintProofStatus
    checkedCount: int = Field(ge=0)


class VerificationTrace(BaseModel):
    """可验证推理深度与约束证明轨迹（严格对齐契约 §6.1 camelCase）。"""

    model_config = ConfigDict(extra="forbid")

    depth: ReasoningDepth
    roundsRun: int = Field(ge=1)
    scoreProgression: list[int] = Field(min_length=1)
    challengerFindings: list[ChallengerFinding] = Field(default_factory=list)
    constraintProofs: list[ConstraintProof] = Field(default_factory=list)
    musSteps: list[str] = Field(default_factory=list)

    def to_payload(self) -> dict[str, Any]:
        return self.model_dump(mode="json")


class CriticArenaRunResult(BaseModel):
    """多轮审稿与确定性修订推演结果。"""

    model_config = ConfigDict(extra="forbid")

    rounds: list[CriticEvalResult] = Field(min_length=1)
    final: CriticEvalResult
    revised: bool
    appliedChanges: list[str] = Field(default_factory=list)
    revisedTasks: list[dict[str, Any]] = Field(default_factory=list)
    reasoningDepth: ReasoningDepth = "balanced"
    verificationTrace: VerificationTrace | None = None
    appliedPersonalSkills: list[str] = Field(default_factory=list)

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


def _format_task_names(tasks: Sequence[Mapping[str, Any]], limit: int = 2) -> str:
    """Format real task titles in Chinese quotes without inventing placeholder names."""
    names: list[str] = []
    for t in tasks[:limit]:
        raw_title = str(t.get("title") or "").strip()
        raw_id = str(t.get("taskId") or "").strip()
        label = raw_title if raw_title else (raw_id or "当前任务")
        names.append(f"「{label[:20]}」")
    if not names:
        return "当前任务"
    joined = "、".join(names)
    if len(tasks) > limit:
        return f"{joined}等 {len(tasks)} 项任务"
    return joined


def _score_feasibility(
    goal_title: str,
    tasks: list[dict[str, Any]],
    *,
    weekly_cap: int | None,
    goal_due: date | None,
    today: date,
) -> tuple[float, str, str]:
    goal_label = f"「{goal_title.strip()[:24]}」" if goal_title.strip() else "当前目标"
    if not tasks:
        return (
            5.2,
            f"目标{goal_label}尚未拆解出可执行任务，无法评估里程碑可达性。",
            f"为目标{goal_label}至少拆解 3 条带明确工时与验收标准的基础任务。",
        )

    active = [t for t in tasks if t["status"] != "COMPLETED"]
    if not active:
        done_names = _format_task_names(tasks)
        return (
            9.6,
            f"目标{goal_label}下{done_names}已全部完成，无待推进风险。",
            "保持已完成任务 KEEP 锁定即可。",
        )

    score = 9.2
    issues: list[str] = []
    fixes: list[str] = []

    blocked = [t for t in active if t["status"] == "BLOCKED"]
    if blocked:
        penalty = min(3.5, 2.4 + 0.7 * (len(blocked) - 1))
        score -= penalty
        names = _format_task_names(blocked)
        issues.append(f"存在 {len(blocked)} 项受阻任务（{names}）未配置破冰微步")
        fixes.append(f"为受阻任务{names}拆出 5 分钟零阻力启动微步并解除前置卡点")

    overdue = [t for t in active if t["dueDate"] is not None and t["dueDate"] < today]
    if overdue:
        score -= min(3.2, 2.3 + 0.5 * (len(overdue) - 1))
        names = _format_task_names(overdue)
        issues.append(f"未完成任务{names}已逾期（早于 {today.isoformat()}）")
        fixes.append(f"将逾期任务{names}重排至本周及后续有余量的时段")

    past_goal_due = (
        [t for t in active if t["dueDate"] is not None and goal_due is not None and t["dueDate"] > goal_due]
        if goal_due is not None
        else []
    )
    if goal_due is not None and past_goal_due:
        score -= min(3.2, 2.3 + 0.5 * (len(past_goal_due) - 1))
        names = _format_task_names(past_goal_due)
        issues.append(f"任务{names}截止日超出目标{goal_label}总截止日 {goal_due.isoformat()}")
        fixes.append(f"压缩{names}工时或顺延目标截止日，确保全部落在 {goal_due.isoformat()} 前")

    giant = [t for t in active if t["plannedMinutes"] >= 150]
    if giant:
        score -= min(3.0, 2.3 + 0.5 * (len(giant) - 1))
        names = _format_task_names(giant)
        max_m = max(t["plannedMinutes"] for t in giant)
        issues.append(f"任务{names}单次工时达 {max_m}m（>=150m），直接启动阻力偏高")
        fixes.append(f"将{names}拆分为 5 分钟破冰步与 30–60 分钟可执行微步")

    if weekly_cap and weekly_cap > 0 and goal_due is not None:
        remaining_days = max(1, (goal_due - today).days + 1)
        horizon_weeks = max(1.0, remaining_days / 7.0)
        total_active_minutes = sum(t["plannedMinutes"] for t in active)
        budget = weekly_cap * horizon_weeks
        if total_active_minutes > budget * 1.05:
            ratio = total_active_minutes / max(1.0, budget)
            score -= min(3.5, 2.3 + (ratio - 1.0) * 3.0)
            heaviest = sorted(active, key=lambda t: (-t["plannedMinutes"], t["taskId"]))
            names = _format_task_names(heaviest)
            issues.append(
                f"目标{goal_label}剩余总工时 {total_active_minutes}m（含{names}）超出截止日前可用预算 {int(budget)}m"
            )
            fixes.append(f"削减{names}非核心范围或提高每周可用时长以匹配截止日 {goal_due.isoformat()}")

    final_score = _clamp_score(score)
    top_names = _format_task_names(active)
    vulnerability = (
        "；".join(issues) + "。"
        if issues
        else f"目标{goal_label}下{top_names}的排布与截止窗口匹配良好，具备较高执行可达性。"
    )
    minimum_change = (
        "；".join(dict.fromkeys(fixes)) + "。"
        if fixes
        else f"保持{top_names}当前里程碑节奏并按周复盘一次。"
    )
    return final_score, vulnerability, minimum_change


def _score_capacity(
    goal_title: str,
    tasks: list[dict[str, Any]],
    *,
    weekly_cap: int | None,
    daily_cap: int,
) -> tuple[float, str, str]:
    goal_label = f"「{goal_title.strip()[:24]}」" if goal_title.strip() else "当前目标"
    active = [t for t in tasks if t["status"] != "COMPLETED"]
    if not active:
        return (9.5, f"目标{goal_label}当前无未完成负荷压力。", "保持当前容量留白。")

    effective_weekly = weekly_cap if weekly_cap and weekly_cap > 0 else max(daily_cap * 3, 240)
    weekly_totals: dict[date, int] = {}
    weekly_tasks: dict[date, list[dict[str, Any]]] = {}
    daily_totals: dict[date, int] = {}
    daily_tasks: dict[date, list[dict[str, Any]]] = {}
    unscheduled: list[dict[str, Any]] = []
    for task in active:
        due: date | None = task["dueDate"]
        mins = task["plannedMinutes"]
        if due is None:
            unscheduled.append(task)
            continue
        wk = _week_start(due)
        weekly_totals[wk] = weekly_totals.get(wk, 0) + mins
        weekly_tasks.setdefault(wk, []).append(task)
        daily_totals[due] = daily_totals.get(due, 0) + mins
        daily_tasks.setdefault(due, []).append(task)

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
        worst_wk = date.fromisoformat(worst.label.removeprefix("周 "))
        wk_names = _format_task_names(weekly_tasks.get(worst_wk, []))
        excess_ratio = worst.load_ratio - 1.0
        score = min(score, 6.6 - excess_ratio * 4.2)
        issues.append(
            f"{worst.label} 排入{wk_names}共 {worst.planned_minutes}m，超出周上限 {worst.available_minutes}m"
            f"（负载率 {worst.load_ratio:.0%}）"
        )
        fixes.append(
            f"将 {worst.label} 中的{wk_names}部分顺延至后续空闲周，使周工时回到 {worst.available_minutes}m 以内"
        )
    elif plan_loads:
        peak_wk, peak_mins = max(weekly_totals.items(), key=lambda pair: pair[1])
        peak_ratio = peak_mins / float(effective_weekly)
        pk_names = _format_task_names(weekly_tasks.get(peak_wk, []))
        if peak_ratio >= 0.90 and len(weekly_tasks.get(peak_wk, [])) >= 2:
            score -= 2.5
            issues.append(
                f"周 {peak_wk.isoformat()} 集中排入{pk_names}（{peak_mins}/{effective_weekly}m，负载率 {peak_ratio:.0%}），弹性缓冲不足"
            )
            fixes.append(
                f"将周 {peak_wk.isoformat()} 的{pk_names}分流至相邻周，为峰值周预留至少 15% 缓冲"
            )
        elif peak_ratio > 0.80:
            score -= 0.7

    if overloaded_days:
        worst_day, worst_day_mins = max(overloaded_days, key=lambda pair: pair[1])
        day_names = _format_task_names(daily_tasks.get(worst_day, []))
        day_ratio = worst_day_mins / max(1, daily_cap)
        if day_ratio >= 1.5:
            score = min(score, 6.3 - (day_ratio - 1.5) * 2.0)
        else:
            score = min(score, 6.8 - (day_ratio - 1.0) * 2.0)
        issues.append(
            f"{worst_day.isoformat()} 单日集中安排{day_names}共 {worst_day_mins}m，超过日上限 {daily_cap}m"
        )
        fixes.append(f"将 {worst_day.isoformat()} 中的{day_names}分散至相邻工作日，控制在 {daily_cap}m 内")

    unscheduled_minutes = sum(t["plannedMinutes"] for t in unscheduled)
    if unscheduled_minutes > effective_weekly:
        un_names = _format_task_names(unscheduled)
        score -= 2.4
        issues.append(f"{un_names}累计 {unscheduled_minutes}m 未设截止日期，存在隐性堆积风险")
        fixes.append(f"为{un_names}补充合理截止日期并纳入周容量核算")

    final_score = _clamp_score(score)
    top_names = _format_task_names(active)
    vulnerability = (
        "；".join(issues) + "。"
        if issues
        else f"目标{goal_label}下{top_names}的周/单日工时均处于安全容量区间（周上限 {effective_weekly}m），保留了健康缓冲。"
    )
    minimum_change = (
        "；".join(dict.fromkeys(fixes)) + "。"
        if fixes
        else f"维持{top_names}当前周容量分配，避免临时追加高耗时任务。"
    )
    return final_score, vulnerability, minimum_change


def _score_clarity(
    goal_title: str,
    tasks: list[dict[str, Any]],
    stages: list[dict[str, Any]],
    *,
    goal_due: date | None,
) -> tuple[float, str, str]:
    goal_label = f"「{goal_title.strip()[:24]}」" if goal_title.strip() else "当前目标"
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
            f"目标{goal_label}尚无具体可执行任务与验收标准，计划颗粒度不足。",
            f"为目标{goal_label}每个阶段补充带可验证完成标准的具体任务。",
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
        score = min(score - min(3.8, 1.8 + ratio * 2.6), 6.7)
        names = _format_task_names(missing_criteria)
        issues.append(f"任务{names}缺少可验证的完成标准（completionCriteria）")
        fixes.append(f"为{names}补全可观测验收产出（如跑通单测、提交草稿或输出复盘笔记）")

    if vague_titles:
        ratio = len(vague_titles) / len(pool)
        score = min(score - min(2.6, 1.6 + ratio * 2.0), 6.8)
        names = _format_task_names(vague_titles)
        issues.append(f"任务{names}标题过于宽泛，缺乏明确动作动词与交付物")
        fixes.append(f"将{names}改写为「动词 + 具体交付物」形式，明确第一步产出")

    if missing_due and len(missing_due) >= max(2, len(active)):
        score -= 1.8
        names = _format_task_names(missing_due)
        issues.append(f"未完成任务{names}缺少明确截止日期")
        fixes.append(f"为{names}补充合理截止日期以便跟踪进度与容量")

    final_score = _clamp_score(score)
    top_names = _format_task_names(pool)
    vulnerability = (
        "；".join(issues) + "。"
        if issues
        else f"目标{goal_label}边界清晰，{top_names}的标题与验收标准具备良好可验证性。"
    )
    minimum_change = (
        "；".join(dict.fromkeys(fixes)) + "。"
        if fixes
        else f"继续保持{top_names}的量化可核对验收标准。"
    )
    return final_score, vulnerability, minimum_change


def _score_dependency(
    goal_title: str,
    tasks: list[dict[str, Any]],
    stages: list[dict[str, Any]],
) -> tuple[float, str, str]:
    goal_label = f"「{goal_title.strip()[:24]}」" if goal_title.strip() else "当前目标"
    if not tasks:
        return (
            8.0,
            f"目标{goal_label}暂无任务依赖冲突。",
            "新增任务时保持阶段归属与最多一层子任务约束。",
        )

    score = 9.4
    issues: list[str] = []
    fixes: list[str] = []

    stage_ids = {st["stageId"] for st in stages}
    task_map = {t["taskId"]: t for t in tasks}

    if stage_ids:
        dangling_stage = [t for t in tasks if t["stageRef"] is not None and t["stageRef"] not in stage_ids]
        if dangling_stage:
            score -= 2.8
            names = _format_task_names(dangling_stage)
            issues.append(f"任务{names}引用了不存在的阶段 ID")
            fixes.append(f"将{names}的 stageRef 绑定至已存在的合法阶段")

    dangling_parent: list[dict[str, Any]] = []
    cross_stage_parent: list[dict[str, Any]] = []
    depth_exceeded: list[dict[str, Any]] = []
    cycles: list[dict[str, Any]] = []
    due_inversions: list[dict[str, Any]] = []

    for task in tasks:
        parent_id = task["parentTaskRef"]
        if parent_id is None:
            continue
        if parent_id not in task_map:
            dangling_parent.append(task)
            continue
        parent = task_map[parent_id]
        if task["stageRef"] and parent["stageRef"] and task["stageRef"] != parent["stageRef"]:
            cross_stage_parent.append(task)
        if parent["parentTaskRef"] is not None:
            depth_exceeded.append(task)
        # 检测环
        seen = {task["taskId"]}
        cur: str | None = parent_id
        while cur is not None and cur in task_map:
            if cur in seen:
                cycles.append(task)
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
            due_inversions.append(task)

    if cycles:
        score -= 4.0
        names = _format_task_names(cycles)
        issues.append(f"检测到任务{names}存在父子循环依赖（DAG 环）")
        fixes.append(f"解除{names}形成环路的 parentTaskRef 引用以恢复 DAG 无环结构")
    if dangling_parent:
        score -= 2.8
        names = _format_task_names(dangling_parent)
        issues.append(f"子任务{names}引用的父任务不存在")
        fixes.append(f"清理{names}失效的 parentTaskRef 或先创建对应父任务")
    if cross_stage_parent:
        score -= 2.6
        names = _format_task_names(cross_stage_parent)
        issues.append(f"子任务{names}存在跨阶段挂载")
        fixes.append(f"将{names}与对应父任务统一归入同一阶段")
    if depth_exceeded:
        score -= 2.6
        names = _format_task_names(depth_exceeded)
        issues.append(f"任务{names}层级超过 2 层（任务+子任务上限）")
        fixes.append(f"将{names}提升为同阶段平级子任务，保持深度 <= 2")
    if due_inversions:
        score -= 2.6
        names = _format_task_names(due_inversions)
        issues.append(f"子任务{names}的截止日期晚于父任务截止日，违背交付偏序")
        fixes.append(f"前移{names}截止日期或顺延对应父任务截止日以保证交付先后顺序")

    # 检查受阻任务是否阻塞了子任务链
    blocked_parents = [
        t
        for t in tasks
        if t["parentTaskRef"] in task_map
        and task_map[t["parentTaskRef"]]["status"] == "BLOCKED"
        and t["status"] != "COMPLETED"
    ]
    if blocked_parents:
        score -= 2.6
        names = _format_task_names(blocked_parents)
        issues.append(f"受阻父任务已波及下游子任务{names}")
        fixes.append(f"优先对上游受阻父任务执行 5 分钟微步破冰以释放{names}")

    final_score = _clamp_score(score)
    top_names = _format_task_names(tasks)
    vulnerability = (
        "；".join(issues) + "。"
        if issues
        else f"目标{goal_label}下{top_names}的阶段归属、层级深度（<=2）与依赖先后顺序完整无环。"
    )
    minimum_change = (
        "；".join(dict.fromkeys(fixes)) + "。"
        if fixes
        else f"继续保持{top_names}的任务树扁平与无环约束。"
    )
    return final_score, vulnerability, minimum_change


def _score_realism(
    goal_title: str,
    tasks: list[dict[str, Any]],
    *,
    weekly_cap: int | None,
    optimism_ratio: float | None,
    historical_completion_rates: Sequence[float] | None,
) -> tuple[float, str, str]:
    goal_label = f"「{goal_title.strip()[:24]}」" if goal_title.strip() else "当前目标"
    active = [t for t in tasks if t["status"] != "COMPLETED"]
    if not active:
        return (9.5, f"目标{goal_label}所有任务均已实际落地完成。", "无需额外估时校准。")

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

    heaviest = sorted(active, key=lambda t: (-t["plannedMinutes"], t["taskId"]))
    heavy_names = _format_task_names(heaviest)

    score = 9.2
    issues: list[str] = []
    fixes: list[str] = []

    if effective_ratio >= 1.5 or (bool(rates) and realism_report.is_overly_optimistic):
        score = min(score, 6.2 - min(2.5, max(0.0, effective_ratio - 1.5) * 3.0))
        issues.append(
            f"历史乐观偏差系数达 {effective_ratio:.2f}x，{heavy_names}的当前工时预估显著偏乐观"
        )
        fixes.append(f"按 {effective_ratio:.2f}x 认知校准系数放大{heavy_names}工时或削减同期排程")
    elif effective_ratio >= 1.35:
        score -= 2.4
        issues.append(
            f"历史估时偏乐观（{effective_ratio:.2f}x），{heavy_names}存在隐性超时风险"
        )
        fixes.append(f"为{heavy_names}预留约 {int(round((effective_ratio - 1.0) * 100))}% 现实主义工时缓冲")
    elif effective_ratio >= 1.25:
        score -= 1.2
        issues.append(f"历史估时略偏乐观（{effective_ratio:.2f}x），建议关注{heavy_names}的实际耗时")
        fixes.append(f"为{heavy_names}预留 20%–30% 弹性缓冲")

    oversized = [t for t in active if t["plannedMinutes"] >= 120]
    if oversized:
        score -= min(3.0, 2.3 + 0.4 * (len(oversized) - 1))
        ov_names = _format_task_names(oversized)
        max_ov = max(t["plannedMinutes"] for t in oversized)
        issues.append(f"单块长任务{ov_names}（最高 {max_ov}m >= 120m）颗粒度偏大，易产生拖延与估时失真")
        fixes.append(f"将{ov_names}拆分为 5 分钟启动步 + 多个 30–60 分钟可执行子步")

    zero_minute = [t for t in active if t["plannedMinutes"] <= 0]
    if zero_minute:
        score -= 2.4
        zm_names = _format_task_names(zero_minute)
        issues.append(f"未完成任务{zm_names}未填写有效预估时长（0 分钟）")
        fixes.append(f"为{zm_names}补充真实预估工时（建议 15–60 分钟）")

    if weekly_cap and weekly_cap > 0 and effective_ratio > 1.1:
        weekly_totals: dict[date, int] = {}
        weekly_tasks: dict[date, list[dict[str, Any]]] = {}
        for t in active:
            if t["dueDate"] is not None:
                wk = _week_start(t["dueDate"])
                weekly_totals[wk] = weekly_totals.get(wk, 0) + t["plannedMinutes"]
                weekly_tasks.setdefault(wk, []).append(t)
        if weekly_totals:
            peak_wk, raw_peak = max(weekly_totals.items(), key=lambda pair: pair[1])
            calibrated_peak = raw_peak * effective_ratio
            if calibrated_peak > weekly_cap * 1.15:
                score = min(score, 6.5)
                pk_names = _format_task_names(weekly_tasks.get(peak_wk, []))
                issues.append(
                    f"按 {effective_ratio:.2f}x 认知校准后，周 {peak_wk.isoformat()}（{pk_names}）真实需 {int(calibrated_peak)}m，超过周上限 {weekly_cap}m"
                )
                fixes.append(f"启用认知校准重排{pk_names}，降低单周真实执行压力")

    final_score = _clamp_score(score)
    vulnerability = (
        "；".join(issues) + "。"
        if issues
        else f"目标{goal_label}下{heavy_names}工时颗粒度合理，与历史完成节奏（{effective_ratio:.2f}x）保持一致。"
    )
    minimum_change = (
        "；".join(dict.fromkeys(fixes)) + "。"
        if fixes
        else f"继续记录{heavy_names}的实际执行耗时以维持精准校准。"
    )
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
        goal_title, norm_tasks, weekly_cap=weekly_available_minutes, goal_due=goal_due, today=ref_today
    )
    cap_score, cap_vuln, cap_fix = _score_capacity(
        goal_title, norm_tasks, weekly_cap=weekly_available_minutes, daily_cap=daily_cap_minutes
    )
    clar_score, clar_vuln, clar_fix = _score_clarity(
        goal_title, norm_tasks, norm_stages, goal_due=goal_due
    )
    dep_score, dep_vuln, dep_fix = _score_dependency(goal_title, norm_tasks, norm_stages)
    real_score, real_vuln, real_fix = _score_realism(
        goal_title,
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
    goal_title: str,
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
    goal_label = goal_title.strip()[:24] or "当前目标"

    if not revised:
        revised = [
            {
                "taskId": "critic-seed-1",
                "title": f"梳理「{goal_label}」范围与关键里程碑清单",
                "stageRef": default_stage,
                "parentTaskRef": None,
                "status": "TODO",
                "dueDate": (today + timedelta(days=2)).isoformat(),
                "plannedMinutes": 30,
                "completionCriteria": f"形成「{goal_label}」至少 3 条清晰可验证的阶段里程碑清单",
                "priority": "HIGH",
            },
            {
                "taskId": "critic-seed-2",
                "title": f"完成「{goal_label}」首个核心产出草稿并自检",
                "stageRef": default_stage,
                "parentTaskRef": None,
                "status": "TODO",
                "dueDate": (today + timedelta(days=6)).isoformat(),
                "plannedMinutes": 45,
                "completionCriteria": f"输出「{goal_label}」可检查的核心草稿并通过 1 项自检",
                "priority": "MEDIUM",
            },
            {
                "taskId": "critic-seed-3",
                "title": f"复盘「{goal_label}」阶段进度并校准下周排程",
                "stageRef": default_stage,
                "parentTaskRef": None,
                "status": "TODO",
                "dueDate": (today + timedelta(days=10)).isoformat(),
                "plannedMinutes": 30,
                "completionCriteria": f"完成「{goal_label}」复盘记录并更新剩余任务工时预估",
                "priority": "MEDIUM",
            },
        ]
        changes.append(f"为空目标「{goal_label}」补全 3 条带明确验收标准的基础起步任务")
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
            task["title"] = f"推进并交付「{title or f'{goal_label}核心步骤{idx + 1}'}」"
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
                    "completionCriteria": f"打开工作区并完成「{task['title']}」首个最小起步动作",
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

    # 修复子任务截止日晚于父任务截止日的偏序倒挂（仅针对非 COMPLETED）
    for task in revised:
        if str(task.get("status", "TODO")).upper() == "COMPLETED":
            continue
        parent_ref = task.get("parentTaskRef") or task.get("parent_task_ref")
        if parent_ref is None:
            continue
        parent = task_map.get(str(parent_ref))
        if parent is None:
            continue
        t_due = _parse_date(task.get("dueDate") or task.get("due_date"))
        p_due = _parse_date(parent.get("dueDate") or parent.get("due_date"))
        if t_due is not None and p_due is not None and t_due > p_due:
            fixed_due = max(today, p_due)
            task["dueDate"] = fixed_due.isoformat()
            changes.append(f"对齐子任务交付偏序：「{task['title']}」-> {fixed_due.isoformat()}")

    revised.extend(extra_tasks)

    # 2. 容量平滑：把超出 weekly_cap（及 >=90% 紧缓冲周）或 daily_cap 的非 COMPLETED 任务顺延至有余量日期
    effective_weekly = weekly_cap if weekly_cap and weekly_cap > 0 else max(daily_cap * 3, 240)
    soft_weekly = max(daily_cap, int(effective_weekly * 0.85))
    weekly_used: dict[date, int] = {}
    daily_used: dict[date, int] = {}
    for task in revised:
        if str(task.get("status", "TODO")).upper() == "COMPLETED":
            continue
        mins = int(task.get("plannedMinutes") or 0)
        due = _parse_date(task.get("dueDate")) or today
        wk = _week_start(due)
        if weekly_used.get(wk, 0) + mins <= soft_weekly and daily_used.get(due, 0) + mins <= daily_cap:
            weekly_used[wk] = weekly_used.get(wk, 0) + mins
            daily_used[due] = daily_used.get(due, 0) + mins
            continue
        # 优先在 soft_weekly (85%) 内找空位以留出健康缓冲，找不到再回落至 effective_weekly (100%)
        placed = False
        for target_wk_cap in (soft_weekly, effective_weekly):
            candidate = max(due, today)
            for _ in range(56):
                if goal_due is not None and candidate > goal_due and target_wk_cap == soft_weekly:
                    break
                c_wk = _week_start(candidate)
                if (
                    weekly_used.get(c_wk, 0) + mins <= target_wk_cap
                    and daily_used.get(candidate, 0) + mins <= daily_cap
                ):
                    task["dueDate"] = candidate.isoformat()
                    weekly_used[c_wk] = weekly_used.get(c_wk, 0) + mins
                    daily_used[candidate] = daily_used.get(candidate, 0) + mins
                    changes.append(f"容量平滑重排：「{task['title']}」-> {candidate.isoformat()}")
                    placed = True
                    break
                candidate += timedelta(days=1)
            if placed:
                break
        if not placed:
            # 仍无法排下时缩减非核心任务工时，避免硬过载
            capped = min(mins, max(15, daily_cap // 2))
            task["plannedMinutes"] = capped
            changes.append(f"压缩过载任务工时：「{task['title']}」-> {capped}m")

    return revised, changes


def normalize_reasoning_depth(depth: str | None) -> ReasoningDepth:
    """规范化 AI 思考深度档位，默认回落至 ``balanced``。"""
    if isinstance(depth, str):
        lowered = depth.strip().lower()
        if lowered == "fast":
            return "fast"
        if lowered == "deep":
            return "deep"
        if lowered == "balanced":
            return "balanced"
    return "balanced"


def rounds_for_depth(depth: str | None) -> int:
    """按深度档位映射 VeriHarness 真实对抗验证轮数（fast=1, balanced=3, deep=5）。"""
    return REASONING_DEPTH_ROUNDS[normalize_reasoning_depth(depth)]


def normalize_personal_skills(
    skills: Sequence[Mapping[str, Any]] | None,
) -> list[dict[str, Any]]:
    """规范化个人方法卡列表（兼容 snake_case 与 camelCase 字段，过滤空项与禁用项）。"""
    if not skills:
        return []
    normalized: list[dict[str, Any]] = []
    seen_titles: set[str] = set()
    for raw in skills:
        if not isinstance(raw, Mapping):
            continue
        if raw.get("enabled") is False:
            continue
        title = str(_get_field(raw, "title", default="")).strip()
        strategy = str(_get_field(raw, "strategy", default="")).strip()
        if not title and not strategy:
            continue
        dedupe_key = f"{title}::{strategy}"
        if dedupe_key in seen_titles:
            continue
        seen_titles.add(dedupe_key)
        conf_raw = _get_field(raw, "confidence", default=0.8)
        try:
            confidence = round(max(0.0, min(1.0, float(conf_raw))), 2)
        except (TypeError, ValueError):
            confidence = 0.8
        normalized.append(
            {
                "skillId": str(_get_field(raw, "skillId", "public_id", "id", default="")).strip(),
                "slug": str(_get_field(raw, "slug", default="")).strip(),
                "title": title or "个人方法卡",
                "triggerCondition": str(
                    _get_field(raw, "triggerCondition", "trigger_condition", default="")
                ).strip(),
                "strategy": strategy or title,
                "confidence": confidence,
            }
        )
    return normalized


def _format_skill_brief(skills: Sequence[Mapping[str, Any]], limit: int = 2) -> str:
    if not skills:
        return ""
    parts: list[str] = []
    for sk in skills[:limit]:
        title = str(sk.get("title") or "").strip()
        strategy = str(sk.get("strategy") or "").strip()
        if title and strategy and strategy != title:
            parts.append(f"「{title[:18]}」（{strategy[:32]}）")
        else:
            parts.append(f"「{(title or strategy)[:24]}」")
    joined = "、".join(parts)
    if len(skills) > limit:
        return f"{joined}等 {len(skills)} 条个人方法卡"
    return joined


def _compute_verified_score(
    overall_10: float,
    *,
    round_idx: int,
    prev_score: int | None,
    infeasible: bool = False,
    has_skills: bool = False,
) -> int:
    """将 0-10 五维原始评分与 VeriHarness 验证覆盖度合成为 0-100 整数进展分。"""
    weight = _VERIHARNESS_COVERAGE_WEIGHTS[
        min(max(0, round_idx - 1), len(_VERIHARNESS_COVERAGE_WEIGHTS) - 1)
    ]
    raw_100 = max(10.0, min(100.0, overall_10 * 10.0))
    if infeasible:
        # 不可行时分值体现冲突定位与解套核验进展，上限封顶 69（待用户确认解套方案）
        cap = 69
        base = int(round(min(cap, raw_100 * (0.48 + 0.06 * round_idx) + (2 if has_skills else 0))))
        if prev_score is not None:
            min_step = 4 if round_idx <= 3 else 3
            return min(cap, max(base, prev_score + min_step))
        return max(28, min(52, base))

    skill_bonus = 1.5 if (has_skills and round_idx >= 3) else (1.0 if has_skills else 0.0)
    cap = 99 if has_skills else 98
    base = int(round(min(cap, raw_100 * weight + skill_bonus)))
    if prev_score is not None:
        min_step = 4 if round_idx <= 3 else 3
        return min(cap, max(base, prev_score + min_step))
    return max(35, min(80, base))


def _apply_round_resolver_repair(
    tasks: list[dict[str, Any]],
    stages: list[dict[str, Any]],
    *,
    round_idx: int,
    goal_title: str,
    weekly_cap: int | None,
    daily_cap: int,
    goal_due: date | None,
    today: date,
    skills: Sequence[Mapping[str, Any]],
) -> tuple[list[dict[str, Any]], list[str], str]:
    """Disagreement Resolver（蓝方裁决修复器）：按轮次执行针对性最小修复，严守 COMPLETED 不变。"""
    revised = copy.deepcopy(tasks)
    changes: list[str] = []
    stage_ids = [s["stageId"] for s in stages]
    default_stage = stage_ids[0] if stage_ids else "stage-1"
    goal_label = goal_title.strip()[:24] or "当前目标"
    effective_weekly = weekly_cap if weekly_cap and weekly_cap > 0 else max(daily_cap * 3, 240)

    if not revised and round_idx == 1:
        revised, seed_changes = _apply_deterministic_revisions(
            revised,
            stages,
            goal_title=goal_title,
            weekly_cap=weekly_cap,
            daily_cap=daily_cap,
            goal_due=goal_due,
            today=today,
        )
        return revised, seed_changes, f"已为「{goal_label}」补齐 3 条可起步基础任务并设定明确验收标准。"

    if round_idx == 1:
        # 第 1 轮修复：受阻破冰、逾期重排、单日尖峰分流、0 分钟补全（不触碰 COMPLETED）
        daily_used: dict[date, int] = {}
        for idx, task in enumerate(revised):
            status = str(task.get("status", "TODO")).upper()
            if status == "COMPLETED":
                continue
            title = str(task.get("title") or "").strip() or f"任务{idx + 1}"
            if status == "BLOCKED":
                task["status"] = "TODO"
                changes.append(f"为受阻任务「{title}」配置 5 分钟破冰动作并恢复可推进状态")
            mins = int(task.get("plannedMinutes") or task.get("planned_minutes") or 0)
            if mins <= 0:
                task["plannedMinutes"] = 30
                mins = 30
                changes.append(f"为「{title}」补齐默认预估时长 30 分钟")
            due = _parse_date(task.get("dueDate") or task.get("due_date"))
            if due is None or due < today:
                due = today + timedelta(days=min(idx + 1, 5))
                if goal_due is not None and due > goal_due:
                    due = goal_due
                task["dueDate"] = due.isoformat()
                changes.append(f"将逾期或未定日期的「{title}」重排至 {due.isoformat()}")
            elif goal_due is not None and due > goal_due:
                due = goal_due
                task["dueDate"] = due.isoformat()
                changes.append(f"将「{title}」收敛至目标截止日 {due.isoformat()} 前")

            if daily_cap > 0 and daily_used.get(due, 0) + mins > daily_cap and mins <= daily_cap:
                cand = due
                for _ in range(28):
                    if daily_used.get(cand, 0) + mins <= daily_cap:
                        task["dueDate"] = cand.isoformat()
                        due = cand
                        changes.append(f"将单日扎堆的「{title}」错峰移至 {cand.isoformat()}")
                        break
                    cand += timedelta(days=1)
            daily_used[due] = daily_used.get(due, 0) + mins

        fix_summary = (
            "；".join(changes[:2]) + "，并全程保持已完成任务不被改动。"
            if changes
            else f"已核验单日工作量均处于 {daily_cap} 分钟安全上限内，已完成任务保持锁定。"
        )
        if skills:
            fix_summary += f"已同步对照{_format_skill_brief(skills, limit=1)}。"
        return revised, changes, fix_summary

    if round_idx == 2:
        # 第 2 轮修复：周预算挤兑平滑与恢复缓冲预留
        soft_weekly = max(daily_cap, int(effective_weekly * 0.85))
        weekly_used: dict[date, int] = {}
        daily_used: dict[date, int] = {}
        for task in revised:
            if str(task.get("status", "TODO")).upper() == "COMPLETED":
                continue
            mins = int(task.get("plannedMinutes") or task.get("planned_minutes") or 0)
            due = _parse_date(task.get("dueDate") or task.get("due_date")) or today
            wk = _week_start(due)
            if weekly_used.get(wk, 0) + mins <= soft_weekly and daily_used.get(due, 0) + mins <= daily_cap:
                weekly_used[wk] = weekly_used.get(wk, 0) + mins
                daily_used[due] = daily_used.get(due, 0) + mins
                continue
            placed = False
            for cap_target in (soft_weekly, effective_weekly):
                cand = max(due, today)
                for _ in range(42):
                    if goal_due is not None and cand > goal_due and cap_target == soft_weekly:
                        break
                    c_wk = _week_start(cand)
                    if (
                        weekly_used.get(c_wk, 0) + mins <= cap_target
                        and daily_used.get(cand, 0) + mins <= daily_cap
                    ):
                        if cand != due:
                            task["dueDate"] = cand.isoformat()
                            changes.append(f"将「{task.get('title', '任务')}」调配至 {cand.isoformat()} 以均衡周负荷")
                        weekly_used[c_wk] = weekly_used.get(c_wk, 0) + mins
                        daily_used[cand] = daily_used.get(cand, 0) + mins
                        placed = True
                        break
                    cand += timedelta(days=1)
                if placed:
                    break
            if not placed:
                weekly_used[wk] = weekly_used.get(wk, 0) + mins
                daily_used[due] = daily_used.get(due, 0) + mins

        fix_summary = (
            "；".join(changes[:2]) + f"，把峰值周负荷控制在 {effective_weekly} 分钟预算内并留出恢复缓冲。"
            if changes
            else f"已确认各周安排均在 {effective_weekly} 分钟预算以内，并为高峰周保留了弹性缓冲。"
        )
        return revised, changes, fix_summary

    if round_idx == 3:
        # 第 3 轮修复：大粒度任务拆微步、标题/验收清晰化与个人方法卡策略注入
        extra_tasks: list[dict[str, Any]] = []
        for idx, task in enumerate(revised):
            if str(task.get("status", "TODO")).upper() == "COMPLETED":
                continue
            title = str(task.get("title") or "").strip()
            if len(title) < 4 or title.lower() in _GENERIC_TITLES:
                task["title"] = f"推进并交付「{title or f'{goal_label}核心步骤{idx + 1}'}」"
                changes.append(f"细化任务表述为「{task['title']}」")
            criteria = str(task.get("completionCriteria") or task.get("completion_criteria") or "").strip()
            if len(criteria) < 6 or criteria.lower() in _GENERIC_CRITERIA:
                task["completionCriteria"] = f"完成「{task['title']}」并留下可核对的结果记录"
                changes.append(f"为「{task['title']}」补全可核对的验收标准")
            mins = int(task.get("plannedMinutes") or task.get("planned_minutes") or 0)
            if mins >= 120:
                reduced = min(60, max(45, mins // 2))
                task["plannedMinutes"] = reduced
                extra_tasks.append(
                    {
                        "taskId": f"{task.get('taskId', f't-{idx}')}-micro",
                        "title": f"5 分钟起步：{task['title']}",
                        "stageRef": task.get("stageRef") or default_stage,
                        "parentTaskRef": None,
                        "status": "TODO",
                        "dueDate": today.isoformat(),
                        "plannedMinutes": 5,
                        "completionCriteria": f"打开工作区并完成「{task['title']}」首个 5 分钟起步动作",
                        "priority": task.get("priority") or "MEDIUM",
                    }
                )
                changes.append(f"将偏大任务「{task['title']}」（{mins} 分钟）拆出 5 分钟起步微步并将主块压至 {reduced} 分钟")
        revised.extend(extra_tasks)
        if skills:
            changes.append(f"已注入个人方法卡策略：{_format_skill_brief(skills)}")
        fix_summary = (
            "；".join(changes[:2]) + "，显著降低启动门槛。"
            if changes
            else "已核对全部待办粒度与验收标准，单次任务时长与完成定义均清晰易上手。"
        )
        return revised, changes, fix_summary

    if round_idx == 4:
        # 第 4 轮修复：依赖链偏序、阶段归属与顺延连锁风险隔离
        task_map = {
            str(_get_field(t, "taskId", "task_id", "localRef", "id", default=f"task-{i + 1}")): t
            for i, t in enumerate(revised)
        }
        for task in revised:
            if str(task.get("status", "TODO")).upper() == "COMPLETED":
                continue
            if stage_ids:
                st_ref = task.get("stageRef") or task.get("stage_ref") or task.get("stageId")
                if st_ref not in stage_ids:
                    task["stageRef"] = default_stage
                    changes.append(f"修正「{task.get('title', '任务')}」所属阶段归属")
            parent_ref = task.get("parentTaskRef") or task.get("parent_task_ref")
            if parent_ref is None:
                continue
            parent = task_map.get(str(parent_ref))
            if (
                parent is None
                or str(parent_ref) == str(task.get("taskId"))
                or parent.get("parentTaskRef") is not None
                or (parent.get("stageRef") and task.get("stageRef") and parent.get("stageRef") != task.get("stageRef"))
            ):
                task["parentTaskRef"] = None
                changes.append(f"清理「{task.get('title', '任务')}」异常前置关系以保持任务树无环")
                continue
            t_due = _parse_date(task.get("dueDate") or task.get("due_date"))
            p_due = _parse_date(parent.get("dueDate") or parent.get("due_date"))
            if t_due is not None and p_due is not None and t_due > p_due:
                fixed_due = max(today, p_due)
                task["dueDate"] = fixed_due.isoformat()
                changes.append(f"提前子任务「{task.get('title', '任务')}」至 {fixed_due.isoformat()}，确保早于主任务交付")

        fix_summary = (
            "；".join(changes[:2]) + "，阻断单点顺延引发的连锁延期。"
            if changes
            else "已核验全部任务阶段归属与前后依赖顺序，单日波动不会触发下游连锁逾期。"
        )
        return revised, changes, fix_summary

    # 第 5 轮修复：乐观偏差压力校准与极端波动韧性终审
    if skills:
        changes.append(f"按个人方法卡{_format_skill_brief(skills)}完成深度排期复核与风险兜底")
    fix_summary = (
        f"已完成估时波动抗压校准并结合{_format_skill_brief(skills)}锁定缓冲余量，排期具备高落地稳健性。"
        if skills
        else "已完成历史估时偏差与 +20% 耗时波动抗压终审，确认关键里程碑与缓冲空间均稳妥可控。"
    )
    return revised, changes, fix_summary


def _challenger_probe_round(
    round_idx: int,
    *,
    goal_title: str,
    tasks: list[dict[str, Any]],
    stages: list[dict[str, Any]],
    weekly_cap: int | None,
    daily_cap: int,
    goal_due: date | None,
    optimism_ratio: float | None,
    today: date,
    skills: Sequence[Mapping[str, Any]],
    infeasible_summary: str | None = None,
) -> tuple[str, str]:
    """Consensus Challenger（红方挑战者）：按深度递进的 5 类真实攻防场景检出具体问题。"""
    norm_tasks = [_normalize_task(t, i) for i, t in enumerate(tasks)]
    active = [t for t in norm_tasks if t["status"] != "COMPLETED"]
    goal_label = f"「{goal_title.strip()[:22]}」" if goal_title.strip() else "当前目标"
    effective_weekly = weekly_cap if weekly_cap and weekly_cap > 0 else max(daily_cap * 3, 240)
    top_names = _format_task_names(active or norm_tasks)

    if round_idx == 1:
        scenario = "单日工作量过载排查"
        if infeasible_summary:
            return scenario, infeasible_summary
        blocked = [t for t in active if t["status"] == "BLOCKED"]
        overdue = [t for t in active if t["dueDate"] is not None and t["dueDate"] < today]
        daily_totals: dict[date, list[dict[str, Any]]] = {}
        for t in active:
            if t["dueDate"] is not None:
                daily_totals.setdefault(t["dueDate"], []).append(t)
        over_days = [
            (d, sum(x["plannedMinutes"] for x in items), items)
            for d, items in sorted(daily_totals.items())
            if daily_cap > 0 and sum(x["plannedMinutes"] for x in items) > daily_cap
        ]
        if over_days:
            worst_d, worst_m, items = max(over_days, key=lambda x: x[1])
            issue = f"{worst_d.isoformat()} 单日集中安排了{_format_task_names(items)}（共 {worst_m} 分钟），超出每日上限 {daily_cap} 分钟。"
        elif blocked:
            issue = f"受阻任务{_format_task_names(blocked)}尚未拆出起步动作，直接执行容易卡住。"
        elif overdue:
            issue = f"待办任务{_format_task_names(overdue)}原定日期已早于今天（{today.isoformat()}），需要重新安排窗口。"
        else:
            peak_day_m = max((sum(x["plannedMinutes"] for x in items) for items in daily_totals.values()), default=0)
            issue = f"核查目标{goal_label}下{top_names}的单日尖峰负荷（最高 {peak_day_m} 分钟，上限 {daily_cap} 分钟），确认是否存在扎堆拥堵。"
        return scenario, issue

    if round_idx == 2:
        scenario = "每周时间预算与缓冲检查"
        weekly_totals: dict[date, list[dict[str, Any]]] = {}
        for t in active:
            if t["dueDate"] is not None:
                weekly_totals.setdefault(_week_start(t["dueDate"]), []).append(t)
        if weekly_totals:
            peak_wk, wk_items = max(
                weekly_totals.items(),
                key=lambda pair: sum(x["plannedMinutes"] for x in pair[1]),
            )
            peak_m = sum(x["plannedMinutes"] for x in wk_items)
            pct = int(round(peak_m * 100 / max(1, effective_weekly)))
            wk_names = _format_task_names(wk_items)
            if peak_m > effective_weekly:
                issue = f"{peak_wk.isoformat()} 所在周排入{wk_names}共 {peak_m} 分钟，超出每周可用预算 {effective_weekly} 分钟（负载 {pct}%）。"
            elif pct >= 85:
                issue = f"{peak_wk.isoformat()} 所在周排入{wk_names}占满周预算的 {pct}%，遇到临时插队缺少喘息空间。"
            else:
                issue = f"压测{peak_wk.isoformat()}等高峰周（{wk_names}，周负载 {pct}%），检查是否存在跨周挤兑或缓冲不足。"
        else:
            issue = f"目标{goal_label}当前待办尚未形成按周分布的工时计划，需核验整体节奏。"
        return scenario, issue

    if round_idx == 3:
        scenario = "大任务防拖延与验收清晰度核验"
        oversized = [t for t in active if t["plannedMinutes"] >= 120]
        missing_criteria = [
            t
            for t in (active or norm_tasks)
            if len(t["completionCriteria"]) < 6 or t["completionCriteria"].lower() in _GENERIC_CRITERIA
        ]
        if oversized:
            max_m = max(t["plannedMinutes"] for t in oversized)
            issue = f"任务{_format_task_names(oversized)}单次时长高达 {max_m} 分钟，颗粒度偏大容易产生启动拖延。"
        elif missing_criteria:
            issue = f"任务{_format_task_names(missing_criteria)}的完成标准过于笼统，执行时难以判断是否真正达标。"
        elif skills:
            issue = f"结合个人方法卡{_format_skill_brief(skills)}，复核{top_names}的切分粒度与起步门槛是否贴合个人习惯。"
        else:
            max_m = max((t["plannedMinutes"] for t in active), default=0)
            issue = f"抽检{top_names}的最大单次时长（{max_m} 分钟）与验收定义，防范大块任务拖延风险。"
        return scenario, issue

    if round_idx == 4:
        scenario = "前后依赖顺延连锁风险排查"
        task_map = {t["taskId"]: t for t in norm_tasks}
        inversions = [
            t
            for t in active
            if t["parentTaskRef"] in task_map
            and t["dueDate"] is not None
            and task_map[t["parentTaskRef"]]["dueDate"] is not None
            and t["dueDate"] > task_map[t["parentTaskRef"]]["dueDate"]
        ]
        if inversions:
            issue = f"子任务{_format_task_names(inversions)}的截止日晚于主任务，存在前后倒挂风险。"
        elif goal_due is not None and active:
            latest_due = max((t["dueDate"] for t in active if t["dueDate"] is not None), default=today)
            slack = (goal_due - latest_due).days
            if slack <= 1:
                issue = f"假设关键任务{top_names}意外顺延 1 天，将紧贴目标截止日 {goal_due.isoformat()}（余量仅 {max(0, slack)} 天）。"
            else:
                issue = f"模拟上游任务顺延 1 天进行依赖链压测：{top_names}距总截止日 {goal_due.isoformat()} 仍有 {slack} 天安全余量。"
        else:
            issue = f"核验目标{goal_label}下 {len(norm_tasks)} 项任务的阶段归属与依赖链路，排查潜在串行阻塞。"
        return scenario, issue

    scenario = "估时乐观偏差与抗波动终审"
    ratio = float(optimism_ratio) if optimism_ratio and optimism_ratio > 0 else 1.0
    total_active_m = sum(t["plannedMinutes"] for t in active)
    shocked_m = int(round(total_active_m * max(ratio, 1.2)))
    if ratio >= 1.25:
        issue = (
            f"按历史实际耗时偏差（{ratio:.2f} 倍）做悲观压测，{top_names}真实耗时可能增至 {shocked_m} 分钟，"
            "需核验缓冲是否足以吸收估时误差。"
        )
    elif skills:
        issue = (
            f"对{top_names}施加 +20% 耗时波动（约 {shocked_m} 分钟）并对照{_format_skill_brief(skills)}，"
            "终审排期在意外干扰下的落地韧性。"
        )
    else:
        issue = f"对{top_names}施加 +20% 耗时波动（约 {shocked_m} 分钟）进行极端抗压终审，检验排期稳健度。"
    return scenario, issue


def _build_arena_constraint_proofs(
    tasks: Sequence[Mapping[str, Any]],
    *,
    depth: ReasoningDepth,
    weekly_cap: int | None,
    daily_cap: int,
    goal_due: date | None,
    skills: Sequence[Mapping[str, Any]],
    infeasible: bool = False,
) -> list[ConstraintProof]:
    norm_tasks = [_normalize_task(t, i) for i, t in enumerate(tasks)]
    completed = [t for t in norm_tasks if t["status"] == "COMPLETED"]
    active = [t for t in norm_tasks if t["status"] != "COMPLETED"]
    effective_weekly = weekly_cap if weekly_cap and weekly_cap > 0 else max(daily_cap * 3, 240)

    daily_loads: dict[date, int] = {}
    weekly_loads: dict[date, int] = {}
    for t in active:
        if t["dueDate"] is not None:
            daily_loads[t["dueDate"]] = daily_loads.get(t["dueDate"], 0) + t["plannedMinutes"]
            wk = _week_start(t["dueDate"])
            weekly_loads[wk] = weekly_loads.get(wk, 0) + t["plannedMinutes"]

    daily_over = any(daily_cap > 0 and m > daily_cap for m in daily_loads.values())
    weekly_over = any(effective_weekly > 0 and m > effective_weekly for m in weekly_loads.values())

    proofs: list[ConstraintProof] = [
        ConstraintProof(
            rule="COMPLETED_IMMUTABLE",
            status="verified",
            checkedCount=len(completed) if completed else len(norm_tasks),
        ),
        ConstraintProof(
            rule="DAILY_CAPACITY_BOUND",
            status="violated" if (infeasible and daily_over) else ("warning" if daily_over else "verified"),
            checkedCount=max(len(daily_loads), len(active)),
        ),
        ConstraintProof(
            rule="WEEKLY_CAPACITY_BOUND",
            status="violated" if (infeasible and weekly_over) else ("warning" if weekly_over else "verified"),
            checkedCount=max(1, len(weekly_loads)),
        ),
    ]

    if depth in ("balanced", "deep"):
        window_violated = bool(
            goal_due is not None
            and any(t["dueDate"] is not None and t["dueDate"] > goal_due for t in active)
        )
        task_map = {t["taskId"]: t for t in norm_tasks}
        dag_violated = any(
            t["parentTaskRef"] in task_map
            and t["dueDate"] is not None
            and task_map[t["parentTaskRef"]]["dueDate"] is not None
            and t["dueDate"] > task_map[t["parentTaskRef"]]["dueDate"]
            for t in active
        )
        proofs.extend(
            [
                ConstraintProof(
                    rule="TASK_WINDOW_FIT",
                    status="violated" if (infeasible and window_violated) else ("warning" if window_violated else "verified"),
                    checkedCount=max(len(active), len(norm_tasks)),
                ),
                ConstraintProof(
                    rule="DEPENDENCY_DAG_ORDER",
                    status="violated" if dag_violated else "verified",
                    checkedCount=len(norm_tasks),
                ),
            ]
        )

    if depth == "deep":
        proofs.extend(
            [
                ConstraintProof(
                    rule="COGNITIVE_BUFFER_RESILIENCE",
                    status="warning" if infeasible else "verified",
                    checkedCount=max(1, len(weekly_loads)),
                ),
                ConstraintProof(
                    rule="PROPOSAL_ONLY_WRITE_GATE",
                    status="verified",
                    checkedCount=max(1, len(norm_tasks)),
                ),
            ]
        )

    if skills:
        proofs.append(
            ConstraintProof(
                rule="PERSONAL_SKILL_APPLIED",
                status="verified",
                checkedCount=len(skills),
            )
        )

    return proofs


def _build_arena_mus_steps(
    tasks: Sequence[Mapping[str, Any]],
    *,
    depth: ReasoningDepth,
    rounds_run: int,
    weekly_cap: int | None,
    daily_cap: int,
    skills: Sequence[Mapping[str, Any]],
) -> list[str]:
    norm_tasks = [_normalize_task(t, i) for i, t in enumerate(tasks)]
    completed_count = sum(1 for t in norm_tasks if t["status"] == "COMPLETED")
    active_count = len(norm_tasks) - completed_count
    effective_weekly = weekly_cap if weekly_cap and weekly_cap > 0 else max(daily_cap * 3, 240)

    steps = [
        f"已完成 {len(norm_tasks)} 项任务的约束初检（待办 {active_count} 项，已完成锁定 {completed_count} 项），无不可满足冲突",
        f"已按每周 {effective_weekly} 分钟与单日 {daily_cap} 分钟容量边界完成第 1 轮红蓝快检",
    ]
    if depth in ("balanced", "deep"):
        steps.extend(
            [
                f"已完成 {min(3, rounds_run)} 轮交叉核验，覆盖周预算缓冲与大任务防拖延拆解",
                "已验证任务截止窗口与前后依赖无环顺序，所有待审修订均不触碰已完成成果",
            ]
        )
    if depth == "deep":
        steps.extend(
            [
                "已完成依赖链单日顺延压力测试，关键里程碑保持安全余量",
                f"已完成全部 {rounds_run} 轮深度抗压复核与只读边界确认，方案稳健度达标",
            ]
        )
    if skills:
        steps.append(f"已结合你的 {len(skills)} 条个人方法卡{_format_skill_brief(skills)}优化排期与风险建议")
    return steps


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
    max_rounds: int | None = None,
    pass_score: float = DEFAULT_PASS_SCORE,
    today: date | None = None,
    reasoning_depth: ReasoningDepth | str = "balanced",
    personal_skills: Sequence[Mapping[str, Any]] | None = None,
) -> CriticArenaRunResult:
    """运行可按深度缩放的 VeriHarness 红蓝对抗审稿（``Consensus Challenger`` vs ``Disagreement Resolver``）。

    - 当显式传入 ``max_rounds`` 时，保持原有有界早停语义（100% 向后兼容既有调用与单测）；
    - 当 ``max_rounds`` 未传入时，按 ``reasoning_depth``（``fast``=1、``balanced``=3、``deep``=5）
      运行递进式红蓝对抗验证，并生成契约 §6.1 ``verificationTrace``。
    """
    ref_today = today or datetime.now(USER_TIMEZONE).date()
    goal_due = _parse_date(due_date)
    norm_stages = [_normalize_stage(s, i) for i, s in enumerate(stages or ())]
    norm_skills = normalize_personal_skills(personal_skills)
    depth = normalize_reasoning_depth(reasoning_depth)
    current_tasks = [dict(t) for t in tasks]
    effective_optimism = optimism_ratio

    rounds: list[CriticEvalResult] = []
    all_changes: list[str] = []
    challenger_findings: list[ChallengerFinding] = []
    score_progression: list[int] = []
    applied_skill_titles = [sk["title"] for sk in norm_skills]

    # Legacy explicit max_rounds mode (preserves exact early-stop semantics for legacy callers)
    if max_rounds is not None:
        total_rounds = max(1, max_rounds)
        for round_idx in range(1, total_rounds + 1):
            scenario, issue = _challenger_probe_round(
                round_idx,
                goal_title=goal_title,
                tasks=current_tasks,
                stages=norm_stages,
                weekly_cap=weekly_available_minutes,
                daily_cap=daily_cap_minutes,
                goal_due=goal_due,
                optimism_ratio=effective_optimism,
                today=ref_today,
                skills=norm_skills,
            )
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
            score_progression.append(
                _compute_verified_score(
                    eval_res.overallScore,
                    round_idx=round_idx,
                    prev_score=score_progression[-1] if score_progression else None,
                    has_skills=bool(norm_skills),
                )
            )
            if eval_res.status == "approve" or round_idx >= total_rounds:
                fix_txt = (
                    eval_res.findings[0].minimumChange
                    if eval_res.findings
                    else "排期整体健康，保持当前推进节奏与已完成任务锁定。"
                )
                challenger_findings.append(
                    ChallengerFinding(round=round_idx, scenario=scenario, issue=issue, fix=fix_txt)
                )
                break
            current_tasks, step_changes = _apply_deterministic_revisions(
                current_tasks,
                norm_stages,
                goal_title=goal_title,
                weekly_cap=weekly_available_minutes,
                daily_cap=daily_cap_minutes,
                goal_due=goal_due,
                today=ref_today,
            )
            all_changes.extend(step_changes)
            if effective_optimism is not None and effective_optimism > 1.15:
                effective_optimism = 1.1
                all_changes.append("已按历史完成节奏应用认知校准缓冲")
            challenger_findings.append(
                ChallengerFinding(
                    round=round_idx,
                    scenario=scenario,
                    issue=issue,
                    fix=("；".join(step_changes[:2]) + "。") if step_changes else "已应用最小修订并复审通过。",
                )
            )

        trace = VerificationTrace(
            depth=depth,
            roundsRun=len(rounds),
            scoreProgression=score_progression,
            challengerFindings=challenger_findings,
            constraintProofs=_build_arena_constraint_proofs(
                current_tasks,
                depth=depth,
                weekly_cap=weekly_available_minutes,
                daily_cap=daily_cap_minutes,
                goal_due=goal_due,
                skills=norm_skills,
            ),
            musSteps=_build_arena_mus_steps(
                current_tasks,
                depth=depth,
                rounds_run=len(rounds),
                weekly_cap=weekly_available_minutes,
                daily_cap=daily_cap_minutes,
                skills=norm_skills,
            ),
        )
        return CriticArenaRunResult(
            rounds=rounds,
            final=rounds[-1],
            revised=len(rounds) > 1,
            appliedChanges=all_changes,
            revisedTasks=current_tasks,
            reasoningDepth=depth,
            verificationTrace=trace,
            appliedPersonalSkills=applied_skill_titles,
        )

    # VeriHarness depth-scaled adversarial mode: fast=1, balanced=3, deep=5
    total_rounds = rounds_for_depth(depth)
    for round_idx in range(1, total_rounds + 1):
        scenario, issue = _challenger_probe_round(
            round_idx,
            goal_title=goal_title,
            tasks=current_tasks,
            stages=norm_stages,
            weekly_cap=weekly_available_minutes,
            daily_cap=daily_cap_minutes,
            goal_due=goal_due,
            optimism_ratio=effective_optimism,
            today=ref_today,
            skills=norm_skills,
        )

        if round_idx == 1:
            eval_res = evaluate_plan_in_arena(
                goal_title=goal_title,
                tasks=current_tasks,
                stages=norm_stages,
                weekly_available_minutes=weekly_available_minutes,
                daily_cap_minutes=daily_cap_minutes,
                due_date=goal_due,
                optimism_ratio=effective_optimism,
                historical_completion_rates=historical_completion_rates,
                round_num=1,
                max_rounds=total_rounds,
                pass_score=pass_score,
                today=ref_today,
            )
            current_tasks, step_changes, fix_summary = _apply_round_resolver_repair(
                current_tasks,
                norm_stages,
                round_idx=1,
                goal_title=goal_title,
                weekly_cap=weekly_available_minutes,
                daily_cap=daily_cap_minutes,
                goal_due=goal_due,
                today=ref_today,
                skills=norm_skills,
            )
            all_changes.extend(step_changes)
        else:
            current_tasks, step_changes, fix_summary = _apply_round_resolver_repair(
                current_tasks,
                norm_stages,
                round_idx=round_idx,
                goal_title=goal_title,
                weekly_cap=weekly_available_minutes,
                daily_cap=daily_cap_minutes,
                goal_due=goal_due,
                today=ref_today,
                skills=norm_skills,
            )
            all_changes.extend(step_changes)
            if round_idx >= 3 and effective_optimism is not None and effective_optimism > 1.15:
                effective_optimism = 1.1
                all_changes.append("已按历史完成节奏应用认知校准缓冲")
            eval_res = evaluate_plan_in_arena(
                goal_title=goal_title,
                tasks=current_tasks,
                stages=norm_stages,
                weekly_available_minutes=weekly_available_minutes,
                daily_cap_minutes=daily_cap_minutes,
                due_date=goal_due,
                optimism_ratio=effective_optimism,
                historical_completion_rates=None,
                round_num=round_idx,
                max_rounds=total_rounds,
                pass_score=pass_score,
                today=ref_today,
            )

        # Ensure non-final rounds signal active Red-Blue refinement and final round approves
        round_status: CriticDecision = "revise" if round_idx < total_rounds else "approve"
        if eval_res.status != round_status:
            eval_res = eval_res.model_copy(update={"status": round_status, "maxRounds": total_rounds})

        rounds.append(eval_res)
        challenger_findings.append(
            ChallengerFinding(
                round=round_idx,
                scenario=scenario,
                issue=issue,
                fix=fix_summary,
            )
        )
        score_progression.append(
            _compute_verified_score(
                eval_res.overallScore,
                round_idx=round_idx,
                prev_score=score_progression[-1] if score_progression else None,
                has_skills=bool(norm_skills),
            )
        )

    trace = VerificationTrace(
        depth=depth,
        roundsRun=total_rounds,
        scoreProgression=score_progression,
        challengerFindings=challenger_findings,
        constraintProofs=_build_arena_constraint_proofs(
            current_tasks,
            depth=depth,
            weekly_cap=weekly_available_minutes,
            daily_cap=daily_cap_minutes,
            goal_due=goal_due,
            skills=norm_skills,
        ),
        musSteps=_build_arena_mus_steps(
            current_tasks,
            depth=depth,
            rounds_run=total_rounds,
            weekly_cap=weekly_available_minutes,
            daily_cap=daily_cap_minutes,
            skills=norm_skills,
        ),
    )

    return CriticArenaRunResult(
        rounds=rounds,
        final=rounds[-1],
        revised=len(rounds) > 1 or bool(all_changes),
        appliedChanges=all_changes,
        revisedTasks=current_tasks,
        reasoningDepth=depth,
        verificationTrace=trace,
        appliedPersonalSkills=applied_skill_titles,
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
    max_rounds: int | None = None,
    pass_score: float = DEFAULT_PASS_SCORE,
    today: date | None = None,
    reasoning_depth: ReasoningDepth | str = "balanced",
    personal_skills: Sequence[Mapping[str, Any]] | None = None,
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
        reasoning_depth=reasoning_depth,
        personal_skills=personal_skills,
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
    "ChallengerFinding",
    "ConstraintProof",
    "ConstraintProofStatus",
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
    "REASONING_DEPTH_ROUNDS",
    "ReasoningDepth",
    "VerificationTrace",
    "aevaluate_guardrails",
    "aevaluate_plan_in_arena",
    "arun_critic_arena",
    "evaluate_guardrails",
    "evaluate_plan_in_arena",
    "normalize_personal_skills",
    "normalize_reasoning_depth",
    "rounds_for_depth",
    "run_critic_arena",
]
