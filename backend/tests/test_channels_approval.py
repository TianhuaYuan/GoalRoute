"""分级审批测试：L1/L2/L3 映射、审批短语、飞书卡片回调与闸门流程。"""

from __future__ import annotations

import json

from app.services.channels.approval.cards import (
    approval_choices,
    authorize_card_action,
    build_approval_card,
    build_resolved_card,
    parse_ask_reply,
    parse_card_action,
)
from app.services.channels.approval.gate import ApprovalGate, actions_equivalent, same_pause_slot
from app.services.channels.approval.phrases import match_approval_utterance
from app.services.channels.approval.tiers import (
    ApprovalPolicy,
    check_tool_permission,
    classify_action,
    parse_review_response,
)


def test_l1_l2_l3_mapping_to_prepare_action_types() -> None:
    l1 = [
        {"type": "goal_handoff", "goalId": "g1", "intent": "x"},
        {"type": "reminder_window", "before": 3, "after": 7},
        {"type": "execution_log", "taskId": "t1", "actualMinutes": 30},
        {"type": "task_status", "taskId": "t1", "before": "TODO", "after": "IN_PROGRESS"},
    ]
    l2 = [
        {"type": "task_status", "taskId": "t1", "before": "IN_PROGRESS", "after": "COMPLETED"},
        {"type": "task_edit", "taskId": "t1", "field": "priority", "before": "高", "after": "低"},
        {"type": "goal_edit", "goalId": "g1", "field": "priority", "before": "NORMAL", "after": "HIGH"},
    ]
    l3 = [
        {"type": "goal_creation", "draft": {}, "intent": "x"},
        {"type": "plan_review", "intent": "x"},
        {"type": "task_edit", "taskId": "t1", "field": "dueDate", "before": None, "after": "2026-12-20"},
        {"type": "goal_edit", "goalId": "g1", "field": "title", "before": "a", "after": "b"},
    ]
    for action in l1:
        check = classify_action(action)
        assert check.level == "L1" and check.decision == "auto_write" and check.undo, action
    for action in l2:
        assert classify_action(action).level == "L2" and classify_action(action).decision == "card_confirm", action
    for action in l3:
        assert classify_action(action).level == "L3" and classify_action(action).decision == "proposal_review", action
    assert classify_action({"type": "mystery"}).level == "L3"  # fail-safe
    assert classify_action(l1[2]).undo == {"type": "delete_execution_log", "taskId": "t1"}
    assert check_tool_permission("t", {"readOnly": True}, 1).level == "L1"
    assert check_tool_permission("t", {"idempotent": True}, 1).level == "L2"
    assert check_tool_permission("t", {"destructive": True}, 3).level == "L3"
    assert check_tool_permission("t", {}, 4).level == "L1"
    assert parse_review_response("t", 'x {"tier": "high", "reason": "r"}').level == "L3"
    assert parse_review_response("t", "garbage").level == "L2"  # fail-safe
    no_card = ApprovalPolicy(channel="sms", supports_card=False)
    assert no_card.apply(classify_action(l2[0])).level == "L3"
    strict = ApprovalPolicy(allow_l1_auto_write=False)
    assert strict.apply(classify_action(l1[0])).level == "L2"


def test_approval_phrases_copied_from_octop() -> None:
    assert match_approval_utterance(" 同意。 ") is not None
    assert match_approval_utterance(" 同意。 ").kind == "once"  # type: ignore[union-attr]
    assert match_approval_utterance("这个工具以后都允许").kind == "tool"  # type: ignore[union-attr]
    assert match_approval_utterance("本对话都允许").kind == "all"  # type: ignore[union-attr]
    assert match_approval_utterance("拒绝！").kind == "reject"  # type: ignore[union-attr]
    assert match_approval_utterance("恢复每次审批").kind == "reset"  # type: ignore[union-attr]
    assert match_approval_utterance("我同意你的看法，但先别改") is None  # 长句不算审批短语
    assert match_approval_utterance("   ") is None


