import dayjs from 'dayjs';
import { describe, expect, it } from 'vitest';
import { formatMinutes, relativeDueLabel } from './format';

const today = dayjs('2026-11-04');

describe('formatMinutes', () => {
  it('把 90 分钟显示为「1 小时 30 分」', () => {
    expect(formatMinutes(90)).toBe('1 小时 30 分');
  });

  it('整小时不补 0 分', () => {
    expect(formatMinutes(120)).toBe('2 小时');
  });

  it('不足一小时只显示分钟', () => {
    expect(formatMinutes(45)).toBe('45 分钟');
    expect(formatMinutes(1)).toBe('1 分钟');
    expect(formatMinutes(61)).toBe('1 小时 1 分');
  });

  it('0 与负数收敛为 0 分钟，不出现负时长', () => {
    expect(formatMinutes(0)).toBe('0 分钟');
    expect(formatMinutes(-30)).toBe('0 分钟');
  });
});

describe('relativeDueLabel', () => {
  it('未排期与无效日期不伪造日期', () => {
    expect(relativeDueLabel(null, today)).toBe('未排期');
    expect(relativeDueLabel('not-a-date', today)).toBe('未排期');
  });

  it('按天数给出今天/明天/未来', () => {
    expect(relativeDueLabel('2026-11-04', today)).toBe('今天到期');
    expect(relativeDueLabel('2026-11-05', today)).toBe('明天到期');
    expect(relativeDueLabel('2026-11-09', today)).toBe('5 天后到期');
  });

  it('过去日期统一说「逾期 N 天」', () => {
    expect(relativeDueLabel('2026-11-03', today)).toBe('逾期 1 天');
    expect(relativeDueLabel('2026-11-01', today)).toBe('逾期 3 天');
  });
});
