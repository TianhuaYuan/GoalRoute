import { useEffect, useState, type JSX } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { cn } from '../../lib/utils';
import { GR_EASE, GR_REDUCED_FADE, GR_SPRINGS } from '../motion/motionTokens';
import { useXRay } from './XRayContext';

export interface XRayOverlayProps {
  activeGoalTitle?: string;
  taskCount?: number;
  pendingProposalCount?: number;
  patrolCount?: number;
  hasDirectorBarOpen?: boolean;
}

const SCAN_DURATION_SECONDS = 0.52;

export function XRayOverlay({
  activeGoalTitle,
  taskCount,
  pendingProposalCount,
  patrolCount,
  hasDirectorBarOpen = false,
}: XRayOverlayProps): JSX.Element | null {
  const { xrayEnabled, toggleXRay, scanNonce } = useXRay();
  const reduced = Boolean(useReducedMotion());
  const [activeBeamNonce, setActiveBeamNonce] = useState<number | null>(null);

  useEffect(() => {
    if (!xrayEnabled || reduced || scanNonce <= 0) {
      setActiveBeamNonce(null);
      return;
    }
    setActiveBeamNonce(scanNonce);
  }, [xrayEnabled, reduced, scanNonce]);

  const hasMetrics =
    Boolean(activeGoalTitle) ||
    typeof taskCount === 'number' ||
    typeof pendingProposalCount === 'number' ||
    typeof patrolCount === 'number';

  return (
    <AnimatePresence>
      {xrayEnabled ? (
        <div key="xray-overlay-root" className="pointer-events-none fixed inset-0 z-[60]">
          {/* 520ms restrained cool-white / subtle-indigo scan sweep */}
          {!reduced && activeBeamNonce !== null && (
            <div
              aria-hidden="true"
              data-testid="xray-scan-beam"
              className="pointer-events-none fixed inset-0 z-[60] overflow-hidden"
            >
              <motion.div
                key={`beam-${activeBeamNonce}`}
                initial={{ y: '-32px', opacity: 0 }}
                animate={{
                  y: ['-32px', '100vh'],
                  opacity: [0, 0.95, 0.85, 0],
                }}
                transition={{
                  duration: SCAN_DURATION_SECONDS,
                  ease: GR_EASE.breath,
                  opacity: {
                    duration: SCAN_DURATION_SECONDS,
                    times: [0, 0.1, 0.82, 1],
                    ease: 'linear',
                  },
                }}
                onAnimationComplete={() => {
                  setActiveBeamNonce((current) => (current === activeBeamNonce ? null : current));
                }}
                className="relative h-[26px] w-full will-change-transform"
              >
                {/* 24px soft trailing gradient tail */}
                <div
                  className="h-[24px] w-full"
                  style={{
                    background:
                      'linear-gradient(180deg, rgba(199, 210, 254, 0) 0%, rgba(199, 210, 254, 0.06) 55%, rgba(226, 232, 240, 0.2) 100%)',
                  }}
                />
                {/* 2px razor-thin cool-white / subtle-indigo leading hairline */}
                <div
                  className="h-[2px] w-full"
                  style={{
                    background:
                      'linear-gradient(90deg, transparent 2%, rgba(199, 210, 254, 0.45) 18%, rgba(248, 250, 252, 0.9) 50%, rgba(199, 210, 254, 0.45) 82%, transparent 98%)',
                    boxShadow: '0 0 14px 1px rgba(199, 210, 254, 0.26)',
                  }}
                />
              </motion.div>
            </div>
          )}

          {/* Single-row dark-glass real-time kernel status micro-bar */}
          <motion.aside
            role="status"
            aria-label="透视模式内核状态"
            data-director-lifted={hasDirectorBarOpen ? 'true' : 'false'}
            initial={reduced ? { opacity: 0 } : { opacity: 0, y: 12, scale: 0.98 }}
            animate={reduced ? { opacity: 1 } : { opacity: 1, y: 0, scale: 1 }}
            exit={reduced ? { opacity: 0 } : { opacity: 0, y: 8, scale: 0.98 }}
            transition={reduced ? GR_REDUCED_FADE : GR_SPRINGS.popover}
            className={cn(
              'pointer-events-auto fixed left-1/2 z-[60] flex h-[38px] max-w-[calc(100vw-24px)] -translate-x-1/2 items-center gap-2.5 overflow-hidden rounded-[12px] px-3 text-[12px] leading-none text-[#F4F5F6] transition-[bottom] duration-200',
              hasDirectorBarOpen ? 'bottom-28' : 'bottom-3',
            )}
            style={{
              backgroundColor: 'rgba(14, 16, 20, 0.90)',
              border: '1px solid rgba(255, 255, 255, 0.12)',
              backdropFilter: 'blur(16px) saturate(150%)',
              WebkitBackdropFilter: 'blur(16px) saturate(150%)',
              boxShadow:
                'inset 0 1px 0 rgba(255, 255, 255, 0.1), 0 14px 36px -10px rgba(0, 0, 0, 0.54)',
            }}
          >
            {/* Status label */}
            <span className="inline-flex shrink-0 items-center gap-1.5 font-medium text-[#F4F5F6]">
              <span
                aria-hidden="true"
                className="h-1.5 w-1.5 shrink-0 rounded-full"
                style={{
                  backgroundColor: '#C7D2FE',
                  boxShadow: '0 0 8px rgba(199, 210, 254, 0.65)',
                }}
              />
              <span>透视模式</span>
            </span>

            {hasMetrics && (
              <>
                <span aria-hidden="true" className="h-3 w-px shrink-0 bg-white/12" />
                <div className="flex min-w-0 items-center gap-2 text-[11.5px] tabular-nums text-[#C8CDD6]">
                  {activeGoalTitle && (
                    <span className="max-w-[140px] truncate font-medium text-[#F4F5F6]">
                      {activeGoalTitle}
                    </span>
                  )}
                  {typeof taskCount === 'number' && (
                    <span className="whitespace-nowrap">
                      任务 <strong className="font-semibold text-[#F4F5F6]">{taskCount}</strong>
                    </span>
                  )}
                  {typeof pendingProposalCount === 'number' && (
                    <span className="whitespace-nowrap">
                      待审提案{' '}
                      <strong
                        className={cn(
                          'font-semibold',
                          pendingProposalCount > 0 ? 'text-[#E0E7FF]' : 'text-[#F4F5F6]',
                        )}
                      >
                        {pendingProposalCount}
                      </strong>
                    </span>
                  )}
                  {typeof patrolCount === 'number' && (
                    <span className="whitespace-nowrap">
                      巡检 <strong className="font-semibold text-[#F4F5F6]">{patrolCount}</strong>
                    </span>
                  )}
                </div>
              </>
            )}

            <span aria-hidden="true" className="hidden h-3 w-px shrink-0 bg-white/12 md:block" />

            <span className="hidden shrink-0 whitespace-nowrap text-[11.5px] text-[#9BA1AA] md:inline">
              约束求解 · 习惯校准 · 审计守卫
            </span>

            <span aria-hidden="true" className="h-3 w-px shrink-0 bg-white/12" />

            <button
              type="button"
              onClick={toggleXRay}
              aria-label="关闭透视模式"
              className="inline-flex h-6 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[8px] px-2 text-[11.5px] font-medium text-[#D1D5DB] transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white/70"
            >
              <kbd className="rounded-[4px] border border-white/15 bg-white/8 px-1 py-0.5 font-mono text-[10px] leading-none text-[#E5E7EB]">
                ⇧X
              </kbd>
              <span>关闭</span>
            </button>
          </motion.aside>
        </div>
      ) : null}
    </AnimatePresence>
  );
}