def test_feishu_cardkit_approval_card_copied_from_zeyi() -> None:
    action = {"type": "task_edit", "taskId": "t1", "field": "dueDate"}
    card = json.loads(build_approval_card(pending_id="p1", originator_open_id="ou_alice", title="修改期限",
                                          description="- **field**：`dueDate`", countdown_seconds=120, action=action))
    assert card["schema"] == "2.0"
    buttons = card["body"]["elements"][-1]["columns"]
    assert len(buttons) == 4 and all("name" in col["elements"][0] for col in buttons)
    value = buttons[0]["elements"][0]["behaviors"][0]["value"]
    assert value["decision"] == "approve" and value["originator_open_id"] == "ou_alice" and value["action"] == action
    assert [c.choice_id for c in approval_choices()] == ["approve", "allow_tools", "allow_all", "reject"]
    resolved = json.loads(build_resolved_card(title="task_edit", decision="timeout"))
    assert resolved["header"]["template"] == "grey" and "elements" in resolved["body"]

    event = {"operator": {"open_id": "ou_bob"}, "action": {"value": json.dumps(value)}}
    decision = parse_card_action(event)
    assert decision is not None and decision.decision == "approve"
    toast = authorize_card_action(decision, originator_open_id="ou_alice")
    assert toast is not None and toast.get("toast", {}).get("type") == "warning" and "card" not in toast  # 非发起人
    event["operator"]["open_id"] = "ou_alice"
    ok = authorize_card_action(parse_card_action(event), originator_open_id="ou_alice")  # type: ignore[arg-type]
    assert ok is not None and ok["card"]["type"] == "raw"
    assert parse_card_action({"action": {"value": {"type": "other"}}}) is None
    assert parse_ask_reply("b、d", ["甲", "乙", "丙", "丁"], multi_select=True) == "已选择：乙; 丁"
    assert parse_ask_reply("2", ["甲", "乙"]) == "已选择：乙"
    assert parse_ask_reply("我再想想", ["甲"]) == "我再想想"


def test_gate_l1_auto_write_l2_card_l3_proposal_and_decisions() -> None:
    # Default policy is fail-closed: L1 actions are promoted to L2 card confirmation.
    default_gate = ApprovalGate()
    l1_default = default_gate.submit(
        session_key="s-default",
        action={"type": "execution_log", "taskId": "t1"},
        originator_open_id="ou_alice",
    )
    assert l1_default.kind == "card"

    # Explicit opt-in policy allows L1 auto-write with undo payload.
    gate = ApprovalGate(policy=ApprovalPolicy(allow_l1_auto_write=True))
    l1 = gate.submit(session_key="s", action={"type": "execution_log", "taskId": "t1"}, originator_open_id="ou_alice")
    assert l1.kind == "auto_written" and l1.check.undo is not None
    l3 = gate.submit(session_key="s", action={"type": "plan_review", "intent": "x"}, originator_open_id="ou_alice")
    assert l3.kind == "proposal"
    l2 = gate.submit(session_key="s", thread_id="t", action={"type": "task_edit", "taskId": "t1", "field": "priority"},
                     originator_open_id="ou_alice")
    assert l2.kind == "card" and l2.pending_id and l2.prompt is not None and "分级：L2" in l2.prompt.body
    assert gate.decide_from_text("s", "我拒绝这个提议", operator_open_id="ou_alice") is None  # 非短语
    blocked = gate.submit(session_key="s", thread_id="t", action={"type": "task_edit", "taskId": "t1", "field": "priority"},
                          originator_open_id="ou_alice")
    assert blocked.kind == "blocked" and blocked.pending_id == l2.pending_id  # 同槽位等价动作复用
    stranger = gate.decide_from_text("s", "同意", operator_open_id="ou_bob")
    assert stranger is not None and stranger.kind == "rejected" and gate.pending_count("s") == 1  # 非发起人不能结案

    allowed = gate.decide_from_text("s", "这个工具以后都允许", operator_open_id="ou_alice")
    assert allowed is not None and allowed.kind == "auto_written"
    again = gate.submit(session_key="s", action={"type": "task_edit", "taskId": "t2", "field": "priority"},
                        originator_open_id="ou_alice")
    assert again.kind == "auto_written" and "放通" in again.message
    reset = gate.decide_from_text("s", "恢复每次审批", operator_open_id="ou_alice")
    assert reset is None  # 没有 pending 时不处理 reset
    # 放通只覆盖 task_edit；task_status 仍需卡片 → 对该 pending 回复“恢复每次审批”清空会话授权
    assert gate.submit(session_key="s", action={"type": "task_status", "taskId": "t3", "before": "TODO", "after": "COMPLETED"},
                       originator_open_id="ou_alice").kind == "card"
    reset = gate.decide_from_text("s", "恢复每次审批", operator_open_id="ou_alice")
    assert reset is not None and reset.kind == "blocked"
    assert gate.submit(session_key="s", action={"type": "task_edit", "taskId": "t4", "field": "priority"},
                       originator_open_id="ou_alice").kind == "card"

    assert actions_equivalent([{"a": 1}], [{"a": 1}]) and not actions_equivalent([{"a": 1}], [{"a": 2}])
    from app.services.channels.approval.gate import HitlPendingRecord
    rec = HitlPendingRecord(pending_id="p", session_key="s", thread_id="t")
    assert same_pause_slot(rec, session_key="s", thread_id="t", resume_agent_id=None)
    assert not same_pause_slot(rec, session_key="s", thread_id="u", resume_agent_id=None)
