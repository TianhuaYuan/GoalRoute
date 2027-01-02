import { StrictMode, useCallback, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import {
  BrainCircuit,
  CalendarRange,
  CheckCircle2,
  Compass,
  FlaskConical,
  Keyboard,
  Moon,
  Presentation,
  Sliders,
  Sun,
  X,
} from 'lucide-react';
import '../../index.css';
import {
  DefenseStageOverlay,
  type DefenseStageTab,
  type DefenseThemeMode,
} from './index';

type PreviewStageMode = 'full' | 'dock' | 'closed';

interface WorkspaceSpaceCard {
  space: string;
  title: string;
  subtitle: string;
  metric: string;
  tabs: readonly { id: string; label: string }[];
  icon: typeof Compass;
}

const WORKSPACE_SPACES: readonly WorkspaceSpaceCard[] = [
  {
    space: 'today',
    title: '空间 1 · 今日聚焦与个人助手',
    subtitle: '跨目标逾期与今日待办汇总、一句话创建目标草稿卡与受控交接。',
    metric: '今日待办 5 项 · 逾期 1 项',
    tabs: [
      { id: 'assistant', label: '个人助手' },
      { id: 'today', label: '跨目标今天' },
    ],
    icon: Compass,
  },
  {
    space: 'route',
    title: '空间 2 · 路线与全局日历',
    subtitle: '多目标路线图、看板与月历同源投影，按时区标示逾期与每周工时负载。',
    metric: '在途目标 3 个 · 本周负载 82%',
    tabs: [
      { id: 'calendar', label: '全局日历' },
      { id: 'graph', label: '目标路线图' },
    ],
    icon: CalendarRange,
  },
  {
    space: 'studio',
    title: '空间 3 · 排期沙盘与白盒约束',
    subtitle: 'OR-Tools CP-SAT 三套帕累托试算、红线 MUS 冲突诊断与 CAS 原子确认单。',
    metric: '求解延迟 14 ms · 已完成 100% 锁定',
    tabs: [
      { id: 'sandbox', label: '时间坍缩沙盘' },
      { id: 'mus', label: 'MUS 冲突诊断' },
      { id: 'topology', label: '红蓝规划轨迹' },
      { id: 'diff', label: '原子差异确认' },
    ],
    icon: Sliders,
  },
  {
    space: 'agent-hub',
    title: '空间 4 · 个人副脑与开放生态',
    subtitle: '24 小时认知画像、SM-2 记忆复习、微信/文档接入、遥测收件箱与双向 MCP。',
    metric: 'SM-2 待复习 6 张 · MCP 就绪',
    tabs: [
      { id: 'cognitive', label: '认知画像' },
      { id: 'sm2', label: '概念图谱与 SM-2' },
      { id: 'wechat', label: '微信与文档接入' },
      { id: 'telemetry', label: '遥测收件箱' },
      { id: 'mcp', label: 'MCP / A2A 协议' },
    ],
    icon: BrainCircuit,
  },
  {
    space: 'lab',
    title: '实验区 · 论文同源 A/B 对比台',
    subtitle: '六大高压场景同屏对比纯 Prompt 与神经符号管线，一键复现实验指标。',
    metric: '约束满足 100% · 历史保全 100%',
    tabs: [{ id: 'benchmark', label: 'A/B 实测对比' }],
    icon: FlaskConical,
  },
];

const SPACE_LABEL_MAP: Record<string, string> = {
  today: '今日聚焦',
  route: '路线与全局日历',
  studio: '排期沙盘',
  'agent-hub': '个人副脑',
  lab: '论文 A/B 对比实验室',
};

const TAB_LABEL_MAP: Record<string, string> = {
  assistant: '个人助手',
  today: '跨目标今天',
  calendar: '全局日历',
  graph: '目标路线图',
  sandbox: '时间坍缩沙盘',
  mus: 'MUS 冲突诊断',
  topology: '红蓝规划轨迹',
  diff: '原子差异确认',
  cognitive: '认知画像',
  sm2: '概念图谱与 SM-2',
  wechat: '微信与文档接入',
  telemetry: '遥测收件箱',
  mcp: 'MCP / A2A 协议',
  benchmark: 'A/B 实测对比',
};

function resolveInitialTheme(): DefenseThemeMode {
  if (typeof window === 'undefined') return 'dark';
  return new URLSearchParams(window.location.search).get('theme') === 'light'
    ? 'light'
    : 'dark';
}

function resolveInitialView(): DefenseStageTab {
  if (typeof window === 'undefined') return 'teleprompter';
  const raw = new URLSearchParams(window.location.search).get('view');
  if (raw === 'architecture' || raw === 'qa' || raw === 'teleprompter') {
    return raw;
  }
  return 'teleprompter';
}

function resolveInitialMode(): PreviewStageMode {
  if (typeof window === 'undefined') return 'full';
  const raw = new URLSearchParams(window.location.search).get('mode');
  if (raw === 'dock' || raw === 'closed' || raw === 'full') {
    return raw;
  }
  return 'full';
}

function DefenseStagePreviewHost() {
  const initialMode = resolveInitialMode();
  const initialView = resolveInitialView();

  const [theme, setTheme] = useState<DefenseThemeMode>(resolveInitialTheme);
  const [overlayOpen, setOverlayOpen] = useState<boolean>(initialMode !== 'closed');
  const [activeSpace, setActiveSpace] = useState<string>('today');
  const [activeTab, setActiveTab] = useState<string>('assistant');
  const [navBanner, setNavBanner] = useState<{
    space: string;
    tab?: string;
    seq: number;
  } | null>(null);
  const [hotkeyTestValue, setHotkeyTestValue] = useState<string>('');

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = theme;
    root.classList.toggle('dark', theme === 'dark');
    root.classList.toggle('light', theme === 'light');
  }, [theme]);

  const handleNavigate = useCallback((space: string, tab?: string) => {
    setActiveSpace(space);
    if (tab) {
      setActiveTab(tab);
    } else {
      const matched = WORKSPACE_SPACES.find((item) => item.space === space);
      if (matched?.tabs[0]) {
        setActiveTab(matched.tabs[0].id);
      }
    }
    setNavBanner((prev) => ({
      space,
      tab,
      seq: (prev?.seq ?? 0) + 1,
    }));
  }, []);

  const stageStatusLabel = !overlayOpen
    ? '平时隐形态（零 DOM 痕迹）'
    : '演播台已激活（Esc / Shift+D 可关闭）';

  const activeSpaceName = SPACE_LABEL_MAP[activeSpace] ?? activeSpace;
  const activeTabName = TAB_LABEL_MAP[activeTab] ?? activeTab;

  return (
    <div
      className="min-h-screen w-full transition-colors duration-200"
      style={{
        backgroundColor: 'var(--bg-canvas)',
        color: 'var(--gr-ink-1)',
      }}
    >
      <div className="mx-auto flex w-full max-w-[1400px] flex-col gap-6 px-5 py-6 sm:px-8">
        {/* Top Workspace Preview Bar */}
        <header
          aria-label="模拟主工作台控制栏"
          className="flex flex-wrap items-center justify-between gap-4 rounded-[var(--gr-r-card)] border px-5 py-3.5"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--gr-border)',
            boxShadow: 'var(--gr-shadow-card)',
          }}
        >
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2.5">
              <span
                className="inline-flex h-8 w-8 items-center justify-center rounded-[var(--gr-r-control)] border"
                style={{
                  backgroundColor: 'var(--gr-accent-soft)',
                  borderColor: 'var(--gr-accent-border)',
                  color: 'var(--gr-accent-text)',
                }}
              >
                <Presentation className="h-4 w-4" strokeWidth={1.5} />
              </span>
              <div>
                <h1
                  className="text-[16px] font-semibold"
                  style={{ color: 'var(--gr-ink-1)' }}
                >
                  GoalRoute 4.0 工作台模拟底板
                </h1>
                <p
                  className="text-[13px]"
                  style={{ color: 'var(--gr-ink-2)' }}
                >
                  独立预览端口 :5182 · 当前所在：{activeSpaceName} / {activeTabName}
                </p>
              </div>
            </div>

            <span
              data-testid="preview-stage-status"
              className="inline-flex h-8 items-center rounded-[var(--gr-r-full)] border px-3 text-[13px] font-medium"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                borderColor: 'var(--gr-border)',
                color: 'var(--gr-ink-2)',
              }}
            >
              {stageStatusLabel}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {/* Theme Toggle */}
            <div
              role="group"
              aria-label="双主题切换"
              className="inline-flex items-center rounded-[var(--gr-r-control)] border p-1"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                borderColor: 'var(--gr-border)',
              }}
            >
              <button
                type="button"
                aria-pressed={theme === 'dark'}
                onClick={() => setTheme('dark')}
                className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-[var(--gr-r-xs)] px-3 text-[13px] font-medium transition-colors"
                style={{
                  backgroundColor: theme === 'dark' ? 'var(--bg-surface)' : 'transparent',
                  color: theme === 'dark' ? 'var(--gr-ink-1)' : 'var(--gr-ink-2)',
                }}
              >
                <Moon className="h-4 w-4" strokeWidth={1.5} />
                暗夜主题
              </button>
              <button
                type="button"
                aria-pressed={theme === 'light'}
                onClick={() => setTheme('light')}
                className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-[var(--gr-r-xs)] px-3 text-[13px] font-medium transition-colors"
                style={{
                  backgroundColor: theme === 'light' ? 'var(--bg-surface)' : 'transparent',
                  color: theme === 'light' ? 'var(--gr-ink-1)' : 'var(--gr-ink-2)',
                }}
              >
                <Sun className="h-4 w-4" strokeWidth={1.5} />
                暖瓷浅色
              </button>
            </div>

            {/* One-Click Shift+D Stage Trigger */}
            <button
              type="button"
              data-testid="preview-toggle-stage"
              onClick={() => setOverlayOpen((prev) => !prev)}
              className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-[var(--gr-r-control)] px-4 text-[13.5px] font-semibold transition-colors"
              style={{
                backgroundColor: 'var(--gr-cta-bg)',
                color: 'var(--gr-cta-fg)',
              }}
            >
              <Presentation className="h-4 w-4" strokeWidth={1.5} />
              <span>{overlayOpen ? '隐藏演播台 (Shift+D)' : '呼出答辩演播台 (Shift+D)'}</span>
            </button>
          </div>
        </header>

        {/* Live Navigation Callback Banner */}
        {navBanner && (
          <div
            role="status"
            aria-live="polite"
            data-testid="preview-nav-banner"
            className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--gr-r-card)] border px-5 py-3.5"
            style={{
              backgroundColor: 'var(--gr-accent-soft)',
              borderColor: 'var(--gr-accent-border)',
              color: 'var(--gr-ink-1)',
            }}
          >
            <div className="flex items-center gap-2.5 text-[14.5px]">
              <CheckCircle2
                className="h-4 w-4 shrink-0"
                strokeWidth={1.5}
                style={{ color: 'var(--gr-accent-text)' }}
              />
              <span>
                已接收演播台跳转联动（第{' '}
                <strong className="font-mono tabular-nums">{navBanner.seq}</strong> 次）：
                空间「<strong>{SPACE_LABEL_MAP[navBanner.space] ?? navBanner.space}</strong>」
                {navBanner.tab ? (
                  <>
                    {' '}
                    · 视图「<strong>{TAB_LABEL_MAP[navBanner.tab] ?? navBanner.tab}</strong>」
                  </>
                ) : null}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setNavBanner(null)}
              aria-label="关闭跳转横幅"
              className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-[var(--gr-r-xs)] border px-2.5 text-[13px] font-medium"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--gr-border-strong)',
                color: 'var(--gr-ink-2)',
              }}
            >
              <X className="h-3.5 w-3.5" strokeWidth={1.5} />
              收起
            </button>
          </div>
        )}

        {/* Dedicated Input Box to Verify Shift+D Suppression Inside Form Inputs */}
        <section
          aria-label="热键屏蔽实测输入区"
          className="rounded-[var(--gr-r-card)] border p-5"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--gr-border)',
            boxShadow: 'var(--gr-shadow-card)',
          }}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label
              htmlFor="defense-hotkey-guard-input"
              className="flex items-center gap-2 text-[14.5px] font-semibold"
              style={{ color: 'var(--gr-ink-1)' }}
            >
              <Keyboard
                className="h-4 w-4"
                strokeWidth={1.5}
                style={{ color: 'var(--gr-accent-text)' }}
              />
              快速记事输入框（用于实测焦点在输入框内时 Shift+D 自动屏蔽）
            </label>
            <span
              className="text-[13px]"
              style={{ color: 'var(--gr-ink-2)' }}
            >
              在此输入大写字母 D 不会误触答辩演播台
            </span>
          </div>
          <input
            id="defense-hotkey-guard-input"
            data-testid="preview-hotkey-guard-input"
            type="text"
            value={hotkeyTestValue}
            onChange={(event) => setHotkeyTestValue(event.target.value)}
            placeholder="点击此处聚焦后输入 Shift+D（大写 D），验证不会误开或误关演播台..."
            className="mt-3 h-11 w-full rounded-[var(--gr-r-control)] border px-4 text-[14.5px] outline-none placeholder:text-[var(--gr-ink-3)] focus:border-[var(--gr-accent)]"
            style={{
              backgroundColor: 'var(--bg-elevated)',
              borderColor: 'var(--gr-border-strong)',
              color: 'var(--gr-ink-1)',
            }}
          />
        </section>

        {/* Simulated 4-Space GoalRoute Workspace Grid */}
        <main
          aria-label="GoalRoute 工作空间模拟卡片"
          className="grid grid-cols-1 gap-4 pb-24 md:grid-cols-2 xl:grid-cols-3"
        >
          {WORKSPACE_SPACES.map((item) => {
            const Icon = item.icon;
            const isCurrentSpace = activeSpace === item.space;
            return (
              <section
                key={item.space}
                data-testid={`preview-space-${item.space}`}
                data-active={isCurrentSpace ? 'true' : 'false'}
                className="flex flex-col gap-3.5 rounded-[var(--gr-r-card)] border p-5 transition-colors"
                style={{
                  backgroundColor: isCurrentSpace ? 'var(--bg-elevated)' : 'var(--bg-surface)',
                  borderColor: isCurrentSpace
                    ? 'var(--gr-accent-border)'
                    : 'var(--gr-border)',
                  boxShadow: isCurrentSpace
                    ? 'inset 0 2px 0 var(--gr-accent), var(--gr-shadow-card)'
                    : 'var(--gr-shadow-card)',
                }}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <span
                      className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-[var(--gr-r-control)] border"
                      style={{
                        backgroundColor: isCurrentSpace
                          ? 'var(--gr-accent-soft)'
                          : 'var(--bg-elevated)',
                        borderColor: isCurrentSpace
                          ? 'var(--gr-accent-border)'
                          : 'var(--gr-border)',
                        color: isCurrentSpace
                          ? 'var(--gr-accent-text)'
                          : 'var(--gr-ink-2)',
                      }}
                    >
                      <Icon className="h-4 w-4" strokeWidth={1.5} />
                    </span>
                    <h2
                      className="text-[15.5px] font-semibold"
                      style={{ color: 'var(--gr-ink-1)' }}
                    >
                      {item.title}
                    </h2>
                  </div>
                  {isCurrentSpace && (
                    <span
                      className="shrink-0 rounded-[var(--gr-r-full)] border px-2.5 py-0.5 text-[13px] font-semibold"
                      style={{
                        backgroundColor: 'var(--gr-accent-soft)',
                        borderColor: 'var(--gr-accent-border)',
                        color: 'var(--gr-accent-text)',
                      }}
                    >
                      当前所在
                    </span>
                  )}
                </div>

                <p
                  className="text-[14.5px] leading-[1.65]"
                  style={{ color: 'var(--gr-ink-2)' }}
                >
                  {item.subtitle}
                </p>

                <div
                  className="rounded-[var(--gr-r-control)] border px-3.5 py-2 text-[13.5px] font-medium tabular-nums"
                  style={{
                    backgroundColor: 'var(--bg-canvas)',
                    borderColor: 'var(--gr-border)',
                    color: 'var(--gr-ink-1)',
                  }}
                >
                  {item.metric}
                </div>

                <div className="mt-auto flex flex-wrap gap-2 pt-1">
                  {item.tabs.map((tab) => {
                    const isTabActive = isCurrentSpace && activeTab === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => handleNavigate(item.space, tab.id)}
                        className="cursor-pointer rounded-[var(--gr-r-control)] border px-3 py-1.5 text-[13px] font-medium transition-colors"
                        style={{
                          backgroundColor: isTabActive
                            ? 'var(--gr-accent-soft)'
                            : 'var(--bg-elevated)',
                          borderColor: isTabActive
                            ? 'var(--gr-accent-border)'
                            : 'var(--gr-border)',
                          color: isTabActive ? 'var(--gr-ink-1)' : 'var(--gr-ink-2)',
                        }}
                      >
                        {tab.label}
                      </button>
                    );
                  })}
                </div>
              </section>
            );
          })}
        </main>
      </div>

      {/* Defense Stage Overlay Mounted Exactly as in Main WorkspaceShell */}
      <DefenseStageOverlay
        open={overlayOpen}
        onOpenChange={setOverlayOpen}
        defaultView={initialView}
        defaultDocked={initialMode === 'dock'}
        theme={theme}
        onNavigate={handleNavigate}
      />
    </div>
  );
}

const rootEl = document.getElementById('root');
if (rootEl) {
  createRoot(rootEl).render(
    <StrictMode>
      <DefenseStagePreviewHost />
    </StrictMode>,
  );
}
