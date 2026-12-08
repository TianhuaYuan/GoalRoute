
import {
  CalendarCheck,
  LayoutDashboard,
  FileText,
  Menu,
  FolderOpen,
  PanelLeft,
  ListChecks,
  MessagesSquare,
  LogOut,
  Moon,
  Plus,
  Route as RouteMark,
  Search,
  Settings2,
  Sun,
  Target,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { Link, Outlet, useLocation, useNavigate, useNavigationType, useParams } from 'react-router';
import { useDemoSession } from '@/session';
import { useDemoStore } from '@/store';
import { useThemeMode } from '@/theme';
import { useGoalAttention } from '@/hooks/useGoalAttention';
import { RecentConversations } from '@/components/RecentConversations';
import { GOAL_CHAT_LOCATION_CHANGED, goalChatPath } from '@/goal-chat-location';

import { Sheet, SheetContent, SheetDescription, SheetTitle, SheetTrigger } from '@/components/ui/sheet';
import { Button } from '@/components/ui/button';
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
  CommandShortcut,
} from '@/components/ui/command';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';


interface NavItem {
  label: string;
  to: string;
  icon: typeof Target;
}

interface NavGroup {
  label: string;
  items: NavItem[];
}



function navGroups(mode: string): NavGroup[] {
  return [
    {
      label: '工作台',
      items: [{ label: '目标助手', to: mode === 'api' ? '/assistant/chat' : '/assistant', icon: MessagesSquare }, { label: '今天', to: '/today', icon: CalendarCheck }],
    },
    {
      label: '目标',
      items: [
        { label: '目标列表', to: '/goals', icon: Target },
        { label: '新建目标', to: '/goals/new', icon: Plus },
      ],
    },
    {
      label: '视图',
      items: [{ label: '统计', to: '/dashboard', icon: LayoutDashboard }],
    },
    {
      label: '设置',
      items: [{ label: '模型配置', to: '/settings/model', icon: Settings2 }],
    },
  ];
}

const pageNames: Record<string, string> = {
  '/assistant': '目标助手',
  '/assistant/chat': '通用对话',
  '/goals/new': '新建目标',
  '/goals': '我的目标',
  '/styleguide': '界面样式',
};

const goalViewNames: Record<string, string> = {
  tasks: '阶段任务', board: '任务看板', calendar: '日历', execution: '执行记录',
  planning: '方案预览', proposals: '方案历史', sessions: '智能体对话',
};

function isNavActive(to: string, pathname: string): boolean {
  if (to === '/assistant' || to === '/assistant/chat') return pathname === '/assistant' || pathname === '/assistant/chat' || /^\/goals\/[^/]+\/sessions\/?$/.test(pathname);
  if (to === '/goals/new') return pathname === '/goals/new';
  if (to === '/goals') {
    return pathname === '/goals' || (pathname.startsWith('/goals/') && !pathname.startsWith('/goals/new') && !/^\/goals\/[^/]+\/sessions\/?$/.test(pathname));
  }
  if (to === '/settings/model') return pathname.startsWith('/settings');
  return pathname === to;
}



