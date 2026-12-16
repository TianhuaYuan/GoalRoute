# Copied from MukundaKatta/hermes-agentmemory (MIT)，agentmemory_py.py 与 __init__.py（AgentMemoryProvider），然后按 GoalRoute 适配。
"""情景记忆：拉取式回忆、真实删除、可审计 trace 与检索质量漂移检测。

来源：hermes-agentmemory 的 `agentmemory_py.py`（EpisodicStore / OnDemandSummarizer /
MemoryDriftWatcher）与 `__init__.py`（AgentMemoryProvider 的 prefetch / sync_turn /
handle_tool_call / _write_trace）。适配点：

1. 去掉 Hermes 插件基类与 anthropic 依赖：LLM 仍以 ``Callable[[str], str]`` 注入，缺省不总结。
2. trace 路径由调用方在构造时传入（``trace_path``），不再读 ``$HERMES_HOME`` 环境变量。
3. 分词补充 CJK 二元组：原实现只保留 ``[a-z0-9]``，中文事件会被切成空集，关键词召回恒为 0。
4. 文案改为中文。

设计规则（与上游一致）：
  1. 没有后台任务。
  2. 删除是真实删除，不留墓碑。
  3. 只拉不推：智能体显式调用 recall。
  4. 每次召回都写 trace，用户可以审计哪些事件进入了提示词。
  5. 自带 LLM（函数注入）。
  6. 核心零第三方运行时依赖。
"""

from __future__ import annotations

import json
import math
import re
import threading
import time
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Callable, List, Optional


@dataclass
class EpisodicEvent:
    id: str
    session_id: str
    ts: int  # 毫秒
    kind: str
    text: str
    meta: Optional[dict[str, Any]] = None
    embedding: Optional[list[float]] = None
    score: Optional[float] = None  # 仅由 retrieve() 填充


# --------------------------- EpisodicStore ---------------------------


class EpisodicStore:
    """内存情景存储：只追加 + 真实删除。"""

    def __init__(self, embedder: Optional[Callable[[str], list[float]]] = None):
        self.embedder = embedder
        self._events: list[EpisodicEvent] = []
        self._next_id = 1

    def append(
        self,
        session_id: str,
        kind: str,
        text: str,
        ts: Optional[int] = None,
        meta: Optional[dict[str, Any]] = None,
    ) -> EpisodicEvent:
        eid = f"e_{self._next_id}"
        self._next_id += 1
        embedding = self.embedder(text) if self.embedder else None
        ev = EpisodicEvent(
            id=eid,
            session_id=session_id,
            ts=ts if ts is not None else int(time.time() * 1000),
            kind=kind,
            text=text,
            meta=meta,
            embedding=embedding,
        )
        self._events.append(ev)
        return ev

    def retrieve(
        self,
        query: str,
        session_id: Optional[str] = None,
        since_ts: Optional[int] = None,
        until_ts: Optional[int] = None,
        kind: Optional[str] = None,
        top_k: int = 5,
    ) -> list[EpisodicEvent]:
        candidates = [
            e
            for e in self._events
            if (session_id is None or e.session_id == session_id)
            and (since_ts is None or e.ts >= since_ts)
            and (until_ts is None or e.ts <= until_ts)
            and (kind is None or e.kind == kind)
        ]
        if self.embedder and candidates and candidates[0].embedding is not None:
            qv = self.embedder(query)
            for e in candidates:
                e.score = _cosine(qv, e.embedding or [])
        else:
            qw = _tokenize(query)
            for e in candidates:
                e.score = _keyword_overlap(qw, _tokenize(e.text))
        candidates.sort(key=lambda e: e.score or 0, reverse=True)
        return candidates[:top_k]

    def get(self, eid: str) -> Optional[EpisodicEvent]:
        return next((e for e in self._events if e.id == eid), None)

    def list(self, **filters: Any) -> List[EpisodicEvent]:
        """按 session_id / since_ts / until_ts / kind 过滤；值为 None 的条件忽略。"""
        predicates: dict[str, Callable[[EpisodicEvent, Any], bool]] = {
            "session_id": lambda e, v: e.session_id == v,
            "since_ts": lambda e, v: e.ts >= v,
            "until_ts": lambda e, v: e.ts <= v,
            "kind": lambda e, v: e.kind == v,
        }
        unknown = set(filters) - set(predicates)
        if unknown:
            raise ValueError(f"EpisodicStore.list: 未知过滤条件 {sorted(unknown)}")
        return [
            e
            for e in self._events
            if all(predicates[k](e, v) for k, v in filters.items() if v is not None)
        ]

    def delete_event(self, eid: str) -> bool:
        before = len(self._events)
        self._events = [e for e in self._events if e.id != eid]
        return len(self._events) < before

    def delete_session(self, session_id: str) -> int:
        before = len(self._events)
        self._events = [e for e in self._events if e.session_id != session_id]
        return before - len(self._events)

    def delete_older_than(self, older_than_ts: int) -> int:
        before = len(self._events)
        self._events = [e for e in self._events if e.ts >= older_than_ts]
        return before - len(self._events)

    @property
    def size(self) -> int:
        return len(self._events)

    def sessions(self) -> List[str]:
        return sorted({e.session_id for e in self._events})


