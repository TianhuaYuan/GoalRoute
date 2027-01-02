import {
  ArrowUp,
  CalendarRange,
  Compass,
  ListChecks,
  Loader2,
  MessageCircle,
  Mic,
  MicOff,
  Sparkles,
  Sun,
  Users,
  X,
  Zap,
} from 'lucide-react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useImeGuard } from '../../shared/hooks/useImeGuard';
import { GR_REDUCED_FADE, GR_SPRINGS } from '../../shared/motion/motionTokens';
import { CouncilTheaterPanel } from '../council-theater';
import { EnergyDailyDeck } from './EnergyDailyDeck';
import { EnergyOrbFallback } from './EnergyOrbFallback';
import { MissionRunnerCard } from './MissionRunnerCard';
import './agentHome.css';
import { createDefaultHomeSignals, fetchAgentHomeSignals, runAgentMission } from './api';
import type {
  AgentHomeCanvasProps,
  AgentHomeSignals,
  AgentMode,
  AgentMissionResponseDto,
  OrbState,
} from './types';

interface SpeechRecognitionResultAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  readonly isFinal?: boolean;
  readonly 0?: SpeechRecognitionResultAlternativeLike;
}

interface SpeechRecognitionEventLike {
  readonly results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionErrorEventLike {
  readonly error?: string;
}

interface SpeechRecognitionInstanceLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onstart: (() => void) | null;
  onend: (() => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  start: () => void;
  stop: () => void;
  abort?: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionInstanceLike;

interface SpeechEnabledWindow extends Window {
  SpeechRecognition?: SpeechRecognitionCtor;
  webkitSpeechRecognition?: SpeechRecognitionCtor;
}

interface ModeOption {
  id: AgentMode;
  label: string;
  placeholder: string;
  submitLabel: string;
}

const MODE_OPTIONS: readonly ModeOption[] = [
  {
    id: 'fast',
    label: '快速执行',
    placeholder: '告诉助手你想推进什么，例如：把今天卡住的核心任务拆成 5 分钟起步动作…',
    submitLabel: '执行',
  },
  {
    id: 'deep',
    label: '深度推演',
    placeholder: '输入突增任务或时间约束，助手将结合个人习惯与历史节奏深度重平衡本周排期…',
    submitLabel: '推演',
  },
  {
    id: 'council',
    label: '圆桌智囊团',
    placeholder: '抛出一个两难取舍，召集四位不同视角专家进行两轮交锋并形成共识行动…',
    submitLabel: '开麦',
  },
] as const;

interface QuickScenarioChip {
  id: string;
  label: string;
  mode: AgentMode;
  prompt: string;
  icon: 'replan' | 'micro' | 'council' | 'brief';
}

const QUICK_SCENARIO_CHIPS: readonly QuickScenarioChip[] = [
  {
    id: 'replan',
    label: '重平衡本周排期',
    mode: 'deep',
    prompt: '这周多了答辩排练，帮我结合个人习惯重新平衡本周排期并留出缓冲',
    icon: 'replan',
  },
  {
    id: 'micro',
    label: '拆成 5 分钟起步',
    mode: 'fast',
    prompt: '把当前卡住的核心任务拆成 3 个 5 分钟零阻力起步动作',
    icon: 'micro',
  },
  {
    id: 'council',
    label: '圆桌：代码或论文',
    mode: 'council',
    prompt: '这周多了答辩排练，到底先保核心代码还是先写论文？',
    icon: 'council',
  },
  {
    id: 'brief',
    label: '今日精力简报',
    mode: 'fast',
    prompt: '结合今天的精力高峰和待确认事项，给出一份轻盈的今日推进简报',
    icon: 'brief',
  },
] as const;

function resolveGreetingPrefix(): string {
  const hour = new Date().getHours();
  if (hour >= 5 && hour < 12) return '上午好';
  if (hour >= 12 && hour < 14) return '中午好';
  if (hour >= 14 && hour < 19) return '下午好';
  return '晚上好';
}

function mergeSignals(
  base: AgentHomeSignals,
  override?: Partial<AgentHomeSignals>,
): AgentHomeSignals {
  if (!override) return base;
  return {
    ...base,
    ...override,
    metrics: override.metrics ? { ...base.metrics, ...override.metrics } : base.metrics,
    primaryFocus: override.primaryFocus
      ? { ...base.primaryFocus, ...override.primaryFocus }
      : base.primaryFocus,
    routines: override.routines ? { ...base.routines, ...override.routines } : base.routines,
    nextTasks: override.nextTasks ?? base.nextTasks,
    alerts: override.alerts ?? base.alerts,
  };
}

export function AgentHomeCanvas({
  userName,
  activeGoalId = null,
  weeklyBudgetMinutes = null,
  orbSlot,
  dark,
  initialMode = 'fast',
  initialSignals,
  initialMission = null,
  initialCouncilTopic = null,
  onOpenCouncil,
  embedCouncilInline = true,
  onReviewProposal,
  onStartFocus,
  onOpenSandbox,
  onOpenConnect,
  onOpenInbox,
  onOpenRoutines,
  onMissionComplete,
  className = '',
}: AgentHomeCanvasProps) {
  const prefersReduced = useReducedMotion();
  const springTransition = prefersReduced ? GR_REDUCED_FADE : GR_SPRINGS.snappy;
  const imeGuard = useImeGuard();

  const [signals, setSignals] = useState<AgentHomeSignals>(() =>
    mergeSignals(createDefaultHomeSignals(), initialSignals),
  );
  const [mode, setMode] = useState<AgentMode>(initialCouncilTopic ? 'council' : initialMode);
  const [instruction, setInstruction] = useState('');
  const [notifyWechat, setNotifyWechat] = useState(false);

  const [isRunningMission, setIsRunningMission] = useState(false);
  const [runningInstruction, setRunningInstruction] = useState('');
  const [activeMission, setActiveMission] = useState<AgentMissionResponseDto | null>(
    initialMission,
  );
  const [missionError, setMissionError] = useState<string | null>(null);

  const [councilTopic, setCouncilTopic] = useState<string | null>(initialCouncilTopic);
  const [councilRunSeq, setCouncilRunSeq] = useState(0);

  // 原生 Web Speech 语音听写状态
  const [isListening, setIsListening] = useState(false);
  const [voiceNotice, setVoiceNotice] = useState<string | null>(null);
  const recognitionRef = useRef<SpeechRecognitionInstanceLike | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const councilSectionRef = useRef<HTMLElement | null>(null);

  // 加载四路实时信号，并在全站数据变更事件后静默刷新
  const refreshSignals = useCallback(async () => {
    try {
      const live = await fetchAgentHomeSignals();
      setSignals(mergeSignals(live, initialSignals));
    } catch {
      // fetchAgentHomeSignals 内部已做平滑回退
    }
  }, [initialSignals]);

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const live = await fetchAgentHomeSignals();
        if (active) {
          setSignals(mergeSignals(live, initialSignals));
        }
      } catch {
        // 保持已有回退信号
      }
    })();
    return () => {
      active = false;
    };
  }, [initialSignals]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleMutated = () => {
      void refreshSignals();
    };
    window.addEventListener('goalroute:data-mutated', handleMutated);
    return () => {
      window.removeEventListener('goalroute:data-mutated', handleMutated);
    };
  }, [refreshSignals]);

  useEffect(() => {
    return () => {
      if (recognitionRef.current) {
        try {
          recognitionRef.current.stop();
        } catch {
          // ignore
        }
        recognitionRef.current = null;
      }
    };
  }, []);

  // 同步外部受控预览状态（仅在初始预览属性切换时生效）
  useEffect(() => {
    if (initialMission !== undefined) {
      setActiveMission(initialMission);
    }
  }, [initialMission]);

  useEffect(() => {
    if (initialCouncilTopic !== undefined) {
      setCouncilTopic(initialCouncilTopic);
      if (initialCouncilTopic) {
        setMode('council');
      }
    }
  }, [initialCouncilTopic]);

  // 触发圆桌开麦后平滑滚动到内嵌圆桌区域，体验闭环自然
  useEffect(() => {
    if (!councilTopic || councilRunSeq === 0) return;
    if (typeof window === 'undefined') return;
    const rafId = window.requestAnimationFrame(() => {
      const node = councilSectionRef.current;
      if (node && typeof node.scrollIntoView === 'function') {
        node.scrollIntoView({
          behavior: prefersReduced ? 'auto' : 'smooth',
          block: 'nearest',
        });
      }
    });
    return () => window.cancelAnimationFrame(rafId);
  }, [councilTopic, councilRunSeq, prefersReduced]);

  const activeModeConfig = useMemo(
    () => MODE_OPTIONS.find((item) => item.id === mode) ?? MODE_OPTIONS[0],
    [mode],
  );

  const orbState: OrbState = isListening
    ? 'listening'
    : isRunningMission
      ? 'running'
      : mode === 'council' || Boolean(councilTopic)
        ? 'council'
        : 'idle';

  const triggerCouncil = useCallback(
    (topicText: string) => {
      const cleaned = topicText.trim();
      if (!cleaned) return;
      setMode('council');
      setActiveMission(null);
      setMissionError(null);
      onOpenCouncil?.(cleaned);
      if (!onOpenCouncil || embedCouncilInline) {
        setCouncilTopic(cleaned);
        setCouncilRunSeq((seq) => seq + 1);
      }
    },
    [embedCouncilInline, onOpenCouncil],
  );

  const executeMission = useCallback(
    async (text: string, targetMode: AgentMode) => {
      const cleaned = text.trim();
      if (!cleaned) {
        textareaRef.current?.focus();
        setVoiceNotice('请先输入你想推进的事项，或直接点选下方快捷场景。');
        return;
      }

      setVoiceNotice(null);
      setMissionError(null);

      if (targetMode === 'council') {
        triggerCouncil(cleaned);
        return;
      }

      setCouncilTopic(null);
      setIsRunningMission(true);
      setRunningInstruction(cleaned);
      setActiveMission(null);

      try {
        const result = await runAgentMission({
          instruction: cleaned,
          goalId: activeGoalId,
          reasoningDepth: targetMode === 'deep' ? 'deep' : 'fast',
          notifyWechat,
        });
        setActiveMission(result);
        onMissionComplete?.(result);
      } catch {
        setMissionError('本次推演未能完成，请稍后重试或切换快捷场景。');
      } finally {
        setIsRunningMission(false);
      }
    },
    [activeGoalId, notifyWechat, onMissionComplete, triggerCouncil],
  );

  const handleSubmit = () => {
    if (isRunningMission) return;
    void executeMission(instruction, mode);
  };

  const handleChipClick = (chip: QuickScenarioChip) => {
    setMode(chip.mode);
    setInstruction(chip.prompt);
    void executeMission(chip.prompt, chip.mode);
  };

  const handleToggleVoice = () => {
    setVoiceNotice(null);

    if (isListening && recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // ignore
      }
      setIsListening(false);
      return;
    }

    if (typeof window === 'undefined') {
      setVoiceNotice('当前环境暂不支持语音听写，请直接键入文字指令。');
      return;
    }

    const speechWindow = window as SpeechEnabledWindow;
    const SpeechCtor = speechWindow.SpeechRecognition ?? speechWindow.webkitSpeechRecognition;
    if (!SpeechCtor) {
      setVoiceNotice('当前浏览器暂不支持原生语音听写，你可以直接键入指令或使用系统听写。');
      return;
    }

    try {
      const recognition = new SpeechCtor();
      recognition.lang = 'zh-CN';
      recognition.continuous = false;
      recognition.interimResults = true;

      recognition.onstart = () => {
        setIsListening(true);
      };
      recognition.onend = () => {
        setIsListening(false);
        recognitionRef.current = null;
      };
      recognition.onerror = (event) => {
        setIsListening(false);
        recognitionRef.current = null;
        if (event?.error === 'not-allowed' || event?.error === 'service-not-allowed') {
          setVoiceNotice('未获得麦克风权限，请在浏览器地址栏允许访问麦克风后重试。');
        } else if (event?.error === 'no-speech') {
          setVoiceNotice('未检测到清晰语音，点击麦克风可重新开始听写。');
        } else {
          setVoiceNotice('语音听写暂时中断，你可以继续直接键入指令。');
        }
      };
      recognition.onresult = (event) => {
        const transcripts: string[] = [];
        for (let i = 0; i < event.results.length; i += 1) {
          const text = event.results[i]?.[0]?.transcript?.trim();
          if (text) transcripts.push(text);
        }
        if (transcripts.length > 0) {
          const merged = transcripts.join('');
          setInstruction(merged);
        }
      };

      recognitionRef.current = recognition;
      recognition.start();
    } catch {
      setIsListening(false);
      setVoiceNotice('无法启动语音听写，请检查浏览器麦克风设置或直接输入文字。');
    }
  };

  const { metrics } = signals;
  const loadDotClass =
    metrics.weeklyLoadPercent >= 95
      ? 'bg-[var(--gr-rose)]'
      : metrics.weeklyLoadPercent >= 82
        ? 'bg-[var(--gr-amber)]'
        : 'bg-[var(--gr-emerald)]';

  const energyDotClass =
    metrics.energyLevel === 'peak'
      ? 'bg-[var(--gr-accent)]'
      : metrics.energyLevel === 'steady'
        ? 'bg-[var(--gr-cyan)]'
        : 'bg-[var(--gr-emerald)]';

  const greetingHeading = userName
    ? `${resolveGreetingPrefix()}，${userName}，此刻正值${metrics.energyLabel}`
    : `${resolveGreetingPrefix()}，此刻正值你的${metrics.energyLabel}`;

  const greetingSubtitle =
    metrics.weeklyLoadPercent >= 90
      ? `本周节奏负荷已达 ${metrics.weeklyLoadPercent}%，建议先守住唯一核心交付，其余事务交给我来帮你轻盈挪位。`
      : `本周负荷 ${metrics.weeklyLoadPercent}% 仍有余量，先把最清醒的时间留给主干交付，其余安排随时吩咐我处理。`;

  return (
    <div className={`gr-home-root w-full ${className}`}>
      {/* ==================== 1. 顶部轻盈单行精力指标带（零 4 格 KPI 大框） ==================== */}
      <header
        aria-label="本周精力与推进指标带"
        className="border-b border-[var(--gr-border)] px-4 py-3 sm:px-6"
      >
        <div className="gr-home-rhythm-strip mx-auto max-w-[1040px]">
          <div className="inline-flex items-center gap-2 whitespace-nowrap">
            <span className={`h-1.5 w-1.5 rounded-full ${loadDotClass}`} aria-hidden="true" />
            <span className="text-[13px] text-[var(--gr-ink-3)]">本周节奏负荷</span>
            <span className="tabular-nums text-[15px] font-semibold text-[var(--gr-ink-1)]">
              {metrics.weeklyLoadPercent}%
            </span>
            <span className="gr-home-rhythm-hint tabular-nums text-[13px] text-[var(--gr-ink-3)]">
              {metrics.weeklyPlannedHours} / {metrics.weeklyBudgetHours} 小时
            </span>
          </div>

          <span
            className="gr-home-rhythm-divider h-3.5 w-px shrink-0 bg-[var(--gr-border-strong)]"
            aria-hidden="true"
          />

          <div className="inline-flex items-center gap-2 whitespace-nowrap">
            <span className={`h-1.5 w-1.5 rounded-full ${energyDotClass}`} aria-hidden="true" />
            <span className="text-[13px] text-[var(--gr-ink-3)]">当前精力状态</span>
            <span className="text-[14.5px] font-medium text-[var(--gr-ink-1)]">
              {metrics.energyLabel}
            </span>
            <span className="gr-home-rhythm-hint tabular-nums text-[13px] text-[var(--gr-ink-3)]">
              {metrics.energyWindowHint}
            </span>
          </div>

          <span
            className="gr-home-rhythm-divider h-3.5 w-px shrink-0 bg-[var(--gr-border-strong)]"
            aria-hidden="true"
          />

          <div className="inline-flex items-center gap-2 whitespace-nowrap">
            <span
              className="h-1.5 w-1.5 rounded-full bg-[var(--gr-emerald)]"
              aria-hidden="true"
            />
            <span className="text-[13px] text-[var(--gr-ink-3)]">连续推进天数</span>
            <span className="tabular-nums text-[15px] font-semibold text-[var(--gr-ink-1)]">
              {metrics.streakDays} 天
            </span>
            <span className="gr-home-rhythm-hint text-[13px] text-[var(--gr-ink-3)]">
              节奏稳定
            </span>
          </div>
        </div>
      </header>

      {/* ==================== 2. 主画布内容区 ==================== */}
      <div className="gr-home-hero-backdrop mx-auto max-w-[1040px] space-y-8 px-4 pt-6 pb-12 sm:px-6 sm:pt-7">
        {/* Hero 居中 Personal Agent 指挥台 */}
        <section aria-label="个人助手指挥台" className="mx-auto flex max-w-[740px] flex-col items-center">
          {/* 居中呼吸光核（支持 orbSlot 复用全局 LivingEnergyOrb） */}
          <div className="mb-3.5 flex items-center justify-center" data-testid="agent-home-orb-slot">
            {orbSlot ?? <EnergyOrbFallback state={orbState} size={68} />}
          </div>

          {/* 温暖主动问候 */}
          <h1 className="text-center text-[28px] font-semibold leading-[1.3] tracking-[-0.025em] text-[var(--gr-ink-1)]">
            {greetingHeading}
          </h1>
          <p className="mt-2 max-w-[600px] text-center text-[15px] leading-[1.65] text-[var(--gr-ink-2)]">
            {greetingSubtitle}
          </p>

          {/* Raycast / Claude 级居中大指挥框 */}
          <div
            data-mode={mode}
            className="gr-home-composer mt-5 w-full rounded-[16px]"
          >
            <div className="px-5 pt-4.5 pb-2.5">
              <label htmlFor="gr-agent-home-command-input" className="sr-only">
                向个人助手发出指令
              </label>
              <textarea
                id="gr-agent-home-command-input"
                ref={textareaRef}
                rows={2}
                value={instruction}
                onChange={(event) => {
                  setInstruction(event.target.value);
                  if (voiceNotice) setVoiceNotice(null);
                }}
                onCompositionStart={imeGuard.onCompositionStart}
                onCompositionEnd={imeGuard.onCompositionEnd}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' && !event.shiftKey) {
                    if (imeGuard.isImeEvent(event)) return;
                    event.preventDefault();
                    handleSubmit();
                  }
                }}
                placeholder={activeModeConfig.placeholder}
                className="w-full resize-none bg-transparent text-[15px] leading-[1.65] text-[var(--gr-ink-1)] placeholder:text-[var(--gr-ink-3)] focus:outline-none"
              />
            </div>

            {/* 极轻内收分隔线（保留 Claude 整块瓷面手感） */}
            <div className="mx-4 border-t border-[var(--gr-border)] opacity-70" aria-hidden="true" />

            {/* 框内统一底栏：三模式弹簧切换 + 微信轻胶囊 + 语音听写 + 主提交 */}
            <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5">
              {/* Motion 14 layoutId 三模式切换 */}
              <div
                role="tablist"
                aria-label="选择个人助手协作模式"
                className="gr-home-mode-rail inline-flex items-center rounded-[10px] p-1"
              >
                {MODE_OPTIONS.map((option) => {
                  const selected = mode === option.id;
                  return (
                    <button
                      key={option.id}
                      type="button"
                      role="tab"
                      aria-selected={selected}
                      onClick={() => setMode(option.id)}
                      className={`relative inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-[7px] px-3 text-[13.5px] font-medium transition-colors ${
                        selected
                          ? 'text-[var(--gr-ink-1)]'
                          : 'text-[var(--gr-ink-2)] hover:text-[var(--gr-ink-1)]'
                      }`}
                    >
                      {selected && (
                        <motion.span
                          layoutId="gr-home-mode-pill"
                          transition={springTransition}
                          className="gr-home-mode-pill absolute inset-0 rounded-[7px]"
                          aria-hidden="true"
                        />
                      )}
                      <span className="relative z-10 inline-flex items-center gap-1.5">
                        {option.id === 'fast' ? (
                          <Zap className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                        ) : option.id === 'deep' ? (
                          <Compass className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                        ) : (
                          <Users className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                        )}
                        <span>{option.label}</span>
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* 右侧轻量操作组 */}
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  role="switch"
                  aria-checked={notifyWechat}
                  onClick={() => setNotifyWechat((prev) => !prev)}
                  className={`inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border px-3 text-[13px] font-medium transition-colors ${
                    notifyWechat
                      ? 'border-[var(--gr-emerald-border)] bg-[var(--gr-emerald-soft)] text-[var(--gr-emerald)]'
                      : 'border-[var(--gr-border)] bg-transparent text-[var(--gr-ink-2)] hover:border-[var(--gr-border-strong)] hover:text-[var(--gr-ink-1)]'
                  }`}
                >
                  <MessageCircle className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                  <span>同步推微信</span>
                </button>

                <button
                  type="button"
                  onClick={handleToggleVoice}
                  aria-pressed={isListening}
                  aria-label={isListening ? '停止语音听写' : '开启语音听写'}
                  className={`inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-[8px] border px-2.5 text-[13px] font-medium transition-colors ${
                    isListening
                      ? 'border-[var(--gr-accent-border)] bg-[var(--gr-accent-soft)] text-[var(--gr-accent-text)]'
                      : 'border-[var(--gr-border)] bg-transparent text-[var(--gr-ink-2)] hover:border-[var(--gr-border-strong)] hover:text-[var(--gr-ink-1)]'
                  }`}
                >
                  {isListening ? (
                    <>
                      <span
                        className="h-2 w-2 animate-pulse rounded-full bg-[var(--gr-accent)]"
                        aria-hidden="true"
                      />
                      <MicOff className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
                      <span>正在听写</span>
                    </>
                  ) : (
                    <>
                      <Mic className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
                      <span>语音</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={handleSubmit}
                  disabled={isRunningMission}
                  className="gr-cta-primary inline-flex h-8 cursor-pointer items-center gap-1.5 px-3.5 text-[13.5px] font-medium"
                >
                  {isRunningMission ? (
                    <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.5} aria-hidden="true" />
                  ) : mode === 'council' ? (
                    <Sparkles className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
                  ) : (
                    <ArrowUp className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                  )}
                  <span>{activeModeConfig.submitLabel}</span>
                </button>
              </div>
            </div>
          </div>

          {/* 语音或输入轻提示条（非阻断、高对比中文） */}
          <AnimatePresence>
            {(voiceNotice || missionError) && (
              <motion.div
                initial={{ opacity: 0, y: -4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={GR_REDUCED_FADE}
                role="status"
                aria-live="polite"
                className="mt-3 flex w-full items-center justify-between gap-3 rounded-[10px] border border-[var(--gr-border-strong)] bg-[var(--bg-surface)] px-3.5 py-2 text-[13.5px] leading-[1.55] text-[var(--gr-ink-2)]"
              >
                <span>{voiceNotice ?? missionError}</span>
                <button
                  type="button"
                  aria-label="关闭提示"
                  onClick={() => {
                    setVoiceNotice(null);
                    setMissionError(null);
                  }}
                  className="inline-flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-[6px] text-[var(--gr-ink-2)] hover:text-[var(--gr-ink-1)]"
                >
                  <X className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                </button>
              </motion.div>
            )}
          </AnimatePresence>

          {/* 4 枚高价值中文场景快捷芯片（1440px / 1060px 单行收束，极窄屏 2×2 对称折行） */}
          <div
            aria-label="常用场景快捷指令"
            className="gr-home-chips-row mt-3.5"
          >
            {QUICK_SCENARIO_CHIPS.map((chip) => (
              <button
                key={chip.id}
                type="button"
                onClick={() => handleChipClick(chip)}
                className="inline-flex h-9 cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-full border border-[var(--gr-border)] bg-[var(--bg-surface)] px-3.5 text-[13px] font-medium text-[var(--gr-ink-2)] transition-colors hover:border-[var(--gr-border-strong)] hover:bg-[var(--gr-surface-subtle)] hover:text-[var(--gr-ink-1)]"
              >
                {chip.icon === 'replan' ? (
                  <CalendarRange className="h-3.5 w-3.5 shrink-0 text-[var(--gr-ink-3)]" strokeWidth={1.5} aria-hidden="true" />
                ) : chip.icon === 'micro' ? (
                  <ListChecks className="h-3.5 w-3.5 shrink-0 text-[var(--gr-ink-3)]" strokeWidth={1.5} aria-hidden="true" />
                ) : chip.icon === 'council' ? (
                  <Users className="h-3.5 w-3.5 shrink-0 text-[var(--gr-ink-3)]" strokeWidth={1.5} aria-hidden="true" />
                ) : (
                  <Sun className="h-3.5 w-3.5 shrink-0 text-[var(--gr-ink-3)]" strokeWidth={1.5} aria-hidden="true" />
                )}
                <span>{chip.label}</span>
              </button>
            ))}
          </div>
        </section>

        {/* ==================== 3. 实时展开区：任务轨迹 / 内置四专家圆桌剧场 ==================== */}
        <AnimatePresence mode="wait">
          {(isRunningMission || activeMission) && (
            <MissionRunnerCard
              key={activeMission?.missionId ?? 'running-mission'}
              mission={activeMission}
              isRunning={isRunningMission}
              runningInstruction={runningInstruction}
              onClose={() => {
                setActiveMission(null);
                setIsRunningMission(false);
              }}
              onReviewProposal={onReviewProposal}
              onStartFocus={onStartFocus}
              onOpenSandbox={onOpenSandbox}
              onOpenConnect={onOpenConnect}
            />
          )}

          {!isRunningMission && !activeMission && councilTopic && (
            <motion.section
              ref={councilSectionRef}
              key={`council-${councilRunSeq}`}
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={springTransition}
              aria-label="四专家圆桌智囊团"
              className="mx-auto w-full space-y-2.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 px-1">
                <div className="inline-flex items-center gap-2 text-[13.5px] font-medium text-[var(--gr-ink-2)]">
                  <span
                    className="h-1.5 w-1.5 rounded-full bg-[var(--gr-ai)]"
                    aria-hidden="true"
                  />
                  <span>四专家圆桌已就位，可直接切换风格或将共识转为待审变更单</span>
                </div>
                <button
                  type="button"
                  onClick={() => setCouncilTopic(null)}
                  className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-[8px] border border-[var(--gr-border-strong)] bg-[var(--bg-surface)] px-3 text-[13px] font-medium text-[var(--gr-ink-1)] transition-colors hover:bg-[var(--gr-surface-subtle)]"
                >
                  <X className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                  <span>收起圆桌</span>
                </button>
              </div>

              <CouncilTheaterPanel
                initialTopic={councilTopic}
                autoStart={true}
                goalId={activeGoalId}
                weeklyBudgetMinutes={weeklyBudgetMinutes}
                dark={dark}
                compact={true}
                onProposalCreated={(result) => {
                  void refreshSignals();
                  if (result.proposalId) {
                    onReviewProposal?.(result.proposalId, result.goalId);
                  }
                }}
                onReviewProposal={onReviewProposal}
                onClose={() => setCouncilTopic(null)}
              />
            </motion.section>
          )}
        </AnimatePresence>

        {/* ==================== 4. 下方单主角焦点极净双栏 ==================== */}
        <EnergyDailyDeck
          primaryFocus={signals.primaryFocus}
          nextTasks={signals.nextTasks}
          alerts={signals.alerts}
          pendingInboxCount={signals.pendingInboxCount}
          pendingInboxSummary={signals.pendingInboxSummary}
          routines={signals.routines}
          onStartFocus={onStartFocus}
          onOpenSandbox={onOpenSandbox}
          onOpenCouncil={triggerCouncil}
          onOpenInbox={onOpenInbox}
          onOpenRoutines={onOpenRoutines}
        />
      </div>
    </div>
  );
}
