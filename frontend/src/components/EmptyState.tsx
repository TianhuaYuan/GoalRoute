import type { ReactNode } from 'react';

export type EmptyVariant = 'no-data' | 'no-result' | 'error';

interface EmptyStateProps {
  variant?: EmptyVariant;
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
}

/**
 * 统一空态与页内错误态（docs/design/07-component-specifications.md §8）。
 * - 空态用品牌几何图形 + 标题 + 一句说明 + 一个下一步动作，不做大插画。
 * - 失败态复用同一骨架，但标题与图形用砖红，且不做入场淡入（M8）。
 * - 文案与动作由页面负责，组件不内置重试逻辑。
 */
export function EmptyState({ variant = 'no-data', title, description, actions }: EmptyStateProps) {
  const isError = variant === 'error';
  return (
    <div
      className={`gr-empty gr-empty--${variant}${isError ? '' : ' gr-rise-in'}`}
      role={isError ? 'alert' : 'status'}
    >
      <svg
        className="gr-empty__art"
        viewBox="0 0 40 32"
        width={40}
        height={32}
        aria-hidden="true"
        focusable="false"
      >
        <rect x="1" y="1" width="38" height="30" rx="2" fill="none" stroke="currentColor" />
        <line x1="1" y1="10" x2="39" y2="10" stroke="currentColor" />
        <line x1="10" y1="18" x2="30" y2="18" stroke="currentColor" />
        <line x1="10" y1="24" x2="24" y2="24" stroke="currentColor" />
      </svg>
      <p className="gr-empty__title" role="heading" aria-level={2}>
        {title}
      </p>
      {description ? <p className="gr-empty__text">{description}</p> : null}
      {actions ? <div className="gr-empty__actions">{actions}</div> : null}
    </div>
  );
}
