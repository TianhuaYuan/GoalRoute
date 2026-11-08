import {
  ArrowUpRight,
  Calendar as CalendarIcon,
  Columns3,
  Command as CommandIcon,
  History,
  LayoutDashboard,
  ListChecks,
  LogOut,
  Moon,
  Plus,
  Search,
  Sparkles,
  Sun,
  Target,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Link, Outlet, useLocation, useNavigate, useParams } from 'react-router';
import { API_TAG_TEXT, MOCK_TAG_TEXT } from '@/labels';
import { useDemoSession } from '@/session';
import { useDemoStore } from '@/store';
import { useThemeMode } from '@/theme';
import { cn } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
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
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from '@/components/ui/sheet';

interface NavItem {
  label: string;
  to: string;
  icon: typeof Target;
}

interface NavGroup {
  label: string;
  items: NavItem[];
}

function navGroups(goalId: string | undefined): NavGroup[] {
  const groups: NavGroup[] = [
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
        { label: '日历', to: `/goals/${goalId}/calendar`, icon: CalendarIcon },
      ],
    });
  }
  groups.push({
    label: '视图',
    items: [{ label: '统计', to: '/dashboard', icon: LayoutDashboard }],
  });
  return groups;
}

function Brand() {
  return (
    <Link to="/goals" className="flex h-14 shrink-0 items-center gap-2.5 px-3">
      <span
        aria-hidden
        className="size-2.5 rotate-45 rounded-[3px] bg-primary"
      />
      <span className="text-[15px] font-semibold tracking-tight text-foreground">GoalRoute</span>
    </Link>
  );
}

function NavLink({ item, active, onNavigate }: { item: NavItem; active: boolean; onNavigate: () => void }) {
  return (
    <Link
      to={item.to}
      onClick={onNavigate}
      aria-current={active ? 'page' : undefined}
      className={cn(
        'group relative flex h-8 items-center gap-2 rounded-md px-2 text-sm text-muted-foreground transition-colors',
        'hover:bg-hover hover:text-foreground',
        active && 'bg-secondary font-medium text-foreground'
      )}
    >
      <item.icon className={cn('size-4 shrink-0', active ? 'opacity-90' : 'opacity-60')} />
      <span className="truncate">{item.label}</span>
    </Link>
  );
}

function SideNav({
  groups,
  pathname,
  onNavigate,
}: {
  groups: NavGroup[];
  pathname: string;
  onNavigate: () => void;
}) {
  return (
    <nav aria-label="主导航" className="flex flex-1 flex-col gap-5 overflow-y-auto px-2 py-3">
      {groups.map((group) => (
        <div key={group.label} className="flex flex-col gap-0.5">
          <div className="px-2 pb-1 text-[11px] font-medium uppercase tracking-[0.08em] text-muted-foreground/80">
            {group.label}
          </div>
          {group.items.map((item) => (
            <NavLink
              key={item.to}
              item={item}
              active={pathname === item.to}
              onNavigate={onNavigate}
            />
          ))}
        </div>
      ))}
    </nav>
  );
}

