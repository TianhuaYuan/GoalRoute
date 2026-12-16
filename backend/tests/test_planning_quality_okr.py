"""open-okr（OKR Coach 规则）、SmartStoneAI（里程碑与对齐度）、SoloOKRs（三栏结构）的移植测试。"""

import math
from datetime import date

import pytest

from app.services.planning_quality.openokr_quality import (
    ALIGNMENT_CHECKS,
    CHECK_DEFAULT_LEVELS,
    KEY_RESULT_CHECKS,
    OBJECTIVE_CHECKS,
    AlignmentCheckInput,
    AlignmentFinding,
    KeyResultInput,
    ObjectiveInput,
    apply_enforcement,
    evaluate_alignment,
    evaluate_goal,
    evaluate_key_results,
    evaluate_objective,
    strength_score,
)
from app.services.planning_quality.openokr_word_lists import (
    QUALITY_WORD_LISTS,
    matches_end_state_shape,
    normalise_arabic_indic_digits,
    skips_english_word_checks,
)
from app.services.planning_quality.smartstone_milestones import (
    ListOfMilestones,
    Milestone,
    MilestoneEdit,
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
    add_months,
    can_edit_task,
    select_objective,
)


def _objective(title: str, **overrides: object) -> ObjectiveInput:
    base = {"title": title, "has_cycle": True, "has_timeframe": False, "champion_id": "m1",
            "reviewer_id": "m2", "objectives_in_unit": 1, "level": "individual"}
    base.update(overrides)
    return ObjectiveInput.model_validate(base)


def _kr(text: str, **overrides: object) -> KeyResultInput:
    base = {"text": text, "baseline": 1.0, "target": 2.0, "due_on": "2026-03-31", "owner_id": "m1",
            "direction": "increase"}
    base.update(overrides)
    return KeyResultInput.model_validate(base)


def _status(verdicts: list, check_id: str) -> str:
    return next(v for v in verdicts if v.id == check_id).status


# --- catalogue as data ---


def test_catalogue_sizes_and_prompts():
    assert [c.id for c in OBJECTIVE_CHECKS] == ["OBJ-1", "OBJ-2", "OBJ-3", "OBJ-4", "OBJ-5"]
    assert len(KEY_RESULT_CHECKS) == 7 and len(ALIGNMENT_CHECKS) == 6
    for rule in (*OBJECTIVE_CHECKS, *KEY_RESULT_CHECKS, *ALIGNMENT_CHECKS):
        for row in rule.conditions:
            assert len(row.prompt) > 5 and row.label  # 每个判定都带改法
    assert QUALITY_WORD_LISTS["outputVerbs"][0] == "launch"
    assert "so that" in QUALITY_WORD_LISTS["whyMarkers"]


# --- OBJ ---


def test_output_shaped_objective_warns_obj1_and_obj2_but_passes_rest():
    verdicts = evaluate_objective(_objective("Launch the new mobile app by end of Q3"))
    assert _status(verdicts, "OBJ-1") == "warn"
    assert _status(verdicts, "OBJ-2") == "pass"  # Q3 is not a metric digit
    assert _status(verdicts, "OBJ-3") == "pass"
    assert _status(verdicts, "OBJ-4") == "pass"
    assert _status(verdicts, "OBJ-5") == "pass"


def test_bare_metric_movement_and_digit_rules():
    verdicts = evaluate_objective(_objective("Increase revenue from $2M to $3M"))
    assert _status(verdicts, "OBJ-1") == "warn"
    assert _status(verdicts, "OBJ-2") == "warn"
    year_ok = evaluate_objective(_objective("Be the mid-market's first choice by 2027"))
    assert _status(year_ok, "OBJ-2") == "pass"
    assert _status(year_ok, "OBJ-1") == "pass"  # names a state


def test_timebound_owner_and_count():
    no_window = evaluate_objective(_objective("Be the best", has_cycle=False))
    assert _status(no_window, "OBJ-3") == "fail"
    no_owner = evaluate_objective(_objective("Be the best", champion_id=None))
    assert _status(no_owner, "OBJ-4") == "fail"
    needs_reviewer = evaluate_objective(_objective("Be the best", reviewer_id=None, reviewer_required=True))
    assert _status(needs_reviewer, "OBJ-4") == "fail"
    many = evaluate_objective(_objective("Be the best", objectives_in_unit=4))
    assert _status(many, "OBJ-5") == "warn"
    company = evaluate_objective(_objective("Be the best", objectives_in_unit=4, level="company"))
    assert _status(company, "OBJ-5") == "pass"


def test_chinese_objective_skips_english_word_checks():
    verdicts = evaluate_objective(_objective("成为中市场客户的首选"))
    obj1 = next(v for v in verdicts if v.id == "OBJ-1")
    assert obj1.status == "info" and obj1.word_checks_skipped


# --- KR ---


