"""AG-UI over chanx WebSockets, copied from huynguyengl99/pydantic-ai-ws-agent (MIT).

``messages`` / ``store`` / ``topics`` / ``conversation_store`` are the upstream
kits; ``goalroute_topic`` binds them to the GoalRoute chat agent and its tables.
"""

from .conversation_store import ConversationStore, InMemoryConversationStore
from .goalroute_topic import (
    GoalRouteAgUiTopic,
    GoalRouteAuthenticator,
    build_consumer,
    setup_layers,
)
from .messages import AgUiCancel, AgUiCancelMessage, AgUiEventMessage, AgUiRunMessage
from .store import ActiveRunStore, InMemoryActiveRunStore, InMemoryRunEventStore, RunEventStore
from .topics import AgUiBaseTopic, AgUiRunTopic, AgUiTopic

__all__ = [
    "ActiveRunStore",
    "AgUiBaseTopic",
    "AgUiCancel",
    "AgUiCancelMessage",
    "AgUiEventMessage",
    "AgUiRunMessage",
    "AgUiRunTopic",
    "AgUiTopic",
    "ConversationStore",
    "GoalRouteAgUiTopic",
    "GoalRouteAuthenticator",
    "InMemoryActiveRunStore",
    "InMemoryConversationStore",
    "InMemoryRunEventStore",
    "RunEventStore",
    "build_consumer",
    "setup_layers",
]
