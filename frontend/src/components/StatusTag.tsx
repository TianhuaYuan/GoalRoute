import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { Badge } from './ui/badge';
import { Select, type SelectOption } from './ui/select';
import type { PriorityLabel, TaskStatus } from '../types';

/**
 * 状态与优先级的统一表达层。
 * 形态取自 shadcn Badge（圆角胶囊 + 文字/底色成对），配色只引用主题 token：
 * 中性灰承载待办/已完成，单一强调色承载进行中，琥珀与砖红仅用于受阻/逾期这类例外。
 */
export type StatusTone = 'todo' | 'progress' | 'blocked' | 'done' | 'overdue' | 'due-soon';

const STATUS_TONE: Record<TaskStatus, StatusTone> = {
  TODO: 'todo',
  IN_PROGRESS: 'progress',
  BLOCKED: 'blocked',
  COMPLETED: 'done',
};

const TONE_LABEL: Record<StatusTone, string> = {
  todo: '待办',
  progress: '进行中',
  blocked: '受阻',
  done: '已完成',
  overdue: '逾期',
  'due-soon': '3 天内到期',
};

const TONE_CLASS: Record<StatusTone, string> = {
  todo: 'border-border bg-muted text-muted-foreground',
  progress: 'border-accent-strong/30 bg-accent-strong/10 text-accent-strong',
  blocked: 'border-[var(--gr-caution-border)] bg-[var(--gr-caution-bg)] text-[var(--gr-caution-fg)]',
  done: 'border-[var(--gr-success-border)] bg-[var(--gr-success-bg)] text-[var(--gr-success-fg)]',
  overdue: 'border-[var(--gr-danger-border)] bg-[var(--gr-danger-bg)] font-semibold text-[var(--gr-danger-fg)]',
  'due-soon': 'border-[var(--gr-warning-border)] bg-[var(--gr-warning-bg)] text-[var(--gr-warning-fg)]',
};

const TONE_DOT_CLASS: Record<StatusTone, string> = {
  todo: 'bg-muted-foreground',
  progress: 'bg-[var(--gr-accent)]',
  blocked: 'bg-[var(--gr-caution-fg)]',
  done: 'bg-[var(--gr-success-fg)]',
  overdue: 'bg-[var(--gr-danger-fg)]',
  'due-soon': 'bg-[var(--gr-warning-fg)]',
};

/**
 * 进度摘要里的状态小方块：与圆点同属状态色族，但用 --gr-status-* 的饱和档，
 * 保证 6px 方块在浅底上仍可辨。映射只留这一份，页面不再各抄一张表。
 */
const STATUS_FILL_CLASS: Record<TaskStatus, string> = {
  TODO: 'bg-[var(--gr-status-todo)]',
  IN_PROGRESS: 'bg-[var(--gr-status-in-progress)]',
  BLOCKED: 'bg-[var(--gr-status-blocked)]',
  COMPLETED: 'bg-[var(--gr-status-completed)]',
};

export function statusFillClass(status: TaskStatus): string {
  return STATUS_FILL_CLASS[status];
}

/** 可编辑状态胶囊与只读徽章共用同一套语义色，避免看板/任务表出现两套配色。 */
const TONE_SELECT_CLASS: Record<TaskStatus, string> = {
  TODO: 'border-transparent bg-muted text-muted-foreground',
  IN_PROGRESS: 'border-transparent bg-[var(--gr-primary-bg)] text-[var(--gr-accent)]',
  BLOCKED: 'border-transparent bg-[var(--gr-caution-bg)] text-[var(--gr-caution-fg)]',
  COMPLETED: 'border-transparent bg-[var(--gr-success-bg)] text-[var(--gr-success-fg)]',
};

export function statusTone(status: TaskStatus): StatusTone {
  return STATUS_TONE[status];
}

interface StatusTagProps {
  tone: StatusTone;
  /** 覆盖默认文案；不传时用六态标准文案。 */
  children?: ReactNode;
}

export function StatusTag({ tone, children }: StatusTagProps) {
  const text = children ?? TONE_LABEL[tone];
  return (
    <Badge variant="outline" className={TONE_CLASS[tone]} data-tone={tone}>
      <span>{text}</span>
    </Badge>
  );
}

interface TaskStatusTagProps {
  status: TaskStatus;
}

/** 任务四态的只读标签；行内可编辑时仍用 Select，本组件用于提醒与汇总。 */
export function TaskStatusTag({ status }: TaskStatusTagProps) {
  return <StatusTag tone={statusTone(status)} />;
}

interface TaskStatusSelectProps {
  status: TaskStatus;
  options: SelectOption[];
  onChange: (next: TaskStatus) => void;
  ariaLabel: string;
  disabled?: boolean;
  className?: string;
}

/**
 * 任务状态的可编辑胶囊：看板卡片与任务表共用，配色由 TONE_SELECT_CLASS 统一提供。
 * 高度 24px、最小宽 72px 且不换行，刚好放进任务表 96px 状态列（左右各 12px 内边距）。
 */
export function TaskStatusSelect({
  status,
  options,
  onChange,
  ariaLabel,
  disabled,
  className,
}: TaskStatusSelectProps) {
  return (
    <Select
      value={status}
      options={options}
      onChange={(next) => onChange(next as TaskStatus)}
      ariaLabel={ariaLabel}
      disabled={disabled}
      size="sm"
      className={cn(
        'h-6 w-auto min-w-[72px] gap-1 whitespace-nowrap rounded-full px-2 text-2xs',
        TONE_SELECT_CLASS[status],
        className,
      )}
    />
  );
}

interface StatusDotProps {
  tone: StatusTone;
  /** 传入后圆点按图片语义朗读；不传时对读屏隐藏（旁边已有文字）。 */
  label?: string;
}

export function StatusDot({ tone, label }: StatusDotProps) {
  return (
    <span
      className={`inline-block size-1.5 shrink-0 rounded-full ${TONE_DOT_CLASS[tone]}`}
      data-tone={tone}
      aria-hidden={label ? undefined : true}
      role={label ? 'img' : undefined}
      aria-label={label}
    />
  );
}

const PRIORITY_RANK: Record<PriorityLabel, 'high' | 'mid' | 'low'> = {
  高: 'high',
  中: 'mid',
  低: 'low',
};

const PRIORITY_CLASS: Record<'high' | 'mid' | 'low', string> = {
  high: 'border-transparent bg-primary text-primary-foreground',
  mid: 'border-border bg-transparent text-muted-foreground',
  low: 'border-transparent bg-transparent font-normal text-muted-foreground',
};

interface PriorityTagProps {
  priority: PriorityLabel;
}

/**
 * 优先级用中性灰阶（实底 / 描边 / 纯文字）区分，不复用语义色，
 * 避免与逾期、受阻、临期在真实数据里互相干扰。
 */
export function PriorityTag({ priority }: PriorityTagProps) {
  const rank = PRIORITY_RANK[priority];
  return (
    <Badge
      variant="outline"
      className={`h-5 px-1.5 text-2xs ${PRIORITY_CLASS[rank]}`}
      data-rank={rank}
      aria-label={`优先级 ${priority}`}
    >
      {priority}
    </Badge>
  );
}
