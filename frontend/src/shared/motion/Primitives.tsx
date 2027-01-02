import { Loader2, Moon, Sparkles, Sun } from 'lucide-react';
import {
  AnimatePresence,
  motion,
  useReducedMotion,
  type HTMLMotionProps,
} from 'motion/react';
import {
  useEffect,
  useMemo,
  useRef,
  type ButtonHTMLAttributes,
  type HTMLAttributes,
  type MouseEvent,
  type ReactNode,
} from 'react';
import { cn } from '../../lib/utils';
import { useThemeMode } from '../../theme';
import { GR_EASE, GR_REDUCED_FADE, GR_SPRINGS } from './motionTokens';

/* ==================== 1. ObsidianAiButton ==================== */

export type ObsidianAiButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  loading?: boolean;
  loadingLabel?: string;
  size?: 'sm' | 'md';
  icon?: ReactNode;
};

export function ObsidianAiButton({
  loading = false,
  loadingLabel,
  size = 'md',
  icon,
  children,
  className,
  disabled,
  type = 'button',
  ...rest
}: ObsidianAiButtonProps) {
  const reduced = useReducedMotion();
  const isDisabled = Boolean(disabled || loading);

  const sizeClass =
    size === 'sm'
      ? 'h-8 px-3 text-[12px] leading-4 gap-1.5 rounded-[var(--gr-r-sm)]'
      : 'h-9 px-3.5 text-[13px] leading-5 gap-2 rounded-[var(--gr-r-md)]';

  const renderedIcon = loading ? (
    <Loader2
      className={cn(
        'size-3.5 shrink-0 text-[var(--gr-cyan)]',
        !reduced && 'animate-spin',
      )}
      aria-hidden="true"
    />
  ) : icon !== undefined ? (
    icon
  ) : (
    <Sparkles className="size-3.5 shrink-0 text-[var(--gr-ai)]" aria-hidden="true" />
  );

  // Separate HTML handlers that collide with Motion's typed gesture props
  const motionRest = rest as unknown as HTMLMotionProps<'button'>;

  return (
    <motion.button
      type={type}
      disabled={isDisabled}
      aria-busy={loading || undefined}
      data-generating={loading ? 'true' : undefined}
      whileTap={reduced || isDisabled ? undefined : { scale: 0.98 }}
      transition={reduced ? GR_REDUCED_FADE : GR_SPRINGS.snappy}
      className={cn(
        'gr-btn-ai inline-flex shrink-0 items-center justify-center font-medium whitespace-nowrap select-none',
        'outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)]',
        sizeClass,
        className,
      )}
      {...motionRest}
    >
      {renderedIcon}
      <span className="truncate">{loading && loadingLabel ? loadingLabel : children}</span>
    </motion.button>
  );
}

/* ==================== 2. SlidingNumber ==================== */

export interface SlidingNumberProps {
  value: number;
  prefix?: string;
  suffix?: string;
  decimals?: number;
  className?: string;
}

export function SlidingNumber({
  value,
  prefix = '',
  suffix = '',
  decimals = 0,
  className,
}: SlidingNumberProps) {
  const reduced = useReducedMotion();
  const safeValue = Number.isFinite(value) ? value : 0;
  const prevValueRef = useRef<number>(safeValue);
  const hasMountedRef = useRef(false);

  const direction = safeValue >= prevValueRef.current ? 1 : -1;
  const shouldAnimate = hasMountedRef.current && !reduced && safeValue !== prevValueRef.current;

  useEffect(() => {
    hasMountedRef.current = true;
    prevValueRef.current = safeValue;
  }, [safeValue]);

  const formatted = useMemo(() => {
    const safeDecimals = Math.max(0, Math.min(6, Math.floor(decimals)));
    return safeValue.toFixed(safeDecimals);
  }, [safeValue, decimals]);

  const chars = useMemo(() => formatted.split(''), [formatted]);

  return (
    <span
      className={cn('inline-flex items-baseline leading-none tabular-nums', className)}
      aria-label={`${prefix}${formatted}${suffix}`}
    >
      {prefix ? <span className="shrink-0 leading-none">{prefix}</span> : null}
      <span className="inline-flex items-baseline overflow-hidden leading-none">
        {chars.map((char, index) => {
          const isDigit = char >= '0' && char <= '9';
          if (!isDigit || reduced) {
            return (
              <span
                key={`static-${index}`}
                className={cn(
                  'inline-block leading-none',
                  isDigit && 'w-[1ch] text-center',
                )}
              >
                {char}
              </span>
            );
          }

          return (
            <span
              key={`slot-${index}`}
              className="relative inline-flex h-[1em] w-[1ch] shrink-0 items-center justify-center overflow-hidden leading-none"
            >
              <motion.span
                key={`digit-${index}-${char}`}
                initial={
                  shouldAnimate
                    ? { y: direction > 0 ? '0.85em' : '-0.85em', opacity: 0.25 }
                    : false
                }
                animate={{ y: '0em', opacity: 1 }}
                transition={GR_SPRINGS.snappy}
                className="inline-block w-[1ch] text-center leading-none"
              >
                {char}
              </motion.span>
            </span>
          );
        })}
      </span>
      {suffix ? <span className="shrink-0 leading-none">{suffix}</span> : null}
    </span>
  );
}

