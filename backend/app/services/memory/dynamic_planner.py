# Copied from CodePrometheus/mini-aime (Apache-2.0)，src/core/models.py 与 src/core/dynamic_planner.py，然后按 GoalRoute 适配。
"""Dynamic Planner：按执行反馈动态调优任务树的纯算法部分。

来源映射：

- ``src/core/models.py`` → ``TaskStatus`` / ``Task`` / ``ExecutionStep``
- ``src/core/dynamic_planner.py`` → ``PlannerConfig`` / ``DynamicPlanner``：
  ``_apply_task_updates``、``_prioritize_task_additions``、``_find_task_depth``、
  ``_build_task_dict``、``_create_task_from_dict``、``_remove_task_from_tree``、
  ``_select_next_task``、``_find_task_by_id``、``_find_first_pending_task``、
  ``_apply_replan``、``_format_task_tree``、``_format_execution_history``、
  ``_format_planning_history``、``_create_progress_bar``、``_get_status_icon``

适配点：

1. 去掉 LLM 调用（``complete_chat_json`` / ``complete``）、``settings`` 与 ``ProgressManager``
   事件发送；规划结果 ``planning_result``（LLM 产出的 JSON）由调用方传入，本模块只负责
   「把反馈应用到任务树」这一段确定性逻辑。
2. ``_apply_replan`` 由 async 改为同步纯函数。
3. 不修改入参：``apply_task_updates`` / ``apply_replan`` 返回新的任务列表。
4. 时间使用 ``datetime.now(UTC)``；文案中文。
"""

from __future__ import annotations

import json
import uuid
from dataclasses import dataclass, field, replace
from datetime import UTC, datetime
from enum import Enum
from typing import Any


class TaskStatus(Enum):
    """任务执行状态。"""

    PENDING = "pending"
    IN_PROGRESS = "in_progress"
    COMPLETED = "completed"
    FAILED = "failed"
    BLOCKED = "blocked"
    SUPERSEDED = "superseded"


@dataclass
class Task:
    """支持层级结构的任务数据结构。"""

    id: str
    description: str
    status: TaskStatus = TaskStatus.PENDING
    subtasks: list[Task] = field(default_factory=list)
    result: str | None = None
    # 人机环 / 重规划相关元数据
    blocked_reason: str | None = None
    resume_token: str | None = None
    subtree_revision: int = 0
    metadata: dict[str, Any] = field(default_factory=dict)
    created_at: datetime = field(default_factory=lambda: datetime.now(UTC))
    updated_at: datetime = field(default_factory=lambda: datetime.now(UTC))

    def to_dict(self) -> dict[str, Any]:
        """把任务（含子任务）转成 JSON 可序列化的字典，供前端任务树使用。"""
        return {
            "id": self.id,
            "description": self.description,
            "status": self.status.value,
            "subtasks": [st.to_dict() for st in self.subtasks],
        }


@dataclass
class ExecutionStep:
    """ReAct 循环中的单步执行记录。"""

    thought: str
    action: str
    observation: str
    timestamp: datetime = field(default_factory=lambda: datetime.now(UTC))
    step_id: str | None = None


# 任务数量硬性限制（与上游一致）
MAX_TOTAL_TASKS = 15
MAX_SINGLE_UPDATE_TASKS = 5


@dataclass
class PlannerConfig:
    """动态规划器的行为配置。"""

    max_parallel_tasks: int = 3
    max_task_depth: int = 3


@dataclass
class PlanningDecision:
    """一次规划决策的记录，供下一轮规划作为上下文。"""

    timestamp: datetime
    goal: str
    analysis: str
    task_updates_count: int
    next_task_id: str | None


def new_task_id() -> str:
    return f"task_{uuid.uuid4().hex[:8]}"


def count_all_tasks(tasks: list[Task]) -> int:
    """递归统计任务总数（含子任务）。"""
    return sum(1 + count_all_tasks(t.subtasks) for t in tasks)


