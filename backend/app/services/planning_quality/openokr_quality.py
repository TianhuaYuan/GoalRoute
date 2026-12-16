# Copied from open-okr/open-okr (GNU AGPL-3.0)，packages/method/src/quality.ts + enforcement.ts + packages/core/src/quality/service.ts:154-161,183-237，然后按 GoalRoute 适配。
"""OKR Coach 草稿质量检查：规则目录、评估函数、强度分与执行级别（纯函数）。

- 规则目录（OBJ-1..5、KR-1..7、AL-1..6）原样复制；condition 字段保留英文作为匹配键，
  prompt 与 condition 的展示文案译成中文。
- evaluate_objective / evaluate_key_results / evaluate_alignment / strength_score /
  apply_enforcement 一一对应；TypeScript 的 readonly 接口改为 Pydantic v2 模型。
- evaluate_goal 合并了 core/quality/service.ts 里 judgeInTx 的“严格模式 + 取 flags”逻辑，
  去掉了数据库事务部分。
"""

import re
from collections.abc import Sequence
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from app.services.planning_quality.openokr_word_lists import (
    matches_end_state_shape,
    normalise_arabic_indic_digits,
    skips_english_word_checks,
    word_lists_from,
)

QualityStatus = Literal["pass", "info", "warn", "fail", "todo"]
CheckGroup = Literal["objective", "key_result", "alignment", "cycle"]
KeyResultKind = Literal["metric", "maintain", "milestone", "baseline"]
IndicatorType = Literal["leading", "lagging"]
Direction = Literal["increase", "reduce", "maintain", "move"]
OkrKind = Literal["committed", "aspirational"]
DraftVerdict = Literal["near_certain", "comfortable", "sweet_spot", "moonshot"]
EnforcementLevel = Literal["block", "structural", "warn", "info", "off"]
CheckEnforcement = Literal["asMethod", "block", "structural", "warn", "info", "off"]
ObjectiveLevel = Literal["company", "department", "team", "individual"]

WORD_CHECKS_SKIPPED_NOTICE = "词表检查只识别英文，这段文字未做词表检查。"

_WORST: dict[str, float] = {"pass": 0, "info": 0.5, "todo": 1, "warn": 2, "fail": 3}


class ConditionRow(BaseModel):
    """规则的一行条件：condition 为匹配键（英文），label 为中文展示名。"""

    model_config = ConfigDict(extra="forbid", frozen=True)
    condition: str
    status: QualityStatus
    prompt: str
    label: str


class QualityCheck(BaseModel):
    """一条质量规则及其条件表（首个匹配生效）。"""

    model_config = ConfigDict(extra="forbid", frozen=True)
    id: str
    group: CheckGroup
    title: str
    feeds_strength_score: bool
    conditions: tuple[ConditionRow, ...]


class QualityVerdict(BaseModel):
    """一条规则的判定结果。"""

    model_config = ConfigDict(extra="forbid")
    id: str
    status: QualityStatus
    prompt: str
    condition: str
    feeds_strength_score: bool
    word_checks_skipped: bool = False


class KeyResultVerdict(QualityVerdict):
    """按关键结果逐条评估后的汇总；key_results 是触发该规则的 KR 下标。"""

    key_results: tuple[int, ...] = ()


def _row(condition: str, status: QualityStatus, prompt: str, label: str) -> ConditionRow:
    return ConditionRow(condition=condition, status=status, prompt=prompt, label=label)


