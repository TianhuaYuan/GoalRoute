# Copied from CreamyLong/quill (Apache-2.0)，backend/packages/harness/quill/guardrails/adaptive_permissions.ts（``ToolPermissionCheck`` /
#   ``checkToolPermission``：按工具注解 readOnly / idempotent / destructive / openWorld 与权限等级判定是否需要审批）
#   与 guardrails/auto_review.ts（``RiskTier`` low / medium / high → ``AutoReviewDecision`` allow / require_authorization / deny，
#   ``parseReviewResponse`` 解析失败时 fail-safe 回退为 require_authorization）；
# 然后按 GoalRoute 适配：把 0–4 级信任与三档风险收敛为 IM 场景的 L1 / L2 / L3，映射到 ``app/services/chat.py`` 已有的
#   ``prepare_*`` 动作类型；不保留规则正则表与 LLM 审阅提示词（GoalRoute 的 Proposal 审阅已由后端重校验承担）。
"""风险分级表：``prepare_*`` 动作 → L1 直接写入（附撤销）/ L2 卡片确认 / L3 Proposal 审阅。"""

from __future__ import annotations

import json
import re
from typing import Any, Literal

from pydantic import BaseModel, Field

RiskLevel = Literal["L1", "L2", "L3"]
Decision = Literal["auto_write", "card_confirm", "proposal_review"]

_LEVEL_DECISION: dict[RiskLevel, Decision] = {
    "L1": "auto_write", "L2": "card_confirm", "L3": "proposal_review",
}

LEVEL_LABELS: dict[RiskLevel, str] = {
    "L1": "直接写入（可撤销）",
    "L2": "卡片确认",
    "L3": "Proposal 审阅",
}

# GoalRoute ``prepare_*`` 工具产出的动作类型（见 chat.py 中 ``ctx.deps.action = {"type": ...}``）。
ActionType = Literal[
    "goal_choice",
    "goal_handoff",
    "goal_creation",
    "reminder_window",
    "plan_review",
    "task_status",
    "task_edit",
    "execution_log",
    "goal_edit",
]

ACTION_TYPES: frozenset[str] = frozenset({
    "goal_choice", "goal_handoff", "goal_creation", "reminder_window", "plan_review",
    "task_status", "task_edit", "execution_log", "goal_edit",
})


class ToolPermissionCheck(BaseModel):
    """Copied from quill ``ToolPermissionCheck`` / ``AutoReviewResult`` 合并：是否需要审批、原因、命中规则。"""

    tool_name: str
    level: RiskLevel
    decision: Decision
    requires_approval: bool
    reason: str
    rule: str
    undo: dict[str, Any] | None = None  # L1 动作的撤销描述


def _check(
    tool_name: str, level: RiskLevel, reason: str, rule: str,
    *, undo: dict[str, Any] | None = None,
) -> ToolPermissionCheck:
    decision = _LEVEL_DECISION[level]
    return ToolPermissionCheck(
        tool_name=tool_name,
        level=level,
        decision=decision,
        requires_approval=level != "L1",
        reason=reason,
        rule=rule,
        undo=undo,
    )


# Copied from quill ``checkToolPermission`` 的注解思路：readOnly/idempotent 自动放行，destructive 需审批。
def check_tool_permission(
    tool_name: str,
    annotations: dict[str, bool],
    level: int,
) -> ToolPermissionCheck:
    """Copied from quill：0 级全部审批；1 级只读放行；2 级只读 + 幂等放行；3 级除 destructive 外放行；4 级仅 destructive+external 审批。"""
    read_only = bool(annotations.get("readOnly"))
    destructive = bool(annotations.get("destructive"))
    idempotent = bool(annotations.get("idempotent"))
    open_world = bool(annotations.get("openWorld"))
    if level >= 4:
        if destructive and open_world:
            return _check(tool_name, "L3", "Level 4: destructive + external tools still require approval.", "level4")
        return _check(tool_name, "L1", "Level 4: full trust.", "level4")
    if level >= 3:
        if destructive:
            return _check(tool_name, "L3", "Level 3: destructive tools require approval.", "level3")
        return _check(tool_name, "L1", "Level 3: trusted.", "level3")
    if level >= 2:
        if read_only or idempotent:
            return _check(tool_name, "L1", "Level 2: read-only/idempotent auto-approved.", "level2")
        return _check(tool_name, "L2", "Level 2: destructive or open-world tools require approval.", "level2")
    if level >= 1:
        if read_only:
            return _check(tool_name, "L1", "Level 1: read-only auto-approved.", "level1")
        return _check(tool_name, "L2", "Level 1: non-read-only tools require approval.", "level1")
    return _check(tool_name, "L3", "Level 0: all tools require explicit approval.", "level0")


# --- GoalRoute 动作分级表 ---

