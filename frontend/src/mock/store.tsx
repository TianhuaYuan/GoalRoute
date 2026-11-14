import { useMemo, useRef, useState, type ReactNode } from 'react';
import { DEMO_USER_LABEL, MOCK_CONFIRM_SUCCESS } from '../labels';
import { StoreContext, type OperationResult, type StoreApi } from '../store';
import type {
  DemoState,
  Goal,
  GoalCalendar,
  GoalStats,
  MockProposal,
  TaskStatus,
} from '../types';
import {
  buildAdjustmentCommands,
  cloneCommands,
  createId,
  hasEffectiveChange,
  mockApplyDiffs,
  nowStamp,
  recalculateDiffs,
} from './engine';
import { createDemoState, createSeedState, initialPlanFor } from './seed';

function replaceProposal(state: DemoState, proposalId: string, next: MockProposal): DemoState {
  return {
    ...state,
    proposals: state.proposals.map((item) => (item.proposalId === proposalId ? next : item)),
  };
}

/** 与后端一致地取「今天」：日历日期按 Asia/Shanghai 计算。 */
function todayInShanghai(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai' }).format(new Date());
}

function shiftDate(isoDate: string, days: number): string {
  const [year, month, day] = isoDate.split('-').map(Number);
  const shifted = new Date(Date.UTC(year, month - 1, day + days));
  return shifted.toISOString().slice(0, 10);
}

/** U-12 统计口径的本地实现，供 mock 模式与 api 模式共用同一页面组件。 */
function statsForGoal(state: DemoState, goalId: string): GoalStats {
  const goal = state.goals.find((item) => item.goalId === goalId);
  const tasks = state.tasks.filter((task) => task.goalId === goalId);
  const logs = state.logs.filter((log) => log.goalId === goalId);
  const today = todayInShanghai();
  const counts: Record<TaskStatus, number> = { TODO: 0, IN_PROGRESS: 0, BLOCKED: 0, COMPLETED: 0 };
  for (const task of tasks) counts[task.status] += 1;
  const completed = counts.COMPLETED;
  return {
    goalId,
    sourceVersion: goal?.sourceVersion ?? 'sv-1',
    totalTasks: tasks.length,
    completedTasks: completed,
    completionRate: tasks.length === 0 ? null : Math.round((completed / tasks.length) * 10000) / 10000,
    plannedMinutes: tasks.reduce((sum, task) => sum + task.plannedMinutes, 0),
    actualMinutes: logs.reduce((sum, log) => sum + log.actualMinutes, 0),
    plannedActualDifference: logs.length === 0 ? null : logs.reduce((sum, log) => sum + log.actualMinutes, 0) - tasks.reduce((sum, task) => sum + task.plannedMinutes, 0),
    overdueTasks: tasks.filter(
      (task) => task.dueDate !== null && task.dueDate < today && task.status !== 'COMPLETED',
    ).length,
    statusCounts: counts,
  };
}

/** 只读日历投影的本地实现；不建日历副本，待审方案不计入。 */
function calendarForGoal(state: DemoState, goalId: string): GoalCalendar {
  const goal = state.goals.find((item) => item.goalId === goalId);
  const tasks = state.tasks.filter((task) => task.goalId === goalId);
  const today = todayInShanghai();
  const dueSoonDays = 3;
  const cutoff = shiftDate(today, dueSoonDays);
  const scheduled = tasks.filter((task) => task.dueDate !== null);
  const events = scheduled
    .map((task) => ({
      taskId: task.taskId,
      stageId: task.stageId,
      title: task.title,
      status: task.status,
      dueDate: task.dueDate as string,
      plannedMinutes: task.plannedMinutes,
      isCompleted: task.status === 'COMPLETED',
      isOverdue: (task.dueDate as string) < today && task.status !== 'COMPLETED',
      isDueSoon:
        task.status !== 'COMPLETED' && today <= (task.dueDate as string) && (task.dueDate as string) <= cutoff,
    }))
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate));

  const capacity = goal && goal.weeklyAvailableMinutes > 0 ? goal.weeklyAvailableMinutes : null;
  const weekTotals = new Map<string, number>();
  for (const task of scheduled) {
    if (task.status === 'COMPLETED') continue;
    const due = task.dueDate as string;
    const weekday = new Date(`${due}T00:00:00Z`).getUTCDay();
    const weekStart = shiftDate(due, -((weekday + 6) % 7));
    weekTotals.set(weekStart, (weekTotals.get(weekStart) ?? 0) + task.plannedMinutes);
  }
  const weeks = [...weekTotals.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([weekStart, plannedMinutes]) => ({
      weekStart,
      weekEnd: shiftDate(weekStart, 6),
      plannedMinutes,
      capacityMinutes: capacity,
      loadRate: capacity === null ? null : Math.round((plannedMinutes / capacity) * 10) / 10,
    }));

  return {
    goalId,
    sourceVersion: goal?.sourceVersion ?? 'sv-1',
    timezone: 'Asia/Shanghai',
    timezoneSource: 'default',
    today,
    dueSoonDays,
    events,
    weeks,
    unscheduledTaskCount: tasks.length - scheduled.length,
  };
}

