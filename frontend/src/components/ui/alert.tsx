// 来源：shadcn/ui（MIT，https://github.com/shadcn-ui/ui）
// 原路径：apps/v4/registry/new-york-v4/ui/alert.tsx
// 改动：只保留页面在用的 info / warning / success / error 四态与 action 插槽；
// 颜色全部走 --gr-* 语义变量，不新增调色。

import { AlertCircle, AlertTriangle, CheckCircle2, Info } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

export type AlertTone = 'info' | 'success' | 'warning' | 'error';

const TONE_ICON = {
  info: Info,
  success: CheckCircle2,
  warning: AlertTriangle,
  error: AlertCircle,
} as const;

const TONE_CLASS: Record<AlertTone, string> = {
  info: 'border-[var(--gr-rule)] bg-[color-mix(in_oklab,var(--gr-neutral-bg)_70%,transparent)] text-foreground',
  success: 'border-[color-mix(in_oklab,var(--gr-accent)_35%,var(--gr-hairline))] bg-[color-mix(in_oklab,var(--gr-accent)_8%,var(--gr-surface))] text-foreground',
  warning: 'border-[color-mix(in_oklab,var(--gr-amber)_35%,var(--gr-hairline))] bg-[color-mix(in_oklab,var(--gr-amber)_8%,var(--gr-surface))] text-foreground',
  error: 'border-[color-mix(in_oklab,var(--gr-brick)_40%,var(--gr-hairline))] bg-[color-mix(in_oklab,var(--gr-brick)_8%,var(--gr-surface))] text-foreground',
};

const TONE_ICON_CLASS: Record<AlertTone, string> = {
  info: 'text-muted-foreground',
  success: 'text-[var(--gr-accent)]',
  warning: 'text-[var(--gr-amber)]',
  error: 'text-[var(--gr-brick)]',
};

interface AlertProps {
  tone?: AlertTone;
  title?: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  className?: string;
}

export function Alert({ tone = 'info', title, description, action, className }: AlertProps) {
  const Icon = TONE_ICON[tone];
  return (
    <div
      role={tone === 'error' ? 'alert' : 'status'}
      className={cn('flex items-start gap-3 rounded-lg border px-3.5 py-3', TONE_CLASS[tone], className)}
    >
      <Icon className={cn('mt-0.5 size-4 shrink-0', TONE_ICON_CLASS[tone])} aria-hidden="true" />
      <div className="min-w-0 flex-1">
        {title ? <p className="m-0 text-sm font-medium leading-5">{title}</p> : null}
        {description ? (
          <div className="mt-0.5 text-xs leading-5 text-muted-foreground">{description}</div>
        ) : null}
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  );
}
