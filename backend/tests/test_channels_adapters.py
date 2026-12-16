"""通道适配器（飞书 / QQ OneBot / Telegram）与凭据加载测试：不依赖数据库与网络。"""

from __future__ import annotations

import asyncio
import json

import pytest

from app.services.channels.adapters.feishu import (
    FeishuChannel,
    build_card_elements,
    detect_msg_format,
    fallback_text_chunks,
    markdown_to_post,
    parse_md_table,
    resolve_mentions,
    split_elements_by_table_limit,
    strip_leading_bot_mention,
)
from app.services.channels.adapters.onebot import (
    OneBotChannel,
    build_send_params,
    is_mentioned,
    normalize_segments,
    parse_segments,
    should_reply_in_group,
)
from app.services.channels.adapters.telegram import (
    TelegramChannel,
    markdown_to_telegram_html,
    split_telegram_markdown,
)
from app.services.channels.base import ChannelNotReadyError, DeliveryRejectedError
from app.services.channels.credentials import ChannelCredentials, load_credentials, sensitive_url
from app.services.channels.types import OutboundMessage

ENV = {
    "GOALROUTE_FEISHU_APP_ID": "cli_test",
    "GOALROUTE_FEISHU_APP_SECRET": "s3cr3t-value",
    "GOALROUTE_ONEBOT_SELF_ID": "10001",
    "GOALROUTE_CHANNEL_ALLOW_FROM": "ou_alice, 10001",
}


# --- 凭据 ---


def test_credentials_come_only_from_env_and_are_redacted() -> None:
    creds = load_credentials("feishu", ENV)
    assert creds.app_id == "cli_test"
    assert creds.configured
    assert creds.public_view()["app_secret"] == "****alue"
    assert "s3cr3t-value" not in repr(creds)
    assert sensitive_url("http://user:pw@host/db")
    assert not sensitive_url("http://host/db")


def test_allowlist_star_and_exact_match() -> None:
    star = FeishuChannel()
    star.credentials = ChannelCredentials(channel="x", allow_from=("*",))
    assert star.is_allowed("anyone")
    exact = ChannelCredentials(channel="feishu", allow_from=("ou_alice",))
    assert exact.allow_from == ("ou_alice",)
    assert load_credentials("feishu", ENV).allow_from == ("ou_alice", "10001")  # 条目已 strip


def test_send_requires_running_channel_and_records_outbox() -> None:
    channel = FeishuChannel(bot_open_id="ou_bot")
    channel.credentials = ChannelCredentials(channel="feishu", app_secret="x")
    msg = OutboundMessage(channel="feishu", chat_id="oc_1", content="hello")
    with pytest.raises(ChannelNotReadyError):
        asyncio.run(channel.send(msg))
    asyncio.run(channel.start())
    payloads = asyncio.run(channel.send(msg))
    assert payloads[0]["msg_type"] == "text"
    assert payloads[0]["receive_id_type"] == "chat_id"
    assert channel.outbox == payloads
    with pytest.raises(DeliveryRejectedError):
        asyncio.run(channel.send(OutboundMessage(channel="feishu", chat_id="oc_1", content="   ")))


# --- 飞书 ---


def _feishu_event(message: dict, *, sender_type: str = "user") -> dict:
    return {
        "event": {
            "sender": {"sender_type": sender_type, "sender_id": {"open_id": "ou_alice"}},
            "message": message,
        }
    }


