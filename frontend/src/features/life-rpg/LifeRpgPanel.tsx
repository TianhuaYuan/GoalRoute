import { RefreshCw } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { cn } from '../../lib/utils';
import {
  buildFallbackRpgProfile,
  buildFallbackWeeklyChronicle,
  fetchRpgProfile,
  fetchWeeklyChronicle,
  toggleDailyMicroQuest,
} from './api';
import { BadgeCabinet } from './BadgeCabinet';
import { LifeProgressGrid } from './LifeProgressGrid';
import { WeeklyChronicleReader } from './WeeklyChronicleReader';
import './lifeRpg.css';
import type {
  LifeRpgPanelProps,
  LifeRpgThemeMode,
  RpgProfileData,
  WeeklyChronicleData,
} from './types';

type ActiveSection = 'all' | 'progress' | 'badges' | 'chronicle';

function detectDocumentTheme(): LifeRpgThemeMode {
  if (typeof document === 'undefined') return 'dark';
  const root = document.documentElement;
  const attr = root.getAttribute('data-theme');
  if (attr === 'light' || root.classList.contains('light')) return 'light';
  return 'dark';
}

const SECTION_TABS: readonly { id: ActiveSection; label: string }[] = [
  { id: 'all', label: '完整殿堂' },
  { id: 'progress', label: '时间刻度' },
  { id: 'badges', label: '徽章与星图' },
  { id: 'chronicle', label: '个人成长周刊' },
] as const;

