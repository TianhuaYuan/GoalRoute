# 参考 Professional-X/StudyCoach（README 声明 MIT；仓库只有落地页 index.html，没有可复制的算法源码），本文件按 SuperMemo SM-2 公开算法（P. Wozniak, 1990）实现，并按 GoalRoute 适配。
"""SM-2 间隔重复复习调度（纯函数，无状态、无 I/O）。

StudyCoach 在 README 中声称使用 SM-2（Again → Very Easy 五档评分），但其 GitHub 仓库
只有营销落地页，应用源码未公开；因此这里无法逐行复制，改为按 SM-2 的公开定义实现，
评分档位与 StudyCoach 描述保持一致（0–5，5 档按钮）。

算法（每次复习）：
  q = 评分（0–5）
  EF' = EF + (0.1 - (5 - q) * (0.08 + (5 - q) * 0.02))，下限 1.3
  q < 3：重复次数归零，间隔重置为 1 天
  q >= 3：n == 1 → 1 天；n == 2 → 6 天；n > 2 → round(上一次间隔 * EF')
"""

from __future__ import annotations

from dataclasses import dataclass, replace
from datetime import date, timedelta

MIN_EASINESS = 1.3
INITIAL_EASINESS = 2.5
MIN_GRADE = 0
MAX_GRADE = 5
PASS_GRADE = 3

GRADE_LABELS: dict[int, str] = {
    0: "完全忘记",
    1: "错误",
    2: "勉强想起",
    3: "困难",
    4: "良好",
    5: "非常简单",
}

# 与 StudyCoach 五档按钮对应的常用评分
REVIEW_BUTTONS: tuple[tuple[int, str], ...] = (
    (0, "忘了"),
    (3, "困难"),
    (4, "良好"),
    (5, "简单"),
)


@dataclass(frozen=True)
class ReviewCard:
    """一张闪卡的调度状态。"""

    id: str
    front: str
    back: str
    repetitions: int = 0
    easiness: float = INITIAL_EASINESS
    interval_days: int = 0
    due_date: date | None = None
    last_reviewed: date | None = None
    reviews: int = 0


def update_easiness(easiness: float, grade: int) -> float:
    """按 SM-2 公式更新 EF，并应用 1.3 下限。"""
    if not MIN_GRADE <= grade <= MAX_GRADE:
        raise ValueError(f"评分必须在 {MIN_GRADE}–{MAX_GRADE} 之间，收到 {grade}")
    ef = easiness + (0.1 - (5 - grade) * (0.08 + (5 - grade) * 0.02))
    return max(MIN_EASINESS, round(ef, 4))


def next_interval(repetitions: int, previous_interval: int, easiness: float) -> int:
    """q >= 3 时的下一次间隔（天）。"""
    if repetitions <= 1:
        return 1
    if repetitions == 2:
        return 6
    return max(1, round(previous_interval * easiness))


def schedule(card: ReviewCard, grade: int, reviewed_on: date) -> ReviewCard:
    """对一张卡评分，返回新的调度状态（不修改入参）。"""
    easiness = update_easiness(card.easiness, grade)
    if grade < PASS_GRADE:
        repetitions = 0
        interval = 1
    else:
        repetitions = card.repetitions + 1
        interval = next_interval(repetitions, card.interval_days, easiness)
    return replace(
        card,
        repetitions=repetitions,
        easiness=easiness,
        interval_days=interval,
        due_date=reviewed_on + timedelta(days=interval),
        last_reviewed=reviewed_on,
        reviews=card.reviews + 1,
    )


def is_due(card: ReviewCard, today: date) -> bool:
    """未排期或到期日不晚于今天的卡需要复习。"""
    return card.due_date is None or card.due_date <= today


def due_cards(cards: list[ReviewCard], today: date) -> list[ReviewCard]:
    """按到期日升序返回今天应复习的卡，未排期的排最前。"""
    due = [c for c in cards if is_due(c, today)]
    return sorted(due, key=lambda c: (c.due_date is not None, c.due_date or today, c.id))


def format_interval(days: int) -> str:
    """把间隔天数转成中文文案，供复习按钮预览。"""
    if days < 1:
        return "今天"
    if days < 30:
        return f"{days} 天"
    if days < 365:
        return f"{round(days / 30)} 个月"
    years = days / 365
    text = f"{years:.1f}".rstrip("0").rstrip(".")
    return f"{text} 年"


def preview_intervals(grade: int, today: date) -> str:
    """新卡在各评分档位下的首次间隔预览。"""
    fresh = ReviewCard(id="preview", front="", back="")
    return format_interval(schedule(fresh, grade, today).interval_days)
