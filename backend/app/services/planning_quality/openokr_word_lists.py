# Copied from open-okr/open-okr (GNU AGPL-3.0)，packages/method/src/word-lists.ts，然后按 GoalRoute 适配。
"""OKR 质量检查使用的词表与“终态句式”（原样复制，仅把 const 数组改成 tuple）。"""

import re
from collections.abc import Mapping, Sequence

QUALITY_WORD_LISTS: dict[str, tuple[str, ...]] = {
    "outputVerbs": (
        "launch", "build", "ship", "implement", "create", "deliver", "release", "complete",
        "develop", "deploy", "write", "publish", "migrate", "install", "conduct", "hold",
        "organise", "organize", "set up", "roll out", "rollout", "hire", "redesign", "finish",
        "produce", "run",
    ),
    "movementVerbs": (
        "increase", "grow", "improve", "reduce", "boost", "raise", "cut", "double", "triple",
        "maximise", "maximize", "minimise", "minimize", "decrease", "accelerate", "expand",
        "drive", "bring",
    ),
    "stateWords": (
        "become", "be the", "delight", "delighted", "loved", "trusted", "leading", "best",
        "strongest", "profitable", "sustainable", "engaged", "thriving", "world-class",
        # 2026-08-18 人工补充：§4.6 的范例 "Make mobile the way our customers prefer to reach us"
        # 若没有这些词会在 OBJ-1 上落到 "Cannot tell"。
        "prefer", "preferred", "go-to", "healthiest", "excellence", "dominant", "known for",
        "famous for", "proud",
    ),
    # "to" 于 2026-10-01 移除：每个 "from X to Y" 都含它，会让 "Increase revenue from $2M to $3M"
    # 以“带 why 的指标移动”通过 OBJ-1。
    "whyMarkers": ("so that", "in order to", "because"),
    # §4.2 列表以 "(and plurals)" 结尾；复数逐个写出而不是用规则推导。
    "activityNouns": (
        "call", "calls", "meeting", "meetings", "interview", "interviews", "demo", "demos",
        "email", "emails", "workshop", "workshops", "session", "sessions", "training",
        "trainings", "webinar", "webinars", "post", "posts", "visit", "visits", "proposal",
        "proposals", "campaign", "campaigns", "feature", "features", "report", "reports",
        "presentation", "presentations", "event", "events", "ticket", "tickets", "article",
        "articles", "sprint", "sprints", "task", "tasks", "activity", "activities", "outreach",
        "touchpoint", "touchpoints",
    ),
    "impactWords": (
        "revenue", "pipeline", "conversion", "retention", "churn", "nps", "csat", "satisfaction",
        "margin", "profit", "growth", "adoption", "activation", "engagement", "win rate",
        "quality", "insight", "market share", "loyalty", "renewal", "upsell", "arr", "mrr",
        "ltv", "cac", "accuracy", "uptime", "productivity", "time-to-value", "referrals",
        "deal size",
    ),
}


def word_lists_from(resolved: Mapping[str, Sequence[str]] | None = None) -> dict[str, tuple[str, ...]]:
    """工作区可在 canon 词表之上追加词条；canon 永远保留。"""
    merged = dict(QUALITY_WORD_LISTS)
    for key, extra in (resolved or {}).items():
        merged[key] = tuple(dict.fromkeys((*merged.get(key, ()), *extra)))
    return merged


# §4.1 的终态句式：形状而非词汇。每个形状都在真实草稿里出现过。
END_STATE_SHAPES: tuple[str, ...] = (
    "make … something …",
    "reach the point where …",
    "get to where …",
)


def _escape_for_pattern(word: str) -> str:
    return re.sub(r"[.*+?^${}()|[\]\\]", r"\\\g<0>", word)


def matches_end_state_shape(title: str, shapes: tuple[str, ...] = END_STATE_SHAPES) -> bool:
    """标题是否匹配某个终态句式；省略号代表至少一个词。"""
    lower = re.sub(r"[^a-z0-9\s-]", " ", title.lower())
    for shape in shapes:
        parts = [p.strip() for p in shape.split("…") if p.strip()]
        if not parts:
            continue
        pattern = r"\s+\S+(?:\s+\S+)*\s+".join(
            r"\s+".join(_escape_for_pattern(w) for w in part.split()) for part in parts
        )
        if re.search(rf"^\s*{pattern}\s+\S+", lower):
            return True
    return False


# --- text-script.ts：阿拉伯-印度数字归一化 + 汉字/阿拉伯文为主时跳过英文词检 ---

_ARABIC_INDIC_RE = re.compile(r"[\u0660-\u0669\u06f0-\u06f9]")
_LETTER_RE = re.compile(r"[^\W\d_]", re.UNICODE)  # 等价于 \p{L}
_HAN_OR_ARABIC_RE = re.compile(r"[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\u0600-\u06ff\ufb50-\ufdff]")


def normalise_arabic_indic_digits(text: str) -> str:
    """把 U+0660-0669 与 U+06F0-06F9 两组阿拉伯-印度数字转成 ASCII 数字。"""

    def _to_ascii(match: re.Match[str]) -> str:
        code = ord(match.group(0))
        zero = 0x06F0 if code >= 0x06F0 else 0x0660
        return str(code - zero)

    return _ARABIC_INDIC_RE.sub(_to_ascii, text)


def skips_english_word_checks(text: str) -> bool:
    """字母中汉字或阿拉伯文超过一半时跳过英文词表检查（与源实现一致）。"""
    letters = 0
    han_or_arabic = 0
    for character in text:
        if _LETTER_RE.match(character):
            letters += 1
            if _HAN_OR_ARABIC_RE.match(character):
                han_or_arabic += 1
    return han_or_arabic * 2 > letters
