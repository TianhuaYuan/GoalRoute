import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type CSSProperties,
} from 'react';
import { motion, useReducedMotion } from 'motion/react';
import {
  ArrowLeft,
  ArrowRight,
  CalendarClock,
  Check,
  ChevronRight,
  Compass,
  Link2,
  MessageSquareText,
  Sparkles,
  X,
} from 'lucide-react';
import { useImeGuard } from '../../shared/hooks/useImeGuard';
import { GR_EASE, GR_REDUCED_FADE, GR_SPRINGS } from '../../shared/motion/motionTokens';
import type { OnboardingTourOverlayProps, OnboardingTourStep } from './types';

export const ONBOARDING_TOUR_STORAGE_KEY = 'goalroute:onboarding-tour:v4';

export const ONBOARDING_TOUR_STEPS: readonly OnboardingTourStep[] = [
  {
    id: 'assistant',
    stepNumber: 1,
    spaceLabel: '个人助手',
    title: '把想法拆成每天做得到的节奏',
    subtitle: '从一句模糊念头，到清晰可落地的行动清单',
    summary:
      '不用一开始就写满复杂表格。只要用平时说话的方式讲出目标，个人助手会帮你理清阶段重点、估算投入时间，并安排进每天吃得消的节奏里。',
    highlights: [
      '用日常对话说出目标，直接拆成今天就能迈出的第一步',
      '按照你的真实空闲时段排布任务，避免透支与堆积',
      '随时按 ⌘ J 唤起个人副驾，边聊边微调当前安排',
    ],
    shortcutHint: ['G', 'H'],
    durationLabel: '约 15 秒',
  },
  {
    id: 'plan',
    stepNumber: 2,
    spaceLabel: '计划与执行',
    title: '看懂排期依据，专注当下不被打断',
    subtitle: '每项安排都有来龙去脉，执行界面清爽留白',
    summary:
      '面对一长串待办时，最容易犹豫先做哪一件。在这里，你可以一眼看清每件事为什么排在今天，进入专注时段后只留眼前这一步。',
    highlights: [
      '按 ⇧ X 展开排期依据透视，看清先后顺序与依赖原因',
      '专注模式自动收起多余干扰，完成一步顺手勾选记录',
      '日程临时变化时一键顺延重排，后续节奏不连锁打乱',
    ],
    shortcutHint: ['G', 'P'],
    durationLabel: '约 15 秒',
  },
  {
    id: 'memory',
    stepNumber: 3,
    spaceLabel: '记忆与技能',
    title: '越用越懂你的习惯，复盘自动沉淀方法',
    subtitle: '记录下你的高效规律，让每一次努力都能复用',
    summary:
      '你几点状态最好、哪类任务容易卡壳、哪种拆解方式最顺手——GoalRoute 会在日常使用中记住这些规律，并在每次复盘时沉淀成可复用的方法。',
    highlights: [
      '持续贴合你的作息偏好与精力波峰，排期越用越顺手',
      '阶段复盘自动整理成个人技能卡片，同类目标直接复用',
      '全部记忆条目清晰透明，随时可以查阅、修改或清理',
    ],
    shortcutHint: ['G', 'M'],
    durationLabel: '约 15 秒',
  },
  {
    id: 'connect',
    stepNumber: 4,
    spaceLabel: '多端连接与数据主权',
    title: '随时迁移备份，所有数据永远属于你',
    subtitle: '老工具一步搬家，防篡改快照随时带走',
    summary:
      '好工具从不用锁住记录来留住你。从滴答清单、Notion 或 Todoist 导出的表格都能一步迁入；随时下载带完整指纹校验的全量备份，数据永远掌握在你手中。',
    highlights: [
      '拖入原工具表格自动识别字段，核对无误后再一键迁入',
      '随时生成带防篡改指纹的完整备份，拖回即可现场验真',
      '内建系统自检健康雷达，清晰掌握同步与备份安全状态',
    ],
    shortcutHint: ['G', 'C'],
    durationLabel: '约 15 秒',
  },
] as const;

interface StoredTourState {
  status: 'completed' | 'skipped';
  updatedAt: string;
  version: 'v4';
}

const KEYCAP_STYLE: CSSProperties = {
  backgroundColor: 'var(--gr-kbd-bg)',
  borderColor: 'var(--gr-kbd-border)',
  color: 'var(--gr-kbd-fg)',
  boxShadow: 'var(--gr-kbd-shadow)',
};

const SHORT_SPACE_LABELS: Record<string, string> = {
  assistant: '个人助手',
  plan: '计划与执行',
  memory: '记忆与技能',
  connect: '多端连接',
};

const INLINE_SHORTCUT_PATTERN = /\s*([⌘⇧]\s+[A-Z])\s*/g;

