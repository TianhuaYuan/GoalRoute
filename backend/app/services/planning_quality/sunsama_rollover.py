# Copied from kaijiabo/open-sunsama (Open Sunsama Non-Commercial License)，apps/api/src/workers/rollover/batch-processor.ts:23-170 rolloverUserTasks + selectTasksForRollover，然后按 GoalRoute 适配。
"""温和顺延：把未完成的过期任务移到“明天 / 积压箱”的顶部或底部（纯函数）。

数据库读写被抽掉，保留三段可复用的逻辑：
- 用户顺延偏好及默认值（backlog + top）。
- 周期任务去重 select_tasks_for_rollover（同一天同一系列只保留一个实例）。
- 新位置计算：POSITION_GAP = 1000，top 时整体放在最小位置之前，bottom 时放在最大位置之后。
"""

from datetime import date, timedelta
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

RolloverDestination = Literal["next_day", "backlog"]
RolloverPosition = Literal["top", "bottom"]

DEFAULT_ROLLOVER_DESTINATION: RolloverDestination = "backlog"
DEFAULT_ROLLOVER_POSITION: RolloverPosition = "top"
POSITION_GAP = 1000

ROLLOVER_DESTINATION_LABELS: dict[RolloverDestination, str] = {"next_day": "明天", "backlog": "积压箱"}
ROLLOVER_POSITION_LABELS: dict[RolloverPosition, str] = {"top": "顶部", "bottom": "底部"}


class RolloverSettings(BaseModel):
    """用户偏好；缺省值与 getUserRolloverSettings 一致。"""

    model_config = ConfigDict(extra="forbid", frozen=True)
    destination: RolloverDestination = DEFAULT_ROLLOVER_DESTINATION
    position: RolloverPosition = DEFAULT_ROLLOVER_POSITION

    @property
    def destination_label(self) -> str:
        return ROLLOVER_DESTINATION_LABELS[self.destination]

    @property
    def position_label(self) -> str:
        return ROLLOVER_POSITION_LABELS[self.position]


class RolloverCandidateTask(BaseModel):
    """待顺延任务：需按 scheduled_date 从新到旧排序后传入。"""

    model_config = ConfigDict(extra="forbid")
    id: str = Field(min_length=1)
    scheduled_date: date
    series_id: str | None = None


def compute_new_scheduled_date(destination: RolloverDestination, target_date: date) -> date | None:
    """next_day -> 目标日；backlog -> None（不指定日期）。"""
    return target_date if destination == "next_day" else None


def select_tasks_for_rollover(
    candidate_tasks: list[RolloverCandidateTask],
    existing_series_ids_on_target: set[str],
    new_scheduled_date: date | None,
) -> list[RolloverCandidateTask]:
    """避免违反 tasks_series_date_unique_idx (series_id, scheduled_date)。

    顺延到积压箱（new_scheduled_date 为 None）不会冲突，全部保留；
    否则同一系列只保留最早出现（即 scheduled_date 最新的那个实例）的一个。
    """
    if new_scheduled_date is None:
        return list(candidate_tasks)
    claimed = set(existing_series_ids_on_target)
    eligible: list[RolloverCandidateTask] = []
    for task in candidate_tasks:
        if task.series_id is not None:
            if task.series_id in claimed:
                continue
            claimed.add(task.series_id)
        eligible.append(task)
    return eligible


class RolloverPlan(BaseModel):
    """一次顺延的计算结果；positions 是 task_id -> 新 position。"""

    model_config = ConfigDict(extra="forbid")
    new_scheduled_date: date | None
    rolled_task_ids: list[str]
    skipped_task_ids: list[str]
    positions: dict[str, int]

    @model_validator(mode="after")
    def _check(self) -> "RolloverPlan":
        if set(self.rolled_task_ids) & set(self.skipped_task_ids):
            raise ValueError("a task cannot be both rolled and skipped")
        if set(self.positions) != set(self.rolled_task_ids):
            raise ValueError("positions must cover exactly the rolled tasks")
        return self


def plan_rollover(
    candidate_tasks: list[RolloverCandidateTask],
    settings: RolloverSettings,
    target_date: date,
    *,
    min_position: int = 0,
    max_position: int = 0,
    existing_series_ids_on_target: set[str] | None = None,
) -> RolloverPlan:
    """rolloverUserTasks 的纯函数版：挑选可顺延任务并计算新日期与新位置。"""
    new_scheduled_date = compute_new_scheduled_date(settings.destination, target_date)
    eligible = select_tasks_for_rollover(
        candidate_tasks, existing_series_ids_on_target or set(), new_scheduled_date
    )
    eligible_ids = {t.id for t in eligible}
    skipped_ids = [t.id for t in candidate_tasks if t.id not in eligible_ids]
    if not eligible:
        return RolloverPlan(
            new_scheduled_date=new_scheduled_date,
            rolled_task_ids=[],
            skipped_task_ids=skipped_ids,
            positions={},
        )
    count = len(eligible)
    if settings.position == "top":
        base = min_position - count * POSITION_GAP - POSITION_GAP
    else:
        base = max_position + POSITION_GAP
    positions = {task.id: base + index * POSITION_GAP for index, task in enumerate(eligible)}
    return RolloverPlan(
        new_scheduled_date=new_scheduled_date,
        rolled_task_ids=[t.id for t in eligible],
        skipped_task_ids=skipped_ids,
        positions=positions,
    )


def rollover_from_yesterday(target_date: date) -> date:
    """processUserBatchRollover 中的 rolloverFromDate：目标日前一天。"""
    return target_date - timedelta(days=1)


def gentle_carryover_message(plan: RolloverPlan, settings: RolloverSettings) -> str:
    """温和顺延交互文案（与 prompts/gentle_carryover.md 的句式一致）。"""
    if not plan.rolled_task_ids:
        return "昨天没有需要顺延的任务。"
    return (
        f"昨天有 {len(plan.rolled_task_ids)} 个任务没做完，已经放到"
        f"{settings.destination_label}的{settings.position_label}。要不要现在看看？"
    )


def is_past_due(scheduled_date: date | None, target_date: date, completed: bool) -> bool:
    """顺延候选条件：scheduled_date < target_date、未完成、且不是积压箱任务（有日期）。"""
    return scheduled_date is not None and scheduled_date < target_date and not completed
