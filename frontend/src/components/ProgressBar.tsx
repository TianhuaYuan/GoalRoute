import { cn } from '@/lib/utils';

interface ProgressBarProps {
  /** 0–100，越界按边界裁剪 */
  value: number;
  /** 必填：读屏名称，写清这是谁的什么进度，例如「完成率 42%」 */
  label: string;
  /** sm = 4px 行内迷你条；md = 6px 卡片主体条 */
  size?: 'sm' | 'md';
  /** 轨道色：track 跟随卡片底色，neutral 用于强调卡片内层 */
  track?: 'track' | 'neutral';
  className?: string;
}

const SIZE_CLASS = { sm: 'h-1', md: 'h-1.5' } as const;
const TRACK_CLASS = { track: 'bg-[var(--gr-track)]', neutral: 'bg-[var(--gr-neutral-bg)]' } as const;

/**
 * 全站唯一数值进度条。高度只有两档（行内迷你 / 卡片主体），圆角统一胶囊，
 * 数值与读屏名称都必填，避免再出现只有装饰没有 aria 的条。
 */
export function ProgressBar({ value, label, size = 'md', track = 'track', className }: ProgressBarProps) {
  const percent = Math.max(0, Math.min(100, Math.round(value)));

  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percent}
      className={cn('w-full overflow-hidden rounded-full', SIZE_CLASS[size], TRACK_CLASS[track], className)}
    >
      <div
        className="h-full rounded-full bg-[var(--gr-accent)] transition-[width] duration-200 ease-[var(--gr-ease-breath)]"
        style={{ width: `${percent}%` }}
      />
    </div>
  );
}