function renderHighlightWithKeycaps(text: string) {
  const parts = text.split(INLINE_SHORTCUT_PATTERN);
  return parts.map((part, idx) => {
    const match = part.match(/^([⌘⇧])\s+([A-Z])$/);
    if (!match) {
      return <span key={idx}>{part}</span>;
    }
    const [, modKey, letterKey] = match;
    return (
      <span
        key={idx}
        className="mx-1.5 inline-flex items-center gap-1 align-middle"
        aria-label={`组合键 ${modKey} ${letterKey}`}
      >
        <kbd
          className="inline-flex h-[22px] min-w-[22px] items-center justify-center rounded-[5px] border border-b-2 px-1 font-sans text-[14px] font-semibold leading-none"
          style={KEYCAP_STYLE}
        >
          {modKey}
        </kbd>
        <kbd
          className="inline-flex h-[22px] min-w-[22px] items-center justify-center rounded-[5px] border border-b-2 px-1 font-mono text-[13px] font-semibold leading-none"
          style={KEYCAP_STYLE}
        >
          {letterKey}
        </kbd>
      </span>
    );
  });
}

export function hasCompletedOnboardingTour(
  storageKey: string = ONBOARDING_TOUR_STORAGE_KEY,
): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return false;
    if (raw === 'completed' || raw === 'skipped' || raw === 'true') return true;
    const parsed = JSON.parse(raw) as Partial<StoredTourState> | null;
    return parsed?.status === 'completed' || parsed?.status === 'skipped';
  } catch {
    return false;
  }
}

export function markOnboardingTourCompleted(
  storageKey: string = ONBOARDING_TOUR_STORAGE_KEY,
  status: 'completed' | 'skipped' = 'completed',
): void {
  if (typeof window === 'undefined') return;
  try {
    const payload: StoredTourState = {
      status,
      updatedAt: new Date().toISOString(),
      version: 'v4',
    };
    window.localStorage.setItem(storageKey, JSON.stringify(payload));
  } catch {
    // 隐私模式或存储受限时静默忽略
  }
}

export function resetOnboardingTour(
  storageKey: string = ONBOARDING_TOUR_STORAGE_KEY,
): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(storageKey);
  } catch {
    // 隐私模式或存储受限时静默忽略
  }
}

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  const tagName = target.tagName.toLowerCase();
  if (tagName === 'input' || tagName === 'textarea' || tagName === 'select') {
    return true;
  }
  const htmlEl = target as HTMLElement;
  if (htmlEl.isContentEditable) return true;
  return Boolean(
    target.closest(
      'input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="textbox"]',
    ),
  );
}

function getFocusableElements(container: HTMLElement): HTMLElement[] {
  const selector = [
    'a[href]',
    'button:not([disabled])',
    'input:not([disabled])',
    'select:not([disabled])',
    'textarea:not([disabled])',
    '[tabindex]:not([tabindex="-1"])',
  ].join(', ');
  return Array.from(container.querySelectorAll<HTMLElement>(selector)).filter(
    (el) => !el.hasAttribute('hidden') && el.getAttribute('aria-hidden') !== 'true',
  );
}

function StepBadgeIcon({ stepId }: { stepId: string }) {
  switch (stepId) {
    case 'assistant':
      return <MessageSquareText className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />;
    case 'plan':
      return <CalendarClock className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />;
    case 'memory':
      return <Sparkles className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />;
    default:
      return <Link2 className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />;
  }
}

/**
 * 克制的双主题建筑感微缩示意图（100% 引用 tokens.css 语义变量，无硬编码色值）
 */
