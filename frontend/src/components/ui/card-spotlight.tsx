// 来源：Aceternity UI（许可证未核实；用户已授权「可借鉴思路和代码」）
// 原路径：components/ui/card-spotlight.tsx
// 改动：去掉 framer-motion 的 spotlight 位移；改成 CSS 变量驱动的鼠标跟随，
// 静态时完全不可见，只在悬停时出现一次柔光。仅用于逾期/受阻卡片。

import { useState, type ComponentProps, type MouseEvent } from 'react';
import { cn } from '@/lib/utils';

interface CardSpotlightProps extends ComponentProps<'div'> {
  /** 非逾期/受阻卡片传 true：不挂鼠标监听，也不渲染柔光。 */
  disabled?: boolean;
  /** 内层内容容器的布局类（外层只负责定位与光斑）。 */
  contentClassName?: string;
}

export function CardSpotlight({
  className,
  contentClassName,
  children,
  disabled = false,
  ...props
}: CardSpotlightProps) {
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);

  const onMove = (event: MouseEvent<HTMLDivElement>) => {
    if (disabled) return;
    const box = event.currentTarget.getBoundingClientRect();
    setPos({ x: event.clientX - box.left, y: event.clientY - box.top });
  };

  return (
    <div
      onMouseMove={onMove}
      onMouseLeave={() => setPos(null)}
      className={cn('group/spotlight relative', className)}
      {...props}
    >
      {!disabled && pos ? (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 rounded-[inherit] opacity-0 transition-opacity duration-100 group-hover/spotlight:opacity-100"
          style={{
            background: `radial-gradient(240px circle at ${pos.x}px ${pos.y}px, color-mix(in oklab, var(--gr-brick) 12%, transparent), transparent 70%)`,
          }}
        />
      ) : null}
      <div className={cn('relative', contentClassName)}>{children}</div>
    </div>
  );
}
