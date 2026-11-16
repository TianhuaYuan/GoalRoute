import { describe, expect, it } from 'vitest';
import { parseDateInput, parseDateTimeInput } from './dateInput';

describe('parseDateInput', () => {
  it('接受 YYYY-MM-DD，拒绝月日对调和不存在的日期', () => {
    expect(parseDateInput('')).toBe('');
    expect(parseDateInput(' 2026-12-29 ')).toBe('2026-12-29');
    expect(parseDateInput('12/29/2026')).toBeNull();
    expect(parseDateInput('2026-02-31')).toBeNull();
  });
});

describe('parseDateTimeInput', () => {
  it('接受 YYYY-MM-DD HH:mm，并写成带秒的本地时间戳', () => {
    expect(parseDateTimeInput('')).toBe('');
    expect(parseDateTimeInput('2026-11-16 08:05')).toBe('2026-11-16T08:05:00');
    expect(parseDateTimeInput('2026-11-16T08:05')).toBe('2026-11-16T08:05:00');
    expect(parseDateTimeInput('11/16/2026, 08:05')).toBeNull();
    expect(parseDateTimeInput('2026-11-16 25:00')).toBeNull();
  });
});
