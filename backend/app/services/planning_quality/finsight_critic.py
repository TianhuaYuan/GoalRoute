# Copied from AdishPadalia26/Finsight-AI (NO LICENSE)，agents/tier3/critic_agent.py + graph/workflow.py:297-302 route_after_critic，然后按 GoalRoute 适配。
"""Critic Agent：对计划做“乐观 vs 现实”压力测试（纯函数）。

- 五个压力场景的打分结构、7 分阈值、三种状态（NEEDS_REVISION / STRESS_TESTED_APPROVED /
  ACCEPTED_WITH_CAVEATS）与 revision_count >= 3 的强制接受规则原样复制；
  金融场景替换为规划场景（见 prompts/critic_stress_test.md）。
- route_after_critic：决定回到排期修订还是批准。
- realism_adjustment：GoalRoute 新增，用历史完成率把乐观估计折算成现实估计。
"""

import json
import statistics
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

CriticStatus = Literal["NEEDS_REVISION", "STRESS_TESTED_APPROVED", "ACCEPTED_WITH_CAVEATS"]
ScenarioId = Literal["OPTIMISM", "OVERLOAD", "DEADLINE", "INTERRUPTION", "DEFERRAL_ACCUMULATION"]
SCENARIO_IDS: tuple[ScenarioId, ...] = ("OPTIMISM", "OVERLOAD", "DEADLINE", "INTERRUPTION", "DEFERRAL_ACCUMULATION")
SCENARIO_LABELS: dict[ScenarioId, str] = {
    "OPTIMISM": "乐观估计", "OVERLOAD": "过载", "DEADLINE": "截止日期",
    "INTERRUPTION": "中断", "DEFERRAL_ACCUMULATION": "顺延累积",
}
PASS_SCORE = 7
MAX_REVISIONS = 3
AgentToRevise = Literal["schedule", "estimates", "deadlines"]


class ScenarioScore(BaseModel):
    """一个场景的韧性评分。"""

    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    id: ScenarioId
    score: int = Field(ge=1, le=10)
    vulnerability: str = Field(min_length=1)
    minimum_change: str = Field(min_length=1)

    @property
    def passed(self) -> bool:
        return self.score >= PASS_SCORE


class CriticScores(BaseModel):
    """Critic 的 JSON 输出；scenarios 必须恰好覆盖五个场景。"""

    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    scenarios: list[ScenarioScore] = Field(min_length=5, max_length=5)
    status: CriticStatus
    agents_to_revise: list[AgentToRevise] = Field(default_factory=list)
    revision_needed: bool = False
    critique: str = ""
    overall_score: float | None = None
    revision_count: int = Field(default=0, ge=0)

    @model_validator(mode="after")
    def _all_scenarios(self) -> "CriticScores":
        if {s.id for s in self.scenarios} != set(SCENARIO_IDS):
            raise ValueError("all 5 scenarios must be scored exactly once")
        return self

    @property
    def failing_scenarios(self) -> list[ScenarioScore]:
        return [s for s in self.scenarios if not s.passed]

    @property
    def mean_score(self) -> float:
        return statistics.fmean(s.score for s in self.scenarios)


def parse_critic_output(raw: str) -> CriticScores:
    """解析 Critic 的 JSON 回复；围栏与前后杂文本会被剥离。"""
    cleaned = raw.strip()
    if cleaned.startswith("```"):
        cleaned = cleaned.split("\n", 1)[1].rsplit("```", 1)[0] if "\n" in cleaned else cleaned.strip("`")
    start = cleaned.find("{")
    end = cleaned.rfind("}")
    if start == -1 or end == -1:
        raise ValueError("critic output is not a JSON object")
    return CriticScores.model_validate(json.loads(cleaned[start : end + 1]))


def accept_with_caveats(revision_count: int, note: str = "") -> CriticScores:
    """revision_count >= 3 时的强制接受（与 CriticAgent.run 一致）。"""
    return CriticScores(
        status="ACCEPTED_WITH_CAVEATS",
        revision_count=revision_count,
        revision_needed=False,
        critique=note or f"Accepted after {revision_count} revision iterations",
        scenarios=[
            ScenarioScore(id=sid, score=PASS_SCORE, vulnerability="未评估：已达修订上限。", minimum_change="无。")
            for sid in SCENARIO_IDS
        ],
    )


