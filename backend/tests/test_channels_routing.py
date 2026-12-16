"""会话路由与统一网关测试（openclaw Binding 分层 / Octop 用户隔离与防抖键）。"""

from __future__ import annotations

import asyncio

from app.services.channels.adapters.feishu import FeishuChannel
from app.services.channels.credentials import ChannelCredentials
from app.services.channels.gateway import ChannelGateway, message_type_for_inbound
from app.services.channels.routing import (
    ResolveAgentRouteInput,
    RouteBinding,
    RoutePeer,
    build_agent_peer_session_key,
    build_channel_account_key,
    conversation_api_user_id,
    get_debounce_key,
    normalize_account_id,
    normalize_agent_id,
    normalize_conversation_ref,
    parse_activation_command,
    peer_kind_matches,
    resolve_agent_route,
    session_key_from_message,
)
from app.services.channels.types import InboundMessage, MessageType, OutboundMessage


def test_openclaw_id_normalization_and_session_keys() -> None:
    assert normalize_account_id(None) == "default"
    assert normalize_account_id("Feishu Bot#1") == "feishu-bot-1"
    assert normalize_agent_id("") == "main"
    assert peer_kind_matches("group", "channel") and not peer_kind_matches("direct", "group")
    assert build_agent_peer_session_key(agent_id="main", channel="feishu", peer_kind="group", peer_id="oc_1") \
        == "agent:main:feishu:group:oc_1"
    assert build_agent_peer_session_key(agent_id="main", channel="tg", peer_kind="direct", peer_id="7",
                                        dm_scope="per-channel-peer") == "agent:main:tg:direct:7"
    assert build_agent_peer_session_key(agent_id="main", channel="tg") == "agent:main:main"
    assert build_channel_account_key(channel="Feishu", account_id=None) == "feishu:default"
    ref = normalize_conversation_ref({"channel": "Telegram", "account_id": "", "conversation_id": " 12 ",
                                      "parent_conversation_id": "12"})
    assert ref.channel == "telegram" and ref.account_id == "default" and ref.parent_conversation_id is None


def test_resolve_agent_route_tiers_copied_from_openclaw() -> None:
    bindings = [
        RouteBinding(agent_id="fallback"),  # binding.channel（通配）
        RouteBinding(agent_id="acct", account_id="work"),  # binding.account
        RouteBinding(agent_id="wild", peer_kind="group"),  # binding.peer.wildcard
        RouteBinding(agent_id="peer", peer_kind="direct", peer_id="7"),  # binding.peer
        RouteBinding(agent_id="parent", peer_kind="group", peer_id="100"),  # binding.peer.parent
    ]
    base = dict(channel="telegram", account_id="work")

    hit = resolve_agent_route(ResolveAgentRouteInput(peer=RoutePeer(kind="direct", id="7"), **base), bindings)
    assert (hit.agent_id, hit.matched_by) == ("peer", "binding.peer")
    inherited = resolve_agent_route(
        ResolveAgentRouteInput(peer=RoutePeer(kind="group", id="t1"), parent_peer=RoutePeer(kind="group", id="100"), **base),
        bindings,
    )
    assert (inherited.agent_id, inherited.matched_by) == ("parent", "binding.peer.parent")
    wildcard = resolve_agent_route(ResolveAgentRouteInput(peer=RoutePeer(kind="channel", id="x"), **base), bindings)
    assert (wildcard.agent_id, wildcard.matched_by) == ("wild", "binding.peer.wildcard")
    by_account = resolve_agent_route(ResolveAgentRouteInput(peer=RoutePeer(kind="direct", id="999"), account_id="work",
                                                            channel="telegram"), bindings)
    assert (by_account.agent_id, by_account.matched_by) == ("acct", "binding.account")
    default = resolve_agent_route(ResolveAgentRouteInput(channel="feishu"), bindings)
    assert (default.agent_id, default.matched_by) == ("fallback", "binding.channel")
    assert default.session_key == "agent:fallback:main"
    assert parse_activation_command("/activation : mention") == {"has_command": True, "mode": "mention"}
    assert parse_activation_command("hello") == {"has_command": False}


def test_octop_user_isolation_and_debounce_key() -> None:
    im = InboundMessage(channel="feishu", sender_id="ou_alice", chat_id="ou_alice", content="hi",
                        metadata={"thread_id": "t1"})
    assert conversation_api_user_id(im) is None  # IM 身份不可继承 owner API 权限
    assert session_key_from_message(im, owner_user_id="u1") == "u1:feishu:direct:ou_alice"
    assert session_key_from_message(im, owner_user_id=None) == "anonymous:feishu:direct:ou_alice"
    dashboard = InboundMessage(channel="dashboard", sender_id="u9", chat_id="u9", content="hi")
    assert conversation_api_user_id(dashboard) == "u9"
    group = InboundMessage(channel="telegram", sender_id="3", chat_id="-100", content="hi", metadata={"is_group": True})
    assert session_key_from_message(group, owner_user_id="u1") == "u1:telegram:group:-100"
    explicit = InboundMessage(channel="feishu", sender_id="a", chat_id="b", content="", metadata={"session_key": " k "})
    assert get_debounce_key(im) == "thread:t1" and get_debounce_key(explicit) == "k"
    assert get_debounce_key(group) == "telegram:-100:3"


def test_gateway_dispatch_routes_and_sends_per_channel() -> None:
    gateway = ChannelGateway(owner_user_id="u1", debounce_ms=0)
    feishu = FeishuChannel(bot_open_id="ou_bot")
    feishu.credentials = ChannelCredentials(channel="feishu", app_secret="x", allow_from=("*",))
    gateway.register(feishu)

    event = {"event": {"sender": {"sender_type": "user", "sender_id": {"open_id": "ou_alice"}},
                       "message": {"message_id": "om_1", "chat_id": "ou_alice", "chat_type": "p2p",
                                   "message_type": "text", "content": "{\"text\": \"hello\"}"}}}
    msg = gateway.handle_inbound("feishu", event)
    assert msg is not None and msg.metadata["session_key"] == "u1:feishu:direct:ou_alice"
    assert message_type_for_inbound(msg) == MessageType.FRIEND_MESSAGE
    assert gateway.handle_inbound("feishu", event) is None  # 适配器按 message_id 去重
    assert gateway.handle_inbound("unknown", event) is None
    route = gateway.route(msg)
    assert route["channel"] == "feishu" and route["account_id"] == "default"
    status = gateway.public_status()
    assert status[0]["name"] == "feishu" and status[0]["app_secret"] == "****" + "x"  # 只显示末 4 位

    asyncio.run(feishu.start())
    payloads = asyncio.run(gateway.send(OutboundMessage(channel="feishu", chat_id="ou_alice", content="ok")))
    assert payloads[0]["msg_type"] == "text"
