import dayjs from 'dayjs';
import { describe, expect, it } from 'vitest';
import { dueCards, formatInterval, newReviewCard, previewInterval, schedule, updateEasiness } from './sm2';

describe('sm2 调度（与后端 sm2.py 同算法）', () => {
  it('EF 公式与 1.3 下限', () => {
    expect(updateEasiness(2.5, 5)).toBe(2.6);
    expect(updateEasiness(2.5, 3)).toBe(2.36);
    expect(updateEasiness(1.3, 0)).toBe(1.3);
  });

  it('好评分依次得到 1 天、6 天、上一次间隔 × EF', () => {
    const today = dayjs();
    let card = schedule(newReviewCard('c', 'Q', 'A'), 4, today);
    expect([card.repetitions, card.intervalDays, card.dueDate]).toEqual([1, 1, today.add(1, 'day').format('YYYY-MM-DD')]);
    card = schedule(card, 4, today);
    expect([card.repetitions, card.intervalDays]).toEqual([2, 6]);
    card = schedule(card, 5, today);
    expect(card.intervalDays).toBe(16); // 6 × 2.6
    expect(card.reviews).toBe(3);
  });

  it('不及格评分重置重复次数，间隔回到 1 天', () => {
    const card = { ...newReviewCard('c', 'Q', 'A'), repetitions: 3, intervalDays: 15 };
    const next = schedule(card, 2, dayjs());
    expect([next.repetitions, next.intervalDays]).toEqual([0, 1]);
    expect(next.easiness).toBeLessThan(2.5);
  });

  it('间隔文案与按钮预览', () => {
    expect(formatInterval(0)).toBe('今天');
    expect(formatInterval(6)).toBe('6 天');
    expect(formatInterval(45)).toBe('2 个月');
    expect(formatInterval(730)).toBe('2 年');
    expect(previewInterval(4, newReviewCard('c', 'Q', 'A'), dayjs())).toBe('1 天');
  });

  it('dueCards 只返回到期或未排期的卡并按到期日排序', () => {
    const today = dayjs();
    const t = today.format('YYYY-MM-DD');
    const cards = [
      { ...newReviewCard('later', 'a', 'a'), dueDate: today.add(5, 'day').format('YYYY-MM-DD') },
      newReviewCard('fresh', 'b', 'b'),
      { ...newReviewCard('overdue', 'c', 'c'), dueDate: today.subtract(1, 'day').format('YYYY-MM-DD') },
      { ...newReviewCard('today', 'd', 'd'), dueDate: t },
    ];
    expect(dueCards(cards, today).map((c) => c.id)).toEqual(['fresh', 'overdue', 'today']);
  });
});
