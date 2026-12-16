# Copied from Paitesanshi/ClawBoss (MIT)，skill/scripts/coaching-questions.js（``GROW`` / ``PROGRESS_CHECK`` / ``TONE`` /
#   ``REFLECTION`` 中文问题库；``EMOTION_KEYWORDS`` / ``EMOTION_RESPONSES`` / ``detect_emotion``：按关键词计数识别情绪；
#   ``pick_random`` / ``fill_template`` / ``get_tone_for_momentum`` / ``get_progress_question`` / ``get_grow_question`` /
#   ``get_reflection_question`` / ``get_milestone_message``）。
# 然后按 GoalRoute 适配：JavaScript → Python；去掉 ``PERSONAS`` 多人格系统（只保留默认 TONE）；``pick_random`` 支持注入随机源。
"""GROW 教练问题库与情绪识别（中文）。"""

from __future__ import annotations

import random
import re
from typing import Any, Callable, Literal

Momentum = Literal["high", "medium", "low", "crisis"]
GrowStage = Literal["goal", "reality", "options", "will"]

GROW: dict[str, list[str]] = {
    "goal": [
        "你想达成什么？",
        "最近你想在哪个方面有所突破？",
        "如果可以改变一件事，让你的工作/生活更好，会是什么？",
        "三个月后，你希望回头看时为什么感到骄傲？",
        "为什么这个对你重要？",
        "达成后你的生活会有什么不同？",
        "如果不做这件事，会有什么损失？",
        "你说的'更好'具体是什么样子？",
        "什么时候想完成？",
        "成功是什么样子的？",
    ],
    "reality": [
        "你现在在哪里？（进度、资源、能力）",
        "到目前为止尝试了什么？",
        "什么起作用了？什么没用？",
        "是什么阻碍了你开始/继续？",
        "如果没有这个障碍，你会怎么做？",
        "你需要什么才能前进？",
        "你已经拥有什么可以帮助你？",
        "谁可以支持你？",
        "过去类似的经验能教会你什么？",
    ],
    "options": [
        "有哪些可能的方法？",
        "如果时间/金钱/精力不是问题，你会怎么做？",
        "别人遇到这个会怎么做？",
        "每个选项的优缺点是什么？",
        "哪个最吸引你？为什么？",
        "哪个最现实可行？",
        "有什么小实验可以今天就开始？",
        "失败了会怎样？",
        "成功需要什么条件？",
    ],
    "will": [
        "你决定做什么？",
        "第一步是什么？",
        "什么时候开始？",
        "具体怎么做？",
        "需要多长时间？",
        "在哪里做？",
        "怎么知道自己完成了？",
        "什么可能阻碍你？",
        "如何应对这些障碍？",
        "1-10 分，你有多大把握完成？",
        "怎样调整让把握更大？",
        "我怎样支持你？",
    ],
}

PROGRESS_CHECK: dict[str, list[str]] = {
    "completed": [
        "太棒了！{task} 完成了。是什么帮助你做到的？",
        "恭喜！感觉如何？",
        "这次成功有什么可以复用到下个任务的？",
        "你对这个结果满意吗？",
        "这个过程中最大的收获是什么？",
    ],
    "partial": [
        "完成了 {percent}%。考虑到 {context}，这已经很不错了。",
        "进展比预期慢了些。发生了什么？",
        "你对这个进度满意吗？想调整计划吗？",
        "还有什么可以帮助你继续前进？",
        "如果重来一次，你会怎么安排？",
    ],
    "notStarted": [
        "注意到你还没开始 {task}。我们聊聊？",
        "是什么阻碍了你开始？",
        "这个任务还重要吗？还是该调整优先级？",
        "如果我能帮你移除一个障碍，你希望是什么？",
        "什么样的第一步会让你觉得容易开始？",
    ],
    "stuck": [
        "看起来在这里卡住了。能说说具体是什么吗？",
        "如果有个魔法按钮能帮你，你希望它解决什么？",
        "换个角度：如果这不是你的问题，你会给别人什么建议？",
        "暂时放下这个，从别的开始会不会更好？",
        "需要寻求外部帮助吗？",
    ],
}

