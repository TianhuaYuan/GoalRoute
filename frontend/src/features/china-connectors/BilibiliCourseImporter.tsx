import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Loader2,
  PlaySquare,
  SlidersHorizontal,
  Sparkles,
} from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { cn } from '../../lib/utils';
import { ChinaConnectorApiError, parseBilibiliCourse } from './api';
import type {
  BilibiliCourseImporterProps,
  BilibiliParseResponse,
  BilibiliQuickExample,
} from './types';

export const BILIBILI_QUICK_EXAMPLES: readonly BilibiliQuickExample[] = [
  {
    id: 'python-async',
    label: 'Python 异步工程实战课',
    bvid: 'BV1py4y1L7aK',
    url: 'https://www.bilibili.com/video/BV1py4y1L7aK',
    hint: '适合后端并发与任务调度学习',
  },
  {
    id: 'system-design-algo',
    label: '系统设计与算法精讲课',
    bvid: 'BV1sd4y1R7mQ',
    url: 'https://www.bilibili.com/video/BV1sd4y1R7mQ',
    hint: '适合架构演进与高频算法突破',
  },
] as const;

const WEEKLY_MINUTE_PRESETS = [
  { label: '每周 3 小时', minutes: 180 },
  { label: '每周 6 小时', minutes: 360 },
  { label: '每周 9 小时', minutes: 540 },
] as const;

function formatDurationZh(totalMinutes: number): string {
  const safe = Math.max(0, Math.round(totalMinutes));
  const hours = Math.floor(safe / 60);
  const mins = safe % 60;
  if (hours === 0) return `${mins} 分钟`;
  if (mins === 0) return `${hours} 小时`;
  return `${hours} 小时 ${mins} 分钟`;
}

