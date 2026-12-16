import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import dayjs from 'dayjs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FlashcardReview } from './FlashcardReview';
import { newReviewCard, schedule } from './sm2';

const today = dayjs().format('YYYY-MM-DD');
const overdue = dayjs().subtract(1, 'day').format('YYYY-MM-DD');
const future = dayjs().add(10, 'day').format('YYYY-MM-DD');

const cards = [
  { ...newReviewCard('c1', '什么是闭包？', '函数与其词法作用域的组合'), dueDate: overdue },
  { ...newReviewCard('c2', '盒模型包含什么？', 'content / padding / border / margin'), dueDate: today },
  { ...newReviewCard('c3', '将来才到期', '不会出现'), dueDate: future },
];

afterEach(() => cleanup());

describe('FlashcardReview', () => {
  it('只列出到期卡片，先显示正面，翻面后才出现评分按钮与间隔预览', () => {
    const onGrade = vi.fn();
    render(<FlashcardReview cards={cards} onGrade={onGrade} />);
    expect(screen.getByText('1 / 2')).toBeTruthy();
    expect(screen.getByText('什么是闭包？')).toBeTruthy();
    expect(screen.queryByText('函数与其词法作用域的组合')).toBeNull();
    expect(screen.queryByText('将来才到期')).toBeNull();
    expect(screen.queryByRole('button', { name: /忘了/ })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: '显示答案' }));
    expect(screen.getByText('函数与其词法作用域的组合')).toBeTruthy();
    expect(screen.getByRole('button', { name: '忘了（下次 1 天后复习）' })).toBeTruthy();
    expect(screen.getByRole('button', { name: '良好（下次 1 天后复习）' })).toBeTruthy();
  });

  it('评分后推进到下一张，队列在本轮内固定不跳过', () => {
    const onGrade = vi.fn();
    const { rerender } = render(<FlashcardReview cards={cards} onGrade={onGrade} />);
    fireEvent.click(screen.getByRole('button', { name: '显示答案' }));
    fireEvent.click(screen.getByRole('button', { name: /简单/ }));
    expect(onGrade).toHaveBeenCalledWith('c1', 5);

    // 模拟父组件按评分结果更新：c1 变成未到期
    const updated = cards.map((c) => (c.id === 'c1' ? schedule(c, 5, dayjs()) : c));
    rerender(<FlashcardReview cards={updated} onGrade={onGrade} />);
    expect(screen.getByText('2 / 2')).toBeTruthy();
    expect(screen.getByText('盒模型包含什么？')).toBeTruthy();
  });

  it('空格翻面、数字键评分，全部完成后显示汇总并可再来一轮', () => {
    const onComplete = vi.fn();
    const onGrade = vi.fn();
    render(<FlashcardReview cards={cards.slice(0, 1)} onGrade={onGrade} onComplete={onComplete} />);
    fireEvent.keyDown(window, { key: ' ' });
    expect(screen.getByText('函数与其词法作用域的组合')).toBeTruthy();
    fireEvent.keyDown(window, { key: '2' });
    expect(onGrade).toHaveBeenCalledWith('c1', 3);
    expect(onComplete).toHaveBeenCalledTimes(1);
    expect(screen.getByText('本轮复习完成')).toBeTruthy();
    expect(screen.getByText('共复习 1 张，按 SM-2 间隔安排下次复习。')).toBeTruthy();

    // 父组件未持久化时再来一轮会重新取到期卡
    fireEvent.click(screen.getByRole('button', { name: /再来一轮/ }));
    expect(screen.getByText('1 / 1')).toBeTruthy();
  });

  it('没有到期卡片时给出空状态', () => {
    render(<FlashcardReview cards={[]} onGrade={vi.fn()} />);
    expect(screen.getByText('暂时没有到期卡片')).toBeTruthy();
  });
});
