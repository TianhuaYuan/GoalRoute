import { useEffect, useState, type JSX } from 'react';
import { Compass, Gauge, Layers, ShieldCheck } from 'lucide-react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { cn } from '../../lib/utils';
import { GR_EASE, GR_REDUCED_FADE, GR_SPRINGS } from '../motion/motionTokens';
import { XRAY_EXIT_LABEL, useXRay } from './XRayContext';

export interface XRayOverlayProps {
  activeGoalTitle?: string;
  taskCount?: number;
  pendingProposalCount?: number;
  patrolCount?: number;
  hasDirectorBarOpen?: boolean;
  copilotOpen?: boolean;
  optimismRatio?: number;
  sourceVersion?: string;
  solverStatusLabel?: string;
}

const SCAN_DURATION_SECONDS = 0.52;

const BLUEPRINT_CARD_STYLE = `
:where(html[data-xray='true']) :where(.gr-v2-card, .gr-surface-card) {
  border-color: var(--gr-ai-border);
  box-shadow:
    inset 0 1px 0 var(--gr-accent-border),
    0 0 0 1px var(--gr-ai-soft),
    var(--gr-shadow-card);
  background-image:
    linear-gradient(to right, var(--gr-accent-border) 10px, transparent 10px),
    linear-gradient(to bottom, var(--gr-accent-border) 10px, transparent 10px),
    linear-gradient(to left, var(--gr-ai-border) 10px, transparent 10px),
    linear-gradient(to bottom, var(--gr-ai-border) 10px, transparent 10px),
    linear-gradient(to right, var(--gr-ai-border) 10px, transparent 10px),
    linear-gradient(to top, var(--gr-ai-border) 10px, transparent 10px),
    linear-gradient(to left, var(--gr-accent-border) 10px, transparent 10px),
    linear-gradient(to top, var(--gr-accent-border) 10px, transparent 10px);
  background-repeat: no-repeat;
  background-size:
    10px 1px, 1px 10px,
    10px 1px, 1px 10px,
    10px 1px, 1px 10px,
    10px 1px, 1px 10px;
  background-position:
    left top, left top,
    right top, right top,
    left bottom, left bottom,
    right bottom, right bottom;
}
`;

/** Convert internal snapshot markers (e.g. "sv-7") into human-readable Chinese labels. */
export function formatAuditVersion(sourceVersion?: string): string {
  const raw = sourceVersion?.trim();
  if (!raw) {
    return '防并发覆盖 · 审计守护已启用';
  }
  const numMatch = raw.match(/^(?:sv-?|v|rev-?)?(\d+)$/i);
  if (numMatch) {
    return `防并发覆盖 · 第 ${numMatch[1]} 版`;
  }
  const cleaned = raw.replace(/^sv-?/i, '').trim();
  return cleaned ? `防并发覆盖 · 第 ${cleaned} 版` : '防并发覆盖 · 审计守护已启用';
}

function detectDomCopilotOpen(): boolean {
  if (typeof window === 'undefined' || typeof document === 'undefined') return false;
  try {
    if (new URLSearchParams(window.location.search).get('copilot') === '1') {
      return true;
    }
  } catch {
    // Ignore malformed query string
  }
  return Boolean(
    document.querySelector('button[aria-label="收起 AI 副驾分屏"][aria-pressed="true"]'),
  );
}

