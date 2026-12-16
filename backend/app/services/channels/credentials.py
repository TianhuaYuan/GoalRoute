# Copied from TencentCloud/Octop (MIT)，octop/infra/gateway/channels/catalog.py（``_ALIASES`` 凭据字段别名、
# ``sensitive_url``、``public_config`` 脱敏思路）与 nanobot/channels/base.py（MIT，HKUDS/nanobot，``allow_from`` 读取），
# 然后按 GoalRoute 适配：凭据只从 ``GOALROUTE_CHANNEL_*`` 环境变量读取，不接入 Octop 的 catalog.json / i18n。
"""通道凭据：只从环境变量读取，提供脱敏视图；禁止任何硬编码密钥。"""

from __future__ import annotations

import os
from collections.abc import Mapping
from typing import Any

from pydantic import BaseModel, Field

# 每个通道的凭据字段 → 环境变量名（Octop 用 catalog.json 描述字段，这里改为显式映射）。
CHANNEL_SECRET_ENV: dict[str, dict[str, str]] = {
    "feishu": {
        "app_id": "GOALROUTE_FEISHU_APP_ID",
        "app_secret": "GOALROUTE_FEISHU_APP_SECRET",
        "verification_token": "GOALROUTE_FEISHU_VERIFICATION_TOKEN",
    },
    "onebot": {
        "access_token": "GOALROUTE_ONEBOT_ACCESS_TOKEN",
    },
    "telegram": {
        "bot_token": "GOALROUTE_TELEGRAM_BOT_TOKEN",
    },
}

# 非密钥字段同样走环境变量。
CHANNEL_PLAIN_ENV: dict[str, dict[str, str]] = {
    "feishu": {"domain": "GOALROUTE_FEISHU_DOMAIN"},
    "onebot": {"api_base_url": "GOALROUTE_ONEBOT_API_BASE_URL", "self_id": "GOALROUTE_ONEBOT_SELF_ID"},
    "telegram": {"api_base_url": "GOALROUTE_TELEGRAM_API_BASE_URL"},
}

SECRET_FIELDS = frozenset(name for fields in CHANNEL_SECRET_ENV.values() for name in fields)


def sensitive_url(value: Any) -> bool:
    """代理地址的 authority 段也可能携带凭据（Copied from Octop catalog.py）。"""
    return (
        isinstance(value, str)
        and "://" in value
        and "@" in value.split("://", 1)[1].split("/", 1)[0]
    )


class ChannelCredentials(BaseModel):
    """一个通道的运行期凭据。``repr`` 只显示末 4 位，避免日志泄露。"""

    channel: str
    app_id: str = ""
    domain: str = ""
    api_base_url: str = ""
    self_id: str = ""
    app_secret: str = Field(default="", repr=False)
    verification_token: str = Field(default="", repr=False)
    access_token: str = Field(default="", repr=False)
    bot_token: str = Field(default="", repr=False)
    allow_from: tuple[str, ...] = ()
    # 群聊策略：open（全部响应）/ mention（仅被 @ 时响应），见 nanobot ``group_policy``。
    group_policy: str = "mention"

    @property
    def configured(self) -> bool:
        secrets = (self.app_secret, self.access_token, self.bot_token)
        return any(secrets)

    def public_view(self) -> dict[str, Any]:
        """脱敏视图（Copied from Octop ``public_config``：密钥只返回末 4 位）。"""
        data = self.model_dump()
        out: dict[str, Any] = {}
        for key, value in data.items():
            if key in SECRET_FIELDS and isinstance(value, str) and value:
                out[key] = f"****{value[-4:]}"
            elif key in SECRET_FIELDS:
                out[key] = ""
            else:
                out[key] = value
        return out


def _read(env: Mapping[str, str], name: str) -> str:
    return env.get(name, "").strip()


def load_credentials(channel: str, env: Mapping[str, str] | None = None) -> ChannelCredentials:
    """按通道名从环境变量（默认 ``os.environ``）读取凭据。

    ``GOALROUTE_CHANNEL_ALLOW_FROM`` 为逗号分隔的发送者白名单，``*`` 表示允许所有人
    （nanobot ``is_allowed`` 的 star 语义）。
    """
    source = os.environ if env is None else env
    values: dict[str, Any] = {"channel": channel}
    for field_name, env_name in CHANNEL_SECRET_ENV.get(channel, {}).items():
        values[field_name] = _read(source, env_name)
    for field_name, env_name in CHANNEL_PLAIN_ENV.get(channel, {}).items():
        values[field_name] = _read(source, env_name)
    values["group_policy"] = _read(source, "GOALROUTE_CHANNEL_GROUP_POLICY") or "mention"
    raw_allow = _read(source, "GOALROUTE_CHANNEL_ALLOW_FROM")
    values["allow_from"] = tuple(item.strip() for item in raw_allow.split(",") if item.strip())
    return ChannelCredentials.model_validate(values)


__all__ = [
    "CHANNEL_PLAIN_ENV",
    "CHANNEL_SECRET_ENV",
    "SECRET_FIELDS",
    "ChannelCredentials",
    "load_credentials",
    "sensitive_url",
]
