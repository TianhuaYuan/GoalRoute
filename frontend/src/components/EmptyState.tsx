import { motion, useReducedMotion } from 'motion/react';
import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

export type EmptyVariant = 'no-data' | 'no-result' | 'error';

interface EmptyStateProps {
  variant?: EmptyVariant;
  /** 现状 */
  title: string;
  /** 可执行动作 */
  description?: ReactNode;
  /** 做完之后页面上会出现什么 */
  result?: ReactNode;
  actions?: ReactNode;
  /** 顶部是否带分隔线；整页居中的空态不需要，避免横贯内容区的多余细线 */
  bordered?: boolean;
  /** 列内/卡片内的紧凑尺寸；整页空态用默认尺寸 */
  size?: 'default' | 'compact';
}

/**
 * 空态与页内错误态。结构取自 shadcn 的 empty 区块约定：
 * 图标框 + 标题 + 一句行动指引 + 一个动作，左对齐贴内容区基线。
 * - 入场交给 motion（180ms 位移 + 淡入），prefers-reduced-motion 下直接出现。
 * - 失败态不做入场（避免"错误在动"），只用砖红区分。
 */
export function EmptyState({
  variant = 'no-data',
  title,
  description,
  result,
  actions,
  bordered = true,
  size = 'default',
}: EmptyStateProps) {
  const isError = variant === 'error';
  const reduce = useReducedMotion();
  const narrative = Boolean(description) && result != null && result !== false;
  const compact = size === 'compact';

  return (
    <motion.div
      initial={isError || reduce ? false : { opacity: 0, y: 4 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: reduce ? 0 : 0.18, ease: [0.2, 0, 0, 1] }}
      data-variant={variant}
      data-narrative={narrative ? 'three-beat' : undefined}
      className={cn(
        'flex flex-col items-start',
        // 整页空态贴页头：顶部只留 16px，避免空态内容被推到屏幕中部；底部多留白保持节奏。
        compact ? 'min-h-[96px] gap-1.5 py-3' : 'min-h-[240px] gap-3 pt-4 pb-12',
        bordered && 'border-t border-border',
      )}
      role={isError ? 'alert' : 'status'}
    >
      <div
        className={cn(
          'flex items-center justify-center rounded-md border',
          compact ? 'size-7' : 'size-9',
          isError
            ? 'border-destructive/30 bg-destructive/10 text-destructive'
            : 'border-border bg-muted text-muted-foreground',
        )}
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
        data-beat={narrative ? 'situation' : undefined}
        className={cn(
          'm-0 font-semibold',
          compact ? 'text-sm leading-5' : 'text-lg leading-6',
          isError ? 'text-destructive' : 'text-foreground',
        )}
        role="heading"
        aria-level={2}
      >
        {title}
      </p>
      {description ? (
        <p
          data-beat={narrative ? 'action' : undefined}
          className="gr-measure m-0 text-sm leading-[1.6] text-muted-foreground"
        >
          {description}
        </p>
      ) : null}
      {narrative ? (
        <p data-beat="result" className="gr-measure m-0 text-sm leading-[1.6] text-muted-foreground">
          {result}
        </p>
      ) : null}
      {actions ? <div className="mt-1 flex flex-wrap gap-2">{actions}</div> : null}
    </motion.div>
  );
}
