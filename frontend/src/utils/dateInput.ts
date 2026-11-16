/** 表单里手写的日期与时间。界面固定用这套写法，不跟随浏览器的区域格式。 */
export const DATE_PLACEHOLDER = 'YYYY-MM-DD';
export const DATETIME_PLACEHOLDER = 'YYYY-MM-DD HH:mm';

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const DATETIME_RE = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})$/;

function realDay(year: number, month: number, day: number): boolean {
  const date = new Date(year, month - 1, day);
  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day;
}

/** 空字符串表示没填。非法返回 null。合法返回 YYYY-MM-DD。 */
export function parseDateInput(raw: string): string | null {
  const value = raw.trim();
  if (!value) return '';
  const match = DATE_RE.exec(value);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (!realDay(year, month, day)) return null;
  return value;
}

/**
 * 空字符串表示没填。非法返回 null。
 * 合法返回本地时间戳 YYYY-MM-DDTHH:mm:ss，供执行记录沿用现有写入格式。
 */
export function parseDateTimeInput(raw: string): string | null {
  const value = raw.trim();
  if (!value) return '';
  const match = DATETIME_RE.exec(value);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  if (hour > 23 || minute > 59 || !realDay(year, month, day)) return null;
  const pad = (part: number) => String(part).padStart(2, '0');
  return `${year}-${pad(month)}-${pad(day)}T${pad(hour)}:${pad(minute)}:00`;
}
