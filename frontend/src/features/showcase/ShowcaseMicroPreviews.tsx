import { useEffect, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import {
  ArrowDown,
  ArrowRight,
  BookOpenCheck,
  CalendarClock,
  Check,
  CheckCircle2,
  Clock,
  Lock,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Terminal,
  X,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { SHOWCASE_SPRINGS, TextShimmer } from './ShowcasePrimitives';

/* ==========================================================================
 * 1. ScheduleSandboxPreview — 硬约束排期沙盘微预览
 * ========================================================================== */

export function ScheduleSandboxPreview() {
  const [solved, setSolved] = useState(false);
  const reducedMotion = useReducedMotion();

  const dailyHours = solved ? 5.5 : 7.5;
  const loadPercent = solved ? 68.75 : 93.75; // 6.0h redline sits at 75% of 8.0h axis

  return (
    <div
      data-testid="micro-preview-schedule"
      className="flex flex-col gap-3.5 rounded-[12px] border border-[var(--gr-border)] bg-[var(--bg-canvas)] p-3.5 shadow-[var(--gr-specular-top)] sm:p-4"
    >
      {/* Top Control & Status Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div
          role="group"
          aria-label="排期沙盘状态切换"
          className="inline-flex items-center rounded-[9px] border border-[var(--gr-border)] bg-[var(--bg-surface)] p-0.5"
        >
          <button
            type="button"
            onClick={() => setSolved(false)}
            aria-pressed={!solved}
            className={cn(
              'cursor-pointer rounded-[7px] px-2.5 py-1 text-xs font-medium transition-all duration-150',
              !solved
                ? 'bg-[var(--gr-sc-cta-bg)] text-[var(--gr-sc-cta-fg)] shadow-[var(--gr-sc-cta-shadow)]'
                : 'text-[var(--gr-ink-2)] hover:text-[var(--gr-ink-1)]',
            )}
          >
            冲突态
          </button>
          <button
            type="button"
            onClick={() => setSolved(true)}
            aria-pressed={solved}
            className={cn(
              'cursor-pointer rounded-[7px] px-2.5 py-1 text-xs font-medium transition-all duration-150',
              solved
                ? 'bg-[var(--gr-sc-cta-bg)] text-[var(--gr-sc-cta-fg)] shadow-[var(--gr-sc-cta-shadow)]'
                : 'text-[var(--gr-ink-2)] hover:text-[var(--gr-ink-1)]',
            )}
          >
            一键求解后
          </button>
        </div>

        <div className="inline-flex items-center gap-1.5 text-xs tabular-nums">
          <span
            className="size-1.5 rounded-full transition-colors duration-200"
            style={{
              backgroundColor: solved
                ? 'var(--gr-sc-pass-ink)'
                : 'var(--gr-sc-fail-ink)',
            }}
            aria-hidden="true"
          />
          <span
            className="font-medium transition-colors duration-200"
            style={{
              color: solved ? 'var(--gr-sc-pass-ink)' : 'var(--gr-sc-fail-ink)',
            }}
          >
            {solved ? '负载安全' : '过载冲突'}
          </span>
          <span className="font-mono text-[var(--gr-ink-3)]">
            {dailyHours.toFixed(1)}h
          </span>
        </div>
      </div>

      {/* Daily Load Meter with 6.0h Redline */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between text-[11px] text-[var(--gr-ink-3)]">
          <span>今日专注负载</span>
          <span className="font-mono tabular-nums">
            <span className="text-[var(--gr-ink-1)]">{dailyHours.toFixed(1)}h</span>
            {' / 6.0h 安全红线'}
          </span>
        </div>
        <div className="relative h-2 overflow-hidden rounded-full bg-[var(--bg-elevated)] ring-1 ring-inset ring-[var(--gr-border)]">
          <motion.div
            className="h-full rounded-full transition-colors duration-200"
            style={{
              backgroundColor: solved
                ? 'var(--gr-ink-2)'
                : 'var(--gr-sc-fail-ink)',
            }}
            initial={false}
            animate={{ width: `${loadPercent}%` }}
            transition={reducedMotion ? { duration: 0 } : SHOWCASE_SPRINGS.smooth}
          />
          {/* 6.0h cap hairline marker at 75% */}
          <div
            className="pointer-events-none absolute top-0 bottom-0 left-[75%] w-px bg-[var(--gr-ink-2)] opacity-60"
            aria-hidden="true"
          />
        </div>
      </div>

      {/* Timeline Slots */}
      <div className="space-y-2">
        {/* Anchored Block 1 */}
        <div className="flex items-center justify-between gap-2 rounded-[9px] border border-[var(--gr-border)] bg-[var(--bg-surface)] px-3 py-2">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="font-mono text-[11px] text-[var(--gr-ink-3)] tabular-nums">
              09:30–11:30
            </span>
            <span className="truncate text-[13px] font-medium text-[var(--gr-ink-1)]">
              核心算法实验复现
            </span>
          </div>
          <span className="shrink-0 font-mono text-[11px] text-[var(--gr-ink-3)] tabular-nums">
            2.0h
          </span>
        </div>

        {/* Locked Commitment Block 2 */}
        <div className="flex items-center justify-between gap-2 rounded-[9px] border border-[var(--gr-border)] bg-[var(--bg-surface)] px-3 py-2">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="font-mono text-[11px] text-[var(--gr-ink-3)] tabular-nums">
              14:00–16:30
            </span>
            <span className="truncate text-[13px] font-medium text-[var(--gr-ink-1)]">
              导师组会
            </span>
            <span className="inline-flex shrink-0 items-center gap-1 rounded-[5px] border border-[var(--gr-border)] bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[10px] text-[var(--gr-ink-2)]">
              <Lock className="size-3" strokeWidth={1.75} aria-hidden="true" />
              已锁定
            </span>
          </div>
          <span className="shrink-0 font-mono text-[11px] text-[var(--gr-ink-3)] tabular-nums">
            2.5h
          </span>
        </div>

        {/* Shifting / Re-solved Block 3 */}
        <motion.div
          layout={!reducedMotion}
          transition={reducedMotion ? { duration: 0 } : SHOWCASE_SPRINGS.snappy}
          className="rounded-[9px] border px-3 py-2 transition-colors duration-200"
          style={{
            borderColor: solved
              ? 'var(--gr-sc-pass-border)'
              : 'var(--gr-sc-fail-border)',
            backgroundColor: solved
              ? 'var(--gr-sc-pass-wash)'
              : 'var(--gr-sc-fail-wash)',
          }}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2.5">
              <span className="font-mono text-[11px] text-[var(--gr-ink-2)] tabular-nums">
                {solved ? '19:30–20:30' : '15:00–18:00'}
              </span>
              <span className="truncate text-[13px] font-medium text-[var(--gr-ink-1)]">
                {solved ? '论文第三章核心提纲' : '毕业论文第三章初稿'}
              </span>
            </div>
            <span
              className="shrink-0 font-mono text-[11px] font-medium tabular-nums"
              style={{
                color: solved
                  ? 'var(--gr-sc-pass-ink)'
                  : 'var(--gr-sc-fail-ink)',
              }}
            >
              {solved ? '1.0h · 已避让' : '3.0h · 重叠 90m'}
            </span>
          </div>

          {solved ? (
            <motion.div
              key="deferred-note"
              initial={reducedMotion ? false : { opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
              className="mt-1.5 flex items-center justify-between border-t border-[var(--gr-border)] pt-1.5 text-[11px] text-[var(--gr-ink-2)]"
            >
              <span className="inline-flex items-center gap-1.5">
                <CalendarClock
                  className="size-3.5 text-[var(--gr-ink-3)]"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                其余图表细节自动顺延至次日 09:30
              </span>
              <span className="font-mono text-[var(--gr-ink-3)] tabular-nums">
                +2.0h
              </span>
            </motion.div>
          ) : (
            <motion.div
              key="conflict-note"
              initial={reducedMotion ? false : { opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
              className="mt-1.5 flex items-center justify-between border-t border-[var(--gr-border)] pt-1.5 text-[11px] text-[var(--gr-ink-2)]"
            >
              <span>与导师组会时间冲突，且超出今日 6.0h 红线</span>
              <button
                type="button"
                onClick={() => setSolved(true)}
                className="inline-flex shrink-0 cursor-pointer items-center gap-1 font-medium text-[var(--gr-ink-1)] underline-offset-4 hover:underline"
              >
                立即求解
                <ArrowRight className="size-3" strokeWidth={1.75} aria-hidden="true" />
              </button>
            </motion.div>
          )}
        </motion.div>
      </div>

      {/* Footer Receipt */}
      <div className="flex items-center justify-between border-t border-[var(--gr-border)] pt-2.5 text-[11px] text-[var(--gr-ink-3)]">
        <span>
          {solved
            ? '已保护锁定承诺并压回安全红线'
            : '点击「一键求解后」查看约束重排效果'}
        </span>
        <span className="font-mono tabular-nums text-[var(--gr-ink-2)]">
          {solved ? '求解耗时 14ms' : '待求解'}
        </span>
      </div>
    </div>
  );
}

/* ==========================================================================
 * 2. WechatLoopPreview — 微信实时闭环微预览
 * ========================================================================== */

interface WechatScenario {
  id: 'overtime' | 'meeting';
  label: string;
  sentAt: string;
  message: string;
  intentSummary: string;
  taskTitle: string;
  beforeSlot: string;
  afterSlot: string;
  guardrailNote: string;
  latencyMs: number;
}

const WECHAT_SCENARIOS: WechatScenario[] = [
  {
    id: 'overtime',
    label: '临时加班顺延',
    sentAt: '18:12',
    message: '今晚临时加班，论文初稿往后顺延 1 小时',
    intentSummary: '识别顺延 +60m · 休眠红线校验通过',
    taskTitle: '论文初稿撰写',
    beforeSlot: '19:30–21:00',
    afterSlot: '20:30–22:00',
    guardrailNote: '避开 22:30 休眠红线 · 日历与工作台已同步',
    latencyMs: 12,
  },
  {
    id: 'meeting',
    label: '例会提前改期',
    sentAt: '20:45',
    message: '明早导师例会提前到九点，英语听力改到午休后',
    intentSummary: '识别跨时段迁移 · 锁定例会窗无冲突',
    taskTitle: '英语听力精练',
    beforeSlot: '09:00–09:45',
    afterSlot: '13:30–14:15',
    guardrailNote: '绕行 09:00 例会承诺 · 微信确认回执已送达',
    latencyMs: 15,
  },
];

export function WechatLoopPreview() {
  const [scenarioIdx, setScenarioIdx] = useState(0);
  const [parsing, setParsing] = useState(false);
  const timerRef = useRef<number | null>(null);
  const reducedMotion = useReducedMotion();

  const scenario = WECHAT_SCENARIOS[scenarioIdx] ?? WECHAT_SCENARIOS[0];

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, []);

  const triggerScenario = (nextIndex: number) => {
    setScenarioIdx(nextIndex);
    if (reducedMotion) {
      setParsing(false);
      return;
    }
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
    }
    setParsing(true);
    timerRef.current = window.setTimeout(() => {
      setParsing(false);
      timerRef.current = null;
    }, 320);
  };

  return (
    <div
      data-testid="micro-preview-wechat"
      className="flex flex-col gap-3 rounded-[12px] border border-[var(--gr-border)] bg-[var(--bg-canvas)] p-3.5 shadow-[var(--gr-specular-top)] sm:p-4"
    >
      {/* Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex items-center gap-1.5 text-xs text-[var(--gr-ink-2)]">
          <Smartphone className="size-4 text-[var(--gr-ink-3)]" strokeWidth={1.75} aria-hidden="true" />
          <span className="font-medium text-[var(--gr-ink-1)]">微信执行通道</span>
        </div>

        <div className="flex items-center gap-1">
          {WECHAT_SCENARIOS.map((item, idx) => {
            const active = idx === scenarioIdx;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => triggerScenario(idx)}
                aria-pressed={active}
                className={cn(
                  'cursor-pointer rounded-[7px] border px-2 py-1 text-[11px] font-medium transition-all duration-150',
                  active
                    ? 'border-transparent bg-[var(--gr-sc-cta-bg)] text-[var(--gr-sc-cta-fg)] shadow-[var(--gr-sc-cta-shadow)]'
                    : 'border-[var(--gr-border)] bg-[var(--bg-surface)] text-[var(--gr-ink-2)] hover:border-[var(--gr-border-strong)] hover:text-[var(--gr-ink-1)]',
                )}
              >
                {item.label}
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => triggerScenario(scenarioIdx)}
            aria-label="重新推演微信重排回执"
            title="重新推演"
            className="inline-flex size-7 cursor-pointer items-center justify-center rounded-[7px] border border-[var(--gr-border)] bg-[var(--bg-surface)] text-[var(--gr-ink-2)] transition-colors hover:border-[var(--gr-border-strong)] hover:text-[var(--gr-ink-1)]"
          >
            <RefreshCw
              className={cn('size-3.5', parsing && 'animate-spin')}
              strokeWidth={1.75}
              aria-hidden="true"
            />
          </button>
        </div>
      </div>

      {/* Incoming WeChat Message Bubble */}
      <div className="flex justify-end">
        <div className="max-w-[92%] rounded-[11px] rounded-tr-[4px] border border-[var(--gr-border-strong)] bg-[var(--bg-elevated)] px-3 py-2 shadow-[var(--gr-specular-top)]">
          <div className="text-[13px] leading-snug text-[var(--gr-ink-1)]">
            「{scenario.message}」
          </div>
          <div className="mt-1 flex items-center justify-end gap-1.5 font-mono text-[10.5px] text-[var(--gr-ink-3)] tabular-nums">
            <span>微信发送</span>
            <span>·</span>
            <span>{scenario.sentAt}</span>
          </div>
        </div>
      </div>

      {/* Middle Parsing Connector */}
      <div className="flex items-center gap-2 px-1 text-[11px] text-[var(--gr-ink-3)]">
        <ArrowDown className="size-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
        {parsing ? (
          <TextShimmer className="text-[11px] font-medium">
            正在解析自然语言意图并重排时间窗…
          </TextShimmer>
        ) : (
          <span className="truncate">{scenario.intentSummary}</span>
        )}
      </div>

      {/* Synced Schedule Change Receipt Card */}
      <motion.div
        key={`${scenario.id}-${parsing ? 'parsing' : 'ready'}`}
        initial={reducedMotion ? false : { opacity: 0, y: 5 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
        className="rounded-[10px] border bg-[var(--bg-surface)] p-3 shadow-[var(--gr-specular-top)]"
        style={{ borderColor: 'var(--gr-sc-pass-border)' }}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--gr-ink-1)]">
            <span
              className="size-1.5 rounded-full"
              style={{ backgroundColor: 'var(--gr-sc-pass-ink)' }}
              aria-hidden="true"
            />
            <span>{parsing ? '正在生成排期回执…' : '排期变更回执已回传'}</span>
          </div>
          <span className="font-mono text-[11px] text-[var(--gr-ink-3)] tabular-nums">
            {scenario.latencyMs}ms
          </span>
        </div>

        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-[8px] border border-[var(--gr-border)] bg-[var(--bg-elevated)] px-2.5 py-1.5">
          <span className="text-[12.5px] font-medium text-[var(--gr-ink-1)]">
            {scenario.taskTitle}
          </span>
          <div className="inline-flex items-center gap-1.5 font-mono text-[11px] tabular-nums">
            <span className="text-[var(--gr-ink-3)] line-through">
              {scenario.beforeSlot}
            </span>
            <ArrowRight className="size-3 text-[var(--gr-ink-3)]" strokeWidth={1.75} aria-hidden="true" />
            <span
              className="font-medium"
              style={{ color: 'var(--gr-sc-pass-ink)' }}
            >
              {scenario.afterSlot}
            </span>
          </div>
        </div>

        <div className="mt-2 flex items-center gap-1.5 text-[11px] text-[var(--gr-ink-2)]">
          <CheckCircle2
            className="size-3.5 shrink-0"
            style={{ color: 'var(--gr-sc-pass-ink)' }}
            strokeWidth={1.75}
            aria-hidden="true"
          />
          <span className="truncate">{scenario.guardrailNote}</span>
        </div>
      </motion.div>
    </div>
  );
}

/* ==========================================================================
 * 3. NightlyReviewPreview — 夜间复盘方法卡微预览
 * ========================================================================== */

interface ReviewStep {
  label: string;
  state: 'done' | 'current' | 'upcoming';
}

const MEMORY_RHYTHM_STEPS: ReviewStep[] = [
  { label: 'D+1', state: 'done' },
  { label: 'D+2', state: 'done' },
  { label: 'D+4', state: 'done' },
  { label: 'D+7', state: 'current' },
  { label: 'D+14', state: 'upcoming' },
  { label: 'D+30', state: 'upcoming' },
  { label: '内化', state: 'upcoming' },
];

export function NightlyReviewPreview() {
  const [tab, setTab] = useState<'record' | 'method'>('method');
  const reducedMotion = useReducedMotion();

  return (
    <div
      data-testid="micro-preview-review"
      className="flex flex-col gap-3.5 rounded-[12px] border border-[var(--gr-border)] bg-[var(--bg-canvas)] p-3.5 shadow-[var(--gr-specular-top)] sm:p-4"
    >
      {/* Top Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div
          role="group"
          aria-label="夜间复盘卡片切换"
          className="inline-flex items-center rounded-[9px] border border-[var(--gr-border)] bg-[var(--bg-surface)] p-0.5"
        >
          <button
            type="button"
            onClick={() => setTab('record')}
            aria-pressed={tab === 'record'}
            className={cn(
              'cursor-pointer rounded-[7px] px-2.5 py-1 text-xs font-medium transition-all duration-150',
              tab === 'record'
                ? 'bg-[var(--gr-sc-cta-bg)] text-[var(--gr-sc-cta-fg)] shadow-[var(--gr-sc-cta-shadow)]'
                : 'text-[var(--gr-ink-2)] hover:text-[var(--gr-ink-1)]',
            )}
          >
            记录卡
          </button>
          <button
            type="button"
            onClick={() => setTab('method')}
            aria-pressed={tab === 'method'}
            className={cn(
              'cursor-pointer rounded-[7px] px-2.5 py-1 text-xs font-medium transition-all duration-150',
              tab === 'method'
                ? 'bg-[var(--gr-sc-cta-bg)] text-[var(--gr-sc-cta-fg)] shadow-[var(--gr-sc-cta-shadow)]'
                : 'text-[var(--gr-ink-2)] hover:text-[var(--gr-ink-1)]',
            )}
          >
            沉淀方法卡
          </button>
        </div>

        <span className="inline-flex items-center gap-1 font-mono text-[11px] text-[var(--gr-ink-3)] tabular-nums">
          <Clock className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
          22:15 复盘触发
        </span>
      </div>

      {/* Animated Card Body */}
      {tab === 'record' ? (
        <motion.div
          key="review-record"
          initial={reducedMotion ? false : { opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
          className="flex flex-col gap-2.5 rounded-[10px] border border-[var(--gr-border)] bg-[var(--bg-surface)] p-3 shadow-[var(--gr-specular-top)]"
        >
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="font-medium text-[var(--gr-ink-1)]">今日执行偏差摘要</span>
            <span className="font-mono text-[11px] text-[var(--gr-ink-3)] tabular-nums">
              达成 4/5 · 拖延 +25m
            </span>
          </div>
          <p className="text-[12.5px] leading-relaxed text-[var(--gr-ink-2)]">
            晚间连续撰写论文超过 90 分钟后注意力下滑 34%，收尾校验超时 25 分钟并挤压了次日准备时间。
          </p>
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--gr-border)] pt-2">
            <div className="flex items-center gap-1.5 text-[11px] text-[var(--gr-ink-3)]">
              <span className="rounded-[5px] border border-[var(--gr-border)] bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[var(--gr-ink-2)]">
                单块过长
              </span>
              <span className="rounded-[5px] border border-[var(--gr-border)] bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[var(--gr-ink-2)]">
                缺少中段缓冲
              </span>
            </div>
            <button
              type="button"
              onClick={() => setTab('method')}
              className="inline-flex cursor-pointer items-center gap-1 text-[11.5px] font-medium text-[var(--gr-ink-1)] underline-offset-4 hover:underline"
            >
              提炼为方法卡
              <ArrowRight className="size-3" strokeWidth={1.75} aria-hidden="true" />
            </button>
          </div>
        </motion.div>
      ) : (
        <motion.div
          key="review-method"
          initial={reducedMotion ? false : { opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
          className="flex flex-col gap-2.5 rounded-[10px] border border-[var(--gr-border-strong)] bg-[var(--bg-surface)] p-3 shadow-[var(--gr-specular-top)]"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--gr-ink-1)]">
              <BookOpenCheck className="size-4 text-[var(--gr-ink-2)]" strokeWidth={1.75} aria-hidden="true" />
              <span>法则 #14 · 高耗能块 50/10 切分</span>
            </div>
            <span
              className="inline-flex items-center gap-1 text-[11px] font-medium"
              style={{ color: 'var(--gr-sc-pass-ink)' }}
            >
              <span
                className="size-1.5 rounded-full"
                style={{ backgroundColor: 'var(--gr-sc-pass-ink)' }}
                aria-hidden="true"
              />
              已注入次日排期
            </span>
          </div>
          <p className="text-[12.5px] leading-relaxed text-[var(--gr-ink-2)]">
            凡预计超过 90 分钟的写作与推导任务，自动拆分为 50 分钟专注段与 10 分钟缓冲段，并优先分配至上午黄金窗。
          </p>
        </motion.div>
      )}

      {/* Memory Review Rhythm Dot Matrix */}
      <div className="rounded-[10px] border border-[var(--gr-border)] bg-[var(--bg-surface)] px-3 py-2.5">
        <div className="mb-2 flex items-center justify-between text-[11px]">
          <span className="text-[var(--gr-ink-2)]">记忆复习节律点阵</span>
          <span className="font-mono text-[var(--gr-ink-1)] tabular-nums">
            策略召回留存 94%
          </span>
        </div>
        <div className="relative flex items-center justify-between gap-1 pt-1">
          <div
            className="pointer-events-none absolute top-[11px] right-3 left-3 h-px bg-[var(--gr-border-strong)]"
            aria-hidden="true"
          />
          {MEMORY_RHYTHM_STEPS.map((step) => (
            <div
              key={step.label}
              className="relative z-10 flex flex-col items-center gap-1.5"
            >
              <span
                className={cn(
                  'flex size-3 items-center justify-center rounded-full border transition-all',
                  step.state === 'done' &&
                    'border-[var(--gr-sc-cta-bg)] bg-[var(--gr-sc-cta-bg)]',
                  step.state === 'current' && 'bg-[var(--bg-surface)]',
                  step.state === 'upcoming' &&
                    'border-[var(--gr-border-strong)] bg-[var(--bg-canvas)]',
                )}
                style={
                  step.state === 'current'
                    ? {
                        borderColor: 'var(--gr-sc-pass-ink)',
                        boxShadow: '0 0 0 2px var(--gr-sc-pass-border)',
                      }
                    : undefined
                }
                aria-hidden="true"
              >
                {step.state === 'current' && (
                  <span
                    className="size-1.5 rounded-full"
                    style={{ backgroundColor: 'var(--gr-sc-pass-ink)' }}
                  />
                )}
              </span>
              <span
                className={cn(
                  'font-mono text-[10px] tabular-nums',
                  step.state === 'current'
                    ? 'font-medium text-[var(--gr-ink-1)]'
                    : 'text-[var(--gr-ink-3)]',
                )}
              >
                {step.label}
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/* ==========================================================================
 * 4. ExternalAgentBridgePreview — 外部 AI 接入与护栏审校微预览
 * ========================================================================== */

type AuditMode = 'blocked' | 'allowed';

interface AuditDemoCase {
  client: string;
  toolCall: string;
  verdictTitle: string;
  verdictDetail: string;
  latencyMs: number;
  checks: Array<{ label: string; pass: boolean }>;
}

const AUDIT_CASES: Record<AuditMode, AuditDemoCase> = {
  blocked: {
    client: 'Codex 客户端',
    toolCall: 'schedule.overwrite_day({ deleteCompleted: true })',
    verdictTitle: '护栏拦截 · 拒绝越权写入',
    verdictDetail:
      '检测到覆盖 2 项已完成里程碑指令，状态机不可变锁已阻断并保全当前原子快照。',
    latencyMs: 6,
    checks: [
      { label: '身份握手签名', pass: true },
      { label: '写入权限作用域', pass: false },
      { label: '硬约束沙箱审校', pass: false },
    ],
  },
  allowed: {
    client: 'Claude 客户端',
    toolCall: 'schedule.propose_slot({ task: "答辩全流程彩排", mins: 45 })',
    verdictTitle: '审校放行 · 生成差异预览',
    verdictDetail:
      '命中 16:30–17:15 合法空窗且不触碰负载红线，已写入待确认差异队列。',
    latencyMs: 9,
    checks: [
      { label: '身份握手签名', pass: true },
      { label: '写入权限作用域', pass: true },
      { label: '硬约束沙箱审校', pass: true },
    ],
  },
};

export function ExternalAgentBridgePreview() {
  const [mode, setMode] = useState<AuditMode>('blocked');
  const reducedMotion = useReducedMotion();

  const current = AUDIT_CASES[mode];
  const isBlocked = mode === 'blocked';

  return (
    <div
      data-testid="micro-preview-external-ai"
      className="flex flex-col gap-3 rounded-[12px] border border-[var(--gr-border)] bg-[var(--bg-canvas)] p-3.5 shadow-[var(--gr-specular-top)] sm:p-4"
    >
      {/* Top Handshake & Mode Trigger */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex items-center gap-1.5 text-xs">
          <Terminal className="size-4 text-[var(--gr-ink-3)]" strokeWidth={1.75} aria-hidden="true" />
          <span className="font-medium text-[var(--gr-ink-1)]">开放工具协议握手</span>
          <span className="inline-flex items-center gap-1 text-[11px] text-[var(--gr-ink-3)]">
            <span
              className="size-1.5 rounded-full"
              style={{ backgroundColor: 'var(--gr-sc-pass-ink)' }}
              aria-hidden="true"
            />
            已鉴权
          </span>
        </div>

        <div
          role="group"
          aria-label="外部代理审校演示切换"
          className="inline-flex items-center rounded-[9px] border border-[var(--gr-border)] bg-[var(--bg-surface)] p-0.5"
        >
          <button
            type="button"
            onClick={() => setMode('blocked')}
            aria-pressed={isBlocked}
            className={cn(
              'cursor-pointer rounded-[7px] px-2.5 py-1 text-xs font-medium transition-all duration-150',
              isBlocked
                ? 'bg-[var(--gr-sc-cta-bg)] text-[var(--gr-sc-cta-fg)] shadow-[var(--gr-sc-cta-shadow)]'
                : 'text-[var(--gr-ink-2)] hover:text-[var(--gr-ink-1)]',
            )}
          >
            越权写入拦截
          </button>
          <button
            type="button"
            onClick={() => setMode('allowed')}
            aria-pressed={!isBlocked}
            className={cn(
              'cursor-pointer rounded-[7px] px-2.5 py-1 text-xs font-medium transition-all duration-150',
              !isBlocked
                ? 'bg-[var(--gr-sc-cta-bg)] text-[var(--gr-sc-cta-fg)] shadow-[var(--gr-sc-cta-shadow)]'
                : 'text-[var(--gr-ink-2)] hover:text-[var(--gr-ink-1)]',
            )}
          >
            合法排期放行
          </button>
        </div>
      </div>

      {/* Monospace Incoming Tool Call */}
      <div className="rounded-[9px] border border-[var(--gr-border)] bg-[var(--bg-elevated)] px-3 py-2">
        <div className="flex items-center justify-between text-[11px] text-[var(--gr-ink-3)]">
          <span>外部调用源 · {current.client}</span>
          <span className="font-mono tabular-nums">审校 {current.latencyMs}ms</span>
        </div>
        <div className="mt-1 truncate font-mono text-[11.5px] text-[var(--gr-ink-1)]">
          {current.toolCall}
        </div>
      </div>

      {/* Guardrail Verdict Panel */}
      <motion.div
        key={mode}
        initial={reducedMotion ? false : { opacity: 0, y: 5 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
        className="rounded-[10px] border p-3 transition-colors duration-200"
        style={{
          borderColor: isBlocked
            ? 'var(--gr-sc-fail-border)'
            : 'var(--gr-sc-pass-border)',
          backgroundColor: isBlocked
            ? 'var(--gr-sc-fail-wash)'
            : 'var(--gr-sc-pass-wash)',
        }}
      >
        <div className="flex items-center gap-2 text-xs font-medium">
          {isBlocked ? (
            <ShieldAlert
              className="size-4 shrink-0"
              style={{ color: 'var(--gr-sc-fail-ink)' }}
              strokeWidth={1.75}
              aria-hidden="true"
            />
          ) : (
            <ShieldCheck
              className="size-4 shrink-0"
              style={{ color: 'var(--gr-sc-pass-ink)' }}
              strokeWidth={1.75}
              aria-hidden="true"
            />
          )}
          <span
            style={{
              color: isBlocked
                ? 'var(--gr-sc-fail-ink)'
                : 'var(--gr-sc-pass-ink)',
            }}
          >
            {current.verdictTitle}
          </span>
        </div>
        <p className="mt-1.5 text-[12px] leading-relaxed text-[var(--gr-ink-2)]">
          {current.verdictDetail}
        </p>
      </motion.div>

      {/* 3-Point Audit Checklist */}
      <div className="grid grid-cols-3 gap-1.5">
        {current.checks.map((check) => (
          <div
            key={check.label}
            className="flex items-center justify-center gap-1 rounded-[7px] border border-[var(--gr-border)] bg-[var(--bg-surface)] px-2 py-1.5 text-[11px] text-[var(--gr-ink-2)]"
          >
            {check.pass ? (
              <Check
                className="size-3.5 shrink-0"
                style={{ color: 'var(--gr-sc-pass-ink)' }}
                strokeWidth={1.75}
                aria-hidden="true"
              />
            ) : (
              <X
                className="size-3.5 shrink-0"
                style={{ color: 'var(--gr-sc-fail-ink)' }}
                strokeWidth={1.75}
                aria-hidden="true"
              />
            )}
            <span className="truncate">{check.label}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