OBJECTIVE_CHECKS: tuple[QualityCheck, ...] = (
    QualityCheck(
        id="OBJ-1", group="objective", title="结果而非产出", feeds_strength_score=True,
        conditions=(
            _row("Starts with an output verb", "warn",
                 "目标以交付物开头。如果做完了它却什么都没变，算成功吗？写出你想要的变化，把交付物放进关键结果或举措。",
                 "以产出动词开头"),
            _row("Matches an end-state shape", "pass",
                 "这写出了你想处于的状态。交付物继续留在关键结果里。", "匹配终态句式"),
            _row("Contains an output verb anywhere", "warn",
                 "这里有产出语言。做完之后什么会成立？把它放在前面。", "任意位置含产出动词"),
            _row("Bare metric movement, no why", "warn",
                 "只写指标变化通常是伪装的关键结果。结果是变化背后的原因。补上原因，或以终态开头。", "只有指标变化，没有原因"),
            _row("Metric movement with a why", "pass",
                 "变化与原因成对出现。更强写法：以终态开头，让关键结果承载变化。", "指标变化带原因"),
            _row("Names a change in state", "pass",
                 "这是状态变化，不是待办。交付物继续留在关键结果里。", "描述了状态变化"),
            _row("Cannot tell", "pass",
                 "提示：做完它之后会不会其实什么都没改善？如果会，围绕改善重写。", "无法判断"),
        ),
    ),
    QualityCheck(
        id="OBJ-2", group="objective", title="定性且好记", feeds_strength_score=True,
        conditions=(
            _row("Contains digits other than a four-digit year", "warn",
                 "指标通常属于关键结果。目标保持定性好记。", "含四位年份以外的数字"),
            _row("More than 18 words", "warn",
                 "精简它。团队背不下来的目标无法指导日常决策。", "超过 18 个词"),
            _row("Otherwise", "pass",
                 "长度合适且定性。读一遍：它会让团队眼睛一亮吗？", "其他情况"),
        ),
    ),
    QualityCheck(
        id="OBJ-3", group="objective", title="有时间范围", feeds_strength_score=True,
        conditions=(
            _row("No cycle and no explicit timeframe", "fail",
                 "没有截止时间的 OKR 只是愿望。放进一个周期，或写明它运行的时间窗口。", "无周期也无时间范围"),
            _row("In a cycle or carrying a timeframe", "pass",
                 "有时间范围，可以被复盘而不是一直漂着。", "在周期内或有时间范围"),
        ),
    ),
    QualityCheck(
        id="OBJ-4", group="objective", title="有负责人", feeds_strength_score=True,
        conditions=(
            _row("No named owner", "fail",
                 "没人负责它。写出对它汇报的人，否则它属于所有人也就是不属于任何人。", "没有负责人"),
            _row("No named reviewer where reviewers are required", "fail",
                 "本工作区要求评审人，由其确认检视记录。写出阅读记录的人。", "要求评审人但未指定"),
            _row("Owner and reviewer named", "pass", "有人负责也有人评审，闭环落在具体的人身上。", "负责人与评审人均已指定"),
            _row("Owner named", "pass", "有人负责。本工作区的实践不要求任何人确认其检视记录。", "已指定负责人"),
        ),
    ),
    QualityCheck(
        id="OBJ-5", group="objective", title="数量克制", feeds_strength_score=True,
        conditions=(
            _row("Company level above the company cap", "warn",
                 "公司级目标过多。如果必须取舍，会放弃哪一个？放弃它。", "公司级超过上限"),
            _row("Above the per-unit cap", "warn",
                 "目标数量超过一个单元能同时装在脑子里的上限。专注才是关键。", "超过单元上限"),
            _row("Within the cap", "pass", "团队能记住的数量。", "在上限内"),
        ),
    ),
)