# --------------------------- OnDemandSummarizer ---------------------------


_DEFAULT_SYSTEM = """你正在为即将开始的新会话总结过去的智能体交互记录。
目标：产出一段简短、忠实的摘要，供智能体作为上下文使用。
规则：
- 严格基于事件内容，不要编造事实。
- 优先写具体信息（名称、决定、数字），少写泛泛的印象。
- 事件之间有冲突时，指出冲突而不是自行裁决。
- 用平实的语言，不要含糊其辞。除非事件本身是列表，否则不要用列表。
- 不要超过 maxTokens 预算。"""


@dataclass
class SummaryResult:
    summary: str
    trace: dict[str, Any]  # event_ids, max_tokens, intent, prompt


class OnDemandSummarizer:
    """拉取式上下文构建器，LLM 由调用方注入。"""

    def __init__(
        self,
        llm: Callable[[str], str],
        max_tokens: int = 300,
        system_prompt: Optional[str] = None,
    ):
        if not callable(llm):
            raise ValueError("OnDemandSummarizer：`llm` 必须可调用（str -> str）。")
        self.llm = llm
        self.max_tokens = max_tokens
        self.system_prompt = system_prompt or _DEFAULT_SYSTEM

    def summarize(self, events: list[EpisodicEvent], intent: str) -> SummaryResult:
        if not events:
            return SummaryResult(
                summary="",
                trace={
                    "event_ids": [],
                    "max_tokens": self.max_tokens,
                    "intent": intent,
                    "prompt": "",
                },
            )
        prompt = self._build_prompt(events, intent)
        summary = (self.llm(prompt) or "").strip()
        return SummaryResult(
            summary=summary,
            trace={
                "event_ids": [e.id for e in events],
                "max_tokens": self.max_tokens,
                "intent": intent,
                "prompt": prompt,
            },
        )

    def _build_prompt(self, events: list[EpisodicEvent], intent: str) -> str:
        block = "\n".join(
            f"[{i + 1}] ({e.kind} @ ts={e.ts}) {e.text}" for i, e in enumerate(events)
        )
        return "\n".join(
            [
                self.system_prompt,
                "",
                f"MAX_TOKENS: {self.max_tokens}",
                "",
                f"INTENT FOR UPCOMING SESSION: {intent}",
                "",
                "EVENTS (most-relevant first):",
                block,
                "",
                "SUMMARY:",
            ]
        )


# --------------------------- MemoryDriftWatcher ---------------------------


@dataclass
class _DriftSample:
    ts: int
    scores: list[float]


