import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type ComponentType,
  type KeyboardEvent,
} from 'react';
import { motion, useReducedMotion } from 'motion/react';
import {
  Flame,
  LifeBuoy,
  Loader2,
  Scale,
  Send,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { useImeGuard } from '../../shared/hooks/useImeGuard';
import { GR_SPRINGS } from '../../shared/motion/motionTokens';
import {
  COUNCIL_TOPIC_PRESETS,
  buildTopicDeliberation,
  deliberateCouncil,
} from './api';
import { ConsensusRadarCard } from './ConsensusRadarCard';
import { EXPERT_VISUAL_META, ExpertDebateStream } from './ExpertDebateStream';
import type {
  CouncilDeliberateResponseDto,
  CouncilMode,
  CouncilTheaterPanelProps,
  ExpertId,
} from './types';
import './councilTheater.css';

interface ModeOption {
  id: CouncilMode;
  label: string;
  Icon: ComponentType<{ size?: number; strokeWidth?: number; className?: string }>;
}

const MODE_OPTIONS: readonly ModeOption[] = [
  { id: 'balanced', label: '均衡拍板', Icon: Scale },
  { id: 'debate', label: '激烈交锋', Icon: Flame },
  { id: 'rescue', label: '过载急救', Icon: LifeBuoy },
] as const;

export function CouncilTheaterPanel({
  initialTopic,
  autoStart,
  goalId = null,
  weeklyBudgetMinutes = null,
  dark,
  compact = false,
  onProposalCreated,
  onReviewProposal,
  onClose,
}: CouncilTheaterPanelProps) {
  const prefersReducedMotion = useReducedMotion();
  const modePillLayoutId = `council-mode-pill-${useId()}`;
  const ime = useImeGuard();

  const [topicInput, setTopicInput] = useState<string>(() => (initialTopic ?? '').trim());
  const [mode, setMode] = useState<CouncilMode>('balanced');
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [result, setResult] = useState<CouncilDeliberateResponseDto | null>(null);
  const [sessionNonce, setSessionNonce] = useState(0);
  const [selectedExpertId, setSelectedExpertId] = useState<ExpertId | null>(null);

  const abortControllerRef = useRef<AbortController | null>(null);
  const lastAutoTriggeredKeyRef = useRef<string | null>(null);

  const runDeliberation = useCallback(
    async (rawTopic: string, targetMode: CouncilMode) => {
      const cleanTopic = rawTopic.trim() || COUNCIL_TOPIC_PRESETS[0];
      abortControllerRef.current?.abort();
      const controller = new AbortController();
      abortControllerRef.current = controller;

      setLoading(true);
      setErrorMessage(null);
      setSelectedExpertId(null);

      try {
        const response = await deliberateCouncil(
          {
            topic: cleanTopic,
            goalId,
            mode: targetMode,
            weeklyBudgetMinutes,
          },
          { signal: controller.signal },
        );
        if (controller.signal.aborted) return;
        setResult(response.data);
        setSessionNonce((prev) => prev + 1);
      } catch (err) {
        if (controller.signal.aborted) return;
        setErrorMessage(err instanceof Error ? err.message : '召集专家圆桌时发生异常，请重试');
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    },
    [goalId, weeklyBudgetMinutes],
  );

  // Sync initialTopic changes and auto-deliberate without firing duplicate requests
  useEffect(() => {
    const trimmed = (initialTopic ?? '').trim();
    const shouldAutoStart =
      trimmed.length > 0 ? autoStart !== false : autoStart === true;

    if (trimmed.length > 0) {
      setTopicInput(trimmed);
    }

    if (!shouldAutoStart) return;

    const effectiveTopic = trimmed || COUNCIL_TOPIC_PRESETS[0];
    const triggerKey = `${effectiveTopic}::${goalId ?? ''}::${weeklyBudgetMinutes ?? ''}`;
    if (lastAutoTriggeredKeyRef.current === triggerKey) return;

    lastAutoTriggeredKeyRef.current = triggerKey;
    if (!trimmed) {
      setTopicInput(effectiveTopic);
    }

    let cancelled = false;
    let settled = false;
    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;

    setLoading(true);
    setErrorMessage(null);
    setSelectedExpertId(null);

    void deliberateCouncil(
      {
        topic: effectiveTopic,
        goalId,
        mode,
        weeklyBudgetMinutes,
      },
      { signal: controller.signal },
    )
      .then((res) => {
        if (cancelled || controller.signal.aborted) return;
        settled = true;
        setResult(res.data);
        setSessionNonce((prev) => prev + 1);
      })
      .catch((err) => {
        if (cancelled || controller.signal.aborted) return;
        settled = true;
        setErrorMessage(err instanceof Error ? err.message : '召集专家圆桌时发生异常，请重试');
      })
      .finally(() => {
        if (!cancelled && !controller.signal.aborted) {
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
      if (!settled) {
        controller.abort();
        if (lastAutoTriggeredKeyRef.current === triggerKey) {
          lastAutoTriggeredKeyRef.current = null;
        }
      }
    };
    // Intentionally exclude `mode` so mode changes are handled directly by handleModeChange
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialTopic, autoStart, goalId, weeklyBudgetMinutes]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
    };
  }, []);

  const handleSubmit = () => {
    const clean = topicInput.trim() || COUNCIL_TOPIC_PRESETS[0];
    setTopicInput(clean);
    void runDeliberation(clean, mode);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (ime.isImeEvent(event)) return;
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      handleSubmit();
    }
  };

  const handleSelectChip = (preset: string) => {
    setTopicInput(preset);
    void runDeliberation(preset, mode);
  };

  const handleModeChange = (nextMode: CouncilMode) => {
    if (nextMode === mode) return;
    setMode(nextMode);
    const activeTopic = topicInput.trim() || result?.topic || '';
    if (activeTopic || result) {
      void runDeliberation(activeTopic || COUNCIL_TOPIC_PRESETS[0], nextMode);
    }
  };

  const previewRoster = buildTopicDeliberation({
    topic: topicInput.trim() || COUNCIL_TOPIC_PRESETS[0],
    mode,
    goalId,
    weeklyBudgetMinutes,
  }).experts;

  const explicitTheme = typeof dark === 'boolean' ? (dark ? 'dark' : 'light') : undefined;

  return (
    <section
      className="gr-ct-root"
      data-theme={explicitTheme}
      data-compact={compact ? 'true' : 'false'}
      aria-label="四专家圆桌议事厅"
      data-testid="council-theater-panel"
    >
      <div className="gr-ct-inner">
        {/* 顶栏：标题 + Motion 14 风格切换 + 关闭入口 */}
        <header className="gr-ct-header">
          <div className="gr-ct-title-group">
            <div className="gr-ct-title-row">
              <h2 className="gr-ct-title">四专家圆桌议事厅</h2>
            </div>
            <p className="gr-ct-subtitle">
              结合真实周负荷与硬约束，四位专家两轮正面交锋后收敛出可执行方案
            </p>
          </div>

          <div className="gr-ct-header-actions">
            <div
              className="gr-ct-mode-rail"
              role="radiogroup"
              aria-label="圆桌辩论风格"
              data-testid="council-mode-switcher"
            >
              {MODE_OPTIONS.map((option) => {
                const active = mode === option.id;
                const Icon = option.Icon;
                return (
                  <button
                    key={option.id}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    className="gr-ct-mode-btn"
                    data-active={active ? 'true' : 'false'}
                    data-mode={option.id}
                    onClick={() => handleModeChange(option.id)}
                  >
                    {active && (
                      <motion.span
                        layoutId={modePillLayoutId}
                        className="gr-ct-mode-pill"
                        transition={prefersReducedMotion ? { duration: 0.1 } : GR_SPRINGS.snappy}
                        aria-hidden="true"
                      />
                    )}
                    <span className="gr-ct-mode-label">
                      <Icon size={15} strokeWidth={1.5} aria-hidden="true" />
                      <span>{option.label}</span>
                    </span>
                  </button>
                );
              })}
            </div>

            {onClose && (
              <button
                type="button"
                className="gr-ct-close-btn"
                onClick={onClose}
                aria-label="关闭圆桌议事厅"
              >
                <X size={16} strokeWidth={1.5} aria-hidden="true" />
              </button>
            )}
          </div>
        </header>

        {/* 议题输入框 + 3 枚高频议题芯片 */}
        <div className="gr-ct-composer">
          <div className="gr-ct-input-shell">
            <SlidersHorizontal
              size={16}
              strokeWidth={1.5}
              style={{ color: 'var(--gr-ink-3)', flexShrink: 0 }}
              aria-hidden="true"
            />
            <input
              type="text"
              className="gr-ct-input"
              value={topicInput}
              onChange={(e) => setTopicInput(e.target.value)}
              onKeyDown={handleKeyDown}
              onCompositionStart={ime.onCompositionStart}
              onCompositionEnd={ime.onCompositionEnd}
              placeholder="输入你纠结的排期或优先级问题，按回车召集四位专家开麦…"
              aria-label="圆桌讨论议题"
              data-testid="council-topic-input"
            />
            <button
              type="button"
              className="gr-ct-submit-btn"
              disabled={loading}
              onClick={handleSubmit}
              data-testid="council-submit-btn"
            >
              {loading ? (
                <>
                  <Loader2 size={16} strokeWidth={1.75} className="gr-ct-spin" aria-hidden="true" />
                  <span>正在辩论…</span>
                </>
              ) : (
                <>
                  <Send size={15} strokeWidth={1.75} aria-hidden="true" />
                  <span>{result ? '重新开麦' : '召集开麦'}</span>
                </>
              )}
            </button>
          </div>

          <div className="gr-ct-chips" role="group" aria-label="高频讨论议题">
            {COUNCIL_TOPIC_PRESETS.map((preset) => {
              const selected = (result?.topic ?? topicInput.trim()) === preset;
              return (
                <button
                  key={preset}
                  type="button"
                  className="gr-ct-chip"
                  data-selected={selected ? 'true' : 'false'}
                  onClick={() => handleSelectChip(preset)}
                >
                  {preset}
                </button>
              );
            })}
          </div>
        </div>

        {errorMessage && (
          <div
            role="alert"
            className="gr-ct-loading-bar"
            style={{
              borderColor: 'var(--gr-danger-border)',
              color: 'var(--gr-danger)',
            }}
          >
            <span>{errorMessage}</span>
          </div>
        )}

        {loading && !result && (
          <div className="gr-ct-loading-bar" role="status" data-testid="council-loading">
            <Loader2 size={16} strokeWidth={1.75} className="gr-ct-spin" aria-hidden="true" />
            <span>四位专家正在结合本周容量与目标约束展开两轮交锋…</span>
          </div>
        )}

        {/* 主体剧场：4 专家微卡 + 两轮交锋流 + 五维共识雷达与行动单 */}
        {result ? (
          <ExpertDebateStream
            experts={result.experts}
            rounds={result.rounds}
            sessionId={`${result.sessionId}-${sessionNonce}`}
            selectedExpertId={selectedExpertId}
            onSelectExpert={setSelectedExpertId}
            asideSlot={
              <ConsensusRadarCard
                goalId={result.goalId ?? goalId}
                radar={result.radar}
                consensus={result.consensus}
                sessionId={`${result.sessionId}-${sessionNonce}`}
                dark={dark}
                onProposalCreated={onProposalCreated}
                onReviewProposal={onReviewProposal}
              />
            }
          />
        ) : (
          !loading && (
            <div className="gr-ct-roster-wrap">
              <div
                className="gr-ct-roster-grid"
                role="group"
                aria-label="四位圆桌专家席位"
              >
                {previewRoster.map((expert) => {
                  const Icon = EXPERT_VISUAL_META[expert.id].Icon;
                  return (
                    <div
                      key={expert.id}
                      className="gr-ct-expert-card"
                      data-expert={expert.id}
                      style={{ cursor: 'default' }}
                    >
                      <div className="gr-ct-expert-head">
                        <div className="gr-ct-expert-ident">
                          <span className="gr-ct-expert-icon" aria-hidden="true">
                            <Icon size={16} strokeWidth={1.5} />
                          </span>
                          <span className="gr-ct-expert-name">{expert.name}</span>
                        </div>
                        <span className="gr-ct-expert-conf">就位</span>
                      </div>
                      <span className="gr-ct-expert-role">{expert.role}</span>
                      <p className="gr-ct-expert-stance">{expert.stance}</p>
                    </div>
                  );
                })}
              </div>
            </div>
          )
        )}
      </div>
    </section>
  );
}
