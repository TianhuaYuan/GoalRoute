// Copied from llm-agent-x/llm-agent-x (MIT)，mission-control-ui/src/lib/types.ts（Task / HumanDirective / CurrentQuestion / ExecutionLogEntry），然后按 GoalRoute 适配。
/** 任务图（DAG）数据结构：与 llm-agent-x mission-control 的 Task 接口保持一致，字段改为 camelCase。 */

export interface HumanDirective {
  instruction?: string;
  [key: string]: unknown;
}

export interface CurrentQuestion {
  question?: string;
  priority?: number;
  details: Record<string, unknown>;
  [key: string]: unknown;
}

export type ExecutionLogEntryType = 'thought' | 'tool_call' | 'tool_result' | 'final_answer' | 'error';

export interface ExecutionLogEntry {
  type: ExecutionLogEntryType;
  content?: string;
  toolName?: string;
  args?: Record<string, unknown>;
  result?: unknown;
  timestamp?: string;
}

export type TaskDagStatus =
  | 'pending'
  | 'running'
  | 'complete'
  | 'failed'
  | 'paused_by_human'
  | 'planning'
  | 'proposing'
  | 'waiting_for_children'
  | 'waiting_for_user_response';

export interface TaskDagTask {
  id: string;
  desc: string;
  status: TaskDagStatus | string;
  /** 依赖任务 id：依赖完成后才能开始（实线边） */
  deps: string[];
  result: string | null;
  humanDirective: HumanDirective | null;
  currentQuestion: CurrentQuestion | null;
  parent?: string;
  tags: string[];
  executionLog: ExecutionLogEntry[];
}