function StepArchitecturalDiagram({ stepId }: { stepId: string }) {
  const patternUid = useId();
  const patternId = `gr-tour-dots-${stepId}-${patternUid.replace(/:/g, '')}`;

  if (stepId === 'assistant') {
    return (
      <svg
        viewBox="0 0 480 144"
        className="h-[136px] w-full"
        fill="none"
        aria-hidden="true"
      >
        {/* 极淡网格参考点 */}
        <pattern id={patternId} width="24" height="24" patternUnits="userSpaceOnUse">
          <circle cx="2" cy="2" r="1" fill="var(--gr-border-strong)" opacity="0.65" />
        </pattern>
        <rect x="0" y="0" width="480" height="144" fill={`url(#${patternId})`} />

        {/* 左侧：模糊想法气泡卡 */}
        <rect
          x="28"
          y="30"
          width="148"
          height="84"
          rx="10"
          fill="var(--bg-surface)"
          stroke="var(--gr-border-strong)"
          strokeWidth="1.2"
        />
        <circle cx="48" cy="50" r="6" fill="var(--gr-accent-soft)" stroke="var(--gr-accent)" strokeWidth="1.2" />
        <rect x="62" y="46" width="76" height="7" rx="3.5" fill="var(--gr-ink-2)" opacity="0.85" />
        <rect x="42" y="68" width="114" height="6" rx="3" fill="var(--gr-ink-3)" opacity="0.55" />
        <rect x="42" y="82" width="92" height="6" rx="3" fill="var(--gr-ink-3)" opacity="0.4" />
        <rect x="42" y="96" width="54" height="6" rx="3" fill="var(--gr-accent)" opacity="0.85" />

        {/* 拆解流向曲线 */}
        <path
          d="M176 72 C206 72, 206 38, 240 38"
          stroke="var(--gr-ai)"
          strokeWidth="1.5"
          strokeDasharray="4 4"
        />
        <path d="M176 72 L240 72" stroke="var(--gr-accent)" strokeWidth="1.6" />
        <path
          d="M176 72 C206 72, 206 106, 240 106"
          stroke="var(--gr-emerald)"
          strokeWidth="1.5"
          strokeDasharray="4 4"
        />
        <circle cx="208" cy="72" r="5" fill="var(--bg-surface)" stroke="var(--gr-accent)" strokeWidth="1.5" />

        {/* 右侧：三段日常节奏卡 */}
        <rect
          x="244"
          y="22"
          width="208"
          height="28"
          rx="8"
          fill="var(--bg-surface)"
          stroke="var(--gr-border-strong)"
          strokeWidth="1.1"
        />
        <rect x="256" y="32" width="10" height="8" rx="2.5" fill="var(--gr-emerald)" />
        <rect x="274" y="33" width="98" height="6" rx="3" fill="var(--gr-ink-2)" opacity="0.8" />
        <rect x="404" y="32" width="34" height="8" rx="4" fill="var(--gr-emerald-soft)" />

        <rect
          x="244"
          y="58"
          width="208"
          height="28"
          rx="8"
          fill="var(--bg-surface)"
          stroke="var(--gr-accent-border)"
          strokeWidth="1.3"
        />
        <rect x="256" y="68" width="10" height="8" rx="2.5" fill="var(--gr-accent)" />
        <rect x="274" y="69" width="116" height="6" rx="3" fill="var(--gr-ink-1)" opacity="0.9" />
        <rect x="404" y="68" width="34" height="8" rx="4" fill="var(--gr-accent-soft)" />

        <rect
          x="244"
          y="94"
          width="208"
          height="28"
          rx="8"
          fill="var(--bg-surface)"
          stroke="var(--gr-border-strong)"
          strokeWidth="1.1"
        />
        <rect x="256" y="104" width="10" height="8" rx="2.5" fill="var(--gr-ai)" />
        <rect x="274" y="105" width="84" height="6" rx="3" fill="var(--gr-ink-2)" opacity="0.7" />
        <rect x="404" y="104" width="34" height="8" rx="4" fill="var(--gr-ai-soft)" />
      </svg>
    );
  }

  if (stepId === 'plan') {
    return (
      <svg
        viewBox="0 0 480 144"
        className="h-[136px] w-full"
        fill="none"
        aria-hidden="true"
      >
        <pattern id={patternId} width="24" height="24" patternUnits="userSpaceOnUse">
          <circle cx="2" cy="2" r="1" fill="var(--gr-border-strong)" opacity="0.65" />
        </pattern>
        <rect x="0" y="0" width="480" height="144" fill={`url(#${patternId})`} />

        {/* 顶部时间刻度线 */}
        <line x1="28" y1="26" x2="452" y2="26" stroke="var(--gr-border-strong)" strokeWidth="1" />
        <circle cx="88" cy="26" r="3" fill="var(--gr-ink-3)" />
        <circle cx="236" cy="26" r="4" fill="var(--gr-accent)" />
        <circle cx="384" cy="26" r="3" fill="var(--gr-ink-3)" />

        {/* 节点 1：前置完成 */}
        <rect
          x="28"
          y="46"
          width="116"
          height="42"
          rx="9"
          fill="var(--bg-surface)"
          stroke="var(--gr-border-strong)"
          strokeWidth="1.1"
        />
        <circle cx="46" cy="67" r="6" fill="var(--gr-emerald-soft)" stroke="var(--gr-emerald)" strokeWidth="1.2" />
        <path d="M43.5 67 L45.3 69 L48.8 65" stroke="var(--gr-emerald)" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
        <rect x="60" y="60" width="66" height="6" rx="3" fill="var(--gr-ink-2)" opacity="0.8" />
        <rect x="60" y="72" width="42" height="5" rx="2.5" fill="var(--gr-ink-3)" opacity="0.5" />

        {/* 依赖连接线 */}
        <path d="M144 67 L176 67" stroke="var(--gr-ai)" strokeWidth="1.5" />
        <path d="M170 63 L176 67 L170 71" stroke="var(--gr-ai)" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />

        {/* 节点 2：当前专注高光卡 + 排期依据透视标签 */}
        <rect
          x="180"
          y="40"
          width="136"
          height="54"
          rx="10"
          fill="var(--bg-surface)"
          stroke="var(--gr-accent)"
          strokeWidth="1.5"
        />
        <rect x="194" y="53" width="46" height="7" rx="3.5" fill="var(--gr-accent)" />
        <rect x="194" y="67" width="104" height="6" rx="3" fill="var(--gr-ink-1)" opacity="0.9" />
        <rect x="194" y="79" width="72" height="5" rx="2.5" fill="var(--gr-ink-2)" opacity="0.65" />

        {/* 透视依据连线与底部说明条 */}
        <path d="M248 94 L248 108" stroke="var(--gr-ai)" strokeWidth="1.4" strokeDasharray="3 3" />
        <rect
          x="148"
          y="108"
          width="200"
          height="22"
          rx="7"
          fill="var(--gr-ai-soft)"
          stroke="var(--gr-ai-border)"
          strokeWidth="1.1"
        />
        <circle cx="164" cy="119" r="3.5" fill="var(--gr-ai)" />
        <rect x="176" y="116" width="154" height="6" rx="3" fill="var(--gr-ai)" opacity="0.85" />

        {/* 节点 3：后续顺延 */}
        <path d="M316 67 L344 67" stroke="var(--gr-border-strong)" strokeWidth="1.4" strokeDasharray="4 3" />
        <rect
          x="348"
          y="46"
          width="104"
          height="42"
          rx="9"
          fill="var(--bg-surface)"
          stroke="var(--gr-border-strong)"
          strokeWidth="1.1"
        />
        <rect x="362" y="60" width="70" height="6" rx="3" fill="var(--gr-ink-2)" opacity="0.7" />
        <rect x="362" y="72" width="48" height="5" rx="2.5" fill="var(--gr-ink-3)" opacity="0.45" />
      </svg>
    );
  }

  if (stepId === 'memory') {
    return (
      <svg
        viewBox="0 0 480 144"
        className="h-[136px] w-full"
        fill="none"
        aria-hidden="true"
      >
        <pattern id={patternId} width="24" height="24" patternUnits="userSpaceOnUse">
          <circle cx="2" cy="2" r="1" fill="var(--gr-border-strong)" opacity="0.65" />
        </pattern>
        <rect x="0" y="0" width="480" height="144" fill={`url(#${patternId})`} />

        {/* 连线骨架 */}
        <path d="M168 72 L214 72" stroke="var(--gr-ai)" strokeWidth="1.4" />
        <path d="M266 56 L316 40" stroke="var(--gr-accent)" strokeWidth="1.4" />
        <path d="M266 88 L316 104" stroke="var(--gr-emerald)" strokeWidth="1.4" />

        {/* 左侧精力曲线卡 */}
        <rect
          x="28"
          y="30"
          width="140"
          height="84"
          rx="10"
          fill="var(--bg-surface)"
          stroke="var(--gr-border-strong)"
          strokeWidth="1.2"
        />
        <rect x="42" y="44" width="60" height="6" rx="3" fill="var(--gr-ink-2)" opacity="0.8" />
        <path
          d="M42 96 C62 96, 70 64, 92 64 C114 64, 120 84, 152 60"
          stroke="var(--gr-accent)"
          strokeWidth="2"
          strokeLinecap="round"
        />
        <circle cx="92" cy="64" r="4" fill="var(--bg-surface)" stroke="var(--gr-accent)" strokeWidth="1.5" />
        <circle cx="152" cy="60" r="3.5" fill="var(--gr-ai)" />

        {/* 中央习惯记忆核心 */}
        <circle
          cx="240"
          cy="72"
          r="28"
          fill="var(--gr-ai-soft)"
          stroke="var(--gr-ai-border)"
          strokeWidth="1.3"
        />
        <circle
          cx="240"
          cy="72"
          r="15"
          fill="var(--bg-surface)"
          stroke="var(--gr-ai)"
          strokeWidth="1.5"
        />
        <circle cx="240" cy="72" r="5" fill="var(--gr-ai)" />

        {/* 右侧技能沉淀卡 1 */}
        <rect
          x="318"
          y="22"
          width="134"
          height="42"
          rx="9"
          fill="var(--bg-surface)"
          stroke="var(--gr-border-strong)"
          strokeWidth="1.2"
        />
        <circle cx="336" cy="43" r="6" fill="var(--gr-accent-soft)" stroke="var(--gr-accent)" strokeWidth="1.2" />
        <rect x="350" y="36" width="84" height="6" rx="3" fill="var(--gr-ink-1)" opacity="0.85" />
        <rect x="350" y="48" width="56" height="5" rx="2.5" fill="var(--gr-ink-3)" opacity="0.55" />

        {/* 右侧技能沉淀卡 2 */}
        <rect
          x="318"
          y="80"
          width="134"
          height="42"
          rx="9"
          fill="var(--bg-surface)"
          stroke="var(--gr-border-strong)"
          strokeWidth="1.2"
        />
        <circle cx="336" cy="101" r="6" fill="var(--gr-emerald-soft)" stroke="var(--gr-emerald)" strokeWidth="1.2" />
        <path d="M333.5 101 L335.3 103 L338.8 99" stroke="var(--gr-emerald)" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
        <rect x="350" y="94" width="76" height="6" rx="3" fill="var(--gr-ink-1)" opacity="0.85" />
        <rect x="350" y="106" width="62" height="5" rx="2.5" fill="var(--gr-ink-3)" opacity="0.55" />
      </svg>
    );
  }

  return (
    <svg
      viewBox="0 0 480 144"
      className="h-[136px] w-full"
      fill="none"
      aria-hidden="true"
    >
      <pattern id={patternId} width="24" height="24" patternUnits="userSpaceOnUse">
        <circle cx="2" cy="2" r="1" fill="var(--gr-border-strong)" opacity="0.65" />
      </pattern>
      <rect x="0" y="0" width="480" height="144" fill={`url(#${patternId})`} />

      {/* 左侧原工具表格卡 */}
      <rect
        x="28"
        y="30"
        width="124"
        height="84"
        rx="10"
        fill="var(--bg-surface)"
        stroke="var(--gr-border-strong)"
        strokeWidth="1.2"
      />
      <rect x="42" y="44" width="96" height="8" rx="3" fill="var(--gr-accent-soft)" />
      <rect x="42" y="60" width="42" height="6" rx="2.5" fill="var(--gr-ink-2)" opacity="0.7" />
      <rect x="92" y="60" width="46" height="6" rx="2.5" fill="var(--gr-ink-3)" opacity="0.45" />
      <rect x="42" y="75" width="54" height="6" rx="2.5" fill="var(--gr-ink-2)" opacity="0.7" />
      <rect x="104" y="75" width="34" height="6" rx="2.5" fill="var(--gr-ink-3)" opacity="0.45" />
      <rect x="42" y="90" width="48" height="6" rx="2.5" fill="var(--gr-ink-2)" opacity="0.7" />
      <rect x="98" y="90" width="40" height="6" rx="2.5" fill="var(--gr-ink-3)" opacity="0.45" />

      {/* 迁入桥接箭头 */}
      <path d="M158 72 L202 72" stroke="var(--gr-accent)" strokeWidth="1.6" />
      <path d="M196 67 L203 72 L196 77" stroke="var(--gr-accent)" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />

      {/* 右侧防篡改快照与验真金库卡 */}
      <rect
        x="212"
        y="24"
        width="240"
        height="96"
        rx="11"
        fill="var(--bg-surface)"
        stroke="var(--gr-emerald-border)"
        strokeWidth="1.3"
      />
      {/* 完整性验真徽章 */}
      <circle
        cx="250"
        cy="60"
        r="18"
        fill="var(--gr-emerald-soft)"
        stroke="var(--gr-emerald)"
        strokeWidth="1.4"
      />
      <path
        d="M243 60 L248 65 L258 55"
        stroke="var(--gr-emerald)"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <rect x="282" y="47" width="112" height="8" rx="4" fill="var(--gr-ink-1)" opacity="0.9" />
      <rect x="282" y="63" width="144" height="6" rx="3" fill="var(--gr-ink-2)" opacity="0.65" />

      {/* 指纹条带 */}
      <rect
        x="232"
        y="90"
        width="200"
        height="16"
        rx="6"
        fill="var(--bg-elevated)"
        stroke="var(--gr-border)"
        strokeWidth="1"
      />
      <rect x="242" y="96" width="38" height="4" rx="2" fill="var(--gr-emerald)" />
      <rect x="288" y="96" width="52" height="4" rx="2" fill="var(--gr-ink-3)" opacity="0.6" />
      <rect x="348" y="96" width="44" height="4" rx="2" fill="var(--gr-ink-3)" opacity="0.6" />
      <rect x="400" y="96" width="22" height="4" rx="2" fill="var(--gr-accent)" opacity="0.8" />
    </svg>
  );
}

