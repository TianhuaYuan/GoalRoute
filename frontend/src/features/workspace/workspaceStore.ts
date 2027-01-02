import confetti from 'canvas-confetti';
import { toast } from 'sonner';
import type { GoalInput, LogOutcome, TaskStatus } from '../../types';
import type { ChatState } from '../assistant/agui/chatState';
import type { GoalRouteWhiteboxEvent } from '../assistant/agui/wsClient';
import type { V2WeekPoint } from '../goals/goalMappers';
import type {
  V2ChatSession,
  V2GoalSummary,
  V2InlineActionCard,
  V2ProposalItem,
  V2ExecutionLogItem,
  V2TaskItem,
} from './demoData';

/**
 * v2 工作台的数据源接口。界面只依赖这份契约：
 * - 演示构建使用内存数据（`useDemoWorkspaceStore`）；
 * - 接口构建使用 TanStack Query 调真实后端（`useApiWorkspaceStore`）。
 */

/** 各项操作在当前数据源下是否可用。不可用的入口由界面隐藏或改走真实路径，不做假成功。 */
export interface V2Capabilities {
  /** 创建目标的方式：演示构建在侧栏只填标题，接口构建需要完整字段的表单 */
  goalCreation: 'inline' | 'form';
  /** 时间轴快捷添加任务并直接写入（真实接口的任务只能经方案确认写入） */
  quickAddTask: boolean;
  /** 悬停排期条微调任务日期 */
  shiftTaskDate: boolean;
  /** 从待审方案中移除一条新增建议 */
  removeProposalDiff: boolean;
  /** 底部指令栏：按指令生成调整方案 */
  routePrompt: boolean;
  /** 规划助手对话 */
  chat: boolean;
  /** 方案应用后可撤销 */
  undoApply: boolean;
  /** 播放推演动画（演示叙事，不对应真实计算） */
  simulation: boolean;
  /** 效能复盘：趋势、每日分布与雷达图是否已有真实数据来源 */
  review: boolean;
}

/** 效能复盘使用的真实序列，由日历接口的周汇总与执行记录推导；演示构建为 null。 */
export interface V2Analytics {
  weeks: V2WeekPoint[];
  /** 本周周一到周日的执行投入，单位分钟 */
  dailyMinutes: number[];
  /** 本周计划是否不超过可用时间；没有周数据时为 null */
  weekWithinCapacity: boolean | null;
}

export interface V2WorkspaceStore {
  goals: V2GoalSummary[];
  /** 全部目标的任务，供「今天」视图使用 */
  allTasks: V2TaskItem[];
  activeGoalId: string | null;
  /** 当前目标下的任务与执行记录 */
  tasks: V2TaskItem[];
  logs: V2ExecutionLogItem[];
  /** 当前目标的方案：优先待审方案，否则为最近一份；没有时为 null */
  proposal: V2ProposalItem | null;
  sessions: V2ChatSession[];
  /** 当前会话；列表项只含标题，带消息的完整会话由 chatSession 提供 */
  activeSessionId: string | null;
  /** 当前会话的完整内容（含消息）；接口构建下尚未加载时为 null */
  chatSession: V2ChatSession | null;
  /** 会话列表或当前会话是否仍在加载 */
  chatLoading: boolean;
  /** 正在等待助手回复的会话 id */
  replyingSessionId: string | null;
  /** 流式回复中的实时文本 */
  streamingText: string | null;
  /** 实时 AG-UI WS 白盒事件流（真实后端模式由 useApiChatStore 产出） */
  chatWhiteboxEvents?: GoalRouteWhiteboxEvent[];
  /** 实时 AG-UI WS 归约后的会话流状态 */
  chatStreamState?: ChatState;
  canUndoApply: boolean;
  /** 首次加载目标列表与当前目标详情 */
  loading: boolean;
  loadError: string | null;
  /** 加载失败的原因是登录失效，此时应引导重新登录而不是重试 */
  sessionExpired: boolean;
  /** 是否正在请求规划助手生成方案 */
  generating: boolean;
  /** 效能复盘的真实数据序列；没有时使用演示序列 */
  analytics: V2Analytics | null;
  capabilities: V2Capabilities;
  retryLoad: () => void;
  selectGoal: (goalId: string) => void;
  selectSession: (sessionId: string) => void;
  /** 创建目标；返回 false 表示保存失败 */
  createGoal: (input: GoalInput) => Promise<boolean>;
  newChat: () => void;
  confirmProposal: () => Promise<void>;
  rejectProposal: () => Promise<void>;
  undoProposal: () => void;
  removeProposalDiff: (diffId: string) => Promise<void>;
  setTaskStatus: (taskId: string, status: TaskStatus) => Promise<void>;
  toggleTaskComplete: (taskId: string) => Promise<void>;
  shiftTaskDate: (taskId: string, deltaDays: number) => Promise<void>;
  addTask: (title: string, dueDate: string, plannedMinutes: number) => Promise<void>;
  addExecutionLog: (taskId: string, minutes: number, outcome: LogOutcome, note: string) => Promise<void>;
  /** 按指令请求调整方案；返回给用户看的一句说明 */
  sendRoutePrompt: (text: string) => Promise<string | null>;
  /** 为当前目标起草初始排期方案 */
  startPlanning: () => Promise<void>;
  /** 发送消息；返回 false 表示消息没有发出，调用方不应清空输入框 */
  sendChat: (content: string) => Promise<boolean>;
  confirmInlineAction: (messageId: string, card: V2InlineActionCard) => Promise<void>;
  /** 最后一条助手回复没有生成（模型调用失败等）时，重新请求一次回复 */
  retryReply: () => Promise<void>;
}

/** 方案应用成功后的里程碑反馈；测试环境不触发礼花。 */
export function celebrateMilestone(): void {
  if (typeof window === 'undefined' || navigator.userAgent.includes('jsdom')) return;
  confetti({ particleCount: 70, spread: 68, origin: { y: 0.25 } });
}

/** 当前数据源不支持的写操作兜底：如实提示，不静默成功。 */
export async function unsupportedAction(action: string): Promise<void> {
  toast(`当前数据源暂不支持「${action}」`);
}