def test_feishu_parses_text_post_and_card_messages() -> None:
    channel = FeishuChannel(bot_open_id="ou_bot")
    channel.credentials = ChannelCredentials(channel="feishu", app_secret="x", allow_from=("*",))

    text_event = _feishu_event({
        "message_id": "om_1", "chat_id": "oc_1", "chat_type": "p2p", "message_type": "text",
        "content": json.dumps({"text": " @_user_1 记一条 30 分钟"}),
        "mentions": [{"key": "@_user_1", "id": {"open_id": "ou_bot"}, "name": "GoalRoute"}],
    })
    msg = channel.parse_inbound(text_event)
    assert msg is not None and msg.content == "记一条 30 分钟"
    assert msg.chat_id == "ou_alice" and msg.metadata["chat_type"] == "p2p"
    assert channel.parse_inbound(text_event) is None  # message_id 去重

    post_event = _feishu_event({
        "message_id": "om_2", "chat_id": "ou_alice", "chat_type": "p2p", "message_type": "post",
        "content": json.dumps({"title": "T", "content": [[{"tag": "text", "text": "hello"}],
                                                   [{"tag": "img", "image_key": "img_k"}]]}),
    })
    msg = channel.parse_inbound(post_event)
    assert msg is not None and msg.content == "T hello" and msg.media == ["feishu-image:img_k"]

    card_event = _feishu_event({
        "message_id": "om_3", "chat_id": "ou_alice", "chat_type": "p2p", "message_type": "interactive",
        "content": json.dumps({"title": "t", "elements": [{"tag": "markdown", "content": "body"}]}),
    })
    msg = channel.parse_inbound(card_event)
    assert msg is not None and "title: t" in msg.content and "body" in msg.content


def test_feishu_group_requires_mention_and_skips_bots() -> None:
    channel = FeishuChannel(bot_open_id="ou_bot")
    channel.credentials = ChannelCredentials(channel="feishu", app_secret="x", allow_from=("*",))
    plain = _feishu_event({"message_id": "om_4", "chat_id": "oc_g", "chat_type": "group", "message_type": "text",
                           "content": json.dumps({"text": "hi"})})
    assert channel.parse_inbound(plain) is None
    plain["event"]["message"]["mentions"] = [{"key": "@_user_1", "id": {"open_id": "ou_bot"}}]
    plain["event"]["message"]["content"] = json.dumps({"text": "@_user_1 hi"})
    msg = channel.parse_inbound(plain)
    assert msg is not None and msg.content == "hi" and msg.session_key == "feishu:oc_g"
    bot = _feishu_event({"message_id": "om_5", "chat_id": "oc_g", "chat_type": "group", "message_type": "text",
                         "content": json.dumps({"text": "x"})}, sender_type="bot")
    assert channel.parse_inbound(bot) is None


def test_feishu_markdown_rendering_copied_from_nanobot() -> None:
    assert detect_msg_format("plain") == "text"
    assert detect_msg_format("see [doc](https://example.com)" + "x" * 220) == "post"
    assert detect_msg_format("# Title\n- a") == "interactive"
    table = "| a | b |\n| --- | --- |\n| 1 | 2 |\n"
    parsed = parse_md_table(table)
    assert parsed is not None and parsed["rows"] == [{"c0": "1", "c1": "2"}]
    elements = build_card_elements("## 标题\n" + table + table)
    # 两个相邻表格被 _TABLE_RE 合并为一个元素（Copied 行为）；显式两元素时按每卡一表切分
    assert len(split_elements_by_table_limit(elements)) == 1
    assert len(split_elements_by_table_limit(elements + [{"tag": "table"}])) == 2
    post = json.loads(markdown_to_post("go [here](https://a.b)"))
    assert post["zh_cn"]["content"][0][1]["tag"] == "a"
    assert fallback_text_chunks("a" * 7000, 3500) == ["a" * 3500, "a" * 3500]
    mentions = [{"key": "@_user_2", "id": {"open_id": "ou_b", "user_id": "u2"}, "name": "Bob"}]
    assert resolve_mentions("hi @_user_2!", mentions) == "hi @Bob (ou_b, user id: u2)!"
    assert strip_leading_bot_mention("@_user_1 hi", [{"key": "@_user_1", "id": {"open_id": "ou_bot"}}], "ou_bot") == "hi"

    channel = FeishuChannel(bot_open_id="ou_bot")
    channel.credentials = ChannelCredentials(channel="feishu", app_secret="x")
    payloads = channel.render_outbound(OutboundMessage(channel="feishu", chat_id="ou_alice", content="**bold**"))
    assert payloads[0]["receive_id_type"] == "open_id" and payloads[0]["msg_type"] == "interactive"


# --- QQ OneBot ---