@dataclass
class DriftState:
    """漂移检测结果；``alert`` 为 True 表示最近召回质量相对基线下跌超过阈值。"""

    samples: int
    mean_recent: float
    mean_baseline: float
    drop_fraction: float
    alert: bool
    reason: str

    def as_dict(self) -> dict[str, Any]:
        return {
            "samples": self.samples,
            "mean_recent": self.mean_recent,
            "mean_baseline": self.mean_baseline,
            "drop_fraction": self.drop_fraction,
            "alert": self.alert,
            "reason": self.reason,
        }


class MemoryDriftWatcher:
    """滚动窗口的检索质量下跌检测器。"""

    def __init__(self, window_size: int = 20, drop_threshold: float = 0.15):
        self.window_size = window_size
        self.drop_threshold = drop_threshold
        self._samples: list[_DriftSample] = []

    def record(self, ts: int, scores: list[float]) -> None:
        self._samples.append(_DriftSample(ts=ts, scores=scores))
        if len(self._samples) > self.window_size:
            self._samples.pop(0)

    def state(self) -> DriftState:
        n = len(self._samples)
        if n < 4:
            return DriftState(
                samples=n,
                mean_recent=0,
                mean_baseline=0,
                drop_fraction=0,
                alert=False,
                reason="样本不足，暂无法判断",
            )
        half = n // 2
        baseline = self._samples[:half]
        recent = self._samples[half:]
        mb = _mean([_mean(s.scores) for s in baseline])
        mr = _mean([_mean(s.scores) for s in recent])
        df = (mb - mr) / mb if mb > 0 else 0
        alert = df >= self.drop_threshold
        return DriftState(
            samples=n,
            mean_recent=mr,
            mean_baseline=mb,
            drop_fraction=df,
            alert=alert,
            reason=(
                f"平均召回得分较基线下跌 {df * 100:.1f}%"
                if alert
                else "召回质量稳定"
            ),
        )

    def reset(self) -> None:
        self._samples = []


# --------------------------- EpisodicMemory ---------------------------


@dataclass
class RecallResult:
    """一次 recall 的完整结果：摘要、命中的事件 id、漂移快照。"""

    summary: str
    event_ids: list[str]
    events: list[EpisodicEvent] = field(default_factory=list)
    drift: dict[str, Any] = field(default_factory=dict)