export function DemoStoreProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<DemoState>(() => createSeedState());
  const stateRef = useRef(state);
  stateRef.current = state;

  const commit = (next: DemoState) => {
    stateRef.current = next;
    setState(next);
  };

  const api = useMemo<StoreApi>(() => {
    return {
      mode: 'mock',
      loading: false,
      error: null,
      state,
      refresh: async () => {},
      createGoal: async (input): Promise<OperationResult> => {
        const current = stateRef.current;
        const goal: Goal = {
          goalId: createId('goal'),
          ownerLabel: DEMO_USER_LABEL,
          title: input.title,
          category: input.category,
          priority: input.priority,
          dueDate: input.dueDate,
          weeklyAvailableMinutes: input.weeklyAvailableMinutes,
          completionCriteria: input.completionCriteria,
          sourceVersion: 'sv-1',
          createdAt: nowStamp(),
        };
        commit({ ...current, goals: [goal, ...current.goals] });
        return { ok: true, message: '已写入演示目标列表。' };
      },
      updateGoal: async (goalId, input): Promise<OperationResult> => {
        const current = stateRef.current;
        const goal = current.goals.find((item) => item.goalId === goalId);
        if (!goal) return { ok: false, message: '找不到要编辑的演示目标。' };
        const parsed = Number.parseInt(goal.sourceVersion.replace(/^sv-/, ''), 10);
        const nextVersion = `sv-${Number.isFinite(parsed) ? parsed + 1 : 1}`;
        commit({
          ...current,
          goals: current.goals.map((item) =>
            item.goalId === goalId
              ? {
                  ...item,
                  title: input.title,
                  category: input.category,
                  priority: input.priority,
                  dueDate: input.dueDate,
                  weeklyAvailableMinutes: input.weeklyAvailableMinutes,
                  completionCriteria: input.completionCriteria,
                  sourceVersion: nextVersion,
                }
              : item,
          ),
        });
        return { ok: true, message: `已保存演示目标（${nextVersion}）。进度摘要会读取同一份数据。` };
      },
      setTaskStatus: async (taskId, status) => {
        const current = stateRef.current;
        commit({
          ...current,
          tasks: current.tasks.map((task) => (task.taskId === taskId ? { ...task, status } : task)),
        });
        return { ok: true, message: '已更新演示事实中的任务状态。进度摘要会读取同一份数据。' };
      },
      updateTask: async (taskId, input) => {
        const current = stateRef.current;
        const task = current.tasks.find((item) => item.taskId === taskId);
        if (!task) return { ok: false, message: '找不到要编辑的演示任务。' };
        const title = input.title?.trim();
        if (title === '') return { ok: false, message: '标题不能为空。' };
        const next = {
          title: title ?? task.title,
          dueDate: input.dueDate !== undefined ? input.dueDate : task.dueDate,
          priority: input.priority ?? task.priority,
          plannedMinutes: input.plannedMinutes ?? task.plannedMinutes,
          completionCriteria: input.completionCriteria ?? task.completionCriteria,
        };
        if (
          next.title === task.title &&
          next.dueDate === task.dueDate &&
          next.priority === task.priority &&
          next.plannedMinutes === task.plannedMinutes &&
          next.completionCriteria === task.completionCriteria
        ) {
          return { ok: true, message: '没有需要保存的变化。' };
        }
        const goal = current.goals.find((item) => item.goalId === task.goalId);
        const parsed = Number.parseInt((goal?.sourceVersion ?? 'sv-0').replace(/^sv-/, ''), 10);
        const nextVersion = `sv-${Number.isFinite(parsed) ? parsed + 1 : 1}`;
        commit({
          ...current,
          tasks: current.tasks.map((item) => (item.taskId === taskId ? { ...item, ...next } : item)),
          goals: current.goals.map((item) =>
            item.goalId === task.goalId ? { ...item, sourceVersion: nextVersion } : item,
          ),
        });
        return { ok: true, message: `已保存演示任务字段（${nextVersion}）。` };
      },
      addLog: async (log) => {
        const current = stateRef.current;
        commit({ ...current, logs: [log, ...current.logs] });
        return { ok: true, message: '已写入演示事实中的执行记录。系统没有验证现实学习成果。' };
      },
      correctLog: async (taskId, logId, input) => {
        const current = stateRef.current;
        const log = current.logs.find((item) => item.logId === logId && item.taskId === taskId);
        if (!log || !current.goals.some((goal) => goal.goalId === log.goalId)) {
          return { ok: false, message: '找不到这条执行记录。' };
        }
        const created = Date.parse(log.recordedAt);
        if (!Number.isNaN(created) && Date.now() - created > 24 * 60 * 60 * 1000) {
          return { ok: false, message: '这条记录已超过 24 小时，不能再更正。' };
        }
        if (input.content.trim() === '') {
          return { ok: false, message: '备注不能为空。' };
        }
        if (input.actualMinutes === log.actualMinutes && input.content === log.note) {
          return { ok: false, message: '更正内容与原来一致，没有任何变化。' };
        }
        commit({
          ...current,
          logs: current.logs.map((item) =>
            item.logId === logId
              ? { ...item, actualMinutes: input.actualMinutes, note: input.content }
              : item,
          ),
        });
        return { ok: true, message: '已更正执行记录（仅实际分钟数与备注）。' };
      },
      getStats: async (goalId) => statsForGoal(stateRef.current, goalId),
      getCalendar: async (goalId) => calendarForGoal(stateRef.current, goalId),
      getAudits: async (goalId) => ({
        goalId,
        sourceVersion: stateRef.current.goals.find((goal) => goal.goalId === goalId)?.sourceVersion ?? 'sv-0',
        items: [],
      }),
      reset: async () => commit(createSeedState()),
      seedDemoData: async (): Promise<OperationResult> => {
        commit(createDemoState());
        return {
          ok: true,
          message: '已写入 2 个演示目标、12 个任务、4 条执行记录。',
        };
      },
      resetDemoData: async (): Promise<OperationResult> => {
        commit(createSeedState());
        return { ok: true, message: '已清空演示数据，回到初始演示目标。' };
      },
      updateDraft: (proposalId, draft) => {
        const current = stateRef.current;
        const proposal = current.proposals.find((item) => item.proposalId === proposalId);
        if (!proposal || proposal.status !== 'PENDING_REVIEW') return;
        commit(
          replaceProposal(current, proposalId, {
            ...proposal,
            draftSummary: draft.summary ?? proposal.draftSummary,
            draftCommands: draft.commands ?? proposal.draftCommands,
            draftDirty: true,
          }),
        );
      },
      abandonDraft: (proposalId) => {
        const current = stateRef.current;
        const proposal = current.proposals.find((item) => item.proposalId === proposalId);
        if (!proposal) return;
        commit(
          replaceProposal(current, proposalId, {
            ...proposal,
            draftSummary: proposal.summary,
            draftCommands: cloneCommands(proposal.commands),
            draftDirty: false,
            structureError: null,
          }),
        );
      },
      omitOneExistingTask: async (proposalId) => {
        const current = stateRef.current;
        const proposal = current.proposals.find((item) => item.proposalId === proposalId);
        if (!proposal || proposal.status !== 'PENDING_REVIEW') {
          return '找不到待确认方案。';
        }
        const index = proposal.draftCommands.findIndex(
          (command) =>
            command.entityType === 'TASK' &&
            (command.operation === 'KEEP' || command.operation === 'UPDATE') &&
            Boolean(command.targetId),
        );
        if (index < 0) return '当前没有可遗漏的已有任务。初始计划里的任务都还是新增。';
        commit(
          replaceProposal(current, proposalId, {
            ...proposal,
            draftCommands: proposal.draftCommands.filter((_, itemIndex) => itemIndex !== index),
            draftDirty: true,
          }),
        );
        return '已从命令草稿去掉一项已有任务。差异表尚未更新，请提交修改并重算。';
      },
      removeCreateCommand: (proposalId, localRef) => {
        const current = stateRef.current;
        const proposal = current.proposals.find((item) => item.proposalId === proposalId);
        if (!proposal || proposal.status !== 'PENDING_REVIEW') return;
        commit(
          replaceProposal(current, proposalId, {
            ...proposal,
            draftCommands: proposal.draftCommands.filter(
              (command) => !(command.operation === 'CREATE' && command.localRef === localRef),
            ),
            draftDirty: true,
          }),
        );
      },
      recalculate: async (proposalId) => {
        const current = stateRef.current;
        const proposal = current.proposals.find((item) => item.proposalId === proposalId);
        if (!proposal || proposal.status !== 'PENDING_REVIEW') {
          return { ok: false, message: '找不到待确认方案。' };
        }
        const goalStages = current.stages.filter((stage) => stage.goalId === proposal.goalId);
        const goalTasks = current.tasks.filter((task) => task.goalId === proposal.goalId);
        const recalculated = recalculateDiffs(proposal.draftCommands, goalStages, goalTasks);
        if (!recalculated.ok) {
          const message = recalculated.violations.map((item) => `${item.code}：${item.message}`).join(' ');
          commit(
            replaceProposal(current, proposalId, {
              ...proposal,
              structureError: message,
            }),
          );
          return { ok: false, message };
        }
        const revision = proposal.proposalRevision + 1;
        commit(
          replaceProposal(current, proposalId, {
            ...proposal,
            proposalRevision: revision,
            summary: proposal.draftSummary,
            commands: cloneCommands(proposal.draftCommands),
            diffs: recalculated.diffs,
            draftDirty: false,
            structureError: null,
            updatedAt: nowStamp(),
          }),
        );
        return { ok: true, message: `已重算。方案修订现为 ${revision}。差异表已换成这份演示用服务端差异。` };
      },
      confirmShownDiffs: async (proposalId) => {
        const current = stateRef.current;
        const proposal = current.proposals.find((item) => item.proposalId === proposalId);
        const goal = current.goals.find((item) => item.goalId === proposal?.goalId);
        if (!proposal || !goal || proposal.status !== 'PENDING_REVIEW') {
          return { ok: false, message: '找不到待确认方案。' };
        }
        if (proposal.draftDirty) {
          return { ok: false, message: '命令已修改但尚未重算。请先提交修改并重算差异，再确认当前展示的差异。' };
        }
        if (proposal.structureError) {
          return { ok: false, message: '上一轮重算没有通过，不能确认。演示事实未改变。' };
        }
        if (!hasEffectiveChange(proposal.diffs)) {
          return {
            ok: false,
            message: '这份已展示的差异没有可应用的变更。请修改命令并重算，或拒绝该方案。没有请求后端。',
          };
        }
        const applied = mockApplyDiffs(goal, current.stages, current.tasks, proposal.diffs);
        if (!applied.ok) {
          return { ok: false, message: applied.message };
        }
        commit({
          ...current,
          goals: current.goals.map((item) =>
            item.goalId === goal.goalId ? { ...item, sourceVersion: applied.sourceVersion } : item,
          ),
          stages: applied.stages,
          tasks: applied.tasks,
          proposals: current.proposals.map((item) =>
            item.proposalId === proposalId
              ? {
                  ...item,
                  status: 'APPLIED',
                  localNotice: MOCK_CONFIRM_SUCCESS,
                  updatedAt: nowStamp(),
                }
              : item,
          ),
        });
        return { ok: true, message: MOCK_CONFIRM_SUCCESS };
      },
      rejectPending: async (proposalId) => {
        const current = stateRef.current;
        const proposal = current.proposals.find((item) => item.proposalId === proposalId);
        if (!proposal || proposal.status !== 'PENDING_REVIEW') {
          return { ok: false, message: '找不到待确认方案。' };
        }
        const notice = '已放弃，尚未生效。演示事实保持原样。没有请求后端。';
        commit(
          replaceProposal(current, proposalId, {
            ...proposal,
            status: 'REJECTED',
            localNotice: notice,
            updatedAt: nowStamp(),
          }),
        );
        return { ok: true, message: notice };
      },
      generateInitial: async (goalId) => {
        const current = stateRef.current;
        const goal = current.goals.find((item) => item.goalId === goalId);
        if (!goal) return { ok: false, message: '找不到目标。' };
        if (current.proposals.some((item) => item.goalId === goalId && item.status === 'PENDING_REVIEW')) {
          return { ok: false, message: '已有一份待确认方案，先确认或放弃。' };
        }
        if (current.tasks.some((task) => task.goalId === goalId)) {
          return { ok: false, message: '已有确认过的任务。请改用调整建议。' };
        }
        const plan = initialPlanFor(goal);
        const recalculated = recalculateDiffs(plan.commands, [], []);
        if (!recalculated.ok) {
          return { ok: false, message: recalculated.violations.map((item) => item.message).join(' ') };
        }
        const stamp = nowStamp();
        const proposal: MockProposal = {
          proposalId: createId('proposal'),
          goalId,
          mode: 'INITIAL',
          status: 'PENDING_REVIEW',
          proposalRevision: 1,
          sourceVersion: goal.sourceVersion,
          sourceCapturedAt: stamp,
          summary: plan.summary,
          diffs: recalculated.diffs,
          commands: plan.commands,
          draftSummary: plan.summary,
          draftCommands: cloneCommands(plan.commands),
          draftDirty: false,
          structureError: null,
          messages: [
            { id: createId('msg'), text: '正在生成初始计划（原型模拟）。没有调用模型，也没有写入正式任务。' },
            { id: createId('msg'), text: '已给出待确认方案。消息结束不等于任务已更新。' },
          ],
          localNotice: null,
          createdAt: stamp,
          updatedAt: stamp,
        };
        commit({ ...current, proposals: [proposal, ...current.proposals] });
        return { ok: true, message: '已给出待确认的初始计划。正式任务列表仍然为空。' };
      },
      generateAdjustment: async (goalId) => {
        const current = stateRef.current;
        const goal = current.goals.find((item) => item.goalId === goalId);
        if (!goal) return { ok: false, message: '找不到目标。' };
        if (current.proposals.some((item) => item.goalId === goalId && item.status === 'PENDING_REVIEW')) {
          return { ok: false, message: '已有一份待确认方案，先确认或放弃。' };
        }
        const goalTasks = current.tasks.filter((task) => task.goalId === goalId);
        if (goalTasks.length === 0) {
          return { ok: false, message: '还没有已确认的任务，不能生成调整建议。' };
        }
        const built = buildAdjustmentCommands(goal, current.stages, current.tasks);
        const recalculated = recalculateDiffs(
          built.commands,
          current.stages.filter((stage) => stage.goalId === goalId),
          goalTasks,
        );
        if (!recalculated.ok) {
          return { ok: false, message: recalculated.violations.map((item) => item.message).join(' ') };
        }
        const stamp = nowStamp();
        const proposal: MockProposal = {
          proposalId: createId('proposal'),
          goalId,
          mode: 'ADJUSTMENT',
          status: 'PENDING_REVIEW',
          proposalRevision: 1,
          sourceVersion: goal.sourceVersion,
          sourceCapturedAt: stamp,
          summary: built.summary,
          diffs: recalculated.diffs,
          commands: built.commands,
          draftSummary: built.summary,
          draftCommands: cloneCommands(built.commands),
          draftDirty: false,
          structureError: null,
          messages: [
            { id: createId('msg'), text: '正在生成调整建议（原型模拟）。没有调用模型。已完成任务只会保留。' },
            { id: createId('msg'), text: '已给出待确认方案。消息结束不等于任务已更新。执行记录仍留在原任务上。' },
          ],
          localNotice: null,
          createdAt: stamp,
          updatedAt: stamp,
        };
        commit({ ...current, proposals: [proposal, ...current.proposals] });
        return { ok: true, message: '已给出待确认的调整建议。任务列表在模拟确认前不会改变。' };
      },
    };
  }, [state]);

  return <StoreContext.Provider value={api}>{children}</StoreContext.Provider>;
}
