# Copied from szkane/SoloOKRs (CC BY-NC-ND 4.0)，src/SoloOKRs/SoloOKRs/Models/{Objective,KeyResult,OKRTask}.swift + Models/Enums/{OKRStatus,Priority}.swift + ContentView.swift + Services/ReviewModeManager.swift:116-145，然后按 GoalRoute 适配。
"""Objective → KR → Task 三栏结构的视图模型（纯函数）。

SwiftData @Model 改为 Pydantic v2 模型；关系与派生属性原样保留：
- Objective.progress = 各 KR 进度的平均值；isOverdue 看 endDate 与状态。
- KeyResult.progress = 已完成任务数 / 任务总数。
- OKRTask.isOverdue 看 dueDate 与 isCompleted。
- 可编辑性：Draft / Active / Review 可编辑，Achieved / Archived 只读（任务跟随父目标的状态）。
- ThreeColumnState 对应 ContentView 的 NavigationSplitView 三栏与列宽。
"""

from datetime import date, datetime, timedelta
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

OkrStatus = Literal["draft", "active", "review", "achieved", "archived"]
OKR_STATUS_LABELS: dict[OkrStatus, str] = {
    "draft": "草稿", "active": "进行中", "review": "待复盘", "achieved": "已达成", "archived": "已归档",
}
EDITABLE_STATUSES: frozenset[OkrStatus] = frozenset({"draft", "active", "review"})

Priority = Literal["urgent", "high", "medium", "low"]
# Priority.swift 的 rawValue：urgent=1 ... low=4，数值越小越紧急。
PRIORITY_RANK: dict[Priority, int] = {"urgent": 1, "high": 2, "medium": 3, "low": 4}
PRIORITY_LABELS: dict[Priority, str] = {"urgent": "紧急", "high": "高", "medium": "中", "low": "低"}


def priority_sort_value(priority: Priority) -> int:
    return PRIORITY_RANK[priority]


def add_months(d: date, months: int) -> date:
    """与 Calendar.date(byAdding: .month, value: 3) 等价的月份加法。"""
    month_index = d.month - 1 + months
    year = d.year + month_index // 12
    month = month_index % 12 + 1
    # 目标月最后一天
    if month == 12:
        next_month = date(year + 1, 1, 1)
    else:
        next_month = date(year, month + 1, 1)
    last_day = (next_month - timedelta(days=1)).day
    return date(year, month, min(d.day, last_day))


def default_end_date() -> date:
    """Objective 的默认 endDate：今天起 3 个月。"""
    return add_months(date.today(), 3)


class OKRTask(BaseModel):
    """三栏结构最底层的任务（无子任务、无类型）。"""

    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    id: str = Field(min_length=1)
    title: str = Field(min_length=1)
    description: str = ""
    due_date: date | None = None
    priority: Priority = "medium"
    is_completed: bool = False
    order: int = 0

    @property
    def is_overdue(self) -> bool:
        return self.due_date is not None and self.due_date < date.today() and not self.is_completed


class KeyResult(BaseModel):
    """中间层：进度由任务完成率推导。"""

    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    id: str = Field(min_length=1)
    title: str = Field(min_length=1)
    self_score: int | None = Field(default=None, ge=0, le=100)
    """复盘模式下由用户打出的 0-100 自评分。"""
    order: int = 0
    tasks: list[OKRTask] = Field(default_factory=list)

    @property
    def progress(self) -> float:
        """已完成任务数 / 任务总数；没有任务时为 0。"""
        if not self.tasks:
            return 0.0
        return sum(1 for t in self.tasks if t.is_completed) / len(self.tasks)


class Objective(BaseModel):
    """顶层：目标及其 KR 与复盘记录。"""

    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    id: str = Field(min_length=1)
    title: str = Field(min_length=1)
    description: str = ""
    start_date: date = Field(default_factory=date.today)
    end_date: date = Field(default_factory=default_end_date)
    status: OkrStatus = "draft"
    last_reviewed_at: datetime | None = None
    archived_at: date | None = None
    order: int = 0
    key_results: list[KeyResult] = Field(default_factory=list)
    reviews: list["OkrReview"] = Field(default_factory=list)

    @property
    def progress(self) -> float:
        """各 KR 进度的平均值；没有 KR 时为 0。"""
        if not self.key_results:
            return 0.0
        return sum(kr.progress for kr in self.key_results) / len(self.key_results)

    @property
    def is_overdue(self) -> bool:
        return self.end_date < date.today() and self.status not in ("achieved", "archived")

    @property
    def is_editable(self) -> bool:
        """OKR 只在 Draft / Active / Review 状态可编辑。"""
        return can_edit_okr(self.status)

    @property
    def tasks(self) -> list[OKRTask]:
        """该目标下的全部任务（按 KR 顺序展开）。"""
        return [task for kr in self.key_results for task in kr.tasks]


