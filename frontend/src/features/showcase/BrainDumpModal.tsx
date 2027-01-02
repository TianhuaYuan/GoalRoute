import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  CalendarClock,
  CheckCircle2,
  FileText,
  HeartPulse,
  Info,
  ListTodo,
  Loader2,
  SendHorizontal,
  ShieldCheck,
  SlidersHorizontal,
  Target,
  Trash2,
  X,
} from 'lucide-react';
import { LivingEnergyOrb, type EnergyOrbState } from '@/components/brand';
import { cn } from '@/lib/utils';
import {
  SHOWCASE_SPRINGS,
  TechHoodDisclosure,
  TextShimmer,
  VoiceWaveButton,
} from './ShowcasePrimitives';
import { DEMO_VOICE_PRESET_META, captureVoiceDump } from './benchmarkApi';
import type { ShowcaseThemeMode, VoiceCapturedAction, VoiceCaptureResponse } from './types';

export interface BrainDumpModalProps {
  open: boolean;
  onClose: () => void;
  onDispatchActions?: (actions: VoiceCapturedAction[]) => void;
  apiBaseUrl?: string;
  className?: string;
}

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  readonly isFinal: boolean;
  readonly length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  readonly resultIndex: number;
  readonly results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionErrorEventLike {
  readonly error?: string;
}

interface SpeechRecognitionInstanceLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechRecognitionCtorLike = new () => SpeechRecognitionInstanceLike;

interface SpeechWindow extends Window {
  SpeechRecognition?: SpeechRecognitionCtorLike;
  webkitSpeechRecognition?: SpeechRecognitionCtorLike;
}

function getSpeechRecognitionCtor(): SpeechRecognitionCtorLike | null {
  if (typeof window === 'undefined') return null;
  const win = window as SpeechWindow;
  return win.SpeechRecognition ?? win.webkitSpeechRecognition ?? null;
}

function readDocumentThemeMode(): ShowcaseThemeMode {
  if (typeof document === 'undefined') return 'dark';
  const root = document.documentElement;
  if (root.dataset.theme === 'light') return 'light';
  if (root.dataset.theme === 'dark') return 'dark';
  if (root.classList.contains('light') && !root.classList.contains('dark')) return 'light';
  return 'dark';
}

