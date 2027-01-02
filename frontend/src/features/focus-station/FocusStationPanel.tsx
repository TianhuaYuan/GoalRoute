import { motion, useReducedMotion } from 'motion/react';
import { LineChart, Link2, Timer } from 'lucide-react';
import { useEffect, useState, type ComponentType } from 'react';
import { cn } from '../../lib/utils';
import { DeepFocusPod } from './DeepFocusPod';
import { EcosystemSyncPanel } from './EcosystemSyncPanel';
import { GrowthAtlasPanel } from './GrowthAtlasPanel';
import './focusStation.css';
import type {
  FocusSessionRecord,
  FocusStationPanelProps,
  FocusStationTab,
  FocusThemeMode,
} from './types';

interface TabConfig {
  id: FocusStationTab;
  label: string;
  icon: ComponentType<{ className?: string; strokeWidth?: number; 'aria-hidden'?: boolean }>;
}

const STATION_TABS: readonly TabConfig[] = [
  { id: 'pod', label: '心流专注舱', icon: Timer },
  { id: 'atlas', label: '成长年鉴与周报', icon: LineChart },
  { id: 'ecosystem', label: '现实世界连接器', icon: Link2 },
];

function readHostTheme(): FocusThemeMode {
  if (typeof document === 'undefined') return 'dark';
  const root = document.documentElement;
  if (root.dataset.theme === 'light' || root.classList.contains('light')) {
    return 'light';
  }
  return 'dark';
}

export function FocusStationPanel({
  goalId,
  goalTitle,
  taskId,
  taskTitle,
  initialSteps,
  defaultTab = 'pod',
  defaultUsername = 'TianhuaYuan',
  theme,
  className,
  onSessionLogged,
}: FocusStationPanelProps) {
  const prefersReducedMotion = useReducedMotion();
  const [activeTab, setActiveTab] = useState<FocusStationTab>(defaultTab);
  const [hostTheme, setHostTheme] = useState<FocusThemeMode>(readHostTheme);
  const [recentSessions, setRecentSessions] = useState<FocusSessionRecord[]>([]);

  useEffect(() => {
    if (theme !== undefined || typeof document === 'undefined') {
      return undefined;
    }

    const syncTheme = () => setHostTheme(readHostTheme());
    syncTheme();

    if (typeof MutationObserver === 'undefined') {
      return undefined;
    }

    const observer = new MutationObserver(syncTheme);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['class', 'data-theme'],
    });
    return () => observer.disconnect();
  }, [theme]);

  const resolvedTheme: FocusThemeMode = theme ?? hostTheme;
  const sessionAddedMinutes = recentSessions.reduce(
    (sum, item) => sum + item.actualMinutes,
    0,
  );

  function handleSessionLogged(record: FocusSessionRecord) {
    setRecentSessions((prev) => [record, ...prev]);
    onSessionLogged?.(record);
  }

  return (
    <section
      className={cn('fs-root w-full space-y-6', resolvedTheme, className)}
      data-theme={resolvedTheme}
      aria-label="心流专注站"
    >
      <header className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-[28px] leading-[1.25] font-semibold tracking-tight text-[var(--gr-ink-1)]">
              心流专注站
            </h1>
            {sessionAddedMinutes > 0 ? (
              <span className="inline-flex items-center rounded-full border border-[var(--gr-emerald-border)] bg-[var(--gr-emerald-soft)] px-3 py-0.5 text-[13px] font-medium text-[var(--gr-emerald)] tabular-nums">
                本次已入账 +{sessionAddedMinutes} 分钟
              </span>
            ) : null}
          </div>
          <p className="text-[14.5px] leading-[1.65] text-[var(--gr-ink-2)]">
            沉下心完成眼前的这一段，把每一次专注沉淀成看得见的成长脉络与战报海报。
          </p>
        </div>

        <nav
          role="tablist"
          aria-label="心流专注站视图切换"
          className="inline-flex h-11 w-fit max-w-full items-center gap-1 overflow-x-auto rounded-[10px] border border-[var(--gr-border)] bg-[var(--bg-elevated)] p-1"
        >
          {STATION_TABS.map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                id={`fs-tab-${tab.id}`}
                aria-selected={isActive}
                aria-controls={`fs-tabpanel-${tab.id}`}
                onClick={() => setActiveTab(tab.id)}
                className={cn(
                  'relative inline-flex h-9 shrink-0 cursor-pointer items-center gap-1.5 rounded-[8px] px-3.5 text-[13.5px] font-medium transition-colors',
                  isActive
                    ? 'text-[var(--gr-ink-1)]'
                    : 'text-[var(--gr-ink-2)] hover:text-[var(--gr-ink-1)]',
                )}
              >
                {isActive ? (
                  <motion.span
                    layoutId="fs-station-active-tab"
                    transition={
                      prefersReducedMotion
                        ? { duration: 0.01 }
                        : { type: 'spring', bounce: 0.16, duration: 0.34 }
                    }
                    className="absolute inset-0 rounded-[8px] border border-[var(--gr-border-strong)] bg-[var(--bg-surface)]"
                  />
                ) : null}
                <span className="relative z-10 inline-flex items-center gap-1.5">
                  <Icon className="h-4 w-4" strokeWidth={1.5} aria-hidden={true} />
                  <span>{tab.label}</span>
                  {tab.id === 'atlas' && recentSessions.length > 0 ? (
                    <span
                      className="ml-0.5 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-[var(--gr-emerald-soft)] px-1.5 text-[13px] font-medium text-[var(--gr-emerald)] tabular-nums"
                      aria-label={`新增 ${recentSessions.length} 条专注记录`}
                    >
                      {recentSessions.length}
                    </span>
                  ) : null}
                </span>
              </button>
            );
          })}
        </nav>
      </header>

      <motion.div
        key={activeTab}
        role="tabpanel"
        id={`fs-tabpanel-${activeTab}`}
        aria-labelledby={`fs-tab-${activeTab}`}
        initial={prefersReducedMotion ? false : { opacity: 0, y: 4 }}
        animate={{ opacity: 1, y: 0 }}
        transition={prefersReducedMotion ? { duration: 0.01 } : { duration: 0.18 }}
        className="min-w-0"
      >
        {activeTab === 'pod' ? (
          <DeepFocusPod
            taskId={taskId}
            taskTitle={taskTitle}
            goalTitle={goalTitle}
            initialSteps={initialSteps}
            theme={resolvedTheme}
            recentSessions={recentSessions}
            onSessionLogged={handleSessionLogged}
          />
        ) : null}

        {activeTab === 'atlas' ? (
          <GrowthAtlasPanel
            goalId={goalId}
            theme={resolvedTheme}
            recentSessions={recentSessions}
            onStartFocusRequest={() => setActiveTab('pod')}
          />
        ) : null}

        {activeTab === 'ecosystem' ? (
          <EcosystemSyncPanel
            goalId={goalId}
            defaultUsername={defaultUsername}
            theme={resolvedTheme}
          />
        ) : null}
      </motion.div>
    </section>
  );
}
