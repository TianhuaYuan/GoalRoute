import { useEffect, useMemo, useState, type ComponentType, type ReactNode } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  BarChart3,
  Calculator,
  ChevronsDown,
  Compass,
  CornerDownRight,
  HeartPulse,
  RotateCcw,
  Scale,
  X,
} from 'lucide-react';
import { GR_EASE, GR_REDUCED_FADE, GR_SPRINGS } from '../../shared/motion/motionTokens';
import type { CouncilExpertDto, CouncilRoundDto, ExpertId } from './types';

export interface ExpertVisualMeta {
  id: ExpertId;
  defaultName: string;
  defaultRole: string;
  Icon: ComponentType<{ size?: number; strokeWidth?: number; className?: string }>;
}

export const EXPERT_VISUAL_META: Record<ExpertId, ExpertVisualMeta> = {
  architect: {
    id: 'architect',
    defaultName: '务实架构师',
    defaultRole: '主干交付与范围收敛',
    Icon: Compass,
  },
  critic: {
    id: 'critic',
    defaultName: '严苛评委',
    defaultRole: '质量红线与现场追问',
    Icon: Scale,
  },
  coach: {
    id: 'coach',
    defaultName: '反内耗精力教练',
    defaultRole: '可持续节奏与防拖延',
    Icon: HeartPulse,
  },
  actuary: {
    id: 'actuary',
    defaultName: '排期精算师',
    defaultRole: '工时容量与缓冲测算',
    Icon: Calculator,
  },
};

export interface ExpertDebateStreamProps {
  experts: CouncilExpertDto[];
  rounds: CouncilRoundDto[];
  sessionId: string;
  selectedExpertId?: ExpertId | null;
  onSelectExpert?: (expertId: ExpertId | null) => void;
  asideSlot?: ReactNode;
}

const STEP_INTERVAL_MS = 220;
const REDUCED_STEP_INTERVAL_MS = 100;

