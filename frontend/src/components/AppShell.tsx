/**
 * 应用外壳：可折叠侧栏（256/64）、顶栏面包屑、主题与账户菜单、移动端 Sheet、⌘K 命令面板。
 * 来源：satnaing/shadcn-admin（MIT，Copyright Sat Naing 2024），
 * 原路径 src/components/layout/app-sidebar.tsx / header.tsx / command-menu.tsx；
 * 改动：合并为单文件，侧栏暗色与画布同色（1px 描边分隔），路由/目标/主题项按 GoalRoute
 * 重写，新增 G→H/B/D/T/P 连按跳转；未逐行复制。
 */
import {
  ArrowUpRight,
  CalendarCheck,
  Calendar as CalendarIcon,
  ChevronsLeft,
  ChevronsRight,
  Columns3,
  FileClock,
  History,
  LayoutDashboard,
  ListChecks,
  LogOut,
  MessagesSquare,
  Moon,
  PanelLeft,
  Plus,
  Search,
  Settings2,
  Sparkles,
  Sun,
  Target,
} from 'lucide-react';
import { Fragment, useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { Link, Outlet, useLocation, useNavigate, useParams } from 'react-router';
import { useDemoSession } from '@/session';
import { useDemoStore } from '@/store';
import { useThemeMode } from '@/theme';
import { cn } from '@/lib/utils';
import { MOCK_MODE_LABEL, MOCK_MODE_SHORT } from '@/labels';
import { Button } from '@/components/ui/button';
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from '@/components/ui/breadcrumb';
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
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from '@/components/ui/sheet';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';

/**
 * 外壳结构参照 satnaing/shadcn-admin（MIT）：
 * src/components/layout/{app-sidebar,header,nav-group,nav-user,authenticated-layout}.tsx
 * 原项目是 Vite + React + Tailwind + shadcn + React Router，与本项目同栈。
 * 改动：导航数据换成 GoalRoute 的目标/视图分组；折叠态改用宽度过渡而不是第二套布局；
 * 顶栏面包屑按本项目路由生成；账户菜单与主题切换合并为一个触发器。
 */

interface NavItem {
  label: string;
  to: string;
  icon: typeof Target;
}

interface NavGroup {
  label: string;
  items: NavItem[];
}

const COLLAPSE_KEY = 'goalroute-sidebar-collapsed';

function navGroups(goalId: string | undefined): NavGroup[] {
  const groups: NavGroup[] = [
    {
      // 今天是默认落点，置顶且独立成组，不与目标列表混在一起
      label: '工作台',
      items: [{ label: '今天', to: '/today', icon: CalendarCheck }],
    },
    {
      label: '目标',
      items: [
        { label: '目标列表', to: '/goals', icon: Target },
        { label: '新建目标', to: '/goals/new', icon: Plus },
      ],
    },
  ];
  if (goalId) {
    groups.push({
      label: '当前目标',
      items: [
        { label: '概览', to: `/goals/${goalId}`, icon: ArrowUpRight },
        { label: '阶段任务', to: `/goals/${goalId}/tasks`, icon: ListChecks },
        { label: '任务看板', to: `/goals/${goalId}/board`, icon: Columns3 },
        { label: '执行记录', to: `/goals/${goalId}/execution`, icon: History },
        { label: '方案预览', to: `/goals/${goalId}/planning`, icon: Sparkles },
        { label: '方案历史', to: `/goals/${goalId}/proposals`, icon: FileClock },
        { label: '会话记录', to: `/goals/${goalId}/sessions`, icon: MessagesSquare },
        { label: '日历', to: `/goals/${goalId}/calendar`, icon: CalendarIcon },
      ],
    });
  }
  groups.push({
    label: '视图',
    items: [{ label: '统计', to: '/dashboard', icon: LayoutDashboard }],
  });
  groups.push({
    label: '设置',
    items: [{ label: '模型配置', to: '/settings/model', icon: Settings2 }],
  });
  return groups;
}

function Brand({ collapsed }: { collapsed: boolean }) {
  return (
    <Link
      to="/today"
      aria-label="GoalRoute 首页"
      className={cn(
        'flex h-11 shrink-0 items-center gap-2.5 px-2.5 text-foreground',
        collapsed && 'justify-center px-0',
      )}
    >
      <span aria-hidden className="size-2.5 rotate-45 rounded-sm bg-primary" />
      {collapsed ? null : <span className="text-lg leading-6 font-semibold tracking-tight">GoalRoute</span>}
    </Link>
  );
}

function NavLink({
  item,
  active,
  collapsed,
  onNavigate,
}: {
  item: NavItem;
  active: boolean;
  collapsed: boolean;
  onNavigate: () => void;
}) {
  const link = (
    <Link
      to={item.to}
      onClick={onNavigate}
      aria-current={active ? 'page' : undefined}
      aria-label={collapsed ? item.label : undefined}
      className={cn(
        'group relative flex h-8 items-center gap-2 rounded-sm text-sm transition-colors duration-100',
        collapsed ? 'justify-center px-0' : 'px-2',
        'hover:bg-hover hover:text-foreground',
        active ? 'bg-secondary font-medium text-foreground' : 'text-[var(--gr-slate)]',
      )}
    >
      <item.icon
        className={cn(
          'size-4 shrink-0 transition-colors',
          active ? 'text-[var(--gr-accent)]' : 'opacity-65',
        )}
      />
      {collapsed ? null : <span className="truncate">{item.label}</span>}
    </Link>
  );

  if (!collapsed) return link;
  return (
    <Tooltip>
      <TooltipTrigger asChild>{link}</TooltipTrigger>
      <TooltipContent side="right" sideOffset={8}>
        {item.label}
      </TooltipContent>
    </Tooltip>
  );
}

function SideNav({
  groups,
  pathname,
  collapsed,
  onNavigate,
  goalTitle,
  goalPercent,
}: {
  groups: NavGroup[];
  pathname: string;
  collapsed: boolean;
  onNavigate: () => void;
  goalTitle?: string;
  goalPercent?: number | null;
}) {
  return (
    <nav
      aria-label="主导航"
      className={cn('flex flex-1 flex-col gap-5 overflow-y-auto py-2', collapsed ? 'px-1.5' : 'px-2')}
    >
      {groups.map((group) => (
        <div key={group.label} className="flex flex-col gap-0.5">
          {collapsed ? (
            <span aria-hidden className="mx-2 mb-1 h-px bg-[var(--gr-hairline)]" />
          ) : (
            <div className="px-2 pb-1 text-2xs font-medium tracking-[0.08em] text-muted-foreground">
              {group.label}
            </div>
          )}
          {group.label === '当前目标' && goalTitle && !collapsed ? (
            <div className="mb-1.5 flex items-center gap-2 rounded-lg bg-[var(--gr-board-col)] px-2 py-1.5">
              <Target className="size-3.5 shrink-0 text-[var(--gr-accent)]" aria-hidden="true" />
              <span className="truncate text-xs font-medium text-[var(--gr-ink)]">{goalTitle}</span>
              {goalPercent != null ? (
                <span className="ml-auto shrink-0 font-mono text-2xs text-[var(--gr-muted)] tabular-nums">
                  {goalPercent}%
                </span>
              ) : null}
            </div>
          ) : null}
          {group.items.map((item) => (
            <NavLink
              key={item.to}
              item={item}
              active={pathname === item.to}
              collapsed={collapsed}
              onNavigate={onNavigate}
            />
          ))}
        </div>
      ))}
    </nav>
  );
}

function SidebarFooter({ collapsed, api }: { collapsed: boolean; api: boolean }) {
  // 数据源口径统一走 labels：徽标用短句，悬停说明用完整说法，不再各叫一套
  const environment = api ? '本地 API' : MOCK_MODE_SHORT;
  const environmentTitle = api ? '本地 API（写本机开发数据库）' : MOCK_MODE_LABEL;
  const version = 'v0.1.0';
  if (collapsed) {
    return (
      <div className="mt-auto border-t border-[var(--gr-hairline)] px-1.5 py-2">
        <Tooltip>
          <TooltipTrigger asChild>
            <div
              role="status"
              tabIndex={0}
              aria-label={`${environmentTitle} · ${version}`}
              title={environmentTitle}
              className="flex h-8 items-center justify-center rounded-sm"
            >
              <span className="size-1.5 rounded-full bg-[var(--gr-success-fg)]" />
            </div>
          </TooltipTrigger>
          <TooltipContent side="right" sideOffset={8}>
            {environmentTitle} · {version}
          </TooltipContent>
        </Tooltip>
      </div>
    );
  }
  return (
    <div className="mt-auto border-t border-[var(--gr-hairline)] px-2 py-2.5">
      <div
        className="flex items-center gap-2 rounded-sm px-2 py-1 text-2xs text-muted-foreground"
        title={environmentTitle}
      >
        <span className="size-1.5 rounded-full bg-[var(--gr-success-fg)]" aria-hidden="true" />
        <span>{environment}</span>
        <span className="ml-auto font-mono tabular-nums">{version}</span>
      </div>
    </div>
  );
}

function RouteBreadcrumb({ pathname, goalTitle }: { pathname: string; goalTitle: string | undefined }) {
  const parts: { label: string; to?: string }[] = [{ label: '工作台', to: '/today' }];
  if (pathname === '/today') parts.push({ label: '今天' });
  else if (pathname === '/goals') parts.push({ label: '目标列表' });
  else if (pathname === '/goals/new') parts.push({ label: '新建目标' });
  else if (pathname === '/dashboard') parts.push({ label: '统计' });
  else if (pathname === '/settings/model') {
    parts.push({ label: '设置' });
    parts.push({ label: '模型配置' });
  } else if (pathname.startsWith('/goals/')) {
    parts.push({ label: '目标列表', to: '/goals' });
    parts.push({ label: goalTitle ?? '目标', to: pathname.split('/').slice(0, 3).join('/') });
    const leaf = pathname.split('/')[3];
    const LEAF: Record<string, string> = {
      tasks: '阶段任务',
      board: '任务看板',
      execution: '执行记录',
      planning: '方案预览',
      proposals: '方案历史',
      sessions: '会话记录',
      calendar: '日历',
    };
    if (leaf && LEAF[leaf]) parts.push({ label: LEAF[leaf] });
  }

  return (
    <Breadcrumb className="hidden min-w-0 md:block">
      <BreadcrumbList className="flex-nowrap gap-1.5 text-xs">
        {parts.map((part, index) => (
          <Fragment key={`${part.label}-${index}`}>
            {index > 0 ? <BreadcrumbSeparator /> : null}
            <BreadcrumbItem>
              {part.to && index < parts.length - 1 ? (
                <BreadcrumbLink asChild>
                  <Link to={part.to} className="truncate">
                    {part.label}
                  </Link>
                </BreadcrumbLink>
              ) : (
                <BreadcrumbPage className="max-w-[280px] truncate">{part.label}</BreadcrumbPage>
              )}
            </BreadcrumbItem>
          </Fragment>
        ))}
      </BreadcrumbList>
    </Breadcrumb>
  );
}

export function AppShell() {
  const navigate = useNavigate();
  const location = useLocation();
  const params = useParams();
  const { leave, userLabel } = useDemoSession();
  const { loading, state, mode } = useDemoStore();
  const { dark, toggle } = useThemeMode();
  const reduce = useReducedMotion();
  const [commandOpen, setCommandOpen] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(() => {
    try {
      return window.localStorage.getItem(COLLAPSE_KEY) === '1';
    } catch {
      return false;
    }
  });

  const goalId = params.goalId;
  const groups = useMemo(() => navGroups(goalId), [goalId]);
  const displayName = userLabel.split(' <')[0];
  const goalTitle = goalId ? state.goals.find((goal) => goal.goalId === goalId)?.title : undefined;
  const goalPercent = useMemo(() => {
    if (!goalId) return null;
    const tasks = state.tasks.filter((task) => task.goalId === goalId);
    if (tasks.length === 0) return null;
    return Math.round((tasks.filter((task) => task.status === 'COMPLETED').length / tasks.length) * 100);
  }, [goalId, state.tasks]);

  useEffect(() => {
    try {
      window.localStorage.setItem(COLLAPSE_KEY, collapsed ? '1' : '0');
    } catch {
      // 隐私模式下不可写时，折叠态只在本次会话内生效。
    }
  }, [collapsed]);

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
    setMobileOpen(false);
    navigate(path);
  };

  return (
    <TooltipProvider>
      <div className="flex min-h-full flex-col bg-background text-foreground">
        <a className="skip-link" href="#main-content">
          跳到主要内容
        </a>

        <div className="flex min-h-0 flex-1">
          {/* 侧栏：与画布同色，仅靠 1px 描边 + 内容区留白分隔（Linear 做法）。 */}
          <aside
            aria-label="主导航"
            className={cn(
              'hidden shrink-0 flex-col border-r border-[var(--gr-sidebar-border)] bg-[var(--gr-sidebar)] transition-[width] duration-200 md:flex',
              collapsed ? 'w-[64px]' : 'w-[256px]',
            )}
            data-collapsed={collapsed ? 'true' : 'false'}
          >
            <div className={cn('flex items-center', collapsed ? 'justify-center' : 'justify-between pr-2')}>
              <Brand collapsed={collapsed} />
              <Button
                variant="ghost"
                size="icon-lg"
                onClick={() => setCollapsed((value) => !value)}
                aria-label={collapsed ? '展开侧栏' : '折叠侧栏'}
                aria-expanded={!collapsed}
                className="text-muted-foreground"
              >
                {collapsed ? <ChevronsRight className="size-4" /> : <ChevronsLeft className="size-4" />}
              </Button>
            </div>

            <div className={cn('pb-2', collapsed ? 'px-1.5' : 'px-2')}>
              {collapsed ? (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <button
                      type="button"
                      onClick={() => setCommandOpen(true)}
                      aria-label="搜索或跳转"
                      className="flex h-8 w-full items-center justify-center rounded-control border border-border bg-background text-muted-foreground transition-colors hover:text-foreground"
                    >
                      <Search className="size-3.5" />
                    </button>
                  </TooltipTrigger>
                  <TooltipContent side="right" sideOffset={8}>
                    搜索或跳转 ⌘K
                  </TooltipContent>
                </Tooltip>
              ) : (
                <button
                  type="button"
                  onClick={() => setCommandOpen(true)}
                  className="flex h-8 w-full items-center gap-2 rounded-control border border-border bg-background px-2.5 text-[14px] leading-5 text-muted-foreground transition-colors hover:border-input hover:text-foreground"
                >
                  <Search className="size-3.5 shrink-0 opacity-70" />
                  <span className="flex-1 text-left">搜索或跳转</span>
                  <kbd className="rounded border border-border bg-secondary px-1 font-sans text-2xs leading-4 text-muted-foreground">
                    ⌘K
                  </kbd>
                </button>
              )}
            </div>

            <SideNav
              groups={groups}
              pathname={location.pathname}
              collapsed={collapsed}
              onNavigate={() => setMobileOpen(false)}
              goalTitle={goalTitle}
              goalPercent={goalPercent}
            />
            <SidebarFooter collapsed={collapsed} api={mode === 'api'} />
          </aside>

          <div className="flex min-w-0 flex-1 flex-col">
            <header className="sticky top-0 z-30 flex h-12 items-center gap-2 border-b border-[var(--gr-hairline)] bg-[var(--gr-canvas)]/92 px-3 backdrop-blur supports-[backdrop-filter]:bg-[var(--gr-canvas)]/75 md:px-5">
              <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
                <SheetTrigger asChild>
                  <Button variant="ghost" size="icon-lg" className="md:hidden" aria-label="打开导航">
                    <PanelLeft className="size-4" />
                  </Button>
                </SheetTrigger>
                <SheetContent side="left" className="w-[280px] gap-0 bg-[var(--gr-sidebar)] p-0">
                  <SheetTitle className="sr-only">主导航</SheetTitle>
                  <Brand collapsed={false} />
                  <SideNav
                    groups={groups}
                    pathname={location.pathname}
                    collapsed={false}
                    onNavigate={() => setMobileOpen(false)}
                    goalTitle={goalTitle}
                    goalPercent={goalPercent}
                  />
                  <SidebarFooter collapsed={false} api={mode === 'api'} />
                </SheetContent>
              </Sheet>

              <RouteBreadcrumb pathname={location.pathname} goalTitle={goalTitle} />

              <div className="ml-auto flex items-center gap-1">
                <Button
                  variant="ghost"
                  size="icon-lg"
                  onClick={toggle}
                  aria-label={dark ? '切换到浅色模式' : '切换到深色模式'}
                >
                  {dark ? <Sun className="size-4" /> : <Moon className="size-4" />}
                </Button>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="ghost" size="sm" className="h-10 gap-2 px-2 font-normal">
                      <span className="flex size-6 items-center justify-center rounded-full bg-secondary text-2xs font-medium text-foreground">
                        {displayName.slice(0, 1)}
                      </span>
                      <span className="hidden max-w-[160px] truncate text-sm text-muted-foreground min-[1400px]:block">
                        {displayName}
                      </span>
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-56">
                    <DropdownMenuLabel className="truncate font-normal text-muted-foreground">
                      {userLabel}
                    </DropdownMenuLabel>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem onSelect={() => navigate('/goals/new')}>
                      <Plus className="size-4" />
                      新建目标
                    </DropdownMenuItem>
                    <DropdownMenuItem onSelect={toggle}>
                      {dark ? <Sun className="size-4" /> : <Moon className="size-4" />}
                      {dark ? '浅色模式' : '深色模式'}
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                      onSelect={() => {
                        void leave();
                        navigate('/login', { replace: true });
                      }}
                    >
                      <LogOut className="size-4" />
                      退出登录
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            </header>

            <main
              id="main-content"
              role="main"
              aria-busy={loading}
              tabIndex={-1}
              className="min-w-0 flex-1 outline-none"
            >
              {/* 外层负责 24/32 留白并贴住侧栏右缘；内层负责 1120 最大宽并居中 */}
              <div className="w-full px-6 py-6 min-[1440px]:px-8">
                <div className="mx-auto w-full max-w-[1120px]">
                  {/* 路由转场交给 motion：只动内容区，侧栏与顶栏保持不动 */}
                  <AnimatePresence mode="wait" initial={false}>
                    <motion.div
                      key={location.pathname}
                      initial={reduce ? false : { opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={reduce ? undefined : { opacity: 0, y: -4 }}
                      transition={{ duration: reduce ? 0 : 0.18, ease: [0.2, 0, 0, 1] }}
                    >
                      <Outlet />
                    </motion.div>
                  </AnimatePresence>
                </div>
              </div>
            </main>
          </div>
        </div>

        <CommandDialog
          open={commandOpen}
          onOpenChange={setCommandOpen}
          title="搜索或跳转"
          description="跳转到目标、任务视图，或切换主题"
        >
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
              {state.tasks.slice(0, 12).map((task) => (
                <CommandItem
                  key={task.taskId}
                  value={`任务 ${task.title}`}
                  onSelect={() => go(`/goals/${task.goalId}/tasks`)}
                >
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
              <CommandItem value="退出登录" onSelect={() => go('/login')}>
                <LogOut className="size-4 opacity-60" />
                退出登录
              </CommandItem>
            </CommandGroup>
          </CommandList>
          <div className="flex items-center justify-between border-t border-[var(--gr-hairline)] px-3 py-1.5 text-2xs text-muted-foreground">
            <span>回车跳转 · G 后接 H/B/D/T/P</span>
            <CommandShortcut>⌘K 关闭</CommandShortcut>
          </div>
        </CommandDialog>
      </div>
    </TooltipProvider>
  );
}
