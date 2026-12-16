"""memmy 存储协议复制件：DTO 校验、事件类型与默认内存后端。"""

from __future__ import annotations

from datetime import UTC, datetime

import pytest
from pydantic import ValidationError

from app.services.memory.storage_protocol import (
    CORE_EVENTS,
    CoreEvent,
    MemoryStorageBackend,
    RuntimeNamespace,
    StorageBackend,
    StorageBackendFactoryOptions,
    ToolCallDTO,
    TraceDTO,
    TurnResultDTO,
    create_storage_backend,
    is_core_event_type,
)


def _turn(session_id: str = "s1", user_text: str = "你好", ts: int = 1_000) -> TurnResultDTO:
    return TurnResultDTO(
        agent="goalroute",
        session_id=session_id,
        episode_id="ep_1",
        agent_text="你好，有什么可以帮你？",
        user_text=user_text,
        tool_calls=[ToolCallDTO(name="list_tasks", input={"goal": 1}, output=[1, 2])],
        namespace=RuntimeNamespace(agent_kind="goalroute", profile_id="default"),
        ts=ts,
    )


def test_core_events_are_unique_and_validated() -> None:
    assert len(CORE_EVENTS) == len(set(CORE_EVENTS))
    assert is_core_event_type("trace.created")
    assert not is_core_event_type("trace.deleted")
    event = CoreEvent(type="trace.created", ts=1, seq=1, correlation_id="s1")
    assert event.payload == {}
    with pytest.raises(ValidationError):
        CoreEvent(type="Not An Event", ts=1, seq=1)


def test_turn_result_rejects_non_list_tool_calls() -> None:
    with pytest.raises(ValidationError):
        TurnResultDTO(agent="a", session_id="s", episode_id="e", agent_text="x", ts=1, tool_calls="no")  # type: ignore[arg-type]


def test_memory_backend_satisfies_protocol_and_writes_trace() -> None:
    backend = create_storage_backend(StorageBackendFactoryOptions())
    assert isinstance(backend, StorageBackend)
    assert backend.id == "memory-local" and backend.kind == "memory" and backend.mode == "local"
    caps = backend.capabilities()
    assert caps.change_log and caps.idempotency and caps.vector == "none"

    trace = backend.append_turn(_turn())
    assert isinstance(trace, TraceDTO)
    assert trace.id == "tr_1" and trace.turn_id == 1_000
    assert trace.owner_agent_kind == "goalroute" and trace.owner_profile_id == "default"
    assert trace.tool_calls[0].name == "list_tasks"

    backend.append_turn(_turn(session_id="s2", ts=2_000))
    assert [t.session_id for t in backend.list_traces()] == ["s1", "s2"]
    assert len(backend.list_traces("s2")) == 1
    hits = backend.search("你好")
    assert len(hits) == 4 and hits[0].score is not None and hits[0].score > 0
    backend.close()


def test_factory_rejects_unsupported_backend() -> None:
    with pytest.raises(ValueError, match="postgresql"):
        create_storage_backend(StorageBackendFactoryOptions(backend="postgresql"))


def test_dto_serializes_to_json_friendly_dict() -> None:
    now = int(datetime.now(UTC).timestamp() * 1000)
    data = _turn(ts=now).model_dump(mode="json", exclude_none=True)
    assert data["ts"] == now
    assert data["namespace"] == {"agent_kind": "goalroute", "profile_id": "default"}
    assert set(data) == {
        "agent",
        "session_id",
        "episode_id",
        "namespace",
        "agent_text",
        "tool_calls",
        "ts",
        "user_text",
    }


def test_memory_backend_modes() -> None:
    assert MemoryStorageBackend(mode="cloud").mode == "cloud"
    assert MemoryStorageBackend().capabilities().backend_id == "memory-local"
