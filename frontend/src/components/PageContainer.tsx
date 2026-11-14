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
  children: ReactNode;
}

/**
 * 页头只留标题与右侧操作。路径信息统一由顶栏 AppShell 的 RouteBreadcrumb 承担，
 * 页内不再重复渲染第二条面包屑。
 */
export function PageContainer({
  title,
  srOnlyTitle,
  headingSize = 'page',
  extra,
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
      </header>
      {children}
    </div>
  );
}
