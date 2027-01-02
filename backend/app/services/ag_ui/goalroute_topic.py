# Adapted from huynguyengl99/pydantic-ai-ws-agent (MIT), server/app/ws_kits/pydantic_ai_ag_ui/topics.py.
"""GoalRoute chat agent served over the AG-UI protocol.

One agent session per thread: ``agui:session:<session_id>``. The agent, its
tools, the scripted fallback and the authorized snapshot are exactly the ones
the HTTP reply route uses; the only difference is that text and tool calls
arrive as a stream. The assistant message is persisted on completion with the
same ``generatedByServer`` payload, so confirmation cards keep working unchanged.
"""

from __future__ import annotations

import logging
from collections.abc import AsyncIterator
from datetime import UTC, datetime
from typing import Any, ClassVar, MutableMapping, cast
from urllib.parse import urlparse
from uuid import NAMESPACE_URL, uuid5

from ag_ui.core import (
    AssistantMessage,
    Event,
    EventType,
    Message,
    MessagesSnapshotEvent,
    RunAgentInput,
    RunErrorEvent,
    RunFinishedEvent,
    UserMessage,
)
from chanx.core.authenticator import BaseAuthenticator
from fast_channels.layers import (
    BaseChannelLayer,
    InMemoryChannelLayer,
    has_layers,
    register_channel_layer,
)
from pydantic_ai.exceptions import UsageLimitExceeded
from pydantic_ai.run import AgentRunResult
from pydantic_ai.ui.ag_ui import AGUIAdapter
from sqlalchemy import select

from app.api.routes.agent_sessions import build_chat_context
from app.core.db import session_scope
from app.core.security import SESSION_COOKIE_NAME, token_hash
from app.models.entities import AgentMessage, AgentSession, AuthSession, Goal, User
from app.services.chat import (
    MODEL_SETTINGS,
    USAGE_LIMITS,
    ChatSnapshot,
    agent,
    build_prompt,
    history_to_messages,
    is_simulated,
    resolve_model,
)
from app.services.model_settings import runtime_settings
from app.services.providers import ProviderError

from .topics import AgUiTopic

LAYER_ALIAS = "goalroute-chat"
HISTORY_LIMIT = 20
SAFE_WS_ERROR = "模型请求失败，请稍后重试。"
logger = logging.getLogger(__name__)


def setup_layers() -> None:
    """Register the in-process channel layer once (single-process default)."""
    if has_layers():
        return
    layer: BaseChannelLayer = InMemoryChannelLayer()
    register_channel_layer(LAYER_ALIAS, layer)


def _cookie(headers: list[tuple[bytes, bytes]], name: str) -> str | None:
    prefix = f"{name}=".encode()
    for key, value in headers:
        if key.decode("latin-1").lower() != "cookie":
            continue
        for part in value.decode("latin-1").split(";"):
            item = part.strip()
            if item.encode("latin-1").startswith(prefix):
                return item[len(name) + 1:]
    return None


def _header(headers: list[tuple[bytes, bytes]], name: str) -> str | None:
    target = name.lower()
    for key, value in headers:
        if key.decode("latin-1").lower() == target:
            return value.decode("latin-1").strip()
    return None


def _origin_allowed(origin: str | None, cors_origins: str, scope: MutableMapping[str, Any]) -> bool:
    if not origin:
        return True
    normalized = origin.rstrip("/").lower()
    allowed = [item.strip().rstrip("/").lower() for item in cors_origins.split(",") if item.strip()]
    if allowed:
        return normalized in allowed
    # Fail-closed when CORS_ORIGINS is empty: only allow strict same-origin matching Host + scheme.
    headers = scope.get("headers") or []
    host = _header(headers, "host")
    if not host:
        return False
    proto = (_header(headers, "x-forwarded-proto") or "").split(",")[0].strip().lower()
    if proto not in ("http", "https"):
        proto = "https" if scope.get("scheme") == "wss" else "http"
    parsed = urlparse(normalized)
    return parsed.scheme == proto and parsed.netloc == host.lower()


class GoalRouteAuthenticator(BaseAuthenticator):
    """Cookie session + Origin check: the same ``AuthSession`` the HTTP API accepts."""

    async def authenticate(self, scope: MutableMapping[str, Any]) -> bool:
        headers = scope.get("headers") or []
        settings = scope["app"].state.settings
        if not _origin_allowed(_header(headers, "origin"), settings.cors_origins, scope):
            self.status_code = 403
            return False
        factory = scope["app"].state.session_factory
        token = _cookie(headers, SESSION_COOKIE_NAME)
        if not token:
            self.status_code = 401
            return False
        with session_scope(factory) as session:
            row = session.execute(
                select(AuthSession).where(
                    AuthSession.token_hash == token_hash(token),
                    AuthSession.revoked_at.is_(None),
                    AuthSession.expires_at > datetime.now(UTC),
                )
            ).scalar_one_or_none()
            if row is None or session.get(User, row.user_id) is None:
                self.status_code = 401
                return False
            scope["goalroute_user_id"] = row.user_id
        return True


