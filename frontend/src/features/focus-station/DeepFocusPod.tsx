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
  ChevronDown,
  Clock,
  CloudRain,
  Coffee,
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
  Zap,
} from 'lucide-react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { cn } from '../../lib/utils';
import { fetchUpcomingSchedule, recordFocusExecutionLog } from './api';
import { createFocusAudioEngine, type FocusAmbientAudioEngine } from './audioEngine';
import './focusStation.css';
import type {
  AmbientSoundKind,
  DeepFocusPodProps,
  FocusMicroStep,
  FocusPresetMinutes,
  FocusSessionRecord,
  FocusThemeMode,
  UpcomingScheduleItem,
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

interface ActiveTaskContext {
  taskId: string;
  taskTitle: string;
  goalTitle: string;
  plannedMinutes?: number;
}

const PRESET_OPTIONS: readonly PresetOption[] = [
  { minutes: 5, shortLabel: '5 分钟起步', caption: '轻启动，打破拖延阻力' },
  { minutes: 25, shortLabel: '25 分钟番茄', caption: '稳定推进当前核心步骤' },
  { minutes: 45, shortLabel: '45 分钟心流', caption: '深度攻坚高价值难题' },
];

const SOUND_OPTIONS: readonly SoundOption[] = [
  { kind: 'off', label: '静音' },
  { kind: 'rain', label: '细雨' },
  { kind: 'white', label: '柔白噪' },
  { kind: 'cafe', label: '咖啡馆' },
];

const MOOD_TAGS: readonly string[] = ['很顺畅', '平静专注', '渐入佳境', '略有疲惫'];

const FRICTION_TAGS: readonly string[] = [
  '几乎无阻力',
  '起步偏难',
  '中途被打断',
  '信息待补全',
];

const FALLBACK_TASK_ID = 'task-focus-free';
const FALLBACK_TASK_TITLE = '选定眼前最重要的一件事开始专注';
const FALLBACK_GOAL_TITLE = '自由专注时段';

/**
 * 动态生成真实待办微步：严格 0 预勾选（所有 done 初始均为 false），根治 P1-7。
 */
export function buildDynamicMicroSteps(
  taskTitle: string,
  plannedMinutes = 25,
): FocusMicroStep[] {
  const safeTotal = Math.max(10, Math.min(90, Math.round(plannedMinutes)));
  const cleanTitle = taskTitle.trim();
  const shortSubject =
    cleanTitle.length > 18 ? `${cleanTitle.slice(0, 18)}…` : cleanTitle || '当前任务';

  const warmup = Math.max(2, Math.min(5, Math.round(safeTotal * 0.14)));
  const core = Math.max(5, Math.round(safeTotal * 0.48));
  const polish = Math.max(3, Math.round(safeTotal * 0.24));
  const wrap = Math.max(2, safeTotal - warmup - core - polish);

  const isWriting = /论文|写作|文档|报告|笔记|大纲|总结|复盘/u.test(cleanTitle);
  const isCoding = /代码|测试|开发|接口|重构|模块|调优|脚本|排错|算法|刷题/u.test(cleanTitle);
  const isStudy = /课程|阅读|章节|复习|视频|讲义|精讲|学习/u.test(cleanTitle);

  if (isCoding) {
    return [
      {
        id: 'step-1',
        title: `打开「${shortSubject}」相关文件，先明确本轮要跑通的最小目标`,
        estimatedMinutes: warmup,
        done: false,
      },
      {
        id: 'step-2',
        title: '完成核心实现或主路径改动，先让关键链路可运行',
        estimatedMinutes: core,
        done: false,
      },
      {
        id: 'step-3',
        title: '补充边界校验与自测验证，确认无明显回归问题',
        estimatedMinutes: polish,
        done: false,
      },
      {
        id: 'step-4',
        title: '记录本轮产出与下一步衔接点，准备入账',
        estimatedMinutes: wrap,
        done: false,
      },
    ];
  }

  if (isWriting) {
    return [
      {
        id: 'step-1',
        title: `列出「${shortSubject}」本段要说清的 3 个核心要点`,
        estimatedMinutes: warmup,
        done: false,
      },
      {
        id: 'step-2',
        title: '一气呵成写出初稿正文，暂不纠结措辞打磨',
        estimatedMinutes: core,
        done: false,
      },
      {
        id: 'step-3',
        title: '回读润色逻辑衔接与图表/数据引用',
        estimatedMinutes: polish,
        done: false,
      },
      {
        id: 'step-4',
        title: '标出下一轮续写起点并保存定稿进度',
        estimatedMinutes: wrap,
        done: false,
      },
    ];
  }

  if (isStudy) {
    return [
      {
        id: 'step-1',
        title: `浏览「${shortSubject}」结构目录，写下 2 个带着看的问题`,
        estimatedMinutes: warmup,
        done: false,
      },
      {
        id: 'step-2',
        title: '沉浸精读或跟学核心章节，同步摘记关键例题',
        estimatedMinutes: core,
        done: false,
      },
      {
        id: 'step-3',
        title: '合上材料用自己的话复述要点，检验真实掌握度',
        estimatedMinutes: polish,
        done: false,
      },
      {
        id: 'step-4',
        title: '将卡壳处整理为待复习条目并完成入账',
        estimatedMinutes: wrap,
        done: false,
      },
    ];
  }

  return [
    {
      id: 'step-1',
      title: `收拢干扰，为「${shortSubject}」定下本轮唯一可验收产出`,
      estimatedMinutes: warmup,
      done: false,
    },
    {
      id: 'step-2',
      title: '先攻克最核心的一步，做出第一版可见进展',
      estimatedMinutes: core,
      done: false,
    },
    {
      id: 'step-3',
      title: '复核关键细节与遗漏项，把半成品收口',
      estimatedMinutes: polish,
      done: false,
    },
    {
      id: 'step-4',
      title: '写下一句轻量复盘，留好下一次起步衔接点',
      estimatedMinutes: wrap,
      done: false,
    },
  ];
}

const RING_SIZE = 264;
const RING_STROKE_WIDTH = 8;
const RING_RADIUS = (RING_SIZE - RING_STROKE_WIDTH * 2 - 22) / 2;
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
      ? ['#181716', '#A83D1B', '#046C4E', '#4338CA', '#D97757']
      : ['#F5A623', '#FDE68A', '#34D399', '#818CF8', '#F4F6FA'];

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
      <span
        className="inline-flex w-[0.38em] justify-center text-[var(--gr-ink-3)]"
        aria-hidden="true"
      >
        :
      </span>
    );
  }

  if (!animate) {
    return (
      <span className="inline-flex w-[0.62em] justify-center" aria-hidden="true">
        {char}
      </span>
    );
  }

  return (
    <span
      className="relative inline-flex h-[1.08em] w-[0.62em] items-center justify-center overflow-hidden"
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
    return <CloudRain className="h-4 w-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />;
  }
  if (kind === 'white') {
    return <Waves className="h-4 w-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />;
  }
  if (kind === 'cafe') {
    return <Coffee className="h-4 w-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />;
  }
  return <VolumeX className="h-4 w-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />;
}

