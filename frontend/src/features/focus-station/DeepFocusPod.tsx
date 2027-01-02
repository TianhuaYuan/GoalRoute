import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from 'react';
import confetti from 'canvas-confetti';
import dayjs from 'dayjs';
import {
  Check,
  CheckCircle2,
  Clock,
  CloudRain,
  History,
  ListChecks,
  Minus,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Volume2,
  VolumeX,
  Waves,
  X,
} from 'lucide-react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { cn } from '../../lib/utils';
import { recordFocusExecutionLog } from './api';
import { createFocusAudioEngine, type FocusAmbientAudioEngine } from './audioEngine';
import './focusStation.css';
import type {
  AmbientSoundKind,
  DeepFocusPodProps,
  FocusMicroStep,
  FocusPresetMinutes,
  FocusSessionRecord,
  FocusThemeMode,
} from './types';

type TimerStatus = 'idle' | 'running' | 'paused' | 'completed';
type BreathPhase = 'inhale' | 'exhale';

interface PresetOption {
  minutes: FocusPresetMinutes;
  shortLabel: string;
  caption: string;
}

interface SoundOption {
  kind: AmbientSoundKind;
  label: string;
}

const PRESET_OPTIONS: readonly PresetOption[] = [
  { minutes: 5, shortLabel: '5 分钟起步', caption: '轻启动，打破拖延' },
  { minutes: 25, shortLabel: '25 分钟番茄', caption: '稳定推进核心步骤' },
  { minutes: 45, shortLabel: '45 分钟心流', caption: '深度攻坚复杂任务' },
];

const SOUND_OPTIONS: readonly SoundOption[] = [
  { kind: 'off', label: '静音' },
  { kind: 'rain', label: '细雨' },
  { kind: 'white', label: '柔白噪' },
];

const MOOD_TAGS: readonly string[] = ['很顺畅', '平静专注', '渐入佳境', '略有疲惫'];

const FRICTION_TAGS: readonly string[] = [
  '几乎无阻力',
  '起步偏难',
  '中途被打断',
  '信息待补全',
];

const DEFAULT_TASK_ID = 'task-focus-core-01';
const DEFAULT_TASK_TITLE = '梳理关键路径并完成第一版核心实现';
const DEFAULT_GOAL_TITLE = 'Q2 产品核心体验打磨';

export const DEFAULT_FOCUS_MICRO_STEPS: readonly FocusMicroStep[] = [
  {
    id: 'fs-step-1',
    title: '清理桌面与消息通知，明确本轮唯一产出',
    estimatedMinutes: 3,
    done: true,
  },
  {
    id: 'fs-step-2',
    title: '先搭通主干流程，写出第一版可验证结果',
    estimatedMinutes: 12,
    done: false,
  },
  {
    id: 'fs-step-3',
    title: '补齐边界状态与细节打磨，自查交互流畅度',
    estimatedMinutes: 7,
    done: false,
  },
  {
    id: 'fs-step-4',
    title: '记下 1 句真实复盘，为下一轮留好衔接点',
    estimatedMinutes: 3,
    done: false,
  },
];

const RING_SIZE = 244;
const RING_STROKE_WIDTH = 5.5;
const RING_RADIUS = (RING_SIZE - RING_STROKE_WIDTH * 2 - 16) / 2;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

const DIGIT_SPRING = {
  type: 'spring' as const,
  stiffness: 280,
  damping: 26,
  mass: 0.45,
};

const SEGMENT_SPRING = {
  type: 'spring' as const,
  bounce: 0.16,
  duration: 0.34,
};

function isJsdomEnvironment(): boolean {
  return (
    typeof navigator !== 'undefined' &&
    typeof navigator.userAgent === 'string' &&
    navigator.userAgent.includes('jsdom')
  );
}

function readHostThemeMode(): FocusThemeMode {
  if (typeof document === 'undefined') {
    return 'dark';
  }
  const root = document.documentElement;
  if (root.dataset.theme === 'light' || root.classList.contains('light')) {
    return 'light';
  }
  return 'dark';
}

