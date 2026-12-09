import { useLayoutEffect, useRef, useState } from 'react';
import { ArrowLeft, ChevronRight, Search } from 'lucide-react';
import '../studio-review.css';
import { formatProposalSummary } from './PlanningPage';
import { Link, useParams } from 'react-router';
import * as api from '../api/client';
import { messageOf } from '../api/client';
import type { PlanningTraceDto } from '../api/adapter';
import { DelayedSkeleton } from '../components/DelayedSkeleton';
import { EmptyState } from '../components/EmptyState';
import { ProposalDiffView } from '../components/ProposalDiffView';
import { Input } from '../components/ui/input';
import { Button } from '../components/ui/button';
import { MODE_LABEL, PROPOSAL_STATUS_LABEL, TRACE_STATUS_LABEL } from '../labels';
import { useDemoStore } from '../store';
import type { MockProposal } from '../types';
import { formatTimestamp } from '../utils/format';

type TraceState = 'loading' | PlanningTraceDto | { error: string };

const toolLabels: Record<string, string> = {
  get_current_plan: '读取当前阶段与任务',
  get_weekly_load: '检查每周负载',
  get_recent_execution_logs: '读取近期执行记录',
  check_proposal: '校验候选方案',
};

const statusNote: Record<MockProposal['status'], string> = {
  APPLIED: '这份方案已确认应用。下方保留应用时的差异。',
  REJECTED: '这份方案已放弃，所列建议未应用到目标。',
  PENDING_REVIEW: '这份方案正在等待确认。请在方案预览中核对并决定是否应用。',
};

export function ProposalHistoryPage() {
  const { goalId = '' } = useParams();
  const store = useDemoStore();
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
    .sort((left, right) => Date.parse(right.createdAt) - Date.parse(left.createdAt));

  if (proposals.length === 0) {
    return (
      <EmptyState
        bordered={false}
        title="还没有方案"
        description="到方案预览，为这个目标生成第一份规划草稿。"
        result="生成后，可在这里查阅方案的差异和审阅状态。"
        actions={<Button asChild><Link to={`/goals/${goalId}/planning`}>生成方案</Link></Button>}
      />
    );
  }

  return <HistoryList key={`${goalId}-${store.mode}`} goalId={goalId} proposals={proposals} real={store.mode === 'api'} />;
}

