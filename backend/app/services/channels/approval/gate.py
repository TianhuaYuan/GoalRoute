# Copied from TencentCloud/Octop (MIT)，octop/infra/gateway/hitl/store.py（``HitlPendingRecord`` / ``_same_pause_slot``：
#   同一 session_key + thread 的待审批槽位，``resume_agent_id`` 区分共享房间的成员 / ``_actions_equivalent``：动作 JSON 排序后比较 /
#   ``resolve_for_session`` 的 pending 查找）与 hitl/coordinator.py 的 once / tool / all / reject 四种决定的会话级授权语义；
# 然后按 GoalRoute 适配：去掉数据库行与线程锁，改为内存字典；L1 直接写入只产出“已应用 + 撤销描述”，真正落库仍由 GoalRoute
#   Confirm Apply 完成（本模块不触碰业务表）。
"""审批闸门：L1 直接写入（附撤销）/ L2 卡片确认 / L3 Proposal 审阅 的统一入口与待审批槽位。"""

from __future__ import annotations

import json
import time
import uuid
from collections.abc import Callable
from typing import Any, Literal

from pydantic import BaseModel, Field

from app.services.channels.approval.cards import (
    ApprovalPrompt,
    approval_choices,
    build_approval_prompt,
)
from app.services.channels.approval.phrases import ApprovalUtterance, match_approval_utterance
from app.services.channels.approval.tiers import (
    ApprovalPolicy,
    ToolPermissionCheck,
    classify_action,
)

PendingStatus = Literal["pending", "approved", "rejected", "timeout", "superseded"]


class HitlPendingRecord(BaseModel):
    """Copied from Octop ``HitlPendingRecord``（去掉 resume_agent_id 之外的持久化字段）。"""

    pending_id: str
    session_key: str
    thread_id: str
    resume_agent_id: str | None = None
    status: PendingStatus = "pending"
    action_requests: list[dict[str, Any]] = Field(default_factory=list)
    created_at_ms: int = Field(default_factory=lambda: int(time.time() * 1000))
    resolved_at_ms: int | None = None
    decision: str | None = None
    operator_open_id: str | None = None
    originator_open_id: str = ""
    check: ToolPermissionCheck | None = None


def actions_equivalent(left: list[dict[str, Any]], right: list[dict[str, Any]]) -> bool:
    """Copied from Octop ``_actions_equivalent``。"""
    return json.dumps(left, sort_keys=True, default=str) == json.dumps(right, sort_keys=True, default=str)


def same_pause_slot(
    existing: HitlPendingRecord, *, session_key: str, thread_id: str, resume_agent_id: str | None
) -> bool:
    """Copied from Octop ``_same_pause_slot``：同一 session_key + thread 的 pending 记录才占同一槽位。"""
    if existing.session_key != session_key or existing.status != "pending":
        return False
    if (existing.thread_id or "") != (thread_id or ""):
        return False
    if resume_agent_id:
        return existing.resume_agent_id == resume_agent_id
    return not existing.resume_agent_id


class GateOutcome(BaseModel):
    """闸门结论：``auto_written`` / ``card`` / ``proposal`` / ``rejected`` / ``blocked``。"""

    kind: Literal["auto_written", "card", "proposal", "rejected", "blocked"]
    check: ToolPermissionCheck
    pending_id: str | None = None
    prompt: ApprovalPrompt | None = None
    message: str = ""