export function ExpertDebateStream({
  experts,
  rounds,
  sessionId,
  selectedExpertId: controlledSelectedExpertId,
  onSelectExpert,
  asideSlot,
}: ExpertDebateStreamProps) {
  const prefersReducedMotion = useReducedMotion();
  const [internalSelectedExpert, setInternalSelectedExpert] = useState<ExpertId | null>(null);
  const [hoveredTargetId, setHoveredTargetId] = useState<ExpertId | null>(null);
  const [visibleCount, setVisibleCount] = useState<number>(() => Math.min(4, rounds.length));
  const [replaySeed, setReplaySeed] = useState(0);

  const isControlled = controlledSelectedExpertId !== undefined;
  const selectedExpertId = isControlled ? controlledSelectedExpertId : internalSelectedExpert;

  const setSelectedExpertId = (next: ExpertId | null) => {
    if (!isControlled) {
      setInternalSelectedExpert(next);
    }
    onSelectExpert?.(next);
  };

  // Reset reveal progression when a new deliberation session arrives or user replays
  useEffect(() => {
    setVisibleCount(Math.min(4, rounds.length));
  }, [sessionId, rounds.length, replaySeed]);

  // Progressive Motion 14 reveal pacing
  useEffect(() => {
    if (visibleCount >= rounds.length) return;
    const delay = prefersReducedMotion ? REDUCED_STEP_INTERVAL_MS : STEP_INTERVAL_MS;
    const timer = window.setTimeout(() => {
      setVisibleCount((prev) => Math.min(rounds.length, prev + 1));
    }, delay);
    return () => window.clearTimeout(timer);
  }, [visibleCount, rounds.length, prefersReducedMotion]);

  const expertNameMap = useMemo(() => {
    const map: Record<ExpertId, string> = {
      architect: EXPERT_VISUAL_META.architect.defaultName,
      critic: EXPERT_VISUAL_META.critic.defaultName,
      coach: EXPERT_VISUAL_META.coach.defaultName,
      actuary: EXPERT_VISUAL_META.actuary.defaultName,
    };
    for (const exp of experts) {
      map[exp.id] = exp.name;
    }
    return map;
  }, [experts]);

  const revealedRounds = useMemo(() => rounds.slice(0, visibleCount), [rounds, visibleCount]);
  const isStreaming = visibleCount < rounds.length;
  const activeSpeakerId: ExpertId | null =
    isStreaming && revealedRounds.length > 0
      ? revealedRounds[revealedRounds.length - 1].speakerId
      : null;

  const filteredRounds = useMemo(() => {
    if (!selectedExpertId) return revealedRounds;
    return revealedRounds.filter(
      (item) => item.speakerId === selectedExpertId || item.targetId === selectedExpertId,
    );
  }, [revealedRounds, selectedExpertId]);

  const roundOneItems = useMemo(
    () => filteredRounds.filter((item) => item.round === 1),
    [filteredRounds],
  );
  const roundTwoItems = useMemo(
    () => filteredRounds.filter((item) => item.round === 2),
    [filteredRounds],
  );

  const handleToggleExpert = (id: ExpertId) => {
    setSelectedExpertId(selectedExpertId === id ? null : id);
  };

  const handleExpandAll = () => {
    setVisibleCount(rounds.length);
  };

  const handleReplay = () => {
    setSelectedExpertId(null);
    setReplaySeed((prev) => prev + 1);
    setVisibleCount(Math.min(1, rounds.length));
  };

  const renderSpeechItem = (item: CouncilRoundDto, index: number) => {
    const meta = EXPERT_VISUAL_META[item.speakerId] ?? EXPERT_VISUAL_META.architect;
    const Icon = meta.Icon;
    const targetName = item.targetId ? expertNameMap[item.targetId] : null;
    const isHighlighted =
      selectedExpertId === item.speakerId ||
      (hoveredTargetId !== null && item.speakerId === hoveredTargetId && item.round === 1);

    return (
      <motion.article
        key={`${sessionId}-r${item.round}-${item.speakerId}-${index}`}
        layout={!prefersReducedMotion}
        initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 10 }}
        animate={prefersReducedMotion ? { opacity: 1 } : { opacity: 1, y: 0 }}
        exit={{ opacity: 0 }}
        transition={
          prefersReducedMotion
            ? GR_REDUCED_FADE
            : { duration: 0.24, ease: GR_EASE.breath }
        }
        className="gr-ct-speech"
        data-expert={item.speakerId}
        data-round={item.round}
        data-highlighted={isHighlighted ? 'true' : 'false'}
        data-testid={`council-speech-r${item.round}-${item.speakerId}`}
      >
        <div className="gr-ct-speech-top">
          <span className="gr-ct-speaker-badge">
            <Icon size={16} strokeWidth={1.5} className="gr-ct-speaker-icon" aria-hidden="true" />
            <span>{item.speakerName}</span>
          </span>
          <span className="gr-ct-stance-tag">{item.stanceTag}</span>
          {item.round === 2 && item.targetId && targetName && (
            <button
              type="button"
              className="gr-ct-reply-pill"
              data-target={item.targetId}
              data-active={
                hoveredTargetId === item.targetId || selectedExpertId === item.targetId
                  ? 'true'
                  : 'false'
              }
              onMouseEnter={() => setHoveredTargetId(item.targetId)}
              onMouseLeave={() => setHoveredTargetId(null)}
              onFocus={() => setHoveredTargetId(item.targetId)}
              onBlur={() => setHoveredTargetId(null)}
              onClick={() => handleToggleExpert(item.targetId!)}
              aria-label={`聚焦回应对象 ${targetName}`}
            >
              <span className="gr-ct-reply-dot" aria-hidden="true" />
              <CornerDownRight size={14} strokeWidth={1.5} aria-hidden="true" />
              <span>回应 @{targetName}</span>
            </button>
          )}
        </div>

        <p className="gr-ct-claim">{item.claim}</p>

        <div className="gr-ct-evidence">
          <BarChart3 size={16} strokeWidth={1.5} className="gr-ct-evidence-icon" aria-hidden="true" />
          <span>
            <strong>数据依据：</strong>
            {item.evidence}
          </span>
        </div>
      </motion.article>
    );
  };

  const streamContent = (
    <section className="gr-ct-stream" aria-label="四专家两轮交锋时间流">
      <div className="gr-ct-stream-toolbar">
        <div className="gr-ct-stream-meta">
          <span>
            已呈现 {revealedRounds.length} / {rounds.length} 条发言
          </span>
          {selectedExpertId && (
            <button
              type="button"
              className="gr-ct-ghost-btn"
              onClick={() => setSelectedExpertId(null)}
            >
              <span>聚焦：{expertNameMap[selectedExpertId]}</span>
              <X size={14} strokeWidth={1.5} aria-hidden="true" />
            </button>
          )}
        </div>

        <div className="gr-ct-stream-controls">
          {isStreaming ? (
            <button
              type="button"
              className="gr-ct-ghost-btn"
              data-emphasis="true"
              onClick={handleExpandAll}
            >
              <ChevronsDown size={16} strokeWidth={1.5} aria-hidden="true" />
              <span>一键全部展开</span>
            </button>
          ) : (
            <button
              type="button"
              className="gr-ct-ghost-btn"
              onClick={handleReplay}
            >
              <RotateCcw size={15} strokeWidth={1.5} aria-hidden="true" />
              <span>重播交锋</span>
            </button>
          )}
        </div>
      </div>

      <div className="gr-ct-round-group" data-testid="council-round-1">
        <div className="gr-ct-round-header">
          <h3 className="gr-ct-round-title">第一轮 · 亮明底牌</h3>
          <span className="gr-ct-round-count">{roundOneItems.length} 条立场</span>
        </div>
        <div className="gr-ct-round-list">
          <AnimatePresence initial={false}>
            {roundOneItems.map((item, idx) => renderSpeechItem(item, idx))}
          </AnimatePresence>
        </div>
      </div>

      {(roundTwoItems.length > 0 || !isStreaming) && (
        <div className="gr-ct-round-group" data-testid="council-round-2">
          <div className="gr-ct-round-header">
            <h3 className="gr-ct-round-title">
              <CornerDownRight
                size={15}
                strokeWidth={1.75}
                style={{ color: 'var(--gr-accent-text)' }}
                aria-hidden="true"
              />
              <span>第二轮 · 正面反驳</span>
            </h3>
            <span className="gr-ct-round-count">{roundTwoItems.length} 条交锋</span>
          </div>
          <div className="gr-ct-round-list">
            <AnimatePresence initial={false}>
              {roundTwoItems.map((item, idx) => renderSpeechItem(item, idx))}
            </AnimatePresence>
          </div>
        </div>
      )}
    </section>
  );

  return (
    <div className="gr-ct-stage">
      {/* 上方 4 位专家微卡横排（@container 响应式：宽屏 4 列、窄视口 2×2） */}
      <div className="gr-ct-roster-wrap">
        <div
          className="gr-ct-roster-grid"
          role="group"
          aria-label="四位圆桌专家立场概览"
          data-testid="council-expert-roster"
        >
          {experts.map((expert) => {
            const meta = EXPERT_VISUAL_META[expert.id] ?? EXPERT_VISUAL_META.architect;
            const Icon = meta.Icon;
            const isSelected = selectedExpertId === expert.id;
            const isSpeaking = activeSpeakerId === expert.id;
            const isTargeted = hoveredTargetId === expert.id;
            const isDimmed = selectedExpertId !== null && !isSelected && !isTargeted;
            const confidencePct = Math.round(expert.confidence * 100);

            return (
              <motion.button
                key={expert.id}
                type="button"
                whileTap={prefersReducedMotion ? undefined : { scale: 0.99 }}
                transition={GR_SPRINGS.snappy}
                className="gr-ct-expert-card"
                data-expert={expert.id}
                data-selected={isSelected ? 'true' : 'false'}
                data-speaking={isSpeaking ? 'true' : 'false'}
                data-targeted={isTargeted ? 'true' : 'false'}
                data-dimmed={isDimmed ? 'true' : 'false'}
                aria-pressed={isSelected}
                data-testid={`council-expert-card-${expert.id}`}
                onClick={() => handleToggleExpert(expert.id)}
              >
                <div className="gr-ct-expert-head">
                  <div className="gr-ct-expert-ident">
                    <span className="gr-ct-expert-icon" aria-hidden="true">
                      <Icon size={16} strokeWidth={1.5} />
                    </span>
                    <span className="gr-ct-expert-name">{expert.name}</span>
                    {isSpeaking && (
                      <span
                        className="gr-ct-speaking-dot"
                        title="当前发言中"
                        aria-label="当前发言中"
                      />
                    )}
                  </div>
                  <span className="gr-ct-expert-conf" title="置信度">
                    {confidencePct}%
                  </span>
                </div>
                <span className="gr-ct-expert-role">{expert.role}</span>
                <p className="gr-ct-expert-stance">{expert.stance}</p>
              </motion.button>
            );
          })}
        </div>
      </div>

      {/* 下方主体：若传入右侧共识槽位，宽屏双栏对齐、窄视口自动单栏 */}
      {asideSlot ? (
        <div className="gr-ct-main-grid">
          {streamContent}
          {asideSlot}
        </div>
      ) : (
        streamContent
      )}
    </div>
  );
}
