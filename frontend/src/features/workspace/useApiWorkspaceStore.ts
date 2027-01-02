import { useRef, useState } from 'react';
import { useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import * as api from '../../api/client';
import {
  commandsFromDiffs,
  describeConfirmation,
  toCommandPayload,
  toDiff,
  type AttemptDto,
  type DiffDto,
  type GoalDetailDto,
  type ProposalDto,
  type ProposalUpdatePayload,
} from '../../api/adapter';
import { clearConfirmationKey, confirmationKey } from '../../confirmation-keys';
import { queryKeys } from '../../shared/api/queryKeys';
import { emitDataMutated } from '../../shared/events/dataBus';
import { addDays, todayISO } from '../../utils/due';
import type { GoalInput, LogOutcome, TaskStatus } from '../../types';
import {
  emptyProposalFor,
  toV2DailyMinutes,
  toV2GoalSummaries,
  toV2Logs,
  toV2Proposal,
  toV2Tasks,
  toV2WeekSeries,
} from '../goals/goalMappers';
import { useApiChatStore } from '../assistant/useApiChatStore';
import type { V2ExecutionLogItem } from './demoData';
import {
  celebrateMilestone,
  unsupportedAction,
  type V2Analytics,
  type V2Capabilities,
  type V2WorkspaceStore,
} from './workspaceStore';

/**
 * 接口构建的数据源：服务端状态经 TanStack Query 读取，写入后按 `goals` 前缀统一失效重取。
 * 每次写入都会推进目标的 sourceVersion，所以写操作一律取当前目标详情里的最新值。
 */

const API_CAPABILITIES: V2Capabilities = {
  goalCreation: 'form',
  quickAddTask: false,
  shiftTaskDate: true,
  removeProposalDiff: true,
  routePrompt: true,
  chat: true,
  undoApply: false,
  simulation: false,
  review: true,
};

const NO_LOGS = new Map<string, V2ExecutionLogItem[]>();
const DEFAULT_DUE_SOON_DAYS = 3;

type TaskPatch = Omit<api.TaskUpdatePayload, 'sourceVersion'>;

function hasEffectiveChange(diffs: DiffDto[]): boolean {
  return diffs.some((diff) => diff.operation === 'CREATE' || diff.operation === 'UPDATE');
}

/** 生成方案后的统一提示：只有「待审且有方案」才算成功，其余如实说明。 */
function describeAttempt(attempt: AttemptDto): string {
  if (attempt.status === 'PENDING_REVIEW' && attempt.proposalId) return '';
  if (attempt.failure?.code === 'SOURCE_VERSION_CONFLICT') {
    return '目标在生成期间发生了变化，这次没有生成方案，请重新发起。';
  }
  if (attempt.status === 'RUNNING') return '方案仍在生成中，请稍后刷新查看。';
  return attempt.failure?.message
    ? `规划助手没有生成可用方案：${attempt.failure.message}`
    : '规划助手这次没有生成可用方案，请调整指令后重试。';
}

export function useApiWorkspaceStore(): V2WorkspaceStore {
  const queryClient = useQueryClient();
  const [selectedGoalId, setSelectedGoalId] = useState<string | null>(null);
  const [generating, setGenerating] = useState(false);
  const mutatingProposalRef = useRef(false);

  const goalsQuery = useQuery({ queryKey: queryKeys.goals, queryFn: api.listGoals });
  const goals = goalsQuery.data ?? [];
  const activeGoalId =
    selectedGoalId && goals.some((goal) => goal.goalId === selectedGoalId)
      ? selectedGoalId
      : goals[0]?.goalId ?? null;

  const detailResults = useQueries({
    queries: goals.map((goal) => ({
      queryKey: queryKeys.goalDetail(goal.goalId),
      queryFn: () => api.getGoal(goal.goalId),
    })),
  });
  const details = new Map<string, GoalDetailDto>();
  detailResults.forEach((result, index) => {
    if (result.data) details.set(goals[index].goalId, result.data);
  });

  const activeDetail = activeGoalId ? details.get(activeGoalId) : undefined;
  const activeTaskDtos = activeDetail?.tasks ?? [];
  const logResults = useQueries({
    queries: activeTaskDtos.map((task) => ({
      queryKey: queryKeys.taskLogs(task.taskId),
      queryFn: () => api.listExecutionLogs(task.taskId),
    })),
  });
  const logsByTask = new Map<string, V2ExecutionLogItem[]>();
  logResults.forEach((result, index) => {
    if (result.data) logsByTask.set(activeTaskDtos[index].taskId, toV2Logs(result.data.items));
  });

  const calendarQuery = useQuery({
    queryKey: queryKeys.goalCalendar(activeGoalId ?? 'none'),
    queryFn: () => api.getGoalCalendar(activeGoalId ?? ''),
    enabled: activeGoalId !== null,
  });
  const proposalsQuery = useQuery({
    queryKey: queryKeys.goalProposals(activeGoalId ?? 'none'),
    queryFn: () => api.listGoalProposals(activeGoalId ?? ''),
    enabled: activeGoalId !== null,
  });

  const today = calendarQuery.data?.today ?? todayISO();
  const dueSoonDays = calendarQuery.data?.dueSoonDays ?? DEFAULT_DUE_SOON_DAYS;
  const tasks = activeDetail ? toV2Tasks(activeDetail, logsByTask, today, dueSoonDays) : [];
  const allTasks = Array.from(details.values()).flatMap((detail) => toV2Tasks(detail, NO_LOGS, today, dueSoonDays));
  const currentWeek = calendarQuery.data?.weeks.find(
    (week) => week.weekStart <= today && today <= week.weekEnd,
  );
  const activeLogs = activeTaskDtos.flatMap((task) => logsByTask.get(task.taskId) ?? []);
  const analytics: V2Analytics | null =
    activeDetail && calendarQuery.data
      ? {
          weeks: toV2WeekSeries(calendarQuery.data.weeks, activeLogs, today),
          dailyMinutes: currentWeek ? toV2DailyMinutes(activeLogs, currentWeek.weekStart) : [],
          weekWithinCapacity: currentWeek
            ? currentWeek.plannedMinutes <=
              (currentWeek.capacityMinutes ?? activeDetail.goal.weeklyAvailableMinutes ?? 0)
            : null,
        }
      : null;
  const activeProposal =
    proposalsQuery.data?.find((item) => item.status === 'PENDING_REVIEW') ?? proposalsQuery.data?.[0] ?? null;

  const activeIndex = goals.findIndex((goal) => goal.goalId === activeGoalId);
  const firstError = goalsQuery.error ?? (activeIndex >= 0 ? detailResults[activeIndex]?.error : undefined);
  const loadError = firstError
    ? api.isAuthError(firstError)
      ? '登录已失效，请重新登录'
      : api.messageOf(firstError)
    : null;
  const sessionExpired = api.isAuthError(firstError);
  const loading = goalsQuery.isPending || (activeGoalId !== null && !loadError && !activeDetail);

  // 目标相关查询都以 `goals` 开头；执行记录挂在 `tasks` 下，需要一并失效
  const refresh = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: queryKeys.goals }),
      queryClient.invalidateQueries({ queryKey: ['tasks'] }),
    ]);

  const chat = useApiChatStore(refresh, activeGoalId);

  const patchTask = async (taskId: string, sourceVersion: string, patch: TaskPatch): Promise<string | null> => {
    try {
      const result = await api.updateTaskStatus(taskId, { sourceVersion, ...patch });
      return result.sourceVersion;
    } catch (caught) {
      toast.error(api.messageOf(caught));
      return null;
    }
  };

  const requestPlan = async (mode: 'INITIAL' | 'ADJUSTMENT', intent?: string): Promise<AttemptDto | null> => {
    if (!activeGoalId) return null;
    setGenerating(true);
    try {
      return await api.createAttempt(activeGoalId, {
        clientRequestId: api.newIdempotencyKey(),
        mode,
        ...(intent ? { intent } : {}),
      });
    } catch (caught) {
      toast.error(api.messageOf(caught));
      return null;
    } finally {
      setGenerating(false);
      await refresh();
    }
  };

  return {
    goals: toV2GoalSummaries(goals, details),
    allTasks,
    activeGoalId,
    tasks,
    logs: activeLogs,
    proposal: activeDetail
      ? activeProposal
        ? toV2Proposal(activeProposal, {
            weeklyCapacityMinutes: activeDetail.goal.weeklyAvailableMinutes ?? 0,
            weekPlannedMinutes: currentWeek?.plannedMinutes ?? 0,
          })
        : emptyProposalFor(activeGoalId ?? '', {
            weeklyPlannedMinutes: currentWeek?.plannedMinutes ?? 0,
            weeklyCapacityMinutes: activeDetail.goal.weeklyAvailableMinutes ?? 0,
          })
      : null,
    sessions: chat.sessions,
    activeSessionId: chat.activeSessionId,
    chatSession: chat.activeSession,
    chatLoading: chat.chatLoading,
    replyingSessionId: chat.replyingSessionId,
    streamingText: chat.streamingText,
    chatWhiteboxEvents: chat.whiteboxEvents,
    chatStreamState: chat.streamState,
    canUndoApply: false,
    loading,
    loadError,
    sessionExpired,
    generating,
    analytics,
    capabilities: API_CAPABILITIES,
    retryLoad: () => {
      void queryClient.refetchQueries({ queryKey: ['tasks'] });
      void queryClient.refetchQueries({ queryKey: queryKeys.goals });
    },
    selectGoal: setSelectedGoalId,
    selectSession: chat.selectSession,
    createGoal: async (input: GoalInput) => {
      try {
        const created = await api.createGoal({
          title: input.title.trim(),
          category: input.category.trim(),
          priority: input.priority,
          dueDate: input.dueDate,
          weeklyAvailableMinutes: input.weeklyAvailableMinutes,
          completionCriteria: input.completionCriteria.trim(),
        });
        setSelectedGoalId(created.goalId);
        toast.success(`已创建目标「${created.title}」`);
        await refresh();
        emitDataMutated('workspace:create_goal', created.goalId);
        return true;
      } catch (caught) {
        toast.error(api.messageOf(caught));
        return false;
      }
    },
    newChat: async () => {
      await chat.newChat();
    },
    confirmProposal: async () => {
      const raw = activeProposal;
      if (!raw || raw.status !== 'PENDING_REVIEW' || mutatingProposalRef.current) return;
      if (activeDetail && raw.sourceVersion !== activeDetail.goal.sourceVersion) {
        toast.error('目标在方案生成后已发生变化，请重新生成方案后再应用');
        return;
      }
      const diffs = raw.diffs.map(toDiff);
      if (!hasEffectiveChange(raw.diffs)) {
        toast.error('这份方案没有可应用的变更');
        return;
      }
      mutatingProposalRef.current = true;
      // 幂等键按（方案，版本）复用：同一版本重试不会重复写入
      const key = confirmationKey(raw.proposalId, raw.proposalRevision);
      try {
        const result = await api.confirmProposal(
          raw.proposalId,
          // 命令由已展示的差异原样重建，摘要沿用服务端文本，否则会被判定为内容不一致
          {
            proposalRevision: raw.proposalRevision,
            sourceVersion: raw.sourceVersion,
            summary: raw.summary,
            commands: commandsFromDiffs(diffs).map(toCommandPayload),
          },
          key,
        );
        const message = describeConfirmation(result);
        if (result.status === 'APPLIED') {
          toast.success(message);
          celebrateMilestone();
          emitDataMutated('workspace:confirm_proposal', activeGoalId ?? undefined);
        } else if (result.status === 'RESULT_PENDING_CHECK' || result.status === 'PROCESSING' || result.status === 'INTERRUPTED_UNCERTAIN') {
          toast(message);
        } else {
          if (result.status === 'FAILED_ROLLED_BACK') {
            clearConfirmationKey(raw.proposalId, raw.proposalRevision);
          }
          toast.error(message);
        }
      } catch (caught) {
        const err = caught as { code?: string };
        // 仅在后端明确返回已回滚错误码时释放旧幂等键；泛化 503 必须保留原键以支持结果对账
        if (err?.code === 'CONFIRMATION_FAILED' || err?.code === 'CONFIRMATION_INTERRUPTED') {
          clearConfirmationKey(raw.proposalId, raw.proposalRevision);
        }
        toast.error(api.messageOf(caught));
      } finally {
        await refresh();
        mutatingProposalRef.current = false;
      }
    },
    rejectProposal: async () => {
      if (!rawPending(activeProposal) || mutatingProposalRef.current) return;
      mutatingProposalRef.current = true;
      try {
        await api.rejectProposal(activeProposal.proposalId, {
          proposalRevision: activeProposal.proposalRevision,
          reason: null,
        });
        toast('已拒绝这份调整方案，计划保持不变');
        emitDataMutated('workspace:reject_proposal', activeGoalId ?? undefined);
      } catch (caught) {
        toast.error(api.messageOf(caught));
      } finally {
        await refresh();
        mutatingProposalRef.current = false;
      }
    },
    undoProposal: () => {},
    removeProposalDiff: async (diffId: string) => {
      if (!rawPending(activeProposal) || mutatingProposalRef.current) return;
      const index = Number(diffId.slice(diffId.lastIndexOf(':') + 1));
      const target = activeProposal.diffs[index];
      if (!target || target.operation !== 'CREATE') return;
      const commands = commandsFromDiffs(activeProposal.diffs.map(toDiff))
        .map(toCommandPayload)
        .filter((command) => !(command.operation === 'CREATE' && command.localRef === target.localRef));
      const payload: ProposalUpdatePayload = {
        proposalRevision: activeProposal.proposalRevision,
        summary: activeProposal.summary,
        commands,
      };
      mutatingProposalRef.current = true;
      try {
        await api.updateProposal(activeProposal.proposalId, payload);
        toast('已从方案中移除这条新增建议');
        emitDataMutated('workspace:remove_proposal_diff', activeGoalId ?? undefined);
      } catch (caught) {
        toast.error(api.messageOf(caught));
      } finally {
        await refresh();
        mutatingProposalRef.current = false;
      }
    },
    setTaskStatus: async (taskId: string, status: TaskStatus) => {
      const task = activeDetail?.tasks.find((item) => item.taskId === taskId);
      const version = activeDetail?.goal.sourceVersion;
      if (!task || !version || task.status === status) return;
      const next = await patchTask(taskId, version, { status });
      await refresh();
      if (next) emitDataMutated('workspace:set_task_status', activeGoalId ?? undefined);
    },
    toggleTaskComplete: async (taskId: string) => {
      const task = activeDetail?.tasks.find((item) => item.taskId === taskId);
      let version = activeDetail?.goal.sourceVersion;
      if (!task || !version) return;
      if (task.status === 'COMPLETED') {
        const next = await patchTask(taskId, version, { status: 'TODO' });
        await refresh();
        if (next) emitDataMutated('workspace:toggle_task_complete', activeGoalId ?? undefined);
        return;
      }
      // 后端状态机不允许待办、受阻直接完成，需要先进入进行中
      if (task.status !== 'IN_PROGRESS') {
        const next = await patchTask(taskId, version, { status: 'IN_PROGRESS' });
        if (!next) {
          void refresh();
          return;
        }
        version = next;
      }
      const completed = await patchTask(taskId, version, { status: 'COMPLETED' });
      await refresh();
      if (completed) emitDataMutated('workspace:toggle_task_complete', activeGoalId ?? undefined);
    },
    shiftTaskDate: async (taskId: string, deltaDays: number) => {
      const task = activeDetail?.tasks.find((item) => item.taskId === taskId);
      const version = activeDetail?.goal.sourceVersion;
      if (!task || !version) return;
      if (!task.dueDate) {
        toast('这项任务还没有排期日期，暂时无法微调');
        return;
      }
      const next = await patchTask(taskId, version, { dueDate: addDays(task.dueDate, deltaDays) });
      if (next) {
        toast.success(`已把任务调整到 ${addDays(task.dueDate, deltaDays)}`);
        emitDataMutated('workspace:shift_task_date', activeGoalId ?? undefined);
      }
      void refresh();
    },
    addTask: () => unsupportedAction('快捷添加任务'),
    addExecutionLog: async (taskId: string, minutes: number, outcome: LogOutcome, note: string) => {
      const content =
        note.trim() || (outcome === '完成内容' ? `推进 ${minutes} 分钟` : '记录任务受阻情况');
      let saved = false;
      try {
        const result = await api.createExecutionLog(
          taskId,
          {
            actualMinutes: minutes,
            content,
            blockedReason: outcome === '受阻原因' ? content : null,
            recordedAt: null,
          },
          api.newIdempotencyKey(),
        );
        saved = true;
        toast.success(result.replayed ? '这条投入记录此前已保存' : `已记录 ${minutes} 分钟投入`);
      } catch (caught) {
        toast.error(api.messageOf(caught));
      }
      await refresh();
      if (saved) emitDataMutated('workspace:add_execution_log', activeGoalId ?? undefined);
    },
    sendRoutePrompt: async (text: string) => {
      const attempt = await requestPlan('ADJUSTMENT', text);
      if (!attempt) return null;
      const problem = describeAttempt(attempt);
      if (problem) return problem;
      emitDataMutated('workspace:route_prompt', activeGoalId ?? undefined);
      let count = 0;
      try {
        const created = await api.getProposal(attempt.proposalId ?? '');
        count = toV2Proposal(created, { weeklyCapacityMinutes: 0, weekPlannedMinutes: 0 }).diffs.length;
      } catch {
        count = 0;
      }
      return `已按「${text}」起草调整方案${count > 0 ? `，共 ${count} 项变更` : ''}。确认后才会写入计划。`;
    },
    startPlanning: async () => {
      const attempt = await requestPlan('INITIAL');
      if (!attempt) return;
      const problem = describeAttempt(attempt);
      if (problem) toast.error(problem);
      else {
        emitDataMutated('workspace:start_planning', activeGoalId ?? undefined);
        toast.success('规划助手已起草排期方案，请在路线星图上核对后确认');
      }
    },
    sendChat: chat.sendChat,
    confirmInlineAction: async (messageId, card) => {
      await chat.confirmInlineAction(messageId, card);
      emitDataMutated('workspace:confirm_inline_action', activeGoalId ?? undefined);
    },
    retryReply: chat.retryReply,
  };
}

function rawPending(proposal: ProposalDto | null): proposal is ProposalDto & { status: 'PENDING_REVIEW' } {
  return proposal?.status === 'PENDING_REVIEW';
}
