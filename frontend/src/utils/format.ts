import dayjs from 'dayjs';
import type { Dayjs } from 'dayjs';

/** 统一分钟口径：90 → 「1 小时 30 分」，不直接暴露裸分钟数。 */
export function formatMinutes(minutes: number): string {
  const total = Number.isFinite(minutes) ? Math.max(0, Math.round(minutes)) : 0;
  if (total < 60) return `${total} 分钟`;
  const hours = Math.floor(total / 60);
  const rest = total % 60;
  return rest === 0 ? `${hours} 小时` : `${hours} 小时 ${rest} 分`;
}

/** 期限相对今天的人话；精确时间由调用方通过 title 悬浮展示。 */
export function relativeDueLabel(dueDate: string | null, now: Dayjs = dayjs()): string {
  if (!dueDate) return '未排期';
  const parsed = dayjs(dueDate, 'YYYY-MM-DD');
  if (!parsed.isValid()) return '未排期';
  const days = parsed.startOf('day').diff(now.startOf('day'), 'day');
  if (days === 0) return '今天到期';
  if (days === 1) return '明天到期';
  if (days > 1) return `${days} 天后到期`;
  return `逾期 ${Math.abs(days)} 天`;
}

/** 时间点按本地时区显示到分钟；无效或缺失值统一显示「—」，不暴露裸 ISO 串。 */
export function formatTimestamp(value: string | null | undefined): string {
  if (!value) return '—';
  const parsed = dayjs(value);
  return parsed.isValid() ? parsed.format('YYYY-MM-DD HH:mm') : '—';
}
