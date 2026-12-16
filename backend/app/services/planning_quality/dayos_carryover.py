# Copied from swatkatz/dayOS (NO LICENSE)，backend/graph/carryover.go + backend/graph/schema.resolvers.go:775-812 ResolveSkippedBlock + specs/carry-over.md，然后按 GoalRoute 适配。
"""晨间顺延复盘与计划准确度追踪（纯函数）。

- 顺延升级：EffectivePriority / IsOverdue / EffectiveDaysRemaining 原样移植。
- resolve_skipped_block：把 GraphQL mutation 的判定逻辑抽成纯函数，不碰数据库。
- PlanAccuracy：从 HistoryPage“计划 vs 实际”的统计口径推导出计划准确度指标。
"""

from pydantic import BaseModel, ConfigDict, Field

from app.services.planning_quality.dayos_scope import DeadlineInfo, format_deadline

Priority = str  # low | medium | high（沿用源项目的字符串枚举）
OVERDUE_DEFERRAL_THRESHOLD = 3
URGENT_DAYS_THRESHOLD = 3


def effective_days_remaining(deadline_days: int | None, times_deferred: int) -> int:
    """horizon 截止的剩余天数压力；没有 horizon 截止时返回 -1。"""
    if deadline_days is None:
        return -1
    return deadline_days - times_deferred


def effective_priority(assigned_priority: str, times_deferred: int) -> str:
    """按顺延次数升级优先级：>=2 次一律 high，1 次升一级。"""
    if times_deferred >= 2:
        return "high"
    if times_deferred == 1:
        if assigned_priority == "low":
            return "medium"
        if assigned_priority == "medium":
            return "high"
    return assigned_priority


def is_overdue(times_deferred: int) -> bool:
    """顺延 3 次及以上视为逾期。"""
    return times_deferred >= OVERDUE_DEFERRAL_THRESHOLD


def effective_deadline_label(deadline_days: int | None, times_deferred: int) -> str:
    """carryover.go 中的 effectiveDeadline 文案：<=3 天标 URGENT。"""
    days = effective_days_remaining(deadline_days, times_deferred)
    if days < 0:
        return ""
    prefix = "URGENT — within" if days <= URGENT_DAYS_THRESHOLD else "within"
    return f"{prefix} {days} days"


class CarryOverTask(BaseModel):
    """进入计划提示词的顺延任务条目（planner.CarryOverTask）。"""

    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    title: str = Field(min_length=1)
    category: str
    times_deferred: int = Field(ge=0)
    effective_deadline: str = ""
    task_id: str = Field(min_length=1)


class CarryOverSourceTask(BaseModel):
    """从任务表读出的、用于构造顺延条目的最小字段。"""

    model_config = ConfigDict(extra="forbid")
    task_id: str
    title: str
    category: str
    is_completed: bool = False
    times_deferred: int = Field(default=0, ge=0)
    deadline_days: int | None = Field(default=None, ge=1)


class PlanBlock(BaseModel):
    """计划里的一个时间块（只保留复盘需要的字段）。"""

    model_config = ConfigDict(extra="forbid")
    id: str = Field(min_length=1)
    title: str = ""
    category: str = ""
    task_id: str | None = None
    duration_min: int = Field(default=0, ge=0)
    done: bool = False
    skipped: bool = False


def build_carry_over_tasks(
    past_plan_blocks: list[PlanBlock],
    tasks_by_id: dict[str, CarryOverSourceTask],
) -> list[CarryOverTask]:
    """getCarryOverTasks 的纯函数版：取上一份已接受计划里被跳过且未完成的任务。"""
    result: list[CarryOverTask] = []
    for block in past_plan_blocks:
        if not block.skipped or block.task_id is None:
            continue
        task = tasks_by_id.get(block.task_id)
        if task is None or task.is_completed:
            continue
        result.append(
            CarryOverTask(
                title=block.title or task.title,
                category=(block.category or task.category).lower(),
                times_deferred=task.times_deferred,
                effective_deadline=effective_deadline_label(task.deadline_days, task.times_deferred),
                task_id=task.task_id,
            )
        )
    return result


class SkippedBlockResolution(BaseModel):
    """resolveSkippedBlock 的判定结果；increment_deferred 为 True 时调用方才给 times_deferred 加 1。"""

    model_config = ConfigDict(extra="forbid")
    ok: bool
    error: str | None = None
    increment_deferred: bool = False


def resolve_skipped_block(
    blocks: list[PlanBlock], block_id: str, intentional: bool
) -> SkippedBlockResolution:
    """与 ResolveSkippedBlock 一致：
    块不存在 / 未被跳过 -> 错误；无 task_id 或有意跳过 -> 成功但不改任务；非有意 -> times_deferred +1。
    """
    found = next((b for b in blocks if b.id == block_id), None)
    if found is None:
        return SkippedBlockResolution(ok=False, error="Block not found")
    if not found.skipped:
        return SkippedBlockResolution(ok=False, error="Block is not skipped")
    if found.task_id is None:
        return SkippedBlockResolution(ok=True)
    if intentional:
        return SkippedBlockResolution(ok=True)
    return SkippedBlockResolution(ok=True, increment_deferred=True)


