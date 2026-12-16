# Copied from celador/openclaw (MIT)：
#   src/routing/account-id.ts（``normalize_account_id``）、src/routing/session-key.ts（``normalize_agent_id`` /
#   ``build_agent_main_session_key`` / ``build_agent_peer_session_key``）、src/routing/peer-kind-match.ts（``peer_kind_matches``）、
#   src/routing/resolve-route.ts（``ResolvedAgentRoute`` / ``resolve_agent_route`` 的 binding.peer → binding.peer.parent →
#   binding.peer.wildcard → binding.account → binding.channel → default 分层匹配）、
#   src/infra/outbound/session-binding-normalization.ts（``normalize_conversation_ref`` / ``build_channel_account_key`` /
#   ``normalize_conversation_target_ref``）、src/auto-reply/group-activation.ts（``normalize_group_activation`` /
#   ``parse_activation_command``）；
# 以及 TencentCloud/Octop (MIT)，octop/infra/gateway/process/message_keys.py（``resolve_user_id_for_message`` /
#   ``conversation_api_user_id`` / ``session_key_from_message`` 的用户隔离规则）与
#   octop/infra/gateway/ws/ws_channel.py（``get_debounce_key``）。
# 然后按 GoalRoute 适配：TypeScript → Python，去掉 Discord guild/team/roles 与配置缓存；IM 外部身份一律归属 GoalRoute
# 当前用户（单租户），``conversation_api_user_id`` 对 IM 通道返回 None 以保留 Octop 的“不可继承 owner API 权限”语义。
"""会话路由：会话键构造、Binding 分层解析、用户隔离与防抖键。"""

from __future__ import annotations

import re
from typing import Literal

from pydantic import BaseModel, Field

from app.services.channels.types import ConversationRef, InboundMessage

DEFAULT_ACCOUNT_ID = "default"
DEFAULT_AGENT_ID = "main"
DEFAULT_MAIN_KEY = "main"

ChatType = Literal["direct", "group", "channel"]
PeerKind = Literal["direct", "group", "channel"]

_VALID_ID_RE = re.compile(r"^[a-z0-9][a-z0-9_-]{0,63}$", re.IGNORECASE)
_INVALID_CHARS_RE = re.compile(r"[^a-z0-9_-]+")
_LEADING_DASH_RE = re.compile(r"^-+")
_TRAILING_DASH_RE = re.compile(r"-+$")


def _canonicalize_id(value: str) -> str:
    normalized = value.strip().lower()
    if _VALID_ID_RE.match(value):
        return normalized
    return _TRAILING_DASH_RE.sub(
        "", _LEADING_DASH_RE.sub("", _INVALID_CHARS_RE.sub("-", normalized))
    )[:64]


def normalize_account_id(value: str | None) -> str:
    """Copied from openclaw ``normalizeAccountId``：空值 → ``default``，非法字符折叠为 ``-``。"""
    trimmed = (value or "").strip()
    if not trimmed:
        return DEFAULT_ACCOUNT_ID
    return _canonicalize_id(trimmed) or DEFAULT_ACCOUNT_ID


def normalize_agent_id(value: str | None) -> str:
    """Copied from openclaw ``normalizeAgentId``：保持路径安全且对 shell 友好。"""
    trimmed = (value or "").strip()
    if not trimmed:
        return DEFAULT_AGENT_ID
    normalized = trimmed.lower()
    if _VALID_ID_RE.match(trimmed):
        return normalized
    return (
        _TRAILING_DASH_RE.sub("", _LEADING_DASH_RE.sub("", _INVALID_CHARS_RE.sub("-", normalized)))[:64]
        or DEFAULT_AGENT_ID
    )


def normalize_chat_type(raw: str | None) -> ChatType | None:
    """Copied from openclaw channels/chat-type.ts ``normalizeChatType``。"""
    value = (raw or "").strip().lower()
    if not value:
        return None
    if value in ("direct", "dm"):
        return "direct"
    if value == "group":
        return "group"
    if value == "channel":
        return "channel"
    return None