def find_task_by_id(tasks: list[Task], task_id: str) -> Task | None:
    """在任务树中按照 ID 查找任务。"""
    for task in tasks:
        if task.id == task_id:
            return task
        found = find_task_by_id(task.subtasks, task_id)
        if found:
            return found
    return None


def find_first_pending_task(tasks: list[Task]) -> Task | None:
    """在任务树中按深度优先查找第一个待执行任务。"""
    for task in tasks:
        if task.status == TaskStatus.PENDING:
            return task
        found = find_first_pending_task(task.subtasks)
        if found:
            return found
    return None


def find_task_depth(tasks: list[Task], target_id: str, depth: int = 1) -> int | None:
    """在任务树中查找目标任务的深度（根为 1）。"""
    for task in tasks:
        if task.id == target_id:
            return depth
        if task.subtasks:
            found = find_task_depth(task.subtasks, target_id, depth + 1)
            if found is not None:
                return found
    return None


def build_task_dict(tasks: list[Task]) -> dict[str, Task]:
    """构建任务字典以便快速查找。"""
    task_dict: dict[str, Task] = {}

    def add_tasks(task_list: list[Task]) -> None:
        for task in task_list:
            task_dict[task.id] = task
            if task.subtasks:
                add_tasks(task.subtasks)

    add_tasks(tasks)
    return task_dict


def create_task_from_dict(task_data: dict[str, Any]) -> Task:
    """根据字典数据创建 Task 对象。"""
    return Task(
        id=task_data.get("id") or new_task_id(),
        description=task_data.get("description", ""),
        status=TaskStatus(task_data.get("status", "pending")),
        result=task_data.get("result"),
    )


def _clone_tree(tasks: list[Task]) -> list[Task]:
    """深拷贝任务树，保证调优函数不修改入参。"""
    return [replace(t, subtasks=_clone_tree(t.subtasks)) for t in tasks]


def remove_task_from_tree(tasks: list[Task], task_id: str) -> bool:
    """从任务树中移除指定任务。"""
    for i, task in enumerate(tasks):
        if task.id == task_id:
            tasks.pop(i)
            return True
        if task.subtasks and remove_task_from_tree(task.subtasks, task_id):
            return True
    return False


def score_task_addition(update: dict[str, Any]) -> float:
    """任务优先级评分：描述越具体、越偏汇总类任务，优先级越高。"""
    task = update.get("task", {})
    description = task.get("description", "")

    score = 0.0
    # 1. 任务描述长度 - 更具体详细的任务优先级更高
    score += min(len(description) / 50, 2.0)

    # 2. 任务复杂度 - 包含多个步骤的任务优先级更高
    complexity_indicators = ["和", "以及", "包括", "涵盖", "整合", "汇总"]
    complexity_score = sum(1 for indicator in complexity_indicators if indicator in description)
    score += min(complexity_score * 0.5, 1.5)

    # 3. 任务重要性 - 基于任务 ID 和描述特征
    task_id = task.get("id", "").lower()
    if any(keyword in task_id for keyword in ["final", "summary", "report", "汇总", "最终"]):
        score += 3.0
    elif any(
        keyword in task_id
        for keyword in ["budget", "visa", "transport", "accommodation", "预算", "签证", "交通", "住宿"]
    ):
        score += 2.0

    # 4. 避免过度细分 - 单一城市/地点的任务优先级较低
    if len(description) < 30 and complexity_score == 0:
        score -= 1.0
    return score


def prioritize_task_additions(add_updates: list[dict[str, Any]], max_allowed: int) -> list[dict[str, Any]]:
    """优先保留最重要的任务，避免重复研究。"""
    if len(add_updates) <= max_allowed:
        return list(add_updates)
    scored = sorted(
        ((score_task_addition(u), i, u) for i, u in enumerate(add_updates)),
        key=lambda x: (-x[0], x[1]),
    )
    return [u for _, _, u in scored[:max_allowed]]


