import type { ReactNode } from 'react';
import { Badge } from './ui/badge';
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
  overdue: '已逾期',
  'due-soon': '即将到期',
};

const TONE_CLASS: Record<StatusTone, string> = {
  todo: 'border-border bg-muted text-muted-foreground',
  progress: 'border-accent-strong/30 bg-accent-strong/10 text-accent-strong',
  blocked: 'border-amber-600/30 bg-amber-600/10 text-amber-700 dark:text-amber-400',
  done: 'border-transparent bg-muted font-normal text-muted-foreground',
  overdue: 'border-destructive/30 bg-destructive/10 font-semibold text-destructive',
  'due-soon': 'border-dashed border-amber-600/50 bg-transparent text-amber-700 dark:text-amber-400',
};

const TONE_DOT_CLASS: Record<StatusTone, string> = {
  todo: 'bg-muted-foreground',
  progress: 'bg-accent-strong',
  blocked: 'bg-amber-600 dark:bg-amber-400',
  done: 'border border-muted-foreground/70 bg-transparent',
  overdue: 'bg-destructive',
  'due-soon': 'bg-amber-600 dark:bg-amber-400',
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
      <span className={`size-1.5 shrink-0 rounded-sm ${TONE_DOT_CLASS[tone]}`} aria-hidden="true" />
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

interface StatusDotProps {
  tone: StatusTone;
  /** 传入后圆点按图片语义朗读；不传时对读屏隐藏（旁边已有文字）。 */
  label?: string;
}

export function StatusDot({ tone, label }: StatusDotProps) {
  return (
    <span
      className={`inline-block size-2 shrink-0 rounded-sm ${TONE_DOT_CLASS[tone]}`}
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
      className={`h-5 px-1.5 text-[11px] ${PRIORITY_CLASS[rank]}`}
      data-rank={rank}
      aria-label={`优先级 ${priority}`}
    >
      {priority}
    </Badge>
  );
}
