import { describe, expect, it } from 'vitest';
import {
  addDays,
  daysBetween,
  isDueTodayTask,
  isOverdueTask,
  overdueDays,
  todayISO,
} from './due';
import type { Task } from '../types';

function task(overrides: Partial<Task>): Pick<Task, 'status' | 'dueDate'> {
  return { status: 'TODO', dueDate: null, ...overrides };
}

describe('due 口径与后端 statistics 同源', () => {
  it('todayISO 用上海时区的日历日，不跟浏览器时区漂', () => {
    // 上海时间 2026-11-14 23:59 / 2026-11-15 00:00
    expect(todayISO(new Date('2026-11-14T15:59:00Z'))).toBe('2026-11-14');
    expect(todayISO(new Date('2026-11-14T16:00:00Z'))).toBe('2026-11-15');
  });

  it('isOverdueTask 等价于后端 overdueTasks 的 WHERE', () => {
    const today = '2026-11-15';
    // due_date IS NOT NULL
    expect(isOverdueTask(task({ dueDate: null }), today)).toBe(false);
    // due_date < today
    expect(isOverdueTask(task({ dueDate: '2026-11-14' }), today)).toBe(true);
    // due_date = today 不算逾期
    expect(isOverdueTask(task({ dueDate: '2026-11-15' }), today)).toBe(false);
    // status != 'COMPLETED'
    expect(isOverdueTask(task({ dueDate: '2026-11-01', status: 'COMPLETED' }), today)).toBe(false);
    expect(isOverdueTask(task({ dueDate: '2026-11-01', status: 'BLOCKED' }), today)).toBe(true);
  });

  it('isDueTodayTask 只看今天，且不把已完成算进来', () => {
    const today = '2026-11-15';
    expect(isDueTodayTask(task({ dueDate: '2026-11-15' }), today)).toBe(true);
    expect(isDueTodayTask(task({ dueDate: '2026-11-14' }), today)).toBe(false);
    expect(isDueTodayTask(task({ dueDate: '2026-11-15', status: 'COMPLETED' }), today)).toBe(false);
  });

  it('逾期天数按日历日算，未逾期为 0', () => {
    const today = '2026-11-15';
    expect(overdueDays(task({ dueDate: '2026-11-12' }), today)).toBe(3);
    expect(overdueDays(task({ dueDate: null }), today)).toBe(0);
    expect(overdueDays(task({ dueDate: '2026-11-16' }), today)).toBe(0);
  });

  it('接下来三天用纯日历运算，跨月不偏', () => {
    expect(addDays('2026-11-30', 2)).toBe('2026-12-02');
    expect(daysBetween('2026-11-15', '2026-11-30')).toBe(15);
  });
});
