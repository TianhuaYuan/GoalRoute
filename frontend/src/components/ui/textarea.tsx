// 来源：shadcn/ui（MIT，https://github.com/shadcn-ui/ui）
// 原路径：apps/v4/registry/new-york-v4/ui/textarea.tsx
// 改动：无，仅沿用项目的 input 描边与 focus ring token。

import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils';

export function Textarea({ className, ...props }: ComponentProps<'textarea'>) {
  return (
    <textarea
      className={cn(
        'flex min-h-[76px] w-full rounded-sm border border-input bg-background px-3 py-2 text-sm text-foreground',
        'placeholder:text-muted-foreground outline-none transition-colors',
        'focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1',
        'aria-invalid:border-destructive aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40',
        'disabled:cursor-not-allowed disabled:opacity-50',
        className,
      )}
      {...props}
    />
  );
}