class ReviewDecision(BaseModel):
    """晨间复盘中用户对一个跳过块的回答。"""

    model_config = ConfigDict(extra="forbid")
    block_id: str = Field(min_length=1)
    intentional: bool


def apply_review_decisions(
    blocks: list[PlanBlock],
    tasks_by_id: dict[str, CarryOverSourceTask],
    decisions: list[ReviewDecision],
) -> dict[str, CarryOverSourceTask]:
    """按复盘回答更新任务顺延次数，返回更新后的任务字典（不修改入参）。"""
    updated = {task_id: task.model_copy(deep=True) for task_id, task in tasks_by_id.items()}
    for decision in decisions:
        resolution = resolve_skipped_block(blocks, decision.block_id, decision.intentional)
        if not resolution.ok or not resolution.increment_deferred:
            continue
        block = next(b for b in blocks if b.id == decision.block_id)
        task = updated.get(block.task_id or "")
        if task is not None:
            task.times_deferred += 1
    return updated


def carry_over_summary(tasks: list[CarryOverSourceTask]) -> dict[str, int]:
    """复盘后给提示词用的汇总：待顺延数、逾期数。"""
    return {
        "carry_over_count": sum(1 for t in tasks if not t.is_completed),
        "overdue_count": sum(1 for t in tasks if is_overdue(t.times_deferred)),
    }


class PlanAccuracy(BaseModel):
    """一份计划的准确度：计划 vs 实际。"""

    model_config = ConfigDict(extra="forbid")
    planned_blocks: int = Field(ge=0)
    done_blocks: int = Field(ge=0)
    skipped_blocks: int = Field(ge=0)
    planned_minutes: int = Field(ge=0)
    done_minutes: int = Field(ge=0)
    skipped_minutes: int = Field(ge=0)
    completion_rate: float = Field(ge=0.0, le=1.0)
    """done_blocks / planned_blocks。"""
    time_accuracy: float = Field(ge=0.0, le=1.0)
    """done_minutes / planned_minutes；计划为空时为 0。"""

    @property
    def is_empty(self) -> bool:
        return self.planned_blocks == 0


def plan_accuracy(blocks: list[PlanBlock]) -> PlanAccuracy:
    """按 dayOS History 页面的口径统计一份计划：计划了多少、完成了多少、跳过了多少。"""
    planned = len(blocks)
    done = [b for b in blocks if b.done]
    skipped = [b for b in blocks if b.skipped]
    planned_minutes = sum(b.duration_min for b in blocks)
    done_minutes = sum(b.duration_min for b in done)
    skipped_minutes = sum(b.duration_min for b in skipped)
    return PlanAccuracy(
        planned_blocks=planned,
        done_blocks=len(done),
        skipped_blocks=len(skipped),
        planned_minutes=planned_minutes,
        done_minutes=done_minutes,
        skipped_minutes=skipped_minutes,
        completion_rate=(len(done) / planned) if planned else 0.0,
        time_accuracy=(done_minutes / planned_minutes) if planned_minutes else 0.0,
    )


class AccuracyTrend(BaseModel):
    """多份计划的准确度趋势，供 Critic 读取历史完成率。"""

    model_config = ConfigDict(extra="forbid")
    plans: int = Field(ge=0)
    average_completion_rate: float = Field(ge=0.0, le=1.0)
    average_time_accuracy: float = Field(ge=0.0, le=1.0)
    total_skipped_blocks: int = Field(ge=0)

    @property
    def historical_completion_rate(self) -> float:
        """Finsight Critic 使用的“历史完成率”。"""
        return self.average_completion_rate


def accuracy_trend(plans: list[list[PlanBlock]]) -> AccuracyTrend:
    """汇总多日计划的准确度趋势。"""
    accuracies = [plan_accuracy(blocks) for blocks in plans]
    if not accuracies:
        return AccuracyTrend(plans=0, average_completion_rate=0.0, average_time_accuracy=0.0, total_skipped_blocks=0)
    n = len(accuracies)
    return AccuracyTrend(
        plans=n,
        average_completion_rate=sum(a.completion_rate for a in accuracies) / n,
        average_time_accuracy=sum(a.time_accuracy for a in accuracies) / n,
        total_skipped_blocks=sum(a.skipped_blocks for a in accuracies),
    )


def deadline_info_for_task(task: CarryOverSourceTask, deadline_days: int | None = None) -> DeadlineInfo:
    """把任务转成 format_deadline 需要的 DeadlineInfo。"""
    return DeadlineInfo(
        deadline_type="horizon" if deadline_days is not None else None,
        deadline_days=deadline_days,
        times_deferred=task.times_deferred,
    )


__all__ = [
    "AccuracyTrend",
    "CarryOverSourceTask",
    "CarryOverTask",
    "PlanAccuracy",
    "PlanBlock",
    "ReviewDecision",
    "accuracy_trend",
    "apply_review_decisions",
    "build_carry_over_tasks",
    "carry_over_summary",
    "deadline_info_for_task",
    "effective_deadline_label",
    "effective_days_remaining",
    "effective_priority",
    "format_deadline",
    "is_overdue",
    "plan_accuracy",
    "resolve_skipped_block",
]
