import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { DataTable, type DataTableColumn } from '../components/DataTable';
import { useMediaQuery } from '../lib/useMediaQuery';
import { DetailSpine } from '../components/DetailSpine';
import { GoalProgressSummary } from '../components/GoalProgressSummary';
import { Alert } from '../components/ui/alert';
import { Button } from '../components/ui/button';
import { EmptyState } from '../components/EmptyState';
import { stagesForGoal, tasksForGoal } from '../mock/engine';
import { useDemoStore } from '../store';
import type { GoalAuditItem, GoalAudits, GoalStats } from '../types';
import { formatDateCN, formatMinutes, formatMonthDayTime } from '../utils/format';

const AUDIT_ENTITY_LABEL: Record<string, string> = {
  GOAL: '目标',
  STAGE: '阶段',
  TASK: '任务',
  EXECUTION_LOG: '执行记录',
};

function auditValue(value: unknown): string {
  if (value === null || value === undefined) return '空';
  return typeof value === 'string' ? value : JSON.stringify(value);
}

function describeAuditChange(item: GoalAuditItem): string {
  const before = item.beforeSnapshot ?? {};
  const after = item.afterSnapshot ?? {};
  const keys = [...new Set([...Object.keys(before), ...Object.keys(after)])];
  const changed = keys.filter(
    (key) => JSON.stringify(before[key]) !== JSON.stringify(after[key]),
  );
  if (changed.length === 0) return '无字段差异';
  return changed
    .map((key) => `${key}: ${auditValue(before[key])} → ${auditValue(after[key])}`)
    .join('；');
}

function auditStamp(value: string): string {
  return formatMonthDayTime(value);
}