export function XRayOverlay({
  activeGoalTitle,
  taskCount,
  pendingProposalCount,
  patrolCount,
  hasDirectorBarOpen = false,
  copilotOpen,
  optimismRatio,
  sourceVersion,
  solverStatusLabel,
}: XRayOverlayProps): JSX.Element | null {
  const { xrayEnabled, toggleXRay, scanNonce } = useXRay();
  const reduced = Boolean(useReducedMotion());
  const [activeBeamNonce, setActiveBeamNonce] = useState<number | null>(null);
  const [detectedCopilotOpen, setDetectedCopilotOpen] = useState(false);

  useEffect(() => {
    if (!xrayEnabled || reduced || scanNonce <= 0) {
      setActiveBeamNonce(null);
      return;
    }
    setActiveBeamNonce(scanNonce);
  }, [xrayEnabled, reduced, scanNonce]);

  useEffect(() => {
    if (typeof copilotOpen === 'boolean' || !xrayEnabled) {
      return;
    }
    const sync = () => setDetectedCopilotOpen(detectDomCopilotOpen());
    sync();
    window.addEventListener('popstate', sync);
    const observer = new MutationObserver(sync);
    observer.observe(document.body, {
      subtree: true,
      attributes: true,
      attributeFilter: ['aria-pressed', 'aria-label'],
      childList: true,
    });
    return () => {
      window.removeEventListener('popstate', sync);
      observer.disconnect();
    };
  }, [copilotOpen, xrayEnabled]);

  const effectiveCopilotOpen =
    typeof copilotOpen === 'boolean' ? copilotOpen : detectedCopilotOpen;

  const hasMetrics =
    Boolean(activeGoalTitle) ||
    typeof taskCount === 'number' ||
    typeof pendingProposalCount === 'number' ||
    typeof patrolCount === 'number';

  return (
    <AnimatePresence>
      {xrayEnabled ? (
        <div key="xray-overlay-root" className="pointer-events-none fixed inset-0 z-40">
          {/* Low-specificity progressive card blueprint outline while X-Ray is active */}
          <style data-testid="xray-blueprint-style">{BLUEPRINT_CARD_STYLE}</style>

          {/* 520ms restrained amber-gold & indigo hairline scan sweep */}
          {!reduced && activeBeamNonce !== null && (
            <div
              aria-hidden="true"
              data-testid="xray-scan-beam"
              className="pointer-events-none fixed inset-0 z-40 overflow-hidden"
            >
              <motion.div
                key={`beam-${activeBeamNonce}`}
                initial={{ y: '-32px', opacity: 0 }}
                animate={{
                  y: ['-32px', '100vh'],
                  opacity: [0, 0.92, 0.82, 0],
                }}
                transition={{
                  duration: SCAN_DURATION_SECONDS,
                  ease: GR_EASE.breath,
                  opacity: {
                    duration: SCAN_DURATION_SECONDS,
                    times: [0, 0.12, 0.82, 1],
                    ease: 'linear',
                  },
                }}
                onAnimationComplete={() => {
                  setActiveBeamNonce((current) => (current === activeBeamNonce ? null : current));
                }}
                className="relative h-[30px] w-full will-change-transform"
              >
                {/* Soft trailing atmospheric veil */}
                <div
                  className="h-[28px] w-full"
                  style={{
                    background:
                      'linear-gradient(180deg, transparent 0%, var(--gr-ai-soft) 58%, var(--gr-accent-soft) 100%)',
                  }}
                />
                {/* 2px precision amber-gold & AI-indigo leading hairline */}
                <div
                  className="h-[2px] w-full"
                  style={{
                    background:
                      'linear-gradient(90deg, transparent 2%, var(--gr-ai) 24%, var(--gr-accent) 50%, var(--gr-ai) 76%, transparent 98%)',
                    boxShadow: '0 0 14px 1px var(--gr-ai-glow)',
                  }}
                />
              </motion.div>
            </div>
          )}

          {/* Top-right floating engineering blueprint badge panel (never blocks BottomDockStack) */}
          <motion.aside
            role="status"
            aria-label="排期依据工程蓝图"
            data-placement="top-right"
            data-copilot-shifted={effectiveCopilotOpen ? 'true' : 'false'}
            data-director-open={hasDirectorBarOpen ? 'true' : 'false'}
            initial={reduced ? { opacity: 0 } : { opacity: 0, y: -10, scale: 0.98 }}
            animate={reduced ? { opacity: 1 } : { opacity: 1, y: 0, scale: 1 }}
            exit={reduced ? { opacity: 0 } : { opacity: 0, y: -8, scale: 0.98 }}
            transition={reduced ? GR_REDUCED_FADE : GR_SPRINGS.popover}
            className={cn(
              'pointer-events-auto fixed top-14 z-40 w-[352px] max-w-[calc(100vw-32px)] overflow-hidden rounded-[var(--gr-r-card)] border p-4 text-[var(--gr-text)] transition-[right] duration-200 ease-[var(--gr-ease-breath)]',
              'border-[rgba(168,61,27,0.22)] bg-[rgba(255,253,249,0.95)] shadow-[inset_0_1px_0_rgba(255,255,255,0.96),0_14px_34px_-10px_rgba(68,42,26,0.16),0_2px_10px_-2px_rgba(24,23,22,0.08),0_0_0_1px_rgba(168,61,27,0.12)]',
              'dark:border-[var(--gr-border-strong)] dark:bg-[var(--bg-overlay)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.09),0_18px_44px_-12px_rgba(0,0,0,0.72),0_0_0_1px_rgba(245,166,35,0.14)]',
              effectiveCopilotOpen ? 'right-4 lg:right-[396px]' : 'right-4',
            )}
            style={{
              backdropFilter: 'blur(18px) saturate(145%)',
              WebkitBackdropFilter: 'blur(18px) saturate(145%)',
            }}
          >
            {/* 1px top specular amber-to-indigo highlight edge */}
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 top-0 h-[1.5px]"
              style={{
                background:
                  'linear-gradient(90deg, transparent 0%, var(--gr-accent) 32%, var(--gr-ai) 68%, transparent 100%)',
              }}
            />

            {/* Four-corner engineering ruler ticks */}
            <span
              aria-hidden="true"
              className="pointer-events-none absolute top-1.5 left-1.5 h-2.5 w-2.5 border-t border-l border-[var(--gr-accent-border)]"
            />
            <span
              aria-hidden="true"
              className="pointer-events-none absolute top-1.5 right-1.5 h-2.5 w-2.5 border-t border-r border-[var(--gr-ai-border)]"
            />
            <span
              aria-hidden="true"
              className="pointer-events-none absolute bottom-1.5 left-1.5 h-2.5 w-2.5 border-b border-l border-[var(--gr-ai-border)]"
            />
            <span
              aria-hidden="true"
              className="pointer-events-none absolute right-1.5 bottom-1.5 h-2.5 w-2.5 border-r border-b border-[var(--gr-accent-border)]"
            />

            {/* Header */}
            <div className="flex items-center justify-between gap-2.5">
              <div className="flex min-w-0 items-center gap-2">
                <Compass
                  className="h-4 w-4 shrink-0 text-[var(--gr-accent-text)]"
                  strokeWidth={1.5}
                  aria-hidden="true"
                />
                <span className="truncate text-[14.5px] font-semibold tracking-[-0.01em] text-[var(--gr-text)]">
                  排期依据工程蓝图
                </span>
              </div>

              <button
                type="button"
                onClick={toggleXRay}
                aria-label={XRAY_EXIT_LABEL}
                className="inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[var(--gr-r-control)] border border-[var(--gr-border-strong)] bg-[var(--bg-elevated)] px-2.5 text-[13px] font-medium text-[var(--gr-text-secondary)] transition-colors hover:bg-[var(--gr-surface-hover)] hover:text-[var(--gr-text)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--gr-accent)]"
              >
                <span>退出透视</span>
                <kbd className="inline-flex items-center justify-center rounded-[5px] border border-[var(--gr-kbd-border)] bg-[var(--gr-kbd-bg)] px-1.5 py-0.5 font-mono text-[13px] leading-none font-medium text-[var(--gr-kbd-fg)] shadow-[var(--gr-kbd-shadow)]">
                  ⇧X
                </kbd>
              </button>
            </div>

            {/* Active goal & volume summary */}
            {hasMetrics && (
              <div className="mt-3 space-y-1.5 border-t border-[var(--gr-border)] pt-3">
                {activeGoalTitle && (
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="shrink-0 text-[13px] text-[var(--gr-text-muted)]">当前目标</span>
                    <span className="truncate text-[13.5px] font-semibold text-[var(--gr-text)]">
                      {activeGoalTitle}
                    </span>
                  </div>
                )}
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] tabular-nums text-[var(--gr-text-secondary)]">
                  {typeof taskCount === 'number' && (
                    <span>
                      任务体量 <strong className="font-semibold text-[var(--gr-text)]">{taskCount}</strong> 项
                    </span>
                  )}
                  {typeof pendingProposalCount === 'number' && (
                    <span>
                      待审变更{' '}
                      <strong
                        className={cn(
                          'font-semibold',
                          pendingProposalCount > 0
                            ? 'text-[var(--gr-accent-text)]'
                            : 'text-[var(--gr-text)]',
                        )}
                      >
                        {pendingProposalCount}
                      </strong>{' '}
                      份
                    </span>
                  )}
                  {typeof patrolCount === 'number' && (
                    <span>
                      巡检提醒 <strong className="font-semibold text-[var(--gr-text)]">{patrolCount}</strong> 条
                    </span>
                  )}
                </div>
              </div>
            )}

            {/* Engineering basis breakdown */}
            <dl className="mt-3 mb-0 space-y-2 border-t border-[var(--gr-border)] pt-3 text-[13px] leading-[1.5]">
              <div className="flex items-start justify-between gap-3">
                <dt className="flex shrink-0 items-center gap-1.5 text-[var(--gr-text-muted)]">
                  <ShieldCheck
                    className="h-4 w-4 shrink-0 text-[var(--gr-success)]"
                    strokeWidth={1.5}
                    aria-hidden="true"
                  />
                  <span>约束求解</span>
                </dt>
                <dd className="m-0 text-right font-medium text-[var(--gr-text)]">
                  {solverStatusLabel ?? '已完成任务硬锁定 · 先审后写'}
                </dd>
              </div>

              <div className="flex items-start justify-between gap-3">
                <dt className="flex shrink-0 items-center gap-1.5 text-[var(--gr-text-muted)]">
                  <Gauge
                    className="h-4 w-4 shrink-0 text-[var(--gr-ai-hover)]"
                    strokeWidth={1.5}
                    aria-hidden="true"
                  />
                  <span>习惯校准</span>
                </dt>
                <dd className="m-0 text-right font-medium tabular-nums text-[var(--gr-text)]">
                  {typeof optimismRatio === 'number'
                    ? `耗时校准系数 ${optimismRatio.toFixed(2)}×`
                    : '按实际耗时记录动态校准'}
                </dd>
              </div>

              <div className="flex items-start justify-between gap-3">
                <dt className="flex shrink-0 items-center gap-1.5 text-[var(--gr-text-muted)]">
                  <Layers
                    className="h-4 w-4 shrink-0 text-[var(--gr-accent-text)]"
                    strokeWidth={1.5}
                    aria-hidden="true"
                  />
                  <span>版本审计</span>
                </dt>
                <dd className="m-0 text-right font-medium tabular-nums text-[var(--gr-text)]">
                  {formatAuditVersion(sourceVersion)}
                </dd>
              </div>
            </dl>
          </motion.aside>
        </div>
      ) : null}
    </AnimatePresence>
  );
}