export function BilibiliCourseImporter({
  onGoalCreated,
  className,
}: BilibiliCourseImporterProps) {
  const [urlOrBvid, setUrlOrBvid] = useState('');
  const [weeklyAvailableMinutes, setWeeklyAvailableMinutes] = useState(360);
  const [applyCognitiveCalibration, setApplyCognitiveCalibration] = useState(true);
  const [parsing, setParsing] = useState(false);
  const [creatingGoal, setCreatingGoal] = useState(false);
  const [preview, setPreview] = useState<BilibiliParseResponse | null>(null);
  const [createdGoal, setCreatedGoal] = useState<{ goalId: string; title: string } | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  function applyExample(example: BilibiliQuickExample) {
    setUrlOrBvid(example.url);
    setErrorMessage(null);
    setCreatedGoal(null);
  }

  async function handleParse(event: FormEvent) {
    event.preventDefault();
    const cleaned = urlOrBvid.trim();
    if (!cleaned) {
      setErrorMessage('请先粘贴 B站课程链接或标准 BV 号，也可以点击上方快捷示例直接体验。');
      return;
    }

    setParsing(true);
    setErrorMessage(null);
    setCreatedGoal(null);
    try {
      const result = await parseBilibiliCourse({
        urlOrBvid: cleaned,
        weeklyAvailableMinutes,
        applyCognitiveCalibration,
        createGoal: false,
      });
      setPreview(result);
    } catch (error) {
      setErrorMessage(
        error instanceof ChinaConnectorApiError
          ? error.message
          : '课程结构解析失败，请核对链接或 BV 号后重试。',
      );
    } finally {
      setParsing(false);
    }
  }

  async function handleCreateGoal() {
    const cleaned = (preview?.bvid || urlOrBvid).trim();
    if (!cleaned) {
      setErrorMessage('请先解析一门 B站课程，再生成正式学习目标。');
      return;
    }

    setCreatingGoal(true);
    setErrorMessage(null);
    try {
      const result = await parseBilibiliCourse({
        urlOrBvid: urlOrBvid.trim() || cleaned,
        weeklyAvailableMinutes,
        applyCognitiveCalibration,
        createGoal: true,
      });
      setPreview(result);
      const savedId = result.goalId ?? `goal_${result.bvid}`;
      const savedTitle = result.createdGoalTitle ?? result.title;
      setCreatedGoal({ goalId: savedId, title: savedTitle });
      onGoalCreated?.(savedId, savedTitle);
    } catch (error) {
      setErrorMessage(
        error instanceof ChinaConnectorApiError
          ? error.message
          : '生成正式学习目标未能完成，请稍后重试。',
      );
    } finally {
      setCreatingGoal(false);
    }
  }

  return (
    <article
      className={cn(
        'rounded-[var(--gr-r-card)] border border-[var(--gr-border)] bg-[var(--bg-surface)] p-6 shadow-[var(--gr-shadow-card)] transition-colors hover:border-[var(--gr-border-strong)]',
        className,
      )}
      aria-label="B站网课自动拆解"
    >
      <header className="flex items-start gap-3.5">
        <span
          className="mt-0.5 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-[var(--gr-r-control)] border border-[var(--gr-border)] bg-[var(--bg-elevated)] text-[var(--gr-ink-1)]"
          aria-hidden="true"
        >
          <PlaySquare className="h-4 w-4" strokeWidth={1.5} />
        </span>
        <div className="min-w-0 space-y-1">
          <h2 className="text-[18px] leading-[1.35] font-semibold tracking-[-0.015em] text-[var(--gr-ink-1)]">
            B站网课自动拆解
          </h2>
          <p className="text-[14.5px] leading-[1.65] text-[var(--gr-ink-2)]">
            粘贴课程链接或 BV 号，按每周节奏纠偏工时并一键生成学习目标。
          </p>
        </div>
      </header>

      <div className="mt-5 space-y-4">
        <div className="space-y-2">
          <span className="block text-[13px] font-medium text-[var(--gr-ink-3)]">
            快捷示例（点选自动填入）
          </span>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {BILIBILI_QUICK_EXAMPLES.map((example) => {
              const isSelected = urlOrBvid.includes(example.bvid);
              return (
                <button
                  key={example.id}
                  type="button"
                  onClick={() => applyExample(example)}
                  className={cn(
                    'flex cursor-pointer flex-col items-start gap-0.5 rounded-[var(--gr-r-control)] border px-3 py-2 text-left transition-colors',
                    isSelected
                      ? 'border-[var(--gr-accent-border)] bg-[var(--gr-accent-soft)]'
                      : 'border-[var(--gr-border)] bg-[var(--bg-elevated)] hover:border-[var(--gr-border-strong)]',
                  )}
                >
                  <span
                    className={cn(
                      'text-[13.5px] leading-[1.4] font-medium',
                      isSelected ? 'text-[var(--gr-accent-hover)]' : 'text-[var(--gr-ink-1)]',
                    )}
                  >
                    {example.label}
                  </span>
                  <span
                    className={cn(
                      'font-mono text-[13px] leading-[1.4] tabular-nums',
                      isSelected ? 'text-[var(--gr-accent-hover)]' : 'text-[var(--gr-ink-2)]',
                    )}
                  >
                    {example.bvid}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <form onSubmit={handleParse} className="space-y-4">
          <div className="flex flex-col gap-2.5 sm:flex-row">
            <input
              type="text"
              aria-label="B站课程链接或 BV 号"
              value={urlOrBvid}
              onChange={(event) => {
                setUrlOrBvid(event.target.value);
                if (errorMessage) setErrorMessage(null);
              }}
              placeholder="粘贴 B站课程链接或 BV 号"
              className="h-10 min-w-0 flex-1 rounded-[var(--gr-r-control)] border border-[var(--gr-border)] bg-[var(--bg-elevated)] px-3.5 text-[14.5px] text-[var(--gr-ink-1)] placeholder:text-[var(--gr-ink-3)] transition-colors focus:border-[var(--gr-border-strong)] focus:outline-none"
            />
            <button
              type="submit"
              disabled={parsing || creatingGoal}
              className={cn(
                'inline-flex h-10 shrink-0 cursor-pointer items-center justify-center gap-2 rounded-[var(--gr-r-control)] border px-4 text-[14.5px] font-medium transition-colors',
                parsing || creatingGoal
                  ? 'cursor-not-allowed border-[var(--gr-border)] bg-[var(--bg-elevated)] text-[var(--gr-ink-2)]'
                  : 'border-[var(--gr-border-strong)] bg-[var(--bg-elevated)] text-[var(--gr-ink-1)] hover:bg-[var(--gr-surface-hover)]',
              )}
            >
              {parsing ? (
                <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.5} aria-hidden="true" />
              ) : (
                <Sparkles className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
              )}
              <span>{parsing ? '正在解析课程…' : '解析课程结构'}</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 border-t border-[var(--gr-border)] pt-4">
            <div className="flex flex-wrap items-center gap-2.5">
              <label
                htmlFor="bilibili-weekly-minutes"
                className="inline-flex items-center gap-1.5 text-[13.5px] font-medium text-[var(--gr-ink-2)]"
              >
                <Clock className="h-4 w-4 text-[var(--gr-ink-3)]" strokeWidth={1.5} aria-hidden="true" />
                <span>每周可投入</span>
              </label>
              <div className="inline-flex items-center gap-1.5">
                <input
                  id="bilibili-weekly-minutes"
                  type="number"
                  min={60}
                  max={2400}
                  step={30}
                  aria-label="每周可用分钟数"
                  value={weeklyAvailableMinutes}
                  onChange={(event) => {
                    const next = Number(event.target.value);
                    if (Number.isFinite(next)) {
                      setWeeklyAvailableMinutes(Math.max(30, Math.min(2400, Math.round(next))));
                    }
                  }}
                  className="h-9 w-24 rounded-[var(--gr-r-control)] border border-[var(--gr-border)] bg-[var(--bg-elevated)] px-2.5 text-center font-mono text-[14px] text-[var(--gr-ink-1)] tabular-nums focus:border-[var(--gr-border-strong)] focus:outline-none"
                />
                <span className="text-[13.5px] text-[var(--gr-ink-3)]">分钟</span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {WEEKLY_MINUTE_PRESETS.map((preset) => (
                  <button
                    key={preset.minutes}
                    type="button"
                    onClick={() => setWeeklyAvailableMinutes(preset.minutes)}
                    className={cn(
                      'h-8 cursor-pointer rounded-[var(--gr-r-control)] border px-2.5 text-[13px] font-medium tabular-nums transition-colors',
                      weeklyAvailableMinutes === preset.minutes
                        ? 'border-[var(--gr-border-strong)] bg-[var(--gr-surface-hover)] text-[var(--gr-ink-1)]'
                        : 'border-[var(--gr-border)] bg-transparent text-[var(--gr-ink-3)] hover:text-[var(--gr-ink-1)]',
                    )}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>

            <button
              type="button"
              role="switch"
              aria-checked={applyCognitiveCalibration}
              onClick={() => setApplyCognitiveCalibration((prev) => !prev)}
              className="inline-flex cursor-pointer items-center gap-2.5 text-[13.5px] font-medium text-[var(--gr-ink-2)] hover:text-[var(--gr-ink-1)]"
            >
              <SlidersHorizontal
                className="h-4 w-4 text-[var(--gr-ink-3)]"
                strokeWidth={1.5}
                aria-hidden="true"
              />
              <span>按个人节奏自动纠偏工时</span>
              <span
                className={cn(
                  'relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors',
                  applyCognitiveCalibration
                    ? 'border-[var(--gr-accent-border)] bg-[var(--gr-cta-bg)]'
                    : 'border-[var(--gr-border-strong)] bg-[var(--bg-elevated)]',
                )}
                aria-hidden="true"
              >
                <span
                  className={cn(
                    'inline-block h-3.5 w-3.5 rounded-full transition-transform',
                    applyCognitiveCalibration
                      ? 'translate-x-[18px] bg-[var(--gr-cta-fg)]'
                      : 'translate-x-[2px] bg-[var(--gr-ink-2)]',
                  )}
                />
              </span>
            </button>
          </div>
        </form>

        {errorMessage && (
          <div
            role="alert"
            className="flex items-start gap-2.5 rounded-[var(--gr-r-control)] border border-[var(--gr-danger-border)] bg-[var(--bg-surface)] px-3.5 py-2.5 text-[13.5px] leading-[1.6] text-[var(--gr-ink-1)]"
          >
            <AlertCircle
              className="mt-0.5 h-4 w-4 shrink-0 text-[var(--gr-danger)]"
              strokeWidth={1.5}
              aria-hidden="true"
            />
            <span>{errorMessage}</span>
          </div>
        )}

        {preview && (
          <div
            className="space-y-5 border-t border-[var(--gr-border)] pt-5"
            data-testid="bilibili-preview"
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0 space-y-1">
                <h3 className="text-[16px] leading-[1.4] font-semibold text-[var(--gr-ink-1)]">
                  {preview.title}
                </h3>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-[var(--gr-ink-3)]">
                  <span>主讲：{preview.author}</span>
                  <span className="font-mono tabular-nums">{preview.bvid}</span>
                  <span>
                    {preview.source === 'bilibili_live' ? '已读取课程目录' : '已按结构估算分集'}
                  </span>
                </div>
              </div>
              {preview.applyCognitiveCalibration && (
                <span className="inline-flex items-center rounded-[var(--gr-r-control)] border border-[var(--gr-ai-border)] bg-[var(--gr-ai-soft)] px-2.5 py-1 text-[13px] font-medium text-[var(--gr-ai-hover)] tabular-nums">
                  个人节奏系数 {preview.optimismRatio.toFixed(2)}×
                </span>
              )}
            </div>

            <dl className="grid grid-cols-2 gap-4 border-y border-[var(--gr-border)] py-4 sm:grid-cols-4">
              <div className="space-y-1">
                <dt className="text-[13px] text-[var(--gr-ink-3)]">课程集数</dt>
                <dd
                  className="text-[20px] font-semibold text-[var(--gr-ink-1)] tabular-nums"
                  data-testid="bilibili-episode-count"
                >
                  {preview.episodeCount} 集
                </dd>
              </div>
              <div className="space-y-1">
                <dt className="text-[13px] text-[var(--gr-ink-3)]">视频原时长</dt>
                <dd className="text-[20px] font-semibold text-[var(--gr-ink-2)] tabular-nums">
                  {formatDurationZh(preview.rawTotalMinutes)}
                </dd>
              </div>
              <div className="space-y-1">
                <dt className="text-[13px] text-[var(--gr-ink-3)]">纠偏后总工时</dt>
                <dd
                  className="text-[20px] font-semibold text-[var(--gr-accent-text)] tabular-nums"
                  data-testid="bilibili-calibrated-total"
                >
                  {formatDurationZh(preview.calibratedTotalMinutes)}
                </dd>
              </div>
              <div className="space-y-1">
                <dt className="text-[13px] text-[var(--gr-ink-3)]">预计完成周期</dt>
                <dd className="text-[20px] font-semibold text-[var(--gr-ink-1)] tabular-nums">
                  约 {preview.estimatedWeeks} 周
                </dd>
              </div>
            </dl>

            {preview.stages.length > 0 && (
              <div className="space-y-2">
                <div className="flex items-center justify-between text-[13px] font-medium text-[var(--gr-ink-3)]">
                  <span>分阶段章节与预计工时</span>
                  <span className="tabular-nums">共 {preview.stages.length} 个阶段</span>
                </div>
                <ol className="divide-y divide-[var(--gr-border)]">
                  {preview.stages.map((stage, index) => (
                    <li key={stage.id} className="py-3 first:pt-1 last:pb-1">
                      <div className="flex flex-wrap items-baseline justify-between gap-2">
                        <div className="flex items-baseline gap-2.5">
                          <span className="font-mono text-[13px] text-[var(--gr-ink-3)] tabular-nums">
                            {String(index + 1).padStart(2, '0')}
                          </span>
                          <span className="text-[14.5px] font-medium text-[var(--gr-ink-1)]">
                            {stage.title}
                          </span>
                          <span className="text-[13px] text-[var(--gr-ink-3)] tabular-nums">
                            {stage.episodeRange
                              ? stage.episodeRange
                              : `${stage.episodeCount} 集`}
                          </span>
                        </div>
                        <span className="font-mono text-[13.5px] font-medium text-[var(--gr-ink-2)] tabular-nums">
                          {stage.calibratedMinutes} 分钟
                        </span>
                      </div>
                      {stage.tasks.length > 0 && (
                        <p className="mt-1 pl-7 text-[13.5px] leading-[1.6] text-[var(--gr-ink-2)]">
                          {stage.tasks
                            .slice(0, 3)
                            .map((task) => task.title)
                            .join(' · ')}
                        </p>
                      )}
                    </li>
                  ))}
                </ol>
              </div>
            )}

            {createdGoal ? (
              <div
                role="status"
                data-testid="bilibili-goal-created"
                className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--gr-r-control)] border border-[var(--gr-emerald-border)] bg-[var(--gr-emerald-soft)] px-4 py-3 text-[14px] text-[var(--gr-ink-1)]"
              >
                <div className="flex items-center gap-2.5">
                  <CheckCircle2
                    className="h-4 w-4 shrink-0 text-[var(--gr-emerald)]"
                    strokeWidth={1.5}
                    aria-hidden="true"
                  />
                  <span>
                    已生成正式学习目标「{createdGoal.title}」，各阶段任务已同步至工作台。
                  </span>
                </div>
                <span className="font-mono text-[13px] font-medium text-[var(--gr-emerald)] tabular-nums">
                  已入库
                </span>
              </div>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <p className="text-[13.5px] text-[var(--gr-ink-3)]">
                  按每周 {preview.weeklyAvailableMinutes} 分钟自动排布阶段任务，生成后可随时微调。
                </p>
                <button
                  type="button"
                  disabled={creatingGoal || parsing}
                  onClick={handleCreateGoal}
                  className={cn(
                    'inline-flex h-10 cursor-pointer items-center gap-2 rounded-[var(--gr-r-control)] px-4 text-[14.5px] font-medium transition-colors',
                    creatingGoal || parsing
                      ? 'cursor-not-allowed border border-[var(--gr-border)] bg-[var(--bg-elevated)] text-[var(--gr-ink-2)]'
                      : 'bg-[var(--gr-cta-bg)] text-[var(--gr-cta-fg)] hover:bg-[var(--gr-cta-bg-hover)]',
                  )}
                >
                  {creatingGoal ? (
                    <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.5} aria-hidden="true" />
                  ) : (
                    <CheckCircle2 className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
                  )}
                  <span>{creatingGoal ? '正在生成目标…' : '一键生成正式学习目标'}</span>
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </article>
  );
}