/* ==================== 3. GlowCard ==================== */

export type GlowCardTone = 'cyan' | 'ai' | 'amber' | 'emerald' | 'none';

export type GlowCardProps = HTMLAttributes<HTMLDivElement> & {
  glow?: GlowCardTone;
  interactive?: boolean;
};

export function GlowCard({
  glow = 'none',
  interactive = false,
  className,
  children,
  onMouseMove,
  onMouseLeave,
  ...rest
}: GlowCardProps) {
  const reduced = useReducedMotion();

  const handleMouseMove = (event: MouseEvent<HTMLDivElement>) => {
    if (interactive && !reduced && glow !== 'none') {
      const target = event.currentTarget;
      const rect = target.getBoundingClientRect();
      target.style.setProperty('--gr-spot-x', `${event.clientX - rect.left}px`);
      target.style.setProperty('--gr-spot-y', `${event.clientY - rect.top}px`);
      target.style.setProperty('--gr-spot-opacity', '0.30');
    }
    onMouseMove?.(event);
  };

  const handleMouseLeave = (event: MouseEvent<HTMLDivElement>) => {
    if (interactive && glow !== 'none') {
      event.currentTarget.style.setProperty('--gr-spot-opacity', '0.16');
    }
    onMouseLeave?.(event);
  };

  const baseClass = cn(
    'gr-surface-card rounded-[var(--gr-r-lg)]',
    glow !== 'none' && 'gr-glow-border',
    interactive &&
      'cursor-pointer hover:border-[var(--gr-border-strong)] hover:shadow-[var(--gr-shadow-control)]',
    className,
  );

  if (interactive && !reduced) {
    const motionRest = rest as unknown as HTMLMotionProps<'div'>;
    return (
      <motion.div
        data-glow={glow}
        whileHover={{ y: -1 }}
        transition={GR_SPRINGS.snappy}
        onMouseMove={handleMouseMove}
        onMouseLeave={handleMouseLeave}
        className={baseClass}
        {...motionRest}
      >
        {children}
      </motion.div>
    );
  }

  return (
    <div
      data-glow={glow}
      onMouseMove={handleMouseMove}
      onMouseLeave={handleMouseLeave}
      className={baseClass}
      {...rest}
    >
      {children}
    </div>
  );
}

/* ==================== 4. ThemeToggle ==================== */

export interface ThemeToggleProps {
  compact?: boolean;
  className?: string;
}

