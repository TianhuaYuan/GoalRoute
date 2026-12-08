import { describe, expect, it } from 'vitest';
import { describeConfirmation, toProposal, toTask, type ConfirmationDto, type ProposalDto, type TaskDto } from './adapter';

const base: TaskDto = { taskId: 't1', goalId: 'g1', stageId: 's1', parentTaskId: null,
  title: '练习', status: 'TODO', dueDate: null, priority: 'NORMAL', plannedMinutes: 30, completionCriteria: '完成' };

describe('任务优先级映射', () => {
  it.each([['HIGH', '高'], ['NORMAL', '中'], ['LOW', '低'], ['高', '高'], ['低', '低']] as const)(
    '将 %s 显示为 %s', (priority, expected) => {
      expect(toTask({ ...base, priority }).priority).toBe(expected);
    },
  );
});

describe('方案确认提示', () => {
  const confirmation: ConfirmationDto = { confirmationId: 'c1', proposalId: 'p1', status: 'RESULT_PENDING_CHECK',
    replayed: false, appliedAt: null, sourceVersion: 'sv-1', currentVersion: null, appliedEntities: null,
    savedError: null, readback: null, retryAfterSeconds: null };
  it.each(['RESULT_PENDING_CHECK', 'INTERRUPTED_UNCERTAIN'] as const)('%s 不声称方案已应用或未生效', status => {
    const notice = describeConfirmation({ ...confirmation, status });
    expect(notice).toContain('无法');
    expect(notice).toContain('暂勿重复提交');
    expect(notice).not.toContain('未发生变化');
  });
  it('重新读取方案时保留待核实状态', () => {
    const dto: ProposalDto = { proposalId: 'p1', attemptId: 'a1', goalId: 'g1', mode: 'INITIAL', status: 'APPLIED',
      proposalRevision: 1, sourceVersion: 'sv-1', sourceCapturedAt: '', summary: null, diffs: [], isStale: false,
      createdAt: '', updatedAt: '', confirmation: { confirmationId: 'c1', status: 'RESULT_PENDING_CHECK' } };
    const result = toProposal(dto);
    expect(result.confirmationPending).toBe(true);
    expect(result.localNotice).toContain('无法核实');
    expect(toProposal({ ...dto, confirmation: { confirmationId: 'c1', status: 'APPLIED' } }).confirmationPending).toBe(false);
  });
});