TONE: dict[str, dict[str, list[str]]] = {
    "highMomentum": {
        "greeting": [
            "状态爆表啊！准备好接受更大挑战了吗？",
            "你这节奏，{goal} 可能比预期早完成。",
            "连续 {days} 天完成任务！要不要试试更难的？",
        ],
        "challenge": [
            "这周目标太保守了。要不要试试 2 倍？",
            "在这个基础上，能不能再推进一点？",
        ],
        "praise": [
            "稳扎稳打，节奏很好。",
            "这个势头保持下去，目标很快就能达成。",
        ],
    },
    "mediumMomentum": {
        "greeting": [
            "继续保持！今天的重点是？",
            "稳定前进中。感觉如何？",
        ],
        "challenge": [
            "在这个基础上，能不能再推进一点？",
            "准备好迈出下一步了吗？",
        ],
        "praise": [
            "稳扎稳打，这很好。",
            "一步一个脚印，继续加油。",
        ],
    },
    "lowMomentum": {
        "greeting": [
            "最近有点难？我们聊聊。",
            "注意到最近进展不太顺利。想说说吗？",
            "没关系，每个人都会有起伏。",
        ],
        "challenge": [
            "咱们先从一个 10 分钟的小任务开始好吗？",
            "今天只做一件最小的事，如何？",
            "降低一点期望，先找回节奏。",
        ],
        "praise": [
            "能开始就很好了。小步前进。",
            "任何进展都值得认可。",
        ],
        "support": [
            "需要调整目标吗？没关系，适应比硬撑重要。",
            "有时候放慢脚步是为了走得更远。",
            "我们一起找找问题出在哪里。",
        ],
    },
    "crisis": {
        "greeting": [
            "看起来这阵子很艰难。想暂停聊聊发生了什么吗？",
            "已经 {days} 天没进展了。生活是不是有了新的优先级？",
        ],
        "question": [
            "这个目标还重要吗？",
            "是目标本身的问题，还是时机不对？",
            "需要彻底重新思考方向吗？",
        ],
        "reframe": [
            "有时候'放弃'不是失败，是重新选择。",
            "暂停不代表结束，可能只是需要休整。",
            "调整方向比硬撑更需要勇气。",
        ],
        "support": [
            "无论决定什么，我支持你。",
            "我们可以一起重新规划。",
            "先处理好眼前的事，目标可以等。",
        ],
    },
    # 默认里程碑提醒（未设置人格时使用）
    "milestone": {
        "upcoming": [
            "对了，你之前定的「{milestone}」快到时间了，大概还有 {hours} 小时。进展怎么样？",
            "想起来提醒你一下，「{milestone}」的时间快到了。还顺利吗？",
        ],
        "overdue": [
            "上次定的「{milestone}」已经过了 {days} 天了，最近是不是比较忙？聊聊看？",
            "「{milestone}」那件事，时间过了有几天了。要不要一起看看怎么调整一下？",
        ],
    },
}

REFLECTION: dict[str, list[str]] = {
    "review": [
        "这周/月你完成了什么？",
        "哪些进展让你骄傲？",
        "遇到了什么挑战？",
        "有什么意外收获？",
    ],
    "learning": [
        "你学到了什么关于自己的事？",
        "什么策略有效？什么没用？",
        "如果重来，你会怎么做？",
        "这段经历对未来有什么启示？",
    ],
    "forward": [
        "下周/月你想改进什么？",
        "新的目标是什么？",
        "要继续当前的目标，还是调整方向？",
        "需要我怎样支持你？",
    ],
}

EMOTION_KEYWORDS: dict[str, list[str]] = {
    "stressed": ["压力", "焦虑", "紧张", "累死了", "喘不过气", "撑不住", "好烦", "崩溃"],
    "motivated": ["激动", "兴奋", "迫不及待", "充满动力", "信心满满", "斗志", "干劲"],
    "stuck": ["卡住", "不知道", "迷茫", "没头绪", "无从下手", "困惑", "纠结"],
    "frustrated": ["沮丧", "失望", "烦躁", "为什么", "搞不定", "又失败", "放弃", "不想做"],
    "happy": ["开心", "高兴", "太好了", "哈哈", "棒", "成功", "完成了", "终于"],
}

EMOTION_RESPONSES: dict[str, list[str]] = {
    "stressed": [
        "听起来你现在压力不小。深呼吸，我们一步一步来。",
        "感受到你的焦虑了。记住，你不需要一次搞定所有事。",
        "压力大的时候，降低期望是明智的选择。",
    ],
    "motivated": [
        "感受到你的热情了！趁这股劲头，让我们把它转化为行动。",
        "状态很好！这种能量很珍贵，好好利用。",
        "太棒了，保持这个势头！",
    ],
    "stuck": [
        "没关系，卡住是学习的一部分。我们换个角度看看？",
        "迷茫的时候，最小的行动也是突破。",
        "感到困惑说明你在思考。让我们一起理理头绪。",
    ],
    "frustrated": [
        "我理解你的沮丧。这说明你在乎这件事。",
        "挫折是成长的养分。你已经比开始时走了很远。",
        "允许自己失望，但别停下来。",
    ],
    "happy": [
        "看到你这么高兴我也开心！",
        "你的喜悦是最好的奖励。",
        "这种感觉值得记住——下次困难时翻出来看看。",
    ],
}