KEY_RESULT_CHECKS: tuple[QualityCheck, ...] = (
    QualityCheck(
        id="KR-1", group="key_result", title="数量", feeds_strength_score=True,
        conditions=(
            _row("None at all", "fail",
                 "没有关键结果的目标只是意向。周期结束时，你怎么知道它发生了没有？", "一个都没有"),
            _row("Above the upper bound", "warn", "如果必须取舍，会放弃哪一个？", "超过上限"),
            _row("Exactly one", "warn", "一个指标能从每个角度证明它吗？", "只有一个"),
            _row("Within the bounds", "pass",
                 "从多个角度证明目标，又不至于变成待办清单的数量。", "在范围内"),
        ),
    ),
    QualityCheck(
        id="KR-2", group="key_result", title="可验证", feeds_strength_score=True,
        conditions=(
            _row('Metric with a baseline and a target, or "from X to Y"', "pass",
                 "从现在的位置到必须到达的位置，可衡量。", "有基线和目标值，或“从 X 到 Y”"),
            _row("Metric with a target but no baseline", "warn",
                 "有目标值没有基线。没有起点，就无法证明变化。", "有目标值但无基线"),
            _row("Metric with no numbers", "warn",
                 "今天的数据是多少，要落到哪里？如果只是做没做完，改成里程碑型关键结果。", "没有任何数字"),
            _row("Maintain with a band", "pass", "清晰：在区间内或不在。", "维持型且有区间"),
            _row("Milestone with a due date", "pass",
                 "可验证：按日期做没做完。再检查它证明的是目标，而不只是计划。", "里程碑型且有截止日期"),
            _row("Baseline", "pass", "把数据建立起来本身就是合理的关键结果。", "基线型"),
        ),
    ),
    QualityCheck(
        id="KR-3", group="key_result", title="完整", feeds_strength_score=True,
        conditions=(
            _row("Target, date or owner missing", "fail",
                 "缺了目标值、日期或负责人。没有它们就无法做检视。", "缺目标值、日期或负责人"),
            _row("Baseline missing", "warn",
                 "没有基线。如果今天的数据未知，建立基线可以作为单独的关键结果。", "缺基线"),
            _row("All four present", "pass",
                 "基线、目标值、日期和负责人齐全，可以做检视而不是争论。", "四项齐全"),
            _row("Complete for its kind", "pass", "该类型需要的信息齐全，可以做检视而不是争论。", "对该类型完整"),
        ),
    ),
    QualityCheck(
        id="KR-4", group="key_result", title="领先与滞后", feeds_strength_score=True,
        conditions=(
            _row("None tagged", "pass",
                 "标记是可选的。当它有助于说明能否及时发现问题的时候，再标记领先或滞后。", "未标记"),
            _row("All lagging", "warn", "只有到最后才知道成没成。", "全是滞后"),
            _row("All leading", "warn", "哪一个关键结果证明结果已经落地？", "全是领先"),
            _row("At least one of each", "pass",
                 "各有一个，既有早期信号也有最终答案。", "至少各一个"),
        ),
    ),
    QualityCheck(
        id="KR-5", group="key_result", title="影响而非工作量", feeds_strength_score=True,
        conditions=(
            _row("Activity noun, no impact word, no purpose", "warn",
                 "这衡量的是活动量。追问为什么：更多通话，为了什么？如果能衡量那个影响，把它作为关键结果，活动量作为领先指标。",
                 "活动名词，无影响词，无目的"),
            _row("Output verb with fewer than two numbers", "warn",
                 "读起来像里程碑。如果是，标记为里程碑型；否则衡量它带来的变化。", "产出动词且少于两个数字"),
            _row("Activity plus a why, but the target sits on the activity", "warn",
                 "直觉是对的，但考虑反过来：衡量影响本身，活动量作为标记的领先指标。", "活动加原因，但目标落在活动上"),
            _row("Otherwise", "pass", "这些衡量的是影响而不是活动。", "其他情况"),
        ),
    ),
    QualityCheck(
        id="KR-6", group="key_result", title="有野心且诚实", feeds_strength_score=True,
        conditions=(
            _row("Nothing aspirational to judge", "pass",
                 "承诺型关键结果按承诺下限评估，不按挑战性：高置信度对承诺是正确的。", "没有可评估的挑战型"),
            _row("Nobody has set a confidence yet", "todo",
                 "尚未设置置信度。询问负责人对每一条的把握，并评估整体而不是单条。", "尚无人设置置信度"),
            _row("Near certain", "warn",
                 "几乎确定。如果必须交付，标为承诺型；如果是挑战，提高目标值。", "几乎确定"),
            _row("Comfortable", "warn", "太舒服。真正的挑战通常是 5 成把握。", "太舒服"),
            _row("The sweet spot", "pass", "一个你仍相信的真实挑战。", "甜点区"),
            _row("Moonshot", "warn", "登月计划。确保有可信路径，并预期低分。", "登月"),
        ),
    ),
    QualityCheck(
        id="KR-7", group="key_result", title="方向已设定", feeds_strength_score=True,
        conditions=(
            _row("No direction", "fail",
                 "没有说明这个数字应向哪个方向变化：未设置方向，基线和目标值也无法体现。设置方向，或给出两个数字。",
                 "无方向"),
            _row("No direction, and the baseline equals the target", "fail",
                 "基线等于目标值，这个指标不产生任何变化。它是维持型（保持在区间内）还是里程碑型（做没做完）？否则设置方向。",
                 "无方向且基线等于目标值"),
            _row("Baseline equals target", "warn",
                 "基线等于目标值，这个指标不产生任何变化。它是维持型（保持在区间内）还是里程碑型（做没做完）？",
                 "基线等于目标值"),
            _row("Direction set", "pass", "方向已设定，进度可以直接从数字读出。", "已设定方向"),
            _row("Not asked of this kind", "pass",
                 "维持型、里程碑型或基线型关键结果按自身进度读取，不需要方向。", "该类型不要求"),
        ),
    ),
)

AL1_UNALIGNED = "Unaligned"
AL1_SHORT_CONTRIBUTION = "Short contribution"

