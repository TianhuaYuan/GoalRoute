import type { ReactNode } from 'react';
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
  breadcrumb?: PageBreadcrumbItem[];
  summary?: ReactNode;
  extra?: ReactNode;
  children: ReactNode;
}

export function PageContainer({
  title,
  srOnlyTitle,
  breadcrumb,
  summary,
  extra,
  children,
}: PageContainerProps) {
  const trail = breadcrumb ?? [];

  return (
    <div className="w-full">
      <header className="mb-6 flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
        <div className="min-w-0">
          {trail.length > 0 ? (
            <Breadcrumb className="mb-2">
              <BreadcrumbList className="gap-1 text-xs text-muted-foreground">
                {trail.map((item, index) => {
                  const isLast = index === trail.length - 1;
                  return (
                    <BreadcrumbItem key={index} className="gap-1">
                      {isLast ? (
                        <BreadcrumbPage className="text-xs text-foreground">{item.title}</BreadcrumbPage>
                      ) : (
                        <>
                          <span className="inline-flex min-h-6 items-center [&_a]:inline-flex [&_a]:min-h-6 [&_a]:items-center [&_a]:transition-colors [&_a:hover]:text-foreground">
                            {item.title}
                          </span>
                          <BreadcrumbSeparator className="text-muted-foreground/50">
                            <ChevronRight className="size-3" />
                          </BreadcrumbSeparator>
                        </>
                      )}
                    </BreadcrumbItem>
                  );
                })}
              </BreadcrumbList>
            </Breadcrumb>
          ) : null}
          <h1
            className={cn(
              'm-0 text-2xl leading-[1.25] font-semibold tracking-tight text-foreground',
              'max-md:text-xl',
              srOnlyTitle && 'sr-only'
            )}
          >
            {title}
          </h1>
          {summary ? (
            <p className="mt-1.5 max-w-[720px] text-sm leading-normal text-muted-foreground">{summary}</p>
          ) : null}
        </div>
        {extra ? <div className="flex shrink-0 items-center gap-2">{extra}</div> : null}
      </header>
      {children}
    </div>
  );
}
