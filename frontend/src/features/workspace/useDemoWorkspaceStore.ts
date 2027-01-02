import { useState } from 'react';
import { toast } from 'sonner';
import type { GoalInput, LogOutcome, TaskStatus } from '../../types';
import {
  INITIAL_V2_GOALS,
  INITIAL_V2_LOGS,
  INITIAL_V2_PROPOSAL,
  INITIAL_V2_SESSIONS,
  INITIAL_V2_TASKS,
  type V2ChatMessage,
  type V2GoalSummary,
  type V2InlineActionCard,
  type V2ProposalItem,
  type V2TaskItem,
} from './demoData';
import { celebrateMilestone, type V2Capabilities, type V2WorkspaceStore } from './workspaceStore';

const DEMO_CAPABILITIES: V2Capabilities = {
  goalCreation: 'inline',
  quickAddTask: true,
  shiftTaskDate: true,
  removeProposalDiff: true,
  routePrompt: true,
  chat: true,
  undoApply: true,
  simulation: true,
  review: true,
};

function shiftIsoDate(iso: string, deltaDays: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, (m || 12) - 1, (d || 12) + deltaDays));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

type ApplySnapshot = { tasks: V2TaskItem[]; goals: V2GoalSummary[]; proposal: V2ProposalItem };

/**
 * 演示构建的数据源：全部状态保存在内存里，用于展示交互与视觉。
 * 真实用户路径不使用这份数据，见 ADR-0014「API-Only」。
 */