ALIGNMENT_CHECKS: tuple[QualityCheck, ...] = (
    QualityCheck(
        id="AL-1", group="alignment", title="支撑更大的优先级", feeds_strength_score=True,
        conditions=(
            _row(AL1_UNALIGNED, "warn", "它推进了哪个优先级？对齐到一个，或说明为何独立存在。", "未对齐"),
            _row(AL1_SHORT_CONTRIBUTION, "warn", "“增长”不是优先级，只是一个词。哪个增长目标，谁的？", "贡献描述过短"),
            _row("A parent, a stated contribution or a standalone reason", "pass",
                 "它写出了支撑什么，或为何独立存在，上级能看到它存在的理由。", "有父目标、有贡献说明或有独立理由"),
        ),
    ),
    QualityCheck(
        id="AL-2", group="alignment", title="只有一个父级", feeds_strength_score=True,
        conditions=(
            _row("Enforced in the schema", "pass",
                 "一个目标只对齐一个父目标，或一个父关键结果，或都不对齐。绝不会两者皆有，数据库拒绝存储其他情况。",
                 "由 schema 强制"),
        ),
    ),
    QualityCheck(
        id="AL-3", group="alignment", title="不跨级", feeds_strength_score=True,
        conditions=(
            _row("Skips a level", "warn",
                 "它跳过了一个周期内在使用的层级，中间层看不到自己负责的东西。这是你想要的级联吗？", "跨级"),
            _row("Aligned one level up", "pass", "向上对齐一级，没有绕过任何中间层。", "向上对齐一级"),
        ),
    ),
    QualityCheck(
        id="AL-4", group="alignment", title="公司级锚点", feeds_strength_score=True,
        conditions=(
            _row("No company-level objective", "warn",
                 "这棵树没有锚点。至少要有一个公司级目标在顶端，否则下面的所有对齐都指向空处。", "没有公司级目标"),
            _row("Anchored", "pass", "一个公司级目标锚定了这棵树。", "已锚定"),
        ),
    ),
    QualityCheck(
        id="AL-5", group="alignment", title="依赖已声明", feeds_strength_score=True,
        conditions=(
            _row("A cross-team dependency is neither confirmed, escalated nor risk-owned", "warn",
                 "一个跨团队依赖既未被提供方确认，也未升级到发起人，也未登记为有负责人的风险。选哪一个？",
                 "跨团队依赖未确认、未升级、未登记风险"),
            _row("Every dependency confirmed, escalated or risk-owned", "pass",
                 "每个跨团队依赖都已确认、已升级到发起人，或已作为风险由人负责。", "所有依赖已确认、已升级或已登记风险"),
        ),
    ),
    QualityCheck(
        id="AL-6", group="alignment", title="不是孤岛", feeds_strength_score=True,
        conditions=(
            _row("A department subtree with no horizontal dependency", "warn",
                 "这个部门不依赖任何人，也没人依赖它。可能是孤岛。真的如此，还是依赖从未被写下来？", "部门子树无横向依赖"),
            _row("Horizontal dependencies present", "pass", "这个部门有横向连接，而不仅仅是向上。", "存在横向依赖"),
        ),
    ),
)

ALL_CHECKS: tuple[QualityCheck, ...] = (*OBJECTIVE_CHECKS, *KEY_RESULT_CHECKS, *ALIGNMENT_CHECKS)
_CHECKS_BY_ID: dict[str, QualityCheck] = {c.id: c for c in ALL_CHECKS}


def check(check_id: str) -> QualityCheck:
    found = _CHECKS_BY_ID.get(check_id)
    if found is None:
        raise ValueError(f"No such check: {check_id}")
    return found


def row_of(rule: QualityCheck, condition: str) -> ConditionRow:
    for entry in rule.conditions:
        if entry.condition == condition:
            return entry
    raise ValueError(f'{rule.id} has no condition "{condition}"')


def verdict_of(rule: QualityCheck, condition: str) -> QualityVerdict:
    row = row_of(rule, condition)
    return QualityVerdict(
        id=rule.id, status=row.status, prompt=row.prompt, condition=row.condition,
        feeds_strength_score=rule.feeds_strength_score,
    )


def _skipped_word_verdict(rule: QualityCheck) -> QualityVerdict:
    return QualityVerdict(
        id=rule.id, status="info", prompt=WORD_CHECKS_SKIPPED_NOTICE,
        condition="English word checks skipped", feeds_strength_score=False, word_checks_skipped=True,
    )


# --- 阈值（thresholds.ts 的默认值）---


class QualityThresholds(BaseModel):
    """§11 中与质量检查相关的参数及默认值。"""

    model_config = ConfigDict(extra="forbid", frozen=True)
    coach_strictness: Literal["warn", "strict"] = "warn"
    strength_score_warn_weight: float = 0.5
    key_results_per_objective_low: int = 2
    key_results_per_objective_high: int = 5
    objective_length_limit: int = 18
    company_objective_cap: int = 5
    objectives_per_unit_cap: int = 3
    draft_near_certain: float = 0.9
    draft_comfortable: float = 0.7
    draft_moonshot: float = 0.3
    word_lists: dict[str, list[str]] = Field(default_factory=dict)


# --- 输入模型 ---


class ObjectiveInput(BaseModel):
    """目标的评估输入。"""

    model_config = ConfigDict(extra="forbid")
    title: str
    has_cycle: bool
    has_timeframe: bool
    champion_id: str | None
    reviewer_id: str | None
    reviewer_required: bool = False
    objectives_in_unit: int = Field(ge=1)
    level: ObjectiveLevel = "individual"