def peer_kind_matches(binding_kind: PeerKind, scope_kind: PeerKind) -> bool:
    """Copied from openclaw ``peerKindMatches``：group 与 channel 互通。"""
    if binding_kind == scope_kind:
        return True
    return (binding_kind == "group" and scope_kind == "channel") or (
        binding_kind == "channel" and scope_kind == "group"
    )


def build_agent_main_session_key(agent_id: str, main_key: str = DEFAULT_MAIN_KEY) -> str:
    """Copied from openclaw ``buildAgentMainSessionKey``。"""
    return f"agent:{normalize_agent_id(agent_id)}:{(main_key or '').strip().lower() or DEFAULT_MAIN_KEY}"


def build_agent_peer_session_key(
    *,
    agent_id: str,
    channel: str,
    account_id: str | None = None,
    peer_kind: PeerKind | None = None,
    peer_id: str | None = None,
    main_key: str = DEFAULT_MAIN_KEY,
    dm_scope: Literal["main", "per-peer", "per-channel-peer", "per-account-channel-peer"] = "main",
) -> str:
    """Copied from openclaw ``buildAgentPeerSessionKey``（去掉 identityLinks）。"""
    kind: PeerKind = peer_kind or "direct"
    if kind == "direct":
        peer_id_norm = (peer_id or "").strip().lower()
        if dm_scope == "per-account-channel-peer" and peer_id_norm:
            ch = (channel or "").strip().lower() or "unknown"
            acc = normalize_account_id(account_id)
            return f"agent:{normalize_agent_id(agent_id)}:{ch}:{acc}:direct:{peer_id_norm}"
        if dm_scope == "per-channel-peer" and peer_id_norm:
            ch = (channel or "").strip().lower() or "unknown"
            return f"agent:{normalize_agent_id(agent_id)}:{ch}:direct:{peer_id_norm}"
        if dm_scope == "per-peer" and peer_id_norm:
            return f"agent:{normalize_agent_id(agent_id)}:direct:{peer_id_norm}"
        return build_agent_main_session_key(agent_id, main_key)
    ch = (channel or "").strip().lower() or "unknown"
    pid = (peer_id or "").strip().lower() or "unknown"
    return f"agent:{normalize_agent_id(agent_id)}:{ch}:{kind}:{pid}"


# --- ConversationRef 归一化（Copied from openclaw session-binding-normalization.ts） ---


def normalize_conversation_target_ref(ref: dict[str, str]) -> dict[str, str]:
    conversation_id = (ref.get("conversation_id") or "").strip() or ""
    out = {k: v for k, v in ref.items() if k != "parent_conversation_id"}
    out["conversation_id"] = conversation_id
    parent = (ref.get("parent_conversation_id") or "").strip() or None
    if parent and parent != conversation_id:
        out["parent_conversation_id"] = parent
    return out


def normalize_conversation_ref(ref: dict[str, str]) -> ConversationRef:
    """Copied from openclaw ``normalizeConversationRef``。"""
    target = normalize_conversation_target_ref(ref)
    return ConversationRef(
        conversation_id=target["conversation_id"],
        parent_conversation_id=target.get("parent_conversation_id"),
        channel=(target.get("channel") or "").strip().lower(),
        account_id=normalize_account_id(target.get("account_id")),
    )


def build_channel_account_key(*, channel: str, account_id: str) -> str:
    """Copied from openclaw ``buildChannelAccountKey``。"""
    return f"{(channel or '').strip().lower()}:{normalize_account_id(account_id)}"


# --- Binding 分层路由（Copied from openclaw resolve-route.ts） ---


class RouteBinding(BaseModel):
    """一条路由绑定：``match`` 为约束，``agent_id`` 为目标。"""

    agent_id: str
    channel: str = "*"
    account_id: str = "*"
    peer_kind: PeerKind | None = None
    peer_id: str | None = None  # None 表示该 kind 下任意对象（wildcard-kind）


class RoutePeer(BaseModel):
    kind: PeerKind
    id: str


class ResolveAgentRouteInput(BaseModel):
    channel: str
    account_id: str | None = None
    peer: RoutePeer | None = None
    parent_peer: RoutePeer | None = None  # 线程父会话：peer 未直接命中时继承
    dm_scope: Literal["main", "per-peer", "per-channel-peer", "per-account-channel-peer"] = "main"