class ApprovalGate:
    """内存审批闸门。"""

    def __init__(
        self,
        *,
        policy: ApprovalPolicy | None = None,
        timeout_seconds: int = 300,
        now_ms: Callable[[], int] = lambda: int(time.time() * 1000),
    ) -> None:
        self.policy = policy or ApprovalPolicy()
        self.timeout_seconds = timeout_seconds
        self._now_ms = now_ms
        self._pending: dict[str, HitlPendingRecord] = {}
        # 会话级授权：session_key → {"tools": set[action type], "all": bool}
        self._session_grants: dict[str, dict[str, Any]] = {}

    # -- 提交 --

    def register(
        self,
        *,
        session_key: str,
        thread_id: str = "",
        action: dict[str, Any],
        originator_open_id: str,
        resume_agent_id: str | None = None,
    ) -> tuple[HitlPendingRecord, bool]:
        """登记一个待审批动作；同一槽位已有等价 pending 时复用（Copied from Octop ``register`` 的槽位语义）。"""
        for existing in self._pending.values():
            if same_pause_slot(
                existing, session_key=session_key, thread_id=thread_id, resume_agent_id=resume_agent_id
            ) and actions_equivalent(existing.action_requests, [action]):
                return existing, False
        record = HitlPendingRecord(
            pending_id=f"pend-{uuid.uuid4().hex[:12]}",
            session_key=session_key,
            thread_id=thread_id,
            resume_agent_id=resume_agent_id,
            action_requests=[action],
            originator_open_id=originator_open_id,
            check=classify_action(action),
        )
        self._pending[record.pending_id] = record
        return record, True

    def submit(
        self,
        *,
        session_key: str,
        thread_id: str = "",
        action: dict[str, Any],
        originator_open_id: str,
    ) -> GateOutcome:
        """按分级表给出结论。

        - L1：``auto_written``，并附 ``undo`` 描述供撤销；
        - L2：若会话已放通该动作类型或全部动作，则视为已批准（Octop 的 allow_tools / allow_all），否则返回卡片提示；
        - L3：返回 ``proposal``，交由 GoalRoute Proposal 审阅流。
        """
        check = self.policy.apply(classify_action(action))
        if check.level == "L1":
            return GateOutcome(kind="auto_written", check=check, message=f"已直接执行：{check.reason}")
        grants = self._session_grants.get(session_key) or {}
        if check.level == "L2":
            if grants.get("all") or check.tool_name in set(grants.get("tools") or ()):
                return GateOutcome(kind="auto_written", check=check, message="本对话已放通该操作。")
            record, created = self.register(
                session_key=session_key, thread_id=thread_id, action=action, originator_open_id=originator_open_id
            )
            prompt = build_approval_prompt(
                pending_id=record.pending_id,
                title=f"确认：{check.tool_name}",
                body=_describe_action(action, check),
            )
            return GateOutcome(
                kind="card" if created else "blocked",
                check=check,
                pending_id=record.pending_id,
                prompt=prompt,
                message="请先处理本对话中待确认的操作。" if not created else "已发送确认卡片。",
            )
        return GateOutcome(kind="proposal", check=check, message="该操作需要先审阅 Proposal。")

    # -- 决定 --

    def resolve_for_session(self, session_key: str, *, thread_id: str = "") -> HitlPendingRecord | None:
        """Copied from Octop ``resolve_for_session``：取该会话槽位的 pending 记录。"""
        for record in self._pending.values():
            # 未指定 thread 时（IM 纯文本回复）退回到该会话任意槽位的 pending。
            slot = same_pause_slot(record, session_key=session_key, thread_id=thread_id, resume_agent_id=None) or (
                not thread_id and record.session_key == session_key
            )
            if record.status == "pending" and slot:
                if self.timeout_seconds and self._now_ms() - record.created_at_ms > self.timeout_seconds * 1000:
                    record.status = "timeout"
                    record.decision = "timeout"
                    record.resolved_at_ms = self._now_ms()
                    continue
                return record
        return None

    def decide(self, record: HitlPendingRecord, utterance: ApprovalUtterance, *, operator_open_id: str) -> GateOutcome:
        """Copied from Octop 四种决定语义：once / tool / all / reject / reset；非发起人一律 ``rejected``。"""
        check = record.check or classify_action(record.action_requests[0] if record.action_requests else {})
        if record.originator_open_id and operator_open_id != record.originator_open_id:
            return GateOutcome(kind="rejected", check=check, pending_id=record.pending_id,
                               message="仅发起人可以审批此操作。")
        grants = self._session_grants.setdefault(record.session_key, {"tools": set(), "all": False})
        record.resolved_at_ms = self._now_ms()
        record.operator_open_id = operator_open_id
        if utterance.kind == "reject":
            record.status, record.decision = "rejected", "reject"
            return GateOutcome(kind="rejected", check=check, pending_id=record.pending_id, message="已拒绝。")
        if utterance.kind == "reset":
            grants["tools"].clear()
            grants["all"] = False
            record.status, record.decision = "superseded", "reset"
            return GateOutcome(kind="blocked", check=check, pending_id=record.pending_id,
                               message="已恢复每次审批。")
        record.status, record.decision = "approved", utterance.kind
        if utterance.kind == "tool":
            grants["tools"].add(check.tool_name)
        elif utterance.kind == "all":
            grants["all"] = True
        return GateOutcome(kind="auto_written", check=check, pending_id=record.pending_id,
                           message="已批准，可执行。")

    def decide_from_text(self, session_key: str, text: str, *, operator_open_id: str, thread_id: str = "") -> GateOutcome | None:
        """IM 文本回复 → 短语匹配 → 决定；不是审批短语或没有 pending 时返回 ``None``。"""
        utterance = match_approval_utterance(text)
        if utterance is None:
            return None
        record = self.resolve_for_session(session_key, thread_id=thread_id)
        if record is None:
            return None
        return self.decide(record, utterance, operator_open_id=operator_open_id)

    def pending_count(self, session_key: str | None = None) -> int:
        return sum(
            1 for r in self._pending.values()
            if r.status == "pending" and (session_key is None or r.session_key == session_key)
        )


def _describe_action(action: dict[str, Any], check: ToolPermissionCheck) -> str:
    """Copied from zeyi ``_format_args``：最多展示 5 个参数，超长截断。"""
    if not action:
        return "_(无参数)_"
    snippets: list[str] = []
    for k, v in list(action.items())[:5]:
        value_str = str(v)
        if len(value_str) > 200:
            value_str = value_str[:200] + "…"
        snippets.append(f"- **{k}**：`{value_str}`")
    return "\n".join(snippets) + f"\n\n分级：{check.level} · {check.reason}"


__all__ = [
    "ApprovalGate",
    "GateOutcome",
    "HitlPendingRecord",
    "actions_equivalent",
    "approval_choices",
    "same_pause_slot",
]
