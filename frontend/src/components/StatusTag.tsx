import { Tag } from 'antd';
import type { ReactNode } from 'react';
import type { PriorityLabel, TaskStatus } from '../types';

/**
 * 状态与优先级的统一表达层。
 * 依据 docs/design/05-visual-direction-and-tokens.md（T25–T28）与
 * docs/design/07-component-specifications.md §0：状态必须「文字 + 底色」成对出现，
 * 颜色只表达语义、不做装饰；受阻（琥珀实底）与临期（琥珀虚描边）用形态区分，
 * 逾期（砖红实底）单独一档，避免在真实演示数据里糊成一片。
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
    <Tag variant="filled" className={`gr-status-tag gr-status-tag--${tone}`} data-tone={tone}>
      <span className="gr-status-tag__dot" aria-hidden="true" />
      <span>{text}</span>
    </Tag>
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
      className={`gr-status-dot gr-status-dot--${tone}`}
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
    <Tag
      variant="filled"
      className={`gr-priority gr-priority--${rank}`}
      aria-label={`优先级 ${priority}`}
    >
      {priority}
    </Tag>
  );
}