class KeyResultInput(BaseModel):
    """关键结果的评估输入；kind 缺省为 metric。"""

    model_config = ConfigDict(extra="forbid")
    text: str
    baseline: float | None = None
    target: float | None = None
    due_on: str | None = None
    owner_id: str | None = None
    indicator_type: IndicatorType | None = None
    direction: Direction | None = None
    confidence: float | None = Field(default=None, ge=0.0, le=1.0)
    key_result_kind: KeyResultKind = "metric"
    kind: OkrKind = "aspirational"


class AlignmentFinding(BaseModel):
    """对齐引擎输出的一条发现。"""

    model_config = ConfigDict(extra="forbid", frozen=True)
    rule_key: str
    condition: str | None = None


class AlignmentCheckInput(BaseModel):
    """AL-5 的答案来自依赖登记表；None 表示尚无人回答（todo）。"""

    model_config = ConfigDict(extra="forbid")
    findings: tuple[AlignmentFinding, ...] = ()
    every_dependency_resolved: bool | None = None


# --- 文本辅助 ---


def _words(text: str) -> list[str]:
    return [w for w in text.strip().split() if w]


def _contains(text: str, terms: tuple[str, ...]) -> bool:
    """整词 / 整短语包含，避免 run 命中 running。"""
    lower = f" {re.sub(r'[^a-z0-9\s-]', ' ', text.lower())} "
    return any(f" {term} " in lower for term in terms)


def _starts_with(text: str, terms: tuple[str, ...]) -> bool:
    lower = text.lower().lstrip()
    return any(lower == term or lower.startswith(f"{term} ") for term in terms)


def _numbers_in(text: str) -> int:
    return len(re.findall(r"\d+(?:[.,]\d+)?", normalise_arabic_indic_digits(text)))


# --- OBJ ---


def _evaluate_objective_wording(title: str, lists: dict[str, tuple[str, ...]]) -> QualityVerdict:
    obj1 = check("OBJ-1")
    starts_output = _starts_with(title, lists["outputVerbs"])
    starts_movement = _starts_with(title, lists["movementVerbs"])
    has_why = _contains(title, lists["whyMarkers"])
    has_state = _contains(title, lists["stateWords"])
    # §4.1 表格自上而下首个匹配生效。
    if starts_output:
        return verdict_of(obj1, "Starts with an output verb")
    if matches_end_state_shape(title):
        return verdict_of(obj1, "Matches an end-state shape")
    if _contains(title, lists["outputVerbs"]):
        return verdict_of(obj1, "Contains an output verb anywhere")
    if starts_movement and re.search(r"\d", title) and not has_why:
        return verdict_of(obj1, "Bare metric movement, no why")
    if starts_movement and has_why:
        return verdict_of(obj1, "Metric movement with a why")
    if has_state:
        return verdict_of(obj1, "Names a change in state")
    return verdict_of(obj1, "Cannot tell")


def evaluate_objective(inp: ObjectiveInput, thresholds: QualityThresholds | None = None) -> list[QualityVerdict]:
    """§4.1 的五条目标规则，每条首个匹配生效。"""
    th = thresholds or QualityThresholds()
    title = inp.title.strip()
    digits_title = normalise_arabic_indic_digits(title)
    has_metric_digits = bool(re.search(
        r"\d", re.sub(r"\b(19|20)\d{2}\b", "", re.sub(r"\bQ[1-4]\b", "", digits_title, flags=re.IGNORECASE))
    ))
    lists = word_lists_from(th.word_lists)
    skip_words = skips_english_word_checks(title)
    obj1 = _skipped_word_verdict(check("OBJ-1")) if skip_words else _evaluate_objective_wording(title, lists)

    obj2 = check("OBJ-2")
    if has_metric_digits:
        obj2_verdict = verdict_of(obj2, "Contains digits other than a four-digit year").model_copy(
            update={"word_checks_skipped": skip_words}
        )
    elif skip_words:
        obj2_verdict = _skipped_word_verdict(obj2)
    elif len(_words(title)) > th.objective_length_limit:
        obj2_verdict = verdict_of(obj2, "More than 18 words")
    else:
        obj2_verdict = verdict_of(obj2, "Otherwise")

    obj3 = check("OBJ-3")
    obj3_verdict = verdict_of(
        obj3, "In a cycle or carrying a timeframe" if (inp.has_cycle or inp.has_timeframe) else "No cycle and no explicit timeframe"
    )

    obj4 = check("OBJ-4")
    if not inp.champion_id:
        obj4_verdict = verdict_of(obj4, "No named owner")
    elif inp.reviewer_id:
        obj4_verdict = verdict_of(obj4, "Owner and reviewer named")
    elif inp.reviewer_required:
        obj4_verdict = verdict_of(obj4, "No named reviewer where reviewers are required")
    else:
        obj4_verdict = verdict_of(obj4, "Owner named")

    obj5 = check("OBJ-5")
    if inp.level == "company":
        obj5_verdict = verdict_of(
            obj5, "Company level above the company cap" if inp.objectives_in_unit > th.company_objective_cap else "Within the cap"
        )
    else:
        obj5_verdict = verdict_of(
            obj5, "Above the per-unit cap" if inp.objectives_in_unit > th.objectives_per_unit_cap else "Within the cap"
        )
    return [obj1, obj2_verdict, obj3_verdict, obj4_verdict, obj5_verdict]