def apply_task_updates(
    current_tasks: list[Task],
    updates: list[dict[str, Any]],
    config: PlannerConfig | None = None,
    *,
    now: datetime | None = None,
) -> tuple[list[Task], list[str]]:
    """将规划结果中的 ``task_updates`` 应用到任务树，返回 (新任务树, 被拒绝/截断的说明)。

    规则与上游一致：
    - 单次添加不得超过 ``MAX_SINGLE_UPDATE_TASKS`` 个，总数不得超过 ``MAX_TOTAL_TASKS``；
    - 超出最大深度的子任务挂到根层；
    - 有未完成子任务的父任务不能标记为 completed；
    - 未知 task_id 的 modify / remove 静默忽略。
    """
    cfg = config or PlannerConfig()
    stamp = now or datetime.now(UTC)
    notes: list[str] = []
    updates = list(updates)

    add_updates = [u for u in updates if u.get("action") == "add"]

    if len(add_updates) > MAX_SINGLE_UPDATE_TASKS:
        notes.append(
            f"单次添加 {len(add_updates)} 个任务超过上限 {MAX_SINGLE_UPDATE_TASKS}，已截断"
        )
        add_updates = add_updates[:MAX_SINGLE_UPDATE_TASKS]
        updates = [u for u in updates if u.get("action") != "add"] + add_updates

    current_total = count_all_tasks(current_tasks)
    if current_total + len(add_updates) > MAX_TOTAL_TASKS:
        allowed = max(0, MAX_TOTAL_TASKS - current_total)
        if allowed == 0:
            notes.append(f"任务总数 {current_total} 已达上限 {MAX_TOTAL_TASKS}，拒绝全部新增")
            updates = [u for u in updates if u.get("action") != "add"]
        else:
            notes.append(
                f"任务总数 {current_total} 接近上限 {MAX_TOTAL_TASKS}，仅保留 {allowed} 个新增"
            )
            prioritized = prioritize_task_additions(add_updates, allowed)
            updates = [u for u in updates if u.get("action") != "add"] + prioritized

    updated_tasks = _clone_tree(current_tasks)
    task_dict = build_task_dict(updated_tasks)
    max_depth = max(cfg.max_task_depth, 1)

    for update in updates:
        action = update.get("action")

        if action == "add":
            new_task = create_task_from_dict(update.get("task", {}))
            new_task.created_at = stamp
            new_task.updated_at = stamp
            parent_id = update.get("parent_id")

            if parent_id and parent_id in task_dict:
                parent_depth = find_task_depth(updated_tasks, parent_id)
                if parent_depth is None or parent_depth + 1 > max_depth:
                    updated_tasks.append(new_task)
                else:
                    task_dict[parent_id].subtasks.append(new_task)
            else:
                updated_tasks.append(new_task)
            task_dict[new_task.id] = new_task

        elif action == "modify":
            task_id = update.get("task_id")
            task = task_dict.get(task_id) if task_id else None
            if task is None:
                continue
            changes = update.get("changes", {})
            if "status" in changes:
                try:
                    new_status = TaskStatus(changes["status"])
                except ValueError:
                    notes.append(f"任务 {task_id} 的状态值 {changes['status']!r} 无效，已忽略")
                    new_status = None
                if new_status == TaskStatus.COMPLETED and task.subtasks:
                    incomplete = [
                        st
                        for st in task.subtasks
                        if st.status not in (TaskStatus.COMPLETED, TaskStatus.FAILED)
                    ]
                    if incomplete:
                        notes.append(
                            f"任务 {task_id} 仍有 {len(incomplete)} 个未完成子任务，不能标记为已完成"
                        )
                        new_status = None
                if new_status is not None:
                    task.status = new_status
            if "description" in changes:
                task.description = changes["description"]
            if "result" in changes:
                task.result = changes["result"]
            task.updated_at = stamp

        elif action == "remove":
            task_id = update.get("task_id")
            if task_id and task_id in task_dict:
                remove_task_from_tree(updated_tasks, task_id)

    return updated_tasks, notes


