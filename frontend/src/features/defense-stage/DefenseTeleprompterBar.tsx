import type { ReactElement } from 'react';
import {
  ArrowUpRight,
  Check,
  ChevronLeft,
  ChevronRight,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  Quote,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  X,
} from 'lucide-react';
import {
  DEFENSE_ACTS,
  type DefenseActScript,
  type DefenseNavigateHandler,
} from './defenseScripts';

export interface DefenseTeleprompterBarProps {
  mode: 'full' | 'dock';
  acts?: readonly DefenseActScript[];
  activeActIndex: number;
  remainingSeconds: number;
  isRunning: boolean;
  completedSteps: Record<string, boolean>;
  onSelectAct: (index: number) => void;
  onToggleRun: () => void;
  onPrevAct: () => void;
  onNextAct: () => void;
  onResetAct: () => void;
  onResetAll: () => void;
  onToggleStep: (stepKey: string) => void;
  onNavigate?: DefenseNavigateHandler;
  onExpandOverlay?: () => void;
  onCollapseToDock?: () => void;
  onClose?: () => void;
}

export function formatDefenseClock(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function getActStepKey(actId: string, stepIndex: number): string {
  return `${actId}-step-${stepIndex}`;
}

export function DefenseTeleprompterBar({
  mode,
  acts = DEFENSE_ACTS,
  activeActIndex,
  remainingSeconds,
  isRunning,
  completedSteps,
  onSelectAct,
  onToggleRun,
  onPrevAct,
  onNextAct,
  onResetAct,
  onResetAll,
  onToggleStep,
  onNavigate,
  onExpandOverlay,
  onCollapseToDock,
  onClose,
}: DefenseTeleprompterBarProps): ReactElement {
  const safeIndex = Math.min(Math.max(0, activeActIndex), Math.max(0, acts.length - 1));
  const currentAct = acts[safeIndex] ?? DEFENSE_ACTS[0];
  const totalSeconds = acts.reduce((sum, item) => sum + item.durationSeconds, 0);

  let elapsedBeforeCurrent = 0;
  for (let i = 0; i < safeIndex; i += 1) {
    elapsedBeforeCurrent += acts[i].durationSeconds;
  }
  const currentElapsed = Math.min(
    currentAct.durationSeconds,
    Math.max(0, currentAct.durationSeconds - remainingSeconds),
  );
  const totalElapsed = Math.min(totalSeconds, elapsedBeforeCurrent + currentElapsed);
  const totalProgressPct = totalSeconds > 0 ? (totalElapsed / totalSeconds) * 100 : 0;
  const currentProgressPct =
    currentAct.durationSeconds > 0
      ? (currentElapsed / currentAct.durationSeconds) * 100
      : 0;

  const isFirstAct = safeIndex === 0;
  const isLastAct = safeIndex === acts.length - 1;
  const isFinished = isLastAct && remainingSeconds === 0 && !isRunning;
  const isUrgent = remainingSeconds > 0 && remainingSeconds <= 5;
  const timerTone = isFinished ? 'done' : isUrgent ? 'urgent' : isRunning ? 'running' : 'idle';

  const checkedInCurrent = currentAct.liveSteps.reduce((count, _step, idx) => {
    return count + (completedSteps[getActStepKey(currentAct.id, idx)] ? 1 : 0);
  }, 0);

  const handleJump = () => {
    onNavigate?.(currentAct.targetSpace, currentAct.targetTab);
  };

  if (mode === 'dock') {
    return (
      <aside
        className="ds-dock"
        data-testid="defense-teleprompter-dock"
        data-accent={currentAct.accent}
        aria-label="毕业答辩右下角悬浮提词条"
      >
        <div className="ds-dock-progress" aria-hidden="true">
          <div
            className="ds-dock-progress-fill"
            style={{ width: `${Math.min(100, Math.max(0, totalProgressPct))}%` }}
          />
        </div>

        <div className="ds-dock-top">
          <div className="ds-dock-meta-group">
            <span
              className="ds-live-dot"
              data-state={isRunning ? 'running' : isFinished ? 'done' : 'idle'}
              aria-hidden="true"
            />
            <span className="ds-dock-act-badge ds-nums">
              第 {currentAct.actNumber}/{acts.length} 幕
            </span>
            <span className="ds-dock-time ds-nums">{currentAct.timeRange}</span>
          </div>

          <div className="ds-dock-top-actions">
            <span
              className="ds-dock-clock ds-nums"
              data-tone={timerTone}
              data-testid="defense-dock-countdown"
            >
              {formatDefenseClock(remainingSeconds)}
            </span>
            {onExpandOverlay ? (
              <button
                type="button"
                className="ds-icon-btn ds-dock-expand-btn"
                onClick={onExpandOverlay}
                aria-label="展开演播台"
                title="展开全屏演播台"
              >
                <Maximize2 size={16} strokeWidth={1.5} aria-hidden="true" />
                <span>展开演播台</span>
              </button>
            ) : null}
            {onClose ? (
              <button
                type="button"
                className="ds-icon-btn"
                onClick={onClose}
                aria-label="关闭提词条"
                title="关闭演播台 (Esc)"
              >
                <X size={16} strokeWidth={1.5} aria-hidden="true" />
              </button>
            ) : null}
          </div>
        </div>

        <div className="ds-dock-title">{currentAct.title}</div>

        <p className="ds-dock-quote">{currentAct.hookQuote}</p>

        <div className="ds-dock-controls">
          <div className="ds-dock-transport">
            <button
              type="button"
              className="ds-icon-btn"
              onClick={onPrevAct}
              disabled={isFirstAct}
              aria-label="上一幕"
              title="上一幕"
            >
              <ChevronLeft size={16} strokeWidth={1.5} aria-hidden="true" />
            </button>
            <button
              type="button"
              className="ds-btn-secondary ds-dock-play-btn"
              onClick={onToggleRun}
              aria-label={isRunning ? '暂停计时' : '开始计时'}
            >
              {isRunning ? (
                <>
                  <Pause size={16} strokeWidth={1.5} aria-hidden="true" />
                  <span>暂停</span>
                </>
              ) : (
                <>
                  <Play size={16} strokeWidth={1.5} aria-hidden="true" />
                  <span>{isFinished ? '重播' : '播放'}</span>
                </>
              )}
            </button>
            <button
              type="button"
              className="ds-icon-btn"
              onClick={onNextAct}
              disabled={isLastAct}
              aria-label="下一幕"
              title="下一幕"
            >
              <ChevronRight size={16} strokeWidth={1.5} aria-hidden="true" />
            </button>
            <button
              type="button"
              className="ds-icon-btn"
              onClick={onResetAct}
              aria-label="重来本幕"
              title="重来本幕"
            >
              <RotateCcw size={16} strokeWidth={1.5} aria-hidden="true" />
            </button>
          </div>

          <button
            type="button"
            className="ds-btn-primary ds-dock-jump-btn"
            onClick={handleJump}
          >
            <span>跳转本幕</span>
            <ArrowUpRight size={16} strokeWidth={1.5} aria-hidden="true" />
          </button>
        </div>
      </aside>
    );
  }

  return (
    <section
      className="ds-teleprompter"
      data-testid="defense-teleprompter-full"
      data-accent={currentAct.accent}
      aria-label="3 分钟 6 幕现场演示遥控器"
    >
      {/* Top Rhythm Control Deck */}
      <div className="ds-rhythm-deck">
        <div className="ds-rhythm-top">
          <div className="ds-rhythm-meta">
            <div className="ds-status-pill" data-tone={timerTone}>
              <span
                className="ds-live-dot"
                data-state={isRunning ? 'running' : isFinished ? 'done' : 'idle'}
                aria-hidden="true"
              />
              <span>
                {isFinished
                  ? '3 分钟演练已完成'
                  : isRunning
                    ? '现场节奏推进中'
                    : '演练待命'}
              </span>
            </div>

            <div className="ds-total-readout ds-nums">
              <span>总进度</span>
              <strong>
                {formatDefenseClock(totalElapsed)} / {formatDefenseClock(totalSeconds)}
              </strong>
              <span className="ds-divider-dot" aria-hidden="true" />
              <span>
                第 {currentAct.actNumber} / {acts.length} 幕（{currentAct.timeRange}）
              </span>
            </div>
          </div>

          <div className="ds-rhythm-actions">
            <div
              className="ds-act-clock-box"
              data-tone={timerTone}
              aria-live="polite"
            >
              <span className="ds-act-clock-label">本幕倒计时</span>
              <span
                className="ds-act-clock-value ds-nums"
                data-testid="defense-full-countdown"
              >
                {formatDefenseClock(remainingSeconds)}
              </span>
            </div>

            <div className="ds-transport-group">
              <button
                type="button"
                className="ds-btn-primary ds-transport-play"
                onClick={onToggleRun}
              >
                {isRunning ? (
                  <>
                    <Pause size={16} strokeWidth={1.5} aria-hidden="true" />
                    <span>暂停计时</span>
                  </>
                ) : (
                  <>
                    <Play size={16} strokeWidth={1.5} aria-hidden="true" />
                    <span>{isFinished ? '重新开始' : '开始计时'}</span>
                  </>
                )}
              </button>

              <button
                type="button"
                className="ds-btn-secondary"
                onClick={onPrevAct}
                disabled={isFirstAct}
              >
                <ChevronLeft size={16} strokeWidth={1.5} aria-hidden="true" />
                <span>上一幕</span>
              </button>

              <button
                type="button"
                className="ds-btn-secondary"
                onClick={onNextAct}
                disabled={isLastAct}
              >
                <span>下一幕</span>
                <ChevronRight size={16} strokeWidth={1.5} aria-hidden="true" />
              </button>

              <button
                type="button"
                className="ds-btn-ghost"
                onClick={onResetAct}
              >
                <RotateCcw size={16} strokeWidth={1.5} aria-hidden="true" />
                <span>重来本幕</span>
              </button>

              <button
                type="button"
                className="ds-btn-ghost"
                onClick={onResetAll}
              >
                <RefreshCw size={16} strokeWidth={1.5} aria-hidden="true" />
                <span>重置 3 分钟</span>
              </button>

              {onCollapseToDock ? (
                <button
                  type="button"
                  className="ds-btn-ghost"
                  onClick={onCollapseToDock}
                >
                  <Minimize2 size={16} strokeWidth={1.5} aria-hidden="true" />
                  <span>收折底栏</span>
                </button>
              ) : null}
            </div>
          </div>
        </div>

        {/* 6-Segment Timeline Progress Rail */}
        <div
          className="ds-timeline-rail"
          role="progressbar"
          aria-label="3 分钟演示总进度"
          aria-valuemin={0}
          aria-valuemax={totalSeconds}
          aria-valuenow={totalElapsed}
        >
          {acts.map((act, idx) => {
            const fill =
              idx < safeIndex ? 100 : idx === safeIndex ? currentProgressPct : 0;
            return (
              <div
                key={act.id}
                className="ds-timeline-segment"
                data-active={idx === safeIndex ? 'true' : 'false'}
                data-accent={act.accent}
              >
                <div
                  className="ds-timeline-segment-fill"
                  style={{ width: `${Math.min(100, Math.max(0, fill))}%` }}
                />
              </div>
            );
          })}
        </div>
      </div>

      {/* 6-Act Quick Switcher */}
      <div className="ds-act-grid" role="group" aria-label="6 幕演示章节切换">
        {acts.map((act, idx) => {
          const isActive = idx === safeIndex;
          const actDoneCount = act.liveSteps.reduce((count, _step, stepIdx) => {
            return count + (completedSteps[getActStepKey(act.id, stepIdx)] ? 1 : 0);
          }, 0);
          return (
            <button
              key={act.id}
              type="button"
              className="ds-act-pill"
              data-active={isActive ? 'true' : 'false'}
              data-accent={act.accent}
              aria-pressed={isActive}
              onClick={() => onSelectAct(idx)}
            >
              <div className="ds-act-pill-head">
                <span className="ds-act-pill-num ds-nums">第 {act.actNumber} 幕</span>
                <span className="ds-act-pill-time ds-nums">{act.timeRange}</span>
              </div>
              <div className="ds-act-pill-title">{act.title}</div>
              <div className="ds-act-pill-foot ds-nums">
                <span>清单 {actDoneCount}/3</span>
              </div>
            </button>
          );
        })}
      </div>

      {/* Active Act Editorial Card */}
      <div className="ds-act-stage">
        <div className="ds-act-main">
          <div className="ds-act-heading">
            <div className="ds-act-kicker-row">
              <span className="ds-accent-tag ds-nums" data-accent={currentAct.accent}>
                第 {currentAct.actNumber} 幕 · {currentAct.timeRange}
              </span>
              {isUrgent ? (
                <span className="ds-urgent-hint ds-nums">
                  还剩 {remainingSeconds} 秒，准备衔接下一幕
                </span>
              ) : null}
            </div>
            <h2 className="ds-act-title">{currentAct.title}</h2>
            <p className="ds-act-subtitle">{currentAct.subtitle}</p>
          </div>

          <blockquote className="ds-quote-card" data-accent={currentAct.accent}>
            <div className="ds-quote-header">
              <Quote size={16} strokeWidth={1.5} aria-hidden="true" />
              <span>一句话口播金句</span>
            </div>
            <p className="ds-quote-body">{currentAct.hookQuote}</p>
          </blockquote>

          <div className="ds-fallback-card">
            <div className="ds-fallback-header">
              <ShieldAlert size={16} strokeWidth={1.5} aria-hidden="true" />
              <span>防翻车备用方案</span>
            </div>
            <p className="ds-fallback-body">{currentAct.fallbackPlan}</p>
          </div>

          <div className="ds-act-cta-row">
            <button
              type="button"
              className="ds-btn-primary ds-jump-cta"
              onClick={handleJump}
            >
              <span>一键{currentAct.targetLabel}</span>
              <ArrowUpRight size={16} strokeWidth={1.5} aria-hidden="true" />
            </button>
            <span className="ds-cta-helper">
              可随时切到右下角收折底栏，边操作主页面边看提词
            </span>
          </div>
        </div>

        {/* Right Column: Live 3-Step Checklist */}
        <div className="ds-checklist-card">
          <div className="ds-checklist-header">
            <h3 className="ds-checklist-title">现场操作 3 步清单</h3>
            <span className="ds-checklist-counter ds-nums">
              已完成 {checkedInCurrent} / {currentAct.liveSteps.length} 步
            </span>
          </div>

          <div className="ds-checklist-items">
            {currentAct.liveSteps.map((stepText, stepIdx) => {
              const stepKey = getActStepKey(currentAct.id, stepIdx);
              const isChecked = Boolean(completedSteps[stepKey]);
              return (
                <button
                  key={stepKey}
                  type="button"
                  role="checkbox"
                  aria-checked={isChecked}
                  className="ds-step-item"
                  data-checked={isChecked ? 'true' : 'false'}
                  onClick={() => onToggleStep(stepKey)}
                >
                  <span className="ds-step-box" aria-hidden="true">
                    {isChecked ? <Check size={14} strokeWidth={2.2} /> : null}
                  </span>
                  <span className="ds-step-content">
                    <span className="ds-step-index ds-nums">
                      步骤 0{stepIdx + 1}
                    </span>
                    <span className="ds-step-text">{stepText}</span>
                  </span>
                </button>
              );
            })}
          </div>

          <div className="ds-checklist-footer">
            <span className="ds-checklist-note">
              {isLastAct
                ? '本幕为收尾幕，倒计时归零后将自动停止并标记完成。'
                : '运行态下本幕倒计时归零时，将自动平滑推进至下一幕。'}
            </span>
            {!isLastAct ? (
              <button
                type="button"
                className="ds-btn-secondary ds-next-inline-btn"
                onClick={onNextAct}
              >
                <span>衔接第 {currentAct.actNumber + 1} 幕</span>
                <ChevronRight size={16} strokeWidth={1.5} aria-hidden="true" />
              </button>
            ) : (
              <button
                type="button"
                className="ds-btn-secondary ds-next-inline-btn"
                onClick={onResetAll}
              >
                <RefreshCw size={16} strokeWidth={1.5} aria-hidden="true" />
                <span>重头再演一遍</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