# --- KR ---


def _roll_up(rule_id: str, per_key_result: list[tuple[int, str]]) -> KeyResultVerdict:
    """逐条评估汇总：最差状态胜出并带自己的 prompt，触发下标单独列出。"""
    found = check(rule_id)
    rows = [(idx, row_of(found, cond)) for idx, cond in per_key_result]
    if not rows:
        return KeyResultVerdict(
            id=rule_id, status="todo", prompt=found.conditions[0].prompt, condition="Nothing to judge yet",
            feeds_strength_score=found.feeds_strength_score, key_results=(),
        )
    worst_idx, worst = min(rows, key=lambda r: -_WORST[r[1].status])
    offenders = tuple(idx for idx, row in rows if row.status != "pass") if worst.status != "pass" else ()
    return KeyResultVerdict(
        id=rule_id, status=worst.status, prompt=worst.prompt, condition=worst.condition,
        feeds_strength_score=found.feeds_strength_score, key_results=offenders,
    )


def draft_verdict(average: float, thresholds: QualityThresholds) -> DraftVerdict:
    """§3.2：高于 0.9 几乎确定；高于 0.7 太舒服；>= 0.3 甜点区；否则登月。"""
    if average > thresholds.draft_near_certain:
        return "near_certain"
    if average > thresholds.draft_comfortable:
        return "comfortable"
    if average >= thresholds.draft_moonshot:
        return "sweet_spot"
    return "moonshot"


_DRAFT_VERDICT_CONDITIONS: dict[DraftVerdict, str] = {
    "near_certain": "Near certain",
    "comfortable": "Comfortable",
    "sweet_spot": "The sweet spot",
    "moonshot": "Moonshot",
}


def evaluate_key_results(
    key_results: list[KeyResultInput], thresholds: QualityThresholds | None = None
) -> list[KeyResultVerdict]:
    """§4.2 的七条关键结果规则；KR-1/4/6 评估集合，其余逐条评估后汇总。"""
    th = thresholds or QualityThresholds()
    s = key_results
    indexes = list(range(len(s)))
    lists = word_lists_from(th.word_lists)

    kr1 = check("KR-1")
    kr1_row = (
        "None at all" if not s
        else "Above the upper bound" if len(s) > th.key_results_per_objective_high
        else "Exactly one" if len(s) < th.key_results_per_objective_low
        else "Within the bounds"
    )
    kr1_verdict = KeyResultVerdict(**verdict_of(kr1, kr1_row).model_dump(), key_results=())

    def _kr2_cond(e: KeyResultInput) -> str:
        # 指标型从文字里读数字："from X to Y" 就是两个数字。
        if e.key_result_kind == "maintain":
            return "Maintain with a band"
        if e.key_result_kind == "milestone":
            return "Milestone with a due date"
        if e.key_result_kind != "metric":
            return "Baseline"
        count = _numbers_in(e.text)
        if count >= 2:
            return 'Metric with a baseline and a target, or "from X to Y"'
        if count == 1:
            return "Metric with a target but no baseline"
        return "Metric with no numbers"

    kr2 = _roll_up("KR-2", [(idx, _kr2_cond(e)) for idx, e in enumerate(s)])

    def _kr3_cond(e: KeyResultInput) -> str:
        needs_target = e.key_result_kind in ("metric", "maintain")
        if (needs_target and e.target is None) or e.due_on is None or e.owner_id is None:
            return "Target, date or owner missing"
        if e.key_result_kind == "metric" and e.baseline is None:
            return "Baseline missing"
        return "All four present" if e.key_result_kind == "metric" else "Complete for its kind"

    kr3 = _roll_up("KR-3", [(idx, _kr3_cond(e)) for idx, e in enumerate(s)])

    leading = [e for e in s if e.indicator_type == "leading"]
    lagging = [e for e in s if e.indicator_type == "lagging"]
    kr4_row = (
        "None tagged" if not leading and not lagging
        else "At least one of each" if leading and lagging
        else "All lagging" if lagging
        else "All leading"
    )
    kr4 = KeyResultVerdict(**verdict_of(check("KR-4"), kr4_row).model_dump(), key_results=())

    def _kr5_cond(e: KeyResultInput) -> str:
        if e.indicator_type == "leading":  # 标记为领先的活动量是合理的领先信号
            return "Otherwise"
        text = e.text
        activity = _contains(text, lists["activityNouns"])
        impact = _contains(text, lists["impactWords"])
        why = _contains(text, lists["whyMarkers"])
        output = _contains(text, lists["outputVerbs"])
        count = _numbers_in(text)
        if activity and not impact and not why:
            return "Activity noun, no impact word, no purpose"
        if output and count < 2:
            return "Output verb with fewer than two numbers"
        if activity and why:
            return "Activity plus a why, but the target sits on the activity"
        return "Otherwise"

    checked = [i for i in indexes if not skips_english_word_checks(s[i].text)]
    skip_some = len(checked) != len(indexes)
    checked_impact = _roll_up("KR-5", [(i, _kr5_cond(s[i])) for i in checked])
    if skip_some and not checked:
        kr5 = KeyResultVerdict(**_skipped_word_verdict(check("KR-5")).model_dump(), key_results=())
    elif skip_some:
        kr5 = checked_impact.model_copy(update={"word_checks_skipped": True})
    else:
        kr5 = checked_impact

    aspirational = [e for e in s if e.kind == "aspirational"]
    answered = [e for e in aspirational if e.confidence is not None]
    if not aspirational:
        kr6_row = "Nothing aspirational to judge"
    elif not answered:
        kr6_row = "Nobody has set a confidence yet"
    else:
        kr6_row = _DRAFT_VERDICT_CONDITIONS[
            draft_verdict(sum(e.confidence or 0.0 for e in answered) / len(answered), th)
        ]
    kr6 = KeyResultVerdict(**verdict_of(check("KR-6"), kr6_row).model_dump(), key_results=())

    def _kr7_cond(e: KeyResultInput) -> str:
        if e.key_result_kind != "metric":
            return "Not asked of this kind"
        same = e.baseline is not None and e.target is not None and e.baseline == e.target
        derivable = e.baseline is not None and e.target is not None and not same
        if same:
            return "Baseline equals target" if e.direction else "No direction, and the baseline equals the target"
        return "Direction set" if (e.direction or derivable) else "No direction"

    kr7 = _roll_up("KR-7", [(idx, _kr7_cond(e)) for idx, e in enumerate(s)])
    return [kr1_verdict, kr2, kr3, kr4, kr5, kr6, kr7]


