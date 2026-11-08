import type { ReactNode } from 'react';

export type EmptyVariant = 'no-data' | 'no-result' | 'error';

interface EmptyStateProps {
  variant?: EmptyVariant;
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
}

/**
 * 空态与页内错误态。结构取自 shadcn 的 empty 区块约定：
 * 图标框 + 标题 + 一句行动指引 + 一个动作，左对齐贴内容区基线。
 * - 失败态用砖红，且不做入场淡入（避免"错误在动"）。
 * - 三种变体区分「还没有数据」「筛选无结果」「读取失败」。
 */
export function EmptyState({ variant = 'no-data', title, description, actions }: EmptyStateProps) {
  const isError = variant === 'error';
  return (
    <div
      className={`gr-empty gr-empty--${variant}${isError ? '' : ' gr-rise-in'} flex flex-col items-start gap-3 border-t border-[var(--gr-hairline)] py-12`}
      role={isError ? 'alert' : 'status'}
    >
      <div
        className={`flex size-9 items-center justify-center rounded-md border ${
          isError
            ? 'border-[var(--gr-brick)]/30 bg-[var(--gr-brick-bg)] text-[var(--gr-brick)]'
            : 'border-[var(--gr-hairline)] bg-[var(--gr-neutral-bg)] text-[var(--gr-slate)]'
        }`}
        aria-hidden="true"
      >
        {variant === 'no-result' ? (
          <svg viewBox="0 0 16 16" width={16} height={16} focusable="false">
            <circle cx="7" cy="7" r="4.5" fill="none" stroke="currentColor" strokeWidth="1.5" />
            <line x1="10.5" y1="10.5" x2="14" y2="14" stroke="currentColor" strokeWidth="1.5" />
          </svg>
        ) : variant === 'error' ? (
          <svg viewBox="0 0 16 16" width={16} height={16} focusable="false">
            <circle cx="8" cy="8" r="6.5" fill="none" stroke="currentColor" strokeWidth="1.5" />
            <line x1="8" y1="4.5" x2="8" y2="9" stroke="currentColor" strokeWidth="1.5" />
            <circle cx="8" cy="11.4" r="0.9" fill="currentColor" />
          </svg>
        ) : (
          <svg viewBox="0 0 16 16" width={16} height={16} focusable="false">
            <path
              d="M2 4.5A1.5 1.5 0 0 1 3.5 3h2.2l1.3 1.6h6A1.5 1.5 0 0 1 14 6.1v6.4A1.5 1.5 0 0 1 12.5 14h-9A1.5 1.5 0 0 1 2 12.5z"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
            />
          </svg>
        )}
      </div>
      <p
        className={`m-0 text-lg font-semibold ${isError ? 'text-[var(--gr-brick)]' : 'text-[var(--gr-ink)]'}`}
        role="heading"
        aria-level={2}
      >
        {title}
      </p>
      {description ? (
        <p className="m-0 max-w-[48ch] text-sm leading-relaxed text-[var(--gr-slate)]">
          {description}
        </p>
      ) : null}
      {actions ? <div className="mt-1 flex flex-wrap gap-2">{actions}</div> : null}
    </div>
  );
}
