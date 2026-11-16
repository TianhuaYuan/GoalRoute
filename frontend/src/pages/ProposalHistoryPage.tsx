import { useState } from 'react';
import { Link, useParams } from 'react-router';
import * as api from '../api/client';
import { messageOf } from '../api/client';
import type { PlanningTraceDto } from '../api/adapter';
import { DelayedSkeleton } from '../components/DelayedSkeleton';
import { EmptyState } from '../components/EmptyState';
import { ProposalDiffView } from '../components/ProposalDiffView';
import { Badge } from '../components/ui/badge';
import { Button } from '../components/ui/button';
import { MODE_LABEL, PROPOSAL_STATUS_LABEL, TRACE_STATUS_LABEL } from '../labels';
import { stagesForGoal, tasksForGoal } from '../mock/engine';
import { useDemoStore } from '../store';
import type { MockProposal } from '../types';
import { formatTimestamp } from '../utils/format';

type TraceState = 'loading' | PlanningTraceDto | { error: string };

function statusTone(status: MockProposal['status']): string {
  if (status === 'APPLIED') return 'border-accent-strong/40 text-accent-strong';
  if (status === 'REJECTED') return 'border-border text-muted-foreground';
  return 'border-amber-600/50 text-amber-700 dark:text-amber-400';
}

/**
 * R11 方案历史 + R5 规划轨迹：只读页面。
 * 方案来自 store（mock 与 api 两套实现都已加载），轨迹只在真实接口模式下按需读取。
 * 每份方案是一行，展开后才看差异和轨迹，避免一打开就是一叠卡片。
 */