class GoalRouteAgUiTopic(AgUiTopic):
    """Run the GoalRoute chat agent for one agent session."""

    pattern = "agui:session:{thread_id}"
    channel_layer_alias = LAYER_ALIAS

    # Every tab watching the session sees the same stream; a second tab joining
    # mid-run is replayed what it missed.
    broadcast_run_events: ClassVar[bool] = True

    def __init__(self, consumer: Any, topic: str) -> None:
        super().__init__(consumer, topic)
        self._snapshot: ChatSnapshot | None = None
        self._persist: dict[str, Any] | None = None
        self._safe_error: str | None = None

    @property
    def session_id(self) -> str:
        return self.params["thread_id"]

    @property
    def _factory(self):
        return self.scope["app"].state.session_factory

    @property
    def _user_id(self) -> int | None:
        return self.scope.get("goalroute_user_id")

    async def authorize(self, **params: str) -> bool:
        """A session belongs to one account; another account's session is not addressable."""
        if self._user_id is None:
            return False
        with session_scope(self._factory) as session:
            return session.execute(
                select(AgentSession.id).where(
                    AgentSession.public_id == params["thread_id"], AgentSession.user_id == self._user_id
                )
            ).scalar_one_or_none() is not None

    async def transcript(self) -> MessagesSnapshotEvent | None:
        """The stored conversation as AG-UI messages, straight from ``agent_messages``."""
        with session_scope(self._factory) as session:
            rows = session.execute(
                select(AgentMessage).join(AgentSession, AgentSession.id == AgentMessage.session_id).where(
                    AgentSession.public_id == self.session_id, AgentSession.user_id == self._user_id,
                ).order_by(AgentMessage.sequence_no.desc()).limit(50)
            ).scalars().all()[::-1]
        messages: list[Message] = []
        for row in rows:
            if row.role == "USER":
                messages.append(UserMessage(id=row.public_id, content=row.content))
            elif row.role == "ASSISTANT" and (row.payload or {}).get("generatedByServer"):
                messages.append(AssistantMessage(id=row.public_id, content=row.content))
        if not messages:
            return None
        return MessagesSnapshotEvent(type=EventType.MESSAGES_SNAPSHOT, messages=messages)

    def _fail_safe(self, message: str) -> ProviderError:
        self._safe_error = message
        return ProviderError(message)

    async def on_run_complete(self, result: AgentRunResult[Any]) -> None:
        """Persist the assistant reply exactly as the HTTP route would."""
        assert self._snapshot is not None and self._persist is not None
        output = str(result.output)
        if not output.strip():
            raise self._fail_safe("模型没有返回有效回复。")
        content, used_tools, action = output[:8000], list(self._snapshot.used_tools), self._snapshot.action
        if action and action.get("type") == "execution_log":
            action = {**action, "idempotencyKey": self._persist["key"]}
        info = self._persist
        with session_scope(self._factory) as session:
            row = session.execute(
                select(AgentSession).where(AgentSession.id == info["session_pk"], AgentSession.user_id == self._user_id)
                .with_for_update().execution_options(populate_existing=True)
            ).scalar_one_or_none()
            if row is None:
                raise self._fail_safe("The agent session does not exist.")
            prior = session.execute(select(AgentMessage).where(
                AgentMessage.session_id == row.id, AgentMessage.idempotency_key == info["key"],
            )).scalar_one_or_none()
            if prior is not None:
                return
            last = session.execute(select(AgentMessage).where(
                AgentMessage.session_id == row.id,
            ).order_by(AgentMessage.sequence_no.desc()).limit(1)).scalar_one_or_none()
            if row.status != "ACTIVE" or last is None or last.public_id != info["message_id"]:
                raise self._fail_safe("The conversation changed; retry the latest message.")
            if info["source_revision"] is not None:
                goal = session.execute(
                    select(Goal).where(Goal.id == row.goal_id, Goal.user_id == self._user_id).with_for_update()
                ).scalar_one_or_none()
                if goal is None or goal.revision != info["source_revision"]:
                    raise self._fail_safe("目标数据已变化，请重试以读取最新状态。")
            payload: dict[str, Any] = {"generatedByServer": True, "usedTools": used_tools, "action": action}
            if is_simulated(info["config"]):
                payload["simulated"] = True
            if "get_goal_observations" in used_tools:
                payload["goalObservations"] = info["context"]["goalObservations"]
            if "get_goals_overview" in used_tools:
                payload["goalOverview"] = info["context"]["goalOverview"]
            message = AgentMessage(session_id=row.id, user_id=self._user_id, role="ASSISTANT", content=content,
                                   sequence_no=last.sequence_no + 1, idempotency_key=info["key"], payload=payload)
            session.add(message)
            row.last_activity_at = datetime.now(UTC)
            session.commit()

    async def _prepare(self, run_input: RunAgentInput) -> dict[str, Any]:
        """Same preconditions as ``POST .../reply``: active session, latest user message, goal revision."""
        message_id = (run_input.forwarded_props or {}).get("messageId")
        with session_scope(self._factory) as session:
            row = session.execute(
                select(AgentSession).where(
                    AgentSession.public_id == self.session_id, AgentSession.user_id == self._user_id
                )
            ).scalar_one_or_none()
            if row is None or row.status != "ACTIVE":
                raise ProviderError("The agent session is closed.")
            goal = session.execute(select(Goal).where(
                Goal.id == row.goal_id, Goal.user_id == self._user_id,
            )).scalar_one_or_none() if row.goal_id is not None else None
            if row.goal_id is not None and goal is None:
                raise ProviderError("The goal does not exist.")
            messages = session.execute(select(AgentMessage).where(
                AgentMessage.session_id == row.id,
            ).order_by(AgentMessage.sequence_no.desc()).limit(HISTORY_LIMIT)).scalars().all()
            if not messages or messages[0].public_id != message_id or messages[0].role != "USER":
                raise ProviderError("Only the latest user message can be answered.")
            history = [{"role": m.role.lower(), "content": m.content} for m in list(reversed(messages))[:-1]
                       if m.role == "USER" or (m.role == "ASSISTANT" and (m.payload or {}).get("generatedByServer"))]
            user = session.get(User, row.user_id)
            if user is None:
                raise ProviderError("The agent session does not exist.")
            context = build_chat_context(session, user, goal, self.scope["app"].state.settings.due_soon_days)
            config = runtime_settings(self.scope["app"].state.settings, session)
            # Match HTTP POST .../reply deterministic key so WS->HTTP fallback replays cleanly.
            key = str(uuid5(NAMESPACE_URL, f"goalroute-chat:{self.session_id}:{message_id}"))
            prior = session.execute(select(AgentMessage).where(
                AgentMessage.session_id == row.id, AgentMessage.idempotency_key == key,
            )).scalar_one_or_none()
            if prior is not None:
                raise ProviderError("该消息已生成回复，请刷新查看。")
            self._persist = {"session_pk": row.id, "message_id": message_id, "key": key,
                             "source_revision": goal.revision if goal is not None else None,
                             "context": context, "config": config}
            return {"history": history, "user_text": messages[0].content, "context": context, "config": config}

    async def run_events(self, run_input: RunAgentInput) -> AsyncIterator[Event]:
        # The adapter emits the run lifecycle itself (RUN_STARTED / RUN_FINISHED / RUN_ERROR).
        try:
            prepared = await self._prepare(run_input)
        except (ProviderError, ValueError) as exc:
            yield RunErrorEvent(type=EventType.RUN_ERROR, message=str(exc))
            return
        # The agent's prompt is clock + goal snapshot + the user's words (see chat.build_prompt);
        # the client only ever sees its own plain text, so the snapshot is injected here.
        if run_input.messages and isinstance(run_input.messages[-1].content, str):
            run_input.messages[-1].content = build_prompt(prepared["context"], prepared["user_text"])
        self._safe_error = None
        self._snapshot = ChatSnapshot(context=prepared["context"])
        adapter = AGUIAdapter(agent=agent, run_input=run_input)
        terminal = False
        try:
            async for event in adapter.run_stream(
                message_history=history_to_messages(prepared["history"]), deps=self._snapshot,
                model=resolve_model(prepared["config"]), model_settings=MODEL_SETTINGS,
                usage_limits=USAGE_LIMITS, timeout=prepared["config"].model_timeout_seconds,
                on_complete=self.on_run_complete,
            ):
                if event.type == EventType.RUN_ERROR:
                    # AGUIEventStream.on_error converts uncaught exceptions into str(exc);
                    # never forward raw upstream/SQL/provider strings to the browser.
                    if not self._safe_error:
                        logger.warning(
                            "ag-ui stream emitted redacted run error",
                            extra={"sessionId": self.session_id},
                        )
                    safe_msg = self._safe_error or SAFE_WS_ERROR
                    yield RunErrorEvent(type=EventType.RUN_ERROR, message=safe_msg)
                    terminal = True
                    continue
                yield cast(Event, event)
                terminal = terminal or event.type in (EventType.RUN_FINISHED, EventType.RUN_ERROR)
        except UsageLimitExceeded:
            message = "聊天工具调用超过限制。"
        except ProviderError as exc:
            message = str(exc)
        except Exception as exc:  # noqa: BLE001 - surfaced to the client as redacted RUN_ERROR
            logger.warning(
                "ag-ui run failed: %s",
                type(exc).__name__,
                extra={"sessionId": self.session_id},
            )
            message = SAFE_WS_ERROR
        else:
            if not terminal:
                yield RunFinishedEvent(type=EventType.RUN_FINISHED, thread_id=run_input.thread_id, run_id=run_input.run_id)
            return
        if not terminal:
            yield RunErrorEvent(type=EventType.RUN_ERROR, message=message)


def build_consumer() -> Any:
    """A dedicated-route consumer: connecting subscribes the session topic from the URL."""
    consumer = GoalRouteAgUiTopic.as_consumer()
    consumer.authenticator_class = GoalRouteAuthenticator
    consumer.send_completion = False
    return consumer
