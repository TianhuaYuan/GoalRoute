import {
  BookmarkPlus,
  CalendarCheck2,
  Check,
  CheckCircle2,
  Headphones,
  MessageCircle,
  RotateCcw,
  ShieldCheck,
  SlidersHorizontal,
} from 'lucide-react';
import { motion, useReducedMotion } from 'motion/react';
import { useState } from 'react';
import { GoalRouteLogo, LivingEnergyOrb, type EnergyOrbState } from '@/components/brand';
import { AnimatedTabs, type AnimatedTabItem } from '@/components/craft';
import { GR_EASE, GR_REDUCED_FADE } from '../../shared/motion/motionTokens';

export type LoginPreviewSceneId = 'schedule' | 'podcast' | 'wechat';

interface SceneMeta {
  id: LoginPreviewSceneId;
  label: string;
  orbState: EnergyOrbState;
  orbAriaLabel: string;
  headline: string;
  summary: string;
  liveBadge: string;
  badgeTone: 'amber' | 'indigo' | 'emerald';
}

const SCENE_TABS: readonly AnimatedTabItem<LoginPreviewSceneId>[] = [
  {
    id: 'schedule',
    label: '智能排期平衡',
    icon: <CalendarCheck2 className="size-3.5" strokeWidth={1.6} />,
  },
  {
    id: 'podcast',
    label: '双人播客伴学',
    icon: <Headphones className="size-3.5" strokeWidth={1.6} />,
  },
  {
    id: 'wechat',
    label: '微信远程拍板',
    icon: <MessageCircle className="size-3.5" strokeWidth={1.6} />,
  },
];

const SCENE_META: Record<LoginPreviewSceneId, SceneMeta> = {
  schedule: {
    id: 'schedule',
    label: '智能排期平衡',
    orbState: 'focused',
    orbAriaLabel: '智能排期平衡光核 · 专注校准中',
    headline: '每日负荷稳控 6 小时内',
    summary: '突发会议插入时，18ms 自动避让并重排全天专注块',
    liveBadge: '18ms 自动避让',
    badgeTone: 'amber',
  },
  podcast: {
    id: 'podcast',
    label: '双人播客伴学',
    orbState: 'thinking',
    orbAriaLabel: '双人播客伴学光核 · 精讲推演中',
    headline: '中文双人精讲，边听边拆行动',
    summary: '自动提炼目标知识库讲点，听到启发一键收入笔记',
    liveBadge: '双人精讲中',
    badgeTone: 'indigo',
  },
  wechat: {
    id: 'wechat',
    label: '微信远程拍板',
    orbState: 'idle',
    orbAriaLabel: '微信远程拍板光核 · 全端已同步',
    headline: '微信语音改期，全端日历同步',
    summary: '离开电脑也能发一句语音临时调期，确认后即时生效',
    liveBadge: '全端已同步',
    badgeTone: 'emerald',
  },
};

const WAVEFORM_BARS: readonly number[] = [
  24, 38, 52, 40, 68, 86, 62, 46, 78, 92, 70, 48, 84, 96, 72, 56, 76, 88, 64, 42, 74, 82, 58, 44,
  66, 78, 54, 36, 60, 72, 48, 34, 56, 64, 46, 32, 50, 58, 42, 28,
];

const SCHEDULE_ROWS = [
  {
    time: '09:30 – 11:00',
    title: '核心目标拆解与优先级校准',
    status: '已锁定',
    tone: 'neutral' as const,
  },
  {
    time: '14:00 – 15:30',
    title: '系统方案初稿（已避开评审）',
    status: '顺延 30 分',
    tone: 'amber' as const,
  },
  {
    time: '19:30 – 21:00',
    title: '关键技能复盘与明日预演',
    status: '稳态排入',
    tone: 'emerald' as const,
  },
] as const;