export function useDemoWorkspaceStore(): V2WorkspaceStore {
  const [goals, setGoals] = useState<V2GoalSummary[]>(INITIAL_V2_GOALS);
  const [activeGoalId, setActiveGoalId] = useState(INITIAL_V2_GOALS[0].id);
  const [tasks, setTasks] = useState<V2TaskItem[]>(INITIAL_V2_TASKS);
  const [logs, setLogs] = useState(INITIAL_V2_LOGS);
  const [proposal, setProposal] = useState<V2ProposalItem>(INITIAL_V2_PROPOSAL);
  const [preApplySnapshot, setPreApplySnapshot] = useState<ApplySnapshot | null>(null);
  const [sessions, setSessions] = useState(INITIAL_V2_SESSIONS);
  const [activeSessionId, setActiveSessionId] = useState(INITIAL_V2_SESSIONS[0].id);

  const activeGoal = goals.find((g) => g.id === activeGoalId) ?? goals[0];
  const activeGoalTasks = tasks.filter((t) => t.goalId === activeGoal.id);
  const activeGoalLogs = logs.filter((l) => activeGoalTasks.some((t) => t.id === l.taskId));

  const addExecutionLog = async (taskId: string, minutes: number, outcome: LogOutcome, note: string) => {
    setLogs((prev) => [
      { id: `log-${Date.now()}`, taskId, actualMinutes: minutes, outcome, note, recordedAt: '刚刚', editableWithin24h: true },
      ...prev,
    ]);
    setTasks((prev) => prev.map((t) => (t.id === taskId ? { ...t, actualMinutes: t.actualMinutes + minutes } : t)));
    toast.success(`已记录 ${minutes} 分钟投入`);
  };

  const undoProposal = (snapshotOverride?: ApplySnapshot) => {
    const snap = snapshotOverride ?? preApplySnapshot;
    if (!snap) return;
    setTasks(snap.tasks);
    setGoals(snap.goals);
    setProposal(snap.proposal);
    setPreApplySnapshot(null);
    toast('已撤销本次排期调整');
  };

  return {
    goals,
    allTasks: tasks,
    activeGoalId: activeGoal.id,
    tasks: activeGoalTasks,
    logs: activeGoalLogs,
    proposal,
    sessions,
    activeSessionId,
    chatSession: sessions.find((s) => s.id === activeSessionId) ?? sessions[0] ?? null,
    chatLoading: false,
    replyingSessionId: null,
    streamingText: null,
    canUndoApply: Boolean(preApplySnapshot),
    loading: false,
    loadError: null,
    sessionExpired: false,
    generating: false,
    analytics: null,
    capabilities: DEMO_CAPABILITIES,
    retryLoad: () => {},
    selectGoal: setActiveGoalId,
    selectSession: setActiveSessionId,
    createGoal: async (input: GoalInput) => {
      const title = input.title.trim();
      if (!title) return false;
      const id = `goal-${Date.now()}`;
      setGoals((prev) => [
        ...prev,
        {
          id,
          title,
          category: input.category.trim() || '个人目标',
          dueDate: input.dueDate || '2027-03-31',
          weeklyCapacityMinutes: input.weeklyAvailableMinutes || 240,
          sourceVersion: 'sv-1',
          completedTasks: 0,
          totalTasks: 0,
        },
      ]);
      setActiveGoalId(id);
      toast.success(`已创建目标「${title}」`);
      return true;
    },
    newChat: () => {
      const id = `sess-${Date.now()}`;
      setSessions((prev) => [{ id, title: '新目标规划', goalId: null, updatedLabel: '刚刚', messages: [] }, ...prev]);
      setActiveSessionId(id);
    },
    confirmProposal: async () => {
      const snapshot = { tasks, goals, proposal };
      setPreApplySnapshot(snapshot);

      const updateById = new Map(
        proposal.diffs.filter((d) => d.operation === 'UPDATE' && d.targetTaskId).map((d) => [d.targetTaskId!, d]),
      );
      const createdTasks: V2TaskItem[] = proposal.diffs
        .filter((d) => d.operation === 'CREATE')
        .map((d) => ({
          id: `task-created-${d.id}`,
          goalId: proposal.goalId,
          stageTitle: d.stageTitle ?? '阶段二 · 数据持久化与事务',
          title: d.title,
          status: 'TODO',
          dueDate: d.newDueDate ?? '2026-12-17',
          dueBadge: 'soon',
          plannedMinutes: d.plannedMinutes,
          actualMinutes: 0,
          completionCriteria: d.reason,
        }));

      setProposal((prev) => ({ ...prev, status: 'APPLIED' }));
      setGoals((prev) =>
        prev.map((g) =>
          g.id === proposal.goalId
            ? { ...g, sourceVersion: 'sv-8', totalTasks: g.totalTasks + createdTasks.length }
            : g,
        ),
      );
      setTasks((prev) => {
        const updated = prev.map((t) => {
          const diff = updateById.get(t.id);
          if (!diff) return t;
          return {
            ...t,
            status: t.status === 'BLOCKED' ? 'TODO' : t.status,
            dueDate: diff.newDueDate ?? t.dueDate,
            dueBadge: 'soon' as const,
            plannedMinutes: diff.plannedMinutes || t.plannedMinutes,
          };
        });
        const existingIds = new Set(updated.map((t) => t.id));
        return [...updated, ...createdTasks.filter((ct) => !existingIds.has(ct.id))];
      });

      celebrateMilestone();
      toast.success('已应用排期调整，已完成任务保持锁定', {
        action: {
          label: '撤销',
          onClick: () => undoProposal(snapshot),
        },
      });
    },
    rejectProposal: async () => {
      setProposal((prev) => ({ ...prev, status: 'REJECTED' }));
    },
    undoProposal: () => undoProposal(),
    removeProposalDiff: async (diffId: string) => {
      setProposal((prev) => {
        const target = prev.diffs.find((d) => d.id === diffId);
        return {
          ...prev,
          diffs: prev.diffs.filter((d) => d.id !== diffId),
          weeklyPlannedMinutes: Math.max(0, prev.weeklyPlannedMinutes - (target?.plannedMinutes ?? 0)),
        };
      });
      toast('已从本次预览中移除该新增建议');
    },
    setTaskStatus: async (taskId: string, status: TaskStatus) => {
      setTasks((prev) => prev.map((t) => (t.id === taskId ? { ...t, status } : t)));
    },
    toggleTaskComplete: async (taskId: string) => {
      setTasks((prev) =>
        prev.map((t) =>
          t.id === taskId ? { ...t, status: t.status === 'COMPLETED' ? 'TODO' : 'COMPLETED' } : t,
        ),
      );
    },
    shiftTaskDate: async (taskId: string, deltaDays: number) => {
      setTasks((prev) =>
        prev.map((t) => (t.id === taskId ? { ...t, dueDate: shiftIsoDate(t.dueDate, deltaDays) } : t)),
      );
    },
    addTask: async (title: string, dueDate: string, plannedMinutes: number) => {
      const newTask: V2TaskItem = {
        id: `task-manual-${Date.now()}`,
        goalId: activeGoal.id,
        stageTitle: activeGoalTasks[activeGoalTasks.length - 1]?.stageTitle ?? '阶段一 · 推进任务',
        title,
        status: 'TODO',
        dueDate,
        dueBadge: 'soon',
        plannedMinutes,
        actualMinutes: 0,
        completionCriteria: '按计划完成并记录执行结果',
      };
      setTasks((prev) => [...prev, newTask]);
      toast.success(`已添加任务「${title}」`);
    },
    addExecutionLog,
    sendRoutePrompt: async (text: string) =>
      `已收到「${text}」。助手将在不改动已完成任务的前提下重新推演路线星图，确认后才会生效。`,
    startPlanning: async () => {},
    sendChat: async (content: string) => {
      const userMsg: V2ChatMessage = { id: `u-${Date.now()}`, role: 'user', content, timestamp: '刚刚' };
      const replyMsg: V2ChatMessage = {
        id: `a-${Date.now() + 1}`,
        role: 'assistant',
        content: '已读取当前目标路线。所有排期变更都会先在路线星图上生成动态预览分支，由你确认后再生效。',
        timestamp: '刚刚',
      };
      setSessions((prev) =>
        prev.map((s) => (s.id === activeSessionId ? { ...s, messages: [...s.messages, userMsg, replyMsg] } : s)),
      );
      return true;
    },
    confirmInlineAction: async (messageId: string, card: V2InlineActionCard) => {
      setSessions((prev) =>
        prev.map((s) =>
          s.id === activeSessionId
            ? {
                ...s,
                messages: s.messages.map((m) =>
                  m.id === messageId && m.actionCard
                    ? { ...m, actionCard: { ...m.actionCard, applied: true, appliedVersion: '已保存' } }
                    : m,
                ),
              }
            : s,
        ),
      );
      if (card.kind === 'execution_log') {
        await addExecutionLog(card.targetId, 45, '完成内容', '补齐乐观锁 409 冲突用例与回读断言');
      }
    },
    retryReply: async () => {},
  };
}