# --- 强度分 ---


def strength_score(
    verdicts: Sequence[QualityVerdict], thresholds: QualityThresholds | None = None
) -> float | None:
    """(通过数 + 0.5 × 警告数) / 已评估规则数，百分比；todo 计入分母。"""
    th = thresholds or QualityThresholds()
    counted = [v for v in verdicts if v.feeds_strength_score]
    if not counted:
        return None
    passes = sum(1 for v in counted if v.status in ("pass", "info"))
    warns = sum(1 for v in counted if v.status == "warn")
    return round(((passes + th.strength_score_warn_weight * warns) / len(counted)) * 100)


# --- 执行级别（enforcement.ts）---


CHECK_DEFAULT_LEVELS: dict[str, EnforcementLevel] = {
    "OBJ-1": "warn", "OBJ-2": "warn", "OBJ-3": "block", "OBJ-4": "block", "OBJ-5": "warn",
    "KR-1": "structural", "KR-2": "warn", "KR-3": "structural", "KR-4": "info", "KR-5": "warn",
    "KR-6": "info", "KR-7": "structural",
    "AL-1": "warn", "AL-2": "block", "AL-3": "off", "AL-4": "warn", "AL-5": "warn", "AL-6": "off",
}


def enforcement_level(
    check_id: str,
    chosen: dict[str, CheckEnforcement] | None = None,
    *,
    strict: bool = False,
) -> EnforcementLevel:
    """某个检查在当前实践下的级别；strict 把所有未关闭的检查提升为 block。"""
    if check_id not in CHECK_DEFAULT_LEVELS:
        return "structural"
    chosen_level = (chosen or {}).get(check_id, "asMethod")
    if chosen_level == "off":
        return "off"
    if strict:
        return "block"
    if chosen_level != "asMethod":
        return chosen_level
    return CHECK_DEFAULT_LEVELS[check_id]


_ENFORCEMENT_STATUS: dict[str, QualityStatus] = {"block": "fail", "warn": "warn", "info": "info"}


def apply_enforcement(
    verdicts: Sequence[QualityVerdict],
    chosen: dict[str, CheckEnforcement] | None = None,
    *,
    strict: bool = False,
) -> list[QualityVerdict]:
    """按级别改写 fail/warn，并丢弃关闭的检查。"""
    enforced: list[QualityVerdict] = []
    for verdict in verdicts:
        level = enforcement_level(verdict.id, chosen, strict=strict)
        if level == "off":
            continue
        if verdict.status not in ("fail", "warn"):
            enforced.append(verdict)
            continue
        status = _ENFORCEMENT_STATUS.get(level, verdict.status)
        enforced.append(verdict if status == verdict.status else verdict.model_copy(update={"status": status}))
    return enforced


