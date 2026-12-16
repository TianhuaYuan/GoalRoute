"""规划质量 / 工具分级 / 评测：从 8 个开源项目直接复制并按 GoalRoute 适配的纯函数模块。

所有模块不依赖数据库与网络；提示词在 `prompts/*.md`，用 `load_prompt` / `render_prompt` 读取。
来源与许可证见各文件首行，清单见 docs/research/10-借鉴落地-规划质量与工具分级.md。
"""

from app.services.planning_quality.buddy_evals import (
    EvalCase,
    evaluate_case,
    is_subsequence,
    load_cases,
    outcome_overlap,
    summarize,
)
from app.services.planning_quality.buddy_injection_guard import (
    find_injection_attempts,
    neutralize_injection_attempts,
    sanitize_external_content,
)
from app.services.planning_quality.dayos_carryover import (
    accuracy_trend,
    build_carry_over_tasks,
    effective_priority,
    is_overdue,
    plan_accuracy,
    resolve_skipped_block,
)
from app.services.planning_quality.dayos_scope import (
    ScopeQuestion,
    TaskProposal,
    format_context_data,
    parse_scope_response,
    validate_ai_output,
)
from app.services.planning_quality.finsight_critic import (
    CriticScores,
    realism_adjustment,
    route_after_critic,
)
from app.services.planning_quality.openokr_quality import (
    OBJECTIVE_CHECKS,
    GoalQuality,
    KeyResultInput,
    ObjectiveInput,
    evaluate_goal,
    strength_score,
)
from app.services.planning_quality.prompts import list_prompts, load_prompt, render_prompt
from app.services.planning_quality.smartstone_milestones import (
    ListOfMilestones,
    Milestone,
    cosine_similarity,
    diff_milestone_edit,
    evaluate_milestones,
)
from app.services.planning_quality.solo_okr_tree import (
    KeyResult,
    Objective,
    OKRTask,
    OkrTree,
    ThreeColumnState,
)
from app.services.planning_quality.sunsama_rollover import (
    RolloverSettings,
    plan_rollover,
    select_tasks_for_rollover,
)
from app.services.planning_quality.sunsama_tools import (
    TOOL_METADATA,
    ToolAnnotations,
    execution_policy,
    tool_annotations,
)
from app.services.planning_quality.taskplanner_audit import (
    AuditEntry,
    build_task_audit_entry,
    diff_entity_changes,
)
from app.services.planning_quality.taskplanner_validation import (
    TASK_STATUSES,
    CreateTaskInput,
    UpdateTaskInput,
    parse_create_task_input,
    parse_update_task_input,
)

__all__ = [
    "AuditEntry",
    "CriticScores",
    "CreateTaskInput",
    "EvalCase",
    "GoalQuality",
    "KeyResult",
    "KeyResultInput",
    "ListOfMilestones",
    "Milestone",
    "OBJECTIVE_CHECKS",
    "Objective",
    "ObjectiveInput",
    "OkrTree",
    "OKRTask",
    "RolloverSettings",
    "ScopeQuestion",
    "TASK_STATUSES",
    "TOOL_METADATA",
    "TaskProposal",
    "ThreeColumnState",
    "ToolAnnotations",
    "UpdateTaskInput",
    "accuracy_trend",
    "build_carry_over_tasks",
    "build_task_audit_entry",
    "cosine_similarity",
    "diff_entity_changes",
    "diff_milestone_edit",
    "effective_priority",
    "evaluate_case",
    "evaluate_goal",
    "evaluate_milestones",
    "execution_policy",
    "find_injection_attempts",
    "format_context_data",
    "is_overdue",
    "is_subsequence",
    "list_prompts",
    "load_cases",
    "load_prompt",
    "neutralize_injection_attempts",
    "outcome_overlap",
    "parse_create_task_input",
    "parse_scope_response",
    "parse_update_task_input",
    "plan_accuracy",
    "plan_rollover",
    "realism_adjustment",
    "render_prompt",
    "resolve_skipped_block",
    "route_after_critic",
    "sanitize_external_content",
    "select_tasks_for_rollover",
    "strength_score",
    "summarize",
    "tool_annotations",
    "validate_ai_output",
]
