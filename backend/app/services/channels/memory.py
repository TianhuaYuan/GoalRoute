# Copied from Timeflys2018/zeyi (MIT)，src/zeyi/storage/memory/sqlite.py（``_SCHEMA_SQL_STATEMENTS`` 中 facts / facts_fts 的 FTS5
#   external-content 表与 ai / ad / au 三个同步触发器；``_search_table_sync`` 的 LIKE 回退 + ``MATCH ? ORDER BY f.rank`` 查询；
#   ``search`` 的 ``use_like = len(query) < fts_min_query_chars``（默认 3））、
#   src/zeyi/storage/memory/jieba_tokenizer.py（``build_safe_match_query``：jieba 分词、去停用词、双引号包裹后 OR 连接）与
#   src/zeyi/storage/memory/stop_words.py（``CHINESE_STOP_WORDS``）。
# 然后按 GoalRoute 适配：apsw 自定义 tokenizer 不是标准库能力，改为“入库前用 Python 分词后写入 FTS5（unicode61）”，
#   查询用同一分词器生成 MATCH 串；jieba 为可选依赖，缺失时回退到中文双字 bigram + 英数单词切分。
"""通道会话记忆检索：SQLite FTS5 + 中文分词（jieba 可选）。"""

from __future__ import annotations

import re
import sqlite3
import time
import uuid
from pathlib import Path
from typing import Any

FTS_MIN_QUERY_CHARS = 3

# Copied from zeyi stop_words.py（原样保留前 120 个高频停用词）。
CHINESE_STOP_WORDS: frozenset[str] = frozenset({
    "我", "你", "他", "她", "它", "们", "自己", "什么", "哪", "谁", "这", "那", "这些", "那些", "这个", "那个", "哪个", "哪些", "某",
    "的", "了", "吗", "呢", "吧", "呀", "啊", "哦", "嘛", "么", "啦", "呗", "哟", "哈", "嗯", "呀", "噢", "唉", "哎", "嗨",
    "是", "在", "有", "和", "与", "或", "但", "而", "及", "以及", "或者", "还是", "因为", "所以", "如果", "那么", "虽然", "然而",
    "不", "没", "没有", "很", "非常", "挺", "太", "更", "最", " just", "也", "都", "又", "再", "就", "才", "只", "还", "已经",
    "一个", "一些", "一点", "这个", "那个", "时候", "现在", "之前", "以后", "然后", "接着", "于是", "其实", "确实", "当然",
})

_WORD_RE = re.compile(r"[A-Za-z0-9_]+")
_CJK_RE = re.compile(r"[\u3400-\u9fff]+")

_jieba: Any = None
try:  # pragma: no cover - 取决于运行环境是否安装 jieba
    import jieba as _jieba_mod

    _jieba_mod.setLogLevel(40)
    _jieba = _jieba_mod
except Exception:  # noqa: BLE001 - jieba 缺失时回退
    _jieba = None


def tokenize(text: str) -> list[str]:
    """与 zeyi ``jieba_tokenizer`` 对齐：分词、去空白、小写、去停用词。"""
    tokens: list[str] = []
    if _jieba is not None:
        raw = list(_jieba.cut_for_search(text))
    else:
        raw = _WORD_RE.findall(text)
        for run in _CJK_RE.findall(text):
            if len(run) == 1:
                raw.append(run)
            raw.extend(run[i : i + 2] for i in range(len(run) - 1))
    for word in raw:
        stripped = word.strip().lower()
        if stripped and stripped not in CHINESE_STOP_WORDS:
            tokens.append(stripped)
    return tokens


def build_safe_match_query(query: str) -> str | None:
    """Copied from zeyi ``build_safe_match_query``：每个词用双引号包裹（内部引号加倍），OR 连接。"""
    tokens = []
    if _jieba is not None:
        words = list(_jieba.cut(query, cut_all=False))
    else:
        words = tokenize(query)
    for word in words:
        word = word.strip()
        if not word or word.lower() in CHINESE_STOP_WORDS:
            continue
        escaped = word.replace('"', '""')
        tokens.append(f'"{escaped}"')
    if not tokens:
        return None
    return " OR ".join(tokens)


