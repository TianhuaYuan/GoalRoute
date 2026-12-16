# Copied from MemTensor/memmy-agent (MIT)，Memory/src/storage/backend.ts 与 Memory/agent-contract/{dto,events}.ts，然后按 GoalRoute 适配。
"""多端共享个人记忆中枢的存储协议接口（TypeScript → Python）。

来源映射：

- ``Memory/src/storage/backend.ts`` → ``StorageBackendKind`` / ``StorageMode`` /
  ``StorageBackendCapabilities`` / ``StorageBackend``（Protocol）/ ``create_storage_backend``
- ``Memory/agent-contract/events.ts`` → ``CORE_EVENTS`` / ``CoreEvent`` / ``is_core_event_type``
- ``Memory/agent-contract/dto.ts`` → ``ToolCallDTO`` / ``TurnInputDTO`` / ``TurnResultDTO`` /
  ``TraceDTO``（只保留跨端传输所需字段，去掉 MemOS 打分字段）

适配点：

1. TS ``interface`` 改为 Pydantic v2 模型（与 GoalRoute 技术栈一致），时间统一为毫秒时间戳。
2. 上游的 SQLite / openmem-cloud REST 后端依赖 Node 生态，这里不复制实现；提供
   ``MemoryStorageBackend``（把 ``EpisodicStore`` 适配为同一协议）作为默认实现，
   SQLAlchemy / PostgreSQL 实现可在接入时按同一 Protocol 落地。
3. ``agent`` 字段改为 ``Literal`` 风格的字符串常量，保留 ``namespace``（运行时命名空间）。
4. 文案中文。
"""

from __future__ import annotations

from collections.abc import Sequence
from typing import Any, Literal, Optional, Protocol, runtime_checkable

from pydantic import BaseModel, Field

from app.services.memory.episodic import EpisodicEvent, EpisodicStore

# ─── 标识符 ───────────────────────────────────────────────────────────────────

AgentKind = str
SessionId = str
EpisodeId = str
TraceId = str
EpochMs = int

# ─── 后端类型 ─────────────────────────────────────────────────────────────────

StorageBackendKind = Literal["memory", "sqlite", "postgresql"]
StorageMode = Literal["local", "cloud", "dev"]


class StorageBackendCapabilities(BaseModel):
    """后端能力声明：调用方据此决定是否可用全文检索、向量、变更日志等特性。"""

    backend_id: Literal["memory-local", "sqlite-local", "postgresql-local", "remote"]
    backend: StorageBackendKind
    mode: StorageMode
    schema_version: str = "0"
    full_text: Literal["fts5", "tsvector", "remote", "none"] = "none"
    vector: Literal["sidecar", "native", "remote", "none"] = "none"
    change_log: bool = False
    idempotency: bool = False
    jobs: bool = False
    import_export: bool = False


@runtime_checkable
class StorageBackend(Protocol):
    """存储后端协议（上游 ``StorageBackend`` 接口）。"""

    id: str
    kind: StorageBackendKind
    mode: StorageMode

    def capabilities(self) -> StorageBackendCapabilities: ...

    def append_turn(self, result: TurnResultDTO) -> TraceDTO: ...

    def list_traces(self, session_id: Optional[SessionId] = None) -> list[TraceDTO]: ...

    def close(self) -> None: ...


class StorageBackendFactoryOptions(BaseModel):
    mode: StorageMode = "local"
    backend: StorageBackendKind = "memory"
    sqlite_path: Optional[str] = None
    endpoint: Optional[str] = None
    token: Optional[str] = None
    schema_version: str = "0"


# ─── 事件 ─────────────────────────────────────────────────────────────────────

CORE_EVENTS: tuple[str, ...] = (
    # 会话 / 片段
    "session.opened",
    "session.closed",
    "episode.opened",
    "episode.closed",
    # L1 trace
    "trace.created",
    "trace.value_updated",
    "trace.priority_decayed",
    # 反馈
    "feedback.received",
    "feedback.classified",
    "reward.computed",
    # 检索
    "retrieval.triggered",
    "retrieval.tier1.hit",
    "retrieval.tier2.hit",
    "retrieval.tier3.hit",
    "retrieval.empty",
    # 系统
    "system.started",
    "system.shutdown",
    "system.error",
    "system.config_changed",
)


def is_core_event_type(s: str) -> bool:
    return s in CORE_EVENTS


class CoreEvent(BaseModel):
    """统一事件信封：SSE 客户端无需先判 type 即可解析。"""

    type: str = Field(pattern=r"^[a-z0-9_]+\.[a-z0-9_]+$")
    ts: EpochMs
    seq: int
    correlation_id: Optional[str] = None
    payload: dict[str, Any] = Field(default_factory=dict)


# ─── 跨端传输对象（DTO）──────────────────────────────────────────────────────


