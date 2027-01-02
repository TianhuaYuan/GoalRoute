import type { AgentMessageDto } from '../../api/adapter';
import type { TaskStatus } from '../../types';
import type { V2ChatMessage, V2InlineActionCard } from '../workspace/demoData';
import { formatTimestamp } from '../../utils/format';
import { stripSimulatedBanner } from './agui/replySanitizer';

/**
 * 规划助手的「动作」：后端在助手消息的 payload.action 里放一项待确认的变更。
 * 这里逐字段校验后才生成卡片——不信任服务端返回的任意结构，也不替用户补全缺失字段。
 */

const TASK_STATUSES: TaskStatus[] = ['TODO', 'IN_PROGRESS', 'BLOCKED', 'COMPLETED'];
const STATUS_LABEL: Record<TaskStatus, string> = {
  TODO: '待办',
  IN_PROGRESS: '进行中',
  BLOCKED: '受阻',
  COMPLETED: '已完成',
};

const TASK_EDIT_LABELS = {
  title: '任务名称',
  dueDate: '任务期限',
  priority: '优先级',
  plannedMinutes: '预计投入',
  completionCriteria: '完成标准',
} as const;
const GOAL_EDIT_LABELS = {
  title: '目标名称',
  description: '目标描述',
  category: '目标分类',
  priority: '优先级',
  dueDate: '截止日期',
  weeklyAvailableMinutes: '每周投入',
  completionCriteria: '完成标准',
} as const;

export type TaskEditField = keyof typeof TASK_EDIT_LABELS;
export type GoalEditField = keyof typeof GOAL_EDIT_LABELS;

/** 可在对话卡片里确认的动作；其余类型只用于导航或表达意图，不产生写入。 */
export type V2ChatAction =
  | { type: 'task_status'; taskId: string; after: TaskStatus; sourceVersion: string }
  | { type: 'task_edit'; taskId: string; field: TaskEditField; after: string | number | null; sourceVersion: string }
  | { type: 'goal_edit'; goalId: string; field: GoalEditField; after: string | number | null; sourceVersion: string }
  | { type: 'execution_log'; taskId: string; actualMinutes: number; content: string; blockedReason: string | null; idempotencyKey: string }
  | { type: 'reminder_window'; before: number | null; after: number | null };

export interface ParsedV2Action {
  action: V2ChatAction;
  card: V2InlineActionCard;
}

type Raw = Record<string, unknown>;