def select_next_task(tasks: list[Task], next_action: dict[str, Any] | None) -> Task | None:
    """优先采用规划结果推荐的任务；推荐无效时回退到第一个待执行任务。"""
    if not next_action:
        return find_first_pending_task(tasks)
    recommended_id = next_action.get("task_id")
    if recommended_id:
        task = find_task_by_id(tasks, recommended_id)
        if task and task.status == TaskStatus.PENDING:
            return task
    return find_first_pending_task(tasks)


def apply_replan(tasks: list[Task], replan_spec: dict[str, Any], *, hint: str | None = None) -> list[Task]:
    """按用户提示做子树 / 全局重规划，返回新的任务树（旧子树不再派发）。

    ``replan_spec``：``{"target_task_id": "...", "hint": "...", "scope": "subtree|global"}``
    """
    scope = replan_spec.get("scope", "subtree")
    target_id = replan_spec.get("target_task_id")
    hint = hint if hint is not None else replan_spec.get("hint", "")
    updated = _clone_tree(tasks)

    if scope == "global" or not target_id:
        return [Task(id=new_task_id(), description=f"[重规划] {hint[:80]}", subtree_revision=1)]

    target = find_task_by_id(updated, target_id)
    if not target:
        return updated

    def replace_in_tree(task_list: list[Task]) -> bool:
        for i, t in enumerate(task_list):
            if t.id == target_id:
                task_list[i] = Task(
                    id=new_task_id(),
                    description=f"[子树重规划] {t.description} | 提示: {hint[:80]}",
                    subtree_revision=(t.subtree_revision or 0) + 1,
                )
                return True
            if t.subtasks and replace_in_tree(t.subtasks):
                return True
        return False

    replace_in_tree(updated)
    return updated


# ─── 格式化（供规划提示词与界面展示）──────────────────────────────────────────


def format_task_tree(tasks: list[Task], indent: int = 0) -> str:
    """以可读文本格式化任务树。"""
    if not tasks:
        return "暂无任务 - 需要初始分解"
    status_icon = {
        TaskStatus.PENDING: "[ ]",
        TaskStatus.IN_PROGRESS: "[~]",
        TaskStatus.COMPLETED: "[x]",
        TaskStatus.FAILED: "[!]",
    }
    lines = []
    for task in tasks:
        prefix = "  " * indent
        lines.append(f"{prefix}{status_icon.get(task.status, '[ ]')} {task.description} (ID: {task.id})")
        if task.subtasks:
            lines.append(format_task_tree(task.subtasks, indent + 1))
    return "\n".join(lines)


def format_execution_history(history: list[ExecutionStep]) -> str:
    """格式化执行历史以便上下文理解。"""
    if not history:
        return "暂无执行历史"
    lines = []
    for i, step in enumerate(history, 1):
        lines.append(f"步骤 {i}:")
        lines.append(f"  思考: {step.thought}")
        lines.append(f"  行动: {step.action}")
        lines.append(f"  观察: {step.observation}")
        lines.append("")
    return "\n".join(lines)


def format_planning_history(decisions: list[PlanningDecision]) -> str:
    """格式化规划历史以便上下文理解。"""
    if not decisions:
        return "暂无之前的规划决策"
    lines = []
    for i, entry in enumerate(decisions[-3:], 1):
        lines.append(f"决策 {i} ({entry.timestamp.strftime('%H:%M:%S')}):")
        lines.append(f"  目标: {entry.goal}")
        lines.append(f"  分析: {entry.analysis}")
        lines.append(f"  更新: {entry.task_updates_count} 个任务变更")
        lines.append("")
    return "\n".join(lines)


STATUS_ICON: dict[TaskStatus, str] = {
    TaskStatus.COMPLETED: "✅",
    TaskStatus.IN_PROGRESS: "⏳",
    TaskStatus.PENDING: "📝",
    TaskStatus.FAILED: "❌",
    TaskStatus.BLOCKED: "🚫",
    TaskStatus.SUPERSEDED: "⏭️",
}


