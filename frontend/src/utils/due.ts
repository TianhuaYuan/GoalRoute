import type { Task } from '../types';

/**
 * 逾期与「今天到期」的唯一口径。
 *
 * 与后端统计同源：`GET /goals/{id}/stats` 的 overdueTasks 是
 * `due_date IS NOT NULL AND due_date < today AND status != 'COMPLETED'`，
 * `today = datetime.now(ZoneInfo(USER_TIMEZONE)).date()`，USER_TIMEZONE 默认 Asia/Shanghai。
 * 这里用同一时区取日历日、同一组比较，避免「统计页算逾期、今天页不算」。
 */
export const DUE_TIMEZONE = 'Asia/Shanghai';

const DAY_FORMAT = new Intl.DateTimeFormat('en-CA', {
  timeZone: DUE_TIMEZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/** 上海时区的今天，YYYY-MM-DD。不跟随浏览器本地时区。 */
export function todayISO(now: Date = new Date()): string {
  const parts = DAY_FORMAT.formatToParts(now);
  const pick = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((part) => part.type === type)?.value ?? '';
  return `${pick('year')}-${pick('month')}-${pick('day')}`;
}

/** 后端 overdueTasks 的等价判定：未完成、有期限、期限严格早于今天。 */
export function isOverdueTask(
  task: Pick<Task, 'status' | 'dueDate'>,
  today: string = todayISO(),
): boolean {
  return task.status !== 'COMPLETED' && task.dueDate !== null && task.dueDate < today;
}

/** 今天到期：未完成且期限就是今天。 */
export function isDueTodayTask(
  task: Pick<Task, 'status' | 'dueDate'>,
  today: string = todayISO(),
): boolean {
  return task.status !== 'COMPLETED' && task.dueDate === today;
}

/** 逾期天数（今天 - 期限），按日历日算；未逾期返回 0。 */
export function overdueDays(
  task: Pick<Task, 'dueDate'>,
  today: string = todayISO(),
): number {
  if (!task.dueDate) return 0;
  return Math.max(0, dayNumber(today) - dayNumber(task.dueDate));
}

/** 两个 YYYY-MM-DD 之间的日历日差（to - from），用于「接下来三天」。 */
export function daysBetween(from: string, to: string): number {
  return dayNumber(to) - dayNumber(from);
}

/** 把 YYYY-MM-DD 加天数，仍返回 YYYY-MM-DD（纯日历运算，不经过时区）。 */
export function addDays(iso: string, days: number): string {
  const stamp = (dayNumber(iso) + days) * 86_400_000;
  return new Date(stamp).toISOString().slice(0, 10);
}

function dayNumber(iso: string): number {
  const [year, month, day] = iso.split('-').map(Number);
  return Math.floor(Date.UTC(year, month - 1, day) / 86_400_000);
}