export function ProposalHistoryPage() {
  const { goalId = '' } = useParams();
  const store = useDemoStore();
  const real = store.mode === 'api';
  const [openId, setOpenId] = useState<string | null>(null);
  const [traces, setTraces] = useState<Record<string, TraceState>>({});
  const goal = store.state.goals.find((item) => item.goalId === goalId);

  if (store.loading) {
    return (
      <div className="w-full">
        <DelayedSkeleton active label="正在读取目标与方案" rows={5} />
      </div>
    );
  }

  if (store.error) {
    return (
      <div className="w-full">
        <EmptyState
          variant="error"
          title="读取失败"
          description="点「重试」再读一次。"
          result="读到之后，这份目标的方案会按时间列在这里。"
          actions={
            <Button size="sm" variant="outline" onClick={() => void store.refresh()}>
              重试
            </Button>
          }
        />
      </div>
    );
  }

  if (!goal) {
    return (
      <div className="w-full">
        <EmptyState
          bordered={false}
          title="找不到这个目标"
          description="返回目标列表，打开仍然存在的目标。"
          result="打开之后，可以查看它的方案历史。"
          actions={
            <Button asChild>
              <Link to="/goals">返回目标列表</Link>
            </Button>
          }
        />
      </div>
    );
  }

  const proposals = store.state.proposals
    .filter((proposal) => proposal.goalId === goal.goalId)
    .slice()
    .sort((left, right) => right.createdAt.localeCompare(left.createdAt));

  const stageNames = new Map(
    stagesForGoal(store.state.stages, goal.goalId).map((stage) => [stage.stageId, stage.title]),
  );
  const taskNames = new Map(
    tasksForGoal(store.state.tasks, store.state.stages, goal.goalId).map((task) => [task.taskId, task.title]),
  );
  const labelFor = (diff: MockProposal['diffs'][number]): string | undefined => {
    if (diff.targetId) return taskNames.get(diff.targetId) ?? stageNames.get(diff.targetId);
    return diff.after?.title;
  };

  const loadTrace = async (proposal: MockProposal) => {
    if (!proposal.attemptId) return;
    setTraces((current) => ({ ...current, [proposal.proposalId]: 'loading' }));
    try {
      const trace = await api.getAttemptTrace(goal.goalId, proposal.attemptId);
      setTraces((current) => ({ ...current, [proposal.proposalId]: trace }));
    } catch (error) {
      setTraces((current) => ({ ...current, [proposal.proposalId]: { error: messageOf(error) } }));
    }
  };

  return (
    <div className="w-full">
      {proposals.length > 0 ? (
        <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-2">
          <p className="m-0 text-xs text-muted-foreground">共 {proposals.length} 份方案</p>
          <Button variant="outline" size="sm" asChild>
            <Link to={`/goals/${goal.goalId}/planning`}>打开方案预览</Link>
          </Button>
        </div>
      ) : null}
      {proposals.length === 0 ? (
        <EmptyState
          bordered={false}
          title="还没有方案"
          description="到方案预览生成一份，确认或放弃后再回来看。"
          result="生成过的方案会按时间留在这里。"
          actions={
            <Button asChild>
              <Link to={`/goals/${goal.goalId}/planning`}>生成方案</Link>
            </Button>
          }
        />
      ) : (
        <div role="list" className="m-0 border-t border-[var(--gr-hairline)]">
          {proposals.map((proposal) => {
            const expanded = openId === proposal.proposalId;
            const trace = traces[proposal.proposalId];
            const counts = proposal.diffs.reduce<Record<string, number>>((acc, diff) => {
              acc[diff.operation] = (acc[diff.operation] ?? 0) + 1;
              return acc;
            }, {});
            return (
              <div role="listitem" key={proposal.proposalId} className="border-b border-[var(--gr-hairline)] py-3">
                <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant="outline" className={statusTone(proposal.status)}>
                        {PROPOSAL_STATUS_LABEL[proposal.status]}
                      </Badge>
                      <Badge variant="outline" className="text-muted-foreground">
                        {MODE_LABEL[proposal.mode]}
                      </Badge>
                      <span className="text-sm text-foreground tabular-nums">{formatTimestamp(proposal.createdAt)}</span>
                    </div>
                    <p className="m-0 mt-2 max-w-[40em] text-sm leading-6 text-foreground">{proposal.summary}</p>
                    <p className="m-0 mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground tabular-nums">
                      <span>方案修订 {proposal.proposalRevision}</span>
                      <span>新增 {counts.CREATE ?? 0}</span>
                      <span>修改 {counts.UPDATE ?? 0}</span>
                      <span>保留 {counts.KEEP ?? 0}</span>
                    </p>
                  </div>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="self-start"
                    aria-expanded={expanded}
                    onClick={() => setOpenId(expanded ? null : proposal.proposalId)}
                  >
                    {expanded ? '收起' : '查看'}
                  </Button>
                </div>
                {expanded ? (
                  <div className="mt-4 border-t border-[var(--gr-hairline)] pt-4">
                    <p className="m-0 mb-3 text-xs text-muted-foreground tabular-nums">
                      最近更新 {formatTimestamp(proposal.updatedAt)}
                    </p>
                    {proposal.diffs.length === 0 ? (
                      <p className="m-0 text-sm text-muted-foreground">没有改动</p>
                    ) : (
                      <ProposalDiffView diffs={proposal.diffs} labelFor={labelFor} mode={real ? 'api' : 'mock'} />
                    )}
                    <section className="mt-6" aria-label="规划轨迹">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h3 className="m-0 text-lg leading-6 font-semibold text-foreground">规划轨迹</h3>
                        {real && proposal.attemptId ? (
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={trace === 'loading'}
                            onClick={() => void loadTrace(proposal)}
                          >
                            {trace === 'loading' ? '读取中…' : trace ? '重新读取轨迹' : '读取规划轨迹'}
                          </Button>
                        ) : (
                          <p className="m-0 text-xs text-muted-foreground">演示模式不读取规划轨迹。</p>
                        )}
                      </div>
                      {trace && trace !== 'loading' ? (
                        'error' in trace ? (
                          <p className="m-0 mt-2 text-xs leading-5 text-destructive">轨迹读取失败：{trace.error}</p>
                        ) : (
                          <div className="mt-3">
                            <p className="m-0 text-xs leading-5 text-muted-foreground">
                              提供方 {trace.provider ?? '—'} · {trace.mock ? 'mock/确定性' : '真实模型'} · 尝试状态{' '}
                              {trace.status}
                              {trace.fallbackReason ? ` · 回退原因 ${trace.fallbackReason}` : ''}
                            </p>
                            {trace.steps.length === 0 ? (
                              <p className="m-0 mt-2 text-xs text-muted-foreground">这次尝试没有留下轨迹步骤。</p>
                            ) : (
                              <ol className="m-0 mt-2 list-none border-t border-[var(--gr-hairline)] p-0">
                                {trace.steps.map((step) => (
                                  <li
                                    key={`${step.sequence}-${step.step}`}
                                    className="border-b border-[var(--gr-hairline)] py-2"
                                  >
                                    <p className="m-0 text-sm text-foreground">
                                      <span className="tabular-nums text-muted-foreground">{step.sequence}.</span>{' '}
                                      {step.step}
                                    </p>
                                    <p className="m-0 mt-0.5 text-xs leading-5 text-muted-foreground tabular-nums">
                                      {TRACE_STATUS_LABEL[step.status]} · {step.durationMs} ms ·{' '}
                                      {formatTimestamp(step.recordedAt)}
                                    </p>
                                  </li>
                                ))}
                              </ol>
                            )}
                          </div>
                        )
                      ) : null}
                    </section>
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
