import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import * as api from './client';
import { HttpError } from './client';
import {
  describeConfirmation,
  toCommandPayload,
  toExecutionLog,
  toGoal,
  toProposal,
  toStage,
  toTask,
  type ProposalDto,
} from './adapter';
import { hasEffectiveChange } from '../mock/engine';
import { useDemoSession } from '../session';
import { StoreContext, type OperationResult, type StoreApi } from '../store';
import type { ChangeCommand, DemoState, MockProposal } from '../types';
import { confirmationKey } from '../confirmation-keys';

const EMPTY_STATE: DemoState = { goals: [], stages: [], tasks: [], logs: [], proposals: [] };

function byUpdatedAt(a: MockProposal, b: MockProposal): number {
  return b.updatedAt.localeCompare(a.updatedAt);
}

/**
 * 方案发现走只读 `GET /goals/{goalId}/proposals`，不再把 proposalId 缓存进
 * localStorage；刷新后仍能从服务端重新读回最近方案。
 */
async function loadProposals(goalIds: string[], previous: MockProposal[]): Promise<MockProposal[]> {
  const lists = await Promise.all(
    goalIds.map((goalId) => api.listGoalProposals(goalId).catch(() => [] as ProposalDto[])),
  );
  const loaded = lists.flat().map((dto) => {
    const mapped = toProposal(dto);
    const prior = previous.find((item) => item.proposalId === dto.proposalId);
    // 刷新会重建整份状态；把本会话里刚写下的提示带回去，避免界面跳变。
    if (!mapped.confirmationPending && !prior?.confirmationPending && prior?.localNotice && prior.status === mapped.status) mapped.localNotice = prior.localNotice;
    return mapped;
  });
  const merged = [...loaded];
  for (const item of previous) {
    if (!goalIds.includes(item.goalId)) continue;
    if (merged.some((candidate) => candidate.proposalId === item.proposalId)) continue;
    merged.push(item);
  }
  return merged.sort(byUpdatedAt);
}