def critic_unavailable(reason: str) -> CriticScores:
    """LLM Critic 不可用时的兜底：带保留意见接受（overall_score 70，与源实现一致）。"""
    return CriticScores(
        status="ACCEPTED_WITH_CAVEATS",
        overall_score=70,
        critique=f"LLM critic unavailable — plan accepted without adversarial review. ({reason})",
        revision_needed=False,
        scenarios=[
            ScenarioScore(id=sid, score=PASS_SCORE, vulnerability="未评估：Critic 不可用。", minimum_change="无。")
            for sid in SCENARIO_IDS
        ],
    )


def route_after_critic(scores: CriticScores | None) -> Literal["revise", "approve"]:
    """graph/workflow.py 的条件边：NEEDS_REVISION 且未到上限 -> revise，否则 approve。"""
    if scores is None:
        return "approve"
    if scores.status == "NEEDS_REVISION" and scores.revision_count < MAX_REVISIONS:
        return "revise"
    return "approve"


def derive_status(scenarios: list[ScenarioScore], revision_count: int) -> CriticScores:
    """按总体判定规则从五个场景分数得到 status。"""
    if revision_count >= MAX_REVISIONS:
        status: CriticStatus = "ACCEPTED_WITH_CAVEATS"
    elif any(s.score < PASS_SCORE for s in scenarios):
        status = "NEEDS_REVISION"
    else:
        status = "STRESS_TESTED_APPROVED"
    agents: list[AgentToRevise] = []
    failing = {s.id for s in scenarios if not s.passed}
    if failing & {"OPTIMISM", "OVERLOAD"}:
        agents.extend(["estimates", "schedule"])
    if "DEADLINE" in failing:
        agents.append("deadlines")
    if failing & {"INTERRUPTION", "DEFERRAL_ACCUMULATION"} and "schedule" not in agents:
        agents.append("schedule")
    return CriticScores(
        scenarios=scenarios,
        status=status,
        agents_to_revise=agents,
        revision_needed=status == "NEEDS_REVISION",
        revision_count=revision_count,
        overall_score=statistics.fmean(s.score for s in scenarios) * 10,
    )


# --- 按历史完成率做“乐观 vs 现实”折算（GoalRoute 新增）---


class RealismReport(BaseModel):
    """乐观估计 vs 现实估计的对比。"""

    model_config = ConfigDict(extra="forbid", frozen=True)
    planned_minutes: int = Field(ge=0)
    historical_completion_rate: float = Field(ge=0.0, le=1.0)
    realistic_minutes: float = Field(ge=0.0)
    gap_minutes: float = Field(ge=0.0)
    optimism_ratio: float = Field(ge=0.0)
    """planned / realistic；>= 1.5 视为显著乐观。"""

    @property
    def is_overly_optimistic(self) -> bool:
        return self.optimism_ratio >= 1.5


def realism_adjustment(
    planned_minutes: int,
    historical_completion_rates: list[float],
    *,
    min_samples: int = 1,
) -> RealismReport:
    """用历史完成率（0-1）的均值把计划工时折算成现实工时；样本不足时按 1.0 处理并标记。"""
    rates = [r for r in historical_completion_rates if 0.0 <= r <= 1.0]
    rate = statistics.fmean(rates) if len(rates) >= min_samples and rates else 1.0
    rate = max(rate, 0.01)  # 避免除零：完成率为 0 时现实工时记为 100 倍
    realistic = planned_minutes / rate
    return RealismReport(
        planned_minutes=planned_minutes,
        historical_completion_rate=rate,
        realistic_minutes=round(realistic, 1),
        gap_minutes=round(realistic - planned_minutes, 1),
        optimism_ratio=round(realistic / planned_minutes, 2) if planned_minutes else 0.0,
    )


class PlanLoad(BaseModel):
    """过载检查输入：每段可用分钟与已排分钟。"""

    model_config = ConfigDict(extra="forbid", frozen=True)
    label: str
    available_minutes: int = Field(ge=0)
    planned_minutes: int = Field(ge=0)

    @property
    def load_ratio(self) -> float:
        return self.planned_minutes / self.available_minutes if self.available_minutes else 0.0

    @property
    def is_overloaded(self) -> bool:
        return self.planned_minutes > self.available_minutes


def overload_findings(loads: list[PlanLoad]) -> list[PlanLoad]:
    """返回已过载的时间段（按负载率从高到低）。"""
    return sorted((load for load in loads if load.is_overloaded), key=lambda load: -load.load_ratio)