# 任务状态：开始 / 回到待办可逆 → L1；标记完成 / 受阻影响进度统计 → L2。
_STATUS_LEVEL: dict[str, RiskLevel] = {"IN_PROGRESS": "L1", "TODO": "L1", "BLOCKED": "L2", "COMPLETED": "L2"}
# 任务字段：预计分钟 / 优先级可逆 → L2；期限 / 标题 / 完成标准影响计划审阅 → L3。
_TASK_FIELD_LEVEL: dict[str, RiskLevel] = {
    "plannedMinutes": "L2", "priority": "L2", "dueDate": "L3", "title": "L3", "completionCriteria": "L3",
}
# 目标字段：优先级 / 提醒 / 每周投入 → L2；标题 / 描述 / 分类 / 截止 / 完成标准属于范围变更 → L3。
_GOAL_FIELD_LEVEL: dict[str, RiskLevel] = {
    "priority": "L2", "weeklyMinutes": "L2", "reminder": "L2",
    "title": "L3", "description": "L3", "category": "L3", "dueDate": "L3", "completionCriteria": "L3",
}


def classify_action(action: dict[str, Any]) -> ToolPermissionCheck:
    """按 GoalRoute ``prepare_*`` 动作类型与字段给出分级。

    - L1（直接写入附撤销）：``goal_handoff`` / ``goal_choice``（只切换对话入口）、``execution_log``（可在编辑窗口内删除）、
      ``task_status`` → IN_PROGRESS / TODO、``reminder_window``。
    - L2（卡片确认）：``task_status`` → BLOCKED / COMPLETED、``task_edit`` 的 plannedMinutes / priority、
      ``goal_edit`` 的 priority / weeklyMinutes。
    - L3（Proposal 审阅）：``goal_creation``、``plan_review``、``task_edit`` / ``goal_edit`` 的范围类字段。
    """
    action_type = str(action.get("type") or "")
    if action_type not in ACTION_TYPES:
        # 未知动作按 quill fail-safe：需要审批。
        return _check(action_type or "unknown", "L3", "Unknown action type; failing safe.", "unknown-action")

    if action_type in ("goal_handoff", "goal_choice"):
        return _check(action_type, "L1", "仅准备对话入口，不写入业务表。", "navigation",
                      undo={"type": "goal_handoff", "revert": True})
    if action_type == "reminder_window":
        before = action.get("before")
        return _check(action_type, "L1", "提醒提前天数可随时改回。", "reversible-setting",
                      undo={"type": "reminder_window", "days": before})
    if action_type == "execution_log":
        return _check(action_type, "L1", "执行记录可在编辑窗口内删除。", "reversible-log",
                      undo={"type": "delete_execution_log", "taskId": action.get("taskId")})
    if action_type == "task_status":
        after = str(action.get("after"))
        level = _STATUS_LEVEL.get(after, "L2")
        before = action.get("before")
        return _check(action_type, level, f"任务状态 {before} → {after}。", "task-status",
                      undo={"type": "task_status", "taskId": action.get("taskId"), "status": before})
    if action_type == "task_edit":
        level = _TASK_FIELD_LEVEL.get(str(action.get("field")), "L3")
        return _check(action_type, level, f"修改任务字段 {action.get('field')}。", "task-edit",
                      undo={"type": "task_edit", "taskId": action.get("taskId"), "field": action.get("field"),
                            "value": action.get("before")})
    if action_type == "goal_edit":
        level = _GOAL_FIELD_LEVEL.get(str(action.get("field")), "L3")
        return _check(action_type, level, f"修改目标字段 {action.get('field')}。", "goal-edit",
                      undo={"type": "goal_edit", "goalId": action.get("goalId"), "field": action.get("field"),
                            "value": action.get("before")})
    return _check(action_type, "L3", "新建目标或生成计划须先审阅 Proposal。", "proposal")


_TIER_MAP: dict[str, RiskLevel] = {"high": "L3", "medium": "L2", "low": "L1"}


def parse_review_response(tool: str, response: str) -> ToolPermissionCheck:
    """Copied from quill ``parseReviewResponse``：解析审阅器 JSON；不可解析时回退为需要审批（fail-safe）。"""
    match = re.search(r"\{[\s\S]*\}", response)
    if not match:
        return _check(tool, "L2", "reviewer response unparseable; failing safe", "reviewer-parse")
    try:
        parsed = json.loads(match.group(0))
    except json.JSONDecodeError:
        return _check(tool, "L2", "reviewer response invalid JSON; failing safe", "reviewer-parse")
    raw_tier = parsed.get("tier") if isinstance(parsed, dict) else None
    level = _TIER_MAP.get(str(raw_tier), "L1")
    return _check(tool, level, str(parsed.get("reason") or "reviewer classified the action"), "llm-reviewer")


class ApprovalPolicy(BaseModel):
    """通道级审批策略：可按通道覆盖默认分级（例如 Telegram 不支持卡片时把 L2 升为 L3）。"""

    channel: str = "im"
    allow_l1_auto_write: bool = True
    supports_card: bool = True
    overrides: dict[str, RiskLevel] = Field(default_factory=dict)

    def apply(self, check: ToolPermissionCheck) -> ToolPermissionCheck:
        level = self.overrides.get(check.tool_name, check.level)
        if level == "L2" and not self.supports_card:
            level = "L3"
        if level == "L1" and not self.allow_l1_auto_write:
            level = "L2"
        if level == check.level:
            return check
        return _check(check.tool_name, level, check.reason, check.rule, undo=check.undo)


__all__ = [
    "ACTION_TYPES",
    "ActionType",
    "Decision",
    "LEVEL_LABELS",
    "RiskLevel",
    "ToolPermissionCheck",
    "ApprovalPolicy",
    "check_tool_permission",
    "classify_action",
    "parse_review_response",
]