def get_status_icon(status: TaskStatus) -> str:
    """根据任务状态返回对应的图标。"""
    return STATUS_ICON.get(status, "📌")


def create_progress_bar(completed: int, total: int, length: int = 20) -> str:
    """创建进度条。"""
    if total == 0:
        return "░" * length
    filled = int(length * completed / total)
    bar = "█" * filled + "░" * (length - filled)
    percentage = int(100 * completed / total)
    return f"{bar} {percentage}%"


def flatten_tasks(tasks: list[Task]) -> list[Task]:
    """把任务树拉平成列表。"""
    flat: list[Task] = []

    def collect(task_list: list[Task]) -> None:
        for task in task_list:
            flat.append(task)
            collect(task.subtasks)

    collect(tasks)
    return flat


# ─── 调优器 ───────────────────────────────────────────────────────────────────


@dataclass
class TuningResult:
    """一次反馈调优的结果。"""

    tasks: list[Task]
    next_task: Task | None
    notes: list[str]
    decision: PlanningDecision


class DynamicPlanner:
    """按执行反馈调优任务树（无 LLM；规划 JSON 由调用方提供）。

    用法：``tune(goal, tasks, execution_history, planning_result, user_feedback)``。
    """

    def __init__(self, config: PlannerConfig | None = None):
        self.config = config or PlannerConfig()
        self.goal: str | None = None
        self.planning_history: list[PlanningDecision] = []

    def tune(
        self,
        goal: str,
        current_tasks: list[Task],
        execution_history: list[ExecutionStep],
        planning_result: dict[str, Any],
        user_feedback: str | None = None,
        *,
        now: datetime | None = None,
    ) -> TuningResult:
        """应用规划结果中的任务更新，选择下一步任务，并记录本次决策。

        ``user_feedback`` 可以是普通文本，也可以是包含 ``{"replan": {...}}`` 的 JSON，
        后者会先执行子树 / 全局重规划（与上游约定一致）。
        """
        self.goal = goal
        stamp = now or datetime.now(UTC)

        updated_tasks, notes = apply_task_updates(
            current_tasks, planning_result.get("task_updates", []), self.config, now=stamp
        )

        replan_spec = _parse_replan_spec(user_feedback)
        if replan_spec:
            updated_tasks = apply_replan(updated_tasks, replan_spec)

        next_task = select_next_task(updated_tasks, planning_result.get("next_action"))
        decision = PlanningDecision(
            timestamp=stamp,
            goal=goal,
            analysis=planning_result.get("analysis", ""),
            task_updates_count=len(planning_result.get("task_updates", [])),
            next_task_id=next_task.id if next_task else None,
        )
        self.planning_history.append(decision)
        return TuningResult(tasks=updated_tasks, next_task=next_task, notes=notes, decision=decision)

    def get_current_state(self, tasks: list[Task]) -> dict[str, Any]:
        """获取当前规划器状态（用于监控）。"""
        all_tasks = flatten_tasks(tasks)
        return {
            "goal": self.goal,
            "task_count": len(all_tasks),
            "completed_tasks": sum(t.status == TaskStatus.COMPLETED for t in all_tasks),
            "pending_tasks": sum(t.status == TaskStatus.PENDING for t in all_tasks),
            "planning_decisions": len(self.planning_history),
        }


def _parse_replan_spec(user_feedback: str | None) -> dict[str, Any] | None:
    """约定：user_feedback 为 JSON 且含 ``replan`` 时触发重规划。"""
    if not user_feedback or not user_feedback.strip().startswith("{"):
        return None
    try:
        parsed = json.loads(user_feedback)
    except ValueError:
        return None
    spec = parsed.get("replan") if isinstance(parsed, dict) else None
    return spec if isinstance(spec, dict) else None