class OkrReview(BaseModel):
    """一次复盘记录（OKRReview 的最小字段）。"""

    model_config = ConfigDict(extra="forbid")
    id: str = Field(min_length=1)
    reviewed_at: datetime
    note: str = ""
    scores: dict[str, int] = Field(default_factory=dict)
    """kr_id -> 0-100 自评分。"""


Objective.model_rebuild()


def can_edit_okr(status: OkrStatus) -> bool:
    """ReviewModeManager.canEditOKR。"""
    return status in EDITABLE_STATUSES


def can_edit_task(task: OKRTask, parent_status: OkrStatus | None) -> bool:
    """ReviewModeManager.canEditTask：任务跟随父目标状态；无父目标时可编辑。"""
    if parent_status is None:
        return True
    return parent_status in EDITABLE_STATUSES


def key_result_is_editable(kr: KeyResult, objective: Objective) -> bool:
    """KeyResult.isEditable：跟随父目标。"""
    return objective.is_editable


class ThreeColumnState(BaseModel):
    """三栏视图状态：sidebar=Objective，content=KR，detail=Task。"""

    model_config = ConfigDict(extra="forbid")
    selected_objective_id: str | None = None
    selected_key_result_id: str | None = None
    visibility: Literal["all", "double", "detail_only", "automatic"] = "all"

    # ContentView 的 navigationSplitViewColumnWidth
    sidebar_width: tuple[int, int, int] = (200, 250, 350)
    content_width: tuple[int, int, int] = (200, 280, 400)
    min_window: tuple[int, int] = (900, 600)

    @property
    def content_placeholder(self) -> str | None:
        """content 栏的空状态文案；None 表示应显示 KR 列表。"""
        if self.selected_objective_id is None:
            return "请选择一个目标"
        return None

    @property
    def detail_placeholder(self) -> str | None:
        """detail 栏的空状态文案；None 表示应显示任务列表。"""
        if self.selected_key_result_id is None:
            return "请选择一个关键结果"
        return None


def select_objective(state: ThreeColumnState, objective_id: str | None) -> ThreeColumnState:
    """onChange(of: selectedObjective)：切换目标时清空 KR 选中。"""
    return state.model_copy(update={"selected_objective_id": objective_id, "selected_key_result_id": None})


def reset_selections_when_empty(state: ThreeColumnState, objectives: list[Objective]) -> ThreeColumnState:
    """onChange(of: objectives)：目标被清空时重置选中。"""
    if not objectives:
        return state.model_copy(update={"selected_objective_id": None, "selected_key_result_id": None})
    return state


class OkrTree(BaseModel):
    """整个三栏结构的数据：按 order 排序的目标列表。"""

    model_config = ConfigDict(extra="forbid")
    objectives: list[Objective] = Field(default_factory=list)

    @model_validator(mode="after")
    def _sort(self) -> "OkrTree":
        self.objectives.sort(key=lambda o: o.order)
        return self

    def column_counts(self) -> dict[str, int]:
        """三栏各自的条目数，供前端渲染徽标。"""
        return {
            "objectives": len(self.objectives),
            "key_results": sum(len(o.key_results) for o in self.objectives),
            "tasks": sum(len(o.tasks) for o in self.objectives),
        }

    def find_objective(self, objective_id: str) -> Objective | None:
        return next((o for o in self.objectives if o.id == objective_id), None)

    def find_key_result(self, key_result_id: str) -> tuple[Objective, KeyResult] | None:
        for objective in self.objectives:
            for kr in objective.key_results:
                if kr.id == key_result_id:
                    return objective, kr
        return None

    def tasks_for(self, key_result_id: str) -> list[OKRTask]:
        """detail 栏要显示的任务列表（按 order 再按优先级排序）。"""
        found = self.find_key_result(key_result_id)
        if found is None:
            return []
        return sorted(found[1].tasks, key=lambda t: (t.order, PRIORITY_RANK[t.priority]))

    def to_columns(self, state: ThreeColumnState) -> dict[str, object]:
        """渲染三栏所需的全部数据。"""
        selected = self.find_objective(state.selected_objective_id) if state.selected_objective_id else None
        return {
            "sidebar": [{"id": o.id, "title": o.title, "status": o.status, "progress": o.progress} for o in self.objectives],
            "content": (
                [{"id": kr.id, "title": kr.title, "progress": kr.progress} for kr in selected.key_results]
                if selected
                else state.content_placeholder
            ),
            "detail": self.tasks_for(state.selected_key_result_id) if state.selected_key_result_id else state.detail_placeholder,
        }