class RuntimeNamespace(BaseModel):
    """运行时命名空间：哪个 Agent、哪个配置、哪个工作区、哪个会话。"""

    agent_kind: AgentKind
    profile_id: str
    profile_label: Optional[str] = None
    workspace_id: Optional[str] = None
    workspace_path: Optional[str] = None
    session_key: Optional[str] = None


class ToolCallDTO(BaseModel):
    name: str
    input: Any = None
    output: Any = None
    error_code: Optional[str] = None
    tool_call_id: Optional[str] = None
    started_at: Optional[EpochMs] = None
    ended_at: Optional[EpochMs] = None
    thinking_before: Optional[str] = None
    assistant_text_before: Optional[str] = None


class TurnInputDTO(BaseModel):
    """一轮对话的输入（适配器 → 核心的捕获请求）。"""

    agent: AgentKind
    session_id: SessionId
    namespace: Optional[RuntimeNamespace] = None
    turn_key: Optional[str] = None
    episode_id: Optional[EpisodeId] = None
    user_text: str
    context_hints: Optional[dict[str, Any]] = None
    ts: EpochMs
    deadline_at: Optional[EpochMs] = None


class TurnResultDTO(BaseModel):
    """一轮对话的输出（核心写回存储的一行 trace 来源）。"""

    agent: AgentKind
    session_id: SessionId
    episode_id: EpisodeId
    namespace: Optional[RuntimeNamespace] = None
    agent_text: str
    agent_thinking: Optional[str] = None
    tool_calls: list[ToolCallDTO] = Field(default_factory=list)
    context_hints: Optional[dict[str, Any]] = None
    reflection: Optional[str] = None
    ts: EpochMs
    user_text: str = ""


class TraceDTO(BaseModel):
    """一条记忆 trace（上游 ``TraceDTO`` 的精简版，不含 V/α/R 打分字段）。"""

    id: TraceId
    episode_id: EpisodeId
    session_id: SessionId
    ts: EpochMs
    user_text: str
    agent_text: str
    summary: Optional[str] = None
    tags: list[str] = Field(default_factory=list)
    tool_calls: list[ToolCallDTO] = Field(default_factory=list)
    agent_thinking: Optional[str] = None
    turn_id: EpochMs
    owner_agent_kind: Optional[AgentKind] = None
    owner_profile_id: Optional[str] = None


# ─── 默认实现：把 EpisodicStore 适配为 StorageBackend ─────────────────────────


class MemoryStorageBackend:
    """进程内后端：每个 turn 写入一条 user + 一条 assistant 情景事件，并保留 TraceDTO。"""

    id = "memory-local"
    kind: StorageBackendKind = "memory"
    mode: StorageMode

    def __init__(self, store: Optional[EpisodicStore] = None, mode: StorageMode = "local"):
        self._store = store or EpisodicStore()
        self.mode = mode
        self._traces: dict[TraceId, TraceDTO] = {}
        self._next_trace = 1

    def capabilities(self) -> StorageBackendCapabilities:
        return StorageBackendCapabilities(
            backend_id="memory-local",
            backend="memory",
            mode=self.mode,
            change_log=True,
            idempotency=True,
            import_export=True,
        )

    def append_turn(self, result: TurnResultDTO) -> TraceDTO:
        trace_id = f"tr_{self._next_trace}"
        self._next_trace += 1
        self._store.append(result.session_id, "user", result.user_text, ts=result.ts)
        self._store.append(result.session_id, "assistant", result.agent_text, ts=result.ts)
        trace = TraceDTO(
            id=trace_id,
            episode_id=result.episode_id,
            session_id=result.session_id,
            ts=result.ts,
            user_text=result.user_text,
            agent_text=result.agent_text,
            tool_calls=result.tool_calls,
            agent_thinking=result.agent_thinking,
            turn_id=result.ts,
            owner_agent_kind=result.agent,
            owner_profile_id=result.namespace.profile_id if result.namespace else None,
        )
        self._traces[trace_id] = trace
        return trace

    def list_traces(self, session_id: Optional[SessionId] = None) -> list[TraceDTO]:
        return [t for t in self._traces.values() if session_id is None or t.session_id == session_id]

    def search(self, query: str, top_k: int = 5) -> Sequence[EpisodicEvent]:
        return self._store.retrieve(query, top_k=top_k)

    def close(self) -> None:
        return None


def create_storage_backend(options: Optional[StorageBackendFactoryOptions] = None) -> StorageBackend:
    """按配置创建后端（上游 ``createStorageBackend``）。目前只支持 ``memory``。"""
    opts = options or StorageBackendFactoryOptions()
    if opts.backend != "memory":
        raise ValueError(f"暂不支持的存储后端：{opts.backend}（请按 StorageBackend 协议接入）")
    return MemoryStorageBackend(mode=opts.mode)
