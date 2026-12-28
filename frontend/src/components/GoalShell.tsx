import { useLayoutEffect, useRef, useState } from 'react';
import { Link, Outlet, useLocation, useNavigate, useParams } from 'react-router';
import { toast } from 'sonner';
import { CalendarDays, ChartNoAxesCombined, ChevronLeft, Clock3, FileClock, Flag, ListChecks, MessagesSquare, NotebookPen, ScanText } from 'lucide-react';
import { DelayedSkeleton } from './DelayedSkeleton';
import { EmptyState } from './EmptyState';
import { Button } from './ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from './ui/dropdown-menu';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from './ui/dialog';
import { Input } from './ui/input';
import { Label } from './ui/label';
import { Select } from './ui/select';
import { Textarea } from './ui/textarea';
import { useDemoStore } from '../store';
import { TaskViewSwitch } from './TaskViewSwitch';
import type { PriorityLabel } from '../types';
import { DATE_PLACEHOLDER, parseDateInput } from '../utils/dateInput';
import { formatDateCN, formatMinutes } from '../utils/format';
import { goalChatPath } from '../goal-chat-location';

interface GoalTab {
  key: string;
  label: string;
  /** 相对目标根路径；概览为空串 */
  to: string;
}

const TAB_ICONS = { overview: Flag, tasks: ListChecks, execution: NotebookPen, planning: ScanText, proposals: FileClock, sessions: MessagesSquare };
const TABS: GoalTab[] = [
  { key: 'overview', label: '概览', to: '' },
  { key: 'tasks', label: '阶段任务', to: 'tasks' },
  { key: 'execution', label: '执行记录', to: 'execution' },
  { key: 'planning', label: '方案预览', to: 'planning' },
  { key: 'proposals', label: '方案历史', to: 'proposals' },
  { key: 'sessions', label: '智能体对话', to: 'sessions' },
];

/** 列表 / 看板 / 日历是同一份任务的三种看法，挂在「阶段任务」下面，不另开主导航。 */
const TASK_VIEWS: { leaf: string; label: string }[] = [
  { leaf: 'tasks', label: '列表' },
  { leaf: 'board', label: '看板' },
  { leaf: 'calendar', label: '日历' },
];
const TASK_VIEW_LEAVES = new Set(TASK_VIEWS.map((view) => view.leaf));

/** 当前页签贴边时留出的空隙，避免下划线被滚动容器裁掉。 */
const TAB_SCROLL_SLACK = 12;

/**
 * 只滚动页签容器，不带动页面。当前页签在容器左右两侧之外时，把它完整移进视野。
 */
function revealActiveTab(nav: HTMLElement) {
  const active = nav.querySelector<HTMLElement>('[aria-current="page"]');
  if (!active) return;
  const navBox = nav.getBoundingClientRect();
  const tabBox = active.getBoundingClientRect();
  if (tabBox.left < navBox.left) {
    nav.scrollLeft = Math.max(0, nav.scrollLeft - (navBox.left - tabBox.left) - TAB_SCROLL_SLACK);
  } else if (tabBox.right > navBox.right) {
    nav.scrollLeft += tabBox.right - navBox.right + TAB_SCROLL_SLACK;
  }
}

