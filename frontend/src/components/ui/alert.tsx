// 来源：shadcn/ui（MIT，https://github.com/shadcn-ui/ui）
// 原路径：apps/v4/registry/new-york-v4/ui/alert.tsx
// 改动：只保留页面在用的 info / warning / success / error 四态与 action 插槽；
// 底色统一为中性（card），只用左侧 2px 色条与图标表达语义，避免大面积暖色底。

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
  info: 'border-border border-l-2 border-l-muted-foreground/40 bg-card text-foreground',
  success: 'border-border border-l-2 border-l-accent-strong/60 bg-card text-foreground',
  warning: 'border-border border-l-2 border-l-amber-600/70 bg-card text-foreground',
  error: 'border-border border-l-2 border-l-destructive/70 bg-card text-foreground',
};

const TONE_ICON_CLASS: Record<AlertTone, string> = {
  info: 'text-muted-foreground',
  success: 'text-accent-strong',
  warning: 'text-amber-600 dark:text-amber-400',
  error: 'text-destructive',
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
          <div className="mt-1 max-w-[40em] text-sm leading-[1.6] text-muted-foreground">{description}</div>
        ) : null}
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  );
}
