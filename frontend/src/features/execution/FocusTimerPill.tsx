import { useEffect, useRef, useState, type JSX } from 'react';
import { Check, Pause, Play, RotateCcw, X } from 'lucide-react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { cn } from '../../lib/utils';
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
}

function FocusTimerPillCard({
  session,
  onDismiss,
  onCompleteAndLog,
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

  const accentInk = isFinished
    ? dark
      ? '#34D399'
      : '#059669'
    : dark
      ? '#EDEDED'
      : '#171717';

  const handleCompleteAndLog = async () => {
    if (submitting) return;
    const elapsedMinutes = Math.max(1, Math.ceil(elapsedSeconds / 60));
    const note = `微步专注：${session.stepTitle}`;
    setSubmitting(true);
    try {
      await onCompleteAndLog(session.taskId, elapsedMinutes, note);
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
        'fixed left-1/2 z-[55] w-auto max-w-[calc(100vw-24px)] -translate-x-1/2 overflow-hidden rounded-[16px] transition-[bottom] duration-200',
        xrayEnabled ? 'bottom-16' : 'bottom-5',
        dark ? 'text-[#F4F5F6]' : 'text-[#171717]',
      )}
      style={
        dark
          ? {
              backgroundColor: 'rgba(14, 16, 20, 0.90)',
              border: '1px solid rgba(255, 255, 255, 0.12)',
              backdropFilter: 'blur(16px) saturate(150%)',
              WebkitBackdropFilter: 'blur(16px) saturate(150%)',
              boxShadow:
                'inset 0 1px 0 rgba(255, 255, 255, 0.1), 0 14px 36px -8px rgba(0, 0, 0, 0.52)',
            }
          : {
              backgroundColor: 'rgba(255, 255, 255, 0.94)',
              border: '1px solid rgba(0, 0, 0, 0.09)',
              backdropFilter: 'blur(16px) saturate(150%)',
              WebkitBackdropFilter: 'blur(16px) saturate(150%)',
              boxShadow: '0 8px 24px rgba(0, 0, 0, 0.08)',
            }
      }
    >
      <div className="flex min-h-[48px] items-center gap-2.5 px-3.5 py-2">
        {/* Progress ring + 7px soft breathing pulse dot */}
        <div
          className="relative flex h-[22px] w-[22px] shrink-0 items-center justify-center"
          aria-hidden="true"
        >
          <svg className="h-[22px] w-[22px] -rotate-90" viewBox="0 0 22 22">
            <circle
              cx="11"
              cy="11"
              r={RING_RADIUS}
              fill="none"
              stroke={dark ? 'rgba(255, 255, 255, 0.12)' : 'rgba(0, 0, 0, 0.1)'}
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
                backgroundColor: paused
                  ? dark
                    ? '#686E78'
                    : '#9CA3AF'
                  : accentInk,
              }}
            />
          )}
        </div>

        {/* Countdown display + 1px hairline + single-line truncated micro-step title */}
        <span
          data-testid="focus-timer-clock"
          className="shrink-0 font-mono text-[15.5px] font-semibold leading-none tracking-[-0.02em] tabular-nums"
          style={{ color: isFinished ? accentInk : undefined }}
        >
          {formatClock(remainingSeconds)}
        </span>

        <span
          aria-hidden="true"
          className={cn('h-4 w-px shrink-0', dark ? 'bg-white/12' : 'bg-black/10')}
        />

        <div className="flex min-w-0 items-center gap-2">
          <span className="max-w-[180px] truncate text-[13px] font-medium leading-tight sm:max-w-[210px]">
            {session.stepTitle}
          </span>
          {isFinished ? (
            <span
              role="status"
              className={cn(
                'shrink-0 whitespace-nowrap rounded-[6px] px-1.5 py-0.5 text-[11px] font-medium',
                dark
                  ? 'bg-emerald-500/15 text-[#6EE7B7]'
                  : 'bg-emerald-600/10 text-[#059669]',
              )}
            >
              已完成 {plannedMinutes} 分钟起步
            </span>
          ) : paused ? (
            <span
              className={cn(
                'shrink-0 whitespace-nowrap text-[11px]',
                dark ? 'text-[#9BA1AA]' : 'text-[#6B7280]',
              )}
            >
              已暂停
            </span>
          ) : null}
        </div>

        {/* Action controls (32px height, 8px radius) */}
        <div className="flex shrink-0 items-center gap-1.5 pl-1">
          {isFinished ? (
            <button
              type="button"
              onClick={handleRestart}
              disabled={submitting}
              aria-label="重新计时"
              className={cn(
                'inline-flex h-8 items-center gap-1 whitespace-nowrap rounded-[8px] border px-2.5 text-[12px] font-medium transition-colors disabled:opacity-50',
                dark
                  ? 'border-white/12 bg-white/6 text-[#E5E7EB] hover:bg-white/12 hover:text-white'
                  : 'border-black/10 bg-black/[0.03] text-[#171717] hover:bg-black/[0.07]',
              )}
            >
              <RotateCcw className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>重计</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setPaused((prev) => !prev)}
              disabled={submitting}
              className={cn(
                'inline-flex h-8 items-center gap-1 whitespace-nowrap rounded-[8px] border px-2.5 text-[12px] font-medium transition-colors disabled:opacity-50',
                dark
                  ? 'border-white/12 bg-white/6 text-[#E5E7EB] hover:bg-white/12 hover:text-white'
                  : 'border-black/10 bg-black/[0.03] text-[#171717] hover:bg-black/[0.07]',
              )}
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
            className={cn(
              'inline-flex h-8 items-center gap-1 whitespace-nowrap rounded-[8px] px-3 text-[12px] font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-60',
              dark
                ? 'bg-[#EDEDED] text-[#08090A] hover:bg-white'
                : 'bg-[#171717] text-white hover:bg-[#262626]',
            )}
          >
            <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>{submitting ? '记录中…' : '完成并记录'}</span>
          </button>

          <button
            type="button"
            onClick={onDismiss}
            aria-label="关闭专注倒计时"
            className={cn(
              'inline-flex h-8 w-8 items-center justify-center rounded-[8px] transition-colors',
              dark
                ? 'text-[#9BA1AA] hover:bg-white/10 hover:text-white'
                : 'text-[#6B7280] hover:bg-black/[0.06] hover:text-[#171717]',
            )}
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Ultra-thin 2px bottom edge progress bar */}
      <div
        aria-hidden="true"
        className={cn('h-[2px] w-full', dark ? 'bg-white/8' : 'bg-black/[0.06]')}
      >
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
}: FocusTimerPillProps): JSX.Element | null {
  return (
    <AnimatePresence>
      {session ? (
        <FocusTimerPillCard
          key="focus-timer-pill"
          session={session}
          onDismiss={onDismiss}
          onCompleteAndLog={onCompleteAndLog}
        />
      ) : null}
    </AnimatePresence>
  );
}