function GoalTabNav({
  activeKey,
  base,
  pending,
}: {
  activeKey: string;
  base: string;
  pending: boolean;
}) {
  const navRef = useRef<HTMLElement>(null);
  const navigate = useNavigate();
  const { pathname } = useLocation();

  useLayoutEffect(() => {
    const nav = navRef.current;
    if (!nav) return;
    const align = () => revealActiveTab(nav);
    align();
    const observer = new ResizeObserver(align);
    observer.observe(nav);
    return () => observer.disconnect();
  }, [activeKey, pending]);

  return (
    <>
      <div className="studio-goal-picker">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <span className="shrink-0 text-xs font-medium text-muted-foreground">当前视图</span>
          <Select
            ariaLabel="当前视图"
            size="sm"
            value={pathname.replace(/\/$/, '')}
            options={[
              { value: base, label: '概览' },
              ...TASK_VIEWS.map((view) => ({
                value: `${base}/${view.leaf}`,
                label: `任务${view.label}`,
              })),
              ...TABS.filter((tab) => tab.key !== 'overview' && tab.key !== 'tasks').map((tab) => ({
                value: tab.key === 'sessions' ? goalChatPath(base.slice('/goals/'.length)) : `${base}/${tab.to}`,
                label: `${tab.label}${tab.key === 'planning' && pending ? ' · 待确认' : ''}`,
              })),
            ]}
            onChange={(value) => navigate(value)}
          />
        </div>
        <Link to={goalChatPath(base.slice('/goals/'.length))} className="studio-backlink shrink-0">
            <MessagesSquare size={15} aria-hidden="true" />打开目标对话
        </Link>
      </div>
      <nav
        ref={navRef}
        aria-label="目标视图"
        className="studio-goal-nav"
      >
        <ul className="flex w-max min-w-full list-none">
          {TABS.map((tab) => {
            const active = tab.key === activeKey;
            const Icon = TAB_ICONS[tab.key as keyof typeof TAB_ICONS];
            return (
              <li key={tab.key} className="shrink-0">
                <Link
                  to={tab.key === 'sessions' ? goalChatPath(base.slice('/goals/'.length)) : tab.to ? `${base}/${tab.to}` : base}
                  aria-current={active ? 'page' : undefined}
                  className="studio-goal-tab"
                >
                  <Icon size={15} aria-hidden="true" />{tab.label}
                  {tab.key === 'planning' && pending ? (
                    <span className="text-2xs font-medium text-[var(--gr-warning-fg)]">待确认</span>
                  ) : null}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
    </>
  );
}

interface EditFormShape {
  title: string;
  category: string;
  priority: PriorityLabel;
  dueDate: string;
  weeklyAvailableMinutes: number;
  completionCriteria: string;
}

/**
 * 目标页外框：H1 + 操作簇 + 元信息行 + 六个链接式 tab，内容由子路由填充。
 * 标题与位置由这里统一承担，子页面只保留区块标题。
 */
export function GoalShell() {
  const { goalId = '' } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const { state, loading, error, reset, updateGoal } = useDemoStore();
  const goal = state.goals.find((item) => item.goalId === goalId);
  const [editOpen, setEditOpen] = useState(false);
  const [editSaving, setEditSaving] = useState(false);
  const [editWeeklyHours, setEditWeeklyHours] = useState('');
  const [editValues, setEditValues] = useState<EditFormShape>({
    title: '',
    category: '',
    priority: '中',
    dueDate: '',
    weeklyAvailableMinutes: 0,
    completionCriteria: '',
  });

  const base = `/goals/${goalId}`;
  const leaf = location.pathname.slice(base.length).replace(/^\//, '');
  const activeKey = leaf === '' ? 'overview' : TASK_VIEW_LEAVES.has(leaf) ? 'tasks' : leaf;

  if (loading) {
    return (
      <div className="w-full">
        <DelayedSkeleton active label="正在读取目标" rows={5} />
      </div>
    );
  }

  if (error && !(goal && activeKey === 'sessions')) {
    return (
      <div className="w-full">
        <EmptyState
          variant="error"
          title="目标读取失败"
          description="点「重试」再读一次。"
          actions={
            <Button variant="outline" onClick={() => void reset()}>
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
          title="找不到这个目标"
          actions={<Button onClick={() => navigate('/goals')}>返回目标列表</Button>}
        />
      </div>
    );
  }

  const tasks = state.tasks.filter((task) => task.goalId === goal.goalId);
  const completed = tasks.filter((task) => task.status === 'COMPLETED').length;
  const completion = tasks.length === 0 ? '—' : `${Math.round((completed / tasks.length) * 100)}%`;
  const pending = state.proposals.some(
    (proposal) => proposal.goalId === goal.goalId && proposal.status === 'PENDING_REVIEW',
  );

  const primary = pending
    ? { label: '查看方案', to: `${base}/planning` }
    : tasks.length > 0
      ? { label: '记录进展', to: `${base}/execution` }
      : { label: '查看方案', to: `${base}/planning` };

  const secondary = [
    { label: '任务', to: `${base}/tasks` },
    { label: '看板', to: `${base}/board` },
    { label: '执行记录', to: `${base}/execution` },
    { label: '方案预览', to: `${base}/planning` },
    { label: '日历', to: `${base}/calendar` },
  ].filter((item) => item.to !== primary.to);

  /** 方案预览 tab 自己就是待确认方案的落点，页头不再放一个指向当前页的主操作。 */
  const hideSelfPrimary = location.pathname === primary.to;

  const openEdit = () => {
    setEditValues({
      title: goal.title,
      category: goal.category,
      priority: goal.priority,
      dueDate: goal.dueDate ?? '',
      weeklyAvailableMinutes: goal.weeklyAvailableMinutes,
      completionCriteria: goal.completionCriteria,
    });
    setEditWeeklyHours(String(goal.weeklyAvailableMinutes / 60));
    setEditOpen(true);
  };

  const submitEdit = async () => {
    const title = editValues.title.trim();
    const category = editValues.category.trim();
    const criteria = editValues.completionCriteria.trim();
    if (!title) {
      toast.error('填写标题');
      return;
    }
    if (!category) {
      toast.error('填写分类');
      return;
    }
    const due = parseDateInput(editValues.dueDate);
    if (due === null) {
      toast.error(`截止日用 ${DATE_PLACEHOLDER}`);
      return;
    }
    if (!due) {
      toast.error('填写截止日');
      return;
    }
    if (!criteria) {
      toast.error('填写完成标准');
      return;
    }
    setEditSaving(true);
    const result = await updateGoal(goal.goalId, {
      title,
      category,
      priority: editValues.priority,
      dueDate: due,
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

  return (
    <div className="w-full min-w-0">
      {leaf === 'sessions' ? <header className="studio-chat-goal-head">
        <Link to={base} className="studio-backlink"><ChevronLeft size={14} aria-hidden="true" />目标概览</Link>
        <h1>{goal.title}</h1>
        <div className="studio-chat-goal-actions">
          {pending && <Button asChild variant="outline" size="sm"><Link to={`${base}/planning`}>方案待确认</Link></Button>}
          <DropdownMenu>
            <DropdownMenuTrigger asChild><Button variant="ghost" size="sm">目标工作区</Button></DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-40">
              <DropdownMenuItem asChild><Link to={base}>目标概览</Link></DropdownMenuItem>
              <DropdownMenuItem asChild><Link to={`${base}/tasks`}>阶段任务</Link></DropdownMenuItem>
              <DropdownMenuItem asChild><Link to={`${base}/execution`}>执行记录</Link></DropdownMenuItem>
              <DropdownMenuItem asChild><Link to={`${base}/planning`}>方案预览</Link></DropdownMenuItem>
              <DropdownMenuItem asChild><Link to={`${base}/calendar`}>日历</Link></DropdownMenuItem>
              <DropdownMenuItem asChild><Link to={`${base}/proposals`}>方案历史</Link></DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </header> : <header className="studio-goal-head">
        <p className="m-0 mb-2 text-sm text-muted-foreground">
          <Link to="/goals" className="studio-backlink">
            <ChevronLeft size={14} aria-hidden="true" />我的目标
          </Link>
        </p>
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <h1
            className="m-0 min-w-0 break-words text-2xl font-semibold tracking-[-0.02em] text-foreground max-md:text-lg"
          >
            {goal.title}
          </h1>
          <div className="flex shrink-0 items-center gap-2">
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
            {hideSelfPrimary ? null : (
              <Button size="sm" variant={pending ? 'outline' : 'default'} onClick={() => navigate(primary.to)}>
                {primary.label}
              </Button>
            )}
          </div>
        </div>
        <p className="studio-goal-facts">
          <span><CalendarDays size={14} aria-hidden="true" />{`截止日 ${goal.dueDate ? formatDateCN(goal.dueDate) : '未设置'}`}</span>
          <span><Clock3 size={14} aria-hidden="true" />{`每周 ${formatMinutes(goal.weeklyAvailableMinutes)}`}</span>
          <span><ChartNoAxesCombined size={14} aria-hidden="true" />{`完成率 ${completion}`}</span>
          <span>{`${tasks.length} 个任务`}</span>
        </p>
      </header>}

      {leaf !== 'sessions' && <GoalTabNav activeKey={activeKey} base={base} pending={pending} />}

      {TASK_VIEW_LEAVES.has(leaf) ? (
        <div className="studio-task-switch flex items-center pt-3">
          <TaskViewSwitch goalId={goalId} current={leaf === 'board' ? 'board' : leaf === 'calendar' ? 'calendar' : 'list'} />
        </div>
      ) : null}

      <div className={`studio-goal-content ${leaf === 'sessions' ? 'studio-chat-content' : 'pt-6'}`}>
        <Outlet />
      </div>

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
                type="text"
                inputMode="numeric"
                autoComplete="off"
                placeholder={DATE_PLACEHOLDER}
                aria-label="截止日"
                value={editValues.dueDate}
                onChange={(event) => setEditValues((prev) => ({ ...prev, dueDate: event.target.value }))}
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="goal-weekly">每周可投入（小时）</Label>
              <Input
                id="goal-weekly"
                type="number"
                min={0}
                step={0.5}
                aria-label="每周可投入（小时）"
                value={editWeeklyHours}
                onChange={(event) => {
                  const next = event.target.value;
                  setEditWeeklyHours(next);
                  setEditValues((prev) => ({
                    ...prev,
                    weeklyAvailableMinutes: Math.round((Number(next) || 0) * 60),
                  }));
                }}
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
    </div>
  );
}