function formatElapsed(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function pickGroupIcon(goalDomain: string, goalTitle: string) {
  if (/健康|作息|恢复|运动/.test(`${goalDomain}${goalTitle}`)) return HeartPulse;
  if (/导师|固定|会议|沟通/.test(`${goalDomain}${goalTitle}`)) return CalendarClock;
  if (/算法|工程|复盘|技术/.test(`${goalDomain}${goalTitle}`)) return ListTodo;
  return Target;
}

export function BrainDumpModal({
  open,
  onClose,
  onDispatchActions,
  apiBaseUrl,
  className,
}: BrainDumpModalProps) {
  const titleId = useId();
  const prefersReducedMotion = Boolean(useReducedMotion());

  const [themeMode, setThemeMode] = useState<ShowcaseThemeMode>(readDocumentThemeMode);
  const [speechSupported, setSpeechSupported] = useState<boolean>(() =>
    Boolean(getSpeechRecognitionCtor()),
  );
  const [isRecording, setIsRecording] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [audioLevel, setAudioLevel] = useState(0.28);
  const [activePresetIdx, setActivePresetIdx] = useState(0);
  const [transcript, setTranscript] = useState('');
  const [interimText, setInterimText] = useState('');
  const [voiceHint, setVoiceHint] = useState<string | null>(null);

  const [isParsing, setIsParsing] = useState(false);
  const [parseResult, setParseResult] = useState<VoiceCaptureResponse | null>(null);
  const [actions, setActions] = useState<VoiceCapturedAction[]>([]);
  const [dispatchedCount, setDispatchedCount] = useState<number | null>(null);

  const recognitionRef = useRef<SpeechRecognitionInstanceLike | null>(null);
  const parseSeqRef = useRef(0);
  const baseTranscriptRef = useRef('');

  useEffect(() => {
    if (!open) return;
    setThemeMode(readDocumentThemeMode());
    setSpeechSupported(Boolean(getSpeechRecognitionCtor()));
  }, [open]);

  useEffect(() => {
    if (typeof document === 'undefined' || typeof MutationObserver === 'undefined') return;
    const root = document.documentElement;
    const observer = new MutationObserver(() => {
      setThemeMode(readDocumentThemeMode());
    });
    observer.observe(root, {
      attributes: true,
      attributeFilter: ['data-theme', 'class'],
    });
    return () => observer.disconnect();
  }, []);

  const stopRecording = useCallback(() => {
    if (recognitionRef.current) {
      try {
        recognitionRef.current.onresult = null;
        recognitionRef.current.onerror = null;
        recognitionRef.current.onend = null;
        recognitionRef.current.stop();
      } catch {
        // 忽略重复停止异常
      }
      recognitionRef.current = null;
    }
    setIsRecording(false);
    setInterimText('');
    setAudioLevel(0.22);
  }, []);

  useEffect(() => {
    if (!open) {
      stopRecording();
    }
    return () => {
      stopRecording();
    };
  }, [open, stopRecording]);

  useEffect(() => {
    if (!isRecording) return;
    const secTimer = globalThis.setInterval(() => {
      setElapsedSeconds((prev) => prev + 1);
    }, 1000);
    const levelTimer = globalThis.setInterval(() => {
      setAudioLevel(0.38 + Math.random() * 0.56);
    }, 160);
    return () => {
      globalThis.clearInterval(secTimer);
      globalThis.clearInterval(levelTimer);
    };
  }, [isRecording]);

  const runVoiceCapture = useCallback(
    async (text: string) => {
      const cleaned = text.trim();
      if (!cleaned) return;
      const seq = parseSeqRef.current + 1;
      parseSeqRef.current = seq;

      setDispatchedCount(null);
      setIsParsing(true);
      try {
        const res = await captureVoiceDump(cleaned, apiBaseUrl);
        if (parseSeqRef.current !== seq) return;
        setParseResult(res);
        setActions(
          res.actions.map((item) => ({
            ...item,
            selected: item.selected ?? true,
          })),
        );
      } finally {
        if (parseSeqRef.current === seq) {
          setIsParsing(false);
        }
      }
    },
    [apiBaseUrl],
  );

  const handleToggleRecording = useCallback(() => {
    if (isRecording) {
      stopRecording();
      const merged = `${transcript}${interimText}`.trim();
      if (merged) {
        setTranscript(merged);
        void runVoiceCapture(merged);
      }
      return;
    }

    const SpeechCtor = getSpeechRecognitionCtor();
    if (!SpeechCtor) {
      setSpeechSupported(false);
      setVoiceHint('当前浏览器暂未开启语音识别，可直接点击「填入示例语音文案」体验自动拆解。');
      return;
    }

    try {
      const recognition = new SpeechCtor();
      recognition.lang = 'zh-CN';
      recognition.continuous = true;
      recognition.interimResults = true;
      baseTranscriptRef.current = transcript.trim();

      recognition.onresult = (event: SpeechRecognitionEventLike) => {
        let finalSegment = '';
        let interimSegment = '';
        for (let i = event.resultIndex; i < event.results.length; i += 1) {
          const res = event.results[i];
          const text = res[0]?.transcript ?? '';
          if (res.isFinal) {
            finalSegment += text;
          } else {
            interimSegment += text;
          }
        }
        if (finalSegment) {
          baseTranscriptRef.current = `${baseTranscriptRef.current}${finalSegment}`;
          setTranscript(baseTranscriptRef.current);
        }
        setInterimText(interimSegment);
        setAudioLevel(0.78);
      };

      recognition.onerror = (event: SpeechRecognitionErrorEventLike) => {
        stopRecording();
        const code = event.error ?? 'unavailable';
        setVoiceHint(
          code === 'not-allowed'
            ? '麦克风权限未开启，可直接点击「填入示例语音文案」或手动编辑文字。'
            : '语音采集暂时不可用，已为你准备好一键「填入示例语音文案」体验通道。',
        );
      };

      recognition.onend = () => {
        recognitionRef.current = null;
        setIsRecording(false);
        setInterimText('');
      };

      recognitionRef.current = recognition;
      setVoiceHint(null);
      setElapsedSeconds(0);
      setIsRecording(true);
      recognition.start();
    } catch {
      stopRecording();
      setVoiceHint('无法启动本地麦克风识别，可直接点击「填入示例语音文案」体验拆解流程。');
    }
  }, [interimText, isRecording, runVoiceCapture, stopRecording, transcript]);

  const handleApplyPreset = useCallback(
    (index: number) => {
      stopRecording();
      const preset = DEMO_VOICE_PRESET_META[index % DEMO_VOICE_PRESET_META.length];
      setActivePresetIdx(index % DEMO_VOICE_PRESET_META.length);
      setTranscript(preset.transcript);
      setInterimText('');
      setVoiceHint(null);
      void runVoiceCapture(preset.transcript);
    },
    [runVoiceCapture, stopRecording],
  );

  const handleFillDemoClick = useCallback(() => {
    handleApplyPreset(activePresetIdx);
  }, [activePresetIdx, handleApplyPreset]);

  const handleToggleAction = useCallback((actionId: string) => {
    setDispatchedCount(null);
    setActions((prev) =>
      prev.map((item) =>
        item.id === actionId ? { ...item, selected: !(item.selected ?? true) } : item,
      ),
    );
  }, []);

  const selectedActions = useMemo(
    () => actions.filter((item) => item.selected !== false),
    [actions],
  );

  const handleToggleAll = useCallback(() => {
    const allSelected = actions.length > 0 && selectedActions.length === actions.length;
    setDispatchedCount(null);
    setActions((prev) => prev.map((item) => ({ ...item, selected: !allSelected })));
  }, [actions.length, selectedActions.length]);

  const handleClear = useCallback(() => {
    stopRecording();
    parseSeqRef.current += 1;
    setTranscript('');
    setInterimText('');
    setParseResult(null);
    setActions([]);
    setIsParsing(false);
    setDispatchedCount(null);
    setElapsedSeconds(0);
  }, [stopRecording]);

  const handleDispatch = useCallback(() => {
    if (selectedActions.length === 0) return;
    onDispatchActions?.(selectedActions);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent('goalroute:data-mutated', {
          detail: {
            source: 'brain-dump',
            count: selectedActions.length,
            actions: selectedActions,
          },
        }),
      );
    }
    setDispatchedCount(selectedActions.length);
  }, [onDispatchActions, selectedActions]);

  // Esc 关闭与 ⌘↵ / Ctrl+↵ 快捷分发
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
        return;
      }
      if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
        event.preventDefault();
        if (selectedActions.length > 0) {
          handleDispatch();
        } else if (transcript.trim() && !isParsing) {
          void runVoiceCapture(transcript);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    handleDispatch,
    isParsing,
    onClose,
    open,
    runVoiceCapture,
    selectedActions.length,
    transcript,
  ]);

  const groupedActions = useMemo(() => {
    const groups: Array<{
      goalTitle: string;
      goalDomain: string;
      items: VoiceCapturedAction[];
    }> = [];
    const indexByGoal = new Map<string, number>();

    for (const item of actions) {
      const existingIndex = indexByGoal.get(item.goalTitle);
      if (existingIndex === undefined) {
        indexByGoal.set(item.goalTitle, groups.length);
        groups.push({
          goalTitle: item.goalTitle,
          goalDomain: item.goalDomain,
          items: [item],
        });
      } else {
        groups[existingIndex].items.push(item);
      }
    }
    return groups;
  }, [actions]);

  const orbState: EnergyOrbState = useMemo(() => {
    if (dispatchedCount !== null) return 'celebrating';
    if (isParsing) return 'thinking';
    if (isRecording) return 'focused';
    if (voiceHint) return 'alert';
    return 'idle';
  }, [dispatchedCount, isParsing, isRecording, voiceHint]);

  const isDark = themeMode === 'dark';
  const semanticGreen = 'var(--gr-sc-pass-ink)';
  const displayTranscript = interimText ? `${transcript}${interimText}` : transcript;

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key="brain-dump-backdrop"
          initial={prefersReducedMotion ? false : { opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              onClose();
            }
          }}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 backdrop-blur-[6px]"
          style={{
            backgroundColor: 'var(--gr-sc-modal-backdrop)',
          }}
        >
          {/* 严格双层磨砂玻璃弹窗外壳 */}
          <motion.div
            key="brain-dump-shell"
            initial={prefersReducedMotion ? false : { opacity: 0, scale: 0.97, y: 10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.98, y: 6 }}
            transition={SHOWCASE_SPRINGS.popover}
            className={cn(
              'w-[calc(100vw-32px)] max-w-[680px] rounded-[22px] p-1.5',
              className,
            )}
            style={{
              backgroundColor: 'var(--gr-sc-modal-shell-bg)',
              boxShadow: 'inset 0 0 0 1px var(--gr-sc-modal-shell-ring)',
            }}
          >
            {/* 内核画布面板 */}
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby={titleId}
              className="flex max-h-[min(86vh,780px)] flex-col overflow-hidden rounded-[17px] backdrop-blur-2xl backdrop-saturate-150"
              style={{
                backgroundColor: 'var(--gr-sc-modal-core-bg)',
                border: '1px solid var(--gr-sc-modal-core-border)',
                boxShadow: 'var(--gr-sc-modal-core-shadow)',
              }}
            >
              {/* 顶栏 */}
              <div
                className="flex items-center justify-between gap-3 border-b px-5 py-4"
                style={{ borderColor: 'var(--gr-border)' }}
              >
                <div className="flex min-w-0 items-center gap-3">
                  <LivingEnergyOrb state={orbState} size="sm" />
                  <div className="min-w-0">
                    <h2
                      id={titleId}
                      className="truncate text-[16px] font-semibold tracking-[-0.015em]"
                      style={{ color: 'var(--gr-ink-1)' }}
                    >
                      语音倾倒箱
                    </h2>
                    <p
                      className="truncate text-[13px]"
                      style={{ color: 'var(--gr-sc-ink-muted)' }}
                    >
                      随口说出任务与时间要求，自动归类并排入日程
                    </p>
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-2.5">
                  <span
                    className="font-mono text-[13px] tabular-nums"
                    style={{ color: 'var(--gr-sc-ink-muted)' }}
                  >
                    {formatElapsed(elapsedSeconds)}
                  </span>
                  <button
                    type="button"
                    onClick={onClose}
                    aria-label="关闭语音倾倒箱"
                    className="inline-flex size-8 cursor-pointer items-center justify-center rounded-[8px] transition-colors hover:bg-[var(--bg-elevated)]"
                    style={{ color: 'var(--gr-ink-2)' }}
                  >
                    <X className="size-4" strokeWidth={1.75} aria-hidden="true" />
                  </button>
                </div>
              </div>

              {/* 可滚动主体 */}
              <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
                {/* 声波交互带 */}
                <div
                  className="rounded-[14px] border p-4"
                  style={{
                    backgroundColor: 'var(--bg-elevated)',
                    borderColor: 'var(--gr-border)',
                  }}
                >
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <VoiceWaveButton
                      recording={isRecording}
                      onToggle={handleToggleRecording}
                      label={isRecording ? '停止录音并拆解' : '开始语音倾倒'}
                      showWaveform
                      audioLevel={audioLevel}
                      elapsedLabel={
                        isRecording
                          ? '正在实时收音'
                          : speechSupported
                            ? '麦克风就绪'
                            : '可直接填入示例'
                      }
                      className="min-w-0 flex-1"
                    />

                    <button
                      type="button"
                      onClick={handleFillDemoClick}
                      className="gr-sc-cta-ghost h-10 shrink-0 rounded-[10px] px-3.5 text-[13.5px]"
                    >
                      <FileText className="size-4" strokeWidth={1.6} aria-hidden="true" />
                      <span>填入示例语音文案</span>
                    </button>
                  </div>

                  {(!speechSupported || voiceHint) && (
                    <div
                      className="mt-3 flex items-start gap-2 rounded-[10px] border px-3.5 py-2.5 text-[13px] leading-[1.6]"
                      style={{
                        backgroundColor: 'var(--bg-surface)',
                        borderColor: 'var(--gr-border)',
                        color: 'var(--gr-ink-2)',
                      }}
                    >
                      <Info
                        className="mt-0.5 size-4 shrink-0"
                        strokeWidth={1.6}
                        style={{ color: 'var(--gr-sc-accent-ink)' }}
                        aria-hidden="true"
                      />
                      <span>
                        {voiceHint ??
                          '当前环境未开启浏览器原生语音识别，点击右侧「填入示例语音文案」或任选下方示例即可立即体验。'}
                      </span>
                    </div>
                  )}

                  {/* 3 个口语示例芯片 */}
                  <div className="mt-3.5 flex flex-wrap items-center gap-2">
                    <span
                      className="text-[13px] font-medium"
                      style={{ color: 'var(--gr-sc-ink-muted)' }}
                    >
                      常用示例
                    </span>
                    {DEMO_VOICE_PRESET_META.map((preset, idx) => {
                      const isActive = idx === activePresetIdx && transcript === preset.transcript;
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() => handleApplyPreset(idx)}
                          className="inline-flex cursor-pointer items-center gap-1.5 rounded-[8px] border px-3 py-1 text-[13px] font-medium transition-colors"
                          style={
                            isActive
                              ? {
                                  backgroundColor: isDark ? '#F5A623' : '#181716',
                                  borderColor: isDark ? '#F5A623' : '#181716',
                                  color: isDark ? '#0B0D12' : '#FFFFFF',
                                }
                              : {
                                  backgroundColor: 'var(--bg-surface)',
                                  borderColor: 'var(--gr-border)',
                                  color: 'var(--gr-ink-2)',
                                }
                          }
                        >
                          <span>{preset.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* 转写与自由编辑框 */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor={`${titleId}-transcript`}
                      className="text-[13.5px] font-medium"
                      style={{ color: 'var(--gr-ink-1)' }}
                    >
                      语音转写内容（可随时修改）
                    </label>
                    <button
                      type="button"
                      disabled={isParsing || !displayTranscript.trim()}
                      onClick={() => void runVoiceCapture(displayTranscript)}
                      className="gr-sc-cta-ghost h-8 rounded-[8px] px-3 text-[13px]"
                    >
                      <SlidersHorizontal className="size-3.5" strokeWidth={1.6} aria-hidden="true" />
                      <span>智能拆解行动</span>
                    </button>
                  </div>

                  <textarea
                    id={`${titleId}-transcript`}
                    rows={3}
                    value={displayTranscript}
                    onChange={(e) => {
                      setTranscript(e.target.value);
                      setInterimText('');
                      setDispatchedCount(null);
                    }}
                    placeholder="说出或输入你的任务、截止时间和作息要求，例如：明天上午补完实验对比图，周三晚导师组会别撞车，周四傍晚慢跑四十分钟…"
                    className="gr-sc-textarea w-full resize-none rounded-[12px] border px-3.5 py-2.5 text-[14.5px] leading-[1.65] placeholder:text-[var(--gr-sc-ink-muted)] placeholder:opacity-100 outline-none transition-colors focus:border-[var(--gr-accent)]"
                    style={{
                      backgroundColor: 'var(--bg-elevated)',
                      borderColor: 'var(--gr-border-strong)',
                      color: 'var(--gr-ink-1)',
                    }}
                  />
                </div>

                {/* 解析中态 */}
                {isParsing && (
                  <div
                    className="flex items-center gap-2.5 rounded-[12px] border px-4 py-3"
                    style={{
                      backgroundColor: 'var(--bg-elevated)',
                      borderColor: 'var(--gr-accent-border)',
                    }}
                  >
                    <Loader2
                      className="size-4 shrink-0 animate-spin"
                      strokeWidth={1.75}
                      style={{ color: 'var(--gr-sc-accent-ink)' }}
                      aria-hidden="true"
                    />
                    <TextShimmer className="text-[14px] font-medium">
                      正在识别目标归属与时间冲突…
                    </TextShimmer>
                  </div>
                )}

                {/* 拆解后的跨目标分组行动卡 */}
                {!isParsing && actions.length > 0 && (
                  <div className="space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2 text-[13.5px]">
                        <span className="font-medium" style={{ color: 'var(--gr-ink-1)' }}>
                          {parseResult?.summary ?? `已拆解 ${actions.length} 项行动`}
                        </span>
                        {parseResult && (
                          <span
                            className="font-mono text-[13px] tabular-nums"
                            style={{ color: 'var(--gr-sc-ink-muted)' }}
                          >
                            {parseResult.source === 'live-api' ? '实时语义解析' : '本地即时拆解'} ·{' '}
                            {parseResult.parseLatencyMs} ms
                          </span>
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={handleToggleAll}
                        className="cursor-pointer text-[13px] font-medium underline-offset-4 hover:underline"
                        style={{ color: 'var(--gr-sc-accent-ink)' }}
                      >
                        {selectedActions.length === actions.length ? '取消全选' : '全部勾选'}
                      </button>
                    </div>

                    <div className="space-y-3.5">
                      {groupedActions.map((group) => {
                        const GroupIcon = pickGroupIcon(group.goalDomain, group.goalTitle);
                        return (
                          <div key={group.goalTitle} className="space-y-2">
                            <div className="flex items-center justify-between gap-2 px-0.5">
                              <div className="flex items-center gap-2">
                                <GroupIcon
                                  className="size-4 shrink-0"
                                  strokeWidth={1.6}
                                  style={{ color: 'var(--gr-sc-accent-ink)' }}
                                  aria-hidden="true"
                                />
                                <span
                                  className="text-[14px] font-semibold"
                                  style={{ color: 'var(--gr-ink-1)' }}
                                >
                                  {group.goalTitle}
                                </span>
                                <span
                                  className="text-[13px]"
                                  style={{ color: 'var(--gr-sc-ink-muted)' }}
                                >
                                  {group.goalDomain}
                                </span>
                              </div>
                              <span
                                className="rounded-md border px-2 py-0.5 font-mono text-[13px] tabular-nums"
                                style={{
                                  backgroundColor: 'var(--bg-elevated)',
                                  borderColor: 'var(--gr-border)',
                                  color: 'var(--gr-ink-2)',
                                }}
                              >
                                {group.items.length} 项
                              </span>
                            </div>

                            <div
                              className="divide-y divide-[var(--gr-border)] overflow-hidden rounded-[12px] border"
                              style={{
                                backgroundColor: 'var(--bg-elevated)',
                                borderColor: 'var(--gr-border)',
                              }}
                            >
                              {group.items.map((item) => {
                                const checked = item.selected !== false;
                                return (
                                  <label
                                    key={item.id}
                                    className="flex cursor-pointer items-start justify-between gap-3 border-l-2 px-3.5 py-3 transition-colors hover:bg-[var(--gr-row-hover)]"
                                    style={{
                                      borderLeftColor: checked
                                        ? 'var(--gr-accent)'
                                        : 'transparent',
                                    }}
                                  >
                                    <div className="flex min-w-0 items-start gap-3">
                                      <input
                                        type="checkbox"
                                        checked={checked}
                                        onChange={() => handleToggleAction(item.id)}
                                        className="mt-1 size-4 shrink-0 cursor-pointer accent-[#A83D1B] dark:accent-[#F5A623]"
                                      />
                                      <div className="min-w-0 space-y-1">
                                        <div
                                          className="text-[14.5px] font-medium leading-[1.45]"
                                          style={{
                                            color: checked
                                              ? 'var(--gr-ink-1)'
                                              : 'var(--gr-ink-2)',
                                          }}
                                        >
                                          {item.actionTitle}
                                        </div>
                                        <div
                                          className="flex items-center gap-1.5 text-[13px]"
                                          style={{ color: 'var(--gr-sc-ink-muted)' }}
                                        >
                                          <ShieldCheck
                                            className="size-3.5 shrink-0"
                                            strokeWidth={1.6}
                                            aria-hidden="true"
                                          />
                                          <span className="truncate">{item.constraintNote}</span>
                                        </div>
                                      </div>
                                    </div>

                                    <div
                                      className="shrink-0 text-right font-mono text-[13px] tabular-nums"
                                      style={{ color: 'var(--gr-sc-ink-muted)' }}
                                    >
                                      <div
                                        className="font-medium"
                                        style={{ color: 'var(--gr-ink-1)' }}
                                      >
                                        {item.estimatedMinutes} 分钟
                                      </div>
                                      <div className="mt-0.5">{item.suggestedSlot}</div>
                                    </div>
                                  </label>
                                );
                              })}
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    {parseResult && (
                      <TechHoodDisclosure
                        title="展开技术明细"
                        summary="意图分句、跨目标归类与防碰撞时段校验记录"
                      >
                        <p
                          className="text-[13.5px] leading-[1.65]"
                          style={{ color: 'var(--gr-ink-2)' }}
                        >
                          {parseResult.techDetail}
                        </p>
                      </TechHoodDisclosure>
                    )}
                  </div>
                )}
              </div>

              {/* 底栏 */}
              <div
                className="flex flex-wrap items-center justify-between gap-3 border-t px-5 py-3.5"
                style={{ borderColor: 'var(--gr-border)' }}
              >
                <div className="flex flex-wrap items-center gap-2 text-[13.5px]">
                  {dispatchedCount !== null ? (
                    <span
                      role="status"
                      className="inline-flex items-center gap-1.5 font-medium"
                      style={{ color: semanticGreen }}
                    >
                      <CheckCircle2 className="size-4" strokeWidth={1.75} aria-hidden="true" />
                      <span>已分发 {dispatchedCount} 项行动至工作台排期队列</span>
                    </span>
                  ) : (
                    <span
                      className="font-mono tabular-nums"
                      style={{ color: 'var(--gr-ink-2)' }}
                    >
                      已选 {selectedActions.length} / {actions.length} 项
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-2.5">
                  <button
                    type="button"
                    onClick={handleClear}
                    disabled={!displayTranscript && actions.length === 0}
                    className="gr-sc-cta-ghost h-9 rounded-[9px] px-3.5 text-[13.5px]"
                  >
                    <Trash2 className="size-4" strokeWidth={1.6} aria-hidden="true" />
                    <span>清空</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleDispatch}
                    disabled={selectedActions.length === 0}
                    className="gr-sc-cta-primary h-9 rounded-[9px] px-4 text-[13.5px]"
                  >
                    <SendHorizontal className="size-4" strokeWidth={1.75} aria-hidden="true" />
                    <span>确认分发选中行动</span>
                  </button>
                </div>
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