export function AppShell() {
  const navigate = useNavigate();
  const location = useLocation();
  const params = useParams();
  const { leave, userLabel, mode } = useDemoSession();
  const { loading, error, refresh, state } = useDemoStore();
  const { dark, toggle } = useThemeMode();
  const [commandOpen, setCommandOpen] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);

  const goalId = params.goalId;
  const groups = useMemo(() => navGroups(goalId), [goalId]);
  const displayName = userLabel.split(' <')[0];

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setCommandOpen((open) => !open);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const go = (path: string) => {
    setCommandOpen(false);
    setMobileOpen(false);
    navigate(path);
  };

  const activeGoal = goalId ? state.goals.find((goal) => goal.goalId === goalId) : undefined;

  return (
    <div className="flex min-h-full flex-col bg-background text-foreground">
      <a className="skip-link" href="#main-content">
        跳到主要内容
      </a>

      <div className="flex min-h-0 flex-1">
        {/* 侧栏：大屏常驻 */}
        <aside className="hidden w-[236px] shrink-0 flex-col border-r border-border bg-sidebar md:flex">
          <Brand />
          <div className="px-2 pb-3">
            <button
              type="button"
              onClick={() => setCommandOpen(true)}
              className={cn(
                'flex h-8 w-full items-center gap-2 rounded-md border border-border bg-background px-2.5 text-sm text-muted-foreground',
                'transition-colors hover:border-input hover:text-foreground'
              )}
            >
              <Search className="size-3.5 shrink-0 opacity-70" />
              <span className="flex-1 text-left">搜索或跳转</span>
              <kbd className="rounded border border-border bg-secondary px-1 font-sans text-[11px] leading-4 text-muted-foreground">
                ⌘K
              </kbd>
            </button>
          </div>
          <SideNav groups={groups} pathname={location.pathname} onNavigate={() => setMobileOpen(false)} />
        </aside>

        <div className="flex min-w-0 flex-1 flex-col">
          <header className="sticky top-0 z-30 flex h-14 items-center gap-2 border-b border-border bg-card/90 px-4 backdrop-blur supports-[backdrop-filter]:bg-card/75">
            {
              <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
                <SheetTrigger asChild>
                  <Button variant="ghost" size="icon-sm" className="md:hidden" aria-label="打开导航">
                    <Columns3 className="size-4" />
                  </Button>
                </SheetTrigger>
                <SheetContent side="left" className="w-[280px] gap-0 bg-sidebar p-0">
                  <SheetTitle className="sr-only">主导航</SheetTitle>
                  <Brand />
                  <SideNav
                    groups={groups}
                    pathname={location.pathname}
                    onNavigate={() => setMobileOpen(false)}
                  />
                </SheetContent>
              </Sheet>
            }
            <div className="flex min-w-0 items-center gap-2">
              <Link to="/goals" className="flex items-center gap-1.5 text-sm font-medium text-foreground/90 transition-colors hover:text-foreground">
                工作台
              </Link>
            </div>

            <div className="ml-auto flex items-center gap-1.5">
              <Badge variant="outline" className="hidden text-[11px] font-normal text-muted-foreground sm:inline-flex">
                {mode === 'api' ? API_TAG_TEXT : MOCK_TAG_TEXT}
              </Badge>
              <Button
                variant="ghost"
                size="icon-sm"
                onClick={toggle}
                aria-label={dark ? '切换到浅色模式' : '切换到深色模式'}
              >
                {dark ? <Sun className="size-4" /> : <Moon className="size-4" />}
              </Button>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="ghost" size="sm" className="gap-2 px-2 font-normal">
                    <span className="flex size-6 items-center justify-center rounded-full bg-secondary text-[11px] font-medium text-foreground">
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
            className="flex-1 px-4 py-6 md:px-8 md:py-8"
          >
            {error && location.pathname !== '/goals' ? (
              <div
                role="alert"
                className="mx-auto mb-6 flex w-full max-w-[1120px] items-start justify-between gap-4 rounded-lg border border-destructive/40 bg-destructive/5 px-4 py-3 text-sm"
              >
                <div>
                  <p className="font-medium text-foreground">加载失败</p>
                  <p className="mt-0.5 text-muted-foreground">{error}</p>
                </div>
                <Button variant="outline" size="sm" onClick={() => void refresh()}>
                  重试
                </Button>
              </div>
            ) : null}
            <div key={location.pathname} className="gr-route-in mx-auto w-full max-w-[1120px]">
              <Outlet />
            </div>
          </main>
        </div>
      </div>

      <CommandDialog
        open={commandOpen}
        onOpenChange={setCommandOpen}
        title="命令面板"
        description="搜索页面、目标与操作"
        className="top-[18%] translate-y-0"
        showCloseButton={false}
      >
        <CommandInput placeholder="搜索页面、目标或操作…" />
        <CommandList>
          <CommandEmpty>没有找到匹配项</CommandEmpty>
          <CommandGroup heading="操作">
            <CommandItem value="新建目标" onSelect={() => go('/goals/new')}>
              <Plus className="size-4" />
              新建目标
            </CommandItem>
            {activeGoal ? (
              <CommandItem value="记一笔执行记录" onSelect={() => go(`/goals/${activeGoal.goalId}/execution`)}>
                <History className="size-4" />
                记一笔执行记录
              </CommandItem>
            ) : null}
          </CommandGroup>
          <CommandSeparator />
          <CommandGroup heading="页面">
            {groups.flatMap((group) =>
              group.items.map((item) => (
                <CommandItem
                  key={item.to}
                  value={`${group.label} ${item.label}`}
                  onSelect={() => go(item.to)}
                >
                  <item.icon className="size-4" />
                  {item.label}
                </CommandItem>
              ))
            )}
          </CommandGroup>
          {state.goals.length > 0 ? (
            <>
              <CommandSeparator />
              <CommandGroup heading="目标">
                {state.goals.map((goal) => (
                  <CommandItem
                    key={goal.goalId}
                    value={`${goal.title} ${goal.category}`}
                    onSelect={() => go(`/goals/${goal.goalId}`)}
                  >
                    <Target className="size-4" />
                    <span className="truncate">{goal.title}</span>
                    <CommandShortcut>{goal.dueDate}</CommandShortcut>
                  </CommandItem>
                ))}
              </CommandGroup>
            </>
          ) : null}
        </CommandList>
        <div className="flex items-center justify-between border-t border-border px-3 py-2 text-[11px] text-muted-foreground">
          <span className="flex items-center gap-1">
            <CommandIcon className="size-3" />K 打开 · Esc 关闭
          </span>
          <span>回车执行</span>
        </div>
      </CommandDialog>
    </div>
  );
}
