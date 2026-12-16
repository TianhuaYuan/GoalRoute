# Copied from Timeflys2018/zeyi (MIT)，src/zeyi/channels/feishu/approval_card.py（``build_approval_card`` /
#   ``build_countdown_card`` / ``build_resolved_card`` / ``_approval_buttons`` / ``_pending_body`` / ``_card_skeleton``：
#   Card JSON 2.0，按钮须有 ``name``，自定义数据放在 ``behaviors[].value``）与 card_callback.py（``_route``：
#   ``card.action.trigger`` 回调中 ``operator.open_id == originator_open_id`` 的发起人校验与 toast 响应），
# 以及 TencentCloud/Octop (MIT)，octop/infra/gateway/hitl/format.py（``_OPTION_KEYS`` / ``_SELECTION_RE`` / ``_resolve_selection`` /
#   ``parse_ask_reply``：a / 1 / a,c 选择简写展开为选项文案）与 hitl/approval_prompt.py（``_ApprovalChoice`` 四个选项：
#   approve / allow_tools / allow_all / reject 及各自回执）。
# 然后按 GoalRoute 适配：去掉 lark_oapi 响应类型，回调以字典形态输入；文案改为中文。
"""审批卡片：飞书 Card JSON 2.0 构造、回调解析与选择简写解析。"""

from __future__ import annotations

import json
import re
import string
from typing import Any, Literal

from pydantic import BaseModel


def _dict(value: Any) -> dict[str, Any]:
    """取字典字段；非字典返回空字典。"""
    return value if isinstance(value, dict) else {}


APPROVAL_ACTION_TYPE = "goalroute_tool_approval"
OPTION_KEYS = string.ascii_lowercase
# `1`、`a`、`1,3`、`a c`、`b、d` —— 纯选择回复。
_SELECTION_RE = re.compile(r"^[0-9a-z]+(?:[,，、/\s]+[0-9a-z]+)*$")

Decision = Literal["approve", "allow_tools", "allow_all", "reject", "timeout"]


class ApprovalChoice(BaseModel):
    """Copied from Octop ``_ApprovalChoice``。"""

    choice_id: str
    label: str
    style: Literal["primary", "danger", "default"] = "default"
    settled: str = ""


class ApprovalPrompt(BaseModel):
    """Copied from Octop ``_ApprovalPrompt``。"""

    pending_id: str
    kind: Literal["approval", "question"] = "approval"
    title: str
    body: str
    choices: tuple[ApprovalChoice, ...] = ()
    ack: str = ""
    reject_ack: str = ""
    number_hint: str = ""


def approval_choices() -> tuple[ApprovalChoice, ...]:
    """Copied from Octop ``build_approval_prompt`` 的四个选项（中文文案）。"""
    return (
        ApprovalChoice(choice_id="approve", label="批准一次", style="primary", settled="已批准本次操作"),
        ApprovalChoice(choice_id="allow_tools", label="本对话放通此操作", settled="本对话内此类操作不再询问"),
        ApprovalChoice(choice_id="allow_all", label="本对话都允许", settled="本对话内所有操作不再询问"),
        ApprovalChoice(choice_id="reject", label="拒绝", style="danger", settled="已拒绝"),
    )


def build_approval_prompt(
    *, pending_id: str, title: str, body: str, kind: Literal["approval", "question"] = "approval",
    choices: tuple[ApprovalChoice, ...] | None = None,
) -> ApprovalPrompt:
    """Copied from Octop ``build_approval_prompt``：审批 / 提问两种提示。"""
    if kind == "question":
        return ApprovalPrompt(
            pending_id=pending_id, kind="question", title=title[:80], body=body,
            choices=choices or (), ack="已记录你的回答", reject_ack="已记录你的回答",
        )
    return ApprovalPrompt(
        pending_id=pending_id, title=title, body=body, choices=choices or approval_choices(),
        ack="已批准", reject_ack="已拒绝",
    )


