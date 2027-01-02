import type { ReactNode } from 'react';

/** 空间 1 个人助手指挥台的三种协作模式 */
export type AgentMode = 'fast' | 'deep' | 'council';

/** 对应契约 §7.4 `POST /api/v1/agent/missions` 的推演深度 */
export type AgentReasoningDepth = 'fast' | 'balanced' | 'deep';

/** 对应契约 §7.4 任务意图枚举 */
export type AgentMissionIntent =
  | 'replan'
  | 'friction_break'
  | 'daily_brief'
  | 'dream_review'
  | 'ecosystem_sync';

export interface AgentMissionRequest {
  instruction: string;
  goalId?: string | null;
  reasoningDepth?: AgentReasoningDepth;
  notifyWechat?: boolean;
}

export type MissionStepStatus = 'pending' | 'running' | 'done' | 'skipped' | 'error';

export interface MissionStepDto {
  key: string;
  label: string;
  status: MissionStepStatus;
  durationMs: number;
  detail?: string | null;
}

export interface MissionRecalledMemoryDto {
  memoryId: string;
  content: string;
}

export interface MissionAppliedSkillDto {
  skillId: string;
  title: string;
}

export interface MissionMicroStepDto {
  title: string;
  plannedMinutes: number;
  completionCriteria?: string | null;
}

export type MissionSuggestedActionType =
  | 'review_proposal'
  | 'start_5min'
  | 'open_sandbox'
  | 'open_connect';

export interface MissionSuggestedActionDto {
  type: MissionSuggestedActionType;
  label: string;
  payload?: Record<string, unknown>;
}

export interface AgentMissionResponseDto {
  missionId: string;
  intent: AgentMissionIntent;
  headline: string;
  summary: string;
  durationMs: number;
  recalledMemories: MissionRecalledMemoryDto[];
  appliedSkills: MissionAppliedSkillDto[];
  steps: MissionStepDto[];
  proposalId: string | null;
  microSteps: MissionMicroStepDto[];
  suggestedActions: MissionSuggestedActionDto[];
  notifiedWechat?: boolean;
}

export type EnergyLevel = 'peak' | 'steady' | 'recovery';

export interface HomeRhythmMetrics {
  weeklyLoadPercent: number;
  weeklyPlannedHours: number;
  weeklyBudgetHours: number;
  energyLevel: EnergyLevel;
  energyLabel: string;
  energyWindowHint: string;
  streakDays: number;
  optimismRatio: number;
}

export interface FocusTaskItem {
  taskId: string;
  goalId: string;
  goalTitle: string;
  title: string;
  plannedMinutes: number;
  dueLabel: string;
  reasonHint: string;
  status?: 'TODO' | 'IN_PROGRESS' | 'BLOCKED' | 'COMPLETED';
  microSteps?: MissionMicroStepDto[];
}

export interface HomeChecklistLine {
  taskId: string;
  goalId: string;
  goalTitle: string;
  title: string;
  plannedMinutes: number;
  dueLabel: string;
  done?: boolean;
}

export type GuardianAlertActionType =
  | 'open_sandbox'
  | 'friction_break'
  | 'review_plan'
  | 'open_council';

export interface GuardianAlertItem {
  alertId: string;
  goalId: string | null;
  severity: 'info' | 'warning' | 'critical';
  title: string;
  summary: string;
  actionLabel: string;
  actionType: GuardianAlertActionType;
  payload?: Record<string, unknown>;
}

export interface RoutineSignalSummary {
  activeCount: number;
  totalCount: number;
  nextRoutineLabel: string;
  lastRunLabel: string;
}

export interface AgentHomeSignals {
  metrics: HomeRhythmMetrics;
  primaryFocus: FocusTaskItem;
  nextTasks: HomeChecklistLine[];
  alerts: GuardianAlertItem[];
  pendingInboxCount: number;
  pendingInboxSummary: string;
  routines: RoutineSignalSummary;
  syncedAt: string;
}

export interface FrictionBreakResult {
  taskId: string;
  goalId: string;
  diagnosis: string;
  microSteps: MissionMicroStepDto[];
  proposalId: string | null;
}

export type OrbState = 'idle' | 'listening' | 'running' | 'council';

export interface StartFocusPayload {
  taskId: string;
  goalId?: string | null;
  title: string;
  plannedMinutes?: number;
}

export interface AgentHomeCanvasProps {
  /** 用户昵称，缺省时以自然中文问候呈现 */
  userName?: string;
  /** 当前上下文目标 ID（可选） */
  activeGoalId?: string | null;
  /** 每周预算时长（分钟，可选，透传至圆桌剧场） */
  weeklyBudgetMinutes?: number | null;
  /** 可选光核插槽，用于复用全局 LivingEnergyOrb；未传时展示内置 SVG 呼吸光核 */
  orbSlot?: ReactNode;
  /** 主题提示（主要通过全局 --gr-* CSS 变量自适应，同时透传至内置圆桌剧场） */
  dark?: boolean;
  /** 初始指挥台模式，默认 fast */
  initialMode?: AgentMode;
  /** 可选外部初始信号覆盖（未传时自动拉取并平滑回退） */
  initialSignals?: Partial<AgentHomeSignals>;
  /** 可选初始已执行任务（便于预览或恢复上下文） */
  initialMission?: AgentMissionResponseDto | null;
  /** 可选初始圆桌议题（传入后直接在首页下方展开内置圆桌） */
  initialCouncilTopic?: string | null;
  /** 选圆桌发送时触发的外部联动回调 */
  onOpenCouncil?: (topic: string) => void;
  /** 传入 onOpenCouncil 时是否仍在首页下方展开内置圆桌，默认 true */
  embedCouncilInline?: boolean;
  /** 点击「审阅并确认变更」时触发 */
  onReviewProposal?: (proposalId: string, goalId?: string | null) => void;
  /** 点击「立刻专注 5 分钟」时触发 */
  onStartFocus?: (task: StartFocusPayload) => void;
  /** 点击「进入时间沙盘」或风险试算时触发 */
  onOpenSandbox?: (goalId?: string | null) => void;
  /** 点击查看外部连接或集成时触发 */
  onOpenConnect?: () => void;
  /** 点击外部收件箱待确认条时触发 */
  onOpenInbox?: () => void;
  /** 点击例行守护条时触发 */
  onOpenRoutines?: () => void;
  /** 自主任务执行完毕后的通知回调 */
  onMissionComplete?: (mission: AgentMissionResponseDto) => void;
  /** 附加容器类名 */
  className?: string;
}