class EpisodicMemory:
    """面向 GoalRoute 的情景记忆门面：remember / recall / forget / drift。

    对应上游 AgentMemoryProvider 的 sync_turn / prefetch / handle_tool_call，
    去掉了 Hermes 生命周期钩子与配置读写。
    """

    def __init__(
        self,
        store: Optional[EpisodicStore] = None,
        summarizer: Optional[OnDemandSummarizer] = None,
        trace_path: Optional[Path | str] = None,
        top_k: int = 5,
        drift_watcher: Optional[MemoryDriftWatcher] = None,
    ):
        self._store = store or EpisodicStore()
        self._summarizer = summarizer
        self._trace_path = Path(trace_path) if trace_path is not None else None
        self._trace_lock = threading.Lock()
        self._top_k = top_k
        self._watcher = drift_watcher or MemoryDriftWatcher()

    @property
    def store(self) -> EpisodicStore:
        return self._store

    @property
    def trace_path(self) -> Optional[Path]:
        return self._trace_path

    @property
    def top_k(self) -> int:
        return self._top_k

    def system_prompt_block(self) -> str:
        return (
            "你可以使用情景记忆（拉取式）：\n"
            "- 以往会话中的事件可以按需总结进上下文；\n"
            "- 用户可以审计并删除每一条事件；\n"
            "- 任何进入提示词的记忆都会留下 trace 记录。\n"
        )

    # -- 写入 ------------------------------------------------------------------

    def remember(
        self,
        session_id: str,
        user_content: str = "",
        assistant_content: str = "",
        *,
        ts: Optional[int] = None,
        meta: Optional[dict[str, Any]] = None,
    ) -> list[EpisodicEvent]:
        """记录一轮对话（上游 sync_turn）。空内容不会写入。"""
        events: list[EpisodicEvent] = []
        if user_content:
            events.append(self._store.append(session_id, "user", user_content, ts=ts, meta=meta))
        if assistant_content:
            events.append(
                self._store.append(session_id, "assistant", assistant_content, ts=ts, meta=meta)
            )
        return events

    # -- 读取 ------------------------------------------------------------------

    def recall(self, query: str, *, session_id: Optional[str] = None, top_k: Optional[int] = None,
               write_trace: bool = True) -> RecallResult:
        """按意图召回最相关的事件（上游 prefetch / agentmemory_recall）。

        没有注入 summarizer 时只返回事件与 id，不产生摘要；每次召回都会把命中得分
        记入漂移窗口，并在 ``trace_path`` 存在时追加一行 JSON。
        """
        candidates = self._store.retrieve(query, session_id=session_id, top_k=top_k or self._top_k)
        # 关键词模式下 0 分事件与查询毫无重叠，不算命中（上游会原样返回）
        events = [e for e in candidates if (e.score or 0.0) > 0]
        now = int(time.time() * 1000)
        self._watcher.record(now, [e.score or 0.0 for e in events])
        if not events or not self._summarizer:
            result = RecallResult(summary="", event_ids=[e.id for e in events], events=events)
        else:
            summary = self._summarizer.summarize(events, intent=query)
            result = RecallResult(
                summary=summary.summary,
                event_ids=summary.trace["event_ids"],
                events=events,
            )
        result.drift = self._watcher.state().as_dict()
        if write_trace:
            self._write_trace(
                {
                    "ts": now,
                    "session_id": session_id,
                    "intent": query,
                    "event_ids": result.event_ids,
                    "summary": result.summary,
                    "drift": result.drift,
                }
            )
        return result

    def drift(self) -> DriftState:
        """当前检索质量漂移状态（上游 agentmemory_drift）。"""
        return self._watcher.state()

    # -- 删除 ------------------------------------------------------------------

    def forget(self, *, session_id: Optional[str] = None, event_id: Optional[str] = None) -> int:
        """真实删除：按会话或事件 id，返回删除条数，不留墓碑。"""
        removed = 0
        if session_id:
            removed += self._store.delete_session(session_id)
        if event_id:
            removed += 1 if self._store.delete_event(event_id) else 0
        return removed

    # -- 内部 ------------------------------------------------------------------

    def _write_trace(self, record: dict[str, Any]) -> None:
        if not self._trace_path:
            return
        try:
            self._trace_path.parent.mkdir(parents=True, exist_ok=True)
            with self._trace_lock:
                with open(self._trace_path, "a", encoding="utf-8") as f:
                    f.write(json.dumps(record, ensure_ascii=False) + "\n")
        except OSError:
            # 与上游一致：trace 写入失败不影响召回
            return


# --------------------------- helpers ---------------------------


def _cosine(a: list[float], b: list[float]) -> float:
    if len(a) != len(b):
        raise ValueError(f"cosine: length mismatch ({len(a)} vs {len(b)})")
    dot = sum(x * y for x, y in zip(a, b))
    na = math.sqrt(sum(x * x for x in a))
    nb = math.sqrt(sum(y * y for y in b))
    return dot / (na * nb) if na and nb else 0.0


_CJK_RUN = re.compile(r"[\u3400-\u4dbf\u4e00-\u9fff]+")
_WORD = re.compile(r"[a-z0-9]+")


def _tokenize(s: str) -> list[str]:
    """英文/数字按词切分；中文按相邻两字二元组切分（单字串保留单字）。"""
    lowered = s.lower()
    tokens = _WORD.findall(lowered)
    for run in _CJK_RUN.findall(lowered):
        if len(run) == 1:
            tokens.append(run)
        tokens.extend(run[i : i + 2] for i in range(len(run) - 1))
    return tokens


def _keyword_overlap(qw: list[str], cw: list[str]) -> float:
    if not qw:
        return 0.0
    cs = set(cw)
    return sum(1 for w in qw if w in cs) / len(qw)


def _mean(xs: list[float]) -> float:
    return sum(xs) / len(xs) if xs else 0.0
