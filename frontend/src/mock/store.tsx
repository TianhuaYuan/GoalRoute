import { createContext, useContext, useMemo, useRef, useState, type ReactNode } from 'react';
import { MOCK_CONFIRM_SUCCESS } from '../labels';
import type {
  ChangeCommand,
  DemoState,
  ExecutionLog,
  Goal,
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
import { createSeedState, initialPlanFor } from './seed';

interface StoreApi {
  state: DemoState;
  createGoal: (goal: Goal) => void;
  setTaskStatus: (taskId: string, status: TaskStatus) => void;
  addLog: (log: ExecutionLog) => void;
  reset: () => void;
  updateDraft: (proposalId: string, draft: { summary?: string; commands?: ChangeCommand[] }) => void;
  abandonDraft: (proposalId: string) => void;
  omitOneExistingTask: (proposalId: string) => string;
  removeCreateCommand: (proposalId: string, localRef: string) => void;
  recalculate: (proposalId: string) => { ok: boolean; message: string };
  confirmShownDiffs: (proposalId: string) => { ok: boolean; message: string };
  rejectPending: (proposalId: string) => { ok: boolean; message: string };
  generateInitial: (goalId: string) => { ok: boolean; message: string };
  generateAdjustment: (goalId: string) => { ok: boolean; message: string };
}

const StoreContext = createContext<StoreApi | null>(null);

function replaceProposal(state: DemoState, proposalId: string, next: MockProposal): DemoState {
  return {
    ...state,
    proposals: state.proposals.map((item) => (item.proposalId === proposalId ? next : item)),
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
      state,
      createGoal: (goal) => {
        const current = stateRef.current;
        commit({ ...current, goals: [goal, ...current.goals] });
      },
      setTaskStatus: (taskId, status) => {
        const current = stateRef.current;
        commit({
          ...current,
          tasks: current.tasks.map((task) => (task.taskId === taskId ? { ...task, status } : task)),
        });
      },
      addLog: (log) => {
        const current = stateRef.current;
        commit({ ...current, logs: [log, ...current.logs] });
      },
      reset: () => commit(createSeedState()),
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
      omitOneExistingTask: (proposalId) => {
        const current = stateRef.current;
        const proposal = current.proposals.find((item) => item.proposalId === proposalId);
        if (!proposal || proposal.status !== 'PENDING_REVIEW') {
          return '找不到待审方案。';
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
      recalculate: (proposalId) => {
        const current = stateRef.current;
        const proposal = current.proposals.find((item) => item.proposalId === proposalId);
        if (!proposal || proposal.status !== 'PENDING_REVIEW') {
          return { ok: false, message: '找不到待审方案。' };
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
      confirmShownDiffs: (proposalId) => {
        const current = stateRef.current;
        const proposal = current.proposals.find((item) => item.proposalId === proposalId);
        const goal = current.goals.find((item) => item.goalId === proposal?.goalId);
        if (!proposal || !goal || proposal.status !== 'PENDING_REVIEW') {
          return { ok: false, message: '找不到待审方案。' };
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
      rejectPending: (proposalId) => {
        const current = stateRef.current;
        const proposal = current.proposals.find((item) => item.proposalId === proposalId);
        if (!proposal || proposal.status !== 'PENDING_REVIEW') {
          return { ok: false, message: '找不到待审方案。' };
        }
        const notice = '已拒绝，尚未生效。演示事实保持原样。没有请求后端。';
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
      generateInitial: (goalId) => {
        const current = stateRef.current;
        const goal = current.goals.find((item) => item.goalId === goalId);
        if (!goal) return { ok: false, message: '找不到目标。' };
        if (current.proposals.some((item) => item.goalId === goalId && item.status === 'PENDING_REVIEW')) {
          return { ok: false, message: '已有一份待审建议。请先模拟确认或拒绝。' };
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
            { id: createId('msg'), text: '已给出待审方案。消息结束不等于任务已更新。' },
          ],
          localNotice: null,
          createdAt: stamp,
          updatedAt: stamp,
        };
        commit({ ...current, proposals: [proposal, ...current.proposals] });
        return { ok: true, message: '已给出待审的初始计划。正式任务列表仍然为空。' };
      },
      generateAdjustment: (goalId) => {
        const current = stateRef.current;
        const goal = current.goals.find((item) => item.goalId === goalId);
        if (!goal) return { ok: false, message: '找不到目标。' };
        if (current.proposals.some((item) => item.goalId === goalId && item.status === 'PENDING_REVIEW')) {
          return { ok: false, message: '已有一份待审建议。请先模拟确认或拒绝。' };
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
            { id: createId('msg'), text: '已给出待审方案。消息结束不等于任务已更新。执行记录仍留在原任务上。' },
          ],
          localNotice: null,
          createdAt: stamp,
          updatedAt: stamp,
        };
        commit({ ...current, proposals: [proposal, ...current.proposals] });
        return { ok: true, message: '已给出待审的调整建议。任务列表在模拟确认前不会改变。' };
      },
    };
  }, [state]);

  return <StoreContext.Provider value={api}>{children}</StoreContext.Provider>;
}

export function useDemoStore(): StoreApi {
  const value = useContext(StoreContext);
  if (!value) {
    throw new Error('演示存储尚未就绪');
  }
  return value;
}