SCHEMA_SQL = [
    """CREATE TABLE IF NOT EXISTS facts (
        id TEXT PRIMARY KEY,
        session_key TEXT NOT NULL,
        type TEXT NOT NULL,
        content TEXT NOT NULL,
        source_session_id TEXT,
        created_at REAL NOT NULL,
        updated_at REAL NOT NULL
    )""",
    "CREATE INDEX IF NOT EXISTS idx_facts_type ON facts(type)",
    "CREATE INDEX IF NOT EXISTS idx_facts_session ON facts(session_key)",
    """CREATE VIRTUAL TABLE IF NOT EXISTS facts_fts USING fts5(
        content_tokens,
        content=facts,
        content_rowid=rowid,
        tokenize='unicode61'
    )""",
    """CREATE TRIGGER IF NOT EXISTS facts_ai AFTER INSERT ON facts BEGIN
        INSERT INTO facts_fts(rowid, content_tokens) VALUES (new.rowid, new.content);
    END""",
    """CREATE TRIGGER IF NOT EXISTS facts_ad AFTER DELETE ON facts BEGIN
        INSERT INTO facts_fts(facts_fts, rowid, content_tokens) VALUES('delete', old.rowid, old.content);
    END""",
    """CREATE TRIGGER IF NOT EXISTS facts_au AFTER UPDATE ON facts BEGIN
        INSERT INTO facts_fts(facts_fts, rowid, content_tokens) VALUES('delete', old.rowid, old.content);
        INSERT INTO facts_fts(rowid, content_tokens) VALUES (new.rowid, new.content);
    END""",
]


class ChannelMemory:
    """通道会话记忆（Copied from zeyi ``SqliteMemoryBackend`` 的 facts 部分）。"""

    def __init__(self, path: str | Path = ":memory:", *, fts_min_query_chars: int = FTS_MIN_QUERY_CHARS) -> None:
        self._fts_min_query_chars = fts_min_query_chars
        self._conn = sqlite3.connect(path)
        self._conn.row_factory = sqlite3.Row
        for statement in SCHEMA_SQL:
            self._conn.execute(statement)
        self._conn.commit()

    def close(self) -> None:
        self._conn.close()

    def store(self, *, session_key: str, content: str, type_: str = "note", source_session_id: str | None = None,
              fact_id: str | None = None) -> str:
        """写入一条事实；``content`` 列保存分词后的文本，供 FTS5 unicode61 索引。"""
        fact_id = fact_id or f"fact-{uuid.uuid4().hex[:12]}"
        now = time.time()
        tokens = " ".join(tokenize(content))
        self._conn.execute(
            "INSERT OR REPLACE INTO facts(id, session_key, type, content, source_session_id, created_at, updated_at) "
            "VALUES (?, ?, ?, ?, ?, ?, ?)",
            (fact_id, session_key, type_, tokens, source_session_id, now, now),
        )
        self._conn.commit()
        return fact_id

    def search(self, session_key: str, query: str, *, limit: int = 10) -> list[dict[str, object]]:
        """Copied from zeyi ``search`` / ``_search_table_sync``：短查询走 LIKE，否则 FTS5 MATCH 按 rank 排序。"""
        use_like = len(query) < self._fts_min_query_chars
        if use_like:
            # content 列保存的是分词文本；短查询对每个词元分别 LIKE，避免分词空格导致漏匹配。
            tokens = tokenize(query) or [query.strip().lower()]
            clauses = " AND ".join("content LIKE ?" for _ in tokens)
            rows = self._conn.execute(
                f"SELECT * FROM facts WHERE session_key = ? AND {clauses} ORDER BY updated_at DESC LIMIT ?",
                (session_key, *[f"%{tok}%" for tok in tokens], limit),
            ).fetchall()
        else:
            match_query = build_safe_match_query(query)
            if match_query is None:
                return []
            rows = self._conn.execute(
                "SELECT t.*, f.rank AS _score FROM facts t "
                "JOIN facts_fts f ON t.rowid = f.rowid "
                "WHERE facts_fts MATCH ? AND t.session_key = ? ORDER BY f.rank LIMIT ?",
                (match_query, session_key, limit),
            ).fetchall()
        return [dict(row) for row in rows]

    def count(self, session_key: str) -> int:
        row = self._conn.execute("SELECT COUNT(*) AS n FROM facts WHERE session_key = ?", (session_key,)).fetchone()
        return int(row["n"]) if row else 0


__all__ = [
    "CHINESE_STOP_WORDS",
    "FTS_MIN_QUERY_CHARS",
    "SCHEMA_SQL",
    "ChannelMemory",
    "build_safe_match_query",
    "tokenize",
]