def test_three_key_results_pass_count_but_warn_when_one_has_no_numbers():
    results = evaluate_key_results([
        _kr("Raise signup conversion from 20% to 35%", indicator_type="leading"),
        _kr("Grow weekly active users from 1,000 to 1,500", indicator_type="lagging"),
        _kr("Improve onboarding completion", indicator_type="leading"),
    ])
    assert _status(results, "KR-1") == "pass"
    kr2 = next(v for v in results if v.id == "KR-2")
    assert kr2.status == "warn" and kr2.key_results == (2,)
    assert _status(results, "KR-3") == "pass"
    assert _status(results, "KR-4") == "pass"
    assert _status(results, "KR-5") == "pass"  # tagged leading → exempt
    assert _status(results, "KR-7") == "pass"


def test_kr_count_bounds():
    assert _status(evaluate_key_results([]), "KR-1") == "fail"
    assert _status(evaluate_key_results([_kr("a")]), "KR-1") == "warn"
    assert _status(evaluate_key_results([_kr("x") for _ in range(6)]), "KR-1") == "warn"
    empty = next(v for v in evaluate_key_results([]) if v.id == "KR-2")
    assert empty.status == "todo"


def test_kr3_baseline_missing_vs_missing_target():
    no_baseline = evaluate_key_results([_kr("from 1 to 2", baseline=None)])[2]
    assert no_baseline.id == "KR-3" and no_baseline.status == "warn"
    no_target = evaluate_key_results([_kr("from 1 to 2", target=None)])[2]
    assert no_target.status == "fail"


def test_kr4_kr5_kr6_kr7_branches():
    leading_only = evaluate_key_results([_kr("run 5 demos", indicator_type="leading")])
    assert _status(leading_only, "KR-4") == "warn"
    assert _status(leading_only, "KR-5") == "pass"
    untagged = evaluate_key_results([_kr("run 5 demos", indicator_type=None)])
    assert _status(untagged, "KR-4") == "pass"
    assert _status(untagged, "KR-5") == "warn"
    confident = evaluate_key_results([_kr("x 1 to 2", confidence=0.95)])
    assert _status(confident, "KR-6") == "warn"
    unknown = evaluate_key_results([_kr("x 1 to 2")])
    assert _status(unknown, "KR-6") == "todo"
    same = evaluate_key_results([_kr("x 1 to 1", target=1.0, direction=None)])
    assert _status(same, "KR-7") == "fail"
    same_dir = evaluate_key_results([_kr("x 1 to 1", target=1.0)])
    assert _status(same_dir, "KR-7") == "warn"
    milestone = evaluate_key_results([_kr("Launch by 2026-03-31", key_result_kind="milestone", target=None,
                                         direction=None)])
    assert _status(milestone, "KR-2") == "pass" and _status(milestone, "KR-7") == "pass"


# --- score, enforcement, alignment, goal ---


def test_strength_score_formula():
    verdicts = evaluate_objective(_objective("Launch the new mobile app by end of Q3"))
    assert strength_score(verdicts) == 90  # 4 pass + 0.5 warn over 5
    assert strength_score([]) is None


def test_apply_enforcement_levels_and_strict_mode():
    verdicts = evaluate_objective(_objective("Be the best", has_cycle=False))
    assert _status(verdicts, "OBJ-3") == "fail"  # default block
    info = apply_enforcement(verdicts, {"OBJ-3": "info"})
    assert _status(info, "OBJ-3") == "info"
    off = apply_enforcement(verdicts, {"OBJ-3": "off"})
    assert all(v.id != "OBJ-3" for v in off)
    # strict 模式把 warn 提升为 fail，但 off 的检查仍然丢弃
    strict = apply_enforcement(evaluate_objective(_objective("Launch the app")), strict=True)
    assert _status(strict, "OBJ-1") == "fail"
    assert CHECK_DEFAULT_LEVELS["AL-3"] == "off"


def test_alignment_reads_findings_and_dependency_register():
    found = evaluate_alignment(AlignmentCheckInput(findings=[AlignmentFinding(rule_key="AL-3")],
                                                   every_dependency_resolved=False))
    by_id = {v.id: v for v in found}
    assert by_id["AL-1"].status == "pass" and by_id["AL-2"].status == "pass"
    assert by_id["AL-3"].status == "warn" and by_id["AL-5"].status == "warn"
    unanswered = {v.id: v for v in evaluate_alignment(AlignmentCheckInput())}
    assert unanswered["AL-5"].status == "todo"


def test_evaluate_goal_flags_and_score():
    quality = evaluate_goal(
        _objective("Launch the new mobile app"),
        [_kr("Improve onboarding completion", baseline=None)],
    )
    assert "OBJ-1" in quality.flags and "KR-2" in quality.flags and "KR-3" in quality.flags
    assert quality.key_result_flags == {0: ["KR-2", "KR-3"]}
    assert quality.score is not None and 0 <= quality.score <= 100
    assert quality.passed
    blocking = evaluate_goal(_objective("Launch the new mobile app", has_cycle=False), [_kr("x")])
    assert "OBJ-3" in blocking.blocking_flags and not blocking.passed


# --- word lists helpers ---