export function DeepFocusPod({
  taskId,
  taskTitle,
  goalTitle,
  initialSteps,
  theme,
  onSessionLogged,
  recentSessions = [],
}: DeepFocusPodProps) {
  const prefersReducedMotion = Boolean(useReducedMotion());
  const isJsdom = useMemo(() => isJsdomEnvironment(), []);
  const shouldAnimateDigits = !prefersReducedMotion && !isJsdom;

  const instanceId = useId();
  const ringGradientId = `${instanceId}-ring-grad`;
  const presetPillId = `${instanceId}-preset-pill`;
  const soundPillId = `${instanceId}-sound-pill`;
  const modalTitleId = `${instanceId}-settle-title`;
  const volumeSliderId = `${instanceId}-volume-slider`;
  const newStepInputId = `${instanceId}-new-step-input`;
  const actualMinutesInputId = `${instanceId}-actual-minutes`;
  const noteTextareaId = `${instanceId}-settle-note`;
  const taskSelectId = `${instanceId}-task-select`;

  // Resolve active theme cleanly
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

  // Upcoming incomplete tasks auto-fetched from /api/v1/export/upcoming-schedule
  const [upcomingTasks, setUpcomingTasks] = useState<UpcomingScheduleItem[]>([]);
  const [selectedUpcomingId, setSelectedUpcomingId] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const loadTasks = () => {
      fetchUpcomingSchedule()
        .then((res) => {
          if (!active) return;
          const incomplete = res.items.filter(
            (item) => item.status.toUpperCase() !== 'COMPLETED',
          );
          setUpcomingTasks(incomplete);
          setSelectedUpcomingId((prev) => {
            if (prev && incomplete.some((item) => item.taskId === prev)) {
              return prev;
            }
            if (!taskId && !taskTitle && incomplete.length > 0) {
              return incomplete[0].taskId;
            }
            return prev;
          });
        })
        .catch(() => {
          // Graceful fallback when schedule endpoint is unavailable
        });
    };

    loadTasks();
    if (typeof window !== 'undefined') {
      window.addEventListener('goalroute:data-mutated', loadTasks);
    }
    return () => {
      active = false;
      if (typeof window !== 'undefined') {
        window.removeEventListener('goalroute:data-mutated', loadTasks);
      }
    };
  }, [taskId, taskTitle]);

  const activeTask = useMemo<ActiveTaskContext>(() => {
    if (selectedUpcomingId) {
      const matched = upcomingTasks.find((item) => item.taskId === selectedUpcomingId);
      if (matched) {
        return {
          taskId: matched.taskId,
          taskTitle: matched.title,
          goalTitle: matched.goalTitle,
          plannedMinutes: matched.durationMinutes,
        };
      }
    }
    if (taskId || taskTitle) {
      return {
        taskId: taskId || FALLBACK_TASK_ID,
        taskTitle: taskTitle || FALLBACK_TASK_TITLE,
        goalTitle: goalTitle || FALLBACK_GOAL_TITLE,
        plannedMinutes: 25,
      };
    }
    if (upcomingTasks.length > 0) {
      const first = upcomingTasks[0];
      return {
        taskId: first.taskId,
        taskTitle: first.title,
        goalTitle: first.goalTitle,
        plannedMinutes: first.durationMinutes,
      };
    }
    return {
      taskId: FALLBACK_TASK_ID,
      taskTitle: FALLBACK_TASK_TITLE,
      goalTitle: goalTitle || FALLBACK_GOAL_TITLE,
      plannedMinutes: 25,
    };
  }, [goalTitle, selectedUpcomingId, taskId, taskTitle, upcomingTasks]);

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

  // Micro-steps checklist state (STRICTLY 0 pre-checked by default!)
  const [steps, setSteps] = useState<FocusMicroStep[]>(() =>
    initialSteps && initialSteps.length > 0
      ? initialSteps.map((step) => ({ ...step }))
      : buildDynamicMicroSteps(activeTask.taskTitle, activeTask.plannedMinutes),
  );
  const [newStepTitle, setNewStepTitle] = useState<string>('');
  const lastStepSeedRef = useRef<string>(`${activeTask.taskId}::${activeTask.taskTitle}`);

  useEffect(() => {
    if (initialSteps && initialSteps.length > 0) {
      setSteps(initialSteps.map((step) => ({ ...step })));
      return;
    }
    const seed = `${activeTask.taskId}::${activeTask.taskTitle}`;
    if (seed !== lastStepSeedRef.current) {
      lastStepSeedRef.current = seed;
      setSteps(buildDynamicMicroSteps(activeTask.taskTitle, activeTask.plannedMinutes));
    }
  }, [activeTask.plannedMinutes, activeTask.taskId, activeTask.taskTitle, initialSteps]);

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
  const progressRatio =
    totalSeconds > 0 ? Math.min(1, Math.max(0, elapsedSeconds / totalSeconds)) : 0;
  // Show a gentle starter arc (3%) even at idle so the 8px warm gradient ring immediately carries ritual presence
  const visualRatio = timerStatus === 'idle' && progressRatio === 0 ? 0.03 : progressRatio;
  const dashOffset = RING_CIRCUMFERENCE * (1 - visualRatio);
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

  // Gentle inhale/exhale pacing cue synced with 6.4s breath aura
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

  // Escape closes settlement modal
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

  // Auto-clear inline feedback banner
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

  /**
   * 一键「5 分钟零阻力起步」：立即切换到 5 分钟档并立刻启动专注计时！
   */
  const handleQuickFiveMinStart = () => {
    setPresetMinutes(5);
    setRemainingSeconds(5 * 60);
    setTimerStatus('running');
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
      id: `step-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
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
        taskId: activeTask.taskId,
        taskTitle: activeTask.taskTitle,
        goalTitle: activeTask.goalTitle,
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
        `已入账 · 本轮专注 ${saved.actualMinutes} 分钟（${saved.moodTag}），已同步至成长年鉴`,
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

  // Ring gradient colors per Midnight Atelier / Editorial Warm Ivory
  const gradientStops =
    resolvedTheme === 'light'
      ? { start: '#A83D1B', mid: '#D97757', end: '#C2532B', halo: 'rgba(168, 61, 27, 0.14)' }
      : { start: '#F5A623', mid: '#FDE68A', end: '#F59E0B', halo: 'rgba(245, 166, 35, 0.16)' };

  return (
    <section
      className={cn('fs-root w-full', resolvedTheme)}
      data-theme={resolvedTheme}
      aria-label="沉浸式心流专注舱"
    >
      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,1.38fr)_minmax(0,1fr)]">
        {/* 左侧主舱：8px 暖金/陶土渐变呼吸发光计时环 + 一键 5 分钟起步 + 4 声景控制条 */}
        <div className="fs-card flex flex-col justify-between p-6">
          {/* 顶部当前任务与切换器 + 三档时长分段 */}
          <div className="flex flex-col items-center gap-4 text-center">
            <div className="w-full space-y-1.5">
              <p
                data-testid="focus-active-goal"
                className="truncate text-[13.5px] font-medium text-[var(--gr-ink-3)]"
              >
                {activeTask.goalTitle}
              </p>
              <h2
                data-testid="focus-active-task"
                className="truncate text-[20px] font-semibold tracking-tight text-[var(--gr-ink-1)]"
              >
                {activeTask.taskTitle}
              </h2>

              {upcomingTasks.length > 1 ? (
                <div className="flex justify-center pt-1">
                  <div className="relative inline-flex max-w-full items-center">
                    <label htmlFor={taskSelectId} className="sr-only">
                      切换当前专注任务
                    </label>
                    <select
                      id={taskSelectId}
                      aria-label="切换当前专注任务"
                      data-testid="focus-task-switcher"
                      value={activeTask.taskId}
                      onChange={(event) => setSelectedUpcomingId(event.target.value)}
                      className="h-9 max-w-[360px] cursor-pointer appearance-none rounded-[8px] border border-[var(--gr-border-strong)] bg-[var(--bg-elevated)] pr-8 pl-3 text-[13px] font-medium text-[var(--gr-ink-2)] transition-colors hover:text-[var(--gr-ink-1)]"
                    >
                      {upcomingTasks.map((item) => (
                        <option key={item.taskId} value={item.taskId}>
                          {item.title}（{item.durationMinutes} 分钟）
                        </option>
                      ))}
                    </select>
                    <ChevronDown
                      className="pointer-events-none absolute right-2.5 h-4 w-4 text-[var(--gr-ink-3)]"
                      strokeWidth={1.5}
                      aria-hidden="true"
                    />
                  </div>
                </div>
              ) : null}
            </div>

            {/* 三档时长分段切换器 */}
            <div
              role="radiogroup"
              aria-label="专注时长档位"
              className="inline-flex h-10 w-full max-w-[380px] items-center rounded-[10px] border border-[var(--gr-border)] bg-[var(--bg-elevated)] p-1"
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
                      'relative flex h-8 flex-1 cursor-pointer items-center justify-center rounded-[8px] px-2 text-[13.5px] font-medium transition-colors',
                      active
                        ? 'text-[var(--gr-ink-1)]'
                        : 'text-[var(--gr-ink-2)] hover:text-[var(--gr-ink-1)]',
                    )}
                  >
                    {active ? (
                      <motion.span
                        layoutId={presetPillId}
                        transition={prefersReducedMotion ? { duration: 0 } : SEGMENT_SPRING}
                        className="absolute inset-0 rounded-[8px] border border-[var(--gr-border-strong)] bg-[var(--bg-surface)]"
                        aria-hidden="true"
                      />
                    ) : null}
                    <span className="relative z-10 whitespace-nowrap">{option.shortLabel}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 中央 8px 暖金/陶土渐变呼吸发光计时环 */}
          <div className="my-6 flex flex-col items-center justify-center">
            <div className="relative flex h-[264px] w-[264px] items-center justify-center">
              {/* 克制的径向环境氛围光晕 */}
              <div
                aria-hidden="true"
                className={cn(
                  'fs-focus-aura pointer-events-none absolute -inset-4 rounded-full',
                  timerStatus === 'running' ? 'fs-focus-aura-running opacity-100' : 'opacity-65',
                )}
              />

              <svg
                width={RING_SIZE}
                height={RING_SIZE}
                viewBox={`0 0 ${RING_SIZE} ${RING_SIZE}`}
                className="relative z-10 overflow-visible"
                aria-hidden="true"
              >
                <defs>
                  <linearGradient id={ringGradientId} x1="0%" y1="0%" x2="100%" y2="100%">
                    <stop offset="0%" stopColor={gradientStops.start} />
                    <stop offset="52%" stopColor={gradientStops.mid} />
                    <stop offset="100%" stopColor={gradientStops.end} />
                  </linearGradient>
                </defs>

                {/* 外侧慢速呼吸引导细光环 */}
                <circle
                  cx={RING_SIZE / 2}
                  cy={RING_SIZE / 2}
                  r={RING_RADIUS + 10}
                  fill="none"
                  stroke={gradientStops.halo}
                  strokeWidth={timerStatus === 'running' ? 6 : 2}
                  className={cn(
                    'transition-[stroke-width,opacity] duration-500',
                    timerStatus === 'running' ? 'fs-ring-halo-running' : '',
                  )}
                />

                {/* 底轨 */}
                <circle
                  cx={RING_SIZE / 2}
                  cy={RING_SIZE / 2}
                  r={RING_RADIUS}
                  fill="none"
                  stroke="var(--gr-border-strong)"
                  strokeWidth={RING_STROKE_WIDTH}
                />

                {/* 8px 暖金/陶土渐变主进度环 */}
                <motion.circle
                  cx={RING_SIZE / 2}
                  cy={RING_SIZE / 2}
                  r={RING_RADIUS}
                  fill="none"
                  stroke={`url(#${ringGradientId})`}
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
                  data-testid="focus-progress-ring"
                />
              </svg>

              {/* 环内倒计时数字与单行呼吸引导语 */}
              <div className="pointer-events-none absolute inset-0 z-20 flex flex-col items-center justify-center px-7 text-center">
                <div
                  role="timer"
                  aria-live="off"
                  aria-label={`剩余专注时间 ${formattedTime}`}
                  data-testid="focus-timer-display"
                  className="flex items-center justify-center text-[48px] leading-none font-semibold tracking-tight text-[var(--gr-ink-1)] tabular-nums"
                >
                  {formattedTime.split('').map((char, index) => (
                    <SlidingDigit key={index} char={char} animate={shouldAnimateDigits} />
                  ))}
                </div>

                <p className="mt-3 min-h-[20px] text-[13.5px] font-medium text-[var(--gr-ink-2)] transition-opacity duration-500">
                  {ringSubtitle}
                </p>

                <span className="mt-1 text-[13px] text-[var(--gr-ink-3)] tabular-nums">
                  {timerStatus === 'running'
                    ? `已专注 ${Math.floor(elapsedSeconds / 60)} 分 ${elapsedSeconds % 60} 秒`
                    : `本档 ${presetMinutes} 分钟`}
                </span>
              </div>
            </div>

            {/* 核心操作区：主 CTA + 一键 5 分钟零阻力起步 + 重置 + 完成并入账 */}
            <div className="mt-6 flex flex-wrap items-center justify-center gap-2.5">
              <button
                type="button"
                onClick={handleTogglePlayPause}
                className="fs-btn-primary inline-flex h-10 min-w-[126px] cursor-pointer items-center justify-center gap-2 px-5 text-[14px] font-medium"
              >
                {timerStatus === 'running' ? (
                  <Pause className="h-4 w-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />
                ) : (
                  <Play className="h-4 w-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />
                )}
                <span>{primaryActionLabel}</span>
              </button>

              <button
                type="button"
                onClick={handleQuickFiveMinStart}
                data-testid="quick-five-min-start-btn"
                className="fs-btn-accent inline-flex h-10 cursor-pointer items-center justify-center gap-1.5 px-4 text-[13.5px] font-medium"
              >
                <Zap className="h-4 w-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />
                <span>5 分钟零阻力起步</span>
              </button>

              <button
                type="button"
                onClick={handleResetTimer}
                disabled={timerStatus === 'idle' && remainingSeconds === totalSeconds}
                className="fs-btn-secondary inline-flex h-10 cursor-pointer items-center justify-center gap-1.5 px-3.5 text-[13.5px] font-medium"
              >
                <RotateCcw className="h-4 w-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />
                <span>重置</span>
              </button>

              <button
                type="button"
                onClick={handleFinishEarlyClick}
                className="fs-btn-secondary inline-flex h-10 cursor-pointer items-center justify-center gap-1.5 px-4 text-[13.5px] font-medium"
              >
                <CheckCircle2 className="h-4 w-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />
                <span>完成并入账</span>
              </button>
            </div>
          </div>

          {/* 底部单行轻量环境音控制条（静音 / 细雨 / 柔白噪 / 咖啡馆） */}
          <div className="border-t border-[var(--gr-border)] pt-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div
                role="group"
                aria-label="环境音选择"
                className="inline-flex flex-wrap items-center gap-1 rounded-[10px] border border-[var(--gr-border)] bg-[var(--bg-elevated)] p-1"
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
                        'relative inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-[8px] px-2.5 text-[13px] font-medium transition-colors',
                        selected
                          ? 'text-[var(--gr-ink-1)]'
                          : 'text-[var(--gr-ink-2)] hover:text-[var(--gr-ink-1)]',
                      )}
                    >
                      {selected ? (
                        <motion.span
                          layoutId={soundPillId}
                          transition={prefersReducedMotion ? { duration: 0 } : SEGMENT_SPRING}
                          className="absolute inset-0 rounded-[8px] border border-[var(--gr-border-strong)] bg-[var(--bg-surface)]"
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
                  className="inline-flex items-center gap-1.5 text-[13px] text-[var(--gr-ink-2)]"
                >
                  <Volume2 className="h-4 w-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />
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
                  className="fs-range w-24 sm:w-28"
                />
                <span
                  data-testid="ambient-volume-percent"
                  className="w-10 text-right text-[13px] font-medium text-[var(--gr-ink-2)] tabular-nums"
                >
                  {ambientVolume}%
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* 右侧辅助舱：当前任务动态真实微步（0 预勾选）+ 近期入账轻记录（自然流式排版，零中段真空） */}
        <div className="fs-card flex flex-col p-6">
          <div>
            {/* 清单标题与 2px 细进度线 */}
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <ListChecks
                  className="h-4 w-4 shrink-0 text-[var(--gr-ink-2)]"
                  strokeWidth={1.5}
                  aria-hidden="true"
                />
                <h3 className="text-[18px] font-semibold tracking-tight text-[var(--gr-ink-1)]">
                  本轮微步清单
                </h3>
              </div>
              <span
                data-testid="micro-steps-progress"
                className="text-[13.5px] font-medium text-[var(--gr-ink-2)] tabular-nums"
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
              className="mt-3.5 h-[3px] w-full overflow-hidden rounded-full bg-[var(--bg-elevated)]"
            >
              <motion.div
                className="h-full rounded-full bg-[var(--gr-emerald)]"
                initial={false}
                animate={{ width: `${stepProgressPercent}%` }}
                transition={
                  prefersReducedMotion
                    ? { duration: 0 }
                    : { duration: 0.35, ease: [0.22, 1, 0.36, 1] }
                }
              />
            </div>

            {/* 扁平微步列表（极细横线分隔，零套娃小框） */}
            <ul className="mt-3 divide-y divide-[var(--gr-border)]" aria-label="任务微步列表">
              {steps.map((step) => (
                <li key={step.id}>
                  <button
                    type="button"
                    role="checkbox"
                    aria-checked={step.done}
                    onClick={() => handleToggleStep(step.id)}
                    className="group flex w-full cursor-pointer items-start gap-4 py-3.5 text-left transition-colors"
                  >
                    <span
                      aria-hidden="true"
                      className={cn(
                        'mt-0.5 flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-[5px] border transition-colors',
                        step.done
                          ? 'border-[var(--gr-emerald)] bg-[var(--gr-emerald)] text-[var(--bg-canvas)]'
                          : 'border-[var(--gr-border-strong)] bg-transparent group-hover:border-[var(--gr-ink-2)]',
                      )}
                    >
                      {step.done ? <Check className="h-3.5 w-3.5" strokeWidth={2.2} /> : null}
                    </span>

                    <span
                      className={cn(
                        'min-w-0 flex-1 text-[14.5px] leading-[1.6] transition-colors',
                        step.done
                          ? 'text-[var(--gr-ink-3)] line-through'
                          : 'text-[var(--gr-ink-1)]',
                      )}
                    >
                      {step.title}
                    </span>

                    <span className="shrink-0 pt-0.5 text-[13px] whitespace-nowrap text-[var(--gr-ink-3)] tabular-nums">
                      约 {step.estimatedMinutes} 分
                    </span>
                  </button>
                </li>
              ))}
            </ul>

            {/* 轻量行内新增微步 */}
            <form
              onSubmit={handleAddStep}
              className="mt-2 flex items-center gap-2 border-t border-[var(--gr-border)] pt-3.5"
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
                className="h-10 min-w-0 flex-1 rounded-[8px] border border-[var(--gr-border-strong)] bg-[var(--bg-elevated)] px-3 text-[14px] text-[var(--gr-ink-1)] placeholder:text-[var(--gr-ink-3)]"
              />
              <button
                type="submit"
                disabled={!newStepTitle.trim()}
                aria-label="添加微步"
                className="fs-btn-secondary inline-flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center"
              >
                <Plus className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
              </button>
            </form>
          </div>

          {/* 底部轻量入账反馈与近期小记录 */}
          <div className="mt-6 border-t border-[var(--gr-border)] pt-5">
            <AnimatePresence initial={false}>
              {loggedBanner ? (
                <motion.div
                  key="logged-banner"
                  role="status"
                  initial={prefersReducedMotion ? { opacity: 1 } : { opacity: 0, y: -4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: -4 }}
                  transition={{ duration: 0.2 }}
                  className="mb-3 flex items-start gap-2 rounded-[8px] border border-[var(--gr-emerald-border)] bg-[var(--gr-emerald-soft)] px-3.5 py-2.5 text-[13.5px] leading-[1.55] text-[var(--gr-ink-1)]"
                >
                  <CheckCircle2
                    className="mt-0.5 h-4 w-4 shrink-0 text-[var(--gr-emerald)]"
                    strokeWidth={1.5}
                    aria-hidden="true"
                  />
                  <span>{loggedBanner}</span>
                </motion.div>
              ) : null}
            </AnimatePresence>

            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-[13.5px] font-medium text-[var(--gr-ink-2)]">
                <History className="h-4 w-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />
                <span>近期入账</span>
              </div>
              {mergedRecentSessions.length > 0 ? (
                <span className="text-[13px] text-[var(--gr-ink-3)] tabular-nums">
                  最近 {mergedRecentSessions.length} 轮
                </span>
              ) : null}
            </div>

            {mergedRecentSessions.length === 0 ? (
              <p className="mt-2.5 text-[13.5px] leading-[1.6] text-[var(--gr-ink-3)]">
                完成一轮专注后，投入时长与状态感受会自动沉淀到这里并同步至成长年鉴。
              </p>
            ) : (
              <ul className="mt-2 divide-y divide-[var(--gr-border)]" aria-label="近期专注入账记录">
                {mergedRecentSessions.map((record) => (
                  <li
                    key={record.id}
                    className="flex items-center justify-between gap-3 py-2.5 text-[13.5px]"
                  >
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <p className="truncate font-medium text-[var(--gr-ink-1)]">
                        {record.actualMinutes} 分钟 · {record.moodTag}
                      </p>
                      <p className="truncate text-[13px] text-[var(--gr-ink-3)]">
                        {record.note
                          ? record.note
                          : `${record.frictionTag} · 完成 ${record.completedStepCount}/${record.totalStepCount} 步`}
                      </p>
                    </div>
                    <span className="shrink-0 text-[13px] text-[var(--gr-ink-3)] tabular-nums">
                      {formatSessionTime(record.recordedAt)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </div>

      {/* 极简专注结算弹窗（16px 同心圆角 max-w-md） */}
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
            className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--gr-overlay)] p-4 backdrop-blur-[3px]"
          >
            <motion.div
              role="dialog"
              aria-modal="true"
              aria-labelledby={modalTitleId}
              initial={prefersReducedMotion ? { opacity: 1 } : { opacity: 0, y: 10, scale: 0.985 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 8, scale: 0.985 }}
              transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
              style={{ boxShadow: 'var(--gr-shadow-popover)' }}
              className="w-full max-w-md rounded-[16px] border border-[var(--gr-border-strong)] bg-[var(--bg-surface)] p-6 text-[var(--gr-ink-1)]"
            >
              {/* 弹窗头部 */}
              <div className="flex items-start justify-between gap-4">
                <div>
                  <h3 id={modalTitleId} className="text-[19px] font-semibold tracking-tight">
                    为这一轮专注入账
                  </h3>
                  <p className="mt-1 text-[13.5px] leading-[1.55] text-[var(--gr-ink-2)]">
                    已完成 {completedStepCount} / {totalStepCount} 个微步，留下一份轻量执行记录
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => !submitting && setSettlementOpen(false)}
                  aria-label="关闭结算弹窗"
                  className="inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-[8px] text-[var(--gr-ink-2)] transition-colors hover:bg-[var(--bg-elevated)] hover:text-[var(--gr-ink-1)]"
                >
                  <X className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
                </button>
              </div>

              <div className="mt-5 space-y-5">
                {/* 真实投入分钟数 */}
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor={actualMinutesInputId}
                      className="inline-flex items-center gap-1.5 text-[14px] font-medium text-[var(--gr-ink-1)]"
                    >
                      <Clock
                        className="h-4 w-4 text-[var(--gr-ink-2)]"
                        strokeWidth={1.5}
                        aria-hidden="true"
                      />
                      <span>真实投入时长（分钟）</span>
                    </label>
                    {actualMinutes !== presetMinutes ? (
                      <button
                        type="button"
                        onClick={() => setActualMinutes(presetMinutes)}
                        className="cursor-pointer text-[13px] font-medium text-[var(--gr-accent-text)] underline-offset-4 hover:underline"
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
                      className="fs-btn-secondary inline-flex h-9 w-9 cursor-pointer items-center justify-center"
                    >
                      <Minus className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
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
                      className="h-9 w-24 rounded-[8px] border border-[var(--gr-border-strong)] bg-[var(--bg-elevated)] px-3 text-center text-[15px] font-semibold text-[var(--gr-ink-1)] tabular-nums"
                    />
                    <button
                      type="button"
                      onClick={() => adjustActualMinutes(1)}
                      disabled={actualMinutes >= 240}
                      aria-label="增加 1 分钟"
                      className="fs-btn-secondary inline-flex h-9 w-9 cursor-pointer items-center justify-center"
                    >
                      <Plus className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
                    </button>
                    <span className="ml-1 text-[13.5px] text-[var(--gr-ink-2)]">分钟</span>
                  </div>
                </div>

                {/* 心情标签 */}
                <div>
                  <p className="text-[14px] font-medium text-[var(--gr-ink-1)]">本轮状态</p>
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
                            'cursor-pointer rounded-[8px] border px-3 py-1.5 text-[13.5px] font-medium transition-colors',
                            active
                              ? 'border-transparent bg-[var(--gr-cta-bg)] text-[var(--gr-cta-fg)]'
                              : 'border-[var(--gr-border-strong)] bg-transparent text-[var(--gr-ink-2)] hover:bg-[var(--bg-elevated)] hover:text-[var(--gr-ink-1)]',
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
                  <p className="text-[14px] font-medium text-[var(--gr-ink-1)]">遇到的阻力</p>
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
                            'cursor-pointer rounded-[8px] border px-3 py-1.5 text-[13.5px] font-medium transition-colors',
                            active
                              ? 'fs-chip-accent'
                              : 'border-[var(--gr-border-strong)] bg-transparent text-[var(--gr-ink-2)] hover:bg-[var(--bg-elevated)] hover:text-[var(--gr-ink-1)]',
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
                    className="text-[14px] font-medium text-[var(--gr-ink-1)]"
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
                    className="mt-2 w-full resize-none rounded-[8px] border border-[var(--gr-border-strong)] bg-[var(--bg-elevated)] px-3 py-2 text-[14px] leading-[1.6] text-[var(--gr-ink-1)] placeholder:text-[var(--gr-ink-3)]"
                  />
                </div>

                {submitError ? (
                  <p role="alert" className="text-[13.5px] text-[var(--gr-rose)]">
                    {submitError}
                  </p>
                ) : null}
              </div>

              {/* 底部左轻右实双按钮 */}
              <div className="mt-6 flex items-center justify-end gap-2.5 border-t border-[var(--gr-border)] pt-4">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => setSettlementOpen(false)}
                  className="fs-btn-secondary h-10 cursor-pointer px-4 text-[14px] font-medium"
                >
                  稍后再记
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void handleConfirmLog()}
                  className="fs-btn-primary inline-flex h-10 cursor-pointer items-center justify-center gap-1.5 px-5 text-[14px] font-medium"
                >
                  <Check className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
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