export function ThemeToggle({ compact = false, className }: ThemeToggleProps) {
  const { dark, toggle } = useThemeMode();
  const reduced = useReducedMotion();

  const ariaLabel = dark ? '切换至 Alabaster 浅色模式' : '切换至 Obsidian 暗色模式';

  if (compact) {
    return (
      <motion.button
        type="button"
        onClick={toggle}
        aria-label={ariaLabel}
        aria-pressed={dark}
        whileTap={reduced ? undefined : { scale: 0.96 }}
        transition={reduced ? GR_REDUCED_FADE : GR_SPRINGS.snappy}
        className={cn(
          'inline-flex size-8 shrink-0 items-center justify-center rounded-[var(--gr-r-sm)] border border-[var(--gr-border)] bg-[var(--bg-surface)] text-[var(--gr-text-secondary)] shadow-[var(--gr-shadow-card)]',
          'transition-[color,background-color,border-color,box-shadow] duration-[var(--gr-duration-fast)] ease-[var(--gr-ease-breath)]',
          'hover:border-[var(--gr-border-strong)] hover:bg-[var(--gr-surface-subtle)] hover:text-[var(--gr-text)]',
          'outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)]',
          className,
        )}
      >
        <span className="relative inline-flex size-4 items-center justify-center overflow-hidden">
          <AnimatePresence mode="wait" initial={false}>
            {dark ? (
              <motion.span
                key="moon"
                initial={reduced ? { opacity: 0 } : { rotate: -35, scale: 0.72, opacity: 0 }}
                animate={{ rotate: 0, scale: 1, opacity: 1 }}
                exit={reduced ? { opacity: 0 } : { rotate: 35, scale: 0.72, opacity: 0 }}
                transition={reduced ? GR_REDUCED_FADE : GR_SPRINGS.snappy}
                className="inline-flex items-center justify-center text-[var(--gr-cyan)]"
              >
                <Moon className="size-3.5" aria-hidden="true" />
              </motion.span>
            ) : (
              <motion.span
                key="sun"
                initial={reduced ? { opacity: 0 } : { rotate: 35, scale: 0.72, opacity: 0 }}
                animate={{ rotate: 0, scale: 1, opacity: 1 }}
                exit={reduced ? { opacity: 0 } : { rotate: -35, scale: 0.72, opacity: 0 }}
                transition={reduced ? GR_REDUCED_FADE : GR_SPRINGS.snappy}
                className="inline-flex items-center justify-center text-[var(--gr-amber)]"
              >
                <Sun className="size-3.5" aria-hidden="true" />
              </motion.span>
            )}
          </AnimatePresence>
        </span>
      </motion.button>
    );
  }

  return (
    <motion.button
      type="button"
      onClick={toggle}
      aria-label={ariaLabel}
      aria-pressed={dark}
      whileTap={reduced ? undefined : { scale: 0.97 }}
      transition={reduced ? GR_REDUCED_FADE : GR_SPRINGS.snappy}
      className={cn(
        'inline-flex h-8 shrink-0 items-center gap-0.5 rounded-[var(--gr-r-full)] border border-[var(--gr-border)] bg-[var(--bg-surface)] p-0.5 shadow-[var(--gr-shadow-card)]',
        'transition-[border-color,box-shadow,background-color] duration-[var(--gr-duration-fast)] ease-[var(--gr-ease-breath)]',
        'hover:border-[var(--gr-border-strong)]',
        'outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)]',
        className,
      )}
    >
      <span
        className={cn(
          'inline-flex h-6 items-center gap-1 rounded-[var(--gr-r-full)] px-2 text-[11px] font-medium transition-colors duration-[var(--gr-duration-fast)]',
          dark
            ? 'bg-[var(--bg-elevated)] text-[var(--gr-cyan)] shadow-[var(--gr-specular-top)]'
            : 'text-[var(--gr-text-muted)]',
        )}
      >
        <Moon className="size-3 shrink-0" aria-hidden="true" />
        <span>暗</span>
      </span>
      <span
        className={cn(
          'inline-flex h-6 items-center gap-1 rounded-[var(--gr-r-full)] px-2 text-[11px] font-medium transition-colors duration-[var(--gr-duration-fast)]',
          !dark
            ? 'bg-[var(--bg-elevated)] text-[var(--gr-amber)] shadow-[var(--gr-specular-top)]'
            : 'text-[var(--gr-text-muted)]',
        )}
      >
        <Sun className="size-3 shrink-0" aria-hidden="true" />
        <span>亮</span>
      </span>
    </motion.button>
  );
}

/* ==================== 5. SmoothCollapse ==================== */

export interface SmoothCollapseProps {
  open: boolean;
  children: ReactNode;
  className?: string;
}

export function SmoothCollapse({ open, children, className }: SmoothCollapseProps) {
  const reduced = useReducedMotion();

  return (
    <AnimatePresence initial={false}>
      {open ? (
        <motion.div
          key="collapse-body"
          initial={reduced ? { opacity: 0 } : { height: 0, opacity: 0 }}
          animate={reduced ? { opacity: 1 } : { height: 'auto', opacity: 1 }}
          exit={reduced ? { opacity: 0 } : { height: 0, opacity: 0 }}
          transition={
            reduced
              ? GR_REDUCED_FADE
              : {
                  height: GR_SPRINGS.drawer,
                  opacity: { duration: 0.16, ease: GR_EASE.breath },
                }
          }
          className={cn('overflow-hidden', className)}
        >
          {children}
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}