function isRecord(value: unknown): value is Raw {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const isText = (value: unknown): value is string => typeof value === 'string' && value.trim().length > 0;
const isField = <T extends string>(value: unknown, labels: Record<T, unknown>): value is T =>
  typeof value === 'string' && Object.hasOwn(labels, value);
const isEditableValue = (value: unknown): value is string | number | null =>
  value === null || typeof value === 'string' || (typeof value === 'number' && Number.isFinite(value));
const isDays = (value: unknown): value is number | null =>
  value === null || (typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 30);

function field(label: string, after: unknown, formatter: (value: unknown) => string): { label: string; after: string } {
  return { label, after: formatter(after) };
}

function editValue(value: string | number | null, name: string): string {
  if (value === null || value === '') return '未设置';
  if (name === 'priority') {
    return ({ HIGH: '高', NORMAL: '中', LOW: '低' } as Record<string, string>)[String(value)] ?? String(value);
  }
  if (name === 'plannedMinutes') return `${value} 分钟`;
  if (name === 'weeklyAvailableMinutes') return `${value} 分钟 / 周`;
  return String(value);
}

function baseCard(
  message: AgentMessageDto,
  kind: V2InlineActionCard['kind'],
  title: string,
  subtitle: string,
  targetId: string,
): V2InlineActionCard {
  const result = message.payload?.actionResult;
  const done =
    result === 'saved' || result === 'updated' || result === 'goal_created' || result === 'current_value_matches';
  return {
    id: `${message.messageId}:action`,
    kind,
    title,
    subtitle,
    targetId,
    fields: [],
    ...(done ? { applied: true, appliedVersion: '已生效' } : {}),
  };
}

/**
 * 解析一条助手消息里的动作。返回 null 表示这条消息没有可确认的变更，
 * 或者数据不完整——此时界面只展示消息正文，不提供确认按钮。
 */
export function parseV2Action(message: AgentMessageDto): ParsedV2Action | null {
  const payload = message.payload;
  if (message.role !== 'ASSISTANT' || !isRecord(payload) || payload.generatedByServer !== true) return null;
  const action = payload.action;
  if (!isRecord(action)) return null;

  switch (action.type) {
    case 'task_status': {
      if (!isText(action.taskId) || !isText(action.sourceVersion) || !isText(action.title)) return null;
      if (!TASK_STATUSES.includes(action.before as TaskStatus) || !TASK_STATUSES.includes(action.after as TaskStatus)) return null;
      return {
        action: { type: 'task_status', taskId: action.taskId, after: action.after as TaskStatus, sourceVersion: action.sourceVersion },
        card: {
          ...baseCard(message, 'task_status', '待确认：更新任务状态', action.title, action.taskId),
          fields: [field('任务状态', action.after, (value) => STATUS_LABEL[value as TaskStatus] ?? String(value))],
        },
      };
    }
    case 'task_edit': {
      if (!isText(action.taskId) || !isText(action.sourceVersion) || !isText(action.title)) return null;
      if (!isField(action.field, TASK_EDIT_LABELS) || !isEditableValue(action.after)) return null;
      if (action.field === 'plannedMinutes' ? typeof action.after !== 'number' : action.field !== 'dueDate' && typeof action.after !== 'string') return null;
      return {
        action: { type: 'task_edit', taskId: action.taskId, field: action.field, after: action.after, sourceVersion: action.sourceVersion },
        card: {
          ...baseCard(message, 'task_status', '待确认：修改任务', action.title, action.taskId),
          fields: [field(TASK_EDIT_LABELS[action.field], action.after, (value) => editValue(value as string | number | null, action.field as string))],
        },
      };
    }
    case 'goal_edit': {
      if (!isText(action.goalId) || !isText(action.sourceVersion)) return null;
      if (!isField(action.field, GOAL_EDIT_LABELS) || !isEditableValue(action.after)) return null;
      if (action.after === null ? action.field === 'title' || action.field === 'priority' : action.field === 'weeklyAvailableMinutes' ? typeof action.after !== 'number' : typeof action.after !== 'string') return null;
      return {
        action: { type: 'goal_edit', goalId: action.goalId, field: action.field, after: action.after, sourceVersion: action.sourceVersion },
        card: {
          ...baseCard(message, 'task_status', '待确认：修改目标', '这项修改会写入目标信息', action.goalId),
          fields: [field(GOAL_EDIT_LABELS[action.field], action.after, (value) => editValue(value as string | number | null, action.field as string))],
        },
      };
    }
    case 'execution_log': {
      if (!isText(action.taskId) || !isText(action.title) || !isText(action.idempotencyKey) || !isText(action.content)) return null;
      if (typeof action.actualMinutes !== 'number' || !Number.isInteger(action.actualMinutes) || action.actualMinutes < 0) return null;
      if (!(action.blockedReason === null || typeof action.blockedReason === 'string')) return null;
      return {
        action: {
          type: 'execution_log',
          taskId: action.taskId,
          actualMinutes: action.actualMinutes,
          content: action.content,
          blockedReason: action.blockedReason,
          idempotencyKey: action.idempotencyKey,
        },
        card: {
          ...baseCard(message, 'execution_log', '待确认：追加执行记录', action.title, action.taskId),
          fields: [
            { label: '投入时长', after: `${action.actualMinutes} 分钟` },
            { label: '记录类型', after: action.blockedReason ? '受阻原因' : '完成内容' },
            { label: '备注说明', after: action.blockedReason ?? action.content },
          ],
        },
      };
    }
    case 'reminder_window': {
      if (!isDays(action.before) || !isDays(action.after) || action.before === action.after) return null;
      return {
        action: { type: 'reminder_window', before: action.before, after: action.after },
        card: {
          ...baseCard(message, 'task_status', '待确认：调整临期提醒范围', '影响「今天」页的提醒范围', 'reminder-window'),
          fields: [{ label: '提醒范围', after: action.after === null ? '系统默认' : `提前 ${action.after} 天` }],
        },
      };
    }
    // goal_choice / goal_handoff / goal_creation / plan_review 只用于导航或表达意图，不在卡片里确认
    default:
      return null;
  }
}

/** 助手请求查看方案时携带的意图；用于从卡片跳到路线星图。 */
export function planReviewIntent(message: AgentMessageDto): string | null {
  const payload = message.payload;
  const action = payload?.action;
  if (message.role !== 'ASSISTANT' || !isRecord(payload) || payload.generatedByServer !== true) return null;
  if (!isRecord(action) || action.type !== 'plan_review' || !isText(action.intent)) return null;
  return action.intent.slice(0, 2000);
}

/**
 * 把后端会话消息转成界面消息。工具与系统消息不展示；
 * 没有正文也没有可确认动作的助手消息同样跳过。
 */
export function toV2ChatMessages(messages: AgentMessageDto[]): V2ChatMessage[] {
  const result: V2ChatMessage[] = [];
  for (const message of messages) {
    if (message.role !== 'USER' && message.role !== 'ASSISTANT') continue;
    const parsed = parseV2Action(message);
    const reviewIntent = parsed ? null : planReviewIntent(message);
    const planCard: V2InlineActionCard | undefined = reviewIntent
      ? {
          id: `${message.messageId}:plan_review`,
          kind: 'plan_review',
          title: '待确认：前往路线图生成并审阅方案',
          subtitle: reviewIntent,
          targetId: message.sessionId,
          fields: [],
        }
      : undefined;
    const actionCard = parsed?.card ?? planCard;
    const cleanContent =
      message.role === 'ASSISTANT' ? stripSimulatedBanner(message.content) : message.content;
    if (!cleanContent.trim() && !actionCard) continue;
    result.push({
      id: message.messageId,
      role: message.role === 'USER' ? 'user' : 'assistant',
      content: cleanContent,
      timestamp: formatTimestamp(message.createdAt),
      ...(actionCard ? { actionCard } : {}),
    });
  }
  return result;
}
