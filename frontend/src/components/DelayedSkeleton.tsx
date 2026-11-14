import { useEffect, useState } from 'react';
import { Skeleton } from './ui/skeleton';

/**
 * 首屏读取的骨架屏延迟：300ms 内返回就直接出内容，避免闪一下骨架。
 * 骨架形状按真实版式铺（KPI 行 / 卡片 / 表格行），不做转圈。
 */
export const SKELETON_DELAY_MS = 300;

export function useDelayedFlag(active: boolean, delay = SKELETON_DELAY_MS): boolean {
  const [elapsed, setElapsed] = useState(false);

  useEffect(() => {
    if (!active) {
      setElapsed(false);
      return;
    }
    const timer = window.setTimeout(() => setElapsed(true), delay);
    return () => window.clearTimeout(timer);
  }, [active, delay]);

  return active && elapsed;
}

interface DelayedSkeletonProps {
  /** 读取是否仍在进行。读完后组件立即消失，内容直接出现。 */
  active: boolean;
  /** 骨架屏的无障碍说明，同时作为 role=status 的名称。 */
  label: string;
  rows?: number;
  /**
   * block：KPI + 卡片 + 表格三段骨架；table：只铺表格行。
   * 两者都只做静默占位，不做计数或循环装饰。
   */
  variant?: 'block' | 'table';
}

export function DelayedSkeleton({ active, label, rows = 3, variant = 'block' }: DelayedSkeletonProps) {
  const visible = useDelayedFlag(active);
  if (!visible) return null;

  const rowKeys = Array.from({ length: rows }, (_, index) => `row-${index}`);

  return (
    <div role="status" aria-label={label} data-testid="delayed-skeleton" data-variant={variant}>
      {variant === 'table' ? (
        <div className="flex flex-col gap-3" aria-hidden="true">
          <Skeleton className="h-9 w-full rounded-sm" />
          {rowKeys.map((key) => (
            <Skeleton key={key} className="h-12 w-full rounded-sm" />
          ))}
        </div>
      ) : (
        <div className="flex flex-col gap-8" aria-hidden="true">
          <div className="grid grid-cols-4 gap-6 border-y border-[var(--gr-hairline)] py-4">
            {rowKeys.slice(0, 4).length > 0
              ? Array.from({ length: 4 }, (_, index) => (
                  <div key={`kpi-${index}`} className="flex flex-col gap-2">
                    <Skeleton className="h-3 w-16 rounded-sm" />
                    <Skeleton className="h-7 w-12 rounded-sm" />
                    <Skeleton className="h-3 w-20 rounded-sm" />
                  </div>
                ))
              : null}
          </div>
          <Skeleton className="h-44 w-full rounded-lg" />
          <div className="flex flex-col gap-3">
            <Skeleton className="h-5 w-32 rounded-sm" />
            {rowKeys.map((key) => (
              <Skeleton key={key} className="h-10 w-full rounded-sm" />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