function HistoryList({ goalId, proposals, real }: { goalId: string; proposals: MockProposal[]; real: boolean }) {
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detailOpen, setDetailOpen] = useState(false);
  const [traces, setTraces] = useState<Record<string, TraceState>>({});
  const heading = useRef<HTMLHeadingElement>(null);
  const lastButton = useRef<HTMLButtonElement | null>(null);
  useLayoutEffect(() => {
    if (detailOpen) heading.current?.focus();
    else lastButton.current?.focus();
  }, [detailOpen, selectedId]);

  const term = query.trim().toLowerCase();
  const matches = proposals.filter((item) => [
    item.summary, item.confirmationPending ? '结果待核实' : PROPOSAL_STATUS_LABEL[item.status], MODE_LABEL[item.mode], formatTimestamp(item.createdAt),
    `第 ${item.proposalRevision} 版`,
  ].join(' ').toLowerCase().includes(term));
  const selected = matches.find((item) => item.proposalId === selectedId) ?? matches[0];
  const loadTrace = async (proposal: MockProposal) => {
    if (!proposal.attemptId) return;
    setTraces((current) => ({ ...current, [proposal.proposalId]: 'loading' }));
    try {
      const trace = await api.getAttemptTrace(goalId, proposal.attemptId);
      setTraces((current) => ({ ...current, [proposal.proposalId]: trace }));
    } catch (error) {
      setTraces((current) => ({ ...current, [proposal.proposalId]: { error: messageOf(error) } }));
    }
  };

  return (
    <div className="studio-review">
      <header className="history-head">
        <h2>方案历史</h2>
        <Button variant="outline" size="sm" asChild>
          <Link to={`/goals/${goalId}/planning`}>打开方案预览</Link>
        </Button>
      </header>
      <div className="history-layout" data-detail-open={detailOpen && Boolean(selected)}>
        <section className="history-index" aria-label="方案列表">
          <label className="history-search">
            <Search size={16} aria-hidden="true" />
            <Input type="search" aria-label="查找方案" placeholder="查找摘要、状态或日期" value={query}
              onChange={(event) => {
                lastButton.current = null;
                setSelectedId(null);
                setDetailOpen(false);
                setQuery(event.target.value);
              }} />
          </label>
          <p className="review-meta" role="status">
            <span>{term ? `找到 ${matches.length} 份方案` : `共 ${proposals.length} 份方案`}</span> · 最新在前
          </p>
          <ol className="history-items">
            {matches.map((item) => (
              <li key={item.proposalId}>
                <button
                  type="button"
                  aria-current={item.proposalId === selected?.proposalId ? 'true' : undefined}
                  onClick={(event) => {
                    lastButton.current = event.currentTarget;
                    setSelectedId(item.proposalId);
                    setDetailOpen(true);
                  }}
                >
                  <span className="history-item-meta">
                    <time dateTime={item.createdAt}>{formatTimestamp(item.createdAt)}</time>
                    <span className="history-status" data-status={item.confirmationPending ? 'PENDING_REVIEW' : item.status}>{item.confirmationPending ? '结果待核实' : PROPOSAL_STATUS_LABEL[item.status]}</span>
                  </span>
                  <strong>{formatProposalSummary(item.summary) || MODE_LABEL[item.mode]}</strong>
                  <span className="history-item-meta">{MODE_LABEL[item.mode]} · 第 {item.proposalRevision} 版 <ChevronRight size={16} aria-hidden="true" /></span>
                </button>
              </li>
            ))}
          </ol>
          {matches.length === 0 && <Button variant="outline" size="sm" onClick={() => setQuery('')}>清除搜索</Button>}
        </section>
        {selected && (
          <section className="history-detail" aria-label="所选方案">
            <Button variant="ghost" size="sm" className="history-back" onClick={() => setDetailOpen(false)}>
              <ArrowLeft aria-hidden="true" />返回方案列表
            </Button>
            <p className="review-meta">生成于 {formatTimestamp(selected.createdAt)} · 最近更新 {formatTimestamp(selected.updatedAt)}</p>
            <h3 ref={heading} tabIndex={-1}>{MODE_LABEL[selected.mode]}方案 · 第 {selected.proposalRevision} 版</h3>
            <p className="review-summary">{formatProposalSummary(selected.summary)}</p>
            <p className="history-note">{selected.confirmationPending ? '方案已提交，结果暂未核实。请前往方案预览重新核实，暂勿重复提交。' : statusNote[selected.status]}</p>
            <ProposalDiffView key={selected.proposalId} title="当时的方案差异" diffs={selected.diffs} historical />
            <TraceSection real={real} proposal={selected} trace={traces[selected.proposalId]} loadTrace={loadTrace} />
          </section>
        )}
      </div>
    </div>
  );
}

function TraceSection({ real, proposal, trace, loadTrace }: {
  real: boolean;
  proposal: MockProposal;
  trace: TraceState | undefined;
  loadTrace: (proposal: MockProposal) => Promise<void>;
}) {
  return (
    <section className="mt-6" aria-label="规划轨迹">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="m-0 text-base font-semibold text-foreground">规划轨迹</h4>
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
          <p className="m-0 text-xs text-muted-foreground">{real ? '这份方案没有关联的规划尝试。' : '演示模式不读取规划轨迹。'}</p>
        )}
      </div>
      {real && trace && trace !== 'loading' ? (
        'error' in trace ? (
          <p role="alert" className="m-0 mt-2 text-xs leading-5 text-destructive">轨迹读取失败：{trace.error}</p>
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
                      {step.step === 'TOOL_CALL' && typeof step.detail.tool === 'string'
                        ? toolLabels[step.detail.tool] ?? '只读工具调用'
                        : step.step}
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
  );
}