def test_onebot_segments_and_group_policy_copied_from_nanobot_and_sensenova() -> None:
    segments = normalize_segments([
        {"type": "at", "data": {"qq": "10001"}}, {"type": "text", "data": {"text": " 记录 "}},
        {"type": "image", "data": {"url": "https://img/1.png", "file": "a.png"}},
        {"type": "reply", "data": {"id": "77"}}, {"type": "face", "data": {"id": 4}},
    ])
    text, images, mentioned, reply_to = parse_segments(segments, "10001")
    assert (text, images[0]["file"], mentioned, reply_to) == ("记录 [face:4]", "a.png", True, 77)
    assert normalize_segments("raw") == [{"type": "text", "data": {"text": "raw"}}]
    assert should_reply_in_group(group_id=1, mentioned_self=False, replying_to_bot=False, group_policy="mention") is False
    assert should_reply_in_group(group_id=1, mentioned_self=True, replying_to_bot=False, group_policy="mention") is True
    assert should_reply_in_group(group_id=1, mentioned_self=False, replying_to_bot=True, group_policy="mention") is True
    assert should_reply_in_group(group_id=1, mentioned_self=False, replying_to_bot=False, group_policy="open") is True
    assert is_mentioned({"raw_message": "[CQ:at,qq=10001] hi"}, "10001")

    channel = OneBotChannel()
    channel.credentials = ChannelCredentials(channel="onebot", access_token="x", self_id="10001", allow_from=("20002",))
    private = channel.parse_inbound({"post_type": "message", "message_type": "private", "user_id": 20002,
                                     "message_id": 1, "message": [{"type": "text", "data": {"text": "hello"}}]})
    assert private is not None and private.chat_id == "private:20002" and private.content == "hello"
    group = channel.parse_inbound({"post_type": "message", "message_type": "group", "user_id": 20002, "group_id": 9,
                                   "message_id": 2, "sender": {"nickname": "Ali"},
                                   "message": [{"type": "at", "data": {"qq": "10001"}},
                                               {"type": "text", "data": {"text": "done"}}]})
    assert group is not None and group.chat_id == "group:9" and group.content == "Ali: done"
    assert channel.parse_inbound({"post_type": "message", "message_type": "group", "user_id": 20002, "group_id": 9,
                                  "message_id": 3, "message": [{"type": "text", "data": {"text": "done"}}]}) is None
    params = build_send_params(chat_id="group:9", text="ok", reply_to_message_id="2")
    assert params["group_id"] == 9 and params["message"][0]["type"] == "reply"
    with pytest.raises(DeliveryRejectedError):
        build_send_params(chat_id="bad", text="ok")
    assert channel.render_outbound(OutboundMessage(channel="onebot", chat_id="private:20002", content="ok")) == [
        {"action": "send_msg", "params": {"message": [{"type": "text", "data": {"text": "ok"}}],
                                          "message_type": "private", "user_id": 20002}}]


# --- Telegram ---


def test_telegram_markdown_html_and_inbound_copied_from_nanobot() -> None:
    html = markdown_to_telegram_html("# T\n**b** _i_ `c`\n```py\nx<y\n```\n[a](https://u)")
    assert "<b>T</b>" in html and "<b>b</b>" in html and "<i>i</i>" in html
    assert "<code>c</code>" in html and "<pre><code>x&lt;y\n</code></pre>" in html
    assert '<a href="https://u">a</a>' in html
    chunks = split_telegram_markdown("```python\n" + "x = 1\n" * 600 + "```\n", 4096)
    assert all(len(c) <= 4096 for c in chunks) and all(c.count("```") % 2 == 0 for c in chunks)

    channel = TelegramChannel(bot_username="goalroute_bot", bot_id=7)
    channel.credentials = ChannelCredentials(channel="telegram", bot_token="x", allow_from=("*",))
    update = {"message": {"message_id": 5, "chat": {"id": -100, "type": "supergroup"}, "from": {"id": 3},
                          "text": "hi @goalroute_bot",
                          "entities": [{"type": "mention", "offset": 3, "length": 15}]}}
    msg = channel.parse_inbound(update)
    assert msg is not None and msg.metadata["is_group"] is True
    assert channel.parse_inbound({"message": {"message_id": 6, "chat": {"id": -100, "type": "supergroup"},
                                              "from": {"id": 3}, "text": "hi"}}) is None
    payloads = channel.render_outbound(OutboundMessage(channel="telegram", chat_id="-100", content="**ok**",
                                                       reply_to="5"))
    assert payloads[0]["parse_mode"] == "HTML" and payloads[0]["reply_to_message_id"] == 5
