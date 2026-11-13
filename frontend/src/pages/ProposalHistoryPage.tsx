import { useState } from 'react';
import { Link, useParams } from 'react-router';
import * as api from '../api/client';
import { messageOf } from '../api/client';
import type { PlanningTraceDto } from '../api/adapter';
import { DelayedSkeleton } from '../components/DelayedSkeleton';
import { EmptyState } from '../components/EmptyState';
import { PageContainer } from '../components/PageContainer';
import { ProposalDiffView } from '../components/ProposalDiffView';
import { Alert } from '../components/ui/alert';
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
      <PageContainer title="正在读取方案历史" breadcrumb={[{ title: '目标列表' }]}>
        <DelayedSkeleton active label="正在读取目标与方案" rows={5} />
      </PageContainer>
    );
  }

  if (store.error) {
    return (
      <PageContainer title="读取失败" breadcrumb={[{ title: '目标列表' }]}>
        <Alert
          tone="error"
          title="读取失败"
          description={`${store.error}。检查服务后点「重试」。`}
          result="重试成功后，这页会回到方案历史列表；失败时已确认任务保持不变。"
          action={
            <Button size="sm" variant="outline" onClick={() => void store.refresh()}>
              重试
            </Button>
          }
        />
      </PageContainer>
    );
  }

  if (!goal) {
    return (
      <PageContainer title="没有这个目标" breadcrumb={[{ title: <Link to="/goals">目标列表</Link> }]}>
        <EmptyState
          title="当前账号下没有这个目标。"
          description="返回目标列表，改选一个仍在的目标。"
          result="打开之后，可以读这个目标的全部历史方案与规划轨迹。"
          actions={
            <Button asChild>
              <Link to="/goals">返回目标列表</Link>
            </Button>
          }
        />
      </PageContainer>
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
    <PageContainer
      title="方案历史"
      summary="这页只读：历史方案、当时展示的差异、以及生成阶段的只读轨迹。看中的方案要改，去方案预览。"
      breadcrumb={[
        { title: <Link to="/goals">目标列表</Link> },
        { title: <Link to={`/goals/${goal.goalId}`}>{goal.title}</Link> },
        { title: '方案历史' },
      ]}
      extra={
        <Button variant="outline" asChild>
          <Link to={`/goals/${goal.goalId}/planning`}>去方案预览</Link>
        </Button>
      }
    >
      {proposals.length === 0 ? (
        <EmptyState
          title="这个目标还没有任何方案。"
          description="去方案预览页生成初始计划或调整建议。"
          result="生成后，每次成功的方案都会在这里留一条只读记录。"
          actions={
            <Button asChild>
              <Link to={`/goals/${goal.goalId}/planning`}>去生成方案</Link>
            </Button>
          }
        />
      ) : (
        <>
          <p className="m-0 mb-3 text-xs text-muted-foreground">
            共 {proposals.length} 份方案 · 新→旧 · 只读，不提供删除
          </p>
          <div role="list" className="m-0 flex flex-col gap-3">
            {proposals.map((proposal) => {
              const expanded = openId === proposal.proposalId;
              const trace = traces[proposal.proposalId];
              const counts = proposal.diffs.reduce<Record<string, number>>((acc, diff) => {
                acc[diff.operation] = (acc[diff.operation] ?? 0) + 1;
                return acc;
              }, {});
              return (
                <div role="listitem" key={proposal.proposalId} className="rounded-md border border-border">
                  <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-3">
                    <div className="flex min-w-0 flex-wrap items-center gap-2">
                      <Badge variant="outline" className={statusTone(proposal.status)}>
                        {PROPOSAL_STATUS_LABEL[proposal.status]}
                      </Badge>
                      <Badge variant="outline" className="text-muted-foreground">
                        {MODE_LABEL[proposal.mode]}
                      </Badge>
                      <span className="text-sm text-foreground">{formatTimestamp(proposal.createdAt)}</span>
                      <span className="text-xs text-muted-foreground">
                        方案修订 {proposal.proposalRevision} · 新增 {counts.CREATE ?? 0} / 修改 {counts.UPDATE ?? 0} / 保留{' '}
                        {counts.KEEP ?? 0}
                      </span>
                    </div>
                    <Button
                      size="sm"
                      variant="ghost"
                      aria-expanded={expanded}
                      onClick={() => setOpenId(expanded ? null : proposal.proposalId)}
                    >
                      {expanded ? '收起详情' : '展开详情'}
                    </Button>
                  </div>
                  {expanded ? (
                    <div className="border-t border-border px-4 py-3">
                      <p className="m-0 mb-2 text-sm leading-6 text-foreground">{proposal.summary}</p>
                      <p className="m-0 mb-3 text-xs text-muted-foreground">
                        来源版本（不透明）{proposal.sourceVersion} · 最近更新 {formatTimestamp(proposal.updatedAt)}
                      </p>
                      {proposal.diffs.length === 0 ? (
                        <p className="m-0 text-sm text-muted-foreground">这份方案没有差异记录。</p>
                      ) : (
                        <ProposalDiffView diffs={proposal.diffs} labelFor={labelFor} mode={real ? 'api' : 'mock'} />
                      )}
                      <section className="mt-4" aria-label="规划轨迹">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <h3 className="m-0 text-sm font-medium text-foreground">规划轨迹</h3>
                          {real && proposal.attemptId ? (
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={trace === 'loading'}
                              onClick={() => void loadTrace(proposal)}
                            >
                              {trace === 'loading' ? '读取中…' : trace ? '重新读取轨迹' : '读取规划轨迹'}
                            </Button>
                          ) : null}
                        </div>
                        {!real ? (
                          <p className="m-0 mt-2 text-xs leading-5 text-muted-foreground">
                            轨迹只存在于真实接口模式。Mock 模式下没有生成尝试，不编造轨迹数据。
                          </p>
                        ) : null}
                        {real && !proposal.attemptId ? (
                          <p className="m-0 mt-2 text-xs leading-5 text-muted-foreground">
                            这份方案没有关联的生成尝试，无法读取轨迹。
                          </p>
                        ) : null}
                        {trace && trace !== 'loading' ? (
                          'error' in trace ? (
                            <p className="m-0 mt-2 text-xs leading-5 text-destructive">轨迹读取失败：{trace.error}</p>
                          ) : (
                            <div className="mt-2 flex flex-col gap-2">
                              <p className="m-0 text-xs text-muted-foreground">
                                提供方 {trace.provider ?? '—'} · {trace.mock ? 'mock/确定性' : '真实模型'} · 尝试状态{' '}
                                {trace.status}
                                {trace.fallbackReason ? ` · 回退原因 ${trace.fallbackReason}` : ''}
                              </p>
                              <table className="w-full text-left text-xs">
                                <thead className="text-muted-foreground">
                                  <tr>
                                    <th className="py-1 pr-3 font-medium">序</th>
                                    <th className="py-1 pr-3 font-medium">步骤</th>
                                    <th className="py-1 pr-3 font-medium">结果</th>
                                    <th className="py-1 pr-3 font-medium">耗时</th>
                                    <th className="py-1 font-medium">记录时间</th>
                                  </tr>
                                </thead>
                                <tbody>
                                  {trace.steps.map((step) => (
                                    <tr key={`${step.sequence}-${step.step}`} className="border-t border-border">
                                      <td className="py-1 pr-3">{step.sequence}</td>
                                      <td className="py-1 pr-3">{step.step}</td>
                                      <td className="py-1 pr-3">{TRACE_STATUS_LABEL[step.status]}</td>
                                      <td className="py-1 pr-3">{step.durationMs} ms</td>
                                      <td className="py-1">{formatTimestamp(step.recordedAt)}</td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                              {trace.steps.length === 0 ? (
                                <p className="m-0 text-xs text-muted-foreground">这次尝试没有留下轨迹步骤。</p>
                              ) : null}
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
        </>
      )}
    </PageContainer>
  );
}
