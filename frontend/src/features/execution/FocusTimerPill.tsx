import { useEffect, useRef, useState, type JSX } from 'react';
import { Check, Pause, Play, RotateCcw, X } from 'lucide-react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { cn } from '../../lib/utils';
import { emitDataMutated } from '../../shared/events/dataBus';
import { GR_REDUCED_FADE, GR_SPRINGS } from '../../shared/motion/motionTokens';
import { useXRay } from '../../shared/xray/XRayContext';
import { useThemeMode } from '../../theme';

export interface FocusTimerSession {
  taskId: string;
  taskTitle: string;
  stepTitle: string;
  durationSeconds?: number; // 默认 300（5 分钟）
}

export interface FocusTimerPillProps {
  session: FocusTimerSession | null;
  onDismiss: () => void;
  onCompleteAndLog: (taskId: string, elapsedMinutes: number, note: string) => Promise<void> | void;
  /** 嵌入 BottomDockStack 时取消自身 fixed 定位，由底座统一排布 */
  embedded?: boolean;
}

const DEFAULT_DURATION_SECONDS = 300;
const RING_RADIUS = 8.5;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

function formatClock(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

interface FocusTimerPillCardProps {
  session: FocusTimerSession;
  onDismiss: () => void;
  onCompleteAndLog: (taskId: string, elapsedMinutes: number, note: string) => Promise<void> | void;
  embedded?: boolean;
}

function FocusTimerPillCard({
  session,
  onDismiss,
  onCompleteAndLog,
  embedded = false,
}: FocusTimerPillCardProps): JSX.Element {
  const reduced = Boolean(useReducedMotion());
  const { dark } = useThemeMode();
  const { xrayEnabled } = useXRay();
  const totalSeconds = Math.max(
    1,
    Math.round(session.durationSeconds ?? DEFAULT_DURATION_SECONDS),
  );

  const [remainingSeconds, setRemainingSeconds] = useState<number>(totalSeconds);
  const [paused, setPaused] = useState<boolean>(false);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    setRemainingSeconds(totalSeconds);
    setPaused(false);
    setSubmitting(false);
  }, [session, totalSeconds]);

  const isFinished = remainingSeconds <= 0;

  useEffect(() => {
    if (paused || isFinished) return;
    const timerId = window.setInterval(() => {
      setRemainingSeconds((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => {
      window.clearInterval(timerId);
    };
  }, [paused, isFinished]);

  const elapsedSeconds = Math.max(0, totalSeconds - remainingSeconds);
  const progressRatio = Math.min(1, Math.max(0, elapsedSeconds / totalSeconds));
  const strokeDashoffset = RING_CIRCUMFERENCE * (1 - progressRatio);
  const plannedMinutes = Math.max(1, Math.ceil(totalSeconds / 60));

  const accentInk = isFinished ? 'var(--gr-success)' : 'var(--gr-accent)';

  const handleCompleteAndLog = async () => {
    if (submitting) return;
    const elapsedMinutes = Math.max(1, Math.ceil(elapsedSeconds / 60));
    const note = `微步专注：${session.stepTitle}`;
    setSubmitting(true);
    try {
      await onCompleteAndLog(session.taskId, elapsedMinutes, note);
      emitDataMutated('focus-timer-complete', session.taskId);
      if (mountedRef.current) {
        onDismiss();
      }
    } finally {
      if (mountedRef.current) {
        setSubmitting(false);
      }
    }
  };

  const handleRestart = () => {
    setRemainingSeconds(totalSeconds);
    setPaused(false);
  };

  return (
    <motion.aside
      aria-label="5 分钟零阻力呼吸倒计时"
      data-timer-theme={dark ? 'dark' : 'light'}
      initial={reduced ? { opacity: 0 } : { opacity: 0, y: 18, scale: 0.96 }}
      animate={reduced ? { opacity: 1 } : { opacity: 1, y: 0, scale: 1 }}
      exit={reduced ? { opacity: 0 } : { opacity: 0, y: 14, scale: 0.97 }}
      transition={reduced ? GR_REDUCED_FADE : GR_SPRINGS.popover}
      className={cn(
        'gr-glass-float overflow-hidden rounded-[var(--gr-r-dialog)] text-[var(--gr-text)] transition-[bottom] duration-200',
        embedded
          ? 'relative w-auto max-w-full'
          : cn(
              'fixed left-1/2 z-30 w-auto max-w-[calc(100vw-24px)] -translate-x-1/2',
              xrayEnabled ? 'bottom-16' : 'bottom-5',
            ),
      )}
    >
      <div className="flex min-h-[52px] items-center gap-3 px-4 py-2">
        {/* Progress ring + 7px soft breathing pulse dot */}
        <div
          className="relative flex h-[24px] w-[24px] shrink-0 items-center justify-center"
          aria-hidden="true"
        >
          <svg className="h-[24px] w-[24px] -rotate-90" viewBox="0 0 22 22">
            <circle
              cx="11"
              cy="11"
              r={RING_RADIUS}
              fill="none"
              stroke="var(--gr-border-strong)"
              strokeWidth="1.75"
            />
            <circle
              cx="11"
              cy="11"
              r={RING_RADIUS}
              fill="none"
              stroke={accentInk}
              strokeWidth="1.75"
              strokeLinecap="round"
              strokeDasharray={RING_CIRCUMFERENCE}
              strokeDashoffset={strokeDashoffset}
              style={{
                transition: reduced ? 'none' : 'stroke-dashoffset 0.35s linear',
              }}
            />
          </svg>
          {!paused && !isFinished && !reduced ? (
            <motion.span
              animate={{ scale: [0.9, 1.25, 0.9], opacity: [0.55, 1, 0.55] }}
              transition={{ duration: 2.8, repeat: Infinity, ease: 'easeInOut' }}
              className="absolute h-[7px] w-[7px] rounded-full"
              style={{ backgroundColor: accentInk }}
            />
          ) : (
            <span
              className="absolute h-[7px] w-[7px] rounded-full"
              style={{
                backgroundColor: paused ? 'var(--gr-text-muted)' : accentInk,
              }}
            />
          )}
        </div>

        {/* Countdown display + 1px hairline + single-line truncated micro-step title */}
        <span
          data-testid="focus-timer-clock"
          className="shrink-0 font-mono text-[16px] font-semibold leading-none tracking-[-0.02em] tabular-nums"
          style={{ color: isFinished ? 'var(--gr-success)' : 'var(--gr-text)' }}
        >
          {formatClock(remainingSeconds)}
        </span>

        <span aria-hidden="true" className="h-4 w-px shrink-0 bg-[var(--gr-border-strong)]" />

        <div className="flex min-w-0 items-center gap-2">
          <span className="max-w-[180px] truncate text-[13.5px] font-medium leading-tight text-[var(--gr-text)] sm:max-w-[210px]">
            {session.stepTitle}
          </span>
          {isFinished ? (
            <span
              role="status"
              className="shrink-0 whitespace-nowrap rounded-[6px] border px-2 py-0.5 text-[13px] font-medium"
              style={{
                backgroundColor: 'var(--gr-success-soft)',
                borderColor: 'var(--gr-success-border)',
                color: 'var(--gr-success)',
              }}
            >
              已完成 {plannedMinutes} 分钟起步
            </span>
          ) : paused ? (
            <span className="shrink-0 whitespace-nowrap text-[13px] text-[var(--gr-text-muted)]">
              已暂停
            </span>
          ) : null}
        </div>

        {/* Action controls (32px height, 8px radius, 13px labels) */}
        <div className="flex shrink-0 items-center gap-1.5 pl-1">
          {isFinished ? (
            <button
              type="button"
              onClick={handleRestart}
              disabled={submitting}
              aria-label="重新计时"
              className="inline-flex h-8 items-center gap-1 whitespace-nowrap rounded-[var(--gr-r-control)] border border-[var(--gr-border)] bg-[var(--bg-elevated)] px-2.5 text-[13px] font-medium text-[var(--gr-text)] transition-colors hover:border-[var(--gr-border-strong)] hover:bg-[var(--gr-surface-hover)] disabled:opacity-50"
            >
              <RotateCcw className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>重计</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setPaused((prev) => !prev)}
              disabled={submitting}
              className="inline-flex h-8 items-center gap-1 whitespace-nowrap rounded-[var(--gr-r-control)] border border-[var(--gr-border)] bg-[var(--bg-elevated)] px-2.5 text-[13px] font-medium text-[var(--gr-text)] transition-colors hover:border-[var(--gr-border-strong)] hover:bg-[var(--gr-surface-hover)] disabled:opacity-50"
            >
              {paused ? (
                <>
                  <Play className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>继续</span>
                </>
              ) : (
                <>
                  <Pause className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>暂停</span>
                </>
              )}
            </button>
          )}

          <button
            type="button"
            disabled={submitting}
            onClick={() => void handleCompleteAndLog()}
            className="inline-flex h-8 items-center gap-1 whitespace-nowrap rounded-[var(--gr-r-control)] px-3 text-[13px] font-semibold transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60"
            style={{
              backgroundColor: 'var(--gr-cta-bg)',
              color: 'var(--gr-cta-fg)',
            }}
          >
            <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>{submitting ? '记录中…' : '完成并记录'}</span>
          </button>

          <button
            type="button"
            onClick={onDismiss}
            aria-label="关闭专注倒计时"
            className="inline-flex h-8 w-8 items-center justify-center rounded-[var(--gr-r-control)] text-[var(--gr-text-secondary)] transition-colors hover:bg-[var(--gr-surface-hover)] hover:text-[var(--gr-text)]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Ultra-thin 2px bottom edge progress bar */}
      <div aria-hidden="true" className="h-[2px] w-full bg-[var(--gr-border)]">
        <div
          className="h-full"
          style={{
            width: `${Math.round(progressRatio * 100)}%`,
            backgroundColor: accentInk,
            transition: reduced ? 'none' : 'width 0.35s linear',
          }}
        />
      </div>
    </motion.aside>
  );
}

export function FocusTimerPill({
  session,
  onDismiss,
  onCompleteAndLog,
  embedded = false,
}: FocusTimerPillProps): JSX.Element | null {
  return (
    <AnimatePresence>
      {session ? (
        <FocusTimerPillCard
          key="focus-timer-pill"
          session={session}
          onDismiss={onDismiss}
          onCompleteAndLog={onCompleteAndLog}
          embedded={embedded}
        />
      ) : null}
    </AnimatePresence>
  );
}
