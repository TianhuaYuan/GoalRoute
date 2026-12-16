# Copied from TencentCloud/Octop (MIT)，octop/infra/gateway/hitl/phrases.py（``ApprovalPhraseKind`` / ``ApprovalUtterance`` /
#   ``_ONCE`` / ``_TOOL`` / ``_ALL`` / ``_REJECT`` / ``_RESET`` 短语表 / ``match_approval_utterance``：
#   仅当整条消息就是审批短语时才判定，长句一律视为普通聊天），
# 然后按 GoalRoute 适配：改为 Pydantic 模型，短语表原样保留。
"""审批短语匹配：把 IM 整条回复识别为 批准 / 放通工具 / 本对话都允许 / 拒绝 / 恢复每次审批。"""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel

ApprovalPhraseKind = Literal["once", "tool", "all", "reject", "reset"]

_ONCE = ("批准", "同意", "允许", "approve")
_TOOL = ("这个工具以后都允许", "放通这个工具", "allow this tool")
_ALL = ("本对话都允许", "都不用问了", "allow all")
_REJECT = ("拒绝", "不允许", "reject")
_RESET = ("恢复每次审批", "ask again")

_EDGE = "。．.!！?？,，、;；:：\"'“”‘’「」『』()（）[]【】"


class ApprovalUtterance(BaseModel):
    kind: ApprovalPhraseKind


def _normalize(text: str) -> str:
    collapsed = " ".join(text.strip().split())
    return collapsed.strip(_EDGE).strip().casefold()


def _table() -> dict[str, ApprovalPhraseKind]:
    groups: tuple[tuple[ApprovalPhraseKind, tuple[str, ...]], ...] = (
        ("once", _ONCE),
        ("tool", _TOOL),
        ("all", _ALL),
        ("reject", _REJECT),
        ("reset", _RESET),
    )
    out: dict[str, ApprovalPhraseKind] = {}
    for kind, phrases in groups:
        for phrase in phrases:
            out[_normalize(phrase)] = kind
    return out


_PHRASES = _table()


def match_approval_utterance(text: str | None) -> ApprovalUtterance | None:
    """仅当 *text* 只是一条审批短语时返回决定。"""
    if not text or not text.strip():
        return None
    kind = _PHRASES.get(_normalize(text))
    if kind is None:
        return None
    return ApprovalUtterance(kind=kind)


__all__ = ["ApprovalPhraseKind", "ApprovalUtterance", "match_approval_utterance"]
