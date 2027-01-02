import { useEffect, useMemo, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import {
  ArrowDown,
  ArrowRight,
  BookOpenCheck,
  CalendarClock,
  Check,
  CheckCircle2,
  Clock,
  Compass,
  Headphones,
  Lock,
  MessageSquare,
  Pause,
  Play,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Terminal,
  Tv,
  Users,
  X,
} from 'lucide-react';
import { LivingEnergyOrb, type EnergyOrbState } from '@/components/brand';
import { AnimatedTabs, BorderBeam, type AnimatedTabItem } from '@/components/craft';
import { cn } from '@/lib/utils';
import { SHOWCASE_SPRINGS, TextShimmer } from './ShowcasePrimitives';
import type { ProductStageSceneId } from './types';

/* ==========================================================================
 * 0. HeroProductStage — 首屏直出双层磨砂玻璃 5 场景可交互产品舞台
 * 严格 2 层：外保护玻璃壳 (.gr-sc-stage-shell + BorderBeam tone="amber")
 *          + 内真实应用画布 (.gr-sc-stage-canvas)，绝不 3 层套娃！
 * ========================================================================== */

const STAGE_TABS: readonly AnimatedTabItem<ProductStageSceneId>[] = [
  {
    id: 'assistant',
    label: '个人助手',
    icon: <Compass className="size-4" strokeWidth={1.6} />,
  },
  {
    id: 'sandbox',
    label: '排期沙盘',
    icon: <CalendarClock className="size-4" strokeWidth={1.6} />,
  },
  {
    id: 'podcast',
    label: '双人播客',
    icon: <Headphones className="size-4" strokeWidth={1.6} />,
  },
  {
    id: 'roundtable',
    label: '专家圆桌',
    icon: <Users className="size-4" strokeWidth={1.6} />,
  },
  {
    id: 'ecosystem',
    label: 'B站与微信',
    icon: <MessageSquare className="size-4" strokeWidth={1.6} />,
  },
];

const SCENE_WINDOW_META: Record<
  ProductStageSceneId,
  { path: string; status: string }
> = {
  assistant: {
    path: '工作台 / 个人助手',
    status: '今日第一步已就绪',
  },
  sandbox: {
    path: '工作台 / 排期沙盘',
    status: '单次重排 ≤ 18ms',
  },
  podcast: {
    path: '伴学 / 双人播客',
    status: '中文双人伴学 · 12:40',
  },
  roundtable: {
    path: '决策 / 四专家圆桌',
    status: '4 方观点已收敛',
  },
  ecosystem: {
    path: '连接 / B站网课与微信拍板',
    status: '5 端实时联动中',
  },
};

/* ---------- Scene 1: 个人助手 ---------- */

type AssistantMode = 'step' | 'load' | 'review';

const ASSISTANT_PROMPTS: Record<
  AssistantMode,
  {
    label: string;
    orbState: EnergyOrbState;
    headline: string;
    advice: string;
    firstStepTitle: string;
    firstStepTime: string;
    firstStepDuration: string;
    doneNote: string;
    doneTime: string;
    nextNote: string;
    nextTime: string;
    traces: string[];
  }
> = {
  step: {
    label: '理清今天第一步',
    orbState: 'focused',
    headline: '今天只需盯住这一件事，其余已为你排稳',
    advice:
      '我核对了你本周五的预答辩节点与今晚 19:00 导师组会，把精力最充沛的上午留给实验对比图。',
    firstStepTitle: '完成消融实验对比图并核对核心数据',
    firstStepTime: '今日 09:30–11:00',
    firstStepDuration: '90 分钟',
    doneNote: '消融脚本全量跑通并归档',
    doneTime: '08:40',
    nextNote: '汇报 PPT 最后三页逻辑收口',
    nextTime: '14:00',
    traces: [
      '已锁定 19:00 导师组会，绝不撞车',
      '今日总专注控制在 5.5 小时，守住 6 小时上限',
      '完成该步后，汇报 PPT 顺畅衔接下午档期',
    ],
  },
  load: {
    label: '检查本周负荷',
    orbState: 'thinking',
    headline: '周四傍晚负荷偏紧，建议顺延两项非紧急事项',
    advice:
      '连续三天高强度推进后，周四容易疲劳；已为你预留 40 分钟操场慢跑与次日缓冲窗。',
    firstStepTitle: '顺延文档排版至周五上午，保留周四慢跑缓冲',
    firstStepTime: '周四 17:30–18:10',
    firstStepDuration: '40 分钟',
    doneNote: '文献综述与基线复现已锁档',
    doneTime: '已完成',
    nextNote: '周五上午收尾排版与格式校验',
    nextTime: '周五 09:30',
    traces: [
      '本周 5 天平均专注 5.4 小时，无过载风险',
      '已完成的 2 项前置成果保持只读，零改动',
      '随时支持一键恢复至调整前排期',
    ],
  },
  review: {
    label: '生成晚间复盘',
    orbState: 'celebrating',
    headline: '今日达成 4/5 项，提炼出一条高价值节奏建议',
    advice:
      '上午 50 分钟专注配 10 分钟休整时效率最高，明天会自动沿用这个节奏切分长任务。',
    firstStepTitle: '启用「50/10 专注切分」自动排入明日上午',
    firstStepTime: '明日 09:00 起生效',
    firstStepDuration: '自动应用',
    doneNote: '今日核心实验与数据核对收口',
    doneTime: '17:20',
    nextNote: '明早 09:00 全流程预答辩演练',
    nextTime: '明日 09:00',
    traces: [
      '核心里程碑按时推进，未占用晚间休息时间',
      '已将今日难点整理成 12 分钟双人伴学播客',
      '微信晚间简报与明日提醒准备就绪',
    ],
  },
};

function AssistantStageScene() {
  const [mode, setMode] = useState<AssistantMode>('step');
  const active = ASSISTANT_PROMPTS[mode];

  return (
    <div
      data-testid="stage-scene-assistant"
      className="grid grid-cols-1 divide-y divide-[var(--gr-border)] lg:grid-cols-12 lg:divide-x lg:divide-y-0"
    >
      {/* Left: LivingEnergyOrb + Assistant Planning Trace */}
      <div className="flex flex-col justify-between gap-5 p-5 sm:p-6 lg:col-span-7">
        <div className="flex items-start gap-4">
          <LivingEnergyOrb
            state={active.orbState}
            size="md"
            interactive
            className="shrink-0"
          />
          <div className="min-w-0 space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[16px] font-semibold text-[var(--gr-ink-1)]">
                {active.headline}
              </span>
            </div>
            <p className="text-[14px] leading-[1.6] text-[var(--gr-ink-2)]">
              {active.advice}
            </p>
          </div>
        </div>

        {/* Planning Trace Lines */}
        <div className="space-y-2.5 border-t border-[var(--gr-border)] pt-4">
          <div
            className="text-[13px] font-medium"
            style={{ color: 'var(--gr-sc-ink-muted)' }}
          >
            副脑规划轨迹
          </div>
          <ul className="space-y-2">
            {active.traces.map((line) => (
              <li
                key={line}
                className="flex items-center gap-2.5 text-[14px] text-[var(--gr-ink-2)]"
              >
                <CheckCircle2
                  className="size-4 shrink-0"
                  style={{ color: 'var(--gr-sc-pass-ink)' }}
                  strokeWidth={1.6}
                  aria-hidden="true"
                />
                <span>{line}</span>
              </li>
            ))}
          </ul>
        </div>

        {/* Quick Mode Switcher */}
        <div className="flex flex-wrap items-center gap-2 pt-1">
          {(Object.keys(ASSISTANT_PROMPTS) as AssistantMode[]).map((key) => {
            const item = ASSISTANT_PROMPTS[key];
            const isSelected = key === mode;
            return (
              <button
                key={key}
                type="button"
                onClick={() => setMode(key)}
                aria-pressed={isSelected}
                className="cursor-pointer rounded-[8px] border px-3 py-1.5 text-[13px] font-medium transition-colors duration-150"
                style={
                  isSelected
                    ? {
                        backgroundColor: 'var(--gr-accent-soft)',
                        borderColor: 'var(--gr-accent-border)',
                        color: 'var(--gr-sc-accent-ink)',
                      }
                    : {
                        backgroundColor: 'var(--bg-elevated)',
                        borderColor: 'var(--gr-border)',
                        color: 'var(--gr-ink-2)',
                      }
                }
              >
                {item.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Right: Today's First Step Focus Panel */}
      <div className="flex flex-col justify-between gap-4 bg-[var(--bg-elevated)]/40 p-5 sm:p-6 lg:col-span-5">
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <span
              className="text-[13px] font-medium"
              style={{ color: 'var(--gr-sc-accent-ink)' }}
            >
              今日笃定的第一步
            </span>
            <span className="font-mono text-[13px] tabular-nums text-[var(--gr-ink-2)]">
              {active.firstStepDuration}
            </span>
          </div>

          <div className="text-[16px] font-semibold leading-[1.45] text-[var(--gr-ink-1)]">
            {active.firstStepTitle}
          </div>

          <div className="flex items-center gap-2 text-[13.5px] text-[var(--gr-ink-2)] tabular-nums">
            <Clock className="size-4 shrink-0" strokeWidth={1.6} aria-hidden="true" />
            <span>{active.firstStepTime}</span>
          </div>
        </div>

        {/* Compact Done / Next Continuity Strip */}
        <div className="divide-y divide-[var(--gr-border)] border-t border-[var(--gr-border)] text-[13.5px]">
          <div className="flex items-center justify-between gap-2 py-2.5">
            <span className="inline-flex min-w-0 items-center gap-2 text-[var(--gr-ink-2)]">
              <span
                className="size-2 shrink-0 rounded-full"
                style={{ backgroundColor: 'var(--gr-sc-pass-ink)' }}
                aria-hidden="true"
              />
              <span className="shrink-0 font-medium text-[var(--gr-ink-1)]">已完成</span>
              <span className="truncate">{active.doneNote}</span>
            </span>
            <span
              className="shrink-0 font-mono text-[13px] tabular-nums"
              style={{ color: 'var(--gr-sc-ink-muted)' }}
            >
              {active.doneTime}
            </span>
          </div>
          <div className="flex items-center justify-between gap-2 py-2.5">
            <span className="inline-flex min-w-0 items-center gap-2 text-[var(--gr-ink-2)]">
              <span
                className="size-2 shrink-0 rounded-full"
                style={{ backgroundColor: 'var(--gr-sc-accent-ink)' }}
                aria-hidden="true"
              />
              <span className="shrink-0 font-medium text-[var(--gr-ink-1)]">下一顺位</span>
              <span className="truncate">{active.nextNote}</span>
            </span>
            <span
              className="shrink-0 font-mono text-[13px] tabular-nums"
              style={{ color: 'var(--gr-sc-ink-muted)' }}
            >
              {active.nextTime}
            </span>
          </div>
        </div>

        {/* Daily Energy Budget Strip */}
        <div className="space-y-2 border-t border-[var(--gr-border)] pt-4">
          <div className="flex items-center justify-between text-[13px]">
            <span style={{ color: 'var(--gr-sc-ink-muted)' }}>今日精力预算</span>
            <span className="font-mono font-medium tabular-nums text-[var(--gr-ink-1)]">
              5.5h / 6.0h 安全红线
            </span>
          </div>
          <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--bg-elevated)]">
            <div
              className="h-full rounded-full"
              style={{
                width: '72%',
                backgroundColor: 'var(--gr-sc-pass-ink)',
              }}
            />
          </div>
          <div
            className="flex items-center justify-between text-[13px]"
            style={{ color: 'var(--gr-sc-ink-muted)' }}
          >
            <span>已完成 2 项 · 待推进 2 项</span>
            <span className="font-mono tabular-nums text-[var(--gr-ink-2)]">
              状态稳健
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}

/* ---------- Scene 2: 排期沙盘 ---------- */

function SandboxStageScene() {
  const [balanced, setBalanced] = useState(true);
  const reducedMotion = useReducedMotion();

  const dailyHours = balanced ? 5.5 : 7.5;
  const loadPercent = balanced ? 68.75 : 93.75;

  return (
    <div
      data-testid="stage-scene-sandbox"
      className="flex flex-col gap-5 p-5 sm:p-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setBalanced(false)}
            aria-pressed={!balanced}
            className="cursor-pointer rounded-[8px] border px-3 py-1.5 text-[13.5px] font-medium transition-colors"
            style={
              !balanced
                ? {
                    backgroundColor: 'var(--gr-sc-fail-wash)',
                    borderColor: 'var(--gr-sc-fail-border)',
                    color: 'var(--gr-sc-fail-ink)',
                  }
                : {
                    backgroundColor: 'var(--bg-elevated)',
                    borderColor: 'var(--gr-border)',
                    color: 'var(--gr-ink-2)',
                  }
            }
          >
            冲突过载态（7.5h）
          </button>
          <button
            type="button"
            onClick={() => setBalanced(true)}
            aria-pressed={balanced}
            className="cursor-pointer rounded-[8px] border px-3 py-1.5 text-[13.5px] font-medium transition-colors"
            style={
              balanced
                ? {
                    backgroundColor: 'var(--gr-sc-pass-wash)',
                    borderColor: 'var(--gr-sc-pass-border)',
                    color: 'var(--gr-sc-pass-ink)',
                  }
                : {
                    backgroundColor: 'var(--bg-elevated)',
                    borderColor: 'var(--gr-border)',
                    color: 'var(--gr-ink-2)',
                  }
            }
          >
            18ms 重排平衡态（5.5h）
          </button>
        </div>

        <div className="inline-flex items-center gap-2 text-[13.5px] tabular-nums">
          <span
            className="size-2 rounded-full"
            style={{
              backgroundColor: balanced
                ? 'var(--gr-sc-pass-ink)'
                : 'var(--gr-sc-fail-ink)',
            }}
            aria-hidden="true"
          />
          <span
            className="font-semibold"
            style={{
              color: balanced
                ? 'var(--gr-sc-pass-ink)'
                : 'var(--gr-sc-fail-ink)',
            }}
          >
            {balanced ? '已压回安全红线 · 18ms 完成重排' : '检测到时间撞车与精力过载'}
          </span>
        </div>
      </div>

      {/* Load Bar */}
      <div className="space-y-2">
        <div className="flex items-center justify-between text-[13.5px]">
          <span className="text-[var(--gr-ink-2)]">今日专注负载进度</span>
          <span className="font-mono font-medium tabular-nums text-[var(--gr-ink-1)]">
            {dailyHours.toFixed(1)}h / 6.0h 安全红线
          </span>
        </div>
        <div className="relative h-2.5 overflow-hidden rounded-full bg-[var(--bg-elevated)]">
          <motion.div
            className="h-full rounded-full"
            style={{
              backgroundColor: balanced
                ? 'var(--gr-sc-pass-ink)'
                : 'var(--gr-sc-fail-ink)',
            }}
            initial={false}
            animate={{ width: `${loadPercent}%` }}
            transition={reducedMotion ? { duration: 0 } : SHOWCASE_SPRINGS.smooth}
          />
          <div
            className="pointer-events-none absolute top-0 bottom-0 left-[75%] w-0.5 bg-[var(--gr-ink-1)] opacity-70"
            aria-hidden="true"
          />
        </div>
      </div>

      {/* 3 Clear Schedule Rows (Divider-based, zero triple-card nesting) */}
      <div className="divide-y divide-[var(--gr-border)] border-t border-b border-[var(--gr-border)]">
        <div className="flex flex-wrap items-center justify-between gap-2 py-3">
          <div className="flex items-center gap-3">
            <span
              className="font-mono text-[13px] tabular-nums"
              style={{ color: 'var(--gr-sc-ink-muted)' }}
            >
              09:30–11:30
            </span>
            <span className="text-[14.5px] font-medium text-[var(--gr-ink-1)]">
              核心算法实验复现
            </span>
          </div>
          <span className="font-mono text-[13px] tabular-nums text-[var(--gr-ink-2)]">
            2.0h · 稳步推进
          </span>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 py-3">
          <div className="flex items-center gap-3">
            <span
              className="font-mono text-[13px] tabular-nums"
              style={{ color: 'var(--gr-sc-ink-muted)' }}
            >
              14:00–16:30
            </span>
            <span className="text-[14.5px] font-medium text-[var(--gr-ink-1)]">
              导师组会
            </span>
            <span className="inline-flex items-center gap-1 rounded-full bg-[var(--bg-elevated)] px-2.5 py-0.5 text-[13px] text-[var(--gr-ink-2)]">
              <Lock className="size-3.5" strokeWidth={1.6} aria-hidden="true" />
              固定锁定
            </span>
          </div>
          <span className="font-mono text-[13px] tabular-nums text-[var(--gr-ink-2)]">
            2.5h · 不可冲突
          </span>
        </div>

        <div
          className="flex flex-wrap items-center justify-between gap-2 px-3 py-3 transition-colors duration-200"
          style={{
            backgroundColor: balanced
              ? 'var(--gr-sc-pass-wash)'
              : 'var(--gr-sc-fail-wash)',
          }}
        >
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-3">
              <span className="font-mono text-[13px] font-medium tabular-nums text-[var(--gr-ink-1)]">
                {balanced ? '19:30–20:30' : '15:00–18:00'}
              </span>
              <span className="text-[14.5px] font-semibold text-[var(--gr-ink-1)]">
                {balanced ? '论文第三章核心提纲（自动拆分）' : '毕业论文第三章初稿'}
              </span>
            </div>
            <div className="text-[13px] text-[var(--gr-ink-2)]">
              {balanced
                ? '已自动绕行导师组会，其余 2.0h 图表细节平滑顺延至明日 09:30'
                : '与导师组会重叠 90 分钟，且超出今日 6.0h 安全红线'}
            </div>
          </div>

          <span
            className="font-mono text-[13px] font-semibold tabular-nums"
            style={{
              color: balanced
                ? 'var(--gr-sc-pass-ink)'
                : 'var(--gr-sc-fail-ink)',
            }}
          >
            {balanced ? '1.0h · 已避让' : '3.0h · 重叠 90m'}
          </span>
        </div>
      </div>
    </div>
  );
}

/* ---------- Scene 3: 双人播客 (NotebookLM 中文伴学) ---------- */

const PODCAST_TAKEAWAYS = [
  {
    id: 'dp-boundary',
    time: '01:45',
    title: '状态转移边界如何一眼排错',
    note: '先画最小二维草表核对初始列，再写递推代码。',
  },
  {
    id: 'ablation-trap',
    time: '05:20',
    title: '消融实验最容易遗漏的对照组',
    note: '关闭单模块时保持随机种子与采样预算完全一致。',
  },
  {
    id: 'night-recap',
    time: '09:10',
    title: '今晚 15 分钟快速自测清单',
    note: '3 道高频错题复述，已自动写入晚间记忆复习队列。',
  },
] as const;

const PODCAST_WAVE_HEIGHTS = [
  0.34, 0.56, 0.42, 0.78, 0.92, 0.61, 0.48, 0.85, 0.66, 0.4, 0.73, 0.95, 0.58, 0.44, 0.82, 0.69,
  0.5, 0.88, 0.62, 0.45, 0.76, 0.54, 0.38, 0.64,
];

function PodcastStageScene() {
  const [playing, setPlaying] = useState(true);
  const [activeChapterIdx, setActiveChapterIdx] = useState(1);
  const activeChapter = PODCAST_TAKEAWAYS[activeChapterIdx] ?? PODCAST_TAKEAWAYS[0];

  return (
    <div
      data-testid="stage-scene-podcast"
      className="grid grid-cols-1 divide-y divide-[var(--gr-border)] lg:grid-cols-12 lg:divide-x lg:divide-y-0"
    >
      {/* Left: Two-Host Audio Player + Dialogue Transcript */}
      <div className="flex flex-col justify-between gap-4 p-5 sm:p-6 lg:col-span-7">
        <div className="flex items-start justify-between gap-3">
          <div className="space-y-1">
            <div className="text-[16px] font-semibold text-[var(--gr-ink-1)]">
              中文双人伴学播客 · 论文实验与算法复盘
            </div>
            <div
              className="text-[13.5px]"
              style={{ color: 'var(--gr-sc-ink-muted)' }}
            >
              基于你今日笔记与错题集自动生成，通勤散步随时听懂难点
            </div>
          </div>

          <button
            type="button"
            onClick={() => setPlaying((prev) => !prev)}
            aria-label={playing ? '暂停双人播客' : '播放双人播客'}
            className="gr-sc-cta-primary h-10 shrink-0 rounded-[10px] px-3.5 text-[13.5px]"
          >
            {playing ? (
              <Pause className="size-4" strokeWidth={1.75} aria-hidden="true" />
            ) : (
              <Play className="size-4" strokeWidth={1.75} aria-hidden="true" />
            )}
            <span>{playing ? '正在播放' : '继续播放'}</span>
          </button>
        </div>

        {/* Waveform Progress Strip */}
        <div className="flex items-center gap-4 border-t border-b border-[var(--gr-border)] py-3.5">
          <div
            aria-hidden="true"
            className="flex h-10 flex-1 items-center gap-1.5 overflow-hidden"
          >
            {PODCAST_WAVE_HEIGHTS.map((height, idx) => (
              <span
                key={idx}
                data-playing={playing ? 'true' : 'false'}
                className="gr-sc-podcast-bar"
                style={{
                  transform: `scaleY(${height})`,
                  animationDelay: `${(idx % 6) * 0.14}s`,
                }}
              />
            ))}
          </div>
          <span className="shrink-0 font-mono text-[13.5px] font-medium tabular-nums text-[var(--gr-ink-1)]">
            {activeChapter.time} / 12:40
          </span>
        </div>

        {/* Two-Host Dialogue */}
        <div className="space-y-2.5 text-[14px] leading-[1.6]">
          <div className="flex items-start gap-2.5">
            <span
              className="shrink-0 rounded-md px-2 py-0.5 text-[13px] font-semibold"
              style={{
                backgroundColor: 'var(--gr-accent-soft)',
                color: 'var(--gr-sc-accent-ink)',
              }}
            >
              林溪 · 领读
            </span>
            <p className="text-[var(--gr-ink-1)]">
              刚才你卡在消融实验对比图，其实只要把每组对照的随机种子锁死，差异一眼就清清楚楚。
            </p>
          </div>
          <div className="flex items-start gap-2.5">
            <span
              className="shrink-0 rounded-md px-2 py-0.5 text-[13px] font-semibold"
              style={{
                backgroundColor: 'var(--gr-ai-soft)',
                color: 'var(--gr-sc-ai-ink)',
              }}
            >
              顾言 · 追问
            </span>
            <p className="text-[var(--gr-ink-2)]">
              对！而且我把这 3 个易错检查点同步成了今晚的 15 分钟复习卡，听完就能直接开画。
            </p>
          </div>
        </div>
      </div>

      {/* Right: Clickable Knowledge Takeaway Cards */}
      <div className="flex flex-col gap-3 bg-[var(--bg-elevated)]/40 p-5 sm:p-6 lg:col-span-5">
        <div className="flex items-center justify-between">
          <span className="text-[14px] font-semibold text-[var(--gr-ink-1)]">
            本期知识要点
          </span>
          <span
            className="text-[13px]"
            style={{ color: 'var(--gr-sc-ink-muted)' }}
          >
            点击跳转片段
          </span>
        </div>

        <div className="divide-y divide-[var(--gr-border)] border-t border-[var(--gr-border)]">
          {PODCAST_TAKEAWAYS.map((chapter, idx) => {
            const isCurrent = idx === activeChapterIdx;
            return (
              <button
                key={chapter.id}
                type="button"
                onClick={() => setActiveChapterIdx(idx)}
                className="flex w-full cursor-pointer flex-col gap-1 px-2.5 py-3 text-left transition-colors"
                style={{
                  backgroundColor: isCurrent
                    ? 'var(--gr-accent-soft)'
                    : 'transparent',
                }}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[14px] font-semibold text-[var(--gr-ink-1)]">
                    {chapter.title}
                  </span>
                  <span
                    className="shrink-0 font-mono text-[13px] tabular-nums"
                    style={{
                      color: isCurrent
                        ? 'var(--gr-sc-accent-ink)'
                        : 'var(--gr-sc-ink-muted)',
                    }}
                  >
                    {chapter.time}
                  </span>
                </div>
                <p className="text-[13px] leading-[1.55] text-[var(--gr-ink-2)]">
                  {chapter.note}
                </p>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

/* ---------- Scene 4: 专家圆桌 ---------- */

const ROUNDTABLE_EXPERTS = [
  {
    id: 'academic',
    role: '学术顾问',
    stance: '死守答辩主线',
    point: '周五预答辩前，消融对比图与核心结论权重最高，必须优先锁定上午完整大块时间。',
    tone: 'amber' as const,
  },
  {
    id: 'engineer',
    role: '工程架构师',
    stance: '先收敛最小闭环',
    point: '非核心界面细调与低优文档排版先顺延到答辩后，避免节外生枝引入返工。',
    tone: 'indigo' as const,
  },
  {
    id: 'energy',
    role: '精力管理师',
    stance: '守住 6 小时红线',
    point: '已连续冲刺 4 天，周四傍晚必须保留 40 分钟慢跑与 22:30 休整红线，防止临场透支。',
    tone: 'emerald' as const,
  },
  {
    id: 'challenger',
    role: '反方质询官',
    stance: '提前暴露隐性风险',
    point: '图表数据若拖到周四晚才核对极易出错，建议提前 24 小时安排 30 分钟交叉复核。',
    tone: 'rose' as const,
  },
] as const;

function RoundtableStageScene() {
  const [adopted, setAdopted] = useState(false);

  return (
    <div
      data-testid="stage-scene-roundtable"
      className="flex flex-col gap-5 p-5 sm:p-6"
    >
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {ROUNDTABLE_EXPERTS.map((expert) => (
          <div
            key={expert.id}
            className="flex flex-col gap-2 border-l-2 bg-[var(--bg-elevated)]/45 py-2.5 pr-3 pl-3.5"
            style={{
              borderLeftColor: `var(--gr-sc-gem-${expert.tone}-fg)`,
            }}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-[14.5px] font-semibold text-[var(--gr-ink-1)]">
                {expert.role}
              </span>
              <span
                className="text-[13px] font-medium"
                style={{ color: `var(--gr-sc-gem-${expert.tone}-fg)` }}
              >
                {expert.stance}
              </span>
            </div>
            <p className="text-[13.5px] leading-[1.6] text-[var(--gr-ink-2)]">
              {expert.point}
            </p>
          </div>
        ))}
      </div>

      {/* Consensus -> Executable Proposal Strip */}
      <div className="flex flex-col items-start justify-between gap-3 border-t border-[var(--gr-border)] pt-4 sm:flex-row sm:items-center">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-[14.5px] font-semibold text-[var(--gr-ink-1)]">
            <Sparkles
              className="size-4 shrink-0"
              style={{ color: 'var(--gr-sc-accent-ink)' }}
              strokeWidth={1.6}
              aria-hidden="true"
            />
            <span>圆桌共识：锁定核心实验 + 提前 24h 核对 + 保留慢跑缓冲</span>
          </div>
          <div
            className="text-[13px]"
            style={{ color: 'var(--gr-sc-ink-muted)' }}
          >
            {adopted
              ? '已生成 3 项可执行排期提案，改动前后清晰可查，随时一键撤回。'
              : '将四方辩论共识一键转化为不超载、不撞车的排期提案。'}
          </div>
        </div>

        <button
          type="button"
          onClick={() => setAdopted((prev) => !prev)}
          className={cn(
            'h-10 shrink-0 rounded-[10px] px-4 text-[13.5px]',
            adopted ? 'gr-sc-cta-ghost' : 'gr-sc-cta-primary',
          )}
        >
          {adopted ? (
            <>
              <CheckCircle2
                className="size-4"
                style={{ color: 'var(--gr-sc-pass-ink)' }}
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <span>已转为可执行提案</span>
            </>
          ) : (
            <>
              <span>一键转为排期提案</span>
              <ArrowRight className="size-4" strokeWidth={1.75} aria-hidden="true" />
            </>
          )}
        </button>
      </div>
    </div>
  );
}

/* ---------- Scene 5: B站与微信 ---------- */

function EcosystemStageScene() {
  const [pace, setPace] = useState<'steady' | 'weekend'>('steady');
  const [wxIdx, setWxIdx] = useState<0 | 1>(0);

  const wxCase =
    wxIdx === 0
      ? {
          sent: '今晚临时加班，论文初稿往后顺延 1 小时',
          task: '论文初稿撰写',
          before: '19:30–21:00',
          after: '20:30–22:00',
          receipt: '已避开 22:30 休息红线 · 网页与日历实时同步',
        }
      : {
          sent: '明早导师例会改到九点，英语听力挪到午休后',
          task: '英语听力精练',
          before: '09:00–09:45',
          after: '13:30–14:15',
          receipt: '已绕行 09:00 例会锁定窗 · 确认回执已送达微信',
        };

  return (
    <div
      data-testid="stage-scene-ecosystem"
      className="grid grid-cols-1 divide-y divide-[var(--gr-border)] lg:grid-cols-2 lg:divide-x lg:divide-y-0"
    >
      {/* Left: B站网课自动拆计划 */}
      <div className="flex flex-col justify-between gap-4 p-5 sm:p-6">
        <div className="flex items-center justify-between gap-2">
          <div className="inline-flex items-center gap-2 text-[15px] font-semibold text-[var(--gr-ink-1)]">
            <Tv
              className="size-4 shrink-0"
              style={{ color: 'var(--gr-sc-gem-blue-fg)' }}
              strokeWidth={1.6}
              aria-hidden="true"
            />
            <span>B站网课自动拆计划</span>
          </div>
          <div className="inline-flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setPace('steady')}
              aria-pressed={pace === 'steady'}
              className="cursor-pointer rounded-[7px] border px-2.5 py-1 text-[13px] font-medium"
              style={
                pace === 'steady'
                  ? {
                      backgroundColor: 'var(--gr-accent-soft)',
                      borderColor: 'var(--gr-accent-border)',
                      color: 'var(--gr-sc-accent-ink)',
                    }
                  : {
                      backgroundColor: 'var(--bg-elevated)',
                      borderColor: 'var(--gr-border)',
                      color: 'var(--gr-ink-2)',
                    }
              }
            >
              每日 45 分钟
            </button>
            <button
              type="button"
              onClick={() => setPace('weekend')}
              aria-pressed={pace === 'weekend'}
              className="cursor-pointer rounded-[7px] border px-2.5 py-1 text-[13px] font-medium"
              style={
                pace === 'weekend'
                  ? {
                      backgroundColor: 'var(--gr-accent-soft)',
                      borderColor: 'var(--gr-accent-border)',
                      color: 'var(--gr-sc-accent-ink)',
                    }
                  : {
                      backgroundColor: 'var(--bg-elevated)',
                      borderColor: 'var(--gr-border)',
                      color: 'var(--gr-ink-2)',
                    }
              }
            >
              周末集中冲刺
            </button>
          </div>
        </div>

        <div className="space-y-2 border-t border-[var(--gr-border)] pt-3">
          <div className="text-[14.5px] font-semibold text-[var(--gr-ink-1)]">
            分布式系统精讲合集 · 共 18 讲（21 小时）
          </div>
          <p className="text-[13.5px] leading-[1.6] text-[var(--gr-ink-2)]">
            粘贴 B站合集链接，自动按章节密度与你每天的空余时段拆解排期，不堆成吃灰收藏夹。
          </p>
        </div>

        <div className="divide-y divide-[var(--gr-border)] border-t border-[var(--gr-border)] text-[13.5px]">
          <div className="flex items-center justify-between py-2.5">
            <span className="text-[var(--gr-ink-1)]">第 1 周 · 基础架构与容错（P1–P5）</span>
            <span className="font-mono tabular-nums text-[var(--gr-ink-2)]">
              {pace === 'steady' ? '周一至周五 20:00' : '周六上午 3.5h'}
            </span>
          </div>
          <div className="flex items-center justify-between py-2.5">
            <span className="text-[var(--gr-ink-1)]">第 2 周 · 一致性协议与实战（P6–P11）</span>
            <span className="font-mono tabular-nums text-[var(--gr-ink-2)]">
              {pace === 'steady' ? '自动衔接复习卡' : '周日下午 3.5h'}
            </span>
          </div>
        </div>
      </div>

      {/* Right: 微信远程语音拍板回执 */}
      <div className="flex flex-col justify-between gap-4 bg-[var(--bg-elevated)]/35 p-5 sm:p-6">
        <div className="flex items-center justify-between gap-2">
          <div className="inline-flex items-center gap-2 text-[15px] font-semibold text-[var(--gr-ink-1)]">
            <Smartphone
              className="size-4 shrink-0"
              style={{ color: 'var(--gr-sc-pass-ink)' }}
              strokeWidth={1.6}
              aria-hidden="true"
            />
            <span>微信远程语音拍板</span>
          </div>
          <button
            type="button"
            onClick={() => setWxIdx((prev) => (prev === 0 ? 1 : 0))}
            className="cursor-pointer rounded-[7px] border border-[var(--gr-border)] bg-[var(--bg-surface)] px-2.5 py-1 text-[13px] font-medium text-[var(--gr-ink-2)] transition-colors hover:text-[var(--gr-ink-1)]"
          >
            切换改期示例
          </button>
        </div>

        <div className="space-y-3 border-t border-[var(--gr-border)] pt-3.5">
          <div
            className="border-l-2 py-1 pl-3.5 text-[14px] leading-[1.6] text-[var(--gr-ink-1)]"
            style={{ borderLeftColor: 'var(--gr-sc-accent-ink)' }}
          >
            微信语音转写：「{wxCase.sent}」
          </div>

          <div
            className="space-y-2 rounded-[10px] px-3.5 py-3"
            style={{
              backgroundColor: 'var(--gr-sc-pass-wash)',
            }}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[14px] font-semibold text-[var(--gr-ink-1)]">
                {wxCase.task}
              </span>
              <span className="inline-flex items-center gap-1.5 font-mono text-[13px] tabular-nums">
                <span className="text-[var(--gr-ink-2)] line-through">
                  {wxCase.before}
                </span>
                <ArrowRight className="size-3.5 text-[var(--gr-ink-2)]" strokeWidth={1.75} aria-hidden="true" />
                <span
                  className="font-semibold"
                  style={{ color: 'var(--gr-sc-pass-ink)' }}
                >
                  {wxCase.after}
                </span>
              </span>
            </div>
            <div className="flex items-center gap-2 text-[13px] text-[var(--gr-ink-2)]">
              <CheckCircle2
                className="size-4 shrink-0"
                style={{ color: 'var(--gr-sc-pass-ink)' }}
                strokeWidth={1.6}
                aria-hidden="true"
              />
              <span>{wxCase.receipt}</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export interface HeroProductStageProps {
  initialScene?: ProductStageSceneId;
  className?: string;
}

export function HeroProductStage({
  initialScene = 'assistant',
  className,
}: HeroProductStageProps) {
  const [scene, setScene] = useState<ProductStageSceneId>(initialScene);
  const windowMeta = SCENE_WINDOW_META[scene];

  const renderScene = useMemo(() => {
    switch (scene) {
      case 'assistant':
        return <AssistantStageScene />;
      case 'sandbox':
        return <SandboxStageScene />;
      case 'podcast':
        return <PodcastStageScene />;
      case 'roundtable':
        return <RoundtableStageScene />;
      case 'ecosystem':
        return <EcosystemStageScene />;
    }
  }, [scene]);

  return (
    <div
      id="showcase-stage"
      data-testid="hero-product-stage"
      className={cn('w-full space-y-3.5', className)}
    >
      {/* Top 5-Scene AnimatedTabs Bar */}
      <div className="flex justify-center overflow-x-auto pb-0.5">
        <AnimatedTabs
          items={STAGE_TABS}
          value={scene}
          onChange={setScene}
          size="md"
          layoutId="hero-product-stage-tabs"
          ariaLabel="GoalRoute 4.0 核心场景切换"
        />
      </div>

      {/* Layer 1: Outer Frosted Protective Glass Frame + Restrained Amber BorderBeam */}
      <div className="gr-sc-stage-shell relative overflow-hidden rounded-[20px] p-2.5">
        <BorderBeam tone="amber" active size={160} duration={8} />

        {/* Layer 2: Inner Real App Canvas (Strictly Stops at 2 Layers) */}
        <div className="gr-sc-stage-canvas overflow-hidden rounded-[12px] text-left">
          {/* Minimal Window Top Bar */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--gr-border)] px-4 py-2.5">
            <div className="flex items-center gap-3">
              <div className="flex items-center gap-1.5" aria-hidden="true">
                <span className="size-2.5 rounded-full bg-[var(--gr-border-strong)]" />
                <span className="size-2.5 rounded-full bg-[var(--gr-border-strong)]" />
                <span className="size-2.5 rounded-full bg-[var(--gr-border-strong)]" />
              </div>
              <span className="text-[13.5px] font-medium text-[var(--gr-ink-2)]">
                {windowMeta.path}
              </span>
            </div>

            <span
              className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[13px] font-medium"
              style={{
                backgroundColor: 'var(--gr-accent-soft)',
                borderColor: 'var(--gr-accent-border)',
                color: 'var(--gr-sc-accent-ink)',
              }}
            >
              <span
                className="size-1.5 rounded-full"
                style={{ backgroundColor: 'var(--gr-sc-accent-ink)' }}
                aria-hidden="true"
              />
              {windowMeta.status}
            </span>
          </div>

          {/* Active Scene Body */}
          {renderScene}
        </div>
      </div>
    </div>
  );
}

/* ==========================================================================
 * 1. ScheduleSandboxPreview — 排期沙盘微预览（保持向后兼容导出，全面升级 >=13px）
 * ========================================================================== */

export function ScheduleSandboxPreview() {
  const [solved, setSolved] = useState(false);
  const reducedMotion = useReducedMotion();

  const dailyHours = solved ? 5.5 : 7.5;
  const loadPercent = solved ? 68.75 : 93.75;

  return (
    <div
      data-testid="micro-preview-schedule"
      className="flex flex-col gap-3.5 rounded-[12px] border border-[var(--gr-border)] bg-[var(--bg-canvas)] p-4 shadow-[var(--gr-specular-top)]"
    >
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
              'cursor-pointer rounded-[7px] px-2.5 py-1 text-[13px] font-medium transition-all duration-150',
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
              'cursor-pointer rounded-[7px] px-2.5 py-1 text-[13px] font-medium transition-all duration-150',
              solved
                ? 'bg-[var(--gr-sc-cta-bg)] text-[var(--gr-sc-cta-fg)] shadow-[var(--gr-sc-cta-shadow)]'
                : 'text-[var(--gr-ink-2)] hover:text-[var(--gr-ink-1)]',
            )}
          >
            一键重排后
          </button>
        </div>

        <div className="inline-flex items-center gap-1.5 text-[13px] tabular-nums">
          <span
            className="size-2 rounded-full"
            style={{
              backgroundColor: solved
                ? 'var(--gr-sc-pass-ink)'
                : 'var(--gr-sc-fail-ink)',
            }}
            aria-hidden="true"
          />
          <span
            className="font-medium"
            style={{
              color: solved ? 'var(--gr-sc-pass-ink)' : 'var(--gr-sc-fail-ink)',
            }}
          >
            {solved ? '负载安全' : '过载冲突'}
          </span>
          <span
            className="font-mono"
            style={{ color: 'var(--gr-sc-ink-muted)' }}
          >
            {dailyHours.toFixed(1)}h
          </span>
        </div>
      </div>

      <div className="space-y-1.5">
        <div
          className="flex items-center justify-between text-[13px]"
          style={{ color: 'var(--gr-sc-ink-muted)' }}
        >
          <span>今日专注负载</span>
          <span className="font-mono tabular-nums">
            <span className="text-[var(--gr-ink-1)]">{dailyHours.toFixed(1)}h</span>
            {' / 6.0h 安全红线'}
          </span>
        </div>
        <div className="relative h-2 overflow-hidden rounded-full bg-[var(--bg-elevated)]">
          <motion.div
            className="h-full rounded-full"
            style={{
              backgroundColor: solved
                ? 'var(--gr-sc-pass-ink)'
                : 'var(--gr-sc-fail-ink)',
            }}
            initial={false}
            animate={{ width: `${loadPercent}%` }}
            transition={reducedMotion ? { duration: 0 } : SHOWCASE_SPRINGS.smooth}
          />
          <div
            className="pointer-events-none absolute top-0 bottom-0 left-[75%] w-px bg-[var(--gr-ink-2)] opacity-70"
            aria-hidden="true"
          />
        </div>
      </div>

      <div className="divide-y divide-[var(--gr-border)] border-t border-b border-[var(--gr-border)]">
        <div className="flex items-center justify-between gap-2 py-2.5">
          <div className="flex min-w-0 items-center gap-2.5">
            <span
              className="font-mono text-[13px] tabular-nums"
              style={{ color: 'var(--gr-sc-ink-muted)' }}
            >
              09:30–11:30
            </span>
            <span className="truncate text-[13.5px] font-medium text-[var(--gr-ink-1)]">
              核心算法实验复现
            </span>
          </div>
          <span
            className="shrink-0 font-mono text-[13px] tabular-nums"
            style={{ color: 'var(--gr-sc-ink-muted)' }}
          >
            2.0h
          </span>
        </div>

        <div className="flex items-center justify-between gap-2 py-2.5">
          <div className="flex min-w-0 items-center gap-2.5">
            <span
              className="font-mono text-[13px] tabular-nums"
              style={{ color: 'var(--gr-sc-ink-muted)' }}
            >
              14:00–16:30
            </span>
            <span className="truncate text-[13.5px] font-medium text-[var(--gr-ink-1)]">
              导师组会
            </span>
            <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[var(--bg-elevated)] px-2 py-0.5 text-[13px] text-[var(--gr-ink-2)]">
              <Lock className="size-3" strokeWidth={1.6} aria-hidden="true" />
              已锁定
            </span>
          </div>
          <span
            className="shrink-0 font-mono text-[13px] tabular-nums"
            style={{ color: 'var(--gr-sc-ink-muted)' }}
          >
            2.5h
          </span>
        </div>

        <div
          className="px-2.5 py-2.5"
          style={{
            backgroundColor: solved
              ? 'var(--gr-sc-pass-wash)'
              : 'var(--gr-sc-fail-wash)',
          }}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2.5">
              <span className="font-mono text-[13px] text-[var(--gr-ink-2)] tabular-nums">
                {solved ? '19:30–20:30' : '15:00–18:00'}
              </span>
              <span className="truncate text-[13.5px] font-medium text-[var(--gr-ink-1)]">
                {solved ? '论文第三章核心提纲' : '毕业论文第三章初稿'}
              </span>
            </div>
            <span
              className="shrink-0 font-mono text-[13px] font-medium tabular-nums"
              style={{
                color: solved
                  ? 'var(--gr-sc-pass-ink)'
                  : 'var(--gr-sc-fail-ink)',
              }}
            >
              {solved ? '1.0h · 已避让' : '3.0h · 重叠 90m'}
            </span>
          </div>
        </div>
      </div>

      <div
        className="flex items-center justify-between text-[13px]"
        style={{ color: 'var(--gr-sc-ink-muted)' }}
      >
        <span>
          {solved
            ? '已保护固定日程并压回安全红线'
            : '点击「一键重排后」查看排期平衡效果'}
        </span>
        <span className="font-mono tabular-nums text-[var(--gr-ink-2)]">
          {solved ? '求解耗时 18ms' : '待重排'}
        </span>
      </div>
    </div>
  );
}

/* ==========================================================================
 * 2. WechatLoopPreview — 微信实时闭环微预览（向后兼容导出，全面 >=13px）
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
    intentSummary: '识别顺延 +60m · 休息红线校验通过',
    taskTitle: '论文初稿撰写',
    beforeSlot: '19:30–21:00',
    afterSlot: '20:30–22:00',
    guardrailNote: '避开 22:30 休息红线 · 日历与工作台已同步',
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
    }, 280);
  };

  return (
    <div
      data-testid="micro-preview-wechat"
      className="flex flex-col gap-3 rounded-[12px] border border-[var(--gr-border)] bg-[var(--bg-canvas)] p-4 shadow-[var(--gr-specular-top)]"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex items-center gap-1.5 text-[13.5px] text-[var(--gr-ink-2)]">
          <Smartphone className="size-4 text-[var(--gr-ink-2)]" strokeWidth={1.6} aria-hidden="true" />
          <span className="font-medium text-[var(--gr-ink-1)]">微信执行通道</span>
        </div>

        <div className="flex items-center gap-1.5">
          {WECHAT_SCENARIOS.map((item, idx) => {
            const active = idx === scenarioIdx;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => triggerScenario(idx)}
                aria-pressed={active}
                className={cn(
                  'cursor-pointer rounded-[7px] border px-2.5 py-1 text-[13px] font-medium transition-all duration-150',
                  active
                    ? 'border-transparent bg-[var(--gr-sc-cta-bg)] text-[var(--gr-sc-cta-fg)]'
                    : 'border-[var(--gr-border)] bg-[var(--bg-surface)] text-[var(--gr-ink-2)] hover:text-[var(--gr-ink-1)]',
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
            className="inline-flex size-8 cursor-pointer items-center justify-center rounded-[7px] border border-[var(--gr-border)] bg-[var(--bg-surface)] text-[var(--gr-ink-2)]"
          >
            <RefreshCw
              className={cn('size-3.5', parsing && 'animate-spin')}
              strokeWidth={1.6}
              aria-hidden="true"
            />
          </button>
        </div>
      </div>

      <div className="rounded-[10px] border border-[var(--gr-border-strong)] bg-[var(--bg-elevated)] px-3.5 py-2.5 text-[13.5px] text-[var(--gr-ink-1)]">
        「{scenario.message}」
      </div>

      <div
        className="flex items-center gap-2 text-[13px]"
        style={{ color: 'var(--gr-sc-ink-muted)' }}
      >
        <ArrowDown className="size-3.5 shrink-0" strokeWidth={1.6} aria-hidden="true" />
        {parsing ? (
          <TextShimmer className="text-[13px] font-medium">
            正在解析改期意图并重排日程…
          </TextShimmer>
        ) : (
          <span>{scenario.intentSummary}</span>
        )}
      </div>

      <div
        className="rounded-[10px] border bg-[var(--bg-surface)] p-3"
        style={{ borderColor: 'var(--gr-sc-pass-border)' }}
      >
        <div className="flex items-center justify-between gap-2 text-[13px]">
          <span className="font-medium text-[var(--gr-ink-1)]">{scenario.taskTitle}</span>
          <span className="font-mono tabular-nums" style={{ color: 'var(--gr-sc-pass-ink)' }}>
            {scenario.beforeSlot} → {scenario.afterSlot}
          </span>
        </div>
        <div className="mt-1.5 text-[13px] text-[var(--gr-ink-2)]">
          {scenario.guardrailNote}
        </div>
      </div>
    </div>
  );
}

/* ==========================================================================
 * 3. NightlyReviewPreview — 夜间复盘方法卡微预览（向后兼容导出，全面 >=13px）
 * ========================================================================== */

export function NightlyReviewPreview() {
  const [tab, setTab] = useState<'record' | 'method'>('method');

  return (
    <div
      data-testid="micro-preview-review"
      className="flex flex-col gap-3.5 rounded-[12px] border border-[var(--gr-border)] bg-[var(--bg-canvas)] p-4 shadow-[var(--gr-specular-top)]"
    >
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
              'cursor-pointer rounded-[7px] px-2.5 py-1 text-[13px] font-medium',
              tab === 'record'
                ? 'bg-[var(--gr-sc-cta-bg)] text-[var(--gr-sc-cta-fg)]'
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
              'cursor-pointer rounded-[7px] px-2.5 py-1 text-[13px] font-medium',
              tab === 'method'
                ? 'bg-[var(--gr-sc-cta-bg)] text-[var(--gr-sc-cta-fg)]'
                : 'text-[var(--gr-ink-2)] hover:text-[var(--gr-ink-1)]',
            )}
          >
            沉淀方法卡
          </button>
        </div>

        <span
          className="inline-flex items-center gap-1 font-mono text-[13px] tabular-nums"
          style={{ color: 'var(--gr-sc-ink-muted)' }}
        >
          <Clock className="size-3.5" strokeWidth={1.6} aria-hidden="true" />
          22:15 复盘触发
        </span>
      </div>

      {tab === 'record' ? (
        <div className="space-y-2 border-t border-[var(--gr-border)] pt-3">
          <div className="text-[14px] font-semibold text-[var(--gr-ink-1)]">
            今日执行偏差摘要（达成 4/5）
          </div>
          <p className="text-[13.5px] leading-[1.6] text-[var(--gr-ink-2)]">
            晚间连续撰写论文超过 90 分钟后注意力明显下滑，收尾校验超时 25 分钟。
          </p>
        </div>
      ) : (
        <div className="space-y-2 border-t border-[var(--gr-border)] pt-3">
          <div className="flex items-center gap-2 text-[14px] font-semibold text-[var(--gr-ink-1)]">
            <BookOpenCheck className="size-4 text-[var(--gr-ink-2)]" strokeWidth={1.6} aria-hidden="true" />
            <span>法则 #14 · 高耗能块 50/10 切分</span>
          </div>
          <p className="text-[13.5px] leading-[1.6] text-[var(--gr-ink-2)]">
            凡预计超过 90 分钟的写作与推导任务，自动拆分为 50 分钟专注段与 10 分钟缓冲段，并优先排入上午黄金窗。
          </p>
        </div>
      )}
    </div>
  );
}

/* ==========================================================================
 * 4. ExternalAgentBridgePreview — 外部 AI 接入审校微预览（向后兼容导出，全面 >=13px）
 * ========================================================================== */

export function ExternalAgentBridgePreview() {
  const [mode, setMode] = useState<'blocked' | 'allowed'>('blocked');
  const isBlocked = mode === 'blocked';

  return (
    <div
      data-testid="micro-preview-external-ai"
      className="flex flex-col gap-3 rounded-[12px] border border-[var(--gr-border)] bg-[var(--bg-canvas)] p-4 shadow-[var(--gr-specular-top)]"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex items-center gap-1.5 text-[13.5px]">
          <Terminal className="size-4 text-[var(--gr-ink-2)]" strokeWidth={1.6} aria-hidden="true" />
          <span className="font-medium text-[var(--gr-ink-1)]">外部助手安全握手</span>
        </div>

        <div
          role="group"
          aria-label="外部助手审校演示切换"
          className="inline-flex items-center rounded-[9px] border border-[var(--gr-border)] bg-[var(--bg-surface)] p-0.5"
        >
          <button
            type="button"
            onClick={() => setMode('blocked')}
            aria-pressed={isBlocked}
            className={cn(
              'cursor-pointer rounded-[7px] px-2.5 py-1 text-[13px] font-medium',
              isBlocked
                ? 'bg-[var(--gr-sc-cta-bg)] text-[var(--gr-sc-cta-fg)]'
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
              'cursor-pointer rounded-[7px] px-2.5 py-1 text-[13px] font-medium',
              !isBlocked
                ? 'bg-[var(--gr-sc-cta-bg)] text-[var(--gr-sc-cta-fg)]'
                : 'text-[var(--gr-ink-2)] hover:text-[var(--gr-ink-1)]',
            )}
          >
            合法排期放行
          </button>
        </div>
      </div>

      <div
        className="rounded-[10px] border p-3"
        style={{
          borderColor: isBlocked
            ? 'var(--gr-sc-fail-border)'
            : 'var(--gr-sc-pass-border)',
          backgroundColor: isBlocked
            ? 'var(--gr-sc-fail-wash)'
            : 'var(--gr-sc-pass-wash)',
        }}
      >
        <div className="flex items-center gap-2 text-[13.5px] font-semibold">
          {isBlocked ? (
            <ShieldAlert
              className="size-4 shrink-0"
              style={{ color: 'var(--gr-sc-fail-ink)' }}
              strokeWidth={1.6}
              aria-hidden="true"
            />
          ) : (
            <ShieldCheck
              className="size-4 shrink-0"
              style={{ color: 'var(--gr-sc-pass-ink)' }}
              strokeWidth={1.6}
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
            {isBlocked ? '安全拦截 · 拒绝越权覆盖' : '校验通过 · 生成改动预览'}
          </span>
        </div>
        <p className="mt-1.5 text-[13px] leading-[1.6] text-[var(--gr-ink-2)]">
          {isBlocked
            ? '检测到尝试覆盖 2 项已完成里程碑，已当场拦下并完整保留当前排期版本。'
            : '命中 16:30–17:15 合法空档且不超每日专注上限，已写入待确认预览队列。'}
        </p>
      </div>

      <div className="grid grid-cols-3 gap-2 text-[13px]">
        {[
          { label: '身份签名', pass: true },
          { label: '写入权限', pass: !isBlocked },
          { label: '防冲突校验', pass: !isBlocked },
        ].map((check) => (
          <div
            key={check.label}
            className="flex items-center justify-center gap-1 rounded-[8px] border border-[var(--gr-border)] bg-[var(--bg-surface)] px-2 py-1.5 text-[var(--gr-ink-2)]"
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