export function LifeRpgPanel({ theme, className }: LifeRpgPanelProps) {
  const [detectedTheme, setDetectedTheme] = useState<LifeRpgThemeMode>(detectDocumentTheme);
  const resolvedTheme: LifeRpgThemeMode = theme ?? detectedTheme;

  const [profile, setProfile] = useState<RpgProfileData>(() => buildFallbackRpgProfile());
  const [chronicle, setChronicle] = useState<WeeklyChronicleData>(() =>
    buildFallbackWeeklyChronicle(),
  );
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [activeSection, setActiveSection] = useState<ActiveSection>('all');
  const [togglingQuestId, setTogglingQuestId] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const ignoreNextMutationRef = useRef(false);
  const statusTimerRef = useRef<number | null>(null);

  const showTransientStatus = useCallback((message: string) => {
    setStatusMessage(message);
    if (statusTimerRef.current !== null && typeof window !== 'undefined') {
      window.clearTimeout(statusTimerRef.current);
    }
    if (typeof window !== 'undefined') {
      statusTimerRef.current = window.setTimeout(() => {
        setStatusMessage(null);
      }, 3200);
    }
  }, []);

  useEffect(() => {
    return () => {
      if (statusTimerRef.current !== null && typeof window !== 'undefined') {
        window.clearTimeout(statusTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (theme || typeof document === 'undefined' || typeof MutationObserver === 'undefined') {
      return;
    }
    const sync = () => setDetectedTheme(detectDocumentTheme());
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme', 'class'],
    });
    return () => observer.disconnect();
  }, [theme]);

  const loadAll = useCallback(async (isManualRefresh = false) => {
    if (isManualRefresh) {
      setRefreshing(true);
    } else {
      setLoading(true);
    }
    try {
      const [profileRes, chronicleRes] = await Promise.all([
        fetchRpgProfile(),
        fetchWeeklyChronicle(),
      ]);
      setProfile(profileRes.data);
      setChronicle(chronicleRes.data);
      if (isManualRefresh) {
        showTransientStatus('成长档案与本期周刊已同步更新');
      }
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [showTransientStatus]);

  useEffect(() => {
    void loadAll(false);
  }, [loadAll]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleExternalMutation = () => {
      if (ignoreNextMutationRef.current) {
        ignoreNextMutationRef.current = false;
        return;
      }
      void loadAll(false);
    };
    window.addEventListener('goalroute:data-mutated', handleExternalMutation);
    return () => window.removeEventListener('goalroute:data-mutated', handleExternalMutation);
  }, [loadAll]);

  const handleToggleQuest = useCallback(
    async (questId: string) => {
      const target = profile.dailyQuests.find((q) => q.id === questId);
      if (!target || togglingQuestId) return;
      const nextCompleted = !target.completed;
      const xpDelta = nextCompleted ? target.xpReward : -target.xpReward;

      setTogglingQuestId(questId);
      setProfile((prev) => ({
        ...prev,
        currentXp: Math.max(0, prev.currentXp + xpDelta),
        totalXp: Math.max(0, prev.totalXp + xpDelta),
        dailyQuests: prev.dailyQuests.map((q) =>
          q.id === questId
            ? {
                ...q,
                completed: nextCompleted,
                completedAt: nextCompleted ? new Date().toISOString() : null,
              }
            : q,
        ),
      }));

      try {
        ignoreNextMutationRef.current = true;
        await toggleDailyMicroQuest(questId, nextCompleted);
        showTransientStatus(
          nextCompleted
            ? `已完成「${target.title}」，获得 +${target.xpReward} 经验`
            : `已取消「${target.title}」的完成状态`,
        );
      } finally {
        setTogglingQuestId(null);
      }
    },
    [profile.dailyQuests, showTransientStatus, togglingQuestId],
  );

  const showProgress = activeSection === 'all' || activeSection === 'progress';
  const showBadges = activeSection === 'all' || activeSection === 'badges';
  const showChronicle = activeSection === 'all' || activeSection === 'chronicle';

  return (
    <section
      className={cn('lrpg-root w-full space-y-5', className)}
      data-lrpg-theme={resolvedTheme}
      aria-label="个人成长殿堂与周刊阅读器"
    >
      <header className="lrpg-no-print flex flex-col gap-3.5 border-b border-[var(--gr-border)] pb-4 lg:flex-row lg:items-end lg:justify-between">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-3 text-[13px] text-[var(--gr-text-muted)]">
            <span className="inline-flex items-center gap-2 font-medium text-[var(--gr-accent-text)]">
              <span
                className="h-1.5 w-1.5 rounded-full bg-[var(--gr-accent)]"
                aria-hidden="true"
              />
              专注与复盘
            </span>
            <span
              aria-hidden="true"
              className="inline-block h-3.5 w-px bg-[var(--gr-border-strong)]"
            />
            <span className="tabular-nums">{chronicle.volumeLabel}</span>
          </div>
          <h1
            className="text-[28px] font-semibold leading-[1.24] tracking-[-0.025em] text-[var(--gr-text)]"
            style={{ fontFamily: 'var(--gr-font-serif)' }}
          >
            个人成长殿堂
          </h1>
          <p className="max-w-2xl text-[14.5px] leading-[1.6] text-[var(--gr-text-secondary)]">
            以年度刻度丈量推进节拍，用几何成就、能力星图与每周刊物沉淀成长轨迹。
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div
            className="inline-flex items-center gap-1 rounded-[var(--gr-r-control)] border border-[var(--gr-border)] bg-[var(--bg-elevated)] p-1"
            role="tablist"
            aria-label="成长殿堂视图切换"
          >
            {SECTION_TABS.map((tab) => {
              const active = activeSection === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setActiveSection(tab.id)}
                  className={cn(
                    'cursor-pointer rounded-[6px] px-3 py-1.5 text-[13px] font-medium transition-colors',
                    active
                      ? 'bg-[var(--bg-surface)] text-[var(--gr-text)] shadow-[var(--gr-shadow-control)]'
                      : 'text-[var(--gr-text-secondary)] hover:text-[var(--gr-text)]',
                  )}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => void loadAll(true)}
            disabled={refreshing}
            className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-[var(--gr-r-control)] border border-[var(--gr-border)] bg-[var(--bg-surface)] px-3.5 text-[13px] font-medium text-[var(--gr-text-secondary)] transition-colors hover:border-[var(--gr-border-strong)] hover:text-[var(--gr-text)] disabled:cursor-not-allowed"
          >
            <RefreshCw
              className={cn('h-4 w-4', refreshing && 'animate-spin')}
              strokeWidth={1.5}
              aria-hidden="true"
            />
            <span>{refreshing ? '同步中' : '刷新档案'}</span>
          </button>
        </div>
      </header>

      {statusMessage ? (
        <div
          role="status"
          aria-live="polite"
          className="lrpg-no-print flex items-center justify-between gap-3 rounded-[var(--gr-r-control)] border border-[var(--gr-accent-border)] bg-[var(--gr-accent-soft)] px-4 py-2.5 text-[13.5px] font-medium text-[var(--gr-accent-text)]"
        >
          <span>{statusMessage}</span>
          <button
            type="button"
            onClick={() => setStatusMessage(null)}
            className="cursor-pointer text-[13px] underline-offset-4 hover:underline"
          >
            收起
          </button>
        </div>
      ) : null}

      {loading ? (
        <div className="lrpg-no-print space-y-6" aria-busy="true" aria-label="正在载入成长档案">
          <div className="h-32 animate-pulse rounded-[var(--gr-r-card)] border border-[var(--gr-border)] bg-[var(--bg-surface)]" />
          <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
            <div className="h-44 animate-pulse rounded-[var(--gr-r-card)] border border-[var(--gr-border)] bg-[var(--bg-surface)]" />
            <div className="h-44 animate-pulse rounded-[var(--gr-r-card)] border border-[var(--gr-border)] bg-[var(--bg-surface)]" />
          </div>
        </div>
      ) : (
        <div className="space-y-10">
          {showProgress ? (
            <div className="lrpg-no-print">
              <LifeProgressGrid profile={profile} theme={resolvedTheme} />
            </div>
          ) : null}

          {showBadges ? (
            <div className="lrpg-no-print">
              <BadgeCabinet
                badges={profile.badges}
                radar={profile.radar}
                dailyQuests={profile.dailyQuests}
                theme={resolvedTheme}
                onToggleQuest={(id) => void handleToggleQuest(id)}
                togglingQuestId={togglingQuestId}
              />
            </div>
          ) : null}

          {showChronicle ? (
            <div>
              <WeeklyChronicleReader
                chronicle={chronicle}
                profile={profile}
                theme={resolvedTheme}
                onRefresh={() => void loadAll(true)}
                refreshing={refreshing}
              />
            </div>
          ) : null}
        </div>
      )}
    </section>
  );
}
