"""情景记忆（hermes-agentmemory 复制件）的行为测试：召回、真实删除、trace 与漂移。"""

from __future__ import annotations

import json
from pathlib import Path

from app.services.memory.episodic import (
    EpisodicMemory,
    EpisodicStore,
    MemoryDriftWatcher,
    OnDemandSummarizer,
    _tokenize,
)


def test_store_appends_and_filters() -> None:
    store = EpisodicStore()
    store.append("s1", "user", "我偏好 Postgres", ts=1000)
    store.append("s1", "assistant", "已记录", ts=2000)
    store.append("s2", "user", "另一个会话", ts=3000)

    assert store.size == 3
    assert store.sessions() == ["s1", "s2"]
    assert [e.id for e in store.list(session_id="s1", kind="user")] == ["e_1"]
    assert [e.id for e in store.list(since_ts=2000)] == ["e_2", "e_3"]
    assert store.get("e_2") is not None
    try:
        store.list(bogus=1)  # type: ignore[arg-type]
    except ValueError as exc:
        assert "bogus" in str(exc)
    else:
        raise AssertionError("未知过滤条件应抛 ValueError")


def test_retrieve_ranks_by_keyword_overlap_and_supports_chinese() -> None:
    store = EpisodicStore()
    store.append("s1", "user", "项目现在使用 MongoDB", ts=1000)
    store.append("s1", "user", "我偏好 Postgres 数据库", ts=2000)
    store.append("s1", "user", "today the weather is sunny", ts=3000)

    assert _tokenize("数据库 mongo") == ["mongo", "数据", "据库"]
    assert _tokenize("我") == ["我"]

    top = store.retrieve("数据库", top_k=2)
    assert [e.text for e in top] == ["我偏好 Postgres 数据库", "项目现在使用 MongoDB"]
    assert top[0].score is not None and top[0].score > 0
    assert store.retrieve("nothing matches", top_k=5)[0].score == 0.0


def test_retrieve_uses_embedder_cosine_when_available() -> None:
    def embedder(text: str) -> list[float]:
        return [1.0, 0.0] if "postgres" in text.lower() else [0.0, 1.0]

    store = EpisodicStore(embedder=embedder)
    store.append("s1", "user", "I prefer Postgres")
    store.append("s1", "user", "I like mongo")
    top = store.retrieve("postgres")
    assert top[0].text == "I prefer Postgres"
    assert top[0].score == 1.0


def test_deletes_are_real() -> None:
    store = EpisodicStore()
    store.append("s1", "user", "a", ts=1000)
    store.append("s1", "user", "b", ts=5000)
    store.append("s2", "user", "c", ts=9000)

    assert store.delete_event("e_1") is True
    assert store.delete_event("e_1") is False
    assert store.delete_older_than(5000) == 0
    assert store.delete_older_than(9000) == 1
    assert store.get("e_2") is None and store.size == 1
    assert store.delete_session("s2") == 1
    assert store.size == 0


def test_summarizer_builds_prompt_and_trace() -> None:
    summarizer = OnDemandSummarizer(llm=lambda prompt: f"STUB({len(prompt)})", max_tokens=200)
    store = EpisodicStore()
    events = [store.append("s1", "user", "hello")]
    result = summarizer.summarize(events, intent="用户说了什么")
    assert result.summary.startswith("STUB(")
    assert result.trace["event_ids"] == ["e_1"]
    assert "INTENT FOR UPCOMING SESSION: 用户说了什么" in result.trace["prompt"]
    assert summarizer.summarize([], intent="x").summary == ""
    try:
        OnDemandSummarizer(llm="not callable")  # type: ignore[arg-type]
    except ValueError:
        pass
    else:
        raise AssertionError("llm 不可调用应抛 ValueError")


def test_drift_watcher_alerts_on_quality_drop() -> None:
    watcher = MemoryDriftWatcher(window_size=8, drop_threshold=0.15)
    assert watcher.state().alert is False
    for _ in range(4):
        watcher.record(0, [0.9, 0.9])
    for _ in range(4):
        watcher.record(0, [0.3, 0.3])
    state = watcher.state()
    assert state.alert is True
    assert state.drop_fraction > 0.5
    assert "下跌" in state.reason
    watcher.reset()
    assert watcher.state().samples == 0


def test_memory_lifecycle_writes_trace_then_recalls(tmp_path: Path) -> None:
    trace = tmp_path / "memory" / "trace.jsonl"
    memory = EpisodicMemory(
        summarizer=OnDemandSummarizer(llm=lambda p: f"STUB-SUMMARY({len(p)} chars)", max_tokens=200),
        trace_path=trace,
        top_k=5,
    )
    memory.remember("session-1", "我偏好 Postgres", "已记录：你偏好 Postgres。")
    memory.remember("session-1", "项目现在改用 MongoDB", "已更新：项目使用 MongoDB。")

    result = memory.recall("项目用什么数据库？")
    assert result.summary.startswith("STUB-SUMMARY")
    assert len(result.event_ids) >= 2
    assert result.drift["samples"] == 1

    lines = trace.read_text(encoding="utf-8").strip().splitlines()
    assert len(lines) == 1
    record = json.loads(lines[0])
    assert record["intent"] == "项目用什么数据库？"
    assert record["event_ids"] == result.event_ids
    assert record["drift"]["alert"] is False


def test_recall_without_summarizer_returns_events_only(tmp_path: Path) -> None:
    memory = EpisodicMemory(trace_path=tmp_path / "t.jsonl")
    memory.remember("s", "hello world")
    result = memory.recall("hello")
    assert result.summary == "" and result.event_ids == ["e_1"]
    record = json.loads((tmp_path / "t.jsonl").read_text(encoding="utf-8"))
    assert record["summary"] == ""


def test_forget_removes_events_and_no_trace() -> None:
    memory = EpisodicMemory()
    memory.remember("s1", "secret", "ok")
    memory.remember("s2", "keep")
    assert memory.forget(event_id="e_1") == 1
    assert memory.forget(event_id="missing") == 0
    # 与查询无关键词重叠的事件不算命中（门面层过滤 0 分事件）
    assert memory.recall("secret").event_ids == []
    assert memory.recall("keep").event_ids == ["e_3"]
    assert memory.forget(session_id="s1") == 1
    assert memory.store.size == 1
    assert "情景记忆" in memory.system_prompt_block()