# --- 对齐 ---


_ALIGNMENT_FINDING_CONDITIONS: dict[str, str] = {
    "AL-1": AL1_UNALIGNED,
    "AL-3": "Skips a level",
    "AL-4": "No company-level objective",
    "AL-6": "A department subtree with no horizontal dependency",
}


def evaluate_alignment(inp: AlignmentCheckInput) -> list[QualityVerdict]:
    """§4.3：从对齐引擎的发现读取结论；没有发现即为通过。"""
    raised = {f.rule_key: f.condition for f in inp.findings}
    verdicts: list[QualityVerdict] = []
    for entry in ALIGNMENT_CHECKS:
        if entry.id == "AL-2":
            verdicts.append(verdict_of(entry, "Enforced in the schema"))
            continue
        if entry.id == "AL-5":
            if inp.every_dependency_resolved is None:
                verdicts.append(QualityVerdict(
                    id=entry.id, status="todo", condition="Nobody has answered yet",
                    prompt="尚无人回答跨团队依赖是否已确认、已升级或已登记风险。",
                    feeds_strength_score=entry.feeds_strength_score,
                ))
            else:
                verdicts.append(verdict_of(
                    entry,
                    "Every dependency confirmed, escalated or risk-owned"
                    if inp.every_dependency_resolved
                    else "A cross-team dependency is neither confirmed, escalated nor risk-owned",
                ))
            continue
        failing = _ALIGNMENT_FINDING_CONDITIONS.get(entry.id)
        if failing and entry.id in raised:
            verdicts.append(verdict_of(entry, raised[entry.id] or failing))
            continue
        passing = entry.conditions[-1]
        verdicts.append(QualityVerdict(
            id=entry.id, status=passing.status, prompt=passing.prompt, condition=passing.condition,
            feeds_strength_score=entry.feeds_strength_score,
        ))
    return verdicts


# --- 整体评估（core/quality/service.ts）---


class GoalQuality(BaseModel):
    """一个目标及其关键结果的质量结论。"""

    model_config = ConfigDict(extra="forbid")
    objective: list[QualityVerdict]
    key_results: list[KeyResultVerdict]
    alignment: list[QualityVerdict]
    score: float | None
    """强度分 0-100；没有可评估项时为 None。"""
    flags: list[str]
    """所有未通过的检查 id，目标检查在前。"""
    key_result_flags: dict[int, list[str]]
    """按 KR 下标分组的未通过检查 id。"""
    blocking_flags: list[str]
    """按执行级别为 fail 的检查 id（需先修复才能提交）。"""

    @property
    def passed(self) -> bool:
        return not self.blocking_flags


def flags_of(verdicts: Sequence[QualityVerdict]) -> list[str]:
    """非 pass / info 的判定都是 flag（todo 也算）。"""
    return [v.id for v in verdicts if v.status not in ("pass", "info")]


def evaluate_goal(
    objective: ObjectiveInput,
    key_results: list[KeyResultInput],
    *,
    thresholds: QualityThresholds | None = None,
    alignment: AlignmentCheckInput | None = None,
    enforcement: dict[str, CheckEnforcement] | None = None,
) -> GoalQuality:
    """草稿与已存目标共用的唯一评估入口：严格模式 -> 执行级别 -> 分数与 flags。"""
    th = thresholds or QualityThresholds()
    strict = th.coach_strictness == "strict"
    objective_verdicts = apply_enforcement(evaluate_objective(objective, th), enforcement, strict=strict)
    kr_verdicts = [
        KeyResultVerdict(**v.model_dump()) for v in apply_enforcement(evaluate_key_results(key_results, th), enforcement, strict=strict)
    ]
    alignment_verdicts = apply_enforcement(evaluate_alignment(alignment or AlignmentCheckInput()), enforcement, strict=strict)

    per_key_result: dict[int, list[str]] = {}
    for verdict in kr_verdicts:
        for index in verdict.key_results:
            per_key_result.setdefault(index, []).append(verdict.id)

    all_verdicts: list[QualityVerdict] = [*objective_verdicts, *kr_verdicts, *alignment_verdicts]
    return GoalQuality(
        objective=objective_verdicts,
        key_results=kr_verdicts,
        alignment=alignment_verdicts,
        score=strength_score(all_verdicts, th),
        flags=[*flags_of(objective_verdicts), *flags_of(kr_verdicts), *flags_of(alignment_verdicts)],
        key_result_flags=per_key_result,
        blocking_flags=[v.id for v in all_verdicts if v.status == "fail"],
    )