export function GoalDetailPage() {
  const { goalId = '' } = useParams();
  const navigate = useNavigate();
  const { state, getStats, getAudits } = useDemoStore();
  const goal = state.goals.find((item) => item.goalId === goalId);
  const narrow = useMediaQuery('(max-width: 1023px)');
  const goalVersion = goal?.sourceVersion;
  const [stats, setStats] = useState<GoalStats | null>(null);
  const [statsError, setStatsError] = useState<string | null>(null);
  const [statsLoading, setStatsLoading] = useState(false);
  const [statsReloadKey, setStatsReloadKey] = useState(0);
  const [audits, setAudits] = useState<GoalAudits | null>(null);
  const [auditsError, setAuditsError] = useState<string | null>(null);
  const [auditsLoading, setAuditsLoading] = useState(false);
  const [auditsReloadKey, setAuditsReloadKey] = useState(0);

  useEffect(() => {
    if (!goalId) return;
    let cancelled = false;
    setStatsError(null);
    setStatsLoading(true);
    getStats(goalId)
      .then((data) => {
        if (cancelled) return;
        setStats(data);
        setStatsLoading(false);
      })
      .catch((caught: unknown) => {
        if (cancelled) return;
        setStats(null);
        setStatsError(caught instanceof Error ? caught.message : String(caught));
        setStatsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [goalId, getStats, statsReloadKey]);

  useEffect(() => {
    if (!goalId || !goalVersion) return;
    let cancelled = false;
    setAuditsError(null);
    setAuditsLoading(true);
    getAudits(goalId)
      .then((data) => {
        if (cancelled) return;
        setAudits(data);
        setAuditsLoading(false);
      })
      .catch((caught: unknown) => {
        if (cancelled) return;
        setAudits(null);
        setAuditsError(caught instanceof Error ? caught.message : String(caught));
        setAuditsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [goalId, goalVersion, getAudits, auditsReloadKey]);

  // 页头、加载与错误态由 GoalShell 统一处理，这里只渲染概览内容。
  if (!goal) return null;

  const stages = stagesForGoal(state.stages, goal.goalId);
  const tasks = tasksForGoal(state.tasks, state.stages, goal.goalId);
  const logs = state.logs.filter((log) => log.goalId === goal.goalId);
  const pending = state.proposals.some(
    (proposal) => proposal.goalId === goal.goalId && proposal.status === 'PENDING_REVIEW',
  );

  const auditColumns: DataTableColumn<GoalAuditItem>[] = [
    { title: '时间', dataIndex: 'createdAt', width: 170, render: (value) => auditStamp(value as string) },
    {
      title: '对象',
      dataIndex: 'entityType',
      width: 90,
      render: (value) => AUDIT_ENTITY_LABEL[value as string] ?? (value as string),
    },
    {
      title: '操作',
      dataIndex: 'operation',
      width: 100,
      render: (value) => <span className="gr-meta-code">{value as string}</span>,
    },
    { title: '变更', key: 'change', render: (_, item) => describeAuditChange(item) },
    {
      title: '关联',
      key: 'link',
      width: 180,
      render: (_, item) => (
        <span className="text-muted-foreground">
          {item.proposalId ?? item.confirmationId ?? '—'}
        </span>
      ),
    },
  ];

  return (
    <div className="studio-overview">
      <div className="min-w-0">
        {pending ? (
          <p className="m-0 mb-4 inline-flex items-center gap-2 text-xs text-[var(--gr-amber)]">
            <span aria-hidden="true" className="size-1.5 bg-[var(--gr-amber)]" />
            有待确认方案，尚未生效
          </p>
        ) : null}

        <div className="studio-roadmap">
          <DetailSpine
            goalId={goal.goalId}
            stages={stages}
            tasks={tasks}
            onOpenPlanning={() => navigate(`/goals/${goal.goalId}/planning`)}
          />
        </div>
        <div className="studio-goal-summary">
          <GoalProgressSummary
            goal={goal}
            tasks={tasks}
            logs={logs}
            stats={stats}
            statsError={statsError}
            statsLoading={statsLoading}
            onRetryStats={() => setStatsReloadKey((value) => value + 1)}
          />
        </div>
        <details className="detail-history mt-10 border-t border-[var(--gr-hairline)] pt-4" aria-label="变更历史">
          <summary className="inline-flex cursor-pointer list-none items-center gap-1.5 text-sm text-[var(--gr-muted)] transition-colors hover:text-[var(--gr-ink)] [&::-webkit-details-marker]:hidden">
            变更历史
          </summary>
          <div className="mt-4">
            {auditsError ? (
              <Alert
                tone="error"
                title="变更历史读取失败"
                action={
                  <Button variant="outline" size="sm" onClick={() => setAuditsReloadKey((value) => value + 1)}>
                    重试
                  </Button>
                }
              />
            ) : null}
            {auditsLoading && !audits && !auditsError ? (
              <div className="detail-history-skeleton" aria-hidden="true">
                <span />
                <span />
                <span />
              </div>
            ) : null}
            {audits && audits.items.length > 0 ? (
              <DataTable
                rowKey="auditId"
                size="small"
                pagination={false}
                columns={auditColumns}
                dataSource={audits.items}
              />
            ) : audits ? (
              <EmptyState
                title="还没有变更记录"
                actions={
                  <Button asChild variant="outline">
                    <Link to={`/goals/${goal.goalId}/planning`}>打开方案预览</Link>
                  </Button>
                }
              />
            ) : null}
          </div>
        </details>
      </div>
      <aside className="studio-goal-inspector detail-facts-section detail-facts-section--aside" aria-label="目标事实">
        <details open={!narrow}>
          <summary className="mb-2 cursor-pointer text-sm font-medium text-foreground">目标信息</summary>
          <dl className="detail-facts">
            <div className="detail-fact">
              <dt>负责人</dt>
              <dd>{goal.ownerLabel}</dd>
            </div>
            <div className="detail-fact">
              <dt>分类</dt>
              <dd>{goal.category}</dd>
            </div>
            <div className="detail-fact">
              <dt>优先级</dt>
              <dd>{goal.priority}</dd>
            </div>
            <div className="detail-fact">
              <dt>截止日</dt>
              <dd>{goal.dueDate ? formatDateCN(goal.dueDate) : '未设置'}</dd>
            </div>
            <div className="detail-fact">
              <dt>每周可投入</dt>
              <dd>{formatMinutes(goal.weeklyAvailableMinutes)}</dd>
            </div>
            <div className="detail-fact detail-fact--criteria">
              <dt>完成标准</dt>
              <dd>{goal.completionCriteria}</dd>
            </div>
          </dl>
        </details>
      </aside>
    </div>
  );
}
