import dayjs from 'dayjs';
import { motion, useReducedMotion } from 'motion/react';
import {
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  ExternalLink,
  GitBranch,
  GitCommitHorizontal,
  Inbox,
  KeyRound,
  Link2,
  Loader2,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { cn } from '../../lib/utils';
import {
  buildWebcalSubscribeUrl,
  copyTextSafely,
  createCalendarSubscriptionToken,
  exportCalendarIcs,
  fetchUpcomingSchedule,
  pullGitHubCommits,
} from './api';
import './focusStation.css';
import type {
  CalendarExportResult,
  CalendarTokenResult,
  EcosystemSyncPanelProps,
  GitHubPulledCommit,
  GitHubPullResult,
  UpcomingGoalOption,
  UpcomingScheduleItem,
} from './types';

function formatRelativeTimeZh(isoTime: string): string {
  const target = dayjs(isoTime);
  if (!target.isValid()) return '刚刚';
  const diffMinutes = Math.max(0, dayjs().diff(target, 'minute'));
  if (diffMinutes < 1) return '刚刚';
  if (diffMinutes < 60) return `${diffMinutes} 分钟前`;
  const diffHours = Math.floor(diffMinutes / 60);
  if (diffHours < 24) return `${diffHours} 小时前`;
  const diffDays = Math.floor(diffHours / 24);
  if (diffDays < 7) return `${diffDays} 天前`;
  return target.format('MM 月 DD 日');
}

export function EcosystemSyncPanel({
  goalId,
  defaultUsername = 'TianhuaYuan',
  theme,
  onCommitsPulled,
  onCalendarExported,
}: EcosystemSyncPanelProps) {
  const prefersReducedMotion = useReducedMotion();
  const copyTimerRef = useRef<number | null>(null);

  // GitHub pull state (strictly reset via try ... finally)
  const [username, setUsername] = useState(defaultUsername);
  const [pulling, setPulling] = useState(false);
  const [pullError, setPullError] = useState<string | null>(null);
  const [pullResult, setPullResult] = useState<GitHubPullResult | null>(null);
  const [commits, setCommits] = useState<GitHubPulledCommit[]>([]);

  // Upcoming schedule + multi-goal filter state
  const [scheduleLoading, setScheduleLoading] = useState(true);
  const [goals, setGoals] = useState<UpcomingGoalOption[]>([]);
  const [scheduleItems, setScheduleItems] = useState<UpcomingScheduleItem[]>([]);
  const [selectedGoalIds, setSelectedGoalIds] = useState<string[]>([]);
  const [scheduleNotice, setScheduleNotice] = useState<string | null>(null);
  const [scheduleExpanded, setScheduleExpanded] = useState(false);

  // Calendar .ics download & webcal:// subscription token state
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const [exportResult, setExportResult] = useState<CalendarExportResult | null>(null);

  const [mintingToken, setMintingToken] = useState(false);
  const [calendarToken, setCalendarToken] = useState<CalendarTokenResult | null>(null);
  const [webcalCopied, setWebcalCopied] = useState(false);
  const [webcalError, setWebcalError] = useState<string | null>(null);

  const loadSchedule = useCallback(() => {
    setScheduleLoading(true);
    fetchUpcomingSchedule(goalId)
      .then((res) => {
        setGoals(res.goals);
        setScheduleItems(res.items);
        setScheduleNotice(res.notice ?? null);
        setSelectedGoalIds((prev) => {
          const validIds = new Set(res.goals.map((g) => g.id));
          const retained = prev.filter((id) => validIds.has(id));
          if (retained.length > 0) return retained;
          return res.goals.map((g) => g.id);
        });
      })
      .catch(() => {
        setScheduleNotice('近期排期暂未加载完成，请稍后刷新重试');
      })
      .finally(() => {
        setScheduleLoading(false);
      });
  }, [goalId]);

  useEffect(() => {
    loadSchedule();
    const handleMutated = () => loadSchedule();
    if (typeof window !== 'undefined') {
      window.addEventListener('goalroute:data-mutated', handleMutated);
    }
    return () => {
      if (typeof window !== 'undefined') {
        window.removeEventListener('goalroute:data-mutated', handleMutated);
      }
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, [loadSchedule]);

  const filteredScheduleItems = useMemo(() => {
    if (goals.length === 0) return scheduleItems;
    if (selectedGoalIds.length === 0) return [];
    const selectedSet = new Set(selectedGoalIds);
    return scheduleItems.filter((item) => selectedSet.has(item.goalId));
  }, [goals.length, scheduleItems, selectedGoalIds]);

  const effectiveGoalIds = useMemo(() => {
    if (selectedGoalIds.length > 0) return selectedGoalIds;
    return goalId ? [goalId] : [];
  }, [goalId, selectedGoalIds]);

  const webcalPreviewUrl = useMemo(
    () =>
      buildWebcalSubscribeUrl({
        token: calendarToken?.plainToken,
        goalIds: effectiveGoalIds,
      }),
    [calendarToken?.plainToken, effectiveGoalIds],
  );

  const pendingCount = commits.filter((item) => item.inboxStatus === 'pending').length;
  const confirmedCount = commits.filter((item) => item.inboxStatus === 'confirmed').length;
  const estimatedTotalMinutes = commits.reduce((sum, item) => sum + item.estimatedMinutes, 0);

  async function handlePullSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = username.trim() || 'TianhuaYuan';
    setUsername(trimmed);
    setPulling(true);
    setPullError(null);

    try {
      const result = await pullGitHubCommits(trimmed, goalId);
      setPullResult(result);
      setCommits(result.commits);
      onCommitsPulled?.(result);
    } catch (error) {
      setPullError(
        error instanceof Error ? error.message : '拉取公开提交失败，请检查网络或稍后重试',
      );
    } finally {
      setPulling(false);
    }
  }

  function handleConfirmCommit(commitId: string) {
    setCommits((prev) =>
      prev.map((item) =>
        item.id === commitId ? { ...item, inboxStatus: 'confirmed' } : item,
      ),
    );
  }

  function handleToggleGoal(targetGoalId: string) {
    setSelectedGoalIds((prev) =>
      prev.includes(targetGoalId)
        ? prev.filter((id) => id !== targetGoalId)
        : [...prev, targetGoalId],
    );
  }

  function handleSelectAllGoals() {
    setSelectedGoalIds(goals.map((g) => g.id));
  }

  async function handleExportCalendar() {
    setExporting(true);
    setExportError(null);

    try {
      const result = await exportCalendarIcs({
        goalIds: effectiveGoalIds,
        token: calendarToken?.plainToken,
      });
      setExportResult(result);
      onCalendarExported?.(result);
    } catch (error) {
      setExportError(
        error instanceof Error ? error.message : '日历文件导出失败，请稍后重试',
      );
    } finally {
      setExporting(false);
    }
  }

  async function handleCopyWebcalLink() {
    setMintingToken(true);
    setWebcalError(null);

    try {
      let activeToken = calendarToken;
      if (!activeToken) {
        activeToken = await createCalendarSubscriptionToken('Apple/Google 日历永久订阅');
        setCalendarToken(activeToken);
      }

      const subscribeUrl = buildWebcalSubscribeUrl({
        token: activeToken.plainToken,
        goalIds: effectiveGoalIds,
      });
      const copied = await copyTextSafely(subscribeUrl);
      if (!copied) {
        setWebcalError('复制未能自动完成，请手动选中下方订阅链接复制');
        return;
      }

      setWebcalCopied(true);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => {
        setWebcalCopied(false);
        copyTimerRef.current = null;
      }, 2800);
    } catch (error) {
      setWebcalError(
        error instanceof Error ? error.message : '生成日历订阅链接失败，请确认已登录并重试',
      );
    } finally {
      setMintingToken(false);
    }
  }

  return (
    <div
      className={cn(
        'fs-root grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,1.48fr)_minmax(0,1.08fr)]',
        theme,
      )}
      data-theme={theme}
      data-fs-panel="ecosystem"
      data-fs-theme-active={theme}
    >
      {/* 左侧主卡：GitHub 公开提交同步 */}
      <section className="fs-card p-6" aria-labelledby="fs-github-heading">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2">
              <GitCommitHorizontal
                className="h-4 w-4 shrink-0 text-[var(--gr-ink-2)]"
                strokeWidth={1.5}
                aria-hidden="true"
              />
              <h2
                id="fs-github-heading"
                className="text-[19px] font-semibold tracking-tight text-[var(--gr-ink-1)]"
              >
                GitHub 公开提交同步
              </h2>
            </div>
            <p className="text-[14.5px] leading-[1.65] text-[var(--gr-ink-2)]">
              输入任意 GitHub 公开用户名，将近期代码提交同步至待确认收件箱，核对后再计入成长记录。
            </p>
          </div>
        </div>

        <form
          onSubmit={handlePullSubmit}
          className="mt-5 flex flex-col gap-2.5 sm:flex-row sm:items-center"
        >
          <div className="relative min-w-0 flex-1">
            <label htmlFor="fs-github-username" className="sr-only">
              GitHub 用户名
            </label>
            <input
              id="fs-github-username"
              name="githubUsername"
              type="text"
              value={username}
              onChange={(event) => setUsername(event.target.value)}
              placeholder="输入 GitHub 用户名，例如 TianhuaYuan"
              autoComplete="off"
              spellCheck={false}
              className="h-10 w-full rounded-[8px] border border-[var(--gr-border-strong)] bg-[var(--bg-elevated)] px-3.5 text-[14.5px] text-[var(--gr-ink-1)] placeholder:text-[var(--gr-ink-3)]"
            />
          </div>

          <button
            type="submit"
            disabled={pulling}
            data-testid="github-pull-btn"
            className="fs-btn-primary inline-flex h-10 shrink-0 cursor-pointer items-center justify-center gap-2 px-4 text-[14px] font-medium"
          >
            {pulling ? (
              <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.5} aria-hidden="true" />
            ) : (
              <RefreshCw className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
            )}
            <span>{pulling ? '正在拉取…' : '拉取公开提交'}</span>
          </button>
        </form>

        {pullError ? (
          <p className="mt-3 text-[13.5px] leading-[1.6] text-[var(--gr-rose)]" role="alert">
            {pullError}
          </p>
        ) : null}

        {pullResult ? (
          <div className="mt-5">
            <div
              className="flex flex-wrap items-center justify-between gap-2 border-y border-[var(--gr-border)] py-3 text-[14px]"
              role="status"
            >
              <div className="flex items-center gap-2 text-[var(--gr-ink-1)]">
                <Inbox
                  className="h-4 w-4 shrink-0 text-[var(--gr-emerald)]"
                  strokeWidth={1.5}
                  aria-hidden="true"
                />
                <span>
                  已拉取 <strong className="font-semibold">{pullResult.username}</strong> 的{' '}
                  <span className="font-semibold tabular-nums">{commits.length}</span>{' '}
                  条公开提交，已安全进入待确认收件箱
                </span>
              </div>

              {commits.length > 0 ? (
                <div className="flex items-center gap-3 text-[13px] text-[var(--gr-ink-3)] tabular-nums">
                  <span>待确认 {pendingCount}</span>
                  <span>已确认 {confirmedCount}</span>
                  <span>估算 {estimatedTotalMinutes} 分钟</span>
                </div>
              ) : null}
            </div>

            {commits.length === 0 ? (
              <p className="py-8 text-center text-[14px] text-[var(--gr-ink-3)]">
                暂未发现该用户的近期公开提交，可以更换用户名再次拉取。
              </p>
            ) : (
              <ul
                className="divide-y divide-[var(--gr-border)]"
                aria-label="待确认收件箱提交列表"
              >
                {commits.map((commit, index) => {
                  const isConfirmed = commit.inboxStatus === 'confirmed';
                  return (
                    <motion.li
                      key={commit.id}
                      initial={prefersReducedMotion ? false : { opacity: 0, y: 6 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={
                        prefersReducedMotion
                          ? { duration: 0.01 }
                          : { duration: 0.2, delay: Math.min(index * 0.04, 0.16) }
                      }
                      className="flex flex-col gap-3 py-4 sm:flex-row sm:items-start sm:justify-between"
                    >
                      <div className="min-w-0 flex-1 space-y-1.5">
                        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[13px]">
                          <span className="font-medium text-[var(--gr-ink-1)]">
                            {commit.repo}
                          </span>
                          {commit.url ? (
                            <a
                              href={commit.url}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 font-mono text-[var(--gr-ink-3)] transition-colors hover:text-[var(--gr-ink-1)]"
                            >
                              <span>{commit.sha}</span>
                              <ExternalLink
                                className="h-3.5 w-3.5"
                                strokeWidth={1.5}
                                aria-hidden="true"
                              />
                            </a>
                          ) : (
                            <span className="font-mono text-[var(--gr-ink-3)]">
                              {commit.sha}
                            </span>
                          )}
                          <span className="text-[var(--gr-ink-3)]">·</span>
                          <span className="inline-flex items-center gap-1 text-[var(--gr-ink-2)] tabular-nums">
                            <Clock className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                            <span>估算 {commit.estimatedMinutes} 分钟</span>
                          </span>
                          <span className="text-[var(--gr-ink-3)]">·</span>
                          <span className="text-[var(--gr-ink-3)]">
                            {formatRelativeTimeZh(commit.committedAt)}
                          </span>
                        </div>

                        <p className="text-[14.5px] leading-[1.6] text-[var(--gr-ink-2)]">
                          {commit.message}
                        </p>
                      </div>

                      <div className="flex shrink-0 items-center gap-2.5 sm:pt-0.5">
                        <span
                          className={cn(
                            'inline-flex items-center rounded-full border px-2.5 py-0.5 text-[13px] font-medium',
                            isConfirmed
                              ? 'border-[var(--gr-emerald-border)] bg-[var(--gr-emerald-soft)] text-[var(--gr-emerald)]'
                              : 'border-[var(--gr-amber-border)] bg-[var(--gr-amber-soft)] text-[var(--gr-amber)]',
                          )}
                        >
                          {isConfirmed ? '已确认' : '待确认'}
                        </span>

                        {isConfirmed ? (
                          <span className="inline-flex h-9 items-center gap-1 px-2 text-[13px] font-medium text-[var(--gr-emerald)]">
                            <CheckCircle2
                              className="h-4 w-4"
                              strokeWidth={1.5}
                              aria-hidden="true"
                            />
                            <span>已核对</span>
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => handleConfirmCommit(commit.id)}
                            className="fs-btn-secondary inline-flex h-9 cursor-pointer items-center gap-1.5 px-3 text-[13px] font-medium"
                          >
                            <Check className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
                            <span>标记确认</span>
                          </button>
                        )}
                      </div>
                    </motion.li>
                  );
                })}
              </ul>
            )}
          </div>
        ) : (
          <div className="mt-5 border-t border-[var(--gr-border)] pt-2">
            <ul className="divide-y divide-[var(--gr-border)] text-[14px] leading-[1.65] text-[var(--gr-ink-2)]">
              <li className="flex items-start gap-3 py-3.5">
                <GitBranch
                  className="mt-1 h-4 w-4 shrink-0 text-[var(--gr-ink-3)]"
                  strokeWidth={1.5}
                  aria-hidden="true"
                />
                <span>仅同步公开仓库提交动态，无需配置私人密钥或授权写权限。</span>
              </li>
              <li className="flex items-start gap-3 py-3.5">
                <ShieldCheck
                  className="mt-1 h-4 w-4 shrink-0 text-[var(--gr-ink-3)]"
                  strokeWidth={1.5}
                  aria-hidden="true"
                />
                <span>拉取结果默认进入「待确认收件箱」，绝不擅自覆盖你的真实专注账本。</span>
              </li>
              <li className="flex items-start gap-3 py-3.5">
                <Inbox
                  className="mt-1 h-4 w-4 shrink-0 text-[var(--gr-ink-3)]"
                  strokeWidth={1.5}
                  aria-hidden="true"
                />
                <span>点击上方「拉取公开提交」即可查看近期记录并逐条标记确认。</span>
              </li>
            </ul>
          </div>
        )}
      </section>

      {/* 右侧副卡：真实排期多目标筛选 + Apple/Google webcal:// 永久订阅 + .ics 下载 */}
      <aside className="fs-card p-6" aria-labelledby="fs-calendar-heading">
        <div className="space-y-1.5">
          <div className="flex items-center gap-2">
            <Calendar
              className="h-4 w-4 shrink-0 text-[var(--gr-ink-2)]"
              strokeWidth={1.5}
              aria-hidden="true"
            />
            <h2
              id="fs-calendar-heading"
              className="text-[19px] font-semibold tracking-tight text-[var(--gr-ink-1)]"
            >
              日历行程与永久订阅
            </h2>
          </div>
          <p className="text-[14.5px] leading-[1.65] text-[var(--gr-ink-2)]">
            勾选需要同步的活跃目标，可下载 .ics 日程文件或复制 Apple / Google 日历永久订阅链接。
          </p>
        </div>

        {/* 多目标勾选过滤器 */}
        {goals.length > 0 ? (
          <div className="mt-4 space-y-2.5 border-t border-[var(--gr-border)] pt-4">
            <div className="flex items-center justify-between gap-2 text-[13px]">
              <span className="font-medium text-[var(--gr-ink-2)]">选择同步目标</span>
              <button
                type="button"
                onClick={handleSelectAllGoals}
                className="cursor-pointer text-[13px] font-medium text-[var(--gr-accent-text)] hover:underline"
              >
                全选（{goals.length}）
              </button>
            </div>
            <div
              className="flex flex-wrap gap-2"
              role="group"
              aria-label="多目标日历过滤勾选"
              data-testid="calendar-goal-filters"
            >
              {goals.map((goal) => {
                const checked = selectedGoalIds.includes(goal.id);
                return (
                  <button
                    key={goal.id}
                    type="button"
                    role="checkbox"
                    aria-checked={checked}
                    onClick={() => handleToggleGoal(goal.id)}
                    className={cn(
                      'inline-flex cursor-pointer items-center gap-1.5 rounded-[8px] border px-3 py-1.5 text-[13px] font-medium transition-colors',
                      checked
                        ? 'fs-chip-accent'
                        : 'border-[var(--gr-border-strong)] bg-transparent text-[var(--gr-ink-2)] hover:bg-[var(--bg-elevated)] hover:text-[var(--gr-ink-1)]',
                    )}
                  >
                    <span
                      aria-hidden="true"
                      className={cn(
                        'flex h-4 w-4 items-center justify-center rounded-[4px] border',
                        checked
                          ? 'border-[var(--gr-accent)] bg-[var(--gr-accent)] text-[var(--gr-on-accent)]'
                          : 'border-[var(--gr-border-strong)]',
                      )}
                    >
                      {checked ? <Check className="h-3 w-3" strokeWidth={2.4} /> : null}
                    </span>
                    <span className="max-w-[180px] truncate">{goal.title}</span>
                  </button>
                );
              })}
            </div>
          </div>
        ) : null}

        {/* 真实近期排期预览（默认展示前 3 条，确保 webcal:// 操作区完整落入 1440×900 首屏） */}
        <div className="mt-3.5 border-t border-[var(--gr-border)]">
          <div className="flex items-center justify-between py-2 text-[13px] text-[var(--gr-ink-3)]">
            <span>近期真实排期预览</span>
            <div className="flex items-center gap-2.5 tabular-nums">
              <span>共 {filteredScheduleItems.length} 项</span>
              {filteredScheduleItems.length > 3 ? (
                <button
                  type="button"
                  onClick={() => setScheduleExpanded((prev) => !prev)}
                  className="cursor-pointer text-[13px] font-medium text-[var(--gr-accent-text)] hover:underline"
                >
                  {scheduleExpanded ? '收起' : `展开全部`}
                </button>
              ) : null}
            </div>
          </div>

          {scheduleLoading ? (
            <div className="space-y-2 py-2.5">
              <div className="h-9 animate-pulse rounded-[8px] bg-[var(--bg-elevated)]" />
              <div className="h-9 animate-pulse rounded-[8px] bg-[var(--bg-elevated)]" />
            </div>
          ) : filteredScheduleItems.length === 0 ? (
            <p
              data-testid="calendar-schedule-empty"
              className="py-4 text-[13.5px] leading-[1.6] text-[var(--gr-ink-3)]"
            >
              {goals.length > 0 && selectedGoalIds.length === 0
                ? '请至少勾选一个目标以预览和导出对应排期。'
                : scheduleNotice ?? '暂无待同步的近期排期，创建目标任务后会在这里自动出现。'}
            </p>
          ) : (
            <ul
              className="divide-y divide-[var(--gr-border)]"
              aria-label="近期真实专注日程预览"
            >
              {(scheduleExpanded
                ? filteredScheduleItems.slice(0, 6)
                : filteredScheduleItems.slice(0, 3)
              ).map((slot) => (
                <li
                  key={slot.id}
                  className="flex items-start justify-between gap-3 py-2.5"
                >
                  <div className="min-w-0 space-y-0.5">
                    <p className="truncate text-[14px] font-medium text-[var(--gr-ink-1)]">
                      {slot.title}
                    </p>
                    <p className="truncate text-[13px] text-[var(--gr-ink-3)]">
                      {slot.goalTitle}
                      {slot.stageTitle ? ` · ${slot.stageTitle}` : ''}
                    </p>
                  </div>
                  <div className="shrink-0 text-right tabular-nums">
                    <p className="text-[13px] font-medium text-[var(--gr-ink-2)]">
                      {slot.dayLabel}
                    </p>
                    <p className="text-[13px] text-[var(--gr-ink-3)]">
                      {slot.timeRange} · {slot.durationMinutes} 分钟
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* Apple / Google webcal:// 永久订阅区 */}
        <div className="mt-3.5 space-y-2.5 border-t border-[var(--gr-border)] pt-3.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-[14px] font-semibold text-[var(--gr-ink-1)]">
              <Link2 className="h-4 w-4 text-[var(--gr-accent-text)]" strokeWidth={1.5} />
              <span>Apple / Google 永久日历订阅</span>
            </div>
            {calendarToken ? (
              <span
                data-testid="calendar-token-prefix"
                className="inline-flex items-center gap-1 rounded-full border border-[var(--gr-emerald-border)] bg-[var(--gr-emerald-soft)] px-2.5 py-0.5 font-mono text-[13px] font-medium text-[var(--gr-emerald)]"
              >
                <KeyRound className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                <span>{calendarToken.tokenPrefix}…</span>
              </span>
            ) : null}
          </div>

          <div
            data-testid="webcal-url-preview"
            className="fs-scroll overflow-x-auto rounded-[8px] border border-[var(--gr-border)] bg-[var(--bg-elevated)] px-3 py-2 font-mono text-[13px] whitespace-nowrap text-[var(--gr-ink-2)]"
          >
            {webcalPreviewUrl}
          </div>

          <div className="flex flex-col gap-2.5">
            <button
              type="button"
              onClick={() => void handleCopyWebcalLink()}
              disabled={mintingToken || (goals.length > 0 && selectedGoalIds.length === 0)}
              data-testid="copy-webcal-btn"
              className="fs-btn-primary inline-flex h-10 w-full cursor-pointer items-center justify-center gap-2 px-4 text-[14px] font-medium"
            >
              {mintingToken ? (
                <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.5} aria-hidden="true" />
              ) : webcalCopied ? (
                <Check className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
              ) : (
                <Copy className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
              )}
              <span>
                {mintingToken
                  ? '正在生成专属订阅链接…'
                  : webcalCopied
                    ? '已复制 webcal:// 永久订阅链接'
                    : calendarToken
                      ? '复制 webcal:// 永久订阅链接'
                      : '生成令牌并复制 webcal:// 订阅链接'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => void handleExportCalendar()}
              disabled={exporting || (goals.length > 0 && selectedGoalIds.length === 0)}
              data-testid="download-ics-btn"
              className="fs-btn-secondary inline-flex h-10 w-full cursor-pointer items-center justify-center gap-2 px-4 text-[14px] font-medium"
            >
              {exporting ? (
                <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.5} aria-hidden="true" />
              ) : (
                <Download className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
              )}
              <span>
                {exporting ? '正在生成日程文件…' : '下载 .ics 日程文件（一次性导入）'}
              </span>
            </button>
          </div>

          {webcalError ? (
            <p className="text-[13.5px] leading-[1.6] text-[var(--gr-rose)]" role="alert">
              {webcalError}
            </p>
          ) : null}

          {exportError ? (
            <p className="text-[13.5px] leading-[1.6] text-[var(--gr-rose)]" role="alert">
              {exportError}
            </p>
          ) : null}

          {exportResult ? (
            <div
              className="space-y-1.5 border-t border-[var(--gr-border)] pt-3.5"
              role="status"
            >
              <div className="flex items-center gap-2 text-[14px] font-medium text-[var(--gr-ink-1)]">
                <CheckCircle2
                  className="h-4 w-4 shrink-0 text-[var(--gr-emerald)]"
                  strokeWidth={1.5}
                  aria-hidden="true"
                />
                <span className="tabular-nums">
                  已导出 {exportResult.eventCount} 条日程（{exportResult.filename}）
                </span>
              </div>
              <p className="text-[13px] leading-[1.6] text-[var(--gr-ink-2)]">
                苹果日历可直接通过「文件 → 新建日历订阅」粘贴 webcal:// 链接自动刷新，或双击 .ics 文件一次性导入。
              </p>
            </div>
          ) : null}
        </div>
      </aside>
    </div>
  );
}
