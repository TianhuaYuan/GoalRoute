// 来源：Magic UI（MIT，https://github.com/magicuicomponents/magicui）
// 原路径：registry/magicui/shimmer-button.tsx
// 改动：去掉 cva 变体，改成项目 size/variant 语义；微光只在按钮文字下方扫过一次
// （animation-iteration-count: 1），不做无限循环装饰。全站只用于「确认并应用」。

import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils';

export function ShimmerButton({ className, children, ...props }: ComponentProps<'button'>) {
  return (
    <button
      className={cn(
        'gr-shimmer-button relative inline-flex h-8 items-center justify-center gap-2 overflow-hidden rounded-control',
        'bg-[var(--gr-ink)] px-3 text-[14px] leading-5 font-medium text-[var(--gr-canvas)]',
        'transition-colors duration-[80ms] disabled:cursor-not-allowed disabled:bg-disabled disabled:text-disabled-foreground',
        className,
      )}
      {...props}
    >
      <span aria-hidden="true" className="gr-shimmer-button__sheen" />
      <span className="relative z-10 inline-flex items-center gap-2">{children}</span>
    </button>
  );
}
