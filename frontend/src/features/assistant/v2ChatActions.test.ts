import { describe, expect, it } from 'vitest';
import type { AgentMessageDto } from '../../api/adapter';
import { parseV2Action, planReviewIntent, toV2ChatMessages } from './v2ChatActions';

function message(action: Record<string, unknown>, extra: Record<string, unknown> = {}): AgentMessageDto {
  return {
    messageId: 'm1',
    sessionId: 's1',
    role: 'ASSISTANT',
    content: '我准备了一项变更。',
    sequenceNo: 2,
    payload: { generatedByServer: true, action, ...extra },
    createdAt: '2026-12-13T21:09:00+08:00',
  };
}

describe('规划助手动作解析', () => {
  it('任务状态变更：校验状态取值，卡片显示中文状态', () => {
    const parsed = parseV2Action(message({ type: 'task_status', taskId: 't1', title: '跑 5 公里', before: 'TODO', after: 'IN_PROGRESS', sourceVersion: 'sv-3' }));
    expect(parsed?.action).toEqual({ type: 'task_status', taskId: 't1', after: 'IN_PROGRESS', sourceVersion: 'sv-3' });
    expect(parsed?.card).toMatchObject({ kind: 'task_status', title: '待确认：更新任务状态', subtitle: '跑 5 公里', fields: [{ label: '任务状态', after: '进行中' }] });
    expect(parsed?.card.applied).toBeUndefined();
  });

  it('非法状态、缺少版本号或不是服务端生成的消息都不生成卡片', () => {
    expect(parseV2Action(message({ type: 'task_status', taskId: 't1', title: 'x', before: 'TODO', after: 'DONE', sourceVersion: 'sv-1' }))).toBeNull();
    expect(parseV2Action(message({ type: 'task_status', taskId: 't1', title: 'x', before: 'TODO', after: 'BLOCKED' }))).toBeNull();
    expect(parseV2Action(message({ type: 'task_status', taskId: 't1', title: 'x', before: 'TODO', after: 'BLOCKED', sourceVersion: 'sv-1' }, { generatedByServer: false }))).toBeNull();
  });

  it('任务字段修改：优先级与分钟数按可读格式显示', () => {
    const priority = parseV2Action(message({ type: 'task_edit', taskId: 't1', title: '跑 5 公里', field: 'priority', before: 'NORMAL', after: '高', sourceVersion: 'sv-1' }));
    expect(priority?.card.fields).toEqual([{ label: '优先级', after: '高' }]);
    const minutes = parseV2Action(message({ type: 'task_edit', taskId: 't1', title: '跑 5 公里', field: 'plannedMinutes', before: 60, after: 90, sourceVersion: 'sv-1' }));
    expect(minutes?.card.fields).toEqual([{ label: '预计投入', after: '90 分钟' }]);
    expect(parseV2Action(message({ type: 'task_edit', taskId: 't1', title: 'x', field: 'owner', before: null, after: 'y', sourceVersion: 'sv-1' }))).toBeNull();
  });

  it('执行记录：受阻记录展示受阻原因，并保留服务端给的幂等键', () => {
    const parsed = parseV2Action(message({ type: 'execution_log', taskId: 't1', title: '跑 5 公里', actualMinutes: 30, content: '等待依赖', blockedReason: '场地未开放', idempotencyKey: 'k-1' }));
    expect(parsed?.action).toEqual({ type: 'execution_log', taskId: 't1', actualMinutes: 30, content: '等待依赖', blockedReason: '场地未开放', idempotencyKey: 'k-1' });
    expect(parsed?.card.fields).toEqual([
      { label: '投入时长', after: '30 分钟' },
      { label: '记录类型', after: '受阻原因' },
      { label: '备注说明', after: '场地未开放' },
    ]);
    expect(parseV2Action(message({ type: 'execution_log', taskId: 't1', title: 'x', actualMinutes: -1, content: 'y', blockedReason: null, idempotencyKey: 'k' }))).toBeNull();
  });

  it('服务端回填的结果字段决定卡片是否显示为已生效', () => {
    const saved = parseV2Action(message({ type: 'execution_log', taskId: 't1', title: 'x', actualMinutes: 30, content: 'y', blockedReason: null, idempotencyKey: 'k' }, { actionResult: 'saved' }));
    expect(saved?.card).toMatchObject({ applied: true, appliedVersion: '已生效' });
    const untouched = parseV2Action(message({ type: 'execution_log', taskId: 't1', title: 'x', actualMinutes: 30, content: 'y', blockedReason: null, idempotencyKey: 'k' }, { actionResult: 'goal_unavailable' }));
    expect(untouched?.card.applied).toBeUndefined();
  });

  it('导航类动作不生成卡片；查看方案的意图单独读取', () => {
    expect(parseV2Action(message({ type: 'goal_choice', goalIds: ['g1'], intent: '调整排期' }))).toBeNull();
    expect(parseV2Action(message({ type: 'goal_creation', draft: { title: 'x' }, intent: '新建' }))).toBeNull();
    const review = message({ type: 'plan_review', intent: '顺延逾期任务' });
    expect(parseV2Action(review)).toBeNull();
    expect(planReviewIntent(review)).toBe('顺延逾期任务');
    expect(planReviewIntent(message({ type: 'task_status', taskId: 't1', title: 'x', before: 'TODO', after: 'BLOCKED', sourceVersion: 'sv-1' }))).toBeNull();
  });

  it('转换会话消息：跳过工具消息与空消息，保留用户与助手消息的顺序', () => {
    const base = { sessionId: 's1', createdAt: '2026-12-13T21:09:00+08:00' };
    const result = toV2ChatMessages([
      { ...base, messageId: 'u1', role: 'USER', content: '帮我看看快到期的任务', sequenceNo: 1, payload: null },
      { ...base, messageId: 'tool', role: 'TOOL', content: 'get_plan', sequenceNo: 2, payload: null },
      { ...base, messageId: 'empty', role: 'ASSISTANT', content: '  ', sequenceNo: 3, payload: null },
      { ...base, messageId: 'a1', role: 'ASSISTANT', content: '有一项任务今天到期。', sequenceNo: 4, payload: { generatedByServer: true } },
    ]);
    expect(result.map((item) => [item.id, item.role, item.content])).toEqual([
      ['u1', 'user', '帮我看看快到期的任务'],
      ['a1', 'assistant', '有一项任务今天到期。'],
    ]);
    expect(result[1].actionCard).toBeUndefined();
  });

  it('plan_review 动作在会话消息中生成前往路线图预览卡片', () => {
    const review = message({ type: 'plan_review', intent: '顺延逾期任务' });
    const [item] = toV2ChatMessages([review]);
    expect(item.actionCard).toMatchObject({
      kind: 'plan_review',
      subtitle: '顺延逾期任务',
    });
  });
});
