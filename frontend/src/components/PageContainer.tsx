import { type ReactNode } from 'react';
import { cn } from '@/lib/utils';

interface PageContainerProps {
  title: string;
  /** 标题只给读屏和 SEO，不占视觉首屏 */
  srOnlyTitle?: boolean;
  /**
   * 页头标题档位。默认 page（28/36）承担视觉主角；
   * 以数值为主角的页面（统计）用 section（24/32）让位，避免首屏出现两个 28。
   */
  headingSize?: 'page' | 'section';
  extra?: ReactNode;
  /** 标题下的元信息一行，节奏与目标详情页头一致；不传时不占位。 */
  meta?: ReactNode;
  children: ReactNode;
}

/**
 * 页头只留标题与右侧操作。目标详情的位置由 GoalShell 的 tab 行表达，
 * 子页面不再各顶一个 H1；非目标页仍走这里的页头。
 */
export function PageContainer({
  title,
  srOnlyTitle,
  headingSize = 'page',
  extra,
  meta,
  children,
}: PageContainerProps) {
  return (
    <div className="w-full">
      <header className="mb-6 flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
        <div className="min-w-0">
          <h1
            className={cn(
              'm-0 font-semibold',
              headingSize === 'section'
                ? 'text-[length:var(--gr-text-h2)] leading-[var(--gr-leading-h2)] tracking-[-0.01em] text-[var(--gr-muted)]'
                : 'text-2xl tracking-[-0.02em] text-foreground',
              'max-md:text-lg',
              srOnlyTitle && 'sr-only'
            )}
          >
            {title}
          </h1>
        </div>
        {extra ? <div className="flex shrink-0 items-center gap-2">{extra}</div> : null}
        {meta ? (
          <p className="m-0 mt-1.5 flex w-full flex-wrap items-center gap-x-2 gap-y-1 text-xl leading-7 text-muted-foreground tabular-nums">
            {meta}
          </p>
        ) : null}
      </header>
      {children}
    </div>
  );
}