def test_word_list_helpers():
    assert matches_end_state_shape("Make onboarding something customers mention")
    assert matches_end_state_shape("Reach the point where every team ships weekly")
    assert not matches_end_state_shape("Make something")
    assert not matches_end_state_shape("Make mobile the way our customers prefer to reach us")
    assert normalise_arabic_indic_digits("٤٥١٢٣٦٧٨٩٠") == "4512367890"
    assert skips_english_word_checks("成为首选") and not skips_english_word_checks("Be the best")


# --- SmartStoneAI ---


def _milestones() -> ListOfMilestones:
    return ListOfMilestones(milestones=[
        Milestone(index=1, title="Data pipeline", description="Build ingestion with pandas", time=2,
                  roles=["Backend Developer"], deliverables=["ETL script"]),
        Milestone(index=2, title="Model", description="Train model", time=2, roles=["ML Developer"],
                  deliverables=["Notebook"]),
    ])


def test_distribute_weeks_matches_dataframe_algorithm():
    weeks = _milestones().distribute_weeks(5)
    assert weeks == [3, 2]  # 1 each, then remaining 2 go to index 0, 1
    assert _milestones().distribute_weeks(3) == [2, 1]
    with pytest.raises(ValueError):
        _milestones().distribute_weeks(2)


def test_cosine_and_alignment_evaluation():
    assert cosine_similarity([1.0, 0.0], [1.0, 0.0]) == pytest.approx(1.0)
    assert cosine_similarity([1.0, 0.0], [0.0, 1.0]) == pytest.approx(0.0)
    assert math.isclose(cosine_similarity([1.0, 1.0], [1.0, 0.0]), 1 / math.sqrt(2))

    def embed(text: str) -> list[float]:
        return [1.0, float("model" in text.lower())]

    score = evaluate_milestones(_milestones(), detailed_description="project", summarized_description="model",
                                embed=embed, with_summary=True)
    assert score.compared_with == "summarized" and score.milestone_count == 2
    assert -1.0 <= score.similarity <= 1.0


def test_milestone_edit_detects_changes_and_validates():
    initial = _milestones().milestones[0]
    same = diff_milestone_edit(initial, MilestoneEdit(title=initial.title, description=initial.description,
                                                       roles=["Backend Developer"], deliverables=["ETL script"]))
    assert not same.changed and same.error is None
    edited = diff_milestone_edit(initial, MilestoneEdit(title="New title", description=initial.description,
                                                         roles=["ML Developer"], deliverables=["ETL script"]))
    assert edited.changed and edited.updated.title == "New title"
    empty_roles = diff_milestone_edit(initial, MilestoneEdit(title=initial.title, description=initial.description,
                                                              roles=[""], deliverables=["ETL script"]))
    assert empty_roles.error is not None


# --- SoloOKRs ---


def test_progress_rollup_and_overdue_rules():
    task = OKRTask(id="t1", title="写周报", due_date=date(2020, 1, 1))
    kr = KeyResult(id="k1", title="KR", tasks=[task, OKRTask(id="t2", title="done", is_completed=True)])
    assert kr.progress == pytest.approx(0.5)
    objective = Objective(id="o1", title="O", key_results=[kr], end_date=date(2020, 1, 1))
    assert objective.progress == pytest.approx(0.5)
    assert objective.is_overdue and task.is_overdue
    assert objective.is_editable  # draft
    achieved = objective.model_copy(update={"status": "achieved"})
    assert not achieved.is_overdue and not achieved.is_editable
    assert can_edit_task(task, "review") and not can_edit_task(task, "archived") and can_edit_task(task, None)


def test_add_months_clamps_to_month_end():
    assert add_months(date(2026, 12, 31), 3) == date(2027, 3, 31)
    assert add_months(date(2026, 1, 31), 1) == date(2026, 2, 28)
    assert add_months(date(2026, 11, 15), 3) == date(2027, 2, 15)


def test_three_column_state_and_tree_rendering():
    tree = OkrTree(objectives=[
        Objective(id="o2", title="Second", order=2, key_results=[KeyResult(id="k2", title="KR2")]),
        Objective(id="o1", title="First", order=1,
                  key_results=[KeyResult(id="k1", title="KR1", tasks=[OKRTask(id="t1", title="b", priority="low", order=1),
                                                                      OKRTask(id="t2", title="a", priority="urgent", order=1)])]),
    ])
    assert [o.id for o in tree.objectives] == ["o1", "o2"]  # sorted by order
    assert tree.column_counts() == {"objectives": 2, "key_results": 2, "tasks": 2}
    state = ThreeColumnState()
    assert tree.to_columns(state)["content"] == "请选择一个目标"
    state = select_objective(state, "o1")
    assert state.selected_key_result_id is None
    columns = tree.to_columns(state)
    assert columns["content"] == [{"id": "k1", "title": "KR1", "progress": 0.0}]
    assert columns["detail"] == "请选择一个关键结果"
    detail = tree.to_columns(state.model_copy(update={"selected_key_result_id": "k1"}))["detail"]
    assert [t.id for t in detail] == ["t2", "t1"]  # same order → urgent first
    assert tree.find_key_result("k2") == (tree.objectives[1], tree.objectives[1].key_results[0])