export function LoginAtmosphereStage() {
  const reduced = useReducedMotion();
  const [scene, setScene] = useState<LoginPreviewSceneId>('schedule');
  const [noteSaved, setNoteSaved] = useState(false);

  const active = SCENE_META[scene];

  const sliceTransition = reduced
    ? GR_REDUCED_FADE
    : { duration: 0.18, ease: GR_EASE.breath };

  return (
    <aside className="gr-login-stage" aria-label="GoalRoute 产品实景预览">
      {/* Sculpted atmospheric light & feathered 24px micro-dot layers */}
      <div className="gr-login-stage-horizon" aria-hidden="true" />
      <div className="gr-login-stage-glow" aria-hidden="true" />
      <div className="gr-login-stage-dots" aria-hidden="true" />

      <div className="gr-login-stage-inner">
        <div className="gr-login-stage-brand">
          <GoalRouteLogo variant="lockup" size={32} />
        </div>

        <div className="gr-login-stage-copy">
          <h1 className="gr-login-hero-title">
            把模糊目标与焦虑，
            <span className="gr-login-hero-accent">校准成今天笃定的第一步</span>
          </h1>
          <p className="gr-login-hero-sub">
            从自然想法拆解、每日负荷平衡到双人伴学与远程拍板，让每个长期计划都落到今天能稳步推进的行动上。
          </p>
        </div>

        <div className="gr-login-preview-block">
          <AnimatedTabs
            items={SCENE_TABS}
            value={scene}
            onChange={setScene}
            layoutId="gr-login-preview-tabs"
            size="sm"
            ariaLabel="切换产品实景视角"
            className="gr-login-scene-tabs"
          />

          <div
            className="gr-login-preview-card"
            role="tabpanel"
            aria-label={active.label}
            data-scene={scene}
          >
            <div className="gr-login-preview-head">
              <LivingEnergyOrb
                state={active.orbState}
                size="md"
                interactive
                ariaLabel={active.orbAriaLabel}
                className="shrink-0"
              />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="gr-login-preview-title">{active.headline}</p>
                  <span
                    className="gr-login-live-tag"
                    data-tone={active.badgeTone}
                  >
                    <span className="gr-login-live-dot" aria-hidden="true" />
                    <span>{active.liveBadge}</span>
                  </span>
                </div>
                <p className="gr-login-preview-summary">{active.summary}</p>
              </div>
            </div>

            <div className="gr-login-preview-rule" />

            <div className="gr-login-preview-body">
              <motion.div
                key={scene}
                initial={reduced ? false : { opacity: 0.92, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                transition={sliceTransition}
                className="gr-login-slice"
              >
                {scene === 'schedule' ? (
                  <>
                    <div className="gr-login-load-head">
                      <span className="gr-login-load-label">今日专注负荷</span>
                      <div className="flex items-center gap-2.5">
                        <span className="gr-login-load-value tabular-nums">5.5 / 6.0 小时</span>
                        <span className="gr-login-tag-emerald">安全线内</span>
                      </div>
                    </div>

                    <div className="gr-login-load-track" aria-hidden="true">
                      <div className="gr-login-load-fill" style={{ width: '91%' }} />
                    </div>

                    <ul className="gr-login-schedule-list">
                      {SCHEDULE_ROWS.map((row) => (
                        <li key={row.time} className="gr-login-schedule-row">
                          <span className="gr-login-schedule-time tabular-nums">{row.time}</span>
                          <span className="gr-login-schedule-task">{row.title}</span>
                          <span className="gr-login-schedule-status" data-tone={row.tone}>
                            {row.status}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </>
                ) : null}

                {scene === 'podcast' ? (
                  <>
                    <div className="gr-login-podcast-head">
                      <span className="gr-login-podcast-ep">第 04 期 · 拆解拖延背后的启动门槛</span>
                      <span className="gr-login-podcast-time tabular-nums">04:18 / 12:30</span>
                    </div>

                    <div className="gr-login-waveform" aria-hidden="true">
                      {WAVEFORM_BARS.map((height, idx) => (
                        <span
                          key={idx}
                          className="gr-login-wave-bar"
                          data-played={idx < 21 ? 'true' : 'false'}
                          data-cursor={idx === 21 ? 'true' : undefined}
                          style={{
                            height: `${height}%`,
                            animationDelay: `${(idx % 8) * 120}ms`,
                          }}
                        />
                      ))}
                    </div>

                    <div className="gr-login-quote-strip" data-tone="indigo">
                      <p className="gr-login-quote-speaker">林知 &amp; 顾远 · 当前精讲要点</p>
                      <p className="gr-login-quote-text">
                        把宏大目标拆成 90 分钟内可验收的小步骤，每天只需专注迈出第一步，行动阻力会下降一半。
                      </p>
                    </div>

                    <div className="gr-login-slice-foot">
                      <span className="gr-login-slice-meta">已同步生成 3 条行动摘要</span>
                      <button
                        type="button"
                        className="gr-login-inline-action"
                        data-active={noteSaved ? 'true' : 'false'}
                        onClick={() => setNoteSaved((prev) => !prev)}
                      >
                        {noteSaved ? (
                          <>
                            <Check className="size-3.5" strokeWidth={1.7} aria-hidden="true" />
                            <span>已记入笔记</span>
                          </>
                        ) : (
                          <>
                            <BookmarkPlus className="size-3.5" strokeWidth={1.6} aria-hidden="true" />
                            <span>一键记笔记</span>
                          </>
                        )}
                      </button>
                    </div>
                  </>
                ) : null}

                {scene === 'wechat' ? (
                  <>
                    <div className="gr-login-quote-strip" data-tone="amber">
                      <p className="gr-login-quote-speaker">微信语音转写 · 17:42</p>
                      <p className="gr-login-quote-text">
                        “今晚临时开会，把复盘挪到明早 08:30，顺手同步到手机和电脑日历。”
                      </p>
                    </div>

                    <div className="gr-login-diff-rows">
                      <div className="gr-login-diff-row">
                        <span className="gr-login-diff-label">原安排</span>
                        <span className="gr-login-diff-old tabular-nums">
                          今日 19:30 – 21:00 · 阶段复盘
                        </span>
                      </div>
                      <div className="gr-login-diff-row">
                        <span className="gr-login-diff-label">新安排</span>
                        <span className="gr-login-diff-new tabular-nums">
                          明日 08:30 – 10:00 · 阶段复盘
                        </span>
                      </div>
                    </div>

                    <div className="gr-login-slice-foot">
                      <span className="gr-login-sync-confirm">
                        <CheckCircle2 className="size-4 shrink-0" strokeWidth={1.6} aria-hidden="true" />
                        <span>一键确认完成，已实时同步全端日历</span>
                      </span>
                      <span className="gr-login-slice-meta tabular-nums">0 冲突</span>
                    </div>
                  </>
                ) : null}
              </motion.div>
            </div>
          </div>
        </div>

        <ul className="gr-login-pillars" aria-label="核心体验保障">
          <li className="gr-login-pillar">
            <ShieldCheck className="size-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />
            <span>每日 6 小时负荷守护</span>
          </li>
          <li className="gr-login-pillar">
            <SlidersHorizontal className="size-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />
            <span>改动先审后写</span>
          </li>
          <li className="gr-login-pillar">
            <RotateCcw className="size-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />
            <span>随时一键撤销</span>
          </li>
        </ul>
      </div>
    </aside>
  );
}
