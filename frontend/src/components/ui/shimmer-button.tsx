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
        'gr-shimmer-button relative inline-flex h-9 items-center justify-center gap-2 overflow-hidden rounded-md',
        'bg-[var(--gr-ink)] px-4 text-sm font-medium text-[var(--gr-canvas)]',
        'transition-transform duration-150 active:scale-[0.985] disabled:cursor-not-allowed disabled:opacity-50',
        className,
      )}
      {...props}
    >
      <span aria-hidden="true" className="gr-shimmer-button__sheen" />
      <span className="relative z-10 inline-flex items-center gap-2">{children}</span>
    </button>
  );
}
