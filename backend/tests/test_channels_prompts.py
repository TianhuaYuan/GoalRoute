"""提示词 / 技能清单 / GROW 教练问题库 / 中文 FTS5 记忆检索测试。"""

from __future__ import annotations

import json

from app.services.channels.coaching import (
    detect_emotion,
    fill_template,
    get_grow_question,
    get_milestone_message,
    get_progress_question,
    get_tone_for_momentum,
    momentum_from_history,
    pick_random,
)
from app.services.channels.memory import ChannelMemory, build_safe_match_query, tokenize
from app.services.channels.skills import (
    build_skills_prompt,
    is_valid_skill_name,
    list_prompts,
    load_prompt_body,
    parse_frontmatter,
)

PROMPTS = ["SOUL", "USER", "HEARTBEAT", "grow-coach"]


def test_prompt_files_are_chinese_with_frontmatter_and_copied_layout() -> None:
    skills = {s.name: s for s in list_prompts()}
    assert set(skills) == {"soul", "user", "heartbeat", "grow-coach"}
    assert all(s.active and s.description for s in skills.values())
    soul = load_prompt_body("SOUL")
    assert "## 核心原则" in soul and "## 边界" in soul and "## 风格" in soul  # openclaw-starter-kit 三段结构
    assert skills["soul"].path == "SOUL.md" and skills["grow-coach"].path == "grow-coach.md"
    user = load_prompt_body("USER")
    assert "免打扰时段" in user and "自治程度" in user
    heartbeat = load_prompt_body("HEARTBEAT")
    assert "## Checks" in heartbeat and "## Active Tasks" in heartbeat and "HEARTBEAT_OK" in heartbeat
    grow = load_prompt_body("grow-coach")
    assert "**Goal（目标）**" in grow and "Adaptive Intensity".replace("Adaptive Intensity", "自适应强度") in grow
    prompt = build_skills_prompt(list_prompts())
    assert "## 提示词（Skills）" in prompt and "prompts/grow-coach.md" in prompt and "必须先读全文" in prompt
    assert parse_frontmatter("---\nname: x\ndescription: \"y\"\n---\nbody") == {"name": "x", "description": "y"}
    assert is_valid_skill_name("grow-coach") and not is_valid_skill_name("../etc/passwd")
    for name in PROMPTS:
        assert json.dumps(load_prompt_body(name), ensure_ascii=False)  # 可序列化


def test_clawboss_grow_question_bank_and_emotion_detection() -> None:
    const = lambda: 0.0  # noqa: E731 - 固定随机源便于断言
    assert get_grow_question("goal", const) == "你想达成什么？"
    assert get_grow_question("will", const) == "你决定做什么？"
    assert get_progress_question("notStarted", {"task": "写周报"}, const) == "注意到你还没开始 写周报。我们聊聊？"
    assert fill_template("{a} and {a}", {"a": 1}) == "1 and 1"
    assert get_milestone_message("overdue", {"milestone": "周报", "days": 2}, const) == "上次定的「周报」已经过了 2 天了，最近是不是比较忙？聊聊看？"
    assert pick_random([], const) == ""
    assert get_tone_for_momentum("low") is not get_tone_for_momentum("high")
    assert momentum_from_history([True] * 5 + [True]) == "high"
    assert momentum_from_history([True, False, False, False]) == "low"
    assert momentum_from_history([False] * 7) == "crisis"
    assert momentum_from_history([True, False, True]) == "medium"
    emotion = detect_emotion("最近压力好大，喘不过气", const)
    assert emotion is not None and emotion["emotion"] == "stressed" and emotion["confidence"] == 1.0
    assert emotion["response"].startswith("听起来你现在压力不小")
    assert detect_emotion("今天天气不错") is None


def test_zeyi_fts5_memory_search_with_chinese_tokenizer() -> None:
    mem = ChannelMemory()
    mem.store(session_key="u1", content="论文实验第一轮数据采集已完成", type_="fact")
    mem.store(session_key="u1", content="每周跑步三次，周二和周五", type_="habit")
    mem.store(session_key="u2", content="论文实验", type_="fact")
    assert "目标" in tokenize("我的目标是什么")
    assert build_safe_match_query("的 目标") is not None
    assert build_safe_match_query("的") is None
    hits = mem.search("u1", "数据采集")
    # content 列保存分词后的文本（供 FTS5 unicode61 索引），命中项含“数据”“采集”词元
    expected = set(tokenize("数据采集"))
    assert hits and all(expected & set(str(h["content"]).split()) for h in hits)
    assert len(hits) == 1  # “每周跑步”不命中
    short = mem.search("u1", "跑步")
    assert short and "跑步" in str(short[0]["content"])  # 短查询 LIKE 回退
    assert mem.search("u1", " nonexistent ") == []
    assert mem.search("u2", "数据采集") == []  # 用户隔离
    assert mem.count("u1") == 2
    mem.close()
