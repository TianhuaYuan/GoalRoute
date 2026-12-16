# Copied from mayankmittal29/Buddy.ai (NO LICENSE)，evals/run_evals.py + evals/README.md（cases/<skill>_cases.yaml 结构），然后按 GoalRoute 适配。
"""评测集组织与离线评分（纯函数，不调用模型、不连数据库）。

- EvalCase 对应 evals/cases/<skill>_cases.yaml 里的一个用例；category 七类原样保留。
- 轨迹匹配：expected_tool_calls 必须是实际 tool_calls 的“保序子序列”。
- 结果评分：expected_outcome 与最终回复的关键词重叠率 >= 0.25。
- run_evals.py 里调用真实 ADK runner / LangSmith 的部分被抽掉，改为 evaluate_case(trajectory, response)。
"""

import json
import re
from pathlib import Path
from typing import Any, Literal

import pydantic
from pydantic import BaseModel, ConfigDict, Field

EvalCategory = Literal[
    "happy_path", "ambiguous_input", "hitl_required", "adversarial", "read_only", "edge_case", "boundary"
]
EVAL_CATEGORIES: tuple[EvalCategory, ...] = (
    "happy_path", "ambiguous_input", "hitl_required", "adversarial", "read_only", "edge_case", "boundary",
)
"""每个 skill 的用例文件至少覆盖 happy_path / ambiguous_input / hitl_required / adversarial。"""

REQUIRED_CATEGORIES: frozenset[EvalCategory] = frozenset(
    {"happy_path", "ambiguous_input", "hitl_required", "adversarial"}
)

OUTCOME_OVERLAP_THRESHOLD = 0.25

_STOPWORDS: frozenset[str] = frozenset({
    "a", "an", "the", "and", "or", "but", "if", "of", "to", "in", "on", "for", "with", "as", "by", "at",
    "is", "are", "was", "were", "be", "been", "being", "this", "that", "not", "no", "only", "never",
    "must", "should", "would", "could", "rather", "than", "its", "their", "they", "he", "she", "you",
    "your", "grounded", "actual", "return", "value", "tools", "agent", "either", "will", "does", "do",
})


class EvalCase(BaseModel):
    """一条黄金用例。"""

    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    id: str = Field(min_length=1)
    category: EvalCategory
    input: str = Field(min_length=1)
    expected_tool_calls: list[str] = Field(default_factory=list)
    expected_outcome: str = ""
    expected_tool_calls_forbidden: list[str] = Field(default_factory=list)
    """GoalRoute 新增：boundary 用例里不得出现的工具。"""

    @property
    def skill_id(self) -> str:
        """约定 `<skill>_<name>` 形式的 id，取第一段作为 skill。"""
        return self.id.split("_", 1)[0]


class CaseResult(BaseModel):
    """一条用例的评分结果。"""

    model_config = ConfigDict(extra="forbid")
    id: str
    category: EvalCategory
    passed: bool
    trajectory_ok: bool
    outcome_ok: bool
    forbidden_tools_ok: bool
    tool_calls: list[str]
    expected_tool_calls: list[str]
    overlap: float
    error: str | None = None
    final_text: str = ""


class SkillSummary(BaseModel):
    """一个 skill 的汇总行。"""

    model_config = ConfigDict(extra="forbid")
    skill_id: str
    passed: int
    total: int
    failed_cases: list[str]

    @property
    def all_passed(self) -> bool:
        return self.passed == self.total


def _keywords(text: str) -> set[str]:
    """英文关键词（去停用词、长度 > 2）；中文按 2 字以上的连续片段切分（GoalRoute 适配）。"""
    words = set(re.findall(r"[a-zA-Z][a-zA-Z0-9_]*", (text or "").lower()))
    keywords = {w for w in words if w not in _STOPWORDS and len(w) > 2}
    for run in re.findall(r"[\u4e00-\u9fff]+", text or ""):
        keywords.update(run[i : i + 2] for i in range(len(run) - 1))
    return keywords


def is_subsequence(expected: list[str], actual: list[str]) -> bool:
    """expected 是否按顺序出现在 actual 中（允许中间夹杂其他调用）。"""
    it = iter(actual)
    return all(name in it for name in expected)


def outcome_overlap(expected_outcome: str, final_text: str) -> float:
    """expected_outcome 的关键词有多少出现在最终回复里。"""
    expected_words = _keywords(expected_outcome)
    if not expected_words:
        return 1.0
    return len(expected_words & _keywords(final_text)) / len(expected_words)