export function OnboardingTourOverlay({
  open,
  onOpenChange,
  autoStart = false,
  storageKey = ONBOARDING_TOUR_STORAGE_KEY,
  onComplete,
  onSkip,
  onJumpSpace,
  className = '',
}: OnboardingTourOverlayProps) {
  const isControlled = open !== undefined;
  const [uncontrolledOpen, setUncontrolledOpen] = useState<boolean>(() => {
    if (isControlled) return false;
    return autoStart && !hasCompletedOnboardingTour(storageKey);
  });
  const isOpen = isControlled ? open : uncontrolledOpen;

  const [stepIndex, setStepIndex] = useState(0);
  const prevOpenRef = useRef<boolean>(isOpen);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  const titleId = useId();
  const descriptionId = useId();
  const prefersReducedMotion = useReducedMotion();
  const { isImeEvent } = useImeGuard();

  const totalSteps = ONBOARDING_TOUR_STEPS.length;
  const currentStep = ONBOARDING_TOUR_STEPS[stepIndex] ?? ONBOARDING_TOUR_STEPS[0];
  const isFirstStep = stepIndex === 0;
  const isLastStep = stepIndex === totalSteps - 1;

  const setOpenState = useCallback(
    (nextOpen: boolean) => {
      if (!isControlled) {
        setUncontrolledOpen(nextOpen);
      }
      onOpenChange?.(nextOpen);
    },
    [isControlled, onOpenChange],
  );

  // 重放或重新打开时，自动回到第 1 步
  useEffect(() => {
    if (isOpen && !prevOpenRef.current) {
      setStepIndex(0);
    }
    prevOpenRef.current = isOpen;
  }, [isOpen]);

  const handleComplete = useCallback(() => {
    markOnboardingTourCompleted(storageKey, 'completed');
    setOpenState(false);
    onComplete?.();
  }, [onComplete, setOpenState, storageKey]);

  const handleSkip = useCallback(() => {
    markOnboardingTourCompleted(storageKey, 'skipped');
    setOpenState(false);
    onSkip?.();
  }, [onSkip, setOpenState, storageKey]);

  const handleNext = useCallback(() => {
    if (isLastStep) {
      handleComplete();
    } else {
      setStepIndex((prev) => Math.min(prev + 1, totalSteps - 1));
    }
  }, [handleComplete, isLastStep, totalSteps]);

  const handlePrev = useCallback(() => {
    setStepIndex((prev) => Math.max(prev - 1, 0));
  }, []);

  // 键盘切步（ArrowRight / ArrowLeft）与 Esc 跳过（接入 useImeGuard）
  useEffect(() => {
    if (!isOpen || typeof window === 'undefined') return undefined;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (isImeEvent(event)) return;

      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        handleSkip();
        return;
      }

      if (event.key === 'Tab' && dialogRef.current) {
        const focusables = getFocusableElements(dialogRef.current);
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        const active = document.activeElement;
        if (event.shiftKey && (active === first || !dialogRef.current.contains(active))) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && active === last) {
          event.preventDefault();
          first.focus();
        }
        return;
      }

      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (isEditableElement(event.target) || isEditableElement(document.activeElement)) {
        return;
      }

      if (event.key === 'ArrowRight') {
        event.preventDefault();
        handleNext();
      } else if (event.key === 'ArrowLeft') {
        event.preventDefault();
        handlePrev();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [handleNext, handlePrev, handleSkip, isImeEvent, isOpen]);

  // 焦点进出管理
  useEffect(() => {
    if (isOpen) {
      previousFocusRef.current =
        document.activeElement instanceof HTMLElement
          ? document.activeElement
          : null;
      const frame = window.requestAnimationFrame(() => {
        dialogRef.current?.focus({ preventScroll: true });
      });
      return () => window.cancelAnimationFrame(frame);
    }

    const previous = previousFocusRef.current;
    previousFocusRef.current = null;
    if (previous && previous.isConnected) {
      previous.focus({ preventScroll: true });
    }
    return undefined;
  }, [isOpen]);

  const dialogTransition = prefersReducedMotion
    ? GR_REDUCED_FADE
    : GR_SPRINGS.popover;

  const stepTransition = prefersReducedMotion
    ? GR_REDUCED_FADE
    : { duration: 0.18, ease: GR_EASE.breath };

  if (!isOpen) {
    return null;
  }

  return (
    <motion.div
      key="onboarding-tour-backdrop"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={
        prefersReducedMotion
          ? GR_REDUCED_FADE
          : { duration: 0.18, ease: GR_EASE.breath }
      }
      className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6"
      style={{ backgroundColor: 'var(--gr-overlay)' }}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          handleSkip();
        }
      }}
    >
      <motion.div
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
        initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.97, y: 10 }}
        animate={prefersReducedMotion ? { opacity: 1 } : { opacity: 1, scale: 1, y: 0 }}
        transition={dialogTransition}
        className={`gr-glass-float flex max-h-[calc(100vh-2.5rem)] w-full max-w-[600px] flex-col overflow-hidden rounded-[16px] outline-none ${className}`}
        style={{ color: 'var(--gr-ink-1)' }}
      >
        {/* 顶部 4 段进度指示条 + 空间与耗时标签 */}
        <div className="px-6 pt-5 pb-3">
          <div
            className="grid grid-cols-4 gap-2"
            role="group"
            aria-label="新手导览步骤进度"
          >
            {ONBOARDING_TOUR_STEPS.map((step, index) => {
              const isActive = index === stepIndex;
              const isVisited = index <= stepIndex;
              return (
                <button
                  key={step.id}
                  type="button"
                  aria-current={isActive ? 'step' : undefined}
                  aria-label={`第 ${step.stepNumber} 步：${step.spaceLabel}`}
                  onClick={() => setStepIndex(index)}
                  className="group cursor-pointer py-1.5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--gr-accent)]"
                >
                      <span
                        className="block h-1.5 w-full rounded-full transition-colors duration-200"
                        style={{
                          backgroundColor: isVisited
                            ? 'var(--gr-accent)'
                            : 'var(--gr-border-strong)',
                          opacity: isActive ? 1 : isVisited ? 0.55 : 0.7,
                        }}
                      />
                    </button>
                  );
                })}
              </div>

              <div className="mt-2.5 flex items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2.5">
                  <span
                    className="inline-flex items-center gap-1.5 rounded-[8px] px-2.5 py-1 text-[13px] font-medium"
                    style={{
                      backgroundColor: 'var(--bg-elevated)',
                      color: 'var(--gr-ink-1)',
                    }}
                  >
                    <span style={{ color: 'var(--gr-accent-text)' }}>
                      <StepBadgeIcon stepId={currentStep.id} />
                    </span>
                    {currentStep.spaceLabel}
                  </span>
                  <span
                    className="text-[13px] font-medium tabular-nums"
                    style={{ color: 'var(--gr-ink-2)' }}
                  >
                    {currentStep.stepNumber} / {totalSteps}
                  </span>
                  <span aria-hidden="true" className="text-[13px]" style={{ color: 'var(--gr-ink-3)' }}>
                    ·
                  </span>
                  <span
                    className="text-[13px] tabular-nums"
                    style={{ color: 'var(--gr-ink-3)' }}
                  >
                    {currentStep.durationLabel}
                  </span>
                </div>

                <button
                  type="button"
                  onClick={handleSkip}
                  aria-label="关闭并跳过新手导览"
                  className="inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-[8px] transition-colors hover:bg-[var(--gr-row-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--gr-accent)]"
                  style={{ color: 'var(--gr-ink-2)' }}
                >
                  <X className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
                </button>
              </div>
            </div>

            {/* 主体步骤内容（平滑过渡） */}
            <div className="flex-1 overflow-y-auto px-6 pt-1 pb-5">
              <motion.div
                key={currentStep.id}
                initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 6 }}
                animate={prefersReducedMotion ? { opacity: 1 } : { opacity: 1, y: 0 }}
                transition={stepTransition}
              >
                  {/* 定制双主题建筑感微缩示意图 */}
                  <div
                    className="overflow-hidden rounded-[12px] border px-2 py-2"
                    style={{
                      backgroundColor: 'var(--bg-elevated)',
                      borderColor: 'var(--gr-border)',
                    }}
                  >
                    <StepArchitecturalDiagram stepId={currentStep.id} />
                  </div>

                  {/* 标题与大白话说明 */}
                  <div className="mt-5">
                    <h2
                      id={titleId}
                      className="text-[20px] font-semibold leading-[1.35] tracking-[-0.02em]"
                      style={{ color: 'var(--gr-ink-1)' }}
                    >
                      {currentStep.title}
                    </h2>
                    <p
                      className="mt-1 text-[14.5px] font-medium leading-[1.55]"
                      style={{ color: 'var(--gr-accent-text)' }}
                    >
                      {currentStep.subtitle}
                    </p>
                    <p
                      id={descriptionId}
                      className="mt-2.5 text-[14.5px] leading-[1.65]"
                      style={{ color: 'var(--gr-ink-2)' }}
                    >
                      {currentStep.summary}
                    </p>
                  </div>

                  {/* 凝练要点列表 */}
                  <ul className="mt-4 space-y-2.5">
                    {currentStep.highlights.map((highlight) => (
                      <li key={highlight} className="flex items-start gap-2.5">
                        <span
                          className="mt-1 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full"
                          style={{
                            backgroundColor: 'var(--gr-emerald-soft)',
                            color: 'var(--gr-emerald)',
                          }}
                          aria-hidden="true"
                        >
                          <Check className="h-3.5 w-3.5" strokeWidth={2} />
                        </span>
                        <span
                          className="text-[14.5px] leading-[1.6]"
                          style={{ color: 'var(--gr-ink-1)' }}
                        >
                          {renderHighlightWithKeycaps(highlight)}
                        </span>
                      </li>
                    ))}
                  </ul>

                  {/* 空间快捷键与可选直达入口 */}
                  {currentStep.shortcutHint && currentStep.shortcutHint.length > 0 ? (
                    <div
                      className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t pt-3.5"
                      style={{ borderColor: 'var(--gr-border)' }}
                    >
                      <div className="inline-flex items-center gap-2">
                        <span
                          className="text-[13px]"
                          style={{ color: 'var(--gr-ink-3)' }}
                        >
                          直达此空间快捷键
                        </span>
                        <span
                          className="inline-flex items-center gap-1"
                          aria-label={`依次按 ${currentStep.shortcutHint.join(' 和 ')}`}
                        >
                          {currentStep.shortcutHint.map((key, idx) => (
                            <span
                              key={`${key}-${idx}`}
                              className="inline-flex items-center gap-1"
                            >
                              {idx > 0 ? (
                                <ChevronRight
                                  className="h-3.5 w-3.5"
                                  strokeWidth={1.75}
                                  style={{ color: 'var(--gr-ink-3)' }}
                                  aria-hidden="true"
                                />
                              ) : null}
                              <kbd
                                className="inline-flex h-[25px] min-w-[25px] items-center justify-center rounded-[6px] border border-b-2 px-1.5 font-mono text-[13px] font-semibold leading-none"
                                style={KEYCAP_STYLE}
                              >
                                {key}
                              </kbd>
                            </span>
                          ))}
                        </span>
                      </div>

                      {onJumpSpace ? (
                        <button
                          type="button"
                          onClick={() => {
                            markOnboardingTourCompleted(storageKey, 'completed');
                            setOpenState(false);
                            onJumpSpace(currentStep.id);
                          }}
                          className="inline-flex cursor-pointer items-center gap-1.5 rounded-[8px] px-2.5 py-1 text-[13px] font-medium transition-colors hover:bg-[var(--gr-row-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--gr-accent)]"
                          style={{ color: 'var(--gr-ink-2)' }}
                        >
                          <Compass className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
                          前往{SHORT_SPACE_LABELS[currentStep.id] ?? currentStep.spaceLabel}
                        </button>
                      ) : null}
                    </div>
                  ) : null}
              </motion.div>
            </div>

            {/* 底部导航操作栏 */}
            <div
              className="flex flex-wrap items-center justify-between gap-3 border-t px-6 py-4"
              style={{
                borderColor: 'var(--gr-border)',
                backgroundColor: 'var(--bg-elevated)',
              }}
            >
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={handleSkip}
                  className="cursor-pointer rounded-[8px] px-2.5 py-1.5 text-[13.5px] font-medium transition-colors hover:bg-[var(--gr-row-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--gr-accent)]"
                  style={{ color: 'var(--gr-ink-2)' }}
                >
                  跳过导览
                </button>
                <span
                  className="hidden items-center gap-1.5 text-[13px] sm:inline-flex"
                  style={{ color: 'var(--gr-ink-2)' }}
                >
                  <kbd
                    className="inline-flex h-[23px] min-w-[23px] items-center justify-center rounded-[5px] border border-b-2 px-1 font-sans text-[14px] font-semibold leading-none"
                    style={KEYCAP_STYLE}
                  >
                    ←
                  </kbd>
                  <kbd
                    className="inline-flex h-[23px] min-w-[23px] items-center justify-center rounded-[5px] border border-b-2 px-1 font-sans text-[14px] font-semibold leading-none"
                    style={KEYCAP_STYLE}
                  >
                    →
                  </kbd>
                  <span>切换</span>
                </span>
              </div>

              <div className="flex items-center gap-2.5">
                {!isFirstStep ? (
                  <button
                    type="button"
                    onClick={handlePrev}
                    className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-[8px] border px-3.5 text-[14px] font-medium transition-colors hover:bg-[var(--gr-row-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--gr-accent)]"
                    style={{
                      backgroundColor: 'var(--bg-surface)',
                      borderColor: 'var(--gr-border-strong)',
                      color: 'var(--gr-ink-1)',
                    }}
                  >
                    <ArrowLeft className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
                    上一步
                  </button>
                ) : null}

                <button
                  type="button"
                  onClick={handleNext}
                  className="gr-cta-primary inline-flex h-9 cursor-pointer items-center gap-1.5 px-4 text-[14px] font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--gr-accent)]"
                >
                  {isLastStep ? (
                    <>
                      开始使用 GoalRoute
                      <Check className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                    </>
                  ) : (
                    <>
                      下一步
                      <ArrowRight className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
                    </>
                  )}
                </button>
              </div>
            </div>
      </motion.div>
    </motion.div>
  );
}