class ResolvedAgentRoute(BaseModel):
    agent_id: str
    channel: str
    account_id: str
    session_key: str  # 持久化与并发使用的内部会话键
    main_session_key: str
    matched_by: Literal[
        "binding.peer",
        "binding.peer.parent",
        "binding.peer.wildcard",
        "binding.account",
        "binding.channel",
        "default",
    ]


def _binding_matches_peer(binding: RouteBinding, peer: RoutePeer | None, *, wildcard: bool) -> bool:
    if binding.peer_kind is None:
        return False
    if wildcard:
        return binding.peer_id is None and peer is not None and peer_kind_matches(binding.peer_kind, peer.kind)
    if binding.peer_id is None or peer is None:
        return False
    return peer_kind_matches(binding.peer_kind, peer.kind) and binding.peer_id == peer.id


def resolve_agent_route(
    input: ResolveAgentRouteInput, bindings: list[RouteBinding], default_agent_id: str = DEFAULT_AGENT_ID
) -> ResolvedAgentRoute:
    """Copied from openclaw ``resolveAgentRoute``：按 ``matched_by`` 分层依次匹配，最后回退 default。"""
    channel = (input.channel or "").strip().lower()
    account_id = normalize_account_id(input.account_id)
    peer = input.peer
    parent_peer = input.parent_peer

    def choose(agent_id: str, matched_by: Literal[
        "binding.peer", "binding.peer.parent", "binding.peer.wildcard",
        "binding.account", "binding.channel", "default",
    ]) -> ResolvedAgentRoute:
        resolved_agent_id = normalize_agent_id(agent_id)
        session_key = build_agent_peer_session_key(
            agent_id=resolved_agent_id,
            channel=channel,
            account_id=account_id,
            peer_kind=peer.kind if peer else None,
            peer_id=peer.id if peer else None,
            dm_scope=input.dm_scope,
        ).lower()
        main_session_key = build_agent_main_session_key(resolved_agent_id)
        return ResolvedAgentRoute(
            agent_id=resolved_agent_id,
            channel=channel,
            account_id=account_id,
            session_key=session_key,
            main_session_key=main_session_key,
            matched_by=matched_by,
        )

    def in_channel(binding: RouteBinding) -> bool:
        return binding.channel in ("*", channel)

    tiers: list[tuple[
        Literal["binding.peer", "binding.peer.parent", "binding.peer.wildcard", "binding.account", "binding.channel"],
        bool,
        RoutePeer | None,
        bool,
    ]] = [
        ("binding.peer", peer is not None, peer, False),
        ("binding.peer.parent", parent_peer is not None and bool(parent_peer.id), parent_peer, False),
        ("binding.peer.wildcard", peer is not None, peer, True),
    ]
    for matched_by, enabled, scope_peer, wildcard in tiers:
        if not enabled:
            continue
        for binding in bindings:
            if not in_channel(binding):
                continue
            if binding.account_id not in ("*", account_id):
                continue
            if _binding_matches_peer(binding, scope_peer, wildcard=wildcard):
                return choose(binding.agent_id, matched_by)

    for binding in bindings:
        if binding.account_id != "*" and binding.account_id == account_id and in_channel(binding):
            if binding.peer_kind is None:
                return choose(binding.agent_id, "binding.account")
    for binding in bindings:
        if binding.account_id == "*" and in_channel(binding) and binding.peer_kind is None:
            return choose(binding.agent_id, "binding.channel")

    return choose(default_agent_id, "default")


# --- 群激活命令（Copied from openclaw group-activation.ts） ---

GroupActivationMode = Literal["mention", "always"]


def normalize_group_activation(raw: str | None) -> GroupActivationMode | None:
    """Copied from openclaw ``normalizeGroupActivation``。"""
    value = (raw or "").strip().lower() or None
    if value in ("mention", "always"):
        return value  # type: ignore[return-value]
    return None