def _pending_body(title: str, body: str, remaining_seconds: int | None) -> str:
    lines = [f"**{title}**", body]
    if remaining_seconds is not None:
        lines.append(f"\n⏱ **{remaining_seconds}s** 后失效")
    return "\n".join(lines)


def _approval_buttons(*, pending_id: str, originator: str, action: dict[str, Any]) -> list[dict[str, Any]]:
    """Copied from zeyi ``_approval_buttons``；选项改为 Octop 的四个，``value`` 内嵌路由元组。"""
    base_value: dict[str, Any] = {
        "type": APPROVAL_ACTION_TYPE,
        "conv_id": pending_id,
        "originator_open_id": originator,
        "action": action,
    }
    out: list[dict[str, Any]] = []
    for choice in approval_choices():
        button_type = "danger_filled" if choice.style == "danger" else "primary_filled" if choice.style == "primary" else "default"
        out.append(
            {
                "tag": "button",
                "name": f"{choice.choice_id}_{pending_id}",
                "text": {"tag": "plain_text", "content": choice.label},
                "type": button_type,
                "size": "medium",
                "width": "default",
                "behaviors": [{"type": "callback", "value": {**base_value, "decision": choice.choice_id}}],
            }
        )
    return out


def _card_skeleton(
    *, header_template: str, header_title: str, body_text: str, buttons: list[dict[str, Any]] | None
) -> dict[str, Any]:
    """Copied from zeyi ``_card_skeleton``。"""
    elements: list[dict[str, Any]] = [{"tag": "markdown", "content": body_text}]
    if buttons:
        elements.append({"tag": "hr"})
        elements.append(
            {
                "tag": "column_set",
                "horizontal_spacing": "8px",
                "columns": [
                    {"tag": "column", "width": "weighted", "weight": 1, "elements": [button]}
                    for button in buttons
                ],
            }
        )
    return {
        "schema": "2.0",
        "config": {"update_multi": True},
        "header": {
            "template": header_template,
            "title": {"tag": "plain_text", "content": header_title},
        },
        "body": {
            "direction": "vertical",
            "padding": "12px 12px 12px 12px",
            "elements": elements,
        },
    }


def build_approval_card(
    *, pending_id: str, originator_open_id: str, title: str, description: str,
    countdown_seconds: int | None = None, action: dict[str, Any] | None = None,
) -> str:
    """Build a Card JSON 2.0 approval card（Copied from zeyi ``build_approval_card``）。

    路由元组嵌入每个按钮的 ``behaviors[].value``，飞书在 ``card.action.trigger`` 回调里原样回传；
    回调处理时校验 ``operator.open_id == originator_open_id`` 后才记录决定。
    """
    return json.dumps(
        _card_skeleton(
            header_template="orange",
            header_title="🛡 需要你确认",
            body_text=_pending_body(title, description, countdown_seconds),
            buttons=_approval_buttons(pending_id=pending_id, originator=originator_open_id, action=action or {}),
        ),
        ensure_ascii=False,
    )


def build_countdown_card(**kwargs: Any) -> str:
    """Copied from zeyi ``build_countdown_card``：剩余 ≤10s 时标题转红。"""
    remaining = int(kwargs.get("countdown_seconds") or 0)
    card = json.loads(build_approval_card(**kwargs))
    card["header"]["template"] = "red" if remaining <= 10 else "orange"
    return json.dumps(card, ensure_ascii=False)


def build_resolved_card(*, title: str, decision: str, operator_open_id: str | None = None) -> str:
    """Copied from zeyi ``build_resolved_card``：决定后或超时后的终态卡片（无按钮）。"""
    if decision == "approve":
        template, head, body_text = "green", "✅ 已批准", f"**{title}** 已批准。"
    elif decision == "reject":
        template, head, body_text = "red", "🚫 已拒绝", f"**{title}** 已拒绝。"
    else:
        template, head, body_text = "grey", "⌛ 已超时", f"**{title}** 的确认已超时（自动拒绝）。"
    if operator_open_id:
        body_text += f"\n\n_by_ `{operator_open_id}`"
    return json.dumps(
        _card_skeleton(header_template=template, header_title=head, body_text=body_text, buttons=None),
        ensure_ascii=False,
    )