export function AppShell() {
  const navigate = useNavigate();
  const location = useLocation();
  const params = useParams();
  const navigationType = useNavigationType();
  const previousPath = useRef(location.pathname);
  const { leave, userLabel } = useDemoSession();
  const { loading, state, mode } = useDemoStore();
  const attentionCount = useGoalAttention(mode === 'api' && !loading, state);
  const { dark, toggle } = useThemeMode();
  const reduce = useReducedMotion();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const isNewChat = location.pathname === '/assistant/chat' && new URLSearchParams(location.search).get('new') === '1';
  const isChatRoute = location.pathname === '/assistant/chat' || /^\/goals\/[^/]+\/sessions\/?$/.test(location.pathname);

  useEffect(() => {
    setMobileMenuOpen(false);
  }, [location.pathname, location.search]);

  const [commandOpen, setCommandOpen] = useState(false);
  const [, setGoalChatRevision] = useState(0);

  useEffect(() => {
    const refresh = () => setGoalChatRevision(value => value + 1);
    window.addEventListener(GOAL_CHAT_LOCATION_CHANGED, refresh);
    return () => window.removeEventListener(GOAL_CHAT_LOCATION_CHANGED, refresh);
  }, []);


  const groups = useMemo(() => navGroups(mode), [mode]);
  const displayName = userLabel.split(' <')[0];
  const commandKey = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘ K' : 'Ctrl K';



  useEffect(() => {
    let pendingG = false;
    let gTimer = 0;
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setCommandOpen((open) => !open);
        return;
      }
      const target = event.target;
      const typing =
        target instanceof HTMLElement &&
        (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName));
      if (typing || commandOpen || event.metaKey || event.ctrlKey || event.altKey) return;
      const key = event.key.toLowerCase();
      if (key === 'g' && !event.shiftKey) {
        pendingG = true;
        window.clearTimeout(gTimer);
        gTimer = window.setTimeout(() => {
          pendingG = false;
        }, 1200);
        return;
      }
      if (!pendingG) return;
      pendingG = false;
      window.clearTimeout(gTimer);
      const goalId = params.goalId;
      const destination =
        key === 'h'
          ? '/today'
          : key === 'd'
            ? '/dashboard'
            : key === 'b'
              ? goalId
                ? `/goals/${goalId}/board`
                : '/goals'
              : key === 't'
                ? goalId
                  ? `/goals/${goalId}/tasks`
                  : '/goals'
                : key === 'p'
                  ? goalId
                    ? `/goals/${goalId}/planning`
                    : '/goals'
                  : null;
      if (destination) {
        event.preventDefault();
        navigate(destination);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.clearTimeout(gTimer);
      window.removeEventListener('keydown', onKey);
    };
  }, [commandOpen, navigate, params.goalId]);

  const go = (path: string) => {
    setCommandOpen(false);

    navigate(path);
  };

  const signOut = () => {
    void leave();
    navigate('/login', { replace: true });
  };

  const accountMenu = (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="sm"
          className="h-9 min-w-0 gap-2 px-1.5 font-normal"
          aria-label={`账户：${displayName}`}
        >
          <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-secondary text-2xs font-medium text-foreground" aria-hidden="true">
            {displayName.slice(0, 1)}
          </span>
          <span className="min-w-0 truncate text-xs text-foreground">{displayName}</span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuLabel className="truncate font-normal text-muted-foreground">{userLabel}</DropdownMenuLabel>
        <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">{mode === 'api' ? '本机工作区' : '演示工作区'}</DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => navigate('/goals/new')}>
          <Plus className="size-4" />
          新建目标
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => navigate('/settings/model')}><Settings2 className="size-4" />模型配置</DropdownMenuItem>
        <DropdownMenuItem onSelect={toggle}>
          {dark ? <Sun className="size-4" /> : <Moon className="size-4" />}
          {dark ? '浅色模式' : '深色模式'}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={signOut}>
          <LogOut className="size-4" />
          退出登录
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );

  const themeButton = (
    <Button
      variant="ghost"
      size="icon-lg"
      onClick={toggle}
      aria-label={dark ? '切换到浅色模式' : '切换到深色模式'}
      className="text-muted-foreground"
    >
      {dark ? <Sun className="size-4" /> : <Moon className="size-4" />}
    </Button>
  );

  const destinations = groups.flatMap((group) => group.items).filter((item) => item.to !== '/goals/new');
  const currentGoal = state.goals.find((goal) => goal.goalId === params.goalId);
  const workspaceLabel = mode === 'api' ? '本机工作区' : '演示工作区';
  const leaf = location.pathname.split('/').filter(Boolean).at(-1) ?? '';
  const pageName = params.goalId
    ? [goalViewNames[leaf], currentGoal?.title ?? '目标'].filter(Boolean).join(' · ')
    : pageNames[location.pathname] ?? destinations.find((item) => item.to === location.pathname)?.label ?? '界面样式';

  useEffect(() => {
    document.title = `${pageName} · GoalRoute`;
  }, [pageName]);

  useEffect(() => {
    if (previousPath.current === location.pathname) return;
    previousPath.current = location.pathname;
    if (navigationType === 'PUSH' && !location.hash) {
      window.scrollTo(0, 0);
      document.getElementById('main-content')?.focus({ preventScroll: true });
    }
  }, [location.pathname, location.hash, navigationType]);

  const brand = (
    <Link to={mode === 'api' ? '/assistant/chat' : '/assistant'} className="studio-wordmark" aria-label="GoalRoute 首页">
      <span><RouteMark size={22} aria-hidden="true" /></span>GoalRoute
    </Link>
  );
  const chatShortcuts = mode === 'api' && (
    <>
      <Link className="studio-new-chat" to="/assistant/chat?new=1" aria-current={isNewChat ? 'page' : undefined}>
        <Plus size={17} aria-hidden="true" />新对话
      </Link>
      <RecentConversations />
    </>
  );
  const goalShortcuts = (
    <div className="studio-collection">
      <div className="studio-rail-label">目标快捷入口<Link to="/goals/new" aria-label="创建新目标"><Plus size={15} /></Link></div>
      {state.goals.slice(0, 5).map((goal) => {
        const ownTasks = state.tasks.filter((task) => task.goalId === goal.goalId);
        const doneCount = ownTasks.filter((task) => task.status === 'COMPLETED').length;
        const hasPending = state.proposals.some(
          (proposal) => proposal.goalId === goal.goalId && proposal.status === 'PENDING_REVIEW',
        );
        const overviewPath = `/goals/${goal.goalId}`;
        return (
          <div className="studio-goal-shortcut" key={goal.goalId}>
            <Link
              to={mode === 'api' ? goalChatPath(goal.goalId) : overviewPath}
              title={goal.title}
              data-selected={goal.goalId === params.goalId}
            >
              <FolderOpen size={15} aria-hidden="true" />
              <span>{goal.title}</span>
              {hasPending ? (
                <span className="studio-goal-dot" title="有待确认方案" aria-hidden="true" />
              ) : ownTasks.length > 0 ? (
                <span className="studio-goal-badge" aria-hidden="true">{doneCount}/{ownTasks.length}</span>
              ) : null}
            </Link>
            {mode === 'api' && (
              <Link className="studio-goal-overview" to={overviewPath}
                aria-label={`查看目标概览：${goal.title}`} title="查看目标概览">
                <FileText size={15} aria-hidden="true" />
              </Link>
            )}
          </div>
        );
      })}
      {state.goals.length === 0 && <Link to="/goals/new"><Plus size={15} aria-hidden="true" />新建第一个目标</Link>}
    </div>
  );

  return (
    <div className="studio-app atlas-app">
      <a className="skip-link" href="#main-content">跳到主要内容</a>
      <div className="studio-rail">
        {brand}
        {chatShortcuts}
        <div className="studio-rail-label studio-tools-label">工作空间</div>
        <nav className="studio-nav" aria-label="主导航">
          {destinations.map(({ to, label, icon: Icon }) => (
            <Link key={to} to={to} className={to === '/settings/model' ? 'studio-nav-desktop-only' : undefined} aria-label={(to === '/assistant' || to === '/assistant/chat') && attentionCount ? `目标助手，${attentionCount} 个目标需要关注` : undefined}
              aria-current={isNavActive(to, location.pathname) || (to === '/goals' && location.pathname === '/goals/new') ? 'page' : undefined}>
              <span><Icon size={19} aria-hidden="true" /></span>{to === '/goals' ? '我的目标' : label}
              {(to === '/assistant' || to === '/assistant/chat') && !!attentionCount && <small className="studio-attention-count" aria-hidden="true">{attentionCount > 99 ? '99+' : attentionCount}</small>}
            </Link>
          ))}
        </nav>
        {goalShortcuts}
        <div className="studio-rail-foot"><span aria-hidden="true" />{workspaceLabel}</div>
      </div>
      <header className="studio-toolbar">
        <div className="studio-location"><PanelLeft size={16} aria-hidden="true" /><span>工作空间</span>
          <span aria-hidden="true">/</span>
          {currentGoal ? (
            <>
              <Link to="/goals">我的目标</Link>
              <span aria-hidden="true">/</span>
              <strong className="max-w-[260px]">{currentGoal.title}</strong>
            </>
          ) : (
            <strong>{pageName}</strong>
          )}
        </div>
        <div className="studio-mobile-heading">
          <Sheet open={mobileMenuOpen} onOpenChange={setMobileMenuOpen}>
            <SheetTrigger asChild>
              <button type="button" className="studio-mobile-menu" aria-label="打开导航菜单">
                <Menu size={20} aria-hidden="true" />
              </button>
            </SheetTrigger>
            <SheetContent side="left" className="studio-mobile-drawer">
              <SheetTitle className="sr-only">导航菜单</SheetTitle>
              <SheetDescription className="sr-only">访问对话、目标和模型配置</SheetDescription>
              {brand}
              {chatShortcuts}
              {goalShortcuts}
              <nav className="studio-drawer-links" aria-label="工作区快捷操作">
                <Link to="/goals/new"><Plus size={16} aria-hidden="true" />新建目标</Link>
                <Link to="/settings/model"><Settings2 size={16} aria-hidden="true" />模型配置</Link>
              </nav>
            </SheetContent>
          </Sheet>
          <Link to={mode === 'api' ? '/assistant/chat' : '/assistant'} className="studio-mobile-brand" aria-label="GoalRoute 首页"><RouteMark size={19} />GoalRoute</Link>
        </div>
        <div className="studio-tools">
          <button type="button" className="studio-search" aria-label="搜索或跳转" onClick={() => setCommandOpen(true)}><Search size={16} aria-hidden="true"/><span>搜索或跳转</span><kbd>{commandKey}</kbd></button>
          {mode === 'api' && !isNewChat && (
            <Link className="studio-mobile-new-chat" to="/assistant/chat?new=1" aria-label="新对话">
              <Plus size={19} aria-hidden="true" />
            </Link>
          )}
          {themeButton}{accountMenu}
        </div>
      </header>
      <main id="main-content" role="main" aria-busy={loading} tabIndex={-1} className="studio-main min-w-0 outline-none">
        <div className="studio-canvas" data-chat-route={isChatRoute ? 'true' : undefined}>
          <div className="mx-auto w-full max-w-[1220px]">
            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={location.pathname}
                className="min-w-0"
                initial={reduce ? false : { opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={reduce ? undefined : { opacity: 0 }}
                transition={{ duration: reduce ? 0 : 0.12, ease: [0.2, 0, 0, 1] }}
              >
                <Outlet />
              </motion.div>
            </AnimatePresence>
          </div>
        </div>
      </main>

        <CommandDialog open={commandOpen} onOpenChange={setCommandOpen} title="搜索或跳转" description="跳转到目标、任务视图，或切换主题">
          <CommandInput placeholder="搜索页面或目标…" />
          <CommandList>
            <CommandEmpty>没有匹配的页面或目标。</CommandEmpty>
            {groups.map((group) => (
              <CommandGroup key={group.label} heading={group.label}>
                {group.items.map((item) => (
                  <CommandItem key={item.to} value={`${group.label} ${item.label}`} onSelect={() => go(item.to)}>
                    <item.icon className="size-4 opacity-60" />
                    {item.label}
                  </CommandItem>
                ))}
              </CommandGroup>
            ))}
            <CommandSeparator />
            <CommandGroup heading="目标">
              {state.goals.map((goal) => (
                <CommandItem key={goal.goalId} value={`目标 ${goal.title}`} onSelect={() => go(`/goals/${goal.goalId}`)}>
                  <Target className="size-4 opacity-60" />
                  <span className="truncate">{goal.title}</span>
                </CommandItem>
              ))}
            </CommandGroup>
            <CommandSeparator />
            <CommandGroup heading="任务">
              {state.tasks.map((task) => (
                <CommandItem key={task.taskId} value={`任务 ${task.title}`} onSelect={() => go(`/goals/${task.goalId}/execution?taskId=${task.taskId}`)}>
                  <ListChecks className="size-4 opacity-60" />
                  <span className="truncate">{task.title}</span>
                </CommandItem>
              ))}
            </CommandGroup>
            <CommandSeparator />
            <CommandGroup heading="操作">
              <CommandItem value="切换深浅主题" onSelect={toggle}>
                {dark ? <Sun className="size-4 opacity-60" /> : <Moon className="size-4 opacity-60" />}
                切换深浅主题
              </CommandItem>
              <CommandItem value="退出登录" onSelect={() => { setCommandOpen(false); signOut(); }}>
                <LogOut className="size-4 opacity-60" />
                退出登录
              </CommandItem>
            </CommandGroup>
          </CommandList>
          <div className="flex items-center justify-between border-t border-[var(--gr-hairline)] px-3 py-1.5 text-2xs text-muted-foreground">
            <span>回车跳转 · G 后接 H/B/D/T/P</span>
            <CommandShortcut>{commandKey} 关闭</CommandShortcut>
          </div>
        </CommandDialog>
    </div>
  );
}