function formatCountdown(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function formatSessionTime(iso: string): string {
  const parsed = dayjs(iso);
  if (!parsed.isValid()) {
    return '刚刚';
  }
  if (parsed.isSame(dayjs(), 'day')) {
    return parsed.format('HH:mm');
  }
  return parsed.format('MM/DD HH:mm');
}

function triggerRestrainedConfetti(theme: FocusThemeMode, reducedMotion: boolean): void {
  if (reducedMotion || isJsdomEnvironment() || typeof window === 'undefined') {
    return;
  }
  const palette =
    theme === 'light'
      ? ['#171717', '#3B745A', '#976E2C', '#6E7A88', '#A6A49E']
      : ['#EDEDED', '#7FA995', '#CBA76E', '#8E99A8', '#B6B4AE'];

  try {
    void confetti({
      particleCount: 40,
      spread: 56,
      startVelocity: 26,
      gravity: 0.85,
      ticks: 150,
      scalar: 0.84,
      origin: { y: 0.58 },
      colors: palette,
      disableForReducedMotion: true,
    });
  } catch {
    // Ignore canvas unavailability in constrained browsers.
  }
}

interface SlidingDigitProps {
  char: string;
  animate: boolean;
}

function SlidingDigit({ char, animate }: SlidingDigitProps) {
  if (char === ':') {
    return (
      <span className="inline-flex w-[0.38em] justify-center opacity-55" aria-hidden="true">
        :
      </span>
    );
  }

  if (!animate) {
    return (
      <span className="inline-flex w-[0.64em] justify-center" aria-hidden="true">
        {char}
      </span>
    );
  }

  return (
    <span
      className="relative inline-flex h-[1.08em] w-[0.64em] items-center justify-center overflow-hidden"
      aria-hidden="true"
    >
      <AnimatePresence mode="popLayout" initial={false}>
        <motion.span
          key={char}
          initial={{ y: '44%', opacity: 0 }}
          animate={{ y: '0%', opacity: 1 }}
          exit={{ y: '-44%', opacity: 0 }}
          transition={DIGIT_SPRING}
          className="inline-block will-change-transform"
        >
          {char}
        </motion.span>
      </AnimatePresence>
    </span>
  );
}

function renderSoundIcon(kind: AmbientSoundKind) {
  if (kind === 'rain') {
    return <CloudRain className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />;
  }
  if (kind === 'white') {
    return <Waves className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />;
  }
  return <VolumeX className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />;
}

export function DeepFocusPod({
  taskId = DEFAULT_TASK_ID,
  taskTitle = DEFAULT_TASK_TITLE,
  goalTitle = DEFAULT_GOAL_TITLE,
  initialSteps,
  theme,
  onSessionLogged,
  recentSessions = [],
}: DeepFocusPodProps) {
  const prefersReducedMotion = Boolean(useReducedMotion());
  const isJsdom = useMemo(() => isJsdomEnvironment(), []);
  const shouldAnimateDigits = !prefersReducedMotion && !isJsdom;

  const instanceId = useId();
  const presetPillId = `${instanceId}-preset-pill`;
  const soundPillId = `${instanceId}-sound-pill`;
  const modalTitleId = `${instanceId}-settle-title`;
  const volumeSliderId = `${instanceId}-volume-slider`;
  const newStepInputId = `${instanceId}-new-step-input`;
  const actualMinutesInputId = `${instanceId}-actual-minutes`;
  const noteTextareaId = `${instanceId}-settle-note`;

  // Resolve active visual theme while safely supporting both standalone and nested usage.
  const [hostTheme, setHostTheme] = useState<FocusThemeMode>(() => readHostThemeMode());
  useEffect(() => {
    if (theme || typeof document === 'undefined' || typeof MutationObserver === 'undefined') {
      return;
    }
    const update = () => setHostTheme(readHostThemeMode());
    update();
    const observer = new MutationObserver(update);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['class', 'data-theme'],
    });
    return () => observer.disconnect();
  }, [theme]);
  const resolvedTheme: FocusThemeMode = theme ?? hostTheme;

  // Timer state
  const [presetMinutes, setPresetMinutes] = useState<FocusPresetMinutes>(25);
  const [remainingSeconds, setRemainingSeconds] = useState<number>(25 * 60);
  const [timerStatus, setTimerStatus] = useState<TimerStatus>('idle');
  const [breathPhase, setBreathPhase] = useState<BreathPhase>('inhale');

  // Ambient sound state + Web Audio engine
  const [ambientSound, setAmbientSound] = useState<AmbientSoundKind>('off');
  const [ambientVolume, setAmbientVolume] = useState<number>(42);
  const audioEngineRef = useRef<FocusAmbientAudioEngine | null>(null);
  const volumeRatioRef = useRef<number>(0.42);

  useEffect(() => {
    const engine = createFocusAudioEngine({ initialVolume: volumeRatioRef.current });
    audioEngineRef.current = engine;
    return () => {
      engine.dispose();
      audioEngineRef.current = null;
    };
  }, []);

  // Micro-steps checklist state
  const [steps, setSteps] = useState<FocusMicroStep[]>(() =>
    initialSteps && initialSteps.length > 0
      ? initialSteps.map((step) => ({ ...step }))
      : DEFAULT_FOCUS_MICRO_STEPS.map((step) => ({ ...step })),
  );
  const [newStepTitle, setNewStepTitle] = useState<string>('');

  useEffect(() => {
    if (initialSteps && initialSteps.length > 0) {
      setSteps(initialSteps.map((step) => ({ ...step })));
    }
  }, [initialSteps]);

  // Settlement modal state
  const [settlementOpen, setSettlementOpen] = useState<boolean>(false);
  const [actualMinutes, setActualMinutes] = useState<number>(1);
  const [moodTag, setMoodTag] = useState<string>('平静专注');
  const [frictionTag, setFrictionTag] = useState<string>('几乎无阻力');
  const [note, setNote] = useState<string>('');
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  // Recent logged sessions & subtle inline confirmation banner
  const [localSessions, setLocalSessions] = useState<FocusSessionRecord[]>([]);
  const [loggedBanner, setLoggedBanner] = useState<string | null>(null);

  const totalSeconds = presetMinutes * 60;
  const elapsedSeconds = Math.max(0, totalSeconds - remainingSeconds);
  const progressRatio = totalSeconds > 0 ? Math.min(1, Math.max(0, elapsedSeconds / totalSeconds)) : 0;
  const dashOffset = RING_CIRCUMFERENCE * (1 - progressRatio);
  const formattedTime = formatCountdown(remainingSeconds);

  const completedStepCount = useMemo(() => steps.filter((step) => step.done).length, [steps]);
  const totalStepCount = steps.length;
  const stepProgressPercent =
    totalStepCount > 0 ? Math.round((completedStepCount / totalStepCount) * 100) : 0;

  const mergedRecentSessions = useMemo(() => {
    const seen = new Set<string>();
    const combined: FocusSessionRecord[] = [];
    for (const item of [...localSessions, ...recentSessions]) {
      if (!seen.has(item.id)) {
        seen.add(item.id);
        combined.push(item);
      }
    }
    return combined.slice(0, 3);
  }, [localSessions, recentSessions]);

  const openSettlementModal = useCallback(
    (overrideElapsedSeconds?: number) => {
      const effectiveElapsed = overrideElapsedSeconds ?? elapsedSeconds;
      const suggestedMinutes =
        effectiveElapsed >= totalSeconds
          ? presetMinutes
          : Math.max(1, Math.round(effectiveElapsed / 60));

      setActualMinutes(suggestedMinutes);
      setMoodTag('平静专注');
      setFrictionTag('几乎无阻力');
      setNote('');
      setSubmitError(null);
      setSettlementOpen(true);
    },
    [elapsedSeconds, presetMinutes, totalSeconds],
  );

  // Countdown tick loop
  useEffect(() => {
    if (timerStatus !== 'running') {
      return;
    }
    const timerId = window.setInterval(() => {
      setRemainingSeconds((prev) => {
        if (prev <= 1) {
          setTimerStatus('completed');
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(timerId);
  }, [timerStatus]);

  // Auto-open settlement modal when countdown reaches zero naturally
  useEffect(() => {
    if (timerStatus === 'completed' && remainingSeconds === 0) {
      openSettlementModal(totalSeconds);
    }
  }, [timerStatus, remainingSeconds, totalSeconds, openSettlementModal]);

  // Gentle inhale/exhale pacing cue synced with 6.4s CSS breath halo (3.2s per half-cycle)
  useEffect(() => {
    if (timerStatus !== 'running') {
      setBreathPhase('inhale');
      return;
    }
    const phaseTimer = window.setInterval(() => {
      setBreathPhase((prev) => (prev === 'inhale' ? 'exhale' : 'inhale'));
    }, 3200);
    return () => window.clearInterval(phaseTimer);
  }, [timerStatus]);

  // Escape key closes settlement modal
  useEffect(() => {
    if (!settlementOpen) {
      return;
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !submitting) {
        setSettlementOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [settlementOpen, submitting]);

  // Auto-clear subtle success feedback after 5 seconds
  useEffect(() => {
    if (!loggedBanner) {
      return;
    }
    const clearTimer = window.setTimeout(() => setLoggedBanner(null), 5000);
    return () => window.clearTimeout(clearTimer);
  }, [loggedBanner]);

  const handleSelectPreset = (minutes: FocusPresetMinutes) => {
    setPresetMinutes(minutes);
    setRemainingSeconds(minutes * 60);
    setTimerStatus('idle');
    setLoggedBanner(null);
  };

  const handleTogglePlayPause = () => {
    if (timerStatus === 'running') {
      setTimerStatus('paused');
      return;
    }
    if (remainingSeconds <= 0) {
      setRemainingSeconds(presetMinutes * 60);
    }
    setTimerStatus('running');
    setLoggedBanner(null);
  };

  const handleResetTimer = () => {
    setTimerStatus('idle');
    setRemainingSeconds(presetMinutes * 60);
  };

  const handleFinishEarlyClick = () => {
    if (timerStatus === 'running') {
      setTimerStatus('paused');
    }
    openSettlementModal(elapsedSeconds);
  };

  const handleSelectSound = (nextKind: AmbientSoundKind) => {
    setAmbientSound(nextKind);
    audioEngineRef.current?.setSound(nextKind);
  };

  const handleVolumeChange = (nextPercent: number) => {
    const safePercent = Math.min(100, Math.max(0, Math.round(nextPercent)));
    const ratio = safePercent / 100;
    volumeRatioRef.current = ratio;
    setAmbientVolume(safePercent);
    audioEngineRef.current?.setVolume(ratio);
  };

  const handleToggleStep = (stepId: string) => {
    setSteps((prev) =>
      prev.map((step) => (step.id === stepId ? { ...step, done: !step.done } : step)),
    );
  };

  const handleAddStep = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmed = newStepTitle.trim();
    if (!trimmed) {
      return;
    }
    const nextStep: FocusMicroStep = {
      id: `fs-step-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      title: trimmed,
      estimatedMinutes: 5,
      done: false,
    };
    setSteps((prev) => [...prev, nextStep]);
    setNewStepTitle('');
  };

  const adjustActualMinutes = (delta: number) => {
    setActualMinutes((prev) => Math.min(240, Math.max(1, prev + delta)));
  };

  const handleConfirmLog = async () => {
    if (submitting) {
      return;
    }
    const safeMinutes = Math.min(240, Math.max(1, Math.round(actualMinutes || 1)));
    setSubmitting(true);
    setSubmitError(null);

    try {
      const saved = await recordFocusExecutionLog({
        taskId,
        taskTitle,
        goalTitle,
        presetMinutes,
        actualMinutes: safeMinutes,
        moodTag,
        frictionTag,
        completedStepCount,
        totalStepCount,
        note: note.trim() ? note.trim() : undefined,
      });

      setLocalSessions((prev) => [saved, ...prev]);
      onSessionLogged?.(saved);
      setSettlementOpen(false);
      setTimerStatus('idle');
      setRemainingSeconds(presetMinutes * 60);
      setLoggedBanner(
        `已入账 · 本轮专注 ${saved.actualMinutes} 分钟（${saved.moodTag}），已同步至成长轨迹`,
      );
      triggerRestrainedConfetti(resolvedTheme, prefersReducedMotion);
    } catch {
      setSubmitError('入账暂时未成功，请稍后再试一次。');
    } finally {
      setSubmitting(false);
    }
  };

  const activePresetMeta =
    PRESET_OPTIONS.find((item) => item.minutes === presetMinutes) ?? PRESET_OPTIONS[1];

  const ringSubtitle =
    timerStatus === 'running'
      ? breathPhase === 'inhale'
        ? '缓缓吸气 · 回到当下'
        : '轻轻呼气 · 保持节奏'
      : timerStatus === 'paused'
        ? '已暂停 · 喝口水再继续'
        : timerStatus === 'completed'
          ? '本轮专注已完成'
          : activePresetMeta.caption;

  const primaryActionLabel =
    timerStatus === 'running'
      ? '暂停专注'
      : timerStatus === 'paused'
        ? '继续专注'
        : '开始专注';

  return (
    <section
      className="fs-root w-full"
      data-fs-theme={resolvedTheme}
      aria-label="沉浸式心流专注舱"
    >
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1.38fr)_minmax(0,1fr)]">
        {/* 左侧主舱：极简呼吸进度环 + 三档分段 + 单行环境音控制条 */}
        <div className="fs-card flex flex-col justify-between rounded-2xl p-6 sm:p-7">
          {/* 顶部当前目标与三档分段滑块 */}
          <div className="flex flex-col items-center gap-4 text-center">
            <div className="w-full space-y-1">
              <p className="truncate text-xs text-[var(--fs-text-muted)]">{goalTitle}</p>
              <h2 className="truncate text-[17px] font-semibold tracking-tight text-[var(--fs-text)]">
                {taskTitle}
              </h2>
            </div>

            {/* 三档时长分段切换器（共享 layoutId 弹簧底片） */}
            <div
              role="radiogroup"
              aria-label="专注时长档位"
              className="inline-flex h-10 w-full max-w-[360px] items-center rounded-xl border border-[var(--fs-border)] bg-[var(--fs-surface-subtle)] p-1"
            >
              {PRESET_OPTIONS.map((option) => {
                const active = presetMinutes === option.minutes;
                return (
                  <button
                    key={option.minutes}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => handleSelectPreset(option.minutes)}
                    className={cn(
                      'relative flex h-8 flex-1 cursor-pointer items-center justify-center rounded-lg px-2 text-[13px] font-medium transition-colors',
                      active
                        ? 'text-[var(--fs-text)]'
                        : 'text-[var(--fs-text-secondary)] hover:text-[var(--fs-text)]',
                    )}
                  >
                    {active ? (
                      <motion.span
                        layoutId={presetPillId}
                        transition={prefersReducedMotion ? { duration: 0 } : SEGMENT_SPRING}
                        className="absolute inset-0 rounded-lg border border-[var(--fs-border)] bg-[var(--fs-surface)]"
                        aria-hidden="true"
                      />
                    ) : null}
                    <span className="relative z-10 whitespace-nowrap">{option.shortLabel}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 中央呼吸进度环 */}
          <div className="my-7 flex flex-col items-center justify-center">
            <div className="relative flex h-[244px] w-[244px] items-center justify-center">
              <svg
                width={RING_SIZE}
                height={RING_SIZE}
                viewBox={`0 0 ${RING_SIZE} ${RING_SIZE}`}
                className="overflow-visible"
                aria-hidden="true"
              >
                {/* 外侧慢速呼吸引导环（仅运行态微脉动，无霓虹光晕） */}
                <circle
                  cx={RING_SIZE / 2}
                  cy={RING_SIZE / 2}
                  r={RING_RADIUS + 8}
                  fill="none"
                  stroke="var(--fs-ring-halo)"
                  strokeWidth={timerStatus === 'running' ? 6 : 2}
                  className={cn(
                    'transition-[stroke-width,opacity] duration-500',
                    timerStatus === 'running' ? 'fs-breath-halo opacity-100' : 'opacity-45',
                  )}
                />

                {/* 极淡底轨 */}
                <circle
                  cx={RING_SIZE / 2}
                  cy={RING_SIZE / 2}
                  r={RING_RADIUS}
                  fill="none"
                  stroke="var(--fs-ring-track)"
                  strokeWidth={RING_STROKE_WIDTH}
                />

                {/* 进度弧线 */}
                <motion.circle
                  cx={RING_SIZE / 2}
                  cy={RING_SIZE / 2}
                  r={RING_RADIUS}
                  fill="none"
                  stroke="var(--fs-ring-stroke)"
                  strokeWidth={RING_STROKE_WIDTH}
                  strokeLinecap="round"
                  strokeDasharray={RING_CIRCUMFERENCE}
                  initial={false}
                  animate={{ strokeDashoffset: dashOffset }}
                  transition={
                    prefersReducedMotion
                      ? { duration: 0 }
                      : { duration: 0.45, ease: [0.22, 1, 0.36, 1] }
                  }
                  transform={`rotate(-90 ${RING_SIZE / 2} ${RING_SIZE / 2})`}
                />
              </svg>

              {/* 环内倒计时数字与单行呼吸引导语 */}
              <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-6 text-center">
                <div
                  role="timer"
                  aria-live="off"
                  aria-label={`剩余专注时间 ${formattedTime}`}
                  data-testid="focus-timer-display"
                  className="flex items-center justify-center text-[50px] leading-none font-semibold tracking-tight text-[var(--fs-text)] tabular-nums"
                >
                  {formattedTime.split('').map((char, index) => (
                    <SlidingDigit key={index} char={char} animate={shouldAnimateDigits} />
                  ))}
                </div>

                <p className="mt-3 min-h-[18px] text-[12.5px] text-[var(--fs-text-secondary)] transition-opacity duration-500">
                  {ringSubtitle}
                </p>

                <span className="mt-1.5 text-[11px] text-[var(--fs-text-muted)] tabular-nums">
                  {timerStatus === 'running'
                    ? `已专注 ${Math.floor(elapsedSeconds / 60)} 分 ${elapsedSeconds % 60} 秒`
                    : `本档 ${presetMinutes} 分钟`}
                </span>
              </div>
            </div>

            {/* 核心操作区：主 CTA + 重置 + 完成并入账 */}
            <div className="mt-6 flex flex-wrap items-center justify-center gap-2.5">
              <button
                type="button"
                onClick={handleTogglePlayPause}
                className="fs-btn-primary inline-flex h-10 min-w-[128px] cursor-pointer items-center justify-center gap-2 rounded-xl bg-[var(--fs-cta-bg)] px-5 text-[13.5px] font-medium text-[var(--fs-cta-fg)]"
              >
                {timerStatus === 'running' ? (
                  <Pause className="h-4 w-4 shrink-0" strokeWidth={1.8} aria-hidden="true" />
                ) : (
                  <Play className="h-4 w-4 shrink-0" strokeWidth={1.8} aria-hidden="true" />
                )}
                <span>{primaryActionLabel}</span>
              </button>

              <button
                type="button"
                onClick={handleResetTimer}
                disabled={timerStatus === 'idle' && remainingSeconds === totalSeconds}
                className="fs-btn-secondary inline-flex h-10 cursor-pointer items-center justify-center gap-1.5 rounded-xl px-3.5 text-[13px] font-medium"
              >
                <RotateCcw className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                <span>重置</span>
              </button>

              <button
                type="button"
                onClick={handleFinishEarlyClick}
                className="fs-btn-secondary inline-flex h-10 cursor-pointer items-center justify-center gap-1.5 rounded-xl px-4 text-[13px] font-medium"
              >
                <CheckCircle2 className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                <span>完成并入账</span>
              </button>
            </div>
          </div>

          {/* 底部单行轻量环境音控制条（以细横线分隔，无套娃框） */}
          <div className="border-t border-[var(--fs-border)] pt-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div
                role="group"
                aria-label="环境音选择"
                className="inline-flex items-center gap-1 rounded-lg bg-[var(--fs-surface-subtle)] p-1"
              >
                {SOUND_OPTIONS.map((item) => {
                  const selected = ambientSound === item.kind;
                  return (
                    <button
                      key={item.kind}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => handleSelectSound(item.kind)}
                      className={cn(
                        'relative inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-md px-2.5 text-xs font-medium transition-colors',
                        selected
                          ? 'text-[var(--fs-text)]'
                          : 'text-[var(--fs-text-secondary)] hover:text-[var(--fs-text)]',
                      )}
                    >
                      {selected ? (
                        <motion.span
                          layoutId={soundPillId}
                          transition={prefersReducedMotion ? { duration: 0 } : SEGMENT_SPRING}
                          className="absolute inset-0 rounded-md border border-[var(--fs-border)] bg-[var(--fs-surface)]"
                          aria-hidden="true"
                        />
                      ) : null}
                      <span className="relative z-10 inline-flex items-center gap-1.5">
                        {renderSoundIcon(item.kind)}
                        <span>{item.label}</span>
                      </span>
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center gap-2.5">
                <label
                  htmlFor={volumeSliderId}
                  className="inline-flex items-center gap-1.5 text-xs text-[var(--fs-text-muted)]"
                >
                  <Volume2 className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                  <span className="sr-only">环境音音量</span>
                </label>
                <input
                  id={volumeSliderId}
                  type="range"
                  min={0}
                  max={100}
                  step={1}
                  value={ambientVolume}
                  aria-label="环境音音量"
                  onChange={(event) => handleVolumeChange(Number(event.target.value))}
                  className={cn(
                    'fs-range w-24 sm:w-28',
                    ambientSound === 'off' ? 'opacity-50' : 'opacity-100',
                  )}
                />
                <span
                  data-testid="ambient-volume-percent"
                  className="w-8 text-right text-xs text-[var(--fs-text-secondary)] tabular-nums"
                >
                  {ambientVolume}%
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* 右侧辅助舱：当前任务微步勾选清单 + 近期入账轻记录 */}
        <div className="fs-card flex flex-col justify-between rounded-2xl p-6">
          <div>
            {/* 清单标题与 2px 细进度线 */}
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <ListChecks
                  className="h-4 w-4 shrink-0 text-[var(--fs-text-secondary)]"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                <h3 className="text-[15px] font-semibold text-[var(--fs-text)]">当前微步清单</h3>
              </div>
              <span
                data-testid="micro-steps-progress"
                className="text-xs text-[var(--fs-text-secondary)] tabular-nums"
              >
                已完成 {completedStepCount} / {totalStepCount} 步
              </span>
            </div>

            <div
              role="progressbar"
              aria-label="任务微步完成进度"
              aria-valuenow={stepProgressPercent}
              aria-valuemin={0}
              aria-valuemax={100}
              className="mt-3 h-[2px] w-full overflow-hidden rounded-full bg-[var(--fs-ring-track)]"
            >
              <motion.div
                className="h-full rounded-full bg-[var(--fs-sage)]"
                initial={false}
                animate={{ width: `${stepProgressPercent}%` }}
                transition={
                  prefersReducedMotion
                    ? { duration: 0 }
                    : { duration: 0.35, ease: [0.22, 1, 0.36, 1] }
                }
              />
            </div>

            {/* 扁平微步列表（零嵌套小卡片，细横线分隔） */}
            <ul className="mt-3 divide-y divide-[var(--fs-border)]" aria-label="任务微步列表">
              {steps.map((step) => (
                <li key={step.id}>
                  <button
                    type="button"
                    role="checkbox"
                    aria-checked={step.done}
                    onClick={() => handleToggleStep(step.id)}
                    className="group flex w-full cursor-pointer items-start gap-3 py-3 text-left transition-colors hover:text-[var(--fs-text)]"
                  >
                    <span
                      aria-hidden="true"
                      className={cn(
                        'mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-[5px] border transition-colors',
                        step.done
                          ? 'border-[var(--fs-sage)] bg-[var(--fs-sage)] text-[var(--fs-surface)]'
                          : 'border-[var(--fs-border-strong)] bg-transparent group-hover:border-[var(--fs-text-secondary)]',
                      )}
                    >
                      {step.done ? <Check className="h-3 w-3" strokeWidth={2.4} /> : null}
                    </span>

                    <span
                      className={cn(
                        'min-w-0 flex-1 text-[13.5px] leading-snug transition-colors',
                        step.done
                          ? 'text-[var(--fs-text-muted)] line-through'
                          : 'text-[var(--fs-text)]',
                      )}
                    >
                      {step.title}
                    </span>

                    <span className="shrink-0 pt-0.5 text-[11.5px] text-[var(--fs-text-muted)] tabular-nums">
                      约 {step.estimatedMinutes} 分
                    </span>
                  </button>
                </li>
              ))}
            </ul>

            {/* 轻量行内新增微步 */}
            <form
              onSubmit={handleAddStep}
              className="mt-2 flex items-center gap-2 border-t border-[var(--fs-border)] pt-3"
            >
              <label htmlFor={newStepInputId} className="sr-only">
                添加新微步
              </label>
              <input
                id={newStepInputId}
                type="text"
                value={newStepTitle}
                onChange={(event) => setNewStepTitle(event.target.value)}
                placeholder="补充一个小步骤，回车即添加…"
                maxLength={80}
                className="h-9 min-w-0 flex-1 rounded-lg border border-[var(--fs-border)] bg-[var(--fs-surface-subtle)] px-3 text-[13px] text-[var(--fs-text)] placeholder:text-[var(--fs-text-muted)] focus:border-[var(--fs-border-strong)]"
              />
              <button
                type="submit"
                disabled={!newStepTitle.trim()}
                aria-label="添加微步"
                className="fs-btn-secondary inline-flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-lg"
              >
                <Plus className="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
              </button>
            </form>
          </div>

          {/* 底部轻量入账反馈与近期小记录 */}
          <div className="mt-6 border-t border-[var(--fs-border)] pt-4">
            <AnimatePresence initial={false}>
              {loggedBanner ? (
                <motion.div
                  key="logged-banner"
                  role="status"
                  initial={prefersReducedMotion ? { opacity: 1 } : { opacity: 0, y: -4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: -4 }}
                  transition={{ duration: 0.2 }}
                  className="mb-3 flex items-center gap-2 rounded-lg border border-[var(--fs-sage-border)] bg-[var(--fs-sage-soft)] px-3 py-2 text-xs text-[var(--fs-text)]"
                >
                  <CheckCircle2
                    className="h-4 w-4 shrink-0 text-[var(--fs-sage)]"
                    strokeWidth={1.8}
                    aria-hidden="true"
                  />
                  <span className="leading-relaxed">{loggedBanner}</span>
                </motion.div>
              ) : null}
            </AnimatePresence>

            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-medium text-[var(--fs-text-secondary)]">
                <History className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                <span>近期入账</span>
              </div>
              {mergedRecentSessions.length > 0 ? (
                <span className="text-[11px] text-[var(--fs-text-muted)] tabular-nums">
                  最近 {mergedRecentSessions.length} 轮
                </span>
              ) : null}
            </div>

            {mergedRecentSessions.length === 0 ? (
              <p className="mt-2.5 text-xs leading-relaxed text-[var(--fs-text-muted)]">
                完成一轮专注后，时间与状态会自动沉淀到这里。
              </p>
            ) : (
              <ul className="mt-2 divide-y divide-[var(--fs-border)]" aria-label="近期专注入账记录">
                {mergedRecentSessions.map((record) => (
                  <li
                    key={record.id}
                    className="flex items-center justify-between gap-3 py-2 text-xs"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[var(--fs-text)]">
                        {record.actualMinutes} 分钟 · {record.moodTag}
                      </p>
                      <p className="truncate text-[11px] text-[var(--fs-text-muted)]">
                        {record.note ? record.note : `${record.frictionTag} · 完成 ${record.completedStepCount}/${record.totalStepCount} 步`}
                      </p>
                    </div>
                    <span className="shrink-0 text-[11px] text-[var(--fs-text-muted)] tabular-nums">
                      {formatSessionTime(record.recordedAt)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </div>

      {/* 极简专注结算弹窗（单层 rounded-2xl max-w-md） */}
      <AnimatePresence>
        {settlementOpen ? (
          <motion.div
            key="settlement-backdrop"
            initial={prefersReducedMotion ? { opacity: 1 } : { opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0 }}
            transition={{ duration: 0.18 }}
            onClick={(event) => {
              if (event.target === event.currentTarget && !submitting) {
                setSettlementOpen(false);
              }
            }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-[2px]"
          >
            <motion.div
              role="dialog"
              aria-modal="true"
              aria-labelledby={modalTitleId}
              initial={prefersReducedMotion ? { opacity: 1 } : { opacity: 0, y: 10, scale: 0.985 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 8, scale: 0.985 }}
              transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
              style={{ boxShadow: 'var(--fs-shadow-popover)' }}
              className="w-full max-w-md rounded-2xl border border-[var(--fs-border-strong)] bg-[var(--fs-surface)] p-6 text-[var(--fs-text)]"
            >
              {/* 弹窗头部 */}
              <div className="flex items-start justify-between gap-4">
                <div>
                  <h3 id={modalTitleId} className="text-[18px] font-semibold tracking-tight">
                    为这一轮专注入账
                  </h3>
                  <p className="mt-1 text-[13px] text-[var(--fs-text-secondary)]">
                    已完成 {completedStepCount} / {totalStepCount} 个微步，留下一份轻量执行记录
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => !submitting && setSettlementOpen(false)}
                  aria-label="关闭结算弹窗"
                  className="inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-lg text-[var(--fs-text-secondary)] transition-colors hover:bg-[var(--fs-surface-subtle)] hover:text-[var(--fs-text)]"
                >
                  <X className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                </button>
              </div>

              <div className="mt-5 space-y-5">
                {/* 真实投入分钟数 */}
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor={actualMinutesInputId}
                      className="inline-flex items-center gap-1.5 text-[13px] font-medium text-[var(--fs-text)]"
                    >
                      <Clock className="h-4 w-4 text-[var(--fs-text-secondary)]" strokeWidth={1.75} aria-hidden="true" />
                      <span>真实投入时长（分钟）</span>
                    </label>
                    {actualMinutes !== presetMinutes ? (
                      <button
                        type="button"
                        onClick={() => setActualMinutes(presetMinutes)}
                        className="cursor-pointer text-xs text-[var(--fs-text-secondary)] underline-offset-4 hover:text-[var(--fs-text)] hover:underline"
                      >
                        设为本档 {presetMinutes} 分钟
                      </button>
                    ) : null}
                  </div>

                  <div className="mt-2.5 flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => adjustActualMinutes(-1)}
                      disabled={actualMinutes <= 1}
                      aria-label="减少 1 分钟"
                      className="fs-btn-secondary inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg"
                    >
                      <Minus className="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
                    </button>
                    <input
                      id={actualMinutesInputId}
                      type="number"
                      min={1}
                      max={240}
                      value={actualMinutes}
                      onChange={(event) => {
                        const parsed = Number.parseInt(event.target.value, 10);
                        if (Number.isNaN(parsed)) {
                          setActualMinutes(1);
                          return;
                        }
                        setActualMinutes(Math.min(240, Math.max(1, parsed)));
                      }}
                      className="h-9 w-24 rounded-lg border border-[var(--fs-border)] bg-[var(--fs-surface-subtle)] px-3 text-center text-sm font-medium text-[var(--fs-text)] tabular-nums"
                    />
                    <button
                      type="button"
                      onClick={() => adjustActualMinutes(1)}
                      disabled={actualMinutes >= 240}
                      aria-label="增加 1 分钟"
                      className="fs-btn-secondary inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg"
                    >
                      <Plus className="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
                    </button>
                    <span className="ml-1 text-xs text-[var(--fs-text-muted)]">分钟</span>
                  </div>
                </div>

                {/* 心情标签 */}
                <div>
                  <p className="text-[13px] font-medium text-[var(--fs-text)]">本轮状态</p>
                  <div className="mt-2 flex flex-wrap gap-2" role="group" aria-label="心情标签">
                    {MOOD_TAGS.map((tag) => {
                      const active = moodTag === tag;
                      return (
                        <button
                          key={tag}
                          type="button"
                          aria-pressed={active}
                          onClick={() => setMoodTag(tag)}
                          className={cn(
                            'cursor-pointer rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors',
                            active
                              ? 'border-[var(--fs-text)] bg-[var(--fs-cta-bg)] text-[var(--fs-cta-fg)]'
                              : 'border-[var(--fs-border)] bg-transparent text-[var(--fs-text-secondary)] hover:border-[var(--fs-border-strong)] hover:text-[var(--fs-text)]',
                          )}
                        >
                          {tag}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* 阻力标签 */}
                <div>
                  <p className="text-[13px] font-medium text-[var(--fs-text)]">遇到的阻力</p>
                  <div className="mt-2 flex flex-wrap gap-2" role="group" aria-label="阻力标签">
                    {FRICTION_TAGS.map((tag) => {
                      const active = frictionTag === tag;
                      return (
                        <button
                          key={tag}
                          type="button"
                          aria-pressed={active}
                          onClick={() => setFrictionTag(tag)}
                          className={cn(
                            'cursor-pointer rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors',
                            active
                              ? 'border-[var(--fs-text-secondary)] bg-[var(--fs-surface-hover)] text-[var(--fs-text)]'
                              : 'border-[var(--fs-border)] bg-transparent text-[var(--fs-text-secondary)] hover:border-[var(--fs-border-strong)] hover:text-[var(--fs-text)]',
                          )}
                        >
                          {tag}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* 可选复盘笔记 */}
                <div>
                  <label
                    htmlFor={noteTextareaId}
                    className="text-[13px] font-medium text-[var(--fs-text)]"
                  >
                    一句轻量复盘（选填）
                  </label>
                  <textarea
                    id={noteTextareaId}
                    rows={2}
                    maxLength={200}
                    value={note}
                    onChange={(event) => setNote(event.target.value)}
                    placeholder="记下顺手的做法，或下一次衔接的起点…"
                    className="mt-2 w-full resize-none rounded-xl border border-[var(--fs-border)] bg-[var(--fs-surface-subtle)] px-3 py-2 text-[13px] leading-relaxed text-[var(--fs-text)] placeholder:text-[var(--fs-text-muted)] focus:border-[var(--fs-border-strong)]"
                  />
                </div>

                {submitError ? (
                  <p role="alert" className="text-xs text-[var(--fs-amber)]">
                    {submitError}
                  </p>
                ) : null}
              </div>

              {/* 底部左轻右实双按钮 */}
              <div className="mt-6 flex items-center justify-end gap-2.5 border-t border-[var(--fs-border)] pt-4">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => setSettlementOpen(false)}
                  className="fs-btn-secondary h-9 cursor-pointer rounded-xl px-4 text-[13px] font-medium"
                >
                  稍后再记
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void handleConfirmLog()}
                  className="fs-btn-primary inline-flex h-9 cursor-pointer items-center justify-center gap-1.5 rounded-xl bg-[var(--fs-cta-bg)] px-5 text-[13px] font-medium text-[var(--fs-cta-fg)]"
                >
                  <Check className="h-4 w-4 shrink-0" strokeWidth={2} aria-hidden="true" />
                  <span>{submitting ? '正在入账…' : '确认入账'}</span>
                </button>
              </div>
            </motion.div>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </section>
  );
}

export default DeepFocusPod;
