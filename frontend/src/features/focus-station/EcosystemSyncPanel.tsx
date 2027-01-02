import dayjs from 'dayjs';
import { motion, useReducedMotion } from 'motion/react';
import {
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  Download,
  ExternalLink,
  GitBranch,
  GitCommitHorizontal,
  Inbox,
  Loader2,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { cn } from '../../lib/utils';
import {
  exportCalendarIcs,
  getUpcomingScheduleItems,
  pullGitHubCommits,
} from './api';
import type {
  CalendarExportResult,
  EcosystemSyncPanelProps,
  GitHubPulledCommit,
  GitHubPullResult,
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

  const [username, setUsername] = useState(defaultUsername);
  const [pulling, setPulling] = useState(false);
  const [pullError, setPullError] = useState<string | null>(null);
  const [pullResult, setPullResult] = useState<GitHubPullResult | null>(null);
  const [commits, setCommits] = useState<GitHubPulledCommit[]>([]);

  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const [exportResult, setExportResult] = useState<CalendarExportResult | null>(null);

  const scheduleItems = getUpcomingScheduleItems();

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
      const result = await pullGitHubCommits(trimmed);
      setPullResult(result);
      setCommits(result.commits);
      onCommitsPulled?.(result);
    } catch (error) {
      setPullError(error instanceof Error ? error.message : '拉取公开提交失败，请稍后重试');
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

  async function handleExportCalendar() {
    setExporting(true);
    setExportError(null);

    try {
      const result = await exportCalendarIcs(goalId);
      setExportResult(result);
      onCalendarExported?.(result);
    } catch (error) {
      setExportError(error instanceof Error ? error.message : '日历文件导出失败，请稍后重试');
    } finally {
      setExporting(false);
    }
  }

  return (
    <div
      className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,1.62fr)_minmax(0,1fr)]"
      data-fs-panel="ecosystem"
      data-fs-theme-active={theme}
    >
      {/* 左侧主卡：GitHub 公开提交同步 */}
      <section className="fs-card rounded-2xl p-6" aria-labelledby="fs-github-heading">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2">
              <GitCommitHorizontal
                className="h-4 w-4 shrink-0 text-[var(--fs-text-secondary)]"
                aria-hidden="true"
              />
              <h2
                id="fs-github-heading"
                className="text-[17px] font-semibold tracking-tight text-[var(--fs-text)]"
              >
                GitHub 公开提交同步
              </h2>
            </div>
            <p className="text-[13px] leading-relaxed text-[var(--fs-text-secondary)]">
              输入任意 GitHub 公开用户名，将近期代码提交同步至待确认收件箱，核对后再计入成长记录。
            </p>
          </div>

          {pullResult?.source === 'demo' && (
            <span className="text-[12px] text-[var(--fs-text-muted)]">
              离线示例数据
            </span>
          )}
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
              className="h-10 w-full rounded-xl border border-[var(--fs-border-strong)] bg-[var(--fs-surface-subtle)] px-3.5 text-sm text-[var(--fs-text)] placeholder:text-[var(--fs-text-muted)] transition-colors focus:border-[var(--fs-text-muted)]"
            />
          </div>

          <button
            type="submit"
            disabled={pulling}
            className="fs-btn-primary inline-flex h-10 shrink-0 cursor-pointer items-center justify-center gap-2 rounded-xl px-4 text-sm font-medium"
          >
            {pulling ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
            )}
            <span>{pulling ? '正在拉取...' : '拉取公开提交'}</span>
          </button>
        </form>

        {pullError && (
          <p className="mt-3 text-[13px] text-[var(--fs-amber)]" role="alert">
            {pullError}
          </p>
        )}

        {pullResult ? (
          <div className="mt-5">
            <div
              className="flex flex-wrap items-center justify-between gap-2 border-y border-[var(--fs-border)] py-3 text-[13px]"
              role="status"
            >
              <div className="flex items-center gap-2 text-[var(--fs-text)]">
                <Inbox
                  className="h-4 w-4 shrink-0 text-[var(--fs-sage)]"
                  aria-hidden="true"
                />
                <span>
                  已拉取 <strong className="font-medium">{pullResult.username}</strong> 的{' '}
                  <span className="tabular-nums font-medium">{commits.length}</span>{' '}
                  条公开提交，已安全进入待确认收件箱
                </span>
              </div>

              {commits.length > 0 && (
                <div className="flex items-center gap-3 text-[12px] text-[var(--fs-text-muted)] tabular-nums">
                  <span>待确认 {pendingCount}</span>
                  <span>已确认 {confirmedCount}</span>
                  <span>估算 {estimatedTotalMinutes} 分钟</span>
                </div>
              )}
            </div>

            {commits.length === 0 ? (
              <p className="py-8 text-center text-[13px] text-[var(--fs-text-muted)]">
                暂未发现该用户的近期公开提交，可以更换用户名再次拉取。
              </p>
            ) : (
              <ul
                className="divide-y divide-[var(--fs-border)]"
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
                        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[12px]">
                          <span className="font-medium text-[var(--fs-text)]">
                            {commit.repo}
                          </span>
                          {commit.url ? (
                            <a
                              href={commit.url}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 font-mono text-[var(--fs-text-muted)] transition-colors hover:text-[var(--fs-text)]"
                            >
                              <span>{commit.sha}</span>
                              <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                            </a>
                          ) : (
                            <span className="font-mono text-[var(--fs-text-muted)]">
                              {commit.sha}
                            </span>
                          )}
                          <span className="text-[var(--fs-text-muted)]">·</span>
                          <span className="inline-flex items-center gap-1 text-[var(--fs-text-secondary)] tabular-nums">
                            <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>估算 {commit.estimatedMinutes} 分钟</span>
                          </span>
                          <span className="text-[var(--fs-text-muted)]">·</span>
                          <span className="text-[var(--fs-text-muted)]">
                            {formatRelativeTimeZh(commit.committedAt)}
                          </span>
                        </div>

                        <p className="text-sm leading-relaxed text-[var(--fs-text-secondary)]">
                          {commit.message}
                        </p>
                      </div>

                      <div className="flex shrink-0 items-center gap-2.5 sm:pt-0.5">
                        <span
                          className={cn(
                            'inline-flex items-center rounded-full border px-2.5 py-0.5 text-[12px] font-medium',
                            isConfirmed
                              ? 'border-[var(--fs-sage-border)] bg-[var(--fs-sage-soft)] text-[var(--fs-sage)]'
                              : 'border-[var(--fs-amber-border)] bg-[var(--fs-amber-soft)] text-[var(--fs-amber)]',
                          )}
                        >
                          {isConfirmed ? '已确认' : '待确认'}
                        </span>

                        {isConfirmed ? (
                          <span className="inline-flex h-8 items-center gap-1 px-2 text-[12px] text-[var(--fs-sage)]">
                            <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                            <span>已核对</span>
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => handleConfirmCommit(commit.id)}
                            className="fs-btn-secondary inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg px-2.5 text-[12px] font-medium"
                          >
                            <Check className="h-4 w-4" aria-hidden="true" />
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
          <div className="mt-5 border-t border-[var(--fs-border)] pt-2">
            <ul className="divide-y divide-[var(--fs-border)] text-[13px] text-[var(--fs-text-secondary)]">
              <li className="flex items-start gap-3 py-3.5">
                <GitBranch
                  className="mt-0.5 h-4 w-4 shrink-0 text-[var(--fs-text-muted)]"
                  aria-hidden="true"
                />
                <span>仅同步公开仓库提交动态，无需配置私人令牌或授权写权限。</span>
              </li>
              <li className="flex items-start gap-3 py-3.5">
                <ShieldCheck
                  className="mt-0.5 h-4 w-4 shrink-0 text-[var(--fs-text-muted)]"
                  aria-hidden="true"
                />
                <span>拉取结果默认进入「待确认收件箱」，绝不擅自覆盖你的专注账本。</span>
              </li>
              <li className="flex items-start gap-3 py-3.5">
                <Inbox
                  className="mt-0.5 h-4 w-4 shrink-0 text-[var(--fs-text-muted)]"
                  aria-hidden="true"
                />
                <span>点击上方「拉取公开提交」即可查看近期记录并逐条标记确认。</span>
              </li>
            </ul>
          </div>
        )}
      </section>

      {/* 右侧副卡：日历行程导出 */}
      <aside className="fs-card rounded-2xl p-6" aria-labelledby="fs-calendar-heading">
        <div className="space-y-1.5">
          <div className="flex items-center gap-2">
            <Calendar
              className="h-4 w-4 shrink-0 text-[var(--fs-text-secondary)]"
              aria-hidden="true"
            />
            <h2
              id="fs-calendar-heading"
              className="text-[17px] font-semibold tracking-tight text-[var(--fs-text)]"
            >
              日历行程导出
            </h2>
          </div>
          <p className="text-[13px] leading-relaxed text-[var(--fs-text-secondary)]">
            将本周专注安排打包为通用日程文件，轻松导入苹果日历或谷歌日历。
          </p>
        </div>

        <div className="mt-5 border-t border-[var(--fs-border)]">
          <div className="flex items-center justify-between py-2.5 text-[12px] text-[var(--fs-text-muted)]">
            <span>本周待导出专注时段</span>
            <span className="tabular-nums">共 {scheduleItems.length} 项</span>
          </div>

          <ul className="divide-y divide-[var(--fs-border)]" aria-label="本周专注日程预览">
            {scheduleItems.map((slot) => (
              <li
                key={slot.id}
                className="flex items-start justify-between gap-3 py-3"
              >
                <div className="min-w-0 space-y-0.5">
                  <p className="truncate text-[13px] font-medium text-[var(--fs-text)]">
                    {slot.title}
                  </p>
                  <p className="text-[12px] text-[var(--fs-text-muted)]">
                    {slot.goalTitle}
                  </p>
                </div>
                <div className="shrink-0 text-right tabular-nums">
                  <p className="text-[12px] text-[var(--fs-text-secondary)]">
                    {slot.dayLabel}
                  </p>
                  <p className="text-[12px] text-[var(--fs-text-muted)]">
                    {slot.timeRange} · {slot.durationMinutes} 分钟
                  </p>
                </div>
              </li>
            ))}
          </ul>
        </div>

        <button
          type="button"
          onClick={handleExportCalendar}
          disabled={exporting}
          className="fs-btn-primary mt-5 inline-flex h-10 w-full cursor-pointer items-center justify-center gap-2 rounded-xl px-4 text-sm font-medium"
        >
          {exporting ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          ) : (
            <Download className="h-4 w-4" aria-hidden="true" />
          )}
          <span>
            {exporting ? '正在生成日程文件...' : '一键导出 .ics 导入苹果/谷歌日历'}
          </span>
        </button>

        {exportError && (
          <p className="mt-3 text-[13px] text-[var(--fs-amber)]" role="alert">
            {exportError}
          </p>
        )}

        {exportResult && (
          <div
            className="mt-4 space-y-2 border-t border-[var(--fs-border)] pt-4"
            role="status"
          >
            <div className="flex items-center gap-2 text-[13px] font-medium text-[var(--fs-text)]">
              <CheckCircle2
                className="h-4 w-4 shrink-0 text-[var(--fs-sage)]"
                aria-hidden="true"
              />
              <span className="tabular-nums">
                已导出 {exportResult.eventCount} 条日程（{exportResult.filename}）
              </span>
            </div>
            <div className="space-y-1 text-[12px] leading-relaxed text-[var(--fs-text-secondary)]">
              <p>苹果日历：双击下载的文件，选择目标日历即可直接加入。</p>
              <p>谷歌日历：在网页版「设置 → 导入与导出」中上传该文件即可同步。</p>
            </div>
          </div>
        )}
      </aside>
    </div>
  );
}
