import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { toast } from 'sonner';
import { DataTable, type DataTableColumn } from '../components/DataTable';
import { DelayedSkeleton } from '../components/DelayedSkeleton';
import { DetailSpine } from '../components/DetailSpine';
import { GoalProgressSummary } from '../components/GoalProgressSummary';
import { PageContainer } from '../components/PageContainer';
import { Alert } from '../components/ui/alert';
import { Button } from '../components/ui/button';
import { EmptyState } from '../components/EmptyState';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../components/ui/dropdown-menu';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../components/ui/dialog';
import { Input } from '../components/ui/input';
import { Label } from '../components/ui/label';
import { Select } from '../components/ui/select';
import { Textarea } from '../components/ui/textarea';
import { stagesForGoal, tasksForGoal } from '../mock/engine';
import { useDemoStore } from '../store';
import type { GoalAuditItem, GoalAudits, GoalStats, PriorityLabel } from '../types';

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
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime())
    ? value
    : parsed.toLocaleString('zh-CN', { hour12: false });
}

interface EditFormShape {
  title: string;
  category: string;
  priority: PriorityLabel;
  dueDate: string;
  weeklyAvailableMinutes: number;
  completionCriteria: string;
}

export function GoalDetailPage() {
  const { goalId = '' } = useParams();
  const navigate = useNavigate();
  const { state, loading, getStats, getAudits, updateGoal } = useDemoStore();
  const goal = state.goals.find((item) => item.goalId === goalId);
  const goalVersion = goal?.sourceVersion;
  const [stats, setStats] = useState<GoalStats | null>(null);
  const [statsError, setStatsError] = useState<string | null>(null);
  const [statsLoading, setStatsLoading] = useState(false);
  const [statsReloadKey, setStatsReloadKey] = useState(0);
  const [audits, setAudits] = useState<GoalAudits | null>(null);
  const [auditsError, setAuditsError] = useState<string | null>(null);
  const [auditsLoading, setAuditsLoading] = useState(false);
  const [auditsReloadKey, setAuditsReloadKey] = useState(0);
  const [editOpen, setEditOpen] = useState(false);
  const [editSaving, setEditSaving] = useState(false);
  const [editValues, setEditValues] = useState<EditFormShape>({
    title: '',
    category: '',
    priority: '中',
    dueDate: '',
    weeklyAvailableMinutes: 0,
    completionCriteria: '',
  });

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

  if (loading) {
    return (
      <PageContainer title="正在读取目标" breadcrumb={[{ title: '目标列表' }]}>
        <DelayedSkeleton active label="正在读取目标详情" rows={5} />
      </PageContainer>
    );
  }

  if (!goal) {
    return (
      <PageContainer title="没有这个目标" breadcrumb={[{ title: <Link to="/goals">目标列表</Link> }]}>
        <EmptyState
          title="当前账号下没有这个目标，或目标已被移除。"
          description="返回目标列表，改选一个仍在的目标。"
          result="打开之后，可以看完成率、路线脊柱和变更历史。"
          actions={<Button onClick={() => navigate('/goals')}>返回目标列表</Button>}
        />
      </PageContainer>
    );
  }

  const stages = stagesForGoal(state.stages, goal.goalId);
  const tasks = tasksForGoal(state.tasks, state.stages, goal.goalId);
  const logs = state.logs.filter((log) => log.goalId === goal.goalId);
  const pending = state.proposals.some(
    (proposal) => proposal.goalId === goal.goalId && proposal.status === 'PENDING_REVIEW',
  );

  const primary = pending
    ? { label: '查看待审方案', to: `/goals/${goal.goalId}/planning` }
    : tasks.length > 0
      ? { label: '记录执行', to: `/goals/${goal.goalId}/execution` }
      : { label: '查看方案', to: `/goals/${goal.goalId}/planning` };

  const secondary = [
    { label: '阶段任务', to: `/goals/${goal.goalId}/tasks` },
    { label: '任务看板', to: `/goals/${goal.goalId}/board` },
    { label: '执行记录', to: `/goals/${goal.goalId}/execution` },
    { label: '方案预览', to: `/goals/${goal.goalId}/planning` },
    { label: '日历联动', to: `/goals/${goal.goalId}/calendar` },
  ].filter((item) => item.to !== primary.to);

  const openEdit = () => {
    setEditValues({
      title: goal.title,
      category: goal.category,
      priority: goal.priority,
      dueDate: goal.dueDate ?? '',
      weeklyAvailableMinutes: goal.weeklyAvailableMinutes,
      completionCriteria: goal.completionCriteria,
    });
    setEditOpen(true);
  };

  const submitEdit = async () => {
    const title = editValues.title.trim();
    const category = editValues.category.trim();
    const criteria = editValues.completionCriteria.trim();
    if (!title) {
      toast.error('请填写标题');
      return;
    }
    if (!category) {
      toast.error('请填写分类');
      return;
    }
    if (!editValues.dueDate) {
      toast.error('请选择截止日');
      return;
    }
    if (!criteria) {
      toast.error('请填写完成标准');
      return;
    }
    setEditSaving(true);
    const result = await updateGoal(goal.goalId, {
      title,
      category,
      priority: editValues.priority,
      dueDate: editValues.dueDate,
      weeklyAvailableMinutes: editValues.weeklyAvailableMinutes,
      completionCriteria: criteria,
    });
    setEditSaving(false);
    if (result.ok) {
      toast.success(result.message);
      setEditOpen(false);
    } else {
      toast.error(result.message);
    }
  };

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
    <PageContainer
      title={goal.title}
      srOnlyTitle
      summary="这页只需要看清路线脊柱：确认或调整方案在右上方，审计记录收在页面底部。"
      breadcrumb={[{ title: <Link to="/goals">目标列表</Link> }, { title: goal.title }]}
      extra={
        <div className="flex items-center gap-2">
          <Button variant="ghost" size="sm" onClick={openEdit}>
            编辑目标
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="sm">
                更多
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-36">
              {secondary.map((item) => (
                <DropdownMenuItem key={item.to} onSelect={() => navigate(item.to)}>
                  {item.label}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
          <Button size="sm" onClick={() => navigate(primary.to)}>
            {primary.label}
          </Button>
        </div>
      }
    >
      {pending ? (
        <p className="m-0 mb-4 inline-flex items-center gap-2 text-xs text-[var(--gr-amber)]">
          <span aria-hidden="true" className="size-1.5 rounded-[1px] bg-[var(--gr-amber)]" />
          方案预览里有待审建议，尚未生效
        </p>
      ) : null}
      <DetailSpine
        goalId={goal.goalId}
        stages={stages}
        tasks={tasks}
        onOpenPlanning={() => navigate(`/goals/${goal.goalId}/planning`)}
      />
      <div className="mt-12 border-t border-[var(--gr-hairline)] pt-6">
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
      <section className="detail-facts-section" aria-label="目标事实">
        <dl className="detail-facts">
          <div className="detail-fact">
            <dt>归属</dt>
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
            <dd>{goal.dueDate || '未设置'}</dd>
          </div>
          <div className="detail-fact">
            <dt>每周可投入</dt>
            <dd>{goal.weeklyAvailableMinutes} 分钟</dd>
          </div>
          <div className="detail-fact">
            <dt>完成标准</dt>
            <dd>{goal.completionCriteria}</dd>
          </div>
        </dl>
      </section>
      <details className="detail-history mt-12 border-t border-[var(--gr-hairline)] pt-4" aria-label="变更历史">
        <summary className="inline-flex cursor-pointer list-none items-center gap-1.5 text-sm text-[var(--gr-muted)] transition-colors hover:text-[var(--gr-ink)] [&::-webkit-details-marker]:hidden">
          变更历史
        </summary>
        <div className="mt-4">
        {auditsError ? (
          <Alert
            tone="error"
            title={`变更历史读取失败：${auditsError}`}
            description="点「重试」再读这一份变更历史。"
            result="读成功后，这张表会列出时间、对象和前后差异；上面的目标事实保持不动。"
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
            title="还没有确认或变更记录。"
            description="确认一版方案，或在本页编辑目标。"
            result="确认或保存之后，这张表会列出时间、对象和前后差异。"
            actions={
              <Button asChild variant="outline">
                <Link to={`/goals/${goal.goalId}/planning`}>去方案预览</Link>
              </Button>
            }
          />
        ) : null}
        </div>
      </details>
      <Dialog open={editOpen} onOpenChange={setEditOpen}>
        <DialogContent className="max-w-[520px]">
          <DialogHeader>
            <DialogTitle>编辑目标</DialogTitle>
          </DialogHeader>
          <div className="grid gap-3">
            <div className="grid gap-1.5">
              <Label htmlFor="goal-title">标题</Label>
              <Input
                id="goal-title"
                value={editValues.title}
                onChange={(event) => setEditValues((prev) => ({ ...prev, title: event.target.value }))}
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="goal-category">分类</Label>
              <Input
                id="goal-category"
                value={editValues.category}
                onChange={(event) => setEditValues((prev) => ({ ...prev, category: event.target.value }))}
              />
            </div>
            <div className="grid gap-1.5">
              <Label>优先级</Label>
              <Select
                value={editValues.priority}
                ariaLabel="优先级"
                options={[
                  { value: '高', label: '高' },
                  { value: '中', label: '中' },
                  { value: '低', label: '低' },
                ]}
                onChange={(value) => setEditValues((prev) => ({ ...prev, priority: value as PriorityLabel }))}
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="goal-due">截止日</Label>
              <Input
                id="goal-due"
                type="date"
                aria-label="截止日"
                value={editValues.dueDate}
                onChange={(event) => setEditValues((prev) => ({ ...prev, dueDate: event.target.value }))}
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="goal-weekly">每周可投入时间（分钟）</Label>
              <Input
                id="goal-weekly"
                type="number"
                min={0}
                step={30}
                aria-label="每周可投入时间（分钟）"
                value={editValues.weeklyAvailableMinutes}
                onChange={(event) =>
                  setEditValues((prev) => ({
                    ...prev,
                    weeklyAvailableMinutes: Number(event.target.value) || 0,
                  }))
                }
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="goal-criteria">完成标准</Label>
              <Textarea
                id="goal-criteria"
                rows={3}
                aria-label="完成标准"
                value={editValues.completionCriteria}
                onChange={(event) =>
                  setEditValues((prev) => ({ ...prev, completionCriteria: event.target.value }))
                }
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setEditOpen(false)} disabled={editSaving}>
              取消
            </Button>
            <Button onClick={() => void submitEdit()} disabled={editSaving}>
              {editSaving ? '保存中…' : '保存'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </PageContainer>
  );
}