RandomSource = Callable[[], float]


def pick_random(items: list[str], rng: RandomSource = random.random) -> str:
    """Copied from ClawBoss ``pickRandom``。"""
    return items[int(rng() * len(items)) % len(items)] if items else ""


def fill_template(template: str, variables: dict[str, Any]) -> str:
    """Copied from ClawBoss ``fillTemplate``：``{key}`` 全局替换。"""
    result = template
    for key, value in variables.items():
        result = re.sub(rf"\{{{re.escape(key)}\}}", str(value), result)
    return result


def get_tone_for_momentum(momentum: str) -> dict[str, list[str]]:
    """Copied from ClawBoss ``getToneForMomentum``。"""
    mapping = {"high": "highMomentum", "low": "lowMomentum", "crisis": "crisis"}
    return TONE.get(mapping.get(momentum, "mediumMomentum"), TONE["mediumMomentum"])


def get_progress_question(status: str, variables: dict[str, Any] | None = None, rng: RandomSource = random.random) -> str:
    """Copied from ClawBoss ``getProgressQuestion``。"""
    questions = PROGRESS_CHECK.get(status) or PROGRESS_CHECK["partial"]
    return fill_template(pick_random(questions, rng), variables or {})


def get_grow_question(stage: str, rng: RandomSource = random.random) -> str:
    """Copied from ClawBoss ``getGROWQuestion``。"""
    return pick_random(GROW.get(stage, GROW["goal"]), rng)


def get_reflection_question(category: str, rng: RandomSource = random.random) -> str:
    """Copied from ClawBoss ``getReflectionQuestion``。"""
    return pick_random(REFLECTION.get(category, REFLECTION["review"]), rng)


def detect_emotion(text: str | None, rng: RandomSource = random.random) -> dict[str, Any] | None:
    """Copied from ClawBoss ``detectEmotion``：返回 ``{emotion, confidence, response}`` 或 ``None``。"""
    if not text or not isinstance(text, str):
        return None

    best_emotion: str | None = None
    best_count = 0
    for emotion, keywords in EMOTION_KEYWORDS.items():
        count = sum(1 for kw in keywords if kw in text)
        if count > best_count:
            best_count = count
            best_emotion = emotion

    if not best_emotion or best_count == 0:
        return None

    confidence = min(1.0, best_count / 2)  # 2 个以上关键词即满置信
    return {
        "emotion": best_emotion,
        "confidence": confidence,
        "response": pick_random(EMOTION_RESPONSES[best_emotion], rng),
    }


def get_milestone_message(alert_type: Literal["upcoming", "overdue"], variables: dict[str, Any],
                          rng: RandomSource = random.random) -> str:
    """Copied from ClawBoss ``getMilestoneMessage`` 的默认里程碑分支。"""
    templates = TONE["milestone"].get(alert_type)
    if templates:
        return fill_template(pick_random(templates, rng), variables)
    if alert_type == "overdue":
        return f"「{variables.get('milestone', '')}」过了 {variables.get('days', '')} 天了，最近怎么样？要不要一起看看怎么调整？"
    return f"对了，「{variables.get('milestone', '')}」还有 {variables.get('hours', '')} 小时就到时间了。进展还顺利吗？"


def momentum_from_history(days_with_progress: list[bool]) -> Momentum:
    """按 Adaptive Intensity 规则从近几日进展推断动量：连续 5 天 → high；最近 3 天无进展 → low；≥7 天 → crisis。"""
    streak = 0
    for day in reversed(days_with_progress):
        if day:
            streak += 1
        else:
            break
    idle = 0
    for day in reversed(days_with_progress):
        if not day:
            idle += 1
        else:
            break
    if idle >= 7:
        return "crisis"
    if idle >= 3:
        return "low"
    if streak >= 5:
        return "high"
    return "medium"


__all__ = [
    "EMOTION_KEYWORDS",
    "EMOTION_RESPONSES",
    "GROW",
    "PROGRESS_CHECK",
    "REFLECTION",
    "TONE",
    "detect_emotion",
    "fill_template",
    "get_grow_question",
    "get_milestone_message",
    "get_progress_question",
    "get_reflection_question",
    "get_tone_for_momentum",
    "momentum_from_history",
    "pick_random",
]