class CardActionDecision(BaseModel):
    """回调解析结果。"""

    pending_id: str
    decision: str
    operator_open_id: str
    action: dict[str, Any]


def parse_card_action(event: dict[str, Any]) -> CardActionDecision | None:
    """Copied from zeyi card_callback.py ``_route`` 的 value 解析部分；非本应用卡片返回 ``None``。"""
    action = _dict(event.get("action"))
    raw_value = action.get("value")
    if isinstance(raw_value, str):
        try:
            value = json.loads(raw_value)
        except json.JSONDecodeError:
            return None
    elif isinstance(raw_value, dict):
        value = raw_value
    else:
        return None
    if value.get("type") != APPROVAL_ACTION_TYPE:
        return None
    operator = _dict(event.get("operator"))
    return CardActionDecision(
        pending_id=str(value.get("conv_id", "")),
        decision=str(value.get("decision", "reject")),
        operator_open_id=str(operator.get("open_id", "") or ""),
        action=_dict(value.get("action")),
    )


def authorize_card_action(decision: CardActionDecision, *, originator_open_id: str) -> dict[str, Any] | None:
    """Copied from zeyi：非发起人点击只返回 toast，不改卡片；发起人返回终态响应。"""
    if decision.operator_open_id and originator_open_id and decision.operator_open_id != originator_open_id:
        return {"toast": {"type": "warning", "content": "仅发起人可以审批此操作",
                          "i18n": {"zh_cn": "仅发起人可以审批此操作", "en_us": "Only the originator can approve/deny this action."}}}
    approved = decision.decision in ("approve", "allow_tools", "allow_all")
    return {
        "toast": {"type": "success" if approved else "info",
                  "content": ("已批准：" if approved else "已拒绝：") + str(decision.action.get("type", ""))},
        "card": {"type": "raw", "data": json.loads(build_resolved_card(
            title=str(decision.action.get("type", "")), decision="approve" if approved else "reject",
            operator_open_id=decision.operator_open_id or None))},
    }


# --- 选择简写（Copied from Octop format.py） ---


def resolve_selection(token: str, options: list[str]) -> str | None:
    """把一个回复记号（``a`` / ``1``）映射到选项文案（Copied from Octop ``_resolve_selection``）。"""
    if not options:
        return None
    index: int | None = None
    if token.isdigit():
        index = int(token) - 1
    elif len(token) == 1 and token in OPTION_KEYS:
        index = OPTION_KEYS.index(token)
    if index is None or not (0 <= index < len(options)):
        return None
    return options[index] or None


def parse_ask_reply(text: str, options: list[str], *, multi_select: bool = False) -> str:
    """Copied from Octop ``parse_ask_reply``：``a`` / ``2`` / ``a,c`` 展开为选项文案；其他回复原样转发。"""
    stripped = text.strip()
    candidate = stripped.lower()
    if options and _SELECTION_RE.match(candidate):
        tokens = [t for t in re.split(r"[,，、/\s]+", candidate) if t]
        labels = [resolve_selection(t, options) for t in tokens]
        picked = [label for label in labels if label]
        if picked and len(picked) == len(tokens):
            if not multi_select and len(picked) > 1:
                picked = picked[:1]
            return "已选择：" + "; ".join(picked)
    return stripped


__all__ = [
    "APPROVAL_ACTION_TYPE",
    "ApprovalChoice",
    "ApprovalPrompt",
    "CardActionDecision",
    "approval_choices",
    "authorize_card_action",
    "build_approval_card",
    "build_approval_prompt",
    "build_countdown_card",
    "build_resolved_card",
    "parse_ask_reply",
    "parse_card_action",
    "resolve_selection",
]
