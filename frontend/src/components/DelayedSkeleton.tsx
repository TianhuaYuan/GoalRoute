import { Skeleton } from 'antd';
import { useEffect, useState } from 'react';

/** 首屏读取的骨架屏延迟：300ms 内返回就直接出内容，避免闪一下骨架。 */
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
   * block：整页段落骨架；table：按表格行高铺出的列表骨架。
   * 两者都只做静默占位，不做计数或循环装饰（12-* 的「不要」清单）。
   */
  variant?: 'block' | 'table';
}

/**
 * 只有读取超过 300ms 才显示骨架屏；快速返回时什么都不渲染，避免闪烁。
 * 页面无数据可读时用这个替代 Spin。
 */
export function DelayedSkeleton({ active, label, rows = 3, variant = 'block' }: DelayedSkeletonProps) {
  const visible = useDelayedFlag(active);
  if (!visible) return null;

  return (
    <div role="status" aria-label={label} data-testid="delayed-skeleton" data-variant={variant}>
      {variant === 'table' ? (
        <div className="gr-skeleton-table" aria-hidden="true">
          {Array.from({ length: rows }, (_, index) => (
            <span className="gr-skeleton gr-skeleton-table__row" key={index} />
          ))}
        </div>
      ) : (
        <Skeleton active title={{ width: '40%' }} paragraph={{ rows }} />
      )}
    </div>
  );
}