def parse_activation_command(raw: str | None) -> dict[str, GroupActivationMode | bool | None]:
    """Copied from openclaw ``parseActivationCommand``：识别 ``/activation mention|always``。"""
    if not raw:
        return {"has_command": False}
    trimmed = raw.strip()
    if not trimmed:
        return {"has_command": False}
    normalized = re.sub(r"^/([^\s:]+)\s*:(.*)$", lambda m: (
        f"/{m.group(1)} {m.group(2).lstrip()}" if m.group(2).lstrip() else f"/{m.group(1)}"
    ), trimmed)
    match = re.match(r"^/activation(?:\s+([a-zA-Z]+))?\s*$", normalized, re.IGNORECASE)
    if not match:
        return {"has_command": False}
    return {"has_command": True, "mode": normalize_group_activation(match.group(1))}


# --- 用户隔离（Copied from Octop message_keys.py） ---

# 这些通道的 subject_id 直接是 GoalRoute 用户 ID；IM 外部身份属于平台身份域，一律归属当前用户。
OWNER_SUBJECT_CHANNELS = frozenset({"dashboard", "cli", "mcp"})


def resolve_user_id_for_message(msg: InboundMessage, *, owner_user_id: str | None) -> str | None:
    """Copied from Octop ``resolve_user_id_for_message``：IM 成员共享 owner 档案，不相互隔离。"""
    if msg.channel in OWNER_SUBJECT_CHANNELS and msg.sender_id:
        return msg.sender_id
    if owner_user_id:
        return owner_user_id
    return None


def conversation_api_user_id(msg: InboundMessage) -> str | None:
    """Copied from Octop ``conversation_api_user_id``：IM 通道不可继承 owner 的 API 权限。"""
    if msg.channel not in OWNER_SUBJECT_CHANNELS:
        return None
    return msg.sender_id or None


def session_key_from_message(msg: InboundMessage, *, owner_user_id: str | None) -> str:
    """Copied from Octop ``session_key_from_message``：显式 session_key 优先，否则按通道 / 会话 / 用户归属拼接。"""
    explicit = msg.metadata.get("session_key")
    if isinstance(explicit, str) and explicit.strip():
        return explicit.strip()
    owner = resolve_user_id_for_message(msg, owner_user_id=owner_user_id) or "anonymous"
    chat_type = "group" if msg.metadata.get("is_group") or msg.metadata.get("chat_type") in (
        "group", "GroupMessage"
    ) else "direct"
    return f"{owner}:{msg.channel}:{chat_type}:{msg.chat_id}"


# --- 防抖键（Copied from Octop ws_channel.py ``get_debounce_key``） ---


def get_debounce_key(msg: InboundMessage) -> str:
    """按线程 → 会话 → 通道会话 → 租户:主体 的顺序取锁键，避免不同对话的回合被合并。"""
    thread_id = msg.metadata.get("thread_id")
    if isinstance(thread_id, str) and thread_id.strip():
        return f"thread:{thread_id.strip()}"
    session_key = msg.metadata.get("session_key")
    if isinstance(session_key, str) and session_key.strip():
        return session_key.strip()
    return f"{msg.session_key}:{msg.sender_id}"


class SessionBindingRecord(BaseModel):
    """Copied from openclaw session-binding.types.ts ``SessionBindingRecord``。"""

    binding_id: str
    target_session_key: str
    target_kind: Literal["subagent", "session"] = "session"
    conversation: ConversationRef
    status: Literal["active", "ending", "ended"] = "active"
    bound_at: int
    expires_at: int | None = None
    metadata: dict[str, object] = Field(default_factory=dict)


__all__ = [
    "DEFAULT_ACCOUNT_ID",
    "DEFAULT_AGENT_ID",
    "ChatType",
    "RouteBinding",
    "RoutePeer",
    "ResolvedAgentRoute",
    "ResolveAgentRouteInput",
    "SessionBindingRecord",
    "build_agent_main_session_key",
    "build_agent_peer_session_key",
    "build_channel_account_key",
    "conversation_api_user_id",
    "get_debounce_key",
    "normalize_account_id",
    "normalize_agent_id",
    "normalize_chat_type",
    "normalize_conversation_ref",
    "normalize_conversation_target_ref",
    "normalize_group_activation",
    "parse_activation_command",
    "peer_kind_matches",
    "resolve_agent_route",
    "resolve_user_id_for_message",
    "session_key_from_message",
]