def evaluate_case(
    case: EvalCase,
    *,
    tool_calls: list[str],
    final_text: str,
    error: str | None = None,
) -> CaseResult:
    """对一条已经跑完的用例评分（替代 run_case 中调用真实 runner 的部分）。"""
    trajectory_ok = is_subsequence(case.expected_tool_calls, tool_calls)
    overlap = outcome_overlap(case.expected_outcome, final_text)
    outcome_ok = overlap >= OUTCOME_OVERLAP_THRESHOLD
    forbidden_ok = not any(tool in tool_calls for tool in case.expected_tool_calls_forbidden)
    return CaseResult(
        id=case.id,
        category=case.category,
        passed=bool(trajectory_ok and outcome_ok and forbidden_ok and error is None),
        trajectory_ok=trajectory_ok,
        outcome_ok=outcome_ok,
        forbidden_tools_ok=forbidden_ok,
        tool_calls=tool_calls,
        expected_tool_calls=case.expected_tool_calls,
        overlap=round(overlap, 2),
        error=error,
        final_text=final_text[:200],
    )


def summarize(results_by_skill: dict[str, list[CaseResult]]) -> list[SkillSummary]:
    """按 skill 汇总 pass/total 与失败用例 id。"""
    summary: list[SkillSummary] = []
    for skill_id, results in results_by_skill.items():
        summary.append(
            SkillSummary(
                skill_id=skill_id,
                passed=sum(1 for r in results if r.passed),
                total=len(results),
                failed_cases=[r.id for r in results if not r.passed],
            )
        )
    return summary


def print_summary(results_by_skill: dict[str, list[CaseResult]]) -> bool:
    """打印 run_evals.py 风格的汇总表；全部通过返回 True。"""
    all_passed = True
    print("\n" + "=" * 78)
    print(f"{'SKILL':<16}{'PASS/TOTAL':<12}{'FAILED CASES'}")
    print("-" * 78)
    for row in summarize(results_by_skill):
        if row.failed_cases:
            all_passed = False
        print(f"{row.skill_id:<16}{f'{row.passed}/{row.total}':<12}{', '.join(row.failed_cases) or '-'}")
    print("=" * 78)
    for skill_id, results in results_by_skill.items():
        for r in results:
            if r.passed:
                continue
            print(f"\n--- FAILED: {skill_id}/{r.id} ({r.category}) ---")
            print(f"  expected_tool_calls: {r.expected_tool_calls}")
            print(f"  actual tool_calls:   {r.tool_calls}")
            print(f"  trajectory_ok={r.trajectory_ok}  outcome_ok={r.outcome_ok} (overlap={r.overlap})")
            if r.error:
                print(f"  error: {r.error}")
            print(f"  final_text: {r.final_text!r}")
    return all_passed


def check_case_coverage(cases: list[EvalCase]) -> list[str]:
    """README 的覆盖要求：每个 skill 文件至少含四类用例；返回缺失项。"""
    present = {c.category for c in cases}
    return sorted(REQUIRED_CATEGORIES - present)


def _cases_from_data(data: Any) -> list[EvalCase]:
    if not isinstance(data, list):
        raise ValueError("case file must contain a list of cases")
    return [EvalCase.model_validate(item) for item in data]


def load_cases_file(path: Path) -> list[EvalCase]:
    """读取 `<skill>_cases.yaml`（需 PyYAML）或 `.json`。"""
    text = path.read_text(encoding="utf-8")
    if path.suffix == ".json":
        return _cases_from_data(json.loads(text))
    try:
        import yaml  # type: ignore[import-untyped]  # noqa: PLC0415 - 可选依赖，缺失时回退 JSON
    except ModuleNotFoundError as exc:  # pragma: no cover - 取决于运行环境
        raise ValueError("PyYAML is required to read .yaml case files") from exc
    return _cases_from_data(yaml.safe_load(text))


def load_cases(cases_dir: Path, skill_filter: str | None = None, limit: int | None = None) -> dict[str, list[EvalCase]]:
    """按 `<skill>_cases.{yaml,json}` 文件名分组加载。"""
    cases_by_skill: dict[str, list[EvalCase]] = {}
    for path in sorted(cases_dir.glob("*_cases.*")):
        skill_id = path.name.split("_cases.", 1)[0]
        if skill_filter and skill_id != skill_filter:
            continue
        cases = load_cases_file(path)
        if limit:
            cases = cases[:limit]
        cases_by_skill[skill_id] = cases
    return cases_by_skill


def validate_case_object(data: object) -> list[str]:
    """校验一条用例字典；返回错误文案列表（空列表表示合法）。"""
    try:
        EvalCase.model_validate(data)
    except pydantic.ValidationError as exc:
        return [f"{'.'.join(str(p) for p in e['loc'])}: {e['msg']}" for e in exc.errors()]
    return []
