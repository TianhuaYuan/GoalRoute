import { Fragment, type ReactNode } from 'react';
import { ChevronRight } from 'lucide-react';
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from '@/components/ui/breadcrumb';
import { cn } from '@/lib/utils';

export interface PageBreadcrumbItem {
  title?: ReactNode;
}

interface PageContainerProps {
  title: string;
  /** 标题只给读屏和 SEO，不占视觉首屏（详情页用面包屑承担视觉标题） */
  srOnlyTitle?: boolean;
  /**
   * 页头标题档位。默认 page（28/36）承担视觉主角；
   * 以数值为主角的页面（统计）用 section（24/32）让位，避免首屏出现两个 28。
   */
  headingSize?: 'page' | 'section';
  breadcrumb?: PageBreadcrumbItem[];
  extra?: ReactNode;
  children: ReactNode;
}

export function PageContainer({
  title,
  srOnlyTitle,
  headingSize = 'page',
  breadcrumb,
  extra,
  children,
}: PageContainerProps) {
  const trail = breadcrumb ?? [];

  return (
    <div className="w-full">
      <header className="mb-6 flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
        <div className="min-w-0">
          {trail.length > 0 ? (
            <Breadcrumb className="mb-2" aria-label="页面路径">
              <BreadcrumbList className="gap-1 text-xs text-muted-foreground">
                {trail.map((item, index) => {
                  const isLast = index === trail.length - 1;
                  return (
                    <Fragment key={index}>
                      <BreadcrumbItem className="gap-1">
                        {isLast ? (
                          <BreadcrumbPage className="text-xs text-foreground">{item.title}</BreadcrumbPage>
                        ) : (
                          <span className="inline-flex min-h-6 items-center [&_a]:inline-flex [&_a]:min-h-6 [&_a]:items-center [&_a]:transition-colors [&_a:hover]:text-foreground">
                            {item.title}
                          </span>
                        )}
                      </BreadcrumbItem>
                      {isLast ? null : (
                        <BreadcrumbSeparator className="text-muted-foreground/50">
                          <ChevronRight className="size-3" />
                        </BreadcrumbSeparator>
                      )}
                    </Fragment>
                  );
                })}
              </BreadcrumbList>
            </Breadcrumb>
          ) : null}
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
