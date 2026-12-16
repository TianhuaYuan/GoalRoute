# Copied from abhigyanpatwari/SmartStoneAI (NO LICENSE)，backend/utils/milestone.py + frontend/src/components/component/edit-milestone-button.jsx，然后按 GoalRoute 适配。
"""里程碑生成后的前端微调与目标-里程碑对齐度评估（纯函数）。

- Milestone / ListOfMilestones：pydantic_v1 模型改为 Pydantic v2。
- distribute_weeks：原 dataframe() 里的“里程碑数不超过总周数，余数按比例分配”算法。
- textify_milestones / evaluate_milestones：把里程碑文本与目标描述分别嵌入后算余弦相似度；
  嵌入模型通过参数注入，不绑定 Azure OpenAI。
- diff_milestone_edit：EditMilestoneButton 的 isChanged 判定。
"""

import math
from collections.abc import Callable
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

MAX_MILESTONES = 6
MIN_WEEKS, MAX_WEEKS = 3, 16

PeopleRole = Literal[
    "ML Developer",
    "NLP Developer",
    "Computer Vision Developer",
    "Frontend Developer",
    "Backend Developer",
    "Product",
    "IOT",
    "Finance",
    "Design",
]
PEOPLE_ROLES: tuple[PeopleRole, ...] = (
    "ML Developer",
    "NLP Developer",
    "Computer Vision Developer",
    "Frontend Developer",
    "Backend Developer",
    "Product",
    "IOT",
    "Finance",
    "Design",
)


class Milestone(BaseModel):
    """一个项目里程碑。"""

    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    index: int = Field(ge=1, description="里程碑序号")
    title: str = Field(min_length=1, description="项目里程碑标题")
    description: str = Field(min_length=1, description="这一步具体做什么（可含依赖包名）")
    time: int = Field(ge=1, description="完成该里程碑所需周数")
    roles: list[PeopleRole] = Field(default_factory=list, description="可能相关的团队成员角色")
    deliverables: list[str] = Field(default_factory=list, description="该里程碑的交付物")

    def textify(self) -> str:
        """与 _textify_milestone_one 一致的文本表示。"""
        return f"{self.index}. {self.title} | Duration: {self.time}\n            {self.description}\n            Deliverables: {', '.join(self.deliverables)}\n            "


class ListOfMilestones(BaseModel):
    """一次生成的里程碑集合（<= 6 个）。"""

    model_config = ConfigDict(extra="forbid")
    milestones: list[Milestone] = Field(max_length=MAX_MILESTONES)

    @model_validator(mode="after")
    def _renumber(self) -> "ListOfMilestones":
        for position, milestone in enumerate(self.milestones, start=1):
            milestone.index = position
        return self

    def distribute_weeks(self, total_weeks: int) -> list[int]:
        """原 dataframe() 的时长分配：里程碑数不超过总周数，余数轮流加到前面的里程碑。"""
        if total_weeks < MIN_WEEKS or total_weeks > MAX_WEEKS:
            raise ValueError(f"total_weeks must be between {MIN_WEEKS} and {MAX_WEEKS}")
        num = min(len(self.milestones), total_weeks)
        time = [1] * num
        remaining = total_weeks - num
        for i in range(remaining):
            time[i % num] += 1
        return time

    def textify(self) -> str:
        """与 _textify_milestones 一致：所有里程碑文本拼接。"""
        if not self.milestones:
            raise ValueError("milestones is empty; generate before textifying")
        return "".join(m.textify() for m in self.milestones)


def textify_milestones(milestones: ListOfMilestones) -> str:
    """evaluate_milestones 使用的人口：里程碑整体文本。"""
    return milestones.textify()


def cosine_similarity(a: list[float], b: list[float]) -> float:
    """与 langchain_community.utils.math.cosine_similarity 等价的纯 Python 实现。"""
    if len(a) != len(b):
        raise ValueError("vectors must have the same length")
    dot = sum(x * y for x, y in zip(a, b, strict=True))
    norm_a = math.sqrt(sum(x * x for x in a))
    norm_b = math.sqrt(sum(y * y for y in b))
    if norm_a == 0.0 or norm_b == 0.0:
        raise ValueError("zero vector has no cosine similarity")
    return dot / (norm_a * norm_b)


class AlignmentScore(BaseModel):
    """目标-里程碑对齐度。"""

    model_config = ConfigDict(extra="forbid", frozen=True)
    similarity: float = Field(ge=-1.0, le=1.0)
    """里程碑文本与目标描述嵌入的余弦相似度。"""
    compared_with: Literal["detailed", "summarized"]
    milestone_count: int
    average_weeks: float


def evaluate_milestones(
    milestones: ListOfMilestones,
    *,
    detailed_description: str,
    summarized_description: str | None,
    embed: Callable[[str], list[float]],
    with_summary: bool = False,
) -> AlignmentScore:
    """evaluate_milestones 的移植：embed 为注入的嵌入函数（如 model.embed_query）。"""
    reference = summarized_description if with_summary else detailed_description
    if reference is None:
        raise ValueError("summarized_description is required when with_summary=True")
    similarity = cosine_similarity(embed(textify_milestones(milestones)), embed(reference))
    weeks = milestones.distribute_weeks(sum(m.time for m in milestones.milestones))
    return AlignmentScore(
        similarity=similarity,
        compared_with="summarized" if with_summary else "detailed",
        milestone_count=len(milestones.milestones),
        average_weeks=(sum(weeks) / len(weeks)) if weeks else 0.0,
    )


# --- 前端微调（edit-milestone-button.jsx）---


class MilestoneEdit(BaseModel):
    """EditMilestoneButton 的 state：标题、描述、角色、交付物。"""

    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    title: str = Field(min_length=1)
    description: str = Field(min_length=1)
    roles: list[str] = Field(default_factory=list)
    deliverables: list[str] = Field(default_factory=list)


class MilestoneEditResult(BaseModel):
    """保存前的判定：changed 为 False 时不应调用后端。"""

    model_config = ConfigDict(extra="forbid", frozen=True)
    changed: bool
    updated: Milestone
    error: str | None = None


def diff_milestone_edit(initial: Milestone, edit: MilestoneEdit) -> MilestoneEditResult:
    """handleSaveChanges 的 isChanged 判定 + 组装 updatedMilestone；空角色 / 空交付物会被剔除。"""
    roles = [r for r in edit.roles if r]
    deliverables = [d for d in edit.deliverables if d]
    changed = (
        edit.title != initial.title
        or edit.description != initial.description
        or roles != list(initial.roles)
        or deliverables != list(initial.deliverables)
    )
    if not roles or not deliverables:
        return MilestoneEditResult(
            changed=changed, updated=initial, error="至少需要一个角色和一个交付物。"
        )
    updated = initial.model_copy(
        update={"title": edit.title, "description": edit.description, "roles": roles, "deliverables": deliverables}  # type: ignore[arg-type]
    )
    return MilestoneEditResult(changed=changed, updated=updated)


class MilestoneGenerateRequest(BaseModel):
    """RequestData 的规划相关子集。"""

    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    project_description: str = Field(min_length=1)
    modifying_prompt: str | None = None
    total_weeks: int = Field(default=6, ge=MIN_WEEKS, le=MAX_WEEKS)
    evaluate: bool = False

    @property
    def max_milestones(self) -> int:
        """提示词里的 `up to N`：min(6, total_weeks)。"""
        return min(MAX_MILESTONES, self.total_weeks)
