import { createContext, useContext } from 'react';
import type {
  ChangeCommand,
  DemoState,
  ExecutionLog,
  GoalAudits,
  GoalCalendar,
  GoalInput,
  GoalStats,
  TaskEditInput,
  TaskStatus,
} from './types';

export type DataSource = 'mock' | 'api';

export interface OperationResult {
  ok: boolean;
  message: string;
  code?: string;
}

/**
 * 页面只依赖这份接口：`VITE_DATA_SOURCE=mock` 由 `mock/store.tsx` 实现，
 * `VITE_DATA_SOURCE=api` 由 `api/store.tsx` 实现。两者共享同一个 Context，
 * 页面代码不需要按模式分支。
 */
export interface StoreApi {
  mode: DataSource;
  loading: boolean;
  error: string | null;
  state: DemoState;
  refresh: () => Promise<void>;
  createGoal: (input: GoalInput, sourceMessageId?: string) => Promise<OperationResult>;
  updateGoal: (goalId: string, input: GoalInput) => Promise<OperationResult>;
  setTaskStatus: (taskId: string, status: TaskStatus) => Promise<OperationResult>;
  /** D-2026-11-04-36: field-level edits sharing the same source version lock. */
  updateTask: (taskId: string, input: TaskEditInput) => Promise<OperationResult>;
  addLog: (log: ExecutionLog) => Promise<OperationResult>;
  /** U-10: correct `actualMinutes` and note within the server-side window. */
  correctLog: (
    taskId: string,
    logId: string,
    input: { actualMinutes: number; content: string },
  ) => Promise<OperationResult>;
  getStats: (goalId: string) => Promise<GoalStats>;
  getCalendar: (goalId: string) => Promise<GoalCalendar>;
  getAudits: (goalId: string) => Promise<GoalAudits>;
  reset: () => Promise<void>;
  /** 演示模式一键填充：写入一套可演示的真实数据（目标/阶段/任务/执行记录）。 */
  seedDemoData: () => Promise<OperationResult>;
  /** 演示模式一键清空：只移除演示数据，不影响用户自己的目标。 */
  resetDemoData: () => Promise<OperationResult>;
  updateDraft: (proposalId: string, draft: { summary?: string; commands?: ChangeCommand[] }) => void;
  abandonDraft: (proposalId: string) => void;
  omitOneExistingTask: (proposalId: string) => Promise<string>;
  removeCreateCommand: (proposalId: string, localRef: string) => void;
  recalculate: (proposalId: string) => Promise<OperationResult>;
  confirmShownDiffs: (proposalId: string) => Promise<OperationResult>;
  rejectPending: (proposalId: string) => Promise<OperationResult>;
  generateInitial: (goalId: string, intent?: string, requestId?: string) => Promise<OperationResult>;
  generateAdjustment: (goalId: string, intent?: string, requestId?: string) => Promise<OperationResult>;
}

export const StoreContext = createContext<StoreApi | null>(null);

export function useDemoStore(): StoreApi {
  const value = useContext(StoreContext);
  if (!value) {
    throw new Error('数据存储尚未就绪');
  }
  return value;
}