export function ApiStoreProvider({ children }: { children: ReactNode }) {
  const { entered } = useDemoSession();
  const [state, setState] = useState<DemoState>(EMPTY_STATE);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const stateRef = useRef(state);
  stateRef.current = state;

  const refresh = useCallback(async () => {
    try {
      const goals = await api.listGoals();
      const details = await Promise.all(goals.map((goal) => api.getGoal(goal.goalId)));
      const proposals = await loadProposals(
        details.map((detail) => detail.goal.goalId),
        stateRef.current.proposals,
      );
      const taskDtos = details.flatMap((detail) => detail.tasks);
      // 执行记录按任务读取；单个任务失败不整页失败。
      const logLists = await Promise.all(
        taskDtos.map((task) =>
          api
            .listExecutionLogs(task.taskId)
            .then((result) => result.items)
            .catch(() => []),
        ),
      );
      const next: DemoState = {
        goals: details.map((detail) => toGoal(detail.goal)),
        stages: details.flatMap((detail) => detail.stages.map(toStage)),
        tasks: taskDtos.map(toTask),
        logs: logLists.flatMap((items) => items.map(toExecutionLog)),
        proposals,
      };
      stateRef.current = next;
      setState(next);
      setError(null);
    } catch (caught) {
      setError(api.messageOf(caught));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!entered) {
      stateRef.current = EMPTY_STATE;
      setState(EMPTY_STATE);
      setLoading(false);
      return;
    }
    setLoading(true);
    void refresh();
  }, [entered, refresh]);

  const apiSurface = useMemo<StoreApi>(() => {
    const commit = (next: DemoState) => {
      stateRef.current = next;
      setState(next);
    };

    const patchProposal = (proposalId: string, patch: Partial<MockProposal>) => {
      const current = stateRef.current;
      commit({
        ...current,
        proposals: current.proposals.map((item) =>
          item.proposalId === proposalId ? { ...item, ...patch } : item,
        ),
      });
    };

    const upsertProposal = (proposal: MockProposal) => {
      const current = stateRef.current;
      commit({
        ...current,
        proposals: [proposal, ...current.proposals.filter((item) => item.proposalId !== proposal.proposalId)].sort(
          byUpdatedAt,
        ),
      });
    };

    const findProposal = (proposalId: string) =>
      stateRef.current.proposals.find((item) => item.proposalId === proposalId);

    const fail = (message: string): OperationResult => ({ ok: false, message });
    const ok = (message: string): OperationResult => ({ ok: true, message });

    const runGeneration = async (
      goalId: string,
      mode: 'INITIAL' | 'ADJUSTMENT',
      intent?: string,
      requestId?: string,
    ): Promise<OperationResult> => {
      try {
        const attempt = await api.createAttempt(goalId, {
          clientRequestId: requestId ?? api.newIdempotencyKey(),
          mode,
          ...(intent ? { intent } : {}),
        });
        if (attempt.status === 'CANCELLED') {
          return ok('已取消生成，正式任务未改变。');
        }
        if (attempt.status !== 'PENDING_REVIEW' || !attempt.proposalId) {
          const failure = attempt.failure ? `（${attempt.failure.code}：${attempt.failure.message}）` : '';
          return fail(`生成未产出待确认方案：${attempt.status}${failure}。正式任务未改变。`);
        }
        const dto = await api.getProposal(attempt.proposalId);
        upsertProposal(toProposal(dto));
        return ok(`已生成待确认方案 ${dto.proposalId}（修订 ${dto.proposalRevision}）。正式任务未改变。`);
      } catch (caught) {
        return fail(api.messageOf(caught));
      }
    };

    return {
      mode: 'api',
      loading,
      error,
      state,
      refresh,
      createGoal: async (input, sourceMessageId) => {
        try {
          await api.createGoal({
            title: input.title,
            category: input.category,
            priority: input.priority,
            dueDate: input.dueDate,
            weeklyAvailableMinutes: input.weeklyAvailableMinutes,
            completionCriteria: input.completionCriteria,
            ...(sourceMessageId ? { sourceMessageId } : {}),
          });
          await refresh();
          return ok('目标已创建。');
        } catch (caught) {
          if (caught instanceof HttpError && caught.code === 'DRAFT_ALREADY_USED') {
            return { ok: false, message: api.messageOf(caught), code: caught.code };
          }
          return fail(api.messageOf(caught));
        }
      },
      updateGoal: async (goalId, input) => {
        const current = stateRef.current.goals.find((goal) => goal.goalId === goalId);
        if (!current) return fail('找不到要编辑的目标。');
        const payload: {
          sourceVersion: string;
          title?: string;
          category?: string;
          priority?: string;
          dueDate?: string;
          weeklyAvailableMinutes?: number;
          completionCriteria?: string;
        } = { sourceVersion: current.sourceVersion };
        if (input.title !== current.title) payload.title = input.title;
        if (input.category !== current.category) payload.category = input.category;
        if (input.priority !== current.priority) payload.priority = input.priority;
        if (input.dueDate !== current.dueDate) payload.dueDate = input.dueDate;
        if (input.weeklyAvailableMinutes !== current.weeklyAvailableMinutes) {
          payload.weeklyAvailableMinutes = input.weeklyAvailableMinutes;
        }
        if (input.completionCriteria !== current.completionCriteria) {
          payload.completionCriteria = input.completionCriteria;
        }
        if (Object.keys(payload).length === 1) return ok('没有需要保存的变化。');
        try {
          await api.updateGoal(goalId, payload);
          await refresh();
          return ok('目标已保存。');
        } catch (caught) {
          return fail(api.messageOf(caught));
        }
      },
      setTaskStatus: async (taskId, status) => {
        const current = stateRef.current;
        const task = current.tasks.find((item) => item.taskId === taskId);
        const goal = current.goals.find((item) => item.goalId === task?.goalId);
        if (!task || !goal) return fail('找不到任务或目标。');
        // 乐观更新：先落本地状态让进度摘要立刻变化，失败时整份状态回滚。
        const previous = current;
        commit({
          ...current,
          tasks: current.tasks.map((item) => (item.taskId === taskId ? { ...item, status } : item)),
        });
        try {
          await api.updateTaskStatus(taskId, {
            status,
            sourceVersion: goal.sourceVersion,
          });
          await refresh();
          return ok('任务状态已更新。');
        } catch (caught) {
          commit(previous);
          return fail(api.messageOf(caught));
        }
      },
      updateTask: async (taskId, input) => {
        const current = stateRef.current;
        const task = current.tasks.find((item) => item.taskId === taskId);
        const goal = current.goals.find((item) => item.goalId === task?.goalId);
        if (!task || !goal) return fail('找不到任务或目标。');
        const title = input.title?.trim();
        if (title === '') {
          // 与后端 422 同一句话；空标题不发出请求，本地也不落空值。
          return fail('标题不能为空。');
        }
        const payload: {
          sourceVersion: string;
          title?: string;
          dueDate?: string | null;
          priority?: string;
          plannedMinutes?: number;
          completionCriteria?: string;
        } = { sourceVersion: goal.sourceVersion };
        if (title !== undefined && title !== task.title) {
          payload.title = title;
        }
        if (input.dueDate !== undefined && input.dueDate !== task.dueDate) {
          payload.dueDate = input.dueDate;
        }
        if (input.priority !== undefined && input.priority !== task.priority) {
          payload.priority = input.priority;
        }
        if (input.plannedMinutes !== undefined && input.plannedMinutes !== task.plannedMinutes) {
          payload.plannedMinutes = input.plannedMinutes;
        }
        if (input.completionCriteria !== undefined && input.completionCriteria !== task.completionCriteria) {
          payload.completionCriteria = input.completionCriteria;
        }
        if (Object.keys(payload).length === 1) return ok('没有需要保存的变化。');
        // 与状态变更一致：先乐观落本地字段，失败回滚整份状态。
        const previous = current;
        commit({
          ...current,
          tasks: current.tasks.map((item) =>
            item.taskId === taskId
              ? {
                  ...item,
                  title: title ?? item.title,
                  dueDate: input.dueDate !== undefined ? input.dueDate : item.dueDate,
                  priority: input.priority ?? item.priority,
                  plannedMinutes: input.plannedMinutes ?? item.plannedMinutes,
                  completionCriteria: input.completionCriteria ?? item.completionCriteria,
                }
              : item,
          ),
        });
        try {
          const result = await api.updateTaskStatus(taskId, payload);
          // 用返回体更新本地状态：后端已校验并回写字段，不再为一次改名整页 refresh。
          const saved = toTask(result.task);
          const latest = stateRef.current;
          commit({
            ...latest,
            tasks: latest.tasks.map((item) => (item.taskId === taskId ? saved : item)),
            goals: latest.goals.map((item) =>
              item.goalId === saved.goalId ? { ...item, sourceVersion: result.sourceVersion } : item,
            ),
          });
          return ok('任务已保存。');
        } catch (caught) {
          commit(previous);
          if (caught instanceof HttpError && caught.code === 'SOURCE_VERSION_CONFLICT') {
            // 别人先改了这份目标：回滚后重新拉取，页面不会停在旧数据上。
            await refresh();
            return fail('版本已变化，请刷新。');
          }
          if (caught instanceof HttpError && caught.status === 422 && input.title !== undefined) {
            return fail('标题不能为空。');
          }
          return fail(api.messageOf(caught));
        }
      },
      addLog: async (log) => {
        try {
          const result = await api.createExecutionLog(
            log.taskId,
            {
              actualMinutes: log.actualMinutes,
              content: log.note,
              blockedReason: log.outcome === '受阻原因' ? log.note : null,
              // 客户端时间仅作参考；服务端记录时间才进正式事实（DEC-04）。
              recordedAt: log.recordedAt || null,
            },
            api.newIdempotencyKey(),
          );
          await refresh();
          return result.replayed
            ? ok('这条记录已经保存，没有重复添加。')
            : ok('进展记录已保存。');
        } catch (caught) {
          return fail(api.messageOf(caught));
        }
      },
      correctLog: async (taskId, logId, input) => {
        try {
          await api.correctExecutionLog(taskId, logId, input);
          await refresh();
          return ok('进展记录已更正。');
        } catch (caught) {
          return fail(api.messageOf(caught));
        }
      },
      getStats: (goalId) => api.getGoalStats(goalId),
      getCalendar: (goalId) => api.getGoalCalendar(goalId),
      getAudits: (goalId) => api.getGoalAudits(goalId),
      reset: async () => {
        await refresh();
      },
      seedDemoData: async () => {
        try {
          const result = await api.seedDemoData();
          await refresh();
          return ok(
            `已写入 ${result.goalCount} 个演示目标、${result.taskCount} 个任务、${result.logCount} 条执行记录。`,
          );
        } catch (caught) {
          if (caught instanceof HttpError && caught.status === 404) {
            return fail('演示数据接口未开启：请在后端设置 DEMO_DATA_ENABLED=true 并重启。');
          }
          return fail(api.messageOf(caught));
        }
      },
      resetDemoData: async () => {
        try {
          const result = await api.resetDemoData();
          await refresh();
          return ok(`已清空 ${result.removedGoals} 个演示目标。`);
        } catch (caught) {
          if (caught instanceof HttpError && caught.status === 404) {
            return fail('演示数据接口未开启：请在后端设置 DEMO_DATA_ENABLED=true 并重启。');
          }
          return fail(api.messageOf(caught));
        }
      },
      updateDraft: (proposalId, draft) => {
        const proposal = findProposal(proposalId);
        if (!proposal || proposal.status !== 'PENDING_REVIEW') return;
        patchProposal(proposalId, {
          draftSummary: draft.summary ?? proposal.draftSummary,
          draftCommands: draft.commands ?? proposal.draftCommands,
          draftDirty: true,
        });
      },
      abandonDraft: (proposalId) => {
        const proposal = findProposal(proposalId);
        if (!proposal) return;
        patchProposal(proposalId, {
          draftSummary: proposal.summary,
          draftCommands: structuredClone(proposal.commands),
          draftDirty: false,
          structureError: null,
        });
      },
      omitOneExistingTask: async (proposalId) => {
        const proposal = findProposal(proposalId);
        if (!proposal || proposal.status !== 'PENDING_REVIEW') return '找不到待确认方案。';
        const index = proposal.draftCommands.findIndex(
          (command: ChangeCommand) =>
            command.entityType === 'TASK' &&
            (command.operation === 'KEEP' || command.operation === 'UPDATE') &&
            Boolean(command.targetId),
        );
        if (index < 0) return '当前没有可遗漏的已有任务。初始计划里的任务都还是新增。';
        patchProposal(proposalId, {
          draftCommands: proposal.draftCommands.filter((_, itemIndex) => itemIndex !== index),
          draftDirty: true,
        });
        return '已从命令草稿去掉一项已有任务。差异表尚未更新，请提交修改并重算。';
      },
      removeCreateCommand: (proposalId, localRef) => {
        const proposal = findProposal(proposalId);
        if (!proposal || proposal.status !== 'PENDING_REVIEW') return;
        patchProposal(proposalId, {
          draftCommands: proposal.draftCommands.filter(
            (command) => !(command.operation === 'CREATE' && command.localRef === localRef),
          ),
          draftDirty: true,
        });
      },
      recalculate: async (proposalId) => {
        const proposal = findProposal(proposalId);
        if (!proposal || proposal.status !== 'PENDING_REVIEW') return fail('找不到待确认方案。');
        try {
          const dto: ProposalDto = await api.updateProposal(proposal.proposalId, {
            proposalRevision: proposal.proposalRevision,
            summary: proposal.draftSummary,
            commands: proposal.draftCommands.map(toCommandPayload),
          });
          const next = toProposal(dto);
          next.draftSummary = proposal.draftSummary;
          upsertProposal(next);
          return ok(`已重算。方案修订现为 ${dto.proposalRevision}，差异由服务端生成。`);
        } catch (caught) {
          if (caught instanceof HttpError && caught.code === 'INVALID_PROPOSAL') {
            const violations =
              (caught.details as { violations?: { code: string; message: string }[] } | undefined)?.violations ?? [];
            const text = violations.length
              ? violations.map((item) => `${item.code}：${item.message}`).join(' ')
              : api.messageOf(caught);
            patchProposal(proposalId, { structureError: text });
            return fail(text);
          }
          return fail(api.messageOf(caught));
        }
      },
      confirmShownDiffs: async (proposalId) => {
        const proposal = findProposal(proposalId);
        if (!proposal || proposal.status !== 'PENDING_REVIEW') return fail('找不到待确认方案。');
        if (proposal.draftDirty) {
          return fail('命令已修改但尚未重算。请先提交修改并重算差异，再确认当前展示的差异。');
        }
        if (proposal.structureError) {
          return fail('上一轮重算没有通过，不能确认。正式事实未改变。');
        }
        if (!hasEffectiveChange(proposal.diffs)) {
          return fail('这份已展示的差异没有可应用的变更。请修改命令并重算，或拒绝该方案。没有请求后端。');
        }
        try {
          const result = await api.confirmProposal(
            proposal.proposalId,
            {
              proposalRevision: proposal.proposalRevision,
              sourceVersion: proposal.sourceVersion,
              summary: proposal.draftSummary,
              commands: proposal.commands.map(toCommandPayload),
            },
            confirmationKey(proposal.proposalId, proposal.proposalRevision),
          );
          const notice = describeConfirmation(result);
          patchProposal(proposalId, {
            status: result.status === 'APPLIED' ? 'APPLIED' : proposal.status,
            confirmationPending: result.status === 'RESULT_PENDING_CHECK',
            confirmationId: result.confirmationId,
            localNotice: notice,
          });
          await refresh();
          const dto = await api.getProposal(proposalId).catch(() => null);
          if (dto) {
            patchProposal(proposalId, {
              status: dto.status,
              proposalRevision: dto.proposalRevision,
              confirmationPending: dto.confirmation?.status === 'RESULT_PENDING_CHECK',
              confirmationId: dto.confirmation?.confirmationId,
              localNotice: notice,
            });
          }
          return { ok: result.status === 'APPLIED', message: notice };
        } catch (caught) {
          const message = api.messageOf(caught);
          patchProposal(proposalId, { localNotice: `确认未成功：${message}` });
          return fail(message);
        }
      },
      rejectPending: async (proposalId) => {
        const proposal = findProposal(proposalId);
        if (!proposal || proposal.status !== 'PENDING_REVIEW') return fail('找不到待确认方案。');
        try {
          const dto = await api.rejectProposal(proposal.proposalId, {
            proposalRevision: proposal.proposalRevision,
            reason: proposal.draftSummary || null,
          });
          const next = toProposal(dto);
          next.localNotice = '已放弃，尚未生效。正式任务保持原样。';
          upsertProposal(next);
          return ok(next.localNotice);
        } catch (caught) {
          return fail(api.messageOf(caught));
        }
      },
      generateInitial: (goalId, intent, requestId) => runGeneration(goalId, 'INITIAL', intent, requestId),
      generateAdjustment: (goalId, intent, requestId) => runGeneration(goalId, 'ADJUSTMENT', intent, requestId),
    };
  }, [state, loading, error, refresh]);

  return <StoreContext.Provider value={apiSurface}>{children}</StoreContext.Provider>;
}
